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

## Run it on your laptop

```bash
npm install
cp .dev.vars.example .dev.vars      # TEACHER_KEY=change-me: works only from this laptop
npm run dev                          # http://localhost:8787
```

To let students on the same Wi-Fi join your laptop, first set a real key, because `change-me` is
public and the server refuses it from any other machine:

```bash
echo "TEACHER_KEY=$(openssl rand -hex 16)" > .dev.vars && cat .dev.vars   # note the key
npx wrangler dev --ip 0.0.0.0        # students open http://<your-laptop-ip>:8787
```

## Deploy to Cloudflare

You need a Cloudflare account (the free plan is enough).

```bash
npx wrangler login
npx wrangler secret put TEACHER_KEY  # paste a long random key, e.g. from: openssl rand -hex 16
npm run deploy                       # prints https://crypto-relay-game.<your-subdomain>.workers.dev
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
TEACHER_KEY=change-me ./scripts/smoke.sh   # plays rounds 1-3 with real openssl against the API
```

`npm run images` regenerates the nine stock images in `public/img/` for round 4. The output is
always the same.
