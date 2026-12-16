#!/bin/bash
# 需要先安装 XcodeGen: brew install xcodegen
set -e
cd "$(dirname "$0")"
./sync-resources.sh
xcodegen generate
echo "Open TavernMobile.xcodeproj with Xcode to build for iOS (requires Xcode + Apple Developer signing)."
