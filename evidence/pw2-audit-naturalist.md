# Naturalist 2.0.9: registros de variantes de PW2 9.3.0

`NaturalistMobVariants` usa el mismo `MobVariant.NETWORK_CODEC` para sus
48 registros sincronizados. La sonda de Forge ejecuta
`RegistrySynchronization` con los registros activos de la copia original y
proyecta solo esos 48 subárboles NBT. No fabrica un paquete, crea una sesión,
responde a un canal ni levanta una conexión de jugador.

El JAR original `naturalist-2.0.9-forge-1.20.1.jar` corresponde al SHA-256
`b721713241003bf48ffde307a57e4c8572f48df3dcac08ffe7baacc919748fc2`.
La prueba de integración coteja la cardinalidad de cada registro con el
censo independiente de los datos del JAR: **99 variantes** en conjunto.
El original emitió 190 IDs de bioma repartidos entre 18 variantes (24
como máximo para una sola variante). Los tres tooltips del stock son
compuestos NBT con el campo `translate`, no cadenas JSON.
En [dos arranques](pw2-naturalist-recheck.json), los NBT tenían 21.191
bytes y distinto hash por el orden de los compuestos; los valores tipados,
los IDs y el orden de las listas coincidieron. El lector toma los IDs del
paquete, no de esos arranques.

El lector candidato utiliza los IDs numéricos de la sesión, comprueba que
estén todos los registros esperados y rechaza IDs o nombres repetidos dentro
de un registro. Conserva las texturas como identificadores de recursos, sin
cargar texturas ni crear entidades. Los biomas de red son IDs concretos, no
tags del datapack. Ausente y lista vacía se distinguen; también se conserva
el peso 0. Los defaults son peso 1 y prioridad 0. Solo admite el subconjunto
de tooltip comprobado por el escritor.

Reproducir contra los 303 JAR de la copia stock, Java 17 y una EULA local
previamente aceptada:

```sh
OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_NATURALIST=1 \
  bash tools/real-pw2-post-login.sh /ruta/pack /ruta/jdk17 /ruta/eula.txt /ruta/resultados
OMNI_PW2_DATAPACK_FRAMES=/ruta/resultados/pw2-post-XXXXXXXX/pw2-stock-post-frames \
  node --test tests/pw2-naturalist-writer.integration.test.js
```

Para reejecutar también las pruebas anteriores de Exposure, Create y
Moonlight en el mismo arranque, añade `OMNI_PW2_EXPOSURE_LENS=1` al arnés
y enumera `tests/pw2-datapack-writer.integration.test.js` en el comando Node.

El servidor temporal usa loopback, autenticación y whitelist. No se publican
los JAR ni la captura bruta. Este lector no se registra en la ruta activa de
login y el arnés no mide uso de RAM en juego.
