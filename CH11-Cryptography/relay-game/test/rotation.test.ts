import { expect, test } from 'vitest';
import { roleOf, teamWithRole } from '../src/rotation';
import { pickSecrets, SECRETS } from '../src/secrets';
import type { RoundNo, TeamId } from '../src/types';

test('rotation table', () => {
  expect([1, 2, 3].map(t => roleOf(t as TeamId, 1))).toEqual(['alice', 'bob', 'mallory']);
  expect([1, 2, 3].map(t => roleOf(t as TeamId, 2))).toEqual(['mallory', 'alice', 'bob']);
  expect([1, 2, 3].map(t => roleOf(t as TeamId, 3))).toEqual(['bob', 'mallory', 'alice']);
});

test('each team plays each role once', () => {
  for (const t of [1, 2, 3] as TeamId[])
    expect(new Set([1, 2, 3].map(r => roleOf(t, r as RoundNo))).size).toBe(3);
});

test('teamWithRole inverts roleOf', () => {
  expect(teamWithRole('mallory', 2)).toBe(1);
  expect(teamWithRole('alice', 3)).toBe(3);
});

test('pickSecrets returns distinct secrets from the pool', () => {
  const s = pickSecrets(4, Math.random);
  expect(new Set(s).size).toBe(4);
  expect(SECRETS.length).toBeGreaterThanOrEqual(12);
  for (const x of s) expect(SECRETS).toContain(x);
});
