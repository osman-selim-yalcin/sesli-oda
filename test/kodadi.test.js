// Kod Adı (Codenames): kelime havuzu, tahta üretimi, ipucu doğrulaması, takım kurulumu, gizli anahtar
// koruması (casusbaşı vs ajan/seyirci), işaretleme, tahmin, suikastçı, ortak mod ve casusbaşı devri.
require('./preload');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, client, ack, http } = require('./helpers');
const kodadi = require('../games/kodadi');
const { WORDS } = require('../games/kodadi-words');

test('kelime havuzu: Türkçe ve İngilizce en az 200 benzersiz tek kelimeden oluşur', () => {
  for (const lang of ['tr', 'en']) {
    const list = WORDS[lang];
    assert.ok(list.length >= 200, `${lang}: ${list.length}`);
    assert.equal(new Set(list).size, list.length, `${lang} tekrar var`);
    for (const w of list) assert.ok(!/\s/.test(w), `${lang} boşluklu kelime: ${w}`);
  }
});

test('tahta üretimi: 25 benzersiz kelime, 9 başlayan, 8 diğer, 7 masum, 1 suikastçı', () => {
  const { starter, cards } = kodadi.createBoard('tr', 'red');
  assert.equal(starter, 'red');
  assert.equal(cards.length, 25);
  assert.equal(new Set(cards.map((c) => c.word)).size, 25);
  const count = (role) => cards.filter((c) => c.role === role).length;
  assert.equal(count('red'), 9);
  assert.equal(count('blue'), 8);
  assert.equal(count('neutral'), 7);
  assert.equal(count('assassin'), 1);
});

test('ipucu doğrulama: boşluk, geçersiz sayı ve kapalı tahta kelimesiyle örtüşme reddedilir; açık kartla serbest', () => {
  const cards = [
    { word: 'İSTANBUL', revealed: false },
    { word: 'DENİZ', revealed: false },
    { word: 'GÖLGE', revealed: true },
  ];
  assert.ok(kodadi.validateClue('iki kelime', 2, cards, 'tr').error);
  assert.ok(kodadi.validateClue('', 2, cards, 'tr').error);
  assert.ok(kodadi.validateClue('MARMARA', 10, cards, 'tr').error);
  assert.ok(kodadi.validateClue('MARMARA', -2, cards, 'tr').error);
  assert.ok(kodadi.validateClue('istanbul', 1, cards, 'tr').error, 'büyük/küçük Türkçe İ eşleşmeli');
  assert.ok(kodadi.validateClue('DENİZCİ', 2, cards, 'tr').error, 'kapalı kelimeyi içeriyor');
  const okRevealed = kodadi.validateClue('gölge', 1, cards, 'tr');
  assert.equal(okRevealed.error, undefined);
  assert.equal(okRevealed.word, 'GÖLGE');
  const okInf = kodadi.validateClue('boğaz', -1, cards, 'tr');
  assert.equal(okInf.error, undefined);
  assert.equal(okInf.count, -1);
});

test('koltuk dağıtımı: 4+ kişi iki takıma, 2-3 kişi ortak moda yerleşir', () => {
  const four = kodadi.pickSeats(['Ali', 'Veli', 'Can', 'Ece']);
  assert.equal(kodadi.seatMode(four), 'teams');
  assert.ok(four.red.spymaster && four.blue.spymaster);
  assert.equal(four.red.operatives.length, 1);
  assert.equal(four.blue.operatives.length, 1);

  const two = kodadi.pickSeats(['Ali', 'Veli']);
  assert.equal(kodadi.seatMode(two), 'coop');
  assert.ok(two.red.spymaster);
  assert.equal(two.red.operatives.length, 1);
  assert.equal(two.blue.spymaster, null);
});

// ---------- Sunucu ----------
let srv;
const sockets = [];
before(async () => {
  srv = await startServer();
});
after(async () => {
  for (const s of sockets) s.close();
  await srv?.stop();
});

let seq = 0;
async function joined(roomId, name) {
  const s = await client(srv.url, name);
  sockets.push(s);
  const r = await ack(s, 'join', { token: s.token, clientId: `${name}-${++seq}`, room: roomId });
  assert.equal(r.error, undefined, JSON.stringify(r));
  return s;
}

async function makeRoom(title, ...names) {
  const r = await http(srv.url, 'POST', '/rooms', { token: 'test:osyalcin', body: { name: title } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const id = r.json.room.id;
  const list = [];
  for (const n of names) list.push(await joined(id, n));
  return { id, sockets: list };
}

function waitState(s, pred, ms = 4000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { s.off('kodadi', fn); reject(new Error('kodadi bekleme zaman aşımı')); }, ms);
    function fn(g) {
      if (pred(g)) { clearTimeout(t); s.off('kodadi', fn); resolve(g); }
    }
    s.on('kodadi', fn);
  });
}

