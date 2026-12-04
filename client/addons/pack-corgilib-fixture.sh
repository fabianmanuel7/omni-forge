#!/usr/bin/env bash
# Compile and run only the offline CorgiLib/Forge codec; no game server starts.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libs="$(realpath "${1:?Forge 47.4.10 libraries directory}")"
mod="$(realpath "${2:?Corgilib 4.0.3.5 JAR}")"
java_bin="${3:?absolute Java 17 runtime}"
[[ "$java_bin" = /* && -x "$java_bin" ]]
printf '6879c214e0793278e14105b70d085ba218551c39daa78c846273030278bef350  %s\n' "$mod" | sha256sum -c
run="$(mktemp -d /tmp/omni-corgilib-packet-XXXXXXXX)"
cd "$run"
trap 'rm -rf "$run"' EXIT
forge="$libs/net/minecraftforge/forge/1.20.1-47.4.10/forge-1.20.1-47.4.10-server.jar"
CP="$forge:$mod:$(find "$libs" -type f -name '*.jar' | sort | paste -sd:)"
java -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 -proc:none -cp "$CP" -d "$run" "$here/pack-corgilib-probe.java"
"$java_bin" -cp "$run:$CP" PackCorgilibProbe
