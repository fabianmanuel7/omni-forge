# PW2 9.3.0: SimpleBedrockModel, QuarryPlus and reconnect evidence

Scope: Forge 47.4.20, 303 original server JARs. These are isolated,
disposable loopback checks, not a test of a hosted or EC2 server.

- [SimpleBedrockModel](../client/addons/pw2-simplebedrock.md) has a single
  required passive channel and one native empty-body discriminator.
  Original Java Forge and the bundled mod read and re-encode `64`.
  The client retains a one-bit presentation request, not a hand swap.
  An inventory broadcast precedes this notification on the original
  server; the receiver neither manipulates inventory nor replies.
- [QuarryPlus](pw2-quarryplus-server-config.md) adds one typed SERVER
  document, separate from the PLAY channel count. The original mod
  registers the filename as SERVER and holds one ordered dimension list.
  No dimension rule is evaluated, machine used, or configuration edited.
- [Inventory Sorter](../client/addons/pw2-inventory-sorter.md) has a
  detached reader backed by 24 original Java writer/reader vectors. It has
  no sender or advertised capability: the stock client must establish an
  eligible slot under the player's cursor and explicit user input.
- The [four declaration-only candidates](pw2-marker-declarations-recheck.md)
  remain disabled. Our current archive is the dedicated server pack,
  not an exact installed stock client.

For the native config check, capture requirements, registry frames, the
config queue and all four already-loaded control views:
```sh
OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_REGISTRY_FRAMES=1 \
OMNI_PW2_FORGE_CONFIG_QUEUE=1 OMNI_PW2_TOMS_CONFIG_VIEW=1 \
OMNI_PW2_LRT_CONFIG_VIEW=1 OMNI_PW2_CORPSE_CONFIG_VIEW=1 \
OMNI_PW2_QUARRYPLUS_CONFIG_VIEW=1 \
  bash tools/real-pw2-post-login.sh "$PACK" "$JDK17" "$TEST_EULA" "$RESULTS"
node tools/pw2-small-server-config-crossread.js "$FRAMES" "$PACK/libraries" "$JDK17/bin/java"
```

The [unmodified stock comparison](pw2-offline-simplebedrock-recheck.json)
is a separate boot with no native capture mod installed. A reduced
rejection set is not a world join. A future positive run must corroborate
both clients' TCP source ports and PLAY entity IDs in the server log, in
addition to two native join/leave sequences, actual spawn, keepalive and
clean termination. Those IDs and ports are not part of the summary.

The native Forge lab shut down cleanly and exported all 36 original
config records. QuarryPlus was queue index 32 with 119 document bytes
(144 bytes with the FML envelope). Its already-loaded holder matched
the typed queue document, digest
`fff61ae160448a3b544f7ea34f81c56edd43795886fd830a470b2fb5298a10fe`.
All eight original mod documents and 21 independent nonstock controls
matched the original NightConfig core/TOML 3.6.4, with the separate
loaded-holder hashes from QuarryPlus, Tom's, LR Tactical and Corpse
also matching. Alongside Forge's built-in reader, this is 9 of the 36
stock config files, not a receipt observed on a connected client.

Integrated Node suite with the original same-boot queue: 815 passed,
207 optional checks skipped, and zero failed (1,022 total).
