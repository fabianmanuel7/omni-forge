package omniforge.fixture;

import io.netty.buffer.Unpooled;
import java.io.IOException;
import java.lang.reflect.Field;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.List;
import java.util.HexFormat;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.network.simple.SimpleChannel;

/** Offline capture of the exact join producer's config registry, text source and registered writer. */
final class Pw2GlitchCoreProbe {
    static void capture(Path staged) throws ReflectiveOperationException, IOException {
        var sync = Class.forName("glitchcore.config.ConfigSync");
        var configs = (Map<?,?>) sync.getField("CONFIGS_BY_PATH").get(null);
        var root = "sereneseasons/";
        if (!configs.keySet().equals(Set.of(root + "seasons.toml", root + "fertility.toml"))) {
            throw new IllegalStateException("Unexpected GlitchCore Linux fixture config set");
        }
        var handler = sync.getField("packetHandler").get(null);
        // Use the transformed instance, not a fresh standalone encoder. Resolve by type in case Mixin renamed the field.
        SimpleChannel channel = null;
        for (Field f : handler.getClass().getDeclaredFields()) {
            if (f.getType() != SimpleChannel.class) continue;
            if (channel != null || !f.trySetAccessible()) throw new IllegalStateException("Ambiguous GlitchCore channel");
            channel = (SimpleChannel) f.get(handler);
        }
        if (channel == null) throw new IllegalStateException("No GlitchCore SimpleChannel");
        var ctor = Class.forName("glitchcore.network.SyncConfigPacket").getConstructor(String.class, byte[].class);
        var encodeConfig = Class.forName("glitchcore.config.Config").getMethod("encode");
        for (String label : new String[]{"seasons", "fertility"}) {
            String name = root + label + ".toml";
            byte[] data = ((String) encodeConfig.invoke(configs.get(name))).getBytes(StandardCharsets.UTF_8);
            if (data.length == 0 || data.length > 65536) throw new IllegalStateException("GlitchCore config bounds");
            var out = new FriendlyByteBuf(Unpooled.buffer(256, 65616));
            try {
                channel.encodeMessage(ctor.newInstance(name, data), out);
                int size = out.readableBytes();
                if (size <= data.length || out.getUnsignedByte(out.readerIndex()) != 1)
                    throw new IllegalStateException("Unexpected GlitchCore frame");
                byte[] frame = new byte[size];
                out.getBytes(out.readerIndex(), frame);
                Files.write(staged.resolve("glitchcore-config-" + label + ".bin"), frame, StandardOpenOption.CREATE_NEW);
                Files.writeString(staged.resolve("glitchcore-config-" + label + ".sha256"),
                    stateHash(label, configs.get(name)) + "\n", StandardOpenOption.CREATE_NEW);
            } finally { out.release(); }
        }
    }

    // Independent oracle: read loaded game fields, NOT the emitted TOML.
    // Include all records and exact Float.floatToIntBits rather than comparing rounded text.
    private static String stateHash(String label, Object config) throws ReflectiveOperationException {
        var cells = new TreeMap<String,String>();
        String[] names = label.equals("fertility")
            ? "seasonalCrops cropTooltips outOfSeasonCropBehavior undergroundFertilityLevel".split(" ")
            : "generateSnowAndIce changeWeatherFrequency dayDuration subSeasonDuration startingSubSeason progressSeasonWhileOffline changeGrassColor changeFoliageColor changeBirchColor".split(" ");
        var type = config.getClass();
        for (String name : names) cells.put(name, type.getField(name).get(config).toString());
        if (label.equals("seasons")) {
            var dimensions = (List<?>) type.getField("whitelistedDimensions").get(config);
            if (dimensions.size() > 64) throw new IllegalStateException("Too many stock dimensions");
            for (int i = 0; i < dimensions.size(); i++) cells.put("dimension." + i, (String) dimensions.get(i));
            var sub = Class.forName("sereneseasons.api.season.Season$SubSeason");
            var getter = type.getMethod("getSeasonProperties", sub);
            Object[] subs = sub.getEnumConstants();
            if (subs.length != 12) throw new IllegalStateException("Unknown subseason inventory");
            for (Object key : subs) {
                String season = ((Enum<?>) key).name();
                Object props = getter.invoke(config, key);
                var propsType = props.getClass();
                if (propsType.getMethod("subSeason").invoke(props) != key)
                    throw new IllegalStateException("Stock subseason mismatch");
                for (String name : ("meltChance meltRolls biomeTempAdjustment minRainTime maxRainTime minThunderTime "
                        + "maxThunderTime grassColour grassSaturation foliageColour foliageSaturation birchColor").split(" ")) {
                    Object v = propsType.getMethod(name).invoke(props);
                    cells.put(season + "." + name, v instanceof Float f
                        ? String.valueOf(Float.floatToIntBits(f)) : v.toString());
                }
            }
        }
        var payload = new StringBuilder();
        cells.forEach((k,v) -> payload.append(k).append('=').append(v).append('\n'));
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(
                payload.toString().getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException unreachable) { throw new AssertionError(unreachable); }
    }
}
