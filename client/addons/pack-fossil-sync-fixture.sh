#!/usr/bin/env bash
# Run the pinned original Fossil Minecraft codecs offline; no game server.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libs="$(realpath "${1:?Forge 47.4.10 libraries directory}")"
fossil="$(realpath "${2:?Fossil Forge 9.3.4.0 JAR}")"
architectury="$(realpath "${3:?Architectury Forge 9.2.14 JAR}")"
java_bin="${4:?absolute Java 17 runtime}"
[[ "$java_bin" = /* && -x "$java_bin" ]]
printf 'e880ec182c1609ee85d56fc90df8017c75d095c4e2befab6581290a22f62ca03  %s\n' "$fossil" | sha256sum -c
printf '218b471d0b8a1f6cda14cfc1beb9eeb0df54304500acc6c5613d9b88ec65d9af  %s\n' "$architectury" | sha256sum -c
run="$(mktemp -d /tmp/omni-fossil-sync-codecs-XXXXXXXX)"
cd "$run"
trap 'rm -rf "$run"' EXIT
forge="$libs/net/minecraftforge/forge/1.20.1-47.4.10/forge-1.20.1-47.4.10-server.jar"
srg="$libs/net/minecraft/server/1.20.1-20230612.114412/server-1.20.1-20230612.114412-srg.jar"
CP="$srg:$forge:$fossil:$architectury:$(find "$libs" -type f -name '*.jar' | sort | paste -sd:)"
java -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 -proc:none -cp "$CP" -d "$run" "$here/pack-fossil-sync-probe.java"
"$java_bin" -cp "$run:$CP" PackFossilSyncProbe
