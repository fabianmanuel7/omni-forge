# GeckoLib 4.8.4, Forge 1.20.1: receive observation

Exact JAR SHA-256 `c04abba4fd354dd8c0e8a732f1f05f4dca893d2e1d962b2ab128bbd411478747`.
`geckolib:main@1` uses fifteen Forge SimpleChannel discriminator bytes.
Registration does not explicitly enforce a direction. The receive handlers
use client player/world, or dispatch client animation interfaces on a
singleton, entity, or block entity. No client-to-server message is implemented.

| IDs | Target | Body |
| --- | --- | --- |
| 0, 1, 2 | Singleton UTF name and signed VarLong instance | Data ticket, trigger, stop trigger |
| 3, 4, 5 | Entity signed VarInt ID; replaced Boolean only on trigger/stop | Data ticket, trigger, stop trigger |
| 6, 7, 8 | Block entity packed BlockPos | Data ticket, trigger, stop trigger |
| 9, 10 | Singleton | Stateless stage list, stateless stop name |
| 11, 12 | Entity ID + replaced Boolean | Stateless stage list, stateless stop name |
| 13, 14 | Block entity | Stateless stage list, stateless stop name |

Trigger/stop bodies carry controller and animation strings (including
potential empty selectors; the exact Java handler interprets those differently
depending on family and target). A stage list is VarInt-counted; each stage
has name, loop ID, and signed VarInt additional ticks. Exact built-in loop
IDs are `play_once`/`false`, `loop`/`true`, and `hold_on_last_frame`.
Unregistered loop IDs and custom data tickets fail closed.

The seven built-in serializable IDs are `geckolib:anim_state` (VarInt),
`geckolib:anim` (UTF), `geckolib:use_ticks` (VarInt), `geckolib:active`,
`geckolib:open`, `geckolib:closed` (Boolean), and `geckolib:direction`
(direction enum as UTF). Exact Java proof confirms the direction writer emits
lowercase via `Direction.toString()` and its own enum decoder rejects that
via case-sensitive `Enum.valueOf`; the observer keeps the actual wire value.
A direct class-file reference scan of the staged mod JARs did not find external
references to the serializable ticket class or exact loop registration
descriptor. This does not guarantee there are no dynamically loaded tickets.

`createPackGeckoLibObserver()` keeps bounded immutable *observations*, not an
active animation timeline. It remembers the latest value for each target
and ticket, the last trigger request per target and controller, and the last
stateless request per target. No animation is applied, no model or entity is
synthesized, and no response is sent. Reset the observer on world/session
changes to avoid cross-world entity IDs or positions. Unknown or malformed
packets never mutate the state. The profile does not install or advertise the
channel automatically; full-pack login and active controller behavior are
unverified.

`pack-geckolib-encoder.java` called all fifteen packet writers in the exact
JAR on Java 17 with the 1.20.1 Forge server classpath. No server world, socket or
account. Its 19 output packets are stored in `pack-geckolib-writers.hex` (SHA-256
`f6522a7d61e60521f919a893b2c46e5182d6d0ec11dbf5a9f27bd162f9358b53`).
Run `node --test client/addons/pack-geckolib.test.js` from the project root.
`OMNI_GECKOLIB_WRITERS` can point the test to a fresh Java output file.
