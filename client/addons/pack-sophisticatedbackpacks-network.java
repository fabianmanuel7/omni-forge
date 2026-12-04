package omniforge.fixture;

import java.io.ByteArrayOutputStream;
import java.util.Base64;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import java.util.zip.GZIPOutputStream;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.phys.Vec3;
import net.p3pp3rf1y.sophisticatedbackpacks.network.BackpackContentsMessage;
import net.p3pp3rf1y.sophisticatedbackpacks.network.SyncClientInfoMessage;
import net.p3pp3rf1y.sophisticatedbackpacks.network.MobCatcherCaptureEffectMessage;
import net.p3pp3rf1y.sophisticatedcore.network.PacketSplitter;
import net.p3pp3rf1y.sophisticatedcore.network.SplitPacket;

final class PackSophisticatedBackpacksNetwork {
    private static byte[] bytes(int id, Consumer<FriendlyByteBuf> writer) {
        var buffer = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buffer.writeByte(id);
            writer.accept(buffer);
            return ByteBufUtil.getBytes(buffer);
        } finally {
            buffer.release();
        }
    }

    private static void emit(String name, byte[] wire) {
        try {
            var bytes = new ByteArrayOutputStream();
            try (var gzip = new GZIPOutputStream(bytes)) { gzip.write(wire); }
            System.out.println("OMNI_SBP " + name + " " + Base64.getEncoder().encodeToString(bytes.toByteArray()));
        } catch (java.io.IOException e) {
            throw new java.io.UncheckedIOException(e);
        }
    }

    public static void main(String[] args) {
        var uuid = UUID.fromString("12345678-1234-5678-9abc-0123456789ab");
        var tag = new CompoundTag();
        tag.m_128359_("Fixture", "Original backpack writer");
        emit("contents", bytes(4, out -> BackpackContentsMessage.encode(new BackpackContentsMessage(uuid, tag), out)));
        emit("client_info", bytes(9, out -> SyncClientInfoMessage.encode(new SyncClientInfoMessage(-2, tag, 17), out)));
        emit("null_info", bytes(9, out -> SyncClientInfoMessage.encode(new SyncClientInfoMessage(35, null, 0), out)));
        emit("capture", bytes(12, out -> MobCatcherCaptureEffectMessage.encode(new MobCatcherCaptureEffectMessage(
            new ResourceLocation("minecraft", "cow"), tag, new Vec3(-10.75, 63.125, 4), new Vec3(-9.25, 62, 6.5),
            -18.25f, 34.75f), out)));
        var large = new CompoundTag();
        large.m_128382_("Fixture", new byte[1_070_000]);
        var virtual = bytes(4, out -> BackpackContentsMessage.encode(new BackpackContentsMessage(uuid, large), out));
        var index = new AtomicInteger();
        new PacketSplitter(1_048_570).splitAndSend(virtual, part ->
            emit("split_" + index.getAndIncrement(), bytes(0, out -> SplitPacket.encode(new SplitPacket(part), out))));
    }
}
