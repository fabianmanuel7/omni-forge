# Patchouli 85-FORGE, control aislado

El adaptador está limitado al protocolo de Patchouli para una sesión pasiva.
El JAR auditado es `Patchouli-1.20.1-85-FORGE.jar`, SHA-256
`05f7b5d52f6b8f0fd7f8b4822fa07a192d1394d83a264309c9d221d6d4fd21c5`.

`patchouli:main@1` tiene dos mensajes del servidor: abrir el índice o una
entrada/página y recargar el catálogo. El cliente guarda una vista de solo
lectura, marca la vista anterior obsoleta al recargar y no responde con
paquetes. No renderiza libros, reproduce audio, descarga archivos ni ejecuta
comandos. Los registradores solo aceptan los elementos conocidos de este JAR:
`guide_book`, `book_open`, `book_flip` y dos recetas de libro. Las recetas
delegan su codificación a los tipos vanilla y no incluyen un ID extra de libro.

```sh
node --test addons/patchouli.test.js
bash addons/patchouli-fixture.sh LIBRARIES JAVA17 JDK_JAVA EULA PATCHOULI_JAR
```

El lanzador verifica el hash, usa un mundo temporal en loopback y exige una
sesión con un keepalive, dos recetas reales y los mensajes índice, recarga y
entrada concreta en ese orden. Un pequeño mod de prueba llama directamente a
los emisores Java originales de Patchouli, porque su emisión normal de recarga
llama al handler al terminar el arranque, antes de que entre el cliente. El mod
de prueba no registra ni anuncia soporte de red propio. El cliente local no se
instala en servidores reales.
