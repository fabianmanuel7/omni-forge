# PW2 9.3.0 Signpost initial PLAY notice

The original `signpost-1.20.1-2.02.0.jar` has SHA-256
`930aa44ae426a8e67d144baf7a5bf5028acd2c39b919b0614fae401ccec924b7`.
In the [stock channel inventory](../../evidence/fixtures/pw2-native-channels.tsv),
`signpost:main@1` rejects absence, with 24 indexed messages. The
[stock packet catalog](../../evidence/fixtures/pw2-native-packets-2.tsv)
records the independent original registration integer **−50** and effective
unsigned byte **206 (`ce`)** for
`gollorum.signpost.Signpost$JoinServerEvent$Package`. It declares no
direction in Forge's registration.

Stock disassembly shows that the mod's `ForgeEvents.joinServer` listener
sends this packet with `PacketDistributor.PLAYER` only on the server side
for a dedicated server. The stock writer emits no body and its decoder
constructs the message without reading one. Forge writes only the low byte
of the registration number; it is neither a VarInt nor a LOGIN query.
The original client then initializes its WaystoneLibrary. The headless
reader does not run that handler, open a waystone UI, or send a reply.

The passive reader accepts only the exact byte, channel and version.
It advertises no capability and does not cover the other 23 registrations.
The detached Java probe verifies the loaded registration and original
writer/reader without dispatch, a joined player or a client. To verify
its output, run the disposable stock capture harness with
`OMNI_PW2_CAPTURE_REQUIREMENTS=1 OMNI_PW2_CHANNEL_INVENTORY=1
OMNI_PW2_SIGNPOST_NATIVE=1`, then run:

```sh
OMNI_PW2_SIGNPOST_NATIVE_DIR=RUN/pw2-stock-post-frames \
  node --test client/addons/pw2-signpost.test.js
```

Static evidence and unit fixtures are not actual ingress or spawn evidence.
