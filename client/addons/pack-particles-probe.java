package omniforge.fixture;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;

import java.util.HexFormat;
import io.netty.buffer.Unpooled;
import net.minecraft.core.BlockPos;
import net.minecraft.core.particles.*;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundLevelParticlesPacket;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.Items;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.gameevent.BlockPositionSource;
import net.minecraft.world.level.material.Fluids;
import net.minecraftforge.fluids.FluidStack;
import org.joml.Vector3f;
import com.simibubi.create.content.fluids.particle.FluidParticleData;
import com.simibubi.create.content.kinetics.base.RotationIndicatorParticleData;
import com.simibubi.create.content.kinetics.fan.AirFlowParticleData;
import com.simibubi.create.foundation.particle.AirParticleData;
import com.simibubi.create.content.kinetics.steamEngine.SteamJetParticleData;
import com.simibubi.create.content.trains.CubeParticleData;
import com.railwayteam.railways.content.smokestack.particles.legacy.SmokeParticleData;
import com.railwayteam.railways.content.smokestack.particles.chimneypush.ChimneyPushParticleData;
import com.railwayteam.railways.content.smokestack.particles.puffs.PuffSmokeParticleData;
import se.mickelus.tetra.client.particle.PlainParticleOption;
import se.mickelus.tetra.client.particle.SweepingStrikeParticleOption;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.RegistryManager;

/** Local registry and wire audit. Never opens a player connection. */
@Mod("omni_particles_fixture")
public final class PackParticlesProbe {
    public PackParticlesProbe() {
        MinecraftForge.EVENT_BUS.addListener(this::afterStart);
    }

