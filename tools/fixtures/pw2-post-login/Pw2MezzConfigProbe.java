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
import java.util.UUID;
import java.util.function.Function;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.fml.ModList;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.NetworkInstance;
import net.minecraftforge.network.NetworkRegistry;
import net.minecraftforge.network.ServerStatusPing;
import net.minecraftforge.network.simple.SimpleChannel;

/** Detached original MezzConfig ID 0 writer/reader; exclusively synthetic UUIDs. */
final class Pw2MezzConfigProbe {
    private static final String MOD = "mezz_config";
    private static final String CHANNEL = MOD + ":server_config";
    private static final String VERSION = "2";
    private static final String PREFIX = "net.mezzdev.config.";
    private static final String IDENTITY = PREFIX + "server.ServerIdentityPayload";
    private static final String CHUNK = PREFIX + "server.ServerConfigSyncChunkPayload";
    private static final String HEADER = "channel\tversion\tid\tdirection\tfile\tbytes\tsha256";

    private static Object field(Class<?> owner, Object target, String name) throws Exception {
        Field f = owner.getDeclaredField(name);
        if (!f.trySetAccessible()) throw new IllegalAccessException(owner.getName() + "." + name);
        return f.get(target);
    }

    private static void check(boolean condition, String description) {
        if (!condition) throw new IllegalStateException("MezzConfig ID 0 fixture: " + description);
    }

    @SuppressWarnings("unchecked")
    static void capture(Path staged) throws Exception {
        var container = ModList.get().getModContainerById(MOD).orElseThrow();
        check("0.7.1".equals(container.getModInfo().getVersion().toString()), "mod version");
        Class<?> entrypoint = container.getMod().getClass();
        check(entrypoint.getName().equals(PREFIX + "forge.ConfigForge"), "loaded entry point");
        ClassLoader loader = entrypoint.getClassLoader();
        Class<?> runtime = Class.forName(PREFIX + "minecraft.MinecraftConfigRuntime", false, loader);
        Class<?> net = Class.forName(PREFIX + "forge.ConfigForgeNetwork", false, loader);
        Object sender = field(runtime, null, "sender");
        check(sender != null && sender.getClass().getName().equals(net.getName() + "$1") &&
            sender.getClass().getClassLoader() == loader, "registered stock sender");
        Object owner = field(sender.getClass(), sender, "this$0");
        check(owner != null && owner.getClass() == net, "registered stock network owner");
        var channel = (SimpleChannel) field(net, owner, "channel");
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
        var indexed = (Map<?, ?>) field(codec.getClass(), codec, "indicies");
        check(indexed.size() == 2, "stock count");
        var type = Class.forName(IDENTITY, false, loader);
        Object identityBinding = null;
        boolean hasChunk = false;
        for (var binding : indexed.entrySet()) {
            int id = ((Number) binding.getKey()).intValue();
            Object h = binding.getValue();
            Class<?> b = h.getClass();
            check(((Number) field(b, h, "index")).intValue() == id &&
                Optional.of(NetworkDirection.PLAY_TO_CLIENT).equals(field(b, h, "networkDirection")) &&
                ((Optional<?>) field(b, h, "loginIndexGetter")).isEmpty() &&
                ((Optional<?>) field(b, h, "loginIndexSetter")).isEmpty() &&
                ((Optional<?>) field(b, h, "encoder")).isPresent() &&
                ((Optional<?>) field(b, h, "decoder")).isPresent(), "PLAY binding " + id);
            var messageClass = (Class<?>) field(b, h, "messageType");
            if (id == 0 && messageClass == type) identityBinding = h;
            if (id == 1 && messageClass.getName().equals(CHUNK) && messageClass.getClassLoader() == loader) hasChunk = true;
        }
        check(identityBinding != null && hasChunk, "two expected original bindings");
        var reader = (Function<FriendlyByteBuf, ?>) ((Optional<?>) field(identityBinding.getClass(), identityBinding, "decoder")).orElseThrow();

        // Never read the world's real server identity or call a stock live handler.
        List<String> rows = new ArrayList<>();
        rows.add(HEADER);
        sample(channel, type, reader, staged, rows, "mezz-id-zero.bin", new UUID(0, 0));
        sample(channel, type, reader, staged, rows, "mezz-id-order.bin", new UUID(0x0011223344556677L, 0x8899aabbccddeeffL));
        sample(channel, type, reader, staged, rows, "mezz-id-extremes.bin", new UUID(Long.MIN_VALUE, Long.MAX_VALUE));
        Files.writeString(staged.resolve("mezz-config-native-manifest.tsv"), String.join("\n", rows) + "\n",
            StandardCharsets.US_ASCII, StandardOpenOption.CREATE_NEW);
    }

    private static void sample(SimpleChannel channel, Class<?> type, Function<FriendlyByteBuf, ?> reader,
        Path staged, List<String> rows, String file, UUID id) throws Exception {
        Object original = type.getConstructor(UUID.class).newInstance(id);
        byte[] expected = ByteBuffer.allocate(17).put((byte) 0)
            .putLong(id.getMostSignificantBits()).putLong(id.getLeastSignificantBits()).array();
        var wire = new FriendlyByteBuf(Unpooled.buffer(17, 17));
        var rewritten = new FriendlyByteBuf(Unpooled.buffer(17, 17));
        try {
            check(channel.encodeMessage(original, wire) == Integer.MIN_VALUE, "identity writer returned a login index");
            byte[] bytes = ByteBufUtil.getBytes(wire);
            check(Arrays.equals(bytes, expected) && wire.readUnsignedByte() == 0, "original UUID wire format");
            Object decoded = reader.apply(wire);
            check(type.isInstance(decoded) && decoded != original && !wire.isReadable() &&
                id.equals(type.getMethod("serverId").invoke(decoded)), "original reader");
            check(channel.encodeMessage(decoded, rewritten) == Integer.MIN_VALUE &&
                Arrays.equals(bytes, ByteBufUtil.getBytes(rewritten)), "original rewrite");
            String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
            rows.add(String.join("\t", CHANNEL, VERSION, "0", "PLAY_TO_CLIENT", file, "17", hash));
            Files.write(staged.resolve(file), bytes, StandardOpenOption.CREATE_NEW);
        } finally {
            wire.release();
            rewritten.release();
        }
    }
}
