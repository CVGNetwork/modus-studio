// Device Now Playing (Windows system media sessions).
// A small PowerShell helper reads the Windows System Media Transport Controls
// (SMTC). Those are the media sessions that Spotify, browsers (YouTube and web
// players), media players and other apps publish to Windows. State is kept in
// memory only and never written to the database.
import { join } from 'node:path';
import { ROOT } from './db';

const IS_WINDOWS = process.platform === 'win32';
const SCRIPT_PATH = join(ROOT, 'server', 'system-media.ps1');
const POLL_MS = 900;
const RETRY_MS = 15000;

export type DeviceNowPlaying = {
  playing: true;
  title: string;
  source: string;
  kind: string;
  detail: string;
  startedAt: number;
  updatedAt: number;
  origin: 'device';
  appId: string;
  app: string;
  status: string;
  position: number;
  duration: number;
};

export type DeviceMediaStatus = {
  supported: boolean;
  error: string;
  sessions: number;
  updatedAt: number;
};

let deviceTrack: DeviceNowPlaying | null = null;
let supported = IS_WINDOWS;
let error = IS_WINDOWS ? '' : 'Device media detection uses Windows media controls and is only available on Windows.';
let sessionCount = 0;
let updatedAt = 0;
let started = false;
let stopped = false;
let child: ReturnType<typeof Bun.spawn> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let lastLoggedError = '';

function clean(value: unknown, max: number): string {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function describeApp(appId: string): { app: string; browser: boolean } {
  const raw = clean(appId, 160);
  const id = raw.toLowerCase();
  if (/youtube/.test(id)) return { app: 'YouTube', browser: true };
  if (/spotify/.test(id)) return { app: 'Spotify', browser: false };
  if (/msedge|microsoft edge/.test(id)) return { app: 'Microsoft Edge', browser: true };
  if (/firefox/.test(id)) return { app: 'Mozilla Firefox', browser: true };
  if (/brave/.test(id)) return { app: 'Brave', browser: true };
  if (/opera/.test(id)) return { app: 'Opera', browser: true };
  if (/vivaldi/.test(id)) return { app: 'Vivaldi', browser: true };
  if (/chrome|chromium/.test(id)) return { app: 'Google Chrome', browser: true };
  if (/applemusic|itunes/.test(id)) return { app: 'Apple Music', browser: false };
  if (/zune|mediaplayer|groove/.test(id)) return { app: 'Media Player', browser: false };
  if (/wmplayer/.test(id)) return { app: 'Windows Media Player', browser: false };
  if (/vlc/.test(id)) return { app: 'VLC media player', browser: false };
  if (/tidal/.test(id)) return { app: 'TIDAL', browser: false };
  if (/deezer/.test(id)) return { app: 'Deezer', browser: false };
  if (/soundcloud/.test(id)) return { app: 'SoundCloud', browser: false };
  if (/amazon/.test(id)) return { app: 'Amazon Music', browser: false };
  if (/foobar/.test(id)) return { app: 'foobar2000', browser: false };
  if (/musicbee/.test(id)) return { app: 'MusicBee', browser: false };
  if (/audacity/.test(id)) return { app: 'Audacity', browser: false };
  if (/tiktok/.test(id)) return { app: 'TikTok', browser: true };
  if (/potplayer/.test(id)) return { app: 'PotPlayer', browser: false };
  if (/aimp/.test(id)) return { app: 'AIMP', browser: false };
  if (/\bmpv\b/.test(id)) return { app: 'mpv', browser: false };
  if (/plex/.test(id)) return { app: 'Plex', browser: false };
  if (/discord/.test(id)) return { app: 'Discord', browser: false };

  let name = raw.replace(/^.*!/, '').replace(/\.exe$/i, '').replace(/\.app$/i, '');
  name = name.split('_')[0] || name;
  name = name.split(/[\\/]/).pop() || name;
  name = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name) name = 'Device app';
  const browser = /(chrome|chromium|edge|firefox|brave|opera|vivaldi)/.test(id);
  return { app: name.slice(0, 60), browser };
}

function toDeviceTrack(raw: any, nowMs: number): DeviceNowPlaying | null {
  if (!raw || typeof raw !== 'object') return null;
  const status = clean(raw.status, 40) || 'Playing';
  const isPlaying = raw.playing === true || raw.status === 'Playing';
  if (!isPlaying) return null;

  const rawTitle = clean(raw.title, 160);
  const rawArtist = clean(raw.artist, 120);
  const rawSubtitle = clean(raw.subtitle, 120);
  const rawAlbum = clean(raw.album, 80);
  const title = rawTitle || rawSubtitle || rawArtist;
  if (!title) return null;

  const artist = rawArtist || (rawTitle ? rawSubtitle : '');
  const { app, browser } = describeApp(clean(raw.appId, 160));
  const detailParts = [artist, rawAlbum].filter((part) => part && part.toLowerCase() !== title.toLowerCase());
  const positionIn = Number(raw.position);
  const durationIn = Number(raw.duration);
  const position = Number.isFinite(positionIn) && positionIn > 0 ? Math.round(positionIn * 100) / 100 : 0;
  const duration = Number.isFinite(durationIn) && durationIn > 0 ? Math.round(durationIn * 100) / 100 : 0;
  const appId = clean(raw.appId, 160) || app;

  return {
    playing: true,
    title,
    source: app,
    kind: browser ? 'Browser media' : 'App media',
    detail: detailParts.join(' · ').slice(0, 200),
    startedAt: Math.max(0, nowMs - Math.round(position * 1000)),
    updatedAt: nowMs,
    origin: 'device',
    appId,
    app,
    status,
    position,
    duration,
  };
}

