# Ponder 1.0.91 (Forge 1.20.1)

The audited archive is `META-INF/jarjar/Ponder-Forge-1.20.1-1.0.91.jar` inside the pack's Create 6.0.8 JAR. Embedded SHA-256: `86e6b64372aba6d9c56f2c35725ea26d8febf2c75eed9950566e7f2849443b34`.

`ForgePonderNetwork.register` registers exactly three messages on `ponder:main@1`:

| VarInt discriminator | Direction | Wire properties |
| --- | --- | --- |
| 0 | Client → server | Config write; not implemented or sent by this receiver |
| 1 | Server → client | Vanilla length-prefixed UTF action followed by UTF value |
| 2 | Server → client | Vanilla length-prefixed UTF config path followed by UTF value |

The receiver models observable Ponder GUI intent and Ponder client config in memory. It records the diagnostic `test` message, config screen targets, Ponder index/tags/scene requests, and reload generation; it does not instantiate or render screens. It supports the four configured Ponder client properties audited from `CClient`, not arbitrary foreign mod paths. No disk or game-server mutation is performed. No outgoing configuration message or action acknowledgement is required or generated. Unknown and malformed inputs reject; a fresh adapter factory is needed for each new session.

Create 6.0.8 registers nine additional UI/debug/camera action names into Catnip's shared action table. An explicit `includeCreateActions` option allows modeling the audited extension effects as headless presentation state, not as a Create renderer. Those nine effects are unit-tested; their delivery was not verified on the full pack. The standalone harness intentionally does not enable them. The only Ponder-specific command parameter schema is `ponder:config_path`; the exact Forge singleton argument metadata adds zero bytes to a command tree node. The standalone installer has its own command registry, while the exported fresh type map is suitable for the parent project's combined registry.

## Reproduce (loopback only)

Extract the exact embedded JAR from a legally obtained copy of Create 6.0.8, then run:

```sh
node --test client/addons/ponder.test.js
bash client/addons/ponder-fixture.sh /path/to/forge/libraries /path/to/java17 \
  /path/to/jdk/bin/java /path/to/accepted-local-eula.txt /path/to/extracted-ponder.jar
```

The fixture creates a disposable dedicated Forge 47.4.10 instance bound to loopback. A temporary local test mod uses Ponder's actual Forge channel and serializers to send five known packets to the locally joined client. In the verification run the Java log showed a real join and clean leave; the headless client got a teleport, a keepalive, and all five ordered semantic effects before successful exit at 26 seconds. Peak Node RSS was 123056 KiB (~120 MiB), measured only for this isolated control.

This does not enable Ponder in the main CLI and does not demonstrate that Confirmación's full pack connects or fits in the target EC2.
