#!/usr/bin/env node
// Kış Odası (yılbaşı): boş oynatıcıdaki kartopu sahnesi; solda süslü yılbaşı ağacı, hediyeler. İki chibi çocuk sırayla birbirine kartopu atar (5 saniyelik döngü):
// sol eğilip atar, top yay çizerek uçar, sağdakinin yüzüne çarpar (geri savrulur, gözlerini kısar, yüzünde kar
// dağılır); sonra sıra sağdakindedir. Arada yavaş kar yağar. Çizimler bu dosyada elle yapılmıştır.
//
// Çıktı:
//   public/themes/kis/kartopu.svg         canlı sahne (CSS animasyonu SVG'nin içinde; zemin resmi olarak da oynar)
//   public/themes/kis/kartopu-durgun.svg  aynı sahne hareketsiz (hareketi azalt ayarı)
//   public/themes/kis/isiklar.svg           yılbaşı ışıkları şeridi (kar şeridi + sarkan ampuller; yatayda tekrarlar)
//   public/themes/kis/isiklar-durgun.svg    aynı şerit yanıp sönmeden (hareketi azalt ayarı)
//   public/themes/kis/bere-1.svg, bere-2.svg    odadakilerin avatarına Noel Baba / cüce şapkası (iki renk takımı)
//   public/themes/kis/hirka-1.svg, hirka-2.svg  avatarın altına V yakalı düğmeli hırka (iki renk takımı)
// Zemin (karlı tepeler), boyalı kardan adam ve bulutlar kis.css'te ayrı katmandır; bu sahne şeffaf zeminlidir.
//
// Kullanım: node test/tools/kis-scene.js
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '../../public/themes/kis');
const W = 640;
const H = 360;
const GROUND = 318; // ayakların bastığı çizgi

// Çocuklar: dünya konumu, yön (sağdaki aynalanır), renkler
const KIDS = [
  { id: 'l', x: 150, flip: false, coat: '#5FA8B8', coatDark: '#447F8F', hat: '#C8404F', hatDark: '#9E2E3C', band: '#F1E3D3', scarf: '#E9B949', scarfDark: '#C4932B', hair: '#6B4430' },
  { id: 'r', x: 490, flip: true, coat: '#B79FD6', coatDark: '#8E77B0', hat: '#E6A93C', hatDark: '#B9802A', band: '#F7EEDF', scarf: '#D95B6C', scarfDark: '#AE4252', hair: '#3E2C24' },
];

const SHOULDER = [12, -40]; // atan kolun omzu (çocuğun kendi koordinatında, yüzü +x yönüne)
const ARM = 26;             // omuzdan eldivenin ortasına
const FACE = [12, -76];     // topun çarptığı yer

// Çocuğun kendi koordinatındaki bir noktayı dünyaya çevirir.
const world = (kid, [x, y]) => [kid.x + (kid.flip ? -x : x), GROUND + y];
// Atış anında kol açısı (derece; SVG'de artı açı eli geriye götürür)
const THROW_DEG = -120;
const hand = (kid) => {
  const a = (THROW_DEG * Math.PI) / 180;
  return world(kid, [SHOULDER[0] - Math.sin(a) * ARM, SHOULDER[1] + Math.cos(a) * ARM]);
};

