#!/usr/bin/env bash
# Exact original Art of Forging codecs, no game server or player.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libs="$(realpath "${1:?Forge 47.4.10 libraries directory}")"
mod="$(realpath "${2:?Art of Forging 1.8.5 JAR}")"
java_bin="${3:?absolute Java 17 runtime}"
[[ "$java_bin" = /* && -x "$java_bin" ]]
printf '7b2878d782970576be36d785fda1e505d36221e576f5d3fe974bbfe4c3af326c  %s\n' "$mod" | sha256sum -c
run="$(mktemp -d /tmp/omni-optional-compass-network-XXXXXXXX)"
cd "$run"
trap 'rm -rf "$run"' EXIT
forge="$libs/net/minecraftforge/forge/1.20.1-47.4.10/forge-1.20.1-47.4.10-server.jar"
srg="$libs/net/minecraft/server/1.20.1-20230612.114412/server-1.20.1-20230612.114412-srg.jar"
CP="$srg:$forge:$mod:$(find "$libs" -type f -name '*.jar' | sort | paste -sd:)"
java -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 -proc:none -cp "$CP" -d "$run" "$here/pack-optional-compass-network-probe.java"
"$java_bin" -cp "$run:$CP" PackOptionalCompassNetworkProbe
