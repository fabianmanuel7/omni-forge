package omniforge.fixture;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.StringJoiner;

// Read-only check of the original, already-loaded Additional Enchanted Miner SERVER spec.
// Never sets a holder, touches a machine, changes a config, or exports raw entries.
final class Pw2QuarryPlusConfigProbe {
    private static final String KEY = "unworkableDimensions";
    static String digest(Object value) throws Exception {
        if (!(value instanceof List<?> strings) || strings.size() > 128)
            throw new IllegalStateException("Unsupported QuarryPlus list");
        StringJoiner out = new StringJoiner(",", "unworkableDimensions=L:[", "]\n");
        for (Object elem : strings) {
            if (!(elem instanceof String s) || s.length() > 255 ||
                !s.matches("(?:[a-z0-9_.-]+:)?[a-z0-9/._-]+"))
                throw new IllegalStateException("Unsupported QuarryPlus dimension");
            out.add("\"" + s + "\"");
        }
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
            .digest(out.toString().getBytes(StandardCharsets.UTF_8)));
    }
    // Optional detached NightConfig differential: exactly one bounded TOML
    // document on stdin; output only its canonical typed digest.
    public static void main(String[] args) throws Exception {
        byte[] bytes = System.in.readNBytes(16385);
        if (bytes.length == 0 || bytes.length > 16384) throw new IllegalStateException("Bounds");
        String text = StandardCharsets.UTF_8.newDecoder()
            .decode(java.nio.ByteBuffer.wrap(bytes)).toString();
        Object parser = Class.forName("com.electronwill.nightconfig.toml.TomlParser")
            .getConstructor().newInstance();
        Object data = Class.forName("com.electronwill.nightconfig.core.io.ConfigParser")
            .getMethod("parse", String.class).invoke(parser, text);
        Class<?> doc = Class.forName("com.electronwill.nightconfig.core.UnmodifiableConfig");
        if (((Number)doc.getMethod("size").invoke(data)).intValue() != 1)
            throw new IllegalStateException("Unsupported QuarryPlus shape");
        System.out.println(digest(doc.getMethod("get", List.class).invoke(data, List.of(KEY))));
    }
    static void capture(Path outputDir) throws Exception {
        Class<?> tracker = Class.forName("net.minecraftforge.fml.config.ConfigTracker");
        Object config = ((Map<?,?>)tracker.getMethod("fileMap")
            .invoke(tracker.getField("INSTANCE").get(null))).get("quarryplus-server.toml");
        if (config == null) throw new IllegalStateException("Missing registered QuarryPlus config");
        Class<?> c = config.getClass();
        Object spec = c.getMethod("getSpec").invoke(config);
        if (!"quarryplus".equals(c.getMethod("getModId").invoke(config)) ||
            !"SERVER".equals(((Enum<?>)c.getMethod("getType").invoke(config)).name()) ||
            !Boolean.TRUE.equals(spec.getClass().getMethod("isLoaded").invoke(spec)))
            throw new IllegalStateException("Unloaded or incorrect QuarryPlus config");
        Object data = c.getMethod("getConfigData").invoke(config);
        Class<?> doc = Class.forName("com.electronwill.nightconfig.core.UnmodifiableConfig");
        Object live = Class.forName("com.yogpc.qp.QuarryPlus").getField("serverConfig").get(null);
        Object machine = live.getClass().getField("machineWork").get(live);
        Object holder = machine.getClass().getField(KEY).get(machine);
        if (!List.of(KEY).equals(holder.getClass().getMethod("getPath").invoke(holder)) ||
            ((Number)doc.getMethod("size").invoke(data)).intValue() != 1)
            throw new IllegalStateException("Unexpected QuarryPlus config shape");
        String result = digest(holder.getClass().getMethod("get").invoke(holder));
        String parsed = digest(doc.getMethod("get", List.class).invoke(data, List.of(KEY)));
        if (!parsed.equals(result)) throw new IllegalStateException("Different QuarryPlus holder value");
        Files.writeString(outputDir.resolve("quarryplus-config-loaded.sha256"), result + "\n",
            StandardCharsets.US_ASCII, StandardOpenOption.CREATE_NEW);
    }
}
