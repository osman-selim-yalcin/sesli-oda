// ---------- Frekans (Wavelength) ----------
// Yarım daire kadran, iki zıt kavram ve gizli bir hedef dilimi (2-3-4-3-2). Sıradaki takımın medyumu hedefi görür ve
// tek bir ipucu verir; takım arkadaşları ibreyi çevirip kilitler. Rakip takım hedefin ibrenin solunda mı sağında mı
// kaldığını tahmin eder (1 puan). Tam isabet 4 puandır, o turda rakip puan alamaz. 10 puana ulaşan kazanır.
// 2-3 kişide tek takım (ortak mod): 7 kart, tam isabet bir kart daha kazandırır, rakip tahmini yoktur.
// Güvenlik: hedef, açılana kadar yalnız medyuma gönderilir. Hedefi gören kişi o turda ibreye dokunamaz.

const CARDS = require('./frekans-kartlar');

const TEAMS = ['sol', 'sag'];
const TEAM_NAME = { sol: 'Sol Takım', sag: 'Sağ Takım' };
const WIN = 10;
const COOP_CARDS = 7;
const MAX = 180; // kadran 0 (sol uç) - 180 (sağ uç) tam derece
const TARGET = [6, 174]; // tam isabet dilimi hep kadranın içinde kalır
const CLUE_MAX = 60;
const LOG = 12;
const BOT_DELAY = [1500, 2600];

const otherTeam = (t) => (t === 'sol' ? 'sag' : 'sol');

function shuffle(arr, rnd = Math.random) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// İbrenin hedefe uzaklığından puan. Dilimler 9, 8 ve 8 derece (public/frekans.js FREKANS_BANDS aynı sınırları çizer).
function pointsFor(target, dial) {
  const d = Math.abs(target - dial);
  return d <= 4 ? 4 : d <= 12 ? 3 : d <= 20 ? 2 : 0;
}

// Tur puanı: rakip, hedefin yönünü bildiyse 1 alır; aktif takım tam isabet yaptıysa alamaz.
function scoreTurn({ target, dial, side }) {
  const points = pointsFor(target, dial);
  const right = (side === 'sol' && target < dial) || (side === 'sag' && target > dial);
  return { points, rivalPoints: points !== 4 && right ? 1 : 0 };
}

// Tur bitince ne olur: { winner } ya da { turn, bonus, lastChance, overtime }.
// score bu turun puanları eklenmiş halidir. first: oyuna başlayan takım; ikinci takım oynayınca tur sayıları eşitlenir.
function afterTurn({ score, turn, first, points, overtime = false }) {
  const second = otherTeam(first);
  const rival = otherTeam(turn);
  const secondsLast = !overtime && score[first] >= WIN; // başlayan 10'a ulaştı: öbürünün son hamlesi
  // Yakalama kuralı: tam isabete rağmen gerideyse aynı takım bir tur daha oynar
  if (points === 4 && score[turn] < score[rival]) return { turn, bonus: true, lastChance: turn === second && secondsLast, overtime };
  if (turn === first) {
    if (!overtime && score[second] >= WIN && score[second] > score[first]) return { winner: second };
    return { turn: second, bonus: false, lastChance: secondsLast, overtime };
  }
  const over = Math.max(score.sol, score.sag) >= WIN;
  if (over && score.sol !== score.sag) return { winner: score.sol > score.sag ? 'sol' : 'sag' };
  return { turn: first, bonus: false, lastChance: false, overtime: overtime || over };
}

const FILLER = new Set(['bir', 've', 'için', 'gibi', 'çok', 'az', 'değil', 'olur', 'olmaz', 'yapılır', 'the', 'and', 'for', 'not', 'a', 'an', 'it', 'in', 'on', 'of', 'to', 'by', 'as', 'be', 'would', 'my']);
const wordsOf = (text, locale) => text.toLocaleLowerCase(locale).match(/[\p{L}]+/gu) || [];

