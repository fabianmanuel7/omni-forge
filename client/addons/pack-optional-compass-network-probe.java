import java.util.Arrays;
import java.util.HexFormat;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;
import net.acetheeldritchking.art_of_forging.networking.packet.LifeStealParticlesS2CPacket;
import net.acetheeldritchking.art_of_forging.networking.packet.SoulChargedParticlesS2CPacket;

/** Exact binary packet classes, used offline with no gameplay or rendering. */
final class PackOptionalCompassNetworkProbe {
    public static void main(String[] args) {
        var life = new LifeStealParticlesS2CPacket(-12.25, 64.5, 1.25);
        var soul = new SoulChargedParticlesS2CPacket(17.5, -2.25, 37.75);
        proof(0, life::toBytes, in -> new LifeStealParticlesS2CPacket(in)::toBytes);
        proof(1, soul::toBytes, in -> new SoulChargedParticlesS2CPacket(in)::toBytes);
    }

    private static void proof(int id, java.util.function.Consumer<FriendlyByteBuf> encode,
            java.util.function.Function<FriendlyByteBuf, java.util.function.Consumer<FriendlyByteBuf>> decode) {
        var a = new FriendlyByteBuf(Unpooled.buffer()); var b = new FriendlyByteBuf(Unpooled.buffer());
        try {
            // Discriminator is from the pinned mod registration order.
            a.writeByte(id); encode.accept(a);
            byte[] bytes = new byte[a.readableBytes()];
            a.getBytes(0, bytes);
            if (a.readUnsignedByte() != id) throw new AssertionError();
            b.writeByte(id); decode.apply(a).accept(b);
            byte[] bytes2 = new byte[b.readableBytes()];
            b.getBytes(0, bytes2);
            if (a.isReadable() || !Arrays.equals(bytes, bytes2)) throw new IllegalStateException("Packet did not roundtrip");
            System.out.println(HexFormat.of().formatHex(bytes));
        } finally { b.release(); a.release(); }
    }
}
