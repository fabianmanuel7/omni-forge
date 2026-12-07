package omniforge.fixture;

import java.io.IOException;
import java.lang.reflect.InvocationTargetException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import java.util.Properties;
import java.util.Set;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.NetworkRegistry;

/** One-shot, disposable-server metadata capture. Never connects a client. */
final class Pw2LoginManifest {
    private Pw2LoginManifest() {}
    private static final Set<String> INDEXED = Set.of("fml:handshake", "framework:handshake");
    private static final Path RESULT = Path.of("pw2-login-manifest.tsv");
    private static final Path FAILED = Path.of("pw2-login-manifest.failed");
    static void ifRequested() {
        if (!"1".equals(System.getenv("OMNI_PW2_EXPORT_LOGIN_MANIFEST"))) return;
        try {
            Properties properties = new Properties();
            try (var in = Files.newBufferedReader(Path.of("server.properties"), StandardCharsets.UTF_8)) {
                properties.load(in);
            }
            if (!"1".equals(System.getenv("OMNI_PW2_EXPORT_REGISTRIES")) ||
                !"127.0.0.1".equals(properties.getProperty("server-ip")) ||
                !"pw2-status-fixture".equals(properties.getProperty("level-name")) ||
                !"true".equals(properties.getProperty("online-mode")) ||
                !"true".equals(properties.getProperty("enforce-secure-profile")) ||
                !"true".equals(properties.getProperty("white-list")) ||
                !"true".equals(properties.getProperty("enforce-whitelist")) ||
                !"false".equals(properties.getProperty("enable-rcon")) ||
                Files.exists(RESULT) || Files.exists(FAILED)) {
                throw new IllegalStateException("Not a fresh isolated fixture");
            }
            write();
        } catch (Exception | LinkageError failure) {
            Throwable cause = failure instanceof InvocationTargetException && failure.getCause() != null
                ? failure.getCause() : failure;
            if (cause instanceof VirtualMachineError fatal) throw fatal;
            if (cause instanceof ThreadDeath fatal) throw fatal;
            // Do not log arbitrary mod error text, message context, config or packet bytes.
            try {
                Files.writeString(FAILED, cause.getClass().getSimpleName().replaceAll("[^A-Za-z0-9_$]", "_") + "\n",
                    StandardCharsets.UTF_8, StandardOpenOption.CREATE_NEW);
            } catch (IOException ignored) {
                System.err.println("PW2 login manifest failed; could not save diagnostic marker");
            }
        }
    }

    private static void write() throws Exception {
        // Forge 47.4.20's HandshakeHandler uses this collector with false for a dedicated server.
        // This invokes the installed mods' *real* packet suppliers, which may allocate, consult
        // runtime registries, or fail. Only invoke once inside the disposable server, never live.
        var gather = NetworkRegistry.class.getDeclaredMethod("gatherLoginPayloads", NetworkDirection.class, boolean.class);
        if (!gather.trySetAccessible()) throw new IllegalAccessException("Cannot open Forge collector");
        Object result = gather.invoke(null, NetworkDirection.LOGIN_TO_CLIENT, false);
        if (!(result instanceof List<?> packets) || packets.isEmpty() || packets.size() > 2048)
            throw new IllegalStateException("Unexpected login payload count");
        var digest = MessageDigest.getInstance("SHA-256");
        byte[] scratch = new byte[8192];
        long total = 0;
        StringBuilder rows = new StringBuilder("sequence\tchannel\tdiscriminator\tneeds_response\tbytes\tsha256\n");
        for (int i = 0; i < packets.size(); i++) {
            if (!(packets.get(i) instanceof NetworkRegistry.LoginPayload packet))
                throw new IllegalStateException("Unknown payload type");
            String channel = packet.getChannelName().toString();
            if (channel.length() > 256 || !channel.matches("[a-z0-9_.-]+:[a-z0-9_./-]+"))
                throw new IllegalStateException("Unexpected channel");
            var buf = packet.getData();
            int length = buf.readableBytes(), start = buf.readerIndex();
            if (length > 16 * 1024 * 1024 || (total += length) > 128L * 1024 * 1024)
                throw new IllegalStateException("Payload capture limits exceeded");
            String id = length > 0 && INDEXED.contains(channel) ? Integer.toString(buf.getUnsignedByte(start)) : "-";
            for (int offset = 0; offset < length;) {
                int n = Math.min(scratch.length, length - offset);
                buf.getBytes(start + offset, scratch, 0, n);
                digest.update(scratch, 0, n);
                offset += n;
            }
            // Absolute reads leave reader and writer indices untouched; buffer ownership belongs
            // to Forge or its suppliers. No slices, raw payloads or message-context strings saved.
            rows.append(i).append('\t').append(channel).append('\t').append(id).append('\t')
                .append(packet.needsResponse()).append('\t').append(length).append('\t')
                .append(HexFormat.of().formatHex(digest.digest())).append('\n');
            if (rows.length() > 262144) throw new IllegalStateException("Oversized manifest");
        }
        Path staged = Files.createTempFile(Path.of("."), ".pw2-login-", ".part");
        try {
            Files.writeString(staged, rows, StandardCharsets.US_ASCII);
            Files.move(staged, RESULT, StandardCopyOption.ATOMIC_MOVE);
        } finally { Files.deleteIfExists(staged); }
    }
}
