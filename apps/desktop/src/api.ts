import { invoke, convertFileSrc, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { Clip, Interval, Media, Project, SoundEffect } from "./model";
const mediaExtensions = [
  "mp4",
  "mov",
  "m4v",
  "mkv",
  "webm",
  "avi",
  "mts",
  "m2ts",
];
export const native = isTauri();
export async function chooseMedia(): Promise<string[]> {
  const selected = await open({
    multiple: true,
    directory: false,
    filters: [{ name: "Video", extensions: mediaExtensions }],
  });
  return Array.isArray(selected) ? selected : selected ? [selected] : [];
}
export const importMedia = (path: string, id: string) =>
  invoke<Media>("import_media", { path, id });
export const previewUrl = (path: string) => convertFileSrc(path);
export async function openProject(): Promise<{
  project: Project;
  path: string;
} | null> {
  const path = await open({
    multiple: false,
    filters: [{ name: "Samith project", extensions: ["json"] }],
  });
  if (typeof path !== "string") return null;
  return { project: await invoke<Project>("load_project", { path }), path };
}
export async function saveProject(
  project: Project,
  path?: string,
): Promise<string | null> {
  const selected =
    path ??
    (await save({
      defaultPath: project.name + ".samith.json",
      filters: [{ name: "Samith project", extensions: ["json"] }],
    }));
  if (!selected) return null;
  await invoke("save_project", { path: selected, project });
  return selected;
}
export async function exportVideo(
  project: Project,
  burnCaptions: boolean,
): Promise<string | null> {
  const path = await save({
    defaultPath: project.name + ".mp4",
    filters: [{ name: "MP4 video", extensions: ["mp4"] }],
  });
  if (!path) return null;
  await invoke("export_video", { project, path, burnCaptions });
  return path;
}
export async function exportSrt(project: Project): Promise<string | null> {
  const path = await save({
    defaultPath: project.name + ".srt",
    filters: [{ name: "SubRip captions", extensions: ["srt"] }],
  });
  if (!path) return null;
  await invoke("export_srt", { project, path });
  return path;
}
export type ToolStatus = {
  ffmpeg: boolean; ffprobe: boolean; encoder: boolean; aac: boolean; subtitles: boolean;
};
export const checkTools = () => invoke<ToolStatus>("check_tools");
export const installTools = () => invoke<ToolStatus>("install_tools");
export const createProxy = (media: Media) =>
  invoke<string>("create_proxy", { media });
export const detectSilence = (media: Media, clip: Clip) =>
  invoke<Interval[]>("detect_silence", { media, clip });
export const detectScenes = (media: Media, clip: Clip) =>
  invoke<number[]>("detect_scenes", { media, clip });
export async function chooseModel(): Promise<string | null> {
  const path = await open({
    multiple: false,
    filters: [{ name: "Whisper GGML model", extensions: ["bin"] }],
  });
  return typeof path === "string" ? path : null;
}
export async function chooseWhisper(): Promise<string | null> {
  const path = await open({ multiple: false });
  return typeof path === "string" ? path : null;
}
export const transcribe = (
  media: Media,
  clip: Clip,
  model: string,
  language: string,
  whisper: string | null,
) => invoke<string>("transcribe", { media, clip, model, language, whisper });

export async function chooseSfx(id: string, startMs: number): Promise<SoundEffect | null> {
  const path = await open({ multiple: false, filters: [{name: "WAV", extensions: ["wav"]}] });
  return typeof path === "string" ? invoke<SoundEffect>("import_sfx", {path, id, startMs}) : null;
}
export async function downloadSfx(key: string, url: string, id: string, startMs: number): Promise<SoundEffect> {
  // Fetch only explicit, user-selected catalog assets. Never upload project data.
  if (!["whip", "whoosh", "mouse-click"].includes(key) ||
      url !== `https://remotion.media/${key}.wav`) throw new Error("Unknown catalog sound");
  const response = await fetch(url, { credentials: "omit", redirect: "error", signal: AbortSignal.timeout(20000) });
  if (!response.ok || !response.body) throw new Error("Catalog sound unavailable");
  const reader = response.body.getReader();
  const bytes: number[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (bytes.length + value.length > 1024 * 1024) throw new Error("Catalog sound exceeds size limit");
      for (const byte of value) bytes.push(byte);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return invoke<SoundEffect>("cache_sfx", {key, id, startMs, bytes});
}
