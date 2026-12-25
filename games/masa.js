// ---------- Masa: Serbest masa bağlayıcısı ----------
// Saf model games/masa/serbest.js'te; burada soket olayları, kilitler, hız sınırı, kişiye özel yayın,
// kayıt ve resimler var. Sunucu otoriterdir: masa durumu odanın kendi nesnesinde değil `tables`ta durur
// (oda boşalınca silinse de masa kalır); room_state'te oda başına 'masa' satırı.
//
// Her durum değişikliğinde kanaldaki HER soket kendi görünümünü (serbest.view) alır; tek görünüm yayınlanmaz.
// Parça taşımak kilitle olur: tutan odadan çıkınca/kopunca, bırakınca ya da LOCK_MS hareketsiz kalınca düşer.

const S = require('./masa/serbest');

const LOCK_MS = Number(process.env.MASA_LOCK_MS) || 30000;
const MOVE_GAP = 30; // ms; istemci 50 ms'de bir yollar, daha sıkı gelen hareket atlanır
const RATE = { adet: 10, pencere: 1000 }; // işlem/ekle/bırak/tut toplam, soket başına
const ZAR_GAP = 1000; // ms
const IMAGE_MAX = 3 * 1024 * 1024;
const ISLEMLER = ['cevir', 'dondur', 'karistir', 'cek', 'dagit', 'elineAl', 'masayaKoy', 'zar', 'zarlar', 'desteyeEkle', 'sil'];
const YOK = 'Bu parça bulunamadı.';
const TUTULU = 'Bu parçayı başkası tutuyor.';
const KILITLI = 'Masa kilitli; yalnız oda sahibi değiştirebilir.';
const HIZLI = 'Biraz bekle, çok hızlı.';
const YUKLEME_HIZLI = 'Biraz bekle, çok hızlı yüklüyorsun.';
const RENK_SAYISI = 10; // istemcideki oyuncu paleti (public/masa/oyuncu.mjs) ile aynı uzunluk
const UYKU = 'Perde indi: şimdi masaya dokunamazsın.';
const PERDE_MESAJ = 'Köy uyuyor';
const PERDE_MESAJ_MAX = 60;
// Perdeyi açık tutan kimse masada kalmazsa perde bu süre sonra kendiliğinden kalkar (yenileme payı).
const PERDE_BEKLE = Number(process.env.MASA_PERDE_BEKLE_MS) || 10000;
const ISARET_GAP = 400; // ms; soket başına en sık işaret aralığı
const GRUP_MAX = 100; // birlikte tutulup taşınabilecek en çok parça
// Tahta resmi yükleme aralığı (soket başına); testler MASA_UPLOAD_COOLDOWN_MS ile değiştirir.
const UPLOAD_COOLDOWN = process.env.MASA_UPLOAD_COOLDOWN_MS != null ? Number(process.env.MASA_UPLOAD_COOLDOWN_MS) : 2000;

// Masaya oturana renk sırası (0..sayi-1). Atanmış adın rengi korunur (yenileyince değişmez); yeni ada en küçük boş
// sıra verilir; boş yoksa masası kapalı birinin sırası devralınır; o da yoksa (sayi'dan fazla açık kişi) sıra döner.
// harita: Map<ad, sıra> (yerinde değişir), acik: masası açık adlar.
function renkAta(harita, acik, ad, sayi = RENK_SAYISI) {
  if (harita.has(ad)) return harita.get(ad);
  const dolu = new Set(harita.values());
  let sira = -1;
  for (let i = 0; i < sayi; i++) if (!dolu.has(i)) { sira = i; break; }
  if (sira < 0) {
    const eski = [...harita].find(([a]) => !acik.has(a));
    if (eski) { harita.delete(eski[0]); sira = eski[1]; } else sira = harita.size % sayi;
  }
  harita.set(ad, sira);
  return sira;
}

