package omni.polymorphdiag;

import java.lang.reflect.Method;
import java.util.HexFormat;
import java.util.TreeSet;
import io.netty.buffer.Unpooled;
import net.minecraft.core.BlockPos;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.ItemStack;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.registries.ForgeRegistries;
import com.illusivesoulworks.polymorph.common.PolymorphForgeNetwork;
import com.illusivesoulworks.polymorph.api.common.base.IRecipePair;
import com.illusivesoulworks.polymorph.common.impl.RecipePair;
import com.illusivesoulworks.polymorph.common.network.client.*;
import com.illusivesoulworks.polymorph.common.network.server.*;

@Mod("omnipolymorphdiag")
public final class PackPolymorphDiag {
    public PackPolymorphDiag() {
        MinecraftForge.EVENT_BUS.addListener(this::audit);
    }

    private static void emit(Object codec, Method build, String label, Object packet) throws Exception {
        var out = new FriendlyByteBuf(Unpooled.buffer());
        try {
            build.invoke(codec, packet, out);
            byte[] bytes = new byte[out.readableBytes()];
            out.readBytes(bytes);
            System.out.println("OMNI_POLYMORPH " + label + " " + HexFormat.of().formatHex(bytes));
        } finally {
            out.release();
        }
    }

    private void audit(ServerStartedEvent event) {
        try {
            var channel = PolymorphForgeNetwork.get();
            var field = channel.getClass().getDeclaredField("indexedCodec");
            field.setAccessible(true);
            var codec = field.get(channel);
            var build = codec.getClass().getMethod("build", Object.class, FriendlyByteBuf.class);
            var a = new ResourceLocation("minecraft", "apple");
            var b = new ResourceLocation("minecraft", "stick");
            var pair = new TreeSet<IRecipePair>();
            pair.add(new RecipePair(a, new ItemStack(ForgeRegistries.ITEMS.getValue(a), 1)));
            pair.add(new RecipePair(b, new ItemStack(ForgeRegistries.ITEMS.getValue(b), 4)));
            emit(codec, build, "list", new SPacketRecipesList(pair, b));
            emit(codec, build, "empty_list", new SPacketRecipesList(null, null));
            emit(codec, build, "highlight", new SPacketHighlightRecipe(b));
            emit(codec, build, "player_sync", new SPacketPlayerRecipeSync(pair, null));
            emit(codec, build, "block_sync", new SPacketBlockEntityRecipeSync(new BlockPos(-20, -53, 38), a));
            emit(codec, build, "player_request", new CPacketPlayerRecipeSelection(a));
            emit(codec, build, "persistent_request", new CPacketPersistentRecipeSelection(a));
            emit(codec, build, "stack_request", new CPacketStackRecipeSelection(a));
            emit(codec, build, "listener_request", new CPacketBlockEntityListener(true));
            System.out.println("OMNI_POLYMORPH_DONE");
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }
}
