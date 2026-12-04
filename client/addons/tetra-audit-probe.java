package omni.tetradiag;
import java.util.List;
import java.util.Map;
import java.nio.file.Path;
import java.nio.file.Files;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.core.BlockPos;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EntityType;
import io.netty.buffer.Unpooled;

@Mod("omnitetradiag")
public final class TetraDiag {
    public TetraDiag() { MinecraftForge.EVENT_BUS.addListener(this::audit); }
    static Object field(Object owner, String name) throws ReflectiveOperationException {
        var f = owner.getClass().getDeclaredField(name);
        f.setAccessible(true);
        return f.get(owner);
    }
    static void setField(Object instance, String field, Object value) throws ReflectiveOperationException {
        var f=instance.getClass().getDeclaredField(field);
        f.setAccessible(true);
        f.set(instance,value);
    }
    static void emit(Object codec, java.lang.reflect.Method build, String name, Object message, int count) throws Exception {
        var bytes = new FriendlyByteBuf(Unpooled.buffer());
        try {
            build.invoke(codec, message, bytes);
            var array = new byte[bytes.readableBytes()];
            bytes.readBytes(array);
            Files.write(Path.of("samples",name+".bin"), array);
            System.out.println("OMNI_TETRA_SAMPLE "+name+" "+count+" "+array.length+" id="+Byte.toUnsignedInt(array[0]));
        } finally { bytes.release(); }
    }
    private void audit(ServerStartedEvent event) {
        try {
            var tetra = Class.forName("se.mickelus.tetra.TetraMod");
            var handler = tetra.getField("packetHandler").get(null);
            var packets = (List<?>) field(handler,"packets");
            for (int n = 0; n < packets.size(); n++) System.out.println("OMNI_TETRA_PACKET " + n + " " + ((Class<?>)packets.get(n)).getSimpleName());
            var channel = field(handler,"channel");
            var codec = field(channel,"indexedCodec");
            var build = codec.getClass().getMethod("build", Object.class, FriendlyByteBuf.class);
            var managerClass = Class.forName("se.mickelus.tetra.data.DataManager");
            var manager = managerClass.getField("instance").get(null);
            var dataStores = (Object[]) field(manager,"dataStores");
            var packetClass = Class.forName("se.mickelus.tetra.data.UpdateDataPacket");
            var construct = packetClass.getConstructor(String.class, Map.class);
            Files.createDirectories(Path.of("samples"));
            for (var store : dataStores) {
                var directory = (String) store.getClass().getMethod("getDirectory").invoke(store);
                var data = (Map<?, ?>) store.getClass().getMethod("getRawData").invoke(store);
                var message = construct.newInstance(directory, data);
                emit(codec,build,directory,message,data.size());
            }
            emit(codec,build,"event-piston",((Class<?>)packets.get(1)).getConstructor(BlockPos.class,long.class).newInstance(new BlockPos(-77,-20,849),0x1122334455667788L),0);
            var stack=new ItemStack(Items.f_42411_,2);
            stack.m_41784_().m_128359_("x","y");
            emit(codec,build,"event-hone",((Class<?>)packets.get(7)).getConstructor(ItemStack.class).newInstance(stack),0);
            emit(codec,build,"event-settle",((Class<?>)packets.get(8)).getConstructor(ItemStack.class,String.class).newInstance(stack,"sword/hilt"),0);
            var projectile=((Class<?>)packets.get(14)).getConstructor().newInstance();
            setField(projectile,"entityId",300);
            setField(projectile,"motionX",-0.5f);
            setField(projectile,"motionY",1.25f);
            setField(projectile,"motionZ",42.0f);
            emit(codec,build,"event-projectile",projectile,0);
            var server=event.getServer();
            var entity=EntityType.f_20533_.m_20615_(server.m_129783_());
            if (entity==null) throw new IllegalStateException("Could not create a local test entity");
            entity.m_20234_(501);
            emit(codec,build,"event-revenge-add",((Class<?>)packets.get(15)).getConstructor(Entity.class).newInstance(entity),0);
            emit(codec,build,"event-revenge-remove",((Class<?>)packets.get(16)).getConstructor(Entity.class).newInstance(entity),0);
        } catch (Exception err) { err.printStackTrace(); }
    }
}
