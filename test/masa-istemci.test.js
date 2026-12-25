// Masa istemcisinin saf parçaları: sahne yerleşimi, fark, kamera, girdi.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const yukle = (f) => import('../public/masa/' + f + '.mjs');

test('layout: ben alt kenarda, başkasının eli kapalı ve koltuğunda', async () => {
  const { layout } = await yukle('sahne/serbest');
  const { MASA } = await yukle('kamera');
  const durum = { bilesenler: [
    { id: 'b1', tur: 'kart', x: 5, z: 6, aci: 0, acik: false, kod: null },
    { id: 'b2', tur: 'deste', x: 0, z: 0, aci: 0, acik: false, adet: 10, ust: null },
    { id: 'b3', tur: 'pul', x: 1, z: 1, renk: 2 },
    { id: 'b4', tur: 'zar', x: 2, z: 2, deger: 4, atis: 1 },
    { id: 'b5', tur: 'tahta', x: 0, z: 0, aci: 0, resim: 'card-img/x' },
    { id: 'b6', tur: 'kart', sahip: 'Ben', kod: { r: 5, s: 'H' } },
    { id: 'el:Ali', tur: 'el', sahip: 'Ali', adet: 3 },
    { id: 'el:Veli', tur: 'el', sahip: 'Veli', adet: 2 },
  ] };
  const s = layout(durum, { ben: 'Ben', oturanlar: ['Ali', 'Ben'] });
  const y = (id) => s.masa.find((b) => b.id === id).konum[1];
  assert.equal(y('b1'), 0.05); assert.equal(y('b3'), 0.4); assert.equal(y('b4'), 1.6); assert.equal(y('b5'), 0.01);
  assert.equal(y('b2'), 10 * 0.03);
  const ali = s.masa.filter((b) => b.sahip === 'Ali');
  assert.equal(ali.length, 3);
  assert.deepEqual(ali.map((b) => b.id), ['el:Ali:0', 'el:Ali:1', 'el:Ali:2']);
  assert.ok(ali.every((b) => b.kod === null && b.acik === false));
  assert.ok(Math.abs(Math.hypot(ali[1].konum[0] - ali[0].konum[0], ali[1].konum[2] - ali[0].konum[2]) - 3) < 0.1);
  // Ali, Ben'in karşısında (2 kişi): üst kenar
  assert.ok(ali[1].konum[2] < 0);
  // oturanlarda olmayan Veli de koltuk alır
  assert.equal(s.masa.filter((b) => b.sahip === 'Veli').length, 2);
  // kendi kartım yalnız el listesinde, açık
  assert.equal(s.el.length, 1); assert.equal(s.el[0].acik, true);
  assert.ok(!s.masa.some((b) => b.id === 'b6'));
  // ben alt kenarda
  const benElim = layout({ bilesenler: [{ id: 'el:Ben', tur: 'el', sahip: 'Ben', adet: 1 }] }, { ben: 'Ben', oturanlar: ['Ben', 'Ali'] });
  assert.ok(benElim.masa.length <= 1);
  const solo = layout({ bilesenler: [{ id: 'el:Ali', tur: 'el', sahip: 'Ali', adet: 1 }] }, { ben: 'Ben', oturanlar: ['Ben', 'Ali'] });
  assert.ok(solo.masa[0].konum[2] < 0 && MASA.z + 8 > 0);
});

test('layout: ben koltuğu [0, *, MASA.z + 8]', async () => {
  const { layout } = await yukle('sahne/serbest');
  const { MASA } = await yukle('kamera');
  // ben'in koltuğu diğerlerinin koltuğu hesabında dolaylı; 3 kişide Ali ve Veli üst yarıda ya da yanlarda
  const s = layout({ bilesenler: [{ id: 'el:Ali', tur: 'el', sahip: 'Ali', adet: 1 }, { id: 'el:Veli', tur: 'el', sahip: 'Veli', adet: 1 }] },
    { ben: 'Ben', oturanlar: ['Ben', 'Ali', 'Veli'] });
  const [a, v] = ['Ali', 'Veli'].map((n) => s.masa.find((b) => b.sahip === n).konum);
  assert.ok(a[0] > 0 && v[0] < 0); // saat yönünde dağılım, simetrik
  assert.ok(Math.abs(a[0] + v[0]) < 1e-6);
  assert.ok(Math.abs(a[2] - v[2]) < 1e-6 && a[2] < MASA.z + 8);
  // eller: başkalarının el özeti (etiket ve kamera için), benim elim yok.
  assert.deepEqual(s.eller.map((e) => [e.sahip, e.adet]), [['Ali', 1], ['Veli', 1]]);
  assert.ok(Math.abs(s.eller[0].x - a[0]) < 1e-9 && Math.abs(s.eller[0].z - a[2]) < 1e-9);
});

test('layout: el sıralaması S, H, D, C; joker sonda', async () => {
  const { layout } = await yukle('sahne/serbest');
  const kodlar = [{ r: 14, s: 'C' }, { r: 2, s: 'S' }, { j: 1 }, { r: 5, s: 'H' }];
  const durum = { bilesenler: kodlar.map((kod, i) => ({ id: 'k' + i, tur: 'kart', sahip: 'Ben', kod })) };
  const { el } = layout(durum, { ben: 'Ben', oturanlar: ['Ben'] });
  assert.deepEqual(el.map((b) => b.kod), [{ r: 2, s: 'S' }, { r: 5, s: 'H' }, { r: 14, s: 'C' }, { j: 1 }]);
});

test('fark: aynı liste boş sonuç; eklenen, silinen, değişen', async () => {
  const { fark } = await yukle('fark');
  const a = { id: 'a', tur: 'kart', kod: null, acik: false, konum: [1, 0.05, 2], aci: 0 };
  const b = { id: 'b', tur: 'pul', kod: null, acik: false, konum: [3, 0.4, 4], aci: 0, renk: 1 };
  assert.deepEqual(fark([a, b], [{ ...a, konum: [...a.konum] }, { ...b }]), { eklenen: [], silinen: [], degisen: [] });
  const a2 = { ...a, konum: [1, 0.05, 9] };
  const c = { id: 'c', tur: 'zar', kod: null, acik: false, konum: [0, 1, 0], aci: 0 };
  const f = fark([a, b], [a2, c]);
  assert.deepEqual(f.eklenen, [c]); assert.deepEqual(f.silinen, ['b']); assert.deepEqual(f.degisen, [a2]);
  assert.equal(fark([a], [{ ...a, acik: true }]).degisen.length, 1);
  assert.equal(fark([{ ...a, kod: { r: 2, s: 'S' } }], [{ ...a, kod: { r: 2, s: 'S' } }]).degisen.length, 0);
});

test('kamera: sinirla, HAZIR, yaklas, kaydir, dondur', async () => {
  const k = await yukle('kamera');
  assert.deepEqual(k.sinirla({ uzaklik: 9999, egim: 5, hedef: [999, -999], yon: 400 }), { uzaklik: 380, egim: 25, hedef: [100, -60], yon: 40 });
  assert.equal(k.sinirla({ uzaklik: 1, egim: 99, hedef: [0, 0], yon: -10 }).yon, 350);
  assert.deepEqual(k.MASA, { x: 100, z: 60 });
  for (const h of Object.values(k.HAZIR)) assert.deepEqual(k.sinirla(h), h);
  const u = k.HAZIR.ustten;
  assert.ok(k.yaklas(u, 2).uzaklik < u.uzaklik);
  assert.equal(k.yaklas(u, 1e-9).uzaklik, 380);
  assert.equal(k.yaklas(u, 1e9).uzaklik, 40);
  assert.equal(u.uzaklik, 95); // girdi değişmez
  const g = k.kaydir(u, 100, 0);
  assert.ok(g.hedef[0] > 0 && Math.abs(g.hedef[1]) < 1e-9);
  const d = k.kaydir({ ...u, yon: 90 }, 100, 0); // yon 90: sağ -> +z
  assert.ok(Math.abs(d.hedef[0]) < 1e-9 && d.hedef[1] > 0);
  const yakin = k.kaydir({ ...u, uzaklik: 50 }, 10, 0).hedef[0];
  assert.ok(yakin < k.kaydir(u, 10, 0).hedef[0]); // hız uzaklıkla orantılı
  assert.equal(k.dondur(u, -30).yon, 330);
});

test('kamera: hazirKamera "Üstten" masadaki parçaları çerçeveler, ötekiler sabit', async () => {
  const k = await yukle('kamera');
  // Boş masa ya da yalnız eller: sabit üstten açı (kopya).
  const bos = k.hazirKamera('ustten', { parcalar: [], oran: 1.6 });
  assert.deepEqual(bos, k.HAZIR.ustten);
  assert.notEqual(bos.hedef, k.HAZIR.ustten.hedef);
  const eller = [{ id: 'el:Ayşe', tur: 'el', sahip: 'Ayşe', adet: 5 }, { id: 'b1', tur: 'kart', sahip: 'Ali', kod: null }];
  assert.deepEqual(k.hazirKamera('ustten', { parcalar: eller, oran: 1.6 }), k.HAZIR.ustten);
  // Tek deste: merkezi destede, en yakın sınırda.
  const tek = k.hazirKamera('ustten', { parcalar: [{ id: 'd1', tur: 'deste', x: 30, z: -10 }], oran: 1.6 });
  assert.deepEqual(tek.hedef, [30, -10]);
  assert.equal(tek.uzaklik, 55);
  assert.equal(tek.egim, k.HAZIR.ustten.egim);
  // Yayılmış parçalar: merkez kutunun ortası, uzaklık sabit üstten değerinden büyük; ama 170'i aşmaz.
  const yayik = [{ tur: 'deste', x: -60, z: -40 }, { tur: 'zar', x: 60, z: 40 }, ...eller];
  const y = k.hazirKamera('ustten', { parcalar: yayik, oran: 1.6 });
  assert.ok(Math.abs(y.hedef[0] + 1.7) < 1e-9 && Math.abs(y.hedef[1] + 1.7) < 1e-9);
  assert.ok(y.uzaklik > 100 && y.uzaklik <= 170);
  // Dar/dik tuval aynı parçalar için daha uzaktan bakar.
  assert.ok(k.hazirKamera('ustten', { parcalar: yayik, oran: 0.5 }).uzaklik > y.uzaklik);
  // Köşede tek pul: hedef masa sınırında kalır.
  const kose = k.hazirKamera('ustten', { parcalar: [{ tur: 'pul', x: 100, z: 60 }] });
  assert.deepEqual(kose.hedef, [100, 60]);
  // Geçersiz konum ve bilinmeyen türler yok sayılır; oran bozuksa varsayılan kullanılır.
  const bozuk = [{ tur: 'kart', x: NaN, z: 0 }, { tur: 'uzayli', x: 5, z: 5 }, { tur: 'kart', x: 0, z: 0 }];
  assert.deepEqual(k.hazirKamera('ustten', { parcalar: bozuk, oran: 0 }).hedef, [0, 0]);
  // Ötekiler sabit (kopya).
  assert.deepEqual(k.hazirKamera('koltugum', { parcalar: yayik }), k.HAZIR.koltugum);
  assert.deepEqual(k.hazirKamera('elim'), k.HAZIR.elim);
  assert.notEqual(k.hazirKamera('elim').hedef, k.HAZIR.elim.hedef);
  // Başkalarının elleri de kutuya girer; masa ortası da (tek el kamerayı kendine kilitlemesin).
  const tekEl = k.hazirKamera('ustten', { eller: [[-3, -68], [0, -68], [3, -68]], oran: 1.6 });
  assert.ok(tekEl.hedef[1] < -20 && tekEl.hedef[1] > -50, String(tekEl.hedef));
  const elli = k.hazirKamera('ustten', { parcalar: [{ tur: 'deste', x: 0, z: 0 }], eller: [[0, -68], [NaN, 0], 'x'], oran: 1.6 });
  assert.ok(elli.uzaklik > tek.uzaklik && elli.hedef[1] < 0);
  // HUD payı: üst örtülünce hedef yukarı (−z) kayar ve daha uzaktan bakılır; eşit pay yalnız uzaklaştırır; bozuk pay yok sayılır.
  const p0 = { parcalar: [{ tur: 'deste', x: 0, z: 0 }], eller: [[0, -68]], oran: 1.6 };
  const ustPay = k.hazirKamera('ustten', { ...p0, kenar: { ust: 0.2 } });
  assert.ok(ustPay.hedef[1] < elli.hedef[1] && ustPay.uzaklik > elli.uzaklik);
  const esit = k.hazirKamera('ustten', { ...p0, kenar: { ust: 0.1, alt: 0.1 } });
  assert.ok(Math.abs(esit.hedef[1] - elli.hedef[1]) < 1e-9 && esit.uzaklik > elli.uzaklik);
  assert.deepEqual(k.hazirKamera('ustten', { ...p0, kenar: { ust: NaN, alt: 'x' } }), elli);
  // Figürler kutuya girer; parça kendi yarı boyunu verirse (büyük karo) kutu genişler.
  const figurlu = k.hazirKamera('ustten', { parcalar: [{ tur: 'deste', x: 0, z: 0 }, { tur: 'figur', x: 0, z: 50 }], oran: 1.6 });
  assert.ok(figurlu.hedef[1] > 20 && figurlu.uzaklik > tek.uzaklik, String(figurlu.hedef));
  const kucuk = k.hazirKamera('ustten', { parcalar: [{ tur: 'kart', x: -40, z: 0 }, { tur: 'kart', x: 40, z: 0 }], oran: 1.6 });
  const iri = k.hazirKamera('ustten', { parcalar: [{ tur: 'kart', x: -40, z: 0, yarim: 7 }, { tur: 'kart', x: 40, z: 0, yarim: 7 }], oran: 1.6 });
  assert.ok(iri.uzaklik > kucuk.uzaklik);
});

