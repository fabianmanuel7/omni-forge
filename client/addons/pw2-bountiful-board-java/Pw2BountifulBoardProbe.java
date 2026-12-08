package omniforge.fixture;

import io.ejekta.bountiful.content.messages.SelectBounty;
import io.ejekta.bountiful.content.messages.UpdateBountyCriteriaObjective;
import io.ejekta.kambrik.Kambrik;
import io.ejekta.kambrik.bridge.KambridgeKt;
import io.ejekta.kambrik.bridge.KambrikSharedApiForge;
import io.ejekta.kambrik.bridge.KambrikSharedApiForge.ForgeServerMsgWrapper;
import io.ejekta.kambrik.bridge.KambrikSharedApiForge.ForgeClientMsgWrapper;
import io.ejekta.kambrik.message.ClientNetworkLink;
import io.ejekta.kambrik.message.ServerNetworkLink;
import io.ejekta.kambrik.message.INetworkLink;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.UUID;
import kotlin.jvm.JvmClassMappingKt;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraftforge.network.simple.SimpleChannel;

/** Read original codecs in memory only. Never dispatch, open a GUI, connect or send. */
public final class Pw2BountifulBoardProbe {
    private static final String OWN = UUID.nameUUIDFromBytes("OfflinePlayer:PW2OfflineLab".getBytes(StandardCharsets.UTF_8)).toString();
    private static ResourceLocation id(String p) { return new ResourceLocation("bountiful", p); }
    private static String digest(byte[] b) throws Exception { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(b)); }
    private static String capture(ServerNetworkLink<SelectBounty> select, ClientNetworkLink<UpdateBountyCriteriaObjective> criteria,
                                  SimpleChannel sc, SimpleChannel cc) throws Exception {
        if (!id("select_bounty").equals(select.getId()) || !id("update_bounty_criteria").equals(criteria.getId())) throw new AssertionError("registered channel");
        var server = new ForgeServerMsgWrapper<SelectBounty>(select);
        var client = new ForgeClientMsgWrapper<UpdateBountyCriteriaObjective>(criteria);
        var out = new StringBuilder("kind\tindex\tsecond\tlength\tsha256\n");
        for (int i : new int[]{0,1}) {
            var msg = new SelectBounty(i,OWN); // Only the fixture player's own synthetic selection; in memory.
            var b = new FriendlyByteBuf(Unpooled.buffer());
            try {
                if (sc != null) sc.encodeMessage(msg,b); else { b.writeByte(1); server.writer(msg,b); }
                byte[] bytes = ByteBufUtil.getBytes(b);
                if (b.readUnsignedByte()!=1) throw new AssertionError("selection discriminator");
                var decoded = server.reader(b);
                if (b.isReadable()) throw new AssertionError("selection remainder");
                var index = SelectBounty.class.getDeclaredField("index");
                var own = SelectBounty.class.getDeclaredField("uuidString");
                if (!index.trySetAccessible() || !own.trySetAccessible() || index.getInt(decoded)!=i || !OWN.equals(own.get(decoded))) throw new AssertionError("selection fields");
                b.clear().writeByte(1); server.writer(decoded,b);
                if (!Arrays.equals(bytes,ByteBufUtil.getBytes(b))) throw new AssertionError("selection rewrite");
                out.append("select\t").append(i).append("\t-\t").append(bytes.length).append('\t').append(digest(bytes)).append('\n');
            } finally { b.release(); }
        }
        for (int[] row : new int[][]{{0,0},{8,1},{35,2},{40,0}}) {
            var msg=new UpdateBountyCriteriaObjective(row[0],row[1]);
            var b = new FriendlyByteBuf(Unpooled.buffer());
            try {
                if (cc != null) cc.encodeMessage(msg,b); else { b.writeByte(1); client.writer(msg,b); }
                byte[] bytes=ByteBufUtil.getBytes(b);
                if(b.readUnsignedByte()!=1) throw new AssertionError("criteria discriminator");
                var decoded=client.reader(b);
                if(b.isReadable() || decoded.getSlot()!=row[0] || decoded.getObjIndex()!=row[1]) throw new AssertionError("criteria fields");
                b.clear().writeByte(1); client.writer(decoded,b);
                if(!Arrays.equals(bytes,ByteBufUtil.getBytes(b))) throw new AssertionError("criteria rewrite");
                out.append("criteria\t").append(row[0]).append('\t').append(row[1]).append('\t').append(bytes.length).append('\t').append(digest(bytes)).append('\n');
            } finally { b.release(); }
        }
        return out.toString();
    }
    @SuppressWarnings("unchecked")
    public static void capture(Path out) throws Exception {
        var api = Kambrik.INSTANCE.getMessage();
        var select=(ServerNetworkLink<SelectBounty>)api.getServerLinks().get(JvmClassMappingKt.getKotlinClass(SelectBounty.class));
        var criteria=(ClientNetworkLink<UpdateBountyCriteriaObjective>)api.getClientLinks().get(JvmClassMappingKt.getKotlinClass(UpdateBountyCriteriaObjective.class));
        if(select==null || criteria==null) throw new AssertionError("native link");
        var map=((KambrikSharedApiForge)KambridgeKt.getKambridge()).getChannelMap();
        var sc=map.get(select); var cc=map.get(criteria);
        if(sc==null || cc==null || sc==cc) throw new AssertionError("native channels");
        Files.writeString(out.resolve("bountiful-board.tsv"),capture(select,criteria,sc,cc),StandardOpenOption.CREATE_NEW);
    }
    public static void main(String[] args) throws Exception {
        var format=INetworkLink.Companion.getDefaultJson();
        var select=new ServerNetworkLink<SelectBounty>(id("select_bounty"),JvmClassMappingKt.getKotlinClass(SelectBounty.class),SelectBounty.Companion.serializer(),format);
        var criteria=new ClientNetworkLink<UpdateBountyCriteriaObjective>(id("update_bounty_criteria"),JvmClassMappingKt.getKotlinClass(UpdateBountyCriteriaObjective.class),UpdateBountyCriteriaObjective.Companion.serializer(),format);
        System.out.print(capture(select,criteria,null,null));
    }
}
