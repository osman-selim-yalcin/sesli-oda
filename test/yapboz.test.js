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

test('Yapboz ilerleme: başta 0, hepsi tek grup olunca 100 ve bitti', () => {
  const p = make('kolay');
  assert.equal(Y.progress(p), 0);
  assert.equal(Y.done(p), false);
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
