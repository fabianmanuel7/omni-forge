package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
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
import net.minecraftforge.network.simple.SimpleChannel;

/** Read schema metadata only, then exercise the detached codecs using explicit *synthetic* booleans. */
final class Pw2MezzChunksProbe {
    private static final String PREFIX = "net.mezzdev.config.";
    private static final String CHANNEL = "mezz_config:server_config";
    private static final List<String> NAMES = List.of("enableCheatModeForOp", "enableCheatModeForCreative", "enableCheatModeForGive");

    private static void check(boolean valid, String label) {
        if (!valid) throw new IllegalStateException("Unexpected stock Mezz schema/transport: " + label);
    }

    private static Object field(Class<?> owner, Object target, String name) throws Exception {
        Field f = owner.getDeclaredField(name);
        check(f.trySetAccessible(), "field " + name);
        return f.get(target);
    }

    private static Method method(Class<?> owner, String name, Class<?>... types) throws Exception {
        Method m = owner.getDeclaredMethod(name, types);
        check(m.trySetAccessible(), "method " + name);
        return m;
    }

    private static Object invoke(Object target, String name) throws Exception {
        return target.getClass().getMethod(name).invoke(target);
    }

    @SuppressWarnings("unchecked")
    static void capture(Path staged) throws Exception {
        var mezz = ModList.get().getModContainerById("mezz_config").orElseThrow();
        var jei = ModList.get().getModContainerById("jei").orElseThrow();
        check(mezz.getModInfo().getVersion().toString().equals("0.7.1") &&
              jei.getModInfo().getVersion().toString().equals("15.75.0.244"), "mod versions");
        ClassLoader loader = mezz.getMod().getClass().getClassLoader();
        String server = PREFIX + "server.";
        Class<?> provider = Class.forName(PREFIX + "registration.ConfigProvider", false, loader);
        Object manager = provider.getMethod("getConfigManager").invoke(null);
        // Exact method called by ServerConfigRuntime.onPlayerJoin. Don't call the
        // live sender, serializeValues(), config get(), or a configuration reader.
        var syncs = (Collection<?>) invoke(manager, "getServerSynchronizations");
        check(syncs.size() == 1, "synchronized schema census");
        Object sync = syncs.iterator().next();
        Object key = invoke(sync, "getKey");
        check("jei".equals(invoke(key, "modId")) && "jei-server.ini".equals(invoke(key, "configFileName")), "schema key");
        Object schema = invoke(sync, "getSchema");
        check("SERVER".equals(invoke(schema, "getType").toString()), "schema type");
        var categories = (List<?>) invoke(schema, "getCategories");
        check(categories.size() == 1 && "permissions".equals(invoke(categories.get(0), "getName")), "category");
        var fields = (List<?>) invoke(categories.get(0), "getConfigValues");
        check(fields.size() == NAMES.size(), "field count");
        List<String> names = new ArrayList<>();
        for (Object field : fields) {
            Object serializer = invoke(field, "getSerializer");
            check(serializer.getClass().getName().equals(PREFIX + "serializers.BooleanSerializer") &&
                Boolean.class == invoke(serializer, "getValueClass"), "field serializer");
            names.add((String) invoke(field, "getName"));
        }
        check(names.equals(NAMES), "exact ordered field names");

        Class<?> runtime = Class.forName(PREFIX + "minecraft.MinecraftConfigRuntime", false, loader);
        Object sender = field(runtime, null, "sender");
        Class<?> net = Class.forName(PREFIX + "forge.ConfigForgeNetwork", false, loader);
        check(sender != null && sender.getClass().getName().equals(net.getName() + "$1"), "stock network sender");
        Object owner = field(sender.getClass(), sender, "this$0");
        check(owner.getClass() == net, "stock network owner");
        var channel = (SimpleChannel) field(net, owner, "channel");
        var instance = (NetworkInstance) field(SimpleChannel.class, channel, "instance");
        var channelName = instance.getChannelName();
        check(CHANNEL.equals(channelName.toString()) && "2".equals(field(NetworkInstance.class, instance, "networkProtocolVersion")) &&
            ((Map<?, ?>) field(NetworkRegistry.class, null, "instances")).get(channelName) == instance, "stock channel identity");
        Object codec = field(SimpleChannel.class, channel, "indexedCodec");
        check(field(codec.getClass(), codec, "networkInstance") == instance, "stock codec owner");
        var entries = (Map<?, ?>) field(codec.getClass(), codec, "indicies");
        check(entries.size() == 2, "stock message count");
        Object h = entries.entrySet().stream().filter(e -> ((Number)e.getKey()).intValue() == 1).findFirst().orElseThrow().getValue();
        Class<?> binding = h.getClass();
        Class<?> type = Class.forName(server + "ServerConfigSyncChunkPayload", false, loader);
        check(type == field(binding, h, "messageType") && ((Number)field(binding, h, "index")).intValue() == 1 &&
            Optional.of(NetworkDirection.PLAY_TO_CLIENT).equals(field(binding, h, "networkDirection")) &&
            ((Optional<?>)field(binding, h, "encoder")).isPresent(), "PLAY packet binding");
        var reader = (Function<FriendlyByteBuf, ?>)((Optional<?>) field(binding, h, "decoder")).orElseThrow();

        Class<?> row = Class.forName(server + "ServerConfigValueData", false, loader);
        Class<?> doc = Class.forName(server + "ServerConfigSyncPayload", false, loader);
        Class<?> payloadCodec = Class.forName(server + "ServerConfigPayloadCodec", false, loader);
        Class<?> chunker = Class.forName(server + "ServerConfigPayloadChunker", false, loader);
        var encode = method(payloadCodec, "encodeSync", doc);
        var decode = method(payloadCodec, "decodeSync", byte[].class);
        var split = method(chunker, "split", byte[].class, long.class); // explicit artificial ID; don't mutate original counter
        List<String> lines = new ArrayList<>();
        lines.add("channel\tversion\tid\tdirection\tmod\tschema\tcategory\tfields\tfile\tbytes\tsha256");
        for (int sample = 0; sample < 2; sample++) {
            String file = "mezz-chunks-native-" + (sample == 0 ? "a" : "b") + ".bin";
            List<Object> values = new ArrayList<>();
            for (int i = 0; i < names.size(); i++) {
                Object serializer = invoke(fields.get(i), "getSerializer");
                String text = (String)serializer.getClass().getMethod("serialize", Boolean.class)
                    .invoke(serializer, (sample + i) % 2 == 0);
                values.add(row.getConstructor(String.class, String.class, String.class)
                    .newInstance("permissions", names.get(i), text));
            }
            Object document = doc.getConstructor(key.getClass(), List.class).newInstance(key, values);
            byte[] original = (byte[]) encode.invoke(null, document);
            check(document.equals(decode.invoke(null, (Object) original)), "original schema codec round trip");
            long artificialMessageId = sample == 0 ? 1L : Long.MAX_VALUE;
            var chunks = (List<byte[]>)split.invoke(null, original, artificialMessageId);
            check(chunks.size() == 1, "single stock schema chunk");
            var reassembler = Class.forName(server + "ServerConfigPayloadReassembler", false, loader);
            var ctor = reassembler.getDeclaredConstructor();
            check(ctor.trySetAccessible(), "detached reassembler constructor");
            var assembled = (Optional<byte[]>)method(reassembler, "accept", byte[].class)
                .invoke(ctor.newInstance(), (Object) chunks.get(0));
            check(assembled.isPresent() && Arrays.equals(assembled.get(), original), "original reassembler");
            byte[] wire = write(type, channel, reader, chunks.get(0));
            lines.add(String.join("\t", CHANNEL, "2", "1", "PLAY_TO_CLIENT", "jei", "jei-server.ini", "permissions",
                String.join(",", names), file, Integer.toString(wire.length),
                HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(wire))));
            Files.write(staged.resolve(file), wire);
        }
        Files.writeString(staged.resolve("mezz-chunks-native-manifest.tsv"), String.join("\n", lines) + "\n", StandardCharsets.US_ASCII);
    }

    private static byte[] write(Class<?> type, SimpleChannel channel, Function<FriendlyByteBuf, ?> reader, byte[] payload)
        throws Exception {
        Object original = type.getConstructor(byte[].class).newInstance((Object) payload);
        var wire = new FriendlyByteBuf(Unpooled.buffer(512, 512));
        var rewritten = new FriendlyByteBuf(Unpooled.buffer(512, 512));
        try {
            check(channel.encodeMessage(original, wire) == Integer.MIN_VALUE, "unexpected login index");
            byte[] bytes = ByteBufUtil.getBytes(wire);
            check(wire.readUnsignedByte() == 1, "wire discriminator");
            Object decoded = reader.apply(wire);
            check(type.isInstance(decoded) && !wire.isReadable() &&
                Arrays.equals(payload, (byte[]) invoke(decoded, "payload")), "registered reader");
            check(channel.encodeMessage(decoded, rewritten) == Integer.MIN_VALUE &&
                Arrays.equals(bytes, ByteBufUtil.getBytes(rewritten)), "registered rewrite");
            return bytes;
        } finally {
            wire.release();
            rewritten.release();
        }
    }
}
