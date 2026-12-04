import com.simibubi.create.content.contraptions.ContraptionRelocationPacket;
import com.simibubi.create.content.contraptions.actors.trainControls.ControlsStopControllingPacket;
import com.simibubi.create.content.contraptions.elevator.ElevatorFloorListPacket;
import com.simibubi.create.content.kinetics.mechanicalArm.ArmPlacementPacket;
import com.simibubi.create.content.logistics.depot.EjectorPlacementPacket;
import com.simibubi.create.content.logistics.packagePort.PackagePortPlacementPacket;
import com.simibubi.create.content.trains.HonkPacket;
import com.simibubi.create.content.trains.TrainHUDUpdatePacket;
import com.simibubi.create.content.trains.entity.TrainPromptPacket;
import com.simibubi.create.content.trains.station.TrainEditPacket;
import com.simibubi.create.foundation.blockEntity.RemoveBlockEntityPacket;
import com.simibubi.create.foundation.networking.SimplePacketBase;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Function;
import net.minecraft.core.BlockPos;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.ResourceLocation;

final class CreateNetworkWorldEncoder {
    private static void emit(int id, SimplePacketBase packet) {
        var out = new FriendlyByteBuf(Unpooled.buffer());
        try {
            out.writeByte(id);
            packet.write(out);
            System.out.println(ByteBufUtil.hexDump(out));
        } finally {
            out.release();
        }
    }

    // Private world/train-backed packet fields can be populated without a
    // level via their own public wire reader, then emitted by their writer.
    private static void reencode(int id, Function<FriendlyByteBuf, SimplePacketBase> read, Consumer<FriendlyByteBuf> seed) {
        var in = new FriendlyByteBuf(Unpooled.buffer());
        try {
            seed.accept(in);
            var packet = read.apply(in);
            if (in.isReadable()) throw new IllegalStateException("Reader did not consume fixture " + id);
            emit(id, packet);
        } finally {
            in.release();
        }
    }

    public static void main(String[] args) {
        var train = UUID.fromString("00112233-4455-6677-8899-aabbccddeeff");
        var pos = new BlockPos(-122, -53, 617);
        emit(88, new RemoveBlockEntityPacket(pos));
        emit(89, new TrainEditPacket.TrainEditReturnPacket(train, "Azul 🚂", new ResourceLocation("create:test_icon"), -1));
        emit(90, new ControlsStopControllingPacket());
        for (boolean hasThrottle : new boolean[]{false, true}) {
            reencode(91, TrainHUDUpdatePacket::new, out -> {
                out.m_130077_(train);
                out.writeBoolean(hasThrottle);
                if (hasThrottle) out.writeDouble(0.625);
                out.writeDouble(-0.875);
                out.writeInt(120);
            });
        }
        for (boolean honk : new boolean[]{true, false}) {
            reencode(92, HonkPacket::new, out -> {
                out.m_130077_(train);
                out.writeBoolean(honk);
            });
        }
        emit(93, new TrainPromptPacket(Component.m_237113_("Espera"), true));
        emit(94, new ContraptionRelocationPacket(-813));
        emit(96, new ArmPlacementPacket.ClientBoundRequest(pos));
        emit(97, new EjectorPlacementPacket.ClientBoundRequest(pos));
        emit(98, new PackagePortPlacementPacket.ClientBoundRequest(pos));
        reencode(99, ElevatorFloorListPacket::new, out -> {
            out.writeInt(687);
            out.writeInt(2);
            out.writeInt(-18);
            out.m_130070_("S1");
            out.m_130070_("Sótano");
            out.writeInt(123);
            out.m_130070_("5");
            out.m_130070_("Mirador");
        });
        reencode(99, ElevatorFloorListPacket::new, out -> {
            out.writeInt(687);
            out.writeInt(0);
        });
    }
}
