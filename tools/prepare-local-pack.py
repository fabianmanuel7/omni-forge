#!/usr/bin/env python3
"""Prepare an isolated dedicated Forge fixture from existing approved files."""
import argparse
from hashlib import sha256
import json
from pathlib import Path, PurePosixPath
import shutil
import tomllib
from zipfile import ZipFile

p = argparse.ArgumentParser(description=__doc__)
p.add_argument("--mods-zip", type=Path, required=True)
p.add_argument("--manifest-zip", type=Path, required=True)
p.add_argument("--libraries", type=Path, required=True)
p.add_argument("--local-eula", type=Path, required=True)
p.add_argument("--new-directory", type=Path, required=True)
args = p.parse_args()
libraries = args.libraries.resolve(strict=True)
if not (libraries / "net/minecraftforge/forge/1.20.1-47.4.10/unix_args.txt").is_file():
    p.error("expected an installed Forge 47.4.10 library tree")
if not any(line.strip() == "eula=true" for line in args.local_eula.read_text().splitlines()):
    p.error("expected a previously accepted EULA for the local fixture")
target = args.new_directory.resolve()
excluded = ("continuity-", "oculus-", "sodiumextras-")
with ZipFile(args.mods_zip) as mods, ZipFile(args.manifest_zip) as pack:
    manifest = json.loads(pack.read("manifest.json"))
    expected = {(x["projectID"], x["fileID"]) for x in manifest["files"]}
    seen = set()
    jars = []
    for item in mods.infolist():
        parts = PurePosixPath(item.filename).parts
        if len(parts) == 3 and parts[0:2] == ("mods", ".index") and parts[2].endswith(".toml"):
            data = tomllib.loads(mods.read(item).decode())
            cf = data.get("update", {}).get("curseforge", {})
            if cf: seen.add((cf["project-id"], cf["file-id"]))
        if len(parts) == 2 and parts[0] == "mods" and parts[1].endswith(".jar") and not item.is_dir():
            jars.append((item, parts[1]))
    if len(expected) != 118 or seen != expected or len(jars) != len(expected):
        p.error("mod index does not match the Forged Through Time 0.5.1 manifest")
    target.mkdir(parents=True, exist_ok=False)
    (target / "mods").mkdir()
    (target / "client-only").mkdir()
    records = []
    for item, name in jars:
        if "\\" in name or name in {".", ".."}: raise ValueError("unsafe mod entry")
        folder = "client-only" if name.lower().startswith(excluded) else "mods"
        dest = target / folder / name
        with mods.open(item) as source, dest.open("xb") as output:
            shutil.copyfileobj(source, output)
        with dest.open("rb") as f:
            digest = sha256(f.read()).hexdigest()
        records.append({"name": name, "sha256": digest, "active": folder == "mods"})
    for item in pack.infolist():
        parts = PurePosixPath(item.filename).parts
        if item.is_dir() or len(parts) < 3 or parts[0] != "overrides" or parts[1] not in {"config", "kubejs"}:
            continue
        dest = target.joinpath(*parts[1:]).resolve()
        if not dest.is_relative_to(target): raise ValueError("unsafe override entry")
        dest.parent.mkdir(parents=True, exist_ok=True)
        with pack.open(item) as source, dest.open("xb") as output:
            shutil.copyfileobj(source, output)

(target / "libraries").symlink_to(libraries, target_is_directory=True)
shutil.copyfile(args.local_eula, target / "eula.txt")
(target / "server.properties").write_text(
    "server-ip=127.0.0.1\nserver-port=25573\nonline-mode=false\n"
    "enable-query=false\nview-distance=3\nsimulation-distance=3\nlevel-name=omni-local-test\n"
)
(target / "fixture-inventory.json").write_text(json.dumps(records, indent=2) + "\n")
print("Verified", len(seen), "manifest entries and prepared the dedicated local fixture:", target)
