package omniforge.fixture;

import java.io.DataOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import net.minecraft.core.RegistryAccess;
import net.minecraft.core.RegistrySynchronization;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.NbtIo;
import net.minecraft.nbt.NbtOps;
import net.minecraft.resources.RegistryOps;
import net.minecraft.server.MinecraftServer;

/** Small datapack projections from the network registry codec, without a player. */
final class Pw2ExposureLensProbe {
    static void capture(MinecraftServer server, Path staged, boolean exposure, boolean naturalist, boolean remaining) throws IOException {
        var access = new RegistryAccess.ImmutableRegistryAccess(
            RegistrySynchronization.m_257599_(server.m_247573_())).m_203557_();
        var ops = RegistryOps.m_255058_(NbtOps.f_128958_, RegistryAccess.m_206165_(BuiltInRegistries.f_257047_));
        var encoded = RegistrySynchronization.f_244380_.encodeStart(ops, access)
            .getOrThrow(false, ignored -> {});
        if (!(encoded instanceof CompoundTag registries)) throw new IllegalStateException("Expected compound registry root");
        if (naturalist) {
            var projection = new CompoundTag();
            int count = 0;
            for (String name : registries.m_128431_()) {
                if (name.startsWith("naturalist:") && name.endsWith("_variant")) {
                    if (!(registries.m_128423_(name) instanceof CompoundTag selected)) {
                        throw new IllegalStateException("Invalid Naturalist registry compound");
                    }
                    projection.m_128365_(name, selected);
                    count++;
                }
            }
            if (count != 48) throw new IllegalStateException("Expected 48 Naturalist registries");
            writeProjection(staged, "naturalist-variants.nbt", projection);
        }
        if (remaining) {
            writeSelected(staged, "exposure-registries.nbt", registries, "exposure:filter", "exposure:color_palette");
            writeSelected(staged, "twilight-registries.nbt", registries, "twilight:magic_paintings", "twilight:restrictions");
            // The complete stock packet codec, without a player or a login packet.
            // Write only in the explicitly opted-in disposable datapack laboratory.
            writeProjection(staged, "full-dimension-codec.nbt", registries);
        }
        if (!exposure) return;
        var key = "exposure:lens";
        if (!(registries.m_128423_(key) instanceof CompoundTag lens)) {
            throw new IllegalStateException("Exposure lens is not network-synchronized");
        }
        write(staged, "exposure-lens.nbt", key, lens);
        var more = java.util.Map.of(
            "create:potato_projectile/type", "create-projectile.nbt",
            "moonlight:soft_fluids", "moonlight-soft-fluids.nbt",
            "moonlight:map_markers", "moonlight-map-markers.nbt"
        );
        for (var entry : more.entrySet()) {
            if (registries.m_128423_(entry.getKey()) instanceof CompoundTag registry) {
                write(staged, entry.getValue(), entry.getKey(), registry);
            }
        }
    }

    private static void writeSelected(Path staged, String file, CompoundTag registries, String... keys) throws IOException {
        var projection = new CompoundTag();
        for (String key : keys) {
            if (!(registries.m_128423_(key) instanceof CompoundTag selected)) {
                throw new IllegalStateException("Expected synchronized registry compound");
            }
            projection.m_128365_(key, selected);
        }
        writeProjection(staged, file, projection);
    }

    private static void write(Path staged, String file, String key, CompoundTag registry) throws IOException {
        var projection = new CompoundTag();
        projection.m_128365_(key, registry);
        writeProjection(staged, file, projection);
    }

    private static void writeProjection(Path staged, String file, CompoundTag projection) throws IOException {
        var bytes = new java.io.ByteArrayOutputStream();
        try (var out = new DataOutputStream(bytes)) { NbtIo.m_128941_(projection, out); }
        if (bytes.size() > 1048576) throw new IOException("Selected registry sample exceeds capture limit");
        Files.write(staged.resolve(file), bytes.toByteArray());
    }
}
