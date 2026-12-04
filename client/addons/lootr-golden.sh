#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libs="${1:?Forge 47.4.10 libraries directory required}"
java="${2:?Java 17 binary required}"
compiler="${3:?JDK Java binary required}"
eula="${4:?Previously accepted local EULA file required}"
lootr="${5:?Lootr 0.7.35.94 JAR required}"
port="${6:-25588}"

[[ "$libs" = /* && "$java" = /* && "$compiler" = /* && "$lootr" = /* ]]
[[ -f "$libs/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt" && -x "$java" && -x "$compiler" ]]
[[ "$port" =~ ^[1-9][0-9]{3,4}$ ]] && (( port >= 1024 && port <= 65535 ))
grep -q '^eula=true[[:space:]]*$' "$eula"
sha="$(node -e 'console.log(require(process.argv[1]).MOD_SHA256)' "$here/lootr.js")"
printf '%s  %s\n' "$sha" "$lootr" | sha256sum -c -

run="$(mktemp -d /tmp/omni-lootr-proof-XXXXXXXX)"
echo "TEST_RUN=$run"
cp "$eula" "$run/eula.txt"
cd "$run"
mkdir -p mods config classes/META-INF samples
ln -s "$libs" libraries
cp "$lootr" mods/
printf 'versionCheck = false\n' > config/fml.toml
cat > server.properties <<CONF
server-ip=127.0.0.1
server-port=$port
online-mode=true
enable-query=false
enable-rcon=false
view-distance=3
simulation-distance=3
level-type=minecraft:flat
generate-structures=false
CONF
cat > LootrProbe.java <<'JAVA'
package omni.lootrprobe;
import java.nio.file.Path;
import java.nio.file.Files;
import java.util.UUID;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraft.core.BlockPos;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundCustomPayloadPacket;
import net.minecraftforge.registries.RegistryManager;
import noobanidus.mods.lootr.entity.LootrChestMinecartEntity;
import noobanidus.mods.lootr.network.PacketHandler;
import noobanidus.mods.lootr.network.OpenCart;
import noobanidus.mods.lootr.network.CloseCart;
import noobanidus.mods.lootr.network.UpdateModelData;
import io.netty.buffer.Unpooled;

@Mod("omnilootrprobe")
public final class LootrProbe {
  public LootrProbe() { MinecraftForge.EVENT_BUS.addListener(this::started); }
  private void encode(Object codec, java.lang.reflect.Method build, String name, Object packet) throws Exception {
    var buf = new FriendlyByteBuf(Unpooled.buffer());
    try {
      build.invoke(codec, packet, buf);
      byte[] bytes = new byte[buf.readableBytes()];
      buf.readBytes(bytes);
      Files.write(Path.of("samples", name+".bin"), bytes);
      System.out.println("OMNI_LOOTR_GOLDEN "+name+" "+bytes.length);
    } finally { buf.release(); }
  }
  private void started(ServerStartedEvent event) {
    try {
      var channel = PacketHandler.HANDLER;
      var field = channel.getClass().getDeclaredField("indexedCodec");
      field.setAccessible(true);
      var codec = field.get(channel);
      var build = codec.getClass().getMethod("build", Object.class, FriendlyByteBuf.class);
      encode(codec, build, "open", new OpenCart(733));
      encode(codec, build, "close", new CloseCart(733));
      encode(codec, build, "open-signed", new OpenCart(-733));
      encode(codec, build, "model", new UpdateModelData(new BlockPos(-77,-20,849)));
      encode(codec, build, "model-limits", new UpdateModelData(new BlockPos(-33554432,-2048,33554431)));

      // Exact Forge registry synchronization payload data. No assumed fixed
      // type ID: this changes with the installed registry and world.
      for (var registry : RegistryManager.generateRegistryPackets(false)) {
        if (registry.getRight().getRegistryName().toString().equals("minecraft:entity_type")) {
          var reg = registry.getRight().getSnapshot().getPacketData();
          var bytes = new byte[reg.readableBytes()];
          reg.getBytes(reg.readerIndex(), bytes);
          Files.write(Path.of("samples", "entity-registry.bin"), bytes);
        }
      }
      var world = event.getServer().m_129783_();
      var cart = new LootrChestMinecartEntity(world, 1.25, 64.5, -7.75);
      cart.m_20234_(733);
      cart.m_20084_(UUID.fromString("00112233-4455-6677-8899-aabbccddeeff"));
      cart.m_6001_(0.125, -0.25, 0.5);
      // Do not add or spawn a fake player/entity into the level. Obtain the
      // real Lootr entity class's official Forge spawn packet for inspection.
      var payload = (ClientboundCustomPayloadPacket) cart.m_5654_();
      if (!payload.getName().toString().equals("fml:play")) throw new IllegalStateException("Unexpected Forge channel");
      var wire = payload.getInternalData();
      var bytes = new byte[wire.readableBytes()];
      wire.getBytes(wire.readerIndex(), bytes);
      Files.write(Path.of("samples", "forge-cart-spawn.bin"), bytes);
      System.out.println("OMNI_LOOTR_GOLDEN forge-cart-spawn "+bytes.length);
    } catch (Exception e) { throw new IllegalStateException("Lootr wire encoder fixture failed", e); }
  }
}
JAVA
cat > classes/META-INF/mods.toml <<'TOML'
modLoader="javafml"
loaderVersion="[47,)"
license="MIT"
[[mods]]
modId="omnilootrprobe"
version="0.1"
displayName="Temporary Lootr Packet Encoder"
[[dependencies.omnilootrprobe]]
modId="lootr"
mandatory=true
versionRange="[0.7.35.94]"
ordering="AFTER"
side="BOTH"
TOML
classpath="$(find -L "$libs" -name '*.jar' -print | paste -sd:)"
"$compiler" -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 \
  -proc:none -classpath "$classpath:$lootr" -d classes LootrProbe.java
python3 - <<'PY'
from pathlib import Path
from zipfile import ZipFile
root=Path('classes')
with ZipFile('mods/lootr-wire-probe.jar','w') as z:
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
for _ in {1..80}; do
  grep -q '^OMNI_LOOTR_GOLDEN forge-cart-spawn ' server.log && break
  kill -0 "$server" || break
  sleep 1
done
grep -q '^OMNI_LOOTR_GOLDEN forge-cart-spawn ' server.log || { tail -40 server.log; exit 1; }
grep '^OMNI_LOOTR_GOLDEN ' server.log
node "$here/lootr-golden.js" "$run/samples"
