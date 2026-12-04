#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libraries="${1:?abspath Forge 47.4.10 library root}"
java="${2:?abspath Java 17 runtime}"
eula="${3:?approved local test EULA}"
packmods="${4:?abspath to the local pack mods}"
port="${5:-25577}"
[[ "$port" =~ ^[0-9]+$ ]] && ((port >= 1024 && port <= 65535))
[[ "$libraries" = /* && "$java" = /* && "$packmods" = /* ]]
grep -Fxq 'eula=true' "$eula"
check() { [[ "$(sha256sum "$packmods/$1" | cut -d' ' -f1)" == "$2" ]]; }
check QuestPlaques-1.20.1-1.0.2.jar a4934c9bf11e3617cce7549c8c377219488edc6f3b440ed9a9856b9a01cd6ebc
check Iceberg-1.20.1-forge-1.1.25.jar 91ad6b459e0c7a16a9f3dc90230248a696600ceec6646aa23263559b8648dbc3
check AdvancementPlaques-1.20.1-forge-1.6.9.jar 537f84f1153369d61878965846a8ead7c5eae3a6ad917b04c02521ad76182ad2
run="$(mktemp -d /tmp/omni-quest-wire-XXXXXXXX)"
echo "TEST_RUN=$run"
cd "$run"
mkdir -p mods build/META-INF config
ln -s "$libraries" libraries
cp "$eula" eula.txt
cp "$packmods"/{QuestPlaques-1.20.1-1.0.2.jar,Iceberg-1.20.1-forge-1.1.25.jar,AdvancementPlaques-1.20.1-forge-1.6.9.jar} mods/
cp "$here/fixtures/questplaques/mods.toml" build/META-INF/
cp="$(find "$libraries" -type f -name '*.jar' | sort | paste -sd:)":"$run/mods/QuestPlaques-1.20.1-1.0.2.jar"
java -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 -proc:none -cp "$cp" -d build "$here/fixtures/questplaques/QuestWireFixture.java"
python3 - <<'PY'
from zipfile import ZipFile
from pathlib import Path
with ZipFile('mods/local-quest-wire-fixture.jar','w') as z:
 for p in Path('build').rglob('*'):
  if p.is_file():z.write(p,p.relative_to('build'))
PY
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
node "$here/questplaques-local.js" "$port" | tee client.jsonl
grep -F 'QuestWireFixture joined the game' server.log
