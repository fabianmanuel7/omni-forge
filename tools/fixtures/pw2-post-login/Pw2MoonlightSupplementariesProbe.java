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
import java.util.UUID;
import java.util.function.Function;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.NetworkInstance;
import net.minecraftforge.network.NetworkRegistry;
import net.minecraftforge.network.ServerStatusPing;
import net.minecraftforge.network.simple.SimpleChannel;

/** Detached synthetic packet data. Never reads usernames from a world or invokes gameplay handlers. */
final class Pw2MoonlightSupplementariesProbe {
    private static final String WRAPPER =
        "net.mehvahdjukaar.moonlight.api.platform.network.forge.ChannelHandlerImpl";

    private record Registered(SimpleChannel channel, Class<?> type, int id, Function<FriendlyByteBuf, ?> decoder) {}

    private static void check(boolean ok, String reason) {
        if (!ok) throw new IllegalStateException("Moonlight/Supplementaries fixture: " + reason);
    }

    private static Object field(Class<?> clazz, Object receiver, String name) throws Exception {
        Field f = clazz.getDeclaredField(name);
        if (!f.trySetAccessible()) throw new IllegalAccessException(clazz.getName() + "." + name);
        return f.get(receiver);
    }

    private static Registered binding(String namespace, String container, String className, int count, int id) throws Exception {
        Object wrapper = Class.forName(container).getField("CHANNEL").get(null);
        Class<?> wrapType = Class.forName(WRAPPER);
        check(wrapper.getClass() == wrapType, "stock wrapper " + namespace);
        var channel = (SimpleChannel) wrapType.getField("channel").get(wrapper);
        var instance = (NetworkInstance) field(SimpleChannel.class, channel, "instance");
        var name = instance.getChannelName();
        check((namespace + ":channel").equals(name.toString()) &&
            ((Map<?, ?>) field(NetworkRegistry.class, null, "instances")).get(name) == instance,
            "stock channel " + namespace);
        var getStatus = NetworkRegistry.class.getDeclaredMethod("buildChannelVersionsForListPing");
        check(getStatus.trySetAccessible(), "stock STATUS");
        var status = (ServerStatusPing.ChannelData) ((Map<?, ?>) getStatus.invoke(null)).get(name);
        check(status != null && name.equals(status.res()) && "0".equals(status.version()) && !status.required(),
            "required stock version " + namespace);

        Object codec = field(SimpleChannel.class, channel, "indexedCodec");
        Class<?> codecClass = codec.getClass();
        check(field(codecClass, codec, "networkInstance") == instance, "codec binding " + namespace);
        var messages = (Map<?, ?>) field(codecClass, codec, "indicies");
        check(messages.size() == count, "registration count " + namespace);
        // Look up the registered unsigned wire ID without relying on the boxed map key type.
        Object packet = messages.entrySet().stream()
            .filter(entry -> ((Number) entry.getKey()).intValue() == id)
            .findFirst().orElseThrow().getValue();
        check(packet != null, "stock discriminator " + namespace);
        Class<?> registration = packet.getClass();
        Class<?> messageType = Class.forName(className);
        check(((Integer) field(registration, packet, "index")) == id &&
            field(registration, packet, "messageType") == messageType, "stock message class " + namespace);
        check(((Optional<?>) field(registration, packet, "networkDirection")).orElse(null) ==
            NetworkDirection.PLAY_TO_CLIENT &&
            ((Optional<?>) field(registration, packet, "loginIndexGetter")).isEmpty() &&
            ((Optional<?>) field(registration, packet, "loginIndexSetter")).isEmpty() &&
            ((List<?>) field(SimpleChannel.class, channel, "loginPackets")).isEmpty(), "stock PLAY direction " + namespace);
        check(((Optional<?>) field(registration, packet, "encoder")).isPresent(), "stock writer " + namespace);
        @SuppressWarnings("unchecked")
        var decoder = (Function<FriendlyByteBuf, ?>) ((Optional<?>) field(registration, packet, "decoder")).orElseThrow();
        return new Registered(channel, messageType, id, decoder);
    }

    static void capture(Path staged) throws Exception {
        var moon = binding("moonlight", "net.mehvahdjukaar.moonlight.core.network.ModMessages",
            "net.mehvahdjukaar.moonlight.core.network.ClientBoundSendLoginPacket", 7, 4);
        var supp = binding("supplementaries", "net.mehvahdjukaar.supplementaries.common.network.ModNetwork",
            "net.mehvahdjukaar.supplementaries.common.network.ClientBoundSendLoginPacket", 34, 2);
        sample(staged, "moonlight-login-notice.bin", moon, moon.type().getConstructor().newInstance(), null, 1);
        var repeatedOne = new UUID(0x0101010101010101L, 0x0101010101010101L);
        var repeatedTwo = new UUID(0x0202020202020202L, 0x0202020202020202L);
        supplementariesSample(staged, "supplementaries-login-empty.bin", supp, Map.of(), 2);
        supplementariesSample(staged, "supplementaries-login-ascii.bin", supp, Map.of(repeatedOne, "probe_1"), 26);
        supplementariesSample(staged, "supplementaries-login-utf8.bin", supp, Map.of(repeatedTwo, "Prueba_\u00f1\ud83e\udd95"), 32);
    }

    private static void supplementariesSample(Path out, String file, Registered reg, Map<UUID, String> cache, int size)
        throws Exception {
        sample(out, file, reg, reg.type().getConstructor(Map.class).newInstance(cache), cache, size);
    }

    private static void sample(Path out, String file, Registered reg, Object original, Map<?, ?> cache, int size)
        throws Exception {
        var wire = new FriendlyByteBuf(Unpooled.buffer(64, 128));
        var replay = new FriendlyByteBuf(Unpooled.buffer(64, 128));
        try {
            check(reg.channel().encodeMessage(original, wire) == Integer.MIN_VALUE && wire.readableBytes() == size,
                "stock frame size " + file);
            byte[] payload = ByteBufUtil.getBytes(wire);
            check(wire.readUnsignedByte() == reg.id(), "stock byte discriminator " + file);
            Object decoded = reg.decoder().apply(wire);
            check(reg.type().isInstance(decoded) && decoded != original && !wire.isReadable(),
                "stock reader consumption " + file);
            if (cache != null) {
                check(cache.equals(reg.type().getField("usernameCache").get(decoded)), "stock reader fields " + file);
            }
            check(reg.channel().encodeMessage(decoded, replay) == Integer.MIN_VALUE &&
                Arrays.equals(payload, ByteBufUtil.getBytes(replay)), "stock round trip " + file);
            Files.write(out.resolve(file), payload, StandardOpenOption.CREATE_NEW);
        } finally {
            wire.release();
            replay.release();
        }
    }
}
