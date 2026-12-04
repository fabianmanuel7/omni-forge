package omniforge.fixture;

import com.anthonyhilyard.questplaques.network.Protocol;
import com.anthonyhilyard.questplaques.network.QuestCompletedMessage;
import com.anthonyhilyard.questplaques.network.QuestCompletedMessage.QuestMod;
import net.minecraft.server.level.ServerPlayer;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.entity.player.PlayerEvent;
import net.minecraftforge.fml.IExtensionPoint;
import net.minecraftforge.fml.ModLoadingContext;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.network.NetworkConstants;
import net.minecraftforge.network.PacketDistributor;

/** Local test fixture: invokes the exact QuestPlaques sender and codec. */
@Mod("omni_quest_wire_fixture")
public final class QuestWireFixture {
    public QuestWireFixture() {
        ModLoadingContext.get().registerExtensionPoint(IExtensionPoint.DisplayTest.class,
            () -> new IExtensionPoint.DisplayTest(() -> NetworkConstants.IGNORESERVERONLY,
                (remote, isServer) -> true));
        MinecraftForge.EVENT_BUS.addListener(this::afterLogin);
    }

    private void afterLogin(PlayerEvent.PlayerLoggedInEvent event) {
        if (!(event.getEntity() instanceof ServerPlayer player)) return;
        // The launch script binds this fixture to loopback and creates a throwaway world.
        if (!"QuestWireFixture".equals(player.m_36316_().getName())) return;
        Protocol.CHANNEL.send(PacketDistributor.PLAYER.with(() -> player),
            new QuestCompletedMessage(QuestMod.FTB_QUESTS, 918993727641223111L));
        Protocol.CHANNEL.send(PacketDistributor.PLAYER.with(() -> player),
            new QuestCompletedMessage(QuestMod.CUSTOM_QUESTS, Long.MIN_VALUE));
    }
}
