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
import net.minecraft.core.Holder;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.core.registries.Registries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.syncher.EntityDataAccessor;
import net.minecraft.network.syncher.EntityDataSerializers;
import net.minecraft.network.syncher.SynchedEntityData;
import net.minecraft.resources.ResourceKey;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.entity.decoration.Painting;
import net.minecraft.world.entity.decoration.PaintingVariant;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;
import net.minecraftforge.registries.RegistryManager;

/** Original painting dimensions, metadata holders and variant NBT. No entity instance, world operation or artwork. */
final class Pw2PaintingVariantProbe {
    static void capture(Path out) throws Exception {
        var key = Registries.f_256836_;
        var builtin = BuiltInRegistries.f_257051_;
        ForgeRegistry<PaintingVariant> registry = RegistryManager.ACTIVE.getRegistry(key.m_135782_());
        check("minecraft:painting_variant".equals(key.m_135782_().toString()) && key.equals(builtin.m_123023_())
                && registry != null && registry == ForgeRegistries.PAINTING_VARIANTS
                && key.m_135782_().equals(registry.getRegistryName()), "registry");
        var snap = registry.makeSnapshot();
        check(snap.ids.size() == 160 && registry.getKeys().equals(snap.ids.keySet())
                && registry.getKeys().equals(builtin.m_6566_()) && snap.aliases.isEmpty()
                && snap.overrides.isEmpty() && snap.blocked.isEmpty(), "snapshot");
        var field = Painting.class.getDeclaredField("f_218870_");
        check(field.trySetAccessible(), "accessor visibility");
        var raw = (EntityDataAccessor<?>) field.get(null);
        var serializer = EntityDataSerializers.f_238116_;
        check(raw != null && raw.m_135016_() == serializer, "accessor serializer");
        @SuppressWarnings("unchecked")
        var accessor = (EntityDataAccessor<Holder<PaintingVariant>>) raw;
        int accessorId = accessor.m_135015_();
        int serializerId = EntityDataSerializers.m_135052_(serializer);
        check(accessorId >= 0 && accessorId < 255 && serializerId >= 0
                && EntityDataSerializers.m_135048_(serializerId) == serializer, "metadata IDs");
        var holders = builtin.m_206115_();
        var unknown = new CompoundTag();
        unknown.m_128359_("variant","fixture:unknown");
        check(Painting.m_269030_(unknown).isEmpty(), "unknown NBT reference");
        var ids = new HashSet<Integer>();
        var rows = new StringBuilder("name\tid\twidth\theight\taccessorId\tserializerId\toffset\tbytes\tsha256\n");
        var bodies = new ByteArrayOutputStream(768);
        var digest = MessageDigest.getInstance("SHA-256");
        for (var name : registry.getKeys().stream().sorted(Comparator.comparing(ResourceLocation::toString)).toList()) {
            var refKey = ResourceKey.m_135785_(key,name);
            var holder = builtin.m_203636_(refKey).orElseThrow();
            var variant = holder.m_203334_();
            int id = registry.getID(variant);
            check(id >= 0 && ids.add(id) && holder.m_203633_() && holder.m_203401_(builtin.m_255331_())
                    && refKey.equals(holder.m_205785_()) && refKey.equals(holder.m_203543_().orElseThrow())
                    && builtin.m_203300_(id).orElseThrow() == holder && holders.m_7942_(id) == holder && holders.m_7447_(holder) == id
                    && registry.getID(name) == id && registry.getValue(id) == variant && registry.getValue(name) == variant
                    && name.equals(registry.getKey(variant)) && snap.ids.containsKey(name) && snap.ids.getInt(name) == id
                    && builtin.m_7745_(name) == variant && builtin.m_7942_(id) == variant && builtin.m_7447_(variant) == id
                    && name.equals(builtin.m_7981_(variant)), "identity " + name);
            int width = variant.m_218908_();
            int height = variant.m_218909_();
            check(width > 0 && height > 0, "dimensions " + name);

            var nbt = new CompoundTag();
            Painting.m_269220_(nbt,holder);
            var fromNbt = Painting.m_269030_(nbt).orElseThrow();
            var nbtAgain = new CompoundTag();
            Painting.m_269220_(nbtAgain,fromNbt);
            check(nbt.m_128425_("variant",8) && name.toString().equals(nbt.m_128461_("variant"))
                    && fromNbt == holder && nbt.equals(nbtAgain), "native NBT " + name);

            byte[] bytes = sample(accessor,holder,id,serializerId);
            int offset = bodies.size();
            bodies.writeBytes(bytes);
            rows.append(name).append('\t').append(id).append('\t').append(width).append('\t').append(height)
                    .append('\t').append(accessorId).append('\t').append(serializerId).append('\t').append(offset)
                    .append('\t').append(bytes.length).append('\t').append(HexFormat.of().formatHex(digest.digest(bytes))).append('\n');
        }
        Files.write(out.resolve("pw2-painting-variant-data.bin"),bodies.toByteArray(),StandardOpenOption.CREATE_NEW);
        Files.writeString(out.resolve("pw2-painting-variants.tsv"),rows,StandardOpenOption.CREATE_NEW);
    }

    private static byte[] sample(EntityDataAccessor<Holder<PaintingVariant>> accessor, Holder<PaintingVariant> holder,
            int id, int serializerId) {
        var buf = new FriendlyByteBuf(Unpooled.buffer(16,32));
        var again = new FriendlyByteBuf(Unpooled.buffer(16,32));
        try {
            var datum = SynchedEntityData.DataValue.m_252847_(accessor,holder);
            datum.m_252897_(buf);
            byte[] bytes = ByteBufUtil.getBytes(buf);
            int readerStart = buf.readerIndex();
            check(buf.readUnsignedByte() == accessor.m_135015_() && buf.m_130242_() == serializerId
                    && buf.m_130242_() == id && !buf.isReadable(), "wire shape " + id);
            buf.readerIndex(readerStart);
            int accessorId = buf.readUnsignedByte();
            var parsed = SynchedEntityData.DataValue.m_252860_(buf,accessorId);
            check(!buf.isReadable() && parsed.f_252469_() == accessorId && parsed.f_252511_() == accessor.m_135016_()
                    && parsed.f_252525_() == holder, "wire holder " + id);
            parsed.m_252897_(again);
            check(Arrays.equals(bytes,ByteBufUtil.getBytes(again)), "wire rewrite " + id);
            return bytes;
        } finally { again.release(); buf.release(); }
    }

    private static void check(boolean ok, String where) {
        if (!ok) throw new IllegalStateException("Unexpected stock painting variant fixture: " + where);
    }
}
