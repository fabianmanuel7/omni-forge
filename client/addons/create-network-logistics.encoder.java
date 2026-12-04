package omniforge.fixture;

import com.simibubi.create.compat.computercraft.AttachedComputerPacket;
import com.simibubi.create.compat.trainmap.TrainMapSync;
import com.simibubi.create.compat.trainmap.TrainMapSyncPacket;
import com.simibubi.create.content.contraptions.ContraptionColliderLockPacket;
import com.simibubi.create.content.contraptions.actors.contraptionControls.ContraptionDisableActorPacket;
import com.simibubi.create.content.equipment.tool.KnockbackPacket;
import com.simibubi.create.content.kinetics.chainConveyor.ClientboundChainConveyorRidingPacket;
import com.simibubi.create.content.logistics.BigItemStack;
import com.simibubi.create.content.logistics.box.PackageDestroyPacket;
import com.simibubi.create.content.logistics.factoryBoard.FactoryPanelBlock.PanelSlot;
import com.simibubi.create.content.logistics.factoryBoard.FactoryPanelEffectPacket;
import com.simibubi.create.content.logistics.factoryBoard.FactoryPanelPosition;
import com.simibubi.create.content.logistics.packagerLink.WiFiEffectPacket;
import com.simibubi.create.content.logistics.redstoneRequester.RedstoneRequesterEffectPacket;
import com.simibubi.create.content.logistics.stockTicker.LogisticalStockResponsePacket;
import com.simibubi.create.content.logistics.tableCloth.ShopUpdatePacket;
import com.simibubi.create.foundation.networking.SimplePacketBase;
import com.simibubi.create.infrastructure.debugInfo.ServerDebugInfoPacket;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.util.*;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.Registries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceKey;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.phys.Vec3;

/** Exact original writers; no sockets, world changes or active actions. */
final class CreateNetworkLogisticsEncoder {
    static void emit(int id, SimplePacketBase packet) {
        var buffer = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buffer.writeByte(id);
            packet.write(buffer);
            System.out.println("CREATE_LOGISTICS_CODEC=" + id + " " + ByteBufUtil.hexDump(buffer));
        } finally { buffer.release(); }
    }

    static ServerDebugInfoPacket debugPacket() {
        var buffer = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buffer.m_130130_(1);
            buffer.writeBoolean(true);
            buffer.m_130070_("root");
            buffer.m_130130_(1);
            buffer.writeBoolean(true);
            buffer.m_130070_("nested");
            buffer.m_130130_(1);
            buffer.writeBoolean(false);
            buffer.m_130070_("key");
            buffer.m_130070_("value");
            return new ServerDebugInfoPacket(buffer);
        } finally { buffer.release(); }
    }

    public static void main(String[] args) {
        SharedConstants.m_142977_();
        Bootstrap.m_135870_();
        var pos = new BlockPos(-3, 17, 240);
        var other = new BlockPos(11, -13, -4);
        var apple = new ItemStack(Items.f_42412_, 3);
        var a = UUID.fromString("00112233-4455-6677-8899-aabbccddeeff");
        var b = UUID.fromString("11002233-4455-6677-8899-aabbccddeeff");
        emit(100, new ContraptionDisableActorPacket(27, apple, true));
        emit(101, new ContraptionColliderLockPacket(28, -3.25D, 39));
        emit(102, new AttachedComputerPacket(pos, true));
        emit(103, debugPacket());
        emit(104, new PackageDestroyPacket(new Vec3(4.125D, -25.5D, 11.25D), apple));
        emit(105, new LogisticalStockResponsePacket(false, pos, List.of(new BigItemStack(apple, 1_000_000_000))));
        emit(105, new LogisticalStockResponsePacket(true, pos, List.of()));
        emit(106, new FactoryPanelEffectPacket(new FactoryPanelPosition(pos, PanelSlot.TOP_RIGHT),
            new FactoryPanelPosition(other, PanelSlot.BOTTOM_LEFT), true));
        emit(107, new WiFiEffectPacket(pos));
        emit(108, new RedstoneRequesterEffectPacket(other, false));
        emit(109, new KnockbackPacket(60.0F, 1.5F));

        var train = new TrainMapSync.TrainMapSyncEntry();
        train.positions = new float[] {1.25F, -4.5F, 19.5F};
        train.dimensions = Arrays.asList(ResourceKey.m_135785_(Registries.f_256858_, new ResourceLocation("minecraft", "overworld")), null);
        train.state = TrainMapSync.TrainState.SCHEDULE_INTERRUPTED;
        train.signalState = TrainMapSync.SignalState.BLOCK_SIGNAL;
        train.fueled = true;
        train.backwards = false;
        train.targetStationDistance = 17;
        train.ownerName = "FixtureUser";
        train.targetStationName = "FixtureStop";
        train.waitingForTrain = b;
        var full = new TrainMapSyncPacket(false);
        full.add(a, train);
        emit(110, full);
        var light = new TrainMapSyncPacket(true);
        light.add(a, train);
        emit(110, light);

        emit(111, new ClientboundChainConveyorRidingPacket(List.of(a, b)));
        emit(111, new ClientboundChainConveyorRidingPacket(List.of()));
        emit(112, new ShopUpdatePacket(pos));
    }
}
