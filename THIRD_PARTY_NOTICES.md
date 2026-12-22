# Third-party components

Samith's original code is Apache-2.0. No proprietary interface assets, commercial APIs, downloaded models or third-party media are committed.

| Component | Usage | Upstream license (preliminary) |
| --- | --- | --- |
| Tauri / Tauri plugins | Desktop shell / dialog | MIT or Apache-2.0 |
| React | UI | MIT |
| TypeScript | Development | Apache-2.0 |
| Vite / React plugin | Build tooling | MIT |
| Lucide | UI icons | ISC (some icons derived from MIT Feather) |
| serde, serde_json | Serialization | MIT or Apache-2.0 |
| tempfile | Temporary files | MIT or Apache-2.0 |
| FFmpeg / FFprobe | User-installed executable | LGPL/GPL varies by build |
| whisper.cpp | Optional user-installed executable | MIT |
| Whisper model weights | Optional user-supplied file | Verify exact model and distributor terms |

Upstream repositories: https://github.com/tauri-apps/tauri, https://github.com/facebook/react, https://github.com/microsoft/TypeScript, https://github.com/vitejs/vite, https://github.com/lucide-icons/lucide, https://github.com/serde-rs/serde, https://github.com/serde-rs/json, https://github.com/Stebalien/tempfile, https://github.com/FFmpeg/FFmpeg, https://github.com/ggml-org/whisper.cpp.

This inventory is not a completed dependency audit. Review direct and transitive dependency notices, model provenance, FFmpeg build options, codec patent and installer terms prior to binary redistribution. No FFmpeg/Whisper executables are bundled. See docs/LICENSING.md.
