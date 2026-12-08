package omniforge.fixture;

import io.netty.buffer.Unpooled;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Properties;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.server.MinecraftServer;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.NetworkRegistry;
import net.minecraftforge.network.simple.SimpleChannel;

/** Run once in a disposable stock pack. Never issues a connection, query or reply. */
@Mod("omni_pw2_post_login_probe")
public final class Pw2PostLoginProbe {
    private static final Path OUTPUT = Path.of("pw2-stock-post-frames");

    public Pw2PostLoginProbe() { MinecraftForge.EVENT_BUS.addListener(this::capture); }

    private void capture(ServerStartedEvent event) {
        try {
            Properties p = new Properties();
            try (var input = Files.newInputStream(Path.of("server.properties"))) { p.load(input); }
            if (!"1".equals(System.getenv("OMNI_PW2_POST_CAPTURE")) ||
                !"127.0.0.1".equals(p.getProperty("server-ip")) ||
                !"pw2-post-login-probe".equals(p.getProperty("level-name")) ||
                !"true".equals(p.getProperty("online-mode")) ||
                !"true".equals(p.getProperty("enforce-secure-profile")) ||
                !"true".equals(p.getProperty("white-list")) ||
                !"true".equals(p.getProperty("enforce-whitelist")) ||
                !"false".equals(p.getProperty("enable-rcon")) || Files.exists(OUTPUT)) {
                throw new IllegalStateException("Expected fresh stock loopback fixture");
            }
            var gather = NetworkRegistry.class.getDeclaredMethod("gatherLoginPayloads", NetworkDirection.class, boolean.class);
            if (!gather.trySetAccessible()) throw new IllegalAccessException();
            List<byte[]> configs = new ArrayList<>();
            byte[] catalog = null;
            var requirements = "1".equals(System.getenv("OMNI_PW2_CAPTURE_REQUIREMENTS"))
                ? new Pw2LoginRequirements() : null;
            List<?> queue = (List<?>) gather.invoke(null, NetworkDirection.LOGIN_TO_CLIENT, false);
            for (Object item : queue) {
                if (!(item instanceof NetworkRegistry.LoginPayload payload)) throw new IllegalStateException("Unexpected queue");
                if (requirements != null) requirements.accept(payload);
                var buf = payload.getData();
                String key = payload.getChannelName().toString();
                int length = buf.readableBytes(), start = buf.readerIndex();
                if (key.equals("framework:handshake")) {
                    if (!payload.needsResponse() || configs.size() >= 4 || length < 5 ||
                        length > 32768 || buf.getUnsignedByte(start) != 3) throw new IllegalStateException("Unexpected config frame");
                    byte[] bytes = new byte[length];
                    buf.getBytes(start, bytes);
                    configs.add(bytes);
                } else if (key.equals("backpacked:play")) {
                    if (!payload.needsResponse() || catalog != null || length != 360 ||
                        buf.getUnsignedByte(start) != 28) throw new IllegalStateException("Unexpected catalog frame");
                    catalog = new byte[length];
                    buf.getBytes(start, catalog);
                }
            }
            if (configs.size() != 4 || catalog == null) throw new IllegalStateException("Incomplete fixture");
            var frameworkAck = ack("com.mrcrayfish.framework.network.Network", "getHandshakeChannel", 1);
            var backpackedAck = ack("com.mrcrayfish.backpacked.network.Network", "getPlay", 27);

            Path staged = Files.createTempDirectory(Path.of("."), ".pw2-post-login-");
            try {
                for (int i = 0; i < configs.size(); i++) Files.write(staged.resolve("framework-" + i + ".bin"), configs.get(i));
                Files.write(staged.resolve("backpacked.bin"), catalog);
                Files.writeString(staged.resolve("ack.txt"), HexFormat.of().formatHex(frameworkAck) + "\n" +
                    HexFormat.of().formatHex(backpackedAck) + "\n");
                if (requirements != null) {
                    requirements.write(staged);
                    if ("1".equals(System.getenv("OMNI_PW2_REGISTRY_FRAMES"))) {
                        Pw2LoginRequirements.writeRegistryFrames(queue, staged);
                    }
                }
                if (requirements != null) {
                    sample("backpacked-play", "omniforge.fixture.Pw2BackpackedPlayEncoder", staged);
                    sample("framework-play", "omniforge.fixture.Pw2FrameworkPlayEncoder", staged);
                    sample("exposure-twilight-play", "omniforge.fixture.Pw2ExposureTwilightPlayProbe", staged);
                    if ("1".equals(System.getenv("OMNI_PW2_CHANNEL_INVENTORY"))) {
                        sample("channel-inventory", "omniforge.fixture.Pw2ChannelInventory", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_JEA_NATIVE"))) {
                        sample("jearchaeology-native", "omniforge.fixture.Pw2JeArchaeologyProbe", staged, event.getServer());
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_EASY_MAGIC_NATIVE"))) {
                        sample("easy-magic-native", "omniforge.fixture.Pw2EasyMagicProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_SERENE_SEASONS_NATIVE"))) {
                        sample("serene-seasons-native", "omniforge.fixture.Pw2SereneSeasonsProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_MOONLIGHT_SUPPLEMENTARIES_NATIVE"))) {
                        sample("moonlight-supplementaries-native", "omniforge.fixture.Pw2MoonlightSupplementariesProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_TIER_SORTING_NATIVE"))) {
                        sample("tier-sorting-native", "omniforge.fixture.Pw2TierSortingProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_SIGNPOST_NATIVE"))) {
                        sample("signpost-native", "omniforge.fixture.Pw2SignpostProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_TACZ_DATA_NATIVE"))) {
                        sample("tacz-data-native", "omniforge.fixture.Pw2TaCzDataProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_SUPPLEMENTARIES_DATAPACK_NATIVE"))) {
                        sample("supplementaries-datapack-native", "omniforge.fixture.Pw2SuppDataProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_TACZ_STARTUP_NATIVE"))) {
                        sample("tacz-startup-native", "omniforge.fixture.Pw2TaCzStartupProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_DISENCHANT_NATIVE"))) {
                        sample("disenchanting-native", "omniforge.fixture.Pw2DisenchantingProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_MEZZ_CHUNKS_NATIVE"))) {
                        sample("mezz-chunks-native", "omniforge.fixture.Pw2MezzChunksProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_COMFORTS_NATIVE"))) {
                        sample("comforts-native", "omniforge.fixture.Pw2ComfortsNativeProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_MEZZ_CONFIG_NATIVE"))) {
                        sample("mezz-config-native", "omniforge.fixture.Pw2MezzConfigProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_CONFIGLIB_NATIVE"))) {
                        sample("configlib-native", "omniforge.fixture.Pw2ConfigLibProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_GLITCHCORE_NATIVE"))) {
                        sample("glitchcore-native", "omniforge.fixture.Pw2GlitchCoreProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_WITHER_NATIVE"))) {
                        sample("wither-native", "omniforge.fixture.Pw2WitherProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_BAGUS_PLAY"))) {
                        sample("bagus-play", "omniforge.fixture.Pw2BagusPlayProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_CEI_EDITS"))) {
                        sample("cei-edits", "omniforge.fixture.Pw2CeiEditProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_BAGUS_ITEM_DIALOG"))) {
                        sample("bagus-item-dialog", "omniforge.fixture.Pw2BagusItemDialogProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_FLUID_RELATIONS"))) {
                        sample("forge-fluid-relations", "omniforge.fixture.Pw2FluidRelationsProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_STOCK_SOUND"))) {
                        sample("stock-sound", "omniforge.fixture.Pw2StockSoundProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_FORGE_CONFIG_QUEUE"))) {
                        sample("forge-config-queue", "omniforge.fixture.Pw2ForgeConfigQueueProbe", staged, null, queue);
                        if ("1".equals(System.getenv("OMNI_PW2_QUARRYPLUS_CONFIG_VIEW"))) {
                            sample("quarryplus-config", "omniforge.fixture.Pw2QuarryPlusConfigProbe", staged);
                        }
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_ENCHANTMENT"))) {
                        sample("enchantment", "omniforge.fixture.Pw2EnchantmentProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_ENTITY_TYPE"))) {
                        sample("entity-type", "omniforge.fixture.Pw2EntityTypeProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_LOOTR_CART_NATIVE"))) {
                        sample("lootr-cart-native", "omniforge.fixture.Pw2LootrCartProbe", staged, event.getServer());
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_LOST_AETHER_HOLDERS"))) {
                        sample("lost-aether-holders", "omniforge.fixture.Pw2LostAetherHolders", staged, event.getServer());
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_PLATFORM_VARIANTS_NATIVE"))) {
                        sample("platform-variants-native", "omniforge.fixture.Pw2PlatformVariantsProbe", staged, event.getServer());
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_BOUNTIFUL_BOARD"))) {
                        sample("bountiful-board", "omniforge.fixture.Pw2BountifulBoardProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_DEEP_AETHER_SYNC"))) {
                        sample("deep-aether-sync", "omniforge.fixture.Pw2DeepAetherSync", staged, event.getServer());
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_DISENCHANT_ITEM_OWNERS"))) {
                        sample("disenchant-item-owners", "omniforge.fixture.Pw2DisenchantItemOwners", staged, event.getServer());
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_DISENCHANT_PLACED"))) {
                        sample("disenchant-placed", "omniforge.fixture.Pw2DisenchantPlaced", staged, event.getServer());
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_CREATEADDITION_NATIVE"))) {
                        sample("createaddition-native", "omniforge.fixture.Pw2CreateAdditionNative", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_MOB_EFFECT"))) {
                        sample("mob-effect", "omniforge.fixture.Pw2MobEffectProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_THROWABLE_TYPE"))) {
                        sample("throwable-type", "omniforge.fixture.Pw2ThrowableTypeProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_DWARF_RABBIT_VARIANT"))) {
                        sample("tf-dwarf-rabbit-variant", "omniforge.fixture.Pw2DwarfRabbitVariantProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_ENTITY_DATA_SERIALIZER"))) {
                        sample("entity-data-serializer", "omniforge.fixture.Pw2EntityDataSerializerProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_BLOCK_CATALOG"))) {
                        sample("block-catalog", "omniforge.fixture.Pw2BlockCatalogProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_PARTICLE_TYPE"))) {
                        sample("particle-type", "omniforge.fixture.Pw2ParticleTypeProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_UNDERGARDEN_CRIT"))) {
                        sample("undergarden-crit", "omniforge.fixture.Pw2UndergardenCritProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_TF_TINY_BIRD_VARIANT"))) {
                        sample("tf-tiny-bird-variant", "omniforge.fixture.Pw2TinyBirdVariantProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_PAINTING_VARIANT"))) {
                        sample("painting-variant", "omniforge.fixture.Pw2PaintingVariantProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_AETHER_ADVANCEMENT_SOUND"))) {
                        sample("aether-advancement-sound", "omniforge.fixture.Pw2AetherAdvancementSoundProbe", staged, event.getServer());
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_RECIPE_SERIALIZER"))) {
                        sample("recipe-serializer", "omniforge.fixture.Pw2RecipeSerializerProbe", staged, event.getServer());
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_LRT_MELEE"))) {
                        sample("lrt-melee", "omniforge.fixture.Pw2MeleeTypeFixtures", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_TF_ENFORCEMENT"))) {
                        sample("tf-enforcement", "omniforge.fixture.Pw2TfEnforcementFixtures", staged, event.getServer());
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_AE_KEYS"))) {
                        sample("ae-keys", "omniforge.fixture.Pw2AeKeyFixtures", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_MENU_TYPES"))) {
                        sample("menu-types", "omniforge.fixture.Pw2MenuTypeFixtures", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_AUGMENTS"))) {
                        sample("augments", "omniforge.fixture.Pw2AugmentFixtures", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_BLOCK_ENTITIES"))) {
                        sample("block-entities", "omniforge.fixture.Pw2BlockEntityFixtures", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_ITEM_POTION"))) {
                        sample("item-potion", "omniforge.fixture.Pw2ItemPotionProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_MOB_TYPES"))) {
                        sample("mob-types", "omniforge.fixture.Pw2MobTypesProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_FULL_COMMAND_TREE"))) {
                        sample("stock-command-tree", "omniforge.fixture.Pw2FullCommandTreeProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_FULL_LOGIN"))) {
                        sample("full-login", "omniforge.fixture.Pw2FullLoginProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_REMAINING_COMMANDS"))) {
                        sample("remaining-commands", "omniforge.fixture.Pw2RemainingCommandProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_COMMAND_CATALOG"))) {
                        sample("command-argument-catalog", "omniforge.fixture.Pw2CommandCatalogProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_PHASE_PROOF"))) {
                        writePhaseFrames(queue, staged);
                        sample("command-arguments-vanillabackport", "omniforge.fixture.Pw2CommandArgumentsProbe", staged);
                    }
                    if ("1".equals(System.getenv("OMNI_PW2_LIBRARY_PLAY"))) {
                        sample("blueprint-play", "omniforge.fixture.Pw2BlueprintPlayProbe", staged);
                        sample("geckolib-play", "omniforge.fixture.Pw2GeckoLibPlayProbe", staged);
                    }
                    boolean exposure = "1".equals(System.getenv("OMNI_PW2_EXPOSURE_LENS"));
                    boolean naturalist = "1".equals(System.getenv("OMNI_PW2_NATURALIST"));
                    boolean remaining = "1".equals(System.getenv("OMNI_PW2_REMAINING_DATAPACKS"));
                    if (exposure || naturalist || remaining) {
                        try { Pw2ExposureLensProbe.capture(event.getServer(), staged, exposure, naturalist, remaining); }
                        catch (Exception | LinkageError failure) { sampleFailure(staged, "datapack-nbt", failure); }
                    }
                }
                Files.move(staged, OUTPUT, StandardCopyOption.ATOMIC_MOVE);
            } finally {
                if (Files.exists(staged)) {
                    try (var rows = Files.list(staged)) { for (Path path : rows.toList()) Files.delete(path); }
                    Files.delete(staged);
                }
            }
        } catch (Exception | LinkageError error) {
            // Never print arbitrary mod payload or config text.
            try { Files.writeString(Path.of("pw2-stock-post.failed"), error.getClass().getSimpleName() + "\n"); }
            catch (IOException ignored) { System.err.println("PW2 post-login codec fixture failed"); }
        }
    }

    private static void writePhaseFrames(List<?> queue, Path staged) throws IOException {
        var outputs = new java.util.HashSet<String>();
        for (Object item : queue) {
            if (!(item instanceof NetworkRegistry.LoginPayload payload)) continue;
            var buf = payload.getData();
            int start = buf.readerIndex(), size = buf.readableBytes();
            String file;
            switch (payload.getChannelName().toString()) {
                case "tacz:handshake":
                    if (!payload.needsResponse() || size != 400 || buf.getUnsignedByte(start) != 2) {
                        throw new IllegalStateException("Unexpected TaCZ queue entry");
                    }
                    file = "early-tacz.bin";
                    break;
                case "tacztweaks:handshake":
                    if (payload.needsResponse() || size != 443 || buf.getUnsignedByte(start) != 0) {
                        throw new IllegalStateException("Unexpected TaCZ Tweaks queue entry");
                    }
                    file = "early-tacz-tweaks.bin";
                    break;
                case "fml:handshake":
                    if (size < 1 || buf.getUnsignedByte(start) != 1) continue;
                    if (!payload.needsResponse() || size > 65536) throw new IllegalStateException("Unexpected stock ModList");
                    file = "early-fml-modlist.bin";
                    break;
                default: continue;
            }
            if (!outputs.add(file)) throw new IllegalStateException("Repeated phase sample");
            byte[] bytes = new byte[size];
            buf.getBytes(start, bytes);
            Files.write(staged.resolve(file), bytes);
        }
        if (outputs.size() != 3) throw new IllegalStateException("Incomplete phase samples");
    }

    private static void sample(String prefix, String name, Path staged) throws IOException {
        sample(prefix, name, staged, null);
    }

    private static void sample(String prefix, String name, Path staged, MinecraftServer server) throws IOException {
        sample(prefix, name, staged, server, null);
    }

    private static void sample(String prefix, String name, Path staged, MinecraftServer server, List<?> queue) throws IOException {
        Class<?> type;
        try { type = Class.forName(name); } catch (ClassNotFoundException missing) { return; }
        catch (LinkageError failure) { sampleFailure(staged, prefix, failure); return; }
        // Optional writers are isolated; none may spoil the primary login
        // requirements capture or leave a half-written successful sample.
        Path scratch = Files.createTempDirectory(staged, ".sample-");
        try {
            if (queue != null) {
                type.getDeclaredMethod("capture", List.class, Path.class).invoke(null, queue, scratch);
            } else if (server != null) {
                type.getDeclaredMethod("capture", MinecraftServer.class, Path.class).invoke(null, server, scratch);
            } else {
                type.getDeclaredMethod("capture", Path.class).invoke(null, scratch);
            }
            try (var outputs = Files.list(scratch)) {
                for (var file : outputs.toList()) Files.move(file, staged.resolve(file.getFileName()));
            }
        } catch (Exception | LinkageError failure) {
            sampleFailure(staged, prefix, failure);
        } finally {
            try (var outputs = Files.list(scratch)) { for (var file : outputs.toList()) Files.delete(file); }
            Files.delete(scratch);
        }
    }

    private static void sampleFailure(Path target, String label, Throwable error) throws IOException {
        Throwable cause = error;
        for (int i = 0; i < 6 && cause.getCause() != null; i++) cause = cause.getCause();
        if (cause instanceof VirtualMachineError fatal) throw fatal;
        if (cause instanceof ThreadDeath fatal) throw fatal;
        String where = "";
        for (var element : cause.getStackTrace()) {
            if (element.getClassName().startsWith("omniforge.fixture.")) {
                where = " " + element.getClassName() + ":" + element.getLineNumber();
                break;
            }
        }
        Files.writeString(target.resolve(label + ".failed"), cause.getClass().getSimpleName() + where + "\n");
    }

    private static byte[] ack(String networkClass, String getter, int expected) throws Exception {
        Object network = Class.forName(networkClass).getMethod(getter).invoke(null);
        var field = Class.forName("com.mrcrayfish.framework.platform.network.ForgeNetwork").getDeclaredField("channel");
        if (!field.trySetAccessible()) throw new IllegalAccessException();
        SimpleChannel channel = (SimpleChannel) field.get(network);
        Object message = Class.forName("com.mrcrayfish.framework.api.network.message.HandshakeMessage$Acknowledge")
            .getConstructor().newInstance();
        FriendlyByteBuf out = new FriendlyByteBuf(Unpooled.buffer(8, 8));
        try {
            channel.encodeMessage(message, out);
            if (out.readableBytes() != 1 || out.getUnsignedByte(out.readerIndex()) != expected)
                throw new IllegalStateException("Unexpected ACK encoder");
            return new byte[] { out.getByte(out.readerIndex()) };
        } finally { out.release(); }
    }
}
