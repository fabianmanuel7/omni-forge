package omniforge.fixture;

import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.network.simple.SimpleChannel;

/** Exercises Blueprint's registered serializers only, never the handlers or network. */
final class Pw2BlueprintPlayProbe {
    private static final String NETWORK = "com.teamabnormals.blueprint.common.network.";

    static void capture(Path staged) throws ReflectiveOperationException, java.io.IOException {
        var blueprint = Class.forName("com.teamabnormals.blueprint.core.Blueprint");
        var channel = (SimpleChannel) blueprint.getField("CHANNEL").get(null);
        var endimation = Class.forName(NETWORK + "entity.MessageS2CEndimation")
            .getConstructor(int.class, int.class).newInstance(42, 0);
        var teleport = Class.forName(NETWORK + "entity.MessageS2CTeleportEntity")
            .getConstructor(int.class, double.class, double.class, double.class)
            .newInstance(42, 12.25, 64.5, -7.25);
        var particle = Class.forName(NETWORK + "particle.MessageS2CSpawnParticle")
            .getConstructor(String.class, double.class, double.class, double.class,
                double.class, double.class, double.class)
            .newInstance("minecraft:smoke", 12.25, 64.5, -7.25, 0.125, -0.25, 0.0);
        encode(staged, channel, "blueprint-play-endimation", 0, endimation);
        encode(staged, channel, "blueprint-play-teleport", 1, teleport);
        encode(staged, channel, "blueprint-play-particle", 2, particle);
    }

    private static void encode(Path staged, SimpleChannel channel, String name, int expected, Object message)
        throws java.io.IOException {
        var output = new FriendlyByteBuf(Unpooled.buffer());
        try {
            channel.encodeMessage(message, output);
            int length = output.readableBytes();
            if (length < 1 || length > 256 || output.getUnsignedByte(output.readerIndex()) != expected) {
                throw new IllegalStateException("Unexpected Blueprint encoder frame");
            }
            byte[] bytes = new byte[length];
            output.getBytes(output.readerIndex(), bytes);
            Files.write(staged.resolve(name + ".bin"), bytes, java.nio.file.StandardOpenOption.CREATE_NEW);
        } finally {
            output.release();
        }
    }
}
