// ---------- Kod Adı (Codenames) ----------
// 5×5 tahta, 25 kelime kartı. İki takım (Kırmızı / Mavi) ya da 2-3 kişide Tek Takım (Ortak) modu.
// Başlayan takımın 9, diğerinin 8 ajanı, 7 masum kart ve 1 siyah suikastçı kartı vardır.
// Her takımın bir Casusbaşısı gizli renk anahtarını görür ve tek kelimelik ipucu + sayı verir;
// Ajanlar kartları işaretleyip tartışır ve açar. Doğru ajan açılırsa sayı + 1 tahmin hakkına kadar devam edilebilir;
// masum ya da rakip kartı açılınca sıra geçer, suikastçı açılınca anında kaybedilir.
// Güvenlik: kapalı kartların rolleri sunucu tarafından yalnız Casusbaşılara (ve oyun bitince herkese) gönderilir.

const { WORDS } = require('./kodadi-words');

const BOARD_SIZE = 25;
const LANGS = ['tr', 'en'];
const TIMERS = [0, 60, 90, 120]; // saniye; 0 = süresiz
const BOT_DELAY = [1200, 2200];

const otherTeam = (t) => (t === 'red' ? 'blue' : 'red');

function shuffle(arr, rnd = Math.random) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Karşılaştırma için normalize (Türkçe İ/I/ı/i uyumlu, boşluksuz).
function normalizeWord(word, lang = 'tr') {
  return String(word || '')
    .trim()
    .toLocaleLowerCase(lang === 'en' ? 'en-US' : 'tr-TR')
    .replace(/['’`-]/g, '');
}

function upperWord(word, lang = 'tr') {
  return String(word || '').trim().toLocaleUpperCase(lang === 'en' ? 'en-US' : 'tr-TR');
}

// 25 kartlık tahta üretir: starting takım 9, öbürü 8, 7 masum, 1 suikastçı.
function createBoard(lang = 'tr', starter = null, rnd = Math.random) {
  const pool = WORDS[lang] || WORDS.tr;
  const first = starter === 'red' || starter === 'blue' ? starter : (rnd() < 0.5 ? 'red' : 'blue');
  const second = otherTeam(first);
  const words = shuffle(pool, rnd).slice(0, BOARD_SIZE);
  const roles = shuffle([
    ...Array(9).fill(first),
    ...Array(8).fill(second),
    ...Array(7).fill('neutral'),
    'assassin',
  ], rnd);
  return {
    starter: first,
    cards: words.map((word, index) => ({ index, word, role: roles[index], revealed: false, by: null, marks: [] })),
  };
}

// İpucu doğrulama: tek kelime (boşluksuz), en çok 28 harf, kapalı bir tahta kelimesiyle aynı veya iç içe olamaz.
// Sayı: 0..9 veya -1 (sınırsız / ∞).
function validateClue(rawWord, rawCount, cards, lang = 'tr') {
  if (typeof rawWord !== 'string') return { error: 'İpucu bir kelime olmalı.' };
  const trimmed = rawWord.trim();
  if (!trimmed) return { error: 'İpucu boş olamaz.' };
  if (/\s/.test(trimmed)) return { error: 'İpucu tek kelime olmalı (boşluk içeremez).' };
  if (trimmed.length > 28) return { error: 'İpucu en çok 28 karakter olabilir.' };
  if (!/^[\p{L}\p{N}-]+$/u.test(trimmed)) return { error: 'İpucu yalnız harf, rakam veya tire içerebilir.' };

  const count = Number(rawCount);
  if (!Number.isInteger(count) || count < -1 || count > 9) return { error: 'Sayı 0-9 arası ya da sınırsız (∞) olmalı.' };

  const norm = normalizeWord(trimmed, lang);
  if (!norm) return { error: 'Geçerli bir ipucu yaz.' };
  for (const card of cards) {
    if (card.revealed) continue;
    const cn = normalizeWord(card.word, lang);
    if (!cn) continue;
    if (norm === cn || (norm.length >= 3 && cn.includes(norm)) || (cn.length >= 3 && norm.includes(cn))) {
      return { error: `İpucu tahtadaki açık olmayan "${card.word}" kelimesiyle örtüşemez.` };
    }
  }
  return { word: upperWord(trimmed, lang), count };
}

// Oyuncuları başlangıç koltuklarına dengeli yerleştirir:
// 4+ kişi -> iki takım (her birinde 1 casusbaşı + ajanlar); 2-3 kişi -> Kırmızı takımda ortak mod.
function pickSeats(players, rnd = Math.random, botName = null) {
  const list = shuffle(players, rnd);
  // Bot varsa casusbaşı yerine ajan olması daha doğal.
  const humans = list.filter((p) => p !== botName);
  const bots = list.filter((p) => p === botName);
  const ordered = [...humans, ...bots];
  const teams = {
    red: { spymaster: null, operatives: [] },
    blue: { spymaster: null, operatives: [] },
  };
  if (ordered.length >= 4) {
    teams.red.spymaster = ordered[0];
    teams.blue.spymaster = ordered[1];
    const rest = ordered.slice(2);
    rest.forEach((p, i) => {
      (i % 2 === 0 ? teams.red : teams.blue).operatives.push(p);
    });
  } else if (ordered.length >= 2) {
    teams.red.spymaster = ordered[0];
    teams.red.operatives = ordered.slice(1);
  } else if (ordered.length === 1) {
    teams.red.spymaster = ordered[0];
  }
  return teams;
}

// Koltukların başlamaya hazır olup olmadığını ve modunu döner: 'teams' | 'coop' | null
function seatMode(teams) {
  const redReady = Boolean(teams.red.spymaster && teams.red.operatives.length > 0);
  const blueReady = Boolean(teams.blue.spymaster && teams.blue.operatives.length > 0);
  const blueEmpty = !teams.blue.spymaster && teams.blue.operatives.length === 0;
  const redEmpty = !teams.red.spymaster && teams.red.operatives.length === 0;
  if (redReady && blueReady) return 'teams';
  if (redReady && blueEmpty) return 'coop';
  if (blueReady && redEmpty) return 'coop';
  return null;
}

function teamOf(teams, name) {
  for (const t of ['red', 'blue']) {
    if (teams[t].spymaster === name) return { team: t, role: 'spymaster' };
    if (teams[t].operatives.includes(name)) return { team: t, role: 'operative' };
  }
  return null;
}

function removeSeat(teams, name) {
  for (const t of ['red', 'blue']) {
    if (teams[t].spymaster === name) teams[t].spymaster = null;
    teams[t].operatives = teams[t].operatives.filter((p) => p !== name);
  }
}

function remainingCounts(cards) {
  let red = 0;
  let blue = 0;
  for (const c of cards) {
    if (c.revealed) continue;
    if (c.role === 'red') red++;
    else if (c.role === 'blue') blue++;
  }
  return { red, blue };
}

function create({ io, rooms, getRoom, postSystem, rand, BOT }) {
  const timers = new Map(); // oda kodu -> { turn, bot }

  function clearTimers(code) {
    const t = timers.get(code);
    if (!t) return;
    clearTimeout(t.turn);
    clearTimeout(t.bot);
    timers.delete(code);
  }

  function view(game, viewerName) {
    if (!game) return null;
    const mySeat = teamOf(game.teams, viewerName);
    const isSpymaster = mySeat?.role === 'spymaster';
    const revealAll = game.done || (game.phase !== 'setup' && isSpymaster);
    const left = remainingCounts(game.cards);
    const seated = [
      game.teams.red.spymaster, ...game.teams.red.operatives,
      game.teams.blue.spymaster, ...game.teams.blue.operatives,
    ].filter(Boolean);
    return {
      id: game.id,
      by: game.by,
      lang: game.lang,
      secs: game.secs,
      mode: game.mode,
      phase: game.phase, // 'setup' | 'clue' | 'guess' | 'done'
      starter: game.starter,
      turn: game.turn,
      coopTeam: game.coopTeam,
      turnNo: game.turnNo,
      teams: {
        red: { spymaster: game.teams.red.spymaster, operatives: game.teams.red.operatives.slice() },
        blue: { spymaster: game.teams.blue.spymaster, operatives: game.teams.blue.operatives.slice() },
      },
      players: game.players.slice(),
      seated,
      seatMode: seatMode(game.teams),
      remaining: left,
      clue: game.clue ? { ...game.clue } : null,
      guessesMade: game.guessesMade,
      guessesMax: game.guessesMax === Infinity ? null : game.guessesMax,
      deadline: game.deadline || null,
      log: game.log.slice(-24),
      cards: game.cards.map((c) => ({
        index: c.index,
        word: c.word,
        revealed: c.revealed,
        by: c.by,
        marks: c.marks.slice(),
        role: (c.revealed || revealAll) ? c.role : null,
      })),
      done: game.done,
      winner: game.winner, // 'red' | 'blue' | 'coop' | null
      reason: game.reason,
      now: Date.now(),
    };
  }

  function send(room) {
    const game = room.kodadi;
    for (const [id, user] of room.users) {
      io.to(id).emit('kodadi', view(game, user.name));
    }
  }

  function scheduleTurnTimer(room) {
    const game = room.kodadi;
    const prev = timers.get(room.code) || {};
    clearTimeout(prev.turn);
    prev.turn = null;
    if (!game || game.done || game.phase === 'setup' || !game.secs) {
      if (game) game.deadline = null;
      timers.set(room.code, prev);
      return;
    }
    const ms = game.secs * 1000;
    game.deadline = Date.now() + ms;
    prev.turn = setTimeout(() => {
      if (rooms.get(room.code) !== room || room.kodadi !== game || game.done || game.phase === 'setup') return;
      const teamLabel = game.turn === 'red' ? 'Kırmızı' : 'Mavi';
      game.log.push({ type: 'timeout', team: game.turn, text: `${teamLabel} takımın süresi doldu.` });
      advanceTurn(room);
    }, ms);
    timers.set(room.code, prev);
  }

  function botLater(room) {
    const game = room.kodadi;
    const prev = timers.get(room.code) || {};
    clearTimeout(prev.bot);
    prev.bot = null;
    timers.set(room.code, prev);
    if (!game || game.done || game.phase === 'setup') return;
    const team = game.teams[game.turn];
    if (!team) return;

    if (game.phase === 'clue' && team.spymaster === BOT) {
      prev.bot = setTimeout(() => {
        if (rooms.get(room.code) !== room || room.kodadi !== game || game.done || game.phase !== 'clue') return;
        const candidates = game.lang === 'en' ? ['SIGNAL', 'LINK', 'CLUE', 'VECTOR', 'ECHO'] : ['İPUCU', 'BAĞLANTI', 'SİNYAL', 'İZ', 'GİZ'];
        let chosen = candidates[0];
        for (const w of candidates) {
          if (!validateClue(w, 1, game.cards, game.lang).error) { chosen = w; break; }
        }
        giveClue(room, BOT, { word: chosen, count: 1 });
      }, rand(...BOT_DELAY));
      timers.set(room.code, prev);
      return;
    }

    // Ajan olarak yalnız bot varsa (insan ajan yoksa) bot tahmin yapar.
    if (game.phase === 'guess' && team.operatives.includes(BOT) && team.operatives.every((p) => p === BOT)) {
      prev.bot = setTimeout(() => {
        if (rooms.get(room.code) !== room || room.kodadi !== game || game.done || game.phase !== 'guess') return;
        const hidden = game.cards.filter((c) => !c.revealed);
        if (!hidden.length) return passTurn(room, BOT);
        const pickCard = hidden[Math.floor(Math.random() * hidden.length)];
        guessCard(room, BOT, { index: pickCard.index });
        if (room.kodadi === game && !game.done && game.phase === 'guess' && game.turn === (game.mode === 'coop' ? game.coopTeam : game.turn)) {
          // 1 tahmin sonrası turu bitir
          if (game.guessesMade >= 1) passTurn(room, BOT);
        }
      }, rand(...BOT_DELAY));
      timers.set(room.code, prev);
    }
  }

  function start(room, by, players, opts = {}) {
    clearTimers(room.code);
    const lang = LANGS.includes(opts.lang) ? opts.lang : 'tr';
    const secs = TIMERS.includes(Number(opts.secs)) ? Number(opts.secs) : 0;
    const teams = pickSeats(players, Math.random, BOT);
    const initialMode = seatMode(teams) || 'teams';
    const coopTeam = initialMode === 'coop' ? (teams.red.spymaster ? 'red' : 'blue') : null;
    const { starter, cards } = createBoard(lang, coopTeam);

    room.kodadi = {
      id: Date.now(),
      by,
      lang,
      secs,
      mode: initialMode,
      phase: 'setup',
      starter,
      turn: starter,
      coopTeam,
      turnNo: 1,
      players: players.slice(),
      teams,
      cards,
      clue: null,
      guessesMade: 0,
      guessesMax: 0,
      deadline: null,
      log: [],
      done: false,
      winner: null,
      reason: null,
      startedAt: Date.now(),
      endedAt: null,
    };
    postSystem(room, `${by} Kod Adı masasını kurdu (${players.join(', ')}). Takım ve casusbaşı seçimi bekleniyor.`);
    send(room);
  }

  function seat(room, name, { team, role } = {}) {
    const game = room.kodadi;
    if (!game || game.done) return;
    if (team !== 'red' && team !== 'blue') return;
    if (role !== 'spymaster' && role !== 'operative') return;

    const current = teamOf(game.teams, name);

    if (game.phase === 'setup') {
      if (role === 'spymaster' && game.teams[team].spymaster && game.teams[team].spymaster !== name) return;
      removeSeat(game.teams, name);
      if (role === 'spymaster') game.teams[team].spymaster = name;
      else game.teams[team].operatives.push(name);
      if (!game.players.includes(name)) game.players.push(name);
      send(room);
      return;
    }

    // Oyun başladıktan sonra:
    // 1) Anahtarı görmüş bir Casusbaşı Ajan koltuğuna geçemez (hile koruması).
    if (current?.role === 'spymaster') return;
    // 2) Boş kalan Casusbaşı koltuğunu aynı takımdan bir ajan veya seyirci devralabilir.
    if (role === 'spymaster') {
      if (game.mode === 'coop' && team !== game.coopTeam) return;
      if (game.teams[team].spymaster) return;
      removeSeat(game.teams, name);
      game.teams[team].spymaster = name;
      if (!game.players.includes(name)) game.players.push(name);
      postSystem(room, `${name}, ${team === 'red' ? 'Kırmızı' : 'Mavi'} takımın yeni casusbaşısı oldu.`);
      send(room);
      botLater(room);
      return;
    }
    // 3) Seyirci (veya başka takımdan ajan değil, sadece koltuksuz seyirci) ajan olarak katılabilir.
    if (current) return;
    if (game.mode === 'coop' && team !== game.coopTeam) return;
    game.teams[team].operatives.push(name);
    if (!game.players.includes(name)) game.players.push(name);
    send(room);
  }

  function shuffleSeats(room, name) {
    const game = room.kodadi;
    if (!game || game.done || game.phase !== 'setup') return;
    if (!game.players.includes(name)) return;
    game.teams = pickSeats(game.players, Math.random, BOT);
    send(room);
  }

  function begin(room, name) {
    const game = room.kodadi;
    if (!game || game.done || game.phase !== 'setup') return;
    if (!game.players.includes(name)) return;
    const mode = seatMode(game.teams);
    if (!mode) return;
    game.mode = mode;
    game.coopTeam = mode === 'coop' ? (game.teams.red.spymaster ? 'red' : 'blue') : null;
    // Co-op modda başlayan takım seçili takım (9 ajan) olsun; iki takımda rastgele başlar.
    const { starter, cards } = createBoard(game.lang, game.coopTeam);
    game.starter = starter;
    game.turn = starter;
    game.cards = cards;
    game.phase = 'clue';
    game.clue = null;
    game.guessesMade = 0;
    game.guessesMax = 0;
    game.turnNo = 1;
    game.log = [];

    if (mode === 'coop') {
      const label = game.coopTeam === 'red' ? 'Kırmızı' : 'Mavi';
      postSystem(room, `Kod Adı başladı (Ortak Mod): Casusbaşı ${game.teams[game.coopTeam].spymaster}, ${label} 9 ajanı arıyor.`);
    } else {
      const firstLabel = game.starter === 'red' ? 'Kırmızı' : 'Mavi';
      postSystem(room, `Kod Adı başladı! ${firstLabel} takım başlıyor (9 ajan). Kırmızı Casusbaşı: ${game.teams.red.spymaster} · Mavi Casusbaşı: ${game.teams.blue.spymaster}.`);
    }
    scheduleTurnTimer(room);
    send(room);
    botLater(room);
  }

  function giveClue(room, name, { word, count } = {}, ack) {
    const game = room.kodadi;
    if (!game || game.done || game.phase !== 'clue') return ack?.({ error: 'Şu an ipucu sırası değil.' });
    if (game.teams[game.turn].spymaster !== name) return ack?.({ error: 'İpucunu yalnız sıradaki takımın casusbaşısı verebilir.' });

    const res = validateClue(word, count, game.cards, game.lang);
    if (res.error) return ack?.({ error: res.error });

    game.clue = { word: res.word, count: res.count, team: game.turn, by: name };
    game.phase = 'guess';
    game.guessesMade = 0;
    game.guessesMax = res.count <= 0 ? Infinity : res.count + 1;
    for (const c of game.cards) c.marks = [];
    game.log.push({ type: 'clue', team: game.turn, by: name, word: res.word, count: res.count });
    scheduleTurnTimer(room);
    send(room);
    botLater(room);
    ack?.({ ok: true });
  }

  function toggleMark(room, name, { index } = {}) {
    const game = room.kodadi;
    if (!game || game.done || game.phase !== 'guess') return;
    if (!game.teams[game.turn].operatives.includes(name)) return;
    if (!Number.isInteger(index) || index < 0 || index >= BOARD_SIZE) return;
    const card = game.cards[index];
    if (!card || card.revealed) return;
    if (card.marks.includes(name)) card.marks = card.marks.filter((p) => p !== name);
    else card.marks.push(name);
    send(room);
  }

  function advanceTurn(room) {
    const game = room.kodadi;
    if (!game || game.done) return;
    for (const c of game.cards) c.marks = [];
    game.clue = null;
    game.guessesMade = 0;
    game.guessesMax = 0;
    game.turnNo++;
    if (game.mode === 'coop') {
      game.turn = game.coopTeam;
    } else {
      game.turn = otherTeam(game.turn);
    }
    game.phase = 'clue';
    scheduleTurnTimer(room);
    send(room);
    botLater(room);
  }

  function guessCard(room, name, { index } = {}) {
    const game = room.kodadi;
    if (!game || game.done || game.phase !== 'guess') return;
    if (!game.teams[game.turn].operatives.includes(name)) return;
    if (!Number.isInteger(index) || index < 0 || index >= BOARD_SIZE) return;
    const card = game.cards[index];
    if (!card || card.revealed) return;

    card.revealed = true;
    card.by = name;
    card.marks = [];
    game.guessesMade++;
    game.log.push({ type: 'guess', team: game.turn, by: name, word: card.word, role: card.role });

    if (card.role === 'assassin') {
      const winner = game.mode === 'coop' ? null : otherTeam(game.turn);
      return finish(room, winner, `${name} suikastçı kartını açtı: ${card.word}!`);
    }

    const left = remainingCounts(game.cards);
    if (game.mode === 'coop') {
      if (left[game.coopTeam] === 0) return finish(room, 'coop', 'Tüm ajanlar bulundu!');
      if (left[otherTeam(game.coopTeam)] === 0) return finish(room, null, 'Karşı tarafın tüm kartları açıldı.');
    } else {
      if (left.red === 0) return finish(room, 'red', 'Kırmızı takım tüm ajanlarını buldu!');
      if (left.blue === 0) return finish(room, 'blue', 'Mavi takım tüm ajanlarını buldu!');
    }

    // Kendi takımının kartını bildi
    if (card.role === game.turn) {
      if (game.guessesMade >= game.guessesMax) {
        return advanceTurn(room);
      }
      send(room);
      botLater(room);
      return;
    }

    // Masum ya da rakip kartı -> sıra geçer
    advanceTurn(room);
  }

  function passTurn(room, name) {
    const game = room.kodadi;
    if (!game || game.done || game.phase !== 'guess') return;
    if (!game.teams[game.turn].operatives.includes(name)) return;
    game.log.push({ type: 'pass', team: game.turn, by: name });
    advanceTurn(room);
  }

  function finish(room, winner, reason) {
    const game = room.kodadi;
    if (!game || game.done) return;
    clearTimers(room.code);
    Object.assign(game, {
      done: true,
      phase: 'done',
      winner,
      reason: reason || null,
      deadline: null,
      endedAt: Date.now(),
    });
    for (const c of game.cards) c.marks = [];
    send(room);

    const prefix = reason ? `${reason} ` : '';
    if (winner === 'red') postSystem(room, `Kod Adı bitti: 🏆 Kırmızı Takım kazandı! ${prefix}`.trim());
    else if (winner === 'blue') postSystem(room, `Kod Adı bitti: 🏆 Mavi Takım kazandı! ${prefix}`.trim());
    else if (winner === 'coop') postSystem(room, `Kod Adı bitti: 🏆 Ortak Zafer! ${prefix}`.trim());
    else postSystem(room, `Kod Adı bitti: Kaybettiniz. ${prefix}`.trim());
  }

  function end(room, name) {
    const game = room.kodadi;
    if (!game || game.done) return;
    if (!game.players.includes(name) && !teamOf(game.teams, name)) return;
    if (game.phase === 'setup') {
      clearTimers(room.code);
      room.kodadi = null;
      send(room);
      postSystem(room, `${name} Kod Adı kurulumunu kapattı.`);
      return;
    }
    finish(room, null, `${name} oyunu sonlandırdı.`);
  }

  function close(room) {
    if (!room.kodadi?.done) return;
    room.kodadi = null;
    send(room);
  }

  function again(room, name) {
    const game = room.kodadi;
    if (!game?.done || !game.players.includes(name)) return;
    const here = new Set([...room.users.values()].map((u) => u.name));
    const list = game.players.filter((p) => p === BOT || here.has(p));
    if (!here.has(name) || list.length < 2) return;
    start(room, name, list, { lang: game.lang, secs: game.secs });
  }

  function left(room, name) {
    const game = room.kodadi;
    if (!game || game.done) return;
    const had = game.players.includes(name) || Boolean(teamOf(game.teams, name));
    if (!had) return;
    removeSeat(game.teams, name);
    for (const c of game.cards) c.marks = c.marks.filter((p) => p !== name);
    if (game.phase === 'setup') {
      game.players = game.players.filter((p) => p !== name);
      if (game.players.length < 2) {
        clearTimers(room.code);
        room.kodadi = null;
        send(room);
        return;
      }
      send(room);
      return;
    }
    const seatedCount = [
      game.teams.red.spymaster, ...game.teams.red.operatives,
      game.teams.blue.spymaster, ...game.teams.blue.operatives,
    ].filter(Boolean).length;
    if (seatedCount === 0) return finish(room, null, 'Masada oyuncu kalmadı.');
    send(room);
  }

  function bind(socket, code) {
    const act = (fn) => (value, ack) => {
      const c = code();
      if (!c) return;
      const room = getRoom(c);
      const user = room.users.get(socket.id);
      if (user) fn(room, user.name, value, typeof ack === 'function' ? ack : undefined);
    };
    socket.on('kodadi:seat', act(seat));
    socket.on('kodadi:shuffle', act(shuffleSeats));
    socket.on('kodadi:begin', act(begin));
    socket.on('kodadi:clue', act(giveClue));
    socket.on('kodadi:mark', act(toggleMark));
    socket.on('kodadi:guess', act(guessCard));
    socket.on('kodadi:pass', act(passTurn));
    socket.on('kodadi:end', act(end));
    socket.on('kodadi:close', act(close));
    socket.on('kodadi:again', act(again));
  }

  const running = (room) => Boolean(room.kodadi && !room.kodadi.done);

  return { start, view, send, left, clear: clearTimers, bind, running, LANGS, TIMERS };
}

module.exports = {
  create,
  createBoard,
  normalizeWord,
  validateClue,
  pickSeats,
  seatMode,
  remainingCounts,
  BOARD_SIZE,
  LANGS,
  TIMERS,
};
