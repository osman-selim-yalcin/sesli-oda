// Serbest masa modeli (saf): bileşen ekleme, sınırlar, kırpma ve kişiye özel görünüm.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const S = require('../games/masa/serbest');
const seeded = (s) => () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);

test('serbest: 52 ve 54 kartlık deste karışık eklenir, kartlar görünümde yok', () => {
  const st = S.create();
  const { id } = S.ekle(st, 'Ali', { tur: 'deste' }, seeded(1));
  const j = S.ekle(st, 'Ali', { tur: 'deste', joker: true }, seeded(2));
  const v = S.view(st, 'Ali');
  assert.deepEqual(v.bilesenler.map((b) => b.adet), [52, 54]);
  assert.equal(v.bilesenler[0].ust, null);
  assert.ok(!('kartlar' in v.bilesenler[0]));
  assert.notDeepEqual(st.items[0].kartlar, st.items[1].kartlar.slice(0, 52)); // karışık
  for (const d of st.items) assert.equal(new Set(d.kartlar.map((k) => JSON.stringify(k))).size, d.kartlar.length);
  assert.match(id, /^b\d+$/); assert.ok(j.id);
});
test('serbest: zar 1-6, pul renk 0-7, tahta yalnız card-img/<uuid>', () => {
  const st = S.create();
  const z = S.ekle(st, 'Ali', { tur: 'zar' }, seeded(3));
  assert.ok(z.id);
  assert.ok(st.items[0].deger >= 1 && st.items[0].deger <= 6);
  assert.ok(S.ekle(st, 'Ali', { tur: 'pul', renk: 0 }).id);
  assert.ok(S.ekle(st, 'Ali', { tur: 'pul', renk: 7 }).id);
  assert.ok('error' in S.ekle(st, 'Ali', { tur: 'pul', renk: 8 }));
  assert.ok('error' in S.ekle(st, 'Ali', { tur: 'pul', renk: -1 }));
  assert.ok('error' in S.ekle(st, 'Ali', { tur: 'pul' }));
  assert.ok('error' in S.ekle(st, 'Ali', { tur: 'bilinmez' }));
  const uuid = '123e4567-e89b-12d3-a456-426614174000';
  assert.ok(S.ekle(st, 'Ali', { tur: 'tahta', resim: 'card-img/' + uuid }).id);
  assert.ok('error' in S.ekle(st, 'Ali', { tur: 'tahta', resim: 'http://x' }));
  assert.ok('error' in S.ekle(st, 'Ali', { tur: 'tahta', resim: '../a' }));
  assert.ok('error' in S.ekle(st, 'Ali', { tur: 'tahta', resim: 'card-img/../../etc/passwd-aaaaaaaaaaaaaaaaaaa' }));
  assert.equal(st.items.length, 4); // hatalılar eklenmedi
});
test('serbest: 300 bileşen sınırı', () => {
  const st = S.create();
  for (let i = 0; i < 300; i++) assert.ok(S.ekle(st, 'Ali', { tur: 'pul', renk: 0 }).id);
  assert.deepEqual(S.ekle(st, 'Ali', { tur: 'pul', renk: 0 }), { error: 'Masada en fazla 300 parça olabilir.' });
});
test('serbest: 20 resim sınırı', () => {
  const st = S.create();
  const uuid = (i) => '123e4567-e89b-12d3-a456-4266141740' + String(i).padStart(2, '0');
  for (let i = 0; i < 20; i++) assert.ok(S.ekle(st, 'Ali', { tur: 'tahta', resim: 'card-img/' + uuid(i) }).id);
  assert.deepEqual(S.ekle(st, 'Ali', { tur: 'tahta', resim: 'card-img/' + uuid(20) }), { error: 'Masaya en fazla 20 resim eklenebilir.' });
});
test('serbest: kirp masa dışını sınıra çeker, sayı olmayanı reddeder', () => {
  assert.deepEqual(S.kirp(500, -500), [100, -60]);
  assert.deepEqual(S.kirp(12.345, 3), [12.3, 3]);
  assert.ok(Object.is(S.kirp(-0.01, 0)[0], 0) && Object.is(S.kirp(-0.01, 0)[1], 0)); // -0 değil
  assert.equal(S.kirp(NaN, 0), null);
  assert.equal(S.kirp('5', 0), null);
  assert.equal(S.kirp(Infinity, 0), null);
});
test('serbest: verilen x/z kırpılır, bozuk x/z reddedilir, verilmezse üst üste binmez', () => {
  const st = S.create();
  const a = S.ekle(st, 'Ali', { tur: 'pul', renk: 1, x: 999, z: -999 });
  assert.deepEqual([st.items[0].x, st.items[0].z], [100, -60]);
  assert.ok(a.id);
  assert.ok('error' in S.ekle(st, 'Ali', { tur: 'pul', renk: 1, x: 'a', z: 0 }));
  S.ekle(st, 'Ali', { tur: 'zar' });
  S.ekle(st, 'Ali', { tur: 'zar' });
  const [, p, q] = st.items;
  assert.ok(p.x !== q.x || p.z !== q.z);
});
test('serbest: görünümde zar/pul/tahta aynen, deste açıksa üst kart görünür', () => {
  const st = S.create();
  S.ekle(st, 'Ali', { tur: 'zar' }, seeded(5));
  S.ekle(st, 'Ali', { tur: 'pul', renk: 2 });
  S.ekle(st, 'Ali', { tur: 'deste' }, seeded(6));
  const v = S.view(st, 'Veli');
  assert.deepEqual(v.bilesenler[0], st.items[0]);
  assert.deepEqual(v.bilesenler[1], st.items[1]);
  assert.equal(v.kilit, false);
  st.items[2].acik = true;
  const d = S.view(st, 'Veli').bilesenler[2];
  assert.deepEqual(d.ust, st.items[2].kartlar.at(-1));
  assert.equal(d.adet, 52);
  assert.ok(!('kartlar' in d));
});
test('serbest: kart görünümü kapalıyken değeri vermez, elde yalnız sahibine', () => {
  const st = S.create();
  st.items.push({ id: 'b1', tur: 'kart', kod: { r: 5, s: 'H' }, x: 1, z: 2, aci: 0, acik: false, sahip: null });
  st.items.push({ id: 'b2', tur: 'kart', kod: { r: 9, s: 'S' }, x: 1, z: 2, aci: 0, acik: true, sahip: null });
  st.items.push({ id: 'b3', tur: 'kart', kod: { r: 2, s: 'C' }, x: 0, z: 0, aci: 0, acik: false, sahip: 'Ali' });
  const v = S.view(st, 'Veli').bilesenler;
  assert.deepEqual(v[0], { id: 'b1', tur: 'kart', x: 1, z: 2, aci: 0, acik: false, kod: null });
  assert.deepEqual(v[1].kod, { r: 9, s: 'S' });
  assert.deepEqual(v[2], { id: 'el:Ali', tur: 'el', sahip: 'Ali', adet: 1 });
  assert.equal(v.length, 3);
  assert.deepEqual(S.view(st, 'Ali').bilesenler[2], { id: 'b3', tur: 'kart', sahip: 'Ali', kod: { r: 2, s: 'C' } });
});

const YOK = { error: 'Bu parça bulunamadı.' };
const yeniDeste = (st, x = 0, z = 0, joker = false, r = seeded(9)) => S.ekle(st, 'Ali', { tur: 'deste', x, z, joker }, r).id;
const ogeBul = (st, id) => st.items.find((b) => b.id === id);

