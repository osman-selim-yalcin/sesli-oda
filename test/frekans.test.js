// Frekans (Wavelength): puan dilimleri, yakalama, son hamle, uzatma, ipucu yasakları, takım kurma; sunucuda hedefin
// yalnız medyuma gitmesi, iki takımlı tur, ortak mod ve ayrılan medyum.
require('./preload');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, client, ack, http } = require('./helpers');
const F = require('../games/frekans');
const CARDS = require('../games/frekans-kartlar');

test('kartlar: en az 100, dört alanı dolu, tekrar yok', () => {
  assert.ok(CARDS.length >= 100, String(CARDS.length));
  for (const c of CARDS) assert.ok(c.length === 4 && c.every((s) => typeof s === 'string' && s.trim()), String(c));
  assert.equal(new Set(CARDS.map((c) => c.slice(0, 2).join('|'))).size, CARDS.length);
});

test('puan dilimleri ve rakip puanı', () => {
  assert.deepEqual([0, 4, 5, 12, 13, 20, 21].map((d) => F.pointsFor(90, 90 + d)), [4, 4, 3, 3, 2, 2, 0]);
  assert.equal(F.pointsFor(90, 70), 2);
  assert.deepEqual(F.scoreTurn({ target: 60, dial: 90, side: 'sol' }), { points: 0, rivalPoints: 1 });
  assert.deepEqual(F.scoreTurn({ target: 60, dial: 90, side: 'sag' }), { points: 0, rivalPoints: 0 });
  assert.deepEqual(F.scoreTurn({ target: 100, dial: 90, side: 'sag' }), { points: 3, rivalPoints: 1 });
  assert.deepEqual(F.scoreTurn({ target: 92, dial: 90, side: 'sag' }), { points: 4, rivalPoints: 0 }, 'tam isabette rakip puan alamaz');
});

test('tur sonrası: sıra, yakalama kuralı, son hamle, uzatma', () => {
  const next = (sol, sag, turn, points, overtime) => F.afterTurn({ score: { sol, sag }, turn, first: 'sol', points, overtime });
  assert.equal(next(3, 0, 'sol', 3).turn, 'sag');
  assert.equal(next(3, 2, 'sag', 2).turn, 'sol');
  // Yakalama: tam isabet + hâlâ geride
  assert.deepEqual(next(4, 8, 'sol', 4), { turn: 'sol', bonus: true, lastChance: false, overtime: false });
  assert.equal(next(8, 8, 'sol', 4).bonus, false, 'eşitlik geride olmak değildir');
  assert.equal(next(3, 8, 'sol', 3).bonus, false);
  // Başlayan 10'a ulaşınca öbürünün son hamlesi
  assert.deepEqual(next(10, 7, 'sol', 3), { turn: 'sag', bonus: false, lastChance: true, overtime: false });
  assert.deepEqual(next(10, 9, 'sag', 2), { winner: 'sol' });
  assert.deepEqual(next(10, 11, 'sag', 4), { winner: 'sag' });
  assert.deepEqual(next(12, 9, 'sag', 4), { turn: 'sag', bonus: true, lastChance: true, overtime: false });
  // İkinci takım ulaşınca oyun biter; başlayanın turunda +1'le ulaşsa da
  assert.deepEqual(next(8, 10, 'sag', 3), { winner: 'sag' });
  assert.deepEqual(next(5, 10, 'sol', 0), { winner: 'sag' });
  // Eşitlik: uzatma, tam tur oynanır
  assert.deepEqual(next(10, 10, 'sag', 3), { turn: 'sol', bonus: false, lastChance: false, overtime: true });
  assert.equal(next(10, 11, 'sol', 0, true).turn, 'sag');
  assert.deepEqual(next(10, 13, 'sag', 2, true), { winner: 'sag' });
});

