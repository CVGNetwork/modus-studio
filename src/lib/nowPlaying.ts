// Local Now Playing API (studio side) + device media polling + universal media controls.
// Every music player in MODUS reports what it plays here. The top bar shows the
// state and controls for native <audio> players, and the local server mirrors
// the current track at GET/POST/DELETE /api/now-playing. The server also watches
// Windows media sessions (Spotify, browsers, media players). MODUS playback stays
// first; device playback shows when no MODUS player is active.

export type NowPlayingInfo = {
  title: string;
  // Where it plays from, e.g. "Music Studio · Beat Factory" or "Audio Editor".
  source: string;
  // What it is, e.g. "Generated beat", "Generated song", "WAV file".
  kind: string;
  detail?: string;
};

export type NowPlayingTrack = NowPlayingInfo & {
  token: number;
  startedAt: number;
  updatedAt: number;
  // "studio" = a MODUS player; "device" = another app on this PC (Windows media session).
  origin?: 'studio' | 'device';
  app?: string;
};

export type MediaOutput = { deviceId: string; label: string };

export type MediaControls = {
  type: 'media' | 'studio' | 'device' | 'none';
  paused: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  outputId: string;
  outputs: MediaOutput[];
  canPlayPause: boolean;
  canSeek: boolean;
  canVolume: boolean;
  canOutput: boolean;
  canPrev: boolean;
  canNext: boolean;
};

export type NowPlayingState = {
  playing: boolean;
  track: NowPlayingTrack | null;
  canStop: boolean;
  controls: MediaControls;
};

type Listener = () => void;

const EMPTY_CONTROLS: MediaControls = {
  type: 'none', paused: false, currentTime: 0, duration: 0, volume: 1, muted: false,
  outputId: '', outputs: [], canPlayPause: false, canSeek: false, canVolume: false,
  canOutput: false, canPrev: false, canNext: false,
};
const EMPTY_STATE: NowPlayingState = { playing: false, track: null, canStop: false, controls: EMPTY_CONTROLS };

let studioState: NowPlayingState = EMPTY_STATE;
let displayedState: NowPlayingState = EMPTY_STATE;
let deviceTrack: NowPlayingTrack | null = null;
const listeners = new Set<Listener>();
let nextToken = 0;
let lastStamp = 0;
let stopCallback: (() => void) | null = null;
let activeMedia: HTMLAudioElement | null = null;
let mediaOutputs: MediaOutput[] = [];
let initialized = false;
const mediaTokens = new WeakMap<HTMLMediaElement, number>();

function emit() {
  for (const fn of [...listeners]) {
    try { fn(); } catch { /* a listener must not break playback reporting */ }
  }
}

// Strictly increasing timestamp so the local API keeps the newest report when updates arrive close together.
function stamp(): number {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return lastStamp;
}

function clean(value: unknown, fallback: string, max: number): string {
  const s = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  return s || fallback;
}

function audioElements(): HTMLAudioElement[] {
  if (typeof document === 'undefined') return [];
  return Array.from(document.querySelectorAll('audio')).filter((el) => {
    const src = el.currentSrc || el.src || el.querySelector('source')?.src || '';
    return Boolean(src);
  });
}

function supportsSink(): boolean {
  return typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;
}

function mediaControls(el: HTMLAudioElement): MediaControls {
  const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
  const list = audioElements();
  const canCycle = list.length > 1 && list.some((item) => item !== el);
  return {
    type: 'media',
    paused: el.paused,
    currentTime: Number.isFinite(el.currentTime) ? Math.max(0, el.currentTime) : 0,
    duration,
    volume: Math.max(0, Math.min(1, el.volume)),
    muted: Boolean(el.muted),
    outputId: String((el as any).sinkId || ''),
    outputs: mediaOutputs,
    canPlayPause: true,
    canSeek: duration > 0,
    canVolume: true,
    canOutput: supportsSink() && mediaOutputs.length > 0,
    canPrev: canCycle,
    canNext: canCycle,
  };
}

function refreshState() {
  let next: NowPlayingState;
  if (studioState.track) {
    let controls: MediaControls;
    if (studioState.track.origin === 'studio' && activeMedia) {
      controls = mediaControls(activeMedia);
    } else if (studioState.track.origin === 'device') {
      controls = { ...EMPTY_CONTROLS, type: 'device' };
    } else {
      controls = { ...EMPTY_CONTROLS, type: 'studio', paused: !studioState.playing };
    }
    next = { ...studioState, controls };
  } else if (deviceTrack) {
    next = { playing: true, track: deviceTrack, canStop: false, controls: { ...EMPTY_CONTROLS, type: 'device' } };
  } else {
    next = EMPTY_STATE;
  }
  displayedState = next;
  emit();
}

