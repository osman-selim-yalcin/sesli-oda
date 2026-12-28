#!/usr/bin/env node
// Oyun simgeleri: public/icons/games.svg ve index.html'deki gömülü kopya (<svg id="game-icons">) buradan üretilir.
// Simgeler bu dosyada elle çizilmiştir (48×48 ızgara, dış boşluk ~6 birim); başka bir setten alınmadı.
//
// Boya: her simge en çok üç boya kullanır, hepsi CSS değişkeninden (css/games.css .gi verir):
//   mürekkep (--gi-ink: temanın yazı rengi), oyunun tonu (--gi-tint) ve tonun yumuşak dolgusu (--gi-soft).
// Kaynakta öğeye p="…" yazılır, üretici onu style'a çevirir:
//   (yok) mürekkep çizgi   if  mürekkep çizgi + yumuşak dolgu   I  mürekkep dolgu
//   t     ton çizgi        tf  ton çizgi + yumuşak dolgu        T  ton dolgu        F  yalnız yumuşak dolgu
// Çizgi kalınlığı (--gi-sw), uç ve köşe biçimi (--game-cap, --game-join) sembolün dış <g>'sinde değişkenden okunur;
// değişken yoksa (dosya tek başına açılınca) 3 birim, yuvarlak uç/köşe ve currentColor.
// Köşe yuvarlaklığı: dikdörtgenlerin rx'i --game-corner ile çarpılır (Piksel Oda'da 0: köşeli).
//
// Kullanım: node test/tools/game-icons.js   (dosyayı ve gömülü kopyayı yeniden yazar)
// test/icons.test.js iki kopyanın aynı olduğunu ve GAME_INFO anahtarlarıyla sembollerin birebir eşleştiğini denetler.
const fs = require('fs');
const path = require('path');

