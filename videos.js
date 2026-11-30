// Uploaded video files: the browser sends the file in chunks over HTTP (Cloudflare accepts at most 100 MB per
// request), the server writes them into VIDEO_DIR, and the room player plays them like X videos (<video> element).
// Files are deleted after VIDEO_TTL_HOURS unless a room still has them as current or queued; when the disk budget
// (VIDEO_TOTAL_GB) is full, the oldest unused files are removed first.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { spawn } = require('child_process');

const DIR = process.env.VIDEO_DIR || path.join(__dirname, 'data', 'videos');
const TOTAL_BYTES = (Number(process.env.VIDEO_TOTAL_GB) || 10) * 1024 ** 3;
const MAX_BYTES = Math.min((Number(process.env.VIDEO_MAX_MB) || 2048) * 1024 * 1024, TOTAL_BYTES);
// The disk is shared with other services: an upload is refused if it would leave less than this free.
const DISK_RESERVE = (Number(process.env.VIDEO_DISK_RESERVE_GB) || 1) * 1024 ** 3;
const TTL = (Number(process.env.VIDEO_TTL_HOURS) || 72) * 3600 * 1000;
const CHUNK = 8 * 1024 * 1024;
const STALE_UPLOAD = 10 * 60 * 1000; // an upload with no chunk for this long is dropped
const THUMB_MAX_BYTES = 200 * 1024;
// A video above this bit rate (or larger than 1080p) also gets a 720p copy (~2.5 Mbps), made in the background
// with ffmpeg; the player picks it on "auto" quality. The original keeps playing until the copy is ready.
const LOW_IF_ABOVE = 4000000;
const LOW_MAXRATE = 2500000;
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const FFPROBE = process.env.FFPROBE || 'ffprobe';

const isMp4 = (b) => b.subarray(4, 8).toString('latin1') === 'ftyp';
const isEbml = (b) => b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
// Accepted upload types -> [magic check, type the file is served as]. QuickTime and Matroska are served under the
// mp4/webm types, which lets Chromium play the common H.264/VP9 contents.
const TYPES = {
  'video/mp4': [isMp4, 'video/mp4'],
  'video/quicktime': [isMp4, 'video/mp4'],
  'video/x-m4v': [isMp4, 'video/mp4'],
  'video/webm': [isEbml, 'video/webm'],
  'video/x-matroska': [isEbml, 'video/webm'],
};

const ID_RE = /^[0-9a-f-]{36}$/;
const files = new Map(); // id -> { id, title, size, type, createdAt, thumb, room, by, byKey }
let onChange = () => {}; // (room) => void: a room's uploaded-video list changed
let onTranscoded = () => {}; // (id) => void: the 720p copy of a video is ready
const lowQueue = []; // ids waiting for a 720p copy, made one at a time
let lowJob = null; // { id, child }
const uploads = new Map(); // id -> { id, token, owner, size, type, title, received: Set, fd, touched }
let enabled = false;

const filePath = (id, ext) => path.join(DIR, `${id}.${ext}`);
const usedBytes = () =>
  [...files.values()].reduce((sum, f) => sum + f.size + (f.lowSize || 0), 0) + [...uploads.values()].reduce((sum, u) => sum + u.size, 0);
const chunkCount = (size) => Math.ceil(size / CHUNK);

async function removeFile(id) {
  const room = files.get(id)?.room;
  files.delete(id);
  if (room) onChange(room);
  if (lowJob?.id === id) lowJob.child?.kill('SIGKILL');
  await Promise.all(['vid', 'jpg', 'json', 'low', 'lowpart'].map((ext) => fsp.rm(filePath(id, ext), { force: true })));
}

const saveMeta = (meta) => fsp.writeFile(filePath(meta.id, 'json'), JSON.stringify(meta));

// Runs a program; resolves { code, out }. code is null when it could not start (e.g. ffmpeg missing).
function run(cmd, args, onSpawn) {
  return new Promise((resolve) => {
    let out = '';
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out = (out + d).slice(-4000)));
    child.on('error', () => resolve({ code: null, out }));
    child.on('close', (code) => resolve({ code, out }));
    onSpawn?.(child);
  });
}

async function probe(file) {
  const { code, out } = await run(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
    'format=bit_rate,duration:stream=width,height', '-of', 'json', file]);
  if (code === null) return { missing: true };
  try {
    const j = JSON.parse(out);
    const v = j.streams?.[0];
    return { bitrate: Number(j.format.bit_rate) || 0, duration: Number(j.format.duration) || 0, width: v?.width || 0, height: v?.height || 0 };
  } catch {
    return null;
  }
}

