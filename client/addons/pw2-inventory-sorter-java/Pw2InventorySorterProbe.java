// The original packet and enum are package-private in places; use reflection rather
// than initialize the channel, enqueue a task, or create a player/menu/server.
import io.netty.buffer.ByteBuf;
import io.netty.buffer.Unpooled;
import java.lang.reflect.*;
import java.util.HexFormat;
import java.util.List;

public class Pw2InventorySorterProbe {
    public static void main(String[] args) throws Exception {
        var action = Class.forName("cpw.mods.inventorysorter.Action");
        var packet = Class.forName("cpw.mods.inventorysorter.Network$ActionMessage");
        var ctor = packet.getDeclaredConstructor(action, int.class);
        var read = packet.getDeclaredMethod("fromBytes", ByteBuf.class);
        var write = packet.getDeclaredMethod("toBytes", ByteBuf.class);
        var kind = packet.getDeclaredField("action");
        var slot = packet.getDeclaredField("slotIndex");
        for (var field : List.of(ctor, read, write, kind, slot)) ((AccessibleObject) field).setAccessible(true);
        var hex = HexFormat.of();
        var slots = new int[]{0, 1, 45, 128, 0x01020304, -1, Integer.MIN_VALUE, Integer.MAX_VALUE};
        for (var act : action.getEnumConstants()) for (int index : slots) {
            var buf = Unpooled.buffer();
            var rewritten = Unpooled.buffer();
            try {
                write.invoke(ctor.newInstance(act, index), buf);
                byte[] body = new byte[buf.readableBytes()];
                buf.getBytes(buf.readerIndex(), body);
                var decoded = read.invoke(null, buf);
                if (buf.isReadable() || kind.get(decoded) != act || slot.getInt(decoded) != index)
                    throw new AssertionError("Native reader lost fields");
                write.invoke(decoded, rewritten);
                byte[] body2 = new byte[rewritten.readableBytes()];
                rewritten.readBytes(body2);
                if (!java.util.Arrays.equals(body, body2)) throw new AssertionError("Native reencode diverged");
                System.out.printf("BODY %s %d %s%n", ((Enum<?>)act).name(), index, hex.formatHex(body));
            } finally { buf.release(); rewritten.release(); }
        }
    }
}
