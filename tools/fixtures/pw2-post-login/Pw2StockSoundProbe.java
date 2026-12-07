package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.regex.Pattern;
import net.minecraft.core.Holder;
import net.minecraft.core.Registry;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundSoundEntityPacket;
import net.minecraft.network.protocol.game.ClientboundSoundPacket;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.sounds.SoundEvent;
import net.minecraft.sounds.SoundSource;
import net.minecraft.world.entity.decoration.ArmorStand;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;
import net.minecraftforge.server.ServerLifecycleHooks;

/** Original position/entity sound writers with original same-boot holders; no players or network traffic. */
final class Pw2StockSoundProbe {
    private static final int COUNT = 5004;
    private static final Pattern RESOURCE = Pattern.compile("[a-z0-9_.-]+:[a-z0-9_./-]+");
    private static final ResourceLocation REGISTERED = new ResourceLocation("create:cardboard_bonk");
    private static final ResourceLocation INLINE = new ResourceLocation("omniforge:synthetic_sound");
    private static final long SEED = 0x0102030405060708L;
    private static final int ENTITY_ID = 4242;
    private static final float VOLUME = 0.75f, PITCH = 1.25f;
    private static final SoundSource SOURCE = SoundSource.BLOCKS;

    static void capture(Path out) throws Exception {
        var server = ServerLifecycleHooks.getCurrentServer();
        if (server == null) throw bad();
        var registry = BuiltInRegistries.f_256894_;
        writeAuthority(out, registry);
        var sound = registry.m_7745_(REGISTERED);
        if (sound == null || !REGISTERED.equals(registry.m_7981_(sound))) throw bad();
        int id = registry.m_7447_(sound);
        if (id < 0 || id == Integer.MAX_VALUE) throw bad();
        Holder<SoundEvent> registered = registry.m_203636_(registry.m_7854_(sound).orElseThrow()).orElseThrow();
        if (registered.m_203334_() != sound || registry.m_206115_().m_7447_(registered) != id) throw bad();
        var direct = Holder.m_205709_(SoundEvent.m_262856_(INLINE, 12.5f));
        // Ordinary non-player Entity instance; never spawned or put in the level.
        var detached = new ArmorStand(server.m_129783_(), 0, 0, 0);
        detached.m_20234_(ENTITY_ID);
        var manifest = new StringBuilder("file\tmode\tholder\tname\tregistryId\twireHolder\tbodyBytes\n");
        write(out, manifest, registered, REGISTERED, id, detached);
        write(out, manifest, direct, INLINE, -1, detached);
        Files.writeString(out.resolve("stock-sound.tsv"), manifest, StandardOpenOption.CREATE_NEW);
    }

    private static void writeAuthority(Path out, Registry<SoundEvent> builtin) throws Exception {
        var forge = (ForgeRegistry<SoundEvent>) ForgeRegistries.SOUND_EVENTS;
        var snapshot = forge.makeSnapshot();
        var keys = builtin.m_6566_();
        if (!forge.getRegistryName().toString().equals("minecraft:sound_event") || keys.size() != COUNT
            || !keys.equals(forge.getKeys()) || !keys.equals(snapshot.ids.keySet())
            || !snapshot.aliases.isEmpty() || !snapshot.overrides.isEmpty() || !snapshot.blocked.isEmpty()) throw bad();
        var ids = new HashSet<Integer>();
        var holderIds = builtin.m_206115_();
        if (holderIds.m_13562_() != COUNT) throw bad();
        var rows = new StringBuilder("name\tid\n");
        for (var key : keys.stream().sorted(Comparator.comparing(Object::toString)).toList()) {
            String name = key.toString();
            var value = forge.getValue(key);
            int id = snapshot.ids.getInt(key);
            if (name.length() > 256 || !RESOURCE.matcher(name).matches() || value == null
                || id < 0 || id == Integer.MAX_VALUE || !ids.add(id) || forge.getID(key) != id
                || forge.getID(value) != id || forge.getValue(id) != value || !key.equals(forge.getKey(value))
                || builtin.m_7745_(key) != value || builtin.m_7447_(value) != id
                || builtin.m_7942_(id) != value || !key.equals(builtin.m_7981_(value))) throw bad();
            var holder = builtin.m_203636_(builtin.m_7854_(value).orElseThrow()).orElseThrow();
            if (holder.m_203334_() != value || holderIds.m_7447_(holder) != id
                || holderIds.m_7942_(id) != holder) throw bad();
            rows.append(name).append('\t').append(id).append('\n');
        }
        if (rows.length() > 1024 * 1024) throw bad();
        Files.writeString(out.resolve("stock-sound-authority.tsv"), rows, StandardCharsets.US_ASCII, StandardOpenOption.CREATE_NEW);
    }

    private static void write(Path out, StringBuilder manifest, Holder<SoundEvent> sample,
        ResourceLocation name, int id, ArmorStand sandboxEntity) throws Exception {
        boolean registered = id >= 0;
        String holder = registered ? "registered" : "inline";
        int wire = registered ? id + 1 : 0;
        for (boolean entity : new boolean[]{false, true}) {
            String mode = entity ? "entity" : "position";
            String file = "stock-sound-" + mode + "-" + holder + ".bin";
            var first = new FriendlyByteBuf(Unpooled.buffer(64, 512));
            var second = new FriendlyByteBuf(Unpooled.buffer(64, 512));
            try {
                if (entity) new ClientboundSoundEntityPacket(sample, SOURCE, sandboxEntity, VOLUME, PITCH, SEED).m_5779_(first);
                else new ClientboundSoundPacket(sample, SOURCE, 1.25d, 64.5d, -2.75d, VOLUME, PITCH, SEED).m_5779_(first);
                byte[] body = ByteBufUtil.getBytes(first);
                if (first.m_130242_() != wire) throw bad();
                first.readerIndex(0);
                if (entity) {
                    var restored = new ClientboundSoundEntityPacket(first);
                    verifyHolder(restored.m_263456_(), name, registered);
                    if (restored.m_133429_() != SOURCE || restored.m_133430_() != ENTITY_ID
                        || restored.m_133431_() != VOLUME || restored.m_133432_() != PITCH
                        || restored.m_237837_() != SEED) throw bad();
                    restored.m_5779_(second);
                } else {
                    var restored = new ClientboundSoundPacket(first);
                    verifyHolder(restored.m_263229_(), name, registered);
                    if (restored.m_133458_() != SOURCE || restored.m_133459_() != 1.25d
                        || restored.m_133460_() != 64.5d || restored.m_133461_() != -2.75d
                        || restored.m_133462_() != VOLUME || restored.m_133463_() != PITCH
                        || restored.m_237848_() != SEED) throw bad();
                    restored.m_5779_(second);
                }
                if (first.isReadable() || !Arrays.equals(body, ByteBufUtil.getBytes(second))) throw bad();
                Files.write(out.resolve(file), body, StandardOpenOption.CREATE_NEW);
                manifest.append(file).append('\t').append(mode).append('\t').append(holder).append('\t').append(name)
                    .append('\t').append(id).append('\t').append(wire).append('\t').append(body.length).append('\n');
            } finally { first.release(); second.release(); }
        }
    }

    private static void verifyHolder(Holder<SoundEvent> got, ResourceLocation name, boolean registered) {
        if (!name.equals(got.m_203334_().m_11660_()) || got.m_203543_().isPresent() != registered
            || (!registered && got.m_203334_().m_215668_(0.125f) != 12.5f)) throw bad();
    }

    private static IllegalStateException bad() { return new IllegalStateException("Unexpected stock sound writer"); }
}
