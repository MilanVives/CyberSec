// Helpers shared by the team page, the teacher console and the projector board.
'use strict';

/** Set by a page to turn file names into download links; null renders plain names. */
let fileLink = null;

const ROUNDS = {
  0: { title: 'Setup', objective: 'Make your team’s key pair and register the public key with the Key Directory.' },
  1: { title: 'Round 1: Did it arrive unchanged?', objective: '<b>Goal:</b> Bob decides correctly whether the contract was changed on the way. <b>Mallory</b> may read and change messages.' },
  2: { title: 'Round 2: Mallory can’t read it', objective: '<b>Goal:</b> Bob gets the secret and Mallory does not. <b>Mallory</b> may read and change messages.' },
  3: { title: 'Round 3: Which public key is really Bob’s?', objective: '<b>Goal:</b> Bob gets the secret and Mallory does not. The Key Directory is offline, so keys travel over the wire. <b>Mallory</b> may read, change and swap keys.' },
  4: { title: 'Round 4: Nobody should know a secret was sent', objective: '<b>Goal:</b> hide your secret in at most one of three images, and find the other teams’ secrets.' },
};
const ROLE_NAME = { alice: 'Alice', bob: 'Bob', mallory: 'Mallory', all: 'Everyone' };

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kb = n => (n / 1024).toFixed(1) + ' KB';
const shortFp = fp => (fp || '').slice(0, 16).match(/.{4}/g)?.join(' ') ?? '';

function filesHtml(files, withSize = true) {
  if (!files?.length) return '';
  return `<div class="files">${files.map(f => `${fileLink ? `<a href="${fileLink(f.id)}" download="${esc(f.name)}">${esc(f.name)}</a>` : `<span class="fp">${esc(f.name)}</span>`}${withSize ? ` <span class="hint">${kb(f.size)}</span>` : ''}`).join('')}</div>`;
}

function payloadHtml(p) {
  return `${p.text ? `<pre class="payload">${esc(p.text)}</pre>` : ''}${filesHtml(p.files)}`;
}

const actionLabel = a => ({ forward: 'forwarded', tamper: 'changed', swap: 'key swapped', auto: 'auto-forwarded', inject: 'injected' }[a] || a);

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
const ROTATION = { 1: { 1: 'alice', 2: 'bob', 3: 'mallory' }, 2: { 1: 'mallory', 2: 'alice', 3: 'bob' }, 3: { 1: 'bob', 2: 'mallory', 3: 'alice' } };

/** Teacher API: the key travels only in a header, never in a URL. */
async function teacherApi(key, cmd, body) {
  const r = await fetch(`/api/teacher/${cmd}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'X-Teacher-Key': key, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || `Request failed (${r.status})`), { status: r.status });
  return data;
}

function countdownText(endsAt) {
  const left = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}

/** The round the game is in, with its phase and end time, or null in setup. */
function currentRound(g) {
  if (g.current === 0) return null;
  return g.current === 4 ? g.r4 : g.rounds[g.current];
}
