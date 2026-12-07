package omniforge.fixture;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.HashSet;
import java.util.List;
import java.util.TreeMap;
import net.minecraft.core.Registry;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.NbtOps;
import net.minecraft.nbt.Tag;
import net.minecraft.resources.RegistryOps;
import net.minecraft.resources.ResourceKey;
import net.minecraft.server.MinecraftServer;
import net.minecraftforge.registries.ForgeRegistry;
import net.minecraftforge.registries.RegistryManager;
import twilightforest.init.custom.Enforcement;
import twilightforest.init.custom.Restrictions;
import twilightforest.util.Restriction;

/** Catalog and original Restriction.CODEC data only. Never request or invoke an enforcement consumer. */
final class Pw2TfEnforcementFixtures {
    static void capture(MinecraftServer server, Path out) throws Exception {
        ForgeRegistry<Enforcement> forge = RegistryManager.ACTIVE.getRegistry(Enforcement.ENFORCEMENT_KEY.m_135782_());
        check(forge != null && forge == Enforcement.ENFORCEMENT_REGISTRY.get()
            && "twilightforest:enforcement".equals(forge.getRegistryName().toString()),"registry identity");
        var snapshot = forge.makeSnapshot();
        check(snapshot.ids.size() == 5 && forge.getKeys().equals(snapshot.ids.keySet())
            && snapshot.aliases.isEmpty() && snapshot.overrides.isEmpty() && snapshot.blocked.isEmpty(),"snapshot");

        var authority = new TreeMap<String,Integer>();
        var objects = new TreeMap<String,Enforcement>();
        var ids = new HashSet<Integer>();
        for (var declared : List.of(Enforcement.DARKNESS, Enforcement.HUNGER, Enforcement.FIRE,
                                    Enforcement.FROST, Enforcement.ACID_RAIN)) {
            var name = declared.getId();
            var obj = declared.get();
            int id = forge.getID(obj);
            check(id >= 0 && ids.add(id) && name.equals(forge.getKey(obj)) && forge.getValue(name) == obj
                && forge.getID(name) == id && forge.getValue(id) == obj && snapshot.ids.containsKey(name)
                && snapshot.ids.getInt(name) == id && authority.put(name.toString(),id) == null, "declared type " + name);
            objects.put(name.toString(),obj);
        }
        var table = new StringBuilder("name\tid\n");
        authority.forEach((name,id) -> table.append(name).append('\t').append(id).append('\n'));

        var access = server.m_206579_();
        Registry<Restriction> restrictions = access.m_175515_(Restrictions.RESTRICTION_KEY);
        check("twilight:restrictions".equals(restrictions.m_123023_().m_135782_().toString())
            && restrictions.m_6566_().size() == 9, "restriction registry");
        var ops = RegistryOps.m_255058_(NbtOps.f_128958_,access);
        var refs = new TreeMap<String,String>();
        var used = new HashSet<String>();
        var rowIds = new HashSet<Integer>();
        for (ResourceKey<Restriction> key : List.of(Restrictions.DARK_FOREST,Restrictions.DARK_FOREST_CENTER,
            Restrictions.FINAL_PLATEAU,Restrictions.FIRE_SWAMP,Restrictions.GLACIER,Restrictions.HIGHLANDS,
            Restrictions.SNOWY_FOREST,Restrictions.SWAMP,Restrictions.THORNLANDS)) {
            var name = key.m_135782_();
            var value = restrictions.m_123013_(key);
            check(value != null && restrictions.m_7745_(name) == value && name.equals(restrictions.m_7981_(value)),
                "restriction object " + name);
            int id = restrictions.m_7447_(value);
            check(id >= 0 && rowIds.add(id) && restrictions.m_7942_(id) == value, "restriction ID " + name);
            var enforcementKey = value.enforcement();
            var typeName = enforcementKey.m_135782_();
            String resource = typeName.toString();
            check(enforcementKey.m_135783_(Enforcement.ENFORCEMENT_KEY) && objects.containsKey(resource)
                && forge.getValue(typeName) == objects.get(resource), "enforcement lookup " + name);

            Tag encoded = Restriction.CODEC.encodeStart(ops,value).getOrThrow(false, ignored -> {});
            check(encoded instanceof CompoundTag row && row.m_128425_("enforcement",8)
                && row.m_128461_("enforcement").equals(resource), "encoded resource " + name);
            Restriction decoded = Restriction.CODEC.parse(ops,encoded).getOrThrow(false, ignored -> {});
            check(decoded.enforcement().equals(enforcementKey)
                && forge.getValue(decoded.enforcement().m_135782_()) == objects.get(resource)
                && encoded.equals(Restriction.CODEC.encodeStart(ops,decoded).getOrThrow(false, ignored -> {})),
                "restriction codec roundtrip " + name);
            check(refs.put(name.toString(),id + "\t" + resource) == null, "duplicate restriction " + name);
            used.add(resource);
        }
        check(used.equals(authority.keySet()) && rowIds.size() == 9, "complete cross-reference");
        var rows = new StringBuilder("restriction\tregistryId\tenforcement\n");
        refs.forEach((name,ref) -> rows.append(name).append('\t').append(ref).append('\n'));
        Files.writeString(out.resolve("tf-enforcement-authority.tsv"),table,StandardOpenOption.CREATE_NEW);
        Files.writeString(out.resolve("tf-enforcement-restrictions.tsv"),rows,StandardOpenOption.CREATE_NEW);
    }
    private static void check(boolean ok, String label) {
        if (!ok) throw new IllegalStateException("Unexpected Twilight enforcement fixture: " + label);
    }
}
