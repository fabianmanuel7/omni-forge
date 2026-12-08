import java.util.Arrays;
import java.util.HexFormat;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import vazkii.patchouli.forge.network.ForgeMessageOpenBookGui;
import vazkii.patchouli.forge.network.ForgeMessageReloadBookContents;

class Pw2PatchouliProbe {
    static FriendlyByteBuf buf() { return new FriendlyByteBuf(Unpooled.buffer()); }
    static byte[] bytes(FriendlyByteBuf b) { byte[] a = new byte[b.readableBytes()]; b.getBytes(b.readerIndex(), a); return a; }
    static void output(String label, FriendlyByteBuf one, FriendlyByteBuf two, byte[] written) {
        if (one.isReadable() || !Arrays.equals(written, bytes(two))) throw new AssertionError("reader/writer mismatch");
        System.out.println("OMNI_PW2_CODEC " + label + (written.length == 0 ? "" : " " + HexFormat.of().formatHex(written)));
        one.release(); two.release();
    }
    static void open(String label, String entry, int page) {
        FriendlyByteBuf one = buf(), two = buf();
        new ForgeMessageOpenBookGui(new ResourceLocation("unusual_prehistory:paleopedia"),
            entry == null ? null : new ResourceLocation(entry), page).encode(one);
        byte[] written = bytes(one); ForgeMessageOpenBookGui.decode(one).encode(two);
        output(label, one, two, written);
    }
    public static void main(String[] args) {
        open("index", null, 0);
        open("entry", "unusual_prehistory:features/miscellaneous/incubation", 2);
        open("negative", "unusual_prehistory:creative/unlock_all_advancements", -1);
        FriendlyByteBuf one = buf(), two = buf();
        new ForgeMessageReloadBookContents().encode(one); byte[] written = bytes(one);
        ForgeMessageReloadBookContents.decode(one).encode(two); output("reload", one, two, written);
    }
}