function kid(k) {
  const tr = `translate(${k.x} ${GROUND})${k.flip ? ' scale(-1 1)' : ''}`;
  return `
  <g transform="${tr}">
    <ellipse cx="0" cy="2" rx="30" ry="5.5" fill="#040A12" opacity=".32"/>
    <g class="body-${k.id}">
      <g class="bob">
        <ellipse cx="-10" cy="-5" rx="10" ry="6.5" fill="#5A3E2E"/>
        <ellipse cx="11" cy="-5" rx="10" ry="6.5" fill="#6B4A37"/>
        <path d="M-12 -40 q-9 4 -10 18 q-1 5 4 6" stroke="${k.coatDark}" stroke-width="9" stroke-linecap="round" fill="none"/>
        <circle cx="-17" cy="-15" r="6.5" fill="${k.hatDark}"/>
        <path d="M-22 -8 Q-25 -44 0 -50 Q25 -44 22 -8 Q0 -1 -22 -8z" fill="${k.coat}"/>
        <path d="M-22 -8 Q-25 -44 -4 -49.5 Q-16 -36 -12 -4 Q-18 -5 -22 -8z" fill="${k.coatDark}" opacity=".55"/>
        <path d="M6 -46 V-6" stroke="${k.coatDark}" stroke-width="1.6" opacity=".7"/>
        <circle cx="10" cy="-34" r="2" fill="${k.coatDark}"/><circle cx="10" cy="-22" r="2" fill="${k.coatDark}"/>
        <path d="M-22 -10 Q0 -2 22 -10 L22 -6 Q0 3 -22 -6z" fill="#F4F8FC" opacity=".85"/>
        <g transform="translate(${SHOULDER[0]} ${SHOULDER[1]})">
          <g class="arm-${k.id}">
            <path d="M0 0 V${ARM - 6}" stroke="${k.coat}" stroke-width="10" stroke-linecap="round"/>
            <circle cx="0" cy="${ARM}" r="7" fill="${k.hat}"/>
            <circle class="held-${k.id}" cx="0" cy="${ARM + 7}" r="6.5" fill="#F4F8FC" stroke="#C9DAE8" stroke-width="1.2"/>
          </g>
        </g>
        <path d="M-17 -54 q-8 10 -12 24 l9 2 q3 -12 9 -20z" fill="${k.scarfDark}"/>
        <ellipse cx="0" cy="-50" rx="20" ry="7.5" fill="${k.scarf}"/>
        <path d="M-18 -51 q18 7 36 0" stroke="${k.scarfDark}" stroke-width="2" fill="none" opacity=".7"/>
        <circle cx="0" cy="-78" r="30" fill="#F6D9C6"/>
        <path d="M-30 -78 a30 30 0 0 0 52 20 a32 32 0 0 1 -50 -26z" fill="#E9C1AA" opacity=".6"/>
        <path d="M-27 -86 q4 14 -2 22 q-6 -12 2 -22z M24 -88 q4 10 6 14 q-8 -2 -6 -14z" fill="${k.hair}"/>
        <path d="M-31 -82 Q-31 -116 2 -116 Q32 -115 31 -82z" fill="${k.hat}"/>
        <path d="M-12 -114 Q-18 -98 -16 -86 M2 -116 V-86 M16 -114 Q21 -98 19 -86" stroke="${k.hatDark}" stroke-width="2.2" fill="none" opacity=".55"/>
        <rect x="-33" y="-89" width="66" height="11" rx="5.5" fill="${k.band}"/>
        <path d="M-30 -83 h60" stroke="${k.hatDark}" stroke-width="1.4" stroke-dasharray="2 3" opacity=".5"/>
        <circle cx="-12" cy="-117" r="9" fill="${k.band}"/>
        <circle cx="-14" cy="-119" r="4" fill="#FFFFFF" opacity=".7"/>
        <g class="eyes-${k.id}">
          <ellipse cx="5" cy="-72" rx="3.6" ry="4.8" fill="#2A1E1A"/><ellipse cx="22" cy="-72" rx="3.6" ry="4.8" fill="#2A1E1A"/>
          <circle cx="6.3" cy="-74" r="1.4" fill="#FFF"/><circle cx="23.3" cy="-74" r="1.4" fill="#FFF"/>
        </g>
        <g class="squint-${k.id}" opacity="0" stroke="#2A1E1A" stroke-width="2.2" stroke-linecap="round" fill="none">
          <path d="M2 -76 l6 4 l-6 4 M25 -76 l-6 4 l6 4"/>
        </g>
        <ellipse cx="-1" cy="-62" rx="5.5" ry="3.4" fill="#F29C9C" opacity=".55"/>
        <ellipse cx="27" cy="-62" rx="4.5" ry="3.2" fill="#F29C9C" opacity=".55"/>
        <path d="M11 -63 q3 3 6 0" stroke="#7A3B33" stroke-width="1.8" stroke-linecap="round" fill="none"/>
        <g class="splat-${k.id}" opacity="0">
          <circle cx="16" cy="-74" r="8" fill="#F4F8FC"/><circle cx="8" cy="-66" r="4.5" fill="#F4F8FC"/>
          <circle cx="24" cy="-82" r="4" fill="#F4F8FC"/><circle cx="25" cy="-66" r="3" fill="#DCE8F2"/>
          <circle cx="13" cy="-86" r="2.6" fill="#DCE8F2"/>
        </g>
      </g>
    </g>
  </g>`;
}

