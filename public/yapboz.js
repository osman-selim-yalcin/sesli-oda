'use strict';

// ---------- Yapboz ----------
// app.js'ten sonra yüklenir; $, socket, myName, emitAck, toast, confirmButton, makeAvatar, avatarColor oradan,
// YAPBOZ (kurallar) yapboz-core.js'ten, YAPBOZ_ART (hazır resimler) art/yapboz/index.js'ten gelir.
// İki görünüm: oda yapbozlarının listesi (+ yeni yapboz paneli) ve çözme ekranı (tek canvas).
// Sunucu otoriterdir (games/yapboz.js): parçayı tutunca grab, sürüklerken 50 ms'de bir move, bırakınca drop;
// yapışma ve bitiş kararı sunucudan yapboz:dropped ile gelir.

(() => {
  const Y = YAPBOZ; // yapboz-core.js (üst düzey const: window özelliği değildir)
  const ART = window.YAPBOZ_ART || [];
  const LEVEL_LABEL = { kolay: 'Kolay', orta: 'Orta', zor: 'Zor' };
  const MOVE_MS = 50;
  const KEEP_MS = 10000; // parmak kıpırdamadan tutarken kilit düşmesin diye bu aralıkla konum yollanır
  const ANIM_MS = 90;
  const UPLOAD_SIDE = 4000; // büyük resim saklanır, yapboz dünyası 2400'e ölçeklenir; parçalar resimden keskin kesilir
  const UPLOAD_MAX = 6 * 1024 * 1024;
  // Parça tuvallerinin toplam piksel bütçesi (bellek): dokunmatik cihazda daha az. Çözünürlük çarpanı buna göre seçilir.
  const PIXEL_BUDGET = () => (matchMedia('(pointer: coarse)').matches ? 24e6 : 48e6);

  let list = [];        // oda yapbozlarının özetleri
  let cur = null;       // açık yapboz (sunucudaki p + held)
  let wantOpen = null;  // yeniden bağlanınca tekrar açılacak yapboz id
  let level = 'orta';
  let pick = ART[0]?.key || null; // seçili hazır resim; null: yüklenen dosya
  let upload = null;    // { data: ArrayBuffer, url, name }

  const isArtName = (n) => n === 'Yüklenen resim' || ART.some((a) => a.name === n);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  // ---------- Liste ----------
  function renderList() {
    const box = $('yapboz-list');
    box.replaceChildren();
    if (!list.length) box.append(el('p', 'muted small yz-empty', 'Henüz yapboz yok. "Yeni yapboz" ile başla.'));
    for (const s of list) {
      const card = el('div', 'yz-card');
      const open = el('button', 'yz-card-open');
      open.type = 'button';
      const img = el('img', 'yz-card-img');
      img.src = s.thumb;
      img.alt = '';
      img.loading = 'lazy';
      const info = el('div', 'yz-card-info');
      const name = el('strong', 'yz-card-name', s.name);
      name.translate = isArtName(s.name);
      const meta = el('span', 'muted small', `${s.pieces} parça · ${LEVEL_LABEL[s.level]}`);
      const bar = el('div', 'yz-bar');
      const fill = el('i');
      fill.style.width = `${s.progress}%`;
      bar.append(fill);
      const pct = el('span', 'small yz-pct', s.done ? 'Tamamlandı' : `%${s.progress}`);
      info.append(name, meta, bar, pct);
      open.append(img, info);
      open.onclick = () => openPuzzle(s.id);
      const who = el('div', 'yz-card-who');
      for (const n of s.solvers) who.append(makeAvatar(n));
      const del = el('button', 'sm ghost danger yz-card-del', 'Sil');
      del.type = 'button';
      confirmButton(del, 'Emin misin?', async () => {
        const res = await emitAck(5000, 'yapboz:delete', { id: s.id });
        if (res?.error) toast(res.error);
      });
      card.classList.toggle('done', s.done);
      card.append(open, who, del);
      box.append(card);
    }
    const full = list.length >= 10;
    $('yapboz-new-btn').disabled = full;
    $('yapboz-full').hidden = !full;
  }

  // ---------- Yeni yapboz ----------
  function renderNew() {
    const grid = $('yapboz-presets');
    grid.replaceChildren();
    for (const a of ART) {
      const b = el('button', 'yz-preset');
      b.type = 'button';
      b.classList.toggle('active', pick === a.key);
      const img = el('img');
      img.src = `/art/yapboz/${a.thumb}`;
      img.alt = '';
      img.loading = 'lazy';
      b.append(img, el('span', 'small', a.name));
      b.title = a.name;
      b.onclick = () => { pick = a.key; upload = null; renderNew(); };
      grid.append(b);
    }
    const up = $('yapboz-upload-prev');
    up.hidden = !upload;
    if (upload) up.src = upload.url;
    $('yapboz-upload-label').textContent = upload ? 'Başka resim seç' : 'Resim yükle';
    for (const b of document.querySelectorAll('#yapboz-levels button')) b.classList.toggle('active', b.dataset.level === level);
    $('yapboz-create').disabled = !pick && !upload;
  }

  // Seçilen dosyayı uzun kenarı en fazla UPLOAD_SIDE olacak biçimde JPEG'e çevirir.
  async function shrink(file) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, UPLOAD_SIDE / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    for (const q of [0.85, 0.75, 0.6, 0.45]) {
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
      if (blob && blob.size <= UPLOAD_MAX) return blob;
    }
    return null;
  }

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const blob = await shrink(file);
      if (!blob) return toast('Bu resim çok büyük.');
      if (upload?.url) URL.revokeObjectURL(upload.url);
      upload = { data: await blob.arrayBuffer(), url: URL.createObjectURL(blob), name: file.name.replace(/\.[^.]+$/, '') };
      pick = null;
      if (!$('yapboz-name').value.trim()) $('yapboz-name').value = upload.name.slice(0, 40);
      renderNew();
    } catch {
      toast('Bu dosya açılamadı.');
    }
  }

  async function create() {
    const btn = $('yapboz-create');
    btn.disabled = true;
    const name = $('yapboz-name').value.trim();
    const msg = upload ? { level, data: upload.data, type: 'image/jpeg', name } : { level, preset: pick, name };
    const res = await emitAck(30000, 'yapboz:create', msg);
    btn.disabled = false;
    if (!res || res.error) return toast(res?.error || 'Yapboz açılamadı.');
    $('yapboz-new').hidden = true;
    $('yapboz-name').value = '';
    if (upload?.url) URL.revokeObjectURL(upload.url);
    upload = null;
    pick = ART[0]?.key || null;
    openPuzzle(res.id);
  }

  // ---------- Çözme ekranı: durum ----------
  const view = { scale: 1, x: 0, y: 0 }; // ekran = (dünya - (x, y)) · scale
  let canvas = null;
  let ctx = null;
  let image = null;      // yüklenmiş resim
  let pieces = [];       // i -> { cv, ox, oy, path }  (ox, oy: parça canvas'ının parça kutusuna göre konumu)
  let order = [];        // çizim sırası (parça numaraları; sondaki en üstte)
  let zTop = new Map();  // grup -> son dokunma sırası
  let zSeq = 0;
  let anim = new Map();  // parça -> { dx, dy, t0 } kayma animasyonu
  let drag = null;       // { g, offX, offY, startX, startY, ok, lastSent }
  let pan = null;        // { x, y } ekran
  // Yanıtı gelmemiş bırakmalarım (grup -> zaman aşımı). Yanıt gelmeden yeni parça tutulmaz: sunucu bırakmayı ve
  // yapışmayı işlemeden gelen tutma, eski grup kimliğiyle reddedilir ya da yanıt yeni sürüklemeyi bozar.
  const dropping = new Map();
  let waiting = null;    // bırakma yanıtını bekleyen basış { pointerId, clientX, clientY, shiftKey, nowX, nowY }
  const pointers = new Map();
  let pinch = null;
  let dirty = true;
  let raf = 0;
  let showPreview = matchMedia('(min-width: 721px)').matches && localStorage.getItem('yz-card') !== '0';
  let ghost = false;     // çerçevenin içinde silik resim
  let dark = localStorage.getItem('yz-dark') === '1';
  let single = localStorage.getItem('yz-single') === '1'; // tek parça modu: tutulan parça grubundan kopar
  let hitCtx = null;

  const size = () => ({ pw: cur.w / cur.cols, ph: cur.h / cur.rows });

  // Çıkıntılı kenar: A'dan B'ye, n normal yönünde (mutlak: yatay kenarda aşağı, dikeyde sağ) sign · L · t kadar.
  // Şekil ortadan simetrik; iki komşu aynı eğriyi ters yönde çizer.
  const TAB = [
    [0.34, 0, 0.40, 0.02, 0.38, 0.11],
    [0.35, 0.22, 0.42, 0.28, 0.50, 0.28],
    [0.58, 0.28, 0.65, 0.22, 0.62, 0.11],
    [0.60, 0.02, 0.66, 0, 1, 0],
  ];
  function edge(path, ax, ay, bx, by, nx, ny, sign) {
    if (!sign) return path.lineTo(bx, by);
    const L = Math.hypot(bx - ax, by - ay);
    const pt = (t, s) => [ax + (bx - ax) * t + nx * s * sign * L, ay + (by - ay) * t + ny * s * sign * L];
    for (const [t1, s1, t2, s2, t3, s3] of TAB) path.bezierCurveTo(...pt(t1, s1), ...pt(t2, s2), ...pt(t3, s3));
  }

  // Parçanın çözülmüş resimdeki yolu (dünya koordinatında).
  function piecePath(i, E) {
    const { pw, ph } = size();
    const c = i % cur.cols;
    const r = Math.floor(i / cur.cols);
    const x0 = c * pw, y0 = r * ph, x1 = x0 + pw, y1 = y0 + ph;
    const path = new Path2D();
    path.moveTo(x0, y0);
    edge(path, x0, y0, x1, y0, 0, 1, r > 0 ? E.v[(r - 1) * cur.cols + c] : 0);
    edge(path, x1, y0, x1, y1, 1, 0, c < cur.cols - 1 ? E.h[r * (cur.cols - 1) + c] : 0);
    edge(path, x1, y1, x0, y1, 0, 1, r < cur.rows - 1 ? E.v[r * cur.cols + c] : 0);
    edge(path, x0, y1, x0, y0, 1, 0, c > 0 ? E.h[r * (cur.cols - 1) + c - 1] : 0);
    path.closePath();
    return path;
  }

  // Parçalar dünya biriminin res katı çözünürlükte kesilir (res: resmin dünyaya oranı, bellek bütçesiyle sınırlı).
  let res = 1;
  let cutToken = 0;
  const resFor = (img) => {
    const full = Math.min(img.naturalWidth / cur.w, img.naturalHeight / cur.h);
    const cap = Math.sqrt(PIXEL_BUDGET() / (cur.w * cur.h * 2.8));
    return Math.max(0.5, Math.min(full, cap));
  };

  // Her parçayı bir kez kendi canvas'ına keser (sürüklerken yeniden kesim yok). Ana iş parçacığı donmasın diye
  // parti parti keser; bitince parçalar bir kerede değişir. Bu arada yapboz değişirse ya da yeni kesim başlarsa vazgeçer.
  function cutPieces(img, R) {
    const token = ++cutToken;
    const p = cur;
    const E = Y.edges(p.cols, p.rows, p.seed);
    const { pw, ph } = size();
    const T = Math.ceil(Math.max(pw, ph) * 0.32);
    const kx = img.naturalWidth / p.w;
    const ky = img.naturalHeight / p.h;
    const out = [];
    const n = p.cols * p.rows;
    const one = (i) => {
      const path = piecePath(i, E);
      const h = Y.home(p, i);
      const bx = Math.floor((i % p.cols) * pw) - T;
      const by = Math.floor(Math.floor(i / p.cols) * ph) - T;
      const cw = Math.ceil(pw) + 2 * T;
      const chh = Math.ceil(ph) + 2 * T;
      const cv = document.createElement('canvas');
      cv.width = Math.ceil(cw * R);
      cv.height = Math.ceil(chh * R);
      const c = cv.getContext('2d');
      c.imageSmoothingQuality = 'high';
      c.setTransform(R, 0, 0, R, -bx * R, -by * R);
      c.save();
      c.clip(path);
      c.drawImage(img, bx * kx, by * ky, cw * kx, chh * ky, bx, by, cw, chh);
      // kabartma, yalnız parçanın içinde: üst-sol kenar açık, alt-sağ kenar koyu ince şerit
      const lw = Math.max(1, Math.min(pw, ph) / 45);
      c.lineWidth = lw;
      c.save();
      c.translate(lw / 2, lw / 2);
      c.strokeStyle = 'rgba(255,255,255,.32)';
      c.stroke(path);
      c.restore();
      c.save();
      c.translate(-lw / 2, -lw / 2);
      c.strokeStyle = 'rgba(0,0,0,.38)';
      c.stroke(path);
      c.restore();
      c.restore();
      // dış kenarda çok ince koyu çizgi: açık zeminde parça sınırı belli olsun
      c.lineWidth = Math.max(0.5, lw / 3);
      c.strokeStyle = 'rgba(0,0,0,.28)';
      c.stroke(path);
      out.push({ cv, mips: mipsOf(cv), cw, ch: chh, ox: bx - h.x, oy: by - h.y, path, hx: h.x, hy: h.y });
    };
    return new Promise((resolve) => {
      let i = 0;
      const batch = () => {
        if (token !== cutToken || cur !== p) return resolve(false);
        const t0 = performance.now();
        while (i < n && performance.now() - t0 < 12) one(i++);
        if (i < n) return setTimeout(batch, 0);
        pieces = out;
        res = R;
        resort();
        resolve(true);
      };
      batch();
    });
  }

  // Uzaklaştırınca tırtıklı görünmesin diye parçanın yarı, çeyrek ve sekizde bir boyutlu kopyaları
  // yüksek kaliteli küçültmeyle bir kez hazırlanır; çizimde ekrandaki boyuta en yakın (ondan küçük olmayan) kopya kullanılır.
  function mipsOf(cv) {
    const out = [cv];
    let src = cv;
    for (let k = 0; k < 3 && src.width > 8 && src.height > 8; k++) {
      const m = document.createElement('canvas');
      m.width = Math.ceil(src.width / 2);
      m.height = Math.ceil(src.height / 2);
      const c = m.getContext('2d');
      c.imageSmoothingQuality = 'high';
      c.drawImage(src, 0, 0, m.width, m.height);
      out.push(m);
      src = m;
    }
    return out;
  }

  function resort() {
    order = [...Array(cur.cols * cur.rows).keys()].sort((a, b) => (zTop.get(cur.g[a]) || 0) - (zTop.get(cur.g[b]) || 0));
    dirty = true;
  }
  function raise(g) {
    zTop.set(g, ++zSeq);
    resort();
  }

  // ---------- Çizim ----------
  function fit() {
    if (!canvas || !cur) return;
    const b = Y.bounds(cur.w, cur.h);
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    view.scale = Math.min(cw / (b.x1 - b.x0), ch / (b.y1 - b.y0));
    view.x = b.x0 - (cw / view.scale - (b.x1 - b.x0)) / 2;
    view.y = b.y0 - (ch / view.scale - (b.y1 - b.y0)) / 2;
    dirty = true;
  }

  function resize() {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      dirty = true;
    }
  }

  function heldBy(g) {
    return cur?.held[g] || null;
  }

  function draw() {
    raf = 0;
    if (!cur || !canvas || $('game-yapboz').hidden || $('yapboz-play').hidden) return;
    resize();
    const now = performance.now();
    let moving = false;
    for (const [i, a] of anim) if (now - a.t0 >= ANIM_MS) anim.delete(i); else moving = true;
    if (!dirty && !moving) return;
    dirty = false;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(view.scale * dpr, 0, 0, view.scale * dpr, -view.x * view.scale * dpr, -view.y * view.scale * dpr);
    // çerçeve (zemine göre açık ya da koyu), istenirse içinde silik resim
    ctx.fillStyle = dark ? 'rgba(255,255,255,.04)' : 'rgba(0,0,0,.035)';
    ctx.fillRect(0, 0, cur.w, cur.h);
    if (ghost && image) {
      ctx.globalAlpha = 0.22;
      ctx.drawImage(image, 0, 0, cur.w, cur.h);
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = dark ? 'rgba(255,255,255,.18)' : 'rgba(0,0,0,.14)';
    ctx.lineWidth = 1.5 / view.scale;
    ctx.strokeRect(0, 0, cur.w, cur.h);
    if (pieces.length) {
      const lvl = Math.max(0, Math.min(3, Math.floor(Math.log2(res / (view.scale * dpr)))));
      ctx.imageSmoothingQuality = 'medium';
      for (const i of order) {
        const p = pieces[i];
        let x = cur.x[i] + p.ox;
        let y = cur.y[i] + p.oy;
        const a = anim.get(i);
        if (a) {
          const k = 1 - (now - a.t0) / ANIM_MS;
          x += a.dx * k;
          y += a.dy * k;
        }
        ctx.drawImage(p.mips[Math.min(lvl, p.mips.length - 1)], x, y, p.cw, p.ch);
      }
      // başkalarının tuttuğu gruplar: renkli çerçeve ve ad
      const groups = new Map();
      for (const [g, name] of Object.entries(cur.held)) if (name !== myName) groups.set(Number(g), name);
      for (const [g, name] of groups) {
        const color = avatarColor(name);
        ctx.strokeStyle = color;
        ctx.lineWidth = 3 / view.scale;
        let ax = Infinity, ay = Infinity;
        for (let i = 0; i < cur.g.length; i++) {
          if (cur.g[i] !== g) continue;
          const p = pieces[i];
          ctx.save();
          ctx.translate(cur.x[i] - p.hx, cur.y[i] - p.hy);
          ctx.stroke(p.path);
          ctx.restore();
          ax = Math.min(ax, cur.x[i]);
          ay = Math.min(ay, cur.y[i]);
        }
        if (ax < Infinity) {
          const fs = 13 / view.scale;
          ctx.font = `600 ${fs}px system-ui, sans-serif`;
          const tw = ctx.measureText(name).width;
          ctx.fillStyle = color;
          ctx.fillRect(ax, ay - fs * 1.6, tw + fs * 0.8, fs * 1.4);
          ctx.fillStyle = '#fff';
          ctx.fillText(name, ax + fs * 0.4, ay - fs * 0.45);
        }
      }
    }
    if (moving) schedule();
  }
  function schedule() {
    if (!raf) raf = requestAnimationFrame(draw);
  }
  const redraw = () => { dirty = true; schedule(); };

  // ---------- Etkileşim ----------
  const toWorld = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / view.scale + view.x, y: (e.clientY - r.top) / view.scale + view.y };
  };

  function hit(w) {
    if (!hitCtx) hitCtx = document.createElement('canvas').getContext('2d');
    for (let k = order.length - 1; k >= 0; k--) {
      const i = order[k];
      const p = pieces[i];
      const sx = w.x - cur.x[i] + p.hx;
      const sy = w.y - cur.y[i] + p.hy;
      if (hitCtx.isPointInPath(p.path, sx, sy)) return i;
    }
    return -1;
  }

  const anchorOf = (g) => cur.g.indexOf(g);

  function onDown(e) {
    if (!cur) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      // iki parmak: sürüklemeyi bırak, yakınlaştırmaya geç
      if (drag) endDrag(true);
      pan = null;
      waiting = null;
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), scale: view.scale, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
      return;
    }
    press(e);
  }

  function press(e) {
    const w = toWorld(e);
    const i = cur.done ? -1 : hit(w);
    if (i < 0) {
      pan = { x: e.clientX, y: e.clientY };
      return;
    }
    if (dropping.size) {
      waiting = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey, nowX: e.clientX, nowY: e.clientY };
      return;
    }
    let g = cur.g[i];
    const owner = heldBy(g);
    if (owner && owner !== myName) {
      toast('Bu parçayı başkası tutuyor.');
      return;
    }
    // Tek parça modu (Shift basılıyken mod tersine döner): parça grubundan koparılır, tek başına taşınır.
    const alone = single !== e.shiftKey;
    const grabMsg = { id: cur.id, g };
    let undo = null;
    if (alone && cur.g.indexOf(g) !== cur.g.lastIndexOf(g)) {
      undo = Y.members(cur, g).map((k) => [k, g]);
      Y.detach(cur, i);
      delete cur.held[g];
      grabMsg.piece = i;
      g = i;
      resort();
    }
    const a = anchorOf(g);
    drag = { g, offX: w.x - cur.x[a], offY: w.y - cur.y[a], startX: cur.x[a], startY: cur.y[a], lastSent: 0, id: cur.id };
    raise(g);
    cur.held[g] = myName;
    const mine = drag;
    drag.keep = setInterval(() => {
      if (drag !== mine || cur?.id !== mine.id) return clearInterval(mine.keep);
      const ai = anchorOf(mine.g);
      socket.emit('yapboz:move', { id: cur.id, g: mine.g, x: cur.x[ai], y: cur.y[ai] });
    }, KEEP_MS);
    emitAck(5000, 'yapboz:grab', grabMsg).then((res) => {
      if (res && !res.error) return;
      clearInterval(mine.keep);
      if (drag === mine) {
        drag = null;
        if (cur?.id === mine.id) {
          Y.moveGroup(cur, mine.g, mine.startX, mine.startY);
          delete cur.held[mine.g];
          if (undo) for (const [k, og] of undo) cur.g[k] = og; // sunucu koparmadı: grup eski haline
          resort();
          redraw();
        }
      }
      toast(res?.error || 'Parça alınamadı.');
    });
  }

  function onMove(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (waiting?.pointerId === e.pointerId) {
      waiting.nowX = e.clientX;
      waiting.nowY = e.clientY;
    }
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      zoomAt(pinch.mid, (pinch.scale * d) / pinch.d / view.scale);
      view.x -= (mid.x - pinch.mid.x) / view.scale;
      view.y -= (mid.y - pinch.mid.y) / view.scale;
      pinch.mid = mid;
      return redraw();
    }
    if (drag) {
      const w = toWorld(e);
      Y.moveGroup(cur, drag.g, w.x - drag.offX, w.y - drag.offY);
      const now = performance.now();
      if (now - drag.lastSent >= MOVE_MS) {
        drag.lastSent = now;
        const a = anchorOf(drag.g);
        socket.emit('yapboz:move', { id: cur.id, g: drag.g, x: cur.x[a], y: cur.y[a] });
      }
      return redraw();
    }
    if (pan) {
      view.x -= (e.clientX - pan.x) / view.scale;
      view.y -= (e.clientY - pan.y) / view.scale;
      pan = { x: e.clientX, y: e.clientY };
      redraw();
    }
  }

  function endDrag() {
    const d = drag;
    drag = null;
    if (d) clearInterval(d.keep);
    if (!d || !cur || cur.id !== d.id) return;
    const a = anchorOf(d.g);
    clearTimeout(dropping.get(d.g));
    dropping.set(d.g, setTimeout(() => settle(d.g), 3000));
    socket.emit('yapboz:drop', { id: cur.id, g: d.g, x: cur.x[a], y: cur.y[a] });
  }

  // Bırakmanın yanıtı geldi (ya da zaman aşımı): bekleyen basış varsa şimdi tutulur.
  function settle(g) {
    clearTimeout(dropping.get(g));
    dropping.delete(g);
    if (dropping.size || !waiting) return;
    const w = waiting;
    waiting = null;
    if (!cur || drag || !pointers.has(w.pointerId) || pointers.size !== 1) return;
    press(w); // basılan noktadaki parça tutulur, sonra imlecin şimdiki yerine gelir
    if (drag) onMove({ pointerId: w.pointerId, clientX: w.nowX, clientY: w.nowY });
  }

  function clearDropping() {
    for (const t of dropping.values()) clearTimeout(t);
    dropping.clear();
    waiting = null;
  }

  function onUp(e) {
    pointers.delete(e.pointerId);
    if (waiting?.pointerId === e.pointerId) waiting = null;
    if (pointers.size < 2) pinch = null;
    if (drag && pointers.size === 0) endDrag();
    if (pointers.size === 0) pan = null;
  }

  function zoomAt(pt, k) {
    const r = canvas.getBoundingClientRect();
    const sx = pt.x - r.left;
    const sy = pt.y - r.top;
    const wx = sx / view.scale + view.x;
    const wy = sy / view.scale + view.y;
    const b = Y.bounds(cur.w, cur.h);
    const min = Math.min(canvas.clientWidth / (b.x1 - b.x0), canvas.clientHeight / (b.y1 - b.y0)) * 0.6;
    // En fazla, resmin bir pikseli ekranda ~1,6 cihaz pikseline gelene kadar yakınlaşılır (daha ötesi bulanıklaşır).
    const max = Math.max(1, (1.6 * res) / (window.devicePixelRatio || 1));
    view.scale = Math.max(min, Math.min(max, view.scale * k));
    view.x = wx - sx / view.scale;
    view.y = wy - sy / view.scale;
  }

  function onWheel(e) {
    if (!cur) return;
    e.preventDefault();
    zoomAt({ x: e.clientX, y: e.clientY }, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
    redraw();
  }

  function setupCanvas() {
    if (canvas) return;
    canvas = $('yapboz-canvas');
    ctx = canvas.getContext('2d');
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    new ResizeObserver(() => redraw()).observe(canvas);
  }

  // ---------- Açma, kapama ----------
  async function openPuzzle(id) {
    const res = await emitAck(8000, 'yapboz:open', { id });
    if (!res || res.error) return toast(res?.error || 'Yapboz açılamadı.');
    show(res.puzzle);
  }

  function show(puzzle) {
    const same = cur && cur.id === puzzle.id && cur.seed === puzzle.seed;
    cur = puzzle;
    wantOpen = puzzle.id;
    drag = null;
    clearDropping();
    anim.clear();
    $('yapboz-lobby').hidden = true;
    $('yapboz-play').hidden = false;
    document.documentElement.classList.add('yz-open');
    setupCanvas();
    renderHead();
    if (same && pieces.length) {
      resort();
      return schedule();
    }
    pieces = [];
    zTop = new Map();
    res = 1;
    // Önce saklanan resim (hazır sette 2400 px) ile hızlı açılır; hazır resmin yüksek çözünürlüklüsü varsa
    // arkadan yüklenir ve parçalar onunla yeniden, daha keskin kesilir.
    const art = ART.find((a) => `/art/yapboz/${a.file}` === puzzle.image);
    const load = (src) => new Promise((resolve) => {
      const im = new Image();
      im.decoding = 'async';
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = src;
    });
    (async () => {
      const img = await load(puzzle.image);
      if (cur?.id !== puzzle.id) return;
      if (!img) return toast('Resim yüklenemedi.');
      image = img;
      $('yapboz-preview-img').src = img.src;
      if (!(await cutPieces(img, resFor(img)))) return;
      fit();
      redraw();
      if (!art?.hd) return;
      const hd = await load(`/art/yapboz/${art.hd}`);
      if (!hd || cur?.id !== puzzle.id) return;
      const R = resFor(hd);
      if (R <= res * 1.1) return;
      if (await cutPieces(hd, R)) {
        image = hd;
        redraw();
      }
    })();
    fit();
    redraw();
  }

  const PERSON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" class="fill"/><path d="M4 20c.9-3.6 4-5.5 8-5.5s7.1 1.9 8 5.5Z" class="fill"/></svg>';

  function renderHead() {
    if (!cur) return;
    const s = list.find((x) => x.id === cur.id);
    const artName = isArtName(cur.name);
    $('yapboz-title').textContent = cur.name;
    $('yapboz-title').translate = artName;
    // Çözerken ilerleme gösterilmez: yüzde, yanlış birleşmeleri deneye deneye ayıklamayı ele verirdi.
    $('yapboz-progress').textContent = cur.done ? 'Tamamlandı!' : '';
    $('yapboz-reset').hidden = !cur.done;
    // sağ alt: çözenler ve sayısı
    const solvers = s?.solvers?.length ? s.solvers : [myName];
    const who = $('yapboz-who');
    const avs = el('span', 'yz-avs');
    avs.append(...solvers.slice(0, 5).map(makeAvatar));
    const n = solvers.length;
    who.replaceChildren(avs, el('span', null, n === 1 ? '1 kişi' : `${n} kişi`));
    if (!avs.childElementCount) avs.innerHTML = PERSON;
    // sol alt kart: resim, ad, parça sayısı, fotoğraf kaynağı
    $('yapboz-info-name').textContent = cur.name;
    $('yapboz-info-name').translate = artName;
    $('yapboz-info-meta').textContent = `${cur.cols * cur.rows} parça · ${LEVEL_LABEL[cur.level] || ''}`.replace(/ · $/, '');
    const art = ART.find((a) => `/art/yapboz/${a.file}` === cur.image);
    const credit = $('yapboz-credit');
    credit.hidden = !art;
    if (art) {
      const by = el('span', null, `${art.credit} · ${art.license}`);
      by.translate = false;
      const link = el('a', null, 'Kaynağı gör');
      link.href = art.source;
      link.target = '_blank';
      link.rel = 'noopener';
      credit.replaceChildren('Fotoğraf: ', by, el('br'), link);
    }
    $('yapboz-done').hidden = !cur.done;
  }

  function applyLook() {
    const play = $('yapboz-play');
    play.classList.toggle('dark', dark);
    $('yapboz-preview-box').hidden = !showPreview;
    $('yapboz-preview').setAttribute('aria-pressed', String(showPreview));
    $('yapboz-ghost').setAttribute('aria-pressed', String(ghost));
    const sb = $('yapboz-single');
    sb.setAttribute('aria-pressed', String(single));
    sb.title = single ? 'Tek parça taşınıyor (Shift: grup)' : 'Grup taşınıyor (Shift: tek parça)';
    sb.setAttribute('aria-label', sb.title);
    sb.querySelector('.yz-ic-one').style.display = single ? '' : 'none';
    sb.querySelector('.yz-ic-group').style.display = single ? 'none' : '';
  }

  function backToList() {
    if (cur) socket.emit('yapboz:leave');
    cur = null;
    wantOpen = null;
    drag = null;
    clearDropping();
    pieces = [];
    image = null;
    $('yapboz-play').hidden = true;
    $('yapboz-lobby').hidden = false;
    document.documentElement.classList.remove('yz-open');
    renderList();
  }

  // ---------- Sunucu olayları ----------
  socket.on('yapboz:list', (l) => {
    list = Array.isArray(l) ? l : [];
    renderList();
    renderHead();
  });

  socket.on('yapboz:held', ({ id, g, by }) => {
    if (cur?.id !== id) return;
    if (by) cur.held[g] = by;
    else if (cur.held[g] !== myName || drag?.g !== g) delete cur.held[g];
    if (by) raise(g);
    redraw();
  });

  socket.on('yapboz:moved', ({ id, g, x, y }) => {
    if (cur?.id !== id || drag?.g === g) return;
    const a = anchorOf(g);
    if (a < 0) return;
    const dx = cur.x[a] - x;
    const dy = cur.y[a] - y;
    const now = performance.now();
    for (let i = 0; i < cur.g.length; i++) {
      if (cur.g[i] !== g) continue;
      cur.x[i] -= dx;
      cur.y[i] -= dy;
      anim.set(i, { dx, dy, t0: now });
    }
    redraw();
  });

  socket.on('yapboz:dropped', ({ id, from, pieces: list_, progress, done, fix }) => {
    if (cur?.id !== id) return;
    // Sürüklediğim grup için gelen düzeltme (kilidim düşmüş): sürükleme biter, grup sunucudaki yerine döner.
    if (fix && drag && drag.g === from) {
      clearInterval(drag.keep);
      drag = null;
      pointers.clear();
      toast('Parça bırakıldı; yerini başkası değiştirmiş olabilir.');
    }
    const now = performance.now();
    let snapped = false;
    for (const [i, x, y, g] of list_) {
      const dx = cur.x[i] - x;
      const dy = cur.y[i] - y;
      if (dx || dy) anim.set(i, { dx, dy, t0: now });
      if (cur.g[i] !== g) snapped = true;
      cur.x[i] = x;
      cur.y[i] = y;
      cur.g[i] = g;
    }
    delete cur.held[from];
    if (list_.length) zTop.set(list_[0][3], ++zSeq);
    const wasDone = cur.done;
    cur.done = done;
    if (snapped) click();
    if (done) cur.held = {};
    resort();
    renderHead();
    if (done && !wasDone) fit();
    schedule();
    void progress;
    if (dropping.has(from)) settle(from);
  });

  // Başkası tek parça modunda bir parçayı grubundan kopardı: grup kimlikleri yenilenir (konumlar aynı).
  socket.on('yapboz:split', ({ id, pieces: list_ }) => {
    if (cur?.id !== id || !Array.isArray(list_)) return;
    for (const [i, g] of list_) cur.g[i] = g;
    resort();
    redraw();
  });

  socket.on('yapboz:reset', ({ puzzle }) => {
    if (cur?.id !== puzzle.id) return;
    show(puzzle);
  });

  socket.on('yapboz:closed', ({ id }) => {
    if (cur?.id !== id) return;
    toast('Bu yapboz silindi.');
    backToList();
  });

  // Yapışma sesi (kısa tık).
  function click() {
    if (typeof audioCtx === 'undefined' || !audioCtx || audioCtx.state !== 'running') return;
    const bus = (typeof sfxBus !== 'undefined' && sfxBus) || audioCtx.destination;
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(900, t);
    o.frequency.exponentialRampToValueAtTime(420, t + 0.06);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + 0.09);
  }

  // ---------- Bağlar ----------
  $('yapboz-new-btn').onclick = () => {
    const box = $('yapboz-new');
    box.hidden = !box.hidden;
    if (!box.hidden) renderNew();
  };
  $('yapboz-file').onchange = onFile;
  $('yapboz-upload-label').onclick = () => $('yapboz-file').click();
  for (const b of document.querySelectorAll('#yapboz-levels button')) b.onclick = () => { level = b.dataset.level; renderNew(); };
  $('yapboz-create').onclick = create;
  $('yapboz-back').onclick = backToList;
  $('yapboz-fit').onclick = () => { fit(); redraw(); };
  $('yapboz-zoom-in').onclick = () => { const r = canvas.getBoundingClientRect(); zoomAt({ x: r.left + r.width / 2, y: r.top + r.height / 2 }, 1.25); redraw(); };
  $('yapboz-zoom-out').onclick = () => { const r = canvas.getBoundingClientRect(); zoomAt({ x: r.left + r.width / 2, y: r.top + r.height / 2 }, 0.8); redraw(); };
  $('yapboz-preview').onclick = () => {
    showPreview = !showPreview;
    localStorage.setItem('yz-card', showPreview ? '1' : '0');
    applyLook();
  };
  $('yapboz-contrast').onclick = () => {
    dark = !dark;
    localStorage.setItem('yz-dark', dark ? '1' : '0');
    applyLook();
    redraw();
  };
  $('yapboz-ghost').onclick = () => {
    ghost = !ghost;
    applyLook();
    redraw();
  };
  $('yapboz-single').onclick = () => {
    single = !single;
    localStorage.setItem('yz-single', single ? '1' : '0');
    applyLook();
    toast(single ? 'Tek parça modu: tuttuğun parça grubundan ayrılır.' : 'Grup modu: birleşmiş parçalar birlikte taşınır.');
  };
  $('yapboz-invite').onclick = () => $('copy-link')?.click();
  // Esc çözme ekranını kapatır (açık bir pencere ya da yazı alanı yoksa).
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || $('yapboz-play').hidden || e.defaultPrevented) return;
    if (document.querySelector(':popover-open:not(#toasts)') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
    backToList();
  });
  // Tam ekran düzen: çözme ekranı oda arayüzünün dışına, body'ye taşınır.
  document.body.append($('yapboz-play'));
  applyLook();
  $('yapboz-reset').onclick = async () => {
    const res = await emitAck(5000, 'yapboz:reset', { id: cur?.id });
    if (res?.error) toast(res.error);
  };

  // Odaya girince (ve yeniden bağlanınca) liste gelir; açık yapboz varsa yeniden açılır. null: odadan çıkıldı.
  window.setYapboz = (l) => {
    list = Array.isArray(l) ? l : [];
    if (l == null) {
      cur = null;
      wantOpen = null;
      pieces = [];
      $('yapboz-play').hidden = true;
      $('yapboz-lobby').hidden = false;
      document.documentElement.classList.remove('yz-open');
    } else if (wantOpen && list.some((s) => s.id === wantOpen)) {
      openPuzzle(wantOpen);
    } else if (wantOpen) backToList();
    renderList();
  };
  window.renderYapboz = () => {
    renderList();
    if (cur) {
      renderHead();
      redraw();
    }
  };
  // Başka oyuna geçince açık yapbozdan çıkılır (tutulan parça serbest kalır).
  window.leaveYapboz = () => {
    if (cur) backToList();
  };
  // Test ve hata ayıklama için okuma kapısı
  window.yapbozState = () => ({ cur, view: { ...view }, pieces: pieces.length, res, hitAt: (x, y) => (cur && pieces.length ? hit(toWorld({ clientX: x, clientY: y })) : -1) });
})();
