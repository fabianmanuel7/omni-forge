package omni.comfortsdiag;

import java.lang.reflect.Method;
import java.util.HexFormat;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.phys.Vec3;
import io.netty.buffer.Unpooled;

@Mod("omnicomfortdiag")
public final class ComfortsDiag {
    public ComfortsDiag() { MinecraftForge.EVENT_BUS.addListener(this::audit); }
    private static void emit(Object codec, Method build, String name, Object packet) throws Exception {
        var buffer = new FriendlyByteBuf(Unpooled.buffer());
        try {
            build.invoke(codec, packet, buffer);
            var bytes = new byte[buffer.readableBytes()];
            buffer.readBytes(bytes);
            System.out.println("OMNI_COMFORTS_SAMPLE " + name + " " + HexFormat.of().formatHex(bytes));
        } finally {buffer.release();}
    }
    private void audit(ServerStartedEvent event) {
        try {
            final String base = "com.illusivesoulworks.comforts.common.network.";
            var channelClass=Class.forName(base + "ComfortsForgeNetwork");
            var channel=channelClass.getField("INSTANCE").get(null);
            var codecField=channel.getClass().getDeclaredField("indexedCodec");
            codecField.setAccessible(true);
            var codec=codecField.get(channel);
            var build=codec.getClass().getMethod("build",Object.class,FriendlyByteBuf.class);
            var sleep=Class.forName(base+"SPacketAutoSleep").getConstructor(int.class,BlockPos.class);
            var bag=Class.forName(base+"SPacketPlaceBag").getConstructor(int.class,InteractionHand.class,Vec3.class,Direction.class,BlockPos.class,boolean.class);
            emit(codec,build,"auto-sleep",sleep.newInstance(1337,new BlockPos(-77,-20,849)));
            emit(codec,build,"place-bag",bag.newInstance(1337,InteractionHand.values()[1],new Vec3(-76.75,-19.5,849.125),Direction.values()[5],new BlockPos(-77,-20,849),true));
        } catch (Exception err) {err.printStackTrace();}
    }
}
