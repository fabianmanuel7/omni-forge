package omni.blockentitydiag;

import java.io.ByteArrayOutputStream;
import java.util.Base64;
import java.util.zip.GZIPOutputStream;
import io.netty.buffer.Unpooled;
import net.minecraft.core.BlockPos;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.game.ClientboundBlockEntityDataPacket;
import net.minecraft.network.protocol.game.ClientboundLevelChunkWithLightPacket;
import net.minecraft.resources.ResourceLocation;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.registries.ForgeRegistries;

@Mod("omniblockentitydiag")
public final class PackBlockEntityDiag {
    public PackBlockEntityDiag() {
        MinecraftForge.EVENT_BUS.addListener(this::audit);
    }

    private static void emit(String name, int id, Packet<?> packet) throws Exception {
        var buffer = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buffer.writeByte(id);
            packet.m_5779_(buffer);
            byte[] wire = new byte[buffer.readableBytes()];
            buffer.readBytes(wire);
            var bytes = new ByteArrayOutputStream();
            try (var gzip = new GZIPOutputStream(bytes)) {
                gzip.write(wire);
            }
            System.out.println("OMNI_BLOCK_ENTITY " + name + " " + Base64.getEncoder().encodeToString(bytes.toByteArray()));
        } finally {
            buffer.release();
        }
    }

    private void audit(ServerStartedEvent event) {
        try {
            var level = event.getServer().m_129783_();
            var pos = new BlockPos(-20, -53, 38);
            var chestPos = new BlockPos(-19, -53, 39);
            var stone = ForgeRegistries.BLOCKS.getValue(new ResourceLocation("waystones", "waystone"));
            var chest = ForgeRegistries.BLOCKS.getValue(new ResourceLocation("minecraft", "chest"));
            if (stone == null || chest == null) throw new IllegalStateException("Missing fixture blocks");
            level.m_46597_(pos, stone.m_49966_());
            level.m_46597_(chestPos, chest.m_49966_());
            var stoneEntity = level.m_7702_(pos);
            var chestEntity = level.m_7702_(chestPos);
            if (stoneEntity == null || chestEntity == null) throw new IllegalStateException("Could not place fixture block entities");
            var sample = new CompoundTag();
            sample.m_128359_("Fixture", "Local Forge block entity");
            sample.m_128356_("Negative", -42);
            sample.m_128356_("Tick", 123);
            emit("waystone_update", 0x08, ClientboundBlockEntityDataPacket.m_195642_(stoneEntity, ignored -> sample));
            emit("chest_empty_update", 0x08, ClientboundBlockEntityDataPacket.m_195642_(chestEntity, ignored -> new CompoundTag()));
            emit("chunk", 0x24, new ClientboundLevelChunkWithLightPacket(level.m_6325_(-2, 2), level.m_7726_().m_7827_(), null, null));
            System.out.println("OMNI_BLOCK_ENTITY_DONE");
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }
}
