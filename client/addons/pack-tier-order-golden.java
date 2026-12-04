package omniforge.fixture;

import java.util.List;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;

final class PackTierOrder {
    public static void main(String[] args) throws Exception {
        List<ResourceLocation> exactOrder = List.of(
            new ResourceLocation("minecraft", "wood"), new ResourceLocation("minecraft", "gold"),
            new ResourceLocation("minecraft", "stone"), new ResourceLocation("minecraft", "iron"),
            new ResourceLocation("minecraft", "diamond"), new ResourceLocation("minecraft", "netherite"),
            new ResourceLocation("tetra", "maxed_forge_hammer"));
        Class<?> type = Class.forName("net.minecraftforge.common.TierSortingRegistry$SyncPacket");
        var init = type.getDeclaredConstructor(List.class);
        init.setAccessible(true);
        var encode = type.getDeclaredMethod("encode", FriendlyByteBuf.class);
        encode.setAccessible(true);
        var data = new FriendlyByteBuf(Unpooled.buffer());
        try {
            data.writeByte(0); // SimpleChannel discriminator independent of the native writer.
            encode.invoke(init.newInstance(exactOrder), data);
            System.out.println(ByteBufUtil.hexDump(data));
        } finally {
            data.release();
        }
    }
}