// Uçan top: dış grup x'i düz, iç grup y'yi önce yavaşlayarak yükselip sonra hızlanarak düşerek taşır (yay).
function ball(id, from, to, start, end) {
  const mid = (start + end) / 2;
  const peak = 140;
  const flight = `
  @keyframes fx-${id} { 0%, ${start}% { transform: translateX(${from[0]}px); } ${end}%, 100% { transform: translateX(${to[0].toFixed(1)}px); } }
  @keyframes fy-${id} {
    0%, ${start}% { transform: translateY(${from[1].toFixed(1)}px); animation-timing-function: cubic-bezier(.3, .6, .6, 1); }
    ${mid}% { transform: translateY(${peak}px); animation-timing-function: cubic-bezier(.4, 0, .7, .4); }
    ${end}%, 100% { transform: translateY(${to[1].toFixed(1)}px); }
  }
  @keyframes fo-${id} { 0%, ${start - 0.01}% { opacity: 0; } ${start}%, ${end - 0.01}% { opacity: 1; } ${end}%, 100% { opacity: 0; } }
  .fx-${id} { animation: fx-${id} var(--t) linear infinite; }
  .fy-${id} { animation: fy-${id} var(--t) infinite; }
  .fo-${id} { animation: fo-${id} var(--t) step-end infinite; }`;
  const el = `
  <g class="fx-${id}"><g class="fy-${id}"><g class="fo-${id}" opacity="0">
    <circle r="6.5" fill="#F4F8FC"/><path d="M-4 3 a6.5 6.5 0 0 0 9 -4" stroke="#C9DAE8" stroke-width="2" fill="none"/>
  </g></g></g>`;
  return { css: flight, el };
}

// Bir çocuğun zaman çizelgesi; o = atışın başladığı yüzde, hit = topun ona çarptığı yüzde, hold = elinde top görünen aralık
function kidCss(id, o, hit, holdFrom) {
  const p = (v) => +(((v % 100) + 100) % 100).toFixed(2);
  const arm = [[0, -15], [o, -15], [o + 8, 100], [o + 10, 100], [o + 12, -120], [o + 16, -60], [o + 24, -15]];
  const lean = [[0, 0], [o, 0], [o + 8, -4], [o + 10, -4], [o + 13, 7], [o + 20, 0], [hit, 0], [hit + 1.5, -11], [hit + 6, -6], [hit + 10, 0]];
  const sorted = (rows) => {
    const r = rows.map(([t, v]) => [p(t), v]).sort((a, b) => a[0] - b[0]);
    if (r[r.length - 1][0] !== 100) r.push([100, r[0][1]]);
    if (r[0][0] !== 0) r.unshift([0, r[r.length - 1][1]]);
    return r;
  };
  const kf = (name, rows, fn) => `@keyframes ${name} { ${sorted(rows).map(([t, v]) => `${t}% { ${fn(v)} }`).join(' ')} }`;
  const held = holdFrom < o + 12
    ? `@keyframes held-${id} { 0%, ${p(holdFrom) - 0.01}% { opacity: 0; } ${p(holdFrom)}%, ${p(o + 12) - 0.01}% { opacity: 1; } ${p(o + 12)}%, 100% { opacity: 0; } }`
    : `@keyframes held-${id} { 0%, ${p(o + 12) - 0.01}% { opacity: 1; } ${p(o + 12)}%, ${p(holdFrom) - 0.01}% { opacity: 0; } ${p(holdFrom)}%, 100% { opacity: 1; } }`;
  return `
  ${kf(`arm-${id}`, arm, (v) => `transform: rotate(${v}deg);`)}
  ${kf(`body-${id}`, lean, (v) => `transform: rotate(${v}deg);`)}
  @keyframes squint-${id} { 0%, ${hit - 0.01}% { opacity: 0; } ${hit}%, ${hit + 9}% { opacity: 1; } ${hit + 9.01}%, 100% { opacity: 0; } }
  @keyframes eyes-${id} { 0%, ${hit - 0.01}% { opacity: 1; } ${hit}%, ${hit + 9}% { opacity: 0; } ${hit + 9.01}%, 100% { opacity: 1; } }
  @keyframes splat-${id} { 0%, ${hit - 0.01}% { opacity: 0; transform: scale(.6); } ${hit}% { opacity: 1; transform: scale(1); } ${hit + 14}% { opacity: 0; transform: scale(1.15); } 100% { opacity: 0; } }
  ${held}
  .arm-${id} { animation: arm-${id} var(--t) ease-in-out infinite; }
  .body-${id} { animation: body-${id} var(--t) ease-in-out infinite; }
  .squint-${id} { animation: squint-${id} var(--t) step-end infinite; }
  .eyes-${id} { animation: eyes-${id} var(--t) step-end infinite; }
  .splat-${id} { animation: splat-${id} var(--t) ease-out infinite; transform-origin: 16px -74px; }
  .held-${id} { animation: held-${id} var(--t) step-end infinite; }`;
}

