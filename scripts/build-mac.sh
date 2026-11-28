#!/bin/bash
# Builds release/Overlay.dmg: package with electron-builder, ad-hoc sign, wrap in a drag-to-Applications DMG.
# - electron-builder's own ad-hoc signing passes --timestamp, which fails on recent macOS, so we sign here.
# - Folders synced by iCloud (like Desktop) keep adding Finder metadata that codesign rejects, so the app is
#   copied to a temp folder without extended attributes and signed there.
set -euo pipefail
cd "$(dirname "$0")/.."

npm run build
npx electron-builder --mac dir --config.mac.identity=null

STAGE="$(mktemp -d)/Overlay"
mkdir -p "$STAGE"
trap 'rm -rf "$(dirname "$STAGE")"' EXIT
ditto --norsrc --noextattr --noqtn release/mac-arm64/Overlay.app "$STAGE/Overlay.app"
codesign --force --deep --sign - --identifier com.overlay.ai "$STAGE/Overlay.app"
codesign --verify --deep --strict "$STAGE/Overlay.app"
echo "signed: $(codesign -dv "$STAGE/Overlay.app" 2>&1 | grep -E '^Identifier=')"

ln -s /Applications "$STAGE/Applications"
rm -rf release/Overlay.dmg release/Overlay.app release/mac-arm64
hdiutil create -quiet -volname "Overlay" -srcfolder "$STAGE" -fs HFS+ -format UDZO -ov release/Overlay.dmg
ditto --norsrc --noextattr --noqtn "$STAGE/Overlay.app" release/Overlay.app
echo "built: release/Overlay.dmg ($(du -h release/Overlay.dmg | cut -f1)) and release/Overlay.app"
