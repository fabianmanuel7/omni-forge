package omniforge.fixture;

import com.blackgear.platform.common.data.entity.SyncedDataHolder;
import com.blackgear.platform.common.data.entity.SyncedDataKey;
import com.blackgear.platform.common.data.entity.SyncedEntityDataContainer;
import com.blackgear.platform.core.api.RegistryKey;
import com.blackgear.platform.core.network.forge.PacketRegistryImpl;
import com.blackgear.platform.core.network.packets.ClientboundEntityDataPacket;
import com.blackgear.platform.core.network.packets.ClientboundEntityDataPacket.Entry;
import com.blackgear.vanillabackport.common.registries.entities.ModSyncedEntityData;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.*;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundCustomPayloadPacket;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.MinecraftServer;
import net.minecraft.world.entity.Entity;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.simple.SimpleChannel;
import net.minecraftforge.registries.ForgeRegistries;

/** Original codec and local apply() body in a temporary guarded no-player ServerLevel. No packet sends. */
public final class Pw2PlatformVariantsProbe {
    private static final String CH = "platform:networking";
    private static final String[] NAMES = {"cow_variants", "pig_variants", "chicken_variants", "wolf_variants",
        "cat_variants", "frog_variants", "wolf_sound_variants"};
    private static void check(boolean ok, String what) { if (!ok) throw new IllegalStateException("Platform: " + what); }
    private static byte[] encode(SimpleChannel channel, ClientboundEntityDataPacket packet) {
        var wrapper = channel.toVanillaPacket(packet,NetworkDirection.PLAY_TO_CLIENT);
        check(wrapper instanceof ClientboundCustomPayloadPacket, "not PLAY_TO_CLIENT");
        var outer = (ClientboundCustomPayloadPacket)wrapper;
        check(outer.m_132042_().toString().equals(CH),"wrapper channel");
        var buf = outer.m_132045_();
        try { return ByteBufUtil.getBytes(buf); } finally { buf.release(); }
    }
    @SuppressWarnings({"unchecked","rawtypes"})
    public static void capture(MinecraftServer server, Path out) throws Exception {
        var level = server.m_129783_();
        check(server.m_6846_().m_11314_().isEmpty(),"fixture cannot have players");
        var registration = PacketRegistryImpl.CHANNELS.get(new ResourceLocation(CH));
        check(registration != null, "missing channel");
        var field = registration.getClass().getDeclaredField("channel");
        check(field.trySetAccessible(),"channel access");
        var channel = (SimpleChannel)field.get(registration);
        var result = new StringBuilder("kind\tname\tvalue\n");
        var keys = new ArrayList<SyncedDataKey>();
        check(SyncedDataKey.KEYS.size() == NAMES.length,"already-loaded key set");
        for (String name : NAMES) {
            var id = new ResourceLocation("vanillabackport",name);
            var key = SyncedDataKey.KEYS.get(id);
            check(key != null && key == ModSyncedEntityData.class.getField(name.toUpperCase(Locale.ROOT)).get(null) &&
                key.mode() == SyncedDataKey.SyncMode.TRACKING_ONLY && key.id().equals(id) &&
                key.getFallback() instanceof RegistryKey, "loaded key or mode");
            keys.add(key);
            result.append("key\t").append(id).append('\t').append(((RegistryKey)key.getFallback()).location()).append('\n');
        }
        var type = ForgeRegistries.ENTITY_TYPES.getValue(new ResourceLocation("minecraft:armor_stand"));
        check(type != null && "minecraft:armor_stand".equals(ForgeRegistries.ENTITY_TYPES.getKey(type).toString()),"type");
        // Remove only our own disposable entities' dirty flags before the next server tick. No flush or players.
        var dirtyField = SyncedEntityDataContainer.class.getDeclaredField("DIRTY_ENTITIES");
        check(dirtyField.trySetAccessible(),"cannot isolate fixture dirty queue");
        var dirty = (Set<?>)dirtyField.get(null);
        int previous = -1;
        UUID previousUuid = null;
        for (int round = 0; round < 2; round++) {
            Entity entity = type.m_20615_(level);
            check(entity != null && entity.m_6095_() == type && !entity.m_20148_().equals(previousUuid), "spawn identity");
            if (round > 0) { check(level.m_6815_(previous) == null, "reuse occupied"); entity.m_20234_(previous); }
            int id = entity.m_19879_(); var spawn = level.m_220360_();
            entity.m_6034_(spawn.m_123341_()+0.5,spawn.m_123342_()+1.0,spawn.m_123343_()+0.5);
            check(level.m_6815_(id)==null && !dirty.contains(entity),"pre-add");
            try {
                check(level.m_7967_(entity) && level.m_6815_(id)==entity && level.m_8791_(entity.m_20148_())==entity,"target membership");
                var holder=SyncedDataHolder.get(entity);
                var entries=new ArrayList<Entry<?>>();
                for (var key:keys) {
                    check(Objects.equals(holder.get(key),key.getFallback()),"new holder");
                    entries.add(new Entry(key,RegistryKey.of("omni_fixture", "round_"+round+"/"+key.id().m_135815_())));
                }
                // Distinct final update for the first key: packet application uses original list order.
                entries.add(new Entry(keys.get(0),RegistryKey.of("omni_fixture","last_"+round)));
                var packet = new ClientboundEntityDataPacket(id,entries);
                byte[] frame = encode(channel,packet);
                var input = new FriendlyByteBuf(Unpooled.wrappedBuffer(frame));
                try {
                    check(input.readUnsignedByte()==1,"discriminator");
                    var decoded=ClientboundEntityDataPacket.HANDLER.decode(input);
                    check(!input.isReadable() && decoded.equals(packet) && Arrays.equals(frame,encode(channel,decoded)),"native roundtrip");
                    ClientboundEntityDataPacket.HANDLER.handle(decoded).apply(null,level);
                    for(int j=0;j<keys.size();j++) check(Objects.equals(holder.get(keys.get(j)),
                        entries.get(j==0?7:j).value()), "native holder application");
                    result.append("frame\t").append(round).append('\t').append(HexFormat.of().formatHex(frame)).append('\n');
                    result.append("entity\t").append(id).append('\t').append(entity.m_20148_()).append('\n');
                } finally { input.release(); }
            } finally { dirty.remove(entity); if (!entity.m_213877_()) entity.m_146870_(); }
            check(level.m_6815_(id)==null && level.m_8791_(entity.m_20148_())==null,"remove");
            // Native handler must not discover an entity under the old ID after removal.
            ClientboundEntityDataPacket.HANDLER.handle(new ClientboundEntityDataPacket(id,List.of())).apply(null,level);
            previous = id; previousUuid = entity.m_20148_();
        }
        Files.writeString(out.resolve("platform-variants-native.tsv"),result,StandardOpenOption.CREATE_NEW);
    }
}
