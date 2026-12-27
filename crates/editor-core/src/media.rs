use crate::model::{Media, Result, SoundEffect};
use serde_json::Value;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::{
    fs,
    path::{Path, PathBuf},
    process::{Command, Output, Stdio},
};

pub const VIDEO_EXTENSIONS: &[&str] = &["mp4", "mov", "m4v", "mkv", "webm", "avi", "mts", "m2ts"];
pub fn local_file(path: &str, extensions: &[&str]) -> Result<PathBuf> {
    let p = Path::new(path);
    if !p.is_absolute() {
        return Err("An absolute local file path is required".into());
    }
    let p = fs::canonicalize(p).map_err(|e| format!("Cannot open {path}: {e}"))?;
    if !p.is_file() {
        return Err("Not a regular file".into());
    }
    // UNC and Windows network device files are outside the offline-first scope.
    #[cfg(windows)]
    if p.to_string_lossy().starts_with(r"\\?\UNC\") || p.to_string_lossy().starts_with(r"\\.\") {
        return Err("Network or device paths are not supported".into());
    }
    #[cfg(windows)]
    let p = {
        let text = p.to_string_lossy();
        if let Some(rest) = text.strip_prefix(r"\\?\") {
            if rest.as_bytes().get(1) == Some(&b':') {
                PathBuf::from(rest)
            } else { p.clone() }
        } else { p.clone() }
    };
    if !extensions.is_empty()
        && !p
            .extension()
            .and_then(|x| x.to_str())
            .is_some_and(|e| extensions.iter().any(|x| e.eq_ignore_ascii_case(x)))
    {
        return Err(format!("Unsupported file extension: {}", p.display()));
    }
    Ok(p)
}
pub fn output_path(path: &str, extension: &str) -> Result<PathBuf> {
    let p = Path::new(path);
    if !p.is_absolute()
        || !p
            .extension()
            .and_then(|x| x.to_str())
            .is_some_and(|x| x.eq_ignore_ascii_case(extension))
    {
        return Err(format!("Choose a local .{extension} filename"));
    }
    let parent = p
        .parent()
        .ok_or("Invalid output directory")?
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let p = parent.join(p.file_name().ok_or("Invalid filename")?);
    if let Ok(metadata) = fs::symlink_metadata(&p) {
        if !metadata.is_file() || metadata.file_type().is_symlink() {
            return Err("Output must be a regular, non-symlink file".into());
        }
    }
    Ok(p)
}
pub fn executable(name: &str) -> PathBuf {
    let var = format!("SAMITH_{}", name.replace('-', "_").to_ascii_uppercase());
    if let Some(path) = std::env::var_os(var) {
        return PathBuf::from(path);
    }
    #[cfg(target_os = "macos")]
    for dir in [
        "/opt/homebrew/opt/ffmpeg-full/bin",
        "/usr/local/opt/ffmpeg-full/bin",
        "/opt/homebrew/bin",
        "/usr/local/bin",
    ] {
        let p = Path::new(dir).join(name);
        if p.is_file() {
            return p;
        }
    }
    #[cfg(windows)]
    {
        let filename = format!("{name}.exe");
        let dirs = [
            ("LOCALAPPDATA", "Microsoft\\WinGet\\Links"),
            ("LOCALAPPDATA", "Microsoft\\WindowsApps"),
            ("ProgramFiles", "WinGet\\Links"),
        ];
        for (var, dir) in dirs {
            if let Some(root) = std::env::var_os(var) {
                let p = PathBuf::from(root).join(dir).join(&filename);
                if p.is_file() {
                    return p;
                }
            }
        }
    }
    PathBuf::from(name)
}
pub fn command(path: impl AsRef<Path>) -> Command {
    let mut cmd = Command::new(path.as_ref());
    cmd.stdin(Stdio::null());
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    cmd
}
pub fn ffmpeg() -> Command {
    let mut c = command(executable("ffmpeg"));
    c.args(["-hide_banner", "-nostdin"]);
    c
}
pub fn execute(mut cmd: Command, label: &str) -> Result<Output> {
    let output = cmd
        .output()
        .map_err(|e| format!("{label}: {e}. Check local tool installation."))?;
    if !output.status.success() {
        let msg = String::from_utf8_lossy(&output.stderr);
        let tail: String = msg
            .chars()
            .rev()
            .take(2200)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect();
        return Err(format!("{label} failed: {tail}"));
    }
    Ok(output)
}
pub fn probe(path: &str, id: String) -> Result<Media> {
    let file = local_file(path, VIDEO_EXTENSIONS)?;
    let mut cmd = command(executable("ffprobe"));
    cmd.args([
        "-v",
        "error",
        "-protocol_whitelist",
        "file,pipe",
        "-show_format",
        "-show_streams",
        "-of",
        "json",
    ])
    .arg(&file);
    let out = execute(cmd, "FFprobe")?;
    let json: Value = serde_json::from_slice(&out.stdout)
        .map_err(|e| format!("Invalid FFprobe response: {e}"))?;
    let streams = json["streams"]
        .as_array()
        .ok_or("Media contains no streams")?;
    let video = streams
        .iter()
        .find(|s| {
            s["codec_type"] == "video"
                && s["disposition"]["attached_pic"].as_u64().unwrap_or(0) == 0
        })
        .ok_or("Media has no video stream")?;
    let duration = video["duration"]
        .as_str()
        .and_then(|x| x.parse::<f64>().ok())
        .filter(|n| n.is_finite() && *n > 0.0)
        .or_else(|| {
            json["format"]["duration"]
                .as_str()
                .and_then(|x| x.parse::<f64>().ok())
        })
        .ok_or("Unknown video duration")?;
    if !duration.is_finite() || !(0.1..=86400.0).contains(&duration) {
        return Err("Unsupported video duration".into());
    }
    let width = video["width"]
        .as_u64()
        .filter(|x| *x > 0 && *x <= 16384)
        .ok_or("Invalid video width")? as u32;
    let height = video["height"]
        .as_u64()
        .filter(|x| *x > 0 && *x <= 16384)
        .ok_or("Invalid video height")? as u32;
    Ok(Media {
        id,
        path: file
            .to_str()
            .ok_or("Unsupported non-Unicode path")?
            .to_string(),
        name: file
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string(),
        duration_ms: (duration * 1000.0).floor() as u64,
        width,
        height,
        has_audio: streams.iter().any(|s| s["codec_type"] == "audio"),
    })
}
pub fn persist(src: &Path, destination: &Path) -> Result<()> {
    // Stage into the destination directory, then replace atomically where supported.
    let mut temp =
        tempfile::NamedTempFile::new_in(destination.parent().ok_or("Invalid output parent")?)
            .map_err(|e| e.to_string())?;
    let mut input = fs::File::open(src).map_err(|e| e.to_string())?;
    std::io::copy(&mut input, temp.as_file_mut()).map_err(|e| e.to_string())?;
    temp.as_file().sync_all().map_err(|e| e.to_string())?;
    temp.persist(destination).map_err(|e| e.to_string())?;
    Ok(())
}
pub fn write_atomic(destination: &Path, bytes: &[u8]) -> Result<()> {
    use std::io::Write;
    let mut temp =
        tempfile::NamedTempFile::new_in(destination.parent().ok_or("Invalid output parent")?)
            .map_err(|e| e.to_string())?;
    temp.write_all(bytes).map_err(|e| e.to_string())?;
    temp.as_file().sync_all().map_err(|e| e.to_string())?;
    temp.persist(destination).map_err(|e| e.to_string())?;
    Ok(())
}

