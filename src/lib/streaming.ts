// MODUS Broadcast Studio data model, defaults and browser persistence.
// Scenes, sources, audio and output settings are saved in this browser only.
// Stream keys are also kept in this browser profile; they never go to the database.

import { sanitizeFilters, type StreamFilter } from './streamFilters';

export type { StreamFilter };

export type StreamSourceType = 'display' | 'camera' | 'image' | 'media' | 'text' | 'color' | 'alert' | 'goal' | 'countdown' | 'chat';

export type StreamChatMessage = { id: string; user: string; text: string; accent: string; at: number }; 

export type StreamSource = {
  id: string;
  type: StreamSourceType;
  name: string;
  visible: boolean;
  locked: boolean;
  // Position and size in normalized canvas units (0..1).
  x: number;
  y: number;
  w: number;
  h: number;
  opacity: number;
  fit: 'contain' | 'cover' | 'stretch';
  // Text properties
  text?: string;
  fontSize?: number;
  fontWeight?: number;
  fontFamily?: string;
  color?: string;
  backgroundColor?: string;
  backgroundOpacity?: number;
  align?: 'left' | 'center' | 'right';
  outline?: boolean;
  outlineColor?: string;
  outlineWidth?: number;
  // Image or media asset
  assetId?: string;
  assetUrl?: string;
  assetName?: string;
  loop?: boolean;
  // Capture device
  deviceId?: string;
  // OBS-style per-source filter rack (video filters for visual sources, audio filters for media sources).
  filters?: StreamFilter[];
  // Streamlabs-style widget sources (Alert Box and Goal Bar).
  widgetTitle?: string;
  widgetSubtitle?: string;
  widgetAccent?: string;
  widgetLabel?: string;
  widgetValue?: number;
  widgetTarget?: number;
  widgetCurrency?: string;
  // Wall-clock end time (ms) for the Countdown Timer widget.
  widgetEndsAt?: number;
  // Local chat messages for the Chat Box widget (stored in this browser only).
  chatMessages?: StreamChatMessage[];
};

export type StreamScene = { id: string; name: string; sources: StreamSource[] };

export type MediaAudioCfg = { volume: number; muted: boolean; monitor: boolean };

export type StreamAudioCfg = {
  bitrateKbps: number;
  master: { volume: number; muted: boolean };
  mic: { enabled: boolean; deviceId: string; volume: number; muted: boolean; monitor: boolean };
  desktop: MediaAudioCfg;
  media: Record<string, MediaAudioCfg>;
  filters: {
    mic: StreamFilter[];
    desktop: StreamFilter[];
    master: StreamFilter[];
  };
};

export type StreamVideoCfg = {
  width: number;
  height: number;
  fps: number;
  bitrateKbps: number;
  encoder: 'libx264' | 'h264_nvenc';
  preset: string;
  keyframeSec: number;
};

export type StreamDestination = { id: string; platform?: string; name: string; url: string; key: string; enabled?: boolean };

export type StreamingConfig = {
  version: 1;
  scenes: StreamScene[];
  activeSceneId: string;
  selectedSourceId: string | null;
  transition: { type: 'cut' | 'fade'; durationMs: number };
  video: StreamVideoCfg;
  audio: StreamAudioCfg;
  destinations: StreamDestination[];
  activeDestinationId: string;
  recordingName: string;
};

export type PlatformPreset = { id: string; name: string; url: string; hint: string };

export const PLATFORM_PRESETS: PlatformPreset[] = [
  { id: 'twitch', name: 'Twitch', url: 'rtmp://live.twitch.tv/app/', hint: 'Twitch Dashboard → Settings → Stream → Primary Stream Key.' },
  { id: 'youtube', name: 'YouTube', url: 'rtmp://a.rtmp.youtube.com/live2/', hint: 'YouTube Studio → Go Live → Stream → Stream key.' },
  { id: 'facebook', name: 'Facebook Live', url: 'rtmps://live-api-s.facebook.com:443/rtmp/', hint: 'Facebook Live Producer → Stream key.' },
  { id: 'kick', name: 'Kick', url: '', hint: 'Kick Creator Dashboard → Stream settings → copy the RTMP URL and stream key. Paste the URL here and the key below.' },
  { id: 'custom', name: 'Custom RTMP', url: '', hint: 'Any RTMP or RTMPS server. Use the base URL plus stream key, or a full URL with the stream name. Add several targets to multistream.' },
];

