# Local AI setup

No paid API or account is required. Install FFmpeg/FFprobe and optionally [whisper.cpp](https://github.com/ggml-org/whisper.cpp).

1. Obtain a trusted whisper.cpp build for your machine, including the `whisper-cli` program.
2. Obtain a compatible multilingual GGML model file (`.bin`) from the upstream project links. Verify the model's license, checksums and origin before opening it. Do not use an English-only model for Khmer.
3. In the app AI tab, select the model. Choose the local `whisper-cli` executable if not available through PATH or `SAMITH_WHISPER_CLI`.
4. Select a clip and speech language (automatic, English, Khmer), then generate subtitles. The engine extracts local mono 16 kHz PCM WAV and runs whisper-cli to generate SRT. Carefully review output.
5. Scene detection uses FFmpeg's scene score; silence detection uses -35 dB and 0.5 seconds. These are heuristic suggestions, not semantic highlight intelligence; review before applying cuts.

Model sizes/time vary substantially by machine; use a small multilingual model initially. Quality, especially Khmer and mixed Khmer/English recordings, must be evaluated with appropriate test material. No transcription model is bundled. Models and media stay on the machine. No model manager, AI assistant LLM, GPU-specific optimization or internet download is implemented yet.
