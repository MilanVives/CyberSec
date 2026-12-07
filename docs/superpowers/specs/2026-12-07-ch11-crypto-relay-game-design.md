# CH11 Lab 1 — "Alice, Bob & Mallory" crypto relay game · Design

**Date:** 2026-12-07 · **Status:** ready for approval
**Chapter:** CEH All-in-One, Chapter 11 — *Cryptography* (deck `Ch11_Cryptography_Story.pptx`)

## 1. Intent and the why

A 60-minute hands-on lab for the end of Chapter 11, played by the whole class as
**three competing teams** (team size does not matter; the usual group is about 9).
The deck tells cryptography as a story: Alice sends Bob a contract, Mallory sits on the
wire, and each problem (changed content, readable content, key sharing, fake public key,
hidden existence) unlocks a tool (hash, signature, symmetric, asymmetric, PKI,
steganography). The lab lets students **play that story for real**: they run actual
crypto commands in their own terminal, send the results through a channel Mallory
controls, and earn points when they picked the right tool for the challenge, or lose
them when Mallory exploits a wrong or weak choice.

The game element comes from Mallory's *simulated* powers (read, tamper, swap a public
key) meeting *real* cryptography: a swapped key really decrypts on Mallory's side; a
re-hashed file really passes a plain hash check; a real signature really fails on a
tampered file.

The deck already contains in-lecture mini games (Caesar shift, "Whose key?",
"Name that attack") and a Wooclap quiz. This lab must not repeat those; its value is
*doing* the crypto end-to-end under an adversary.

## 2. Goals, non-goals, anti-goals

**Goals**
- Every student runs real hashing, symmetric encryption, RSA encrypt/sign/verify and a
  steganography step at least once.
- Every team plays Alice, Bob and Mallory once each (role rotation), so the per-team
  ranking is fair.
- Students experience *why* each tool is needed: the obvious tool fails against Mallory
  in the round that motivates the next tool (same arc as the deck).
- Scoring and the per-team leaderboard run automatically, so the teacher supervises
  instead of refereeing.

**Non-goals**
- No real cryptanalysis / brute forcing. "Cracking" is never required; Mallory wins only
  through the communicating teams' mistakes.
- No accounts, logins or persistent student data. No grading integration (Ans) in v1.
- Not a general-purpose chat app.