test('serbest: joker deste {j:1} ve {j:2} içerir', () => {
  const st = S.create();
  S.ekle(st, 'Ali', { tur: 'deste', joker: true }, seeded(1));
  const kodlar = st.items[0].kartlar.map((k) => JSON.stringify(k));
  assert.ok(kodlar.includes('{"j":1}') && kodlar.includes('{"j":2}'));
});
test('serbest: tasi konumu kırpar; olmayan/eldeki/bozuk konum hata', () => {
  const st = S.create();
  const p = S.ekle(st, 'Ali', { tur: 'pul', renk: 1 }).id;
  assert.deepEqual(S.tasi(st, 'Ali', p, 500, -500), {});
  assert.deepEqual([ogeBul(st, p).x, ogeBul(st, p).z], [100, -60]);
  assert.deepEqual(S.tasi(st, 'Ali', p, NaN, 0), { error: 'Geçersiz konum.' });
  assert.deepEqual(S.tasi(st, 'Ali', 'b99', 0, 0), YOK);
  const d = yeniDeste(st);
  const k = S.cek(st, 'Ali', d, 'el').idler[0];
  assert.deepEqual(S.tasi(st, 'Ali', k, 0, 0), YOK);
});
test('serbest: kart destenin üstüne bırakılınca desteye girer, uzaksa masada kalır', () => {
  const st = S.create(); const r = seeded(3);
  const d = S.ekle(st, 'Ali', { tur: 'deste', x: 0, z: 0 }, r).id;
  const k = S.cek(st, 'Ali', d, { x: 30, z: 0 }).idler[0];
  assert.deepEqual(S.birak(st, 'Ali', k, 4, 0), { birlesti: d });
  assert.equal(S.view(st, 'Ali').bilesenler.find((b) => b.id === d).adet, 52);
  const k2 = S.cek(st, 'Ali', d, { x: 30, z: 0 }).idler[0];
  assert.deepEqual(S.birak(st, 'Ali', k2, 7, 0), {});
  assert.ok(ogeBul(st, k2));
  assert.deepEqual(S.birak(st, 'Ali', 'b99', 0, 0), YOK);
});
test('serbest: bırakılan kart en yakın desteye girer; deste deste üstüne birleşir', () => {
  const st = S.create();
  const a = yeniDeste(st, 0, 0), b = yeniDeste(st, 8, 0);
  const k = S.cek(st, 'Ali', a, { x: 30, z: 30 }).idler[0];
  assert.deepEqual(S.birak(st, 'Ali', k, 5, 0), { birlesti: b }); // b'ye 3, a'ya 5
  assert.equal(ogeBul(st, b).kartlar.length, 53);
  const ustKod = ogeBul(st, b).kartlar.at(-1);
  assert.equal(S.birak(st, 'Ali', a, 9, 0).birlesti, b);
  assert.equal(ogeBul(st, a), undefined);
  assert.equal(ogeBul(st, b).kartlar.length, 104);
  assert.ok(ustKod);
  const z = S.ekle(st, 'Ali', { tur: 'zar', x: 50, z: 50 }).id;
  assert.deepEqual(S.birak(st, 'Ali', z, 8, 0), {}); // zar birleşmez
});
test('serbest: açık deste çevrilince sıra tersine döner, üst kart görünür', () => {
  const st = S.create();
  const d = yeniDeste(st);
  const ilk = ogeBul(st, d).kartlar[0], son = ogeBul(st, d).kartlar.at(-1);
  assert.deepEqual(S.cevir(st, 'Ali', d), {});
  assert.equal(ogeBul(st, d).acik, true);
  assert.deepEqual(S.view(st, 'Veli').bilesenler[0].ust, ilk);
  S.cevir(st, 'Ali', d);
  assert.equal(ogeBul(st, d).acik, false);
  assert.deepEqual(ogeBul(st, d).kartlar.at(-1), son);
  const k = S.cek(st, 'Ali', d, { x: 20, z: 0 }).idler[0];
  assert.equal(ogeBul(st, k).acik, false);
  S.cevir(st, 'Ali', k);
  assert.equal(ogeBul(st, k).acik, true);
  const p = S.ekle(st, 'Ali', { tur: 'pul', renk: 0 }).id;
  assert.ok('error' in S.cevir(st, 'Ali', p));
  const e = S.cek(st, 'Ali', d, 'el').idler[0];
  assert.deepEqual(S.cevir(st, 'Ali', e), YOK);
  assert.deepEqual(S.cevir(st, 'Ali', 'b99'), YOK);
});
test('serbest: karıştır yalnız desteyi karıştırır ve kapatır', () => {
  const st = S.create();
  const d = yeniDeste(st);
  S.cevir(st, 'Ali', d);
  const once = JSON.stringify(ogeBul(st, d).kartlar);
  assert.deepEqual(S.karistir(st, 'Ali', d, seeded(77)), {});
  assert.notEqual(JSON.stringify(ogeBul(st, d).kartlar), once);
  assert.equal(ogeBul(st, d).kartlar.length, 52);
  assert.equal(ogeBul(st, d).acik, false);
  // Sayaç herkese gider (animasyon); kalıcı kayıttan geri gelir, bozuk değer atılır.
  assert.equal(S.view(st, 'Veli').bilesenler.find((b) => b.id === d).karisma, 1);
  S.karistir(st, 'Ali', d, seeded(5));
  assert.equal(S.view(st, 'Ali').bilesenler.find((b) => b.id === d).karisma, 2);
  assert.equal(ogeBul(S.decode(S.encode(st)), d).karisma, 2);
  const bozukKayit = S.encode(st);
  bozukKayit.items.find((b) => b.id === d).karisma = 'x';
  assert.equal(ogeBul(S.decode(bozukKayit), d).karisma, undefined);
  assert.equal(S.view(S.decode(bozukKayit), 'Ali').bilesenler.find((b) => b.id === d).karisma, undefined);
  const p = S.ekle(st, 'Ali', { tur: 'pul', renk: 0 }).id;
  assert.ok('error' in S.karistir(st, 'Ali', p));
  assert.deepEqual(S.karistir(st, 'Ali', 'b99'), YOK);
});
test('serbest: cek elde/masada; son kart çekilince deste silinir; boş deste hata', () => {
  const st = S.create();
  const d = yeniDeste(st, 5, 5);
  const ust = ogeBul(st, d).kartlar.at(-1);
  const e = S.cek(st, 'Ali', d, 'el').idler[0];
  assert.deepEqual(ogeBul(st, e).kod, ust);
  assert.equal(ogeBul(st, e).sahip, 'Ali');
  assert.deepEqual(S.view(st, 'Veli').bilesenler.find((b) => b.tur === 'el'), { id: 'el:Ali', tur: 'el', sahip: 'Ali', adet: 1 });
  const m = S.cek(st, 'Ali', d, { x: 1, z: 2 }).idler[0];
  assert.equal(ogeBul(st, m).sahip, null);
  assert.deepEqual([ogeBul(st, m).x, ogeBul(st, m).z], [1, 2]);
  assert.ok('error' in S.cek(st, 'Ali', d, { x: 'a', z: 0 }));
  ogeBul(st, d).kartlar.length = 1;
  S.cek(st, 'Ali', d, 'el');
  assert.equal(ogeBul(st, d), undefined);
  assert.deepEqual(S.cek(st, 'Ali', d, 'el'), YOK);
  st.items.push({ id: 'b900', tur: 'deste', kartlar: [], x: 0, z: 0, aci: 0, acik: false });
  assert.deepEqual(S.cek(st, 'Ali', 'b900', 'el'), { error: 'Deste boş.' });
});
test('serbest: dağıt herkese n kart verir; yetmezse hata ve hiçbir şey değişmez', () => {
  const st = S.create();
  const d = yeniDeste(st);
  assert.deepEqual(S.dagit(st, 'Ali', d, ['Ali', 'Veli', 'Can'], 5), {});
  for (const ad of ['Ali', 'Veli', 'Can']) assert.equal(st.items.filter((b) => b.sahip === ad).length, 5);
  assert.equal(ogeBul(st, d).kartlar.length, 37);
  const once = JSON.stringify(st);
  assert.deepEqual(S.dagit(st, 'Ali', d, ['Ali', 'Veli', 'Can'], 13), { error: 'Yeterli kart yok.' });
  assert.equal(JSON.stringify(st), once);
  assert.ok('error' in S.dagit(st, 'Ali', d, ['Ali', 'Ali'], 1));
  assert.ok('error' in S.dagit(st, 'Ali', d, [], 1));
  assert.ok('error' in S.dagit(st, 'Ali', d, ['Ali'], 14));
  assert.ok('error' in S.dagit(st, 'Ali', d, ['Ali'], 0));
  assert.deepEqual(S.dagit(st, 'Ali', 'b99', ['Ali'], 1), YOK);
  // deste tam bitince silinir
  const st2 = S.create();
  const d2 = yeniDeste(st2);
  ogeBul(st2, d2).kartlar.length = 4;
  S.dagit(st2, 'Ali', d2, ['Ali', 'Veli'], 2);
  assert.equal(ogeBul(st2, d2), undefined);
});
test('serbest: elineAl ve masayaKoy', () => {
  const st = S.create();
  const d = yeniDeste(st);
  const k = S.cek(st, 'Ali', d, { x: 10, z: 10 }).idler[0];
  assert.deepEqual(S.elineAl(st, 'Veli', k), {});
  assert.equal(ogeBul(st, k).sahip, 'Veli');
  assert.deepEqual(S.elineAl(st, 'Ali', k), YOK); // başkasının elinde
  assert.deepEqual(S.masayaKoy(st, 'Ali', k, 0, 0, true), YOK); // kendi eli değil
  assert.ok('error' in S.masayaKoy(st, 'Veli', k, 'x', 0, true));
  const yeni = S.masayaKoy(st, 'Veli', k, 500, 0, true);
  assert.match(yeni.id, /^b\d+$/);
  assert.notEqual(yeni.id, k);
  assert.equal(ogeBul(st, k), undefined);
  const b = ogeBul(st, yeni.id);
  assert.deepEqual([b.sahip, b.acik, b.x], [null, true, 100]);
  const p = S.ekle(st, 'Ali', { tur: 'pul', renk: 0 }).id;
  assert.deepEqual(S.elineAl(st, 'Ali', p), YOK);
  assert.deepEqual(S.masayaKoy(st, 'Ali', 'b99', 0, 0, false), YOK);
});
test('serbest: zar 1-6 arası ve atış sayacı artar', () => {
  const st = S.create();
  const z = S.ekle(st, 'Ali', { tur: 'zar' }, seeded(4)).id;
  assert.equal(ogeBul(st, z).atis, 0);
  const r = seeded(11);
  for (let i = 0; i < 100; i++) {
    const { deger } = S.zarAt(st, 'Ali', z, r);
    assert.ok(Number.isInteger(deger) && deger >= 1 && deger <= 6);
    assert.equal(ogeBul(st, z).deger, deger);
  }
  assert.equal(ogeBul(st, z).atis, 100);
  assert.equal(S.zarAt(st, 'Ali', z, () => 0.999999).deger, 6);
  assert.equal(S.zarAt(st, 'Ali', z, () => 0).deger, 1);
  const p = S.ekle(st, 'Ali', { tur: 'pul', renk: 0 }).id;
  assert.deepEqual(S.zarAt(st, 'Ali', p), YOK);
});
test('serbest: sil, temizle', () => {
  const st = S.create();
  const uuid = (i) => '123e4567-e89b-12d3-a456-4266141740' + String(i).padStart(2, '0');
  const t = S.ekle(st, 'Ali', { tur: 'tahta', resim: 'card-img/' + uuid(1) }).id;
  S.ekle(st, 'Ali', { tur: 'tahta', resim: 'card-img/' + uuid(2) });
  const d = yeniDeste(st);
  const k = S.cek(st, 'Ali', d, 'el').idler[0];
  assert.deepEqual(S.sil(st, 'Veli', k), YOK); // başkasının eli
  assert.ok(ogeBul(st, k));
  assert.deepEqual(S.sil(st, 'Ali', k), {});
  assert.deepEqual(S.sil(st, 'Ali', t), { resim: 'card-img/' + uuid(1) });
  assert.deepEqual(S.sil(st, 'Ali', t), YOK);
  assert.deepEqual(S.temizle(st), { resimler: ['card-img/' + uuid(2)] });
  assert.equal(st.items.length, 0);
});
test('serbest: ayrılanın eli ortada kapalı desteye toplanır', () => {
  const st = S.create();
  const d = yeniDeste(st, 50, 50);
  S.dagit(st, 'Ali', d, ['Ali', 'Veli'], 3);
  const alininKodlari = st.items.filter((b) => b.sahip === 'Ali').map((b) => b.kod);
  assert.deepEqual(S.ayrildi(st, 'Ali'), {});
  assert.equal(st.items.filter((b) => b.sahip === 'Ali').length, 0);
  assert.equal(st.items.filter((b) => b.sahip === 'Veli').length, 3);
  const yeni = st.items.at(-1);
  assert.deepEqual([yeni.tur, yeni.x, yeni.z, yeni.acik, yeni.kartlar.length], ['deste', 0, 0, false, 3]);
  assert.deepEqual(yeni.kartlar.slice().sort((a, b) => a.r - b.r || a.s.localeCompare(b.s)),
    alininKodlari.slice().sort((a, b) => a.r - b.r || a.s.localeCompare(b.s)));
  const n = st.items.length;
  S.ayrildi(st, 'Ali'); S.ayrildi(st, 'Hiç');
  assert.equal(st.items.length, n);
});
test('serbest: çekme ve dağıtma 300 sınırını aşmaz', () => {
  const st = S.create();
  const d = yeniDeste(st);
  for (let i = 0; i < 298; i++) S.ekle(st, 'Ali', { tur: 'pul', renk: 0 });
  assert.equal(st.items.length, 299);
  assert.ok(S.cek(st, 'Ali', d, 'el').idler[0]);
  assert.match(S.cek(st, 'Ali', d, 'el').error, /300/);
  assert.match(S.dagit(st, 'Ali', d, ['Ali'], 1).error, /300/);
});
test('serbest: decode bozuk ve fazla bileşeni atar, çökmez', () => {
  for (const bad of [null, 'x', 42, {}, [], [{ tur: 'uzaylı' }], [{ tur: 'kart', kod: { r: 99, s: 'Z' }, x: 0, z: 0 }],
    { items: 'x' }, { items: [null, 1, 'a', [], { id: 'b1' }] }, { items: [{ id: 'b1', tur: 'deste', kartlar: 'x', x: 0, z: 0 }] }]) {
    assert.doesNotThrow(() => S.decode(bad));
    const st = S.decode(bad);
    assert.ok(Array.isArray(st.items) && st.seq >= 1);
  }
  const many = { seq: 1, kilit: false, items: Array.from({ length: 400 }, (_, i) => ({ id: `b${i + 1}`, tur: 'pul', renk: 1, x: 0, z: 0 })) };
  assert.equal(S.decode(many).items.length, 300);
  assert.match(S.ekle(S.decode(many), 'Ali', { tur: 'zar' }).error, /300/);
});
test('serbest: decode geçerlileri tutar, bozukları atar, seq en büyük id\'den sonra', () => {
  const st = S.decode({ seq: 2, kilit: true, items: [
    { id: 'b5', tur: 'pul', renk: 3, x: 1, z: 1 },
    { id: 'b6', tur: 'pul', renk: 9, x: 1, z: 1 }, // bozuk renk
    { id: 'b7', tur: 'kart', kod: { j: 2 }, x: 0, z: 0, aci: 0, acik: true, sahip: null },
    { id: 'b8', tur: 'zar', deger: 7, x: 0, z: 0 }, // bozuk değer
    { id: 'b9', tur: 'pul', renk: 1, x: 'a', z: 0 }, // bozuk konum
    { id: 'b5', tur: 'pul', renk: 1, x: 0, z: 0 }, // yinelenen id
    { id: 'b10', tur: 'tahta', resim: '../x', x: 0, z: 0 },
  ] });
  assert.deepEqual(st.items.map((b) => b.id), ['b5', 'b7']);
  assert.equal(st.kilit, true);
  assert.equal(st.seq, 8);
  assert.equal(S.ekle(st, 'Ali', { tur: 'zar' }).id, 'b8');
});
test('serbest: decode en çok 20 resim alır', () => {
  const uuid = (i) => '123e4567-e89b-12d3-a456-4266141740' + String(i).padStart(2, '0');
  const items = Array.from({ length: 30 }, (_, i) => ({ id: 'b' + (i + 1), tur: 'tahta', resim: 'card-img/' + uuid(i), x: 0, z: 0, aci: 0 }));
  assert.equal(S.decode({ seq: 1, items }).items.length, 20);
});

