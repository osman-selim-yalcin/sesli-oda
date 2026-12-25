// Masa HTML üst katmanı: araç çubuğu, bileşen menüsü, dağıt penceresi, el istakası.
// Kullanıcıdan gelen hiçbir metin innerHTML'e girmez; hepsi textContent ile yazılır.
import { h, dugme, ikonDugme, kapak, oyunKarti } from './arayuz.mjs';
import { HAZIR, MASA, yaklas } from './kamera.mjs';
import { atlas, setAtlas, yuzResmi, yuzUv } from './bilesen/yuzler.mjs';
import { masadakiSet, setArkasi, setBicim, setKarti, setListesi, setSurum } from './bilesen/setler.mjs';
import { OYUNCU_RENKLERI } from './oyuncu.mjs';
import { listeGruplari, zarOzeti } from './kisayollar.mjs';
import { elOlay as elKarar, yeniElSecim } from './el-secim.mjs';

const RESIM_UZUN_KENAR = 2048;
const RESIM_KALITE = [0.85, 0.7, 0.55]; // ilki istenen; sunucu sınırı (3 MB) aşılırsa sırayla düşer
const RESIM_SINIR = 3 * 1024 * 1024;
const PUL_ADLARI = ['Kırmızı', 'Mavi', 'Yeşil', 'Sarı', 'Siyah', 'Beyaz', 'Mor', 'Turuncu'];
const PUL_RENKLERI = ['#c0392b', '#2f6fdb', '#2e9e5b', '#e0b024', '#23262d', '#eceae2', '#8e4fc4', '#e07b2a'];
// Figürler (sunucu FIGURLER ile aynı sıra) ve renkleri: 0..9 oyuncu paleti, 10..13 nötr (cizim.mjs FIGUR_RENK).
const FIGUR_ADLARI = [['piyon', 'Piyon'], ['isci', 'İşçi'], ['ev', 'Ev'], ['kale', 'Kale'], ['yol', 'Yol'], ['kup', 'Küp'], ['canavar', 'Yaratık']];
const FIGUR_RENKLERI = [...OYUNCU_RENKLERI, '#494861', '#efefe8', '#8a8f98', '#8b5a2b'];
const FIGUR_RENK_ADLARI = ['Kırmızı', 'Mavi', 'Sarı', 'Mor', 'Turuncu', 'Turkuaz', 'Pembe', 'Yeşil', 'Beyaz', 'Lacivert', 'Siyah', 'Krem', 'Gri', 'Kahve'];
const KALITELER = [['dusuk', 'Düşük'], ['orta', 'Orta'], ['yuksek', 'Yüksek'], ['duz', 'Düz']];
const SIMGE = { S: '♠', H: '♥', D: '♦', C: '♣' };
const DEGER = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const ONAY_MS = 4000;
const SURUKLE_PX = 8;        // istaka kartı: bundan az kıpırdama tık sayılır
const UZUN_BASMA_MS = 500;   // dokunmatik: istaka kartına uzun basma menüyü açar

// Kart adı (istaka etiketi): dilden bağımsız simge + değer.
export function kartAdi(kod) {
  if (!kod) return '';
  if (kod.k !== undefined) return setKarti(kod.k)?.ad || '?';
  if (kod.j) return 'Joker';
  return `${SIMGE[kod.s] || '?'}${DEGER[kod.r] || kod.r}`;
}

// El istakasının yeniden kurulup kurulmayacağını belirler: kimlik, kart kodu ve seçili kart aynıysa aynı imza çıkar.
export function elImza(liste, secili = null) {
  return JSON.stringify([secili, setSurum(), (liste || []).map((b) => [b.id, b.kod ? (b.kod.k !== undefined ? `k:${b.kod.k}` : b.kod.j ? `j${b.kod.j}` : `${b.kod.r}${b.kod.s}`) : null])]);
}

