import io.ejekta.kambrik.bridge.KambrikSharedApiForge.ForgeClientMsgWrapper;
import io.ejekta.bountiful.content.messages.ClipboardCopy;
import io.ejekta.kambrik.message.ClientNetworkLink;
import io.ejekta.kambrik.message.INetworkLink;
import io.netty.buffer.Unpooled;
import java.util.Arrays;
import java.util.HexFormat;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;

/** Exact original mod wrapper + generated kotlinx reader/writer, with no login/world/network. */
class Pw2BountifulClipboardProbe {
    public static void main(String[] args) {
        var link = new ClientNetworkLink<ClipboardCopy>(new ResourceLocation("bountiful", "clipboard_copy"),
            kotlin.jvm.JvmClassMappingKt.getKotlinClass(ClipboardCopy.class), ClipboardCopy.Companion.serializer(),
            INetworkLink.Companion.getDefaultJson());
        var codec = new ForgeClientMsgWrapper<ClipboardCopy>(link);
        for (var msg : new String[] {"example:objective", "", "á雪🦕\n\"\\", "pre\u0000post"}) {
            var buf = new FriendlyByteBuf(Unpooled.buffer());
            try {
                buf.writeByte(1); // Native registration: stock PW2 native packet table.
                codec.writer(new ClipboardCopy(msg), buf);
                var bytes = new byte[buf.readableBytes()];
                buf.getBytes(0, bytes);
                if (buf.readUnsignedByte() != 1) throw new AssertionError("missing tag");
                var received = codec.reader(buf);
                if (!msg.equals(received.getText()) || buf.isReadable()) throw new AssertionError("original reader");
                buf.clear().writeByte(1);
                codec.writer(received, buf);
                var second = new byte[buf.readableBytes()];
                buf.readBytes(second);
                if (!Arrays.equals(bytes, second)) throw new AssertionError("second writer");
                System.out.println("OMNI_PW2_BOUNTIFUL " + msg.length() + " " + HexFormat.of().formatHex(bytes));
            } finally {
                buf.release();
            }
        }
    }
}