// Gizlilik: her görünümde açık kodların sayısı, st'ye göre o kişiye açık olması gerekenle birebir aynı olmalı.
// Başkasının eli tek tek görünmez: sahip başına tek 'el' bileşeni (yalnız adet).
function gizliSizmaz(st, adlar) {
  for (const ad of adlar) {
    const v = S.view(st, ad);
    const json = JSON.stringify(v);
    let beklenen = 0;
    const yabanciEller = new Map();
    for (const b of st.items) {
      if (b.tur === 'kart' && b.sahip && b.sahip !== ad) {
        yabanciEller.set(b.sahip, (yabanciEller.get(b.sahip) || 0) + 1);
        if (v.bilesenler.some((x) => x.id === b.id)) assert.fail(`${ad}: başkasının kartı tek tek sızdı ${b.id}`);
        continue;
      }
      const g = v.bilesenler.find((x) => x.id === b.id);
      if (!g) assert.fail(`${ad}: görünümde yok ${b.id}`);
      if (b.tur === 'kart') {
        const acikOlmali = b.sahip ? b.sahip === ad : b.acik;
        if (acikOlmali) { beklenen++; if (JSON.stringify(g.kod) !== JSON.stringify(b.kod)) assert.fail(`${ad}: kod yanlış ${b.id}`); }
        else if (g.kod !== null) assert.fail(`${ad}: sızdı ${b.id}`);
      } else if (b.tur === 'deste') {
        if ('kartlar' in g) assert.fail(`${ad}: deste kartları sızdı ${b.id}`);
        if (b.acik) { beklenen++; if (JSON.stringify(g.ust) !== JSON.stringify(b.kartlar.at(-1))) assert.fail(`${ad}: üst yanlış ${b.id}`); }
        else if (g.ust !== null) assert.fail(`${ad}: kapalı deste üstü sızdı ${b.id}`);
      }
    }
    for (const [sahip, adet] of yabanciEller) {
      const e = v.bilesenler.find((x) => x.id === 'el:' + sahip);
      if (!e || e.tur !== 'el' || e.sahip !== sahip || e.adet !== adet || Object.keys(e).length !== 4) assert.fail(`${ad}: el özeti yanlış ${sahip}`);
    }
    if (v.bilesenler.length !== st.items.length - [...yabanciEller.values()].reduce((a, n) => a + n, 0) + yabanciEller.size) assert.fail(`${ad}: bileşen sayısı`);
    const sayilan = (json.match(/"r":\d+/g) || []).length + (json.match(/"j":\d/g) || []).length;
    if (sayilan !== beklenen) assert.fail(`${ad}: JSON'da ${sayilan} kod var, ${beklenen} olmalı`);
  }
}

const adlar = ['Ali', 'Veli', 'Can'];
function rastgeleIslem(st, r, uuidSay) {
  const ad = adlar[Math.floor(r() * 3)];
  const id = () => (st.items.length && r() < 0.95 ? st.items[Math.floor(r() * st.items.length)].id : 'b999');
  const of = (tur) => { const l = st.items.filter((b) => b.tur === tur); return l.length ? l[Math.floor(r() * l.length)].id : 'b999'; };
  const xy = () => [Math.floor(r() * 80) - 40, Math.floor(r() * 40) - 20];
  switch (Math.floor(r() * 17)) {
    case 0: return S.ekle(st, ad, { tur: ['deste', 'zar', 'pul', 'tahta'][Math.floor(r() * 4)], joker: r() < 0.3, renk: 1, resim: 'card-img/123e4567-e89b-12d3-a456-4266141740' + String(uuidSay.n++ % 100).padStart(2, '0'), x: xy()[0], z: xy()[1] }, r);
    case 1: return S.cek(st, ad, of('deste'), r() < 0.5 ? 'el' : { x: xy()[0], z: xy()[1] });
    case 2: { const [x, z] = r() < 0.5 ? [0, 0] : xy(); return S.birak(st, ad, id(), x, z); }
    case 3: return S.cevir(st, ad, id());
    case 4: return S.karistir(st, ad, of('deste'), r);
    case 5: return S.dagit(st, ad, of('deste'), adlar.slice(0, 1 + Math.floor(r() * 3)), 1 + Math.floor(r() * 13));
    case 6: return S.elineAl(st, ad, of('kart'));
    case 7: return S.masayaKoy(st, ad, of('kart'), xy()[0], xy()[1], r() < 0.5);
    case 8: return S.zarAt(st, ad, of('zar'), r);
    case 9: return S.sil(st, ad, id());
    case 10: return r() < 0.3 ? S.ayrildi(st, ad, r) : S.tasi(st, ad, id(), xy()[0], xy()[1]);
    case 11: return S.cek(st, ad, of('deste'), 'el');
    case 12: return S.cevir(st, ad, of('deste'));
    case 14: return S.cek(st, ad, of('deste'), 'el', 1 + Math.floor(r() * 10));
    case 15: return S.desteyeEkle(st, ad, of('kart'), of('deste'));
    case 16: return r() < 0.5 ? S.zarlarAt(st, ad, r) : S.ekle(st, ad, { tur: 'zar', adet: 1 + Math.floor(r() * 6) }, r);
    default: return S.masayaKoy(st, ad, of('kart'), 0, 0, false);
  }
}

test('serbest: 500 rastgele işlem boyunca hiçbir görünüm gizli kart sızdırmaz', () => {
  for (const tohum of [1, 2, 3]) {
    const st = S.create(); const r = seeded(tohum * 101); const uuidSay = { n: 0 };
    for (let i = 0; i < 4; i++) S.ekle(st, 'Ali', { tur: 'deste', joker: i % 2 === 1 }, r);
    gizliSizmaz(st, adlar);
    let kartAdim = 0;
    for (let i = 0; i < 500; i++) {
      rastgeleIslem(st, r, uuidSay);
      gizliSizmaz(st, adlar);
      if (st.items.some((b) => b.tur === 'kart' && b.sahip)) kartAdim++;
    }
    assert.ok(kartAdim > 50, 'test elde kart durumlarını gerçekten sınamalı');
  }
});
test('serbest: gizliSizmaz sızıntıyı gerçekten yakalar (kendini sınar)', () => {
  const st = S.create();
  const d = yeniDeste(st);
  S.dagit(st, 'Ali', d, ['Ali', 'Veli'], 2);
  assert.doesNotThrow(() => gizliSizmaz(st, adlar));
  const gercek = S.view;
  try {
    S.view = (s, ad) => { const v = gercek(s, ad); v.bilesenler.push(...s.items.filter((i) => i.sahip && i.sahip !== ad).map((i) => ({ ...i }))); return v; };
    assert.throws(() => gizliSizmaz(st, adlar), /tek tek sızdı/);
    S.view = (s, ad) => { const v = gercek(s, ad); v.bilesenler.forEach((b) => { if (b.tur === 'deste') b.kartlar = s.items.find((i) => i.id === b.id).kartlar; }); return v; };
    assert.throws(() => gizliSizmaz(st, adlar), /kartları sızdı/);
  } finally { S.view = gercek; }
});
test('serbest: encode → decode aynı görünümü verir', () => {
  for (const tohum of [5, 6]) {
    const st = S.create(); const r = seeded(tohum); const uuidSay = { n: 0 };
    for (let i = 0; i < 3; i++) S.ekle(st, 'Ali', { tur: 'deste' }, r);
    for (let i = 0; i < 300; i++) rastgeleIslem(st, r, uuidSay);
    st.kilit = tohum === 5;
    const veri = JSON.parse(JSON.stringify(S.encode(st)));
    const st2 = S.decode(veri);
    for (const ad of adlar) assert.deepEqual(S.view(st2, ad), S.view(st, ad));
    assert.deepEqual(S.encode(st2), S.encode(st));
    assert.ok(st2.seq >= st.seq);
  }
});

test('serbest: I1 — kapalı kart/deste açık destenin üstüne bırakılınca birleşmez', () => {
  const st = S.create();
  const hedef = yeniDeste(st, 0, 0);
  S.cevir(st, 'Ali', hedef); // açık
  const once = JSON.stringify(S.view(st, 'Veli'));
  const kapali = yeniDeste(st, 40, 40, false, seeded(21));
  const k = S.cek(st, 'Ali', kapali, { x: 30, z: 30 }).idler[0]; // kapalı kart
  assert.deepEqual(S.birak(st, 'Ali', k, 3, 0), {});
  assert.ok(ogeBul(st, k));
  assert.deepEqual(S.birak(st, 'Ali', kapali, -4, 0), {}); // açık desteye yakın, kapalı k'den uzak
  assert.ok(ogeBul(st, kapali));
  assert.equal(ogeBul(st, hedef).kartlar.length, 52);
  assert.equal(JSON.stringify(S.view(st, 'Veli').bilesenler.find((b) => b.id === hedef)), JSON.stringify(JSON.parse(once).bilesenler.find((b) => b.id === hedef)));
  // aynı yüz birleşir
  S.tasi(st, 'Ali', kapali, -50, -50);
  S.cevir(st, 'Ali', k);
  assert.deepEqual(S.birak(st, 'Ali', k, 3, 0), { birlesti: hedef });
});
test('serbest: I2 — görünür kart ele alınıp kapalı oynanınca yeni kimlik alır, başkaları yalnız el adedini görür', () => {
  const st = S.create();
  const d = yeniDeste(st);
  S.cevir(st, 'Ali', d);
  const g = S.cek(st, 'Ali', d, { x: 20, z: 0 }).idler[0]; // açık kart
  assert.ok(S.view(st, 'Veli').bilesenler.find((b) => b.id === g).kod);
  S.elineAl(st, 'Ali', g);
  assert.deepEqual(S.view(st, 'Veli').bilesenler.find((b) => b.id === g), undefined);
  assert.deepEqual(S.view(st, 'Veli').bilesenler.find((b) => b.tur === 'el'), { id: 'el:Ali', tur: 'el', sahip: 'Ali', adet: 1 });
  assert.equal(S.view(st, 'Ali').bilesenler.find((b) => b.id === g).tur, 'kart'); // kendi eli ayrı
  const { id } = S.masayaKoy(st, 'Ali', g, 5, 5, false);
  assert.notEqual(id, g);
  for (const ad of ['Veli', 'Can']) {
    const v = S.view(st, ad);
    assert.ok(!v.bilesenler.some((b) => b.id === g));
    assert.equal(v.bilesenler.find((b) => b.id === id).kod, null);
    assert.ok(!v.bilesenler.some((b) => b.tur === 'el'));
  }
});
test('serbest: decode güvenli küçük tamsayı olmayan id\'yi reddeder', () => {
  const st = S.decode({ seq: 1, items: [
    { id: 'b99999999999999999999', tur: 'pul', renk: 1, x: 0, z: 0 },
    { id: 'b1234567890', tur: 'pul', renk: 1, x: 0, z: 0 },
    { id: 'b999999999', tur: 'pul', renk: 1, x: 0, z: 0 },
  ] });
  assert.deepEqual(st.items.map((b) => b.id), ['b999999999']);
  assert.equal(st.seq, 1000000000);
});
test('serbest: ayrılanın eli karıştırılarak toplanır (seeded rnd ile de çalışır)', () => {
  const st = S.create();
  const d = yeniDeste(st);
  S.dagit(st, 'Ali', d, ['Ali'], 13);
  const sira = st.items.filter((b) => b.sahip === 'Ali').map((b) => JSON.stringify(b.kod));
  S.ayrildi(st, 'Ali', seeded(5));
  const yeni = st.items.at(-1).kartlar.map((k) => JSON.stringify(k));
  assert.equal(yeni.length, 13);
  assert.deepEqual(yeni.slice().sort(), sira.slice().sort());
  assert.notDeepEqual(yeni, sira);
});

// Akış testi: bir kod bir gözlemciye yalnız açık bir ifşa işlemiyle görünür olabilir.
function gorunenKodlar(st, ad) {
  const json = JSON.stringify(S.view(st, ad));
  const out = new Set();
  for (const m of json.matchAll(/"r":(\d+),"s":"(\w)"|"j":(\d)/g)) out.add(m[3] ? 'j' + m[3] : m[1] + m[2]);
  return out;
}
function gorunenKimlikler(st, ad) {
  const out = new Set();
  for (const b of S.view(st, ad).bilesenler) if (b.kod || b.ust) out.add(b.id);
  return out;
}

