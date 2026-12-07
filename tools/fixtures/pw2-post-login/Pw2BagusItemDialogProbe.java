package omniforge.fixture;

import io.netty.buffer.Unpooled;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.ItemStack;
import net.minecraftforge.network.simple.SimpleChannel;
import net.minecraftforge.registries.ForgeRegistries;

/** Exercises only the original Bagus Lib registered ID-6 writer. */
final class Pw2BagusItemDialogProbe {
    private static final String MESSAGES = "bagu_chan.bagus_lib.message.";

    static void capture(Path staged) throws ReflectiveOperationException, IOException {
        var channel = (SimpleChannel) Class.forName(MESSAGES + "BagusPacketHandler").getField("CHANNEL").get(null);
        var dialog = Class.forName(MESSAGES + "ItemStackDialogMessage").getConstructor(String.class, ItemStack.class);
        var pickaxe = stack("minecraft:iron_pickaxe", 1).m_41714_(Component.m_237113_("Fossil Pick"));
        var alloy = stack("create:andesite_alloy", 3);
        encode(staged, channel, "empty", dialog.newInstance("Empty", ItemStack.f_41583_));
        encode(staged, channel, "vanilla-nbt", dialog.newInstance("Pickaxe", pickaxe));
        encode(staged, channel, "mod-item", dialog.newInstance("Alloy", alloy));
    }

    private static ItemStack stack(String name, int count) {
        var key = new ResourceLocation(name);
        var item = ForgeRegistries.ITEMS.getValue(key);
        if (item == null || !key.equals(ForgeRegistries.ITEMS.getKey(item))) {
            throw new IllegalStateException("Missing original stock item");
        }
        return new ItemStack(item, count);
    }

    private static void encode(Path staged, SimpleChannel channel, String sample, Object packet) throws IOException {
        var out = new FriendlyByteBuf(Unpooled.buffer(64, 2048));
        try {
            channel.encodeMessage(packet, out);
            int length = out.readableBytes();
            if (length < 3 || out.getUnsignedByte(out.readerIndex()) != 6) {
                throw new IllegalStateException("Unexpected Bagus Lib item dialog encoder frame");
            }
            byte[] bytes = new byte[length];
            out.getBytes(out.readerIndex(), bytes);
            Files.write(staged.resolve("bagus-item-dialog-" + sample + ".bin"), bytes, StandardOpenOption.CREATE_NEW);
        } finally {
            out.release();
        }
    }
}
