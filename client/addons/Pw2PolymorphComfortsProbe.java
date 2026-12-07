import com.illusivesoulworks.comforts.common.network.SPacketAutoSleep;
import com.illusivesoulworks.comforts.common.network.SPacketPlaceBag;
import com.illusivesoulworks.polymorph.common.network.client.CPacketBlockEntityListener;
import com.illusivesoulworks.polymorph.common.network.client.CPacketPersistentRecipeSelection;
import com.illusivesoulworks.polymorph.common.network.client.CPacketPlayerRecipeSelection;
import com.illusivesoulworks.polymorph.common.network.client.CPacketStackRecipeSelection;
import com.illusivesoulworks.polymorph.common.network.server.SPacketBlockEntityRecipeSync;
import com.illusivesoulworks.polymorph.common.network.server.SPacketHighlightRecipe;
import com.illusivesoulworks.polymorph.common.network.server.SPacketPlayerRecipeSync;
import com.illusivesoulworks.polymorph.common.network.server.SPacketRecipesList;
import io.netty.buffer.Unpooled;
import java.util.HexFormat;
import java.util.function.Consumer;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.phys.Vec3;

@SuppressWarnings("removal")
public final class Pw2PolymorphComfortsProbe {
    // Invoke packet bodies directly. The discriminator is independently audited
    // from the mod registration order and Forge IndexedMessageCodec.
    static void emit(String label, int discriminator, Consumer<FriendlyByteBuf> encode) {
        var b = new FriendlyByteBuf(Unpooled.buffer());
        try {
            b.writeByte(discriminator);
            encode.accept(b);
            byte[] bytes = new byte[b.readableBytes()];
            b.readBytes(bytes);
            System.out.println("OMNI_PW2_CODEC " + label + " " + HexFormat.of().formatHex(bytes));
        } finally {
            b.release();
        }
    }

    public static void main(String[] args) {
        var p = new BlockPos(-77, -20, 849);
        emit("comforts-auto-sleep", 0, b -> SPacketAutoSleep.encode(new SPacketAutoSleep(1337, p), b));
        emit("comforts-place-bag", 1, b -> SPacketPlaceBag.encode(new SPacketPlaceBag(1337,
                InteractionHand.OFF_HAND, new Vec3(-76.75, -19.5, 849.125), Direction.EAST, p, true), b));

        var a = new ResourceLocation("minecraft:apple");
        var s = new ResourceLocation("minecraft:stick");
        emit("polymorph-empty-list", 0, b -> SPacketRecipesList.encode(new SPacketRecipesList(null, null), b));
        emit("polymorph-highlight", 1, b -> SPacketHighlightRecipe.encode(new SPacketHighlightRecipe(s), b));
        emit("polymorph-empty-sync", 2, b -> SPacketPlayerRecipeSync.encode(new SPacketPlayerRecipeSync(null, null), b));
        emit("polymorph-block-sync", 3, b -> SPacketBlockEntityRecipeSync.encode(
                new SPacketBlockEntityRecipeSync(new BlockPos(-20, -53, 38), a), b));
        emit("polymorph-player-request", 4, b -> CPacketPlayerRecipeSelection.encode(new CPacketPlayerRecipeSelection(a), b));
        emit("polymorph-persistent-request", 5, b -> CPacketPersistentRecipeSelection.encode(new CPacketPersistentRecipeSelection(a), b));
        emit("polymorph-stack-request", 6, b -> CPacketStackRecipeSelection.encode(new CPacketStackRecipeSelection(a), b));
        emit("polymorph-listener-request", 7, b -> CPacketBlockEntityListener.encode(new CPacketBlockEntityListener(true), b));
    }
}
