'use strict';
// Yapboz: oyunun saf kuralları. Sunucu (games/yapboz.js) require eder, tarayıcı <script> ile yükler (public/yapboz.js
// parça şekillerini ve çözülmüş konumları bunlarla çizer; konum, birleşme ve bitiş kararı sunucunundur).
//
// Yapboz p = { id, name, image, level, w, h, cols, rows, seed, x[], y[], g[], done, by, at }.
// Dünya koordinatı resim pikselidir: çözülmüş resim (0,0)-(w,h) çerçevesini kaplar, çevresinde her yanda
// max(w,h)·MARGIN kadar saçılma alanı vardır. x[i], y[i]: i. parçanın kutusunun sol üst köşesi (tam sayı).
// g[i]: parçanın grubu; birleşen parçalar aynı grupta, birbirine göre çözülmüş konumdadır. Grubun kimliği,
// içindeki en küçük parça numarası değil, birleşmede küçük olan grup kimliğidir (yalnız eşitlik önemli).
// Parça i'nin ızgaradaki yeri: sütun i % cols, satır ⌊i / cols⌋. Döndürme yok.

const YAPBOZ = (() => {
  const LEVELS = { kolay: 100, orta: 300, zor: 500 };
  const SNAP = 0.25;   // parça kenarının bu oranı kadar hatayla bırakılan komşu yapışır
  const MARGIN = 0.6;  // saçılma alanı: resmin uzun kenarının bu oranı kadar her yanda

  // Resim oranına göre kareye yakın parçalı ızgara; parça sayısı hedefe olabildiğince yakın.
  function grid(level, w, h) {
    const n = LEVELS[level];
    let best = null;
    for (let cols = 2; cols <= 80; cols++) {
      const r = (cols * h) / w;
      for (const rows of [Math.max(2, Math.floor(r)), Math.max(2, Math.ceil(r))]) {
        const off = Math.abs(cols * rows - n) / n;
        const score = Math.abs(Math.log((w / cols) / (h / rows))) + off * 0.5 + (off > 0.1 ? 10 : 0);
        if (!best || score < best.score) best = { cols, rows, score };
      }
    }
    return { cols: best.cols, rows: best.rows };
  }

  function mulberry32(a) {
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Kenarlardaki çıkıntıların yönü (1: sağa/aşağı çıkıntı, -1: girinti). h[r*(cols-1)+c]: c ile c+1 arasındaki dikey
  // kenar; v[r*cols+c]: r ile r+1 arasındaki yatay kenar.
  function edges(cols, rows, seed) {
    const rnd = mulberry32(seed);
    const h = Array.from({ length: (cols - 1) * rows }, () => (rnd() < 0.5 ? 1 : -1));
    const v = Array.from({ length: cols * (rows - 1) }, () => (rnd() < 0.5 ? 1 : -1));
    return { h, v };
  }

  function bounds(w, h) {
    const m = Math.round(Math.max(w, h) * MARGIN);
    return { x0: -m, y0: -m, x1: w + m, y1: h + m };
  }

  const size = (p) => ({ pw: p.w / p.cols, ph: p.h / p.rows });

  function home(p, i) {
    const { pw, ph } = size(p);
    return { x: Math.round((i % p.cols) * pw), y: Math.round(Math.floor(i / p.cols) * ph) };
  }

  // Parçaları çerçevenin dışına, saçılma alanına karışık dağıtır; her parça kendi grubunda.
  function scatter(p, rand) {
    const { pw, ph } = size(p);
    const b = bounds(p.w, p.h);
    const n = p.cols * p.rows;
    p.x = Array(n);
    p.y = Array(n);
    p.g = Array.from({ length: n }, (_, i) => i);
    for (let i = 0; i < n; i++) {
      let x, y;
      do {
        x = Math.floor(b.x0 + rand() * (b.x1 - b.x0 - pw));
        y = Math.floor(b.y0 + rand() * (b.y1 - b.y0 - ph));
      } while (x < p.w && x + pw > 0 && y < p.h && y + ph > 0);
      p.x[i] = x;
      p.y[i] = y;
    }
    p.done = false;
  }

  function members(p, g) {
    const out = [];
    for (let i = 0; i < p.g.length; i++) if (p.g[i] === g) out.push(i);
    return out;
  }

  // Grubu çapası (en küçük numaralı parçası) (x, y)'ye gelecek biçimde taşır; grup sınırın dışına taşmaz.
  function moveGroup(p, g, x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const list = members(p, g);
    if (!list.length) return false;
    const { pw, ph } = size(p);
    const b = bounds(p.w, p.h);
    let dx = Math.round(x) - p.x[list[0]];
    let dy = Math.round(y) - p.y[list[0]];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const i of list) {
      minX = Math.min(minX, p.x[i]); maxX = Math.max(maxX, p.x[i] + pw);
      minY = Math.min(minY, p.y[i]); maxY = Math.max(maxY, p.y[i] + ph);
    }
    dx = Math.max(b.x0 - minX, Math.min(Math.floor(b.x1 - maxX), dx));
    dy = Math.max(b.y0 - minY, Math.min(Math.floor(b.y1 - maxY), dy));
    for (const i of list) { p.x[i] += dx; p.y[i] += dy; }
    return true;
  }

  function neighbors(p, i) {
    const c = i % p.cols;
    const r = Math.floor(i / p.cols);
    const out = [];
    if (c > 0) out.push(i - 1);
    if (c < p.cols - 1) out.push(i + 1);
    if (r > 0) out.push(i - p.cols);
    if (r < p.rows - 1) out.push(i + p.cols);
    return out;
  }

  // Bırakılan g grubunu, doğru göreli konuma yeterince yakın duran komşu gruplarla birleştirir (tutulanlar hariç).
  // Birleşmede g grubu kayar, öteki yerinde kalır. Birleşme olduysa son grup kimliği, olmadıysa null.
  function snap(p, g, held) {
    const { pw, ph } = size(p);
    const tol = SNAP * Math.min(pw, ph);
    let merged = false;
    let again = true;
    while (again) {
      again = false;
      for (const i of members(p, g)) {
        for (const j of neighbors(p, i)) {
          const gj = p.g[j];
          if (gj === g || held.has(gj)) continue;
          const hi = home(p, i);
          const hj = home(p, j);
          const ex = p.x[j] + hi.x - hj.x;
          const ey = p.y[j] + hi.y - hj.y;
          if (Math.abs(p.x[i] - ex) > tol || Math.abs(p.y[i] - ey) > tol) continue;
          const dx = ex - p.x[i];
          const dy = ey - p.y[i];
          const id = Math.min(g, gj);
          for (let k = 0; k < p.g.length; k++) {
            if (p.g[k] === g) { p.x[k] += dx; p.y[k] += dy; p.g[k] = id; } else if (p.g[k] === gj) p.g[k] = id;
          }
          g = id;
          merged = true;
          again = true;
          break;
        }
        if (again) break;
      }
    }
    return merged ? g : null;
  }

  function progress(p) {
    const { cols, rows } = p;
    const total = 2 * cols * rows - cols - rows;
    let joined = 0;
    for (let i = 0; i < p.g.length; i++) {
      if (i % cols < cols - 1 && p.g[i] === p.g[i + 1]) joined++;
      if (i + cols < p.g.length && p.g[i] === p.g[i + cols]) joined++;
    }
    // İlk birleşme en az %1, %100 yalnız bitince görünür.
    if (joined === total) return 100;
    return Math.min(99, Math.max(joined ? 1 : 0, Math.round((joined * 100) / total)));
  }

  const done = (p) => p.g.every((g) => g === p.g[0]);

  const KEYS = ['id', 'name', 'image', 'level', 'w', 'h', 'cols', 'rows', 'seed', 'x', 'y', 'g', 'done', 'by', 'at'];
  const encode = (p) => Object.fromEntries(KEYS.map((k) => [k, Array.isArray(p[k]) ? [...p[k]] : p[k]]));

  // Kayıttan okunan yapbozu doğrular; uymayan alan varsa null.
  function decode(o) {
    if (!o || typeof o !== 'object') return null;
    const int = (v) => Number.isInteger(v);
    if (typeof o.id !== 'string' || typeof o.name !== 'string' || typeof o.image !== 'string') return null;
    if (!LEVELS[o.level] || !int(o.w) || !int(o.h) || o.w <= 0 || o.h <= 0) return null;
    if (!int(o.cols) || !int(o.rows) || o.cols < 2 || o.rows < 2 || !int(o.seed)) return null;
    const n = o.cols * o.rows;
    for (const k of ['x', 'y', 'g']) if (!Array.isArray(o[k]) || o[k].length !== n || !o[k].every(int)) return null;
    if (!o.g.every((g) => g >= 0 && g < n)) return null;
    const p = encode(o);
    p.done = Boolean(o.done);
    p.by = typeof o.by === 'string' ? o.by : '';
    p.at = int(o.at) ? o.at : 0;
    return p;
  }

  return { LEVELS, SNAP, MARGIN, grid, edges, bounds, home, scatter, members, moveGroup, neighbors, snap, progress, done, encode, decode };
})();

if (typeof module !== 'undefined') module.exports = YAPBOZ;
