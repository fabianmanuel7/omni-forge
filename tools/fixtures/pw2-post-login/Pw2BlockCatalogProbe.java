package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.HexFormat;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundBlockUpdatePacket;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;

import static java.nio.charset.StandardCharsets.US_ASCII;

/** Exact registered blocks and detached BlockUpdate packets. Never reads a level, creates a chunk, or changes a block. */
final class Pw2BlockCatalogProbe {
    private static final int BLOCKS = 14696, STATES = 1073665;
    private static final String RUN_SHA256 = "5414cf0fdda5132a06be8fa04910560514ead28a6c83229ce4574b12775f4df3";
    private static final ResourceLocation AIR = new ResourceLocation("minecraft", "air");
    private static final ResourceLocation STAIRS = new ResourceLocation("minecraft", "oak_stairs");
    private static final ResourceLocation VAULT = new ResourceLocation("create", "item_vault");
    private static final ResourceLocation LEGACY = new ResourceLocation("farmersdelight", "basket");
    private static final ResourceLocation BASKET = new ResourceLocation("farmersdelight", "bamboo_basket");
    private static final BlockPos POSITION = new BlockPos(-18, 64, 21);

    static void capture(Path out) throws Exception {
        var forge = (ForgeRegistry<Block>) ForgeRegistries.BLOCKS;
        var builtin = BuiltInRegistries.f_256975_;
        var snap = forge.makeSnapshot();
        var keys = builtin.m_6566_();
        check(forge.getRegistryName().toString().equals("minecraft:block")
            && keys.size() == BLOCKS && keys.equals(forge.getKeys()) && keys.equals(snap.ids.keySet()), "registry census");
        check(!keys.contains(LEGACY) && snap.aliases.size() == 1 && BASKET.equals(snap.aliases.get(LEGACY))
            && snap.overrides.isEmpty() && snap.blocked.isEmpty(), "alias/remap metadata");
        var authority = new StringBuilder(512 * 1024);
        int blockId = 0;
        for (var key : keys.stream().sorted(Comparator.comparingInt(snap.ids::getInt)).toList()) {
            int id = snap.ids.getInt(key);
            var obj = forge.getValue(key);
            check(id == blockId++ && obj != null && forge.getID(key) == id && forge.getID(obj) == id
                && forge.getValue(id) == obj && key.equals(forge.getKey(obj)) && builtin.m_7745_(key) == obj
                && builtin.m_7942_(id) == obj && builtin.m_7447_(obj) == id && key.equals(builtin.m_7981_(obj)), "registry bijection");
            authority.append(id).append('\t').append(key).append('\n');
        }
        var basket = forge.getRaw(LEGACY);
        check(blockId == BLOCKS && forge.getID(AIR) == 0 && basket != null && basket == forge.getRaw(BASKET)
            && forge.getID(LEGACY) == 0 && forge.getID(BASKET) > 0 && BASKET.equals(forge.getKey(basket)), "legacy alias");

        // Hash only state-name run starts, not properties or the millions of state objects.
        var states = Block.f_49791_;
        check(states.m_13562_() == STATES, "state mapper size");
        var runs = MessageDigest.getInstance("SHA-256");
        var visited = new HashSet<ResourceLocation>(BLOCKS);
        Block last = null;
        int stateId = 0;
        for (var state : states) {
            check(states.m_7447_(state) == stateId && states.m_7942_(stateId) == state, "state bijection");
            var block = state.m_60734_();
            if (block != last) {
                var name = forge.getKey(block);
                check(name != null && keys.contains(name) && forge.getRaw(name) == block
                    && builtin.m_7745_(name) == block && (stateId != 0 || AIR.equals(name))
                    && visited.add(name), "unique state-name run");
                runs.update((stateId + "\t" + name + "\n").getBytes(US_ASCII));
                last = block;
            }
            stateId++;
        }
        String runHash = HexFormat.of().formatHex(runs.digest());
        check(stateId == STATES && visited.equals(keys) && runHash.equals(RUN_SHA256), "original state-name atlas");

        var samples = new StringBuilder("file\tblockName\tblockId\tstateId\tx\ty\tz\tbodyBytes\n");
        sample(out, samples, forge, "stairs", STAIRS, forge.getRaw(STAIRS).m_49966_());
        var vault = forge.getRaw(VAULT);
        var vaultStates = vault.m_49965_().m_61056_();
        check(vaultStates.size() >= 2 && vaultStates.get(0) != vaultStates.get(1), "two original Create variants");
        sample(out, samples, forge, "vault-first", VAULT, vaultStates.get(0));
        sample(out, samples, forge, "vault-second", VAULT, vaultStates.get(1));
        sample(out, samples, forge, "basket", BASKET, basket.m_49966_());
        Files.writeString(out.resolve("block-catalog-authority.tsv"), authority, US_ASCII, StandardOpenOption.CREATE_NEW);
        Files.writeString(out.resolve("block-catalog-state-map.tsv"), "stateCount\trunCount\torderedNameRunSha256\n"
            + stateId + "\t" + visited.size() + "\t" + runHash + "\n", US_ASCII, StandardOpenOption.CREATE_NEW);
        Files.writeString(out.resolve("block-catalog-samples.tsv"), samples, US_ASCII, StandardOpenOption.CREATE_NEW);
    }

    private static void sample(Path out, StringBuilder manifest, ForgeRegistry<Block> forge, String slug, ResourceLocation key,
        BlockState state) throws Exception {
        var obj = forge.getRaw(key);
        int blockId = forge.getID(obj);
        int stateId = Block.f_49791_.m_7447_(state);
        check(state.m_60734_() == obj && key.equals(forge.getKey(obj)) && blockId >= 0 && stateId >= 0
            && blockId != stateId && Block.f_49791_.m_7942_(stateId) == state, "distinct original block/state IDs");
        var wire = new FriendlyByteBuf(Unpooled.buffer(16, 32));
        var rewrite = new FriendlyByteBuf(Unpooled.buffer(16, 32));
        try {
            new ClientboundBlockUpdatePacket(POSITION, state).m_5779_(wire);
            byte[] body = ByteBufUtil.getBytes(wire);
            var decoded = new ClientboundBlockUpdatePacket(wire);
            check(!wire.isReadable() && decoded.m_131746_() == state && decoded.m_131749_().equals(POSITION), "original reader");
            decoded.m_5779_(rewrite);
            check(Arrays.equals(body, ByteBufUtil.getBytes(rewrite)) && rewrite.readLong() == POSITION.m_121878_()
                && rewrite.m_130242_() == stateId && !rewrite.isReadable(), "original position/state wire");
            String filename = "block-catalog-" + slug + ".bin";
            Files.write(out.resolve(filename), body, StandardOpenOption.CREATE_NEW);
            manifest.append(filename).append('\t').append(key).append('\t').append(blockId).append('\t')
                .append(stateId).append('\t').append(POSITION.m_123341_()).append('\t')
                .append(POSITION.m_123342_()).append('\t').append(POSITION.m_123343_()).append('\t').append(body.length).append('\n');
        } finally { wire.release(); rewrite.release(); }
    }

    private static void check(boolean condition, String label) {
        if (!condition) throw new IllegalStateException("Unexpected PW2 block catalog " + label);
    }
}
