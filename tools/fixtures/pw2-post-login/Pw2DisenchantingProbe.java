package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.lang.reflect.Field;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.core.BlockPos;
import net.minecraft.core.NonNullList;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.network.chat.Component;
import net.minecraft.world.Container;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.fml.ModList;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.NetworkInstance;
import net.minecraftforge.network.NetworkRegistry;
import net.minecraftforge.network.PacketDistributor;
import net.minecraftforge.network.ServerStatusPing;
import net.minecraftforge.network.simple.SimpleChannel;

/** Detached original codecs. Optional ID 2 uses a level-less table; never sends or changes the world. */
final class Pw2DisenchantingProbe {
    private static final String MOD = "disenchanting_table";
    private static final String CHANNEL = MOD + ":" + MOD;
    private static final String VERSION = "1";
    private static final String PREFIX = "forge.com.cursee.disenchanting_table.";
    private static final String PACKETS = PREFIX + "core.network.packet.";
    private static final String HEADER = "channel\tversion\tid\tregisteredDirection\tsendDirection\tfile\tmask\texperienceCost\tbytes\tsha256";
    private static final List<String> FLAGS = List.of("automatic_disenchanting", "resets_repair_cost", "requires_experience", "uses_points");

    private static Object field(Class<?> owner, Object target, String name) throws ReflectiveOperationException {
        Field f = owner.getDeclaredField(name);
        if (!f.trySetAccessible()) throw new IllegalAccessException(owner.getName() + "." + name);
        return f.get(target);
    }

    private static void check(boolean condition, String description) {
        if (!condition) throw new IllegalStateException("Disenchanting Table ID 1 fixture: " + description);
    }

    @SuppressWarnings("unchecked")
    static void capture(Path staged) throws Exception {
        var container = ModList.get().getModContainerById(MOD).orElseThrow();
        check("5.0.2".equals(container.getModInfo().getVersion().toString()), "mod version");
        Class<?> entrypoint = container.getMod().getClass();
        check(entrypoint.getName().equals(PREFIX + "DisenchantingTableForge"), "loaded entry point");
        ClassLoader loader = entrypoint.getClassLoader();
        Class<?> net = Class.forName(PREFIX + "core.network.ForgeNetwork", false, loader);
        var channel = (SimpleChannel) field(net, null, "INSTANCE");
        var instance = (NetworkInstance) field(SimpleChannel.class, channel, "instance");
        var name = instance.getChannelName();
        check(name.toString().equals(CHANNEL) &&
            ((Map<?, ?>) field(NetworkRegistry.class, null, "instances")).get(name) == instance, "registered instance");
        var getStatus = NetworkRegistry.class.getDeclaredMethod("buildChannelVersionsForListPing");
        check(getStatus.trySetAccessible(), "status lookup");
        var status = (ServerStatusPing.ChannelData) ((Map<?, ?>) getStatus.invoke(null)).get(name);
        check(status != null && name.equals(status.res()) && VERSION.equals(status.version()) && !status.required(), "status or version");
        Object codec = field(SimpleChannel.class, channel, "indexedCodec");
        check(field(codec.getClass(), codec, "networkInstance") == instance &&
            ((List<?>) field(SimpleChannel.class, channel, "loginPackets")).isEmpty(), "codec or login path");
        check(field(PacketDistributor.class, PacketDistributor.PLAYER, "direction") == NetworkDirection.PLAY_TO_CLIENT,
            "native observed distributor direction");
        var indexed = (Map<?, ?>) field(codec.getClass(), codec, "indicies");
        check(indexed.size() == 2, "expected two stock messages");
        Class<?> type = Class.forName(PACKETS + "ForgeConfigSyncS2CPacket", false, loader);
        Class<?> item = Class.forName(PACKETS + "ForgeItemSyncS2CPacket", false, loader);
        Object configBinding = null;
        Object itemBinding = null;
        for (var binding : indexed.entrySet()) {
            int id = ((Number) binding.getKey()).intValue();
            Object h = binding.getValue();
            Class<?> b = h.getClass();
            check(((Number) field(b, h, "index")).intValue() == id &&
                ((Optional<?>) field(b, h, "networkDirection")).isEmpty() &&
                ((Optional<?>) field(b, h, "loginIndexGetter")).isEmpty() &&
                ((Optional<?>) field(b, h, "loginIndexSetter")).isEmpty() &&
                ((Optional<?>) field(b, h, "encoder")).isPresent() &&
                ((Optional<?>) field(b, h, "decoder")).isPresent(), "native binding " + id);
            var typeInBinding = (Class<?>) field(b, h, "messageType");
            if (id == 1 && typeInBinding == type) configBinding = h;
            if (id == 2 && typeInBinding == item) itemBinding = h;
        }
        check(configBinding != null && itemBinding != null, "exact ID 1 and 2 classes");
        var reader = (Function<FriendlyByteBuf, ?>) ((Optional<?>) field(configBinding.getClass(), configBinding, "decoder")).orElseThrow();

        Class<?> stock = Class.forName(PREFIX + "core.ServerConfig", false, loader);
        // Snapshot the same independent static getter values used by createAndSend.
        int stockMask = maskOf(stock, null);
        int stockCost = (Integer) field(stock, null, "experience_cost");
        List<String> rows = new ArrayList<>();
        rows.add(HEADER);
        sample(staged, channel, type, reader, rows, "disenchanting-config-all-off.bin", 0, 0);
        sample(staged, channel, type, reader, rows, "disenchanting-config-alternating.bin", 5, Integer.MIN_VALUE);
        sample(staged, channel, type, reader, rows, "disenchanting-config-reverse.bin", 10, Integer.MAX_VALUE);
        sample(staged, channel, type, reader, rows, "disenchanting-config-cross.bin", 3, 0x01020304);
        sample(staged, channel, type, reader, rows, "disenchanting-config-stock.bin", stockMask, stockCost);
        check(maskOf(stock, null) == stockMask && (Integer) field(stock, null, "experience_cost") == stockCost,
            "fixture must not mutate stock settings");
        Files.writeString(staged.resolve("disenchanting-native-manifest.tsv"), String.join("\n", rows) + "\n",
            StandardCharsets.US_ASCII, StandardOpenOption.CREATE_NEW);
        if ("1".equals(System.getenv("OMNI_PW2_DISENCHANT_ITEMS"))) {
            var ir = (Function<FriendlyByteBuf, ?>) ((Optional<?>) field(itemBinding.getClass(), itemBinding, "decoder")).orElseThrow();
            captureItems(staged, channel, item, ir, loader);
        }
    }

