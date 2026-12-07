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
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.NetworkInstance;
import net.minecraftforge.network.NetworkRegistry;
import net.minecraftforge.network.PacketDistributor;
import net.minecraftforge.network.ServerStatusPing;
import net.minecraftforge.network.simple.SimpleChannel;

/** Detached codec verification only. No live client, event, player, or handler. */
final class Pw2SignpostProbe {
    private static final String CHANNEL = "signpost:main";
    private static final String HANDLER = "gollorum.signpost.networking.PacketHandler";
    private static final String MESSAGE = "gollorum.signpost.Signpost$JoinServerEvent$Package";
    private static final int REGISTERED_ID = -50;
    private static final int WIRE_ID = REGISTERED_ID & 255;

    private static void check(boolean ok, String what) {
        if (!ok) throw new IllegalStateException("Signpost fixture: " + what);
    }

    private static Object field(Class<?> owner, Object receiver, String name) throws Exception {
        Field f = owner.getDeclaredField(name);
        if (!f.trySetAccessible()) throw new IllegalAccessException(owner.getName() + "." + name);
        return f.get(receiver);
    }

    static void capture(Path staged) throws Exception {
        var channel = (SimpleChannel) field(Class.forName(HANDLER), null, "channel");
        var instance = (NetworkInstance) field(SimpleChannel.class, channel, "instance");
        var name = instance.getChannelName();
        check(CHANNEL.equals(name.toString()) &&
            ((Map<?, ?>) field(NetworkRegistry.class, null, "instances")).get(name) == instance,
            "stock channel registration");
        var build = NetworkRegistry.class.getDeclaredMethod("buildChannelVersionsForListPing");
        check(build.trySetAccessible(), "stock status");
        var status = (ServerStatusPing.ChannelData) ((Map<?, ?>) build.invoke(null)).get(name);
        check(status != null && name.equals(status.res()) && "1".equals(status.version()) && !status.required(),
            "required stock version");
        Object codec = field(SimpleChannel.class, channel, "indexedCodec");
        Class<?> codecType = codec.getClass();
        check(field(codecType, codec, "networkInstance") == instance, "codec binding");
        var table = (Map<?, ?>) field(codecType, codec, "indicies");
        check(table.size() == 24, "stock registration count");
        var binding = table.entrySet().stream()
            .filter(e -> ((Number) e.getKey()).intValue() == WIRE_ID)
            .findFirst().orElseThrow(() -> new IllegalStateException("Signpost fixture: unsigned 206 binding"));
        Object packet = binding.getValue();
        Class<?> registration = packet.getClass();
        var messageType = Class.forName(MESSAGE);
        check(((Integer) field(registration, packet, "index")) == REGISTERED_ID &&
            field(registration, packet, "messageType") == messageType, "signed registration and stock class");
        check(((Optional<?>) field(registration, packet, "networkDirection")).isEmpty() &&
            ((Optional<?>) field(registration, packet, "loginIndexGetter")).isEmpty() &&
            ((Optional<?>) field(registration, packet, "loginIndexSetter")).isEmpty() &&
            ((List<?>) field(SimpleChannel.class, channel, "loginPackets")).isEmpty(), "unspecified binding and no login path");
        check(field(PacketDistributor.class, PacketDistributor.PLAYER, "direction") == NetworkDirection.PLAY_TO_CLIENT,
            "stock join send path is PLAY to one client");
        check(((Optional<?>) field(registration, packet, "encoder")).isPresent(), "stock writer");
        @SuppressWarnings("unchecked")
        var decoder = (Function<FriendlyByteBuf, ?>) ((Optional<?>) field(registration, packet, "decoder")).orElseThrow();

        var construct = messageType.getDeclaredConstructor();
        check(construct.trySetAccessible(), "stock no-argument message constructor");
        Object original = construct.newInstance();
        var wire = new FriendlyByteBuf(Unpooled.buffer(1, 8));
        var rewrite = new FriendlyByteBuf(Unpooled.buffer(1, 8));
        try {
            check(channel.encodeMessage(original, wire) == Integer.MIN_VALUE &&
                wire.readableBytes() == 1 && wire.getUnsignedByte(wire.readerIndex()) == WIRE_ID,
                "original discriminator and empty body");
            byte[] bytes = ByteBufUtil.getBytes(wire);
            wire.readUnsignedByte(); // Forge's original decoder is registered for the body.
            Object decoded = decoder.apply(wire);
            check(messageType.isInstance(decoded) && decoded != original && !wire.isReadable(),
                "native body reader");
            check(channel.encodeMessage(decoded, rewrite) == Integer.MIN_VALUE &&
                Arrays.equals(bytes, ByteBufUtil.getBytes(rewrite)), "original round trip");
            Files.write(staged.resolve("signpost-play-join-notice.bin"), bytes, StandardOpenOption.CREATE_NEW);
        } finally {
            wire.release();
            rewrite.release();
        }
    }
}