// İpucu: kısa ifade; sayı, yüzde ve karttaki kelimeler (Türkçe ekleriyle birlikte, iki dilde) yasak.
function validateClue(raw, card) {
  if (typeof raw !== 'string') return { error: 'İpucu bir metin olmalı.' };
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text.length > CLUE_MAX) return { error: `İpucu en çok ${CLUE_MAX} karakter olabilir.` };
  if (/[\p{N}%‰]/u.test(text) || /\b(percent|per cent)\b/i.test(text) || wordsOf(text, 'tr-TR').includes('yüzde')) {
    return { error: 'İpucunda sayı ya da yüzde kullanılamaz.' };
  }
  if (!/\p{L}/u.test(text)) return { error: 'İpucu boş olamaz.' };
  for (const [side, locale] of [[card.slice(0, 2), 'tr-TR'], [card.slice(2, 4), 'en-US']]) {
    const clue = wordsOf(text, locale);
    for (const word of side.flatMap((s) => wordsOf(s, locale))) {
      if (FILLER.has(word)) continue;
      if (clue.some((c) => c === word || (word.length >= 4 && c.startsWith(word)))) {
        return { error: `Karttaki kelime kullanılamaz: "${word}".` };
      }
    }
  }
  return { text };
}

// 4+ kişi iki takıma dengeli dağılır (bot en sona); 2-3 kişi Sol Takım'da ortak oynar.
function pickSeats(players, rnd = Math.random, botName = null) {
  const list = shuffle(players.filter((p) => p !== botName), rnd);
  if (players.includes(botName)) list.push(botName);
  if (list.length < 4) return { sol: list, sag: [] };
  return { sol: list.filter((_, i) => i % 2 === 0), sag: list.filter((_, i) => i % 2 === 1) };
}

// 'teams' | 'coop' | null. Her takımda en az 2 kişi olmalı, biri insan (bot medyum olamaz).
function seatMode(teams, botName = null) {
  const ready = (t) => teams[t].length >= 2 && teams[t].some((p) => p !== botName);
  if (ready('sol') && ready('sag')) return 'teams';
  if (ready('sol') && !teams.sag.length) return 'coop';
  if (ready('sag') && !teams.sol.length) return 'coop';
  return null;
}

const teamOf = (teams, name) => TEAMS.find((t) => teams[t].includes(name)) || null;

