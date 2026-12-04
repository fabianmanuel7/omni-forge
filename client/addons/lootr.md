# Lootr 0.7.35.94: códecs aislados

JAR verificado: `lootr-forge-1.20-0.7.35.94.jar`, SHA-256
`01200ee5889e6bcc3c5fa8f32b7b49a4bd58e653699eeb655c6f2dd314e3ce51`.

`lootr:main_network_channel@2` registra tres mensajes que recibe el cliente:

- 0: abrir el modelo de la vagoneta, mediante un ID de entidad i32 con signo.
- 1: cerrar el modelo de la vagoneta, mismo formato.
- 2: invalidar la sección que contiene un BlockPos i64 empaquetado.

El adaptador conserva estado limitado y de solo lectura. Solo aplica apertura
o cierre al ID de una vagoneta conocida; no abre inventarios, no recoge
botín ni envía mensajes al servidor.

En Forge 47.4.10, Lootr crea la vagoneta mediante `fml:play` SpawnEntity.
`lootr-spawn.js` verifica su tipo contra la instantánea actual de
`minecraft:entity_type` y conserva una proyección limitada; no depende
de que el ID numérico sea constante. Su parser **solo** acepta la vagoneta
Lootr con datos adicionales vacíos. No anuncia el canal Forge en la CLI ni
acepta otras entidades u OpenContainer. El consumidor debe descartar IDs
al eliminar entidades y restablecer el estado al cambiar de mundo.

```sh
node --test addons/lootr.test.js
bash addons/lootr-golden.sh LIBRARIES JAVA17 JDK_JAVA EULA LOOTR_JAR
```

El lanzador de prueba, aislado en loopback, usa el codificador original de
Lootr para cinco muestras e invoca el método real de la entidad para obtener
el paquete Forge de 56 bytes. También captura la instantánea real de su
registro. No conecta un jugador al servidor y no prueba la compatibilidad
del mundo completo ni la instancia EC2.
