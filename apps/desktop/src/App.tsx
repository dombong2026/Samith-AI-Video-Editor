import { useEffect, useRef, useState } from "react";
import {
  Film,
  FolderOpen,
  Save,
  Plus,
  Upload,
  Scissors,
  Trash2,
  Copy,
  Undo2,
  Redo2,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  Sparkles,
  Languages,
  ChevronLeft,
  ChevronRight,
  Monitor,
  Download,
  FileVideo,
  Subtitles,
  Clapperboard,
  AudioLines,
  Settings,
  CheckCircle2,
  AlertTriangle,
  LoaderCircle,
} from "lucide-react";
import * as api from "./api";
import { en, km, type Key } from "./i18n";
import {
  type Project,
  type Clip,
  type Caption,
  type Interval,
  type Ratio,
  PRESETS,
  emptyProject,
  newId,
  clipFromMedia,
  totalMs,
  locate,
  clipOffset,
  replaceClip,
  trimClip,
  splitAt,
  moveClip,
  duplicateClip,
  removeSilence,
  splitScenes,
  parseSrt,
  clock,
} from "./model";
type Language = "en" | "km";
type Analysis = { clipId: string; silences?: Interval[]; scenes?: number[] };
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const seconds = (n: number) => Number((n / 1000).toFixed(3));
export default function App() {
  const [language, setLanguage] = useState<Language>(() =>
    localStorage.getItem("samith-language") === "km" ? "km" : "en",
  );
  const t = (key: Key): string => (language === "km" ? km[key] : en[key]);
  const [project, setProject] = useState<Project>(emptyProject);
  const [past, setPast] = useState<Project[]>([]),
    [future, setFuture] = useState<Project[]>([]);
  const [path, setPath] = useState<string | null>(null),
    [saved, setSaved] = useState(() => JSON.stringify(emptyProject()));
  const [selected, setSelected] = useState<string | null>(null);
  const [head, setHead] = useState(0),
    [playing, setPlaying] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const [busy, setBusy] = useState(false),
    [status, setStatus] = useState(""),
    [error, setError] = useState("");
  const [panel, setPanel] = useState<"inspector" | "ai" | "settings">(
    "inspector",
  );
  const [tools, setTools] = useState<{
    ffmpeg: boolean;
    ffprobe: boolean;
    encoder: boolean;
  } | null>(null);
  const [proxies, setProxies] = useState<Record<string, string>>({}),
    [previewError, setPreviewError] = useState(false);
  const [burn, setBurn] = useState(true),
    [model, setModel] = useState(""),
    [whisper, setWhisper] = useState<string | null>(null),
    [speech, setSpeech] = useState("auto");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [trimFrom, setTrimFrom] = useState("0"),
    [trimTo, setTrimTo] = useState("0");
  const [captionText, setCaptionText] = useState(""),
    [captionStart, setCaptionStart] = useState("0"),
    [captionEnd, setCaptionEnd] = useState("2");
  const active = locate(project, head),
    clip = project.clips.find((c) => c.id === selected),
    media = clip ? project.media.find((m) => m.id === clip.mediaId) : undefined;
  const duration = totalMs(project),
    dirty = JSON.stringify(project) !== saved,
    dimensions = PRESETS[project.ratio];
  const activeMedia = active?.media,
    source = activeMedia ? (proxies[activeMedia.id] ?? activeMedia.path) : null;
  const activeCaptions =
    active?.clip.captions.filter(
      (c) => active.relative >= c.startMs && active.relative < c.endMs,
    ) ?? [];
  useEffect(() => {
    localStorage.setItem("samith-language", language);
    document.documentElement.lang = language;
  }, [language]);
  useEffect(() => {
    if (api.native)
      void api
        .checkTools()
        .then(setTools)
        .catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    setTrimFrom("0");
    setTrimTo(String(seconds(clip?.durationMs ?? 0)));
    setCaptionStart("0");
    setCaptionEnd(String(seconds(Math.min(2000, clip?.durationMs ?? 0))));
    setCaptionText("");
    setAnalysis(null);
  }, [clip?.id, clip?.startMs, clip?.durationMs]);
  useEffect(() => {
    setPreviewError(false);
  }, [source, active?.clip.id]);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    v.volume = Math.min(1, active?.clip.volume ?? 1);
    if (playing) {
      void v.play().catch(() => setPlaying(false));
    } else v.pause();
  }, [playing, active?.clip.id, active?.clip.volume, source]);
  useEffect(() => {
    const v = video.current;
    if (!playing && v && active && v.readyState >= 1) {
      const position = (active.clip.startMs + active.relative) / 1000;
      if (Math.abs(v.currentTime - position) > 0.06) v.currentTime = position;
    }
  }, [head, playing, active?.clip.id]);
  useEffect(() => {
    if (!dirty) return;
    const fn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", fn);
    return () => window.removeEventListener("beforeunload", fn);
  }, [dirty]);
  function commit(next: Project, focus?: string | null) {
    setPlaying(false);
    setPast((v) => [...v.slice(-49), project]);
    setFuture([]);
    setProject(next);
    setHead((h) => Math.min(h, totalMs(next)));
    const id = focus !== undefined ? focus : selected;
    setSelected(
      next.clips.some((c) => c.id === id) ? id : (next.clips[0]?.id ?? null),
    );
    setAnalysis(null);
    setStatus(t("changes"));
    setError("");
  }
  function undo() {
    if (!past.length) return;
    const p = past.at(-1)!;
    setFuture((v) => [project, ...v]);
    setPast((v) => v.slice(0, -1));
    setProject(p);
    setHead(Math.min(head, totalMs(p)));
    setPlaying(false);
    setSelected(p.clips[0]?.id ?? null);
    setAnalysis(null);
  }
  function redo() {
    if (!future.length) return;
    const p = future[0];
    setPast((v) => [...v, project]);
    setFuture((v) => v.slice(1));
    setProject(p);
    setHead(Math.min(head, totalMs(p)));
    setPlaying(false);
    setSelected(p.clips[0]?.id ?? null);
    setAnalysis(null);
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    if (!api.native) {
      setError(t("noNative"));
      return;
    }
    setBusy(true);
    setPlaying(false);
    setError("");
    setStatus("");
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  function reset(p: Project, newPath: string | null) {
    setProject(p);
    setPath(newPath);
    setSaved(JSON.stringify(p));
    setPast([]);
    setFuture([]);
    setSelected(p.clips[0]?.id ?? null);
    setHead(0);
    setPlaying(false);
    setProxies({});
    setError("");
    setAnalysis(null);
  }
  function startNew() {
    if (!dirty || window.confirm(t("confirmNew"))) {
      reset(emptyProject(), null);
      setStatus("");
    }
  }
  const openProject = () =>
    void run(async () => {
      if (dirty && !window.confirm(t("confirmNew"))) return;
      const result = await api.openProject();
      if (result) {
        reset(result.project, result.path);
        setStatus(t("loaded"));
      }
    });
  const saveProject = (as = false) =>
    void run(async () => {
      const result = await api.saveProject(
        project,
        as ? undefined : (path ?? undefined),
      );
      if (result) {
        setPath(result);
        setSaved(JSON.stringify(project));
        setStatus(t("saved"));
      }
    });
  const importMedia = () =>
    void run(async () => {
      const paths = await api.chooseMedia();
      if (!paths.length) return;
      const imported = [];
      const failed: string[] = [];
      for (const p of paths) {
        if (project.media.some((m) => m.path === p)) continue;
        try {
          imported.push(await api.importMedia(p, newId()));
        } catch (e) {
          failed.push(errorText(e));
        }
      }
      if (imported.length) {
        const clips = imported.map(clipFromMedia);
        commit(
          {
            ...project,
            media: [...project.media, ...imported],
            clips: [...project.clips, ...clips],
          },
          clips[0].id,
        );
        setHead(duration);
      }
      if (failed.length) setError(failed.join("\n"));
    });
  function focus(id: string) {
    setPlaying(false);
    setSelected(id);
    setHead(Math.max(0, clipOffset(project, id)));
    setPanel("inspector");
  }
  function seek(time: number) {
    setPlaying(false);
    const clamped = Math.max(0, Math.min(duration, Math.round(time)));
    setHead(clamped);
    const item = locate(project, clamped);
    if (item) setSelected(item.clip.id);
  }
  function togglePlayback() {
    if (!duration) return;
    if (head >= duration) {
      setHead(0);
      setPlaying(true);
    } else setPlaying((v) => !v);
  }
  function onTime() {
    const v = video.current;
    if (!playing || !active || !v || v.seeking) return;
    const relative = Math.max(
      0,
      Math.round(v.currentTime * 1000 - active.clip.startMs),
    );
    if (relative >= active.clip.durationMs - 20) {
      advance();
    } else setHead(active.offset + relative);
  }
  function advance() {
    if (!active) return;
    const next = active.offset + active.clip.durationMs;
    if (next >= duration) {
      setHead(duration);
      setPlaying(false);
    } else {
      setHead(next);
      setSelected(locate(project, next)?.clip.id ?? null);
    }
  }
  function split() {
    if (!active) return;
    try {
      const next = splitAt(
        project,
        active.clip.id,
        Math.round(active.relative),
      );
      commit(next, locate(next, head)?.clip.id ?? null);
    } catch (e) {
      setError(errorText(e));
    }
  }
  function modifyClip(update: Partial<Clip>) {
    if (!clip) return;
    commit(replaceClip(project, clip.id, [{ ...clip, ...update }]), clip.id);
  }
  function trim() {
    if (!clip) return;
    try {
      commit(
        trimClip(
          project,
          clip.id,
          Math.round(Number(trimFrom) * 1000),
          Math.round(Number(trimTo) * 1000),
        ),
        clip.id,
      );
    } catch (e) {
      setError(errorText(e));
    }
  }
  function addCaption() {
    if (!clip) return;
    const startMs = Math.round(Number(captionStart) * 1000),
      endMs = Math.round(Number(captionEnd) * 1000);
    if (
      !captionText.trim() ||
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      startMs < 0 ||
      endMs > clip.durationMs ||
      startMs >= endMs
    ) {
      setError(t("invalidCaption"));
      return;
    }
    modifyClip({
      captions: [
        ...clip.captions,
        { id: newId(), text: captionText.trim(), startMs, endMs },
      ],
    });
    setCaptionText("");
  }
  function updateCaption(id: string, update: Partial<Caption>) {
    if (!clip) return;
    modifyClip({
      captions: clip.captions.map((c) =>
        c.id === id ? { ...c, ...update } : c,
      ),
    });
  }
  const refresh = () =>
    void run(async () => {
      setTools(await api.checkTools());
    });
  const output = () =>
    void run(async () => {
      const result = await api.exportVideo(project, burn);
      if (result) setStatus(t("exported") + ": " + result);
    });
  const srt = () =>
    void run(async () => {
      const result = await api.exportSrt(project);
      if (result) setStatus(t("exported") + ": " + result);
    });
  const proxy = () =>
    void run(async () => {
      if (!activeMedia) return;
      const result = await api.createProxy(activeMedia);
      setProxies((v) => ({ ...v, [activeMedia.id]: result }));
      setStatus(t("finished"));
    });
  const generate = () =>
    void run(async () => {
      if (!clip || !media) return;
      if (!model) throw new Error(t("modelRequired"));
      const text = await api.transcribe(media, clip, model, speech, whisper);
      const captions = parseSrt(text, clip.durationMs);
      modifyClip({ captions });
      setStatus(t("finished") + " · " + captions.length + " " + t("captions"));
    });
  const detect = (kind: "silence" | "scenes") =>
    void run(async () => {
      if (!clip || !media) return;
      if (kind === "silence") {
        const silences = await api.detectSilence(media, clip);
        setAnalysis({ clipId: clip.id, silences });
        setStatus(
          silences.length
            ? `${t("detected")} ${silences.length} ${t("intervals")}`
            : t("noSilence"),
        );
      } else {
        const scenes = await api.detectScenes(media, clip);
        setAnalysis({ clipId: clip.id, scenes });
        setStatus(
          scenes.length
            ? `${t("detected")} ${scenes.length} ${t("points")}`
            : t("noScenes"),
        );
      }
    });
  const totalCaptions = project.clips.reduce(
    (n, c) => n + c.captions.length,
    0,
  );
  return (
    <div className="app">
      <header className="titlebar" inert={busy}>
        <div className="brand">
          <div className="brand-icon">
            <Film size={23} />
            <span>✦</span>
          </div>
          <div>
            <strong>Samith AI</strong>
            <small>
              VIDEO EDITOR <span>v0.0.1</span>
            </small>
          </div>
        </div>
        <div className="project-title">
          <input
            aria-label={t("rename")}
            value={project.name}
            maxLength={100}
            onChange={(e) =>
              setProject((p) => ({ ...p, name: e.target.value }))
            }
          />
          <span
            className={dirty ? "unsaved" : "saved-dot"}
            title={dirty ? t("unsaved") : t("saved")}
          />
        </div>
        <div className="header-actions">
          <span className="local-badge">
            <span />
            {t("local")}
          </span>
          <button
            className="icon-btn"
            title={t("settings")}
            onClick={() => setPanel("settings")}
          >
            <Settings size={18} />
          </button>
          <button
            className="language"
            onClick={() => setLanguage(language === "en" ? "km" : "en")}
          >
            <Languages size={16} />
            {language === "en" ? "EN" : "ខ្មែរ"}
          </button>
          <button
            className="primary"
            disabled={!project.clips.length || busy || !api.native}
            onClick={output}
          >
            <Download size={17} />
            {t("export")}
          </button>
        </div>
      </header>
      <nav className="toolbar" inert={busy}>
        <button onClick={startNew}>
          <Plus size={16} />
          {t("new")}
        </button>
        <button onClick={openProject}>
          <FolderOpen size={16} />
          {t("open")}
        </button>
        <button onClick={() => saveProject()}>
          <Save size={16} />
          {t("save")}
        </button>
        <button onClick={() => saveProject(true)}>{t("saveAs")}</button>
        <i />
        <button title={t("undo")} disabled={!past.length} onClick={undo}>
          <Undo2 size={17} />
        </button>
        <button title={t("redo")} disabled={!future.length} onClick={redo}>
          <Redo2 size={17} />
        </button>
        <button
          disabled={!clip}
          onClick={() => {
            if (!clip) return;
            const next = duplicateClip(project, clip.id);
            const copy = next.clips[project.clips.indexOf(clip) + 1];
            commit(next, copy.id);
            setHead(clipOffset(next, copy.id));
          }}
        >
          <Copy size={16} />
          {language === "km" ? "ចម្លងឃ្លីប" : "Duplicate clip"}
        </button>
        <div className="toolbar-spacer" />
        <span className="toolbar-label">{t("size")}</span>
        <select
          aria-label={t("size")}
          value={project.ratio}
          onChange={(e) =>
            commit({ ...project, ratio: e.target.value as Ratio })
          }
        >
          {Object.keys(PRESETS).map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <select
          aria-label={t("frameRate")}
          value={project.fps}
          onChange={(e) =>
            commit({
              ...project,
              fps: Number(e.target.value) as Project["fps"],
            })
          }
        >
          {[24, 30, 60].map((f) => (
            <option key={f} value={f}>
              {f} fps
            </option>
          ))}
        </select>
      </nav>
      {!api.native && <div className="notice">{t("noNative")}</div>}
      <main className="workspace" inert={busy}>
        <aside className="media-panel panel">
          <div className="panel-heading">
            <h2>{t("media")}</h2>
            <span>{project.media.length}</span>
          </div>
          <button className="import-button" onClick={importMedia}>
            <Upload size={17} />
            {t("import")}
          </button>
          <div className="media-grid">
            {project.media.map((m) => (
              <div className="media-card" key={m.id}>
                <div className="media-thumb">
                  <FileVideo size={27} />
                  <span>{clock(m.durationMs).slice(3, 8)}</span>
                </div>
                <div className="media-meta">
                  <span title={m.name}>{m.name}</span>
                  <button
                    className="icon-btn"
                    title={t("add")}
                    onClick={() => {
                      const c = clipFromMedia(m);
                      commit(
                        { ...project, clips: [...project.clips, c] },
                        c.id,
                      );
                      setHead(duration);
                    }}
                  >
                    <Plus size={16} />
                  </button>
                </div>
                <small>
                  {m.width}×{m.height}
                </small>
              </div>
            ))}
          </div>
          {!project.media.length && (
            <div className="empty-media">
              <Film size={35} />
              <strong>{t("noMedia")}</strong>
              <p>{t("importHint")}</p>
            </div>
          )}
          <div className="panel-footer">
            <span
              className={tools?.ffmpeg && tools?.ffprobe ? "dot green" : "dot"}
            />
            {tools?.ffmpeg && tools?.ffprobe ? t("ready") : "FFmpeg / FFprobe"}{" "}
            <button
              onClick={() => setPanel("settings")}
              aria-label={t("tools")}
            >
              <Settings size={14} />
            </button>
          </div>
        </aside>
        <section className="preview-panel panel">
          <div className="panel-heading">
            <h2>
              <Monitor size={16} />
              {t("preview")}
            </h2>
            <span>
              {dimensions.width} × {dimensions.height}
            </span>
          </div>
          <div className="preview-area">
            <div
              className="canvas"
              style={{
                aspectRatio: dimensions.width + "/" + dimensions.height,
                width: `min(100%, ${(100 * dimensions.width) / dimensions.height}cqh)`,
              }}
            >
              {source && active && api.native ? (
                <video
                  key={active.clip.id + source}
                  ref={video}
                  src={api.previewUrl(source)}
                  preload="metadata"
                  playsInline
                  onLoadedMetadata={() => {
                    const v = video.current;
                    if (v) {
                      v.currentTime =
                        (active.clip.startMs + active.relative) / 1000;
                      v.volume = Math.min(1, active.clip.volume);
                      if (playing) void v.play().catch(() => setPlaying(false));
                    }
                  }}
                  onTimeUpdate={onTime}
                  onEnded={advance}
                  onError={() => {
                    setPreviewError(true);
                    setPlaying(false);
                  }}
                />
              ) : (
                <div className="empty-preview">
                  <div className="preview-mark">
                    <Film size={40} />
                    <Sparkles size={19} />
                  </div>
                  <strong>{t("noClips")}</strong>
                  <small>{t("importHint")}</small>
                </div>
              )}
              {previewError && (
                <div className="video-error">
                  <AlertTriangle size={24} />
                  <p>{t("previewError")}</p>
                  <button onClick={proxy}>{t("proxy")}</button>
                </div>
              )}
              {!!activeCaptions.length && (
                <div className="preview-caption">
                  {activeCaptions.map((c) => (
                    <div key={c.id}>{c.text}</div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="transport">
            <span className="timecode">
              {clock(head)} <span>/ {clock(duration)}</span>
            </span>
            <div className="transport-buttons">
              <button aria-label={t("startOver")} onClick={() => seek(0)}>
                <SkipBack size={17} />
              </button>
              <button
                className="play"
                aria-label={t("playback")}
                disabled={!duration}
                onClick={togglePlayback}
              >
                {playing ? (
                  <Pause size={21} fill="currentColor" />
                ) : (
                  <Play size={21} fill="currentColor" />
                )}
              </button>
              <button aria-label={t("end")} onClick={() => seek(duration)}>
                <SkipForward size={17} />
              </button>
            </div>
            <button className="proxy-button" disabled={!source} onClick={proxy}>
              {t("proxy")}
            </button>
          </div>
        </section>
        <aside className="right-panel panel">
          <div className="tabs">
            <button
              className={panel === "inspector" ? "active" : ""}
              onClick={() => setPanel("inspector")}
            >
              {t("inspector")}
            </button>
            <button
              className={panel === "ai" ? "active" : ""}
              onClick={() => setPanel("ai")}
            >
              <Sparkles size={15} />
              {t("ai")}
            </button>
            <button
              aria-label={t("settings")}
              className={panel === "settings" ? "active" : ""}
              onClick={() => setPanel("settings")}
            >
              <Settings size={16} />
            </button>
          </div>
          <div className="right-scroll">
            {panel === "inspector" && (
              <>
                {clip && media ? (
                  <>
                    <section>
                      <h3>{t("source")}</h3>
                      <p className="filename" title={media.name}>
                        {media.name}
                      </p>
                      <small>
                        {clock(clip.durationMs)} · {media.width}×{media.height}
                      </small>
                    </section>
                    <section>
                      <h3>{t("trim")}</h3>
                      <div className="fields">
                        <label>
                          {t("in")}
                          <input
                            type="number"
                            min="0"
                            step=".1"
                            value={trimFrom}
                            onChange={(e) => setTrimFrom(e.target.value)}
                          />
                        </label>
                        <label>
                          {t("out")}
                          <input
                            type="number"
                            min="0"
                            step=".1"
                            value={trimTo}
                            onChange={(e) => setTrimTo(e.target.value)}
                          />
                        </label>
                      </div>
                      <button className="secondary full" onClick={trim}>
                        {t("apply")}
                      </button>
                      <small>{t("trimHint")}</small>
                    </section>
                    <section>
                      <h3>
                        <Volume2 size={15} />
                        {t("volume")}{" "}
                        <span>{Math.round(clip.volume * 100)}%</span>
                      </h3>
                      <input
                        aria-label={t("volume")}
                        type="range"
                        min="0"
                        max="1"
                        step=".05"
                        value={clip.volume}
                        onChange={(e) =>
                          modifyClip({ volume: Number(e.target.value) })
                        }
                      />
                    </section>
                    <section>
                      <h3>
                        <Subtitles size={16} />
                        {t("captions")} <span>{clip.captions.length}</span>
                      </h3>
                      <small>{t("captionHint")}</small>
                      <textarea
                        aria-label={t("captionText")}
                        placeholder={t("captionText")}
                        value={captionText}
                        onChange={(e) => setCaptionText(e.target.value)}
                      />
                      <div className="fields">
                        <label>
                          {t("captionStart")}
                          <input
                            type="number"
                            step=".1"
                            value={captionStart}
                            onChange={(e) => setCaptionStart(e.target.value)}
                          />
                        </label>
                        <label>
                          {t("captionEnd")}
                          <input
                            type="number"
                            step=".1"
                            value={captionEnd}
                            onChange={(e) => setCaptionEnd(e.target.value)}
                          />
                        </label>
                      </div>
                      <button className="secondary full" onClick={addCaption}>
                        <Plus size={15} />
                        {t("addCaption")}
                      </button>
                      {clip.captions.map((c) => (
                        <div className="caption-item" key={c.id}>
                          <div>
                            <small>
                              {seconds(c.startMs)} – {seconds(c.endMs)}s
                            </small>
                            <button
                              className="icon-btn"
                              title={t("remove")}
                              onClick={() =>
                                modifyClip({
                                  captions: clip.captions.filter(
                                    (x) => x.id !== c.id,
                                  ),
                                })
                              }
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                          <textarea
                            defaultValue={c.text}
                            aria-label={t("captionText")}
                            onBlur={(e) => {
                              const text = e.target.value.trim();
                              if (text && text !== c.text)
                                updateCaption(c.id, { text });
                            }}
                          />
                        </div>
                      ))}
                    </section>
                  </>
                ) : (
                  <div className="empty-right">
                    <Clapperboard size={28} />
                    <p>{t("noSelection")}</p>
                  </div>
                )}
              </>
            )}
            {panel === "ai" && (
              <>
                <section>
                  <h3>
                    <Sparkles size={16} />
                    {t("speech")}
                  </h3>
                  <p className="muted">{t("notice")}</p>
                  <button
                    className="secondary full"
                    onClick={() =>
                      void run(async () => {
                        const p = await api.chooseModel();
                        if (p) setModel(p);
                      })
                    }
                  >
                    {t("chooseModel")}
                  </button>
                  {model && (
                    <small className="filepath" title={model}>
                      {model.split(/[/\\]/).at(-1)}
                    </small>
                  )}
                  <button
                    className="secondary full"
                    onClick={() =>
                      void run(async () => {
                        const p = await api.chooseWhisper();
                        if (p) setWhisper(p);
                      })
                    }
                  >
                    {t("chooseWhisper")}
                  </button>
                  {whisper && (
                    <small className="filepath">
                      {whisper.split(/[/\\]/).at(-1)}
                    </small>
                  )}
                  <label>
                    {t("subtitleLanguage")}
                    <select
                      value={speech}
                      onChange={(e) => setSpeech(e.target.value)}
                    >
                      <option value="auto">{t("automatic")}</option>
                      <option value="en">English</option>
                      <option value="km">ភាសាខ្មែរ</option>
                    </select>
                  </label>
                  <button
                    className="primary full"
                    disabled={!clip || !model}
                    onClick={generate}
                  >
                    <Subtitles size={17} />
                    {t("generate")}
                  </button>
                </section>
                <section>
                  <h3>
                    <AudioLines size={16} />
                    {t("analysis")}
                  </h3>
                  <button
                    className="secondary full"
                    disabled={!clip || !media?.hasAudio}
                    onClick={() => detect("silence")}
                  >
                    {t("silence")}
                  </button>
                  {analysis?.clipId === clip?.id &&
                    !!analysis?.silences?.length && (
                      <button
                        className="primary full"
                        onClick={() => {
                          if (
                            clip &&
                            analysis?.silences &&
                            window.confirm(t("confirmCut"))
                          )
                            commit(
                              removeSilence(
                                project,
                                clip.id,
                                analysis.silences,
                              ),
                            );
                        }}
                      >
                        {t("removeSilence")} ({analysis.silences.length})
                      </button>
                    )}
                  <button
                    className="secondary full"
                    disabled={!clip}
                    onClick={() => detect("scenes")}
                  >
                    {t("scene")}
                  </button>
                  {analysis?.clipId === clip?.id &&
                    !!analysis?.scenes?.length && (
                      <button
                        className="primary full"
                        onClick={() => {
                          if (clip && analysis?.scenes)
                            commit(
                              splitScenes(project, clip.id, analysis.scenes),
                            );
                        }}
                      >
                        {t("splitScenes")} ({analysis.scenes.length})
                      </button>
                    )}
                </section>
              </>
            )}
            {panel === "settings" && (
              <>
                <section>
                  <h3>{t("tools")}</h3>
                  {(["ffmpeg", "ffprobe", "encoder"] as const).map((k) => (
                    <div className="tool-row" key={k}>
                      <span>{k === "encoder" ? "H.264 (libx264)" : k}</span>
                      <span className={tools?.[k] ? "good" : "warn"}>
                        {tools?.[k] ? t("ready") : t("missing")}
                      </span>
                    </div>
                  ))}
                  <button className="secondary full" onClick={refresh}>
                    {t("refresh")}
                  </button>
                  <small>{t("unavailable")}</small>
                </section>
                <section>
                  <h3>
                    <Download size={16} />
                    {t("output")}
                  </h3>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={burn}
                      onChange={(e) => setBurn(e.target.checked)}
                    />
                    {t("burn")}
                  </label>
                  <button
                    className="secondary full"
                    disabled={!totalCaptions}
                    onClick={srt}
                  >
                    {t("exportSrt")}
                  </button>
                  <p className="muted">
                    MP4 · H.264/AAC · {project.ratio} · {project.fps} fps ·{" "}
                    {t("fit")}
                  </p>
                </section>
                <section>
                  <h3>Samith AI Video Editor</h3>
                  <p className="muted">v0.0.1 · Ton Samith · Apache-2.0</p>
                  <small>tonsamith.com</small>
                </section>
              </>
            )}
          </div>
        </aside>
      </main>
      <section className="timeline panel" inert={busy}>
        <div className="timeline-toolbar">
          <h2>
            {t("timeline")} <span>{project.clips.length}</span>
          </h2>
          <i />
          <button title={t("split")} disabled={!active} onClick={split}>
            <Scissors size={17} />
          </button>
          <button
            title={t("delete")}
            disabled={!clip}
            onClick={() => clip && commit(replaceClip(project, clip.id, []))}
          >
            <Trash2 size={17} />
          </button>
          <button
            title={t("earlier")}
            disabled={!clip}
            onClick={() =>
              clip && commit(moveClip(project, clip.id, -1), clip.id)
            }
          >
            <ChevronLeft size={18} />
          </button>
          <button
            title={t("later")}
            disabled={!clip}
            onClick={() =>
              clip && commit(moveClip(project, clip.id, 1), clip.id)
            }
          >
            <ChevronRight size={18} />
          </button>
          <div className="toolbar-spacer" />
          <span>{clock(duration)}</span>
        </div>
        <div className="timeline-body">
          <div className="track-labels">
            <div />
            <div>
              <Film size={15} />
              {t("video")}
            </div>
            <div>
              <Volume2 size={15} />
              {t("audio")}
            </div>
            <div>
              <Subtitles size={15} />
              {t("captions")}
            </div>
          </div>
          <div className="tracks-scroll">
            <div
              className="tracks"
              style={{
                minWidth:
                  Math.max(600, Math.min(12000, (duration / 1000) * 65)) + "px",
              }}
            >
              <div
                className="ruler"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  seek(((e.clientX - rect.left) / rect.width) * duration);
                }}
              >
                {Array.from({ length: 9 }, (_, i) => (
                  <span key={i}>{clock((duration * i) / 8).slice(3, 8)}</span>
                ))}
              </div>
              {(["video", "audio", "captions"] as const).map((track) => (
                <div className={"track " + track} key={track}>
                  {project.clips.map((c) => {
                    const m = project.media.find((x) => x.id === c.mediaId);
                    const width = duration
                      ? (100 * c.durationMs) / duration
                      : 0;
                    return (
                      <button
                        key={c.id}
                        className={
                          "timeline-clip " +
                          track +
                          (c.id === selected ? " selected" : "")
                        }
                        style={{ width: width + "%" }}
                        title={m?.name}
                        onClick={() => focus(c.id)}
                      >
                        {track === "video" ? (
                          <>
                            <Film size={13} />
                            <span>{m?.name}</span>
                          </>
                        ) : track === "audio" ? (
                          m?.hasAudio ? (
                            <>
                              <AudioLines size={15} />
                              <span>{Math.round(c.volume * 100)}%</span>
                            </>
                          ) : (
                            <span>—</span>
                          )
                        ) : (
                          <span>
                            {c.captions.length
                              ? c.captions.length + " " + t("captions")
                              : "—"}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
              {!!duration && (
                <div
                  className="playhead"
                  style={{
                    left: Math.min(99.9, (head / duration) * 100) + "%",
                  }}
                >
                  <span />
                </div>
              )}
              {!duration && (
                <div className="timeline-empty">{t("noClips")}</div>
              )}
            </div>
          </div>
        </div>
      </section>
      <footer className="statusbar">
        <div
          className={error ? "error-status" : status ? "success-status" : ""}
          role="status"
        >
          {error ? (
            <AlertTriangle size={14} />
          ) : status ? (
            <CheckCircle2 size={14} />
          ) : (
            <span className="dot green" />
          )}
          <span title={error || status}>{error || status || t("local")}</span>
        </div>
        <span>{dirty ? t("unsaved") : "Samith AI · v0.0.1"}</span>
      </footer>
      {busy && (
        <div className="busy-overlay" role="status" aria-live="polite">
          <div>
            <LoaderCircle className="spinner" size={32} />
            <strong>{t("processing")}</strong>
            <small>{t("local")}</small>
          </div>
        </div>
      )}
    </div>
  );
}
