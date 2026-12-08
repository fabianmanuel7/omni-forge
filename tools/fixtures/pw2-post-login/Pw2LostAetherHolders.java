package omniforge.fixture;

import com.legacy.lost_aether.capability.entity.IWingedAnimal;
import com.legacy.lost_aether.capability.entity.WingedAnimalCap;
import com.legacy.lost_aether.network.PacketHandler;
import com.legacy.lost_aether.network.SetWingTypePacket;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import java.util.HexFormat;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundCustomPayloadPacket;
import net.minecraft.network.protocol.game.ClientboundAddEntityPacket;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.MinecraftServer;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.entity.animal.Animal;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;

/** Native WITH a Level context but intentionally never inserted; no player, networking or gameplay actions. */
final class Pw2LostAetherHolders {
    static void capture(MinecraftServer server, Path out) throws Exception {
        var registry = (ForgeRegistry<EntityType<?>>)ForgeRegistries.ENTITY_TYPES;
        var level = server.m_129783_();
        var rows = new StringBuilder("type\tregistryId\truntimeClass\twingCapability\townerMatches\tspawnPacketClass\twingFrame\tentityId\tspawnBody\n");
        for (String name : new String[]{"aether:flying_cow","aether:phyg","aether:moa","minecraft:cow"}) {
            var key = new ResourceLocation(name); var type = registry.getValue(key);
            var id=registry.getID(key);
            check(type!=null && key.equals(registry.getKey(type)) && id>=0 && registry.getValue(id)==type, "type registry");
            var entity=type.m_20615_(level);
            check(entity instanceof Animal && entity.m_6095_()==type && entity.m_9236_()==level &&
                level.m_6815_(entity.m_19879_())==null, "detached animal");
            var animal=(Animal)entity;
            var cap=WingedAnimalCap.get(animal);
            boolean expected=name.equals("aether:flying_cow") || name.equals("aether:phyg");
            check((cap!=null)==expected && (cap==null || cap==animal.getCapability(IWingedAnimal.INSTANCE).resolve().orElseThrow()), "attachment");
            String frame="-";
            if (cap!=null) {
                check(cap.getAnimal()==animal, "holder owner");
                byte original=cap.getWingType();
                var message=new SetWingTypePacket(animal.m_19879_(),original);
                var packet=PacketHandler.INSTANCE.toVanillaPacket(message,NetworkDirection.PLAY_TO_CLIENT);
                check(packet instanceof ClientboundCustomPayloadPacket, "payload wrapper");
                var wrapper=(ClientboundCustomPayloadPacket)packet;
                check("lost_aether_content:main".equals(wrapper.m_132042_().toString()),"channel");
                var buf=wrapper.m_132045_();
                var again=new FriendlyByteBuf(Unpooled.buffer());
                try {
                    var bytes=ByteBufUtil.getBytes(buf); frame=HexFormat.of().formatHex(bytes);
                    check(buf.readableBytes()==6 && buf.readUnsignedByte()==0 && buf.getInt(1)==animal.m_19879_() &&
                        buf.getByte(5)==original, "actual holder encoding");
                    var read=SetWingTypePacket.decoder(buf);
                    check(!buf.isReadable(),"reader suffix");
                    SetWingTypePacket.encoder(read,again);
                    check(Arrays.equals(Arrays.copyOfRange(bytes,1,bytes.length),ByteBufUtil.getBytes(again)), "rewriter");
                } finally { buf.release(); again.release(); }
            }
            var spawn=animal.m_5654_();
            check(spawn!=null && level.m_6815_(animal.m_19879_())==null, "read-only spawn packet");
            String spawnBody="-";
            if (spawn instanceof ClientboundAddEntityPacket add) {
                var raw=new FriendlyByteBuf(Unpooled.buffer());
                try {
                    add.m_5779_(raw); spawnBody=HexFormat.of().formatHex(ByteBufUtil.getBytes(raw));
                    var parsed=new ClientboundAddEntityPacket(raw);
                    check(!raw.isReadable() && parsed.m_131496_()==animal.m_19879_() && parsed.m_131499_().equals(animal.m_20148_()) &&
                        parsed.m_131508_()==type, "actual spawn identity");
                } finally { raw.release(); }
            }
            rows.append(name).append('\t').append(id).append('\t').append(animal.getClass().getName()).append('\t')
                .append(expected).append('\t').append(cap!=null && cap.getAnimal()==animal).append('\t')
                .append(spawn.getClass().getName()).append('\t').append(frame).append('\t').append(animal.m_19879_()).append('\t').append(spawnBody).append('\n');
        }
        Files.writeString(out.resolve("lost-aether-holders.tsv"),rows,StandardOpenOption.CREATE_NEW);
    }
    private static void check(boolean b,String why) { if(!b)throw new IllegalStateException("Lost Aether holders: "+why); }
}
