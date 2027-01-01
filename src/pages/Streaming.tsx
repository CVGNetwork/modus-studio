import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Radio, Circle, Square, Plus, Trash2, Copy, ChevronUp, ChevronDown, Eye, EyeOff, Lock, Unlock,
  Monitor, Camera, Image as ImageIcon, Film, Type as TypeIcon, Mic, MicOff, Volume2, VolumeX, Headphones,
  Play, Pause, RotateCcw, RefreshCw, ExternalLink, Download, AlertTriangle, SlidersHorizontal, Layers, AudioLines,
  Keyboard, Crosshair, Puzzle, LayoutGrid, Maximize2, Minimize2, RadioTower, Sparkles, Check, Tv, Palette,
  Megaphone, Gauge, Wrench, FileJson, FolderOpen, Upload, ChevronRight, CircleDot, Columns2, X, Timer, LayoutTemplate, Info,
  Settings as SettingsIcon, Bell, MessageSquare, Send, GripVertical, Shield, PanelLeftClose, PanelLeftOpen, Heart, UserCheck, Save, Paintbrush, Activity, DollarSign,
} from 'lucide-react';
import { PageHeader, Badge, Modal, AssetPicker, Toggle, InfoNote, Spinner, cx } from '../components/ui';
import { api, formatBytes } from '../lib/api';
import { useAuth, useWorkspace, useToast } from '../lib/store';
import { isPopoutWindow, openToolWindow } from '../lib/windows';
import type { Asset } from '../lib/types';
import { StreamEngine } from '../lib/streamEngine';
import {
  AUDIO_BITRATES, DEFAULT_MEDIA_AUDIO, FPS_OPTIONS, PLATFORM_PRESETS, SOURCE_LABELS, TEXT_FONTS, VIDEO_PRESETS, X264_PRESETS,
  defaultRecordingName, loadStreamingConfig, mediaAudioCfg, newId, newSource, saveStreamingConfig,
  type MediaAudioCfg, type StreamAudioCfg, type StreamDestination, type StreamScene, type StreamSource, type StreamSourceType, type StreamingConfig,
} from '../lib/streaming';
import { type StreamFilter } from '../lib/streamFilters';
import { BROADCAST_PRESETS, type BroadcastPreset } from '../lib/broadcastPresets';
import { parseBroadcastCollectionFile, type BroadcastImportResult } from '../lib/obsImport';
import {
  CREATOR_TABS, DOCK_ZONES, STUDIO_PANELS, defaultModeLayout, loadStudioUi, matchesShortcut, newId as newUiId, parseWorkspaceLayoutsFile, saveStudioUi,
  serializeWorkspaceLayouts, shortcutFromKeyboardEvent, shortcutLabel, type DockZone, type SavedStudioLayout, type StreamingMode,
  type StudioModeLayout, type StudioPanelId, type StudioUiState,
} from '../lib/streamingUi';
import StreamFiltersPanel from '../components/streaming/StreamFiltersPanel';
import StreamPluginsPanel from '../components/streaming/StreamPluginsPanel';
import '../styles/streaming.css';

type StreamInfo = {
  ffmpeg: string;
  ready: boolean;
  encoders: { libx264: boolean; h264_nvenc: boolean };
  rtmp: boolean;
  error: string;
};

