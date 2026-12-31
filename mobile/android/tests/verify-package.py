"""Offline check of mobile UI, bundled ST, patches and prebuilt assets.

Run after copying mobile/www and generating the Android ST assets:
  python3 mobile/android/tests/verify-package.py
Pass an APK and/or AAB path to check the packaged files instead.
Requires Node.js for syntax checks. No SDK, key material or device needed.
"""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile
import json
import struct
import subprocess
import sys

ANDROID = Path(__file__).resolve().parents[1]
ASSETS = ANDROID / 'app/src/main/assets'
UI = ANDROID.parent / 'www'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def syntax_check(source):
    subprocess.run(['node', '--input-type=module', '--check'], input=source, check=True)


def check_assets(read):
    for directory, prefix in ((UI, 'www/'), (ASSETS / 'st-patches', 'st-patches/')):
        for path in directory.rglob('*'):
            if not path.is_file() or path.name.startswith('.'):
                continue
            name = prefix + path.relative_to(directory).as_posix()
            data = read(name)
            require(data == path.read_bytes(), 'Stale package resource ' + name)
            if path.suffix == '.mjs':
                syntax_check(data)

    call = 'builtin-extensions/tavern-realtime-voice-chat/'
    for name in ('manifest.json', 'index.js', 'lib.js', 'style.css', 'LICENSE', 'README.md'):
        data = read(call + name)
        require(data == (ASSETS / call / name).read_bytes(), 'Stale voice call file ' + name)
        if name.endswith('.js'):
            syntax_check(data)
    require(read('voice-call-stock.json') == (ASSETS / 'voice-call-stock.json').read_bytes(),
            'Missing voice call upgrade hashes')

    extension = 'builtin-extensions/JS-Slash-Runner/manifest.json'
    require(json.loads(read(extension))['auto_update'] is False,
            'Bundled extension cannot run git on Android')

    manifest = json.loads(read('st-prebuilt/manifest.json'))
    required = {'launcher-entry.js', 'launcher-main.js', 'lib.js', 'lib.js.LICENSE.txt'}
    require(required == set(manifest['files']), 'Incomplete prebuilt library')
    for name, digest in manifest['files'].items():
        data = read('st-prebuilt/' + name)
        require(sha256(data).hexdigest() == digest, 'Prebuilt file mismatch ' + name)
        if name.endswith('.js'):
            syntax_check(data)

    with ZipFile(BytesIO(read('sillytavern.zip'))) as st:
        require(json.loads(st.read('package.json'))['version'] == manifest['version'],
                'Prebuilt version mismatch')
        sources = {'package.json', 'server.js', 'src/server-main.js',
                   'src/middleware/webpack-serve.js', 'webpack.config.js',
                   'public/lib.js', 'node_modules/webpack/package.json'}
        require(sources <= set(manifest['sources']), 'Missing ST source signatures')
        for name, digest in manifest['sources'].items():
            require(sha256(st.read(name)).hexdigest() == digest,
                    'Prebuilt library does not match ST source ' + name)

        # Verify the stock-only memory optimization will take effect in this build.
        tokenizer = sha256(st.read('src/endpoints/tokenizers.js')).hexdigest()
        compatibility = ANDROID / 'app/src/main/java/com/tavern/launcher/mobile/StMobileCompatibility.java'
        require(tokenizer in compatibility.read_text(encoding='utf-8'),
                'Review the tokenizer optimization against the new bundled ST source')

        # Simulate LauncherChat.install on the APK inputs, including upgrades
        # where one or more patches may already be present.
        edits = json.loads(read('st-patches/launcher-chat.json'))
        staged = {}
        for edit in edits:
            name = edit['file']
            text = staged.get(name)
            if text is None:
                text = st.read(name).decode().replace('\r\n', '\n')
            if edit['replace'] not in text:
                require(text.count(edit['anchor']) == 1, 'Cannot apply chat patch to ' + name)
                text = text.replace(edit['anchor'], edit['replace'])
            staged[name] = text
        for text in staged.values():
            syntax_check(text.encode())
    print('Verified mobile UI, ST patches, stock tokenizer and prebuilt library.')


def check_native(data, name):
    """Require ELF64 little-endian AArch64 and 16 KiB compatible load segments."""
    require(data[:6] == b'\x7fELF\x02\x01' and struct.unpack_from('<H', data, 18)[0] == 183,
            'Invalid arm64 ELF: ' + name)
    phoff = struct.unpack_from('<Q', data, 32)[0]
    stride, count = struct.unpack_from('<HH', data, 54)
    require(stride >= 56 and phoff + count * stride <= len(data), 'Invalid ELF headers: ' + name)
    loads = 0
    for i in range(count):
        kind, _, offset, vaddr, _, _, _, align = struct.unpack_from('<II6Q', data, phoff + i * stride)
        if kind == 1:  # PT_LOAD
            loads += 1
            require(align >= 16384 and (vaddr - offset) % 16384 == 0,
                    f'{name} has a load segment incompatible with 16 KiB pages (align={align})')
    require(loads, 'Missing ELF load segment: ' + name)


def check_archive(path):
    print('Checking', path)
    prefix = 'base/' if path.suffix.lower() == '.aab' else ''
    with ZipFile(path) as archive:
        require(archive.testzip() is None, 'Corrupted package')
        for library in ('libtavern_node.so', 'libc++_shared.so', 'libnode.so'):
            entry = prefix + 'lib/arm64-v8a/' + library
            check_native(archive.read(entry), library)
        check_assets(lambda name: archive.read(prefix + 'assets/' + name))


if __name__ == '__main__':
    if len(sys.argv) == 1:
        check_assets(lambda name: (ASSETS / name).read_bytes())
    for arg in sys.argv[1:]:
        check_archive(Path(arg))
