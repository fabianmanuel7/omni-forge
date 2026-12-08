package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.ItemStack;
import net.minecraftforge.network.simple.SimpleChannel;
import net.minecraftforge.registries.ForgeRegistries;

/** Samples both registered serverbound writers and packet readers locally. Never calls a handler or sends. */
final class Pw2CeiEditProbe {
    static final String BASE = "plus.dragons.createenchantmentindustry.content.contraptions.enchanting.enchanter.";
    static void capture(Path out) throws Exception {
        var packets = Class.forName("plus.dragons.createenchantmentindustry.entry.CeiPackets");
        var channel = (SimpleChannel) packets.getField("channel").get(null);
        if (!packets.getField("CHANNEL_NAME").get(null).toString().equals("create_enchantment_industry:main")
                || !packets.getField("NETWORK_VERSION_STR").get(null).equals("1")) throw new IllegalStateException("CEI channel mismatch");
        var frames = new StringBuilder("case\titem\tid\tcount\tframeHex\n");
        sample(frames, channel, "guide-empty", 0, 0, "-", 0, null);
        sample(frames, channel, "guide-alloy", 0, 1, "create:andesite_alloy", 3, null);
        sample(frames, channel, "blaze-empty", 1, 0, "-", 0, new BlockPos(-2, 64, 3));
        sample(frames, channel, "blaze-tool", 1, 1, "minecraft:iron_pickaxe", 1, new BlockPos(7, -1, -8));
        Files.writeString(out.resolve("cei-edit-samples.tsv"), frames, StandardOpenOption.CREATE_NEW);
    }

    private static void sample(StringBuilder frames, SimpleChannel channel, String label, int discriminator, int index,
                               String name, int count, BlockPos position) throws Exception {
        ItemStack stack = ItemStack.f_41583_;
        int id = -1;
        if (count != 0) {
            var key = new ResourceLocation(name);
            var item = ForgeRegistries.ITEMS.getValue(key);
            id = BuiltInRegistries.f_257033_.m_7447_(item);
            if (item == null || id < 0 || BuiltInRegistries.f_257033_.m_7942_(id) != item ||
                    !key.equals(BuiltInRegistries.f_257033_.m_7981_(item))) throw new IllegalStateException("CEI item mismatch");
            stack = new ItemStack(item, count);
            if (name.equals("minecraft:iron_pickaxe")) stack.m_41721_(4);
        }
        var cls = Class.forName(BASE + (discriminator == 0 ? "EnchantingGuideEditPacket" : "BlazeEnchanterEditPacket"));
        var msg = discriminator == 0
                ? cls.getConstructor(int.class, ItemStack.class).newInstance(index, stack)
                : cls.getConstructor(int.class, ItemStack.class, BlockPos.class).newInstance(index, stack, position);
        var bytes = new FriendlyByteBuf(Unpooled.buffer(64, 2048));
        var again = new FriendlyByteBuf(Unpooled.buffer(64, 2048));
        try {
            channel.encodeMessage(msg, bytes);
            var original = ByteBufUtil.getBytes(bytes);
            if (bytes.readUnsignedByte() != discriminator) throw new IllegalStateException("CEI discriminator mismatch");
            var decoded = cls.getConstructor(FriendlyByteBuf.class).newInstance(bytes);
            if (bytes.isReadable()) throw new IllegalStateException("CEI reader left trailing data");
            channel.encodeMessage(decoded, again);
            if (!Arrays.equals(original, ByteBufUtil.getBytes(again))) throw new IllegalStateException("CEI native re-encode mismatch");
            frames.append(label).append('\t').append(name).append('\t').append(id).append('\t').append(count)
                    .append('\t').append(ByteBufUtil.hexDump(original)).append('\n');
        } finally {
            again.release();
            bytes.release();
        }
    }
}
