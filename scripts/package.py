"""Build the public, unpack-and-load ZIP from a freshly built dist/."""

import hashlib
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
OUT = ROOT / 'output/release'


def read_json(path):
    return json.loads((ROOT / path).read_text(encoding='utf-8'))


def package():
    version = read_json('package.json')['version']
    lock = read_json('package-lock.json')
    manifest = read_json('dist/manifest.json')
    if not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', version) or not (
        version == lock['version'] == lock['packages']['']['version'] == manifest['version']
        and manifest == read_json('public/manifest.json')
    ):
        raise ValueError('Check package, lockfile and manifest versions')

    # Never recursively package a workspace, a profile, or the output directory.
    files = {
        'manifest.json', 'home.js', 'home.css', 'bridge.js', 'flight.svg',
        'options.html', 'popup.html', 'icon-16.png', 'icon-32.png',
        'icon-48.png', 'icon-128.png',
    }
    for page in ('options.html', 'popup.html'):
        html = (DIST / page).read_text(encoding='utf-8')
        for ext in ('js', 'css'):
            asset, = re.findall(rf'"/(assets/ui-[\w-]+\.{ext})"', html)
            files.add(asset)
    paths = list(DIST.rglob('*'))
    if any(p.is_symlink() for p in paths) or files != {
        p.relative_to(DIST).as_posix() for p in paths if p.is_file()
    }:
        raise ValueError('Unexpected files or missing assets in dist; rebuild first')

    folder = 'BiliRoaming-Web'
    entries = {f'{folder}/{name}': (DIST / name).read_bytes() for name in sorted(files)}
    guide = (ROOT / 'docs/install.txt').read_text(encoding='utf-8').format(version=version)
    entries['安装说明.txt'] = guide.replace('\n', '\r\n').encode('utf-8-sig')
    entries['Vue-LICENSE.txt'] = (ROOT / 'node_modules/vue/LICENSE').read_bytes()

    OUT.mkdir(parents=True, exist_ok=True)
    target = OUT / f'{folder}-{version}.zip'
    with ZipFile(target, 'w', compression=ZIP_DEFLATED) as archive:
        for name, data in entries.items():
            archive.writestr(name, data)
    with ZipFile(target) as archive:
        if {n: archive.read(n) for n in archive.namelist()} != entries:
            raise ValueError('ZIP verification failed')
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    target.with_suffix('.zip.sha256').write_text(
        f'{digest}  {target.name}\n', encoding='ascii', newline='\n'
    )
    print(target.name, digest)


if __name__ == '__main__':
    package()
