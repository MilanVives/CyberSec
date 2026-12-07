// Teacher console: create a game, run the rounds, watch everything, open the projector board.
'use strict';

let KEY = sessionStorage.getItem('relay.teacherKey') || '';
let g = null;
let lastLive = '';
const $ = (s, el = document) => el.querySelector(s);

function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.className = ''; }, bad ? 6000 : 3000);
}

async function cmd(name, body) {
  try { g = await teacherApi(KEY, name, body); render(); return g; }
  catch (e) { toast(e.message, true); return null; }
}

function showLogin(msg) {
  $('#app').innerHTML = `<form class="join" id="login"><h1>Teacher console</h1>
    <p>${esc(msg || 'Enter the teacher key you set with wrangler.')}</p>
    <label for="key">Teacher key</label><input id="key" type="password" autocomplete="current-password" required>
    <div class="row"><button type="submit">Open the console</button></div></form>`;
  $('#login').onsubmit = async e => {
    e.preventDefault();
    KEY = $('#key').value.trim();
    try { g = await teacherApi(KEY, 'state'); }
    catch (err) {
      if (err.status === 401) { showLogin('That key is wrong.'); return; }
      if (err.status !== 409) { showLogin(err.message); return; }
      g = null; // key is right, but no game yet
    }
    sessionStorage.setItem('relay.teacherKey', KEY);
    shell(); render(); start();
  };
}

function shell() {
  $('#app').innerHTML = `
    <header class="top"><div><div class="who">Teacher console</div><h1 class="role" id="title">No game yet</h1>
      <p class="objective" id="objective"></p></div>
      <div class="clock"><div class="countdown" id="countdown"></div><div class="scores" id="scores"></div></div></header>
    <div class="board"><div>
      <section class="panel"><h2>Game</h2>
        <div class="row"><button type="button" class="quiet" data-confirm="newConfirm">New game</button>
          <button type="button" class="quiet" id="openBoard">Open the projector board</button></div>
        <div class="confirm" id="newConfirm"><p>This wipes the current game, its scores and every uploaded file. Start a new game?</p>
          <div class="row"><button type="button" class="danger" id="newGame">Yes, start a new game</button><button type="button" class="quiet" data-cancel>Cancel</button></div></div>
        <div id="teams"></div></section>
      <section class="panel"><h2>Rounds</h2>
        <div class="row">${[1, 2, 3, 4].map(n => `<button type="button" data-round="${n}">Start round ${n}</button>`).join('')}</div>
        <div class="row"><button type="button" class="quiet" id="endRound">End this round now</button>
          <button type="button" class="quiet" id="dirToggle">Key Directory</button>
          <button type="button" class="danger" data-confirm="forfeitConfirm">Forfeit this round</button></div>
        <div class="confirm" id="forfeitConfirm"><p>Someone passed a secret outside the relay. Alice’s and Bob’s teams get 0 for this round and Mallory’s team gets +4.</p>
          <div class="row"><button type="button" class="danger" id="forfeit">Yes, forfeit the round</button><button type="button" class="quiet" data-cancel>Cancel</button></div></div>
        <p class="hint">Starting a round ends the one that is running and scores it.</p></section>
    </div><div><section class="panel"><h2>Live view</h2><div id="live"></div></section></div></div>`;
  for (const b of document.querySelectorAll('[data-confirm]')) b.onclick = () => $('#' + b.dataset.confirm).classList.add('open');
  for (const b of document.querySelectorAll('[data-cancel]')) b.onclick = () => b.closest('.confirm').classList.remove('open');
  $('#newGame').onclick = async () => {
    $('#newConfirm').classList.remove('open');
    try { await teacherApi(KEY, 'new', {}); g = await teacherApi(KEY, 'state'); lastLive = ''; render(); toast('New game created. Give each team its code.'); }
    catch (e) { toast(e.message, true); }
  };
  for (const b of document.querySelectorAll('[data-round]')) b.onclick = () => cmd('round', { n: Number(b.dataset.round) });
  $('#endRound').onclick = () => cmd('end', {});
  $('#forfeit').onclick = () => { $('#forfeitConfirm').classList.remove('open'); cmd('forfeit', {}); };
  $('#dirToggle').onclick = () => { const r = g && currentRound(g); if (r) cmd('directory', { on: !r.directoryOn }); };
  $('#openBoard').onclick = () => window.open(`/board.html#key=${encodeURIComponent(KEY)}`, '_blank');
}

