# Pinned TetraWear channel audit (Forge 1.20.1 / 47.4.10)

- `tetrawear-1.20.1-1.0.0.jar`: `5d85e73ac10573d2454bece84cfaf418a00d72e6a9ea9700b49e3ed23f237dd0`.
- `mutil-1.20.1-6.3.0.jar`: `a027af93336e820e95072f3d9d913497e3883f7fa487f1381e42023fcd2ec3c8`.
- The mod initializes a dedicated mUtil `PacketHandler("tetrawear", "main", "1")`.
  mUtil's `registerPacket` assigns each ID from the size of its initially empty
  packet list, then calls Forge's `SimpleChannel.messageBuilder`. The channel
  is not Tetra's separate `tetra:main`. Constructor `Dodge.init` registers the
  first packet; `EnergyAttackEffect.init` is empty. Common setup then registers
  the other three in their listed order. No login registration.

| ID | Actual wire direction | Packet and body |
| -- | -- | -- |
| 0 | C2S | DodgePacket, one signed byte direction index. Original source: client DodgeKeyHandler. |
| 1 | S2C | UpdateTetraWearDataPacket, mUtil's AbstractUpdateDataPacket: UTF-8 string directory, BE i32 row count, then resource location and UTF-8 JSON string per row. Original source: TetraWearData sending to players on join or reload. |
| 2 | S2C | SyncEnergyPacket, BE f64 current, BE i32 cooldown, boolean exhausted. Original source: PlayerEnergy.syncToClient sending to a ServerPlayer. |
| 3 | C2S | MissedSwingDrainEnergyPacket, boolean onlyCooldown. Original source: client input handler EnergyAttackEffect.onClickInput. |

The pinned mod declares a single named data store `stealth_effects` with array
value type and replaces it on each update. The passive receiver keeps the
latest immutable JSON arrays (without implementing entity/effect predicates)
and the latest finite energy observation. The receiver retains only one
snapshot and one energy state, with 1 MiB input and additional row, string,
depth, and JSON size limits. It does not send dodge/drain messages, simulate
energy changes, render UI, or confirm full modpack login.

`pack-tetrawear-encoder.java` produced the three fixture frames by invoking the
real pinned Java `toBytes` methods: empty datastore, nonempty datastore, and
nontrivial energy fields. The one-byte prefix was manually set from the
audited registration order; no server, client connection or socket was
started. The nonempty JSON effect represents a codec fixture, not a pack
registry claim. `node --test client/addons/pack-tetrawear.test.js`: 3 passed.
