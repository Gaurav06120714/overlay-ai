#!/bin/bash
# Builds release/Overlay.dmg: package with electron-builder, ad-hoc sign, wrap in a drag-to-Applications DMG.
# electron-builder's own ad-hoc signing passes --timestamp, which fails on recent macOS, so we sign here.
set -euo pipefail
cd "$(dirname "$0")/.."

npm run build
npx electron-builder --mac dir --config.mac.identity=null

APP="release/mac-arm64/Overlay.app"
xattr -cr "$APP"                                   # Finder/iCloud metadata breaks codesign
codesign --force --deep --sign - --identifier com.overlay.ai "$APP"
codesign --verify --deep --strict "$APP"
echo "signed: $(codesign -dv "$APP" 2>&1 | grep -E '^Identifier=')"

STAGE="release/dmg"
rm -rf "$STAGE" release/Overlay.dmg
mkdir -p "$STAGE"
mv "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
hdiutil create -quiet -volname "Overlay" -srcfolder "$STAGE" -fs HFS+ -format UDZO -ov release/Overlay.dmg
mv "$STAGE/Overlay.app" release/
rm -rf "$STAGE" release/mac-arm64
echo "built: release/Overlay.dmg ($(du -h release/Overlay.dmg | cut -f1)) and release/Overlay.app"
