# Evidencia de las pruebas

## Forged Through Time

Copia local de Forged Through Time Multiplayer 0.5.1. Los 118 pares de IDs de proyecto/archivo del índice del ZIP de mods coinciden con el manifiesto oficial. Se aplicó la configuración publicada por el modpack. Para arrancar el servidor dedicado se apartaron tres JAR gráficos: Continuity, Oculus y Sodium Extras. No se cargó el mundo de producción ni se usó la EC2.

Forge 47.4.10 terminó de inicializarse y respondió con 69 canales: 32 cuyo predicado acepta que el cliente no tenga el canal y 37 que rechazan esa ausencia. De esos 37, OmniForge implementa el canal base de Forge para ordenar niveles de herramientas. Los otros 36 hacen que el cliente se detenga en el preflight, antes de iniciar sesión. La salida de memoria adjunta es solo de ese intento que no entró al mundo.

En el JSON de inventario, `required` conserva el nombre y valor original del campo de red: **true** corresponde a **acepta ausencia** en esta versión de Forge. Se verificó con el bytecode del JAR 47.4.10, no por el nombre del campo.

## Forge sin mods adicionales

Prueba TCP contra un servidor Java real con Forge 47.4.10. El servidor registró dos entradas, dos apariciones en `list` y dos salidas. Cada cliente permaneció conectado aproximadamente 32 segundos, confirmó la posición y respondió a dos keepalives. La medición mayor de las dos sesiones fue 121 368 KiB, unos 118,5 MiB de RSS del proceso Node. No es una medición de los mods de Confirmación ni del servicio en la EC2.

## Forge con Decursio Stages solamente

La prueba de integración arranca un servidor Forge nuevo en loopback con el JAR exacto de Decursio Stages 0.1.1b. El cliente entra con el adaptador experimental y consume tres sincronizaciones reales: sin etapas, etapa añadida por la consola local y etapa retirada. Esta prueba no incorpora el adaptador al perfil de Confirmación ni valida los otros canales del pack.

`tools/real-decursio.sh` permite repetir la prueba con Java 17, una instalación existente de Forge 47.4.10, una EULA aceptada para ese entorno de prueba y el JAR de Decursio. Fija el SHA-256 de ambos JAR y no permite seleccionar un host remoto.
