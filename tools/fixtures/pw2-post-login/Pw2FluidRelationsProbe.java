package omniforge.fixture;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.TreeMap;
import net.minecraft.resources.ResourceLocation;
import net.minecraftforge.common.extensions.IForgeFluid;
import net.minecraftforge.registries.ForgeRegistry;
import net.minecraftforge.registries.ForgeRegistries;

/** Compare registered Fluid and FluidType objects in the disposable stock lab. */
final class Pw2FluidRelationsProbe {
    static void capture(Path staged) throws IOException {
        var fluids = ForgeRegistries.FLUIDS;
        var types = ForgeRegistries.FLUID_TYPES.get();
        if (fluids.getKeys().size() != 52 || types.getKeys().size() != 25) throw unexpected();
        var rows = new TreeMap<String, String>();
        for (var fluid : fluids.getValues()) {
            var fluidName = fluids.getResourceKey(fluid).orElseThrow(Pw2FluidRelationsProbe::unexpected).m_135782_();
            var typeName = types.getResourceKey(((IForgeFluid) fluid).getFluidType())
                .orElseThrow(Pw2FluidRelationsProbe::unexpected).m_135782_();
            var left = fluidName.toString();
            var right = typeName.toString();
            if (left.length() > 256 || right.length() > 256 ||
                !left.matches("[a-z0-9_.-]+:[a-z0-9_./-]+") ||
                !right.matches("[a-z0-9_.-]+:[a-z0-9_./-]+") ||
                rows.put(left, right) != null || rows.size() > 52) throw unexpected();
        }
        if (rows.size() != 52) throw unexpected();
        var body = new StringBuilder("fluid\ttype\n");
        rows.forEach((k, v) -> body.append(k).append('\t').append(v).append('\n'));
        Files.writeString(staged.resolve("forge-fluid-relations.tsv"), body, StandardCharsets.US_ASCII);
        captureBlockItemObjects(staged);
    }

    private static void captureBlockItemObjects(Path staged) throws IOException {
        var old = new ResourceLocation("farmersdelight", "basket");
        var target = new ResourceLocation("farmersdelight", "bamboo_basket");
        var shell = new ResourceLocation("minecraft", "shulker_shell");
        if (!(ForgeRegistries.BLOCKS instanceof ForgeRegistry<?> blocks) ||
            !(ForgeRegistries.ITEMS instanceof ForgeRegistry<?> items)) throw unexpected();
        var block = blocks.getRaw(target);
        var item = items.getRaw(target);
        var override = items.getRaw(shell);
        if (block == null || item == null || override == null) throw unexpected();
        String shellClass = override.getClass().getName();
        if (!shellClass.matches("[a-zA-Z0-9_.$]{1,256}")) throw unexpected();
        Files.writeString(staged.resolve("forge-block-item-objects.tsv"), "registry\talias_same_object\talias_direct_lookup_id\tcanonical_id\n" +
            "minecraft:block\t" + (blocks.getRaw(old) == block) + "\t" + blocks.getID(old) + "\t" + blocks.getID(target) + "\n" +
            "minecraft:item\t" + (items.getRaw(old) == item) + "\t" + items.getID(old) + "\t" + items.getID(target) + "\n" +
            "override_class\t" + shellClass + "\n", StandardCharsets.US_ASCII);
    }

    private static IllegalStateException unexpected() {
        return new IllegalStateException("Unexpected stock fluid ownership registry");
    }
}
