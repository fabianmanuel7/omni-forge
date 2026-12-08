package omniforge.fixture;

import com.mojang.authlib.GameProfile;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Supplier;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundCustomPayloadPacket;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.entity.Entity;
import net.minecraftforge.common.util.LazyOptional;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.simple.SimpleChannel;
import net.minecraftforge.registries.ForgeRegistries;
import org.apache.commons.lang3.tuple.Triple;

/** Original writers/readers and attached field consumers on isolated, never-admitted entities.
 * No synthetic client or client level; never call execute/send/put a player in the level. */
final class Pw2DeepAetherSync {
    private static final String PKG="teamrazor.deepaether.networking.";
    private static final String NIT="com.aetherteam.nitrogen.";
    private static void check(boolean ok,String why){if(!ok)throw new IllegalStateException("Deep Aether sync: "+why);}
    static void capture(MinecraftServer server, Path out) throws Exception {
        var lv=server.m_129783_();
        var player=new ServerPlayer(server,lv,new GameProfile(UUID.fromString("deea3700-f77e-4000-b000-000000000001"),"PW2DAFixture"));
        var type=ForgeRegistries.ENTITY_TYPES.getValue(new ResourceLocation("aether:moa"));
        check(type!=null && "aether:moa".equals(ForgeRegistries.ENTITY_TYPES.getKey(type).toString()),"Moa registration");
        var moa=type.m_20615_(lv);
        check(moa!=null && moa.m_6095_()==type && player.m_19879_()!=moa.m_19879_(),"distinct entities");
        var channel=(SimpleChannel)Class.forName(PKG+"DAPacketHandler").getField("INSTANCE").get(null);
        var originalType=Class.forName(NIT+"capability.INBTSynchable$Type");
        var bodyRead=Class.forName(NIT+"network.packet.SyncEntityPacket").getMethod("decodeEntityValues",FriendlyByteBuf.class);
        var rows=new StringBuilder("id\towner\tentityId\tkey\ttype\tvalue\tbefore\tafter\toldBlade\tchanged\thex\n");
        for(int id=0;id<=1;id++){
            Entity ent=id==0?player:moa;
            check(lv.m_6815_(ent.m_19879_())==null,"owner must be detached");
            var iface=Class.forName(PKG+(id==0?"DeepAetherPlayer":"MoaEffect"));
            var targetType=Class.forName(id==0?"net.minecraft.world.entity.player.Player":"com.aetherteam.aether.entity.passive.Moa");
            var cap=((LazyOptional<?>)iface.getMethod("get",targetType).invoke(null,ent)).resolve().orElseThrow();
            var cc=cap.getClass();
            check(cc.getMethod(id==0?"getPlayer":"getMoa").invoke(cap)==ent,"original attachment holds this entity");
            var bindings=(Map<?,?>)cc.getMethod("getSynchableFunctions").invoke(cap);
            String[] keys=id==0?new String[]{"setSliderSlamActivated","setBladeOfLuckDamage","setWindShieldCooldown","setFloatyScarfWrappedAroundNeck"}:new String[]{"setMoaEffectAmplifier"};
            check(bindings.keySet().equals(Set.of(keys)),"owner field keys changed");
            var packetType=Class.forName(PKG+(id==0?"DAPlayerSyncPacket":"DAMoasyncPacket"));
            for(String key:keys) {
                var binding=(Triple<?,?,?>)bindings.get(key);
                var fieldType=(Enum<?>)binding.getLeft();
                boolean bool=key.equals("setSliderSlamActivated")||key.equals("setFloatyScarfWrappedAroundNeck");
                check(fieldType.name().equals(bool?"BOOLEAN":"INT") && fieldType.ordinal()==(bool?3:0),"field type");
                var getter=(Supplier<?>)binding.getRight();
                @SuppressWarnings("unchecked") var setter=(Consumer<Object>)binding.getMiddle();
                Object[] values=bool?new Object[]{true,false,null}:new Object[]{Integer.MIN_VALUE,0,Integer.MAX_VALUE,null};
                for(Object val:values){
                    var before=getter.get();
                    Object message=cc.getMethod("getSyncPacket",String.class,originalType,Object.class).invoke(cap,key,fieldType,val);
                    check(message.getClass()==packetType,"owner packet factory");
                    check(((LazyOptional<?>)packetType.getMethod("getCapability",Entity.class).invoke(message,ent)).resolve().orElseThrow()==cap,"packet resolves same owner");
                    byte[] bytes=frame(channel,message); var wire=new FriendlyByteBuf(Unpooled.wrappedBuffer(bytes));
                    try {
                        check(wire.readUnsignedByte()==id,"registered ID");
                        int start=wire.readerIndex();
                        var decoded=packetType.getMethod("decode",FriendlyByteBuf.class).invoke(null,wire);
                        check(!wire.isReadable() && Arrays.equals(bytes,frame(channel,decoded)),"registered re-encode");
                        wire.readerIndex(start);
                        var q=bodyRead.invoke(null,wire); var qc=q.getClass();
                        check(!wire.isReadable() && (Integer)qc.getMethod("getA").invoke(q)==ent.m_19879_() &&
                            key.equals(qc.getMethod("getB").invoke(q)) && fieldType==qc.getMethod("getC").invoke(q),"original field reader");
                        Object nativeValue=qc.getMethod("getD").invoke(q);
                        check(Objects.equals(val,nativeValue),"payload value");
                        if(nativeValue!=null)setter.accept(nativeValue); // exact callback used by SyncEntityPacket; not a physical ClientLevel invocation
                    } finally {wire.release();}
                    var after=getter.get();
                    check(Objects.equals(val==null?before:val,after),"actual field change");
                    Object old=id==0?cc.getMethod("getOldBladeOfLuckDamage").invoke(cap):"-";
                    Object changed=id==0?cc.getMethod("getChangeBladeOfLuckState").invoke(cap):"-";
                    if(key.equals("setBladeOfLuckDamage") && val!=null)check(Objects.equals(before,old)&&Boolean.TRUE.equals(changed),"blade history");
                    rows.append(id).append('\t').append(id==0?"player":"moa").append('\t').append(ent.m_19879_()).append('\t')
                        .append(key).append('\t').append(fieldType.name()).append('\t').append(val).append('\t').append(before).append('\t')
                        .append(after).append('\t').append(old).append('\t').append(changed).append('\t').append(HexFormat.of().formatHex(bytes)).append('\n');
                }
            }
            check(lv.m_6815_(ent.m_19879_())==null,"no insertion");
        }
        Files.writeString(out.resolve("deep-aether-sync.tsv"), rows, StandardOpenOption.CREATE_NEW);
    }
    private static byte[] frame(SimpleChannel channel,Object msg) {
        var pkt=channel.toVanillaPacket(msg,NetworkDirection.PLAY_TO_CLIENT);
        check(pkt instanceof ClientboundCustomPayloadPacket, "wrong wrapper");
        var p=(ClientboundCustomPayloadPacket)pkt;
        check("deep_aether:main".equals(p.m_132042_().toString()),"wrong channel");
        var b=p.m_132045_();
        try {return ByteBufUtil.getBytes(b);} finally {b.release();}
    }
}