export const VIDEO_PRESETS = [
  { label: '3840 × 2160', hint: '4K · heavy on CPU', width: 3840, height: 2160 },
  { label: '1920 × 1080', hint: 'Full HD · standard', width: 1920, height: 1080 },
  { label: '1280 × 720', hint: 'HD · lighter on CPU', width: 1280, height: 720 },
  { label: '854 × 480', hint: 'SD · lowest CPU', width: 854, height: 480 },
  { label: '2560 × 1440', hint: 'QHD · needs a fast PC', width: 2560, height: 1440 },
];

export const FPS_OPTIONS = [24, 30, 48, 60];

export const X264_PRESETS = [
  { value: 'ultrafast', label: 'Ultrafast · lowest CPU' },
  { value: 'superfast', label: 'Superfast' },
  { value: 'veryfast', label: 'Very fast · recommended' },
  { value: 'faster', label: 'Faster · better quality' },
  { value: 'fast', label: 'Fast · high CPU' },
];

export const TEXT_FONTS = ['Space Grotesk', 'Inter', 'Bebas Neue', 'JetBrains Mono'];

export const AUDIO_BITRATES = [96, 128, 160, 192, 256, 320];

export const SOURCE_LABELS: Record<StreamSourceType, string> = {
  display: 'Screen / window',
  camera: 'Webcam',
  image: 'Image',
  media: 'Video file',
  text: 'Text',
  color: 'Color source',
  alert: 'Alert Box widget',
  goal: 'Goal Bar widget',
  countdown: 'Countdown Timer widget',
  chat: 'Chat Box widget',
};

export const DEFAULT_MEDIA_AUDIO: MediaAudioCfg = { volume: 1, muted: false, monitor: true };

