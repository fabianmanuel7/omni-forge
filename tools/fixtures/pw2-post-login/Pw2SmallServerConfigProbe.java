package omniforge.fixture;

import com.electronwill.nightconfig.core.UnmodifiableConfig;
import com.electronwill.nightconfig.toml.TomlParser;
import java.io.DataInputStream;
import java.io.EOFException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Map;
import java.util.TreeMap;

// Detached NightConfig oracle for only the small, passive TOML readers.
// Read length-bounded documents from stdin. Return typed projection digests,
// never filenames, configuration values, or parser exception text.
class Pw2SmallServerConfigProbe {
    // In the disposable stock exporter, observe already-loaded mod fields. No
    // simulated holder, config reload, disk modification or gameplay action.
    static void captureTomsView(java.nio.file.Path output) throws Exception {
        Class<?> type = Class.forName("com.tom.storagemod.Config");
        Object live = type.getMethod("get").invoke(null);
        var values = new TreeMap<String,String>();
        values.put("onlyTrims", type.getField("onlyTrims").getBoolean(live) ? "B:1" : "B:0");
        for (String key : new String[]{"invRange", "invConnectorMax", "wirelessRange",
                "advWirelessRange", "wirelessTermBeaconLvl", "wirelessTermBeaconLvlDim",
                "invLinkBeaconLvl", "invLinkBeaconLvlDim", "invDupScanSize"})
            values.put(key, "I:" + type.getField(key).getInt(live));
        java.nio.file.Files.writeString(output.resolve("toms-config-loaded.sha256"),
            digest(values) + "\n", StandardCharsets.US_ASCII, java.nio.file.StandardOpenOption.CREATE_NEW);
    }
    // Compare exactly the four original, already-loaded Forge SERVER holders.
    // No reload or set(): this is read-only in the disposable stock exporter.
    static void captureLrtView(java.nio.file.Path output) throws Exception {
        Class<?> type = Class.forName("me.xjqsh.lrtactical.config.ServerConfig");
        var fields = new TreeMap<String,String>();
        for (String[] row : new String[][]{
                {"flash shield.flash_shield_max_durability", "FLASH_SHIELD_MAX_DURABILITY"},
                {"flash shield.flash_shield_cooldown", "FLASH_SHIELD_COOLDOWN"},
                {"throwable.flash_shield_cooldown", "CROUCHING_INIT_SPEED_PERCENT"},
                {"melee.melee_max_target", "MELEE_MAX_TARGET_PER_PACKET"}}) {
            Object holder = type.getField(row[1]).get(null);
            Object value = holder.getClass().getMethod("get").invoke(holder);
            if (row[1].equals("CROUCHING_INIT_SPEED_PERCENT") && value instanceof Double n && Double.isFinite(n))
                fields.put(row[0], "D:" + HexFormat.of().toHexDigits(Double.doubleToRawLongBits(n)));
            else if (!row[1].equals("CROUCHING_INIT_SPEED_PERCENT") && value instanceof Integer n)
                fields.put(row[0], "I:" + n);
            else throw new IllegalStateException("Unexpected LRT holder type");
        }
        java.nio.file.Files.writeString(output.resolve("lrt-config-loaded.sha256"),
            digest(fields) + "\n", StandardCharsets.US_ASCII, java.nio.file.StandardOpenOption.CREATE_NEW);
    }
    // Read the ten already-loaded SERVER holders, not a second copy of TOML.
    static void captureCorpseView(java.nio.file.Path output) throws Exception {
        Object live = Class.forName("de.maxhenkel.corpse.Main").getField("SERVER_CONFIG").get(null);
        Class<?> type = Class.forName("de.maxhenkel.corpse.ServerConfig");
        var fields = new TreeMap<String,String>();
        for (String[] row : new String[][]{
                {"death_storage_duration", "maxDeathAge", "I"},
                {"corpse.skeleton_time", "corpseSkeletonTime", "I"},
                {"corpse.lie_on_face", "spawnCorpseOnFace", "B"},
                {"corpse.show_equipment", "renderEquipment", "B"},
                {"corpse.fall_into_void", "fallIntoVoid", "B"},
                {"corpse.lava_damage", "lavaDamage", "B"},
                {"corpse.access.only_owner", "onlyOwnerAccess", "B"},
                {"corpse.access.skeleton", "skeletonAccess", "B"},
                {"corpse.despawn.time", "corpseDespawnTime", "I"},
                {"corpse.despawn.force_time", "corpseForceDespawnTime", "I"}}) {
            Object holder = type.getField(row[1]).get(live);
            Object value = holder.getClass().getMethod("get").invoke(holder);
            if (row[2].equals("B") && value instanceof Boolean b)
                fields.put(row[0], b ? "B:1" : "B:0");
            else if (row[2].equals("I") && value instanceof Integer n)
                fields.put(row[0], "I:" + n);
            else throw new IllegalStateException("Unexpected Corpse holder type");
        }
        java.nio.file.Files.writeString(output.resolve("corpse-config-loaded.sha256"),
            digest(fields) + "\n", StandardCharsets.US_ASCII, java.nio.file.StandardOpenOption.CREATE_NEW);
    }
    private static String digest(Map<String,String> fields) throws Exception {
        var canonical = new StringBuilder();
        fields.forEach((k, v) -> canonical.append(k).append('=').append(v).append('\n'));
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
              .digest(canonical.toString().getBytes(StandardCharsets.UTF_8)));
    }
    private static void flatten(Map<String,String> fields, String path, UnmodifiableConfig doc) {
        for (var e : doc.entrySet()) {
            String key = path + e.getKey();
            Object value = e.getValue();
            if (value instanceof UnmodifiableConfig table) flatten(fields, key + ".", table);
            else if (key.equals("unworkableDimensions") && value instanceof java.util.List<?> list && list.size() <= 128) {
                var values = new java.util.StringJoiner(",", "[", "]");
                for (Object item : list) {
                    if (!(item instanceof String name) || name.length() > 255 ||
                        !name.matches("(?:[a-z0-9_.-]+:)?[a-z0-9/._-]+")) throw new IllegalArgumentException();
                    values.add("\"" + name + "\"");
                }
                fields.put(key, "L:" + values);
            }
            else if ((key.equals("blacklists.containerBlacklist") || key.equals("blacklists.slotBlacklist")) &&
                value instanceof java.util.List<?> list && list.size() <= 4096) {
                var values = new java.util.StringJoiner(",");
                for (Object item : list) {
                    if (!(item instanceof String row) || row.length() > 1024 || row.indexOf(0) >= 0)
                        throw new IllegalArgumentException();
                    values.add(HexFormat.of().formatHex(row.getBytes(StandardCharsets.UTF_8)));
                }
                fields.put(key, "S:" + list.size() + ":" + values);
            }
            else if (value instanceof Integer number) fields.put(key, "I:" + number);
            else if (value instanceof Boolean flag) fields.put(key, flag ? "B:1" : "B:0");
            else if (value instanceof Double number && Double.isFinite(number))
                fields.put(key, "D:" + HexFormat.of().toHexDigits(Double.doubleToRawLongBits(number)));
            else throw new IllegalArgumentException();
        }
    }
    public static void main(String[] args) {
        try {
            var in = new DataInputStream(System.in);
            int count = in.readInt();
            if (count < 1 || count > 32) throw new IllegalArgumentException();
            var lines = new StringBuilder();
            for (int i = 0; i < count; i++) {
                int len = in.readInt();
                if (len < 1 || len > 8192) throw new IllegalArgumentException();
                byte[] bytes = in.readNBytes(len);
                if (bytes.length != len) throw new EOFException();
                var doc = new TomlParser().parse(new String(bytes, StandardCharsets.UTF_8));
                var fields = new TreeMap<String,String>();
                flatten(fields, "", doc);
                lines.append(digest(fields)).append('\n');
            }
            if (in.read() != -1) throw new IllegalArgumentException();
            System.out.print(lines);
        } catch (Exception invalid) {
            System.err.println("Invalid NightConfig proof input");
            System.exit(1);
        }
    }
}