function render() {
  const title = $('#title');
  if (!title) return;
  if (!g) { title.textContent = 'No game yet'; $('#objective').textContent = 'Press New game to create three team codes.'; $('#teams').innerHTML = ''; $('#live').innerHTML = ''; return; }
  const info = ROUNDS[g.current];
  const r = currentRound(g);
  title.textContent = info.title;
  $('#objective').innerHTML = info.objective;
  $('#scores').innerHTML = [1, 2, 3].map(t => `<span>Team ${t}: ${g.totals[t]}</span>`).join('');
  const relay = g.current >= 1 && g.current <= 3;
  $('#dirToggle').textContent = relay && r ? `Key Directory: ${r.directoryOn ? 'on (turn off)' : 'off (turn on)'}` : 'Key Directory';
  $('#dirToggle').disabled = !relay || r?.phase !== 'playing';
  $('#endRound').disabled = !r || r.phase !== 'playing';
  document.querySelector('[data-confirm="forfeitConfirm"]').disabled = !relay || r?.phase !== 'playing';

  $('#teams').innerHTML = `<table class="reveal"><tbody>${[1, 2, 3].map(t => `<tr>
      <td><strong>Team ${t}</strong></td><td class="countdown" style="font-size:1.6rem;letter-spacing:.12em">${esc(g.teamCodes[t])}</td>
      <td>${relay ? ROLE_NAME[ROTATION[g.current][t]] : ''}</td>
      <td>${g.keys[t] ? `key <span class="fp">${shortFp(g.keys[t].fingerprint)}</span>` : '<span class="minus">no key yet</span>'}</td></tr>`).join('')}</tbody></table>`;

  const liveKey = JSON.stringify([g.current, r]);
  if (liveKey !== lastLive) { lastLive = liveKey; $('#live').innerHTML = liveHtml(r); }
  tick();
}

function liveHtml(r) {
  if (!r) return '<p class="empty">Setup: teams register their public keys. Start round 1 when all three have a key.</p>';
  if (r.phase === 'reveal') return revealHtml(r);
  if (g.current === 4) {
    return `<table><tbody>${[1, 2, 3].map(t => {
      const s = r.sets[t];
      const flags = [1, 2, 3].filter(h => h !== t).map(h => {
        const f = r.flags[`${t}-${h}`];
        return `on team ${h}: ${f ? (f.index === null ? 'none' : 'image ' + (f.index + 1)) + (f.secret ? ` + “${esc(f.secret)}”` : '') : '–'}`;
      }).join('; ');
      return `<tr><td>Team ${t}</td><td>secret “${esc(r.secrets[t])}”<br>${s ? `uploaded, hidden in ${s.hiddenIndex === null ? 'none' : 'image ' + (s.hiddenIndex + 1)}` : 'no images yet'}<br>flags ${flags}</td></tr>`;
    }).join('')}</tbody></table>`;
  }
  const msgs = r.messages.map(x => {
    const diff = x.delivered && JSON.stringify(x.delivered) !== JSON.stringify(x.sent);
    return `<article class="msg ${x.status === 'in-transit' ? 'transit' : ''}"><div class="meta"><strong>${ROLE_NAME[x.from]} → ${ROLE_NAME[x.to]}</strong>
      <span class="tag ${diff || x.action === 'inject' ? 'attack' : ''}">${x.action ? esc(actionLabel(x.action)) : 'with Mallory'}</span></div>
      ${payloadHtml(x.sent)}${diff && x.action !== 'inject' ? `<div class="meta"><strong>Delivered as</strong></div>${payloadHtml(x.delivered)}` : ''}</article>`;
  }).join('');
  return `<p>Secret: <strong>${esc(r.secret)}</strong>. ${r.attacked ? '<span class="minus">Mallory has attacked.</span>' : 'No attack yet.'}
      ${r.aliceAlarm ? 'Alice raised the alarm.' : ''} ${r.caCalls ? `CA calls: ${r.caCalls}.` : ''}
      ${r.malloryGuess ? `Mallory’s guess: “${esc(r.malloryGuess)}”.` : ''}</p>
    <div class="wire">${msgs || '<p class="empty">Nothing on the wire yet.</p>'}</div>`;
}

function tick() {
  const c = $('#countdown'); const r = g && currentRound(g);
  if (c) c.textContent = r?.phase === 'playing' ? countdownText(r.endsAt) : (r ? 'Round over' : '');
}

function start() {
  setInterval(async () => {
    try { g = await teacherApi(KEY, 'state'); render(); }
    catch (e) { if (e.status === 401) { sessionStorage.removeItem('relay.teacherKey'); location.reload(); } }
  }, 2000);
  setInterval(tick, 1000);
}

if (KEY) {
  teacherApi(KEY, 'state').then(s => { g = s; shell(); render(); start(); })
    .catch(e => { if (e.status === 409) { g = null; shell(); render(); start(); } else showLogin(e.status === 401 ? 'That key is wrong.' : e.message); });
} else showLogin();
