#!/bin/bash
# One-line installer for Overlay (macOS, Apple Silicon):
#   curl -fsSL https://raw.githubusercontent.com/Gaurav06120714/overlay-ai/main/install.sh | bash
# Downloads the latest release, copies Overlay.app to /Applications and opens it.
set -euo pipefail

[[ "$(uname)" == "Darwin" ]] || { echo "Overlay is macOS-only."; exit 1; }
[[ "$(uname -m)" == "arm64" ]] || { echo "This build is for Apple Silicon Macs (M1 or newer). Build from source on Intel: see the README."; exit 1; }

URL="https://github.com/Gaurav06120714/overlay-ai/releases/latest/download/Overlay.dmg"
TMP="$(mktemp -d)"
MNT=""
cleanup() { [[ -n "$MNT" ]] && hdiutil detach -quiet "$MNT" 2>/dev/null; rm -rf "$TMP"; }
trap cleanup EXIT

echo "Downloading Overlay…"
curl -fL --progress-bar -o "$TMP/Overlay.dmg" "$URL"

MNT="$(hdiutil attach -nobrowse -readonly "$TMP/Overlay.dmg" | tail -1 | awk -F'\t' '{print $NF}')"
osascript -e 'quit app "Overlay"' >/dev/null 2>&1 || true
rm -rf /Applications/Overlay.app
cp -R "$MNT/Overlay.app" /Applications/
# The app isn't notarized by Apple (no paid developer account). Downloads from this script aren't
# quarantined, but clear the flag in case, so macOS doesn't block the first launch.
xattr -dr com.apple.quarantine /Applications/Overlay.app 2>/dev/null || true

open /Applications/Overlay.app
echo "Overlay is installed in /Applications. Finish the setup window that just opened."
