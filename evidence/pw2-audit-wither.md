# Wither Spawn Animation en Prehistoric World 2 9.3.0

Se verificó `wither_spawn_animation-1.6.2-forge-1.20.1.jar`, SHA-256
`151d1ff58ad02fa4361877d764f3fd5cccb037c60ef51db33d715548fb1e33ac`,
y Forge 47.4.20. El canal anunciado y requerido es
`wither_spawn_animation:wither_spawn_animation@1`.

`WitherSpawnAnimationModVariables.init` registra un solo mensaje,
`SavedDataSyncMessage`, en el contador iniciado en cero de
`WitherSpawnAnimationMod.addNetworkMessage`. El escritor original usa
`writeInt` y `FriendlyByteBuf.writeNbt`. Forge antepone un byte de
discriminador, no un campo nativo de 32 bits. Los dos valores del entero son
`0` (mapa, NBT con el booleano `spawn_fix` representado como TAG_Byte)
y `1` (mundo, NBT compuesto vacío). La construcción y lectura de Java
originales produjeron y consumieron estos tres payloads:

| Alcance | Bytes | Hex |
| --- | ---: | --- |
| Mapa, falso | 22 | `00000000000a0000010009737061776e5f6669780000` |
| Mapa, verdadero | 22 | `00000000000a0000010009737061776e5f6669780100` |
| Mundo | 9 | `00000000010a000000` |

`EventBusVariableHandlers` envía mapa y mundo al jugador al entrar, y
mundo al cambiar de dimensión. `MapVariables.syncData` envía actualizaciones
al conjunto de jugadores, mientras `WorldVariables.syncData` las envía a los
de la dimensión. Las llamadas construyen el mensaje con un SavedData no
nulo (la variante de constructor con referencia nula no produce NBT y no
aparece en estos caminos). El handler solo actualiza una referencia de datos
del lado cliente y no responde. No se encontró un mensaje de login ni una
respuesta C2S en este canal.

El observador de laboratorio valida las dos formas exactas (9 o 22 bytes,
sin árbol NBT genérico) y reporta escalares. Rechaza IDs, tipos, campos y
longitudes desconocidos. No conserva datos de sesión, no anuncia el canal
ni responde. Los altares personalizados, sus entidades y cualquier
registro/estado/render asociado siguen fuera de este decodificador. La
prueba no inicia un servidor ni verifica ingreso al modpack.

## Regenerar bytes Java

En una instalación de laboratorio del pack y con JDK 17, guarda el siguiente
código en un directorio temporal como `WitherProbe.java`. No copia el mod al
repositorio, ni ejecuta su inicialización Forge completa:

```java
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.world.level.saveddata.SavedData;
import net.witherspawnanimation.network.WitherSpawnAnimationModVariables.MapVariables;
import net.witherspawnanimation.network.WitherSpawnAnimationModVariables.SavedDataSyncMessage;
import net.witherspawnanimation.network.WitherSpawnAnimationModVariables.WorldVariables;

class WitherProbe {
    static void emit(int scope, SavedData data) {
        var buf = new FriendlyByteBuf(Unpooled.buffer());
        try {
            buf.writeByte(0); // Discriminador de Forge, auditado en IndexedMessageCodec.
            SavedDataSyncMessage.buffer(new SavedDataSyncMessage(scope, data), buf);
            System.out.println("OMNI_PW2_CODEC " + ByteBufUtil.hexDump(buf));
            if (buf.readByte() != 0) throw new AssertionError("discriminator");
            new SavedDataSyncMessage(buf);
            if (buf.isReadable()) throw new AssertionError("trailing bytes");
        } finally {
            buf.release();
        }
    }

    public static void main(String[] args) {
        var map = new MapVariables();
        map.spawn_fix = false;
        emit(0, map);
        map.spawn_fix = true;
        emit(0, map);
        emit(1, new WorldVariables());
    }
}
```

Desde el directorio temporal, con `PACK` y `JAVA` como rutas absolutas:

```sh
mod="$PACK/mods/wither_spawn_animation-1.6.2-forge-1.20.1.jar"
forge="$PACK/libraries/net/minecraftforge/forge/1.20.1-47.4.20/forge-1.20.1-47.4.20-server.jar"
sha256sum "$mod" "$forge"
# Mod: huella arriba. Forge server: 8936b063f89dbb10d1411769de1df72c130328072198f4863dde0a6b5ce218ca.
cp="$forge:$mod:$(find "$PACK/libraries" -type f -name '*.jar' | LC_ALL=C sort | paste -sd:)"
env -u JAVA_TOOL_OPTIONS -u JDK_JAVA_OPTIONS -u _JAVA_OPTIONS \
  "$JAVA" -Xmx128m -cp "$cp" WitherProbe.java
```

En el checkout, las cinco pruebas de Node cubren las formas emitidas,
truncado, alteraciones, relleno y ausencia de acceso al cliente:

```sh
node --test client/addons/pw2-wither.test.js
```
