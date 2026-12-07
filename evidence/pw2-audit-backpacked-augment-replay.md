# PW2 9.3.0: Backpacked augment registry replay

Scope: original serialization in a disposable Forge 47.4.20 stock server
on loopback, with no player, network peer, command, menu, mod handler,
or changes to the live server. The audit does not advertise Backpacked
channel support or enable normal sessions.

Backpacked 3.0.9 SHA-256:
`2b9b07d873fc3a913e6f259cd0e85c45999e1f1c03927a7202fbd4f7fb185d14`.
The native probe compares each declared `ModAugmentTypes` entry with
the exact Framework and Forge registry data, checking both key and
numeric ID resolve to the original object without remaps. It creates all
13 default augment data objects without attaching them to a player and
uses the original `MessageSyncAugmentChange` writer and reader. Each
re-encoded body also has its type-specific tail compared to the original
type writer, and both native readers must consume their entire input.

The wire body starts with the original slot position enum, then the
augment's resource name, not its numeric Forge ID, followed by the
per-type data. OmniForge's local verification requires evidence for every
type and body, and checks the detached stock defaults.
It does not implement configurable filters, world-position recalls,
inventory editing, or any other Backpacked behavior.

Reproduce with the exact stock local pack and existing test EULA:
enable `OMNI_PW2_CAPTURE_REQUIREMENTS=1`, `OMNI_PW2_REGISTRY_FRAMES=1`,
and `OMNI_PW2_AUGMENTS=1` for `tools/real-pw2-post-login.sh`.
To replay the ordered queue enable the earlier registry fixture flags in
the same boot too. The JSON report records original body and table
digests, not copies of the mod data.

Point `OMNI_PW2_AUGMENT_DIR` and `OMNI_PW2_AUGMENT_SESSION_DIR` at the
same run's `pw2-stock-post-frames` directory and run
`node --test client/pw2-backpacked-augment.test.js client/pw2-augment-session.test.js`.
The 13 native bodies total 298 bytes. Stock channel inventory identifies
the underlying PLAY-to-client packet as `backpacked:play` ID 17, but these
native body specimens do not include the outer wrapper or discriminator.

The in-memory replay stops at registry 9 without the Backpacked proof.
With it, the replay verifies registry 9, then passes the existing stat
type table at 10. The first refusal is now `twilightforest:enforcement`
at 11/28 (five entries, 150 bytes); it does not emit a reply for that
frame or proceed to PLAY. Missing or stale authority, changed data
fields, unsupported variants, duplicate wrappers and late sockets fail
closed. Normal authentication and runtime profiles are unchanged.
