package omniforge.fixture;

import java.io.BufferedWriter;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Set;
import java.util.StringJoiner;
import java.util.TreeMap;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.properties.Property;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.RegistryManager;

/** Local test-only; no network handlers or player/session data. */
@Mod("omni_pw2_registry_probe")
public final class Pw2RegistryProbe {
    private static final Set<String> REQUIRED = Set.of(
        "minecraft:block", "minecraft:item", "minecraft:entity_type",
        "minecraft:particle_type", "minecraft:recipe_serializer");

    public Pw2RegistryProbe() {
        MinecraftForge.EVENT_BUS.addListener(this::onStarted);
    }

    private void onStarted(ServerStartedEvent event) {
        try {
            var counts = new TreeMap<String,Integer>();
            var registryRows = new ArrayList<String>();
            var metadataRows = new ArrayList<String>();
            for (var registry : RegistryManager.ACTIVE.takeSnapshot(false).entrySet()) {
                String key = registry.getKey().toString();
                var snapshot = registry.getValue();
                counts.put(key, snapshot.ids.size());
                for (var row : snapshot.ids.object2IntEntrySet()) {
                    registryRows.add(key + "\t" + row.getIntValue() + "\t" + row.getKey());
                }
                snapshot.aliases.forEach((from, to) -> metadataRows.add(key + "\talias\t" + from + "\t" + to));
                snapshot.overrides.forEach((name, owner) -> metadataRows.add(key + "\toverride\t" + name + "\t" + owner));
                for (int id : snapshot.blocked) metadataRows.add(key + "\tblocked\t" + id);
            }
            if (!REQUIRED.stream().allMatch(key -> counts.getOrDefault(key, 0) > 0)) {
                throw new IllegalStateException("Missing a major registry in Forge snapshot");
            }
            registryRows.sort(String::compareTo);
            metadataRows.sort(String::compareTo);
            Files.write(Path.of("pw2-forge-registries.tsv"), registryRows, StandardCharsets.UTF_8);
            Files.write(Path.of("pw2-forge-registry-metadata.tsv"), metadataRows, StandardCharsets.UTF_8);

            int nStates = 0;
            try (BufferedWriter out = Files.newBufferedWriter(Path.of("pw2-block-states.tsv"), StandardCharsets.UTF_8)) {
                for (var state : Block.f_49791_) {
                    var name = ForgeRegistries.BLOCKS.getKey(state.m_60734_());
                    if (name == null) throw new IllegalStateException("Unregistered block in state ID map");
                    var values = new TreeMap<String,String>();
                    state.m_61148_().forEach((property, value) -> values.put(property.m_61708_(), valueName(property, value)));
                    var fields = new StringJoiner(",");
                    values.forEach((key, value) -> fields.add(key + "=" + value));
                    out.write(Block.f_49791_.m_7447_(state) + "\t" + name + "\t" + fields + "\n");
                    nStates++;
                }
            }
            if (nStates == 0) throw new IllegalStateException("Missing block states");
            var summary = new ArrayList<String>();
            counts.forEach((name, count) -> summary.add(name + "\t" + count));
            summary.add("block_states\t" + nStates);
            Files.write(Path.of("pw2-registry-counts.tsv"), summary, StandardCharsets.UTF_8);
            Pw2LoginManifest.ifRequested();
            Files.writeString(Path.of("pw2-registries.ready"), "complete\n", StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new IllegalStateException("Cannot write isolated PW2 registry evidence", e);
        }
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    private static String valueName(Property property, Comparable value) {
        return property.m_6940_(value);
    }
}
