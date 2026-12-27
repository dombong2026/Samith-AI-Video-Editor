# Samith AI Video Editor

**Version:** v0.0.1 (developer MVP) · **Author:** [Ton Samith](https://tonsamith.com) · **License:** Apache-2.0 (original source, dependency review pending)

Samith AI Video Editor is a free, offline-first, cross-platform desktop editor for Windows and macOS. An original React/TypeScript interface and Rust/FFmpeg media engine let creators assemble, trim and resize videos, prepare captions, detect silence and scene boundaries, and export social-media-ready clips without a paid AI API. Optional whisper.cpp transcription runs locally using a model the user supplies.

## Current developer MVP

- Native file dialogs, multiple video import, media library, non-destructive sequential timeline, clip trim/split/delete/reorder, undo/redo and volume controls.
- Source video/audio playback in the system webview, with optional H.264 preview proxies.
- Manual captions, local Whisper transcription (multilingual model needed for Khmer), SRT export and optional subtitle burn-in.
- Reviewable silence and scene detections; applying edits is optional and undoable.
- Project JSON save/load; original files remain untouched.
- MP4 H.264/AAC with 24/30/60 fps and 16:9, 9:16, 1:1, 4:5 and 19:6 letterboxed canvas presets.
- English and Khmer UI strings. Khmer translation/rendering and recognition quality need native-speaker validation.

This is a reviewable source-code MVP, not a production release or signed installer. The timeline is sequential with linked video/audio and clip-relative caption tracks; overlapping tracks, transitions, independent audio mixing, smart subject tracking and general-purpose generative AI are later work. Preview uses the platform webview and is not guaranteed frame-exact. There is no autosave, cancel/pause, built-in model downloader, 4K tier, or hardware-accelerated export yet.

## Prerequisites

1. Node.js 22.13+ and current stable Rust.
2. [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your development OS:
   - Windows: Visual Studio C++ Build Tools, Windows SDK and WebView2.
   - macOS: Xcode Command Line Tools.
3. Install **FFmpeg and FFprobe** locally with an H.264 `libx264` encoder and AAC encoder (and libass's `subtitles` filter for caption burn-in). This app does not distribute these binaries. Consult [FFmpeg downloads](https://ffmpeg.org/download.html).
   - Windows: add the directory containing `ffmpeg.exe` and `ffprobe.exe` to PATH; restart the app.
   - macOS: install using a trusted package manager. The application checks PATH and common Homebrew locations.
   - Advanced: `SAMITH_FFMPEG` and `SAMITH_FFPROBE` can point to full executable paths.
4. Optional: install/build [whisper.cpp](https://github.com/ggml-org/whisper.cpp) and obtain a multilingual GGML model (`.bin`). Set `SAMITH_WHISPER_CLI`, install `whisper-cli` in PATH, or choose the executable in the AI panel. Choose the model via the file dialog. No API keys needed.

## Run from source

```sh
git clone https://github.com/dombong2026/Samith-AI-Video-Editor.git
cd Samith-AI-Video-Editor
npm ci
npm run dev
```

The dev command generates icons from the original SVG and launches the Tauri desktop window. A browser-only Vite preview is not a real editor: import, project persistence, AI and export require the native window.

```sh
npm test
npm run build
cargo test --manifest-path crates/editor-core/Cargo.toml
# Requires installed FFmpeg with libx264/AAC:
cargo test --manifest-path crates/editor-core/Cargo.toml -- --ignored
npm run desktop:build
```

Build outputs appear under `apps/desktop/src-tauri/target/release/bundle/`. Windows/macOS build and installer verification are performed by CI; unsigned artifacts may require platform security approval. Do not distribute installers before the license and signing audit is complete.

## Quick start

1. Open the desktop app; Settings shows FFmpeg, FFprobe and H.264 encoder status.
2. Import one or more source videos. Imported clips are appended in order; click a clip to select it.
3. Seek on the ruler, split, trim, move or remove clips. Undo restores edits without changing source files.
4. Select a canvas ratio and fps. The video is fitted with letterboxing, not cropped.
5. Add/edit captions in Inspector, or select a model/executable in AI and generate captions. Review Khmer/English text before export.
6. Optionally detect silence/scenes and apply suggested cuts.
7. Save a `.samith.json` project; use Settings to export SRT or switch caption burn-in; export MP4.

See [architecture](docs/ARCHITECTURE.md), [roadmap](docs/ROADMAP.md), [AI models](docs/AI-MODELS.md), [testing](docs/TESTING.md) and [licensing](docs/LICENSING.md).

No accounts, cloud server, AI subscription or telemetry are required. Original media paths are saved into portable JSON (the source videos must remain available); preview proxies are stored in the OS app cache. Never upload private project files to GitHub.

### Remotion Edition — Phase 1 (review candidate)

The editor includes an optional Remotion timeline preview and CC0 sound-effects catalog, with local WAV imports and FFmpeg MP4 audio mixing. See [the Phase 1 guide and licensing/release gates](docs/REMOTION-PHASE-1.md). Existing local tools and editing features are retained.
