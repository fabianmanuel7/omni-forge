import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.chat.Component;
import net.minecraftforge.network.PlayMessages.OpenContainer;
import net.minecraftforge.network.NetworkEvent;
import net.minecraftforge.network.simple.IndexedMessageCodec;
import java.security.MessageDigest;
import java.util.*;
import java.util.function.*;

class Pw2OpenContainerProbe {
    static String hex(byte[] v) { return HexFormat.of().formatHex(v); }
    static String sha(byte[] v) throws Exception { return hex(MessageDigest.getInstance("SHA-256").digest(v)); }
    static byte[] bytes(FriendlyByteBuf b) {
        byte[] out = new byte[b.readableBytes()]; b.getBytes(b.readerIndex(),out); return out;
    }
    static byte[] emit(IndexedMessageCodec codec, int type, int window, Component title, byte[] raw) throws Exception {
        var ctor=OpenContainer.class.getDeclaredConstructor(int.class,int.class,Component.class,FriendlyByteBuf.class);
        if (!ctor.trySetAccessible()) throw new AssertionError();
        var input = new FriendlyByteBuf(Unpooled.buffer());
        var output = new FriendlyByteBuf(Unpooled.buffer());
        try {
            input.m_130087_(raw); // original NetworkHooks adds length prefix before message construction
            if (input.readableBytes() > 32600) throw new IllegalArgumentException("producer limit");
            codec.build(ctor.newInstance(type,window,title,input),output);
            if (input.isReadable()) throw new AssertionError("encoder must consume length-prefixed input");
            return bytes(output);
        } finally { input.release(); output.release(); }
    }
    public static void main(String[] args) throws Exception {
        var codec = new IndexedMessageCodec();
        var reg = IndexedMessageCodec.class.getDeclaredMethod("addCodecIndex",int.class,Class.class,
            BiConsumer.class, Function.class, BiConsumer.class, Optional.class);
        if(!reg.trySetAccessible()) throw new AssertionError();
        BiConsumer<OpenContainer,FriendlyByteBuf> writer=OpenContainer::encode;
        Function<FriendlyByteBuf,OpenContainer> reader=OpenContainer::decode;
        BiConsumer<OpenContainer,Supplier<NetworkEvent.Context>> noDispatch=(m,c)->{throw new AssertionError();};
        reg.invoke(codec,1,OpenContainer.class,writer,reader,noDispatch,Optional.empty());
        var menuField=OpenContainer.class.getDeclaredField("id");
        if (!menuField.trySetAccessible()) throw new AssertionError();
        for (int n : new int[]{0,1,127,128,16383,32597}) {
            int type= n%2 == 0 ? 17 : 300, window = n%2 == 0 ? 1 : 100;
            Component title = n%2==0 ? Component.m_237113_("PW2 🎒") : Component.m_237115_("container.chest");
            byte[] raw=new byte[n]; for (int i=0; i<n; i++) raw[i]=(byte)((31*i+n)&255);
            byte[] original=emit(codec,type,window,title,raw);
            var f=new FriendlyByteBuf(Unpooled.wrappedBuffer(original));
            try {
                if(f.readUnsignedByte()!=1) throw new AssertionError("indexed frame");
                var msg=reader.apply(f);
                try {
                    if(f.isReadable() || menuField.getInt(msg)!=type || msg.getWindowId()!=window || !Arrays.equals(bytes(msg.getAdditionalData()),raw) ||
                        !msg.getName().equals(title)) throw new AssertionError("read mismatch");
                    if(!Arrays.equals(original,emit(codec,menuField.getInt(msg),msg.getWindowId(),msg.getName(),bytes(msg.getAdditionalData()))))
                        throw new AssertionError("original writer rewrite");
                    System.out.println("OMNI_PW2_OPEN "+type+" "+window+" "+n+" "+original.length+" "+sha(original)+" "+sha(raw)+
                        " "+(n<=1?hex(original):"-"));
                } finally {msg.getAdditionalData().release();}
            } finally {f.release();}
        }
    }
}
