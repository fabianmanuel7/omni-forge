package omniforge.fixture;

import com.google.gson.JsonParser;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.util.Map;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import se.mickelus.mutil.network.AbstractPacket;
import se.mickelus.tetrawear.data.UpdateTetraWearDataPacket;
import se.mickelus.tetrawear.systems.energy.SyncEnergyPacket;

/** Exact pinned writers, offline; discriminator byte derived from audited registration. */
final class PackTetraWearEncoder {
    static void emit(int id, AbstractPacket packet) {
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buf.writeByte(id);
            packet.toBytes(buf);
            System.out.println("TETRAWEAR_CODEC=" + id + " " + ByteBufUtil.hexDump(buf));
        } finally {
            buf.release();
        }
    }

    public static void main(String[] args) {
        emit(1, new UpdateTetraWearDataPacket("stealth_effects", Map.of()));
        emit(1, new UpdateTetraWearDataPacket("stealth_effects", Map.of(
            new ResourceLocation("tetrawear", "fixture"),
            JsonParser.parseString("[{\"effect\":\"tetrawear:fixture\",\"amount\":1.25}]"))));
        emit(2, new SyncEnergyPacket(8.125D, 27, true));
    }
}
