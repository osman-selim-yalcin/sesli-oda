// ---------- Masa: Serbest masa modeli (saf) ----------
// Masadaki bileşenleri (kart, deste, zar, pul, figür, tahta resmi) tutar; ağ, kilit ve kayıttan habersizdir.
// Sunucu otoriterdir: kapalı kartın değeri, destedeki kartların sırası ve başkasının elindeki kartlar
// view() çıktısına ASLA girmez; view() kişiye özel üretilir. Hatalar { error } ile döner, st yerinde değişir.

const { deck, shuffle, SUITS } = require('../kart/cards');
const { setKartiMi, arkaOf, bicimOf, boyOf, setParcalari, turKartlari, FIGURLER, FIGUR_RENK } = require('./setler');

// KART: masadaki bütün kartlar (destelerde, masada, ellerde). Kart yalnız ekle() ile doğar; birleşme sayıyı değiştirmez,
// bu yüzden sınır yalnız orada bakılır ve hiçbir deste bundan büyük olamaz.
const LIMIT = { BILESEN: 300, KART: 2000, RESIM: 20, CEK: 10, ARALIK: 30, ZAR_ADET: 6, ZAR_TOPLU: 20 };
const MASA = { x: 100, z: 60 }; // konum aralığı [-x, x] × [-z, z]
const YAPISMA = 6;
const YOK = { error: 'Bu parça bulunamadı.' };
const RESIM_RE = /^card-img\/[\w-]{36}$/;

const create = () => ({ seq: 1, items: [], kilit: false });

// Masanın sınırına kırpılmış, 1 ondalığa yuvarlanmış [x, z]; sayı değilse null.
function kirp(x, z) {
  if (typeof x !== 'number' || typeof z !== 'number' || !Number.isFinite(x) || !Number.isFinite(z)) return null;
  const k = (v, m) => Math.round(Math.max(-m, Math.min(m, v)) * 10) / 10 + 0; // + 0: -0 olmasın
  return [k(x, MASA.x), k(z, MASA.z)];
}

// x/z verilmezse masanın ortasından, sıraya göre küçük kaydırmayla (üst üste binmesin).
function varsayilanYer(seq) {
  const n = seq % 12;
  return [(n % 4 - 1.5) * 8, (Math.floor(n / 4) - 1) * 8];
}

function ekle(st, ad, spec, rnd = Math.random) {
  if (!spec || typeof spec !== 'object') return { error: 'Geçersiz parça.' };
  // Set kendi sınırına bakar: yeni tur önce eski kartları toplar, dolu masada da yer açılabilir.
  if (spec.tur !== 'set' && st.items.length >= LIMIT.BILESEN) return sinirDolu();
  let yer;
  if (spec.x === undefined && spec.z === undefined) yer = kirp(...varsayilanYer(st.seq));
  else yer = kirp(spec.x, spec.z);
  if (!yer) return { error: 'Geçersiz konum.' };
  const [x, z] = yer;
  if (spec.tur === 'zar') return ekleZar(st, spec, rnd);
  if (spec.tur === 'set') return ekleSet(st, spec, rnd);
  const id = 'b' + st.seq;
  let it;
  switch (spec.tur) {
    case 'deste': {
      const kartlar = deck();
      if (spec.joker) kartlar.push({ j: 1 }, { j: 2 });
      if (kartSayisi(st.items) + kartlar.length > LIMIT.KART) return kartDolu();
      it = { id, tur: 'deste', kartlar: shuffle(kartlar, rnd), x, z, aci: 0, acik: false };
      break;
    }
    case 'pul':
      if (!Number.isInteger(spec.renk) || spec.renk < 0 || spec.renk > 7) return { error: 'Geçersiz pul rengi.' };
      it = { id, tur: 'pul', renk: spec.renk, x, z };
      break;
    case 'figur':
      if (!FIGURLER.includes(spec.sekil)) return { error: 'Geçersiz figür.' };
      if (!Number.isInteger(spec.renk) || spec.renk < 0 || spec.renk >= FIGUR_RENK) return { error: 'Geçersiz figür rengi.' };
      it = { id, tur: 'figur', sekil: spec.sekil, renk: spec.renk, x, z, aci: 0 };
      break;
    case 'tahta':
      if (typeof spec.resim !== 'string' || !RESIM_RE.test(spec.resim)) return { error: 'Geçersiz resim.' };
      if (st.items.filter((b) => b.tur === 'tahta').length >= LIMIT.RESIM) return { error: `Masaya en fazla ${LIMIT.RESIM} resim eklenebilir.` };
      it = { id, tur: 'tahta', resim: spec.resim, x, z, aci: 0 };
      break;
    default:
      return { error: 'Geçersiz parça.' };
  }
  st.seq++;
  st.items.push(it);
  return { id };
}

