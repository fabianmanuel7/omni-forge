package omni.treechopdiag;

import java.lang.reflect.Method;
import java.util.HexFormat;
import java.util.List;
import java.util.Collection;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.core.BlockPos;
import net.minecraft.nbt.CompoundTag;
import io.netty.buffer.Unpooled;

@Mod("omnitreechopdiag")
public final class TreeChopDiag {
    public TreeChopDiag() { MinecraftForge.EVENT_BUS.addListener(this::audit); }
    private static void emit(Object codec, Method build, String name, Object packet) throws Exception {
        var buffer = new FriendlyByteBuf(Unpooled.buffer());
        try {
            build.invoke(codec, packet, buffer);
            var bytes = new byte[buffer.readableBytes()];
            buffer.readBytes(bytes);
            System.out.println("OMNI_TREECHOP_SAMPLE " + name + " " + HexFormat.of().formatHex(bytes));
        } finally {buffer.release();}
    }
    private void audit(ServerStartedEvent event) {
        try {
            final String packet = "ht.treechop.common.network.";
            final String settings = "ht.treechop.common.settings.";
            var channelClass=Class.forName(packet + "ForgePacketHandler");
            var channel=channelClass.getField("HANDLER").get(null);
            var codecField=channel.getClass().getDeclaredField("indexedCodec");
            codecField.setAccessible(true);
            var codec=codecField.get(channel);
            var build=codec.getClass().getMethod("build",Object.class,FriendlyByteBuf.class);
            for (var name: List.of("ClientRequestSettingsPacket","ServerConfirmSettingsPacket","ServerPermissionsPacket","ServerUpdateChopsPacket")) {
                var id=Class.forName(packet+name).getField("ID").get(null);
                System.out.println("OMNI_TREECHOP_ID "+name+" "+id+" "+(id.hashCode() & 255));
            }
            var fields = Class.forName(settings+"SettingsField");
            var settingClass=Class.forName(settings+"Setting");
            var ctor=settingClass.getConstructor(fields,Object.class);
            var sneak=Class.forName(settings+"SneakBehavior").getEnumConstants();
            var chop=ctor.newInstance(fields.getField("CHOPPING").get(null),true);
            var felling=ctor.newInstance(fields.getField("FELLING").get(null),false);
            var sneaking=ctor.newInstance(fields.getField("SNEAK_BEHAVIOR").get(null),sneak[2]);
            var leaves=ctor.newInstance(fields.getField("TREES_MUST_HAVE_LEAVES").get(null),false);
            var creative=ctor.newInstance(fields.getField("CHOP_IN_CREATIVE_MODE").get(null),true);
            var confirmation=Class.forName(packet+"ConfirmedSetting");
            var eventType=Class.forName(packet+"ConfirmedSetting$Event");
            var statuses=eventType.getEnumConstants();
            var confirmCtor=confirmation.getConstructor(settingClass,eventType);
            var confirmationPacket=Class.forName(packet+"ServerConfirmSettingsPacket").getConstructor(List.class);
            var confirmations=List.of(confirmCtor.newInstance(chop,statuses[0]),confirmCtor.newInstance(felling,statuses[1]),confirmCtor.newInstance(sneaking,statuses[2]),confirmCtor.newInstance(leaves,statuses[0]),confirmCtor.newInstance(creative,statuses[1]));
            emit(codec,build,"settings",confirmationPacket.newInstance(confirmations));
            var permissionsType=Class.forName(settings+"Permissions");
            var permissions=permissionsType.getConstructor(Collection.class).newInstance(List.of(chop,felling,sneaking));
            var permissionsPacket=Class.forName(packet+"ServerPermissionsPacket").getConstructor(permissionsType);
            emit(codec,build,"permissions",permissionsPacket.newInstance(permissions));
            var chopped=Class.forName(packet+"ServerUpdateChopsPacket").getConstructor(BlockPos.class,CompoundTag.class);
            var updateTag=new CompoundTag();
            updateTag.m_128405_("OriginalState",76);
            updateTag.m_128405_("Chops",3);
            updateTag.m_128405_("Shape",8);
            updateTag.m_128405_("UnchoppedRadius",7);
            updateTag.m_128405_("MaxNumChops",10);
            updateTag.m_128347_("SupportFactor",8.75);
            emit(codec,build,"chops",chopped.newInstance(new BlockPos(-77,-20,849),updateTag));
        } catch (Exception err) {err.printStackTrace();}
    }
}
