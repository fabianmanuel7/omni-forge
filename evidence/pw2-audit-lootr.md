# Lootr en Prehistoric World 2 9.3.0

**Resultado:** se pueden reutilizar los códecs actuales de Lootr; no se validó
una conexión ni se habilitó este canal en un perfil PW2. El JAR
`lootr-forge-1.20-0.7.35.94.jar` tiene el mismo SHA-256 que
`client/addons/lootr.js`:
`01200ee5889e6bcc3c5fa8f32b7b49a4bd58e653699eeb655c6f2dd314e3ce51`.
La copia PW2 anunció `lootr:main_network_channel@2` como obligatorio.

## Contrato auditado

- `PacketHandler.registerMessages` instala, iniciando en cero: `OpenCart`
  (0, entero i32 con signo), `CloseCart` (1, mismo formato) y
  `UpdateModelData` (2, BlockPos como i64, campos de 26/26/12 bits para
  x/z/y, de mayor a menor peso). La versión de ambos extremos exige el literal
  `2`. Los manejadores reales actualizan el modelo de una vagoneta Lootr
  conocida o invalidan su sección; no requieren respuesta.
- En el JAR oficial `forge-1.20.1-47.4.20-universal.jar`, de SHA-256
  `3b203ea6105326b8a6d7bea8327c2793dbffbaa8e574c9c6626fe6d787591874`,
  `NetworkInitialization` registra `SpawnEntity` en `fml:play` con ID 0.
  `PlayMessages$SpawnEntity` escribe tipo VarInt, entidad i32, UUID, tres
  posiciones double, tres ángulos i8, tres velocidades i16 y campo adicional
  prefijado con VarInt. La clase de la vagoneta delega a
  `NetworkHooks.getEntitySpawningPacket` y no implementa
  `IEntityAdditionalSpawnData`; corresponde la rama de longitud cero.
- El tipo tiene nombre `lootr:lootr_minecart`, confirmado en `ModEntities`.
  No fijar su número: se debe resolver del registro del pack en la sesión.
  El adaptador anterior lo valida con el atlas del otro modpack. Integrar
  Lootr en PW2 requiere su propio atlas `minecraft:entity_type` y conexión
  con los eventos reales de eliminación de entidades y cambio de mundo.
  No reutilizar el dispatcher `fml:play` completo de Forged Through Time.

## Verificación sin servidor ni autenticación

Ejecuté cuatro muestras con los codificadores originales del JAR de Lootr
y `FriendlyByteBuf` de Forge 47.4.20. El prefijo VarInt lo pone el fixture
según la tabla de registro auditada mediante `javap`, no una negociación en
vivo. Los bytes generados se guardan como pruebas de regresión en
`client/addons/lootr.test.js`; también se prueba que cuando cambia la UUID
de un ID reutilizado no se herede el estado anterior.

Desde la raíz del checkout, con `PACK` apuntando al árbol oficial de
servidor ya instalado y `JAVA17` apuntando a Java 17:

```sh
LIBS="$PACK/libraries"
FORGE="$LIBS/net/minecraftforge/forge/1.20.1-47.4.20"
LOOTR="$PACK/mods/lootr-forge-1.20-0.7.35.94.jar"
CP="$LOOTR:$FORGE/forge-1.20.1-47.4.20-server.jar:$(find "$LIBS" -name '*.jar' \
  ! -name '*-sources.jar' ! -name '*-slim.jar' ! -name '*-unpacked.jar' \
  ! -name '*-extra.jar' | paste -sd:)"
"$JAVA17" -cp "$CP" client/addons/fixtures/Pw2LootrWire.java
node --test client/addons/lootr.test.js
```

Esto no reproduce la negociación Forge, el spawn live de una vagoneta ni la
compatibilidad completa del cliente; el sobre de spawn de esta versión de
Forge se contrastó estáticamente, no con tráfico en la red.
