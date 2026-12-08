#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
pack=$(cd "${1:?existing exact stock PW2 9.3.0}" && pwd)
jdk=$(cd "${2:?Java 17 JDK home}" && pwd)
lib=$pack/libraries
mod=$pack/mods/soul-fire-d-forge-1.20.1-4.0.11.jar
cob=$pack/mods/cobweb-forge-1.20.1-1.0.1.jar
sup=$pack/mods/supplementaries-1.20-3.1.45-forge.jar
forge=$lib/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20
srg=$lib/net/minecraft/server/1.20.1-20230612.114412/server-1.20.1-20230612.114412-srg.jar
verify() { test "$(sha256sum "$1" | cut -d' ' -f1)" = "$2" || { echo 'Unexpected input SHA-256' >&2; exit 1; }; }
verify "$mod" e9b20bc98b30a6186bf6fc5521e9b130b1d0a1e20e9588cf438f56e81ba07380
verify "$sup" 120608f1a43a63701ba24f42f3d3fe2baa9e846b22d2483a5c5b3614c4e3bdca
verify "$cob" 93771b365320a08d0516633afb210f36f5aa20c0906dc4f1ead394250f660736
verify "$srg" cba463381db0c98d6da71ab879c8eee4e66146cb1af5449cf1525f159f56bba2
verify "$forge-universal.jar" 3b203ea6105326b8a6d7bea8327c2793dbffbaa8e574c9c6626fe6d787591874
verify "$forge-server.jar" 8936b063f89dbb10d1411769de1df72c130328072198f4863dde0a6b5ce218ca
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cd "$tmp"
# Prefer vanilla bootstrap classes so untransformed Forge registries never launch.
# Use the real Forge ResourceLocation with public validator methods (not a mock).
unzip -q "$forge-server.jar" 'net/minecraft/resources/ResourceLocation*.class'
cp=".:$srg:$mod:$cob:$sup:$forge-server.jar:$(find "$lib" -name '*.jar' | LC_ALL=C sort | paste -sd:)"
"$jdk/bin/javac" -proc:none -source 17 -target 17 -cp "$cp" -d . "$here"/{SoulWire,WireContext}.java
"$jdk/bin/java" -XX:ActiveProcessorCount=2 -Xmx360m -cp "$cp" omniforge.fixture.SoulWire > trace
sed -n 's/.*SOUL_FIXTURE=//p' trace > actual
diff -u "$here/golden.txt" actual
cat actual
