# Fossil×Create version-only protocol

Exact modpack JAR: `fossilxcreate-1.0.2-forge-1.20.1.jar`, SHA-256 `d2f8569ecb47b8a466b491105e67d2a5b13fd6010fe03bb9a6b939bb00e63f9f`.

`FossilxcreateMod.<clinit>` creates `fossilxcreate:fossilxcreate` using Forge `NetworkRegistry.newSimpleChannel`. The protocol reported is `1`; both acceptance predicates are literal `"1".equals(incomingVersion)`. Thus Forge requires the declaration even with no app messages. All classes in the add-on were disassembled: `addNetworkMessage` is the only reference to `SimpleChannel.registerMessage`, never called; there are no app message senders or consumers. The mixin configuration has empty common/client lists. The tick work queue is distinct and not wired to any channel. This add-on's dependency on Fossil and Create does not add either of those mods' separate protocols here.

A recursive scan over 115 actual pack top-level JARs and all embedded JARs (242 archives total; 45,681 classes and 75,326 recognized text files) found only the owning class referencing this channel name or its owner. No direct references were found in the local pack's loose KubeJS, scripts or configs. This checks named references, not arbitrary dynamically assembled strings. The isolated Forge 47.4.10 runtime with the exact add-on and its mandatory mod dependencies verified both codec maps, login packet generators, response entries, and the add-on's registration counter were all zero after server start. The recorded trace tests both predicates with version `1`, version `2`, and a literal `ABSENT` string; the exact-string bytecode also excludes Forge's distinct decorated absent/vanilla markers. No client joined.

`createFossilXCreateChannel()` is an opt-in version declaration with a strict receive guard; every application frame is unexpected, including a zero-byte payload. It never sends or acknowledges an application frame and does not implement recipe, fluid, game or sibling mod behavior.

```sh
python client/addons/pack-fossilxcreate-scan.py /absolute/exact-pack/mods
node --test client/addons/pack-fossilxcreate.test.js
bash client/addons/pack-fossilxcreate-fixture.sh /absolute/forge/libraries /absolute/java17 \
  /absolute/eula.txt /absolute/mods
OMNI_FOSSILXCREATE_GOLDEN=/tmp/<printed-test-run>/golden.txt \
  node --test client/addons/pack-fossilxcreate.test.js
```
