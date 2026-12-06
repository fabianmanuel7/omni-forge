# OmniForge: cliente ligero para Forge 1.20.1

Prototipo de cliente sin interfaz gráfica para Minecraft Java 1.20.1 / Forge FML3. No es un reemplazo completo de Mineflayer ni un cliente compatible con todos los modpacks. No instala ni sustituye el bot de Navidad.

## Instalar y probar

Requiere Node.js 22 o posterior y npm. Los dos paquetes de protocolo están fijados en `client/package-lock.json` a revisiones específicas de [Forge #51](https://github.com/PrismarineJS/node-minecraft-protocol-forge/pull/51) y [protocolo #1528](https://github.com/PrismarineJS/node-minecraft-protocol/pull/1528). El instalador de dependencias necesita Internet.

```sh
(cd client && npm ci --ignore-scripts)
(cd tests && npm ci --ignore-scripts && npm test)
node --test tools/*.test.js
```

Para ejecutar contra una copia de pruebas que ya esté arrancada en la misma máquina:

```sh
node client/cli.js --host 127.0.0.1 --port 25572 --username LocalBot --local-test --duration 40 --require-keepalive
node tools/local-inventory.js 25573
node tests/bench-loopback.js 25572 65 forge
```

`--local-test` solo acepta IP de loopback literal. Fuera de ese modo, el cliente utiliza la autenticación estándar de Microsoft; no hace excepciones por nombre y no requiere alterar la lista blanca. El primer acceso debe hacerse en una terminal interactiva. No incluyas registros de autenticación ni el directorio de sesión al compartir el código. Los perfiles de extensiones no anuncian capacidades por sí solos: requieren código local que implemente cada canal.

Los eventos de salida van por etapas e indican qué se verificó. Un ping no es un ingreso. Las pruebas sintéticas validan el transporte y el rechazo explícito; no sustituyen una conexión real a Forge con el pack. El medidor local da el pico RSS del proceso Node, no un máximo del servicio completo ni una medición en AWS.

## Herramientas separadas

- `tools/status-inventory.js` lee inventarios compactos sin anunciarlos como capacidades. En Forge 47.4.10 el campo de red `required` vale true si el servidor acepta que ese canal esté ausente. La negociación sigue siendo la comprobación definitiva.
- `tools/mod-payloads.js` decodifica dos mensajes concretos: la lista de etapas en Decursio Stages 0.1.1b y una actualización de datos en Tetra 6.17.0 (mUtil 6.3.0). Son decodificadores con pruebas sintéticas, no implementaciones completas de esos mods ni capacidades anunciadas por el cliente.

No activar como servicio en producción hasta confirmar una entrada real, permanencia, reconexión y medición de memoria con el pack y una sesión autenticada.

`tools/prepare-local-pack.py` prepara otra copia de servidor en una carpeta nueva usando tus dos ZIP y una instalación existente de Forge 47.4.10. Valida los 118 pares de identificadores y registra SHA-256 de los JAR antes de separar los tres mods gráficos. Nunca se conecta a la EC2.

## Perfil experimental del modpack exacto

Las tablas de solo lectura necesarias para ejecutar la prueba están en
`evidence/fixtures`. Contra la copia preparada de Forge y Java 17:

```sh
OMNI_BLOCK_STATE_ATLAS="$PWD/evidence/fixtures/block-state-runs.json" \
  bash tools/real-exact-pack.sh /ruta/copia-local /ruta/java17/bin/java 25573 mixed
```

No se necesita exponer el puerto: el script exige que el servidor esté enlazado
a `127.0.0.1`. Si los canales obligatorios están instalados, exige dos sesiones
estrictas independientes, cada una con confirmación de posición y keepalives.
La comprobación del inventario o su negociación no equivale a entrar al mundo.
Consulta `evidence/tercera-ronda` para los resultados comprobados con el pack.

## Prehistoric World 2 9.3.0

Hay un [diagnóstico de compatibilidad](docs/PREHISTORIC-WORLD-2.md) que compara
el inventario Forge con la copia oficial de referencia. No sustituye el cliente
oficial ni acredita que OmniForge pueda entrar a este pack.
