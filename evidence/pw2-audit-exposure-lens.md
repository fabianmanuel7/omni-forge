# PW2 9.3.0: Exposure lens data-pack registry

- Exposure 1.9.24 JAR SHA-256:
  `0cdead21f9a70517ada89eb4cdcdd25d96ce7666afadf45b84e8180109a556a3`.
- One stock definition occurs in the 303 JARs:
  `data/exposure/exposure/lens/spyglass.json`, with a spyglass item predicate
  and a focal range of 55–200.
- The registry entry is independent of the required PLAY channel
  `exposure:packets`. This adapter does not advertise or implement that channel.

The reader only accepts the verified stock shape. It uses the runtime numeric
ID, not an assumed local ID. It checks the type, entry count, item predicate,
and ordered focal range and keeps only a typed one-entry map. Unsupported
predicates, keys, extra entries and range shapes fail closed rather than
being interpreted as a default. No graphics, item action, world state, or
connection is required.

The optional Java probe constructs the same network registry codec used for
the vanilla play-login packet, then writes only selected registries from its
NBT output. It does not create a player or serialise any user state. Run
only on the exact stock pack in the guarded disposable loopback fixture:

```sh
RUN=$(OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_EXPOSURE_LENS=1 \
  bash tools/real-pw2-post-login.sh /ruta/pack /ruta/jdk17 /ruta/eula.txt /ruta/resultados)
OMNI_PW2_DATAPACK_FRAMES="$RUN/pw2-stock-post-frames" \
  node --test tests/pw2-datapack-writer.integration.test.js
```

## Exact writer results

The stock lab boot produced 184 bytes of NBT with SHA-256
`54d148a3cc47ae7d46afb59710bc4e293ab8bfa5e93f00679c434af9c7d8047a`.
It projected one ID (0 in this boot), `exposure:spyglass`. The reader does
not pin this numeric ID. The same network writer produced the following
samples, and the existing candidate decoders parsed every row:

| Registry | Rows | SHA-256 |
| --- | ---: | --- |
| `create:potato_projectile/type` | 35 | `0c0e77c1127d332ebccbd80ad72ae2c87b007da5a32873dfa3332c8734f93722` |
| `moonlight:soft_fluids` | 137 | `0359e115421a06c90c86f3aa30ed80c29590e57f7a75a2dcb5529d1cf7344a47` |
| `moonlight:map_markers` | 35 | `5d12903e72979ce5ad6f90835408d2cc20c072d3c173818dcea14dad70a5b276` |

The original lab stopped cleanly with no players and no login. Proof of
these registry readers is not proof of their associated PLAY channels.
