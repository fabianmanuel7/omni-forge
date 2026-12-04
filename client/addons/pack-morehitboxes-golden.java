import com.github.darkpred.morehitboxes.internal.HitboxDataLoader;
import com.google.gson.JsonElement;
import com.google.gson.JsonParser;
import io.netty.buffer.Unpooled;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.zip.ZipFile;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.packs.resources.ResourceManager;
import net.minecraft.util.profiling.ProfilerFiller;

/** Runs the exact MoreHitboxes datapack loader and writer without starting a game server. */
class PackMoreHitboxesGolden {
    public static void main(String[] args) throws Exception {
        if (args.length != 2) throw new IllegalArgumentException("FOSSIL_JAR OUTPUT");
        Map<ResourceLocation, JsonElement> resources = new LinkedHashMap<>();
        try (var jar = new ZipFile(args[0])) {
            for (var entry : jar.stream().filter(e -> e.getName().startsWith("data/fossil/hitboxes/")
                    && e.getName().endsWith(".json")).sorted(java.util.Comparator.comparing(e -> e.getName())).toList()) {
                var file = entry.getName();
                var name = file.substring("data/fossil/hitboxes/".length(), file.length() - ".json".length());
                try (var input = new InputStreamReader(jar.getInputStream(entry), StandardCharsets.UTF_8)) {
                    resources.put(new ResourceLocation("fossil", name), JsonParser.parseReader(input));
                }
            }
        }
        if (resources.size() != 54) throw new IllegalStateException("Expected 54 Fossils hitbox definitions");
        var loader = HitboxDataLoader.HITBOX_DATA;
        var apply = HitboxDataLoader.class.getDeclaredMethod("apply", Map.class, ResourceManager.class, ProfilerFiller.class);
        apply.setAccessible(true);
        // The original apply method reads the supplied JSON map only.
        apply.invoke(loader, resources, null, null);
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            // Forge 47.4.10 IndexedMessageCodec prefixes this discriminator.
            buf.writeByte(0);
            loader.writeBuf(buf);
            byte[] data = new byte[buf.readableBytes()];
            buf.readBytes(data);
            Files.write(Path.of(args[1]), data);
        } finally {
            buf.release();
        }
    }
}
