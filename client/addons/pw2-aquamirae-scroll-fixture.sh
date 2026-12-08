#!/usr/bin/env bash
# No server, socket, client renderer or audio device. Original mod and Forge codecs.
set -euo pipefail
[[ $# == 2 ]] || { echo "Usage: $0 EXTRACTED_PW2_SERVER_ROOT JAVA17" >&2; exit 2; }
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
pack=$(realpath -e -- "$1")
java=$(realpath -e -- "$2")
mod="$pack/mods/aquamirae-forge-1.20.1-6.4.0.jar"
forge="$pack/libraries/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20-server.jar"
uforge="$pack/libraries/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20-universal.jar"
check() { local got; got=$(sha256sum -- "$1"); [[ ${got%% *} == "$2" ]] || { echo "Unexpected JAR: $1" >&2; exit 1; }; }
check "$mod" 1a9c845ba2e1fe0bbf321a66453e26e62bb6b528849be2f8281db9f17a0c7aca
check "$forge" 8936b063f89dbb10d1411769de1df72c130328072198f4863dde0a6b5ce218ca
check "$uforge" 3b203ea6105326b8a6d7bea8327c2793dbffbaa8e574c9c6626fe6d787591874
libs=$(find "$pack/libraries" -type f -name '*.jar' | LC_ALL=C sort | paste -sd:)
scratch=$(mktemp -d); trap 'rm -rf -- "$scratch"' EXIT
cd "$scratch"
env -u JAVA_TOOL_OPTIONS -u JDK_JAVA_OPTIONS -u _JAVA_OPTIONS "$java" -Xmx128m -cp "$forge:$mod:$libs" "$here/pw2-aquamirae-scroll-probe.java" |
  grep '^OMNI_PW2_AQUAMIRAE '
