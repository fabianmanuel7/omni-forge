#!/usr/bin/env bash
set -euo pipefail
[[ $# == 2 ]] || { echo "Usage: $0 EXTRACTED_PW2_SERVER_ROOT JAVA17" >&2; exit 2; }
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
pack=$(realpath -e -- "$1")
java=$(realpath -e -- "$2")
mod="$pack/mods/endermanoverhaul-forge-1.20.1-1.0.4.jar"
lib="$pack/mods/resourcefullib-forge-1.20.1-2.1.29.jar"
gecko="$pack/mods/geckolib-forge-1.20.1-4.8.6.jar"
forge="$pack/libraries/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20-server.jar"
uforge="$pack/libraries/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20-universal.jar"
check() { local got; got=$(sha256sum -- "$1"); [[ ${got%% *} == "$2" ]] || { echo "Unexpected JAR: $1" >&2; exit 1; }; }
check "$mod" 18f9f0bf3a9b4f77ad6913c28ccb927cde24f5d19524152cfe79ebb3dcccacc5
check "$lib" b13afb95231d88e1caea5a045967e0fc291b29020b0d26ad39e6f9e9a551fee8
check "$gecko" 6a7b96faf47ff6f925a0934795a3a61fca098fb82881f5be5b48bb6e18ab4019
check "$forge" 8936b063f89dbb10d1411769de1df72c130328072198f4863dde0a6b5ce218ca
check "$uforge" 3b203ea6105326b8a6d7bea8327c2793dbffbaa8e574c9c6626fe6d787591874
libs=$(find "$pack/libraries" -type f -name '*.jar' | LC_ALL=C sort | paste -sd:)
scratch=$(mktemp -d); trap 'rm -rf -- "$scratch"' EXIT
cd "$scratch"
env -u JAVA_TOOL_OPTIONS -u JDK_JAVA_OPTIONS -u _JAVA_OPTIONS "$java" -Xmx128m -cp "$forge:$mod:$lib:$gecko:$libs" "$here/pw2-enderman-flash-probe.java" |
  grep '^OMNI_PW2_ENDERMAN_FLASH '
