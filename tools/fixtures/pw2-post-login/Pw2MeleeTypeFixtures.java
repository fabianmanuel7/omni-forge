package omniforge.fixture;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.*;
import java.util.function.Supplier;

import com.google.gson.JsonParser;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraftforge.network.simple.SimpleChannel;
import net.minecraftforge.registries.ForgeRegistry;

/** Detached observation of stock game assets: nothing is sent or handled. */
final class Pw2MeleeTypeFixtures {
    private static final String ROOT = "me.xjqsh.lrtactical.";
    private static final ResourceLocation NORMAL = new ResourceLocation("lrtactical:normal");
    private static void check(boolean condition, String label) {
        if (!condition) throw new IllegalStateException("Unexpected LR Tactical fixture: " + label);
    }
    private static Object field(String owner, String name) throws Exception {
        return Class.forName(ROOT + owner).getField(name).get(null);
    }
    @SuppressWarnings({"unchecked","deprecation"})
    static void capture(Path staged) throws Exception {
        var registry = (ForgeRegistry<Object>) ((Supplier<?>) field("init.ModRegistries", "MELEE_WEAPON_TYPE_SUPPLIER")).get();
        var normal = ((Supplier<?>) field("init.ModCustomTypes", "NORMAL")).get();
        var snap = registry.makeSnapshot();
        int id = registry.getID(normal);
        check(registry.getRegistryName().toString().equals("lrtactical:melee_type") && id >= 0 &&
            registry.getKeys().equals(Set.of(NORMAL)) && registry.getValue(id) == normal &&
            registry.getValue(NORMAL) == normal && NORMAL.equals(registry.getKey(normal)) &&
            snap.ids.size() == 1 && snap.ids.containsKey(NORMAL) && snap.ids.getInt(NORMAL) == id &&
            snap.blocked.isEmpty() && snap.aliases.isEmpty() && snap.overrides.isEmpty(), "custom registry");

        Object manager = field("resource.CommonAssetsManager", "INSTANCE");
        var cache = (Map<Enum<?>,Map<ResourceLocation,String>>) manager.getClass().getMethod("toNetwork").invoke(manager);
        Enum<?> melee = (Enum<?>) field("network.DataType", "MELEE_INDEX");
        check(cache.size() == 3 && melee.ordinal() == 2 && cache.containsKey(melee), "groups");
        var cases = new TreeMap<String, String>();
        for (var entry : cache.get(melee).entrySet()) {
            var asset = entry.getKey();
            var json = JsonParser.parseString(entry.getValue()).getAsJsonObject();
            String key = json.has("type") ? json.get("type").getAsString() : NORMAL.toString();
            Object index = manager.getClass().getMethod("getMeleeIndex", ResourceLocation.class).invoke(manager, asset);
            check(index != null && asset.equals(index.getClass().getMethod("getId").invoke(index)) &&
                NORMAL.toString().equals(key) && index.getClass().getMethod("getType").invoke(index) == normal, "resolved index");
            cases.put(asset.toString(), json.has("type") ? "explicit" : "default");
        }
        check(!cases.isEmpty() && cases.size() <= 64, "positive stock indexes");

        Class<?> packetClass = Class.forName(ROOT + "network.message.SPackSyncMessage");
        var packet = packetClass.getConstructor(Map.class).newInstance(cache);
        var channel = (SimpleChannel) field("network.NetworkHandler", "CHANNEL");
        var framed = new FriendlyByteBuf(Unpooled.buffer(1024, 1024 * 1024));
        var body = new FriendlyByteBuf(Unpooled.buffer(1024, 1024 * 1024));
        try {
            channel.encodeMessage(packet, framed);
            packetClass.getMethod("encode", packetClass, FriendlyByteBuf.class).invoke(null, packet, body);
            byte[] frame = new byte[framed.readableBytes()];
            framed.getBytes(framed.readerIndex(), frame);
            check(framed.readUnsignedByte() == 1 && framed.equals(body), "registered discriminator and body");
            Object decoded = packetClass.getMethod("decode", FriendlyByteBuf.class).invoke(null, framed);
            check(!framed.isReadable() && packet.equals(decoded), "semantic native round-trip");
            Files.write(staged.resolve("lrt-pack-sync.bin"), frame, StandardOpenOption.CREATE_NEW);
            Files.writeString(staged.resolve("lrt-melee-authority.tsv"), "name\tid\n" + NORMAL + "\t" + id + "\n", StandardOpenOption.CREATE_NEW);
            var summary = new StringBuilder("asset\ttype\tlookup\n");
            cases.forEach((asset, how) -> summary.append(asset).append('\t').append(NORMAL).append('\t').append(how).append('\n'));
            Files.writeString(staged.resolve("lrt-melee-summary.tsv"), summary.toString(), StandardOpenOption.CREATE_NEW);
        } finally {
            body.release();
            framed.release();
        }
    }
}