const ICONS = {
  // Sayı bulmaca: rakam taşı ve +/- ipuçları
  sayi: `
    <rect p="if" x="6" y="8" width="21" height="32" rx="6"/>
    <path d="M12 17h9.5l-6 14"/>
    <path p="t" d="M37 10.5v10M32 15.5h10M32 32.5h10"/>`,
  takimada: `
    <path p="tf" d="m24 4 17 10v20L24 44 7 34V14Z"/>
    <path d="m13 23 11-10 11 10M17 21v12h14V21m-9 12v-8h5v8"/>`,
  yedikapi: `
    <path p="tf" d="M10 40V21a14 14 0 0 1 28 0v19Z"/>
    <path d="m17 34 13-16 1-6-6 3-12 16m0-6 8 7"/>`,
  yaprak: `
    <path p="tf" d="M7 6l8 3 21 23-4 4L9 14z"/>
    <path d="m29 38 9-9m-4 5 8 8M41 6l-8 3-21 23 4 4 23-22Z"/>
    <path p="t" d="m19 38-9-9m4 5-8 8M24 6v6m-3-3h6"/>`,
  yorunge: `
    <path p="tf" d="m24 4 16 10v19L24 44 8 33V14Z"/>
    <ellipse cx="24" cy="24" rx="17" ry="6" transform="rotate(-30 24 24)"/>
    <circle p="T" cx="24" cy="24" r="5"/>`,
  // Gizli kural: büyüyen dizi ve sıradaki "?"
  kural: `
    <circle p="I" cx="8.5" cy="39" r="3.5"/>
    <circle p="I" cx="17.5" cy="32" r="4.5"/>
    <circle p="tf" cx="31" cy="17.5" r="12"/>
    <path p="t" d="M27.3 13.3A4 4 0 1 1 33.2 16.8C32 17.4 31.2 18.4 31.2 19.9V20.6"/>
    <path p="t" d="M31.2 25.4v.01"/>`,
  // Hedef sayı: hedef tahtası ve işlem rozeti
  hedef: `
    <circle p="if" cx="21" cy="21" r="14.5"/>
    <circle p="t" cx="21" cy="21" r="7"/>
    <circle p="T" cx="21" cy="21" r="2.5"/>
    <rect p="if" x="27.5" y="27.5" width="15" height="15" rx="4.5"/>
    <path d="M35 31v8M31 35h8"/>`,
  // Mantık tablosu: 3×3 ızgara, tik ve çarpılar
  mantik: `
    <rect p="F" x="6.5" y="6.5" width="10" height="10" rx="2.5"/>
    <rect p="F" x="19" y="6.5" width="10" height="10" rx="2.5"/>
    <rect p="F" x="31.5" y="6.5" width="10" height="10" rx="2.5"/>
    <rect p="F" x="6.5" y="19" width="10" height="10" rx="2.5"/>
    <rect p="F" x="19" y="19" width="10" height="10" rx="2.5"/>
    <rect p="F" x="31.5" y="19" width="10" height="10" rx="2.5"/>
    <rect p="F" x="6.5" y="31.5" width="10" height="10" rx="2.5"/>
    <rect p="F" x="19" y="31.5" width="10" height="10" rx="2.5"/>
    <rect p="F" x="31.5" y="31.5" width="10" height="10" rx="2.5"/>
    <path p="t" d="M8.8 11.8l2.2 2.2 3.4-4M33.8 24.3l2.2 2.2 3.4-4M21.3 36.8l2.2 2.2 3.4-4"/>
    <path d="M34.5 9.5l4 4m0-4l-4 4M9.5 22l4 4m0-4l-4 4M34.5 34.5l4 4m0-4l-4 4"/>`,
  // Kaydırmaca: büyük kare ve küçük bloklar
  klotski: `
    <rect p="tf" x="7" y="7" width="20" height="20" rx="5"/>
    <rect x="33" y="7" width="8" height="20" rx="3"/>
    <rect x="7" y="33" width="20" height="8" rx="3"/>
    <rect x="33" y="33" width="8" height="8" rx="3"/>`,
  // Eşini bul: biri kapalı, biri açık iki kart
  memory: `
    <rect p="if" x="6" y="11" width="16" height="24" rx="4" transform="rotate(-9 14 23)"/>
    <rect x="26" y="13" width="16" height="24" rx="4" transform="rotate(7 34 25)"/>
    <path p="T" d="M34 19.5l4.5 5.5-4.5 5.5-4.5-5.5z" transform="rotate(7 34 25)"/>`,
  // Süre tahmini: kronometre
  timing: `
    <circle p="if" cx="24" cy="27" r="14.5"/>
    <path d="M20 6h8M24 6v6.5M35.5 15.5l2.5-2.5"/>
    <path p="t" d="M24 27v-8.5"/>
    <circle p="T" cx="24" cy="27" r="2.75"/>`,
  // Daktilo: klavye
  // İttirmeli XOX: 3×3 yuva, çaprazda üç taş (biri X) ve üçlü çizgisi
  // Blackjack: iki kart, öndekinde A
  blackjack: `
    <rect p="if" x="7" y="9" width="20" height="28" rx="3" transform="rotate(-10 17 23)"/>
    <rect p="tf" x="21" y="11" width="20" height="28" rx="3" transform="rotate(10 31 25)"/>
    <path d="m27.5 31 3.5-10 3.5 10m-5.8-3.5h4.6"/>`,
  // Poker: çip
  poker: `
    <circle p="tf" cx="24" cy="24" r="17"/>
    <circle cx="24" cy="24" r="8"/>
    <path d="M24 7v6M24 35v6M7 24h6M35 24h6"/>`,
  // Arasında: iki direk kart, arasına inen üçüncü
  arasinda: `
    <rect p="if" x="5" y="13" width="13" height="20" rx="2.5"/>
    <rect p="if" x="30" y="13" width="13" height="20" rx="2.5"/>
    <rect p="tf" x="18.5" y="21" width="11" height="17" rx="2.5"/>
    <path p="t" d="M24 5v9m-3.5-3.5L24 14l3.5-3.5"/>`,
  // Pişti: yığının üstüne düşen kart
  pisti: `
    <rect p="if" x="9" y="17" width="18" height="25" rx="3"/>
    <rect p="tf" x="21" y="6" width="18" height="25" rx="3" transform="rotate(12 30 18)"/>`,
  // Batak: maça
  batak: `
    <path p="tf" d="M24 6c-6 8-15 13-15 21a7 7 0 0 0 12 5l-3 9h12l-3-9a7 7 0 0 0 12-5c0-8-9-13-15-21Z"/>`,
  // Kemal: yelpaze dört kart ve göz kırpma
  kemal: `
    <rect p="if" x="5" y="13" width="12" height="18" rx="2" transform="rotate(-15 11 22)"/>
    <rect p="if" x="14" y="10" width="12" height="18" rx="2" transform="rotate(-5 20 19)"/>
    <rect p="if" x="23" y="10" width="12" height="18" rx="2" transform="rotate(5 29 19)"/>
    <rect p="tf" x="31" y="13" width="12" height="18" rx="2" transform="rotate(15 37 22)"/>
    <path p="t" d="M17 38q7 5 14 0"/>`,
  xox: `
    <circle p="F" cx="24" cy="12" r="5.5"/>
    <circle p="F" cx="36" cy="12" r="5.5"/>
    <circle p="F" cx="12" cy="24" r="5.5"/>
    <circle p="F" cx="36" cy="24" r="5.5"/>
    <circle p="F" cx="12" cy="36" r="5.5"/>
    <circle p="F" cx="24" cy="36" r="5.5"/>
    <circle p="if" cx="12" cy="12" r="5.5"/>
    <circle p="if" cx="24" cy="24" r="5.5"/>
    <circle p="if" cx="36" cy="36" r="5.5"/>
    <path d="M10 10l4 4m0-4l-4 4M22 22l4 4m0-4l-4 4M34 34l4 4m0-4l-4 4"/>
    <path p="t" d="M5 5l3 3M40 40l3 3"/>`,
  // Dört Taş: dik tahta, düşen taş ve çapraz dörtlü
  dorttas: `
    <rect p="if" x="6" y="12" width="36" height="30" rx="5"/>
    <circle cx="15" cy="34" r="3.5"/>
    <circle cx="24" cy="34" r="3.5"/>
    <circle p="T" cx="33" cy="34" r="3.5"/>
    <circle cx="15" cy="21" r="3.5"/>
    <circle p="T" cx="24" cy="21" r="3.5"/>
    <circle p="T" cx="33" cy="21" r="3.5"/>
    <circle p="tf" cx="24" cy="5.5" r="3.5"/>`,
  // Masa: yeşil kumaş masa, üstünde kart ve zar
  masa: `
    <rect p="tf" x="5" y="14" width="38" height="24" rx="8"/>
    <rect p="if" x="14" y="17" width="10" height="14" rx="2.5" transform="rotate(-12 19 24)"/>
    <rect p="if" x="27" y="25" width="9" height="9" rx="2.5"/>
    <path p="t" d="M30 28.5v.01M33 31.5v.01"/>`,
  // Yapboz: çıkıntılı bir parça ve yanına oturacak ikinci parçanın köşesi
  yapboz: `
    <path p="tf" d="M8 14h9a4.5 4.5 0 1 1 9 0h9v9a4.5 4.5 0 1 1 0 9v9H26a4.5 4.5 0 1 0-9 0H8v-9a4.5 4.5 0 1 0 0-9Z"/>
    <path p="t" d="M38 26h4v16H30v-4"/>`,
  // Duvar: kare ızgaranın üstünde piyon, önünde bir duvar
  duvar: `
    <rect p="if" x="6" y="6" width="36" height="36" rx="5"/>
    <path d="M18 6v36M30 6v36M6 18h36M6 30h36" stroke-opacity=".45"/>
    <path p="t" d="M12 24h17" stroke-width="5"/>
    <circle p="T" cx="24" cy="36" r="3.6"/>
    <circle cx="24" cy="12" r="3.6"/>`,
  // Beş Harf: harf kutuları, biri doğru biri yerinde değil
  besharf: `
    <rect p="F" x="4" y="9" width="12" height="12" rx="2.5"/>
    <rect p="tf" x="18" y="9" width="12" height="12" rx="2.5"/>
    <rect p="F" x="32" y="9" width="12" height="12" rx="2.5"/>
    <rect p="T" x="4" y="27" width="12" height="12" rx="2.5"/>
    <rect p="if" x="18" y="27" width="12" height="12" rx="2.5"/>
    <rect p="T" x="32" y="27" width="12" height="12" rx="2.5"/>
    <path d="M21.5 18l2.5-6 2.5 6M22.5 15.5h3"/>`,
  daktilo: `
    <rect p="if" x="5" y="12" width="38" height="25" rx="5"/>
    <path d="M11.5 19h.01M18 19h.01M24 19h.01M30 19h.01M36.5 19h.01M14.5 25h.01M21 25h.01M27 25h.01M33.5 25h.01"/>
    <path p="t" d="M17 31h14"/>`,
  // Hızlı okuma: açık kitap, satırlar
  okuma: `
    <path p="if" d="M24 14.5c-5-3.5-11-4.5-18-4v25c7-.5 13 .5 18 4c5-3.5 11-4.5 18-4v-25c-7-.5-13 .5-18 4z"/>
    <path d="M24 14.5v25"/>
    <path p="t" d="M11 18.5h7.5M11 24.5h7.5M29.5 18.5h7.5M29.5 24.5h7.5M29.5 30.5h4.5"/>`,
  // Dinozor koşusu: uzun boyunlu dinozor ve yer çizgisi
  dino: `
    <path p="if" d="M37 6H40C42.2 6 44 7.8 44 10C44 12.2 42.2 14 40 14H37.5C36.5 17 36 20 36 24C36 27.5 34.8 30.5 32.5 32.5V39H27.5V34.5H19.5V39H14.5V32.5C10 30.5 6.5 27 4 22C8.5 24.5 12.5 24.5 16 22.5C20 20.3 24 19.5 27.5 20.5C29 15 30 10 31.5 8.5C32.5 7 34.5 6 37 6Z"/>
    <circle p="I" cx="39.5" cy="10" r="1.6"/>
    <path p="t" d="M5 43.5h6M16 43.5h27"/>`,
  // Tavus kuşu: yelpaze kuyruk
  peacock: `
    <path p="F" d="M24 37L8.4 28.4A18 18 0 0 1 39.6 28.4z"/>
    <path d="M24 37V21.5M24 37L15.2 22.8M24 37l8.8-14.2M24 37L10.6 29.3M24 37l13.4-7.7"/>
    <circle p="tf" cx="24" cy="17" r="4"/>
    <circle p="tf" cx="12.9" cy="20.1" r="4"/>
    <circle p="tf" cx="35.1" cy="20.1" r="4"/>
    <circle p="tf" cx="7.6" cy="29.4" r="3.5"/>
    <circle p="tf" cx="40.4" cy="29.4" r="3.5"/>
    <path p="I" d="M24 33.5c2.8 0 4.5 2.4 4.5 5.2c0 2.6-2 4.3-4.5 4.3s-4.5-1.7-4.5-4.3c0-2.8 1.7-5.2 4.5-5.2z"/>`,
  // Kelime: konuşma balonu ve harf taşları
  kelime: `
    <path p="if" d="M12 7h24a6 6 0 0 1 6 6v14a6 6 0 0 1-6 6H20l-8 7v-7.2A6 6 0 0 1 6 27V13a6 6 0 0 1 6-6z"/>
    <rect p="T" x="12" y="15.5" width="7" height="9" rx="2"/>
    <rect p="T" x="20.5" y="15.5" width="7" height="9" rx="2"/>
    <rect p="T" x="29" y="15.5" width="7" height="9" rx="2"/>`,
  // Tier list: etiketli üç sıra
  tier: `
    <rect p="F" x="6" y="6.5" width="36" height="10" rx="3"/>
    <rect p="F" x="6" y="19" width="36" height="10" rx="3"/>
    <rect p="F" x="6" y="31.5" width="36" height="10" rx="3"/>
    <rect p="T" x="6" y="6.5" width="10" height="10" rx="3"/>
    <rect p="T" x="6" y="19" width="10" height="10" rx="3"/>
    <rect p="T" x="6" y="31.5" width="10" height="10" rx="3"/>
    <path d="M21.5 11.5h.01M28 11.5h.01M34.5 11.5h.01M21.5 24h.01M28 24h.01M21.5 36.5h.01"/>`,
  // Kod Adı: gizli ajan 3×3 anahtar kartı ve kilitli siyah kare
  kodadi: `
    <rect p="if" x="6" y="7" width="36" height="34" rx="5"/>
    <rect p="T" x="11" y="12" width="7" height="7" rx="1.5"/>
    <rect p="F" x="20.5" y="12" width="7" height="7" rx="1.5"/>
    <rect p="T" x="30" y="12" width="7" height="7" rx="1.5"/>
    <rect p="F" x="11" y="20.5" width="7" height="7" rx="1.5"/>
    <rect p="I" x="20.5" y="20.5" width="7" height="7" rx="1.5"/>
    <rect p="F" x="30" y="20.5" width="7" height="7" rx="1.5"/>
    <rect p="T" x="11" y="29" width="7" height="7" rx="1.5"/>
    <rect p="F" x="20.5" y="29" width="7" height="7" rx="1.5"/>
    <rect p="T" x="30" y="29" width="7" height="7" rx="1.5"/>`,
  // Frekans: yarım daire kadran, hedef dilimi ve ibre
  frekans: `
    <path p="if" d="M5.5 36a18.5 18.5 0 0 1 37 0z"/>
    <path p="T" d="M24 36 26.5 17.7A18.5 18.5 0 0 1 36.5 22.5z"/>
    <path d="M24 36 14.5 22.5"/>
    <circle p="I" cx="24" cy="36" r="4"/>`,
  // Oyun öner: ampul ve artı
  oner: `
    <path p="if" d="M18.5 34c0-3.2-1.4-4.8-3.4-6.8A12.5 12.5 0 1 1 32.9 27.2c-2 2-3.4 3.6-3.4 6.8z"/>
    <path d="M19 38.5h10M21 42.5h6"/>
    <path p="t" d="M24 13.5v10M19 18.5h10"/>`,
};

