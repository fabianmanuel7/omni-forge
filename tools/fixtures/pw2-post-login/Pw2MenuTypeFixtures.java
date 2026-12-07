package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.HexFormat;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.chat.Component;
import net.minecraft.network.protocol.game.ClientboundOpenScreenPacket;
import net.minecraft.world.inventory.MenuType;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;
import net.minecraftforge.registries.RegistryObject;

/** Stock data packet round-trips only. No player, menu factory, screen, handler or external connection. */
final class Pw2MenuTypeFixtures {
    private static final int COUNT = 257;
    private static final String GENERIC = "minecraft:generic_9x1", UNCRAFTING = "twilightforest:uncrafting";

    static void capture(Path out) throws Exception {
        var forge = (ForgeRegistry<MenuType<?>>) ForgeRegistries.MENU_TYPES;
        var builtin = BuiltInRegistries.f_256818_;
        var snap = forge.makeSnapshot();
        var keys = builtin.m_6566_();
        check(forge.getRegistryName().toString().equals("minecraft:menu") && keys.size() == COUNT
            && keys.equals(forge.getKeys()) && keys.equals(snap.ids.keySet()), "registry identity");
        check(snap.aliases.isEmpty() && snap.overrides.isEmpty() && snap.blocked.isEmpty(), "remapping");
        var ids = new HashSet<Integer>();
        var known = new HashSet<String>();
        var auth = new StringBuilder("name\tid\n");
        var samples = new StringBuilder("name\tcontainerId\ttitleKind\ttitle\tbytes\tsha256\n");
        var both = new ByteArrayOutputStream(8192);
        int index = 0;
        for (var key : keys.stream().sorted(Comparator.comparing(Object::toString)).toList()) {
            var name = key.toString();
            var type = forge.getValue(key);
            int id = snap.ids.getInt(key);
            check(type != null && id >= 0 && ids.add(id) && forge.getID(key) == id && forge.getID(type) == id
                && forge.getValue(id) == type && key.equals(forge.getKey(type))
                && builtin.m_7745_(key) == type && builtin.m_7942_(id) == type
                && builtin.m_7447_(type) == id && key.equals(builtin.m_7981_(type)), "ID/object " + name);
            String kind = "text", title = "PW2";
            if (name.equals(GENERIC)) {
                check(type == MenuType.f_39957_, "vanilla identity");
                known.add(name);
                kind = "translate";
                title = "container.chest";
            } else if (name.equals(UNCRAFTING)) {
                var entry = (RegistryObject<?>) Class.forName("twilightforest.init.TFMenuTypes")
                    .getField("UNCRAFTING").get(null);
                check(entry.get() == type && key.equals(entry.getId()), "Twilight identity");
                known.add(name);
                kind = "translate";
                title = "container.twilightforest.uncrafting_table";
            }
            Component component = kind.equals("translate") ? Component.m_237115_(title) : Component.m_237113_(title);
            int container = 1 + index++ % 127;
            var payload = captureOne(type, id, container, component, kind, title);
            var digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(payload));
            auth.append(name).append('\t').append(id).append('\n');
            samples.append(name).append('\t').append(container).append('\t').append(kind).append('\t')
                .append(title).append('\t').append(payload.length).append('\t').append(digest).append('\n');
            both.writeBytes(payload);
        }
        check(index == COUNT && known.size() == 2 && both.size() <= COUNT * 256, "coverage");
        Files.writeString(out.resolve("menu-types-authority.tsv"), auth, StandardOpenOption.CREATE_NEW);
        Files.writeString(out.resolve("menu-types-samples.tsv"), samples, StandardOpenOption.CREATE_NEW);
        Files.write(out.resolve("menu-types-bodies.bin"), both.toByteArray(), StandardOpenOption.CREATE_NEW);
    }

    private static byte[] captureOne(MenuType<?> type, int id, int container, Component title, String kind, String text) {
        var writer = new FriendlyByteBuf(Unpooled.buffer(32,256));
        var rewrite = new FriendlyByteBuf(Unpooled.buffer(32,256));
        try {
            new ClientboundOpenScreenPacket(container,type,title).m_5779_(writer);
            byte[] raw = ByteBufUtil.getBytes(writer);
            var decoded = new ClientboundOpenScreenPacket(writer);
            check(!writer.isReadable() && decoded.m_132625_() == container && decoded.m_132628_() == type
                && decoded.m_132629_().equals(title), "native reader");
            decoded.m_5779_(rewrite);
            check(Arrays.equals(raw,ByteBufUtil.getBytes(rewrite)), "native rewrite");
            // Inspect numeric ID as the actual native packet layout writes it, not a registry constant.
            check(rewrite.m_130242_() == container && rewrite.m_130242_() == id
                && rewrite.m_130136_(160).equals("{\"" + kind + "\":\"" + text + "\"}") && !rewrite.isReadable(), "body fields");
            return raw;
        } finally {
            writer.release();
            rewrite.release();
        }
    }

    private static void check(boolean condition, String label) {
        if (!condition) throw new IllegalStateException("Unexpected PW2 menu " + label);
    }
}
