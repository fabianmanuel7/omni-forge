package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.lang.reflect.Field;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.world.level.saveddata.SavedData;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.NetworkInstance;
import net.minecraftforge.network.NetworkRegistry;
import net.minecraftforge.network.PacketDistributor;
import net.minecraftforge.network.ServerStatusPing;
import net.minecraftforge.network.simple.SimpleChannel;
import net.witherspawnanimation.WitherSpawnAnimationMod;
import net.witherspawnanimation.network.WitherSpawnAnimationModVariables.MapVariables;
import net.witherspawnanimation.network.WitherSpawnAnimationModVariables.SavedDataSyncMessage;
import net.witherspawnanimation.network.WitherSpawnAnimationModVariables.WorldVariables;

/** Stock registration + original writer/reader. No context, send, listener, player or world. */
final class Pw2WitherProbe {
    private static final String CHANNEL = "wither_spawn_animation:wither_spawn_animation";
    private static final String VERSION = "1";
    private static final Class<SavedDataSyncMessage> MESSAGE = SavedDataSyncMessage.class;

    private static void check(boolean condition, String detail) {
        if (condition) return;
        var failure = new IllegalStateException("Wither fixture " + detail);
        var stack = failure.getStackTrace();
        failure.setStackTrace(Arrays.copyOfRange(stack, 1, stack.length));
        throw failure;
    }

    private static Object read(Class<?> owner, Object receiver, String name) throws ReflectiveOperationException {
        Field field = owner.getDeclaredField(name);
        if (!field.trySetAccessible()) throw new IllegalAccessException(owner.getName() + "." + name);
        return field.get(receiver);
    }

    @SuppressWarnings("unchecked")
    static void capture(Path staged) throws Exception {
        SimpleChannel channel = WitherSpawnAnimationMod.PACKET_HANDLER;
        var instance = (NetworkInstance) read(SimpleChannel.class, channel, "instance");
        var name = instance.getChannelName();
        check(CHANNEL.equals(name.toString()), "channel name");
        var instances = (Map<?, ?>) read(NetworkRegistry.class, null, "instances");
        check(instances.get(name) == instance, "channel registered");
        var statusBuild = NetworkRegistry.class.getDeclaredMethod("buildChannelVersionsForListPing");
        if (!statusBuild.trySetAccessible()) throw new IllegalAccessException("Forge status inventory");
        var status = (ServerStatusPing.ChannelData) ((Map<?, ?>) statusBuild.invoke(null)).get(name);
        check(status != null && name.equals(status.res()) && VERSION.equals(status.version()) && !status.required(),
            "stock STATUS rejects absent channel");

        Object codec = read(SimpleChannel.class, channel, "indexedCodec");
        check(read(codec.getClass(), codec, "networkInstance") == instance, "codec is attached to the registered channel");
        var indexed = (Map<?, ?>) read(codec.getClass(), codec, "indicies");
        check(indexed.size() == 1, "one stock message");
        var binding = indexed.entrySet().iterator().next();
        Object handler = binding.getValue();
        Class<?> registration = handler.getClass();
        check(((Number) binding.getKey()).intValue() == 0 && ((Integer) read(registration, handler, "index")) == 0,
            "registered index zero");
        check(read(registration, handler, "messageType") == MESSAGE, "stock message class");
        check(((Optional<?>) read(registration, handler, "networkDirection")).isEmpty() &&
            ((Optional<?>) read(registration, handler, "loginIndexGetter")).isEmpty() &&
            ((Optional<?>) read(registration, handler, "loginIndexSetter")).isEmpty() &&
            ((List<?>) read(SimpleChannel.class, channel, "loginPackets")).isEmpty(), "no explicit registration direction or login path");
        check(((Optional<?>) read(registration, handler, "encoder")).isPresent(), "registered native encoder");
        var decoder = (Function<FriendlyByteBuf, SavedDataSyncMessage>) ((Optional<?>)
            read(registration, handler, "decoder")).orElseThrow();
        for (var distributor : List.of(PacketDistributor.PLAYER, PacketDistributor.ALL, PacketDistributor.DIMENSION)) {
            check(read(PacketDistributor.class, distributor, "direction") == NetworkDirection.PLAY_TO_CLIENT,
                "stock send paths are clientbound PLAY");
        }

        List<String> rows = new ArrayList<>();
        rows.add("channel\tversion\tid\tregisteredDirection\tplayDirection\tfile\tscope\tspawnFix\tbytes\tsha256");
        MapVariables map = new MapVariables();
        check(!map.spawn_fix, "native map default");
        sample(staged, rows, channel, decoder, "wither-map-false.bin", 0, map, false, 22);
        map.spawn_fix = true;
        sample(staged, rows, channel, decoder, "wither-map-true.bin", 0, map, true, 22);
        sample(staged, rows, channel, decoder, "wither-world.bin", 1, new WorldVariables(), false, 9);
        Files.writeString(staged.resolve("wither-native-manifest.tsv"), String.join("\n", rows) + "\n",
            StandardCharsets.US_ASCII);
    }

    private static void sample(Path staged, List<String> rows, SimpleChannel channel,
        Function<FriendlyByteBuf, SavedDataSyncMessage> decoder, String file, int scope,
        SavedData saved, boolean value, int expectedBytes) throws Exception {
        var wire = new FriendlyByteBuf(Unpooled.buffer(24, 32));
        var rewritten = new FriendlyByteBuf(Unpooled.buffer(24, 32));
        try {
            check(channel.encodeMessage(new SavedDataSyncMessage(scope, saved), wire) == Integer.MIN_VALUE &&
                wire.readableBytes() == expectedBytes && wire.getUnsignedByte(wire.readerIndex()) == 0,
                "original encoder framing");
            byte[] payload = ByteBufUtil.getBytes(wire);
            wire.readUnsignedByte(); // Forge removes the discriminator before the registered decoder.
            SavedDataSyncMessage decoded = decoder.apply(wire);
            Object loaded = read(MESSAGE, decoded, "data");
            check(!wire.isReadable() && ((Integer) read(MESSAGE, decoded, "type")) == scope && loaded != saved,
                "original reader consumed message");
            check(scope == 0 ? loaded instanceof MapVariables m && m.spawn_fix == value
                : loaded instanceof WorldVariables, "original SavedData projection");
            check(channel.encodeMessage(decoded, rewritten) == Integer.MIN_VALUE &&
                Arrays.equals(payload, ByteBufUtil.getBytes(rewritten)), "original round trip");
            Files.write(staged.resolve(file), payload);
            String semanticValue = scope == 0 ? Boolean.toString(value) : "-";
            String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(payload));
            rows.add(String.join("\t", CHANNEL, VERSION, "0", "unspecified", "PLAY_TO_CLIENT",
                file, scope == 0 ? "map" : "world", semanticValue, Integer.toString(payload.length), hash));
        } finally {
            wire.release();
            rewritten.release();
        }
    }
}
