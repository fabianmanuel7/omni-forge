#!/usr/bin/env bash
set -euo pipefail
pack=$(realpath "${1:?usage: bash pw2-supermartijn-fixture.sh PACK_DIR JAVA17_HOME}")
jdk=$(realpath "${2:?missing Java 17 home}")
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
libs="$pack/libraries"
forge="$libs/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20-server.jar"
config="$pack/mods/supermartijn642configlib-1.1.8-forge-mc1.20.jar"
archeology="$pack/mods/betterarcheology-1.2.1-1.20.1.jar"
for f in "$forge" "$config" "$archeology"; do [[ -f "$f" ]] || exit 1; done
cp="$forge:$config:$archeology:$(find "$libs" -type f -name '*.jar' | LC_ALL=C sort | paste -sd:)"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/data" "$tmp/nondefault" "$tmp/classes"
unset JAVA_TOOL_OPTIONS JDK_JAVA_OPTIONS _JAVA_OPTIONS
"$jdk/bin/javac" --release 17 -proc:none -cp "$cp" -d "$tmp/classes" "$here/pw2-supermartijn-encoder.java"
(cd "$tmp"; timeout 10s "$jdk/bin/java" -cp "$tmp/classes:$cp" omniforge.fixture.Pw2SupermartijnEncoder "$tmp/data" > writer.out)
(cd "$tmp"; timeout 10s "$jdk/bin/java" -cp "$tmp/classes:$cp" omniforge.fixture.Pw2SupermartijnEncoder "$tmp/nondefault" nondefault >> writer.out)
grep -E '^[a-f0-9]+$' "$tmp/writer.out"
