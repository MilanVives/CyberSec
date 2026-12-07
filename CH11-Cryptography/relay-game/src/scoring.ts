// Scoring rules from the design, §6.3. Pure functions over round state.
import { teamWithRole } from './rotation';
import { TEAMS, type GameState, type R4State, type RoundScore, type RoundState, type ScoreLine, type TeamId } from './types';

export function sameSecret(a: string | null, b: string): boolean {
  if (a == null) return false;
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  return norm(a) === norm(b);
}

function finish(lines: ScoreLine[]): RoundScore {
  const perTeam: Record<TeamId, number> = { 1: 0, 2: 0, 3: 0 };
  for (const l of lines) perTeam[l.team] += l.points;
  return { lines, perTeam };
}

export function scoreRound(r: RoundState): RoundScore {
  const alice = teamWithRole('alice', r.n), bob = teamWithRole('bob', r.n), mal = teamWithRole('mallory', r.n);
  const lines: ScoreLine[] = [];
  const ab = (points: number, reason: string) => {
    lines.push({ team: alice, points, reason }, { team: bob, points, reason });
  };
  const c = (points: number, reason: string) => lines.push({ team: mal, points, reason });

  if (r.forfeit) {
    c(4, 'Round forfeited: a secret travelled outside the relay');
  } else {
    const secretOk = r.bob != null && sameSecret(r.bob.secret, r.secret);
    const bobSaysTampered = r.bob?.verdict === 'tampered';
    if (!r.attacked) {
      if (secretOk && r.bob?.verdict === 'trust') ab(3, 'Bob recovered the secret and trusted it correctly');
      if (bobSaysTampered || r.aliceAlarm) ab(-1, 'False alarm: nothing was tampered with');
    } else {
      if (secretOk && bobSaysTampered) ab(3, 'Bob recovered the secret and spotted the attack');
      if (bobSaysTampered || r.aliceAlarm) ab(3, 'Mallory\'s attack was caught');
      else c(4, 'Mallory\'s attack was not caught');
    }
    for (let i = 0; i < r.caCalls; i++) ab(-1, 'Called the CA');
  }
  if (r.n !== 1 && sameSecret(r.malloryGuess, r.secret)) c(3, 'Mallory read the secret');
  return finish(lines);
}

export function scoreR4(r4: R4State): RoundScore {
  const lines: ScoreLine[] = [];
  for (const hider of TEAMS) {
    const set = r4.sets[hider];
    if (!set) continue;
    for (const seeker of TEAMS) {
      if (seeker === hider) continue;
      const flag = r4.flags[`${seeker}-${hider}`];
      if (!flag || flag.index !== set.hiddenIndex) {
        lines.push({ team: hider, points: 2, reason: `Team ${seeker} did not find team ${hider}'s secret` });
        continue;
      }
      lines.push({ team: seeker, points: 2, reason: `Correct flag on team ${hider}'s images` });
      if (set.hiddenIndex !== null && sameSecret(flag.secret, r4.secrets[hider]))
        lines.push({ team: seeker, points: 2, reason: `Extracted team ${hider}'s secret` });
    }
  }
  return finish(lines);
}

export function totals(g: GameState): Record<TeamId, number> {
  const t: Record<TeamId, number> = { 1: 0, 2: 0, 3: 0 };
  const scores = [...Object.values(g.rounds).map(r => r?.score), g.r4?.score];
  for (const s of scores) if (s) for (const team of TEAMS) t[team] += s.perTeam[team];
  return t;
}