/// Probe a local WAV effect; no remote protocols or arbitrary demuxer selection.
pub fn probe_sfx(path: &str, id: String, start_ms: u64, volume: f64) -> Result<SoundEffect> {
    let file = local_file(path, &["wav"])?;
    if fs::metadata(&file).map_err(|e| e.to_string())?.len() > 16 * 1024 * 1024 {
        return Err("Sound effect exceeds 16 MB".into());
    }
    let mut cmd = command(executable("ffprobe"));
    cmd.args(["-v", "error", "-protocol_whitelist", "file,pipe", "-f", "wav",
        "-show_format", "-show_streams", "-of", "json"]).arg(&file);
    let out = execute(cmd, "Sound effect probe")?;
    let json: Value = serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())?;
    if !json["streams"].as_array().is_some_and(|s| s.iter().any(|v| v["codec_type"] == "audio")) {
        return Err("WAV contains no audio".into());
    }
    let duration = json["format"]["duration"].as_str()
        .and_then(|v| v.parse::<f64>().ok()).filter(|v| v.is_finite() && *v >= 0.001 && *v <= 60.0)
        .ok_or("Sound effect duration must be between 1 ms and 60 seconds")?;
    Ok(SoundEffect {
        id, path: file.to_str().ok_or("Non-Unicode sound path")?.into(),
        name: file.file_name().ok_or("Missing sound filename")?.to_string_lossy().into_owned(),
        start_ms, duration_ms: (duration * 1000.0).round() as u64, volume,
    })
}
