# Create Enchantment Industry edit samples (PW2 9.3.0)

The native channel inventory and packet shard 1 pin
`create_enchantment_industry:main@1` to two PLAY_TO_SERVER messages:
EnchantingGuideEditPacket (0) and BlazeEnchanterEditPacket (1). Both read and
write a signed big-endian int and a Forge share-tagged ItemStack. ID 1 also
reads/writes BlockPos. The original class bytecode was inspected directly
in `create_enchantment_industry-1.4.1-for-create-6.0.8.jar` (SHA-256
`7f7889ba19518e16221b410ae4e1e9fba4c4ee1acaae85c5a3c4b866c97e6198`).

The JS reference parses typed samples and can re-encode only samples from
the same codec instance and item table. It resolves both directions of each
present item identity, does not retain raw frames, bounds the share tag to
16 KiB, and rejects trailing bytes. This is not a UI, packet sender,
inbound handler or channel registration. No menu action or edit is sent.

The opt-in, no-client original Java probe compiles against the stock JARs.
Set `OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_CEI_EDITS=1` with the existing
local post-login fixture harness to run the two registered original writers
and the two original packet constructors with fixed empty, stock tool and
modded item samples. Never call gameplay handlers. Then use
`OMNI_PW2_CEI_SAMPLE_DIR=<captured-frames> node --test client/addons/pw2-cei-edits.test.js`
to compare JS fields and independent re-encodes. The ordinary tests do not
claim a transformed Forge run or live channel use without those fixtures.

## Original Forge run

A clean, isolated boot of the 303 stock PW2 server JARs exercised both
registered writers and both original packet constructors. Java decoded and
re-encoded each result byte for byte. No player connected and no gameplay
handler was invoked. The four [reference frames](fixtures/pw2-cei-edit-native-samples.tsv)
cover an empty stack and three andesite-alloy items in the guide packet,
and an empty stack and a damage-4 iron pickaxe at two distinct signed
positions in the blaze packet. The TSV SHA-256 is
`669831bd75d0ff22d4ff1955177b9f6ab31d935e2e4643e318105a18c4130a7a`.

A second check resolved both nonempty item IDs through the independent
`minecraft:item` snapshot emitted by that same boot (17,064 entries).
The JS decoder and encoder reproduced the four Java frames against this
item view. The committed sample IDs are historical evidence, not a registry
to install on another connection. These results do not demonstrate any
network send, UI, or admission.

To repeat both checks in one run, add `OMNI_PW2_REGISTRY_FRAMES=1` to the
CEI capture above. Run the test with `OMNI_PW2_CEI_SAMPLE_DIR` pointing at
that boot's `pw2-stock-post-frames` and `OMNI_PW2_CEI_VERIFY_ITEM_FRAME=1`.
Without these environment variables, the committed-sample replay still
runs; the two new-boot checks are marked skipped.
