package omniforge.fixture;

import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.NetworkRegistry;
import net.minecraftforge.network.simple.SimpleChannel;

/** Disposable Forge-only encoder probe. It never opens or uses a player connection. */
@Mod("omni_pw2_tweaks_probe")
public final class Pw2TweaksProbe {
    private static final String MOD = "me.muksc.tacztweaks";
    private static final String MOD_CONFIG = MOD + ".config.";
    private static final String STOCK_TWEAKS_SHA = "4e7b251931d0486e2839c4cb004dd13fc83b9f2a0a548b71d715ac9cb449f581";
    public Pw2TweaksProbe() { MinecraftForge.EVENT_BUS.addListener(this::onStarted); }

    private void onStarted(ServerStartedEvent event) {
        try {
            var settings = new java.util.Properties();
            try (var in = Files.newInputStream(Path.of("server.properties"))) { settings.load(in); }
            Path target = Path.of("stock-tweaks-and-tacz.tsv");
            if (!"127.0.0.1".equals(settings.getProperty("server-ip")) ||
                !"pw2-tweaks-probe".equals(settings.getProperty("level-name")) ||
                !"true".equals(settings.getProperty("online-mode")) ||
                !"true".equals(settings.getProperty("enforce-secure-profile")) ||
                !"true".equals(settings.getProperty("white-list")) ||
                !"true".equals(settings.getProperty("enforce-whitelist")) ||
                !"false".equals(settings.getProperty("enable-rcon")) ||
                Files.exists(target)) throw new IllegalStateException("fresh disposable authenticated loopback required");
            List<String> rows = new ArrayList<>();
            var seen = new HashSet<String>();
            var g = NetworkRegistry.class.getDeclaredMethod("gatherLoginPayloads", NetworkDirection.class, boolean.class);
            if (!g.trySetAccessible()) throw new IllegalAccessException();
            for (var item : (List<?>) g.invoke(null, NetworkDirection.LOGIN_TO_CLIENT, false)) {
                var p = (NetworkRegistry.LoginPayload)item;
                String channel = p.getChannelName().toString();
                if (!channel.equals("tacz:handshake") && !channel.equals("tacztweaks:handshake")) continue;
                if (!seen.add(channel) || p.needsResponse() != channel.equals("tacz:handshake")) {
                    throw new IllegalStateException("unexpected login channel fixture");
                }
                int n = p.getData().readableBytes();
                if (n != (channel.equals("tacz:handshake") ? 400 : 443)) throw new IllegalStateException("Unexpected stock frame size");
                byte[] bytes = new byte[n];
                p.getData().getBytes(p.getData().readerIndex(), bytes);
                String sha = digest(bytes);
                if (channel.equals("tacztweaks:handshake") && !STOCK_TWEAKS_SHA.equals(sha)) {
                    throw new IllegalStateException("non-stock Tweaks test configuration");
                }
                rows.add(channel + "\t" + p.needsResponse() + "\t" + sha + "\t" + HexFormat.of().formatHex(bytes));
            }
            if (seen.size() != 2) throw new IllegalStateException("missing stock login fixture");
            Class<?> configType = Class.forName(MOD_CONFIG + "Config");
            Class<?> indexed = Class.forName(MOD_CONFIG + "sync.SyncableEntryAddable");
            Class<?> entryType = Class.forName(MOD_CONFIG + "sync.SyncableConfigEntry");
            describe(configType.getField("INSTANCE").get(null), indexed, entryType, "", rows, 0);
            var handler = Class.forName("com.tacz.guns.network.NetworkHandler");
            var field = handler.getDeclaredField("HANDSHAKE_CHANNEL");
            if (!field.trySetAccessible()) throw new IllegalAccessException();
            var channel = (SimpleChannel)field.get(null);
            var ack = Class.forName("com.tacz.guns.network.message.handshake.Acknowledge").getConstructor().newInstance();
            FriendlyByteBuf out = new FriendlyByteBuf(Unpooled.buffer());
            try {
                channel.encodeMessage(ack, out);
                rows.add("tacz:ack-encoder\t" + hex(out));
            } finally { out.release(); }
            Path staged = Files.createTempFile(Path.of("."), ".pw2-tweaks-", ".part");
            try {
                Files.write(staged, rows);
                Files.move(staged, target, StandardCopyOption.ATOMIC_MOVE);
            } finally { Files.deleteIfExists(staged); }
        } catch (Exception error) {
            // Report only the error type; do not spill arbitrary server data.
            throw new IllegalStateException("Local packet probe failed: " + error.getClass().getSimpleName());
        }
    }

    private static void describe(Object config, Class<?> indexed, Class<?> entryType, String prefix,
                                 List<String> rows, int depth) throws Exception {
        if (depth > 8) throw new IllegalStateException("Unexpected nested config");
        for (var entry : (List<?>) indexed.getMethod("getSyncableEntries").invoke(config)) {
            var value = entryType.getMethod("getSyncedValue").invoke(entry);
            String key = prefix + entryType.getMethod("fieldName").invoke(entry);
            if (key.length() > 200 || !key.matches("[A-Za-z0-9_.]+") || rows.size() > 128) {
                throw new IllegalStateException("unexpected stock config schema");
            }
            if (indexed.isInstance(value)) {
                describe(value, indexed, entryType, key + ".", rows, depth + 1);
                continue;
            }
            FriendlyByteBuf out = new FriendlyByteBuf(Unpooled.buffer());
            try {
                entryType.getMethod("encode", FriendlyByteBuf.class).invoke(entry, out);
                rows.add(key + "\t" + (value == null ? "null" : value.getClass().getSimpleName()) + "\t" + hex(out));
            } finally { out.release(); }
        }
    }

    private static String hex(FriendlyByteBuf buffer) {
        if (buffer.readableBytes() > 2048) throw new IllegalStateException("Unexpectedly large entry");
        byte[] bytes = new byte[buffer.readableBytes()];
        buffer.getBytes(buffer.readerIndex(), bytes);
        return HexFormat.of().formatHex(bytes);
    }

    private static String digest(byte[] bytes) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    }
}
