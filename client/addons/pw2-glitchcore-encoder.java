package omniforge.fixture;

import glitchcore.network.SyncConfigPacket;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import net.minecraft.network.FriendlyByteBuf;

final class Pw2GlitchCoreEncoder {
    private static void emit(String path, byte[] data) {
        var output = new FriendlyByteBuf(Unpooled.buffer());
        try {
            // Forge 47.4.20 IndexedMessageCodec writes a single discriminator byte.
            // MixinPacketHandler registers this sole config message with incrementAndGet().
            output.writeByte(1);
            new SyncConfigPacket(path, data).encode(output);
            System.out.println(ByteBufUtil.hexDump(output));
        } finally {
            output.release();
        }
    }

    private static void emitText(String path, String text) {
        emit(path, text.getBytes(StandardCharsets.UTF_8));
    }

    public static void main(String[] args) throws Exception {
        emitText("sereneseasons/seasons.toml",
            "# Estaci\u00f3n \uD83E\uDD96\n[time_settings]\nday_duration = 24000\n"
            + "# VarInt threshold: " + "x".repeat(96) + "\n");
        emitText("sereneseasons/fertility.toml", "[general]\nseasonal_crops = true\n");
        emitText("sereneseasons\\fertility.toml", "[general]\nseasonal_crops = false\n");
        if (args.length == 1) {
            // Read only the two files from the supplied disposable server fixture.
            var folder = Path.of(args[0]).resolve("config/sereneseasons");
            for (String name : new String[] {"seasons.toml", "fertility.toml"}) {
                emit("sereneseasons/" + name, Files.readAllBytes(folder.resolve(name)));
            }
        }
    }
}
