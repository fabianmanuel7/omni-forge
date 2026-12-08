"""Static census over the stock server distribution; includes nested JARs and scripts.
This inventories direct references and files, not dynamic reflection or separate client-only JARs."""
from io import BytesIO
from pathlib import Path
import re
import sys
from zipfile import ZipFile

pack = Path(sys.argv[1])
owner = 'soul-fire-d-forge-1.20.1-4.0.11.jar'
refs = (b'it/crystalnest/soul_fire_d', b'it.crystalnest.soul_fire_d', b'soul_fire_d:ddfires',
        b'soul_fire_d:register_fire', b'soul_fire_d:unregister_fire')
resources = re.compile(r'(?:^|/)data/[^/]+/fires/.+\.json$')
counts = [0, 0]

def scan(source, label):
    counts[0] += 1
    with ZipFile(source) as z:
        for path in sorted(z.namelist()):
            if path.endswith('.jar'):
                scan(BytesIO(z.read(path)), label + '!' + path)
                continue
            if path.endswith('.class'):
                counts[1] += 1
            if resources.search(path):
                print('data', label, path)
            if label != owner and path.endswith(('.class', '.js', '.json', '.toml', '.zs', '.kts')):
                content = z.read(path)
                if any(ref in content for ref in refs):
                    print('ref', label, path)
for jar in sorted((pack / 'mods').glob('*.jar')):
    scan(jar, jar.name)
for path in sorted((pack / 'kubejs').rglob('*')):
    if path.is_file() and path.suffix in ('.js', '.json'):
        if resources.search(path.as_posix()) or any(ref in path.read_bytes() for ref in refs):
            print('script', path.relative_to(pack))
print(f'{counts[0]} JARs including nested; {counts[1]} classes')
