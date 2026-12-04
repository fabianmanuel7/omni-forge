#!/usr/bin/env bash
# Disposable local fixture: no account or player connection.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libs="${1:?Absolute Forge 47.4.10 libraries directory}"
java17="${2:?Absolute Java 17 binary}"
eula="${3:?Previously accepted test EULA file}"
create="${4:?Exact local Create jar}"
port="${5:-25586}"
[[ "$libs" = /* && "$java17" = /* && "$create" = /* && -x "$java17" ]]
[[ "$port" =~ ^[0-9]+$ ]] && (( port >= 1024 && port <= 65535 ))
grep -Fxq eula=true "$eula"
[[ "$(sha256sum "$create" | cut -d' ' -f1)" == 6fbb910c367dbce8e4fc7e5bf64b6edd4de980906ed00af8e47e4af843c0d9b0 ]]
forge="$libs/net/minecraftforge/forge/1.20.1-47.4.10/forge-1.20.1-47.4.10-server.jar"
run="$(mktemp -d /tmp/omni-create-recipes-XXXXXXXX)"
printf 'TEST_RUN=%s\n' "$run"
cd "$run"
mkdir -p build/META-INF mods config
ln -s "$libs" libraries
cp "$eula" eula.txt
ln -s "$create" mods/
cp "$here/create-recipes-probe.java" CreateRecipeProbe.java
cp="$forge:$(find "$libs" -type f -name '*.jar' | sort | paste -sd:):$create"
java -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 -proc:none -cp "$cp" -d build CreateRecipeProbe.java
printf 'modLoader="javafml"\nloaderVersion="[47,)"\nlicense="MIT"\n[[mods]]\nmodId="omni_create_recipe_fixture"\nversion="1"\ndisplayName="OmniForge Create Codec Fixture"\n' > build/META-INF/mods.toml
python3 - <<'PY'
from pathlib import Path
from zipfile import ZipFile
with ZipFile('mods/local-create-recipes-fixture.jar','w') as z:
 for p in Path('build').rglob('*'):
  if p.is_file():z.write(p,p.relative_to('build'))
PY
printf 'server-ip=127.0.0.1\nserver-port=%s\nonline-mode=false\nenforce-secure-profile=false\nlevel-type=minecraft:flat\ngenerate-structures=false\nview-distance=3\nsimulation-distance=3\n' "$port" >server.properties
printf 'versionCheck = false\n' >config/fml.toml
mkfifo commands
exec 3<>commands
"$java17" -Xmx1450m -XX:ActiveProcessorCount=2 @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 >console.log 2>&1 &
pid=$!
cleanup(){
 if kill -0 "$pid" 2>/dev/null; then
  printf 'stop\n' >&3 || true
  for i in {1..35}; do kill -0 "$pid" 2>/dev/null || break; sleep .2; done
  kill "$pid" 2>/dev/null || true
 fi
 wait "$pid" || true
}
trap cleanup EXIT
for i in {1..90}; do
 [[ "$(grep -c '^OMNI_CREATE_RECIPE ' console.log)" == 7 ]] && break
 kill -0 "$pid" || break
 sleep 1
done
grep '^OMNI_CREATE_RECIPE ' console.log > java-goldens.txt || true
[[ "$(wc -l <java-goldens.txt)" == 7 ]] || { tail -24 console.log >&2; exit 1; }
cat java-goldens.txt
