// Team page: joins with a team code, polls the game every 2 s and renders the view for the team's role.
'use strict';

const ROUNDS = {
  0: { title: 'Setup', objective: 'Make your team’s key pair and register the public key with the Key Directory.' },
  1: { title: 'Round 1: Did it arrive unchanged?', objective: '<b>Goal:</b> Bob decides correctly whether the contract was changed on the way. <b>Mallory</b> may read and change messages.' },
  2: { title: 'Round 2: Mallory can’t read it', objective: '<b>Goal:</b> Bob gets the secret and Mallory does not. <b>Mallory</b> may read and change messages.' },
  3: { title: 'Round 3: Which public key is really Bob’s?', objective: '<b>Goal:</b> Bob gets the secret and Mallory does not. The Key Directory is offline, so keys travel over the wire. <b>Mallory</b> may read, change and swap keys.' },
  4: { title: 'Round 4: Nobody should know a secret was sent', objective: '<b>Goal:</b> hide your secret in at most one of three images, and find the other teams’ secrets.' },
};
const ROLE_NAME = { alice: 'Alice', bob: 'Bob', mallory: 'Mallory', all: 'Everyone' };
const MAX_FILE = 300 * 1024;

let CODE = (new URLSearchParams(location.search).get('code') || localStorage.getItem('relay.code') || '').toUpperCase();
let view = null;
let skeletonKey = '';
let listKeys = {};
let editing = null; // { id, text } while Mallory edits a message
const seen = new Set();

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kb = n => (n / 1024).toFixed(1) + ' KB';
const shortFp = fp => (fp || '').slice(0, 16).match(/.{4}/g)?.join(' ') ?? '';
const fileUrl = id => `/api/file/${encodeURIComponent(id)}?code=${encodeURIComponent(CODE)}`;

// ---------- server ----------

async function api(path, opts) {
  const r = await fetch(path, opts);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || `Request failed (${r.status})`), { status: r.status });
  return data;
}
const getState = () => api(`/api/state?code=${encodeURIComponent(CODE)}`);
const action = body => api(`/api/action?code=${encodeURIComponent(CODE)}`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
async function upload(file) {
  if (file.size > MAX_FILE) throw new Error(`${file.name} is too big (max 300 KB).`);
  return api(`/api/upload?code=${encodeURIComponent(CODE)}`, {
    method: 'POST', headers: { 'X-Filename': encodeURIComponent(file.name) }, body: file,
  });
}
async function uploadAll(input) {
  if (input.files.length > 3) throw new Error('At most 3 files per message.');
  const out = [];
  for (const f of input.files) out.push(await upload(f));
  return out;
}

function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.className = ''; }, bad ? 6000 : 3000);
}

async function run(fn, okMsg) {
  try {
    const v = await fn();
    if (v && v.team) { view = v; render(); }
    if (okMsg) toast(okMsg);
    return v;
  } catch (e) { toast(e.message, true); return null; }
}

// ---------- join / poll ----------

function showJoin() {
  document.body.dataset.role = 'none';
  $('#app').innerHTML = `
    <form class="join" id="join">
      <h1>Alice, Bob &amp; Mallory</h1>
      <p>Type the team code your teacher gave you.</p>
      <label for="code">Team code</label>
      <input id="code" type="text" maxlength="6" autocomplete="off" autofocus required>
      <div class="row"><button type="submit">Join the game</button></div>
    </form>`;
  bindJoin();
}

function bindJoin() {
  $('#join').onsubmit = async e => {
    e.preventDefault();
    CODE = $('#code').value.trim().toUpperCase();
    try { view = await getState(); } catch (err) { toast(err.message === 'Unknown team code' ? 'That code is not in this game. Check it with your teacher.' : err.message, true); return; }
    localStorage.setItem('relay.code', CODE);
    skeletonKey = ''; render(); startPolling();
  };
}

