package omniforge.fixture;

import io.netty.buffer.Unpooled;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import java.util.HexFormat;
import net.minecraft.core.particles.ParticleOptions;
import net.minecraft.core.particles.ParticleType;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraftforge.network.simple.SimpleChannel;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;
import net.minecraftforge.registries.RegistryObject;

/** Observe the registered stock writer in a real disposable boot. Never run a client handler. */
public final class Pw2UndergardenCritProbe {
    private Pw2UndergardenCritProbe() {}
    public static void capture(Path out) throws Exception {
        var channelClass = Class.forName("quek.undergarden.network.UGPacketHandler");
        var channel = (SimpleChannel) channelClass.getField("CHANNEL").get(null);
        var msg = Class.forName("quek.undergarden.network.CreateCritParticlePacket");
        var source = Class.forName("quek.undergarden.registry.UGParticleTypes");
        var target = (ParticleType<?>) ((RegistryObject<?>) source.getField("UTHERIUM_CRIT").get(null)).get();
        var registry = (ForgeRegistry<ParticleType<?>>) ForgeRegistries.PARTICLE_TYPES;
        var text = new StringBuilder("case\tentity\tduration\tparticle\tregistryId\toptions\tframeHex\n");
        String[] keys = {"undergarden:utherium_crit", "undergarden:utherium_crit", "minecraft:dust"};
        String[] labels = {"original-shape", "signed-int-control", "non-options-control"};
        int[] entity = {173, -7, 173};
        int[] duration = {2, 2, 2};
        for (int i = 0; i < keys.length; i++) {
            var key = new ResourceLocation(keys[i]);
            var particle = registry.getValue(key);
            int wireId = registry.getID(key);
            boolean options = particle instanceof ParticleOptions;
            if (particle == null || wireId < 0 || registry.getValue(wireId) != particle ||
                !key.equals(registry.getKey(particle)) || (i < 2 && particle != target) ||
                options != (i < 2)) throw new AssertionError("particle registry witness");
            Object packet = msg.getConstructor(int.class, int.class, ParticleType.class)
                               .newInstance(entity[i], duration[i], particle);
            var b = new FriendlyByteBuf(Unpooled.buffer());
            try {
                channel.encodeMessage(packet, b);
                byte[] a = new byte[b.readableBytes()];
                b.getBytes(b.readerIndex(), a);
                if (b.readUnsignedByte() != 0) throw new AssertionError("unexpected registered index");
                Object decoded = msg.getConstructor(FriendlyByteBuf.class).newInstance(b);
                if (b.isReadable()) throw new AssertionError("packet reader remainder");
                b.clear(); channel.encodeMessage(decoded, b);
                byte[] rewritten = new byte[b.readableBytes()]; b.readBytes(rewritten);
                if (!Arrays.equals(a, rewritten)) throw new AssertionError("packet rewrite");
                text.append(labels[i]).append('\t').append(entity[i]).append('\t').append(duration[i])
                    .append('\t').append(key).append('\t').append(wireId).append('\t').append(options)
                    .append('\t').append(HexFormat.of().formatHex(a)).append('\n');
            } finally { b.release(); }
        }
        Files.writeString(out.resolve("undergarden-crit-native.tsv"), text, StandardCharsets.US_ASCII, StandardOpenOption.CREATE_NEW);
    }
}
