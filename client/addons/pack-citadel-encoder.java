package omniforge.fixture;

import com.github.alexthe666.citadel.server.entity.pathfinding.raycoms.MNode;
import com.github.alexthe666.citadel.server.message.*;
import com.github.alexthe666.citadel.server.tick.modifier.*;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.util.Set;
import java.util.function.Consumer;
import net.minecraft.core.BlockPos;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.network.FriendlyByteBuf;

final class PackCitadelEncoder {
    private static void emit(int id, Consumer<FriendlyByteBuf> writer) {
        var buffer = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buffer.writeByte(id);
            writer.accept(buffer);
            System.out.println(ByteBufUtil.hexDump(buffer));
        } finally {
            buffer.release();
        }
    }

    public static void main(String[] args) {
        var entityTag = new CompoundTag();
        entityTag.m_128359_("Example", "a\0\uD83D\uDC08");
        var global = new GlobalTickRateModifier(45, 0.5f);
        var rows = new ListTag();
        rows.add(global.toTag());
        rows.add(new CelestialTickRateModifier(37, 1.5f).toTag());
        // The local classes depend on bootstrapped Minecraft/Forge registries.
        // Supply their audited scope fields using the real NBT and packet writers.
        var position = new GlobalTickRateModifier(72, 2.0f).toTag();
        position.m_128405_("TickRateType", 2);
        position.m_128359_("Dimension", "minecraft:the_nether");
        position.m_128347_("Range", 12.5);
        position.m_128347_("CenterX", 0.5);
        position.m_128347_("CenterY", -9.0);
        position.m_128347_("CenterZ", 16.25);
        rows.add(position);
        var entity = new GlobalTickRateModifier(60, 0.75f).toTag();
        entity.m_128405_("TickRateType", 3);
        entity.m_128359_("Dimension", "minecraft:the_nether");
        entity.m_128347_("Range", 4.0);
        entity.m_128405_("EntityId", 1009);
        entity.m_128359_("EntityType", "minecraft:cat");
        rows.add(entity);
        var rates = new CompoundTag();
        rates.m_128365_("TickRateModifiers", rows);
        var a = new BlockPos(-7, 126, 11);
        var b = new BlockPos(65, -41, -24);
        var root = new MNode(a, 12.0);
        var target = new MNode(root, b, 4.25, 8.0, 12.25);
        target.setReachedByWorker(true);
        emit(0, buffer -> PropertiesMessage.write(new PropertiesMessage("CitadelTagUpdate", entityTag, 1009), buffer));
        emit(1, buffer -> AnimationMessage.write(new AnimationMessage(1009, -1), buffer));
        emit(2, buffer -> SyncClientTickRateMessage.write(new SyncClientTickRateMessage(rates), buffer));
        emit(3, buffer -> DanceJukeboxMessage.write(new DanceJukeboxMessage(1009, true, b), buffer));
        emit(4, new MessageSyncPath(Set.of(root), Set.of(), Set.of(target))::write);
        emit(5, new MessageSyncPathReached(Set.of(b))::write);
        emit(2, buffer -> SyncClientTickRateMessage.write(new SyncClientTickRateMessage(new CompoundTag()), buffer));
        emit(0, buffer -> PropertiesMessage.write(new PropertiesMessage("unknown", null, 1009), buffer));
        // A UTF-8 BOM at the start of the value is a literal character in Citadel.
        emit(0, buffer -> PropertiesMessage.write(new PropertiesMessage("\uFEFFCitadelTagUpdate", entityTag, 1009), buffer));
    }
}
