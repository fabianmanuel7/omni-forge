package omniforge.fixture;

import io.netty.buffer.ByteBuf;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import net.minecraftforge.network.NetworkRegistry;

/** Stock Forge queue inventory, with opt-in raw registry frames for the disposable lab only. */
final class Pw2LoginRequirements {
    private final List<String> rows = new ArrayList<>();
    private final Set<String> advertised = new HashSet<>();
    private final Set<String> captured = new HashSet<>();
    private final Set<String> configs = new HashSet<>();
    private boolean modList;

    void accept(NetworkRegistry.LoginPayload payload) {
        if (!payload.getChannelName().toString().equals("fml:handshake")) return;
        // The Forge/network supplier remains responsible for this buffer.
        ByteBuf b = payload.getData().duplicate();
        int id = b.readUnsignedByte();
        if (id == 1) {
            if (modList || b.readableBytes() > 65536 || !payload.needsResponse()) fail();
            modList = true;
            int mods = varint(b, 1024);
            var modIds = new HashSet<String>();
            for (int i = 0; i < mods; i++) {
                String mod = ascii(b, "[a-z][a-z0-9_]{0,63}", 64);
                if (!modIds.add(mod)) fail();
            }
            int channels = varint(b, 4096);
            var channelIds = new HashSet<String>();
            for (int i = 0; i < channels; i++) {
                if (!channelIds.add(resource(b))) fail();
                int versionBytes = varint(b, 256);
                b.skipBytes(versionBytes);
            }
            rows.add("mod-list\t-\t" + mods + "\t" + channels);
            int regs = varint(b, 256);
            for (int i = 0; i < regs; i++) {
                String key = resource(b);
                if (!advertised.add(key)) fail();
                rows.add("registry-advertised\t" + key + "\t-\t-");
            }
            int data = varint(b, 128);
            var dataIds = new HashSet<String>();
            for (int i = 0; i < data; i++) {
                String key = resource(b);
                if (!dataIds.add(key)) fail();
                rows.add("datapack-registry\t" + key + "\t-\t-");
            }
            if (b.isReadable()) fail();
        } else if (id == 3) {
            if (!modList || !payload.needsResponse()) fail();
            int bytes = b.readableBytes() + 1;
            String name = resource(b);
            if (!advertised.contains(name) || !captured.add(name)) fail();
            int flag = b.readUnsignedByte();
            if (flag > 1) fail();
            int rowsInSnapshot = flag == 1 ? varint(b, 50000) : 0;
            if (flag == 0 && b.isReadable()) fail();
            rows.add("registry-frame\t" + name + "\t" + bytes + "\t" + rowsInSnapshot);
        } else if (id == 4) {
            if (!modList || !payload.needsResponse() || configs.size() >= 128) fail();
            String name = ascii(b, "[a-zA-Z0-9_./-]{1,128}", 128);
            if (!configs.add(name)) fail();
            int bytes = varint(b, 1048576);
            if (b.readableBytes() != bytes) fail();
            rows.add("forge-config\t" + name + "\t" + bytes + "\t-");
        }
    }

    void write(Path staged) throws IOException {
        if (!modList || !advertised.equals(captured) || configs.isEmpty()) fail();
        var lines = new ArrayList<String>();
        lines.add("kind\tname\tvalue\taux");
        lines.addAll(rows);
        Files.write(staged.resolve("requirements.tsv"), lines, StandardCharsets.US_ASCII);
    }

    static void writeRegistryFrames(List<?> queue, Path staged) throws IOException {
        int written = 0, total = 0;
        for (Object item : queue) {
            if (!(item instanceof NetworkRegistry.LoginPayload payload) ||
                !payload.getChannelName().toString().equals("fml:handshake")) continue;
            ByteBuf buf = payload.getData();
            int start = buf.readerIndex(), size = buf.readableBytes();
            if (size < 1 || buf.getUnsignedByte(start) != 3) continue;
            if (size > 1048576 || (total += size) > 4194304 || ++written > 28) fail();
            byte[] bytes = new byte[size];
            buf.getBytes(start, bytes);
            Files.write(staged.resolve("forge-registry-" + written + ".bin"), bytes);
        }
        if (written != 28) fail();
    }

    private static String resource(ByteBuf b) {
        return ascii(b, "[a-z0-9_.-]+:[a-z0-9_./-]+", 256);
    }

    private static String ascii(ByteBuf b, String expression, int max) {
        byte[] data = new byte[varint(b, max)];
        b.readBytes(data);
        String value = new String(data, StandardCharsets.US_ASCII);
        if (!value.matches(expression)) fail();
        return value;
    }

    private static int varint(ByteBuf b, int max) {
        long value = 0;
        for (int index = 0; index < 5; index++) {
            int n = b.readUnsignedByte();
            value |= (long)(n & 127) << (index * 7);
            if ((n & 128) == 0) {
                if (value > max || index > 0 && n == 0) fail();
                return (int)value;
            }
        }
        throw new IllegalStateException("Unexpected stock Forge integer");
    }

    private static void fail() { throw new IllegalStateException("Unexpected stock Forge login requirements"); }
}