function ensureLow(id) {
  const meta = files.get(id);
  if (!meta || meta.low || meta.lowSkip || lowQueue.includes(id) || lowJob?.id === id) return;
  lowQueue.push(id);
  pumpLow();
}

async function pumpLow() {
  if (lowJob || !lowQueue.length) return;
  const id = lowQueue.shift();
  const meta = files.get(id);
  if (!meta) return pumpLow();
  lowJob = { id, child: null };
  try {
    const info = await probe(filePath(id, 'vid'));
    if (info?.missing) return; // no ffmpeg here: the original plays, nothing is recorded
    if (!info || (info.bitrate <= LOW_IF_ABOVE && Math.min(info.width, info.height) <= 1080)) {
      if (files.get(id) !== meta) return;
      meta.lowSkip = true;
      if (info) meta.bitrate = info.bitrate;
      await saveMeta(meta);
      return;
    }
    // Room for the copy: within the budget and leaving the disk reserve.
    const estimate = Math.ceil((info.duration * (LOW_MAXRATE + 200000)) / 8);
    const st = await fsp.statfs(DIR).catch(() => null);
    if (usedBytes() + estimate > TOTAL_BYTES || (st && st.bavail * st.bsize - estimate < DISK_RESERVE)) return;
    // Landscape: height at most 720; portrait: width at most 720. Never upscaled; even sizes for x264.
    const scale = "scale='trunc(if(gt(iw,ih),iw*min(1,720/ih),min(iw,720))/2)*2':'trunc(if(gt(iw,ih),min(ih,720),ih*min(1,720/iw))/2)*2'";
    const res = await run(FFMPEG, ['-nostdin', '-v', 'error', '-y', '-i', filePath(id, 'vid'), '-map', '0:v:0', '-map', '0:a:0?',
      '-vf', scale, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-maxrate', `${LOW_MAXRATE / 1000}k`, '-bufsize', `${(2 * LOW_MAXRATE) / 1000}k`,
      '-pix_fmt', 'yuv420p', '-threads', '2', '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-movflags', '+faststart', '-f', 'mp4',
      filePath(id, 'lowpart')], (child) => {
      lowJob.child = child;
      try {
        os.setPriority(child.pid, 15); // other services on the machine come first
      } catch {}
    });
    if (files.get(id) !== meta) return;
    if (res.code !== 0) {
      console.warn('video küçültme', id, res.code, res.out.slice(-300));
      await fsp.rm(filePath(id, 'lowpart'), { force: true });
      meta.lowSkip = true;
      await saveMeta(meta);
      return;
    }
    await fsp.rename(filePath(id, 'lowpart'), filePath(id, 'low'));
    const { size } = await fsp.stat(filePath(id, 'low'));
    Object.assign(meta, { low: true, lowSize: size, bitrate: info.bitrate, lowBitrate: Math.round((size * 8) / Math.max(info.duration, 1)) });
    await saveMeta(meta);
    onTranscoded(id);
  } catch (err) {
    console.warn('video küçültme', id, err.message);
  } finally {
    lowJob = null;
    pumpLow();
  }
}

async function init() {
  try {
    await fsp.mkdir(DIR, { recursive: true });
    const probe = filePath('probe', 'tmp');
    await fsp.writeFile(probe, '');
    await fsp.rm(probe);
  } catch (err) {
    console.warn('video yükleme kapalı:', DIR, err.code || err.message);
    return;
  }
  enabled = true;
  for (const name of await fsp.readdir(DIR)) {
    const [id, ext] = name.split('.');
    if (ext === 'part' || ext === 'lowpart' || !ID_RE.test(id)) {
      await fsp.rm(path.join(DIR, name), { force: true });
      continue;
    }
    if (ext !== 'json') continue;
    try {
      const meta = JSON.parse(await fsp.readFile(path.join(DIR, name), 'utf8'));
      const { size } = await fsp.stat(filePath(id, 'vid'));
      if (size !== meta.size) throw new Error('size');
      if (meta.low) meta.low = await fsp.stat(filePath(id, 'low')).then(() => true, () => false);
      files.set(id, { ...meta, id });
    } catch {
      await removeFile(id);
    }
  }
  // Leftover .vid/.jpg without metadata
  for (const name of await fsp.readdir(DIR)) {
    const id = name.split('.')[0];
    if (!files.has(id)) await fsp.rm(path.join(DIR, name), { force: true });
  }
  console.log(`Video klasörü: ${DIR} (${files.size} dosya)`);
  for (const id of files.keys()) ensureLow(id);
}

