import io.netty.buffer.Unpooled;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassVisitor;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.MethodVisitor;
import org.objectweb.asm.Opcodes;

/** Original Architectury receiver-ID writer, without starting the game server. */
class PackArchitecturyNetworkGolden {
    public static void main(String[] args) throws Exception {
        var out = Files.createDirectories(Path.of(args[0]));
        var method = originalWriter();
        write(method, out.resolve("server.bin"), List.of("architectury:sync_ids", "proof:server_action"));
        write(method, out.resolve("client.bin"), List.of("architectury:sync_ids"));
    }
    private static Method originalWriter() throws Exception {
        // A bare JVM can't instantiate Forge event-bus access-transformed
        // classes. Copy the original stateless writer verbatim to a fresh
        // class so we can execute it without the channel's static initializer.
        var writer = new ClassWriter(0);
        writer.visit(Opcodes.V17, Opcodes.ACC_PUBLIC, "IsolatedArchitecturyWriter", null, "java/lang/Object", null);
        try (var bytes = PackArchitecturyNetworkGolden.class.getClassLoader()
                .getResourceAsStream("dev/architectury/networking/forge/NetworkManagerImpl.class")) {
            if (bytes == null) throw new IllegalStateException("Expected exact Architectury Forge JAR");
            new ClassReader(bytes).accept(new ClassVisitor(Opcodes.ASM9) {
                @Override public MethodVisitor visitMethod(int access, String name, String desc, String sig, String[] exceptions) {
                    return "sendSyncPacket".equals(name) && "(Ljava/util/Map;)Lnet/minecraft/network/FriendlyByteBuf;".equals(desc)
                        ? writer.visitMethod(Opcodes.ACC_PUBLIC | Opcodes.ACC_STATIC, name, desc, sig, exceptions) : null;
                }
            }, ClassReader.SKIP_DEBUG);
        }
        writer.visitEnd();
        var bytecode = writer.toByteArray();
        class IsolatedClassLoader extends ClassLoader {
            Class<?> loadMethodOwner() { return defineClass("IsolatedArchitecturyWriter", bytecode, 0, bytecode.length); }
        }
        return new IsolatedClassLoader().loadMethodOwner().getMethod("sendSyncPacket", Map.class);
    }
    private static void write(Method method, Path output, List<String> ids) throws Exception {
        var map = new LinkedHashMap<ResourceLocation, Object>();
        for (var id : ids) map.put(new ResourceLocation(id), null);
        var body = (FriendlyByteBuf) method.invoke(null, map);
        var envelope = new FriendlyByteBuf(Unpooled.buffer());
        try {
            // Same raw ResourceLocation prefix as NetworkManagerImpl.toPacket.
            envelope.m_130085_(new ResourceLocation("architectury:sync_ids"));
            envelope.writeBytes(body);
            var data = new byte[envelope.readableBytes()];
            envelope.readBytes(data);
            Files.write(output, data);
        } finally { envelope.release(); body.release(); }
    }
}
