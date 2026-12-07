package omniforge.fixture;

import com.aetherteam.aether.api.AetherMoaTypes;
import com.aetherteam.aether.api.registers.MoaType;
import com.aetherteam.aether.entity.passive.Moa;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import java.util.HashSet;
import java.util.TreeMap;
import net.minecraft.core.Registry;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.syncher.EntityDataAccessor;
import net.minecraft.network.syncher.EntityDataSerializer;
import net.minecraft.network.syncher.EntityDataSerializers;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.entity.npc.VillagerData;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;
import net.minecraftforge.server.ServerLifecycleHooks;

/** Native metadata value bodies only: one detached Moa, no spawned entities, player or session. */
final class Pw2MobTypesProbe {
    static void capture(Path out) throws Exception {
        moas(out);
        villagers(out);
    }

    @SuppressWarnings("unchecked")
    private static void moas(Path out) throws Exception {
        var registry = (ForgeRegistry<MoaType>) AetherMoaTypes.MOA_TYPE_REGISTRY.get();
        var server = ServerLifecycleHooks.getCurrentServer();
        if (server == null || registry.getKeys().size() != 5) throw bad();
        var type = ForgeRegistries.ENTITY_TYPES.getValue(new ResourceLocation("aether:moa"));
        if (type == null || !(type.m_20615_(server.m_129783_()) instanceof Moa moa)) throw bad();
        var field = Moa.class.getDeclaredField("DATA_MOA_TYPE_ID");
        if (!field.trySetAccessible()) throw bad();
        var accessor = (EntityDataAccessor<String>)field.get(null);
        if (accessor.m_135016_() != EntityDataSerializers.f_135030_) throw bad();
        var ids = new HashSet<Integer>();
        var lines = new StringBuilder("name\tid\tegg\tmaxJumps\tspeedBits\tspawnChance\tmoaTexture\tsaddleTexture\tfile\n");
        for (var key : registry.getKeys().stream().sorted().toList()) {
            var value = registry.getValue(key);
            int id = registry.getID(key);
            if (value == null || !key.equals(value.getId()) || id < 0 || !ids.add(id) || registry.getValue(id) != value) throw bad();
            moa.setMoaType(value);
            var observed = moa.m_20088_().m_135370_(accessor);
            if (moa.getMoaType() != value || !key.toString().equals(observed)) throw bad();
            var egg = value.getEgg();
            var eggKey = ForgeRegistries.ITEMS.getKey(egg);
            if (egg == null || eggKey == null || ForgeRegistries.ITEMS.getValue(eggKey) != egg) throw bad();
            String file = "moa-type-" + id + ".bin";
            if (!observed.equals(write(out.resolve(file), accessor.m_135016_(), observed))) throw bad();
            lines.append(key).append('\t').append(id).append('\t').append(eggKey).append('\t')
                .append(value.getMaxJumps()).append('\t').append(Integer.toUnsignedString(Float.floatToIntBits(value.getSpeed())))
                .append('\t').append(value.getSpawnChance()).append('\t').append(value.getMoaTexture())
                .append('\t').append(value.getSaddleTexture()).append('\t').append(file).append('\n');
        }
        Files.writeString(out.resolve("moa-types.tsv"), lines, StandardOpenOption.CREATE_NEW);
    }

    private static void villagers(Path out) throws Exception {
        var types = BuiltInRegistries.f_256934_;
        var professions = BuiltInRegistries.f_256735_;
        var forge = (ForgeRegistry<?>)ForgeRegistries.VILLAGER_PROFESSIONS;
        var typeIds = inventory(out.resolve("villager-types.tsv"), types);
        var profIds = inventory(out.resolve("villager-professions.tsv"), professions);
        if (profIds.size() != 18 || typeIds.size() < 2 || !forge.getKeys().equals(professions.m_6566_())) throw bad();
        var orderedTypes = typeIds.keySet().stream().toList();
        var rows = new StringBuilder("case\tfile\ttype\ttypeId\tprofession\tprofessionId\tlevel\n");
        int index = 0;
        for (var e : profIds.entrySet()) {
            var typeKey = orderedTypes.get(index % orderedTypes.size());
            int level = 1 + index % 5;
            var p = professions.m_7745_(e.getKey());
            if (forge.getID(e.getKey()) != e.getValue() || forge.getValue(e.getValue()) != p) throw bad();
            var datum = new VillagerData(types.m_7745_(typeKey), p, level);
            String file = "villager-data-" + e.getValue() + ".bin";
            var decoded = write(out.resolve(file), EntityDataSerializers.f_135043_, datum);
            if (decoded.m_35560_() != datum.m_35560_() || decoded.m_35571_() != p || decoded.m_35576_() != level) throw bad();
            rows.append("profession-").append(e.getValue()).append('\t').append(file).append('\t').append(typeKey)
                .append('\t').append(typeIds.get(typeKey)).append('\t').append(e.getKey())
                .append('\t').append(e.getValue()).append('\t').append(level).append('\n');
            index++;
        }
        Files.writeString(out.resolve("villager-data.tsv"), rows, StandardOpenOption.CREATE_NEW);
    }

    private static <T> TreeMap<ResourceLocation,Integer> inventory(Path file, Registry<T> reg) throws Exception {
        var table = new TreeMap<ResourceLocation,Integer>();
        var used = new HashSet<Integer>();
        for (var k : reg.m_6566_()) {
            var v = reg.m_7745_(k);
            int id = reg.m_7447_(v);
            if (v == null || !k.equals(reg.m_7981_(v)) || id < 0 || !used.add(id) || reg.m_7942_(id) != v) throw bad();
            table.put(k,id);
        }
        var text = new StringBuilder("name\tid\n");
        table.forEach((k,v) -> text.append(k).append('\t').append(v).append('\n'));
        Files.writeString(file, text, StandardOpenOption.CREATE_NEW);
        return table;
    }

    private static <T> T write(Path file, EntityDataSerializer<T> serializer, T value) throws Exception {
        var a = new FriendlyByteBuf(Unpooled.buffer(32,512));
        var b = new FriendlyByteBuf(Unpooled.buffer(32,512));
        try {
            serializer.m_6856_(a,value);
            byte[] body = ByteBufUtil.getBytes(a);
            T decoded = serializer.m_6709_(a);
            serializer.m_6856_(b,decoded);
            if (a.isReadable() || body.length == 0 || !Arrays.equals(body, ByteBufUtil.getBytes(b))) throw bad();
            Files.write(file, body, StandardOpenOption.CREATE_NEW);
            return decoded;
        } finally { a.release(); b.release(); }
    }
    private static IllegalStateException bad() { return new IllegalStateException("Unexpected stock mob metadata"); }
}
