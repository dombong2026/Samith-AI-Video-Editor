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
  ClipboardPaste,
  Link2,
  Maximize2,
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
import { RemotionPreview } from "./RemotionPreview";
import { sfxCatalog } from "./sfxCatalog";
import { en, km, type Key } from "./i18n";
import {
  type Project,
  type Clip,
  type Caption,
  type Interval,
  type Ratio,
  type Effect,
  pasteClip, extendClip, canJoin, joinWithNext, smartEdit,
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
type Analysis = { clipId: string; silences?: Interval[]; scenes?: number[]; proposal?: Project };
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
  const [tools, setTools] = useState<api.ToolStatus | null>(null);
  const [clipboard, setClipboard] = useState<Clip | null>(null);
  const [installing, setInstalling] = useState(false);
  const [muted, setMuted] = useState(false);
  const [zoom, setZoom] = useState(1);
  const engineReady = !!tools && Object.values(tools).every(Boolean);
  const [proxies, setProxies] = useState<Record<string, string>>({}),
    [previewError, setPreviewError] = useState(false);
  const [remotionPreview, setRemotionPreview] = useState(false);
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
  }, [source, active?.clip.id, remotionPreview]);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    v.volume = Math.min(1, active?.clip.volume ?? 1);
    v.muted = muted;
    if (playing) {
      void v.play().catch(() => { if (video.current === v) setPlaying(false); });
    } else v.pause();
  }, [playing, active?.clip.id, active?.clip.volume, source, muted, remotionPreview]);
  useEffect(() => {
    const v = video.current;
    if (!playing && v && active && v.readyState >= 1) {
      const position = (active.clip.startMs + active.relative) / 1000;
      if (Math.abs(v.currentTime - position) > 0.005) v.currentTime = position;
    }
  }, [head, playing, active?.clip.id, active?.clip.startMs, source]);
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
    if (next === project) return;
    if (next.clips.length > 200 || next.media.length > 500 || totalMs(next) > 86400000) {
      setError(t("projectLimit"));
      return;
    }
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
    setClipboard(null);
    setRemotionPreview(!!p.soundEffects?.length);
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
      const checked = await api.checkTools();
      setTools(checked);
      if (!checked.ffprobe) {
        setPanel("settings");
        throw new Error(t("importNeedsEngine"));
      }
      const paths = await api.chooseMedia();
      if (!paths.length) return;
      const imported: Project["media"] = [];
      const failed: string[] = [];
      for (const p of paths) {
        if (project.media.some((m) => m.path === p)) continue;
        try {
          const item = await api.importMedia(p, newId());
          if ([...project.media, ...imported].some(m => m.path === item.path)) continue;
          if (project.clips.length + imported.length >= 200 || project.media.length + imported.length >= 500 ||
              duration + imported.reduce((n, m) => n + m.durationMs, 0) + item.durationMs > 86400000) {
            failed.push(t("importLimit"));
            continue;
          }
          imported.push(item);
        } catch (e) {
          failed.push(p + ": " + errorText(e));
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
  const addSound = (catalog?: typeof sfxCatalog[number]) =>
    void run(async () => {
      if (!duration || head >= duration || (project.soundEffects?.length ?? 0) >= 32) return;
      const checked = await api.checkTools();
      setTools(checked);
      if (!checked.ffprobe) { setPanel("settings"); throw new Error(t("importNeedsEngine")); }
      const effect = catalog
        ? await api.downloadSfx(catalog.key, catalog.url, newId(), head)
        : await api.chooseSfx(newId(), head);
      if (!effect) return;
      commit({...project, soundEffects: [...(project.soundEffects ?? []), effect]});
      setRemotionPreview(true);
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
      const first = project.clips[0];
      if (video.current && first && active?.clip.id === first.id)
        video.current.currentTime = first.startMs / 1000;
      setSelected(first?.id ?? null);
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
  const install = () =>
    void run(async () => {
      if (!window.confirm(t("confirmInstall"))) return;
      setInstalling(true);
      try {
        const result = await api.installTools();
        setTools(result);
        if (!Object.values(result).every(Boolean)) throw new Error(t("engineIncomplete"));
        setStatus(t("engineReady"));
      } finally {
        setInstalling(false);
        // Refresh after errors or partial installations too.
        try { setTools(await api.checkTools()); } catch { /* retain last known state */ }
      }
    });
  function paste() {
    if (!clipboard) return;
    const next = pasteClip(project, clipboard, selected);
    if (next === project) return;
    const index = project.clips.findIndex(c => c.id === selected);
    const added = next.clips[index < 0 ? next.clips.length - 1 : index + 1];
    commit(next, added.id);
    setHead(clipOffset(next, added.id));
  }
  const autoEdit = () => void run(async () => {
    if (!clip || !media) return;
    const silences = media.hasAudio ? await api.detectSilence(media, clip) : [];
    const scenes = await api.detectScenes(media, clip);
    const proposal = smartEdit(project, clip.id, silences, scenes);
    setAnalysis({ clipId: clip.id, silences, scenes, proposal });
    setStatus(proposal === project ? t("noSmartChanges") : t("reviewSmart"));
  });
  const output = () =>
    void run(async () => {
      const current = await api.checkTools();
      setTools(current);
      if (!current.ffmpeg || !current.ffprobe || !current.encoder || !current.aac || (burn && totalCaptions > 0 && !current.subtitles)) {
        setPanel("settings");
        throw new Error(t("engineIncomplete"));
      }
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
      setPreviewError(false);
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
      {error && <div className="error-banner" role="alert"><AlertTriangle size={17} /><span>{error}</span><button onClick={() => setError("")} aria-label={t("dismiss")}>×</button></div>}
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
          {tools && !engineReady && <div className="engine-card">
            <div><AlertTriangle size={16} /><strong>{t("engineSetup")}</strong></div>
            <small>{t("engineHint")}</small>
            <button className="primary full" onClick={install}><Download size={15} />{t("installEngine")}</button>
          </div>}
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
          <section className="sfx-library">
            <h3>{t("soundEffects")}</h3>
            <small>{t("sfxHelp")}</small>
            {sfxCatalog.map(sound => (
              <button key={sound.key} className="secondary full"
                disabled={!duration || head >= duration || (project.soundEffects?.length ?? 0) >= 32}
                onClick={() => addSound(sound)}>
                <Plus size={14}/> {language === "km" ? sound.km : sound.label} · CC0
              </button>
            ))}
            <button className="secondary full" disabled={!duration || head >= duration || (project.soundEffects?.length ?? 0) >= 32} onClick={() => addSound()}>
              {t("importSound")}
            </button>
            {!!project.soundEffects?.length && !remotionPreview && <small>{t("sfxNativeHint")}</small>}
            {(project.soundEffects ?? []).map(sound => (
              <div className="sfx-item" key={sound.id}>
                <button className="secondary" onClick={() => seek(sound.startMs)} title={sound.name}>
                  {sound.name} · {clock(sound.startMs).slice(3)}
                </button>
                <label>{t("volume")} <input aria-label={t("volume")} type="range" min={0} max={1}
                  step={0.05} value={sound.volume} onChange={e => commit({...project,
                    soundEffects: project.soundEffects?.map(s => s.id === sound.id ? {...s, volume: Number(e.target.value)} : s)})}/></label>
                <button className="icon-btn" aria-label={t("remove")} onClick={() => commit({...project,
                  soundEffects: project.soundEffects?.filter(s => s.id !== sound.id)})}><Trash2 size={14}/></button>
              </div>
            ))}
          </section>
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
            <button className="secondary" onClick={() => {
              setPlaying(false);
              setRemotionPreview(v => !v);
            }} aria-pressed={remotionPreview} title={t("switchPreview")}>
              {remotionPreview ? "Remotion" : t("nativePreview")}
            </button>
            <span>{dimensions.width} × {dimensions.height}</span>
          </div>
          <div className="preview-area">
            <div
              className="canvas"
              style={{
                aspectRatio: dimensions.width + "/" + dimensions.height,
                width: `min(100%, ${(100 * dimensions.width) / dimensions.height}cqh)`,
              }}
            >
              {source && active && api.native && remotionPreview ? (
                <RemotionPreview project={project} proxies={proxies} head={head}
                  playing={playing} muted={muted} onHead={ms => {
                    setHead(ms); setSelected(locate(project, ms)?.clip.id ?? null);
                  }} onEnd={() => {setPlaying(false); setHead(duration);}}
                  onError={() => {setPlaying(false); setPreviewError(true);}} />
              ) : source && active && api.native ? (
                <video
                  key={active.clip.id + source}
                  ref={video}
                  src={api.previewUrl(source)}
                  preload="metadata"
                  playsInline
                  style={{ filter: ({ none: "none", monochrome: "grayscale(1)", vivid: "saturate(1.25) contrast(1.06)", warm: "sepia(.14) saturate(1.08)" })[active.clip.effect ?? "none"] }}
                  onLoadedMetadata={() => {
                    const v = video.current;
                    if (v) {
                      v.currentTime =
                        (active.clip.startMs + active.relative) / 1000;
                      v.volume = Math.min(1, active.clip.volume);
                      v.muted = muted;
                      if (playing) void v.play().catch(() => { if (video.current === v) setPlaying(false); });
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
                  <button className="primary" onClick={importMedia}><Upload size={15} />{t("import")}</button>
                </div>
              )}
              {previewError && (
                <div className="video-error">
                  <AlertTriangle size={24} />
                  <p>{t("previewError")}</p>
                  <button onClick={proxy}>{t("proxy")}</button>
                  {remotionPreview && <button onClick={() => {
                    setPlaying(false); setRemotionPreview(false);
                  }}>{t("nativePreview")}</button>}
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
          <div className="transport-scrub">
            <input type="range" aria-label={t("scrub")} min={0} max={Math.max(1, duration)} step={1}
              disabled={!duration} value={Math.min(head, duration)} onChange={e => seek(Number(e.target.value))}
              style={{ background: `linear-gradient(to right, var(--teal) ${duration ? head / duration * 100 : 0}%, #303846 0%)` }} />
          </div>
          <div className="transport">
            <span className="timecode">
              {clock(head)} <span>/ {clock(duration)}</span>
            </span>
            <div className="transport-buttons">
              <button aria-label={t("startOver")} onClick={() => seek(0)}>
                <SkipBack size={17} />
              </button>
              <button title={t("previousFrame")} aria-label={t("previousFrame")} disabled={!duration} onClick={() => seek(head - 1000 / project.fps)}><ChevronLeft size={18} /></button>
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
              <button title={t("nextFrame")} aria-label={t("nextFrame")} disabled={!duration} onClick={() => seek(head + 1000 / project.fps)}><ChevronRight size={18} /></button>
              <button aria-label={t("end")} onClick={() => seek(duration)}>
                <SkipForward size={17} />
              </button>
            </div>
            <div className="preview-actions">
              <button aria-label={t("mute")} title={t("mute")} aria-pressed={muted} className={muted ? "is-muted" : ""} disabled={!source} onClick={() => setMuted(v => !v)}><Volume2 size={16}/></button>
              <button className="proxy-button" disabled={!source || !tools?.encoder} onClick={proxy}>{t("proxy")}</button>
            </div>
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
                      <h3>{t("clipActions")}</h3>
                      <div className="quick-actions">
                        <button className="secondary" onClick={() => {setClipboard(clip); setStatus(t("copied"));}}><Copy size={15}/>{t("copy")}</button>
                        <button className="secondary" disabled={!clipboard || project.clips.length >= 200} onClick={paste}><ClipboardPaste size={15}/>{t("paste")}</button>
                        <button className="secondary" disabled={clip.startMs + clip.durationMs >= media.durationMs} onClick={() => commit(extendClip(project, clip.id), clip.id)}><Maximize2 size={15}/>{t("extend")}</button>
                        <button className="secondary" disabled={!canJoin(project, clip.id)} title={t("joinHint")} onClick={() => commit(joinWithNext(project, clip.id), clip.id)}><Link2 size={15}/>{t("join")}</button>
                      </div>
                      <small>{t("joinHint")}</small>
                      <label>{t("effect")}<select value={clip.effect ?? "none"} onChange={e => modifyClip({ effect: e.target.value as Effect })}>
                        {(["none", "monochrome", "vivid", "warm"] as const).map(effect => <option key={effect} value={effect}>{t(effect)}</option>)}
                      </select></label>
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
                <section className="smart-section">
                  <h3><Sparkles size={16}/>{t("smartEdit")}</h3>
                  <small>{t("smartHint")}</small>
                  <button disabled={!clip || !tools?.ffmpeg} className="primary full" onClick={autoEdit}><Sparkles size={15}/>{t("analyzeClip")}</button>
                  {analysis?.proposal && analysis.clipId === clip?.id && <div className="smart-result">
                    <strong>{t("reviewSmart")}</strong>
                    <small>{analysis.silences?.length ?? 0} {t("intervals")} · {analysis.scenes?.length ?? 0} {t("points")}</small>
                    <small>{t("duration")}: {clock(duration)} → {clock(totalMs(analysis.proposal))}</small>
                    <small>{t("clips")}: {project.clips.length} → {analysis.proposal.clips.length}</small>
                    <button className="primary full" disabled={analysis.proposal === project} onClick={() => {if (analysis.proposal) commit(analysis.proposal);}}>{t("applySmart")}</button>
                  </div>}
                </section>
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
                  {(["ffmpeg", "ffprobe", "encoder", "aac", "subtitles"] as const).map((k) => (
                    <div className="tool-row" key={k}>
                      <span>{k === "encoder" ? "H.264 (libx264)" : k === "aac" ? "AAC" : k === "subtitles" ? "Subtitles (libass)" : k}</span>
                      <span className={tools?.[k] ? "good" : "warn"}>
                        {tools?.[k] ? t("ready") : t("missing")}
                      </span>
                    </div>
                  ))}
                  {!engineReady && <button className="primary full" onClick={install}><Download size={16}/>{t("installEngine")}</button>}
                  <button className="secondary full" onClick={refresh}>
                    {t("refresh")}
                  </button>
                  <small>{engineReady ? t("engineReady") : t("engineHint")}</small>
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
          <button disabled={!clip} title={t("copy")} aria-label={t("copy")} onClick={() => { if (clip) { setClipboard(clip); setStatus(t("copied")); } }}><Copy size={17}/></button>
          <button disabled={!clipboard} title={t("paste")} aria-label={t("paste")} onClick={paste}><ClipboardPaste size={17}/></button>
          <div className="toolbar-spacer" />
          <label className="timeline-zoom">{t("zoom")} <input type="range" min={1} max={4} step={.25} value={zoom} onChange={e => setZoom(Number(e.target.value))}/></label>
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
                  Math.max(600, Math.min(12000, (duration / 1000) * 65 * zoom)) + "px",
                width: zoom * 100 + "%",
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
            <strong>{t(installing ? "installing" : "processing")}</strong>
            <small>{t("local")}</small>
          </div>
        </div>
      )}
    </div>
  );
}
