#!/usr/bin/env python3
"""Stage a checksum-pinned Node.js distribution for the Tauri target."""
import argparse
import hashlib
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

VERSION = "22.24.0"
# SHA-256 from https://nodejs.org/dist/v22.24.0/SHASUMS256.txt
ARCHIVES = {
    "win-arm64": "05f458a6f16a9f035b1ee8e007416892b081fc3e3ce89f8f60feba99a8efae61",
    "win-x64": "4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366",
    "darwin-arm64": "3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b",
    "darwin-x64": "c31d8e8e0312aa534472f9bbc08745cc00df11ec32038a29a52c34a486478741",
    "linux-x64": "041b90ba23e6cdf953295aa9eb437e4eba1e161eb492d52b63c1860ae428a463",
}
RESOURCE = Path(__file__).resolve().parents[1] / "src-tauri" / "resources" / "node"


def digest(file):
    sha = hashlib.sha256()
    with file.open("rb") as src:
        for chunk in iter(lambda: src.read(1024 * 1024), b""):
            sha.update(chunk)
    return sha.hexdigest()


def prepare(target, archive, dest):
    if dest.exists() and (not dest.is_dir() or dest.is_symlink() or
                          any(p.name != ".gitkeep" for p in dest.iterdir())):
        raise SystemExit(f"Move the previous runtime aside before preparing {dest}")
    dest.parent.mkdir(parents=True, exist_ok=True)
    windows = target.startswith("win-")
    name = f"node-v{VERSION}-{target}"
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        if archive is None:
            archive = Path(tmp) / (name + (".zip" if windows else ".tar.gz"))
            url = f"https://nodejs.org/dist/v{VERSION}/{archive.name}"
            subprocess.run(["curl", "-fsSL", "--retry", "3", "--max-time", "600",
                            "-o", str(archive), url], check=True)
        if digest(archive) != ARCHIVES[target]:
            raise SystemExit(f"Node.js v{VERSION} {target} checksum mismatch")
        if windows:
            with zipfile.ZipFile(archive) as z:
                z.extractall(tmp)
        else:
            subprocess.run(["tar", "-xzf", str(archive), "-C", tmp], check=True)
        root = Path(tmp) / name
        binary = root / ("node.exe" if windows else "bin/node")
        npm = root / ("node_modules" if windows else "lib/node_modules") / "npm/bin/npm-cli.js"
        if not binary.is_file() or not npm.is_file():
            raise SystemExit("Node.js or npm missing from archive")
        if not windows:
            # Tauri copies symlinks as plain files. Keep npm's relative imports intact.
            for cmd in ("npm", "npx", "corepack"):
                wrapper = root / "bin" / cmd
                link = wrapper.readlink().as_posix()
                if not link.startswith("../lib/node_modules/"):
                    raise SystemExit(f"Unexpected {cmd} link")
                wrapper.unlink()
                wrapper.write_text(
                    '#!/bin/sh\nB="$(cd "$(dirname "$0")" && pwd)"\n'
                    'export PATH="$B:$PATH"\nexec "$B/node" "$B/' + link + '" "$@"\n',
                    encoding="utf-8",
                )
                wrapper.chmod(0o755)
        if dest.exists():
            if (dest / ".gitkeep").is_file():
                shutil.copy2(dest / ".gitkeep", root / ".gitkeep")
                (dest / ".gitkeep").unlink()
            dest.rmdir()
        root.rename(dest)
        print(f"Prepared Node.js v{VERSION} for {target} at {dest}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", choices=ARCHIVES)
    parser.add_argument("--archive", type=Path, help="Local official .zip or .tar.gz")
    parser.add_argument("--dest", type=Path, default=RESOURCE)
    args = parser.parse_args()
    prepare(args.target, args.archive, args.dest)
