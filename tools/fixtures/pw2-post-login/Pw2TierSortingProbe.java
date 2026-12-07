package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.lang.reflect.Field;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.common.TierSortingRegistry;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.NetworkInstance;
import net.minecraftforge.network.NetworkRegistry;
import net.minecraftforge.network.ServerStatusPing;
import net.minecraftforge.network.simple.SimpleChannel;

/** Detached original Forge tier writer/reader. No player, network send or global tier mutation. */
final class Pw2TierSortingProbe {
    private static Object field(Class<?> owner, Object receiver, String name) throws Exception {
        Field f = owner.getDeclaredField(name);
        if (!f.trySetAccessible()) throw new IllegalAccessException(owner.getName() + "." + name);
        return f.get(receiver);
    }

    private static void check(boolean ok, String what) {
        if (!ok) throw new IllegalStateException("PW2 Forge tier capture: " + what);
    }

    @SuppressWarnings("unchecked")
    static void capture(Path staged) throws Exception {
        var ch = (SimpleChannel) field(TierSortingRegistry.class, null, "SYNC_CHANNEL");
        var instance = (NetworkInstance) field(SimpleChannel.class, ch, "instance");
        var name = instance.getChannelName();
        check("forge:tier_sorting".equals(name.toString()) &&
            ((Map<?, ?>) field(NetworkRegistry.class, null, "instances")).get(name) == instance, "channel registration");
        var statusMethod = NetworkRegistry.class.getDeclaredMethod("buildChannelVersionsForListPing");
        check(statusMethod.trySetAccessible(), "STATUS lookup");
        var status = (ServerStatusPing.ChannelData) ((Map<?, ?>) statusMethod.invoke(null)).get(name);
        check(status != null && name.equals(status.res()) && "1.0".equals(status.version()) && !status.required(), "channel version or absent acceptance");
        Object codec = field(SimpleChannel.class, ch, "indexedCodec");
        check(field(codec.getClass(), codec, "networkInstance") == instance &&
            ((List<?>) field(SimpleChannel.class, ch, "loginPackets")).isEmpty(), "codec or login path");
        var entries = (Map<?, ?>) field(codec.getClass(), codec, "indicies");
        check(entries.size() == 1, "one registered message");
        var entry = entries.entrySet().iterator().next();
        Object binding = entry.getValue();
        Class<?> b = binding.getClass();
        var type = Class.forName("net.minecraftforge.common.TierSortingRegistry$SyncPacket");
        check(((Number) entry.getKey()).intValue() == 0 && ((Number) field(b, binding, "index")).intValue() == 0 &&
            field(b, binding, "messageType") == type &&
            Optional.of(NetworkDirection.PLAY_TO_CLIENT).equals(field(b, binding, "networkDirection")) &&
            ((Optional<?>) field(b, binding, "loginIndexGetter")).isEmpty() &&
            ((Optional<?>) field(b, binding, "loginIndexSetter")).isEmpty() &&
            ((Optional<?>) field(b, binding, "encoder")).isPresent(), "PLAY binding");
        var decoder = (Function<FriendlyByteBuf, ?>) ((Optional<?>) field(b, binding, "decoder")).orElseThrow();

        // This is the same list and mapping used by Forge's syncToPlayer, without invoking a send.
        var tiers = List.copyOf(TierSortingRegistry.getSortedTiers());
        var names = tiers.stream().map(TierSortingRegistry::getName).toList();
        check(names.size() >= 6 && names.size() <= 256 && new HashSet<>(names).size() == names.size(), "tier count or duplicates");
        var registered = (Map<?, ?>) field(TierSortingRegistry.class, null, "tiers");
        check(new HashSet<>(names).equals(registered.keySet()), "sorted tiers must exactly cover live registrations");
        for (int i = 0; i < names.size(); i++) {
            var id = names.get(i);
            check(id != null && id.toString().length() <= 256 &&
                id.toString().matches("[a-z0-9_.-]+:[a-z0-9_./-]+") &&
                TierSortingRegistry.byName(id) == tiers.get(i), "tier identity");
        }
        var ctor = type.getDeclaredConstructor(List.class);
        check(ctor.trySetAccessible(), "packet constructor");
        Object original = ctor.newInstance(names);
        var first = new FriendlyByteBuf(Unpooled.buffer(256, 65536));
        var again = new FriendlyByteBuf(Unpooled.buffer(256, 65536));
        try {
            check(ch.encodeMessage(original, first) == Integer.MIN_VALUE, "writer returned login index");
            byte[] payload = ByteBufUtil.getBytes(first);
            check(first.readUnsignedByte() == 0, "discriminator");
            Object decoded = decoder.apply(first);
            check(type.isInstance(decoded) && decoded != original && !first.isReadable() &&
                names.equals(field(type, decoded, "tiers")), "reader or semantic order");
            check(ch.encodeMessage(decoded, again) == Integer.MIN_VALUE && Arrays.equals(payload, ByteBufUtil.getBytes(again)), "original rewrite");
            check(tiers.equals(TierSortingRegistry.getSortedTiers()), "live tier order changed");
            String sha = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(payload));
            String manifest = "channel\tversion\tid\tdirection\tcount\tbytes\tsha256\nforge:tier_sorting\t1.0\t0\tPLAY_TO_CLIENT\t" +
                names.size() + "\t" + payload.length + "\t" + sha + "\n" +
                String.join("\n", names.stream().map(Object::toString).toList()) + "\n";
            Files.write(staged.resolve("tier-sorting-native.bin"), payload, StandardOpenOption.CREATE_NEW);
            Files.writeString(staged.resolve("tier-sorting-native.tsv"), manifest, StandardCharsets.US_ASCII, StandardOpenOption.CREATE_NEW);
        } finally {
            first.release();
            again.release();
        }
    }
}
