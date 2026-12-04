import java.util.HexFormat;
import corgitaco.corgilib.entity.IsInsideStructureTracker.IsInside;
import net.minecraftforge.network.simple.IndexedMessageCodec;
import java.util.Optional;
import java.util.function.BiConsumer;
import java.util.function.Function;
import corgitaco.corgilib.network.EntityIsInsideStructureTrackerUpdatePacket;
import corgitaco.corgilib.network.Packet;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;

/** Original Java codec, run without starting a server or connecting a player. */
final class PackCorgilibProbe {
    private static final IndexedMessageCodec CODEC = new IndexedMessageCodec();

    public static void main(String[] args) throws Exception {
        System.out.println(Packet.PACKETS.keySet());
        // Same ordered registration loop as ForgeNetworkHandler.init(), but
        // isolated from Forge's event bus and real packet handlers.
        var add = IndexedMessageCodec.class.getDeclaredMethod("addCodecIndex", int.class, Class.class,
            BiConsumer.class, Function.class, BiConsumer.class, Optional.class);
        add.setAccessible(true);
        int index = 0;
        for (var handler : Packet.PACKETS.values()) {
            add.invoke(CODEC, index++, handler.clazz(), handler.write(), handler.read(), null, Optional.empty());
        }
        verify(321, true, false);
        verify(17, false, true);
        verify(0, false, false);
    }

    private static void verify(int id, boolean inside, boolean piece) {
        var wire = new FriendlyByteBuf(Unpooled.buffer());
        var second = new FriendlyByteBuf(Unpooled.buffer());
        try {
            var original = new EntityIsInsideStructureTrackerUpdatePacket(id, new IsInside(inside, piece));
            CODEC.build(original, wire);
            if (wire.readUnsignedByte() != 1) throw new IllegalStateException("Wrong encoded discriminator");
            var decoded = EntityIsInsideStructureTrackerUpdatePacket.readFromPacket(wire);
            if (wire.isReadable()) throw new IllegalStateException("Unexpected trailing Java payload");
            CODEC.build(decoded, second);
            byte[] result = new byte[wire.writerIndex()];
            byte[] reencoded = new byte[second.writerIndex()];
            wire.getBytes(0, result);
            second.getBytes(0, reencoded);
            if (!java.util.Arrays.equals(result, reencoded)) throw new IllegalStateException("Unstable Java packet roundtrip");
            System.out.println(id + "\t" + inside + "\t" + piece + "\t" + HexFormat.of().formatHex(result));
        } finally {
            wire.release();
            second.release();
        }
    }
}
