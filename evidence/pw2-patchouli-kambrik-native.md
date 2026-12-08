# Two bounded PW2 PLAY receivers and separate native controls

Stock pack: Prehistoric World 2 9.3.0, 303 original server JARs,
Forge 47.4.20. This compatibility candidate is opt-in loopback only.
Both channels are required in the exact captured stock inventory and
are installed only when their audited receive-side behavior is present.

- [Patchouli](../client/addons/pw2-patchouli.md) handles the two exact
  clientbound IDs. The original codecs wrote and read four fixtures,
  including the empty reload body and negative page. The pinned stock
  catalog retains 49 identities and advancement gates, not book pages
  or actions. An open request does not prove a gate has been met.
- [Kambrik](../client/addons/pw2-kambrik-test.md) handles the sole
  clientbound diagnostic ID. The original Forge wrapper and Kotlin
  codec round-tripped four messages, including empty, UTF-8 and
  controls. No text is echoed or retained and no reply is sent.

The isolated native exporter boot also captured all 36 Forge config
frames. [ElevatorID](pw2-elevatorid-server-config.md) is now the fourth
typed mod receipt (fifth supported file including Forge itself). The
reference to NightConfig compared four original and nine changed
documents, including both ElevatorID integer bounds; the full test
suite also checks dispatch after all 28 original registry frames.
This is not proof a real socket reached those config frames.

The same native exporter exercised both [CEI opening producers](pw2-cei-menu-opening.md)
and the exact [Disenchanting Table item update](../client/addons/pw2-disenchanting-audit.md).
Those observations are detached, not advertised capabilities: a valid
opening does not supply CEI's current selection/edit context, and a valid
table frame does not establish a loaded block entity in the same dimension.

Integrated tests with the named native inputs: **761 passed, 191 skipped,
0 failed (952 total)**. The optional skips refer to other independent
fixtures absent from this run. No production system was used.
