# Architecture (v0.0.1)

```text
React / TypeScript editor
    | Tauri commands (typed JSON, native dialog)
    v
Rust desktop adapter (scoped local source access, background jobs)
    | samith-editor-core
    +-- model: schema v1, source references, captions, validation
    +-- media: local file checks, FFprobe metadata, temporary files
    +-- engine: FFmpeg filtergraph, local whisper-cli
    |
    +-- User files / OS app cache / JSON project / rendered MP4
```

Repository:
- `apps/desktop/src`: UI, translation dictionary, typed timeline model/edits, IPC adapter.
- `apps/desktop/src-tauri`: Tauri app and native commands; platform bundle configuration.
- `crates/editor-core`: independent Rust timeline validation and media processing.
- `tests`: TypeScript unit tests; Rust tests accompany the core.
- `models`: documentation only; model weights not checked in.
- `.github/workflows`: Windows and macOS build verification and manually triggered release-candidate artifacts.

## Data contract

Schema version 1 JSON stores name, ratio, fps, source media metadata (absolute paths), and ordered clips. Clip times and captions are integer milliseconds. Captions are clip-relative; export converts them to project-relative timestamps. Source files never change. One clip contains video and its attached audio; no overlapping video/audio tracks yet. Media metadata is probed when loading the project. Missing sources produce a clear error; an interactive relink workflow is future work.

For the MVP, JSON is the portable authoritative project format; SQLite, project migration, autosave, recovery, and undo journaling are future work. Undo history is in memory.

## Render

FFmpeg inputs are trimmed, normalized to the requested width/height with fit/pad, fixed fps, yuv420p, square pixels, and stereo 48 kHz. Missing audio receives silence. The filtergraph concatenates clips, optionally burns a local UTF-8 SRT, and encodes MP4 H.264/AAC. Output is staged in a temporary directory and atomically persisted where the OS supports replacement. Export refuses source-media overwrites. Current limit: 32 clips per export, 24-hour project duration, 200 timeline clips. Multiple simultaneous decoders can require significant resources.

Preview uses native WebView decoding with manual time seeking and clip transitions; on-demand low-resolution proxies improve compatibility. Preview timing, subtitle fonts and letterbox can differ from final render. Frame-accurate native decoding and unified render preview are future work.

## Privacy and safety

Native work runs via spawn_blocking, with typed messages rather than shell strings. FFmpeg/FFprobe input protocols are restricted to local files/pipes. The asset protocol starts with no allowed files; the native adapter grants selected or project-referenced media and generated proxies. A CSP blocks remote scripts and remote media. The application does not download models or send media anywhere; users install tools and choose models themselves.

Projects contain local absolute paths; only open trusted project files. Native commands are available to the trusted editor window; the app is not a hardened sandbox against maliciously crafted media or compromised dependencies. Keep system codecs and external executables current. The app launches user-selected whisper-cli, so only select trusted executables. Background jobs have no cancellation or progress estimation in this MVP. Proxy cache cleanup is manual.
