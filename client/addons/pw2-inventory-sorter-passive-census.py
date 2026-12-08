#!/usr/bin/env python3
"""Offline literal-reference census; no network, pack mutation, JVM, or transport."""
from pathlib import Path
import hashlib
import io
import sys
import zipfile

pack = Path(sys.argv[1]).resolve(strict=True)
owner = "inventorysorter-1.20.1-23.0.11.jar"
other = "sophisticatedcore-1.20.1-1.5.42.2509.jar"
create = "create-1.20.1-6.0.8.jar"
backpacks = "sophisticatedbackpacks-1.20.1-3.26.22.2264.jar"
storage = "sophisticatedstorage-1.20.1-1.5.25.2254.jar"
sources = {create: "6fbb910c367dbce8e4fc7e5bf64b6edd4de980906ed00af8e47e4af843c0d9b0",
           backpacks: "b20930c71bc7f78df68289d8fa44299114687ae2b060a90e36d8f2a9494d742b",
           storage: "61e0b44a9c243093577574efefc591d39bb0a43ec22f6d6af9cefd72f532a4ca",
           owner: "987bfb57aaaad23189c9747cb7177b8b20208f5fa1f23a09e442ed7711136263",
           other: "e68b948fe5174aa1e149441e6efdb1e593cd6b6a6774049d611a7eecca1c0668"}
script = (".js", ".kts", ".groovy", ".zs", ".toml", ".cfg", ".lua", ".json",
          ".properties", ".mcfunction", ".mcmeta", ".txt", ".yaml", ".yml")
evidence = []
archives = classes = 0

def inspect(data, origin, name):
    if b"inventorysorter" in data.lower():
        evidence.append((origin, name))

def recurse(z, origin):
    global archives, classes
    archives += 1
    for entry in z.infolist():
        name = entry.filename
        lower = name.lower()
        if not entry.is_dir() and lower.endswith(".jar"):
            with zipfile.ZipFile(io.BytesIO(z.read(entry))) as inner:
                recurse(inner, origin + "!" + name)
        elif lower.endswith((".class",) + script):
            classes += lower.endswith(".class")
            inspect(z.read(entry), origin, name)

for name, digest in sources.items():
    with (pack / "mods" / name).open("rb") as handle:
        h = hashlib.sha256()
        for buf in iter(lambda: handle.read(1024 * 1024), b""):
            h.update(buf)
        if h.hexdigest() != digest:
            raise SystemExit("Native mod or integration changed: " + name)
jars = sorted((pack / "mods").glob("*.jar"))
for jar in jars:
    with zipfile.ZipFile(jar) as z:
        recurse(z, jar.name)
for sub in ("kubejs", "mod_data", "config", "defaultconfigs", "scripts"):
    for file in (pack / sub).rglob("*"):
        if file.is_file() and file.suffix.lower() in script:
            inspect(file.read_bytes(), "pack", file.relative_to(pack).as_posix())
known_externals = {
    (other, "net/p3pp3rf1y/sophisticatedcore/compat/CompatModIds.class"),
    (other, "net/p3pp3rf1y/sophisticatedcore/compat/inventorysorter/InventorySorterCompat.class"),
    (other, "net/p3pp3rf1y/sophisticatedcore/init/ModCompat.class"),
    ("pack", "config/defaultoptions/keybindings.txt"),
}
known_externals.update((create, "com/simibubi/create/" + name + ".class") for name in
                       ("Create", "compat/Mods", "compat/inventorySorter/InventorySorterCompat"))
known_externals.update((other, "net/p3pp3rf1y/sophisticatedcore/util/" + name + ".class") for name in
                       ("InventoryHelper", "InventorySorter", "InventorySorter$1", "InventorySorter$ISlotStackGetter",
                        "InventorySorter$ISlotStackSetter", "InventorySorter$IStackLimitGetter"))
known_externals.add((backpacks, "net/p3pp3rf1y/sophisticatedbackpacks/backpack/wrapper/BackpackWrapper.class"))
known_externals.update((storage, "net/p3pp3rf1y/sophisticatedstorage/" + name + ".class")
                       for name in ("block/StorageWrapper", "entity/MovingStorageWrapper"))
external = {(origin, name) for origin, name in evidence if origin != owner}
for origin, name in sorted(external):
    print(origin, name, sep="\t")
print(f"top={len(jars)} archives={archives} classes={classes} external={len(external)}")
if (len(jars), archives, classes) != (303, 582, 111631) or external != known_externals:
    raise SystemExit("Census changed; inspect new callers and inputs before use")
