# PW2 9.3.0: Bountiful Board y estado compartido

En el cliente sin UI, el único emisor original de `bountiful:select_bounty@1`
es el callback de click del botón de la mesa. El censo revisó 111.631 clases
en los 303 JAR originales y sus JAR anidados (582 en total), más los
scripts y recursos de configuración del pack. El cliente ligero no monta el
menú, no selecciona contratos y no acepta ninguna trama inversa. Versiones
distintas y otros roles FML se rechazan. No anunciamos el otro canal de
Bountiful que modifica el inventario.

Los dos enlaces cargados en Forge reprodujeron las seis muestras del
serializador original; comparar el digest
`349ef21e57e0d00e988c05e93ce2182abfc7cdbe8dbbe0b963e1cf6a7dadf47e`.
El solo escritor no demuestra implementación de inventario.

En un arranque distinto, con los 303 JAR sin mod exportador ni cambios:
Forge redujo **70 → 69** rechazos en dos intentos loopback del mismo arranque.
Sólo dejó de rechazar `bountiful:select_bounty`. En ambos intentos, se
abrió un TCP para STATUS y otro para LOGIN. No hubo entrada real,
spawn, keepalive, reconexión ni medición de memoria en el mundo. El
distinto corte de registros no prueba progreso adicional.
Ver [A/B verificado](pw2-offline-bountiful-board-recheck.json) y
[los 69 rechazos originales](pw2-remaining-refusals-bountiful-board.json).

## Trabajo separado, todavía no anunciado

- Lootr y Lost Aether pasaron cinco pruebas de orden, entre ellas tramas
  nativas de los dos mods por una sola autoridad compacta del mismo
  socket en memoria. No equivale a entrada. El primer paquete normal
  pendiente tras PLAY es `feature_flags`.
- Deep Aether: dos titulares legítimos de la copia, 18 tramas de cinco
  campos reales y efectos del setter original. El canal también permite
  acciones del cliente original, no implementadas por este observador.
- Disenchanting Table: 17.064 ítems, 1.361 clases, 58 muestras originales
  de los casos representativos. Cinco ítems siguen sin clasificar.
- CEI: una prueba exploratoria en el exportador encontró que Forge quita
  del servidor dedicado un método marcado exclusivo del cliente; el
  fixture revisado requiere otro arranque y no se incluye en este envío.

El exportador original se detuvo sin jugadores. Suite del árbol que
se publica: **871 aprobadas, 209 opcionales omitidas, 0 fallas**. No
se habilitó la prueba opcional vieja de la sesión item/poción porque
este arranque no capturó los archivos de la fase inicial de TaCZ.
