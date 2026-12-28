'use strict';

// ---------- Frekans (Wavelength) ----------
// app.js'ten sonra yüklenir; $, socket, myName, LOBBY, renderLobby, lobbyButton, confirmButton, makeAvatar, BOT_NAME,
// withIcon, icon, toast oradan gelir. Kurallar ve puan sunucuda (games/frekans.js); hedef açılana kadar yalnız
// medyumun tarayıcısına gelir, o yüzden kapağın altında bakılacak bir şey yoktur.

let frekans = null;
let frekansDrag = false; // ibreyi şu an ben çeviriyorum: başkasının hareketi araya girmez
let frekansDialTimer = null;
let frekansTableKey = ''; // takım kutuları ve ipucu formu yalnız ilgili durum değişince yeniden kurulur
let frekansClueErr = '';

const FREKANS_BANDS = [[20.5, 2], [12.5, 3], [4.5, 4]]; // merkezden derece, puan (games/frekans.js pointsFor)
const FREKANS_R = 182;
const frekansShown = (name) => (name === BOT_NAME ? 'Bilgisayar' : name);
const frekansTeamName = (team) => (team === 'sol' ? 'Sol Takım' : 'Sağ Takım');
const frekansOther = (team) => (team === 'sol' ? 'sag' : 'sol');
const frekansTeamOf = (game, name = myName) => ['sol', 'sag'].find((t) => game.teams[t].includes(name)) || null;
const frekansActing = (game) => ({
  psychic: game.phase === 'clue' && game.psychic === myName,
  dial: game.phase === 'guess' && game.psychic !== myName && game.teams[game.turn].includes(myName),
  side: game.phase === 'side' && game.psychic !== myName && game.teams[frekansOther(game.turn)].includes(myName),
});
// Kart iki dili birden taşır: [sol, sağ, İngilizce sol, İngilizce sağ]
const frekansCard = (card) => (I18N.lang === 'en' ? card.slice(2, 4) : card.slice(0, 2));

function frekansEl(tag, className, text, props = {}) {
  return Object.assign(document.createElement(tag), { className, ...(text != null ? { textContent: text } : {}), ...props });
}

// ---------- Kadran ----------
const frekansPoint = (deg, r) => {
  const a = deg * Math.PI / 180;
  return `${(200 - r * Math.cos(a)).toFixed(2)} ${(200 - r * Math.sin(a)).toFixed(2)}`;
};

function frekansBuildDial() {
  const ticks = Array.from({ length: 19 }, (_, i) => `M${frekansPoint(i * 10, 186)}L${frekansPoint(i * 10, i % 9 ? 191 : 195)}`).join('');
  const stars = [[70, 150, 2], [105, 92, 1.6], [152, 128, 1.4], [168, 58, 2.2], [222, 96, 1.5], [262, 60, 1.8], [292, 124, 2], [334, 158, 1.5], [122, 170, 1.4], [246, 156, 1.6]]
    .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('');
  $('frekans-dial').innerHTML = `
    <defs><clipPath id="fk-clip"><path d="M18 200A182 182 0 0 1 382 200Z"/></clipPath></defs>
    <path class="fk-rim" d="M4 200A196 196 0 0 1 396 200L396 212Q396 220 388 220H12Q4 220 4 212Z"/>
    <path class="fk-ticks" d="${ticks}"/>
    <path class="fk-face" d="M18 200A182 182 0 0 1 382 200Z"/>
    <g clip-path="url(#fk-clip)">
      <g id="fk-bands"></g>
      <g id="fk-lid" class="fk-lid"><path d="M18 200A182 182 0 0 1 382 200Z"/><g class="fk-stars">${stars}</g></g>
    </g>
    <g id="fk-needle" class="fk-needle"><path d="M206 195.5L30 199Q26 200 30 201L206 204.5Z"/></g>
    <circle class="fk-hub" cx="200" cy="200" r="19"/><circle class="fk-hub-dot" cx="200" cy="200" r="6"/>`;
}

