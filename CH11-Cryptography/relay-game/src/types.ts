// Shared types for the Chapter 11 relay game.
export type TeamId = 1 | 2 | 3;
export type Role = 'alice' | 'bob' | 'mallory';
export type RoundNo = 1 | 2 | 3; // relay rounds; round 4 is the all-teams steganography round

export interface FileRef { id: string; name: string; size: number; sha256?: string } // sha256 of the bytes, set by the server
export interface Payload { text: string; files: FileRef[] }
export type MalloryAction = 'forward' | 'tamper' | 'swap' | 'auto' | 'inject';

export interface Message {
  id: string;
  from: 'alice' | 'bob';
  to: 'alice' | 'bob';
  sent: Payload;          // what the sender sent (for an inject: what Mallory wrote)
  delivered?: Payload;    // what the recipient got
  status: 'in-transit' | 'delivered';
  sentAt: number;
  action?: MalloryAction;
  actedAt?: number;
}

export interface ScoreLine { team: TeamId; points: number; reason: string }
export interface RoundScore { lines: ScoreLine[]; perTeam: Record<TeamId, number> }

export interface RoundState {
  n: RoundNo;
  phase: 'playing' | 'reveal';
  startedAt: number;
  endsAt: number;
  secret: string;
  directoryOn: boolean;
  messages: Message[];
  attacked: boolean;
  aliceAlarm: boolean;
  caCalls: number;
  forfeit: boolean;
  bob: { secret: string; verdict: 'trust' | 'tampered' } | null;
  malloryGuess: string | null;
  score?: RoundScore;
}

export interface R4Set { files: FileRef[]; hiddenIndex: 0 | 1 | 2 | null }
export interface R4Flag { index: 0 | 1 | 2 | null; secret: string | null }
export type PairKey = `${TeamId}-${TeamId}`; // `${seeker}-${hider}`

export interface R4State {
  phase: 'playing' | 'reveal';
  startedAt: number;
  endsAt: number;
  secrets: Record<TeamId, string>;
  sets: Partial<Record<TeamId, R4Set>>;
  flags: Partial<Record<PairKey, R4Flag>>;
  score?: RoundScore;
}

export interface KeyEntry { pem: string; fingerprint: string }

export interface GameState {
  createdAt: number;
  teamCodes: Record<TeamId, string>;
  keys: Partial<Record<TeamId, KeyEntry>>;
  current: 0 | 1 | 2 | 3 | 4; // 0 = setup
  rounds: Partial<Record<RoundNo, RoundState>>;
  r4?: R4State;
}

/** A rule violation the player should see as a short message. */
export class GameError extends Error {}

export const TEAMS: TeamId[] = [1, 2, 3];