    private void afterStart(ServerStartedEvent event) {
        var snapshot = RegistryManager.ACTIVE.takeSnapshot(false).get(ForgeRegistries.Keys.PARTICLE_TYPES.m_135782_());
        var lines = new ArrayList<String>();
        var goldens = new ArrayList<String>();
        for (var row : snapshot.ids.object2IntEntrySet()) {
            var particle = ForgeRegistries.PARTICLE_TYPES.getValue(row.getKey());
            if (particle == null) throw new IllegalStateException("Missing particle " + row.getKey());
            lines.add(row.getIntValue() + "\t" + row.getKey() + "\t" + particle.getClass().getName() + "\t" +
                (particle.getClass() == SimpleParticleType.class ? "simple" : "special"));
            String key = row.getKey().toString();
            addGolden(goldens, row.getIntValue(), key, sample(key, particle), particle);
            if (key.equals("minecraft:vibration")) {
                var entity = new FriendlyByteBuf(Unpooled.buffer());
                try {
                    entity.m_130085_(new ResourceLocation("minecraft:entity"));
                    entity.m_130130_(321);
                    entity.writeFloat(1.75f);
                    entity.m_130130_(16);
                    addGolden(goldens, row.getIntValue(), key + "#entity", readBody(particle, entity), particle);
                } finally { entity.release(); }
            }
            if (key.equals("create:fluid_particle")) {
                addGolden(goldens, row.getIntValue(), key + "#empty", fluid(particle, FluidStack.EMPTY), particle);
            }
        }
        lines.sort(String::compareTo);
        try {
            goldens.sort(String::compareTo);
            Files.write(Path.of("omni-particles-golden.tsv"), goldens, StandardCharsets.UTF_8);
            Files.write(Path.of("omni-particles.tsv"), lines, StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private static <T extends ParticleOptions> T readBody(ParticleType<T> type, FriendlyByteBuf buffer) {
        return type.m_123743_().m_6507_(type, buffer);
    }

    @SuppressWarnings("unchecked")
    private static ParticleOptions fluid(ParticleType<?> type, FluidStack stack) {
        return new FluidParticleData((ParticleType<FluidParticleData>)type, stack);
    }

    @SuppressWarnings("unchecked")
    private static ParticleOptions sample(String key, ParticleType<?> type) {
        switch (key) {
            case "minecraft:block", "minecraft:block_marker", "minecraft:falling_dust", "yungscavebiomes:ancient_dust":
                return new BlockParticleOption((ParticleType<BlockParticleOption>)type, Blocks.f_50016_.m_49966_());
            case "minecraft:dust":
                return new DustParticleOptions(new Vector3f(.25f, .5f, .75f), 2.0f);
            case "minecraft:dust_color_transition":
                return new DustColorTransitionOptions(new Vector3f(.25f, .5f, .75f), new Vector3f(.875f, .625f, .125f), 2.0f);
            case "minecraft:item":
                return new ItemParticleOption((ParticleType<ItemParticleOption>)type, new ItemStack(Items.f_42412_, 3));
            case "minecraft:vibration":
                return new VibrationParticleOption(new BlockPositionSource(new BlockPos(-2, 64, 12)), 17);
            case "minecraft:sculk_charge":
                return new SculkChargeParticleOptions(.875f);
            case "minecraft:shriek":
                return new ShriekParticleOption(145);
            case "tetra:sweeping_strike":
                return new SweepingStrikeParticleOption(150, true, .75f, -.25f);
            case "tetra:plain":
                return new PlainParticleOption(new Vector3f(.25f, .5f, .75f), -.25f, .875f);
            case "railways:smoke":
                return new SmokeParticleData(true, .25f, .5f, .75f);
            case "railways:smoke_puff_small":
                return new PuffSmokeParticleData.Small(true, .25f, .5f, .75f);
            case "railways:smoke_puff_medium":
                return new PuffSmokeParticleData.Medium(false, .25f, .5f, .75f);
            case "railways:chimneypush_small":
                return new ChimneyPushParticleData.Small(true, .25f, .5f, .75f);
            case "railways:chimneypush_medium":
                return new ChimneyPushParticleData.Medium(false, .25f, .5f, .75f);
            case "create:air":
                return new AirParticleData(.25f, .5f);
            case "create:air_flow":
                return new AirFlowParticleData(-1, 64, 1025);
            case "create:steam_jet":
                return new SteamJetParticleData(.875f);
            case "create:cube":
                return new CubeParticleData(.25f, .5f, .75f, 2f, 321, true);
            case "create:rotation_indicator":
                return new RotationIndicatorParticleData(0x241522, .25f, .5f, .75f, 321, 'z');
            case "create:fluid_particle", "create:basin_fluid", "create:fluid_drip":
                var nbt = new CompoundTag();
                nbt.m_128405_("probe", 42);
                return fluid(type, new FluidStack(Fluids.f_76193_, 750, nbt));
            default:
                var empty = new FriendlyByteBuf(Unpooled.buffer(0));
                try { return readBody(type, empty); }
                finally { empty.release(); }
        }
    }

    private static void addGolden(ArrayList<String> lines, int id, String key, ParticleOptions data, ParticleType<?> type) {
        var packet = new ClientboundLevelParticlesPacket(data, true, 1.25, 2.5, -3.75, .125f, -.25f, .5f, .875f, 3);
        var wire = new FriendlyByteBuf(Unpooled.buffer(64, 4096));
        var body = new FriendlyByteBuf(Unpooled.buffer(64, 4096));
        try {
            if (data.m_6012_() != type) throw new IllegalStateException("Wrong option type " + key);
            data.m_7711_(body);
            packet.m_5779_(wire);
            if (wire.m_130242_() != id) throw new IllegalStateException("Different Forge/native wire ID " + key);
            wire.readerIndex(0);
            String wireHex = hex(wire);
            String bodyHex = hex(body);
            var decoded = new ClientboundLevelParticlesPacket(wire);
            if (wire.isReadable() || decoded.m_132322_().m_6012_() != type) throw new IllegalStateException("Wrong decoded packet " + key);
            wire.clear();
            decoded.m_5779_(wire);
            if (!wireHex.equals(hex(wire))) throw new IllegalStateException("Packet did not roundtrip " + key);
            lines.add(id + "\t" + key + "\t" + bodyHex + "\t" + wireHex);
        } finally { body.release(); wire.release(); }
    }

    private static String hex(FriendlyByteBuf buf) {
        byte[] payload = new byte[buf.readableBytes()];
        buf.getBytes(buf.readerIndex(), payload);
        return HexFormat.of().formatHex(payload);
    }
}