// Dosyayı uzun kenarı en çok 2048 px, JPEG olacak biçimde küçültür; ArrayBuffer döner (olmazsa null).
async function kucult(dosya) {
  const bmp = await createImageBitmap(dosya);
  const k = Math.min(1, RESIM_UZUN_KENAR / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; // saydam PNG JPEG'de siyah olmasın
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  for (const q of RESIM_KALITE) {
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
    if (blob && blob.size <= RESIM_SINIR) return blob.arrayBuffer();
  }
  return null;
}

// kap: .masa-hud öğesi. Seçenekler: ag, cizim, kamera { al(), koy(k) }, ben, toast(metin), oturanlar(),
// yonetici() -> bool, bul(id) -> sunucu görünümündeki bileşen, setVerisi() -> Promise (yüklenememiş set verisini yeniden dener).
export function kur(kap, { ag, cizim, kamera, ben: benAl, toast = () => {}, oturanlar = () => [], yonetici = () => false, bul = () => null, setVerisi = null }) {
  kap.replaceChildren();
  const dinleyiciler = [];
  const dinle = (hedef, olay, f, oz) => {
    hedef.addEventListener(olay, f, oz);
    dinleyiciler.push(() => hedef.removeEventListener(olay, f, oz));
  };
  const tuval = () => kap.parentElement?.querySelector('canvas');
  const odak = () => tuval()?.focus({ preventScroll: true });
  const ben = () => (typeof benAl === 'function' ? benAl() : benAl);
  let durumSon = { kilit: false, bilesenler: [] };
  let elSon = [];
  let elSecim = yeniElSecim(); // el istakası seçimi; kararlar el-secim.mjs'te
  let sonGirdi = 'fare';       // son girdi türü: programatik odak yalnız klavyeden sonra
  let menuAcik = null;
  let onayZaman = 0;
  let atlasUrl = null;
  let yokEdildi = false;

  // Ağ cevabındaki hatayı bildirir; true = hata yok.
  const dokunmatik = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const sonuc = (r) => {
    if (r && r.error) { toast(r.error); return false; }
    return true;
  };
  const islem = (o) => ag.islem(o).then((r) => { sonuc(r); return r; });
  const zarlariAt = () => islem({ tur: 'zarlar' }).then((r) => { if (r && !r.error) toast(zarOzeti(r)); });

  // ---- Araç çubuğu ----
  const arac = h('div', 'masa-arac', undefined, { role: 'toolbar', 'aria-label': 'Masa araçları' });
  const cekmeceAc = (ac) => {
    arac.classList.toggle('acik', ac);
    cekmece.setAttribute('aria-expanded', String(ac));
  };
  const cekmece = ikonDugme('settings', 'Araçlar', () => cekmeceAc(!arac.classList.contains('acik')), false);
  cekmece.setAttribute('aria-expanded', 'false');
  dinle(document, 'pointerdown', (e) => {
    if (arac.classList.contains('acik') && !arac.contains(e.target) && !cekmece.contains(e.target)) cekmeceAc(false);
  }, true);
  dinle(kap, 'keydown', (e) => {
    if (e.key === 'Escape' && (arac.classList.contains('acik') || !oyuncuKutu.hidden)) {
      oyuncuKutu.hidden = true;
      oyuncuAc.setAttribute('aria-expanded', 'false');
      e.stopPropagation();
      cekmeceAc(false);
      odak();
    }
  });
  const parca = h('div', 'masa-grup');
  const parcaEkle = async (spec) => {
    if (sonuc(await ag.ekle(spec))) { cekmeceAc(false); odak(); }
  };
  parca.append(
    dugme('Deste ekle', () => parcaEkle({ tur: 'deste' })),
    dugme('Jokerli deste', () => parcaEkle({ tur: 'deste', joker: true })),
  );
  // Zar düğmesi ve adet seçici: seçilen adette zar tek istekle eklenir.
  const zarAdet = h('select', 'masa-zar-adet', undefined, { 'aria-label': 'Zar adedi' });
  for (let n = 1; n <= 6; n++) zarAdet.append(Object.assign(h('option', undefined, String(n)), { value: String(n) }));
  zarAdet.value = '1';
  parca.append(
    dugme('Zar', () => parcaEkle({ tur: 'zar', adet: Number(zarAdet.value) })),
    zarAdet,
  );
  const pulDugme = dugme('Pul', () => {
    const ac = pulSecici.hidden;
    pulSecici.hidden = !ac;
    pulDugme.setAttribute('aria-expanded', String(ac));
  }, 'sm', { 'aria-expanded': 'false', 'aria-haspopup': 'true' });
  const pulSecici = h('div', 'masa-pul-secici', undefined, { role: 'group', 'aria-label': 'Pul rengi' });
  pulSecici.hidden = true;
  PUL_ADLARI.forEach((ad, i) => {
    const b = h('button', 'masa-pul', undefined, { type: 'button', 'aria-label': ad, title: ad });
    b.style.background = PUL_RENKLERI[i];
    b.onclick = () => {
      pulSecici.hidden = true;
      pulDugme.setAttribute('aria-expanded', 'false');
      parcaEkle({ tur: 'pul', renk: i });
    };
    pulSecici.append(b);
  });
  dinle(document, 'pointerdown', (e) => {
    if (pulSecici.hidden || pulSecici.contains(e.target) || pulDugme.contains(e.target)) return;
    pulSecici.hidden = true;
    pulDugme.setAttribute('aria-expanded', 'false');
  }, true);
  const dosya = h('input', undefined, undefined, { type: 'file', accept: 'image/*', hidden: '' });
  dosya.onchange = async () => {
    const f = dosya.files?.[0];
    dosya.value = '';
    if (!f) return;
    try {
      const data = await kucult(f);
      if (!data) return toast('Bu resim çok büyük.');
      await parcaEkle({ tur: 'tahta', data, type: 'image/jpeg' });
    } catch (e) {
      toast('Bu dosya açılamadı.');
    }
  };
  // Figür: renk seç, sonra biçime tıkla (varsayılan renk kendi oyuncu rengin).
  const figurDugme = dugme('Figür', () => {
    const ac = figurSecici.hidden;
    if (ac) {
      const benim = durumSon.renkler && Number.isInteger(durumSon.renkler[ben()]) ? durumSon.renkler[ben()] % 10 : 0;
      if (figurRenk < 0) figurRenkSec(benim);
    }
    figurSecici.hidden = !ac;
    figurDugme.setAttribute('aria-expanded', String(ac));
  }, 'sm', { 'aria-expanded': 'false', 'aria-haspopup': 'true' });
  const figurSecici = h('div', 'masa-pul-secici masa-figur-secici', undefined, { role: 'group', 'aria-label': 'Figür' });
  figurSecici.hidden = true;
  let figurRenk = -1;
  const renkSatir = h('div', 'masa-figur-renkler');
  const renkDugmeleri = FIGUR_RENKLERI.map((renk, i) => {
    const b = h('button', 'masa-pul', undefined, { type: 'button', 'aria-label': FIGUR_RENK_ADLARI[i], title: FIGUR_RENK_ADLARI[i], 'aria-pressed': 'false' });
    b.style.background = renk;
    b.onclick = () => figurRenkSec(i);
    renkSatir.append(b);
    return b;
  });
  function figurRenkSec(i) {
    figurRenk = i;
    renkDugmeleri.forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
  }
  const sekilSatir = h('div', 'masa-figur-sekiller');
  for (const [sekil, ad] of FIGUR_ADLARI) {
    sekilSatir.append(dugme(ad, () => {
      figurSecici.hidden = true;
      figurDugme.setAttribute('aria-expanded', 'false');
      parcaEkle({ tur: 'figur', sekil, renk: Math.max(0, figurRenk) });
    }, 'sm'));
  }
  figurSecici.append(renkSatir, sekilSatir);
  dinle(document, 'pointerdown', (e) => {
    if (figurSecici.hidden || figurSecici.contains(e.target) || figurDugme.contains(e.target)) return;
    figurSecici.hidden = true;
    figurDugme.setAttribute('aria-expanded', 'false');
  }, true);
  parca.append(pulDugme, pulSecici, figurDugme, figurSecici, dugme('Tahta resmi', () => dosya.click()), dosya);

  // Boş masada ve üst çubuktan açılan aynı oyun kitaplığı.
  const setDugme = ikonDugme('gamepad', 'Oyun seç', setleriAc, false);
  setDugme.setAttribute('aria-expanded', 'false');
  const setSecici = h('div', 'masa-set-secici', undefined, { role: 'group', 'aria-label': 'Hazır setler' });
  setSecici.hidden = true;
  const raf = h('div', 'masa-raf');
  const baslik = h('div', 'masa-raf-baslik');
  const kapat = ikonDugme('x', 'Kapat', () => setKapat(true));
  baslik.append(h('strong', '', 'Oyun seç'), kapat);
  const aciklama = h('p', '', 'Odadaki herkes aynı masada oynar. Parçaları siz hareket ettirirsiniz.');
  setSecici.append(baslik, aciklama, raf);
  let detay = null;
  let onceBos = false;
  function detayKapat() {
    detay?.remove();
    detay = null;
    setSecici.inert = false;
  }
  function setKapat(odakla = false) {
    detayKapat();
    setSecici.hidden = true;
    const c = tuval();
    if (c) c.inert = false;
    setDugme.setAttribute('aria-expanded', 'false');
    if (odakla) odak();
  }
  async function setleriAc() {
    if (!setListesi().length && setVerisi) await setVerisi();
    if (yokEdildi || durumSon.perde?.uyuyor) return;
    if (durumSon.kilit && !yonetici()) return toast('Masa kilitli');
    if (!setListesi().length) return toast('Setler yüklenemedi, tekrar dene.');
    cekmeceAc(false);
    menuKapat();
    yakinKapat();
    kurallarKapat();
    kisayollarKapat();
    const serbest = { id: 'serbest', ad: 'Serbest masa' };
    raf.replaceChildren(...setListesi().map((st) => oyunKarti(st, (e) => detayAc(st, e.currentTarget))),
      oyunKarti(serbest, () => { setKapat(); cekmeceAc(true); }));
    setSecici.hidden = false;
    const c = tuval();
    if (c) c.inert = true;
    setSecici.scrollTop = 0;
    setDugme.setAttribute('aria-expanded', 'true');
    kapat.focus({ preventScroll: true });
  }
  setSecici.onkeydown = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); setKapat(true); }
  };

  function detayAc(st, kaynak) {
    detayKapat();
    const masada = new Set([ben(), ...oturanlar()].filter(Boolean)).size;
    const perde = h('div', 'masa-detay');
    detay = perde;
    setSecici.inert = true;
    const geri = () => { detayKapat(); kaynak.focus({ preventScroll: true }); };
    const kutu = h('div', 'masa-detay-icerik', undefined, { role: 'dialog', 'aria-label': st.ad });
    const geriDugme = ikonDugme('back', 'Geri', geri);
    const manset = h('div', 'masa-manset');
    manset.append(kapak(st.id), geriDugme, h('strong', '', st.ad));
    const govde = h('div', 'masa-detay-govde');
    govde.append(h('p', '', st.aciklama));
    if (st.kurallar.length) {
      const bilgi = h('details');
      bilgi.append(h('summary', '', 'Kurallar'), kuralListesi(st));
      govde.append(bilgi);
    }
    const alt = h('div', 'masa-detay-alt');
    let kisi = null;
    if (st.kisi) {
      kisi = h('select', 'masa-set-kisi', undefined, { 'aria-label': 'Kişi sayısı' });
      for (let n = st.kisi[0]; n <= st.kisi[1]; n++) kisi.append(Object.assign(h('option', undefined, st.anlatici ? `${n} oyuncu + anlatıcı` : `${n} kişi`), { value: String(n) }));
      kisi.value = String(Math.min(st.kisi[1], Math.max(st.kisi[0], masada - (st.anlatici ? 1 : 0))));
      alt.append(kisi);
    }
    const kur = async (yeniTur) => {
      alt.inert = true;
      const r = await ag.ekle({ tur: 'set', set: st.id, kisi: kisi ? Number(kisi.value) : undefined, ...(yeniTur ? { yeniTur: true } : {}) });
      alt.inert = false;
      if (sonuc(r) && detay === perde) setKapat(true);
    };
    if (st.yeniTur && masaSeti?.id === st.id) alt.append(dugme('Yeni tur', () => kur(true), 'sm', { title: 'Önceki turun rol kartlarını toplar, yeni gizli yerle rol destesini koyar' }));
    // Yeni oyun eski oyunun parçalarını (set kartları, ellerdekiler dahil; setle gelen zar ve figürler) kaldırır:
    // masada parça varsa ikinci bir tıkla doğrula. Elle eklenen parçalar ve resimler kalır.
    let kurOnay = 0;
    const kurDugme = dugme('Oyunu kur', () => {
      if (durumSon.bilesenler.length && !kurOnay) {
        kurDugme.textContent = 'Eski oyunu kaldır ve kur';
        kurDugme.classList.add('tehlike');
        kurOnay = setTimeout(() => { kurOnay = 0; kurDugme.textContent = 'Oyunu kur'; kurDugme.classList.remove('tehlike'); }, ONAY_MS);
        return;
      }
      clearTimeout(kurOnay);
      kur(false);
    }, 'primary');
    alt.append(kurDugme);
    kutu.append(manset, govde, alt);
    perde.append(kutu);
    perde.onclick = (e) => { if (e.target === perde) geri(); };
    perde.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); geri(); } };
    kap.append(perde);
    geriDugme.focus({ preventScroll: true });
  }

  const gorunum = h('div', 'masa-grup');
  const kamDugmeleri = [['ustten', 'Üstten'], ['koltugum', 'Koltuğum'], ['elim', 'Elim']];
  for (const [ad, etiket] of kamDugmeleri) gorunum.append(dugme(etiket, () => kamera.koy(kamera.hazir ? kamera.hazir(ad) : { ...HAZIR[ad] }), 'sm masa-kam'));
  const kaliteSec = h('select', 'masa-kalite', undefined, { 'aria-label': 'Kalite' });
  let kayitli = 'orta';
  try { kayitli = localStorage.getItem('masa-kalite') || 'orta'; } catch (e) { /* yok say */ }
  for (const [d, ad] of KALITELER) kaliteSec.append(Object.assign(h('option', undefined, ad), { value: d }));
  kaliteSec.value = KALITELER.some(([d]) => d === kayitli) ? kayitli : 'orta';
  kaliteSec.onchange = () => cizim.kalite(kaliteSec.value);
  const tamEkran = ikonDugme('expand', 'Tam ekran', () => {
    const k = kap.parentElement;
    if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else (k.requestFullscreen || k.webkitRequestFullscreen)?.call(k);
  });
  // Masada bir set kuruluysa kuralları herkesin elinin altında (yalnız kuranın değil).
  let masaSeti = null;
  const kuralDugme = ikonDugme('info', 'Kurallar', () => kuralKutu ? kurallarKapat(true) : masaSeti && kurallarAc(masaSeti), false);
  kuralDugme.classList.add('masa-kurallar-ac');
  kuralDugme.setAttribute('aria-haspopup', 'dialog');
  kuralDugme.hidden = true;
  const kisayolDugme = dugme('Kısayollar', () => kisayollar(), 'sm', { 'aria-expanded': 'false', 'aria-haspopup': 'dialog' });
  gorunum.append(kisayolDugme, kaliteSec);

  const yonetim = h('div', 'masa-grup');
  const kilitDugme = dugme('Masayı kilitle', () => ag.yonet({ tur: 'kilit', acik: !durumSon.kilit }).then(sonuc));
  const temizleDugme = dugme('Masayı temizle', () => {
    if (!onayZaman) {
      temizleDugme.textContent = 'Emin misin? Evet, temizle';
      temizleDugme.classList.add('tehlike');
      onayZaman = setTimeout(onayiBirak, ONAY_MS);
      return;
    }
    onayiBirak();
    ag.yonet({ tur: 'temizle' }).then(sonuc);
  });
  function onayiBirak() {
    clearTimeout(onayZaman);
    onayZaman = 0;
    temizleDugme.textContent = 'Masayı temizle';
    temizleDugme.classList.remove('tehlike');
  }
  yonetim.append(kilitDugme, temizleDugme);
  const kilitEtiket = h('span', 'masa-grup masa-kilit-etiket', 'Masa kilitli', { role: 'status' });
  kilitEtiket.hidden = true;
  // Perde: uyanık kalacaklar dışındakilerin masası kapanır (ör. gece: anlatıcı ile vampirler uyanık).
  const perdeGrup = h('div', 'masa-grup');
  const perdeDugme = dugme('Perde', () => perdeAc(), 'sm', { 'aria-haspopup': 'dialog', title: 'Seçtiklerin dışındakilerin masasını kapat' });
  const perdeKaldirDugme = dugme('Perdeyi kaldır', () => ag.perde({ acik: false }).then(sonuc), 'sm');
  const perdeEtiket = h('span', 'masa-perde-etiket', '', { role: 'status' });
  perdeKaldirDugme.hidden = true;
  perdeEtiket.hidden = true;
  perdeGrup.append(perdeDugme, perdeKaldirDugme, perdeEtiket);
  parca.prepend(h('strong', '', 'Parça ekle'));
  gorunum.prepend(h('strong', '', 'Görünüm'));
  arac.append(parca, gorunum, perdeGrup, yonetim);
  const ust = h('div', 'masa-ust');
  const oyunAdi = h('strong', 'masa-oyun-adi');
  const yakinlas = (oran) => kamera.koy(yaklas(kamera.al(), oran));
  const olcek = h('div', 'masa-olcek');
  olcek.append(ikonDugme('minus', 'Uzaklaştır', () => yakinlas(0.8)),
    ikonDugme('locate', 'Masayı sığdır', () => kamera.koy(kamera.hazir('ustten'))),
    ikonDugme('plus', 'Yakınlaştır', () => yakinlas(1.25)));
  const yardim = h('div', 'masa-yardim' + (dokunmatik ? ' mobil' : ''));
  for (const [tus, ne] of dokunmatik
    ? [['Sürükle', 'parçayı taşı'], ['Uzun bas', 'parçanın seçenekleri']]
    : [['Sürükle', 'parçayı taşı'], ['Sağ tık', 'parçanın seçenekleri'], ['Z', 'Yakından bak']]) {
    yardim.append(h('kbd', '', tus), h('span', '', ne));
  }
  const oyuncuKutu = h('ul', 'masa-oyuncular', undefined, { 'aria-label': 'Masadakiler' });
  oyuncuKutu.hidden = true;
  const oyuncuAc = ikonDugme('users', 'Masadakiler', () => {
    oyuncuKutu.hidden = !oyuncuKutu.hidden;
    oyuncuAc.setAttribute('aria-expanded', String(!oyuncuKutu.hidden));
  });
  oyuncuAc.classList.add('masa-kisiler');
  const oyuncuAdet = h('span');
  oyuncuAc.append(oyuncuAdet);
  oyuncuAc.setAttribute('aria-expanded', 'false');
  dinle(document, 'pointerdown', (e) => {
    if (!oyuncuAc.contains(e.target) && !oyuncuKutu.contains(e.target)) {
      oyuncuKutu.hidden = true;
      oyuncuAc.setAttribute('aria-expanded', 'false');
    }
  }, true);
  ust.append(setDugme, oyunAdi, kilitEtiket, kuralDugme, oyuncuAc, cekmece, tamEkran);

  // ---- Menü ----
  function menuKapat(odakla = false) {
    if (!menuAcik) return;
    menuAcik.remove();
    menuAcik = null;
    if (odakla) odak();
  }

  // Aynı bilgi masaüstünde imlecin yanında, telefonda uzun basma menüsünde görünür.
  function parcaBilgisi(b) {
    if (b?.tur === 'figur') return { ad: FIGUR_ADLARI.find(([sekil]) => sekil === b.sekil)?.[1] };
    if (b?.tur !== 'kart' && b?.tur !== 'deste') return {};
    const kod = b.acik && (b.kod || b.ust);
    const ad = kod ? kartAdi(kod) : setArkasi(b.arka)?.yazi || 'Kapalı kart';
    return { ad: b.tur === 'deste' ? ad + ' × ' + b.adet : ad, etki: kod?.k && setKarti(kod.k)?.metin };
  }

  function menuOgeleri(id) {
    const elde = elSon.find((b) => b.id === id);
    if (elde) {
      return [
        ['Masaya koy (açık)', () => masayaKoy(id, true)],
        ['Masaya koy (kapalı)', () => masayaKoy(id, false)],
        ['Yakından bak', () => yakin(id)],
      ];
    }
    const b = durumSon.bilesenler.find((x) => x.id === id) || bul(id);
    if (!b) return [];
    const sil = ['Sil', () => islem({ tur: 'sil', id })];
    const yuz = b.tur === 'deste' ? (b.acik ? b.ust : null) : (b.acik ? b.kod : null);
    const { bicim } = setBicim(yuz || null, yuz ? undefined : b.arka);
    const dondur = bicim === 'yuvarlak' ? [] : [['Döndür', () => islem({ tur: 'dondur', id, yon: 1 })]];
    const bak = ['Yakından bak', () => yakin(id)];
    switch (b.tur) {
      case 'kart': return [['Çevir', () => islem({ tur: 'cevir', id })], ...dondur, ['Eline al', () => islem({ tur: 'elineAl', id })], bak, sil];
      case 'deste': return [
        ['Çevir', () => islem({ tur: 'cevir', id })],
        ['Karıştır', () => islem({ tur: 'karistir', id })],
        ['Bir kart çek (ele)', () => islem({ tur: 'cek', id, hedef: 'el' })],
        ['Masaya aç', () => masayaAc(id)],
        ['Dağıt…', () => dagitAc(id)],
        ...dondur,
        ...(b.acik ? [bak] : []),
        sil,
      ];
      case 'zar': return [['At', () => islem({ tur: 'zar', id })], ['Bütün zarları at', zarlariAt], sil];
      case 'figur': return [['Döndür', () => islem({ tur: 'dondur', id, yon: 1 })], sil];
      case 'tahta': return [['Döndür', () => islem({ tur: 'dondur', id, yon: 1 })], sil];
      case 'pul': return [sil];
      default: return [];
    }
  }

  // Destenin üstten `adet` kartını destenin yanına yan yana açık koyar. Sıra masanın sağ kenarını aşacaksa sola açılır;
  // iki yana da sığmıyorsa yeri geniş olan yana (taşan kartlar sunucuda kenara kırpılır).
  function masayaAc(id, adet = 1) {
    const b = durumSon.bilesenler.find((x) => x.id === id) || bul(id);
    if (!b || b.tur !== 'deste') return Promise.resolve(null);
    const yuz = b.acik ? b.ust : null;
    const { bicim, boy } = setBicim(yuz || null, yuz ? undefined : b.arka);
    // Biçimli parçanın yanına açılan kart: masada üst üste binmesin diye boyuna göre uzaklık.
    const yan = bicim === 'kart' ? 9 : boy + 2;
    const n = Math.max(1, Math.min(adet, Number.isInteger(b.adet) ? b.adet : adet));
    const x = b.x || 0;
    const sagaSigar = x + yan * n <= MASA.x, solaSigar = x - yan * n >= -MASA.x;
    const yon = sagaSigar || (!solaSigar && MASA.x - x >= x + MASA.x) ? 1 : -1;
    const hedef = { x: x + yon * yan, z: b.z || 0, acik: true };
    if (adet > 1) hedef.aralik = yon * yan;
    return islem({ tur: 'cek', id, hedef, adet });
  }

  function menu(id, x, y) {
    menuKapat();
    dagitKapat();
    const ogeler = menuOgeleri(id);
    if (!ogeler.length) return;
    const m = h('div', 'masa-menu', undefined, { role: 'menu' });
    const { ad, etki } = parcaBilgisi(elSon.find((b) => b.id === id) || bul(id));
    if (ad) {
      const bilgi = h('div', 'masa-menu-bilgi');
      bilgi.append(h('strong', '', ad));
      if (etki) bilgi.append(h('span', '', etki));
      m.append(bilgi);
    }
    for (const [etiket, f] of ogeler) {
      const b = h('button', undefined, etiket, { type: 'button', role: 'menuitem' });
      b.onclick = () => { menuKapat(true); f(); };
      m.append(b);
    }
    m.addEventListener('keydown', (e) => {
      const bs = [...m.querySelectorAll('button')];
      const i = bs.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') bs[(i + 1) % bs.length].focus();
      else if (e.key === 'ArrowUp') bs[(i - 1 + bs.length) % bs.length].focus();
      else if (e.key === 'Escape' || e.key === 'Tab') menuKapat(true);
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
    kap.append(m);
    menuAcik = m;
    const r = kap.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(x - r.left, r.width - m.offsetWidth - 4)) + 'px';
    m.style.top = Math.max(4, Math.min(y - r.top, r.height - m.offsetHeight - 4)) + 'px';
    m.querySelector('button').focus();
  }
  dinle(document, 'pointerdown', (e) => { if (menuAcik && !menuAcik.contains(e.target)) menuKapat(); }, true);
  dinle(document, 'pointerdown', () => { sonGirdi = 'fare'; }, true);
  dinle(document, 'keydown', () => { sonGirdi = 'klavye'; }, true);

  // ---- Dağıt penceresi ----
  let dagitKutu = null;
  function dagitKapat(odakla = false) {
    if (!dagitKutu) return;
    dagitKutu.remove();
    dagitKutu = null;
    if (odakla) odak();
  }
  function dagitAc(id) {
    dagitKapat();
    const adlar = [...new Set([ben(), ...oturanlar()].filter(Boolean))];
    const kutu = h('div', 'masa-dagit', undefined, { role: 'dialog', 'aria-label': 'Kart dağıt' });
    kutu.append(h('strong', undefined, 'Kart dağıt'));
    const liste = h('div', 'masa-dagit-liste');
    const onaylar = [];
    for (const ad of adlar) {
      const et = h('label');
      const c = h('input', undefined, undefined, { type: 'checkbox' });
      c.checked = true;
      et.append(c, h('span', undefined, ad));
      et.querySelector('span').translate = false;
      onaylar.push([ad, c]);
      liste.append(et);
    }
    const sayiEt = h('label', 'masa-dagit-sayi');
    const sayi = h('input', undefined, undefined, { type: 'number', min: '1', max: '13', value: '5', inputmode: 'numeric' });
    sayiEt.append(h('span', undefined, 'Kişi başı kart'), sayi);
    const alt = h('div', 'masa-dagit-alt');
    alt.append(
      dugme('Vazgeç', () => dagitKapat(true), 'sm ghost'),
      dugme('Dağıt', () => {
        const kisiler = onaylar.filter(([, c]) => c.checked).map(([ad]) => ad);
        if (!kisiler.length) return toast('En az bir kişi seç.');
        const n = Number(sayi.value);
        if (!Number.isInteger(n) || n < 1 || n > 13) return toast('Kart sayısı 1 ile 13 arasında olmalı.');
        dagitKapat(true);
        islem({ tur: 'dagit', id, kisiler, n });
      }, 'sm primary'),
    );
    kutu.append(liste, sayiEt, alt);
    kutu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { dagitKapat(true); e.stopPropagation(); } });
    kap.append(kutu);
    dagitKutu = kutu;
    kutu.querySelector('input').focus();
  }

  // ---- Perde penceresi ----
  const PERDE_YAZISI = 'Köy uyuyor'; // games/masa.js PERDE_MESAJ ile aynı
  let perdeKutu = null;
  function perdeKapat(odakla = false) {
    if (!perdeKutu) return;
    perdeKutu.remove();
    perdeKutu = null;
    if (odakla) odak();
  }
  function perdeAc() {
    cekmeceAc(false);
    perdeKapat();
    menuKapat();
    dagitKapat();
    setKapat();
    const p = durumSon.perde && !durumSon.perde.uyuyor ? durumSon.perde : null;
    const adlar = [...new Set([ben(), ...oturanlar()].filter(Boolean))];
    const kutu = h('div', 'masa-dagit masa-perde-pencere', undefined, { role: 'dialog', 'aria-label': 'Perde' });
    kutu.append(
      h('strong', undefined, p ? 'Perdeyi güncelle' : 'Perde indir'),
      h('span', 'masa-perde-ipucu', 'Uyanık kalacakların masası açık kalır. Ötekilerin ekranı kapanır: parçaları, elleri ve hareketleri göremezler.'),
    );
    const liste = h('div', 'masa-dagit-liste');
    const onaylar = [];
    for (const ad of adlar) {
      const et = h('label');
      const c = h('input', undefined, undefined, { type: 'checkbox' });
      const kendim = ad === ben();
      c.checked = kendim || (p ? p.uyanik.includes(ad) : false);
      c.disabled = kendim; // perdeyi yöneten uyanık kalır (kendini kilitleyemez)
      const yazi = h('span', undefined, ad);
      yazi.translate = false;
      et.append(c, yazi);
      if (kendim) et.append(h('span', 'masa-oyuncu-sen', 'sen'));
      onaylar.push([ad, c]);
      liste.append(et);
    }
    const mesajEt = h('label', 'masa-dagit-sayi');
    const mesaj = h('input', undefined, undefined, { type: 'text', maxlength: '60', placeholder: PERDE_YAZISI, 'aria-label': 'Uyuyanlara gösterilecek yazı' });
    // Boş bırakılırsa sunucu varsayılanı koyar; uyuyan onu kendi dilinde görür.
    mesaj.value = p && p.mesaj !== PERDE_YAZISI ? p.mesaj : '';
    mesajEt.append(h('span', undefined, 'Uyuyanlara yazı'), mesaj);
    const alt = h('div', 'masa-dagit-alt');
    alt.append(dugme('Vazgeç', () => perdeKapat(true), 'sm ghost'));
    if (p) alt.append(dugme('Perdeyi kaldır', () => { perdeKapat(true); ag.perde({ acik: false }).then(sonuc); }, 'sm'));
    alt.append(dugme(p ? 'Güncelle' : 'Perdeyi indir', () => {
      const uyanik = onaylar.filter(([, c]) => c.checked).map(([ad]) => ad);
      if (uyanik.length >= adlar.length) return toast('Herkes uyanık seçili; en az bir kişiyi uyut.');
      perdeKapat(true);
      ag.perde({ acik: true, uyanik, mesaj: mesaj.value }).then(sonuc);
    }, 'sm primary'));
    kutu.append(liste, mesajEt, alt);
    kutu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { perdeKapat(true); e.stopPropagation(); } });
    kap.append(kutu);
    perdeKutu = kutu;
    kutu.querySelector('input:not(:disabled)')?.focus();
  }

  // Uyuyanın örtüsü: masanın üstünü tamamen kapatır (sunucu zaten ona masadan bir şey göndermez).
  const ortu = h('div', 'masa-perde', undefined, { role: 'status', 'aria-live': 'polite' });
  const ortuYazi = h('strong', 'masa-perde-yazi');
  const ortuAlt = h('span', 'masa-perde-alt', 'Gözlerini kapat ve ekrana bakma.');
  const ortuKaldir = dugme('Perdeyi kaldır (oda sahibi)', () => ag.perde({ acik: false }).then(sonuc), 'sm');
  ortuKaldir.hidden = true;
  ortu.append(h('span', 'masa-perde-ay', '🌙', { 'aria-hidden': 'true' }), ortuYazi, ortuAlt, ortuKaldir);
  ortu.hidden = true;

  let perdeYazi = '';
  let ortuMesaj = null;
  function perdeCiz(p) {
    const uyuyor = !!(p && p.uyuyor);
    const uyanikPerde = !!p && !p.uyuyor;
    for (const e of [ust, olcek, arac, istaka]) e.inert = uyuyor; // örtünün altındakiler klavyeyle de kullanılamaz
    if (uyuyor) {
      // Uyuyanda açık kalan her pencere ve sürükleme kapanır.
      menuKapat();
      dagitKapat();
      perdeKapat();
      setKapat();
      cekmeceAc(false);
      kisayollarKapat();
      kurallarKapat();
      yakinKapat();
      temizle();
      if (ortu.hidden) ortu.hidden = false;
      // Çevrilmiş metinle karşılaştırılmaz: yazı yalnız değişince yazılır (ekran okuyucu yinelemesin).
      if (ortuMesaj !== p.mesaj) { ortuMesaj = p.mesaj; ortuYazi.textContent = p.mesaj; }
      ortuKaldir.hidden = !p.yonetebilir;
    } else if (!ortu.hidden) ortu.hidden = true;
    perdeKaldirDugme.hidden = !uyanikPerde;
    const uyuyanlar = uyanikPerde ? [...new Set([ben(), ...oturanlar()].filter(Boolean))].filter((a) => !p.uyanik.includes(a)) : [];
    perdeEtiket.hidden = !uyuyanlar.length;
    const yazi = uyuyanlar.length ? `Perde: ${uyuyanlar.join(', ')} uyuyor` : '';
    if (perdeYazi !== `${uyanikPerde}|${yazi}`) {
      perdeYazi = `${uyanikPerde}|${yazi}`;
      perdeDugme.textContent = uyanikPerde ? 'Perdeyi değiştir' : 'Perde';
      perdeEtiket.textContent = yazi;
    }
  }

  // ---- Set kuralları ----
  let kuralKutu = null;
  function kurallarKapat(odakla = false) {
    if (!kuralKutu) return;
    kuralKutu.remove();
    kuralKutu = null;
    if (odakla) odak();
  }
  function kuralListesi(st) {
    const liste = h('ol', 'masa-kural-liste');
    for (const k of st.kurallar) liste.append(h('li', undefined, k));
    return liste;
  }
  function kurallarAc(st) {
    kurallarKapat();
    menuKapat();
    dagitKapat();
    const kutu = h('div', 'masa-kisayol masa-kural', undefined, { role: 'dialog', 'aria-label': `${st.ad}: kurallar` });
    const baslik = h('div', 'masa-kisayol-baslik');
    const kapatDugme = ikonDugme('x', 'Kapat', () => kurallarKapat(true));
    baslik.append(kapak(st.id), h('strong', undefined, st.ad), kapatDugme);
    kutu.append(baslik, h('p', 'masa-kural-ozet', st.aciklama), kuralListesi(st));
    if (dokunmatik) kutu.append(h('p', 'masa-kural-ozet', 'Dokunmatikte: sağ tık ve tuşlar yerine parçaya uzun bas; işaret için boş yere uzun bas.'));
    kutu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { kurallarKapat(true); e.preventDefault(); e.stopPropagation(); } });
    kap.append(kutu);
    kuralKutu = kutu;
    kapatDugme.focus();
  }

  // ---- Yakından bak ----
  // Kartın (açık destenin üst kartının, eldeki kartın) yüzü büyük ve keskin çizilir; kapalıysa arka yüzü.
  let yakinKutu = null, yakinId = null;
  function yakinKapat(odakla = false) {
    if (!yakinKutu) return;
    yakinKutu.remove();
    yakinKutu = null;
    yakinId = null;
    if (odakla) odak();
  }
  function yakin(id) {
    if (yakinKutu && yakinId === id) return yakinKapat(true);
    yakinKapat();
    const elde = elSon.find((b) => b.id === id);
    const b = elde || durumSon.bilesenler.find((x) => x.id === id) || bul(id);
    if (!b || (b.tur !== 'kart' && b.tur !== 'deste')) return;
    const kod = elde ? b.kod : b.tur === 'deste' ? (b.acik ? b.ust : null) : (b.acik ? b.kod : null);
    let c = null;
    try { c = yuzResmi(kod || null, kod ? undefined : b.arka, { renkler: tema() }); } catch (e) { c = null; }
    if (!c) return;
    const kutu = h('div', 'masa-yakin', undefined, { role: 'dialog', 'aria-label': kod ? kartAdi(kod) : 'Kapalı kart' });
    c.className = 'masa-yakin-resim';
    c.setAttribute('aria-hidden', 'true');
    const kart = kod && kod.k !== undefined ? setKarti(kod.k) : null;
    const yazi = h('div', 'masa-gizli', [kartAdi(kod), kart && kart.ust, kart && kart.metin].filter(Boolean).join(' — '));
    kutu.append(c, yazi);
    if (b.tur === 'deste') kutu.append(h('div', 'masa-yakin-not', `Destede ${b.adet} kart`));
    kutu.onpointerdown = (e) => { e.preventDefault(); yakinKapat(true); };
    kap.append(kutu);
    yakinKutu = kutu;
    yakinId = id;
  }
  function tema() {
    let st = null;
    try { st = getComputedStyle(document.documentElement); } catch (e) { st = null; }
    const oku = (ad, yedek) => ((st && st.getPropertyValue(ad).trim()) || yedek);
    return { accent: oku('--accent', '#8B9CFF'), surface: oku('--surface', '#16181E'), text: oku('--text', '#E8E9ED') };
  }

  // ---- Kısayol listesi ----
  // İçerik kisayollar.mjs tablosundan; kontrol.mjs'in kullandığı tabloyla aynı kaynak.
  let kisayolKutu = null;
  function kisayollarKapat(odakla = false) {
    if (!kisayolKutu) return;
    kisayolKutu.remove();
    kisayolKutu = null;
    kisayolDugme.setAttribute('aria-expanded', 'false');
    if (odakla) odak();
  }
  function kisayollar() {
    cekmeceAc(false);
    if (kisayolKutu) return kisayollarKapat(true);
    menuKapat();
    dagitKapat();
    const kutu = h('div', 'masa-kisayol', undefined, { role: 'dialog', 'aria-label': 'Kısayollar' });
    const baslik = h('div', 'masa-kisayol-baslik');
    const kapatDugme = dugme('Kapat', () => kisayollarKapat(true), 'sm ghost');
    baslik.append(h('strong', undefined, 'Kısayollar'), kapatDugme);
    kutu.append(baslik);
    for (const { grup, satirlar } of listeGruplari()) {
      const tablo = h('table', 'masa-kisayol-tablo');
      tablo.append(h('caption', undefined, grup));
      for (const { etiket, ne } of satirlar) {
        const tr = h('tr');
        const th = h('th', undefined, undefined, { scope: 'row' });
        th.append(h('kbd', undefined, etiket));
        tr.append(th, h('td', undefined, ne));
        tablo.append(tr);
      }
      kutu.append(tablo);
    }
    kutu.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || e.key === '?') { kisayollarKapat(true); e.preventDefault(); e.stopPropagation(); }
      else if (e.key === 'Tab') { // odak panelin içinde kalır
        const bs = [...kutu.querySelectorAll('button')];
        if (bs.length === 1) { bs[0].focus(); e.preventDefault(); }
      }
    });
    kap.append(kutu);
    kisayolKutu = kutu;
    kisayolDugme.setAttribute('aria-expanded', 'true');
    kapatDugme.focus();
  }

  // ---- El istakası ----
  // Etkileşim (kararlar el-secim.mjs'te): tık = seç / seçimi kaldır; sürükle-bırak = masaya açık koy; seçiliyken masaya
  // tık = oraya koy (Alt: kapalı), desteye tık = ekle; Enter = ortaya koy; Esc = vazgeç. Düğme yerinde durur, kalkma
  // yalnız içteki yüzün transform'u (isabet alanı değişmez, komşu kartlarla titreşmez).
  const istaka = h('div', 'masa-el', undefined, { role: 'group', 'aria-label': 'Elim' });
  istaka.hidden = true;
  const elNot = h('div', 'masa-el-not', undefined, { 'aria-live': 'polite' });
  elNot.append(h('span', undefined, 'Masaya tıkla: buraya koy · Alt+tık: kapalı · Desteye tıkla: ekle · Esc: vazgeç'));
  elNot.hidden = true;
  const ipucuEt = h('div', 'masa-ipucu', undefined, { 'aria-hidden': 'true' });
  ipucuEt.hidden = true;
  // Kart sayısı göstergesi: imleç masadaki bir kartın ya da destenin üstündeyken yanında kaç kart olduğunu söyler.
  const sayacEt = h('div', 'masa-sayac', undefined, { 'aria-hidden': 'true' });
  sayacEt.hidden = true;
  let sonSayac = null; // { id, x, y }
  let sonIpucu = null; // { x, y, hedef: 'masa' | 'deste' | null, alt }
  let hayalet = null;
  let yenile = false; // sürükleme sırasında gelen güncelleme sürükleme bitince çizilir
  let basili = 0;     // istakada basılı işaretçi sayısı (düğme değiştirilmez)
  let imza = null;

  function masayaKoy(id, acik, x, z) {
    if (x === undefined) { x = Math.round((Math.random() * 2 - 1) * 12); z = 24; }
    return islem({ tur: 'masayaKoy', id, x, z, acik });
  }

  // El seçimi olayı: karar el-secim.mjs'ten, eylem ağa; seçim değiştiyse görünüm güncellenir. Dönüş: eylem ya da null.
  function elOlay(olay) {
    const onceki = elSecim.secili;
    const r = elKarar(elSecim, olay);
    elSecim = r.durum;
    const e = r.eylem;
    if (e && e.tur === 'masayaKoy') masayaKoy(e.id, e.acik, e.x, e.z);
    else if (e && e.tur === 'desteyeEkle') islem({ tur: 'desteyeEkle', id: e.id, desteId: e.desteId });
    if (elSecim.secili !== onceki) seciliGoster();
    return e;
  }

  // Seçim görünümü düğmeleri yeniden kurmadan güncellenir (üstündeki/basılı düğme yerinde kalır).
  function seciliGoster() {
    for (const d of istaka.querySelectorAll('.masa-el-kart')) {
      const s = d.dataset.id === elSecim.secili;
      d.classList.toggle('secili', s);
      d.setAttribute('aria-pressed', String(s));
    }
    elNot.hidden = !elSecim.secili;
    ipucuCiz();
  }

  // Elde seçim yokken yalnızca görünen yüz, kapalıysa arka adı ve deste adedi.
  function ipucuCiz() {
    const o = sonIpucu;
    const b = o?.id && bul(o.id);
    if (!o || (elSecim.secili ? !o.hedef : !b)) { ipucuEt.hidden = true; return; }
    const { ad: yazi, etki } = elSecim.secili
      ? { ad: o.hedef === 'deste' ? 'Desteye ekle' : o.alt ? 'Buraya kapalı koy' : 'Buraya koy' }
      : parcaBilgisi(b);
    if (!yazi) { ipucuEt.hidden = true; return; }
    const anahtar = yazi + '|' + (etki || '');
    if (ipucuEt.dataset.icerik !== anahtar) {
      ipucuEt.dataset.icerik = anahtar;
      ipucuEt.replaceChildren(h('strong', '', yazi));
      if (etki) ipucuEt.append(h('span', '', etki));
    }
    ipucuEt.hidden = false;
    const r = kap.getBoundingClientRect();
    ipucuEt.style.left = Math.min(o.x - r.left, r.width - ipucuEt.offsetWidth - 20) + 'px';
    ipucuEt.style.top = Math.min(o.y - r.top, r.height - ipucuEt.offsetHeight - 20) + 'px';
  }
  // Sayı durumdan okunur: imleç dururken biri kart çekerse ya da deste biterse gösterge de güncellenir.
  const SAYAC_AD = { kart: 'kart', kare: 'karo', altigen: 'karo', yuvarlak: 'jeton' };
  function sayacCiz() {
    const o = sonSayac;
    const b = o ? (durumSon.bilesenler || []).find((x) => x.id === o.id) : null;
    const n = !b ? 0 : b.tur === 'deste' ? b.adet : b.tur === 'kart' && !b.sahip ? 1 : 0;
    if (!Number.isInteger(n) || n < 1) { sayacEt.hidden = true; return; }
    const yuz = b.tur === 'deste' ? (b.acik ? b.ust : null) : (b.acik ? b.kod : null);
    const ad = SAYAC_AD[setBicim(yuz || null, yuz ? undefined : b.arka).bicim] || 'kart';
    sayacEt.textContent = `${n} ${ad}`;
    const r = kap.getBoundingClientRect();
    sayacEt.style.left = (o.x - r.left) + 'px';
    sayacEt.style.top = (o.y - r.top) + 'px';
    // Elde seçili kartın ipucu imlecin altında; gösterge o zaman üstte durur.
    sayacEt.classList.toggle('ustte', !ipucuEt.hidden);
    sayacEt.hidden = false;
  }
  const altDegisti = (e) => {
    if (e.key !== 'Alt' || !sonIpucu) return;
    sonIpucu = { ...sonIpucu, alt: e.type === 'keydown' };
    ipucuCiz();
  };
  dinle(document, 'keydown', altDegisti, true);
  dinle(document, 'keyup', altDegisti, true);
  // HUD'un boş yerine (araç grubunun zemini gibi; düğme/alan değil) tık seçimi kaldırır. Masanın boş yeri tuvaldir:
  // oraya tık seçili kartı koyar (kontrol.mjs).
  dinle(kap, 'pointerdown', (e) => {
    if (!elSecim.secili || !(e.target instanceof Element)) return;
    if (e.target.closest('button, input, select, label, a, .masa-menu, .masa-dagit, .masa-kisayol, .masa-el')) return;
    elOlay({ tur: 'bosTik' });
  });

  function kartDugmesi(b) {
    const bicim = setBicim(b.kod).bicim;
    const d = h('button', 'masa-el-kart' + (bicim !== 'kart' ? ' bicim-' + bicim : ''), undefined, { type: 'button', 'aria-label': kartAdi(b.kod), 'aria-pressed': 'false' });
    d.dataset.id = b.id;
    const yuz = h('span', 'masa-el-yuz', undefined, { 'aria-hidden': 'true' });
    const y = yuzUv(b.kod);
    const [u0, v0, u1, v1] = y.uv;
    if (y.atlas) { setAtlasHazirla(); yuz.classList.add('set'); }
    // Yüzde tabanlı: kart boyu CSS'ten gelir (dar ekranda küçülür).
    const fw = u1 - u0, fh = v1 - v0;
    yuz.style.backgroundSize = `${100 / fw}% ${100 / fh}%`;
    yuz.style.backgroundPosition = `${(u0 / (1 - fw)) * 100}% ${((1 - v1) / (1 - fh)) * 100}%`;
    d.append(yuz, h('span', 'masa-gizli', kartAdi(b.kod)));
    let basla = null; // { x, y, surukleniyor, menu, sayac }
    // Fareyle basınca düğme odak almaz: odak tuvalde kalır, masa kısayolları çalışmaya devam eder.
    d.onmousedown = (e) => e.preventDefault();
    d.onpointerdown = (e) => {
      if (e.button !== 0 || basla) return;
      basla = { x: e.clientX, y: e.clientY, surukleniyor: false, menu: false, sayac: 0 };
      basili++;
      try { d.setPointerCapture(e.pointerId); } catch (x) { /* yok say */ }
      if (e.pointerType !== 'mouse') {
        const bu = basla;
        bu.sayac = setTimeout(() => {
          if (basla !== bu || bu.surukleniyor) return;
          bu.menu = true;
          menu(b.id, bu.x, bu.y);
        }, UZUN_BASMA_MS);
      }
    };
    d.onpointermove = (e) => {
      if (!basla || basla.menu) return;
      if (!basla.surukleniyor && Math.hypot(e.clientX - basla.x, e.clientY - basla.y) > SURUKLE_PX) {
        basla.surukleniyor = true;
        clearTimeout(basla.sayac);
        hayalet = d.cloneNode(true);
        hayalet.classList.remove('secili');
        hayalet.classList.add('masa-hayalet');
        hayalet.removeAttribute('aria-pressed');
        // Hayalet body'ye eklenir; --atlas istakada tanımlı olduğundan kendi üzerine de yazılır.
        hayalet.style.setProperty('--atlas', istaka.style.getPropertyValue('--atlas'));
        hayalet.style.setProperty('--atlas2', istaka.style.getPropertyValue('--atlas2'));
        document.body.append(hayalet);
      }
      if (hayalet) { hayalet.style.left = e.clientX + 'px'; hayalet.style.top = e.clientY + 'px'; }
    };
    const bitir = (e) => {
      const b0 = basla;
      basla = null;
      hayalet?.remove();
      hayalet = null;
      if (b0) { basili = Math.max(0, basili - 1); clearTimeout(b0.sayac); }
      const ertelenen = () => { if (yenile) { yenile = false; elCiz(); } };
      if (!b0 || e.type === 'pointercancel' || b0.menu) return ertelenen();
      if (b0.surukleniyor) {
        // Masanın üstüne bırakıldıysa açık olarak o noktaya konur; masa dışına bırakma bir şey yapmaz.
        const t = tuval();
        const m = t && document.elementFromPoint(e.clientX, e.clientY) === t ? cizim.isin(e.clientX, e.clientY).masa : null;
        if (m) elOlay({ tur: 'surukleBirak', id: b.id, x: m[0], z: m[1] });
      } else {
        elOlay({ tur: 'kartTik', id: b.id });
      }
      ertelenen();
      odak(); // fareyle/dokunuşla etkileşimden sonra odak tuvale döner (odak halkası kalmaz, kısayollar çalışır)
    };
    d.onpointerup = bitir;
    d.onpointercancel = bitir;
    d.onkeydown = (e) => { // klavye: Boşluk = seç / kaldır; Enter = ortaya açık koy (Shift: kapalı); M = menü; Esc = vazgeç
      if (e.key === 'ContextMenu' || e.key === 'm' || e.key === 'M') { const r = d.getBoundingClientRect(); menu(b.id, r.left, r.top); }
      else if (e.key === 'z' || e.key === 'Z') yakin(b.id);
      else if (e.key === ' ') elOlay({ tur: 'kartTik', id: b.id });
      else if (e.key === 'Enter') { if (!e.repeat) elOlay({ tur: 'enter', id: b.id, shift: e.shiftKey }); }
      else if (e.key === 'Escape') { if (!elSecim.secili) return; elOlay({ tur: 'esc' }); }
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    d.oncontextmenu = (e) => { e.preventDefault(); if (!basla || !basla.menu) menu(b.id, e.clientX, e.clientY); };
    return d;
  }

  function elCiz() {
    elOlay({ tur: 'elDegisti', idler: elSon.map((b) => b.id) }); // seçili kart elden çıktıysa seçim kalkar
    for (const b of elSon) yuzUv(b.kod); // eldeki kartların set paketleri önce etkinleşsin (uv'ler son hücrelerle)
    const yeni = elImza(elSon);
    if (yeni === imza) return seciliGoster(); // kartlar aynı: düğmelere dokunulmaz (basılı/üstündeki düğme kaybolmasın)
    if (hayalet || basili) { yenile = true; return; }
    imza = yeni;
    const eski = [...istaka.querySelectorAll('.masa-el-kart')];
    const odakIdx = eski.indexOf(document.activeElement);
    const odakId = odakIdx >= 0 ? eski[odakIdx].dataset.id : null;
    istaka.hidden = !elSon.length;
    const kartlar = elSon.map(kartDugmesi);
    istaka.replaceChildren(elNot, ...kartlar);
    seciliGoster();
    if (odakIdx < 0) return;
    // Odak istakadaydı (klavye): aynı karta, o kart oynandıysa aynı sıradaki karta, el boşaldıysa tuvale döner.
    const hedef = kartlar.find((d) => d.dataset.id === odakId) || kartlar[Math.min(odakIdx, kartlar.length - 1)];
    if (hedef && sonGirdi === 'klavye') hedef.focus({ preventScroll: true });
    else odak();
  }
  // Sürükleme izi ve yarım kalmış basış temizlenir (sekme gizlenince, oda/sekme değişince).
  function temizle() {
    hayalet?.remove();
    hayalet = null;
    basili = 0;
    sonIpucu = null;
    ipucuEt.hidden = true;
    sonSayac = null;
    sayacEt.hidden = true;
    if (yenile) { yenile = false; elCiz(); }
  }
  function sifirla() {
    setKapat();
    oyuncuKutu.hidden = true;
    oyuncuAc.setAttribute('aria-expanded', 'false');
    cekmeceAc(false);
    onceBos = false;
    temizle();
    menuKapat();
    dagitKapat();
    kisayollarKapat();
    kurallarKapat();
    yakinKapat();
    perdeKapat();
    perdeCiz(null);
  }
  dinle(document, 'visibilitychange', () => { if (document.hidden) temizle(); }); // menü ve Dağıt penceresi açık kalır

  // İstaka yüzleri atlas'tan: bir kez çizilir, CSS değişkeniyle bütün kartlara verilir.
  function atlasHazirla() {
    let s = null;
    try { s = getComputedStyle(document.documentElement); } catch (e) { s = null; }
    const oku = (ad, yedek) => ((s && s.getPropertyValue(ad).trim()) || yedek);
    const c = atlas({ accent: oku('--accent', '#8B9CFF'), surface: oku('--surface', '#16181E'), text: oku('--text', '#E8E9ED') });
    c.toBlob((blob) => {
      if (!blob || yokEdildi) return;
      atlasUrl = URL.createObjectURL(blob);
      istaka.style.setProperty('--atlas', `url(${atlasUrl})`);
    }, 'image/png');
  }
  atlasHazirla();
  // Set kartları atlası: elde ilk set kartı olunca; atlas sürümü (yeni set paketi) değişince yeniden.
  let setAtlasUrl = null, setAtlasSurum = -1;
  function setAtlasHazirla() {
    const surum = setSurum();
    if (setAtlasSurum === surum) return;
    setAtlasSurum = surum;
    setAtlas().toBlob((blob) => {
      if (!blob || yokEdildi || setAtlasSurum !== surum) return;
      if (setAtlasUrl) URL.revokeObjectURL(setAtlasUrl);
      setAtlasUrl = URL.createObjectURL(blob);
      istaka.style.setProperty('--atlas2', `url(${setAtlasUrl})`);
    }, 'image/png');
  }

  let oyuncuAnahtar = '';
  kap.append(ust, arac, oyuncuKutu, olcek, yardim, istaka, ipucuEt, sayacEt, setSecici, ortu);

  const hud = {
    toast,
    menu,
    masayaAc,
    kisayollar,
    kisayollarKapat: () => { kisayollarKapat(true); kurallarKapat(true); },
    yakin,
    yakinKapat: () => yakinKapat(true),
    secili: () => elSecim.secili,
    seciliKart: () => elSon.find((b) => b.id === elSecim.secili) || null,
    seciliTemizle() { elOlay({ tur: 'esc' }); },
    elOlay,
    // kontrol.mjs: imleç tuvaldeyken { x, y, hedef, alt, id? }, çıkınca null.
    ipucu(o) {
      sonIpucu = o && typeof o === 'object' ? o : null;
      ipucuCiz();
      if (sonSayac) sayacCiz();
    },
    sayac(o) {
      sonSayac = o && typeof o === 'object' && typeof o.id === 'string' ? o : null;
      sayacCiz();
    },
    sifirla,
    el(liste) {
      elSon = Array.isArray(liste) ? liste : [];
      elCiz();
    },
    // liste: [{ ad, renk, ben }] (oyuncu.mjs oyuncuListesi).
    oyuncular(liste) {
      const l = Array.isArray(liste) ? liste : [];
      const anahtar = JSON.stringify(l);
      if (anahtar === oyuncuAnahtar) return;
      oyuncuAnahtar = anahtar;
      oyuncuKutu.replaceChildren(...l.map((o) => {
        const li = h('li', 'masa-oyuncu' + (o.ben ? ' ben' : ''));
        const nokta = h('span', 'masa-oyuncu-renk', undefined, { 'aria-hidden': 'true' });
        nokta.style.background = o.renk;
        li.append(nokta, h('span', 'masa-oyuncu-ad', o.ad));
        if (o.ben) li.append(h('span', 'masa-oyuncu-sen', 'sen'));
        if (o.kart > 0) li.append(h('span', 'masa-oyuncu-kart', String(o.kart), { title: 'Eldeki kart', 'aria-label': `Eldeki kart: ${o.kart}` }));
        return li;
      }));
      oyuncuAdet.textContent = String(l.length);
      oyuncuAc.hidden = !l.length;
      oyuncuAc.style.setProperty('--ben', l.find((o) => o.ben)?.renk || 'transparent');
    },
    durum(d, yeniSet = masadakiSet(d?.bilesenler)) {
      durumSon = d || { kilit: false, bilesenler: [] };
      kilitDugme.textContent = durumSon.kilit ? 'Masayı aç' : 'Masayı kilitle';
      kilitEtiket.hidden = !durumSon.kilit;
      yonetim.hidden = !yonetici();
      if (menuAcik && !menuAcik.isConnected) menuAcik = null;
      perdeCiz(durumSon.perde || null);
      if (sonSayac) sayacCiz();
      const uyuyor = !!(durumSon.perde && durumSon.perde.uyuyor);
      const bilesenler = durumSon.bilesenler || [];
      const bos = !!durumSon.renkler && !uyuyor && !bilesenler.length && (!durumSon.kilit || yonetici());
      if (bos && !onceBos) setleriAc();
      if (!bos && onceBos) setKapat(!uyuyor);
      onceBos = bos;
      if (yeniSet !== masaSeti || !oyunAdi.textContent) oyunAdi.textContent = yeniSet?.ad || 'Serbest masa';
      masaSeti = yeniSet;
      if (masaSeti && !masaSeti.kurallar.length) masaSeti = null;
      kuralDugme.hidden = !masaSeti;
      if (kuralKutu && !masaSeti) kurallarKapat();
      if (!setSecici.hidden && !bos && durumSon.kilit && !yonetici()) setKapat();
    },
    coz() {
      yokEdildi = true;
      clearTimeout(onayZaman);
      menuKapat();
      dagitKapat();
      perdeKapat();
      kisayollarKapat();
      kurallarKapat();
      yakinKapat();
      hayalet?.remove();
      hayalet = null;
      for (const f of dinleyiciler.splice(0)) f();
      if (atlasUrl) URL.revokeObjectURL(atlasUrl);
      atlasUrl = null;
      if (setAtlasUrl) URL.revokeObjectURL(setAtlasUrl);
      setAtlasUrl = null;
      kap.replaceChildren();
    },
  };
  yonetim.hidden = !yonetici();
  return hud;
}
