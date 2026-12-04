package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.phys.Vec3;
import se.mickelus.tetracelium.compat.twilightforest.effects.SapParticlePacket;

/** Real pinned Tetracelium writer using local values, with no sockets/world. */
final class PackTetraceliumEncoder {
    private static void emit(InteractionHand hand, Vec3 target) {
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buf.writeByte(1);
            new SapParticlePacket(hand, target).toBytes(buf);
            System.out.println("TETRACELIUM_CODEC=" + ByteBufUtil.hexDump(buf));
        } finally {
            buf.release();
        }
    }

    public static void main(String[] args) {
        emit(InteractionHand.MAIN_HAND, new Vec3(9.125D, -25.5D, 42.75D));
        emit(InteractionHand.OFF_HAND, new Vec3(0.5D, 301.25D, -99.75D));
        emit(null, new Vec3(1.25D, 0.0D, 12.125D));
    }
}
