#!/usr/bin/env bash
# Proof utility: boot only a new disposable local fixture from an authorized copy.
# It invokes the stock Java login-registry codec, never logs in as a player.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source="${1:?prepared Forge 47.4.10 fixture directory}"
java="${2:?Java 17 binary}"
[[ "$java" = /* && -x "$java" ]]
source="$(cd "$source" && pwd)"
grep -Fxq 'server-ip=127.0.0.1' "$source/server.properties"
grep -Fxq 'eula=true' "$source/eula.txt"
run="$(mktemp -d /tmp/omni-registry-export-XXXXXXXX)"
copy="$here/fixtures/create-registry"
libs="$(realpath "$source/libraries")"
echo "Local registry fixture: $run"
cd "$run"
mkdir -p mods classes/META-INF
for file in "$source"/mods/*.jar; do ln -s "$(realpath "$file")" mods/; done
for path in config defaultconfigs kubejs; do
  if [ -d "$source/$path" ]; then cp -a "$source/$path" .; fi
done
ln -s "$libs" libraries
cp "$source/eula.txt" .
cat > server.properties <<CONF
server-ip=127.0.0.1
server-port=25581
online-mode=false
enforce-secure-profile=false
enable-query=false
view-distance=3
simulation-distance=3
level-type=minecraft:flat
generate-structures=false
CONF
forge="$libs/net/minecraftforge/forge/1.20.1-47.4.10/forge-1.20.1-47.4.10-server.jar"
CP="$forge:$(find "$libs" -type f -name '*.jar' | sort | paste -sd:)"
java -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 -proc:none -cp "$CP" -d classes "$copy/RegistryWireFixture.java"
cp "$copy/mods.toml" classes/META-INF
python3 - <<'PY'
from pathlib import Path
from zipfile import ZipFile
with ZipFile('mods/local-registry-fixture.jar','w') as z:
 for p in Path('classes').rglob('*'):
  if p.is_file():
   z.write(p,p.relative_to('classes'))
PY
mkfifo commands
exec 3<>commands
metadata_flag=()
if [[ "${OMNI_METADATA_ONLY:-0}" = 1 ]]; then metadata_flag+=(-Domni.fixture.metadataOnly=true); fi
"$java" -Xmx3300m -XX:ActiveProcessorCount=3 "${metadata_flag[@]}" @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 >console.log 2>&1 &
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
  if [[ "${OMNI_METADATA_ONLY:-0}" = 1 && -s omni-forge-registry-metadata.ready ]]; then break; fi
  if test -s omni-wire-registry-fixture.nbt && test -s omni-forge-registry-fixture.tsv && test -s omni-pack-recipe-fixture.bin && test -s omni-pack-recipe-index.tsv; then break; fi
  kill -0 "$pid" || break
  sleep 1
done
if [[ "${OMNI_METADATA_ONLY:-0}" = 1 ]]; then
  test -s omni-forge-registry-metadata.ready
  awk -F '\t' '{ print $1 "\t" $2 }' omni-forge-registry-metadata.tsv | sort | uniq -c
  exit 0
fi
test -s omni-wire-registry-fixture.nbt && test -s omni-forge-registry-fixture.tsv && test -s omni-pack-recipe-fixture.bin && test -s omni-pack-recipe-index.tsv && test -s omni-forge-block-states.tsv
node "$here/check-create-registry.js" omni-wire-registry-fixture.nbt
node "$here/check-moonlight-registries.js" omni-wire-registry-fixture.nbt
