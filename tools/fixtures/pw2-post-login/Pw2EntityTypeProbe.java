package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.UUID;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.core.registries.Registries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundAddEntityPacket;
import net.minecraft.resources.ResourceKey;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.phys.Vec3;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;
import net.minecraftforge.registries.RegistryManager;

/** Original registered types and detached spawn-format bodies. No entity is created or added and no handler is called. */
final class Pw2EntityTypeProbe {
    static void capture(Path out) throws Exception {
        var key = Registries.f_256939_;
        var builtin = BuiltInRegistries.f_256780_;
        ForgeRegistry<EntityType<?>> registry = RegistryManager.ACTIVE.getRegistry(key.m_135782_());
        check("minecraft:entity_type".equals(key.m_135782_().toString()) && key.equals(builtin.m_123023_())
                && registry != null && registry == ForgeRegistries.ENTITY_TYPES
                && key.m_135782_().equals(registry.getRegistryName()), "registry");
        var snap = registry.makeSnapshot();
        check(snap.ids.size() == 1216 && registry.getKeys().equals(snap.ids.keySet())
                && registry.getKeys().equals(builtin.m_6566_()) && snap.aliases.isEmpty()
                && snap.overrides.isEmpty() && snap.blocked.isEmpty(), "snapshot");
        var ids = new HashSet<Integer>();
        var authority = new StringBuilder("name\tid\n");
        for (var name : registry.getKeys().stream().sorted(Comparator.comparing(ResourceLocation::toString)).toList()) {
            var type = registry.getValue(name);
            int id = registry.getID(name);
            var resourceKey = ResourceKey.m_135785_(key,name);
            var holder = builtin.m_203636_(resourceKey).orElseThrow();
            check(holder.m_203633_() && resourceKey.equals(holder.m_205785_()) && holder.m_203334_() == type
                    && builtin.m_203300_(id).orElseThrow() == holder && type != null && id >= 0 && ids.add(id)
                    && registry.getID(type) == id && registry.getValue(id) == type && name.equals(registry.getKey(type))
                    && snap.ids.containsKey(name) && snap.ids.getInt(name) == id && builtin.m_7745_(name) == type
                    && builtin.m_7942_(id) == type && builtin.m_7447_(type) == id && name.equals(builtin.m_7981_(type))
                    && name.equals(EntityType.m_20613_(type)), "identity " + name);
            authority.append(name).append('\t').append(id).append('\n');
        }

        var rows = new StringBuilder("specimen\tname\tid\ttoken\tuuid\tx\ty\tz\tpitch\tyaw\theadYaw\tdata\tmotionX\tmotionY\tmotionZ\toffset\tbytes\tsha256\n");
        var bodies = new ByteArrayOutputStream(128);
        sample(registry,rows,bodies,"bee","minecraft:bee",27,"00000000-0000-4000-8000-000000000001",
                1.25,64.0,-3.5,32,-64,0,0,1000,0,-2000);
        sample(registry,rows,bodies,"grottoceratops","alexscaves:grottoceratops",310,"00000000-0000-4000-8000-000000000002",
                -8.75,72.5,10.25,-32,96,-128,0,4000,-1000,2000);
        Files.writeString(out.resolve("pw2-entity-type-authority.tsv"),authority,StandardOpenOption.CREATE_NEW);
        Files.writeString(out.resolve("pw2-entity-type-samples.tsv"),rows,StandardOpenOption.CREATE_NEW);
        Files.write(out.resolve("pw2-entity-type-data.bin"),bodies.toByteArray(),StandardOpenOption.CREATE_NEW);
    }

    private static float angle(int encoded) { return encoded * 360.0f / 256.0f; }

    private static void sample(ForgeRegistry<EntityType<?>> registry, StringBuilder rows, ByteArrayOutputStream bodies,
            String specimen, String name, int token, String uuidText, double x, double y, double z,
            int pitch, int yaw, int headYaw, int data, int mx, int my, int mz) throws Exception {
        var location = ResourceLocation.m_135820_(name);
        check(registry.getKeys().contains(location), "missing sample " + name);
        var type = registry.getValue(location);
        int id = registry.getID(location);
        var uuid = UUID.fromString(uuidText);
        var motion = new Vec3(mx / 8000.0,my / 8000.0,mz / 8000.0);
        var buf = new FriendlyByteBuf(Unpooled.buffer(64,128));
        var again = new FriendlyByteBuf(Unpooled.buffer(64,128));
        try {
            new ClientboundAddEntityPacket(token,uuid,x,y,z,angle(pitch),angle(yaw),type,data,motion,angle(headYaw))
                .m_5779_(buf);
            byte[] bytes = ByteBufUtil.getBytes(buf);
            check(buf.m_130242_() == token && buf.m_130259_().equals(uuid) && buf.m_130242_() == id
                    && buf.readDouble() == x && buf.readDouble() == y && buf.readDouble() == z && buf.readByte() == pitch
                    && buf.readByte() == yaw && buf.readByte() == headYaw && buf.m_130242_() == data
                    && buf.readShort() == mx && buf.readShort() == my && buf.readShort() == mz && !buf.isReadable(),
                    "wire shape " + name);
            buf.readerIndex(0);
            var parsed = new ClientboundAddEntityPacket(buf);
            check(!buf.isReadable() && parsed.m_131496_() == token && parsed.m_131499_().equals(uuid)
                    && parsed.m_131508_() == type && parsed.m_131500_() == x && parsed.m_131501_() == y && parsed.m_131502_() == z
                    && parsed.m_237566_() == angle(pitch) && parsed.m_237567_() == angle(yaw) && parsed.m_237568_() == angle(headYaw)
                    && parsed.m_131509_() == data && parsed.m_131503_() == motion.m_7096_()
                    && parsed.m_131504_() == motion.m_7098_() && parsed.m_131505_() == motion.m_7094_(), "wire value " + name);
            parsed.m_5779_(again);
            check(Arrays.equals(bytes,ByteBufUtil.getBytes(again)), "wire rewrite " + name);
            int offset = bodies.size();
            bodies.writeBytes(bytes);
            String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
            rows.append(specimen).append('\t').append(name).append('\t').append(id).append('\t').append(token)
                    .append('\t').append(uuid).append('\t').append(x).append('\t').append(y).append('\t').append(z)
                    .append('\t').append(pitch).append('\t').append(yaw).append('\t').append(headYaw).append('\t')
                    .append(data).append('\t').append(mx).append('\t').append(my).append('\t').append(mz).append('\t')
                    .append(offset).append('\t').append(bytes.length).append('\t').append(hash).append('\n');
        } finally { again.release(); buf.release(); }
    }

    private static void check(boolean ok, String where) {
        if (!ok) throw new IllegalStateException("Unexpected stock entity type fixture: " + where);
    }
}