let pollTimer = null;
function startPolling() {
  clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    try { view = await getState(); render(); }
    catch (e) { if (e.status === 401) { localStorage.removeItem('relay.code'); clearInterval(pollTimer); showJoin(); toast('This game has ended or the code changed. Join again.', true); } }
  }, 2000);
}
setInterval(updateClock, 1000);

// ---------- render ----------

function render() {
  if (!view) return;
  document.body.dataset.role = view.role;
  const key = `${view.round}|${view.role}|${view.phase}`;
  if (key !== skeletonKey) {
    skeletonKey = key; listKeys = {}; editing = null;
    $('#app').innerHTML = skeleton(view);
    bind();
  }
  renderHeader();
  renderLists();
}

function skeleton(v) {
  const r = ROUNDS[v.round];
  const header = `
    <header class="top">
      <div>
        <div class="who">Team ${v.team} · ${esc(r.title)}</div>
        <h1 class="role">${v.round === 0 || v.round === 4 ? 'All teams' : 'You are ' + ROLE_NAME[v.role]}</h1>
        <p class="objective">${r.objective}</p>
      </div>
      <div class="clock"><div class="countdown" id="countdown"></div><div class="scores" id="scores"></div></div>
    </header>`;
  if (v.phase === 'reveal') return header + revealSkeleton(v);
  if (v.round === 0) return header + setupSkeleton();
  if (v.round === 4) return header + r4Skeleton(v);
  return header + (v.role === 'mallory' ? mallorySkeleton() : partySkeleton(v));
}

const directoryPanel = () => `
  <section class="panel"><h2>Key Directory</h2>
    <p class="hint">Mallory cannot change anything here.</p>
    <ul class="dir" id="directory"></ul></section>`;

function setupSkeleton() {
  return `<div class="board"><div>
    <section class="panel"><h2>Register your team’s public key</h2>
      <p>In your terminal: <code>openssl genrsa -out team_priv.pem 2048</code>, then
      <code>openssl rsa -in team_priv.pem -pubout -out team_pub.pem</code>, then <code>cat team_pub.pem</code>.
      Paste everything it prints, including the BEGIN and END lines. Share the private key only inside your team.</p>
      <form id="keyForm"><label for="pem">Public key</label>
        <textarea id="pem" placeholder="-----BEGIN PUBLIC KEY-----"></textarea>
        <div class="row"><button type="submit">Register our public key</button></div></form>
      <div id="ownKey"></div></section>
  </div><div>${directoryPanel()}</div></div>`;
}

function partySkeleton(v) {
  const other = v.role === 'alice' ? 'Bob' : 'Alice';
  return `<div class="board"><div>
    ${v.role === 'alice' ? `<div class="secret"><div class="label">The secret Bob must receive</div><div class="text">${esc(v.secret)}</div></div>` : ''}
    <section class="panel"><h2>Send to ${other}</h2>
      <p class="hint">Everything you send passes Mallory first.</p>
      <form id="sendForm"><label for="sendText">Text</label><textarea id="sendText"></textarea>
        <label for="sendFiles">Files (up to 3, 300 KB each)</label><input id="sendFiles" type="file" multiple>
        <div class="row"><button type="submit">Send to ${other}</button></div></form></section>
    ${v.role === 'bob' ? bobForm() : aliceTools(v)}
    </div><div>
    <section class="panel"><h2>The wire</h2><div class="wire" id="messages"></div></section>
    ${directoryPanel()}</div></div>`;
}

function bobForm() {
  return `<section class="panel"><h2>Bob’s answer</h2>
    <form id="bobForm"><label for="bobSecret">The secret you recovered</label><input id="bobSecret" type="text">
      <div class="radio" role="radiogroup" aria-label="Verdict">
        <label><input type="radio" name="verdict" value="trust"> Trust it</label>
        <label><input type="radio" name="verdict" value="tampered"> Tampering detected</label></div>
      <div class="row"><button type="button" data-confirm="bobConfirm">Submit Bob’s answer</button></div>
      <div class="confirm" id="bobConfirm"><p>This ends the round for everyone. Submit now?</p>
        <div class="row"><button type="submit">Yes, submit</button><button type="button" class="quiet" data-cancel>Cancel</button></div></div>
    </form></section>`;
}

