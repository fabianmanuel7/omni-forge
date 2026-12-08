# PW2 9.3.0: next admission work, ranked by what the stock pack proves

Reference: Forge 47.4.20, 303 original server JARs. Registry ID/name support and
mandatory-channel support are independent requirements. A session that reads
another pipelined snapshot is not a successful login: see the original stock
server's mod-list mismatch and zero joins in [the LR run](pw2-offline-lrt-recheck.json).
Nothing in this audit enables a channel, runs a player or measures in-world RAM.

## Which channels stock actually requires

In Forge 47.4.20, the field called `required` in packed STATUS is
**accepts absence**, not a mandatory-channel boolean. The stock universal
JAR's `NetworkRegistry.lambda$buildChannelVersionsForListPing$2` evaluates
`tryClientVersionOnServer(ABSENT.version())` and passes that result directly
to `ChannelData`. There is no polarity flip in the packed decoder. Both
[offline diagnostics](../tools/pw2-offline-entry.js) and
[STATUS inspection](../tools/prehistoric-status.js) count the rows whose flag
is **false**. The [native exporter](../tools/fixtures/pw2-post-login/Pw2ChannelInventory.java)
reports those as `rejected`. The native absence column is a second view of
the same Forge predicate, not a test of connection admission.

The exact local offline STATUS had 172 channels, of which 93 had false
and 79 had true. Its fingerprint matched the pinned inventory; comparison
with all native STATUS rows found zero version or absence differences.
Crafting on a Stick (1.0.0), Create Enchantment Industry (1), and Wither
Spawn Animation (1) each had false and appear in that run's core-only
readiness report. The three native-only `fml:*` channels are not in the
172 and are not counted among the 93.

## Channels

1. **Wither Spawn Animation** (`wither_spawn_animation:wither_spawn_animation@1`).
   This is the strongest nearby receive-side candidate: just one registered ID
   (0), no reply, and the stock writer/reader have covered both map flag values
   and the empty world packet. [Native audit](pw2-audit-native-receive-glitchcore-wither.md),
   [decoder](../client/addons/pw2-wither.js). The scoped live factory owns
   map/world state per session and clears it at disconnect; the independent
   proof-gated detached fixture remains separate.
   The stock offline candidate now counts 87 missing versus 88 before the
   Wither factory was enabled. That is a local STATUS coverage delta, not
   evidence that a Wither frame was received in PLAY or that Forge admitted
   the client.
2. **Better Archeology via SuperMartijn642 Config Lib.** The
   [native audit](pw2-audit-supermartijn.md) verifies its one clientbound
   PLAY message (ID 0), unique synchronized file and all 25 typed fields,
   including the registered writer on the exact pack and per-field original
   scalar round trips. The existing decoder keeps only a fingerprint.
   Preserve the typed snapshot as per-session state, apply it atomically and
   clear it on disconnect; refuse unknown keys, configurations and frame
   types. Keep detached fixture-only proof separate from installed receivers.
   Its native sender is on player login, so this is a useful post-handshake
   target even if it does not settle the earlier ModList check.
3. **Crafting on a Stick and Create Enchantment Industry**. These are the only
   *nonempty mandatory* registered SimpleChannels whose entire indexed table
   has explicit direction `PLAY_TO_SERVER` in this build. Do not infer this
   property for an unspecified direction. Stock JAR bytecode confirms:
   - `crafting_on_a_stick:main@1.0.0`: ID 0, `SBOpenCurios`; both constructor
     and writer consume/produce no body bytes.
   - `create_enchantment_industry:main@1`: ID 0 `EnchantingGuideEditPacket`
     writes a signed big-endian int and the Forge ItemStack; ID 1
     `BlazeEnchanterEditPacket` adds a packed BlockPos after the stack.
   Implement typed outbound codecs with original registered writer/reader
   tests, session-valid item registry/NBT and strict payload directions.
   Reject inbound messages on these channels; do not send UI actions on join
   or send them during verification. This is not proof of a working client.
4. **Forge tier sorting.** The [native audit](../client/addons/pw2-tier-sorting-audit.md)
   verified the sole clientbound ID 0 and same set of 24 names in distinct
   boot orders. Validate against that independently pinned name set and
   preserve only the current frame's order in the exact-pack session, then
   connect it to the actual tier-dependent consumers (or explicitly leave
   mining interactions unsupported). This matters for surviving PLAY:
   stock core already advertises v1.0, so replacing the vanilla-only
   projection with a pack-aware one should not decrease the missing count.
