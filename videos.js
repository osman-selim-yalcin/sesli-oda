// Uploaded video files: the browser sends the file in chunks over HTTP (Cloudflare accepts at most 100 MB per
// request), the server writes them into VIDEO_DIR, and the room player plays them like X videos (<video> element).
// Files are deleted after VIDEO_TTL_HOURS unless a room still has them as current or queued; when the disk budget
// (VIDEO_TOTAL_GB) is full, the oldest unused files are removed first.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const DIR = process.env.VIDEO_DIR || path.join(__dirname, 'data', 'videos');
const TOTAL_BYTES = (Number(process.env.VIDEO_TOTAL_GB) || 10) * 1024 ** 3;
const MAX_BYTES = Math.min((Number(process.env.VIDEO_MAX_MB) || 2048) * 1024 * 1024, TOTAL_BYTES);
// The disk is shared with other services: an upload is refused if it would leave less than this free.
const DISK_RESERVE = (Number(process.env.VIDEO_DISK_RESERVE_GB) || 1) * 1024 ** 3;
const TTL = (Number(process.env.VIDEO_TTL_HOURS) || 72) * 3600 * 1000;
const CHUNK = 8 * 1024 * 1024;
const STALE_UPLOAD = 10 * 60 * 1000; // an upload with no chunk for this long is dropped
const THUMB_MAX_BYTES = 200 * 1024;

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
const uploads = new Map(); // id -> { id, token, owner, size, type, title, received: Set, fd, touched }
let enabled = false;

const filePath = (id, ext) => path.join(DIR, `${id}.${ext}`);
const usedBytes = () =>
  [...files.values()].reduce((sum, f) => sum + f.size, 0) + [...uploads.values()].reduce((sum, u) => sum + u.size, 0);
const chunkCount = (size) => Math.ceil(size / CHUNK);

async function removeFile(id) {
  const room = files.get(id)?.room;
  files.delete(id);
  if (room) onChange(room);
  await Promise.all(['vid', 'jpg', 'json'].map((ext) => fsp.rm(filePath(id, ext), { force: true })));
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
    if (ext === 'part' || !ID_RE.test(id)) {
      await fsp.rm(path.join(DIR, name), { force: true });
      continue;
    }
    if (ext !== 'json') continue;
    try {
      const meta = JSON.parse(await fsp.readFile(path.join(DIR, name), 'utf8'));
      const { size } = await fsp.stat(filePath(id, 'vid'));
      if (size !== meta.size) throw new Error('size');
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
  if (!meta || (ext && (ext !== 'jpg' || !meta.thumb))) return res.status(404).end();
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400' });
  res.type(ext ? 'image/jpeg' : meta.type);
  res.sendFile(filePath(id, ext ? 'jpg' : 'vid'), { cacheControl: false, lastModified: false }, (err) => {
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
    sources: [{ url: `/video-file/${id}`, bitrate: 0 }],
  };
}

// A room's uploads, newest first.
function list(room) {
  return [...files.values()]
    .filter((f) => f.room === room)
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
