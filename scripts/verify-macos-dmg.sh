#!/bin/bash
# Verify the app *inside* the final disk image, not just the build directory.
set -euo pipefail

dmg="${1:?usage: verify-macos-dmg.sh <image.dmg> <arm64|x86_64> <preview|notarized>}"
arch="${2:?expected architecture}"
mode="${3:-preview}"
[[ "$arch" == arm64 || "$arch" == x86_64 ]] || exit 2
[[ "$mode" == preview || "$mode" == notarized ]] || exit 2
[[ -f "$dmg" ]] || { echo "Missing DMG: $dmg" >&2; exit 1; }
scratch="$(mktemp -d "${TMPDIR:-/tmp}/samith-verify.XXXXXX")"
mount="$scratch/mount"
mkdir -p "$mount" "$scratch/install"
pid=""
attached=0
cleanup() {
  if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  if [[ "$attached" == 1 ]]; then hdiutil detach "$mount" >/dev/null 2>&1 || hdiutil detach -force "$mount" >/dev/null 2>&1 || true; fi
  rm -rf "$scratch"
}
trap cleanup EXIT

hdiutil verify "$dmg"
hdiutil attach "$dmg" -mountpoint "$mount" -readonly -nobrowse
attached=1
app="$mount/Samith AI Video Editor.app"
[[ -d "$app" ]] || { echo "Expected app bundle is missing" >&2; exit 1; }
exe_name="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist")"
[[ "$exe_name" != */* && -n "$exe_name" ]] || exit 1
exe="$app/Contents/MacOS/$exe_name"
[[ -x "$exe" ]] || { echo "Missing executable permission: $exe" >&2; exit 1; }
lipo "$exe" -verify_arch "$arch"
file "$exe"
codesign --verify --deep --strict --verbose=2 "$app"
codesign -d --verbose=4 "$app" 2>&1
if [[ "$mode" == notarized ]]; then
  xcrun stapler validate "$app"
  spctl --assess --type execute --verbose=4 "$app"
else
  echo "Developer preview: Gatekeeper trust is not guaranteed for ad-hoc signatures."
  spctl --assess --type execute --verbose=4 "$app" || echo "Gatekeeper does not trust this developer preview (expected without notarization)."
fi

# Test the installed app from a temporary copy on the matching host; don't
# strip quarantine or modify security settings. This is a local runner smoke
# test, not proof of acceptance of an internet-downloaded app.
if [[ "$(uname -m)" == "$arch" ]]; then
  installed="$scratch/install/Samith AI Video Editor.app"
  ditto "$app" "$installed"
  codesign --verify --deep --strict --verbose=2 "$installed"
  "$installed/Contents/MacOS/$exe_name" >"$scratch/launch.log" 2>&1 &
  pid=$!
  sleep 8
  if ! kill -0 "$pid" 2>/dev/null; then
    cat "$scratch/launch.log" >&2
    echo "Application exited during launch smoke test" >&2
    exit 1
  fi
  echo "Application process remained running during launch smoke test."
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  pid=""
else
  echo "Native launch smoke test requires host architecture $arch" >&2
  exit 1
fi
shasum -a 256 "$dmg"
echo "PASS: disk image, architecture, executable, signature and native launch checks"
