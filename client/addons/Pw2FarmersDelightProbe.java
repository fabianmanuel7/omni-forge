package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;

/** Exercise the original packet body writer and reader without starting Forge. */
class Pw2FarmersDelightProbe {
    private static final String PACKET = "vectorwing.farmersdelight.common.network.ModNetworking$FlipSkilletMessage";

    private static void check(boolean condition, String detail) {
        if (!condition) throw new AssertionError(detail);
    }

    public static void main(String[] args) throws Exception {
        // Plain Java cannot initialize Forge's transformed NetworkEvent bus.
        // Test the real body writer/reader separately from the stock census.
        Class<?> packetClass = Class.forName(PACKET);
        var constructor = packetClass.getDeclaredConstructor();
        var decoder = packetClass.getDeclaredConstructor(FriendlyByteBuf.class);
        var encoder = packetClass.getDeclaredMethod("encode", FriendlyByteBuf.class);
        if (!constructor.trySetAccessible() || !decoder.trySetAccessible() || !encoder.trySetAccessible()) {
            throw new IllegalAccessException(packetClass.getName());
        }
        var wire = new FriendlyByteBuf(Unpooled.buffer(1, 1));
        try {
            wire.writeByte(0); // The stock census independently proves ID zero.
            encoder.invoke(constructor.newInstance(), wire);
            check(wire.readableBytes() == 1, "native writer has an empty body");
            byte[] payload = ByteBufUtil.getBytes(wire);
            check(wire.readUnsignedByte() == 0 && decoder.newInstance(wire).getClass() == packetClass &&
                !wire.isReadable(), "native packet constructor consumes no body");
            System.out.println("OMNI_PW2_CODEC " + packetClass.getName() + " " + ByteBufUtil.hexDump(payload));
        } finally {
            wire.release();
        }
    }
}