const PAINT = {
  '': '',
  if: 'fill:var(--gi-soft,none)',
  I: 'fill:var(--gi-ink,currentColor);stroke:none',
  t: 'stroke:var(--gi-tint,currentColor)',
  tf: 'stroke:var(--gi-tint,currentColor);fill:var(--gi-soft,none)',
  T: 'fill:var(--gi-tint,currentColor);stroke:none',
  F: 'fill:var(--gi-soft,none);stroke:none',
};
const G = '<g style="fill:none;stroke:var(--gi-ink,currentColor);stroke-width:var(--gi-sw,3);stroke-linecap:var(--game-cap,round);stroke-linejoin:var(--game-join,round);stroke-miterlimit:2">';

function element(src) {
  return src.replace(/<(\w+)((?:\s+[\w-]+="[^"]*")*)\s*\/>/g, (all, tag, attrs) => {
    let p = '';
    let rx = null;
    const rest = [];
    for (const [, k, v] of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) {
      if (k === 'p') p = v;
      else {
        if (k === 'rx' && tag === 'rect') rx = v;
        rest.push(`${k}="${v}"`);
      }
    }
    if (!(p in PAINT)) throw new Error(`bilinmeyen boya: ${p}`);
    const style = [PAINT[p], rx ? `rx:calc(${rx}px*var(--game-corner,1))` : ''].filter(Boolean).join(';');
    return `<${tag} ${rest.join(' ')}${style ? ` style="${style}"` : ''}/>`;
  });
}

