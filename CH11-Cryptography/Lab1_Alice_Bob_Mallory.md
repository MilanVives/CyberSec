# Lab 1 — Alice, Bob & Mallory

**Book:** CEH All-in-One, Chapter 11 — *Cryptography* · **Duration:** 60 min
**Team:** one of three teams · **Hand in:** this worksheet, with the Reflection filled in

In the lesson, Alice sent Bob a contract while Mallory sat on the wire. Now you play that
story yourselves. The class splits into **three teams**, and in each round one team is Alice,
one is Bob and one is Mallory. Every message between Alice and Bob goes through Mallory first:
she can read it, change it, swap a key in it, or send a fake one. You protect your messages with
**real cryptography**: the `openssl` commands on the cheat sheet, run in your own terminal. The
team with the most points after four rounds wins.

**Name:** ______________________ · **Team:** ____

| Block | What happens | Time |
|---|---|---|
| Setup | Join the site, make your team's key pair, register the public key | 8 min |
| 🟢 Round 1 | Did it arrive unchanged? | 10 min |
| 🟡 Round 2 | Mallory can't read it | 10 min |
| 🔴 Round 3 | Which public key is really Bob's? | 12 min |
| 🖼️ Round 4 | Nobody should know a secret was sent (all teams at once) | 10 min |
| Debrief | Scores, what really happened, the Reflection | 10 min |

> **The one rule.** Alice and Bob may only reach each other **through the website**. Saying a
> password out loud, showing your screen to the other team, or using another app **forfeits
> the round**: Alice's and Bob's teams get 0 and Mallory's team gets 4 points.
> Each team sits in its own corner. Talking *inside* your team is fine, and so is sharing your
> team's private key with your teammates.

> **Everyone types.** Run the commands on your own laptop: that is where you learn. Your team
> acts on the website together, so one click counts for the whole team.

---

## How the game works

**Who plays what.** Every team plays each role once:

| | Team 1 | Team 2 | Team 3 |
|---|---|---|---|
| Round 1 | Alice | Bob | Mallory |
| Round 2 | Mallory | Alice | Bob |
| Round 3 | Bob | Mallory | Alice |
| Round 4 | everyone hides, everyone searches | | |

**On the website** (your teacher gives you the address and your team code):

- **Alice** sees the secret and sends text and files to Bob.
- **Bob** sends text and files to Alice. To end the round, he submits the secret he recovered,
  plus his verdict: **Trust it** or **Tampering detected**.
- **Mallory** sees every message before it arrives. She can **forward** it, **change** it,
  **swap the key** in it for her own team's public key, or **inject** a fake message. A message
  she ignores is forwarded unchanged after 60 seconds (2 minutes in round 3). She can also enter a **guess** of the secret.
- The **Key Directory** shows every team's public key. Mallory cannot touch it.

**Points**

| What happened | Alice's and Bob's teams | Mallory's team |
|---|---|---|
| Bob recovers the secret and his verdict is right | +3 each | |
| Mallory attacked and Bob (or Alice) caught it | +3 each | |
| Mallory attacked and nobody noticed | | +4 |
| Mallory's guess is the secret (not in round 1) | | +3 |
| False alarm: nothing was changed, but someone said it was | −1 each | |

Round 4 has its own points (see the round).

---

## Before you start (5 min, can be done at home)