function create({ io, getRoom, store, keepImage, forgetImage, canManage }) {
  const tables = new Map();   // oda kodu -> serbest masa durumu
  const held = new Map();     // oda kodu -> Map<id, { sid, ad, at }>
  const opened = new Map();   // soket id -> { code, ad }
  const surum = new Map();    // oda kodu -> değişiklik sayacı
  const renkler = new Map();  // oda kodu -> Map<ad, renk sırası>
  // Perde: oda kodu -> { uyanik: Set<ad>, mesaj, bekle }. Uyanık olmayanlar masayı göremez ve dokunamaz;
  // sunucu onlara parça, el ya da hareket yayını göndermez (perde yalnız istemcide çizilseydi aşılabilirdi).
  const perdeler = new Map();

  const channel = (code) => `${code}:masa`;
  const tableOf = (code) => {
    if (!tables.has(code)) tables.set(code, S.create());
    return tables.get(code);
  };
  const heldOf = (code) => {
    if (!held.has(code)) held.set(code, new Map());
    return held.get(code);
  };
  const save = (code) => store.save(code, 'masa', () => S.encode(tableOf(code)));
  const renkOf = (code) => {
    if (!renkler.has(code)) renkler.set(code, new Map());
    return renkler.get(code);
  };
  const uyuyor = (code, ad) => {
    const p = perdeler.get(code);
    return !!p && !p.uyanik.has(ad);
  };
  const acikAdlar = (code) => [...new Set([...opened.values()].filter((o) => o.code === code).map((o) => o.ad))];
  // Odadaki herkes (masayı açmamış olanlar dahil): perde adla uygulanır, sonradan masayı açan uyanık listede yoksa uyur.
  const odaAdlari = (code) => [...new Set([...(getRoom(code)?.users.values() || [])].map((u) => u.name))];
  // yon: bu soketin sahibi oda yöneticisi mi (uyuyan yönetici perdeyi yine de kaldırabilsin).
  function viewOf(code, ad, yon = false) {
    const p = perdeler.get(code);
    const renk = Object.fromEntries(renkOf(code));
    if (p && !p.uyanik.has(ad)) {
      // Uyuyan: masadan hiçbir şey yok (el ve değişiklik sayacı dahil); yalnız perde bilgisi.
      return { surum: 0, renkler: renk, kilit: false, bilesenler: [], perde: { uyuyor: true, mesaj: p.mesaj, yonetebilir: yon } };
    }
    const v = { surum: surum.get(code) || 0, renkler: renk, ...S.view(tableOf(code), ad) };
    // Kimlerin uyuduğunu istemci odadakilerden çıkarır (giren/çıkanla birlikte güncel kalır).
    if (p) v.perde = { uyuyor: false, mesaj: p.mesaj, uyanik: [...p.uyanik].sort(), yonetebilir: true };
    return v;
  }
  function viewFor(code, sid) {
    const cur = opened.get(sid);
    if (!cur) return null;
    const s = io.sockets.sockets.get(sid);
    return viewOf(code, cur.ad, !!s && canManage(code, s));
  }
  // Perdeden etkilenen olay yayını: uyuyanlara hiçbir şey gitmez. haric: bu soket (olayı yapan) atlanır.
  function yay(code, olay, veri, { haric = null, ucucu = false } = {}) {
    for (const [sid, cur] of opened) {
      if (cur.code !== code || sid === haric || uyuyor(code, cur.ad)) continue;
      const s = io.sockets.sockets.get(sid);
      if (s) (ucucu ? s.volatile : s).emit(olay, veri);
    }
  }
  // Masadaki herkese: `ad` bu parçalarla oynadı (istemci kısa süre o kişinin renginde çerçeve gösterir).
  // Yalnız masadaki (herkesin gördüğü) parça kimlikleri gider; ele giden kartların kimlikleri yayınlanmaz.
  const dokundu = (code, ad, idler) => {
    const liste = idler.filter((id) => typeof id === 'string');
    if (liste.length) yay(code, 'masa:dokundu', { by: ad, idler: liste });
  };
  const heldNames = (code) => Object.fromEntries([...heldOf(code)].map(([id, h]) => [id, h.ad]));

  // Kanaldaki her sokete kendi görünümü.
  function broadcast(code) {
    for (const [sid, cur] of opened) {
      // Uyuyana masa değişikliği bildirilmez (etkinlik zamanı bile ipucu olur); perde değişince ayrıca alır.
      if (cur.code === code && !uyuyor(code, cur.ad)) io.sockets.sockets.get(sid)?.emit('masa:durum', viewFor(code, sid));
    }
  }

  function release(code, id) {
    if (!heldOf(code).delete(id)) return;
    yay(code, 'masa:tutuldu', { id, by: null });
  }

  // ---- Perde ----
  // Perde değişti (kuruldu, güncellendi, kalktı): herkes kendi görünümünü, uyanıklar tutulanlar haritasını alır.
  function perdeDegisti(code) {
    surum.set(code, (surum.get(code) || 0) + 1);
    for (const [sid, cur] of opened) {
      if (cur.code !== code) continue;
      const s = io.sockets.sockets.get(sid);
      if (!s) continue;
      s.emit('masa:durum', viewFor(code, sid));
      if (!uyuyor(code, cur.ad)) s.emit('masa:tutulanlar', { tutulan: heldNames(code) });
    }
  }
  function perdeKaldir(code) {
    const p = perdeler.get(code);
    if (!p) return;
    clearTimeout(p.bekle);
    perdeler.delete(code);
    perdeDegisti(code);
  }
  function perdeKur(code, uyanik, mesaj) {
    clearTimeout(perdeler.get(code)?.bekle);
    perdeler.set(code, { uyanik, mesaj, bekle: null });
    // Uyuyanların tuttuğu parçalar serbest kalır (bırakamazlar).
    for (const [id, h] of [...heldOf(code)]) {
      const cur = opened.get(h.sid);
      if (!cur || !uyuyor(code, cur.ad)) continue;
      release(code, id);
    }
    perdeDegisti(code);
    perdeIzle(code);
  }
  // Perdeyi açık tutacak uyanık kimse masada yoksa (hepsi çıktı), yenileme payından sonra perde kalkar:
  // sonsuza dek uyuyan bir masa kalmaz. Uyanık biri dönerse sayaç iptal olur.
  function perdeIzle(code) {
    const p = perdeler.get(code);
    if (!p) return;
    const varMi = acikAdlar(code).some((a) => p.uyanik.has(a));
    if (varMi) { clearTimeout(p.bekle); p.bekle = null; return; }
    if (p.bekle) return;
    p.bekle = setTimeout(() => {
      const q = perdeler.get(code);
      if (!q || q !== p) return;
      p.bekle = null;
      if (!acikAdlar(code).some((a) => p.uyanik.has(a))) perdeKaldir(code);
    }, PERDE_BEKLE);
    p.bekle.unref?.();
  }

  // Masadan kalkan (birleşen, silinen, ele alınan) parçaların kilidi düşer.
  function sweepGone(code) {
    const st = tableOf(code);
    for (const id of [...heldOf(code).keys()]) {
      const b = st.items.find((x) => x.id === id);
      if (!b || (b.tur === 'kart' && b.sahip)) release(code, id);
    }
  }

  // Bir değişiklik sonrası ortak adımlar: sayaç, kilit temizliği, yayın, kayıt.
  function changed(code) {
    surum.set(code, (surum.get(code) || 0) + 1);
    sweepGone(code);
    broadcast(code);
    save(code);
  }

  function close(socket, sid = socket?.id) {
    const cur = opened.get(sid);
    if (!cur) return;
    opened.delete(sid);
    for (const [id, h] of [...heldOf(cur.code)]) if (h.sid === sid) release(cur.code, id);
    socket?.leave(channel(cur.code));
    perdeIzle(cur.code);
  }

  // Hareketsiz kilitler düşer; tutan hâlâ sürüklüyor olabilir: kendi görünümüyle yerine döner.
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [code, m] of held) {
      for (const [id, h] of [...m]) {
        if (now - h.at < LOCK_MS) continue;
        release(code, id);
        if (opened.has(h.sid)) io.sockets.sockets.get(h.sid)?.emit('masa:durum', viewFor(code, h.sid));
      }
    }
  }, Math.max(50, Math.min(1000, LOCK_MS / 3)));
  sweep.unref?.();

  function bind(socket, codeOf) {
    let lastMove = 0;
    let lastZar = 0;
    let lastUpload = 0;
    let lastIsaret = 0;
    const stamps = [];
    const ctx = () => {
      const code = codeOf();
      if (!code) return null;
      const user = getRoom(code)?.users.get(socket.id);
      return user ? { code, ad: user.name } : null;
    };
    const reply = (ack, v) => typeof ack === 'function' && ack(v);
    const fail = (ack, error) => reply(ack, { error });
    // Açık masası olan bağlam; yoksa null.
    const openCtx = () => {
      const c = ctx();
      const cur = opened.get(socket.id);
      return c && cur && cur.code === c.code ? c : null;
    };
    const hizli = () => {
      const now = Date.now();
      while (stamps.length && now - stamps[0] >= RATE.pencere) stamps.shift();
      if (stamps.length >= RATE.adet) return true;
      stamps.push(now);
      return false;
    };
    const masadaBul = (code, id) => {
      const b = typeof id === 'string' ? tableOf(code).items.find((x) => x.id === id) : null;
      return b && !(b.tur === 'kart' && b.sahip) ? b : null;
    };
    // Başkasının tuttuğu parça mı?
    const baskasi = (code, id) => {
      const h = typeof id === 'string' ? heldOf(code).get(id) : null;
      return !!h && h.sid !== socket.id;
    };
    // Başkalarının tuttuğu parçaların kimlikleri (bırakılan parça havadakiyle birleşmez).
    const baskalarinin = (code) => new Set([...heldOf(code)].filter(([, h]) => h.sid !== socket.id).map(([k]) => k));
    const kilitli = (code) => tableOf(code).kilit && !canManage(code, socket);
    const uyku = (c) => uyuyor(c.code, c.ad);
    const obj = (m) => !!m && typeof m === 'object' && !Array.isArray(m);

    socket.on('masa:ac', (_, ack) => {
      const c = ctx();
      if (!c) return fail(ack, 'Odada değilsin.');
      if (opened.get(socket.id)?.code !== c.code) close(socket);
      const acik = new Set([...opened.values()].filter((o) => o.code === c.code).map((o) => o.ad));
      const yeni = !renkOf(c.code).has(c.ad);
      renkAta(renkOf(c.code), acik, c.ad);
      opened.set(socket.id, { code: c.code, ad: c.ad });
      socket.join(channel(c.code));
      reply(ack, { durum: viewFor(c.code, socket.id), tutulan: uyuyor(c.code, c.ad) ? {} : heldNames(c.code) });
      perdeIzle(c.code);
      if (yeni) broadcast(c.code); // ötekiler yeni gelenin rengini öğrensin
    });

    socket.on('masa:kapat', () => close(socket));
    // Eski soketin yerine yenisi girerken leaveRoom çalışmaz; temizlik ona bağlı olmasın.
    socket.on('disconnect', () => close(socket));

    // Çoklu seçimle birlikte taşınacak parça kimlikleri (2..GRUP_MAX, tekrarsız); geçersizse null.
    const grupIdleri = (liste) => {
      if (!Array.isArray(liste) || liste.length < 2 || liste.length > GRUP_MAX) return null;
      const idler = liste.map((o) => (obj(o) ? o.id : o));
      if (idler.some((id) => typeof id !== 'string') || new Set(idler).size !== idler.length) return null;
      return idler;
    };

    // { id } bir parçayı, { idler: [id...] } çoklu seçimi birlikte tutar. Grup ya hep birden tutulur ya hiç: biri
    // masada yoksa ya da başkasının elindeyse hiçbiri tutulmaz. Tutanın öteki tutuşları düşer.
    socket.on('masa:tut', (msg, ack) => {
      const c = openCtx();
      if (!c) return fail(ack, 'Masa açık değil.');
      if (uyku(c)) return fail(ack, UYKU);
      if (kilitli(c.code)) return fail(ack, KILITLI);
      if (hizli()) return fail(ack, HIZLI);
      if (obj(msg) && msg.idler !== undefined) {
        const idler = grupIdleri(msg.idler);
        if (!idler) return fail(ack, 'Geçersiz seçim.');
        if (idler.some((id) => !masadaBul(c.code, id))) return fail(ack, YOK);
        if (idler.some((id) => baskasi(c.code, id))) return fail(ack, TUTULU);
        const set = new Set(idler);
        for (const [oid, h] of [...heldOf(c.code)]) if (h.sid === socket.id && !set.has(oid)) release(c.code, oid);
        for (const id of idler) {
          const b = masadaBul(c.code, id);
          const onceki = heldOf(c.code).get(id);
          heldOf(c.code).set(id, { sid: socket.id, ad: c.ad, at: Date.now(), yer: onceki ? onceki.yer : [b.x, b.z] });
          yay(c.code, 'masa:tutuldu', { id, by: c.ad }, { haric: socket.id });
        }
        return reply(ack, {});
      }
      const id = obj(msg) ? msg.id : null;
      if (!masadaBul(c.code, id)) return fail(ack, YOK);
      if (baskasi(c.code, id)) return fail(ack, TUTULU);
      for (const [oid, h] of [...heldOf(c.code)]) if (h.sid === socket.id && oid !== id) release(c.code, oid);
      const b = masadaBul(c.code, id);
      const onceki = heldOf(c.code).get(id); // aynı sahibin yinelenen tutuşu ilk yeri korur
      heldOf(c.code).set(id, { sid: socket.id, ad: c.ad, at: Date.now(), yer: onceki ? onceki.yer : [b.x, b.z] });
      yay(c.code, 'masa:tutuldu', { id, by: c.ad }, { haric: socket.id });
      reply(ack, {});
    });

    // { id, x, z } ya da birlikte taşınan grup için { idler: [{ id, x, z }...] }: yalnız tuttuklarım taşınır.
    socket.on('masa:tasi', (msg) => {
      const c = openCtx();
      if (!c || !obj(msg)) return;
      if (msg.idler !== undefined) {
        if (!grupIdleri(msg.idler) || msg.idler.some((o) => !obj(o))) return;
        if (uyku(c) || kilitli(c.code)) return;
        if (Date.now() - lastMove < MOVE_GAP) return;
        const st = tableOf(c.code);
        const simdi = Date.now();
        const tasinan = [];
        for (const o of msg.idler) {
          const h = heldOf(c.code).get(o.id);
          if (!h || h.sid !== socket.id) continue;
          if (S.tasi(st, c.ad, o.id, o.x, o.z).error) continue;
          h.at = simdi;
          const b = st.items.find((x) => x.id === o.id);
          tasinan.push({ id: o.id, x: b.x, z: b.z });
        }
        if (!tasinan.length) return;
        lastMove = simdi;
        // Tek olay: art arda uçucu yayınlarda sonrakiler düşebilir.
        yay(c.code, 'masa:tasindi', { idler: tasinan, by: c.ad }, { haric: socket.id, ucucu: true });
        return;
      }
      const h = typeof msg.id === 'string' ? heldOf(c.code).get(msg.id) : null;
      if (!h || h.sid !== socket.id) return;
      if (uyku(c) || kilitli(c.code)) return;
      if (Date.now() - lastMove < MOVE_GAP) return;
      const st = tableOf(c.code);
      if (S.tasi(st, c.ad, msg.id, msg.x, msg.z).error) return;
      lastMove = h.at = Date.now();
      const b = st.items.find((x) => x.id === msg.id);
      yay(c.code, 'masa:tasindi', { id: msg.id, x: b.x, z: b.z, by: c.ad }, { haric: socket.id, ucucu: true });
    });

    // { id, x, z } bırakır; { id, iptal: true } parçayı tutulduğu yere döndürür (desteye girmez, komşuya yapışmaz).
    // Hız sınırına sayılmaz: geçerli tutuş ister (tutmak sayılır) ve reddedilseydi parça kilitli kalırdı.
    socket.on('masa:birak', (msg, ack) => {
      const c = openCtx();
      if (!c) return fail(ack, 'Masa açık değil.');
      if (uyku(c)) return fail(ack, UYKU);
      if (obj(msg) && msg.idler !== undefined) return grupBirak(c, msg, ack);
      const id = obj(msg) ? msg.id : null;
      if (kilitli(c.code)) {
        // Masa kilitlendi: tutuş düşer, parça sunucudaki yerinde kalır; tutan kendi görünümüyle düzelir.
        if (heldOf(c.code).get(id)?.sid === socket.id) {
          release(c.code, id);
          socket.emit('masa:durum', viewFor(c.code, socket.id));
        }
        return fail(ack, KILITLI);
      }
      const h = typeof id === 'string' ? heldOf(c.code).get(id) : null;
      if (!h) return fail(ack, masadaBul(c.code, id) ? 'Bu parçayı tutmuyorsun.' : YOK);
      if (h.sid !== socket.id) return fail(ack, TUTULU);
      const r = msg.iptal === true
        ? S.tasi(tableOf(c.code), c.ad, id, ...h.yer)
        : S.birak(tableOf(c.code), c.ad, id, msg.x, msg.z, baskalarinin(c.code));
      if (r.error) return reply(ack, r);
      release(c.code, id);
      changed(c.code);
      if (msg.iptal !== true) dokundu(c.code, c.ad, [r.birlesti || id]);
      reply(ack, r);
    });

    // Birlikte taşınan grubu bırakır: { idler: [{ id, x, z }...] } ya da { idler: [id...], iptal: true } (tutulduğu
    // yerlere). Grup olduğu gibi yer değiştirir: desteye girmez, birbirine ya da komşu karoya yapışmaz. Yalnız benim
    // tuttuklarım bırakılır (arada kilidi düşen atlanır).
    function grupBirak(c, msg, ack) {
      const idler = grupIdleri(msg.idler);
      if (!idler) return fail(ack, 'Geçersiz seçim.');
      const benim = (id) => heldOf(c.code).get(id)?.sid === socket.id;
      if (kilitli(c.code)) {
        const vardi = idler.filter(benim);
        for (const id of vardi) release(c.code, id);
        if (vardi.length) socket.emit('masa:durum', viewFor(c.code, socket.id));
        return fail(ack, KILITLI);
      }
      const st = tableOf(c.code);
      const iptal = msg.iptal === true;
      const yerler = new Map(msg.idler.map((o) => [obj(o) ? o.id : o, o]));
      const birakilan = [];
      for (const id of idler) {
        if (!benim(id)) continue;
        const o = yerler.get(id);
        const r = iptal ? S.tasi(st, c.ad, id, ...heldOf(c.code).get(id).yer) : S.tasi(st, c.ad, id, o && o.x, o && o.z);
        if (r.error && !iptal) S.tasi(st, c.ad, id, ...heldOf(c.code).get(id).yer); // bozuk konum: yerine döner
        release(c.code, id);
        birakilan.push(id);
      }
      if (!birakilan.length) return fail(ack, 'Bu parçaları tutmuyorsun.');
      changed(c.code);
      if (!iptal) dokundu(c.code, c.ad, birakilan);
      reply(ack, {});
    }

    socket.on('masa:islem', (msg, ack) => {
      const c = openCtx();
      if (!c) return fail(ack, 'Masa açık değil.');
      if (!obj(msg) || !ISLEMLER.includes(msg.tur)) return fail(ack, YOK);
      if (uyku(c)) return fail(ack, UYKU);
      if (kilitli(c.code)) return fail(ack, KILITLI);
      if (hizli()) return fail(ack, HIZLI);
      const { id } = msg;
      if (baskasi(c.code, id) || (msg.tur === 'desteyeEkle' && baskasi(c.code, msg.desteId))) return fail(ack, TUTULU);
      const st = tableOf(c.code);
      let r;
      switch (msg.tur) {
        case 'cevir': r = S.cevir(st, c.ad, id); break;
        case 'dondur': r = S.dondur(st, c.ad, id, msg.yon); break;
        case 'karistir': r = S.karistir(st, c.ad, id); break;
        case 'cek': r = S.cek(st, c.ad, id, msg.hedef === 'el' ? 'el' : obj(msg.hedef) ? msg.hedef : null, msg.adet); break;
        case 'dagit': {
          const adlar = new Set([...getRoom(c.code).users.values()].map((u) => u.name));
          if (!Array.isArray(msg.kisiler) || !msg.kisiler.every((k) => adlar.has(k))) return fail(ack, 'Geçersiz oyuncu listesi.');
          r = S.dagit(st, c.ad, id, msg.kisiler, msg.n);
          break;
        }
        case 'elineAl': r = S.elineAl(st, c.ad, id); break;
        case 'masayaKoy': r = S.masayaKoy(st, c.ad, id, msg.x, msg.z, msg.acik, baskalarinin(c.code)); break;
        case 'desteyeEkle': r = S.desteyeEkle(st, c.ad, id, msg.desteId); break;
        case 'zar':
          if (Date.now() - lastZar < ZAR_GAP) return fail(ack, HIZLI);
          r = S.zarAt(st, c.ad, id);
          if (!r.error) lastZar = Date.now();
          break;
        case 'zarlar': {
          // Toplu atış tek atış sayılır; başkasının tuttuğu zarlar atılmaz.
          if (Date.now() - lastZar < ZAR_GAP) return fail(ack, HIZLI);
          r = S.zarlarAt(st, c.ad, Math.random, baskalarinin(c.code));
          if (!r.error) lastZar = Date.now();
          break;
        }
        default: r = S.sil(st, c.ad, id);
      }
      if (r.error) return reply(ack, r);
      if (r.resim) forgetImage(r.resim);
      changed(c.code);
      dokundu(c.code, c.ad, dokunulan(msg, r));
      reply(ack, r.resim ? {} : r);
    });

    socket.on('masa:ekle', (msg, ack) => {
      const c = openCtx();
      if (!c) return fail(ack, 'Masa açık değil.');
      if (!obj(msg)) return fail(ack, 'Geçersiz parça.');
      if (uyku(c)) return fail(ack, UYKU);
      if (kilitli(c.code)) return fail(ack, KILITLI);
      if (hizli()) return fail(ack, HIZLI);
      const spec = { tur: msg.tur, renk: msg.renk, sekil: msg.sekil, joker: msg.joker === true, x: msg.x, z: msg.z, adet: msg.adet, set: msg.set, kisi: msg.kisi, yeniTur: msg.yeniTur === true };
      // Set: oyuncu taşları masası açık olanların renginde (renk sırasıyla; kuran önce değil, herkeste aynı sıra).
      if (msg.tur === 'set') spec.renkler = [...new Set([...opened.values()].filter((o) => o.code === c.code).map((o) => renkOf(c.code).get(o.ad)))].filter(Number.isInteger).sort((a, b) => a - b);
      let resim = null;
      if (msg.tur === 'tahta') {
        // Sınırlar resim saklanmadan önce bakılır; dolu masaya boşuna yazılmaz.
        const st0 = tableOf(c.code);
        if (st0.items.length >= S.LIMIT.BILESEN) return fail(ack, `Masada en fazla ${S.LIMIT.BILESEN} parça olabilir.`);
        if (st0.items.filter((b) => b.tur === 'tahta').length >= S.LIMIT.RESIM) return fail(ack, `Masaya en fazla ${S.LIMIT.RESIM} resim eklenebilir.`);
        if ((msg.x !== undefined || msg.z !== undefined) && !S.kirp(msg.x, msg.z)) return fail(ack, 'Geçersiz konum.');
        if (Date.now() - lastUpload < UPLOAD_COOLDOWN) return fail(ack, YUKLEME_HIZLI);
        lastUpload = Date.now();
        resim = keepImage(msg.data, msg.type, IMAGE_MAX);
        if (!resim) return fail(ack, 'Bu resim eklenemedi (desteklenmeyen tür ya da çok büyük).');
        spec.resim = resim;
      }
      const r = S.ekle(tableOf(c.code), c.ad, spec);
      if (r.error) {
        if (resim) forgetImage(resim);
        return reply(ack, r);
      }
      changed(c.code);
      dokundu(c.code, c.ad, r.idler || [r.id]);
      reply(ack, r);
    });

    // İşaret (ping): masadaki bir noktayı uyanık herkese gösterir. Durum değişmez, kaydedilmez; yalnız hız sınırı var.
    socket.on('masa:isaret', (msg, ack) => {
      const c = openCtx();
      if (!c) return fail(ack, 'Masa açık değil.');
      if (uyku(c)) return fail(ack, UYKU);
      if (!obj(msg) || !Number.isFinite(msg.x) || !Number.isFinite(msg.z)) return fail(ack, 'Geçersiz nokta.');
      const simdi = Date.now();
      if (simdi - lastIsaret < ISARET_GAP) return fail(ack, HIZLI);
      lastIsaret = simdi;
      const x = Math.max(-S.MASA.x, Math.min(S.MASA.x, msg.x));
      const z = Math.max(-S.MASA.z, Math.min(S.MASA.z, msg.z));
      yay(c.code, 'masa:isaret', { by: c.ad, x, z }, { haric: socket.id });
      reply(ack, {});
    });

    // Perde: uyanık olanlar dışındakilerin masası kapanır (sesli odadaki "gece": anlatıcı ile vampirler uyanık).
    // Perdeyi kuran/güncelleyen uyanık olanlardan biri ya da oda yöneticisidir; uyuyan yalnız yönetici olarak kaldırabilir.
    socket.on('masa:perde', (msg, ack) => {
      const c = openCtx();
      if (!c) return fail(ack, 'Masa açık değil.');
      if (!obj(msg)) return fail(ack, YOK);
      const p = perdeler.get(c.code);
      const yonetici = canManage(c.code, socket);
      const uyanikBen = !p || p.uyanik.has(c.ad);
      if (!uyanikBen && !yonetici) return fail(ack, UYKU);
      if (hizli()) return fail(ack, HIZLI);
      if (msg.acik !== true) {
        perdeKaldir(c.code);
        return reply(ack, {});
      }
      const adlar = odaAdlari(c.code);
      if (!Array.isArray(msg.uyanik) || msg.uyanik.length > 40 || !msg.uyanik.every((a) => typeof a === 'string' && adlar.includes(a))) {
        return fail(ack, 'Geçersiz oyuncu listesi.');
      }
      const uyanik = new Set(msg.uyanik);
      if (uyanikBen) uyanik.add(c.ad); // perdeyi yöneten kendini uyutmaz (kimse kaldıramaz hâle gelmesin)
      if (adlar.every((a) => uyanik.has(a))) {
        perdeKaldir(c.code); // herkes uyanıksa perde anlamsız
        return reply(ack, {});
      }
      const mesaj = typeof msg.mesaj === 'string' ? msg.mesaj.trim().slice(0, PERDE_MESAJ_MAX) : '';
      perdeKur(c.code, uyanik, mesaj || PERDE_MESAJ);
      reply(ack, {});
    });

    socket.on('masa:yonet', (msg, ack) => {
      const c = openCtx();
      if (!c) return fail(ack, 'Masa açık değil.');
      if (!obj(msg) || !['kilit', 'temizle'].includes(msg.tur)) return fail(ack, YOK);
      if (!canManage(c.code, socket)) return fail(ack, 'Bunu yalnız oda sahibi yapabilir.');
      if (uyku(c)) return fail(ack, UYKU);
      const st = tableOf(c.code);
      if (msg.tur === 'kilit') {
        st.kilit = msg.acik === true;
        // Kilit açılırken yönetici olmayanların tuttukları düşer.
        if (st.kilit) {
          for (const [id, h] of [...heldOf(c.code)]) {
            const s = io.sockets.sockets.get(h.sid);
            if (!s || !canManage(c.code, s)) release(c.code, id);
          }
        }
      } else {
        for (const r of S.temizle(st).resimler) forgetImage(r);
      }
      changed(c.code);
      reply(ack, {});
    });
  }

  // Odadan çıkan soket (oda kodu artık başka olabilir; soket id yeter).
  function left(socket) {
    close(socket);
  }

  // Yenileme payı dolup ayrılan oyuncunun eli masaya kapalı deste olarak döner.
  function ayrildi(code, ad) {
    if (!tables.has(code)) return;
    const st = tables.get(code);
    if (!st.items.some((b) => b.tur === 'kart' && b.sahip === ad)) return;
    S.ayrildi(st, ad);
    changed(code);
  }

  function load(code, data) {
    tables.set(code, S.decode(data));
  }

  // Kapanan odanın masası ve resimleri silinir.
  function purge(code) {
    const st = tables.get(code);
    if (!st) return;
    for (const [sid, cur] of [...opened]) if (cur.code === code) close(io.sockets.sockets.get(sid), sid);
    for (const b of st.items) if (b.tur === 'tahta') forgetImage(b.resim);
    tables.set(code, S.create());
    held.delete(code);
    surum.delete(code);
    renkler.delete(code);
    clearTimeout(perdeler.get(code)?.bekle);
    perdeler.delete(code);
    save(code);
  }

  return { bind, left, ayrildi, load, purge, LOCK_MS, MOVE_GAP };
}

// Başarılı işlemden sonra masada çerçevelenecek parçalar. Ele giden kartlar (cek 'el', elineAl, dagit) ve
// silinen parça yok; çekilen kartın kimliği yalnız masaya çekildiyse gider.
function dokunulan(msg, r) {
  switch (msg.tur) {
    case 'cevir': case 'dondur': case 'karistir': case 'zar': case 'dagit': return [msg.id];
    case 'cek': return msg.hedef === 'el' ? [msg.id] : [msg.id, ...(r.idler || [])];
    case 'masayaKoy': return [r.birlesti || r.id];
    case 'desteyeEkle': return [msg.desteId];
    case 'zarlar': return (r.degerler || []).map((z) => z.id);
    default: return [];
  }
}

module.exports = { create, renkAta, dokunulan, RENK_SAYISI };
