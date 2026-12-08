#!/usr/bin/env bash
# Run the exact stock Java packet body codec without starting a server.
set -euo pipefail
[[ $# == 2 ]] || { echo "Usage: $0 EXTRACTED_PW2_SERVER_ROOT JAVA17" >&2; exit 2; }
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
pack=$(realpath -e -- "$1")
java=$(realpath -e -- "$2")
mod="$pack/mods/crafting-on-a-stick-1.20.1-1.1.5.jar"
forge="$pack/libraries/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20-server.jar"
check() {
  local observed
  observed=$(sha256sum -- "$1")
  [[ ${observed%% *} == "$2" ]] || { echo "Unexpected JAR: $1" >&2; exit 1; }
}
check "$mod" b66dada0efff8ce5e89ecf84fdeb7b38ef4d72f23fb89644dec7065690858eac
check "$forge" 8936b063f89dbb10d1411769de1df72c130328072198f4863dde0a6b5ce218ca
libraries=$(find "$pack/libraries" -type f -name '*.jar' | LC_ALL=C sort | paste -sd:)
cd "${TMPDIR:-/tmp}"
env -u JAVA_TOOL_OPTIONS -u JDK_JAVA_OPTIONS -u _JAVA_OPTIONS "$java" -Xmx128m -cp "$forge:$mod:$libraries" \
  "$here/Pw2CraftingOnAStickProbe.java" | grep '^OMNI_PW2_CODEC '
