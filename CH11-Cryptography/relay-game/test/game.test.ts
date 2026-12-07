import { readFileSync } from 'node:fs';
import { beforeEach, expect, test } from 'vitest';
import {
  AUTO_FORWARD_MS, MAX_MESSAGES, ROUND_MS, aliceAlarm, autoForwardMs, bobSubmit, callCA, endRound, forfeit, inject, mallory,
  malloryGuess, newGame, r4Flag, r4Upload, registerKey, send, startRound, teacherView, teamByCode,
  teamView, tick, type PartyMessage,
} from '../src/game';
import { fingerprint, shortFp } from '../src/pem';
import { GameError, type FileRef, type GameState } from '../src/types';

const key = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const KEYS = { 1: key('pub.pem'), 2: key('pub2.pem'), 3: key('pub3.pem') } as const;
const seeded = () => { let x = 42; return () => ((x = (x * 16807) % 2147483647) / 2147483647); };
let g: GameState; let ids = 0; const idFn = () => `m${++ids}`;
const T0 = 1_000_000;
const p = (text: string, files: FileRef[] = []) => ({ text, files });
const f = (id: string): FileRef => ({ id, name: id + '.png', size: 10 });

beforeEach(async () => {
  ids = 0;
  g = newGame(T0, seeded());
  for (const t of [1, 2, 3] as const) await registerKey(g, t, KEYS[t]);
});

// Round 2: Alice = team 2, Bob = team 3, Mallory = team 1
function round2() { startRound(g, 2, T0, seeded()); return g.rounds[2]!; }

test('newGame makes three distinct 6-char codes that map back to teams', () => {
  const codes = Object.values(g.teamCodes);
  expect(new Set(codes).size).toBe(3);
  for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  expect(teamByCode(g, g.teamCodes[2])).toBe(2);
  expect(teamByCode(g, g.teamCodes[2].toLowerCase())).toBe(2);
  expect(teamByCode(g, 'NOPE')).toBeNull();
});

test('registerKey stores the openssl fingerprint and rejects a non-public-key', async () => {
  expect(g.keys[1]!.fingerprint).toBe(await fingerprint(KEYS[1]));
  await expect(registerKey(g, 1, 'hello')).rejects.toThrow(GameError);
});

test('round 2 roles: team 2 sends, team 1 sees it in transit, team 3 sees nothing yet', () => {
  round2();
  send(g, 2, p('hello bob'), T0 + 1, idFn);
  expect(teamView(g, 1, T0 + 2).messages).toMatchObject([{ id: 'm1', status: 'in-transit', sent: p('hello bob') }]);
  expect(teamView(g, 3, T0 + 2).messages).toEqual([]);
  expect(() => send(g, 1, p('x'), T0, idFn)).toThrow(GameError); // Mallory cannot send
});

test('forward delivers unchanged and is not an attack', () => {
  const r = round2();
  send(g, 2, p('hello bob'), T0, idFn);
  mallory(g, 1, 'm1', { type: 'forward' }, T0 + 5);
  expect(teamView(g, 3, T0 + 6).messages).toMatchObject([{ id: 'm1', payload: p('hello bob') }]);
  expect(r.attacked).toBe(false);
});

test('tamper with an identical payload is not an attack', () => {
  const r = round2();
  send(g, 2, p('hello', [f('a')]), T0, idFn);
  mallory(g, 1, 'm1', { type: 'tamper', payload: p('hello', [f('a')]) }, T0 + 5);
  expect(r.attacked).toBe(false);
});

test('tamper with changed text is an attack and Bob sees only the new text', () => {
  const r = round2();
  send(g, 2, p('pay 100'), T0, idFn);
  mallory(g, 1, 'm1', { type: 'tamper', payload: p('pay 900') }, T0 + 5);
  expect(r.attacked).toBe(true);
  const bobMsgs = teamView(g, 3, T0 + 6).messages;
  expect(JSON.stringify(bobMsgs)).not.toContain('pay 100');
  expect(bobMsgs[0]).not.toHaveProperty('action');
});

test('swap replaces the public key with the Mallory team key', () => {
  startRound(g, 3, T0, seeded()); // round 3: Bob = 1, Mallory = 2, Alice = 3
  send(g, 1, p(`my key:\n${KEYS[1]}`), T0, idFn);
  mallory(g, 2, 'm1', { type: 'swap' }, T0 + 5);
  const got = (teamView(g, 3, T0 + 6).messages[0] as PartyMessage).payload.text;
  expect(got).toContain(KEYS[2].trim());
  expect(got).not.toContain(KEYS[1].trim());
  expect(g.rounds[3]!.attacked).toBe(true);
});

