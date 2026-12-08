# PW2 9.3.0: board selection is manual; criteria update is not a selection

Two *separate* SimpleChannels; both stock version 1, each has exactly one ID 1,
and each refuses an absent implementation. The Forge index records the
transport direction as unspecified. The actual Kambrik links are different:
BountifulSharedApi.registerServerMessages uses registerServerMessage for
SelectBounty; registerClientMessages uses registerClientMessage for
UpdateBountyCriteriaObjective. The original link type and registered
SimpleChannel are checked separately by the opt-in native capture.

**Selection only:** BoardScreen constructs BountyLongButtons. A button
installs precisely one MouseReactor.setOnClickDown callback; that callback
first selects its own entry locally, then sends the current local player's
selection. Board construction, drawing, startup and idle ticks do not press
buttons. The non-interactive client here neither opens nor operates
a bounty board. Its corresponding behavior is *no action*: there is no sender,
UI, event report or state to restore. An incoming payload on this channel is
an error, never a valid selection or an ignorable message. This is not an
implementation of interactive board menus. If manual controls are ever added,
the scope must be reviewed **before** enabling them.

**Criteria separately, not an admission capability:** Its original reader/writer
carry two signed 32-bit integers. The original receiver tests whether a local
player exists, reads that player's specified inventory slot, and, only for a real
BountyItem, calls Kambrik ItemData.edit. That decodes the item's stored data,
increments exactly one objective's current field with Java integer addition and
writes the data back into the original item stack. A UI-only notification or
pretending all inventory slots are empty would lose real state. The separate
detached canonical reader does not implement inventory ownership, the item type,
or that mutation. Do not install or advertise this channel from this evidence.
No ordinary producer of this message referencing the class or channel name was
found outside its own registration/generated support. That absence is *not*
proof that unsolicited incoming messages are safe to ignore.

## Verification

* Original content: Bountiful 6.0.4 SHA-256
  `ba171d8cf146faa138563b4b7114742e1589fc444fce7503a1779eb80a8a4765`,
  Kambrik 6.1.1 SHA-256
  `37d0c2b03a1f3aacb30498d67c35adaca99dc9ecd30f66f383016f4cbc85be8e`.
* Offline static census: `python3 client/addons/pw2-bountiful-board-census.py "$PACK"`
  recurses the 303 stock mod JARs including nested JARs (582 archives;
  111,631 class entries), reads script/config resource types and pack
  config/mod_data/kubejs scripts. The ten matches are all in Bountiful: the
  two message classes with their serializers and companions, BountifulSharedApi,
  BoardScreen, BountyLongButton and its companion. The only stock non-generated
  constructor call for SelectBounty is the button click. Audited javap output
  for the screen, widget and link registrar; static name scanning is not a
  general proof against future mods, arbitrary reflection or changed scripts.
* Native codec fixture: run
  `bash client/addons/pw2-bountiful-board-fixture.sh "$PACK" "$JAVA17"`
  for original standalone wrapper+serializer field checks, end-of-buffer and
  rewrite parity, with discriminator taken from
  `evidence/fixtures/pw2-native-packets-0.tsv`. Six samples: two in-memory
  own-player board selections, four criteria messages. There is no client,
  server handler call, command, socket, world change or exported selection body.
  The checked-in six digest rows hash to
  `349ef21e57e0d00e988c05e93ce2182abfc7cdbe8dbbe0b963e1cf6a7dadf47e`.
* For genuinely registered writers run the stock disposable post-login capture
  with `OMNI_PW2_CHANNEL_INVENTORY=1 OMNI_PW2_BOUNTIFUL_BOARD=1`, then
  `OMNI_PW2_BOUNTIFUL_BOARD_DIR="$FRAMES" node --test client/addons/pw2-bountiful-board.test.js`.
  This uses each running SimpleChannel's encodeMessage instead of inserting the
  ID by hand. Neither codec replay nor a verified negotiation represents a joined player.
