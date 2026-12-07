package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.util.Map;
import java.util.function.Consumer;
import net.minecraft.SharedConstants;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import top.theillusivec4.curios.common.network.server.*;
import top.theillusivec4.curios.common.network.server.sync.*;

/** Runs the exact Curios encoders without opening a socket or starting a world. */
final class PackCuriosEncoder {
    private static void emit(int id, Consumer<FriendlyByteBuf> encode) {
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buf.writeByte(id);
            encode.accept(buf);
            System.out.println("CURIOS_CODEC=" + id + " " + ByteBufUtil.hexDump(buf));
        } finally {
            buf.release();
        }
    }

    public static void main(String[] args) {
        SharedConstants.m_142977_();
        Bootstrap.m_135870_();
        var stack = new ItemStack(Items.f_42412_, 3);
        var tag = new CompoundTag();
        tag.m_128405_("Size", 2);
        var list = new ListTag();
        list.add(tag);
        emit(7, b -> SPacketSyncStack.encode(new SPacketSyncStack(19, "ring", 2, stack, SPacketSyncStack.HandlerType.COSMETIC, tag), b));
        emit(8, b -> SPacketScroll.encode(new SPacketScroll(4, 2), b));
        emit(9, b -> SPacketSyncCurios.encode(new SPacketSyncCurios(Map.of("ring", tag), 19), b));
        emit(10, b -> SPacketBreak.encode(new SPacketBreak(19, "ring", 2), b));
        emit(11, b -> SPacketGrabbedItem.encode(new SPacketGrabbedItem(stack), b));
        emit(12, b -> SPacketSetIcons.encode(new SPacketSetIcons(Map.of("ring", new ResourceLocation("curios", "slot/ring"))), b));
        emit(13, b -> SPacketSyncRender.encode(new SPacketSyncRender(19, "ring", 2, true), b));
        emit(14, b -> SPacketSyncModifiers.encode(new SPacketSyncModifiers(Map.of("ring", tag), 19), b));
        emit(15, b -> SPacketSyncData.encode(new SPacketSyncData(list, new ListTag()), b));
        emit(16, b -> SPacketPage.encode(new SPacketPage(4, 2), b));
        emit(17, b -> SPacketQuickMove.encode(new SPacketQuickMove(4, -1), b));
        if (args.length == 1 && args[0].equals("--pw2-edges")) {
            emit(7, b -> SPacketSyncStack.encode(new SPacketSyncStack(19, "ring", 2,
                ItemStack.f_41583_, SPacketSyncStack.HandlerType.EQUIPMENT, null), b));
            emit(9, b -> SPacketSyncCurios.encode(new SPacketSyncCurios(Map.of(), 19), b));
            emit(11, b -> SPacketGrabbedItem.encode(new SPacketGrabbedItem(ItemStack.f_41583_), b));
            emit(13, b -> SPacketSyncRender.encode(new SPacketSyncRender(19, "ring", 2, false), b));
            emit(15, b -> SPacketSyncData.encode(new SPacketSyncData(new ListTag(), list), b));
        }
    }
}
