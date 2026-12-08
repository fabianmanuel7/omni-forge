package omniforge.fixture;

import com.electronwill.nightconfig.toml.TomlParser;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.network.HandshakeMessages.S2CConfigData;
import net.minecraftforge.network.NetworkRegistry;

import static java.nio.charset.StandardCharsets.US_ASCII;
import static java.nio.charset.StandardCharsets.UTF_8;

/** Passive inspection of the stock Forge queue in the throwaway lab. No config applies or network handlers. */
final class Pw2ForgeConfigQueueProbe {
    private static final int FIRST = 32, AFTER = 68, MAX_FRAME = 64 * 1024, MAX_TOTAL = 256 * 1024;
    private static final String FML = "fml:handshake";
    private static final Set<String> EXPECTED_FILES = Set.of(
        "quarryplus-server.toml", "sophisticatedstorage-server.toml", "wan_ancient_beasts-server.toml",
        "charginggadgets-server.toml", "mutantmonsters-server.toml", "create_hypertube-server.toml",
        "create_enchantment_industry-server.toml", "netherchested-server.toml", "create-server.toml", "exposure-server.toml",
        "puzzlesapi-iteminteractions-server.toml", "railways-server.toml", "forge-server.toml",
        "smallships-server.toml", "lrtactical-server.toml", "securitycraft-server.toml", "copycats-server.toml",
        "illagerinvasion-server.toml", "block_factorys_bosses-server.toml", "lost_aether_content-server.toml", "aether-server.toml",
        "easyanvils-server.toml", "inventorysorter-server.toml", "curios-server.toml", "journeymap-server.toml",
        "barteringstation-server.toml", "elevatorid-server.toml", "toms_storage-server.toml", "sophisticatedbackpacks-server.toml",
        "universalbonemeal-server.toml", "tradingpost-server.toml", "corpse-server.toml", "xptome-server.toml",
        "easymagic-server.toml", "tacz-server.toml", "signpost-server.toml");

    // Uses the real queue already constructed by the stock Forge supplier.
    static void capture(List<?> queue, Path out) throws Exception {
        check(queue.size() == 73 && EXPECTED_FILES.size() == AFTER - FIRST, "queue size");
        expect(queue, 0, "tacz:handshake", 2, true);
        expect(queue, 1, "tacztweaks:handshake", 0, false);
        var display = expect(queue, 2, FML, 5, false);
        expect(queue, 3, FML, 1, true);
        for (int position = 4; position < FIRST; position++) expect(queue, position, FML, 3, true);
        for (int position = AFTER; position < 72; position++) expect(queue, position, "framework:handshake", 3, true);
        expect(queue, 72, "backpacked:play", 28, true);
        int displaySize = display.getData().readableBytes();
        check(displaySize > 1 && displaySize <= MAX_FRAME, "display metadata body bounds");

        var encoder = S2CConfigData.class.getDeclaredMethod("encode", FriendlyByteBuf.class);
        check(encoder.trySetAccessible(), "original config encoder");
        var expected = new HashSet<>(EXPECTED_FILES);
        var samples = new ByteArrayOutputStream(128 * 1024);
        var rows = new StringBuilder();
        int configBytes = 0;
        for (int idx = FIRST; idx < AFTER; idx++) {
            var nativeFrame = expect(queue, idx, FML, 4, true).getData();
            int bytes = nativeFrame.readableBytes();
            check(bytes >= 5 && bytes <= MAX_FRAME && samples.size() + bytes <= MAX_TOTAL, "config frame size");
            byte[] body = ByteBufUtil.getBytes(nativeFrame);
            var input = new FriendlyByteBuf(Unpooled.wrappedBuffer(body));
            var output = new FriendlyByteBuf(Unpooled.buffer(Math.min(bytes + 8, MAX_FRAME), MAX_FRAME));
            try {
                check(input.readUnsignedByte() == 4, "config discriminator");
                var decoded = S2CConfigData.decode(input);
                check(!input.isReadable(), "original config reader cursor");
                String name = decoded.getFileName();
                byte[] config = decoded.getBytes();
                check(expected.remove(name) && config.length > 0 && config.length < bytes
                    && (configBytes += config.length) <= MAX_TOTAL, "config name/data bounds");
                var text = UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(config)).toString();
                // The original NightConfig syntax parser only. No ModConfig, config holder, file loader or state application.
                new TomlParser().parse(text);

                output.writeByte(4);
                encoder.invoke(decoded, output);
                check(Arrays.equals(body, ByteBufUtil.getBytes(output)), "original config rewrite");
                samples.writeBytes(body);
                rows.append(idx).append('\t').append(name).append('\t').append(body.length).append('\t')
                    .append(config.length).append('\t').append(sha(body)).append('\t').append(sha(config)).append('\n');
            } finally { input.release(); output.release(); }
        }
        check(expected.isEmpty(), "missing config frames");
        if ("1".equals(System.getenv("OMNI_PW2_TOMS_CONFIG_VIEW"))) Pw2SmallServerConfigProbe.captureTomsView(out);
        if ("1".equals(System.getenv("OMNI_PW2_LRT_CONFIG_VIEW"))) Pw2SmallServerConfigProbe.captureLrtView(out);
        if ("1".equals(System.getenv("OMNI_PW2_CORPSE_CONFIG_VIEW"))) Pw2SmallServerConfigProbe.captureCorpseView(out);
        var manifest = "queueIndex\tname\tbodyBytes\tconfigBytes\tbodySha256\tconfigSha256\n" + rows;
        var totals = "frames\tbodyBytes\tconfigBytes\torderedRowsSha256\n"
            + (AFTER - FIRST) + "\t" + samples.size() + "\t" + configBytes + "\t" + sha(rows.toString().getBytes(US_ASCII)) + "\n";
        Files.writeString(out.resolve("forge-config-queue.tsv"), manifest, US_ASCII, StandardOpenOption.CREATE_NEW);
        Files.writeString(out.resolve("forge-config-queue-summary.tsv"), totals, US_ASCII, StandardOpenOption.CREATE_NEW);
        // Local disposable test data only; never commit or upload either binary.
        Files.write(out.resolve("forge-config-queue-data.bin"), samples.toByteArray(), StandardOpenOption.CREATE_NEW);
        Files.write(out.resolve("early-fml-display.bin"), ByteBufUtil.getBytes(display.getData()), StandardOpenOption.CREATE_NEW);
    }

    private static NetworkRegistry.LoginPayload expect(List<?> queue, int idx, String channel, int disc, boolean response) {
        if (!(queue.get(idx) instanceof NetworkRegistry.LoginPayload frame)) throw new IllegalStateException("Unexpected queue payload");
        check(frame.needsResponse() == response && frame.getChannelName().toString().equals(channel), "queue phase");
        var raw = frame.getData();
        check(raw.isReadable() && raw.getUnsignedByte(raw.readerIndex()) == disc, "queue discriminator");
        return frame;
    }

    private static String sha(byte[] bytes) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    }

    private static void check(boolean condition, String label) {
        if (!condition) throw new IllegalStateException("Unexpected PW2 Forge config queue " + label);
    }
}
