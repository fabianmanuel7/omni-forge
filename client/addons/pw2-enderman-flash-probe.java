import com.teamresourceful.resourcefullib.common.networking.base.PacketHandler;
import io.netty.buffer.Unpooled;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.Optional;
import java.util.function.BiConsumer;
import java.util.function.Function;
import java.util.function.Supplier;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.network.NetworkEvent;
import net.minecraftforge.network.simple.IndexedMessageCodec;
import tech.alexnijjar.endermanoverhaul.client.gui.FlashOverlay;
import tech.alexnijjar.endermanoverhaul.networking.messages.ClientboundFlashScreenPacket;

// Standalone detached exact-library control; it does not create a game or socket.
class Pw2EndermanFlashProbe {
    public static void main(String[] args) throws Exception {
        var msg = new ClientboundFlashScreenPacket();
        if (!"endermanoverhaul:flash_screen".equals(msg.getID().toString())) throw new AssertionError("identity");
        PacketHandler<ClientboundFlashScreenPacket> original = msg.getHandler();
        var codec = new IndexedMessageCodec();
        // The independently captured runtime table supplies 1. Resourceful Lib
        // registers these same original encode/decode methods. No live channel.
        var register = IndexedMessageCodec.class.getDeclaredMethod("addCodecIndex", int.class,
            Class.class, BiConsumer.class, Function.class, BiConsumer.class, Optional.class);
        if (!register.trySetAccessible()) throw new AssertionError("registration inaccessible");
        BiConsumer<ClientboundFlashScreenPacket, FriendlyByteBuf> writer = original::encode;
        Function<FriendlyByteBuf, ClientboundFlashScreenPacket> reader = original::decode;
        BiConsumer<ClientboundFlashScreenPacket, Supplier<NetworkEvent.Context>> unused =
            (m, ctx) -> { throw new AssertionError("no dispatch from detached encoder"); };
        register.invoke(codec, 1, ClientboundFlashScreenPacket.class, writer, reader, unused, Optional.empty());
        var b = new FriendlyByteBuf(Unpooled.buffer());
        try {
            codec.build(msg, b);
            byte[] first = new byte[b.readableBytes()]; b.getBytes(b.readerIndex(), first);
            if (b.readUnsignedByte() != 1) throw new AssertionError("index");
            var read = original.decode(b);
            if (b.isReadable() || !msg.equals(read)) throw new AssertionError("original reader cursor");
            b.clear(); codec.build(read, b);
            byte[] again = new byte[b.readableBytes()]; b.readBytes(again);
            if (!Arrays.equals(first, again)) throw new AssertionError("roundtrip");
            // The isolated mod callback does not read its parameters. Demonstrate
            // its latch effect, not a Forge client/player or Resourceful Lib dispatch.
            FlashOverlay.shouldFlash = false;
            original.handle(read).apply(null, null);
            if (!FlashOverlay.shouldFlash) throw new AssertionError("latch");
            original.handle(read).apply(null, null);
            if (!FlashOverlay.shouldFlash) throw new AssertionError("duplicate");
            System.out.println("OMNI_PW2_ENDERMAN_FLASH " + HexFormat.of().formatHex(first) + " true");
        } finally { b.release(); }
    }
}
