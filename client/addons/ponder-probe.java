package omni.ponderprobe;

import net.createmod.catnip.net.ClientboundConfigPacket;
import net.createmod.catnip.net.ClientboundSimpleActionPacket;
import net.createmod.ponder.net.ForgePonderNetwork;
import net.minecraft.server.level.ServerPlayer;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.entity.player.PlayerEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.network.PacketDistributor;

@Mod("omniponderprobe")
public final class PonderProbe {
    public PonderProbe() {
        MinecraftForge.EVENT_BUS.addListener(this::joined);
    }

    private void joined(PlayerEvent.PlayerLoggedInEvent event) {
        if (!(event.getEntity() instanceof ServerPlayer player)) return;
        var target = PacketDistributor.PLAYER.with(() -> player);
        // Dedicated loopback fixture: original Ponder serializers and channel.
        ForgePonderNetwork.CHANNEL.send(target, new ClientboundSimpleActionPacket("test", "prueba local: café"));
        ForgePonderNetwork.CHANNEL.send(target, new ClientboundSimpleActionPacket("openPonder", "ponder:tags"));
        ForgePonderNetwork.CHANNEL.send(target, new ClientboundConfigPacket("ponder:client.comfyReading", "true"));
        ForgePonderNetwork.CHANNEL.send(target, new ClientboundSimpleActionPacket("reloadPonder", ""));
        ForgePonderNetwork.CHANNEL.send(target, new ClientboundSimpleActionPacket("configScreen", "ponder:client.placementAssist"));
        System.out.println("OMNI_PONDER_SENT_ACTUAL_FORGE_MESSAGES");
    }
}
