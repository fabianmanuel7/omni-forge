// Offline audit of original NightConfig and Forge/Inventory Sorter spec. No world, game
// config application, channel, player or runtime InventorySorter is created.
import com.electronwill.nightconfig.toml.TomlParser;
import com.electronwill.nightconfig.core.UnmodifiableConfig;
import net.minecraftforge.common.ForgeConfigSpec;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.stream.Collectors;

public class Pw2InventorySorterConfigProbe {
    public static void main(String[] args) throws Exception {
        var type = Class.forName("cpw.mods.inventorysorter.Config$ServerConfig");
        var specField = type.getDeclaredField("SPEC");
        specField.setAccessible(true);
        var spec = ((ForgeConfigSpec)specField.get(null)).getSpec();
        var keys = List.of("containerBlacklist", "slotBlacklist");
        var paths = keys.stream().map(key -> List.of("blacklists", key)).toList();
        for (var path : paths) {
            ForgeConfigSpec.ValueSpec v = spec.get(path);
            // Stock Forge accepts [] and has no String-element predicate. This probe checks
            // that premise without setting ForgeConfigSpec values or applying corrections.
            if (!v.test(List.of()) || !v.test(List.of(42))) throw new AssertionError("Changed original Forge predicates");
        }
        for (int i = 0; i < args.length; i++) {
            var file = Path.of(args[i]);
            try (var input = Files.newBufferedReader(file, StandardCharsets.UTF_8)) {
                var parsed = new TomlParser().parse(input);
                var blacklists = parsed.<UnmodifiableConfig>get("blacklists");
                if (parsed.size() != 1 || blacklists == null || blacklists.size() != 2)
                    throw new AssertionError("Unexpected document shape");
                var row = new ArrayList<String>();
                row.add(file.getFileName().toString());
                for (var path : paths) {
                    ForgeConfigSpec.ValueSpec v = spec.get(path);
                    Object raw = parsed.get(path);
                    if (!(raw instanceof List<?> list) || !v.test(raw)) throw new AssertionError("Invalid native list");
                    for (var entry : list) if (!(entry instanceof String)) throw new AssertionError("Expected String in fixture");
                    row.add(list.isEmpty() ? "-" : list.stream()
                        .map(element -> Base64.getEncoder().encodeToString(((String)element).getBytes(StandardCharsets.UTF_8)))
                        .collect(Collectors.joining(",")));
                }
                // Keep locally provided original server settings unlogged. Native output for
                // authored fixtures only; optional stock observation records types/counts.
                if (i >= 2) {
                    System.out.println("STOCK_SCHEMA " + parsed.<List<?>>get(paths.get(0)).size()
                        + " " + parsed.<List<?>>get(paths.get(1)).size());
                } else System.out.println(String.join("\t", row));
            }
        }
    }
}
