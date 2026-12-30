# Alice, Bob & Mallory: zo speel je het spel

**Site:** <https://crypto.vives.live> · **Teamcode:** ______________ · **Mijn team:** ______

## Het spel in het kort

- **Alice** wil een geheime zin (*the secret*) aan **Bob** bezorgen.
- **Mallory** zit ertussen. Elk bericht komt eerst bij haar. Ze mag het lezen, veranderen of vervalsen.
- **Bob** beslist op het einde: **Trust it** (niets veranderd) of **Tampering detected** (er is geknoeid).

| | Team 1 | Team 2 | Team 3 |
|---|---|---|---|
| Ronde 1 | Alice | Bob | Mallory |
| Ronde 2 | Mallory | Alice | Bob |
| Ronde 3 | Bob | Mallory | Alice |
| Ronde 4 | iedereen | iedereen | iedereen |

**Wanneer stopt een ronde?** Als Bob zijn antwoord indient, na 8 minuten, of als de leerkracht stopt.
Een vals bericht ontdekken stopt de ronde **niet**. Bob antwoordt maar **één keer**, over de **hele** ronde:
is er **minstens één** bericht veranderd of vervalst, dan is het antwoord **Tampering detected**.

| Punten | Alice en Bob (elk) | Mallory |
|---|---|---|
| Geheim **en** oordeel zijn juist | +3 | |
| Aanval, en Bob of Alice merkt het | +3 | |
| Aanval, en niemand merkt het | | +4 |
| Geheim geraden (niet in ronde 1) | | +3 |
| Vals alarm: er was niets veranderd | −1 | |

> **De gouden regel.** Alice en Bob praten **alleen via de website**. Iets roepen, je scherm tonen
> of een andere app gebruiken? Dan krijgen Alice en Bob 0 punten en Mallory 4.

## Tips voor iedereen

1. **Stuur weinig berichten.** Zeg geen "hallo". Mallory kan ook dat veranderen, en dat telt als aanval.
2. **Stuur bestanden**, geen geplakte tekst. Eén spatie of Enter te veel geeft al een andere controle.
3. **Werk in één map** (`ch11`). Verplaats elke download naar die map. Heet een bestand `msg (1).txt`? Hernoem het.
4. **Eén sleutelpaar per team.** De laptop met `team_priv.pem` ondertekent en opent berichten.
5. **Verdeel het werk:** één typt de commando's, één bedient de website, één leest mee en controleert.

## Start: maak jullie sleutels

Open Git Bash (Windows) of Terminal (Mac/Linux) en typ regel per regel:

```
mkdir -p ~/ch11 && cd ~/ch11
openssl genrsa -out team_priv.pem 2048
openssl rsa -in team_priv.pem -pubout -out team_pub.pem
cat team_pub.pem
```

Kopieer alles van `-----BEGIN PUBLIC KEY-----` tot en met `-----END PUBLIC KEY-----`, plak het op de site en klik
**Register our public key**.

- `team_pub.pem` (publiek) is een **open hangslot**. Iedereen mag het hebben.
- `team_priv.pem` (privé) is het **enige sleuteltje** van dat slot. Deel het **nooit** buiten je team.

<div style="break-before: page"></div>

## 🟢 Ronde 1: is het bericht veranderd?

*Het geheim mag gelezen worden. Bob moet wel weten of het echt is. Oplossing: een **handtekening**.*

**Alice (team 1).** Zet jouw geheim tussen de aanhalingstekens:

```
printf 'Prijs: EUR 48 000\n' > msg.txt
openssl dgst -sha256 -sign team_priv.pem -out msg.sig msg.txt
```

Stuur `msg.txt` **en** `msg.sig` samen, in één bericht.

**Bob (team 2).** Download beide bestanden. Download bij **Key Directory** ook de sleutel van team 1.

```
openssl dgst -sha256 -verify team1_pub.pem -signature msg.sig msg.txt
cat msg.txt
```

- `Verified OK` → typ het geheim over en kies **Trust it**
- `Verification failure` → kies **Tampering detected**. (Extra regels met `error` zijn normaal.)

**Mallory (team 3).** Klik **Change it** en verander de prijs (is het een bestand, vervang het dan door `vals.txt`). Stuurt Alice enkel een *hash* mee?
Maak dan zelf een nieuwe hash van jouw versie, en Bob merkt niets:

```
printf 'Prijs: EUR 84 000\n' > vals.txt
openssl dgst -sha256 vals.txt
```

> **Tip.** Een hash kan iedereen maken. Een handtekening kan alleen Alice maken.

## 🟡 Ronde 2: Mallory mag het niet lezen

*Oplossing: Alice sluit het bericht met het **hangslot van Bob** (zijn publieke sleutel).*

**Alice (team 2).** Download bij **Key Directory** de sleutel van team 3 (Bob).

```
printf 'Prijs: EUR 48 000\n' > msg.txt
openssl pkeyutl -encrypt -pubin -inkey team3_pub.pem -in msg.txt -out msg.bin
openssl dgst -sha256 -sign team_priv.pem -out msg.sig msg.bin
```