test('ipucu: sayı, yüzde ve kart kelimeleri yasak', () => {
  const card = ['Soğuk', 'Sıcak', 'Cold', 'Hot'];
  assert.deepEqual(F.validateClue('  Ilık   kahve ', card), { text: 'Ilık kahve' });
  for (const bad of ['', '...', '%70', '70 derece', 'Yüzde yetmiş', 'SICAK', 'sıcaklık', 'biraz soğuk', 'hot dog', 'x'.repeat(61), null, 5]) {
    assert.ok(F.validateClue(bad, card).error, String(bad));
  }
  assert.match(F.validateClue('%50', card).error, /sayı/);
  const habit = CARDS.find((c) => c[0] === 'Kötü alışkanlık');
  assert.ok(F.validateClue('kötü huy', habit).error);
  assert.ok(F.validateClue('tırnak yemek', habit).text);
});

test('takımlar: 4+ kişi iki takım, 2-3 kişi ortak; tek kişilik takım olmaz', () => {
  assert.equal(F.seatMode(F.pickSeats(['a', 'b', 'c', 'd', 'e'])), 'teams');
  assert.equal(F.seatMode(F.pickSeats(['a', 'b', 'c'])), 'coop');
  assert.equal(F.seatMode({ sol: ['a', 'b'], sag: ['c'] }), null);
  assert.equal(F.seatMode({ sol: ['a', 'b'], sag: ['Bot', 'Bot'] }, 'Bot'), null);
});

// ---------- Sunucu ----------
let srv;
const sockets = [];
before(async () => { srv = await startServer({ env: { REJOIN_GRACE_MS: '50' } }); });
after(async () => {
  for (const s of sockets) s.close();
  await srv?.stop();
});

