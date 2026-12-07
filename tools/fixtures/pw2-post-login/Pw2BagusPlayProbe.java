package omniforge.fixture;

import io.netty.buffer.Unpooled;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceKey;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.level.Level;
import net.minecraft.world.phys.Vec3;
import net.minecraftforge.network.simple.SimpleChannel;

/** Exact Bagus Lib 5.6.1 SimpleChannel encoders; no PLAY handlers or traffic. */
final class Pw2BagusPlayProbe {
    private static final String PACKETS = "bagu_chan.bagus_lib.message.";

    static void capture(Path staged) throws ReflectiveOperationException, IOException {
        var handler = Class.forName(PACKETS + "BagusPacketHandler");
        var channel = (SimpleChannel) handler.getField("CHANNEL").get(null);
        var global = Class.forName("bagu_chan.bagus_lib.util.GlobalVec3");
        var at = global.getMethod("of", ResourceKey.class, Vec3.class)
            .invoke(null, Level.f_46428_, new Vec3(12.25, 64.5, -7.25));
        var camera = Class.forName(PACKETS + "CameraMessage")
            .getConstructor(int.class, int.class, float.class, global)
            .newInstance(24, 12, 0.125f, at);
        var entityCamera = Class.forName(PACKETS + "EntityCameraMessage")
            .getConstructor(int.class, int.class, int.class, float.class, global)
            .newInstance(42, 30, 16, 0.25f, at);
        var dialog = Class.forName(PACKETS + "DialogMessage")
            .getConstructor(String.class).newInstance("Hola, fósil 🦕");
        var image = Class.forName(PACKETS + "ImageDialogMessage")
            .getConstructor(String.class, ResourceLocation.class, int.class, int.class, float.class)
            .newInstance("Dino", new ResourceLocation("bagus_lib", "textures/gui/dino.png"), 144, 96, 0.5f);
        var clear = Class.forName(PACKETS + "RemoveAllDialogMessage")
            .getConstructor().newInstance();
        var clip = new ResourceLocation("bagus_lib", "walk");
        var start = Class.forName(PACKETS + "SyncBagusAnimationsMessage")
            .getConstructor(int.class, ResourceLocation.class).newInstance(42, clip);
        var stop = Class.forName(PACKETS + "SyncBagusAnimationsStopMessage")
            .getConstructor(int.class, ResourceLocation.class).newInstance(42, clip);
        var stopAll = Class.forName(PACKETS + "SyncBagusAnimationsStopAllMessage")
            .getConstructor(int.class).newInstance(42);
        encode(staged, channel, "camera", 0, camera);
        encode(staged, channel, "entity-camera", 2, entityCamera);
        encode(staged, channel, "dialog", 4, dialog);
        encode(staged, channel, "image-dialog", 5, image);
        encode(staged, channel, "clear-dialogs", 7, clear);
        encode(staged, channel, "animation-start", 8, start);
        encode(staged, channel, "animation-stop", 9, stop);
        encode(staged, channel, "animation-stop-all", 10, stopAll);
    }

    private static void encode(Path staged, SimpleChannel channel, String name, int id, Object packet) throws IOException {
        var output = new FriendlyByteBuf(Unpooled.buffer());
        try {
            channel.encodeMessage(packet, output);
            int length = output.readableBytes();
            if (length < 1 || length > 256 || output.getUnsignedByte(output.readerIndex()) != id) {
                throw new IllegalStateException("Unexpected Bagus Lib encoder frame");
            }
            byte[] bytes = new byte[length];
            output.getBytes(output.readerIndex(), bytes);
            Files.write(staged.resolve("bagus-play-" + name + ".bin"), bytes, StandardOpenOption.CREATE_NEW);
        } finally {
            output.release();
        }
    }
}