function pushToLocalApi(payload: Record<string, unknown>) {
  if (typeof window === 'undefined') return;
  try {
    fetch('/api/now-playing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => { /* the local API is optional */ });
  } catch { /* ignore */ }
}

function publishTrack(track: NowPlayingTrack) {
  pushToLocalApi({
    playing: true,
    title: track.title,
    source: track.source,
    kind: track.kind,
    detail: track.detail || '',
    startedAt: track.startedAt,
    updatedAt: track.updatedAt,
  });
}

function publishStop() {
  pushToLocalApi({ playing: false, updatedAt: stamp() });
}

/** Report that a player started music. Returns a token for stopNowPlaying. */
export function reportNowPlaying(info: NowPlayingInfo, options?: { stop?: () => void; media?: HTMLAudioElement }): number {
  const media = options?.media && options.media instanceof HTMLAudioElement ? options.media : null;
  // Starting a studio player or another audio element takes over the bar; pause any other native player.
  if (activeMedia && activeMedia !== media && !activeMedia.paused) {
    try { activeMedia.pause(); } catch { /* ignore */ }
  }
  activeMedia = media;
  const token = ++nextToken;
  const at = stamp();
  const track: NowPlayingTrack = {
    token,
    title: clean(info.title, 'Untitled', 160),
    source: clean(info.source, 'Local studio', 120),
    kind: clean(info.kind, 'Music', 80),
    detail: clean(info.detail, '', 200) || undefined,
    startedAt: at,
    updatedAt: at,
    origin: 'studio',
  };
  stopCallback = options?.stop || null;
  studioState = { playing: true, track, canStop: Boolean(stopCallback), controls: EMPTY_CONTROLS };
  publishTrack(track);
  refreshState();
  return token;
}

/** Clear the readout. With a token, only that report is cleared (newer playback stays). */
export function stopNowPlaying(token?: number) {
  if (token !== undefined && studioState.track && studioState.track.token !== token) return;
  if (!studioState.track && !studioState.playing) return;
  stopCallback = null;
  studioState = EMPTY_STATE;
  activeMedia = null;
  // Drop the last device reading too: it may be the browser's session for this very studio player.
  deviceTrack = null;
  publishStop();
  refreshState();
}

/** Stop the current MODUS player (top-bar Stop button). */
export function stopCurrentNowPlaying() {
  const token = studioState.track?.token;
  const fn = stopCallback;
  if (!token) return;
  if (fn) {
    try { fn(); } catch { /* the player may already be stopped */ }
  }
  // A player that does not report its own stop (for example a paused audio element) is cleared here.
  if (studioState.track?.token === token) {
    if (activeMedia) activeMedia = null;
    studioState = EMPTY_STATE;
    stopCallback = null;
    deviceTrack = null;
    publishStop();
    refreshState();
  }
}

export function subscribeNowPlaying(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getNowPlaying(): NowPlayingState {
  return displayedState;
}

// ---------- Universal media controller actions ----------

/** Play or pause the active native <audio> player. Studio Web Audio / device apps use Stop only. */
export function toggleMediaPlayback(): void {
  if (!activeMedia) return;
  try {
    if (activeMedia.paused) void activeMedia.play().catch(() => { /* autoplay block or missing file */ });
    else activeMedia.pause();
  } catch { /* ignore */ }
}

export function mediaSeek(seconds: number): void {
  if (!activeMedia) return;
  const dur = Number.isFinite(activeMedia.duration) && activeMedia.duration > 0 ? activeMedia.duration : 0;
  if (!dur) return;
  try {
    activeMedia.currentTime = Math.max(0, Math.min(dur, seconds));
    refreshState();
  } catch { /* seek may not be possible yet */ }
}

export function mediaSetVolume(volume: number): void {
  if (!activeMedia) return;
  const v = Math.max(0, Math.min(1, volume));
  try {
    activeMedia.volume = v;
    activeMedia.muted = v === 0;
    refreshState();
  } catch { /* ignore */ }
}

export function mediaToggleMute(): void {
  if (!activeMedia) return;
  try {
    activeMedia.muted = !activeMedia.muted;
    refreshState();
  } catch { /* ignore */ }
}

export async function mediaSetOutput(deviceId: string): Promise<boolean> {
  if (!activeMedia) return false;
  const el = activeMedia as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
  if (typeof el.setSinkId !== 'function') return false;
  try {
    await el.setSinkId(deviceId);
    refreshState();
    return true;
  } catch {
    return false;
  }
}

/** Cycle to the previous or next audio player on the page (sound library, audio editor, playlists). */
export function mediaCycle(direction: -1 | 1): void {
  const list = audioElements();
  if (list.length < 2) return;
  const currentIndex = activeMedia ? list.indexOf(activeMedia) : -1;
  const start = currentIndex < 0 ? (direction > 0 ? -1 : 0) : currentIndex;
  const target = list[(start + direction + list.length) % list.length];
  if (!target || target === activeMedia) return;
  try {
    if (activeMedia && !activeMedia.paused) activeMedia.pause();
    void target.play().catch(() => { /* missing media or blocked play */ });
  } catch { /* ignore */ }
}

async function refreshMediaOutputs() {
  try {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const devices = await navigator.mediaDevices.enumerateDevices();
    const outputs = devices
      .filter((d) => d.kind === 'audiooutput')
      .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Audio output ${i + 1}` }));
    const prev = JSON.stringify(mediaOutputs);
    if (JSON.stringify(outputs) !== prev) {
      mediaOutputs = outputs;
      if (displayedState.track) refreshState();
    }
  } catch { /* device labels may require permission */ }
}

// ---------- Device media (Spotify, browsers, YouTube, other apps on this PC) ----------

function applyDeviceTrack(raw: any) {
  if (raw && raw.playing === true && typeof raw.title === 'string' && raw.title.trim()) {
    const startedIn = Number(raw.startedAt);
    const next: NowPlayingTrack = {
      token: -1,
      title: clean(raw.title, 'Untitled', 160),
      source: clean(raw.source, 'Device app', 120),
      kind: clean(raw.kind, 'App media', 80),
      detail: clean(raw.detail, '', 200) || undefined,
      startedAt: Number.isFinite(startedIn) && startedIn > 0 ? startedIn : Date.now(),
      updatedAt: Date.now(),
      origin: 'device',
      app: clean(raw.app, '', 80) || undefined,
    };
    const prev = deviceTrack;
    if (
      !prev
      || prev.title !== next.title
      || prev.source !== next.source
      || prev.kind !== next.kind
      || (prev.detail || '') !== (next.detail || '')
      || prev.startedAt !== next.startedAt
      || prev.app !== next.app
      || prev.origin !== 'device'
    ) {
      deviceTrack = next;
      refreshState();
    }
  } else if (deviceTrack) {
    deviceTrack = null;
    refreshState();
  }
}

let devicePolling = false;

async function pollDeviceNowPlaying() {
  if (devicePolling || typeof fetch === 'undefined') return;
  devicePolling = true;
  try {
    const res = await fetch('/api/now-playing', { cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!res.ok) return;
    const data = await res.json();
    applyDeviceTrack(data?.device);
  } catch { /* keep the last state; the local API may restart */ }
  finally { devicePolling = false; }
}

// ---------- Audio elements (native <audio> players in every studio) ----------

function mediaInfo(el: HTMLAudioElement): NowPlayingInfo {
  const host = el.closest<HTMLElement>('[data-np-title]');
  const pick = (key: 'npTitle' | 'npSource' | 'npKind' | 'npDetail') => (el.dataset[key] || host?.dataset[key] || '').trim();
  let fallback = 'Audio track';
  try {
    const url = new URL(el.currentSrc || el.src || '', window.location.href);
    if (url.protocol === 'blob:') fallback = 'Audio clip';
    else if (url.protocol !== 'data:') {
      const last = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '');
      if (last && !/^ast_[a-z0-9]+(\.[a-z0-9]+)?$/i.test(last)) fallback = last;
    }
  } catch { /* keep the fallback title */ }
  return {
    title: pick('npTitle') || fallback,
    source: pick('npSource') || 'Local player',
    kind: pick('npKind') || 'Audio file',
    detail: pick('npDetail') || undefined,
  };
}

/**
 * Start the global listeners once. Capture-phase media events catch native
 * <audio controls> players too. Device polling also starts here.
 */
export function initNowPlaying() {
  if (initialized || typeof document === 'undefined') return;
  initialized = true;

  const onMedia = (e: Event) => {
    const el = e.target;
    if (!(el instanceof HTMLAudioElement)) return;
    if (e.type === 'play') {
      const token = reportNowPlaying(mediaInfo(el), {
        media: el,
        stop: () => { try { el.pause(); } catch { /* already stopped */ } },
      });
      mediaTokens.set(el, token);
      void refreshMediaOutputs();
    } else if (e.type === 'pause') {
      const token = mediaTokens.get(el);
      if (token === undefined || studioState.track?.token !== token || activeMedia !== el) return;
      if (el.ended) {
        mediaTokens.delete(el);
        stopNowPlaying(token);
        return;
      }
      // Paused by the user or the media bar: keep the track loaded so Play resumes it.
      publishStop();
      studioState = { ...studioState, playing: false };
      refreshState();
    } else if (e.type === 'ended') {
      const token = mediaTokens.get(el);
      if (token !== undefined && studioState.track?.token === token) {
        mediaTokens.delete(el);
        stopNowPlaying(token);
      }
    } else if ((e.type === 'timeupdate' || e.type === 'durationchange' || e.type === 'volumechange') && activeMedia === el) {
      refreshState();
    }
  };
  for (const type of ['play', 'pause', 'ended', 'timeupdate', 'durationchange', 'volumechange']) {
    document.addEventListener(type, onMedia, true);
  }
  if (typeof navigator !== 'undefined' && navigator.mediaDevices) {
    navigator.mediaDevices.addEventListener?.('devicechange', () => { void refreshMediaOutputs(); });
  }
  void refreshMediaOutputs();

  // Tell the local API when this page closes, so it does not keep a stale track.
  const leave = () => { if (studioState.track) publishStop(); };
  window.addEventListener('pagehide', leave);
  window.addEventListener('beforeunload', leave);

  // Poll the local API for device music playing outside MODUS.
  const pollNow = () => { if (!document.hidden) void pollDeviceNowPlaying(); };
  void pollDeviceNowPlaying();
  window.setInterval(pollNow, 1000);
  document.addEventListener('visibilitychange', pollNow);
  window.addEventListener('focus', pollNow);
}
