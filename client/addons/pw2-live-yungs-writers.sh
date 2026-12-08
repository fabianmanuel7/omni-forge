#!/usr/bin/env bash
# Standalone packet-writer proof. No server, account, network or generated world.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
pack=$(cd "${1:?existing extracted PW2 9.3.0 server pack}" && pwd)
jdk=$(cd "${2:?existing Java 17 JDK home}" && pwd)
lib=$pack/libraries
mod=$pack/mods/YungsCaveBiomes-1.20.1-Forge-2.0.5.jar
forge=$lib/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20
srg=$lib/net/minecraft/server/1.20.1-20230612.114412/server-1.20.1-20230612.114412-srg.jar
verify() { [[ $(sha256sum "$1" | cut -d' ' -f1) == "$2" ]] || { echo 'Unexpected input SHA-256' >&2; exit 1; }; }
verify "$mod" b799668cbbc0903e885f5b638119d0221186e5dbfe812eaf391f86ab8a97bd42
verify "$forge-universal.jar" 3b203ea6105326b8a6d7bea8327c2793dbffbaa8e574c9c6626fe6d787591874
verify "$forge-server.jar" 8936b063f89dbb10d1411769de1df72c130328072198f4863dde0a6b5ce218ca
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cd "$tmp"
cp="$mod:$forge-server.jar:$srg:$(find "$lib" -name '*.jar' | LC_ALL=C sort | paste -sd:)"
"$jdk/bin/javac" -source 17 -target 17 -proc:none -cp "$cp" -d "$tmp" "$here/yungs-cave-encoder.java"
"$jdk/bin/java" -Xmx160m -cp "$tmp:$cp" omniforge.fixture.YungsCaveEncoder > frames
printf '%s\n' 00c04ca00000000000402d0000000000004058480000000000 010100000017f24b25a0bb2df4b20000007c | diff -u - frames
"$jdk/bin/javap" -p -c -cp "$forge-universal.jar" net.minecraftforge.network.simple.IndexedMessageCodec > codec
grep -Fq 'FriendlyByteBuf.readUnsignedByte:()S' codec
p=com.yungnickyoung.minecraft.yungscavebiomes
"$jdk/bin/javap" -p -c -cp "$mod" "$p.module.NetworkModuleForge" > registration
[[ $(grep -Fc 'NetworkDirection.PLAY_TO_CLIENT:' registration) == 2 ]]
cat frames
