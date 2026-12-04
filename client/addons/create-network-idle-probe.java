import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import com.simibubi.create.content.trains.graph.TrackGraphRollCallPacket;
import com.simibubi.create.content.trains.signal.EdgeGroupColor;
import com.simibubi.create.content.trains.signal.SignalEdgeGroupPacket;
import com.simibubi.create.foundation.networking.ISyncPersistentData.PersistentDataPacket;
import com.simibubi.create.foundation.networking.SimplePacketBase;
import com.simibubi.create.foundation.utility.ServerSpeedProvider;
import io.netty.buffer.Unpooled;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.FriendlyByteBuf;

/** Original packet codecs, offline; no server, logins, events or replies. */
final class CreateNetworkIdleProbe {
    public static void main(String[] args) throws Exception {
        var id = UUID.fromString("00112233-4455-6677-8899-aabbccddeeff");
        emit(67, new ServerSpeedProvider.Packet());
        emit(86, new SignalEdgeGroupPacket(List.of(id), List.of(EdgeGroupColor.CYAN), true));
        emit(86, new SignalEdgeGroupPacket(List.of(id), List.of(), false));
        emit(86, new SignalEdgeGroupPacket(List.of(), List.of(), true));

        try (var bodies = new Buffers()) {
            var in = bodies.buffer;
            // Seed the original roll-call reader without starting the global
            // railway manager. The original packet writer emits the golden.
            in.m_130130_(4);
            in.writeInt(17);
            in.writeInt(-2);
            in.writeInt(21);
            in.writeInt(Integer.MIN_VALUE);
            var rollCall = new TrackGraphRollCallPacket(in);
            if (in.isReadable()) throw new AssertionError("Roll-call reader left bytes");
            emit(95, rollCall);
        }

        try (var bodies = new Buffers()) {
            var in = bodies.buffer;
            // A live Entity is needed by PersistentDataPacket.write. Emit the
            // same two primitives via original FriendlyByteBuf and validate
            // with the original packet reader, with no world or player.
            var root = new CompoundTag();
            var inner = new CompoundTag();
            inner.m_128405_("anchor", -17);
            inner.m_128359_("ownerName", "A\u0000\uD83D\uDE83");
            root.m_128365_("CreateToolboxData", inner);
            in.writeByte(84);
            in.writeInt(321);
            in.m_130079_(root);
            var hex = hex(in);
            if (in.readUnsignedByte() != 84) throw new AssertionError();
            var decoded = new PersistentDataPacket(in);
            var data = PersistentDataPacket.class.getDeclaredField("readData");
            data.setAccessible(true);
            if (in.isReadable() || !root.equals(data.get(decoded))) throw new AssertionError("Persistent NBT changed");
            System.out.println(84 + "\t" + hex);
        }
    }

    private static void emit(int id, SimplePacketBase packet) {
        try (var bodies = new Buffers()) {
            bodies.buffer.writeByte(id);
            packet.write(bodies.buffer);
            System.out.println(id + "\t" + hex(bodies.buffer));
        }
    }

    private static String hex(FriendlyByteBuf buf) {
        byte[] bytes = new byte[buf.readableBytes()];
        buf.getBytes(buf.readerIndex(), bytes);
        return HexFormat.of().formatHex(bytes);
    }

    private static final class Buffers implements AutoCloseable {
        final FriendlyByteBuf buffer = new FriendlyByteBuf(Unpooled.buffer());
        public void close() { buffer.release(); }
    }
}
