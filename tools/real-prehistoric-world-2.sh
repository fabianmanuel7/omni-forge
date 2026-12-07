#!/usr/bin/env bash
set -euo pipefail

# Linux-only, read-only Minecraft STATUS probe (no login), against a fresh copy
# of the official dedicated-server fixture. Pass a disk-backed results folder
# with at least 1.6 GiB free. OMNI_PW2_EXPORT_REGISTRIES=1 adds a test-only
# read-only Java probe and retains registry evidence as well.
usage='Usage: real-prehistoric-world-2.sh PACK_DIR JAVA_17 APPROVED_TEST_EULA RESULTS_DIR [PORT=25704] [STARTUP_SECONDS=300]'
die() { printf '%s\n' "$*" >&2; exit 1; }
if [[ "${1:-}" == --help ]]; then printf '%s\n' "$usage"; exit 0; fi
[[ $# -ge 4 && $# -le 6 ]] || die "$usage"
pack=$(realpath -e -- "$1") || die 'Missing server pack fixture'
java=$(realpath -e -- "$2") || die 'Missing Java binary'
eula=$(realpath -e -- "$3") || die 'Missing approved test EULA file'
results=$(realpath -e -- "$4") || die 'Missing results folder'
port=${5:-25704}
seconds=${6:-300}
export_registries=${OMNI_PW2_EXPORT_REGISTRIES:-0}
[[ "$export_registries" == 0 || "$export_registries" == 1 ]] || die "OMNI_PW2_EXPORT_REGISTRIES must be 0 or 1"
[[ -d "$pack" && -x "$java" && -f "$eula" && -d "$results" ]] || die "$usage"
[[ "$port" =~ ^[1-9][0-9]{0,4}$ ]] && (( port >= 1024 && port <= 65535 )) || die 'Invalid local port'
[[ "$seconds" =~ ^[1-9][0-9]{0,2}$ ]] && (( seconds >= 20 && seconds <= 900 )) || die 'Startup timeout must be 20–900 seconds'
[[ "$results" != "$pack" && "$results" != "$pack/"* ]] || die 'Results folder must be outside the fixture'
grep -Eq '^eula=true[[:space:]]*$' "$eula" || die 'Use an existing approved local test EULA'
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
node -e 'require(require("node:module").createRequire(process.argv[1]).resolve("minecraft-protocol"))' "$here/../client/package.json" ||
  die 'Install OmniForge client dependencies first (cd client && npm ci --ignore-scripts)'
env -u JAVA_TOOL_OPTIONS -u JDK_JAVA_OPTIONS -u _JAVA_OPTIONS "$java" -version 2>&1 |
  grep -Eq 'version "17([.+"]|$)' || die 'This fixture requires Java 17'

parts=(libraries mods config kubejs mod_data)
for part in "${parts[@]}"; do
  [[ -d "$pack/$part" && ! -L "$pack/$part" ]] || die "Missing fixture directory: $part"
  unusual=$(find "$pack/$part" ! -type d ! -type f -print -quit) || die "Cannot inspect fixture: $part"
  [[ -z "$unusual" ]] || die "Unsupported non-regular entry in fixture: $part"
done
forge='libraries/net/minecraftforge/forge/1.20.1-47.4.20/unix_args.txt'
[[ -f "$pack/$forge" && -f "$pack/config/voicechat/voicechat-server.properties" ]] || die 'Forge 47.4.20 or Simple Voice Chat configuration missing'
jar_count=$(find "$pack/mods" -maxdepth 1 -type f -name '*.jar' -printf .)
[[ ${#jar_count} == 303 ]] || die 'Expected the 303 active JARs in the official 9.3.0 server fixture'
[[ -f "$pack/mods/Unusual-Prehistory-2-1.20.1-1.4.3.jar" ]] || die 'Expected Unusual Prehistory 2 1.4.3'

umask 077
run=$(mktemp -d -- "$results/pw2-status-XXXXXXXX")
server="$run/server"
console="$run/console.log"
server_pid=
printf 'PW2_EVIDENCE=%s\n' "$run" >&2

stop_server() {
  [[ -n "$server_pid" ]] || return 0
  local pid=$server_pid forced=0 status=0
  server_pid=
  if kill -0 "$pid" 2>/dev/null; then
    printf 'stop\n' >&3 || true
    for (( i=0; i<40; i++ )); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.5
    done
    if kill -0 "$pid" 2>/dev/null; then
      forced=1
      kill -TERM "$pid" 2>/dev/null || true
      for (( i=0; i<10; i++ )); do
        kill -0 "$pid" 2>/dev/null || break
        sleep 0.5
      done
      kill -KILL "$pid" 2>/dev/null || true
    fi
  fi
  wait "$pid" || status=$?
  exec 3>&-
  (( forced == 0 && status == 0 ))
}

cleanup() {
  local status=$?
  trap - EXIT
  stop_server || true
  cd /
  rm -rf -- "$server"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir -p -- "$server"/{home,tmp}
cd "$server"
for part in "${parts[@]}"; do cp -a --reflink=auto -- "$pack/$part" "$server/"; done
cp -- "$eula" eula.txt
if [[ "$export_registries" == 1 ]]; then
  # Pin the exact original server mod set before adding a local diagnostics JAR.
  expected=$(node -p 'require(process.argv[1]).activeServerJarsSha256' "$here/../evidence/prehistoric-world-2-9.3.0.json")
  actual=$(cd mods; find . -maxdepth 1 -type f -name '*.jar' -printf '%f\0' |
    LC_ALL=C sort -z | xargs -0 sha256sum -- | sha256sum | cut -d' ' -f1)
  [[ "$actual" == "$expected" ]] || die 'The original PW2 server JAR set differs from stock 9.3.0'
  fixture="$here/fixtures/pw2-registry"
  classes="$server/pw2-registry-classes"
  javac="$(dirname "$java")/javac"
  jar="$(dirname "$java")/jar"
  [[ -x "$javac" && -x "$jar" ]] || die 'Registry export requires a Java 17 JDK (javac and jar)'
  mkdir -p "$classes/META-INF"
  cp -- "$fixture/mods.toml" "$classes/META-INF/"
  java_cp="$server/libraries/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20-server.jar"
  java_cp="$java_cp:$(find "$server/libraries" -type f -name '*.jar' | LC_ALL=C sort | paste -sd:)"
  env -u JAVA_TOOL_OPTIONS -u JDK_JAVA_OPTIONS -u _JAVA_OPTIONS \
    "$javac" --release 17 -proc:none -cp "$java_cp" -d "$classes" "$fixture/Pw2RegistryProbe.java"
  env -u JAVA_TOOL_OPTIONS -u JDK_JAVA_OPTIONS -u _JAVA_OPTIONS \
    "$jar" --create --file mods/omni-pw2-local-registry-probe.jar -C "$classes" .
fi
cat > server.properties <<PROPS
server-ip=127.0.0.1
server-port=$port
enable-status=true
enable-query=false
enable-rcon=false
online-mode=true
enforce-secure-profile=true
white-list=true
enforce-whitelist=true
level-name=pw2-status-fixture
level-seed=20261205
view-distance=6
simulation-distance=6
PROPS
voice=config/voicechat/voicechat-server.properties
sed -i -E "s/^port=.*/port=$port/; s/^bind_address=.*/bind_address=127.0.0.1/" "$voice"
grep -Fxq "port=$port" "$voice" && grep -Fxq 'bind_address=127.0.0.1' "$voice" || die 'Could not confine Voice Chat to loopback'

mkfifo commands
exec 3<>commands
env -u JAVA_TOOL_OPTIONS -u JDK_JAVA_OPTIONS -u _JAVA_OPTIONS \
  HOME="$server/home" XDG_CACHE_HOME="$server/home/cache" TMPDIR="$server/tmp" \
  "$java" -Xms128M -Xmx2048M -XX:ActiveProcessorCount=2 -XX:+ExitOnOutOfMemoryError \
  -Dforge.disableUpdateCheck=true "-Duser.home=$server/home" "-Djava.io.tmpdir=$server/tmp" \
  @"$forge" nogui <&3 3<&- >"$console" 2>&1 &
server_pid=$!

deadline=$((SECONDS + seconds))
until grep -Fq 'For help, type "help"' "$console"; do
  kill -0 "$server_pid" 2>/dev/null || die "Forge exited during startup. See $console"
  (( SECONDS < deadline )) || die "Forge reached the startup timeout. See $console"
  sleep 1
done
grep -Fq "Starting Minecraft server on 127.0.0.1:$port" "$console" || die "Expected a loopback listener. See $console"
if [[ "$export_registries" == 1 ]]; then
  until grep -Fxq complete pw2-registries.ready 2>/dev/null; do
    kill -0 "$server_pid" 2>/dev/null || die "Forge exited before its registry export. See $console"
    (( SECONDS < deadline )) || die "Registry export timed out. See $console"
    sleep 1
  done
  for evidence in pw2-forge-registries.tsv pw2-forge-registry-metadata.tsv pw2-block-states.tsv pw2-registry-counts.tsv; do
    cp -- "$evidence" "$run/"
  done
  (cd "$run"; sha256sum pw2-*.tsv > pw2-registry-sha256.txt)
fi
# Forge can answer before it installs the full status cache after startup.
# Retry only on this disposable loopback process, never a remote server.
valid_status=0
for (( attempt=0; attempt<5; attempt++ )); do
  if timeout 8s node "$here/local-inventory.js" "$port" --include-mods >"$run/inventory.partial.json" 2>"$run/status-error.txt" &&
     node -e 'const a = require(process.argv[1]); if (a.protocol !== 763 || a.fml !== 3 || !a.mods?.some(m => m.id === "unusual_prehistory")) process.exit(1)' "$run/inventory.partial.json"; then
    valid_status=1
    break
  fi
  kill -0 "$server_pid" 2>/dev/null || break
  sleep 2
done
(( valid_status == 1 )) || die "No complete Forge status in the loopback run. See $console and $run/status-error.txt"
rm -f -- "$run/status-error.txt"
stop_server || die "Forge did not shut down cleanly. See $console"
mv -- "$run/inventory.partial.json" "$run/inventory.json"
cat -- "$run/inventory.json"