    private static ItemStack stack(String name, int count) {
        var key = new ResourceLocation(name);
        var value = ForgeRegistries.ITEMS.getValue(key);
        check(value != null && key.equals(ForgeRegistries.ITEMS.getKey(value)), "missing item " + name);
        return new ItemStack(value, count);
    }

    private static boolean equalStack(ItemStack a, ItemStack b) {
        return (a.m_41619_() && b.m_41619_()) || a.m_41720_() == b.m_41720_()
            && a.m_41613_() == b.m_41613_() && java.util.Objects.equals(a.m_41783_(), b.m_41783_());
    }

    @SuppressWarnings("unchecked")
    private static void captureItems(Path staged, SimpleChannel channel, Class<?> packet, Function<FriendlyByteBuf, ?> reader,
        ClassLoader loader) throws Exception {
        var key = new ResourceLocation("disenchanting_table:disenchanting_table");
        var block = ForgeRegistries.BLOCKS.getValue(key);
        check(block != null && key.equals(ForgeRegistries.BLOCKS.getKey(block)), "missing table block");
        var tableType = Class.forName(PREFIX + "core.world.block.entity.DisenchantingTableBlockEntity", false, loader);
        var invType = Class.forName(PREFIX + "core.world.block.entity.util.SimpleInventoryBlockEntity", false, loader);
        var copy = invType.getMethod("copyFromInv", Container.class);
        var put = tableType.getMethod("setInventory", NonNullList.class);
        var pos = new BlockPos(-33554432, -64, 33554431);
        var table = (BlockEntity) tableType.getConstructor(BlockPos.class, BlockState.class).newInstance(pos, block.m_49966_());
        var container = (Container) table;
        check(table.m_58904_() == null && container.m_6643_() == 3 && table.m_58899_().equals(pos)
            && key.equals(ForgeRegistries.BLOCK_ENTITY_TYPES.getKey(table.m_58903_())), "detached stock table identity or slots");
        var make = packet.getConstructor(NonNullList.class, BlockPos.class);
        var slots = (NonNullList<ItemStack>) copy.invoke(null, container);
        var pick = stack("minecraft:iron_pickaxe", 1).m_41714_(Component.m_237113_("PW2 test"));
        var alloy = stack("create:andesite_alloy", 3);
        var rows = new ArrayList<String>();
        rows.add("case\tbytes\tsha256\titem0\titem1\titem2");
        for (String sample : List.of("empty", "mixed", "clear")) {
            if (sample.equals("mixed")) { slots.set(0, pick); slots.set(1, alloy); }
            if (sample.equals("clear")) { slots.set(0, ItemStack.f_41583_); slots.set(1, ItemStack.f_41583_); slots.set(2, stack("minecraft:book", 2)); }
            // The real server producer obtains its list via copyFromInv(table).
            put.invoke(table, slots);
            var from = (NonNullList<ItemStack>) copy.invoke(null, container);
            // Use a separate detached target so reading before applying cannot pass by aliasing.
            var target = (Container) tableType.getConstructor(BlockPos.class, BlockState.class).newInstance(pos, block.m_49966_());
            var wire = new FriendlyByteBuf(Unpooled.buffer(64, 8192));
            var writable = new FriendlyByteBuf(Unpooled.buffer(64, 8192));
            try {
                check(channel.encodeMessage(make.newInstance(from, pos), wire) == Integer.MIN_VALUE, "item index");
                byte[] bytes = ByteBufUtil.getBytes(wire);
                check(wire.readUnsignedByte() == 2 && wire.getInt(wire.readerIndex()) == 3, "item ID/slot count");
                Object decoded = reader.apply(wire);
                check(packet.isInstance(decoded) && !wire.isReadable() && pos.equals(packet.getMethod("getPos").invoke(decoded)), "item decode");
                var result = (NonNullList<ItemStack>) packet.getMethod("getItems").invoke(decoded);
                check(result.size() == 3, "decoded table slot count");
                put.invoke(target, result);
                for (int j=0; j<3; j++) check(equalStack(target.m_8020_(j), slots.get(j)), "native target slot " + j);
                check(channel.encodeMessage(decoded, writable) == Integer.MIN_VALUE && Arrays.equals(bytes, ByteBufUtil.getBytes(writable)), "rewrite item frame");
                var line = new ArrayList<>(List.of(sample, Integer.toString(bytes.length), HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))));
                for (var st : slots) line.add(st.m_41619_() ? "-" : ForgeRegistries.ITEMS.getKey(st.m_41720_()) + "=" + net.minecraft.world.item.Item.m_41393_(st.m_41720_()) + "x" + st.m_41613_());
                rows.add(String.join("\t", line));
                Files.write(staged.resolve("disenchanting-items-" + sample + ".bin"), bytes, StandardOpenOption.CREATE_NEW);
            } finally { wire.release(); writable.release(); }
        }
        Files.writeString(staged.resolve("disenchanting-items-native.tsv"), String.join("\n", rows) + "\n",
            StandardCharsets.US_ASCII, StandardOpenOption.CREATE_NEW);
    }

    private static int maskOf(Class<?> owner, Object target) throws ReflectiveOperationException {
        int mask = 0;
        for (int i = 0; i < FLAGS.size(); i++) if ((Boolean) field(owner, target, FLAGS.get(i))) mask |= 1 << i;
        return mask;
    }

    private static boolean enabled(int mask, int bit) { return (mask & (1 << bit)) != 0; }

    private static void sample(Path staged, SimpleChannel channel, Class<?> type, Function<FriendlyByteBuf, ?> reader,
        List<String> rows, String file, int mask, int cost) throws Exception {
        Object original = type.getConstructor(boolean.class, boolean.class, boolean.class, boolean.class, int.class)
            .newInstance(enabled(mask, 0), enabled(mask, 1), enabled(mask, 2), enabled(mask, 3), cost);
        ByteBuffer canonical = ByteBuffer.allocate(9).put((byte) 1);
        for (int i = 0; i < FLAGS.size(); i++) canonical.put((byte) (enabled(mask, i) ? 1 : 0));
        canonical.putInt(cost);
        var wire = new FriendlyByteBuf(Unpooled.buffer(9, 9));
        var rewrite = new FriendlyByteBuf(Unpooled.buffer(9, 9));
        try {
            check(channel.encodeMessage(original, wire) == Integer.MIN_VALUE, "native writer returned login index");
            byte[] bytes = ByteBufUtil.getBytes(wire);
            check(Arrays.equals(canonical.array(), bytes) && wire.readUnsignedByte() == 1, "native wire shape");
            Object result = reader.apply(wire);
            check(type.isInstance(result) && result != original && !wire.isReadable() &&
                maskOf(type, result) == mask && (Integer) field(type, result, "experience_cost") == cost, "native reader semantics");
            check(channel.encodeMessage(result, rewrite) == Integer.MIN_VALUE &&
                Arrays.equals(bytes, ByteBufUtil.getBytes(rewrite)), "native rewrite");
            String digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
            rows.add(String.join("\t", CHANNEL, VERSION, "1", "unspecified", "PLAY_TO_CLIENT", file,
                Integer.toString(mask), Integer.toString(cost), "9", digest));
            Files.write(staged.resolve(file), bytes, StandardOpenOption.CREATE_NEW);
        } finally {
            wire.release();
            rewrite.release();
        }
    }
}
