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
import java.util.Optional;
import java.util.function.Function;
import net.minecraft.core.registries.Registries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceKey;
import net.minecraft.resources.ResourceLocation;
import net.minecraftforge.network.NetworkInstance;
import net.minecraftforge.network.NetworkRegistry;
import net.minecraftforge.network.ServerStatusPing;
import net.minecraftforge.network.simple.SimpleChannel;

/** A registered stock codec round trip only. No player, packet handler, channel send or login. */
final class Pw2SereneSeasonsProbe {
    private static final String CHANNEL = "sereneseasons:main";
    private static final String MESSAGE = "sereneseasons.network.SyncSeasonCyclePacket";
    private static final String HEADER = "channel\tversion\tid\tregisteredDirection\tfile\tdimension\tticks\tbytes\tsha256";

    private static void check(boolean ok, String what) {
        if (!ok) throw new IllegalStateException("Serene Seasons fixture: " + what);
    }

    private static Object field(Class<?> type, Object receiver, String name) throws Exception {
        Field f = type.getDeclaredField(name);
        if (!f.trySetAccessible()) throw new IllegalAccessException(type.getName() + "." + name);
        return f.get(receiver);
    }

    @SuppressWarnings("unchecked")
    static void capture(Path staged) throws Exception {
        Object wrapper = Class.forName("sereneseasons.init.ModPackets").getField("HANDLER").get(null);
        // The Forge mixin contributes the SimpleChannel field; do not instantiate a substitute.
        SimpleChannel channel = null;
        for (Field f : wrapper.getClass().getDeclaredFields()) {
            if (f.getType() != SimpleChannel.class) continue;
            check(channel == null && f.trySetAccessible(), "ambiguous or inaccessible channel");
            channel = (SimpleChannel) f.get(wrapper);
        }
        check(channel != null, "missing channel");
        var instance = (NetworkInstance) field(SimpleChannel.class, channel, "instance");
        var name = instance.getChannelName();
        check(CHANNEL.equals(name.toString()) && ((Map<?, ?>) field(NetworkRegistry.class, null, "instances")).get(name) == instance,
            "stock channel registration");
        var getStatus = NetworkRegistry.class.getDeclaredMethod("buildChannelVersionsForListPing");
        check(getStatus.trySetAccessible(), "stock status");
        var status = (ServerStatusPing.ChannelData) ((Map<?, ?>) getStatus.invoke(null)).get(name);
        check(status != null && name.equals(status.res()) && "1".equals(status.version()) && !status.required(), "status changes");
        Object codec = field(SimpleChannel.class, channel, "indexedCodec");
        check(field(codec.getClass(), codec, "networkInstance") == instance, "codec binding");
        var indexed = (Map<?, ?>) field(codec.getClass(), codec, "indicies");
        check(indexed.size() == 1, "registration count");
        var entry = indexed.entrySet().iterator().next();
        Object binding = entry.getValue();
        Class<?> b = binding.getClass();
        Class<?> type = Class.forName(MESSAGE);
        check(((Number) entry.getKey()).intValue() == 1 && ((Integer) field(b, binding, "index")) == 1 &&
            field(b, binding, "messageType") == type, "stock index and message class");
        check(((Optional<?>) field(b, binding, "networkDirection")).isEmpty() &&
            ((Optional<?>) field(b, binding, "loginIndexGetter")).isEmpty() &&
            ((Optional<?>) field(b, binding, "loginIndexSetter")).isEmpty() &&
            ((List<?>) field(SimpleChannel.class, channel, "loginPackets")).isEmpty(), "unexpected direction or login path");
        check(((Optional<?>) field(b, binding, "encoder")).isPresent(), "missing registered writer");
        var decoder = (Function<FriendlyByteBuf, ?>) ((Optional<?>) field(b, binding, "decoder")).orElseThrow();
        List<String> rows = new ArrayList<>();
        rows.add(HEADER);
        sample(staged, channel, type, decoder, rows, "serene-overworld-min.bin", "minecraft:overworld", Integer.MIN_VALUE);
        sample(staged, channel, type, decoder, rows, "serene-nether-max.bin", "minecraft:the_nether", Integer.MAX_VALUE);
        sample(staged, channel, type, decoder, rows, "serene-overworld-zero.bin", "minecraft:overworld", 0);
        Files.writeString(staged.resolve("serene-seasons-native-manifest.tsv"), String.join("\n", rows) + "\n",
            StandardCharsets.US_ASCII, StandardOpenOption.CREATE_NEW);
    }

    private static void sample(Path staged, SimpleChannel channel, Class<?> type, Function<FriendlyByteBuf, ?> decoder,
        List<String> rows, String file, String dimension, int ticks) throws Exception {
        var key = ResourceKey.m_135785_(Registries.f_256858_, new ResourceLocation(dimension));
        var original = type.getConstructor(ResourceKey.class, int.class).newInstance(key, ticks);
        var wire = new FriendlyByteBuf(Unpooled.buffer(32, 64));
        var replay = new FriendlyByteBuf(Unpooled.buffer(32, 64));
        try {
            check(channel.encodeMessage(original, wire) == Integer.MIN_VALUE, "original writer returned login index");
            byte[] payload = ByteBufUtil.getBytes(wire);
            check(payload.length == 6 + dimension.length() && wire.readUnsignedByte() == 1, "original discriminator or length");
            Object decoded = decoder.apply(wire);
            check(type.isInstance(decoded) && decoded != original && !wire.isReadable(), "original reader consumption");
            check(key.equals(type.getField("dimension").get(decoded)) && type.getField("seasonCycleTicks").getInt(decoded) == ticks,
                "original decoded fields");
            check(channel.encodeMessage(decoded, replay) == Integer.MIN_VALUE && Arrays.equals(payload, ByteBufUtil.getBytes(replay)),
                "original re-encoding");
            Files.write(staged.resolve(file), payload, StandardOpenOption.CREATE_NEW);
            String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(payload));
            rows.add(String.join("\t", CHANNEL, "1", "1", "unspecified", file, dimension, Integer.toString(ticks),
                Integer.toString(payload.length), hash));
        } finally {
            wire.release();
            replay.release();
        }
    }
}
