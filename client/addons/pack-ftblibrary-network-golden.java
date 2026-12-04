import dev.ftb.mods.ftblibrary.net.SyncKnownServerRegistriesPacket;
import dev.ftb.mods.ftblibrary.util.KnownServerRegistries;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;

class PackFtbLibraryNetworkGolden {
    public static void main(String[] args) throws Exception {
        var output = Files.createDirectories(Path.of(args[0]));
        var template = new FriendlyByteBuf(Unpooled.buffer());
        var body = new FriendlyByteBuf(Unpooled.buffer());
        try {
            var dims = List.of("minecraft:overworld", "minecraft:the_nether", "minecraft:the_end");
            template.m_130130_(dims.size());
            for (var dim : dims) template.m_130085_(new ResourceLocation(dim));
            template.m_130130_(0);
            var registries = new KnownServerRegistries(template);
            new SyncKnownServerRegistriesPacket(registries).write(body);
            var data = new byte[body.readableBytes()];
            body.readBytes(data);
            Files.write(output.resolve("registries.bin"), data);
        } finally { template.release(); body.release(); }
    }
}
