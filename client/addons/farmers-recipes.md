# Farmer’s Delight y Slice & Dice: recetas auditadas

Lectores de solo lectura para Farmer’s Delight 1.20.1-1.3.4 y Slice & Dice
Forge 3.6.0. Los cuerpos se leyeron conforme al Java original y se
validaron contra el paquete real exportado por el servidor y un índice
independiente de los límites de cada entrada.

| Serializador | Entradas verificadas |
|---|---:|
| `farmersdelight:cutting` | 158 |
| `farmersdelight:cooking` | 32 |
| `farmersdelight:food_serving` | 1 |
| `farmersdelight:dough` | 1 |
| `sliceanddice:cutting` | 158 |
| **Total** | **350** |

El tipo de herramienta de Farmer’s Delight (`farmersdelight:tool_action`)
es un nombre UTF y puede aparecer dentro de ingredientes compuestos Forge;
se conservan sus hijos y NBT. Slice & Dice usa el cuerpo Create de
procesamiento (sin el indicador «mantener el ítem») y luego una herramienta
Forge adicional. Cualquier formato ajeno o corrupto se rechaza; no se salta
una receta ni se adivina su tamaño en producción.

```sh
node --test addons/farmers-recipes.test.js
node addons/farmers-recipes-index.js PAQUETE_JAVA.bin INDICE_JAVA.tsv
```

Para componerlo con el lector de recetas mixtas, usa el mapa independiente
que devuelve `farmersRecipeReaders()`. Esta prueba añade cobertura de
recetas, no soporte de inicio de sesión ni de todos los protocolos de los
mods.
