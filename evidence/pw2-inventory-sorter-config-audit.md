# Inventory Sorter server config, PW2 9.3.0

This is a detached immutable TOML decoder, not a gameplay channel or the current effective server blacklist. It has no network, inventory action, Forge handshake or filesystem hooks.

**Schema.** Server config for original Inventory Sorter 23.0.11: [blacklists] followed by containerBlacklist and slotBlacklist (each a list, default empty). The mod's Forge 47.4.20 spec uses defineList with two unconditional element predicates; the original spec accepts non-strings, whereas the consumers compare to exact Java Strings (the menu resource location and slot's concrete Java class name). The JS reader deliberately rejects non-string lists, unknown/missing keys, invalid TOML/UTF-8 and oversize input rather than silently repairing an unsupported config. Arrays remain ordered, preserve duplicates and exact string identity, and are frozen with the outer object. Values and parser diagnostics aren't logged.

**Actual semantics.** isContainerBlacklisted and isSlotBlacklisted consult the runtime sets *and* the current spec. InventorySorter.onConfigLoad adds server entries to these cached sets without clearing them; the file from a reload is not a proof that all removed entries stopped being blacklisted. Blacklist commands additionally touch these runtime sets; outbound menu validation must not equate this file with all runtime state. For gameplay use, also establish the exact effective blacklists on that connection, stock menu and true slot-class topology, current user intent and active menu generation. Do not expose a sort/move action based on this parser.

**Evidence.** The optional-stock run of the short Java fixture parsed the original lab server TOML as the required two lists (0, 0 entries). The fixture directly instantiates only the exact mod's Config$ServerConfig.SPEC and NightConfig 3.6.4 parser, validates original Forge ValueSpec predicates, and records list counts only for the optional lab TOML. It never sets, reloads or alters a config. The two authored fixtures (default shape and changed lists) generate golden base64 list entries, not stock contents. Independently, stock registration and read sites were checked in Config$ServerConfig and InventorySorter with javap.

Run from the repo root with an extracted stock PW2 9.3.0 runtime:

    bash tools/fixtures/pw2-post-login/pw2-inventory-sorter-config-fixture.sh FULL JAVA17 \
      | diff -u evidence/fixtures/pw2-inventory-sorter-config/native.tsv -
    node --test client/pw2-inventory-sorter-config.test.js

**Passive integration candidate.** Use the identified filename and parser in the exact versioned profile via application's existing configurationFiles mechanism, if otherwise admitted; test state remains immutable, resets per connection, and invalid input never produces an ACK. No reboot or additional capture is needed for typed parsing. A separate lab capture hook may read the current live cached sets if ever needed to attest nonempty menu eligibility. Do not assume this decoder authorizes the independent inventorysorter:net registration or any PLAY state.
