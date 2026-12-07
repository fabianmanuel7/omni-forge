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

/** The network registry codec, without a player or a ClientboundLoginPacket. */
final class Pw2ExposureLensProbe {
    static void capture(MinecraftServer server, Path staged) throws IOException {
        var access = new RegistryAccess.ImmutableRegistryAccess(
            RegistrySynchronization.m_257599_(server.m_247573_())).m_203557_();
        var ops = RegistryOps.m_255058_(NbtOps.f_128958_, RegistryAccess.m_206165_(BuiltInRegistries.f_257047_));
        var encoded = RegistrySynchronization.f_244380_.encodeStart(ops, access)
            .getOrThrow(false, ignored -> {});
        var key = "exposure:lens";
        if (!(encoded instanceof CompoundTag registries) ||
            !(registries.m_128423_(key) instanceof CompoundTag lens)) {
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

    private static void write(Path staged, String file, String key, CompoundTag registry) throws IOException {
        var projection = new CompoundTag();
        projection.m_128365_(key, registry);
        var bytes = new java.io.ByteArrayOutputStream();
        try (var out = new DataOutputStream(bytes)) { NbtIo.m_128941_(projection, out); }
        if (bytes.size() > 1048576) throw new IOException("Selected registry sample exceeds capture limit");
        Files.write(staged.resolve(file), bytes.toByteArray());
    }
}
