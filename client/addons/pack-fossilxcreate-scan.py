"""Find direct/class-string references in already trusted local pack JARs."""
from collections import Counter
from io import BytesIO
from pathlib import Path
from sys import argv
from zipfile import ZipFile


TOKENS = (
    b"net/mcreator/fossilxcreate/FossilxcreateMod",
    b"net.mcreator.fossilxcreate.FossilxcreateMod",
    b"fossilxcreate:fossilxcreate",
)
TEXT = {
    ".cfg", ".conf", ".groovy", ".js", ".json", ".lua", ".mcfunction", ".properties",
    ".toml", ".txt", ".xml", ".yaml", ".yml", ".zs",
}
counts = Counter()


def scan_archive(archive, label, depth=0):
    if depth > 8:
        raise ValueError(f"Too many archive nesting levels: {label}")
    with ZipFile(archive) as jar:
        counts["archives"] += 1
        for info in jar.infolist():
            suffix = Path(info.filename).suffix.lower()
            member = f"{label}!{info.filename}"
            if suffix == ".jar":
                scan_archive(BytesIO(jar.read(info)), member, depth + 1)
            elif suffix == ".class" or suffix in TEXT:
                counts["classes" if suffix == ".class" else "text"] += 1
                data = jar.read(info)
                if any(token in data for token in TOKENS):
                    print(f"REFERENCE {member}")


if __name__ == "__main__":
    archives = sorted(Path(argv[1]).glob("*.jar"))
    if not archives:
        raise ValueError("No top-level mod archives found")
    for path in archives:
        scan_archive(path, path.name)
    print(f"{len(archives)} top-level; {dict(counts)}")
