// Masa giriş noktası: Oyunlar sekmesinde Masa açılınca ac(), başka yere geçilince kapat() çağrılır.
// three.js yalnız ilk açılışta (cizim.mjs içinden) yüklenir; ikinci ac() aynı Cizim'i yeniden kullanır.
// kapat() yalnız dinlemeyi bırakır; Cizim yok edilmez (yokEt, tuvali bir daha kullanılamaz yapar).
import { sanatYukle } from './bilesen/sanat.mjs';
import { baglan } from './ag.mjs';
import { bagla } from './kontrol.mjs';
import { kur as hudKur } from './hud.mjs';
import { HAZIR, hazirKamera, sinirla } from './kamera.mjs';
import { cerceveler, elEtiketleri, kartSayilari, oyuncuListesi, oyuncuRengi } from './oyuncu.mjs';
import { layout } from './sahne/serbest.mjs';
import { kartDiliSec, masadakiSet, setBicim, setleriYukle, setResmiGeldi } from './bilesen/setler.mjs';

let kurulum = null;   // { kap, cizim, hud, ag, secenek }
let kuruluyor = null; // ilk kurulum sözü
let oturum = 0;       // ac/kapat sayacı: gecikmiş cevaplar eski oturuma uygulanmaz
let acik = false;
let kontrol = null;
let durum = { surum: 0, kilit: false, bilesenler: [] };
const yerelKonum = new Map(); // id -> [x, z] (kendi sürüklediğim parça)
const tutulan = new Map();    // id -> tutan adı
let secili = [];              // çoklu seçim (Cmd/Ctrl + tık): benim rengimde çerçevelenir
let kam = { ...HAZIR.koltugum };
let sigdir = true; // HUD güncellendikten sonra yeni masanın tamamını çerçevele
let cizimIstegi = 0;
let yenidenSayac = 0;

// Koltuk halkası: oda adları herkeste aynı sıralı listedir; ben'den sonrakiler halka sırasıyla dizilir,
// böylece her istemcide komşuluk aynı kalır (layout ben'i alt kenara koyar, ötekileri bu sırayla dizer).
export function halka(adlar, ben) {
  const liste = [...new Set((adlar || []).filter(Boolean))];
  const i = liste.indexOf(ben);
  if (i < 0) return liste;
  return [...liste.slice(i + 1), ...liste.slice(0, i)];
}

const dar = () => typeof matchMedia === 'function' && matchMedia('(max-width: 600px), (max-height: 500px)').matches;

// Dar ekranda eğim ve yön üstten görünüme kilitli (yalnız kaydır/yaklaştır).
function kameraKoy(k) {
  let s = sinirla(k);
  if (dar()) s = sinirla({ ...s, egim: HAZIR.ustten.egim, yon: HAZIR.ustten.yon });
  kam = s;
  kurulum?.cizim.kamera(kam);
}
const kameraAl = () => kam;
// Hazır açı, o anki masaya ve tuval oranına göre ("Üstten" parçaları çerçeveler).
function hazirAl(ad) {
  const c = kurulum?.canvas;
  const oran = c && c.clientHeight > 0 ? c.clientWidth / c.clientHeight : undefined;
  const d = gorunum();
  const ben = kurulum ? kurulum.secenek.ad() : null;
  const s = ad === 'ustten' && ben ? layout(d, { ben, oturanlar: halka(kurulum.secenek.oturanlar(), ben) }) : null;
  const eller = s ? s.masa.filter((b) => b.id.startsWith('el:')).map((b) => [b.konum[0], b.konum[2]]) : [];
  // Karo/jeton biçimli kart ve desteler kendi boylarıyla (altıgen/kare karo 12 birim) çerçevelenir.
  const parcalar = d.bilesenler.map((b) => {
    if (b.tur !== 'kart' && b.tur !== 'deste') return b;
    const yuz = b.tur === 'deste' ? (b.acik ? b.ust : null) : (b.acik ? b.kod : null);
    const { bicim, boy } = setBicim(yuz || null, yuz ? undefined : b.arka);
    return bicim === 'kart' ? b : { ...b, yarim: boy * 0.55 };
  });
  return hazirKamera(ad, { parcalar, eller, oran, kenar: hudKenar(c) });
}

