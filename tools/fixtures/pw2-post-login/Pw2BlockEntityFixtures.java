package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.lang.reflect.Field;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.Objects;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundBlockEntityDataPacket;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.entity.BlockEntityType;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;

/** Detached original writers/readers only. No chunk, level attachment, player, handler or tick. */
final class Pw2BlockEntityFixtures {
    private static final int X = -19, Y = -7, Z = 42;
    private static final BlockPos POS = new BlockPos(X,Y,Z);
    private static final String HEADER = "specimen\tshape\tname\tx\ty\tz\tsize\tlength\tbyteLength\tsha256\n";

    static void capture(Path output) throws Exception {
        var forge = (ForgeRegistry<BlockEntityType<?>>)ForgeRegistries.BLOCK_ENTITY_TYPES;
        var nativeReg = BuiltInRegistries.f_257049_;
        var snapshot = forge.makeSnapshot();
        var keys = nativeReg.m_6566_();
        check(keys.size() == 667 && keys.equals(forge.getKeys()) && keys.equals(snapshot.ids.keySet()), "type count/key set");
        check(snapshot.aliases.isEmpty() && snapshot.overrides.isEmpty() && snapshot.blocked.isEmpty(), "unknown registry remap");
        var rows = new StringBuilder("registryId\tname\tbuiltInId\n");
        var seen = new HashSet<Integer>();
        for (var key : keys.stream().sorted().toList()) {
            var value = nativeReg.m_7745_(key);
            int id = snapshot.ids.getInt(key);
            check(value != null && id >= 0 && seen.add(id) && forge.getID(value) == id && forge.getID(key) == id
                && nativeReg.m_7447_(value) == id && nativeReg.m_7942_(id) == value
                && key.equals(nativeReg.m_7981_(value)) && key.equals(forge.getKey(value))
                && forge.getValue(id) == value && forge.getValue(key) == value, "identity " + key);
            rows.append(id).append('\t').append(key).append('\t').append(nativeReg.m_7447_(value)).append('\n');
        }
        Files.writeString(output.resolve("block-entity-type-authority.tsv"),rows,StandardOpenOption.CREATE_NEW);
        var evidence = new StringBuilder(HEADER);
        sample(output,evidence,"minecraft:chest","chest",false);
        sample(output,evidence,"create:item_vault","vault",true);
        Files.writeString(output.resolve("block-entity-writer-evidence.tsv"),evidence,StandardOpenOption.CREATE_NEW);
    }

