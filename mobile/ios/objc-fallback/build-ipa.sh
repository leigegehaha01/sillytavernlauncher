#!/usr/bin/env bash
# Build an unsigned/ad-hoc signed iOS IPA for 酒馆一键启动器 Tavern Launcher
# without Xcode, using Apple Command Line Tools clang + an iPhoneOS SDK
# (e.g. theos/sdks iPhoneOS16.5.sdk) + NodeMobile.xcframework.
#
# Usage:
#   SDK=/path/to/iPhoneOS16.5.sdk ./build-ipa.sh
# Prerequisites:
#   - mobile/ios/NodeMobile.xcframework (nodejs-mobile v18.20.4 iOS)
#   - mobile/ios/TavernMobile/SillyTavern (patched ST 1.19.1 resources)
#   - mobile/ios/TavernMobile/www (shared mobile UI)
#   - mobile/ios/TavernMobile/Resources/st_config.yaml
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
IOS_DIR="$(cd "$HERE/.." && pwd)"
SDK="${SDK:?Set SDK=/path/to/iPhoneOS16.5.sdk}"
FW="$IOS_DIR/NodeMobile.xcframework/ios-arm64"
APP_SRC="$IOS_DIR/TavernMobile"
BUILD="$HERE/build"
APP="$BUILD/Payload/TavernMobile.app"

FLAGS=(-target arm64-apple-ios15.0 -isysroot "$SDK" -miphoneos-version-min=15.0 -fobjc-arc -fmodules -I"$HERE" -F"$FW")

rm -rf "$BUILD"
mkdir -p "$APP/Frameworks"
cd "$HERE"
for f in NodeRunner TavernManager ViewController WebPageViewController AppDelegate main; do
  clang++ "${FLAGS[@]}" -c "$f.mm" -o "$BUILD/$f.o"
done
clang++ "${FLAGS[@]}" "$BUILD"/*.o \
  -framework UIKit -framework WebKit -framework Foundation \
  -framework UniformTypeIdentifiers -framework CoreGraphics -framework NodeMobile \
  -Wl,-rpath,@executable_path/Frameworks -o "$APP/TavernMobile"

cp -R "$FW/NodeMobile.framework" "$APP/Frameworks/"
cp -R "$APP_SRC/SillyTavern" "$APP/SillyTavern"
cp -R "$APP_SRC/www" "$APP/www"
cp "$APP_SRC/Resources/st_config.yaml" "$APP/st_config.yaml"
printf 'APPL????' > "$APP/PkgInfo"

python3 - "$APP/Info.plist" <<'PY'
import plistlib, sys
src = 'TavernMobile/Info.plist'
p = plistlib.load(open(src, 'rb'))
p['CFBundleExecutable'] = 'TavernMobile'
p['CFBundleIdentifier'] = 'com.tavern.launcher.mobile'
p['CFBundleShortVersionString'] = '3.0.0'
p['CFBundleVersion'] = '30000'
p['CFBundleDisplayName'] = '酒馆一键启动器'
p['CFBundleName'] = 'TavernMobile'
p['MinimumOSVersion'] = '15.0'
p['CFBundleIconFiles'] = ['AppIcon60x60@2x.png', 'AppIcon60x60@3x.png']
p['CFBundleIcons'] = {'CFBundlePrimaryIcon': {'CFBundleIconFiles': ['AppIcon60x60'], 'CFBundleIconName': 'AppIcon'}}
plistlib.dump(p, open(sys.argv[1], 'wb'), fmt=plistlib.FMT_BINARY)
PY

python3 - "$APP" <<'PY'
from PIL import Image
import sys
app = sys.argv[1]
src = 'TavernMobile/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png'
im = Image.open(src).convert('RGB')
for name, size in [('AppIcon60x60@2x.png', 120), ('AppIcon60x60@3x.png', 180), ('AppIcon1024.png', 1024)]:
    im.resize((size, size), Image.LANCZOS).save(app + '/' + name)
PY

codesign --force --sign - --timestamp=none "$APP/Frameworks/NodeMobile.framework"
codesign --force --sign - --timestamp=none "$APP"
codesign --verify --deep --strict "$APP"
cd "$BUILD"
rm -f Tavern-Deepseek-3.0.0-ios-unsigned.ipa
zip -qry Tavern-Deepseek-3.0.0-ios-unsigned.ipa Payload
echo "Built: $BUILD/Tavern-Deepseek-3.0.0-ios-unsigned.ipa"
