#!/usr/bin/env bash
# No server/world/socket. Only the original stock OnBountyComplete reader and writer.
set -euo pipefail
[[ $# == 2 ]] || { echo "Usage: $0 EXTRACTED_PW2_SERVER_ROOT JAVA17" >&2; exit 2; }
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
pack=$(realpath -e -- "$1")
java=$(realpath -e -- "$2")
mod="$pack/mods/Kambrik-6.1.1+1.20.1-forge.jar"
bountiful="$pack/mods/Bountiful-6.0.4+1.20.1-forge.jar"
kotlin="$pack/mods/kotlinforforge-4.13.0-all.jar"
forge="$pack/libraries/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20-server.jar"
check() { local got; got=$(sha256sum -- "$1"); [[ ${got%% *} == "$2" ]] || { echo "Unexpected JAR: $1" >&2; exit 1; }; }
check "$mod" 37d0c2b03a1f3aacb30498d67c35adaca99dc9ecd30f66f383016f4cbc85be8e
check "$bountiful" ba171d8cf146faa138563b4b7114742e1589fc444fce7503a1779eb80a8a4765
check "$kotlin" 519df112f1341b6d715c53a86700ce9ae448b6ce48ca9f5b67c470344d9d3e5e
check "$forge" 8936b063f89dbb10d1411769de1df72c130328072198f4863dde0a6b5ce218ca
# A plain JVM lacks ModLauncher. The dedicated server's original unpatched
# SRG vanilla registry boots standalone; the registered, transformed Forge
# comparison is available separately through captureLoaded() in the stock lab.
srg="$pack/libraries/net/minecraft/server/1.20.1-20230612.114412/server-1.20.1-20230612.114412-srg.jar"
check "$srg" cba463381db0c98d6da71ab879c8eee4e66146cb1af5449cf1525f159f56bba2
libs=$(find "$pack/libraries" -type f -name '*.jar' | LC_ALL=C sort | paste -sd:)
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
cd "$scratch"
env -u JAVA_TOOL_OPTIONS -u JDK_JAVA_OPTIONS -u _JAVA_OPTIONS "$java" -Xmx192m -cp "$srg:$forge:$bountiful:$mod:$kotlin:$libs" "$here/pw2-bountiful-alert-java/Pw2BountifulAlertProbe.java" | grep '^OMNI_PW2_BOUNTIFUL_ALERT '
