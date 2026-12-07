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
import java.util.List;
import net.minecraft.commands.SharedSuggestionProvider;
import net.minecraft.commands.synchronization.ArgumentTypeInfo;
import net.minecraft.commands.synchronization.ArgumentTypeInfos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundCommandsPacket;

/** Original mod argument objects and original registered writers on fixed local inputs.
 * No packet from a network, command execution or player is used here. */
final class Pw2RemainingCommandProbe {
    private static final String BOOK = "net.darkhax.bookshelf.impl.commands.args.";
    private static final String TEAM = "dev.ftb.mods.ftbteams.data.TeamArgument";
    private static final String PROPERTY = "dev.ftb.mods.ftbteams.api.property.TeamPropertyArgument";
    private static final String QUARRY = "com.yogpc.qp.utils.ConfigCommand$SelectorArgument";
    private static final String SECURITY = "net.geforcemods.securitycraft.commands.";
    private static final String WAYSTONE = "gollorum.signpost.minecraft.commands.WaystoneArgument";

    static void capture(Path out) throws Exception {
        List<String> rows = new ArrayList<>();
        rows.add("name\tid\tcase\tserializerClass\targumentClass\ttemplateHex\tfile");
        sample(out, rows, "bookshelf:font", "font", Class.forName(BOOK + "FontArgument").getField("ARGUMENT").get(null));
        sample(out, rows, "bookshelf:item_output", "item-output", Class.forName(BOOK + "HandArgument").getField("ARGUMENT").get(null));
        sample(out, rows, "ftbteams:team", "team", Class.forName(TEAM).getMethod("create").invoke(null));
        sample(out, rows, "ftbteams:team_property", "team-property", Class.forName(PROPERTY).getMethod("create").invoke(null));
        sample(out, rows, "signpost:waystone", "waystone", Class.forName(WAYSTONE).getConstructor().newInstance());
        var selector = Class.forName(QUARRY).getConstructor(List.class);
        sample(out, rows, "quarryplus:config_argument", "quarry-empty", selector.newInstance(List.of()));
        sample(out, rows, "quarryplus:config_argument", "quarry-list", selector.newInstance(List.of("fast", "f\u00f3sil", "slow")));
        // The enum supplied by this pinned mod's real ConvertCommand factory.
        // Never look up a class by name from a network or externally supplied input.
        Class<?> conversion = Class.forName(SECURITY + "ConvertCommand$ConversionMode");
        if (!conversion.isEnum()) throw bad();
        sample(out, rows, "securitycraft:lowercased_enum", "conversion-mode", Class.forName(SECURITY + "LowercasedEnumArgument")
            .getMethod("enumArgument", Class.class).invoke(null, conversion));
        Files.write(out.resolve("remaining-commands.tsv"), rows, StandardCharsets.US_ASCII, StandardOpenOption.CREATE_NEW);
    }

    private static <A extends ArgumentType<?>> void sample(Path out, List<String> rows, String expectedName,
        String label, Object raw) throws Exception {
        var arg = (ArgumentType<?>)raw;
        @SuppressWarnings("unchecked") A typed = (A)arg;
        @SuppressWarnings("unchecked")
        var info = (ArgumentTypeInfo<A,?>) ArgumentTypeInfos.m_235382_(typed);
        var registry = BuiltInRegistries.f_256979_;
        var key = registry.m_7981_(info);
        int id = registry.m_7447_(info);
        if (id < 0 || key == null || !expectedName.equals(key.toString()) || registry.m_7745_(key) != info) throw bad();
        byte[] body = template(info, typed);

        var root = new RootCommandNode<SharedSuggestionProvider>();
        root.addChild(LiteralArgumentBuilder.<SharedSuggestionProvider>literal("omni_remaining_probe")
            .then(node("value", arg).then(node("after", IntegerArgumentType.integer(-31, 999)))).build());
        String file = "remaining-command-" + label + ".bin";
        var first = new FriendlyByteBuf(Unpooled.buffer(128, 1024));
        var second = new FriendlyByteBuf(Unpooled.buffer(128, 1024));
        try {
            new ClientboundCommandsPacket(root).m_5779_(first);
            byte[] encoded = ByteBufUtil.getBytes(first);
            // Only read back our own fixed writer output, never external input.
            new ClientboundCommandsPacket(first).m_5779_(second);
            if (first.isReadable() || !Arrays.equals(encoded, ByteBufUtil.getBytes(second))) throw bad();
            Files.write(out.resolve(file), encoded, StandardOpenOption.CREATE_NEW);
        } finally { first.release(); second.release(); }
        rows.add(String.join("\t", expectedName, Integer.toString(id), label, info.getClass().getName(),
            arg.getClass().getName(), body.length == 0 ? "-" : HexFormat.of().formatHex(body), file));
    }

    private static <A extends ArgumentType<?>, T extends ArgumentTypeInfo.Template<A>>
    byte[] template(ArgumentTypeInfo<A,T> info, A arg) {
        var first = new FriendlyByteBuf(Unpooled.buffer(64, 512));
        var second = new FriendlyByteBuf(Unpooled.buffer(64, 512));
        try {
            info.m_214155_(info.m_214163_(arg), first);
            byte[] original = ByteBufUtil.getBytes(first);
            T decoded = info.m_213618_(first);
            if (first.isReadable()) throw bad();
            info.m_214155_(decoded, second);
            if (!Arrays.equals(original, ByteBufUtil.getBytes(second))) throw bad();
            return original;
        } finally { first.release(); second.release(); }
    }

    private static <A> RequiredArgumentBuilder<SharedSuggestionProvider,A> node(String name, ArgumentType<A> type) {
        return RequiredArgumentBuilder.argument(name, type);
    }

    private static IllegalStateException bad() { return new IllegalStateException("Unexpected native PW2 argument sample"); }
}
