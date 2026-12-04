package net.mehvahdjukaar.supplementaries.common.misc.mob_container;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.util.*;
import net.mehvahdjukaar.moonlight.api.platform.network.Message;
import net.mehvahdjukaar.supplementaries.common.block.tiles.SpeakerBlockTile;
import net.mehvahdjukaar.supplementaries.common.block.hourglass.HourglassTimeData;
import net.mehvahdjukaar.supplementaries.common.misc.mob_container.BuiltinAnimation;
import net.mehvahdjukaar.supplementaries.common.misc.mob_container.DataDefinedCatchableMob;
import net.minecraft.core.Holder;
import net.minecraft.core.HolderSet;
import net.mehvahdjukaar.supplementaries.common.misc.globe.GlobeData;
import net.mehvahdjukaar.supplementaries.common.misc.songs.Song;
import net.mehvahdjukaar.supplementaries.common.network.*;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.item.trading.MerchantOffer;
import net.minecraft.world.item.trading.MerchantOffers;
import net.minecraft.world.phys.Vec3;

final class SupplementariesNetworkEncoder {
    static final UUID id = UUID.fromString("00112233-4455-6677-8899-aabbccddeeff");
    static final Vec3 pos = new Vec3(2.5D, -8.125D, 14.25D);
    static final BlockPos block = new BlockPos(-21, 64, 17);
    interface PacketMaker { Message make(FriendlyByteBuf fixture); }

    static void emit(int discriminator, Message message) {
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buf.writeByte(discriminator);
            message.writeToBuffer(buf);
            System.out.println("SUPPLEMENTARIES_CODEC=" + discriminator + " " + ByteBufUtil.hexDump(buf));
        } finally { buf.release(); }
    }

    // Where only an entity/world constructor exists, seed its public wire
    // constructor, then run and verify the independent original writer.
    static void fromFixture(int index, java.util.function.Consumer<FriendlyByteBuf> input, PacketMaker maker) {
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            input.accept(buf);
            emit(index, maker.make(buf));
        } finally { buf.release(); }
    }

    public static void main(String[] args) {
        SharedConstants.m_142977_();
        Bootstrap.m_135870_();
        var apple = new ItemStack(Items.f_42412_, 3);
        var trades = new MerchantOffers();
        trades.add(new MerchantOffer(apple, ItemStack.f_41583_, apple, 2, 6, 4, 0.25F, -3));

        emit(0, new ClientBoundPlaySpeakerMessagePacket(Component.m_237113_("fixture"), Component.m_237113_("<filtered>"), SpeakerBlockTile.Mode.TITLE));
        var globe = new CompoundTag();
        globe.m_128356_("seed", 42L);
        emit(1, new ClientBoundSyncGlobeDataPacket(new GlobeData(globe)));
        emit(2, new ClientBoundSendLoginPacket(Map.of(id, "FixtureUser")));
        emit(3, new ClientBoundSyncTradesPacket(7, trades, 3, 12, true, false));
        emit(4, new ClientBoundSendKnockbackPacket(pos, 19));
        emit(5, new ClientBoundSyncAntiqueInk(block, true));
        emit(6, new ClientBoundSyncSongsPacket(List.of(new Song("codec_fixture", 2, List.of(2, 3), "fixture", 4))));
        fromFixture(7, b -> { b.m_130064_(block); b.m_130130_(0); b.m_130130_(1); b.m_130130_(3); }, ClientBoundSetSlidingBlockEntityPacket::new);
        var hourglass = new HourglassTimeData(HolderSet.m_205809_(Holder.m_205709_(Items.f_42412_)),
            60, 4, Optional.empty(), 2);
        emit(8, new ClientBoundSyncHourglassPacket(List.of(hourglass)));
        var mob = new DataDefinedCatchableMob(List.of(new ResourceLocation("minecraft", "cow")),
            0.1F, 0.25F, 3, Optional.empty(), 1, BuiltinAnimation.Type.values()[0],
            DataDefinedCatchableMob.TickMode.values()[0], Optional.empty(), Optional.empty());
        emit(9, new ClientBoundSyncCapturedMobsPacket(Set.of(mob), mob));
        emit(10, new ClientBoundSetSongPacket("demo", id));
        emit(11, new ClientBoundParticlePacket(pos, ClientBoundParticlePacket.Type.CONFETTI, -9, new Vec3(-1, 2, 3)));
        emit(12, new ClientBoundSyncTradesPacket(7, trades, 3, 12, true, false));
        fromFixture(13, b -> { b.m_130130_(19); b.m_130130_(2); b.m_130130_(-4); b.m_130130_(120); }, ClientBoundPlaySongNotesPacket::new);
        emit(14, new ClientBoundOpenConfigsPacket());
        fromFixture(15, b -> { b.m_130130_(1); b.m_130085_(new ResourceLocation("minecraft", "the_nether")); b.m_130130_(22); }, ClientBoundSyncAmbientLightPacket::new);
        emit(16, new ClientBoundFluteParrotsPacket(19, true));
        emit(17, new ClientBoundExplosionPacket(ClientBoundExplosionPacket.Type.CANNONBALL, pos, 2.25F,
            List.of(new BlockPos(4, -11, 19)), new Vec3(0.25D, 0.5D, 0.75D), -1));
        emit(18, new ClientBoundSyncSlimedMessage(19, 27));
        emit(19, new ClientBoundControlCannonPacket(block));
        fromFixture(31, b -> { b.m_130130_(19); b.m_130055_(apple); }, SyncEquippedQuiverPacket::new);
        fromFixture(32, b -> { b.m_130130_(19); b.writeBoolean(true); }, SyncPartyCreeperPacket::new);
        emit(33, new PicklePacket(id, true, false));
        emit(33, new PicklePacket(null, false, true));
    }
}
