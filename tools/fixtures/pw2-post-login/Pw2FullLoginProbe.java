package omniforge.fixture;

import com.mojang.serialization.Codec;
import com.mojang.serialization.DynamicOps;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import net.minecraft.core.BlockPos;
import net.minecraft.core.GlobalPos;
import net.minecraft.core.RegistryAccess;
import net.minecraft.core.RegistrySynchronization;
import net.minecraft.nbt.Tag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundLoginPacket;
import net.minecraft.server.players.PlayerList;
import net.minecraft.world.level.GameType;
import net.minecraftforge.server.ServerLifecycleHooks;

/** Native PLAY Login packet bodies. No network session, profile, player or transport framing. */
final class Pw2FullLoginProbe {
    private static final long SEED_SENTINEL = 0x0102030405060708L;
    // Observe the original writer's one NBT field, not a pattern match or a second encoding.
    private static final class FieldTrace extends FriendlyByteBuf {
        int start = -1, end = -1;
        FieldTrace() { super(Unpooled.buffer(65536, 2097152)); }
        @Override public <T> void m_266332_(DynamicOps<Tag> ops, Codec<T> codec, T value) {
            if (start != -1 || codec != RegistrySynchronization.f_244380_) throw new IllegalStateException();
            start = writerIndex();
            super.m_266332_(ops, codec, value);
            end = writerIndex();
        }
    }
    static void capture(Path out) throws Exception {
        var server = ServerLifecycleHooks.getCurrentServer();
        if (server == null) throw new IllegalStateException();
        // Exact cached synchronized view used by this stock PlayerList when constructing Login.
        var regField = PlayerList.class.getDeclaredField("f_256838_");
        if (!regField.trySetAccessible()) throw new IllegalAccessException();
        var access = (RegistryAccess.Frozen)regField.get(server.m_6846_());
        var level = server.m_129783_();
        var worlds = Set.copyOf(server.m_129784_());
        if (worlds.isEmpty() || !worlds.contains(level.m_46472_())) throw new IllegalStateException();
        byte[] field = null;
        var meta = new StringBuilder("file\tbodyBytes\tdimensionOffset\tdimensionBytes\tsuffixBytes\tworldCount\tregistryCount\tnativeReaderRemaining\n");
        for (boolean death : new boolean[]{false,true}) {
            Optional<GlobalPos> pos = death ? Optional.of(GlobalPos.m_122643_(level.m_46472_(), new BlockPos(-17,64,35))) : Optional.empty();
            String name = death ? "clientbound-login-death.bin" : "clientbound-login.bin";
            // Scalars are controlled serialization examples, NOT observations about a player's session.
            var p = new ClientboundLoginPacket(4242, false, GameType.SURVIVAL, null, worlds,
                access, level.m_220362_(), level.m_46472_(), SEED_SENTINEL, 20, 6, 5,
                false, true, false, false, pos, death ? 300 : 0);
            var buf = new FieldTrace();
            try {
                p.m_5779_(buf);
                int n = buf.writerIndex();
                if (buf.start <= 7 || buf.end <= buf.start || buf.end >= n) throw new IllegalStateException();
                byte[] frame = new byte[n]; buf.getBytes(0,frame);
                var parsed = new ClientboundLoginPacket(buf);
                if (buf.readableBytes() != 0 || parsed.f_132360_()!=4242 || parsed.f_132362_()
                    || parsed.f_132363_()!=GameType.SURVIVAL || parsed.f_132364_()!=null
                    || !parsed.f_132365_().equals(worlds) || !parsed.f_132367_().equals(level.m_220362_())
                    || !parsed.f_132368_().equals(level.m_46472_()) || parsed.f_132361_()!=SEED_SENTINEL
                    || parsed.f_132369_()!=20 || parsed.f_132370_()!=6 || parsed.f_195761_()!=5
                    || parsed.f_132371_() || !parsed.f_132372_() || parsed.f_132373_() || parsed.f_132374_()
                    || !parsed.f_238174_().equals(pos) || parsed.f_286971_()!=(death ? 300 : 0))
                    throw new IllegalStateException();
                var registryKeys = inventory(parsed.f_132366_());
                if (registryKeys.isEmpty() || !registryKeys.equals(inventory(access))) throw new IllegalStateException();
                var current = Arrays.copyOfRange(frame, buf.start, buf.end);
                if (field == null) field = current;
                else if (!Arrays.equals(field, current)) throw new IllegalStateException();
                Files.write(out.resolve(name), frame, StandardOpenOption.CREATE_NEW);
                meta.append(name).append('\t').append(n).append('\t').append(buf.start).append('\t')
                    .append(current.length).append('\t').append(n-buf.end).append('\t').append(worlds.size())
                    .append('\t').append(registryKeys.size()).append("\t0\n");
            } finally { buf.release(); }
        }
        Files.write(out.resolve("clientbound-login-dimension.nbt"), field, StandardOpenOption.CREATE_NEW);
        Files.writeString(out.resolve("clientbound-login.tsv"), meta, StandardOpenOption.CREATE_NEW);
    }
    private static Map<Object,Set<?>> inventory(RegistryAccess view) {
        Map<Object,Set<?>> out = new HashMap<>();
        view.m_206193_().forEach(e -> out.put(e.f_206233_(), Set.copyOf(e.f_206234_().m_6566_())));
        return out;
    }
}
