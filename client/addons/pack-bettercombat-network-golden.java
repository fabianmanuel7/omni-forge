import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import net.bettercombat.BetterCombat;
import net.bettercombat.api.WeaponAttributes;
import net.bettercombat.api.WeaponAttributes.Attack;
import net.bettercombat.api.WeaponAttributes.Condition;
import net.bettercombat.api.WeaponAttributes.HitBoxShape;
import net.bettercombat.api.WeaponAttributes.Sound;
import net.bettercombat.config.ServerConfig;
import net.bettercombat.forge.network.PacketWrapper;
import net.bettercombat.logic.AnimatedHand;
import net.bettercombat.logic.WeaponRegistry;
import net.bettercombat.network.Packets;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;

class PackBetterCombatNetworkGolden {
    public static void main(String[] args) throws Exception {
        var output = Files.createDirectories(Path.of(args[0]));
        var config = new ServerConfig();
        write(output, "config", Packets.ConfigSync.ID, Packets.ConfigSync.write(config));
        write(output, "animation", Packets.AttackAnimation.ID,
            new Packets.AttackAnimation(1987, AnimatedHand.OFF_HAND, Packets.AttackAnimation.StopSymbol, 4.5f, 0.75f).write());
        write(output, "sound", Packets.AttackSound.ID,
            new Packets.AttackSound(-1.5, 64, 82, "bettercombat:claymore", 0.75f, 1.5f, Long.MIN_VALUE + 7).write());

        BetterCombat.config = config;
        var attack = new Attack(new Condition[]{Condition.MOUNTED}, HitBoxShape.VERTICAL_PLANE,
            1.25, 100.5, 0.5, "bettercombat:uppercut", new Sound("bettercombat:swing"), null);
        var attributes = new WeaponAttributes(3.5, "bettercombat:ready", null, true, "rod", new Attack[]{attack});
        for (int i = 0; i < 64; i++) WeaponRegistry.register(new ResourceLocation("fixture", "tool_" + i), attributes);
        config.weapon_registry_compression = false;
        WeaponRegistry.encodeRegistry();
        write(output, "registry-plain", Packets.WeaponRegistrySync.ID, WeaponRegistry.getEncodedRegistry());
        config.weapon_registry_compression = true;
        WeaponRegistry.encodeRegistry();
        write(output, "registry-gzip", Packets.WeaponRegistrySync.ID, WeaponRegistry.getEncodedRegistry());
    }

    private static void write(Path output, String name, ResourceLocation id, FriendlyByteBuf body) throws Exception {
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buf.writeByte(0);  // Forge IndexedMessageCodec, PacketWrapper registration 0.
            PacketWrapper.encode(new PacketWrapper(true, id, body), buf);
            var data = new byte[buf.readableBytes()];
            buf.readBytes(data);
            Files.write(output.resolve(name + ".bin"), data);
        } finally { buf.release(); body.release(); }
    }
}
