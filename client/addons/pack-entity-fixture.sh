#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
libs="${1:?Forge 47.4.10 libraries directory required}"
java="${2:?Java 17 binary required}"
compiler="${3:?JDK Java binary required}"
eula="${4:?Accepted local EULA file required}"
create="${5:?Create 6.0.8 JAR required}"
lootr="${6:?Lootr 0.7.35.94 JAR required}"
atlas="${7:?Real Java pack TSV required}"
port="${8:-25589}"

[[ "$libs" = /* && "$java" = /* && "$compiler" = /* && "$create" = /* && "$lootr" = /* && "$atlas" = /* ]]
[[ -f "$libs/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt" && -x "$java" && -x "$compiler" && -f "$atlas" ]]
[[ "$port" =~ ^[1-9][0-9]{3,4}$ ]] && (( port >= 1024 && port <= 65535 ))
grep -q '^eula=true[[:space:]]*$' "$eula"
printf '%s  %s\n' 6fbb910c367dbce8e4fc7e5bf64b6edd4de980906ed00af8e47e4af843c0d9b0 "$create" \
  01200ee5889e6bcc3c5fa8f32b7b49a4bd58e653699eeb655c6f2dd314e3ce51 "$lootr" | sha256sum -c -

run="$(mktemp -d /tmp/omni-pack-entity-proof-XXXXXXXX)"
echo "TEST_RUN=$run"
cp "$eula" "$run/eula.txt"
cd "$run"
mkdir -p mods config classes/META-INF samples
ln -s "$libs" libraries
cp "$create" "$lootr" mods/
unzip -p "$create" META-INF/jarjar/Ponder-Forge-1.20.1-1.0.91.jar > compile-only-ponder.jar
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
cat > PackEntityProbe.java <<'JAVA'
package omni.entityprobe;
import java.nio.file.Path;
import java.nio.file.Files;
import java.util.List;
import java.util.UUID;
import java.util.Optional;
import java.util.OptionalInt;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraft.core.BlockPos;
import net.minecraft.core.GlobalPos;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundCustomPayloadPacket;
import net.minecraft.network.protocol.game.ClientboundSetEntityDataPacket;
import net.minecraft.network.syncher.EntityDataSerializers;
import net.minecraft.network.syncher.SynchedEntityData;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.phys.Vec3;
import net.minecraftforge.registries.RegistryManager;
import noobanidus.mods.lootr.entity.LootrChestMinecartEntity;
import com.simibubi.create.AllEntityDataSerializers;
import com.simibubi.create.content.trains.entity.CarriageSyncData;
import net.createmod.catnip.data.Couple;
import net.createmod.catnip.data.Pair;
import io.netty.buffer.Unpooled;

@Mod("omnientityprobe")
public final class PackEntityProbe {
  public PackEntityProbe() { MinecraftForge.EVENT_BUS.addListener(this::started); }

  private void sample(String name, FriendlyByteBuf b) throws Exception {
    byte[] raw = new byte[b.readableBytes()];
    b.getBytes(b.readerIndex(), raw);
    Files.write(Path.of("samples", name+".bin"), raw);
    System.out.println("OMNI_PACK_ENTITY_GOLDEN "+name+" "+raw.length);
  }

  private void metadata(String name, int id, CarriageSyncData body) throws Exception {
    var bytebuf = new FriendlyByteBuf(Unpooled.buffer());
    try {
      var entries = List.<SynchedEntityData.DataValue<?>>of(
        new SynchedEntityData.DataValue<>(19, AllEntityDataSerializers.CARRIAGE_DATA, body),
        new SynchedEntityData.DataValue<>(3, EntityDataSerializers.f_135027_, (byte)-12),
        new SynchedEntityData.DataValue<>(4, EntityDataSerializers.f_268618_, Optional.of(Blocks.f_50652_.m_49966_())),
        new SynchedEntityData.DataValue<>(5, EntityDataSerializers.f_135044_, OptionalInt.of(9000)),
        new SynchedEntityData.DataValue<>(6, EntityDataSerializers.f_238113_, Optional.of(
          GlobalPos.m_122643_(net.minecraft.world.level.Level.f_46428_, new BlockPos(-77,-20,849))))
      );
      new ClientboundSetEntityDataPacket(id, entries).m_5779_(bytebuf);
      sample(name, bytebuf);
    } finally { bytebuf.release(); }
  }

  private void started(ServerStartedEvent event) {
    try {
      for (var registry : RegistryManager.generateRegistryPackets(false)) {
        var name = registry.getRight().getRegistryName().toString();
        if (name.equals("minecraft:entity_type")) sample("entity-types", registry.getRight().getSnapshot().getPacketData());
        if (name.equals("forge:entity_data_serializers")) sample("entity-serializers", registry.getRight().getSnapshot().getPacketData());
      }

      var minecart = new LootrChestMinecartEntity(event.getServer().m_129783_(), 1.25, 64.5, -7.75);
      minecart.m_20234_(733);
      minecart.m_20084_(UUID.fromString("00112233-4455-6677-8899-aabbccddeeff"));
      minecart.m_6001_(0.125, -0.25, 0.5);
      var spawn = (ClientboundCustomPayloadPacket)minecart.m_5654_();
      if (!spawn.getName().toString().equals("fml:play")) throw new IllegalStateException("Wrong actual Forge channel");
      sample("forge-spawn", spawn.getInternalData());

      // Exercise both exact Create branches in a real Forge metadata packet.
      // These are encoder samples, not sent to a connected player.
      var fallback = new CarriageSyncData();
      fallback.leadingCarriage = true;
      fallback.fallbackLocations = Pair.of(new Vec3(1.25,-6,2), Couple.create(new Vec3(4,5.75,6),new Vec3(7,8,-9.5)));
      metadata("metadata-fallback", 731, fallback);

      var wheels = new CarriageSyncData();
      wheels.wheelLocations.set(0, Pair.of(Couple.create(391, -470), 0.125f));
      wheels.wheelLocations.set(1, Pair.of(Couple.create(112, 311), 2.5f));
      wheels.distanceToDestination = -9.75f;
      metadata("metadata-wheels", 732, wheels);

      var saturated = new CarriageSyncData();
      for (int i=0; i<4; i++) {
        saturated.wheelLocations.set(i, Pair.of(Couple.create(i,-i), i + 0.5f));
      }
      saturated.distanceToDestination = 42.25f;
      metadata("metadata-four-wheels", 733, saturated);
    } catch (Exception ex) { throw new IllegalStateException("Entity sample failed", ex); }
  }
}
JAVA
cat > classes/META-INF/mods.toml <<'TOML'
modLoader="javafml"
loaderVersion="[47,)"
license="MIT"
[[mods]]
modId="omnientityprobe"
version="0.1"
displayName="Temporary Entity Serializer Packet Probe"
[[dependencies.omnientityprobe]]
modId="create"
mandatory=true
versionRange="[6.0.8]"
ordering="AFTER"
side="BOTH"
[[dependencies.omnientityprobe]]
modId="lootr"
mandatory=true
versionRange="[0.7.35.94]"
ordering="AFTER"
side="BOTH"
TOML
classpath="$(find -L "$libs" -name '*.jar' -print | paste -sd:)"
"$compiler" -m jdk.compiler/com.sun.tools.javac.Main -source 17 -target 17 \
  -proc:none -classpath "$classpath:$create:$lootr:$run/compile-only-ponder.jar" -d classes PackEntityProbe.java
python3 - <<'PY'
from pathlib import Path
from zipfile import ZipFile
root=Path('classes')
with ZipFile('mods/entity-packet-probe.jar','w') as z:
    for p in root.rglob('*'):
        if p.is_file():
            z.write(p,p.relative_to(root))
PY

mkfifo admin-console
exec 3<>admin-console
"$java" -Xmx1250m -XX:ActiveProcessorCount=2 @libraries/net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt nogui <&3 > server.log 2>&1 &
server=$!
cleanup () {
  if kill -0 "$server" 2>/dev/null; then
    printf 'stop\n' >&3 || true
    for _ in {1..40}; do kill -0 "$server" 2>/dev/null || break; sleep .2; done
    kill "$server" 2>/dev/null || true
  fi
  wait "$server" || true
}
trap cleanup EXIT
for _ in {1..95}; do
  grep -q '^OMNI_PACK_ENTITY_GOLDEN metadata-four-wheels ' server.log && break
  kill -0 "$server" || break
  sleep 1
done
grep -q '^OMNI_PACK_ENTITY_GOLDEN metadata-four-wheels ' server.log || { tail -40 server.log; exit 1; }
grep '^OMNI_PACK_ENTITY_GOLDEN ' server.log
node "$here/pack-entity-verify.js" "$atlas" "$run/samples"
