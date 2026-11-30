// ---------- Yapboz ----------
// Odadakiler aynı yapbozu birlikte, canlı çözer. Her odanın en fazla MAX yapbozu olur; hepsi room_state'te
// 'yapboz' satırında (oda başına tek satır) kalıcıdır, yüklenen resimler "media" bölmesinde yapboz/<uuid>.
// Kurallar public/yapboz-core.js'te (saf). Sunucu otoriterdir: istemci parçayı tutar (grab), sürükler (move),
// bırakır (drop); konum, yapışma ve bitiş kararı burada verilir.
//
// Canlı durum (kayda girmez): kimin hangi grubu tuttuğu ve kimin hangi yapbozu açtığı. Bir yapbozu açan soket
// `${oda}:yz:${id}` kanalına katılır; hareketler yalnız o kanala gider, liste özeti bütün odaya.
// Tutulan grup tutana kilitlidir; bırakınca, tutan odadan çıkınca/kopunca ya da LOCK_MS hareketsiz kalınca düşer.

const crypto = require('crypto');
const Y = require('../public/yapboz-core');

let ART = [];
try {
  ART = require('../public/art/yapboz/index.js');
} catch {
  // hazır set henüz yok
}

const MAX = 10;
const LOCK_MS = Number(process.env.YAPBOZ_LOCK_MS) || 30000;
const UPLOAD_COOLDOWN = process.env.YAPBOZ_UPLOAD_COOLDOWN_MS != null ? Number(process.env.YAPBOZ_UPLOAD_COOLDOWN_MS) : 2000;
const MOVE_GAP = 30; // ms; istemci 50 ms'de bir yollar, daha sıkı gelen hareket atlanır
const NAME_MAX = 40;
const MIN_SIDE = 100; // px; daha küçük resimden yapboz olmaz
const MAX_SIDE = 4800; // px; istemci bundan büyüğünü küçültüp yollar (başlıktaki dev boyut sekmeleri çökertir)
const WORLD_SIDE = 2400; // yapboz dünyasının uzun kenarı en fazla bu; büyük resim istemcide ölçeklenip daha keskin kesilir
const MAX_RATIO = 4; // uzun kenar / kısa kenar

