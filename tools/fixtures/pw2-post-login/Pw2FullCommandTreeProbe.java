package omniforge.fixture;

import com.mojang.brigadier.tree.RootCommandNode;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Arrays;
import net.minecraft.commands.SharedSuggestionProvider;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundCommandsPacket;
import net.minecraftforge.server.ServerLifecycleHooks;

/** Original unfiltered server dispatcher encoding; no player-specific filters or command execution. */
final class Pw2FullCommandTreeProbe {
    static void capture(Path out) throws Exception {
        var server = ServerLifecycleHooks.getCurrentServer();
        if (server == null) throw bad();
        // Vanilla packet construction only examines node data and suggestions IDs.
        // It doesn't execute commands, evaluate requirements, or use a source stack.
        RootCommandNode<?> original = server.m_129892_().m_82094_().getRoot();
        @SuppressWarnings("unchecked")
        RootCommandNode<SharedSuggestionProvider> root = (RootCommandNode<SharedSuggestionProvider>) original;
        if (root.getChildren().size() < 25) throw bad();
        var first = new FriendlyByteBuf(Unpooled.buffer(16384, 1048576));
        var second = new FriendlyByteBuf(Unpooled.buffer(16384, 1048576));
        try {
            new ClientboundCommandsPacket(root).m_5779_(first);
            byte[] body = ByteBufUtil.getBytes(first);
            int nodes = first.m_130242_();
            if (nodes < root.getChildren().size() + 1 || nodes > 65536) throw bad();
            first.readerIndex(0);
            new ClientboundCommandsPacket(first).m_5779_(second);
            if (first.isReadable() || !Arrays.equals(body, ByteBufUtil.getBytes(second))) throw bad();
            Files.write(out.resolve("stock-command-tree.bin"), body, StandardOpenOption.CREATE_NEW);
            Files.writeString(out.resolve("stock-command-tree.tsv"),
                "bodyBytes\tnodes\trootChildren\tnativeReaderRemaining\n" + body.length + "\t" + nodes + "\t"
                    + root.getChildren().size() + "\t0\n", StandardOpenOption.CREATE_NEW);
        } finally { first.release(); second.release(); }
    }

    private static IllegalStateException bad() { return new IllegalStateException("Unexpected original command dispatcher writer"); }
}
