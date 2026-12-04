package omniforge.fixture;

import com.github.alexthe666.alexsmobs.message.*;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.util.function.Consumer;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;

/** Uses the exact Java S2C writers with local fixture values. No networking. */
final class PackAlexsMobsEncoder {
    static void emit(int discriminator, Consumer<FriendlyByteBuf> writer) {
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buf.writeByte(discriminator);
            writer.accept(buf);
            System.out.println("ALEXS_CODEC=" + discriminator + " " + ByteBufUtil.hexDump(buf));
        } finally {
            buf.release();
        }
    }
    public static void main(String[] args) {
        SharedConstants.m_142977_();
        Bootstrap.m_135870_();
        var apple = new ItemStack(Items.f_42412_, 3);
        var empty = ItemStack.f_41583_;

        emit(0, b -> MessageMosquitoMountPlayer.write(new MessageMosquitoMountPlayer(4, 19), b));
        emit(1, b -> MessageMosquitoDismount.write(new MessageMosquitoDismount(4, 19), b));
        emit(2, b -> MessageHurtMultipart.write(new MessageHurtMultipart(7, 12, 2.25F, "minecraft:generic"), b));
        emit(3, b -> MessageCrowMountPlayer.write(new MessageCrowMountPlayer(8, 19), b));
        emit(4, b -> MessageCrowDismount.write(new MessageCrowDismount(8, 19), b));
        emit(5, b -> MessageMungusBiomeChange.write(new MessageMungusBiomeChange(2, -17, 83, "minecraft:forest"), b));
        emit(6, b -> MessageKangarooInventorySync.write(new MessageKangarooInventorySync(52, 8, apple), b));
        emit(7, b -> MessageKangarooEat.write(new MessageKangarooEat(52, apple), b));
        emit(8, b -> MessageUpdateCapsid.write(new MessageUpdateCapsid(new BlockPos(-17, -61, 9).m_121878_(), apple), b));
        emit(11, b -> MessageSyncEntityPos.write(new MessageSyncEntityPos(10, 5.25D, -24.5D, 88.75D), b));
        emit(12, b -> MessageTarantulaHawkSting.write(new MessageTarantulaHawkSting(11, 37), b));
        emit(15, b -> MessageSendVisualFlagFromServer.write(new MessageSendVisualFlagFromServer(21, 2), b));
        emit(16, b -> MessageSetPupfishChunkOnClient.write(new MessageSetPupfishChunkOnClient(-12, 31), b));
        emit(17, b -> MessageUpdateTransmutablesToDisplay.write(new MessageUpdateTransmutablesToDisplay(19, apple, empty, apple), b));
    }
}
