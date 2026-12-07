package omniforge.fixture;

import io.netty.buffer.Unpooled;
import java.util.HexFormat;
import net.mcreator.unearthedjourney.UnearthedJourneyMod;
import net.mcreator.unearthedjourney.network.UnearthedJourneyModVariables.MapVariables;
import net.mcreator.unearthedjourney.network.UnearthedJourneyModVariables.WorldVariables;
import net.mcreator.unearthedjourney.network.UnearthedJourneyModVariables.SavedDataSyncMessage;
import net.mcreator.unearthedjourney.network.UnearthedJourneyModVariables.PlayerVariables;
import net.mcreator.unearthedjourney.network.UnearthedJourneyModVariables.PlayerVariablesSyncMessage;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;

/** Compile as Pw2UnearthedEncoder.java; use only in fresh stock PW2 lab copies. */
@Mod("omni_pw2_unearthed_codec_probe")
public final class Pw2UnearthedEncoder {
    public Pw2UnearthedEncoder() {
        MinecraftForge.EVENT_BUS.addListener(this::onStarted);
    }

    private void onStarted(ServerStartedEvent event) {
        var map = new MapVariables();
        for (boolean value : new boolean[] {false, true}) {
            map.GreenFlameVar = value;
            emit("map-" + value, new SavedDataSyncMessage(0, map));
        }
        emit("world", new SavedDataSyncMessage(1, new WorldVariables()));
        var player = new PlayerVariables();
        emit("player-default", new PlayerVariablesSyncMessage(player));
        player.eggspawner = false;
        player.sit = true;
        emit("player-alternate", new PlayerVariablesSyncMessage(player));
    }

    private static void emit(String label, Object message) {
        var b = new FriendlyByteBuf(Unpooled.buffer());
        try {
            // Use the actual Forge channel including its runtime discriminator.
            // No packet distribution, login, or modification of any mod state.
            UnearthedJourneyMod.PACKET_HANDLER.encodeMessage(message, b);
            int id = b.getUnsignedByte(b.readerIndex());
            byte[] bytes = new byte[b.readableBytes()];
            b.readBytes(bytes);
            System.out.println("OMNI_PW2_UNEARTHED " + label + " " + id + " " + HexFormat.of().formatHex(bytes));
        } finally {
            b.release();
        }
    }
}
