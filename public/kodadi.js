'use strict';

// ---------- Kod Adı (Codenames) — 3D Masaüstü ----------
// app.js'ten sonra yüklenir; $, socket, myName, LOBBY, renderLobby, lobbyButton, lobbyEmit, kelimeSmall,
// confirmButton, makeAvatar, BOT_NAME, withIcon, icon oradan gelir.
// 5×5 fiziksel kart tahtası: 3D masa perspektifi, kart açılınca 3D çevrilme (rotateY 180°), casusbaşı için
// 5×5 masaüstü anahtar kartı (stand) ve ajanlar için kart işaretleme/açma akışı.

let kodadi = null;
let kodadiClockTimer = null;
let kodadiClueErr = '';
let kodadiCount = 1; // casusbaşının seçili sayı düğmesi (0..9 veya -1 = ∞)
let kodadiBoardId = null; // 25 kart DOM düğümleri bu oyun kimliğine ait (flip animasyonu korunsun)
let kodadiBannerKey = ''; // ipucu formunu yazarken gereksiz yere sıfırlamamak için

const KODADI_LANGS = [['tr', 'Türkçe'], ['en', 'English']];
const KODADI_TIMERS = [[0, 'Süresiz'], [60, '60 sn'], [90, '90 sn'], [120, '120 sn']];
const KODADI_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0, -1];

const kodadiShown = (name) => (name === BOT_NAME ? 'Bilgisayar' : name);
const kodadiActive = () => (kodadi && !kodadi.done ? kodadi : null);

function kodadiMySeat(game = kodadi) {
  if (!game) return null;
  for (const t of ['red', 'blue']) {
    if (game.teams[t].spymaster === myName) return { team: t, role: 'spymaster' };
    if (game.teams[t].operatives.includes(myName)) return { team: t, role: 'operative' };
  }
  return null;
}

const kodadiTeamName = (team) => (team === 'red' ? 'Kırmızı' : 'Mavi');
const kodadiCountLabel = (n) => (n === -1 ? '∞' : String(n));

function kodadiRoleName(role) {
  if (role === 'red') return 'Kırmızı Ajan';
  if (role === 'blue') return 'Mavi Ajan';
  if (role === 'assassin') return 'Suikastçı';
  return 'Masum';
}

function kodadiRoleSeal(role) {
  if (role === 'red') return 'KIRMIZI AJAN';
  if (role === 'blue') return 'MAVİ AJAN';
  if (role === 'assassin') return 'SUİKASTÇI';
  return 'MASUM';
}

function kodadiRoleBadge(role) {
  if (role === 'red') return 'K';
  if (role === 'blue') return 'M';
  if (role === 'assassin') return '☠ SUİKASTÇI';
  return '•';
}

function kodadiTickClock() {
  const el = $('kodadi-clock');
  if (!el) return;
  if (!kodadi || kodadi.done || kodadi.phase === 'setup' || !kodadi.deadline) {
    el.hidden = true;
    el.textContent = '';
    el.classList.remove('low');
    return;
  }
  const rem = Math.max(0, Math.ceil((kodadi.deadline - Date.now()) / 1000));
  const m = Math.floor(rem / 60);
  const s = String(rem % 60).padStart(2, '0');
  el.hidden = false;
  el.textContent = `${m}:${s}`;
  el.classList.toggle('low', rem <= 15);
}

function kodadiSyncClock() {
  clearInterval(kodadiClockTimer);
  kodadiClockTimer = null;
  kodadiTickClock();
  if (kodadi && !kodadi.done && kodadi.phase !== 'setup' && kodadi.deadline) {
    kodadiClockTimer = setInterval(kodadiTickClock, 250);
  }
}

function kodadiChip(name) {
  const chip = document.createElement('span');
  chip.className = 'ka-chip' + (name === myName ? ' me' : '');
  chip.append(makeAvatar(name), Object.assign(document.createElement('span'), {
    className: 'ka-chip-name',
    textContent: kodadiShown(name) + (name === myName ? ' (sen)' : ''),
  }));
  return chip;
}

