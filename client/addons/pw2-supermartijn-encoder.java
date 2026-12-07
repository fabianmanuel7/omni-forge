package omniforge.fixture;

import com.supermartijn642.configlib.ConfigLib;
import com.supermartijn642.configlib.ConfigSyncPacket;
import com.supermartijn642.configlib.ModConfig;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.fml.loading.FMLPaths;
import net.Pandarix.betterarcheology.BetterArcheologyConfig;

/** Original PW2 schema and encoder in a disposable config directory; no Forge server. */
final class Pw2SupermartijnEncoder {
    public static void main(String[] args) throws Exception {
        if (args.length < 1 || args.length > 2 || (args.length == 2 && !"nondefault".equals(args[1]))) {
            throw new IllegalArgumentException("Pass a new empty test directory and optionally nondefault");
        }
        Path scratch = Path.of(args[0]).toRealPath();
        try (var children = Files.list(scratch)) {
            if (children.findAny().isPresent()) throw new IllegalArgumentException("Expected an empty test directory");
        }
        FMLPaths.loadAbsolutePaths(scratch);
        if (args.length == 2) {
            // Hand-authored values on valid range boundaries; never read the original pack config.
            Files.writeString(FMLPaths.CONFIGDIR.get().resolve("betterarcheology-common.toml"), """
                [Totems.Growth]
                growthTotemGrowRadius = 50
                growthTotemGrowChance = 1
                [Artifacts.SoaringWinds]
                soaringWindsBoost = 3.0
                [Fossils]
                fossilFleeRange = 10
                guardianFossilEffectsEnabled = false
                """);
        }
        BetterArcheologyConfig.init();

        Field configs = ConfigLib.class.getDeclaredField("SYNCABLE_CONFIGS");
        configs.setAccessible(true);
        List<?> registered = (List<?>) configs.get(null);
        if (registered.size() != 1) throw new IllegalStateException("Expected one syncable Better Archeology config");
        ModConfig<?> config = (ModConfig<?>) registered.get(0);
        if (!"betterarcheology-common.toml".equals(config.getIdentifier())) {
            throw new IllegalStateException("Unexpected Better Archeology identifier");
        }
        Constructor<ConfigSyncPacket> constructor = ConfigSyncPacket.class.getDeclaredConstructor(ModConfig.class);
        constructor.setAccessible(true);
        Method encode = ConfigLib.class.getDeclaredMethod("createSyncedEntriesPacket", ConfigSyncPacket.class, FriendlyByteBuf.class);
        encode.setAccessible(true);
        var out = new FriendlyByteBuf(Unpooled.buffer());
        try {
            out.writeByte(0); // Exact Forge IndexedMessageCodec discriminator; ConfigLib encodes the rest.
            encode.invoke(null, constructor.newInstance(config), out);
            System.out.println(ByteBufUtil.hexDump(out));
        } finally {
            out.release();
        }
    }
}
