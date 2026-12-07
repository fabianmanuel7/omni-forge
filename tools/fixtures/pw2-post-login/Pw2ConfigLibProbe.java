package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.TreeMap;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.fml.ModList;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.NetworkInstance;
import net.minecraftforge.network.NetworkRegistry;
import net.minecraftforge.network.PacketDistributor;
import net.minecraftforge.network.ServerStatusPing;
import net.minecraftforge.network.simple.SimpleChannel;

/** Original ConfigLib channel writer and scalar readers; no packet handler, send, or config write. */
final class Pw2ConfigLibProbe {
    private static final String MOD = "supermartijn642configlib";
    private static final String CHANNEL = MOD + ":sync_configs";
    private static final String VERSION = "1.1.8";
    private static final String CONFIG = "betterarcheology-common.toml";
    private static final String FILE = "configlib-native-betterarcheology.bin";

    private static void check(boolean condition, String detail) {
        if (condition) return;
        var failure = new IllegalStateException("ConfigLib fixture " + detail);
        var stack = failure.getStackTrace();
        failure.setStackTrace(Arrays.copyOfRange(stack, 1, stack.length));
        throw failure;
    }

    private static Object read(Class<?> owner, Object receiver, String name) throws ReflectiveOperationException {
        Field field = owner.getDeclaredField(name);
        if (!field.trySetAccessible()) throw new IllegalAccessException(owner.getName() + "." + name);
        return field.get(receiver);
    }

    private static Method method(Class<?> owner, String name, Class<?>... args) throws ReflectiveOperationException {
        Method result = owner.getDeclaredMethod(name, args);
        if (!result.trySetAccessible()) throw new IllegalAccessException(owner.getName() + "." + name);
        return result;
    }