function renderKodadiSetup(game) {
  const box = $('kodadi-setup');
  box.hidden = game.phase !== 'setup';
  if (game.phase !== 'setup') return;

  const mySeat = kodadiMySeat(game);
  const header = document.createElement('div');
  header.className = 'ka-setup-hero';
  header.append(
    Object.assign(document.createElement('div'), { className: 'ka-setup-stamp', textContent: 'GİZLİ OPERASYON DOSYASI' }),
    Object.assign(document.createElement('h3'), { className: 'ka-setup-title', textContent: 'Takımları ve Casusbaşıları Seçin' }),
  );

  const grid = document.createElement('div');
  grid.className = 'ka-setup-teams';

  for (const team of ['red', 'blue']) {
    const info = game.teams[team];
    const card = document.createElement('div');
    card.className = `ka-team-card ${team}`;

    const head = document.createElement('div');
    head.className = 'ka-team-head';
    head.append(
      Object.assign(document.createElement('strong'), { textContent: `${kodadiTeamName(team)} Takım` }),
      Object.assign(document.createElement('span'), {
        className: 'ka-team-count',
        textContent: `${(info.spymaster ? 1 : 0) + info.operatives.length} kişi`,
      }),
    );

    const spyRow = document.createElement('div');
    spyRow.className = 'ka-seat-block';
    const spyTitle = document.createElement('div');
    spyTitle.className = 'ka-seat-label';
    spyTitle.innerHTML = `${icon('key')} <span>Casusbaşı</span>`;
    spyRow.append(spyTitle);

    const spyBody = document.createElement('div');
    spyBody.className = 'ka-seat-list';
    if (info.spymaster) {
      spyBody.append(kodadiChip(info.spymaster));
    } else {
      spyBody.append(lobbyButton('Casusbaşı Ol', 'sm ka-seat-btn', () => socket.emit('kodadi:seat', { team, role: 'spymaster' })));
    }
    spyRow.append(spyBody);

    const opRow = document.createElement('div');
    opRow.className = 'ka-seat-block';
    const opTitle = document.createElement('div');
    opTitle.className = 'ka-seat-label';
    opTitle.innerHTML = `${icon('shield')} <span>Ajanlar</span>`;
    opRow.append(opTitle);

    const opBody = document.createElement('div');
    opBody.className = 'ka-seat-list';
    for (const p of info.operatives) opBody.append(kodadiChip(p));
    const isMyOp = mySeat?.team === team && mySeat?.role === 'operative';
    if (!isMyOp) {
      opBody.append(lobbyButton('Ajan Ol', 'sm ka-seat-btn ghost', () => socket.emit('kodadi:seat', { team, role: 'operative' })));
    }
    opRow.append(opBody);

    card.append(head, spyRow, opRow);
    grid.append(card);
  }

  const actions = document.createElement('div');
  actions.className = 'ka-setup-actions';
  const shuffleBtn = withIcon(lobbyButton('Rastgele Dağıt', 'sm ghost ka-table-btn', () => socket.emit('kodadi:shuffle')), 'shuffle');
  shuffleBtn.disabled = !game.players.includes(myName);

  const readyMode = game.seatMode;
  const startLabel = readyMode === 'coop' ? 'Ortak Modda Başlat' : 'Oyunu Başlat';
  const startBtn = withIcon(lobbyButton(startLabel, 'primary', () => socket.emit('kodadi:begin')), 'play');
  startBtn.disabled = !readyMode || !game.players.includes(myName);

  const hintText = !readyMode
    ? 'İki takıma da casusbaşı ve en az 1 ajan yerleştir (veya 2–3 kişi tek takımda toplanıp ortak modda başlat).'
    : readyMode === 'coop'
      ? 'Tek takım hazır: Suikastçıya yakalanmadan 9 gizli ajanı birlikte bulun!'
      : 'İki takım hazır: başlayan takım 9, diğer takım 8 ajanı bulmaya çalışır.';
  actions.append(shuffleBtn, startBtn, Object.assign(document.createElement('span'), { className: 'ka-setup-hint', textContent: hintText }));

  box.replaceChildren(header, grid, actions);
}

