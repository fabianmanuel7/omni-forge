# PW2 9.3.0: SuperMartijn642 Config Lib

**Alcance:** decodificador pasivo del único mensaje de juego del canal.
El fixture de Forge obtiene el escritor de su registro nativo y la
proyección del cliente se prueba de forma aislada. No se anuncia el canal
en la política normal; no hay login, efectos de gameplay ni respuestas.

- El pack anuncia `supermartijn642configlib:sync_configs@1.1.8` con
  `required:false` en la representación bruta de Forge 47.4.20: **el servidor
  no acepta que falte el canal**. El JAR de Config Lib tiene el mismo
  SHA-256 que el de Forged Through Time
  (`bea425ef7e9cd27a7fc0f4b89e00cbd0a1ee050f071ecaa9f28f7238f400f0a3`),
  pero allí no había configuraciones sincronizables. El predicado de
  versión de Config Lib permite ausencia solamente si no hay ninguna.
- Una búsqueda de referencias a Config Lib en clases de los 303 JAR
  activos, incluidos JAR anidados (hasta tres niveles), encontró un único
  consumidor: `BetterArcheologyConfig` de Better Archeology 1.2.1,
  SHA-256 `4180f72ec4b69690ec160ac50e48c087f0fe7c98681dcd1f70d82ed5cbfeec9e`.
  Su clase original registró `betterarcheology-common.toml` y sus 25
  ajustes sincronizables en el laboratorio sin sockets.
- El escritor de Config Lib usa discriminador SimpleChannel de un byte
  (`0`), identificador UTF de Minecraft, cantidad i32, y por ajuste una
  ruta conceptual UTF-8 y un valor con longitudes i32. Este esquema define
  booleanos de 1 byte, enteros i32 y dobles IEEE 754 de 8 bytes, todos en
  orden de bytes big-endian donde corresponda. Las rutas no se usan para
  acceder al sistema de archivos.
- El decodificador solo acepta el identificador, esquema y rangos de
  Better Archeology en esta versión. La longitud máxima local es 2 KiB y
  el control de duplicados es una máscara de bits; no conserva el buffer,
  las claves recibidas ni los valores. Solo emite nombre fijo, cantidad,
  tamaño y huella. Rechaza longitudes inválidas, claves no conocidas o
  repetidas, valores fuera del esquema, trama parcial y el marcador `-1`
  de un escritor que falló. Esto no valida otros esquemas de Config Lib ni
  un ingreso real a Forge.
- La prueba nativa comprueba que Forge registró exactamente el ID 0 con
  escritor y lector, sin dirección explícita ni marcador de login. El
  envío de Config Lib por `PacketDistributor.PLAYER` es `PLAY_TO_CLIENT`.
  Usa el objeto de configuración de Better Archeology que cargó Forge en
  una copia desechable del pack y ejecuta el escritor del canal.
- El lector de paquete original de Config Lib modificaría `syncedValue`
  de su configuración global: no se invoca. Cada escalar se decodifica,
  valida y recodifica con su serializador original, sin mutar dicha
  configuración. Hay 16 booleanos, seis enteros y tres dobles. El
  manifiesto contiene el SHA-256 de la trama y otro SHA-256 de la
  proyección, ordenada por la clave ASCII; el orden de los ajustes no
  cambia la segunda huella. La sesión aislada guarda solo la última
  huella válida, no los valores ni el paquete, y un paquete mal formado no
  cambia esa huella. La trama binaria nativa queda local.

## Estado de la prueba nativa

La segunda captura produjo la trama original de 1.217 bytes desde la
configuración cargada. Forge y JavaScript coincidieron en la huella de
estado de los 25 valores. Se cruzó con el inventario nativo del mismo
arranque y con Serene Seasons; un paquete cruzado se rechaza sin alterar
el estado registrado. Los 16 casos enfocados pasaron (incluyen la
comprobación separada de cuatro canales sin mensajes registrados).

- SHA-256 de la trama:
  `65095af2c87d3441904a251085fcbcfefcb4d728cb440f0cb82329e9ca94e169`.
- SHA-256 del estado normalizado:
  `6bdeefb634fca1450011854ee28b3f1610c3791c71fdb9aeae740bad2813e7bd`.

## Reproducción

En laboratorio, con el pack stock copiado por el runner y el EULA de
prueba existente:

```sh
OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_CHANNEL_INVENTORY=1 \
  OMNI_PW2_CONFIGLIB_NATIVE=1 OMNI_PW2_SERENE_SEASONS_NATIVE=1 \
  bash tools/real-pw2-post-login.sh /ruta/pack /ruta/jdk17 /ruta/eula.txt /ruta/resultados
OMNI_PW2_SEASON_CONFIGLIB_DIR=/ruta/resultados/pw2-post-XXXXXXXX/pw2-stock-post-frames \
  node --test client/pw2-season-configlib-native.test.js
```

El fixture Java anterior y sus dos ejemplos publicados ejecutan la clase
y el escritor originales en directorios
temporales, con valores predeterminados y un archivo alternativo escrito
para la prueba. No se copió ni leyó ningún archivo de configuración de
producción. Las dos tramas tienen 1.217 bytes; la transcripción hexadecimal
tiene SHA-256 `49ae2db51933ba9942089351cbf2e2f35b2518739033749c9673b82f2294d9bf`.

```sh
bash client/addons/pw2-supermartijn-fixture.sh /ruta/pack /ruta/jdk17 > /tmp/pw2-supermartijn.hex
cmp /tmp/pw2-supermartijn.hex client/addons/pw2-supermartijn-writers.hex
node --test client/addons/pw2-supermartijn.test.js
```

Pasaron siete pruebas Node sin arrancar Forge, incluidas todas las
truncaciones del paquete base, la invariancia al orden, la verificación
de la huella y que el observador no llama al cliente de red.
No se hizo una medición de RAM del proceso completo ni un ingreso real.

### Receptor de sesión del cliente ligero

El candidato exacto de PW2 puede activar `liveConfigLib` en la prueba
offline local. La política crea un receptor nuevo por conexión y no
admite sustituirlo por el observador que solo calcula huellas. Un
paquete válido reemplaza, de manera atómica, los 25 valores tipados
del archivo sincronizado en memoria. No conserva el paquete, no toca
archivos ni emite respuestas. La desconexión elimina la configuración
recibida. Esto reproduce la superposición de valores sincronizados,
no los efectos de juego de Better Archeology.

Los dos escritores Java publicados se probaron por la ruta de mensajes
PLAY en una sesión simulada. El fixture opcional compara los 25 valores
ya instalados, serializados de nuevo, con la huella calculada por los
serializadores del mod Java original. Para ejecutarlo, definir
`OMNI_PW2_CONFIGLIB_CAPTURE_DIR` con el directorio de la exportación que
contiene `configlib-native-manifest.tsv`. La reducción de canales que
faltan no demuestra que el servidor haya admitido al cliente, que haya
emitido este paquete en un mundo real ni que el bot haya recibido un
keepalive.

Además, el ensayo Java aislado sí ejecutó el lector de paquete completo
`ConfigLib.handleSyncConfigPacket` sobre las dos tramas de prueba. Los
25 campos `syncedValue` comenzaron vacíos, adquirieron los valores
esperados y quedaron vacíos otra vez tras `ConfigLib.onLeaveGame`. Las
dos salidas del escritor siguieron coincidiendo byte por byte con los
fixtures. Esto se hizo únicamente sobre configuraciones temporales de
prueba; el exportador del servidor no modifica el estado original.
