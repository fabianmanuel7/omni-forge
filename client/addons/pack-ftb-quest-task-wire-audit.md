# Exact FTB Quests leaf network schemas

Verified local JARs: FTB Quests Forge 2001.4.22
(`9ea9d159a78a2724cfe0457b024680fdb52a2126eff9cfa5280a30578f647a68`),
FTB Library Forge 2001.2.13
(`41810281b65336265cae2c88412022d02f2f0a3f28c66a06173d86f98acf14a7`),
and Decursio Stages Forge 0.1.1b
(`de775b4670091b23cec6f94c39ebd303c5351ee4595368cad38bec7a918df73b`).
The scoped leaf adapter reads full `writeNetData` bodies but not object IDs
or types from the graph directory, which is a separate reader.

- Task inheritance: shared QuestObject (not QuestObjectBase) plus optional
  task boolean. All configured subclasses are typed: item (793),
  advancement (168), checkmark (39), kill (17), stat (15), structure (13),
  biome (10), location (1), totaling 1,056.
- Reward inheritance: shared QuestObjectBase plus two NameMap VarInts
  (Tristate and RewardAutoClaim) and two booleans. All configured types are
  typed: XP (606), item (119), command (68), GameStages (34) and Decursio
  Stages (34), totaling 861. Decursio's registration uses
  `FTBQuestsAPI.rl("decursiostage")`, so its graph type is
  `ftbquests:decursiostage`; not `decursio_stages:decursiostage`.
- Both native stage **task** bodies also have verified layouts but were
  not encountered in the exact quest graph. Their observed network proof
  is not claimed.
- `FTBQuestsNetHandlerImpl.writeItemType` differs from a vanilla
  ItemStack: signed VarInt -1 denotes empty; otherwise the VarInt item ID
  precedes independently nullable vanilla compound NBT for the item tag
  and additional ForgeCaps. VarLongs are decoded as signed int64 decimal
  strings to retain precision in JSON.
- The adapter never claims a reward, executes a command, changes a stage,
  sends any payload, or acts on configuration. Unsupported registered
  types fail explicitly if encountered.

The independent fixture run passed all local unit tests plus exact parsing
of the original 370,985-byte native Forge graph (606 quests, 1,056 tasks,
861 rewards), cross-checked against all 16 local SNBT chapters. The native
capture contains quest data and is not included; it is read only during
the optional test below. The first two tests use small synthetic byte
sequences for signed, nullable and malformed edge cases.

```sh
node --test client/addons/pack-ftb-quest-task-wire.test.js
OMNI_FTB_QUEST_GRAPH_NATIVE=/path/to/local/native-body.bin \
  node --test client/addons/pack-ftb-quest-task-wire.test.js
```
