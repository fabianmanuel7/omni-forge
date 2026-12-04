#!/usr/bin/env bash
# Local fixture only. Starts no external connection or online authentication.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libraries="${1:?absolute stock Forge 47.4.10 libraries directory}"
java17="${2:?absolute Java 17 executable}"
eula="${3:?approved local Forge EULA file}"
moddir="${4:?absolute directory containing the exact Waystones and Balm JARs}"
port="${5:-25587}"
[[ "$libraries" == /* && "$java17" == /* && "$moddir" == /* && "$port" =~ ^[0-9]+$ ]]
(( port >= 1024 && port <= 65535 ))
grep -Fxq 'eula=true' "$eula"
forge="$libraries/net/minecraftforge/forge/1.20.1-47.4.10"
waystones="$moddir/waystones-forge-1.20.1-14.1.20.jar"
balm="$moddir/balm-forge-1.20.1-7.3.42.jar"
verify() { [[ "$(sha256sum "$1" | cut -d' ' -f1)" == "$2" ]]; }
verify "$forge/forge-1.20.1-47.4.10-universal.jar" bb2f67fc423f09c30ac3d83ab629fa5cc6743a0ce1c2febae46602530f17c8f1
verify "$waystones" 5ecc6535596b5954f6293224be6b35805c64f4d4aedc2b9e32d9508dd529cabd
verify "$balm" 1abe13b5de575af91ebc073b19e4e2cfedbe795b15f406e9516ed52cbd2de3a6
run="$(mktemp -d /tmp/omni-waystones-wire-XXXXXXXX)"
echo "TEST_RUN=$run"
cd "$run"
mkdir -p mods classes/META-INF config
ln -s "$libraries" libraries
cp "$eula" eula.txt
cp "$waystones" "$balm" mods/
cp "$here/waystones-audit-probe.java" WaystonesDiag.java
cp="$forge/forge-1.20.1-47.4.10-server.jar:$(find "$libraries" -type f -name '*.jar' | sort | paste -sd:)":"$waystones:$balm"
java -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 -proc:none -cp "$cp" -d classes WaystonesDiag.java
cat > classes/META-INF/mods.toml <<'CONF'
modLoader="javafml"
loaderVersion="[47,)"
license="MIT"
[[mods]]
modId="omniwaystonesdiag"
version="1.0"
displayName="Waystones Local Encoder Diagnostic"
CONF
python3 - <<'PY'
from zipfile import ZipFile
from pathlib import Path
with ZipFile('mods/local-waystones-encoder.jar','w') as z:
    for p in Path('classes').rglob('*'):
        if p.is_file():
            z.write(p,p.relative_to('classes'))
PY
printf 'versionCheck = false\n' > config/fml.toml
cat >server.properties <<CONF
server-ip=127.0.0.1
server-port=$port
online-mode=false
enforce-secure-profile=false
enable-query=false
generate-structures=false
level-type=minecraft:flat
simulation-distance=3
view-distance=3
CONF
mkfifo control.fifo
exec 3<>control.fifo
"$java17" -Xmx850m -XX:ActiveProcessorCount=2 -Domni.waystones.loopbackEvents=true @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 >server.log 2>&1 &
pid=$!
cleanup() {
  if kill -0 "$pid" 2>/dev/null; then
    printf 'stop\n' >&3 || true
    for i in {1..30}; do kill -0 "$pid" 2>/dev/null || break; sleep .2; done
    kill "$pid" 2>/dev/null || true
  fi
  wait "$pid" || true
}
trap cleanup EXIT
for i in {1..75}; do
  grep -q '^OMNI_WAYSTONES_FINISHED$' server.log && break
  kill -0 "$pid" || break
  sleep 1
done
grep -q '^OMNI_WAYSTONES_FINISHED$' server.log || { tail -30 server.log; exit 1; }
grep '^OMNI_WAYSTONES_' server.log | tee observed.txt
[[ "$(grep -c '^OMNI_WAYSTONES_SAMPLE ' observed.txt)" == 5 ]]
[[ "$(grep '^OMNI_WAYSTONES_SAMPLE config ' observed.txt)" == 'OMNI_WAYSTONES_SAMPLE config 0a' ]]
! grep -q '^OMNI_WAYSTONES_FIELD ' observed.txt
OMNI_WAYSTONES_JAVA_LINES="$run/observed.txt" node --test "$here/waystones.test.js"
node "$here/waystones-local.js" "$port" 26 | tee "$run/client.jsonl"
grep -F 'WaystonesLocal joined the game' server.log
grep -F 'OMNI_WAYSTONES_DELIVERED 5' server.log