// Tuvalin üstte araç çubuğu / lejant, altta elim şeridiyle örtülen payı (yükseklik oranı).
function hudKenar(c) {
  const kap = kurulum?.kap;
  if (!c || !kap || !(c.clientHeight > 0)) return {};
  const r = c.getBoundingClientRect();
  const gorunur = (e) => e && !e.hidden && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
  let ust = 0, alt = 0;
  const cubuk = kap.querySelector('.masa-ust');
  if (gorunur(cubuk)) ust = cubuk.getBoundingClientRect().bottom - r.top;
  const el = kap.querySelector('.masa-el:not([hidden])') || kap.querySelector('.masa-olcek');
  if (gorunur(el) && el.children.length) {
    const b = el.getBoundingClientRect();
    if (b.bottom > r.top + r.height / 2) alt = Math.max(alt, r.bottom - b.top);
  }
  return { ust: ust / r.height, alt: alt / r.height };
}

function gorunum() {
  const yerel = yerelKonum.size ? durum.bilesenler.map((b) => (yerelKonum.has(b.id) ? { ...b, x: yerelKonum.get(b.id)[0], z: yerelKonum.get(b.id)[1] } : b)) : durum.bilesenler;
  return { ...durum, bilesenler: yerel };
}

function ciz() {
  cizimIstegi = 0;
  if (!acik || !kurulum) return;
  const { cizim, hud, secenek } = kurulum;
  const d = gorunum();
  const ben = secenek.ad();
  const s = layout(d, { ben, oturanlar: halka(secenek.oturanlar(), ben) });
  const set = masadakiSet(d.bilesenler);
  cizim.guncelle({ masa: s.masa, set: set?.id });
  for (const [id, by] of tutulan) cizim.kaldir(id, !!by);
  const renkler = d.renkler || {};
  cizim.cerceveler(cerceveler({ masa: s.masa, tutulan, yerel: [...yerelKonum.keys(), ...secili], ben, renkler }));
  hud.el(s.el);
  hud.durum(d, set);
  if (sigdir) {
    kameraKoy(hazirAl('ustten'));
    sigdir = false;
  }
  cizim.etiketler(elEtiketleri(s.eller, renkler));
  hud.oyuncular(oyuncuListesi(renkler, secenek.oturanlar(), ben, kartSayilari(s.eller, ben, s.el.length)));
}
// Sık gelen taşıma olayları tek kareye toplanır.
function planla() {
  if (cizimIstegi || !acik) return;
  cizimIstegi = requestAnimationFrame(ciz);
}

