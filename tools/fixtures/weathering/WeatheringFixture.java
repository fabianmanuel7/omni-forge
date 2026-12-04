package omniforge.fixture;
import com.ordana.immersive_weathering.network.SendCustomParticlesPacket;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import net.minecraft.core.BlockPos;
import net.minecraft.network.FriendlyByteBuf;
/** Invoke the actual Weathering 2.0.5 writer offline; no server or credentials. */
public final class WeatheringFixture {
    public static void main(String[] args) {
        var buffer = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buffer.writeByte(0); // This message is registered first in the exact SimpleChannel.
            new SendCustomParticlesPacket(SendCustomParticlesPacket.EventType.DECAY_LEAVES,
                new BlockPos(-12345, -60, -123456), 123456).writeToBuffer(buffer);
            System.out.println(ByteBufUtil.hexDump(buffer));
        } finally {
            buffer.release();
        }
    }
}
