package omniforge.fixture;

import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.network.simple.SimpleChannel;

/** Original SimpleChannel encoders for narrow PLAY vectors. No connections or handler calls. */
final class Pw2ExposureTwilightPlayProbe {
    static void capture(Path staged) throws Exception {
        var exposure = channel("io.github.mortuusars.exposure.network.forge.PacketsImpl");
        String ep = "io.github.mortuusars.exposure.network.packet.clientbound.";
        write(exposure, instantiate(ep + "ActiveCameraRemoveS2CP", new Class<?>[]{int.class}, 66051),
            staged, "exposure-play-camera-remove.bin", 12);
        write(exposure, instantiate(ep + "CameraStandSetRotationsS2CP", new Class<?>[]{int.class, float.class, float.class}, 42, -12.5F, 30.25F),
            staged, "exposure-play-stand-rotations.bin", 15);
        write(exposure, instantiate(ep + "CameraStandStopControllingS2CP", new Class<?>[]{int.class}, 42),
            staged, "exposure-play-stand-stop.bin", 16);

        var twilight = channel("twilightforest.network.TFPacketHandler");
        String tp = "twilightforest.network.";
        write(twilight, instantiate(tp + "EnforceProgressionStatusPacket", new Class<?>[]{boolean.class}, true),
            staged, "twilight-play-progression-on.bin", 2);
        write(twilight, instantiate(tp + "EnforceProgressionStatusPacket", new Class<?>[]{boolean.class}, false),
            staged, "twilight-play-progression-off.bin", 2);
        write(twilight, instantiate(tp + "StructureProtectionClearPacket", new Class<?>[0]),
            staged, "twilight-play-structure-clear.bin", 8);
    }

    private static SimpleChannel channel(String provider) throws Exception {
        var field = Class.forName(provider).getDeclaredField("CHANNEL");
        if (!field.trySetAccessible()) throw new IllegalAccessException("Cannot read fixture channel");
        return (SimpleChannel) field.get(null);
    }

    private static Object instantiate(String type, Class<?>[] args, Object... values) throws Exception {
        return Class.forName(type).getConstructor(args).newInstance(values);
    }

    private static void write(SimpleChannel channel, Object sample, Path staged, String file, int id) throws Exception {
        var buf = new FriendlyByteBuf(Unpooled.buffer(16, 64));
        try {
            channel.encodeMessage(sample, buf);
            int size = buf.readableBytes(), start = buf.readerIndex();
            if (size == 0 || size > 64 || buf.getUnsignedByte(start) != id) {
                throw new IllegalStateException("Unexpected PLAY message shape");
            }
            byte[] data = new byte[size];
            buf.getBytes(start, data);
            Files.write(staged.resolve(file), data);
        } finally { buf.release(); }
    }
}
