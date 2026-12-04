#!/usr/bin/env bash
set -euo pipefail
# Run on an isolated workspace only. Takes an already installed vanilla Forge
# library tree, an absolute Java 17 binary and a copy of the approved local EULA.
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libraries="${1:?usage: real-plain.sh LIBRARIES_PATH JAVA_BINARY APPROVED_EULA [PORT=25574] [SECONDS=32]}"
java="${2:?missing Java 17 path}"
approved_eula="${3:?missing location of the approved test EULA}"
port="${4:-25574}"
seconds="${5:-32}"
[[ "$libraries" = /* && -d "$libraries" && "$java" = /* && -x "$java" ]]
grep -q '^eula=true[[:space:]]*$' "$approved_eula"
[[ "$port" =~ ^[0-9]+$ ]] && (( port >= 1024 && port <= 65535 ))
[[ "$seconds" =~ ^[0-9]+$ ]] && (( seconds >= 32 && seconds <= 300 ))

run="$(mktemp -d /tmp/omni-real-test-XXXXXXXX)"
echo "TEST_RUN=$run"
ln -s "$libraries" "$run/libraries"
cp "$approved_eula" "$run/eula.txt"
cd "$run"
mkdir config
printf 'versionCheck = false\n' > config/fml.toml
cat > server.properties <<CONF
server-ip=127.0.0.1
server-port=$port
enable-status=true
online-mode=false
enforce-secure-profile=false
gamemode=spectator
force-gamemode=true
difficulty=peaceful
spawn-protection=0
view-distance=2
simulation-distance=3
level-type=minecraft:flat
level-name=fixture-world
generate-structures=false
CONF
mkfifo command.in
exec 3<> command.in
"$java" -Xms256m -Xmx900m -XX:ActiveProcessorCount=2 @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 > server.log 2>&1 &
server_pid=$!
cleanup() {
  if kill -0 "$server_pid" 2>/dev/null; then
    printf 'stop\n' >&3 || true
    for i in {1..30}; do
      kill -0 "$server_pid" 2>/dev/null || break
      sleep 0.2
    done
    kill "$server_pid" 2>/dev/null || true
  fi
  wait "$server_pid" || true
}
trap cleanup EXIT

up=0
for (( i = 0; i < 150; i++ )); do
  if grep -Fq 'For help, type "help"' server.log; then up=1; break; fi
  kill -0 "$server_pid" 2>/dev/null || break
  sleep 1
done
if (( ! up )); then tail -50 server.log >&2; exit 1; fi
echo 'PLAIN_FORGE_READY=1'
if [[ "${OMNI_WAIT_FOR_TEST_GATE:-}" == 1 ]]; then
  for (( i = 0; i < 180; i++ )); do [[ -f go ]] && break; sleep 1; done
  [[ -f go ]] || { echo 'Runner gate did not open' >&2; exit 1; }
fi
for session in 1 2; do
  node "$here/bench-loopback.js" "$port" "$seconds" forge | tee "$run/session-$session.jsonl" | while IFS= read -r line; do
    printf '%s\n' "$line"
    if [[ "$line" == *'"event":"spawned"'* ]]; then printf 'list\n' >&3; fi
  done
  node - "$run/session-$session.jsonl" <<'CHECK'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const events = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map(line => JSON.parse(line))
const verified = events.find(event => event.event === 'session_verified')
assert.ok(verified?.forge === true && verified.teleports >= 1 && verified.keepalives >= 2)
assert.equal(events.filter(event => event.event === 'forge_registry').length, 19)
assert.ok(events.some(event => event.event === 'forge_tiers_synced' && event.tiers === 6))
CHECK
  sleep 1
done
joins="$(grep -F -c 'LocalBench joined the game' server.log || true)"
leaves="$(grep -F -c 'LocalBench left the game' server.log || true)"
listed="$(grep -E -c 'There are 1 of a max of [0-9]+ players online: LocalBench' server.log || true)"
printf 'SERVER_RECORDED_JOINS=%s SERVER_RECORDED_LEAVES=%s SERVER_LIST_MATCHES=%s\n' "$joins" "$leaves" "$listed"
[[ "$joins" -eq 2 && "$leaves" -eq 2 && "$listed" -eq 2 ]]
