package omni.waystonesdiag;

import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.entity.player.PlayerEvent;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.registries.RegistryManager;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.ResourceKey;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundUpdateRecipesPacket;
import net.minecraft.server.level.ServerPlayer;
import io.netty.buffer.Unpooled;
import net.blay09.mods.balm.api.Balm;
import net.blay09.mods.balm.api.config.Synced;
import net.blay09.mods.balm.api.network.ConfigReflection;
import net.blay09.mods.balm.api.network.ClientboundConfigPacket;
import net.blay09.mods.balm.forge.network.NetworkChannels;
import net.blay09.mods.waystones.api.WaystoneOrigin;
import net.blay09.mods.waystones.config.WaystonesConfigData;
import net.blay09.mods.waystones.core.Waystone;
import net.blay09.mods.waystones.network.message.*;
import net.blay09.mods.waystones.recipe.WarpPlateRecipe;

@Mod("omniwaystonesdiag")
public final class WaystonesDiag {
    public WaystonesDiag() {
        MinecraftForge.EVENT_BUS.addListener(this::audit);
        MinecraftForge.EVENT_BUS.addListener(this::sendFixture);
    }
    private static void schema(Class<?> root, boolean forced, String prefix) {
        var fields = new ArrayList<Field>(forced ? Arrays.asList(root.getFields()) : ConfigReflection.getSyncedFields(root));
        fields.sort(Comparator.comparing(Field::getName));
        for (var field : fields) {
            var type = field.getType();
            var key = prefix + field.getName();
            if (type.isPrimitive() || type.equals(String.class) || type.isEnum()) {
                System.out.println("OMNI_WAYSTONES_FIELD " + key + " " + type.getSimpleName()
                    + (type.isEnum() ? " " + Arrays.toString(type.getEnumConstants()) : ""));
            } else {
                schema(type, field.isAnnotationPresent(Synced.class), key + ".");
            }
        }
    }
    private static void emit(Object codec, java.lang.reflect.Method build, String name, Object packet) throws Exception {
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            build.invoke(codec, packet, buf);
            var bytes = new byte[buf.readableBytes()];
            buf.readBytes(bytes);
            System.out.println((name.startsWith("balm-") ? "OMNI_WAYSTONES_BALM_SAMPLE " : "OMNI_WAYSTONES_SAMPLE ") +
                name + " " + HexFormat.of().formatHex(bytes));
        } finally { buf.release(); }
    }
    private static Waystone fixtureStone() {
        var stone = new Waystone(new ResourceLocation("waystones", "waystone"), UUID.fromString("12345678-1234-5678-9abc-0123456789ab"),
            ResourceKey.m_135785_(Registries.f_256858_, new ResourceLocation("minecraft", "overworld")),
            new BlockPos(-345, -60, 12455), WaystoneOrigin.VILLAGE, null);
        stone.setName("Omni café");
        stone.setGlobal(true);
        return stone;
    }
    private void sendFixture(PlayerEvent.PlayerLoggedInEvent event) {
        if (!Boolean.getBoolean("omni.waystones.loopbackEvents") ||
                !(event.getEntity() instanceof ServerPlayer player) ||
                !"WaystonesLocal".equals(player.m_36316_().getName())) return;
        var stone = fixtureStone();
        var network = Balm.getNetworking();
        network.sendTo(player, new UpdateWaystoneMessage(stone));
        network.sendTo(player, new KnownWaystonesMessage(stone.getWaystoneType(), List.of(stone)));
        network.sendTo(player, new TeleportEffectMessage(stone.getPos()));
        network.sendTo(player, new PlayerWaystoneCooldownsMessage(123456789012345L, 789));
        network.sendTo(player, new SyncWaystonesConfigMessage(new WaystonesConfigData()));
        System.out.println("OMNI_WAYSTONES_DELIVERED 5");
    }
    private void audit(ServerStartedEvent event) {
        try {
            var channel = NetworkChannels.get("waystones");
            var field = channel.getClass().getDeclaredField("indexedCodec");
            field.setAccessible(true);
            var codec = field.get(channel);
            var build = codec.getClass().getMethod("build", Object.class, FriendlyByteBuf.class);
            var stone = fixtureStone();
            emit(codec, build, "update", new UpdateWaystoneMessage(stone));
            emit(codec, build, "known", new KnownWaystonesMessage(stone.getWaystoneType(), List.of(stone)));
            emit(codec, build, "effect", new TeleportEffectMessage(stone.getPos()));
            emit(codec, build, "cooldowns", new PlayerWaystoneCooldownsMessage(123456789012345L, 789));
            emit(codec, build, "config", new SyncWaystonesConfigMessage(new WaystonesConfigData()));
            schema(WaystonesConfigData.class, false, "");
            var balmChannel = NetworkChannels.get("balm");
            var balmCodec = field.get(balmChannel);
            for (var definition : Balm.getConfig().getSchemas()) {
                var requiredFields = definition.rootProperties().stream()
                    .filter(p -> p.synced()).toList();
                if (requiredFields.isEmpty() && definition.categories().stream()
                        .flatMap(category -> category.properties().stream()).noneMatch(p -> p.synced())) continue;
                for (var prop : requiredFields) System.out.println("OMNI_WAYSTONES_BALM_FIELD " +
                    definition.identifier() + " root " + prop.name() + " " + prop.type().getSimpleName());
                for (var category : definition.categories()) {
                    for (var prop : category.properties()) if (prop.synced()) System.out.println(
                        "OMNI_WAYSTONES_BALM_FIELD " + definition.identifier() + " " + category.name() + " " +
                        prop.name() + " " + prop.type().getSimpleName());
                }
                emit(balmCodec, build, "balm-config", new ClientboundConfigPacket(definition,
                    Balm.getConfig().getActiveConfig(definition)));
            }
            var recipes = event.getServer().m_129894_().m_44051_().stream()
                .filter(recipe -> recipe instanceof WarpPlateRecipe)
                .sorted(Comparator.comparing(recipe -> recipe.m_6423_().toString()))
                .toList();
            if (recipes.size() != 2) throw new IllegalStateException("Expected exactly two shipped warp plate recipes");
            var recipeBuf = new FriendlyByteBuf(Unpooled.buffer());
            try {
                new ClientboundUpdateRecipesPacket(recipes).m_5779_(recipeBuf);
                var recipeBytes = new byte[recipeBuf.readableBytes()];
                recipeBuf.readBytes(recipeBytes);
                System.out.println("OMNI_WAYSTONES_RECIPE_SAMPLE " + HexFormat.of().formatHex(recipeBytes));
            } finally { recipeBuf.release(); }
            for (var registry : RegistryManager.ACTIVE.takeSnapshot(false).entrySet()) {
                var own = registry.getValue().ids.keySet().stream()
                    .map(Object::toString).filter(name -> name.startsWith("waystones:") || name.startsWith("balm:"))
                    .sorted().toList();
                if (!own.isEmpty()) System.out.println("OMNI_WAYSTONES_REGISTRY " + registry.getKey() + " " + own);
            }
            System.out.println("OMNI_WAYSTONES_FINISHED");
        } catch (Exception err) { err.printStackTrace(); }
    }
}
