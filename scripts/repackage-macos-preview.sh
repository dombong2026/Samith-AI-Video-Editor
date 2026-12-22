#!/bin/bash
# Repackage only the already-verified v0.0.1 CI disk image.
set -euo pipefail
source_dmg="${1:?source DMG}"
dest="${2:?output DMG}"
arch="${3:?arm64 or x86_64}"
[[ "$arch" == arm64 || "$arch" == x86_64 ]] || exit 2
[[ -f "$source_dmg" ]] || exit 1
[[ ! -e "$dest" ]] || { echo "Refusing to overwrite destination" >&2; exit 1; }
scratch="$(mktemp -d "${TMPDIR:-/tmp}/samith-repack.XXXXXX")"
mount="$scratch/mount"
stage="$scratch/stage"
mkdir -p "$mount" "$stage"
attached=0
cleanup() {
  if [[ "$attached" == 1 ]]; then hdiutil detach "$mount" >/dev/null 2>&1 || hdiutil detach -force "$mount" >/dev/null 2>&1 || true; fi
  rm -rf "$scratch"
}
trap cleanup EXIT
hdiutil verify "$source_dmg"
hdiutil attach "$source_dmg" -mountpoint "$mount" -readonly -nobrowse
attached=1
app="$stage/Samith AI Video Editor.app"
ditto "$mount/Samith AI Video Editor.app" "$app"
exe_name="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist")"
[[ "$exe_name" != */* && -n "$exe_name" ]] || exit 1
exe="$app/Contents/MacOS/$exe_name"
[[ -x "$exe" ]] || { echo "Source DMG executable is missing or not executable" >&2; exit 1; }
lipo "$exe" -verify_arch "$arch"
echo "Original app signature diagnostics:"
codesign -d --verbose=4 "$app" 2>&1 || true
codesign --verify --deep --strict --verbose=2 "$app" || echo "Original signature failed strict verification"
# Sign the bundle in its staging directory; this is an ad-hoc developer
# signature, not an Apple Developer ID signature or notarization.
codesign --force --sign - --timestamp=none "$app"
codesign --verify --deep --strict --verbose=2 "$app"
ln -s /Applications "$stage/Applications"
hdiutil detach "$mount"
attached=0
hdiutil create -volname "Samith AI Video Editor" -srcfolder "$stage" -format UDZO "$dest"
bash scripts/verify-macos-dmg.sh "$dest" "$arch" preview