test('swap with no key in the message → GameError, still in transit, not attacked', () => {
  const r = round2();
  send(g, 2, p('no key here'), T0, idFn);
  expect(() => mallory(g, 1, 'm1', { type: 'swap' }, T0 + 5)).toThrow(/no public key/i);
  expect(r.messages[0].status).toBe('in-transit');
  expect(r.attacked).toBe(false);
});

test('swap before the Mallory team registered a key → GameError', () => {
  delete g.keys[1];
  const r = round2();
  send(g, 3, p(KEYS[3]), T0, idFn);
  expect(() => mallory(g, 1, 'm1', { type: 'swap' }, T0 + 5)).toThrow(/register/i);
  expect(r.attacked).toBe(false);
});

test('a second Mallory action on the same message → GameError', () => {
  round2();
  send(g, 2, p('x'), T0, idFn);
  mallory(g, 1, 'm1', { type: 'forward' }, T0 + 1);
  expect(() => mallory(g, 1, 'm1', { type: 'tamper', payload: p('y') }, T0 + 2)).toThrow(GameError);
});

test('a second bobSubmit → GameError; the round is scored once', () => {
  const r = round2();
  bobSubmit(g, 3, r.secret, 'trust');
  expect(r.phase).toBe('reveal');
  expect(r.score!.perTeam).toEqual({ 1: 0, 2: 3, 3: 3 });
  expect(() => bobSubmit(g, 3, r.secret, 'trust')).toThrow(GameError);
  expect(teacherView(g, T0).totals).toEqual({ 1: 0, 2: 3, 3: 3 });
});

test('tick after 60 s auto-forwards with action auto and no attack', () => {
  const r = round2();
  send(g, 2, p('x'), T0, idFn);
  tick(g, T0 + AUTO_FORWARD_MS - 1);
  expect(r.messages[0].status).toBe('in-transit');
  tick(g, T0 + AUTO_FORWARD_MS);
  expect(r.messages[0]).toMatchObject({ status: 'delivered', action: 'auto', delivered: p('x') });
  expect(r.attacked).toBe(false);
});

test('tick at endsAt ends the round with bob null', () => {
  const r = round2();
  expect(r.endsAt).toBe(T0 + ROUND_MS);
  tick(g, T0 + ROUND_MS);
  expect(r.phase).toBe('reveal');
  expect(r.bob).toBeNull();
  expect(r.score).toBeDefined();
});

test('inject is delivered at once, looks like it came from Alice, and is an attack', () => {
  const r = round2();
  inject(g, 1, 'bob', p('fake contract'), T0, idFn);
  expect(r.attacked).toBe(true);
  expect(teamView(g, 3, T0).messages).toMatchObject([{ from: 'alice', payload: p('fake contract') }]);
  expect(teamView(g, 2, T0).messages).toEqual([]); // the real Alice never sees it
});

test('round 3: directory off by default; callCA returns the Bob team short fingerprint', () => {
  startRound(g, 3, T0, seeded());
  expect(teamView(g, 3, T0).directory.map(d => d.team)).toEqual([3]); // only own key
  expect(callCA(g, 3)).toBe(shortFp(g.keys[1]!.fingerprint));
  expect(g.rounds[3]!.caCalls).toBe(1);
  startRound(g, 2, T0, seeded());
  expect(teamView(g, 2, T0).directory.map(d => d.team)).toEqual([1, 2, 3]);
});

test('callCA by a non-Alice team or outside round 3 → GameError', () => {
  startRound(g, 3, T0, seeded());
  expect(() => callCA(g, 1)).toThrow(GameError);
  round2();
  expect(() => callCA(g, 2)).toThrow(GameError);
});

test('alarm and guess are role-checked; forfeit gives Mallory +4', () => {
  const r = round2();
  expect(() => aliceAlarm(g, 3)).toThrow(GameError);
  aliceAlarm(g, 2);
  expect(() => malloryGuess(g, 2, 'x')).toThrow(GameError);
  malloryGuess(g, 1, 'nope');
  forfeit(g);
  expect(r.score!.perTeam[1]).toBe(4);
});

test('teamView never leaks attacked or the secret to Bob or Mallory before reveal', () => {
  const r = round2();
  send(g, 2, p('x'), T0, idFn);
  mallory(g, 1, 'm1', { type: 'tamper', payload: p('y') }, T0);
  for (const t of [1, 3] as const) {
    const v = JSON.stringify(teamView(g, t, T0));
    expect(v).not.toContain(r.secret);
    expect(v).not.toContain('"attacked"');
  }
  expect(teamView(g, 2, T0).secret).toBe(r.secret);
  endRound(g);
  expect(teamView(g, 3, T0).reveal).toMatchObject({ secret: r.secret, attacked: true });
});