5. **Four zero-indexed server channels**. The [marker audit](pw2-audit-marker-channels.md)
   and [declaration recheck](pw2-marker-declarations-recheck.md) name all
   four and distinguish the separate nonempty Deep Aether channel. The exact
   original-client initialization plus listener/gatherer verification remains
   outstanding. An empty server index or a rejecting stub alone does not
   establish an installed client capability.
6. **Do not promote these partially implemented channels as-is.**
   [Comforts](pw2-comforts-native.md) has both receive codecs but the replica
   does not perform its local sleep/placement operations.
   [Framework login](pw2-audit-framework.md) lacks login ID 2 and real load
   hooks; [Framework play](pw2-audit-framework-play.md) separately requires
   entity tracking and challenge semantics. Do not count detached decodes
   as full capabilities.

To reproduce the absence/version comparison with a fresh, disposable
offline run's normalized `inventory.json`, from the repo root:

```sh
node - /path/to/lab/inventory.json <<'NODE'
const fs = require('node:fs')
const p = 'evidence/fixtures/pw2-native-'
const { parseInventory } = require('./tools/pw2-channel-inventory')
const { canonicalInventory, fingerprint } = require('./tools/prehistoric-status')
const native = parseInventory(fs.readFileSync(p + 'channels.tsv'),
  Buffer.concat([0, 1, 2, 3].map(i => fs.readFileSync(p + 'packets-' + i + '.tsv'))))
const status = JSON.parse(fs.readFileSync(process.argv[2]))
const mandatory = status.channels.filter(c => c.required === false)
const differences = status.channels.filter(c => {
  const row = native.get(c.name)
  return row?.nativeVersion !== c.version ||
    row?.absence !== (c.required ? 'accepted' : 'rejected')
})
console.log(fingerprint(canonicalInventory(status)),
  status.channels.length, mandatory.length, differences.length)
NODE
```

To reproduce the direction census:

```sh
cat evidence/fixtures/pw2-native-packets-{0,1,2,3}.tsv | awk -F '\t' '
  NR==FNR {if ($3=="rejected") req[$1]=1; next}
  $1 in req {n[$1]++; if ($5!="PLAY_TO_SERVER") other[$1]=1}
  END {for (k in n) if (!other[k]) print k, n[k]}' \
  evidence/fixtures/pw2-native-channels.tsv - | sort
```

Inspect the named classes with Java 17 `javap -p -c -classpath <jar> <class>`
and match their qualified names in the committed packet shards. SHA-256:
`crafting-on-a-stick-1.20.1-1.1.5.jar`
`b66dada0efff8ce5e89ecf84fdeb7b38ef4d72f23fb89644dec7065690858eac`;
`create_enchantment_industry-1.4.1-for-create-6.0.8.jar`
`7f7889ba19518e16221b410ae4e1e9fba4c4ee1acaae85c5a3c4b866c97e6198`.

## Three immediately verifiable registry name sets

An independent read of the **stock test world's** `level.dat` at
`fml.Registries[registry]` found the following. All three have zero
aliases, overrides and blocked IDs. Each full-row digest matches the
corresponding entry of [the Java exporter](pw2-registry-recheck.json).
These are identities, not behavior; use only wire IDs from this session.

| Registry | Count | Names-only SHA-256 | Full TSV row SHA-256 |
| --- | ---: | --- | --- |
| `backpacked:augment_types` | 13 | `d27cc854a9cb6d33085a4af3f152cbe052b1e40a3b6a3a500cc1636301160d0a` | `436ac577c9a9b921a66720f8cee4f51add6d748d8fc0a02fc35d3d7deb295d2b` |
| `twilightforest:enforcement` | 5 | `16ba5174709853fb92f0d142a80dfcea97d9b3da1ff3bc2c5b097e80131d6b60` | `56a27f254e831990bc413dc867af32b376138bc4329767aec6f4dc654b5131d9` |
| `ae2:keytypes` | 2 | `8aa2cf48dfb45838d8baa709f4a9f3acb3b5a839fe4882e2af88dcda244b0f7e` | `0b02fea2aa2be7b8a1404cb788da0809d6bdc656db0515094faeb4f33e120f52` |

To reproduce, decode the lab file as gzip/NBT and select the `ids` list
of compounds (`K`: resource name, `V`: numeric ID) for each registry.
For the first digest, sort the ASCII strings `K + LF` and hash their
concatenation. For the second, sort the **entire lines bytewise**
`registry + TAB + decimal(V) + TAB + K + LF`, concatenate and hash.
Sorting by numeric ID instead is not equivalent for multi-digit IDs.
