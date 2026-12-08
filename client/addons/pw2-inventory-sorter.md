# Inventory Sorter 23.0.11: detached serverbound reference (PW2 9.3.0)

**Not an admitted channel.** No live sort, scroll, slot lookup, Forge handshake declaration or HTTP/network request. No clientbound reply. The public JS surface is a reference *reader* for captured C2S packets: no outbound encoder/transport or policy hooks.

- Stock JAR: `inventorysorter-1.20.1-23.0.11.jar`, SHA-256 `987bfb57aaaad23189c9747cb7177b8b20208f5fa1f23a09e442ed7711136263`.
- `Network.<clinit>`: version literal `"1"` on both predicates; `inventorysorter:net` registers only `Network$ActionMessage`, SimpleChannel discriminator 1 (byte). The registration does **not** specify a NetworkDirection. The pinned Forge export in `evidence/fixtures/pw2-native-packets-1.tsv` independently agrees. Do not mislabel this as a registration-enforced direction.
- Actual direction: `KeyHandler.onInputEvent` (pre key/mouse press/scroll) invokes `Action.message(slot)` and `SimpleChannel.sendToServer`. The sole consumer `ServerHandler.onMessage` checks `Context.getSender()`; without a server player it returns false and does not initiate work. Otherwise the queued worker resolves `sender.containerMenu.getSlot(slotIndex)` before calling `Action.execute`. There is no stock S2C action, join trigger, or response.
- Actions by ordinal: 0 SORT, 1 ONEITEMIN, 2 ONEITEMOUT. Original body `toBytes` does `writeByte(action.ordinal())` followed by `writeInt(slotIndex)`; `fromBytes` indexes Action.values() by readByte, then readInt. The int is big-endian signed. Real native vectors include negative and large synthetic indices **as wire tests only**; they must never be sent to a real server.
- Stock semantics: rejects spectator, creative *inventory screen*, missing hovered slot, invalid slot/container, and blacklisted slot class. Requires a matching input binding, the action's enabled client config and membership of the **same slot object** in the current menu. `ContainerContext.validSlot` checks actual container and capacity or Forge SlotItemHandler; the blacklist consults both the exact runtime slot class and server config. The on-wire message carries **no menu ID or revision**. A client-provided slot number (or number below the latest item-count limit) does not prove the same menu is open or eligible. There is no automatic or manual network action in this module.
- To admit a compatible manual control: implement and attest a real noncreative open menu including its current typed slot layout and matching stock eligibility/blacklist/config; bind explicit user slot selection to that generation and invalidate on screen changes, disconnect or effective game mode change. Until this is established, keep detached; an idle handshake or counter alone is not proof of this subsystem.

Reproduce offline from the repository root (JDK 17, stock Forge 47.4.20, original JARs), without loading a world:

```sh
bash client/addons/pw2-inventory-sorter-fixture.sh /path/to/full /path/to/jdk/bin/java > /tmp/sorter-native.txt
diff -u client/addons/pw2-inventory-sorter.golden.txt /tmp/sorter-native.txt
node --test client/addons/pw2-inventory-sorter.test.js
```

The golden bodies are written, read and rewritten by the *original packet class*, not by matching test Java code. Registration/framing comes independently from the captured startup registry. For a bytecode audit use `javap -p -c` on the mod's Network, Network$ActionMessage, KeyHandler, Action, ContainerContext, InventorySorter and ServerHandler classes. The fixture never invokes any sort/transfer worker and requires no Forge server.
