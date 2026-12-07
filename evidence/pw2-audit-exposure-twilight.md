# Exposure y Twilight: registros de datapack y muestras separadas de PLAY

La sonda local ejecuta el serializador original de registros de Forge 47.4.20
con los 303 JAR de Prehistoric World 2 9.3.0. Proyecta cuatro compuestos NBT
sin abrir una sesión de jugador.

| Registro del stock | Filas | Proyección |
| --- | ---: | --- |
| `exposure:filter` | 19 | Predicado por ítem, shader, textura y tinte |
| `exposure:color_palette` | 2 | 256 valores ARGB por paleta, 1 KiB por índice compacto |
| `twilight:magic_paintings` | 2 | Dimensiones, capas ordenadas, paralaje y opacidad |
| `twilight:restrictions` | 9 | Restricción, avances y aviso opcional |

Los IDs se leen del registro recibido. En Twilight, `twilight` es el espacio
de nombres de los registros y `twilightforest` el de sus filas. El lector
no ejecuta las restricciones ni abre imágenes; conserva las capas, incluso
cuando una textura se repite. En Exposure no carga shaders ni texturas, y
las pruebas cotejan los 512 colores con el contenido original del JAR.

Separadamente, los `SimpleChannel` originales codifican seis vectores de
laboratorio sin enviar paquetes: Exposure PLAY 12 (retirar cámara), 15
(rotación del soporte), 16 (soltar el soporte); Twilight PLAY 2 (progresión,
ambos valores) y 8 (limpiar protección de estructura). Las tablas de registro
de las clases originales contienen 31 entradas para Exposure y 18 para
Twilight Forest, contando todas las direcciones; estas muestras no cubren
las tablas. El lector es pasivo: no anuncia capacidades ni responde a esos
mensajes.

```sh
RUN=$(OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_REMAINING_DATAPACKS=1 \
  OMNI_PW2_CAPTURE_PLAY_SAMPLES=1 \
  bash tools/real-pw2-post-login.sh /ruta/pack /ruta/jdk17 /ruta/eula.txt /ruta/resultados)
FRAMES="$RUN/pw2-stock-post-frames"
OMNI_PW2_DATAPACK_FRAMES="$FRAMES" OMNI_PW2_EXPOSURE_TWILIGHT_PLAY_DIR="$FRAMES" \
  node --test tests/pw2-exposure-datapack.integration.test.js \
  tests/pw2-twilight-datapack.integration.test.js client/addons/pw2-exposure-twilight-play.test.js
```

La [captura verificada y sus huellas](pw2-exposure-twilight-recheck.json)
incluyen los cuatro registros y los seis vectores. La suite dio **444 pruebas
pasadas, 27 omitidas y ninguna fallida**.

Solo se prueba la copia desechable en loopback con autenticación y whitelist.
Esto no demuestra carga de mundo con OmniForge, compatibilidad de todos los
canales ni uso de RAM en partida.
