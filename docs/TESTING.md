# Test checklist

The TypeScript unit tests cover project editing, caption slicing and SRT parsing, aspect ratios, chronological placement and silence/scene cut application. Rust unit tests cover validation helpers and filtergraph/parsing. The ignored Rust integration test generates synthetic clips, probes them, performs a true FFmpeg export and checks output with FFprobe. It requires local FFmpeg with libx264/AAC; caption burn-in is exercised if libass is installed.

## Native acceptance checklist (Windows and macOS)

- Build with current stable Rust and Node 22. Launch unsigned candidate locally.
- Verify FFmpeg and FFprobe status and H.264 encoder in Settings.
- Import a short H.264 MP4 with audio plus one silent clip and one MOV. Verify duration, audio and preview; generate proxy for non-playable source.
- Seek, play through multiple clips, split; trim, move, delete, undo/redo. Verify original file unchanged.
- Add English and Khmer captions; verify SRT file timestamps and Unicode. Check installed font coverage and MP4 caption burn-in.
- Test English/Khmer UI and local Whisper transcription separately with a real multilingual model and consented speech sample. Review output and accuracy.
- Detect silence using a sample with a quiet segment; apply cuts and undo. Detect a hard scene transition.
- Save, restart, reopen project, and verify edits and source file paths. Test missing source error.
- Export each of 16:9, 9:16, 1:1, 4:5, 19:6 at 30fps. Inspect dimensions and duration with FFprobe.
- Test offline editing, no API key, inaccessible output paths, malformed files, overwrite refusal, and export errors.
- Verify Windows x64 and macOS Apple Silicon/Intel artifacts. Review any unsigned/no-notarization prompts.

This checklist is not a claim that native GUI tests have passed. Review CI results and complete the manual tests before distributing the app.