// Arka planda yavaş yağan kar: tane başına konum, boy, süre ve gecikme (sabit, her üretimde aynı)
const FLAKES = [[40, 2.2, 11, 0], [95, 1.6, 14, -6], [210, 2.6, 12, -3], [265, 1.4, 16, -9], [330, 2, 13, -1],
  [385, 1.6, 15, -7], [440, 2.4, 11, -4], [520, 1.8, 14, -10], [575, 2.2, 12, -2], [615, 1.5, 16, -12],
  [160, 1.8, 13, -8], [470, 1.4, 17, -5]];

// Yılbaşı ağacı (sahnenin solunda, karın üstünde): dört kat dalgalı etekli koyu yeşil dallar, katların ucunda kar,
// altın sim, renkli toplar, yanıp sönen küçük ışıklar, tepede parlayan yıldız. Dibinde ve sahnenin sağında hediye
// paketleri. Durgun kopyada ışıklar yanık, yıldız sabit.
const TREE = { x: 62, base: GROUND - 2, h: 168, w: 104 };
function tree(still) {
  const { x, base, h, w } = TREE;
  const f = (n) => n.toFixed(1);
  const tiers = [
    { top: base - h, bottom: base - h * 0.62, half: w * 0.26 },
    { top: base - h * 0.8, bottom: base - h * 0.4, half: w * 0.36 },
    { top: base - h * 0.6, bottom: base - h * 0.18, half: w * 0.44 },
    { top: base - h * 0.4, bottom: base - 14, half: w * 0.5 },
  ];
  // katı bir üçgen; alt kenarı dalgalı (dal uçları)
  const tierPath = ({ top, bottom, half }) => {
    const n = 5;
    let d = `M${f(x)} ${f(top)} L${f(x + half)} ${f(bottom)} `;
    for (let k = n; k > 0; k--) {
      const x1 = x - half + ((2 * half) / n) * k;
      const x0 = x - half + ((2 * half) / n) * (k - 1);
      d += `Q${f((x0 + x1) / 2)} ${f(bottom + 7)} ${f(x0)} ${f(bottom)} `;
    }
    return `${d}Z`;
  };
  const snow = ({ bottom, half }) => {
    const n = 5;
    let d = '';
    for (let k = 0; k < n; k++) {
      const x0 = x - half + ((2 * half) / n) * k;
      const x1 = x0 + (2 * half) / n;
      d += `M${f(x0 + 2)} ${f(bottom + 1)} Q${f((x0 + x1) / 2)} ${f(bottom + 8)} ${f(x1 - 2)} ${f(bottom + 1)} `;
    }
    return d;
  };
  const body = tiers.map((t) => `<path d="${tierPath(t)}" fill="#1F5C3C"/>
    <path d="M${f(x)} ${f(t.top)} L${f(x - t.half)} ${f(t.bottom)} Q${f(x - t.half * 0.6)} ${f(t.bottom + 7)} ${f(x - t.half * 0.2)} ${f(t.bottom)} Z" fill="#2C7A50" opacity=".8"/>
    <path d="${snow(t)}" stroke="#EEF5FB" stroke-width="3.2" fill="none" stroke-linecap="round"/>`).join('');
  // altın sim: katların ortasından aşağı sarkan yaylar
  const garland = tiers.slice(1).map((t, k) => {
    const y = t.top + (t.bottom - t.top) * 0.55;
    const half = t.half * 0.62;
    return `<path d="M${f(x - half)} ${f(y - 4 - k)} Q${f(x)} ${f(y + 9)} ${f(x + half)} ${f(y - 8 + k)}" stroke="#F2C14E" stroke-width="2.2" fill="none" stroke-dasharray="1 3.2" stroke-linecap="round"/>`;
  }).join('');
  // toplar
  const balls = [[-20, 0.86, '#E2404F'], [18, 0.9, '#5AB8FF'], [-6, 0.7, '#F2C14E'], [26, 0.66, '#E2404F'],
    [-28, 0.5, '#B07BE0'], [10, 0.48, '#E2404F'], [-12, 0.3, '#5AB8FF'], [14, 0.24, '#F2C14E'], [-38, 0.93, '#F2C14E'], [40, 0.95, '#B07BE0']]
    .map(([dx, ty, c]) => {
      const cy = base - h * (1 - ty) - 6;
      return `<circle cx="${f(x + dx)}" cy="${f(cy)}" r="4.6" fill="${c}"/><circle cx="${f(x + dx - 1.5)}" cy="${f(cy - 1.6)}" r="1.4" fill="#FFFFFF" opacity=".75"/>`;
    }).join('');
  // küçük ışıklar
  const COLORS = ['#FFE27A', '#FF6B7A', '#7CE3A0', '#8CCBFF'];
  const dots = [[-14, 0.16], [8, 0.12], [-2, 0.36], [22, 0.38], [-24, 0.4], [4, 0.56], [-34, 0.62], [30, 0.6], [-16, 0.78], [12, 0.76], [36, 0.82], [-44, 0.85], [0, 0.94], [24, 0.97]]
    .map(([dx, ty], k) => {
      const cy = base - h * (1 - ty) - 4;
      const c = COLORS[k % COLORS.length];
      return `<g class="${still ? '' : `lt lt${k % 3}`}"><circle cx="${f(x + dx)}" cy="${f(cy)}" r="5" fill="${c}" opacity=".35" filter="url(#tglow)"/><circle cx="${f(x + dx)}" cy="${f(cy)}" r="1.9" fill="${c}"/></g>`;
    }).join('');
  // yıldız
  const sx = x;
  const sy = base - h - 4;
  const star = Array.from({ length: 10 }, (_, k) => {
    const r = k % 2 ? 5.2 : 12;
    const a = (Math.PI / 5) * k - Math.PI / 2;
    return `${f(sx + r * Math.cos(a))} ${f(sy + r * Math.sin(a))}`;
  }).join(' L');
  const trunk = `<rect x="${f(x - 7)}" y="${f(base - 16)}" width="14" height="16" rx="2" fill="#6B4430"/><rect x="${f(x - 7)}" y="${f(base - 16)}" width="5" height="16" fill="#553524"/>`;
  return `
  <ellipse cx="${f(x)}" cy="${f(base + 2)}" rx="${f(w * 0.52)}" ry="6" fill="#040A12" opacity=".3"/>
  ${trunk}
  ${body}
  ${garland}
  ${balls}
  ${dots}
  <g class="${still ? '' : 'star'}" style="transform-origin:${f(sx)}px ${f(sy)}px">
    <circle cx="${f(sx)}" cy="${f(sy)}" r="16" fill="#FFD966" opacity=".35" filter="url(#tglow)"/>
    <path d="M${star} Z" fill="#FFD447" stroke="#E0A92A" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M${f(sx - 2)} ${f(sy - 6)} L${f(sx - 4)} ${f(sy + 1)}" stroke="#FFF6CF" stroke-width="1.4" stroke-linecap="round"/>
  </g>`;
}

