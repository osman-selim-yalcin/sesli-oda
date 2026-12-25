// Masa kısayolları (saf): tuş eşlemesinin TEK kaynağı. kontrol.mjs tuşları buradan çözer, HUD'daki kısayol listesi
// aynı tablodan çizilir; biri değişince öteki eskimez. Bir kısayol: hangi tuş(lar), hangi parçanın üstündeyken
// (hedef; verilmezse her yerde), Shift gerekiyor mu (shift; verilmezse fark etmez) ve açıklaması.

export const GRUPLAR = ['Elim', 'Kartlar ve desteler', 'Karolar ve figürler', 'Zarlar', 'Kamera', 'Genel'];

const RAKAMLAR = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
const SIMGELER = ['+', '=', '-', '_', '?'];
const PARCALAR = ['kart', 'deste', 'zar', 'pul', 'figur', 'tahta'];

// eylem: kontrol.mjs'in uyguladığı iş; tuslar: normalleştirilmiş tuşlar (bkz. tusAdi); etiket/ne: listede görünen.
// rakam: tuş, düzenin o tuşa yazdığı simgeden değil fiziksel rakam tuşundan çözülür (bkz. rakamTusu): Shift+4 Türkçe Q'da
// '+' yazsa da 4'tür.
export const KISAYOLLAR = [
  { eylem: 'cek', grup: 'Kartlar ve desteler', tuslar: RAKAMLAR, shift: false, hedef: ['deste'], etiket: '1 – 9, 0', ne: 'Destenin üstündeyken: o kadar kartı ele çek (0 = 10 kart)' },
  { eylem: 'masayaAc', grup: 'Kartlar ve desteler', tuslar: RAKAMLAR, rakam: true, shift: true, hedef: ['deste'], etiket: 'Shift+1 – 9, 0', ne: 'Destenin üstündeyken: o kadar kartı destenin yanına yan yana açık koy (0 = 10 kart)' },
  { eylem: 'cekBir', grup: 'Kartlar ve desteler', tuslar: ['h'], hedef: ['deste'], etiket: 'H', ne: 'Destenin üstündeyken: üstteki kartı ele çek' },
  { eylem: 'elineAl', grup: 'Kartlar ve desteler', tuslar: ['h'], hedef: ['kart'], etiket: 'H', ne: 'Kartın üstündeyken: kartı eline al' },
  { eylem: 'karistir', grup: 'Kartlar ve desteler', tuslar: ['k'], hedef: ['deste'], etiket: 'K', ne: 'Destenin üstündeyken: desteyi karıştır' },
  { eylem: 'cevir', grup: 'Kartlar ve desteler', tuslar: ['f'], hedef: ['kart', 'deste'], etiket: 'F', ne: 'Kartın ya da destenin üstündeyken: çevir' },
  { eylem: 'desteyeEkle', grup: 'Kartlar ve desteler', tuslar: ['a'], hedef: ['deste'], etiket: 'A', ne: 'Destenin üstündeyken: tuttuğun ya da elinde seçili kartı destenin en üstüne ekle' },
  { eylem: 'tikla', grup: 'Kartlar ve desteler', tuslar: [], etiket: 'Tıkla', ne: 'Elinde kart varken (taşırken ya da elindeki seçili kartla) destenin üstüne tıkla: kart destenin en üstüne eklenir' },
  { eylem: 'elSec', grup: 'Elim', tuslar: [], etiket: 'Karta tıkla', ne: 'Elindeki kartı seç; aynı karta yeniden tıkla: seçimi kaldır' },
  { eylem: 'elMasaTik', grup: 'Elim', tuslar: [], etiket: 'Masaya tıkla', ne: 'Elinde seçili kart varken: kartı oraya açık koy (masanın dışına tıklamak seçimi kaldırır)' },
  { eylem: 'elAltTik', grup: 'Elim', tuslar: [], etiket: 'Alt+tık', ne: 'Elinde seçili kart varken: kartı oraya kapalı koy' },
  { eylem: 'elSurukle', grup: 'Elim', tuslar: [], etiket: 'Sürükle', ne: 'Elindeki kartı masaya sürükle: bıraktığın yere açık konur' },
  { eylem: 'elAcikKoy', grup: 'Elim', tuslar: ['Enter'], shift: false, etiket: 'Enter', ne: 'Elinde seçili kart varken: kartı masanın ortasına açık koy' },
  { eylem: 'elKapaliKoy', grup: 'Elim', tuslar: ['Enter'], shift: true, etiket: 'Shift+Enter', ne: 'Elinde seçili kart varken: kartı masanın ortasına kapalı koy' },
  { eylem: 'menu', grup: 'Kartlar ve desteler', tuslar: ['m'], hedef: PARCALAR, etiket: 'M', ne: 'Parçanın üstündeyken: menüyü aç' },
  { eylem: 'dondurParca', grup: 'Karolar ve figürler', tuslar: ['q', 'e'], hedef: ['kart', 'deste', 'figur', 'tahta'], etiket: 'Q / E', ne: 'Kartın, karonun, figürün ya da resmin üstündeyken (ya da taşırken): sola / sağa döndür' },
  { eylem: 'yakin', grup: 'Karolar ve figürler', tuslar: ['z'], hedef: ['kart', 'deste'], etiket: 'Z', ne: 'Kartın, karonun ya da jetonun üstündeyken: yakından bak (yazısını oku)' },
  { eylem: 'zarAt', grup: 'Zarlar', tuslar: ['r'], shift: false, hedef: ['zar'], etiket: 'R', ne: 'Zarın üstündeyken: zarı at' },
  { eylem: 'zarlar', grup: 'Zarlar', tuslar: ['r'], shift: true, etiket: 'Shift+R', ne: 'Masadaki bütün zarları tek seferde at (toplam bildirilir)' },
  { eylem: 'kameraGec', grup: 'Kamera', tuslar: ['c'], etiket: 'C', ne: 'Hazır açılar arasında geç: Üstten, Koltuğum, Elim' },
  { eylem: 'kaydir', grup: 'Kamera', tuslar: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'], etiket: '← ↑ → ↓', ne: 'Kamerayı kaydır' },
  { eylem: 'yaklas', grup: 'Kamera', tuslar: ['+', '=', '-', '_'], etiket: '+ / -', ne: 'Yakınlaştır / uzaklaştır' },
  { eylem: 'dondur', grup: 'Kamera', tuslar: ['q', 'e'], hedef: [null, 'zar', 'pul'], etiket: 'Q / E', ne: 'Boş yerdeyken: masayı sola / sağa döndür' },
  { eylem: 'cokluSec', grup: 'Genel', tuslar: [], etiket: '⌘ / Ctrl + tık', ne: 'Parçayı seçime ekle ya da çıkar (Mac: ⌘, ötekiler: Ctrl); seçili parçalardan birini sürükle: hepsi birlikte taşınır' },
  { eylem: 'isaret', grup: 'Genel', tuslar: ['p'], etiket: 'P', ne: 'İmlecin altındaki noktayı herkese göster (dokunmatikte boş yere uzun bas)' },
  { eylem: 'liste', grup: 'Genel', tuslar: ['?'], etiket: '?', ne: 'Bu kısayol listesini aç / kapat' },
  { eylem: 'iptal', grup: 'Genel', tuslar: ['Escape'], etiket: 'Esc', ne: 'Vazgeç: taşımayı, elindeki kart seçimini ve çoklu seçimi iptal et, menüyü ve listeyi kapat' },
];

// Klavye olayını tabloda aranan tek tuş adına çevirir: rakamlar (üst sıra ve sayı tuşları), küçük harf, '?'.
export function tusAdi(e) {
  const key = typeof e.key === 'string' ? e.key : '';
  const code = typeof e.code === 'string' ? e.code : '';
  // Tabloda geçen yazdırılabilir simgeler önce e.key'den çözülür: Türkçe Q'da '+' Shift+4 (Digit4), AZERTY'de '-' Digit6,
  // '?' KeyM üzerindedir. Digit*/Numpad* kodu yalnız rakamlar Shift ister diye key'in rakam olmadığı düzenlerde yedektir.
  if (SIMGELER.includes(key)) return key;
  if (key === '/' && e.shiftKey && code === 'Slash') return '?'; // Türkçe Q'da Shift+7 de '/' verir (Digit7)
  if (/^\d$/.test(key)) return key; // sayı tuşları (NumLock kapalıyken key ok adıdır, rakam sayılmaz)
  const ust = /^Digit(\d)$/.exec(code);
  if (ust) return ust[1];
  if (key.length === 1) {
    const kod = /^Key([A-Z])$/.exec(code);
    // Latin olmayan düzenlerde harf tuşu fiziksel konumundan tanınır.
    if (kod && !/^[A-Za-z]$/.test(key)) return kod[1].toLowerCase();
    return key.toLowerCase();
  }
  return key;
}

// Basılan fiziksel rakam tuşu ('0'–'9': üst sıra ya da sayı tuşları); rakam tuşu değilse null.
export function rakamTusu(e) {
  const code = typeof e.code === 'string' ? e.code : '';
  const m = /^(?:Digit|Numpad)(\d)$/.exec(code);
  if (m) return m[1];
  return typeof e.key === 'string' && /^\d$/.test(e.key) ? e.key : null;
}

// Tuşu ve imlecin altındaki parçanın türünü (kart/deste/zar/pul/figur/tahta ya da null) eşleyen kısayol; yoksa null.
// Dönüş: { eylem, tus, girdi } (girdi: tablodaki satır).
export function kisayolBul(e, hedefTur = null) {
  const yazilan = tusAdi(e);
  const rakam = rakamTusu(e);
  for (const k of KISAYOLLAR) {
    const tus = k.rakam ? rakam : yazilan;
    if (!k.tuslar.includes(tus)) continue;
    if (k.shift !== undefined && k.shift !== !!e.shiftKey) continue;
    if (k.hedef && !k.hedef.includes(hedefTur)) continue;
    return { eylem: k.eylem, tus, girdi: k };
  }
  return null;
}

// Gruplanmış liste (HUD paneli için): [{ grup, satirlar: [{ etiket, ne }] }].
export function listeGruplari() {
  return GRUPLAR.map((grup) => ({ grup, satirlar: KISAYOLLAR.filter((k) => k.grup === grup).map(({ etiket, ne }) => ({ etiket, ne })) }));
}

// Toplu zar atışının bildirim metni (kontrol ve HUD ortak): "Zarlar: 3, 5, 1 — toplam 9".
export function zarOzeti(r) {
  const ana = `Zarlar: ${r.degerler.map((z) => z.deger).join(', ')} — toplam ${r.toplam}`;
  return r.atlanan > 0 ? `${ana} (${r.atlanan} zar atılmadı)` : ana;
}
