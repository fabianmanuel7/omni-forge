#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libraries="${1:?abspath Forge 47.4.10 library root}"
java="${2:?abspath Java 17 runtime}"
eula="${3:?approved local test EULA}"
packmods="${4:?abspath to the local pack mods}"
port="${5:-25579}"
[[ "$port" =~ ^[0-9]+$ ]] && ((port >= 1024 && port <= 65535))
[[ "$libraries" = /* && "$java" = /* && "$packmods" = /* ]]
grep -Fxq 'eula=true' "$eula"
check() { [[ "$(sha256sum "$packmods/$1" | cut -d' ' -f1)" == "$2" ]]; }
check decursio_stages-1.20.1-0.1.1b.jar de775b4670091b23cec6f94c39ebd303c5351ee4595368cad38bec7a918df73b
check GameStages-Forge-1.20.1-15.0.2.jar a52c0afa9cefba434c43f884abba717f4fac73cc0c9472514cd8ada3f32f5e6f
check Bookshelf-Forge-1.20.1-20.2.15.jar 7980d4a0beed1dcd2c283cf65f3c93f6b0085833f3ac490014979c95f1dfaf67
run="$(mktemp -d /tmp/omni-stages-combo-XXXXXXXX)"
echo "TEST_RUN=$run"
cd "$run"
mkdir -p mods config
ln -s "$libraries" libraries
cp "$eula" eula.txt
cp "$packmods"/{decursio_stages-1.20.1-0.1.1b.jar,GameStages-Forge-1.20.1-15.0.2.jar,Bookshelf-Forge-1.20.1-20.2.15.jar} mods/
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
"$java" -Xmx1000m -XX:ActiveProcessorCount=2 @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 >server.log 2>&1 &
server=$!
cleanup() {
 if kill -0 "$server" 2>/dev/null; then
  printf 'stop\n' >&3 || true
  for i in {1..30}; do kill -0 "$server" 2>/dev/null || break; sleep .2; done
  kill "$server" 2>/dev/null || true
 fi
 wait "$server" || true
}
trap cleanup EXIT
for i in {1..75}; do grep -q 'Done (' server.log && break; kill -0 "$server" || break; sleep 1; done
grep -q 'Done (' server.log || { tail -24 server.log; exit 1; }
node "$here/combined-stages-local.js" "$port" | tee client.jsonl | (
  dec=0
  game=0
  while IFS= read -r line; do
    echo "$line"
    if [[ "$line" == *'"event":"decursio_stages_synced"'* ]]; then
      ((dec += 1))
      if (( dec == 1 )); then printf 'decstages add OmniCombined omni_fixture\n' >&3; fi
      if (( dec == 2 )); then printf 'decstages remove OmniCombined omni_fixture\n' >&3; fi
    fi
    if [[ "$line" == *'"event":"gamestages_synced"'* ]]; then
      ((game += 1))
      if (( game == 1 )); then printf 'gamestage add OmniCombined omni_fixture\n' >&3; fi
      if (( game == 2 )); then printf 'gamestage remove OmniCombined omni_fixture\n' >&3; fi
    fi
  done
)
grep -F 'OmniCombined joined the game' server.log
