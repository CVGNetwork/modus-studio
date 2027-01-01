// MODUS Music Studio Pro — one shared engine and project for 15 studio environments,
// instruments, native plugins, sound library, AI music, recording, mixing, mastering and feature reports.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Music, Play, Square, Circle, Undo2, Redo2, Save, Sparkles, KeyboardMusic, Cpu, Library, SlidersHorizontal,
  AudioLines, CircleDot, FolderOpen, X, Repeat, Timer, Volume2, Plus, Scissors, ExternalLink,
} from 'lucide-react';
import { PageHeader, Badge, cx } from '../components/ui';
import { api as apiFetch, uploadAsset } from '../lib/api';
import { useToast } from '../lib/store';
import { reportNowPlaying, stopNowPlaying } from '../lib/nowPlaying';
import { isPopoutWindow, openToolWindow } from '../lib/windows';
import {
  MPProject, MPTrack, MPClip, MPNote, MP_COLORS, createStarterProject, normalizeProject, mpUid, makeTrack,
  beatsPerBar, automationValueAt, projectEndBeat, snapBeat, beatsToSeconds,
} from '../lib/musicPro/types';
import { BUILTIN_PLUGINS, validateMusicPluginManifest, type MusicPluginManifest } from '../lib/musicPro/effects';
import { MusicProEngine } from '../lib/musicPro/engine';
import { exportMidiFile } from '../lib/musicPro/midi';
import type { MusicProTab, MusicProApi, DawWorkspaceId } from '../components/musicpro/shared';
import { DAW_WORKSPACES } from '../components/musicpro/shared';
import { FLWorkspace, AbletonWorkspace, LogicWorkspace } from '../components/musicpro/WorkspacesA';
import { CubaseWorkspace, StudioOneWorkspace, ReaperWorkspace } from '../components/musicpro/WorkspacesB';
import { BitwigWorkspace, ReasonWorkspace, ProToolsWorkspace } from '../components/musicpro/WorkspacesC';
import { AudacityWorkspace, AuditionWorkspace } from '../components/musicpro/WorkspacesD';
import { GarageBandWorkspace } from '../components/musicpro/WorkspacesE';
import PadsWorkspace from '../components/musicpro/PadsWorkspace';
import PitchWorkspace from '../components/musicpro/PitchWorkspace';
import RestorationWorkspace from '../components/musicpro/RestorationWorkspace';
import StudioLauncher from '../components/musicpro/StudioLauncher';
import FeatureReportsPanel from '../components/musicpro/FeatureReportsPanel';
import AudioEditorPanel from '../components/musicpro/AudioEditorPanel';
import PianoRoll from '../components/musicpro/PianoRoll';
import AIMusicStudio from '../components/musicpro/AIMusicStudio';
import PluginManager, { INSTALLED_PLUGINS_KEY } from '../components/musicpro/PluginManager';
import InstrumentsPanel from '../components/musicpro/InstrumentsPanel';
import SoundLibraryPanel from '../components/musicpro/SoundLibraryPanel';
import MasteringPanel from '../components/musicpro/MasteringPanel';
import ProjectPanel from '../components/musicpro/ProjectPanel';
import MixerPanel from '../components/musicpro/MixerPanel';
import RecordingPanel from '../components/musicpro/RecordingPanel';
import '../styles/musicpro.css';

const PROJECT_KEY = 'modus.music.pro.project.v1';
const WORKSPACE_KEY = 'modus.music.pro.workspace.v1';
const TAB_KEY = 'modus.music.pro.tab.v1';
const SNAP_KEY = 'modus.music.pro.snapshots.v1';
const LAUNCHER_KEY = 'modus.music.pro.launcher.v1';

function loadInitialProject(): MPProject {
  try {
    const raw = localStorage.getItem(PROJECT_KEY);
    if (raw) return normalizeProject(JSON.parse(raw));
  } catch { /* fall through to starter */ }
  return createStarterProject('Music Studio Pro Project');
}

