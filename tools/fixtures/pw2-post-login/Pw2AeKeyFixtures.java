package omniforge.fixture;

import appeng.api.stacks.AEFluidKey;
import appeng.api.stacks.AEItemKey;
import appeng.api.stacks.AEKey;
import appeng.api.stacks.AEKeyType;
import appeng.api.stacks.AEKeyTypesInternal;
import appeng.api.stacks.GenericStack;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.Set;
import net.minecraft.core.Registry;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.Item;
import net.minecraft.world.level.material.Fluid;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;
import net.minecraftforge.registries.RegistryManager;

/** AE2 15.4.12 detached originals. No storage, AE network, game action or packet handler. */
final class Pw2AeKeyFixtures {
    static void capture(Path out) throws Exception {
        var registry = AEKeyTypesInternal.getRegistry();
        var name = new ResourceLocation("ae2:keytypes");
        var itemType = AEKeyType.items();
        var fluidType = AEKeyType.fluids();
        check(registry != null && name.equals(registry.getRegistryName())
                && RegistryManager.ACTIVE.getRegistry(name) == (Object) registry, "active registry");
        var snap = registry.makeSnapshot();
        check(registry.getKeys().equals(Set.of(itemType.getId(), fluidType.getId()))
                && registry.getKeys().equals(snap.ids.keySet()) && snap.aliases.isEmpty()
                && snap.overrides.isEmpty() && snap.blocked.isEmpty(), "exact AE2 registry");
        var auth = new StringBuilder("kind\tname\tid\n");
        var ids = new HashSet<Integer>();
        for (var type : new AEKeyType[]{itemType, fluidType}) {
            boolean item = type == itemType;
            var resource = type.getId();
            int id = type.getRawId();
            check(resource.toString().equals(item ? "ae2:i" : "ae2:f")
                    && type.getKeyClass() == (item ? AEItemKey.class : AEFluidKey.class)
                    && id >= 0 && id <= 127 && ids.add(id) && AEKeyType.fromRawId(id) == type
                    && registry.getValue(resource) == type && registry.getValue(id) == type
                    && registry.getID(resource) == id && registry.getID(type) == id
                    && resource.equals(registry.getKey(type)) && snap.ids.getInt(resource) == id, "AE type " + resource);
            auth.append(item ? "item" : "fluid").append('\t').append(resource).append('\t').append(id).append('\n');
        }
        var stone = new ResourceLocation("minecraft:stone");
        var water = new ResourceLocation("minecraft:water");
        Item stoneValue = BuiltInRegistries.f_257033_.m_7745_(stone);
        Fluid waterValue = BuiltInRegistries.f_257020_.m_7745_(water);
        int stoneId = contentId(BuiltInRegistries.f_257033_, (ForgeRegistry<Item>) ForgeRegistries.ITEMS, stone, stoneValue);
        int waterId = contentId(BuiltInRegistries.f_257020_, (ForgeRegistry<Fluid>) ForgeRegistries.FLUIDS, water, waterValue);
        var item = AEItemKey.of(stoneValue);
        var fluid = AEFluidKey.of(waterValue);
        check(item != null && fluid != null && item.getItem() == stoneValue && fluid.getFluid() == waterValue
                && item.getTag() == null && fluid.getTag() == null && item.getType() == itemType
                && fluid.getType() == fluidType && item.getId().equals(stone) && fluid.getId().equals(water)
                && Item.m_41393_(stoneValue) == stoneId, "tagless contents");
        var samples = new StringBuilder("specimen\tshape\ttype\tresource\tcontentId\tamount\tbytes\tsha256\n");
        sample(out, samples, "ae-key-item.bin", false, item, stoneId, 0);
        sample(out, samples, "ae-key-fluid.bin", false, fluid, waterId, 0);
        sample(out, samples, "ae-stack-item.bin", true, item, stoneId, 300);
        sample(out, samples, "ae-stack-fluid.bin", true, fluid, waterId, 1000);
        sample(out, samples, "ae-stack-empty.bin", true, null, -1, 0);
        Files.writeString(out.resolve("ae-key-authority.tsv"), auth, StandardOpenOption.CREATE_NEW);
        Files.writeString(out.resolve("ae-key-samples.tsv"), samples, StandardOpenOption.CREATE_NEW);
    }

    private static <T> int contentId(Registry<T> mc, ForgeRegistry<T> forge, ResourceLocation name, T v) {
        check(v != null && mc.m_7981_(v).equals(name) && forge.containsKey(name)
                && forge.getKey(v).equals(name) && forge.getValue(name) == v, "content " + name);
        int id = mc.m_7447_(v);
        check(id >= 0 && mc.m_7942_(id) == v && forge.getValue(id) == v && forge.getID(name) == id
                && forge.getID(v) == id, "numeric content " + name);
        return id;
    }

    private static void sample(Path out, StringBuilder rows, String filename, boolean stack, AEKey key,
            int contentId, long amount) throws Exception {
        var wire = new FriendlyByteBuf(Unpooled.buffer(32, 256));
        var again = new FriendlyByteBuf(Unpooled.buffer(32, 256));
        try {
            GenericStack value = stack && key != null ? new GenericStack(key, amount) : null;
            if (stack) GenericStack.writeBuffer(value, wire); else AEKey.writeKey(wire, key);
            byte[] bytes = ByteBufUtil.getBytes(wire);
            AEKey decoded;
            if (stack) {
                var read = GenericStack.readBuffer(wire);
                check(value == null ? read == null : read != null && read.amount() == amount, "stack read " + filename);
                decoded = read == null ? null : read.what();
                GenericStack.writeBuffer(read, again);
            } else {
                decoded = AEKey.readKey(wire);
                check(decoded != null, "key read " + filename);
                AEKey.writeKey(again, decoded);
            }
            check(key == null ? decoded == null : decoded != null && decoded.equals(key)
                    && decoded.getType() == key.getType() && decoded.getId().equals(key.getId())
                    && ((decoded instanceof AEItemKey i && i.getItem() == ((AEItemKey)key).getItem() && i.getTag() == null)
                    || (decoded instanceof AEFluidKey f && f.getFluid() == ((AEFluidKey)key).getFluid() && f.getTag() == null)),
                    "decoded object " + filename);
            check(!wire.isReadable() && bytes.length > 0 && Arrays.equals(bytes, ByteBufUtil.getBytes(again)),
                    "native exhaustion and rewrite " + filename);
            String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
            Files.write(out.resolve(filename), bytes, StandardOpenOption.CREATE_NEW);
            rows.append(filename).append('\t').append(stack ? "stack" : "key").append('\t')
                    .append(key == null ? "-" : key.getType().getId().toString()).append('\t')
                    .append(key == null ? "-" : key.getId().toString()).append('\t')
                    .append(key == null ? "-" : Integer.toString(contentId)).append('\t')
                    .append(stack && key != null ? Long.toString(amount) : "-").append('\t')
                    .append(bytes.length).append('\t').append(hash).append('\n');
        } finally { again.release(); wire.release(); }
    }

    private static void check(boolean condition, String where) {
        if (!condition) throw new IllegalStateException("Unexpected stock AE2 key fixture: " + where);
    }
}
