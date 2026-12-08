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