function durumGeldi(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.bilesenler)) return;
  if (!durum.bilesenler.length && d.bilesenler.length) sigdir = true;
  durum = d; // surum sunucu yeniden başlayınca sıfırlanabilir: yalnızca en son gelen geçerli
  // Perde indi (uyuyorum): masadan bir şey kalmaz; tutulanlar ve yerel sürüklemeler unutulur.
  if (d.perde && d.perde.uyuyor) {
    tutulanlarYaz({});
    yerelKonum.clear();
  }
  kontrol?.uyku(!!(d.perde && d.perde.uyuyor));
  planla();
}
// Tutulanların tam listesi (masa açılınca, yeniden bağlanınca, perde kalkınca): arada bırakılmış parça masaya iner.
function tutulanlarYaz(yeni) {
  const y = new Map(Object.entries(yeni && typeof yeni === 'object' ? yeni : {}).filter(([, ad]) => typeof ad === 'string'));
  for (const id of tutulan.keys()) if (!y.has(id)) kurulum?.cizim.kaldir(id, false);
  tutulan.clear();
  for (const [id, ad] of y) tutulan.set(id, ad);
}
function tutulanlarGeldi(m) {
  if (!m || !m.tutulan) return;
  tutulanlarYaz(m.tutulan);
  planla();
}
// İşaret (ping): başkasınınki sunucudan gelir (rengi masadaki rengi), benimki yerelde hemen çizilir.
const ISARET_ARALIK = 450; // ms; sunucu sınırının biraz üstü, gereksiz hata bildirimi çıkmasın
let sonIsaret = 0;
function isaretGeldi(m) {
  if (!m || !acik || !kurulum || !Number.isFinite(m.x) || !Number.isFinite(m.z)) return;
  if (durum.perde && durum.perde.uyuyor) return;
  kurulum.cizim.isaret(m.x, m.z, oyuncuRengi(durum.renkler, m.by), typeof m.by === 'string' ? m.by : null);
}
function isaretYap(x, z) {
  if (!acik || !kurulum) return;
  if (durum.perde && durum.perde.uyuyor) return;
  const simdi = Date.now();
  if (simdi - sonIsaret < ISARET_ARALIK) return;
  sonIsaret = simdi;
  const ben = kurulum.secenek.ad();
  kurulum.cizim.isaret(x, z, oyuncuRengi(durum.renkler, ben), null);
  kurulum.ag.isaret(x, z).then((r) => { if (r && r.error && acik) kurulum.secenek.toast(r.error); });
}
function tutuldu(m) {
  if (!m || typeof m.id !== 'string') return;
  if (m.by) tutulan.set(m.id, m.by); else { tutulan.delete(m.id); kurulum?.cizim.kaldir(m.id, false); }
  planla();
}
// Biri parçalarla oynadı (çekti, karıştırdı, attı, bıraktı...): kısa süre onun renginde çerçeve.
function dokundu(m) {
  if (!m || !Array.isArray(m.idler) || !acik || !kurulum) return;
  const renk = oyuncuRengi(durum.renkler, m.by);
  // Yeni bir set kurulurken her parçanın aynı anda parlaması yüzleri örtüyor.
  if (renk && !(sigdir && m.idler.length > 1)) kurulum.cizim.dokun(m.idler, renk);
}
// Başkasının taşıdığı parça { id, x, z } ya da birlikte taşıdığı grup { idler: [{ id, x, z }] }.
function tasindi(m) {
  if (!m) return;
  const liste = Array.isArray(m.idler) ? m.idler : [m];
  let bilesenler = null;
  for (const o of liste) {
    if (!o || typeof o.id !== 'string' || yerelKonum.has(o.id) || !Number.isFinite(o.x) || !Number.isFinite(o.z)) continue;
    const i = durum.bilesenler.findIndex((b) => b.id === o.id);
    if (i < 0) continue;
    bilesenler ||= durum.bilesenler.slice();
    bilesenler[i] = { ...bilesenler[i], x: o.x, z: o.z };
  }
  if (!bilesenler) return;
  durum = { ...durum, bilesenler };
  planla();
}

// Oturum açma: sunucuya masa:ac; cevaptaki görünüm ve tutulanlar uygulanır.
async function sunucuAc(bu) {
  const r = await kurulum.ag.ac();
  if (bu !== oturum || !acik) return false;
  if (!r || r.error) {
    kurulum.secenek.toast((r && r.error) || 'Bağlantı yok, tekrar dene.');
    return false;
  }
  tutulanlarYaz(r.tutulan);
  durumGeldi(r.durum);
  return true;
}

// Odaya biri girince/çıkınca (app.js): oturma düzeni, el yerleri ve masadakiler listesi yeniden çizilir (masa durumu
// değişmese de: rengi önceden atanmış biri masayı açınca sunucu yayın yapmaz).
export function oturanlarDegisti() {
  planla();
}