function frekansDrawBands(target) {
  const wedge = (from, to, cls) => {
    const a = Math.max(0, from);
    const b = Math.min(180, to);
    return b > a ? `<path class="${cls}" d="M200 200L${frekansPoint(a, FREKANS_R)}A${FREKANS_R} ${FREKANS_R} 0 0 1 ${frekansPoint(b, FREKANS_R)}Z"/>` : '';
  };
  const label = (deg, n) => {
    if (deg < 3 || deg > 177) return '';
    const [x, y] = frekansPoint(deg, 160).split(' ');
    return `<text x="${x}" y="${y}" transform="rotate(${deg - 90} ${x} ${y})">${n}</text>`;
  };
  $('fk-bands').innerHTML = FREKANS_BANDS.map(([half, n]) => wedge(target - half, target + half, `fk-band p${n}`)).join('')
    + [[-16.5, 2], [-8.5, 3], [0, 4], [8.5, 3], [16.5, 2]].map(([off, n]) => label(target + off, n)).join('');
}

function frekansSetNeedle(deg) {
  $('fk-needle').style.transform = `rotate(${deg}deg)`;
  $('frekans-dial').setAttribute('aria-valuenow', String(deg));
}

function frekansSendDial(now) {
  if (now) {
    clearTimeout(frekansDialTimer);
    frekansDialTimer = null;
    socket.emit('frekans:dial', frekans.dial);
  } else {
    frekansDialTimer ||= setTimeout(() => {
      frekansDialTimer = null;
      if (frekans?.phase === 'guess') socket.emit('frekans:dial', frekans.dial);
    }, 50);
  }
}

function frekansMoveTo(deg, now) {
  const next = Math.min(180, Math.max(0, Math.round(deg)));
  if (next !== frekans.dial) {
    frekans.dial = next;
    frekansSetNeedle(next);
  }
  frekansSendDial(now);
}

function frekansPointer(e) {
  const box = $('frekans-dial').getBoundingClientRect();
  const scale = 400 / box.width;
  const x = (e.clientX - box.left) * scale - 200;
  const y = 200 - (e.clientY - box.top) * scale;
  if (Math.hypot(x, y) < 12) return; // göbeğin üstünde açı oynaktır
  frekansMoveTo(y <= 0 ? (x < 0 ? 0 : 180) : 180 - Math.atan2(y, x) * 180 / Math.PI);
}

function frekansBindDial() {
  const dial = $('frekans-dial');
  const can = () => frekans && frekansActing(frekans).dial;
  dial.onpointerdown = (e) => {
    if (e.button || !can()) return;
    e.preventDefault();
    dial.focus({ preventScroll: true });
    dial.setPointerCapture(e.pointerId);
    frekansDrag = true;
    dial.classList.add('dragging');
    frekansPointer(e);
  };
  dial.onpointermove = (e) => { if (frekansDrag && can()) frekansPointer(e); };
  dial.onpointerup = dial.onpointercancel = () => {
    if (!frekansDrag) return;
    frekansDrag = false;
    dial.classList.remove('dragging');
    if (can()) frekansSendDial(true);
  };
  dial.onkeydown = (e) => {
    if (!can()) return;
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];
    const to = step ? frekans.dial + step : e.key === 'Home' ? 0 : e.key === 'End' ? 180 : null;
    if (to == null) return;
    e.preventDefault();
    frekansMoveTo(to);
  };
}

// ---------- Takımlar ----------
function frekansMember(game, name) {
  const psychic = name === game.psychic && game.phase !== 'setup' && !game.done;
  const el = frekansEl('span', 'fk-member' + (name === myName ? ' me' : '') + (psychic ? ' psychic' : ''));
  el.append(makeAvatar(name), frekansEl('span', 'fk-member-name', frekansShown(name), { translate: name === BOT_NAME }));
  if (psychic) el.append(frekansEl('small', '', 'Medyum'));
  return el;
}

