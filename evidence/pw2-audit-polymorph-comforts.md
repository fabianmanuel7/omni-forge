# Prehistoric World 2 9.3.0: Comforts and Polymorph channel audit

The pinned Forge 47.4.20 status fixture lists both `comforts:main@1` and
`polymorph:main@1` as required. This audit checks codecs, **not** a player login.
No channels are auto-enabled or announced by any existing profile because of
these results.

| Mod JAR | SHA-256 | Evidence |
| --- | --- | --- |
| Comforts 6.4.0+1.20.1 | `56398103e0e3821c98f21a5b556d57deb0686b9f50868b4278ecb73cc9d2f42c` | Byte-identical to the existing adapter's reference JAR; both original encoders produce identical test byte streams on the PW2 libraries. |
| Polymorph 0.49.11+1.20.1 | `cb633f3a3220ccfd00efbb57fb37bf7be44b5266195103af26add462fa71d86a` | Distinct from the existing 0.49.10 reference. Verified same IDs/directions, compatible payloads in bytecode, and eight exact-JAR encoder vectors. |

- **Comforts:** `ComfortsForgeNetwork.setup` registers ID 0 (i32 entity ID +
  BlockPos) and ID 1 (entity ID, enum hand, three float32 hit coordinates,
  enum direction, BlockPos, boolean). The headless adapter preserves
  observations without sending actions or changing authoritative game state.
  The separate `spectrelib:main@1` channel is optional in this exact fixture
  and remains outside this audit.
- **Polymorph:** `PolymorphForgeNetwork.setup` and its two helpers still assign
  0–3 to recipe list, highlight, player list and block recipe sync; 4–7 are
  explicit menu requests. The nonempty encoders still write i32 count,
  (resource location, Forge ItemStack) rows and an optional trailing resource
  location, without a presence bit. This branch was verified in exact JAR
  bytecode, but original **nonempty** list encoder vectors in the test suite
  remain from 0.49.10. Producing those exact 0.49.11 vectors with registered
  items requires a real mod runtime; the offline fixture checks empty list
  forms and the other six IDs. Do not replace the old profile's pinned
  version or treat the shared recipe decoder as a PW2 item-ID registry.
- Forge 47.4.20 `IndexedMessageCodec` reads an unsigned byte and writes a byte
  discriminator; the fixture supplies this audited prefix and calls the
  original mod payload encoders directly. It does not run a game server,
  connect over the network, dispatch packets, or test side effects.
- A proper PW2 profile must still bind these exact implementations and
  verify the actual clientbound stream and registry context in an
  authenticated isolated session. The Polymorph decoder's item usage
  remains read-only and its menu actions are never inferred from receive.

Reproduce without launching Minecraft:

```sh
bash client/addons/pw2-polymorph-comforts-fixture.sh /absolute/installed/PW2 /absolute/java17 > /tmp/pw2-polymorph-comforts.txt
diff -u client/addons/pw2-polymorph-comforts-golden.txt /tmp/pw2-polymorph-comforts.txt
OMNI_PW2_POLYMORPH_COMFORTS_GOLDEN=/tmp/pw2-polymorph-comforts.txt \
  node --test client/addons/{comforts,pack-polymorph,pw2-polymorph-comforts}.test.js
```
