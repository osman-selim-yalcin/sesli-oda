// Masa kontrolleri: işaretçi, tekerlek, Safari gesture ve klavye olaylarını kamera ve ağ eylemlerine bağlar.
// Seçim durum makinesi girdi.mjs'te (saf); burada yalnız olayları ona verir, eylemleri uygular.
import { HAZIR, MASA, dondur, kaydir, sinirla, yaklas } from './kamera.mjs';
import { secimOlay, tekerlek, yeniSecim } from './girdi.mjs';
import { kisayolBul, zarOzeti } from './kisayollar.mjs';
import { setBicim } from './bilesen/setler.mjs';

const UZUN_BASMA_MS = 500;
const ISARET_BASMA_MS = 600; // dokunmatik: boş masaya uzun basma işaret (ping) verir
const UZUN_BASMA_ESIK = 8; // px: bundan çok kıpırdarsa uzun basma sayılmaz
const SURUKLE_PX = 4;      // boş yerde bunun üstü kıpırdama = kaydırma
const ADIM = 40;           // klavye ok adımı (ekran px'i)
const DONDUR_HIZ = 0.3;    // tekerlek ⇧ + kaydırma: px başına derece
const EGIM_HIZ = 0.3;      // orta tuş sürükleme: dikey px başına eğim derecesi