test('serbest: akış — gizli kod yalnız açık ifşayla görünür olur, kapalı oynanan kart eski kimliğini taşımaz', () => {
  const sayac = { birlesme: 0, ayrildiEldeKart: 0, kapaliKoy: 0, desteCevir: 0, desteyeEkle: 0, cokluCek: 0 };
  for (const tohum of [31, 32, 33, 34]) {
    const st = S.create(); const r = seeded(tohum * 7919);
    S.ekle(st, 'Ali', { tur: 'deste', x: 0, z: 0 }, r); // tek deste: kodlar tekil
    const gordu = Object.fromEntries(adlar.map((a) => [a, new Set()])); // değerle görülmüş kimlikler
    for (const ad of adlar) for (const id of gorunenKimlikler(st, ad)) gordu[ad].add(id);
    for (let i = 0; i < 800; i++) {
      const ad = adlar[Math.floor(r() * 3)];
      const onceKod = Object.fromEntries(adlar.map((a) => [a, gorunenKodlar(st, a)]));
      const liste = (tur) => st.items.filter((b) => b.tur === tur);
      const sec = (l) => (l.length ? l[Math.floor(r() * l.length)].id : 'b999');
      const xy = () => (r() < 0.5 ? [Math.floor(r() * 6) - 3, Math.floor(r() * 6) - 3] : [Math.floor(r() * 80) - 40, Math.floor(r() * 40) - 20]);
      const hepsi = () => sec(st.items);
      let islem, sonuc, ifsa = null; // ifsa: 'herkes' | 'sahip' | null
      switch (Math.floor(r() * 14)) {
        case 0: {
          const deste = r() < 0.5;
          islem = 'cevir'; sonuc = S.cevir(st, ad, deste ? sec(liste('deste')) : sec(liste('kart'))); ifsa = 'herkes';
          if (deste && !sonuc.error) sayac.desteCevir++;
          break;
        }
        case 1: { const hedef = r() < 0.5 ? 'el' : { x: xy()[0], z: xy()[1] }; islem = hedef === 'el' ? 'cekEl' : 'cekMasa'; const dId = sec(liste('deste')); const dAcik = !!ogeBul(st, dId)?.acik; sonuc = S.cek(st, ad, dId, hedef); ifsa = dAcik ? 'herkes' : (hedef === 'el' ? 'sahip' : null); break; }
        case 2: { const [x, z] = xy(); islem = 'birak'; sonuc = S.birak(st, ad, hepsi(), x, z); if (sonuc.birlesti) sayac.birlesme++; break; }
        case 3: islem = 'karistir'; sonuc = S.karistir(st, ad, sec(liste('deste')), r); break;
        case 4: { islem = 'dagit'; const dId = sec(liste('deste')); const dAcik = !!ogeBul(st, dId)?.acik; const al = adlar.slice(0, 1 + Math.floor(r() * 3)); sonuc = S.dagit(st, ad, dId, al, 1 + Math.floor(r() * 5)); ifsa = dAcik ? 'herkes' : al; break; }
        case 5: islem = 'elineAl'; sonuc = S.elineAl(st, ad, sec(liste('kart'))); ifsa = 'sahip'; break;
        case 6: {
          const k = sec(liste('kart')); const acik = r() < 0.5; const [x, z] = xy();
          islem = 'masayaKoy'; sonuc = S.masayaKoy(st, ad, k, x, z, acik);
          if (!sonuc.error) {
            if (acik) ifsa = 'herkes';
            else if (!sonuc.birlesti) { // yığına giren kart masada ayrı durmaz
              sayac.kapaliKoy++;
              assert.equal(st.items.at(-1).id, sonuc.id, 'kapalı oynanan kart son sırada olmalı');
              for (const a of adlar) assert.equal(S.view(st, a).bilesenler.filter((x) => x.tur !== 'el').at(-1).id, sonuc.id); for (const a of adlar) assert.ok(!gordu[a].has(sonuc.id), `${a}: kapalı oynanan kart eski görünür kimliği taşıyor ${sonuc.id}`); }
          }
          break;
        }
        case 7: { islem = 'ayrildi'; const eldeVar = st.items.some((b) => b.sahip === ad); sonuc = S.ayrildi(st, ad, r); if (eldeVar) sayac.ayrildiEldeKart++; break; }
        case 8: islem = 'sil'; sonuc = S.sil(st, ad, hepsi()); ifsa = null; break;
        case 9: islem = 'tasi'; sonuc = S.tasi(st, ad, hepsi(), xy()[0], xy()[1]); break;
        case 11: {
          // Kart destenin yüzünü alır: açık desteye girerse (elden ya da masadan) değeri herkese açılır.
          islem = 'desteyeEkle'; const dId = sec(liste('deste')); const dAcik = !!ogeBul(st, dId)?.acik;
          sonuc = S.desteyeEkle(st, ad, sec(liste('kart')), dId); ifsa = dAcik ? 'herkes' : null;
          if (!sonuc.error) sayac.desteyeEkle++;
          break;
        }
        case 12: {
          islem = 'cekAdet'; const dId = sec(liste('deste')); const dAcik = !!ogeBul(st, dId)?.acik;
          sonuc = S.cek(st, ad, dId, 'el', 1 + Math.floor(r() * 10)); ifsa = dAcik ? 'herkes' : 'sahip';
          if (!sonuc.error && sonuc.idler.length > 1) sayac.cokluCek++;
          break;
        }
        case 13: islem = 'zarlar'; sonuc = S.zarlarAt(st, ad, r); break;
        default: islem = 'zar'; sonuc = S.ekle(st, ad, { tur: 'zar', adet: 1 + Math.floor(r() * 3) }, r); break;
      }
      gizliSizmaz(st, adlar);
      for (const gozlemci of adlar) {
        const simdi = gorunenKodlar(st, gozlemci);
        const yeni = [...simdi].filter((c) => !onceKod[gozlemci].has(c));
        const izinli = !sonuc.error && (ifsa === 'herkes' || (ifsa === 'sahip' && gozlemci === ad) || (Array.isArray(ifsa) && ifsa.includes(gozlemci)));
        if (yeni.length && !izinli) assert.fail(`${gozlemci}: ${islem} sonrası açık ifşa olmadan görünür oldu: ${yeni.join(',')} (${JSON.stringify(sonuc)})`);
        for (const id of gorunenKimlikler(st, gozlemci)) gordu[gozlemci].add(id);
      }
    }
  }
  assert.ok(sayac.birlesme > 0 && sayac.ayrildiEldeKart > 0 && sayac.kapaliKoy > 0 && sayac.desteCevir > 0 && sayac.desteyeEkle > 0 && sayac.cokluCek > 0, JSON.stringify(sayac));
});

test('serbest: I2 konum — kapalı oynanan kart dizide eski yerinde değil, sonda görünür (probe senaryosu)', () => {
  const st = S.create();
  const d = yeniDeste(st, 50, 50);
  S.cevir(st, 'Ali', d);
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(S.cek(st, 'Ali', d, { x: i * 10, z: 0 }).idler[0]); // b2..b5 açık kartlar
  const [b1, b2, b3, b4] = ids;
  const veli0 = S.view(st, 'Veli').bilesenler.map((b) => b.id);
  assert.deepEqual(veli0, [d, b1, b2, b3, b4]);
  S.elineAl(st, 'Ali', b3);
  const diger = S.cek(st, 'Ali', d, 'el').idler[0];
  const y1 = S.masayaKoy(st, 'Ali', diger, 70, 0, false).id; // başka kart kapalı oyna
  const y2 = S.masayaKoy(st, 'Ali', b3, 20, 0, false).id; // b3'ün eski yeri
  for (const ad of ['Veli', 'Can']) {
    const sira = S.view(st, ad).bilesenler.map((b) => b.id);
    assert.deepEqual(sira, [d, b1, b2, b4, y1, y2]); // y2, b3'ün yerinde değil; sonda
  }
});
test('serbest: decode şişirilmiş seq\'i kullanmaz', () => {
  const st = S.decode({ seq: 9007199254740991, items: [{ id: 'b3', tur: 'pul', renk: 1, x: 0, z: 0 }] });
  assert.equal(st.seq, 4);
  assert.equal(S.ekle(st, 'Ali', { tur: 'zar' }).id, 'b4');
  assert.equal(S.decode({ seq: 5, items: [] }).seq, 5);
});

