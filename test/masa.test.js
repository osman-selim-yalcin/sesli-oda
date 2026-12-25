// Masa (Serbest masa) sunucu bağlayıcısı: kilit, kişiye özel görünüm, yönetim, hız sınırı, resim.
require('./preload');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, client, ack, http, next } = require('./helpers');

let srv;
const ADMIN = 'test:osyalcin';
const sockets = [];
const KILIT_HATA = 'Masa kilitli; yalnız oda sahibi değiştirebilir.';
const TUTULU = 'Bu parçayı başkası tutuyor.';
// Geçerli en küçük PNG (imza + IHDR/IDAT/IEND).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

before(async () => {
  srv = await startServer({ env: { REJOIN_GRACE_MS: '200', MASA_UPLOAD_COOLDOWN_MS: '0' } });
  const r = await http(srv.url, 'POST', '/auth/register', { body: { name: 'Msahip', password: 'hesap-sifre' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
});
after(async () => {
  for (const s of sockets) s.close();
  await srv?.stop();
});

let seq = 0;
async function oda(owner = 'Msahip') {
  const r = await http(srv.url, 'POST', '/rooms', { token: ADMIN, body: { name: `Masa ${++seq}`, owner } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.room.id;
}
async function girdi(id, name) {
  const s = await client(srv.url, name);
  sockets.push(s);
  const r = await ack(s, 'join', { token: s.token, clientId: name + seq, room: id });
  assert.equal(r.error, undefined, JSON.stringify(r));
  return s;
}
// İki kişi aynı odada, masayı açmış.
async function ikili() {
  const id = await oda();
  const ali = await girdi(id, 'Ali');
  const veli = await girdi(id, 'Veli');
  const a = await ack(ali, 'masa:ac');
  const v = await ack(veli, 'masa:ac');
  return { id, ali, veli, a, v };
}
const sessiz = (s, event, ms = 300) => new Promise((resolve, reject) => {
  const on = (d) => { clearTimeout(t); s.off(event, on); reject(new Error(`beklenmeyen ${event}: ${JSON.stringify(d)}`)); };
  const t = setTimeout(() => { s.off(event, on); resolve(); }, ms);
  s.on(event, on);
});
// Koşulu sağlayan ilk olayı bekler (öteki soketin eski yayınları araya girebilir).
const until = (s, event, ok, ms = 3000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => { s.off(event, on); reject(new Error(`${event} gelmedi`)); }, ms);
  function on(d) { if (ok(d)) { clearTimeout(t); s.off(event, on); resolve(d); } }
  s.on(event, on);
});
const bul = (view, id) => view.bilesenler.find((b) => b.id === id);

test('masa:ac iki kişiye aynı listeyi, kapalı kartları kod: null ile verir', async () => {
  const { ali, veli, a, v } = await ikili();
  assert.deepEqual(a.durum.bilesenler, []);
  assert.deepEqual(a.tutulan, {});
  assert.deepEqual((await ack(veli, 'masa:ac')).durum, v.durum); // yeniden açmak zararsız
  const e0 = await ack(ali, 'masa:islem', { tur: 'cek', id: (await ack(ali, 'masa:ekle', { tur: 'deste' })).id, hedef: { x: 10, z: 10 } });
  assert.equal(e0.idler.length, 1);
  const e = { id: e0.idler[0] };
  const A = (await ack(ali, 'masa:ac')).durum;
  const V = (await ack(veli, 'masa:ac')).durum;
  assert.deepEqual(A.bilesenler, V.bilesenler);
  assert.equal(bul(A, e.id).kod, null);
  assert.equal(bul(A, e.id).acik, false);
});

test('ekle deste: öteki kişi masa:durum alır, adet 52', async () => {
  const { ali, veli } = await ikili();
  const got = until(veli, 'masa:durum', (x) => x.bilesenler.length > 0);
  const r = await ack(ali, 'masa:ekle', { tur: 'deste' });
  assert.ok(r.id, JSON.stringify(r));
  const d = await got;
  assert.equal(bul(d, r.id).adet, 52);
  assert.equal(bul(d, r.id).ust, null);
  assert.ok(d.surum > 0);
});

test('aynı kartı aynı anda tutan ikiden yalnız biri alır', async () => {
  const { ali, veli } = await ikili();
  const { id } = await ack(ali, 'masa:ekle', { tur: 'zar' });
  const sonuc = await Promise.all([ack(ali, 'masa:tut', { id }), ack(veli, 'masa:tut', { id })]);
  const hatalar = sonuc.filter((r) => r.error);
  assert.equal(hatalar.length, 1, JSON.stringify(sonuc));
  assert.equal(hatalar[0].error, TUTULU);
  assert.equal(sonuc.filter((r) => !r.error).length, 1);
  // Başkasının tuttuğuna işlem de yapılamaz.
  const tutan = sonuc[0].error ? veli : ali;
  const yok = sonuc[0].error ? ali : veli;
  assert.deepEqual(await ack(yok, 'masa:islem', { tur: 'zar', id }), { error: TUTULU });
  assert.deepEqual(await ack(yok, 'masa:birak', { id, x: 0, z: 0 }), { error: TUTULU });
  assert.deepEqual(await ack(tutan, 'masa:birak', { id, x: 5, z: 5 }), {});
  assert.deepEqual(await ack(yok, 'masa:tut', { id }), {});
});

test('vazgeçme (iptal): parça tutulduğu yere döner, yanındaki desteye girmez', async () => {
  const { ali, veli } = await ikili();
  const { id: deste } = await ack(ali, 'masa:ekle', { tur: 'deste', x: 0, z: 0 });
  const { idler: [id] } = await ack(ali, 'masa:islem', { tur: 'cek', id: deste, hedef: { x: 3, z: 0 } });
  await ack(ali, 'masa:tut', { id });
  const tasindi = next(veli, 'masa:tasindi');
  ali.emit('masa:tasi', { id, x: 40, z: 20 });
  await tasindi;
  const d = until(veli, 'masa:durum', (x) => bul(x, id)?.x === 3);
  assert.deepEqual(await ack(ali, 'masa:birak', { id, iptal: true }), {});
  assert.equal(bul(await d, id).z, 0);
  assert.equal(bul(await d, deste).adet, 51);
  // Bilerek bırakınca desteye girer.
  await ack(ali, 'masa:tut', { id });
  assert.deepEqual(await ack(ali, 'masa:birak', { id, x: 3, z: 0 }), { birlesti: deste });
});

test('hız sınırı dolsa da tutulan parça bırakılır (kilitli kalmaz)', async () => {
  const { ali, veli } = await ikili();
  const { id } = await ack(ali, 'masa:ekle', { tur: 'pul', renk: 1 });
  await ack(ali, 'masa:tut', { id });
  const sonuc = await Promise.all(Array.from({ length: 12 }, () => ack(ali, 'masa:islem', { tur: 'cevir', id: 'yok' })));
  assert.ok(sonuc.some((r) => r.error === 'Biraz bekle, çok hızlı.'));
  assert.deepEqual(await ack(ali, 'masa:birak', { id, x: 1, z: 1 }), {});
  assert.deepEqual(await ack(veli, 'masa:tut', { id }), {});
});

test('tahta: türü metin olmayan resim ve geçersiz konum reddedilir', async () => {
  const { ali } = await ikili();
  for (const type of [['image/png'], { toString: 1 }, null, 5]) {
    assert.match((await ack(ali, 'masa:ekle', { tur: 'tahta', data: PNG, type })).error, /Bu resim eklenemedi/);
  }
  assert.deepEqual(await ack(ali, 'masa:ekle', { tur: 'tahta', data: PNG, type: 'image/png', x: 'kotu', z: 0 }), { error: 'Geçersiz konum.' });
});

test('masa:tasi kilitsiz yayılmaz; kilitliyken yalnız ötekine gider', async () => {
  const { ali, veli } = await ikili();
  const { id } = await ack(ali, 'masa:ekle', { tur: 'pul', renk: 1 });
  ali.emit('masa:tasi', { id, x: 20, z: 5 });
  await sessiz(veli, 'masa:tasindi');
  const tut = next(veli, 'masa:tutuldu');
  await ack(ali, 'masa:tut', { id });
  assert.deepEqual(await tut, { id, by: 'Ali' });
  const got = next(veli, 'masa:tasindi');
  const own = sessiz(ali, 'masa:tasindi');
  ali.emit('masa:tasi', { id, x: 30, z: 7 });
  assert.deepEqual(await got, { id, x: 30, z: 7, by: 'Ali' });
  await own;
  // Kilit sahibi olmayan taşıyamaz.
  const bos = sessiz(ali, 'masa:tasindi');
  veli.emit('masa:tasi', { id, x: -50, z: 0 });
  await bos;
});

test('cek el: çeken kodu görür, öteki null; eli tek bileşen olarak görür', async () => {
  const { ali, veli } = await ikili();
  const { id } = await ack(ali, 'masa:ekle', { tur: 'deste' });
  const aD = until(ali, 'masa:durum', (d) => d.bilesenler.some((b) => b.tur === 'kart'));
  const vD = until(veli, 'masa:durum', (d) => d.bilesenler.some((b) => b.tur === 'el'));
  const r0 = await ack(ali, 'masa:islem', { tur: 'cek', id, hedef: 'el' });
  assert.equal(r0.idler?.length, 1, JSON.stringify(r0));
  const r = { id: r0.idler[0] };
  const [a, v] = [await aD, await vD];
  assert.ok(bul(a, r.id).kod);
  assert.equal(bul(a, r.id).sahip, 'Ali');
  assert.equal(bul(v, r.id), undefined);
  assert.deepEqual(bul(v, 'el:Ali'), { id: 'el:Ali', tur: 'el', sahip: 'Ali', adet: 1 });
  assert.ok(!JSON.stringify(v).includes('"kod":{'), 'başkasının kartı sızdı');
  // Başkasının eline işlem "bulunamadı" olur.
  assert.deepEqual(await ack(veli, 'masa:tut', { id: 'el:Ali' }), { error: 'Bu parça bulunamadı.' });
  assert.deepEqual(await ack(veli, 'masa:islem', { tur: 'sil', id: r.id }), { error: 'Bu parça bulunamadı.' });
});

test('tutarken soketi kapanınca kilit düşer', async () => {
  const { ali, veli } = await ikili();
  const z = await ack(ali, 'masa:ekle', { tur: 'zar' });
  await ack(ali, 'masa:tut', { id: z.id });
  const du = next(veli, 'masa:tutuldu');
  await new Promise((r) => { ali.once('disconnect', r); ali.close(); });
  assert.deepEqual(await du, { id: z.id, by: null });
});

test('eski soketin yerine aynı clientId ile yenisi girince kilit hemen düşer', async () => {
  const id = await oda();
  const eski = await client(srv.url, 'Ali');
  sockets.push(eski);
  assert.equal((await ack(eski, 'join', { token: eski.token, clientId: 'ali-sabit', room: id })).error, undefined);
  const veli = await girdi(id, 'Veli');
  await ack(eski, 'masa:ac');
  await ack(veli, 'masa:ac');
  const z = await ack(eski, 'masa:ekle', { tur: 'zar' });
  await ack(eski, 'masa:tut', { id: z.id });
  const du = next(veli, 'masa:tutuldu');
  const yeni = await client(srv.url, 'Ali');
  sockets.push(yeni);
  const r = await ack(yeni, 'join', { token: yeni.token, clientId: 'ali-sabit', room: id });
  assert.equal(r.error, undefined, JSON.stringify(r));
  assert.deepEqual(await du, { id: z.id, by: null });
  await ack(yeni, 'masa:ac');
  assert.deepEqual(await ack(yeni, 'masa:tut', { id: z.id }), {});
});

test('kilitli masada tutan üyenin bırakması KILITLI hatası alır, parça yerinde kalır', async () => {
  const id = await oda('Msahip');
  const uye = await girdi(id, 'Uye');
  const sahip = await girdi(id, 'Msahip');
  await ack(uye, 'masa:ac');
  await ack(sahip, 'masa:ac');
  const z = await ack(uye, 'masa:ekle', { tur: 'pul', renk: 3, x: 10, z: 10 });
  assert.deepEqual(await ack(uye, 'masa:tut', { id: z.id }), {});
  const du = until(sahip, 'masa:tutuldu', (d) => d.by === null);
  assert.deepEqual(await ack(sahip, 'masa:yonet', { tur: 'kilit', acik: true }), {});
  assert.deepEqual(await du, { id: z.id, by: null }); // üyenin tutuşu kilitlenirken düştü
  assert.deepEqual(await ack(uye, 'masa:birak', { id: z.id, x: -40, z: -40 }), { error: KILIT_HATA });
  uye.emit('masa:tasi', { id: z.id, x: -40, z: -40 });
  const b = bul((await ack(sahip, 'masa:ac')).durum, z.id);
  assert.deepEqual([b.x, b.z], [10, 10]);
});

test('oda değiştiren kişi eski masanın masa:durum\'unu almaz (gerçek sunucu)', async () => {
  const A = await oda();
  const B = await oda();
  const ali = await girdi(A, 'Ali');
  const veli = await girdi(A, 'Veli');
  await ack(ali, 'masa:ac');
  await ack(veli, 'masa:ac');
  // Aynı hesap başka odaya girince eski soket odadan çıkarılır (yeni soket B'ye girer).
  const yeni = await client(srv.url, 'Ali');
  sockets.push(yeni);
  const kicked = next(ali, 'kicked');
  assert.equal((await ack(yeni, 'join', { token: yeni.token, clientId: 'ali-b', room: B })).error, undefined);
  await kicked;
  const a1 = sessiz(ali, 'masa:durum', 500);
  const a2 = sessiz(yeni, 'masa:durum', 500);
  assert.ok((await ack(veli, 'masa:ekle', { tur: 'zar' })).id);
  await a1;
  await a2;
});

test('left(): odadan çıkan soket kanaldan ve kilitlerden düşer, masa:durum almaz', async () => {
  const gonderilen = [];
  const bagli = new Map();
  const mk = (sid, ad) => {
    const handlers = {};
    const sock = {
      id: sid, data: {}, handlers,
      on: (e, f) => { handlers[e] = f; }, join() {}, leave() {},
      emit: (e, d) => gonderilen.push([sid, e, d]),
      to: () => ({ emit: () => {}, volatile: { emit: () => {} } }),
    };
    bagli.set(sid, sock);
    return { sock, ad };
  };
  const users = new Map([['s1', { name: 'Ali' }], ['s2', { name: 'Veli' }]]);
  const io = { to: () => ({ emit: (e, d) => gonderilen.push(['kanal', e, d]) }), sockets: { sockets: bagli } };
  const masa = require('../games/masa').create({
    io, getRoom: () => ({ users }), store: { save() {} }, keepImage: () => null, forgetImage() {}, canManage: () => false,
  });
  const a = mk('s1', 'Ali').sock;
  const v = mk('s2', 'Veli').sock;
  masa.bind(a, () => 'oda');
  masa.bind(v, () => 'oda');
  const call = (s, e, m) => new Promise((r) => s.handlers[e](m, r));
  await call(a, 'masa:ac');
  await call(v, 'masa:ac');
  const { id } = await call(a, 'masa:ekle', { tur: 'zar' });
  assert.deepEqual(await call(a, 'masa:tut', { id }), {});
  masa.left(a);
  // Yayın soket başına gider (perdeli masada uyuyanlara gitmesin diye); kalan soket kilidin düştüğünü öğrenir.
  assert.ok(gonderilen.some(([sid, e, d]) => sid === 's2' && e === 'masa:tutuldu' && d.id === id && d.by === null));
  gonderilen.length = 0;
  await call(v, 'masa:ekle', { tur: 'pul', renk: 1 });
  assert.ok(gonderilen.some(([sid, e]) => sid === 's2' && e === 'masa:durum'));
  assert.ok(!gonderilen.some(([sid, e]) => sid === 's1' && e === 'masa:durum'), 'çıkan soket durum aldı');
});

test('yenileme payı dolunca ayrılanın eli ortada kapalı desteye döner', async () => {
  const { ali, veli } = await ikili();
  const { id } = await ack(ali, 'masa:ekle', { tur: 'deste' });
  await ack(ali, 'masa:islem', { tur: 'dagit', id, kisiler: ['Ali'], n: 3 });
  const dagitimdan = (await ack(veli, 'masa:ac')).durum;
  assert.equal(bul(dagitimdan, 'el:Ali').adet, 3);
  const du = until(veli, 'masa:durum', (x) => !x.bilesenler.some((b) => b.tur === 'el'), 4000);
  ali.close();
  const d = await du;
  assert.equal(bul(d, 'el:Ali'), undefined);
  const yeni = d.bilesenler.find((b) => b.tur === 'deste' && b.adet === 3);
  assert.ok(yeni, JSON.stringify(d));
  assert.equal(yeni.acik, false);
  assert.equal(yeni.ust, null);
});

test('kilit: üye yönetemez; sahip kilitleyince üye ekleyemez', async () => {
  const id = await oda('Msahip');
  const uye = await girdi(id, 'Uye');
  const sahip = await girdi(id, 'Msahip');
  await ack(uye, 'masa:ac');
  await ack(sahip, 'masa:ac');
  assert.deepEqual(await ack(uye, 'masa:yonet', { tur: 'kilit', acik: true }), { error: 'Bunu yalnız oda sahibi yapabilir.' });
  assert.deepEqual(await ack(uye, 'masa:yonet', { tur: 'temizle' }), { error: 'Bunu yalnız oda sahibi yapabilir.' });
  assert.ok((await ack(uye, 'masa:ekle', { tur: 'zar' })).id);
  const got = until(uye, 'masa:durum', (x) => x.kilit);
  assert.deepEqual(await ack(sahip, 'masa:yonet', { tur: 'kilit', acik: true }), {});
  assert.equal((await got).kilit, true);
  assert.deepEqual(await ack(uye, 'masa:ekle', { tur: 'zar' }), { error: KILIT_HATA });
  assert.ok((await ack(sahip, 'masa:ekle', { tur: 'zar' })).id);
  const bosalt = await ack(sahip, 'masa:yonet', { tur: 'temizle' });
  assert.deepEqual(bosalt, {});
  assert.deepEqual((await ack(uye, 'masa:ac')).durum.bilesenler, []);
});

test('hız sınırı: art arda 15 işlemde en az biri reddedilir', async () => {
  const { ali } = await ikili();
  const { id } = await ack(ali, 'masa:ekle', { tur: 'deste' });
  const sonuc = await Promise.all(Array.from({ length: 15 }, () => ack(ali, 'masa:islem', { tur: 'cevir', id })));
  assert.ok(sonuc.some((r) => r.error === 'Biraz bekle, çok hızlı.'), JSON.stringify(sonuc));
});

test('zar saniyede bir', async () => {
  const { ali } = await ikili();
  const { id } = await ack(ali, 'masa:ekle', { tur: 'zar' });
  const a = await ack(ali, 'masa:islem', { tur: 'zar', id });
  assert.ok(a.deger >= 1 && a.deger <= 6, JSON.stringify(a));
  assert.deepEqual(await ack(ali, 'masa:islem', { tur: 'zar', id }), { error: 'Biraz bekle, çok hızlı.' });
});

test('bozuk girdi çökertmez, bulunamadı döner', async () => {
  const { ali } = await ikili();
  for (const bozuk of [null, [], 'x', { tur: 'cevir', id: 5 }, { tur: 'cevir', id: ['b1'] }, { tur: 'yok', id: 'b1' }]) {
    const r = await ack(ali, 'masa:islem', bozuk);
    assert.equal(r.error, 'Bu parça bulunamadı.', JSON.stringify(bozuk));
  }
  assert.equal((await ack(ali, 'masa:tut', null)).error, 'Bu parça bulunamadı.');
  assert.equal((await ack(ali, 'masa:ekle', null)).error, 'Geçersiz parça.');
  assert.equal((await ack(ali, 'masa:islem', { tur: 'dagit', id: 'b1', kisiler: ['Hayalet'], n: 1 })).error, 'Geçersiz oyuncu listesi.');
  ali.emit('masa:tasi', null);
  ali.emit('masa:kapat');
  assert.equal((await ack(ali, 'masa:ekle', { tur: 'zar' })).error, 'Masa açık değil.');
});

test('tahta resmi: PNG kabul edilir ve sunulur; sahte PNG reddedilir', async () => {
  const { ali, veli } = await ikili();
  const got = until(veli, 'masa:durum', (x) => x.bilesenler.length > 0);
  const r = await ack(ali, 'masa:ekle', { tur: 'tahta', data: PNG, type: 'image/png' });
  assert.ok(r.id, JSON.stringify(r));
  const t = bul(await got, r.id);
  assert.match(t.resim, /^card-img\/[\w-]{36}$/);
  const res = await fetch(`${srv.url}/${t.resim}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  const msg = 'Bu resim eklenemedi (desteklenmeyen tür ya da çok büyük).';
  assert.deepEqual(await ack(ali, 'masa:ekle', { tur: 'tahta', data: Buffer.from('bu bir resim degil'), type: 'image/png' }), { error: msg });
  assert.deepEqual(await ack(ali, 'masa:ekle', { tur: 'tahta', data: Buffer.alloc(3 * 1024 * 1024 + 1, 1), type: 'image/png' }), { error: msg });
  // Silinince resim gider.
  assert.deepEqual(await ack(ali, 'masa:islem', { tur: 'sil', id: r.id }), {});
  assert.equal((await fetch(`${srv.url}/${t.resim}`)).status, 404);
});

test('resim türü Object.prototype adlarıyla (constructor, toString) kabul edilmez', async () => {
  const { ali } = await ikili();
  const msg = 'Bu resim eklenemedi (desteklenmeyen tür ya da çok büyük).';
  for (const type of ['constructor', 'toString', 'valueOf', 'toLocaleString', '__proto__']) {
    assert.deepEqual(await ack(ali, 'masa:ekle', { tur: 'tahta', data: Buffer.from('kotu bayt'), type }), { error: msg }, type);
  }
});

test('tahta yükleme aralığı: ikincisi bekletilir', async () => {
  const kendi = await startServer({ env: { REJOIN_GRACE_MS: '200', MASA_UPLOAD_COOLDOWN_MS: '1500' } });
  const s = await client(kendi.url, 'Yukleyen');
  try {
    assert.equal((await http(kendi.url, 'POST', '/auth/register', { body: { name: 'Msahip', password: 'hesap-sifre' } })).status, 200);
    const r = await http(kendi.url, 'POST', '/rooms', { token: ADMIN, body: { name: 'Masa yukleme', owner: 'Msahip' } });
    const j = await ack(s, 'join', { token: s.token, clientId: 'yukleyen1', room: r.json.room.id });
    assert.equal(j.error, undefined, JSON.stringify(j));
    await ack(s, 'masa:ac');
    assert.ok((await ack(s, 'masa:ekle', { tur: 'tahta', data: PNG, type: 'image/png' })).id);
    assert.deepEqual(await ack(s, 'masa:ekle', { tur: 'tahta', data: PNG, type: 'image/png' }), { error: 'Biraz bekle, çok hızlı yüklüyorsun.' });
    await new Promise((r2) => setTimeout(r2, 1600));
    assert.ok((await ack(s, 'masa:ekle', { tur: 'tahta', data: PNG, type: 'image/png' })).id);
  } finally {
    s.close();
    await kendi.stop();
  }
});

test('20 tahtada yükleme resim saklanmadan reddedilir', async () => {
  const { ali, veli } = await ikili();
  let son;
  for (let i = 0; i < 20; i++) {
    son = await ack(ali, 'masa:ekle', { tur: 'tahta', data: PNG, type: 'image/png' });
    assert.ok(son.id, JSON.stringify(son));
    if (i % 8 === 7) await new Promise((r) => setTimeout(r, 1100)); // masa hız sınırı
  }
  const durum = (await ack(veli, 'masa:ac')).durum;
  const resimler = durum.bilesenler.filter((b) => b.tur === 'tahta').map((b) => b.resim);
  assert.equal(resimler.length, 20);
  const once = await Promise.all(resimler.map((r) => fetch(`${srv.url}/${r}`).then((x) => x.status)));
  assert.ok(once.every((x) => x === 200));
  await new Promise((r) => setTimeout(r, 1100));
  const r = await ack(ali, 'masa:ekle', { tur: 'tahta', data: PNG, type: 'image/png' });
  assert.match(r.error, /en fazla 20 resim/);
  const sonra = (await ack(veli, 'masa:ac')).durum.bilesenler.filter((b) => b.tur === 'tahta');
  assert.equal(sonra.length, 20);
});

test('oda boşalıp düşse de son ayrılanın eli masaya döner', async () => {
  const id = await oda();
  const ali = await girdi(id, 'Ali');
  const veli = await girdi(id, 'Veli');
  await ack(ali, 'masa:ac');
  await ack(veli, 'masa:ac');
  const { id: deste } = await ack(ali, 'masa:ekle', { tur: 'deste' });
  assert.deepEqual(await ack(ali, 'masa:islem', { tur: 'dagit', id: deste, kisiler: ['Ali', 'Veli'], n: 2 }), {});
  await new Promise((r) => { ali.once('disconnect', r); ali.close(); });
  await new Promise((r) => { veli.once('disconnect', r); veli.close(); });
  await new Promise((r) => setTimeout(r, 700)); // yenileme payı (200 ms) doldu, oda düştü
  const veli2 = await girdi(id, 'Veli');
  const d = (await ack(veli2, 'masa:ac')).durum;
  assert.equal(bul(d, 'el:Ali'), undefined, JSON.stringify(d));
  assert.equal(bul(d, 'el:Veli'), undefined);
  const desteler = d.bilesenler.filter((b) => b.tur === 'deste');
  assert.ok(desteler.length >= 1 && desteler.every((b) => b.acik === false), JSON.stringify(d));
});

test('sınır dolu masaya yükleme keepImage çağrılmadan reddedilir (birim)', async () => {
  let saklanan = 0;
  const users = new Map([['s1', { name: 'Ali' }]]);
  const handlers = {};
  const sock = { id: 's1', data: {}, on: (e, f) => { handlers[e] = f; }, join() {}, leave() {}, emit() {} };
  const io = { to: () => ({ emit() {} }), sockets: { sockets: new Map([['s1', sock]]) } };
  const masa = require('../games/masa').create({
    io, getRoom: () => ({ users }), store: { save() {} },
    keepImage: () => { saklanan++; return 'card-img/00000000-0000-4000-8000-000000000000'; }, forgetImage() {}, canManage: () => false,
  });
  masa.bind(sock, () => 'oda');
  const call = (e, m) => new Promise((r) => handlers[e](m, r));
  await call('masa:ac');
  // Yükleme aralığı yüzünden 20 resim art arda eklenemez; masayı doğrudan 20 tahtayla yükle.
  masa.load('oda', require('../games/masa/serbest').encode({
    ...require('../games/masa/serbest').create(),
    items: Array.from({ length: 20 }, (_, i) => ({ id: 'b' + i, tur: 'tahta', resim: 'card-img/00000000-0000-4000-8000-00000000000' + (i % 10), x: 0, z: 0, aci: 0 })),
    seq: 20,
  }));
  const r = await call('masa:ekle', { tur: 'tahta', data: PNG, type: 'image/png' });
  assert.match(r.error, /en fazla 20 resim/);
  assert.equal(saklanan, 0);
});

test('çoklu çek: adet kadar kart ele gelir, başkası yalnız adedi görür; geçersiz adet reddedilir', async () => {
  const { ali, veli } = await ikili();
  const { id } = await ack(ali, 'masa:ekle', { tur: 'deste' });
  const vD = until(veli, 'masa:durum', (d) => bul(d, 'el:Ali')?.adet === 3);
  const r = await ack(ali, 'masa:islem', { tur: 'cek', id, hedef: 'el', adet: 3 });
  assert.equal(r.idler?.length, 3, JSON.stringify(r));
  const v = await vD;
  assert.equal(bul(v, id).adet, 49);
  assert.ok(!JSON.stringify(v).includes('"kod":{'), 'başkasının kartı sızdı');
  for (const adet of [0, 11, 'x']) assert.equal((await ack(ali, 'masa:islem', { tur: 'cek', id, hedef: 'el', adet })).error, 'Kart sayısı 1 ile 10 arasında olmalı.');
  assert.equal((await ack(ali, 'masa:islem', { tur: 'cek', id, hedef: { x: 1, z: 1 }, adet: 2 })).error, 'Masaya tek kart çekilir.');
  assert.equal((await ack(ali, 'masa:islem', { tur: 'cek', id, hedef: { x: 1, z: 1, acik: true, aralik: 9 }, adet: 3 })).idler.length, 3);
});

test('desteyeEkle: tutulan kart desteye girer ve kilidi düşer; başkasının tuttuğu kart ya da deste reddedilir', async () => {
  const { ali, veli } = await ikili();
  const { id: deste } = await ack(ali, 'masa:ekle', { tur: 'deste', x: 0, z: 0 });
  const { idler: [kart] } = await ack(ali, 'masa:islem', { tur: 'cek', id: deste, hedef: { x: 30, z: 30 } });
  const tut = next(veli, 'masa:tutuldu');
  assert.deepEqual(await ack(ali, 'masa:tut', { id: kart }), {});
  assert.deepEqual(await tut, { id: kart, by: 'Ali' });
  // Başkası tutulan karta ya da kendisi tuttuğu desteye eklemeyi deneyemez.
  assert.deepEqual(await ack(veli, 'masa:islem', { tur: 'desteyeEkle', id: kart, desteId: deste }), { error: TUTULU });
  const birak = next(veli, 'masa:tutuldu');
  const vD = until(veli, 'masa:durum', (d) => !bul(d, kart) && bul(d, deste)?.adet === 52);
  assert.deepEqual(await ack(ali, 'masa:islem', { tur: 'desteyeEkle', id: kart, desteId: deste }), {});
  assert.deepEqual(await birak, { id: kart, by: null });
  assert.equal(bul(await vD, deste).adet, 52);
  // Deste başkasında kilitliyken eklenemez.
  const { idler: [k2] } = await ack(ali, 'masa:islem', { tur: 'cek', id: deste, hedef: { x: 30, z: 30 } });
  const { idler: [el] } = await ack(ali, 'masa:islem', { tur: 'cek', id: deste, hedef: 'el' });
  assert.deepEqual(await ack(veli, 'masa:tut', { id: deste }), {});
  assert.deepEqual(await ack(ali, 'masa:islem', { tur: 'desteyeEkle', id: k2, desteId: deste }), { error: TUTULU });
  // Başkasının elindeki kart ve olmayan hedef bulunamadı.
  assert.deepEqual(await ack(veli, 'masa:islem', { tur: 'desteyeEkle', id: el, desteId: deste }), { error: 'Bu parça bulunamadı.' });
  assert.deepEqual(await ack(ali, 'masa:islem', { tur: 'desteyeEkle', id: k2, desteId: 'b999' }), { error: 'Bu parça bulunamadı.' });
});

test('zarlar: bütün zarlar tek işlemde atılır, toplam döner; hız sınırı tek sayılır; çoklu zar ekle', async () => {
  const { ali, veli } = await ikili();
  const e = await ack(ali, 'masa:ekle', { tur: 'zar', adet: 3 });
  assert.equal(e.idler?.length, 3, JSON.stringify(e));
  assert.equal((await ack(ali, 'masa:ekle', { tur: 'zar', adet: 7 })).error, 'Zar sayısı 1 ile 6 arasında olmalı.');
  // Başkasının tuttuğu zar atılmaz.
  assert.deepEqual(await ack(veli, 'masa:tut', { id: e.idler[0] }), {});
  const r = await ack(ali, 'masa:islem', { tur: 'zarlar' });
  assert.equal(r.degerler?.length, 2, JSON.stringify(r));
  assert.deepEqual(r.degerler.map((z) => z.id), e.idler.slice(1));
  assert.equal(r.toplam, r.degerler[0].deger + r.degerler[1].deger);
  assert.ok(r.degerler.every((z) => z.deger >= 1 && z.deger <= 6));
  // Tek atış sayılır: hemen ardından tek zar da, toplu atış da beklemeli.
  assert.deepEqual(await ack(ali, 'masa:islem', { tur: 'zar', id: e.idler[1] }), { error: 'Biraz bekle, çok hızlı.' });
  assert.deepEqual(await ack(ali, 'masa:islem', { tur: 'zarlar' }), { error: 'Biraz bekle, çok hızlı.' });
  // Zar olmayan masada hata.
  const { ali: b } = await ikili();
  assert.deepEqual(await ack(b, 'masa:islem', { tur: 'zarlar' }), { error: 'Masada zar yok.' });
});

test('kilitli masada yönetici olmayan desteyeEkle ve zarlar yapamaz', async () => {
  const id = await oda();
  const sahip = await girdi(id, 'Msahip');
  const uye = await girdi(id, 'Uye');
  await ack(sahip, 'masa:ac'); await ack(uye, 'masa:ac');
  await ack(sahip, 'masa:ekle', { tur: 'zar' });
  await ack(sahip, 'masa:yonet', { tur: 'kilit', acik: true });
  assert.deepEqual(await ack(uye, 'masa:islem', { tur: 'zarlar' }), { error: KILIT_HATA });
  assert.deepEqual(await ack(uye, 'masa:islem', { tur: 'desteyeEkle', id: 'b1', desteId: 'b2' }), { error: KILIT_HATA });
});

test('renkler: masaya oturana ayrı renk; yeni gelen ötekilere yayılır; kapatıp açınca aynı kalır', async () => {
  const id = await oda();
  const ali = await girdi(id, 'Ali');
  const veli = await girdi(id, 'Veli');
  assert.deepEqual((await ack(ali, 'masa:ac')).durum.renkler, { Ali: 0 });
  const yayildi = until(ali, 'masa:durum', (d) => d.renkler && 'Veli' in d.renkler);
  assert.deepEqual((await ack(veli, 'masa:ac')).durum.renkler, { Ali: 0, Veli: 1 });
  assert.deepEqual((await yayildi).renkler, { Ali: 0, Veli: 1 });
  ali.emit('masa:kapat');
  assert.deepEqual((await ack(ali, 'masa:ac')).durum.renkler, { Ali: 0, Veli: 1 });
});

test('set: oyuncu taşları masası açık olanların renginde (kapatan sayılmaz)', async () => {
  const id = await oda();
  const ali = await girdi(id, 'Ali');
  const veli = await girdi(id, 'Veli');
  const can = await girdi(id, 'Can');
  await ack(ali, 'masa:ac'); await ack(veli, 'masa:ac'); await ack(can, 'masa:ac'); // Ali 0, Veli 1, Can 2
  veli.emit('masa:kapat');
  await new Promise((r) => setTimeout(r, 100));
  const r = await ack(can, 'masa:ekle', { tur: 'set', set: 'magara', kisi: 2 });
  assert.equal(r.error, undefined);
  const d = (await ack(can, 'masa:ac')).durum;
  assert.deepEqual(d.bilesenler.filter((b) => b.tur === 'figur' && b.sekil === 'piyon').map((b) => b.renk), [0, 2]);
});

test('masa:dokundu: yapanın adı ve masadaki parçalar herkese gider; ele çekilen kartın kimliği gitmez', async () => {
  const { ali, veli } = await ikili();
  const bekle = (by, ok) => until(veli, 'masa:dokundu', (m) => m.by === by && ok(m.idler));
  let o = bekle('Ali', () => true);
  const d = (await ack(ali, 'masa:ekle', { tur: 'deste' })).id;
  assert.deepEqual((await o).idler, [d]);
  o = bekle('Ali', () => true);
  await ack(ali, 'masa:islem', { tur: 'karistir', id: d });
  assert.deepEqual((await o).idler, [d]);
  o = bekle('Ali', () => true);
  await ack(ali, 'masa:islem', { tur: 'cek', id: d, hedef: 'el' });
  assert.deepEqual((await o).idler, [d]); // eldeki kartın kimliği yayınlanmaz
  o = bekle('Ali', () => true);
  const c = await ack(ali, 'masa:islem', { tur: 'cek', id: d, hedef: { x: 30, z: 0 } });
  assert.deepEqual((await o).idler, [d, c.idler[0]]);
  // Veli tutup bırakır: çerçeve Veli'nin.
  const a = until(ali, 'masa:dokundu', (m) => m.by === 'Veli');
  assert.deepEqual(await ack(veli, 'masa:tut', { id: c.idler[0] }), {});
  await ack(veli, 'masa:birak', { id: c.idler[0], x: -30, z: 0 });
  assert.deepEqual((await a).idler, [c.idler[0]]);
  // Silme ve reddedilen işlem olay üretmez.
  const sus = sessiz(veli, 'masa:dokundu');
  await ack(ali, 'masa:islem', { tur: 'sil', id: c.idler[0] });
  await ack(ali, 'masa:islem', { tur: 'karistir', id: 'b999' });
  await sus;
});

test('renkAta (birim): boş en küçük sıra, kalıcılık, kapalının sırası devralınır, taşarsa döner', () => {
  const { renkAta } = require('../games/masa');
  const h = new Map();
  assert.equal(renkAta(h, new Set(), 'A', 3), 0);
  assert.equal(renkAta(h, new Set(['A']), 'B', 3), 1);
  assert.equal(renkAta(h, new Set(['A', 'B']), 'A', 3), 0); // aynı ad aynı renk
  h.delete('A');
  assert.equal(renkAta(h, new Set(['B']), 'C', 3), 0); // boşalan en küçük sıra
  assert.equal(renkAta(h, new Set(['B', 'C']), 'D', 3), 2);
  // hepsi dolu: masası kapalı olanın (B) sırası devralınır
  assert.equal(renkAta(h, new Set(['C', 'D']), 'E', 3), 1);
  assert.equal(h.has('B'), false);
  // hepsi dolu ve açık: sıra döner, yine de bir renk verilir
  const r = renkAta(h, new Set(['C', 'D', 'E']), 'F', 3);
  assert.ok(Number.isInteger(r) && r >= 0 && r < 3);
});

test('dokunulan (birim): işleme göre çerçevelenecek parçalar', () => {
  const { dokunulan } = require('../games/masa');
  assert.deepEqual(dokunulan({ tur: 'zar', id: 'z' }, {}), ['z']);
  assert.deepEqual(dokunulan({ tur: 'cek', id: 'd', hedef: 'el' }, { idler: ['k1', 'k2'] }), ['d']);
  assert.deepEqual(dokunulan({ tur: 'cek', id: 'd', hedef: { x: 0, z: 0 } }, { idler: ['k1'] }), ['d', 'k1']);
  assert.deepEqual(dokunulan({ tur: 'masayaKoy', id: 'eski' }, { id: 'yeni' }), ['yeni']);
  assert.deepEqual(dokunulan({ tur: 'desteyeEkle', id: 'k', desteId: 'd' }, {}), ['d']);
  assert.deepEqual(dokunulan({ tur: 'zarlar' }, { degerler: [{ id: 'z1', deger: 3 }, { id: 'z2', deger: 5 }] }), ['z1', 'z2']);
  assert.deepEqual(dokunulan({ tur: 'elineAl', id: 'k' }, {}), []);
  assert.deepEqual(dokunulan({ tur: 'sil', id: 'k' }, {}), []);
});

// ---------- Çoklu seçim: birlikte tutma, taşıma, bırakma ----------
test('grup: birlikte tutulur, taşınır ve olduğu gibi bırakılır (desteye girmez); başkası tutamaz', async () => {
  const { ali, veli } = await ikili();
  const { id: deste } = await ack(ali, 'masa:ekle', { tur: 'deste', x: 0, z: 0 });
  const { id: p1 } = await ack(ali, 'masa:ekle', { tur: 'pul', renk: 1, x: 20, z: 0 });
  const { idler: [k] } = await ack(ali, 'masa:islem', { tur: 'cek', id: deste, hedef: { x: 30, z: 0 } });
  const tutuldu = until(veli, 'masa:tutuldu', (m) => m.id === k && m.by === 'Ali');
  assert.deepEqual(await ack(ali, 'masa:tut', { idler: [p1, k] }), {});
  await tutuldu;
  assert.equal((await ack(veli, 'masa:tut', { id: k })).error, TUTULU);
  assert.equal((await ack(veli, 'masa:tut', { idler: [deste, p1] })).error, TUTULU); // hep birden ya da hiç
  assert.deepEqual(await ack(veli, 'masa:tut', { id: deste }), {}); // deste tutulmadı kaldı
  const tasindi = until(veli, 'masa:tasindi', (m) => Array.isArray(m.idler));
  ali.emit('masa:tasi', { idler: [{ id: p1, x: 3, z: 5 }, { id: k, x: 13, z: 5 }] });
  assert.deepEqual(await tasindi, { idler: [{ id: p1, x: 3, z: 5 }, { id: k, x: 13, z: 5 }], by: 'Ali' });
  // Kart desteye 1 birim uzaklıkta bırakılsa da desteye girmez: grup olduğu gibi yer değiştirir.
  const d = until(veli, 'masa:durum', (v) => bul(v, k)?.x === 1);
  assert.deepEqual(await ack(veli, 'masa:birak', { id: deste, x: 50, z: 50 }), {});
  assert.deepEqual(await ack(ali, 'masa:birak', { idler: [{ id: p1, x: -9, z: 1 }, { id: k, x: 1, z: 1 }] }), {});
  const v = await d;
  assert.deepEqual([bul(v, p1).x, bul(v, p1).z], [-9, 1]);
  assert.equal(bul(v, deste).adet, 51);
  // Kilitler düştü: başkası tutabilir.
  assert.deepEqual(await ack(veli, 'masa:tut', { id: k }), {});
});

test('grup: vazgeçince hepsi tutulduğu yere döner; geçersiz seçim reddedilir; tutulmayan bırakılamaz', async () => {
  const { ali, veli } = await ikili();
  const { id: a } = await ack(ali, 'masa:ekle', { tur: 'pul', renk: 1, x: 10, z: 0 });
  const { id: b } = await ack(ali, 'masa:ekle', { tur: 'pul', renk: 2, x: 20, z: 0 });
  for (const idler of [[a], [a, a], 'x', [a, 5], []]) assert.equal((await ack(ali, 'masa:tut', { idler })).error, 'Geçersiz seçim.', JSON.stringify(idler));
  assert.equal((await ack(ali, 'masa:tut', { idler: [a, 'yok'] })).error, 'Bu parça bulunamadı.');
  assert.equal((await ack(ali, 'masa:birak', { idler: [{ id: a, x: 0, z: 0 }, { id: b, x: 0, z: 0 }] })).error, 'Bu parçaları tutmuyorsun.');
  await new Promise((r) => setTimeout(r, 1100)); // hız sınırı (saniyede 10 işlem) dolmasın
  assert.deepEqual(await ack(ali, 'masa:tut', { idler: [a, b] }), {});
  const tasindi = until(veli, 'masa:tasindi', (m) => Array.isArray(m.idler) && m.idler.length === 2);
  ali.emit('masa:tasi', { idler: [{ id: a, x: 50, z: 30 }, { id: b, x: 60, z: 30 }] });
  await tasindi;
  const d = until(veli, 'masa:durum', (v) => bul(v, a)?.x === 10 && bul(v, b)?.x === 20);
  assert.deepEqual(await ack(ali, 'masa:birak', { idler: [a, b], iptal: true }), {});
  assert.equal(bul(await d, b).z, 0);
  // Tek parça tutmak eski grup tutuşunu düşürür.
  assert.deepEqual(await ack(ali, 'masa:tut', { idler: [a, b] }), {});
  assert.deepEqual(await ack(ali, 'masa:tut', { id: a }), {});
  assert.deepEqual(await ack(veli, 'masa:tut', { id: b }), {});
});