test('girdi: tekerlek eşlemesi', async () => {
  const { tekerlek } = await yukle('girdi');
  const z = tekerlek({ deltaY: 10, ctrlKey: true });
  assert.equal(z.tur, 'yakinlastir'); assert.ok(Math.abs(z.oran - 0.905) < 0.001);
  assert.deepEqual(tekerlek({ deltaX: 3, deltaY: 5, shiftKey: true }), { tur: 'dondur', d: 3 });
  assert.deepEqual(tekerlek({ deltaX: 0, deltaY: 5, shiftKey: true }), { tur: 'dondur', d: 5 });
  assert.deepEqual(tekerlek({ deltaX: 2, deltaY: 3 }), { tur: 'kaydir', dx: 2, dy: 3 });
  // Fare tekerleği: satır kipi ya da tam sayı >= 50 dikey adım yakınlaştırır; küçük/kesirli touchpad deltası kaydırır.
  const notch = tekerlek({ deltaX: 0, deltaY: 100 });
  assert.equal(notch.tur, 'yakinlastir');
  assert.ok(notch.oran < 1 && notch.oran > 0.5, String(notch.oran));
  assert.ok(tekerlek({ deltaX: 0, deltaY: -100 }).oran > 1);
  const satir = tekerlek({ deltaX: 1, deltaY: 2, deltaMode: 1 });
  assert.equal(satir.tur, 'yakinlastir');
  assert.ok(satir.oran < 1);
  assert.deepEqual(tekerlek({ deltaX: 0, deltaY: 12.5 }), { tur: 'kaydir', dx: 0, dy: 12.5 });
  assert.deepEqual(tekerlek({ deltaX: 0, deltaY: 30 }), { tur: 'kaydir', dx: 0, dy: 30 });
  assert.deepEqual(tekerlek({ deltaX: 4, deltaY: 120 }), { tur: 'kaydir', dx: 4, dy: 120 });
  assert.deepEqual(tekerlek({ deltaX: 0, deltaY: 120.5 }), { tur: 'kaydir', dx: 0, dy: 120.5 });
  assert.equal(tekerlek({ deltaX: 0, deltaY: 100, shiftKey: true }).tur, 'dondur');
  assert.equal(tekerlek({ deltaX: 0, deltaY: 100, ctrlKey: true }).tur, 'yakinlastir');
});

test('girdi: secimOlay kuralları 1-7', async () => {
  const { yeniSecim, secimOlay } = await yukle('girdi');
  // 1
  let r = secimOlay(yeniSecim(), { tur: 'bas', id: 'a', x: 0, z: 0 });
  assert.equal(r.secim.durum, 'basili'); assert.deepEqual(r.eylem, { tur: 'tut', id: 'a' });
  // 2
  let q = secimOlay(r.secim, { tur: 'hareket', x: 2, z: 0 });
  assert.equal(q.secim.durum, 'basili'); assert.equal(q.eylem, null);
  q = secimOlay(r.secim, { tur: 'hareket', x: 10, z: 0 });
  assert.equal(q.secim.durum, 'surukluyor'); assert.deepEqual(q.eylem, { tur: 'tasi', id: 'a', x: 10, z: 0 });
  q = secimOlay(q.secim, { tur: 'hareket', x: 12, z: 1 });
  assert.deepEqual(q.eylem, { tur: 'tasi', id: 'a', x: 12, z: 1 });
  // 3
  q = secimOlay(q.secim, { tur: 'birak', x: 13, z: 2 });
  assert.equal(q.secim.durum, 'bos'); assert.deepEqual(q.eylem, { tur: 'birak', id: 'a', x: 13, z: 2 });
  // 4, 5
  q = secimOlay(r.secim, { tur: 'birak', x: 0, z: 0 });
  assert.equal(q.secim.durum, 'tasiyor'); assert.equal(q.eylem, null);
  q = secimOlay(q.secim, { tur: 'hareket', x: 5, z: 5 });
  assert.equal(q.secim.durum, 'tasiyor'); assert.deepEqual(q.eylem, { tur: 'tasi', id: 'a', x: 5, z: 5 });
  q = secimOlay(q.secim, { tur: 'bas', id: 'zzz', x: 5, z: 5 });
  assert.equal(q.secim.durum, 'tasiyor'); assert.equal(q.eylem, null);
  q = secimOlay(q.secim, { tur: 'birak', x: 6, z: 6 });
  assert.equal(q.secim.durum, 'bos'); assert.deepEqual(q.eylem, { tur: 'birak', id: 'a', x: 6, z: 6 });
  // 6
  for (const s of [r.secim, secimOlay(r.secim, { tur: 'hareket', x: 10, z: 0 }).secim, secimOlay(r.secim, { tur: 'birak', x: 0, z: 0 }).secim]) {
    const i = secimOlay(s, { tur: 'iptal' });
    assert.equal(i.secim.durum, 'bos'); assert.deepEqual(i.eylem, { tur: 'geriAl', id: 'a' });
  }
  assert.equal(secimOlay(yeniSecim(), { tur: 'iptal' }).eylem, null);
  // 7
  const bos = yeniSecim();
  q = secimOlay(bos, { tur: 'bas', id: null, x: 1, z: 1 });
  assert.deepEqual(q.secim, bos); assert.equal(q.eylem, null);
});

// ---------- el-secim.mjs: el istakası seçimi ----------
test('el-secim: tık seçer, aynı karta tık seçimi kaldırır, başka karta tık seçimi taşır; tık kartı asla oynamaz', async () => {
  const { yeniElSecim, elOlay } = await yukle('el-secim');
  let r = elOlay(yeniElSecim(), { tur: 'kartTik', id: 'a' });
  assert.deepEqual(r, { durum: { secili: 'a' }, eylem: null });
  r = elOlay(r.durum, { tur: 'kartTik', id: 'b' });
  assert.deepEqual(r, { durum: { secili: 'b' }, eylem: null });
  r = elOlay(r.durum, { tur: 'kartTik', id: 'b' });
  assert.deepEqual(r, { durum: { secili: null }, eylem: null });
  // Bozuk/eksik girdi: durum korunur.
  assert.deepEqual(elOlay({ secili: 'a' }, { tur: 'kartTik' }), { durum: { secili: 'a' }, eylem: null });
  assert.deepEqual(elOlay(undefined, { tur: 'bilinmez' }), { durum: { secili: null }, eylem: null });
  assert.deepEqual(elOlay({ secili: 'a' }, null), { durum: { secili: 'a' }, eylem: null });
});

test('el-secim: seçiliyken masaya tık oraya açık koyar, Alt+tık kapalı; masa dışı tık ve Esc seçimi kaldırır', async () => {
  const { elOlay } = await yukle('el-secim');
  const s = { secili: 'a' };
  assert.deepEqual(elOlay(s, { tur: 'masaTik', x: 12.5, z: -3, alt: false }),
    { durum: { secili: null }, eylem: { tur: 'masayaKoy', id: 'a', x: 12.5, z: -3, acik: true } });
  assert.deepEqual(elOlay(s, { tur: 'masaTik', x: 1, z: 2, alt: true }).eylem, { tur: 'masayaKoy', id: 'a', x: 1, z: 2, acik: false });
  // Konumu olmayan masa tıklaması (masanın dışı) koymaz, seçimi kaldırır.
  assert.deepEqual(elOlay(s, { tur: 'masaTik', x: null, z: null }), { durum: { secili: null }, eylem: null });
  assert.deepEqual(elOlay(s, { tur: 'masaTik', x: NaN, z: 1 }), { durum: { secili: null }, eylem: null });
  assert.deepEqual(elOlay(s, { tur: 'bosTik' }), { durum: { secili: null }, eylem: null });
  assert.deepEqual(elOlay(s, { tur: 'esc' }), { durum: { secili: null }, eylem: null });
  // Seçim yokken masa tıklaması el için bir şey değildir.
  assert.deepEqual(elOlay({ secili: null }, { tur: 'masaTik', x: 1, z: 1 }), { durum: { secili: null }, eylem: null });
});

test('el-secim: seçiliyken desteye tık desteye ekler; seçim yokken bir şey yapmaz', async () => {
  const { elOlay } = await yukle('el-secim');
  assert.deepEqual(elOlay({ secili: 'a' }, { tur: 'desteTik', id: 'd1' }),
    { durum: { secili: null }, eylem: { tur: 'desteyeEkle', id: 'a', desteId: 'd1' } });
  assert.deepEqual(elOlay({ secili: null }, { tur: 'desteTik', id: 'd1' }), { durum: { secili: null }, eylem: null });
  assert.deepEqual(elOlay({ secili: 'a' }, { tur: 'desteTik' }), { durum: { secili: 'a' }, eylem: null });
});

