#!/usr/bin/env bash
# Original Java packet encoder fixture, isolated Forge and no client login.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libraries="${1:?absolute stock Forge 47.4.10 libraries directory}"
java17="${2:?absolute Java 17 executable}"
eula="${3:?approved local Forge EULA file}"
moddir="${4:?absolute directory containing the exact Zeta and Quark JARs}"
port="${5:-25582}"
[[ "$libraries" == /* && "$java17" == /* && "$moddir" == /* && "$port" =~ ^[0-9]+$ ]]
(( port >= 1024 && port <= 65535 ))
grep -Fxq 'eula=true' "$eula"
forge="$libraries/net/minecraftforge/forge/1.20.1-47.4.10"
zeta="$moddir/Zeta-1.0-31.jar"
quark="$moddir/Quark-4.0-462.jar"
confdir="${6:?isolated pack config directory with quark-common.toml and zeta-common.toml}"
[[ "$confdir" == /* ]]
verify() { [[ "$(sha256sum "$1" | cut -d' ' -f1)" == "$2" ]]; }
verify "$forge/forge-1.20.1-47.4.10-universal.jar" bb2f67fc423f09c30ac3d83ab629fa5cc6743a0ce1c2febae46602530f17c8f1
verify "$zeta" cd1786902a79434f8fd762d741019d9c8a79725fef7e30a89c153c934e1e6a9e
verify "$quark" c90b96f049d92825c4a103721988c80d72e5ad380d17be46a0f53e114874c478

run="$(mktemp -d /tmp/omni-zeta-wire-XXXXXXXX)"
echo "TEST_RUN=$run"
cd "$run"
mkdir -p mods classes/META-INF config
ln -s "$libraries" libraries
cp "$eula" eula.txt
cp "$zeta" "$quark" mods/
cp "$confdir"/{quark,zeta}-common.toml config/
cp "$here/pack-zeta-probe.java" PackZetaDiag.java
cp="$forge/forge-1.20.1-47.4.10-server.jar:$(find "$libraries" -type f -name '*.jar' | sort | paste -sd:):$zeta"
java -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 -proc:none -cp "$cp" -d classes PackZetaDiag.java
cat >classes/META-INF/mods.toml <<'CONF'
modLoader="javafml"
loaderVersion="[47,)"
license="MIT"
[[mods]]
modId="omnizetadiag"
version="1.0"
displayName="Local Zeta Encoder Diagnostic"
CONF
python3 - <<'PY'
from zipfile import ZipFile
from pathlib import Path
with ZipFile('mods/local-zeta-encoder.jar','w') as z:
    for p in Path('classes').rglob('*' ):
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
"$java17" -Xmx1000m -XX:ActiveProcessorCount=2 @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 >server.log 2>&1 &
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
  grep -q '^OMNI_ZETA_DONE$' server.log && break
  kill -0 "$pid" || break
  sleep 1
done
grep -q '^OMNI_ZETA_DONE$' server.log || { tail -50 server.log; exit 1; }
grep -E '^OMNI_ZETA_(PACKET|FLAG) ' server.log > golden.txt
grep '^OMNI_ZETA_PACKET ' golden.txt
[[ "$(grep -c '^OMNI_ZETA_PACKET ' golden.txt)" == 5 ]]
printf 'flags=%s\n' "$(grep -c '^OMNI_ZETA_FLAG ' golden.txt)"
