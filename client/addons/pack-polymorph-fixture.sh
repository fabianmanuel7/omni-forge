#!/usr/bin/env bash
# Original Java packet encoder fixture, isolated Forge and no client login.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libraries="${1:?absolute stock Forge 47.4.10 libraries directory}"
java17="${2:?absolute Java 17 executable}"
eula="${3:?approved local Forge EULA file}"
moddir="${4:?absolute directory containing the exact Polymorph JAR}"
port="${5:-25584}"
[[ "$libraries" == /* && "$java17" == /* && "$moddir" == /* && "$port" =~ ^[0-9]+$ ]]
(( port >= 1024 && port <= 65535 ))
grep -Fxq 'eula=true' "$eula"
forge="$libraries/net/minecraftforge/forge/1.20.1-47.4.10"
polymorph="$moddir/polymorph-forge-0.49.10+1.20.1.jar"
verify() { [[ "$(sha256sum "$1" | cut -d' ' -f1)" == "$2" ]]; }
verify "$forge/forge-1.20.1-47.4.10-universal.jar" bb2f67fc423f09c30ac3d83ab629fa5cc6743a0ce1c2febae46602530f17c8f1
verify "$polymorph" cbe63a0a1cb6ae8dbc0e29bb96d149a137cd4e714b295fa49d230994091d157f

run="$(mktemp -d /tmp/omni-polymorph-wire-XXXXXXXX)"
echo "TEST_RUN=$run"
cd "$run"
mkdir -p mods classes/META-INF config
ln -s "$libraries" libraries
cp "$eula" eula.txt
cp "$polymorph" mods/
cp "$here/pack-polymorph-probe.java" PackPolymorphDiag.java
cp="$forge/forge-1.20.1-47.4.10-server.jar:$(find "$libraries" -type f -name '*.jar' | sort | paste -sd:):$polymorph"
java -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 -proc:none -cp "$cp" -d classes PackPolymorphDiag.java
cat >classes/META-INF/mods.toml <<'CONF'
modLoader="javafml"
loaderVersion="[47,)"
license="MIT"
[[mods]]
modId="omnipolymorphdiag"
version="1.0"
displayName="Local Polymorph Encoder Diagnostic"
CONF
python3 - <<'PY'
from zipfile import ZipFile
from pathlib import Path
with ZipFile('mods/local-polymorph-encoder.jar','w') as z:
    for p in Path('classes').rglob('*' ):
        if p.is_file( ):
            z.write(p,p.relative_to('classes'))
PY
printf 'versionCheck = false\n' >config/fml.toml
cat >server.properties <<CONF
server-ip=127.0.0.1
server-port=$port
enable-query=false
generate-structures=false
level-type=minecraft:flat
simulation-distance=3
view-distance=3
CONF
mkfifo control.fifo
exec 3<>control.fifo
"$java17" -Xmx850m -XX:ActiveProcessorCount=2 @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 >server.log 2>&1 &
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
  grep -q '^OMNI_POLYMORPH_DONE$' server.log && break
  kill -0 "$pid" || break
  sleep 1
done
grep -q '^OMNI_POLYMORPH_DONE$' server.log || { tail -50 server.log; exit 1; }
grep '^OMNI_POLYMORPH ' server.log | tee golden.txt
[[ "$(wc -l < golden.txt)" == 9 ]]
