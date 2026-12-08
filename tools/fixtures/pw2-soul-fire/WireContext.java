package net.minecraftforge.fml.javafmlmod;

import java.lang.reflect.Proxy;
import net.minecraftforge.eventbus.api.IEventBus;
import net.minecraftforge.fml.ModLoadingContext;

/** Fixture only: Cobweb registers deferred objects and data-pack listeners at static init.
 * Neither is run. There is no running mod loader, network connection, or world.
 * Keep all packet, Fire, FireManager, builder, ResourceLocation and byte-buffer methods original. */
final public class WireContext extends FMLJavaModLoadingContext {
    private final IEventBus bus = (IEventBus) Proxy.newProxyInstance(IEventBus.class.getClassLoader(),
        new Class<?>[]{IEventBus.class}, (object, method, args) -> {
            if (method.getReturnType() == void.class &&
                (method.getName().equals("register") || method.getName().equals("addListener"))) return null;
            throw new AssertionError("Not a listener registration: " + method);
        });
    private WireContext() { super(null); }
    @Override public IEventBus getModEventBus() { return bus; }
    public static void install() throws Exception {
        var extension = ModLoadingContext.class.getDeclaredField("languageExtension");
        extension.setAccessible(true);
        extension.set(ModLoadingContext.get(), new WireContext());
    }
}