function renderFrekansTeams(game) {
  const mine = frekansTeamOf(game);
  const setup = game.phase === 'setup';
  $('frekans-teams').replaceChildren(...['sol', 'sag'].filter((t) => game.mode !== 'coop' || t === game.coopTeam).map((team) => {
    const active = !setup && !game.done && game.turn === team;
    const box = frekansEl('section', `fk-team ${team}` + (active ? ' turn' : '') + (game.winner === team ? ' won' : ''));
    const head = frekansEl('div', 'fk-team-head');
    head.append(frekansEl('strong', '', game.mode === 'coop' ? 'Ortak takım' : frekansTeamName(team)));
    if (!setup) {
      const gain = game.result && (team === game.turn ? game.result.points : game.mode === 'teams' ? game.result.rivalPoints : 0);
      if (gain) head.append(frekansEl('span', 'fk-gain', `+${gain}`));
      head.append(frekansEl('span', 'fk-score', String(game.score[team])));
    }
    const list = frekansEl('div', 'fk-members');
    list.append(...game.teams[team].map((n) => frekansMember(game, n)));
    // Kurulumda herkes, oyun sürerken izleyen; tur arasında ya da takım eksikken takım değiştirmek de serbest
    const canJoin = !game.done && mine !== team && (setup || !mine || (game.mode === 'teams' && (game.phase === 'reveal' || game.waiting)));
    if (canJoin) {
      list.append(withIcon(lobbyButton(mine ? 'Bu takıma geç' : 'Katıl', 'sm fk-join', () => socket.emit('frekans:seat', { team }, (res) => { if (res?.error) toast(res.error); })), 'plus'));
    }
    box.append(head, list);
    if (!setup && game.mode === 'teams') {
      const bar = frekansEl('div', 'fk-track');
      bar.style.setProperty('--fill', String(Math.min(1, game.score[team] / 10)));
      bar.setAttribute('aria-hidden', 'true');
      box.append(bar);
    }
    return box;
  }));
}

// ---------- Sıradaki iş ----------
function frekansClueForm(old) {
  const form = frekansEl('form', 'fk-clue-form');
  const input = frekansEl('input', '', null, {
    type: 'text', maxLength: 60, autocomplete: 'off', placeholder: 'Tek bir ipucu yaz…', value: old?.value || '',
  });
  input.setAttribute('aria-label', 'İpucu');
  form.append(input, withIcon(frekansEl('button', 'primary', 'İpucunu ver', { type: 'submit' }), 'send'));
  form.onsubmit = (e) => {
    e.preventDefault();
    socket.emit('frekans:clue', { text: input.value }, (res) => {
      if (!res?.error) return;
      frekansClueErr = res.error;
      renderFrekansAction(frekans);
      $('frekans-action').querySelector('input')?.focus();
    });
  };
  return form;
}

