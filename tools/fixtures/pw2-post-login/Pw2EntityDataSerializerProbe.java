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
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import net.minecraft.core.Direction;
import net.minecraft.core.Holder;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.core.registries.Registries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.syncher.EntityDataAccessor;
import net.minecraft.network.syncher.EntityDataSerializers;
import net.minecraft.network.syncher.SynchedEntityData;
import net.minecraft.resources.ResourceKey;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.entity.decoration.Painting;
import net.minecraft.world.entity.decoration.PaintingVariant;
import net.minecraft.world.phys.Vec3;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;
import net.minecraftforge.registries.RegistryManager;
import net.unusual.block_factorys_bosses.init.BossesRiseEntityDataSerializers;

/** Forge identity plus explicitly sampled detached values. No entity instance, packet dispatch or handlers. */
final class Pw2EntityDataSerializerProbe {
    static void capture(Path out) throws Exception {
        var key = ForgeRegistries.Keys.ENTITY_DATA_SERIALIZERS.m_135782_();
        var api = ForgeRegistries.ENTITY_DATA_SERIALIZERS.get();
        check("forge:entity_data_serializers".equals(key.toString()) && api instanceof ForgeRegistry<?>,
                "registry");
        var registry = (ForgeRegistry<?>) api;
        check(registry == (Object) RegistryManager.ACTIVE.getRegistry(key) && key.equals(registry.getRegistryName()),
                "active registry");
        var snap = registry.makeSnapshot();
        check(snap.ids.size() == 22 && registry.getKeys().equals(snap.ids.keySet())
                && snap.aliases.isEmpty() && snap.overrides.isEmpty() && snap.blocked.isEmpty(), "snapshot");
        var authority = new StringBuilder("name\tid\twireId\n");
        var ids = new HashSet<Integer>();
        for (var name : api.getKeys().stream().sorted(Comparator.comparing(ResourceLocation::toString)).toList()) {
            var serializer = api.getValue(name);
            int id = registry.getID(name);
            int wire = EntityDataSerializers.m_135052_(serializer);
            check(serializer != null && id >= 256 && ids.add(id) && registry.getValue(id) == serializer
                    && api.getResourceKey(serializer).orElseThrow().m_135782_().equals(name)
                    && snap.ids.containsKey(name) && snap.ids.getInt(name) == id
                    && wire == id && EntityDataSerializers.m_135048_(wire) == serializer, "forge identity " + name);
            authority.append(name).append('\t').append(id).append('\t').append(wire).append('\n');
        }
        for (var serializer : new net.minecraft.network.syncher.EntityDataSerializer<?>[]{
                EntityDataSerializers.f_135030_, EntityDataSerializers.f_238116_}) {
            int wire = EntityDataSerializers.m_135052_(serializer);
            check(wire >= 0 && wire < 256 && EntityDataSerializers.m_135048_(wire) == serializer
                    && api.getResourceKey(serializer).isEmpty() && registry.getValue(wire) == null, "vanilla namespace");
        }
        var optional = BossesRiseEntityDataSerializers.OPTIONAL_DIRECTION;
        var vec3 = BossesRiseEntityDataSerializers.VEC_3;
        check(optional.getId().toString().equals("block_factorys_bosses:optional_direction")
                && api.getValue(optional.getId()) == optional.get() && vec3.getId().toString().equals("block_factorys_bosses:vec3")
                && api.getValue(vec3.getId()) == vec3.get(), "stock declared mod serializers");

        var bodies = new ByteArrayOutputStream(256);
        var rows = new StringBuilder("specimen\tserializer\tscope\taccessorId\twireId\tvalue\toffset\tbytes\tsha256\n");
        sample(rows,bodies,"string","vanilla:string","vanilla",EntityDataSerializers.f_135030_.m_135021_(12),
            "PW2 niño","PW2 niño",false);
        var field = Painting.class.getDeclaredField("f_218870_");
        check(field.trySetAccessible(), "painting accessor");
        var raw = (EntityDataAccessor<?>) field.get(null);
        check(raw != null && raw.m_135016_() == EntityDataSerializers.f_238116_, "painting Holder serializer");
        @SuppressWarnings("unchecked")
        var painting = (EntityDataAccessor<Holder<PaintingVariant>>) raw;
        var kebabName = ResourceLocation.m_135820_("minecraft:kebab");
        var kebab = BuiltInRegistries.f_257051_
            .m_203636_(ResourceKey.m_135785_(Registries.f_256836_,kebabName)).orElseThrow();
        check(kebab.m_203633_() && kebab.m_203373_(kebabName)
                && kebab.m_203334_().m_218908_() == 16 && kebab.m_203334_().m_218909_() == 16, "original painting anchor");
        sample(rows,bodies,"painting","vanilla:painting","vanilla",painting,kebab,"minecraft:kebab",true);

        var directionData = optional.get().m_135021_(17);
        sample(rows,bodies,"direction-empty",optional.getId().toString(),"forge",directionData,Optional.empty(),"-",false);
        for (var direction : Direction.values()) {
            String name = direction.name().toLowerCase(Locale.ROOT);
            sample(rows,bodies,"direction-" + name,optional.getId().toString(),"forge",directionData,Optional.of(direction),
                name + ":" + direction.ordinal(),false);
        }
        sample(rows,bodies,"vec3",vec3.getId().toString(),"forge",vec3.get().m_135021_(18),new Vec3(1.25,-2.5,3.75),
            "1.25,-2.5,3.75",false);

        Files.writeString(out.resolve("pw2-entity-serializer-authority.tsv"),authority,StandardOpenOption.CREATE_NEW);
        Files.writeString(out.resolve("pw2-entity-serializer-samples.tsv"),rows,StandardOpenOption.CREATE_NEW);
        Files.write(out.resolve("pw2-entity-serializer-data.bin"),bodies.toByteArray(),StandardOpenOption.CREATE_NEW);
    }

