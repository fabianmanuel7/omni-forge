package omniforge.fixture;

import com.mrh0.createaddition.network.EnergyNetworkPacket;
import com.mrh0.createaddition.network.ObservePacket;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.Optional;
import java.util.function.*;
import net.minecraft.core.BlockPos;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.network.NetworkEvent;
import net.minecraftforge.network.simple.IndexedMessageCodec;
import net.minecraftforge.network.simple.SimpleChannel;

/** No network dispatch or observer action. Runtime export reads original registered writer;
 * the separate Java process additionally calls the decoded original cache-setter lambda. */
public final class Pw2CreateAdditionNative {
    private interface Write { void accept(Object v, FriendlyByteBuf b); }
    private static byte[] bytes(Object v, Write writer) {
        var buf = new FriendlyByteBuf(Unpooled.buffer(17, 17));
        try { writer.accept(v, buf); return ByteBufUtil.getBytes(buf); }
        finally { buf.release(); }
    }
    private static String vectors(Write writer, boolean originalCache) throws Exception {
        int[][] cases = {
            {0,0,0,0,0}, {1,42,-9,21,37}, {-16,-1,-17,-2,-5},
            {33554431,2047,-33554432,Integer.MIN_VALUE,Integer.MAX_VALUE},
            {-33554432,-2048,33554431,Integer.MAX_VALUE,Integer.MIN_VALUE},
            {9,-64,-10,Integer.MIN_VALUE,0}, {2,3,4,0,Integer.MIN_VALUE},
            {39,75,-206,123456789,123456789}
        };
        var apply = EnergyNetworkPacket.class.getDeclaredMethod("lambda$handle$0",EnergyNetworkPacket.class);
        if (originalCache && !apply.trySetAccessible()) throw new AssertionError("original cache callback");
        var result = new StringBuilder("id\tx\ty\tz\tdemandOrNode\tbuff\tsaturation\thex\n");
        for (var row : cases) {
            var pos = new BlockPos(row[0],row[1],row[2]);
            for (int op = 0; op < 2; ++op) {
                Object msg = op == 0 ? new ObservePacket(pos,row[3]) : new EnergyNetworkPacket(pos,row[3],row[4]);
                byte[] data = bytes(msg,writer);
                var r = new FriendlyByteBuf(Unpooled.wrappedBuffer(data));
                try {
                    if (data.length != (op == 0 ? 13 : 17) || r.readUnsignedByte() != op) throw new AssertionError("shape");
                    Object decoded = op == 0 ? ObservePacket.decode(r) : EnergyNetworkPacket.decode(r);
                    if (r.isReadable() || !Arrays.equals(data,bytes(decoded,writer))) throw new AssertionError("round trip");
                    int difference = row[4] - row[3]; // native isub BEFORE i2d
                    if (op == 0) {
                        var obs=(ObservePacket)decoded;
                        if (!obs.getPos().equals(pos) || obs.getNode()!=row[3]) throw new AssertionError("observe codec");
                    } else if (originalCache) {
                        apply.invoke(null,(EnergyNetworkPacket)decoded);
                        if (EnergyNetworkPacket.clientDemand!=row[3] || EnergyNetworkPacket.clientBuff!=row[4] ||
                            Double.compare(EnergyNetworkPacket.clientSaturation,(double)difference)!=0)
                            throw new AssertionError("native cache");
                    }
                    result.append(op).append('\t').append(row[0]).append('\t').append(row[1]).append('\t').append(row[2])
                        .append('\t').append(row[3]).append('\t').append(op==0?"-":row[4]).append('\t')
                        .append(op==0?"-":difference).append('\t').append(HexFormat.of().formatHex(data)).append('\n');
                } finally {r.release();}
            }
        }
        return result.toString();
    }
    // In stock Forge boot: encode BOTH original classes without sending anything.
    public static void capture(Path out) throws Exception {
        var channel=(SimpleChannel)Class.forName("com.mrh0.createaddition.CreateAddition").getField("Network").get(null);
        Files.writeString(out.resolve("createaddition-native.tsv"),vectors((v,b)->channel.encodeMessage(v,b),false),StandardOpenOption.CREATE_NEW);
    }
    public static void main(String[] args) throws Exception {
        var codec=new IndexedMessageCodec();
        var register=IndexedMessageCodec.class.getDeclaredMethod("addCodecIndex",int.class,Class.class,BiConsumer.class,Function.class,BiConsumer.class,Optional.class);
        if(!register.trySetAccessible()) throw new AssertionError("registration");
        BiConsumer<Object,Supplier<NetworkEvent.Context>> unused=(v,c)->{throw new AssertionError("no network");};
        register.invoke(codec,0,ObservePacket.class,(BiConsumer<ObservePacket,FriendlyByteBuf>)ObservePacket::encode,
            (Function<FriendlyByteBuf,ObservePacket>)ObservePacket::decode,unused,Optional.empty());
        register.invoke(codec,1,EnergyNetworkPacket.class,(BiConsumer<EnergyNetworkPacket,FriendlyByteBuf>)EnergyNetworkPacket::encode,
            (Function<FriendlyByteBuf,EnergyNetworkPacket>)EnergyNetworkPacket::decode,unused,Optional.empty());
        if (EnergyNetworkPacket.clientDemand!=0 || EnergyNetworkPacket.clientBuff!=0 || EnergyNetworkPacket.clientSaturation!=0.0)
            throw new AssertionError("initial cache");
        System.out.print(vectors((v,b)->codec.build(v,b),true));
    }
}