**Anti-goals (failure even if it technically works)**
- Students spend the hour fighting tool installation instead of playing.
- The site does the crypto for them (it must only relay and judge; all crypto happens
  in the student's terminal).
- A round can be "won" by sneaking keys face to face or via another app — the rules
  and the scoring must make the relay the only channel that counts.
- Idle students: inside a team everyone runs the commands on their own laptop; the
  team submits once.

## 3. Constraints

- **60 minutes** total, including setup and debrief.
- **One game, three teams** (Team 1, 2, 3) of any size; roles rotate each round so each
  team plays each role once. Works for any attendance from 3 students up.
- Student laptops: **Windows (Git Bash, which ships `openssl`)**, **macOS (Terminal,
  LibreSSL/OpenSSL)**, Kali/Linux. Commands on the cheat sheet must work unchanged on
  all three. macOS LibreSSL differences (e.g. `-pbkdf2` support) must be tested.
- No installs beyond Git Bash on Windows. Steganography uses a method that needs no
  extra tool (see §6.5).
- Must follow the repo's lab format: markdown worksheet + PDF built by a script, README
  in the chapter folder, teacher notes in git-ignored `labsolutions/`.
- Must keep working on the classroom network; a fallback must exist if the site is down.

## 4. Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| **Teams, Mallory as human courier** — A may only DM C, who forwards (or edits) to B | Zero build; but rules unenforced, tampering is manual file editing, teacher scores by hand | **Kept as fallback** (same rounds, same scoresheet) |
| **Relay website** — one room, three teams; every message lands in Mallory's inbox with Forward / Tamper / Swap-key buttons; Bob submits result; site scores | Real MITM with one-button attacks, enforced rules, auto leaderboard; but real software to build and test, network dependency | **Chosen** |
| **Paper + teacher as the wire** | Least interactive, slow, teacher busy relaying | Dropped |

## 5. Lab structure (60 min)

| Time | Block |
|---|---|
| 0–8 | Setup: form teams, open site, join with team code, check `openssl version`, generate the team RSA keypair (Round 0) |
| 8–18 | Round 1 — Integrity |
| 18–28 | Round 2 — Confidentiality |
| 28–40 | Round 3 — Key exchange & authenticity (the key-swap round) |
| 40–50 | Round 4 — Steganography |
| 50–60 | Leaderboard reveal + debrief: map each round to the deck problem |

**Teams and roles (teacher decision):** three teams compete; the ranking is per team.
Roles rotate so each team plays each role once:

| | Team 1 | Team 2 | Team 3 |
|---|---|---|---|
| Round 1 — Integrity | Alice | Bob | Mallory |
| Round 2 — Confidentiality | Mallory | Alice | Bob |
| Round 3 — Key swap / CA | Bob | Mallory | Alice |
| Round 4 — Steganography | all teams at once (see §6.4) | | |

Inside a team every student runs the commands on their own laptop (that is where the
learning happens), but the team acts on the site as one: any member can send, act or
submit, and a final submit locks the team's answer for the round.

**Channel rule (teacher decision):** enforced by rules and seating only, no mechanism
in the site. Each team sits in its own corner of the room. Any secret, key, password or
fingerprint passed between the Alice and Bob teams outside the site (spoken, shown on a
screen, another app) forfeits the round (0 points for both, Mallory's team gets the
"not caught" points). Talking *inside* a team is fine. The worksheet and the first
briefing screen state this rule.

Each round = briefing (1 min, on the site) → play (~7 min) → auto-score + reveal of
what Mallory did (~2 min).

## 6. The game

### 6.1 Roles (each played by a whole team)
- **Alice (A):** receives a *secret* from the site (a short contract clause, e.g.
  "Price: €48 000, delivery 14 March"), protects it with the tools of her choice,
  sends the result over the relay.
- **Mallory (C):** sees everything that passes, can **Forward**, **Tamper** (edit the
  payload before forwarding), **Swap key** (replace a public key in transit with
  the Mallory team's own team public key, one button; the team decrypts with its own
  private key), or **Drop+Inject**
  (send her own message pretending to be Alice). Submits a guess of the secret if she
  thinks she read it.
- **Bob (B):** receives only what Mallory let through, runs the commands to recover the
  secret, and submits: recovered secret + verdict (**Trust it** / **Tampering
  detected**).

Messages can travel **both ways** (Bob → Alice, e.g. sending his public key), and
every message, in either direction, passes Mallory.

### 6.2 What the site knows (so it can score)
Alice's secret is issued by the site, so the site knows the true plaintext. Each round
ends when Bob submits (or the timer runs out). The site compares:
- Bob's recovered secret vs the true secret,
- Bob's verdict vs whether Mallory tampered/swapped/injected,
- Mallory's guess vs the true secret.

### 6.3 Scoring (per team, per round)
Every point goes to a team. In Rounds 1–3 the **Alice team and the Bob team both
receive** the "A+B" points (they win or lose together that round), and the **Mallory
team** receives the "C" points. Because each team plays every role once, the totals
after Round 3 are a fair per-team ranking; Round 4 adds the final shake-up. The
projector shows the per-team leaderboard and, per round, "Alice & Bob vs Mallory".

**Events the site records per round** (this is the data model the scoring engine needs):
- `attacked` — Mallory pressed **Tamper** (payload changed), **Swap key**, or **Inject** on
  any message this round. A plain **Forward** is not an attack.
- `bob_secret_ok` — Bob's submitted secret matches the true secret (normalised: trim,
  case-insensitive, collapse whitespace).
- `bob_verdict` — Trust it / Tampering detected.
- `alice_alarm` — Alice pressed **Mallory detected** (abort), available in every round,
  meant for Round 3 after "Call the CA" shows a mismatching fingerprint.
- `mallory_guess_ok` — Mallory's guess matches the true secret.
- `ca_calls` — number of "Call the CA" presses (Round 3).

**Rounds 1–3 table**

| Outcome | A+B | C |
|---|---|---|
| Bob's secret correct **and** his verdict correct | +3 | |
| `attacked` and (Bob says Tampering detected **or** Alice raised the alarm) | +3 | |
| `attacked` and nobody on A/B side caught it | | +4 |
| Mallory's guess correct (she read it) — not scored in Round 1 | | +3 |
| False alarm (not attacked, but Bob/Alice said tampered) | −1 | |
| Each "Call the CA" press (Round 3) | −1 | |

"Verdict correct" means *Trust it* when not attacked and *Tampering detected* when
attacked; when attacked, Bob need not recover the true secret to earn the catch.
Round 3's perfect MITM (swap → decrypt → re-encrypt to Bob → forward) counts as
`attacked`: Bob cannot detect it, only Alice can (via "Call the CA" + alarm) — that is
the lesson.

**Round 4 table** (replaces the above; every team is hider and seeker at once):
- Per other team's set: correct flag (including "none" when nothing was hidden) →
  seeker +2; if the seeker also submits the hidden secret correctly → seeker +2 more.
