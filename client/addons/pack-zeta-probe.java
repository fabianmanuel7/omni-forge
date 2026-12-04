package omni.zetadiag;

import java.lang.reflect.Method;
import java.util.BitSet;
import java.util.HexFormat;
import java.util.List;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;
import org.violetmoon.zeta.config.SyncedFlagHandler;
import org.violetmoon.zeta.mod.ZetaMod;
import org.violetmoon.zeta.network.message.*;

@Mod("omnizetadiag")
public final class PackZetaDiag {
    public PackZetaDiag() {
        MinecraftForge.EVENT_BUS.addListener(this::audit);
    }

    private static Object field(Class<?> owner, Object instance, String name) throws Exception {
        var value = owner.getDeclaredField(name);
        value.setAccessible(true);
        return value.get(instance);
    }

    private static void emit(Object codec, Method build, String label, Object packet) throws Exception {
        var out = new FriendlyByteBuf(Unpooled.buffer());
        try {
            build.invoke(codec, packet, out);
            byte[] bytes = new byte[out.readableBytes()];
            out.readBytes(bytes);
            System.out.println("OMNI_ZETA_PACKET " + label + " " + HexFormat.of().formatHex(bytes));
        } finally {
            out.release();
        }
    }

    private void audit(ServerStartedEvent event) {
        try {
            var handler = ZetaMod.ZETA.network;
            var channel = field(handler.getClass(), handler, "channel");
            var codec = field(channel.getClass(), channel, "indexedCodec");
            var build = codec.getClass().getMethod("build", Object.class, FriendlyByteBuf.class);
            var names = (List<?>) field(SyncedFlagHandler.class, null, "sortedFlags");
            var actual = SyncedFlagHandler.compileFlagInfo();
            for (int i = 0; i < names.size(); ++i) {
                System.out.printf("OMNI_ZETA_FLAG %s %b%n", names.get(i), actual.get(i));
            }
            emit(codec, build, "live_login_s2c", new S2CLoginFlag());
            emit(codec, build, "live_login_c2s", new C2SLoginFlag());
            emit(codec, build, "live_play_s2c", S2CUpdateFlag.createPacket());
            emit(codec, build, "live_play_c2s", C2SUpdateFlag.createPacket());
            var login = new S2CLoginFlag();
            login.expectedHash = -137;
            login.expectedLength = 130;
            login.flags = new BitSet();
            login.flags.set(0);
            login.flags.set(63);
            login.flags.set(65);
            login.flags.set(129);
            emit(codec, build, "bitset", login);
            System.out.println("OMNI_ZETA_DONE");
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }
}
