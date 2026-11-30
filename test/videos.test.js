// Video file upload: chunks over HTTP, queue item, range playback, disk budget, persistence across restarts.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startServer, client, ack } = require('./helpers');

const CHUNK = 8 * 1024 * 1024;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sesli-oda-videos-'));
// A fake mp4: "ftyp" at offset 4 is all the server checks. Two and a bit chunks.
const file = Buffer.alloc(2 * CHUNK + 12345, 7);
file.write('\0\0\0\x20ftypisom', 0, 'latin1');
// Budget fits one file but not two.
const env = { VIDEO_DIR: dir, VIDEO_TOTAL_GB: String((file.length * 1.5) / 1024 ** 3) };

let srv;
const sockets = [];
before(async () => { srv = await startServer({ env }); });
after(async () => {
  for (const s of sockets) s.close();
  await srv?.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function joined(name) {
  const s = await client(srv.url, name);
  sockets.push(s);
  s.media = null;
  s.on('media', (m) => (s.media = m));
  assert.equal((await ack(s, 'join', { token: s.token, clientId: `v-${name}`, room: 'genel' })).error, undefined);
  return s;
}

async function upload(s, buf, name = 'Tatil_videosu.mp4') {
  const b = await ack(s, 'video:begin', { name, size: buf.length, type: 'video/mp4' });
  if (b.error) return b;
  const count = Math.ceil(buf.length / b.chunk);
  for (let i = 0; i < count; i++) {
    const res = await fetch(`${srv.url}/video-upload/${b.id}/${i}`, {
      method: 'PUT',
      headers: { 'x-upload-token': b.token },
      body: buf.subarray(i * b.chunk, (i + 1) * b.chunk),
    });
    assert.equal(res.status, 204);
  }
  const thumb = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  return { ...(await ack(s, 'video:finish', { id: b.id, token: b.token, thumb }, 10000)), id: b.id };
}

test('config tells the client the upload limit (never above the total budget)', async () => {
  const config = await (await fetch(`${srv.url}/config`)).json();
  assert.ok(Math.abs(config.videoUpload - file.length * 1.5) < 2, String(config.videoUpload));
});

test('bad requests are refused', async () => {
  const ali = await joined('Ali');
  assert.match((await ack(ali, 'video:begin', { name: 'a.avi', size: 10, type: 'video/avi' })).error, /desteklenmiyor/);
  assert.match((await ack(ali, 'video:begin', { name: 'a.mp4', size: 3 * 1024 ** 3, type: 'video/mp4' })).error, /çok büyük/);
  const b = await ack(ali, 'video:begin', { name: 'a.mp4', size: 100, type: 'video/mp4' });
  assert.ok(b.id && b.token);
  assert.match((await ack(ali, 'video:begin', { name: 'b.mp4', size: 100, type: 'video/mp4' })).error, /hâlâ sürüyor/);
  const put = (token, body, index = 0) =>
    fetch(`${srv.url}/video-upload/${b.id}/${index}`, { method: 'PUT', headers: { 'x-upload-token': token }, body });
  assert.equal((await put('wrong', 'x')).status, 404);
  assert.equal((await put(b.token, 'x', 1)).status, 400);
  assert.equal((await put(b.token, Buffer.alloc(200)).catch(() => ({ status: 413 }))).status, 413);
  // Not a video: right size, wrong bytes
  assert.equal((await put(b.token, Buffer.alloc(100))).status, 204);
  assert.match((await ack(ali, 'video:finish', { id: b.id, token: b.token })).error, /video gibi görünmüyor/);
  assert.equal(fs.readdirSync(dir).length, 0);
});

test('an uploaded video is queued, served with ranges and kept while in use', async () => {
  const ali = await joined('Ali2');
  const res = await upload(ali, file);
  assert.equal(res.error, undefined);
  await new Promise((r) => setTimeout(r, 200));
  const cur = ali.media.current;
  assert.equal(cur.videoId, `f:${res.id}`);
  assert.equal(cur.title, 'Tatil videosu');
  assert.equal(cur.thumb, `/video-file/${res.id}.jpg`);

  const full = await fetch(srv.url + cur.sources[0].url);
  assert.equal(full.headers.get('content-type'), 'video/mp4');
  assert.ok(Buffer.from(await full.arrayBuffer()).equals(file));
  const part = await fetch(srv.url + cur.sources[0].url, { headers: { range: 'bytes=100-199' } });
  assert.equal(part.status, 206);
  assert.equal((await part.arrayBuffer()).byteLength, 100);
  assert.equal((await fetch(srv.url + cur.thumb)).status, 200);

  // Budget is full and the first video is playing: the second one cannot push it out.
  assert.match((await upload(ali, file, 'iki.mp4')).error, /yer kalmadı/);

  // Playing it again from history works while the file exists.
  const before = ali.media.queue.length;
  ali.emit('media:add', `f:${res.id}`);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(ali.media.queue.length, before + 1);
});

test('files survive a restart; a missing file gives a notice', async () => {
  await srv.stop();
  srv = await startServer({ env });
  const veli = await joined('Veli');
  const id = fs.readdirSync(dir).find((n) => n.endsWith('.json')).split('.')[0];
  assert.equal((await fetch(`${srv.url}/video-file/${id}`)).status, 200);
  const notice = new Promise((r) => veli.once('notice', r));
  veli.emit('media:add', 'f:00000000-0000-0000-0000-000000000000');
  assert.match(await notice, /artık sunucuda yok/);
});