function readInstalledPlugins(): MusicPluginManifest[] {
  try {
    const raw = JSON.parse(localStorage.getItem(INSTALLED_PLUGINS_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    const seen = new Set(BUILTIN_PLUGINS.map((p) => p.id));
    const out: MusicPluginManifest[] = [];
    for (const item of raw) {
      const res = validateMusicPluginManifest(item);
      if (res.ok && res.plugin && !seen.has(res.plugin.id)) { seen.add(res.plugin.id); out.push({ ...res.plugin, builtIn: false }); }
    }
    return out;
  } catch { return []; }
}

function isStarterTab(v: string | null): v is MusicProTab {
  return ['daw', 'audioeditor', 'ai', 'instruments', 'plugins', 'library', 'mixer', 'mastering', 'recording', 'projects', 'reports'].includes(String(v));
}
function isWorkspaceId(v: string | null): v is DawWorkspaceId {
  return DAW_WORKSPACES.some((w) => w.id === v);
}

const TABS: { id: MusicProTab; label: string; icon: any; hint: string }[] = [
  { id: 'daw', label: 'DAW Workspaces', icon: Music, hint: 'Fifteen studio environments on one engine' },
  { id: 'audioeditor', label: 'Audio Editor', icon: Scissors, hint: 'Real offline waveform edits with preview and apply' },
  { id: 'mixer', label: 'Mixer', icon: SlidersHorizontal, hint: 'Faders, sends, inserts and routing' },
  { id: 'instruments', label: 'Instruments', icon: KeyboardMusic, hint: '53 synth, sampler and drum presets' },
  { id: 'plugins', label: 'Plugins', icon: Cpu, hint: 'Native MODUS plugins, SDK and binary scan' },
  { id: 'library', label: 'Sound Library', icon: Library, hint: 'Project audio assets and uploads' },
  { id: 'ai', label: 'AI Music Studio', icon: Sparkles, hint: 'Provider-backed generation and stems' },
  { id: 'mastering', label: 'Mastering', icon: AudioLines, hint: 'Measure, master and export' },
  { id: 'recording', label: 'Recording', icon: CircleDot, hint: 'Microphone audio and keyboard MIDI' },
  { id: 'projects', label: 'Projects', icon: FolderOpen, hint: 'Snapshots, templates, import and export' },
  { id: 'reports', label: 'Feature Reports', icon: AudioLines, hint: 'Honest implemented / partial / unavailable report for every studio' },
];

function workspaceComponent(id: DawWorkspaceId, api: MusicProApi) {
  switch (id) {
    case 'fl': return <FLWorkspace api={api} />;
    case 'ableton': return <AbletonWorkspace api={api} />;
    case 'logic': return <LogicWorkspace api={api} />;
    case 'cubase': return <CubaseWorkspace api={api} />;
    case 'studioone': return <StudioOneWorkspace api={api} />;
    case 'reaper': return <ReaperWorkspace api={api} />;
    case 'bitwig': return <BitwigWorkspace api={api} />;
    case 'reason': return <ReasonWorkspace api={api} />;
    case 'protools': return <ProToolsWorkspace api={api} />;
    case 'audacity': return <AudacityWorkspace api={api} />;
    case 'audition': return <AuditionWorkspace api={api} />;
    case 'garageband': return <GarageBandWorkspace api={api} />;
    case 'pads': return <PadsWorkspace api={api} />;
    case 'pitch': return <PitchWorkspace api={api} />;
    case 'restoration': return <RestorationWorkspace api={api} />;
    default: return <FLWorkspace api={api} />;
  }
}

export default function MusicStudioPro() {
  const toastCtx = useToast();
  const pushToast = useCallback((msg: string, kind: 'success' | 'error' | 'info' = 'info') => {
    toastCtx.push(msg, kind);
  }, [toastCtx]);
  const inAppWindow = typeof window !== 'undefined' && isPopoutWindow(window.location.search, window.name);
  const popOutStudio = () => {
    const win = openToolWindow('/music-pro');
    if (win) pushToast('Music Studio Pro opened in its own window. It keeps running while you use other MODUS windows.', 'success');
    else pushToast('The browser blocked the new window. Allow pop-ups for this site and try again.', 'error');
  };

  const [project, setProject] = useState<MPProject>(loadInitialProject);
  const projectRef = useRef(project);
  projectRef.current = project;

  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(() => project.tracks[0]?.id ?? null);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(() => {
    const t = project.tracks[0];
    return (project.clips.find((c) => c.trackId === t?.id && (c.sessionSlot === null || c.sessionSlot === undefined)) || project.clips[0])?.id ?? null;
  });
  const [activeTab, setActiveTabState] = useState<MusicProTab>(() => {
    try { const t = localStorage.getItem(TAB_KEY); return isStarterTab(t) ? t : 'daw'; } catch { return 'daw'; }
  });
  const [workspace, setWorkspace] = useState<DawWorkspaceId>(() => {
    try { const w = localStorage.getItem(WORKSPACE_KEY); return isWorkspaceId(w) ? w : 'fl'; } catch { return 'fl'; }
  });
  const [pianoRollClipId, setPianoRollClipId] = useState<string | null>(null);
  const [launcherOpen, setLauncherOpen] = useState<boolean>(() => {
    try { return localStorage.getItem(LAUNCHER_KEY) !== 'seen'; } catch { return true; }
  });

  const [playing, setPlaying] = useState(false);
  const [playheadBeat, setPlayheadBeat] = useState(0);
  const playheadRef = useRef(0);
  const npTokenRef = useRef<number | null>(null);
  playheadRef.current = playheadBeat;
  const [activeSceneSlot, setActiveSceneSlot] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const recordingRef = useRef<{ mediaRecorder: MediaRecorder; stream: MediaStream; startBeat: number } | null>(null);

  const [libraryAssets, setLibraryAssets] = useState<any[]>([]);
  const [installedPlugins, setInstalledPlugins] = useState<MusicPluginManifest[]>(readInstalledPlugins);
  const [savedAt, setSavedAt] = useState('');
  const [histVersion, setHistVersion] = useState(0);

  const engineRef = useRef<MusicProEngine | null>(null);
  if (!engineRef.current) engineRef.current = new MusicProEngine();
  const engine = engineRef.current;
  const historyRef = useRef<{ undo: MPProject[]; redo: MPProject[] }>({ undo: [], redo: [] });
  const mountedRef = useRef(true);

  const plugins = useMemo<MusicPluginManifest[]>(() => [...BUILTIN_PLUGINS, ...installedPlugins], [installedPlugins]);

  const reloadLibrary = useCallback(async () => {
    try {
      const d = await apiFetch<any>('/api/assets?limit=500');
      setLibraryAssets(Array.isArray(d?.assets) ? d.assets : []);
    } catch (e: any) {
      pushToast(`Could not load the asset library: ${String(e?.message || e)}`, 'error');
    }
  }, [pushToast]);

  // Sync plugins to the engine and refresh installed manifests from storage.
  useEffect(() => {
    engine.setPlugins(plugins);
    if (projectRef.current) engine.setProject(projectRef.current);
  }, [engine, plugins]);

  useEffect(() => {
    engine.setProject(project);
  }, [engine, project]);

  useEffect(() => {
    void reloadLibrary();
  }, [reloadLibrary]);

  useEffect(() => {
    const refresh = () => setInstalledPlugins(readInstalledPlugins());
    const onStorage = (e: StorageEvent) => { if (e.key === INSTALLED_PLUGINS_KEY || e.key === null) refresh(); };
    window.addEventListener('modus:music-plugins', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('modus:music-plugins', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Engine tick callbacks.
  useEffect(() => {
    engine.onTick = (beat: number) => {
      if (!mountedRef.current) return;
      if (beat < 0) {
        setPlaying(false);
        if (npTokenRef.current !== null) { const token = npTokenRef.current; npTokenRef.current = null; stopNowPlaying(token); }
        return;
      }
      playheadRef.current = beat;
      setPlayheadBeat(beat);
    };
    return () => {
      engine.onTick = undefined;
      engine.stop();
      engine.stopPreview();
    };
  }, [engine]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Persist UI choices.
  useEffect(() => { try { localStorage.setItem(TAB_KEY, activeTab); } catch { /* ignore */ } }, [activeTab]);
  useEffect(() => { try { localStorage.setItem(WORKSPACE_KEY, workspace); } catch { /* ignore */ } }, [workspace]);

  // Autosave the project locally.
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(PROJECT_KEY, JSON.stringify(project));
        setSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      } catch { /* storage can be full or blocked */ }
    }, 500);
    return () => window.clearTimeout(t);
  }, [project]);

  // Keep selections valid when clips/tracks change.
  useEffect(() => {
    if (selectedTrackId && !project.tracks.some((t) => t.id === selectedTrackId)) {
      const next = project.tracks[0]?.id ?? null;
      setSelectedTrackId(next);
    }
  }, [project.tracks, selectedTrackId]);
  useEffect(() => {
    if (selectedClipId && !project.clips.some((c) => c.id === selectedClipId)) setSelectedClipId(null);
  }, [project.clips, selectedClipId]);
  useEffect(() => {
    if (pianoRollClipId) {
      const c = project.clips.find((x) => x.id === pianoRollClipId);
      if (!c || c.kind !== 'midi') setPianoRollClipId(null);
    }
  }, [project.clips, pianoRollClipId]);

  const setTab = useCallback((tab: MusicProTab) => {
    setActiveTabState(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const closeLauncher = useCallback(() => {
    setLauncherOpen(false);
    try { localStorage.setItem(LAUNCHER_KEY, 'seen'); } catch { /* ignore */ }
  }, []);

  const launchWorkspace = useCallback((id: DawWorkspaceId) => {
    setWorkspace(id);
    setTab('daw');
    closeLauncher();
    const meta = DAW_WORKSPACES.find((w) => w.id === id);
    pushToast(`Opened ${meta?.label || 'studio'}. Your shared project is still loaded.`, 'info');
  }, [closeLauncher, pushToast, setTab]);

  const launchTab = useCallback((tab: MusicProTab) => {
    setTab(tab);
    closeLauncher();
  }, [closeLauncher, setTab]);

  const updateProject = useCallback((updater: (p: MPProject) => MPProject, _label?: string) => {
    const prev = projectRef.current;
    const next = updater(prev);
    if (!next || next === prev) return;
    const h = historyRef.current;
    h.undo.push(prev);
    if (h.undo.length > 60) h.undo.shift();
    h.redo = [];
    const stamped: MPProject = { ...next, updatedAt: new Date().toISOString() };
    projectRef.current = stamped;
    setProject(stamped);
    setHistVersion((v) => v + 1);
  }, []);

  const undo = useCallback(() => {
    const h = historyRef.current;
    const prev = h.undo.pop();
    if (!prev) return;
    h.redo.push(projectRef.current);
    projectRef.current = prev;
    setProject(prev);
    setHistVersion((v) => v + 1);
  }, []);

  const redo = useCallback(() => {
    const h = historyRef.current;
    const next = h.redo.pop();
    if (!next) return;
    h.undo.push(projectRef.current);
    projectRef.current = next;
    setProject(next);
    setHistVersion((v) => v + 1);
  }, []);

  // ---------- Selection ----------

  const selectTrack = useCallback((id: string | null) => setSelectedTrackId(id), []);
  const selectClip = useCallback((id: string | null, trackId?: string | null) => {
    setSelectedClipId(id);
    if (id) {
      const c = projectRef.current.clips.find((x) => x.id === id);
      const tid = trackId ?? c?.trackId;
      if (tid) setSelectedTrackId(tid);
    }
  }, []);

  // ---------- Track / clip / note operations ----------

  const updateTrack = useCallback((id: string, patch: Partial<MPTrack>) => {
    updateProject((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  }, [updateProject]);

  const updateClip = useCallback((id: string, patch: Partial<MPClip>) => {
    updateProject((p) => ({ ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  }, [updateProject]);

  const addTrack = useCallback((partial: Partial<MPTrack> & { name?: string; kind?: MPTrack['kind'] } = {}) => {
    const kind = partial.kind || 'midi';
    const name = partial.name || (kind === 'bus' ? 'Bus' : kind === 'audio' ? 'Audio' : 'Instrument');
    const { name: _n, kind: _k, ...rest } = partial;
    const p = projectRef.current;
    const track = makeTrack({
      ...rest,
      name,
      kind,
      color: rest.color || MP_COLORS[p.tracks.length % MP_COLORS.length],
    });
    updateProject((prev) => ({ ...prev, tracks: [...prev.tracks, track] }), 'Add track');
    setSelectedTrackId(track.id);
    return track;
  }, [updateProject]);

  const addClip = useCallback((partial: Partial<MPClip> & { trackId: string; kind: 'midi' | 'audio' }) => {
    const p = projectRef.current;
    const kind = partial.kind;
    const id = mpUid('clp');
    const name = partial.name || (kind === 'midi' ? 'MIDI Clip' : 'Audio Clip');
    const startBeat = Math.max(0, Number.isFinite(Number(partial.startBeat)) ? Number(partial.startBeat) : 0);
    const lengthBeats = Math.max(0.25, Number.isFinite(Number(partial.lengthBeats)) ? Number(partial.lengthBeats) : (kind === 'midi' ? 4 : 4));
    const clip: MPClip = {
      id,
      trackId: partial.trackId,
      name,
      kind,
      startBeat,
      lengthBeats,
      sessionSlot: partial.sessionSlot === undefined ? null : partial.sessionSlot,
      notes: kind === 'midi' ? (partial.notes || []) : [],
      ...(kind === 'audio' ? {
        assetId: partial.assetId ?? null,
        fileName: partial.fileName,
        audioOffsetSec: partial.audioOffsetSec ?? 0,
        audioGainDb: partial.audioGainDb ?? 0,
        loop: Boolean(partial.loop),
        warp: Boolean(partial.warp),
        gainDb: partial.gainDb ?? 0,
        fadeInBeats: partial.fadeInBeats ?? 0,
        fadeOutBeats: partial.fadeOutBeats ?? 0,
        takes: partial.takes ?? [],
        activeTakeId: partial.activeTakeId ?? null,
      } : {}),
      muted: Boolean(partial.muted),
      locked: Boolean(partial.locked),
      color: partial.color,
      patternId: partial.patternId,
      patternName: partial.patternName,
    };
    updateProject((prev) => ({ ...prev, clips: [...prev.clips, clip] }), 'Add clip');
    setSelectedClipId(id);
    setSelectedTrackId(partial.trackId);
    return clip;
  }, [updateProject]);

  const removeTrack = useCallback((id: string) => {
    const p = projectRef.current;
    const remaining = p.tracks.filter((t) => t.id !== id);
    updateProject((prev) => ({
      ...prev,
      tracks: prev.tracks.filter((t) => t.id !== id).map((t) => (t.output === id ? { ...t, output: 'master' } : t)),
      clips: prev.clips.filter((c) => c.trackId !== id),
      automation: prev.automation.filter((a) => a.trackId !== id),
    }), 'Remove track');
    if (selectedTrackId === id) setSelectedTrackId(remaining[0]?.id ?? null);
    const sel = p.clips.find((c) => c.id === selectedClipId);
    if (sel && sel.trackId === id) setSelectedClipId(null);
  }, [selectedClipId, selectedTrackId, updateProject]);

  const removeClip = useCallback((id: string) => {
    updateProject((prev) => ({ ...prev, clips: prev.clips.filter((c) => c.id !== id) }), 'Remove clip');
    if (selectedClipId === id) setSelectedClipId(null);
    if (pianoRollClipId === id) setPianoRollClipId(null);
  }, [pianoRollClipId, selectedClipId, updateProject]);

  const duplicateClip = useCallback((id: string) => {
    const p = projectRef.current;
    const src = p.clips.find((c) => c.id === id);
    if (!src) return;
    const copy: MPClip = {
      ...src,
      id: mpUid('clp'),
      name: `${src.name} copy`,
      startBeat: src.startBeat + src.lengthBeats,
      notes: (src.notes || []).map((n) => ({ ...n, id: mpUid('n') })),
      ...(src.kind === 'audio' && src.takes ? { takes: src.takes.map((t) => ({ ...t, id: mpUid('tk') })) } : {}),
    };
    if (copy.kind === 'audio' && src.takes?.length) {
      const activeIdx = src.takes.findIndex((t) => t.id === src.activeTakeId);
      if (activeIdx >= 0 && copy.takes?.[activeIdx]) copy.activeTakeId = copy.takes[activeIdx].id;
    }
    updateProject((prev) => ({ ...prev, clips: [...prev.clips, copy] }), 'Duplicate clip');
    setSelectedClipId(copy.id);
    setSelectedTrackId(copy.trackId);
  }, [updateProject]);

  const addNote = useCallback((clipId: string, pitch: number, startBeat: number, lengthBeats = 0.25) => {
    const p = projectRef.current;
    const clip = p.clips.find((c) => c.id === clipId);
    if (!clip || clip.kind !== 'midi') return null;
    const note: MPNote = {
      id: mpUid('n'),
      pitch: Math.max(0, Math.min(127, Math.round(pitch))),
      start: Math.max(0, startBeat),
      length: Math.max(0.01, lengthBeats),
      velocity: 0.85,
    };
    updateProject((prev) => ({ ...prev, clips: prev.clips.map((c) => (c.id === clipId ? { ...c, notes: [...(c.notes || []), note] } : c)) }), 'Add note');
    return note;
  }, [updateProject]);

  const updateNote = useCallback((clipId: string, noteId: string, patch: Partial<MPNote>) => {
    updateProject((prev) => ({
      ...prev,
      clips: prev.clips.map((c) => (c.id === clipId ? { ...c, notes: (c.notes || []).map((n) => (n.id === noteId ? { ...n, ...patch } : n)) } : c)),
    }), 'Edit note');
  }, [updateProject]);

  const removeNote = useCallback((clipId: string, noteId: string) => {
    updateProject((prev) => ({
      ...prev,
      clips: prev.clips.map((c) => (c.id === clipId ? { ...c, notes: (c.notes || []).filter((n) => n.id !== noteId) } : c)),
    }), 'Remove note');
  }, [updateProject]);

  const replaceClipNotes = useCallback((clipId: string, notes: MPNote[], _label?: string) => {
    updateProject((prev) => ({ ...prev, clips: prev.clips.map((c) => (c.id === clipId ? { ...c, notes, lengthBeats: c.lengthBeats } : c)) }), _label || 'Edit notes');
  }, [updateProject]);

  const openPianoRoll = useCallback((clipId: string) => {
    const c = projectRef.current.clips.find((x) => x.id === clipId);
    if (!c) return;
    if (c.kind !== 'midi') { pushToast('Piano Roll opens MIDI clips. This is an audio clip.', 'info'); return; }
    setSelectedClipId(clipId);
    setSelectedTrackId(c.trackId);
    setPianoRollClipId(clipId);
  }, [pushToast]);

  const previewNote = useCallback((trackId: string, pitch: number, velocity = 0.85) => {
    const track = projectRef.current.tracks.find((t) => t.id === trackId);
    if (!track || !track.instrument) return;
    try { engine.previewNote(track, pitch, velocity, 0.5); } catch { /* audio context may need a gesture */ }
  }, [engine]);

  // ---------- Transport ----------

  const stopAll = useCallback(() => {
    const rec = recordingRef.current;
    if (rec) {
      try { if (rec.mediaRecorder.state !== 'inactive') rec.mediaRecorder.stop(); else rec.stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      recordingRef.current = null;
      setRecording(false);
    }
    engine.stop();
    setPlaying(false);
    setActiveSceneSlot(null);
    if (npTokenRef.current !== null) { const token = npTokenRef.current; npTokenRef.current = null; stopNowPlaying(token); }
  }, [engine]);

  const reportPlayback = useCallback((detail: string) => {
    npTokenRef.current = reportNowPlaying({
      title: project.name || 'Untitled project',
      source: 'Music Studio',
      kind: 'Studio playback',
      detail,
    }, { stop: () => stopAll() });
  }, [project.name, stopAll]);

  const handlePlay = useCallback(async () => {
    if (recordingRef.current) { stopAll(); return; }
    if (engine.isPlaying()) { stopAll(); return; }
    try {
      setActiveSceneSlot(null);
      const from = Math.max(0, playheadRef.current >= 0 ? playheadRef.current : 0);
      await engine.play({ fromBeat: from, mode: 'arrangement' });
      setPlaying(true);
      reportPlayback(`${Math.round(project.bpm)} BPM · ${project.tracks.length} track${project.tracks.length === 1 ? '' : 's'}`);
    } catch (e: any) {
      pushToast(String(e?.message || e || 'Playback could not start.'), 'error');
    }
  }, [engine, pushToast, stopAll, reportPlayback, project.bpm, project.tracks.length]);

  const launchScene = useCallback(async (slot: number) => {
    if (recordingRef.current) { pushToast('Stop audio recording before launching a session scene.', 'info'); return; }
    if (engine.isPlaying() && engine.getActiveSessionScene() === slot) {
      engine.stop(); setPlaying(false); setActiveSceneSlot(null); return;
    }
    try {
      await engine.play({ mode: 'session', sceneSlot: slot });
      setPlaying(true);
      setActiveSceneSlot(slot);
      reportPlayback('Session scene playback');
    } catch (e: any) {
      pushToast(String(e?.message || e || 'Session scene could not start.'), 'error');
    }
  }, [engine, pushToast, reportPlayback]);

  const seek = useCallback((beat: number) => {
    const b = Math.max(0, beat);
    playheadRef.current = b;
    setPlayheadBeat(b);
    if (engine.isPlaying()) {
      engine.play({ fromBeat: b, mode: 'arrangement' }).then(() => { setPlaying(true); setActiveSceneSlot(null); }).catch((e: any) => pushToast(String(e?.message || 'Could not move the playhead.'), 'error'));
    }
  }, [engine, pushToast]);

  // ---------- Recording ----------

  const stopAudioRecording = useCallback(() => {
    const rec = recordingRef.current;
    if (rec) {
      try {
        if (rec.mediaRecorder.state !== 'inactive') rec.mediaRecorder.stop();
        else { rec.stream.getTracks().forEach((t) => t.stop()); recordingRef.current = null; setRecording(false); }
      } catch { /* ignore */ }
    }
    engine.stop();
    setPlaying(false);
    setActiveSceneSlot(null);
  }, [engine]);

  const startAudioRecording = useCallback(async () => {
    if (recordingRef.current) { stopAudioRecording(); return; }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      pushToast('Audio recording needs microphone access (getUserMedia + MediaRecorder), which this browser or context does not provide.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } });
      const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
      const mime = candidates.find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } });
      const mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const startBeat = Math.max(0, playheadRef.current >= 0 ? playheadRef.current : 0);
      const p = projectRef.current;
      mr.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
      mr.onerror = () => pushToast('The microphone recorder reported an error.', 'error');
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        recordingRef.current = null;
        if (mountedRef.current) setRecording(false);
        if (!chunks.length) { pushToast('The microphone recording was empty, so no clip was added.', 'error'); return; }
        try {
          const blob = new Blob(chunks, { type: mr.mimeType || mime || 'audio/webm' });
          const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
          const name = `Mic Take ${stamp}`;
          const ext = (mr.mimeType || mime || 'audio/webm').includes('ogg') ? 'ogg' : (mr.mimeType || '').includes('mp4') ? 'm4a' : 'webm';
          const { asset } = await uploadAsset(blob, { name: `${name}.${ext}`, kind: 'audio', source: 'music-pro-recording' });
          const buf = await engine.decodeArrayBuffer(await blob.arrayBuffer());
          const bpm = Math.max(30, projectRef.current.bpm);
          const lengthBeats = Math.max(0.25, Math.round((buf.duration * bpm / 60) * 4) / 4);
          const cur = projectRef.current;
          const track = makeTrack({ name, kind: 'audio', instrument: null, color: MP_COLORS[cur.tracks.length % MP_COLORS.length], volumeDb: -6 });
          const takeId = mpUid('tk');
          const clip: MPClip = {
            id: mpUid('clp'), trackId: track.id, name, kind: 'audio', startBeat, lengthBeats,
            assetId: asset.id, fileName: asset.name || `${name}.${ext}`, audioOffsetSec: 0, audioGainDb: 0,
            loop: false, warp: false, fadeInBeats: 0, fadeOutBeats: 0, sessionSlot: null, notes: [],
            takes: [{ id: takeId, name: 'Mic Take', assetId: asset.id, offsetSec: 0, recordedAt: new Date().toISOString() }],
            activeTakeId: takeId, muted: false, locked: false,
          };
          updateProject((prev) => ({ ...prev, tracks: [...prev.tracks, track], clips: [...prev.clips, clip] }), 'Audio recording');
          setSelectedTrackId(track.id);
          setSelectedClipId(clip.id);
          await reloadLibrary();
          pushToast(`Recorded ${buf.duration.toFixed(1)} s on "${name}" (${lengthBeats} beats).`, 'success');
        } catch (e: any) {
          pushToast(`The microphone take could not be saved: ${String(e?.message || e)}`, 'error');
        }
      };
      recordingRef.current = { mediaRecorder: mr, stream, startBeat };
      setRecording(true);
      const delayMs = p.countIn ? beatsPerBar(p) * (60 / Math.max(30, p.bpm)) * 1000 + 180 : 0;
      await engine.play({ fromBeat: startBeat, mode: 'arrangement' });
      setPlaying(true);
      setActiveSceneSlot(null);
      const begin = () => {
        const rec = recordingRef.current;
        if (!rec || rec.mediaRecorder !== mr || mr.state !== 'inactive') return;
        try { mr.start(100); } catch { /* stopped before start */ }
      };
      if (delayMs > 0) window.setTimeout(begin, delayMs); else begin();
    } catch (e: any) {
      setRecording(false);
      recordingRef.current = null;
      pushToast(`Microphone recording could not start: ${String(e?.message || 'permission denied or no input device')}`, 'error');
    }
  }, [engine, pushToast, reloadLibrary, stopAudioRecording, updateProject]);

  const record = useCallback(() => {
    if (recordingRef.current) stopAudioRecording();
    else void startAudioRecording();
  }, [startAudioRecording, stopAudioRecording]);

  // ---------- Export / project ----------

  const exportMidi = useCallback(() => {
    try {
      const bytes = exportMidiFile(projectRef.current);
      const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'audio/midi' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = (projectRef.current.name || 'modus-project').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'modus-project';
      a.href = url; a.download = `${slug}.mid`; document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      pushToast('MIDI file exported (Standard MIDI File, all arrangement clips).', 'success');
    } catch (e: any) {
      pushToast(`MIDI export failed: ${String(e?.message || e)}`, 'error');
    }
  }, [pushToast]);

  const saveSnapshot = useCallback((name?: string) => {
    try {
      const raw = JSON.parse(localStorage.getItem(SNAP_KEY) || '[]');
      const list = Array.isArray(raw) ? raw : [];
      const label = (name || '').trim() || `Snapshot ${new Date().toLocaleString()}`;
      const snap = { id: mpUid('snp'), name: label, at: new Date().toISOString(), project: normalizeProject(projectRef.current) };
      localStorage.setItem(SNAP_KEY, JSON.stringify([snap, ...list].slice(0, 30)));
      window.dispatchEvent(new Event('modus:music-snapshots'));
      pushToast(`Snapshot "${label}" saved in this browser.`, 'success');
    } catch (e: any) {
      pushToast(`Snapshot could not be saved: ${String(e?.message || e)}`, 'error');
    }
  }, [pushToast]);

  const newProject = useCallback(() => {
    stopAll();
    const fresh = createStarterProject('Untitled Production');
    historyRef.current = { undo: [], redo: [] };
    projectRef.current = fresh;
    setProject(fresh);
    setHistVersion((v) => v + 1);
    setSelectedTrackId(fresh.tracks[0]?.id ?? null);
    setSelectedClipId(fresh.clips[0]?.id ?? null);
    setPianoRollClipId(null);
    playheadRef.current = 0;
    setPlayheadBeat(0);
    pushToast('Started a new starter project. The previous project remains in your snapshots if you saved one.', 'success');
  }, [pushToast, stopAll]);

  // ---------- AI audio import ----------

  const importToDaw = useCallback(async (assetId: string, name: string, opts?: { mode?: 'audio' | 'riff' | 'stems' }) => {
    const buffer = await engine.loadAssetBuffer(assetId);
    if (!buffer) throw new Error('The AI audio could not be decoded, so it was not added to the DAW.');
    const p = projectRef.current;
    const bpm = Math.max(30, p.bpm);
    const spb = 60 / bpm;
    const mode = opts?.mode || 'audio';
    const baseName = (name || 'AI Track').replace(/\s+/g, ' ').trim().slice(0, 64) || 'AI Track';
    const fullBeats = Math.max(0.25, buffer.duration / spb);
    const bar = beatsPerBar(p);
    const lengthBeats = mode === 'riff'
      ? Math.max(0.25, Math.round(Math.min(fullBeats, bar) * 4) / 4)
      : Math.max(0.25, Math.round(fullBeats * 4) / 4);
    const color = MP_COLORS[p.tracks.length % MP_COLORS.length];
    const track = makeTrack({ name: mode === 'riff' ? `${baseName} riff` : mode === 'stems' ? baseName : baseName, kind: 'audio', instrument: null, color, volumeDb: -6 });
    const takeId = mpUid('tk');
    const clip: MPClip = {
      id: mpUid('clp'), trackId: track.id, name: baseName, kind: 'audio', startBeat: 0, lengthBeats,
      assetId, fileName: baseName, audioOffsetSec: 0, audioGainDb: 0, loop: false, warp: false,
      fadeInBeats: mode === 'riff' ? 0 : 0, fadeOutBeats: mode === 'riff' ? 0.25 : 0,
      sessionSlot: null, notes: [],
      takes: [{ id: takeId, name: 'Original', assetId, offsetSec: 0, recordedAt: new Date().toISOString() }],
      activeTakeId: takeId, muted: false, locked: false,
    };
    updateProject((prev) => ({ ...prev, tracks: [...prev.tracks, track], clips: [...prev.clips, clip] }), 'Add AI audio to DAW');
    setSelectedTrackId(track.id);
    setSelectedClipId(clip.id);
    setPianoRollClipId(null);
    setTab('daw');
    await reloadLibrary();
    pushToast(mode === 'riff'
      ? `Added "${baseName}" as a ${lengthBeats}-beat audio riff track.`
      : `Added "${baseName}" to the DAW as an audio track (${lengthBeats.toFixed(2)} beats).`, 'success');
  }, [engine, pushToast, reloadLibrary, setTab, updateProject]);

  // ---------- Keyboard shortcuts ----------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      const tag = el?.tagName;
      if (e.code === 'Space' || e.key === ' ') {
        if (tag === 'BUTTON' || tag === 'A' || el?.getAttribute('role') === 'button' || el?.getAttribute('role') === 'tab') return;
        e.preventDefault();
        void handlePlay();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveSnapshot();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handlePlay, redo, saveSnapshot, undo]);

  // ---------- Derived selections and API ----------

  const selectedTrack = useMemo(() => project.tracks.find((t) => t.id === selectedTrackId) || null, [project.tracks, selectedTrackId]);
  const selectedClip = useMemo(() => project.clips.find((c) => c.id === selectedClipId) || null, [project.clips, selectedClipId]);
  const pianoClip = useMemo(() => (pianoRollClipId ? project.clips.find((c) => c.id === pianoRollClipId) || null : null), [project.clips, pianoRollClipId]);
  const pianoTrack = useMemo(() => (pianoClip ? project.tracks.find((t) => t.id === pianoClip.trackId) || null : null), [pianoClip, project.tracks]);

  const api = useMemo<MusicProApi>(() => ({
    project, activeTab, setTab,
    selectedTrackId, selectedClipId, selectedTrack, selectedClip,
    selectTrack, selectClip,
    updateProject, updateTrack, updateClip, addTrack, addClip, removeTrack, removeClip, duplicateClip,
    addNote, updateNote, removeNote, replaceClipNotes,
    playing, playheadBeat, activeSceneSlot, play: (opts) => { void (async () => {
      if (opts?.mode === 'session') { await launchScene(opts.sceneSlot ?? 0); return; }
      try { setActiveSceneSlot(null); await engine.play({ fromBeat: opts?.fromBeat ?? 0, mode: 'arrangement' }); setPlaying(true); }
      catch (e: any) { pushToast(String(e?.message || e || 'Playback could not start.'), 'error'); }
    })(); }, stop: stopAll, launchScene,
    previewNote, record, recording, engine, plugins, installedPlugins, toast: pushToast,
    openPianoRoll, onOpenPianoRoll: openPianoRoll,
    libraryAssets, reloadLibrary,
    saveSnapshot, exportMidi, newProject,
  }), [
    project, activeTab, setTab, selectedTrackId, selectedClipId, selectedTrack, selectedClip, selectTrack, selectClip,
    updateProject, updateTrack, updateClip, addTrack, addClip, removeTrack, removeClip, duplicateClip,
    addNote, updateNote, removeNote, replaceClipNotes, playing, playheadBeat, activeSceneSlot, stopAll, launchScene,
    previewNote, record, recording, engine, plugins, installedPlugins, pushToast, openPianoRoll, libraryAssets,
    reloadLibrary, saveSnapshot, exportMidi, newProject,
  ]);

  const canUndo = historyRef.current.undo.length > 0;
  const canRedo = historyRef.current.redo.length > 0;
  void histVersion;

  const barLen = beatsPerBar(project);
  const pos = Math.max(0, playing ? playheadBeat : playheadBeat >= 0 ? playheadBeat : 0);
  const barNum = Math.floor(pos / barLen) + 1;
  const beatInBar = Math.floor(pos % barLen) + 1;
  const subBeat = Math.floor((pos - Math.floor(pos)) * 4) + 1;
  const wsMeta = DAW_WORKSPACES.find((w) => w.id === workspace) || DAW_WORKSPACES[0];
  const arrangementCount = project.clips.filter((c) => c.sessionSlot === null || c.sessionSlot === undefined).length;
  const sessionCount = project.clips.length - arrangementCount;

  return (
    <div className="page mp-page">
      <PageHeader
        eyebrow="MUSIC STUDIO PRO · SHARED ENGINE SUITE"
        title="Music Studio Pro"
        icon={<Music size={20} />}
        subtitle="One shared engine, one project and fifteen studio environments: twelve DAW-style workspaces plus Maschine / MPC pads, Vocal & Pitch and Restoration. Build with instruments and MIDI, chop samples, tune vocals, repair audio, edit waveforms, mix, master and export — with a provider-backed AI Music Studio. All audio runs locally in your browser through Web Audio."
        actions={<>
          {!inAppWindow && (
            <button type="button" className="btn btn-sm" onClick={popOutStudio} title="Open Music Studio Pro in its own independent window"><ExternalLink size={13} />Pop out</button>
          )}
          <Badge tone="green" dot>SHARED WEB AUDIO ENGINE</Badge>
        </>}
      />

      <div className="mp-shell">
        <div className="mp-honesty">
          <strong>Scope:</strong> Native MODUS plugins and all 15 studio environments share one project and one browser Web Audio engine. Native ASIO / WASAPI / Core Audio drivers and binary VST3 / VST2 / AU / CLAP / LV2 / LADSPA / DSSI hosting are not implemented — the Plugin Manager scans and reports those files only. AI generation and stem separation need your own provider key or a local server; nothing is simulated. Open Feature Reports for the implemented, partial and unavailable list of each studio.
        </div>

        <div className="mp-transport" role="toolbar" aria-label="Transport and project controls">
          <div className="mp-transport-main">
            <button type="button" className={cx('mp-tr-btn mp-tr-play', playing && 'is-playing')} onClick={() => void handlePlay()} title={playing ? 'Stop (Space)' : 'Play (Space)'} aria-label={playing ? 'Stop' : 'Play'}>
              {playing ? <Square size={15} /> : <Play size={16} />}
              <span>{playing ? 'Stop' : 'Play'}</span>
            </button>
            <button type="button" className={cx('mp-tr-btn mp-tr-rec', recording && 'is-recording')} onClick={() => record()} title={recording ? 'Stop audio recording' : 'Record microphone audio'} aria-label={recording ? 'Stop audio recording' : 'Record audio'}>
              <Circle size={14} fill={recording ? 'currentColor' : 'none'} />
              <span>{recording ? 'Stop Rec' : 'Mic Rec'}</span>
            </button>
            <div className="mp-position" aria-live="off">
              <span className="mp-pos-label">BAR {barNum} · BEAT {beatInBar}.{subBeat}</span>
              <span className="mp-pos-num">{pos.toFixed(2)} bt</span>
            </div>
            <label className="mp-bpm">
              <span>BPM</span>
              <input type="number" min={30} max={300} step={1} value={Math.round(project.bpm)} onChange={(e) => updateProject((p) => ({ ...p, bpm: Math.max(30, Math.min(300, Number(e.target.value) || p.bpm)) }), 'Tempo')} aria-label="Project tempo in BPM" />
            </label>
            <button type="button" className={cx('mp-chip', project.loopEnabled && 'on')} onClick={() => updateProject((p) => ({ ...p, loopEnabled: !p.loopEnabled }))} title="Toggle loop for arrangement playback" aria-pressed={project.loopEnabled}><Repeat size={13} /> Loop</button>
            <button type="button" className={cx('mp-chip', project.metronome && 'on')} onClick={() => updateProject((p) => ({ ...p, metronome: !p.metronome }))} title="Toggle metronome click" aria-pressed={project.metronome}><Volume2 size={13} /> Metro</button>
            <button type="button" className={cx('mp-chip', project.countIn && 'on')} onClick={() => updateProject((p) => ({ ...p, countIn: !p.countIn }))} title="Toggle one-bar count-in" aria-pressed={project.countIn}><Timer size={13} /> Count-in</button>
          </div>
          <div className="mp-transport-side">
            <label className="mp-name">
              <span>Project</span>
              <input type="text" value={project.name} maxLength={80} onChange={(e) => updateProject((p) => ({ ...p, name: e.target.value }))} aria-label="Project name" />
            </label>
            <button type="button" className="mp-icon-btn" disabled={!canUndo} onClick={undo} title="Undo (Ctrl+Z)" aria-label="Undo"><Undo2 size={15} /></button>
            <button type="button" className="mp-icon-btn" disabled={!canRedo} onClick={redo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Redo2 size={15} /></button>
            <button type="button" className="mp-icon-btn" onClick={() => saveSnapshot()} title="Save snapshot (Ctrl+S)" aria-label="Save snapshot"><Save size={15} /></button>
            <span className="mp-saved" title="The project autosaves to this browser 0.5 s after each change.">{savedAt ? `Autosaved ${savedAt}` : 'Autosaving…'}</span>
          </div>
        </div>

        <div className="mp-tabs" role="tablist" aria-label="Music Studio Pro modules">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button key={t.id} type="button" role="tab" aria-selected={activeTab === t.id} className={cx('mp-tab', activeTab === t.id && 'active')} onClick={() => setTab(t.id)} title={t.hint}>
                <Icon size={15} />
                <span>{t.label}</span>
              </button>
            );
          })}
          <button type="button" className="mp-tab mp-tab-launcher" onClick={() => setLauncherOpen(true)} title="Open Studio Launcher — switch studio or module without losing your project">
            <Sparkles size={15} />
            <span>Studio Launcher</span>
          </button>
        </div>

        {activeTab === 'daw' && (
          <section className="mp-daw">
            <div className="mp-workspaces" role="tablist" aria-label="DAW-style workspaces">
              {DAW_WORKSPACES.map((w) => (
                <button key={w.id} type="button" role="tab" aria-selected={workspace === w.id} className={cx('mp-ws-btn', workspace === w.id && 'active')} onClick={() => setWorkspace(w.id)} title={w.ref}>
                  {w.label}
                </button>
              ))}
            </div>
            <div className="mp-ws-meta">
              <div><strong>{wsMeta.label} style</strong><span>{wsMeta.ref}</span></div>
              <div className="mp-ws-quick">
                {selectedClip?.kind === 'midi'
                  ? <button type="button" className="btn btn-sm" onClick={() => openPianoRoll(selectedClip.id)}><KeyboardMusic size={13} /> Piano Roll: {selectedClip.name}</button>
                  : <span className="mp-muted">Select a MIDI clip and open Piano Roll from the workspace.</span>}
                <span className="mp-muted">{project.tracks.length} tracks · {arrangementCount} arrangement clips · {sessionCount} session clips</span>
              </div>
            </div>
            {arrangementCount === 0 && sessionCount === 0 && (
              <div className="mp-empty-note">This project has no clips yet. Add tracks or clips in the workspace, or load a template from Projects.</div>
            )}
            <div className="mp-ws-body">
              {workspaceComponent(workspace, api)}
            </div>

            {pianoClip && (
              <div className="studio-panel mp-pianoroll-panel">
                <div className="mp-pianoroll-head">
                  <div>
                    <h3><KeyboardMusic size={15} /> Piano Roll — {pianoClip.name}</h3>
                    <p>{pianoTrack?.name || 'Unknown track'} · {pianoClip.notes?.length || 0} notes · clip starts at beat {pianoClip.startBeat} · length {pianoClip.lengthBeats} beats</p>
                  </div>
                  <button type="button" className="btn btn-sm" onClick={() => setPianoRollClipId(null)}><X size={13} /> Close Piano Roll</button>
                </div>
                <PianoRoll
                  clip={pianoClip}
                  track={pianoTrack}
                  bpm={project.bpm}
                  timeSignature={`${project.timeSignatureNumerator}/${project.timeSignatureDenominator}`}
                  playheadBeat={playheadBeat}
                  playing={playing}
                  projectKeyRoot={project.keyRoot}
                  projectScaleId={project.scaleId}
                  onClose={() => setPianoRollClipId(null)}
                  onChange={(notes) => replaceClipNotes(pianoClip.id, notes, 'Piano Roll edit')}
                  onPreview={(pitch, velocity) => { if (pianoTrack) previewNote(pianoTrack.id, pitch, velocity ?? 0.85); }}
                  onSeek={(beat) => seek(beat)}
                />
              </div>
            )}
          </section>
        )}

        {activeTab === 'audioeditor' && <AudioEditorPanel api={api} />}
        {activeTab === 'mixer' && <MixerPanel api={api} />}
        {activeTab === 'instruments' && <InstrumentsPanel api={api} />}
        {activeTab === 'plugins' && <PluginManager api={api} />}
        {activeTab === 'library' && <SoundLibraryPanel api={api} />}
        {activeTab === 'ai' && <AIMusicStudio api={api} onImportToDaw={importToDaw} />}
        {activeTab === 'mastering' && <MasteringPanel api={api} />}
        {activeTab === 'recording' && <RecordingPanel api={api} />}
        {activeTab === 'projects' && <ProjectPanel api={api} />}
        {activeTab === 'reports' && <FeatureReportsPanel api={api} onOpenWorkspace={launchWorkspace} />}
      </div>

      <StudioLauncher
        open={launcherOpen}
        currentWorkspace={workspace}
        projectName={project.name}
        onClose={closeLauncher}
        onChooseWorkspace={launchWorkspace}
        onChooseTab={launchTab}
      />
    </div>
  );
}
