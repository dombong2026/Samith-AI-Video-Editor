use samith_editor_core::{
    engine, media,
    model::{Caption, Clip, Project},
};

#[test]
#[ignore = "requires installed FFmpeg with libx264 and AAC"]
fn real_media_pipeline() {
    let work = tempfile::tempdir().unwrap();
    let first = work.path().join("landscape.mp4");
    let second = work.path().join("portrait.mp4");
    let mut cmd = media::ffmpeg();
    cmd.args([
        "-y",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=blue:s=320x180:r=30:d=2",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=48000:cl=stereo",
        "-t",
        "2",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
    ])
    .arg(&first);
    media::execute(cmd, "fixture 1").unwrap();
    let mut cmd = media::ffmpeg();
    cmd.args([
        "-y",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=red:s=180x320:r=30:d=2",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
    ])
    .arg(&second);
    media::execute(cmd, "fixture 2").unwrap();
    let m1 = media::probe(first.to_str().unwrap(), "m1".into()).unwrap();
    let m2 = media::probe(second.to_str().unwrap(), "m2".into()).unwrap();
    assert!(m1.has_audio);
    assert!(!m2.has_audio);
    let c1 = Clip {
        id: "c1".into(),
        media_id: m1.id.clone(),
        start_ms: 500,
        duration_ms: 1000,
        volume: 0.5,
        effect: samith_editor_core::model::Effect::Monochrome,
        captions: vec![Caption {
            id: "sub".into(),
            start_ms: 0,
            end_ms: 500,
            text: "Test caption".into(),
        }],
    };
    let c2 = Clip {
        id: "c2".into(),
        media_id: m2.id.clone(),
        start_ms: 0,
        duration_ms: 1000,
        volume: 1.0,
        effect: Default::default(),
        captions: vec![],
    };
    let silences = engine::silence(&m1, &c1).unwrap();
    assert!(!silences.is_empty());
    assert_eq!(silences[0].start_ms, 0);
    assert!(engine::scenes(&m2, &c2).unwrap().is_empty());
    let p = Project {
        schema_version: 1,
        name: "Pipeline smoke test".into(),
        media: vec![m1, m2],
        clips: vec![c1, c2],
        sound_effects: vec![],
        ratio: "9:16".into(),
        fps: 30,
    };
    let dest = work.path().join("output.mp4");
    engine::export(p.clone(), dest.to_str().unwrap().into(), false).unwrap();
    let result = media::probe(dest.to_str().unwrap(), "export".into()).unwrap();
    assert_eq!((result.width, result.height), (1080, 1920));
    assert!(result.has_audio);
    assert!((1900..=2100).contains(&result.duration_ms));
    assert!(engine::export(p.clone(), first.to_str().unwrap().into(), false).is_err());
    // Generate a synthetic test tone (not a third-party asset) and mix it at 500ms.
    let wav = work.path().join("effect.wav");
    let mut cmd = media::ffmpeg();
    cmd.args(["-y", "-v", "error", "-f", "lavfi", "-i",
        "sine=frequency=1000:duration=0.25", "-c:a", "pcm_s16le"]).arg(&wav);
    media::execute(cmd, "test effect").unwrap();
    let mut mixed = p.clone();
    mixed.sound_effects.push(media::probe_sfx(wav.to_str().unwrap(), "sfx".into(), 500, 0.5).unwrap());
    let mixed_dest = work.path().join("mixed.mp4");
    engine::export(mixed, mixed_dest.to_str().unwrap().into(), false).unwrap();
    let mixed_result = media::probe(mixed_dest.to_str().unwrap(), "mixed".into()).unwrap();
    assert!((1900..=2100).contains(&mixed_result.duration_ms));
    let mut cmd = media::ffmpeg();
    cmd.args(["-v", "info", "-ss", "0.5", "-t", "0.25", "-i"]).arg(&mixed_dest)
        .args(["-vn", "-af", "volumedetect", "-f", "null", "-"]);
    let output = media::execute(cmd, "check mixed sound").unwrap();
    let log = String::from_utf8_lossy(&output.stderr);
    let peak = log.lines().find_map(|line| line.split_once("max_volume: ")
        .and_then(|(_, value)| value.split_whitespace().next()?.parse::<f64>().ok())).unwrap();
    assert!(peak > -50.0, "expected audible SFX, got {peak} dB");
    let proxy = engine::proxy(&p.media[1], work.path()).unwrap();
    assert!(proxy.is_file());
    // libass is optional; check burning when supported by the locally installed FFmpeg.
    let mut cmd = media::ffmpeg();
    cmd.arg("-filters");
    let filters = media::execute(cmd, "list filters").unwrap();
    if String::from_utf8_lossy(&filters.stdout)
        .split_whitespace()
        .any(|x| x == "subtitles")
    {
        engine::export(
            p,
            work.path().join("captions.mp4").to_str().unwrap().into(),
            true,
        )
        .unwrap();
    }
}
