package omniforge.fixture;

import com.mojang.brigadier.arguments.ArgumentType;
import com.mojang.brigadier.arguments.IntegerArgumentType;
import com.mojang.brigadier.builder.LiteralArgumentBuilder;
import com.mojang.brigadier.builder.RequiredArgumentBuilder;
import com.mojang.brigadier.tree.RootCommandNode;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.TreeSet;
import net.minecraft.commands.CommandBuildContext;
import net.minecraft.commands.Commands;
import net.minecraft.commands.SharedSuggestionProvider;
import net.minecraft.commands.synchronization.ArgumentTypeInfo;
import net.minecraft.commands.synchronization.ArgumentTypeInfos;
import net.minecraft.commands.synchronization.SingletonArgumentInfo;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundCommandsPacket;
import net.minecraftforge.server.ServerLifecycleHooks;

/** Registered command serializers and measured tree bodies; never executes a command. */
final class Pw2CommandCatalogProbe {
    private static final String P = "net.puffish.skillsmod.commands.arguments.";
    private static final String INTEGER = "brigadier:integer";

    static void capture(Path out) throws Exception {
        var server = ServerLifecycleHooks.getCurrentServer();
        if (server == null) throw bad();
        var context = Commands.m_255082_(server.m_206579_());
        var registry = BuiltInRegistries.f_256979_;
        Map<Object,TreeSet<String>> classes = new IdentityHashMap<>();
        var field = ArgumentTypeInfos.class.getDeclaredField("f_235379_");
        if (!field.trySetAccessible()) throw bad();
        var byClass = (Map<?,?>) field.get(null);
        for (var e : byClass.entrySet()) {
            var c = (Class<?>)e.getKey();
            if (!ArgumentTypeInfos.m_235391_(c)) throw bad();
            classes.computeIfAbsent(e.getValue(), x -> new TreeSet<>()).add(c.getName());
        }
        var catalog = new TreeMap<String,String>();
        var ids = new TreeSet<Integer>();
        for (var key : registry.m_6566_()) {
            String name = key.toString();
            var info = registry.m_7745_(key);
            if (!key.equals(registry.m_7981_(info))) throw bad();
            int id = registry.m_7447_(info);
            if (id < 0 || !ids.add(id)) throw bad();
            var bound = classes.get(info);
            String registeredClasses = (bound == null) ? "-" : String.join(",", bound);
            String kind = "metadata-only", file = "-";
            if (info.getClass() == SingletonArgumentInfo.class) {
                // Reify the native network template with this server's registry context.
                // An unavailable factory means no sample, NOT an inferred empty format.
                ArgumentType<?> arg = null;
                try { arg = singleton((SingletonArgumentInfo<?>)info, context); }
                catch (RuntimeException | LinkageError unavailableFactory) { kind = "singleton-unavailable"; }
                if (arg != null) {
                    var bytes = template(arg, name);
                    if (bytes.length != 0) throw bad();
                    var root = new RootCommandNode<SharedSuggestionProvider>();
                    root.addChild(literal("omni_singleton_probe").then(node("value", arg)
                        .then(node("after", IntegerArgumentType.integer(-31,999)))).build());
                    file = "command-singleton-" + id + ".bin";
                    writeTree(out.resolve(file), root);
                    kind = "singleton-native-tree";
                }
            }
            catalog.put(name, String.join("\t", name, Integer.toString(id), info.getClass().getName(),
                registeredClasses, kind, file));
        }
        if (catalog.size() != 85) throw bad();
        var lines = new ArrayList<String>();
        lines.add("name\tid\tserializerClass\targumentClasses\tevidence\tfile");
        lines.addAll(catalog.values());
        Files.write(out.resolve("command-argument-catalog.tsv"), lines, StandardCharsets.US_ASCII, StandardOpenOption.CREATE_NEW);
        puffish(out);
    }

