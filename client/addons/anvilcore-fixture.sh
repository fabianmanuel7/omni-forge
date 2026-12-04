#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
lib="${1:?absolute Forge 47.4.10 libraries path}"
java17="${2:?absolute Java 17 executable path}"
eula="${3:?approved local EULA file}"
jar="${4:?absolute exact local AnvilCore 10.1 JAR path}"
port="${5:-25585}"
[[ "$lib" = /* && "$java17" = /* && "$jar" = /* && -x "$java17" ]]
[[ "$port" =~ ^[0-9]+$ ]] && ((port >= 1024 && port <= 65535))
grep -Fxq 'eula=true' "$eula"
[[ "$(sha256sum "$jar" | cut -d' ' -f1)" == ff59d6276c2b3076262df06db394992f363d3ec08e29afc2ee7b5b9731a0426e ]]
run="$(mktemp -d /tmp/omni-anvilcore-audit-XXXXXXXX)"
echo "ANVILCORE_RUN=$run"
cp "$eula" "$run/eula.txt"
cd "$run"
mkdir -p mods build/META-INF config
ln -s "$lib" libraries
cp "$jar" mods/
cp "$here/anvilcore-codec-probe.java" AnvilcoreCodecProbe.java
cat > build/META-INF/mods.toml <<'TOML'
modLoader="javafml"
loaderVersion="[47,)"
license="MIT"
[[mods]]
modId="omni_anvilcore_fixture"
version="1.0"
displayName="OmniForge Local AnvilCore Codec Audit"
TOML
cp="$lib/net/minecraftforge/forge/1.20.1-47.4.10/forge-1.20.1-47.4.10-server.jar:$(find "$lib" -type f -name '*.jar' | sort | paste -sd:)":"$jar"
java -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 -proc:none -cp "$cp" -d build AnvilcoreCodecProbe.java
python3 - <<'PY'
from zipfile import ZipFile
from pathlib import Path
with ZipFile('mods/local-anvilcore-wire-probe.jar','w') as z:
    for p in Path('build').rglob('*'):
        if p.is_file():
            z.write(p, p.relative_to('build'))
PY
printf 'versionCheck = false\n' > config/fml.toml
cat > server.properties <<CONF
server-ip=127.0.0.1
server-port=$port
enable-query=false
view-distance=3
simulation-distance=3
level-type=minecraft:flat
generate-structures=false
CONF
mkfifo commands
exec 3<> commands
"$java17" -Xmx900m -XX:ActiveProcessorCount=2 @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 >server.log 2>&1 &
server=$!
cleanup() {
    if kill -0 "$server" 2>/dev/null; then
        printf 'stop\n' >&3 || true
        for i in {1..30}; do kill -0 "$server" 2>/dev/null || break; sleep .3; done
        kill "$server" 2>/dev/null || true
    fi
    wait "$server" || true
}
trap cleanup EXIT
for i in {1..65}; do
    grep -Fq 'ANVILCORE_CODEC_IDS=0 ANVILCORE_MESSAGE_TYPES=0' server.log && break
    kill -0 "$server" || break
    sleep 1
done
grep -Fx 'ANVILCORE_CODEC_IDS=0 ANVILCORE_MESSAGE_TYPES=0' server.log || { tail -25 server.log; exit 1; }