function renderFrekansAction(game) {
  const box = $('frekans-action');
  const act = frekansActing(game);
  const mine = frekansTeamOf(game);
  const note = (text, cls = '') => frekansEl('p', `fk-note ${cls}`, text);
  const row = (...els) => { const r = frekansEl('div', 'fk-row'); r.append(...els); return r; };
  const old = box.querySelector('.fk-clue-form input');
  const focused = old && document.activeElement === old;
  const out = [];

  if (game.phase === 'setup') {
    const shuffle = withIcon(lobbyButton('Takımları karıştır', 'ghost', () => socket.emit('frekans:shuffle')), 'shuffle');
    shuffle.disabled = !game.players.includes(myName);
    const start = withIcon(lobbyButton(game.seatMode === 'coop' ? 'Ortak modda başla' : 'Oyunu başlat', 'primary', () => socket.emit('frekans:begin')), 'play');
    start.disabled = !game.seatMode || !mine;
    out.push(row(shuffle, start), note(game.seatMode === 'teams' ? 'İki takım hazır: 10 puana ilk ulaşan kazanır.'
      : game.seatMode === 'coop' ? 'Tek takım hazır: 7 kartla en yüksek puanı toplayın.'
        : 'Her takımda en az 2 kişi olmalı; ortak mod için herkes aynı takımda toplansın.'));
  } else if (game.waiting) {
    out.push(note('Takımda yeterli oyuncu kalmadı. Biri katılınca oyun sürer.'));
    if (game.mode === 'teams' && mine) out.push(row(withIcon(lobbyButton('Turu atla', 'ghost', () => socket.emit('frekans:skip')), 'skip')));
  } else if (act.psychic) {
    out.push(note('Hedefi yalnız sen görüyorsun. Takımını oraya götürecek bir ipucu yaz.', 'strong'), frekansClueForm(old));
    if (frekansClueErr) { const err = note(frekansClueErr, 'error'); err.setAttribute('role', 'alert'); out.push(err); }
    out.push(note('Sayı, yüzde ve karttaki kelimeler yasak.'));
  } else if (game.phase === 'clue') {
    out.push(note(`${frekansShown(game.psychic)} hedefe bakıp ipucu düşünüyor…`));
  } else if (act.dial) {
    out.push(note('İbreyi sürükle, takımınla konuş, sonra kilitle.', 'strong'),
      row(withIcon(lobbyButton('Tahmini kilitle', 'primary', () => { frekansSendDial(true); socket.emit('frekans:lock'); }), 'lock')));
  } else if (game.phase === 'guess') {
    out.push(note(game.psychic === myName ? 'Artık konuşmak yok: takımın ibreyi çeviriyor.'
      : game.mode === 'coop' ? 'Takım ibreyi çeviriyor…' : `${frekansTeamName(game.turn)} ibreyi çeviriyor…`));
  } else if (game.phase === 'side') {
    const pick = (side, text, ic) => {
      const b = withIcon(lobbyButton(text, 'fk-side' + (game.side?.guess === side ? ' active' : ''), () => socket.emit('frekans:side', side)), ic);
      b.setAttribute('aria-pressed', String(game.side?.guess === side));
      b.disabled = !act.side;
      return b;
    };
    const lock = withIcon(lobbyButton('Seçimi kilitle', 'primary', () => socket.emit('frekans:lock')), 'lock');
    lock.disabled = !game.side;
    out.push(note(act.side ? 'Hedef ibrenin hangi yanında?' : `${frekansTeamName(frekansOther(game.turn))} hedefin yönünü tahmin ediyor…`, act.side ? 'strong' : ''),
      row(pick('sol', 'Daha solda', 'back'), pick('sag', 'Daha sağda', 'back')));
    if (act.side) out.push(row(lock));
  } else if (game.phase === 'reveal') {
    const next = withIcon(lobbyButton('Sonraki tur', 'primary', () => socket.emit('frekans:next')), 'skip');
    out.push(...frekansResultNotes(game, note));
    const n = game.next;
    if (n?.bonus) out.push(note(`Yakalama kuralı: ${frekansTeamName(n.turn)} geride olduğu için bir tur daha oynuyor.`));
    else if (n?.lastChance) out.push(note(`Son hamle: ${frekansTeamName(n.turn)} yetişemezse oyun biter.`));
    else if (n?.overtime) out.push(note('Skor eşit: uzatma turları oynanıyor.'));
    if (mine) out.push(row(next));
  } else if (game.done) {
    out.push(frekansEl('h3', `fk-winner ${game.winner || ''}`, game.winner === 'coop' ? `Toplam ${game.score[game.coopTeam]} puan`
      : game.winner ? `${frekansTeamName(game.winner)} kazandı!` : 'Oyun bitti'));
    if (game.reason) out.push(note(game.reason));
    else if (game.result) out.push(...frekansResultNotes(game, note));
    if (game.players.includes(myName)) out.push(row(withIcon(lobbyButton('Yeniden oyna', 'primary', () => socket.emit('frekans:again')), 'repeat')));
  }
  // Yeniden kurulunca klavye odağı aynı sıradaki düğmede kalır
  const at = [...box.querySelectorAll('button')].indexOf(document.activeElement);
  const sameStep = box.dataset.step === frekansTableKey;
  box.dataset.step = frekansTableKey;
  box.replaceChildren(...out);
  if (focused) box.querySelector('.fk-clue-form input')?.focus();
  else if (at >= 0 && sameStep) box.querySelectorAll('button')[at]?.focus();
}

function frekansResultNotes(game, note) {
  const { points, rivalPoints } = game.result;
  const list = [note(points === 4 ? 'Tam isabet! +4 puan' : points ? `İsabet: +${points} puan` : 'Hedef dışı: puan yok', 'big')];
  if (game.mode === 'coop') {
    if (points === 4 && !game.done) list.push(note('Tam isabet bir kart daha kazandırdı.'));
  } else if (points === 4) list.push(note('Tam isabette rakip puan alamaz.'));
  else if (game.side) list.push(note(rivalPoints ? `${frekansTeamName(frekansOther(game.turn))} yönü bildi: +1 puan` : `${frekansTeamName(frekansOther(game.turn))} yönü bilemedi.`));
  return list;
}