test('el-secim: Enter seçili (ya da odaktaki) kartı masanın ortasına açık koyar, Shift+Enter kapalı', async () => {
  const { elOlay, ORTA } = await yukle('el-secim');
  assert.deepEqual(ORTA, { x: 0, z: 0 });
  assert.deepEqual(elOlay({ secili: 'a' }, { tur: 'enter', shift: false }),
    { durum: { secili: null }, eylem: { tur: 'masayaKoy', id: 'a', x: 0, z: 0, acik: true } });
  assert.deepEqual(elOlay({ secili: 'a' }, { tur: 'enter', shift: true }).eylem, { tur: 'masayaKoy', id: 'a', x: 0, z: 0, acik: false });
  // Odaktaki kart (klavye) seçili olmasa da oynanır; başka seçili kart varsa seçimi kalır.
  assert.deepEqual(elOlay({ secili: null }, { tur: 'enter', id: 'b' }),
    { durum: { secili: null }, eylem: { tur: 'masayaKoy', id: 'b', x: 0, z: 0, acik: true } });
  assert.deepEqual(elOlay({ secili: 'a' }, { tur: 'enter', id: 'b' }).durum, { secili: 'a' });
  assert.deepEqual(elOlay({ secili: null }, { tur: 'enter' }), { durum: { secili: null }, eylem: null });
});

test('el-secim: sürükle-bırak açık koyar ve yalnız o kart seçiliyse seçimi kaldırır; masa dışına bırakma bir şey yapmaz', async () => {
  const { elOlay } = await yukle('el-secim');
  assert.deepEqual(elOlay({ secili: null }, { tur: 'surukleBirak', id: 'a', x: 5, z: 6 }),
    { durum: { secili: null }, eylem: { tur: 'masayaKoy', id: 'a', x: 5, z: 6, acik: true } });
  assert.deepEqual(elOlay({ secili: 'a' }, { tur: 'surukleBirak', id: 'a', x: 5, z: 6 }).durum, { secili: null });
  assert.deepEqual(elOlay({ secili: 'b' }, { tur: 'surukleBirak', id: 'a', x: 5, z: 6 }).durum, { secili: 'b' });
  assert.deepEqual(elOlay({ secili: 'b' }, { tur: 'surukleBirak', id: 'a', x: null, z: null }), { durum: { secili: 'b' }, eylem: null });
});

test('el-secim: el değişince seçim korunur; seçili kart elden çıkarsa seçim temizlenir', async () => {
  const { elOlay } = await yukle('el-secim');
  assert.deepEqual(elOlay({ secili: 'a' }, { tur: 'elDegisti', idler: ['x', 'a', 'y'] }), { durum: { secili: 'a' }, eylem: null });
  assert.deepEqual(elOlay({ secili: 'a' }, { tur: 'elDegisti', idler: ['x', 'y'] }), { durum: { secili: null }, eylem: null });
  assert.deepEqual(elOlay({ secili: 'a' }, { tur: 'elDegisti' }), { durum: { secili: null }, eylem: null });
});

test('uv: arka yüz, kartlar ve 55 hücre ayrık, [0,1] içinde', async () => {
  const { uv } = await yukle('bilesen/yuzler');
  const gecerli = (u) => Array.isArray(u) && u.length === 4 && u.every((v) => v >= 0 && v <= 1) && u[0] < u[2] && u[1] < u[3];
  const arka = uv(null);
  assert.ok(gecerli(arka));
  const a = uv({ r: 2, s: 'S' }), b = uv({ r: 3, s: 'S' });
  assert.ok(gecerli(a) && gecerli(b));
  assert.notDeepEqual(a, b);
  assert.notDeepEqual(a, arka);
  const hepsi = [arka, uv({ j: 1 }), uv({ j: 2 })];
  for (const s of ['S', 'H', 'D', 'C']) for (let r = 2; r <= 14; r++) hepsi.push(uv({ r, s }));
  assert.equal(hepsi.length, 55);
  assert.ok(hepsi.every(gecerli));
  assert.equal(new Set(hepsi.map((u) => u.join(','))).size, 55);
});

test('resimler: yol koruması ve başvuru sayacı', async () => {
  const { resimGecerli, sayac } = await yukle('bilesen/resimler');
  const u = '123e4567-e89b-12d3-a456-426614174000';
  assert.equal(resimGecerli('card-img/' + u), true);
  for (const k of ['//evil.com/x', 'http://x/y', '/card-img/' + u, 'card-img/kisa', 'card-img/' + u + '/../x', '', null, undefined, 5]) assert.equal(resimGecerli(k), false, String(k));
  const s = sayac();
  assert.equal(s.al('a'), 1); assert.equal(s.al('a'), 2);
  assert.equal(s.birak('a'), false); assert.equal(s.say('a'), 1);
  assert.equal(s.birak('a'), true); assert.equal(s.say('a'), 0);
  assert.equal(s.birak('a'), false); // fazladan bırakma sıfırı yeniden bildirmez
});

// ---------- ag.mjs ----------
function sahteSoket() {
  const gidenler = [];
  const dinleyiciler = new Map();
  return {
    gidenler,
    dinleyiciler,
    emit: (olay, ...a) => gidenler.push({ olay, a }),
    on: (olay, f) => { if (!dinleyiciler.has(olay)) dinleyiciler.set(olay, new Set()); dinleyiciler.get(olay).add(f); },
    off: (olay, f) => dinleyiciler.get(olay)?.delete(f),
    kayitli: () => [...dinleyiciler.values()].reduce((t, s) => t + s.size, 0),
  };
}
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

test('ag: taşıma 50 ms\'de bir; ilki hemen, aralık sonunda son konum', async () => {
  const { baglan } = await yukle('ag');
  const s = sahteSoket();
  const ag = baglan(s, {});
  for (let i = 1; i <= 5; i++) ag.tasi('b1', i, i * 2);
  const tasimalar = () => s.gidenler.filter((g) => g.olay === 'masa:tasi');
  assert.equal(tasimalar().length, 1);
  assert.deepEqual(tasimalar()[0].a[0], { id: 'b1', x: 1, z: 2 });
  await bekle(90);
  assert.equal(tasimalar().length, 2);
  assert.deepEqual(tasimalar()[1].a[0], { id: 'b1', x: 5, z: 10 });
  await bekle(70);
  assert.equal(tasimalar().length, 2); // fazladan gönderim yok
  ag.kapat();
});

test('ag: bırakınca bekleyen taşıma düşer; kapat dinleyicileri kaldırır', async () => {
  const { baglan } = await yukle('ag');
  const s = sahteSoket();
  const ag = baglan(s, { durum() {}, tutuldu() {}, tasindi() {}, dokundu() {} });
  const p = ag.ac();
  assert.equal(s.kayitli(), 6); // durum, tutuldu, tasindi, dokundu, isaret, tutulanlar
  assert.equal(s.gidenler.at(-1).olay, 'masa:ac');
  s.gidenler.at(-1).a.at(-1)({ durum: { bilesenler: [] }, tutulan: {} }); // ack
  assert.deepEqual(await p, { durum: { bilesenler: [] }, tutulan: {} });
  ag.tasi('b1', 1, 1); ag.tasi('b1', 2, 2);
  ag.birak('b1', 3, 3);
  await bekle(80);
  assert.equal(s.gidenler.filter((g) => g.olay === 'masa:tasi').length, 1);
  ag.kapat();
  assert.equal(s.kayitli(), 0);
  assert.equal(s.gidenler.at(-1).olay, 'masa:kapat');
  ag.ac(); // ikinci açışta yeniden kurulur
  assert.equal(s.kayitli(), 6);
  ag.kapat();
  assert.equal(s.kayitli(), 0);
});

test('hud: elImza yalnız kimlik, kart kodu ya da seçim değişince değişir', async () => {
  const { elImza } = await yukle('hud');
  const el = [{ id: 'b1', kod: { r: 5, s: 'H' } }, { id: 'b2', kod: { j: 1 } }];
  assert.equal(elImza(el), elImza(el.map((b) => ({ ...b, konum: [1, 2, 3], acik: true }))));
  assert.notEqual(elImza(el), elImza(el.slice(1)));
  assert.notEqual(elImza(el), elImza([{ id: 'b1', kod: { r: 6, s: 'H' } }, el[1]]));
  assert.notEqual(elImza(el), elImza(el, 'b1'));
  assert.equal(elImza([]), elImza(null));
});

test('masa: halka ben\'den sonrakileri ortak halka sırasıyla dizer', async () => {
  const { halka } = await yukle('masa');
  const ortak = ['Ali', 'Ayşe', 'Veli', 'Zeynep'];
  assert.deepEqual(halka(ortak, 'Veli'), ['Zeynep', 'Ali', 'Ayşe']);
  assert.deepEqual(halka(ortak, 'Ali'), ['Ayşe', 'Veli', 'Zeynep']);
  assert.deepEqual(halka(ortak, 'Yok'), ortak);
});

test('kontrol: tutma reddedilince hızlı sürükleme yerel konumu temizlenir, ağa bırakma gitmez', async () => {
  const { bagla } = await yukle('kontrol');
  const olaylar = {};
  const tuval = { addEventListener: (o, f) => { olaylar[o] = f; }, removeEventListener() {}, focus() {}, setPointerCapture() {}, releasePointerCapture() {} };
  let nokta = [0, 0];
  const yerelGecmis = [];
  const bildirimler = [];
  const birakmalar = [];
  let tutCoz;
  const ag = {
    tut: () => new Promise((r) => { tutCoz = r; }),
    tasi() {},
    birak: (...a) => { birakmalar.push(a); return Promise.resolve({}); },
    islem: () => Promise.resolve({}),
  };
  const kontrol = bagla(tuval, {
    cizim: { isin: () => ({ id: 'b1', masa: nokta }), vurgula() {}, kaldir() {} },
    ag,
    hud: { toast: (m) => bildirimler.push(m), menu() {} },
    kameraAl: () => ({}),
    kameraKoy() {},
    bul: () => ({ id: 'b1', tur: 'zar', x: 1, z: 1 }),
    yerel: (id, x, z) => yerelGecmis.push([id, x ?? null, z ?? null]),
  });
  const olay = (tur, x, y) => ({ type: tur, button: 0, pointerType: 'mouse', pointerId: 1, clientX: x, clientY: y, ctrlKey: false, preventDefault() {} });
  nokta = [1, 1];
  olaylar.pointerdown(olay('pointerdown', 10, 10));
  nokta = [30, 30];
  olaylar.pointermove(olay('pointermove', 40, 40));
  olaylar.pointerup(olay('pointerup', 40, 40)); // tut cevabından önce bırakıldı
  tutCoz({ error: 'Bu parçayı başkası tutuyor.' });
  await bekle(20);
  assert.ok(yerelGecmis.some(([, x]) => x === 30)); // sürüklerken yerel konum verildi
  assert.deepEqual(yerelGecmis.at(-1), ['b1', null, null]); // ... ve sonunda silindi
  assert.deepEqual(birakmalar, []);
  assert.deepEqual(bildirimler, ['Bu parçayı başkası tutuyor.']);
  kontrol.coz();
});

