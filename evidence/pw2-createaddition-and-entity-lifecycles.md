# PW2 9.3.0: Create Addition y estado por entidad

El candidato de laboratorio incorpora `createaddition:main@1` sólo para
el cliente sin interfaz ni gafas. El único mensaje del servidor actualiza
tres valores de energía. La diferencia reproduce el desborde del entero
Java de 32 bits antes de convertirse a double. Los únicos emisores stock
de la solicitud del cliente están en los tooltips de las gafas, que
OmniForge no crea. El candidato no tiene API para enviar esa solicitud.
Las 16 tramas de ambos códecs, capturadas por el writer registrado y por
el lector original aislado, coinciden byte por byte. SHA-256 de su tabla:
`aae332a551a23fb6ae2aaf6920377a7b96726d416687c7e2faaaf7f167b8817c`.
El despachador comprueba versión y PLAY, rechaza el paquete de cliente
en dirección inversa, no responde y limpia la caché al finalizar.

## Validaciones aisladas en el mismo arranque del exportador

La copia local con un mod exportador arrancó y se detuvo normalmente sin
jugadores. Los catálogos registrados coinciden con los fijados para los
303 JAR. Los siguientes resultados no activan esos canales:

- **Lootr:** diez cuerpos nativos reinyectados por el parser de protocolo
  fijado y transporte en memoria. Se prueban cierre de bundles antes de
  publicar resultados, descarte ante paquetes no reconocidos y
  `takePw2PlayEntityOwner(socket)`. Pasaron las seis pruebas del router.
  SHA-256: `518b5ed992fc537961fdf2ba6146a0d5f0d36439efc9b88d743aa4c475ae17d7`.
  El router no está activado en el cliente normal.
- **Lost Aether:** el frame Forge #28 se cotejó contra los 1.216 registros
  originales de tipos. Cuatro cuerpos AddEntity originales se decodificaron
  y dos paquetes de alas se aplicaron a FlyingCow y Phyg por separado.
  Moa y vaca normal no se clasificaron como titulares. Se comprueban
  ID remapeado, UUID reutilizado, otra sesión y época, y estado desconocido.
  SHA-256: `d1b6203a50f7cc01e43dfde9673a8170ccd748909548f7ec856e58c1a2df8c70`.
- **Platform:** siete claves originales; dos tramas con ocho entradas
  cada una, donde la última actualización de una clave duplicada gana.
  El aplicador original operó sobre dos titulares legítimos de la copia:
  mismo ID, UUID distinto.
  SHA-256: `6a5afa98386604a1bfd23bbe2136c31481eed03de17d195ced328cc27e9eedd8`.
- **Disenchanting Table:** cinco actualizaciones originales en una posición:
  aire → mesa → piedra → otra mesa → aire. El mismo paquete del códec
  original se aplicó a las dos mesas. En los otros tres casos no había
  titular en esa posición. Dos ítems coincidieron con la autoridad
  independiente de 17.064 IDs y con el manejo original de share-tag.
  Esto no prueba todos los ítems de mods ni la descarga de chunks real.
  SHA-256: `0d3819b5384c4d988b2055314a1a59e853132229c2f3a5d80d3e43176301a557`.

El traspaso del catálogo compacto queda atado a una sola conexión FML
(ModList aceptado, mismo socket, registro instalado, PLAY validado, sin
fallas). No copia los 1.216 registros. Los receptores futuros tendrán
que compartir un solo estado ordenado y descartarlo cuando se pierda
autoridad. Una entidad no observada no se presume ausente.

Suite con las capturas de esta ronda: **858/1.065** pruebas pasaron,
207 opcionales omitidas, 0 fallos. Dos pruebas opcionales de la cadena
anterior item/potion requieren también `moa-types.tsv`, no capturado aquí.
Sí se verificaron los 17.064 IDs de ítems. El exportador no verifica
entrada real, spawn, keepalive, reconexión ni memoria en EC2.

## Conexión real contra el pack íntegro

En un arranque distinto, sin exportador ni cambios de mods, Forge pasó de 71 a
70 rechazos obligatorios. La única diferencia real entre los listados del
mismo arranque fue `createaddition:main`; no se añadió ningún rechazo. Ambos
intentos quedaron en LOGIN: no hubo configuración por socket, entrada, spawn,
keepalive ni reconexión. El corte de snapshots no demuestra otra causa.
Véase [la comparación](pw2-offline-createaddition-recheck.json) y
[los 70 nombres](pw2-remaining-refusals-createaddition.json).
