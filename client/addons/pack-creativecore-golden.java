import com.google.gson.JsonObject;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.function.Supplier;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.IntTag;
import net.minecraft.nbt.StringTag;
import net.minecraft.network.FriendlyByteBuf;
import team.creative.creativecore.common.config.holder.CreativeConfigRegistry;
import team.creative.creativecore.common.config.sync.ConfigurationClientPacket;
import team.creative.creativecore.common.config.sync.ConfigurationPacket;
import team.creative.creativecore.common.gui.packet.ControlSyncPacket;
import team.creative.creativecore.common.gui.packet.LayerClosePacket;
import team.creative.creativecore.common.gui.packet.OpenGuiPacket;
import team.creative.creativecore.common.gui.packet.SyncPacket;
import team.creative.creativecore.common.network.CreativeNetworkPacket;
import team.creative.creativecore.common.network.CreativePacket;

/** Calls the original reflection-based field writers directly. No game server. */
class PackCreativeCoreGolden {
    public static void main(String[] args) throws Exception {
        var out = Path.of(args[0]);
        Files.createDirectories(out);
        var enabled = new ConfigurationClientPacket();
        enabled.path = new String[] {"creativecore", "server"};
        enabled.enabled = List.of("test", "render.café");
        write(out, 1, ConfigurationClientPacket.class, ConfigurationClientPacket::new, enabled);

        var config = new ConfigurationPacket();
        config.path = new String[] {"creativecore"};
        config.json = new JsonObject();
        config.json.addProperty("enabled", true);
        config.ignoreRestart = true;
        write(out, 2, ConfigurationPacket.class, ConfigurationPacket::new, config);

        write(out, 3, LayerClosePacket.class, LayerClosePacket::new, new LayerClosePacket(1));

        var nbt = new CompoundTag();
        nbt.m_128359_("sample", "café");
        write(out, 4, OpenGuiPacket.class, OpenGuiPacket::new, new OpenGuiPacket("config", nbt));

        var control = new ControlSyncPacket();
        control.path = "0:demo";
        control.control = "view";
        control.tag = IntTag.m_128679_(1234);
        write(out, 5, ControlSyncPacket.class, ControlSyncPacket::new, control);

        var sync = new SyncPacket();
        sync.path = "0:demo";
        sync.tag = StringTag.m_129297_("café");
        write(out, 6, SyncPacket.class, SyncPacket::new, sync);

        var base = Files.createDirectories(out.resolve("startup"));
        var root = CreativeConfigRegistry.ROOT;
        write(base, 1, ConfigurationClientPacket.class, ConfigurationClientPacket::new, new ConfigurationClientPacket(root));
        write(base, 2, ConfigurationPacket.class, ConfigurationPacket::new, new ConfigurationPacket(null, root, false));
        write(base, 3, LayerClosePacket.class, LayerClosePacket::new, new LayerClosePacket(0));
    }
    private static <T extends CreativePacket> void write(Path dir, int id, Class<T> codec, Supplier<T> supplier, T packet) throws Exception {
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buf.writeByte(id);
            new CreativeNetworkPacket<>(codec, supplier).write(packet, buf);
            byte[] serialized = new byte[buf.readableBytes()];
            buf.readBytes(serialized);
            Files.write(dir.resolve(id + ".bin"), serialized);
        } finally { buf.release(); }
    }
}