// ---------- kisayollar.mjs ----------
test('kisayollar: her satırın tuşu/açıklaması var, çakışma yok, rakamlar kart çeker, C kamera, ? liste', async () => {
  const { KISAYOLLAR, GRUPLAR, kisayolBul, tusAdi, listeGruplari } = await yukle('kisayollar');
  const ARALIK = ['kart', 'deste', 'zar', 'pul', 'figur', 'tahta', null];
  for (const k of KISAYOLLAR) {
    assert.ok(k.eylem && GRUPLAR.includes(k.grup), JSON.stringify(k));
    assert.ok(typeof k.etiket === 'string' && k.etiket && typeof k.ne === 'string' && k.ne, `açıklama yok: ${k.eylem}`);
    assert.ok(Array.isArray(k.tuslar));
    if (k.hedef) assert.ok(k.hedef.every((t) => ARALIK.includes(t)));
  }
  // Çakışma: aynı tuş + örtüşen Shift durumu + örtüşen hedef iki eylemde olamaz.
  for (let i = 0; i < KISAYOLLAR.length; i++) {
    for (let j = i + 1; j < KISAYOLLAR.length; j++) {
      const a = KISAYOLLAR[i], b = KISAYOLLAR[j];
      const ortakTus = a.tuslar.filter((t) => b.tuslar.includes(t));
      if (!ortakTus.length) continue;
      const shiftOrtusur = a.shift === undefined || b.shift === undefined || a.shift === b.shift;
      const hedefler = (k) => k.hedef || ARALIK;
      const hedefOrtusur = hedefler(a).some((t) => hedefler(b).includes(t));
      assert.ok(!(shiftOrtusur && hedefOrtusur), `çakışma: ${a.eylem} / ${b.eylem} (${ortakTus})`);
    }
  }
  // Rakamlar 0-9 destede kart çeker; kartta ya da boşta bir şey yapmaz.
  for (const r of '1234567890') {
    assert.equal(kisayolBul({ key: r, code: 'Digit' + r }, 'deste').eylem, 'cek');
    assert.equal(kisayolBul({ key: r, code: 'Numpad' + r }, 'deste').eylem, 'cek');
    assert.equal(kisayolBul({ key: r, code: 'Digit' + r }, 'kart'), null);
    assert.equal(kisayolBul({ key: r, code: 'Digit' + r }, null), null);
  }
  assert.equal(kisayolBul({ key: 'c', code: 'KeyC' }, null).eylem, 'kameraGec');
  assert.equal(kisayolBul({ key: 'C', code: 'KeyC', shiftKey: true }, 'deste').eylem, 'kameraGec');
  assert.equal(kisayolBul({ key: '?', code: 'Slash', shiftKey: true }, null).eylem, 'liste');
  assert.equal(kisayolBul({ key: '/', code: 'Slash', shiftKey: true }, null).eylem, 'liste');
  // Türkçe Q: Shift+7 '/' verir ama listeyi açmaz; destede 7 kartı masaya açar
  assert.equal(kisayolBul({ key: '/', code: 'Digit7', shiftKey: true }, null), null);
  assert.equal(kisayolBul({ key: '/', code: 'Digit7', shiftKey: true }, 'deste').eylem, 'masayaAc');
  assert.equal(kisayolBul({ key: '/', code: 'Digit7', shiftKey: true }, 'deste').tus, '7');
  // Shift+rakam destede o kadar kartı masaya açar: tuş, düzenin yazdığı simgeden değil fiziksel rakamdan çözülür.
  for (const [key, code, tus] of [['!', 'Digit1', '1'], ['"', 'Digit2', '2'], ['^', 'Digit3', '3'], ['(', 'Digit8', '8'], [')', 'Digit0', '0'], ['5', 'Digit5', '5'], ['End', 'Numpad1', '1']]) {
    const k = kisayolBul({ key, code, shiftKey: true }, 'deste');
    assert.equal(k.eylem, 'masayaAc', key);
    assert.equal(k.tus, tus, key);
    assert.equal(kisayolBul({ key, code, shiftKey: true }, 'kart'), null, key);
  }
  assert.equal(kisayolBul({ key: 'Escape' }, null).eylem, 'iptal');
  // İşaret (ping): P, her hedefte (parça üstünde de) aynı eylem; Ctrl/Alt ile değil.
  for (const hedef of [null, 'kart', 'deste', 'zar']) assert.equal(kisayolBul({ key: 'p' }, hedef).eylem, 'isaret');
  assert.equal(kisayolBul({ key: 'P', shiftKey: true }, null).eylem, 'isaret');
  assert.equal(kisayolBul({ key: 'h' }, 'deste').eylem, 'cekBir');
  assert.equal(kisayolBul({ key: 'h' }, 'kart').eylem, 'elineAl');
  assert.equal(kisayolBul({ key: 'h' }, 'zar'), null);
  assert.equal(kisayolBul({ key: 'k' }, 'deste').eylem, 'karistir');
  assert.equal(kisayolBul({ key: 'a' }, 'deste').eylem, 'desteyeEkle');
  assert.equal(kisayolBul({ key: 'r' }, 'zar').eylem, 'zarAt');
  assert.equal(kisayolBul({ key: 'R', shiftKey: true }, null).eylem, 'zarlar');
  assert.equal(kisayolBul({ key: 'R', shiftKey: true }, 'zar').eylem, 'zarlar');
  assert.equal(kisayolBul({ key: 'r' }, null), null);
  // Q / E: parçanın üstünde (kart, deste, figür, resim) parçayı döndürür; boşta, zarda, pulda kamerayı. Z yakından bakar.
  for (const t of ['kart', 'deste', 'figur', 'tahta']) assert.equal(kisayolBul({ key: 'q', code: 'KeyQ' }, t).eylem, 'dondurParca');
  for (const t of [null, 'zar', 'pul']) assert.equal(kisayolBul({ key: 'e', code: 'KeyE' }, t).eylem, 'dondur');
  assert.equal(kisayolBul({ key: 'z', code: 'KeyZ' }, 'deste').eylem, 'yakin');
  assert.equal(kisayolBul({ key: 'z', code: 'KeyZ' }, null), null);
  // Enter / Shift+Enter: seçili el kartını oynar (imleç nerede olursa olsun).
  assert.equal(kisayolBul({ key: 'Enter', code: 'Enter' }, null).eylem, 'elAcikKoy');
  assert.equal(kisayolBul({ key: 'Enter', code: 'Enter' }, 'deste').eylem, 'elAcikKoy');
  assert.equal(kisayolBul({ key: 'Enter', code: 'Enter', shiftKey: true }, 'kart').eylem, 'elKapaliKoy');
  assert.ok(listeGruplari().flatMap((g) => g.satirlar).some((r) => r.etiket === 'Alt+tık'));
  // NumLock kapalıyken sayı tuşu ok adı olur: rakam sayılmaz.
  assert.equal(tusAdi({ key: 'ArrowUp', code: 'Numpad8' }), 'ArrowUp');
  // Liste her satırı gruplar halinde verir.
  assert.equal(listeGruplari().flatMap((g) => g.satirlar).length, KISAYOLLAR.length);
  assert.deepEqual(listeGruplari().map((g) => g.grup), GRUPLAR);
});

// ---------- kontrol.bagla: klavye ve desteye ekleme ----------
async function kisayolDuzeni() {
  const { bagla } = await yukle('kontrol');
  const olaylar = {};
  const tuval = { addEventListener: (o, f) => { olaylar[o] = f; }, removeEventListener() {}, focus() {}, setPointerCapture() {}, releasePointerCapture() {} };
  const d = { yer: { id: 'd1', masa: [5, 5] }, islemler: [], birakmalar: [], geriAlinan: [], kameralar: [], bildirimler: [], menuler: [], liste: 0, secili: null, temizlendi: 0, yerel: [], kaldirilan: [], haricler: [], elOlaylar: [], ipuclari: [], tutlar: [], vurgular: [], masayaAclar: [], sayaclar: [], grup: [], secimler: [], konumlar: {} };
  const sonuclar = { cek: { idler: ['b9'] }, zarlar: { degerler: [{ id: 'z1', deger: 3 }, { id: 'z2', deger: 5 }, { id: 'z3', deger: 1 }], toplam: 9 } };
  const ag = {
    tut: (id) => { d.tutlar.push(id); return Promise.resolve({}); },
    tasi() {},
    birak: (...a) => { d.birakmalar.push(a); return Promise.resolve({}); },
    geriAl: (id) => { d.geriAlinan.push(id); return Promise.resolve({}); },
    islem: (o) => { d.islemler.push(o); return Promise.resolve(sonuclar[o.tur] || {}); },
    tutGrup: (idler) => { d.grup.push(['tut', idler]); return Promise.resolve(d.grupCevap || {}); },
    tasiGrup: (liste) => { d.grup.push(['tasi', liste]); },
    birakGrup: (liste) => { d.grup.push(['birak', liste]); return Promise.resolve({}); },
    geriAlGrup: (idler) => { d.grup.push(['geriAl', idler]); return Promise.resolve({}); },
  };
  let kam = { hedef: [0, 12], uzaklik: 72, egim: 45, yon: 0 }; // HAZIR.koltugum
  // Masa çerçevelemesini taklit eder: "Üstten" sabit değerden farklı döner.
  const hazirlar = {
    ustten: { hedef: [5, -3], uzaklik: 60, egim: 80, yon: 0 },
    koltugum: { hedef: [0, 12], uzaklik: 72, egim: 45, yon: 0 },
    elim: { hedef: [0, 45], uzaklik: 70, egim: 35, yon: 0 },
  };
  const kontrol = bagla(tuval, {
    cizim: {
      isin: (x, y, haric) => (d.yer.id === haric ? { id: null, masa: d.yer.masa } : d.yer),
      vurgula: (id) => d.vurgular.push(id),
      kaldir: (id, acik) => d.kaldirilan.push([id, acik]),
    },
    ag,
    hud: {
      toast: (m) => d.bildirimler.push(m), menu: (...a) => d.menuler.push(a), kisayollar: () => d.liste++, secili: () => d.secili,
      seciliTemizle: () => { d.temizlendi++; }, elOlay: (o) => { d.elOlaylar.push(o); }, ipucu: (o) => d.ipuclari.push(o),
      masayaAc: (id, adet) => d.masayaAclar.push([id, adet]), sayac: (o) => d.sayaclar.push(o),
    },
    kameraAl: () => kam,
    kameraKoy: (k) => { kam = k; d.kameralar.push(k); },
    kameraHazir: (ad) => ({ ...hazirlar[ad], hedef: [...hazirlar[ad].hedef] }),
    bul: (id) => ({ id, tur: id.startsWith('d') ? 'deste' : id.startsWith('z') ? 'zar' : 'kart', x: d.konumlar[id]?.[0] ?? 0, z: d.konumlar[id]?.[1] ?? 0 }),
    yerel: (id, x) => d.yerel.push([id, x ?? null]),
    secildi: (idler) => d.secimler.push(idler),
  });
  const fare = (tur, x = 10, y = 10) => ({ type: tur, button: 0, pointerType: 'mouse', pointerId: 1, clientX: x, clientY: y, ctrlKey: false, preventDefault() {} });
  const tus = (key, oz = {}) => {
    const e = { key, code: oz.code || (/^\d$/.test(key) ? 'Digit' + key : ''), shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...oz, preventDefault() { e.engellendi = true; } };
    olaylar.keydown(e);
    return e;
  };
  const imlec = () => olaylar.pointermove(fare('pointermove', 50, 50));
  return { olaylar, d, kontrol, fare, tus, imlec, kam: () => kam };
}

test('kontrol: dokunmatikte uzun basıp menü açmak ve Esc parçayı yerinden oynatmaz (bırakma değil geri alma gider)', async () => {
  const { olaylar, d, kontrol, fare, tus } = await kisayolDuzeni();
  d.yer = { id: 'k1', masa: [3, 0] };
  const parmak = (tur) => ({ ...fare(tur), pointerType: 'touch' });
  olaylar.pointerdown(parmak('pointerdown'));
  await new Promise((r) => setTimeout(r, 560));
  olaylar.pointerup(parmak('pointerup'));
  assert.equal(d.menuler.length, 1);
  assert.deepEqual(d.geriAlinan, ['k1']);
  olaylar.pointerdown(fare('pointerdown'));
  await new Promise((r) => setTimeout(r, 5));
  tus('Escape');
  assert.deepEqual(d.geriAlinan, ['k1', 'k1']);
  assert.deepEqual(d.birakmalar, []);
  kontrol.coz();
});

