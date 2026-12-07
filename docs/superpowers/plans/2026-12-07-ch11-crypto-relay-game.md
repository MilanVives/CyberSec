# CH11 Lab 1 — Alice, Bob & Mallory Relay Game · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Chapter 11 crypto lab: a relay website where three teams rotate through Alice, Bob and Mallory while running real `openssl` commands, plus the worksheet/cheat sheet, teacher notes and fallback rules.

**Architecture:** One Cloudflare Worker serving static pages from `public/` and a JSON API. All game state lives in **one** SQLite-backed Durable Object (`Game`, `idFromName("game")`; one game at a time, "New game" resets it). Game rules are pure TypeScript modules (`rotation`, `pem`, `scoring`, `game`) tested with Vitest in Node; the Durable Object is a thin persistence + HTTP wrapper. Front end is vanilla HTML/JS that polls every 2 s.

**Tech Stack:** TypeScript, Cloudflare Workers + Durable Objects (wrangler 4), Vitest, vanilla HTML/CSS/JS, Node 24 for scripts; pandoc + headless Chrome for the PDF (same as CH10).

**Spec:** `docs/superpowers/specs/2026-12-07-ch11-crypto-relay-game-design.md` — read it first; this plan argues from it.

## Global Constraints

- Location: everything for the site under `CH11-Cryptography/relay-game/`; worksheet and build script in `CH11-Cryptography/`; teacher notes in `labsolutions/CH11-Cryptography/` (git-ignored — create, never commit).
- Work on branch `ch11-crypto-relay-game`; one commit per task.
- The site **never performs the students' crypto** (no encrypt/decrypt/sign/verify of payloads). It only relays, swaps PEM blocks, hashes PEMs for fingerprints, and judges.
- Teams: `TeamId = 1 | 2 | 3`. Rotation (spec §5): R1 T1=alice T2=bob T3=mallory · R2 T1=mallory T2=alice T3=bob · R3 T1=bob T2=mallory T3=alice · R4 all teams at once.
- Timings: round length `ROUND_MS = 8 * 60_000`; auto-forward `AUTO_FORWARD_MS = 60_000`; poll interval 2000 ms; no WebSockets.
- Limits: message text ≤ 64 KiB; ≤ 3 files per message; file ≤ 300 KiB (`413` above); stock images ≤ 300 KiB.
- Key Directory: on in R1, R2, R4; off in R3 by default; teacher can toggle.
- Fingerprint = lowercase hex SHA-256 of the PEM **normalised** (CRLF→LF, trim, one trailing `\n`) — must equal `openssl dgst -sha256 pub.pem` / `shasum -a 256 pub.pem` on a file `openssl rsa -pubout` wrote. Display the first 16 hex chars grouped in 4s.
- Secret matching: normalise by trim, lowercase, collapse whitespace runs to one space.
- Scoring values exactly as spec §6.3 (R1–3 table, R4 table). A+B points go to **both** the Alice team and the Bob team.
- Teacher auth: Worker secret `TEACHER_KEY`, sent as header `X-Teacher-Key`. Team auth: random 6-char team code (alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`), passed as `?code=`.
- All example data synthetic: no real names, brands or domains (use `.example`).
- Cheat-sheet commands must run unchanged on Git Bash (Windows), macOS LibreSSL 3.3 (`/usr/bin/openssl`) and Linux OpenSSL 3. Already verified on LibreSSL 3.3.6: `genrsa`, `rsa -pubout`, `enc -aes-256-cbc -pbkdf2 -a`, `pkeyutl -encrypt/-decrypt`, `dgst -sha256 -sign/-verify`, `shasum -a 256`.

## Review Focus

1. **A PEM pasted from Windows (CRLF) or without a final newline** → the site's fingerprint still equals `openssl dgst -sha256` of the student's file. Test in Task 2.
2. **Two members of one team act at the same moment** (two Bob submits; forward and tamper on the same message) → the second is rejected with an error, nothing is scored twice. Test in Task 4.
3. **Mallory never touches a message** → it is auto-forwarded after 60 s and does **not** count as an attack. Test in Task 4.
4. **Swap key on a message with no public key, or before the Mallory team registered one** → clear error, message stays in transit, `attacked` unchanged. Test in Task 4.
5. **The timer runs out with no Bob submission, or a Round 4 seeker never flags** → scored deterministically: an uncaught attack gives Mallory +4; a missing flag counts as a wrong flag (hider +2). Tests in Tasks 3 and 4.

---

## File Structure

```
CH11-Cryptography/
  README.md                         Task 9  chapter index (CH10 style)
  Lab1_Alice_Bob_Mallory.md         Task 9  worksheet + cheat sheet + Teams fallback + scoresheet
  Lab1_Alice_Bob_Mallory.pdf        Task 9  rendered
  build_lab1.sh                     Task 9  copy of CH10 script, new names
  privpubkeyencrypt.sh              existing, untouched
  relay-game/
    package.json  tsconfig.json  wrangler.jsonc  vitest.config.ts  .gitignore   Task 1
    README.md                       Task 8  run, deploy, classroom checklist
    src/types.ts                    Task 1  all shared types
    src/rotation.ts                 Task 1  roleOf / teamWithRole
    src/secrets.ts                  Task 1  synthetic secret pool + pickSecrets
    src/pem.ts                      Task 2  normalise, fingerprint, find/replace public keys
    src/scoring.ts                  Task 3  scoreRound / scoreR4 / totals
    src/game.ts                     Task 4  state transitions + views (pure)
    src/game-do.ts                  Task 5  Durable Object: storage, files, dispatch
    src/worker.ts                   Task 5  routing, auth, static assets
    test/*.test.ts                  Tasks 1–4
    scripts/smoke.sh                Task 5  curl playthrough against wrangler dev
    scripts/make-images.mjs         Task 6  deterministic stock PNGs
    public/img/stock-01..09.png     Task 6
    public/index.html team.js style.css       Task 7
    public/teacher.html teacher.js board.html Task 8
README.md                           Task 9  top-level Chapter 11 entry
labsolutions/CH11-Cryptography/Lab1_Teacher_Notes.md   Task 10 (not committed)
```

---

### Task 1: Scaffold, types, rotation, secrets

**Files:**
- Create: `CH11-Cryptography/relay-game/{package.json,tsconfig.json,wrangler.jsonc,vitest.config.ts,.gitignore}`
- Create: `src/types.ts`, `src/rotation.ts`, `src/secrets.ts`
- Test: `test/rotation.test.ts`

**Interfaces:**
- Produces (`src/types.ts`):
  ```ts
  export type TeamId = 1 | 2 | 3;
  export type Role = 'alice' | 'bob' | 'mallory';
  export type RoundNo = 1 | 2 | 3;               // relay rounds
  export interface FileRef { id: string; name: string; size: number }
  export interface Payload { text: string; files: FileRef[] }
  export type MalloryAction = 'forward' | 'tamper' | 'swap' | 'auto' | 'inject';
  export interface Message {
    id: string; from: 'alice' | 'bob'; to: 'alice' | 'bob';
    sent: Payload; delivered?: Payload;            // delivered = what the recipient got
    status: 'in-transit' | 'delivered';
    sentAt: number; action?: MalloryAction; actedAt?: number;
  }
  export interface RoundState {
    n: RoundNo; phase: 'playing' | 'reveal'; startedAt: number; endsAt: number;
    secret: string; directoryOn: boolean; messages: Message[];
    attacked: boolean; aliceAlarm: boolean; caCalls: number; forfeit: boolean;
    bob: { secret: string; verdict: 'trust' | 'tampered' } | null;
    malloryGuess: string | null; score?: RoundScore;
  }
  export interface R4Set { files: FileRef[]; hiddenIndex: 0 | 1 | 2 | null }
  export interface R4Flag { index: 0 | 1 | 2 | null; secret: string | null }
  export interface R4State {
    phase: 'playing' | 'reveal'; startedAt: number; endsAt: number;
    secrets: Record<TeamId, string>;
    sets: Partial<Record<TeamId, R4Set>>;
    flags: Partial<Record<`${TeamId}-${TeamId}`, R4Flag>>;  // key `${seeker}-${hider}`
    score?: RoundScore;
  }
  export interface ScoreLine { team: TeamId; points: number; reason: string }
  export interface RoundScore { lines: ScoreLine[]; perTeam: Record<TeamId, number> }
  export interface KeyEntry { pem: string; fingerprint: string }
  export interface GameState {
    createdAt: number; teamCodes: Record<TeamId, string>;
    keys: Partial<Record<TeamId, KeyEntry>>;
    current: 0 | 1 | 2 | 3 | 4;                    // 0 = setup
    rounds: Partial<Record<RoundNo, RoundState>>; r4?: R4State;
  }
  export class GameError extends Error {}           // user-facing rule violations
  ```
- Produces: `roleOf(team: TeamId, round: RoundNo): Role`, `teamWithRole(role: Role, round: RoundNo): TeamId` in `src/rotation.ts`.
- Produces: `SECRETS: string[]` (≥ 12 synthetic contract clauses, e.g. `"Price: EUR 48 000, delivery 14 March"`) and `pickSecrets(n: number, rand: () => number): string[]` (n distinct) in `src/secrets.ts`.

- [ ] **Step 1: Create the branch** — `git switch -c ch11-crypto-relay-game`.
- [ ] **Step 2: Scaffold.** `package.json` (private, `"type": "module"`, scripts `dev: wrangler dev`, `deploy: wrangler deploy`, `test: vitest run`, `images: node scripts/make-images.mjs`; devDeps `wrangler@^4`, `typescript`, `vitest`, `@cloudflare/workers-types`). `wrangler.jsonc`:
  ```jsonc
  { "name": "crypto-relay-game", "main": "src/worker.ts", "compatibility_date": "2026-12-01",
    "assets": { "directory": "./public", "binding": "ASSETS" },
    "durable_objects": { "bindings": [{ "name": "GAME", "class_name": "Game" }] },
    "migrations": [{ "tag": "v1", "new_sqlite_classes": ["Game"] }] }
  ```
  `.gitignore`: `node_modules/ .wrangler/ .dev.vars`. Run `npm install`.
- [ ] **Step 3: Write failing test `test/rotation.test.ts`:**
  ```ts
  test('rotation table', () => {
    expect([1,2,3].map(t => roleOf(t as TeamId, 1))).toEqual(['alice','bob','mallory']);
    expect([1,2,3].map(t => roleOf(t as TeamId, 2))).toEqual(['mallory','alice','bob']);
    expect([1,2,3].map(t => roleOf(t as TeamId, 3))).toEqual(['bob','mallory','alice']);
  });
  test('each team plays each role once', () => { for (const t of [1,2,3] as TeamId[])
    expect(new Set([1,2,3].map(r => roleOf(t, r as RoundNo))).size).toBe(3); });
  test('teamWithRole inverts roleOf', () => { expect(teamWithRole('mallory', 2)).toBe(1); });
  test('pickSecrets distinct', () => { expect(new Set(pickSecrets(4, Math.random)).size).toBe(4); });
  ```
- [ ] **Step 4:** `npx vitest run` → FAIL (modules missing).
- [ ] **Step 5:** Write `types.ts`, `rotation.ts`, `secrets.ts`.
- [ ] **Step 6:** `npx vitest run` → PASS; `npx tsc --noEmit` → no errors.
- [ ] **Step 7: Commit** — `git add CH11-Cryptography/relay-game && git commit -m "CH11 relay game: scaffold, types, rotation, secrets"`.

### Task 2: PEM utilities

**Files:** Create `src/pem.ts`; Test `test/pem.test.ts`.

**Interfaces:**
- Produces: `normalizePem(pem: string): string`; `fingerprint(pem: string): Promise<string>` (full 64-hex, via `crypto.subtle.digest`); `shortFp(fp: string): string` (`"3aa6 d254 fea5 46ac"`); `isPublicKeyPem(s: string): boolean`; `replacePublicKeys(text: string, replacement: string): { text: string; count: number }` (regex over `-----BEGIN PUBLIC KEY-----[\s\S]+?-----END PUBLIC KEY-----`).

- [ ] **Step 1: Write failing tests.** Fixture: generate once with `openssl genrsa 2048 | openssl rsa -pubout > test/fixtures/pub.pem` and record `openssl dgst -sha256 test/fixtures/pub.pem` into `test/fixtures/pub.sha256`.
  ```ts
  test('fingerprint equals openssl dgst of the file', ...)          // fingerprint(file) === recorded hex
  test('CRLF and missing trailing newline give the same fingerprint', ...) // Review Focus 1
  test('surrounding whitespace ignored', ...)                        // '\n  ' + pem + '  ' same fp
  test('shortFp groups first 16 hex in 4s', ...)
  test('replacePublicKeys swaps every block and counts', ...)        // 2 blocks in text → count 2
  test('replacePublicKeys leaves text without keys unchanged', ...)  // count 0
  test('isPublicKeyPem rejects a PRIVATE KEY block', ...)
  ```
- [ ] **Step 2:** `npx vitest run test/pem.test.ts` → FAIL.
- [ ] **Step 3:** Implement `src/pem.ts`.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** — `CH11 relay game: PEM normalisation and fingerprints`.

### Task 3: Scoring

**Files:** Create `src/scoring.ts`; Test `test/scoring.test.ts`.

**Interfaces:**
- Consumes: types, `roleOf`/`teamWithRole`.
- Produces: `sameSecret(a: string | null, b: string): boolean` (spec normalisation); `scoreRound(r: RoundState): RoundScore`; `scoreR4(r4: R4State): RoundScore`; `totals(g: GameState): Record<TeamId, number>` (sum of stored `score.perTeam`).
- Rules (spec §6.3), A+B lines emitted once for each of the Alice team and the Bob team:
  - not forfeit and not attacked: Bob secret ok **and** verdict `trust` → A+B +3; verdict `tampered` or `aliceAlarm` → A+B −1 (false alarm, once).
  - attacked: Bob secret ok **and** verdict `tampered` → A+B +3; (verdict `tampered` **or** `aliceAlarm`) → A+B +3; neither → C +4.
  - `malloryGuess` matches secret and `n !== 1` → C +3.
  - each `caCalls` → A+B −1.
  - `forfeit` → A+B lines all dropped; C +4 (plus guess points still count).
  - `bob === null` (timer ran out) → no recovery/verdict points; uncaught attack → C +4.
  - R4, for each ordered pair seeker≠hider: hider's `hiddenIndex`; flag missing or `flag.index !== hiddenIndex` → hider +2; else seeker +2, and if `hiddenIndex !== null && sameSecret(flag.secret, secrets[hider])` → seeker +2. A hider with no uploaded set earns nothing and its seekers score nothing for it.

- [ ] **Step 1: Write failing tests** (build `RoundState` with a helper `round(overrides)`; R2 so Alice=T2, Bob=T3, Mallory=T1):
  ```ts
  test('clean delivery: both A and B teams +3', ...)          // perTeam {1:0,2:3,3:3}
  test('uncaught tamper: Mallory +4', ...)                    // attacked, bob trust → {1:4,2:0,3:0}
  test('caught by Bob: A+B +3 (+3 more if secret also ok)', ...)
  test('caught by Alice alarm only (R3 MITM): A+B +3', ...)
  test('false alarm: A+B -1', ...)
  test('Mallory read it: +3, but not in round 1', ...)
  test('two CA calls: A+B -2', ...)
  test('forfeit: A+B 0, Mallory +4', ...)
  test('timer ran out, attacked, no Bob submit: Mallory +4', ...)   // Review Focus 5
  test('secret match ignores case, spaces, newline', ...)            // sameSecret(' price:  EUR 48 000\n', 'Price: EUR 48 000')
  test('R4: correct flag +2, plus extraction +2', ...)
  test('R4: "none" is a correct flag when nothing hidden', ...)
  test('R4: missing flag counts as wrong flag → hider +2', ...)      // Review Focus 5
  test('totals sums stored round scores', ...)
  ```
- [ ] **Step 2:** → FAIL. **Step 3:** implement. **Step 4:** → PASS.
- [ ] **Step 5: Commit** — `CH11 relay game: scoring`.

### Task 4: Game engine (pure state transitions + views)

**Files:** Create `src/game.ts`; Test `test/game.test.ts`.

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces (`type IdFn = () => string`; all mutate and return the passed `GameState`, throw `GameError` with a short English message on a rule violation; `now: number` is always injected; `rand: () => number` injected where randomness is used):
  ```ts
  newGame(now, rand): GameState                               // codes, current 0
  teamByCode(g, code): TeamId | null
  registerKey(g, team, pem): Promise<GameState>               // rejects non-public-key PEM; allowed anytime
  startRound(g, n: 1|2|3|4, now, rand): GameState              // teacher; secret(s) picked, endsAt = now+ROUND_MS, directoryOn = n !== 3
  setDirectory(g, on: boolean): GameState                     // teacher, current relay round
  send(g, team, payload, now, idFn): GameState                // alice/bob of current round; to = the other role
  mallory(g, team, msgId, act: {type:'forward'} | {type:'tamper', payload: Payload} | {type:'swap'}, now): GameState
  inject(g, team, to: 'alice'|'bob', payload, now, idFn): GameState  // delivered immediately, from = the other role, attacked = true
  bobSubmit(g, team, secret, verdict): GameState              // once; then endRound
  aliceAlarm(g, team): GameState
  callCA(g, team): string                                     // alice only, round 3 only; returns Bob team's shortFp; caCalls++
  malloryGuess(g, team, guess): GameState                     // last guess wins, only while playing
  forfeit(g): GameState                                        // teacher
  r4Upload(g, team, files: [FileRef, FileRef, FileRef], hiddenIndex: 0|1|2|null): GameState  // once per team
  r4Flag(g, seeker, hider, index, secret): GameState            // overwrite allowed while playing; seeker≠hider; hider set must exist
  tick(g, now): GameState                                      // auto-forward in-transit msgs older than AUTO_FORWARD_MS (action 'auto'); end round when now ≥ endsAt
  endRound(g): GameState                                        // phase 'reveal', score stored
  teamView(g, team, now): TeamView                              // redacted, see below
  teacherView(g, now): GameState & { totals: Record<TeamId, number> }
  ```
  `TeamView` (export the interface): `{ team, round: g.current, role: Role | 'all', phase, endsAt, secret?: string /* alice, or own R4 secret */, messages: ViewMessage[], directory: {team, fp}[] /* empty when off; own key always */, ownKey?: KeyEntry, caFingerprint?: string, totals, reveal?: RoundState | R4State /* only in phase reveal */, r4?: { mySet?, otherSets: {team, files}[], myFlags } }`.
  Visibility: alice/bob see messages they sent (`sent` payload, status shown as "sent") and messages delivered to them (`delivered` payload only, no `action`); mallory sees every message with `sent`, `status`, `action`. Nobody but the teacher sees `attacked`, other teams' secrets, or R4 `hiddenIndex` before reveal.
- Rules to enforce: actions only in phase `playing` and for the acting team's role; `mallory` only on `in-transit` messages (Review Focus 2); `tamper` sets `attacked` only if the payload differs from `sent` (text compare + file id list compare); `swap` replaces every public-key PEM block in the message **text** with the Mallory team's registered key (`replacePublicKeys`); it requires ≥ 1 block and a registered Mallory-team key, else `GameError` and nothing changes (Review Focus 4). Public keys always travel as pasted text (the cheat sheet says `cat team_pub.pem` and paste), so the engine never reads file contents. `inject` is Mallory's "Drop+Inject" from spec §6.1 together with `tamper` (a tamper may replace the whole payload).

- [ ] **Step 1: Write failing tests** (fake `now`, deterministic `rand`, `idFn` counter):
  ```ts
  test('round 2 roles: T2 sends, T1 sees it in transit, T3 sees nothing yet', ...)
  test('forward delivers unchanged; not an attack', ...)
  test('tamper with identical payload is not an attack', ...)
  test('tamper with changed text is an attack and Bob sees only the new text', ...)
  test('swap replaces the public key with the Mallory team key', ...)
  test('swap with no key in message → GameError, still in transit, attacked false', ...)   // RF4
  test('swap before Mallory team registered a key → GameError', ...)                      // RF4
  test('second mallory action on same message → GameError', ...)                         // RF2
  test('second bobSubmit → GameError; score computed once', ...)                          // RF2
  test('tick after 60 s auto-forwards, action auto, attacked false', ...)                 // RF3
  test('tick at endsAt ends the round with bob null', ...)                                // RF5
  test('round 3: directory off by default; callCA returns Bob team short fp', ...)
  test('callCA by non-alice or outside round 3 → GameError', ...)
  test('teamView never leaks attacked/secret to bob or mallory before reveal', ...)
  test('r4: flags on own set rejected; flag on missing set rejected', ...)
  test('r4 view hides hiddenIndex of other teams until reveal', ...)
  ```
- [ ] **Step 2:** → FAIL. **Step 3:** implement `src/game.ts`. **Step 4:** `npx vitest run` → all PASS; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** — `CH11 relay game: game engine`.

### Task 5: Durable Object, Worker API, smoke test

**Files:** Create `src/game-do.ts`, `src/worker.ts`, `scripts/smoke.sh`, `.dev.vars.example` (`TEACHER_KEY=change-me`).

**Interfaces:**
- Consumes: everything in `game.ts`.
- Produces HTTP API (JSON in/out, errors `{error}` with 400 for `GameError`, 401 bad code/key, 413 too big):
  | Method & path | Who | Body / result |
  |---|---|---|
  | `POST /api/teacher/new` | teacher | → `{teamCodes}` (resets state and deletes all stored files) |
  | `POST /api/teacher/round` | teacher | `{n}` |
  | `POST /api/teacher/end` · `/forfeit` · `/directory` `{on}` | teacher | |
  | `GET /api/teacher/state` | teacher | `teacherView` |
  | `GET /api/state?code=` | team | `teamView` |
  | `POST /api/action?code=` | team | `{type: 'registerKey'|'send'|'mallory'|'inject'|'bobSubmit'|'alarm'|'callCA'|'guess'|'r4Upload'|'r4Flag', ...}` → `teamView` (+ `{fingerprint}` for callCA) |
  | `POST /api/upload?code=` | team | raw body, header `X-Filename` → `FileRef` (≤ 300 KiB) |
  | `GET /api/file/:id?code=` | team/teacher | bytes, `Content-Disposition: attachment; filename=…` |
  | `GET /api/stock/:name` | anyone | served from assets (`/img/…`) |
- DO: state in `ctx.storage` key `state`; files at `file:<id>` as `ArrayBuffer` plus `filemeta:<id>`; every request runs `tick(g, Date.now())` before handling and persists after. File access rule: a team may download a file only if it appears in a message/set that team can see in its `teamView`, or in the reveal.
- Worker: routes `/api/*` to the single DO (`env.GAME.idFromName("game")`), everything else to `env.ASSETS`.

- [ ] **Step 1: Write `scripts/smoke.sh`** (bash + curl + jq + openssl, against `http://localhost:8787`, `TEACHER_KEY` from env): new game → three codes; all three teams register real keys made with `openssl genrsa`; start round 2; T2 (Alice) uploads `openssl pkeyutl -encrypt` output for T3's key and sends it; T1 (Mallory) forwards; T3 downloads, decrypts with `openssl pkeyutl -decrypt`, submits secret with verdict `trust`; assert teacher state shows round 2 `perTeam` `{1:0,2:3,3:3}`. Second scenario in round 3: Mallory `swap`s Bob's key, assert Alice's delivered message contains the Mallory team key. Script exits non-zero on the first failed assertion and prints `SMOKE OK` at the end.
- [ ] **Step 2:** `cp .dev.vars.example .dev.vars && npx wrangler dev &` then `./scripts/smoke.sh` → FAIL (no routes).
- [ ] **Step 3:** Implement `game-do.ts` and `worker.ts`.
- [ ] **Step 4:** `./scripts/smoke.sh` → `SMOKE OK`; also `curl -s -o /dev/null -w '%{http_code}' -X POST --data-binary @<(head -c 400000 /dev/urandom) 'localhost:8787/api/upload?code=…'` → `413`.
- [ ] **Step 5: Commit** — `CH11 relay game: Durable Object, API and smoke test`.

### Task 6: Stock images

**Files:** Create `scripts/make-images.mjs`, `public/img/stock-01.png … stock-09.png`.

**Interfaces:** Produces 9 PNGs under `public/img/`, listed in `public/img/index.json` as `[{name, size}]` (used by the R4 view).

- [ ] **Step 1:** Write `make-images.mjs` with no dependencies (`node:zlib` + hand-written PNG chunks with CRC32), seeded generator: abstract patterns (gradients, stripes, noise, circles), sizes chosen so file sizes spread between ~20 KiB and ~280 KiB, with at least three pairs within 5 % of each other (so careful Alices can hide well).
- [ ] **Step 2:** `npm run images` → 9 files; verify `ls -l public/img` all < 300 KiB and `file public/img/*.png` reports PNG.
- [ ] **Step 3: Verify the hiding method on one image:** `cat public/img/stock-01.png <(echo 'Price: EUR 48 000') > /tmp/x.png && tail -c 18 /tmp/x.png && open /tmp/x.png` → secret printed, image still opens. Also verify with `/usr/bin/strings`.
- [ ] **Step 4: Commit** — `CH11 relay game: stock images for round 4`.

### Task 7: Team page

**Files:** Create `public/index.html`, `public/team.js`, `public/style.css`.

**Interfaces:** Consumes the Task 5 API only. Code stored in `localStorage` (`relay.code`) so a reload keeps the team; `?code=` in the URL also works.

Screens (render from `teamView` every 2 s; never re-render a textarea the user is typing in):
- **Join:** team code box.
- **Header (always):** team number, current role in large type with colour (Alice blue, Bob green, Mallory red), round title + objective (copy from spec §6.4 headlines), countdown to `endsAt`, team totals.
- **Setup (round 0):** paste-your-public-key box → shows own short fingerprint and the hint `compare with: openssl dgst -sha256 team_pub.pem`.
- **Alice/Bob:** secret card (Alice); send box (text + up to 3 files); message list with download links; Key Directory panel (or "The Key Directory is offline this round"); Round 3 Alice: **Call the CA (−1 point)** button showing the returned fingerprint, and **Mallory detected!** button (both with a confirm-in-page, no `alert()`); Bob: submit form (secret + Trust it / Tampering detected).
- **Mallory:** in-transit inbox, each with countdown to auto-forward and buttons Forward / Tamper (opens editable text + file replace) / Swap key; Inject form (to Alice or Bob); download links for every file; guess box.
- **Round 4:** pick 3 images from `/img/index.json` (download links), upload three modified/unmodified files + choose "secret is in image 1/2/3/none"; other teams' sets with download links, flag selector + extracted-secret box per team.
- **Reveal:** the round's message timeline (original vs delivered side by side, Mallory's action), the score lines, totals.

- [ ] **Step 1:** Build the page against `wrangler dev`.
- [ ] **Step 2: Verify in a browser** (Chrome DevTools MCP or by hand) with three tabs, one per team code: play round 1 (send text+hash, Mallory tampers, Bob trusts → reveal shows Mallory +4), confirm countdown, reload keeps team, no console errors.
- [ ] **Step 3: Commit** — `CH11 relay game: team page`.

### Task 8: Teacher console, projector board, README

**Files:** Create `public/teacher.html`, `public/teacher.js`, `public/board.html`, `relay-game/README.md`.

**Interfaces:** Teacher key entered once, stored in `sessionStorage`; `board.html` reads the key from `location.hash` (`board.html#key=…`) and polls `GET /api/teacher/state`.

- Console: New game (shows the three team codes big, with a confirm-in-page warning that it wipes the game); per team: role this round, key registered ✓/✗, members are not tracked; Start round 1/2/3/4, End round, Forfeit round, Key Directory on/off; live list of messages and Mallory actions; current scores.
- Board (projector, large type): during play — round title, countdown, per-team totals; during reveal — the round timeline and score lines; after round 4 — final ranking 1st/2nd/3rd.
- README: `npm install`, local run (`.dev.vars`, `npm run dev`, open from other laptops via `wrangler dev --ip 0.0.0.0`), deploy (`npx wrangler secret put TEACHER_KEY`, `npm run deploy`), classroom checklist (open the URL from a student device on campus Wi-Fi a week before; print the worksheet; have the Teams fallback ready), and how to run `npm test` / `scripts/smoke.sh`.

- [ ] **Step 1:** Build console + board.
- [ ] **Step 2: Verify in a browser:** full rehearsal with three team tabs + teacher + board: setup keys, rounds 1–4 with the expected plays from spec §6.4 (including an R3 swap caught via Call the CA), final ranking correct against hand-computed totals.
- [ ] **Step 3: Commit** — `CH11 relay game: teacher console, board and README`.

### Task 9: Worksheet, cheat sheet, build script, READMEs

**Files:** Create `CH11-Cryptography/Lab1_Alice_Bob_Mallory.md`, `CH11-Cryptography/build_lab1.sh` (copy of CH10's with new names and title "Lab 1 — Alice, Bob & Mallory"), `CH11-Cryptography/Lab1_Alice_Bob_Mallory.pdf`, `CH11-Cryptography/README.md`; Modify top-level `README.md` (add a Chapter 11 section after Chapter 10, same style).

Worksheet contents (CH10 tone and layout: header line with book/duration/team, story intro, time table, safety/rules box):
1. Story + how the game works (teams, rotation table, channel rule incl. forfeit, how points work — spec §6.3 in plain words).
2. **Before you start:** Git Bash on Windows (link), `openssl version` check, make a folder `ch11`.
3. **Round briefs 0–4** — objective and Mallory's powers only; **no** hints at the winning play.
4. **Cheat sheet** (one page, grouped by goal per spec §6.5; "send a public key: `cat team_pub.pem`, paste it as text"), every command copy-pasteable, using files `msg.txt`, `team_priv.pem`, `team_pub.pem`, `bob_pub.pem`, `msg.sig`, `msg.enc`; note that `pkeyutl` encrypts at most ~200 bytes; macOS note `shasum -a 256` for `sha256sum`.
5. **Reflection** — one question per round + "Where in real life is the Key Directory?", with `<div class="answer"></div>` boxes.
6. **Appendix — Teams fallback** rules (spec §8) and a printable scoresheet table (rounds × teams).

- [ ] **Step 1: Test every cheat-sheet command** in a scratch folder with both `/usr/bin/openssl` (LibreSSL) and `/opt/homebrew/bin/openssl`, as one script; all succeed and decrypt/verify back to the original.
- [ ] **Step 2:** Write the worksheet and READMEs.
- [ ] **Step 3:** `./build_lab1.sh` → PDF; open it and check the cheat sheet fits one page and no table breaks across pages.
- [ ] **Step 4: Commit** — `CH11: add Lab 1 — Alice, Bob & Mallory (relay game, worksheet, cheat sheet)`.

### Task 10: Teacher notes (not committed)

**Files:** Create `labsolutions/CH11-Cryptography/Lab1_Teacher_Notes.md` (git-ignored); `build_lab1.sh` already renders it if present.

Contents: minute-by-minute timing (spec §5); how to form the teams and seat them in corners; per round the expected naive play, what a smart Mallory does, the winning play with exact commands, and the debrief link to the deck slide (Problem 1–5, side quest); what to do if the site fails (switch to the appendix Teams mode, same round); a debrief script for the last 10 minutes.

- [ ] **Step 1:** Write the notes; run `./build_lab1.sh` → teacher PDF appears next to the notes.
- [ ] **Step 2:** `git status` shows nothing under `labsolutions/` (ignored). No commit.
