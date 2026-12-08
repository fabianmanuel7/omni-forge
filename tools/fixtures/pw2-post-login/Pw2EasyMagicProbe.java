package omniforge.fixture;

import fuzs.easymagic.EasyMagic;
import fuzs.easymagic.network.S2CEnchantingDataMessage;
import fuzs.puzzleslib.impl.network.NetworkHandlerForgeV2;
import io.netty.buffer.Unpooled;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import static java.nio.charset.StandardCharsets.US_ASCII;
import java.util.function.Consumer;
import java.util.Optional;
import java.util.function.Function;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.enchantment.Enchantment;
import net.minecraft.world.item.enchantment.EnchantmentInstance;
import net.minecraftforge.network.simple.IndexedMessageCodec;
import net.minecraftforge.network.simple.SimpleChannel;
import net.minecraftforge.registries.ForgeRegistries;

/** Local-only exact registered codec proof. No handler dispatch, login, player, inventory or network. */
public final class Pw2EasyMagicProbe {
    public static void capture(Path out) throws Exception {
        var network = (NetworkHandlerForgeV2) EasyMagic.NETWORK;
        var channel = (SimpleChannel) field(NetworkHandlerForgeV2.class, network, "channel");
        var index = (IndexedMessageCodec) field(SimpleChannel.class, channel, "indexedCodec");
        if (((java.util.Map<?, ?>) field(IndexedMessageCodec.class, index, "indicies")).size() != 1
                || network.clientAcceptsVanillaOrMissing || network.serverAcceptsVanillaOrMissing)
            throw new AssertionError("unexpected Easy Magic channel coverage");
        var lines = new StringBuilder();
        capture(index, channel::encodeMessage, value -> lines.append(value).append('\n'));
        Files.writeString(out.resolve("easy-magic-native.txt"), lines, US_ASCII, StandardOpenOption.CREATE_NEW);
    }

    private static Object field(Class<?> type, Object instance, String name) throws Exception {
        var field = type.getDeclaredField(name);
        if (!field.trySetAccessible()) throw new AssertionError("inaccessible " + name);
        return field.get(instance);
    }

    private static Enchantment enchantment(String name) {
        var key = new ResourceLocation(name);
        var registry = BuiltInRegistries.f_256876_;
        var entry = registry.m_7745_(key);
        if (entry == null || registry.m_7942_(registry.m_7447_(entry)) != entry) throw new AssertionError("unresolved " + name);
        return entry;
    }

    @FunctionalInterface
    private interface Encoder {
        void encode(S2CEnchantingDataMessage message, FriendlyByteBuf buf);
    }

    private static void capture(IndexedMessageCodec index, Encoder write, Consumer<String> sink) throws Exception {
        var aqua = enchantment("minecraft:aqua_affinity");
        var efficiency = enchantment("minecraft:efficiency");
        var mending = enchantment("minecraft:mending");
        output(write, index, sink, "empty", new S2CEnchantingDataMessage(1, List.of(), List.of(), List.of()));
        output(write, index, sink, "choices", new S2CEnchantingDataMessage(7,
            List.of(new EnchantmentInstance(aqua, 1), new EnchantmentInstance(efficiency, 3)),
            List.of(), List.of(new EnchantmentInstance(mending, 1))));
        output(write, index, sink, "last-window", new S2CEnchantingDataMessage(100,
            List.of(), List.of(new EnchantmentInstance(efficiency, 5)), List.of()));
        var cap = enchantment("create:capacity");
        output(write, index, sink, "modded", new S2CEnchantingDataMessage(7,
            List.of(), List.of(new EnchantmentInstance(cap, 2)), List.of()));
        id("create:capacity", cap, sink);
        id("minecraft:aqua_affinity", aqua, sink);
        id("minecraft:efficiency", efficiency, sink);
        id("minecraft:mending", mending, sink);
    }

    private static void id(String name, Enchantment value, Consumer<String> sink) {
        var registry = BuiltInRegistries.f_256876_;
        var key = new ResourceLocation(name);
        int id = registry.m_7447_(value);
        if (id < 0 || !key.equals(registry.m_7981_(value)) ||
                ForgeRegistries.ENCHANTMENTS.getValue(key) != value || !key.equals(ForgeRegistries.ENCHANTMENTS.getKey(value)))
            throw new AssertionError("registry name, ID or identity mismatch");
        sink.accept("OMNI_PW2_EASY_MAGIC_ID " + name + " " + id);
    }

    @SuppressWarnings("unchecked")
    private static void output(Encoder write, IndexedMessageCodec index, Consumer<String> sink, String label, S2CEnchantingDataMessage message)
        throws Exception {
        Object registration = index.findMessageType(message);
        if (registration == null || field(registration.getClass(), registration, "messageType") != S2CEnchantingDataMessage.class
            || !field(registration.getClass(), registration, "index").equals(0)) throw new AssertionError("wrong original registration");
        var decoder = ((Optional<Function<FriendlyByteBuf, S2CEnchantingDataMessage>>)
            field(registration.getClass(), registration, "decoder")).orElseThrow();
        var frame = new FriendlyByteBuf(Unpooled.buffer());
        try {
            // Return value is the optional Forge login index, NOT the wire discriminator.
            write.encode(message, frame);
            byte[] before = new byte[frame.readableBytes()];
            frame.getBytes(frame.readerIndex(), before);
            if (frame.readUnsignedByte() != 0) throw new AssertionError("wrong wire discriminator");
            var decoded = decoder.apply(frame);
            if (frame.isReadable()) throw new AssertionError("trailing original bytes");
            frame.clear();
            write.encode(decoded, frame);
            byte[] after = new byte[frame.readableBytes()];
            frame.readBytes(after);
            if (!Arrays.equals(before, after)) throw new AssertionError("original codec round trip differs");
            sink.accept("OMNI_PW2_EASY_MAGIC " + label + " " + HexFormat.of().formatHex(before));
        } finally { frame.release(); }
    }
}