// Hediye paketi: kutu, kapak, iki şerit, fiyonk. x: orta, w/h: kutu boyu
function gift(x, w, h, box, boxDark, ribbon) {
  const y = GROUND - h;
  const f = (n) => n.toFixed(1);
  return `
  <ellipse cx="${f(x)}" cy="${GROUND + 1}" rx="${f(w * 0.6)}" ry="3.5" fill="#040A12" opacity=".3"/>
  <rect x="${f(x - w / 2)}" y="${f(y + 5)}" width="${f(w)}" height="${f(h - 5)}" rx="1.5" fill="${box}"/>
  <rect x="${f(x - w / 2)}" y="${f(y + 5)}" width="${f(w * 0.3)}" height="${f(h - 5)}" fill="${boxDark}" opacity=".5"/>
  <rect x="${f(x - w / 2 - 2)}" y="${f(y)}" width="${f(w + 4)}" height="7" rx="1.5" fill="${box}"/>
  <rect x="${f(x - w / 2 - 2)}" y="${f(y)}" width="${f(w + 4)}" height="2.4" fill="#FFFFFF" opacity=".25"/>
  <rect x="${f(x - 2.5)}" y="${f(y)}" width="5" height="${f(h)}" fill="${ribbon}"/>
  <rect x="${f(x - w / 2)}" y="${f(y + 5 + (h - 5) / 2 - 2)}" width="${f(w)}" height="4" fill="${ribbon}" opacity=".9"/>
  <path d="M${f(x)} ${f(y)} C${f(x - 10)} ${f(y - 11)} ${f(x - 14)} ${f(y - 2)} ${f(x)} ${f(y)} C${f(x + 14)} ${f(y - 2)} ${f(x + 10)} ${f(y - 11)} ${f(x)} ${f(y)} Z" fill="${ribbon}"/>
  <circle cx="${f(x)}" cy="${f(y - 1)}" r="2.4" fill="${ribbon}"/>`;
}

