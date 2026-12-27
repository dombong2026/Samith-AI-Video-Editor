export type Media = {
  id: string;
  path: string;
  name: string;
  durationMs: number;
  width: number;
  height: number;
  hasAudio: boolean;
};
export type Caption = {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
};
export type Effect = "none" | "monochrome" | "vivid" | "warm";
export type Clip = {
  id: string;
  mediaId: string;
  startMs: number;
  durationMs: number;
  volume: number;
  effect?: Effect;
  captions: Caption[];
};
export type Ratio = "16:9" | "9:16" | "1:1" | "4:5" | "19:6";
export type SoundEffect = { id: string; path: string; name: string; startMs: number; durationMs: number; volume: number };
export type Project = {
  schemaVersion: 1;
  name: string;
  media: Media[];
  clips: Clip[];
  soundEffects?: SoundEffect[];
  ratio: Ratio;
  fps: 24 | 30 | 60;
};
export const PRESETS: Record<Ratio, { width: number; height: number }> = {
  "16:9": { width: 1920, height: 1080 },
  "9:16": { width: 1080, height: 1920 },
  "1:1": { width: 1080, height: 1080 },
  "4:5": { width: 1080, height: 1350 },
  "19:6": { width: 2280, height: 720 },
};
export const newId = () => globalThis.crypto.randomUUID();
export const emptyProject = (): Project => ({
  schemaVersion: 1,
  name: "Untitled project",
  media: [],
  clips: [],
  ratio: "16:9",
  fps: 30,
});
export const clipFromMedia = (m: Media): Clip => ({
  id: newId(),
  mediaId: m.id,
  startMs: 0,
  durationMs: m.durationMs,
  volume: 1,
  captions: [],
});
export const totalMs = (p: Project) =>
  p.clips.reduce((s, c) => s + c.durationMs, 0);
export function locate(p: Project, time: number) {
  let offset = 0;
  for (const clip of p.clips) {
    if (time < offset + clip.durationMs || clip === p.clips.at(-1))
      return {
        clip,
        offset,
        relative: Math.max(0, Math.min(clip.durationMs, time - offset)),
        media: p.media.find((m) => m.id === clip.mediaId)!,
      };
    offset += clip.durationMs;
  }
  return null;
}
export const clipOffset = (p: Project, id: string) => {
  let offset = 0;
  for (const c of p.clips) {
    if (c.id === id) return offset;
    offset += c.durationMs;
  }
  return -1;
};
export function sliceClip(c: Clip, from: number, to: number): Clip {
  if (
    !Number.isSafeInteger(from) ||
    !Number.isSafeInteger(to) ||
    from < 0 ||
    to > c.durationMs ||
    to - from < 100
  )
    throw new Error("Clip must be at least 100 ms.");
  return {
    ...c,
    id: newId(),
    startMs: c.startMs + from,
    durationMs: to - from,
    captions: c.captions
      .filter((x) => x.endMs > from && x.startMs < to)
      .map((x) => ({
        ...x,
        id: newId(),
        startMs: Math.max(0, x.startMs - from),
        endMs: Math.min(to - from, x.endMs - from),
      })),
  };
}
export function replaceClip(p: Project, id: string, clips: Clip[]): Project {
  return { ...p, clips: p.clips.flatMap((c) => (c.id === id ? clips : [c])) };
}
export function splitAt(p: Project, id: string, relative: number): Project {
  const c = p.clips.find((c) => c.id === id);
  if (!c) return p;
  return replaceClip(p, id, [
    sliceClip(c, 0, relative),
    sliceClip(c, relative, c.durationMs),
  ]);
}
export function trimClip(
  p: Project,
  id: string,
  fromMs: number,
  toMs: number,
): Project {
  const c = p.clips.find((c) => c.id === id);
  if (!c) return p;
  return replaceClip(p, id, [{ ...sliceClip(c, fromMs, toMs), id: c.id }]);
}
export function moveClip(p: Project, id: string, delta: -1 | 1): Project {
  const i = p.clips.findIndex((c) => c.id === id),
    j = i + delta;
  if (i < 0 || j < 0 || j >= p.clips.length) return p;
  const clips = [...p.clips];
  [clips[i], clips[j]] = [clips[j], clips[i]];
  return { ...p, clips };
}
export type Interval = { startMs: number; endMs: number };
export function removeSilence(
  p: Project,
  id: string,
  silences: Interval[],
): Project {
  const c = p.clips.find((c) => c.id === id);
  if (!c) return p;
  const intervals = silences
    .filter((x) => Number.isFinite(x.startMs) && Number.isFinite(x.endMs))
    .map((x) => ({
      startMs: Math.max(0, Math.min(c.durationMs, Math.round(x.startMs))),
      endMs: Math.max(0, Math.min(c.durationMs, Math.round(x.endMs))),
    }))
    .filter((x) => x.endMs > x.startMs)
    .sort((a, b) => a.startMs - b.startMs);
  if (!intervals.length) return p;
  const kept: Clip[] = [];
  let cursor = 0;
  for (const s of intervals) {
    if (s.startMs - cursor >= 100) kept.push(sliceClip(c, cursor, s.startMs));
    cursor = Math.max(cursor, s.endMs);
  }
  if (c.durationMs - cursor >= 100)
    kept.push(sliceClip(c, cursor, c.durationMs));
  return replaceClip(p, id, kept);
}
export function splitScenes(p: Project, id: string, points: number[]): Project {
  const c = p.clips.find((c) => c.id === id);
  if (!c) return p;
  const cuts = Array.from(new Set(points.map(Math.round)))
    .filter((x) => Number.isFinite(x) && x >= 100 && x <= c.durationMs - 100)
    .sort((a, b) => a - b);
  if (!cuts.length) return p;
  const clips: Clip[] = [];
  let last = 0;
  for (const x of cuts) {
    if (x - last >= 100) {
      clips.push(sliceClip(c, last, x));
      last = x;
    }
  }
  clips.push(sliceClip(c, last, c.durationMs));
  return replaceClip(p, id, clips);
}
const timestamp = (ms: number) => {
  const t = Math.max(0, Math.floor(ms));
  return (
    [
      Math.floor(t / 3600000),
      Math.floor(t / 60000) % 60,
      Math.floor(t / 1000) % 60,
    ]
      .map((x) => String(x).padStart(2, "0"))
      .join(":") +
    "," +
    String(t % 1000).padStart(3, "0")
  );
};
export const clock = (ms: number) => timestamp(ms).replace(",", ".");
export function parseSrt(s: string, durationMs: number): Caption[] {
  const cues: Caption[] = [];
  const time = (v: string) => {
    const [h, m, ss, ms] = v.split(/[:,.]/).map(Number);
    return ((h * 60 + m) * 60 + ss) * 1000 + ms;
  };
  for (const block of s
    .replace(/^\uFEFF/, "")
    .replace(/\r/g, "")
    .trim()
    .split(/\n\s*\n/)) {
    const lines = block.split("\n");
    const i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) continue;
    const match = lines[i].match(
      /(\d+:\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d+:\d{2}:\d{2}[,.]\d{3})/,
    );
    if (!match) continue;
    const startMs = Math.max(0, time(match[1])),
      endMs = Math.min(durationMs, time(match[2]));
    const text = lines
      .slice(i + 1)
      .join("\n")
      .trim();
    if (startMs < endMs && text)
      cues.push({ id: newId(), startMs, endMs, text });
  }
  return cues.sort((a, b) => a.startMs - b.startMs);
}
export function projectSrt(p: Project): string {
  let i = 0,
    offset = 0;
  const blocks: string[] = [];
  for (const clip of p.clips) {
    for (const c of [...clip.captions].sort((a, b) => a.startMs - b.startMs))
      blocks.push(
        `${++i}\n${timestamp(offset + c.startMs)} --> ${timestamp(offset + c.endMs)}\n${c.text}\n`,
      );
    offset += clip.durationMs;
  }
  return blocks.join("\n");
}

