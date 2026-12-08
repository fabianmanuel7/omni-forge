import com.legacy.lost_aether.network.SetWingTypePacket;
import com.legacy.lost_aether.network.SyncPlayerPacket;
import com.legacy.lost_aether.capability.entity.WingedAnimalCap;
import com.legacy.lost_aether.capability.player.LCPlayer;
import io.netty.buffer.Unpooled;
import io.netty.buffer.ByteBufUtil;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.FriendlyByteBuf;

import java.util.Optional;
import java.util.function.*;
import net.minecraftforge.network.NetworkEvent;
import net.minecraftforge.network.simple.IndexedMessageCodec;

class Pw2LostAetherProbe {
    // Detached Forge wrapper with the same registered classes/IDs as the independent stock census.
    // Never initializes a live connection or calls either handler.
    static <T> void add(IndexedMessageCodec c, int id, Class<T> cls,
                        BiConsumer<T,FriendlyByteBuf> encoder, Function<FriendlyByteBuf,T> decoder) throws Exception {
        var m=IndexedMessageCodec.class.getDeclaredMethod("addCodecIndex",int.class,Class.class,
            BiConsumer.class,Function.class,BiConsumer.class,Optional.class);
        require(m.trySetAccessible());
        BiConsumer<T,Supplier<NetworkEvent.Context>> unused=(msg,ctx)->{throw new AssertionError("no dispatch");};
        m.invoke(c,id,cls,encoder,decoder,unused,Optional.empty());
    }
    static void require(boolean b) { if (!b) throw new AssertionError("Lost Aether crossread"); }
    public static void main(String[] args) throws Exception {
        var codec = new IndexedMessageCodec();
        add(codec,0,SetWingTypePacket.class,SetWingTypePacket::encoder,SetWingTypePacket::decoder);
        add(codec,1,SyncPlayerPacket.class,SyncPlayerPacket::encoder,SyncPlayerPacket::decoder);
        for (int id : new int[]{-2147483648,-1,0,42,0x1020304,Integer.MAX_VALUE}) {
            for (byte v : new byte[]{-128,-1,0,1,2,127}) {
                var a = new FriendlyByteBuf(Unpooled.buffer());
                var b = new FriendlyByteBuf(Unpooled.buffer());
                try {
                    codec.build(new SetWingTypePacket(id,v),a);
                    String hex = ByteBufUtil.hexDump(a);
                    require(a.readableBytes()==6 && a.readUnsignedByte()==0 && a.getInt(1)==id && a.getByte(5)==v);
                    var decoded = SetWingTypePacket.decoder(a);
                    require(!a.isReadable());
                    codec.build(decoded,b);
                    require(hex.equals(ByteBufUtil.hexDump(b)));
                    var cap = new WingedAnimalCap(); cap.setWingType(v);
                    require(cap.getWingType()==v);
                    System.out.println("WING "+id+" "+v+" "+hex);
                } finally { a.release(); b.release(); }
            }
        }
        for (int[] row : new int[][]{{0,0,0},{123,-456,1},{Integer.MIN_VALUE,Integer.MAX_VALUE,0},{-1,-100,1}}) {
            var source = new LCPlayer();
            source.setFogTime(row[0]); source.setRiseTime(row[1]); source.setKingFight(row[2]!=0);
            var a = new FriendlyByteBuf(Unpooled.buffer());
            var b = new FriendlyByteBuf(Unpooled.buffer());
            try {
                var nbt = source.writeAdditional(new CompoundTag());
                codec.build(new SyncPlayerPacket(nbt),a);
                String hex = ByteBufUtil.hexDump(a);
                require(a.readUnsignedByte()==1); var decoded = SyncPlayerPacket.decoder(a); require(!a.isReadable());
                codec.build(decoded,b);
                require(hex.equals(ByteBufUtil.hexDump(b)));
                var cap = new LCPlayer(); cap.read(decoded.nbt());
                require(cap.getFogTime()==row[0] && cap.getRiseTime()==row[1] && cap.inKingFight()==(row[2]!=0));
                System.out.println("PLAYER "+row[0]+" "+row[1]+" "+row[2]+" "+hex);
            } finally { a.release(); b.release(); }
        }
    }
}
