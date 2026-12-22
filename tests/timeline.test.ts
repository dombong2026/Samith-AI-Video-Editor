import test from "node:test";
import assert from "node:assert/strict";
import {
  clipFromMedia,
  emptyProject,
  totalMs,
  locate,
  splitAt,
  trimClip,
  moveClip,
  duplicateClip,
  pasteClip, extendClip, canJoin, joinWithNext, smartEdit,
  removeSilence,
  splitScenes,
  parseSrt,
  projectSrt,
  PRESETS,
} from "../apps/desktop/src/model.ts";
import type { Media, Project } from "../apps/desktop/src/model.ts";
const media: Media = {
  id: "media-1",
  path: "/fixture/video.mp4",
  name: "video.mp4",
  durationMs: 10000,
  width: 1920,
  height: 1080,
  hasAudio: true,
};
function sample(): Project {
  const a = clipFromMedia(media);
  a.captions = [{ id: "caption", text: "សួស្តី", startMs: 1000, endMs: 4000 }];
  return { ...emptyProject(), media: [media], clips: [a] };
}
test("export presets have exact aspect ratios", () => {
  for (const [ratio, d] of Object.entries(PRESETS)) {
    const [w, h] = ratio.split(":").map(Number);
    assert.equal(d.width * h, d.height * w);
  }
});
test("split preserves source bounds and partitions captions", () => {
  const p = sample();
  const next = splitAt(p, p.clips[0].id, 2500);
  assert.equal(totalMs(next), 10000);
  assert.equal(next.clips[1].startMs, 2500);
  assert.equal(next.clips[0].captions[0].endMs, 2500);
  assert.equal(next.clips[1].captions[0].startMs, 0);
  assert.equal(next.clips[1].captions[0].endMs, 1500);
  assert.equal(p.clips.length, 1);
});
test("trim shifts captions relative to retained range", () => {
  const p = sample();
  const next = trimClip(p, p.clips[0].id, 2000, 6000);
  assert.equal(next.clips[0].startMs, 2000);
  assert.equal(totalMs(next), 4000);
  assert.equal(next.clips[0].captions[0].startMs, 0);
  assert.equal(next.clips[0].captions[0].endMs, 2000);
});
test("reject out-of-bounds and too-short clips", () => {
  const p = sample();
  assert.throws(() => splitAt(p, p.clips[0].id, 0));
  assert.throws(() => trimClip(p, p.clips[0].id, -1, 200));
  assert.throws(() => trimClip(p, p.clips[0].id, 0, 10001));
});
test("locate and move keep total duration", () => {
  const p = sample();
  const q = splitAt(p, p.clips[0].id, 4000);
  const second = q.clips[1];
  const r = moveClip(q, second.id, -1);
  assert.equal(totalMs(r), 10000);
  assert.equal(r.clips[0].id, second.id);
  assert.equal(locate(r, 6000)?.clip.id, q.clips[0].id);
  assert.equal(locate(r, 10000)?.relative, 4000);
});
test("silence removal merges overlapping ranges and keeps speech", () => {
  const p = sample();
  const q = removeSilence(p, p.clips[0].id, [
    { startMs: 6000, endMs: 9000 },
    { startMs: 2000, endMs: 4000 },
    { startMs: 3500, endMs: 5000 },
  ]);
  assert.deepEqual(
    q.clips.map((c) => [c.startMs, c.durationMs]),
    [
      [0, 2000],
      [5000, 1000],
      [9000, 1000],
    ],
  );
});
test("scene split deduplicates markers and discards tiny edges", () => {
  const p = sample();
  const q = splitScenes(p, p.clips[0].id, [0, 3000, 3000, 6000, 9990]);
  assert.deepEqual(
    q.clips.map((c) => c.durationMs),
    [3000, 3000, 4000],
  );
});
test("parse Khmer SRT with multi-line captions and clamp end", () => {
  const cues = parseSrt(
    "1\r\n00:00:01,000 --> 00:00:04,000\r\nសួស្តី\r\nHello\r\n\r\n",
    3000,
  );
  assert.equal(cues[0].text, "សួស្តី\nHello");
  assert.equal(cues[0].endMs, 3000);
});
test("project captions use global timeline offsets", () => {
  const p = sample();
  p.clips.push({
    ...clipFromMedia(media),
    captions: [{ id: "next", startMs: 0, endMs: 1000, text: "Next" }],
  });
  assert.match(projectSrt(p), /00:00:10,000 --> 00:00:11,000\nNext/);
});

