package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.TreeMap;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.syncher.EntityDataAccessor;
import net.minecraft.network.syncher.EntityDataSerializers;
import net.minecraft.network.syncher.SynchedEntityData;
import net.minecraft.resources.ResourceLocation;
import net.minecraftforge.registries.ForgeRegistry;
import net.minecraftforge.registries.RegistryManager;
import twilightforest.entity.passive.DwarfRabbit;
import twilightforest.init.custom.DwarfRabbitVariant;

/** The original Twilight registry and detached metadata values. No rabbit instance, renderer, player, or handler. */
final class Pw2DwarfRabbitVariantProbe {
    static void capture(Path out) throws Exception {
        ResourceLocation key = DwarfRabbitVariant.DWARF_RABBIT_TYPE_KEY.m_135782_();
        ForgeRegistry<DwarfRabbitVariant> registry = RegistryManager.ACTIVE.getRegistry(key);
        check("twilightforest:dwarf_rabbit_variant".equals(key.toString()) && registry != null
                && registry == DwarfRabbitVariant.DWARF_RABBIT_REGISTRY.get() && key.equals(registry.getRegistryName()), "registry");
        var snap = registry.makeSnapshot();
        check(snap.ids.size() == 3 && registry.getKeys().equals(snap.ids.keySet()) && snap.aliases.isEmpty()
                && snap.overrides.isEmpty() && snap.blocked.isEmpty(), "snapshot");
        var declared = List.of(DwarfRabbitVariant.BROWN, DwarfRabbitVariant.DUTCH, DwarfRabbitVariant.WHITE);
        check(registry.getKeys().equals(new HashSet<>(declared.stream().map(ref -> ref.getId()).toList()))
                && DwarfRabbitVariant.getVariant("fixture:unknown").isEmpty(), "keys");
        var field = DwarfRabbit.class.getDeclaredField("TYPE");
        check(field.trySetAccessible(), "accessor visibility");
        var raw = (EntityDataAccessor<?>) field.get(null);
        var serializer = EntityDataSerializers.f_135030_;
        check(raw != null && raw.m_135016_() == serializer, "accessor serializer");
        @SuppressWarnings("unchecked")
        var accessor = (EntityDataAccessor<String>) raw;
        int accessorId = accessor.m_135015_();
        int serializerId = EntityDataSerializers.m_135052_(serializer);
        check(accessorId >= 0 && accessorId < 255 && serializerId >= 0
                && EntityDataSerializers.m_135048_(serializerId) == serializer, "metadata IDs");
        var rows = new TreeMap<String,String>();
        var ids = new HashSet<Integer>();
        for (var ref : declared) {
            var name = ref.getId();
            var obj = ref.get();
            int id = registry.getID(obj);
            String color = name.m_135815_();
            check(id >= 0 && ids.add(id) && "twilightforest".equals(name.m_135827_())
                    && name.equals(registry.getKey(obj)) && registry.getID(name) == id
                    && registry.getValue(id) == obj && registry.getValue(name) == obj && snap.ids.containsKey(name)
                    && snap.ids.getInt(name) == id && DwarfRabbitVariant.getVariantId(obj).equals(name.toString())
                    && DwarfRabbitVariant.getVariant(name.toString()).orElseThrow() == obj, "identity " + name);
            var texture = obj.texture();
            check(texture.toString().equals("twilightforest:textures/model/bunny" + color + ".png"), "texture " + name);
            String file = "tf-dwarf-rabbit-" + color + ".bin";
            byte[] bytes = sample(accessor,obj,name.toString());
            String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
            Files.write(out.resolve(file),bytes,StandardOpenOption.CREATE_NEW);
            check(rows.put(name.toString(),id + "\t" + texture + "\t" + accessorId + "\t" + serializerId + "\t"
                + file + "\t" + bytes.length + "\t" + hash) == null, "duplicate " + name);
        }
        var table = new StringBuilder("name\tid\ttexture\taccessorId\tserializerId\tfile\tbytes\tsha256\n");
        rows.forEach((name,row) -> table.append(name).append('\t').append(row).append('\n'));
        Files.writeString(out.resolve("tf-dwarf-rabbit-variants.tsv"),table,StandardOpenOption.CREATE_NEW);
    }

    private static byte[] sample(EntityDataAccessor<String> accessor, DwarfRabbitVariant obj, String name) {
        var buf = new FriendlyByteBuf(Unpooled.buffer(32,128));
        var again = new FriendlyByteBuf(Unpooled.buffer(32,128));
        try {
            String serialized = DwarfRabbitVariant.getVariantId(obj);
            var datum = SynchedEntityData.DataValue.m_252847_(accessor,serialized);
            datum.m_252897_(buf);
            byte[] bytes = ByteBufUtil.getBytes(buf);
            int accessorId = buf.readUnsignedByte();
            check(accessorId == accessor.m_135015_(), "wire accessor " + name);
            var parsed = SynchedEntityData.DataValue.m_252860_(buf,accessorId);
            check(!buf.isReadable() && parsed.f_252469_() == accessorId && parsed.f_252511_() == accessor.m_135016_()
                    && parsed.f_252525_() instanceof String text && text.equals(name)
                    && DwarfRabbitVariant.getVariant(text).orElseThrow() == obj, "wire value " + name);
            parsed.m_252897_(again);
            check(Arrays.equals(bytes,ByteBufUtil.getBytes(again)), "wire rewrite " + name);
            return bytes;
        } finally { again.release(); buf.release(); }
    }

    private static void check(boolean ok, String where) {
        if (!ok) throw new IllegalStateException("Unexpected stock Twilight dwarf rabbit fixture: " + where);
    }
}
