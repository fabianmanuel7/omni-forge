import java.nio.ByteBuffer;
import java.util.Arrays;
import java.util.Optional;
import java.util.HexFormat;
import java.util.function.BiConsumer;
import java.util.function.Function;
import java.util.function.Supplier;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.network.NetworkEvent;
import net.minecraftforge.network.simple.IndexedMessageCodec;
import com.obscuria.aquamirae.network.ScrollMessage;

// No server, player, GUI, audio, packet dispatch or world effect. Use the
// original indexed encoder and the exact three callbacks bound by ScrollMessage.
class Pw2AquamiraeScrollProbe {
    public static void main(String[] args) throws Exception {
        var codec = new IndexedMessageCodec();
        var register = IndexedMessageCodec.class.getDeclaredMethod("addCodecIndex", int.class,
            Class.class, BiConsumer.class, Function.class, BiConsumer.class, Optional.class);
        if (!register.trySetAccessible()) throw new AssertionError("registration inaccessible");
        BiConsumer<ScrollMessage,FriendlyByteBuf> writer = ScrollMessage::buffer;
        Function<FriendlyByteBuf,ScrollMessage> reader = ScrollMessage::new;
        BiConsumer<ScrollMessage,Supplier<NetworkEvent.Context>> handler = ScrollMessage::handler;
        register.invoke(codec, 0, ScrollMessage.class, writer, reader, handler, Optional.empty());
        for (int value : new int[] {0,1,2,3,4,5,6,7,-1,8,Integer.MIN_VALUE,Integer.MAX_VALUE}) {
            var b = new FriendlyByteBuf(Unpooled.buffer());
            try {
                codec.build(new ScrollMessage(value), b);
                byte[] expected = ByteBuffer.allocate(5).put((byte) 0).putInt(value).array();
                byte[] original = new byte[b.readableBytes()]; b.getBytes(b.readerIndex(), original);
                if (!Arrays.equals(expected, original) || b.readUnsignedByte() != 0) throw new AssertionError("original writer");
                var decoded = reader.apply(b);
                if (b.isReadable()) throw new AssertionError("original reader cursor");
                b.clear(); codec.build(decoded, b);
                byte[] replay = new byte[b.readableBytes()]; b.readBytes(replay);
                if (!Arrays.equals(original, replay)) throw new AssertionError("roundtrip");
                System.out.println("OMNI_PW2_AQUAMIRAE " + value + " " + HexFormat.of().formatHex(original));
            } finally { b.release(); }
        }
    }
}
