import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import java.util.function.Consumer;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import xaero.common.server.level.LevelMapProperties;
import xaero.hud.packet.basic.ClientboundRulesPacket;
import xaero.hud.packet.basic.HandshakePacket;
import xaero.hud.packet.tracker.ClientboundPlayerTrackerResetPacket;
import xaero.hud.packet.tracker.ClientboundTrackedPlayerPacket;

class PackXaeroMinimapGolden {
    public static void main(String[] args) throws Exception {
        var output = Files.createDirectories(Path.of(args[0]));
        var id = new FriendlyByteBuf(Unpooled.buffer());
        try {
            id.writeInt(-1234567);
            var level = LevelMapProperties.read(id);
            write(output, "0", 0, level::write);
        } finally { id.release(); }
        write(output, "1", 1, new HandshakePacket()::write);
        var player = UUID.fromString("00112233-4455-6677-8899-aabbccddeeff");
        var dimension = new ResourceLocation("minecraft", "overworld");
        write(output, "2-update", 2, new ClientboundTrackedPlayerPacket(false, player, 1.5, 59.2, -3.5, dimension)::write);
        write(output, "2-remove", 2, new ClientboundTrackedPlayerPacket(true, player, 0, 0, 0, null)::write);
        write(output, "3", 3, new ClientboundPlayerTrackerResetPacket()::write);
        write(output, "4", 4, new ClientboundRulesPacket(false, true, true)::write);
    }

    private static void write(Path output, String name, int opcode, Consumer<FriendlyByteBuf> write) throws Exception {
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buf.writeByte(opcode);
            write.accept(buf);
            var data = new byte[buf.readableBytes()];
            buf.readBytes(data);
            Files.write(output.resolve(name + ".bin"), data);
        } finally { buf.release(); }
    }
}
