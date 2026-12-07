# PW2 9.3.0: four required channels with no observed message IDs

This is a read-only audit of the stock dedicated server pack and Forge
47.4.20. The captured channel table records all four as version `1`,
`rejected` when absent, `simple`, with zero observed indexed message IDs.
The bytecode reviewed is consistent with declaration-only use in this
install. None of these observations makes a required channel optional,
activates it in OmniForge, or verifies a player joining.

| Channel | Stock JAR | JAR SHA-256 | Field owner |
|---|---|---|---|
| `deep_aether:deep_aether` | `deep_aether-1.20.1-1.1.7.jar` | `ab6bce474afa41edb53299d6ccbba6af22b881b7a7eab4988124ba6b6eff7feb` | `teamrazor.deepaether.DeepAether` |
| `farmers_structures:farmers_structures` | `FarmersStructures-1.0.4-1.20.jar` | `f2b928394535398a609ec91858fbc63d2233fa957db83fda3372eefa645d02df` | `net.mcreator.farmersstructures.FarmersStructuresMod` |
| `feur_extension_fossil:feur_extension_fossil` | `feur_extension_fossil-1.20.1-forge.jar` | `2a4b925b6aa728ec435a46461642a335db72de03302d0c07774fe21060f9f9c1` | `net.mcreator.feurextensionfossil.FeurExtensionFossilMod` |
| `underwater_village:underwater_village` | `underwater_village-1.0.2-forge-1.20.1.jar` | `3758309bb686160f6bcd52615f92bac6668631718e39dc5f12e189eba47d629a` | `underwatervillage.UnderwaterVillageMod` |

## Registration and callers

- For the three single-class JARs (Farmers Structures, Feur Extension
  Fossil and Underwater Village), the owner class initializer calls
  `NetworkRegistry.newSimpleChannel` at bytecode offset 38 using the
  mod ID as both namespace and path, with exact-version predicates on
  both sides, and stores the result in `PACKET_HANDLER`. The only indexed
  registration instruction is the `SimpleChannel.registerMessage` call at
  offset 10 in the public `addNetworkMessage` helper. That helper is not
  called by the owner or by any installed class or script using a direct
  reference. The owner also registers its normal Forge event listener:
  the observed listener drains a server tick work queue and does not
  use the network instance. There is no channel payload sender, gather
  call or alternate channel event listener in those classes.
- Deep Aether's `DeepAether.<clinit>` calls `newSimpleChannel` at offset
  114, then stores the empty `deep_aether:deep_aether` instance in
  `PACKET_HANDLER`. No other class was found reading this field or attaching
  a handler to that instance. The separate `DAPacketHandler.INSTANCE`
  creates `deep_aether:main`, and `DeepAether.commonSetup` calls
  `DAPacketHandler.register()` at offset 0. The stock inventory lists
  `deep_aether:main` IDs 0 (`DAPlayerSyncPacket`) and 1
  (`DAMoasyncPacket`); this second channel is **not** declaration-only.
- Forge's `newSimpleChannel` invokes the constructor without a
  registry-change consumer. The constructor creates an empty
  `loginPackets` list and installs its standard network and gather
  listeners. The gather listener iterates that list; `MessageBuilder.add`
  registers an index before optionally adding a login generator. Stock
  Connectivity's direct `SimpleChannel` mixin adds observations at the
  return of `toBuffer` and `toVanillaPacket`, not registrations or gatherers.
  This is bytecode evidence, not a live inventory of listener instances.

## Reproduce and interpret

Using Java 17 and the exact installed mod JARs (verify SHA-256 above),
run `javap -c -p -classpath "$jar" "$field_owner"` on each owner. For
Deep Aether also inspect `teamrazor.deepaether.networking.DAPacketHandler`.
Compare to [the stock channel list](fixtures/pw2-native-channels.tsv)
and [the indexed packet shard](fixtures/pw2-native-packets-1.tsv). In the
Forge universal JAR (SHA-256
`3b203ea6105326b8a6d7bea8327c2793dbffbaa8e574c9c6626fe6d787591874`),
inspect `net.minecraftforge.network.NetworkRegistry`,
`net.minecraftforge.network.simple.SimpleChannel` and
`net.minecraftforge.network.simple.SimpleChannel$MessageBuilder`.
For the Connectivity observation, inspect
`com.connectivity.mixin.SimpleChannelMixin` in
`connectivity-1.20.1-7.7.jar`.

The static scan recursively read **303 top-level and 279 nested JARs**:
111,631 class entries and 153,768 script/JSON/config entries, including
client-side entries present in those JARs. It also checked installed
`kubejs`, `defaultconfigs`, `config` and `scripts` files where present.
Search raw class and script bytes for the dotted and JVM-internal class
names in the table together with `PACKET_HANDLER` or
`addNetworkMessage`, and search for each literal qualified channel ID.
Only the field owner classes contained the relevant field/helper
references; there were no literal qualified-channel hits outside the
captured tables. The IDs are assembled from separate namespace/path
strings within the owners. A second search on owner names alone found no
references in another mod archive. Inspect instructions in any hits to
distinguish definitions from use.

These are strong candidates for no per-channel payload work, within the
pinned server build. A separate official client distribution/runtime,
computed reflection, or generic runtime transformers are not ruled out
by a string scan. A follow-up can compare the real listener types,
`loginPackets` and `registryChangeConsumer` in the exact Forge startup
and confirm official client-side channel initialization without invoking
game message handlers. No client was started or connected for this audit.
