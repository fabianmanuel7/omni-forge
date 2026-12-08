#!/usr/bin/env python3
"""Offline scan of the exact PW2 distribution for board-link and widget references.
No network, program execution, packet generation, or mutation of the pack.
"""
import hashlib
import io
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

root = Path(sys.argv[1]).resolve(strict=True)
jars = sorted((root / "mods").glob("*.jar"))
owner = "Bountiful-6.0.4+1.20.1-forge.jar"
terms = (b"SelectBounty", b"select_bounty", b"UpdateBountyCriteriaObjective",
         b"update_bounty_criteria", b"BountyLongButton")
script_types = (".js", ".json", ".kts", ".groovy", ".zs", ".toml", ".cfg", ".lua",
                ".properties", ".mcfunction", ".mcmeta", ".txt", ".yaml", ".yml")
seen = defaultdict(set)
counts = dict(jars=0, classes=0)
def scan(data, origin, name):
    for term in terms:
        if term in data:
            seen[(origin,name)].add(term.decode())
def archive(z, origin):
    counts["jars"] += 1
    for item in z.infolist():
        name = item.filename
        if item.is_dir():
            continue
        if name.lower().endswith(".jar"):
            with zipfile.ZipFile(io.BytesIO(z.read(item))) as child:
                archive(child, origin + "!" + name)
        elif name.lower().endswith((".class",) + script_types):
            counts["classes"] += int(name.lower().endswith(".class"))
            scan(z.read(item), origin, name)
for jar in jars:
    with zipfile.ZipFile(jar) as z:
        archive(z,jar.name)
for subtree in ["kubejs", "mod_data", "config"]:
    for p in sorted((root / subtree).rglob("*")):
        if p.is_file() and p.suffix.lower() in script_types:
            scan(p.read_bytes(), "pack", str(p.relative_to(root)))
lines = ["\t".join((origin, name, ",".join(sorted(matches)))) for (origin, name), matches in sorted(seen.items())]
if len(jars) != 303 or counts != dict(jars=582, classes=111631):
    raise SystemExit("pack census differs")
if any(source != owner for source,_ in seen):
    raise SystemExit("external reference: re-audit before using this result")
lines.append(f"top={len(jars)}; nested-inclusive={counts['jars']}; classes={counts['classes']}; matches={len(seen)}")
result = "\n".join(lines) + "\n"
if hashlib.sha256(result.encode()).hexdigest() != "b2ca8ef407ba60dcd62da56853f8b45c12a0b8857b6574f835da9e145d7193a7":
    raise SystemExit("board callers changed: re-audit before using")
print(result, end="")
