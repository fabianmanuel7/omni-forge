# PW2 9.3.0: passive TaCZ entity updates (stock, isolated PLAY fixture)

Target: stock server JAR `tacz-forge-1.20.1-1.2.0-hotfix.jar` SHA-256
`6b26506e73cfbc8ad56c39d4da09b9463dfa7e23b8b13389b80354e526548f5d`.
Separate from the asset sync and clock message families.

- Stock channel: `tacz:network@1.0.14`; signed entity ID (VarInt), count
  (VarInt), then unique server-assigned slot (VarInt) and its typed payload.
  `ServerMessageUpdateEntityData` is stock PLAY_TO_CLIENT discriminator 22.
- `DataEntry.write` gets each slot from `SyncedEntityData.getInternalId(key)`;
  `DataEntry.read` reverses the lookup, then dispatches to the specific
  serializer. The JS inspector uses the original nine-key, exact 400-byte
  TaCZ LOGIN mapping from **the same session**; no global or guessed slot order.
- `ModSyncedEntityData` and its original serializers define 3 signed i64s,
  2 IEEE binary32s, 2 booleans, 1 signed VarInt, and a reload-state tuple
  (signed fixed i32 enum ordinal 0..4, signed fixed i64 countdown). Maximum
  frame for this stock nine-key set: 67 bytes including the discriminator.
  We reject noncanonical integer/boolean encodings, repeated or unknown
  slots, trailing bytes, unknown enum ordinals and partial values.
- `SyncedEntityDataEvent.onPlayerJoinWorld` sends only when the server-side
  player's data holder exists and `gatherAll()` is nonempty. It is not proof
  that the frame ran for a real player. Stock's receive handler resolves
  an existing client entity and applies entries if available; it does not
  send a reply. The JS inspector only returns detached values. It installs
  no handler, changes no entity, and does not establish a connection.

For native reproduction, enable `OMNI_PW2_TACZ_DATA_NATIVE=1` alongside
`OMNI_PW2_PHASE_PROOF=1` in the stock fixture runner. The Java capture
checks the registered class, direction and codec, encodes/decodes/re-encodes
both synthetic messages through the original registered codec, and requires
exact bytes and full consumption. No entity, packets sent, or event dispatch.
Set `OMNI_PW2_TACZ_DATA_DIR` to the fixture output directory when running
`node --test client/addons/pw2-tacz-data.test.js` to compare those outputs with
the same-boot original mapping. Without that directory the native lane skips.

Verified on 2026-12-07 with a stock boot and its matching native LOGIN frame:
5 tests passed, 0 failed, 0 skipped. All nine nondefault mixed-type values and
a one-entry boolean subset matched, and every truncated full frame was rejected.
Full fixture: 67 bytes, SHA-256 `b0b9cb0ea0ce85ace9b16ed8651bcf3d4ecb4ea7eba5f29f1101c4bcfbb6f4fe`.
Subset fixture: 5 bytes, SHA-256 `8e3814d8e99402cbbd23269b929b9b258239e58cbaa99d99df873e40ec8c160a`.
