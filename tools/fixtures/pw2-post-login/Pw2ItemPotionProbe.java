package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import net.minecraft.core.NonNullList;
import net.minecraft.core.Registry;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundContainerSetContentPacket;
import net.minecraft.network.protocol.game.ClientboundContainerSetSlotPacket;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.alchemy.Potion;
import net.minecraft.world.item.alchemy.PotionUtils;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;

/** Stock same-boot item/potion identity and packet writers. No player, container session or traffic. */
final class Pw2ItemPotionProbe {
    private static final ResourceLocation BASKET_OLD = key("farmersdelight:basket");
    private static final ResourceLocation BASKET = key("farmersdelight:bamboo_basket");
    private static final ResourceLocation SHELL = key("minecraft:shulker_shell");
    private static final ResourceLocation EMPTY_POTION = key("minecraft:empty");
    private static final ItemStack EMPTY = ItemStack.f_41583_;

    static void capture(Path out) throws Exception {
        var items = (ForgeRegistry<Item>)ForgeRegistries.ITEMS;
        var potions = (ForgeRegistry<Potion>)ForgeRegistries.POTIONS;
        var table = authority(out.resolve("item-authority.tsv"), BuiltInRegistries.f_257033_, items, 17064);
        var potionTable = authority(out.resolve("potion-authority.tsv"), BuiltInRegistries.f_256980_, potions, 104);
        if (items.getRaw(BASKET_OLD) != items.getRaw(BASKET) || !BASKET.equals(table.aliases.get(BASKET_OLD))
            || table.aliases.size() != 1 || table.overrides.size() != 1
            || !"supplementaries".equals(table.overrides.get(SHELL))
            || potionTable.aliases.size() != 0 || potionTable.overrides.size() != 0) throw bad();
        String shellClass = requireItem(SHELL).getClass().getName();
        if (!shellClass.equals("net.mehvahdjukaar.supplementaries.common.items.forge.ShulkerShellItem")) throw bad();

        var rows = new StringBuilder("case\tfile\tmode\tcontainerId\tstateId\tcontentIndex\tlogicalName\twireName\twireId\tcount\tshareTagBase64\n");
        var stack = new ItemStack(requireItem(key("minecraft:apple")), 3);
        var mod = new ItemStack(requireItem(key("create:andesite_alloy")), 9);
        var damaged = new ItemStack(requireItem(key("minecraft:diamond_pickaxe")));
        damaged.m_41721_(17);
        damaged.m_41784_().m_128359_("OmniForgeFixture", "stock-only");
        var basket = new ItemStack(items.getRaw(BASKET_OLD), 2);
        var shell = new ItemStack(requireItem(SHELL));
        var all = NonNullList.m_122780_(46, EMPTY);
        all.set(9,mod); all.set(36,damaged); all.set(45,shell);
        content(out,rows,"content",0,321,all,stack);
        slot(out,rows,"empty",0,322,36,EMPTY,null,null);
        slot(out,rows,"cursor",-1,322,-1,stack,null,null);
        slot(out,rows,"modded",-2,323,8,mod,null,null);
        slot(out,rows,"damaged",0,324,36,damaged,null,null);
        slot(out,rows,"basket",0,325,9,basket,BASKET_OLD,null);
        slot(out,rows,"shulker",0,326,45,shell,null,null);
        potion(out,rows,"potion-vanilla",key("minecraft:swiftness"),327);
        potion(out,rows,"potion-modded",key("deep_aether:remedy_potion"),328);
        potion(out,rows,"potion-empty",EMPTY_POTION,329);
        Files.writeString(out.resolve("stock-inventory.tsv"), rows, StandardOpenOption.CREATE_NEW);
    }

    private static <T> ForgeRegistry.Snapshot authority(Path file, Registry<T> nativeRegistry, ForgeRegistry<T> forge,
            int expectedSize) throws Exception {
        var snapshot = forge.makeSnapshot();
        if (!nativeRegistry.m_6566_().equals(forge.getKeys()) || !nativeRegistry.m_6566_().equals(snapshot.ids.keySet())
            || snapshot.ids.size() != expectedSize || !snapshot.blocked.isEmpty()) throw bad();
        var seen = new java.util.HashSet<Integer>();
        var rows = new StringBuilder("name\tid\n");
        for (var name : nativeRegistry.m_6566_().stream().sorted().toList()) {
            var value = nativeRegistry.m_7745_(name);
            int id = nativeRegistry.m_7447_(value);
            if (value == null || id < 0 || !seen.add(id) || !name.equals(nativeRegistry.m_7981_(value))
                || nativeRegistry.m_7942_(id) != value || forge.getValue(name) != value || forge.getValue(id) != value
                || !name.equals(forge.getKey(value)) || forge.getID(name) != id || forge.getID(value) != id
                || snapshot.ids.getInt(name) != id) throw bad();
            rows.append(name).append('\t').append(id).append('\n');
        }
        Files.writeString(file,rows,StandardOpenOption.CREATE_NEW);
        return snapshot;
    }

    private static void potion(Path out, StringBuilder rows, String label, ResourceLocation name, int state) throws Exception {
        var registry = BuiltInRegistries.f_256980_;
        var potion = registry.m_7745_(name);
        if (potion == null || !name.equals(registry.m_7981_(potion))) throw bad();
        var value = PotionUtils.m_43549_(new ItemStack(requireItem(key("minecraft:potion"))), potion);
        if (PotionUtils.m_43579_(value) != potion || (name.equals(EMPTY_POTION) && value.m_41783_() != null)
            || (!name.equals(EMPTY_POTION) && (value.m_41783_() == null ||
                !name.toString().equals(value.m_41783_().m_128461_("Potion"))))) throw bad();
        slot(out,rows,label,0,state,10,value,null,potion);
    }

