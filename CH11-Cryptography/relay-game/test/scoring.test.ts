import { expect, test } from 'vitest';
import { sameSecret, scoreR4, scoreRound, totals } from '../src/scoring';
import type { GameState, R4State, RoundState } from '../src/types';

const SECRET = 'Price: EUR 48 000';
// Round 2: Alice = team 2, Bob = team 3, Mallory = team 1
function round(o: Partial<RoundState> = {}): RoundState {
  return {
    n: 2, phase: 'playing', startedAt: 0, endsAt: 1, secret: SECRET, directoryOn: true,
    messages: [], attacked: false, aliceAlarm: false, caCalls: 0, forfeit: false,
    bob: null, malloryGuess: null, ...o,
  };
}
const ok = { secret: SECRET, verdict: 'trust' as const };

test('clean delivery: both the Alice and Bob teams get +3', () => {
  expect(scoreRound(round({ bob: ok })).perTeam).toEqual({ 1: 0, 2: 3, 3: 3 });
});

test('uncaught tamper: Mallory +4', () => {
  expect(scoreRound(round({ attacked: true, bob: ok })).perTeam).toEqual({ 1: 4, 2: 0, 3: 0 });
});

test('caught by Bob: A+B +3, and +3 more if he also recovered the secret', () => {
  expect(scoreRound(round({ attacked: true, bob: { secret: 'x', verdict: 'tampered' } })).perTeam)
    .toEqual({ 1: 0, 2: 3, 3: 3 });
  expect(scoreRound(round({ attacked: true, bob: { secret: SECRET, verdict: 'tampered' } })).perTeam)
    .toEqual({ 1: 0, 2: 6, 3: 6 });
});

test('caught by the Alice alarm only (round 3 MITM): A+B +3', () => {
  // Round 3: Alice = team 3, Bob = team 1, Mallory = team 2
  const r = round({ n: 3, attacked: true, aliceAlarm: true, bob: ok });
  expect(scoreRound(r).perTeam).toEqual({ 1: 3, 2: 0, 3: 3 });
});

test('false alarm: A+B -1', () => {
  expect(scoreRound(round({ bob: { secret: SECRET, verdict: 'tampered' } })).perTeam).toEqual({ 1: 0, 2: -1, 3: -1 });
  expect(scoreRound(round({ bob: ok, aliceAlarm: true })).perTeam).toEqual({ 1: 0, 2: 2, 3: 2 }); // +3 correct trust, -1 Alice's false alarm
});

test('Mallory read it: +3, but not in round 1', () => {
  expect(scoreRound(round({ bob: ok, malloryGuess: SECRET })).perTeam).toEqual({ 1: 3, 2: 3, 3: 3 });
  // Round 1: Alice = 1, Bob = 2, Mallory = 3
  expect(scoreRound(round({ n: 1, bob: ok, malloryGuess: SECRET })).perTeam).toEqual({ 1: 3, 2: 3, 3: 0 });
});

test('two CA calls: A+B -2', () => {
  const r = round({ n: 3, bob: ok, caCalls: 2 });
  expect(scoreRound(r).perTeam).toEqual({ 1: 1, 2: 0, 3: 1 });
});

test('forfeit: A+B 0, Mallory +4 (guess still counts)', () => {
  expect(scoreRound(round({ forfeit: true, bob: ok, malloryGuess: SECRET })).perTeam).toEqual({ 1: 7, 2: 0, 3: 0 });
});

test('timer ran out, attacked, no Bob submit: Mallory +4', () => {
  expect(scoreRound(round({ attacked: true, bob: null })).perTeam).toEqual({ 1: 4, 2: 0, 3: 0 });
  expect(scoreRound(round({ bob: null })).perTeam).toEqual({ 1: 0, 2: 0, 3: 0 });
});

test('score lines carry a reason for every point', () => {
  const s = scoreRound(round({ attacked: true, bob: ok }));
  expect(s.lines).toEqual([{ team: 1, points: 4, reason: expect.stringMatching(/not caught/i) }]);
});

test('secret match ignores case, spaces and newlines', () => {
  expect(sameSecret(' price:  eur 48 000\n', SECRET)).toBe(true);
  expect(sameSecret('Price: EUR 48 001', SECRET)).toBe(false);
  expect(sameSecret(null, SECRET)).toBe(false);
});

function r4(o: Partial<R4State> = {}): R4State {
  const f = (id: string) => ({ id, name: id + '.png', size: 1 });
  return {
    phase: 'playing', startedAt: 0, endsAt: 1, secrets: { 1: 'S one', 2: 'S two', 3: 'S three' },
    sets: { 1: { files: [f('a'), f('b'), f('c')], hiddenIndex: 1 },
            2: { files: [f('d'), f('e'), f('g')], hiddenIndex: null },
            3: { files: [f('h'), f('i'), f('j')], hiddenIndex: 0 } },
    flags: {}, ...o,
  };
}

test('R4: correct flag +2, plus +2 for extracting the secret', () => {
  const s = scoreR4(r4({ flags: { '2-1': { index: 1, secret: 's one' }, '3-1': { index: 1, secret: null } } }));
  // seekers on team 1's set: team 2 +2+2, team 3 +2. The other four pairs have no flag,
  // so the hider gets +2 each: team 2 twice, team 3 twice.
  expect(s.perTeam).toEqual({ 1: 0, 2: 4 + 4, 3: 2 + 4 });
});

test('R4: "none" is a correct flag when nothing was hidden', () => {
  const s = scoreR4(r4({ flags: { '1-2': { index: null, secret: null } } }));
  expect(s.lines).toContainEqual({ team: 1, points: 2, reason: expect.stringMatching(/team 2/i) });
});

test('R4: a missing flag counts as a wrong flag → hider +2', () => {
  const s = scoreR4(r4());
  expect(s.perTeam).toEqual({ 1: 4, 2: 4, 3: 4 });
});

test('R4: a team that uploaded no set earns nothing for it', () => {
  const s = scoreR4(r4({ sets: { 1: r4().sets[1] } }));
  expect(s.perTeam).toEqual({ 1: 4, 2: 0, 3: 0 });
});

test('totals sums the stored round scores', () => {
  const g = {
    rounds: { 1: { score: { lines: [], perTeam: { 1: 3, 2: 3, 3: 0 } } }, 2: { score: { lines: [], perTeam: { 1: 4, 2: 0, 3: 0 } } } },
    r4: { score: { lines: [], perTeam: { 1: 2, 2: 2, 3: 2 } } },
  } as unknown as GameState;
  expect(totals(g)).toEqual({ 1: 9, 2: 5, 3: 2 });
});