// ---------- Kısayol işlemleri: çoklu çek, desteyeEkle, zarlar, çoklu zar ----------
test('serbest: cek adet 1, 5, 10; kalan azsa kalanların hepsi; hepsi ele ve yeni kimlikle', () => {
  const st = S.create();
  const d = yeniDeste(st);
  const ustler = ogeBul(st, d).kartlar.slice(-5).reverse();
  const r = S.cek(st, 'Ali', d, 'el', 5);
  assert.equal(r.idler.length, 5);
  assert.equal(new Set(r.idler).size, 5);
  assert.deepEqual(r.idler.map((id) => ogeBul(st, id).kod), ustler); // üstten sırayla
  for (const id of r.idler) { assert.equal(ogeBul(st, id).sahip, 'Ali'); assert.equal(ogeBul(st, id).acik, false); }
  assert.equal(ogeBul(st, d).kartlar.length, 47);
  assert.equal(S.cek(st, 'Ali', d, 'el').idler.length, 1); // adet verilmezse 1
  assert.equal(S.cek(st, 'Ali', d, 'el', 10).idler.length, 10);
  ogeBul(st, d).kartlar.length = 3;
  assert.equal(S.cek(st, 'Ali', d, 'el', 10).idler.length, 3); // kalanların hepsi
  assert.equal(ogeBul(st, d), undefined); // deste bitti, silindi
  assert.deepEqual(S.cek(st, 'Ali', d, 'el', 2), YOK);
});
test('serbest: cek adet geçersizse reddedilir ve hiçbir şey değişmez; masaya yalnız tek kart', () => {
  const st = S.create();
  const d = yeniDeste(st);
  const once = JSON.stringify(st);
  for (const bozuk of [0, 11, -1, 2.5, '3', null, NaN]) assert.equal(S.cek(st, 'Ali', d, 'el', bozuk).error, 'Kart sayısı 1 ile 10 arasında olmalı.', String(bozuk));
  assert.equal(S.cek(st, 'Ali', d, { x: 1, z: 1 }, 2).error, 'Masaya tek kart çekilir.');
  for (const bozuk of [0, 31, -31, NaN, Infinity, '9', null]) assert.equal(S.cek(st, 'Ali', d, { x: 1, z: 1, aralik: bozuk }, 2).error, 'Geçersiz aralık.', String(bozuk));
  assert.equal(JSON.stringify(st), once);
  assert.equal(S.cek(st, 'Ali', d, { x: 1, z: 1 }, 1).idler.length, 1);
  st.items.push({ id: 'b900', tur: 'deste', kartlar: [], x: 0, z: 0, aci: 0, acik: false });
  assert.deepEqual(S.cek(st, 'Ali', 'b900', 'el', 3), { error: 'Deste boş.' });
});
test('serbest: çoklu çekme 300 sınırını aşmaz; deste biterse kalkan deste sayılır', () => {
  const st = S.create();
  const d = yeniDeste(st);
  for (let i = 0; i < 296; i++) S.ekle(st, 'Ali', { tur: 'pul', renk: 0 });
  assert.equal(st.items.length, 297);
  assert.match(S.cek(st, 'Ali', d, 'el', 4).error, /300/); // 297 + 4 = 301
  assert.equal(st.items.length, 297);
  assert.equal(S.cek(st, 'Ali', d, 'el', 3).idler.length, 3);
  assert.equal(st.items.length, 300);
  ogeBul(st, d).kartlar.length = 2;
  st.items.splice(st.items.findIndex((b) => b.tur === 'pul'), 2); // 298
  assert.equal(S.cek(st, 'Ali', d, 'el', 10).idler.length, 2); // 298 + 2 - 1 (deste kalkar)
});
test('serbest: desteyeEkle masadaki kartı destenin sonuna koyar ve destenin yüzünü alır', () => {
  const st = S.create();
  const d = yeniDeste(st, 0, 0);
  const k = S.cek(st, 'Ali', d, { x: 30, z: 30 }).idler[0]; // masada açık değil (deste kapalı)
  const kod = ogeBul(st, k).kod;
  assert.deepEqual(S.cevir(st, 'Ali', k), {}); // kart açık
  const n = ogeBul(st, d).kartlar.length;
  assert.deepEqual(S.desteyeEkle(st, 'Ali', k, d), {}); // açık kart, kapalı deste: kapanır
  assert.equal(ogeBul(st, k), undefined);
  assert.deepEqual(ogeBul(st, d).kartlar.at(-1), kod);
  assert.equal(ogeBul(st, d).kartlar.length, n + 1);
  assert.equal(S.view(st, 'Veli').bilesenler.find((b) => b.id === d).ust, null); // kapalı: üst görünmez
  // açık desteye kapalı kart: kart açılır, üst görünür
  S.cevir(st, 'Ali', d);
  const k2 = S.cek(st, 'Ali', d, { x: 40, z: 0 }).idler[0]; // açık deste: açık kart
  S.cevir(st, 'Ali', k2); // kapalı
  const kod2 = ogeBul(st, k2).kod;
  assert.deepEqual(S.desteyeEkle(st, 'Ali', k2, d), {});
  assert.deepEqual(S.view(st, 'Veli').bilesenler.find((b) => b.id === d).ust, kod2);
  assert.deepEqual(S.desteyeEkle(st, 'Ali', k2, d), YOK); // kart artık yok
});
test('serbest: desteyeEkle elden; başkasının eli, deste olmayan hedef ve kart olmayan hata', () => {
  const st = S.create();
  const d = yeniDeste(st, 0, 0);
  const e = S.cek(st, 'Ali', d, 'el', 2).idler;
  const kod = ogeBul(st, e[0]).kod;
  assert.deepEqual(S.desteyeEkle(st, 'Veli', e[0], d), YOK); // başkasının eli
  assert.ok(ogeBul(st, e[0]));
  S.cevir(st, 'Ali', d); // açık
  assert.deepEqual(S.desteyeEkle(st, 'Ali', e[0], d), {});
  assert.equal(ogeBul(st, e[0]), undefined);
  assert.deepEqual(S.view(st, 'Veli').bilesenler.find((b) => b.id === d).ust, kod); // açıkça ifşa
  assert.equal(S.view(st, 'Veli').bilesenler.find((b) => b.id === 'el:Ali').adet, 1);
  const p = S.ekle(st, 'Ali', { tur: 'pul', renk: 0 }).id;
  assert.deepEqual(S.desteyeEkle(st, 'Ali', p, d), YOK);
  assert.deepEqual(S.desteyeEkle(st, 'Ali', e[1], p), YOK);
  assert.deepEqual(S.desteyeEkle(st, 'Ali', e[1], 'b999'), YOK);
  assert.deepEqual(S.desteyeEkle(st, 'Ali', d, d), YOK);
  assert.deepEqual(S.desteyeEkle(st, 'Ali', 5, d), YOK);
  // başkasının eline giden deste yok: el kartı deste olarak kullanılamaz
  assert.deepEqual(S.desteyeEkle(st, 'Ali', e[1], e[1]), YOK);
});
test('serbest: zarlarAt masadaki bütün zarları atar, değerler 1-6, toplam doğru; zar yoksa hata', () => {
  const st = S.create();
  assert.deepEqual(S.zarlarAt(st, 'Ali', seeded(1)), { error: 'Masada zar yok.' });
  S.ekle(st, 'Ali', { tur: 'pul', renk: 0 });
  assert.equal(S.zarlarAt(st, 'Ali').error, 'Masada zar yok.');
  const ek = S.ekle(st, 'Ali', { tur: 'zar', adet: 4 }, seeded(2));
  assert.equal(ek.idler.length, 4);
  const r = S.zarlarAt(st, 'Ali', seeded(7));
  assert.equal(r.degerler.length, 4);
  for (const z of r.degerler) { assert.ok(z.deger >= 1 && z.deger <= 6); assert.equal(ogeBul(st, z.id).deger, z.deger); assert.equal(ogeBul(st, z.id).atis, 1); }
  assert.equal(r.toplam, r.degerler.reduce((t, z) => t + z.deger, 0));
  assert.deepEqual(r.degerler.map((z) => z.id), ek.idler);
  // atla: başkasının tuttuğu zar atılmaz
  const r2 = S.zarlarAt(st, 'Ali', seeded(8), new Set([ek.idler[0]]));
  assert.deepEqual(r2.degerler.map((z) => z.id), ek.idler.slice(1));
  assert.equal(ogeBul(st, ek.idler[0]).atis, 1);
  assert.equal(r.atlanan, 0);
  assert.equal(r2.atlanan, 1);
  assert.equal(S.zarlarAt(st, 'Ali', seeded(8), new Set(ek.idler)).error, 'Bütün zarlar başkasının elinde.');
});
test('serbest: zarlarAt en çok 20 zar atar', () => {
  const st = S.create();
  for (let i = 0; i < 4; i++) S.ekle(st, 'Ali', { tur: 'zar', adet: 6 }, seeded(i + 1));
  assert.equal(st.items.length, 24);
  const r = S.zarlarAt(st, 'Ali', seeded(3));
  assert.equal(r.degerler.length, 20);
  assert.equal(r.atlanan, 4);
});
test('serbest: ekle zar adet 1-6, tek istek; geçersiz adet ve sınır aşımında hiçbiri eklenmez', () => {
  const st = S.create();
  assert.equal(S.ekle(st, 'Ali', { tur: 'zar' }).idler, undefined); // adet yok: tek zar, eski biçim
  const r = S.ekle(st, 'Ali', { tur: 'zar', adet: 6 }, seeded(5));
  assert.equal(r.idler.length, 6);
  assert.equal(r.id, r.idler[0]);
  assert.equal(st.items.length, 7);
  assert.equal(new Set(st.items.map((b) => b.id)).size, 7);
  for (const z of st.items) assert.ok(z.deger >= 1 && z.deger <= 6);
  assert.equal(new Set(st.items.map((b) => `${b.x},${b.z}`)).size, 7); // üst üste binmez
  for (const bozuk of [0, 7, -1, 1.5, '2', null]) assert.equal(S.ekle(st, 'Ali', { tur: 'zar', adet: bozuk }).error, 'Zar sayısı 1 ile 6 arasında olmalı.', String(bozuk));
  assert.equal(st.items.length, 7);
  // verilen konum çevresine yan yana dizilir ve kırpılır
  const k = S.ekle(st, 'Ali', { tur: 'zar', adet: 3, x: 500, z: 0 });
  assert.equal(k.idler.length, 3);
  for (const id of k.idler) assert.ok(ogeBul(st, id).x <= 100);
  assert.ok('error' in S.ekle(st, 'Ali', { tur: 'zar', adet: 2, x: 'a', z: 0 }));
  // sınır: 300'ü aşacaksa hiçbiri eklenmez
  const dolu = S.create();
  for (let i = 0; i < 297; i++) S.ekle(dolu, 'Ali', { tur: 'pul', renk: 0 });
  assert.match(S.ekle(dolu, 'Ali', { tur: 'zar', adet: 4 }).error, /300/);
  assert.equal(dolu.items.length, 297);
  assert.equal(S.ekle(dolu, 'Ali', { tur: 'zar', adet: 3 }).idler.length, 3);
});

// ---------- Hazır setler ----------
const SET = require('../games/masa/setler');
const say = (kartlar) => kartlar.reduce((m, k) => ({ ...m, [k.k]: (m[k.k] || 0) + 1 }), {});

test('setler: veri tutarlı — her kartın arkası, her setin kartları var; kişiye göre adetler aralığın tamamında', () => {
  for (const [id, c] of SET.KARTLAR) assert.ok(SET.VERI.arkalar[c.arka], `${id} arkası`);
  for (const s of SET.SETLER.values()) {
    const [a, b] = s.kisi || [null, null];
    for (const p of s.parcalar) {
      if (p.kart) { assert.ok(SET.KARTLAR.has(p.kart), p.kart); continue; }
      if (p.figur) {
        assert.ok(SET.FIGURLER.includes(p.figur), `${s.id} figür ${p.figur}`);
        if (p.oyuncu) assert.ok(Array.isArray(s.oyuncuYerleri) && s.oyuncuYerleri.length >= (s.kisi ? s.kisi[1] : 1), `${s.id} oyuncu yerleri`);
        continue;
      }
      if (p.zar !== undefined) { assert.ok(Number.isInteger(p.zar) && p.zar >= 1 && p.zar <= 6); continue; }
      for (const [k, v] of p.kartlar) {
        if (k.startsWith('@')) {
          const l = (s.secim || {})[k.slice(1)];
          assert.ok(Array.isArray(l) && l.length && l.every((x) => SET.KARTLAR.has(x)), `${s.id} ${k}`);
        } else assert.ok(SET.KARTLAR.has(k), k);
        if (!Number.isInteger(v)) for (let n = a; n <= b; n++) assert.ok(Number.isInteger(v[String(n)]) && v[String(n)] >= 0, `${s.id} ${k} ${n}`);
      }
    }
    // Rol destesi kişi sayısı kadar kart (gizli rol setleri).
    if (s.kisi && ['meclis', 'vampir', 'yabanci'].includes(s.id)) for (let n = a; n <= b; n++) assert.equal(SET.setParcalari(s.id, n).parcalar.find((p) => p.tur === 'deste').kodlar.length, n, `${s.id} ${n}`);
  }
});

test('setler: her destedeki parçalar aynı biçim ve boyda (karışık deste yok)', () => {
  // Bir kod iki kez tanımlanınca (bm-kalinti: karo + jeton) karo destesine jeton karışmıştı.
  for (const s of SET.SETLER.values()) {
    const [a, b] = s.kisi || [1, 1];
    for (let n = a; n <= b; n++) {
      for (const d of SET.setParcalari(s.id, n, { rnd: seeded(n) }).parcalar.filter((p) => p.tur === 'deste')) {
        const bicimler = new Set(d.kodlar.map((k) => SET.bicimOf(k) + ':' + SET.boyOf(k)));
        assert.equal(bicimler.size, 1, `${s.id} ${n} kişi (${d.x},${d.z}): ${[...bicimler]}`);
      }
    }
  }
});
test('setler: Gizli Meclis 7 kişi — roller, yasa, oy desteleri, açık üyelik ve makam kartları, ret küpü; kişi aralığa kırpılır', () => {
  const st = S.create();
  const r = S.ekle(st, 'Ali', { tur: 'set', set: 'meclis', kisi: 7 }, seeded(3));
  assert.equal(r.kisi, 7);
  assert.equal(r.idler.length, 9);
  const [rol, uyeSadik, uyeHain, yasa, evet, hayir, baskan, sansolye, kup] = r.idler.map((id) => st.items.find((b) => b.id === id));
  assert.deepEqual(say(rol.kartlar), { 'mc-lider': 1, 'mc-hain': 2, 'mc-sadik': 4 });
  // Üyelik kartları gösterme içindir (birer tane, açık): ayrı karışık deste olsaydı rolle çelişen üyelik düşerdi.
  assert.deepEqual([uyeSadik, uyeHain].map((b) => [b.tur, b.kod.k, b.acik]), [['kart', 'mc-uye-sadik', true], ['kart', 'mc-uye-hain', true]]);
  assert.equal(kup.sekil, 'kup');
  assert.deepEqual(say(yasa.kartlar), { 'mc-reform': 6, 'mc-baski': 11 });
  assert.ok(!rol.acik && !yasa.acik && evet.acik && hayir.acik);
  assert.deepEqual(say(evet.kartlar), { 'mc-evet': 7 });
  assert.deepEqual([baskan.tur, baskan.kod, baskan.acik, sansolye.kod.k], ['kart', { k: 'mc-baskan' }, true, 'mc-sansolye']);
  assert.equal(S.ekle(S.create(), 'Ali', { tur: 'set', set: 'meclis', kisi: 3 }).kisi, 5);
  assert.equal(S.ekle(S.create(), 'Ali', { tur: 'set', set: 'meclis', kisi: 99 }).kisi, 10);
  assert.equal(S.ekle(S.create(), 'Ali', { tur: 'set', set: 'meclis' }).kisi, 5);
  const renkli = S.create();
  assert.equal(S.ekle(renkli, 'Ali', { tur: 'set', set: 'renkli', kisi: 7 }).kisi, null);
  assert.equal(renkli.items[0].kartlar.length, 84);
  assert.equal(S.ekle(S.create(), 'Ali', { tur: 'set', set: 'yok' }).error, 'Böyle bir set yok.');
  assert.equal(S.ekle(S.create(), 'Ali', { tur: 'set' }).error, 'Böyle bir set yok.');
});