// Zar ekler; spec.adet (1..6, varsayılan 1) kadarı tek işlemde, sınır aşılırsa hiçbiri eklenmez.
// Konum verilmişse zarlar yan yana dizilir (merkez verilen nokta); verilmemişse her biri varsayılan yerini alır.
function ekleZar(st, spec, rnd) {
  const adet = spec.adet === undefined ? 1 : spec.adet;
  if (!Number.isInteger(adet) || adet < 1 || adet > LIMIT.ZAR_ADET) return { error: `Zar sayısı 1 ile ${LIMIT.ZAR_ADET} arasında olmalı.` };
  if (st.items.length + adet > LIMIT.BILESEN) return sinirDolu();
  const varsayilan = spec.x === undefined && spec.z === undefined;
  const idler = [];
  for (let i = 0; i < adet; i++) {
    const konum = varsayilan
      ? kirp(...varsayilanYer(st.seq))
      : kirp(spec.x + (i - (adet - 1) / 2) * 4.5, spec.z);
    const id = 'b' + st.seq++;
    st.items.push({ id, tur: 'zar', deger: Math.floor(rnd() * 6) + 1, atis: 0, x: konum[0], z: konum[1] });
    idler.push(id);
  }
  return adet > 1 ? { id: idler[0], idler } : { id: idler[0] };
}

// Masadan, verilen kartları (ellerde, masada, destelerde) ve `parca(b)` doğru olan parçaları çıkarır; yeni dizi döner.
// Destenin yalnız o kartları düşer, boşalan deste silinir.
function ayikla(items, kart, parca = () => false) {
  const kalan = [];
  for (const b of items) {
    if (parca(b)) continue;
    if (b.tur === 'kart' && kart(b.kod)) continue;
    if (b.tur === 'deste' && b.kartlar.some(kart)) {
      const kartlar = b.kartlar.filter((k) => !kart(k));
      if (kartlar.length) kalan.push({ ...b, kartlar });
      continue;
    }
    kalan.push(b);
  }
  return kalan;
}

// Hazır seti kurar (setler.js): desteler karışık, yerleri setin verdiği konumlar (masaya kırpılır).
// Yeni oyun: önce masadaki eski oyunun parçaları kalkar: set kartları (ellerde, masada, destelerde) ile setle gelen
// zar ve figürler (`oyun` işaretli). Elle eklenen iskambil, pul, zar, figür ve resimler kalır.
// Yeni tur: yalnız önceki turun turluk kartları toplanıp kaldırılır. Sınır aşılırsa hiçbir şey değişmez.
// Dönüş { id, idler, kisi }.
function ekleSet(st, spec, rnd) {
  const yeniTur = spec.yeniTur === true;
  const r = setParcalari(spec.set, spec.kisi, { rnd, yeniTur, renkler: spec.renkler });
  if (r.error) return r;
  let kalan;
  if (yeniTur) {
    const eski = turKartlari(spec.set);
    kalan = ayikla(st.items, (k) => !!k && typeof k.k === 'string' && eski.has(k.k));
  } else {
    kalan = ayikla(st.items, (k) => !!k && setKartiMi(k.k), (b) => b.oyun === true);
  }
  if (kalan.length + r.parcalar.length > LIMIT.BILESEN) return sinirDolu();
  const yeniKart = r.parcalar.reduce((t, p) => t + (p.tur === 'kart' ? 1 : p.kodlar ? p.kodlar.length : 0), 0);
  if (kartSayisi(kalan) + yeniKart > LIMIT.KART) return kartDolu();
  st.items = kalan;
  const idler = [];
  for (const p of r.parcalar) {
    const [x, z] = kirp(p.x, p.z);
    const id = 'b' + st.seq++;
    if (p.tur === 'kart') st.items.push({ id, tur: 'kart', kod: p.kod, x, z, aci: p.aci || 0, acik: p.acik, sahip: null });
    else if (p.tur === 'zar') st.items.push({ id, tur: 'zar', deger: Math.floor(rnd() * 6) + 1, atis: 0, x, z, oyun: true });
    else if (p.tur === 'figur') st.items.push({ id, tur: 'figur', sekil: p.sekil, renk: p.renk, x, z, aci: p.aci || 0, oyun: true });
    else st.items.push({ id, tur: 'deste', kartlar: p.acik ? p.kodlar : shuffle(p.kodlar, rnd), x, z, aci: 0, acik: p.acik });
    idler.push(id);
  }
  return { id: idler[0], idler, kisi: r.kisi };
}