function renderKodadiHud(game) {
  const hud = $('kodadi-hud');
  hud.hidden = game.phase === 'setup';
  if (game.phase === 'setup') return;

  const mySeat = kodadiMySeat(game);
  const teamsToShow = game.mode === 'coop' ? [game.coopTeam, game.coopTeam === 'red' ? 'blue' : 'red'] : ['red', 'blue'];
  hud.replaceChildren();

  for (const team of teamsToShow) {
    const info = game.teams[team];
    const isCoopRival = game.mode === 'coop' && team !== game.coopTeam;
    const active = !game.done && game.turn === team;
    const won = game.done && (game.winner === team || (game.winner === 'coop' && team === game.coopTeam));

    const pill = document.createElement('div');
    pill.className = `ka-team-pill ${team}` + (active ? ' turn' : '') + (won ? ' won' : '') + (isCoopRival ? ' rival' : '');

    const score = document.createElement('div');
    score.className = 'ka-score';
    score.textContent = String(game.remaining[team]);
    score.title = `${kodadiTeamName(team)} kalan ajan`;

    const meta = document.createElement('div');
    meta.className = 'ka-team-meta';
    const title = document.createElement('div');
    title.className = 'ka-team-title';
    title.textContent = isCoopRival ? 'Karşı Kartlar' : `${kodadiTeamName(team)} Takım`;
    if (active) {
      title.append(Object.assign(document.createElement('span'), {
        className: 'ka-turn-tag',
        textContent: game.phase === 'clue' ? 'İpucu' : 'Tahmin',
      }));
    } else if (won) {
      title.append(Object.assign(document.createElement('span'), { className: 'ka-turn-tag', textContent: '🏆 Kazandı' }));
    }

    const roster = document.createElement('div');
    roster.className = 'ka-roster';
    if (!isCoopRival) {
      if (info.spymaster) {
        const sp = document.createElement('span');
        sp.className = 'ka-member spy' + (info.spymaster === myName ? ' me' : '');
        sp.innerHTML = `${icon('key')}<span></span>`;
        sp.querySelector('span').textContent = kodadiShown(info.spymaster);
        roster.append(sp);
      } else if (!game.done) {
        const takeBtn = lobbyButton('Casusbaşı Ol', 'sm ghost ka-table-btn', () => socket.emit('kodadi:seat', { team, role: 'spymaster' }));
        takeBtn.disabled = mySeat?.role === 'spymaster';
        roster.append(takeBtn);
      }
      for (const op of info.operatives) {
        roster.append(Object.assign(document.createElement('span'), {
          className: 'ka-member' + (op === myName ? ' me' : ''),
          textContent: kodadiShown(op),
        }));
      }
      if (!game.done && !mySeat) {
        roster.append(lobbyButton('Katıl', 'sm ghost ka-table-btn', () => socket.emit('kodadi:seat', { team, role: 'operative' })));
      }
    } else {
      roster.append(Object.assign(document.createElement('span'), {
        className: 'ka-turns-left',
        textContent: `Tur ${game.turnNo || 1}`,
      }));
    }

    meta.append(title, roster);
    pill.append(score, meta);
    hud.append(pill);
  }
}

