#!/usr/bin/env bash
# Compare fixed projections to original Java codecs; no server or login.
set -euo pipefail
[[ $# == 2 ]] || { echo "Usage: $0 PACK_ROOT JAVA17" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
pack=$(realpath -e -- "$1")
java=$(realpath -e -- "$2")
java_version=$("$java" -version 2>&1)
[[ "$java_version" =~ version\ \"17([.+\"]|$) ]] || { echo 'Java 17 required' >&2; exit 2; }
libs="$pack/libraries"
forge="$libs/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20-server.jar"
create="$pack/mods/create-1.20.1-6.0.8.jar"
rails="$pack/mods/Steam_Rails-1.7.3+forge-mc1.20.1.jar"
[[ -f "$forge" ]] || { echo 'Forge 47.4.20 server JAR required' >&2; exit 2; }
printf '%s  %s\n' \
  6fbb910c367dbce8e4fc7e5bf64b6edd4de980906ed00af8e47e4af843c0d9b0 "$create" \
  0e98b72472ff78464f6e69025bb47f942e7f66a976382fbb87ceff765a8b00cf "$rails" |
  sha256sum --check --status
run=$(mktemp -d)
trap 'rm -rf -- "$run"' EXIT
cd "$run"
unzip -p "$create" META-INF/jarjar/Ponder-Forge-1.20.1-1.0.91.jar > ponder.jar
cp="$forge:$create:$rails:$run/ponder.jar:$(find "$libs" -type f -name '*.jar' | LC_ALL=C sort | paste -sd:)"
printf '%s\n' '<?xml version="1.0" encoding="UTF-8"?><Configuration status="OFF"><Loggers><Root level="off"/></Loggers></Configuration>' > log4j2.xml
"$java" "-Dlog4j.configurationFile=$run/log4j2.xml" --class-path "$cp" "$here/create-startup-extra-probe.java" |
  diff -u "$here/create-startup-pw2.golden.txt" -
printf '%s\n' 'PW2 Create/Railways golden matched 13 frames'
