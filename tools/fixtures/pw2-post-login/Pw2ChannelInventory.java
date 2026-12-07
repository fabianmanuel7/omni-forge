package omniforge.fixture;

import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import net.minecraftforge.network.NetworkRegistry;
import net.minecraftforge.network.ServerStatusPing;
import net.minecraftforge.network.simple.SimpleChannel;

/**
 * Stock dedicated-server startup metadata, not a client handler, payload
 * generator, or support declaration. Never dispatches to a registered
 * listener, message codec, or play handler. Pinned to Forge 47.4.20.
 */
final class Pw2ChannelInventory {
    private static Object read(Class<?> owner, Object target, String name) throws ReflectiveOperationException {
        Field f = owner.getDeclaredField(name);
        if (!f.trySetAccessible()) throw new IllegalAccessException(owner.getName() + "." + name);
        return f.get(target);
    }

    private static Object read(Object target, String name) throws ReflectiveOperationException {
        return read(target.getClass(), target, name);
    }

    // 47.4.20 binds two SimpleChannel method references (network and gather)
    // to the NetworkInstance's EventBus. EventBus 6.2.33 keys its listener map
    // by the original Consumer. Read only the captured typed receiver of
    // those exact Forge lambdas; never crawl third-party objects.
    private static SimpleChannel simple(Object instance) throws ReflectiveOperationException {
        Object bus = read(instance, "networkEventBus");
        Map<?,?> bindings = (Map<?,?>) read(Class.forName("net.minecraftforge.eventbus.EventBus"), bus, "listeners");
        SimpleChannel result = null;
        for (Object receiver : bindings.keySet()) {
            Class<?> lambda = receiver.getClass();
            if (!lambda.isHidden() || lambda.getNestHost() != SimpleChannel.class) continue;
            for (Field field : lambda.getDeclaredFields()) {
                if (Modifier.isStatic(field.getModifiers()) || field.getType() != SimpleChannel.class) continue;
                if (!field.trySetAccessible()) throw new IllegalAccessException("Forge receiver");
                SimpleChannel candidate = (SimpleChannel) field.get(receiver);
                if (candidate == null || read(SimpleChannel.class, candidate, "instance") != instance ||
                    (result != null && result != candidate)) throw new IllegalStateException("Inconsistent Forge receiver");
                result = candidate;
            }
        }
        return result; // No matching capture is NOT proof there are no messages.
    }

    private static String tsv(Object... fields) {
        List<String> cells = new ArrayList<>();
        for (Object field : fields) {
            String cell = field.toString();
            if (cell.isEmpty() || cell.length() > 1024 || cell.indexOf('\t') >= 0 ||
                cell.indexOf('\n') >= 0 || cell.indexOf('\r') >= 0) throw new IllegalArgumentException("Unexpected TSV cell");
            cells.add(cell);
        }
        return String.join("\t", cells);
    }

    static void capture(Path out) throws Exception {
        Map<?,?> instances = (Map<?,?>) read(NetworkRegistry.class, null, "instances");
        // The original STATUS builder supplies absence acceptance; do not
        // interpret protocol strings, packet class names or guessed prefixes.
        var build = NetworkRegistry.class.getDeclaredMethod("buildChannelVersionsForListPing");
        if (!build.trySetAccessible()) throw new IllegalAccessException("Forge STATUS");
        Map<?,?> status = (Map<?,?>) build.invoke(null);
        if (instances.size() > 4096 || status.isEmpty() || !instances.keySet().containsAll(status.keySet()))
            throw new IllegalStateException("Invalid stock channel table");
        var channels = new TreeMap<String,String>();
        var packets = new TreeMap<String,Map<Integer,String>>();
        for (var entry : instances.entrySet()) {
            String key = entry.getKey().toString();
            Object instance = entry.getValue();
            String version = (String) read(instance, "networkProtocolVersion");
            if (!entry.getKey().equals(read(instance, "channelName"))) throw new IllegalStateException("Channel key mismatch");
            var ping = (ServerStatusPing.ChannelData) status.get(entry.getKey());
            if (ping != null && (!ping.version().equals(version) || !ping.res().equals(entry.getKey())))
                throw new IllegalStateException("Channel STATUS mismatch");
            String absence = ping == null ? "not-advertised" : ping.required() ? "accepted" : "rejected";
            SimpleChannel simple = simple(instance);
            String kind = "unobserved";
            String messages = "-";
            if (simple != null) {
                kind = "simple";
                var rows = new TreeMap<Integer,String>();
                Object codec = read(SimpleChannel.class, simple, "indexedCodec");
                if (read(codec, "networkInstance") != instance) throw new IllegalStateException("Codec owner mismatch");
                Map<?,?> byId = (Map<?,?>) read(codec, "indicies");
                if (byId.size() > 256) throw new IllegalStateException("Codec table too large");
                for (var binding : byId.entrySet()) {
                    int wire = ((Number) binding.getKey()).intValue();
                    Object handler = binding.getValue();
                    int index = (Integer) read(handler, "index");
                    if (wire != (index & 255)) throw new IllegalStateException("Codec index mismatch");
                    var klass = (Class<?>) read(handler, "messageType");
                    Object direction = ((Optional<?>) read(handler, "networkDirection")).orElse(null);
                    String declared = direction == null ? "unspecified" : ((Enum<?>) direction).name();
                    rows.put(wire, tsv(key, wire, index, klass.getName(), declared,
                        ((Optional<?>) read(handler,"encoder")).isPresent(), ((Optional<?>) read(handler,"decoder")).isPresent()));
                }
                packets.put(key, rows);
                messages = String.valueOf(rows.size());
            }
            channels.put(key, tsv(key, version, absence, kind, messages));
        }
        List<String> c = new ArrayList<>(), p = new ArrayList<>();
        c.add("channel\tversion\tabsentFromClient\tstockRegistration\tobservedIds");
        p.add("channel\twireId\tregisteredId\tmessageClass\tdeclaredDirection\twriterPresent\treaderPresent");
        c.addAll(channels.values());
        for (var rows : packets.values()) p.addAll(rows.values());
        Files.write(out.resolve("channel-inventory.tsv"), c, StandardCharsets.UTF_8);
        Files.write(out.resolve("channel-packets.tsv"), p, StandardCharsets.UTF_8);
    }
}