    private static void sample(Path out, StringBuilder evidence, String name, String label, boolean vault) throws Exception {
        var key = new ResourceLocation(name);
        BlockEntityType<?> type = ForgeRegistries.BLOCK_ENTITY_TYPES.getValue(key);
        Block block = ForgeRegistries.BLOCKS.getValue(key);
        check(type != null && block != null && key.equals(ForgeRegistries.BLOCKS.getKey(block)), "specimen block " + name);
        if (vault) {
            check(type == entry("com.simibubi.create.AllBlockEntityTypes") && block == entry("com.simibubi.create.AllBlocks"), "Create registry entries");
        } else {
            check(type == BlockEntityType.f_58918_, "chest registry entry");
        }
        var state = block.m_49966_();
        check(type.m_155262_(state), "invalid block state");
        var be = type.m_155264_(POS,state);
        check(be != null && be.m_58903_() == type && be.m_58904_() == null && POS.equals(be.m_58899_()), "detached specimen");
        var tag = be.m_5995_();
        check(tag != null, "null update tag");
        // Observe the original client update tag, never the full world save. Other installed
        // mods can contribute bounded fields. JS independently rejects unknown semantics.
        check(tag.m_128431_().size() <= 12 && !tag.m_128403_("Inventory") && !tag.m_128403_("StorageType")
            && !tag.m_128403_("Items") && !tag.m_128403_("LootTable"), "unexpected persistent update fields on " + label);
        System.err.println("PW2-BLOCK-TAG " + label + " keys=" + tag.m_128431_().stream().sorted().limit(12).toList());
        if (vault) {
            check(tag.m_128425_("Length",3) && tag.m_128425_("Size",3)
                && tag.m_128451_("Length") == 1 && tag.m_128451_("Size") == 1, "unexpected vault dimensions");
        }
        CompoundTag expectedTag = tag.m_128456_() ? null : tag;
        var original = ClientboundBlockEntityDataPacket.m_195640_(be);
        var a = buf(); var b = buf();
        try {
            original.m_5779_(a);
            byte[] raw = ByteBufUtil.getBytes(a);
            var decoded = new ClientboundBlockEntityDataPacket(a);
            check(!a.isReadable() && decoded.m_195645_() == type && POS.equals(decoded.m_131704_())
                && Objects.equals(decoded.m_131708_(),expectedTag), "block entity data native read");
            decoded.m_5779_(b);
            write(out,evidence,label,"data",name,vault,raw,b);
        } finally { a.release(); b.release(); }
        var info = Class.forName("net.minecraft.network.protocol.game.ClientboundLevelChunkPacketData$BlockEntityInfo");
        var create = info.getDeclaredMethod("m_195691_",BlockEntity.class);
        var reader = info.getDeclaredConstructor(FriendlyByteBuf.class);
        var writer = info.getDeclaredMethod("m_195693_",FriendlyByteBuf.class);
        create.setAccessible(true); reader.setAccessible(true); writer.setAccessible(true);
        Object originalRow = create.invoke(null,be);
        a = buf(); b = buf();
        try {
            writer.invoke(originalRow,a);
            byte[] raw = ByteBufUtil.getBytes(a);
            Object decoded = reader.newInstance(a);
            check(!a.isReadable() && field(info,"f_195682_").get(decoded) == type
                && (field(info,"f_195680_").getInt(decoded) & 255) == (((X & 15) << 4) | (Z & 15))
                && field(info,"f_195681_").getInt(decoded) == Y
                && Objects.equals(field(info,"f_195683_").get(decoded),expectedTag), "chunk block entity native read");
            writer.invoke(decoded,b);
            write(out,evidence,label,"chunk",name,vault,raw,b);
        } finally { a.release(); b.release(); }
    }

    private static void write(Path out, StringBuilder rows, String label, String shape, String name,
            boolean vault, byte[] bytes, FriendlyByteBuf rewritten) throws Exception {
        check(bytes.length > 0 && bytes.length <= 4096 && Arrays.equals(bytes,ByteBufUtil.getBytes(rewritten)), "wire roundtrip " + label);
        String specimen = "block-entity-" + label + "-" + shape;
        Files.write(out.resolve(specimen + ".bin"),bytes,StandardOpenOption.CREATE_NEW);
        rows.append(specimen).append('\t').append(shape).append('\t').append(name).append('\t')
            .append(X).append('\t').append(Y).append('\t').append(Z).append(vault ? "\t1\t1\t" : "\t-\t-\t")
            .append(bytes.length).append('\t').append(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes))).append('\n');
    }
    private static Field field(Class<?> owner, String name) throws Exception {
        Field f = owner.getDeclaredField(name); f.setAccessible(true); return f;
    }
    private static Object entry(String owner) throws Exception {
        Object handle = Class.forName(owner).getField("ITEM_VAULT").get(null);
        // Registrate's entry exposes get() even in versions where its Supplier is a non-JDK interface.
        return handle.getClass().getMethod("get").invoke(handle);
    }
    private static FriendlyByteBuf buf() { return new FriendlyByteBuf(Unpooled.buffer(64,4096)); }
    private static void check(boolean ok, String what) { if (!ok) { System.err.println("PW2-BLOCK-FIXTURE: " + what); throw new IllegalStateException(what); } }
}
