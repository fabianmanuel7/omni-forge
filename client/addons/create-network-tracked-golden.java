import com.simibubi.create.content.contraptions.ContraptionDisassemblyPacket;
import com.simibubi.create.content.contraptions.ContraptionStallPacket;
import com.simibubi.create.content.contraptions.StructureTransform;
import com.simibubi.create.content.contraptions.gantry.GantryContraptionUpdatePacket;
import com.simibubi.create.content.contraptions.glue.GlueEffectPacket;
import com.simibubi.create.content.contraptions.sync.ContraptionSeatMappingPacket;
import com.simibubi.create.content.contraptions.sync.LimbSwingUpdatePacket;
import com.simibubi.create.content.equipment.zapper.ZapperBeamPacket;
import com.simibubi.create.foundation.networking.SimplePacketBase;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.UUID;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.level.block.Mirror;
import net.minecraft.world.level.block.Rotation;
import net.minecraft.world.phys.Vec3;

class CreateNetworkTrackedGolden {
    public static void main(String[] args) throws Exception {
        var out = Files.createDirectories(Path.of(args[0]));
        var pos = new BlockPos(-9, 64, 31);
        var location = new Vec3(1.5, -2.25, 3.125);
        write(out, 68, new ZapperBeamPacket(location, new Vec3(4.0, 5.0, 6.0), InteractionHand.OFF_HAND, false));
        write(out, 69, new ContraptionStallPacket(23, 1.5, -2.25, 3.125, 45));
        write(out, 70, new ContraptionDisassemblyPacket(23,
            new StructureTransform(pos, Direction.Axis.Y, Rotation.CLOCKWISE_90, Mirror.FRONT_BACK)));
        write(out, 72, new GlueEffectPacket(pos, Direction.EAST, true));
        write(out, 73, new ContraptionSeatMappingPacket(23, Map.of(UUID.fromString("00112233-4455-6677-8899-aabbccddeeff"), 4), -1));
        write(out, 74, new LimbSwingUpdatePacket(23, location, 0.25f));
        write(out, 78, new GantryContraptionUpdatePacket(23, 1.5, -2.25, 3.125));
    }

    private static void write(Path out, int id, SimplePacketBase packet) throws Exception {
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buf.writeByte(id);
            packet.write(buf);
            var data = new byte[buf.readableBytes()];
            buf.readBytes(data);
            Files.write(out.resolve(id + ".bin"), data);
        } finally { buf.release(); }
    }
}