    private static void content(Path out, StringBuilder rows, String label, int container, int state,
            NonNullList<ItemStack> stacks, ItemStack carried) throws Exception {
        String file = "stock-inventory-" + label + ".bin";
        var a = new SlotTrace();
        var b = new FriendlyByteBuf(Unpooled.buffer(128, 4096));
        try {
            new ClientboundContainerSetContentPacket(container,state,stacks,carried).m_5779_(a);
            if (a.slices.size() != stacks.size()+1) throw bad();
            byte[] bytes = ByteBufUtil.getBytes(a);
            var decoded = new ClientboundContainerSetContentPacket(a);
            if (a.isReadable() || decoded.m_131954_() != container || decoded.m_182709_() != state
                || decoded.m_131957_().size() != stacks.size()) throw bad();
            decoded.m_5779_(b);
            if (!Arrays.equals(bytes,ByteBufUtil.getBytes(b))) throw bad();
            for (int i = 0; i < stacks.size(); i++) {
                report(rows,label,file,"content",container,state,i,stacks.get(i),decoded.m_131957_().get(i),null,a.slices.get(i));
            }
            report(rows,label,file,"content",container,state,-1,carried,decoded.m_182708_(),null,a.slices.get(stacks.size()));
            Files.write(out.resolve(file),bytes,StandardOpenOption.CREATE_NEW);
        } finally { a.release(); b.release(); }
    }

    private static void slot(Path out, StringBuilder rows, String label, int container, int state, int index,
            ItemStack original, ResourceLocation logical, Potion potion) throws Exception {
        String file = "stock-inventory-" + label + ".bin";
        var a = new SlotTrace();
        var b = new FriendlyByteBuf(Unpooled.buffer(64, 4096));
        try {
            new ClientboundContainerSetSlotPacket(container,state,index,original).m_5779_(a);
            if (a.slices.size() != 1) throw bad();
            byte[] bytes = ByteBufUtil.getBytes(a);
            var decoded = new ClientboundContainerSetSlotPacket(a);
            if (a.isReadable() || decoded.m_131991_() != container || decoded.m_182716_() != state
                || decoded.m_131994_() != index || (potion != null && PotionUtils.m_43579_(decoded.m_131995_()) != potion)) throw bad();
            decoded.m_5779_(b);
            if (!Arrays.equals(bytes,ByteBufUtil.getBytes(b))) throw bad();
            report(rows,label,file,"slot",container,state,index,original,decoded.m_131995_(),logical,a.slices.get(0));
            Files.write(out.resolve(file),bytes,StandardOpenOption.CREATE_NEW);
        } finally { a.release(); b.release(); }
    }

    private static void report(StringBuilder text, String label, String file, String mode, int container, int state,
            int index, ItemStack original, ItemStack decoded, ResourceLocation logical, Slice slice) {
        if (decoded.m_41619_() != original.m_41619_() || decoded.m_41720_() != original.m_41720_()
            || decoded.m_41613_() != original.m_41613_()) throw bad();
        text.append(label).append('\t').append(file).append('\t').append(mode).append('\t').append(container)
            .append('\t').append(state).append('\t').append(index).append('\t');
        if (original.m_41619_()) {
            if (slice.bytes().length != 1 || slice.bytes()[0] != 0 || slice.tagOffset() != -1) throw bad();
            text.append("-\t-\t-\t0\t-\n");
            return;
        }
        var registry = BuiltInRegistries.f_257033_;
        var canonical = registry.m_7981_(original.m_41720_());
        if (canonical == null) throw bad();
        int id = registry.m_7447_(original.m_41720_());
        var input = new FriendlyByteBuf(Unpooled.wrappedBuffer(slice.bytes()));
        try {
            if (!input.readBoolean() || input.m_130242_() != id || input.readByte() != original.m_41613_()
                || input.readerIndex() != slice.tagOffset()) throw bad();
        } finally { input.release(); }
        text.append(logical == null ? canonical : logical).append('\t').append(canonical).append('\t').append(id)
            .append('\t').append(original.m_41613_()).append('\t')
            .append(Base64.getEncoder().encodeToString(Arrays.copyOfRange(slice.bytes(),slice.tagOffset(),slice.bytes().length)))
            .append('\n');
    }

    private record Slice(byte[] bytes, int tagOffset) {}
    private static final class SlotTrace extends FriendlyByteBuf {
        final List<Slice> slices = new ArrayList<>();
        private int stackOffset = -1, tagOffset = -1;
        SlotTrace() { super(Unpooled.buffer(128,4096)); }
        @Override public FriendlyByteBuf writeItemStack(ItemStack value, boolean limitedTag) {
            if (!limitedTag || stackOffset != -1) throw bad();
            stackOffset = writerIndex(); tagOffset = -1;
            var returned = super.writeItemStack(value,limitedTag);
            slices.add(new Slice(ByteBufUtil.getBytes(this,stackOffset,writerIndex()-stackOffset),tagOffset));
            stackOffset = -1;
            return returned;
        }
        @Override public FriendlyByteBuf m_130079_(CompoundTag value) {
            if (stackOffset < 0 || tagOffset != -1) throw bad();
            tagOffset = writerIndex()-stackOffset;
            return super.m_130079_(value);
        }
    }

    private static ResourceLocation key(String value) { return new ResourceLocation(value); }
    private static Item requireItem(ResourceLocation key) {
        var registry = BuiltInRegistries.f_257033_;
        var item = registry.m_7745_(key);
        if (item == null || !key.equals(registry.m_7981_(item))) throw bad();
        return item;
    }
    private static IllegalStateException bad() { return new IllegalStateException("Unexpected stock item/potion wire authority"); }
}