export function newId(prefix = 's'): string {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 12) : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rand}`;
}

export function mediaAudioCfg(audio: StreamAudioCfg, sourceId: string): MediaAudioCfg {
  return audio.media[sourceId] || DEFAULT_MEDIA_AUDIO;
}

export function textSource(overrides: Partial<StreamSource>): StreamSource {
  return {
    id: newId('src'),
    type: 'text',
    name: 'Text',
    visible: true,
    locked: false,
    x: 0.1, y: 0.12, w: 0.6, h: 0.16,
    opacity: 1,
    fit: 'contain',
    text: 'Your text here',
    fontSize: 72,
    fontWeight: 700,
    fontFamily: 'Space Grotesk',
    color: '#ffffff',
    backgroundColor: '#111111',
    backgroundOpacity: 0.82,
    align: 'center',
    outline: false,
    outlineColor: '#000000',
    outlineWidth: 4,
    ...overrides,
  };
}

export function defaultScenes(): StreamScene[] {
  return [
    {
      id: 'scene_main',
      name: 'Main',
      sources: [
        newSource('alert', { id: 'src_main_alert', name: 'Alert Box', x: 0.22, y: 0.08, w: 0.56, h: 0.26 }),
        textSource({
          id: 'src_main_title',
          name: 'Title',
          text: 'MODUS LIVE',
          x: 0.07, y: 0.73, w: 0.5, h: 0.16,
          fontSize: 96,
          fontWeight: 700,
          fontFamily: 'Space Grotesk',
          align: 'left',
          backgroundColor: '#ff2333',
          backgroundOpacity: 0.95,
        }),
      ],
    },
    {
      id: 'scene_starting',
      name: 'Starting Soon',
      sources: [
        textSource({
          id: 'src_soon_title',
          name: 'Starting soon',
          text: 'STARTING SOON',
          x: 0.12, y: 0.34, w: 0.76, h: 0.22,
          fontSize: 120,
          fontWeight: 400,
          fontFamily: 'Bebas Neue',
          align: 'center',
          backgroundColor: '#0a0a0a',
          backgroundOpacity: 0.9,
        }),
        textSource({
          id: 'src_soon_sub',
          name: 'Subtitle',
          text: 'Back in a moment',
          x: 0.28, y: 0.57, w: 0.44, h: 0.09,
          fontSize: 44,
          fontWeight: 500,
          color: '#ff5b66',
          backgroundColor: '#0a0a0a',
          backgroundOpacity: 0,
          align: 'center',
        }),
      ],
    },
  ];
}

export function defaultStreamingConfig(): StreamingConfig {
  const scenes = defaultScenes();
  return {
    version: 1,
    scenes,
    activeSceneId: scenes[0].id,
    selectedSourceId: scenes[0].sources[0].id,
    transition: { type: 'fade', durationMs: 350 },
    video: { width: 1920, height: 1080, fps: 30, bitrateKbps: 4500, encoder: 'libx264', preset: 'veryfast', keyframeSec: 2 },
    audio: {
      bitrateKbps: 160,
      master: { volume: 1, muted: false },
      mic: { enabled: false, deviceId: '', volume: 1, muted: false, monitor: false },
      desktop: { volume: 1, muted: false, monitor: false },
      media: {},
      filters: { mic: [], desktop: [], master: [] },
    },
    destinations: [],
    activeDestinationId: '',
    recordingName: '',
  };
}

export function newSource(type: StreamSourceType, overrides: Partial<StreamSource> = {}): StreamSource {
  const base = {
    id: newId('src'),
    type,
    visible: true,
    locked: false,
    opacity: 1,
    fit: 'contain' as const,
  };
  if (type === 'text') return textSource({ ...overrides, id: base.id, type });
  if (type === 'color') {
    return { ...base, name: 'Color Source', x: 0, y: 0, w: 1, h: 1, backgroundColor: '#101014', ...overrides, type, id: overrides.id || base.id };
  }
  if (type === 'alert') {
    return {
      ...base, ...overrides, id: overrides.id || base.id, type,
      name: overrides.name || 'Alert Box',
      x: overrides.x ?? 0.22, y: overrides.y ?? 0.08, w: overrides.w ?? 0.56, h: overrides.h ?? 0.26,
      widgetTitle: overrides.widgetTitle || 'NEW FOLLOWER',
      widgetSubtitle: overrides.widgetSubtitle || 'Thanks for the support!',
      widgetAccent: overrides.widgetAccent || '#ff2333',
    };
  }
  if (type === 'goal') {
    return {
      ...base, ...overrides, id: overrides.id || base.id, type,
      name: overrides.name || 'Goal Bar',
      x: overrides.x ?? 0.18, y: overrides.y ?? 0.04, w: overrides.w ?? 0.64, h: overrides.h ?? 0.085,
      widgetLabel: overrides.widgetLabel || 'Follower Goal',
      widgetValue: overrides.widgetValue ?? 128,
      widgetTarget: overrides.widgetTarget ?? 200,
      widgetAccent: overrides.widgetAccent || '#ff2333',
      widgetCurrency: overrides.widgetCurrency || '',
    };
  }
  if (type === 'countdown') {
    const seconds = overrides.widgetTarget && overrides.widgetTarget > 0 ? Math.round(overrides.widgetTarget) : 300;
    return {
      ...base, ...overrides, id: overrides.id || base.id, type,
      name: overrides.name || 'Countdown Timer',
      x: overrides.x ?? 0.32, y: overrides.y ?? 0.36, w: overrides.w ?? 0.36, h: overrides.h ?? 0.18,
      widgetLabel: overrides.widgetLabel || 'Starting in',
      widgetAccent: overrides.widgetAccent || '#ff2333',
      widgetTarget: seconds,
      widgetEndsAt: Number.isFinite(Number(overrides.widgetEndsAt)) && Number(overrides.widgetEndsAt) > 0
        ? Number(overrides.widgetEndsAt)
        : Date.now() + seconds * 1000,
    };
  }
  if (type === 'chat') {
    return {
      ...base, ...overrides, id: overrides.id || base.id, type,
      name: overrides.name || 'Chat Box',
      x: overrides.x ?? 0.69, y: overrides.y ?? 0.42, w: overrides.w ?? 0.28, h: overrides.h ?? 0.4,
      widgetAccent: overrides.widgetAccent || '#2fe0b4',
      chatMessages: Array.isArray(overrides.chatMessages) ? overrides.chatMessages : [],
    };
  }
  if (type === 'display') {
    return {
      ...base, ...overrides,
      name: overrides.name || 'Screen / window',
      x: 0, y: 0, w: 1, h: 1,
    };
  }
  if (type === 'camera') {
    return {
      ...base, ...overrides,
      name: overrides.name || 'Webcam',
      x: 0.68, y: 0.62, w: 0.3, h: 0.3,
      fit: 'cover' as const,
    };
  }
  if (type === 'image') {
    return { ...base, ...overrides, name: overrides.name || 'Image', x: 0.1, y: 0.1, w: 0.4, h: 0.4 };
  }
  return {
    ...base, ...overrides,
    name: overrides.name || 'Video file',
    x: 0.2, y: 0.2, w: 0.6, h: 0.6,
    loop: overrides.loop !== false,
  };
}

const STORAGE_KEY = 'modus.streaming.v1';

export function loadStreamingConfig(): StreamingConfig {
  const base = defaultStreamingConfig();
  if (typeof window === 'undefined') return base;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return base;
    const scenes: StreamScene[] = Array.isArray(data.scenes) && data.scenes.length
      ? data.scenes
          .filter((s: any) => s && typeof s === 'object')
          .map((s: any) => ({
            id: String(s.id || newId('scene')),
            name: String(s.name || 'Scene').slice(0, 60),
            sources: Array.isArray(s.sources)
              ? s.sources.filter((x: any) => x && typeof x === 'object' && x.id && ['display', 'camera', 'image', 'media', 'text', 'color', 'alert', 'goal', 'countdown', 'chat'].includes(x.type)).map((x: any): StreamSource => ({
                  ...x,
                  chatMessages: x.type === 'chat' && Array.isArray(x.chatMessages)
                    ? x.chatMessages.filter((m: any) => m && typeof m === 'object' && typeof m.text === 'string').slice(-30).map((m: any) => ({
                        id: String(m.id || newId('msg')).slice(0, 32),
                        user: String(m.user || 'Viewer').slice(0, 24),
                        text: String(m.text).slice(0, 200),
                        accent: /^#[0-9a-f]{6}$/i.test(String(m.accent || '')) ? String(m.accent) : '#2fe0b4',
                        at: Number.isFinite(Number(m.at)) ? Number(m.at) : Date.now(),
                      }))
                    : undefined,
                  filters: sanitizeFilters(x.filters),
                  widgetValue: Number.isFinite(Number(x.widgetValue)) ? Number(x.widgetValue) : undefined,
                  widgetTarget: Number.isFinite(Number(x.widgetTarget)) ? Number(x.widgetTarget) : undefined,
                  widgetEndsAt: Number.isFinite(Number(x.widgetEndsAt)) && Number(x.widgetEndsAt) > 0 ? Number(x.widgetEndsAt) : undefined,
                  visible: x.visible !== false,
                  locked: Boolean(x.locked),
                  x: Number.isFinite(Number(x.x)) ? Number(x.x) : 0.1,
                  y: Number.isFinite(Number(x.y)) ? Number(x.y) : 0.1,
                  w: Number.isFinite(Number(x.w)) ? Math.max(0.02, Number(x.w)) : 0.4,
                  h: Number.isFinite(Number(x.h)) ? Math.max(0.02, Number(x.h)) : 0.3,
                  opacity: Number.isFinite(Number(x.opacity)) ? Math.max(0, Math.min(1, Number(x.opacity))) : 1,
                  fit: ['contain', 'cover', 'stretch'].includes(x.fit) ? x.fit : 'contain',
                }))
              : [],
          }))
      : base.scenes;
    if (!scenes.length) return base;
    const activeSceneId = scenes.some((s) => s.id === data.activeSceneId) ? data.activeSceneId : scenes[0].id;
    const activeScene = scenes.find((s) => s.id === activeSceneId) || scenes[0];
    const selectedSourceId = activeScene.sources.some((s) => s.id === data.selectedSourceId) ? data.selectedSourceId : (activeScene.sources[0]?.id || null);
    const v = data.video && typeof data.video === 'object' ? data.video : {};
    const a = data.audio && typeof data.audio === 'object' ? data.audio : {};
    const destinations: StreamDestination[] = Array.isArray(data.destinations)
      ? data.destinations.filter((d: any) => d && typeof d === 'object').map((d: any) => ({
          id: String(d.id || newId('dest')),
          platform: d.platform ? String(d.platform) : undefined,
          name: String(d.name || 'Stream destination').slice(0, 60),
          url: String(d.url || '').slice(0, 500),
          key: String(d.key || '').slice(0, 500),
          enabled: d.enabled !== false,
        })).slice(0, 20)
      : [];
    const activeDestinationId = destinations.some((d) => d.id === data.activeDestinationId) ? data.activeDestinationId : (destinations[0]?.id || '');
    const audio: StreamAudioCfg = {
      bitrateKbps: [96, 128, 160, 192, 256, 320].includes(Number(a.bitrateKbps)) ? Number(a.bitrateKbps) : 160,
      master: { volume: clampNum(a.master?.volume, 0, 1.5, 1), muted: Boolean(a.master?.muted) },
      mic: {
        enabled: false, // Microphone capture always needs a click in this browser session.
        deviceId: String(a.mic?.deviceId || ''),
        volume: clampNum(a.mic?.volume, 0, 1.5, 1),
        muted: Boolean(a.mic?.muted),
        monitor: Boolean(a.mic?.monitor),
      },
      desktop: { volume: clampNum(a.desktop?.volume, 0, 1.5, 1), muted: Boolean(a.desktop?.muted), monitor: Boolean(a.desktop?.monitor) },
      media: {},
      filters: {
        mic: sanitizeFilters(a.filters?.mic),
        desktop: sanitizeFilters(a.filters?.desktop),
        master: sanitizeFilters(a.filters?.master),
      },
    };
    if (a.media && typeof a.media === 'object') {
      for (const key of Object.keys(a.media).slice(0, 100)) {
        const m = a.media[key];
        if (!m || typeof m !== 'object') continue;
        audio.media[key] = { volume: clampNum(m.volume, 0, 1.5, 1), muted: Boolean(m.muted), monitor: m.monitor !== false };
      }
    }
    return {
      version: 1,
      scenes,
      activeSceneId,
      selectedSourceId,
      transition: {
        type: data.transition?.type === 'cut' ? 'cut' : 'fade',
        durationMs: clampNum(data.transition?.durationMs, 0, 5000, 350),
      },
      video: {
        width: [854, 1280, 1920, 2560, 3840].includes(Number(v.width)) ? Number(v.width) : 1920,
        height: [480, 720, 1080, 1440, 2160].includes(Number(v.height)) ? Number(v.height) : 1080,
        fps: FPS_OPTIONS.includes(Number(v.fps)) ? Number(v.fps) : 30,
        bitrateKbps: clampNum(v.bitrateKbps, 500, 20000, 4500),
        encoder: v.encoder === 'h264_nvenc' ? 'h264_nvenc' : 'libx264',
        preset: X264_PRESETS.some((p) => p.value === v.preset) ? v.preset : 'veryfast',
        keyframeSec: clampNum(v.keyframeSec, 1, 10, 2),
      },
      audio,
      destinations,
      activeDestinationId,
      recordingName: String(data.recordingName || '').slice(0, 110),
    };
  } catch {
    return base;
  }
}

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

export function saveStreamingConfig(config: StreamingConfig) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch { /* storage can be full or blocked; the studio still works for this session */ }
}

export function defaultRecordingName(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `MODUS Stream ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}`;
}