// Bir bileşenin `ad` kişisi için görünümü; gizli bilgi burada elenir.
// Set kartının arka yüzü (arka) kapalıyken de görünür: masada hangi desteden olduğu zaten bellidir.
function bilesenGorunum(b, ad) {
  if (b.tur === 'kart') {
    // Başkasının elindeki kartlar tek tek yayınlanmaz (kimlik/sıra izi bırakmasın); view() 'el' özetini ekler.
    if (b.sahip) return { id: b.id, tur: 'kart', sahip: b.sahip, kod: b.sahip === ad ? b.kod : null };
    const g = { id: b.id, tur: 'kart', x: b.x, z: b.z, aci: b.aci, acik: b.acik, kod: b.acik ? b.kod : null };
    const arka = b.acik ? null : arkaOf(b.kod);
    if (arka) g.arka = arka;
    return g;
  }
  if (b.tur === 'deste') {
    const g = { id: b.id, tur: 'deste', x: b.x, z: b.z, aci: b.aci, acik: b.acik, adet: b.kartlar.length, ust: b.acik ? b.kartlar.at(-1) || null : null };
    const arka = b.acik ? null : arkaOf(b.kartlar.at(-1));
    if (arka) g.arka = arka;
    if (b.karisma) g.karisma = b.karisma;
    return g;
  }
  const { oyun, ...g } = b; // `oyun` (setle geldi) yalnız sunucunun bilgisi
  return g;
}