export function duplicateClip(p: Project, id: string): Project {
  const clip = p.clips.find((c) => c.id === id);
  if (!clip) return p;
  const copy: Clip = {
    ...clip,
    id: newId(),
    captions: clip.captions.map((caption) => ({ ...caption, id: newId() })),
  };
  return replaceClip(p, id, [clip, copy]);
}


// Clipboard entries are immutable snapshots; pasted clips and their captions get new IDs.
export function pasteClip(p: Project, copied: Clip, after: string | null): Project {
  if (!p.media.some((m) => m.id === copied.mediaId)) return p;
  const copy = { ...copied, id: newId(), captions: copied.captions.map(c => ({ ...c, id: newId() })) };
  const index = p.clips.findIndex(c => c.id === after);
  const clips = [...p.clips];
  clips.splice(index < 0 ? clips.length : index + 1, 0, copy);
  return { ...p, clips };
}
export function extendClip(p: Project, id: string): Project {
  const c = p.clips.find(c => c.id === id);
  const m = p.media.find(m => m.id === c?.mediaId);
  if (!c || !m || c.startMs + c.durationMs >= m.durationMs) return p;
  return replaceClip(p, id, [{ ...c, durationMs: m.durationMs - c.startMs }]);
}
export function canJoin(p: Project, id: string): boolean {
  const i = p.clips.findIndex(c => c.id === id);
  const a = p.clips[i], b = p.clips[i + 1];
  return !!a && !!b && a.mediaId === b.mediaId && a.startMs + a.durationMs === b.startMs &&
    a.volume === b.volume && (a.effect ?? "none") === (b.effect ?? "none") &&
    a.captions.length + b.captions.length <= 5000;
}
export function joinWithNext(p: Project, id: string): Project {
  if (!canJoin(p, id)) return p;
  const index = p.clips.findIndex(c => c.id === id);
  const a = p.clips[index], b = p.clips[index + 1];
  const joined = { ...a, durationMs: a.durationMs + b.durationMs,
    captions: [...a.captions, ...b.captions.map(c => ({ ...c, startMs: c.startMs + a.durationMs, endMs: c.endMs + a.durationMs }))] };
  return { ...p, clips: [...p.clips.slice(0, index), joined, ...p.clips.slice(index + 2)] };
}

// Silence/scene detection is local heuristic analysis. Build a non-destructive edit proposal.
export function smartEdit(p: Project, id: string, silences: Interval[], scenes: number[]): Project {
  const source = p.clips.find(c => c.id === id);
  if (!source) return p;
  let reduced = silences.length ? removeSilence(p, id, silences) : p;
  // Never remove the entire selected clip automatically.
  if (!reduced.clips.some(c => c.id === id || !p.clips.includes(c))) reduced = p;
  const retained = reduced.clips.filter(c => c.id === id || !p.clips.includes(c));
  for (const c of retained) {
    const offset = c.startMs - source.startMs;
    const cuts = scenes.map(x => x - offset).filter(x => x >= 100 && x <= c.durationMs - 100);
    if (cuts.length) reduced = splitScenes(reduced, c.id, cuts);
  }
  if (reduced.clips.length > 32) throw new Error("Smart edit would exceed the 32-clip export limit. Analyze a shorter section.");
  return reduced;
}
