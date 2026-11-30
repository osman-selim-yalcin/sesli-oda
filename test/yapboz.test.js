// Yapboz: saf kurallar (public/yapboz-core.js) ve sunucu akışı (games/yapboz.js).
require('./preload');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const Y = require('../public/yapboz-core');

// Deterministik rastgele (testler için)
const seeded = (s) => () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);

function make(level = 'orta', w = 1600, h = 1200, seed = 7) {
  const { cols, rows } = Y.grid(level, w, h);
  const n = cols * rows;
  const p = { id: 'p1', name: 'Test', image: 'x', level, w, h, cols, rows, seed, x: Array(n).fill(0), y: Array(n).fill(0), g: Array(n).fill(0), done: false, by: 'Ali', at: 1 };
  Y.scatter(p, seeded(seed));
  return p;
}
const pw = (p) => p.w / p.cols;
const ph = (p) => p.h / p.rows;

test('Yapboz ızgara: üç seviye her oranda hedefin ±%10 içinde', () => {
  for (const [level, target] of Object.entries(Y.LEVELS)) {
    for (const [w, h] of [[1000, 1000], [1600, 1200], [900, 1600]]) {
      const { cols, rows } = Y.grid(level, w, h);
      assert.ok(Math.abs(cols * rows - target) <= target * 0.1, `${level} ${w}x${h}: ${cols}x${rows}`);
      const ratio = (w / cols) / (h / rows);
      assert.ok(ratio > 0.7 && ratio < 1.43, `kareye yakın parça ${ratio}`);
    }
  }
  const k = Y.grid('kolay', 1600, 1200);
  assert.ok(k.cols > k.rows);
  assert.deepEqual(Y.LEVELS, { kolay: 100, orta: 300, zor: 500 });
});

test('Yapboz kesim: aynı tohum aynı kenarlar, boylar ve değerler doğru', () => {
  const a = Y.edges(10, 8, 42);
  assert.deepEqual(a, Y.edges(10, 8, 42));
  assert.notDeepEqual(a, Y.edges(10, 8, 43));
  assert.equal(a.h.length, 9 * 8);
  assert.equal(a.v.length, 10 * 7);
  assert.ok([...a.h, ...a.v].every((e) => e === 1 || e === -1));
});

test('Yapboz saçma: hiçbir parça çerçevede değil, hepsi sınır içinde, her biri kendi grubunda', () => {
  const p = make('orta');
  const b = Y.bounds(p.w, p.h);
  for (let i = 0; i < p.x.length; i++) {
    const inFrame = p.x[i] < p.w && p.x[i] + pw(p) > 0 && p.y[i] < p.h && p.y[i] + ph(p) > 0;
    assert.ok(!inFrame, `parça ${i} çerçevede`);
    assert.ok(p.x[i] >= b.x0 && p.x[i] + pw(p) <= b.x1 && p.y[i] >= b.y0 && p.y[i] + ph(p) <= b.y1, `parça ${i} sınır dışı`);
    assert.equal(p.g[i], i);
    assert.ok(Number.isInteger(p.x[i]) && Number.isInteger(p.y[i]));
  }
});

test('Yapboz grup taşıma: göreli konum korunur, sınıra kırpılır, NaN reddedilir', () => {
  const p = make('kolay');
  // 0 ve 1'i elle birleştir
  const h0 = Y.home(p, 0);
  const h1 = Y.home(p, 1);
  p.x[1] = p.x[0] + (h1.x - h0.x); p.y[1] = p.y[0] + (h1.y - h0.y); p.g[1] = 0;
  assert.equal(Y.moveGroup(p, 0, 100, 200), true);
  assert.equal(p.x[0], 100); assert.equal(p.y[0], 200);
  assert.equal(p.x[1] - p.x[0], h1.x - h0.x);
  assert.equal(Y.moveGroup(p, 0, 1e9, 1e9), true);
  const b = Y.bounds(p.w, p.h);
  assert.ok(Math.max(p.x[0], p.x[1]) + pw(p) <= b.x1 + 1);
  assert.equal(Y.moveGroup(p, 0, NaN, 0), false);
  assert.equal(Y.moveGroup(p, 0, Infinity, 0), false);
  assert.deepEqual(Y.members(p, 0), [0, 1]);
});