function create({ io, rooms, getRoom, postSystem, rand, BOT }) {
  const botTimers = new Map(); // oda kodu -> zamanlayıcı

  function clear(code) {
    clearTimeout(botTimers.get(code));
    botTimers.delete(code);
  }

  const inTurn = (game) => ['clue', 'guess', 'side'].includes(game.phase);
  const guessers = (game) => game.teams[game.turn].filter((n) => n !== game.psychic && !game.knows.has(n));
  const rivals = (game) => game.teams[otherTeam(game.turn)].filter((n) => !game.knows.has(n));
  // Takımda oynayacak kişi kalmadı: biri katılana ya da tur atlanana kadar beklenir
  const waiting = (game) => (game.phase === 'clue' && !game.psychic) || (game.phase === 'guess' && !guessers(game).length);

  function view(game, viewer) {
    if (!game) return null;
    const open = game.phase === 'reveal' || game.phase === 'done';
    const { knows, seenAt, deck, target, ...pub } = game;
    return { ...pub, target: open || (inTurn(game) && viewer === game.psychic) ? target : null, seatMode: seatMode(game.teams, BOT), waiting: waiting(game) };
  }

  function send(room) {
    for (const [id, user] of room.users) io.to(id).emit('frekans', view(room.frekans, user.name));
  }

  function start(room, by, players, { teams } = {}) {
    clear(room.code);
    room.frekans = {
      id: Date.now(), by, players: players.slice(),
      teams: teams || pickSeats(players, Math.random, BOT),
      mode: null, coopTeam: null,
      phase: 'setup', // 'setup' | 'clue' | 'guess' | 'side' | 'reveal' | 'done'
      first: null, turn: null, turnNo: 0, bonus: false, lastChance: false, overtime: false,
      psychic: null, card: null, target: null, clue: null, dial: MAX / 2, dialBy: null, side: null,
      score: { sol: 0, sag: 0 }, cardsLeft: null, result: null, log: [], next: null,
      done: false, winner: null, reason: null,
      knows: new Set(), // bu turun hedefini görenler
      seenAt: new Map(), // isim -> en son medyum olduğu tur (sıra en uzun süredir olmayanda)
      deck: room.frekans?.deck || [], // yeniden oynayınca aynı kartlar hemen gelmesin
    };
    postSystem(room, `${by} Frekans masasını kurdu: ${players.join(', ')}`);
    send(room);
  }

  function choosePsychic(game) {
    const team = game.teams[game.turn];
    if (team.length < 2) return null;
    return team.filter((n) => n !== BOT).sort((a, b) => (game.seenAt.get(a) || 0) - (game.seenAt.get(b) || 0))[0] || null;
  }

  // Yeni hedef, yeni kart, yeni medyum. redraw: medyum ayrıldı, aynı tur baştan kurulur (ortak modda kart harcanmaz).
  function deal(room, { redraw = false } = {}) {
    const game = room.frekans;
    if (!game.deck.length) game.deck = shuffle(CARDS);
    if (!redraw) {
      game.turnNo++;
      if (game.mode === 'coop') game.cardsLeft--;
    }
    Object.assign(game, {
      phase: 'clue', card: game.deck.pop(), target: TARGET[0] + Math.floor(Math.random() * (TARGET[1] - TARGET[0] + 1)),
      clue: null, dial: MAX / 2, dialBy: null, side: null, result: null, next: null, knows: new Set(), psychic: choosePsychic(game),
    });
    if (game.psychic) {
      game.knows.add(game.psychic);
      game.seenAt.set(game.psychic, game.turnNo);
    }
  }

  function begin(room, name) {
    const game = room.frekans;
    if (game?.phase !== 'setup' || !teamOf(game.teams, name)) return;
    const mode = seatMode(game.teams, BOT);
    if (!mode) return;
    game.mode = mode;
    game.coopTeam = mode === 'coop' ? TEAMS.find((t) => game.teams[t].length) : null;
    game.first = game.coopTeam || (Math.random() < 0.5 ? 'sol' : 'sag');
    game.turn = game.first;
    if (mode === 'coop') game.cardsLeft = COOP_CARDS;
    deal(room);
    postSystem(room, mode === 'coop' ? 'Frekans başladı: ortak mod, 7 kart.' : `Frekans başladı: ilk sıra ${TEAM_NAME[game.first]}.`);
    send(room);
  }

  function seat(room, name, { team } = {}, ack) {
    const game = room.frekans;
    if (!game || game.done || !TEAMS.includes(team)) return;
    const current = teamOf(game.teams, name);
    if (current === team) return;
    if (game.phase !== 'setup') {
      if (game.mode === 'coop' && team !== game.coopTeam) return;
      if (inTurn(game) && game.knows.has(name)) return ack?.({ error: 'Bu turun hedefini gördün; tur bitince katılabilirsin.' });
      if (current && game.phase !== 'reveal' && !waiting(game)) return ack?.({ error: 'Takım değiştirmek için turun bitmesini bekle.' });
    }
    for (const t of TEAMS) game.teams[t] = game.teams[t].filter((n) => n !== name);
    game.teams[team].push(name);
    if (!game.players.includes(name)) game.players.push(name);
    settle(room);
  }

  function shuffleSeats(room, name) {
    const game = room.frekans;
    if (game?.phase !== 'setup' || !game.players.includes(name)) return;
    game.teams = pickSeats(game.players, Math.random, BOT);
    send(room);
  }

  function giveClue(room, name, { text } = {}, ack) {
    const game = room.frekans;
    if (game?.phase !== 'clue' || game.psychic !== name) return ack?.({ error: 'İpucunu yalnız sıradaki medyum verebilir.' });
    const res = validateClue(text, game.card);
    if (res.error) return ack?.(res);
    game.clue = res.text;
    game.phase = 'guess';
    ack?.({ ok: true });
    send(room);
    botLater(room);
  }

  function turnDial(room, name, value) {
    const game = room.frekans;
    if (game?.phase !== 'guess' || !guessers(game).includes(name) || !Number.isFinite(value)) return;
    game.dial = Math.min(MAX, Math.max(0, Math.round(value)));
    game.dialBy = name;
    io.to(room.code).emit('frekans:dial', { id: game.id, turnNo: game.turnNo, dial: game.dial, by: name });
  }

  function pickSide(room, name, value) {
    const game = room.frekans;
    if (game?.phase !== 'side' || !TEAMS.includes(value) || !rivals(game).includes(name)) return;
    game.side = { guess: value, by: name };
    send(room);
  }

  // İki kilit de aynı düğme: aktif takım ibreyi, sonra rakip sol/sağ seçimini sabitler.
  function lock(room, name) {
    const game = room.frekans;
    if (game?.phase === 'guess' && guessers(game).includes(name)) {
      if (game.mode === 'coop' || !rivals(game).length) return reveal(room);
      game.phase = 'side';
      send(room);
      botLater(room);
    } else if (game?.phase === 'side' && game.side && rivals(game).includes(name)) reveal(room);
  }

  function reveal(room) {
    const game = room.frekans;
    clear(room.code);
    const { points, rivalPoints } = scoreTurn({ target: game.target, dial: game.dial, side: game.side?.guess });
    game.score[game.turn] += points;
    if (game.mode === 'teams') game.score[otherTeam(game.turn)] += rivalPoints;
    if (game.mode === 'coop' && points === 4) game.cardsLeft++;
    game.result = { points, rivalPoints };
    game.phase = 'reveal';
    game.log = [...game.log, { turnNo: game.turnNo, team: game.turn, psychic: game.psychic, clue: game.clue, card: game.card, points, rivalPoints }].slice(-LOG);
    if (game.mode === 'coop') {
      if (game.cardsLeft <= 0) return finish(room, 'coop');
      game.next = { turn: game.turn, bonus: false, lastChance: false, overtime: false };
    } else {
      const next = afterTurn({ score: game.score, turn: game.turn, first: game.first, points, overtime: game.overtime });
      if (next.winner) return finish(room, next.winner);
      game.next = next;
    }
    send(room);
  }

  function nextTurn(room, name) {
    const game = room.frekans;
    if (game?.phase !== 'reveal' || !teamOf(game.teams, name)) return;
    Object.assign(game, game.next);
    deal(room);
    send(room);
  }

  // Oynayacak kişisi kalmayan takımın turu puansız geçilir.
  function skip(room, name) {
    const game = room.frekans;
    if (!game || game.mode !== 'teams' || !waiting(game) || !teamOf(game.teams, name)) return;
    const next = afterTurn({ score: game.score, turn: game.turn, first: game.first, points: 0, overtime: game.overtime });
    if (next.winner) return finish(room, next.winner);
    Object.assign(game, next);
    deal(room);
    send(room);
  }

  // Koltuklar değişince yarım kalan aşamayı toparlar ve durumu gönderir.
  function settle(room) {
    const game = room.frekans;
    if (game.phase === 'clue' && !game.teams[game.turn].includes(game.psychic) && (game.psychic || choosePsychic(game))) deal(room, { redraw: true });
    else if (game.phase === 'clue' && game.psychic && game.teams[game.turn].length < 2) game.psychic = null;
    if (game.phase === 'side' && !rivals(game).length) return reveal(room);
    send(room);
    botLater(room);
  }

  // İnsan karar verici yoksa bot rastgele oynar (medyum olmaz).
  function botLater(room) {
    const game = room.frekans;
    clear(room.code);
    const only = (list) => list.length > 0 && list.every((n) => n === BOT);
    const { phase, turnNo } = game;
    if (!((phase === 'guess' && only(guessers(game))) || (phase === 'side' && only(rivals(game))))) return;
    botTimers.set(room.code, setTimeout(() => {
      if (rooms.get(room.code) !== room || room.frekans !== game || game.phase !== phase || game.turnNo !== turnNo) return;
      if (phase === 'guess') turnDial(room, BOT, Math.floor(Math.random() * (MAX + 1)));
      else pickSide(room, BOT, Math.random() < 0.5 ? 'sol' : 'sag');
      lock(room, BOT);
    }, rand(...BOT_DELAY)));
  }

  function finish(room, winner, reason = null) {
    const game = room.frekans;
    clear(room.code);
    // Tur ortasında bitirildiyse yarım kalan hedef gösterilmez, kapak kapalı kalır
    if (inTurn(game)) game.target = null;
    Object.assign(game, { done: true, phase: 'done', winner, reason, next: null });
    send(room);
    if (winner === 'coop') postSystem(room, `Frekans bitti: birlikte ${game.score[game.coopTeam]} puan topladınız.`);
    else if (winner) postSystem(room, `Frekans bitti: 🏆 ${TEAM_NAME[winner]} kazandı (${game.score.sol}-${game.score.sag}).`);
    else postSystem(room, `Frekans bitti: ${reason}`);
  }

  function end(room, name) {
    const game = room.frekans;
    if (!game || game.done || !game.players.includes(name)) return;
    if (game.phase !== 'setup') return finish(room, null, `${name} oyunu bitirdi.`);
    room.frekans = null;
    send(room);
  }

  function close(room) {
    if (!room.frekans?.done) return;
    room.frekans = null;
    send(room);
  }

  function again(room, name) {
    const game = room.frekans;
    if (!game?.done || !game.players.includes(name)) return;
    const here = new Set([...room.users.values()].map((u) => u.name));
    const list = game.players.filter((p) => p === BOT || here.has(p));
    if (list.length < 2) return;
    // Takımlar korunur; ayrılan yüzünden oynanamaz hale geldiyse yeniden dağıtılır
    const teams = Object.fromEntries(TEAMS.map((t) => [t, game.teams[t].filter((n) => list.includes(n))]));
    const kept = seatMode(teams, BOT) && list.every((n) => teamOf(teams, n));
    start(room, name, list, kept ? { teams } : {});
  }

  function left(room, name) {
    const game = room.frekans;
    if (!game || game.done || !game.players.includes(name)) return;
    for (const t of TEAMS) game.teams[t] = game.teams[t].filter((n) => n !== name);
    if (game.phase === 'setup') {
      game.players = game.players.filter((p) => p !== name);
      if (!game.players.some((p) => p !== BOT)) room.frekans = null;
      return send(room);
    }
    if (!TEAMS.some((t) => game.teams[t].some((n) => n !== BOT))) return finish(room, null, 'Masada oyuncu kalmadı.');
    settle(room);
  }

  function bind(socket, code) {
    const act = (fn) => (value, ack) => {
      const c = code();
      if (!c) return;
      const room = getRoom(c);
      const user = room.users.get(socket.id);
      if (user) fn(room, user.name, value ?? undefined, typeof ack === 'function' ? ack : undefined);
    };
    socket.on('frekans:seat', act(seat));
    socket.on('frekans:shuffle', act(shuffleSeats));
    socket.on('frekans:begin', act(begin));
    socket.on('frekans:clue', act(giveClue));
    socket.on('frekans:dial', act(turnDial));
    socket.on('frekans:side', act(pickSide));
    socket.on('frekans:lock', act(lock));
    socket.on('frekans:next', act(nextTurn));
    socket.on('frekans:skip', act(skip));
    socket.on('frekans:end', act(end));
    socket.on('frekans:close', act(close));
    socket.on('frekans:again', act(again));
  }

  const running = (room) => Boolean(room.frekans && !room.frekans.done);

  return { start, view, left, clear, bind, running };
}

module.exports = { create, pointsFor, scoreTurn, afterTurn, validateClue, pickSeats, seatMode, WIN, COOP_CARDS };
