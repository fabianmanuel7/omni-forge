package omniforge.fixture;

import com.mojang.brigadier.arguments.ArgumentType;
import com.mojang.brigadier.arguments.IntegerArgumentType;
import com.mojang.brigadier.builder.LiteralArgumentBuilder;
import com.mojang.brigadier.builder.RequiredArgumentBuilder;
import com.mojang.brigadier.tree.RootCommandNode;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import net.minecraft.commands.SharedSuggestionProvider;
import net.minecraft.commands.synchronization.ArgumentTypeInfo;
import net.minecraft.commands.synchronization.ArgumentTypeInfos;
import net.minecraft.commands.synchronization.SingletonArgumentInfo;
import net.minecraft.commands.synchronization.brigadier.IntegerArgumentInfo;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundCommandsPacket;
import net.minecraft.resources.ResourceLocation;

/** Stock registered argument codecs and native command-tree writer, no client. */
final class Pw2CommandArgumentsProbe {
    private static final String TEAM = "minecraft:team_color";
    private static final String HEX = "minecraft:hex_color";
    private static final String INTEGER = "brigadier:integer";

    static void capture(Path staged) throws IOException {
        ArgumentTypeInfo<?, ?> team = info(TEAM);
        ArgumentTypeInfo<?, ?> hex = info(HEX);
        ArgumentTypeInfo<?, ?> integer = info(INTEGER);
        if (!(team instanceof SingletonArgumentInfo<?> teamInfo) ||
            !(hex instanceof SingletonArgumentInfo<?> hexInfo) ||
            !(integer instanceof IntegerArgumentInfo integerInfo)) throw error();
        var teamType = singleton(teamInfo);
        var hexType = singleton(hexInfo);
        var left = IntegerArgumentType.integer(-31, 999);
        var right = IntegerArgumentType.integer(-42, 1007);
        int integerLength = integerSize(integerInfo, left);
        if (integerLength != 9 || integerSize(integerInfo, right) != integerLength) throw error();

        // A linear tree fixes the native packet's order: each zero-byte
        // argument is followed by a node with a nonempty native template.
        var root = new RootCommandNode<SharedSuggestionProvider>();
        root.addChild(LiteralArgumentBuilder.<SharedSuggestionProvider>literal("omni_codec_probe")
            .then(node("team", teamType)
                .then(node("after_team", left)
                    .then(node("hex", hexType)
                        .then(node("after_hex", right)))))
            .build());
        var outbound = new FriendlyByteBuf(Unpooled.buffer(128, 512));
        var repeat = new FriendlyByteBuf(Unpooled.buffer(128, 512));
        byte[] body;
        try {
            new ClientboundCommandsPacket(root).m_5779_(outbound);
            body = ByteBufUtil.getBytes(outbound);
            var readBack = new ClientboundCommandsPacket(outbound);
            if (outbound.isReadable()) throw error();
            readBack.m_5779_(repeat);
            if (!Arrays.equals(body, ByteBufUtil.getBytes(repeat))) throw error();
        } finally {
            outbound.release();
            repeat.release();
        }
        Files.write(staged.resolve("command-arguments-vanillabackport.bin"), body);
        Files.writeString(staged.resolve("command-arguments-vanillabackport.tsv"),
            "name\tid\ttemplate_bytes\n" + TEAM + "\t" + id(team) + "\t0\n" +
            HEX + "\t" + id(hex) + "\t0\n" + INTEGER + "\t" + id(integer) + "\t" + integerLength + "\n",
            StandardCharsets.US_ASCII);
    }

    private static ArgumentTypeInfo<?, ?> info(String name) {
        var registry = BuiltInRegistries.f_256979_;
        var key = new ResourceLocation(name);
        var info = registry.m_7745_(key);
        if (info == null || !key.equals(registry.m_7981_(info))) throw error();
        return info;
    }

    private static int id(ArgumentTypeInfo<?, ?> info) {
        int id = BuiltInRegistries.f_256979_.m_7447_(info);
        if (id < 0) throw error();
        return id;
    }

    private static <A extends ArgumentType<?>> A singleton(SingletonArgumentInfo<A> info) {
        var buf = new FriendlyByteBuf(Unpooled.buffer(0, 64));
        try {
            var template = info.m_213618_(buf);
            info.m_214155_(template, buf);
            if (buf.readerIndex() != 0 || buf.writerIndex() != 0) throw error();
            A arg = template.m_213879_(null); // These two factories take a Supplier, not a context.
            if (ArgumentTypeInfos.m_235382_(arg) != info) throw error();
            return arg;
        } finally { buf.release(); }
    }

    private static int integerSize(IntegerArgumentInfo info, IntegerArgumentType arg) {
        if (ArgumentTypeInfos.m_235382_(arg) != info) throw error();
        var buf = new FriendlyByteBuf(Unpooled.buffer(16, 64));
        try {
            info.m_214155_(info.m_214163_(arg), buf);
            int size = buf.readableBytes();
            info.m_213618_(buf);
            if (buf.isReadable()) throw error();
            return size;
        } finally { buf.release(); }
    }

    private static <A> RequiredArgumentBuilder<SharedSuggestionProvider, A> node(String name, ArgumentType<A> type) {
        return RequiredArgumentBuilder.argument(name, type);
    }

    private static IllegalStateException error() { return new IllegalStateException("Unexpected stock command argument codec"); }
}
