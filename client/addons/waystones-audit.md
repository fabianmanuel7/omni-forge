# Waystones 14.1.20 / Balm 7.3.42: receptor pasivo

Este módulo no modifica la CLI ni anuncia el canal al servidor. El receptor es una pieza de compatibilidad para `waystones:network` versión `1.0`; no demuestra por sí mismo que el cliente se pueda unir al modpack. No implementa teletransporte, creación, edición, borrado, ordenamiento, interacción con menús ni demás acciones hacia el servidor.

## Fuente y comprobaciones

- Waystones Forge 1.20.1 14.1.20: SHA-256 `5ecc6535596b5954f6293224be6b35805c64f4d4aedc2b9e32d9508dd529cabd`.
- Balm Forge 1.20.1 7.3.42: SHA-256 `1abe13b5de575af91ebc073b19e4e2cfedbe795b15f406e9516ed52cbd2de3a6`.
- Forge 47.4.10 universal: SHA-256 `bb2f67fc423f09c30ac3d83ab629fa5cc6743a0ce1c2febae46602530f17c8f1`.

`ModNetworking.initialize` registra Waystones en Balm; `ForgeBalmNetworking.nextDiscriminator` numera ambos sentidos en una sola secuencia por namespace. Revisé los métodos encode/decode/handle de los mensajes del JAR exacto. El fixture Java levanta ambos JAR en Forge local y usa su `IndexedMessageCodec.build` registrado para obtener bytes de prueba (no un encoder JS simulado). Los UUID, nombres, posiciones y cooldowns de la prueba son inventados y solo existen en el fixture local.

| ID | Sentido/operación | Lectura y efecto del receptor |
|---:|---|---|
| 0–5 | Solo del cliente al servidor | Rechazo; no existe método emisor. |
| 6 | Actualización de Waystone | UUID, tipo, nombre UTF-8, global, dimensión, posición empaquetada 26/12/26, enum de origen; actualiza el mapa por UUID. |
| 7 | Lista conocida | Tipo, contador Java short con signo, registros; reemplaza la lista por tipo y conserva por separado los datos ya vistos en el mapa general. |
| 8 | Efecto visual de teletransporte | Posición empaquetada; notifica el efecto, no mueve la sesión ni deduce que el jugador se teletransportó. |
| 9 | Cooldowns de inventario y piedra | Dos long con signo de Java conservados como BigInt, no convertidos a un número con pérdida. |
| 10 | Sincronización Balm | Esta pareja exacta no tiene campos activos en la ruta de reflexión del encoder original. El paquete real únicamente emitió el byte de ID `0a`; cualquier carga adicional se rechaza. |

Después de entrar, el servidor envía además un paquete moderno por
`balm:network` versión `1.0`, incluso cuando ese canal acepta ausencias en
el ping. Es un segundo mensaje, distinto del #10: ID 0 y esquema
`waystones:common` con 27 propiedades tipadas repartidas en cuatro
categorías. `waystones-balm.js` conserva únicamente ese esquema comprobado
y rechaza las demás variantes. No debe considerarse un cliente Balm
universal.

El JAR define además el serializador `waystones:warp_plate`. Los dos
archivos de receta originales fueron codificados por Java en un
`ClientboundUpdateRecipesPacket` y decodificados por la variante
`waystonesRecipeTypes()` con límites de ingredientes, sin confundir el orden
de sus campos con el de una receta shapeless.

El receptor separa las sesiones, limita listados y datos retenidos y rechaza ID, variante, tamaño o trailing bytes no admitidos. Los eventos de diagnóstico no incluyen nombres, UUID ni coordenadas.

## Reproducción

Con ejecución desde el entorno de pruebas y la EULA local aprobada:

```sh
bash client/addons/waystones-audit-local.sh /ruta/forge/libraries /ruta/java17/bin/java /ruta/eula.txt /ruta/mods
```

El script valida los SHA de los JAR, crea un mundo temporal y escucha
exclusivamente en `127.0.0.1`. Compara los bytes regenerados con las pruebas
Node, y luego ejecuta el cliente de fixture separado para comprobar una
sesión de espectador en esa copia. El puente Java solo envía los mensajes
sintéticos al jugador de prueba local. No usa la EC2.

## Cruce con el modpack completo (sin reiniciar el servidor)

El análisis estático examinó los 115 JARs del modpack y sus JARs anidados
(242 archivos en total, 45.681 clases). Se buscaron referencias a la API
de Balm, sus clases de configuración y el nombre de canal. Además se
contrastaron las referencias encontradas con bytecode de los
consumidores y con la traza ya disponible del arranque del pack exacto:

- **Waystones** registra la configuración moderna `waystones:common`.
  El arranque del pack exacto registra 46 propiedades de esta
  configuración en total; solo 27, agrupadas en cuatro categorías,
  están marcadas para sincronización. El encoder de Balm filtra las
  demás. El receptor existente cubre esas 27, no las 46 ni cualquier
  esquema arbitrario.
- **Default Options 18.0.5** (SHA-256
  `28a34106f7dc91015bc202924593e7a375c9d4dd2681aec58f5abd06fa5eaeee`)
  es el único otro consumidor encontrado que registra configuración
  con Balm. `ForgeDefaultOptions` ejecuta la inicialización con
  `DistExecutor.runWhenOn(Dist.CLIENT, …)`; su
  `DefaultOptionsConfigData` tiene tres propiedades sin `@Synced`.
  Que exista un TOML del mod no implica tráfico de sincronización.
- FTB XMod Compat y Xaero se suscriben a eventos de Waystones/Balm.
  Sophisticated Core usa el accesor de pantalla de Balm. Ninguno de
  estos tres registra codecs o esquemas de Balm. El homónimo
  `ClientboundConfigPacket` del Ponder embebido en Create pertenece a
  `net.createmod.catnip`, no a Balm. No se hallaron referencias directas
  en los scripts o las configuraciones sueltas.
- En Balm 7.3.42, `ConfigSync.registerNetworking` registra el paquete
  moderno de configuración del servidor al cliente en el namespace
  `balm`. Su envío al entrar o al recargar depende de
  `hasSyncedProperties`. `SyncConfigMessage.register` es un helper
  heredado que usa el namespace del llamador; Waystones lo llama con
  su propio namespace para el ID 10, no como segundo mensaje de
  `balm:network`. `ServerboundModListMessage` existe como clase, pero
  no se encontró registro ni uso que lo habilite en esta versión.

**Conclusión:** el par de receptores comprobado en el fixture local
cubre los mensajes pasivos identificados para `waystones:network@1.0`
y la única variante entrante encontrada de `balm:network@1.0`
(`waystones:common`). No se identificó otro esquema de Balm que quede
pendiente para estos JARs. Hay que conservar ambos receptores: la
ausencia permitida en el ping de Balm no evita que el servidor emita
la configuración al entrar. La evidencia local anterior incluye cinco
mensajes Waystones, las dos recetas, las cuatro categorías Balm, una
confirmación de posición y un keepalive en 26 segundos. No equivale a
probar una entrada al pack completo ni a implementar las acciones o
la interfaz de Waystones. Un esquema nuevo debe fallar de forma
explícita, no ignorarse.
