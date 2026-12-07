package omniforge.fixture;

import com.google.gson.JsonParser;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.Comparator;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.Map;
import java.util.TreeMap;
import java.util.function.Supplier;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraftforge.network.simple.SimpleChannel;
import net.minecraftforge.registries.ForgeRegistry;
import net.minecraftforge.registries.RegistryObject;

import static java.nio.charset.StandardCharsets.US_ASCII;

/** Only stock resource names, index references and a detached data packet. No factories or effects. */
final class Pw2ThrowableTypeProbe {
    private static final String ROOT = "me.xjqsh.lrtactical.";
    private static final Map<String, String> EXPECTED_FIELDS = Map.of(
        "effect_cloud", "EFFECT_CLOUD", "explode", "EXPLODE", "smoke", "SMOKE", "sticky", "STICKY", "stun", "STUN");
    private static final String ASSET_TYPE_SHA = "c82f3d786dc82f56e78a6c79dbc357164d6e170c6376c92a058e2ae1318e9510";

    @SuppressWarnings({"unchecked", "deprecation"})
    static void capture(Path out) throws Exception {
        var forge = (ForgeRegistry<Object>)((Supplier<?>)field("init.ModRegistries", "THROWABLE_TYPE_SUPPLIER")).get();
        var snapshot = forge.makeSnapshot();
        var keys = forge.getKeys();
        check(forge.getRegistryName().toString().equals("lrtactical:throwable_type") && keys.size() == 5
            && keys.equals(snapshot.ids.keySet()) && snapshot.aliases.isEmpty()
            && snapshot.overrides.isEmpty() && snapshot.blocked.isEmpty(), "registry census");
        var seenIds = new HashSet<Integer>();
        var authority = new StringBuilder();
        for (var key : keys.stream().sorted(Comparator.comparingInt(snapshot.ids::getInt)).toList()) {
            String suffix = key.toString().replaceFirst("^lrtactical:", "");
            String fieldName = EXPECTED_FIELDS.get(suffix);
            check(fieldName != null && key.toString().equals("lrtactical:" + suffix), "stock name");
            var holder = (RegistryObject<?>)field("init.ModCustomTypes", fieldName);
            var original = holder.get();
            int id = snapshot.ids.getInt(key);
            check(id >= 0 && seenIds.add(id) && original != null && key.equals(holder.getId())
                && forge.getValue(key) == original && forge.getValue(id) == original
                && forge.getID(key) == id && forge.getID(original) == id && key.equals(forge.getKey(original)), "object/ID");
            authority.append(id).append('\t').append(key).append('\n');
        }

        var manager = field("resource.CommonAssetsManager", "INSTANCE");
        var cache = (Map<Enum<?>, Map<ResourceLocation, String>>)manager.getClass().getMethod("toNetwork").invoke(manager);
        var throwable = (Enum<?>)field("network.DataType", "THROWABLE_INDEX");
        var consumable = (Enum<?>)field("network.DataType", "CONSUMABLE_INDEX");
        var melee = (Enum<?>)field("network.DataType", "MELEE_INDEX");
        check(throwable.ordinal() == 1 && consumable.ordinal() == 0 && melee.ordinal() == 2 && cache.size() == 3
            && cache.get(throwable).size() == 6 && cache.get(consumable).size() == 10 && cache.get(melee).size() == 3, "asset census");
        var rows = new TreeMap<String, String>();
        var seenTypes = new HashSet<ResourceLocation>();
        for (var entry : cache.get(throwable).entrySet()) {
            var asset = entry.getKey();
            var type = ResourceLocation.m_135820_(JsonParser.parseString(entry.getValue()).getAsJsonObject().get("type").getAsString());
            var original = forge.getValue(type);
            Object index = manager.getClass().getMethod("getThrowableIndex", ResourceLocation.class).invoke(manager, asset);
            check(type != null && original != null && keys.contains(type) && index != null
                && asset.equals(index.getClass().getMethod("getId").invoke(index))
                && index.getClass().getMethod("getType").invoke(index) == original, "explicit asset reference");
            seenTypes.add(type);
            rows.put(asset.toString(), type.toString());
        }
        var pairs = new StringBuilder();
        rows.forEach((asset, type) -> pairs.append(asset).append('\t').append(type).append('\n'));
        check(seenTypes.equals(keys) && HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
            .digest(pairs.toString().getBytes(US_ASCII))).equals(ASSET_TYPE_SHA), "exact projected assets");

        var packetClass = Class.forName(ROOT + "network.message.SPackSyncMessage");
        var packet = packetClass.getConstructor(Map.class).newInstance(cache);
        var channel = (SimpleChannel)field("network.NetworkHandler", "CHANNEL");
        var framed = new FriendlyByteBuf(Unpooled.buffer(1024, 16384));
        var body = new FriendlyByteBuf(Unpooled.buffer(1024, 16384));
        try {
            channel.encodeMessage(packet, framed);
            packetClass.getMethod("encode", packetClass, FriendlyByteBuf.class).invoke(null, packet, body);
            byte[] wire = ByteBufUtil.getBytes(framed);
            check(wire.length == 9286 && framed.readUnsignedByte() == 1 && framed.equals(body), "original registered writer");
            var restored = packetClass.getMethod("decode", FriendlyByteBuf.class).invoke(null, framed);
            check(!framed.isReadable() && packet.equals(restored), "original detached reader");
            Files.write(out.resolve("throwable-type-pack-sync.bin"), wire, StandardOpenOption.CREATE_NEW);
            Files.writeString(out.resolve("throwable-type-samples.tsv"), "asset\ttype\n" + pairs, US_ASCII, StandardOpenOption.CREATE_NEW);
            Files.writeString(out.resolve("throwable-type-authority.tsv"), authority, US_ASCII, StandardOpenOption.CREATE_NEW);
        } finally { framed.release(); body.release(); }
    }

    private static Object field(String owner, String name) throws Exception {
        return Class.forName(ROOT + owner).getField(name).get(null);
    }
    private static void check(boolean condition, String label) {
        if (!condition) throw new IllegalStateException("Unexpected PW2 throwable type " + label);
    }
}