function view(st, ad) {
  const bilesenler = [];
  const eller = new Map(); // başkalarının eli: sahip -> { adet, arkalar: { arka: sayı } }
  for (const b of st.items) {
    if (b.tur === 'kart' && b.sahip && b.sahip !== ad) {
      const e = eller.get(b.sahip) || { adet: 0, arkalar: {} };
      e.adet++;
      const arka = arkaOf(b.kod);
      if (arka) e.arkalar[arka] = (e.arkalar[arka] || 0) + 1;
      eller.set(b.sahip, e);
    } else bilesenler.push(bilesenGorunum(b, ad));
  }
  // Set kartlarının arka yüzleri sayıyla (sırasız): elde kaç tane hangi desteden kart olduğu fiziksel masada da görünür.
  for (const [sahip, e] of eller) {
    const g = { id: 'el:' + sahip, tur: 'el', sahip, adet: e.adet };
    if (Object.keys(e.arkalar).length) g.arkalar = Object.fromEntries(Object.entries(e.arkalar).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    bilesenler.push(g);
  }
  return { kilit: !!st.kilit, bilesenler };
}


const bul = (st, id) => st.items.find((b) => b.id === id);
// Masada duran (elde olmayan) bileşen; yoksa null.
const masada = (st, id) => {
  const b = typeof id === 'string' ? bul(st, id) : null;
  return b && !(b.tur === 'kart' && b.sahip) ? b : null;
};
const sinirDolu = () => ({ error: `Masada en fazla ${LIMIT.BILESEN} parça olabilir.` });
const kartDolu = () => ({ error: `Masada en fazla ${LIMIT.KART} kart olabilir.` });
const kartSayisi = (items) => items.reduce((t, b) => t + (b.tur === 'kart' ? 1 : b.tur === 'deste' ? b.kartlar.length : 0), 0);

function tasi(st, ad, id, x, z) {
  const b = masada(st, id);
  if (!b) return { ...YOK };
  const yer = kirp(x, z);
  if (!yer) return { error: 'Geçersiz konum.' };
  [b.x, b.z] = yer;
  return {};
}

// Bırakılan kart/deste, yakınındaki aynı biçimli en yakın destenin ya da masadaki tek kartın üstüne girer (jeton jeton
// yığınına, karo karo yığınına; jeton karo yığınının yanına bırakılınca birleşmez). Tek kartın üstüne bırakılınca
// ikisi bir deste olur. haric: başkalarının tuttuğu parçaların kimlikleri (havadaki parçayla birleşilmez).
function birak(st, ad, id, x, z, haric) {
  const b = masada(st, id);
  if (!b) return { ...YOK };
  const yer = kirp(x, z);
  if (!yer) return { error: 'Geçersiz konum.' };
  [b.x, b.z] = yer;
  if (b.tur !== 'kart' && b.tur !== 'deste') return {};
  const hedef = birlesecek(st, b, haric);
  if (!hedef) {
    if (b.tur === 'kart') karoYapistir(st, b);
    return {};
  }
  return { birlesti: katil(st, b, hedef) };
}

// b'yi (kart ya da deste) hedefin üstüne katar ve b'yi masadan kaldırır; dönüş birleşilen destenin kimliği. Hedef tek
// kartsa onun yerinde (dizideki sırası, konumu, açısı, yüzü) yeni bir deste doğar: hedef altta, b üstte.
function katil(st, b, hedef) {
  const kartlar = b.tur === 'kart' ? [b.kod] : b.kartlar;
  const i = st.items.indexOf(b);
  if (i >= 0) st.items.splice(i, 1);
  if (hedef.tur === 'deste') {
    hedef.kartlar.push(...kartlar);
    return hedef.id;
  }
  const d = { id: 'b' + st.seq++, tur: 'deste', kartlar: [hedef.kod, ...kartlar], x: hedef.x, z: hedef.z, aci: hedef.aci || 0, acik: hedef.acik };
  st.items.splice(st.items.indexOf(hedef), 1, d);
  return d.id;
}

const ustBicim = (b) => bicimOf(b.tur === 'kart' ? b.kod : b.kartlar.at(-1));

// Masadaki tek parçanın üstüne bırakılınca birleşme uzaklığı: iskambil kartında destedeki gibi YAPISMA; karo ve
// jetonda boyun yarısı (yan yana dizilen karolar, yan yana konan jetonlar yığılmasın).
const tekYapisma = (kod) => (bicimOf(kod) === 'kart' ? YAPISMA : Math.min(YAPISMA, boyOf(kod) / 2));

// Masadaki kart/destenin (b) birleşeceği parça: merkezi yakınında (deste YAPISMA, tek kart tekYapisma), aynı biçimli
// ve aynı yüzlü en yakın deste ya da masadaki tek kart; yoksa null. Yüzü farklı olan birleşmez: kapalı kart açık
// destenin üstünde görünür olurdu. haric'teki (başkasının tuttuğu) parçalar sayılmaz.
function birlesecek(st, b, haric) {
  const bicim = ustBicim(b);
  let hedef = null, en = Infinity;
  for (const d of st.items) {
    const tek = d.tur === 'kart' && !d.sahip;
    if ((d.tur !== 'deste' && !tek) || d === b || (haric && haric.has(d.id)) || ustBicim(d) !== bicim) continue;
    const m = Math.hypot(d.x - b.x, d.z - b.z);
    if (m <= (tek ? tekYapisma(d.kod) : YAPISMA) && m < en) { hedef = d; en = m; }
  }
  return hedef && hedef.acik === b.acik ? hedef : null;
}

// Masadaki tek karo (kare/altıgen kart), yakınındaki aynı biçimli karonun en yakın komşu yuvasına oturur: kare
// dört yanına (kenar = boy), sivri tepeli altıgen altı yanına (merkezler arası √3·boy/2). Yuva bırakılan noktadan
// boyun yarısından uzaksa ya da doluysa oturmaz.
function karoYapistir(st, b) {
  const bicim = bicimOf(b.kod);
  if (bicim !== 'kare' && bicim !== 'altigen') return;
  const boy = boyOf(b.kod);
  const ara = bicim === 'kare' ? boy : (Math.sqrt(3) * boy) / 2;
  const yonler = bicim === 'kare' ? [0, 90, 180, 270] : [0, 60, 120, 180, 240, 300];
  const karolar = st.items.filter((d) => d !== b && d.tur === 'kart' && !d.sahip && bicimOf(d.kod) === bicim && boyOf(d.kod) === boy);
  let en = null, enM = boy / 2;
  for (const d of karolar) {
    if (Math.hypot(d.x - b.x, d.z - b.z) > ara * 1.6) continue;
    for (const a of yonler) {
      const r = (a * Math.PI) / 180;
      const x = d.x + Math.cos(r) * ara, z = d.z + Math.sin(r) * ara;
      const m = Math.hypot(x - b.x, z - b.z);
      if (m >= enM) continue;
      if (karolar.some((o) => Math.hypot(o.x - x, o.z - z) < ara * 0.5)) continue;
      en = [x, z]; enM = m;
    }
  }
  if (!en) return;
  const yer = kirp(en[0], en[1]);
  [b.x, b.z] = yer;
}

function cevir(st, ad, id) {
  const b = masada(st, id);
  if (!b) return { ...YOK };
  if (b.tur === 'kart') b.acik = !b.acik;
  else if (b.tur === 'deste') { b.acik = !b.acik; b.kartlar.reverse(); }
  else return { error: 'Bu parça çevrilemez.' };
  return {};
}

// Döndürme adımı (derece): altıgen karo 60, figür 30 (yol altıgen ve kare kenarlarına oturur), öteki 90.
// Yuvarlak jeton ve zar/pul döndürülmez.
function dondurAdimi(b) {
  if (b.tur === 'figur') return 30;
  if (b.tur === 'tahta') return 90;
  if (b.tur !== 'kart' && b.tur !== 'deste') return 0;
  const bicim = bicimOf(b.tur === 'kart' ? b.kod : b.kartlar.at(-1));
  return bicim === 'yuvarlak' ? 0 : bicim === 'altigen' ? 60 : 90;
}

// yon: 1 saat yönü, -1 tersi. Açı [0, 360) içinde tutulur.
function dondur(st, ad, id, yon) {
  const b = masada(st, id);
  if (!b) return { ...YOK };
  const adim = dondurAdimi(b);
  if (!adim) return { error: 'Bu parça döndürülemez.' };
  const y = yon === -1 ? -1 : 1;
  b.aci = ((((b.aci || 0) + y * adim) % 360) + 360) % 360;
  return {};
}

function karistir(st, ad, id, rnd = Math.random) {
  const b = masada(st, id);
  if (!b) return { ...YOK };
  if (b.tur !== 'deste') return { error: 'Yalnız deste karıştırılır.' };
  shuffle(b.kartlar, rnd);
  b.acik = false;
  b.karisma = (b.karisma || 0) + 1; // herkeste karıştırma animasyonu için sayaç (kart sırası hakkında bilgi vermez)
  return {};
}

// Desteden `adet` (1..10) kart; deste daha azsa kalanların hepsi. hedef.acik true ise açık (kart açılarak) konur, yoksa
// destenin yüzüyle. Masaya birden çok kart yan yana konur: ilki (hedef.x, hedef.z), sonrakiler hedef.aralik kadar
// x yönünde kayarak (eksi: sola); aralık verilmeden masaya tek kart çekilir.
// Dönüş her zaman { idler } (çekilen kartların yeni kimlikleri, çekilme sırasıyla).
function cek(st, ad, desteId, hedef, adet = 1) {
  const d = masada(st, desteId);
  if (!d || d.tur !== 'deste') return { ...YOK };
  if (!Number.isInteger(adet) || adet < 1 || adet > LIMIT.CEK) return { error: `Kart sayısı 1 ile ${LIMIT.CEK} arasında olmalı.` };
  if (!d.kartlar.length) return { error: 'Deste boş.' };
  let yer = [0, 0];
  let aralik = 0;
  const ac = hedef !== 'el' && !!hedef && hedef.acik === true;
  if (hedef !== 'el') {
    if (adet > 1) {
      aralik = hedef && hedef.aralik;
      if (aralik === undefined) return { error: 'Masaya tek kart çekilir.' };
      if (typeof aralik !== 'number' || !Number.isFinite(aralik) || aralik === 0 || Math.abs(aralik) > LIMIT.ARALIK) return { error: 'Geçersiz aralık.' };
    }
    yer = kirp(hedef && hedef.x, hedef && hedef.z);
    if (!yer) return { error: 'Geçersiz konum.' };
  }
  const n = Math.min(adet, d.kartlar.length);
  const biter = n === d.kartlar.length;
  if (st.items.length + n - (biter ? 1 : 0) > LIMIT.BILESEN) return sinirDolu();
  const el = hedef === 'el';
  const idler = [];
  for (let i = 0; i < n; i++) {
    const kod = d.kartlar.pop();
    const id = 'b' + st.seq++;
    const [x, z] = el ? yer : kirp(yer[0] + i * aralik, yer[1]);
    st.items.push({ id, tur: 'kart', kod, x, z, aci: 0, acik: el ? false : ac || d.acik, sahip: el ? ad : null });
    idler.push(id);
  }
  if (!d.kartlar.length) st.items.splice(st.items.indexOf(d), 1);
  return { idler };
}

// Masadaki (tutulmayan ya da çağıranın tuttuğu) ya da çağıranın elindeki kartı destenin en üstüne ekler.
// Kart destenin yüzünü alır: açık desteye girerse değeri herkese görünür (oyuncunun açık eylemi). Biçimi farklı
// kart (jeton karo destesine, karo kart destesine) girmez.
function desteyeEkle(st, ad, kartId, desteId) {
  const k = typeof kartId === 'string' ? bul(st, kartId) : null;
  if (!k || k.tur !== 'kart' || (k.sahip && k.sahip !== ad)) return { ...YOK };
  const d = masada(st, desteId);
  if (!d || d.tur !== 'deste') return { ...YOK };
  if (bicimOf(k.kod) !== ustBicim(d)) return { error: 'Bu parça bu desteye girmez (biçimi farklı).' };
  d.kartlar.push(k.kod);
  st.items.splice(st.items.indexOf(k), 1);
  return {};
}

function dagit(st, ad, desteId, kisiler, n) {
  const d = masada(st, desteId);
  if (!d || d.tur !== 'deste') return { ...YOK };
  if (!Array.isArray(kisiler) || !kisiler.length || kisiler.length > 20 || new Set(kisiler).size !== kisiler.length
    || kisiler.some((k) => typeof k !== 'string' || !k)) return { error: 'Geçersiz oyuncu listesi.' };
  if (!Number.isInteger(n) || n < 1 || n > 13) return { error: 'Kart sayısı 1 ile 13 arasında olmalı.' };
  const toplam = kisiler.length * n;
  if (d.kartlar.length < toplam) return { error: 'Yeterli kart yok.' };
  if (st.items.length - (d.kartlar.length === toplam ? 1 : 0) + toplam > LIMIT.BILESEN) return sinirDolu();
  for (let i = 0; i < n; i++) {
    for (const k of kisiler) {
      st.items.push({ id: 'b' + st.seq++, tur: 'kart', kod: d.kartlar.pop(), x: 0, z: 0, aci: 0, acik: false, sahip: k });
    }
  }
  if (!d.kartlar.length) st.items.splice(st.items.indexOf(d), 1);
  return {};
}

function elineAl(st, ad, id) {
  const b = masada(st, id);
  if (!b || b.tur !== 'kart') return { ...YOK };
  b.sahip = ad;
  b.acik = false;
  b.aci = 0; // elden dönen kart düz gelir
  return {};
}

// Dönüş { id } (yeni kimlik) ya da desteye (ya da tek kartla yeni desteye) girdiyse { birlesti: desteId }.
function masayaKoy(st, ad, id, x, z, acik, haric) {
  const b = typeof id === 'string' ? bul(st, id) : null;
  if (!b || b.tur !== 'kart' || b.sahip !== ad) return { ...YOK };
  const yer = kirp(x, z);
  if (!yer) return { error: 'Geçersiz konum.' };
  [b.x, b.z] = yer;
  b.acik = acik === true;
  b.sahip = null;
  // Aynı biçimli, aynı yüzlü bir destenin ya da tek kartın üstüne bırakılan kart ona katılır (ödenen jeton yığınına döner).
  const hedef = birlesecek(st, b, haric);
  if (hedef) return { birlesti: katil(st, b, hedef) };
  st.items.splice(st.items.indexOf(b), 1);
  karoYapistir(st, b);
  b.id = 'b' + st.seq++; // yeni kimlik: elden çıkan kart, önceki görünür kimliğiyle eşleştirilemesin
  // Yeni konum: dizideki eski yeri de iz bırakmasın; yeni oynanan her kart gibi sona gider.
  st.items.push(b);
  return { id: b.id };
}

function zarAt(st, ad, id, rnd = Math.random) {
  const b = masada(st, id);
  if (!b || b.tur !== 'zar') return { ...YOK };
  b.deger = 1 + Math.floor(rnd() * 6);
  b.atis++;
  return { deger: b.deger };
}

// Masadaki zarların hepsini (en çok ZAR_TOPLU; `atla` kümesindekiler hariç) tek işlemde atar.
function zarlarAt(st, ad, rnd = Math.random, atla = new Set()) {
  const tum = st.items.filter((b) => b.tur === 'zar');
  const zarlar = tum.filter((b) => !atla.has(b.id)).slice(0, LIMIT.ZAR_TOPLU);
  if (!zarlar.length) return { error: tum.length ? 'Bütün zarlar başkasının elinde.' : 'Masada zar yok.' };
  const degerler = zarlar.map((b) => {
    b.deger = 1 + Math.floor(rnd() * 6);
    b.atis++;
    return { id: b.id, deger: b.deger };
  });
  return { degerler, toplam: degerler.reduce((t, z) => t + z.deger, 0), atlanan: tum.length - zarlar.length };
}

function sil(st, ad, id) {
  const b = typeof id === 'string' ? bul(st, id) : null;
  if (!b || (b.tur === 'kart' && b.sahip && b.sahip !== ad)) return { ...YOK };
  st.items.splice(st.items.indexOf(b), 1);
  return b.tur === 'tahta' ? { resim: b.resim } : {};
}

function temizle(st) {
  const resimler = st.items.filter((b) => b.tur === 'tahta').map((b) => b.resim);
  st.items = [];
  return { resimler };
}

// Ayrılanın eli masanın ortasında kapalı destelere toplanır: biçim başına bir deste (jetonlar, karolar ve kartlar
// birbirine karışmasın), yan yana.
function ayrildi(st, ad, rnd = Math.random) {
  const el = st.items.filter((b) => b.tur === 'kart' && b.sahip === ad);
  if (!el.length) return {};
  st.items = st.items.filter((b) => !el.includes(b));
  const gruplar = new Map();
  for (const k of el) {
    const g = bicimOf(k.kod);
    if (!gruplar.has(g)) gruplar.set(g, []);
    gruplar.get(g).push(k.kod);
  }
  let i = 0;
  for (const kodlar of gruplar.values()) {
    const x = (i++ - (gruplar.size - 1) / 2) * 14;
    st.items.push({ id: 'b' + st.seq++, tur: 'deste', kartlar: shuffle(kodlar, rnd), x, z: 0, aci: 0, acik: false });
  }
  return {};
}

// ---------- Kayıt ----------
const encode = (st) => JSON.parse(JSON.stringify({ seq: st.seq, kilit: !!st.kilit, items: st.items }));

const kodGecerli = (k) => !!k && typeof k === 'object' && (
  (Number.isInteger(k.r) && k.r >= 2 && k.r <= 14 && SUITS.includes(k.s)) || (k.j === 1 || k.j === 2) || setKartiMi(k.k));
const kodTemiz = (k) => (setKartiMi(k.k) ? { k: k.k } : k.j ? { j: k.j } : { r: k.r, s: k.s });
const aciTemiz = (a) => (typeof a === 'number' && Number.isFinite(a) ? a : 0);
const oyunu = (b) => (b.oyun === true ? { oyun: true } : {});

// Tek bileşeni doğrular; bozuksa null.
function bilesenTemiz(b) {
  if (!b || typeof b !== 'object' || typeof b.id !== 'string' || !/^b\d{1,9}$/.test(b.id)) return null;
  const yer = kirp(b.x, b.z);
  if (!yer) return null;
  const [x, z] = yer;
  switch (b.tur) {
    case 'kart': {
      if (!kodGecerli(b.kod)) return null;
      const sahip = b.sahip === null || b.sahip === undefined ? null : b.sahip;
      if (sahip !== null && (typeof sahip !== 'string' || !sahip)) return null;
      return { id: b.id, tur: 'kart', kod: kodTemiz(b.kod), x, z, aci: aciTemiz(b.aci), acik: b.acik === true, sahip };
    }
    case 'deste': {
      // Tanınmayan kart (ör. setten çıkarılmış) yalnız kendisi düşer, deste kalır.
      const kartlar = Array.isArray(b.kartlar) ? b.kartlar.filter(kodGecerli).slice(0, LIMIT.KART).map(kodTemiz) : [];
      if (!kartlar.length) return null;
      return { id: b.id, tur: 'deste', kartlar, x, z, aci: aciTemiz(b.aci), acik: b.acik === true,
        ...(Number.isInteger(b.karisma) && b.karisma > 0 ? { karisma: b.karisma } : {}) };
    }
    case 'zar':
      if (!Number.isInteger(b.deger) || b.deger < 1 || b.deger > 6) return null;
      return { id: b.id, tur: 'zar', deger: b.deger, atis: Number.isInteger(b.atis) && b.atis > 0 ? b.atis : 0, x, z, ...oyunu(b) };
    case 'pul':
      if (!Number.isInteger(b.renk) || b.renk < 0 || b.renk > 7) return null;
      return { id: b.id, tur: 'pul', renk: b.renk, x, z };
    case 'figur':
      if (!FIGURLER.includes(b.sekil) || !Number.isInteger(b.renk) || b.renk < 0 || b.renk >= FIGUR_RENK) return null;
      return { id: b.id, tur: 'figur', sekil: b.sekil, renk: b.renk, x, z, aci: aciTemiz(b.aci), ...oyunu(b) };
    case 'tahta':
      if (typeof b.resim !== 'string' || !RESIM_RE.test(b.resim)) return null;
      return { id: b.id, tur: 'tahta', resim: b.resim, x, z, aci: aciTemiz(b.aci) };
    default:
      return null;
  }
}

function decode(data) {
  const st = create();
  try {
    if (!data || typeof data !== 'object') return st;
    const liste = Array.isArray(data) ? data : data.items;
    if (!Array.isArray(data)) st.kilit = data.kilit === true;
    if (!Array.isArray(liste)) return st;
    const gorulen = new Set();
    let resim = 0, enBuyuk = 0;
    for (const ham of liste) {
      if (st.items.length >= LIMIT.BILESEN) break;
      const b = bilesenTemiz(ham);
      if (!b || gorulen.has(b.id)) continue;
      if (b.tur === 'tahta' && ++resim > LIMIT.RESIM) continue;
      gorulen.add(b.id);
      enBuyuk = Math.max(enBuyuk, Number(b.id.slice(1)));
      st.items.push(b);
    }
    const seq = Array.isArray(data) ? 1 : data.seq;
    st.seq = Math.max(1, Number.isInteger(seq) && seq >= 1 && seq <= 1e9 ? seq : 1, enBuyuk + 1);
  } catch {
    return create();
  }
  return st;
}

module.exports = { LIMIT, MASA, YAPISMA, create, ekle, view, kirp, tasi, birak, cevir, dondur, karistir, cek, desteyeEkle, dagit, elineAl, masayaKoy, zarAt, zarlarAt, sil, temizle, ayrildi, encode, decode };
