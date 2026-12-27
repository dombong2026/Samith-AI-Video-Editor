use crate::{
    media::{self, command, execute, ffmpeg, local_file, output_path, VIDEO_EXTENSIONS},
    model::{self, Clip, Interval, Media, Project, Result},
};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

fn sec(ms: u64) -> String {
    format!("{:.3}", ms as f64 / 1000.0)
}
fn input(cmd: &mut Command, media: &Media, clip: &Clip) -> Result<()> {
    clip.validate(media)?;
    let file = local_file(&media.path, VIDEO_EXTENSIONS)?;
    cmd.args([
        "-ss",
        &sec(clip.start_ms),
        "-t",
        &sec(clip.duration_ms),
        "-protocol_whitelist",
        "file,pipe",
        "-i",
    ])
    .arg(file);
    Ok(())
}
fn ffmpeg_graph(project: &Project, burn: bool) -> Result<String> {
    let (w, h) = model::canvas(&project.ratio)?;
    let mut filters = Vec::new();
    let mut joined = String::new();
    for (i, c) in project.clips.iter().enumerate() {
        let d = sec(c.duration_ms);
        let media = project.source(c)?;
        let color = match c.effect {
            model::Effect::None => "",
            model::Effect::Monochrome => ",eq=saturation=0",
            model::Effect::Vivid => ",eq=saturation=1.25:contrast=1.06",
            model::Effect::Warm => ",eq=gamma_r=1.08:gamma_b=0.94",
        };
        // Normalize time base, frame size, sample aspect ratio, audio layout and duration.
        filters.push(format!("[{i}:V:0]setpts=PTS-STARTPTS,scale={w}:{h}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={},format=yuv420p{color},tpad=stop_mode=clone:stop_duration={d},trim=duration={d},setpts=PTS-STARTPTS[v{i}]",project.fps));
        if media.has_audio {
            filters.push(format!("[{i}:a:0]asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume={:.4},apad,atrim=duration={d},asetpts=PTS-STARTPTS[a{i}]",c.volume));
        } else {
            filters.push(format!(
                "anullsrc=r=48000:cl=stereo,atrim=duration={d},asetpts=PTS-STARTPTS[a{i}]"
            ));
        }
        joined.push_str(&format!("[v{i}][a{i}]"));
    }
    filters.push(format!(
        "{joined}concat=n={}:v=1:a=1[vcat][abase]",
        project.clips.len()
    ));
    let total: u64 = project.clips.iter().map(|c| c.duration_ms).sum();
    let mut mixed = String::from("[abase]");
    let mut count = 1;
    for (i, effect) in project.sound_effects.iter().filter(|s| s.start_ms < total).enumerate() {
        let input = project.clips.len() + i;
        let d = sec(effect.duration_ms.min(total - effect.start_ms));
        filters.push(format!("[{input}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=duration={d},asetpts=PTS-STARTPTS,volume={:.4},adelay={}:all=1[sfx{i}]", effect.volume, effect.start_ms));
        mixed.push_str(&format!("[sfx{i}]"));
        count += 1;
    }
    if count > 1 {
        filters.push(format!("{mixed}amix=inputs={count}:duration=first:normalize=0,alimiter=limit=0.95:level=false:latency=true[aout]"));
    } else {
        filters.push("[abase]anull[aout]".into());
    }
    if burn {
        filters.push("[vcat]subtitles=captions.srt:force_style='FontName=Arial,FontSize=18,Outline=2,Alignment=2,MarginV=20'[vout]".into());
    } else {
        filters.push("[vcat]null[vout]".into());
    }
    Ok(filters.join(";"))
}
pub fn export(project: Project, path: String, burn_captions: bool) -> Result<()> {
    project.validate()?;
    if project.clips.is_empty() {
        return Err("Timeline is empty".into());
    }
    // Limit simultaneous decode inputs in this early release.
    if project.clips.len() > 32 {
        return Err("MVP export supports up to 32 clips per project.".into());
    }
    let dest = output_path(&path, "mp4")?;
    for media in &project.media {
        let file = local_file(&media.path, VIDEO_EXTENSIONS)?;
        if file == dest || dest.canonicalize().ok().is_some_and(|d| file.canonicalize().ok().as_ref() == Some(&d)) {
            return Err("Export cannot overwrite source media".into());
        }
    }
    for effect in &project.sound_effects {
        let file = local_file(&effect.path, &["wav"])?;
        if file == dest || dest.canonicalize().ok().is_some_and(|d| file.canonicalize().ok().as_ref() == Some(&d)) {
            return Err("Export cannot overwrite sound effects".into());
        }
    }
    let work = tempfile::tempdir().map_err(|e| e.to_string())?;
    let captions = model::srt(&project);
    let burn = burn_captions && !captions.is_empty();
    if burn {
        fs::write(work.path().join("captions.srt"), captions).map_err(|e| e.to_string())?;
    }
    let graph = ffmpeg_graph(&project, burn)?;
    let mut cmd = ffmpeg();
    cmd.current_dir(work.path())
        .args(["-y", "-v", "error", "-filter_complex_threads", "2"]);
    for clip in &project.clips {
        input(&mut cmd, project.source(clip)?, clip)?;
    }
    let total: u64 = project.clips.iter().map(|c| c.duration_ms).sum();
    for effect in project.sound_effects.iter().filter(|s| s.start_ms < total) {
        let actual = media::probe_sfx(&effect.path, effect.id.clone(), effect.start_ms, effect.volume)?;
        if actual.duration_ms != effect.duration_ms {
            return Err("Sound effect changed since import; re-import it".into());
        }
        cmd.args(["-protocol_whitelist", "file,pipe", "-f", "wav", "-i"]).arg(actual.path);
    }
    cmd.args([
        "-filter_complex",
        &graph,
        "-map",
        "[vout]",
        "-map",
        "[aout]",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "22",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "160k",
        "-movflags",
        "+faststart",
        "result.mp4",
    ]);
    execute(cmd, "MP4 export")?;
    media::persist(&work.path().join("result.mp4"), &dest)
}
pub fn proxy(media: &Media, cache: &Path) -> Result<PathBuf> {
    let file = local_file(&media.path, VIDEO_EXTENSIONS)?;
    fs::create_dir_all(cache).map_err(|e| e.to_string())?;
    let temp = tempfile::Builder::new()
        .prefix("preview-")
        .suffix(".mp4")
        .tempfile_in(cache)
        .map_err(|e| e.to_string())?;
    let path = temp.path().to_path_buf();
    let mut cmd = ffmpeg();
    cmd.args([
        "-y",
        "-v",
        "error",
        "-protocol_whitelist",
        "file,pipe",
        "-i",
    ])
    .arg(file)
    .args([
        "-map",
        "0:V:0",
        "-map",
        "0:a:0?",
        "-vf",
        "scale=960:540:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "26",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-movflags",
        "+faststart",
    ])
    .arg(&path);
    execute(cmd, "Preview proxy")?;
    let (_, path) = temp.keep().map_err(|e| e.to_string())?;
    Ok(path)
}
fn number_after<'a>(line: &'a str, key: &str) -> Option<f64> {
    line.split_once(key)?
        .1
        .split_whitespace()
        .next()?
        .parse::<f64>()
        .ok()
        .filter(|x| x.is_finite())
}
pub fn silence(media: &Media, clip: &Clip) -> Result<Vec<Interval>> {
    if !media.has_audio {
        return Err("Selected video has no audio".into());
    }
    let mut cmd = ffmpeg();
    cmd.args(["-v", "info"]);
    input(&mut cmd, media, clip)?;
    cmd.args([
        "-map",
        "0:a:0",
        "-vn",
        "-af",
        "asetpts=PTS-STARTPTS,silencedetect=noise=-35dB:d=0.5",
        "-f",
        "null",
        "-",
    ]);
    let out = execute(cmd, "Silence detection")?;
    Ok(parse_silence(
        &String::from_utf8_lossy(&out.stderr),
        clip.duration_ms,
    ))
}
pub fn parse_silence(log: &str, duration: u64) -> Vec<Interval> {
    let mut starts = None;
    let mut result = Vec::new();
    let ms = |x: f64| ((x.max(0.0) * 1000.0).round() as u64).min(duration);
    for line in log.lines() {
        if let Some(n) = number_after(line, "silence_start:") {
            starts = Some(ms(n));
        }
        if let Some(n) = number_after(line, "silence_end:") {
            if let Some(start) = starts.take() {
                let end = ms(n);
                if end > start {
                    result.push(Interval {
                        start_ms: start,
                        end_ms: end,
                    });
                }
            }
        }
    }
    if let Some(start) = starts {
        if duration > start {
            result.push(Interval {
                start_ms: start,
                end_ms: duration,
            });
        }
    }
    result
}
pub fn scenes(media: &Media, clip: &Clip) -> Result<Vec<u64>> {
    let mut cmd = ffmpeg();
    cmd.args(["-v", "info"]);
    input(&mut cmd, media, clip)?;
    cmd.args([
        "-map",
        "0:V:0",
        "-an",
        "-vf",
        "setpts=PTS-STARTPTS,scale=320:-2,select=gt(scene\\,0.35),showinfo",
        "-f",
        "null",
        "-",
    ]);
    let out = execute(cmd, "Scene detection")?;
    let mut points = Vec::new();
    for line in String::from_utf8_lossy(&out.stderr).lines() {
        if line.contains("showinfo") {
            if let Some(n) = number_after(line, "pts_time:") {
                let ms = (n.max(0.0) * 1000.0).round() as u64;
                if ms >= 100 && ms + 100 <= clip.duration_ms {
                    points.push(ms);
                }
            }
        }
    }
    points.sort_unstable();
    points.dedup();
    Ok(points)
}
pub fn transcribe(
    media: &Media,
    clip: &Clip,
    model: &str,
    language: &str,
    whisper: Option<String>,
) -> Result<String> {
    if !media.has_audio {
        return Err("Selected video has no audio".into());
    }
    if !["auto", "en", "km"].contains(&language) {
        return Err("Unsupported language".into());
    }
    let model = local_file(model, &["bin"])?;
    // Only a user-selected executable or a locally installed whisper-cli is run.
    let program = if let Some(path) = whisper {
        let file = local_file(&path, &[])?;
        let name = file
            .file_name()
            .and_then(|v| v.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if name != "whisper-cli" && name != "whisper-cli.exe" {
            return Err("Select a trusted whisper-cli executable".into());
        }
        file
    } else {
        media::executable("whisper-cli")
    };
    let work = tempfile::tempdir().map_err(|e| e.to_string())?;
    let mut extract = ffmpeg();
    extract.current_dir(work.path()).args(["-y", "-v", "error"]);
    input(&mut extract, media, clip)?;
    extract.args([
        "-map",
        "0:a:0",
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        "audio.wav",
    ]);
    execute(extract, "Audio extraction")?;
    let mut infer = command(&program);
    infer.current_dir(work.path()).arg("-m").arg(model).args([
        "-f",
        "audio.wav",
        "-l",
        language,
        "-osrt",
        "-of",
        "captions",
    ]);
    execute(infer, "Whisper transcription")?;
    fs::read_to_string(work.path().join("captions.srt"))
        .map_err(|e| format!("Whisper did not produce an SRT file: {e}"))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn silence_parser_handles_open_ended_and_bounds() {
        let out = parse_silence(
            "silence_start: 0.2\nsilence_end: 1.0 | silence_duration: 0.8\nsilence_start: 2.4",
            3000,
        );
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].start_ms, 200);
        assert_eq!(out[1].end_ms, 3000);
    }
    #[test]
    fn graph_contains_normalized_audio_video() {
        let p = Project {
            schema_version: 1,
            name: "test".into(),
            media: vec![Media {
                id: "m".into(),
                path: "unused.mp4".into(),
                name: "source".into(),
                duration_ms: 1000,
                width: 640,
                height: 360,
                has_audio: false,
            }],
            clips: vec![Clip {
                id: "c".into(),
                media_id: "m".into(),
                start_ms: 0,
                duration_ms: 1000,
                volume: 1.0,
                effect: Default::default(),
                captions: vec![],
            }],
            sound_effects: vec![],
            ratio: "9:16".into(),
            fps: 30,
        };
        let f = ffmpeg_graph(&p, false).unwrap();
        assert!(f.contains("scale=1080:1920"));
        assert!(f.contains("anullsrc"));
        assert!(f.contains("concat=n=1"));
        let mut edited = p;
        for (effect, filter) in [
            (model::Effect::Monochrome, "eq=saturation=0"),
            (model::Effect::Vivid, "eq=saturation=1.25:contrast=1.06"),
            (model::Effect::Warm, "eq=gamma_r=1.08:gamma_b=0.94"),
        ] {
            edited.clips[0].effect = effect;
            assert!(ffmpeg_graph(&edited, false).unwrap().contains(filter));
        }
    }
}