test('kontrol: perde inince tutuş ağa bir şey göndermeden düşer, uyurken tuşlar işlemez, kalkınca geri gelir', async () => {
  const { olaylar, d, kontrol, fare, tus } = await kisayolDuzeni();
  const ayri = { id: 'k1', masa: [0, 0] };
  d.yer = ayri;
  olaylar.pointermove(fare('pointermove', 10, 10));
  olaylar.pointerdown(fare('pointerdown', 10, 10));
  d.yer = { id: null, masa: [20, 20] };
  olaylar.pointermove(fare('pointermove', 60, 60));
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(d.yerel.some(([id, x]) => id === 'k1' && x === 20), 'parça taşınıyor olmalı');
  const once = d.birakmalar.length;
  kontrol.uyku(true);
  assert.deepEqual(d.yerel.at(-1), ['k1', null]);
  assert.deepEqual(d.kaldirilan.at(-1), ['k1', false]);
  const yerelSayi = d.yerel.length;
  olaylar.pointermove(fare('pointermove', 90, 90));
  olaylar.pointerup(fare('pointerup', 90, 90));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(d.yerel.length, yerelSayi, 'perdeden sonra parça imleci izlememeli');
  assert.equal(d.birakmalar.length, once);
  assert.deepEqual(d.bildirimler, []);
  tus('?');
  assert.equal(d.liste, 0, 'uyurken kısayol penceresi açılmamalı');
  kontrol.uyku(false);
  tus('?');
  assert.equal(d.liste, 1);
  kontrol.coz();
});

test('kontrol: destenin üstünde rakam o kadar kartı ele çeker, 0 = 10; K karıştırır, H tek kart', async () => {
  const { d, kontrol, tus, imlec } = await kisayolDuzeni();
  imlec();
  tus('3');
  tus('0', { code: 'Numpad0' });
  tus('K');
  tus('h');
  assert.deepEqual(d.islemler, [
    { tur: 'cek', id: 'd1', hedef: 'el', adet: 3 },
    { tur: 'cek', id: 'd1', hedef: 'el', adet: 10 },
    { tur: 'karistir', id: 'd1' },
    { tur: 'cek', id: 'd1', hedef: 'el', adet: 1 },
  ]);
  assert.equal(d.kameralar.length, 0); // 1/2/3 artık kamera değil
  kontrol.coz();
});

test('kontrol: destenin üstünde Shift+rakam o kadar kartı masaya açar, 0 = 10; basılı tutmak çoğaltmaz', async () => {
  const { d, kontrol, tus, imlec } = await kisayolDuzeni();
  imlec();
  const e = tus('!', { code: 'Digit1', shiftKey: true });
  assert.equal(e.engellendi, true);
  tus('+', { code: 'Digit4', shiftKey: true }); // Türkçe Q: yakınlaştırma değil
  tus('=', { code: 'Digit0', shiftKey: true });
  tus('=', { code: 'Digit0', shiftKey: true, repeat: true });
  assert.deepEqual(d.masayaAclar, [['d1', 1], ['d1', 4], ['d1', 10]]);
  assert.equal(d.islemler.length, 0); // ele çekilmez
  assert.equal(d.kameralar.length, 0);
  d.yer = { id: 'k1', masa: [1, 1] }; // kartın üstünde bir şey yapmaz
  tus('#', { code: 'Digit3', shiftKey: true });
  assert.equal(d.masayaAclar.length, 3);
  kontrol.coz();
});

test('kontrol: kartın üstünde H eline alır, rakam bir şey yapmaz; zarın üstünde R, Shift+R bütün zarlar ve toplam bildirimi', async () => {
  const { d, kontrol, tus, imlec } = await kisayolDuzeni();
  imlec();
  d.yer = { id: 'k1', masa: [1, 1] };
  tus('h');
  const e = tus('2');
  assert.equal(e.engellendi, undefined);
  assert.deepEqual(d.islemler, [{ tur: 'elineAl', id: 'k1' }]);
  d.islemler.length = 0;
  d.yer = { id: 'z1', masa: [1, 1] };
  tus('r');
  tus('R', { shiftKey: true });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(d.islemler, [{ tur: 'zar', id: 'z1' }, { tur: 'zarlar' }]);
  assert.ok(d.bildirimler.includes('Zarlar: 3, 5, 1 — toplam 9'), JSON.stringify(d.bildirimler));
  // Shift+R masanın boş yerinde de çalışır.
  d.yer = { id: null, masa: [1, 1] };
  d.islemler.length = 0;
  tus('R', { shiftKey: true });
  assert.deepEqual(d.islemler, [{ tur: 'zarlar' }]);
  kontrol.coz();
});

test('kontrol: C hazır açılar arasında sırayla geçer, ? listeyi açar, imleç tuval dışındayken hedef kısayolu çalışmaz', async () => {
  const { d, kontrol, tus, olaylar, imlec, kam } = await kisayolDuzeni();
  tus('3'); // imleç hiç tuvalde olmadı
  assert.deepEqual(d.islemler, []);
  tus('c'); // koltuğum -> elim
  assert.equal(kam().uzaklik, 70);
  tus('c'); // elim -> üstten (masaya göre çerçevelenmiş)
  assert.deepEqual(kam(), { hedef: [5, -3], uzaklik: 60, egim: 80, yon: 0 });
  tus('c'); // üstten -> koltuğum
  assert.equal(kam().uzaklik, 72);
  tus('?', { code: 'Slash', shiftKey: true });
  assert.equal(d.liste, 1);
  imlec();
  olaylar.pointerleave();
  tus('3');
  assert.deepEqual(d.islemler, []);
  kontrol.coz();
});

test('kontrol: taşırken desteye tıklamak kartı desteye ekler (bırakma değil); hata olursa kart yerine döner', async () => {
  const { d, kontrol, olaylar, fare } = await kisayolDuzeni();
  d.yer = { id: 'k1', masa: [1, 1] };
  olaylar.pointerdown(fare('pointerdown', 10, 10));
  olaylar.pointerup(fare('pointerup', 10, 10)); // tıkla-al: taşıma durumu
  await new Promise((r) => setTimeout(r, 5));
  d.yer = { id: 'd1', masa: [20, 20] }; // imleç destenin üstünde
  olaylar.pointermove(fare('pointermove', 60, 60));
  olaylar.pointerdown(fare('pointerdown', 60, 60));
  olaylar.pointerup(fare('pointerup', 60, 60));
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(d.islemler, [{ tur: 'desteyeEkle', id: 'k1', desteId: 'd1' }]);
  assert.deepEqual(d.birakmalar, []); // birak yok
  assert.deepEqual(d.yerel.at(-1), ['k1', null]);
  kontrol.coz();
});

test('kontrol: A taşınan kartı imlecin altındaki desteye ekler; elde seçili kart varken desteye tıklamak onu ekler', async () => {
  const { d, kontrol, olaylar, fare, tus } = await kisayolDuzeni();
  d.yer = { id: 'k1', masa: [1, 1] };
  olaylar.pointerdown(fare('pointerdown', 10, 10));
  olaylar.pointerup(fare('pointerup', 10, 10));
  await new Promise((r) => setTimeout(r, 5));
  d.yer = { id: 'd1', masa: [20, 20] };
  olaylar.pointermove(fare('pointermove', 60, 60));
  const e = tus('a');
  assert.equal(e.engellendi, true);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(d.islemler, [{ tur: 'desteyeEkle', id: 'k1', desteId: 'd1' }]);
  assert.deepEqual(d.birakmalar, []);
  // El istakasında seçili kart: A ve tıklama el seçimine desteTik olarak gider (ekleme kararı el-secim.mjs'te).
  d.islemler.length = 0;
  d.secili = 'b77';
  tus('a');
  olaylar.pointerdown(fare('pointerdown', 60, 60));
  olaylar.pointerup(fare('pointerup', 60, 60));
  assert.deepEqual(d.elOlaylar, [{ tur: 'desteTik', id: 'd1' }, { tur: 'desteTik', id: 'd1' }]);
  assert.deepEqual(d.islemler, []);
  // Seçili kart yokken A (elde ya da taşınan kart da yok) bir şey yapmaz.
  d.secili = null;
  d.islemler.length = 0;
  tus('a');
  assert.deepEqual(d.islemler, []);
  kontrol.coz();
});

test('kisayollar: Türkçe Q ve AZERTY düzenlerinde simgeler e.key ile çözülür, rakam koduna kapılmaz', async () => {
  const { tusAdi, kisayolBul } = await yukle('kisayollar');
  // Türkçe Q: '+' = Shift+4 (Digit4), '=' = Shift+0 (Digit0): boşta yakınlaştırır, destenin üstünde Shift+rakamdır
  assert.equal(tusAdi({ key: '+', code: 'Digit4', shiftKey: true }), '+');
  assert.equal(kisayolBul({ key: '+', code: 'Digit4', shiftKey: true }, null).eylem, 'yaklas');
  assert.equal(kisayolBul({ key: '=', code: 'Digit0', shiftKey: true }, null).eylem, 'yaklas');
  assert.equal(kisayolBul({ key: '+', code: 'Digit4', shiftKey: true }, 'deste').eylem, 'masayaAc');
  assert.equal(kisayolBul({ key: '=', code: 'Digit0', shiftKey: true }, 'deste').eylem, 'masayaAc');
  assert.equal(kisayolBul({ key: '+', code: 'Equal' }, null).eylem, 'yaklas');
  assert.equal(kisayolBul({ key: '=', code: 'Equal' }, null).eylem, 'yaklas');
  // Türkçe Q: '4' ve '0' normal rakamdır
  assert.equal(kisayolBul({ key: '4', code: 'Digit4' }, 'deste').eylem, 'cek');
  // AZERTY: '-' Digit6 üstünde, '?' KeyM üstünde (Shift+,)
  assert.equal(tusAdi({ key: '-', code: 'Digit6' }), '-');
  assert.equal(kisayolBul({ key: '-', code: 'Digit6' }, 'deste').eylem, 'yaklas');
  assert.equal(kisayolBul({ key: '?', code: 'KeyM', shiftKey: true }, null).eylem, 'liste');
  assert.equal(kisayolBul({ key: '?', code: 'KeyM', shiftKey: true }, 'deste').eylem, 'liste'); // menü açmaz
  // AZERTY: rakamlar Shift ister; key '&' iken Digit1 yedeği rakam sayılır
  assert.equal(tusAdi({ key: '&', code: 'Digit1', shiftKey: false }), '1');
  assert.equal(tusAdi({ key: '1', code: 'Digit1', shiftKey: true }), '1');
});

test('kontrol: deste/zar taşırken desteye tıklamak ve A desteyeEkle göndermez, normal bırakır', async () => {
  const { d, kontrol, olaylar, fare, tus } = await kisayolDuzeni();
  d.yer = { id: 'd2', masa: [1, 1] }; // taşıdığım parça bir deste
  olaylar.pointerdown(fare('pointerdown', 10, 10));
  olaylar.pointerup(fare('pointerup', 10, 10)); // tıkla-al
  await new Promise((r) => setTimeout(r, 5));
  d.yer = { id: 'd1', masa: [20, 20] };
  olaylar.pointermove(fare('pointermove', 60, 60));
  tus('a');
  olaylar.pointerdown(fare('pointerdown', 60, 60));
  olaylar.pointerup(fare('pointerup', 60, 60));
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(d.islemler.filter((o) => o.tur === 'desteyeEkle'), []);
  assert.deepEqual(d.birakmalar, [['d2', 20, 20]]); // birleşme birak ile (sunucuda YAPISMA)
  kontrol.coz();
});

