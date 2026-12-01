// Oynatma hızı: odanın hızıdır, herkese yayılır; YouTube'da 2x üstü ve listede olmayan hız reddedilir,
// sonraki video normal hızla başlar.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, client, ack } = require('./helpers');

let srv;
const sockets = [];

before(async () => { srv = await startServer(); });
after(async () => {
  for (const s of sockets) s.close();
  await srv?.stop();
});

function mediaWhere(s, pred, ms = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { s.off('media', on); reject(new Error('media olayı gelmedi')); }, ms);
    function on(m) { if (pred(m)) { clearTimeout(timer); s.off('media', on); resolve(m); } }
    s.on('media', on);
  });
}

test('hız herkese yayılır, geçersiz hız reddedilir, sonraki video 1x başlar', async () => {
  const ali = await client(srv.url, 'Ali');
  const veli = await client(srv.url, 'Veli');
  sockets.push(ali, veli);
  assert.equal((await ack(ali, 'join', { token: ali.token, clientId: 's1', room: 'genel' })).error, undefined);
  assert.equal((await ack(veli, 'join', { token: veli.token, clientId: 's2', room: 'genel' })).error, undefined);

  let m = mediaWhere(ali, (x) => x.current?.videoId === 'dQw4w9WgXcQ');
  ali.emit('media:add', 'dQw4w9WgXcQ');
  assert.equal((await m).rate, 1);
  m = mediaWhere(ali, (x) => x.queue.length === 1);
  ali.emit('media:add', 'jNQXAC9IVRw');
  await m;

  m = mediaWhere(ali, (x) => x.position === 100);
  ali.emit('media:seek', 100);
  await m;

  // Veli 1.5x seçer: Ali de görür; konum hız değiştiği anda dondurulur
  m = mediaWhere(ali, (x) => x.rate === 1.5);
  veli.emit('media:rate', 1.5);
  const fast = await m;
  assert.ok(fast.position >= 100 && fast.position < 102, String(fast.position));
  assert.equal(fast.playing, true);

  // YouTube'da 3x ve listede olmayan hız yok sayılır; ardından gelen geçerli hız ilk yayındır
  const seen = [];
  const on = (x) => seen.push(x.rate);
  ali.on('media', on);
  veli.emit('media:rate', 3);
  veli.emit('media:rate', 2.5);
  veli.emit('media:rate', '2');
  m = mediaWhere(ali, (x) => x.rate === 2);
  veli.emit('media:rate', 2);
  await m;
  ali.off('media', on);
  assert.deepEqual(seen, [2]);

  m = mediaWhere(ali, (x) => x.current?.videoId === 'jNQXAC9IVRw');
  ali.emit('media:next');
  assert.equal((await m).rate, 1);
});
