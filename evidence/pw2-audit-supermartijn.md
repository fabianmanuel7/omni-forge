# PW2 9.3.0: SuperMartijn642 Config Lib

**Alcance:** decodificador pasivo de un mensaje de juego; no se anunció el
canal ni se abrió una sesión. No escribe config, no reproduce sus efectos
y no responde al servidor.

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
  la negociación real en Forge.

## Reproducción

El fixture Java ejecuta la clase y el escritor originales en directorios
temporales, con valores predeterminados y un archivo alternativo escrito
para la prueba. No se copió ni leyó ningún archivo de configuración de
producción. Las dos tramas tienen 1.217 bytes; la transcripción hexadecimal
tiene SHA-256 `49ae2db51933ba9942089351cbf2e2f35b2518739033749c9673b82f2294d9bf`.

```sh
bash client/addons/pw2-supermartijn-fixture.sh /ruta/pack /ruta/jdk17 > /tmp/pw2-supermartijn.hex
cmp /tmp/pw2-supermartijn.hex client/addons/pw2-supermartijn-writers.hex
node --test client/addons/pw2-supermartijn.test.js
```

Pasaron cinco pruebas Node, incluidas todas las truncaciones del paquete
base y una comprobación de que el observador no llama al cliente de red.
No se hizo una medición de RAM del proceso completo ni un ingreso real.
