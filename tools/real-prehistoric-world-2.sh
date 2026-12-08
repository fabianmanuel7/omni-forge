#!/usr/bin/env bash
set -euo pipefail

# Linux-only, read-only Minecraft STATUS probe (no login), against a fresh copy
# of the official dedicated-server fixture. Pass a disk-backed results folder
# with at least 1.6 GiB free. OMNI_PW2_EXPORT_REGISTRIES=1 adds a test-only
# read-only Java probe and retains registry evidence as well. With that
# probe, OMNI_PW2_EXPORT_LOGIN_MANIFEST=1 additionally retains serialization
# metadata (not packets, player identity, or authentication data). Set
# OMNI_PW2_JOIN_READINESS=1 for a stock-only, read-only login readiness report.
# OMNI_PW2_CLIENT_GATE=1 also runs the normal session gate without an account.
# OMNI_PW2_OFFLINE_DIAGNOSTIC=1 creates an isolated offline copy with a synthetic allowlist.
usage='Usage: real-prehistoric-world-2.sh PACK_DIR JAVA_17 APPROVED_TEST_EULA RESULTS_DIR [PORT=25704] [STARTUP_SECONDS=300]
       real-prehistoric-world-2.sh --join-readiness INVENTORY_JSON

The readiness report only reads STATUS evidence: it does not connect or sign in.'
die() { printf '%s\n' "$*" >&2; exit 1; }
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
join_readiness() {
  node - "$here" "$1" <<'NODE'
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const home = process.argv[2]
const input = process.argv[3]
const { canonicalInventory, fingerprint } = require(path.join(home, 'prehistoric-status.js'))
const { CORE } = require(path.join(home, '../client/policy.js'))
const reference = require(path.join(home, '../evidence/prehistoric-world-2-9.3.0.json'))

function readInventory () {
  const limit = 256 * 1024
  const fd = fs.openSync(input, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK)
  try {
    const stat = fs.fstatSync(fd)
    if (!stat.isFile() || stat.size > limit) throw Error()
    const bytes = Buffer.alloc(limit + 1)
    let size = 0
    for (let count; size <= limit && (count = fs.readSync(fd, bytes, size, bytes.length - size, null));) {
      size += count
    }
    if (size > limit) throw Error()
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)))
  } finally { fs.closeSync(fd) }
}

