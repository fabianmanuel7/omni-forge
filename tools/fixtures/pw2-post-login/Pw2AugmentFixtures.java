package omniforge.fixture;

import com.mrcrayfish.backpacked.common.augment.Augment;
import com.mrcrayfish.backpacked.common.augment.AugmentType;
import com.mrcrayfish.backpacked.common.augment.Augments.Position;
import com.mrcrayfish.backpacked.core.ModAugmentTypes;
import com.mrcrayfish.backpacked.core.ModRegistries;
import com.mrcrayfish.backpacked.network.message.MessageSyncAugmentChange;
import com.mrcrayfish.framework.api.registry.RegistryEntry;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.IdentityHashMap;
import java.util.Set;
import java.util.TreeMap;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.registries.ForgeRegistry;
import net.minecraftforge.registries.RegistryManager;

/** Full stock type catalog and detached writer specimens, not handlers, gameplay or a connection. */
final class Pw2AugmentFixtures {
    private static final Set<String> NAMES = Set.of("empty", "farmhand", "funnelling", "giant",
        "hopper_bridge", "imbued_hide", "immortal", "lightweaver", "lootbound", "quiverlink",
        "recall", "reforge", "seedflow");

    static void capture(Path output) throws Exception {
        var registry = ModRegistries.AUGMENT_TYPES;
        ForgeRegistry<AugmentType<? extends Augment<?>>> forge = RegistryManager.ACTIVE.getRegistry(registry.getKey());
        check(forge != null && forge.getRegistryName().toString().equals("backpacked:augment_types"), "registry");
        var snap = forge.makeSnapshot();
        check(snap.ids.size() == 13 && forge.getKeys().equals(snap.ids.keySet())
            && snap.aliases.isEmpty() && snap.overrides.isEmpty() && snap.blocked.isEmpty(), "snapshot");

        // Cross the declared entry, active Framework and Forge lookup by key/object/ID.
        var types = new TreeMap<String,AugmentType<?>>();
        for (var f : ModAugmentTypes.class.getDeclaredFields()) {
            if (f.getType() != RegistryEntry.class) continue;
            var declared = (RegistryEntry<?>) f.get(null);
            var key = declared.getId();
            var type = (AugmentType<?>) declared.get();
            check(type != null && registry.getKey().equals(declared.getRegistryKey()) && key.equals(type.id())
                && "backpacked".equals(key.m_135827_()) && NAMES.contains(key.m_135815_())
                && registry.containsKey(key) && registry.getValue(key) == type && forge.getValue(key) == type
                && forge.getKey(type).equals(key) && types.put(key.toString(),type) == null, "declared type " + key);
        }
        var iterated = new IdentityHashMap<AugmentType<?>,Boolean>();
        for (var type : registry) check(iterated.put(type,true) == null && types.get(type.id().toString()) == type, "iteration");
        check(iterated.size() == 13 && types.size() == 13 && Position.values().length == 4, "cardinality");
        var authority = new StringBuilder("name\tid\n");
        var samples = new StringBuilder("name\tposition\tbytes\tsha256\n");
        var ids = new HashSet<Integer>();
        int i = 0;
        for (var entry : types.entrySet()) {
            var type = entry.getValue();
            var key = type.id();
            int id = forge.getID(type);
            check(id >= 0 && ids.add(id) && forge.getID(key) == id && forge.getValue(id) == type
                && snap.ids.containsKey(key) && snap.ids.getInt(key) == id, "stock numeric ID " + key);
            authority.append(key).append('\t').append(id).append('\n');
            var position = Position.values()[i++ % 4];
            byte[] body = original(type, position);
            String digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(body));
            Files.write(output.resolve("augment-" + key.m_135815_() + ".bin"),body,StandardOpenOption.CREATE_NEW);
            samples.append(key).append('\t').append(position.ordinal()).append('\t').append(body.length)
                .append('\t').append(digest).append('\n');
        }
        Files.writeString(output.resolve("augment-authority.tsv"),authority,StandardOpenOption.CREATE_NEW);
        Files.writeString(output.resolve("augment-samples.tsv"),samples,StandardOpenOption.CREATE_NEW);
    }

    private static <T extends Augment<T>> byte[] original(AugmentType<T> type, Position p) {
        T def = type.defaultSupplier().get();
        check(def != null && def.type() == type, "default " + type.id());
        var sample = new MessageSyncAugmentChange(p,def);
        var codec = new MessageSyncAugmentChange();
        var wire = buffer(); var again = buffer(); var tail = buffer();
        try {
            codec.encode(sample,wire);
            byte[] bytes = ByteBufUtil.getBytes(wire);
            var msg = codec.decode(wire);
            check(!wire.isReadable() && msg.position() == p && msg.augment() != null && msg.augment().type() == type,
                "native message read " + type.id());
            codec.encode(msg,again);
            check(Arrays.equals(bytes,ByteBufUtil.getBytes(again)), "native message rewrite " + type.id());

            // Read the actual outer fields with their stock codecs, verify the remainder against
            // the registered per-type writer, and finally run its own reader to exhaustion.
            check(again.m_130066_(Position.class) == p && type.id().equals(again.m_130281_()), "wire prefix " + type.id());
            type.encoder().accept(tail,def);
            check(again.equals(tail), "type tail " + type.id());
            T decoded = type.decoder().apply(again);
            check(!again.isReadable() && decoded != null && decoded.type() == type, "native type read " + type.id());
            return bytes;
        } finally { wire.release(); again.release(); tail.release(); }
    }

    private static FriendlyByteBuf buffer() { return new FriendlyByteBuf(Unpooled.buffer(64,8192)); }
    private static void check(boolean pass, String label) {
        if (!pass) throw new IllegalStateException("Unexpected Backpacked " + label);
    }
}