test('setler: Aramızdaki Yabancı — açık yer kartları, rol destesinde kişi-1 aynı gizli yer ve bir Yabancı; yeni tur yalnız rol destesi', () => {
  const st = S.create();
  const r = S.ekle(st, 'Ali', { tur: 'set', set: 'yabanci', kisi: 6 }, seeded(5));
  const yerler = SET.SETLER.get('yabanci').secim.yer; // rol destesindeki yer kartları (ay-r-*)
  assert.equal(r.idler.length, yerler.length + 1);
  const kartlar = st.items.filter((b) => b.tur === 'kart');
  // Açık yer listesi ayrı kartlar (ay-*), rol destesininkilerle aynı yüz ama ayrı kimlik ve arka.
  assert.deepEqual(kartlar.map((b) => b.kod.k).sort(), yerler.map((k) => 'ay-' + k.slice(5)).sort());
  assert.ok(kartlar.every((b) => SET.KARTLAR.get(b.kod.k).arka === 'ay-yer'));
  assert.ok(kartlar.every((b) => b.acik));
  const deste = st.items.find((b) => b.tur === 'deste');
  assert.equal(deste.acik, false);
  const sayim = say(deste.kartlar);
  assert.equal(sayim['ay-yabanci'], 1);
  const gizli = Object.keys(sayim).filter((k) => k !== 'ay-yabanci');
  assert.equal(gizli.length, 1);
  assert.ok(yerler.includes(gizli[0]));
  assert.equal(sayim[gizli[0]], 5);
  // Kapalı destenin görünümü yerleri sızdırmaz.
  const g = S.view(st, 'Veli').bilesenler.find((b) => b.id === deste.id);
  assert.equal(g.arka, 'ay-rol');
  assert.equal(JSON.stringify(g).includes(gizli[0]), false);
  // Yeni tur: yalnız rol destesi, farklı tohumla farklı yer seçilebilir.
  const secilenler = new Set();
  for (let t = 1; t <= 12; t++) {
    const y = S.create();
    const yt = S.ekle(y, 'Ali', { tur: 'set', set: 'yabanci', kisi: 4, yeniTur: true }, seeded(t));
    assert.equal(yt.idler.length, 1);
    const d = y.items[0];
    assert.equal(d.tur, 'deste');
    assert.equal(d.kartlar.length, 4);
    secilenler.add(d.kartlar.map((k) => k.k).find((k) => k !== 'ay-yabanci'));
  }
  assert.ok(secilenler.size > 1);
  assert.equal(S.ekle(S.create(), 'Ali', { tur: 'set', set: 'renkli', yeniTur: true }).error, 'Bu sette yeni tur yok.');
});

test('setler: Yabancı yeni tur — önceki turun rol kartları ellerden, masadan ve destelerden toplanır; yer listesi kalır', () => {
  const st = S.create();
  S.ekle(st, 'Ali', { tur: 'set', set: 'yabanci', kisi: 4 }, seeded(2));
  const deste = st.items.find((b) => b.tur === 'deste');
  S.cek(st, 'Ali', deste.id, 'el');
  S.cek(st, 'Veli', deste.id, 'el');
  const masadaki = S.cek(st, 'Can', deste.id, { x: 40, z: 40 }).idler[0];
  assert.ok(st.items.find((b) => b.id === masadaki));
  // Başka bir desteye karışmış rol kartı da toplanır, destenin geri kalanı durur.
  const isk = S.ekle(st, 'Ali', { tur: 'deste', x: -60, z: 40 }, seeded(3)).id;
  st.items.find((b) => b.id === isk).kartlar.push({ k: 'ay-yabanci' });
  const yer = st.items.filter((b) => b.tur === 'kart' && !b.sahip && b.id !== masadaki).length;
  const yt = S.ekle(st, 'Ali', { tur: 'set', set: 'yabanci', kisi: 4, yeniTur: true }, seeded(9));
  assert.equal(yt.idler.length, 1);
  assert.equal(st.items.filter((b) => b.tur === 'kart' && b.sahip).length, 0);
  assert.equal(st.items.find((b) => b.id === masadaki), undefined);
  assert.equal(st.items.filter((b) => b.tur === 'kart').length, yer);
  assert.equal(st.items.find((b) => b.id === isk).kartlar.length, 52);
  const desteler = st.items.filter((b) => b.tur === 'deste' && b.id !== isk);
  assert.equal(desteler.length, 1);
  assert.equal(desteler[0].kartlar.length, 4);
});

test('setler: yeni oyun eski oyunun parçalarını kaldırır; elle eklenenler kalır', () => {
  const st = S.create();
  S.ekle(st, 'Ali', { tur: 'set', set: 'magara', kisi: 2 }, seeded(2));
  assert.ok(st.items.some((b) => b.tur === 'figur'));
  // Eski oyundan bir kart elde, bir kart masada; bir rol kartı iskambil destesine karışmış.
  const deste = st.items.find((b) => b.tur === 'deste');
  S.cek(st, 'Ali', deste.id, 'el');
  S.cek(st, 'Veli', deste.id, { x: 40, z: 40 });
  const isk = S.ekle(st, 'Ali', { tur: 'deste', x: -60, z: 40 }, seeded(3)).id;
  S.cek(st, 'Ali', isk, 'el');
  st.items.find((b) => b.id === isk).kartlar.unshift({ k: deste.kartlar[0].k });
  // Elle eklenenler: pul, zar, figür, iskambil kartı (elde).
  const pul = S.ekle(st, 'Ali', { tur: 'pul', renk: 1 }).id;
  const zar = S.ekle(st, 'Ali', { tur: 'zar' }, seeded(4)).id;
  const figur = S.ekle(st, 'Ali', { tur: 'figur', sekil: 'piyon', renk: 3 }).id;
  const elle = new Set([pul, zar, figur, isk]);
  const iskEl = st.items.find((b) => b.tur === 'kart' && b.sahip === 'Ali' && !b.kod.k).id;
  const r = S.ekle(st, 'Ali', { tur: 'set', set: 'meclis', kisi: 5 }, seeded(5));
  assert.equal(r.error, undefined);
  const yeni = new Set(r.idler);
  const eski = st.items.filter((b) => !yeni.has(b.id) && !elle.has(b.id) && b.id !== iskEl);
  assert.deepEqual(eski, []);
  for (const id of elle) assert.ok(st.items.find((b) => b.id === id), id);
  assert.equal(st.items.find((b) => b.id === isk).kartlar.length, 51); // karışan rol kartı düştü
  assert.ok(st.items.find((b) => b.id === iskEl)); // eldeki iskambil kartı kalır
  assert.ok(!st.items.some((b) => b.tur === 'kart' && b.kod.k && !b.kod.k.startsWith('mc-')));
});

test('setler: setle gelen figür işareti kayıttan döner, görünüme girmez', () => {
  const st = S.create();
  S.ekle(st, 'Ali', { tur: 'set', set: 'vampir', kisi: 8 });
  const f = st.items.find((b) => b.tur === 'figur');
  assert.equal(f.oyun, true);
  assert.equal(S.decode(S.encode(st)).items.find((b) => b.id === f.id).oyun, true);
  assert.equal('oyun' in S.view(st, 'Ali').bilesenler.find((b) => b.id === f.id), false);
  const elle = S.ekle(st, 'Ali', { tur: 'figur', sekil: 'ev', renk: 2 }).id;
  assert.equal('oyun' in S.decode(S.encode(st)).items.find((b) => b.id === elle), false);
});

test('setler: sınır aşılırsa set hiç eklenmez', () => {
  const st = S.create();
  for (let i = 0; i < S.LIMIT.BILESEN - 3; i++) S.ekle(st, 'Ali', { tur: 'pul', renk: 0 });
  const once = st.items.length;
  assert.match(S.ekle(st, 'Ali', { tur: 'set', set: 'meclis', kisi: 5 }).error, /en fazla/);
  assert.equal(st.items.length, once);
});

test('setler: görünüm — kapalı set kartı ve destesi yalnız arka yüzle, açığı kodla; başkasının eli arka sayılarıyla', () => {
  const st = S.create();
  const { idler } = S.ekle(st, 'Ali', { tur: 'set', set: 'meclis', kisi: 5 }, seeded(4));
  const [rol, , uyeHain, yasa, evet] = idler;
  const v = (ad) => S.view(st, ad).bilesenler;
  const g = (ad, id) => v(ad).find((b) => b.id === id);
  assert.deepEqual([g('Veli', rol).arka, g('Veli', rol).ust, g('Veli', yasa).arka], ['mc-rol', null, 'mc-yasa']);
  assert.equal(g('Veli', evet).arka, undefined);
  assert.deepEqual(g('Veli', evet).ust, { k: 'mc-evet' });
  // Masaya kapalı çekilen kart: kod yok, arka var; çevrilince kod var, arka yok.
  const [kart] = S.cek(st, 'Ali', yasa, { x: 10, z: 10 }).idler;
  assert.deepEqual([g('Veli', kart).kod, g('Veli', kart).arka], [null, 'mc-yasa']);
  S.cevir(st, 'Ali', kart);
  assert.equal(g('Veli', kart).arka, undefined);
  assert.ok(g('Veli', kart).kod.k === 'mc-reform' || g('Veli', kart).kod.k === 'mc-baski');
  // Ali'nin eli: rol + üyelik + 1 iskambil; Veli yalnız sayıları görür (sıra yok).
  S.cek(st, 'Ali', rol, 'el');
  S.elineAl(st, 'Ali', uyeHain);
  const d = S.ekle(st, 'Ali', { tur: 'deste' }).id;
  S.cek(st, 'Ali', d, 'el');
  assert.deepEqual(v('Veli').find((b) => b.tur === 'el'), { id: 'el:Ali', tur: 'el', sahip: 'Ali', adet: 3, arkalar: { 'mc-rol': 1, 'mc-uye': 1 } });
  // Ali kendi elindeki set kartını kodla görür.
  assert.ok(v('Ali').some((b) => b.sahip === 'Ali' && b.kod && b.kod.k && b.kod.k.startsWith('mc-')));
});

test('setler: kayıt set kartlarını korur, bilinmeyen set kartını atar', () => {
  const st = S.create();
  S.ekle(st, 'Ali', { tur: 'deste', x: 80, z: 50 }); // set kartı olmayan da korunur
  S.ekle(st, 'Ali', { tur: 'set', set: 'vampir', kisi: 8 });
  const geri = S.decode(S.encode(st));
  assert.deepEqual(geri.items, st.items);
  const bozuk = S.encode(st);
  bozuk.items[1].kartlar.push({ k: 'yok-boyle' });
  bozuk.items.push({ id: 'b999', tur: 'kart', kod: { k: 'mc-sadik', r: 'x' }, x: 0, z: 0, aci: 0, acik: false, sahip: null });
  const g = S.decode(bozuk);
  assert.deepEqual(g.items.slice(0, -1), st.items); // tanınmayan kart düşer, deste kalır
  assert.deepEqual(g.items.at(-1).kod, { k: 'mc-sadik' }); // kart temiz koda iner
});

test('kart sınırı: deste ekleyip birleştirerek aşılamaz; sınırdaki masa kayıttan eksiksiz döner', () => {
  const st = S.create();
  let r;
  for (let i = 0; i < 60; i++) {
    r = S.ekle(st, 'Ali', { tur: 'deste', x: 0, z: 0 });
    if (r.error) break;
    if (i) assert.ok(S.birak(st, 'Ali', r.id, 0, 0).birlesti);
  }
  assert.deepEqual(r, { error: 'Masada en fazla 2000 kart olabilir.' });
  assert.equal(st.items.length, 1);
  assert.equal(st.items[0].kartlar.length, 38 * 52);
  assert.deepEqual(S.ekle(st, 'Ali', { tur: 'set', set: 'renkli' }), { error: 'Masada en fazla 2000 kart olabilir.' });
  assert.deepEqual(S.decode(S.encode(st)).items, st.items);
});

test('yeni tur: parça sınırındaki masada da eski turun kartlarını toplayıp yenisini koyar', () => {
  const st = S.create();
  S.ekle(st, 'Ali', { tur: 'set', set: 'yabanci', kisi: 5 });
  while (st.items.length < S.LIMIT.BILESEN) assert.ok(!S.ekle(st, 'Ali', { tur: 'pul', renk: 1 }).error);
  const r = S.ekle(st, 'Ali', { tur: 'set', set: 'yabanci', kisi: 5, yeniTur: true });
  assert.equal(r.error, undefined);
  assert.equal(st.items.length, S.LIMIT.BILESEN);
});

// ---------- Karolar, jetonlar, figürler ----------
const karo = (st, k, x, z, acik = true) => {
  const id = 'b' + st.seq++;
  st.items.push({ id, tur: 'kart', kod: { k }, x, z, aci: 0, acik, sahip: null });
  return st.items.at(-1);
};