test('kontrol: basılı tutulan tuş (repeat) çekme/karıştırma/atma/eklemeyi yinelemez', async () => {
  const { d, kontrol, tus, imlec } = await kisayolDuzeni();
  imlec();
  tus('3'); tus('3', { repeat: true }); tus('3', { repeat: true });
  tus('k'); tus('k', { repeat: true });
  tus('R', { shiftKey: true }); tus('R', { shiftKey: true, repeat: true });
  assert.deepEqual(d.islemler.map((o) => o.tur), ['cek', 'karistir', 'zarlar']);
  // Kamera tuşları deste üstündeyken de her tekrarda çalışır.
  const once = d.kameralar.length;
  tus('ArrowLeft'); for (let i = 0; i < 4; i++) tus('ArrowLeft', { repeat: true });
  assert.equal(d.kameralar.length - once, 5);
  tus('+'); for (let i = 0; i < 4; i++) tus('+', { repeat: true });
  assert.equal(d.kameralar.length - once, 10);
  // Q destenin üstündeyken desteyi döndürür (bir kez; tekrar yinelemez), kamera dönmez.
  tus('q'); for (let i = 0; i < 4; i++) tus('q', { repeat: true });
  assert.equal(d.kameralar.length - once, 10);
  assert.deepEqual(d.islemler.at(-1), { tur: 'dondur', id: 'd1', yon: -1 });
  assert.equal(d.islemler.filter((o) => o.tur === 'dondur').length, 1);
  kontrol.coz();
});

test('kontrol: taşıdığım kartı H ele alınca tutuş biter, sonraki tıklama birak göndermez', async () => {
  const { d, kontrol, olaylar, fare, tus } = await kisayolDuzeni();
  d.yer = { id: 'k1', masa: [1, 1] };
  olaylar.pointerdown(fare('pointerdown', 10, 10));
  olaylar.pointerup(fare('pointerup', 10, 10));
  await new Promise((r) => setTimeout(r, 5));
  olaylar.pointermove(fare('pointermove', 60, 60));
  tus('h');
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(d.islemler, [{ tur: 'elineAl', id: 'k1' }]);
  d.yer = { id: null, masa: [30, 30] };
  olaylar.pointerdown(fare('pointerdown', 70, 70));
  olaylar.pointerup(fare('pointerup', 70, 70));
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(d.birakmalar, []);
  kontrol.coz();
});

test('kontrol: Esc el seçimine esc olarak gider; A desteTik', async () => {
  const { d, kontrol, tus, imlec } = await kisayolDuzeni();
  imlec();
  d.secili = 'b5';
  tus('a');
  tus('Escape');
  assert.deepEqual(d.elOlaylar, [{ tur: 'desteTik', id: 'd1' }, { tur: 'esc' }]);
  assert.deepEqual(d.islemler, []);
  kontrol.coz();
});

test('kontrol: elde seçili kart varken masaya tık koyar (Alt: kapalı), masa dışı tık kaldırır; masadaki parçayı tutmaz, sürükleme kamerayı kaydırır', async () => {
  const { d, kontrol, olaylar, fare } = await kisayolDuzeni();
  const tik = (x, y, oz = {}) => {
    olaylar.pointerdown({ ...fare('pointerdown', x, y), ...oz });
    olaylar.pointerup({ ...fare('pointerup', x + 1, y), ...oz }); // 4 px altı kıpırdama tık sayılır
  };
  d.secili = 'b5';
  d.yer = { id: null, masa: [7, 8] };
  tik(10, 10);
  tik(10, 10, { altKey: true });
  d.yer = { id: 'k1', masa: [3, 4] }; // masadaki bir kartın üstü: tutulmaz, kart oraya konur
  tik(10, 10);
  d.yer = { id: null, masa: null }; // ufuk (masa düzlemi yok)
  tik(10, 10);
  d.yer = { id: null, masa: [140, 0] }; // masa yüzeyinin sınırı ötesi
  tik(10, 10);
  // Sürükleme: kamera kayar, el olayı yok.
  d.yer = { id: null, masa: [7, 8] };
  const once = d.kameralar.length;
  olaylar.pointerdown(fare('pointerdown', 10, 10));
  olaylar.pointermove(fare('pointermove', 40, 40));
  olaylar.pointerup(fare('pointerup', 40, 40));
  assert.ok(d.kameralar.length > once);
  // Dokunmatikte ikinci parmak (kıstırma) tıklamayı iptal eder.
  olaylar.pointerdown({ ...fare('pointerdown', 10, 10), pointerType: 'touch', pointerId: 5 });
  olaylar.pointerdown({ ...fare('pointerdown', 90, 90), pointerType: 'touch', pointerId: 6 });
  olaylar.pointerup({ ...fare('pointerup', 90, 90), pointerType: 'touch', pointerId: 6 });
  olaylar.pointerup({ ...fare('pointerup', 10, 10), pointerType: 'touch', pointerId: 5 });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(d.elOlaylar, [
    { tur: 'masaTik', x: 7, z: 8, alt: false },
    { tur: 'masaTik', x: 7, z: 8, alt: true },
    { tur: 'masaTik', x: 3, z: 4, alt: false },
    { tur: 'bosTik' },
    { tur: 'bosTik' },
  ]);
  assert.deepEqual(d.tutlar, []);
  assert.deepEqual(d.islemler, []);
  assert.deepEqual(d.birakmalar, []);
  // Seçim yokken aynı tık masadaki kartı tutar (eski akış).
  d.secili = null;
  d.yer = { id: 'k1', masa: [3, 4] };
  olaylar.pointerdown(fare('pointerdown', 10, 10));
  assert.deepEqual(d.tutlar, ['k1']);
  kontrol.coz();
});

test('kontrol: Enter / Shift+Enter seçili el kartını oynar; seçim yokken Enter bir şey yapmaz', async () => {
  const { d, kontrol, tus, imlec } = await kisayolDuzeni();
  imlec(); // imleç destenin üstünde olsa da Enter el kartı içindir
  d.secili = 'b5';
  const e1 = tus('Enter', { code: 'Enter' });
  const e2 = tus('Enter', { code: 'Enter', shiftKey: true });
  tus('Enter', { code: 'Enter', repeat: true }); // basılı tutulunca yinelenmez
  assert.equal(e1.engellendi, true);
  assert.equal(e2.engellendi, true);
  assert.deepEqual(d.elOlaylar, [{ tur: 'enter', shift: false }, { tur: 'enter', shift: true }]);
  d.secili = null;
  d.elOlaylar.length = 0;
  const e3 = tus('Enter', { code: 'Enter' });
  assert.equal(e3.engellendi, undefined);
  assert.deepEqual(d.elOlaylar, []);
  assert.deepEqual(d.islemler, []);
  kontrol.coz();
});

test('kontrol: seçili el kartıyla imleç ipucu (masa/deste/yok) ve yalnız deste vurgusu', async () => {
  const { d, kontrol, olaylar, fare } = await kisayolDuzeni();
  d.secili = 'b5';
  d.yer = { id: 'd1', masa: [1, 1] };
  olaylar.pointermove(fare('pointermove', 20, 30));
  d.yer = { id: 'k1', masa: [2, 2] };
  olaylar.pointermove({ ...fare('pointermove', 21, 31), altKey: true });
  d.yer = { id: null, masa: null };
  olaylar.pointermove(fare('pointermove', 22, 32));
  olaylar.pointerleave();
  assert.deepEqual(d.ipuclari, [
    { x: 20, y: 30, hedef: 'deste', alt: false },
    { x: 21, y: 31, hedef: 'masa', alt: true },
    { x: 22, y: 32, hedef: null, alt: false },
    null,
  ]);
  // Seçiliyken masadaki kart vurgulanmaz (tık onu tutmaz, oraya koyar); deste vurgulanır.
  assert.deepEqual(d.vurgular.slice(0, 2), ['d1', null]);
  kontrol.coz();
});

test('zarOzeti: atlanan zar varsa bildirir', async () => {
  const { zarOzeti } = await yukle('kisayollar');
  const r = { degerler: [{ id: 'a', deger: 2 }, { id: 'b', deger: 4 }], toplam: 6, atlanan: 0 };
  assert.equal(zarOzeti(r), 'Zarlar: 2, 4 — toplam 6');
  assert.equal(zarOzeti({ ...r, atlanan: 2 }), 'Zarlar: 2, 4 — toplam 6 (2 zar atılmadı)');
});

test('oyuncu: renk sırası palete, çerçeve haritası ve lejant', async () => {
  const o = await yukle('oyuncu');
  const renkler = { Ali: 0, Veli: 1, Ayse: 11, Bozuk: 'x', Eksi: -1 };
  assert.equal(o.oyuncuRengi(renkler, 'Ali'), o.OYUNCU_RENKLERI[0]);
  assert.equal(o.oyuncuRengi(renkler, 'Ayse'), o.OYUNCU_RENKLERI[1]); // palet döner
  for (const ad of ['Bozuk', 'Eksi', 'Yok', 'toString', 'constructor']) assert.equal(o.oyuncuRengi(renkler, ad), null, ad);
  assert.equal(o.oyuncuRengi(null, 'Ali'), null);
  assert.equal(o.OYUNCU_RENKLERI.length, require('../games/masa').RENK_SAYISI);
  assert.equal(new Set(o.OYUNCU_RENKLERI).size, o.OYUNCU_RENKLERI.length);
  // Başkasının eli sahibinin renginde; benim elim çerçevesiz; tutan, eli geçersiz kılar; sürüklediğim benim rengimde.
  const masa = [{ id: 'el:Veli:0', sahip: 'Veli' }, { id: 'el:Ali:0', sahip: 'Ali' }, { id: 'b1' }, { id: 'b2' }, { id: 'b3' }];
  const m = o.cerceveler({ masa, tutulan: new Map([['b1', 'Veli'], ['b9', 'Kimse']]), yerel: ['b2'], ben: 'Ali', renkler });
  assert.deepEqual([...m], [['el:Veli:0', o.OYUNCU_RENKLERI[1]], ['b1', o.OYUNCU_RENKLERI[1]], ['b2', o.OYUNCU_RENKLERI[0]]]);
  assert.equal(o.cerceveler({ yerel: ['b2'], ben: 'Yeni', renkler }).size, 0); // rengim gelmeden çerçeve yok
  assert.equal(o.cerceveler().size, 0);
  // Lejant: ben önce, rengi olmayan ve odada olmayan yok.
  assert.deepEqual(o.oyuncuListesi(renkler, ['Veli', 'Ayse', 'Yok', 'Veli'], 'Ali').map((x) => [x.ad, x.ben]), [['Ali', true], ['Ayse', false], ['Veli', false]]);
  assert.deepEqual(o.oyuncuListesi({}, ['Veli'], 'Ali'), []);
  // Kart sayıları: başkalarının elleri + benim elim; lejantta yalnız pozitif tamsayı.
  const sayilar = o.kartSayilari([{ sahip: 'Veli', adet: 7 }, { sahip: 'Ayse', adet: 0 }, null], 'Ali', 3);
  assert.deepEqual(sayilar, { Veli: 7, Ali: 3 });
  assert.deepEqual(o.kartSayilari([], 'Ali', 0), {});
  assert.deepEqual(o.oyuncuListesi(renkler, ['Veli', 'Ayse'], 'Ali', { ...sayilar, Ayse: -2 }).map((x) => [x.ad, x.kart]), [['Ali', 3], ['Ayse', 0], ['Veli', 7]]);
  // El etiketleri: sahibinin renginde, elden masa ortasına doğru ETIKET_ICERI kadar içeride; boş/bozuk el yok.
  const et = o.elEtiketleri([{ sahip: 'Veli', adet: 7, x: 0, z: -68 }, { sahip: 'Ayse', adet: 0, x: 0, z: 68 }, { sahip: 'X', adet: 1, x: NaN, z: 0 }], renkler);
  assert.deepEqual(et, [{ anahtar: 'Veli', ad: 'Veli', adet: 7, renk: o.OYUNCU_RENKLERI[1], x: 0, z: -68 + o.ETIKET_ICERI }]);
});

