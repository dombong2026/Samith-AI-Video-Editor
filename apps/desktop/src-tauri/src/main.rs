#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use samith_editor_core::{
    engine, media,
    model::{self, Clip, Interval, Media, Project, Result, SoundEffect},
};
use serde::Serialize;
use std::{fs, path::Path};
use tauri::{AppHandle, Manager};

async fn background<T: Send + 'static>(
    job: impl FnOnce() -> Result<T> + Send + 'static,
) -> Result<T> {
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|e| format!("Background worker failed: {e}"))?
}
fn allow_source(app: &AppHandle, path: &str) -> Result<()> {
    app.asset_protocol_scope()
        .allow_file(Path::new(path))
        .map_err(|e| e.to_string())
}
#[tauri::command]
async fn import_media(app: AppHandle, path: String, id: String) -> Result<Media> {
    let media = background(move || media::probe(&path, id)).await?;
    allow_source(&app, &media.path)?;
    Ok(media)
}
#[tauri::command]
async fn load_project(app: AppHandle, path: String) -> Result<Project> {
    let p = background(move || {
        let file = media::local_file(&path, &["json"])?;
        if fs::metadata(&file).map_err(|e| e.to_string())?.len() > 10 * 1024 * 1024 {
            return Err("Project file is too large".into());
        }
        let bytes = fs::read(file).map_err(|e| e.to_string())?;
        let mut p: Project = serde_json::from_slice(&bytes)
            .map_err(|e| format!("Not a valid Samith project: {e}"))?;
        p.validate()?;
        // Source metadata is never trusted simply because it was in a JSON file.
        for m in &mut p.media {
            *m = media::probe(&m.path, m.id.clone())?;
        }
        for effect in &mut p.sound_effects {
            let name = effect.name.clone();
            *effect = media::probe_sfx(&effect.path, effect.id.clone(), effect.start_ms, effect.volume)?;
            effect.name = name;
        }
        p.validate()?;
        Ok(p)
    })
    .await?;
    for m in &p.media {
        allow_source(&app, &m.path)?;
    }
    for effect in &p.sound_effects {
        allow_source(&app, &effect.path)?;
    }
    Ok(p)
}
#[tauri::command]
async fn import_sfx(app: AppHandle, path: String, id: String, start_ms: u64) -> Result<SoundEffect> {
    let effect = background(move || media::probe_sfx(&path, id, start_ms, 0.5)).await?;
    allow_source(&app, &effect.path)?;
    Ok(effect)
}
#[tauri::command]
async fn cache_sfx(app: AppHandle, key: String, id: String, start_ms: u64, bytes: Vec<u8>) -> Result<SoundEffect> {
    // Only the reviewed catalog IDs can be cached through this command.
    if !["whip", "whoosh", "mouse-click"].contains(&key.as_str())
        || id.len() != 36 || !id.bytes().all(|x| x.is_ascii_hexdigit() || x == b'-')
        || bytes.len() > 1024 * 1024 || bytes.len() < 12
        || &bytes[..4] != b"RIFF" || &bytes[8..12] != b"WAVE"
    {
        return Err("Invalid catalog WAV".into());
    }
    let directory = app.path().app_data_dir().map_err(|e| e.to_string())?.join("sfx");
    let effect = background(move || {
        fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
        let path = directory.join(format!("{key}-{id}.wav"));
        media::write_atomic(&path, &bytes)?;
        let result = media::probe_sfx(path.to_str().ok_or("Non-Unicode sound path")?, id, start_ms, 0.5);
        match result {
            Ok(mut effect) => { effect.name = key; Ok(effect) }
            Err(e) => { let _ = fs::remove_file(path); Err(e) }
        }
    }).await?;
    allow_source(&app, &effect.path)?;
    Ok(effect)
}
#[tauri::command]
async fn save_project(path: String, project: Project) -> Result<()> {
    background(move || {
        project.validate()?;
        let dest = media::output_path(&path, "json")?;
        let bytes = serde_json::to_vec_pretty(&project).map_err(|e| e.to_string())?;
        media::write_atomic(&dest, &bytes)
    })
    .await
}
#[tauri::command]
async fn export_video(project: Project, path: String, burn_captions: bool) -> Result<()> {
    background(move || engine::export(project, path, burn_captions)).await
}
#[tauri::command]
async fn export_srt(project: Project, path: String) -> Result<()> {
    background(move || {
        project.validate()?;
        let dest = media::output_path(&path, "srt")?;
        media::write_atomic(&dest, model::srt(&project).as_bytes())
    })
    .await
}
#[derive(Serialize)]
struct ToolStatus {
    ffmpeg: bool,
    ffprobe: bool,
    encoder: bool,
    aac: bool,
    subtitles: bool,
}
fn tool_output(name: &str, arg: &str) -> Option<String> {
    let output = media::command(media::executable(name)).arg(arg).output().ok()?;
    output.status.success().then(|| String::from_utf8_lossy(&output.stdout).into_owned())
}
fn listed(output: &Option<String>, name: &str) -> bool {
    output.as_ref().is_some_and(|s| s.split_whitespace().any(|x| x == name))
}
fn tool_status() -> ToolStatus {
    let encoders = tool_output("ffmpeg", "-encoders");
    let filters = tool_output("ffmpeg", "-filters");
    ToolStatus {
        ffmpeg: tool_output("ffmpeg", "-version").is_some(),
        ffprobe: tool_output("ffprobe", "-version").is_some(),
        encoder: listed(&encoders, "libx264"),
        aac: listed(&encoders, "aac"),
        subtitles: listed(&filters, "subtitles"),
    }
}
#[tauri::command]
async fn check_tools() -> Result<ToolStatus> {
    background(|| Ok(tool_status())).await
}
// Explicit user-triggered installation via an existing platform package manager.
// Fixed arguments only: do not download or run arbitrary shell scripts.
#[tauri::command]
async fn install_tools() -> Result<ToolStatus> {
    background(|| {
        let current = tool_status();
        if current.ffmpeg && current.ffprobe && current.encoder && current.aac && current.subtitles {
            return Ok(current);
        }
        #[cfg(target_os = "macos")]
        {
            let brew = ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"]
                .into_iter().find(|p| Path::new(p).is_file())
                .ok_or("Homebrew is required. Install it from https://brew.sh, then click Install engine again.")?;
            let mut cmd = media::command(brew);
            cmd.args(["install", "ffmpeg-full"]);
            media::execute(cmd, "Homebrew FFmpeg installation")?;
        }
        #[cfg(windows)]
        {
            let mut cmd = media::command(media::executable("winget"));
            cmd.arg("--version");
            if !cmd.output().is_ok_and(|o| o.status.success()) {
                return Err("WinGet is required. Install or update App Installer from Microsoft Store, then click Install engine again.".into());
            }
            let mut cmd = media::command(media::executable("winget"));
            cmd.args(["install", "--id", "Gyan.FFmpeg", "--exact", "--source", "winget",
                      "--scope", "user", "--accept-package-agreements",
                      "--accept-source-agreements", "--disable-interactivity"]);
            media::execute(cmd, "WinGet FFmpeg installation")?;
        }
        #[cfg(not(any(target_os = "macos", windows)))]
        return Err("Install FFmpeg using your system package manager, then check again.".into());
        #[cfg(any(target_os = "macos", windows))]
        Ok(tool_status())
    }).await
}
#[tauri::command]
async fn create_proxy(app: AppHandle, media: Media) -> Result<String> {
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("proxies");
    let p = background(move || engine::proxy(&media, &cache)).await?;
    let p = p.to_str().ok_or("Non-Unicode preview path")?.to_string();
    allow_source(&app, &p)?;
    Ok(p)
}
#[tauri::command]
async fn detect_silence(media: Media, clip: Clip) -> Result<Vec<Interval>> {
    background(move || engine::silence(&media, &clip)).await
}
#[tauri::command]
async fn detect_scenes(media: Media, clip: Clip) -> Result<Vec<u64>> {
    background(move || engine::scenes(&media, &clip)).await
}
#[tauri::command]
async fn transcribe(
    media: Media,
    clip: Clip,
    model: String,
    language: String,
    whisper: Option<String>,
) -> Result<String> {
    background(move || engine::transcribe(&media, &clip, &model, &language, whisper)).await
}
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            import_media,
            import_sfx,
            cache_sfx,
            load_project,
            save_project,
            export_video,
            export_srt,
            check_tools,
            install_tools,
            create_proxy,
            detect_silence,
            detect_scenes,
            transcribe
        ])
        .run(tauri::generate_context!())
        .expect("error running Samith AI Video Editor");
}
