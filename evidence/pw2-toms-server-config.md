# Tom's Simple Storage SERVER settings in PW2 9.3.0

Stock `toms_storage-1.20-1.7.1.jar`, SHA-256
`08552be86f960111e501227707dc089c91b8a55f6c1be09baee188338576ff9b`.
`StorageMod.<init>` registers `Config.serverSpec` as SERVER and the config
singleton as a mod-event listener. Both loading and reloading call
`Config.load`. On SERVER this sets exactly ten fields, never traversing
the COMMON branch's block registries. Reading this file does not open
a terminal, scan cables, grant storage access, move items, or implement a
Tom's PLAY channel.

| Document field | Forge type / inclusive range | Loaded field |
| --- | --- | --- |
| inventoryConnectorRange | int 4..256 | invRange (squared) |
| onlyTrimsConnect | bool | onlyTrims |
| invCableConnectorMaxScanSize | int 16..2147483647 | invConnectorMax |
| wirelessReach | int 4..64 | wirelessRange |
| advWirelessRange | int 16..512 | advWirelessRange |
| wirelessTermBeaconLvl | int -1..4 | wirelessTermBeaconLvl |
| wirelessTermBeaconLvlDim | int -1..4 | wirelessTermBeaconLvlDim |
| invLinkBeaconLvl | int -1..4 | invLinkBeaconLvl |
| invLinkBeaconLvlDim | int -1..4 | invLinkBeaconLvlDim |
| invDupScanSize | int 0..2147483647 | invDupScanSize |

The receiver checks the whole flat SERVER document before publishing its
immutable source and derived views. It rejects extra/missing fields,
floats for integers, wrong booleans, duplicates and invalid ranges. All
state is session-local. No raw TOML or field values are logged.

The stock queue collector with `OMNI_PW2_TOMS_CONFIG_VIEW=1` reads the
already-loaded singleton and emits a typed digest of its ten runtime
fields, not an independently reimplemented formula. The
[queue cross-reader](../tools/pw2-small-server-config-crossread.js) checks
that witness against the projection of the original same-boot
`toms_storage-server.toml` frame. Its separate NightConfig comparison
checks all ten source fields on that original and three altered documents.
The altered documents do not reload the game; their derived-field mapping
is checked by bytecode inspection and unit tests. A config receipt alone
does not prove that an OmniForge player reached this phase in the world.