try {
  const status = readInventory()
  if (status.protocol !== 763 || status.fml !== 3 || status.truncated !== false ||
      !Array.isArray(status.mods) || !Array.isArray(status.channels) ||
      !status.mods.every(m => typeof m?.id === 'string' && (m.version === null || typeof m.version === 'string')) ||
      !status.channels.every(c => typeof c?.name === 'string' && typeof c.version === 'string' && typeof c.required === 'boolean')) throw Error()
  if (fingerprint(reference.inventory) !== reference.statusSha256) throw Error()
  const canonical = canonicalInventory(status)
  const sha = fingerprint(canonical)
  if (sha !== reference.statusSha256) {
    process.stderr.write('STATUS does not match the exact stock PW2 9.3.0 reference.\n')
    process.exitCode = 2
  } else {
    const required = status.channels.filter(channel => channel.required === false)
    const missing = required.filter(({ name, version }) => !Object.hasOwn(CORE, name) || CORE[name] !== version)
    process.stdout.write(JSON.stringify({
      mode: 'read-only-join-plan',
      inventoryMatchesLocalFixture: true,
      inventorySha256: sha,
      joinVerified: false,
      authenticationAttempted: false,
      requiredChannels: required.length,
      requiredChannelsMissingInCoreClient: missing.length,
      missingCoreCapabilities: missing.map(({ name, version }) => [name, version]).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
      controlClient: reference.officialClient,
      futureTest: {
        endpoint: '127.0.0.1',
        serverSettings: { 'online-mode': true, 'enforce-secure-profile': true, 'white-list': true, 'enforce-whitelist': true },
        prerequisites: [
          'Implement and validate every required client channel and registry without spoofing capabilities.',
          'Use the approved licensed Minecraft Java profile, allowlisted on the disposable server only.',
          'Use normal Microsoft authentication with an operator-owned private cache outside the workspace and evidence.',
          'Confirm the official PW2 client can join the same disposable server before testing OmniForge.'
        ],
        requiredEvidence: ['join_game', 'spawned', 'keepalive_received', 'clean_exit', 'join_after_reconnect', 'process_peak_rss']
      }
    }, null, 2) + '\n')
  }
} catch {
  process.stderr.write('Expected a complete local Forge STATUS inventory (JSON, at most 256 KiB).\n')
  process.exitCode = 2
}
NODE
}
if [[ "${1:-}" == --help ]]; then printf '%s\n' "$usage"; exit 0; fi
if [[ "${1:-}" == --join-readiness ]]; then
  [[ $# == 2 ]] || die "$usage"
  join_readiness "$2"
  exit
fi
[[ $# -ge 4 && $# -le 6 ]] || die "$usage"
pack=$(realpath -e -- "$1") || die 'Missing server pack fixture'
java=$(realpath -e -- "$2") || die 'Missing Java binary'
eula=$(realpath -e -- "$3") || die 'Missing approved test EULA file'
results=$(realpath -e -- "$4") || die 'Missing results folder'
port=${5:-25704}
seconds=${6:-300}
export_registries=${OMNI_PW2_EXPORT_REGISTRIES:-0}
readiness=${OMNI_PW2_JOIN_READINESS:-0}
client_gate=${OMNI_PW2_CLIENT_GATE:-0}
offline_diagnostic=${OMNI_PW2_OFFLINE_DIAGNOSTIC:-0}
login_manifest=${OMNI_PW2_EXPORT_LOGIN_MANIFEST:-0}
[[ "$export_registries" == 0 || "$export_registries" == 1 ]] || die "OMNI_PW2_EXPORT_REGISTRIES must be 0 or 1"
[[ "$readiness" == 0 || "$readiness" == 1 ]] || die "OMNI_PW2_JOIN_READINESS must be 0 or 1"
[[ "$login_manifest" == 0 || "$login_manifest" == 1 ]] || die "OMNI_PW2_EXPORT_LOGIN_MANIFEST must be 0 or 1"
[[ "$login_manifest" == 0 || "$export_registries" == 1 ]] || die "Login serialization metadata requires the isolated registry probe"
[[ "$client_gate" == 0 || ( "$client_gate" == 1 && "$readiness" == 1 ) ]] ||
  die "OMNI_PW2_CLIENT_GATE requires exact stock join readiness"
[[ "$offline_diagnostic" == 0 || ( "$offline_diagnostic" == 1 && "$readiness" == 1 && "$client_gate" == 0 ) ]] ||
  die 'OMNI_PW2_OFFLINE_DIAGNOSTIC requires exact stock readiness and no online client-gate mode'
[[ "$readiness:$export_registries" != 1:1 ]] || die "Join readiness requires the unmodified stock fixture (no registry probe mod)"
[[ -d "$pack" && -x "$java" && -f "$eula" && -d "$results" ]] || die "$usage"
[[ "$port" =~ ^[1-9][0-9]{0,4}$ ]] && (( port >= 1024 && port <= 65535 )) || die 'Invalid local port'
[[ "$seconds" =~ ^[1-9][0-9]{0,2}$ ]] && (( seconds >= 20 && seconds <= 900 )) || die 'Startup timeout must be 20–900 seconds'
[[ "$results" != "$pack" && "$results" != "$pack/"* ]] || die 'Results folder must be outside the fixture'
grep -Eq '^eula=true[[:space:]]*$' "$eula" || die 'Use an existing approved local test EULA'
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
if [[ "$export_registries" == 1 || "$readiness" == 1 ]]; then
  # Pin the exact stock SERVER JARs for either kind of retained evidence.
  expected=$(node -p 'require(process.argv[1]).activeServerJarsSha256' "$here/../evidence/prehistoric-world-2-9.3.0.json")
  actual=$(cd mods; find . -maxdepth 1 -type f -name '*.jar' -printf '%f\0' |
    LC_ALL=C sort -z | xargs -0 sha256sum -- | sha256sum | cut -d' ' -f1)
  [[ "$actual" == "$expected" ]] || die 'The original PW2 server JAR set differs from stock 9.3.0'
fi
if [[ "$export_registries" == 1 ]]; then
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
    "$javac" --release 17 -proc:none -cp "$java_cp" -d "$classes" \
      "$fixture/Pw2RegistryProbe.java" "$fixture/Pw2LoginManifest.java"
  env -u JAVA_TOOL_OPTIONS -u JDK_JAVA_OPTIONS -u _JAVA_OPTIONS \
    "$jar" --create --file mods/omni-pw2-local-registry-probe.jar -C "$classes" .
fi
session_auth=true
if [[ "$offline_diagnostic" == 1 ]]; then
  session_auth=false
  node "$here/pw2-offline-entry.js" --write-lab-allowlist whitelist.json
fi
cat > server.properties <<PROPS
server-ip=127.0.0.1
server-port=$port
enable-status=true
enable-query=false
enable-rcon=false
online-mode=$session_auth
enforce-secure-profile=$session_auth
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
  OMNI_PW2_EXPORT_LOGIN_MANIFEST="$login_manifest" \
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
  if [[ "$login_manifest" == 1 ]]; then
    [[ ! -e pw2-login-manifest.failed && -f pw2-login-manifest.tsv &&
       ! -L pw2-login-manifest.tsv && -s pw2-login-manifest.tsv ]] ||
      die "The test probe failed to export Forge login serialization metadata. See $console"
    [[ $(stat -c %s -- pw2-login-manifest.tsv) -le 262144 ]] ||
      die "The login serialization metadata exceeds the evidence size limit"
    LC_ALL=C awk -F '\t' '
      NR == 1 { if ($0 != "sequence\tchannel\tdiscriminator\tneeds_response\tbytes\tsha256") exit 1; next }
      NF != 6 || $1 !~ /^[0-9]+$/ || $1 != NR - 2 || $2 !~ /^[a-z0-9_.-]+:[a-z0-9_./-]+$/ ||
      ($3 != "-" && $3 !~ /^[0-9]+$/) || $4 !~ /^(true|false)$/ || $5 !~ /^[0-9]+$/ ||
      length($6) != 64 || $6 !~ /^[0-9a-f]+$/ { exit 1 }
      END { if (NR < 2) exit 1 }
    ' pw2-login-manifest.tsv || die "Unexpected format in Forge login serialization metadata"
    cp -- pw2-login-manifest.tsv "$run/"
    (cd "$run"; sha256sum pw2-login-manifest.tsv > pw2-login-manifest-sha256.txt)
  fi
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
if [[ "$client_gate" == 1 ]]; then
  timeout 30s node "$here/pw2-live-entry-gate.js" "$port" >"$run/client-gate.partial.json" ||
    die "Normal client gate test failed to produce evidence. See $console"
  mv -- "$run/client-gate.partial.json" "$run/client-gate.json"
fi
if [[ "$offline_diagnostic" == 1 ]]; then
  timeout 210s node "$here/pw2-offline-entry.js" "$port" >"$run/offline-entry.partial.json" ||
    die "Offline session failed to produce evidence. See $console"
  mv -- "$run/offline-entry.partial.json" "$run/offline-entry.json"
fi
stop_server || die "Forge did not shut down cleanly. See $console"
if [[ "$offline_diagnostic" == 1 ]]; then
  node "$here/pw2-offline-join-proof.js" "$run/offline-entry.json" "$console" >"$run/offline-join-proof.partial.json" ||
    die "Reported offline success was not corroborated by the native server. See $console"
  if [[ -s "$run/offline-join-proof.partial.json" ]]; then
    mv -- "$run/offline-join-proof.partial.json" "$run/offline-join-proof.json"
  else
    rm -f -- "$run/offline-join-proof.partial.json"
  fi
fi
mv -- "$run/inventory.partial.json" "$run/inventory.json"
if [[ "$readiness" == 1 ]]; then
  join_readiness "$run/inventory.json" >"$run/join-readiness.partial.json"
  mv -- "$run/join-readiness.partial.json" "$run/join-readiness.json"
fi
cat -- "$run/inventory.json"
