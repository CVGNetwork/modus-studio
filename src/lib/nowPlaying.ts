// Local Now Playing API (studio side) + device media polling.
// Every music player in MODUS reports what it plays here. The top bar shows the
// state, and the local server mirrors it at GET/POST/DELETE /api/now-playing.
// The server also watches Windows media sessions (Spotify, browsers, YouTube,
// media players). MODUS playback stays first; device playback shows when no
// MODUS player is active. State lives in memory only: it is not saved to the
// database or to backups.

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

export type NowPlayingState = {
  playing: boolean;
  track: NowPlayingTrack | null;
  canStop: boolean;
};

type Listener = () => void;

const EMPTY_STATE: NowPlayingState = { playing: false, track: null, canStop: false };
let studioState: NowPlayingState = EMPTY_STATE;
let displayedState: NowPlayingState = EMPTY_STATE;
let deviceTrack: NowPlayingTrack | null = null;
const listeners = new Set<Listener>();
let nextToken = 0;
let lastStamp = 0;
let stopCallback: (() => void) | null = null;
let initialized = false;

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

function refreshState() {
  const next: NowPlayingState = studioState.playing && studioState.track
    ? studioState
    : deviceTrack
      ? { playing: true, track: deviceTrack, canStop: false }
      : EMPTY_STATE;
  if (next === displayedState) return;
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
export function reportNowPlaying(info: NowPlayingInfo, options?: { stop?: () => void }): number {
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
  studioState = { playing: true, track, canStop: Boolean(stopCallback) };
  publishTrack(track);
  refreshState();
  return token;
}

/** Clear the readout. With a token, only that report is cleared (newer playback stays). */
export function stopNowPlaying(token?: number) {
  if (token !== undefined && studioState.track && studioState.track.token !== token) return;
  if (!studioState.playing && !studioState.track) return;
  stopCallback = null;
  studioState = EMPTY_STATE;
  // Drop the last device reading too: it may be the browser's session for this very studio player.
  // The next poll (about one second) shows any other app that is still playing.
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
  if (studioState.track?.token === token) stopNowPlaying(token);
}

export function subscribeNowPlaying(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getNowPlaying(): NowPlayingState {
  return displayedState;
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

  const tokens = new WeakMap<HTMLMediaElement, number>();
  const onMedia = (e: Event) => {
    const el = e.target;
    if (!(el instanceof HTMLAudioElement)) return;
    if (e.type === 'play') {
      const token = reportNowPlaying(mediaInfo(el), {
        stop: () => { try { el.pause(); } catch { /* already stopped */ } },
      });
      tokens.set(el, token);
    } else if (e.type === 'pause' || e.type === 'ended') {
      const token = tokens.get(el);
      if (token !== undefined) {
        tokens.delete(el);
        stopNowPlaying(token);
      }
    }
  };
  for (const type of ['play', 'pause', 'ended']) document.addEventListener(type, onMedia, true);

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