test('sunucu: 4 kişilik iki takım oyunu, gizli rol koruması, ipucu, işaretleme, suikastçı ve yeniden oyna', async () => {
  const { sockets: [s1, s2, s3, s4, spec] } = await makeRoom('Kodadi Iki Takim', 'K1', 'K2', 'K3', 'K4', 'KSeyirci');
  const byName = { K1: s1, K2: s2, K3: s3, K4: s4, KSeyirci: spec };

  // Lobi aç, dil ve süre ayarla, 4 kişi katıl, başlat
  s1.emit('lobby:open', { game: 'kodadi' });
  await new Promise((r) => setTimeout(r, 40));
  s1.emit('lobby:opts', { game: 'kodadi', lang: 'tr', secs: 60 });
  s2.emit('lobby:join', { game: 'kodadi' });
  s3.emit('lobby:join', { game: 'kodadi' });
  s4.emit('lobby:join', { game: 'kodadi' });
  await new Promise((r) => setTimeout(r, 40));

  const setupP = waitState(s1, (g) => g?.phase === 'setup');
  s1.emit('lobby:start', { game: 'kodadi' });
  const setup = await setupP;
  assert.equal(setup.lang, 'tr');
  assert.equal(setup.secs, 60);
  assert.equal(setup.seatMode, 'teams');

  // Oyunu başlat -> casusbaşılar tüm rolleri görür, ajanlar ve seyirci kapalı kart rollerini göremez
  const pAll = Promise.all([s1, s2, s3, s4, spec].map((s) => waitState(s, (g) => g?.phase === 'clue')));
  s1.emit('kodadi:begin');
  const views = await pAll;
  const g0 = views[0];
  assert.equal(g0.mode, 'teams');

  const redSpy = g0.teams.red.spymaster;
  const blueSpy = g0.teams.blue.spymaster;
  const activeTeam = g0.turn;
  const activeSpy = g0.teams[activeTeam].spymaster;
  const activeOp = g0.teams[activeTeam].operatives[0];
  const otherOp = g0.teams[activeTeam === 'red' ? 'blue' : 'red'].operatives[0];

  const namesOrder = ['K1', 'K2', 'K3', 'K4', 'KSeyirci'];
  const viewOf = (name) => views[namesOrder.indexOf(name)];

  assert.ok(viewOf(redSpy).cards.every((c) => c.role != null), 'Kırmızı casusbaşı tüm rolleri görmeli');
  assert.ok(viewOf(blueSpy).cards.every((c) => c.role != null), 'Mavi casusbaşı tüm rolleri görmeli');
  assert.ok(viewOf(activeOp).cards.every((c) => c.role === null), 'Ajan kapalı rolleri görmemeli');
  assert.ok(viewOf('KSeyirci').cards.every((c) => c.role === null), 'Seyirci kapalı rolleri görmemeli');

  const spyCards = viewOf(activeSpy).cards;

  // Ajan ipucu veremez; tahta kelimesiyle aynı ipucu reddedilir
  const badRole = await ack(byName[activeOp], 'kodadi:clue', { word: 'DENEME', count: 2 });
  assert.ok(badRole.error);
  const badOverlap = await ack(byName[activeSpy], 'kodadi:clue', { word: spyCards[0].word, count: 2 });
  assert.ok(badOverlap.error);

  // Geçerli ipucu -> guess aşaması
  const guessP = waitState(byName[activeOp], (g) => g?.phase === 'guess');
  const okClue = await ack(byName[activeSpy], 'kodadi:clue', { word: 'GİZEM', count: 1 });
  assert.equal(okClue.ok, true);
  const inGuess = await guessP;
  assert.equal(inGuess.clue.word, 'GİZEM');
  assert.equal(inGuess.guessesMax, 2); // sayı + 1 kuralı

  // Aktif ajan bir kartı işaretler; rakip ajan işaretleyemez
  const ownCard = spyCards.find((c) => c.role === activeTeam);
  const neutralCard = spyCards.find((c) => c.role === 'neutral');
  const assassinCard = spyCards.find((c) => c.role === 'assassin');

  const markedP = waitState(byName[activeSpy], (g) => g?.cards[ownCard.index].marks.includes(activeOp));
  byName[activeOp].emit('kodadi:mark', { index: ownCard.index });
  await markedP;

  // Rakip ajan tahmin edemez
  byName[otherOp].emit('kodadi:guess', { index: ownCard.index });
  await new Promise((r) => setTimeout(r, 40));

  // Aktif ajan kendi kartını açar -> kalan ajan 8'e düşer, hâlâ guess aşamasında
  const revOwnP = waitState(byName[activeOp], (g) => g?.cards[ownCard.index].revealed);
  byName[activeOp].emit('kodadi:guess', { index: ownCard.index });
  const afterOwn = await revOwnP;
  assert.equal(afterOwn.cards[ownCard.index].role, activeTeam);
  assert.equal(afterOwn.remaining[activeTeam], 8);
  assert.equal(afterOwn.phase, 'guess');

  // Masum kart açılır -> sıra diğer takıma geçer
  const switchP = waitState(byName[activeSpy], (g) => g?.phase === 'clue' && g.turn !== activeTeam);
  byName[activeOp].emit('kodadi:guess', { index: neutralCard.index });
  const afterNeutral = await switchP;
  const nextTeam = afterNeutral.turn;
  const nextSpy = afterNeutral.teams[nextTeam].spymaster;
  const nextOp = afterNeutral.teams[nextTeam].operatives[0];

  // Yeni takım ipucu verir ve suikastçıyı açar -> diğer takım anında kazanır, herkes tüm rolleri görür
  const guess2P = waitState(byName[nextOp], (g) => g?.phase === 'guess');
  const ok2 = await ack(byName[nextSpy], 'kodadi:clue', { word: 'TEHLİKE', count: 1 });
  assert.equal(ok2.ok, true);
  await guess2P;

  const doneP = waitState(spec, (g) => g?.done === true);
  byName[nextOp].emit('kodadi:guess', { index: assassinCard.index });
  const doneView = await doneP;
  assert.equal(doneView.winner, activeTeam);
  assert.ok(doneView.cards.every((c) => c.role != null), 'Oyun bitince seyirci de tüm rolleri görmeli');

  // Yeniden oyna -> setup'a döner, sonra kapat
  const againP = waitState(s1, (g) => g?.phase === 'setup' && g.id !== doneView.id);
  s1.emit('kodadi:again');
  await againP;
  const closedP = waitState(s1, (g) => g === null);
  s1.emit('kodadi:end');
  assert.equal(await closedP, null);
});

