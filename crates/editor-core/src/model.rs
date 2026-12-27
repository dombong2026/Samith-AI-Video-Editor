use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

pub type Result<T> = std::result::Result<T, String>;
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Media {
    pub id: String,
    pub path: String,
    pub name: String,
    pub duration_ms: u64,
    pub width: u32,
    pub height: u32,
    pub has_audio: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Caption {
    pub id: String,
    pub start_ms: u64,
    pub end_ms: u64,
    pub text: String,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Effect {
    #[default]
    None,
    Monochrome,
    Vivid,
    Warm,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Clip {
    pub id: String,
    pub media_id: String,
    pub start_ms: u64,
    pub duration_ms: u64,
    pub volume: f64,
    #[serde(default)]
    pub effect: Effect,
    pub captions: Vec<Caption>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SoundEffect {
    pub id: String,
    pub path: String,
    pub name: String,
    pub start_ms: u64,
    pub duration_ms: u64,
    pub volume: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub schema_version: u32,
    pub name: String,
    pub media: Vec<Media>,
    pub clips: Vec<Clip>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sound_effects: Vec<SoundEffect>,
    pub ratio: String,
    pub fps: u32,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Interval {
    pub start_ms: u64,
    pub end_ms: u64,
}
pub fn canvas(ratio: &str) -> Result<(u32, u32)> {
    match ratio {
        "16:9" => Ok((1920, 1080)),
        "9:16" => Ok((1080, 1920)),
        "1:1" => Ok((1080, 1080)),
        "4:5" => Ok((1080, 1350)),
        "19:6" => Ok((2280, 720)),
        _ => Err("Unsupported aspect ratio".into()),
    }
}
impl Clip {
    pub fn validate(&self, media: &Media) -> Result<()> {
        if self.media_id != media.id
            || self.id.is_empty()
            || self.duration_ms < 100
            || self
                .start_ms
                .checked_add(self.duration_ms)
                .filter(|end| *end <= media.duration_ms)
                .is_none()
            || !self.volume.is_finite()
            || !(0.0..=1.0).contains(&self.volume)
            || self.captions.len() > 5000
        {
            return Err("Invalid clip or source boundaries".into());
        }
        for c in &self.captions {
            if c.start_ms >= c.end_ms
                || c.end_ms > self.duration_ms
                || c.text.trim().is_empty()
                || c.text.len() > 16384
                || c.text.contains('\0')
            {
                return Err("Invalid caption text or time range".into());
            }
        }
        Ok(())
    }
}
impl Project {
    pub fn validate(&self) -> Result<()> {
        canvas(&self.ratio)?;
        if self.schema_version != 1
            || ![24, 30, 60].contains(&self.fps)
            || self.name.len() > 400
            || self.media.len() > 500
            || self.clips.len() > 200
        {
            return Err("Invalid project or unsupported project version/size".into());
        }
        let mut ids = HashSet::new();
        for m in &self.media {
            if m.id.is_empty()
                || !ids.insert(&m.id)
                || m.duration_ms < 100
                || m.duration_ms > 86_400_000
                || m.width == 0
                || m.height == 0
                || m.path.is_empty()
            {
                return Err("Invalid media metadata".into());
            }
        }
        let media: HashMap<_, _> = self.media.iter().map(|m| (&m.id, m)).collect();
        let mut clips = HashSet::new();
        let mut total = 0u64;
        for c in &self.clips {
            if !clips.insert(&c.id) {
                return Err("Duplicate clip ID".into());
            }
            c.validate(media.get(&c.media_id).ok_or("Unknown clip media")?)?;
            total = total
                .checked_add(c.duration_ms)
                .ok_or("Timeline overflow")?;
        }
        let mut effect_ids = HashSet::new();
        if self.sound_effects.len() > 32 || self.sound_effects.iter().any(|s| {
            s.id.is_empty() || !effect_ids.insert(&s.id) || s.path.is_empty()
                || s.name.len() > 400 || s.start_ms >= 86_400_000
                || s.duration_ms == 0 || s.duration_ms > 60_000
                || !s.volume.is_finite() || !(0.0..=1.0).contains(&s.volume)
        }) {
            return Err("Invalid sound effect metadata".into());
        }
        if total > 86_400_000 {
            return Err("Timeline exceeds 24 hours".into());
        }
        Ok(())
    }
    pub fn source(&self, c: &Clip) -> Result<&Media> {
        self.media
            .iter()
            .find(|m| m.id == c.media_id)
            .ok_or_else(|| "Missing source".into())
    }
}
fn timestamp(ms: u64) -> String {
    format!(
        "{:02}:{:02}:{:02},{:03}",
        ms / 3600000,
        (ms / 60000) % 60,
        (ms / 1000) % 60,
        ms % 1000
    )
}
pub fn srt(project: &Project) -> String {
    let mut result = String::new();
    let mut offset = 0;
    let mut n = 0;
    for clip in &project.clips {
        let mut captions: Vec<_> = clip.captions.iter().collect();
        captions.sort_by_key(|c| c.start_ms);
        for c in captions {
            n += 1;
            // Prevent blank lines or raw tags from accidentally creating new SRT cue blocks.
            let text = c
                .text
                .replace('\r', "")
                .lines()
                .filter(|l| !l.trim().is_empty())
                .collect::<Vec<_>>()
                .join("\n");
            result.push_str(&format!(
                "{}\n{} --> {}\n{}\n\n",
                n,
                timestamp(offset + c.start_ms),
                timestamp(offset + c.end_ms),
                text
            ));
        }
        offset += clip.duration_ms;
    }
    result
}

#[cfg(test)]
mod effect_tests {
    use super::*;
    #[test]
    fn existing_clip_json_defaults_to_original_effect() {
        let clip: Clip = serde_json::from_str(r#"{"id":"c","mediaId":"m","startMs":0,"durationMs":1000,"volume":1,"captions":[]}"#).unwrap();
        assert_eq!(clip.effect, Effect::None);
        let mut edited = clip;
        edited.effect = Effect::Warm;
        let encoded = serde_json::to_string(&edited).unwrap();
        assert!(encoded.contains(r#""effect":"warm""#));
    }

    #[test]
    fn legacy_schema_without_effects_is_supported() {
        let p: Project = serde_json::from_str(r#"{"schemaVersion":1,"name":"legacy","media":[],"clips":[],"ratio":"16:9","fps":30}"#).unwrap();
        p.validate().unwrap();
        assert!(p.sound_effects.is_empty());
        assert!(!serde_json::to_string(&p).unwrap().contains("soundEffects"));
    }
}
