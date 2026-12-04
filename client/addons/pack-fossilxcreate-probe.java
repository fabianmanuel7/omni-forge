package omni.fossilxcreatediag;

import java.util.Collection;
import java.util.Map;
import java.util.function.Predicate;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.event.server.ServerStartedEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.network.NetworkInstance;
import net.mcreator.fossilxcreate.FossilxcreateMod;

@Mod("omnifossilxcreatediag")
public final class PackFossilXCreateDiag {
    public PackFossilXCreateDiag() {
        MinecraftForge.EVENT_BUS.addListener(this::audit);
    }

    private static Object read(Object owner, String name) throws Exception {
        var field = owner.getClass().getDeclaredField(name);
        field.setAccessible(true);
        return field.get(owner);
    }

    private static boolean valid(Object test, String version) {
        @SuppressWarnings("unchecked")
        Predicate<String> predicate = (Predicate<String>) test;
        return predicate.test(version);
    }

    private void audit(ServerStartedEvent event) {
        try {
            var channel = FossilxcreateMod.PACKET_HANDLER;
            var codec = read(channel, "indexedCodec");
            var instance = (NetworkInstance) read(channel, "instance");
            var indices = ((Map<?, ?>) read(codec, "indicies")).size();
            var types = ((Map<?, ?>) read(codec, "types")).size();
            var login = ((Collection<?>) read(channel, "loginPackets")).size();
            var response = ((Map<?, ?>) read(channel, "packetsNeedResponse")).size();
            var client = read(instance, "clientAcceptedVersions");
            var server = read(instance, "serverAcceptedVersions");
            var counter = FossilxcreateMod.class.getDeclaredField("messageID");
            counter.setAccessible(true);
            System.out.printf("OMNI_FOSSILXCREATE %s %s indices=%d types=%d login=%d responses=%d counter=%d client=%b/%b/%b server=%b/%b/%b%n",
                instance.getChannelName(), read(instance, "networkProtocolVersion"), indices, types, login, response,
                counter.getInt(null), valid(client, "1"), valid(client, "2"), valid(client, "ABSENT"),
                valid(server, "1"), valid(server, "2"), valid(server, "ABSENT"));
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }
}