type StreamSessionInfo = {
  id: string;
  status: 'starting' | 'active' | 'stopping' | 'ended' | 'error' | string;
  error: string | null;
  live: boolean;
  record: boolean;
  connected: boolean;
  startedAtMs: number;
  endedAt?: string | null;
  elapsedMs?: number;
  destinationName?: string;
  destinationHost?: string;
  destinations?: { name: string; host: string; status: string; error?: string; outputIndex: number }[];
  width: number;
  height: number;
  fps: number;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  encoder?: string;
  bytesIn: number;
  recordingBytes?: number;
  recordingName?: string;
  recordingAssetId?: string | null;
  recordingError?: string | null;
  recordingAsset?: Asset | null;
  stats?: { fps: number; bitrateKbps: number; speed: number; frame: number; outTimeMs: number; dropFrames: number; dupFrames: number; lastProgressAt: number };
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const pct = (value: number) => Math.round(value * 100);
const norm = (value: number) => Math.round(value * 1000) / 1000;

function sourceIcon(type: StreamSourceType) {
  if (type === 'color') return Palette;
  if (type === 'alert') return Sparkles;
  if (type === 'goal') return Gauge;
  if (type === 'countdown') return Timer;
  if (type === 'chat') return MessageSquare;
  if (type === 'display') return Monitor;
  if (type === 'camera') return Camera;
  if (type === 'image') return ImageIcon;
  if (type === 'media') return Film;
  return TypeIcon;
}

function formatClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

function sessionKindLabel(s: StreamSessionInfo): string {
  if (s.live && s.record) return 'Live + recording';
  if (s.live) return 'Live stream';
  return 'Recording';
}

function safeHost(url: string): string {
  try {
    const u = new URL(String(url || ''));
    return u.hostname || String(url || '');
  } catch {
    return String(url || '').replace(/^rtmps?:\/\//i, '').split('/')[0] || '';
  }
}

function formatKbps(kbps: number): string {
  const n = Number(kbps) || 0;
  return n >= 1000 ? `${(n / 1000).toFixed(2)} Mbps` : `${Math.round(n)} kbps`;
}

type ProTransitionType = 'cut' | 'fade' | 'wipe' | 'slide';
type AlignKind = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'centerBoth' | 'fit' | 'fill';
const PRO_TRANSITION_KEY = 'modus.streaming.transition.v1';
const PRO_GUIDES_KEY = 'modus.streaming.guides.v1';
const PRO_SNAP_KEY = 'modus.streaming.snap.v1';

const OBS_PROFILES = [
  { id: '1080p30', label: '1080p30 · 4.5 Mbps', width: 1920, height: 1080, fps: 30, bitrateKbps: 4500, preset: 'veryfast', keyframeSec: 2 },
  { id: '720p30', label: '720p30 · 3 Mbps', width: 1280, height: 720, fps: 30, bitrateKbps: 3000, preset: 'veryfast', keyframeSec: 2 },
  { id: '1080p60', label: '1080p60 · 6 Mbps', width: 1920, height: 1080, fps: 60, bitrateKbps: 6000, preset: 'faster', keyframeSec: 2 },
  { id: '480p30', label: '480p30 · 1.5 Mbps', width: 854, height: 480, fps: 30, bitrateKbps: 1500, preset: 'superfast', keyframeSec: 2 },
];

type AlertKind = 'follow' | 'sub' | 'member' | 'donation' | 'raid';
const ALERT_PRESETS: Record<AlertKind, { title: string; subtitle: string }> = {
  follow: { title: 'NEW FOLLOWER', subtitle: 'streamfan_42 just followed!' },
  sub: { title: 'NEW SUBSCRIBER', subtitle: 'MODUS_Pro subscribed for 6 months!' },
  member: { title: 'NEW MEMBER', subtitle: 'PixelPal joined the channel membership!' },
  donation: { title: 'NEW TIP', subtitle: '$25.00 from NightOwl' },
  raid: { title: 'INCOMING RAID', subtitle: 'PixelPirates raided with 42 viewers!' },
};
const PANEL_TITLES: Record<StudioPanelId, string> = Object.fromEntries(STUDIO_PANELS.map((p) => [p.id, p.label])) as Record<StudioPanelId, string>;
const PRIMARY_DOCKS: Record<StreamingMode, StudioPanelId[]> = {
  obs: ['scenes', 'sources', 'mixer', 'controls'],
  streamlabs: ['scenes', 'sources', 'mixer'],
};
function defaultFloatRect(id: StudioPanelId, index: number) {
  return { x: 70 + (index % 5) * 34, y: 96 + (index % 6) * 28, w: 430, h: 350 };
}

/** Panels placed in one dock zone, in dockOrder. Hidden and floating panels can be included for the layout editor. */
function panelsInZone(layout: StudioModeLayout, zone: DockZone, opts?: { includeHidden?: boolean; includeFloating?: boolean }): StudioPanelId[] {
  return layout.dockOrder.filter((id) => {
    if ((layout.zones[id] || 'right') !== zone) return false;
    if (!opts?.includeHidden && layout.hidden.includes(id)) return false;
    if (!opts?.includeFloating && layout.floating.includes(id)) return false;
    return true;
  });
}

type ProjectorSource = 'program' | 'preview';
type ProjectorScreen = {
  id: string;
  label: string;
  width: number;
  height: number;
  availWidth: number;
  availHeight: number;
  availLeft: number;
  availTop: number;
  isPrimary: boolean;
  isInternal?: boolean;
};

function currentProjectorScreen(): ProjectorScreen {
  const scr = window.screen as any;
  const width = Math.round(Number(scr.width) || 1280);
  const height = Math.round(Number(scr.height) || 720);
  return {
    id: 'current',
    label: `This screen · ${width}×${height}`,
    width,
    height,
    availWidth: Math.round(Number(scr.availWidth) || width),
    availHeight: Math.round(Number(scr.availHeight) || height),
    availLeft: Number.isFinite(scr.availLeft) ? Math.round(scr.availLeft) : 0,
    availTop: Number.isFinite(scr.availTop) ? Math.round(scr.availTop) : 0,
    isPrimary: true,
  };
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}

// The engine's readLevels() values are normalized 0..1 Web Audio meter readings.
function levelToDb(level: number | undefined): string {
  const v = Math.max(0, Math.min(1, Number(level) || 0));
  if (v <= 0.0001) return '-inf dB';
  return `${(20 * Math.log10(v)).toFixed(1)} dB`;
}

const snapToGrid = (value: number) => Math.round(value / 0.05) * 0.05;

function Meter({ value, master = false }: { value: number; master?: boolean }) {
  const p = Math.round(clamp(value || 0, 0, 1) * 100);
  return (
    <div className={cx('st-meter', master && 'master')} aria-hidden="true">
      <i style={{ width: `${p}%` }} />
    </div>
  );
}

function IconButton({ label, onClick, active, warn, disabled, children }: {
  label: string; onClick?: () => void; active?: boolean; warn?: boolean; disabled?: boolean; children: React.ReactNode;
}) {
  return (
    <button type="button" className={cx('st-icon-btn', active && 'is-active', warn && 'warn')} title={label} aria-label={label} aria-pressed={active} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

export default function StreamingPage() {
  const { canWrite, user, studioName } = useAuth();
  const { activeProjectId } = useWorkspace();
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const inAppWindow = typeof window !== 'undefined' && isPopoutWindow(window.location.search, window.name);
  const popOutStudio = () => {
    const win = openToolWindow('/broadcast');
    if (win) toast.success('Streaming Studio opened in its own window. It keeps running while you use other MODUS windows.');
    else toast.error('The browser blocked the new window. Allow pop-ups for this site and try again.');
  };

  const [config, setConfig] = useState<StreamingConfig>(() => loadStreamingConfig());
  const configRef = useRef(config);
  configRef.current = config;

  const [engineReady, setEngineReady] = useState(false);
  const engineRef = useRef<StreamEngine | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const previewWrapRef = useRef<HTMLDivElement | null>(null);
  const programWrapRef = useRef<HTMLDivElement | null>(null);

  const [captureLive, setCaptureLive] = useState<Record<string, boolean>>({});
  const [sourceStatus, setSourceStatus] = useState<Record<string, { status: 'ready' | 'error'; message?: string }>>({});
  const [micEnabled, setMicEnabled] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [cameras, setCameras] = useState<{ deviceId: string; label: string }[]>([]);
  const [mics, setMics] = useState<{ deviceId: string; label: string }[]>([]);
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [addOpen, setAddOpen] = useState(false);

  const [picker, setPicker] = useState<{ open: boolean; mode: 'image' | 'media'; targetSourceId: string | null }>({ open: false, mode: 'image', targetSourceId: null });

  const [streamInfo, setStreamInfo] = useState<StreamInfo | null>(null);
  const [activeSession, setActiveSession] = useState<StreamSessionInfo | null>(null);
  const [recent, setRecent] = useState<StreamSessionInfo[]>([]);
  const [lastSession, setLastSession] = useState<StreamSessionInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [goLiveOpen, setGoLiveOpen] = useState(false);
  const [goLiveRecord, setGoLiveRecord] = useState(true);
  const [destDraft, setDestDraft] = useState<StreamDestination>({ id: '', platform: 'twitch', name: 'Twitch', url: PLATFORM_PRESETS[0].url, key: '' });
  const [showKey, setShowKey] = useState(false);

  // Pro controls: extended transitions, preview guides, grid snapping and shortcuts.
  const [transitionType, setTransitionType] = useState<ProTransitionType>(() => {
    try {
      const saved = localStorage.getItem(PRO_TRANSITION_KEY);
      if (saved === 'cut' || saved === 'fade' || saved === 'wipe' || saved === 'slide') return saved;
    } catch { /* storage may be blocked */ }
    return config.transition.type === 'cut' ? 'cut' : 'fade';
  });
  const [guidesOn, setGuidesOn] = useState<boolean>(() => {
    try { return localStorage.getItem(PRO_GUIDES_KEY) === '1'; } catch { return false; }
  });
  const [snapGrid, setSnapGrid] = useState<boolean>(() => {
    try { return localStorage.getItem(PRO_SNAP_KEY) === '1'; } catch { return false; }
  });
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  // OBS-style studio chrome: menu bar, Studio Mode, Multiview, filters, plugins and widgets.
  const [obsMenu, setObsMenu] = useState<string | null>(null);
  const [studioMode, setStudioMode] = useState(false);
  const [previewSceneId, setPreviewSceneId] = useState(config.activeSceneId);
  const [previewCanvasEl, setPreviewCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  previewCanvasRef.current = previewCanvasEl;
  const [multiviewOpen, setMultiviewOpen] = useState(false);
  const [multiviewCanvasEl, setMultiviewCanvasEl] = useState<HTMLCanvasElement | null>(null);
  const [pluginsOpen, setPluginsOpen] = useState(false);
  const [renderFps, setRenderFps] = useState(60);
  const [alertLog, setAlertLog] = useState<{ title: string; subtitle: string; accent: string; at: number }[]>([]);
  const [fullscreen, setFullscreen] = useState(false);

  // Projector: dialog with source, display and output mode (pop-out window or fullscreen here).
  const [projectorOpen, setProjectorOpen] = useState(false);
  const [projectorSource, setProjectorSource] = useState<ProjectorSource>('program');
  const [projectorMode, setProjectorMode] = useState<'popout' | 'fullscreen'>('popout');
  const [projectorScreens, setProjectorScreens] = useState<ProjectorScreen[]>(() => [currentProjectorScreen()]);
  const [projectorScreenId, setProjectorScreenId] = useState('current');
  const [projectorScreensBusy, setProjectorScreensBusy] = useState(false);
  const [projectorScreensMsg, setProjectorScreensMsg] = useState('');
  const [projectorFullscreen, setProjectorFullscreen] = useState(true);
  const [projectorPopoutOpen, setProjectorPopoutOpen] = useState(false);
  const [projectorFsSource, setProjectorFsSource] = useState<ProjectorSource>('program');
  const projectorPopupRef = useRef<Window | null>(null);

  const collectionInputRef = useRef<HTMLInputElement>(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<{ fileName: string; result: BroadcastImportResult } | null>(null);
  const [sysStats, setSysStats] = useState<any>(null);

  // Dual interface state: OBS Studio Mode and Streamlabs Mode share the streaming config above.
  const [ui, setUi] = useState<StudioUiState>(() => loadStudioUi());
  const uiRef = useRef(ui);
  uiRef.current = ui;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'interface' | 'workspace' | 'layouts'>('interface');
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [layoutDragId, setLayoutDragId] = useState<StudioPanelId | null>(null);
  const [appFullscreen, setAppFullscreen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [shortcutRecording, setShortcutRecording] = useState(false);
  const [layoutName, setLayoutName] = useState('');
  const [layoutMsg, setLayoutMsg] = useState('');
  const layoutFileRef = useRef<HTMLInputElement>(null);
  const [slRailActive, setSlRailActive] = useState('preview');
  const [chatUser, setChatUser] = useState('Streamer');
  const [chatText, setChatText] = useState('');
  const obsStudioSavedRef = useRef(false);
  const floatDragRef = useRef<{ id: StudioPanelId; mode: StreamingMode; px: number; py: number; x: number; y: number } | null>(null);
  const splitDragRef = useRef<{ kind: 'dock' | 'right'; mode: StreamingMode; start: number; value: number } | null>(null);
  const interfaceMode = ui.mode;
  const modeLayout = ui.layouts[interfaceMode];
  const slView = interfaceMode === 'streamlabs';

  const snapGridRef = useRef(snapGrid);
  snapGridRef.current = snapGrid;
  const micEnabledRef = useRef(micEnabled);
  micEnabledRef.current = micEnabled;
  const activeSessionRef = useRef<StreamSessionInfo | null>(activeSession);
  activeSessionRef.current = activeSession;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const canWriteRef = useRef(canWrite);
  canWriteRef.current = canWrite;
  const shortcutsOpenRef = useRef(shortcutsOpen);
  shortcutsOpenRef.current = shortcutsOpen;
  const studioModeRef = useRef(studioMode);
  studioModeRef.current = studioMode;
  const previewSceneIdRef = useRef(previewSceneId);
  previewSceneIdRef.current = previewSceneId;
  const editSceneIdRef = useRef(config.activeSceneId);
  const layoutOpenRef = useRef(false);
  layoutOpenRef.current = layoutOpen;
  const modalOpenRef = useRef(false);
  modalOpenRef.current = picker.open || goLiveOpen || shortcutsOpen || pluginsOpen || multiviewOpen || projectorOpen || templateOpen || settingsOpen || layoutOpen || Boolean(importPreview) || Boolean(obsMenu);
  const actionsRef = useRef<{
    launch: (opts: { live: boolean; record: boolean; destinations?: StreamDestination[] }) => Promise<boolean>;
    stopStream: () => Promise<void>;
    goToScene: (id: string, hardCut?: boolean) => void;
    transitionToPreview: () => void;
    triggerAlert: (kind: AlertKind) => void;
    toggleStudioMode: () => void;
    toggleMultiview: () => void;
  }>({ launch: async () => false, stopStream: async () => {}, goToScene: () => {}, transitionToPreview: () => {}, triggerAlert: () => {}, toggleStudioMode: () => {}, toggleMultiview: () => {} });

  const activeScene = useMemo(
    () => config.scenes.find((s) => s.id === config.activeSceneId) || config.scenes[0],
    [config.scenes, config.activeSceneId],
  );
  // In Studio Mode, the scene being edited is the Preview scene; otherwise it is the Program scene.
  const editScene = useMemo(() => {
    if (!studioMode) return activeScene;
    return config.scenes.find((s) => s.id === previewSceneId) || activeScene;
  }, [studioMode, previewSceneId, config.scenes, activeScene]);
  const editSceneId = editScene?.id || config.activeSceneId;
  editSceneIdRef.current = editSceneId;
  const selectedSource = useMemo(
    () => editScene?.sources.find((s) => s.id === config.selectedSourceId) || null,
    [editScene, config.selectedSourceId],
  );
  const activeSessionId = activeSession?.id || '';
  const activeConfig = Boolean(activeSession);
  const elapsedSec = activeSession ? Math.max(0, (nowMs - activeSession.startedAtMs) / 1000) : 0;
  const platformPreset = PLATFORM_PRESETS.find((p) => p.id === destDraft.platform) || PLATFORM_PRESETS[PLATFORM_PRESETS.length - 1];
  const enabledDestinations = config.destinations.filter((d) => d.enabled !== false);
  const activeProfileLabel = OBS_PROFILES.find((p) => p.width === config.video.width && p.height === config.video.height && p.fps === config.video.fps && p.bitrateKbps === config.video.bitrateKbps)?.label || 'Custom profile';

  const patchConfig = (patch: Partial<StreamingConfig>) => setConfig((c) => ({ ...c, ...patch }));

  function patchSource(id: string, patch: Partial<StreamSource>) {
    setConfig((c) => ({
      ...c,
      scenes: c.scenes.map((sc) => {
        if (!sc.sources.some((s) => s.id === id)) return sc;
        return { ...sc, sources: sc.sources.map((s) => s.id === id ? { ...s, ...patch } : s) };
      }),
    }));
  }

  function updateAudio(patch: Partial<StreamAudioCfg>) {
    setConfig((c) => ({ ...c, audio: { ...c.audio, ...patch } }));
  }

  function updateMediaAudio(id: string, patch: Partial<MediaAudioCfg>) {
    setConfig((c) => ({
      ...c,
      audio: {
        ...c.audio,
        media: { ...c.audio.media, [id]: { ...(c.audio.media[id] || DEFAULT_MEDIA_AUDIO), ...patch } },
      },
    }));
  }

  function setSourceFilters(sourceId: string, filters: StreamFilter[]) {
    if (!canWrite) return;
    patchSource(sourceId, { filters });
  }

  function setAudioFilters(scope: 'mic' | 'desktop' | 'master', filters: StreamFilter[]) {
    if (!canWrite) return;
    setConfig((c) => ({ ...c, audio: { ...c.audio, filters: { ...c.audio.filters, [scope]: filters } } }));
  }

  async function refreshDevices() {
    const engine = engineRef.current;
    if (!engine) return;
    const [cams, auds] = await Promise.all([engine.listDevices('videoinput'), engine.listDevices('audioinput')]);
    setCameras(cams);
    setMics(auds);
  }

  async function refreshStatus(): Promise<{ active: StreamSessionInfo | null; recent: StreamSessionInfo[]; info: StreamInfo } | null> {
    try {
      const d = await api('/api/stream/status');
      const info: StreamInfo = d.info;
      setStreamInfo(info);
      setRecent(d.recent || []);
      if (info && configRef.current.video.encoder === 'h264_nvenc' && !info.encoders.h264_nvenc) {
        setConfig((c) => (c.video.encoder === 'h264_nvenc' ? { ...c, video: { ...c.video, encoder: 'libx264' } } : c));
      }
      return { active: d.active || null, recent: d.recent || [], info };
    } catch {
      return null;
    }
  }

  // ---------- Engine setup ----------
  useEffect(() => {
    const engine = new StreamEngine((evt) => {
      if (evt.type === 'capture-started') {
        setCaptureLive((m) => ({ ...m, [evt.sourceId]: true }));
        setSourceStatus((m) => ({ ...m, [evt.sourceId]: { status: 'ready' } }));
      } else if (evt.type === 'capture-ended') {
        if (evt.sourceId === 'mic') {
          setMicEnabled(false);
          setConfig((c) => ({ ...c, audio: { ...c.audio, mic: { ...c.audio.mic, enabled: false } } }));
          toastRef.current.info('Microphone stopped.');
        } else {
          setCaptureLive((m) => ({ ...m, [evt.sourceId]: false }));
          let name = 'Capture';
          for (const sc of configRef.current.scenes) {
            const found = sc.sources.find((s) => s.id === evt.sourceId);
            if (found) { name = found.name; break; }
          }
          toastRef.current.info(`${name} stopped sharing.`);
        }
      } else if (evt.type === 'source-status') {
        setSourceStatus((m) => ({ ...m, [evt.sourceId]: { status: evt.status, message: evt.message } }));
        if (evt.status === 'error' && evt.message) toastRef.current.error(evt.message);
      } else if (evt.type === 'ingest-closed') {
        if (!evt.expected) {
          setNotice(evt.reason || 'The stream stopped because of an error.');
        }
      }
    });
    engineRef.current = engine;
    if (canvasRef.current && hostRef.current) engine.attach(canvasRef.current, hostRef.current);
    setEngineReady(true);
    void refreshDevices();
    const levelTimer = window.setInterval(() => {
      const eng = engineRef.current;
      if (eng) setLevels(eng.readLevels());
    }, 110);
    return () => {
      window.clearInterval(levelTimer);
      engineRef.current = null;
      void engine.destroy();
    };
  }, []);

  // Keep the engine in sync with scenes, audio, transition and output size.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !engineReady) return;
    engine.setOutputSize(config.video.width, config.video.height);
    engine.setAudioConfig(config.audio);
    engine.syncScenes(config.scenes, config.activeSceneId, { type: transitionType, durationMs: config.transition.durationMs });
    engine.setAuxSurfaces({ previewSceneId: studioMode ? (previewSceneId || config.activeSceneId) : null });
  }, [config.scenes, config.activeSceneId, config.transition, config.audio, config.video.width, config.video.height, transitionType, engineReady, studioMode, previewSceneId]);

  // Attach or detach the Studio Mode preview and Multiview canvases.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !engineReady) return;
    engine.setAuxSurfaces({
      previewCanvas: studioMode ? previewCanvasEl : null,
      multiviewCanvas: multiviewOpen ? multiviewCanvasEl : null,
      previewSceneId: studioMode ? (previewSceneId || config.activeSceneId) : null,
    });
  }, [engineReady, studioMode, previewCanvasEl, multiviewOpen, multiviewCanvasEl, previewSceneId, config.activeSceneId]);

  // Render frame-rate meter (real requestAnimationFrame cadence of the preview loop).
  useEffect(() => {
    let raf = 0;
    let frames = 0;
    let last = performance.now();
    const tick = (t: number) => {
      frames += 1;
      if (t - last >= 1000) {
        setRenderFps(Math.round((frames * 1000) / Math.max(1, t - last)));
        frames = 0;
        last = t;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const onFs = () => {
      const el = document.fullscreenElement;
      const isApp = Boolean(el) && el === rootRef.current;
      setAppFullscreen(isApp);
      // `fullscreen` drives the canvas projector UI only. App full screen uses its own flag.
      setFullscreen(Boolean(el) && !isApp);
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Watch the pop-out projector window so its state clears when it is closed.
  useEffect(() => {
    if (!projectorPopoutOpen) return;
    const timer = window.setInterval(() => {
      const w = projectorPopupRef.current;
      if (!w || w.closed) {
        projectorPopupRef.current = null;
        setProjectorPopoutOpen(false);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [projectorPopoutOpen]);

  // Close the projector window if MODUS Broadcast Studio goes away.
  useEffect(() => () => {
    try { projectorPopupRef.current?.close(); } catch { /* ignore */ }
  }, []);

  // Save scenes, mixer, destinations and output settings in this browser.
  useEffect(() => {
    saveStreamingConfig(config);
  }, [config]);

  useEffect(() => {
    try { localStorage.setItem(PRO_TRANSITION_KEY, transitionType); } catch { /* storage may be blocked */ }
  }, [transitionType]);
  useEffect(() => {
    try { localStorage.setItem(PRO_GUIDES_KEY, guidesOn ? '1' : '0'); } catch { /* storage may be blocked */ }
  }, [guidesOn]);
  useEffect(() => {
    try { localStorage.setItem(PRO_SNAP_KEY, snapGrid ? '1' : '0'); } catch { /* storage may be blocked */ }
  }, [snapGrid]);

  // Load server capability and any existing session once.
  useEffect(() => {
    let cancelled = false;
    void refreshStatus().then((d) => {
      if (cancelled || !d) return;
      if (d.active) {
        setActiveSession(d.active);
        setNotice('A stream or recording is already active. Stop it here before you start a new session.');
      }
    });
    return () => { cancelled = true; };
  }, []);

  // Read real CPU and memory readings from the local server for the Stats dock.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const d = await api('/api/system');
        if (!cancelled) setSysStats(d.system || null);
      } catch { /* keep the last reading */ }
    };
    void load();
    const timer = window.setInterval(load, 10000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);

  // Poll the local server while a session runs (real encoder stats and errors).
  useEffect(() => {
    if (!activeSessionId) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const d = await api('/api/stream/status');
        if (cancelled) return;
        if (d.info) setStreamInfo(d.info);
        setRecent(d.recent || []);
        if (d.active && d.active.id === activeSessionId) {
          setActiveSession(d.active);
        } else if (!d.active) {
          setActiveSession(null);
          const last = (d.recent || []).find((r: StreamSessionInfo) => r.id === activeSessionId) || null;
          if (last) {
            setLastSession(last);
            if (last.error) {
              setNotice(last.error);
              toastRef.current.error(last.error);
            } else if (last.recordingAsset) {
              toastRef.current.success(`Recording saved: ${last.recordingAsset.name}`);
            }
          }
        }
      } catch { /* keep the active state; the next poll tries again */ }
    };
    void tick();
    const timer = window.setInterval(tick, 800);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [activeSessionId]);

  useEffect(() => {
    if (!activeSession) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [activeSessionId, activeSession]);

  // Keyboard hotkeys for live operation. Refs keep the listener stable while
  // always reading the latest scenes, session and microphone state.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key;
      if (key === 'Escape' && document.fullscreenElement) {
        e.preventDefault();
        void document.exitFullscreen().catch(() => { /* ignore */ });
        return;
      }
      if (key === 'Escape' && shortcutsOpenRef.current) {
        e.preventDefault();
        setShortcutsOpen(false);
        return;
      }
      if (key === 'Escape' && layoutOpenRef.current) {
        e.preventDefault();
        setLayoutOpen(false);
        return;
      }
      if (isEditableTarget(e.target)) return;
      if ((key === '?' || (key === '/' && e.shiftKey)) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (modalOpenRef.current) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const lowerKey = key.toLowerCase();
      if (lowerKey === 'f') {
        e.preventDefault();
        void toggleAppFullscreen();
        return;
      }
      if (lowerKey === 'l') {
        e.preventDefault();
        setLayoutOpen((v) => !v);
        return;
      }
      const c = configRef.current;
      const baseSceneId = studioModeRef.current ? (previewSceneIdRef.current || c.activeSceneId) : c.activeSceneId;
      if (key >= '1' && key <= '9') {
        const sc = c.scenes[Number(key) - 1];
        if (sc && sc.id !== baseSceneId) {
          e.preventDefault();
          actionsRef.current.goToScene(sc.id, false);
        }
        return;
      }
      const lower = key.length === 1 ? key.toLowerCase() : key;
      if (lower === 't') {
        e.preventDefault();
        if (c.scenes.length < 2) return;
        const idx = c.scenes.findIndex((s) => s.id === baseSceneId);
        const next = c.scenes[(idx + 1 + c.scenes.length) % c.scenes.length];
        if (next && next.id !== baseSceneId) actionsRef.current.goToScene(next.id, e.shiftKey);
        return;
      }
      if (lower === 'p') {
        e.preventDefault();
        actionsRef.current.transitionToPreview();
        return;
      }
      if (lower === 'o') {
        e.preventDefault();
        actionsRef.current.toggleStudioMode();
        return;
      }
      if (lower === 'v') {
        e.preventDefault();
        actionsRef.current.toggleMultiview();
        return;
      }
      if (lower === 'm') {
        if (!canWriteRef.current) return;
        e.preventDefault();
        const willMute = !c.audio.mic.muted;
        setConfig((cur) => ({ ...cur, audio: { ...cur.audio, mic: { ...cur.audio.mic, muted: !cur.audio.mic.muted } } }));
        toastRef.current.info(willMute ? 'Microphone muted (hotkey M).' : 'Microphone unmuted (hotkey M).');
        return;
      }
      if (lower === 'n') {
        if (!canWriteRef.current) return;
        e.preventDefault();
        const next = !c.audio.mic.monitor;
        void engineRef.current?.resumeAudio();
        setConfig((cur) => ({ ...cur, audio: { ...cur.audio, mic: { ...cur.audio.mic, monitor: !cur.audio.mic.monitor } } }));
        toastRef.current.info(next ? 'Microphone monitoring on (hotkey N). Use headphones to avoid feedback.' : 'Microphone monitoring off (hotkey N).');
        return;
      }
      if (lower === 'r') {
        if (!canWriteRef.current || busyRef.current) return;
        e.preventDefault();
        const session = activeSessionRef.current;
        if (session) {
          if (session.live) { toastRef.current.info('R starts and stops local recording only. Stop the live session first.'); return; }
          void actionsRef.current.stopStream();
        } else {
          void actionsRef.current.launch({ live: false, record: true });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---------- Preview drag and resize ----------
  const dragRef = useRef<{ sourceId: string; mode: 'move' | 'resize'; corner?: 'nw' | 'ne' | 'sw' | 'se'; startX: number; startY: number; rect: { x: number; y: number; w: number; h: number }; bounds: DOMRect } | null>(null);
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || !d.bounds.width || !d.bounds.height) return;
      const dx = (e.clientX - d.startX) / d.bounds.width;
      const dy = (e.clientY - d.startY) / d.bounds.height;
      let patch: Partial<StreamSource> = {};
      if (d.mode === 'move') {
        let nx = clamp(d.rect.x + dx, -1, 1.5);
        let ny = clamp(d.rect.y + dy, -1, 1.5);
        if (snapGridRef.current) { nx = clamp(snapToGrid(nx), -1, 1.5); ny = clamp(snapToGrid(ny), -1, 1.5); }
        patch = { x: norm(nx), y: norm(ny) };
      } else {
        const minW = 0.04;
        const minH = 0.04;
        let { x, y, w, h } = d.rect;
        if (d.corner?.includes('e')) w = Math.max(minW, d.rect.w + dx);
        if (d.corner?.includes('s')) h = Math.max(minH, d.rect.h + dy);
        if (d.corner?.includes('w')) { w = Math.max(minW, d.rect.w - dx); x = d.rect.x + (d.rect.w - w); }
        if (d.corner?.includes('n')) { h = Math.max(minH, d.rect.h - dy); y = d.rect.y + (d.rect.h - h); }
        if (snapGridRef.current) {
          let left = x, right = x + w, top = y, bottom = y + h;
          if (d.corner?.includes('w')) left = snapToGrid(left); else if (d.corner?.includes('e')) right = snapToGrid(right);
          if (d.corner?.includes('n')) top = snapToGrid(top); else if (d.corner?.includes('s')) bottom = snapToGrid(bottom);
          if (right - left < minW) { if (d.corner?.includes('w')) left = right - minW; else right = left + minW; }
          if (bottom - top < minH) { if (d.corner?.includes('n')) top = bottom - minH; else bottom = top + minH; }
          x = left; y = top; w = right - left; h = bottom - top;
        }
        patch = { x: norm(clamp(x, -1, 1.5)), y: norm(clamp(y, -1, 1.5)), w: norm(clamp(w, minW, 2)), h: norm(clamp(h, minH, 2)) };
      }
      const id = d.sourceId;
      setConfig((c) => ({
        ...c,
        scenes: c.scenes.map((sc) => sc.id !== c.activeSceneId ? sc : { ...sc, sources: sc.sources.map((s) => s.id === id ? { ...s, ...patch } : s) }),
      }));
    };
    const onUp = () => { dragRef.current = null; };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  function startDrag(e: ReactPointerEvent, src: StreamSource, mode: 'move' | 'resize', corner?: 'nw' | 'ne' | 'sw' | 'se') {
    if (!canWrite) return;
    if (src.locked && mode === 'move') return;
    e.preventDefault();
    e.stopPropagation();
    patchConfig({ selectedSourceId: src.id });
    const bounds = previewWrapRef.current?.getBoundingClientRect();
    if (!bounds) return;
    dragRef.current = { sourceId: src.id, mode, corner, startX: e.clientX, startY: e.clientY, rect: { x: src.x, y: src.y, w: src.w, h: src.h }, bounds };
  }

  // ---------- Scene and source actions ----------
  function switchProgram(id: string, hardCut = false) {
    const c = configRef.current;
    if (!id || c.activeSceneId === id) return;
    // A hard cut goes straight to the engine; the React effect then sees the
    // scene is already active and does not start a second transition.
    if (hardCut) engineRef.current?.syncScenes(c.scenes, id, { type: 'cut', durationMs: 0 });
    setConfig((cur) => {
      if (cur.activeSceneId === id) return cur;
      const scene = cur.scenes.find((s) => s.id === id);
      return { ...cur, activeSceneId: id, selectedSourceId: scene?.sources[0]?.id || null };
    });
  }

  function goToScene(id: string, hardCut = false) {
    const c = configRef.current;
    if (!id) return;
    if (studioModeRef.current) {
      // Studio Mode: scene clicks load the Preview scene. Program stays on air until Transition.
      const curPreview = previewSceneIdRef.current || c.activeSceneId;
      if (id === curPreview) return;
      const scene = c.scenes.find((s) => s.id === id);
      setPreviewSceneId(id);
      setConfig((cur) => ({ ...cur, selectedSourceId: scene?.sources[0]?.id || null }));
      return;
    }
    switchProgram(id, hardCut);
  }

  function transitionToPreview() {
    if (!studioModeRef.current) return;
    const id = previewSceneIdRef.current;
    const c = configRef.current;
    if (!id || id === c.activeSceneId) return;
    switchProgram(id, false);
  }

  function setStudio(on: boolean) {
    const c = configRef.current;
    setStudioMode(on);
    studioModeRef.current = on;
    if (on) {
      const pid = previewSceneIdRef.current && c.scenes.some((s) => s.id === previewSceneIdRef.current) ? previewSceneIdRef.current : c.activeSceneId;
      setPreviewSceneId(pid);
      previewSceneIdRef.current = pid;
      const scene = c.scenes.find((s) => s.id === pid);
      if (scene) setConfig((cur) => ({ ...cur, selectedSourceId: scene.sources[0]?.id || cur.selectedSourceId }));
    } else {
      setPreviewSceneId(c.activeSceneId);
      previewSceneIdRef.current = c.activeSceneId;
    }
  }

  function toggleStudioMode() {
    if (uiRef.current.mode === 'streamlabs') {
      toastRef.current.info('Studio Mode is an OBS Studio Mode workflow. Switch to OBS Studio Mode to use Preview and Program.');
      return;
    }
    setStudio(!studioModeRef.current);
  }
  function toggleMultiview() { setMultiviewOpen((v) => !v); }

  function selectScene(id: string) {
    goToScene(id, false);
  }

  function addScene() {
    const scene: StreamScene = { id: newId('scene'), name: `Scene ${config.scenes.length + 1}`, sources: [] };
    if (studioModeRef.current) {
      setConfig((c) => ({ ...c, scenes: [...c.scenes, scene], selectedSourceId: null }));
      setPreviewSceneId(scene.id);
    } else {
      setConfig((c) => ({ ...c, scenes: [...c.scenes, scene], activeSceneId: scene.id, selectedSourceId: null }));
      setPreviewSceneId(scene.id);
    }
  }

  function duplicateScene() {
    const source = editScene;
    if (!source) return;
    const sources = source.sources.map((s) => ({ ...s, id: newId('src') }));
    const scene: StreamScene = { id: newId('scene'), name: `${source.name} copy`.slice(0, 60), sources };
    if (studioModeRef.current) {
      setConfig((c) => ({ ...c, scenes: [...c.scenes, scene], selectedSourceId: sources[0]?.id || null }));
      setPreviewSceneId(scene.id);
    } else {
      setConfig((c) => ({ ...c, scenes: [...c.scenes, scene], activeSceneId: scene.id, selectedSourceId: sources[0]?.id || null }));
      setPreviewSceneId(scene.id);
    }
    for (const s of sources) if (s.type === 'display' || s.type === 'camera') setCaptureLive((m) => ({ ...m, [s.id]: false }));
  }

  function deleteScene() {
    const target = editScene;
    if (!target || config.scenes.length <= 1) return;
    if (studioModeRef.current && target.id === config.activeSceneId) {
      toast.info('Load another scene into Preview before deleting the Program scene.');
      return;
    }
    const next = config.scenes.filter((s) => s.id !== target.id);
    const nextActive = config.activeSceneId === target.id ? next[0] : activeScene;
    const nextActiveId = nextActive?.id || next[0].id;
    setConfig((c) => {
      const rest = c.scenes.filter((s) => s.id !== target.id);
      const progId = c.activeSceneId === target.id ? (rest[0]?.id || c.activeSceneId) : c.activeSceneId;
      const prog = rest.find((s) => s.id === progId) || rest[0];
      return { ...c, scenes: rest, activeSceneId: progId, selectedSourceId: prog?.sources[0]?.id || null };
    });
    if (studioModeRef.current) {
      if (previewSceneIdRef.current === target.id) setPreviewSceneId(nextActiveId);
    } else {
      setPreviewSceneId(nextActiveId);
    }
  }

  function appendSource(src: StreamSource) {
    const sceneId = editSceneIdRef.current;
    setConfig((c) => ({
      ...c,
      scenes: c.scenes.map((sc) => sc.id === sceneId ? { ...sc, sources: [src, ...sc.sources] } : sc),
      selectedSourceId: src.id,
    }));
  }

  function addTextSource() {
    const src = newSource('text', { name: 'Text' });
    appendSource(src);
    setAddOpen(false);
  }

  function addColorSource() {
    appendSource(newSource('color', { name: 'Color Source' }));
    setAddOpen(false);
  }

  function addWidgetSource(kind: 'alert' | 'goal' | 'countdown' | 'chat') {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    appendSource(newSource(kind, { widgetAccent: uiRef.current.layouts.streamlabs.accent }));
    setAddOpen(false);
  }

  function openAssetPicker(mode: 'image' | 'media', targetSourceId: string | null = null) {
    setAddOpen(false);
    setPicker({ open: true, mode, targetSourceId });
  }

  function onPickedAsset(assets: Asset[]) {
    const asset = assets[0];
    if (!asset) return;
    const mode = picker.mode;
    if (picker.targetSourceId) {
      patchSource(picker.targetSourceId, { assetId: asset.id, assetUrl: asset.fileUrl, assetName: asset.name });
      return;
    }
    const cleanName = asset.name.replace(/\.[^.]+$/, '').slice(0, 60) || (mode === 'image' ? 'Image' : 'Video file');
    const src = newSource(mode === 'image' ? 'image' : 'media', { name: cleanName, assetId: asset.id, assetUrl: asset.fileUrl, assetName: asset.name });
    appendSource(src);
  }

  async function addCaptureSource(type: 'display' | 'camera') {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    setAddOpen(false);
    const src = newSource(type);
    const engine = engineRef.current;
    if (!engine) { toast.error('The studio engine is not ready yet.'); return; }
    try {
      await engine.openCapture(src);
      setCaptureLive((m) => ({ ...m, [src.id]: true }));
      appendSource(src);
      void refreshDevices();
    } catch (e: any) {
      toast.error(e?.message || 'Capture could not start.');
    }
  }

  async function reconnectCapture(src: StreamSource, patch: Partial<StreamSource> = {}) {
    if (!canWrite) return;
    const next = { ...src, ...patch };
    const engine = engineRef.current;
    if (!engine) return;
    try {
      await engine.openCapture(next);
      setCaptureLive((m) => ({ ...m, [next.id]: true }));
      setSourceStatus((m) => { const n = { ...m }; delete n[next.id]; return n; });
      if (Object.keys(patch).length) patchSource(next.id, patch);
      void refreshDevices();
    } catch (e: any) {
      toast.error(e?.message || 'Capture could not start.');
    }
  }

  function removeSource(id: string) {
    const scene = editScene;
    if (!scene) return;
    const src = scene.sources.find((s) => s.id === id);
    if (!src) return;
    const remaining = scene.sources.filter((s) => s.id !== id);
    const sceneId = scene.id;
    setConfig((c) => ({
      ...c,
      selectedSourceId: c.selectedSourceId === id ? (remaining[0]?.id || null) : c.selectedSourceId,
      scenes: c.scenes.map((sc) => sc.id === sceneId ? { ...sc, sources: remaining } : sc),
      audio: { ...c.audio, media: Object.fromEntries(Object.entries(c.audio.media).filter(([key]) => key !== id)) },
    }));
    setCaptureLive((m) => { const n = { ...m }; delete n[id]; return n; });
    setSourceStatus((m) => { const n = { ...m }; delete n[id]; return n; });
  }

  function duplicateSource(src: StreamSource) {
    const copy: StreamSource = { ...src, id: newId('src'), name: `${src.name} copy`.slice(0, 60), x: norm(clamp(src.x + 0.03, -1, 1.5)), y: norm(clamp(src.y + 0.03, -1, 1.5)) };
    if (copy.type === 'display' || copy.type === 'camera') setCaptureLive((m) => ({ ...m, [copy.id]: false }));
    appendSource(copy);
  }

  function moveSource(id: string, dir: -1 | 1) {
    const sceneId = editSceneIdRef.current;
    setConfig((c) => ({
      ...c,
      scenes: c.scenes.map((sc) => {
        if (sc.id !== sceneId) return sc;
        const idx = sc.sources.findIndex((s) => s.id === id);
        const next = idx + dir;
        if (idx < 0 || next < 0 || next >= sc.sources.length) return sc;
        const sources = [...sc.sources];
        [sources[idx], sources[next]] = [sources[next], sources[idx]];
        return { ...sc, sources };
      }),
    }));
  }

  // ---------- Microphone ----------
  async function toggleMic() {
    if (!canWrite) return;
    const engine = engineRef.current;
    if (!engine) return;
    if (micEnabled) {
      engine.disableMic();
      setMicEnabled(false);
      setConfig((c) => ({ ...c, audio: { ...c.audio, mic: { ...c.audio.mic, enabled: false } } }));
      return;
    }
    setMicBusy(true);
    try {
      await engine.enableMic(config.audio.mic.deviceId || undefined);
      setMicEnabled(true);
      setConfig((c) => ({ ...c, audio: { ...c.audio, mic: { ...c.audio.mic, enabled: true } } }));
      await refreshDevices();
    } catch (e: any) {
      toast.error(e?.message || 'Microphone could not start.');
      setMicEnabled(false);
    } finally {
      setMicBusy(false);
    }
  }

  async function changeMicDevice(deviceId: string) {
    setConfig((c) => ({ ...c, audio: { ...c.audio, mic: { ...c.audio.mic, deviceId } } }));
    if (!micEnabled) return;
    const engine = engineRef.current;
    if (!engine) return;
    setMicBusy(true);
    try {
      await engine.enableMic(deviceId || undefined);
      setMicEnabled(true);
    } catch (e: any) {
      toast.error(e?.message || 'Microphone could not switch.');
      setMicEnabled(false);
      setConfig((c) => ({ ...c, audio: { ...c.audio, mic: { ...c.audio.mic, enabled: false } } }));
    } finally {
      setMicBusy(false);
    }
  }

  // ---------- Start and stop ----------
  async function launch(opts: { live: boolean; record: boolean; destinations?: StreamDestination[] }): Promise<boolean> {
    if (busy) return false;
    if (!canWrite) { toast.error('Your role has read-only access.'); return false; }
    const engine = engineRef.current;
    if (!engine) { toast.error('The studio engine is not ready yet.'); return false; }
    setBusy(true);
    setNotice('');
    setLastSession(null);
    let startedId = '';
    try {
      const cfg = configRef.current;
      const scene = cfg.scenes.find((s) => s.id === cfg.activeSceneId) || cfg.scenes[0];
      if (!scene || !scene.sources.some((s) => s.visible)) {
        throw new Error('Add at least one visible source to the active scene before you start.');
      }
      const missingCapture = scene.sources.find((s) => s.visible && (s.type === 'display' || s.type === 'camera') && !engine.isSourceLive(s.id));
      if (missingCapture) {
        throw new Error(`Start the capture for "${missingCapture.name}" first, or hide that source.`);
      }
      const dests = (opts.destinations || []).filter((d) => d && d.url.trim());
      if (opts.live && !dests.length) throw new Error('Enable at least one RTMP target before you go live.');
      if (opts.live && streamInfo && !streamInfo.ready) {
        throw new Error(streamInfo.error || 'The FFmpeg live encoder is not ready. Configure FFMPEG_PATH and restart MODUS.');
      }
      await engine.prepareOutput({ enabled: cfg.audio.mic.enabled, deviceId: cfg.audio.mic.deviceId || undefined });
      if (cfg.audio.mic.enabled && engine.hasMic()) setMicEnabled(true);

      const result = await api<{ session: StreamSessionInfo; wsPath: string }>('/api/stream/start', {
        method: 'POST',
        body: {
          live: opts.live,
          record: opts.record,
          destination: opts.live && dests[0] ? { name: dests[0].name, url: dests[0].url, key: dests[0].key } : undefined,
          destinations: opts.live ? dests.map((d) => ({ name: d.name, url: d.url, key: d.key })) : undefined,
          recordingName: cfg.recordingName.trim() || defaultRecordingName(),
          projectId: activeProjectId || null,
          video: cfg.video,
          audio: { bitrateKbps: cfg.audio.bitrateKbps },
        },
      });
      startedId = result.session.id;
      await engine.startIngest({
        wsPath: result.wsPath,
        width: cfg.video.width,
        height: cfg.video.height,
        fps: cfg.video.fps,
        videoBitrateKbps: cfg.video.bitrateKbps,
      });
      setActiveSession(result.session);
      setNowMs(Date.now());
      setGoLiveOpen(false);
      setLastSession(null);
      const count = result.session.destinations?.length || dests.length;
      if (opts.live && count > 1) toast.success(opts.record ? `Live on ${count} destinations and recording.` : `Live on ${count} destinations.`);
      else if (opts.live && opts.record) toast.success(`Live on ${result.session.destinationHost || 'RTMP'} and recording.`);
      else if (opts.live) toast.success(`Live on ${result.session.destinationHost || 'RTMP'}.`);
      else toast.success('Recording started.');
      return true;
    } catch (e: any) {
      try { await engine.stopIngest(); } catch { /* ignore */ }
      if (startedId) {
        try { await api('/api/stream/stop', { method: 'POST', body: { id: startedId } }); } catch { /* ignore */ }
      }
      setActiveSession(null);
      const msg = e?.message || 'The session could not start.';
      setNotice(msg);
      toast.error(msg);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function stopStream() {
    if (busy) return;
    const id = activeSession?.id || '';
    setBusy(true);
    try {
      const engine = engineRef.current;
      if (engine) await engine.stopIngest();
      let finished: StreamSessionInfo | null = null;
      if (id) {
        try {
          const res = await api<{ session: StreamSessionInfo | null; stopped: boolean }>('/api/stream/stop', { method: 'POST', body: { id } });
          finished = res.session;
        } catch (e: any) {
          setNotice(e?.message || 'Could not stop the session on the server.');
        }
      }
      setActiveSession(null);
      const status = await refreshStatus();
      const finalSession = finished || (status?.recent || []).find((r) => r.id === id) || null;
      if (finalSession) {
        setLastSession(finalSession);
        if (finalSession.error) {
          setNotice(finalSession.error);
          toast.error(finalSession.error);
        } else if (finalSession.recordingAsset) {
          toast.success(`Recording saved: ${finalSession.recordingAsset.name}`);
        } else if (finalSession.recordingError) {
          setNotice(finalSession.recordingError);
          toast.error(finalSession.recordingError);
        } else if (finalSession.live) {
          toast.success('Stream stopped.');
        }
      }
    } catch (e: any) {
      const msg = e?.message || 'Could not stop the session.';
      setNotice(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  // ---------- Go Live modal and multistream targets ----------
  function blankDraft(platform = 'custom'): StreamDestination {
    const preset = PLATFORM_PRESETS.find((p) => p.id === platform) || PLATFORM_PRESETS[PLATFORM_PRESETS.length - 1];
    return { id: newId('dest'), platform: preset.id, name: preset.id === 'custom' ? '' : preset.name, url: preset.url, key: '', enabled: true };
  }

  function openGoLive() {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    const activeDest = config.destinations.find((d) => d.id === config.activeDestinationId) || config.destinations.find((d) => d.enabled !== false) || config.destinations[0];
    if (activeDest) {
      setDestDraft({ ...activeDest, enabled: activeDest.enabled !== false });
    } else {
      setDestDraft(blankDraft('twitch'));
    }
    setShowKey(false);
    setNotice('');
    setGoLiveRecord(true);
    setGoLiveOpen(true);
  }

  function pickPlatform(p: typeof PLATFORM_PRESETS[number]) {
    setDestDraft((d) => ({
      ...d,
      platform: p.id,
      name: p.id === 'custom' ? (d.platform === 'custom' && d.name ? d.name : 'Custom RTMP') : p.name,
      url: p.url,
      key: '',
      enabled: true,
    }));
    setNotice('');
  }

  function selectSavedDestination(id: string) {
    const found = config.destinations.find((d) => d.id === id);
    if (found) setDestDraft({ ...found, enabled: found.enabled !== false });
    else setDestDraft(blankDraft('custom'));
    setNotice('');
  }

  function toggleDestination(id: string) {
    if (!canWrite) return;
    setConfig((c) => ({ ...c, destinations: c.destinations.map((d) => d.id === id ? { ...d, enabled: d.enabled === false } : d), activeDestinationId: id }));
  }

  function deleteSavedDestination(id = destDraft.id) {
    if (!id) return;
    setConfig((c) => {
      const destinations = c.destinations.filter((d) => d.id !== id);
      return { ...c, destinations, activeDestinationId: c.activeDestinationId === id ? (destinations[0]?.id || '') : c.activeDestinationId };
    });
    if (destDraft.id === id) setDestDraft(blankDraft('custom'));
  }

  /** Validate the target form. Returns null and sets the modal notice when something is missing. */
  function buildDraftDestination(): StreamDestination | null {
    const url = destDraft.url.trim();
    const key = destDraft.key.trim();
    if (!url) { setNotice('Enter the RTMP server URL.'); return null; }
    if (!/^rtmps?:\/\//i.test(url)) { setNotice('The stream URL must start with rtmp:// or rtmps://.'); return null; }
    if (/[|\u0000-\u001f\s]/.test(url) || /[|\u0000-\u001f\s]/.test(key)) { setNotice('The RTMP URL and stream key must not contain spaces, control characters or the | symbol.'); return null; }
    let parsed: URL;
    try {
      parsed = new URL(key ? `${url.replace(/\/+$/, '')}/${key.replace(/^\/+/, '')}` : url);
    } catch {
      setNotice('The stream URL is not valid. Check the URL and stream key.');
      return null;
    }
    if (parsed.pathname.replace(/\/+/g, '/').length <= 1) {
      setNotice('Add the stream key, or use a full URL that includes the stream name.');
      return null;
    }
    return {
      id: destDraft.id || newId('dest'),
      platform: destDraft.platform || 'custom',
      name: destDraft.name.trim() || (platformPreset.id === 'custom' ? parsed.hostname : platformPreset.name),
      url,
      key,
      enabled: destDraft.enabled !== false,
    };
  }

  function addTargetFromDraft() {
    if (!canWrite) return;
    setNotice('');
    const nextDest = buildDraftDestination();
    if (!nextDest) return;
    if (!configRef.current.destinations.some((d) => d.id === nextDest.id) && configRef.current.destinations.length >= 6) {
      setNotice('Up to 6 multistream targets can be saved. Delete one before you add another.');
      return;
    }
    setConfig((c) => {
      const exists = c.destinations.some((d) => d.id === nextDest.id);
      return {
        ...c,
        destinations: exists ? c.destinations.map((d) => d.id === nextDest.id ? nextDest : d) : [...c.destinations, nextDest],
        activeDestinationId: nextDest.id,
      };
    });
    setDestDraft(blankDraft('custom'));
    toast.success(`Target "${nextDest.name}" saved. Tick it in the list, then Go Live.`);
  }

  async function startFromModal() {
    if (busy || activeSession) return;
    setNotice('');
    const draftHasUrl = Boolean(destDraft.url.trim());
    let pendingDest: StreamDestination | null = null;
    if (draftHasUrl) {
      pendingDest = buildDraftDestination();
      if (!pendingDest) return;
    }
    const c = configRef.current;
    let allDests = c.destinations;
    if (pendingDest) {
      const exists = allDests.some((d) => d.id === pendingDest!.id);
      allDests = exists ? allDests.map((d) => d.id === pendingDest!.id ? pendingDest! : d) : [...allDests, pendingDest];
    }
    const targets = allDests.filter((d) => d.enabled !== false && d.url.trim());
    if (!targets.length) {
      setNotice('Add at least one RTMP target and tick its box before you go live.');
      return;
    }
    if (targets.length > 6) {
      setNotice('Up to 6 targets can be enabled for one multistream. Disable or delete a few first.');
      return;
    }
    for (const t of targets) {
      try {
        const parsed = new URL(t.key.trim() ? `${t.url.trim().replace(/\/+$/, '')}/${t.key.trim().replace(/^\/+/, '')}` : t.url.trim());
        if (!/^rtmps?:$/i.test(parsed.protocol) || parsed.pathname.replace(/\/+/g, '/').length <= 1) throw new Error('bad');
      } catch {
        setNotice(`Target "${t.name || t.url}" needs a valid RTMP URL with an app path and a stream key. Edit it in the target list, then try again.`);
        return;
      }
    }
    if (allDests !== c.destinations) setConfig((cur) => ({ ...cur, destinations: allDests, activeDestinationId: targets[targets.length - 1].id }));
    await launch({ live: true, record: goLiveRecord, destinations: targets });
  }

  // ---------- Streamlabs-style widgets, profiles, collection import and projector ----------
  function triggerAlertKind(kind: AlertKind) {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    const c = configRef.current;
    const sceneId = c.activeSceneId;
    const scene = c.scenes.find((s) => s.id === sceneId);
    let alertSrc = scene?.sources.find((s) => s.type === 'alert');
    if (!alertSrc) {
      alertSrc = newSource('alert', { name: 'Alert Box' });
      const created = alertSrc;
      setConfig((cur) => ({ ...cur, scenes: cur.scenes.map((sc) => sc.id === sceneId ? { ...sc, sources: [created, ...sc.sources] } : sc) }));
      toast.info('Added an Alert Box to the Program scene.');
    }
    const preset = ALERT_PRESETS[kind];
    void engineRef.current?.resumeAudio();
    engineRef.current?.triggerAlert({ title: preset.title, subtitle: preset.subtitle, accent: alertSrc.widgetAccent || '#ff2333', durationMs: 5000 });
    setAlertLog(engineRef.current?.getAlertLog() || []);
  }

  function applyProfile(p: typeof OBS_PROFILES[number]) {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    if (activeSession) { toast.info('Stop the active session before you change the output profile.'); return; }
    setConfig((c) => ({ ...c, video: { ...c.video, width: p.width, height: p.height, fps: p.fps, bitrateKbps: p.bitrateKbps, preset: p.preset, keyframeSec: p.keyframeSec } }));
    toast.success(`Profile applied: ${p.label}.`);
  }

  function exportCollection() {
    const payload = {
      kind: 'modus-broadcast-collection',
      version: 2,
      exportedAt: new Date().toISOString(),
      activeSceneId: config.activeSceneId,
      scenes: config.scenes,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    a.href = url;
    a.download = `modus-broadcast-collection-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast.success(`Exported ${config.scenes.length} scene${config.scenes.length === 1 ? '' : 's'}. Stream keys are not included.`);
  }

  async function onCollectionFile(file: File | null | undefined) {
    if (!file) return;
    try {
      const parsed = parseBroadcastCollectionFile(await file.text());
      setImportPreview({ fileName: file.name, result: parsed });
    } catch (e: any) {
      toast.error(e?.message || 'The collection could not be read.');
    }
  }

  function applyImport() {
    if (!importPreview || !canWrite) return;
    const parsed = importPreview.result;
    const firstId = parsed.scenes.find((s) => s.id === parsed.activeSceneId)?.sources[0]?.id || null;
    setConfig((c) => ({ ...c, scenes: parsed.scenes, activeSceneId: parsed.activeSceneId, selectedSourceId: firstId }));
    setStudioMode(false);
    studioModeRef.current = false;
    setPreviewSceneId(parsed.activeSceneId);
    setCaptureLive({});
    setSourceStatus({});
    setImportPreview(null);
    const r = parsed.report;
    toast.success(`Imported ${r.scenesImported} scene${r.scenesImported === 1 ? '' : 's'} and ${r.sourcesImported} source${r.sourcesImported === 1 ? '' : 's'}${r.unsupported.length ? ` · ${r.unsupported.length} not imported` : ''}.`);
  }

  function applyPreset(preset: BroadcastPreset) {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    if (activeSessionRef.current) { toast.info('Stop the active stream or recording before you replace the scenes.'); return; }
    const scenes = preset.scenes();
    const first = scenes[0];
    const selected = first?.sources[0]?.id || null;
    setConfig((c) => ({ ...c, scenes, activeSceneId: first.id, selectedSourceId: selected }));
    setStudioMode(false);
    studioModeRef.current = false;
    setPreviewSceneId(first.id);
    setCaptureLive({});
    setSourceStatus({});
    setTemplateOpen(false);
    toast.success(`Loaded the ${preset.name} template with ${scenes.length} scene${scenes.length === 1 ? '' : 's'}. Start any screen or camera captures before going live.`);
  }

  // ---------- Projector: screen select, pop-out window and fullscreen ----------
  async function refreshProjectorScreens() {
    const fallback = currentProjectorScreen();
    const w = window as any;
    if (typeof w.getScreenDetails !== 'function') {
      setProjectorScreens([fallback]);
      setProjectorScreenId('current');
      setProjectorScreensMsg('This browser cannot list monitors. Open the pop-out window, drag it to the monitor you want, then press Full screen in that window.');
      return;
    }
    setProjectorScreensBusy(true);
    setProjectorScreensMsg('');
    try {
      const details = await w.getScreenDetails();
      const list: ProjectorScreen[] = (Array.isArray(details?.screens) ? details.screens : []).map((s: any, i: number): ProjectorScreen => ({
        id: `display-${i}`,
        label: `${String(s.label || `Screen ${i + 1}`)} · ${Math.round(Number(s.width) || 0)}×${Math.round(Number(s.height) || 0)}${s.isPrimary ? ' · primary' : ''}${s.isInternal ? ' · built-in' : ''}`,
        width: Math.round(Number(s.width) || 1280),
        height: Math.round(Number(s.height) || 720),
        availWidth: Math.round(Number(s.availWidth) || Number(s.width) || 1280),
        availHeight: Math.round(Number(s.availHeight) || Number(s.height) || 720),
        availLeft: Math.round(Number.isFinite(s.availLeft) ? s.availLeft : 0),
        availTop: Math.round(Number.isFinite(s.availTop) ? s.availTop : 0),
        isPrimary: Boolean(s.isPrimary),
        isInternal: Boolean(s.isInternal),
      }));
      if (!list.length) throw new Error('No screens returned.');
      setProjectorScreens(list);
      setProjectorScreenId((cur) => (list.some((s) => s.id === cur) ? cur : (list.find((s) => s.isPrimary) || list[0]).id));
      if (list.length === 1) setProjectorScreensMsg('Only one screen is connected. The projector opens on this screen.');
    } catch {
      setProjectorScreens([fallback]);
      setProjectorScreenId('current');
      setProjectorScreensMsg('The screen list is not available. Allow display access when the browser asks, or open the pop-out window and drag it to the monitor you want.');
    } finally {
      setProjectorScreensBusy(false);
    }
  }

  async function toggleAppFullscreen() {
    const el = rootRef.current as HTMLElement | null;
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
        return;
      }
      if (!el || typeof el.requestFullscreen !== 'function') {
        toastRef.current.info('Full screen is not supported in this browser. Use F11 to fill the screen.');
        return;
      }
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => { /* ignore */ });
      await el.requestFullscreen();
    } catch {
      toastRef.current.info('Full screen was blocked by the browser. Allow full screen for this page or press F11.');
    }
  }

  async function toggleProjector() {
    // While full screen, the Projector button returns to MODUS Broadcast Studio.
    if (document.fullscreenElement) {
      try { await document.exitFullscreen(); } catch { /* ignore */ }
      return;
    }
    setProjectorOpen(true);
    void refreshProjectorScreens();
  }

  function exitProjectorFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => { /* ignore */ });
  }

  function launchProjectorFullscreen(source: ProjectorSource) {
    const wantsPreview = source === 'preview' && studioMode;
    const target = wantsPreview ? previewWrapRef.current : programWrapRef.current;
    if (!target) { toast.error('The projector target is not ready yet.'); return; }
    const el: any = target;
    if (!el.requestFullscreen) { toast.info('Fullscreen is not supported in this browser. Use the pop-out window instead.'); return; }
    setProjectorFsSource(wantsPreview ? 'preview' : 'program');
    setProjectorOpen(false);
    try {
      const req = el.requestFullscreen();
      if (req && typeof req.catch === 'function') req.catch(() => toast.info('Fullscreen was blocked by the browser.'));
    } catch {
      toast.info('Fullscreen was blocked by the browser.');
    }
  }

  function writeProjectorWindow(popup: Window, source: ProjectorSource, label: string) {
    const doc = popup.document;
    doc.open();
    doc.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>MODUS Projector</title><style>
      html,body{margin:0;width:100%;height:100%;background:#000;color:#fff;font-family:Inter,system-ui,Segoe UI,sans-serif;overflow:hidden}
      #proj-root{position:fixed;inset:0;display:flex;flex-direction:column;background:#000}
      #proj-bar{position:relative;z-index:5;display:flex;align-items:center;gap:8px;padding:6px 10px;background:#0b0b0e;border-bottom:1px solid #2c2e36;font-size:12px;flex:0 0 auto}
      #proj-bar .tag{font-family:ui-monospace,Consolas,monospace;font-size:9px;letter-spacing:.12em;color:#ff6671;font-weight:700;white-space:nowrap}
      #proj-bar .name{font-family:ui-monospace,Consolas,monospace;font-size:9px;letter-spacing:.08em;color:#9ea1ac;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
      #proj-bar .sp{flex:1}
      #proj-bar button{background:#17181e;border:1px solid #3a3d47;color:#e8e8ee;border-radius:5px;padding:5px 10px;font-size:11px;cursor:pointer;white-space:nowrap}
      #proj-bar button:hover{border-color:#ff6671;color:#fff}
      #proj-bar button.primary{background:linear-gradient(180deg,#ff3a47,#d81120);border-color:#ff4350;color:#fff;font-weight:600}
      #proj-stage{position:relative;flex:1;min-height:0;background:#000;display:flex;align-items:center;justify-content:center}
      #proj-canvas{width:100%;height:100%;display:block;object-fit:contain;background:#000}
      #proj-hint{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);padding:5px 10px;border:1px solid #33363f;border-radius:6px;background:rgba(0,0,0,.78);color:#c9cbd4;font-size:11px;white-space:nowrap;opacity:0;transition:opacity .2s;pointer-events:none;max-width:94vw;overflow:hidden;text-overflow:ellipsis}
      html:fullscreen #proj-bar{position:absolute;left:0;right:0;top:0;background:rgba(8,8,10,.72);border-bottom-color:transparent;opacity:.82}
      html:fullscreen #proj-bar:hover{opacity:1;background:rgba(8,8,10,.94)}
    </style></head><body><div id="proj-root">
      <div id="proj-bar"><span class="tag">MODUS PROJECTOR</span><span class="name" id="proj-name"></span><span class="sp"></span><button type="button" id="proj-fs" class="primary">Full screen</button><button type="button" id="proj-close">Close projector</button></div>
      <div id="proj-stage"><canvas id="proj-canvas" width="1280" height="720"></canvas><div id="proj-hint">Esc exits full screen · F toggles full screen · double-click the picture</div></div>
    </div></body></html>`);
    doc.close();

    const canvas = doc.getElementById('proj-canvas') as HTMLCanvasElement | null;
    const nameEl = doc.getElementById('proj-name');
    const fsBtn = doc.getElementById('proj-fs') as HTMLButtonElement | null;
    const closeBtn = doc.getElementById('proj-close') as HTMLButtonElement | null;
    const hint = doc.getElementById('proj-hint') as HTMLDivElement | null;
    if (nameEl) nameEl.textContent = label;
    try { popup.document.title = `MODUS Projector · ${label}`; } catch { /* ignore */ }
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const getSource = (): HTMLCanvasElement | null => (source === 'preview' ? previewCanvasRef.current : canvasRef.current);
    let stopped = false;
    const draw = () => {
      if (stopped || popup.closed) return;
      const src = getSource();
      if (src && src.width > 0 && src.height > 0 && ctx) {
        if (canvas.width !== src.width || canvas.height !== src.height) {
          canvas.width = src.width;
          canvas.height = src.height;
        }
        try { ctx.drawImage(src, 0, 0, canvas.width, canvas.height); } catch { /* ignore a frame that is mid-resize */ }
      }
      try { popup.requestAnimationFrame(draw); } catch { /* popup is closing */ }
    };
    let hintTimer = 0;
    const showHint = (text: string) => {
      if (!hint) return;
      hint.textContent = text;
      hint.style.opacity = '1';
      try { popup.clearTimeout(hintTimer); } catch { /* ignore */ }
      hintTimer = popup.setTimeout(() => { try { hint.style.opacity = '0'; } catch { /* ignore */ } }, 4000);
    };
    const syncFs = () => { if (fsBtn) fsBtn.textContent = doc.fullscreenElement ? 'Exit full screen' : 'Full screen'; };
    const togglePopupFs = () => {
      if (doc.fullscreenElement) {
        try { const p = doc.exitFullscreen(); if (p && typeof p.catch === 'function') p.catch(() => {}); } catch { /* ignore */ }
        return;
      }
      const el: any = doc.documentElement;
      if (!el.requestFullscreen) { showHint('Full screen is not supported here. Use the window buttons to resize or close the projector.'); return; }
      try {
        const p = el.requestFullscreen();
        if (p && typeof p.catch === 'function') p.catch(() => showHint('Full screen was blocked. Click Full screen again.'));
      } catch { showHint('Full screen was blocked. Click Full screen again.'); }
    };
    const closePopup = () => {
      stopped = true;
      try { popup.close(); } catch { /* ignore */ }
    };
    fsBtn?.addEventListener('click', togglePopupFs);
    canvas.addEventListener('dblclick', togglePopupFs);
    closeBtn?.addEventListener('click', closePopup);
    doc.addEventListener('fullscreenchange', syncFs);
    doc.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (doc.fullscreenElement) return; // the browser leaves full screen; a second Esc closes the projector
        e.preventDefault();
        closePopup();
        return;
      }
      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        togglePopupFs();
      }
    });
    try { popup.focus(); } catch { /* ignore */ }
    draw();
  }

  function launchProjectorPopout() {
    const source: ProjectorSource = projectorSource === 'preview' && studioMode ? 'preview' : 'program';
    const existing = projectorPopupRef.current;
    if (existing && !existing.closed) {
      try { existing.focus(); } catch { /* ignore */ }
      setProjectorOpen(false);
      return;
    }
    const scr = projectorScreens.find((s) => s.id === projectorScreenId) || projectorScreens[0] || currentProjectorScreen();
    const availW = Math.max(640, scr.availWidth || scr.width || 1280);
    const availH = Math.max(480, scr.availHeight || scr.height || 720);
    let width = Math.min(1280, Math.round(availW * 0.72));
    let height = Math.round((width * 9) / 16) + 44;
    if (height > availH * 0.9) { height = Math.round(availH * 0.9); width = Math.round(((height - 44) * 16) / 9); }
    width = Math.max(420, width);
    height = Math.max(260, height);
    const left = Math.round(scr.availLeft + Math.max(0, (availW - width) / 2));
    const top = Math.round(scr.availTop + Math.max(0, (availH - height) / 2));
    const features = `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=no`;
    let popup: Window | null = null;
    try { popup = window.open('', 'modusProjector', features); } catch { popup = null; }
    if (!popup) {
      toast.error('The browser blocked the projector window. Allow pop-ups for this site, then try again.');
      return;
    }
    projectorPopupRef.current = popup;
    setProjectorPopoutOpen(true);
    setProjectorOpen(false);
    const sceneName = source === 'preview'
      ? (config.scenes.find((s) => s.id === (previewSceneId || config.activeSceneId))?.name || 'Scene')
      : (activeScene?.name || 'Scene');
    writeProjectorWindow(popup, source, `${source === 'preview' ? 'PREVIEW' : 'PROGRAM'} · ${sceneName}`);
    if (projectorFullscreen) {
      try {
        popup.focus();
        const el: any = popup.document.documentElement;
        const req = el.requestFullscreen?.();
        if (req && typeof req.catch === 'function') req.catch(() => { /* Press Full screen in the pop-out. */ });
      } catch { /* The pop-out stays a normal window; press Full screen inside it. */ }
    }
  }

  function closeProjectorPopout() {
    const w = projectorPopupRef.current;
    projectorPopupRef.current = null;
    setProjectorPopoutOpen(false);
    try { w?.close(); } catch { /* ignore */ }
  }

  // ---------- Pro controls: transitions and alignment ----------
  function changeTransitionType(value: ProTransitionType) {
    setTransitionType(value);
    // Keep the legacy cut/fade field in the saved config in sync.
    setConfig((c) => ({ ...c, transition: { ...c.transition, type: value === 'cut' ? 'cut' : 'fade' } }));
  }

  function alignSelected(kind: AlignKind) {
    if (!selectedSource || !canWrite) return;
    const { id, type, x, y, w, h } = selectedSource;
    const place = (nx: number, ny: number) => ({ x: norm(clamp(nx, -1, 1.5)), y: norm(clamp(ny, -1, 1.5)) });
    if (kind === 'centerBoth') { patchSource(id, place((1 - w) / 2, (1 - h) / 2)); return; }
    if (kind === 'fit' || kind === 'fill') {
      patchSource(id, { x: 0, y: 0, w: 1, h: 1, ...(type !== 'text' ? { fit: kind === 'fit' ? 'contain' : 'cover' } : {}) });
      return;
    }
    if (kind === 'left') patchSource(id, { x: 0 });
    else if (kind === 'center') patchSource(id, place((1 - w) / 2, y));
    else if (kind === 'right') patchSource(id, place(1 - w, y));
    else if (kind === 'top') patchSource(id, { y: 0 });
    else if (kind === 'middle') patchSource(id, place(x, (1 - h) / 2));
    else if (kind === 'bottom') patchSource(id, place(x, 1 - h));
  }

  actionsRef.current = { launch, stopStream, goToScene, transitionToPreview, triggerAlert: triggerAlertKind, toggleStudioMode, toggleMultiview };

  // ---------- Derived UI helpers ----------
  const disabledAll = activeConfig || busy;
  const activeInfo = streamInfo;
  const recentTop = recent.slice(0, 8);
  const mediaSourcesInScene = (activeScene?.sources || []).filter((s) => s.type === 'media');
  const hasDisplaySource = (activeScene?.sources || []).some((s) => s.type === 'display' && s.visible && captureLive[s.id]);
  const targetCountInModal = config.destinations.filter((d) => d.enabled !== false && d.url.trim()).length;
  const modalGoLiveCount = targetCountInModal + (destDraft.url.trim() && !config.destinations.some((d) => d.id === destDraft.id && d.enabled !== false) ? 1 : 0);
  const programDestinations = activeSession?.destinations || [];
  const connectedDestinations = programDestinations.filter((d) => d.status === 'live' || d.status === 'connecting').length;
  const previewScene = config.scenes.find((s) => s.id === (previewSceneId || config.activeSceneId)) || activeScene || editScene;

  function renderOverlayBoxes(scene: StreamScene | undefined) {
    return (scene?.sources || []).filter((s) => s.visible).map((src, idx) => {
      const selected = src.id === config.selectedSourceId;
      const missing = (src.type === 'display' || src.type === 'camera') && !captureLive[src.id];
      return (
        <div
          key={src.id}
          className={cx('st-box', selected && 'selected', src.locked && 'locked', missing && 'missing', sourceStatus[src.id]?.status === 'error' && 'errored')}
          style={{ left: `${src.x * 100}%`, top: `${src.y * 100}%`, width: `${src.w * 100}%`, height: `${src.h * 100}%`, zIndex: selected ? 900 : 500 - idx }}
          onPointerDown={(e) => startDrag(e, src, 'move')}
          onDoubleClick={() => { if ((src.type === 'display' || src.type === 'camera') && !captureLive[src.id]) void reconnectCapture(src); }}
          title={missing ? `${src.name} · capture not started` : src.name}
        >
          <span className="st-box-label">{missing ? `${src.name} · capture not started` : src.name}</span>
          {selected && !src.locked && (['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
            <span key={corner} className={`st-handle st-handle-${corner}`} onPointerDown={(e) => startDrag(e, src, 'resize', corner)} aria-hidden="true" />
          ))}
        </div>
      );
    });
  }

  const guidesOverlay = guidesOn ? (
    <div aria-hidden="true" data-testid="stream-guides" className="st-guides">
      <div className="st-guide st-guide-action" />
      <div className="st-guide st-guide-title" />
      <div className="st-guide-v" />
      <div className="st-guide-h" />
      <span className="st-guide-label st-guide-label-title">TITLE SAFE 80%</span>
      <span className="st-guide-label st-guide-label-action">ACTION SAFE 90%</span>
    </div>
  ) : null;

  function sourceAlert(src: StreamSource): string {
    if (sourceStatus[src.id]?.status === 'error') return sourceStatus[src.id].message || 'Source error';
    if ((src.type === 'display' || src.type === 'camera') && !captureLive[src.id]) return 'Capture is not started';
    return '';
  }

  // ---------- Dual interface helpers (OBS Studio Mode / Streamlabs Mode) ----------
  const activeChatSource = activeScene?.sources.find((s) => s.type === 'chat') || null;
  const sceneChatSource = editScene?.sources.find((s) => s.type === 'chat') || null;
  const goalSources = (editScene?.sources || []).filter((s) => s.type === 'goal');
  const countdownSources = (editScene?.sources || []).filter((s) => s.type === 'countdown');
  const alertSources = (editScene?.sources || []).filter((s) => s.type === 'alert');
  const leftZonePanels = panelsInZone(modeLayout, 'left');
  const rightZonePanels = panelsInZone(modeLayout, 'right');
  const bottomZonePanels = panelsInZone(modeLayout, 'bottom');
  const activeBottomPanel = bottomZonePanels.includes(modeLayout.bottomActive) ? modeLayout.bottomActive : (bottomZonePanels[0] || null);

  function updateLayout(updater: (layout: StudioModeLayout) => StudioModeLayout, mode: StreamingMode = uiRef.current.mode) {
    setUi((prev) => ({ ...prev, layouts: { ...prev.layouts, [mode]: updater(prev.layouts[mode]) } }));
  }

  function switchInterfaceMode(next: StreamingMode, opts?: { silent?: boolean }) {
    const cur = uiRef.current;
    if (cur.mode === next) return;
    setObsMenu(null);
    setShortcutRecording(false);
    // Studio Mode is an OBS-only preview workflow. Turn it off without touching Program,
    // and restore it when the user returns to OBS Studio Mode during the same session.
    if (next === 'streamlabs') {
      if (studioModeRef.current) {
        obsStudioSavedRef.current = true;
        setStudio(false);
      }
    } else if (obsStudioSavedRef.current) {
      obsStudioSavedRef.current = false;
      setStudio(true);
    }
    setUi((prev) => ({ ...prev, mode: next }));
    if (!opts?.silent) {
      toastRef.current.info(next === 'obs'
        ? 'OBS Studio Mode is on. Scenes, sources, audio and stream settings did not change.'
        : 'Streamlabs Mode is on. Scenes, sources, audio and stream settings did not change.');
    }
  }

  function resetCurrentLayout(mode: StreamingMode = uiRef.current.mode) {
    setUi((prev) => ({ ...prev, layouts: { ...prev.layouts, [mode]: defaultModeLayout(mode) } }));
    setLayoutMsg(`${mode === 'obs' ? 'OBS Studio' : 'Streamlabs'} layout reset to its default. Scenes and stream settings were not changed.`);
    toastRef.current.success(`${mode === 'obs' ? 'OBS Studio' : 'Streamlabs'} layout reset to default.`);
  }

  function dockPanel(id: StudioPanelId) {
    updateLayout((l) => ({
      ...l,
      hidden: l.hidden.filter((x) => x !== id),
      floating: l.floating.filter((x) => x !== id),
      bottomActive: (l.zones[id] || 'right') === 'bottom' ? id : l.bottomActive,
    }));
  }

  function floatPanel(id: StudioPanelId) {
    updateLayout((l) => {
      if (l.floating.includes(id)) return l;
      return {
        ...l,
        hidden: l.hidden.filter((x) => x !== id),
        floating: [...l.floating, id],
        floatingPos: { ...l.floatingPos, [id]: l.floatingPos[id] || defaultFloatRect(id, l.dockOrder.indexOf(id)) },
      };
    });
  }

  function togglePanelHidden(id: StudioPanelId) {
    updateLayout((l) => {
      if (l.hidden.includes(id)) {
        return {
          ...l,
          hidden: l.hidden.filter((x) => x !== id),
          bottomActive: (l.zones[id] || 'right') === 'bottom' ? id : l.bottomActive,
        };
      }
      return { ...l, hidden: [...l.hidden, id], floating: l.floating.filter((x) => x !== id) };
    });
  }

  /** Move a panel to the Left, Right or Bottom dock. This also shows it and docks it if it was hidden or floating. */
  function setPanelZone(id: StudioPanelId, zone: DockZone) {
    updateLayout((l) => ({
      ...l,
      zones: { ...l.zones, [id]: zone },
      hidden: l.hidden.filter((x) => x !== id),
      floating: l.floating.filter((x) => x !== id),
      bottomActive: zone === 'bottom' ? id : l.bottomActive,
    }));
  }

  function showAllPanels() {
    updateLayout((l) => ({ ...l, hidden: [] }));
  }

  /** Swap a panel with the previous/next visible panel in the same zone. */
  function movePanelWithinZone(id: StudioPanelId, delta: -1 | 1) {
    updateLayout((l) => {
      const zone = l.zones[id] || 'right';
      const visible = l.dockOrder.filter((x) => (l.zones[x] || 'right') === zone && !l.hidden.includes(x) && !l.floating.includes(x));
      const i = visible.indexOf(id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= visible.length) return l;
      const order = [...l.dockOrder];
      const a = order.indexOf(id);
      const b = order.indexOf(visible[j]);
      if (a < 0 || b < 0) return l;
      [order[a], order[b]] = [order[b], order[a]];
      return { ...l, dockOrder: order };
    });
  }

  /** Drag a panel before another panel. Dropping on a panel in another zone moves it to that zone. */
  function reorderPanelBefore(dragId: StudioPanelId, targetId: StudioPanelId) {
    if (dragId === targetId) return;
    updateLayout((l) => {
      const targetZone = l.zones[targetId] || 'right';
      const order = l.dockOrder.filter((x) => x !== dragId);
      const at = order.indexOf(targetId);
      if (at < 0) return l;
      order.splice(at, 0, dragId);
      return {
        ...l,
        dockOrder: order,
        zones: { ...l.zones, [dragId]: targetZone },
        hidden: l.hidden.filter((x) => x !== dragId),
        floating: l.floating.filter((x) => x !== dragId),
        bottomActive: targetZone === 'bottom' ? dragId : l.bottomActive,
      };
    });
  }

  function startFloatDrag(e: ReactPointerEvent, id: StudioPanelId) {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const mode = uiRef.current.mode;
    const l = uiRef.current.layouts[mode];
    const rect = l.floatingPos[id] || defaultFloatRect(id, l.dockOrder.indexOf(id));
    const px = e.clientX;
    const py = e.clientY;
    floatDragRef.current = { id, mode, px, py, x: rect.x, y: rect.y };
    const move = (ev: PointerEvent) => {
      const d = floatDragRef.current;
      if (!d) return;
      const nx = Math.round(Math.max(-rect.w + 120, Math.min(window.innerWidth - 100, d.x + ev.clientX - d.px)));
      const ny = Math.round(Math.max(0, Math.min(window.innerHeight - 48, d.y + ev.clientY - d.py)));
      updateLayout((cur) => ({ ...cur, floatingPos: { ...cur.floatingPos, [d.id]: { ...rect, x: nx, y: ny } } }), d.mode);
    };
    const up = () => {
      floatDragRef.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function startSplitDrag(e: ReactPointerEvent, kind: 'dock' | 'right') {
    if (e.button !== 0) return;
    e.preventDefault();
    const mode = uiRef.current.mode;
    const l = uiRef.current.layouts[mode];
    const start = kind === 'dock' ? e.clientY : e.clientX;
    const value = kind === 'dock' ? l.dockHeight : l.rightWidth;
    splitDragRef.current = { kind, mode, start, value };
    const move = (ev: PointerEvent) => {
      const d = splitDragRef.current;
      if (!d) return;
      if (d.kind === 'dock') {
        // The splitter sits on the top edge of the bottom dock: drag up to make the dock taller.
        const next = Math.round(clamp(d.value - (ev.clientY - d.start), 170, 480));
        updateLayout((cur) => ({ ...cur, dockHeight: next }), d.mode);
      } else {
        const next = Math.round(clamp(d.value - (ev.clientX - d.start), 280, 540));
        updateLayout((cur) => ({ ...cur, rightWidth: next }), d.mode);
      }
    };
    const up = () => {
      splitDragRef.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function saveCurrentLayout() {
    const cur = uiRef.current;
    const mode = cur.mode;
    const name = (layoutName.trim() || `${mode === 'obs' ? 'OBS Studio' : 'Streamlabs'} layout ${cur.savedLayouts.filter((s) => s.mode === mode).length + 1}`).slice(0, 48);
    const entry: SavedStudioLayout = {
      id: newUiId('lay'),
      name,
      mode,
      layout: JSON.parse(JSON.stringify(cur.layouts[mode])) as StudioModeLayout,
      savedAt: Date.now(),
    };
    setUi((prev) => ({ ...prev, savedLayouts: [entry, ...prev.savedLayouts] }));
    setLayoutName('');
    setLayoutMsg(`Saved workspace layout "${name}" for ${mode === 'obs' ? 'OBS Studio Mode' : 'Streamlabs Mode'}.`);
    toastRef.current.success(`Saved workspace layout "${name}".`);
  }

  function applySavedLayout(entry: SavedStudioLayout) {
    const cur = uiRef.current;
    if (cur.mode !== entry.mode) switchInterfaceMode(entry.mode, { silent: true });
    setUi((prev) => ({ ...prev, mode: entry.mode, layouts: { ...prev.layouts, [entry.mode]: JSON.parse(JSON.stringify(entry.layout)) as StudioModeLayout } }));
    toastRef.current.success(`Applied workspace layout "${entry.name}" in ${entry.mode === 'obs' ? 'OBS Studio Mode' : 'Streamlabs Mode'}.`);
  }

  function deleteSavedLayout(id: string) {
    setUi((prev) => ({ ...prev, savedLayouts: prev.savedLayouts.filter((s) => s.id !== id) }));
  }

  function exportWorkspaceLayouts() {
    try {
      const blob = new Blob([serializeWorkspaceLayouts(uiRef.current)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'modus-broadcast-workspace-layouts.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setLayoutMsg('Exported workspace layouts to modus-broadcast-workspace-layouts.json. Scenes, sources and stream keys are not in this file.');
    } catch {
      toastRef.current.error('Could not export workspace layouts.');
    }
  }

  async function importWorkspaceLayoutsFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    const parsed = parseWorkspaceLayoutsFile(text);
    if ('error' in parsed) {
      setLayoutMsg(parsed.error);
      toastRef.current.error(parsed.error);
      return;
    }
    const incomingCount = parsed.savedLayouts.filter((sl) => !uiRef.current.savedLayouts.some((x) => x.id === sl.id || (x.name === sl.name && x.mode === sl.mode))).length;
    setUi((prev) => {
      const incoming = parsed.savedLayouts.filter((sl) => !prev.savedLayouts.some((x) => x.id === sl.id || (x.name === sl.name && x.mode === sl.mode)));
      return { ...prev, layouts: parsed.currentLayouts, savedLayouts: [...incoming, ...prev.savedLayouts] };
    });
    setLayoutMsg(`Imported workspace layouts for OBS Studio Mode and Streamlabs Mode. Added ${incomingCount} new saved layout(s). Scenes, sources and stream keys did not change.`);
    toastRef.current.success('Imported workspace layouts. Stream settings did not change.');
  }

  function toggleBlockedUser(name: string) {
    const clean = name.trim().slice(0, 24);
    if (!clean) return;
    updateLayout((l) => ({
      ...l,
      blockedChatUsers: l.blockedChatUsers.some((u) => u.toLowerCase() === clean.toLowerCase())
        ? l.blockedChatUsers.filter((u) => u.toLowerCase() !== clean.toLowerCase())
        : [...l.blockedChatUsers, clean].slice(0, 30),
    }), 'streamlabs');
  }

  function sendChatMessage(sourceId: string) {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    const text = chatText.trim().slice(0, 200);
    const user = (chatUser.trim() || 'Streamer').slice(0, 24);
    if (!text) return;
    const l = uiRef.current.layouts.streamlabs;
    if (l.blockedChatUsers.some((u) => u.toLowerCase() === user.toLowerCase())) {
      toast.info(`${user} is blocked in local chat moderation. Unblock the user to send messages.`);
      return;
    }
    const accent = /^#[0-9a-f]{6}$/i.test(l.accent) ? l.accent : '#2fe0b4';
    const now = Date.now();
    const msg = { id: newUiId('msg'), user, text, accent, at: now };
    const next: { id: string; user: string; text: string; accent: string; at: number }[] = [msg];
    if (l.chatBot && text.startsWith('!')) {
      const cmd = text.toLowerCase();
      const reply = cmd === '!commands' ? 'Local commands: !hello, !goal, !commands'
        : cmd === '!hello' ? `Hello ${user}! MODUS local chat bot is on.`
          : cmd.startsWith('!goal') ? 'Update the Goal Bar in Creator → Alerts or from the goal source properties.'
            : 'MODUS local chat bot: try !hello or !commands.';
      next.push({ id: newUiId('msg'), user: 'MODUS Bot', text: reply, accent: '#ff6671', at: now + 1 });
    }
    setConfig((cur) => ({
      ...cur,
      scenes: cur.scenes.map((sc) => sc.sources.some((s) => s.id === sourceId)
        ? { ...sc, sources: sc.sources.map((s) => s.id === sourceId ? { ...s, chatMessages: [...(s.chatMessages || []), ...next].slice(-30) } : s) }
        : sc),
    }));
    setChatText('');
  }

  function deleteChatMessage(sourceId: string, messageId: string) {
    if (!canWrite) return;
    patchSource(sourceId, { chatMessages: ((sceneChatSource?.id === sourceId ? sceneChatSource?.chatMessages : activeChatSource?.chatMessages) || []).filter((m) => m.id !== messageId) });
  }

  function clearChatMessages(sourceId: string) {
    if (!canWrite) return;
    patchSource(sourceId, { chatMessages: [] });
  }

  function scrollToPanel(id: StudioPanelId) {
    const host = document.querySelector(`[data-panel="${id}"]`) as HTMLElement | null;
    host?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function railAction(action: string) {
    setSlRailActive(action);
    if (action === 'scenes') scrollToPanel('scenes');
    else if (action === 'sources') scrollToPanel('sources');
    else if (action === 'mixer') scrollToPanel('mixer');
    else if (action === 'alerts') { updateLayout((l) => ({ ...l, creatorTab: 'alerts', hidden: l.hidden.filter((x) => x !== 'widgets') }), 'streamlabs'); }
    else if (action === 'activity') updateLayout((l) => ({ ...l, creatorTab: 'activity' }), 'streamlabs');
    else if (action === 'chat') updateLayout((l) => ({ ...l, creatorTab: 'chat' }), 'streamlabs');
    else if (action === 'health') updateLayout((l) => ({ ...l, creatorTab: 'health' }), 'streamlabs');
    else if (action === 'dashboard') updateLayout((l) => ({ ...l, creatorTab: 'dashboard' }), 'streamlabs');
    else if (action === 'settings') { setSettingsTab('workspace'); setSettingsOpen(true); }
    else if (action === 'obs') switchInterfaceMode('obs');
  }

  function modeSelector(compact = false) {
    return (
      <div className={cx('st-mode-switch', compact && 'is-compact')} role="group" aria-label="Interface mode" data-testid="interface-selector">
        <button type="button" className={cx('st-mode-btn', interfaceMode === 'obs' && 'active')} aria-pressed={interfaceMode === 'obs'} onClick={() => switchInterfaceMode('obs')} title="OBS Studio Mode layout: menu bar, preview on top, docked panels below and a status bar">
          <Columns2 size={13} /><span>OBS Studio Mode</span>
        </button>
        <button type="button" className={cx('st-mode-btn', interfaceMode === 'streamlabs' && 'active')} aria-pressed={interfaceMode === 'streamlabs'} onClick={() => switchInterfaceMode('streamlabs')} title="Streamlabs Mode layout: icon rail, top toolbar, activity feed, creator dashboard and chat">
          <Sparkles size={13} /><span>Streamlabs Mode</span>
        </button>
      </div>
    );
  }

  function dockHost(id: StudioPanelId, content: ReactNode) {
    const l = modeLayout;
    const floating = l.floating.includes(id);
    const hidden = l.hidden.includes(id);
    const zone = l.zones[id] || 'right';
    const idx = l.dockOrder.indexOf(id);
    const primary = PRIMARY_DOCKS[interfaceMode].includes(id);
    const rect = l.floatingPos[id] || defaultFloatRect(id, idx);
    let style: CSSProperties;
    if (floating) {
      style = { left: rect.x, top: rect.y, width: rect.w, height: rect.h, order: 50 + idx };
    } else if (zone === 'left' || zone === 'right') {
      // Stack visible panels in each side column inside the frame. Every panel keeps its header and scrolls inside.
      const list = zone === 'left' ? leftZonePanels : rightZonePanels;
      const pos = Math.max(0, list.indexOf(id));
      const count = Math.max(1, list.length);
      style = { top: `${(pos / count) * 100}%`, height: `${100 / count}%`, order: 10 + (idx < 0 ? 50 : idx) };
    } else {
      style = { order: 10 + (idx < 0 ? 50 : idx) };
    }
    const bottomActive = zone === 'bottom' && !hidden && !floating && id === activeBottomPanel;
    return (
      <div
        key={id}
        className={cx('st-dock-host', `st-host-${id}`, primary && 'is-primary-dock', hidden && 'is-hidden', floating && 'is-floating', bottomActive && 'is-bottom-active')}
        data-panel={id}
        data-zone={floating ? 'floating' : zone}
        data-testid={`dock-${id}`}
        style={style}
      >
        {floating && (
          <div className="st-float-bar" onPointerDown={(e) => startFloatDrag(e, id)} title="Drag to move this floating panel">
            <GripVertical size={13} /><span>{PANEL_TITLES[id]} · floating</span>
            <button type="button" onClick={() => dockPanel(id)} title="Dock this panel back into the layout"><PanelLeftClose size={12} />Dock</button>
          </div>
        )}
        {content}
      </div>
    );
  }

  function updateGoal(sourceId: string, patch: Partial<StreamSource>) {
    if (!canWrite) return;
    patchSource(sourceId, patch);
  }

  const pageStyle = {
    '--st-preview-w': `${modeLayout.previewPct}%`,
    '--st-dock-h': `${modeLayout.dockHeight}px`,
    '--st-right-w': `${modeLayout.rightWidth}px`,
    '--sl-accent': modeLayout.accent,
  } as CSSProperties;

  useEffect(() => { saveStudioUi(ui); }, [ui]);

  // Configurable keyboard shortcut: switch interface mode without stopping the stream.
  useEffect(() => {
    if (shortcutRecording) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || isEditableTarget(e.target) || modalOpenRef.current) return;
      if (!matchesShortcut(e, ui.modeShortcut)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      switchInterfaceMode(uiRef.current.mode === 'obs' ? 'streamlabs' : 'obs');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui.modeShortcut, shortcutRecording]);

  useEffect(() => {
    if (!shortcutRecording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') { setShortcutRecording(false); return; }
      const combo = shortcutFromKeyboardEvent(e);
      if (!combo) return;
      setUi((prev) => ({ ...prev, modeShortcut: combo }));
      setShortcutRecording(false);
      toastRef.current.success(`Interface switch shortcut set to ${shortcutLabel(combo)}.`);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [shortcutRecording]);

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      className={cx('page streaming-page', `mode-${interfaceMode}`, modeLayout.railCollapsed && 'st-rail-collapsed', modeLayout.rightCollapsed && 'st-right-collapsed', appFullscreen && 'is-app-fullscreen', layoutOpen && 'is-layout-open')}
      style={pageStyle}
      data-interface-mode={interfaceMode}
    >
      <PageHeader
        eyebrow="PRODUCE · MODUS BROADCAST STUDIO"
        title="MODUS Broadcast Studio"
        icon={<Radio size={20} />}
        subtitle="A broadcast production workspace with OBS-style scenes, sources, Studio Mode and Multiview, Streamlabs-style widgets, real audio filters and mixer, local recording, OBS scene collection import and multistreaming to six RTMP targets from one FFmpeg encode. Record the same program to your Asset Library."
        actions={
          <>
            {modeSelector()}
            <div className={cx('st-status-pill', activeSession && 'on-air')} data-testid="stream-status">
              {activeSession ? <span className="st-live-dot" /> : <span className="st-idle-dot" />}
              <span>{activeSession ? (activeSession.live && activeSession.record ? 'Live + rec' : activeSession.live ? 'Live' : 'Recording') : 'Offline'}</span>
              {activeSession && <span className="st-pill-time">{formatClock(elapsedSec)}</span>}
            </div>
            {activeSession ? (
              <button type="button" className="btn btn-danger" onClick={() => void stopStream()} disabled={busy}>
                {busy ? <Spinner size={14} /> : <Square size={13} fill="currentColor" />}{busy ? 'Stopping…' : 'Stop'}
              </button>
            ) : (
              <>
                <button type="button" className="btn" onClick={() => void launch({ live: false, record: true })} disabled={!canWrite || busy || !engineReady} title="Record the program to the Asset Library without going live">
                  <Circle size={13} fill="currentColor" />Record
                </button>
                <button type="button" className="btn btn-primary" onClick={openGoLive} disabled={!canWrite || busy || !engineReady || !activeInfo?.ready} title={activeInfo && !activeInfo.ready ? (activeInfo.error || 'FFmpeg live encoder is not ready') : 'Choose multistream targets and go live'}>
                  <Radio size={15} />Go Live
                </button>
              </>
            )}
          </>
        }
      />

      <input
        ref={collectionInputRef}
        type="file"
        accept=".json,application/json"
        className="st-hidden-file"
        onChange={(e) => { const f = e.target.files?.[0]; e.currentTarget.value = ''; void onCollectionFile(f); }}
        aria-label="Import OBS or MODUS scene collection file"
      />
      <input
        ref={layoutFileRef}
        type="file"
        accept=".json,application/json"
        className="st-hidden-file"
        onChange={(e) => { const f = e.target.files?.[0]; e.currentTarget.value = ''; void importWorkspaceLayoutsFile(f); }}
        aria-label="Import MODUS workspace layouts file"
      />

      {obsMenu && <div className="st-menu-scrim" onClick={() => setObsMenu(null)} aria-hidden="true" />}
      <div className="st-obsbar" data-testid="obs-bar">
        <div className="st-obsbar-brand"><RadioTower size={14} /><span>MODUS BROADCAST STUDIO</span></div>
        <nav className="st-menubar" aria-label="Studio menus">
          <div className="st-menu-wrap">
            <button type="button" className={cx('st-menubar-btn', obsMenu === 'file' && 'open')} onClick={() => setObsMenu((m) => m === 'file' ? null : 'file')} aria-expanded={obsMenu === 'file'}>File</button>
            {obsMenu === 'file' && (
              <div className="st-menu" role="menu">
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { setTemplateOpen(true); setObsMenu(null); }}><LayoutTemplate size={13} />New from template…</button>
                <div className="st-menu-sep" />
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { exportCollection(); setObsMenu(null); }}><FileJson size={13} />Export scene collection (.json)</button>
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { setObsMenu(null); collectionInputRef.current?.click(); }}><FolderOpen size={13} />Import OBS / MODUS scene collection…</button>
                <div className="st-menu-sep" />
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { saveStreamingConfig(config); setObsMenu(null); toast.success('Broadcast Studio saved in this browser.'); }}><Check size={13} />Save studio now</button>
                <div className="st-menu-note">Exports include scenes, sources, filters and transitions. Stream keys and destinations are never exported. OBS import opens a review before it replaces your scenes and never changes OBS or Streamlabs files.</div>
              </div>
            )}
          </div>
          <div className="st-menu-wrap">
            <button type="button" className={cx('st-menubar-btn', obsMenu === 'edit' && 'open')} onClick={() => setObsMenu((m) => m === 'edit' ? null : 'edit')} aria-expanded={obsMenu === 'edit'}>Edit</button>
            {obsMenu === 'edit' && (
              <div className="st-menu" role="menu">
                <button type="button" className="st-menu-item" role="menuitem" disabled={!canWrite} onClick={() => { duplicateScene(); setObsMenu(null); }}><Copy size={13} />Duplicate current scene</button>
                <button type="button" className="st-menu-item" role="menuitem" disabled={!canWrite || !selectedSource} onClick={() => { if (selectedSource) duplicateSource(selectedSource); setObsMenu(null); }}><Copy size={13} />Duplicate selected source</button>
                <button type="button" className="st-menu-item" role="menuitem" disabled={!canWrite || !selectedSource} onClick={() => { if (selectedSource) removeSource(selectedSource.id); setObsMenu(null); }}><Trash2 size={13} />Delete selected source</button>
                <div className="st-menu-sep" />
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { setObsMenu(null); setSettingsTab('workspace'); setSettingsOpen(true); }}><SettingsIcon size={13} />Layout and docks…</button>
                <div className="st-menu-note">Edits change the shared scenes and sources used by both OBS Studio Mode and Streamlabs Mode.</div>
              </div>
            )}
          </div>
          <div className="st-menu-wrap">
            <button type="button" className={cx('st-menubar-btn', obsMenu === 'view' && 'open')} onClick={() => setObsMenu((m) => m === 'view' ? null : 'view')} aria-expanded={obsMenu === 'view'}>View</button>
            {obsMenu === 'view' && (
              <div className="st-menu" role="menu">
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { setObsMenu(null); switchInterfaceMode('streamlabs'); }}><Sparkles size={13} />Switch to Streamlabs Mode <kbd>{shortcutLabel(ui.modeShortcut)}</kbd></button>
                <div className="st-menu-sep" />
                <button type="button" className="st-menu-item" role="menuitemcheckbox" aria-checked={studioMode} onClick={() => { toggleStudioMode(); setObsMenu(null); }}><span className="st-menu-check">{studioMode && <Check size={12} />}</span>Studio Mode <kbd>O</kbd></button>
                <button type="button" className="st-menu-item" role="menuitemcheckbox" aria-checked={multiviewOpen} onClick={() => { toggleMultiview(); setObsMenu(null); }}><span className="st-menu-check">{multiviewOpen && <Check size={12} />}</span>Multiview <kbd>V</kbd></button>
                <button type="button" className="st-menu-item" role="menuitemcheckbox" aria-checked={guidesOn} onClick={() => { setGuidesOn((v) => !v); setObsMenu(null); }}><span className="st-menu-check">{guidesOn && <Check size={12} />}</span>Safe area guides</button>
                <button type="button" className="st-menu-item" role="menuitemcheckbox" aria-checked={snapGrid} onClick={() => { setSnapGrid((v) => !v); setObsMenu(null); }}><span className="st-menu-check">{snapGrid && <Check size={12} />}</span>Snap to 5% grid</button>
                <div className="st-menu-sep" />
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { setLayoutOpen(true); setObsMenu(null); }}><LayoutGrid size={13} />Panel layout editor… <kbd>L</kbd></button>
                <button type="button" className="st-menu-item" role="menuitemcheckbox" aria-checked={appFullscreen} onClick={() => { void toggleAppFullscreen(); setObsMenu(null); }}><span className="st-menu-check">{appFullscreen && <Check size={12} />}</span>{appFullscreen ? 'Exit full screen application' : 'Full screen application'} <kbd>F</kbd></button>
                <div className="st-menu-sep" />
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { void toggleProjector(); setObsMenu(null); }}>{fullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}{fullscreen ? 'Exit fullscreen projector' : 'Projector… (screen select / pop-out)'}</button>
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { setObsMenu(null); setSettingsTab('workspace'); setSettingsOpen(true); }}><SettingsIcon size={13} />Settings · Workspace…</button>
              </div>
            )}
          </div>
          <div className="st-menu-wrap">
            <button type="button" className={cx('st-menubar-btn', obsMenu === 'docks' && 'open')} onClick={() => setObsMenu((m) => m === 'docks' ? null : 'docks')} aria-expanded={obsMenu === 'docks'}>Docks</button>
            {obsMenu === 'docks' && (
              <div className="st-menu st-docks-menu" role="menu">
                <div className="st-menu-note">Show, hide, float or dock panels. Open Panel layout to drag panels between Left, Right and Bottom.</div>
                {STUDIO_PANELS.map((p) => {
                  const hidden = modeLayout.hidden.includes(p.id);
                  const floating = modeLayout.floating.includes(p.id);
                  return (
                    <div key={p.id} className="st-dock-menu-row">
                      <button type="button" className="st-menu-item" role="menuitemcheckbox" aria-checked={!hidden} onClick={() => togglePanelHidden(p.id)}>
                        <span className="st-menu-check">{!hidden && <Check size={12} />}</span><span className="grow">{p.label}</span>
                      </button>
                      <button type="button" className={cx('st-dock-mini', floating && 'on')} onClick={() => (floating ? dockPanel(p.id) : floatPanel(p.id))} title={floating ? `Dock ${p.label}` : `Float ${p.label}`}>{floating ? 'Dock' : 'Float'}</button>
                    </div>
                  );
                })}
                <div className="st-menu-sep" />
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { setObsMenu(null); setLayoutOpen(true); }}><LayoutGrid size={13} />Panel layout editor… <kbd>L</kbd></button>
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { setObsMenu(null); setSettingsTab('workspace'); setSettingsOpen(true); }}><SettingsIcon size={13} />Layouts, dock order and import / export…</button>
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { resetCurrentLayout('obs'); setObsMenu(null); }}><RotateCcw size={13} />Reset OBS Studio layout</button>
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { setObsMenu(null); updateLayout((l) => ({ ...l, rightCollapsed: !l.rightCollapsed })); }}><Columns2 size={13} />{modeLayout.rightCollapsed ? 'Show extra docks' : 'Collapse extra docks'}</button>
              </div>
            )}
          </div>
          <div className="st-menu-wrap">
            <button type="button" className={cx('st-menubar-btn', obsMenu === 'profile' && 'open')} onClick={() => setObsMenu((m) => m === 'profile' ? null : 'profile')} aria-expanded={obsMenu === 'profile'}>Profile</button>
            {obsMenu === 'profile' && (
              <div className="st-menu" role="menu">
                {OBS_PROFILES.map((p) => (
                  <button key={p.id} type="button" className="st-menu-item" role="menuitemradio" aria-checked={activeProfileLabel === p.label} onClick={() => { applyProfile(p); setObsMenu(null); }}>
                    <span className="st-menu-check">{activeProfileLabel === p.label && <Check size={12} />}</span>{p.label}
                  </button>
                ))}
                <div className="st-menu-note">Profiles set resolution, frame rate, bitrate, x264 speed and keyframe interval. Current: {activeProfileLabel}.</div>
              </div>
            )}
          </div>
          <div className="st-menu-wrap">
            <button type="button" className={cx('st-menubar-btn', obsMenu === 'collection' && 'open')} onClick={() => setObsMenu((m) => m === 'collection' ? null : 'collection')} aria-expanded={obsMenu === 'collection'}>Scene Collection</button>
            {obsMenu === 'collection' && (
              <div className="st-menu" role="menu">
                <div className="st-menu-note">Current scene collection · {config.scenes.length} scene{config.scenes.length === 1 ? '' : 's'}. Shared by both interfaces.</div>
                {config.scenes.map((sc, i) => (
                  <button key={sc.id} type="button" className="st-menu-item" role="menuitemradio" aria-checked={config.activeSceneId === sc.id} onClick={() => { goToScene(sc.id, false); setObsMenu(null); }}>
                    <span className="st-menu-check">{config.activeSceneId === sc.id && <Check size={12} />}</span>{i + 1}. {sc.name}{activeSession && config.activeSceneId === sc.id ? ' · LIVE' : ''}
                  </button>
                ))}
                <div className="st-menu-sep" />
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { setTemplateOpen(true); setObsMenu(null); }}><LayoutTemplate size={13} />New from template…</button>
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { exportCollection(); setObsMenu(null); }}><FileJson size={13} />Export scene collection (.json)</button>
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { setObsMenu(null); collectionInputRef.current?.click(); }}><FolderOpen size={13} />Import OBS / MODUS collection…</button>
              </div>
            )}
          </div>
          <div className="st-menu-wrap">
            <button type="button" className={cx('st-menubar-btn', obsMenu === 'tools' && 'open')} onClick={() => setObsMenu((m) => m === 'tools' ? null : 'tools')} aria-expanded={obsMenu === 'tools'}>Tools</button>
            {obsMenu === 'tools' && (
              <div className="st-menu" role="menu">
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { setPluginsOpen(true); setObsMenu(null); }}><Puzzle size={13} />MODUS Plugin Manager…</button>
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { openGoLive(); setObsMenu(null); }}><RadioTower size={13} />Multistream targets…</button>
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { triggerAlertKind('follow'); setObsMenu(null); }}><Sparkles size={13} />Test Follow alert</button>
                <div className="st-menu-sep" />
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { triggerAlertKind('member'); setObsMenu(null); }}><Sparkles size={13} />Test Membership alert</button>
                <div className="st-menu-sep" />
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { setShortcutsOpen(true); setObsMenu(null); }}><Keyboard size={13} />Keyboard shortcuts… <kbd>?</kbd></button>
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { setSettingsTab('interface'); setSettingsOpen(true); setObsMenu(null); }}><SettingsIcon size={13} />Settings · Interface and workspace…</button>
              </div>
            )}
          </div>
          <div className="st-menu-wrap">
            <button type="button" className={cx('st-menubar-btn', obsMenu === 'help' && 'open')} onClick={() => setObsMenu((m) => m === 'help' ? null : 'help')} aria-expanded={obsMenu === 'help'}>Help</button>
            {obsMenu === 'help' && (
              <div className="st-menu" role="menu">
                <Link className="st-menu-item" role="menuitem" to="/guides" onClick={() => setObsMenu(null)}><CircleDot size={13} />How-to guides</Link>
                <button type="button" className="st-menu-item" role="menuitem" onClick={() => { setPluginsOpen(true); setObsMenu(null); }}><Puzzle size={13} />What works and what needs another app…</button>
                <div className="st-menu-note">MODUS Broadcast Studio is an original workspace, not libobs or Streamlabs code. Native OBS binaries, VST3 plugins and platform chat are not loaded here. The Plugin Manager shows what is on this PC without running it.</div>
              </div>
            )}
          </div>
        </nav>
        <div className="st-obsbar-right">
          {modeSelector(true)}
          <button type="button" className={cx('st-obs-toggle', layoutOpen && 'on')} onClick={() => setLayoutOpen((v) => !v)} title="Panel layout: pick, move and rearrange panels (hotkey L)" aria-pressed={layoutOpen} data-testid="open-layout"><LayoutGrid size={12} />Layout</button>
          <button type="button" className={cx('st-obs-toggle', appFullscreen && 'on')} onClick={() => void toggleAppFullscreen()} title={appFullscreen ? 'Leave full screen application (hotkey F)' : 'Full screen application (hotkey F)'} aria-pressed={appFullscreen} data-testid="app-fullscreen">{appFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}{appFullscreen ? 'Exit full screen' : 'Full screen'}</button>
          {!inAppWindow && (
            <button type="button" className="st-obs-toggle" onClick={popOutStudio} title="Open Streaming Studio in its own independent window" data-testid="popout-broadcast"><ExternalLink size={12} />Pop out</button>
          )}
          <button type="button" className="st-obs-toggle" onClick={() => { setSettingsTab('interface'); setSettingsOpen(true); }} title="Settings: interface mode, workspace layouts and shortcut"><SettingsIcon size={12} />Settings</button>
          <button type="button" className={cx('st-obs-toggle', studioMode && 'on')} onClick={toggleStudioMode} title="Studio Mode: preview the next scene, then take it to Program (hotkey O)" aria-pressed={studioMode}><Columns2 size={13} />Studio Mode</button>
          <button type="button" className={cx('st-obs-toggle', multiviewOpen && 'on')} onClick={toggleMultiview} title="Multiview grid of every scene (hotkey V)" aria-pressed={multiviewOpen}><LayoutGrid size={13} />Multiview</button>
          <button type="button" className={cx('st-obs-toggle', (fullscreen || projectorPopoutOpen) && 'on')} onClick={() => void toggleProjector()} title="Project the canvas: choose Program or Preview, pick a screen and open a pop-out window, or use full screen in this window">{fullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}{fullscreen ? 'Exit' : projectorPopoutOpen ? 'Projector on' : 'Projector'}</button>
        </div>
      </div>

      {!canWrite && <InfoNote tone="amber">Your role has read-only access. You can view the studio, but recording and streaming are disabled.</InfoNote>}

      {/* Streamlabs Mode chrome: icon rail + top toolbar. Hidden by CSS in OBS Studio Mode. */}
      <aside className="sl-rail" aria-label="Streamlabs Mode navigation" data-testid="sl-rail">
        <div className="sl-rail-head">
          <button type="button" className="sl-rail-btn sl-rail-logo" onClick={() => railAction('dashboard')} title="MODUS Creator Dashboard" aria-label="MODUS Creator Dashboard"><RadioTower size={17} /></button>
          <button type="button" className="sl-rail-btn" onClick={() => updateLayout((l) => ({ ...l, railCollapsed: !l.railCollapsed }))} title={modeLayout.railCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-label={modeLayout.railCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {modeLayout.railCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>
        <div className="sl-rail-group">
          {([
            ['preview', LayoutGrid, 'Live preview'],
            ['scenes', Layers, 'Scenes'],
            ['sources', SlidersHorizontal, 'Sources'],
            ['mixer', Volume2, 'Audio mixer'],
          ] as [string, typeof LayoutGrid, string][]).map(([id, Icon, label]) => (
            <button key={id} type="button" className={cx('sl-rail-btn', slRailActive === id && 'active')} onClick={() => { setSlRailActive(id); if (id === 'preview') window.scrollTo({ top: 0, behavior: 'smooth' }); else railAction(id); }} title={label} aria-label={label}><Icon size={17} /></button>
          ))}
        </div>
        <div className="sl-rail-sep" />
        <div className="sl-rail-group">
          {([
            ['alerts', Sparkles, 'Alerts and widgets'],
            ['activity', Activity, 'Activity feed'],
            ['chat', MessageSquare, 'Chat and moderation'],
            ['health', Gauge, 'Stream health and multistream'],
          ] as [string, typeof Sparkles, string][]).map(([id, Icon, label]) => (
            <button key={id} type="button" className={cx('sl-rail-btn', modeLayout.creatorTab === id && 'active')} onClick={() => railAction(id)} title={label} aria-label={label}><Icon size={17} /></button>
          ))}
        </div>
        <div className="sl-rail-bottom">
          {modeLayout.railCollapsed && (
            <button type="button" className="sl-rail-btn" onClick={() => railAction('dashboard')} title="Creator dashboard" aria-label="Creator dashboard"><Paintbrush size={16} /></button>
          )}
          <button type="button" className={cx('sl-rail-btn', layoutOpen && 'active')} onClick={() => setLayoutOpen((v) => !v)} title="Panel layout: pick and rearrange panels (L)" aria-label="Panel layout"><LayoutGrid size={17} /></button>
          <button type="button" className={cx('sl-rail-btn', appFullscreen && 'active')} onClick={() => void toggleAppFullscreen()} title={appFullscreen ? 'Exit full screen (F)' : 'Full screen (F)'} aria-label="Full screen">{appFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button>
          <button type="button" className="sl-rail-btn" onClick={() => railAction('settings')} title="Settings and workspace layouts" aria-label="Settings and workspace layouts"><SettingsIcon size={17} /></button>
          <button type="button" className="sl-rail-btn sl-rail-mode" onClick={() => switchInterfaceMode('obs')} title="Switch to OBS Studio Mode" aria-label="Switch to OBS Studio Mode"><Columns2 size={16} /><span>OBS</span></button>
        </div>
      </aside>

      <div className="sl-topbar" data-testid="sl-topbar">
        <div className="sl-topbar-brand">
          <RadioTower size={16} />
          <strong>MODUS</strong><span className="sl-topbar-sub">Creator Studio</span>
        </div>
        {modeSelector(true)}
        <div className="sl-topbar-scene">
          <span className="sl-topbar-scene-dot" />
          <select className="sl-scene-select" aria-label="Active scene" value={config.activeSceneId} onChange={(e) => goToScene(e.target.value, false)} disabled={!canWrite} title="Switch the live scene">
            {config.scenes.map((sc) => <option key={sc.id} value={sc.id}>{sc.name}</option>)}
          </select>
        </div>
        <div className="sl-topbar-right">
          {modeLayout.rightCollapsed && (
            <button type="button" className="sl-top-btn" onClick={() => updateLayout((l) => ({ ...l, rightCollapsed: false }))} title="Show creator sidebar" aria-label="Show creator sidebar"><PanelLeftOpen size={16} /></button>
          )}
          {!inAppWindow && (
            <button type="button" className="sl-top-btn" onClick={popOutStudio} title="Open Streaming Studio in its own independent window" aria-label="Pop out Streaming Studio in a new window" data-testid="popout-broadcast-sl"><ExternalLink size={16} /></button>
          )}
          <button type="button" className={cx('sl-top-btn', layoutOpen && 'active')} onClick={() => setLayoutOpen((v) => !v)} title="Panel layout: pick and rearrange panels (L)" aria-label="Panel layout" data-testid="open-layout-sl"><LayoutGrid size={16} /></button>
          <button type="button" className={cx('sl-top-btn', appFullscreen && 'active')} onClick={() => void toggleAppFullscreen()} title={appFullscreen ? 'Exit full screen (F)' : 'Full screen (F)'} aria-label="Full screen" data-testid="app-fullscreen-sl">{appFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
          <button type="button" className={cx('sl-top-btn', settingsOpen && 'active')} onClick={() => { setSettingsTab('interface'); setSettingsOpen(true); }} title="Settings: interface, workspace layout and shortcuts" aria-label="Settings"><SettingsIcon size={16} /></button>
          <button type="button" className="sl-top-btn" onClick={() => { updateLayout((l) => ({ ...l, creatorTab: 'activity', rightCollapsed: false }), 'streamlabs'); }} title="Notifications and event activity" aria-label="Notifications">
            <Bell size={16} />
            {alertLog.length > 0 && <span className="sl-badge">{alertLog.length > 9 ? '9+' : alertLog.length}</span>}
          </button>
          <div className="sl-account" title="Local MODUS account. Twitch, YouTube and Streamlabs accounts are not connected.">
            <span className="sl-avatar">{(user?.name || studioName || 'Studio').slice(0, 1).toUpperCase()}</span>
            <span className="sl-account-text"><strong>{user?.name || studioName || 'Studio'}</strong><small>Local account</small></span>
          </div>
          <div className="sl-topbar-actions">
            {activeSession ? (
              <button type="button" className="sl-go-btn sl-stop" onClick={() => void stopStream()} disabled={busy}>
                {busy ? <Spinner size={14} /> : <Square size={12} fill="currentColor" />}{busy ? 'Stopping…' : 'End stream'}
              </button>
            ) : (
              <>
                <button type="button" className="sl-go-btn" onClick={() => void launch({ live: false, record: true })} disabled={!canWrite || busy || !engineReady} title="Record the program to the Asset Library">
                  <Circle size={12} fill="currentColor" />Record
                </button>
                <button type="button" className="sl-go-btn sl-go-live" onClick={openGoLive} disabled={!canWrite || busy || !engineReady || !activeInfo?.ready} title={activeInfo && !activeInfo.ready ? (activeInfo.error || 'FFmpeg live encoder is not ready') : 'Choose multistream targets and go live'}>
                  <Radio size={14} />Go Live
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="st-layout">
        {/* Left: scenes and sources */}
        <aside className="st-left">
          {dockHost('scenes',
          <section className="st-panel st-scenes-panel">
            <div className="st-panel-head">
              <span className="st-panel-title"><Layers size={14} />Scenes</span>
              <button type="button" className="st-icon-btn" onClick={addScene} disabled={!canWrite} title="Add scene" aria-label="Add scene"><Plus size={15} /></button>
            </div>
            <div className="st-list" data-testid="scene-list">
              {config.scenes.map((sc) => {
                const isProgram = sc.id === config.activeSceneId;
                const isPreview = studioMode && sc.id === (previewSceneId || config.activeSceneId);
                const isEdit = sc.id === editSceneId;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    className={cx('st-scene-btn', isEdit && 'active', studioMode && isProgram && 'program', studioMode && isPreview && 'preview')}
                    onClick={() => selectScene(sc.id)}
                    aria-pressed={isEdit}
                    title={studioMode ? (isProgram ? 'Program scene (on air)' : 'Click to load this scene into Preview') : 'Click to switch the Program scene'}
                  >
                    <span className="st-scene-dot" />
                    <span className="truncate grow">{sc.name}</span>
                    <span className="st-scene-badges">
                      {studioMode && isProgram && <span className="st-onair-mini st-prog-mini">PROGRAM</span>}
                      {studioMode && isPreview && !isProgram && <span className="st-onair-mini st-prev-mini">PREVIEW</span>}
                      {isProgram && activeSession && <span className="st-onair-mini">{activeSession.live ? 'LIVE' : 'REC'}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
            {editScene && (
              <>
                <label className="field">
                  <span className="label">Scene name{studioMode && editScene.id !== config.activeSceneId ? ' · Preview scene' : ''}</span>
                  <input className="input input-sm" value={editScene.name} disabled={!canWrite} onChange={(e) => setConfig((c) => ({ ...c, scenes: c.scenes.map((sc) => sc.id === editScene.id ? { ...sc, name: e.target.value.slice(0, 60) } : sc) }))} aria-label="Scene name" />
                </label>
                <div className="st-row-actions">
                  <button type="button" className="btn btn-sm" onClick={duplicateScene} disabled={!canWrite}><Copy size={12} />Duplicate</button>
                  <button type="button" className="btn btn-sm btn-danger" onClick={deleteScene} disabled={!canWrite || config.scenes.length <= 1}><Trash2 size={12} />Delete</button>
                </div>
              </>
            )}
            <p className="st-hint">OBS hotkeys: <strong>1–9</strong> scenes · <strong>T</strong> next · <strong>Shift+T</strong> cut · <strong>O</strong> Studio Mode · <strong>P</strong> take to Program · <strong>V</strong> Multiview · <strong>M</strong> mute mic · <strong>R</strong> record · <strong>?</strong> all shortcuts.</p>
          </section>
          )}

          {dockHost('sources',
          <section className="st-panel st-sources-panel">
            <div className="st-panel-head">
              <span className="st-panel-title"><SlidersHorizontal size={14} />Sources</span>
              <button type="button" className="btn btn-sm btn-soft" onClick={() => setAddOpen((v) => !v)} disabled={!canWrite} aria-expanded={addOpen}><Plus size={13} />Add source</button>
            </div>
            {addOpen && (
              <div className="st-add-menu" role="menu" aria-label="Add source">
                <button type="button" className="st-add-item" onClick={() => void addCaptureSource('display')}><Monitor size={14} />Screen / window</button>
                <button type="button" className="st-add-item" onClick={() => void addCaptureSource('camera')}><Camera size={14} />Webcam</button>
                <button type="button" className="st-add-item" onClick={() => openAssetPicker('image')}><ImageIcon size={14} />Image</button>
                <button type="button" className="st-add-item" onClick={() => openAssetPicker('media')}><Film size={14} />Video file</button>
                <button type="button" className="st-add-item" onClick={addTextSource}><TypeIcon size={14} />Text</button>
                <button type="button" className="st-add-item" onClick={addColorSource}><Palette size={14} />Color source</button>
                <button type="button" className="st-add-item" onClick={() => addWidgetSource('alert')}><Sparkles size={14} />Alert Box widget (Streamlabs-style)</button>
                <button type="button" className="st-add-item" onClick={() => addWidgetSource('goal')}><Gauge size={14} />Goal Bar widget (Streamlabs-style)</button>
                <button type="button" className="st-add-item" onClick={() => addWidgetSource('countdown')}><Timer size={14} />Countdown Timer widget</button>
                <button type="button" className="st-add-item" onClick={() => addWidgetSource('chat')}><MessageSquare size={14} />Chat Box widget (local)</button>
              </div>
            )}
            <div className="st-list" data-testid="source-list">
              {(editScene?.sources || []).map((src, idx) => {
                const Icon = sourceIcon(src.type);
                const alert = sourceAlert(src);
                return (
                  <div key={src.id} className={cx('st-source-row', src.id === config.selectedSourceId && 'selected')}>
                    <button type="button" className="st-row-main" onClick={() => patchConfig({ selectedSourceId: src.id })} aria-pressed={src.id === config.selectedSourceId} title={`${src.name} · ${SOURCE_LABELS[src.type]}`}>
                      <Icon size={14} />
                      <span className="truncate grow">{src.name}</span>
                      {alert && <AlertTriangle size={12} className="st-warn-icon" aria-label={alert} />}
                      {!src.visible && <EyeOff size={12} className="st-off-icon" aria-label="Hidden" />}
                    </button>
                    <div className="st-row-tools">
                      <IconButton label={src.visible ? `Hide ${src.name}` : `Show ${src.name}`} active={!src.visible} onClick={() => patchSource(src.id, { visible: !src.visible })} disabled={!canWrite}>
                        {src.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                      </IconButton>
                      <IconButton label={src.locked ? `Unlock ${src.name}` : `Lock ${src.name}`} active={src.locked} onClick={() => patchSource(src.id, { locked: !src.locked })} disabled={!canWrite}>
                        {src.locked ? <Lock size={12} /> : <Unlock size={12} />}
                      </IconButton>
                      <IconButton label={`Move ${src.name} up`} onClick={() => moveSource(src.id, -1)} disabled={!canWrite || idx === 0}><ChevronUp size={13} /></IconButton>
                      <IconButton label={`Move ${src.name} down`} onClick={() => moveSource(src.id, 1)} disabled={!canWrite || idx === (editScene?.sources.length || 1) - 1}><ChevronDown size={13} /></IconButton>
                      <IconButton label={`Delete ${src.name}`} onClick={() => removeSource(src.id)} disabled={!canWrite}><Trash2 size={12} /></IconButton>
                    </div>
                  </div>
                );
              })}
              {(editScene?.sources.length || 0) === 0 && (
                <div className="st-empty">This scene is empty. Use <strong>Add source</strong> to add text, media, color, a screen capture or a widget.</div>
              )}
            </div>
            <p className="st-hint">Sources land on top. Drag a source in the canvas to move it; drag the red corners to resize. Screen and webcam captures need a click each session. Tick <strong>Share system audio</strong> in the browser picker to route desktop sound.</p>
          </section>
          )}

          {dockHost('filters',
          <StreamFiltersPanel
            sources={editScene?.sources || []}
            selectedSourceId={config.selectedSourceId}
            audioFilters={config.audio.filters}
            disabled={!canWrite}
            onSelectSource={(id) => patchConfig({ selectedSourceId: id })}
            onChangeSourceFilters={setSourceFilters}
            onChangeAudioFilters={setAudioFilters}
            onOpenPlugins={() => setPluginsOpen(true)}
          />
          )}
        </aside>

        {/* Center: Studio Mode preview, Program canvas, stats and history */}
        <section className="st-center">
          <div className={cx('st-stage', studioMode && 'is-studio-mode')}>
            <div className="st-stage-head">
              <div className="row gap-8 wrap">
                <span className="st-preview-tag">{studioMode ? 'PROGRAM · ON AIR' : activeSession ? 'PROGRAM' : 'PREVIEW'}</span>
                <span className="mono-small st-scene-current">{activeScene?.name || 'Scene'}</span>
                {activeSession?.live && (
                  <Badge tone="red" dot>
                    LIVE{programDestinations.length > 1 ? ` · ${connectedDestinations}/${programDestinations.length} targets` : activeSession.destinationHost ? ` · ${activeSession.destinationHost}` : ''}
                  </Badge>
                )}
                {activeSession?.record && <Badge tone="amber" dot>REC</Badge>}
                {!activeSession && <span className="mono-small">Not live</span>}
              </div>
              <div className="row gap-6">
                <button type="button" className={cx('st-mini-btn', guidesOn && 'on')} onClick={() => setGuidesOn((v) => !v)} aria-pressed={guidesOn} title="Show title-safe and action-safe guides on the preview (preview only; guides are not drawn into the output)"><Crosshair size={11} />Guides</button>
                <IconButton label="Keyboard shortcuts (?)" onClick={() => setShortcutsOpen(true)}><Keyboard size={14} /></IconButton>
                <span className="mono-small">{config.video.width} × {config.video.height} · {config.video.fps} fps</span>
              </div>
            </div>

            {studioMode && (
              <div className="st-preview-pane" data-testid="studio-preview-pane">
                <div className="st-preview-pane-head">
                  <span className="st-preview-tag st-preview-tag-preview">PREVIEW</span>
                  <span className="mono-small grow truncate">{previewScene?.name || 'Scene'} · edit here</span>
                  <button type="button" className="btn btn-sm btn-primary st-take-btn" onClick={transitionToPreview} disabled={!previewSceneId || previewSceneId === config.activeSceneId} title="Take the Preview scene to Program with the selected transition (hotkey P)"><Upload size={12} />Transition → Program</button>
                </div>
                <div className="st-preview-wrap st-preview-wrap-studio" ref={previewWrapRef}>
                  <canvas ref={setPreviewCanvasEl} width={640} height={360} className="st-canvas" data-testid="stream-preview-canvas" />
                  <div className="st-overlay" data-testid="studio-overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) patchConfig({ selectedSourceId: null }); }}>
                    {renderOverlayBoxes(editScene)}
                  </div>
                  {guidesOverlay}
                  {(editScene?.sources.length || 0) === 0 && <div className="st-preview-empty">Empty preview scene<br />Add a source to start</div>}
                  <div className="st-projector-ui" data-testid="projector-exit-preview">
                    <span className="st-projector-tag">PROJECTOR · PREVIEW · {previewScene?.name || 'Scene'}</span>
                    <button type="button" className="st-projector-exit-btn" onClick={exitProjectorFullscreen}><Minimize2 size={13} />Exit projector <kbd>Esc</kbd></button>
                  </div>
                </div>
              </div>
            )}

            <div
              className={cx('st-preview-wrap', activeSession && 'is-live', studioMode && 'st-program-wrap')}
              ref={(el) => {
                programWrapRef.current = el;
                if (!studioMode) previewWrapRef.current = el;
              }}
              data-testid="program-wrap"
            >
              <canvas ref={canvasRef} className="st-canvas" data-testid="stream-canvas" width={config.video.width} height={config.video.height} />
              {!studioMode && (
                <div className="st-overlay" data-testid="stream-overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) patchConfig({ selectedSourceId: null }); }}>
                  {renderOverlayBoxes(activeScene)}
                </div>
              )}
              {!studioMode && guidesOverlay}
              {(activeScene?.sources.length || 0) === 0 && <div className="st-preview-empty">Empty scene<br />Add a source to start</div>}
              <div className="st-projector-ui" data-testid="projector-exit-program">
                <span className="st-projector-tag">PROJECTOR · PROGRAM · {activeScene?.name || 'Scene'}</span>
                <button type="button" className="st-projector-exit-btn" onClick={exitProjectorFullscreen}><Minimize2 size={13} />Exit projector <kbd>Esc</kbd></button>
              </div>
            </div>

            <div className="st-stage-bar">
              <div className="st-transition-row">
                <span className="label">Transition</span>
                <select
                  className="select input-sm"
                  aria-label="Scene transition"
                  value={transitionType}
                  onChange={(e) => changeTransitionType(e.target.value as ProTransitionType)}
                  title="Cut is instant. Fade blends the scenes. Wipe reveals the new scene from the left. Slide pushes the old scene out to the left."
                >
                  <option value="cut">Cut</option>
                  <option value="fade">Fade</option>
                  <option value="wipe">Wipe</option>
                  <option value="slide">Slide</option>
                </select>
                {transitionType !== 'cut' && (
                  <>
                    <input
                      type="range"
                      className="st-range-sm"
                      aria-label="Transition duration"
                      min={100}
                      max={2000}
                      step={50}
                      value={config.transition.durationMs}
                      onChange={(e) => patchConfig({ transition: { ...config.transition, durationMs: Number(e.target.value) } })}
                    />
                    <span className="mono-small">{(config.transition.durationMs / 1000).toFixed(2)} s</span>
                  </>
                )}
                <span className="mono-small" style={{ color: 'var(--dim)' }}>
                  {transitionType === 'cut' ? 'Instant switch' : transitionType === 'fade' ? 'Crossfade' : transitionType === 'wipe' ? 'Reveals left → right' : 'Pushes old scene left'}
                </span>
              </div>
              <div className="st-stage-output mono-small">
                {config.video.encoder === 'h264_nvenc' ? 'NVENC' : 'x264'} {config.video.bitrateKbps} kbps · AAC {config.audio.bitrateKbps} kbps
              </div>
            </div>
            <div className="st-live-bar" data-testid="stream-telemetry">
              <div className="st-stat"><div className="st-stat-label">Program timer</div><div className="st-stat-value">{activeSession ? formatClock(elapsedSec) : '00:00'}</div></div>
              <div className="st-stat"><div className="st-stat-label">Output state</div><div className="st-stat-value">{activeSession ? (activeSession.live && activeSession.record ? 'Live + rec' : activeSession.live ? 'Live' : 'Recording') : 'Offline'}</div></div>
              <div className="st-stat" title="Live mixer meter readings from the Web Audio analysers (Master / Mic / Desktop)."><div className="st-stat-label">Mixer level · M / Mic / Desk</div><div className="st-stat-value">{levelToDb(levels.master)} / {levelToDb(levels.mic)} / {levelToDb(levels.desktop)}</div></div>
            </div>
          </div>

          {notice && <InfoNote tone="red">{notice}</InfoNote>}

          {activeSession && (
            <div className="st-live-panel">
              <div className="st-live-panel-head">
                <span className="st-panel-title"><span className="st-live-dot" />{sessionKindLabel(activeSession)} · {formatClock(elapsedSec)}</span>
                <span className="mono-small">{activeSession.live ? `→ ${activeSession.destinationHost || 'RTMP'}` : 'Local file recording'}</span>
              </div>
              <div className="st-live-bar" data-testid="stream-stats">
                <div className="st-stat"><div className="st-stat-label">Output</div><div className="st-stat-value">{activeSession.width}×{activeSession.height} @ {activeSession.fps}</div></div>
                {activeSession.live && (
                  <>
                    <div className="st-stat"><div className="st-stat-label">Encoder FPS</div><div className="st-stat-value">{activeSession.stats?.fps ? activeSession.stats.fps.toFixed(1) : '—'}</div></div>
                    <div className="st-stat"><div className="st-stat-label">Bitrate</div><div className="st-stat-value">{activeSession.stats?.bitrateKbps ? formatKbps(activeSession.stats.bitrateKbps) : '—'}</div></div>
                    <div className="st-stat"><div className="st-stat-label">Speed</div><div className="st-stat-value">{activeSession.stats?.speed ? `${activeSession.stats.speed.toFixed(2)}×` : '—'}</div></div>
                    <div className="st-stat"><div className="st-stat-label">Dropped</div><div className="st-stat-value">{activeSession.stats?.dropFrames ?? 0}</div></div>
                    <div className="st-stat"><div className="st-stat-label">Sent</div><div className="st-stat-value">{formatBytes(activeSession.bytesIn || 0)}</div></div>
                  </>
                )}
                {activeSession.record && (
                  <div className="st-stat"><div className="st-stat-label">Recording</div><div className="st-stat-value">{formatBytes(activeSession.recordingBytes || 0)}</div></div>
                )}
              </div>
              {programDestinations.length > 0 && (
                <div className="st-dest-live-list" data-testid="destination-status">
                  {programDestinations.map((d) => (
                    <div key={d.outputIndex} className="st-dest-live-row" title={d.error || undefined}>
                      <span className={cx('st-dest-dot', d.status)} />
                      <span className="truncate grow">{d.name || 'RTMP target'}</span>
                      <span className="mono-small truncate st-dest-host">{d.host}</span>
                      <span className={cx('st-dest-state', d.status)}>{d.status === 'live' ? 'live' : d.status === 'failed' ? `failed${d.error ? ` · ${d.error}` : ''}` : d.status}</span>
                    </div>
                  ))}
                </div>
              )}
              {!activeSession.live && <p className="st-hint">The browser encoder (VP8/Opus WebM) writes the file locally. FFmpeg output statistics apply to live streams.</p>}
            </div>
          )}

          {lastSession && (lastSession.error || lastSession.recordingAsset || lastSession.recordingError) && (
            <div className="st-result-card" data-testid="stream-result">
              <div className="st-result-head">
                <strong>{lastSession.error ? 'Session ended with an error' : 'Recording saved to your library'}</strong>
                <span className="mono-small">{sessionKindLabel(lastSession)}</span>
              </div>
              {lastSession.error && <div className="st-result-err">{lastSession.error}</div>}
              {lastSession.recordingAsset && (
                <div className="st-result-asset">
                  <div className="grow">
                    <div className="truncate" title={lastSession.recordingAsset.name}>{lastSession.recordingAsset.name}</div>
                    <div className="mono-small">{formatBytes(lastSession.recordingAsset.size)} · WebM · {lastSession.width}×{lastSession.height}</div>
                  </div>
                  <a className="btn btn-sm" href={lastSession.recordingAsset.fileUrl} target="_blank" rel="noreferrer"><ExternalLink size={12} />Open file</a>
                  <a className="btn btn-sm btn-primary" href={`/api/assets/${lastSession.recordingAsset.id}/download`}><Download size={12} />Download</a>
                </div>
              )}
              {lastSession.recordingError && <div className="st-result-err">{lastSession.recordingError}</div>}
              {lastSession.recordingAsset && <p className="st-hint">The recording is in the Asset Library. Use Video Studio Pro, Auto Clipper or Social Publisher to cut and publish clips from it.</p>}
            </div>
          )}

          {/* Streamlabs Mode: mini activity feed above the bottom dock. Hidden by CSS in OBS Studio Mode. */}
          <div className="sl-feed" data-testid="sl-feed">
            <div className="sl-feed-head">
              <strong>Mini Feed</strong>
              <span className="sl-feed-note">Local events only</span>
              <button type="button" className="sl-feed-more" onClick={() => updateLayout((l) => ({ ...l, creatorTab: 'activity', rightCollapsed: false }), 'streamlabs')}>Open activity <ChevronRight size={12} /></button>
            </div>
            {alertLog.length === 0 && recentTop.length === 0 ? (
              <div className="sl-feed-empty">No local events yet. Run a test alert in Creator → Activity. Real follows, tips, subs and memberships need a platform connection, which is not connected here.</div>
            ) : (
              <div className="sl-feed-list">
                {alertLog.slice(0, 3).map((ev, i) => (
                  <div key={`${ev.at}_${i}`} className="sl-feed-row">
                    <span className="st-alert-dot" style={{ background: ev.accent }} />
                    <span className="sl-feed-time">{new Date(ev.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    <span className="truncate grow"><strong>{ev.title}</strong> · {ev.subtitle}</span>
                  </div>
                ))}
                {alertLog.length === 0 && recentTop.slice(0, 2).map((s) => (
                  <div key={s.id} className="sl-feed-row">
                    <span className={cx('st-hist-dot', s.status === 'error' && 'err')} />
                    <span className="sl-feed-time">{new Date(s.startedAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    <span className="truncate grow"><strong>{sessionKindLabel(s)}</strong> · {s.width}×{s.height} · {typeof s.elapsedMs === 'number' ? formatClock(s.elapsedMs / 1000) : 'ended'}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Fixed bottom toolbar dock: always visible at the bottom edge of the preview. */}
          <div className="st-bottom-dock" data-testid="bottom-dock">
            <div className="st-bottom-tabs" role="tablist" aria-label="Bottom dock panels">
              <span className="st-bottom-dock-label"><PanelLeftOpen size={11} />BOTTOM</span>
              {bottomZonePanels.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={activeBottomPanel === id}
                  className={cx('st-bottom-tab', activeBottomPanel === id && 'active')}
                  onClick={() => updateLayout((l) => ({ ...l, bottomActive: id }))}
                  title={`Show ${PANEL_TITLES[id]} in the bottom dock`}
                  data-testid={`bottom-tab-${id}`}
                >
                  {PANEL_TITLES[id]}
                </button>
              ))}
              {bottomZonePanels.length === 0 && <span className="st-bottom-empty">No bottom panels. Use Layout to move a panel here.</span>}
              <button type="button" className="st-bottom-layout-btn" onClick={() => setLayoutOpen(true)} title="Pick and arrange panels (hotkey L)"><LayoutGrid size={12} />Layout</button>
            </div>
            <div className="st-bottom-body" />
          </div>
        </section>

        {/* Right: controls, inspector, multistream, widgets, stats, mixer and output */}
        <aside className="st-right">
          {dockHost('controls',
          <section className="st-panel st-obs-controls" data-testid="controls-panel">
            <div className="st-panel-head">
              <span className="st-panel-title"><Radio size={14} />Controls</span>
              <span className="mono-small">Profile · {activeProfileLabel}</span>
            </div>
            <div className="st-ctrl-btns">
              {activeSession ? (
                <button type="button" className="btn btn-danger st-ctrl-main" onClick={() => void stopStream()} disabled={busy}>
                  {busy ? <Spinner size={14} /> : <Square size={13} fill="currentColor" />}{busy ? 'Stopping…' : activeSession.live && activeSession.record ? 'Stop Streaming & Recording' : activeSession.live ? 'Stop Streaming' : 'Stop Recording'}
                </button>
              ) : (
                <>
                  <button type="button" className="btn btn-primary st-ctrl-main" onClick={openGoLive} disabled={!canWrite || busy || !engineReady || !activeInfo?.ready} title={activeInfo && !activeInfo.ready ? (activeInfo.error || 'FFmpeg live encoder is not ready') : 'Choose multistream targets and go live'}>
                    <Radio size={14} />Start Streaming{enabledDestinations.length > 1 ? ` · ${enabledDestinations.length} targets` : ''}
                  </button>
                  <button type="button" className="btn st-ctrl-main" onClick={() => void launch({ live: false, record: true })} disabled={!canWrite || busy || !engineReady} title="Record the program to the Asset Library">
                    <Circle size={13} fill="currentColor" />Start Recording
                  </button>
                </>
              )}
            </div>
            <div className="st-ctrl-row">
              <button type="button" className={cx('btn btn-sm', studioMode && 'btn-primary')} onClick={toggleStudioMode} aria-pressed={studioMode} title="Studio Mode (O)"><Columns2 size={12} />Studio Mode</button>
              <button type="button" className={cx('btn btn-sm', multiviewOpen && 'btn-primary')} onClick={toggleMultiview} aria-pressed={multiviewOpen} title="Multiview (V)"><LayoutGrid size={12} />Multiview</button>
              <button type="button" className={cx('btn btn-sm', (fullscreen || projectorPopoutOpen) && 'btn-primary')} onClick={() => void toggleProjector()} title="Project the canvas: choose Program or Preview, pick a screen and open a pop-out window, or use full screen in this window">{fullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}{fullscreen ? 'Exit' : projectorPopoutOpen ? 'Projector on' : 'Projector'}</button>
              <button type="button" className="btn btn-sm" onClick={() => { setSettingsTab('interface'); setSettingsOpen(true); }} title="Settings: interface mode, workspace layouts, shortcut"><SettingsIcon size={12} />Settings</button>
            </div>
            <p className="st-hint">{studioMode ? 'Studio Mode is on. Scene clicks load Preview; press Transition (P) to put it on air.' : 'Studio Mode previews the next scene before it goes on air. One session at a time: live and recording share the same Program.'}</p>
            <p className="st-hint">Virtual Camera output is not built. Use Projector or the output window for a second screen.</p>
          </section>
          )}

          {dockHost('props',
          <section className="st-panel st-props-panel">
            <div className="st-panel-head">
              <span className="st-panel-title"><SlidersHorizontal size={14} />Source properties</span>
              {selectedSource && <span className="mono-small">{SOURCE_LABELS[selectedSource.type]}</span>}
            </div>
            {!selectedSource ? (
              <div className="st-empty">Select a source in the list or in the preview to edit it. Drag a source to move it; drag a red handle to resize it.</div>
            ) : (
              <div className="st-form">
                <div className="st-prop-head">
                  <label className="field grow">
                    <span className="label">Source name</span>
                    <input className="input input-sm" value={selectedSource.name} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { name: e.target.value.slice(0, 60) })} aria-label="Source name" />
                  </label>
                  <button type="button" className="st-icon-btn st-prop-tool" title="Duplicate source" aria-label="Duplicate source" onClick={() => duplicateSource(selectedSource)} disabled={!canWrite}><Copy size={14} /></button>
                  <button type="button" className="st-icon-btn st-prop-tool" title="Delete source" aria-label="Delete source" onClick={() => removeSource(selectedSource.id)} disabled={!canWrite}><Trash2 size={14} /></button>
                </div>

                {selectedSource.type === 'display' && (
                  <div className="st-prop-block">
                    <div className="st-prop-status">
                      <span className={cx('st-state-dot', captureLive[selectedSource.id] ? 'ok' : 'warn')} />
                      {captureLive[selectedSource.id] ? 'Screen capture is live' : 'Screen capture is not started'}
                    </div>
                    <div className="st-row-actions">
                      <button type="button" className="btn btn-sm btn-soft" onClick={() => void reconnectCapture(selectedSource)} disabled={!canWrite}>
                        <RefreshCw size={12} />{captureLive[selectedSource.id] ? 'Change screen / window' : 'Start screen capture'}
                      </button>
                    </div>
                    <p className="st-hint">Pick a screen, window or tab in the browser dialog. Tick <strong>Share system audio</strong> to send desktop sound through the Desktop audio mixer strip.</p>
                  </div>
                )}

                {selectedSource.type === 'camera' && (
                  <div className="st-prop-block">
                    <div className="st-prop-status">
                      <span className={cx('st-state-dot', captureLive[selectedSource.id] ? 'ok' : 'warn')} />
                      {captureLive[selectedSource.id] ? 'Webcam is live' : 'Webcam is not started'}
                    </div>
                    <label className="field">
                      <span className="label">Camera device</span>
                      <select className="select input-sm" value={selectedSource.deviceId || ''} disabled={!canWrite} onChange={(e) => void reconnectCapture(selectedSource, { deviceId: e.target.value })} aria-label="Camera device">
                        <option value="">Default camera</option>
                        {cameras.map((c, i) => <option key={`${c.deviceId}_${i}`} value={c.deviceId}>{c.label}</option>)}
                      </select>
                    </label>
                    <div className="st-row-actions">
                      <button type="button" className="btn btn-sm btn-soft" onClick={() => void reconnectCapture(selectedSource)} disabled={!canWrite}>
                        <RefreshCw size={12} />{captureLive[selectedSource.id] ? 'Restart webcam' : 'Start webcam'}
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => void refreshDevices()}><RefreshCw size={12} />Refresh devices</button>
                    </div>
                  </div>
                )}

                {(selectedSource.type === 'image' || selectedSource.type === 'media') && (
                  <div className="st-prop-block">
                    <div className="st-prop-status">
                      <span className={cx('st-state-dot', sourceStatus[selectedSource.id]?.status === 'error' ? 'err' : (selectedSource.assetId || selectedSource.assetUrl) ? 'ok' : 'warn')} />
                      <span className="truncate">{selectedSource.assetName || (selectedSource.assetId ? 'Library asset' : 'No asset selected')}</span>
                    </div>
                    <div className="st-row-actions">
                      <button type="button" className="btn btn-sm" onClick={() => openAssetPicker(selectedSource.type === 'image' ? 'image' : 'media', selectedSource.id)} disabled={!canWrite}>
                        <ImageIcon size={12} />Change {selectedSource.type === 'image' ? 'image' : 'video'}
                      </button>
                    </div>
                    {selectedSource.type === 'media' && (
                      <>
                        <div className="st-row-actions">
                          <button type="button" className="btn btn-sm" onClick={() => { void engineRef.current?.resumeAudio(); void engineRef.current?.mediaControl(selectedSource.id, 'play'); }} disabled={!canWrite}><Play size={12} />Play</button>
                          <button type="button" className="btn btn-sm" onClick={() => void engineRef.current?.mediaControl(selectedSource.id, 'pause')} disabled={!canWrite}><Pause size={12} />Pause</button>
                          <button type="button" className="btn btn-sm" onClick={() => { void engineRef.current?.resumeAudio(); void engineRef.current?.mediaControl(selectedSource.id, 'restart'); }} disabled={!canWrite}><RotateCcw size={12} />Restart</button>
                        </div>
                        <label className="st-check-row">
                          <input type="checkbox" checked={selectedSource.loop !== false} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { loop: e.target.checked })} />
                          <span>Loop the video</span>
                        </label>
                        <p className="st-hint">The video keeps looping in the scene. Its sound appears in the Audio mixer below; start the stream to play automatically.</p>
                      </>
                    )}
                    {selectedSource.type === 'image' && <p className="st-hint">Images and GIFs from the Asset Library draw straight into the program canvas. Animated GIFs play live.</p>}
                  </div>
                )}

                {selectedSource.type === 'text' && (
                  <div className="st-prop-block">
                    <label className="field">
                      <span className="label">Text</span>
                      <textarea className="textarea st-textarea" value={selectedSource.text || ''} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { text: e.target.value.slice(0, 400) })} aria-label="Overlay text" />
                    </label>
                    <div className="st-grid-2">
                      <label className="field">
                        <span className="label">Font</span>
                        <select className="select input-sm" value={selectedSource.fontFamily || 'Space Grotesk'} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { fontFamily: e.target.value })} aria-label="Text font">
                          {TEXT_FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
                        </select>
                      </label>
                      <label className="field">
                        <span className="label">Weight</span>
                        <select className="select input-sm" value={selectedSource.fontWeight ?? 700} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { fontWeight: Number(e.target.value) })} aria-label="Text weight">
                          {[400, 500, 600, 700, 800].map((w) => <option key={w} value={w}>{w}</option>)}
                        </select>
                      </label>
                    </div>
                    <label className="field">
                      <div className="range-head"><span className="label">Font size</span><span className="range-value mono">{selectedSource.fontSize ?? 72} px</span></div>
                      <input type="range" className="st-slider" min={16} max={220} step={2} value={selectedSource.fontSize ?? 72} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { fontSize: Number(e.target.value) })} aria-label="Font size" />
                    </label>
                    <div className="st-grid-2">
                      <label className="field">
                        <span className="label">Text color</span>
                        <input type="color" value={selectedSource.color || '#ffffff'} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { color: e.target.value })} aria-label="Text color" />
                      </label>
                      <label className="field">
                        <span className="label">Background</span>
                        <input type="color" value={selectedSource.backgroundColor || '#111111'} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { backgroundColor: e.target.value })} aria-label="Text background color" />
                      </label>
                    </div>
                    <label className="field">
                      <div className="range-head"><span className="label">Background opacity</span><span className="range-value mono">{Math.round((selectedSource.backgroundOpacity ?? 0.82) * 100)}%</span></div>
                      <input type="range" className="st-slider" min={0} max={1} step={0.02} value={selectedSource.backgroundOpacity ?? 0.82} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { backgroundOpacity: Number(e.target.value) })} aria-label="Text background opacity" />
                    </label>
                    <div className="field">
                      <span className="label">Alignment</span>
                      <div className="st-align-row" role="group" aria-label="Text alignment">
                        {(['left', 'center', 'right'] as const).map((a) => (
                          <button key={a} type="button" className={cx('st-align-btn', (selectedSource.align || 'center') === a && 'active')} onClick={() => patchSource(selectedSource.id, { align: a })} disabled={!canWrite} aria-pressed={(selectedSource.align || 'center') === a}>{a}</button>
                        ))}
                      </div>
                    </div>
                    <label className="st-check-row">
                      <input type="checkbox" checked={Boolean(selectedSource.outline)} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { outline: e.target.checked })} />
                      <span>Text outline</span>
                    </label>
                    {selectedSource.outline && (
                      <div className="st-grid-2">
                        <label className="field">
                          <span className="label">Outline color</span>
                          <input type="color" value={selectedSource.outlineColor || '#000000'} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { outlineColor: e.target.value })} aria-label="Outline color" />
                        </label>
                        <label className="field">
                          <span className="label">Outline width</span>
                          <input className="input input-sm" type="number" min={1} max={20} value={selectedSource.outlineWidth ?? 4} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { outlineWidth: clamp(Number(e.target.value) || 4, 1, 20) })} aria-label="Outline width" />
                        </label>
                      </div>
                    )}
                  </div>
                )}

                {selectedSource.type === 'color' && (
                  <div className="st-prop-block">
                    <label className="field">
                      <span className="label">Source color</span>
                      <input type="color" value={selectedSource.backgroundColor || '#101014'} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { backgroundColor: e.target.value })} aria-label="Color source color" />
                    </label>
                    <p className="st-hint">A solid color layer. Add Color Correction in Filters to tint it.</p>
                  </div>
                )}

                {selectedSource.type === 'alert' && (
                  <div className="st-prop-block">
                    <label className="field">
                      <span className="label">Alert accent</span>
                      <input type="color" value={selectedSource.widgetAccent || '#ff2333'} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { widgetAccent: e.target.value })} aria-label="Alert accent color" />
                    </label>
                    <div className="st-row-actions">
                      <button type="button" className="btn btn-sm btn-soft" onClick={() => triggerAlertKind('follow')} disabled={!canWrite}><Sparkles size={12} />Test alert</button>
                    </div>
                    <p className="st-hint">The Alert Box stays invisible until an alert fires. Test buttons in the Widgets dock (or the Menu Tools) show it for 5 seconds. This is a local widget, not a Streamlabs connection.</p>
                  </div>
                )}

                {selectedSource.type === 'goal' && (
                  <div className="st-prop-block">
                    <div className="st-grid-2">
                      <label className="field">
                        <span className="label">Goal label</span>
                        <input className="input input-sm" value={selectedSource.widgetLabel || ''} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { widgetLabel: e.target.value.slice(0, 40) })} aria-label="Goal label" />
                      </label>
                      <label className="field">
                        <span className="label">Prefix</span>
                        <input className="input input-sm" value={selectedSource.widgetCurrency || ''} placeholder="$" disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { widgetCurrency: e.target.value.slice(0, 3) })} aria-label="Goal value prefix" />
                      </label>
                    </div>
                    <div className="st-grid-2">
                      <label className="field">
                        <span className="label">Current value</span>
                        <input className="input input-sm" type="number" min={0} value={Number(selectedSource.widgetValue) || 0} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { widgetValue: Math.max(0, Number(e.target.value) || 0) })} aria-label="Goal current value" />
                      </label>
                      <label className="field">
                        <span className="label">Target value</span>
                        <input className="input input-sm" type="number" min={1} value={Number(selectedSource.widgetTarget) || 1} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { widgetTarget: Math.max(1, Number(e.target.value) || 1) })} aria-label="Goal target value" />
                      </label>
                    </div>
                    <label className="field">
                      <span className="label">Goal accent</span>
                      <input type="color" value={selectedSource.widgetAccent || '#ff2333'} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { widgetAccent: e.target.value })} aria-label="Goal accent color" />
                    </label>
                  </div>
                )}

                {selectedSource.type === 'countdown' && (
                  <div className="st-prop-block">
                    <label className="field">
                      <span className="label">Countdown label</span>
                      <input className="input input-sm" value={selectedSource.widgetLabel || ''} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { widgetLabel: e.target.value.slice(0, 40) })} aria-label="Countdown label" />
                    </label>
                    <div className="st-grid-2">
                      <label className="field">
                        <span className="label">Duration (minutes)</span>
                        <input
                          className="input input-sm"
                          type="number"
                          min={0.5}
                          max={720}
                          step={0.5}
                          value={Math.max(0.5, Math.round(((Number(selectedSource.widgetTarget) || 300) / 60) * 10) / 10)}
                          disabled={!canWrite}
                          onChange={(e) => {
                            const minutes = Math.max(0.5, Math.min(720, Number(e.target.value) || 5));
                            const seconds = Math.max(30, Math.round(minutes * 60));
                            patchSource(selectedSource.id, { widgetTarget: seconds, widgetEndsAt: Date.now() + seconds * 1000 });
                          }}
                          aria-label="Countdown duration in minutes"
                        />
                      </label>
                      <label className="field">
                        <span className="label">Accent</span>
                        <input type="color" value={selectedSource.widgetAccent || '#ff2333'} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { widgetAccent: e.target.value })} aria-label="Countdown accent color" />
                      </label>
                    </div>
                    <div className="st-row-actions">
                      <button type="button" className="btn btn-sm btn-soft" onClick={() => patchSource(selectedSource.id, { widgetEndsAt: Date.now() + (Number(selectedSource.widgetTarget) || 300) * 1000 })} disabled={!canWrite} title="Restart the countdown from the full duration"><RotateCcw size={12} />Restart</button>
                      <button type="button" className="btn btn-sm" onClick={() => { const target = Number(selectedSource.widgetTarget) || 300; const base = Math.max(Date.now(), Number(selectedSource.widgetEndsAt) || 0); patchSource(selectedSource.id, { widgetTarget: target + 60, widgetEndsAt: base + 60000 }); }} disabled={!canWrite} title="Add one minute to the countdown"><Plus size={12} />1 minute</button>
                      <button type="button" className="btn btn-sm" onClick={() => patchSource(selectedSource.id, { widgetEndsAt: Date.now() })} disabled={!canWrite} title="Stop the countdown at zero">Stop</button>
                    </div>
                    <p className="st-hint">The Countdown Timer uses real wall-clock time and draws into the preview, recording and stream. Restart or add a minute while live.</p>
                  </div>
                )}

                {['image', 'media', 'display', 'camera'].includes(selectedSource.type) && (
                  <label className="field">
                    <span className="label">Fit</span>
                    <select className="select input-sm" value={selectedSource.fit || 'contain'} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { fit: e.target.value as StreamSource['fit'] })} aria-label="Source fit">
                      <option value="contain">Contain · show all, letterbox</option>
                      <option value="cover">Cover · fill and crop</option>
                      <option value="stretch">Stretch · fill box</option>
                    </select>
                  </label>
                )}

                <div className="field">
                  <span className="label">Position and size (%)</span>
                  <div className="st-grid-4">
                    {(['x', 'y', 'w', 'h'] as const).map((key) => (
                      <label key={key} className="st-mini-field">
                        <span>{key.toUpperCase()}</span>
                        <input
                          className="input input-sm st-mini-input"
                          type="number"
                          min={key === 'x' || key === 'y' ? -100 : 4}
                          max={key === 'x' || key === 'y' ? 150 : 200}
                          value={pct(selectedSource[key])}
                          disabled={!canWrite}
                          onChange={(e) => {
                            const n = Number(e.target.value);
                            if (!Number.isFinite(n)) return;
                            const min = key === 'x' || key === 'y' ? -1 : 0.04;
                            const max = key === 'x' || key === 'y' ? 1.5 : 2;
                            patchSource(selectedSource.id, { [key]: norm(clamp(n / 100, min, max)) });
                          }}
                          aria-label={`${selectedSource.name} ${key.toUpperCase()} percent`}
                        />
                      </label>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <span className="label">Align and arrange on canvas</span>
                  <div className="st-align-row" role="group" aria-label="Align selected source">
                    {([['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']] as const).map(([kind, label]) => (
                      <button key={kind} type="button" className="st-align-btn" onClick={() => alignSelected(kind)} disabled={!canWrite} title={`Align ${selectedSource.name} ${label.toLowerCase()} on the canvas`}>{label}</button>
                    ))}
                  </div>
                  <div className="st-row-actions" style={{ marginTop: 6 }}>
                    <button type="button" className="btn btn-sm" onClick={() => alignSelected('centerBoth')} disabled={!canWrite} title="Center horizontally and vertically on the canvas">Center on canvas</button>
                    <button type="button" className="btn btn-sm" onClick={() => alignSelected('fit')} disabled={!canWrite} title="Fill the canvas bounds and show the whole source">Fit to canvas</button>
                    <button type="button" className="btn btn-sm" onClick={() => alignSelected('fill')} disabled={!canWrite} title="Fill the canvas bounds and crop the overflow">Fill canvas</button>
                  </div>
                  <label className="st-check-row" style={{ marginTop: 6 }}>
                    <input type="checkbox" checked={snapGrid} onChange={(e) => setSnapGrid(e.target.checked)} />
                    <span>Snap to 5% grid while dragging or resizing</span>
                  </label>
                </div>
                <label className="field">
                  <div className="range-head"><span className="label">Opacity</span><span className="range-value mono">{Math.round((selectedSource.opacity ?? 1) * 100)}%</span></div>
                  <input type="range" className="st-slider" min={0} max={1} step={0.02} value={selectedSource.opacity ?? 1} disabled={!canWrite} onChange={(e) => patchSource(selectedSource.id, { opacity: Number(e.target.value) })} aria-label="Source opacity" />
                </label>
                {selectedSource.type === 'chat' && (
                  <div className="st-prop-block">
                    <div className="st-prop-status">
                      <span className="st-state-dot ok" />
                      <span>Local Chat Box · {(selectedSource.chatMessages || []).length} message(s)</span>
                    </div>
                    <p className="st-hint">Messages stay in this browser. The Chat Box draws the latest messages on the canvas. Send, moderate and block users in Streamlabs Mode → Creator → Chat. Platform chat services are not connected.</p>
                    <div className="st-row-actions">
                      <button type="button" className="btn btn-sm" onClick={() => clearChatMessages(selectedSource.id)} disabled={!canWrite || !(selectedSource.chatMessages || []).length}><Trash2 size={12} />Clear chat</button>
                      {interfaceMode === 'obs' && <button type="button" className="btn btn-sm btn-soft" onClick={() => { switchInterfaceMode('streamlabs'); updateLayout((l) => ({ ...l, creatorTab: 'chat', rightCollapsed: false }), 'streamlabs'); }}><MessageSquare size={12} />Open Chat tools</button>}
                    </div>
                  </div>
                )}
                {sourceAlert(selectedSource) && sourceStatus[selectedSource.id]?.status === 'error' && <InfoNote tone="red">{sourceStatus[selectedSource.id].message || 'This source has a problem.'}</InfoNote>}
              </div>
            )}
          </section>
          )}

          {dockHost('multistream',
          <section className="st-panel st-ms-panel" data-testid="multistream-panel">
            <div className="st-panel-head">
              <span className="st-panel-title"><RadioTower size={14} />Multistream</span>
              <button type="button" className="btn btn-sm btn-soft" onClick={openGoLive} disabled={!canWrite || Boolean(activeSession)} title="Manage up to 6 RTMP targets"><Plus size={12} />Targets</button>
            </div>
            {config.destinations.length === 0 ? (
              <p className="st-hint">No targets yet. Open <strong>Targets</strong> and add Twitch, YouTube, Facebook, Kick or any custom RTMP server. Add several targets to multistream from one encode.</p>
            ) : (
              <div className="st-ms-compact-list">
                {config.destinations.map((d) => (
                  <label key={d.id} className={cx('st-ms-compact', d.enabled === false && 'off')}>
                    <input type="checkbox" checked={d.enabled !== false} disabled={!canWrite || Boolean(activeSession)} onChange={() => toggleDestination(d.id)} aria-label={`Enable ${d.name || 'target'}`} />
                    <span className="truncate grow">{d.name || 'RTMP target'}</span>
                    <span className="mono-small truncate st-ms-host">{safeHost(d.url) || 'no URL'}</span>
                  </label>
                ))}
              </div>
            )}
            <div className="st-ms-foot mono-small">{enabledDestinations.length} enabled · {config.destinations.length}/6 saved</div>
            <p className="st-hint">One FFmpeg H.264/AAC encode is fanned out with the tee muxer. The first enabled target is primary; if another target fails, the remaining outputs keep streaming.</p>
          </section>
          )}

          {dockHost('widgets',
          <section className="st-panel st-widgets-panel" data-testid="widgets-panel">
            <div className="st-panel-head">
              <span className="st-panel-title"><Sparkles size={14} />Widgets &amp; Alerts</span>
              <span className="st-onair-mini">BROADCAST WIDGETS</span>
            </div>
            <div className="st-widget-add">
              <button type="button" className="btn btn-sm" onClick={() => addWidgetSource('alert')} disabled={!canWrite}><Plus size={12} />Alert Box</button>
              <button type="button" className="btn btn-sm" onClick={() => addWidgetSource('goal')} disabled={!canWrite}><Plus size={12} />Goal Bar</button>
              <button type="button" className="btn btn-sm" onClick={() => addWidgetSource('countdown')} disabled={!canWrite}><Plus size={12} />Countdown</button>
              <button type="button" className="btn btn-sm" onClick={() => addWidgetSource('chat')} disabled={!canWrite}><Plus size={12} />Chat Box</button>
            </div>
            <div className="st-widget-tests" role="group" aria-label="Test alerts on the Program Alert Box">
              {(['follow', 'sub', 'member', 'donation', 'raid'] as const).map((kind) => (
                <button key={kind} type="button" className="st-widget-test" onClick={() => triggerAlertKind(kind)} disabled={!canWrite} title={`Fire a local test ${kind} alert on the Program Alert Box`}>
                  {kind === 'follow' ? 'Test Follow' : kind === 'sub' ? 'Test Sub' : kind === 'member' ? 'Test Member' : kind === 'donation' ? 'Test Tip' : 'Test Raid'}
                </button>
              ))}
            </div>
            <p className="st-hint">Test buttons fire a real local alert into the Program Alert Box (added automatically if the scene has none). Twitch, YouTube and Streamlabs webhooks are not connected, so real follows, subs and tips do not arrive here.</p>
            {alertLog.length > 0 && (
              <div className="st-alert-log" data-testid="alert-log">
                <div className="st-alert-log-head"><span>Recent alert triggers</span><span className="mono-small">{alertLog.length}</span></div>
                {alertLog.slice(0, 4).map((ev, i) => (
                  <div key={`${ev.at}_${i}`} className="st-alert-log-row">
                    <span className="st-alert-dot" style={{ background: ev.accent }} />
                    <span className="truncate grow"><strong>{ev.title}</strong> · {ev.subtitle}</span>
                    <span className="mono-small">{new Date(ev.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
          )}

          {dockHost('stats',
          <section className="st-panel st-stats-panel" data-testid="stats-panel">
            <div className="st-panel-head">
              <span className="st-panel-title"><Gauge size={14} />Stats</span>
              <span className={cx('st-stats-state', activeSession && 'on')}>{activeSession ? (activeSession.live ? 'ENCODING' : 'RECORDING') : 'IDLE'}</span>
            </div>
            <div className="st-stats-grid">
              <div><span>Render FPS</span><strong>{renderFps} fps</strong></div>
              <div><span>Output</span><strong>{config.video.width}×{config.video.height} @ {config.video.fps}</strong></div>
              <div><span>Encoder FPS</span><strong>{activeSession?.live && activeSession.stats?.fps ? activeSession.stats.fps.toFixed(1) : '—'}</strong></div>
              <div><span>Bitrate</span><strong>{activeSession?.live && activeSession.stats?.bitrateKbps ? formatKbps(activeSession.stats.bitrateKbps) : '—'}</strong></div>
              <div><span>Speed</span><strong>{activeSession?.live && activeSession.stats?.speed ? `${activeSession.stats.speed.toFixed(2)}×` : '—'}</strong></div>
              <div><span>Dropped frames</span><strong>{activeSession?.live ? (activeSession.stats?.dropFrames ?? 0) : '—'}</strong></div>
              <div><span>Network</span><strong>{activeSession?.live && activeSession.stats?.bitrateKbps ? `${formatKbps(activeSession.stats.bitrateKbps)} up` : '—'}</strong></div>
              <div><span>CPU load</span><strong>{sysStats?.cpu ? `${Number(sysStats.cpu.load || 0).toFixed(2)} · ${sysStats.cpu.cores} threads` : '—'}</strong></div>
              <div><span>Memory</span><strong>{sysStats?.memory ? `${formatBytes(sysStats.memory.used)} / ${formatBytes(sysStats.memory.total)}` : '—'}</strong></div>
              <div><span>Sent</span><strong>{activeSession ? formatBytes(activeSession.bytesIn || 0) : '—'}</strong></div>
              <div><span>Destinations</span><strong>{activeSession?.live ? `${connectedDestinations}/${programDestinations.length} live` : '—'}</strong></div>
              <div><span>Uptime</span><strong>{activeSession ? formatClock(elapsedSec) : '00:00'}</strong></div>
            </div>
            <p className="st-hint">Render FPS comes from the preview animation loop. Encoder stats come from FFmpeg while a live stream runs. CPU load and memory come from the local server. Network shows the live upload bitrate.</p>
          </section>
          )}

          {dockHost('mixer',
          <section className="st-panel st-mixer-panel">
            <div className="st-panel-head">
              <span className="st-panel-title"><Volume2 size={14} />Audio mixer</span>
              <span className="mono-small">Stream + monitor</span>
            </div>

            <div className="st-strip st-strip-master">
              <div className="st-strip-head">
                <span className="st-strip-name">Master output</span>
                <div className="st-strip-btns">
                  <IconButton label={config.audio.master.muted ? 'Unmute master output' : 'Mute master output'} active={config.audio.master.muted} onClick={() => updateAudio({ master: { ...config.audio.master, muted: !config.audio.master.muted } })} disabled={!canWrite}>
                    {config.audio.master.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                  </IconButton>
                </div>
              </div>
              <Meter value={levels.master || 0} master />
              <div className="st-strip-row">
                <input type="range" className="st-slider" min={0} max={1.5} step={0.01} value={config.audio.master.volume} aria-label="Master volume" disabled={!canWrite} onChange={(e) => updateAudio({ master: { ...config.audio.master, volume: Number(e.target.value) } })} />
                <span className="mono-small st-vol-val">{Math.round(config.audio.master.volume * 100)}%</span>
              </div>
            </div>

            <div className="st-strip">
              <div className="st-strip-head">
                <span className="st-strip-name row gap-6"><Mic size={13} />Microphone</span>
                <div className="st-strip-btns">
                  <button type="button" className={cx('st-mini-btn', micEnabled && 'on')} onClick={() => void toggleMic()} disabled={!canWrite || micBusy} aria-pressed={micEnabled}>
                    {micBusy ? <Spinner size={11} /> : micEnabled ? <Mic size={11} /> : <MicOff size={11} />}{micEnabled ? 'On' : 'Enable'}
                  </button>
                  <IconButton label={config.audio.mic.muted ? 'Unmute microphone' : 'Mute microphone'} active={config.audio.mic.muted} onClick={() => updateAudio({ mic: { ...config.audio.mic, muted: !config.audio.mic.muted } })} disabled={!canWrite}>
                    {config.audio.mic.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                  </IconButton>
                  <IconButton label={config.audio.mic.monitor ? 'Turn off microphone monitoring' : 'Monitor microphone in headphones'} active={config.audio.mic.monitor} warn onClick={() => { void engineRef.current?.resumeAudio(); updateAudio({ mic: { ...config.audio.mic, monitor: !config.audio.mic.monitor } }); }} disabled={!canWrite}>
                    <Headphones size={13} />
                  </IconButton>
                </div>
              </div>
              <Meter value={levels.mic || 0} />
              <div className="st-strip-row">
                <input type="range" className="st-slider" min={0} max={1.5} step={0.01} value={config.audio.mic.volume} aria-label="Microphone volume" disabled={!canWrite} onChange={(e) => updateAudio({ mic: { ...config.audio.mic, volume: Number(e.target.value) } })} />
                <span className="mono-small st-vol-val">{Math.round(config.audio.mic.volume * 100)}%</span>
              </div>
              <select className="select input-sm" value={config.audio.mic.deviceId || ''} disabled={!canWrite || micBusy} onChange={(e) => void changeMicDevice(e.target.value)} aria-label="Microphone device">
                <option value="">Default microphone</option>
                {mics.map((m, i) => <option key={`${m.deviceId}_${i}`} value={m.deviceId}>{m.label}</option>)}
              </select>
              {config.audio.mic.monitor && <p className="st-hint">Monitor uses speakers or headphones. Use headphones to avoid feedback.</p>}
            </div>

            <div className="st-strip">
              <div className="st-strip-head">
                <span className="st-strip-name row gap-6"><Monitor size={13} />Desktop audio</span>
                <div className="st-strip-btns">
                  <IconButton label={config.audio.desktop.muted ? 'Unmute desktop audio' : 'Mute desktop audio'} active={config.audio.desktop.muted} onClick={() => updateAudio({ desktop: { ...config.audio.desktop, muted: !config.audio.desktop.muted } })} disabled={!canWrite}>
                    {config.audio.desktop.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                  </IconButton>
                  <IconButton label={config.audio.desktop.monitor ? 'Turn off desktop audio monitoring' : 'Monitor desktop audio'} active={config.audio.desktop.monitor} warn onClick={() => { void engineRef.current?.resumeAudio(); updateAudio({ desktop: { ...config.audio.desktop, monitor: !config.audio.desktop.monitor } }); }} disabled={!canWrite}>
                    <Headphones size={13} />
                  </IconButton>
                </div>
              </div>
              <Meter value={levels.desktop || 0} />
              <div className="st-strip-row">
                <input type="range" className="st-slider" min={0} max={1.5} step={0.01} value={config.audio.desktop.volume} aria-label="Desktop audio volume" disabled={!canWrite} onChange={(e) => updateAudio({ desktop: { ...config.audio.desktop, volume: Number(e.target.value) } })} />
                <span className="mono-small st-vol-val">{Math.round(config.audio.desktop.volume * 100)}%</span>
              </div>
              {!hasDisplaySource && <p className="st-hint">Add a Screen / window source and tick Share system audio to capture desktop sound.</p>}
            </div>

            {mediaSourcesInScene.map((src) => {
              const cfg = mediaAudioCfg(config.audio, src.id);
              return (
                <div key={src.id} className="st-strip">
                  <div className="st-strip-head">
                    <span className="st-strip-name row gap-6"><Film size={13} /><span className="truncate">Audio · {src.name}</span></span>
                    <div className="st-strip-btns">
                      <IconButton label={cfg.muted ? `Unmute ${src.name}` : `Mute ${src.name}`} active={cfg.muted} onClick={() => updateMediaAudio(src.id, { muted: !cfg.muted })} disabled={!canWrite}>
                        {cfg.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                      </IconButton>
                      <IconButton label={cfg.monitor ? `Stop monitoring ${src.name}` : `Monitor ${src.name}`} active={cfg.monitor} warn onClick={() => { void engineRef.current?.resumeAudio(); updateMediaAudio(src.id, { monitor: !cfg.monitor }); }} disabled={!canWrite}>
                        <Headphones size={13} />
                      </IconButton>
                    </div>
                  </div>
                  <Meter value={levels[src.id] || 0} />
                  <div className="st-strip-row">
                    <input type="range" className="st-slider" min={0} max={1.5} step={0.01} value={cfg.volume} aria-label={`${src.name} volume`} disabled={!canWrite} onChange={(e) => updateMediaAudio(src.id, { volume: Number(e.target.value) })} />
                    <span className="mono-small st-vol-val">{Math.round(cfg.volume * 100)}%</span>
                  </div>
                </div>
              );
            })}
            <p className="st-hint">Audio from the active, visible scene goes to the stream. Monitor buttons send audio to this computer's speakers or headphones.</p>
          </section>
          )}

          {dockHost('output',
          <section className="st-panel st-output-panel">
            <div className="st-panel-head">
              <span className="st-panel-title"><Radio size={14} />Output settings</span>
              {activeConfig && <span className="mono-small">Locked while running</span>}
            </div>
            <div className="st-form">
              <div className="st-grid-2">
                <label className="field">
                  <span className="label">Resolution</span>
                  <select
                    className="select input-sm"
                    aria-label="Stream resolution"
                    disabled={disabledAll || !canWrite}
                    value={`${config.video.width}x${config.video.height}`}
                    onChange={(e) => {
                      const p = VIDEO_PRESETS.find((x) => `${x.width}x${x.height}` === e.target.value);
                      if (p) setConfig((c) => ({ ...c, video: { ...c.video, width: p.width, height: p.height } }));
                    }}
                  >
                    {VIDEO_PRESETS.map((p) => <option key={p.label} value={`${p.width}x${p.height}`}>{p.label} · {p.hint}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span className="label">Frame rate</span>
                  <select className="select input-sm" aria-label="Stream frame rate" disabled={disabledAll || !canWrite} value={config.video.fps} onChange={(e) => setConfig((c) => ({ ...c, video: { ...c.video, fps: Number(e.target.value) } }))}>
                    {FPS_OPTIONS.map((f) => <option key={f} value={f}>{f} fps</option>)}
                  </select>
                </label>
              </div>

              <label className="field">
                <div className="range-head"><span className="label">Video bitrate</span><span className="range-value mono">{config.video.bitrateKbps} kbps</span></div>
                <input type="range" className="st-slider" aria-label="Video bitrate" min={500} max={12000} step={100} disabled={disabledAll || !canWrite} value={config.video.bitrateKbps} onChange={(e) => setConfig((c) => ({ ...c, video: { ...c.video, bitrateKbps: Number(e.target.value) } }))} />
                <span className="field-hint">Start near 4500 kbps for 1080p30, 3000 kbps for 720p30, or 6000 kbps for 1080p60. Twitch and YouTube accept up to higher limits for partners; use what your upload speed supports.</span>
              </label>

              <div className="st-grid-2">
                <label className="field">
                  <span className="label">Encoder</span>
                  <select
                    className="select input-sm"
                    aria-label="Video encoder"
                    disabled={disabledAll || !canWrite}
                    value={config.video.encoder}
                    onChange={(e) => setConfig((c) => ({ ...c, video: { ...c.video, encoder: e.target.value === 'h264_nvenc' ? 'h264_nvenc' : 'libx264' } }))}
                  >
                    {(!activeInfo || activeInfo.encoders.libx264) && <option value="libx264">Software x264</option>}
                    {activeInfo?.encoders.h264_nvenc && <option value="h264_nvenc">NVIDIA NVENC · hardware</option>}
                  </select>
                </label>
                <label className="field">
                  <span className="label">Audio bitrate</span>
                  <select className="select input-sm" aria-label="Audio bitrate" disabled={disabledAll || !canWrite} value={config.audio.bitrateKbps} onChange={(e) => updateAudio({ bitrateKbps: Number(e.target.value) })}>
                    {AUDIO_BITRATES.map((b) => <option key={b} value={b}>{b} kbps · AAC</option>)}
                  </select>
                </label>
              </div>

              {config.video.encoder === 'libx264' && (
                <div className="st-grid-2">
                  <label className="field">
                    <span className="label">x264 speed</span>
                    <select className="select input-sm" aria-label="x264 speed preset" disabled={disabledAll || !canWrite} value={config.video.preset} onChange={(e) => setConfig((c) => ({ ...c, video: { ...c.video, preset: e.target.value } }))}>
                      {X264_PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span className="label">Keyframe every</span>
                    <select className="select input-sm" aria-label="Keyframe interval" disabled={disabledAll || !canWrite} value={config.video.keyframeSec} onChange={(e) => setConfig((c) => ({ ...c, video: { ...c.video, keyframeSec: Number(e.target.value) } }))}>
                      {[1, 2, 3, 4, 5].map((k) => <option key={k} value={k}>{k} s</option>)}
                    </select>
                  </label>
                </div>
              )}

              <label className="field">
                <span className="label">Recording name</span>
                <input className="input input-sm" value={config.recordingName} placeholder={defaultRecordingName()} disabled={disabledAll || !canWrite} onChange={(e) => patchConfig({ recordingName: e.target.value.slice(0, 110) })} aria-label="Recording name" />
                <span className="field-hint">Saved as a WebM video in {activeProjectId ? 'the active project and ' : ''}the Asset Library when the session ends.</span>
              </label>

              {!activeInfo ? (
                <div className="st-hint">Checking FFmpeg…</div>
              ) : activeInfo.ready ? (
                <div className="st-ready-row"><Badge tone="green" dot>FFmpeg RTMP ready</Badge><span className="mono-small truncate" title={activeInfo.ffmpeg}>{activeInfo.encoders.libx264 ? 'x264' : ''}{activeInfo.encoders.libx264 && activeInfo.encoders.h264_nvenc ? ' + ' : ''}{activeInfo.encoders.h264_nvenc ? 'NVENC' : ''} + AAC</span></div>
              ) : (
                <InfoNote tone="red">{activeInfo.error || 'FFmpeg with RTMP and H.264 support was not found. Live streaming is unavailable. Recording still works.'}</InfoNote>
              )}
              <p className="st-hint">The browser sends VP8/Opus WebM to the local server. FFmpeg encodes H.264/AAC and sends RTMP/RTMPS. Lower the resolution or use NVENC if the encoder speed falls below 1.0×.</p>
            </div>
          </section>
          )}
          {dockHost('history',
          <section className="st-panel st-history-panel">
            <div className="st-panel-head">
              <span className="st-panel-title"><AudioLines size={14} />Recent sessions</span>
              <span className="mono-small">This server run</span>
            </div>
            {recentTop.length === 0 ? (
              <p className="st-hint">Sessions you start in this server run appear here. Finished recordings stay in the Asset Library after a restart.</p>
            ) : (
              <div className="st-history-list" data-testid="stream-history">
                {recentTop.map((s) => (
                  <div key={s.id} className="st-history-item">
                    <div className="st-history-head">
                      <span className="row gap-6">
                        <span className={cx('st-hist-dot', s.status === 'error' && 'err')} />
                        <strong>{sessionKindLabel(s)}</strong>
                        {s.destinationHost && <span className="mono-small">→ {s.destinationHost}</span>}
                      </span>
                      <span className="mono-small">{new Date(s.startedAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}{typeof s.elapsedMs === 'number' ? ` · ${formatClock(s.elapsedMs / 1000)}` : ''}</span>
                    </div>
                    {s.error && <div className="st-result-err">{s.error}</div>}
                    {!s.error && s.recordingError && <div className="st-result-err">{s.recordingError}</div>}
                    {s.recordingAsset && (
                      <div className="row gap-6 wrap">
                        <span className="truncate grow mono-small" title={s.recordingAsset.name}>{s.recordingAsset.name} · {formatBytes(s.recordingAsset.size)}</span>
                        <a className="btn btn-sm" href={s.recordingAsset.fileUrl} target="_blank" rel="noreferrer"><ExternalLink size={11} />Open</a>
                        <a className="btn btn-sm" href={`/api/assets/${s.recordingAsset.id}/download`}><Download size={11} />Download</a>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
          )}
        </aside>

        {/* Streamlabs Mode: dock splitter and creator sidebar. Hidden by CSS in OBS Studio Mode. */}
        <div className="st-dock-resizer" onPointerDown={(e) => startSplitDrag(e, 'dock')} title="Drag to resize the bottom dock height" role="separator" aria-label="Resize bottom dock height" aria-orientation="horizontal"><span /></div>

        <aside className="sl-creator" data-testid="sl-creator">
          <div className="sl-creator-resize" onPointerDown={(e) => startSplitDrag(e, 'right')} title="Drag to resize the creator sidebar" role="separator" aria-label="Resize creator sidebar" aria-orientation="vertical" />
          <div className="sl-creator-head">
            <div>
              <span className="sl-creator-eyebrow">CREATOR</span>
              <strong>{CREATOR_TABS.find((t) => t.id === modeLayout.creatorTab)?.label || 'Dashboard'}</strong>
            </div>
            <button type="button" className="sl-icon-btn" onClick={() => updateLayout((l) => ({ ...l, rightCollapsed: true }))} title="Collapse creator sidebar" aria-label="Collapse creator sidebar"><PanelLeftClose size={15} /></button>
          </div>
          <nav className="sl-tabs" role="tablist" aria-label="Creator tools">
            {CREATOR_TABS.map((t) => {
              const TIcon = t.id === 'dashboard' ? Paintbrush : t.id === 'activity' ? Activity : t.id === 'alerts' ? Sparkles : t.id === 'chat' ? MessageSquare : Gauge;
              return (
                <button key={t.id} type="button" role="tab" aria-selected={modeLayout.creatorTab === t.id} className={cx('sl-tab', modeLayout.creatorTab === t.id && 'active')} onClick={() => { updateLayout((l) => ({ ...l, creatorTab: t.id })); setSlRailActive(t.id); }}>
                  <TIcon size={13} /><span>{t.label}</span>
                </button>
              );
            })}
          </nav>
          <div className="sl-creator-body">
            {modeLayout.creatorTab === 'dashboard' && (
              <div className="sl-tab-pane" data-testid="sl-tab-dashboard">
                <div className={cx('sl-status-card', activeSession && 'is-live')}>
                  <div className="sl-status-top">
                    <span className="row gap-6">{activeSession ? <span className="st-live-dot" /> : <span className="st-idle-dot" />}<strong>{activeSession ? (activeSession.live && activeSession.record ? 'Live + recording' : activeSession.live ? 'Live' : 'Recording') : 'Offline'}</strong></span>
                    <span className="sl-status-time">{formatClock(elapsedSec)}</span>
                  </div>
                  <div className="sl-status-meta"><span>Scene: {activeScene?.name || '—'}</span><span>{config.video.width}×{config.video.height} @ {config.video.fps} fps</span></div>
                  {!activeSession && (
                    <div className="sl-quick-go">
                      <button type="button" className="sl-go-btn sl-go-live" onClick={openGoLive} disabled={!canWrite || busy || !engineReady || !activeInfo?.ready}><Radio size={13} />Go Live</button>
                      <button type="button" className="sl-go-btn" onClick={() => void launch({ live: false, record: true })} disabled={!canWrite || busy || !engineReady}><Circle size={12} fill="currentColor" />Record</button>
                    </div>
                  )}
                </div>

                <section className="sl-card">
                  <div className="sl-card-head"><strong>Creator tools</strong><span>Widgets draw on the canvas</span></div>
                  <div className="sl-tool-grid">
                    <button type="button" className="sl-tool" onClick={() => addWidgetSource('alert')} disabled={!canWrite}><Sparkles size={13} /><span>Alert Box</span></button>
                    <button type="button" className="sl-tool" onClick={() => addWidgetSource('goal')} disabled={!canWrite}><DollarSign size={13} /><span>Goal Bar</span></button>
                    <button type="button" className="sl-tool" onClick={() => addWidgetSource('countdown')} disabled={!canWrite}><Timer size={13} /><span>Countdown</span></button>
                    <button type="button" className="sl-tool" onClick={() => addWidgetSource('chat')} disabled={!canWrite}><MessageSquare size={13} /><span>Chat Box</span></button>
                    <button type="button" className="sl-tool" onClick={addTextSource} disabled={!canWrite}><TypeIcon size={13} /><span>Overlay text</span></button>
                    <button type="button" className="sl-tool" onClick={() => { setSlRailActive('scenes'); scrollToPanel('scenes'); }}><Layers size={13} /><span>Scenes</span></button>
                  </div>
                </section>

                <section className="sl-card">
                  <div className="sl-card-head"><strong>Stream labels</strong><span>Live from this studio</span></div>
                  <dl className="sl-labels">
                    <div><dt>Latest event</dt><dd>{alertLog[0] ? `${alertLog[0].title} · ${alertLog[0].subtitle}` : 'No local events yet'}</dd></div>
                    <div><dt>Stream timer</dt><dd>{activeSession ? formatClock(elapsedSec) : '00:00 · offline'}</dd></div>
                    <div><dt>Active scene</dt><dd>{activeScene?.name || '—'}</dd></div>
                    <div><dt>Goal bar</dt><dd>{goalSources[0] ? `${goalSources[0].widgetLabel || 'Goal'}: ${goalSources[0].widgetValue ?? 0} / ${goalSources[0].widgetTarget ?? 1}` : 'No Goal Bar in this scene'}</dd></div>
                    <div><dt>Local chat</dt><dd>{activeChatSource ? `${(activeChatSource.chatMessages || []).length} message(s)` : 'No Chat Box in this scene'}</dd></div>
                  </dl>
                </section>

                <section className="sl-card">
                  <div className="sl-card-head"><strong>Goals &amp; counters</strong><button type="button" className="sl-link" onClick={() => addWidgetSource('goal')} disabled={!canWrite}><Plus size={12} />Add goal</button></div>
                  {goalSources.length === 0 ? (
                    <p className="sl-note">Add a Goal Bar to show follower, subscriber or donation goals on the canvas. Update counters here by hand; real tips and follows are not connected.</p>
                  ) : goalSources.map((g) => (
                    <div key={g.id} className="sl-goal">
                      <input className="input input-sm" value={g.widgetLabel || ''} disabled={!canWrite} onChange={(e) => updateGoal(g.id, { widgetLabel: e.target.value.slice(0, 40) })} aria-label={`${g.name} label`} placeholder="Goal label" />
                      <div className="sl-goal-row">
                        <input className="input input-sm" type="number" min={0} value={Number(g.widgetValue) || 0} disabled={!canWrite} onChange={(e) => updateGoal(g.id, { widgetValue: Math.max(0, Number(e.target.value) || 0) })} aria-label={`${g.name} current value`} />
                        <span>/</span>
                        <input className="input input-sm" type="number" min={1} value={Number(g.widgetTarget) || 1} disabled={!canWrite} onChange={(e) => updateGoal(g.id, { widgetTarget: Math.max(1, Number(e.target.value) || 1) })} aria-label={`${g.name} target value`} />
                        <button type="button" className="sl-mini-btn" onClick={() => updateGoal(g.id, { widgetValue: Math.max(0, (Number(g.widgetValue) || 0) + 1) })} disabled={!canWrite} title="Add 1 to this counter">+1</button>
                      </div>
                    </div>
                  ))}
                </section>

                <section className="sl-card">
                  <div className="sl-card-head"><strong>Theme &amp; overlay</strong><span>Streamlabs Mode accent</span></div>
                  <div className="sl-theme-row">
                    <label className="sl-color-field"><span>Accent</span><input type="color" value={modeLayout.accent} onChange={(e) => updateLayout((l) => ({ ...l, accent: e.target.value }))} aria-label="Creator accent color" /></label>
                    <button type="button" className="sl-btn" onClick={() => { updateLayout((l) => ({ ...l, hidden: [], rightCollapsed: false })); toast.info('Showing all overlay and output docks.'); }}><LayoutGrid size={13} />Show all docks</button>
                    <button type="button" className="sl-btn" onClick={addTextSource} disabled={!canWrite}><TypeIcon size={13} />Overlay text</button>
                  </div>
                  <p className="sl-note">The accent colors the creator panels and new Alert / Chat widgets. Edit each source's colors in Source Properties. Overlay assets are the local Alert Box, Goal Bar, Countdown and Chat Box widgets.</p>
                </section>

                <section className="sl-card">
                  <div className="sl-card-head"><strong>Advanced tools</strong><span>Shared with OBS Studio Mode</span></div>
                  <div className="sl-adv-grid">
                    <button type="button" className="sl-btn" onClick={() => setTemplateOpen(true)}><LayoutTemplate size={13} />Templates</button>
                    <button type="button" className="sl-btn" onClick={() => exportCollection()}><FileJson size={13} />Export collection</button>
                    <button type="button" className="sl-btn" onClick={() => collectionInputRef.current?.click()}><FolderOpen size={13} />Import collection</button>
                    <button type="button" className="sl-btn" onClick={toggleMultiview}><LayoutGrid size={13} />Multiview</button>
                    <button type="button" className="sl-btn" onClick={() => void toggleProjector()}><Maximize2 size={13} />Projector</button>
                    <button type="button" className="sl-btn" onClick={() => setShortcutsOpen(true)}><Keyboard size={13} />Shortcuts</button>
                    <button type="button" className="sl-btn" onClick={() => setPluginsOpen(true)}><Puzzle size={13} />Plug-ins</button>
                    <button type="button" className="sl-btn" onClick={() => { setSettingsTab('workspace'); setSettingsOpen(true); }}><SettingsIcon size={13} />Layouts &amp; docks</button>
                  </div>
                  <p className="sl-note">OBS menu features such as scene collections, profiles, filters, Multiview and Projector stay available here and in the dock list.</p>
                </section>
              </div>
            )}

            {modeLayout.creatorTab === 'activity' && (
              <div className="sl-tab-pane" data-testid="sl-tab-activity">
                <section className="sl-card">
                  <div className="sl-card-head"><strong>Test alerts</strong><span>Draws on the Alert Box widget</span></div>
                  <div className="sl-alert-tests">
                    {(['follow', 'sub', 'member', 'donation', 'raid'] as const).map((kind) => (
                      <button key={kind} type="button" className="sl-btn" onClick={() => triggerAlertKind(kind)} disabled={!canWrite}>
                        {kind === 'follow' ? <><Heart size={13} />Follow</> : kind === 'sub' ? <><UserCheck size={13} />Sub</> : kind === 'member' ? <><Shield size={13} />Member</> : kind === 'donation' ? <><DollarSign size={13} />Tip</> : <><Sparkles size={13} />Raid</>}
                      </button>
                    ))}
                  </div>
                  <p className="sl-note">Test buttons fire real local alerts on the Program Alert Box. Twitch, YouTube, Kick and Streamlabs webhooks are not connected, so real follows, subs, memberships and tips do not arrive here.</p>
                </section>
                <section className="sl-card">
                  <div className="sl-card-head"><strong>Event list</strong><span>{alertLog.length} local event(s)</span></div>
                  {alertLog.length === 0 ? <p className="sl-note">No events yet. Run a test alert above or send a local chat message.</p> : (
                    <div className="sl-event-list">
                      {alertLog.slice(0, 12).map((ev, i) => (
                        <div key={`${ev.at}_${i}`} className="sl-event-row">
                          <span className="st-alert-dot" style={{ background: ev.accent }} />
                          <span className="grow"><strong>{ev.title}</strong><small>{ev.subtitle}</small></span>
                          <span className="mono-small">{new Date(ev.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
                <section className="sl-card">
                  <div className="sl-card-head"><strong>Recent sessions</strong><span>This server run</span></div>
                  {recentTop.length === 0 ? <p className="sl-note">No stream or recording sessions yet in this server run.</p> : (
                    <div className="sl-event-list">
                      {recentTop.slice(0, 5).map((s) => (
                        <div key={s.id} className="sl-event-row">
                          <span className={cx('st-hist-dot', s.status === 'error' && 'err')} />
                          <span className="grow"><strong>{sessionKindLabel(s)}</strong><small>{s.width}×{s.height} · {typeof s.elapsedMs === 'number' ? formatClock(s.elapsedMs / 1000) : 'ended'}{s.recordingAsset ? ` · ${formatBytes(s.recordingAsset.size)}` : ''}</small></span>
                          <span className="mono-small">{new Date(s.startedAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
                <section className="sl-card">
                  <div className="sl-card-head"><strong>Viewer activity</strong><span>Not connected</span></div>
                  <p className="sl-note">Viewer count and platform viewer activity need a Twitch, YouTube or Streamlabs account connection. This studio does not connect to those services. Local alerts and sessions appear above.</p>
                </section>
              </div>
            )}

            {modeLayout.creatorTab === 'alerts' && (
              <div className="sl-tab-pane" data-testid="sl-tab-alerts">
                <section className="sl-card">
                  <div className="sl-card-head"><strong>Alert Box</strong><span>{alertSources.length > 0 ? `${alertSources.length} in scene` : 'Not in this scene'}</span></div>
                  {alertSources.length === 0 ? (
                    <><p className="sl-note">The Alert Box is invisible until an alert fires. Add one to the active scene to show follows, subs, memberships, tips and raids.</p><button type="button" className="sl-btn sl-btn-accent" onClick={() => addWidgetSource('alert')} disabled={!canWrite}><Plus size={13} />Add Alert Box</button></>
                  ) : (
                    <>
                      <div className="sl-field-row">
                        <label className="sl-color-field"><span>Alert accent</span><input type="color" value={alertSources[0].widgetAccent || '#ff2333'} disabled={!canWrite} onChange={(e) => patchSource(alertSources[0].id, { widgetAccent: e.target.value })} aria-label="Alert accent color" /></label>
                        <button type="button" className="sl-btn" onClick={() => triggerAlertKind('member')} disabled={!canWrite}><Sparkles size={13} />Test membership</button>
                      </div>
                      <p className="sl-note">Configure the Alert Box text, colors and position in Source Properties. Follow, subscriber, membership, tip and raid test buttons are in Activity.</p>
                    </>
                  )}
                </section>
                <section className="sl-card">
                  <div className="sl-card-head"><strong>Donation &amp; follower goals</strong><span>{goalSources.length} goal bar(s)</span></div>
                  {goalSources.length === 0 ? <p className="sl-note">No Goal Bar in this scene. Add one for a follower goal, donation goal or counter.</p> : goalSources.map((g) => (
                    <div key={g.id} className="sl-goal">
                      <input className="input input-sm" value={g.widgetLabel || ''} disabled={!canWrite} onChange={(e) => updateGoal(g.id, { widgetLabel: e.target.value.slice(0, 40) })} aria-label={`${g.name} label`} />
                      <div className="sl-goal-row">
                        <input className="input input-sm" type="number" min={0} value={Number(g.widgetValue) || 0} disabled={!canWrite} onChange={(e) => updateGoal(g.id, { widgetValue: Math.max(0, Number(e.target.value) || 0) })} aria-label={`${g.name} current value`} />
                        <span>/</span>
                        <input className="input input-sm" type="number" min={1} value={Number(g.widgetTarget) || 1} disabled={!canWrite} onChange={(e) => updateGoal(g.id, { widgetTarget: Math.max(1, Number(e.target.value) || 1) })} aria-label={`${g.name} target value`} />
                        <button type="button" className="sl-mini-btn" onClick={() => updateGoal(g.id, { widgetValue: Math.max(0, (Number(g.widgetValue) || 0) + 1) })} disabled={!canWrite}>+1</button>
                      </div>
                    </div>
                  ))}
                  <button type="button" className="sl-btn" onClick={() => addWidgetSource('goal')} disabled={!canWrite}><Plus size={13} />Add Goal Bar</button>
                </section>
                <section className="sl-card">
                  <div className="sl-card-head"><strong>Countdown timers</strong><span>{countdownSources.length} timer(s)</span></div>
                  {countdownSources.length === 0 ? <p className="sl-note">No Countdown Timer in this scene. Add one for a starting-soon timer.</p> : countdownSources.map((c) => (
                    <div key={c.id} className="sl-timer-row">
                      <span className="truncate grow">{c.widgetLabel || c.name}</span>
                      <button type="button" className="sl-mini-btn" onClick={() => patchSource(c.id, { widgetEndsAt: Date.now() + (Number(c.widgetTarget) || 300) * 1000 })} disabled={!canWrite}><RotateCcw size={11} />Restart</button>
                      <button type="button" className="sl-mini-btn" onClick={() => { const target = Number(c.widgetTarget) || 300; const base = Math.max(Date.now(), Number(c.widgetEndsAt) || 0); patchSource(c.id, { widgetTarget: target + 60, widgetEndsAt: base + 60000 }); }} disabled={!canWrite}>+1 min</button>
                    </div>
                  ))}
                  <button type="button" className="sl-btn" onClick={() => addWidgetSource('countdown')} disabled={!canWrite}><Plus size={13} />Add Countdown</button>
                </section>
              </div>
            )}

            {modeLayout.creatorTab === 'chat' && (
              <div className="sl-tab-pane" data-testid="sl-tab-chat">
                {!sceneChatSource ? (
                  <section className="sl-card">
                    <div className="sl-card-head"><strong>Chat Box</strong><span>Not in this scene</span></div>
                    <p className="sl-note">Add a local Chat Box widget to draw chat messages on the canvas. Messages stay in this browser. Twitch, YouTube and Streamlabs chat services are not connected.</p>
                    <button type="button" className="sl-btn sl-btn-accent" onClick={() => addWidgetSource('chat')} disabled={!canWrite}><MessageSquare size={13} />Add Chat Box widget</button>
                  </section>
                ) : (
                  <>
                    <section className="sl-card">
                      <div className="sl-card-head"><strong>Local Chat Box</strong><span>{(sceneChatSource.chatMessages || []).length} message(s)</span></div>
                      <div className="sl-widget-tests-row">
                        <button type="button" className="sl-mini-btn" onClick={() => clearChatMessages(sceneChatSource.id)} disabled={!canWrite || !(sceneChatSource.chatMessages || []).length}><Trash2 size={11} />Clear chat</button>
                        <button type="button" className="sl-mini-btn" onClick={() => triggerAlertKind('follow')} disabled={!canWrite}><Sparkles size={11} />Test alert</button>
                      </div>
                      {(sceneChatSource.chatMessages || []).length === 0 ? <p className="sl-note">No messages yet. Send one below to test the Chat Box in the preview and output.</p> : (
                        <div className="sl-chat-list" data-testid="sl-chat-list">
                          {(sceneChatSource.chatMessages || []).slice(-12).map((m) => (
                            <div key={m.id} className={cx('sl-chat-row', modeLayout.blockedChatUsers.some((u) => u.toLowerCase() === m.user.toLowerCase()) && 'is-blocked')}>
                              <span className="sl-chat-user" style={{ color: m.accent }}>{m.user}</span>
                              <span className="sl-chat-text grow">{m.text}</span>
                              <button type="button" className="sl-chat-act" title={`Block ${m.user} locally`} onClick={() => toggleBlockedUser(m.user)} disabled={!canWrite}>Block</button>
                              <button type="button" className="sl-chat-act" title="Delete this message" onClick={() => deleteChatMessage(sceneChatSource.id, m.id)} disabled={!canWrite}><Trash2 size={11} /></button>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                    <section className="sl-card">
                      <div className="sl-card-head"><strong>Send local message</strong><span>Moderation tools</span></div>
                      <div className="sl-send-form">
                        <input className="input input-sm" value={chatUser} onChange={(e) => setChatUser(e.target.value.slice(0, 24))} placeholder="User name" aria-label="Local chat user name" disabled={!canWrite} />
                        <input className="input input-sm grow" value={chatText} onChange={(e) => setChatText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') sendChatMessage(sceneChatSource.id); }} placeholder="Write a local chat message" aria-label="Local chat message" disabled={!canWrite} />
                        <button type="button" className="sl-btn sl-btn-accent" onClick={() => sendChatMessage(sceneChatSource.id)} disabled={!canWrite || !chatText.trim()}><Send size={12} />Send</button>
                      </div>
                      <label className="sl-check"><input type="checkbox" checked={modeLayout.chatBot} onChange={(e) => updateLayout((l) => ({ ...l, chatBot: e.target.checked }))} /><span>Local chat bot answers <code>!hello</code>, <code>!goal</code> and <code>!commands</code></span></label>
                      <button type="button" className="sl-mini-btn" onClick={() => toggleBlockedUser(chatUser)} disabled={!canWrite || !chatUser.trim()}><Shield size={11} />{modeLayout.blockedChatUsers.some((u) => u.toLowerCase() === chatUser.trim().toLowerCase()) ? 'Unblock' : 'Block'} “{chatUser.trim() || 'user'}”</button>
                      {modeLayout.blockedChatUsers.length > 0 && (
                        <div className="sl-blocked-list">
                          <span className="sl-note">Blocked locally:</span>
                          {modeLayout.blockedChatUsers.map((u) => <button key={u} type="button" className="sl-chip" onClick={() => toggleBlockedUser(u)} title="Click to unblock">{u} ×</button>)}
                        </div>
                      )}
                      <p className="sl-note">Local widget and moderation only. Blocked users cannot post through this form. Real platform chat, moderation APIs and chatbot connections are not included.</p>
                    </section>
                  </>
                )}
              </div>
            )}

            {modeLayout.creatorTab === 'health' && (
              <div className="sl-tab-pane" data-testid="sl-tab-health">
                <section className="sl-card">
                  <div className="sl-card-head"><strong>Stream health</strong><span className={cx('sl-health-pill', activeSession?.live && 'live')}>{!activeSession ? 'Offline' : activeSession.live ? (activeSession.stats?.speed && activeSession.stats.speed < 0.95 ? 'Low encoder speed' : activeSession.stats?.fps && activeSession.stats.fps < config.video.fps * 0.8 ? 'Low frame rate' : activeSession.stats ? 'Good' : 'Starting…') : 'Recording'}</span></div>
                  <div className="sl-health-grid">
                    <div><span>Output</span><strong>{config.video.width}×{config.video.height} @ {config.video.fps} fps</strong></div>
                    <div><span>Encoder</span><strong>{config.video.encoder === 'h264_nvenc' ? 'NVENC' : 'x264'} · {config.video.bitrateKbps} kbps</strong></div>
                    <div><span>Render FPS</span><strong>{renderFps} fps</strong></div>
                    <div><span>Encoder FPS</span><strong>{activeSession?.live && activeSession.stats?.fps ? activeSession.stats.fps.toFixed(1) : '—'}</strong></div>
                    <div><span>Upload bitrate</span><strong>{activeSession?.live && activeSession.stats?.bitrateKbps ? formatKbps(activeSession.stats.bitrateKbps) : '—'}</strong></div>
                    <div><span>Encoder speed</span><strong>{activeSession?.live && activeSession.stats?.speed ? `${activeSession.stats.speed.toFixed(2)}×` : '—'}</strong></div>
                    <div><span>Dropped frames</span><strong>{activeSession?.live ? (activeSession.stats?.dropFrames ?? 0) : '—'}</strong></div>
                    <div><span>Network</span><strong>{activeSession?.live ? `${connectedDestinations}/${programDestinations.length} live target(s)` : 'Offline'}</strong></div>
                    <div><span>CPU load</span><strong>{sysStats?.cpu ? `${Number(sysStats.cpu.load || 0).toFixed(2)} · ${sysStats.cpu.cores} threads` : '—'}</strong></div>
                    <div><span>Memory</span><strong>{sysStats?.memory ? `${formatBytes(sysStats.memory.used)} / ${formatBytes(sysStats.memory.total)}` : '—'}</strong></div>
                    <div><span>Session time</span><strong>{activeSession ? formatClock(elapsedSec) : '00:00'}</strong></div>
                    <div><span>Sent</span><strong>{activeSession ? formatBytes(activeSession.bytesIn || 0) : '—'}</strong></div>
                  </div>
                  {alertLog.length >= 0 && notice && <InfoNote tone="red">{notice}</InfoNote>}
                </section>
                <section className="sl-card">
                  <div className="sl-card-head"><strong>Multistream</strong><button type="button" className="sl-link" onClick={openGoLive} disabled={!canWrite || Boolean(activeSession)}><Plus size={12} />Targets</button></div>
                  {config.destinations.length === 0 ? <p className="sl-note">No targets yet. Add up to six RTMP / RTMPS targets to multistream from one FFmpeg encode.</p> : (
                    <div className="sl-ms-list">
                      {config.destinations.map((d) => (
                        <label key={d.id} className={cx('sl-ms-row', d.enabled === false && 'off')}>
                          <input type="checkbox" checked={d.enabled !== false} disabled={!canWrite || Boolean(activeSession)} onChange={() => toggleDestination(d.id)} aria-label={`Enable ${d.name || 'target'}`} />
                          <span className="truncate grow">{d.name || 'RTMP target'}</span>
                          <span className="mono-small truncate">{safeHost(d.url) || 'no URL'}</span>
                        </label>
                      ))}
                    </div>
                  )}
                  <div className="sl-meta-row"><span>{enabledDestinations.length} enabled</span><span>{config.destinations.length}/6 saved</span></div>
                  <div className="sl-quick-go">
                    {activeSession ? (
                      <button type="button" className="sl-go-btn sl-stop" onClick={() => void stopStream()} disabled={busy}><Square size={11} fill="currentColor" />{busy ? 'Stopping…' : 'End stream'}</button>
                    ) : (
                      <button type="button" className="sl-go-btn sl-go-live" onClick={openGoLive} disabled={!canWrite || busy || !engineReady || !activeInfo?.ready}><Radio size={13} />Go Live</button>
                    )}
                  </div>
                  <p className="sl-note">The first enabled target is primary. If another target fails, the remaining outputs keep streaming. Viewer count and platform health are not connected.</p>
                </section>
                <section className="sl-card">
                  <div className="sl-card-head"><strong>Shared engine</strong><span>Both modes use this project</span></div>
                  <p className="sl-note">OBS Studio Mode and Streamlabs Mode share one set of scenes, sources, filters, mixer channels, transitions, destinations, recording settings, profiles, hotkeys and plug-in status. Switching interface never copies stream keys. VTuber Studio output can be added with Window Capture; a direct VTuber source and stream automation rules are not built yet.</p>
                  <div className="sl-adv-grid"><button type="button" className="sl-btn" onClick={() => { setSettingsTab('workspace'); setSettingsOpen(true); }}><SettingsIcon size={13} />Layout &amp; workspace</button><button type="button" className="sl-btn" onClick={() => setPluginsOpen(true)}><Puzzle size={13} />Plug-in status</button></div>
                </section>
              </div>
            )}
          </div>
        </aside>
      </div>

      {!slView && (
        <footer className="st-statusbar" data-testid="obs-statusbar" aria-label="OBS Studio Mode status bar">
          <span className={cx('st-sb-state', activeSession && 'live')}>{activeSession ? <span className="st-live-dot" /> : <span className="st-idle-dot" />}{activeSession ? (activeSession.live && activeSession.record ? 'LIVE + REC' : activeSession.live ? 'LIVE' : 'REC') : 'OFFLINE'}</span>
          <span>CPU load {sysStats?.cpu ? `${Number(sysStats.cpu.load || 0).toFixed(2)} / ${sysStats.cpu.cores} threads` : '—'}</span>
          <span>FPS {renderFps}</span>
          <span>Dropped {activeSession?.live ? (activeSession.stats?.dropFrames ?? 0) : 0}</span>
          <span>Bitrate {activeSession?.live && activeSession.stats?.bitrateKbps ? formatKbps(activeSession.stats.bitrateKbps) : '0 kbps'}</span>
          <span>Duration {formatClock(elapsedSec)}</span>
          <span className="grow st-sb-conn">{activeSession?.live ? `Connection: ${connectedDestinations}/${programDestinations.length} target(s) · ${activeSession.destinationHost || 'RTMP'}` : activeSession ? 'Connection: local recording' : 'Connection: offline'}</span>
          <span>{activeProfileLabel} · {config.video.width}×{config.video.height} @ {config.video.fps}</span>
        </footer>
      )}

      {layoutOpen && (
        <>
          <div className="st-layout-scrim" onClick={() => setLayoutOpen(false)} aria-hidden="true" />
          <aside className="st-layout-drawer" data-testid="layout-drawer" aria-label="Panel layout editor">
            <div className="st-ld-head">
              <div>
                <span className="st-ld-eyebrow">PANEL LAYOUT</span>
                <strong>{interfaceMode === 'obs' ? 'OBS Studio Mode' : 'Streamlabs Mode'} workspace</strong>
              </div>
              <button type="button" className="st-icon-btn" onClick={() => setLayoutOpen(false)} title="Close panel layout (Esc)" aria-label="Close panel layout"><X size={15} /></button>
            </div>
            <div className="st-ld-mode">{modeSelector(true)}</div>
            <div className="st-ld-scroll">
              <p className="st-hint">Pick the panels you want, then drag them between <strong>Left side</strong>, <strong>Right side</strong> and <strong>Bottom toolbar</strong>. Use the arrows to change their order, the eye to show or hide them, and the box icon to float or dock them. Changes apply live and save in this browser.</p>
              <div className="st-ld-quick">
                <button type="button" className="btn btn-sm" onClick={showAllPanels} title="Show every hidden panel in its dock"><Eye size={12} />Show all</button>
                <button type="button" className="btn btn-sm" onClick={() => updateLayout((l) => ({ ...l, floating: [] }))} disabled={modeLayout.floating.length === 0} title="Dock every floating panel back into its dock zone"><PanelLeftClose size={12} />Dock floating</button>
                <button type="button" className="btn btn-sm" onClick={() => resetCurrentLayout(interfaceMode)} title="Reset this interface to its default panel layout"><RotateCcw size={12} />Reset layout</button>
              </div>

              <div className="st-ld-zones">
                {DOCK_ZONES.map((zone) => {
                  const ids = panelsInZone(modeLayout, zone.id, { includeHidden: true, includeFloating: true });
                  const visibleIds = ids.filter((id) => !modeLayout.hidden.includes(id) && !modeLayout.floating.includes(id));
                  return (
                    <section
                      key={zone.id}
                      className={cx('st-ld-zone', `zone-${zone.id}`)}
                      data-testid={`layout-zone-${zone.id}`}
                      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const raw = layoutDragId || e.dataTransfer.getData('text/plain');
                        if (STUDIO_PANELS.some((p) => p.id === raw)) setPanelZone(raw as StudioPanelId, zone.id);
                        setLayoutDragId(null);
                      }}
                    >
                      <header className="st-ld-zone-head">
                        <strong>{zone.label}</strong>
                        <span className="mono-small">{visibleIds.length} shown · {ids.length} picked</span>
                      </header>
                      {ids.length === 0 && <div className="st-ld-drop">Drag a panel here</div>}
                      {ids.map((id) => {
                        const hidden = modeLayout.hidden.includes(id);
                        const floating = modeLayout.floating.includes(id);
                        const pos = visibleIds.indexOf(id);
                        return (
                          <div
                            key={id}
                            className={cx('st-ld-panel', hidden && 'is-off', floating && 'is-float', layoutDragId === id && 'is-dragging')}
                            draggable
                            data-testid={`layout-panel-${id}`}
                            onDragStart={(e) => {
                              setLayoutDragId(id);
                              try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); } catch { /* older browsers */ }
                            }}
                            onDragEnd={() => setLayoutDragId(null)}
                            onDragOver={(e) => { e.preventDefault(); }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              const raw = layoutDragId || e.dataTransfer.getData('text/plain');
                              if (STUDIO_PANELS.some((p) => p.id === raw) && raw !== id) reorderPanelBefore(raw as StudioPanelId, id);
                              setLayoutDragId(null);
                            }}
                          >
                            <span className="st-ld-grip" title={`Drag ${PANEL_TITLES[id]} to move it`}><GripVertical size={14} /></span>
                            <span className="st-ld-name grow truncate" title={PANEL_TITLES[id]}>{PANEL_TITLES[id]}</span>
                            <select
                              className="st-ld-zone-select"
                              value={zone.id}
                              onChange={(e) => setPanelZone(id, e.target.value as DockZone)}
                              aria-label={`Dock zone for ${PANEL_TITLES[id]}`}
                              title={`Move ${PANEL_TITLES[id]} to another dock`}
                            >
                              {DOCK_ZONES.map((z) => <option key={z.id} value={z.id}>{z.id === 'left' ? 'Left' : z.id === 'right' ? 'Right' : 'Bottom'}</option>)}
                            </select>
                            {hidden && <em className="st-ld-badge">Hidden</em>}
                            {floating && <em className="st-ld-badge float">Floating</em>}
                            <div className="st-ld-actions">
                              <button type="button" className="st-mini-btn" onClick={() => movePanelWithinZone(id, -1)} disabled={hidden || floating || pos <= 0} title={`Move ${PANEL_TITLES[id]} up`} aria-label={`Move ${PANEL_TITLES[id]} up`}><ChevronUp size={12} /></button>
                              <button type="button" className="st-mini-btn" onClick={() => movePanelWithinZone(id, 1)} disabled={hidden || floating || pos < 0 || pos >= visibleIds.length - 1} title={`Move ${PANEL_TITLES[id]} down`} aria-label={`Move ${PANEL_TITLES[id]} down`}><ChevronDown size={12} /></button>
                              <button type="button" className={cx('st-mini-btn', !hidden && 'on')} onClick={() => togglePanelHidden(id)} title={hidden ? `Show ${PANEL_TITLES[id]}` : `Hide ${PANEL_TITLES[id]}`} aria-label={hidden ? `Show ${PANEL_TITLES[id]}` : `Hide ${PANEL_TITLES[id]}`} aria-pressed={!hidden}>{hidden ? <EyeOff size={12} /> : <Eye size={12} />}</button>
                              <button type="button" className={cx('st-mini-btn', floating && 'on')} onClick={() => (floating ? dockPanel(id) : floatPanel(id))} title={floating ? `Dock ${PANEL_TITLES[id]} back in ${zone.label}` : `Float ${PANEL_TITLES[id]} as a movable window`} aria-label={floating ? `Dock ${PANEL_TITLES[id]}` : `Float ${PANEL_TITLES[id]}`} aria-pressed={floating}>{floating ? <PanelLeftClose size={12} /> : <PanelLeftOpen size={12} />}</button>
                            </div>
                          </div>
                        );
                      })}
                    </section>
                  );
                })}
              </div>

              <section className="st-ld-save">
                <div className="st-ld-save-title"><strong>Save this layout</strong><span className="mono-small">Saved layouts: {ui.savedLayouts.filter((s) => s.mode === interfaceMode).length}</span></div>
                <div className="st-ld-save-row">
                  <input
                    className="input input-sm grow"
                    value={layoutName}
                    maxLength={48}
                    placeholder={`${interfaceMode === 'obs' ? 'OBS Studio' : 'Streamlabs'} layout name`}
                    onChange={(e) => setLayoutName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') saveCurrentLayout(); }}
                    aria-label="Workspace layout name"
                  />
                  <button type="button" className="btn btn-sm btn-primary" onClick={saveCurrentLayout} data-testid="drawer-save-layout"><Save size={12} />Save</button>
                </div>
                {ui.savedLayouts.filter((s) => s.mode === interfaceMode).length > 0 && (
                  <div className="st-ld-saved-list">
                    {ui.savedLayouts.filter((s) => s.mode === interfaceMode).map((entry) => (
                      <div key={entry.id} className="st-ld-saved-row">
                        <span className="grow truncate"><strong>{entry.name}</strong></span>
                        <button type="button" className="btn btn-sm btn-soft" onClick={() => applySavedLayout(entry)}>Apply</button>
                        <button type="button" className="st-mini-btn" onClick={() => deleteSavedLayout(entry.id)} title={`Delete layout ${entry.name}`} aria-label={`Delete layout ${entry.name}`}><Trash2 size={11} /></button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="st-ld-io">
                  <button type="button" className="btn btn-sm" onClick={exportWorkspaceLayouts}><Download size={12} />Export layouts</button>
                  <button type="button" className="btn btn-sm" onClick={() => layoutFileRef.current?.click()}><Upload size={12} />Import layouts</button>
                </div>
                {layoutMsg && <p className="st-hint">{layoutMsg}</p>}
              </section>
            </div>
          </aside>
        </>
      )}

      <div className="st-hosts" ref={hostRef} aria-hidden="true" />

      <Modal
        open={settingsOpen}
        onClose={() => { setSettingsOpen(false); setShortcutRecording(false); }}
        title="Settings · Interface and workspace"
        subtitle="Choose the interface mode, set the switch shortcut, arrange docks and save workspace layouts. Both modes share the same streaming config."
        size="lg"
        footer={
          <>
            <div className="muted grow st-modal-foot-note">Switching interface, docking panels or importing layouts never stops a live stream and never copies stream keys.</div>
            <button type="button" className="btn btn-primary" onClick={() => { setSettingsOpen(false); setShortcutRecording(false); }}>Close</button>
          </>
        }
      >
        <div className="st-settings" data-testid="settings-modal">
          <div className="st-settings-tabs" role="tablist" aria-label="Settings sections">
            {([['interface', 'Interface'], ['workspace', 'Workspace & docks'], ['layouts', 'Saved layouts']] as const).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={settingsTab === id} className={cx('st-settings-tab', settingsTab === id && 'active')} onClick={() => { setSettingsTab(id); setShortcutRecording(false); }}>{label}</button>
            ))}
          </div>

          {settingsTab === 'interface' && (
            <div className="st-settings-pane" data-testid="settings-interface">
              <div className="st-mode-cards">
                <button type="button" className={cx('st-mode-card', interfaceMode === 'obs' && 'active')} onClick={() => switchInterfaceMode('obs')} aria-pressed={interfaceMode === 'obs'}>
                  <span className="st-mode-card-name"><Columns2 size={15} />OBS Studio Mode</span>
                  <span className="st-mode-card-sub">Menu bar on top, preview, docked Scenes · Sources · Audio Mixer · Controls, status bar at the bottom.</span>
                  <span className="st-mode-thumb st-thumb-obs" aria-hidden="true"><i /><i /><i /><i /><i /></span>
                  {interfaceMode === 'obs' && <span className="st-mode-card-on"><Check size={12} />Current mode</span>}
                </button>
                <button type="button" className={cx('st-mode-card', interfaceMode === 'streamlabs' && 'active')} onClick={() => switchInterfaceMode('streamlabs')} aria-pressed={interfaceMode === 'streamlabs'}>
                  <span className="st-mode-card-name"><Sparkles size={15} />Streamlabs Mode</span>
                  <span className="st-mode-card-sub">Icon sidebar, top toolbar, activity feed, compact Scenes / Sources / Mixer docks and a Creator Dashboard side panel.</span>
                  <span className="st-mode-thumb st-thumb-sl" aria-hidden="true"><i /><i /><i /><i /><i /><i /></span>
                  {interfaceMode === 'streamlabs' && <span className="st-mode-card-on"><Check size={12} />Current mode</span>}
                </button>
              </div>
              <InfoNote>
                Switching writes the current workspace layout, loads the other interface layout and keeps the project. Scenes, sources, filters, mixer channels, transitions, destinations, recording settings, profiles and hotkeys stay shared. OBS Studio Mode's Preview / Program state is restored when you return to OBS.
              </InfoNote>
              <div className="st-settings-row">
                <div className="grow">
                  <div className="label">Switch interface shortcut</div>
                  <div className="field-hint">Press this shortcut anywhere in Broadcast Studio. Use Ctrl, Alt, Shift or Meta with a key, or a function key F1–F12. Default: Shift + I.</div>
                </div>
                <button type="button" className={cx('btn btn-sm', shortcutRecording && 'btn-primary')} onClick={() => setShortcutRecording((v) => !v)} data-testid="shortcut-record">
                  <Keyboard size={13} />{shortcutRecording ? 'Press keys now… (Esc cancels)' : shortcutLabel(ui.modeShortcut)}
                </button>
                <button type="button" className="btn btn-sm" onClick={() => { setUi((prev) => ({ ...prev, modeShortcut: 'shift+i' })); toast.success('Interface switch shortcut reset to Shift + I.'); }} disabled={ui.modeShortcut === 'shift+i'} title="Reset shortcut to Shift + I"><RotateCcw size={12} />Reset</button>
              </div>
            </div>
          )}

          {settingsTab === 'workspace' && (
            <div className="st-settings-pane" data-testid="settings-workspace">
              <p className="st-hint">Workspace settings apply to <strong>{interfaceMode === 'obs' ? 'OBS Studio Mode' : 'Streamlabs Mode'}</strong> only. Drag the splitters in the studio to resize panels too.</p>
              <div className="st-ws-sliders">
                <label className="field">
                  <div className="range-head"><span className="label">Preview size</span><span className="range-value mono">{modeLayout.previewPct}%</span></div>
                  <input type="range" className="st-slider" min={50} max={100} step={1} value={modeLayout.previewPct} onChange={(e) => updateLayout((l) => ({ ...l, previewPct: Number(e.target.value) }))} aria-label="Preview size percent" />
                </label>
                <label className="field">
                  <div className="range-head"><span className="label">Dock panel height</span><span className="range-value mono">{modeLayout.dockHeight} px</span></div>
                  <input type="range" className="st-slider" min={170} max={480} step={5} value={modeLayout.dockHeight} onChange={(e) => updateLayout((l) => ({ ...l, dockHeight: Number(e.target.value) }))} aria-label="Dock panel height" />
                </label>
                {slView && (
                  <label className="field">
                    <div className="range-head"><span className="label">Creator sidebar width</span><span className="range-value mono">{modeLayout.rightWidth} px</span></div>
                    <input type="range" className="st-slider" min={280} max={540} step={5} value={modeLayout.rightWidth} onChange={(e) => updateLayout((l) => ({ ...l, rightWidth: Number(e.target.value) }))} aria-label="Creator sidebar width" />
                  </label>
                )}
              </div>
              <div className="st-settings-row">
                {slView ? (
                  <>
                    <button type="button" className={cx('btn btn-sm', modeLayout.railCollapsed && 'btn-primary')} onClick={() => updateLayout((l) => ({ ...l, railCollapsed: !l.railCollapsed }))}><PanelLeftClose size={13} />{modeLayout.railCollapsed ? 'Expand icon sidebar' : 'Collapse icon sidebar'}</button>
                    <button type="button" className={cx('btn btn-sm', modeLayout.rightCollapsed && 'btn-primary')} onClick={() => updateLayout((l) => ({ ...l, rightCollapsed: !l.rightCollapsed }))}><Columns2 size={13} />{modeLayout.rightCollapsed ? 'Show creator sidebar' : 'Collapse creator sidebar'}</button>
                  </>
                ) : (
                  <button type="button" className={cx('btn btn-sm', modeLayout.rightCollapsed && 'btn-primary')} onClick={() => updateLayout((l) => ({ ...l, rightCollapsed: !l.rightCollapsed }))}><Columns2 size={13} />{modeLayout.rightCollapsed ? 'Show extra docks' : 'Collapse extra docks'}</button>
                )}
                <button type="button" className="btn btn-sm" onClick={() => resetCurrentLayout()}><RotateCcw size={13} />Reset this mode to default</button>
              </div>
              <div className="st-ws-docks">
                <div className="st-ws-docks-head"><strong>Panels &amp; docks</strong><span>Pick panels, drag them between the Left side, Right side and Bottom toolbar, or float and hide them in the Panel Layout editor.</span></div>
                <div className="st-ws-zone-summary" data-testid="ws-zone-summary">
                  {DOCK_ZONES.map((zone) => (
                    <div key={zone.id} className="st-ws-zone-card">
                      <span>{zone.label}</span>
                      <strong>{panelsInZone(modeLayout, zone.id).length} shown</strong>
                      <small className="truncate">{panelsInZone(modeLayout, zone.id).map((id) => PANEL_TITLES[id]).join(', ') || 'Empty'}</small>
                    </div>
                  ))}
                </div>
                <div className="st-ws-zone-actions">
                  <button type="button" className="btn btn-primary" onClick={() => { setSettingsOpen(false); setLayoutOpen(true); }} data-testid="open-layout-from-settings"><LayoutGrid size={13} />Open Panel Layout</button>
                  <span className="st-hint">{modeLayout.floating.length} floating · {modeLayout.hidden.length} hidden</span>
                </div>
              </div>
            </div>
          )}

          {settingsTab === 'layouts' && (
            <div className="st-settings-pane" data-testid="settings-layouts">
              <div className="st-settings-row">
                <label className="field grow">
                  <span className="label">Save current {interfaceMode === 'obs' ? 'OBS Studio' : 'Streamlabs'} workspace layout</span>
                  <input className="input input-sm" value={layoutName} maxLength={48} placeholder={`${interfaceMode === 'obs' ? 'OBS Studio' : 'Streamlabs'} layout ${ui.savedLayouts.filter((s) => s.mode === interfaceMode).length + 1}`} onChange={(e) => setLayoutName(e.target.value)} aria-label="Workspace layout name" />
                </label>
                <button type="button" className="btn btn-primary" onClick={saveCurrentLayout} data-testid="save-layout"><Save size={13} />Save layout</button>
              </div>
              <div className="st-settings-row">
                <button type="button" className="btn btn-sm" onClick={exportWorkspaceLayouts}><Download size={13} />Export workspace layouts (.json)</button>
                <button type="button" className="btn btn-sm" onClick={() => layoutFileRef.current?.click()}><Upload size={13} />Import workspace layouts…</button>
                <button type="button" className="btn btn-sm" onClick={() => { resetCurrentLayout('obs'); resetCurrentLayout('streamlabs'); }}><RotateCcw size={13} />Reset both defaults</button>
              </div>
              <p className="st-hint">Saved layouts store dock zones (Left, Right, Bottom), panel visibility, floating positions, order, preview size, bottom dock height, sidebar state, creator tab and Streamlabs accent. Export includes the current OBS and Streamlabs layouts and all saved layouts. Import replaces the current layouts and adds saved layouts. Scenes, sources, stream keys and mixer data are never in a workspace file and do not change on import.</p>
              {layoutMsg && <InfoNote>{layoutMsg}</InfoNote>}
              <div className="st-ws-layouts">
                {ui.savedLayouts.length === 0 ? (
                  <p className="st-hint">No saved layouts yet. Name the current arrangement and choose <strong>Save layout</strong>.</p>
                ) : ui.savedLayouts.map((entry) => (
                  <div key={entry.id} className="st-ws-layout-row" data-testid={`saved-layout-${entry.name}`}>
                    <span className={cx('st-ws-mode-chip', entry.mode)}>{entry.mode === 'obs' ? 'OBS' : 'Streamlabs'}</span>
                    <span className="grow truncate"><strong>{entry.name}</strong><small>Preview {entry.layout.previewPct}% · docks {entry.layout.dockOrder.length - entry.layout.hidden.length}/{entry.layout.dockOrder.length} · {new Date(entry.savedAt).toLocaleString()}</small></span>
                    <button type="button" className="btn btn-sm btn-soft" onClick={() => applySavedLayout(entry)}>Apply</button>
                    <button type="button" className="st-mini-btn" onClick={() => deleteSavedLayout(entry.id)} title={`Delete layout ${entry.name}`} aria-label={`Delete layout ${entry.name}`}><Trash2 size={12} /></button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>

      <AssetPicker
        open={picker.open}
        onClose={() => setPicker((p) => ({ ...p, open: false }))}
        onPick={onPickedAsset}
        kinds={picker.mode === 'image' ? ['image', 'gif'] : ['video']}
        title={picker.mode === 'image' ? 'Choose an image or GIF' : 'Choose a video file'}
        projectId={activeProjectId || null}
      />

      <Modal
        open={goLiveOpen}
        onClose={() => { if (!busy) setGoLiveOpen(false); }}
        title="Go Live · Multistream"
        subtitle="Send one Program to up to six RTMP / RTMPS targets at the same time. FFmpeg encodes H.264/AAC once and fans it out with the tee muxer."
        size="xl"
        footer={
          <>
            <div className="muted grow st-modal-foot-note">Stream keys stay in this browser on this PC. They are sent only to the local MODUS server and to the RTMP targets you enable.</div>
            <button type="button" className="btn" onClick={() => setGoLiveOpen(false)} disabled={busy}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={() => void startFromModal()} disabled={busy || !canWrite}>
              {busy ? <Spinner size={14} /> : <Radio size={15} />}
              {busy ? 'Starting…' : modalGoLiveCount > 0 ? `Go Live · ${modalGoLiveCount} target${modalGoLiveCount === 1 ? '' : 's'}` : 'Go Live'}
            </button>
          </>
        }
      >
        <div className="st-form st-golive-form">
          {notice && <InfoNote tone="red">{notice}</InfoNote>}

          <div className="st-golive-sec-head">
            <strong>Targets</strong>
            <span className="mono-small">{targetCountInModal} enabled · {config.destinations.length}/6 saved</span>
          </div>
          {config.destinations.length === 0 ? (
            <div className="st-empty">No targets saved yet. Add Twitch, YouTube, Facebook, Kick or a custom RTMP target below. Add more than one to multistream.</div>
          ) : (
            <div className="st-ms-list" data-testid="target-list">
              {config.destinations.map((d) => (
                <div key={d.id} className={cx('st-ms-row', destDraft.id === d.id && 'editing', d.enabled === false && 'off')}>
                  <input type="checkbox" checked={d.enabled !== false} disabled={!canWrite} onChange={() => toggleDestination(d.id)} aria-label={`Use ${d.name || 'target'} for multistream`} />
                  <div className="grow min-w-0">
                    <div className="row gap-6"><strong className="truncate">{d.name || 'RTMP target'}</strong><span className="st-ms-platform">{d.platform || 'custom'}</span></div>
                    <div className="mono-small truncate">{safeHost(d.url) || 'No URL saved'}{d.key ? ' · key saved' : ' · no key'}</div>
                  </div>
                  <button type="button" className="btn btn-sm" onClick={() => selectSavedDestination(d.id)} disabled={busy}>Edit</button>
                  <button type="button" className="st-icon-btn" onClick={() => deleteSavedDestination(d.id)} disabled={!canWrite || busy} title={`Delete ${d.name || 'target'}`} aria-label={`Delete ${d.name || 'target'}`}><Trash2 size={13} /></button>
                </div>
              ))}
            </div>
          )}

          <div className="st-ms-editor">
            <div className="st-golive-sec-head">
              <strong>{config.destinations.some((d) => d.id === destDraft.id) ? 'Edit target' : 'Add a target'}</strong>
              {config.destinations.some((d) => d.id === destDraft.id) && (
                <button type="button" className="st-link-btn" onClick={() => { setDestDraft(blankDraft('custom')); setNotice(''); }}><Plus size={12} />New target</button>
              )}
            </div>
            <div className="st-grid-2">
              <label className="field">
                <span className="label">Target name</span>
                <input className="input" value={destDraft.name} placeholder={platformPreset.name} onChange={(e) => setDestDraft((d) => ({ ...d, name: e.target.value.slice(0, 60) }))} aria-label="Destination name" />
              </label>
              <label className="field">
                <span className="label">Platform preset</span>
                <div className="st-platforms" role="group" aria-label="Platform preset">
                  {PLATFORM_PRESETS.map((p) => (
                    <button key={p.id} type="button" className={cx('st-platform-btn', destDraft.platform === p.id && 'active')} onClick={() => pickPlatform(p)} aria-pressed={destDraft.platform === p.id}>{p.name}</button>
                  ))}
                </div>
              </label>
            </div>
            <span className="field-hint">{platformPreset.hint}</span>
            <label className="field">
              <span className="label">RTMP server URL</span>
              <input className="input" value={destDraft.url} placeholder="rtmp://live.twitch.tv/app/" onChange={(e) => setDestDraft((d) => ({ ...d, url: e.target.value.slice(0, 500) }))} aria-label="RTMP server URL" autoComplete="off" spellCheck={false} />
              <span className="field-hint">Base URL plus stream key, or a full RTMP URL that already includes the stream name. Do not use spaces or the | symbol.</span>
            </label>
            <label className="field">
              <span className="label">Stream key</span>
              <div className="st-key-row">
                <input className="input" type={showKey ? 'text' : 'password'} value={destDraft.key} placeholder="Paste your stream key" onChange={(e) => setDestDraft((d) => ({ ...d, key: e.target.value.slice(0, 500) }))} aria-label="Stream key" autoComplete="off" spellCheck={false} />
                <button type="button" className="btn btn-sm" onClick={() => setShowKey((v) => !v)} aria-label={showKey ? 'Hide stream key' : 'Show stream key'}>{showKey ? <EyeOff size={13} /> : <Eye size={13} />}{showKey ? 'Hide' : 'Show'}</button>
              </div>
            </label>
            <div className="st-row-actions">
              <button type="button" className="btn btn-soft" onClick={addTargetFromDraft} disabled={!canWrite || busy}><Plus size={13} />{config.destinations.some((d) => d.id === destDraft.id) ? 'Save target changes' : 'Add target to list'}</button>
              <span className="mono-small">Saved targets stay in this browser. The Go Live button also saves a filled-in form and starts.</span>
            </div>
          </div>

          <Toggle checked={goLiveRecord} onChange={setGoLiveRecord} label="Record while live" hint="Save a WebM copy of the Program to the Asset Library when the stream ends." />

          <label className="field">
            <span className="label">Recording name</span>
            <input className="input" value={config.recordingName} placeholder={defaultRecordingName()} onChange={(e) => patchConfig({ recordingName: e.target.value.slice(0, 110) })} aria-label="Recording name in Go Live dialog" />
          </label>

          <p className="st-hint">Every ticked target receives the same H.264/AAC stream from one encoder. The first enabled target is the primary connection: if it fails the session stops with an error. If a later target fails, the others keep streaming and its status shows as failed in the live panel.</p>
        </div>
      </Modal>

      <Modal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        title="MODUS Broadcast Studio shortcuts"
        subtitle="Operate scenes, audio and recording from the keyboard. Shortcuts are off while you type in a field or while another dialog is open."
        size="md"
        footer={<button type="button" className="btn btn-primary" onClick={() => setShortcutsOpen(false)}>Close</button>}
      >
        <div className="st-form">
          {([
            { keys: shortcutLabel(ui.modeShortcut).split(' + '), label: 'Switch between OBS Studio Mode and Streamlabs Mode. The setting is in Settings → Interface and can be changed there.' },
            { keys: ['1', '…', '9'], label: 'Switch to scene 1–9 with the selected transition.' },
            { keys: ['T'], label: 'Take the next scene with the selected transition.' },
            { keys: ['Shift', 'T'], label: 'Cut to the next scene now, without a transition.' },
            { keys: ['O'], label: 'OBS Studio Mode only: turn Studio Mode on or off. In Studio Mode, scene clicks load Preview and do not change the Program.' },
            { keys: ['P'], label: 'OBS Studio Mode only: in Studio Mode, take the Preview scene to Program with the selected transition.' },
            { keys: ['V'], label: 'Open or close the Multiview grid of all scenes.' },
    { keys: ['L'], label: 'Open or close the Panel Layout editor to pick, move, float or hide panels in the Left, Right and Bottom docks.' },
    { keys: ['F'], label: 'Enter or leave full screen application mode. The whole studio fills the screen with no page scroll.' },
            { keys: ['M'], label: 'Mute or unmute the microphone strip.' },
            { keys: ['N'], label: 'Turn microphone monitoring in headphones on or off.' },
            { keys: ['R'], label: 'Start or stop local recording. If a live stream is running, stop it with the Stop button first.' },
            { keys: ['?'], label: 'Open or close this shortcut list.' },
            { keys: ['Esc'], label: 'Exit projector full screen, close this shortcut list or close an open dialog.' },
          ] as { keys: string[]; label: string }[]).map((row) => (
            <div key={row.label} className="row gap-8" style={{ alignItems: 'flex-start', padding: '7px 0', borderBottom: '1px solid var(--line)' }}>
              <span className="row gap-4" style={{ minWidth: 96, flexShrink: 0 }}>
                {row.keys.map((k) => (
                  <kbd key={k} style={{ fontFamily: 'var(--font-mono)', fontSize: 10, lineHeight: 1.4, padding: '2px 6px', borderRadius: 4, border: '1px solid var(--line-2)', background: '#141414', color: '#fff' }}>{k}</kbd>
                ))}
              </span>
              <span className="fs-12 muted grow" style={{ lineHeight: 1.55 }}>{row.label}</span>
            </div>
          ))}
          <p className="st-hint">Transitions and scene changes are drawn into the program canvas, so the preview, recording and live stream use the same switch. Safe-area guides appear in the editor only and are not part of the output.</p>
        </div>
      </Modal>

      <Modal
        open={projectorOpen}
        onClose={() => setProjectorOpen(false)}
        title="Projector"
        subtitle="Show Program or Preview on another screen. Open a pop-out projector window in full screen, or fill this window with the canvas."
        size="md"
        footer={
          <>
            <button type="button" className="btn" onClick={() => setProjectorOpen(false)}>Close</button>
            {projectorMode === 'popout' ? (
              <button type="button" className="btn btn-primary" onClick={launchProjectorPopout}><Tv size={14} />{projectorPopoutOpen ? 'Focus projector window' : 'Open projector window'}</button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => launchProjectorFullscreen(projectorSource)}><Maximize2 size={14} />Go full screen</button>
            )}
          </>
        }
      >
        <div className="st-form st-projector-form" data-testid="projector-dialog">
          {fullscreen && (
            <InfoNote tone="green">
              <span>The canvas is in full screen in this window. Press Esc or the Exit projector button to return to Broadcast Studio.</span>
              <button type="button" className="btn btn-sm" onClick={exitProjectorFullscreen}><Minimize2 size={12} />Exit projector</button>
            </InfoNote>
          )}
          {projectorPopoutOpen && (
            <InfoNote tone="green">
              <span>The pop-out projector window is open. Press Full screen in that window to fill its screen. Press Esc once to leave full screen and again to close the window.</span>
              <span className="row gap-6">
                <button type="button" className="btn btn-sm" onClick={() => { try { projectorPopupRef.current?.focus(); } catch { /* ignore */ } }}>Focus window</button>
                <button type="button" className="btn btn-sm btn-danger" onClick={closeProjectorPopout}><X size={12} />Close projector</button>
              </span>
            </InfoNote>
          )}
          <div className="field">
            <span className="label">Projector source</span>
            <div className="segmented segmented-sm" role="tablist" aria-label="Projector source">
              <button type="button" role="tab" aria-selected={projectorSource === 'program'} className={cx('segmented-item', projectorSource === 'program' && 'active')} onClick={() => setProjectorSource('program')}>Program · on air</button>
              <button type="button" role="tab" aria-selected={studioMode && projectorSource === 'preview'} className={cx('segmented-item', studioMode && projectorSource === 'preview' && 'active')} onClick={() => setProjectorSource('preview')} disabled={!studioMode} title={studioMode ? 'Project the Studio Mode Preview scene' : 'Turn on Studio Mode to project Preview'}>Preview · Studio Mode</button>
            </div>
            {!studioMode && <span className="field-hint">Turn on Studio Mode to project Preview. Program is the scene that goes out live and into recordings.</span>}
          </div>
          <div className="field">
            <span className="label">How to show it</span>
            <div className="segmented segmented-sm" role="tablist" aria-label="Projector display mode">
              <button type="button" role="tab" aria-selected={projectorMode === 'popout'} className={cx('segmented-item', projectorMode === 'popout' && 'active')} onClick={() => setProjectorMode('popout')}>Pop-out window</button>
              <button type="button" role="tab" aria-selected={projectorMode === 'fullscreen'} className={cx('segmented-item', projectorMode === 'fullscreen' && 'active')} onClick={() => setProjectorMode('fullscreen')}>This window · full screen</button>
            </div>
          </div>
          {projectorMode === 'popout' ? (
            <>
              <div className="field">
                <span className="label">Screen</span>
                <div className="row gap-8" style={{ alignItems: 'center' }}>
                  <select
                    className="select input-sm grow"
                    value={projectorScreens.some((s) => s.id === projectorScreenId) ? projectorScreenId : (projectorScreens[0]?.id || 'current')}
                    onChange={(e) => setProjectorScreenId(e.target.value)}
                    aria-label="Projector screen"
                    disabled={projectorScreensBusy || projectorScreens.length < 2}
                  >
                    {projectorScreens.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                  <button type="button" className="btn btn-sm" onClick={() => void refreshProjectorScreens()} disabled={projectorScreensBusy}><RefreshCw size={12} />Refresh screens</button>
                </div>
                {projectorScreensBusy && <span className="field-hint">Asking the browser for connected monitors…</span>}
                {!projectorScreensBusy && projectorScreensMsg && <span className="field-hint">{projectorScreensMsg}</span>}
                {!projectorScreensBusy && !projectorScreensMsg && <span className="field-hint">The pop-out window opens on the screen you pick. Allow display access when the browser asks. You can also drag the pop-out window to any monitor and press Full screen in it.</span>}
              </div>
              <Toggle checked={projectorFullscreen} onChange={setProjectorFullscreen} label="Open the pop-out in full screen" hint="The pop-out fills its screen. Press Esc in the pop-out to leave full screen, or use its Full screen and Close projector buttons." />
            </>
          ) : (
            <p className="st-hint">The projector fills this window with the canvas and hides editor overlays. Press Esc or click <strong>Exit projector</strong> (top right) to return to Broadcast Studio. This uses the screen this window is on; choose Pop-out window to place the projector on another screen.</p>
          )}
          <p className="st-hint">The projector mirrors the live canvas. It does not change what is streamed or recorded. Keep MODUS Broadcast Studio open while a projector is open.</p>
        </div>
      </Modal>

      <Modal
        open={multiviewOpen}
        onClose={() => setMultiviewOpen(false)}
        title="Multiview"
        subtitle="Program, Studio Mode Preview and every scene live in one grid. Red border = Program, amber border = Preview."
        size="xl"
        footer={<button type="button" className="btn btn-primary" onClick={() => setMultiviewOpen(false)}>Close Multiview</button>}
      >
        <div className="st-mv-wrap">
          <canvas ref={setMultiviewCanvasEl} width={1280} height={720} className="st-mv-canvas" data-testid="multiview-canvas" />
        </div>
        <p className="st-hint">The grid shows up to 16 scenes. Close Multiview to release the preview canvases. Scene switching stays in the Scenes dock and with hotkeys 1–9.</p>
      </Modal>

      <Modal
        open={templateOpen}
        onClose={() => setTemplateOpen(false)}
        title="Scene templates"
        subtitle="Start a new collection from a ready-made broadcast layout. Templates use real scenes, text, capture slots and widgets."
        size="xl"
        footer={
          <>
            <div className="muted grow st-modal-foot-note">Templates replace the current scenes. Destinations, stream keys, mixer settings and output settings stay as they are.</div>
            <button type="button" className="btn btn-primary" onClick={() => setTemplateOpen(false)}>Close</button>
          </>
        }
      >
        <div className="st-template-grid" data-testid="template-grid">
          {BROADCAST_PRESETS.map((preset) => (
            <div key={preset.id} className="st-template-card">
              <div>
                <strong>{preset.name}</strong>
                <p>{preset.description}</p>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-soft"
                onClick={() => applyPreset(preset)}
                disabled={!canWrite || Boolean(activeSession)}
                title={activeSession ? 'Stop the active stream or recording before you replace the scenes' : !canWrite ? 'Read-only role' : `Use the ${preset.name} template`}
              ><LayoutTemplate size={12} />Use template</button>
            </div>
          ))}
        </div>
        <p className="st-hint">Screen / window and webcam sources in a template need a click to start each session. Open a template source and choose its screen, camera or image before you go live.</p>
      </Modal>

      <Modal
        open={Boolean(importPreview)}
        onClose={() => setImportPreview(null)}
        title="Review scene import"
        subtitle={importPreview ? `${importPreview.fileName} · ${importPreview.result.report.formatLabel}` : ''}
        size="xl"
        footer={
          <>
            <div className="muted grow st-modal-foot-note">Review before applying. Applying replaces the current scenes; stream keys, destinations, mixer and output settings stay unchanged.</div>
            <button type="button" className="btn" onClick={() => setImportPreview(null)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={applyImport} disabled={!canWrite} title={!canWrite ? 'Read-only role' : 'Apply the imported scenes'}><Upload size={14} />Apply import</button>
          </>
        }
      >
        {importPreview && (() => {
          const r = importPreview.result.report;
          return (
            <div className="st-form st-import-preview">
              <div className="st-import-stats">
                <div><span>Scenes</span><strong>{r.scenesImported}</strong></div>
                <div><span>Sources</span><strong>{r.sourcesImported}</strong></div>
                <div><span>Filters imported</span><strong>{r.filtersImported}</strong></div>
                <div><span>Filters skipped</span><strong>{r.filtersSkipped}</strong></div>
                <div><span>Not imported</span><strong>{r.unsupported.length}</strong></div>
              </div>
              {r.unsupported.length > 0 && (
                <section className="st-import-section">
                  <h4><AlertTriangle size={14} />Not imported ({r.unsupported.length})</h4>
                  <ul>
                    {r.unsupported.map((u, i) => (
                      <li key={`${u.type}-${u.name}-${i}`}><strong>{u.name}</strong> <span className="mono-small">{u.type}</span> — {u.reason}</li>
                    ))}
                  </ul>
                </section>
              )}
              {r.warnings.length > 0 && (
                <section className="st-import-section">
                  <h4><Info size={14} />Check before you go live ({r.warnings.length})</h4>
                  <ul>
                    {r.warnings.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                </section>
              )}
              {r.notes.length > 0 && (
                <section className="st-import-section">
                  <h4><Check size={14} />Migration notes</h4>
                  <ul>
                    {r.notes.map((n, i) => <li key={i}>{n}</li>)}
                  </ul>
                </section>
              )}
              <section className="st-import-section">
                <h4><Layers size={14} />Scenes in this import</h4>
                <div className="st-import-scenes">
                  {importPreview.result.scenes.map((sc) => (
                    <div key={sc.id} className="st-import-scene">
                      <span className="truncate grow">{sc.name}{sc.id === importPreview.result.activeSceneId ? ' · active' : ''}</span>
                      <span className="mono-small">{sc.sources.length} source{sc.sources.length === 1 ? '' : 's'}</span>
                    </div>
                  ))}
                </div>
              </section>
              <InfoNote tone="blue">Nothing changes in OBS or Streamlabs. Imported screen, window, game and camera captures are slots: start them again and choose the device or window. OBS browser sources, NDI, network video and binary plugins are listed above and are not imported.</InfoNote>
            </div>
          );
        })()}
      </Modal>

      <Modal
        open={pluginsOpen}
        onClose={() => setPluginsOpen(false)}
        title="MODUS Plugin Manager"
        subtitle="Inspect native MODUS filters and scan OBS / Streamlabs plugin folders read-only. Binaries are reported and never loaded or executed."
        size="xl"
        footer={<button type="button" className="btn btn-primary" onClick={() => setPluginsOpen(false)}>Close</button>}
      >
        {pluginsOpen && <StreamPluginsPanel canWrite={canWrite} />}
      </Modal>
    </div>
  );
}