function renderKodadiBanner(game) {
  const box = $('kodadi-banner');
  box.hidden = game.phase === 'setup' || game.done;
  if (box.hidden) {
    kodadiBannerKey = '';
    return;
  }

  const mySeat = kodadiMySeat(game);
  const mySpyTurn = game.phase === 'clue' && mySeat?.team === game.turn && mySeat?.role === 'spymaster';
  const myOpTurn = game.phase === 'guess' && mySeat?.team === game.turn && mySeat?.role === 'operative';
  box.className = `ka-banner ${game.turn}`;

  // Casusbaşı ipucu yazarken başka olay (işaret, katılma vb.) gelirse input'u silme.
  const bKey = `${game.id}|${game.phase}|${game.turn}|${mySpyTurn}|${myOpTurn}|${game.clue?.word || ''}|${game.clue?.count ?? ''}|${game.guessesMade}|${kodadiClueErr}`;
  if (mySpyTurn && bKey === kodadiBannerKey && box.querySelector('.ka-clue-input')) return;
  kodadiBannerKey = bKey;

  const prevVal = mySpyTurn ? (box.querySelector('.ka-clue-input')?.value || '') : '';
  box.replaceChildren();

  if (game.phase === 'clue') {
    if (mySpyTurn) {
      const form = document.createElement('form');
      form.className = 'ka-clue-form';

      const input = Object.assign(document.createElement('input'), {
        type: 'text',
        className: 'ka-clue-input',
        placeholder: 'Tek kelimelik ipucu…',
        maxLength: 28,
        autocomplete: 'off',
        spellcheck: false,
        value: prevVal,
      });

      const nums = document.createElement('div');
      nums.className = 'ka-count-pick';
      nums.setAttribute('role', 'group');
      nums.setAttribute('aria-label', 'Kart sayısı');
      for (const n of KODADI_COUNTS) {
        const b = lobbyButton(kodadiCountLabel(n), 'sm ka-count-btn' + (n === kodadiCount ? ' active' : ''), () => {
          kodadiCount = n;
          for (const ch of nums.children) ch.classList.toggle('active', ch === b);
        });
        nums.append(b);
      }

      const submit = withIcon(Object.assign(document.createElement('button'), {
        type: 'submit',
        className: 'primary',
        textContent: 'İpucu Ver',
      }), 'send');

      form.onsubmit = (e) => {
        e.preventDefault();
        const word = input.value.trim();
        if (!word) {
          kodadiClueErr = 'Önce bir kelime yaz.';
          kodadiBannerKey = '';
          renderKodadiBanner(kodadi);
          return;
        }
        kodadiClueErr = '';
        socket.emit('kodadi:clue', { word, count: kodadiCount }, (res) => {
          if (res?.error) {
            kodadiClueErr = res.error;
            kodadiBannerKey = '';
            if (kodadi) renderKodadiBanner(kodadi);
          }
        });
      };

      const row = document.createElement('div');
      row.className = 'ka-clue-row';
      row.append(input, submit);
      form.append(row, nums);
      if (kodadiClueErr) {
        form.append(Object.assign(document.createElement('div'), { className: 'ka-clue-err', textContent: kodadiClueErr }));
      }
      box.append(form);
    } else {
      const spy = game.teams[game.turn].spymaster;
      const msg = document.createElement('div');
      msg.className = 'ka-wait';
      msg.textContent = spy
        ? `${kodadiTeamName(game.turn)} Casusbaşı (${kodadiShown(spy)}) şifreli ipucunu hazırlıyor…`
        : `${kodadiTeamName(game.turn)} takıma casusbaşı bekleniyor…`;
      box.append(msg);
    }
    return;
  }

  // phase === 'guess'
  const clueWrap = document.createElement('div');
  clueWrap.className = 'ka-clue-live';
  const pill = document.createElement('div');
  pill.className = 'ka-clue-pill';
  pill.append(
    Object.assign(document.createElement('span'), { className: 'ka-clue-word', textContent: game.clue?.word || '' }),
    Object.assign(document.createElement('span'), { className: 'ka-clue-num', textContent: kodadiCountLabel(game.clue?.count ?? 0) }),
  );
  const sub = document.createElement('span');
  sub.className = 'ka-clue-meta';
  const maxText = game.guessesMax == null ? 'sınırsız tahmin' : `${game.guessesMade}/${game.guessesMax} tahmin`;
  sub.textContent = `${kodadiShown(game.clue?.by || '')} verdi · ${maxText}`;
  clueWrap.append(pill, sub);
  box.append(clueWrap);

  if (myOpTurn) {
    const passBtn = withIcon(lobbyButton(game.guessesMade > 0 ? 'Turu Bitir' : 'Pas Geç', 'sm ghost ka-table-btn', () => socket.emit('kodadi:pass')), 'skip');
    box.append(passBtn);
  }
}

function renderKodadiResult(game) {
  const box = $('kodadi-result');
  box.hidden = !game.done;
  if (!game.done) return;
  const title = $('kodadi-result-title');
  title.className = 'ka-result-title' + (game.winner === 'red' || game.winner === 'blue' ? ` ${game.winner}` : '');
  title.textContent = game.winner === 'red'
    ? 'Kırmızı Takım Kazandı!'
    : game.winner === 'blue'
      ? 'Mavi Takım Kazandı!'
      : game.winner === 'coop'
        ? 'Ortak Zafer!'
        : 'Oyun Bitti';
  $('kodadi-result-note').textContent = game.reason || '';
  $('kodadi-again').hidden = !game.players.includes(myName);
}

