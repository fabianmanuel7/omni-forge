# Adaptadores experimentales en pruebas

`decursio-stages.js` implementa el lado cliente de Decursio Stages para una
sesión pasiva, únicamente para el JAR 1.20.1-0.1.1b registrado por su hash en
el código. Verifica y aplica instantáneas de etapas, y modela la solicitud
de la pantalla de restricciones sin interacción. No envía el paquete
`SaveRestrictionMessage`, ni abre o cierra un inventario en el servidor.

La CLI principal no ofrece este canal. `decursio-local.js` es un control
separado que permite únicamente loopback y el conjunto de mods de prueba, con
un lanzador que comprueba el JAR. La prueba requiere a Decursio enviando las
etapas desde el servidor y una sesión con keepalive, no solo una respuesta
del handshake. Si se suministra una etapa esperada, verifica que la etapa
no esté en la primera instantánea, aparezca y después desaparezca.
