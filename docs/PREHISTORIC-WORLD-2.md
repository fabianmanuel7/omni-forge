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
