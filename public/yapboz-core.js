'use strict';
// Yapboz: oyunun saf kuralları. Sunucu (games/yapboz.js) require eder, tarayıcı <script> ile yükler (public/yapboz.js
// parça şekillerini ve çözülmüş konumları bunlarla çizer; konum, birleşme ve bitiş kararı sunucunundur).
//
// Yapboz p = { id, name, image, level, w, h, cols, rows, seed, x[], y[], g[], done, by, at }.
// Dünya koordinatı resim pikselidir: çözülmüş resim (0,0)-(w,h) çerçevesini kaplar, çevresinde her yanda
// max(w,h)·MARGIN kadar saçılma alanı vardır. x[i], y[i]: i. parçanın kutusunun sol üst köşesi (tam sayı).
// g[i]: parçanın grubu; birleşen parçalar aynı grupta birlikte taşınır. Doğru komşular çözülmüş göreli konumda,
// yanlış birleşenler yalnız yan yana hizalıdır. Grubun kimliği her zaman üyelerinden birinin numarasıdır
// (birleşmede küçük olan kimlik kalır, koparmada bileşenin en küçük üyesi); yalnız eşitlik önemlidir.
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

  // i ile j (j, i'nin ızgara komşusu) çözülmüş resimdeki gibi duruyor mu (aynı grupta, tam doğru göreli yerde).
  function correct(p, i, j) {
    if (p.g[i] !== p.g[j]) return false;
    const hi = home(p, i);
    const hj = home(p, j);
    return p.x[j] - p.x[i] === hj.x - hi.x && p.y[j] - p.y[i] === hj.y - hi.y;
  }

  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  // i, j'nin (dc, dr) yönündeki yanına konunca j'ye göre olması gereken fark. Gerçek komşuysa çözülmüş resimdeki fark,
  // değilse yuvarlanmış parça boyu (yanlış birleşme: parça yine yan yana hizalanır).
  function offset(p, i, j, dc, dr) {
    const cj = j % p.cols;
    const real = cj + dc >= 0 && cj + dc < p.cols && j + dc + dr * p.cols === i;
    if (real) {
      const hi = home(p, i);
      const hj = home(p, j);
      return { dx: hi.x - hj.x, dy: hi.y - hj.y, real };
    }
    const { pw, ph } = size(p);
    return { dx: dc * Math.round(pw), dy: dr * Math.round(ph), real };
  }

  const edgeCache = new Map();
  function edgesOf(p) {
    const k = `${p.cols}x${p.rows}:${p.seed}`;
    let e = edgeCache.get(k);
    if (!e) {
      if (edgeCache.size > 50) edgeCache.clear();
      e = edges(p.cols, p.rows, p.seed);
      edgeCache.set(k, e);
    }
    return e;
  }

  // i parçasının (dc, dr) yönündeki kenarı: 1 çıkıntı, -1 girinti, 0 düz (resmin kenarı).
  function side(p, i, dc, dr) {
    const E = edgesOf(p);
    const c = i % p.cols;
    const r = Math.floor(i / p.cols);
    if (dc === 1) return c < p.cols - 1 ? E.h[r * (p.cols - 1) + c] : 0;
    if (dc === -1) return c > 0 ? -E.h[r * (p.cols - 1) + c - 1] : 0;
    if (dr === 1) return r < p.rows - 1 ? E.v[r * p.cols + c] : 0;
    return r > 0 ? -E.v[(r - 1) * p.cols + c] : 0;
  }

  // a parçası b'nin (dc, dr) yanına konunca kenarları geçer mi: biri çıkıntı, öteki girinti (düz kenar hiç geçmez).
  function fits(p, a, b, dc, dr) {
    const sb = side(p, b, dc, dr);
    return sb !== 0 && sb + side(p, a, -dc, -dr) === 0;
  }

  // g grubu (dx, dy) kaydırılınca gj grubuna değen her kenar geçiyor mu (doğru komşular her zaman geçer).
  function fitsAll(p, g, gj, dx, dy) {
    const { pw, ph } = size(p);
    const a = members(p, g);
    const b = members(p, gj);
    for (const i of a) {
      const x = p.x[i] + dx;
      const y = p.y[i] + dy;
      for (const j of b) {
        const ex = x - p.x[j];
        const ey = y - p.y[j];
        for (const [dc, dr] of DIRS) {
          if (Math.abs(ex - dc * pw) <= 2 && Math.abs(ey - dr * ph) <= 2 && !fits(p, i, j, dc, dr)) return false;
        }
      }
    }
    return true;
  }

  // g grubu (dx, dy) kaydırılınca gj grubundaki bir parçayla aynı hücreye düşüyor mu.
  function overlaps(p, g, gj, dx, dy) {
    const { pw, ph } = size(p);
    const a = members(p, g);
    const b = members(p, gj);
    for (const i of a) {
      const x = p.x[i] + dx;
      const y = p.y[i] + dy;
      for (const j of b) if (Math.abs(x - p.x[j]) < pw / 2 && Math.abs(y - p.y[j]) < ph / 2) return true;
    }
    return false;
  }

  // Bırakılan g grubunu, yanına hizalı (tolerans içinde) duran gruplarla birleştirir (tutulanlar hariç). Doğru komşu
  // önce aranır; yoksa komşusu olmayan parçanın yanına da yapışılır (yanlış birleşme, ilerlemeye sayılmaz), ama
  // yalnız değen kenarların hepsi geçiyorsa (girinti-çıkıntı; düz kenar ve çıkıntı-çıkıntı yapışmaz).
  // Birleşmede g grubu kayar, öteki yerinde kalır; birleşmiş parçalar aynı hücreye düşmez.
  // Birleşme olduysa son grup kimliği, olmadıysa null.
  function snap(p, g, held) {
    const { pw, ph } = size(p);
    const tol = SNAP * Math.min(pw, ph);
    let merged = false;
    let again = true;
    while (again) {
      again = false;
      let best = null;
      for (const i of members(p, g)) {
        for (let j = 0; j < p.g.length; j++) {
          const gj = p.g[j];
          if (gj === g || held.has(gj)) continue;
          for (const [dc, dr] of DIRS) {
            const o = offset(p, i, j, dc, dr);
            const ex = p.x[j] + o.dx;
            const ey = p.y[j] + o.dy;
            const err = Math.abs(p.x[i] - ex) + Math.abs(p.y[i] - ey);
            if (Math.abs(p.x[i] - ex) > tol || Math.abs(p.y[i] - ey) > tol) continue;
            const rank = (o.real ? 0 : 1e9) + err;
            if (best && best.rank <= rank) continue;
            if (overlaps(p, g, gj, ex - p.x[i], ey - p.y[i])) continue;
            if (!fitsAll(p, g, gj, ex - p.x[i], ey - p.y[i])) continue;
            best = { rank, gj, dx: ex - p.x[i], dy: ey - p.y[i] };
          }
        }
      }
      if (!best) break;
      const id = Math.min(g, best.gj);
      for (let k = 0; k < p.g.length; k++) {
        if (p.g[k] === g) { p.x[k] += best.dx; p.y[k] += best.dy; p.g[k] = id; } else if (p.g[k] === best.gj) p.g[k] = id;
      }
      g = id;
      merged = true;
      again = true;
    }
    return merged ? g : null;
  }

  // i parçasını grubundan koparır: i tek başına kendi grubu olur (kimliği i), kalanlar yan yana durma bağına göre
  // bileşenlere ayrılır, her bileşenin kimliği en küçük üyesidir. Değişen parçalar [[i, g], ...] (tek parçalıysa []).
  function detach(p, i) {
    const g = p.g[i];
    const rest = members(p, g).filter((k) => k !== i);
    if (!rest.length) return [];
    const { pw, ph } = size(p);
    const touch = (a, b) => {
      const dx = Math.abs(p.x[a] - p.x[b]);
      const dy = Math.abs(p.y[a] - p.y[b]);
      return (Math.abs(dx - pw) <= 2 && dy <= 2) || (Math.abs(dy - ph) <= 2 && dx <= 2);
    };
    p.g[i] = i;
    const seen = new Set();
    for (const s of rest) {
      if (seen.has(s)) continue;
      const comp = [s];
      seen.add(s);
      for (let k = 0; k < comp.length; k++) {
        for (const t of rest) if (!seen.has(t) && touch(comp[k], t)) { seen.add(t); comp.push(t); }
      }
      const id = Math.min(...comp);
      for (const k of comp) p.g[k] = id;
    }
    return [i, ...rest].map((k) => [k, p.g[k]]);
  }

  function progress(p) {
    const { cols, rows } = p;
    const total = 2 * cols * rows - cols - rows;
    let joined = 0;
    for (let i = 0; i < p.g.length; i++) {
      if (i % cols < cols - 1 && correct(p, i, i + 1)) joined++;
      if (i + cols < p.g.length && correct(p, i, i + cols)) joined++;
    }
    // İlk birleşme en az %1, %100 yalnız bitince görünür.
    if (joined === total) return 100;
    return Math.min(99, Math.max(joined ? 1 : 0, Math.round((joined * 100) / total)));
  }

  // Bitti: her komşu çift doğru yerinde birleşmiş (yanlış birleşmiş tek grup bitmiş sayılmaz).
  const done = (p) => progress(p) === 100;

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

  return { LEVELS, SNAP, MARGIN, grid, edges, bounds, home, scatter, members, moveGroup, neighbors, snap, fits, detach, correct, progress, done, encode, decode };
})();

if (typeof module !== 'undefined') module.exports = YAPBOZ;