// inUse: ids that a room still plays or has queued; they are kept past their time.
async function sweep(inUse) {
  const now = Date.now();
  for (const f of [...files.values()]) if (now - f.createdAt > TTL && !inUse.has(f.id)) await removeFile(f.id);
  for (const u of [...uploads.values()]) if (now - u.touched > STALE_UPLOAD) await abort(u.id);
}

async function begin({ owner, name, size, type }, inUse) {
  if (!enabled) return { error: 'Sunucuda video yükleme açık değil.' };
  if (!TYPES[type]) return { error: 'Bu dosya türü desteklenmiyor (mp4, mov, webm, mkv).' };
  if (!Number.isInteger(size) || size <= 0) return { error: 'Dosya okunamadı.' };
  if (size > MAX_BYTES) return { error: `Dosya çok büyük; en fazla ${Math.round(MAX_BYTES / 1024 ** 3 * 10) / 10} GB.` };
  if ([...uploads.values()].some((u) => u.owner === owner)) return { error: 'Önceki yüklemen hâlâ sürüyor.' };
  // Make room: remove the oldest files nobody is watching.
  const oldest = [...files.values()].filter((f) => !inUse.has(f.id)).sort((a, b) => a.createdAt - b.createdAt);
  while (usedBytes() + size > TOTAL_BYTES && oldest.length) await removeFile(oldest.shift().id);
  if (usedBytes() + size > TOTAL_BYTES) return { error: 'Sunucuda yer kalmadı; biraz sonra tekrar dene.' };
  try {
    const st = await fsp.statfs(DIR);
    if (st.bavail * st.bsize - size < DISK_RESERVE) return { error: 'Sunucuda yer kalmadı; biraz sonra tekrar dene.' };
  } catch {}
  const id = crypto.randomUUID();
  const token = crypto.randomBytes(24).toString('hex');
  const title = String(name || '').replace(/\.[^.]{1,5}$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Video';
  let fd;
  try {
    fd = await fsp.open(filePath(id, 'part'), 'w+');
    await fd.truncate(size);
  } catch (err) {
    await fd?.close().catch(() => {});
    await fsp.rm(filePath(id, 'part'), { force: true });
    console.warn('video', err.message);
    return { error: 'Sunucuda yer kalmadı; biraz sonra tekrar dene.' };
  }
  uploads.set(id, { id, token, owner, size, type, title, received: new Set(), fd, touched: Date.now() });
  return { id, token, chunk: CHUNK };
}

// Express handler: PUT /video-upload/:id/:index, header x-upload-token, body = raw chunk bytes.
function chunkHandler(req, res) {
  const up = uploads.get(req.params.id);
  const index = Number(req.params.index);
  if (!up || req.get('x-upload-token') !== up.token) return res.status(404).end();
  if (!Number.isInteger(index) || index < 0 || index >= chunkCount(up.size)) return res.status(400).end();
  const expected = Math.min(CHUNK, up.size - index * CHUNK);
  const parts = [];
  let length = 0;
  let failed = false;
  req.on('data', (data) => {
    if (failed) return;
    length += data.length;
    if (length > expected) {
      failed = true;
      res.status(413).end();
      req.destroy();
      return;
    }
    parts.push(data);
  });
  req.on('end', async () => {
    if (failed) return;
    if (length !== expected || uploads.get(up.id) !== up) return res.status(400).end();
    try {
      await up.fd.write(Buffer.concat(parts, length), 0, length, index * CHUNK);
      up.received.add(index);
      up.touched = Date.now();
      res.status(204).end();
    } catch (err) {
      console.warn('video parça', err.message);
      res.status(500).end();
    }
  });
}

// thumb: small JPEG (Buffer) the browser drew from a frame; optional. room/by/byKey: where and by whom it was
// uploaded (the room keeps a list of its uploads until they expire).
async function finish({ id, token, owner, thumb, room, by, byKey }) {
  const up = uploads.get(id);
  if (!up || up.token !== token || up.owner !== owner) return { error: 'Yükleme bulunamadı.' };
  if (up.received.size !== chunkCount(up.size)) return { error: 'Dosyanın bir kısmı eksik geldi, tekrar dene.' };
  uploads.delete(id);
  const head = Buffer.alloc(16);
  try {
    await up.fd.read(head, 0, 16, 0);
    await up.fd.close();
  } catch {
    await fsp.rm(filePath(id, 'part'), { force: true });
    return { error: 'Dosya kaydedilemedi.' };
  }
  const [check, servedType] = TYPES[up.type];
  if (!check(head)) {
    await fsp.rm(filePath(id, 'part'), { force: true });
    return { error: 'Bu dosya bir video gibi görünmüyor.' };
  }
  const hasThumb = Buffer.isBuffer(thumb) && thumb.length <= THUMB_MAX_BYTES && thumb[0] === 0xff && thumb[1] === 0xd8;
  const meta = { id, title: up.title, size: up.size, type: servedType, createdAt: Date.now(), thumb: hasThumb, room, by, byKey };
  try {
    await fsp.rename(filePath(id, 'part'), filePath(id, 'vid'));
    if (hasThumb) await fsp.writeFile(filePath(id, 'jpg'), thumb);
    await fsp.writeFile(filePath(id, 'json'), JSON.stringify(meta));
  } catch (err) {
    console.warn('video', err.message);
    await removeFile(id);
    await fsp.rm(filePath(id, 'part'), { force: true });
    return { error: 'Dosya kaydedilemedi.' };
  }
  files.set(id, meta);
  if (room) onChange(room);
  ensureLow(id);
  return { meta };
}

// owner: when given, only that socket's upload is dropped.
async function abort(id, owner) {
  const up = uploads.get(id);
  if (!up || (owner && up.owner !== owner)) return;
  uploads.delete(id);
  await up.fd.close().catch(() => {});
  await fsp.rm(filePath(id, 'part'), { force: true });
}

const abortOwner = (owner) => Promise.all([...uploads.values()].filter((u) => u.owner === owner).map((u) => abort(u.id)));

// Express handler: GET /video-file/:name where name is "<id>" (video) or "<id>.jpg" (thumbnail). Range requests
// are handled by sendFile so the player can seek.
function serveHandler(req, res) {
  const [id, ext] = req.params.name.split('.');
  const meta = files.get(id);
  if (!meta || (ext && !((ext === 'jpg' && meta.thumb) || (ext === 'low' && meta.low)))) return res.status(404).end();
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400' });
  res.type(ext === 'jpg' ? 'image/jpeg' : ext === 'low' ? 'video/mp4' : meta.type);
  res.sendFile(filePath(id, ext || 'vid'), { cacheControl: false, lastModified: false }, (err) => {
    if (err && !res.headersSent) res.status(404).end();
  });
}

// Fields the room item needs.
function item(id) {
  const meta = files.get(id);
  if (!meta) return null;
  return {
    title: meta.title,
    thumb: meta.thumb ? `/video-file/${id}.jpg` : null,
    // Low to high; the player picks by its quality setting (auto: the 720p copy when there is one).
    sources: meta.low
      ? [{ url: `/video-file/${id}.low`, bitrate: meta.lowBitrate || LOW_MAXRATE }, { url: `/video-file/${id}`, bitrate: meta.bitrate || 1e9 }]
      : [{ url: `/video-file/${id}`, bitrate: 0 }],
  };
}

// A room's uploads, newest first.
function list(room) {
  return [...files.values()]
    .filter((f) => f.room === room || !f.room) // without a room: uploaded before rooms were recorded
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((f) => ({
      id: f.id,
      title: f.title,
      thumb: f.thumb ? `/video-file/${f.id}.jpg` : null,
      by: f.by || null,
      size: f.size,
      createdAt: f.createdAt,
      expiresAt: f.createdAt + TTL,
    }));
}

// The uploader or an admin may delete an upload early; inUse files cannot be deleted.
async function remove(id, { key, admin }, inUse) {
  const meta = files.get(id);
  if (!meta) return { error: 'Video bulunamadı.' };
  if (!admin && (!meta.byKey || meta.byKey !== key)) return { error: 'Bu videoyu yalnız yükleyen silebilir.' };
  if (inUse.has(id)) return { error: 'Çalan ya da sıradaki video silinemez.' };
  await removeFile(id);
  return {};
}

module.exports = {
  list,
  remove,
  setOnChange: (fn) => (onChange = fn),
  setOnTranscoded: (fn) => (onTranscoded = fn),
  init,
  sweep,
  begin,
  chunkHandler,
  finish,
  abort,
  abortOwner,
  serveHandler,
  item,
  enabled: () => enabled,
  maxBytes: MAX_BYTES,
  ID_RE,
};
