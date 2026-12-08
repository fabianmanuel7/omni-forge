package omniforge.fixture;

import io.ejekta.bountiful.content.messages.OnBountyComplete;
import io.ejekta.kambrik.Kambrik;
import io.ejekta.kambrik.bridge.KambridgeKt;
import io.ejekta.kambrik.bridge.KambrikSharedApiForge;
import io.ejekta.kambrik.bridge.KambrikSharedApiForge.ForgeClientMsgWrapper;
import io.ejekta.kambrik.message.ClientNetworkLink;
import io.ejekta.kambrik.message.INetworkLink;
import io.netty.buffer.Unpooled;
import java.util.Arrays;
import java.util.HexFormat;
import kotlin.jvm.JvmClassMappingKt;
import net.minecraft.SharedConstants;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.Bootstrap;
import net.minecraft.sounds.SoundEvents;
import net.minecraftforge.network.simple.SimpleChannel;

/** Local-only codec fixture; never calls the network handler or sends a packet. */
public final class Pw2BountifulAlertProbe {
    private static final java.io.PrintStream OUTPUT = System.out;
    private static ResourceLocation id() { return new ResourceLocation("bountiful", "play_sound_on_client"); }

    /** In the full lab, use the stock registered link AND SimpleChannel writer, including the discriminator. */
    @SuppressWarnings("unchecked")
    public static void captureLoaded() {
        var link = (ClientNetworkLink<OnBountyComplete>) Kambrik.INSTANCE.getMessage().getClientLinks()
            .get(JvmClassMappingKt.getKotlinClass(OnBountyComplete.class));
        if (link == null || !id().equals(link.getId())) throw new AssertionError("missing original link");
        var channel = ((KambrikSharedApiForge) KambridgeKt.getKambridge()).getChannelMap().get(link);
        if (channel == null) throw new AssertionError("missing original channel");
        capture(link, channel);
    }

    public static void main(String[] args) {
        SharedConstants.m_142977_();
        Bootstrap.m_135870_();
        capture(new ClientNetworkLink<OnBountyComplete>(id(), JvmClassMappingKt.getKotlinClass(OnBountyComplete.class),
            OnBountyComplete.Companion.serializer(), INetworkLink.Companion.getDefaultJson()), null);
    }

    private static void capture(ClientNetworkLink<OnBountyComplete> link, SimpleChannel channel) {
        var codec = new ForgeClientMsgWrapper<OnBountyComplete>(link);
        for (String label : new String[] {"completion", "different-sound", "different-volume", "different-pitch"}) {
            var sound = label.equals("different-sound") ? BuiltInRegistries.f_256894_.m_7745_(new ResourceLocation("minecraft", "entity.cat.purr")) : SoundEvents.f_11871_;
            if (sound == null) throw new AssertionError("missing sound");
            var msg = new OnBountyComplete(sound, label.equals("different-volume") ? 0.5f : 1.0f, label.equals("different-pitch") ? 1.5f : 1.0f);
            var buf = new FriendlyByteBuf(Unpooled.buffer());
            try {
                if (channel == null) { buf.writeByte(1); codec.writer(msg, buf); }
                else channel.encodeMessage(msg, buf);
                byte[] before = new byte[buf.readableBytes()];
                buf.getBytes(buf.readerIndex(), before);
                if (buf.readUnsignedByte() != 1) throw new AssertionError("wrong discriminator");
                var decoded = codec.reader(buf);
                if (buf.isReadable()) throw new AssertionError("trailing bytes");
                buf.clear().writeByte(1);
                codec.writer(decoded, buf);
                byte[] after = new byte[buf.readableBytes()];
                buf.readBytes(after);
                if (!Arrays.equals(before, after)) throw new AssertionError("native round trip differs");
                OUTPUT.println("OMNI_PW2_BOUNTIFUL_ALERT " + label + " " + HexFormat.of().formatHex(before));
            } finally { buf.release(); }
        }
    }
}