function aliceTools(v) {
  return `<section class="panel"><h2>If something looks wrong</h2>
    ${v.round === 3 ? `<p>The Certificate Authority can tell you the real fingerprint of Bob’s key. Each call costs your side 1 point.</p>
      <div class="row"><button type="button" class="quiet" data-confirm="caConfirm">Call the CA (−1 point)</button></div>
      <div class="confirm" id="caConfirm"><p>Pay 1 point to see the fingerprint of Bob’s real key?</p>
        <div class="row"><button type="button" id="callCA">Yes, call the CA</button><button type="button" class="quiet" data-cancel>Cancel</button></div></div>
      <p class="fp" id="caAnswer"></p>` : ''}
    <p>Raise the alarm if you are sure Mallory attacked. A false alarm costs 1 point.</p>
    <div class="row"><button type="button" class="danger" data-confirm="alarmConfirm">Mallory detected!</button></div>
    <div class="confirm" id="alarmConfirm"><p>Raise the alarm?</p>
      <div class="row"><button type="button" class="danger" id="alarm">Yes, raise it</button><button type="button" class="quiet" data-cancel>Cancel</button></div></div>
    <p id="alarmState" class="hint"></p></section>`;
}

function mallorySkeleton() {
  return `<div class="board"><div>
    <section class="panel"><h2>Inject a fake message</h2>
      <p class="hint">It arrives at once and looks like it came from the other side.</p>
      <form id="injectForm">
        <div class="radio"><label><input type="radio" name="to" value="bob" checked> To Bob (as Alice)</label>
          <label><input type="radio" name="to" value="alice"> To Alice (as Bob)</label></div>
        <label for="injectText">Text</label><textarea id="injectText"></textarea>
        <label for="injectFiles">Files</label><input id="injectFiles" type="file" multiple>
        <div class="row"><button type="submit">Inject message</button></div></form></section>
    <section class="panel"><h2>Did you read the secret?</h2>
      <form id="guessForm"><label for="guess">Your guess</label><input id="guess" type="text">
        <div class="row"><button type="submit">Save guess</button></div></form>
      <p class="hint" id="guessState"></p></section>
    </div><div>
    <section class="panel"><h2>Your inbox: everything on the wire</h2>
      <p class="hint">Messages you don’t touch are passed on unchanged after 60 seconds.</p>
      <div class="wire" id="messages"></div></section>
    ${directoryPanel()}</div></div>`;
}

function r4Skeleton(v) {
  return `<div class="board"><div>
    <div class="secret"><div class="label">Your team’s secret</div><div class="text">${esc(v.secret)}</div></div>
    <section class="panel" id="hidePanel"></section>
    </div><div><section class="panel"><h2>The other teams’ images</h2><div id="r4others"></div></section></div></div>`;
}

function revealSkeleton(v) {
  return `<section class="panel reveal"><h2>What really happened</h2>
    <p class="hint">Wait for your teacher to start the next round.</p><div id="reveal"></div></section>`;
}

// ---------- header ----------

function renderHeader() {
  const s = $('#scores');
  if (s) s.innerHTML = [1, 2, 3].map(t => `<span class="${t === view.team ? 'me' : ''}">Team ${t}: ${view.totals[t]}</span>`).join('');
  updateClock();
}

function updateClock() {
  const c = $('#countdown');
  if (!c || !view) return;
  if (!view.endsAt || view.phase !== 'playing') { c.textContent = view.phase === 'reveal' ? 'Round over' : ''; c.classList.remove('low'); return; }
  const left = Math.max(0, Math.round((view.endsAt - Date.now()) / 1000));
  c.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  c.classList.toggle('low', left < 60);
}

// ---------- lists ----------