function handleLine(line: string) {
  if (!line) return;
  let message: any;
  try { message = JSON.parse(line); } catch { return; }
  if (!message || typeof message !== 'object') return;

  if (message.ok === false) {
    const msg = clean(message.error, 300) || 'Could not read Windows media sessions.';
    error = msg;
    supported = false;
    deviceTrack = null;
    updatedAt = Date.now();
    if (msg !== lastLoggedError) {
      lastLoggedError = msg;
      console.error(`[MODUS] Device media detection: ${msg}`);
    }
    return;
  }

  error = '';
  lastLoggedError = '';
  supported = true;
  const list: any[] = Array.isArray(message.sessions) ? message.sessions : message.sessions ? [message.sessions] : [];
  sessionCount = list.length;
  const nowMs = Date.now();
  const playing = list.filter((s) => s && (s.playing === true || s.status === 'Playing'));
  const withText = playing.filter((s) => clean(s.title, 160) || clean(s.subtitle, 160) || clean(s.artist, 120));
  // The Windows-selected session wins when several apps play at once; otherwise keep the OS order.
  withText.sort((a, b) => Number(Boolean(b.current)) - Number(Boolean(a.current)));
  const next = withText[0] ? toDeviceTrack(withText[0], nowMs) : null;
  if (next) {
    const prev = deviceTrack;
    if (prev && prev.appId === next.appId && prev.title === next.title && Math.abs(next.position - prev.position) <= 2) {
      // Many apps (for example Edge video tabs) do not advance SMTC position every poll.
      // Keep the first start time so the bar timer runs; a real seek (more than 2 s) resets it.
      next.startedAt = prev.startedAt;
    }
  }
  deviceTrack = next;
  updatedAt = nowMs;
}

async function consumeLines(stream: ReadableStream<Uint8Array>, onLine: (line: string) => void) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line) onLine(line);
      }
    }
  } catch { /* stream closed */ }
  const rest = (buffer + decoder.decode()).trim();
  if (rest) onLine(rest);
}

function scheduleRetry() {
  if (stopped || retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    launch();
  }, RETRY_MS);
}

function launch() {
  if (stopped || !IS_WINDOWS) return;
  try {
    const proc = Bun.spawn([
      process.env.MODUS_POWERSHELL || 'powershell.exe',
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy', 'Bypass',
      '-File', SCRIPT_PATH,
      '-IntervalMs', String(POLL_MS),
      '-ParentPid', String(process.pid),
    ], {
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
      windowsHide: true,
    });
    child = proc;
    let stderrText = '';
    if (proc.stdout) consumeLines(proc.stdout, handleLine).catch(() => {});
    if (proc.stderr) consumeLines(proc.stderr, (line) => { if (stderrText.length < 600) stderrText += `${line} `; }).catch(() => {});
    proc.exited.then((code) => {
      if (child === proc) child = null;
      if (stopped) return;
      deviceTrack = null;
      updatedAt = Date.now();
      if (code !== 0 && !error) {
        error = clean(stderrText, 300) || `Device media watcher stopped (code ${code}).`;
        if (error !== lastLoggedError) {
          lastLoggedError = error;
          console.error(`[MODUS] Device media detection: ${error}`);
        }
      }
      scheduleRetry();
    }).catch(() => {
      if (child === proc) child = null;
      scheduleRetry();
    });
  } catch (e: any) {
    error = `Could not start the device media watcher: ${clean(e?.message || e, 200)}`;
    supported = false;
    if (error !== lastLoggedError) {
      lastLoggedError = error;
      console.error(`[MODUS] Device media detection: ${error}`);
    }
    scheduleRetry();
  }
}

export function startSystemMediaWatch() {
  if (started) return;
  started = true;
  if (!IS_WINDOWS) return;
  launch();
}

export function stopSystemMediaWatch() {
  stopped = true;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  if (child) {
    try { child.kill(); } catch { /* already gone */ }
    child = null;
  }
}

export function getDeviceNowPlaying(): DeviceNowPlaying | null {
  return deviceTrack;
}

export function getDeviceMediaStatus(): DeviceMediaStatus {
  return { supported, error, sessions: sessionCount, updatedAt };
}

startSystemMediaWatch();
process.once('exit', () => { stopSystemMediaWatch(); });