    private static void puffish(Path out) throws Exception {
        final String category = "puffish_skills:category", skill = "puffish_skills:skill";
        var cls = Class.forName(P + "CategoryArgumentType");
        var all = (ArgumentType<?>)cls.getMethod("category").invoke(null);
        var xp = (ArgumentType<?>)cls.getMethod("categoryOnlyWithExperience").invoke(null);
        var level = (ArgumentType<?>)cls.getMethod("categoryOnlyWithLevel").invoke(null);
        var target = (ArgumentType<?>)Class.forName(P + "SkillArgumentType")
            .getMethod("skillFromCategory", String.class).invoke(null, "category");
        var bounded = IntegerArgumentType.integer(-31, 999);
        List<String> lines = new ArrayList<>();
        lines.add("name\tid\tcase\thex");
        lines.add(record(category, "all", all));
        lines.add(record(category, "experience", xp));
        lines.add(record(category, "level", level));
        lines.add(record(skill, "category", target));
        lines.add(record(INTEGER, "bounded", bounded));
        var root = new RootCommandNode<SharedSuggestionProvider>();
        root.addChild(literal("omni_skills_probe").then(node("category", level).then(node("skill", target)
            .then(node("after", bounded)))).build());
        writeTree(out.resolve("command-arguments-puffish.bin"), root);
        Files.write(out.resolve("command-arguments-puffish.tsv"), lines, StandardCharsets.US_ASCII, StandardOpenOption.CREATE_NEW);
    }

    private static String record(String name, String sample, ArgumentType<?> arg) {
        int id = BuiltInRegistries.f_256979_.m_7447_(ArgumentTypeInfos.m_235382_(arg));
        return String.join("\t", name, Integer.toString(id), sample, HexFormat.of().formatHex(template(arg,name)));
    }

    private static <A extends ArgumentType<?>> byte[] template(A arg, String expected) {
        return template(arg, ArgumentTypeInfos.m_235382_(arg), expected);
    }

    private static <A extends ArgumentType<?>,T extends ArgumentTypeInfo.Template<A>> byte[] template(
        A arg, ArgumentTypeInfo<A,T> info, String expected) {
        var key = BuiltInRegistries.f_256979_.m_7981_(info);
        if (key == null || !key.toString().equals(expected)) throw bad();
        var first = new FriendlyByteBuf(Unpooled.buffer(16, 4096));
        var second = new FriendlyByteBuf(Unpooled.buffer(16, 4096));
        try {
            info.m_214155_(info.m_214163_(arg), first);
            byte[] nativeBytes = ByteBufUtil.getBytes(first);
            var read = info.m_213618_(first);
            if (first.isReadable() || read.m_213709_() != info) throw bad();
            info.m_214155_(read, second);
            if (!Arrays.equals(nativeBytes, ByteBufUtil.getBytes(second))) throw bad();
            return nativeBytes;
        } finally { first.release(); second.release(); }
    }

    private static <A extends ArgumentType<?>> A singleton(SingletonArgumentInfo<A> info, CommandBuildContext context) {
        var empty = new FriendlyByteBuf(Unpooled.buffer(0, 64));
        try {
            var arg = info.m_213618_(empty).m_213879_(context);
            if (arg == null || ArgumentTypeInfos.m_235382_(arg) != info) throw bad();
            return arg;
        } finally { empty.release(); }
    }

    private static void writeTree(Path file, RootCommandNode<SharedSuggestionProvider> tree) throws Exception {
        var a = new FriendlyByteBuf(Unpooled.buffer(128, 4096));
        var b = new FriendlyByteBuf(Unpooled.buffer(128, 4096));
        try {
            new ClientboundCommandsPacket(tree).m_5779_(a);
            byte[] original = ByteBufUtil.getBytes(a);
            var parsed = new ClientboundCommandsPacket(a);
            if (a.isReadable()) throw bad();
            parsed.m_5779_(b);
            if (!Arrays.equals(original, ByteBufUtil.getBytes(b))) throw bad();
            Files.write(file, original, StandardOpenOption.CREATE_NEW);
        } finally { a.release(); b.release(); }
    }

    private static <A> RequiredArgumentBuilder<SharedSuggestionProvider,A> node(String name, ArgumentType<A> arg) {
        return RequiredArgumentBuilder.argument(name,arg);
    }
    private static LiteralArgumentBuilder<SharedSuggestionProvider> literal(String name) {
        return LiteralArgumentBuilder.literal(name);
    }
    private static IllegalStateException bad() { return new IllegalStateException("Unexpected native command argument metadata"); }
}
