package omniforge.fixture;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.nio.file.*;
import java.util.*;
import java.lang.reflect.*;
import net.minecraft.core.BlockPos;
import net.minecraft.core.NonNullList;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.server.MinecraftServer;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraftforge.network.simple.SimpleChannel;
import net.minecraftforge.registries.ForgeRegistries;
import net.minecraftforge.registries.ForgeRegistry;

/** Disposable, playerless capture. Inspect public dispatch on loaded classes, never read a world's inventory. */
public final class Pw2DisenchantItemOwners {
    private static final String FLAG="OMNI_PW2_DISENCHANT_ITEM_OWNERS";
    private static final String BASE="forge.com.cursee.disenchanting_table.core.network.";
    private static final String MARK="OmniShareProbe";
    private static final int VALUE=193626;
    private static void ok(boolean yes,String where) { if(!yes) throw new IllegalStateException("item-owner capture: "+where); }
    private static String owner(Class<?> c,String method,Class<?>...types) throws ReflectiveOperationException {
        return c.getMethod(method,types).getDeclaringClass().getName();
    }
    private static String hooks(Class<?> c) {
        // Restricted-side optional method signatures may not resolve even if the five hooks themselves exist.
        // Never substitute the base implementation when that happens.
        try {
            return String.join("\t",owner(c,"getShareTag",ItemStack.class),owner(c,"readShareTag",ItemStack.class,CompoundTag.class),
                owner(c,"initCapabilities",ItemStack.class,CompoundTag.class),owner(c,"isDamageable",ItemStack.class),owner(c,"m_41468_"));
        } catch (ReflectiveOperationException|LinkageError|RuntimeException ex) { return "?\t?\t?\t?\t?"; }
    }
    @SuppressWarnings("unchecked")
    public static void capture(MinecraftServer server,Path out) throws Exception {
        var props=new Properties();
        try(var in=Files.newInputStream(Path.of("server.properties"))) { props.load(in); }
        ok("1".equals(System.getenv("OMNI_PW2_POST_CAPTURE")) && "1".equals(System.getenv(FLAG))
            && "127.0.0.1".equals(props.getProperty("server-ip")) && "pw2-post-login-probe".equals(props.getProperty("level-name"))
            && server.m_6846_().m_11314_().isEmpty(),"disposable loopback without players");
        var reg=(ForgeRegistry<Item>)ForgeRegistries.ITEMS;
        var keys=reg.getKeys().stream().sorted(Comparator.comparing(Object::toString)).toList();
        ok(keys.size()==17064,"exact registry size");
        var owners=new StringBuilder("name\tid\tclass\tget\tread\tinitCaps\tdamageable\toverrideNbt\n");
        var seen=new HashSet<Integer>(); var methodCache=new HashMap<Class<?>,String>();
        var chosen=new LinkedHashMap<String,Item>();
        for(var name:keys) {
            var item=reg.getValue(name);
            int id=reg.getID(item);
            ok(item!=null && name.equals(reg.getKey(item)) && id>=0 && reg.getValue(id)==item && Item.m_41393_(item)==id
                && seen.add(id),"item identity");
            var c=item.getClass();
            String tuple=methodCache.computeIfAbsent(c,Pw2DisenchantItemOwners::hooks);
            owners.append(name).append('\t').append(id).append('\t').append(c.getName()).append('\t').append(tuple).append('\n');
            if(!name.toString().equals("minecraft:air") && !tuple.startsWith("?")) chosen.putIfAbsent(tuple,item);
        }
        ok(!chosen.isEmpty() && chosen.size()<1024,"representative bound");
        Files.writeString(out.resolve("disenchant-item-owners.tsv"),owners,StandardOpenOption.CREATE_NEW);
        var packet=Class.forName(BASE+"packet.ForgeItemSyncS2CPacket");
        var field=Class.forName(BASE+"ForgeNetwork").getDeclaredField("INSTANCE");
        ok(field.trySetAccessible(),"channel");
        var channel=(SimpleChannel)field.get(null);
        var constructor=packet.getConstructor(NonNullList.class,BlockPos.class);
        var decode=packet.getMethod("decode",FriendlyByteBuf.class);
        var get=packet.getMethod("getItems");
        var samples=new StringBuilder("name\tcase\tstatus\tgate\twireMarker\treadMarker\tmanualEqual\tframeHex\n");
        for(var item:chosen.values()) for(boolean marked:List.of(false,true)) {
            String name=reg.getKey(item).toString(), label=marked?"marked":"untouched";
            var buf=new FriendlyByteBuf(Unpooled.buffer(128,64*1024));
            try {
                var s=new ItemStack(item,1);
                ok(!s.m_41619_(),"nonempty representative");
                if(marked) s.m_41784_().m_128405_(MARK,VALUE);
                boolean gate=item.isDamageable(s)||item.m_41468_();
                var slots=NonNullList.m_122780_(3,ItemStack.f_41583_);slots.set(0,s);
                var pos=new BlockPos(1,192,-1);
                var pkt=constructor.newInstance(slots,pos);
                channel.encodeMessage(pkt,buf);
                byte[] frame=ByteBufUtil.getBytes(buf);
                ok(buf.readUnsignedByte()==2 && buf.readInt()==3 && buf.readBoolean() && buf.m_130242_()==reg.getID(item)
                    && buf.readByte()==1,"encoded identity");
                CompoundTag wire=buf.m_130260_();
                ok((gate || wire==null) && !buf.readBoolean() && !buf.readBoolean() && pos.equals(buf.m_130135_()) && !buf.isReadable(),"original slot frame");
                var independent=new ItemStack(item,1);
                independent.readShareTag(wire==null?null:wire.m_6426_());
                buf.readerIndex(1);
                Object restored=decode.invoke(null,buf);
                var ds=(NonNullList<ItemStack>)get.invoke(restored);
                ok(ds.size()==3 && ds.get(0).m_41720_()==item && ds.get(0).m_41613_()==1 && ds.get(1).m_41619_()
                    && ds.get(2).m_41619_() && !buf.isReadable(),"original decoded stack");
                var read=ds.get(0).m_41783_();
                samples.append(name).append('\t').append(label).append("\tok\t").append(gate)
                    .append('\t').append(wire!=null && wire.m_128451_(MARK)==VALUE)
                    .append('\t').append(read!=null && read.m_128451_(MARK)==VALUE)
                    .append('\t').append(Objects.equals(read,independent.m_41783_()))
                    .append('\t').append(HexFormat.of().formatHex(frame)).append('\n');
            } catch(InvocationTargetException|LinkageError|RuntimeException ex) {
                var cause=ex instanceof InvocationTargetException && ex.getCause()!=null?ex.getCause():ex;
                if(cause instanceof VirtualMachineError || cause instanceof ThreadDeath) throw new IllegalStateException(cause);
                samples.append(name).append('\t').append(label).append("\tblocked:").append(cause.getClass().getName())
                    .append("\t-\t-\t-\t-\t-\n");
            } finally {buf.release();}
        }
        Files.writeString(out.resolve("disenchant-share-samples.tsv"),samples,StandardOpenOption.CREATE_NEW);
    }
}
