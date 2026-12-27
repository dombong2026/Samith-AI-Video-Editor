import type { Project } from "./model.ts";

// Round cumulative boundaries, not each clip independently, to avoid timeline drift.
export function timelineFrames(project: Project) {
  let offset = 0;
  return project.clips.map(clip => {
    const from = Math.round(offset * project.fps / 1000);
    offset += clip.durationMs;
    const end = Math.round(offset * project.fps / 1000);
    return { clip, from, durationInFrames: Math.max(1, end - from),
      trimBefore: Math.round(clip.startMs * project.fps / 1000) };
  });
}
export const frameAt = (ms: number, fps: number, frameCount: number) =>
  Math.max(0, Math.min(frameCount - 1, Math.round(ms * fps / 1000)));
