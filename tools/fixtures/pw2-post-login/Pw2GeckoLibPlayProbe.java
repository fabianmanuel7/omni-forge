package omniforge.fixture;

import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Locale;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.network.simple.SimpleChannel;

/** Synthetic animatable IDs through the original registered writer, no handlers or client. */
final class Pw2GeckoLibPlayProbe {
    private static final String PACKETS = "software.bernie.geckolib.network.packet.";
    private Pw2GeckoLibPlayProbe() {}

    static void capture(Path directory) throws Exception {
        var channelField = Class.forName("software.bernie.geckolib.network.GeckoLibNetwork").getDeclaredField("PACKET_CHANNEL");
        if (!channelField.trySetAccessible()) throw new IllegalAccessException("Original GeckoLib channel unavailable");
        var channel = (SimpleChannel) channelField.get(null);
        var blockPos = Class.forName("net.minecraft.core.BlockPos");
        Object position = blockPos.getConstructor(int.class, int.class, int.class).newInstance(-12, 64, 345);
        var raw = Class.forName("software.bernie.geckolib.core.animation.RawAnimation");
        Object sequence = raw.getMethod("begin").invoke(null);
        raw.getMethod("thenPlay", String.class).invoke(sequence, "fixture.start");
        raw.getMethod("thenWait", int.class).invoke(sequence, 4);
        raw.getMethod("thenLoop", String.class).invoke(sequence, "fixture.loop");
        raw.getMethod("thenPlayAndHold", String.class).invoke(sequence, "fixture.hold");
        Class<?>[] singleton = {String.class, long.class, String.class, String.class};
        Class<?>[] entity = {int.class, boolean.class, String.class, String.class};
        Class<?>[] block = {blockPos, String.class, String.class};
        String key = "fixture.Singleton";
        long instance = 9007199254740993L;

        write(directory, channel, 1, "AnimTriggerPacket", singleton, key, instance, "main", "fixture.start");
        write(directory, channel, 2, "StopTriggeredSingletonAnimPacket", singleton, key, -42L, null, null);
        write(directory, channel, 4, "EntityAnimTriggerPacket", entity, 300, true, "body", "fixture.start");
        write(directory, channel, 5, "StopTriggeredEntityAnimPacket", entity, 300, false, null, null);
        write(directory, channel, 7, "BlockEntityAnimTriggerPacket", block, position, "block", "fixture.start");
        write(directory, channel, 8, "StopTriggeredBlockEntityAnimPacket", block, position, null, null);
        write(directory, channel, 9, "StatelessSingletonPlayAnimPacket", new Class<?>[]{String.class, long.class, raw}, key, instance, sequence);
        write(directory, channel, 10, "StatelessSingletonStopAnimPacket", new Class<?>[]{String.class, long.class, String.class}, key, 5L, "fixture.loop");
        write(directory, channel, 11, "StatelessEntityPlayAnimPacket", new Class<?>[]{int.class, boolean.class, raw}, 300, false, sequence);
        write(directory, channel, 12, "StatelessEntityStopAnimPacket", new Class<?>[]{int.class, boolean.class, String.class}, 300, true, "fixture.loop");
        write(directory, channel, 13, "StatelessBlockEntityPlayAnimPacket", new Class<?>[]{blockPos, raw}, position, sequence);
        write(directory, channel, 14, "StatelessBlockEntityStopAnimPacket", new Class<?>[]{blockPos, String.class}, position, "fixture.loop");
    }

    private static void write(Path directory, SimpleChannel channel, int id, String type, Class<?>[] signature, Object... args) throws Exception {
        Object packet = Class.forName(PACKETS + type).getConstructor(signature).newInstance(args);
        FriendlyByteBuf buffer = new FriendlyByteBuf(Unpooled.buffer(128, 8192));
        try {
            channel.encodeMessage(packet, buffer);
            int length = buffer.readableBytes();
            if (length < 2 || length > 4096 || buffer.getUnsignedByte(buffer.readerIndex()) != id)
                throw new IllegalStateException("Unexpected GeckoLib registered frame");
            byte[] bytes = new byte[length];
            buffer.getBytes(buffer.readerIndex(), bytes);
            String filename = String.format(Locale.ROOT, "geckolib-play-%02d.bin", id);
            Files.write(directory.resolve(filename), bytes, StandardOpenOption.CREATE_NEW);
        } finally {
            buffer.release();
        }
    }
}