test('figür: geçerli biçim ve renk eklenir; geçersizi reddedilir; kayıttan aynı döner', () => {
  const st = S.create();
  const { id } = S.ekle(st, 'Ali', { tur: 'figur', sekil: 'isci', renk: 3, x: 5, z: -4 });
  assert.deepEqual(S.view(st, 'Veli').bilesenler[0], { id, tur: 'figur', sekil: 'isci', renk: 3, x: 5, z: -4, aci: 0 });
  assert.equal(S.ekle(st, 'Ali', { tur: 'figur', sekil: 'ejder', renk: 0 }).error, 'Geçersiz figür.');
  assert.equal(S.ekle(st, 'Ali', { tur: 'figur', sekil: 'ev', renk: 14 }).error, 'Geçersiz figür rengi.');
  assert.equal(S.ekle(st, 'Ali', { tur: 'figur', sekil: 'ev' }).error, 'Geçersiz figür rengi.');
  S.dondur(st, 'Ali', id, 1);
  const geri = S.decode(S.encode(st));
  assert.deepEqual(geri.items, st.items);
  assert.equal(S.decode({ items: [{ id: 'b1', tur: 'figur', sekil: 'yok', renk: 0, x: 0, z: 0 }] }).items.length, 0);
  // Figür birleşmez, desteye girmez; bırakınca yalnız yeri değişir.
  assert.deepEqual(S.birak(st, 'Ali', id, 10, 10), {});
  assert.deepEqual([st.items[0].x, st.items[0].z], [10, 10]);
});

test('döndür: kart ve kare karo 90, altıgen 60, figür 30 derece; yuvarlak jeton, zar ve pul döndürülmez', () => {
  const st = S.create();
  const kart = S.ekle(st, 'Ali', { tur: 'deste' }).id;
  const hex = karo(st, 'kr-orman', 30, 0);
  const kare = karo(st, 'bm-tunel', 50, 0);
  const jeton = karo(st, 'yk-odun', 70, 0);
  const fig = S.ekle(st, 'Ali', { tur: 'figur', sekil: 'yol', renk: 1, x: 0, z: 30 }).id;
  const zar = S.ekle(st, 'Ali', { tur: 'zar', x: 0, z: -30 }).id;
  const aci = (id) => st.items.find((b) => b.id === id).aci;
  S.dondur(st, 'Ali', kart, 1); assert.equal(aci(kart), 90);
  S.dondur(st, 'Ali', hex.id, 1); S.dondur(st, 'Ali', hex.id, 1); assert.equal(hex.aci, 120);
  S.dondur(st, 'Ali', kare.id, -1); assert.equal(kare.aci, 270);
  for (let i = 0; i < 12; i++) S.dondur(st, 'Ali', fig, 1);
  assert.equal(aci(fig), 0); // 12 x 30 = 360: [0, 360) içinde kalır
  S.dondur(st, 'Ali', fig, -1); assert.equal(aci(fig), 330);
  assert.equal(S.dondur(st, 'Ali', jeton.id, 1).error, 'Bu parça döndürülemez.');
  assert.equal(S.dondur(st, 'Ali', zar, 1).error, 'Bu parça döndürülemez.');
  assert.equal(S.dondur(st, 'Ali', 'yok', 1).error, 'Bu parça bulunamadı.');
  // Elimdeki kart döndürülmez (masada değil).
  S.elineAl(st, 'Ali', kare.id);
  assert.equal(S.dondur(st, 'Ali', kare.id, 1).error, 'Bu parça bulunamadı.');
  // Ele alınan karo düzlenir: masaya geri konunca döndürülmüş gelmez.
  assert.equal(kare.aci, 0);
});

test('bırak: jeton yalnız jeton yığınına, karo yalnız karo yığınına girer', () => {
  const st = S.create();
  st.items.push({ id: 'b90', tur: 'deste', kartlar: [{ k: 'kr-orman' }, { k: 'kr-bag' }], x: 0, z: 0, aci: 0, acik: false });
  st.items.push({ id: 'b91', tur: 'deste', kartlar: [{ k: 'kr-tuz' }, { k: 'kr-tuz' }], x: 20, z: 0, aci: 0, acik: true });
  st.seq = 100;
  const jeton = karo(st, 'kr-tuz', 40, 40);
  // Karo yığınının dibine (aynı yüz yönüyle bile) bırakılan jeton birleşmez.
  jeton.acik = false;
  assert.deepEqual(S.birak(st, 'Ali', jeton.id, 1, 1), {});
  assert.ok(st.items.includes(jeton));
  // Jeton yığınına bırakınca girer.
  jeton.acik = true;
  assert.deepEqual(S.birak(st, 'Ali', jeton.id, 21, 1), { birlesti: 'b91' });
  assert.equal(st.items.find((b) => b.id === 'b91').kartlar.length, 3);
  // Karo karo yığınına girer.
  const k = karo(st, 'kr-ova', 50, 50, false);
  assert.deepEqual(S.birak(st, 'Ali', k.id, 2, -1), { birlesti: 'b90' });
  // İskambil kartı iskambil destesine girmeye devam eder; jeton yığınına girmez.
  const d = S.ekle(st, 'Ali', { tur: 'deste', x: -40, z: 0 }).id;
  const c = S.cek(st, 'Ali', d, { x: -60, z: 0 }).idler[0];
  st.items.find((b) => b.id === c).acik = true;
  assert.deepEqual(S.birak(st, 'Ali', c, 19, 0), {});
  st.items.find((b) => b.id === c).acik = false;
  assert.deepEqual(S.birak(st, 'Ali', c, -41, 0), { birlesti: d });
});

test('elden yığına: aynı biçimli, aynı yüzlü yığına bırakılan kart yığına girer; desteyeEkle biçim farkını reddeder', () => {
  const st = S.create();
  st.items.push({ id: 'b90', tur: 'deste', kartlar: [{ k: 'kr-orman' }, { k: 'kr-bag' }], x: 0, z: 0, aci: 0, acik: false });
  st.items.push({ id: 'b91', tur: 'deste', kartlar: [{ k: 'kr-tuz' }, { k: 'kr-tuz' }], x: 20, z: 0, aci: 0, acik: true });
  st.items.push({ id: 'b92', tur: 'kart', kod: { k: 'kr-tuz' }, x: 0, z: 0, aci: 0, acik: false, sahip: 'Ali' });
  st.items.push({ id: 'b93', tur: 'kart', kod: { k: 'kr-tuz' }, x: 0, z: 0, aci: 0, acik: false, sahip: 'Ali' });
  st.items.push({ id: 'b94', tur: 'kart', kod: { k: 'kr-ova' }, x: 0, z: 0, aci: 0, acik: false, sahip: 'Ali' });
  st.seq = 100;
  // Jeton altıgen desteye eklenmez (destenin görünüşü bozulmasın), jeton yığınına eklenir.
  assert.match(S.desteyeEkle(st, 'Ali', 'b92', 'b90').error, /biçimi farklı/);
  assert.equal(st.items.find((b) => b.id === 'b90').kartlar.length, 2);
  assert.deepEqual(S.desteyeEkle(st, 'Ali', 'b92', 'b91'), {});
  // Elden açık bırakılan jeton açık jeton yığınına girer (ödeme): ayrı parça kalmaz.
  assert.deepEqual(S.masayaKoy(st, 'Ali', 'b93', 21, 1, true), { birlesti: 'b91' });
  assert.equal(st.items.find((b) => b.id === 'b91').kartlar.length, 4);
  assert.ok(!st.items.some((b) => b.id === 'b93'));
  // Açık karo kapalı karo destesinin üstüne bırakılınca birleşmez (yüzü farklı), masada kalır.
  const r = S.masayaKoy(st, 'Ali', 'b94', 1, 0, true);
  assert.ok(r.id && !r.birlesti);
  assert.equal(st.items.find((b) => b.id === 'b90').kartlar.length, 2);
});

test('cek: masaya açık çekme (hedef.acik) kapalı destenin kartını açık koyar; varsayılan destenin yüzü', () => {
  const st = S.create();
  const d = S.ekle(st, 'Ali', { tur: 'deste', x: 0, z: 0 }).id;
  const [k1] = S.cek(st, 'Ali', d, { x: 10, z: 0 }).idler;
  assert.equal(st.items.find((b) => b.id === k1).acik, false);
  const [k2] = S.cek(st, 'Ali', d, { x: 20, z: 0, acik: true }).idler;
  const k = st.items.find((b) => b.id === k2);
  assert.equal(k.acik, true);
  assert.ok(S.view(st, 'Veli').bilesenler.find((b) => b.id === k2).kod); // herkes görür
  const [k3] = S.cek(st, 'Ali', d, { x: 30, z: 0, acik: 'evet' }).idler; // yalnız true açar
  assert.equal(st.items.find((b) => b.id === k3).acik, false);
});

test('ayrıldı: el biçim başına ayrı kapalı destelere toplanır (jeton karo ve kartla karışmaz)', () => {
  const st = S.create();
  for (const k of ['kr-tuz', 'kr-uzum', 'kr-orman', 'kr-o01', 'kr-o02']) st.items.push({ id: 'b' + st.seq++, tur: 'kart', kod: { k }, x: 0, z: 0, aci: 0, acik: false, sahip: 'Ali' });
  S.ayrildi(st, 'Ali');
  const desteler = st.items.filter((b) => b.tur === 'deste');
  assert.equal(desteler.length, 3);
  assert.deepEqual(desteler.map((d) => d.kartlar.length).sort(), [1, 2, 2]);
  for (const d of desteler) assert.equal(new Set(d.kartlar.map((k) => k.k.slice(0, 4))).size >= 1 && d.acik, false);
  assert.equal(new Set(desteler.map((d) => d.x)).size, 3); // üst üste değil
  assert.ok(!st.items.some((b) => b.tur === 'kart'));
});

test('karo yapışması: altıgen altı komşu yuvaya, kare dört yana oturur; dolu yuva ve uzak bırakma oturmaz', () => {
  const st = S.create();
  karo(st, 'kr-baskent', 0, 0);
  const ara = Math.round(Math.sqrt(3) * 6 * 10) / 10; // boy 12: merkezler arası √3·6
  const a = karo(st, 'kr-orman', 50, 50);
  S.birak(st, 'Ali', a.id, 9.6, 1.2); // sağ komşuya yakın
  assert.deepEqual([a.x, a.z], [ara, 0]);
  const b = karo(st, 'kr-bag', 50, 50);
  S.birak(st, 'Ali', b.id, 5.5, 8.4); // sağ alt (60°) yuvası
  assert.deepEqual([b.x, b.z], [Math.round(Math.cos(Math.PI / 3) * ara * 10) / 10, Math.round(Math.sin(Math.PI / 3) * ara * 10) / 10]);
  // Dolu yuvanın üstüne bırakılan karo yuvaya oturtulmaz: bırakıldığı yerde kalır.
  const c = karo(st, 'kr-ova', 50, 50);
  S.birak(st, 'Ali', c.id, ara + 0.3, 0.2);
  assert.deepEqual([c.x, c.z], [Math.round((ara + 0.3) * 10) / 10, 0.2]);
  // Uzağa bırakılan oturmaz.
  const d = karo(st, 'kr-tuzla', 50, 50);
  S.birak(st, 'Ali', d.id, 40, -30);
  assert.deepEqual([d.x, d.z], [40, -30]);
  // Kare karolar kenar kenara; jeton karoya yapışmaz.
  const giris = karo(st, 'bm-giris', -60, 0);
  const t = karo(st, 'bm-tunel', 0, 50);
  S.birak(st, 'Ali', t.id, -60.8, 10.5);
  assert.deepEqual([t.x, t.z], [-60, 12]);
  void giris;
  const j = karo(st, 'kr-s3', 50, 50);
  S.birak(st, 'Ali', j.id, 9.9, 0.4);
  assert.deepEqual([j.x, j.z], [9.9, 0.4]);
  // Elden masaya konan karo da oturur.
  const e = karo(st, 'kr-ocak', 0, 0);
  S.elineAl(st, 'Ali', e.id);
  const r = S.masayaKoy(st, 'Ali', e.id, -ara + 0.6, -0.7, true);
  const konan = st.items.find((x) => x.id === r.id);
  assert.deepEqual([konan.x, konan.z], [-ara, 0]);
});