function changed(name, data) {
  const k = JSON.stringify(data) ?? 'none'; // undefined data must still count as a first render
  if (name in listKeys && listKeys[name] === k) return false;
  listKeys[name] = k; return true;
}

function renderLists() {
  const d = $('#directory');
  if (d && changed('dir', [view.directory, view.ownKey?.fingerprint])) {
    d.innerHTML = view.directory.length ? view.directory.map(e => `
      <li><span><strong>Team ${e.team}</strong>${e.team === view.team ? ' (your team)' : ''}<br><span class="fp">${shortFp(e.fingerprint)}</span></span>
      <button type="button" class="quiet" data-pem="${e.team}">Download key</button></li>`).join('')
      : '<li class="empty">No keys registered yet.</li>';
  }
  const own = $('#ownKey');
  if (own && changed('own', view.ownKey?.fingerprint)) {
    own.innerHTML = view.ownKey ? `<p>Registered. Fingerprint <span class="fp">${shortFp(view.ownKey.fingerprint)}</span>.
      Check it: <code>openssl dgst -sha256 team_pub.pem</code> must print a hash that starts with the same characters.</p>` : '';
  }
  const m = $('#messages');
  if (m && changed('msgs', view.messages.map(x => [x.id, x.status, x.action]))) renderMessages(m);
  if (view.round === 4 && view.phase === 'playing') renderR4();
  const rv = $('#reveal');
  if (rv && changed('reveal', view.reveal)) rv.innerHTML = view.reveal ? revealHtml(view.reveal) : '';
}

function filesHtml(files, withSize = true) {
  if (!files?.length) return '';
  return `<div class="files">${files.map(f => `<a href="${fileUrl(f.id)}" download="${esc(f.name)}">${esc(f.name)}</a>${withSize ? ` <span class="hint">${kb(f.size)}</span>` : ''}`).join('')}</div>`;
}

function payloadHtml(p) {
  return `${p.text ? `<pre class="payload">${esc(p.text)}</pre>` : ''}${filesHtml(p.files)}`;
}