1. **A terminal with `openssl`:**
   - **Windows:** install **Git for Windows** (<https://git-scm.com/download/win>) and use **Git Bash**.
   - **macOS:** the Terminal app. `openssl` is already there.
   - **Linux / Kali:** any terminal.
2. Check it: `openssl version` prints a version number.
3. Make a folder for this lab and work in it: `mkdir ch11 && cd ch11`

---

## The rounds

### Setup — your team's key pair

Make one key pair per team. Register the **public** key on the website (Setup screen). Share
the **private** key only inside your team, and never paste it on the website.

### 🟢 Round 1 — Did it arrive unchanged?

**Alice** sends Bob the contract. **Goal:** Bob decides correctly whether it was changed on the
way. The contract is not secret in this round. **Mallory** may read and change messages.

### 🟡 Round 2 — Mallory can't read it

**Goal:** Bob gets the secret and Mallory does not. **Mallory** may read and change messages.

### 🔴 Round 3 — Which public key is really Bob's?

**The Key Directory is offline**, so keys travel over the wire like everything else.
**Goal:** Bob gets the secret and Mallory does not. **Mallory** may read, change and **swap
keys**. Alice has two extra buttons: **Call the CA** shows the fingerprint of Bob's real key
(it costs 1 point each time), and **Mallory detected!** raises the alarm.

### 🖼️ Round 4 — Nobody should know a secret was sent

All teams play at once, and each team gets its own secret. Download three images from the
website and hide your secret in **at most one** of them (or in none). Upload all three and say
where the secret is. Then search the other teams' images.

| What happened | Points |
|---|---|
| You flag the right image of another team, or "none" when nothing was hidden | +2 |
| …and you also extract their secret | +2 more |
| Another team flags your images wrongly | +2 for you |

---

<div style="break-before: page"></div>

## Cheat sheet

Work in your `ch11` folder and replace the file names with your own. Lines starting with `#` are
notes, not commands. On macOS, `shasum -a 256 file` gives the same hash as `openssl dgst -sha256 file`.

**Files and copied text**
```
printf 'Price: EUR 48 000\n' > msg.txt     # write a message to a file
cat msg.txt                                # show a file
cat > received.txt                         # paste text from the website, Enter, then Ctrl+D
```

**Your team's key pair (Setup).** To send or register a public key, run `cat team_pub.pem` and paste all of it.
```
openssl genrsa -out team_priv.pem 2048
openssl rsa -in team_priv.pem -pubout -out team_pub.pem
```

**Fingerprint: the SHA-256 hash of a file or of a public key**
```
openssl dgst -sha256 msg.txt
openssl dgst -sha256 bob_pub.pem           # compare with the Key Directory or the CA
tr -d '\r' < team_pub.pem | openssl dgst -sha256   # Windows: if your own key does not match the site
```

**Sign and verify.** Send **both** `msg.txt` and `msg.sig` as files.
```
openssl dgst -sha256 -sign team_priv.pem -out msg.sig msg.txt
openssl dgst -sha256 -verify alice_pub.pem -signature msg.sig msg.txt   # Verified OK?
```

**Lock with a password** (symmetric, AES-256). `-a` makes the output text you can paste.
```
openssl enc -aes-256-cbc -pbkdf2 -a -in msg.txt -out msg.enc -pass pass:Tulip-42
openssl enc -d -aes-256-cbc -pbkdf2 -a -in msg.enc -pass pass:Tulip-42
```

**Lock for one person** (asymmetric, RSA). Anyone can lock with the public key; only the owner of
the private key can unlock. RSA locks only **short** data (about 200 bytes), such as a sentence or a password.
```
openssl pkeyutl -encrypt -pubin -inkey bob_pub.pem -in msg.txt -out msg.bin
openssl pkeyutl -decrypt -inkey team_priv.pem -in msg.bin
```

**Binary file to text and back** (to paste it instead of sending the file)
```
openssl base64 -in msg.bin -out msg.b64
openssl base64 -d -in msg.b64 -out msg.bin
```

**Hide data in an image** (steganography by appending: the image still opens normally)
```
cat stock-03.png secret.txt > holiday.png
tail -c 60 holiday.png                     # read the last 60 bytes
xxd holiday.png | tail -4                  # the last bytes in hex
ls -l *.png                                # compare file sizes
```

<div style="break-before: page"></div>

## Reflection

Answer after the debrief.

**1.** In round 1, which method let Mallory change the contract without Bob noticing, and why
did it fail? Which method stopped her?

<div class="answer"></div>

**2.** In round 2, the secret itself can be locked with a password. What was the hard part,
and how do you solve it?

<div class="answer"></div>

**3.** In round 3, explain in your own words how Mallory could read the secret while Bob still
received it correctly. Why could Bob not notice, and what did Alice need to check?

<div class="answer"></div>

**4.** In round 4, how did teams find hidden secrets, and how did teams make them harder to find?

<div class="answer"></div>

**5.** In the game, the Key Directory and "Call the CA" were the only things Mallory could not
touch. What plays that role in real life when your browser opens `https://www.vives.be`, or
when you sign a document with your eID?

<div class="answer"></div>

---

## Appendix A — If the website is down: Teams mode

Same rounds, same points, same cheat sheet. Your teacher plays the Key Directory.

- Each team makes a **Teams group chat** with the teacher in it.
- Per round there are two chats: **Alice's team ↔ Mallory's team** and **Mallory's team ↔
  Bob's team**. Alice never posts to Bob directly.
- Mallory's team **forwards** each message to Bob's chat, changed or unchanged, and may post
  fake messages.
- **Key Directory:** at setup, every team posts its public key in one teacher-owned post. In
  round 3 the teacher hides it, and "Call the CA" means asking the teacher for Bob's
  fingerprint (−1 point).
- Bob writes his recovered secret and verdict on the scoresheet below and shows it to the teacher.

## Appendix B — Scoresheet (Teams mode)

| Round | Team 1 | Team 2 | Team 3 | Notes |
|---|---|---|---|---|
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |
| 4 | | | | |
| **Total** | | | | |
