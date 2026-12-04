#!/usr/bin/env bash
set -euo pipefail

# Standalone packet producer for existing exact-version JARs, not a client,
# auth shim, or code to apply to a live server.
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ "$#" -ne 5 ]]; then
  echo 'Usage: tetra-audit-local.sh FORGE_LIBRARIES MC_JAVA17 JDK_JAVA EXACT_MODS_DIR APPROVED_LOCAL_EULA' >&2
  exit 2
fi
libs="$(realpath "$1")"
run_java="$(realpath "$2")"
compile_java="$(realpath "$3")"
mods="$(realpath "$4")"
approved_eula="$(realpath "$5")"
[[ -d "$libs" && -x "$run_java" && -x "$compile_java" && -d "$mods" ]]
grep -q '^eula=true[[:space:]]*$' "$approved_eula"
verify() {
  local file="$1"
  local expected="$2"
  local actual
  actual="$(sha256sum "$mods/$file" | cut -f1 -d' ')"
  if [[ "$expected" != "$actual" ]]; then
    printf 'Wrong JAR build: %s\n' "$file" >&2
    exit 2
  fi
}
verify tetra-1.20.1-6.17.0.jar 261ea9e0a09b314f8db58d02e75a9f543238f2e3dfe950f605e592686f631e6f
verify mutil-1.20.1-6.3.0.jar a027af93336e820e95072f3d9d913497e3883f7fa487f1381e42023fcd2ec3c8

run="$(mktemp -d /tmp/omni-tetra-audit-XXXXXXXX)"
printf 'AUDIT_DIR=%s\n' "$run"
mkdir "$run/mods" "$run/config" "$run/classes"
mkdir "$run/classes/META-INF"
ln -s "$libs" "$run/libraries"
ln -s "$mods/tetra-1.20.1-6.17.0.jar" "$run/mods/"
ln -s "$mods/mutil-1.20.1-6.3.0.jar" "$run/mods/"
[[ ! -f "$mods/curios-forge-5.14.1+1.20.1.jar" ]] || ln -s "$mods/curios-forge-5.14.1+1.20.1.jar" "$run/mods/"
cp "$approved_eula" "$run/eula.txt"
cp "$here/tetra-audit-probe.java" "$run/TetraDiag.java"
printf 'versionCheck = false\n' > "$run/config/fml.toml"
cat > "$run/server.properties" <<'CONF'
server-ip=127.0.0.1
server-port=25578
enable-status=true
online-mode=false
enforce-secure-profile=false
gamemode=spectator
force-gamemode=true
difficulty=peaceful
spawn-protection=0
view-distance=2
simulation-distance=3
level-type=minecraft:flat
level-name=fixture-world
generate-structures=false
CONF
cat > "$run/classes/META-INF/mods.toml" <<'TOML'
modLoader="javafml"
loaderVersion="[47,)"
license="MIT"
[[mods]]
modId="omnitetradiag"
version="0.1"
displayName="Temporary Omni Tetra Packet Audit"
TOML
classpath="$(find -L "$libs" -name '*.jar' -print | paste -sd:)"
"$compile_java" -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 \
  -proc:none -classpath "$classpath" -d "$run/classes" "$run/TetraDiag.java"
python3 - "$run" <<'PY'
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import sys
base=Path(sys.argv[1])
with ZipFile(base/'mods/omni-audit.jar','w',compression=ZIP_DEFLATED) as z:
    for f in (base/'classes').rglob('*'):
        if f.is_file():
            z.write(f,f.relative_to(base/'classes'))
PY
cd "$run"
mkfifo control.in
exec 3<>control.in
"$run_java" -Xms384m -Xmx1400m -XX:ActiveProcessorCount=2 \
  @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 > server.log 2>&1 &
server="$!"
cleanup() {
  if kill -0 "$server" 2>/dev/null; then
    printf 'stop\n' >&3 || true
    for _ in {1..30}; do kill -0 "$server" 2>/dev/null || break; sleep 0.2; done
    kill "$server" 2>/dev/null || true
  fi
  wait "$server" || true
}
trap cleanup EXIT
for (( attempt=0; attempt<130; attempt++ )); do
  grep -q 'OMNI_TETRA_SAMPLE event-revenge-remove' server.log && break
  kill -0 "$server" 2>/dev/null || break
  sleep 1
done
if ! grep -q 'OMNI_TETRA_SAMPLE event-revenge-remove' server.log; then tail -50 server.log >&2; exit 1; fi
grep -E '^OMNI_TETRA_(PACKET|SAMPLE)' server.log
printf 'OMNI_TETRA_FORGE_SAMPLES=%s/samples\n' "$run"
