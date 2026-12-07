package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import net.minecraft.core.particles.DustParticleOptions;
import net.minecraft.core.particles.ParticleOptions;
import net.minecraft.core.particles.ParticleType;
import net.minecraft.core.particles.ParticleTypes;
import net.minecraft.core.particles.SimpleParticleType;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundLevelParticlesPacket;
import net.minecraft.resources.ResourceLocation;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;
import org.joml.Vector3f;

/** Isolated packet writer/reader. No particle emitter, renderer, handler, server level, or player. */
final class Pw2ParticleTypeProbe {
    private static final String AIRFLOW = "com.simibubi.create.content.kinetics.fan.AirFlowParticleData";
    static void capture(Path out) throws Exception {
        var forge = (ForgeRegistry<ParticleType<?>>) ForgeRegistries.PARTICLE_TYPES;
        var builtin = BuiltInRegistries.f_257034_;
        var snap = forge.makeSnapshot();
        var keys = builtin.m_6566_();
        check(forge.getRegistryName().toString().equals("minecraft:particle_type")
            && keys.size() == 731 && keys.equals(forge.getKeys()) && keys.equals(snap.ids.keySet()), "registry keys");
        check(snap.aliases.isEmpty() && snap.overrides.isEmpty() && snap.blocked.isEmpty(), "registry metadata");
        var seen = new HashSet<Integer>();
        var auth = new StringBuilder();
        for (var key : keys.stream().sorted(Comparator.comparingInt(snap.ids::getInt)).toList()) {
            int id = snap.ids.getInt(key);
            var type = forge.getValue(key);
            check(type != null && id >= 0 && seen.add(id) && forge.getID(key) == id && forge.getID(type) == id
                && forge.getValue(id) == type && key.equals(forge.getKey(type))
                && builtin.m_7745_(key) == type && builtin.m_7942_(id) == type
                && builtin.m_7447_(type) == id && key.equals(builtin.m_7981_(type)), "registry bijection " + key);
            auth.append(id).append('\t').append(key).append('\n');
        }
        var manifest = new StringBuilder("file\tname\tid\toptionBytes\tbodyBytes\n");
        var flame = forge.getValue(new ResourceLocation("minecraft:flame"));
        check(flame != null && flame.getClass() == SimpleParticleType.class, "simple flame");
        sample(out, manifest, "flame", "minecraft:flame", (SimpleParticleType)flame, 0);
        var dust = new DustParticleOptions(new Vector3f(.25f, .5f, .75f), 2f);
        check(dust.m_6012_() == ParticleTypes.f_123805_, "dust");
        sample(out, manifest, "dust", "minecraft:dust", dust, 16);
        // Use the exact installed Create constructor, without depending on its client-only renderer interfaces.
        var air = (ParticleOptions)Class.forName(AIRFLOW).getConstructor(int.class, int.class, int.class).newInstance(-1, 64, 1025);
        sample(out, manifest, "air-flow", "create:air_flow", air, 12);
        Files.writeString(out.resolve("particle-type-authority.tsv"), auth, StandardOpenOption.CREATE_NEW);
        Files.writeString(out.resolve("particle-type-samples.tsv"), manifest, StandardOpenOption.CREATE_NEW);
    }

    private static void sample(Path out, StringBuilder manifest, String slug, String name,
        ParticleOptions option, int expectedLen) throws Exception {
        var key = new ResourceLocation(name);
        var type = BuiltInRegistries.f_257034_.m_6612_(key).orElseThrow();
        int id = BuiltInRegistries.f_257034_.m_7447_(type);
        check(type == option.m_6012_() && ForgeRegistries.PARTICLE_TYPES.getValue(key) == type, "original option type");
        var nativeBody = new FriendlyByteBuf(Unpooled.buffer(32, 128));
        var raw = new FriendlyByteBuf(Unpooled.buffer(64, 256));
        var rewrite = new FriendlyByteBuf(Unpooled.buffer(64, 256));
        try {
            option.m_7711_(nativeBody);
            byte[] tail = ByteBufUtil.getBytes(nativeBody);
            check(tail.length == expectedLen, "option length");
            if (slug.equals("dust")) {
                check(nativeBody.readFloat() == .25f && nativeBody.readFloat() == .5f
                    && nativeBody.readFloat() == .75f && nativeBody.readFloat() == 2f, "dust wire");
            } else if (slug.equals("air-flow")) {
                check(nativeBody.readInt() == -1 && nativeBody.readInt() == 64 && nativeBody.readInt() == 1025, "airflow wire");
            }
            check(!nativeBody.isReadable(), "options trailing data");
            new ClientboundLevelParticlesPacket(option, true, 1.25, 2.5, -3.75,
                .125f, -.25f, .5f, .875f, 3).m_5779_(raw);
            byte[] body = ByteBufUtil.getBytes(raw);
            var decoded = new ClientboundLevelParticlesPacket(raw);
            var got = decoded.m_132322_();
            check(!raw.isReadable() && got.m_6012_() == type && got.getClass() == option.getClass()
                && decoded.m_132311_() && decoded.m_132314_() == 1.25 && decoded.m_132315_() == 2.5
                && decoded.m_132316_() == -3.75 && decoded.m_132317_() == .125f && decoded.m_132318_() == -.25f
                && decoded.m_132319_() == .5f && decoded.m_132320_() == .875f && decoded.m_132321_() == 3, "native reader");
            switch (slug) {
                case "flame" -> check(got == option, "flame singleton");
                case "dust" -> {
                    var d = (DustParticleOptions)got;
                    check(d.m_252837_().equals(new Vector3f(.25f,.5f,.75f)) && d.m_175813_() == 2f, "dust values");
                }
                case "air-flow" -> check(got.getClass().getName().equals(AIRFLOW)
                    && got.m_5942_().endsWith(" -1 64 1025"), "Create values");
                default -> throw new IllegalArgumentException("unproved particle");
            }
            decoded.m_5779_(rewrite);
            check(Arrays.equals(body, ByteBufUtil.getBytes(rewrite)) && rewrite.m_130242_() == id, "byte-exact & ID");
            rewrite.skipBytes(45); // one boolean, three doubles, four floats and an int
            check(Arrays.equals(tail, ByteBufUtil.getBytes(rewrite)), "original options in packet");
            String file = "particle-type-" + slug + ".bin";
            Files.write(out.resolve(file), body, StandardOpenOption.CREATE_NEW);
            manifest.append(file).append('\t').append(name).append('\t').append(id).append('\t')
                .append(expectedLen).append('\t').append(body.length).append('\n');
        } finally { nativeBody.release(); raw.release(); rewrite.release(); }
    }
    private static void check(boolean condition, String label) {
        if (!condition) throw new IllegalStateException("Unexpected PW2 particle type " + label);
    }
}
