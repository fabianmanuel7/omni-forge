# PW2 9.3.0: Twilight enforcement and detached menu identities

Stock Forge 47.4.20, exact pack, disposable server bound to loopback. This
audit never logs in, creates a player or opens a screen. It does not run
game handlers, change production settings, or enable additional channels.

## Enforcement

Twilight Forest 4.3.2508 JAR SHA-256:
`0bdc89263616d1b35c32ef82c5e9c14cbd20368e2fe8b468c72a28320be7a778`.
The five declared stock enforcement objects agree with their live Forge
keys, numeric IDs, and snapshot. All nine loaded `twilight:restrictions`
data records individually exercise the original `Restriction.CODEC`
reader/writer; their named references resolve to those same five objects.
The JS proof compares the stock NBT records with the independent native IDs
and references from the same boot. No enforcement consumer runs. A client
that can read these references has not thereby implemented progression.

## Menu types

The Forge snapshot and BuiltIn view used by the original packet agree on
257 type IDs, resource keys and objects. For each type the native
`ClientboundOpenScreenPacket` writer and reader exercise only detached
data: one container number, the session numeric type ID and a simple
bounded chat title. The two translation-key specimens exercise
`minecraft:generic_9x1` and `twilightforest:uncrafting`; other titles are
the fixed literal `PW2`. The JS decoder checks the canonical original
data byte for byte. This is not evidence of actual screen opening, menu
factories, inventory behavior, arbitrary text components, or Forge's
separate extended `PlayMessages.OpenContainer`.

## Recheck

Use the exact stock server pack and approved local lab EULA. In addition
to the earlier fixture variables, set `OMNI_PW2_CAPTURE_REQUIREMENTS=1`,
`OMNI_PW2_REGISTRY_FRAMES=1`, `OMNI_PW2_REMAINING_DATAPACKS=1`,
`OMNI_PW2_TF_ENFORCEMENT=1` and `OMNI_PW2_MENU_TYPES=1` when running
`tools/real-pw2-post-login.sh`. Use the same complete evidence directory
for all ordered replay inputs. Only compact hashes and observed counts
are stored in the repository, not the mod's raw data.

Point `OMNI_PW2_TF_ENFORCEMENT_DIR`, `OMNI_PW2_MENU_TYPES_DIR` and
`OMNI_PW2_TWILIGHT_MENU_SESSION_DIR` at the same fully populated run and test:

```sh
node --test client/pw2-tf-enforcement.test.js client/pw2-menu-types.test.js \
  client/pw2-enforcement-menu-session.test.js
```

With both complete proofs the in-memory queue passes registry frames 11
and 12 after the existing first ten. Its first failure is frame 13,
`ae2:keytypes` (two entries, 33 bytes), with no response and no transition
to PLAY. Without either proof, the corresponding frame still refuses.
The unchanged ordinary session does not use these proofs or advertise
additional capabilities.

## Exact-stock live login identity view

The separately gated loopback candidate can install only the ID/name
mapping for `minecraft:menu` at registry position 12, after the previous
eleven frames. It consults the authored names-only fingerprint, not old
numeric IDs. A fresh instrumented stock boot independently reproduced
the original 7,183-byte snapshot and the Java cross-registry object
identity table. The 257 keys sorted as ASCII, one LF after each, hash to
`84aba556b3c4472007586f884fe6ad907dee131914c687839e053127ab52b20d`.
Only the test reads the [list of names](fixtures/pw2-menu-names.txt).
The detached screen verifier does not accept the live view.

To recheck, export `OMNI_PW2_LIVE_MENU_DIR` pointing to the new
`pw2-stock-post-frames` directory from a run with the requirements,
registry-frames and menu-types switches enabled:

```sh
node --test client/pw2-live-menu-registry.test.js client/pw2-live-block-entities.test.js
```

The test passes stock registry payloads 1–13 through the diagnostic
login code in memory; a substituted name in frame 12 must be refused
without acknowledging it. This does not demonstrate entry, actual
in-world menu traffic or the ability to open/click a menu.