async function table(title, names) {
  const r = await http(srv.url, 'POST', '/rooms', { token: 'test:osyalcin', body: { name: title } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const by = {};
  for (const n of names) {
    const s = await client(srv.url, n);
    sockets.push(s);
    s.on('frekans', (g) => { s.game = g; });
    s.on('frekans:dial', (d) => { if (s.game) s.game.dial = d.dial; });
    const j = await ack(s, 'join', { token: s.token, clientId: `${n}-1`, room: r.json.room.id });
    assert.equal(j.error, undefined);
    s.game = j.frekans;
    by[n] = s;
  }
  return by;
}
async function until(fn, what) {
  for (let i = 0; i < 200; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail(`beklenen durum gelmedi: ${what}`);
}
async function open(by, players) {
  const [host, ...rest] = players;
  by[host].emit('lobby:open', { game: 'frekans' });
  for (const n of rest) by[n].emit('lobby:join', { game: 'frekans' });
  await new Promise((r) => setTimeout(r, 60));
  by[host].emit('lobby:start', { game: 'frekans' });
  await until(() => by[host].game?.phase === 'setup', 'kurulum');
  by[host].emit('frekans:begin');
  await until(() => Object.values(by).every((s) => s.game?.phase === 'clue'), 'ipucu aşaması');
}

test('sunucu: iki takım turu; hedef yalnız medyumda, yetkisiz hamleler işlemez', async () => {
  const names = ['A1', 'A2', 'A3', 'A4', 'Seyirci'];
  const by = await table('Frekans Takim', names);
  await open(by, names.slice(0, 4));
  const g = by.A1.game;
  assert.equal(g.mode, 'teams');
  const { psychic, turn } = g;
  const mate = g.teams[turn].find((n) => n !== psychic);
  const rival = g.teams[turn === 'sol' ? 'sag' : 'sol'][0];
  const target = by[psychic].game.target;
  assert.ok(Number.isInteger(target));
  for (const n of names) {
    if (n !== psychic) assert.equal(by[n].game.target, null, n);
    assert.ok(!('deck' in by[n].game) && !('knows' in by[n].game));
  }
  assert.ok((await ack(by[mate], 'frekans:clue', { text: 'deneme' })).error);
  assert.ok((await ack(by[psychic], 'frekans:clue', { text: '%50' })).error);
  assert.equal((await ack(by[psychic], 'frekans:clue', { text: 'zzz' })).ok, true);
  await until(() => by[mate].game.phase === 'guess', 'tahmin');
  assert.equal(by[mate].game.target, null);

  // Medyum ve rakip ibreye dokunamaz, kilitleyemez
  by[psychic].emit('frekans:dial', 3);
  by[rival].emit('frekans:dial', 3);
  by[psychic].emit('frekans:lock');
  const dial = target > 90 ? target - 30 : target + 30; // hedef dışı
  by[mate].emit('frekans:dial', dial);
  await until(() => by[rival].game.dial === dial, 'ibre herkese gider');
  by[mate].emit('frekans:lock');
  await until(() => by[rival].game.phase === 'side', 'rakip tahmini');
  assert.equal(by[rival].game.target, null);

  by[mate].emit('frekans:side', 'sol');
  by[rival].emit('frekans:lock'); // seçim yok: kilitlenmez
  by[rival].emit('frekans:side', target > dial ? 'sag' : 'sol');
  by[rival].emit('frekans:lock');
  await until(() => by.Seyirci.game.phase === 'reveal', 'açılış');
  const end = by.Seyirci.game;
  assert.equal(end.target, target);
  assert.deepEqual(end.result, { points: 0, rivalPoints: 1 });
  assert.equal(end.score[turn], 0);
  assert.equal(end.score[turn === 'sol' ? 'sag' : 'sol'], 1);

  by[mate].emit('frekans:next');
  await until(() => by.Seyirci.game.turnNo === 2, 'ikinci tur');
  assert.notEqual(by.Seyirci.game.turn, turn);
  assert.equal(by.Seyirci.game.target, null);

  // Medyum ayrılırsa aynı takımdan yenisi seçilir, hedef yeniden çekilir (takımda 2 kişi yoksa beklenir)
  by.Seyirci.emit('frekans:seat', { team: by.Seyirci.game.turn });
  await until(() => by[mate].game.teams[by[mate].game.turn].length === 3, 'seyirci katıldı');
  const old = by[mate].game.psychic;
  by[old].close();
  await until(() => by[mate].game.psychic && by[mate].game.psychic !== old, 'yeni medyum');
  assert.equal(by[mate].game.phase, 'clue');
  assert.equal(by[mate].game.turnNo, 2);
  by[mate].emit('frekans:end');
  await until(() => by[mate].game.done, 'bitti');
  assert.equal(by[mate].game.target, null, 'yarım kalan hedef gösterilmez');
});

test('sunucu: ortak mod kart sayar, tam isabet kart kazandırır, medyum sırayla değişir', async () => {
  const names = ['B1', 'B2'];
  const by = await table('Frekans Ortak', names);
  await open(by, names);
  assert.equal(by.B1.game.mode, 'coop');
  assert.equal(by.B1.game.cardsLeft, 6);
  let total = 0;
  let last = null;
  for (let turn = 1; turn <= 8; turn++) {
    await until(() => names.every((n) => by[n].game.turnNo === turn && by[n].game.phase === 'clue'), `tur ${turn}`);
    const psychic = by.B1.game.psychic;
    assert.notEqual(psychic, last);
    last = psychic;
    const mate = names.find((n) => n !== psychic);
    const { target } = by[psychic].game;
    await ack(by[psychic], 'frekans:clue', { text: 'zzz' });
    by[mate].emit('frekans:dial', turn === 1 ? target : target > 90 ? target - 15 : target + 15);
    by[mate].emit('frekans:lock');
    total += turn === 1 ? 4 : 2;
    await until(() => ['reveal', 'done'].includes(by.B1.game.phase), `açılış ${turn}`);
    if (turn < 8) by[mate].emit('frekans:next');
  }
  // 7 kart + tam isabetten 1 = 8 tur
  assert.equal(by.B1.game.done, true);
  assert.equal(by.B1.game.winner, 'coop');
  assert.equal(by.B1.game.score[by.B1.game.coopTeam], total);
});