    static void capture(Path staged) throws Exception {
        var container = ModList.get().getModContainerById(MOD).orElseThrow();
        check(VERSION.equals(container.getModInfo().getVersion().toString()), "loaded mod version");
        Class<?> lib = container.getMod().getClass();
        check(lib.getName().equals("com.supermartijn642.configlib.ConfigLib"), "loaded entry point");
        SimpleChannel channel = (SimpleChannel) read(lib, null, "channel");
        var instance = (NetworkInstance) read(SimpleChannel.class, channel, "instance");
        var name = instance.getChannelName();
        check(CHANNEL.equals(name.toString()) &&
            ((Map<?, ?>) read(NetworkRegistry.class, null, "instances")).get(name) == instance,
            "actual stock channel registration");
        var status = (ServerStatusPing.ChannelData) ((Map<?, ?>)
            method(NetworkRegistry.class, "buildChannelVersionsForListPing").invoke(null)).get(name);
        check(status != null && name.equals(status.res()) && VERSION.equals(status.version()) && !status.required(),
            "stock STATUS rejects absent channel");
        Method accepts = method(lib, "canConnectWith", String.class);
        check(Boolean.TRUE.equals(accepts.invoke(null, VERSION)) &&
            Boolean.FALSE.equals(accepts.invoke(null, "0.invalid.fixture")), "exact stock version acceptance");

        Object codec = read(SimpleChannel.class, channel, "indexedCodec");
        check(read(codec.getClass(), codec, "networkInstance") == instance, "registered codec owner");
        var indexed = (Map<?, ?>) read(codec.getClass(), codec, "indicies");
        check(indexed.size() == 1, "one registered message");
        var messageRow = indexed.entrySet().iterator().next();
        Object handler = messageRow.getValue();
        Class<?> binding = handler.getClass();
        Class<?> message = (Class<?>) read(binding, handler, "messageType");
        check(((Number) messageRow.getKey()).intValue() == 0 && ((Integer) read(binding, handler, "index")) == 0 &&
            message.getName().equals("com.supermartijn642.configlib.ConfigSyncPacket") &&
            message.getClassLoader() == lib.getClassLoader(), "stock message identity");
        check(((Optional<?>) read(binding, handler, "networkDirection")).isEmpty() &&
            ((Optional<?>) read(binding, handler, "loginIndexGetter")).isEmpty() &&
            ((Optional<?>) read(binding, handler, "loginIndexSetter")).isEmpty() &&
            ((List<?>) read(SimpleChannel.class, channel, "loginPackets")).isEmpty(), "no explicit direction or login path");
        check(((Optional<?>) read(binding, handler, "encoder")).isPresent() &&
            ((Optional<?>) read(binding, handler, "decoder")).isPresent(), "native encoder and decoder registered");
        check(read(PacketDistributor.class, PacketDistributor.PLAYER, "direction") ==
            NetworkDirection.PLAY_TO_CLIENT, "stock player send is clientbound PLAY");

        var configs = (List<?>) read(lib, null, "SYNCABLE_CONFIGS");
        var index = (Map<?, ?>) read(lib, null, "SYNCABLE_CONFIGS_BY_IDENTIFIER");
        check(configs.size() == 1 && index.size() == 1 && index.get(CONFIG) == configs.get(0),
            "exact registered syncable config");
        Object config = configs.get(0);
        Class<?> modConfig = config.getClass();
        check(modConfig.getName().equals("com.supermartijn642.configlib.ModConfig") &&
            CONFIG.equals(method(modConfig, "getIdentifier").invoke(config)) &&
            "betterarcheology".equals(method(modConfig, "getModid").invoke(config)), "Better Archeology config owner");
        var ctor = message.getDeclaredConstructor(modConfig);
        if (!ctor.trySetAccessible()) throw new IllegalAccessException("registered ConfigSyncPacket constructor");
        Object packet = ctor.newInstance(config);
        check(read(message, packet, "config") == config, "packet uses actual loaded config");

        var entries = (List<?>) read(modConfig, config, "syncableEntries");
        check(entries.size() == 25, "exact syncable entry count");
        Map<String, Object> byPath = new TreeMap<>();
        for (Object entry : entries) {
            Class<?> clazz = entry.getClass();
            String path = (String) read(clazz, entry, "combinedPath");
            check(path != null && path.matches("[a-zA-Z]+(?:\\.[a-zA-Z]+)+") && path.length() <= 96 &&
                byPath.put(path, entry) == null && Boolean.TRUE.equals(read(clazz, entry, "hasBeenInitialized")) &&
                Boolean.FALSE.equals(read(clazz, entry, "wrongSide")) && read(clazz, entry, "syncedValue") == null,
                "unique initialized and locally loaded syncable entry");
        }

        var wire = new FriendlyByteBuf(Unpooled.buffer(1536, 2048));
        try {
            check(channel.encodeMessage(packet, wire) == Integer.MIN_VALUE && wire.readableBytes() <= 2048,
                "registered encoder framing");
            byte[] payload = ByteBufUtil.getBytes(wire);
            // The exact UTF prefix must be canonical, as emitted by the stock Minecraft writer.
            byte[] identifier = CONFIG.getBytes(StandardCharsets.US_ASCII);
            check(wire.readUnsignedByte() == 0 && wire.readUnsignedByte() == identifier.length,
                "wire id and canonical config identifier length");
            byte[] actualIdentifier = new byte[identifier.length];
            wire.readBytes(actualIdentifier);
            check(Arrays.equals(actualIdentifier, identifier), "wire config identifier");
            check(wire.readInt() == entries.size(), "wire config entry count");
            Map<String, byte[]> state = new TreeMap<>();
            int booleans = 0, integers = 0, doubles = 0;
            for (int i = 0; i < entries.size(); i++) {
                int keyLen = wire.readInt();
                check(keyLen > 0 && keyLen <= 96 && wire.readableBytes() >= keyLen + 4, "wire key bound");
                byte[] key = new byte[keyLen];
                wire.readBytes(key);
                String path = new String(key, StandardCharsets.US_ASCII);
                Object entry = byPath.get(path);
                check(entry != null && !state.containsKey(path), "exact non-duplicate wire key");
                Class<?> clazz = entry.getClass();
                Object serializer = read(clazz, entry, "configEntry");
                Class<?> ser = serializer.getClass();
                Object value = read(clazz, entry, "value");
                int valueLen = wire.readInt();
                int requiredLen;
                if (value instanceof Boolean) { booleans++; requiredLen = 1; }
                else if (value instanceof Integer) { integers++; requiredLen = 4; }
                else if (value instanceof Double n && Double.isFinite(n)) { doubles++; requiredLen = 8; }
                else throw new IllegalStateException("ConfigLib fixture unexpected loaded value type");
                check(valueLen == requiredLen && wire.readableBytes() >= valueLen, "wire scalar bound");
                byte[] raw = new byte[valueLen];
                wire.readBytes(raw);
                ByteBuffer bytes = ByteBuffer.wrap(raw);
                // The whole-message decoder mutates global syncedValue. Only use original scalar readers.
                Object decoded = method(ser, "read", ByteBuffer.class).invoke(serializer, bytes);
                check(!bytes.hasRemaining() && Objects.equals(value, decoded) &&
                    Boolean.TRUE.equals(method(ser, "validateValue", value.getClass()).invoke(serializer, decoded)),
                    "original scalar reader and validator match live loaded config");
                byte[] encoded = (byte[]) method(ser, "write", value.getClass()).invoke(serializer, decoded);
                check(Arrays.equals(raw, encoded) && Objects.equals(value, read(clazz, entry, "value")) &&
                    read(clazz, entry, "syncedValue") == null, "original scalar round trip without sync mutation");
                state.put(path, encoded);
            }
            check(!wire.isReadable() && state.size() == entries.size() &&
                booleans == 16 && integers == 6 && doubles == 3, "exact schema and frame exhaustion");
            MessageDigest semantic = MessageDigest.getInstance("SHA-256");
            for (var entry : state.entrySet()) {
                byte[] key = entry.getKey().getBytes(StandardCharsets.US_ASCII);
                byte[] value = entry.getValue();
                digestField(semantic, key);
                digestField(semantic, value);
            }
            String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(payload));
            String stateHash = HexFormat.of().formatHex(semantic.digest());
            Files.write(staged.resolve(FILE), payload);
            String header = "channel\tversion\tid\tregisteredDirection\tplayDirection\tfile\tconfig\tentries\tbooleans\tintegers\tdoubles\tbytes\tsha256\tstateSha256";
            String row = String.join("\t", CHANNEL, VERSION, "0", "unspecified", "PLAY_TO_CLIENT", FILE,
                CONFIG, "25", "16", "6", "3", Integer.toString(payload.length), hash, stateHash);
            Files.writeString(staged.resolve("configlib-native-manifest.tsv"), header + "\n" + row + "\n",
                StandardCharsets.US_ASCII);
        } finally {
            wire.release();
        }
    }

    private static void digestField(MessageDigest digest, byte[] field) {
        digest.update(ByteBuffer.allocate(4).putInt(field.length).array());
        digest.update(field);
    }
}
