package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.util.List;
import java.util.function.Consumer;
import net.minecraft.nbt.StringTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import xaero.lib.common.packet.ClientboundDimensionHandshakePacket;
import xaero.lib.common.packet.ClientboundServerHandshakePacket;
import xaero.lib.common.packet.config.AbstractConfigPacket;
import xaero.lib.common.packet.config.ClientboundEnforcedConfigPacket;
import xaero.lib.common.packet.config.ConfigChannelPacket;
import xaero.lib.common.packet.config.profile.ConfigProfileDeletePacket;
import xaero.lib.common.packet.config.profile.ConfigProfileEditPacket;
import xaero.lib.common.packet.config.profile.ConfigProfileInfoPacket;

final class XaeroLibEncoder {
    static void emit(int discriminator, Consumer<FriendlyByteBuf> writer) {
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buf.writeByte(discriminator);
            writer.accept(buf);
            System.out.println("XAEROLIB_CODEC=" + discriminator + " " + ByteBufUtil.hexDump(buf));
        } finally { buf.release(); }
    }

    public static void main(String[] args) {
        var options = List.of(new AbstractConfigPacket.OptionEntry("label", StringTag.m_129297_("Mañana 🌎")),
            new AbstractConfigPacket.OptionEntry("unset", null));
        emit(0, new ClientboundServerHandshakePacket()::write);
        emit(1, new ClientboundDimensionHandshakePacket()::write);
        emit(2, new ConfigChannelPacket(new ResourceLocation("fixture", "map_options"))::write);
        emit(3, new ClientboundEnforcedConfigPacket(options, true)::write);
        emit(4, new ConfigProfileEditPacket("example", options)::write);
        emit(5, new ConfigProfileInfoPacket(List.of(new ConfigProfileInfoPacket.Entry("example", "Perfil 🌎")),
            "example", false)::write);
        emit(5, new ConfigProfileInfoPacket(List.of(), null, true)::write);
        emit(7, new ConfigProfileDeletePacket("example")::write);
    }
}
