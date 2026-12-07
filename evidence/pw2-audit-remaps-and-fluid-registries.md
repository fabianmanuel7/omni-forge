# PW2 9.3.0: remapeos y registros de fluidos de Forge

Este ensayo compara instantáneas emitidas por el escritor original de Forge
47.4.20 en dos arranques del pack oficial. Los IDs son de cada captura;
la comparación separa cambio de nombre, metadato y numeración. Ningún lector
de esta ronda se añade a la negociación del cliente.

## Bloques e ítems

El alias `farmersdelight:basket` apunta a
`farmersdelight:bamboo_basket` tanto en bloques como en ítems. Forge busca
el nombre directo primero y sigue el alias para resolver el objeto; eso
no crea un segundo ID en el registro. Los IDs del registro de bloques
tampoco son los IDs de estados de bloques del atlas de chunks.

El ítem `minecraft:shulker_shell` conserva nombre e ID, pero el snapshot
declara a Supplementaries como dueño del reemplazo. Forge necesita el
objeto local de ese dueño; no basta con guardar un alias o cambiar una cadena.
El lector candidato valida estos metadatos y conserva una proyección mínima
de consulta, **no** aplica el comportamiento del reemplazo.

## Fluidos

Se prueban los registros `minecraft:fluid` y `forge:fluid_type` por
separado. Un exportador de la copia de laboratorio consulta el objeto
original `getFluidType()` para comprobar la relación por nombre; no la
deduce de prefijos ni de IDs. Dos fluidos con el mismo tipo no se vuelven
el mismo fluido. La proyección es de consulta, no simula fluidos ni activa
esos registros en el cliente.

```sh
export OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_REGISTRY_FRAMES=1 OMNI_PW2_FLUID_RELATIONS=1
A=$(bash tools/real-pw2-post-login.sh /ruta/pack /ruta/jdk17 /ruta/eula.txt /ruta/resultados 25743)
B=$(OMNI_PW2_REMAINING_DATAPACKS=1 bash tools/real-pw2-post-login.sh /ruta/pack /ruta/jdk17 /ruta/eula.txt /ruta/resultados 25744)
node tools/pw2-compare-registry-boots.js "$A/pw2-stock-post-frames" "$B/pw2-stock-post-frames"
```

## Los 56 registros de datapack juntos

Con `OMNI_PW2_REMAINING_DATAPACKS=1`, el mismo arnés también guarda el
compuesto de dimensión completo del escritor original. Se prueba con:

```sh
OMNI_PW2_REMAP_FRAMES_B="$B/pw2-stock-post-frames" \
  node --test tests/pw2-datapack-set.integration.test.js
```

El lector de laboratorio valida los nombres anunciados y consume una sola
raíz NBT con los seis registros de Minecraft y los 56 del modpack. Solo
proyecta las **339 filas de mods**, sin retener la raíz ni validar el
contenido de los seis registros de Minecraft. Naturalist se procesa una
vez para sus 48 registros, no una vez por cada clave. No se registra en la
política de Forge ni demuestra que una sesión de jugador se pueda abrir.

Marcar un snapshot como estructuralmente legible no equivale a instalarlo
en una sesión. No hay jugador, credenciales, cambios de servidor ni una
medición de memoria en partida.

En los dos arranques coincidieron los nombres y metadatos de los cuatro
registros. Cambiaron **27 de 17.064 IDs de ítems**; bloques, fluidos y tipos
de fluido conservaron su numeración en estas dos capturas. La prueba Java
del segundo arranque confirmó que el alias resuelve al mismo objeto aunque
la consulta pública directa por el nombre antiguo devuelva el ID de aire
por defecto. El objeto activo del caparazón fue el del mod Supplementaries.
La tabla de relaciones coincidió en ambos arranques: 52 fluidos, 25 tipos,
incluidos fluidos de otros espacios de nombres que comparten tipos de agua
o lava de Minecraft sin perder su identidad.

La raíz original ocupó **210.103 bytes**. En el laboratorio, además de
comprobar tamaño y consumo, el test vuelve a codificar la raíz y exige
igualdad de bytes: el parser NBT aislado aceptaba una captura a la que
faltaba el terminador final. Esa comprobación de prueba no se instala en
la ruta de red. La proyección completa no retuvo ningún objeto de la
entrada original.

[Resultados reproducibles y huellas de ambas capturas](pw2-remap-and-datapack-recheck.json).
La suite dio **488 pasadas, 27 omitidas y ninguna fallida**.
