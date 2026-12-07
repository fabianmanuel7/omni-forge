#!/usr/bin/env bash
# Generate receive/send codec samples from the exact PW2 JARs without a server.
set -euo pipefail
[[ $# == 2 ]] || { echo "Usage: $0 EXTRACTED_PW2_SERVER_ROOT JAVA17" >&2; exit 2; }
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
pack=$(realpath -e -- "$1")
java=$(realpath -e -- "$2")
forge="$pack/libraries/net/minecraftforge/forge/1.20.1-47.4.20"
comforts="$pack/mods/comforts-forge-6.4.0+1.20.1.jar"
polymorph="$pack/mods/polymorph-forge-0.49.11+1.20.1.jar"
check() {
  local observed
  observed=$(sha256sum -- "$1")
  [[ ${observed%% *} == "$2" ]] || { echo "Unexpected JAR: $1" >&2; exit 1; }
}
check "$comforts" 56398103e0e3821c98f21a5b556d57deb0686b9f50868b4278ecb73cc9d2f42c
check "$polymorph" cb633f3a3220ccfd00efbb57fb37bf7be44b5266195103af26add462fa71d86a
check "$forge/forge-1.20.1-47.4.20-server.jar" 8936b063f89dbb10d1411769de1df72c130328072198f4863dde0a6b5ce218ca
cp="$forge/forge-1.20.1-47.4.20-server.jar:$comforts:$polymorph:$(find "$pack/libraries" -type f -name '*.jar' | LC_ALL=C sort | paste -sd:)"
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
cd "$scratch"
env -u JAVA_TOOL_OPTIONS -u JDK_JAVA_OPTIONS -u _JAVA_OPTIONS "$java" -Xmx128m -cp "$cp" "$here/Pw2PolymorphComfortsProbe.java" | grep '^OMNI_PW2_CODEC '
