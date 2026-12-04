# Create 6.0.8 y Steam 'n' Rails 1.7.3: tráfico real al entrar al mundo

Alcance: Forge 47.4.10 y los JAR exactos del pack.

- Create: SHA-256 `6fbb910c367dbce8e4fc7e5bf64b6edd4de980906ed00af8e47e4af843c0d9b0`.
- Steam 'n' Rails: SHA-256 `0e98b72472ff78464f6e69025bb47f942e7f66a976382fbb87ceff765a8b00cf`.

## Entrada, cambio de dimensión y seguimiento

| Momento | Productor de servidor | Tráfico confirmado |
| --- | --- | --- |
| Login Forge completa y entra el jugador | Create `CommonEvents.playerLoggedIn`, `ToolboxHandler.playerLogin` | `create:main` #84 si existen datos de caja de herramientas. |
| Entrada | Create `CommonEvents.playerLoggedIn`, `GlobalRailwayManager.playerLogin` | `create:main` #85 por grafo presente, #86 siempre (hasta vacío), #87 por tren presente. |
| Entrada con alcance de seguimiento de una vagoneta | Create `CommonEvents.startTracking`, `CapabilityMinecartController.startTracking`, `MinecartController.sendData` | `create:main` #75, distribuido al seguimiento de la entidad. Condición: objetivo `AbstractMinecart`, en el servidor, con controlador presente. No exige apertura de GUI ni acción del observador. |
| Durante sesión | Create `ServerSpeedProvider.serverTick` y `TrackGraphSync.serverTick` | `create:main` #67 periódico; #95 después de cambios de grafo. #95 no es un ping: con la réplica correcta no necesita ninguna respuesta. |
| Entrada | Extendo Grip, `addReachToJoiningPlayersHoldingExtendo` | Ajusta atributos de alcance en servidor; no envía un mensaje adicional de `create:main`. |
| Entrada | Rails `CommonEventsForge.onPlayerLogin` → `CommonEvents.onPlayerJoin` → `PacketSender.notifyServerVersion` | Canal **crudo** de PLAY `railways:s2c`: #0 comprueba protocolo (VarInt 13) y #3 anuncia versión del mod (UTF `1.7.3`); no son paquetes de login Forge. |

El barrido de los dos JAR, en clases con referencias a `PlayerRespawnEvent`,
`PlayerChangedDimensionEvent`, `OnDatapackSyncEvent`, `ChunkWatchEvent.Watch/Sent`
y `PlayerEvent.StartTracking`, no mostró otros manejadores directos de envío en
estos casos. Un cambio de dimensión o un respawn vuelve a cargar y seguir
entidades, así que puede reactivar el tráfico de seguimiento. El mixin de Rails
`ChunkMapMixin` intercepta el movimiento de la cámara **poseída** por un conductor
y envía chunks mediante la ruta vanilla; eso no es un handshake para una
conexión normal. `MixinGlobalRailwayManager` cambia el ciclo de los trenes,
no la rutina de entrada; las extensiones binarias de carril se consideran
en el lector #85 que mantiene el otro componente.

## Tráfico espontáneo frente a actividad propia de UI

Tomado de los productores reales de `create:main`, no del nombre de los paquetes:
los mensajes #69–78 acompañan contraptions y vagonetas rastreadas, #80–81
salen de maquinaria, #99 puede enviarse desde `ElevatorContraption.tickStorage`
**y** desde una solicitud de UI, y #111 sale de `ServerChainConveyorHandler.sync`.
Estas rutas no se pueden descartar solo porque el observador no opere máquinas.
#88 también tiene productores de cambios de vías (`TrackBlockEntity.removeConnection` /
`removeInboundConnections`), incluso si los causó otro jugador.
#110 (`TrainMapSync.send`) pertenece a solicitudes del mapa; los descriptores
de colocación #96–98 y la respuesta de inventario #105 dependen de la interacción
correspondiente. Esto no prueba todos los mensajes ni una sesión en un mapa real.

## Implementación acotada

`create-startup-extra.js` decodifica #75 como i32 con signo seguido por
compuesto NBT de red. Las cuatro secciones declaradas por Create son opcionales,
pero una sección presente debe conservar exactamente su estructura de datos:
`InternalStallData`/`StallData` contienen dos vectores de tres doubles y dos
rotaciones float; `MainCoupling`/`ConnectedCoupling` contienen dos UUID NBT
int[4], longitud float y un byte booleano. El observador reemplaza la vista por
ID de entidad con capacidad limitada. El integrador debe llamar a `forget(id)`
al eliminar una entidad y `reset()` al cambiar de mundo; el lector no simula
movimiento, acoples, GUI ni envía respuestas.

Rails `PacketSet.sendTo(PlayerSelection,S2CPacket)` usa un discriminador
VarInt y emite un `ClientboundCustomPayloadPacket` propio, sin registrar
`railways:s2c` en la lista de Forge. El orden se verificó contra el mapa
real de clases, no por supuesta indexación. El cliente Java usa #0 para
verificar formato y #3 como aviso de versión; después de #3 el cliente de
escritorio publica su config local `useDevCape`, una notificación cosmética
que este observador no habilita ni envía. No es confirmación de login,
identidad ni versión. El lector se limita a los dos mensajes verificados y
rechaza las demás tramas; **no se anuncia compatibilidad del canal**.

## Comprobación enfocada

`create-startup-extra-probe.java` ejecuta el escritor de paquetes #75, el
serializador original de datos de parada/acople y los escritores originales de
los dos mensajes Rails con los IDs del mapa Java. Se ejecutó sin Forge iniciado,
sin crear un mundo y sin conectar jugadores. Los 4 resultados coinciden con los
fixtures del test de Node:

```sh
node --test client/addons/create-startup-extra.test.js
```

Para regenerar, con el JAR SRG/server de Forge primero en `CP`, luego los
JAR Create y Steam 'n' Rails, el JAR Ponder anidado en Create y sus
dependencias Forge, usar un JDK con soporte de lanzador de código fuente:

```sh
java -Dlog4j.configurationFile=/dev/null --class-path "$CP" \
  client/addons/create-startup-extra-probe.java
```
