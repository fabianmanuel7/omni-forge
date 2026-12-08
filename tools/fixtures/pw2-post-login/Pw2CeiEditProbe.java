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
import net.minecraft.world.MenuProvider;
import net.minecraft.world.inventory.MenuType;
import net.minecraft.network.chat.Component;
import net.minecraftforge.network.PlayMessages;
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
        if ("1".equals(System.getenv("OMNI_PW2_CEI_MENU_OPEN"))) menuOpen(out);
    }

    // Invoke CEI's two server-side additional-data producers in memory. Never
    // call NetworkHooks.openScreen, a handler, or anything on a real player.
    private static void menuOpen(Path out) throws Exception {
        var menuKey = new ResourceLocation("create_enchantment_industry:enchanting_guide_for_blaze");
        var guideKey = new ResourceLocation("create_enchantment_industry:enchanting_guide");
        var blockKey = new ResourceLocation("create_enchantment_industry:blaze_enchanter");
        var menu = ForgeRegistries.MENU_TYPES.getValue(menuKey);
        var item = ForgeRegistries.ITEMS.getValue(guideKey);
        var type = ForgeRegistries.BLOCK_ENTITY_TYPES.getValue(blockKey);
        var block = ForgeRegistries.BLOCKS.getValue(blockKey);
        if (menu == null || !menuKey.equals(ForgeRegistries.MENU_TYPES.getKey(menu)) ||
                item == null || !guideKey.equals(ForgeRegistries.ITEMS.getKey(item)) ||
                type == null || !blockKey.equals(ForgeRegistries.BLOCK_ENTITY_TYPES.getKey(type)) ||
                block == null || !blockKey.equals(ForgeRegistries.BLOCKS.getKey(block))) {
            throw new IllegalStateException("CEI registered menu specimens unavailable");
        }
        var pos = new BlockPos(-2, 64, 3);
        var entity = type.m_155264_(pos, block.m_49966_());
        var entityClass = Class.forName(BASE + "BlazeEnchanterBlockEntity");
        if (entity == null || entity.getClass() != entityClass || entity.m_58904_() != null ||
                !pos.equals(entity.m_58899_()) || entity.m_58903_() != type) throw new IllegalStateException("CEI detached entity");
        var directProducer = item.getClass().getDeclaredMethod("lambda$use$0", ItemStack.class, FriendlyByteBuf.class);
        directProducer.setAccessible(true);
        var blockProducer = block.getClass().getDeclaredMethod("lambda$use$0", entityClass, BlockPos.class, FriendlyByteBuf.class);
        blockProducer.setAccessible(true);
        var field = Class.forName("net.minecraftforge.network.NetworkConstants").getDeclaredField("playChannel");
        field.setAccessible(true);
        var channel = (SimpleChannel) field.get(null);
        var ctor = PlayMessages.OpenContainer.class.getDeclaredConstructor(MenuType.class, int.class, Component.class, FriendlyByteBuf.class);
        ctor.setAccessible(true);
        for (int n = 0; n < 2; n++) {
            var body = new FriendlyByteBuf(Unpooled.buffer(64, 2048));
            var prefixed = new FriendlyByteBuf(Unpooled.buffer(64, 2048));
            var wire = new FriendlyByteBuf(Unpooled.buffer(128, 4096));
            try {
                var provider = (MenuProvider)(n == 0 ? item : entity);
                if (n == 0) directProducer.invoke(null, new ItemStack(item), body);
                else blockProducer.invoke(null, entity, pos, body);
                var expected = ByteBufUtil.getBytes(body);
                // NetworkHooks.openScreen gives the constructor prefixed bytes;
                // OpenContainer.encode consumes that length and prefixes once.
                prefixed.m_130087_(expected);
                var msg = ctor.newInstance(menu, 37 + n, provider.m_5446_(), prefixed);
                channel.encodeMessage(msg, wire); // registered encoder, no connection
                var encoded = ByteBufUtil.getBytes(wire);
                if (wire.readUnsignedByte() != 1) throw new IllegalStateException("FML menu discriminator");
                var decoded = PlayMessages.OpenContainer.decode(wire);
                try {
                    if (wire.isReadable() || decoded.getType() != menu || decoded.getWindowId() != 37 + n ||
                            !decoded.getName().equals(provider.m_5446_()) ||
                            !Arrays.equals(expected, ByteBufUtil.getBytes(decoded.getAdditionalData()))) {
                        throw new IllegalStateException("CEI menu original writer/reader mismatch");
                    }
                } finally { decoded.getAdditionalData().release(); }
                String label = n == 0 ? "held-guide" : "blaze-enchanter";
                Files.write(out.resolve("cei-menu-" + label + ".bin"), encoded, StandardOpenOption.CREATE_NEW);
            } finally { wire.release(); prefixed.release(); body.release(); }
        }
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
