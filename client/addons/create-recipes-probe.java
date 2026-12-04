package omniforge.fixture;

import java.util.Base64;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import com.google.gson.JsonParser;
import com.simibubi.create.Create;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.crafting.Recipe;
import net.minecraft.world.item.crafting.RecipeSerializer;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.registries.ForgeRegistries;

/** Local only: emit bytes from Create's own serializer, without a player connection. */
@Mod("omni_create_recipe_fixture")
public final class CreateRecipeProbe {
    public CreateRecipeProbe() {
        MinecraftForge.EVENT_BUS.addListener(this::started);
    }

    private void started(ServerStartedEvent event) {
        emit("crushing", "chance", """
            {"ingredients":[{"item":"minecraft:stone"}],
             "results":[{"item":"minecraft:cobblestone","count":2,"chance":0.5}],
             "processingTime":123}
            """);
        emit("mixing", "fluids", """
            {"ingredients":[{"item":"minecraft:sugar"},{"fluid":"minecraft:water","amount":250},
                            {"fluidTag":"minecraft:water","amount":100}],
             "results":[{"fluid":"minecraft:lava","amount":125}],
             "processingTime":45,"heatRequirement":"heated"}
            """);
        emit("deploying", "application", """
            {"ingredients":[{"type":"create:block_tag_ingredient","tag":"minecraft:logs"},
                            {"type":"forge:nbt","item":"minecraft:stick","nbt":{"marker":1}}],
             "results":[{"item":"minecraft:oak_planks","count":3}],
             "keepHeldItem":true}
            """);
        emit("mechanical_crafting", "mechanical", createRecipe("mechanical_crafting/crushing_wheel.json"));
        emit("sequenced_assembly", "sequence", createRecipe("sequenced_assembly/precision_mechanism.json"));
        emit("item_copying", "item_copying", createRecipe("crafting/curiosities/item_copying.json"));
        emit("toolbox_dyeing", "toolbox_dyeing", createRecipe("crafting/curiosities/toolbox_dyeing.json"));
    }

    private static String createRecipe(String path) {
        try (var source = Create.class.getResourceAsStream("/data/create/recipes/" + path)) {
            if (source == null) throw new IllegalArgumentException("Missing bundled Create recipe: " + path);
            return new String(source.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException ex) {
            throw new IllegalStateException("Could not read bundled Create recipe", ex);
        }
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    private static void emit(String type, String name, String json) {
        var serializer = (RecipeSerializer) ForgeRegistries.RECIPE_SERIALIZERS.getValue(new ResourceLocation("create", type));
        if (serializer == null) throw new IllegalStateException("Missing exact serializer " + type);
        var id = new ResourceLocation("omniforge_fixture", name);
        Recipe recipe = serializer.m_6729_(id, JsonParser.parseString(json).getAsJsonObject());
        var buffer = new FriendlyByteBuf(Unpooled.buffer());
        try {
            serializer.m_6178_(buffer, recipe);
            var bytes = new byte[buffer.readableBytes()];
            buffer.readBytes(bytes);
            var roundtrip = new FriendlyByteBuf(Unpooled.wrappedBuffer(bytes));
            try {
                serializer.m_8005_(id, roundtrip);
                if (roundtrip.isReadable()) throw new IllegalStateException("Native codec left bytes");
            } finally { roundtrip.release(); }
            System.out.println("OMNI_CREATE_RECIPE " + type + " " + Base64.getEncoder().encodeToString(bytes));
        } finally { buffer.release(); }
    }
}