test('Yapboz yapışma: tolerans içindeki komşu birleşir ve hizalanır, dışındaki ya da tutulan birleşmez', () => {
  const p = make('kolay');
  const d = Y.home(p, 1).x - Y.home(p, 0).x;
  const place = (err) => { p.x[1] = p.x[0] + d + Math.round(err); p.y[1] = p.y[0]; };
  place(0.3 * pw(p));
  assert.equal(Y.snap(p, 1, new Set()), null);
  place(0.2 * pw(p));
  assert.equal(Y.snap(p, 1, new Set([0])), null, 'tutulan gruba yapışılmaz');
  assert.equal(Y.snap(p, 1, new Set()), 0);
  assert.equal(p.g[1], 0);
  assert.equal(p.x[1] - p.x[0], d, 'hizalandı');
  // zincir: 2'yi 1'in yanına, 2 ile 3'ü de birbirine doğru koy; 3 bırakılınca hepsi birleşir
  const c = p.cols;
  const down = Y.home(p, c).y - Y.home(p, 0).y;
  p.x[c] = p.x[0]; p.y[c] = p.y[0] + down + 5; // 0'ın altı
  assert.equal(Y.snap(p, c, new Set()), 0);
  assert.deepEqual(Y.members(p, 0).sort((a, b) => a - b), [0, 1, c]);
});

test('Yapboz yapışma zinciri: bırakılan grup iki ayrı grubu birden yakalar', () => {
  const p = make('kolay');
  const d = Y.home(p, 1).x - Y.home(p, 0).x;
  // 0 ve 2 yerinde, 1 aralarına bırakılıyor
  p.x[2] = p.x[0] + 2 * d; p.y[2] = p.y[0];
  p.x[1] = p.x[0] + d + 3; p.y[1] = p.y[0] - 2;
  const g = Y.snap(p, 1, new Set());
  assert.equal(g, 0);
  assert.deepEqual(Y.members(p, 0).sort((a, b) => a - b), [0, 1, 2]);
});

// Bir parçayı ötekinin sağına (dc=1) ya da altına (dr=1) tam hizalı koyar.
const besideOf = (p, i, j, dc, dr, err = 0) => { p.x[i] = p.x[j] + dc * Math.round(pw(p)) + err; p.y[i] = p.y[j] + dr * Math.round(ph(p)) + err; };

test('Yapboz yanlış birleşme: komşusu olmayan parça yanına hizalı bırakılınca yapışır ama ilerleme saymaz', () => {
  const p = make('kolay');
  p.x[0] = 0 - 400; p.y[0] = -300;
  // ilk satırdan, 0'ın komşusu olmayan ve sol kenarı 0'ın sağ kenarına geçen bir parça
  const k = [...Array(p.cols).keys()].slice(2).find((i) => Y.fits(p, i, 0, 1, 0));
  assert.ok(k, 'geçen parça var');
  besideOf(p, k, 0, 1, 0, 4);
  const g = Y.snap(p, k, new Set());
  assert.equal(g, 0);
  assert.equal(p.g[k], 0);
  assert.equal(p.x[k] - p.x[0], Math.round(pw(p)), 'hizalandı');
  assert.equal(p.y[k], p.y[0]);
  assert.equal(Y.progress(p), 0);
  assert.equal(Y.done(p), false);
});