// Uygulamanın odaya yeniden girişi tamamlanınca (app.js) çağrılır: Masa açıksa masa yeniden eşitlenir.
export function yenidenEsitle() {
  if (acik && kurulum) yenidenBaglandi();
}

// Bağlantı koptuktan sonra yeniden girişi (odaya) beklemek için birkaç kez dener.
function yenidenBaglandi() {
  const bu = oturum;
  const dene = async () => {
    if (bu !== oturum || !acik) return;
    const r = await kurulum.ag.ac();
    if (bu !== oturum || !acik) return;
    if (r && !r.error) {
      tutulanlarYaz(r.tutulan);
      durumGeldi(r.durum);
    } else if (++yenidenSayac < 8) setTimeout(dene, 1000);
  };
  yenidenSayac = 0;
  setTimeout(dene, 500);
}

// Hazır set verisi (kart yüzleri, set listesi) bir kez yüklenir; yüklenemezse setsiz devam edilir ve sonraki
// istekte ("Setler" açılınca) yeniden denenir.
let setIstegi = null;
// Kart yazıları sitenin diliyle çizilir; dil değişince atlas ve istaka yeni sürümle yeniden çizilir.
function dilEsitle() {
  kartDiliSec(window.I18N?.lang);
  planla();
}

function setVerisi() {
  if (!setIstegi) {
    setIstegi = fetch('/masa/setler.json?v=masa19')
      .then((r) => (r.ok ? r.json() : null))
      .then((v) => { if (v) setleriYukle(v); else setIstegi = null; })
      .catch(() => { setIstegi = null; });
  }
  return setIstegi;
}

async function kurulumYap(kap, secenek) {
  const [{ kur }] = await Promise.all([
    import('./cizim.mjs'), setVerisi(), sanatYukle(() => { setResmiGeldi(); planla(); }),
  ]);
  kartDiliSec(window.I18N?.lang);
  window.addEventListener('langchange', dilEsitle);
  const canvas = kap.querySelector('canvas');
  const hudKap = kap.querySelector('.masa-hud');
  let cizim = await kur(canvas, {});
  if (cizim.yavas) {
    // Yazılım WebGL: kullanıcıya düz görünüm önerilir; kabul ederse yavaşlığı bilerek, düz kaliteyle açılır.
    await new Promise((bitti) => {
      const not = document.createElement('div');
      const p = document.createElement('p');
      p.textContent = 'Bu bilgisayarda 3D masa yavaş çalışabilir. Düz görünümle açmayı dene.';
      const dugme = document.createElement('button');
      dugme.type = 'button';
      dugme.className = 'btn';
      dugme.textContent = 'Düz görünüm';
      dugme.addEventListener('click', bitti, { once: true });
      not.append(p, dugme);
      hudKap.replaceChildren(not);
      hudKap.classList.add('hata');
    });
    hudKap.replaceChildren();
    cizim = await kur(canvas, { kalite: 'duz', yavasKabul: true });
  }
  if (cizim.error) {
    hudKap.textContent = cizim.error;
    hudKap.classList.add('hata');
    return null;
  }
  hudKap.classList.remove('hata');
  const ag = baglan(secenek.socket, { durum: durumGeldi, tutuldu, tasindi, dokundu, isaret: isaretGeldi, tutulanlar: tutulanlarGeldi });
  const hud = hudKur(hudKap, {
    ag, cizim, kamera: { al: kameraAl, koy: kameraKoy, hazir: hazirAl }, ben: () => (kurulum ? kurulum.secenek : secenek).ad(),
    toast: (m) => { if (acik) (kurulum ? kurulum.secenek : secenek).toast(m); }, oturanlar: secenek.oturanlar,
    yonetici: secenek.yonetici || (() => false),
    bul: (id) => durum.bilesenler.find((b) => b.id === id) || null,
    setVerisi: () => setVerisi().then(planla),
  });
  return { kap, canvas, cizim, hud, ag, secenek };
}

