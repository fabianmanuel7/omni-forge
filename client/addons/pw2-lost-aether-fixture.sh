#!/usr/bin/env bash
set -euo pipefail
[[ $# == 2 ]] || { echo "Usage: $0 EXACT_PW2_SERVER_ROOT JAVA17" >&2; exit 2; }
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
pack=$(realpath -e -- "$1")
java=$(realpath -e -- "$2")
mod="$pack/mods/lost_aether_content-1.20.1-1.2.3.jar"
forgebase="$pack/libraries/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20"
check() { local r; r=$(sha256sum -- "$1"); [[ ${r%% *} == "$2" ]] || { echo "Unexpected $1" >&2; exit 1; }; }
check "$mod" 699cc6fed1ddf8f46becb169f0ffc38acf4a3e93fcdf7f7cdf1ce28deff15505
check "$forgebase-server.jar" 8936b063f89dbb10d1411769de1df72c130328072198f4863dde0a6b5ce218ca
check "$forgebase-universal.jar" 3b203ea6105326b8a6d7bea8327c2793dbffbaa8e574c9c6626fe6d787591874
libs=$(find "$pack/libraries" -name '*.jar' -type f | LC_ALL=C sort | paste -sd:)
tmp=$(mktemp -d); trap 'rm -rf -- "$tmp"' EXIT; cd "$tmp"
env -u JAVA_TOOL_OPTIONS -u JDK_JAVA_OPTIONS -u _JAVA_OPTIONS "$java" -XX:ActiveProcessorCount=1 -Xmx128m -cp "$forgebase-server.jar:$forgebase-universal.jar:$mod:$libs" "$here/pw2-lost-aether-probe.java" | grep -E '^(WING|PLAYER) '
