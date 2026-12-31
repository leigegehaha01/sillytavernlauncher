#!/bin/bash
# Build the arm64 Android runtime on an Apple Silicon Mac. Writes only to a
# new output directory. Review before copying the files to the Android app.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
export NDK="${ANDROID_NDK_ROOT:-${ANDROID_HOME:?Set ANDROID_HOME}/ndk/28.2.13676358}"
export TC="$NDK/toolchains/llvm/prebuilt/darwin-x86_64"
[[ "$(uname -sm)" = "Darwin arm64" ]] || { echo "Requires macOS arm64" >&2; exit 1; }
[[ -x "$TC/bin/aarch64-linux-android24-clang++" ]] || exit 1
py="$(command -v python3.11)"
out="${1:?Usage: build.sh NEW_OUTPUT_DIR}"
mkdir "$out"
out="$(cd "$out" && pwd)"
work="$(mktemp -d "${TMPDIR:-/tmp}/tavern-node.XXXXXXXX")"
trap 'rm -rf "$work"' EXIT
cd "$work"
rev=959b6e8637c86fb1f63f1aaf72adc86c7e8c335d
if [[ -n "${NODE_MOBILE_ARCHIVE:-}" ]]; then
    cp "$NODE_MOBILE_ARCHIVE" node-mobile.tar.gz
else
    curl -fsSL --retry 3 "https://api.github.com/repos/nodejs-mobile/nodejs-mobile/tarball/$rev" -o node-mobile.tar.gz
fi
echo '8d6e8d8377b50d459e688af47ba0b60938a731c33f6d5d4d8270ce3b99158857  node-mobile.tar.gz' | shasum -a 256 -c -
mkdir core python
tar xzf node-mobile.tar.gz --strip-components=1 -C core
# configure selects the first Python 3.12 it finds, but this GYP uses distutils.
for cmd in python python3 python3.11 python3.12; do ln -s "$py" "python/$cmd"; done
export PATH="$work/python:$PATH"
export LDFLAGS="-Wl,-z,max-page-size=16384 -Wl,-z,common-page-size=16384"
export LDFLAGS_host=""
export AR="$TC/bin/llvm-ar"
(
    cd core
    export PATH="$TC/bin:$PATH"
    export GYP_GENERATORS=make CFLAGS=-fPIC CXXFLAGS=-fPIC AR_host=/usr/bin/ar
    ./android-configure "$NDK" 24 arm64
)
python3.11 "$here/patch-source.py"
cp "$here/host-ar.sh" .
chmod +x host-ar.sh
export CC="$TC/bin/aarch64-linux-android24-clang"
export CXX="$TC/bin/aarch64-linux-android24-clang++"
export CC_host=/usr/bin/clang CXX_host=/usr/bin/clang++ LINK_host=/usr/bin/clang++ AR_host="$TC/bin/llvm-ar"
# Avoid zlib's legacy fdopen macro in the host SDK. Do not define it for Android.
export CFLAGS_host="-Dfdopen=fdopen" CXXFLAGS_host="-Dfdopen=fdopen"
(
    cd core
    make -j"${JOBS:-3}" "AR.host=$work/host-ar.sh"
    HEADERS_ONLY=1 python3.11 tools/install.py install "$out" ""
)
"$TC/bin/llvm-strip" --strip-unneeded -o "$out/libnode.so" core/out/Release/libnode.so
cp "$TC/sysroot/usr/lib/aarch64-linux-android/libc++_shared.so" "$out/"
cp core/LICENSE "$out/LICENSE.node"
"$TC/bin/llvm-readelf" -l "$out/libnode.so" | grep LOAD
shasum -a 256 "$out"/*.so
