package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.core.registries.Registries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundUpdateMobEffectPacket;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.effect.MobEffect;
import net.minecraft.world.effect.MobEffectInstance;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;
import net.minecraftforge.registries.RegistryManager;

/** Native registered objects and detached update/persistence data only. Never applies an effect or dispatches a packet. */
final class Pw2MobEffectProbe {
    static void capture(Path out) throws Exception {
        var key = Registries.f_256929_;
        var builtin = BuiltInRegistries.f_256974_;
        ForgeRegistry<MobEffect> registry = RegistryManager.ACTIVE.getRegistry(key.m_135782_());
        check("minecraft:mob_effect".equals(key.m_135782_().toString()) && key.equals(builtin.m_123023_())
                && registry != null && registry == ForgeRegistries.MOB_EFFECTS
                && key.m_135782_().equals(registry.getRegistryName()), "registry");
        var snap = registry.makeSnapshot();
        check(snap.ids.size() == 149 && registry.getKeys().equals(snap.ids.keySet())
                && registry.getKeys().equals(builtin.m_6566_()) && snap.aliases.isEmpty()
                && snap.overrides.isEmpty() && snap.blocked.isEmpty(), "snapshot");
        var ids = new HashSet<Integer>();
        var authority = new StringBuilder("name\tid\n");
        for (var name : registry.getKeys().stream().sorted(Comparator.comparing(ResourceLocation::toString)).toList()) {
            var effect = registry.getValue(name);
            int id = registry.getID(name);
            check(effect != null && id >= 0 && ids.add(id) && registry.getID(effect) == id && registry.getValue(id) == effect
                    && name.equals(registry.getKey(effect)) && snap.ids.containsKey(name) && snap.ids.getInt(name) == id
                    && builtin.m_7745_(name) == effect && builtin.m_7942_(id) == effect && builtin.m_7447_(effect) == id
                    && name.equals(builtin.m_7981_(effect)) && MobEffect.m_19459_(effect) == id
                    && MobEffect.m_19453_(id) == effect, "identity " + name);
            authority.append(name).append('\t').append(id).append('\n');
        }

        var rows = new StringBuilder("specimen\tname\tid\ttoken\tamplifier\tduration\tflags\toffset\tbytes\tsha256\n");
        var bodies = new ByteArrayOutputStream(64);
        sample(registry,rows,bodies,"speed","minecraft:speed",101,0,85,6);
        sample(registry,rows,bodies,"sugar-rush","alexscaves:sugar_rush",310,2,300,5);
        sample(registry,rows,bodies,"buffeted","yungscavebiomes:buffeted",24,7,640,0);
        Files.writeString(out.resolve("pw2-mob-effect-authority.tsv"),authority,StandardOpenOption.CREATE_NEW);
        Files.writeString(out.resolve("pw2-mob-effect-samples.tsv"),rows,StandardOpenOption.CREATE_NEW);
        Files.write(out.resolve("pw2-mob-effect-data.bin"),bodies.toByteArray(),StandardOpenOption.CREATE_NEW);
    }

    private static void sample(ForgeRegistry<MobEffect> registry, StringBuilder rows, ByteArrayOutputStream bodies,
            String specimen, String name, int token, int amplifier, int duration, int flags) throws Exception {
        var location = ResourceLocation.m_135820_(name);
        check(registry.getKeys().contains(location), "missing sample " + name);
        var obj = registry.getValue(location);
        int id = registry.getID(location);
        var ambient = (flags & 1) != 0;
        var visible = (flags & 2) != 0;
        var icon = (flags & 4) != 0;
        var instance = new MobEffectInstance(obj,duration,amplifier,ambient,visible,icon,null,Optional.empty());
        // Forge writes the CurativeItems ListTag even when empty. Choose an
        // explicit empty list so the witness does not invoke mod-specific defaults.
        instance.setCurativeItems(List.of());
        var nbt = instance.m_19555_(new CompoundTag());
        check(nbt.m_128425_("forge:id",8) && nbt.m_128461_("forge:id").equals(name)
                && nbt.m_128425_("Id",3) && nbt.m_128451_("Id") == id, "native NBT identity " + name);
        check(!nbt.m_128441_("HiddenEffect") && !nbt.m_128441_("FactorCalculationData"), "native NBT optionals " + name);
        check(nbt.m_128425_("CurativeItems",9) && nbt.m_128437_("CurativeItems",10).isEmpty(),
                "native NBT empty curatives " + name);
        var fromNbt = MobEffectInstance.m_19560_(nbt);
        check(fromNbt != null && fromNbt.m_19544_() == obj && fromNbt.m_19564_() == amplifier
                && fromNbt.m_19557_() == duration && fromNbt.m_19571_() == ambient && fromNbt.m_19572_() == visible
                && fromNbt.m_19575_() == icon && fromNbt.m_216895_().isEmpty() && fromNbt.getCurativeItems().isEmpty()
                && nbt.equals(fromNbt.m_19555_(new CompoundTag())), "native NBT value " + name);

        var buf = new FriendlyByteBuf(Unpooled.buffer(16,64));
        var again = new FriendlyByteBuf(Unpooled.buffer(16,64));
        try {
            new ClientboundUpdateMobEffectPacket(token,instance).m_5779_(buf);
            byte[] bytes = ByteBufUtil.getBytes(buf);
            check(buf.m_130242_() == token && buf.m_130242_() == id && buf.readUnsignedByte() == amplifier
                    && buf.m_130242_() == duration && buf.readUnsignedByte() == flags && buf.readUnsignedByte() == 0
                    && !buf.isReadable(), "wire shape " + name);
            buf.readerIndex(0);
            var parsed = new ClientboundUpdateMobEffectPacket(buf);
            check(!buf.isReadable() && parsed.m_133622_() == token && parsed.m_237878_() == obj
                    && Byte.toUnsignedInt(parsed.m_133624_()) == amplifier && parsed.m_133625_() == duration
                    && parsed.m_133627_() == ambient && parsed.m_133626_() == visible && parsed.m_133628_() == icon
                    && parsed.m_237879_() == null, "wire value " + name);
            parsed.m_5779_(again);
            check(Arrays.equals(bytes,ByteBufUtil.getBytes(again)), "wire rewrite " + name);
            int offset = bodies.size();
            bodies.writeBytes(bytes);
            String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
            rows.append(specimen).append('\t').append(name).append('\t').append(id).append('\t').append(token)
                    .append('\t').append(amplifier).append('\t').append(duration).append('\t').append(flags).append('\t')
                    .append(offset).append('\t').append(bytes.length).append('\t').append(hash).append('\n');
        } finally { again.release(); buf.release(); }
    }

    private static void check(boolean ok, String where) {
        if (!ok) {
            var error = new IllegalStateException("Unexpected stock mob effect fixture: " + where);
            var trace = error.getStackTrace();
            // The fixture driver's safe failure marker records the first local
            // frame; give it the specific assertion site, not this helper.
            error.setStackTrace(Arrays.copyOfRange(trace,1,trace.length));
            throw error;
        }
    }
}