function build(still) {
  const [l, r] = KIDS;
  const b1 = ball('a', hand(l), world(r, FACE), 12, 34);
  const b2 = ball('b', hand(r), world(l, FACE), 58, 80);
  const css = `
  :root { --t: 5s; }
  .bob { animation: bob 1.6s ease-in-out infinite; }
  @keyframes bob { 50% { transform: translateY(-1.5px); } }
  .flake { animation: fall linear infinite; }
  @keyframes fall { from { transform: translate(0, -20px); } 50% { transform: translate(8px, 180px); } to { transform: translate(0, 380px); } }
  ${kidCss('l', 0, 80, 92)}
  ${kidCss('r', 46, 34, 44)}
  ${b1.css}
  ${b2.css}
  .lt { animation: lt 2.2s ease-in-out infinite; }
  .lt1 { animation-duration: 2.9s; animation-delay: -.8s; }
  .lt2 { animation-duration: 1.7s; animation-delay: -1.3s; }
  @keyframes lt { 0%, 100% { opacity: 1; } 50% { opacity: .3; } }
  .star { animation: star 3s ease-in-out infinite; }
  @keyframes star { 50% { transform: scale(1.08); opacity: .9; } }`;
  const flakes = FLAKES.map(([x, rad, d, delay]) =>
    `<circle class="flake" cx="${x}" cy="0" r="${rad}" fill="#EAF3FA" opacity=".75" style="animation-duration:${d}s;animation-delay:${delay}s"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<!-- Kış Odası kartopu sahnesi. Üretici: test/tools/kis-scene.js (elle değiştirme). -->
<defs><filter id="tglow" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="3"/></filter></defs>
<style>${still ? '' : css}</style>
<g>${still ? '' : flakes}</g>
${tree(still)}
${gift(36, 22, 18, '#C8303F', '#8F1F2B', '#F2C14E')}
${gift(90, 18, 14, '#2E8B57', '#1F6640', '#E2404F')}
${gift(574, 26, 22, '#5AB8FF', '#3A86C2', '#F6F1EA')}
${gift(603, 18, 15, '#F2C14E', '#C4932B', '#C8303F')}
${KIDS.map(kid).join('')}
${still ? '' : b1.el + b2.el}
</svg>
`;
}

// Yılbaşı ışıkları: üstte ince dalgalı kar şeridi, altından kubbe kubbe sarkan koyu yeşil kablo ve kabloya takılı renkli
// ampuller (kırmızı, altın, yeşil, mavi, pembe). Ampuller sırayla yanıp söner (SVG'nin içindeki CSS; durgun kopyada
// hepsi yanık). Karo SW genişliğinde dikişsiz tekrarlar: kablo her SPAN'de bir kancaya bağlanır, SW'yi tam böler.
// Rastgelelik sabit tohumlu: her üretimde aynı çıktı.
function lights(still) {
  const SW = 600;
  const SH = 44;
  const CAP = 6; // kar şeridinin ortalama alt kenarı
  const SPAN = 100; // kancalar arası
  const SAG = 13; // kablonun kancalar arasında sarkması
  const COLORS = ['#FF4D5E', '#FFC94A', '#4CD07D', '#5AB8FF', '#FF7AD9'];
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const f = (n) => n.toFixed(1);
  const wave = (x, a, k, ph) => a * Math.sin((x / SW) * Math.PI * 2 * k + ph);
  const edge = (x) => CAP + wave(x, 1.2, 5, 0.3) + wave(x, 0.7, 13, 1.7);
  const HOOK = CAP + 2;

  // kablo: her açıklıkta ikinci dereceden eğri (uçlar kancada, ortası SAG kadar aşağıda)
  const at = (x0, t) => [x0 + SPAN * t, HOOK + SAG * 4 * t * (1 - t)];
  const slope = (t) => (SAG * 4 * (1 - 2 * t)) / SPAN; // dy/dx
  let wire = '';
  const bulbs = [];
  let n = 0;
  for (let x0 = 0; x0 < SW; x0 += SPAN) {
    wire += `M${x0} ${HOOK} Q${x0 + SPAN / 2} ${HOOK + SAG * 2} ${x0 + SPAN} ${HOOK} `;
    for (const t of [0.14, 0.38, 0.62, 0.86]) {
      const [bx, by] = at(x0, t);
      const deg = (Math.atan(slope(t)) * 180) / Math.PI; // ampul kabloya dik sarkar
      const color = COLORS[n % COLORS.length];
      const tw = n % 3;
      bulbs.push({ bx, by, deg: deg * 0.6 + (rnd() - 0.5) * 10, color, tw, delay: (rnd() * 2.4).toFixed(2) });
      n++;
    }
  }

  const bulb = ({ bx, by, deg, color, tw, delay }) => `
  <g transform="translate(${f(bx)} ${f(by)}) rotate(${f(deg)})">
    <g class="${still ? '' : `tw tw${tw}`}" style="${still ? '' : `animation-delay:-${delay}s`}">
      <circle cx="0" cy="9" r="8.5" fill="${color}" opacity=".35" filter="url(#glow)"/>
      <path d="M0 2.6 C3.6 2.6 4 6 3.6 8.8 C3.2 11.8 1.6 13.6 0 13.6 C-1.6 13.6 -3.2 11.8 -3.6 8.8 C-4 6 -3.6 2.6 0 2.6 Z" fill="${color}"/>
      <path d="M-1.6 5.2 C-2.4 7 -2.3 9.4 -1.4 11" stroke="#FFFFFF" stroke-opacity=".75" stroke-width="1.1" fill="none" stroke-linecap="round"/>
    </g>
    <rect x="-2.3" y="-0.6" width="4.6" height="3.8" rx="1" fill="#1D3B2A"/>
  </g>`;

  // kar şeridi (üstü düz, altı dalgalı) ve yer yer yuvarlak kar sarkmaları
  const pts = [];
  for (let px = -6; px <= SW + 6; px += 5) pts.push([px, edge(px)]);
  const cap = `M-6 0 H${SW + 6} ${pts.slice().reverse().map(([a, b]) => `L${a} ${f(b)}`).join(' ')} Z`;
  const shade = pts.map(([a, b], k) => `${k ? 'L' : 'M'}${a} ${f(b - 0.8)}`).join(' ');
  const blobs = [];
  for (let bx = 30 + rnd() * 40; bx < SW - 20; bx += 70 + rnd() * 90) {
    const r = 2.5 + rnd() * 2.5;
    const y0 = edge(bx) - 1;
    blobs.push(`<path d="M${f(bx - r * 2.6)} ${f(y0)} C${f(bx - r * 1.4)} ${f(y0)} ${f(bx - r * 1.3)} ${f(y0 + r)} ${f(bx)} ${f(y0 + r)} C${f(bx + r * 1.3)} ${f(y0 + r)} ${f(bx + r * 1.4)} ${f(y0)} ${f(bx + r * 2.6)} ${f(y0)} Z"/>`);
  }
  const css = `
  .tw { animation: tw 2.4s ease-in-out infinite; }
  .tw1 { animation-duration: 3.1s; }
  .tw2 { animation-duration: 1.9s; }
  @keyframes tw { 0%, 100% { opacity: 1; } 45% { opacity: .35; } 60% { opacity: .5; } }`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SW} ${SH}" width="${SW}" height="${SH}">
<!-- Kış Odası yılbaşı ışıkları. Üretici: test/tools/kis-scene.js (elle değiştirme). -->
<defs>
  <filter id="glow" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="3"/></filter>
  <linearGradient id="snow" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#FFFFFF"/>
    <stop offset="1" stop-color="#E3EDF5"/>
  </linearGradient>
</defs>
<style>${still ? '' : css}</style>
<path d="${wire}" stroke="#1D3B2A" stroke-width="1.6" fill="none"/>
${bulbs.map(bulb).join('')}
<path d="${cap}" fill="url(#snow)"/>
<path d="${shade}" stroke="#B4C7D7" stroke-width="1" fill="none" stroke-opacity=".7"/>
<g fill="#E8F0F6" stroke="#B4C7D7" stroke-opacity=".5" stroke-width=".8">${blobs.join('')}</g>
</svg>
`;
}

// Odadakilerin kış kıyafeti: örgü bere (ponpon, desenli şerit, kıvrık ağız) ve V yakalı düğmeli hırka. İki renk takımı
// (kartopu sahnesindeki çocuklarla aynı): 1 kırmızı bere + camgöbeği hırka, 2 hardal bere + lila hırka.
const OUTFITS = [
  { hat: '#D23040', hatDark: '#9A2232', band: '#F7F3EC', coat: '#4E97A8', coatDark: '#3A7584', trim: '#F1E3D3' },
  { hat: '#2E8B57', hatDark: '#1F6640', band: '#F7F3EC', coat: '#A68BCB', coatDark: '#8169A6', trim: '#F7EEDF' },
];
function hat(o) {
  // Noel Baba / cüce şapkası: kalın kürk kenarlı, ucu yana sarkan yumuşak külah, ucunda ponpon.
  const fur = [[16, 68, 9], [30, 66, 10], [46, 65, 10], [62, 65, 10], [78, 65, 10], [94, 66, 10], [106, 68, 9]]
    .map(([cx, cy, r]) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${o.band}"/>`).join('');
  const pom = [[104, 30, 10], [96, 34, 6], [112, 34, 6], [100, 24, 6], [109, 24, 6], [104, 38, 6]]
    .map(([cx, cy, r]) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${o.band}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 84" width="120" height="84">
<!-- Kış Odası avatar şapkası. Üretici: test/tools/kis-scene.js (elle değiştirme). -->
<path d="M14 64 C16 34 38 14 64 12 C86 11 100 20 104 30 C94 24 84 24 78 30 C90 40 100 52 106 64 Z" fill="${o.hat}"/>
<path d="M14 64 C16 34 38 14 64 12 C46 22 36 42 34 64 Z" fill="${o.hatDark}" opacity=".45"/>
<path d="M78 30 C86 26 96 26 104 30" stroke="${o.hatDark}" stroke-width="2" fill="none" opacity=".6"/>
<rect x="8" y="58" width="104" height="20" rx="10" fill="${o.band}"/>
<g>${fur}</g>
<path d="M14 72 Q60 80 106 72" stroke="#D9D2C7" stroke-width="2" fill="none" opacity=".7"/>
<g>${pom}<circle cx="100" cy="26" r="3" fill="#FFFFFF" opacity=".8"/></g>
</svg>
`;
}
function cardigan(o) {
  const stitches = [];
  for (let y = 30; y < 64; y += 7) for (let x = (y / 7) % 2 ? 10 : 14; x < 142; x += 8) {
    if (Math.abs(x - 75) < 10 + (64 - y) * 0.2 && y < 46) continue;
    stitches.push(`<path d="M${x} ${y} l3 3 l3 -3" stroke="${o.coatDark}" stroke-opacity=".5" stroke-width="1.2" fill="none" stroke-linecap="round"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 64" width="150" height="64">
<!-- Kış Odası avatar hırkası. Üretici: test/tools/kis-scene.js (elle değiştirme). -->
<path d="M50 6 Q75 52 100 6 L100 64 L50 64 Z" fill="#2A3E50"/>
<path d="M0 64 C2 30 20 14 48 6 C56 22 65 36 75 46 C85 36 94 22 102 6 C130 14 148 30 150 64 Z" fill="${o.coat}"/>
<path d="M0 64 C2 30 20 14 48 6 C38 24 32 44 30 64 Z" fill="${o.coatDark}" opacity=".35"/>
<path d="M120 64 C118 44 112 24 102 6 C130 14 148 30 150 64 Z" fill="${o.coatDark}" opacity=".25"/>
${stitches.join('')}
<path d="M48 6 C56 22 65 36 75 46 C85 36 94 22 102 6" stroke="${o.trim}" stroke-width="7" fill="none" stroke-linejoin="round"/>
<path d="M48 6 C56 22 65 36 75 46 C85 36 94 22 102 6" stroke="${o.coatDark}" stroke-opacity=".35" stroke-width="7" stroke-dasharray="1.5 2.5" fill="none"/>
<path d="M75 46 V64" stroke="${o.trim}" stroke-width="6"/>
<circle cx="75" cy="53" r="3.2" fill="${o.coatDark}"/><circle cx="75" cy="62" r="3.2" fill="${o.coatDark}"/>
<circle cx="74" cy="52" r="1" fill="#FFFFFF" opacity=".6"/><circle cx="74" cy="61" r="1" fill="#FFFFFF" opacity=".6"/>
</svg>
`;
}

fs.mkdirSync(OUT, { recursive: true });
OUTFITS.forEach((o, k) => {
  fs.writeFileSync(path.join(OUT, `bere-${k + 1}.svg`), hat(o));
  fs.writeFileSync(path.join(OUT, `hirka-${k + 1}.svg`), cardigan(o));
});
fs.writeFileSync(path.join(OUT, 'isiklar.svg'), lights(false));
fs.writeFileSync(path.join(OUT, 'isiklar-durgun.svg'), lights(true));
fs.writeFileSync(path.join(OUT, 'kartopu.svg'), build(false));
fs.writeFileSync(path.join(OUT, 'kartopu-durgun.svg'), build(true));
console.log('kartopu.svg, kartopu-durgun.svg, isiklar.svg, isiklar-durgun.svg, bere-*.svg, hirka-*.svg yazıldı');
