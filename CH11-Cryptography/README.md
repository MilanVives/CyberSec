# Chapter 11 — Cryptography

A team game played on a small website. Students run the cryptography themselves with `openssl`
on Windows (Git Bash), macOS or Linux. Nothing needs installing beyond Git Bash on Windows.

## Lab

- [**Lab 1 — Alice, Bob & Mallory**](Lab1_Alice_Bob_Mallory.md) — 60 min, three teams of any
  size. Printable worksheet with a one-page cheat sheet: [PDF](Lab1_Alice_Bob_Mallory.pdf)
  (rebuild with `./build_lab1.sh`; teacher notes in the git-ignored `labsolutions/` tree)
  - **Round 1** — integrity: a plain hash can be recomputed by Mallory; a signature cannot be faked
  - **Round 2** — confidentiality: AES with a password, and how to get the password to Bob safely
  - **Round 3** — key exchange: Mallory swaps a public key; Alice checks it with the CA
  - **Round 4** — steganography: hide a secret in an image and find the other teams' secrets

## Files

| File | Purpose |
|---|---|
| `relay-game/` | The website (Cloudflare Worker + Durable Object): team page, teacher console, projector board. See its [README](relay-game/README.md) to run, deploy and test it |
| `build_lab1.sh` | Renders the worksheet (and the teacher notes, if present) to A4 PDF (needs pandoc + Chrome) |
| `privpubkeyencrypt.sh` | The lecture's RSA encrypt/sign demo with `openssl` |
