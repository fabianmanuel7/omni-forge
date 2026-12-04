#!/usr/bin/env python3
"""Compact a Java fixture TSV to numeric block-state runs."""
import argparse
import json
from pathlib import Path
import re

p = argparse.ArgumentParser(description=__doc__)
p.add_argument("states", type=Path)
p.add_argument("output", type=Path)
a = p.parse_args()
resource = re.compile(r"[a-z0-9_.-]+:[a-z0-9_./-]+")
runs = []
count = 0
with a.states.open(encoding="utf-8") as source:
    for count, line in enumerate(source, 1):
        idx, name, props = line.rstrip("\n").split("\t")
        if idx != str(count - 1) or not resource.fullmatch(name):
            raise ValueError("Unexpected Java mapping row")
        if not runs or runs[-1][1] != name:
            runs.append([count - 1, name])
if not count or runs[0] != [0, "minecraft:air"]:
    raise ValueError("Invalid atlas base")
with a.output.open("w", encoding="utf-8") as output:
    json.dump({"count": count, "runs": runs}, output, separators=(",", ":"))
print(json.dumps({"event": "java_block_state_runs", "states": count, "runs": len(runs),
                  "compactBytes": a.output.stat().st_size}))