test("duplicate inserts an independent clip with fresh caption IDs", () => {
  const p = sample();
  const q = duplicateClip(p, p.clips[0].id);
  assert.equal(p.clips.length, 1);
  assert.equal(q.clips.length, 2);
  assert.equal(totalMs(q), 20000);
  assert.equal(q.media, p.media);
  const [original, copy] = q.clips;
  assert.notEqual(copy.id, original.id);
  assert.notEqual(copy.captions[0].id, original.captions[0].id);
  assert.deepEqual({...copy, id: original.id, captions: copy.captions.map((c, i) => ({...c, id: original.captions[i].id}))}, original);
  assert.notEqual(copy.captions[0], original.captions[0]);
  assert.equal(duplicateClip(p, "missing"), p);
});


test("paste inserts a fresh copy after the selected clip", () => {
  const p = sample();
  const q = pasteClip(p, p.clips[0], p.clips[0].id);
  assert.equal(q.clips.length, 2);
  assert.equal(q.clips[1].mediaId, p.clips[0].mediaId);
  assert.notEqual(q.clips[1].id, p.clips[0].id);
  assert.notEqual(q.clips[1].captions[0].id, p.clips[0].captions[0].id);
  assert.equal(pasteClip(emptyProject(), p.clips[0], null).clips.length, 0);
});

test("extend restores the remaining source without moving captions", () => {
  const p = sample();
  const q = trimClip(p, p.clips[0].id, 2000, 5000);
  const r = extendClip(q, q.clips[0].id);
  assert.equal(r.clips[0].startMs, 2000);
  assert.equal(r.clips[0].durationMs, 8000);
  assert.deepEqual(r.clips[0].captions, q.clips[0].captions);
});

test("join only compatible contiguous segments and rebase captions", () => {
  const p = sample();
  const q = splitAt(p, p.clips[0].id, 2500);
  assert.equal(canJoin(q, q.clips[0].id), true);
  const r = joinWithNext(q, q.clips[0].id);
  assert.equal(r.clips.length, 1);
  assert.equal(totalMs(r), 10000);
  assert.equal(r.clips[0].captions[1].startMs, 2500);
  assert.equal(r.clips[0].captions[1].endMs, 4000);
  q.clips[1].effect = "warm";
  assert.equal(canJoin(q, q.clips[0].id), false);
  assert.equal(joinWithNext(q, q.clips[0].id), q);
});

test("smart edit removes silence and translates scene points into retained source intervals", () => {
  const p = sample();
  p.clips[0].effect = "vivid";
  const q = smartEdit(p, p.clips[0].id, [{startMs: 2000, endMs: 4000}], [1000, 3000, 7000]);
  assert.deepEqual(q.clips.map(c => [c.startMs, c.durationMs]), [[0,1000],[1000,1000],[4000,3000],[7000,3000]]);
  assert.equal(totalMs(q), 8000);
  assert.ok(q.clips.every(c => c.effect === "vivid"));
  assert.equal(p.clips.length, 1);
});

test("smart edit preserves fully silent clips and returns unchanged when no cuts", () => {
  const p = sample();
  assert.equal(smartEdit(p, p.clips[0].id, [{startMs: 0, endMs: 10000}], []), p);
  assert.equal(smartEdit(p, p.clips[0].id, [], []), p);
});

test("smart edit refuses proposals exceeding the export input limit", () => {
  const p = sample();
  assert.throws(() => smartEdit(p, p.clips[0].id, [], Array.from({length: 40}, (_, i) => (i + 1) * 200)), /32-clip/);
});
