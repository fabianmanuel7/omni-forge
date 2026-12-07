package omniforge.fixture;

import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.Set;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.network.simple.SimpleChannel;

/** Called only by the guarded stock-pack probe; serializes synthetic values offline. */
final class Pw2BackpackedPlayEncoder {
    private static final String MESSAGES = "com.mrcrayfish.backpacked.network.message.";

    private Pw2BackpackedPlayEncoder() {}

    static void capture(Path staged) throws Exception {
        var networkClass = Class.forName("com.mrcrayfish.backpacked.network.Network");
        Object network = networkClass.getMethod("getPlay").invoke(null);
        var field = network.getClass().getDeclaredField("channel");
        if (!field.trySetAccessible()) throw new IllegalAccessException("Unavailable original Backpacked channel");
        var channel = (SimpleChannel) field.get(network);
        forEachSample((name, message) -> {
            var buffer = new FriendlyByteBuf(Unpooled.buffer());
            try {
                channel.encodeMessage(message, buffer);
                Files.write(staged.resolve(name + ".bin"), read(buffer, 2), StandardOpenOption.CREATE_NEW);
            } finally {
                buffer.release();
            }
        });
    }

    // Faster independent body check with the two original mod JARs, the
    // Forge libraries and the SRG server JAR on the classpath. This does
    // not construct a SimpleChannel, so it omits the Forge discriminators.
    public static void main(String[] args) throws Exception {
        if (args.length != 0) throw new IllegalArgumentException("No arguments expected");
        forEachSample((name, message) -> {
            var buffer = new FriendlyByteBuf(Unpooled.buffer());
            try {
                message.getClass().getMethod("encode", message.getClass(), FriendlyByteBuf.class)
                    .invoke(message, message, buffer);
                System.out.println(name + " " + HexFormat.of().formatHex(read(buffer, 1)));
            } finally {
                buffer.release();
            }
        });
    }

    @FunctionalInterface
    private interface Sample {
        void accept(String name, Object message) throws Exception;
    }

    private static void forEachSample(Sample sample) throws Exception {
        var resourceClass = Class.forName("net.minecraft.resources.ResourceLocation");
        var resource = resourceClass.getConstructor(String.class);
        var tracker = Class.forName(MESSAGES + "MessageSyncUnlockTracker").getConstructor(Set.class);
        var unlock = Class.forName(MESSAGES + "MessageUnlockBackpack").getConstructor(resourceClass);
        var trader = Class.forName(MESSAGES + "MessageSyncVillagerBackpack").getConstructor(int.class);

        var selected = new LinkedHashSet<Object>();
        selected.add(resource.newInstance("backpacked:wandering_bag"));
        selected.add(resource.newInstance("backpacked:bamboo_basket"));
        sample.accept("backpacked-play-empty", tracker.newInstance(Set.of()));
        sample.accept("backpacked-play-unlocks", tracker.newInstance(selected));
        sample.accept("backpacked-play-unlock", unlock.newInstance(resource.newInstance("backpacked:cardboard_box")));
        sample.accept("backpacked-play-trader", trader.newInstance(300));
    }

    private static byte[] read(FriendlyByteBuf buffer, int minimum) {
        int length = buffer.readableBytes();
        if (length < minimum || length > 512) throw new IllegalStateException("Unexpected Backpacked PLAY fixture length");
        byte[] bytes = new byte[length];
        buffer.getBytes(buffer.readerIndex(), bytes);
        return bytes;
    }
}
