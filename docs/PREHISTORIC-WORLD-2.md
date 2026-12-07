# Prehistoric World 2 9.3.0: diagnóstico de compatibilidad

Usa [el cliente oficial 9.3.0](https://www.curseforge.com/minecraft/modpacks/prehistoric-world-ii/files/10042926) para jugar. Esta integración de OmniForge consulta el inventario anunciado por Forge. **No agrega una sesión de juego a OmniForge, no cambia la autenticación ni modifica el servidor**. No reutilices el servicio o el probe guest de Forged Through Time para este pack.

## Comparar un servidor ya encendido

```sh
(cd client && npm ci --ignore-scripts)
node tools/prehistoric-status.js --host 127.0.0.1 --port 25704 --details
```

Con un dominio, omite `--port` para permitir la resolución DNS SRV habitual de Minecraft. La herramienta hace una consulta por ejecución y no tiene reconexión ni lógica de actividad.

- **0**: coincide el inventario de Forge de referencia. Eso no verifica una conexión de juego ni confirma el contenido de los JAR de un servidor remoto.
- **2**: Forge respondió, pero el inventario es diferente. Con `--details` enumera diferencias de ID, versión y obligatoriedad; no intenta entrar.
- **1**: estado inaccesible, inválido, no Forge FML3/1.20.1 o inventario truncado.

La huella compara, ordenados por ID, los mods y los canales con sus versiones y su campo de estado Forge. No usa MOTD ni datos de jugadores. En Forge 47.4.20, ese campo es verdadero cuando el servidor tolera un canal ausente; por eso se cuentan como obligatorios los marcados como falsos. `requiredChannelsMissingInCoreClient` mide el cliente base de OmniForge, **sin** los addons específicos de Forged Through Time. Tener el mismo nombre o versión anunciada no demuestra que un addon del otro pack sea reutilizable.

## Reproducir con el servidor oficial

1. Instala [el pack de servidor 9.3.0](https://www.curseforge.com/minecraft/modpacks/prehistoric-world-ii/files/10042944), incluyendo sus dependencias Forge 47.4.20, en una carpeta de laboratorio. No uses un directorio en producción.
2. En Linux con Java 17, Node 22+ y espacio de disco, ejecuta:

   ```sh
   bash tools/real-prehistoric-world-2.sh /ruta/pack /ruta/java17/bin/java /ruta/eula-de-prueba.txt /ruta/resultados
   ```

   Usa un EULA ya aceptado para esta prueba. El arnés arranca una copia, enlaza a loopback, hace solamente la consulta de estado, apaga la copia y conserva el inventario y el log en resultados. No distribuye el pack.

La referencia de mods del servidor es una huella de sus 303 JAR activos de nivel superior. Se calcula como SHA-256 sobre líneas UTF-8 en orden de nombre: `<sha256 del archivo><dos espacios><nombre del archivo><LF>`. El número de archivos JAR no equivale al número de IDs anunciados por Forge.

## Resultado con Forge 47.4.20 y los 303 JAR originales

La copia local arrancó, respondió con un inventario completo y se apagó limpiamente.
Forge anunció **370 IDs de mods y 172 canales, 93 obligatorios**. El núcleo de
OmniForge coincide con 1. Al comparar además el perfil exacto de Forged Through
Time, 15 de los 92 restantes tienen el mismo identificador y versión de red
en un addon ya existente. Son candidatos para auditar, no canales validados
en Prehistoric. Los otros 77 no tienen una coincidencia en ese perfil.

Para avanzar sin anunciar capacidades que el cliente no tiene: validar primero
los candidatos del mismo mod y versión (por ejemplo, Create, Curios, Lootr y
Citadel), y tratar los cambios de GeckoLib y Sophisticated por separado. Las
tablas de bloques, entidades, partículas y serializadores deben extraerse para
este pack; las del perfil anterior son específicas de su propio inventario.

## Criterio de aceptación para una sesión de verdad

Primero auditar los canales requeridos, luego probar cada implementación contra el pack oficial. La aceptación final requiere una cuenta legítima en la whitelist, entrada comprobada, confirmación de posición, keepalives y reconexión en una instancia de prueba. El ping y la coincidencia de inventario no cuentan como entrada.

### Preparar una prueba de ingreso sin iniciar sesión

```sh
bash tools/real-prehistoric-world-2.sh --join-readiness /ruta/resultados/inventory.json
```

La consulta de estado y el ingreso de OmniForge usan una única resolución
SRV por sesión si se omite el puerto. Solo cambia el destino TCP; ambos
handshakes conservan el nombre solicitado. Si el perfil Microsoft devuelve
un nombre Java distinto a `--expect-player`, el cliente corta antes de abrir
el socket de ingreso.

El informe comprueba la captura exacta del inventario, enumera lo que todavía
le falta al cliente base y muestra las condiciones del futuro ingreso en
laboratorio. No lee una caché de cuenta, no abre un socket ni acepta
credenciales. No pidas a nadie iniciar sesión mientras falten los adaptadores
del pack.

Cuando esté listo, la prueba deberá registrar `join_game`, `spawned`,
un keepalive, un cierre limpio y una segunda entrada con la misma cuenta
autorizada. `--ram-metrics` mide el pico en éxito o fallo, pero no
sustituye la memoria del servicio y del host. No cambies la whitelist,
la autenticación ni las reglas del proveedor para pasar la prueba.

## Orden real de preparación de Forge

```sh
OMNI_PW2_EXPORT_REGISTRIES=1 OMNI_PW2_EXPORT_LOGIN_MANIFEST=1 \
  bash tools/real-prehistoric-world-2.sh /ruta/pack /ruta/jdk17/bin/java \
  /ruta/eula-de-prueba.txt /ruta/resultados
```

En la réplica aislada, los serializadores de Forge prepararon **73 mensajes**:
28 registros y 36 configuraciones, entre otros. TaCZ y TaCZTweaks
aparecieron antes de la lista Forge. El primero espera respuesta y el segundo no. El motor ya tiene una ruta
optativa para mensajes envueltos antes de la lista Forge: exige un
decodificador local explícito y que coincida la versión en estado y en
ModList, rechaza duplicados y limita tamaño, número de consultas y respuestas.
No envía una respuesta vacía cuando el contrato indica silencio. El
[control de transporte local](../tests/fml3-early-wire.integration.test.js)
lo comprueba con la librería de protocolo fijada y canales de prueba.
Una segunda réplica reprodujo los mensajes tempranos. El
[candidato TaCZ](../evidence/pw2-audit-tacz-entity-sync.md) instala los nueve
IDs de entidad en una tabla de nueve bytes, luego produce la respuesta
original de un byte. El [candidato TaCZ Tweaks](../evidence/pw2-audit-tacz-tweaks.md)
valida la configuración stock sin responder y sin interpretar fórmulas.
[Las muestras](../evidence/fixtures/pw2-stock-early-login.json) se generaron
con los escritores Java originales; un control reducido las reproduce
juntas sin declarar un ingreso a PW2. Ambos candidatos siguen desactivados
en producción y no implementan los canales de juego.

La ronda posterior verificó [Framework](../evidence/pw2-audit-framework.md)
y [Backpacked](../evidence/pw2-audit-backpacked.md) con sus escritores Java.
Framework entrega cuatro configuraciones stock; el cliente puede usar
proyecciones tipadas sin guardar los TOML ni parsearlos en cada conexión.
Backpacked entrega un catálogo de 15 mochilas; el cliente conserva la marca
de desafío, que no equivale a un desbloqueo del jugador. La ruta optativa
`postLogin` exige ModList, los registros anunciados, versiones exactas y
una cantidad acotada de mensajes. Las respuestas se prueban contra los
encoders originales. Los candidatos no se anuncian ni se cargan por defecto.

El arnés de [captura local](../tools/real-pw2-post-login.sh) usa una copia
desechable de los JAR y configuraciones stock, en loopback y con autenticación
y whitelist intactas. No inicia sesiones. El [resumen de la captura](../evidence/fixtures/pw2-stock-post-login.json)
solo guarda las huellas de las configuraciones, los bytes del catálogo de
stock y ambas respuestas originales. El control con las tramas reales se
puede repetir así:

```sh
RUN=$(bash tools/real-pw2-post-login.sh /ruta/pack /ruta/jdk17 /ruta/eula.txt /ruta/resultados)
node tools/pw2-post-login-evidence.js "$RUN/pw2-stock-post-frames" /ruta/pack/config
OMNI_PW2_POST_FRAMES="$RUN/pw2-stock-post-frames" OMNI_PW2_STOCK_CONFIGS=/ruta/pack/config \
  node --test tests/pw2-post-writer.integration.test.js
```

La ruta temprana por sí sola no declara un canal soportado ni deja pasar
el inventario de PW2. Solo corresponde a perfiles que esperan esas consultas
en esa fase; Forge no garantiza este orden para todos los packs o arranques.
Las implementaciones completas, la autenticación
y las comprobaciones del resto de Forge siguen siendo necesarias.

El [manifiesto de laboratorio](../evidence/pw2-audit-login-manifest.md)
identifica qué implementar primero. Captura solo metadatos y no abre
una conexión de juego: aún falta comprobar la negociación con una cuenta
autorizada y su consumo mientras carga el mundo.

## Inventario de lo que falta

```sh
node tools/pw2-coverage.js
```

El reporte recorre los **93 canales obligatorios** del STATUS de stock:
1 coincide en versión con el núcleo, 19 tienen revisión parcial del pack y
73 no figuran con revisión específica. El reporte enlaza
las revisiones parciales contra los JAR originales. «Revisado» significa
que se verificaron los mensajes indicados, no que el cliente pueda anunciar
el canal. Una versión que coincida con el núcleo tampoco prueba un ingreso.

El [inventario de la cola real de Forge](../evidence/fixtures/pw2-stock-login-requirements.json)
enumera 28 snapshots Forge, 56 registros de datapack y 36 configuraciones.
48 de los registros de datapack son variantes de Naturalist y usan una
familia de codecs compartida: conviene tratarlos juntos, sin asumir que
sus IDs o valores son los mismos en todos los arranques.
En [dos arranques de prueba](../evidence/pw2-coverage-recheck.json) coincidieron
los nombres, tamaños y cantidades del inventario cuando se ignoró el orden.
El orden de los datapacks cambió; las cuatro muestras NBT indicadas abajo
y la tabla de Framework fueron idénticas en ambos ensayos. Un nombre conocido por el validador base no
significa que ya acepte las entradas añadidas por mods. Se reproduce así:

```sh
RUN=$(OMNI_PW2_CAPTURE_REQUIREMENTS=1 \
  bash tools/real-pw2-post-login.sh /ruta/pack /ruta/jdk17 /ruta/eula.txt /ruta/resultados)
node tools/pw2-coverage.js --capture "$RUN/pw2-stock-post-frames/requirements.tsv"
```

- [Exposure](../evidence/pw2-audit-exposure-lens.md): registro de lentes del
  pack, independiente de su canal de juego. La misma captura verificó los
  proyectiles de Create, los fluidos y los marcadores de Moonlight.
- [Backpacked PLAY](../evidence/pw2-audit-backpacked-play.md) y
  [Framework PLAY](../evidence/pw2-audit-framework-play.md): lectores
  parciales en laboratorio, nunca anunciados.

- [Naturalist 2.0.9](../evidence/pw2-audit-naturalist.md): lector candidato de
  48 registros y 99 variantes emitidas por el serializador original. El
  inventario distingue registros con evidencia de canales de juego.

- [Exposure y Twilight](../evidence/pw2-audit-exposure-twilight.md): los
  últimos cuatro registros de datapack y seis vectores parciales de PLAY.
  El inventario de stock ya tiene evidencia de lector para los 56 registros
  de datapack, sin activarlos en Prehistoric World 2.

- [Blueprint y GeckoLib](../evidence/pw2-audit-library-play.md): lectores
  parciales de PLAY y auditoría estructural de los 28 snapshots de Forge.
  Esto no cambia la política de negociación ni activa el perfil de PW2.

- [Canales solo de login y argumentos de comandos](../evidence/pw2-audit-login-only-and-commands.md):
  rol de login separado para dos canales exactos y dos tipos de argumento probados.
  Ningún perfil completo de PW2 se habilita con estos cambios.

- [Remapeos, fluidos y lectura conjunta](../evidence/pw2-audit-remaps-and-fluid-registries.md):
  dos arranques originales para cuatro snapshots Forge y una prueba conjunta
  de los lectores de los 56 registros de datapack. Los lectores no habilitan
  esos registros en el perfil activo.

## Laboratorio de adaptadores

- [Create y Steam 'n' Rails](../evidence/pw2-audit-create.md)
- [Curios](../evidence/pw2-audit-curios.md)
- [Lootr](../evidence/pw2-audit-lootr.md)
- [Citadel](../evidence/pw2-audit-citadel.md)
- [Polymorph y Comforts](../evidence/pw2-audit-polymorph-comforts.md)
- [GlitchCore](../evidence/pw2-audit-glitchcore.md), primer decodificador nuevo para este pack
- [ConfigLib y Better Archeology](../evidence/pw2-audit-supermartijn.md), observador acotado sin retener configuraciones
- [Wither Spawn Animation](../evidence/pw2-audit-wither.md), dos formas NBT validadas sin crear un árbol ni guardar estado
- [Unearthed Journey](../evidence/pw2-audit-unearthed.md), estado de mapa, dimensión y jugador verificado con Forge real

La evidencia de bytes de Java y pruebas Node valida los mensajes cubiertos,
no que el bot negocie los 93 canales del pack ni que haya entrado.
Los addons no se activan para este pack con estos cambios.

Para extraer IDs y metadatos reales, ejecuta el mismo arnés con un JDK
Java 17 y `OMNI_PW2_EXPORT_REGISTRIES=1`:

```sh
OMNI_PW2_EXPORT_REGISTRIES=1 bash tools/real-prehistoric-world-2.sh \
  /ruta/pack /ruta/jdk17/bin/java /ruta/eula-de-prueba.txt /ruta/resultados
node tools/pw2-verify-registry-export.js /ruta/resultados/pw2-status-XXXXXXXX
```

Este modo valida la huella de los 303 JAR originales y agrega **solo a la copia
desechable** un mod de diagnóstico sin canales de red. Su inventario de estado
incluye ese mod y no sustituye la referencia de stock. El volcado contiene
IDs de registros y estados de bloques, no datos de jugadores. El servidor de
prueba sigue con autenticación y whitelist. Los archivos de resultados se
conservan localmente; no se redistribuyen los JAR del modpack.

El [resultado del volcado](../evidence/pw2-registry-summary.json) verificó
28 registros Forge, 1.216 tipos de entidades y 1.073.665 estados de bloques.
Quitando el ID explícito de la sonda, el inventario de estado es idéntico al
de referencia. El arnés de Lootr verificó la proyección de su carrito
(ID 259) con ese registro y una trama sintética: no fue un ingreso de partida.

```sh
node tools/pw2-check-lootr-atlas.js /ruta/resultados/pw2-status-XXXXXXXX
```

## Cliente ligero para la EC2

La ruta de entrada conserva el protocolo y la autenticación existentes, pero
no carga la implementación de Forge ni el cliente completo durante una
consulta de estado que no supera el inventario. Los registros de login se
leen directamente a los mapas definitivos, con un bitmap pequeño para IDs
densos y control separado de IDs dispersos. No se retienen mapas base ni
valores de configuraciones ya validados cuando el cliente no los vuelve a usar.

En el ensayo de estado de PW2 se usó el inventario real como fixture de
loopback. Siete procesos frescos intercalados por versión, 14 consultas y
cero intentos de login: pico RSS mediano de **88,4 a 80,2 MiB** (−9,2 %).
El heap de esa consulta no bajó; la mejora observada fue en RSS. No es una
medición del bot jugando ni de la EC2. En el
[control de la revisión SRV](../evidence/pw2-endpoint-preflight.json), el
pico mediano de estado quedó en **80,3 MiB** tanto antes como después
(redondeado a una décima), con siete ejecuciones por lado y puerto local
explícito. No mide resolución externa, autenticación ni juego.

```sh
node tools/bench-pw2-preflight.js --base ffd19ab --runs 7
```

Antes de instalarlo junto a Navidad, falta verificar una entrada autenticada,
carga del mundo y reconexiones con PW2. Hay que medir tanto el pico del
cliente como el del servicio completo y observar el margen del host con
Navidad activa. No sumar ahorros de microbenchmarks a mano ni extrapolar los
resultados de Forged Through Time. No ejecutar el supervisor guest anterior
para este perfil.

El [atlas de nombres de bloques](../evidence/fixtures/pw2-block-name-atlas.oba.gz)
corresponde a **1.073.665** estados del pack 9.3.0. La copia nueva reprodujo
exactamente el SHA-256 del TSV de estados, aunque el SHA de la tabla completa
de registros Forge cambió entre arranques. Por eso una coincidencia de
inventario no sustituye la validación de registros de la sesión. Consulte
[las huellas del segundo arranque](../evidence/pw2-registry-recheck.json).

El [ensayo del atlas](../evidence/pw2-memory-atlas.json) comparó el loader
JSON compacto existente con el formato binario en nueve procesos por
variante. El binario mapeó los mismos 1.073.665 IDs, con un pico mediano
de 50,1 MiB frente a 52,3 MiB del proceso de ensayo. Las 200.000 consultas
sintéticas tardaron 15,3 ms frente a 9,2 ms. El archivo comprimido ocupa
122 kB; no incluye propiedades de los estados ni modifica el modpack.

Reproducción del atlas con el volcado de laboratorio correspondiente:
```sh
python3 tools/compact-block-states.py /ruta/resultados/pw2-block-states.tsv /tmp/pw2-blocks.json
gzip -n -9 -c /tmp/pw2-blocks.json > /tmp/pw2-blocks.json.gz
node tools/pw2-build-binary-atlas.js /tmp/pw2-blocks.json /tmp/pw2-blocks.oba.gz
node tools/bench-pw2-atlas.js /tmp/pw2-blocks.json.gz /tmp/pw2-blocks.oba.gz
```

El [ensayo del parser Forge](../evidence/pw2-memory-registry.md) es otro
microbenchmark independiente, no una medición del bot junto al atlas.
