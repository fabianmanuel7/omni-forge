# Integración contra Forged Through Time

Se usó una copia local del pack Multiplayer 0.5.1, con Forge 47.4.10, el manifiesto oficial y los JAR originales. El índice coincide con las 118 versiones publicadas; se apartaron tres JAR gráficos para arrancar el dedicado. No se usó el mundo de producción, la EC2 ni una sesión de Microsoft.

- El perfil de prueba local implementa Forge base, Decursio, GameStages, QuestPlaques, Patchouli y Ponder. Los adaptadores de juego se probaron en instancias Forge aisladas; Decursio y GameStages se probaron además juntos, con dos keepalives y cambios de etapa independientes.
- El pack completo requiere 37 canales. En el perfil actual quedan 31 sin implementar. La prueba estricta se detiene al encontrarlos; la prueba diagnóstica local llegó a FML3, procesó 73 argumentos de comando y se detuvo en el registro de recetas. No hubo ingreso ni permanencia en el pack completo.
- La prueba del codificador oficial de Java permitió verificar 33 tipos de proyectil de Create, 132 fluidos y 35 marcadores de Moonlight en el NBT de registros que Forge prepara para el ingreso. Eso no implementa los canales de Create o Moonlight.
- Tetra/mUtil, Comforts, YUNG's Cave Biomes, Immersive Weathering, Waystones, TreeChop y Lootr tienen módulos probados con muestras Java en distintas etapas. No cuentan como canales habilitados en el perfil completo. El lector de Tetra se corrigió de ordinal 2 a **9** después de contrastarlo con el registro real.
- El lector de recetas mixtas usa formatos reales para los grupos auditados y rechaza antes de saltar una receta de longitud desconocida. Los bytes de scripts no se ejecutan ni se incluyen en esta evidencia.

Los JSONL adjuntos contienen extractos de eventos de prueba y no son un despliegue. Se puede repetir la negociación prudente con `tools/real-exact-pack.sh` sobre una copia local obtenida con `tools/prepare-local-pack.py`.

Actualización: el perfil también probó las **11.864 recetas** reales como un único paquete, no solo por filas del índice. De los 80 serializadores que aparecieron en el paquete activo, todos produjeron entradas que el lector consumió por completo. La prueba diagnóstica FML3 recibió 97 entradas del registro de serializadores (algunas no producen recetas en ese mundo), lo instaló, y procesó 2.141 sonidos. Se detuvo antes de entrar al mundo al alcanzar el registro de partículas. La memoria documentada por el lector de recetas es solo un proceso local, no una medición de un servicio completo en la EC2.
