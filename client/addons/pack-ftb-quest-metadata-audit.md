# FTB Quests 2001.4.22 metadata proof

Target: `ftb-quests-forge-2001.4.22.jar` SHA-256 `9ea9d159a78a2724cfe0457b024680fdb52a2126eff9cfa5280a30578f647a68`; FTB Library 2001.2.13; Forge 47.4.10, Minecraft 1.20.1.

Independent bytecode inspection confirms:

- **Chapter images:** five BE doubles, a UTF-8 icon string (FTB calls `Icon.toString()`), BE i32 color/alpha/order, VarInt-counted UTF hover lines, UTF click text, two booleans and a BE signed 64-bit quest dependency ID. The observer preserves the click string as data; it never opens URLs or renders icons.
- **Chapter links:** inherited quest-object fields, BE i64 target ID, BE f64 coordinates/size and UTF shape. Target references are retained exactly as 16 lowercase hex digits, so IDs above JavaScript's safe integer range are not truncated.
- **Weighted rewards:** inherited quest-object-base fields, table filename, BE f32 empty weight, signed VarInt loot size, flags, and a VarInt-counted list of negotiated reward type ID, original reward body, and BE f32 weight. The nested reward has no object ID long on wire. Flag 4 includes loot-crate metadata (UTF strings, BE i32 RGB, bool glow, signed VarInt passive/monster/boss weights); flag 8 includes one resource identifier. These are descriptive records, not claims/drops/actions.

The original Java `BaseQuestFile.writeNetDataFull` emitted the **1,007-byte** synthetic fixture, including a real `ChapterImage`, positive `0x7edcba9876543210` target/autofocus ID, weighted XP rewards, a loot crate, and a loot-table reference. The original Java reader consumed every byte and the original writer re-encoded it byte-for-byte. This JVM used only standalone SRG registry setup and four linkage-only client signatures for FTB's icon/toast class verification; no graphical operations, handlers, connection, world, or server. FTB packet and icon codecs are unmodified. A negative reference was discarded by the original Java lookup, so the fixture intentionally uses a valid positive signed long above 2^53.

The same integrated Node graph/leaf readers also consumed every byte of the authorized exact pack's private **370,985-byte** local capture, covering **16 chapters, 606 quests, 1,056 tasks, 861 rewards, and 4 groups**. It had no links, chapter images or weighted tables, so the separate Java fixture exercises branches absent from the actual capture. The private body is not included or logged.

Run `bash client/addons/pack-ftb-quest-metadata-fixture.sh /path/to/forge/libraries /path/to/prepared-pack/mods /path/to/java17/bin/java` to regenerate and compare the fixture. Run `node --test client/addons/pack-ftb-quest-metadata.test.js`; set `OMNI_FTB_QUEST_CAPTURE` only when the authorized exact-pack capture is available.
