# Media engine and smart editing

The editor does not bundle or redistribute FFmpeg. The media engine must be installed on the editing computer. No account or paid API is needed.

## First run
- Click **Install engine** in Media or Settings. The editor asks before starting a package-manager download.
- On macOS it uses an existing Homebrew installation at its standard Intel or Apple Silicon location to install `ffmpeg-full` (including libass). If Homebrew is absent, install it from <https://brew.sh/> first. Homebrew's supported macOS versions and Command Line Tools requirements apply.
- On Windows it uses the existing WinGet / App Installer to install the exact `Gyan.FFmpeg` package from the WinGet community source. If WinGet is not installed, install/update App Installer through Microsoft Store first.
- If installation fails, check the displayed message, network access and package manager. Click **Check again** after manually installing dependencies; restarting the app may help after a PATH change.
- The engine checks for FFmpeg, FFprobe, H.264 (libx264), AAC and libass subtitle support. FFprobe is required for importing; subtitle support is only needed when burning captions into exported MP4.

Installing software may require network access, disk space and operating-system authorization. The app does not run an internet bootstrap shell script or disable security features. The package manager determines the binary version and package license.

## Timeline and preview
- Import one or more videos; FFprobe reads real source metadata. Imported files are added to the media library and timeline. An unsupported webview codec can be handled with **Create preview proxy**.
- The preview scrubber seeks the timeline, not just the current source. Use play/pause, start/end, frame-step controls and preview mute. Frame steps approximate the project frame rate.
- Copy/paste creates independent timeline clips and captions without duplicating the source file. Extend restores the remaining source duration; Join next merges adjacent contiguous clips from the same source with matching effects and volume. Different sources are joined during normal MP4 export.
- Color effects use FFmpeg during export and approximated CSS filters for preview.
- Smart auto edit uses FFmpeg silence and scene-change detection, not a cloud model. Select a clip, analyze, review the proposed duration and clip counts, and apply with undo available. The smart operation will not remove a fully silent clip automatically and refuses proposals exceeding the current 32-clip export limit. Always review cuts, especially music and quiet speech.

## Release validation
On a clean Windows x64 machine and macOS Intel / Apple Silicon machines, verify: engine-missing warning, installation with existing package manager, useful error if the manager is unavailable, recheck, importing MP4/MOV, playback and seeking, proxy creation, timeline edits/undo, smart proposals, effect export and caption burn-in. Also verify the actual signed development installer using the macOS packaging repair workflow before release. Native installer and first-run verification are distinct from frontend/unit tests.
