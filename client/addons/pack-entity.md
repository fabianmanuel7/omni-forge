# Atlas de entidades Forge y lectores pasivos

El TSV exportado por Java para el paquete tiene **386 tipos de entidad** y
**un serializador de metadatos Forge**, `create:carriage_data` en el ID 256.
El SHA-256 del TSV usado en la verificación es
`4f631757a4364302c76acae83fcc777359d78a306a9be215c65553d680c8c099`.
Un ID numérico no es portable entre instalaciones: la vagoneta Lootr
fue 124 en el control pequeño y 352 en este paquete.

`buildPackEntityAtlas` valida dos instantáneas recibidas sin registrarlas
como capacidades del cliente. `assertPackEntityAtlasMatch` compara **todas**
las asociaciones ID → nombre de ambos registros contra un atlas local
fijado por separado. Un reemplazo, ausencia o inserción rechaza la
comparación explícitamente. Los alias, las sobreescrituras y los IDs
bloqueados no están implementados.

`readPackForgeSpawnEnvelope` lee solamente la envoltura Forge
`fml:play/#0`. Su campo de datos adicionales sigue siendo opaco.
`decodePackForgeSpawn` exige un subtipo implementado (Lootr con datos
adicionales vacíos, o un lector explícito que consuma todos los bytes).
No acepta OpenContainer, no implanta entidades y no anuncia el canal.

`decodePackEntityMetadata(body, atlas, {readParticle})` recibe el
**cuerpo** de ClientboundSetEntityDataPacket, sin el ID exterior de
paquete. Para el tipo 17 necesita un lector de partículas basado en su
propio registro validado. Decodifica la envoltura, los tipos de datos
vanilla de 1.20.1, y las ramas de posición alternativa y ruedas del
serializador Create. VarLong se devuelve como `BigInt`; NBT se conserva
como bytes nombrados, validados con límites, no se ejecuta ni se escribe.

El verificador local contrastó el atlas completo con un paquete real de
aparición de vagoneta y tres paquetes de metadatos generados por el Java
original de Forge/Create: posición alternativa, dos ruedas y cuatro
ruedas, seguidos de campos vanilla. Se trata de pruebas de codificación y
lectura, no de una conexión completa al modpack ni a la EC2.

```sh
node --test addons/pack-entity.test.js
node addons/pack-entity-verify.js ATLAS_JAVA.tsv DIRECTORIO_MUESTRAS
```
