#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libs="${1:?Forge 47.4.10 libraries directory required}"
java="${2:?Java 17 binary required}"
compiler="${3:?JDK Java binary with compiler required}"
eula="${4:?Previously accepted local EULA file required}"
patchouli="${5:?Patchouli 1.20.1-85-FORGE JAR required}"
port="${6:-25586}"

[[ "$libs" = /* && "$java" = /* && "$compiler" = /* && "$patchouli" = /* ]]
[[ -f "$libs/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt" && -x "$java" && -x "$compiler" ]]
[[ "$port" =~ ^[1-9][0-9]{3,4}$ ]] && (( port >= 1024 && port <= 65535 ))
grep -q '^eula=true[[:space:]]*$' "$eula"
sha="$(node -e 'console.log(require(process.argv[1]).MOD_SHA256)' "$here/patchouli.js")"
printf '%s  %s\n' "$sha" "$patchouli" | sha256sum -c -

run="$(mktemp -d /tmp/omni-patchouli-proof-XXXXXXXX)"
echo "TEST_RUN=$run"
cp "$eula" "$run/eula.txt"
cd "$run"
mkdir -p mods config classes/META-INF world/datapacks/probe/data/omni/recipes
mkdir -p patchouli_books/omni_fixture/en_us/{categories,entries/fixtures}
ln -s "$libs" libraries
cp "$patchouli" mods/
printf 'versionCheck = false\n' > config/fml.toml
cat > server.properties <<CONF
server-ip=127.0.0.1
server-port=$port
online-mode=false
enforce-secure-profile=false
enable-query=false
enable-rcon=false
gamemode=spectator
force-gamemode=true
view-distance=3
simulation-distance=3
level-type=minecraft:flat
generate-structures=false
CONF

cat > patchouli_books/omni_fixture/book.json <<'BOOK'
{"name":"Omni local fixture","landing_text":"Read-only protocol check","version":1}
BOOK
cat > patchouli_books/omni_fixture/en_us/categories/fixture.json <<'CAT'
{"name":"Fixture","description":"Local protocol tests","icon":"minecraft:book"}
CAT
cat > patchouli_books/omni_fixture/en_us/entries/fixtures/entry.json <<'ENTRY'
{"name":"Fixture","category":"patchouli:fixture","icon":"minecraft:book","pages":[{"type":"patchouli:text","text":"0"},{"type":"patchouli:text","text":"1"},{"type":"patchouli:text","text":"2"}]}
ENTRY
cat > world/datapacks/probe/pack.mcmeta <<'PACK'
{"pack":{"pack_format":15,"description":"Isolated Patchouli recipe protocol check"}}
PACK
cat > world/datapacks/probe/data/omni/recipes/patchouli_shaped.json <<'SHAPED'
{"type":"patchouli:shaped_book_recipe","pattern":["A"],"key":{"A":{"item":"minecraft:stick"}},"book":"patchouli:omni_fixture"}
SHAPED
cat > world/datapacks/probe/data/omni/recipes/patchouli_shapeless.json <<'SHAPELESS'
{"type":"patchouli:shapeless_book_recipe","ingredients":[{"item":"minecraft:paper"}],"book":"patchouli:omni_fixture"}
SHAPELESS

# Supplies test events through the exact mod's own Java senders. It does
# not register any network channel, alter authentication, or run commands.
cat > PatchouliProbe.java <<'JAVA'
package omni.patchouliprobe;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.entity.player.PlayerEvent;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.resources.ResourceLocation;
import vazkii.patchouli.forge.network.ForgeMessageOpenBookGui;
import vazkii.patchouli.forge.network.ForgeMessageReloadBookContents;

@Mod("omnipatchouliprobe")
public final class PatchouliProbe {
  private MinecraftServer server;
  public PatchouliProbe() {
    MinecraftForge.EVENT_BUS.addListener(this::started);
    MinecraftForge.EVENT_BUS.addListener(this::joined);
  }
  private void started(ServerStartedEvent event) { this.server = event.getServer(); }
  private void joined(PlayerEvent.PlayerLoggedInEvent event) {
    if (!(event.getEntity() instanceof ServerPlayer player) || server == null) return;
    final var book = new ResourceLocation("patchouli", "omni_fixture");
    final var entry = new ResourceLocation("patchouli", "fixtures/entry");
    ForgeMessageOpenBookGui.send(player, book, null, 0);
    ForgeMessageReloadBookContents.sendToAll(server);
    ForgeMessageOpenBookGui.send(player, book, entry, 2);
    System.out.println("OMNI_PATCHOULI_SENT_INDEX_RELOAD_ENTRY");
  }
}
JAVA
cat > classes/META-INF/mods.toml <<'TOML'
modLoader="javafml"
loaderVersion="[47,)"
license="MIT"
[[mods]]
modId="omnipatchouliprobe"
version="0.1"
displayName="Temporary Patchouli Packet Probe"
[[dependencies.omnipatchouliprobe]]
modId="patchouli"
mandatory=true
versionRange="[1.20.1-85-FORGE]"
ordering="AFTER"
side="BOTH"
TOML
classpath="$(find -L "$libs" -name '*.jar' -print | paste -sd:)"
"$compiler" -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 \
  -proc:none -classpath "$classpath:$patchouli" -d classes PatchouliProbe.java
python3 - <<'PY'
from pathlib import Path
from zipfile import ZipFile
root=Path('classes')
with ZipFile('mods/patchouli-wire-probe.jar','w') as z:
    for p in root.rglob('*'):
        if p.is_file():
            z.write(p,p.relative_to(root))
PY

mkfifo admin-console
exec 3<>admin-console
"$java" -Xmx900m -XX:ActiveProcessorCount=2 @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 > server.log 2>&1 &
server=$!
cleanup () {
  if kill -0 "$server" 2>/dev/null; then
    printf 'stop\n' >&3 || true
    for _ in {1..30}; do kill -0 "$server" 2>/dev/null || break; sleep .2; done
    kill "$server" 2>/dev/null || true
  fi
  wait "$server" || true
}
trap cleanup EXIT
for _ in {1..75}; do
  grep -q 'Done (' server.log && break
  kill -0 "$server" || break
  sleep 1
done
grep -q 'Done (' server.log || { tail -40 server.log; exit 1; }
node "$here/patchouli-local.js" "$port" 27 | tee client.jsonl
grep -E '^OMNI_PATCHOULI_SENT_INDEX_RELOAD_ENTRY$|PatchouliLocal joined the game|PatchouliLocal left the game' server.log