    private static <T> void sample(StringBuilder rows, ByteArrayOutputStream bodies, String specimen, String name,
            String scope, EntityDataAccessor<T> accessor, T obj, String display, boolean identity) throws Exception {
        var serializer = accessor.m_135016_();
        int wire = EntityDataSerializers.m_135052_(serializer);
        check(wire >= 0 && EntityDataSerializers.m_135048_(wire) == serializer, "wire ID " + specimen);
        var buf = new FriendlyByteBuf(Unpooled.buffer(32,128));
        var again = new FriendlyByteBuf(Unpooled.buffer(32,128));
        try {
            SynchedEntityData.DataValue.m_252847_(accessor,obj).m_252897_(buf);
            byte[] bytes = ByteBufUtil.getBytes(buf);
            var index = buf.readUnsignedByte();
            check(index == accessor.m_135015_() && buf.m_130242_() == wire, "wire header " + specimen);
            buf.readerIndex(1); // The original detached reader receives the already parsed accessor index.
            var parsed = SynchedEntityData.DataValue.m_252860_(buf,index);
            check(!buf.isReadable() && parsed.f_252469_() == index && parsed.f_252511_() == serializer
                    && (identity ? parsed.f_252525_() == obj : Objects.equals(parsed.f_252525_(),obj)),
                    "wire value " + specimen);
            parsed.m_252897_(again);
            check(Arrays.equals(bytes,ByteBufUtil.getBytes(again)), "wire rewrite " + specimen);
            int offset = bodies.size();
            bodies.writeBytes(bytes);
            String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
            rows.append(specimen).append('\t').append(name).append('\t').append(scope).append('\t').append(index)
                    .append('\t').append(wire).append('\t').append(display).append('\t').append(offset).append('\t')
                    .append(bytes.length).append('\t').append(hash).append('\n');
        } finally { again.release(); buf.release(); }
    }

    private static void check(boolean ok, String where) {
        if (!ok) throw new IllegalStateException("Unexpected stock entity metadata serializer fixture: " + where);
    }
}
