# PW2 9.3.0: capacidades solo de login y dos tipos de argumentos

## Fases verificadas

Se añade una opción explícita de laboratorio para `tacz:handshake@1.0.14`
y `tacztweaks:handshake@2.15`. No aparece en ningún perfil por defecto.
Solo admite las fábricas locales auditadas y manifiestos que coincidan; no
crea handlers de PLAY para esos canales. El inventario no les da permiso
para anunciar una versión hasta pasar la fase correspondiente de login.

- **TaCZ**: el mensaje original entrante ID 2 trae nueve mapeos. La respuesta
  original ID 1 sale solo después de validar e instalar los mapeos. Son roles
  del intercambio observado: su constructor Forge no declara una dirección
  explícita para ambos mensajes.
- **TaCZ Tweaks**: el escritor original genera un mensaje de configuración
  login ID 0 con `noResponse()`. Se valida y se guarda la configuración en
  la sesión, sin generar respuesta.
- **Fuera de alcance**: Framework registra un mensaje de datos de login todavía
  no implementado; Backpacked comparte canal entre login y PLAY. Ninguno se
  añade como capacidad solo de login. Los canales de juego de TaCZ siguen
  teniendo sus propios requisitos.

Un replay en memoria de los frames nativos comprueba que el cliente responde
solo al mensaje que lo requiere y que el ModList nativo sigue bloqueado
por los requisitos de datapack del perfil incompleto. No se abre una sesión.

## Argumentos de comandos

VanillaBackport 1.2.2 registra `minecraft:team_color` y
`minecraft:hex_color` con `SingletonArgumentInfo`. Los dos cuerpos del
argumento son de cero bytes, no los nodos que los contienen. El escritor
original genera un árbol con ambos tipos, cada uno seguido por un entero
Brigadier acotado de nueve bytes. El lector usa el ID numérico registrado
en el laboratorio y verifica que los enteros se mantengan alineados.
No hay un comodín para otros tipos, ni se instala el candidato en el perfil PW2.

```sh
RUN=$(OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_PHASE_PROOF=1 OMNI_PW2_REGISTRY_FRAMES=1 \
  bash tools/real-pw2-post-login.sh /ruta/pack /ruta/jdk17 /ruta/eula.txt /ruta/resultados)
FRAMES="$RUN/pw2-stock-post-frames"
OMNI_PW2_PHASE_FRAMES="$FRAMES" OMNI_PW2_POST_LOGIN_FRAME_DIR="$FRAMES" \
  node --test tests/pw2-phase-writer.integration.test.js client/addons/pw2-command-arguments.test.js
```

El laboratorio arranca en loopback con autenticación y whitelist; no hay
jugadores, credenciales, acceso a un servidor real ni medición de RAM en juego.

[Huellas de los frames originales, IDs de esta sesión y resultados](pw2-login-only-and-commands-recheck.json).
Los IDs de comandos se cotejaron con el snapshot Forge del mismo arranque.
El lector recompuso byte por byte el árbol original de 88 bytes; el replay
guardado también se ejecuta sin arrancar el pack. **470 pruebas pasaron,
27 se omitieron y no hubo fallos.**
