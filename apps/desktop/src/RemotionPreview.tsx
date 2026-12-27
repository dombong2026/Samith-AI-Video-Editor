import { useEffect, useRef } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import { AbsoluteFill, Html5Audio, Html5Video, Sequence } from "remotion";
import type { Project } from "./model";
import { PRESETS, totalMs } from "./model";
import { timelineFrames, frameAt } from "./remotionTimeline";
import { previewUrl } from "./api";

type CompositionProps = { project: Project; proxies: Record<string, string>; onMediaError: () => void };
function Timeline({project, proxies, onMediaError}: CompositionProps) {
  const fps = project.fps;
  const total = Math.max(1, Math.round(totalMs(project) * fps / 1000));
  return <AbsoluteFill style={{backgroundColor: "black"}}>
    {timelineFrames(project).map(({clip, from, durationInFrames, trimBefore}) => {
      const media = project.media.find(m => m.id === clip.mediaId);
      if (!media) return null;
      return <Sequence key={clip.id} from={from} durationInFrames={durationInFrames}>
        <Html5Video src={previewUrl(proxies[media.id] ?? media.path)} trimBefore={trimBefore}
          volume={clip.volume} onError={onMediaError} style={{width: "100%", height: "100%", objectFit: "contain",
          filter: ({ none: "none", monochrome: "grayscale(1)", vivid: "saturate(1.25) contrast(1.06)", warm: "sepia(.14) saturate(1.08)" })[clip.effect ?? "none"]}} />
      </Sequence>;
    })}
    {(project.soundEffects ?? []).filter(s => s.startMs < totalMs(project)).map(s => {
      const from = frameAt(s.startMs, fps, total);
      return <Sequence key={s.id} from={from}
        durationInFrames={Math.max(1, Math.min(total - from, Math.round(s.durationMs * fps / 1000)))}>
        <Html5Audio src={previewUrl(s.path)} volume={s.volume} onError={onMediaError} />
      </Sequence>;
    })}
  </AbsoluteFill>;
}

type Props = Omit<CompositionProps, "onMediaError"> & {head: number; playing: boolean; muted: boolean;
  onHead: (ms: number) => void; onEnd: () => void; onError: () => void};
export function RemotionPreview({project, proxies, head, playing, muted, onHead, onEnd, onError}: Props) {
  const ref = useRef<PlayerRef>(null);
  const callbacks = useRef({onHead, onEnd, onError});
  callbacks.current = {onHead, onEnd, onError};
  const total = Math.max(1, Math.round(totalMs(project) * project.fps / 1000));
  const dimensions = PRESETS[project.ratio];
  useEffect(() => {
    const p = ref.current;
    if (!p) return;
    const frame = (e: {detail: {frame: number}}) => {
      if (p.isPlaying()) callbacks.current.onHead(Math.round(e.detail.frame * 1000 / project.fps));
    };
    const end = () => callbacks.current.onEnd();
    const error = () => callbacks.current.onError();
    p.addEventListener("frameupdate", frame);
    p.addEventListener("ended", end);
    p.addEventListener("error", error);
    return () => {
      p.removeEventListener("frameupdate", frame);
      p.removeEventListener("ended", end);
      p.removeEventListener("error", error);
    };
  }, [project.fps]);
  useEffect(() => {
    const p = ref.current;
    if (!p) return;
    if (!playing) p.pause();
    const target = frameAt(head, project.fps, total);
    if (!p.isPlaying() && p.getCurrentFrame() !== target) p.seekTo(target);
    if (playing && !p.isPlaying()) p.play();
  }, [head, playing, project.fps, total]);
  useEffect(() => {
    const p = ref.current;
    if (muted) p?.mute(); else p?.unmute();
  }, [muted]);
  return <Player ref={ref} component={Timeline} inputProps={{project, proxies, onMediaError: onError}}
    durationInFrames={total} fps={project.fps} compositionWidth={dimensions.width}
    compositionHeight={dimensions.height} initialFrame={frameAt(head, project.fps, total)}
    style={{width:"100%",height:"100%"}} controls={false} clickToPlay={false}
    spaceKeyToPlayOrPause={false} numberOfSharedAudioTags={32} />;
}
