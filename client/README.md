# Cliente experimental de OmniFabian

Cliente headless **Minecraft Java 1.20.1, protocolo 763**, con negociación
Forge FML3 estricta. Está diseñado para pruebas de presencia, no para
jugar, hacer chat, cargar paquetes de recursos o simular un modpack completo.

## Prueba local

Requiere Node.js 22 o posterior y la carpeta hermana `tools` de este proyecto.

```sh
npm ci --ignore-scripts
npm test
node cli.js --host 127.0.0.1 --port 25572 --username LocalBot --local-test --duration 30 --require-keepalive
```

`--local-test` acepta exclusivamente `127.0.0.1` o `::1` y sirve para un
servidor local de pruebas configurado para ese modo. `--vanilla` también es
solo local y permite usar un control sin Forge. En un servidor real que
permita un cliente automatizado, se usa exclusivamente la autenticación oficial
de una cuenta con Minecraft Java. No pases contraseñas ni tokens en la línea
de comandos y usa una carpeta privada para la caché de autenticación.
El parámetro `--expect-player` comprueba el nombre de Minecraft de esa cuenta.
Con un dominio y sin `--port`, el cliente resuelve el SRV de Minecraft una
sola vez por sesión. Usa el mismo host y puerto de destino para estado y
login, conservando el nombre solicitado en el handshake. Si conoces el
puerto directo, pásalo para no consultar SRV.

## Cómo interpretar la salida

La CLI escribe eventos JSON por línea. `preflight_ok` es un ping de
compatibilidad, no una entrada. `join_game` indica que el cliente recibió el
paquete de entrada, y `spawned` indica que recibió la posición y envió su
confirmación. `session_verified` indica que el cliente observó la ventana
solicitada sin desconexión; con `--require-keepalive` también exige un keepalive
de servidor. Comprueba por separado la presencia del jugador en el servidor,
una nueva conexión, el pico del proceso completo y el servicio existente.
`--ram-metrics` agrega un evento final con `rssBytes` y `maxRssKiB`, incluso
si falla el preflight. El pico es del proceso entero; usa un proceso nuevo
por ensayo y mide aparte el servicio en la micro.

La lista de capacidades nunca se copia del servidor. Las conexiones con canales
obligatorios que no implementa terminan sin iniciar sesión. Se rechazan
registros de datapack, mensajes o configuraciones que no conoce. Una entrada
`earlyLogin` en un perfil solo encamina una consulta envuelta antes de ModList:
necesita un decodificador instalado de la misma versión, con límites de
tamaño y respuesta explícita o silencio. No anuncia canales, ni reemplaza
una implementación de juego o la autenticación normal. `postLogin` proporciona
un carril separado para perfiles que esperan consultas después de ModList y
de los registros Forge. Una declaración separada no anuncia capacidades. El protocolo
Forge se implementa únicamente en el alcance que se prueba aquí. Las revisiones
experimentales de Prismarine se fijan por SHA y por integridad de tarball en
`package-lock.json`; no constituyen una versión publicada estable.

## Resultado de referencia

Una copia aislada de Forge 47.4.10 sin mods adicionales registró la entrada
de `LocalBot`. Se procesaron 19 registros y la sincronización de 6 tiers;
la sesión verificó un keepalive en 24 segundos. El pico observado del proceso
Node en ese entorno fue 128 988 KiB. Esto demuestra el control base, no
compatibilidad con Forged Through Time ni el uso total de la EC2 en producción.
