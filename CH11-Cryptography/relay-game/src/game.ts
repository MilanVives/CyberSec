// Game engine: pure state transitions over GameState. No I/O; time and randomness are injected.
// Every function that changes state mutates and returns the GameState it was given, and throws
// GameError for a rule violation the player should see.
import { fingerprint, isPublicKeyPem, normalizePem, replacePublicKeys, shortFp } from './pem';
import { roleOf, teamWithRole } from './rotation';
import { scoreR4, scoreRound, totals } from './scoring';
import { pickSecrets } from './secrets';
import {
  GameError, TEAMS, type FileRef, type GameState, type KeyEntry, type Message, type Payload,
  type R4Flag, type R4Set, type R4State, type Role, type RoundNo, type RoundState, type TeamId,
} from './types';

export const ROUND_MS = 8 * 60_000;
export const AUTO_FORWARD_MS = 60_000;
/** Round 3's man-in-the-middle needs decrypt + re-encrypt + re-upload, so Mallory gets longer. */
export const autoForwardMs = (n: number) => (n === 3 ? 120_000 : AUTO_FORWARD_MS);
/** Messages per round (sends and injects together); keeps the stored state small. */
export const MAX_MESSAGES = 30;
export const MAX_TEXT = 64 * 1024;
export const MAX_FILES = 3;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export type IdFn = () => string;
export type MalloryAct = { type: 'forward' } | { type: 'tamper'; payload: Payload } | { type: 'swap' };

/** A message as Alice or Bob sees it: only what they sent or what reached them. */
export interface PartyMessage { id: string; from: 'alice' | 'bob'; to: 'alice' | 'bob'; payload: Payload; sentAt: number; mine: boolean }
/** A message as Mallory sees it: everything, plus when it will auto-forward. */
export interface MalloryMessage extends Message { autoAt: number }

export interface TeamView {
  team: TeamId;
  round: GameState['current'];
  role: Role | 'all';
  phase: 'setup' | 'playing' | 'reveal';
  endsAt: number | null;
  secret?: string;
  messages: (PartyMessage | MalloryMessage)[];
  directory: { team: TeamId; pem: string; fingerprint: string }[];
  ownKey?: KeyEntry;
  totals: Record<TeamId, number>;
  reveal?: RoundState | R4State;
  r4?: { mySet?: R4Set; otherSets: { team: TeamId; files: FileRef[] }[]; myFlags: Partial<Record<TeamId, R4Flag>> };
}

// ---------- setup ----------

export function newGame(now: number, rand: () => number): GameState {
  const codes = new Set<string>();
  while (codes.size < 3) {
    let c = '';
    for (let i = 0; i < 6; i++) c += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
    codes.add(c);
  }
  const [a, b, c] = [...codes];
  return { createdAt: now, teamCodes: { 1: a, 2: b, 3: c }, keys: {}, current: 0, rounds: {} };
}

export function teamByCode(g: GameState, code: string): TeamId | null {
  const up = code.trim().toUpperCase();
  return TEAMS.find(t => g.teamCodes[t] === up) ?? null;
}

export async function registerKey(g: GameState, team: TeamId, pem: string): Promise<GameState> {
  if (!isPublicKeyPem(pem))
    throw new GameError('That is not a public key. Paste the whole output of: cat team_pub.pem');
  g.keys[team] = { pem: normalizePem(pem), fingerprint: await fingerprint(pem) };
  return g;
}

// ---------- round lifecycle ----------

export function startRound(g: GameState, n: 1 | 2 | 3 | 4, now: number, rand: () => number): GameState {
  if ((n === 4 ? g.r4?.score : g.rounds[n]?.score) !== undefined)
    throw new GameError(`Round ${n} was already played. Start a new game to play it again.`);
  if (g.current !== 0) endRound(g);
  g.current = n;
  if (n === 4) {
    const [s1, s2, s3] = pickSecrets(3, rand);
    g.r4 = { phase: 'playing', startedAt: now, endsAt: now + ROUND_MS, secrets: { 1: s1, 2: s2, 3: s3 }, sets: {}, flags: {} };
  } else {
    g.rounds[n] = {
      n, phase: 'playing', startedAt: now, endsAt: now + ROUND_MS, secret: pickSecrets(1, rand)[0],
      directoryOn: n !== 3, messages: [], attacked: false, aliceAlarm: false, caCalls: 0,
      forfeit: false, bob: null, malloryGuess: null,
    };
  }
  return g;
}

/** Ends the current round if it is still playing, and stores its score. */
export function endRound(g: GameState): GameState {
  if (g.current === 4) {
    if (g.r4 && g.r4.phase === 'playing') { g.r4.phase = 'reveal'; g.r4.score = scoreR4(g.r4); }
  } else if (g.current !== 0) {
    const r = g.rounds[g.current];
    if (r && r.phase === 'playing') { r.phase = 'reveal'; r.score = scoreRound(r); }
  }
  return g;
}