// 25 fiziksel 3D kart düğümünü bir kez kurar; durum değişince yerinde günceller (3D flip animasyonu bozulmasın).
function kodadiEnsureCards(board, game) {
  if (kodadiBoardId === game.id && board.children.length === game.cards.length) return;
  kodadiBoardId = game.id;
  board.replaceChildren(...game.cards.map((c, idx) => {
    const card = document.createElement('div');
    card.className = 'ka-card';
    card.dataset.index = String(idx);

    const inner = document.createElement('div');
    inner.className = 'ka-card-inner';

    // ÖN YÜZ: fiziksel krem kelime kartı
    const front = document.createElement('div');
    front.className = 'ka-face ka-front';
    const top = document.createElement('div');
    top.className = 'ka-card-top';
    const marksWrap = document.createElement('div');
    marksWrap.className = 'ka-marks';
    const dot = document.createElement('span');
    dot.className = 'ka-role-dot';
    dot.hidden = true;
    top.append(marksWrap, dot);

    const plate = document.createElement('div');
    plate.className = 'ka-plate';
    const wordEl = document.createElement('span');
    wordEl.className = 'ka-word';
    wordEl.textContent = c.word;
    plate.append(wordEl);

    const foot = document.createElement('div');
    foot.className = 'ka-card-foot';
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'ka-open-btn';
    openBtn.innerHTML = `${icon('check')}<span>Aç</span>`;
    openBtn.hidden = true;
    openBtn.onclick = (e) => {
      e.stopPropagation();
      socket.emit('kodadi:guess', { index: idx });
    };
    foot.append(openBtn);
    front.append(top, plate, foot);

    // ARKA YÜZ: açıldığında 3D çevrilen ajan/masum/suikastçı mührü
    const back = document.createElement('div');
    back.className = 'ka-face ka-back';
    const backTop = document.createElement('div');
    backTop.className = 'ka-back-top';
    const backSeal = document.createElement('span');
    backSeal.className = 'ka-back-seal';
    const backCheck = document.createElement('span');
    backCheck.className = 'ka-back-check';
    backCheck.setAttribute('aria-hidden', 'true');
    backTop.append(backSeal, backCheck);

    const backEmblem = document.createElement('div');
    backEmblem.className = 'ka-back-emblem';

    const backFoot = document.createElement('div');
    backFoot.className = 'ka-back-foot';
    const backWord = document.createElement('span');
    backWord.className = 'ka-back-word';
    backWord.textContent = c.word;
    const backBy = document.createElement('span');
    backBy.className = 'ka-back-by';
    backFoot.append(backWord, backBy);
    back.append(backTop, backEmblem, backFoot);

    inner.append(front, back);
    card.append(inner);

    card.onclick = () => {
      if (!kodadi || kodadi.done || kodadi.phase !== 'guess') return;
      const seat = kodadiMySeat(kodadi);
      if (seat?.team !== kodadi.turn || seat?.role !== 'operative') return;
      if (kodadi.cards[idx]?.revealed) return;
      socket.emit('kodadi:mark', { index: idx });
    };
    card.onkeydown = (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        card.click();
      }
    };
    return card;
  }));
}

