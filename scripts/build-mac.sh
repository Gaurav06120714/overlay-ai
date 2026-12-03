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
# Sign with the fixed "Overlay Code Signing" identity when this Mac has it (~/.overlay-signing, made once, never
# in git). Its signature stays the same across builds, so macOS keeps trusting updates with the app's saved keys
# ("Overlay Safe Storage") instead of asking for the login password after every update. Ad-hoc otherwise.
SIGN_KC="$HOME/.overlay-signing/overlay.keychain-db"
if [ -f "$SIGN_KC" ]; then
  security unlock-keychain -p "$(cat "$HOME/.overlay-signing/pass")" "$SIGN_KC"
  SIGN_ID="$(security find-identity -p codesigning "$SIGN_KC" | awk '/Overlay Code Signing/{print $2; exit}')"
  codesign --force --deep --keychain "$SIGN_KC" --sign "$SIGN_ID" --identifier com.overlay.ai "$STAGE/Overlay.app"
else
  echo "warning: no ~/.overlay-signing keychain; ad-hoc signing (users get a keychain prompt after updating)"
  codesign --force --deep --sign - --identifier com.overlay.ai "$STAGE/Overlay.app"
fi
codesign --verify --deep --strict "$STAGE/Overlay.app"
echo "signed: $(codesign -dv "$STAGE/Overlay.app" 2>&1 | grep -E '^Identifier=')"

ln -s /Applications "$STAGE/Applications"
rm -rf release/Overlay.dmg release/Overlay.app release/mac-arm64
hdiutil create -quiet -volname "Overlay" -srcfolder "$STAGE" -fs HFS+ -format UDZO -ov release/Overlay.dmg
ditto --norsrc --noextattr --noqtn "$STAGE/Overlay.app" release/Overlay.app
echo "built: release/Overlay.dmg ($(du -h release/Overlay.dmg | cut -f1)) and release/Overlay.app"
