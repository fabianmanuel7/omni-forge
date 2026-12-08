"""Rebuild passive en_us identities for PW2's original Paleopedia; no book prose."""
import hashlib
import json
from pathlib import Path
import sys
import zipfile


def main(pack):
    mod = pack / 'mods/Unusual-Prehistory-2-1.20.1-1.4.3.jar'
    if hashlib.file_digest(mod.open('rb'), 'sha256').hexdigest() != '9da01cd8c77b17735a2b5f59d2581f044afa9adaf74b129bdc1e88e42de4d84a':
        raise ValueError('not the original PW2 9.3.0 Paleopedia')
    start = 'assets/unusual_prehistory/patchouli_books/paleopedia/en_us/entries/'
    with zipfile.ZipFile(mod) as jar:
        book = json.loads(jar.read('data/unusual_prehistory/patchouli_books/paleopedia/book.json'))
        if book['use_resource_pack'] is not True:
            raise ValueError('unexpected book content source')
        entries = {}
        for path in jar.namelist():
            if path.startswith(start) and path.endswith('.json'):
                data = json.loads(jar.read(path))
                key = 'unusual_prehistory:' + path[len(start):-5]
                if key in entries:
                    raise ValueError('duplicate entry')
                entries[key] = data.get('advancement')
    if len(entries) != 49:
        raise ValueError('unexpected entry count')
    print(json.dumps(entries, sort_keys=True, indent=2))


if __name__ == '__main__':
    main(Path(sys.argv[1]))