export function setDirectory(g: GameState, on: boolean): GameState {
  relayRound(g).directoryOn = on;
  return g;
}

export function forfeit(g: GameState): GameState {
  relayRound(g).forfeit = true;
  return endRound(g);
}

export function tick(g: GameState, now: number): GameState {
  if (g.current === 4) {
    if (g.r4?.phase === 'playing' && now >= g.r4.endsAt) endRound(g);
    return g;
  }
  if (g.current === 0) return g;
  const r = g.rounds[g.current];
  if (!r || r.phase !== 'playing') return g;
  for (const m of r.messages) {
    if (m.status === 'in-transit' && now - m.sentAt >= autoForwardMs(r.n)) {
      m.status = 'delivered'; m.delivered = m.sent; m.action = 'auto'; m.actedAt = now;
    }
  }
  if (now >= r.endsAt) endRound(g);
  return g;
}

// ---------- relay actions ----------

function relayRound(g: GameState): RoundState {
  if (g.current < 1 || g.current > 3) throw new GameError('No relay round is running.');
  const r = g.rounds[g.current as RoundNo]!;
  if (r.phase !== 'playing') throw new GameError('This round is over.');
  return r;
}

function requireRole(g: GameState, team: TeamId, role: Role): RoundState {
  const r = relayRound(g);
  if (roleOf(team, r.n) !== role) throw new GameError(`Only ${role[0].toUpperCase() + role.slice(1)} can do that this round.`);
  return r;
}

function checkPayload(p: Payload): Payload {
  const text = typeof p?.text === 'string' ? p.text : '';
  const files = Array.isArray(p?.files) ? p.files : [];
  if (new TextEncoder().encode(text).length > MAX_TEXT) throw new GameError('Message text is too long (max 64 KB).');
  if (files.length > MAX_FILES) throw new GameError('At most 3 files per message.');
  if (!text.trim() && files.length === 0) throw new GameError('The message is empty.');
  return { text, files: files.map(f => ({ id: f.id, name: f.name, size: f.size, sha256: f.sha256 })) };
}

export function send(g: GameState, team: TeamId, payload: Payload, now: number, idFn: IdFn): GameState {
  const r = relayRound(g);
  const role = roleOf(team, r.n);
  if (role === 'mallory') throw new GameError('Mallory cannot send; use Inject to fake a message.');
  roomFor(r);
  r.messages.push({
    id: idFn(), from: role, to: role === 'alice' ? 'bob' : 'alice', sent: checkPayload(payload),
    status: 'in-transit', sentAt: now,
  });
  return g;
}

/** Same text and same file contents (a re-upload of identical bytes is not a change). */
function samePayload(a: Payload, b: Payload): boolean {
  const key = (p: Payload) => p.files.map(f => f.sha256 ?? f.id).join();
  return a.text === b.text && key(a) === key(b);
}

function roomFor(r: RoundState) {
  if (r.messages.length >= MAX_MESSAGES) throw new GameError(`Too many messages this round (max ${MAX_MESSAGES}).`);
}

export function mallory(g: GameState, team: TeamId, msgId: string, act: MalloryAct, now: number): GameState {
  const r = requireRole(g, team, 'mallory');
  const m = r.messages.find(x => x.id === msgId);
  if (!m) throw new GameError('No such message.');
  if (m.status !== 'in-transit') throw new GameError('That message has already been passed on.');
  let delivered: Payload;
  if (act.type === 'forward') {
    delivered = m.sent;
  } else if (act.type === 'tamper') {
    delivered = checkPayload(act.payload);
  } else if (act.type === 'swap') {
    const own = g.keys[team];
    if (!own) throw new GameError('Register your team\'s public key first: the swap inserts that key.');
    const { text, count } = replacePublicKeys(m.sent.text, own.pem);
    if (count === 0) throw new GameError('There is no public key in this message to swap.');
    delivered = { text, files: m.sent.files };
  } else {
    throw new GameError('Unknown action.');
  }
  if (!samePayload(delivered, m.sent)) r.attacked = true;
  m.delivered = delivered; m.status = 'delivered'; m.action = act.type; m.actedAt = now;
  return g;
}

export function inject(g: GameState, team: TeamId, to: 'alice' | 'bob', payload: Payload, now: number, idFn: IdFn): GameState {
  const r = requireRole(g, team, 'mallory');
  if (to !== 'alice' && to !== 'bob') throw new GameError('Inject to Alice or Bob.');
  roomFor(r);
  const p = checkPayload(payload);
  r.messages.push({
    id: idFn(), from: to === 'bob' ? 'alice' : 'bob', to, sent: p, delivered: p,
    status: 'delivered', sentAt: now, action: 'inject', actedAt: now,
  });
  r.attacked = true;
  return g;
}

export function bobSubmit(g: GameState, team: TeamId, secret: string, verdict: 'trust' | 'tampered'): GameState {
  const r = requireRole(g, team, 'bob');
  if (verdict !== 'trust' && verdict !== 'tampered') throw new GameError('Choose Trust it or Tampering detected.');
  r.bob = { secret: String(secret ?? ''), verdict };
  return endRound(g);
}

