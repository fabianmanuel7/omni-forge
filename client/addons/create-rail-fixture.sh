#!/usr/bin/env bash
# Pin original SRG/Forge/Create classes and run only offline packet codecs.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libs="$(realpath "${1:?Forge 47.4.10 libraries directory}")"
mod="$(realpath "${2:?Create 6.0.8 JAR}")"
java_bin="${3:?absolute Java 17 runtime}"
[[ "$java_bin" = /* && -x "$java_bin" ]]
printf '6fbb910c367dbce8e4fc7e5bf64b6edd4de980906ed00af8e47e4af843c0d9b0  %s\n' "$mod" | sha256sum -c
run="$(mktemp -d /tmp/omni-create-rail-XXXXXXXX)"
cd "$run"
trap 'rm -rf "$run"' EXIT
forge="$libs/net/minecraftforge/forge/1.20.1-47.4.10/forge-1.20.1-47.4.10-server.jar"
srg="$libs/net/minecraft/server/1.20.1-20230612.114412/server-1.20.1-20230612.114412-srg.jar"
unzip -p "$mod" 'META-INF/jarjar/Ponder-Forge-1.20.1-1.0.91.jar' > "$run/ponder.jar"
CP="$srg:$forge:$mod:$run/ponder.jar:$(find "$libs" -type f -name '*.jar' | sort | paste -sd:)"
java -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 -proc:none -cp "$CP" -d "$run" "$here/create-rail-probe.java"
"$java_bin" -cp "$run:$CP" CreateRailProbe
