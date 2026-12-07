package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.enchantment.Enchantment;
import net.minecraft.world.item.enchantment.EnchantmentHelper;
import net.minecraft.world.item.enchantment.Enchantments;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;

import static java.nio.charset.StandardCharsets.US_ASCII;

/** Original detached enchantment tag data only, without any items, game behavior, or packet handlers. */
final class Pw2EnchantmentProbe {
    private static final ResourceLocation AQUA = new ResourceLocation("minecraft", "aqua_affinity");
    private static final ResourceLocation CAPACITY = new ResourceLocation("create", "capacity");

    static void capture(Path out) throws Exception {
        var forge = (ForgeRegistry<Enchantment>) ForgeRegistries.ENCHANTMENTS;
        var builtin = BuiltInRegistries.f_256876_;
        var snap = forge.makeSnapshot();
        var keys = builtin.m_6566_();
        check(forge.getRegistryName().toString().equals("minecraft:enchantment")
            && keys.size() == 140 && keys.equals(forge.getKeys()) && keys.equals(snap.ids.keySet()), "registry census");
        check(snap.aliases.isEmpty() && snap.overrides.isEmpty() && snap.blocked.isEmpty(), "registry metadata");
        var seenIds = new HashSet<Integer>();
        var authority = new StringBuilder();
        for (var name : keys.stream().sorted(Comparator.comparingInt(snap.ids::getInt)).toList()) {
            int id = snap.ids.getInt(name);
            var object = forge.getValue(name);
            check(object != null && id >= 0 && seenIds.add(id) && forge.getID(name) == id && forge.getID(object) == id
                && forge.getValue(id) == object && name.equals(forge.getKey(object)) && builtin.m_7745_(name) == object
                && builtin.m_7942_(id) == object && builtin.m_7447_(object) == id && name.equals(builtin.m_7981_(object)), "ID/object");
            authority.append(id).append('\t').append(name).append('\n');
        }

        var aqua = Enchantments.f_44971_;
        var entry = Class.forName("com.simibubi.create.AllEnchantments").getField("CAPACITY").get(null);
        var capacity = (Enchantment)((Supplier<?>)entry).get();
        check(aqua == forge.getValue(AQUA) && aqua.getClass().getName().equals("net.minecraft.world.item.enchantment.WaterWorkerEnchantment")
            && capacity == forge.getValue(CAPACITY) && CAPACITY.equals(entry.getClass().getMethod("getId").invoke(entry))
            && capacity.getClass().getName().equals("com.simibubi.create.content.equipment.armor.CapacityEnchantment"), "named stock origins");

        var manifest = new StringBuilder("file\tname\tenchantmentId\tlevel\tbodyBytes\n");
        sample(out, manifest, "aqua-affinity", AQUA, aqua, 1);
        sample(out, manifest, "create-capacity", CAPACITY, capacity, 2);
        Files.writeString(out.resolve("enchantment-authority.tsv"), authority, US_ASCII, StandardOpenOption.CREATE_NEW);
        Files.writeString(out.resolve("enchantment-samples.tsv"), manifest, US_ASCII, StandardOpenOption.CREATE_NEW);
    }

    private static void sample(Path out, StringBuilder manifest, String slug, ResourceLocation name, Enchantment enchantment,
        int level) throws Exception {
        var key = EnchantmentHelper.m_182432_(enchantment);
        int id = BuiltInRegistries.f_256876_.m_7447_(enchantment);
        check(name.equals(key) && id >= 0 && level > 0 && level <= enchantment.m_6586_(), "original name/level");
        var compound = EnchantmentHelper.m_182443_(key, level);
        tag(compound, key, level, enchantment);
        var wire = new FriendlyByteBuf(Unpooled.buffer(64, 128));
        var rewrite = new FriendlyByteBuf(Unpooled.buffer(64, 128));
        try {
            wire.m_130079_(compound);
            byte[] bytes = ByteBufUtil.getBytes(wire);
            var restored = wire.m_130260_();
            check(!wire.isReadable() && restored != null && restored.equals(compound), "original NBT reader");
            tag(restored, key, level, enchantment);
            rewrite.m_130079_(EnchantmentHelper.m_182443_(EnchantmentHelper.m_182446_(restored), EnchantmentHelper.m_182438_(restored)));
            check(Arrays.equals(bytes, ByteBufUtil.getBytes(rewrite)), "byte-exact re-encode");
            String filename = "enchantment-" + slug + ".bin";
            Files.write(out.resolve(filename), bytes, StandardOpenOption.CREATE_NEW);
            manifest.append(filename).append('\t').append(name).append('\t').append(id).append('\t')
                .append(level).append('\t').append(bytes.length).append('\n');
        } finally { wire.release(); rewrite.release(); }
    }

    private static void tag(CompoundTag value, ResourceLocation name, int level, Enchantment object) {
        check(value.m_128431_().equals(Set.of("id", "lvl")) && value.m_128425_("id", 8) && value.m_128425_("lvl", 2)
            && name.equals(EnchantmentHelper.m_182446_(value)) && level == EnchantmentHelper.m_182438_(value), "tag fields");
        var detached = new ListTag();
        detached.add(value);
        check(EnchantmentHelper.m_44882_(detached).equals(Map.of(object, level)), "original name/level resolution");
    }

    private static void check(boolean condition, String label) {
        if (!condition) throw new IllegalStateException("Unexpected PW2 enchantment " + label);
    }
}
