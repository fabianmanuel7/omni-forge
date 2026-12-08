import io.ejekta.kambrik.bridge.KambrikSharedApiForge.ForgeClientMsgWrapper;
import io.ejekta.kambrik.internal.TestMsg;
import io.ejekta.kambrik.message.ClientNetworkLink;
import io.ejekta.kambrik.message.INetworkLink;
import io.netty.buffer.Unpooled;
import java.util.Arrays;
import java.util.HexFormat;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;

/** Exact original mod wrapper + generated kotlinx reader/writer, with no login/world/network. */
class Pw2KambrikTestProbe {
    public static void main(String[] args) {
        var link = new ClientNetworkLink<TestMsg>(new ResourceLocation("kambrik", "test_msg"),
            kotlin.jvm.JvmClassMappingKt.getKotlinClass(TestMsg.class), TestMsg.Companion.serializer(),
            INetworkLink.Companion.getDefaultJson());
        var codec = new ForgeClientMsgWrapper<TestMsg>(link);
        for (var msg : new String[] {"net send here", "", "á雪🦕\n\"\\", "Visible\u001b[31m\u0000"}) {
            var buf = new FriendlyByteBuf(Unpooled.buffer());
            try {
                buf.writeByte(1); // Native registration: pw2-native-packets-1.tsv.
                codec.writer(new TestMsg(msg), buf);
                var bytes = new byte[buf.readableBytes()];
                buf.getBytes(0, bytes);
                if (buf.readUnsignedByte() != 1) throw new AssertionError("missing tag");
                var received = codec.reader(buf);
                if (!msg.equals(received.getMsg()) || buf.isReadable()) throw new AssertionError("original reader");
                buf.clear().writeByte(1);
                codec.writer(received, buf);
                var second = new byte[buf.readableBytes()];
                buf.readBytes(second);
                if (!Arrays.equals(bytes, second)) throw new AssertionError("second writer");
                System.out.println("OMNI_PW2_KAMBRIK " + msg.length() + " " + HexFormat.of().formatHex(bytes));
            } finally {
                buf.release();
            }
        }
    }
}
