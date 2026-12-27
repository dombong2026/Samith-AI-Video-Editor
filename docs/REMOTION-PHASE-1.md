# Remotion Edition — Phase 1 (review candidate)

This change is stacked on the engine-setup/smart-editing branch (PR #4), preserving its installation, media editing, smart edit and preview controls. The independent macOS signing/DMG PR #2 remains outside this branch and must be reconciled before release.

## Architecture and usage

- The existing Tauri/Rust FFmpeg pipeline remains the local import, probe, proxy and MP4 export engine. No separate Node or Chromium renderer service is required. Remotion Player renders the editable timeline preview in the existing WebView.
- Click the preview-mode button to switch between native playback and Remotion. Existing scrub, transport, mute, clip effects and captions work in both modes; preview frames round to the chosen project FPS. If a decoder cannot play a source, create an FFmpeg proxy for that clip or switch to the native player. The FFmpeg export remains authoritative; browser/CSS color effects and caption styling are approximations.
- Import from the native file picker; FFprobe must be available. The previous user-confirmed Homebrew/WinGet installation flow is retained. Duplicate canonical paths are skipped, individual errors include the source filename and other valid imports are kept.
- To add an SFX, select a playhead position within the timeline and click an allowed catalog item (network access for that explicit download only), or choose a local WAV. The catalog item is cached as a local WAV in the app data directory; local WAVs remain at their selected location. Switch to Remotion to hear timeline SFX; native mode intentionally previews the original clip audio only. Each effect is independently removable and has gain control.
- Sound effects are anchored to absolute timeline time (not to clip IDs). Effects past the end remain in the project but do not play/export; those crossing the end are trimmed. Up to 32 effects, up to 60s/16 MB per imported local WAV, catalog downloads capped at 1 MB. Effects are mixed with FFmpeg's normalized clip audio and a peak limiter, without extending the MP4.
- The optional schema-v1 soundEffects array does not break v1 projects. Older app versions can ignore it, but saving in those versions may lose effects. Save and reopen to retain placements; catalog WAVs reside in app data, so copying a project to another computer also requires copying/relinking source WAVs and videos. No automatic upload or paid AI API.
- Phase 1 uses Remotion Player and SFX URLs, not the Remotion standalone renderer/bundler or paid Editor Starter. Later animated composition export will need a renderer integration and separate verification.

## Dependency/license review, 2026-12-27

All three new packages are pinned to 4.0.551 and verified in the npm lockfile:
- remotion and @remotion/player: source-available Remotion License (see each installed LICENSE.md and [license information](https://www.remotion.dev/docs/license)). Not Apache-2.0 or MIT. The installed 4.x license allows eligible individuals, for-profit organizations with at most three employees, eligible nonprofits and non-commercial evaluation to use the software free. The reviewed license restricts relicensing derivatives. Confirm eligibility and redistribution/embedding rights with Remotion before shipping a commercial desktop product. If ineligible, a company license may be required; no paid API or license key is introduced by this change.
- @remotion/sfx: MIT package metadata; sound rights are per asset, not covered by the package's MIT license. Only these official CC0 examples are available in the app:
  - [Whip](https://www.remotion.dev/docs/sfx/whip), JW_Audio, [source](https://freesound.org/s/838766).
  - [Whoosh](https://www.remotion.dev/docs/sfx/whoosh), 1bob, [source](https://freesound.org/s/831936).
  - [Mouse click](https://www.remotion.dev/docs/sfx/mouse-click), Pixeliota, [source](https://freesound.org/s/678248).
- Other catalog items are excluded; for example, the ding documentation does not explicitly establish a free license. No sound files, FFmpeg binaries, paid templates or AI models are bundled.
- Existing production npm packages: React, React DOM and scheduler (MIT); lucide-react (ISC); Tauri API and dialog plugin (MIT OR Apache-2.0). No new Cargo dependencies. FFmpeg remains external and GPL/LGPL depends on its build, with codec/redistribution considerations. The existing full binary dependency/notice and patent audit remains a release gate.
- Run npm audit --omit=dev, review third-party notices, and preserve upstream licenses for redistribution. An advisory scan is not a comprehensive legal or security audit.

## Validation

- Run npm ci, npm test, npm run build. The tests cover cumulative frame rounding, old project schema, and catalog allowlisting.
- Run cargo test --locked --manifest-path crates/editor-core/Cargo.toml, then cargo test --locked --manifest-path crates/editor-core/Cargo.toml -- --ignored with FFmpeg. The headless smoke test generates synthetic video and a test tone, verifies audible SFX mixed within the expected video duration and checks source-overwrite protection.
- Existing Desktop verification workflow builds Windows, macOS Apple Silicon and macOS Intel, and Linux FFmpeg integration. CI is not a substitute for testing installed desktop UI.
- Manual release checklist: fresh install, engine setup, import MP4/MOV/MKV with Unicode and spaced paths, multi-file import with invalid file, native and Remotion playback/seek/mute, proxy fallback, captions and existing color effects, add/remove/adjust SFX, save/reopen including a legacy project, export and listen near start and at timeline end, check English and Khmer. Verify downloaded catalog behavior (CORS, offline fallback), installer signatures and DMG/Windows launch. Do not publish or merge automatically.