test('setler: kayıt, paketli yüz atlası ve uv; bilinmeyen set kartı iskambil arkasına düşer', async () => {
  const st = await yukle('bilesen/setler');
  const yz = await yukle('bilesen/yuzler');
  const veri = require('../public/masa/setler.json');
  st.setleriYukle(veri);
  assert.deepEqual(st.setListesi().map((s) => s.id), ['kervan', 'yayla', 'magara', 'meclis', 'vampir', 'yabanci', 'renkli']);
  assert.deepEqual(st.setListesi().map((s) => s.yeniTur), [false, false, false, false, false, true, false]);
  assert.ok(st.setListesi().every((s) => s.kurallar.length >= 5), 'her setin kuralları olmalı');
  assert.deepEqual(st.setListesi().filter((s) => s.anlatici).map((s) => s.id), ['vampir']);
  // Set adı, açıklaması ve kurallarının hepsinin İngilizcesi var.
  const sozluk = {};
  new Function('I18N', require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/lang/en-games.js'), 'utf8'))({ add: (o) => Object.assign(sozluk, o) });
  for (const s of st.setListesi()) for (const m of [s.ad, s.aciklama, ...s.kurallar]) assert.ok(sozluk[m], `İngilizcesi yok: ${m}`);
  assert.equal(st.setKarti('mc-sadik').ad, 'Sadık');
  assert.equal(st.setKarti('toString'), null);
  // Başta atlas boş; ilk sorulan kartın seti (paketi) etkinleşir: önce arkaları, sonra kartları.
  assert.equal(st.setHucreSayisi(), 0);
  const s0 = st.setSurum();
  assert.equal(st.setHucresi({ arka: 'mc-rol' }), 0);
  assert.deepEqual(st.aktifPaketler(), ['meclis']);
  assert.equal(st.setSurum(), s0 + 1);
  const meclisArka = Object.keys(veri.arkalar).filter((k) => k.startsWith('mc-')).length;
  const meclisKart = Object.keys(veri.kartlar).filter((k) => k.startsWith('mc-')).length;
  assert.equal(st.setHucreSayisi(), meclisArka + meclisKart);
  assert.ok(st.setHucresi({ kod: { k: 'mc-sadik' } }) >= meclisArka);
  assert.equal(st.setSurum(), s0 + 1, 'aynı paketin kartı sürümü değiştirmez');
  assert.equal(st.setHucresi({ kod: { k: 'yok' } }), -1);
  assert.equal(st.setHucresi({ kod: { r: 5, s: 'S' } }), -1);
  // Başka setin kartı: paketi eklenir, öncekilerin hücreleri yerinde kalır.
  const sadik = st.setHucresi({ kod: { k: 'mc-sadik' } });
  assert.ok(st.setHucresi({ kod: { k: 'kr-orman' } }) >= meclisArka + meclisKart);
  assert.deepEqual(st.aktifPaketler(), ['meclis', 'kervan']);
  assert.equal(st.setHucresi({ kod: { k: 'mc-sadik' } }), sadik);
  // Biçim ve boy: arkadan; kapalı karo arka anahtarından, iskambil kart.
  assert.deepEqual(st.setBicim({ k: 'kr-orman' }), { bicim: 'altigen', boy: 12 });
  assert.deepEqual(st.setBicim(null, 'bm-karo'), { bicim: 'kare', boy: 12 });
  assert.deepEqual(st.setBicim({ k: 'yk-odun' }), { bicim: 'yuvarlak', boy: 3.6 });
  assert.deepEqual(st.setBicim({ r: 3, s: 'S' }), { bicim: 'kart', boy: 6.3 });
  // Bütün setler etkinken atlas 4096'yı aşmaz; uv kutuları [0,1] içinde ve ayrık; biçimli kartın kutusu kare.
  for (const k of Object.keys(veri.kartlar)) yz.yuzUv({ k });
  const o = yz.setAtlasOlcu();
  assert.ok(o.h <= 4096 && o.sutun * o.satir >= st.setHucreSayisi());
  assert.equal(st.setHucreSayisi(), Object.keys(veri.arkalar).length + Object.keys(veri.kartlar).length);
  const kutular = [...Object.keys(veri.arkalar).map((a) => [st.setHucresi({ arka: a }), yz.yuzUv(null, a)]), ...Object.keys(veri.kartlar).map((k) => [st.setHucresi({ kod: { k } }), yz.yuzUv({ k })])]
    .sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  for (const y of kutular) {
    assert.equal(y.atlas, 1);
    assert.ok(y.uv.every((v) => v >= 0 && v <= 1) && y.uv[0] < y.uv[2] && y.uv[1] < y.uv[3]);
  }
  for (let i = 1; i < kutular.length; i++) {
    const [a, b] = [kutular[i - 1].uv, kutular[i].uv];
    assert.ok(a[2] <= b[0] || a[3] <= b[1] || b[3] <= a[1], `hücre ${i}`);
  }
  const hex = yz.yuzUv({ k: 'kr-orman' }).uv;
  assert.ok(Math.abs((hex[2] - hex[0]) * o.w - (hex[3] - hex[1]) * o.h) < 12, 'altıgen karonun kutusu kare');
  const kart = yz.yuzUv({ k: 'mc-sadik' }).uv;
  assert.ok((kart[3] - kart[1]) * o.h > (kart[2] - kart[0]) * o.w * 1.3, 'kart kutusu dikdörtgen');
  // İskambil ve bilinmeyen: ilk atlas (bilinmeyen set kartı ve bilinmeyen arka = iskambil arka yüzü).
  assert.deepEqual(yz.yuzUv({ r: 14, s: 'S' }), { atlas: 0, uv: yz.uv({ r: 14, s: 'S' }) });
  assert.deepEqual(yz.yuzUv({ k: 'yok' }), { atlas: 0, uv: yz.uv(null) });
  assert.deepEqual(yz.yuzUv(null, 'yok'), { atlas: 0, uv: yz.uv(null) });
  assert.deepEqual(yz.yuzUv(null), { atlas: 0, uv: yz.uv(null) });
  // Çok hücrede sütun artar, yükseklik 4096'da kalır.
  assert.ok(yz.setAtlasOlcu(500).h <= 4096 && yz.setAtlasOlcu(500).sutun > 8);
});

test('sahne: karo ve jeton yığın yükseklikleri; karonun üstündeki jeton, figür ve kart karonun üstünden başlar', async () => {
  const st = await yukle('bilesen/setler');
  st.setleriYukle(require('../public/masa/setler.json'));
  const { layout, KALIN, yiginBoyu } = await yukle('sahne/serbest');
  const durum = { bilesenler: [
    { id: 'h', tur: 'kart', x: 0, z: 0, acik: true, kod: { k: 'kr-orman' }, aci: 0 },
    { id: 'j', tur: 'kart', x: 1, z: 1, acik: true, kod: { k: 'kr-s4' }, aci: 0 },
    { id: 'f', tur: 'figur', sekil: 'ev', renk: 2, x: -2, z: 1, aci: 30 },
    { id: 'u', tur: 'figur', sekil: 'piyon', renk: 1, x: 30, z: 0, aci: 0 },
    { id: 'd', tur: 'deste', x: 40, z: 0, acik: false, adet: 30, ust: null, arka: 'kr-arazi' },
    { id: 'y', tur: 'deste', x: 60, z: 0, acik: true, adet: 20, ust: { k: 'kr-tuz' } },
  ] };
  const s = layout(durum, { ben: 'Ben', oturanlar: ['Ben'] });
  const b = Object.fromEntries(s.masa.map((x) => [x.id, x]));
  assert.deepEqual([b.h.bicim, b.h.boy, b.h.konum[1], b.h.taban], ['altigen', 12, KALIN.altigen, 0]);
  assert.equal(b.j.bicim, 'yuvarlak');
  assert.equal(b.j.taban, KALIN.altigen);
  assert.equal(b.j.konum[1], KALIN.altigen + KALIN.yuvarlak);
  assert.deepEqual([b.f.sekil, b.f.renk, b.f.aci, b.f.taban, b.f.konum[1]], ['ev', 2, 30, KALIN.altigen, KALIN.altigen]);
  assert.deepEqual([b.u.taban, b.u.konum[1]], [0, 0]);
  assert.deepEqual([b.d.bicim, b.d.konum[1]], ['altigen', yiginBoyu('altigen', 30)]);
  assert.equal(b.y.bicim, 'yuvarlak');
  // Yığın sıkışır: 30 karo 30 kat kalınlıktan alçak, ama 10'dan yüksek.
  assert.ok(yiginBoyu('altigen', 30) < 30 * KALIN.altigen && yiginBoyu('altigen', 30) > 10 * KALIN.altigen);
  assert.equal(yiginBoyu('kart', 52), 52 * 0.03);
});

test('setler: layout arka yüzü taşır; başkasının elinde set kartları arka sayısı kadar, elde set kartları iskambilden sonra', async () => {
  const st = await yukle('bilesen/setler');
  st.setleriYukle(require('../public/masa/setler.json'));
  const { layout } = await yukle('sahne/serbest');
  const { kartAdi, elImza } = await yukle('hud');
  const durum = { bilesenler: [
    { id: 'b1', tur: 'deste', x: 0, z: 0, acik: false, adet: 7, ust: null, arka: 'mc-rol' },
    { id: 'b2', tur: 'kart', x: 5, z: 5, acik: false, kod: null, arka: 'mc-yasa' },
    { id: 'el:Ali', tur: 'el', sahip: 'Ali', adet: 3, arkalar: { 'mc-rol': 1, 'mc-uye': 1 } },
    { id: 'b3', tur: 'kart', sahip: 'Ben', kod: { k: 'mc-hain' } },
    { id: 'b4', tur: 'kart', sahip: 'Ben', kod: { r: 3, s: 'S' } },
    { id: 'b5', tur: 'kart', sahip: 'Ben', kod: { k: 'mc-uye-hain' } },
  ] };
  const s = layout(durum, { ben: 'Ben', oturanlar: ['Ben', 'Ali'] });
  assert.equal(s.masa.find((b) => b.id === 'b1').arka, 'mc-rol');
  assert.equal(s.masa.find((b) => b.id === 'b2').arka, 'mc-yasa');
  assert.deepEqual(s.masa.filter((b) => b.sahip === 'Ali').map((b) => b.arka), [undefined, 'mc-rol', 'mc-uye']);
  assert.deepEqual(s.el.map((b) => b.id), ['b4', 'b3', 'b5']);
  assert.equal(kartAdi({ k: 'mc-hain' }), 'Hain');
  assert.equal(kartAdi({ k: 'yok' }), '?');
  assert.notEqual(elImza([{ id: 'x', kod: { k: 'mc-hain' } }]), elImza([{ id: 'x', kod: { k: 'mc-sadik' } }]));
});

test('ag: işaret ve perde ack\'li olaylar olarak gider; gelen işaret ve tutulanlar dinleyicilere iner', async () => {
  const { baglan } = await yukle('ag');
  const s = sahteSoket();
  const gelen = [];
  const ag = baglan(s, { isaret: (m) => gelen.push(['isaret', m]), tutulanlar: (m) => gelen.push(['tutulanlar', m]) });
  ag.ac();
  s.dinleyiciler.get('masa:isaret').forEach((f) => f({ by: 'Veli', x: 3, z: 4 }));
  s.dinleyiciler.get('masa:tutulanlar').forEach((f) => f({ tutulan: { b1: 'Ali' } }));
  assert.deepEqual(gelen, [['isaret', { by: 'Veli', x: 3, z: 4 }], ['tutulanlar', { tutulan: { b1: 'Ali' } }]]);
  ag.isaret(1.5, -2);
  assert.deepEqual(s.gidenler.at(-1).a[0], { x: 1.5, z: -2 });
  assert.equal(s.gidenler.at(-1).olay, 'masa:isaret');
  ag.perde({ acik: true, uyanik: ['Ali'], mesaj: 'Gece' });
  assert.equal(s.gidenler.at(-1).olay, 'masa:perde');
  assert.deepEqual(s.gidenler.at(-1).a[0], { acik: true, uyanik: ['Ali'], mesaj: 'Gece' });
  ag.kapat();
});

test('set kartları: yazıları sitenin diliyle çizilir, her yazının İngilizcesi var', async () => {
  const st = await yukle('bilesen/setler');
  const { kartAdi } = await yukle('hud');
  const veri = require('../public/masa/setler.json');
  st.setleriYukle(veri);
  try {
    const harfli = (s) => typeof s === 'string' && /\p{L}{2}/u.test(s);
    const eksik = new Set();
    for (const c of Object.values(veri.kartlar)) {
      for (const a of ['alt', 'ust', 'metin']) if (harfli(c[a]) && !veri.en[c[a]]) eksik.add(c[a]);
      if (harfli(c.ad) && !veri.en[c.ad.replace(/ \d+$/, '')]) eksik.add(c.ad);
    }
    for (const a of Object.values(veri.arkalar)) if (harfli(a.yazi) && !veri.en[a.yazi]) eksik.add(a.yazi);
    assert.deepEqual([...eksik], []);

    st.setHucresi({ kod: { k: 'mc-hain' } });
    const once = st.setSurum();
    assert.equal(kartAdi({ k: 'mc-hain' }), 'Hain');
    st.kartDiliSec('en');
    assert.ok(st.setSurum() > once, 'dil değişince atlas yeniden çizilir');
    assert.equal(kartAdi({ k: 'mc-hain' }), 'Traitor');
    assert.equal(st.setKarti('rs-k7').ad, 'Red 7');
    assert.equal(st.setKarti('mc-hain').renk, veri.kartlar['mc-hain'].renk);
    assert.equal(st.setArkasi('mc-rol').yazi, 'ROLE');
    assert.ok(st.setHucreleri().some((h) => h.kart && h.kart.ad === 'Traitor'));
    assert.equal(veri.kartlar['mc-hain'].ad, 'Hain', 'veri değişmez');
    const ayni = st.setSurum();
    st.kartDiliSec('en');
    assert.equal(st.setSurum(), ayni);
  } finally { st.kartDiliSec('tr'); }
  assert.equal(kartAdi({ k: 'mc-hain' }), 'Hain');
});

test('kontrol: fareyle parçanın üstüne gelince kart sayısı göstergesi istenir; boşta, dokunmatikte, basınca ve çıkınca gizlenir', async () => {
  const { olaylar, d, kontrol, fare } = await kisayolDuzeni();
  olaylar.pointermove(fare('pointermove', 50, 60));
  assert.deepEqual(d.sayaclar.at(-1), { id: 'd1', x: 50, y: 60 });
  d.yer = { id: null, masa: [5, 5] };
  olaylar.pointermove(fare('pointermove', 70, 60));
  assert.equal(d.sayaclar.at(-1), null);
  d.yer = { id: 'k1', masa: [5, 5] };
  olaylar.pointermove({ ...fare('pointermove', 70, 60), pointerType: 'pen' });
  assert.deepEqual(d.sayaclar.at(-1), { id: 'k1', x: 70, y: 60 });
  olaylar.pointermove({ ...fare('pointermove', 70, 60), pointerType: 'touch' });
  assert.equal(d.sayaclar.at(-1), null);
  olaylar.pointermove(fare('pointermove', 70, 60));
  assert.equal(d.sayaclar.at(-1).id, 'k1');
  olaylar.pointerleave({});
  assert.equal(d.sayaclar.at(-1), null);
  olaylar.pointermove(fare('pointermove', 70, 60));
  olaylar.pointerdown(fare('pointerdown', 70, 60));
  assert.equal(d.sayaclar.at(-1), null);
  // Parça tutulup taşınırken gösterge çıkmaz.
  olaylar.pointerup(fare('pointerup', 70, 60));
  olaylar.pointermove(fare('pointermove', 80, 60));
  assert.equal(d.sayaclar.at(-1), null);
  kontrol.coz();
});

test('kontrol: Ctrl/Cmd + tık parçayı seçime ekler/çıkarır; seçili parçayı sürüklemek hepsini aynı düzende taşır ve bırakır', async () => {
  const { olaylar, d, kontrol, fare } = await kisayolDuzeni();
  d.konumlar = { k1: [0, 0], k2: [10, 5], d1: [-20, 0] };
  const cmd = (tur, x, y) => ({ ...fare(tur, x, y), metaKey: true });
  d.yer = { id: 'k1', masa: [0, 0] };
  olaylar.pointerdown(cmd('pointerdown'));
  olaylar.pointerup(cmd('pointerup'));
  d.yer = { id: 'k2', masa: [10, 5] };
  olaylar.pointerdown(cmd('pointerdown'));
  olaylar.pointerup(cmd('pointerup'));
  assert.deepEqual(d.secimler.at(-1), ['k1', 'k2']);
  assert.equal(d.tutlar.length, 0); // seçmek tutmaz
  // Seçili k1'e basıp sürükle: ikisi birlikte tutulur, k2 aynı uzaklıkta gider.
  d.yer = { id: 'k1', masa: [0, 0] };
  olaylar.pointerdown(fare('pointerdown'));
  assert.deepEqual(d.grup[0], ['tut', ['k1', 'k2']]);
  d.yer = { id: null, masa: [20, 20] };
  olaylar.pointermove(fare('pointermove', 30, 30));
  assert.deepEqual(d.grup.at(-1), ['tasi', [{ id: 'k1', x: 20, z: 20 }, { id: 'k2', x: 30, z: 25 }]]);
  olaylar.pointerup(fare('pointerup', 30, 30));
  await bekle(0);
  assert.deepEqual(d.grup.at(-1), ['birak', [{ id: 'k1', x: 20, z: 20 }, { id: 'k2', x: 30, z: 25 }]]);
  assert.equal(d.birakmalar.length, 0);
  assert.deepEqual(d.secimler.at(-1), ['k1', 'k2']); // seçim bırakınca da kalır
  // Seçili olmayan parçaya basmak seçimi bırakır ve yalnız onu tutar.
  d.yer = { id: 'd1', masa: [-20, 0] };
  olaylar.pointerdown(fare('pointerdown'));
  assert.deepEqual(d.secimler.at(-1), []);
  assert.deepEqual(d.tutlar, ['d1']);
  kontrol.coz();
});

test('kontrol: çoklu seçim — ikinci tık çıkarır, Esc ve boş yere tık seçimi bırakır; grup vazgeçince hepsi geri alınır', async () => {
  const { olaylar, d, kontrol, fare, tus } = await kisayolDuzeni();
  d.konumlar = { k1: [0, 0], k2: [10, 5] };
  const cmd = (tur) => ({ ...fare(tur), metaKey: true });
  for (const id of ['k1', 'k2', 'k2']) { d.yer = { id, masa: [0, 0] }; olaylar.pointerdown(cmd('pointerdown')); olaylar.pointerup(cmd('pointerup')); }
  assert.deepEqual(d.secimler.at(-1), ['k1']);
  tus('Escape', { code: 'Escape' });
  assert.deepEqual(d.secimler.at(-1), []);
  for (const id of ['k1', 'k2']) { d.yer = { id, masa: [0, 0] }; olaylar.pointerdown(cmd('pointerdown')); olaylar.pointerup(cmd('pointerup')); }
  d.yer = { id: null, masa: [40, 40] };
  olaylar.pointerdown(fare('pointerdown', 10, 10));
  olaylar.pointerup(fare('pointerup', 10, 10));
  assert.deepEqual(d.secimler.at(-1), []);
  // Grup tutulup Esc ile bırakılmadan geri alınır.
  for (const id of ['k1', 'k2']) { d.yer = { id, masa: [0, 0] }; olaylar.pointerdown(cmd('pointerdown')); olaylar.pointerup(cmd('pointerup')); }
  d.yer = { id: 'k2', masa: [10, 5] };
  olaylar.pointerdown(fare('pointerdown'));
  await bekle(0);
  tus('Escape', { code: 'Escape' });
  assert.deepEqual(d.grup.at(-1), ['geriAl', ['k1', 'k2']]);
  kontrol.coz();
});

test('kontrol: grup tutulamazsa (başkası tutuyor) bildirilir ve yerel konumlar temizlenir', async () => {
  const { olaylar, d, kontrol, fare } = await kisayolDuzeni();
  d.konumlar = { k1: [0, 0], k2: [10, 5] };
  d.grupCevap = { error: 'Bu parçayı başkası tutuyor.' };
  const cmd = (tur) => ({ ...fare(tur), metaKey: true });
  for (const id of ['k1', 'k2']) { d.yer = { id, masa: [0, 0] }; olaylar.pointerdown(cmd('pointerdown')); olaylar.pointerup(cmd('pointerup')); }
  d.yer = { id: 'k1', masa: [0, 0] };
  olaylar.pointerdown(fare('pointerdown'));
  await bekle(0);
  assert.ok(d.bildirimler.includes('Bu parçayı başkası tutuyor.'));
  assert.deepEqual(d.yerel.slice(-2), [['k1', null], ['k2', null]]);
  kontrol.coz();
});

test('hazır oyunlar: dik telefon ekranında ilk dizilimin iki kenarı da görünür', async () => {
  const { hazirKamera } = await yukle('kamera');
  const { setParcalari, VERI, boyOf } = require('../games/masa/setler');
  const oran = 268 / 630;
  for (const st of VERI.setler) {
    const { parcalar } = setParcalari(st.id, st.kisi?.[1]);
    const konumlar = parcalar.map((p) => {
      const kart = p.kod || p.kodlar?.[0];
      return { ...p, yarim: kart ? Math.max(4.4, boyOf(kart) * 0.55) : 2 };
    });
    const k = hazirKamera('ustten', { parcalar: konumlar, oran, kenar: { ust: 0.09, alt: 0.09 } });
    for (const p of konumlar) {
      const derinlik = k.uzaklik - (p.z + p.yarim - k.hedef[1]) * Math.cos(k.egim * Math.PI / 180);
      assert.ok(Math.abs(p.x - k.hedef[0]) + p.yarim < derinlik * oran * Math.tan(Math.PI / 8), st.id);
    }
  }
});

test('kart ve arka yüz görsellerinin kimliği dil değişince korunur', async () => {
  const st = await yukle('bilesen/setler');
  const veri = require('../public/masa/setler.json');
  st.setleriYukle(veri);
  try {
    for (const dil of ['tr', 'en']) {
      st.kartDiliSec(dil);
      for (const k of Object.keys(veri.kartlar)) assert.equal(st.setKarti(k).id, k);
      for (const k of Object.keys(veri.arkalar)) assert.equal(st.setArkasi(k).id, k);
    }
  } finally { st.kartDiliSec('tr'); }
});