function renderKodadiBoard(game) {
  const stage = $('kodadi-stage');
  stage.hidden = game.phase === 'setup';
  if (stage.hidden) {
    kodadiBoardId = null;
    return;
  }

  const board = $('kodadi-board');
  const mySeat = kodadiMySeat(game);
  const isSpy = mySeat?.role === 'spymaster';
  const canGuess = !game.done && game.phase === 'guess' && mySeat?.team === game.turn && mySeat?.role === 'operative';

  board.className = 'ka-board' + (isSpy && !game.done ? ' spy-view' : '') + (canGuess ? ' can-guess' : '') + (game.done ? ' done' : '');
  kodadiEnsureCards(board, game);

  game.cards.forEach((c, idx) => {
    const card = board.children[idx];
    if (!card) return;
    const roleCls = c.role ? ` role-${c.role}` : '';
    const stateCls = c.revealed ? ' revealed' : (c.role ? ' hinted' : ' hidden-role');
    const markedByMe = c.marks.includes(myName);
    const keepPulse = card.classList.contains('key-hover') ? ' key-hover' : '';
    card.className = `ka-card${stateCls}${roleCls}` + (markedByMe ? ' marked-me' : '') + (c.marks.length ? ' has-marks' : '') + keepPulse;

    if (canGuess && !c.revealed) {
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', `${c.word} — işaretle`);
    } else {
      card.removeAttribute('tabindex');
      card.removeAttribute('role');
      card.removeAttribute('aria-label');
    }

    const front = card.querySelector('.ka-front');
    const marksWrap = front.querySelector('.ka-marks');
    marksWrap.replaceChildren(...c.marks.map((m) => Object.assign(document.createElement('span'), {
      className: 'ka-mark' + (m === myName ? ' me' : ''),
      textContent: kodadiShown(m),
    })));

    const dot = front.querySelector('.ka-role-dot');
    if (c.role && !c.revealed) {
      dot.hidden = false;
      dot.className = `ka-role-dot ${c.role}`;
      dot.textContent = kodadiRoleBadge(c.role);
      dot.title = kodadiRoleName(c.role);
    } else {
      dot.hidden = true;
    }

    const openBtn = front.querySelector('.ka-open-btn');
    openBtn.hidden = !(canGuess && !c.revealed);
    openBtn.title = `"${c.word}" kartını aç`;

    const back = card.querySelector('.ka-back');
    const seal = back.querySelector('.ka-back-seal');
    const chk = back.querySelector('.ka-back-check');
    const byEl = back.querySelector('.ka-back-by');
    const emb = back.querySelector('.ka-back-emblem');
    if (c.role) {
      seal.textContent = kodadiRoleSeal(c.role);
      chk.textContent = c.role === 'assassin' ? '☠' : '✓';
      emb.textContent = c.role === 'assassin' ? '☠' : c.role === 'neutral' ? '—' : '★';
    }
    byEl.textContent = c.by ? kodadiShown(c.by) : '';
  });

  renderKodadiKeycard(game, isSpy);
}

// Casusbaşı için fiziksel masaüstü 5×5 anahtar kartı (stand) — oyun bitince herkes görür.
function renderKodadiKeycard(game, isSpy) {
  const stand = $('kodadi-keycard');
  const show = (isSpy || game.done) && game.phase !== 'setup';
  stand.hidden = !show;
  if (!show) return;

  stand.className = `ka-keycard starter-${game.starter}`;
  const title = document.createElement('div');
  title.className = 'ka-key-head';
  title.innerHTML = `${icon('key')}<span>Anahtar Kartı</span>`;

  const grid = document.createElement('div');
  grid.className = 'ka-key-grid';
  const board = $('kodadi-board');

  for (const c of game.cards) {
    const cell = document.createElement('div');
    cell.className = `ka-key-cell role-${c.role || 'neutral'}` + (c.revealed ? ' open' : '');
    cell.title = `${c.word} · ${kodadiRoleName(c.role)}`;
    if (c.revealed) cell.textContent = '✓';
    else if (c.role === 'assassin') cell.textContent = '☠';
    cell.onmouseenter = () => board.children[c.index]?.classList.add('key-hover');
    cell.onmouseleave = () => board.children[c.index]?.classList.remove('key-hover');
    grid.append(cell);
  }

  const legend = document.createElement('div');
  legend.className = 'ka-key-foot';
  legend.textContent = `${kodadiTeamName(game.starter)} başlar (9)`;
  stand.replaceChildren(title, grid, legend);
}

function renderKodadiLog(game) {
  const box = $('kodadi-log');
  box.hidden = game.phase === 'setup' || !game.log.length;
  if (box.hidden) return;
  box.replaceChildren(...game.log.slice().reverse().map((item) => {
    const row = document.createElement('div');
    row.className = `ka-log-item ${item.team || ''}`;
    if (item.type === 'clue') {
      row.innerHTML = `<span class="ka-log-dot ${item.team}"></span><b></b>`;
      row.querySelector('b').textContent = `${item.word} (${kodadiCountLabel(item.count)})`;
      row.append(document.createTextNode(` · ${kodadiShown(item.by)}`));
    } else if (item.type === 'guess') {
      row.innerHTML = `<span class="ka-log-dot ${item.role}"></span><span></span>`;
      row.querySelector('span:last-child').textContent = `${kodadiShown(item.by)} → ${item.word}`;
    } else if (item.type === 'pass') {
      row.textContent = `${kodadiShown(item.by)} turu bitirdi.`;
    } else {
      row.textContent = item.text || '';
    }
    return row;
  }));
}

