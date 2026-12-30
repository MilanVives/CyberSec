# Git Bash installeren op Windows

**Doe dit thuis, vóór de les.** Het duurt ongeveer 5 minuten. Git Bash is een terminal waarin alle commando's
van het spel *Alice, Bob & Mallory* werken. `openssl` zit er al in.

## Stap 1: installeren

1. Ga naar <https://git-scm.com/download/win> en download de installer voor Windows.
2. Open het gedownloade bestand.
3. Klik telkens op **Next** en daarna op **Install**. Je hoeft niets te veranderen.

Liever met een commando? Open PowerShell en typ:

```
winget install --id Git.Git -e --source winget
```

## Stap 2: controleren

1. Open het **Startmenu**, typ `Git Bash` en open het programma.
2. Typ dit commando en druk op Enter:

```
openssl version
```

Zie je een versienummer, bijvoorbeeld `OpenSSL 3.x.x`? Dan ben je klaar voor de les.

## Stap 3: je map voor het spel

```
mkdir -p ~/ch11
cd ~/ch11
explorer .
```

Het laatste commando opent de map in Verkenner. Sleep tijdens het spel al je downloads naar deze map.
Heb je Git Bash gesloten? Typ dan opnieuw `cd ~/ch11`.

## Zo werkt Git Bash

| Ik wil... | Zo doe je het |
|---|---|
| plakken | rechtermuisknop → **Paste**, of **Shift+Insert** (Ctrl+V werkt meestal niet) |
| kopiëren | selecteer de tekst, dan rechtermuisknop → **Copy**, of **Ctrl+Insert** |
| een commando stoppen | **Ctrl+C** |
| zien welke bestanden er zijn | `ls` |
| een vorig commando terughalen | pijltje omhoog |

## Het lukt niet?

| Probleem | Oplossing |
|---|---|
| `command not found` | Kijk of je in **Git Bash** zit, niet in PowerShell of Opdrachtprompt. Controleer ook op typfouten. |
| `No such file or directory` | Je zit in de verkeerde map. Typ `cd ~/ch11` en dan `ls`. |
| De installatie wordt geblokkeerd | Je hebt misschien geen rechten op deze laptop. Zeg het vóór de les aan je leerkracht. |
