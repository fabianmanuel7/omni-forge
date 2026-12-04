#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libs="${1:?Forge 47.4.10 libraries directory required}"
java="${2:?Java 17 binary required}"
compiler="${3:?JDK Java binary with compiler required}"
eula="${4:?Previously accepted local EULA file required}"
ponder="${5:?Exact embedded Ponder 1.0.91 JAR required}"
port="${6:-25590}"

[[ "$libs" = /* && "$java" = /* && "$compiler" = /* && "$ponder" = /* ]]
[[ -f "$libs/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt" && -x "$java" && -x "$compiler" ]]
[[ "$port" =~ ^[1-9][0-9]{3,4}$ ]] && (( port >= 1024 && port <= 65535 ))
grep -q '^eula=true[[:space:]]*$' "$eula"
sha="$(node -e 'console.log(require(process.argv[1]).MOD_SHA256)' "$here/ponder.js")"
printf '%s  %s\n' "$sha" "$ponder" | sha256sum -c -

run="$(mktemp -d /tmp/omni-ponder-proof-XXXXXXXX)"
echo "TEST_RUN=$run"
cp "$eula" "$run/eula.txt"
cd "$run"
mkdir -p mods config classes/META-INF
ln -s "$libs" libraries
cp "$ponder" mods/
printf 'versionCheck = false\n' > config/fml.toml
cat > server.properties <<CONF
server-ip=127.0.0.1
server-port=$port
online-mode=false
enforce-secure-profile=false
enable-query=false
enable-rcon=false
gamemode=spectator
force-gamemode=true
view-distance=3
simulation-distance=3
level-type=minecraft:flat
generate-structures=false
CONF

cp "$here/ponder-probe.java" PonderProbe.java
cat > classes/META-INF/mods.toml <<'TOML'
modLoader="javafml"
loaderVersion="[47,)"
license="MIT"
[[mods]]
modId="omniponderprobe"
version="0.1"
displayName="Local Ponder Packet Probe"
[[dependencies.omniponderprobe]]
modId="ponder"
mandatory=true
versionRange="[1.0.91]"
ordering="AFTER"
side="BOTH"
TOML
classpath="$(find -L "$libs" -name '*.jar' -print | paste -sd:)"
"$compiler" -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 \
  -proc:none -classpath "$classpath:$ponder" -d classes PonderProbe.java
python3 - <<'PY'
from pathlib import Path
from zipfile import ZipFile
root=Path('classes')
with ZipFile('mods/ponder-wire-probe.jar','w') as z:
    for p in root.rglob('*'):
        if p.is_file():
            z.write(p,p.relative_to(root))
PY

mkfifo admin-console
exec 3<>admin-console
"$java" -Xmx900m -XX:ActiveProcessorCount=2 @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 > server.log 2>&1 &
server=$!
cleanup () {
  if kill -0 "$server" 2>/dev/null; then
    printf 'stop\n' >&3 || true
    for _ in {1..30}; do
      kill -0 "$server" 2>/dev/null || break
      sleep .2
    done
    kill "$server" 2>/dev/null || true
  fi
  wait "$server" || true
}
trap cleanup EXIT
for _ in {1..75}; do
  grep -q 'Done (' server.log && break
  kill -0 "$server" || break
  sleep 1
done
grep -q 'Done (' server.log || { tail -40 server.log; exit 1; }
node "$here/ponder-local.js" "$port" 26 | tee client.jsonl
grep -E '^OMNI_PONDER_SENT_ACTUAL_FORGE_MESSAGES$|PonderLocal joined the game|PonderLocal left the game' server.log
