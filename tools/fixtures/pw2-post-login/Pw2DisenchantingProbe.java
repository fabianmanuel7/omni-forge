package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.lang.reflect.Field;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.fml.ModList;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.NetworkInstance;
import net.minecraftforge.network.NetworkRegistry;
import net.minecraftforge.network.PacketDistributor;
import net.minecraftforge.network.ServerStatusPing;
import net.minecraftforge.network.simple.SimpleChannel;

/** Detached original ID 1 codec only: no entity, dispatch, reply or config mutation. */
final class Pw2DisenchantingProbe {
    private static final String MOD = "disenchanting_table";
    private static final String CHANNEL = MOD + ":" + MOD;
    private static final String VERSION = "1";
    private static final String PREFIX = "forge.com.cursee.disenchanting_table.";
    private static final String PACKETS = PREFIX + "core.network.packet.";
    private static final String HEADER = "channel\tversion\tid\tregisteredDirection\tsendDirection\tfile\tmask\texperienceCost\tbytes\tsha256";
    private static final List<String> FLAGS = List.of("automatic_disenchanting", "resets_repair_cost", "requires_experience", "uses_points");

    private static Object field(Class<?> owner, Object target, String name) throws ReflectiveOperationException {
        Field f = owner.getDeclaredField(name);
        if (!f.trySetAccessible()) throw new IllegalAccessException(owner.getName() + "." + name);
        return f.get(target);
    }

    private static void check(boolean condition, String description) {
        if (!condition) throw new IllegalStateException("Disenchanting Table ID 1 fixture: " + description);
    }

    @SuppressWarnings("unchecked")
    static void capture(Path staged) throws Exception {
        var container = ModList.get().getModContainerById(MOD).orElseThrow();
        check("5.0.2".equals(container.getModInfo().getVersion().toString()), "mod version");
        Class<?> entrypoint = container.getMod().getClass();
        check(entrypoint.getName().equals(PREFIX + "DisenchantingTableForge"), "loaded entry point");
        ClassLoader loader = entrypoint.getClassLoader();
        Class<?> net = Class.forName(PREFIX + "core.network.ForgeNetwork", false, loader);
        var channel = (SimpleChannel) field(net, null, "INSTANCE");
        var instance = (NetworkInstance) field(SimpleChannel.class, channel, "instance");
        var name = instance.getChannelName();
        check(name.toString().equals(CHANNEL) &&
            ((Map<?, ?>) field(NetworkRegistry.class, null, "instances")).get(name) == instance, "registered instance");
        var getStatus = NetworkRegistry.class.getDeclaredMethod("buildChannelVersionsForListPing");
        check(getStatus.trySetAccessible(), "status lookup");
        var status = (ServerStatusPing.ChannelData) ((Map<?, ?>) getStatus.invoke(null)).get(name);
        check(status != null && name.equals(status.res()) && VERSION.equals(status.version()) && !status.required(), "status or version");
        Object codec = field(SimpleChannel.class, channel, "indexedCodec");
        check(field(codec.getClass(), codec, "networkInstance") == instance &&
            ((List<?>) field(SimpleChannel.class, channel, "loginPackets")).isEmpty(), "codec or login path");
        check(field(PacketDistributor.class, PacketDistributor.PLAYER, "direction") == NetworkDirection.PLAY_TO_CLIENT,
            "native observed distributor direction");
        var indexed = (Map<?, ?>) field(codec.getClass(), codec, "indicies");
        check(indexed.size() == 2, "expected two stock messages");
        Class<?> type = Class.forName(PACKETS + "ForgeConfigSyncS2CPacket", false, loader);
        Class<?> item = Class.forName(PACKETS + "ForgeItemSyncS2CPacket", false, loader);
        Object configBinding = null;
        boolean hasItem = false;
        for (var binding : indexed.entrySet()) {
            int id = ((Number) binding.getKey()).intValue();
            Object h = binding.getValue();
            Class<?> b = h.getClass();
            check(((Number) field(b, h, "index")).intValue() == id &&
                ((Optional<?>) field(b, h, "networkDirection")).isEmpty() &&
                ((Optional<?>) field(b, h, "loginIndexGetter")).isEmpty() &&
                ((Optional<?>) field(b, h, "loginIndexSetter")).isEmpty() &&
                ((Optional<?>) field(b, h, "encoder")).isPresent() &&
                ((Optional<?>) field(b, h, "decoder")).isPresent(), "native binding " + id);
            var typeInBinding = (Class<?>) field(b, h, "messageType");
            if (id == 1 && typeInBinding == type) configBinding = h;
            if (id == 2 && typeInBinding == item) hasItem = true;
        }
        check(configBinding != null && hasItem, "exact ID 1 and 2 classes");
        var reader = (Function<FriendlyByteBuf, ?>) ((Optional<?>) field(configBinding.getClass(), configBinding, "decoder")).orElseThrow();

        Class<?> stock = Class.forName(PREFIX + "core.ServerConfig", false, loader);
        // Snapshot the same independent static getter values used by createAndSend.
        int stockMask = maskOf(stock, null);
        int stockCost = (Integer) field(stock, null, "experience_cost");
        List<String> rows = new ArrayList<>();
        rows.add(HEADER);
        sample(staged, channel, type, reader, rows, "disenchanting-config-all-off.bin", 0, 0);
        sample(staged, channel, type, reader, rows, "disenchanting-config-alternating.bin", 5, Integer.MIN_VALUE);
        sample(staged, channel, type, reader, rows, "disenchanting-config-reverse.bin", 10, Integer.MAX_VALUE);
        sample(staged, channel, type, reader, rows, "disenchanting-config-cross.bin", 3, 0x01020304);
        sample(staged, channel, type, reader, rows, "disenchanting-config-stock.bin", stockMask, stockCost);
        check(maskOf(stock, null) == stockMask && (Integer) field(stock, null, "experience_cost") == stockCost,
            "fixture must not mutate stock settings");
        Files.writeString(staged.resolve("disenchanting-native-manifest.tsv"), String.join("\n", rows) + "\n",
            StandardCharsets.US_ASCII, StandardOpenOption.CREATE_NEW);
    }

