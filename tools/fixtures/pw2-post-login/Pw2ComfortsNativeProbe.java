package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.lang.reflect.Field;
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
import java.util.Objects;
import java.util.Optional;
import java.util.function.Function;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.phys.Vec3;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.NetworkInstance;
import net.minecraftforge.network.NetworkRegistry;
import net.minecraftforge.network.PacketDistributor;
import net.minecraftforge.network.ServerStatusPing;
import net.minecraftforge.network.simple.SimpleChannel;

/** Exact registered stock writer/reader round trips. No player, handler, world or send. */
final class Pw2ComfortsNativeProbe {
    private static final String PACKAGE = "com.illusivesoulworks.comforts.common.network.";
    private static final String CHANNEL = "comforts:main";
    private static final String VERSION = "1";

    private record Binding(Class<?> type, Function<FriendlyByteBuf, ?> decoder) {}

    private static void check(boolean condition, String detail) {
        if (condition) return;
        var error = new IllegalStateException("Comforts fixture: " + detail);
        var trace = error.getStackTrace();
        error.setStackTrace(Arrays.copyOfRange(trace, 1, trace.length));
        throw error;
    }

    private static Object read(Class<?> owner, Object receiver, String field) throws ReflectiveOperationException {
        Field f = owner.getDeclaredField(field);
        if (!f.trySetAccessible()) throw new IllegalAccessException(owner.getName() + "." + field);
        return f.get(receiver);
    }

    @SuppressWarnings("unchecked")
    private static Binding binding(Map<?, ?> registrations, int id, String kind) throws Exception {
        var indexed = registrations.entrySet().stream()
            .filter(entry -> ((Number) entry.getKey()).intValue() == id)
            .findFirst().orElseThrow();
        Object entry = indexed.getValue();
        Class<?> type = Class.forName(PACKAGE + kind);
        Class<?> registration = entry.getClass();
        check(((Number) read(registration, entry, "index")).intValue() == id &&
            read(registration, entry, "messageType") == type, "original registered message " + id);
        check(((Optional<?>) read(registration, entry, "networkDirection")).isEmpty() &&
            ((Optional<?>) read(registration, entry, "loginIndexGetter")).isEmpty() &&
            ((Optional<?>) read(registration, entry, "loginIndexSetter")).isEmpty(), "no direction or login index " + id);
        check(((Optional<?>) read(registration, entry, "encoder")).isPresent(), "registered writer " + id);
        return new Binding(type, (Function<FriendlyByteBuf, ?>)
            ((Optional<?>) read(registration, entry, "decoder")).orElseThrow());
    }

    static void capture(Path staged) throws Exception {
        var owner = Class.forName(PACKAGE + "ComfortsForgeNetwork");
        var channel = (SimpleChannel) owner.getField("INSTANCE").get(null);
        var instance = (NetworkInstance) read(SimpleChannel.class, channel, "instance");
        var name = instance.getChannelName();
        check(CHANNEL.equals(name.toString()) &&
            ((Map<?, ?>) read(NetworkRegistry.class, null, "instances")).get(name) == instance,
            "registered stock instance");
        var statusMethod = NetworkRegistry.class.getDeclaredMethod("buildChannelVersionsForListPing");
        check(statusMethod.trySetAccessible(), "status inventory");
        var status = (ServerStatusPing.ChannelData) ((Map<?, ?>) statusMethod.invoke(null)).get(name);
        check(status != null && name.equals(status.res()) && VERSION.equals(status.version()) && !status.required(),
            "required stock version");
        var codec = read(SimpleChannel.class, channel, "indexedCodec");
        check(read(codec.getClass(), codec, "networkInstance") == instance &&
            ((List<?>) read(SimpleChannel.class, channel, "loginPackets")).isEmpty(), "codec binding and no login path");
        check(read(PacketDistributor.class, PacketDistributor.PLAYER, "direction") == NetworkDirection.PLAY_TO_CLIENT,
            "the stock player distributor sends clientbound PLAY");

        var registrations = (Map<?, ?>) read(codec.getClass(), codec, "indicies");
        check(registrations.size() == 2, "exact registration count");
        var sleep = binding(registrations, 0, "SPacketAutoSleep");
        var bag = binding(registrations, 1, "SPacketPlaceBag");
        var sleepCtor = sleep.type().getConstructor(int.class, BlockPos.class);
        var bagCtor = bag.type().getConstructor(int.class, InteractionHand.class, Vec3.class,
            Direction.class, BlockPos.class, boolean.class);
        var baseline = new BlockPos(-77, -20, 849);
        String[] sleepFields = {"entityId", "pos"};
        String[] bagFields = {"entityId", "hand", "location", "direction", "blockPos", "inside"};

        List<String> rows = new ArrayList<>();
        rows.add("channel\tversion\tid\tregisteredDirection\tplayDirection\tfile\tbytes\tsha256");
        sample(staged, rows, channel, sleep, "comforts-auto-sleep.bin", 0, 13,
            sleepCtor.newInstance(1337, baseline), sleepFields);
        sample(staged, rows, channel, sleep, "comforts-auto-sleep-extremes.bin", 0, 13,
            sleepCtor.newInstance(Integer.MAX_VALUE, new BlockPos(-33554432, -2048, 33554431)), sleepFields);
        sample(staged, rows, channel, bag, "comforts-place-bag.bin", 1, 28,
            bagCtor.newInstance(1337, InteractionHand.values()[1], new Vec3(-76.75, -19.5, 849.125),
                Direction.values()[5], baseline, true), bagFields);
        sample(staged, rows, channel, bag, "comforts-place-bag-origin.bin", 1, 28,
            bagCtor.newInstance(0, InteractionHand.values()[0], new Vec3(0.25, -0.5, 0.75),
                Direction.values()[2], new BlockPos(0, -1, 0), false), bagFields);
        Files.writeString(staged.resolve("comforts-native-manifest.tsv"), String.join("\n", rows) + "\n",
            StandardCharsets.US_ASCII, StandardOpenOption.CREATE_NEW);
    }

    private static void sample(Path staged, List<String> rows, SimpleChannel channel, Binding binding,
        String file, int id, int size, Object original, String[] fields) throws Exception {
        var wire = new FriendlyByteBuf(Unpooled.buffer(32, 32));
        var rewrite = new FriendlyByteBuf(Unpooled.buffer(32, 32));
        try {
            check(channel.encodeMessage(original, wire) == Integer.MIN_VALUE && wire.readableBytes() == size &&
                wire.getUnsignedByte(wire.readerIndex()) == id, "native writer framing " + file);
            byte[] payload = ByteBufUtil.getBytes(wire);
            wire.readUnsignedByte(); // Forge's registered decoder takes only the message body.
            Object decoded = binding.decoder().apply(wire);
            check(binding.type().isInstance(decoded) && decoded != original && !wire.isReadable(),
                "native reader framing " + file);
            for (String field : fields) {
                check(Objects.equals(read(binding.type(), original, field), read(binding.type(), decoded, field)),
                    "native reader field " + field);
            }
            check(channel.encodeMessage(decoded, rewrite) == Integer.MIN_VALUE &&
                Arrays.equals(payload, ByteBufUtil.getBytes(rewrite)), "native rewrite " + file);
            Files.write(staged.resolve(file), payload, StandardOpenOption.CREATE_NEW);
            String sha = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(payload));
            rows.add(String.join("\t", CHANNEL, VERSION, Integer.toString(id), "unspecified", "PLAY_TO_CLIENT", file,
                Integer.toString(size), sha));
        } finally {
            wire.release();
            rewrite.release();
        }
    }
}