test('setler: Vampirler anlatıcılı — rol kartı oyuncu kadar, piyon anlatıcı dahil herkese, masada ve üst üste binmeden', () => {
  for (let n = 5; n <= 16; n++) {
    const { parcalar } = SET.setParcalari('vampir', n, { rnd: seeded(1), renkler: [4, 2] });
    const p = parcalar.filter((x) => x.tur === 'figur');
    assert.equal(parcalar.find((x) => x.tur === 'deste').kodlar.length, n);
    assert.equal(p.length, n + 1);
    assert.ok(p.every((x) => Number.isInteger(x.renk) && x.renk < SET.FIGUR_RENK));
    if (n < 10) assert.equal(new Set(p.map((x) => x.renk)).size, n + 1);
    for (const a of p) for (const b of p) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 7, `${n}: piyonlar yakın`);
  }
});

test('setler: oyuncu taşları masadakilerin renginde; eksik renk kullanılmayan en küçükle tamamlanır', () => {
  const sp = (renkler, n = 3) => SET.setParcalari('kervan', n, { rnd: seeded(1), renkler }).parcalar.filter((p) => p.tur === 'figur' && p.sekil === 'piyon');
  // Piyonlar oyuncu yerlerinde, sırayla: 1. yer 3 (Ali'nin rengi), 2. yer 1, 3. yer kullanılmayan en küçük (0).
  assert.deepEqual(sp([3, 1]).map((p) => p.renk), [3, 1, 0]);
  assert.deepEqual(sp([]).map((p) => p.renk), [0, 1, 2]);
  assert.deepEqual(sp(undefined).map((p) => p.renk), [0, 1, 2]);
  // Bozuk/yinelenen/aralık dışı renkler atlanır.
  assert.deepEqual(sp([4, 4, -1, 10, 'x', 2.5, 7]).map((p) => p.renk), [4, 7, 0]);
  // Sunucu yolu: spec.renkler modelden geçer.
  const st = S.create();
  S.ekle(st, 'Ali', { tur: 'set', set: 'magara', kisi: 2, renkler: [6, 2] }, seeded(2));
  assert.deepEqual(st.items.filter((x) => x.tur === 'figur' && x.sekil === 'piyon').map((x) => x.renk), [6, 2]);
});

test('setler: Batık Mağara, Yayla Köyü, Kervan Yolu kişi aralığında kurulur; oyuncu figürleri oyuncu renginde', () => {
  const beklenen = {
    magara: { desteler: { 'Karolar': 28, 'Tehlike': 25 }, figur: (n) => ({ piyon: n, canavar: 3 }), zar: 2 },
    yayla: { desteler: { 'Köy': 48 }, figur: (n) => ({ isci: 4 * n, kup: 1, piyon: 1 }), zar: 0 },
    kervan: { desteler: { 'Arazi': 30, 'Sayılar': 30, 'Siparişler': 20 }, figur: (n) => ({ piyon: n, ev: 5 * n, kale: 2 * n, canavar: 1 }), zar: 2 },
  };
  for (const [id, b] of Object.entries(beklenen)) {
    const s = SET.SETLER.get(id);
    for (let n = s.kisi[0]; n <= s.kisi[1]; n++) {
      const st = S.create();
      const r = S.ekle(st, 'Ali', { tur: 'set', set: id, kisi: n }, seeded(n));
      assert.ok(!r.error, `${id} ${n}`);
      assert.ok(st.items.length <= S.LIMIT.BILESEN);
      for (const it of st.items) assert.ok(Math.abs(it.x) <= S.MASA.x && Math.abs(it.z) <= S.MASA.z, `${id} masada`);
      const sekiller = {};
      for (const f of st.items.filter((x) => x.tur === 'figur')) sekiller[f.sekil] = (sekiller[f.sekil] || 0) + 1;
      assert.deepEqual(sekiller, b.figur(n), `${id} ${n} figür`);
      // Oyuncu figürleri: her oyuncunun kendi rengi (0..n-1); nötrler 10+.
      const renkler = new Set(st.items.filter((x) => x.tur === 'figur' && x.renk < 10).map((x) => x.renk));
      assert.deepEqual([...renkler].sort(), [...Array(n).keys()]);
      assert.equal(st.items.filter((x) => x.tur === 'zar').length, b.zar);
      const sp = SET.setParcalari(id, n, { rnd: seeded(1) });
      const adlar = s.parcalar.filter((p) => p.kartlar).map((p) => p.ad);
      const desteler = sp.parcalar.filter((p) => p.tur === 'deste');
      for (const [ad, adet] of Object.entries(b.desteler)) assert.equal(desteler[adlar.indexOf(ad)].kodlar.length, adet, `${id} ${ad}`);
      // Kapalı desteler karışık, açık jeton yığınları tek tür.
      for (const d of st.items.filter((x) => x.tur === 'deste' && x.acik)) assert.equal(new Set(d.kartlar.map((k) => k.k)).size, 1);
    }
  }
  // Biçimler: karo ve jetonlar doğru biçimde.
  assert.equal(SET.bicimOf({ k: 'bm-kavsak' }), 'kare');
  assert.equal(SET.bicimOf({ k: 'kr-ova' }), 'altigen');
  assert.equal(SET.bicimOf({ k: 'yk-bal' }), 'yuvarlak');
  assert.equal(SET.bicimOf({ k: 'yk-k-han' }), 'kart');
  assert.equal(SET.bicimOf({ r: 3, s: 'S' }), 'kart');
});

test('serbest: masaya birden çok kart aralıkla yan yana açılır, üstten sırayla; kenarı aşan kırpılır', () => {
  const st = S.create();
  const d = yeniDeste(st);
  const ustler = ogeBul(st, d).kartlar.slice(-4).reverse();
  const r = S.cek(st, 'Ali', d, { x: 10, z: 5, acik: true, aralik: 9 }, 4);
  assert.deepEqual(r.idler.map((id) => ogeBul(st, id).kod), ustler);
  assert.deepEqual(r.idler.map((id) => [ogeBul(st, id).x, ogeBul(st, id).z]), [[10, 5], [19, 5], [28, 5], [37, 5]]);
  for (const id of r.idler) { assert.equal(ogeBul(st, id).acik, true); assert.equal(ogeBul(st, id).sahip, null); }
  assert.equal(ogeBul(st, d).kartlar.length, 48);
  const sol = S.cek(st, 'Ali', d, { x: -90, z: 0, acik: true, aralik: -9 }, 3);
  assert.deepEqual(sol.idler.map((id) => ogeBul(st, id).x), [-90, -99, -100]); // masanın kenarına kırpılır
  ogeBul(st, d).kartlar.length = 2;
  assert.equal(S.cek(st, 'Ali', d, { x: 0, z: 0, acik: true, aralik: 9 }, 10).idler.length, 2); // kalanların hepsi
  assert.equal(ogeBul(st, d), undefined);
});

// ---------- Tek kartın üstüne bırakma ----------
test('serbest: tek kartın üstüne bırakılan kart onunla deste olur; hedefin yerini, açısını, yüzünü ve sırasını alır', () => {
  const st = S.create();
  const d = yeniDeste(st, -60, 0);
  const [alt, ust] = S.cek(st, 'Ali', d, { x: 20, z: 10, acik: true, aralik: 25 }, 2).idler; // alt (20,10), ust (45,10)
  const altKod = ogeBul(st, alt).kod, ustKod = ogeBul(st, ust).kod;
  S.dondur(st, 'Ali', alt, 1);
  const sira = st.items.findIndex((b) => b.id === alt);
  const r = S.birak(st, 'Ali', ust, 24, 13);
  assert.ok(r.birlesti && r.birlesti !== alt && r.birlesti !== ust);
  const yeni = ogeBul(st, r.birlesti);
  assert.deepEqual(yeni, { id: r.birlesti, tur: 'deste', kartlar: [altKod, ustKod], x: 20, z: 10, aci: 90, acik: true });
  assert.equal(st.items.indexOf(yeni), sira);
  assert.equal(ogeBul(st, alt), undefined);
  assert.equal(ogeBul(st, ust), undefined);
  // Herkes açık destenin üstünde bırakılan kartı görür.
  assert.deepEqual(S.view(st, 'Veli').bilesenler.find((b) => b.id === r.birlesti).ust, ustKod);
  // Yeni desteye üçüncü kart da girer; deste tek kartın üstüne bırakılınca kart altta kalır.
  const uc = S.cek(st, 'Ali', d, { x: 50, z: -30, acik: true }).idler[0];
  assert.deepEqual(S.birak(st, 'Ali', uc, 21, 10), { birlesti: r.birlesti });
  assert.equal(yeni.kartlar.length, 3);
  const tek = S.cek(st, 'Ali', d, { x: -20, z: -30 }).idler[0]; // kapalı
  const tekKod = ogeBul(st, tek).kod;
  const r2 = S.birak(st, 'Ali', d, -18, -30);
  assert.equal(ogeBul(st, r2.birlesti).kartlar[0], tekKod);
  assert.equal(ogeBul(st, r2.birlesti).kartlar.length, 49);
});
test('serbest: tek kartla birleşme — uzak, yüzü farklı, biçimi farklı ya da başkasının tuttuğu kartla olmaz', () => {
  const st = S.create();
  const d = yeniDeste(st, -60, 0);
  const [a, b, c] = S.cek(st, 'Ali', d, { x: 0, z: 0, acik: true, aralik: 20 }, 3).idler; // a (0,0), b (20,0), c (40,0)
  assert.deepEqual(S.birak(st, 'Ali', b, 7, 0), {}); // YAPISMA'dan uzak
  S.cevir(st, 'Ali', b);
  assert.deepEqual(S.birak(st, 'Ali', b, 1, 0), {}); // kapalı kart açık kartın üstünde birleşmez
  S.cevir(st, 'Ali', b);
  S.tasi(st, 'Ali', b, 20, 0);
  assert.deepEqual(S.birak(st, 'Ali', b, 41, 0, new Set([c])), {}); // c başkasının elinde (havada)
  assert.ok(ogeBul(st, b) && ogeBul(st, c));
  // Jeton iskambil kartının, karo jetonun üstünde birleşmez; jeton yalnız üst üste gelince yığılır.
  const karoKoy = (k, x, z) => { const id = 'b' + st.seq++; st.items.push({ id, tur: 'kart', kod: { k }, x, z, aci: 0, acik: true, sahip: null }); return id; };
  const j1 = karoKoy('kr-tuz', 0, 40), j2 = karoKoy('kr-tuz', 30, 40), t = karoKoy('kr-orman', 60, 40);
  assert.deepEqual(S.birak(st, 'Ali', j2, 1, 1), {}); // iskambil kartı a (0,0) uzak; j1 (0,40) çok uzak
  assert.deepEqual(S.birak(st, 'Ali', j2, 4, 40), {}); // jetonun boyundan (4) yarısından uzak: yan yana kalır
  assert.ok(S.birak(st, 'Ali', j2, 1, 40).birlesti); // üstüne gelince yığılır
  assert.equal(ogeBul(st, j1), undefined);
  assert.deepEqual(S.birak(st, 'Ali', t, 2, 0), {}); // karo iskambil kartının üstünde birleşmez
  // Yan yana dizilen karolar (kare: kenar = boy) yığılmaz.
  const k1 = karoKoy('bm-tunel', -40, -40), k2 = karoKoy('bm-tunel', 0, -40);
  S.birak(st, 'Ali', k2, -40 + 12, -40);
  assert.ok(ogeBul(st, k1) && ogeBul(st, k2));
});
test('serbest: elden tek kartın üstüne konan kart onunla deste olur', () => {
  const st = S.create();
  const d = yeniDeste(st, -60, 0);
  const masadaki = S.cek(st, 'Ali', d, { x: 10, z: 10, acik: true }).idler[0];
  const elde = S.cek(st, 'Ali', d, 'el').idler[0];
  const kod = ogeBul(st, elde).kod;
  const r = S.masayaKoy(st, 'Ali', elde, 12, 11, true);
  assert.ok(r.birlesti);
  assert.deepEqual(ogeBul(st, r.birlesti).kartlar.at(-1), kod);
  assert.equal(ogeBul(st, masadaki), undefined);
  assert.equal(ogeBul(st, elde), undefined);
  // Başkasının tuttuğu kartın üstüne konmaz; kapalı konan açık kartla birleşmez.
  const k2 = S.cek(st, 'Ali', d, { x: 40, z: 10, acik: true }).idler[0];
  const e2 = S.cek(st, 'Ali', d, 'el').idler[0];
  assert.ok(S.masayaKoy(st, 'Ali', e2, 40, 10, true, new Set([k2])).id);
  const e3 = S.cek(st, 'Ali', d, 'el').idler[0];
  assert.ok(S.masayaKoy(st, 'Ali', e3, 40, 10, false).id);
});
