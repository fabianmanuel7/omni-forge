package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.util.function.Consumer;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.network.FriendlyByteBuf;
import software.bernie.geckolib.constant.DataTickets;
import software.bernie.geckolib.core.animation.Animation.LoopType;
import software.bernie.geckolib.core.animation.RawAnimation;
import software.bernie.geckolib.network.packet.*;

final class PackGeckoLibEncoder {
    private static void emit(int id, Consumer<FriendlyByteBuf> writer) {
        var buffer = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buffer.writeByte(id);
            writer.accept(buffer);
            System.out.println(ByteBufUtil.hexDump(buffer));
        } finally {
            buffer.release();
        }
    }

    public static void main(String[] args) {
        var className = "omni.fixture.Shelf";
        long instance = -9_007_199_254_740_993L;
        var pos = new BlockPos(-18, -53, 71);
        var one = RawAnimation.begin().thenLoop("book.spin");
        var many = RawAnimation.begin().then("book.open", LoopType.PLAY_ONCE).thenWait(17).thenPlayAndHold("book.rest");

        emit(0, new AnimDataSyncPacket<>(className, instance, DataTickets.ANIM_STATE, -36)::encode);
        emit(1, new AnimTriggerPacket<>(className, instance, "shelf", "open")::encode);
        emit(2, new StopTriggeredSingletonAnimPacket(className, instance, "shelf", "open")::encode);
        emit(3, new EntityAnimDataSyncPacket<>(720, DataTickets.ACTIVE, true)::encode);
        emit(4, new EntityAnimTriggerPacket<>(720, false, "wings", "fly")::encode);
        emit(5, new StopTriggeredEntityAnimPacket(720, true, null, null)::encode);
        emit(6, new BlockEntityAnimDataSyncPacket<>(pos, DataTickets.DIRECTION, Direction.NORTH)::encode);
        emit(7, new BlockEntityAnimTriggerPacket<>(pos, "door", "swing")::encode);
        emit(8, new StopTriggeredBlockEntityAnimPacket<>(pos, null, null)::encode);
        emit(9, new StatelessSingletonPlayAnimPacket(className, instance, many)::encode);
        emit(10, new StatelessSingletonStopAnimPacket(className, instance, "book.open")::encode);
        emit(11, new StatelessEntityPlayAnimPacket(720, true, one)::encode);
        emit(12, new StatelessEntityStopAnimPacket(720, true, "book.spin")::encode);
        emit(13, new StatelessBlockEntityPlayAnimPacket(pos, many)::encode);
        emit(14, new StatelessBlockEntityStopAnimPacket(pos, "book.open")::encode);
        emit(0, new AnimDataSyncPacket<>(className, instance, DataTickets.ANIM, "idle")::encode);
        emit(3, new EntityAnimDataSyncPacket<>(720, DataTickets.USE_TICKS, 127)::encode);
        emit(6, new BlockEntityAnimDataSyncPacket<>(pos, DataTickets.OPEN, true)::encode);
        emit(6, new BlockEntityAnimDataSyncPacket<>(pos, DataTickets.CLOSED, false)::encode);
        var direction = new FriendlyByteBuf(Unpooled.buffer());
        try {
            DataTickets.DIRECTION.encode(Direction.NORTH, direction);
            try {
                DataTickets.DIRECTION.decode(direction);
                throw new IllegalStateException("Expected the exact mod's lowercase Direction read mismatch");
            } catch (IllegalArgumentException expected) {
                if (!expected.getMessage().contains("north")) throw expected;
            }
        } finally {
            direction.release();
        }
    }
}
