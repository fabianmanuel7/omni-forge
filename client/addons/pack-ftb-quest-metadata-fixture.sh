#!/usr/bin/env bash
# Original FTB metadata writers and readers. No world, socket, or GUI is started.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libs="$(realpath "${1:?Forge 47.4.10 libraries directory}")"
mods="$(realpath "${2:?pinned FTB modpack JAR directory}")"
java_bin="${3:?absolute Java 17 runtime}"
[[ "$java_bin" = /* && -x "$java_bin" ]]
printf '9ea9d159a78a2724cfe0457b024680fdb52a2126eff9cfa5280a30578f647a68  %s\n' "$mods/ftb-quests-forge-2001.4.22.jar" | sha256sum -c
printf '41810281b65336265cae2c88412022d02f2f0a3f28c66a06173d86f98acf14a7  %s\n' "$mods/ftb-library-forge-2001.2.13.jar" | sha256sum -c
run="$(mktemp -d /tmp/omni-ftb-metadata-XXXXXXXX)"
cd "$run"
trap 'rm -rf "$run"' EXIT
forge="$libs/net/minecraftforge/forge/1.20.1-47.4.10/forge-1.20.1-47.4.10-server.jar"
srg="$libs/net/minecraft/server/1.20.1-20230612.114412/server-1.20.1-20230612.114412-srg.jar"
modcp="$(find "$mods" -maxdepth 1 \( -name 'ftb-*jar' -o -name 'architectury-*jar' \) | sort | paste -sd:)"
CP="$srg:$forge:$modcp:$(find "$libs" -name '*.jar' | sort | paste -sd:)"
mkdir -p stubs/net/minecraft/client/renderer/texture stubs/net/minecraft/client/gui/components/toasts
# Class-linkage signatures only; original FTB icon strings/packet serializers
# remain unmodified. The fixture does not execute renderer or toast methods.
cat > stubs/net/minecraft/client/renderer/texture/AbstractTexture.java <<'JAVA'
package net.minecraft.client.renderer.texture;
public class AbstractTexture {}
JAVA
cat > stubs/net/minecraft/client/renderer/texture/SimpleTexture.java <<'JAVA'
package net.minecraft.client.renderer.texture;
import net.minecraft.resources.ResourceLocation;
public class SimpleTexture extends AbstractTexture {
    public SimpleTexture(ResourceLocation id) { throw new UnsupportedOperationException("fixture does not render"); }
}
JAVA
cat > stubs/net/minecraft/client/gui/GuiGraphics.java <<'JAVA'
package net.minecraft.client.gui;
public class GuiGraphics {}
JAVA
cat > stubs/net/minecraft/client/gui/components/toasts/Toast.java <<'JAVA'
package net.minecraft.client.gui.components.toasts;
public interface Toast {}
JAVA
mapfile -t stubs < <(find stubs -name '*.java' | sort)
java -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 -proc:none -cp "$CP" -d "$run" "${stubs[@]}" "$here/pack-ftb-quest-metadata-probe.java"
"$java_bin" -cp "$run:$CP" PackFtbQuestMetadataProbe | sed -n 's/.*METADATA_HEX //p' > actual.hex
cmp "$here/pack-ftb-quest-metadata.hex" actual.hex
printf 'Original Java full graph metadata verified (%s hexadecimal characters).\n' "$(tr -d '\n' < actual.hex | wc -c)"
