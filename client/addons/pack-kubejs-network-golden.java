import dev.latvian.mods.kubejs.net.AddStageMessage;
import dev.latvian.mods.kubejs.net.RemoveStageMessage;
import dev.latvian.mods.kubejs.net.SyncStagesMessage;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;
import net.minecraft.network.FriendlyByteBuf;

class PackKubeJsNetworkGolden {
    public static void main(String[] args) throws Exception {
        var out = Files.createDirectories(Path.of(args[0]));
        var user = UUID.fromString("00112233-4455-6677-8899-aabbccddeeff");
        write(out, "sync", new SyncStagesMessage(user, List.of("andesite", "pruéba"))::write);
        write(out, "empty", new SyncStagesMessage(user, List.of())::write);
        write(out, "add", new AddStageMessage(user, "brass")::write);
        write(out, "remove", new RemoveStageMessage(user, "andesite")::write);
    }

    private static void write(Path output, String name, Consumer<FriendlyByteBuf> write) throws Exception {
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            write.accept(buf);
            byte[] data = new byte[buf.readableBytes()];
            buf.readBytes(data);
            Files.write(output.resolve(name + ".bin"), data);
        } finally { buf.release(); }
    }
}
