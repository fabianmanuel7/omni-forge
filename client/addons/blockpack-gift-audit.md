# Block Factory gift state, exact Forge 1.20.1 mod

`bf_blockpack-forge-1.20.1-1.1.2.jar`, SHA-256
`61cbfe2596b5268c93f360382593fb7c37dcfcc81e784f74bd90c8830d8998a6`.

ASM disassembly of `ForgeGiftNetwork.register`, `GiftPayloads$GiftState`,
`GiftClientState`, and `ForgeGiftClient` confirms the protocol:

| Discriminator | Direction | Payload |
| --- | --- | --- |
| 0 | Client to server, optional preference action | enabled boolean |
| 1 | Server to client, all state notifications | enabled boolean, locked boolean |

Forge 47.4.10 `IndexedMessageCodec` prefixes an unsigned discriminator byte.
The single channel `bf_blockpack:gift_state` requires version `1` both ways.
The original client starts enabled and unlocked; each real clientbound update
sets both booleans exactly, then refreshes the guidebook if currently open.
The headless equivalent publishes a fresh report on each update. It has no
guidebook UI, does not initiate a preference change, and never emits packet 0.
Malformed, reversed, and trailing forms leave prior state unchanged.

`node --test omni-forge/client/addons/blockpack-gift.test.js`: 2/2; all four
canonical shapes and invalid cases. Bytecode-derived tests, not a network
capture or a full modpack compatibility test.
