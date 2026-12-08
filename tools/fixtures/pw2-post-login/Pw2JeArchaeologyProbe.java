package omniforge.fixture;

import cy.jdkdigital.jearchaeology.JEArchaeology;
import cy.jdkdigital.jearchaeology.jei.BrushRecipeCategory;
import cy.jdkdigital.jearchaeology.jei.SniffRecipeCategory;
import cy.jdkdigital.jearchaeology.network.PacketHandler;
import cy.jdkdigital.jearchaeology.network.packets.Messages.BrushingDataMessage;
import cy.jdkdigital.jearchaeology.network.packets.Messages.SnifferDataMessage;
import cy.jdkdigital.jearchaeology.recipe.BrushingRecipe;
import cy.jdkdigital.jearchaeology.recipe.SniffRecipe;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.HashMap;
import java.util.Optional;
import java.util.function.Function;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.MinecraftServer;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.crafting.Ingredient;
import net.minecraft.world.level.Level;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.simple.IndexedMessageCodec;
import net.minecraftforge.network.simple.SimpleChannel;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;

/** Exact loaded stock channel. Never starts a player/client or invokes a network handler. */
public final class Pw2JeArchaeologyProbe {
    static final String PREFIX = "OMNI_PW2_JEA ";
    private final StringBuilder report = new StringBuilder();
    private final Map<Integer, ResourceLocation> witnessed = new HashMap<>();

    public static void capture(Path out) throws Exception {
        capture(null, out);
    }

    public static void capture(MinecraftServer server, Path out) throws Exception {
        var probe = new Pw2JeArchaeologyProbe();
        var channel = PacketHandler.channel;
        if (channel == null || !JEArchaeology.SNIFF.isPresent() || !JEArchaeology.BRUSH.isPresent() ||
            JEArchaeology.SNIFF.get().getClass() != SniffRecipe.Serializer.class ||
            JEArchaeology.BRUSH.get().getClass() != BrushingRecipe.Serializer.class)
            throw new AssertionError("missing native JEArchaeology registration");
        probe.samples(channel);
        if (server != null) probe.stock(channel, server);
        Files.writeString(out.resolve("jearchaeology-native.txt"), probe.report, StandardOpenOption.CREATE_NEW);
    }

    private void witness(ItemStack stack) {
        var reg = BuiltInRegistries.f_257033_;
        var forge = (ForgeRegistry<?>) ForgeRegistries.ITEMS;
        var obj = stack.m_41720_();
        var key = reg.m_7981_(obj);
        int id = reg.m_7447_(obj);
        if (stack.m_41619_() || key == null || id < 0 || reg.m_7942_(id) != obj ||
            reg.m_7745_(key) != obj || forge.getID(key) != id || forge.getValue(key) != obj || forge.getValue(id) != obj)
            throw new AssertionError("item authority " + key);
        var earlier = witnessed.putIfAbsent(id, key);
        if (earlier == null) report.append(PREFIX).append("item ").append(id).append(' ').append(key).append('\n');
        else if (!earlier.equals(key)) throw new AssertionError("changed item authority " + key);
    }

    private ItemStack item(String item, int count) {
        var stack = new ItemStack(BuiltInRegistries.f_257033_.m_6612_(new ResourceLocation("minecraft:" + item)).orElseThrow(), count);
        witness(stack);
        return stack;
    }

    private void ingredient(Ingredient ingredient) {
        if (!ingredient.isVanilla()) throw new AssertionError("non-vanilla ingredient");
        for (var stack : ingredient.m_43908_()) witness(stack);
    }

    private void samples(SimpleChannel channel) throws Exception {
        var torchflower = item("torchflower_seeds", 1);
        var pitcher = item("pitcher_pod", 2);
        var pickaxe = item("diamond_pickaxe", 1);
        pickaxe.m_41721_(17);
        var sand = item("suspicious_sand", 1);
        var mixed = Ingredient.m_43927_(torchflower, pitcher, pickaxe);
        var block = Ingredient.m_43927_(sand);
        ingredient(mixed);
        ingredient(block);
        var sniff = new ResourceLocation("jearchaeology:sniffing");
        var brush = new ResourceLocation("jearchaeology:duplicate_brush");
        round(channel, "sniff-empty", new SnifferDataMessage(List.of()), 1);
        round(channel, "brush-empty", new BrushingDataMessage(List.of()), 2);
        round(channel, "sniff-mixed", new SnifferDataMessage(List.of(new SniffRecipe(sniff, mixed, 1.0))), 1);
        round(channel, "brush-duplicate", new BrushingDataMessage(List.of(
            new BrushingRecipe(brush, Ingredient.m_43927_(pickaxe), 1.0, block),
            new BrushingRecipe(brush, Ingredient.m_43927_(pitcher), 1.0, block))), 2);
    }

    private void stock(SimpleChannel channel, MinecraftServer server) throws Exception {
        var over = server.m_129880_(Level.f_46428_);
        var sniffing = SniffRecipeCategory.getAllRecipes(over);
        var brushing = BrushRecipeCategory.getAllRecipes(over);
        if (sniffing.size() != 1 || brushing.isEmpty()) throw new AssertionError("missing native catalogs");
        for (var recipe : sniffing) {
            if (recipe.chance != 1) throw new AssertionError("stock sniffing chance");
            ingredient(recipe.item);
        }
        for (var recipe : brushing) {
            if (recipe.chance != 1) throw new AssertionError("stock brushing chance");
            ingredient(recipe.item);
            ingredient(recipe.brushableBlock);
        }
        round(channel, "sniff-stock", new SnifferDataMessage(sniffing), 1);
        round(channel, "brush-stock", new BrushingDataMessage(brushing), 2);
    }

    private static Object field(Class<?> owner, String name, Object target) throws Exception {
        var f = owner.getDeclaredField(name);
        if (!f.trySetAccessible()) throw new IllegalAccessException(name);
        return f.get(target);
    }

    @SuppressWarnings("unchecked")
    private void round(SimpleChannel channel, String name, Object input, int expectedTag) throws Exception {
        var codec = (IndexedMessageCodec) field(SimpleChannel.class, "indexedCodec", channel);
        Object entry = codec.findMessageType(input);
        if (entry == null || !Optional.of(NetworkDirection.PLAY_TO_CLIENT).equals(field(entry.getClass(), "networkDirection", entry)))
            throw new AssertionError("wrong direction");
        var nativeRead = (Function<FriendlyByteBuf, ?>)((Optional<?>) field(entry.getClass(), "decoder", entry)).orElseThrow();
        var buf = new FriendlyByteBuf(Unpooled.buffer(64, 512 * 1024));
        try {
            channel.encodeMessage(input, buf);
            var initial = ByteBufUtil.getBytes(buf);
            if (buf.readUnsignedByte() != expectedTag) throw new AssertionError("discriminator");
            var read = nativeRead.apply(buf);
            if (read.getClass() != input.getClass() || buf.isReadable()) throw new AssertionError("decode");
            buf.clear();
            channel.encodeMessage(read, buf);
            if (!Arrays.equals(initial, ByteBufUtil.getBytes(buf))) throw new AssertionError("rewrite");
            report.append(PREFIX).append("frame ").append(name).append(' ').append(ByteBufUtil.hexDump(initial)).append('\n');
        } finally { buf.release(); }
    }
}