test('r4: flags on your own set or a missing set are rejected', () => {
  startRound(g, 4, T0, seeded());
  r4Upload(g, 1, [f('a'), f('b'), f('c')], 2);
  expect(() => r4Flag(g, 1, 1, 0, null)).toThrow(GameError);
  expect(() => r4Flag(g, 2, 3, 0, null)).toThrow(GameError);
  r4Flag(g, 2, 1, 2, 'x');
  r4Flag(g, 2, 1, 1, null); // overwrite allowed
  expect(g.r4!.flags['2-1']).toEqual({ index: 1, secret: null });
  expect(() => r4Upload(g, 1, [f('a'), f('b'), f('c')], 0)).toThrow(GameError); // once
});

test('r4 view hides other teams\' hiddenIndex and secrets until reveal', () => {
  startRound(g, 4, T0, seeded());
  const secrets = g.r4!.secrets;
  expect(new Set(Object.values(secrets)).size).toBe(3);
  r4Upload(g, 1, [f('a'), f('b'), f('c')], 2);
  const v2 = teamView(g, 2, T0);
  expect(v2.secret).toBe(secrets[2]);
  expect(JSON.stringify(v2)).not.toContain(secrets[1]);
  expect(JSON.stringify(v2.r4!.otherSets)).not.toContain('hiddenIndex');
  expect(teamView(g, 1, T0).r4!.mySet!.hiddenIndex).toBe(2);
  endRound(g);
  expect(teamView(g, 2, T0).reveal).toMatchObject({ sets: { 1: { hiddenIndex: 2 } } });
});

test('starting a new round ends and scores a round still playing', () => {
  const r = round2();
  startRound(g, 3, T0 + 10, seeded());
  expect(r.phase).toBe('reveal');
  expect(g.current).toBe(3);
});

// ---- final-review fixes ----
const hf = (id: string, sha256: string): FileRef => ({ id, name: 'msg.txt', size: 10, sha256 });

test('tamper with re-uploaded identical files (same content hash) is not an attack', () => {
  const r = round2();
  send(g, 2, p('signed', [hf('a', 'h1'), hf('b', 'h2')]), T0, idFn);
  mallory(g, 1, 'm1', { type: 'tamper', payload: p('signed', [hf('x', 'h1'), hf('y', 'h2')]) }, T0 + 5);
  expect(r.attacked).toBe(false);
});

test('tamper replacing a file with different content is an attack', () => {
  const r = round2();
  send(g, 2, p('signed', [hf('a', 'h1')]), T0, idFn);
  mallory(g, 1, 'm1', { type: 'tamper', payload: p('signed', [hf('x', 'h9')]) }, T0 + 5);
  expect(r.attacked).toBe(true);
});

test('a round accepts at most MAX_MESSAGES messages, sends and injects together', () => {
  round2();
  for (let i = 0; i < MAX_MESSAGES; i++) (i % 2 ? send(g, 2, p('x'), T0, idFn) : inject(g, 1, 'bob', p('y'), T0, idFn));
  expect(() => send(g, 2, p('x'), T0, idFn)).toThrow(/too many messages/i);
  expect(() => inject(g, 1, 'bob', p('y'), T0, idFn)).toThrow(/too many messages/i);
});

test('round 3 gives Mallory 120 s before auto-forward', () => {
  startRound(g, 3, T0, seeded());
  send(g, 1, p('key'), T0, idFn);
  tick(g, T0 + 60_000);
  expect(g.rounds[3]!.messages[0].status).toBe('in-transit');
  tick(g, T0 + autoForwardMs(3));
  expect(g.rounds[3]!.messages[0].action).toBe('auto');
  expect(autoForwardMs(3)).toBe(120_000);
  expect(autoForwardMs(2)).toBe(AUTO_FORWARD_MS);
});

test('starting a round that was already played → GameError, score kept', () => {
  const r = round2();
  bobSubmit(g, 3, r.secret, 'trust');
  startRound(g, 3, T0, seeded());
  expect(() => startRound(g, 2, T0, seeded())).toThrow(/already played/i);
  expect(g.rounds[2]!.score!.perTeam).toEqual({ 1: 0, 2: 3, 3: 3 });
  expect(g.current).toBe(3);
});
