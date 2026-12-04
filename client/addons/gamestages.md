# GameStages con Bookshelf, control aislado

El adaptador solo maneja el protocolo observado de **GameStages 15.0.2**
con **Bookshelf 20.2.15**, ambos para Minecraft Java 1.20.1. La verificación
del entorno de prueba fija los JAR por SHA-256:

- GameStages: `a52c0afa9cefba434c43f884abba717f4fac73cc0c9472514cd8ada3f32f5e6f`
- Bookshelf: `7980d4a0beed1dcd2c283cf65f3c93f6b0085833f3ac490014979c95f1dfaf67`

`gamestages:main@9` contiene un mensaje iniciado solo por el servidor. La
instantánea de etapas reemplaza el estado anterior y nunca envía mensajes de
etapas al servidor. Bookshelf no registra un canal independiente en esta
configuración. Sus tipos de argumentos y dos formatos de recetas se
instalan únicamente en el cliente del control explícito.

Para probarlo, inicia una copia de Forge 47.4.10 en loopback con esos dos JAR
y un mundo vacío. En el directorio `client` ejecuta:

```sh
node --test addons/gamestages.test.js
node addons/gamestages-local.js 25584 25 omni_fixture
```

Cuando aparezca la primera instantánea, usa la consola del servidor local
para ejecutar `gamestage add GameStagesLocal omni_fixture` y, al aparecer la
segunda, `gamestage remove GameStagesLocal omni_fixture`. El bot no requiere
permisos de operador. La prueba exige la transición ausente → presente →
ausente, un keepalive y que la sesión complete su ventana. No activa la
compatibilidad de producción ni representa una prueba del modpack completo.

`gamestages-fixture.sh LIBRARIES JAVA EULA GAMESTAGES_JAR BOOKSHELF_JAR [PORT]`
automatiza ese control en un mundo temporal e incluye dos recetas Bookshelf con
valores distintos. En la ejecución real, ambos formatos se decodificaron,
el bot recibió 3 instantáneas, confirmó su posición, recibió 1 keepalive y
cerró después de 27 segundos. Pico observado: 120 948 KiB de RSS del proceso
Node (~118 MiB), no una medición de la EC2 ni del modpack completo.