function renderMessages(el) {
  const keep = editing ? { id: editing.id, text: $('#tamperText')?.value } : null;
  if (!view.messages.length) { el.innerHTML = '<p class="empty">Nothing on the wire yet.</p>'; return; }
  const mallory = view.role === 'mallory';
  el.innerHTML = [...view.messages].reverse().map(x => {
    const isNew = !seen.has(x.id); seen.add(x.id);
    const time = new Date(x.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    if (!mallory) {
      return `<article class="msg ${x.mine ? 'mine' : ''} ${isNew ? 'new' : ''}">
        <div class="meta"><strong>${x.mine ? 'You sent' : 'From ' + ROLE_NAME[x.from]}</strong><span>${time}</span></div>
        ${payloadHtml(x.payload)}</article>`;
    }
    const transit = x.status === 'in-transit';
    const changedPayload = x.delivered && JSON.stringify(x.delivered) !== JSON.stringify(x.sent);
    return `<article class="msg ${transit ? 'transit' : ''} ${isNew ? 'new' : ''}" data-id="${esc(x.id)}">
      <div class="meta"><strong>${ROLE_NAME[x.from]} → ${ROLE_NAME[x.to]}</strong><span>${time}</span>
        ${transit ? `<span>auto-forward in <span data-auto="${x.autoAt}"></span></span>` : `<span class="tag ${['tamper', 'swap', 'inject'].includes(x.action) && (changedPayload || x.action === 'inject') ? 'attack' : ''}">${esc(actionLabel(x.action))}</span>`}</div>
      ${payloadHtml(x.sent)}
      ${changedPayload && x.action !== 'inject' ? `<div class="meta"><strong>What ${ROLE_NAME[x.to]} got</strong></div>${payloadHtml(x.delivered)}` : ''}
      ${transit ? `<div class="row">
          <button type="button" data-act="forward">Forward unchanged</button>
          <button type="button" class="quiet" data-act="edit">Change it</button>
          <button type="button" class="quiet" data-act="swap">Swap the key</button></div>
        <div class="confirm" data-editor></div>` : ''}
    </article>`;
  }).join('');
  if (keep) openEditor(keep.id, keep.text);
  tickAuto();
}
const actionLabel = a => ({ forward: 'forwarded', tamper: 'changed', swap: 'key swapped', auto: 'auto-forwarded', inject: 'injected' }[a] || a);

function tickAuto() {
  for (const s of $$('[data-auto]')) {
    const left = Math.max(0, Math.round((Number(s.dataset.auto) - Date.now()) / 1000));
    s.textContent = left + ' s';
  }
}
setInterval(tickAuto, 1000);

function openEditor(id, text) {
  const art = $(`.msg[data-id="${CSS.escape(id)}"]`);
  const box = art && $('[data-editor]', art);
  if (!box) { editing = null; return; }
  const msg = view.messages.find(x => x.id === id);
  editing = { id };
  box.classList.add('open');
  box.innerHTML = `<label for="tamperText">Your version of the text</label>
    <textarea id="tamperText"></textarea>
    <label for="tamperFiles">Replace the files (leave empty to keep them)</label><input id="tamperFiles" type="file" multiple>
    <div class="row"><button type="button" id="tamperSend">Pass on my version</button><button type="button" class="quiet" id="tamperCancel">Cancel</button></div>`;
  $('#tamperText').value = text ?? msg.sent.text;
  $('#tamperCancel').onclick = () => { editing = null; box.classList.remove('open'); box.innerHTML = ''; };
  $('#tamperSend').onclick = () => run(async () => {
    const input = $('#tamperFiles');
    const files = input.files.length ? await uploadAll(input) : msg.sent.files;
    const v = await action({ type: 'mallory', id, act: { type: 'tamper', payload: { text: $('#tamperText').value, files } } });
    editing = null; delete listKeys.msgs; return v;
  }, 'Your version is on its way.');
}

function renderR4() {
  const hide = $('#hidePanel');
  const r4 = view.r4;
  if (hide && changed('mySet', r4.mySet)) {
    if (r4.mySet) {
      const where = r4.mySet.hiddenIndex === null ? 'in none of them' : `in image ${r4.mySet.hiddenIndex + 1}`;
      hide.innerHTML = `<h2>Your images are uploaded</h2><p>You said your secret is ${where}.</p>${filesHtml(r4.mySet.files)}`;
    } else {
      hide.innerHTML = `<h2>Hide your secret</h2>
        <p>Download three images, hide your secret in one of them (or none), then upload all three.</p>
        <div id="stock" class="files"></div>
        <form id="r4Form">
          ${[1, 2, 3].map(i => `<label for="img${i}">Image ${i}</label><input id="img${i}" type="file" accept="image/*" required>`).join('')}
          <label>Where is your secret?</label>
          <div class="radio">${[1, 2, 3].map(i => `<label><input type="radio" name="hidden" value="${i - 1}"> Image ${i}</label>`).join('')}
            <label><input type="radio" name="hidden" value="none"> None</label></div>
          <div class="row"><button type="submit">Upload our three images</button></div></form>`;
      fetch('/img/index.json').then(r => r.json()).then(list => {
        $('#stock').innerHTML = list.map(s => `<a href="/img/${s.name}" download>${s.name}</a> <span class="hint">${kb(s.size)}</span>`).join('');
      }).catch(() => {});
      $('#r4Form').onsubmit = e => {
        e.preventDefault();
        const h = $('input[name=hidden]:checked');
        if (!h) { toast('Say where your secret is (or none).', true); return; }
        run(async () => {
          const files = [];
          for (const i of [1, 2, 3]) { const f = $('#img' + i).files[0]; if (!f) throw new Error(`Choose image ${i}.`); files.push(await upload(f)); }
          return action({ type: 'r4Upload', files, hiddenIndex: h.value === 'none' ? null : Number(h.value) });
        }, 'Images uploaded.');
      };
    }
  }
  const others = $('#r4others');
  if (others && changed('others', r4.otherSets.map(s => s.team))) {
    others.innerHTML = r4.otherSets.length ? r4.otherSets.map(s => {
      const fl = r4.myFlags[s.team];
      const checked = v => fl && (fl.index === v) ? 'checked' : '';
      return `<form class="panel" data-hider="${s.team}"><h3>Team ${s.team}</h3>${filesHtml(s.files)}
        <label>Which image hides a secret?</label>
        <div class="radio">${[0, 1, 2].map(i => `<label><input type="radio" name="flag${s.team}" value="${i}" ${checked(i)}> Image ${i + 1}</label>`).join('')}
          <label><input type="radio" name="flag${s.team}" value="none" ${checked(null)}> None</label></div>
        <label for="sec${s.team}">The secret you extracted (optional, +2)</label><input id="sec${s.team}" type="text" value="${esc(fl?.secret ?? '')}">
        <div class="row"><button type="submit">Save our flag for team ${s.team}</button></div></form>`;
    }).join('') : '<p class="empty">No other team has uploaded images yet.</p>';
    for (const f of $$('form[data-hider]', others)) f.onsubmit = e => {
      e.preventDefault();
      const hider = Number(f.dataset.hider);
      const pick = $(`input[name=flag${hider}]:checked`, f);
      if (!pick) { toast('Pick an image or none.', true); return; }
      run(() => action({ type: 'r4Flag', hider, index: pick.value === 'none' ? null : Number(pick.value), secret: $(`#sec${hider}`, f).value || null }), 'Flag saved. You can change it until the round ends.');
    };
  }
}

function revealHtml(r) {
  const lines = r.score?.lines ?? [];
  const scoreTable = `<h3>Points this round</h3><table><tbody>${lines.length ? lines.map(l =>
    `<tr><td>Team ${l.team}</td><td class="${l.points >= 0 ? 'plus' : 'minus'}">${l.points > 0 ? '+' : ''}${l.points}</td><td>${esc(l.reason)}</td></tr>`).join('')
    : '<tr><td>No points this round.</td></tr>'}</tbody></table>`;
  if ('sets' in r) {
    return `<h3>Where the secrets were</h3><table><tbody>${[1, 2, 3].map(t => {
      const s = r.sets[t];
      return `<tr><td>Team ${t}</td><td>${s ? (s.hiddenIndex === null ? 'nothing hidden' : `image ${s.hiddenIndex + 1}`) : 'no images uploaded'}</td><td>${esc(r.secrets[t])}</td></tr>`;
    }).join('')}</tbody></table>${scoreTable}`;
  }
  const msgs = r.messages.map(x => {
    const diff = x.delivered && JSON.stringify(x.delivered) !== JSON.stringify(x.sent);
    return `<tr><td>${ROLE_NAME[x.from]} → ${ROLE_NAME[x.to]}</td><td><span class="tag ${diff || x.action === 'inject' ? 'attack' : ''}">${esc(actionLabel(x.action || 'still on the wire'))}</span></td>
      <td>${x.action === 'inject' ? '<b>Mallory wrote:</b>' : ''}${payloadHtml(x.sent)}${diff && x.action !== 'inject' ? `<b>Delivered as:</b>${payloadHtml(x.delivered)}` : ''}</td></tr>`;
  }).join('');
  return `<p>The secret was <strong>${esc(r.secret)}</strong>. ${r.attacked ? 'Mallory attacked this round.' : 'Mallory did not change anything.'}
    ${r.bob ? `Bob answered “${esc(r.bob.secret)}” and said <b>${r.bob.verdict === 'trust' ? 'Trust it' : 'Tampering detected'}</b>.` : 'Bob did not answer in time.'}
    ${r.aliceAlarm ? 'Alice raised the alarm.' : ''} ${r.caCalls ? `Alice called the CA ${r.caCalls}×.` : ''}
    ${r.malloryGuess ? `Mallory guessed “${esc(r.malloryGuess)}”.` : ''}</p>
    <h3>The wire</h3><table><tbody>${msgs || '<tr><td>No messages were sent.</td></tr>'}</tbody></table>${scoreTable}`;
}

// ---------- events ----------

function bind() {
  // in-page confirmations
  for (const b of $$('[data-confirm]')) b.onclick = () => $('#' + b.dataset.confirm).classList.add('open');
  for (const b of $$('[data-cancel]')) b.onclick = () => b.closest('.confirm').classList.remove('open');

  const kf = $('#keyForm');
  if (kf) kf.onsubmit = e => { e.preventDefault(); run(() => action({ type: 'registerKey', pem: $('#pem').value }), 'Public key registered.'); };

  const sf = $('#sendForm');
  if (sf) sf.onsubmit = e => {
    e.preventDefault();
    run(async () => {
      const files = await uploadAll($('#sendFiles'));
      const v = await action({ type: 'send', payload: { text: $('#sendText').value, files } });
      $('#sendText').value = ''; $('#sendFiles').value = '';
      return v;
    }, 'Sent. It is with Mallory now.');
  };

  const bf = $('#bobForm');
  if (bf) bf.onsubmit = e => {
    e.preventDefault();
    const verdict = $('input[name=verdict]:checked', bf);
    if (!verdict) { toast('Choose Trust it or Tampering detected.', true); $('#bobConfirm').classList.remove('open'); return; }
    run(() => action({ type: 'bobSubmit', secret: $('#bobSecret').value, verdict: verdict.value }));
  };

  const ca = $('#callCA');
  if (ca) ca.onclick = () => run(async () => {
    const v = await action({ type: 'callCA' });
    $('#caConfirm').classList.remove('open');
    $('#caAnswer').textContent = `The CA says Bob’s real key starts with: ${v.fingerprint}`;
    return v;
  });

  const al = $('#alarm');
  if (al) al.onclick = () => run(async () => {
    const v = await action({ type: 'alarm' });
    $('#alarmConfirm').classList.remove('open');
    $('#alarmState').textContent = 'Alarm raised.';
    return v;
  });

  const inj = $('#injectForm');
  if (inj) inj.onsubmit = e => {
    e.preventDefault();
    run(async () => {
      const files = await uploadAll($('#injectFiles'));
      const v = await action({ type: 'inject', to: $('input[name=to]:checked', inj).value, payload: { text: $('#injectText').value, files } });
      $('#injectText').value = ''; $('#injectFiles').value = '';
      return v;
    }, 'Injected.');
  };

  const gf = $('#guessForm');
  if (gf) gf.onsubmit = e => {
    e.preventDefault();
    run(async () => { const v = await action({ type: 'guess', guess: $('#guess').value }); $('#guessState').textContent = 'Guess saved. You can change it until the round ends.'; return v; });
  };

  // delegated: directory downloads and Mallory buttons
  $('#app').onclick = e => {
    const pemBtn = e.target.closest('[data-pem]');
    if (pemBtn) {
      const entry = view.directory.find(d => d.team === Number(pemBtn.dataset.pem));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([entry.pem], { type: 'application/x-pem-file' }));
      a.download = `team${entry.team}_pub.pem`; a.click(); URL.revokeObjectURL(a.href);
      return;
    }
    const actBtn = e.target.closest('[data-act]');
    if (!actBtn) return;
    const id = actBtn.closest('.msg').dataset.id;
    const kind = actBtn.dataset.act;
    if (kind === 'edit') { openEditor(id); return; }
    run(() => action({ type: 'mallory', id, act: { type: kind } }), kind === 'swap' ? 'Key swapped and passed on.' : 'Passed on unchanged.');
  };
}

// ---------- start ----------

if (CODE) {
  getState().then(v => { view = v; localStorage.setItem('relay.code', CODE); render(); startPolling(); })
    .catch(() => { localStorage.removeItem('relay.code'); showJoin(); });
} else {
  bindJoin();
}
