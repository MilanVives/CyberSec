import type { Role, RoundNo, TeamId } from './types';

// Spec §5: each team plays each role exactly once in rounds 1-3.
const TABLE: Record<RoundNo, Record<TeamId, Role>> = {
  1: { 1: 'alice', 2: 'bob', 3: 'mallory' },
  2: { 1: 'mallory', 2: 'alice', 3: 'bob' },
  3: { 1: 'bob', 2: 'mallory', 3: 'alice' },
};

export function roleOf(team: TeamId, round: RoundNo): Role {
  return TABLE[round][team];
}

export function teamWithRole(role: Role, round: RoundNo): TeamId {
  const t = ([1, 2, 3] as TeamId[]).find(t => TABLE[round][t] === role);
  return t!;
}
