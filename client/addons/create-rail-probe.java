import java.util.Arrays;
import java.util.HexFormat;
import java.util.UUID;
import com.simibubi.create.content.trains.entity.TrainPacket;
import com.simibubi.create.content.trains.graph.TrackGraphSyncPacket;
import com.simibubi.create.foundation.networking.SimplePacketBase;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.SharedConstants;
import net.minecraft.server.Bootstrap;
import net.minecraft.resources.ResourceLocation;

/** Exact original codecs, no game server or client connection. */
final class CreateRailProbe {
    private static final UUID GRAPH = UUID.fromString("00112233-4455-6677-8899-aabbccddeeff");
    private static final UUID TRAIN = UUID.fromString("10213243-5465-7687-98a9-bacbdcedfe0f");

    public static void main(String[] args) throws Exception {
        SharedConstants.m_142977_();
        Bootstrap.m_135870_();
        try (var buffer = new Buffer()) {
            var in = buffer.value;
            baseGraph(in, true, false);
            roundTrip(85, in, new TrackGraphSyncPacket(in));
        }
        try (var buffer = new Buffer()) {
            var in = buffer.value;
            baseGraph(in, false, true);
            in.writeInt(1);
            in.m_130085_(new ResourceLocation("minecraft", "overworld"));
            in.m_130130_(0); // removed nodes
            in.m_130130_(1); // added nodes
            node(in, 7, -17, 64, 24, -1);
            in.writeDouble(0);
            in.writeDouble(1);
            in.writeDouble(0);
            for (int i = 0; i < 5; i++) in.m_130130_(0);
            roundTrip(85, in, new TrackGraphSyncPacket(in));
        }
        try (var buffer = new Buffer()) {
            var in = buffer.value;
            in.writeBoolean(false);
            in.m_130077_(TRAIN);
            var removal = new TrainPacket(in);
            var idField = TrainPacket.class.getDeclaredField("trainId");
            idField.setAccessible(true);
            if (in.isReadable() || !TRAIN.equals(idField.get(removal))) throw new IllegalStateException("Wrong removed train");
            // A decoded removal has no Train instance; only the real
            // decoding acceptance is claimed for this primitive fixture.
            System.out.println(87 + "\t57" + HexFormat.of().formatHex(bytes(in)));
        }
    }

    private static void baseGraph(FriendlyByteBuf b, boolean deleted, boolean wipe) {
        b.m_130077_(GRAPH);
        b.writeInt(17);
        b.writeBoolean(deleted);
        b.writeBoolean(wipe);
    }

    private static void node(FriendlyByteBuf b, int id, int x, int y, int z, int offset) {
        b.m_130130_(id);
        b.m_130130_(x); b.writeShort(y); b.m_130130_(z);
        b.m_130130_(offset); b.m_130130_(0);
    }

    private static void roundTrip(int discriminator, FriendlyByteBuf input, SimplePacketBase decoded) {
        if (input.isReadable()) throw new IllegalStateException("Original Java reader left bytes");
        try (var output = new Buffer()) {
            decoded.write(output.value);
            if (!Arrays.equals(bytes(input), bytes(output.value))) throw new IllegalStateException("Java output changed");
            System.out.println(discriminator + "\t" + String.format("%02x", discriminator) +
                HexFormat.of().formatHex(bytes(output.value)));
        }
    }

    private static byte[] bytes(FriendlyByteBuf buff) {
        var bytes = new byte[buff.writerIndex()];
        buff.getBytes(0, bytes);
        return bytes;
    }
    private static final class Buffer implements AutoCloseable {
        final FriendlyByteBuf value = new FriendlyByteBuf(Unpooled.buffer());
        public void close() { value.release(); }
    }
}
