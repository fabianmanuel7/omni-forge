#!/usr/bin/env bash
# Offline packet POJO only. No channel, connection, client, slot, or worker is created.
set -euo pipefail
[[ $# == 2 ]] || { echo "Usage: $0 EXTRACTED_PW2_SERVER_ROOT JAVA17" >&2; exit 2; }
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
pack=$(realpath -e -- "$1")
java=$(realpath -e -- "$2")
mod="$pack/mods/inventorysorter-1.20.1-23.0.11.jar"
forge="$pack/libraries/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20-server.jar"
check() {
  local observed
  observed=$(sha256sum -- "$1")
  [[ ${observed%% *} == "$2" ]] || { echo "Unexpected JAR: $1" >&2; exit 1; }
}
check "$mod" 987bfb57aaaad23189c9747cb7177b8b20208f5fa1f23a09e442ed7711136263
check "$forge" 8936b063f89dbb10d1411769de1df72c130328072198f4863dde0a6b5ce218ca
libs=$(find "$pack/libraries" -type f -name '*.jar' | LC_ALL=C sort | paste -sd:)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cd "$tmp"
env -u JAVA_TOOL_OPTIONS -u JDK_JAVA_OPTIONS -u _JAVA_OPTIONS "$java" -XX:ActiveProcessorCount=1 -Xmx96m -cp "$forge:$mod:$libs" \
  "$here/pw2-inventory-sorter-java/Pw2InventorySorterProbe.java" | grep '^BODY '
