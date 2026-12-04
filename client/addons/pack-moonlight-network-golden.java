import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.network.FriendlyByteBuf;
import net.mehvahdjukaar.moonlight.api.platform.network.Message;
import net.mehvahdjukaar.moonlight.core.network.ClientBoundFinalizeFluidsMessage;
import net.mehvahdjukaar.moonlight.core.network.ClientBoundOpenScreenPacket;
import net.mehvahdjukaar.moonlight.core.network.ClientBoundSendLoginPacket;
import net.mehvahdjukaar.moonlight.core.network.SyncConfigsMessage;

/** Calls the exact Moonlight writers directly, without a Forge server reboot. */
class PackMoonlightNetworkGolden {
    public static void main(String[] args) throws Exception {
        if (args.length != 2) throw new IllegalArgumentException("CONFIG_DIRECTORY OUTPUT_DIRECTORY");
        var config = Path.of(args[0]);
        var out = Path.of(args[1]);
        Files.createDirectories(out);
        write(out, "fluids", 1, new ClientBoundFinalizeFluidsMessage());
        for (var mod : new String[]{"moonlight", "immersive_weathering", "supplementaries"}) {
            var name = mod + "-common.toml";
            write(out, mod, 2, new SyncConfigsMessage(Files.readAllBytes(config.resolve(name)), name, mod));
        }
        write(out, "screen", 3, new ClientBoundOpenScreenPacket(new BlockPos(-18, -63, 12), Direction.EAST));
        write(out, "login", 4, new ClientBoundSendLoginPacket());
    }
    private static void write(Path directory, String name, int index, Message packet) throws Exception {
        var buffer = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buffer.writeByte(index);
            packet.writeToBuffer(buffer);
            var data = new byte[buffer.readableBytes()];
            buffer.readBytes(data);
            Files.write(directory.resolve(name + ".bin"), data);
        } finally {
            buffer.release();
        }
    }
}
