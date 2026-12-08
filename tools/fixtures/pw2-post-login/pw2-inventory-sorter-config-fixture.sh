#!/usr/bin/env bash
# Run an offline source-mode Java 17 probe with the exact original Forge/mod/NightConfig classes.
set -euo pipefail
[[ $# == 2 || $# == 3 ]] || { echo "Usage: $0 EXTRACTED_PW2_ROOT JAVA17 [LAB_SERVERCONFIG_TOML]" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
fixture=$(realpath -e "$here/../../../evidence/fixtures/pw2-inventory-sorter-config")
pack=$(realpath -e "$1")
java=$(realpath -e "$2")
inputs=("$fixture/empty.synthetic.toml" "$fixture/changed.synthetic.toml")
if [[ $# == 3 ]]; then inputs+=("$(realpath -e "$3")"); fi
mod="$pack/mods/inventorysorter-1.20.1-23.0.11.jar"
forge="$pack/libraries/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20-server.jar"
night="$pack/libraries/com/electronwill/night-config"
check() {
  local observed
  observed=$(sha256sum -- "$1")
  [[ ${observed%% *} == "$2" ]] || { echo "Unexpected JAR digest: $1" >&2; exit 1; }
}
check "$mod" 987bfb57aaaad23189c9747cb7177b8b20208f5fa1f23a09e442ed7711136263
check "$forge" 8936b063f89dbb10d1411769de1df72c130328072198f4863dde0a6b5ce218ca
check "$night/core/3.6.4/core-3.6.4.jar" 1bc71c67b54ba9c8e5030b3ddaef7dee16ae43fee6850368f76b0cffef819700
check "$night/toml/3.6.4/toml-3.6.4.jar" 3cb3d0ef3352e204cda68215fbe41afdc7f56425ef4fd8e84006964a656117d4
libs=$(find "$pack/libraries" -type f -name '*.jar' | LC_ALL=C sort | paste -sd:)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cd "$tmp"
env -u JAVA_TOOL_OPTIONS -u JDK_JAVA_OPTIONS -u _JAVA_OPTIONS "$java" -XX:ActiveProcessorCount=1 -Xmx96m \
  -cp "$forge:$mod:$libs" "$here/Pw2InventorySorterConfigProbe.java" "${inputs[@]}" |
  grep -E '^(empty\.synthetic\.toml|changed\.synthetic\.toml|STOCK_SCHEMA)[[:space:]]'
