package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.*;
import java.util.*;
import net.minecraft.core.BlockPos;
import net.minecraft.core.NonNullList;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundBlockUpdatePacket;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.Container;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraftforge.network.simple.SimpleChannel;
import net.minecraftforge.registries.ForgeRegistries;

/** Opt-in, server-thread-only fixture. One temporary air position in an empty disposable level. */
public final class Pw2DisenchantPlaced {
    private static final String MOD = "disenchanting_table:disenchanting_table";
    private static final String BASE = "forge.com.cursee.disenchanting_table.core.";
    private static void ok(boolean v, String why) { if (!v) throw new IllegalStateException("placed table: " + why); }
    private static ItemStack stack(String key, int count) {
        var loc = new ResourceLocation(key);
        var item = ForgeRegistries.ITEMS.getValue(loc);
        ok(item != null && loc.equals(ForgeRegistries.ITEMS.getKey(item)), "item lookup");
        return new ItemStack(item, count);
    }
    private static NonNullList<ItemStack> empty() { return NonNullList.m_122780_(3, ItemStack.f_41583_); }
    private static BlockEntity current(ServerLevel level, BlockPos pos, Class<?> table, boolean expected) {
        var entity = level.m_7702_(pos);
        ok(expected ? table.isInstance(entity) : entity == null, "block entity address");
        if (expected) ok(entity.m_58904_() == level && entity.m_58899_().equals(pos) && !entity.m_58901_() &&
            MOD.equals(String.valueOf(ForgeRegistries.BLOCK_ENTITY_TYPES.getKey(entity.m_58903_()))), "block entity ownership");
        return entity;
    }
    private static String wireState(ServerLevel level, BlockPos pos) {
        var buf = new FriendlyByteBuf(Unpooled.buffer(16, 32));
        try {
            var state = level.m_8055_(pos);
            new ClientboundBlockUpdatePacket(level, pos).m_5779_(buf);
            var bytes = ByteBufUtil.getBytes(buf);
            var replay = new ClientboundBlockUpdatePacket(buf);
            ok(replay.m_131749_().equals(pos) && replay.m_131746_() == state && !buf.isReadable(), "block update decode");
            int id = Block.m_49956_(state);
            ok(id >= 0 && Block.m_49803_(id) == state, "state id roundtrip");
            return ForgeRegistries.BLOCKS.getKey(state.m_60734_()) + "\t" + id + "\t" + HexFormat.of().formatHex(bytes);
        } finally { buf.release(); }
    }
    @SuppressWarnings("unchecked")
    public static void capture(MinecraftServer server, Path out) throws Exception {
        var p = new Properties();
        try (var in = Files.newInputStream(Path.of("server.properties"))) { p.load(in); }
        ok("1".equals(System.getenv("OMNI_PW2_POST_CAPTURE")) && "1".equals(System.getenv("OMNI_PW2_DISENCHANT_PLACED")) &&
            "127.0.0.1".equals(p.getProperty("server-ip")) && "pw2-post-login-probe".equals(p.getProperty("level-name")) &&
            server.m_6846_().m_11314_().isEmpty(), "disposable loopback without players only");
        var level = server.m_129783_();
        var spawn = level.m_220360_();
        var pos = new BlockPos(spawn.m_123341_(), 300, spawn.m_123343_());
        var original = level.m_8055_(pos);
        ok(original == Blocks.f_50016_.m_49966_() && level.m_7702_(pos) == null, "original position must be air");
        var key = new ResourceLocation(MOD);
        var block = ForgeRegistries.BLOCKS.getValue(key);
        ok(block != null && key.equals(ForgeRegistries.BLOCKS.getKey(block)), "registered block");
        var table = Class.forName(BASE + "world.block.entity.DisenchantingTableBlockEntity");
        var packet = Class.forName(BASE + "network.packet.ForgeItemSyncS2CPacket");
        var net = Class.forName(BASE + "network.ForgeNetwork").getDeclaredField("INSTANCE");
        ok(net.trySetAccessible(), "original channel");
        var channel = (SimpleChannel)net.get(null);
        var set = table.getMethod("setInventory", NonNullList.class);
        var get = packet.getMethod("getItems");
        var rows = new ArrayList<String>();
        rows.add("stage\tx\ty\tz\tblock\tstate\tblockUpdateBody\ttable\titemFrame\tpickId\talloyId");
        var pick = stack("minecraft:iron_pickaxe", 1);
        var alloy = stack("create:andesite_alloy", 3);
        // No operator data: put controlled local markers into two kinds of original stack.
        pick.m_41784_().m_128405_("OmniPlaced", 314159);
        alloy.m_41784_().m_128405_("OmniPlaced", 271828);
        var slots = empty(); slots.set(0, pick); slots.set(1, alloy);
        var source = packet.getConstructor(NonNullList.class, BlockPos.class).newInstance(slots, pos);
        var wire = new FriendlyByteBuf(Unpooled.buffer(96, 4096));
        byte[] frame;
        try {
            channel.encodeMessage(source, wire); frame = ByteBufUtil.getBytes(wire);
            ok(frame.length <= 4096 && wire.readUnsignedByte() == 2, "original indexed writer");
        } finally { wire.release(); }
        BlockEntity first = null, last = null;
        try {
            for (int phase=0; phase<5; phase++) {
                var state = phase == 1 || phase == 3 ? block.m_49966_() : phase == 2 ? Blocks.f_50069_.m_49966_() : original;
                if (phase > 0) ok(level.m_7731_(pos,state,2), "placement phase " + phase);
                ok(level.m_8055_(pos) == state, "current block state");
                boolean expected = phase == 1 || phase == 3;
                var entity = current(level,pos,table,expected);
                if (phase == 1) first = entity;
                if (phase == 3) ok(first != null && entity != first && first.m_58901_(), "recreated identity");
                if (phase == 2 || phase == 4) ok(last != null && last.m_58901_(), "old entity removed");
                var buf = new FriendlyByteBuf(Unpooled.wrappedBuffer(frame));
                try {
                    ok(buf.readUnsignedByte() == 2, "item discriminator");
                    var decoded = packet.getMethod("decode", FriendlyByteBuf.class).invoke(null,buf);
                    var address = packet.getMethod("getPos").invoke(decoded);
                    ok(pos.equals(address) && !buf.isReadable(), "item packet address");
                    var recipient = level.m_7702_((BlockPos)address);
                    ok(recipient == entity, "actual current coordinate lookup");
                    if (table.isInstance(recipient)) {
                        var dest = (Container) recipient;
                        for (int j=0;j<3;j++) ok(dest.m_8020_(j).m_41619_(), "fresh table");
                        var result = (NonNullList<ItemStack>)get.invoke(decoded);
                        ok(result.size() == 3, "decoded slot count");
                        set.invoke(recipient, result);
                        for (int j=0;j<2;j++) {
                            var src = slots.get(j); var item = src.m_41720_();
                            CompoundTag share = item.isDamageable(src) || item.m_41468_() ? src.getShareTag() : null;
                            var independentlyRead = new ItemStack(item,src.m_41613_());
                            independentlyRead.readShareTag(share == null ? null : share.m_6426_());
                            var stored = dest.m_8020_(j);
                            ok(stored != src && stored.m_41720_() == item && stored.m_41613_() == independentlyRead.m_41613_()
                                && Objects.equals(stored.m_41783_(),independentlyRead.m_41783_()), "native resolved share tag");
                            if (j == 0) ok(stored.m_41783_() != null && stored.m_41783_().m_128451_("OmniPlaced") == 314159, "pickaxe custom marker");
                        }
                        ok(dest.m_8020_(2).m_41619_(), "empty third slot");
                        // Remove contents before replacing block; no entities or item drops generated for this experiment.
                        set.invoke(recipient, empty());
                        for (int j=0;j<3;j++) ok(dest.m_8020_(j).m_41619_(), "clear before removal");
                        last = recipient;
                    }
                } finally { buf.release(); }
                rows.add(List.of("air","placed","stone","recreated","restored").get(phase) + "\t" + pos.m_123341_() + "\t" +
                    pos.m_123342_() + "\t" + pos.m_123343_() + "\t" + wireState(level,pos) + "\t" + expected + "\t" +
                    HexFormat.of().formatHex(frame) + "\t" + Item.m_41393_(pick.m_41720_()) + "\t" + Item.m_41393_(alloy.m_41720_()));
            }
        } finally {
            var e = level.m_7702_(pos);
            if (table.isInstance(e)) set.invoke(e,empty());
            if (level.m_8055_(pos) != original) ok(level.m_7731_(pos,original,2), "restore air");
            ok(level.m_8055_(pos) == original && level.m_7702_(pos) == null, "restored empty position");
        }
        Files.writeString(out.resolve("disenchant-placed.tsv"),String.join("\n",rows) + "\n", StandardOpenOption.CREATE_NEW);
    }
}
