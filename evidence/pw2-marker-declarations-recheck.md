# PW2 marker declarations: checking two server-side views

The four [audited markers](pw2-audit-marker-channels.md) are the only mandatory
stock SimpleChannels whose observed message table is empty. This is a much
narrower claim than “the client implements these mods.”

The lab verifier checks the complete channel and packet inventory against
the pinned stock digests, then compares the original server ModList body
to the exact expected sets: every channel and version, every mod ID, the
28 registry IDs, and the 56 datapack registry IDs. The dedicated capture
mod and the three Forge-internal channel entries are expected explicitly.
The integration test reads both tables and the ModList from one capture
directory; since the tables are stable between boots, their bytes alone
are not a run identifier.

Each typed marker rejects *every* payload, including an empty buffer.
It has no PLAY handler, cannot be installed by the existing policy, and
is not a client capability or reply. Nothing connects, changes a server
or overwrites state. This does not test the original client, its listener
bindings, the full world-entry path, or RAM in play.

Run from the repo root after an original local capture with
`OMNI_PW2_CAPTURE_REQUIREMENTS=1`, `OMNI_PW2_CHANNEL_INVENTORY=1` and
`OMNI_PW2_PHASE_PROOF=1`:

```sh
OMNI_PW2_MARKER_NATIVE_DIR="$RUN/pw2-stock-post-frames" \
  node --test client/addons/pw2-marker-channels.test.js
```

## Required client control: not available in the current lab

The local stock `full/manifest.json` is the ServerPackCreator index of
1,125 server paths, not a client mod manifest. The original CurseForge
files identified by the pinned PW2 record are different: client file
`10042926`, server file `10042944`. The existing archive is server-only;
Forge's installer contains the client patch and launch profile, but not a
complete installed PW2 client. Changing a system property or a dedicated
server flag does not run client initialization in Dist.CLIENT.

In an independently installed exact **client** distribution, collect the
same observation after FML load completion and after its first title-screen
tick, without joining or using a player account in the lab. Retain the
client pack and actual loaded-JAR fingerprints, launcher target (Forge
47.4.20 `forgeclient`), distribution, and milestone. For each marker, verify
that its original `PACKET_HANDLER` owns the corresponding
`NetworkRegistry.instances` entry, compare both indexed-codec directions,
and verify empty `loginPackets`, `packetsNeedResponse` and
`registryChangeConsumer`. Identify the two native listener roles (network
and gather) by actual event types/targets, not generated lambda numbers;
require no other listeners. Control against the separately nonempty
`deep_aether:main` and a nonexistent name. The existing server-only
collector resolves a SimpleChannel and reads its discriminator table; it
does not establish either client-side binding or sole-listener behavior.

No client instance was available or run in this check. The four channels
stay unadvertised. Even a positive title-screen control would establish
only the declaration and absence of payload work for the exact pack, not
a successful connection or general mod support.
