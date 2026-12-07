# PW2: memoria del parser Forge

Reproducir con dependencias del cliente instaladas y Node 22 o posterior:

```sh
node tools/bench-pw2-fml-registry.js
node --test client/fml3-snapshot.test.js
```

La comparación usa dos paquetes sintéticos, de 14.696 bloques y 17.064 ítems
(ID densos), con nombres de recursos y remapeos válidos, alternados 80 veces
por proceso. Son nueve procesos nuevos por variante (orden A/B alternado)
y dos recolecciones antes y después de cada secuencia. La referencia es el
parser anterior que construía listas de pares y un Set para todos los IDs.
No abre sockets, no entra a un mundo y no incluye AWS ni una sesión real.

Primera corrida, Linux / Node 24.22.3:

| Mediana | Parser anterior | Parser compacto |
|---|---:|---:|
| Pico RSS del proceso | 175.500 KiB | 156.756 KiB |
| Tiempo transcurrido de los 80 parseos | 878,7 ms | 649,4 ms |
| Heap máximo muestreado durante parseo | 88,93 MB | 68,89 MB |
| Heap tras GC | 14,13 MB | 14,15 MB |

La reducción del pico fue 18,3 MiB. Una segunda corrida con el script
publicado dio 176.968 → 152.276 KiB (24,1 MiB menos), 755,1 → 621,1 ms
transcurridos y 821,4 → 655,5 ms de CPU. El heap final del parser aislado
no cambió materialmente. Ambos produjeron el mismo conteo (1.270.520).
La bitset está acotada a 12.500 bytes por la cantidad de filas; para IDs
dispersos se conserva un Set perezoso y se valida igual su unicidad.

En otro control local, con dos registros sintéticos en el namespace
`minecraft` y del mismo tamaño, ambos manejadores FML validaron y respondieron
a tres mensajes mediante EventEmitter (sin red). Conservando vivo al
cliente, el incremento mediano de heap tras GC fue de 4.347.360 bytes
antes y 65.920 después (cinco procesos nuevos por versión). Esto comprueba
solo el ahorro estructural de no retener mapas stock, no el ahorro para
registros de mods que sí necesiten índices ni para la instancia EC2.

El protocolo y las llamadas al instalador/validador siguen siendo
estrictos. Los resultados de parsers de configuración tampoco se guardan
si solo se necesita recordar el nombre para detectar repeticiones; se
siguen ejecutando los mismos parsers/handlers y se mantienen los índices
de registros que sí necesitan los addons y las consultas de datapack.
