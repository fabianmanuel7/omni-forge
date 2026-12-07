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