function symbol(key) {
  const body = ICONS[key].trim().split('\n').map((l) => element(l.trim())).join('');
  return `<symbol id="g-${key}" viewBox="0 0 48 48">${G}${body}</g></symbol>`;
}

function sprite() {
  return Object.keys(ICONS).map(symbol);
}

const HEAD = '<!-- Oyun simgeleri: test/tools/game-icons.js üretir; elle çizildi, renk CSS değişkenlerinden (css/games.css .gi) -->';

if (require.main === module) {
  const ROOT = path.join(__dirname, '..', '..');
  const symbols = sprite();
  fs.writeFileSync(path.join(ROOT, 'public/icons/games.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg">\n${HEAD}\n${symbols.join('\n')}\n</svg>\n`);
  const file = path.join(ROOT, 'public/index.html');
  const html = fs.readFileSync(file, 'utf8');
  const block = `<svg id="game-icons" xmlns="http://www.w3.org/2000/svg" hidden>\n${symbols.map((s) => `    ${s}`).join('\n')}\n  </svg><!-- /game-icons -->`;
  const re = /<svg id="game-icons"[\s\S]*?<\/svg><!-- \/game-icons -->/;
  if (re.test(html)) fs.writeFileSync(file, html.replace(re, block));
  else console.warn('index.html içinde <svg id="game-icons"> yok; yalnız games.svg yazıldı');
  console.log(`${symbols.length} simge yazıldı`);
}

module.exports = { ICONS, sprite };
