# Relay game: Alice, Bob & Mallory

The website for [CH11 Lab 1](../Lab1_Alice_Bob_Mallory.md). Three teams take turns as Alice,
Bob and Mallory. Every message between Alice and Bob passes through Mallory, who can forward
it, change it, swap a public key in it, or inject a fake one. Students do the cryptography
themselves with `openssl` in their own terminal. The site only relays the messages and keeps
the score.

| Page | Who | What |
|---|---|---|
| `/` | students | join with a team code, then play the team's role for the current round |
| `/teacher.html` | teacher | new game and team codes, start/end/forfeit rounds, Key Directory on/off, live view |
| `/board.html` | projector | round title, countdown, team scores, the reveal after each round, final ranking |

## Running a class

Lesson content (timing, expected plays, debrief, model answers) is in the teacher notes:
`labsolutions/CH11-Cryptography/Lab1_Teacher_Notes.md`, which is git-ignored and stays on your laptop.

**Before class**
1. Open `https://crypto.vives.live/teacher.html`, enter the teacher key, press **Open the console**.
2. Press **New game** → **Yes, start a new game**. The table shows the three **team codes**: write
   them on the whiteboard.
3. Press **Open the projector board** and put that tab on the projector.

**In class**
1. Each student opens `https://crypto.vives.live` and types their team's code.
2. **Setup:** each team makes a key pair and registers the public key. The console shows the
   key's fingerprint per team, or **no key yet**.
3. When all three teams have a key, press **Start round 1**.
4. A round ends when Bob submits, after 8 minutes, or when you press **End this round now**. The
   reveal then appears on the board and on every student's screen.
5. Press **Start round 2**, **3**, **4**. Starting a round scores one that is still running. A
   round that was played cannot be started again (use **New game** to start over).
6. After round 4 the board shows the final ranking.

**Other controls**
- **Key Directory: on/off**: off by default in round 3, on in the other rounds.
- **Forfeit this round**: a secret went outside the site, so Alice's and Bob's teams get 0 and
  Mallory's team gets +4.
- **Live view**: the secret, every message and what Mallory did to it.

**Next group:** press **New game**. It wipes the scores and files and makes new codes, and
students with an old code are sent back to the join screen.

## Run it on your laptop

```bash
npm install
echo "TEACHER_KEY=$(openssl rand -hex 16)" > .dev.vars && cat .dev.vars   # note the key
npm run dev                          # http://localhost:8787
```

The server refuses any teacher key shorter than 16 characters, and the example `change-me`.
This repository is public, so a fixed key would be known to every student. To let students on
the same Wi-Fi join your laptop, run `npx wrangler dev --ip 0.0.0.0` and give them
`http://<your-laptop-ip>:8787`.

## Deploy to Cloudflare

You need a Cloudflare account (the free plan is enough).

```bash
npx wrangler login
npx wrangler secret put TEACHER_KEY  # paste a long random key, e.g. from: openssl rand -hex 16
npm run deploy                       # live at https://crypto.vives.live (and the workers.dev address)
```

The game state lives in one Durable Object. **New game** in the teacher console wipes it,
including every uploaded file. There is one game at a time.

## Classroom checklist

- **A week before:** open the deployed URL on a student laptop on the campus Wi-Fi. If
  `workers.dev` is blocked, use the laptop mode above or the Teams fallback in the worksheet.
- **Print** the worksheet (`../Lab1_Alice_Bob_Mallory.pdf`): one per student, because it
  contains the cheat sheet.
- **Before class:** open `/teacher.html`, press **New game**, and write the three team codes on
  the board. Open the projector board from the console.
- Seat each team in its own corner of the room.
- Keep the Teams fallback ready (worksheet appendix): same rounds, same scoresheet.

## Test

```bash
npm test                                   # type checks + unit tests (rotation, PEM, scoring, game engine)
npm run dev &                              # then, in another terminal:
TEACHER_KEY=$(sed -n 's/^TEACHER_KEY=//p' .dev.vars) ./scripts/smoke.sh   # plays rounds 1-3 with real openssl
```

`npm run images` regenerates the nine stock images in `public/img/` for round 4. The output is
always the same.
