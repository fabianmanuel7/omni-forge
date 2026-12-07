# PW2 9.3.0: detached registry and writer evidence

Scope: a disposable, exact stock Forge 47.4.20 server on loopback. The probe
extracts original bytes and registries from one boot. It does not attach a
player, send packets to a peer, fire mod gameplay handlers, negotiate a
production profile or grant any new network capability. No production or AWS
memory measurement is implied.

## LR Tactical

The observed mod is `lrtactical-forge-1.20.1-0.4.4.jar`, SHA-256
`0cde358e4828d5781ec4feb30f8a5b08efaea94a0b103670e4c766d6ce54ed1c`.
The complete custom registry has one resource name, `lrtactical:normal`;
the original registry, its synchronized snapshot, and `ModCustomTypes.NORMAL`
agree on the identity. The original asset manager supplies its existing
catalog to the registered packet writer. The observation retains type
references and hashes, not original asset contents or behavior. It does not
establish support for any other LR Tactical packet.

## Block entities

The observed Create mod is `create-1.20.1-6.0.8.jar`, SHA-256
`6fbb910c367dbce8e4fc7e5bf64b6edd4de980906ed00af8e47e4af843c0d9b0`.
The Forge snapshot and BuiltIn wire-facing view agree on all 667 IDs, names,
and object identities from the same boot, without any remaps. Four original
specimens verify the detached vanilla chest and Create item vault on both
`ClientboundBlockEntityDataPacket` and isolated chunk `BlockEntityInfo` rows.
Signed position is tested at (-19, -7, 42); the chunk row has local x/z
(13, 10) and signed y -7. The chest update tag is absent; the vault has
integer Size/Length of 1 and one strictly empty ForgeCaps compound. Nothing inserts a block entity into a world. These
are not full chunk packets or general-purpose NBT support, and do not show
that both writers are invoked automatically for a chest.

The compact recheck JSON records lengths, digests and regression totals.
To regenerate native captures with the approved local exact pack and JDK,
enable `OMNI_PW2_CAPTURE_REQUIREMENTS=1`, `OMNI_PW2_REGISTRY_FRAMES=1`,
`OMNI_PW2_LRT_MELEE=1`, and `OMNI_PW2_BLOCK_ENTITIES=1` for
`tools/real-pw2-post-login.sh`. Native codec tests use
`OMNI_PW2_LRT_MELEE_DIR` and `OMNI_PW2_BLOCK_ENTITY_DIR`. Ordered evidence
additionally requires the original stock command/mob/item/potion fixtures
from the same run.

For a single ordered recheck, enable the native probe switches
`OMNI_PW2_PHASE_PROOF`, `OMNI_PW2_FULL_COMMAND_TREE`, `OMNI_PW2_MOB_TYPES`
and `OMNI_PW2_ITEM_POTION` as well. Point
`OMNI_PW2_MELEE_BLOCK_SESSION_DIR`, `OMNI_PW2_LRT_MELEE_DIR` and
`OMNI_PW2_BLOCK_ENTITY_DIR` to the same `pw2-stock-post-frames` directory,
then run:

```sh
node --test client/addons/pw2-lrt-melee.test.js \
  client/pw2-block-entity-data.test.js client/pw2-melee-block-session.test.js
```

## Ordered replay result

Without the extra native evidence, the original in-memory queue refuses
`lrtactical:melee_type` at registry 6 without replying. With the bounded
native witnesses installed, the replay validates that registry, the full
block entity type table at 7 and the existing display context table at 8.
It then refuses `backpacked:augment_types` at registry 9 of 28 (13 entries;
311 bytes), without replying or entering PLAY. The packet check observed
three exact game resource indexes resolving to the sole registered object
within the 19-resource, three-group, 9,286-byte stock sync payload. The
wire payload itself is not included in the repository.

The replay checks the original stock witnesses before accepting each
additional snapshot. It owns copies of those witnesses and requires a
socketless lab client. Mismatched or missing snapshots, unexpected IDs,
malformed bytes, missing or nonempty capability markers, and a socket
attached late cause a refusal. The real profile, authentication, normal
channel advertising, and production remain unchanged.