// secenek: { socket, ad: () => string, oturanlar: () => string[], toast, yonetici?: () => boolean }
export async function ac(kap, secenek) {
  const bu = ++oturum;
  acik = true;
  if (!kurulum) {
    kuruluyor ||= kurulumYap(kap, secenek).finally(() => { kuruluyor = null; });
    const k = await kuruluyor;
    if (k) kurulum = k; // kapatılmış olsa da kurulan Cizim saklanır (tuval ikinci kez kurulamaz)
    if (bu !== oturum) return; // bu arada kapatıldı ya da yeniden açıldı
    if (!k) { acik = false; return; }
  }
  kurulum.secenek = secenek;
  kameraKoy(dar() ? hazirAl('ustten') : kam);
  kontrol?.coz();
  secili = [];
  kontrol = bagla(kurulum.canvas, {
    cizim: kurulum.cizim,
    ag: kurulum.ag,
    hud: kurulum.hud,
    kameraAl,
    kameraKoy,
    kameraHazir: hazirAl,
    oturanlar: secenek.oturanlar,
    bul: (id) => durum.bilesenler.find((b) => b.id === id) || null,
    isaret: isaretYap,
    secildi(idler) {
      secili = idler;
      planla();
    },
    yerel(id, x, z) {
      if (x === null || x === undefined) yerelKonum.delete(id); else yerelKonum.set(id, [x, z]);
      planla();
    },
  });
  secenek.socket.io?.off?.('reconnect', yenidenBaglandi);
  secenek.socket.io?.on?.('reconnect', yenidenBaglandi);
  window.addEventListener('resize', boyutDegisti);
  window.addEventListener('orientationchange', boyutDegisti);
  const tamam = await sunucuAc(bu);
  if (tamam && bu === oturum && acik) {
    sigdir = true;
    ciz();
    if (durum.bilesenler.length) kurulum.canvas.focus({ preventScroll: true });
  }
}

// Dar ekranda yön değişince/yeniden boyutlanınca kamera üstten görünüme geri kilitlenir.
function boyutDegisti() {
  if (acik && (dar() || kam.egim === HAZIR.ustten.egim)) kameraKoy(hazirAl('ustten'));
}

// Sekmeden çıkınca: dinleme ve çizim durur, Cizim ve HUD yerinde kalır.
export function kapat() {
  oturum++;
  if (!acik) return; // zaten kapalı: ağ çağrısı ve kare yok
  const k = kurulum;
  acik = false;
  if (cizimIstegi) { cancelAnimationFrame(cizimIstegi); cizimIstegi = 0; }
  kontrol?.coz(); // tutulan parçanın bırakılışı masa:kapat'tan önce gider
  kontrol = null;
  yerelKonum.clear();
  tutulan.clear();
  secili = [];
  durum = { surum: 0, kilit: false, bilesenler: [] }; // eski odanın masası/eli bir daha görünmesin
  window.removeEventListener('resize', boyutDegisti);
  window.removeEventListener('orientationchange', boyutDegisti);
  if (k) {
    k.hud.sifirla();
    k.cizim.guncelle({ masa: [] });
    k.hud.el([]);
    k.hud.durum(durum);
    k.secenek.socket.io?.off?.('reconnect', yenidenBaglandi);
    k.ag.kapat();
  }
}

// Geliştirici konsolu için: await (await import('/masa/masa.mjs')).olcum()
export function olcum() {
  return kurulum ? kurulum.cizim.olcum() : null;
}

// Geliştirici konsolu ve tarayıcı denemeleri için: masa noktasının ekran konumu [clientX, clientY] ve sunucu görünümü.
export function ekranda(x, z, y) {
  return kurulum ? kurulum.cizim.ekranda(x, z, y) : null;
}
export const sunucuDurumu = () => durum;