// JPEG'in SOF bölümünden genişlik ve yükseklik; bulunamazsa null.
function jpegSize(buf) {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

function create({ io, getRoom, postSystem, store, IMAGE_TYPES = {}, IMAGE_MAX_BYTES = 6 * 1024 * 1024 }) {
  const lists = new Map();    // oda kodu -> [yapboz]
  const live = new Map();     // yapboz id -> { held: Map<g, { sid, name, at }>, solvers: Map<sid, name> }
  const opened = new Map();   // soket id -> { code, id }
  const uploads = new Map();  // uuid -> { buf, type } (önbellek; asıl kayıt store'da)

  const listOf = (code) => {
    if (!lists.has(code)) lists.set(code, []);
    return lists.get(code);
  };
  const liveOf = (id) => {
    if (!live.has(id)) live.set(id, { held: new Map(), solvers: new Map() });
    return live.get(id);
  };
  const channel = (code, id) => `${code}:yz:${id}`;
  const save = (code) => store.save(code, 'yapboz', () => listOf(code).map(Y.encode));
  const uploadId = (p) => (p.image.startsWith('/yapboz-img/') ? p.image.slice('/yapboz-img/'.length) : null);

  const thumbOf = (p) => {
    const art = ART.find((a) => `/art/yapboz/${a.file}` === p.image);
    return art?.thumb ? `/art/yapboz/${art.thumb}` : p.image;
  };
  function summaries(code) {
    return listOf(code).map((p) => ({
      id: p.id,
      name: p.name,
      image: p.image,
      thumb: thumbOf(p),
      level: p.level,
      pieces: p.cols * p.rows,
      progress: Y.progress(p),
      done: p.done,
      by: p.by,
      solvers: [...new Set(live.get(p.id)?.solvers.values() || [])],
    }));
  }
  const sendList = (code) => io.to(code).emit('yapboz:list', summaries(code));

  function load(code, data) {
    if (!Array.isArray(data)) return;
    lists.set(code, data.map((o) => Y.decode(o)).filter(Boolean).slice(0, MAX));
  }

  // Grubun sunucudaki yeri (yapboz:dropped biçiminde): kilidi düşen ya da kilitsiz hareket eden istemci düzelir.
  function correction(p, g) {
    return { id: p.id, from: g, pieces: Y.members(p, g).map((i) => [i, p.x[i], p.y[i], g]), progress: Y.progress(p), done: p.done, fix: true };
  }

  function release(code, id, g) {
    const l = live.get(id);
    if (!l?.held.delete(g)) return;
    io.to(channel(code, id)).emit('yapboz:held', { id, g, by: null });
  }

  // Soketin açık yapbozunu kapatır: tuttuklarını bırakır, kanaldan çıkar.
  function close(socket, sid = socket?.id) {
    const cur = opened.get(sid);
    if (!cur) return;
    opened.delete(sid);
    const l = live.get(cur.id);
    if (l) {
      for (const [g, h] of [...l.held]) if (h.sid === sid) release(cur.code, cur.id, g);
      l.solvers.delete(sid);
    }
    socket?.leave(channel(cur.code, cur.id));
    sendList(cur.code);
  }

  // Hareketsiz kilitler düşer.
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [id, l] of live) {
      for (const [g, h] of [...l.held]) {
        if (now - h.at < LOCK_MS) continue;
        const cur = opened.get(h.sid);
        if (!cur) {
          l.held.delete(g);
          continue;
        }
        release(cur.code, id, g);
        const p = find(cur.code, id);
        if (p) io.to(h.sid).emit('yapboz:dropped', correction(p, g)); // tutan hâlâ sürüklüyor olabilir: sunucudaki yere döner
      }
    }
  }, Math.max(50, Math.min(1000, LOCK_MS / 3)));
  sweep.unref?.();

  function find(code, id) {
    return typeof id === 'string' ? listOf(code).find((p) => p.id === id) : null;
  }

  function bind(socket, codeOf) {
    let lastUpload = 0;
    let lastMove = 0;
    const ctx = () => {
      const code = codeOf();
      if (!code) return null;
      const user = getRoom(code)?.users.get(socket.id);
      return user ? { code, name: user.name } : null;
    };
    const reply = (ack, v) => typeof ack === 'function' && ack(v);
    // Soketin açtığı yapboz (id tutmalı) ve tutup tutmadığı.
    const mine = (code, id) => {
      const cur = opened.get(socket.id);
      return cur && cur.code === code && cur.id === id ? find(code, id) : null;
    };

    socket.on('yapboz:list', (_, ack) => {
      const c = ctx();
      reply(ack, c ? summaries(c.code) : []);
    });

    socket.on('yapboz:create', async (msg, ack) => {
      const c = ctx();
      if (!c) return reply(ack, { error: 'Odada değilsin.' });
      const { level, preset, data, type } = msg || {};
      if (!Y.LEVELS[level]) return reply(ack, { error: 'Zorluk seçilmedi.' });
      const list = listOf(c.code);
      if (list.length >= MAX) return reply(ack, { error: 'Odada en fazla 10 yapboz olabilir; önce birini sil.' });
      let image, w, h, name;
      if (preset != null) {
        const art = ART.find((a) => a.key === preset);
        if (!art) return reply(ack, { error: 'Bu resim bulunamadı.' });
        image = `/art/yapboz/${art.file}`;
        ({ w, h } = art);
        name = art.name;
      } else {
        if (!Buffer.isBuffer(data) || data.length > IMAGE_MAX_BYTES || type !== 'image/jpeg' || !IMAGE_TYPES[type]?.(data)) {
          return reply(ack, { error: 'Bu dosya kullanılamadı (desteklenmeyen tür ya da çok büyük).' });
        }
        const size = jpegSize(data);
        if (!size || size.w < MIN_SIDE || size.h < MIN_SIDE) return reply(ack, { error: 'Resim çok küçük.' });
        if (size.w > MAX_SIDE || size.h > MAX_SIDE || Math.max(size.w, size.h) > MAX_RATIO * Math.min(size.w, size.h)) {
          return reply(ack, { error: 'Bu dosya kullanılamadı (desteklenmeyen tür ya da çok büyük).' });
        }
        if (Date.now() - lastUpload < UPLOAD_COOLDOWN) return reply(ack, { error: 'Biraz bekle, çok hızlı yüklüyorsun.' });
        lastUpload = Date.now();
        const uuid = crypto.randomUUID();
        if (!(await store.putFile(`yapboz/${uuid}`, data, type))) return reply(ack, { error: 'Resim kaydedilemedi, biraz sonra tekrar dene.' });
        if (list.length >= MAX) return reply(ack, { error: 'Odada en fazla 10 yapboz olabilir; önce birini sil.' }); // beklerken dolduysa
        uploads.set(uuid, { buf: data, type });
        image = `/yapboz-img/${uuid}`;
        const k = Math.min(1, WORLD_SIDE / Math.max(size.w, size.h));
        w = Math.round(size.w * k);
        h = Math.round(size.h * k);
        name = 'Yüklenen resim';
      }
      if (typeof msg.name === 'string' && msg.name.trim()) name = msg.name.trim().slice(0, NAME_MAX);
      const { cols, rows } = Y.grid(level, w, h);
      const p = { id: crypto.randomUUID(), name, image, level, w, h, cols, rows, seed: crypto.randomInt(1, 2 ** 31), x: [], y: [], g: [], done: false, by: c.name, at: Date.now() };
      Y.scatter(p, Math.random);
      list.push(p);
      save(c.code);
      sendList(c.code);
      reply(ack, { id: p.id });
    });

    socket.on('yapboz:open', (msg, ack) => {
      const c = ctx();
      const p = c && find(c.code, msg?.id);
      if (!p) return reply(ack, { error: 'Bu yapboz bulunamadı.' });
      if (opened.get(socket.id)?.id !== p.id) close(socket);
      opened.set(socket.id, { code: c.code, id: p.id });
      socket.join(channel(c.code, p.id));
      const l = liveOf(p.id);
      l.solvers.set(socket.id, c.name);
      sendList(c.code);
      const held = Object.fromEntries([...l.held].map(([g, h]) => [g, h.name]));
      reply(ack, { puzzle: { ...Y.encode(p), held } });
    });

    socket.on('yapboz:leave', () => close(socket));

    socket.on('yapboz:grab', (msg, ack) => {
      const c = ctx();
      const p = c && mine(c.code, msg?.id);
      if (!p) return reply(ack, { error: 'Bu yapboz açık değil.' });
      const g = msg.g;
      if (p.done || !Number.isInteger(g) || !p.g.includes(g)) return reply(ack, { error: 'Bu parça yok.' });
      const l = liveOf(p.id);
      const h = l.held.get(g);
      if (h && h.sid !== socket.id) return reply(ack, { error: 'Bu parçayı başkası tutuyor.' });
      // piece verilirse (tek parça modu) o parça grubundan koparılıp tek başına tutulur.
      const piece = msg.piece;
      if (piece !== undefined && (!Number.isInteger(piece) || p.g[piece] !== g)) return reply(ack, { error: 'Bu parça yok.' });
      for (const [og, oh] of [...l.held]) if (oh.sid === socket.id && og !== g) release(c.code, p.id, og);
      let take = g;
      if (piece !== undefined) {
        const changed = Y.detach(p, piece);
        if (changed.length) {
          release(c.code, p.id, g);
          take = piece;
          socket.to(channel(c.code, p.id)).emit('yapboz:split', { id: p.id, pieces: changed });
          save(c.code);
          sendList(c.code);
        }
      }
      l.held.set(take, { sid: socket.id, name: c.name, at: Date.now() });
      socket.to(channel(c.code, p.id)).emit('yapboz:held', { id: p.id, g: take, by: c.name });
      reply(ack, piece !== undefined && take !== g ? { g: take } : {});
    });

    // Tutulan grup (yoksa null).
    const holding = (c, msg) => {
      const p = c && mine(c.code, msg?.id);
      const h = p && live.get(p.id)?.held.get(msg.g);
      return h && h.sid === socket.id ? { p, h } : null;
    };
    const anchor = (p, g) => p.g.indexOf(g);

    // Tutmadığı grubu oynatan (kilidi düşmüş) istemciye grubun gerçek yeri gönderilir.
    const stale = (c, msg) => {
      const p = c && mine(c.code, msg?.id);
      if (p && Number.isInteger(msg.g) && p.g.includes(msg.g)) socket.emit('yapboz:dropped', correction(p, msg.g));
    };

    socket.on('yapboz:move', (msg) => {
      const c = ctx();
      const got = holding(c, msg);
      if (!got) return stale(c, msg);
      if (Date.now() - lastMove < MOVE_GAP) return;
      const { p, h } = got;
      if (!Y.moveGroup(p, msg.g, msg.x, msg.y)) return;
      lastMove = Date.now();
      h.at = lastMove;
      const a = anchor(p, msg.g);
      socket.to(channel(c.code, p.id)).emit('yapboz:moved', { id: p.id, g: msg.g, x: p.x[a], y: p.y[a] });
    });

    socket.on('yapboz:drop', (msg) => {
      const c = ctx();
      const got = holding(c, msg);
      if (!got) return stale(c, msg);
      const { p } = got;
      const l = live.get(p.id);
      Y.moveGroup(p, msg.g, msg.x, msg.y); // geçersiz konumda grup son yerinde bırakılır
      l.held.delete(msg.g);
      const others = new Set(l.held.keys());
      const g = Y.snap(p, msg.g, others) ?? msg.g;
      const pieces = Y.members(p, g).map((i) => [i, p.x[i], p.y[i], g]);
      const wasDone = p.done;
      p.done = Y.done(p);
      const progress = Y.progress(p);
      io.to(channel(c.code, p.id)).emit('yapboz:dropped', { id: p.id, from: msg.g, pieces, progress, done: p.done });
      save(c.code);
      sendList(c.code);
      if (p.done && !wasDone) {
        l.held.clear();
        const room = getRoom(c.code);
        if (room) postSystem(room, `🧩 "${p.name}" yapbozu tamamlandı!`);
      }
    });

    socket.on('yapboz:delete', (msg, ack) => {
      const c = ctx();
      const list = c && listOf(c.code);
      const i = list ? list.findIndex((p) => p.id === msg?.id) : -1;
      if (i < 0) return reply(ack, { error: 'Bu yapboz bulunamadı.' });
      const [p] = list.splice(i, 1);
      drop(c.code, p);
      save(c.code);
      sendList(c.code);
      reply(ack, {});
    });

    socket.on('yapboz:reset', (msg, ack) => {
      const c = ctx();
      const p = c && find(c.code, msg?.id);
      if (!p) return reply(ack, { error: 'Bu yapboz bulunamadı.' });
      if (!p.done) return reply(ack, { error: 'Yapboz bitmeden baştan başlatılamaz.' });
      p.seed = crypto.randomInt(1, 2 ** 31);
      Y.scatter(p, Math.random);
      liveOf(p.id).held.clear();
      io.to(channel(c.code, p.id)).emit('yapboz:reset', { puzzle: { ...Y.encode(p), held: {} } });
      save(c.code);
      sendList(c.code);
      reply(ack, {});
    });
  }

  // Silinen yapbozun açık kanalı kapanır, yüklenen resmi silinir.
  function drop(code, p) {
    io.to(channel(code, p.id)).emit('yapboz:closed', { id: p.id });
    io.in(channel(code, p.id)).socketsLeave(channel(code, p.id));
    for (const [sid, cur] of [...opened]) if (cur.id === p.id) opened.delete(sid);
    live.delete(p.id);
    const uuid = uploadId(p);
    if (uuid) {
      uploads.delete(uuid);
      store.deleteFile(`yapboz/${uuid}`);
    }
  }

  // Odadan çıkan soket (oda kodu artık başka olabilir; soket id yeter).
  function left(socket) {
    close(socket);
  }

  // Kapanan odanın bütün yapbozları ve resimleri silinir.
  function purge(code) {
    const list = lists.get(code);
    if (!list?.length) return;
    for (const p of list) drop(code, p);
    list.length = 0;
    save(code);
  }

  async function getImage(uuid) {
    if (!/^[\w-]{36}$/.test(uuid)) return null;
    let img = uploads.get(uuid);
    if (!img) {
      img = await store.getFile(`yapboz/${uuid}`);
      if (!img || img.type !== 'image/jpeg') return null;
      uploads.set(uuid, img);
    }
    return img;
  }

  return { load, bind, left, purge, summaries, getImage, MAX };
}

module.exports = { create, jpegSize, MAX };
