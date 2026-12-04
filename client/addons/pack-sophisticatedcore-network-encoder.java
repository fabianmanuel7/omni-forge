package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.nbt.StringTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.p3pp3rf1y.sophisticatedcore.common.gui.UpgradeSlotChangeResult;
import net.p3pp3rf1y.sophisticatedcore.network.*;
import net.p3pp3rf1y.sophisticatedcore.upgrades.jukebox.PlayDiscMessage;
import net.p3pp3rf1y.sophisticatedcore.upgrades.jukebox.StopDiscPlaybackMessage;

final class PackSophisticatedCoreNetworkEncoder {
    private static byte[] bytes(int id, Consumer<FriendlyByteBuf> writer) {
        var buffer = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buffer.writeByte(id);
            writer.accept(buffer);
            return ByteBufUtil.getBytes(buffer);
        } finally {
            buffer.release();
        }
    }

    private static void emit(int id, Consumer<FriendlyByteBuf> writer) {
        System.out.println("GOLDEN " + ByteBufUtil.hexDump(bytes(id, writer)));
    }

    public static void main(String[] args) {
        SharedConstants.m_142977_();
        Bootstrap.m_135870_();
        var uuid = UUID.fromString("00112233-4455-6677-8899-aabbccddeeff");
        var pos = new BlockPos(-18, -52, 71);
        var tag = new CompoundTag();
        tag.m_128405_("fixture", 249);
        var largeStack = new ItemStack(Items.f_42404_, 300);
        emit(4, out -> SyncSlotStackMessage.encode(new SyncSlotStackMessage(200, 231, -1, ItemStack.f_41583_), out));
        emit(5, out -> SyncRecentCraftedResultsMessage.encode(new SyncRecentCraftedResultsMessage(tag), out));
        emit(6, out -> SyncPlayerSettingsMessage.encode(new SyncPlayerSettingsMessage("settings", tag), out));
        emit(7, out -> PlayDiscMessage.encode(new PlayDiscMessage(uuid, 46, pos), out));
        emit(7, out -> PlayDiscMessage.encode(new PlayDiscMessage(uuid, 46, 983), out));
        emit(8, out -> StopDiscPlaybackMessage.encode(new StopDiscPlaybackMessage(uuid), out));
        emit(10, out -> SyncTemplateSettingsMessage.encode(new SyncTemplateSettingsMessage(Map.of(3, tag), Map.of("fixture", tag)), out));
        emit(11, out -> SyncAdditionalSlotInfoMessage.encode(new SyncAdditionalSlotInfoMessage(
                Set.of(140), Set.of(2), Map.of(140, 128), Set.of(4), Map.of(7, Items.f_42404_)), out));
        emit(12, out -> SyncEmptySlotIconsMessage.encode(new SyncEmptySlotIconsMessage(
                Map.of(new ResourceLocation("minecraft:test"), Set.of(140))), out));
        emit(13, out -> SyncSlotChangeErrorMessage.encode(new SyncSlotChangeErrorMessage(new UpgradeSlotChangeResult.Success()), out));
        emit(13, out -> SyncSlotChangeErrorMessage.encode(new SyncSlotChangeErrorMessage(
                new UpgradeSlotChangeResult.Fail(Component.m_237113_("fixture"), Set.of(1), Set.of(2), Set.of(3))), out));
        emit(14, out -> SyncDatapackSettingsTemplateMessage.encode(new SyncDatapackSettingsTemplateMessage("omni", "test", tag), out));
        emit(16, out -> SyncBlockHighlightsMessage.encode(new SyncBlockHighlightsMessage(Map.of(-8, List.of(List.of(pos))), 38), out));
        emit(0, out -> new PacketSplitter(1048570).splitAndSend(
                bytes(6, inner -> SyncPlayerSettingsMessage.encode(new SyncPlayerSettingsMessage("settings", tag), inner)),
                part -> SplitPacket.encode(new SplitPacket(part), out)));
        try {
            // A bare SRG JAR does not have Forge's runtime FriendlyByteBuf/Item patch methods.
            // When present, prove the real container and high-count stack writer too.
            emit(3, out -> SyncContainerStacksMessage.encode(new SyncContainerStacksMessage(209, 9,
                    List.of(largeStack), ItemStack.f_41583_), out));
            emit(4, out -> SyncSlotStackMessage.encode(new SyncSlotStackMessage(200, 231, 1, largeStack), out));
        } catch (LinkageError expected) {
            System.out.println("UNPATCHED " + expected.getMessage());
        }
        // Synthetic recent-crafting state shaped by the exact serializeScopes codec,
        // emitted using the release's own NBT and #5 message writers.
        var results = new ListTag();
        for (var name : List.of("minecraft:stone_bricks", "minecraft:stone_slab", "minecraft:stone_stairs",
                "minecraft:stone_button", "minecraft:stone_pressure_plate")) results.add(StringTag.m_129297_(name));
        var ingredient = new CompoundTag();
        ingredient.m_128365_("minecraft:stone", results);
        var scopes = new CompoundTag();
        scopes.m_128365_("minecraft:stonecutting", ingredient);
        var scopedResults = new CompoundTag();
        scopedResults.m_128365_("scopes", scopes);
        emit(5, out -> SyncRecentCraftedResultsMessage.encode(new SyncRecentCraftedResultsMessage(scopedResults), out));
        var emptyResults = new CompoundTag();
        emptyResults.m_128365_("scopes", new CompoundTag());
        emit(5, out -> SyncRecentCraftedResultsMessage.encode(new SyncRecentCraftedResultsMessage(emptyResults), out));
        emit(6, out -> SyncPlayerSettingsMessage.encode(new SyncPlayerSettingsMessage("settings", null), out));
        if (args.length != 0) {
            var oversizedTag = new CompoundTag();
            oversizedTag.m_128382_("fixture", new byte[1048560 + 100000]);
            var virtual = bytes(6, out -> SyncPlayerSettingsMessage.encode(new SyncPlayerSettingsMessage("settings", oversizedTag), out));
            var index = new AtomicInteger();
            new PacketSplitter(1048570).splitAndSend(virtual, part -> {
                try {
                    Files.write(Path.of(args[0], "fragment-" + index.getAndIncrement() + ".bin"),
                            bytes(0, out -> SplitPacket.encode(new SplitPacket(part), out)));
                } catch (java.io.IOException fail) { throw new java.io.UncheckedIOException(fail); }
            });
        }
    }
}
