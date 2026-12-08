# Patchouli: PW2 9.3.0 passive protocol

* Exact provider: Patchouli 1.20.1-85-FORGE, SHA-256
  `05f7b5d52f6b8f0fd7f8b4822fa07a192d1394d83a264309c9d221d6d4fd21c5`.
  ForgeNetworkHandler registers `patchouli:main@1` index 0 OpenBookGui, index 1 ReloadBookContents.
  Both original send methods select clients (PLAYER / ALL); neither Java listener
  sends a reply. See also [the isolated original sender control](patchouli.md).
* Pinned `Unusual-Prehistory-2-1.20.1-1.4.3.jar` SHA-256
  `9da01cd8c77b17735a2b5f59d2581f044afa9adaf74b129bdc1e88e42de4d84a`.
  A recursive scan of 303 stock mod archives and 279 embedded JARs found exactly
  one `{data,assets}/<namespace>/patchouli_books/<book>/book.json`, Paleopedia.
  Its book enables `use_resource_pack`. The en_us asset directory contains 49
  entries, 47 with advancement gates. The checked-in projection is entry IDs
  and optional advancement IDs only. No book pages, macros or executable links.
* `ClientBookRegistry.displayBookGui` returns for a missing book; for an installed
  book it may call `BookContents.setTopEntry`. That method looks up the entry,
  tests `isLocked` and only then changes the GUI. The headless client has no
  renderer or page-click actions. It keeps the last **requested** entry and raw
  signed page, never uses the receipt as evidence of an unlock or of a selected
  page. Unknown book is a no-op; missing entry in a known book fails closed.
  Reload invalidates prior requests; immutable stock identities remain installed.
  Nothing is sent in either case. No state crosses sessions.
* The compact catalog assumes the exact installed stock resources, not third-party
  resource packs or dynamic redefinitions. This is a PLAY handler and does not
  establish that the whole PW2 login, spawn or reconnect works.

Reproducible body oracle and resource-identity cross-check (from repository root):

```sh
bash client/addons/pw2-patchouli-fixture.sh "$PACK" "$JAVA17" >"$RESULT/vectors"
OMNI_PW2_PATCHOULI_PACK="$PACK" OMNI_PW2_PATCHOULI_VECTORS="$RESULT/vectors" \
  node --test client/addons/pw2-patchouli.test.js
```

The native oracle supplies body bytes, not the SimpleChannel discriminator.
The test prepends each registered discriminator and runs the actual provider.