export function aliceAlarm(g: GameState, team: TeamId): GameState {
  requireRole(g, team, 'alice').aliceAlarm = true;
  return g;
}

export function callCA(g: GameState, team: TeamId): string {
  const r = requireRole(g, team, 'alice');
  if (r.n !== 3) throw new GameError('The CA can only be called in round 3.');
  const bobKey = g.keys[teamWithRole('bob', 3)];
  if (!bobKey) throw new GameError('Bob\'s team has not registered a key with the CA.');
  r.caCalls++;
  return shortFp(bobKey.fingerprint);
}

export function malloryGuess(g: GameState, team: TeamId, guess: string): GameState {
  requireRole(g, team, 'mallory').malloryGuess = String(guess ?? '');
  return g;
}

// ---------- round 4 ----------

function r4Playing(g: GameState): R4State {
  if (g.current !== 4 || !g.r4) throw new GameError('Round 4 is not running.');
  if (g.r4.phase !== 'playing') throw new GameError('This round is over.');
  return g.r4;
}

export function r4Upload(g: GameState, team: TeamId, files: [FileRef, FileRef, FileRef], hiddenIndex: 0 | 1 | 2 | null): GameState {
  const r4 = r4Playing(g);
  if (r4.sets[team]) throw new GameError('Your team already uploaded its images.');
  if (!Array.isArray(files) || files.length !== 3) throw new GameError('Upload exactly three images.');
  if (![0, 1, 2, null].includes(hiddenIndex)) throw new GameError('Say which image holds the secret, or none.');
  r4.sets[team] = { files: files.map(f => ({ id: f.id, name: f.name, size: f.size, sha256: f.sha256 })), hiddenIndex };
  return g;
}

export function r4Flag(g: GameState, seeker: TeamId, hider: TeamId, index: 0 | 1 | 2 | null, secret: string | null): GameState {
  const r4 = r4Playing(g);
  if (seeker === hider) throw new GameError('You cannot flag your own images.');
  if (!TEAMS.includes(hider) || !r4.sets[hider]) throw new GameError(`Team ${hider} has not uploaded images yet.`);
  if (![0, 1, 2, null].includes(index)) throw new GameError('Flag image 1, 2, 3 or none.');
  r4.flags[`${seeker}-${hider}`] = { index, secret: secret ? String(secret) : null };
  return g;
}

// ---------- views ----------

export function teamView(g: GameState, team: TeamId, _now: number): TeamView {
  const base = { team, round: g.current, ownKey: g.keys[team], totals: totals(g) };
  const directory = (on: boolean) => TEAMS
    .filter(t => g.keys[t] && (on || t === team))
    .map(t => ({ team: t, pem: g.keys[t]!.pem, fingerprint: g.keys[t]!.fingerprint }));

  if (g.current === 0)
    return { ...base, role: 'all', phase: 'setup', endsAt: null, messages: [], directory: directory(true) };

  if (g.current === 4) {
    const r4 = g.r4!;
    const myFlags: Partial<Record<TeamId, R4Flag>> = {};
    for (const h of TEAMS) { const fl = r4.flags[`${team}-${h}`]; if (fl) myFlags[h] = fl; }
    return {
      ...base, role: 'all', phase: r4.phase, endsAt: r4.endsAt, secret: r4.secrets[team], messages: [],
      directory: directory(true),
      reveal: r4.phase === 'reveal' ? r4 : undefined,
      r4: {
        mySet: r4.sets[team],
        otherSets: TEAMS.filter(t => t !== team && r4.sets[t]).map(t => ({ team: t, files: r4.sets[t]!.files })),
        myFlags,
      },
    };
  }

  const r = g.rounds[g.current as RoundNo]!;
  const role = roleOf(team, r.n);
  let messages: (PartyMessage | MalloryMessage)[];
  if (role === 'mallory') {
    messages = r.messages.map(m => ({ ...m, autoAt: m.sentAt + autoForwardMs(r.n) }));
  } else {
    messages = [];
    for (const m of r.messages) {
      if (m.from === role && m.action !== 'inject')
        messages.push({ id: m.id, from: m.from, to: m.to, payload: m.sent, sentAt: m.sentAt, mine: true });
      else if (m.to === role && m.status === 'delivered')
        messages.push({ id: m.id, from: m.from, to: m.to, payload: m.delivered!, sentAt: m.sentAt, mine: false });
    }
  }
  return {
    ...base, role, phase: r.phase, endsAt: r.endsAt,
    secret: role === 'alice' ? r.secret : undefined,
    messages, directory: directory(r.directoryOn),
    reveal: r.phase === 'reveal' ? r : undefined,
  };
}

export function teacherView(g: GameState, _now: number): GameState & { totals: Record<TeamId, number> } {
  return { ...g, totals: totals(g) };
}
