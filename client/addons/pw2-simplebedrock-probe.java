import com.github.mcmodderanchor.simplebedrockmodel.v1.network.message.ServerMessageSwapItem;
import io.netty.buffer.Unpooled;
import java.util.HexFormat;
import java.util.Optional;
import java.util.function.*;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.network.*;
import net.minecraftforge.network.simple.IndexedMessageCodec;

// Exact original record, actual Forge discriminator writer, original encoder
// and decoder. No game, Forge handshake, network, client event bus or renderer.
class Pw2SimpleBedrockProbe {
    public static void main(String[] args) throws Exception {
        var cls = Class.forName("com.github.mcmodderanchor.simplebedrockmodel.v1.network.NetworkHandler$PacketId");
        var constant = cls.getField("S_SLICED_PACKET").get(null);
        var value = cls.getDeclaredMethod("value");
        if (!value.trySetAccessible()) throw new AssertionError("id inaccessible");
        int id = (int)value.invoke(constant);
        if (id != 100 || ServerMessageSwapItem.class.getRecordComponents().length != 0)
            throw new AssertionError("native ID or record shape");
        var codec = new IndexedMessageCodec();
        var register = IndexedMessageCodec.class.getDeclaredMethod("addCodecIndex", int.class,
            Class.class, BiConsumer.class, Function.class, BiConsumer.class, Optional.class);
        if (!register.trySetAccessible()) throw new AssertionError("registration inaccessible");
        BiConsumer<ServerMessageSwapItem, FriendlyByteBuf> writer = ServerMessageSwapItem::encode;
        Function<FriendlyByteBuf, ServerMessageSwapItem> reader = ServerMessageSwapItem::decode;
        BiConsumer<ServerMessageSwapItem, Supplier<NetworkEvent.Context>> unused =
            (msg, ctx) -> { throw new AssertionError("detached, no dispatch"); };
        // NetworkHandler.init registers this exact encoder/decoder and direction.
        // Full stock registries (pw2-native-packets-2.tsv) independently record it.
        register.invoke(codec, id, ServerMessageSwapItem.class, writer, reader, unused,
            Optional.of(NetworkDirection.PLAY_TO_CLIENT));
        var buf = new FriendlyByteBuf(Unpooled.buffer(1, 1));
        try {
            var msg = new ServerMessageSwapItem();
            codec.build(msg, buf);
            if (buf.readableBytes() != 1 || buf.readUnsignedByte() != id) throw new AssertionError("frame");
            var read = reader.apply(buf);
            if (read == null || !msg.equals(read) || buf.isReadable()) throw new AssertionError("original read");
            buf.clear(); codec.build(read, buf);
            byte[] bytes = new byte[buf.readableBytes()];
            buf.readBytes(bytes);
            String hex = HexFormat.of().formatHex(bytes);
            if (!hex.equals("64")) throw new AssertionError("rewrite");
            System.out.println("OMNI_PW2_SIMPLEBEDROCK " + id + " PLAY_TO_CLIENT " + hex);
        } finally { buf.release(); }
    }
}
