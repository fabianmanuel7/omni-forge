package omniforge.fixture;

import com.aetherteam.aether.api.AetherAdvancementSoundOverrides;
import com.aetherteam.aether.api.registers.AdvancementSoundOverride;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import net.minecraft.advancements.Advancement;
import net.minecraft.advancements.AdvancementRewards;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.MinecraftServer;
import net.minecraft.sounds.SoundEvent;
import net.minecraft.sounds.SoundEvents;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;
import net.minecraftforge.registries.RegistryManager;

/** Read only: resolve the original Aether selection on existing advancements. No unlock, toast, or sound playback. */
final class Pw2AetherAdvancementSoundProbe {
    static void capture(MinecraftServer server, Path out) throws Exception {
        var key = AetherAdvancementSoundOverrides.ADVANCEMENT_SOUND_OVERRIDE_REGISTRY_KEY.m_135782_();
        ForgeRegistry<AdvancementSoundOverride> registry = RegistryManager.ACTIVE.getRegistry(key);
        check("aether:advancement_sound_override".equals(key.toString()) && registry != null
                && registry == AetherAdvancementSoundOverrides.ADVANCEMENT_SOUND_OVERRIDE_REGISTRY.get(), "registry");
        var snapshot = registry.makeSnapshot();
        check(snapshot.ids.size() == 5 && snapshot.ids.keySet().equals(registry.getKeys())
                && snapshot.aliases.isEmpty() && snapshot.blocked.isEmpty() && snapshot.overrides.isEmpty(), "shape");
        var authority = new TreeMap<String,String>();
        var ids = new HashSet<Integer>();
        var objects = new TreeMap<String,AdvancementSoundOverride>();
        for (var declared : List.of(AetherAdvancementSoundOverrides.GENERAL, AetherAdvancementSoundOverrides.BRONZE_DUNGEON,
                AetherAdvancementSoundOverrides.SILVER_DUNGEON, AetherAdvancementSoundOverrides.GOLD_DUNGEON,
                AetherAdvancementSoundOverrides.EMPTY)) {
            var name = declared.getId();
            var obj = declared.get();
            int id = registry.getID(obj);
            check(id >= 0 && ids.add(id) && registry.getID(name) == id && registry.getValue(id) == obj
                    && registry.getValue(name) == obj && name.equals(registry.getKey(obj)) && snapshot.ids.containsKey(name)
                    && snapshot.ids.getInt(name) == id && AetherAdvancementSoundOverrides.get(name.toString()) == obj,
                    "original identity " + name);
            check(obj.priority() == (declared == AetherAdvancementSoundOverrides.GENERAL ? 0 : 10), "priority " + name);
            var sound = obj.sound().get();
            check((declared == AetherAdvancementSoundOverrides.EMPTY) == (sound == SoundEvents.f_271165_), "empty sentinel");
            check(objects.put(name.toString(),obj) == null, "duplicate");
            authority.put(name.toString(),id + "\t" + obj.priority() + "\t" + registered(sound));
        }
        check(authority.size() == 5, "coverage");
        var table = new StringBuilder("override\tid\tpriority\tsound\n");
        authority.forEach((name,line) -> table.append(name).append('\t').append(line).append('\n'));
        var cases = new StringBuilder("advancement\tparents\twinner\tsound\n");
        for (String id : List.of("aether:enter_aether","aether:blue_aercloud","aether:bronze_dungeon",
                "aether:silver_dungeon","aether:gold_dungeon","minecraft:story/root","fixture:bronze_dungeon","fixture:enter_aether")) {
            var location = new ResourceLocation(id);
            boolean detached = id.startsWith("fixture:");
            var advancement = detached ? new Advancement(location,null,null,AdvancementRewards.f_9978_,Map.of(),new String[0][],false)
                    : server.m_129889_().m_136041_(location);
            check(advancement != null && location.equals(advancement.m_138327_()), "advancement " + id);
            var parents = new ArrayList<String>();
            for (var parent = advancement.m_138319_(); parent != null; parent = parent.m_138319_()) {
                String name = parent.m_138327_().toString();
                check(parents.size() < 64 && !parents.contains(name) && !id.equals(name)
                        && server.m_129889_().m_136041_(parent.m_138327_()) == parent, "parent " + name);
                parents.add(name);
            }
            String expected = switch (location.m_135815_()) {
                case "enter_aether" -> "aether:empty";
                case "blue_aercloud" -> "aether:general";
                case "bronze_dungeon","silver_dungeon","gold_dungeon" -> "aether:" + location.m_135815_();
                default -> "-";
            };
            boolean general = objects.get("aether:general").matches(advancement);
            check(general == id.startsWith("aether:"), "general ancestry " + id);
            var selected = AetherAdvancementSoundOverrides.retrieveOverride(advancement);
            if (expected.equals("-")) {
                check(selected == null && objects.values().stream().noneMatch(obj -> obj.matches(advancement)), "null " + id);
            } else {
                var obj = objects.get(expected);
                check(obj.matches(advancement) && selected == obj.sound().get(), "selector " + id);
                for (var entry : objects.entrySet()) {
                    if (entry.getValue() != obj && entry.getValue().matches(advancement)) {
                        check(entry.getKey().equals("aether:general") && entry.getValue().priority() < obj.priority(), "priority " + id);
                    }
                }
            }
            cases.append(id).append('\t').append(parents.isEmpty() ? "-" : String.join(",",parents)).append('\t')
                    .append(expected).append('\t').append(selected == null ? "-" : registered(selected)).append('\n');
        }
        Files.writeString(out.resolve("aether-advancement-sound-authority.tsv"),table,StandardOpenOption.CREATE_NEW);
        Files.writeString(out.resolve("aether-advancement-sound-cases.tsv"),cases,StandardOpenOption.CREATE_NEW);
    }
    private static String registered(SoundEvent sound) {
        var forge = (ForgeRegistry<SoundEvent>) ForgeRegistries.SOUND_EVENTS;
        var builtin = BuiltInRegistries.f_256894_;
        var name = forge.getKey(sound);
        int id = forge.getID(sound);
        check(sound != null && name != null && id >= 0 && forge.getValue(id) == sound && forge.getValue(name) == sound
                && name.equals(builtin.m_7981_(sound)) && builtin.m_7447_(sound) == id && builtin.m_7942_(id) == sound
                && builtin.m_7745_(name) == sound, "sound identity");
        return name.toString();
    }
    private static void check(boolean ok, String label) {
        if (!ok) throw new IllegalStateException("Unexpected Aether advancement sound fixture: " + label);
    }
}
