# Chapter 10 — Trojans and Other Attacks

Defender-side lab: no real malware, no hardware, works on Windows, macOS and Linux.

## Lab

- [**Lab 1 — Catching Trojans and Floods**](Lab1_Catching_Trojans_and_Floods.md) — 60 min,
  teams of 2. Printable worksheet: [PDF](Lab1_Catching_Trojans_and_Floods.pdf)
  (rebuild with `./build_lab1.sh`; teacher notes in the git-ignored `labsolutions/` tree)
  - 🟢 **A** — hash files and look them up on VirusTotal (hash search only, EICAR test hash)
  - 🟡 **B** — run a YARA rule and change its condition to see false positives/negatives
  - 🔴 **C** — find a SYN flood and trojan C2 beaconing in a capture with Wireshark

## Files

| File | Purpose |
|---|---|
| `samples/` | 5 plain-text files, 2 imitate trojan contents (C2 domain, Run key, keylogger), 3 are clean |
| `rules/trojan_hunter.yar` | Starting YARA rule (`2 of them`) |
| `office_incident.pcap` | Synthetic 10-min office capture: SYN flood on `10.10.10.80` + beaconing from `10.10.10.23` |
| `make_capture.py` | Regenerates the capture (fixed seed; only RFC 1918/5737 addresses and `.example` domains) |
| `build_lab1.sh` | Renders the worksheet (and teacher notes) to A4 PDF (needs pandoc + Chrome) |
