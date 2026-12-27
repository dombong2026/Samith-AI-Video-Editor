import test from "node:test";
import assert from "node:assert/strict";
import { emptyProject, type Project, type Clip } from "../apps/desktop/src/model.ts";
import { timelineFrames, frameAt } from "../apps/desktop/src/remotionTimeline.ts";
import { sfxCatalog } from "../apps/desktop/src/sfxCatalog.ts";
const clip = (id: string, durationMs: number, startMs = 0): Clip =>
  ({ id, mediaId: "m", durationMs, startMs, volume: 1, captions: [] });
test("Remotion frame boundaries are cumulative and source trims are frame-aligned", () => {
  const project: Project = {...emptyProject(), fps: 24,
    clips: [clip("a", 117, 1000), clip("b", 117), clip("c", 117), clip("d", 117)]};
  const frames = timelineFrames(project);
  assert.equal(frames[0].trimBefore, 24);
  for (let i = 1; i < frames.length; i++)
    assert.equal(frames[i].from, frames[i-1].from + frames[i-1].durationInFrames);
  const last = frames.at(-1)!;
  assert.equal(last.from + last.durationInFrames, Math.round(468 * 24 / 1000));
  assert.equal(frameAt(468, 24, 11), 10);
  assert.equal(frameAt(-50, 24, 11), 0);
});
test("catalog includes only individually reviewed CC0 effects and exact HTTPS URLs", () => {
  assert.deepEqual(sfxCatalog.map(s => s.key), ["whip", "whoosh", "mouse-click"]);
  for (const sound of sfxCatalog) assert.equal(sound.url, `https://remotion.media/${sound.key}.wav`);
});
test("version-one project remains valid without an SFX property", () => {
  const project = JSON.parse(JSON.stringify(emptyProject()));
  assert.equal(project.schemaVersion, 1);
  assert.equal(project.soundEffects, undefined);
});
