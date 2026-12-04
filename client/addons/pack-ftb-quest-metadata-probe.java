import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import dev.ftb.mods.ftblibrary.icon.Color4I;
import dev.ftb.mods.ftblibrary.icon.Icon;
import dev.ftb.mods.ftbquests.quest.*;
import dev.ftb.mods.ftbquests.quest.loot.*;
import dev.ftb.mods.ftbquests.quest.reward.XPReward;
import dev.ftb.mods.ftbquests.quest.reward.RewardTypes;
import dev.ftb.mods.ftbquests.quest.task.TaskTypes;
import dev.architectury.utils.Env;
import net.minecraft.SharedConstants;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.entity.player.Player;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;

/** Original FTB Quests full graph writer for metadata absent in the pack sample. */
final class PackFtbQuestMetadataProbe {
    public static void main(String[] args) throws Exception {
        SharedConstants.m_142977_();
        Bootstrap.m_135870_();
        var file = new ProbeFile();
        var group = file.getChapterGroups().get(0);
        var chapter = new Chapter(0x101, file, group, "metadata_fixture");
        chapter.setRawTitle("Metadata fixture");
        group.addChapter(chapter);

        var quest = new Quest(0x7edcba9876543210L, chapter);
        quest.setRawTitle("Link target");
        chapter.addQuest(quest);
        chapter.setAutofocus(0x7edcba9876543210L);

        var image = new ChapterImage(chapter);
        image.setPosition(-1.25, 3.5);
        image.setImage(Icon.getIcon("minecraft:textures/item/apple.png"));
        set(image, "width", 2.5);
        set(image, "height", 1.75);
        set(image, "rotation", 11.25);
        set(image, "color", Color4I.rgb(0x2a4c6e));
        set(image, "alpha", 177);
        set(image, "order", -2);
        set(image, "hover", List.of("Metadata only", "Probe →"));
        set(image, "click", "https://example.invalid/metadata");
        set(image, "editorsOnly", true);
        set(image, "alignToCorner", true);
        set(image, "dependency", quest);
        chapter.addImage(image);

        var link = new QuestLink(0x102, chapter, 0x7edcba9876543210L);
        link.setPosition(3.25, -2.5);
        link.setRawTitle("Across chapters");
        set(link, "shape", "hexagon");
        set(link, "size", 1.75);
        chapter.addQuestLink(link);

        var table = new RewardTable(0x103, file, "probe_rewards");
        table.setRawTitle("Weighted reward probe");
        set(table, "emptyWeight", .125f);
        set(table, "lootSize", 3);
        set(table, "hideTooltip", true);
        set(table, "useTitle", true);
        table.addReward(new WeightedReward(new XPReward(0, quest, 27), 1.75f));
        table.addReward(new WeightedReward(new XPReward(0, quest, 10), .375f));
        var crate = new LootCrate(table, false);
        set(crate, "stringID", "fixture_crate");
        set(crate, "itemName", "Parcel");
        set(crate, "color", Color4I.rgb(0xccaa44));
        set(crate, "glow", true);
        var drops = new EntityWeight();
        drops.passive = 1;
        drops.monster = 9;
        drops.boss = 41;
        set(crate, "drops", drops);
        set(table, "lootCrate", crate);
        set(table, "lootTableId", new ResourceLocation("minecraft", "chests/simple_dungeon"));
        file.addRewardTable(table);

        var out = new FriendlyByteBuf(Unpooled.buffer());
        var second = new FriendlyByteBuf(Unpooled.buffer());
        try {
            file.writeNetDataFull(out);
            var first = bytes(out);
            var decoded = new ProbeFile();
            decoded.readNetDataFull(out);
            if (out.isReadable()) throw new IllegalStateException("Original FTB reader left bytes");
            decoded.writeNetDataFull(second);
            if (!Arrays.equals(first, bytes(second))) throw new IllegalStateException("Original FTB graph changed on roundtrip");
            System.out.println("METADATA_HEX " + HexFormat.of().formatHex(first));
        } finally { second.release(); out.release(); }
    }

    private static final class ProbeFile extends BaseQuestFile {
        ProbeFile() {
            int number = 0;
            for (var type : TaskTypes.TYPES.values()) {
                type.internalId = number++;
                taskTypeIds.put(type.internalId, type);
            }
            number = 0;
            for (var type : RewardTypes.TYPES.values()) {
                type.intId = number++;
                rewardTypeIds.put(type.intId, type);
            }
        }
        public Env getSide() { return Env.SERVER; }
        public void deleteObject(long id) { throw new UnsupportedOperationException("fixture is read-only"); }
        public boolean isPlayerOnTeam(Player player, TeamData team) { return false; }
    }

    private static byte[] bytes(FriendlyByteBuf buf) {
        var bytes = new byte[buf.readableBytes()];
        buf.getBytes(buf.readerIndex(), bytes);
        return bytes;
    }

    private static void set(Object obj, String name, Object value) throws Exception {
        Class<?> type = obj.getClass();
        while (type != null) {
            try {
                var field = type.getDeclaredField(name);
                field.setAccessible(true);
                field.set(obj, value);
                return;
            } catch (NoSuchFieldException e) {
                type = type.getSuperclass();
            }
        }
        throw new NoSuchFieldException(name);
    }
}