// canvas: tabindex=0 olan tuval.
// Seçenekler: cizim (isin/vurgula/kaldir), ag, hud (toast/menu; isteğe bağlı secili(), elOlay(olay), ipucu(o), kisayollar()),
// kameraAl()/kameraKoy(k),
// oturanlar() (kullanılmaz, ileride koltuk görseli için), bul(id) -> { id, tur, x, z } | null (sunucunun bildiği son konum),
// yerel(id, x, z) yerel yer değiştirme (x === null: kaldır), secildi(idler) çoklu seçim değişti (çerçeve için).
export function bagla(canvas, { cizim, ag, hud, kameraAl, kameraKoy, kameraHazir = (ad) => ({ ...HAZIR[ad] }), bul = () => null, yerel = () => {}, isaret = () => {}, secildi = () => {} }) {
  const kapat = [];
  const dinle = (hedef, olay, f, secenek) => {
    hedef.addEventListener(olay, f, secenek);
    kapat.push(() => hedef.removeEventListener(olay, f, secenek));
  };

  let secim = yeniSecim();
  let tutus = null;           // elimdeki parça { id, ozgun: {x, z}|null, son: [x, z]|null, tuttu, sozu }; her tutuş ayrı nesne
  let kapali = false;         // coz() sonrası toast ve ağ çağrısı yok
  let ustteki = null;         // imlecin altındaki parça (klavye için)
  let imlec = [0, 0];
  let imlecte = false;        // imleç tuvalin üstünde mi (klavye eylemleri altındaki parçaya uygulanır)
  const dokunuslar = new Map(); // pointerId -> { x, y, tur }
  let hareket = null;         // tek işaretçi boş yer kaydırması { id, x, y, kaydi, elTik }; elTik: elde seçili kart varken bırakınca tık sayılır
  let ikili = null;           // iki parmak { cx, cy, uzak, aci }
  let uzunBasma = null;       // { sayac, id, x, y }
  let fare = null;            // orta/sağ tuş sürüklemesi { id, dugme, x, y, bx, by, kaydi, menu }
  let sagKaydi = false;       // sağ tuşla kaydırıldı: ardından gelen contextmenu bastırılır
  let coklu = new Set();      // Cmd (Mac) / Ctrl + tıkla seçilen masa parçaları: biri sürüklenince hepsi birlikte taşınır

  const bildir = (m) => { if (!kapali) hud.toast(m); };
  const kamera = (f) => kameraKoy(f(kameraAl()));
  const parcaMi = (id) => typeof id === 'string' && !id.startsWith('el:');
  // Mac'te Ctrl + tık bağlam menüsüdür: çoklu seçim orada Cmd, ötekilerde Ctrl ile.
  const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
  const cokluTus = (e) => !!e.metaKey || (!!e.ctrlKey && !MAC);
  function cokluYaz(yeni) {
    if (yeni.size === coklu.size && [...yeni].every((id) => coklu.has(id))) return;
    coklu = yeni;
    secildi([...coklu]);
  }
  const cokluBitir = () => cokluYaz(new Set());
  // Tutuşun parçaları: grupsa hepsi, değilse tek parça.
  const tutusIdleri = (t) => (t.grup ? t.grup.map((u) => u.id) : [t.id]);
  // Grubun her parçasının önderin (x, z) konumuna göre yeri: [{ id, x, z }].
  const grupYerleri = (t, x, z) => t.grup.map((u) => ({ id: u.id, x: x + u.dx, z: z + u.dz }));

  // Taşıdığım parça (kaldırılmış, imlecin altında) hedef sayılmaz: altındaki deste/kart aranır.
  function bilgi(e) {
    const r = cizim.isin(e.clientX, e.clientY, tutus ? tutus.id : undefined);
    return { id: parcaMi(r.id) ? r.id : null, masa: r.masa };
  }
  const turu = (id) => { const p = id ? bul(id) : null; return p ? p.tur : null; };
  // Görünen yüzün biçimi (kart/kare/altigen/yuvarlak): kapalıysa arka yüzünden. Elden kart için kod hep görünür.
  const bicimi = (p) => {
    if (!p) return null;
    const yuz = p.tur === 'deste' ? (p.acik ? p.ust : null) : (p.acik || p.sahip ? p.kod : null);
    return setBicim(yuz || null, yuz ? undefined : p.arka).bicim;
  };
  const seciliElKart = () => (typeof hud.seciliKart === 'function' ? hud.seciliKart() : null);
  // Kart bu desteye girer mi (aynı biçim: jeton jeton yığınına, karo karo destesine)? Bilinmiyorsa girer sayılır.
  const desteyeUyar = (kart, desteId) => {
    const d = desteId ? bul(desteId) : null;
    if (!d || d.tur !== 'deste') return false;
    return !kart || bicimi(kart) === bicimi(d);
  };
  function altindaki() {
    if (!imlecte) return null;
    const r = cizim.isin(imlec[0], imlec[1], tutus ? tutus.id : undefined);
    return parcaMi(r.id) ? r.id : null;
  }
  const hata = (r) => { if (r && r.error) bildir(r.error); return r; };
  const seciliEl = () => (typeof hud.secili === 'function' ? hud.secili() : null);
  // El istakasındaki seçim olayı (karar el-secim.mjs'te, uygulama hud'da).
  const elOlay = (o) => { if (typeof hud.elOlay === 'function') hud.elOlay(o); };
  const ipucu = (o) => { if (typeof hud.ipucu === 'function') hud.ipucu(o); };
  // Üzerine gelinen kartın/destenin kart sayısı göstergesi (hud karar verir); null gizler.
  const sayac = (o) => { if (typeof hud.sayac === 'function') hud.sayac(o); };

  // Elde seçili kart varken masaya bırakılan tık: desteye tık ekler, masaya tık o noktaya koyar (Alt: kapalı),
  // masanın dışına (yüzeyin sınırı ötesine ya da ufka) tık seçimi kaldırır. Masadaki parçalar tutulmaz (tık seçili
  // kartı oraya koyar).
  const masaUstu = (m) => !!m && Math.abs(m[0]) <= MASA.x && Math.abs(m[1]) <= MASA.z;
  function elTikla(e) {
    const b = bilgi(e);
    if (b.id && desteyeUyar(seciliElKart(), b.id)) elOlay({ tur: 'desteTik', id: b.id });
    else if (masaUstu(b.masa)) elOlay({ tur: 'masaTik', x: b.masa[0], z: b.masa[1], alt: !!e.altKey });
    else elOlay({ tur: 'bosTik' });
  }

  // Masada taşıdığım (tuttuğum) kartı desteye ekler.
  const tutulaniEkle = (desteId) => tutulanIslem({ tur: 'desteyeEkle', desteId });
  // Tuttuğum parçayı masadan kaldıran sunucu işlemi (desteye ekle, ele al): tutuş yerelde hemen bırakılır, işlem
  // `o` + id ile gider. Tutma cevabı gelmediyse beklenir; reddedildiyse bir şey gönderilmez. Hatada parça yerine döner.
  function tutulanIslem(o) {
    const t = tutus;
    if (!t) return;
    if (t.grup) { bildir('Birlikte taşıdığın parçaları önce bırak.'); return; }
    secim = yeniSecim();
    tutus = null;
    cizim.kaldir(t.id, false);
    Promise.resolve(t.sozu).then(async (tuttu) => {
      if (!tuttu) { yerel(t.id, null); return; }
      if (kapali) return;
      const r = await ag.islem({ ...o, id: t.id });
      yerel(t.id, null);
      if (r && r.error) {
        bildir(r.error);
        ag.geriAl(t.id); // kilit sende kaldı: parça yerine döner
      }
    });
  }

  function uzunBasmayiIptal() {
    if (uzunBasma) clearTimeout(uzunBasma.sayac);
    uzunBasma = null;
  }

  // Tutulan parçayı bırakmadan yerine döndür: yerel konum silinir, sunucu tutulduğu yere koyar.
  // Tutma cevabı henüz gelmediyse gelince bırakılır (kapanırken sunucu zaten kilidi düşürür).
  function geriAl(id) {
    const t = tutus;
    if (!t || t.id !== id) return;
    tutus = null;
    const idler = tutusIdleri(t);
    for (const i of idler) { yerel(i, null); cizim.kaldir(i, false); }
    const gonder = () => (t.grup ? ag.geriAlGrup(idler) : ag.geriAl(id));
    if (t.tuttu) gonder();
    else t.sozu.then((tuttu) => { if (tuttu && !kapali) gonder(); });
  }

  function eylemUygula(eylem) {
    if (!eylem) return;
    if (eylem.tur === 'tut') {
      const p = bul(eylem.id);
      const t = { id: eylem.id, ozgun: p ? { x: p.x, z: p.z } : null, son: null, tuttu: false, sozu: null, grup: null };
      // Seçili parçalardan birine basıldı: seçimdeki (hâlâ masada olan) parçalar önderle aynı düzende birlikte gider.
      if (p && coklu.has(eylem.id)) {
        const uyeler = [...coklu].map(bul).filter((q) => q && !q.sahip);
        if (uyeler.length > 1) t.grup = uyeler.map((q) => ({ id: q.id, dx: q.x - p.x, dz: q.z - p.z }));
      }
      tutus = t;
      t.sozu = (t.grup ? ag.tutGrup(tutusIdleri(t)) : ag.tut(t.id)).then((r) => {
        if (kapali) return false;
        if (r && !r.error) {
          t.tuttu = true;
          if (tutus === t) for (const i of tutusIdleri(t)) cizim.kaldir(i, true);
          return true;
        }
        // Geç gelen hata yalnız bu tutuşa aittir; çoktan bırakılmış/değişmiş tutuşa dokunmaz.
        if (tutus === t) {
          secim = yeniSecim();
          tutus = null;
        }
        // Tutuş bu arada bırakılmış olsa da yerel konum bu parçada kalmamalı.
        for (const i of tutusIdleri(t)) { yerel(i, null); cizim.kaldir(i, false); }
        bildir((r && r.error) || 'Bağlantı yok, tekrar dene.');
        return false;
      });
    } else if (eylem.tur === 'tasi') {
      const t = tutus && tutus.id === eylem.id ? tutus : null;
      if (t) t.son = [eylem.x, eylem.z];
      if (t && t.grup) {
        const liste = grupYerleri(t, eylem.x, eylem.z);
        for (const o of liste) yerel(o.id, o.x, o.z);
        ag.tasiGrup(liste);
        return;
      }
      yerel(eylem.id, eylem.x, eylem.z);
      ag.tasi(eylem.id, eylem.x, eylem.z);
    } else if (eylem.tur === 'birak') {
      const { id, x, z } = eylem;
      const t = tutus;
      tutus = null;
      if (t && t.grup) {
        const liste = grupYerleri(t, x, z);
        for (const o of liste) cizim.kaldir(o.id, false);
        Promise.resolve(t.sozu).then(async (tuttu) => {
          if (!tuttu) { for (const o of liste) yerel(o.id, null); return; }
          if (kapali) return;
          for (const o of liste) yerel(o.id, o.x, o.z);
          const r = await ag.birakGrup(liste);
          for (const o of liste) yerel(o.id, null);
          if (r && r.error) bildir(r.error);
        });
        return;
      }
      cizim.kaldir(id, false);
      Promise.resolve(t && t.sozu).then(async (tuttu) => {
        if (t && !tuttu) { yerel(id, null); return; } // tutma reddedildi: yerel bırakma konumu silinir, parça sunucudaki yerine döner
        if (kapali) return;
        yerel(id, x, z);
        const r = await ag.birak(id, x, z);
        yerel(id, null); // sunucu görünümü (ya da geri alınmış hâli) geçerli
        if (r && r.error) bildir(r.error);
      });
    } else if (eylem.tur === 'geriAl') {
      geriAl(eylem.id);
    }
  }

  function olay(o) {
    const r = secimOlay(secim, o);
    secim = r.secim;
    eylemUygula(r.eylem);
  }

  function iptal() {
    uzunBasmayiIptal();
    hareket = null;
    olay({ tur: 'iptal' });
  }

  function ikiliBaslat() {
    const [a, b] = [...dokunuslar.values()];
    ikili = { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, uzak: Math.hypot(a.x - b.x, a.y - b.y) || 1, aci: Math.atan2(b.y - a.y, b.x - a.x) };
  }

  // ---- Tekerlek (touchpad iki parmak / kıstırma / fare) ----
  dinle(canvas, 'wheel', (e) => {
    e.preventDefault();
    const t = tekerlek(e);
    sayac(null); // kamera kayınca imlecin altındaki parça değişir; bir sonraki kıpırdamada yeniden bulunur
    if (t.tur === 'yakinlastir') kamera((k) => yaklas(k, t.oran));
    else if (t.tur === 'dondur') kamera((k) => dondur(k, t.d * DONDUR_HIZ));
    else kamera((k) => kaydir(k, t.dx, t.dy));
  }, { passive: false });

  // ---- Safari kıstırma (gesture olayları) ----
  let gestureOlcek = 1;
  dinle(canvas, 'gesturestart', (e) => { e.preventDefault(); gestureOlcek = e.scale || 1; });
  dinle(canvas, 'gesturechange', (e) => {
    e.preventDefault();
    if (dokunuslar.size >= 2) return; // dokunmatikte kıstırmayı işaretçi olayları yönetir
    const s = e.scale || 1;
    kamera((k) => yaklas(k, s / gestureOlcek));
    gestureOlcek = s;
  });
  dinle(canvas, 'gestureend', (e) => e.preventDefault());

  // ---- İşaretçi ----
  dinle(canvas, 'pointerdown', (e) => {
    sagKaydi = false;
    sayac(null);
    if (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2)) {
      // Orta tuş: döndür + eğ. Sağ tuş: 4 px'ten çok kıpırdarsa kaydır, kıpırdamazsa menü (pointerup'ta).
      if (fare) return;
      e.preventDefault();
      canvas.focus({ preventScroll: true });
      try { canvas.setPointerCapture(e.pointerId); } catch (x) { /* yok say */ }
      fare = { id: e.pointerId, dugme: e.button, x: e.clientX, y: e.clientY, bx: e.clientX, by: e.clientY, kaydi: false, menu: null };
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.pointerType === 'mouse' && e.ctrlKey && MAC) return; // Mac: ctrl + tık = bağlam menüsü
    if (cokluTus(e)) {
      // Cmd/Ctrl + tık: parçayı seçime ekler ya da çıkarır; tutmaz, taşımaz. Taşırken ya da elde kart seçiliyken olmaz.
      canvas.focus({ preventScroll: true });
      if (secim.durum !== 'bos' || seciliEl() || dokunuslar.size) return;
      const b = bilgi(e);
      if (!b.id) return;
      const yeni = new Set([...coklu].filter((id) => bul(id)));
      if (yeni.has(b.id)) yeni.delete(b.id); else yeni.add(b.id);
      cokluYaz(yeni);
      return;
    }
    canvas.focus({ preventScroll: true });
    try { canvas.setPointerCapture(e.pointerId); } catch (x) { /* yok say */ }
    dokunuslar.set(e.pointerId, { x: e.clientX, y: e.clientY, tur: e.pointerType });
    if (dokunuslar.size === 2 && e.pointerType !== 'mouse') {
      iptal();
      ikiliBaslat();
      return;
    }
    if (dokunuslar.size > 1) return;
    const b = bilgi(e);
    if (secim.durum === 'tasiyor') {
      // Taşıdığım KART desteye tıklanınca en üste eklenir; deste/pul/zar/resim taşırken normal bırakma (birleşme) olur.
      // Birlikte taşınan grup yalnız bırakılır.
      if (b.id && b.id !== secim.id && !(tutus && tutus.grup) && turu(secim.id) === 'kart' && desteyeUyar(bul(secim.id), b.id)) { tutulaniEkle(b.id); return; }
      if (b.masa) olay({ tur: 'bas', x: b.masa[0], z: b.masa[1] }); // bırakmayı bekler
      return;
    }
    if (seciliEl()) {
      // Elde seçili kart: karar bırakınca verilir; kıpırdarsa kamera kayar (tık sayılmaz).
      hareket = { id: e.pointerId, x: e.clientX, y: e.clientY, kaydi: false, elTik: true };
      ipucu(null);
      return;
    }
    if (b.id && b.masa) {
      if (!coklu.has(b.id)) cokluBitir(); // seçim dışındaki parçaya basmak seçimi bırakır
      ipucu(null);
      olay({ tur: 'bas', id: b.id, x: b.masa[0], z: b.masa[1] });
      if (e.pointerType !== 'mouse') {
        uzunBasma = { id: b.id, x: e.clientX, y: e.clientY, sayac: setTimeout(() => {
          const u = uzunBasma;
          uzunBasma = null;
          if (!u) return;
          iptal();
          hud.menu(u.id, u.x, u.y);
        }, UZUN_BASMA_MS) };
      }
    } else {
      hareket = { id: e.pointerId, x: e.clientX, y: e.clientY, kaydi: false };
      // Dokunmatikte boş masaya uzun basış (kıpırdamadan) işaret verir; fare için P tuşu var.
      if (e.pointerType !== 'mouse' && masaUstu(b.masa)) {
        const nokta = [b.masa[0], b.masa[1]];
        uzunBasma = { id: null, x: e.clientX, y: e.clientY, sayac: setTimeout(() => {
          if (!uzunBasma) return;
          uzunBasma = null;
          hareket = null;
          isaret(nokta[0], nokta[1]);
        }, ISARET_BASMA_MS) };
      }
    }
  });

  dinle(canvas, 'pointermove', (e) => {
    imlec = [e.clientX, e.clientY];
    imlecte = true;
    if (fare && e.pointerId === fare.id) {
      const dx = e.clientX - fare.x, dy = e.clientY - fare.y;
      if (fare.dugme === 2) {
        if (!fare.kaydi && Math.hypot(e.clientX - fare.bx, e.clientY - fare.by) <= SURUKLE_PX) return;
        fare.kaydi = true;
        kamera((k) => kaydir(k, -dx, -dy));
      } else {
        kamera((k) => sinirla({ ...dondur(k, dx * DONDUR_HIZ), egim: k.egim + dy * EGIM_HIZ }));
      }
      fare.x = e.clientX; fare.y = e.clientY;
      return;
    }
    const d = dokunuslar.get(e.pointerId);
    if (d) { d.x = e.clientX; d.y = e.clientY; }
    if (ikili && dokunuslar.size >= 2) {
      const [a, b] = [...dokunuslar.values()];
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      const uzak = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const aci = Math.atan2(b.y - a.y, b.x - a.x);
      let da = aci - ikili.aci;
      if (da > Math.PI) da -= 2 * Math.PI;
      if (da < -Math.PI) da += 2 * Math.PI;
      kamera((k) => dondur(yaklas(kaydir(k, -(cx - ikili.cx), -(cy - ikili.cy)), uzak / ikili.uzak), (-da * 180) / Math.PI));
      ikili = { cx, cy, uzak, aci };
      return;
    }
    if (uzunBasma && Math.hypot(e.clientX - uzunBasma.x, e.clientY - uzunBasma.y) > UZUN_BASMA_ESIK) uzunBasmayiIptal();
    if (hareket && e.pointerId === hareket.id) {
      const dx = e.clientX - hareket.x, dy = e.clientY - hareket.y;
      if (!hareket.kaydi && Math.hypot(dx, dy) < SURUKLE_PX) return;
      hareket.kaydi = true;
      hareket.x = e.clientX; hareket.y = e.clientY;
      kamera((k) => kaydir(k, -dx, -dy));
      return;
    }
    if (dokunuslar.size > 1) return;
    const b = bilgi(e);
    if (secim.durum === 'bos') {
      // Elde seçili kart varken yalnız deste vurgulanır (tık desteye ekler; başka parçaya tık kartı oraya koyar).
      const el = !!seciliEl();
      const uyar = !!b.id && desteyeUyar(seciliElKart(), b.id);
      const hedef = el ? (uyar ? b.id : null) : b.id;
      if (hedef !== ustteki) cizim.vurgula(hedef);
      ustteki = hedef;
      if (!dokunuslar.size) ipucu({ x: e.clientX, y: e.clientY, ...(!el && b.id ? { id: b.id } : {}), hedef: uyar ? 'deste' : masaUstu(b.masa) ? 'masa' : null, alt: !!e.altKey });
      // Dokunmatikte üzerine gelme yok: gösterge yalnız fare ve kalemle.
      sayac(b.id && e.pointerType !== 'touch' && !dokunuslar.size && !fare ? { id: b.id, x: e.clientX, y: e.clientY } : null);
      return;
    }
    sayac(null);
    if (b.masa) olay({ tur: 'hareket', x: b.masa[0], z: b.masa[1] });
  });

  function fareBitti(e) {
    const f = fare;
    fare = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch (x) { /* yok say */ }
    if (f.dugme !== 2) return;
    if (f.kaydi) sagKaydi = true; // (Windows: contextmenu bırakınca gelir; kaydırma sonrası menü açılmaz)
    else if (f.menu && e.type !== 'pointercancel') hud.menu(f.menu.id, f.menu.x, f.menu.y);
  }

  function kaldirildi(e) {
    if (fare && e.pointerId === fare.id) return fareBitti(e);
    const vardi = dokunuslar.delete(e.pointerId);
    try { canvas.releasePointerCapture(e.pointerId); } catch (x) { /* yok say */ }
    if (!vardi) return;
    if (ikili) {
      if (dokunuslar.size < 2) ikili = null;
      return;
    }
    uzunBasmayiIptal();
    if (hareket && hareket.id === e.pointerId) {
      const h = hareket;
      hareket = null;
      if (h.elTik && !h.kaydi && e.type !== 'pointercancel' && !dokunuslar.size) elTikla(e);
      else if (!h.elTik && !h.kaydi && e.type !== 'pointercancel') cokluBitir(); // boş yere tık seçimi bırakır
      return;
    }
    if (dokunuslar.size) return;
    if (e.type === 'pointercancel') return iptal();
    if (secim.durum === 'bos') return;
    const b = bilgi(e);
    // Masanın dışında bırakılırsa son bilinen konumda bırakılır.
    const yer = b.masa || (tutus && (tutus.son || (tutus.ozgun && [tutus.ozgun.x, tutus.ozgun.z]))) || [0, 0];
    olay({ tur: 'birak', x: yer[0], z: yer[1] });
  }
  dinle(canvas, 'pointerup', kaldirildi);
  dinle(canvas, 'pointercancel', kaldirildi);
  dinle(canvas, 'pointerleave', () => {
    imlecte = false;
    ipucu(null);
    sayac(null);
    if (secim.durum === 'bos') { ustteki = null; cizim.vurgula(null); }
  });

  // Sağ tık / iki parmak tık: bileşen menüsü.
  dinle(canvas, 'contextmenu', (e) => {
    e.preventDefault();
    if (sagKaydi) { sagKaydi = false; return; }
    if (secim.durum !== 'bos') iptal();
    const b = bilgi(e);
    // Sağ tuş basılıyken (Mac: basınca gelir) menü, kıpırdamadan bırakılınca açılır.
    if (fare && fare.dugme === 2) { fare.menu = b.id ? { id: b.id, x: e.clientX, y: e.clientY } : null; return; }
    if (b.id) hud.menu(b.id, e.clientX, e.clientY);
  });

  // ---- Klavye ----
  // Tuşlar kisayollar.mjs tablosundan çözülür; burada yalnız eylemlerin uygulanışı var.
  const KAMERA_ADLARI = ['ustten', 'koltugum', 'elim'];
  const hazirMi = (k, h) => {
    const z = sinirla(h);
    return Math.abs(z.hedef[0] - k.hedef[0]) < 0.01 && Math.abs(z.hedef[1] - k.hedef[1]) < 0.01
      && Math.abs(z.uzaklik - k.uzaklik) < 0.01 && Math.abs(z.egim - k.egim) < 0.01 && Math.abs(z.yon - k.yon) < 0.01;
  };
  // Şu anki kamera bir hazır açıdaysa sıradakine geçer; değilse "Üstten"le başlar.
  function kameraGec() {
    const k = kameraAl();
    const i = KAMERA_ADLARI.findIndex((ad) => hazirMi(k, kameraHazir(ad)));
    kameraKoy(kameraHazir(KAMERA_ADLARI[(i + 1) % KAMERA_ADLARI.length]));
  }

  // Parçanın üstündeki (ya da tuttuğum) hedefe uygulanan eylemler; true = tuş kullanıldı.
  function hedefEylemi(e, id) {
    const k = kisayolBul(e, turu(id));
    if (!k) return false;
    // Tuş basılı tutulunca yinelenen olay çekme/karıştırma/atma/ekleme işlemlerini çoğaltmaz (kamera tuşları etkilenmez).
    if (e.repeat && ['cek', 'masayaAc', 'cekBir', 'elineAl', 'karistir', 'zarAt', 'desteyeEkle', 'dondurParca'].includes(k.eylem)) return true;
    switch (k.eylem) {
      case 'cek': ag.islem({ tur: 'cek', id, hedef: 'el', adet: k.tus === '0' ? 10 : Number(k.tus) }).then(hata); break;
      case 'masayaAc':
        if (typeof hud.masayaAc !== 'function') return false;
        hud.masayaAc(id, k.tus === '0' ? 10 : Number(k.tus));
        break;
      case 'cekBir': ag.islem({ tur: 'cek', id, hedef: 'el', adet: 1 }).then(hata); break;
      case 'elineAl':
        if (tutus && tutusIdleri(tutus).includes(id)) tutulanIslem({ tur: 'elineAl' }); // taşıdığım kart ele geçince tutuş bitmeli
        else ag.islem({ tur: 'elineAl', id }).then(hata);
        break;
      case 'karistir': ag.islem({ tur: 'karistir', id }).then(hata); break;
      case 'cevir': ag.islem({ tur: 'cevir', id }).then(hata); break;
      case 'dondurParca': ag.islem({ tur: 'dondur', id, yon: k.tus === 'q' ? -1 : 1 }).then(hata); break;
      case 'yakin': if (typeof hud.yakin === 'function') hud.yakin(id); else return false; break;
      case 'menu': hud.menu(id, imlec[0], imlec[1]); break;
      case 'zarAt':
        ag.islem({ tur: 'zar', id }).then((r) => { if (hata(r) && !r.error) bildir(`Zar: ${r.deger}`); });
        break;
      case 'desteyeEkle': {
        if (secim.id && secim.id !== id && secim.durum !== 'bos' && turu(secim.id) === 'kart') {
          if (desteyeUyar(bul(secim.id), id)) tutulaniEkle(id);
          else bildir('Bu parça bu desteye girmez (biçimi farklı).');
        }
        else {
          if (!seciliEl()) return false;
          if (!desteyeUyar(seciliElKart(), id)) bildir('Bu parça bu desteye girmez (biçimi farklı).');
          else elOlay({ tur: 'desteTik', id });
        }
        break;
      }
      default: return false;
    }
    return true;
  }

  let uykuda = false; // perde indi: klavye masaya işlemez
  dinle(canvas, 'keydown', (e) => {
    if (uykuda) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // Tuttuğum parça önce, sonra imlecin altındaki: taşırken F kartı çevirir, K altındaki desteyi karıştırır.
    const altinda = altindaki();
    const adaylar = [...new Set([secim.id, altinda].filter(Boolean))];
    for (const id of adaylar) {
      if (hedefEylemi(e, id)) { e.preventDefault(); return; }
    }
    const k = kisayolBul(e, null);
    if (!k) return;
    switch (k.eylem) {
      case 'kaydir': {
        const yon = { ArrowLeft: [-ADIM, 0], ArrowRight: [ADIM, 0], ArrowUp: [0, -ADIM], ArrowDown: [0, ADIM] }[k.tus];
        kamera((c) => kaydir(c, yon[0], yon[1]));
        break;
      }
      case 'yaklas': kamera((c) => yaklas(c, k.tus === '+' || k.tus === '=' ? 1.2 : 1 / 1.2)); break;
      case 'dondur': kamera((c) => dondur(c, k.tus === 'q' ? -15 : 15)); break;
      case 'kameraGec': kameraGec(); break;
      case 'zarlar':
        if (e.repeat) break;
        ag.islem({ tur: 'zarlar' }).then((r) => {
          if (hata(r) && !r.error) bildir(zarOzeti(r));
        });
        break;
      case 'liste': if (typeof hud.kisayollar === 'function') hud.kisayollar(); break;
      case 'isaret': {
        if (e.repeat) break;
        // İmleç masanın üstündeyse oradaki nokta; değilse hiçbir şey olmaz (tuş başka işe yaramaz).
        const r = imlecte ? cizim.isin(imlec[0], imlec[1], tutus ? tutus.id : undefined) : null;
        if (r && masaUstu(r.masa)) isaret(r.masa[0], r.masa[1]);
        else bildir('İşaret için imleci masanın üstüne getir.');
        break;
      }
      case 'elAcikKoy':
      case 'elKapaliKoy':
        if (!seciliEl()) return; // seçili el kartı yok: Enter'e dokunulmaz
        if (!e.repeat) elOlay({ tur: 'enter', shift: k.eylem === 'elKapaliKoy' });
        break;
      case 'iptal':
        if (typeof hud.kisayollarKapat === 'function') hud.kisayollarKapat();
        if (typeof hud.yakinKapat === 'function') hud.yakinKapat();
        if (typeof hud.elOlay === 'function') hud.elOlay({ tur: 'esc' });
        else if (typeof hud.seciliTemizle === 'function') hud.seciliTemizle();
        iptal();
        cokluBitir();
        break;
      default: return;
    }
    e.preventDefault();
  });

  return {
    // Perde indi (true) / kalktı (false). Sunucu tutuşu zaten düşürdü: yereldeki de ağa bir şey göndermeden bırakılır,
    // yoksa perde kalkınca parça yalnız bende imlece yapışık kalırdı.
    uyku(acik) {
      if (uykuda === !!acik) return;
      uykuda = !!acik;
      if (!uykuda) return;
      sayac(null);
      uzunBasmayiIptal();
      hareket = null;
      secim = yeniSecim();
      ustteki = null;
      cokluBitir();
      if (!tutus) return;
      const idler = tutusIdleri(tutus);
      tutus = null;
      for (const id of idler) { yerel(id, null); cizim.kaldir(id, false); }
    },
    coz() {
      uzunBasmayiIptal();
      for (const f of kapat.splice(0)) f();
      dokunuslar.clear();
      fare = null;
      // Bırakma ağa masa:kapat'tan önce gider (masa.mjs kapat sırası); sonra toast ve ağ çağrısı kalmaz.
      if (tutus) geriAl(tutus.id);
      kapali = true;
      secim = yeniSecim();
    },
  };
}
