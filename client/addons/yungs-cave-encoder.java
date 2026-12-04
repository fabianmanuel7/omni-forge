package omniforge.fixture;

import com.yungnickyoung.minecraft.yungscavebiomes.network.IcicleShatterS2CPacket;
import com.yungnickyoung.minecraft.yungscavebiomes.network.SandstormSyncS2CPacket;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.world.phys.Vec3;

/** Exercise the exact release's packet writers without running a client or server. */
final class YungsCaveEncoder {
    public static void main(String[] args) {
        var shatter = new FriendlyByteBuf(Unpooled.buffer());
        var snapshot = new FriendlyByteBuf(Unpooled.buffer());
        var encoded = new FriendlyByteBuf(Unpooled.buffer());
        try {
            // Message discriminators independently verified from NetworkModuleForge registration.
            shatter.writeByte(0);
            new IcicleShatterS2CPacket(new Vec3(-57.25, 14.5, 97.125)).toBytes(shatter);
            System.out.println(ByteBufUtil.hexDump(shatter));

            // Packet's deserializing constructor allows deterministic synthetic state
            // without touching a world. The packet's real Java encoder writes it below.
            snapshot.writeBoolean(true);
            snapshot.writeInt(23);
            snapshot.writeLong(-987654321012345678L);
            snapshot.writeInt(124);
            var packet = new SandstormSyncS2CPacket(snapshot);
            if (snapshot.isReadable() || !packet.isActive() || packet.getCurrSandstormTicks() != 23
                    || packet.getSandstormSeed() != -987654321012345678L
                    || packet.getTotalSandstormDurationTicks() != 124) {
                throw new IllegalStateException("Java reader did not preserve the fixture");
            }
            encoded.writeByte(1);
            packet.toBytes(encoded);
            System.out.println(ByteBufUtil.hexDump(encoded));
        } finally {
            shatter.release();
            snapshot.release();
            encoded.release();
        }
    }
}
