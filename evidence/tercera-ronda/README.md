# Compatibilidad del perfil exacto (solo bucle local)

El servidor Forge validó sucesivamente 30, 32, 34, 36 y 37 de los 37 canales
obligatorios de Forge 47.4.10 / Forged Through Time Multiplayer 0.5.1.
La lista de canales rechazados proviene de la instancia Java; el JSONL no
contiene IP, identificadores de jugadores ni las configuraciones recibidas.
Estas ejecuciones no incluyen una
medición en la EC2. Los intentos parciales de abajo se conservan como historial.

Las tablas de `../fixtures` contienen nombres e IDs de registros y rangos
compactos de estados de bloques, no mundos, partidas ni los archivos de mods.
La forma de las ocho configuraciones incluye las rutas de las claves y sus
tipos, no sus valores; se derivó de los archivos generados por la copia local.
Las pruebas unitarias de los observadores y los paquetes escritos por Java
validan estructuras específicas, no mecánicas ni interfaces de juego completas.

En la quinta prueba, el servidor no rechazó los canales obligatorios y
continuó hasta validar y enviar las 19 instantáneas de registro y ocho
configuraciones Forge. Se detuvo en el protocolo de registro temprano de
Forgified Fabric API. Ese mensaje no forma parte de los 37 canales Forge.

La sexta prueba completó el registro temprano de Fabric, recibió los tres
registros de datos del pack y recibió el paquete `Join Game`. El servidor
también registró el ingreso. Se detuvo en un mensaje de Architectury antes
del primer paquete de posición, así que no valida aparición, permanencia ni
reconexión.

En la séptima prueba pasaron los cuatro mensajes Fossils de Architectury y
las **11.864 recetas** en la conexión real. El cliente recibió la primera
posición y envió su confirmación de teletransporte. Después se desconectó
por un mensaje no implementado de Xaero World Map, antes de los keepalives.

La octava prueba llegó otra vez a aparición, pasó los tres canales de
Xaero, validó un controlador de vagoneta de Create y procesó el registro
inicial de FTB Library y tres mensajes de FTB Teams. Se detuvo en el grafo
de FTB Quests antes de poder verificar permanencia.

La novena prueba pasó el grafo de FTB Quests completo (4 grupos, 16
capítulos, 606 misiones, 1.056 tareas y 861 recompensas). El lector consume
cada registro sin ejecutar comandos de recompensas. El JSONL incluye el
hash de la muestra de prueba, no el paquete ni sus descripciones. El
siguiente corte ocurrió durante la sincronización de etapas de KubeJS.

La décima prueba superó KubeJS y los siete niveles de herramientas de
Forge, incluido el martillo de forja de Tetra después de netherita. El
perfil aún se detuvo en el primer mensaje opcional de Better Combat.

## Resultado final local

Dos sesiones estrictas consecutivas entraron y aparecieron, validaron las
11.864 recetas y el grafo de 606 misiones, y estuvieron conectadas 35
segundos cada una con dos keepalives. La segunda fue una reconexión limpia
del mismo cliente. Los picos de RSS del proceso Node fueron 191.584 y
193.236 KiB (pico de aproximadamente 189 MiB). Las dos ejecuciones
terminaron con código 0. Consulta `prueba-final-local.json`.

Esto confirma el perfil pasivo en una copia local con una cuenta de prueba.
No prueba producción, un mundo ya poblado, la autenticación Microsoft en
el destino ni la capacidad de la EC2. No se cambió Navidad.
