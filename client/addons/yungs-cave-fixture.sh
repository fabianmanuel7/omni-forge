#!/usr/bin/env bash
# Run a pinned codec audit only in a fresh loopback test fixture.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libraries="${1:?absolute Forge 47.4.10 libraries directory}"
java17="${2:?absolute Java 17 executable}"
eula="${3:?previously approved local test EULA file}"
packmods="${4:?absolute exact pack mods directory}"
port="${5:-25582}"
[[ "$libraries" = /* && "$java17" = /* && "$packmods" = /* && -x "$java17" ]]
[[ "$port" =~ ^[0-9]+$ ]] && ((port >= 1024 && port <= 65535))
grep -Fxq 'eula=true' "$eula"
check() { [[ "$(sha256sum "$packmods/$1" | cut -d' ' -f1)" == "$2" ]]; }
check YungsCaveBiomes-1.20.1-Forge-2.0.5.jar b799668cbbc0903e885f5b638119d0221186e5dbfe812eaf391f86ab8a97bd42
check YungsApi-1.20-Forge-4.0.6.jar 101c30d01d0cf9d86190f578eb1e43bd06b64092e95662a00ef52946f472c7b1
check TerraBlender-forge-1.20.1-3.0.1.10.jar c109016f46ca9bdae69976bf080bbf2e8e5968cb66c0a78845f8ca6af5dbbeb1
check geckolib-forge-1.20.1-4.8.4.jar c04abba4fd354dd8c0e8a732f1f05f4dca893d2e1d962b2ab128bbd411478747
run="$(mktemp -d /tmp/omni-yungs-cave-XXXXXXXX)"
echo "YUNGS_CAVE_RUN=$run"
cp "$eula" "$run/eula.txt"
cd "$run"
mkdir -p mods build/META-INF config
ln -s "$libraries" libraries
for f in YungsCaveBiomes-1.20.1-Forge-2.0.5.jar YungsApi-1.20-Forge-4.0.6.jar TerraBlender-forge-1.20.1-3.0.1.10.jar geckolib-forge-1.20.1-4.8.4.jar; do cp "$packmods/$f" mods/; done
cp "$here/yungs-cave-forge-probe.java" ./YungsCaveForgeProbe.java
cat > build/META-INF/mods.toml <<'TOML'
modLoader="javafml"
loaderVersion="[47,)"
license="MIT"
[[mods]]
modId="omni_yungs_cave_probe"
version="1.0"
displayName="OmniForge Local YUNGs Cove Wire Audit"
TOML
classpath="$libraries/net/minecraftforge/forge/1.20.1-47.4.10/forge-1.20.1-47.4.10-server.jar:$(find "$libraries" -type f -name '*.jar' | sort | paste -sd:)":"$run/mods/YungsCaveBiomes-1.20.1-Forge-2.0.5.jar"
java -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 -proc:none -cp "$classpath" -d build YungsCaveForgeProbe.java
python3 - <<'PY'
from zipfile import ZipFile
from pathlib import Path
with ZipFile('mods/local-yungs-cave-wire-probe.jar','w') as z:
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
"$java17" -Xmx1050m -XX:ActiveProcessorCount=2 @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 >server.log 2>&1 &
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
for i in {1..100}; do
    [[ "$(grep -c '^YUNGS_CAVE_CODEC=' server.log || true)" -ge 2 ]] && break
    kill -0 "$server" || break
    sleep 1
done
grep -Fx 'YUNGS_CAVE_CODEC=yungscavebiomes:messages 00c04ca00000000000402d0000000000004058480000000000' server.log || { tail -27 server.log; exit 1; }
grep -Fx 'YUNGS_CAVE_CODEC=yungscavebiomes:messages 010100000017f24b25a0bb2df4b20000007c' server.log || { tail -27 server.log; exit 1; }
