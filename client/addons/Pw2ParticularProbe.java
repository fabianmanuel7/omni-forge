import com.leclowndu93150.particular.network.NetworkHandler.DummyPacket;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;

/** Exercise the original mod's two codec methods without a world or socket. */
class Pw2ParticularProbe {
    public static void main(String[] args) {
        var b = new FriendlyByteBuf(Unpooled.buffer(1, 1));
        try {
            b.writeByte(0); // Verified independently in the stock registration catalog.
            DummyPacket.encode(new DummyPacket(), b);
            if (b.readableBytes() != 1 || b.readUnsignedByte() != 0) throw new AssertionError("original writer");
            DummyPacket p = DummyPacket.decode(b);
            if (p == null || p.getClass() != DummyPacket.class || b.isReadable()) throw new AssertionError("original decoder");
            b.clear().writeByte(0);
            DummyPacket.encode(p, b);
            if (b.readableBytes() != 1 || b.readUnsignedByte() != 0) throw new AssertionError("original round trip");
            System.out.println("OMNI_PW2_CODEC " + DummyPacket.class.getName() + " 00");
        } finally {
            b.release();
        }
    }
}
