import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.HexFormat;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.Arrays;
import com.github.teamfossilsarcheology.fossil.entity.data.AI;
import com.github.teamfossilsarcheology.fossil.entity.data.Attribute;
import com.github.teamfossilsarcheology.fossil.entity.data.EntityDataLoader.Data;
import com.github.teamfossilsarcheology.fossil.entity.prehistoric.base.PrehistoricEntityInfoAI.*;
import com.github.teamfossilsarcheology.fossil.entity.variant.*;
import com.github.teamfossilsarcheology.fossil.food.Diet;
import com.github.teamfossilsarcheology.fossil.food.FoodType;
import com.github.teamfossilsarcheology.fossil.network.*;
import io.netty.buffer.Unpooled;
import net.minecraft.SharedConstants;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.server.Bootstrap;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.block.Blocks;

/** Original Fossil codecs only, with no server, handlers or world. */
final class PackFossilSyncProbe {
    public static void main(String[] args) throws Exception {
        SharedConstants.m_142977_();
        Bootstrap.m_135870_();

        var a = new Attribute(1, 2, 3, 4, .75, .125, .25, .375, .5, .625, .875, 8, 9, .125, .25);
        var ai = new AI(Activity.NOCTURNAL, Attacking.TAIL_SWING, Climbing.ARTHROPOD,
            Response.TERRITORIAL, Taming.AQUATIC_GEM, Moving.WALK_AND_GLIDE);
        var data = new Data(a, ai, Diet.OMNIVORE, .25f, .5f, .75f, 8, 12, 64, 7, true, false);
        verify(new S2CSyncEntityInfoMessage(Map.of("demo", data)));

        var cow = BuiltInRegistries.f_256780_.m_7745_(new ResourceLocation("minecraft", "cow"));
        verify(new S2CSyncFoodMappingsMessage(
            Map.of(FoodType.PLANT, Map.of(Blocks.f_50016_, 7)),
            Map.of(FoodType.FISH, Map.of(Items.f_42412_, 16)),
            Map.of(FoodType.MEAT, Map.of(cow, 20)),
            Set.of(cow)));

        var cc = ConfigCondition.class.getDeclaredConstructor(String.class);
        cc.setAccessible(true);
        var dc = DateCondition.class.getDeclaredConstructor(double.class, int.class, LocalDate.class);
        dc.setAccessible(true);
        var variant = new Variant("night", "probe_texture", true, false, true, new VariantCondition[]{
            new NameTagCondition("moss"), new NbtCondition("DemoKey"), cc.newInstance("probeOnly"),
            dc.newInstance(.25, 2, LocalDate.of(LocalDate.now().getYear(), 7, 14))});
        verify(new S2CSyncEntityVariantsMessage(Map.of("demo", Map.of("night", variant))));

        var in = new FriendlyByteBuf(Unpooled.buffer());
        try {
            in.m_130130_(1); in.m_130070_("exampleInt"); in.writeInt(-17);
            in.m_130130_(1); in.m_130070_("exampleFlag"); in.writeBoolean(true);
            var config = decoder(S2CSyncConfigMessage.class).newInstance(in);
            if (in.isReadable()) throw new IllegalStateException("Original config reader left bytes");
            verify(config);
        } finally { in.release(); }
    }

    private static java.lang.reflect.Constructor<?> decoder(Class<?> type) throws Exception {
        var method = type.getDeclaredConstructor(FriendlyByteBuf.class);
        method.setAccessible(true);
        return method;
    }

    private static void verify(Object original) throws Exception {
        Class<?> type = original.getClass();
        var write = type.getDeclaredMethod("write", FriendlyByteBuf.class);
        write.setAccessible(true);
        var in = new FriendlyByteBuf(Unpooled.buffer());
        var out = new FriendlyByteBuf(Unpooled.buffer());
        try {
            write.invoke(original, in);
            var encoded = bytes(in);
            var decoded = decoder(type).newInstance(in);
            if (in.isReadable()) throw new IllegalStateException(type.getSimpleName() + " left bytes");
            write.invoke(decoded, out);
            if (!Arrays.equals(encoded, bytes(out))) throw new IllegalStateException(type.getSimpleName() + " changed bytes");
            var hash = UUID.nameUUIDFromBytes(type.getName().getBytes(StandardCharsets.UTF_8)).toString().replace("-", "");
            System.out.println(hash + "\t" + HexFormat.of().formatHex(encoded));
        } finally { out.release(); in.release(); }
    }

    private static byte[] bytes(FriendlyByteBuf buf) {
        var bytes = new byte[buf.readableBytes()];
        buf.getBytes(buf.readerIndex(), bytes);
        return bytes;
    }
}
