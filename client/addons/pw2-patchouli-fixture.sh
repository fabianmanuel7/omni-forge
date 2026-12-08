#!/usr/bin/env bash
# Java 17, no server or socket; exact mod body writer -> reader -> writer.
set -euo pipefail
[[ $# == 2 ]] || { echo "Usage: $0 EXTRACTED_PW2_SERVER_ROOT JAVA17" >&2; exit 2; }
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
pack=$(realpath -e -- "$1")
java=$(realpath -e -- "$2")
mod="$pack/mods/Patchouli-1.20.1-85-FORGE.jar"
forge="$pack/libraries/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20-server.jar"
check() { local got; got=$(sha256sum -- "$1"); [[ ${got%% *} == "$2" ]] || { echo "Unexpected JAR: $1" >&2; exit 1; }; }
check "$mod" 05f7b5d52f6b8f0fd7f8b4822fa07a192d1394d83a264309c9d221d6d4fd21c5
check "$forge" 8936b063f89dbb10d1411769de1df72c130328072198f4863dde0a6b5ce218ca
libs=$(find "$pack/libraries" -type f -name '*.jar' | LC_ALL=C sort | paste -sd:)
cd "${TMPDIR:-/tmp}"
env -u JAVA_TOOL_OPTIONS -u JDK_JAVA_OPTIONS -u _JAVA_OPTIONS "$java" -Xmx128m -cp "$forge:$mod:$libs" "$here/pw2-patchouli-probe.java" | grep '^OMNI_PW2_CODEC '
