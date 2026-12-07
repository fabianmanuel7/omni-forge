package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.lang.reflect.Field;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.NetworkInstance;
import net.minecraftforge.network.NetworkRegistry;
import net.minecraftforge.network.ServerStatusPing;
import net.minecraftforge.network.simple.SimpleChannel;

/** Only detached synthetic globe values; no SavedData lookup or world seed read. */
final class Pw2SuppDataProbe {
    private static final String OWN = "net.mehvahdjukaar.supplementaries.common.";
    private static final String WRAPPER = "net.mehvahdjukaar.moonlight.api.platform.network.forge.ChannelHandlerImpl";
    private static final int ID = 1;
    private static final int BYTES = 1034;

    private static void check(boolean ok, String detail) {
        if (!ok) throw new IllegalStateException("Supplementaries globe fixture: " + detail);
    }

    private static Object field(Class<?> type, Object target, String name) throws Exception {
        Field f = type.getDeclaredField(name);
        if (!f.trySetAccessible()) throw new IllegalAccessException(type.getName() + "." + name);
        return f.get(target);
    }

    static void capture(Path staged) throws Exception {
        Object wrapper = Class.forName(OWN + "network.ModNetwork").getField("CHANNEL").get(null);
        Class<?> wrapperType = Class.forName(WRAPPER);
        check(wrapper.getClass() == wrapperType, "stock Moonlight wrapper");
        var channel = (SimpleChannel) wrapperType.getField("channel").get(wrapper);
        var instance = (NetworkInstance) field(SimpleChannel.class, channel, "instance");
        var name = instance.getChannelName();
        check("supplementaries:channel".equals(name.toString()) &&
            ((Map<?, ?>) field(NetworkRegistry.class, null, "instances")).get(name) == instance,
            "stock channel registration");
        var getStatus = NetworkRegistry.class.getDeclaredMethod("buildChannelVersionsForListPing");
        check(getStatus.trySetAccessible(), "stock STATUS lookup");
        var status = (ServerStatusPing.ChannelData) ((Map<?, ?>) getStatus.invoke(null)).get(name);
        check(status != null && name.equals(status.res()) && "0".equals(status.version()) && !status.required(),
            "required stock version");

        Object codec = field(SimpleChannel.class, channel, "indexedCodec");
        Class<?> codecType = codec.getClass();
        check(field(codecType, codec, "networkInstance") == instance, "registered codec instance");
        var registrations = (Map<?, ?>) field(codecType, codec, "indicies");
        check(registrations.size() == 34, "original channel registration count");
        Object binding = registrations.entrySet().stream().filter(e -> ((Number) e.getKey()).intValue() == ID)
            .findFirst().orElseThrow().getValue();
        Class<?> b = binding.getClass();
        Class<?> type = Class.forName(OWN + "network.ClientBoundSyncGlobeDataPacket");
        check(((Number) field(b, binding, "index")).intValue() == ID && field(b, binding, "messageType") == type &&
            Optional.of(NetworkDirection.PLAY_TO_CLIENT).equals(field(b, binding, "networkDirection")) &&
            ((Optional<?>) field(b, binding, "loginIndexGetter")).isEmpty() &&
            ((Optional<?>) field(b, binding, "loginIndexSetter")).isEmpty() &&
            ((List<?>) field(SimpleChannel.class, channel, "loginPackets")).isEmpty() &&
            ((Optional<?>) field(b, binding, "encoder")).isPresent(), "stock PLAY codec binding");
        @SuppressWarnings("unchecked")
        var decoder = (Function<FriendlyByteBuf, ?>) ((Optional<?>) field(b, binding, "decoder")).orElseThrow();

        Class<?> globeType = Class.forName(OWN + "misc.globe.GlobeData");
        sample(staged, "supplementaries-globe-first.bin", channel, type, globeType, decoder, 17L, 5);
        sample(staged, "supplementaries-globe-second.bin", channel, type, globeType, decoder, -29L, 211);
    }

    private static void sample(Path out, String file, SimpleChannel channel, Class<?> type, Class<?> dataType,
        Function<FriendlyByteBuf, ?> decoder, long syntheticSeed, int offset) throws Exception {
        var fake = new CompoundTag();
        fake.m_128356_("seed", syntheticSeed);
        byte[][] pixels = new byte[32][16];
        for (int y = 0; y < 32; y++) {
            for (int x = 0; x < 16; x++) pixels[y][x] = (byte) (offset + 7 * y + x);
            fake.m_128382_("colors_" + y, pixels[y]);
        }
        Object originalData = dataType.getConstructor(CompoundTag.class).newInstance(fake);
        Object original = type.getConstructor(dataType).newInstance(originalData);
        var wire = new FriendlyByteBuf(Unpooled.buffer(BYTES, BYTES));
        var rewrite = new FriendlyByteBuf(Unpooled.buffer(BYTES, BYTES));
        try {
            check(channel.encodeMessage(original, wire) == Integer.MIN_VALUE && wire.readableBytes() == BYTES,
                "stock frame size " + file);
            byte[] payload = ByteBufUtil.getBytes(wire);
            check(wire.readUnsignedByte() == ID, "original discriminator");
            Object decoded = decoder.apply(wire);
            check(type.isInstance(decoded) && decoded != original && !wire.isReadable(), "original reader consumes frame");
            Object decodedData = type.getMethod("data").invoke(decoded);
            check(dataType.isInstance(decodedData) &&
                ((Long) dataType.getField("seed").get(decodedData)) == syntheticSeed &&
                Arrays.deepEquals(pixels, (byte[][]) dataType.getField("globePixels").get(decodedData)),
                "original reader synthetic data");
            check(channel.encodeMessage(decoded, rewrite) == Integer.MIN_VALUE &&
                Arrays.equals(payload, ByteBufUtil.getBytes(rewrite)), "original round-trip bytes");
            Files.write(out.resolve(file), payload, StandardOpenOption.CREATE_NEW);
        } finally {
            wire.release();
            rewrite.release();
        }
    }
}
