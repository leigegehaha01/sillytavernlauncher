#!/bin/bash
# 同步共享移动端网页 UI 与内置 SillyTavern 资源到 iOS 工程
set -e
cd "$(dirname "$0")"
rm -rf TavernMobile/www TavernMobile/SillyTavern
cp -R ../www TavernMobile/www
cp -R ../../src-tauri/resources/sillytavern-1.19.1 TavernMobile/SillyTavern
mkdir -p TavernMobile/Resources
cp ../android/app/src/main/assets/st_config.yaml TavernMobile/Resources/st_config.yaml
echo "iOS resources synced"
