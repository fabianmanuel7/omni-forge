# CEI: distinguish an originating menu from an edit request

The PW2 CEI 1.4.1 bytecode (JAR digest in [the edit reference](pw2-cei-edit-codec.md)) shows that both registered serverbound messages are produced on closing the same screen, not on initial login. Neither a registry name nor a decoded edit sample is its own authority to send anything.

* Handheld: the original EnchantingGuideItem opens the menu on ordinary main-hand use; its additional-data writer emits the main-hand guide stack then true.
* Block: sneaking with an empty main hand at an actual BlazeEnchanterBlockEntity can open the same menu. BlazeEnchanterBlock's additional-data writer emits the block entity's target guide stack, false, and its packed BlockPos.
* Forge 47.4.20 registers OpenContainer on its play channel as discriminator 1. The wire fields here are **menu type ID before window ID**, a Component and one length-delimited additional-data body. NetworkHooks prefixes its staging buffer; the registered writer reads that byte array before writing it, so there is only one prefix on the wire. This is not vanilla OpenScreen.
* EnchantingGuideScreen obtains the outbound item from menu slot 36 and the index from the selection control, not from this opening guide stack. Enchantments may be absent or come from the target's enchantments; slot content and selection can change before closing. The block position is from the open menu, not caller input.

The detached readPw2CeiMenuOpen observation supports both ordinary unrenamed, single-guide forms only. It checks both directions of the supplied menu/item registry views, strict bounds and complete reads; it retains no frame or share-tag data and exposes no encoder, live state, or sender. Named/custom Components and unknown menu or stack identities fail closed. Receiving a matching menu by itself does not independently prove that the player still holds the right item, that a block still exists there, that the current world and open window are unchanged, or that the user chose to edit anything. No capability or CEI channel is declared. The original producer fixture has now run in the exact stock Forge boot. It found a bug missed by the initial synthetic examples: the two providers do **not** produce the same title. The held item's default title is the 65-byte plain translation Component. The block provider's default title is the 250-byte white bracketed stack display Component with a `show_item` hover and that translation inside it. Only the matching branch and exact default Component are accepted; a swapped title, altered hover, or custom text is rejected, never rendered. The block's payload is not parsed as a second format.

Both originals passed the registered Forge Java reader, then the detached JS reader with the same boot's independent menu and item identity tables. In that boot the frame lengths and SHA-256 digests were:

| Producer | Bytes | SHA-256 |
| --- | ---: | --- |
| Held guide (window 37) | 77 | `0a25b64784641d66381d184db9e293ab8bee44ae377f7717f26b28ddd0314124` |
| Blaze enchanter (window 38, position −2/64/3) | 271 | `8acd4deef4338c6cad72d68b1ef08d4b090fb23efa92f95ee00e766ce4748f60` |

These frames came from isolated original producers and a level-less block entity, not an interaction with a connected player. Four focused tests passed with both original samples enabled; no channel was promoted.

## Repeat the native producer check

For a new isolated stock fixture run, add
`OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_REGISTRY_FRAMES=1 OMNI_PW2_CEI_EDITS=1 OMNI_PW2_CEI_MENU_OPEN=1 OMNI_PW2_MENU_TYPES=1 OMNI_PW2_ITEM_POTION=1`
to the existing post-login harness. The new gate invokes only the original two additional-data writers with one guide item and a fresh, unattached block entity, then encodes and decodes the registered Forge OpenContainer without a connection or player. The default run is unchanged. Point
`OMNI_PW2_CEI_MENU_OPEN_DIR=<same-boot pw2-stock-post-frames> node --test client/addons/pw2-cei-menu-open.test.js`
at the output to compare both original frames with independent same-boot registry authority tables. The Java extension compiled against the original Forge 47.4.20 libraries; the native test skips without those actual files. A positive fixture run is not a play-session observation.
