package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import it.crystalnest.soul_fire_d.api.Fire;
import it.crystalnest.soul_fire_d.api.FireManager;
import it.crystalnest.soul_fire_d.network.packet.RegisterFirePacket;
import it.crystalnest.soul_fire_d.network.packet.UnregisterFirePacket;
import java.util.Objects;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraftforge.fml.javafmlmod.WireContext;

public final class SoulWire {
    private static void check(boolean okay) {
        if (!okay) throw new AssertionError("Original codec projection mismatch");
    }
    private static String describe(Fire f) {
        return f.getFireType() + "|" + f.getDamage() + "|" + f.invertHealAndHarm() + "|" +
            f.getComponent(Fire.Component.SOURCE_BLOCK) + "|" + f.getComponent(Fire.Component.CAMPFIRE_BLOCK);
    }
    public static void main(String[] args) throws Exception {
        WireContext.install();
        net.minecraft.SharedConstants.m_142977_();
        net.minecraft.server.Bootstrap.m_135870_(); // vanilla registries only; no server boot.
        // Isolate CommonModLoader's network-visible fields without registering its enchantments or editing blocks.
        var soul = FireManager.fireBuilder(FireManager.SOUL_FIRE_TYPE).setLight(10).setDamage(2)
            .removeFireAspect().removeFlame().build();
        System.out.println("SOUL_FIXTURE=" + describe(soul));
        // This is the additional mod's unmodified initialization method, not an assumed fire.
        net.mehvahdjukaar.supplementaries.integration.SoulFiredCompat.setup();
        var external = FireManager.getFires();
        check(external.size() == 1);
        System.out.println("SOUL_FIXTURE=" + describe(external.get(0)));

        var type = new ResourceLocation("probe", "ember");
        var source = new ResourceLocation("probe", "block/test_fire");
        var camp = new ResourceLocation("probe", "camp");
        for (int flags = 0; flags < 4; flags++) {
            var builder = FireManager.fireBuilder(type).setDamage(-1.5f).setInvertHealAndHarm(true)
                .removeFireAspect().removeFlame();
            if ((flags & 1) != 0) builder.setComponent(Fire.Component.SOURCE_BLOCK, source);
            else builder.removeComponent(Fire.Component.SOURCE_BLOCK);
            if ((flags & 2) != 0) builder.setComponent(Fire.Component.CAMPFIRE_BLOCK, camp);
            else builder.removeComponent(Fire.Component.CAMPFIRE_BLOCK);
            var b = new FriendlyByteBuf(Unpooled.buffer());
            try {
                b.writeByte(0); // separately pinned by pack's native SimpleChannel census.
                new RegisterFirePacket(builder.build()).write(b);
                String hex = ByteBufUtil.hexDump(b);
                check(b.readUnsignedByte() == 0);
                var decoded = new RegisterFirePacket(b).fire();
                check(!b.isReadable() && type.equals(decoded.getFireType()) && decoded.getDamage() == -1.5f &&
                    decoded.invertHealAndHarm() &&
                    Objects.equals(decoded.getComponent(Fire.Component.SOURCE_BLOCK), (flags & 1) != 0 ? source : null) &&
                    Objects.equals(decoded.getComponent(Fire.Component.CAMPFIRE_BLOCK), (flags & 2) != 0 ? camp : null));
                System.out.println("SOUL_FIXTURE=" + hex);
            } finally { b.release(); }
        }
        var b = new FriendlyByteBuf(Unpooled.buffer());
        try {
            b.writeByte(1);
            new UnregisterFirePacket(type).write(b);
            String hex = ByteBufUtil.hexDump(b);
            check(b.readUnsignedByte() == 1 && new UnregisterFirePacket(b).fireType().equals(type) && !b.isReadable());
            System.out.println("SOUL_FIXTURE=" + hex);
        } finally { b.release(); }
    }
}
