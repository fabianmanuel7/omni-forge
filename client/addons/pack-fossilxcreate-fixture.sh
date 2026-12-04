#!/usr/bin/env bash
# Original Java channel-registration fixture, isolated Forge and no client login.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libraries="${1:?absolute stock Forge 47.4.10 libraries directory}"
java17="${2:?absolute Java 17 executable}"
eula="${3:?approved local Forge EULA file}"
moddir="${4:?absolute directory containing the exact Fossil×Create dependency JARs}"
port="${5:-25583}"
[[ "$libraries" == /* && "$java17" == /* && "$moddir" == /* && "$port" =~ ^[0-9]+$ ]]
(( port >= 1024 && port <= 65535 ))
grep -Fxq 'eula=true' "$eula"
forge="$libraries/net/minecraftforge/forge/1.20.1-47.4.10"
fossilxcreate="$moddir/fossilxcreate-1.0.2-forge-1.20.1.jar"
dependencies=(
  "$moddir"/architectury-9.2.14-forge.jar
  "$moddir"/create-1.20.1-6.0.8.jar
  "$moddir"/fossil-forge-1.20.1-9.3.4.0.jar
  "$moddir"/geckolib-forge-1.20.1-4.8.4.jar
  "$moddir"/morehitboxes-forge-1.20.1-1.9.2.jar
  "$moddir"/TerraBlender-forge-1.20.1-3.0.1.10.jar
)
verify() { [[ "$(sha256sum "$1" | cut -d' ' -f1)" == "$2" ]]; }
verify "$forge/forge-1.20.1-47.4.10-universal.jar" bb2f67fc423f09c30ac3d83ab629fa5cc6743a0ce1c2febae46602530f17c8f1
verify "$fossilxcreate" d2f8569ecb47b8a466b491105e67d2a5b13fd6010fe03bb9a6b939bb00e63f9f

run="$(mktemp -d /tmp/omni-fossilxcreate-wire-XXXXXXXX)"
echo "TEST_RUN=$run"
cd "$run"
mkdir -p mods classes/META-INF config
ln -s "$libraries" libraries
cp "$eula" eula.txt
cp "$fossilxcreate" "${dependencies[@]}" mods/
cp "$here/pack-fossilxcreate-probe.java" PackFossilXCreateDiag.java
cp="$forge/forge-1.20.1-47.4.10-server.jar:$(find "$libraries" -type f -name '*.jar' | sort | paste -sd:):$fossilxcreate"
java -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 -proc:none -cp "$cp" -d classes PackFossilXCreateDiag.java
cat >classes/META-INF/mods.toml <<'CONF'
modLoader="javafml"
loaderVersion="[47,)"
license="MIT"
[[mods]]
modId="omnifossilxcreatediag"
version="1.0"
displayName="Local Fossil×Create Channel Diagnostic"
CONF
python3 - <<'PY'
from zipfile import ZipFile
from pathlib import Path
with ZipFile('mods/local-fossilxcreate-encoder.jar','w') as z:
    for p in Path('classes').rglob('*'):
        if p.is_file():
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
"$java17" -Xmx1150m -XX:ActiveProcessorCount=2 @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 >server.log 2>&1 &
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
expected='OMNI_FOSSILXCREATE fossilxcreate:fossilxcreate 1 indices=0 types=0 login=0 responses=0 counter=0 client=true/false/false server=true/false/false'
for i in {1..90}; do
  grep -Fq 'OMNI_FOSSILXCREATE ' server.log && break
  kill -0 "$pid" || break
  sleep 1
done
grep -Fx "$expected" server.log | tee golden.txt || { tail -60 server.log; exit 1; }
