#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
base="${1:?LIBRARIES_PATH required}"
java="${2:?JAVA17 required}"
eula="${3:?previously approved local EULA file required}"
mod="${4:?Decursio Stages 0.1.1b JAR required}"
port="${5:-25576}"
[[ "$base" = /* && "$java" = /* && "$mod" = /* && -d "$base" && -x "$java" && -f "$mod" ]]
[[ "$port" =~ ^[0-9]+$ ]] && (( port >= 1024 && port <= 65535 ))
grep -q '^eula=true[[:space:]]*$' "$eula"
sha=de775b4670091b23cec6f94c39ebd303c5351ee4595368cad38bec7a918df73b
[[ "$(sha256sum "$mod" | cut -d' ' -f1)" == "$sha" ]] || { echo 'Wrong Decursio JAR version' >&2; exit 1; }
forge="$base/net/minecraftforge/forge/1.20.1-47.4.10/forge-1.20.1-47.4.10-universal.jar"
[[ "$(sha256sum "$forge" | cut -d' ' -f1)" == 'bb2f67fc423f09c30ac3d83ab629fa5cc6743a0ce1c2febae46602530f17c8f1' ]] || { echo 'Wrong Forge JAR version' >&2; exit 1; }
run="$(mktemp -d /tmp/omni-decursio-proof-XXXXXXXX)"
echo "TEST_RUN=$run"
cp "$eula" "$run/eula.txt"
cd "$run"
mkdir -p mods config
ln -s "$base" libraries
cp "$mod" mods/
printf 'versionCheck = false\n' > config/fml.toml
cat > server.properties <<CONF
server-ip=127.0.0.1
server-port=$port
online-mode=false
enforce-secure-profile=false
enable-query=false
gamemode=spectator
force-gamemode=true
view-distance=3
simulation-distance=3
level-type=minecraft:flat
generate-structures=false
CONF
mkfifo commands
exec 3<> commands
"$java" -Xmx1200m -XX:ActiveProcessorCount=2 @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 > server.log 2>&1 &
server=$!
cleanup() {
  if kill -0 "$server" 2>/dev/null; then
    printf 'stop\n' >&3 || true
    for i in {1..30}; do
      kill -0 "$server" 2>/dev/null || break
      sleep .2
    done
    kill "$server" 2>/dev/null || true
  fi
  wait "$server" || true
}
trap cleanup EXIT
for i in {1..75}; do
  grep -q 'Done (' server.log && break
  kill -0 "$server" || break
  sleep 1
done
grep -q 'Done (' server.log || { tail -20 server.log; exit 1; }
for i in {1..120}; do
  test -f "$here/../client/addons/decursio-local.js" && break
  sleep 1
done
node "$here/local-inventory.js" "$port" --include-mods > inventory.json
node -e 'const x=require("./inventory.json"); console.log(JSON.stringify({event:"fixture_mods",mods:x.mods}))'
set +e
node "$here/../client/addons/decursio-local.js" "$port" 27 omni_fixture |
  tee client.jsonl | (
    seen=0
    while IFS= read -r line; do
      printf '%s\n' "$line"
      if [[ "$line" == *'"decursio_stages_synced"'* ]]; then
        ((seen += 1))
        if (( seen == 1 )); then printf 'decstages add DecursioLocal omni_fixture\n' >&3; fi
        if (( seen == 2 )); then printf 'decstages remove DecursioLocal omni_fixture\n' >&3; fi
      fi
    done
  )
result=$?
set -e
grep -E 'DecursioLocal joined the game|Syncing [0-9]+ stages for DecursioLocal|DecursioLocal left the game' server.log || true
exit "$result"