    private static int maskOf(Class<?> owner, Object target) throws ReflectiveOperationException {
        int mask = 0;
        for (int i = 0; i < FLAGS.size(); i++) if ((Boolean) field(owner, target, FLAGS.get(i))) mask |= 1 << i;
        return mask;
    }

    private static boolean enabled(int mask, int bit) { return (mask & (1 << bit)) != 0; }

    private static void sample(Path staged, SimpleChannel channel, Class<?> type, Function<FriendlyByteBuf, ?> reader,
        List<String> rows, String file, int mask, int cost) throws Exception {
        Object original = type.getConstructor(boolean.class, boolean.class, boolean.class, boolean.class, int.class)
            .newInstance(enabled(mask, 0), enabled(mask, 1), enabled(mask, 2), enabled(mask, 3), cost);
        ByteBuffer canonical = ByteBuffer.allocate(9).put((byte) 1);
        for (int i = 0; i < FLAGS.size(); i++) canonical.put((byte) (enabled(mask, i) ? 1 : 0));
        canonical.putInt(cost);
        var wire = new FriendlyByteBuf(Unpooled.buffer(9, 9));
        var rewrite = new FriendlyByteBuf(Unpooled.buffer(9, 9));
        try {
            check(channel.encodeMessage(original, wire) == Integer.MIN_VALUE, "native writer returned login index");
            byte[] bytes = ByteBufUtil.getBytes(wire);
            check(Arrays.equals(canonical.array(), bytes) && wire.readUnsignedByte() == 1, "native wire shape");
            Object result = reader.apply(wire);
            check(type.isInstance(result) && result != original && !wire.isReadable() &&
                maskOf(type, result) == mask && (Integer) field(type, result, "experience_cost") == cost, "native reader semantics");
            check(channel.encodeMessage(result, rewrite) == Integer.MIN_VALUE &&
                Arrays.equals(bytes, ByteBufUtil.getBytes(rewrite)), "native rewrite");
            String digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
            rows.add(String.join("\t", CHANNEL, VERSION, "1", "unspecified", "PLAY_TO_CLIENT", file,
                Integer.toString(mask), Integer.toString(cost), "9", digest));
            Files.write(staged.resolve(file), bytes, StandardOpenOption.CREATE_NEW);
        } finally {
            wire.release();
            rewrite.release();
        }
    }
}
