#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use samith_editor_core::{
    engine, media,
    model::{self, Clip, Interval, Media, Project, Result},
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
        p.validate()?;
        Ok(p)
    })
    .await?;
    for m in &p.media {
        allow_source(&app, &m.path)?;
    }
    Ok(p)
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
}
#[tauri::command]
async fn check_tools() -> Result<ToolStatus> {
    background(|| {
        let ffmpeg = media::command(media::executable("ffmpeg"))
            .arg("-version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);
        let ffprobe = media::command(media::executable("ffprobe"))
            .arg("-version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);
        let encoder = media::command(media::executable("ffmpeg"))
            .arg("-encoders")
            .output()
            .map(|o| {
                o.status.success()
                    && String::from_utf8_lossy(&o.stdout)
                        .split_whitespace()
                        .any(|x| x == "libx264")
            })
            .unwrap_or(false);
        Ok(ToolStatus {
            ffmpeg,
            ffprobe,
            encoder,
        })
    })
    .await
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
            load_project,
            save_project,
            export_video,
            export_srt,
            check_tools,
            create_proxy,
            detect_silence,
            detect_scenes,
            transcribe
        ])
        .run(tauri::generate_context!())
        .expect("error running Samith AI Video Editor");
}