Stuur `msg.bin` **en** `msg.sig`. Stuur **nooit** `msg.txt`!

**Bob (team 3).** Download beide bestanden en de sleutel van team 2 (Alice). Controleer eerst, open daarna:

```
openssl dgst -sha256 -verify team2_pub.pem -signature msg.sig msg.bin
openssl pkeyutl -decrypt -inkey team_priv.pem -in msg.bin
```

**Mallory (team 1).** Stuurt Alice een wachtwoord of leesbare tekst? Lees mee en vul het geheim in bij **Your guess**.
Is alles versleuteld maar is er **geen** handtekening? Maak een vals bericht voor Bob en vervang het bestand via **Change it**:

```
printf 'Prijs: EUR 1\n' > vals.txt
openssl pkeyutl -encrypt -pubin -inkey team3_pub.pem -in vals.txt -out msg.bin
```

> **Tip.** Versleutel altijd met de sleutel van de **ontvanger**, niet met die van jezelf.

## Het lukt niet?

| Probleem | Oplossing |
|---|---|
| `No such file` / `Can't open` | Je zit in de verkeerde map. Typ `ls`: staat het bestand erbij? |
| De terminal wacht en doet niets | Druk op Ctrl+C en typ het commando opnieuw |
| Bob ziet rare tekens of een fout bij het openen | Verkeerde sleutel gebruikt, of Mallory heeft geknoeid |

<div style="break-before: page"></div>

## 🔴 Ronde 3: is dit wel de sleutel van Bob?

*De Key Directory is uit. Bob moet zijn sleutel via Mallory sturen, en zij kan hem omwisselen.*

**Stap 1, Bob (team 1).** Typ `cat team_pub.pem`, plak alles in het vak **Text** en verstuur.

**Stap 2, Alice (team 3).** Bewaar de sleutel die je kreeg. Typ het eerste commando, plak de sleutel, druk Enter en dan
Ctrl+D. Vraag daarna de vingerafdruk (*fingerprint*):

```
cat > bob_pub.pem
openssl pkey -pubin -in bob_pub.pem | tr -d '\r' | openssl dgst -sha256
```

**Stap 3, Alice.** Klik **Call the CA** (−1 punt) en vergelijk de **eerste 16 tekens**:

| Jouw vingerafdruk | De CA zegt | Wat doe je? |
|---|---|---|
| `2c96ef78e2050f59…` | `2c96 ef78 e205 0f59` | Gelijk: versleutel en verstuur (stap 4) |
| `092dc729eefefa16…` | `2c96 ef78 e205 0f59` | Verschillend: klik **Mallory detected!** en stuur het geheim **niet** |

**Stap 4, alleen als het gelijk is.** Alice maakt `msg.bin` en stuurt het. Bob opent het:

```
printf 'Prijs: EUR 48 000\n' > msg.txt                                               # Alice
openssl pkeyutl -encrypt -pubin -inkey bob_pub.pem -in msg.txt -out msg.bin          # Alice
openssl pkeyutl -decrypt -inkey team_priv.pem -in msg.bin                            # Bob
```

**Mallory (team 2).** Je hebt 2 minuten per bericht.

1. Bewaar eerst de **echte** sleutel van Bob als `bob_pub.pem` (zoals Alice in stap 2). Klik dan **Swap the key**.
2. Alice stuurt `msg.bin`. Download het, open het met **jouw** sleutel en sluit het opnieuw voor Bob:

```
openssl pkeyutl -decrypt -inkey team_priv.pem -in msg.bin -out gelezen.txt
cat gelezen.txt
openssl pkeyutl -encrypt -pubin -inkey bob_pub.pem -in gelezen.txt -out nieuw.bin
```

3. Klik **Change it**, kies `nieuw.bin` en vul het geheim in bij **Your guess**.

> **Tip voor Alice.** Eerst controleren, dan pas versturen. Bob kan de wissel zelf niet zien!

## 🖼️ Ronde 4: verstop je geheim in een foto

*Alle teams spelen tegelijk. Elk team heeft een eigen geheim.*

**Verstoppen.** Download drie foto's van de site. Plak je geheim achter **één** foto:

```
printf 'Prijs: EUR 48 000\n' > geheim.txt
cat stock-03.png geheim.txt > foto2.png
```

Upload de drie foto's en duid aan waar het geheim zit (of *None*). Dit kan maar **één keer**.

**Zoeken.** Download de foto's van de andere teams en bekijk het einde van elke foto:

```
tail -c 60 foto2.png
```

Rare tekens zijn normaal. Zie je een leesbare zin? Duid die foto aan, typ de zin over en klik **Save our flag**.

| Punten | |
|---|---|
| Juiste foto aangeduid (of terecht *None*) | +2 |
| Ook het geheim gevonden | +2 extra |
| Een ander team vindt jouw foto niet | +2 voor jou |

> **Tip.** Plak ook een onzinzin achter een andere foto. Dan twijfelen de zoekers.
