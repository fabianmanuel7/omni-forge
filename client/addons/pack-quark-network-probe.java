package omni.quarkdiag;

import java.lang.reflect.Method;
import java.util.HexFormat;
import java.util.UUID;
import io.netty.buffer.Unpooled;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.item.ItemStack;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.registries.ForgeRegistries;
import org.violetmoon.quark.base.Quark;
import org.violetmoon.quark.base.network.message.*;
import org.violetmoon.quark.base.network.message.experimental.*;
import org.violetmoon.quark.base.network.message.oddities.*;
import org.violetmoon.quark.content.tweaks.module.LockRotationModule.LockProfile;

@Mod("omniquarkdiag")
public final class PackQuarkDiag {
    public PackQuarkDiag() {
        MinecraftForge.EVENT_BUS.addListener(this::audit);
    }

    private static Object field(Object instance, String name) throws Exception {
        var value = instance.getClass().getDeclaredField(name);
        value.setAccessible(true);
        return value.get(instance);
    }

    private static void emit(Object codec, Method build, String label, Object packet) throws Exception {
        var out = new FriendlyByteBuf(Unpooled.buffer());
        try {
            build.invoke(codec, packet, out);
            byte[] bytes = new byte[out.readableBytes()];
            out.readBytes(bytes);
            System.out.println("OMNI_QUARK_PACKET " + label + " " + HexFormat.of().formatHex(bytes));
        } finally {
            out.release();
        }
    }

    private void audit(ServerStartedEvent event) {
        try {
            var handler = Quark.ZETA.network;
            var channel = field(handler, "channel");
            var codec = field(channel, "indexedCodec");
            var build = codec.getClass().getMethod("build", Object.class, FriendlyByteBuf.class);
            var uuid = UUID.fromString("12345678-1234-5678-9abc-0123456789ab");
            var pos = new BlockPos(-20, -53, 38);
            var stack = new ItemStack(ForgeRegistries.ITEMS.getValue(new ResourceLocation("minecraft", "trident")));
            stack.m_41784_().m_128359_("Fixture", "Local Quark");
            emit(codec, build, "sort", new SortInventoryMessage(true));
            emit(codec, build, "transfer", new InventoryTransferMessage(true, false));
            emit(codec, build, "door", new DoubleDoorMessage(pos));
            emit(codec, build, "harvest", new HarvestMessage(pos, InteractionHand.OFF_HAND));
            emit(codec, build, "request_emote", new RequestEmoteMessage("wave"));
            emit(codec, build, "hotbar", new ChangeHotbarMessage(-3));
            emit(codec, build, "lock", new SetLockProfileMessage(new LockProfile(Direction.NORTH, -2)));
            emit(codec, build, "share_request", new ShareItemC2SMessage(stack));
            emit(codec, build, "scroll_bundle", new ScrollOnBundleMessage(5, 7, 9, -2.5));
            emit(codec, build, "backpack", new HandleBackpackMessage(true));
            emit(codec, build, "matrix", new MatrixEnchanterOperationMessage(7, 11, 13, 17));
            emit(codec, build, "scroll_crate", new ScrollCrateMessage(false));
            emit(codec, build, "variant_request", new PlaceVariantUpdateMessage("quark:blue_shingles"));
            emit(codec, build, "variant", new PlaceVariantRestoreMessage("quark:red_shingles"));
            emit(codec, build, "emote", new DoEmoteMessage("wave café", uuid, -3));
            emit(codec, build, "trident", new UpdateTridentMessage(12345, stack));
            emit(codec, build, "share_update", new ShareItemS2CMessage(uuid, Component.m_237113_("Fictional Player"), stack));
            System.out.println("OMNI_QUARK_DONE");
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }
}
