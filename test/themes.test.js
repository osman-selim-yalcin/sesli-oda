// Oda teması: tema listesi, denemelik test teması (yalnız önyüklemeyle), yetki, bilinmeyen tema, odaya yayın,
// birleşik odada ev sahibinin teması.
require('./preload');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, client, ack, http, next } = require('./helpers');

const ROOT = path.join(__dirname, '..');
let srv;
const ADMIN = 'test:osyalcin';
const OWNER = 'test:Temasahip';
const OTHER = 'test:Temabaska';
const sockets = [];

before(async () => {
  srv = await startServer();
  for (const name of ['Temasahip', 'Temabaska']) {
    const r = await http(srv.url, 'POST', '/auth/register', { body: { name, password: 'hesap-sifre' } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
  }
  for (const [name, owner] of [['Tema Oda', 'Temasahip'], ['Diger Oda', 'Temabaska']]) {
    const r = await http(srv.url, 'POST', '/rooms', { token: ADMIN, body: { name, owner } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
  }
});
after(async () => {
  for (const s of sockets) s.close();
  await srv?.stop();
});

let cid = 0;
async function user(name) {
  const s = await client(srv.url, name);
  s.cid = `t${++cid}`;
  sockets.push(s);
  return s;
}
const join = (s, room) => ack(s, 'join', { token: s.token, clientId: s.cid, room });
const patch = (id, token, body) => http(srv.url, 'PATCH', `/rooms/${id}`, { token, body });
const listed = async (id) => (await http(srv.url, 'GET', '/rooms', { token: ADMIN })).json.rooms.find((r) => r.id === id);
// Belirtilen süre içinde olay gelmemeli.
const silent = (s, event, ms = 400) => next(s, event, ms).then((d) => assert.fail(`${event} gelmemeliydi: ${JSON.stringify(d)}`), () => {});

test('test önyüklemesiyle tema listesinde Gece Odası, Aydınlık Oda, Piksel Oda, Kış Odası, Neon Oda ve denemelik tema var; dosyaları sunulur', async () => {
  const r = await http(srv.url, 'GET', '/theme-list');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.themes.map((t) => t.id), ['gece', 'aydinlik', 'piksel', 'kis', 'neon', 'deneme']);
  const aydinlik = await fetch(`${srv.url}/themes/aydinlik.css`);
  assert.equal(aydinlik.status, 200);
  assert.match(await aydinlik.text(), /color-scheme: light/);
  const deneme = r.json.themes[5];
  assert.equal(deneme.icons, 'deneme');
  for (const k of ['bg', 'surface', 'text', 'accent']) assert.match(deneme.preview[k], /^#[0-9A-F]{6}$/i);
  const css = await fetch(`${srv.url}/themes/deneme.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /text\/css/);
  assert.match(await css.text(), /--bg:/);
  const icons = await fetch(`${srv.url}/icons/ui/deneme.svg`);
  assert.equal(icons.status, 200);
  assert.match(await icons.text(), /<symbol id="i-play"[^>]*><g stroke-width="3"/);
});

test('denemelik tema önyükleme olmadan yok: rooms.js listesi, public/ ve istemci listesi yalnız gerçek temalar', () => {
  // rooms.js önyüklemesiz ayrı süreçte yüklenir (sunucu açılmaz, veritabanına gidilmez; ortam temizlenir).
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/SUPABASE|TURN|CF_/.test(k)));
  const out = spawnSync(process.execPath, ['-e', "const r = require('./rooms'); process.stdout.write(JSON.stringify({ themes: r.THEMES, info: r.THEME_INFO }))"], { cwd: ROOT, env, encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(JSON.parse(out.stdout), { themes: ['gece', 'aydinlik', 'piksel', 'kis', 'neon'], info: {} });
  assert.ok(!fs.existsSync(path.join(ROOT, 'public/themes/deneme.css')), 'deneme.css public/ altında olmamalı');
  assert.ok(!fs.existsSync(path.join(ROOT, 'public/icons/ui/deneme.svg')));
  const themeJs = fs.readFileSync(path.join(ROOT, 'public/theme.js'), 'utf8');
  assert.deepEqual(JSON.parse(themeJs.match(/const LIST = (\[[^\]]*\])/)[1].replace(/'/g, '"')), ['gece', 'aydinlik', 'piksel', 'kis', 'neon']);
  for (const f of ['server.js', 'rooms.js', 'public/theme.js', 'public/lobby.js', 'public/app.js']) {
    assert.ok(!/['"`/]deneme(\.css|\.svg|['"`])/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')), `${f} denemelik temayı tanımamalı`);
  }
});

test('Aydınlık Oda: istemci tablolarında (ad, ikon seti, önizleme) ve sunucu listesinde aynı id; sahip seçebilir', async () => {
  const themeJs = fs.readFileSync(path.join(ROOT, 'public/theme.js'), 'utf8');
  assert.match(themeJs, /NAMES = \{[^}]*aydinlik: 'Aydınlık Oda'/);
  assert.match(themeJs, /ICON_SETS = \{[^}]*aydinlik: 'lucide'/);
  assert.match(themeJs, /\n\s+aydinlik: \{ bg: '#[0-9A-F]{6}', surface: '#[0-9A-F]{6}', text: '#[0-9A-F]{6}', accent: '#[0-9A-F]{6}' \}/i);
  const r = await patch('tema-oda', OWNER, { theme: 'aydinlik' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal((await listed('tema-oda')).theme, 'aydinlik');
  assert.equal((await patch('tema-oda', OWNER, { theme: 'gece' })).status, 200);
});

test('Piksel Oda: kayıt, kendi yazı tipleri ve piksel ikon seti sunulur; sahip seçebilir', async () => {
  const themeJs = fs.readFileSync(path.join(ROOT, 'public/theme.js'), 'utf8');
  assert.match(themeJs, /NAMES = \{[^}]*piksel: 'Piksel Oda'/);
  assert.match(themeJs, /ICON_SETS = \{[^}]*piksel: 'piksel'/);
  assert.match(themeJs, /\n\s+piksel: \{ bg: '#[0-9A-F]{6}', surface: '#[0-9A-F]{6}', text: '#[0-9A-F]{6}', accent: '#[0-9A-F]{6}' \}/i);
  const css = await (await fetch(`${srv.url}/themes/piksel.css`)).text();
  assert.match(css, /color-scheme: dark/);
  // Yazı tipleri yalnız tema dosyasında, woff2, swap; dosyaları ve lisansları sunuluyor
  const fonts = [...css.matchAll(/@font-face \{[\s\S]*?\}/g)].map((m) => m[0]);
  assert.equal(fonts.length, 2);
  for (const f of fonts) {
    assert.match(f, /font-display: swap/);
    const url = f.match(/url\('([^']+\.woff2)'\) format\('woff2'\)/)[1];
    const res = await fetch(srv.url + url);
    assert.equal(res.status, 200, url);
    assert.ok(fs.existsSync(path.join(ROOT, 'public', path.dirname(url), 'OFL.txt')), `${url} lisansı yok`);
  }
  const icons = await fetch(`${srv.url}/icons/ui/piksel.svg`);
  assert.equal(icons.status, 200);
  assert.equal((await patch('tema-oda', OWNER, { theme: 'piksel' })).status, 200);
  assert.equal((await listed('tema-oda')).theme, 'piksel');
  assert.equal((await patch('tema-oda', OWNER, { theme: 'gece' })).status, 200);
});
test('Piksel Oda: Pixelify rakamları ve büyük B/G/Z ailesini çizmez, küçük harf çiftleri tek yüzden', () => {
  const css = fs.readFileSync(path.join(ROOT, 'public/themes/piksel.css'), 'utf8');
  const face = css.match(/@font-face \{[^}]*'Pixelify Sans'[^}]*\}/)[0];
  const ranges = face.match(/unicode-range: ([^;]+);/)[1].split(',').map((r) => r.trim().replace('U+', '').split('-').map((h) => parseInt(h, 16)));
  const has = (ch) => ranges.some(([a, b = a]) => ch.codePointAt(0) >= a && ch.codePointAt(0) <= b);
  for (const ch of '0123456789BGZĞĜĠĢŹŻŽ') assert.ok(!has(ch), `${ch} Pixelify'da olmamalı`);
  for (const ch of 'AÇDEHIİOÖŞUÜabgğzçışöüŞ') assert.ok(has(ch), `${ch} Pixelify'da olmalı`);
  assert.match(face, /font-weight: 400;/);
  assert.ok(!/size-adjust/.test(face), 'Pixelify ızgarası bozulmasın');
  // Vitrin aynı tanımı kullanır
  const sc = fs.readFileSync(path.join(ROOT, 'test/tools/components.html'), 'utf8');
  assert.ok(sc.includes(face.match(/unicode-range: [^;]+;/)[0]), 'components.html unicode-range farklı');
});

test('Neon Oda: kayıt, koyu tema, Lucide ikonları; konsol düzeni yalnız masaüstünde; ses kadranı yüzdeyi kabından okur; sahip seçebilir', async () => {
  const themeJs = fs.readFileSync(path.join(ROOT, 'public/theme.js'), 'utf8');
  assert.match(themeJs, /NAMES = \{[^}]*neon: 'Neon Oda'/);
  assert.match(themeJs, /ICON_SETS = \{[^}]*neon: 'lucide'/);
  assert.match(themeJs, /\n\s+neon: \{ bg: '#[0-9A-F]{6}', surface: '#[0-9A-F]{6}', text: '#[0-9A-F]{6}', accent: '#[0-9A-F]{6}' \}/i);
  const css = await (await fetch(`${srv.url}/themes/neon.css`)).text();
  assert.match(css, /color-scheme: dark/);
  // Düzen kuralları (display: contents, ızgara alanları) masaüstü medya sorgusunun içinde; telefonda düzen ortak
  const desktop = css.indexOf('@media (min-width: 1000px)');
  assert.ok(desktop > 0, 'masaüstü bloğu yok');
  for (const rule of ['display: contents', 'grid-template-areas', 'position: fixed']) {
    assert.ok(css.indexOf(rule) > desktop, `${rule} masaüstü bloğunun dışında`);
  }
  assert.match(css, /content: '%' attr\(data-val\)/);
  const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
  assert.match(app, /classList\.contains\('vol'\)\) \{\s*el\.parentElement\.dataset\.val = Math\.round\(pct\)/);
  // Kadran halkadaki topuzdan çevrilerek ayarlanır: topuz her ses kaydırıcısına eklenir, yalnız Neon'da görünür
  assert.match(app, /querySelectorAll\('\.vol > input\.range'\)\.forEach\(setupVolDial\)/);
  assert.match(css, /\.stage \.vol \.vol-knob \{[^}]*display: block;/);
  assert.match(fs.readFileSync(path.join(ROOT, 'public/css/shell.css'), 'utf8'), /\.vol-knob \{ display: none; \}/);
  assert.equal((await patch('tema-oda', OWNER, { theme: 'neon' })).status, 200);
  assert.equal((await listed('tema-oda')).theme, 'neon');
  assert.equal((await patch('tema-oda', OWNER, { theme: 'gece' })).status, 200);
});

test('Kış Odası: kayıt, koyu tema, Lucide ikonları; kar yağışı içeriğin arkasında ve hareketi azalt ayarında durur; sahip seçebilir', async () => {
  const themeJs = fs.readFileSync(path.join(ROOT, 'public/theme.js'), 'utf8');
  assert.match(themeJs, /NAMES = \{[^}]*kis: 'Kış Odası'/);
  assert.match(themeJs, /ICON_SETS = \{[^}]*kis: 'lucide'/);
  assert.match(themeJs, /\n\s+kis: \{ bg: '#[0-9A-F]{6}', surface: '#[0-9A-F]{6}', text: '#[0-9A-F]{6}', accent: '#[0-9A-F]{6}' \}/i);
  const css = await (await fetch(`${srv.url}/themes/kis.css`)).text();
  assert.match(css, /color-scheme: dark/);
  const snow = css.match(/body::before,\s*body::after \{[^}]*\}/)[0];
  assert.match(snow, /z-index: -1;/);
  assert.match(snow, /pointer-events: none;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*body::before,\s*body::after \{ animation: none; \}/);
  // Kış süsleri: sarkıtlar, boyalı çizimler ve kartopu sahnesi yalnız themes/kis/ altından, hepsi sunulur;
  // sarkıtlar yalnız üst çubuğun altında (sohbette yok)
  assert.match(css, /\.room-topbar \.topbar-inner::after \{[^}]*url\('kis\/sarkit-2\.svg'\)/);
  assert.ok(!/\.chat-list[^{]*\{[^}]*sarkit/.test(css), 'sohbette sarkıt olmamalı');
  const files = [...css.matchAll(/url\((?!"data:|%23)'?([^')]+)'?\)/g)].map((m) => m[1]);
  assert.ok(files.length > 0);
  for (const f of new Set(files)) {
    assert.match(f, /^kis\/[a-z0-9-]+\.(webp|svg|woff2)$/, `kis.css yalnız themes/kis/ altından dosya istemeli: ${f}`);
    const res = await fetch(`${srv.url}/themes/${f}`);
    assert.equal(res.status, 200, f);
  }
  // Kartopu sahnesi kendi içinde oynar; hareketi azalt ayarında durgun kopya gelir (onda animasyon yok)
  assert.match(css, /\.player-wrap \.player-empty::after \{[^}]*url\('kis\/kartopu\.svg'\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.player-wrap \.player-empty::after \{ background-image: url\('kis\/kartopu-durgun\.svg'\); \}/);
  const still = fs.readFileSync(path.join(ROOT, 'public/themes/kis/kartopu-durgun.svg'), 'utf8');
  assert.ok(!/animation|@keyframes/.test(still), 'durgun sahne oynamamalı');
  assert.match(fs.readFileSync(path.join(ROOT, 'public/themes/kis/kartopu.svg'), 'utf8'), /@keyframes arm-l/);
  const appJs = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
  assert.match(appJs, /THEME_QUICK_EMOJIS = \{ kis: \[[^\]]*'⛄'/);
  assert.match(appJs, /addEventListener\('themechange', renderQuickEmojis\)/);
  assert.equal((await patch('tema-oda', OWNER, { theme: 'kis' })).status, 200);
  assert.equal((await listed('tema-oda')).theme, 'kis');
  assert.equal((await patch('tema-oda', OWNER, { theme: 'gece' })).status, 200);
});

test('tema yetkisi: üye ve başka odanın sahibi 403; sahip ve site yöneticisi 200', async () => {
  const uye = await user('Temauye');
  assert.equal((await join(uye, 'tema-oda')).error, undefined);
  assert.equal((await patch('tema-oda', 'test:Temauye', { theme: 'deneme' })).status, 403);
  assert.equal((await patch('tema-oda', OTHER, { theme: 'deneme' })).status, 403);
  assert.equal((await listed('tema-oda')).theme, 'gece', 'reddedilen istek temayı değiştirmemeli');
  const r = await patch('tema-oda', OWNER, { theme: 'deneme' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.room.theme, 'deneme');
  const a = await patch('tema-oda', ADMIN, { theme: 'gece' });
  assert.equal(a.status, 200, JSON.stringify(a.json));
  assert.equal((await listed('tema-oda')).theme, 'gece');
});

test('bilinmeyen tema 400 ve değişmez; tür hatası da 400', async () => {
  for (const theme of ['yok-tema', 'Deneme', '', 7, null]) {
    const r = await patch('tema-oda', OWNER, { theme });
    assert.equal(r.status, 400, `${JSON.stringify(theme)} → ${r.status}`);
  }
  assert.equal((await listed('tema-oda')).theme, 'gece');
  const req = await http(srv.url, 'POST', '/rooms', { token: ADMIN, body: { name: 'Temasiz Oda', theme: 'yok-tema' } });
  assert.equal(req.status, 400);
});

test('tema değişince odadaki herkes room:theme alır, başka odadakiler almaz; listedekiler yeni temayı görür', async () => {
  const sahip = await user('Temasahip');
  const uye = await user('Temauye2');
  const baska = await user('Temabaska');
  const lobi = await user('Temalobi');
  assert.equal((await join(sahip, 'tema-oda')).error, undefined);
  assert.equal((await join(uye, 'tema-oda')).error, undefined);
  assert.equal((await join(baska, 'diger-oda')).error, undefined);
  assert.ok((await ack(lobi, 'hello', { token: lobi.token })).rooms);
  const got = [next(sahip, 'room:theme'), next(uye, 'room:theme')];
  const none = silent(baska, 'room:theme');
  const lobbyRooms = new Promise((resolve) => lobi.on('rooms', ({ rooms }) => {
    const r = rooms.find((x) => x.id === 'tema-oda');
    if (r?.theme === 'deneme') resolve(r);
  }));
  assert.equal((await patch('tema-oda', OWNER, { theme: 'deneme' })).status, 200);
  for (const g of await Promise.all(got)) assert.deepEqual(g, { id: 'tema-oda', theme: 'deneme' });
  await none;
  assert.equal((await lobbyRooms).theme, 'deneme');
  // Yeni giren odanın temasını join cevabında alır
  const yeni = await user('Temayeni');
  assert.equal((await join(yeni, 'tema-oda')).room.theme, 'deneme');
  assert.equal((await patch('tema-oda', OWNER, { theme: 'gece' })).status, 200);
});

test('birleşik odada ev sahibinin teması herkese gider; misafir odanın teması değişince kimseye gitmez, ayrılınca uygulanır', async () => {
  const host = await user('Temasahip');
  const guestOwner = await user('Temabaska');
  const guest = await user('Temamisafir');
  assert.equal((await join(host, 'tema-oda')).error, undefined);
  assert.equal((await join(guestOwner, 'diger-oda')).error, undefined);
  assert.equal((await join(guest, 'diger-oda')).error, undefined);
  // tema-oda (ev sahibi) birleşme ister, diger-oda sahibi kabul eder: diger-oda'dakiler tema-oda'ya taşınır
  const incoming = next(guestOwner, 'merge:incoming');
  assert.equal((await ack(host, 'merge:request', { from: 'tema-oda', to: 'diger-oda' })).error, undefined);
  const inc = await incoming;
  const moved = next(guest, 'room:moved');
  assert.equal((await ack(guestOwner, 'merge:answer', { id: inc.id, accept: true })).error, undefined);
  const m = await moved;
  assert.equal(m.room.id, 'tema-oda');
  assert.equal(m.room.theme, 'gece');

  const toGuest = next(guest, 'room:theme');
  assert.equal((await patch('tema-oda', OWNER, { theme: 'deneme' })).status, 200);
  assert.deepEqual(await toGuest, { id: 'tema-oda', theme: 'deneme' });

  const none = silent(guest, 'room:theme');
  assert.equal((await patch('diger-oda', OTHER, { theme: 'deneme' })).status, 200);
  await none;
  assert.equal((await patch('diger-oda', OTHER, { theme: 'gece' })).status, 200);

  // Ayrılınca misafirler kendi odalarına, kendi temalarıyla döner
  const back = next(guest, 'room:moved');
  assert.equal((await ack(host, 'merge:split', { room: 'tema-oda' })).error, undefined);
  const b = await back;
  assert.equal(b.room.id, 'diger-oda');
  assert.equal(b.room.theme, 'gece');
  assert.equal((await patch('tema-oda', OWNER, { theme: 'gece' })).status, 200);
});

// Değişken sözleşmesi: base.css'teki :where(:root) yedekleri sözleşmenin tam listesidir; her tema dosyası
// (public/themes/*.css ve denemelik tema) :root üstünde tam olarak bu değişkenleri tanımlar.
test('her tema dosyası sözleşmedeki değişkenlerin hepsini tanımlar, fazlası yok', () => {
  const vars = (css) => new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  const base = fs.readFileSync(path.join(ROOT, 'public/css/base.css'), 'utf8');
  const start = base.indexOf(':where(:root) {');
  assert.ok(start >= 0, 'base.css sözleşme bloğu bulunamadı');
  const contract = [...vars(base.slice(start, base.indexOf('}', start)))].sort();
  assert.ok(contract.includes('--accent-2') && contract.length > 30, contract.join(' '));
  const files = [
    ...fs.readdirSync(path.join(ROOT, 'public/themes')).filter((f) => f.endsWith('.css')).map((f) => `public/themes/${f}`),
    'test/tools/themes/deneme.css',
  ];
  for (const f of files) {
    const css = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.deepEqual([...vars(css)].sort(), contract, f);
  }
});
