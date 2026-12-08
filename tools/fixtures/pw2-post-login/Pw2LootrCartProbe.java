package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.HexFormat;
import java.util.UUID;
import net.minecraft.core.BlockPos;
import net.minecraft.core.SectionPos;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.game.ClientboundCustomPayloadPacket;
import net.minecraft.network.protocol.game.ClientboundRemoveEntitiesPacket;
import net.minecraft.server.MinecraftServer;
import net.minecraftforge.network.NetworkDirection;
import net.minecraftforge.network.PlayMessages;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;
import net.minecraft.world.entity.EntityType;
import noobanidus.mods.lootr.entity.LootrChestMinecartEntity;
import noobanidus.mods.lootr.init.ModEntities;
import noobanidus.mods.lootr.network.CloseCart;
import noobanidus.mods.lootr.network.OpenCart;
import noobanidus.mods.lootr.network.PacketHandler;
import noobanidus.mods.lootr.network.UpdateModelData;

/** Only loaded by the disposable loopback server fixture. No players, sockets, menu actions or packet sends. */
public final class Pw2LootrCartProbe {
    private static final String CHANNEL = "lootr:main_network_channel";
    public static void capture(MinecraftServer server, Path out) throws Exception {
        var level = server.m_129783_();
        check(server.m_6846_().m_11314_().isEmpty(), "no players");
        var type = ModEntities.LOOTR_MINECART_ENTITY.get();
        var registry = (ForgeRegistry<EntityType<?>>) ForgeRegistries.ENTITY_TYPES;
        var key = ModEntities.LOOTR_MINECART_ENTITY.getId();
        int wireType = registry.getID(type);
        var snapshot = registry.makeSnapshot();
        check("lootr:lootr_minecart".equals(key.toString()) && key.equals(registry.getKey(type))
            && registry.getValue(wireType) == type && registry.getValue(key) == type && snapshot.ids.containsKey(key)
            && snapshot.ids.getInt(key) == wireType && wireType >= 0, "registered type");
        var pos = level.m_220360_();
        var result = new StringBuilder("event\tchannel\tid\tuuid\ttype\thex\n");
        int prior = -1; UUID priorUuid = null;
        for (int n = 0; n < 2; ++n) {
            var cart = new LootrChestMinecartEntity(level, pos.m_123341_() + .5 + n,
                    pos.m_123342_() + 1.0, pos.m_123343_() + .5);
            // Reuse the first server-assigned ID only after its original entity was removed.
            if (n != 0) { check(prior >= 0 && level.m_6815_(prior) == null, "reuse not vacant"); cart.m_20234_(prior); }
            int id = cart.m_19879_();
            UUID uuid = cart.m_20148_();
            check(!uuid.equals(priorUuid) && level.m_8791_(uuid) == null && level.m_6815_(id) == null, "pre-add identity");
            try {
                check(level.m_7967_(cart) && level.m_6815_(id) == cart && level.m_8791_(uuid) == cart, "world membership");
                byte[] spawn = payload(cart.m_5654_(), "fml:play", 0);
                var input = new FriendlyByteBuf(Unpooled.wrappedBuffer(spawn));
                try {
                    check(input.m_130242_() == 0, "spawn discriminator");
                    var s = PlayMessages.SpawnEntity.decode(input);
                    try {
                        check(!input.isReadable() && s.getTypeId() == wireType && s.getEntityId() == id && uuid.equals(s.getUuid())
                            && s.getPosX() == cart.m_20185_() && s.getPosY() == cart.m_20186_() && s.getPosZ() == cart.m_20189_()
                            && !s.getAdditionalData().isReadable(), "original spawn decode");
                        // The original native factory accepts a Level. Use the disposable server Level, not a simulated ClientLevel.
                        var model = type.customClientSpawn(s, level);
                        check(model != null && model.getClass() == cart.getClass() && model.m_6095_() == type
                            && model != cart && level.m_6815_(model.m_19879_()) == null && !model.isOpened(), "original factory");
                        row(result,"spawn","fml:play",cart,wireType,spawn);
                        for (int op = 0; op < 3; op++) {
                            var where = n == 0 ? new BlockPos(-16,-1,-17) : new BlockPos(15,16,31);
                            Object message = op == 0 ? new OpenCart(id) : op == 1 ? new CloseCart(id) : new UpdateModelData(where);
                            byte[] bytes = payload(PacketHandler.HANDLER.toVanillaPacket(message, NetworkDirection.PLAY_TO_CLIENT), CHANNEL, op);
                            var buf = new FriendlyByteBuf(Unpooled.wrappedBuffer(bytes));
                            try {
                                check(buf.m_130242_() == op, "message discriminator");
                                if (op == 0) {
                                    var open = new OpenCart(buf); check(open.entityId == id && level.m_6815_(id) == cart, "open target");
                                    model.setOpened(); check(model.isOpened(), "original setOpened");
                                } else if (op == 1) {
                                    var close = new CloseCart(buf); check(close.entityId == id && level.m_6815_(id) == cart, "close target");
                                    model.setClosed(); check(!model.isOpened(), "original setClosed");
                                } else {
                                    var update = new UpdateModelData(buf); check(where.equals(update.pos), "update position");
                                    var section = SectionPos.m_123199_(update.pos);
                                    check(section.m_123170_() == (n == 0 ? -1 : 0) && section.m_123206_() == (n == 0 ? -1 : 1)
                                        && section.m_123222_() == (n == 0 ? -2 : 1), "original section");
                                }
                                check(!buf.isReadable(), "message suffix");
                            } finally { buf.release(); }
                            row(result, new String[]{"open","close","model"}[op], CHANNEL,cart,wireType,bytes);
                        }
                    } finally { s.getAdditionalData().release(); }
                } finally { input.release(); }
            } finally { if (!cart.m_213877_()) cart.m_146870_(); }
            check(level.m_6815_(id) == null && level.m_8791_(uuid) == null && cart.m_213877_(), "original removal");
            var remove = new FriendlyByteBuf(Unpooled.buffer());
            try {
                new ClientboundRemoveEntitiesPacket(id).m_5779_(remove);
                byte[] bytes = ByteBufUtil.getBytes(remove);
                var parsed = new ClientboundRemoveEntitiesPacket(remove).m_182730_();
                check(parsed.size() == 1 && parsed.getInt(0) == id && !remove.isReadable(), "native removal body");
                row(result,"remove","minecraft:remove_entities",cart,wireType,bytes);
            } finally { remove.release(); }
            prior = id; priorUuid = uuid;
        }
        Files.writeString(out.resolve("lootr-cart-native.tsv"), result, StandardOpenOption.CREATE_NEW);
    }
    private static byte[] payload(Packet<?> packet, String channel, int op) {
        check(packet instanceof ClientboundCustomPayloadPacket, "physical packet");
        var outer = (ClientboundCustomPayloadPacket) packet;
        check(channel.equals(outer.m_132042_().toString()), "wrong channel");
        var buf = outer.m_132045_(); // Native defensive copy.
        try {
            byte[] bytes = ByteBufUtil.getBytes(buf);
            check(bytes.length > 0 && bytes.length <= 256 && (bytes[0] & 255) == op, "unexpected payload");
            return bytes;
        } finally { buf.release(); }
    }
    private static void row(StringBuilder table,String event,String channel,LootrChestMinecartEntity cart,int type,byte[] bytes) {
        table.append(event).append('\t').append(channel).append('\t').append(cart.m_19879_()).append('\t')
            .append(cart.m_20148_()).append('\t').append(type).append('\t').append(HexFormat.of().formatHex(bytes)).append('\n');
    }
    private static void check(boolean ok,String why) {
        if (ok) return;
        var error = new IllegalStateException("Lootr cart fixture: " + why);
        var stack = error.getStackTrace();
        // The shared harness redacts exception text and reports only class and the first fixture line.
        error.setStackTrace(java.util.Arrays.copyOfRange(stack, 1, stack.length));
        throw error;
    }
}
