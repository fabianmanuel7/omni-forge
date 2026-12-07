# Blueprint y GeckoLib: lectores PLAY de laboratorio

El arnés ejecuta los serializadores originales de Blueprint 7.1.5 y
GeckoLib 4.8.6 en Forge 47.4.20 con los JAR exactos del pack PW2 9.3.0.
Las entradas de muestra son sintéticas; los bytes y los discriminadores
son los de sus `SimpleChannel` registrados. No se llaman los handlers
Java ni se envía un paquete de red. Los lectores no modifican el mundo
ni activan o anuncian los canales.

- **Blueprint `blueprint:net@BP1`**: IDs 0 (endimation), 1 (posición de
  entidad) y 2 (partícula). No se validó el ID 3 de datos rastreados
  y no se prepara ni se envía el paquete C2S ID 4.
- **GeckoLib `geckolib:main@2`**: 12 IDs de inicio y parada de animación,
  con sus campos de entidad, bloque o singleton; se contempla un ID
  singleton de 64 bits que no es un entero seguro en JavaScript.
  No se validaron las tres formas de sincronización por data ticket
  (IDs 0, 3 y 6) ni se cargan animadores o recursos.

Reproducción:

```sh
RUN=$(OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_LIBRARY_PLAY=1 \
  OMNI_PW2_REGISTRY_FRAMES=1 \
  bash tools/real-pw2-post-login.sh /ruta/pack /ruta/jdk17 /ruta/eula.txt /ruta/resultados)
FRAMES="$RUN/pw2-stock-post-frames"
OMNI_PW2_LIBRARY_PLAY_DIR="$FRAMES" OMNI_PW2_REGISTRY_FRAMES_DIR="$FRAMES" \
  node --test client/addons/pw2-blueprint-play.test.js \
  client/addons/pw2-geckolib-play.test.js tools/pw2-snapshot-audit.test.js
node tools/pw2-snapshot-audit.js "$FRAMES"
```

La auditoría complementaria de snapshots analiza los 28 frames originales
de Forge y contrasta nombre, tamaño y número de filas con la cola del mismo
arranque. Evalúa el validador base sin llamar a instaladores o enviar ACKs.
Un nombre reconocido, una forma estructural válida y un registro realmente
utilizable en partida son resultados distintos. Estos snapshots son
independientes de los 56 registros de datapack.

## Resultado del arranque

[Huella de los 15 vectores y detalle de los 28 snapshots](pw2-library-recheck.json).
Los **28** snapshots pasan el análisis estructural. Entre los 18 que el
validador reconoce por nombre, **2** pasan el validador base, 14 rechazan
entradas de mods y 2 (bloques e ítems) rechazan remapeos. Nueve registros
de mods carecen de una ruta base y el registro de argumentos de comandos
usa un instalador distinto. Probado por separado sin socket, dicho
instalador tampoco acepta el snapshot real de 85 argumentos: 32 nombres
no se reconocen, incluidos `minecraft:hex_color` y
`minecraft:team_color`. No se habilitan esos registros en esta ronda.

La auditoría también encontró una diferencia de fase: la política actual
separa los lectores de login temprano/tardío, pero su lista de versiones de
STATUS y ModList solo considera capacidades PLAY y del núcleo. El siguiente
trabajo debe modelar los canales genuinamente solo-login mediante sus
registraciones originales y manejadores completos, sin un manejador PLAY
vacío ni aceptar la versión por nombre. Backpacked usa el mismo canal en
login y PLAY y no pertenece a esa categoría. En Framework quedan formas
de login registradas fuera de las cuatro configuraciones ya probadas.

Suite completa de esta ronda: **457 pasadas, 27 omitidas, 0 fallidas**.
