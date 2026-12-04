package omniforge.fixture;

import com.yungnickyoung.minecraft.yungscavebiomes.module.NetworkModuleForge;
import com.yungnickyoung.minecraft.yungscavebiomes.network.IcicleShatterS2CPacket;
import com.yungnickyoung.minecraft.yungscavebiomes.network.SandstormSyncS2CPacket;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.lang.reflect.Field;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundCustomPayloadPacket;
import net.minecraft.world.phys.Vec3;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.simple.SimpleChannel;

/** Disposable authenticated-independent loopback audit of the real registered Forge codec. */
@Mod("omni_yungs_cave_probe")
public final class YungsCaveForgeProbe {
    public YungsCaveForgeProbe() {
        MinecraftForge.EVENT_BUS.addListener(this::whenStarted);
    }
    private void whenStarted(ServerStartedEvent event) {
        try {
            Field f = NetworkModuleForge.class.getDeclaredField("INSTANCE");
            f.setAccessible(true);
            SimpleChannel channel = (SimpleChannel) f.get(null);
            emit(channel, new IcicleShatterS2CPacket(new Vec3(-57.25, 14.5, 97.125)));
            FriendlyByteBuf fixture = new FriendlyByteBuf(Unpooled.buffer());
            try {
                fixture.writeBoolean(true);
                fixture.writeInt(23);
                fixture.writeLong(-987654321012345678L);
                fixture.writeInt(124);
                emit(channel, new SandstormSyncS2CPacket(fixture));
            } finally {
                fixture.release();
            }
        } catch (ReflectiveOperationException ex) {
            throw new IllegalStateException("Unable to inspect pinned local codec", ex);
        }
    }
    private void emit(SimpleChannel channel, Object event) {
        var envelope = (ClientboundCustomPayloadPacket) channel.toVanillaPacket(event, NetworkDirection.PLAY_TO_CLIENT);
        var bytes = envelope.m_132045_();
        try {
            System.out.println("YUNGS_CAVE_CODEC=" + envelope.m_132042_() + " " + ByteBufUtil.hexDump(bytes));
        } finally {
            bytes.release();
        }
    }
}
