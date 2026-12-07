package omniforge.fixture;

import io.netty.buffer.Unpooled;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.TreeMap;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraftforge.network.simple.SimpleChannel;

/** Disposable stock boot only. No fake entity, connection, account or login. */
final class Pw2FrameworkPlayEncoder {
    static void capture(Path staged) throws Exception {
        final String fw = "com.mrcrayfish.framework.";
        Object network = Class.forName(fw + "network.Network").getMethod("getPlayChannel").invoke(null);
        var field = Class.forName(fw + "platform.network.ForgeNetwork").getDeclaredField("channel");
        if (!field.trySetAccessible()) throw new IllegalAccessException();
        SimpleChannel channel = (SimpleChannel) field.get(network);
        var sync = Class.forName(fw + "entity.sync.SyncedEntityData");
        Object singleton = sync.getMethod("instance").invoke(null);
        var set = (Iterable<?>) sync.getMethod("getKeys").invoke(singleton);
        var keyClass = Class.forName(fw + "api.sync.SyncedDataKey");
        var entryClass = Class.forName(fw + "entity.sync.DataEntry");
        var ctor = entryClass.getDeclaredConstructor(Class.forName(fw + "entity.sync.DataHolder"), keyClass);
        if (!ctor.trySetAccessible()) throw new IllegalAccessException();
        var packetCtor = Class.forName(fw + "network.message.play.S2CUpdateEntityData")
            .getConstructor(int.class, List.class);
        var registry = new TreeMap<Integer, String>();
        var players = new ArrayList<Object>();
        var setValue = entryClass.getDeclaredMethod("setValue", Object.class);
        if (!setValue.trySetAccessible()) throw new IllegalAccessException();
        for (Object key : set) {
            int id = (int) sync.getMethod("getInternalId", keyClass).invoke(singleton, key);
            Object classKey = keyClass.getMethod("classKey").invoke(key);
            Object clsId = classKey.getClass().getMethod("id").invoke(classKey);
            Object keyId = keyClass.getMethod("id").invoke(key);
            Object serializer = keyClass.getMethod("serializer").invoke(key);
            String mode = ((Enum<?>) keyClass.getMethod("syncMode").invoke(key)).name();
            if (id < 0 || id > 64 || registry.put(id, id + " " + clsId + " " + keyId + " " +
                mode + " " + serializer.getClass().getName()) != null)
                throw new IllegalStateException("Unexpected Framework key registry");
            if (!mode.equals("NONE")) {
                Object entry = ctor.newInstance(null, key);
                if (clsId.toString().equals("minecraft:player") && !keyId.toString().endsWith(":unlock_tracker"))
                    players.add(entry);
                write(channel, packetCtor.newInstance(4096, List.of(entry)),
                    staged.resolve("framework-play-entity-" + id + ".bin"), 1, 4096);
                if (keyId.toString().endsWith(":cosmetic_backpack")) {
                    Class<?> cosmetic = Class.forName("com.mrcrayfish.backpacked.common.backpack.CosmeticProperties");
                    Object custom = cosmetic.getConstructor(Optional.class, boolean.class, boolean.class)
                        .newInstance(Optional.of("backpacked:classic"), true, false);
                    Object customEntry = ctor.newInstance(null, key);
                    setValue.invoke(customEntry, Optional.of(custom));
                    write(channel, packetCtor.newInstance(4096, List.of(customEntry)),
                        staged.resolve("framework-play-cosmetic-present.bin"), 1, 4096);
                }
            }
        }
        Files.write(staged.resolve("framework-play-entity-registry.txt"), registry.values());
        if (players.isEmpty()) throw new IllegalStateException("Incomplete Framework play key registry");
        write(channel, packetCtor.newInstance(4096, players),
            staged.resolve("framework-play-entity-batch.bin"), 1, 4096);
        var resource = Class.forName("net.minecraft.resources.ResourceLocation");
        var resourceCtor = resource.getConstructor(String.class, String.class);
        var managerClass = Class.forName(fw + "config.FrameworkConfigManager");
        Object manager = managerClass.getMethod("getInstance").invoke(null);
        var cfgCtor = Class.forName(fw + "network.message.play.S2CSyncConfigData")
            .getConstructor(resource, byte[].class);
        var configs = new ArrayList<String>();
        for (String base : List.of("backpacked.server", "backpacked.backpack", "backpacked.augments", "refurbished_furniture.server")) {
            String[] keys = base.split("[.]");
            Object key = resourceCtor.newInstance(keys[0], keys[1]);
            Object config = managerClass.getMethod("getConfig", resource).invoke(manager, key);
            if (config == null) throw new IllegalStateException("Missing Framework stock config");
            boolean readOnly = (boolean) config.getClass().getMethod("isReadOnly").invoke(config);
            boolean loaded = (boolean) config.getClass().getMethod("isLoaded").invoke(config);
            Object type = config.getClass().getMethod("getType").invoke(config);
            boolean syncable = (boolean) type.getClass().getMethod("isSync").invoke(type);
            configs.add(key + " " + loaded + " " + readOnly + " " + syncable);
            if (loaded && !readOnly && syncable) {
                Path configPath = Path.of("config", base + ".toml");
                if (Files.size(configPath) > 32760) throw new IllegalStateException("Oversized Framework stock config");
                byte[] configBytes = Files.readAllBytes(configPath);
                write(channel, cfgCtor.newInstance(key, configBytes),
                    staged.resolve("framework-play-config-" + base + ".bin"), 2, 32768);
            }
        }
        Files.write(staged.resolve("framework-play-configs.txt"), configs);
    }

    private static void write(SimpleChannel channel, Object message, Path target, int expected, int limit) throws Exception {
        FriendlyByteBuf out = new FriendlyByteBuf(Unpooled.buffer(128, limit));
        try {
            channel.encodeMessage(message, out);
            int size = out.readableBytes(), start = out.readerIndex();
            if (size < 2 || size > limit || out.getUnsignedByte(start) != expected)
                throw new IllegalStateException("Unexpected Framework play encoder");
            byte[] bytes = new byte[size];
            out.getBytes(start, bytes);
            Files.write(target, bytes);
        } finally { out.release(); }
    }
}
