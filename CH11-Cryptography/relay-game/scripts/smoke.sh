#!/usr/bin/env bash
# End-to-end smoke test against a running `wrangler dev` (default http://localhost:8787).
# Plays round 2 with real openssl crypto and checks round 3's key swap.
# Usage: TEACHER_KEY=$(sed -n 's/^TEACHER_KEY=//p' .dev.vars) ./scripts/smoke.sh
set -euo pipefail
BASE=${BASE:-http://localhost:8787}
KEY=${TEACHER_KEY:?set TEACHER_KEY}
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
fail() { echo "FAIL: $*"; exit 1; }
tpost() { curl -sf -X POST -H "X-Teacher-Key: $KEY" -H 'content-type: application/json' -d "${2:-{\}}" "$BASE/api/teacher/$1"; }
tget() { curl -sf -H "X-Teacher-Key: $KEY" "$BASE/api/teacher/$1"; }
act() { curl -sf -X POST -H 'content-type: application/json' -d "$2" "$BASE/api/action?code=$1"; }
state() { curl -sf "$BASE/api/state?code=$1"; }

echo "== new game"
codes=$(tpost new) || fail "teacher/new"
C1=$(jq -r '.teamCodes["1"]' <<<"$codes"); C2=$(jq -r '.teamCodes["2"]' <<<"$codes"); C3=$(jq -r '.teamCodes["3"]' <<<"$codes")
C=( "" "$C1" "$C2" "$C3" )

echo "== register team keys"
for t in 1 2 3; do
  openssl genrsa -out "$W/priv$t.pem" 2048 2>/dev/null
  openssl rsa -in "$W/priv$t.pem" -pubout -out "$W/pub$t.pem" 2>/dev/null
  act "${C[$t]}" "$(jq -n --rawfile pem "$W/pub$t.pem" '{type:"registerKey", pem:$pem}')" >/dev/null || fail "registerKey $t"
  want=$(openssl dgst -sha256 "$W/pub$t.pem" | awk '{print $NF}')
  got=$(state "${C[$t]}" | jq -r .ownKey.fingerprint)
  [ "$want" = "$got" ] || fail "fingerprint team $t: $got != $want"
done

echo "== round 1: Mallory re-uploads identical bytes; not an attack"
tpost round '{"n":1}' >/dev/null
s1=$(state "$C1" | jq -r .secret); printf '%s\n' "$s1" > "$W/r1.txt"
openssl dgst -sha256 -sign "$W/priv1.pem" -out "$W/r1.sig" "$W/r1.txt"
f1=$(curl -sf -X POST -H 'X-Filename: r1.txt' --data-binary @"$W/r1.txt" "$BASE/api/upload?code=$C1")
f2=$(curl -sf -X POST -H 'X-Filename: r1.sig' --data-binary @"$W/r1.sig" "$BASE/api/upload?code=$C1")
act "$C1" "$(jq -n --argjson a "$f1" --argjson b "$f2" '{type:"send", payload:{text:"signed contract", files:[$a,$b]}}')" >/dev/null || fail "r1 send"
mid=$(state "$C3" | jq -r '.messages[0].id')
g1=$(curl -sf -X POST -H 'X-Filename: r1.txt' --data-binary @"$W/r1.txt" "$BASE/api/upload?code=$C3")
g2=$(curl -sf -X POST -H 'X-Filename: r1.sig' --data-binary @"$W/r1.sig" "$BASE/api/upload?code=$C3")
act "$C3" "$(jq -n --arg id "$mid" --argjson a "$g1" --argjson b "$g2" '{type:"mallory", id:$id, act:{type:"tamper", payload:{text:"signed contract", files:[$a,$b]}}}')" >/dev/null || fail "r1 tamper"
act "$C2" "$(jq -n --arg s "$s1" '{type:"bobSubmit", secret:$s, verdict:"trust"}')" >/dev/null || fail "r1 bobSubmit"
tget state | jq -e '.rounds["1"].attacked == false and .rounds["1"].score.perTeam == {"1":3,"2":3,"3":0}' >/dev/null \
  || fail "identical re-upload counted as attack: $(tget state | jq -c '.rounds["1"] | {attacked, p: .score.perTeam}')"

echo "== round 2: Alice=2 Bob=3 Mallory=1"
tpost round '{"n":2}' >/dev/null
secret=$(state "$C2" | jq -r .secret)
[ -n "$secret" ] && [ "$secret" != null ] || fail "Alice has no secret"
state "$C3" | jq -e '.secret == null' >/dev/null || fail "Bob can see the secret"
printf '%s' "$secret" > "$W/msg.txt"
state "$C2" | jq -r '.directory[] | select(.team==3) | .pem' > "$W/bob.pem"
openssl pkeyutl -encrypt -pubin -inkey "$W/bob.pem" -in "$W/msg.txt" -out "$W/msg.bin"
fref=$(curl -sf -X POST -H 'X-Filename: msg.bin' --data-binary @"$W/msg.bin" "$BASE/api/upload?code=$C2") || fail upload
act "$C2" "$(jq -n --argjson f "$fref" '{type:"send", payload:{text:"for Bob, encrypted with your key", files:[$f]}}')" >/dev/null || fail send
mid=$(state "$C1" | jq -r '.messages[0].id')
act "$C1" "$(jq -n --arg id "$mid" '{type:"mallory", id:$id, act:{type:"forward"}}')" >/dev/null || fail forward
fid=$(state "$C3" | jq -r '.messages[0].payload.files[0].id')
curl -sf -o "$W/got.bin" "$BASE/api/file/$fid?code=$C3" || fail "Bob download"
plain=$(openssl pkeyutl -decrypt -inkey "$W/priv3.pem" -in "$W/got.bin")
[ "$plain" = "$secret" ] || fail "decrypted '$plain' != '$secret'"
act "$C3" "$(jq -n --arg s "$plain" '{type:"bobSubmit", secret:$s, verdict:"trust"}')" >/dev/null || fail bobSubmit
tget state | jq -e '.rounds["2"].score.perTeam == {"1":0,"2":3,"3":3}' >/dev/null || fail "round 2 score: $(tget state | jq -c '.rounds["2"].score.perTeam')"

echo "== round 3: Bob=1 sends key, Mallory=2 swaps, Alice=3 receives"
tpost round '{"n":3}' >/dev/null
state "$C3" | jq -e '[.directory[].team] == [3]' >/dev/null || fail "directory should be off in round 3"
act "$C1" "$(jq -n --rawfile pem "$W/pub1.pem" '{type:"send", payload:{text:("My key:\n"+$pem), files:[]}}')" >/dev/null || fail "send key"
mid=$(state "$C2" | jq -r '.messages[0].id')
act "$C2" "$(jq -n --arg id "$mid" '{type:"mallory", id:$id, act:{type:"swap"}}')" >/dev/null || fail swap
state "$C3" | jq -r '.messages[0].payload.text' | sed -n '/BEGIN/,/END/p' > "$W/alice_got.pem"
cmp -s <(openssl pkey -pubin -in "$W/alice_got.pem" -outform DER) <(openssl pkey -pubin -in "$W/pub2.pem" -outform DER) \
  || fail "Alice did not receive Mallory's key"
ca=$(act "$C3" '{"type":"callCA"}' | jq -r .fingerprint)
real=$(openssl dgst -sha256 "$W/pub1.pem" | awk '{print substr($NF,1,4)}')
[ "${ca:0:4}" = "$real" ] || fail "CA fingerprint $ca does not start with $real"

echo "== access checks"
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/state?code=NOPE99"); [ "$code" = 401 ] || fail "bad code gave $code"
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/teacher/state"); [ "$code" = 401 ] || fail "no teacher key gave $code"
code=$(curl -s -o /dev/null -w '%{http_code}' -H 'Host: localhost:8787' -H 'X-Teacher-Key: change-me' "$BASE/api/teacher/state")
[ "$code" != 200 ] || fail "the public example key change-me must never be accepted (got $code)"
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "X-Teacher-Key: $KEY" -H 'content-type: application/json' -d '{"n":2}' "$BASE/api/teacher/round")
[ "$code" = 400 ] || fail "replaying round 2 should be refused (got $code)"
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/teacher/state?key=$KEY"); [ "$code" = 401 ] || fail "teacher key in the URL must be refused (got $code)"
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/file/$fid?key=$KEY"); [ "$code" = 401 ] || fail "teacher key in a file URL must be refused (got $code)"
code=$(curl -s -o /dev/null -w '%{http_code}' -H "X-Teacher-Key: $KEY" "$BASE/api/file/$fid"); [ "$code" = 200 ] || fail "teacher download with header gave $code"
head -c 400000 /dev/urandom > "$W/big.bin"
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'X-Filename: big.bin' --data-binary @"$W/big.bin" "$BASE/api/upload?code=$C1")
[ "$code" = 413 ] || fail "big upload gave $code"
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/file/$fid?code=$C1")
[ "$code" = 200 ] || fail "Mallory-of-round-2 team should still see the round-2 file in the reveal (got $code)"
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/file/doesnotexist?code=$C1"); [ "$code" = 404 ] || fail "missing file gave $code"
echo "SMOKE OK"
