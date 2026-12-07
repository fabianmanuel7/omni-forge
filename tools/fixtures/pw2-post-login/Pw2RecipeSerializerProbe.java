package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundUpdateRecipesPacket;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.MinecraftServer;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.crafting.*;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;

/** Same-boot identity checks and detached single-recipe packet reads; no recipe matching, crafting, handler or player. */
final class Pw2RecipeSerializerProbe {
    private record Case(String slug, String serializer, String recipe, String recipeClass) {}
    private static final List<Case> CASES = List.of(
        new Case("repair", "minecraft:crafting_special_repairitem", "minecraft:repair_item", RepairItemRecipe.class.getName()),
        new Case("book", "minecraft:crafting_special_bookcloning", "minecraft:book_cloning", BookCloningRecipe.class.getName()),
        new Case("backpack", "sophisticatedbackpacks:backpack_dye", "sophisticatedbackpacks:backpack_dye",
            "net.p3pp3rf1y.sophisticatedbackpacks.crafting.BackpackDyeRecipe"),
        new Case("stonecutting", "minecraft:stonecutting", "minecraft:stone_slab_from_stone_stonecutting", StonecutterRecipe.class.getName())
    );

    static void capture(MinecraftServer server, Path out) throws Exception {
        var forge = (ForgeRegistry<RecipeSerializer<?>>) ForgeRegistries.RECIPE_SERIALIZERS;
        var builtin = BuiltInRegistries.f_256769_;
        var snap = forge.makeSnapshot();
        var keys = builtin.m_6566_();
        check(forge.getRegistryName().toString().equals("minecraft:recipe_serializer")
            && keys.size() == 177 && keys.equals(forge.getKeys()) && keys.equals(snap.ids.keySet()), "registry keys");
        check(snap.aliases.isEmpty() && snap.overrides.isEmpty() && snap.blocked.isEmpty(), "registry metadata");
        var seen = new HashSet<Integer>();
        var authority = new StringBuilder();
        for (var key : keys.stream().sorted(Comparator.comparingInt(snap.ids::getInt)).toList()) {
            int id = snap.ids.getInt(key);
            var type = forge.getValue(key);
            check(type != null && id >= 0 && seen.add(id) && forge.getID(key) == id && forge.getID(type) == id
                && forge.getValue(id) == type && key.equals(forge.getKey(type))
                && builtin.m_7745_(key) == type && builtin.m_7942_(id) == type
                && builtin.m_7447_(type) == id && key.equals(builtin.m_7981_(type)), "registry bijection " + key);
            authority.append(id).append('\t').append(key).append('\n');
        }
        var manifest = new StringBuilder("file\tserializer\trecipe\tcategory\tbodyBytes\n");
        for (var c : CASES) {
            var key = new ResourceLocation(c.recipe);
            var serializer = new ResourceLocation(c.serializer);
            var type = builtin.m_6612_(serializer).orElseThrow();
            var original = server.m_129894_().m_44043_(key).orElseThrow();
            check(original.m_7707_() == type && forge.getValue(serializer) == type && key.equals(original.m_6423_()), "source");
            boolean stone = c.slug.equals("stonecutting");
            check(stone ? type == RecipeSerializer.f_44095_ : type instanceof SimpleCraftingRecipeSerializer<?>, "original serializer");
            inspect(server, c, original);
            var source = new FriendlyByteBuf(Unpooled.buffer(100, 512));
            var rewrite = new FriendlyByteBuf(Unpooled.buffer(100, 512));
            try {
                new ClientboundUpdateRecipesPacket(List.of(original)).m_5779_(source);
                byte[] body = ByteBufUtil.getBytes(source);
                var decoded = new ClientboundUpdateRecipesPacket(source);
                check(!source.isReadable() && decoded.m_133644_().size() == 1, "decode");
                var reconstructed = decoded.m_133644_().get(0);
                check(reconstructed != original && key.equals(reconstructed.m_6423_()) && reconstructed.m_7707_() == type, "reconstruction");
                inspect(server, c, reconstructed);
                decoded.m_5779_(rewrite);
                check(Arrays.equals(body, ByteBufUtil.getBytes(rewrite)) && rewrite.m_130242_() == 1
                    && serializer.equals(rewrite.m_130281_()) && key.equals(rewrite.m_130281_()), "header/rewrite");
                if (stone) {
                    check(rewrite.m_130277_().isEmpty() && rewrite.m_130242_() == 1, "stonecutting ingredient");
                    item(rewrite.m_130267_(), "minecraft:stone", 1);
                    item(rewrite.m_130267_(), "minecraft:stone_slab", 2);
                } else {
                    check(rewrite.m_130242_() == CraftingBookCategory.MISC.ordinal(), "category");
                }
                check(!rewrite.isReadable(), "trailing");
                String filename = "recipe-serializer-" + c.slug + ".bin";
                Files.write(out.resolve(filename), body, StandardOpenOption.CREATE_NEW);
                manifest.append(filename).append('\t').append(serializer).append('\t').append(key)
                    .append('\t').append(stone ? "-" : "misc").append('\t').append(body.length).append('\n');
            } finally { source.release(); rewrite.release(); }
        }
        Files.writeString(out.resolve("recipe-serializer-authority.tsv"), authority, StandardOpenOption.CREATE_NEW);
        Files.writeString(out.resolve("recipe-serializer-samples.tsv"), manifest, StandardOpenOption.CREATE_NEW);
    }

    private static void inspect(MinecraftServer server, Case c, Recipe<?> recipe) {
        check(recipe.getClass().getName().equals(c.recipeClass), "concrete recipe " + c.slug);
        if (recipe instanceof StonecutterRecipe stone) {
            var inputs = stone.m_7527_();
            check(stone.m_6076_().isEmpty() && inputs.size() == 1 && inputs.get(0).isVanilla(), "one vanilla ingredient");
            var options = inputs.get(0).m_43908_();
            check(options.length == 1, "one option");
            item(options[0], "minecraft:stone", 1);
            item(stone.m_8043_(server.m_206579_()), "minecraft:stone_slab", 2);
        } else {
            check(recipe instanceof CraftingRecipe crafting && crafting.m_245232_() == CraftingBookCategory.MISC,
                "crafting category");
        }
    }

    private static void item(ItemStack stack, String name, int count) {
        var key = new ResourceLocation(name);
        var obj = ForgeRegistries.ITEMS.getValue(key);
        check(obj != null && obj == stack.m_41720_() && BuiltInRegistries.f_257033_.m_7745_(key) == obj
            && key.equals(BuiltInRegistries.f_257033_.m_7981_(obj)) && stack.m_41613_() == count
            && stack.m_41783_() == null && !stack.m_41619_(), "tagless " + name);
    }

    private static void check(boolean condition, String label) {
        if (!condition) throw new IllegalStateException("Unexpected PW2 recipe serializer " + label);
    }
}