- For each opposing team that flags the hider wrongly → hider +2.
- The hider's choice of image (or none) is declared to the site on upload and trusted;
  the reveal shows it, so a false declaration is visible to everyone.

*No separate "weak tool" points:* weak choices are punished by the game itself (a plain
hash gets re-hashed, a password in clear gets read), so the site never inspects payloads.
Exact numbers are tunable by the builder as long as "being caught" always costs Mallory
nothing and "being fooled" always costs A+B.

### 6.4 Rounds

Each round's brief states **the objective** and **which of Mallory's powers are
active**. Earlier rounds are *designed so the obvious tool can fail* — same arc as the
deck (Problem 2: "Mallory just re-hashes").

**Round 0 — setup (not scored).** Each team generates one **team RSA keypair**
(`openssl genrsa` / `openssl rsa -pubout`; every member may run it, the team picks one
and shares the private key inside the team) and uploads the public key to the **Key
Directory** (the site's stand-in for a CA): read-only, shows a short fingerprint
(SHA-256 of the PEM). It is the only place Mallory cannot touch — but it is introduced
as "the CA" only in Round 3. The Mallory team's directory key is also the key the
**Swap key** button inserts.

**Round 1 — "Did it arrive unchanged?" (Integrity).** Secret is *not* confidential this
round (Mallory may read it freely; no points for reading). Objective: Bob must correctly
decide whether the contract was changed. Mallory powers: Tamper.
Expected play: the Alice team sends text + `sha256sum`. Smart Mallory edits the text **and
re-hashes** → Bob trusts it → Mallory scores. The reveal shows the lesson; teams that
signed (`openssl dgst -sha256 -sign`) and had Bob verify against Alice's key from the
Key Directory win. (Teacher hint on the briefing slide: "the Key Directory can't be
touched by Mallory".)

**Round 2 — "Mallory can't read it" (Confidentiality).** Objective: Bob gets the secret,
Mallory doesn't. Mallory powers: read, Tamper.
Expected play: AES with a password (`openssl enc -aes-256-cbc -pbkdf2 -a`). The password
has to reach Bob — over the relay, so Mallory reads it and decrypts. Winning play: encrypt
the AES password (or the secret) with **Bob's public key from the Key Directory**.
Mallory then scores nothing.

**Round 3 — "Which public key is really Bob's?" (Key exchange + PKI).** The Key
Directory is **switched off** this round (the "no CA" world): Bob must send his public
key to Alice over the relay. Mallory powers: read, Tamper, **Swap key**.
Expected play: naive Alice encrypts to Mallory's swapped key → Mallory decrypts with her
private key, reads, re-encrypts to Bob's real key and forwards (perfect MITM, Bob trusts
it). Winning play: Bob and Alice compare the **key fingerprint** out-of-band — allowed
*only* via the site's "Call the CA" button, which reveals Bob's true fingerprint to Alice
at a cost of −1 point (models paying a CA / verifying a certificate). Debrief ties this
to the certificate chain demo from the lecture.

**Round 4 — "Nobody should know a secret was sent" (Steganography, all teams at
once).** Every team gets its own secret and the same pool of stock images. Each team
picks three images, hides its secret in at most one (or none), uploads **all three**
(so the modified one cannot be spotted by origin) and declares its choice to the site.
Meanwhile each team plays Mallory on the other two teams' sets: download, inspect,
flag one image or "none", and try to extract the secret. No relay/tamper this round.
Method (no install): append data to a JPEG/PNG after its end marker
(`cat cat.jpg secret.txt > cat2.jpg`), extract with `tail -c <n>` or `strings`.
Detection tools are exactly the deck's: file size, `strings`, `xxd | tail`.
Counter-play: encrypt the hidden payload first (so `strings` shows gibberish and the
seeker cannot score the extraction bonus) and choose images of similar size.

### 6.5 Cheat sheet (one A4 page, part of the worksheet)
Grouped by goal, not by tool: *fingerprint* (`sha256sum` / `shasum -a 256` on macOS),
*sign & verify* (`openssl dgst -sha256 -sign/-verify`), *lock with a password*
(`openssl enc -aes-256-cbc -pbkdf2 -a -e/-d`), *lock for one person*
(`openssl pkeyutl -encrypt -pubin` / `-decrypt`), *key fingerprint*, *hide in an image*
(`cat`, `tail -c`, `strings`, `ls -l`), plus *how to copy binary as text*
(`base64` / `-a` flag). Built from the existing `CH11-Cryptography/privpubkeyencrypt.sh`.
RSA `pkeyutl` can only encrypt short data (<~200 bytes) — the cheat sheet says so, which
is itself a nudge toward hybrid encryption.

## 7. The site

### 7.1 Screens
- **Teacher console:** create session → 3 team codes; live status; start / end round;
  toggle Key Directory; projector **per-team leaderboard** and **round reveal**
  (timeline of what Mallory did to each message).
- **Join:** team code + first name → the page shows the team's role for the current
  round (rotation) and updates when the round changes. Several members of one team
  may be logged in at once; they see the same team view.
- **Round 4 view:** upload three images + declare choice; the other teams' sets
  to download; flag + extracted-secret boxes.
- **Alice / Bob view:** the round brief, the secret (Alice), a text box + file upload to
  send, incoming messages, Key Directory, (Bob) submit result + verdict.
- **Mallory view:** inbox of in-transit messages with Forward / Tamper (edit box) /
  Swap key / Inject; guess-the-secret box.

### 7.2 Messages
Text payloads (base64/PEM, up to ~64 KB) and file payloads (Round 4 images; stock
images are kept ≤ 300 KB so three uploads stay small). Messages are held until Mallory acts; a configurable auto-forward timeout
(default 60 s) prevents a stuck game.

### 7.3 Tech
**Builder's call**, with these constraints: one public URL reachable from the classroom
network, near-live updates by **polling every 2 s (no WebSocket dependency)**, state per session that survives
a page reload, no student accounts. Suggested: Cloudflare Worker + one Durable Object
per session, static front end, no framework required. Lives in
`CH11-Cryptography/relay-game/` with a README covering deploy and a local run mode
(`npm run dev` on the teacher laptop on the same Wi-Fi as a fallback host).
The teacher deploys to their own Cloudflare account. Pre-lab checklist in the teacher
notes: open the URL from a student device on campus Wi-Fi the week before.

## 8. Deliverables in the repo

```
CH11-Cryptography/
  README.md                          lab index (same style as CH10)
  Lab1_Alice_Bob_Mallory.md          worksheet: rules, rounds, cheat sheet, fallback rules, reflection Qs
  Lab1_Alice_Bob_Mallory.pdf         rendered
  build_lab1.sh                      pandoc + Chrome → PDF (copy CH10 pattern)
  privpubkeyencrypt.sh               existing, kept
  relay-game/                        the site
labsolutions/CH11-Cryptography/
  Lab1_teacher_notes.md              timing, expected plays per round, debrief script, model answers
```
Top-level `README.md` gets a Chapter 11 entry.

### Fallback (Teams courier mode)
Same rounds and scoring. One Teams group chat per team pair: Alice-team↔Mallory-team and
Mallory-team↔Bob-team (recreated as roles rotate); the Mallory team relays by
forwarding or editing. Key Directory = a teacher-owned
Teams post with fingerprints. Scoring on a printed scoresheet in the worksheet appendix.

## 9. Reflection questions (worksheet, end)
Short, one per round: which tool won, which failed, and which deck problem it maps to;
plus "Where in real life is the Key Directory?" (CA / certificate store / eID).

## 10. Left to the builder
- Hosting tech and front-end stack (within §7.3).
- Exact point values (within the rule in §6.3).
- The secrets pool and stock images (synthetic, no real names/brands).
- Visual design of the site and projector view.
- Whether binary payloads travel as uploads or always as base64 text (cheat sheet must
  match whatever is chosen).

## 11. Decided by the teacher
- Option 2 (relay website) with the Teams courier mode as fallback.
- Real crypto commands in the student's own terminal, from a cheat sheet.
- Three competing teams, ranking per team, roles rotating per the table in §5,
  Round 4 played by all teams at once.
- Channel rule enforced by seating and rules only.

## 12. Calls made by Claude (not yet confirmed by the teacher)
- Both the Alice and Bob teams receive the "A+B" points in Rounds 1–3.
- Round order and the "obvious tool fails first" arc.
- Key Directory as the CA stand-in, off in Round 3, with a paid "Call the CA" button.
- Steganography by file-append (no install) rather than LSB tools.
- Git Bash as the Windows requirement.
- Scoring events and tables in §6.3 (Swap key counts as an attack; Alice gets a
  "Mallory detected" alarm; no weak-tool points; Round 4 own table, Tamper off).
- Round 4: three images uploaded per team, hidden-image choice declared and trusted,
  extraction bonus; small stock images.
- One team RSA keypair per team; the Mallory team's directory key is the swap key.
- Polling instead of WebSockets; teacher deploys to own Cloudflare account.
