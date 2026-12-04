package omniforge.fixture;

import anvilcore.AnvilcoreMod;
import java.util.Map;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;

/** Read-only codec audit in a fresh local Forge fixture. */
@Mod("omni_anvilcore_fixture")
public final class AnvilcoreCodecProbe {
    public AnvilcoreCodecProbe() {
        MinecraftForge.EVENT_BUS.addListener(this::afterStart);
    }
    private static Object field(Object object, String name) throws Exception {
        var f = object.getClass().getDeclaredField(name);
        f.setAccessible(true);
        return f.get(object);
    }
    private void afterStart(ServerStartedEvent event) {
        try {
            var channel = AnvilcoreMod.PACKET_HANDLER;
            var codec = field(channel, "indexedCodec");
            var ids = (Map<?, ?>)field(codec, "indicies");
            var types = (Map<?, ?>)field(codec, "types");
            if (!ids.isEmpty() || !types.isEmpty()) throw new IllegalStateException("AnvilCore has registered codecs");
            System.out.println("ANVILCORE_CODEC_IDS=0 ANVILCORE_MESSAGE_TYPES=0");
        } catch (Exception e) {
            throw new IllegalStateException("Could not audit the AnvilCore test fixture", e);
        }
    }
}
