"""Direct-reference audit of PW2's installed mods and nested JARs (no extraction)."""
from io import BytesIO
from pathlib import Path
from sys import argv
from zipfile import ZipFile

terms = (b'vectorwing/farmersdelight/common/network/ModNetworking', b'farmersdelight:main')
jars = classes = 0
def scan(source, name):
    global jars, classes
    with ZipFile(source) as z:
        jars += 1
        for path in z.namelist():
            if path.endswith('.jar'):
                scan(BytesIO(z.read(path)), name + '!' + path)
            elif path.endswith('.class'):
                classes += 1
                value = z.read(path)
                if any(term in value for term in terms):
                    print(name + '!' + path)
for jar in sorted(Path(argv[1]).glob('*.jar')):
    scan(jar, jar.name)
print(f'JARs={jars} classes={classes}')