test('Yapboz yanlış birleşme: girinti-çıkıntı uymazsa (çıkıntıya çıkıntı ya da düz kenar) yapışmaz', () => {
  const p = make('kolay');
  p.x[0] = -400; p.y[0] = -300;
  const bad = [...Array(p.cols).keys()].slice(2).find((i) => !Y.fits(p, i, 0, 1, 0));
  assert.ok(bad, 'uymayan parça var');
  besideOf(p, bad, 0, 1, 0, 3);
  assert.equal(Y.snap(p, bad, new Set()), null, 'çıkıntı çıkıntıya');
  const flat = p.cols * 2; // ilk sütun: sol kenarı düz
  besideOf(p, flat, 0, 1, 0, 3);
  assert.equal(Y.snap(p, flat, new Set()), null, 'düz kenar');
  assert.equal(Y.fits(p, 1, 0, 1, 0), true, 'doğru komşu her zaman geçer');
  assert.equal(Y.fits(p, p.cols, 0, 0, 1), true);
});

test('Yapboz yanlış birleşme: dolu hücreye yapışılmaz, doğru komşu yanlıştan önce gelir', () => {
  const p = make('kolay');
  p.x[0] = -400; p.y[0] = -300;
  const d = Y.home(p, 1).x - Y.home(p, 0).x;
  p.x[1] = p.x[0] + d; p.y[1] = p.y[0];
  assert.equal(Y.snap(p, 1, new Set()), 0);
  // 7, 1'in durduğu yere: 0'ın sağı dolu, yapışmaz
  p.x[7] = p.x[1] + 2; p.y[7] = p.y[1] + 1;
  assert.equal(Y.snap(p, 7, new Set()), null);
  assert.equal(p.g[7], 7);
});

test('Yapboz koparma: ortadaki parça çıkınca kalanlar bağlantılarına göre ayrılır, kimlik üyeden', () => {
  const p = make('kolay');
  const d = Y.home(p, 1).x - Y.home(p, 0).x;
  const e = Y.home(p, 2).x - Y.home(p, 1).x;
  p.x[0] = -400; p.y[0] = -300;
  p.x[1] = p.x[0] + d; p.y[1] = p.y[0];
  p.x[2] = p.x[1] + e; p.y[2] = p.y[0];
  p.g[1] = 0; p.g[2] = 0;
  const changed = Y.detach(p, 1);
  assert.equal(p.g[1], 1);
  assert.equal(p.g[0], 0);
  assert.equal(p.g[2], 2, 'kopuk kalan ayrı grup');
  assert.deepEqual(changed.map(([i]) => i).sort(), [0, 1, 2]);
  assert.deepEqual(changed.find(([i]) => i === 2), [2, 2]);
  // kimliği taşıyan parça çıkınca kalan grup en küçük üyesinin kimliğini alır
  p.g[1] = 0; p.g[2] = 0;
  Y.detach(p, 0);
  assert.equal(p.g[0], 0);
  assert.equal(p.g[1], 1);
  assert.equal(p.g[2], 1);
  // tek parçalı grupta değişiklik yok
  assert.deepEqual(Y.detach(p, 9), []);
});

test('Yapboz ilerleme: başta 0, hepsi tek grup olunca 100 ve bitti', () => {
  const p = make('kolay');
  assert.equal(Y.progress(p), 0);
  assert.equal(Y.done(p), false);
  p.g[1] = 0;
  assert.equal(Y.progress(p), 0, 'aynı grup ama yanlış yerde: sayılmaz');
  p.x[1] = p.x[0] + Y.home(p, 1).x - Y.home(p, 0).x; p.y[1] = p.y[0];
  assert.equal(Y.progress(p), 1, 'ilk doğru birleşme %1');
  p.g[1] = 1;
  for (let i = 0; i < p.x.length; i++) { const h = Y.home(p, i); p.x[i] = h.x; p.y[i] = h.y; p.g[i] = 0; }
  assert.equal(Y.progress(p), 100);
  assert.equal(Y.done(p), true);
});

