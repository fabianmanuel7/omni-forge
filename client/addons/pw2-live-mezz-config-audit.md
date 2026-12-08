# PW2 9.3.0: connection-local MezzConfig receiver

This provider covers both indexed PLAY_TO_CLIENT entries of
`mezz_config:server_config@2`. It is receive-only. Its inputs come from
[the original UUID writer/reader](pw2-mezz-config-audit.md) and the
[original schema census, codec and chunker](pw2-mezz-chunks-audit.md)
on Forge 47.4.20. Do not use a successful decode as evidence of a login.

The exact stock MezzConfig JAR (SHA-256
`e7321d592293a09461f3a7dbc19d46f790c7ada63931e6f986cede87dbcbea1c`)
implements `ServerConfigClientConnection.handleServerIdentity` with
compare-and-set on first receipt, UUID equality on repeats, and a warning
without replacement on conflicts. The provider mirrors those rules using
one private 16-byte copy, independent of Netty/Node packet storage; the only
conflict telemetry has no data. There is no identity getter, hash, disk
path, or outbound action. Disconnect overwrites the copy, releases it
and the settings, and closes the handler. A new connection must construct
a new handler.

The typed local settings overlay is restricted to the single stock
`jei/jei-server.ini` schema and its three boolean permission settings.
The ID 1 body and MZCF header are validated by the same bounded reader used
by the independent Java specimen tests. The provider requires an identity
first, rejects other schemas or fragments, and atomically replaces the
immutable settings on complete valid input only. A user of this headless
projection must not derive command privileges from those server-provided
values. No command, change of permissions or client settings file, or
network write is performed. The snapshot event reports only field count.

Run the normal regression suite and both original writer/reader replays
from a disposable capture directory containing both Mezz probes:

```sh
OMNI_PW2_MEZZ_CONFIG_NATIVE_DIR="$FRAMES" OMNI_PW2_MEZZ_CHUNKS_NATIVE_DIR="$FRAMES" \
  node --test client/addons/{pw2-live-mezz-config,pw2-mezz-config,pw2-mezz-chunks}.test.js \
    client/pw2-mezz-startup-dispatch.test.js
```

Without the optional native capture directory, the other tests cover all
eight boolean combinations, reordered fields, replays, replacement,
identity conflicts, malformed input, no sends and disconnect isolation.
