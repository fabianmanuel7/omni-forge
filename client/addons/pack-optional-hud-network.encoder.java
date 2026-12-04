package omniforge.fixture;

import com.illusivesoulworks.spectrelib.network.ConfigSyncPacket;
import fuzs.puzzleslib.api.network.v3.serialization.MessageSerializers;
import fuzs.puzzleslib.impl.core.ClientboundModListMessage;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import net.minecraft.network.FriendlyByteBuf;
import squeek.appleskin.network.MessageExhaustionSync;
import squeek.appleskin.network.MessageSaturationSync;

final class OptionalHudNetworkEncoder {
    static FriendlyByteBuf buffer() { return new FriendlyByteBuf(Unpooled.buffer()); }

    static void emit(String channel, int discriminator, Consumer<FriendlyByteBuf> writer) {
        var buf = buffer();
        try {
            buf.writeByte(discriminator);
            writer.accept(buf);
            System.out.println("OPTIONAL_HUD_CODEC=" + channel + " " + ByteBufUtil.hexDump(buf));
        } finally { buf.release(); }
    }

    public static void main(String[] args) {
        net.minecraft.SharedConstants.m_142977_();
        net.minecraft.server.Bootstrap.m_135870_();
        emit("appleskin:sync", 1, b -> MessageExhaustionSync.encode(new MessageExhaustionSync(1.125F), b));
        emit("appleskin:sync", 2, b -> MessageSaturationSync.encode(new MessageSaturationSync(4.75F), b));

        ClientboundModListMessage modList = new ClientboundModListMessage(List.of("puzzleslib", "fixture_mod"));
        emit("puzzleslib:1", 3, b -> MessageSerializers.findByType(ClientboundModListMessage.class).write(b, modList));

        var data = buffer();
        var end = buffer();
        try {
            // These are the two Java FriendlyByteBuf method references used by
            // SpectreConfigNetwork.getConfigSync, followed by its original wrapper.
            data.m_236831_(Map.of("fixture-server.toml", "enabled = true\n".getBytes(StandardCharsets.UTF_8)),
                FriendlyByteBuf::m_130070_, FriendlyByteBuf::m_130087_);
            emit("spectrelib:main", 0, new ConfigSyncPacket(data)::encoder);
            emit("spectrelib:main", 0, new ConfigSyncPacket(end)::encoder);
        } finally { data.release(); end.release(); }
    }
}
