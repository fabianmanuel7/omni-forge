package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.util.function.Consumer;
import net.minecraft.SharedConstants;
import net.minecraft.core.particles.DustParticleOptions;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.server.Bootstrap;
import org.joml.Vector3f;
import se.mickelus.tetra.client.particle.SpawnParticlesPacket;
import se.mickelus.tetra.items.modular.impl.toolbelt.booster.UpdateBoosterPacket;

final class PackTetraNetworkEncoder {
    private static void emit(int id, Consumer<FriendlyByteBuf> writer) {
        var buffer = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buffer.writeByte(id);
            writer.accept(buffer);
            System.out.println("GOLDEN " + ByteBufUtil.hexDump(buffer));
        } finally {
            buffer.release();
        }
    }

    public static void main(String[] args) {
        SharedConstants.m_142977_();
        Bootstrap.m_135870_();  // Pure in-process vanilla registries; no server/world/socket.
        var dust = new DustParticleOptions(new Vector3f(0.25f, 0.5f, 0.75f), 1.5f);
        emit(20, new SpawnParticlesPacket(-21.25, 116.5, 18.125, 1.0f, -9.5f, 128.75f, false, 13, dust)::toBytes);
        emit(20, new SpawnParticlesPacket(3.0, -49.5, 18.125, 0.25f, 0.5f, 0.75f, 0, dust)::toBytes);
        emit(5, new UpdateBoosterPacket(true, true)::toBytes);
    }
}
