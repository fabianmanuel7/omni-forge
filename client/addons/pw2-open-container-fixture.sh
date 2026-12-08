#!/usr/bin/env bash
# Offline detached codec witness, no sockets/world. Requires the pinned stock pack & JDK 17.
set -euo pipefail
[[ $# == 2 ]] || { echo "Usage: $0 EXTRACTED_PW2_SERVER_ROOT JAVA17" >&2; exit 2; }
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
pack=$(realpath -e -- "$1")
java=$(realpath -e -- "$2")
forge="$pack/libraries/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20-universal.jar"
server="$pack/libraries/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20-server.jar"
check() { local got; got=$(sha256sum -- "$1"); [[ ${got%% *} == "$2" ]] || { echo "Unexpected JAR: $1" >&2; exit 1; }; }
check "$server" 8936b063f89dbb10d1411769de1df72c130328072198f4863dde0a6b5ce218ca
check "$forge" 3b203ea6105326b8a6d7bea8327c2793dbffbaa8e574c9c6626fe6d787591874
libs=$(find "$pack/libraries" -type f -name '*.jar' | LC_ALL=C sort | paste -sd:)
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
cd "$scratch"
env -u JAVA_TOOL_OPTIONS -u JDK_JAVA_OPTIONS -u _JAVA_OPTIONS "$java" -Xmx96m -cp "$server:$forge:$libs" "$here/pw2-open-container-probe.java" | grep '^OMNI_PW2_OPEN '