test('Yapboz kayıt: encode/decode gidiş-dönüş, bozuk kayıt null', () => {
  const p = make('kolay');
  const q = Y.decode(JSON.parse(JSON.stringify(Y.encode(p))));
  assert.deepEqual(q, p);
  assert.equal(Y.decode(null), null);
  assert.equal(Y.decode('x'), null);
  assert.equal(Y.decode({ ...Y.encode(p), x: [1, 2] }), null);
  assert.equal(Y.decode({ ...Y.encode(p), level: 'süper' }), null);
});

// ---------- Sunucu ----------
const fs = require('node:fs');
const path = require('node:path');
const { startServer, client, ack, http } = require('./helpers');
const JPEG = fs.readFileSync(path.join(__dirname, 'fixtures/yapboz.jpg')); // 240 × 160
const games = require('../games/yapboz');

let srv;
const sockets = [];
before(async () => {
  srv = await startServer({ env: { YAPBOZ_LOCK_MS: '300', YAPBOZ_UPLOAD_COOLDOWN_MS: '0' } });
});
after(async () => {
  for (const s of sockets) s.close();
  await srv?.stop();
});

let seq = 0;
async function joined(id, name) {
  const s = await client(srv.url, name);
  sockets.push(s);
  const r = await ack(s, 'join', { token: s.token, clientId: name, room: id });
  assert.equal(r.error, undefined, JSON.stringify(r));
  s.joinRes = r;
  return s;
}
const until = (s, event, ok = () => true, ms = 4000) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => { s.off(event, on); reject(new Error(`${event} gelmedi`)); }, ms);
  function on(data) {
    if (!ok(data)) return;
    clearTimeout(timer);
    s.off(event, on);
    resolve(data);
  }
  s.on(event, on);
});
const none = (s, event, ms = 300) => new Promise((resolve, reject) => {
  const on = (d) => { s.off(event, on); reject(new Error(`beklenmeyen ${event}: ${JSON.stringify(d)}`)); };
  s.on(event, on);
  setTimeout(() => { s.off(event, on); resolve(); }, ms);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function room() {
  const r = await http(srv.url, 'POST', '/rooms', { token: 'test:osyalcin', body: { name: `Yapboz ${++seq}` } });
  return r.json.room.id;
}
const create = (s, extra = {}) => ack(s, 'yapboz:create', { level: 'kolay', data: JPEG, type: 'image/jpeg', name: 'Ada', ...extra });

test('Yapboz sunucu: oluşturma listeye düşer, iki kişi açar, kilit, canlı hareket, yapışma', async () => {
  const code = await room();
  const a = await joined(code, `Ali${seq}`);
  const b = await joined(code, `Veli${seq}`);
  assert.deepEqual(a.joinRes.yapboz, []);
  const listed = until(b, 'yapboz:list', (l) => l.length === 1);
  const c = await create(a);
  assert.equal(c.error, undefined, JSON.stringify(c));
  const [sum] = await listed;
  assert.equal(sum.id, c.id);
  assert.equal(sum.name, 'Ada');
  assert.ok(sum.pieces >= 90 && sum.pieces <= 110, `parça ${sum.pieces}`);
  assert.equal(sum.progress, 0);
  assert.equal(sum.done, false);

  const pa = (await ack(a, 'yapboz:open', { id: c.id })).puzzle;
  const pb = (await ack(b, 'yapboz:open', { id: c.id })).puzzle;
  assert.equal(pa.x.length, pa.cols * pa.rows);
  assert.deepEqual(pa.x, pb.x);
  assert.deepEqual(pa.held, {});

  const held = until(b, 'yapboz:held', (h) => h.g === 1 && h.by);
  assert.deepEqual(await ack(a, 'yapboz:grab', { id: c.id, g: 1 }), {});
  assert.equal((await held).by, `Ali${seq}`);
  assert.ok((await ack(b, 'yapboz:grab', { id: c.id, g: 1 })).error, 'ikinci tutan alamaz');

  const moved = until(b, 'yapboz:moved');
  const quiet = none(a, 'yapboz:moved');
  a.emit('yapboz:move', { id: c.id, g: 1, x: -50, y: -60 });
  assert.deepEqual(await moved, { id: c.id, g: 1, x: -50, y: -60 });
  await quiet;

  // 0'ı bilinen bir yere koy, sonra 1'i sağına neredeyse doğru bırak → birleşir. Bırakma yerleri çerçevenin içinde:
  // saçılmada orada parça yoktur, tesadüfi yapışma olmaz.
  const p = pa;
  const d = Y.home(p, 1).x - Y.home(p, 0).x;
  const [cx, cy] = [Math.round(p.w / 2), Math.round(p.h / 2)];
  a.emit('yapboz:drop', { id: c.id, g: 1, x: 5, y: 5 });
  const plain = await until(b, 'yapboz:dropped', (e) => e.from === 1);
  assert.equal(plain.fix, undefined, 'olağan bırakma düzeltme değil');
  assert.deepEqual(await ack(a, 'yapboz:grab', { id: c.id, g: 0 }), {});
  a.emit('yapboz:drop', { id: c.id, g: 0, x: cx, y: cy });
  await until(b, 'yapboz:dropped', (e) => e.from === 0);
  assert.deepEqual(await ack(a, 'yapboz:grab', { id: c.id, g: 1 }), {});
  const dropped = until(b, 'yapboz:dropped', (e) => e.from === 1);
  a.emit('yapboz:drop', { id: c.id, g: 1, x: cx + d + 2, y: cy - 1 });
  const ev = await dropped;
  assert.equal(ev.id, c.id);
  assert.equal(ev.pieces.length, 2, JSON.stringify(ev));
  assert.ok(ev.pieces.every(([, , , g]) => g === ev.pieces[0][3]));
  assert.ok(ev.pieces.some((q) => q[0] === 0) && ev.pieces.some((q) => q[0] === 1));
  const [i0, i1] = [ev.pieces.find((q) => q[0] === 0), ev.pieces.find((q) => q[0] === 1)];
  assert.equal(i1[1] - i0[1], d);
  assert.ok(ev.progress > 0);
  assert.equal(ev.done, false);
  const reopened = (await ack(b, 'yapboz:open', { id: c.id })).puzzle;
  assert.equal(reopened.g[1], reopened.g[0], 'durum sunucuda');
});

test('Yapboz sunucu: tutan kopunca ya da hareketsiz kalınca kilit düşer', async () => {
  const code = await room();
  const a = await joined(code, `Ali${seq}`);
  const b = await joined(code, `Veli${seq}`);
  const { id } = await create(a);
  await ack(a, 'yapboz:open', { id });
  await ack(b, 'yapboz:open', { id });
  await ack(a, 'yapboz:grab', { id, g: 3 });
  const free = until(b, 'yapboz:held', (h) => h.g === 3 && h.by === null);
  a.close();
  await free;
  assert.deepEqual(await ack(b, 'yapboz:grab', { id, g: 3 }), {});
  // 300 ms hareketsizlik
  const timeout = until(b, 'yapboz:held', (h) => h.g === 3 && h.by === null, 2000);
  await timeout;
  assert.deepEqual(await ack(b, 'yapboz:grab', { id, g: 3 }), {});
});

test('Yapboz sunucu: en fazla 10 yapboz, silme, bozuk girdiler yok sayılır', async () => {
  const code = await room();
  const a = await joined(code, `Ali${seq}`);
  const ids = [];
  for (let k = 0; k < 10; k++) {
    const r = await create(a, { level: k % 2 ? 'kolay' : 'orta' });
    assert.equal(r.error, undefined, JSON.stringify(r));
    ids.push(r.id);
  }
  assert.ok((await create(a)).error, '11. yapboz');
  const left = until(a, 'yapboz:list', (l) => l.length === 9);
  assert.deepEqual(await ack(a, 'yapboz:delete', { id: ids[0] }), {});
  await left;

  assert.ok((await create(a, { level: 'süper' })).error);
  assert.ok((await create(a, { data: Buffer.from('not an image at all') })).error);
  assert.ok((await create(a, { data: Buffer.alloc(3 * 1024 * 1024 + 10, 0xff) })).error, 'çok büyük');
  assert.ok((await create(a, { data: undefined, preset: 'uydurma' })).error);
  assert.ok((await ack(a, 'yapboz:open', { id: 'yok' })).error);

  const id = ids[1];
  const before = (await ack(a, 'yapboz:open', { id })).puzzle;
  assert.ok((await ack(a, 'yapboz:grab', { id, g: 99999 })).error);
  assert.ok((await ack(a, 'yapboz:grab', { id: ids[2], g: 0 })).error, 'açmadığı yapboz');
  await ack(a, 'yapboz:grab', { id, g: 0 });
  a.emit('yapboz:move', { id, g: 0, x: NaN, y: 5 });
  a.emit('yapboz:move', { id, g: 0, x: 'a', y: {} });
  a.emit('yapboz:move', { id: 'yok', g: 0, x: 1, y: 1 });
  a.emit('yapboz:drop', { id, g: 0, x: Infinity, y: 1 });
  a.emit('yapboz:delete', null);
  await sleep(200);
  const after_ = (await ack(a, 'yapboz:open', { id })).puzzle;
  // Saçılmada 0 tesadüfen bir parçanın yanına hizalı düşmüşse bırakmada yapışıp kayabilir; yapışmadıysa yeri aynı.
  if (after_.g.filter((v) => v === after_.g[0]).length === 1) {
    assert.equal(after_.x[0], before.x[0]);
    assert.equal(after_.y[0], before.y[0]);
  }
});

test('Yapboz sunucu: yüklenen resim adresinden sunulur, uydurma adres 404', async () => {
  const code = await room();
  const a = await joined(code, `Ali${seq}`);
  const { id } = await create(a);
  const { puzzle } = await ack(a, 'yapboz:open', { id });
  assert.match(puzzle.image, /^\/yapboz-img\/[\w-]{36}$/);
  assert.equal(puzzle.w, 240);
  assert.equal(puzzle.h, 160);
  const res = await fetch(srv.url + puzzle.image);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/jpeg');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(Buffer.compare(Buffer.from(await res.arrayBuffer()), JPEG), 0);
  assert.equal((await fetch(srv.url + '/yapboz-img/00000000-0000-0000-0000-000000000000')).status, 404);
});

test('Yapboz kayıt yükleme: bozuk kayıtlar atlanır, geçerliler listelenir', () => {
  const saved = [];
  const mod = games.create({ io: { to: () => ({ emit() {} }) }, getRoom: () => null, postSystem() {}, store: { save: (...a) => saved.push(a), putFile() {}, getFile: async () => null, deleteFile() {} } });
  const p = make('kolay');
  mod.load('oda', [Y.encode(p), { bozuk: 1 }, null, 'x']);
  const list = mod.summaries('oda');
  assert.equal(list.length, 1);
  assert.equal(list[0].id, p.id);
  mod.load('oda2', 'bozuk');
  assert.deepEqual(mod.summaries('oda2'), []);
});

test('Yapboz hazır set: dosyalar var, boyutlar doğru, lisans ve yazar dolu', () => {
  const ART = require('../public/art/yapboz/index.js');
  assert.ok(ART.length >= 12);
  assert.equal(new Set(ART.map((a) => a.key)).size, ART.length);
  for (const a of ART) {
    const buf = fs.readFileSync(path.join(__dirname, '../public/art/yapboz', a.file));
    assert.deepEqual(games.jpegSize(buf), { w: a.w, h: a.h }, a.key);
    assert.ok(fs.existsSync(path.join(__dirname, '../public/art/yapboz', a.thumb)), a.thumb);
    assert.ok(a.credit && a.license && a.source && a.name && a.nameEn, a.key);
    assert.ok(buf.length < 3 * 1024 * 1024, `${a.key} çok büyük`);
    // yüksek çözünürlüklü sürüm: aynı oran, en az 1,3 kat büyük
    const hd = games.jpegSize(fs.readFileSync(path.join(__dirname, '../public/art/yapboz', a.hd)));
    assert.ok(hd && hd.w >= a.w * 1.3, `${a.key} hd ${JSON.stringify(hd)}`);
    assert.ok(Math.abs(hd.w / hd.h - a.w / a.h) < 0.002, `${a.key} hd oranı`);
  }
});

test('Yapboz sunucu: hazır resimle oluşturma', async () => {
  const ART = require('../public/art/yapboz/index.js');
  const code = await room();
  const a = await joined(code, `Ali${seq}`);
  const r = await ack(a, 'yapboz:create', { level: 'zor', preset: ART[0].key });
  assert.equal(r.error, undefined, JSON.stringify(r));
  const { puzzle } = await ack(a, 'yapboz:open', { id: r.id });
  assert.equal(puzzle.image, `/art/yapboz/${ART[0].file}`);
  assert.equal(puzzle.name, ART[0].name);
  assert.ok(puzzle.cols * puzzle.rows >= 450 && puzzle.cols * puzzle.rows <= 550);
  const [sum] = (await ack(a, 'yapboz:list', null));
  assert.equal(sum.thumb, `/art/yapboz/${ART[0].thumb}`);
  assert.equal((await fetch(srv.url + puzzle.image)).status, 200);
});

// JPEG'in SOF başlığındaki boyutu değiştirir (içerik aynı kalır).
function withSize(buf, w, h) {
  const b = Buffer.from(buf);
  let i = 2;
  while (i + 9 < b.length) {
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { b.writeUInt16BE(h, i + 5); b.writeUInt16BE(w, i + 7); return b; }
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error('SOF yok');
}

test('Yapboz sunucu: başlığında dev ya da çok uzun boyut yazan resim reddedilir', async () => {
  const code = await room();
  const a = await joined(code, `Ali${seq}`);
  assert.deepEqual(games.jpegSize(withSize(JPEG, 65535, 65535)), { w: 65535, h: 65535 });
  assert.ok((await create(a, { data: withSize(JPEG, 65535, 65535) })).error, 'dev boyut');
  assert.ok((await create(a, { data: withSize(JPEG, 4801, 1600) })).error, '4800 üstü');
  assert.ok((await create(a, { data: withSize(JPEG, 100, 2400) })).error, '1:24 oran');
  assert.equal((await create(a, { data: withSize(JPEG, 2400, 1600) })).error, undefined, '2400 × 1600 geçer');
  // büyük resim olduğu gibi saklanır, yapbozun dünyası uzun kenarı 2400 olacak biçimde küçülür (istemci resmi ölçekler)
  const big = await create(a, { data: withSize(JPEG, 4800, 3000) });
  assert.equal(big.error, undefined, '4800 × 3000 geçer');
  const pz = (await ack(a, 'yapboz:open', { id: big.id })).puzzle;
  assert.deepEqual([pz.w, pz.h], [2400, 1500]);
});

test('Yapboz sunucu: kilit zaman aşımında tutana doğru konum gönderilir, kilitsiz hareket düzeltilir', async () => {
  const code = await room();
  const a = await joined(code, `Ali${seq}`);
  const { id } = await create(a);
  const { puzzle } = await ack(a, 'yapboz:open', { id });
  await ack(a, 'yapboz:grab', { id, g: 5 });
  const fix = until(a, 'yapboz:dropped', (e) => e.from === 5, 2000);
  const ev = await fix; // 300 ms hareketsizlik
  const p5 = ev.pieces.find((q) => q[0] === 5);
  assert.deepEqual([p5[1], p5[2]], [puzzle.x[5], puzzle.y[5]], 'sunucudaki yer');
  assert.equal(ev.fix, true, 'düzeltme işaretli (istemci sürüklemeyi yalnız bunda bırakır)');
  // kilit yokken gelen bırakma: tutmayana düzeltme döner, sunucu konumu değişmez
  const fix2 = until(a, 'yapboz:dropped', (e) => e.from === 5);
  a.emit('yapboz:drop', { id, g: 5, x: 10, y: 10 });
  const ev2 = await fix2;
  const q5 = ev2.pieces.find((q) => q[0] === 5);
  assert.deepEqual([q5[1], q5[2]], [puzzle.x[5], puzzle.y[5]]);
  assert.equal(ev2.fix, true);
});

test('Yapboz kalıcılık: resim depoya yüklenemezse yapboz açılmaz', async () => {
  const io = { to: () => ({ emit() {} }), in: () => ({ socketsLeave() {} }) };
  const handlers = {};
  const socket = { id: 's1', on: (e, f) => { handlers[e] = f; }, join() {}, leave() {}, to: () => ({ emit() {} }) };
  const room_ = { code: 'oda', users: new Map([['s1', { name: 'Ali' }]]) };
  const mod = games.create({
    io, getRoom: () => room_, postSystem() {},
    store: { save() {}, putFile: async () => false, getFile: async () => null, deleteFile() {} },
    IMAGE_TYPES: { 'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 },
  });
  mod.bind(socket, () => 'oda');
  const res = await new Promise((r) => handlers['yapboz:create']({ level: 'kolay', data: JPEG, type: 'image/jpeg' }, r));
  assert.ok(res.error, JSON.stringify(res));
  assert.deepEqual(mod.summaries('oda'), []);
});

test('Yapboz sunucu: tek parça tutma gruptan koparır, ötekilere bölünme gider', async () => {
  const code = await room();
  const a = await joined(code, `Tek${seq}`);
  const b = await joined(code, `Grup${seq}`);
  const c = await create(a);
  const p = (await ack(a, 'yapboz:open', { id: c.id })).puzzle;
  await ack(b, 'yapboz:open', { id: c.id });
  const d = Y.home(p, 1).x - Y.home(p, 0).x;
  const [cx, cy] = [Math.round(p.w / 2), Math.round(p.h / 2)]; // çerçeve içi: saçılmada orada parça yok
  assert.deepEqual(await ack(a, 'yapboz:grab', { id: c.id, g: 0 }), {});
  a.emit('yapboz:drop', { id: c.id, g: 0, x: cx, y: cy });
  await until(b, 'yapboz:dropped', (e) => e.from === 0);
  assert.deepEqual(await ack(a, 'yapboz:grab', { id: c.id, g: 1 }), {});
  const joinedEv = until(b, 'yapboz:dropped', (e) => e.from === 1);
  a.emit('yapboz:drop', { id: c.id, g: 1, x: cx + d, y: cy });
  const ev = await joinedEv;
  const g = ev.pieces[0][3];
  assert.ok(ev.pieces.some((q) => q[0] === 1) && ev.pieces.some((q) => q[0] === 0));
  assert.ok((await ack(a, 'yapboz:grab', { id: c.id, g, piece: 999 })).error, 'grupta olmayan parça');
  const split = until(b, 'yapboz:split');
  const res = await ack(a, 'yapboz:grab', { id: c.id, g, piece: 1 });
  assert.deepEqual(res, { g: 1 });
  const sp = await split;
  assert.equal(sp.id, c.id);
  assert.deepEqual(sp.pieces.find(([i]) => i === 1), [1, 1]);
  const now = (await ack(b, 'yapboz:open', { id: c.id })).puzzle;
  assert.notEqual(now.g[1], now.g[0], 'sunucuda koptu');
  assert.equal(now.held[1], `Tek${seq}`);
});
