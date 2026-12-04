#!/usr/bin/env bash
# A stock Forge test server loads the exact particle classes without a player login.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source="$(cd "${1:?prepared Forge 47.4.10 fixture directory}" && pwd)"
java_bin="${2:?absolute Java 17 binary}"
[[ "$java_bin" = /* && -x "$java_bin" ]]
grep -Fxq 'server-ip=127.0.0.1' "$source/server.properties"
grep -Fxq 'eula=true' "$source/eula.txt"
run="$(mktemp -d /tmp/omni-particles-export-XXXXXXXX)"
libs="$(realpath "$source/libraries")"
echo "Local particles fixture: $run"
cd "$run"
mkdir -p mods classes/META-INF
for file in "$source"/mods/*.jar; do
  file="$(realpath "$file")"
  [[ "${file##*/}" != local-registry-fixture.jar && "${file##*/}" != local-particles-fixture.jar ]] || continue
  ln -s "$file" mods/
done
for path in config defaultconfigs kubejs; do
  if [ -d "$source/$path" ]; then cp -a "$source/$path" .; fi
done
# Keep the pack's optional voice UDP listener on loopback as well.
mkdir -p config/voicechat
voice="$PWD/config/voicechat/voicechat-server.properties"
if [[ ! -f "$voice" ]]; then touch "$voice"; fi
sed -i '/^bind_address=/d; /^port=/d' "$voice"
printf '\nbind_address=127.0.0.1\nport=-1\n' >> "$voice"
ln -s "$libs" libraries
cp "$source/eula.txt" .
cat > server.properties <<CONF
server-ip=127.0.0.1
server-port=25586
online-mode=false
enforce-secure-profile=false
enable-query=false
view-distance=3
simulation-distance=3
level-type=minecraft:flat
generate-structures=false
CONF
forge="$libs/net/minecraftforge/forge/1.20.1-47.4.10/forge-1.20.1-47.4.10-server.jar"
CP="$forge:$(find "$libs" -type f -name '*.jar' | sort | paste -sd:):$(find -L mods -type f -name '*.jar' | sort | paste -sd:)"
cp "$here/pack-particles-probe.java" PackParticlesProbe.java
java -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 -proc:none -cp "$CP" -d classes PackParticlesProbe.java
cp "$here/pack-particles-mods.toml" classes/META-INF/mods.toml
python3 - <<'PY'
from pathlib import Path
from zipfile import ZipFile
with ZipFile('mods/local-particles-fixture.jar','w') as z:
 for p in Path('classes').rglob('*'):
  if p.is_file():
   z.write(p,p.relative_to('classes'))
PY
mkfifo commands
exec 3<>commands
"$java_bin" -Xmx3300m -XX:ActiveProcessorCount=3 @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 >console.log 2>&1 &
pid=$!
cleanup(){
  if kill -0 "$pid" 2>/dev/null; then
    printf 'stop\n' >&3 || true
    for i in {1..40}; do kill -0 "$pid" 2>/dev/null || break; sleep .2; done
    kill "$pid" 2>/dev/null || true
  fi
  wait "$pid" || true
}
trap cleanup EXIT
for i in {1..160}; do
  test -s omni-particles.tsv && break
  kill -0 "$pid" || break
  sleep 1
done
test -s omni-particles.tsv
echo "Audit exported to $run/omni-particles.tsv"