function renderKodadi() {
  renderLobby('kodadi');
  const game = kodadi;
  $('kodadi-play').hidden = !game;
  const mySeat = kodadiMySeat(game);
  const canEnd = Boolean(kodadiActive() && (game.players.includes(myName) || mySeat));
  $('kodadi-end').hidden = !canEnd;
  $('kodadi-close').hidden = !game?.done;

  const table = $('kodadi-table');
  if (table) {
    table.dataset.turn = game && !game.done && game.phase !== 'setup' ? game.turn : '';
  }

  const status = $('kodadi-status');
  const spyBadge = $('kodadi-spy-badge');
  if (!game) {
    status.textContent = '';
    spyBadge.hidden = true;
    kodadiBoardId = null;
    kodadiSyncClock();
    return;
  }

  spyBadge.hidden = !(mySeat?.role === 'spymaster' && game.phase !== 'setup' && !game.done);
  if (game.phase === 'setup') {
    status.textContent = 'Takımları ve casusbaşıları seçip oyunu başlatın.';
  } else if (game.done) {
    status.textContent = 'Tüm kartların gizli rolleri açıldı.';
  } else if (mySeat) {
    const roleLabel = mySeat.role === 'spymaster' ? 'Casusbaşı' : 'Ajan';
    status.textContent = `${kodadiTeamName(mySeat.team)} ${roleLabel} · ` +
      (game.turn === mySeat.team
        ? (game.phase === 'clue' && mySeat.role === 'spymaster' ? 'İpucu verme sırası sende!'
          : game.phase === 'guess' && mySeat.role === 'operative' ? 'Karta basıp işaretle, "Aç" ile tahmin et.'
            : 'Takım arkadaşını bekliyorsun…')
        : `${kodadiTeamName(game.turn)} takımın sırası.`);
  } else {
    status.textContent = 'İzliyorsun · üstten bir takıma ajan olarak katılabilirsin.';
  }

  renderKodadiSetup(game);
  renderKodadiHud(game);
  renderKodadiBanner(game);
  renderKodadiResult(game);
  renderKodadiBoard(game);
  renderKodadiLog(game);
  kodadiSyncClock();
}

confirmButton($('kodadi-end'), 'Emin misin? Tekrar bas', () => socket.emit('kodadi:end'));
$('kodadi-close').onclick = () => socket.emit('kodadi:close');
$('kodadi-again').onclick = () => socket.emit('kodadi:again');

function setKodadi(game) {
  if (game?.id !== kodadi?.id || game?.phase !== kodadi?.phase) {
    kodadiClueErr = '';
    kodadiBannerKey = '';
  }
  kodadi = game || null;
  renderKodadi();
}
socket.on('kodadi', setKodadi);

LOBBY.kodadi = {
  title: 'Kod Adı',
  tab: 'kodadi',
  running: () => Boolean(kodadi),
  last: () => kodadi,
  hint: 'İki takım (4–10 kişi) ya da ortak mod (2–3 kişi): casusbaşı tek kelimelik ipucu verir, ajanlar suikastçıdan kaçınarak kendi kartlarını bulur.',
  opts: (lobby, host) => {
    const langRow = document.createElement('div');
    langRow.className = 'lobby-opts';
    langRow.append(kelimeSmall('Kelimeler:'));
    for (const [lang, label] of KODADI_LANGS) {
      const b = lobbyButton(label, 'sm' + (lobby.opts.lang === lang ? ' active' : ''), () => lobbyEmit('lobby:opts', 'kodadi', { lang }));
      b.disabled = !host;
      langRow.append(b);
    }
    const timerRow = document.createElement('div');
    timerRow.className = 'lobby-opts';
    timerRow.append(kelimeSmall('Tur süresi:'));
    for (const [secs, label] of KODADI_TIMERS) {
      const b = lobbyButton(label, 'sm' + (lobby.opts.secs === secs ? ' active' : ''), () => lobbyEmit('lobby:opts', 'kodadi', { secs }));
      b.disabled = !host;
      timerRow.append(b);
    }
    return [langRow, timerRow];
  },
};

window.setKodadi = setKodadi;
window.renderKodadi = renderKodadi;
