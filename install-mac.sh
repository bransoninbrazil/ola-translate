#!/bin/bash
# 打包成 /Applications/Ola 翻译.app 并放进程序坞（不影响旧版「葡语实时翻译」）
set -e
cd "$(dirname "$0")"
export ELECTRON_MIRROR="${ELECTRON_MIRROR:-https://npmmirror.com/mirrors/electron/}"
export ELECTRON_BUILDER_BINARIES_MIRROR="${ELECTRON_BUILDER_BINARIES_MIRROR:-https://npmmirror.com/mirrors/electron-builder-binaries/}"
export CSC_IDENTITY_AUTO_DISCOVERY=false
npm install
mkdir -p dist && touch dist/.metadata_never_index   # 不让聚焦搜索收录构建副本
npm run dist
APP_SRC=$(ls -d dist/mac*/*.app | head -1)
APP_NAME=$(basename "$APP_SRC")
pkill -f "$APP_NAME/Contents/MacOS" 2>/dev/null || true
rm -rf "/Applications/$APP_NAME"
cp -R "$APP_SRC" /Applications/
xattr -cr "/Applications/$APP_NAME"
codesign --force --deep --sign - "/Applications/$APP_NAME"
rm -rf "$APP_SRC"   # 装好后删掉 dist 里的构建副本，免得聚焦搜索出现多个
# 加到程序坞（已存在就跳过）
if ! defaults read com.apple.dock persistent-apps | grep -q "$APP_NAME"; then
  defaults write com.apple.dock persistent-apps -array-add "<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>/Applications/$APP_NAME</string><key>_CFURLStringType</key><integer>0</integer></dict></dict></dict>"
  killall Dock
fi
echo "✅ 已安装到 /Applications/$APP_NAME 并加入程序坞"
open "/Applications/$APP_NAME"
