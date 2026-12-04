package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import it.unimi.dsi.fastutil.objects.Object2IntLinkedOpenHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.fabricmc.fabric.impl.registry.sync.packet.DirectRegistryPacketHandler;

final class PackFabricNetworkingProbe {
    private static void emit(String label, Consumer<FriendlyByteBuf> write) {
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            write.accept(buf);
            System.out.println("OMNI_FABRIC " + label + " " + ByteBufUtil.hexDump(buf));
        } finally {
            buf.release();
        }
    }

    private static void loginInventory(FriendlyByteBuf buf, List<ResourceLocation> channels) {
        // Minecraft primitives in the exact order used by NetworkingImpl
        // and ClientNetworkingImpl.
        buf.m_130130_(channels.size());
        for (var channel : channels) buf.m_130085_(channel);
    }

    public static void main(String[] args) throws Exception {
        emit("query", buf -> loginInventory(buf, List.of(new ResourceLocation("example:receive"), new ResourceLocation("example:menu"))));
        emit("empty", buf -> loginInventory(buf, List.of()));
        emit("reply", buf -> loginInventory(buf, List.of(new ResourceLocation("fixture:only_local"))));
        var writer = DirectRegistryPacketHandler.class.getDeclaredMethod("lambda$sendPacket$1", FriendlyByteBuf.class, Map.class, String.class, List.class);
        writer.setAccessible(true);
        var entries = new Object2IntLinkedOpenHashMap<ResourceLocation>();
        entries.put(new ResourceLocation("fixture:high"), 20);
        entries.put(new ResourceLocation("fixture:higher"), 21);
        entries.put(new ResourceLocation("fixture:gap"), 29);
        entries.put(new ResourceLocation("minecraft:small"), 1);
        entries.put(new ResourceLocation("minecraft:second"), 2);
        var registry = new ResourceLocation("minecraft:item");
        emit("registry", buf -> {
            buf.m_130130_(1);
            try {
                writer.invoke(null, buf, Map.of(registry, entries), "minecraft", List.of(registry));
            } catch (ReflectiveOperationException e) {
                throw new RuntimeException(e);
            }
        });
    }
}
