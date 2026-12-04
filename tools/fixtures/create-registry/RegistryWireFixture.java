package omniforge.fixture;

import java.io.IOException;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import io.netty.buffer.Unpooled;
import net.minecraft.core.RegistryAccess;
import net.minecraft.core.RegistrySynchronization;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.NbtIo;
import net.minecraft.nbt.NbtOps;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundUpdateRecipesPacket;
import net.minecraft.resources.RegistryOps;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.properties.Property;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.registries.RegistryManager;
import net.minecraftforge.registries.ForgeRegistries;

/** Collects the canonical vanilla login registry NBT from a disposable local server. */
@Mod("omni_registry_wire_fixture")
public final class RegistryWireFixture {
    public RegistryWireFixture() {
        MinecraftForge.EVENT_BUS.addListener(this::afterStart);
    }

    private void afterStart(ServerStartedEvent event) {
        try {
            var metadata = new java.util.ArrayList<String>();
            for (var registry : RegistryManager.ACTIVE.takeSnapshot(false).entrySet()) {
                var key = registry.getKey().toString();
                var values = registry.getValue();
                values.aliases.forEach((from, to) -> metadata.add(key + "\talias\t" + from + "\t" + to));
                values.overrides.forEach((name, owner) -> metadata.add(key + "\toverride\t" + name + "\t" + owner));
                for (int id : values.blocked) metadata.add(key + "\tblocked\t" + id);
            }
            metadata.sort(String::compareTo);
            Files.write(Path.of("omni-forge-registry-metadata.tsv"), metadata, StandardCharsets.UTF_8);
            Files.writeString(Path.of("omni-forge-registry-metadata.ready"), "complete\n");
            if (Boolean.getBoolean("omni.fixture.metadataOnly")) return;
        } catch (IOException ex) {
            throw new IllegalStateException(ex);
        }
        var fresh = new RegistryAccess.ImmutableRegistryAccess(
            RegistrySynchronization.m_257599_(event.getServer().m_247573_())).m_203557_();
        var ops = RegistryOps.m_255058_(NbtOps.f_128958_, RegistryAccess.m_206165_(BuiltInRegistries.f_257047_));
        var tag = RegistrySynchronization.f_244380_.encodeStart(ops, fresh).getOrThrow(false,
            msg -> { throw new IllegalArgumentException(msg); });
        if (!(tag instanceof CompoundTag compound)) throw new IllegalArgumentException("Expected registry NBT compound");
        try {
            NbtIo.m_128955_(compound, new File("omni-wire-registry-fixture.nbt"));
            // Same active registry snapshot used by the Forge login producer.
            // Export only IDs and resource names, not packet/player contents.
            var lines = new java.util.ArrayList<String>();
            for (var registry : RegistryManager.ACTIVE.takeSnapshot(false).entrySet()) {
                for (var row : registry.getValue().ids.object2IntEntrySet()) {
                    lines.add(registry.getKey() + "\t" + row.getIntValue() + "\t" + row.getKey());
                }
            }
            lines.sort(String::compareTo);
            Files.write(Path.of("omni-forge-registry-fixture.tsv"), lines, StandardCharsets.UTF_8);
            var blockStates = new java.util.ArrayList<String>();
            for (var state : Block.f_49791_) {
                var name = ForgeRegistries.BLOCKS.getKey(state.m_60734_());
                var props = new java.util.TreeMap<String, String>();
                state.m_61148_().forEach((property, value) -> props.put(property.m_61708_(), propertyName(property, value)));
                var fields = new java.util.StringJoiner(",");
                props.forEach((key, value) -> fields.add(key + "=" + value));
                blockStates.add(Block.f_49791_.m_7447_(state) + "\t" + name + "\t" + fields);
            }
            Files.write(Path.of("omni-forge-block-states.tsv"), blockStates, StandardCharsets.UTF_8);
            // Real pack recipe packet in a disposable world, without a network
            // login. Keep these raw bytes local; the client never evaluates scripts.
            var content = new FriendlyByteBuf(Unpooled.buffer(65536, 16777216));
            try {
                var packet = new ClientboundUpdateRecipesPacket(event.getServer().m_129894_().m_44051_());
                var recipes = packet.m_133644_();
                content.m_130130_(recipes.size());
                var recipeIndex = new java.util.ArrayList<String>();
                for (var recipe : recipes) {
                    int start = content.writerIndex();
                    ClientboundUpdateRecipesPacket.m_179469_(content, recipe);
                    recipeIndex.add(start + "\t" + content.writerIndex() + "\t"
                        + ForgeRegistries.RECIPE_SERIALIZERS.getKey(recipe.m_7707_()) + "\t" + recipe.m_6423_());
                }
                byte[] payload = new byte[content.readableBytes()];
                content.readBytes(payload);
                Files.write(Path.of("omni-pack-recipe-fixture.bin"), payload);
                Files.write(Path.of("omni-pack-recipe-index.tsv"), recipeIndex, StandardCharsets.UTF_8);
            } finally {
                content.release();
            }
        } catch (IOException ex) {
            throw new IllegalStateException(ex);
        }
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    private static String propertyName(Property property, Comparable value) {
        return property.m_6940_(value);
    }
}