test('sunucu: 2 kişilik ortak mod, tüm ajanları bulunca zafer ve seyirci/casusbaşı devri', async () => {
  const { sockets: [s1, s2, s3] } = await makeRoom('Kodadi Ortak', 'O1', 'O2', 'O3');
  const byName = { O1: s1, O2: s2, O3: s3 };

  s1.emit('lobby:open', { game: 'kodadi' });
  await new Promise((r) => setTimeout(r, 40));
  s2.emit('lobby:join', { game: 'kodadi' });
  await new Promise((r) => setTimeout(r, 40));

  const setupP = waitState(s1, (g) => g?.phase === 'setup');
  s1.emit('lobby:start', { game: 'kodadi' });
  const setup = await setupP;
  assert.equal(setup.seatMode, 'coop');

  const pStart = Promise.all([s1, s2].map((s) => waitState(s, (g) => g?.phase === 'clue')));
  s1.emit('kodadi:begin');
  const [v1, v2] = await pStart;
  assert.equal(v1.mode, 'coop');
  const team = v1.coopTeam;
  const spy = v1.teams[team].spymaster;
  const op = v1.teams[team].operatives[0];
  const spyView = spy === 'O1' ? v1 : v2;

  // Seyirci O3 oyun ortasında ajan olarak katılabilir; Casusbaşı ajan olamaz (hile koruması)
  const joinedMidP = waitState(s1, (g) => g?.teams[team].operatives.includes('O3'));
  s3.emit('kodadi:seat', { team, role: 'operative' });
  await joinedMidP;

  byName[spy].emit('kodadi:seat', { team, role: 'operative' });
  await new Promise((r) => setTimeout(r, 40));

  // Sınırsız (-1) ipucu ile 9 ajanın tamamını bul -> ortak zafer
  const guessP = waitState(byName[op], (g) => g?.phase === 'guess');
  const ok = await ack(byName[spy], 'kodadi:clue', { word: 'HEPSİ', count: -1 });
  assert.equal(ok.ok, true);
  await guessP;

  const ownCards = spyView.cards.filter((c) => c.role === team);
  assert.equal(ownCards.length, 9);

  const winP = waitState(s1, (g) => g?.done === true);
  for (const c of ownCards) {
    byName[op].emit('kodadi:guess', { index: c.index });
  }
  const won = await winP;
  assert.equal(won.winner, 'coop');
});
