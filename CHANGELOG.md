# Changelog

## v0.0.1 preview packaging revision 2

- Explicit ad-hoc macOS signing for developer previews, no security override.
- Publish only installer images rather than loose app bundles; verify mounted DMG, CPU architecture, executable permission, app signature and local launch.
- Optional protected Developer ID notarization workflow for a future production release.

## v0.0.1 — Initial developer MVP

- Original desktop workspace with English/Khmer locale selection.
- Custom ordered clip timeline and source/proxy preview, project JSON save/load, manual captions.
- FFmpeg media tools and MP4 output, five aspect ratios, local SRT export and optional burn-in.
- Optional whisper.cpp speech recognition, reviewable silence/scene detection.
- Windows/macOS verification and release-candidate workflows; no automatic merge or release.
