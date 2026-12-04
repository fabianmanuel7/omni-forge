import com.mojang.authlib.GameProfile;
import dev.architectury.networking.simple.Message;
import dev.ftb.mods.ftbquests.net.SyncEditorPermissionMessage;
import dev.ftb.mods.ftbteams.api.client.KnownClientPlayer;
import dev.ftb.mods.ftbteams.api.property.TeamProperties;
import dev.ftb.mods.ftbteams.api.property.TeamPropertyType;
import dev.ftb.mods.ftbteams.client.KnownClientPlayerNet;
import dev.ftb.mods.ftbteams.data.ClientTeamManagerImpl;
import dev.ftb.mods.ftbteams.data.TeamMessageImpl;
import dev.ftb.mods.ftbteams.net.SyncMessageHistoryMessage;
import dev.ftb.mods.ftbteams.net.SyncTeamsMessage;
import dev.ftb.mods.ftbteams.net.UpdatePresenceMessage;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.util.List;
import java.util.UUID;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.ResourceLocation;

final class PackFtbStartupEncoder {
    private static void emit(String expectedId, Message message) {
        var output = new FriendlyByteBuf(Unpooled.buffer());
        try {
            // The exact Architectury initializer needs a transformed Forge bus.
            // Prepend the audited literal registration, then use the real FTB writer.
            output.m_130085_(new ResourceLocation(expectedId));
            message.write(output);
            System.out.println(ByteBufUtil.hexDump(output));
        } finally { output.release(); }
    }

    public static void main(String[] args) {
        var teamId = UUID.fromString("00112233-4455-6677-8899-aabbccddeeff");
        var playerId = UUID.fromString("10112233-4455-6677-8899-aabbccddeeff");
        var extra = new CompoundTag();
        extra.m_128405_("fixture", 8);
        var player = new KnownClientPlayer(playerId, "PrivateTest", true, teamId,
                new GameProfile(playerId, "PrivateTest"), extra);
        var seed = new FriendlyByteBuf(Unpooled.buffer());
        try {
            seed.m_130077_(teamId); // Manager.
            seed.m_130130_(1);
            seed.m_130077_(teamId);
            seed.writeBoolean(true);
            seed.m_130077_(playerId);
            seed.m_130130_(1); // PARTY ordinal.
            seed.writeBoolean(false);
            seed.m_130130_(3); // Real metadata writers and actual value encoding.
            TeamPropertyType.write(seed, TeamProperties.DISPLAY_NAME);
            TeamProperties.DISPLAY_NAME.writeValue(seed, "Test Party");
            TeamPropertyType.write(seed, TeamProperties.FREE_TO_JOIN);
            TeamProperties.FREE_TO_JOIN.writeValue(seed, true);
            TeamPropertyType.write(seed, TeamProperties.MAX_MSG_HISTORY_SIZE);
            TeamProperties.MAX_MSG_HISTORY_SIZE.writeValue(seed, 20);
            seed.m_130130_(0); // Keep the offline fixture free of TeamRank client assets.
            seed.m_130079_(extra);
            seed.m_130130_(1);
            KnownClientPlayerNet.write(player, seed);

            var manager = ClientTeamManagerImpl.fromNetwork(seed);
            if (seed.isReadable()) throw new IllegalStateException("Team reader left bytes");
            var team = manager.getTeam(teamId).orElseThrow();
            team.setMessageHistory(List.of(new TeamMessageImpl(playerId, System.currentTimeMillis(), Component.m_237113_("Private Fixture"))));
            emit("ftbteams:sync_teams", new SyncTeamsMessage(manager, team, true));
            emit("ftbteams:sync_message_history", new SyncMessageHistoryMessage(team));
            emit("ftbteams:update_presence", new UpdatePresenceMessage(player));
            emit("ftbquests:sync_editor_permission", new SyncEditorPermissionMessage(false));
        } finally { seed.release(); }
    }
}
