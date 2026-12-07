# Curios en Prehistoric World 2 9.3.0

**Veredicto: los 11 mensajes de juego servidor → cliente del adaptador
Curios fueron verificados con el JAR exacto.** El observador existente es
candidato para un perfil pasivo de PW2; no se activó una sesión ni se
comprobó una entrada autenticada. No reproduce el inventario jugable, ni
las acciones o la interfaz del mod.

- Pack oficial de servidor 9.3.0, Minecraft 1.20.1, Forge 47.4.20.
- `curios-forge-5.14.1+1.20.1.jar` tiene SHA-256
  `1e817919a35b37cf30524aaec73f0ca5130452f23f168f844854df282eb8e51f`,
  idéntico a `MOD_SHA256` del adaptador.
- La captura de estado del servidor aislado anuncia `curios:main@1`.
  El campo de estado bruto dice `required:false`, lo que en Forge 47.4.20
  indica **no acepta ausencia**, no que el canal sea opcional.
- `javap -p -c` confirma que `NetworkHandler.register` fija versión `1`
  y registra C2S 0–6 y S2C 7–17 en el orden de la auditoría del adaptador.
  En el JAR universal de Forge 47.4.20, `IndexedMessageCodec` sigue
  escribiendo un byte y leyendo un byte sin signo para el discriminador.
- Las 11 muestras originales salieron de los escritores Java del JAR
  exacto de PW2 y coincidieron byte por byte con el fixture de OmniForge.
  Se añadieron cinco muestras Java: equipamiento vacío con NBT nulo,
  instantánea vacía, cursor vacío, render deshabilitado y definiciones con
  lista de ranuras vacía pero lista de entidades no vacía. Las pruebas
  verifican el significado de cada una y que una instantánea vacía
  invalida las observaciones anteriores de esa entidad. El observador no
  envía datos. Ninguna modificación al adaptador en producción.

## Reproducir sin red

Usa Java 17 y las bibliotecas del servidor oficial ya preparado. Incluye
el JAR SRG de Minecraft en primero, no el JAR parcheado de servidor de
Forge, que requiere transformaciones de arranque para ejecutarse directo.

```bash
pack=/ruta/absoluta/pack-servidor-preparado
jdk=/ruta/absoluta/java-17
src="$PWD/client/addons/pack-curios-encoder.java"
tmp=$(mktemp -d)
srg=$(find "$pack/libraries" -name '*-srg.jar')
forge=$(find "$pack/libraries" -name 'forge-1.20.1-47.4.20-universal.jar')
curios="$pack/mods/curios-forge-5.14.1+1.20.1.jar"
libs=$(find "$pack/libraries" -type f -name '*.jar' ! -name '*-sources.jar' \
  ! -name '*-srg.jar' ! -name 'forge-*-server.jar' \
  ! -path '*/net/minecraft/server/1.20.1/*' -print | paste -sd:)
cp="$tmp:$srg:$forge:$curios:$libs"
"$jdk/bin/javac" -proc:none -classpath "$cp" -d "$tmp" "$src"
(cd "$tmp" && "$jdk/bin/java" -Duser.home="$tmp" -Xmx512m -classpath "$cp" \
  omniforge.fixture.PackCuriosEncoder --pw2-edges) |
  sed -nE 's/^.*CURIOS_CODEC=([0-9]+ [a-f0-9]+)$/\1/p' | sha256sum
node --test client/addons/pack-curios.test.js
```

Resultado: hash canónico de las 16 líneas
`df98f7a7841efd51a3c376b25deb72ec9d02762c13b8a48af636658e734f3866`,
4/4 pruebas Node. Se inicializó el registro de Minecraft en el proceso
de pruebas; no se abrió un socket ni se cargó un mundo.
