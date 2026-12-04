package omniforge.fixture;

import java.util.UUID;
import java.util.function.Consumer;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import xaero.map.server.level.LevelMapProperties;
import xaero.map.message.basic.HandshakePacket;
import xaero.map.message.basic.ClientboundRulesPacket;
import xaero.map.message.tracker.ClientboundTrackedPlayerPacket;
import xaero.map.message.tracker.ClientboundPlayerTrackerResetPacket;

final class PackXaeroWorldMap {
    private static void emit(String name, int id, Consumer<FriendlyByteBuf> write) {
        var buffer = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buffer.writeByte(id);
            write.accept(buffer);
            System.out.println("OMNI_XWM " + name + " " + ByteBufUtil.hexDump(buffer));
        } finally {
            buffer.release();
        }
    }
    public static void main(String[] args) {
        var seed = new FriendlyByteBuf(Unpooled.buffer());
        LevelMapProperties level;
        try {
            seed.writeInt(-123456);
            level = LevelMapProperties.read(seed);
        } finally {
            seed.release();
        }
        var uuid = UUID.fromString("12345678-1234-5678-9abc-0123456789ab");
        emit("level", 0, level::write);
        emit("handshake", 1, new HandshakePacket()::write);
        emit("update", 2, new ClientboundTrackedPlayerPacket(false, uuid, -10.25, 63.5, 1240, new ResourceLocation("minecraft:overworld"))::write);
        emit("remove", 2, new ClientboundTrackedPlayerPacket(true, uuid, 0, 0, 0, null)::write);
        emit("reset", 3, new ClientboundPlayerTrackerResetPacket()::write);
        emit("rules", 4, new ClientboundRulesPacket(true, false)::write);
    }
}