function renderFrekansLog(game) {
  const box = $('frekans-log');
  box.hidden = !game.log.length;
  box.replaceChildren(...game.log.slice().reverse().map((t) => {
    const item = frekansEl('li', t.team);
    const [a, b] = frekansCard(t.card);
    const rival = t.rivalPoints ? ` / +${t.rivalPoints}` : '';
    item.append(frekansEl('b', '', `+${t.points}${rival}`), frekansEl('span', 'fk-log-clue', t.clue, { translate: false }),
      frekansEl('small', '', `${a} – ${b}`, { translate: false }));
    return item;
  }));
}

function renderFrekansBoard(game) {
  const setup = game.phase === 'setup';
  $('frekans-stage').hidden = setup;
  if (setup) return;
  const [left, right] = frekansCard(game.card);
  $('frekans-left').textContent = left;
  $('frekans-right').textContent = right;
  const clue = $('frekans-clue');
  clue.hidden = !game.clue;
  clue.textContent = game.clue || '';

  const dial = $('frekans-dial');
  // Kapak kapanırken eski dilimler altında kalır; yeni hedef ancak görmesi gereken kişide çizilir
  if (game.target != null) frekansDrawBands(game.target);
  $('fk-lid').classList.toggle('open', game.target != null);
  if (!frekansDrag) frekansSetNeedle(game.dial);
  const can = frekansActing(game).dial;
  dial.classList.toggle('can-turn', can);
  if (can) dial.tabIndex = 0;
  else dial.removeAttribute('tabindex');
  dial.setAttribute('aria-disabled', String(!can));
  dial.setAttribute('aria-valuetext', `${left} – ${right}: ${game.dial}/180`);
}

function renderFrekans() {
  renderLobby('frekans');
  const game = frekans;
  $('frekans-play').hidden = !game;
  $('frekans-end').hidden = !game || game.done || !game.players.includes(myName);
  $('frekans-close').hidden = !game?.done;
  const status = $('frekans-status');
  if (!game) {
    status.textContent = '';
    return;
  }
  const mine = frekansTeamOf(game);
  status.textContent = game.phase === 'setup' ? 'Takımları seçin'
    : game.mode === 'coop' ? `Tur ${game.turnNo} · ${game.cardsLeft} kart kaldı`
      : `Tur ${game.turnNo}` + (game.done ? '' : ` · Sıra: ${frekansTeamName(game.turn)}` + (game.lastChance ? ' · Son hamle' : game.overtime ? ' · Uzatma' : ''))
        + (mine ? '' : ' · İzliyorsun');
  $('frekans-table').dataset.turn = game.done || game.phase === 'setup' ? '' : game.turn;
  renderFrekansTeams(game);
  renderFrekansBoard(game);
  renderFrekansAction(game);
  renderFrekansLog(game);
}

function setFrekans(game) {
  const key = game ? `${game.id}|${game.turnNo}|${game.phase}` : '';
  if (key !== frekansTableKey) {
    frekansTableKey = key;
    frekansClueErr = '';
    frekansDrag = false;
    clearTimeout(frekansDialTimer);
    frekansDialTimer = null;
    $('frekans-dial').classList.remove('dragging');
  } else if (game && frekansDrag) game.dial = frekans.dial;
  frekans = game || null;
  renderFrekans();
}

frekansBuildDial();
frekansBindDial();
confirmButton($('frekans-end'), 'Emin misin? Tekrar bas', () => socket.emit('frekans:end'));
$('frekans-close').onclick = () => socket.emit('frekans:close');
socket.on('frekans', setFrekans);
socket.on('frekans:dial', ({ id, turnNo, dial, by }) => {
  if (!frekans || frekans.id !== id || frekans.turnNo !== turnNo || frekansDrag || by === myName) return;
  frekans.dial = dial;
  frekansSetNeedle(dial);
});
addEventListener('langchange', () => { if (frekans) renderFrekans(); });

LOBBY.frekans = {
  title: 'Frekans',
  tab: 'frekans',
  running: () => Boolean(frekans),
  last: () => frekans,
  hint: 'Medyum gizli hedefi görüp tek bir ipucu verir, takımı ibreyi hedefe çevirir. 4 ve üstü kişi iki takım, 2–3 kişi ortak oynar.',
};

window.setFrekans = setFrekans;
window.renderFrekans = renderFrekans;
