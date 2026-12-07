import java.util.HexFormat;
import java.util.UUID;
import com.simibubi.create.content.contraptions.minecart.capability.MinecartControllerUpdatePacket;
import com.railwayteam.railways.multiloader.PacketSet;
import com.railwayteam.railways.multiloader.S2CPacket;
import com.railwayteam.railways.registry.CRPackets;
import com.railwayteam.railways.content.switches.TrackSwitchBlock.SwitchState;
import com.railwayteam.railways.util.packet.AddTrainEndPacket;
import com.railwayteam.railways.util.packet.CarriageContraptionEntityUpdatePacket;
import com.railwayteam.railways.util.packet.ChopTrainEndPacket;
import com.railwayteam.railways.util.packet.ConfigureDevCapeS2CPacket;
import com.railwayteam.railways.util.packet.ModVersionPacket;
import com.railwayteam.railways.util.packet.OverridableSignalPacket;
import com.railwayteam.railways.util.packet.SwitchDataUpdatePacket;
import com.simibubi.create.content.trains.signal.SignalBlockEntity.SignalState;
import io.netty.buffer.Unpooled;
import net.minecraft.core.BlockPos;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.world.phys.Vec3;

final class CreateStartupExtraProbe {
    public static void main(String... args) throws Exception {
        if (args.length == 0 || args[0].equals("minecart")) {
            minecart(new CompoundTag());
            var stall = Class.forName("com.simibubi.create.content.contraptions.minecart.capability.MinecartController$StallData");
            var stallCtor = stall.getDeclaredConstructor();
            stallCtor.setAccessible(true);
            var stalled = stallCtor.newInstance();
            set(stalled, "position", new Vec3(1.5, -2.5, 3));
            set(stalled, "motion", new Vec3(0.25, 0, -0.5));
            set(stalled, "yaw", 90f);
            set(stalled, "pitch", -30f);

            var coupling = Class.forName("com.simibubi.create.content.contraptions.minecart.capability.MinecartController$CouplingData");
            var couplingCtor = coupling.getDeclaredConstructor(UUID.class, UUID.class, float.class, boolean.class);
            couplingCtor.setAccessible(true);
            var attached = couplingCtor.newInstance(UUID.fromString("00112233-4455-6677-8899-aabbccddeeff"),
                UUID.fromString("ffeeddcc-bbaa-9988-7766-554433221100"), 1.875f, true);

            var compound = new CompoundTag();
            compound.m_128365_("InternalStallData", serialize(stalled));
            compound.m_128365_("ConnectedCoupling", serialize(attached));
            minecart(compound);
        }
        if (args.length == 0 || args[0].equals("rails")) {
            var registry = CRPackets.PACKETS;
            var idsField = PacketSet.class.getDeclaredField("s2cTypes");
            idsField.setAccessible(true);
            var ids = (java.util.Map<?, ?>) idsField.get(registry);
            UUID a = UUID.fromString("00112233-4455-6677-8899-aabbccddeeff");
            UUID b = UUID.fromString("ffeeddcc-bbaa-9988-7766-554433221100");
            BlockPos origin = new BlockPos(-32, -64, 33);
            for (var message : new S2CPacket[] {
                    new PacketSet.CheckVersionPacket(registry.version), new ModVersionPacket("1.7.3"),
                    fromWire(CarriageContraptionEntityUpdatePacket.class, buf -> {
                        buf.writeInt(733).writeInt(2); buf.m_130077_(a);
                    }),
                    fromWire(ChopTrainEndPacket.class, buf -> {
                        buf.m_130077_(a); buf.writeInt(3).writeBoolean(true);
                    }),
                    fromWire(AddTrainEndPacket.class, buf -> {
                        buf.m_130077_(a); buf.m_130077_(b); buf.writeInt(17).writeBoolean(false);
                    }),
                    new OverridableSignalPacket(origin, null, SignalState.INVALID, 0, false),
                    new OverridableSignalPacket(origin, new BlockPos(128, 300, -127), SignalState.GREEN, 60, true),
                    SwitchDataUpdatePacket.clear(),
                    new SwitchDataUpdatePacket(SwitchState.REVERSE_RIGHT, true, false, true),
                    new ConfigureDevCapeS2CPacket(a, true), new ConfigureDevCapeS2CPacket(b, false)
            }) {
                var buffer = new FriendlyByteBuf(Unpooled.buffer());
                try {
                    buffer.m_130130_((Integer) ids.get(message.getClass()));
                    message.write(buffer);
                    emit("railways:s2c", buffer);
                } finally {
                    buffer.release();
                }
            }
        }
    }
    private static <T extends S2CPacket> T fromWire(Class<T> type, java.util.function.Consumer<FriendlyByteBuf> input) throws Exception {
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            input.accept(buf);
            T packet = type.getConstructor(FriendlyByteBuf.class).newInstance(buf);
            if (buf.isReadable()) throw new AssertionError("Original reader left bytes: " + type.getName());
            return packet;
        } finally {
            buf.release();
        }
    }
    private static void set(Object object, String field, Object value) throws Exception {
        var f = object.getClass().getDeclaredField(field);
        f.setAccessible(true);
        f.set(object, value);
    }
    private static CompoundTag serialize(Object object) throws Exception {
        var f = object.getClass().getDeclaredMethod("serialize");
        f.setAccessible(true);
        return (CompoundTag) f.invoke(object);
    }
    private static void minecart(CompoundTag tag) {
        var buffer = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buffer.writeInt(733);
            buffer.m_130079_(tag);
            var packet = new MinecartControllerUpdatePacket(buffer);
            if (buffer.isReadable()) throw new AssertionError("Original reader left data");
            buffer.clear();
            buffer.writeByte(75);
            packet.write(buffer);
            emit("create:main", buffer);
        } finally {
            buffer.release();
        }
    }
    private static void emit(String channel, FriendlyByteBuf buffer) {
        byte[] bytes = new byte[buffer.readableBytes()];
        buffer.getBytes(buffer.readerIndex(), bytes);
        System.out.println(channel + "\t" + HexFormat.of().formatHex(bytes));
    }
}
