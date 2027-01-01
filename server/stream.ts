// MODUS Broadcast Studio — live RTMP engine, WebSocket ingest and recording.
// The browser composes the scene and mixes the audio, then sends WebM (VP8/Opus) chunks over a
// WebSocket. The server transcodes that stream with FFmpeg to H.264/AAC and publishes it to an
// RTMP or RTMPS destination. When recording is enabled, the same WebM chunks are saved to disk
// and become a video asset in the library when the session ends. Stream targets and keys stay in
// memory only and are removed from errors and logs.
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { TMP_DIR, uid } from './db';
import { FFMPEG, runCmd } from './media';
import { createAssetFromPath } from './storage';

export const STREAM_TMP = join(TMP_DIR, 'streams');
mkdirSync(STREAM_TMP, { recursive: true });

export class StreamError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type WsData = { sessionId: string; token: string };

type StreamStats = {
  frame: number;
  fps: number;
  bitrateKbps: number;
  speed: number;
  outTimeMs: number;
  dropFrames: number;
  dupFrames: number;
  lastProgressAt: number;
};

export type StreamDestinationState = {
  name: string;
  host: string;
  target: string;
  streamKey: string;
  status: 'connecting' | 'live' | 'failed';
  error: string;
  outputIndex: number;
};

type StreamSession = {
  id: string;
  token: string;
  userId: string | null;
  createdAt: number;
  startedAt: number;
  endedAt: number | null;
  status: 'starting' | 'active' | 'stopping' | 'ended' | 'error';
  error: string;
  live: boolean;
  record: boolean;
  destinationName: string;
  destinationHost: string;
  target: string;
  streamKey: string;
  destinations: StreamDestinationState[];
  width: number;
  height: number;
  fps: number;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  encoder: 'libx264' | 'h264_nvenc';
  preset: string;
  keyframeSec: number;
  recordingName: string;
  folderId: string | null;
  projectId: string | null;
  ws: any | null;
  connected: boolean;
  ffmpeg: any | null;
  ffmpegExited: boolean;
  rawPath: string;
  rawWriter: any | null;
  rawBytes: number;
  chunks: number;
  bytesIn: number;
  queueBytes: number;
  writeChain: Promise<void>;
  stderrTail: string[];
  stats: StreamStats;
  startupTimer: ReturnType<typeof setTimeout> | null;
  stopping: boolean;
  finalized: boolean;
  finalizePromise: Promise<void> | null;
  recordingAssetId: string | null;
  recordingError: string;
  recordingAsset: any | null;
};

export type PublicStreamSession = {
  id: string;
  status: StreamSession['status'];
  error: string | null;
  live: boolean;
  record: boolean;
  connected: boolean;
  startedAt: string;
  startedAtMs: number;
  endedAt: string | null;
  elapsedMs: number;
  destinationName: string;
  destinationHost: string;
  destinations: { name: string; host: string; status: StreamDestinationState['status']; error: string; outputIndex: number }[];
  width: number;
  height: number;
  fps: number;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  encoder: string;
  preset: string;
  keyframeSec: number;
  bytesIn: number;
  recordingBytes: number;
  recordingName: string;
  recordingAssetId: string | null;
  recordingError: string | null;
  recordingAsset: any | null;
  stats: StreamStats;
};

const PRESETS = ['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium'];

const sessions = new Map<string, StreamSession>();
const history: PublicStreamSession[] = [];
let activeId: string | null = null;

const clean = (value: unknown, max: number) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const clampInt = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};
const evenInt = (value: unknown, min: number, max: number, fallback: number) => {
  const n = clampInt(value, min, max, fallback);
  return n % 2 === 0 ? n : Math.max(min, Math.min(max, n - 1));
};

function localStamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

// ---------- Capability information ----------

type StreamInfo = {
  ffmpeg: string;
  ready: boolean;
  encoders: { libx264: boolean; h264_nvenc: boolean };
  rtmp: boolean;
  error: string;
};
let infoCache: StreamInfo | null = null;

export function getStreamInfo(): StreamInfo {
  if (infoCache) return infoCache;
  let encoders = { libx264: false, h264_nvenc: false };
  let rtmp = false;
  let error = '';
  try {
    const enc = Bun.spawnSync([FFMPEG, '-hide_banner', '-encoders'], { stdout: 'pipe', stderr: 'pipe' });
    const encText = new TextDecoder().decode(enc.stdout || new Uint8Array());
    encoders = { libx264: /\blibx264\b/.test(encText), h264_nvenc: /\bh264_nvenc\b/.test(encText) };
    const proto = Bun.spawnSync([FFMPEG, '-hide_banner', '-protocols'], { stdout: 'pipe', stderr: 'pipe' });
    const protoText = new TextDecoder().decode(proto.stdout || new Uint8Array());
    rtmp = /\brtmps?\b/.test(protoText);
    if (!encoders.libx264 && !encoders.h264_nvenc) error = 'This FFmpeg build has no H.264 encoder. Install FFmpeg with libx264 or set FFMPEG_PATH.';
    else if (!rtmp) error = 'This FFmpeg build has no RTMP support. Install FFmpeg with RTMP support or set FFMPEG_PATH.';
  } catch (e: any) {
    error = `FFmpeg was not found (${clean(e?.message || e, 160)}). Install FFmpeg, or set FFMPEG_PATH, then restart MODUS.`;
  }
  infoCache = { ffmpeg: FFMPEG, ready: Boolean((encoders.libx264 || encoders.h264_nvenc) && rtmp), encoders, rtmp, error };
  return infoCache;
}

// ---------- Destination helpers ----------

function normalizeDestination(input: any): { target: string; host: string; app: string } {
  const rawUrl = String(input?.url || '').trim();
  const key = String(input?.key || '').trim();
  if (!rawUrl) throw new StreamError(400, 'Enter an RTMP server URL (for example rtmp://live.twitch.tv/app/).');
  if (/[\u0000-\u001f\u007f|\s]/.test(rawUrl)) throw new StreamError(400, 'The RTMP URL must not contain spaces, control characters or the | symbol.');
  if (/[\u0000-\u001f\u007f|\s]/.test(key)) throw new StreamError(400, 'The stream key must not contain spaces, control characters or the | symbol.');
  let target = rawUrl;
  if (key) target = `${rawUrl.replace(/\/+$/, '')}/${key.replace(/^\/+/, '')}`;
  if (target.length > 1500) throw new StreamError(400, 'The stream URL is too long.');
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    throw new StreamError(400, 'The stream URL is not valid. Check the URL and stream key.');
  }
  if (url.protocol !== 'rtmp:' && url.protocol !== 'rtmps:') {
    throw new StreamError(400, 'The stream URL must start with rtmp:// or rtmps://.');
  }
  if (!url.hostname) throw new StreamError(400, 'The stream URL needs a server host name.');
  const hasPath = url.pathname.replace(/\/+/g, '/').length > 1;
  if (!hasPath) throw new StreamError(400, 'The RTMP URL needs an app path, and usually a stream key. Example: rtmp://live.twitch.tv/app/ plus your stream key.');
  return { target, host: url.hostname, app: url.pathname };
}

function redact(s: StreamSession, text: string): string {
  let out = String(text || '');
  const pairs: { target: string; streamKey: string }[] = [
    ...(Array.isArray(s.destinations) ? s.destinations.map((d) => ({ target: d.target, streamKey: d.streamKey })) : []),
    { target: s.target, streamKey: s.streamKey },
  ];
  for (const p of pairs) {
    if (p.streamKey && p.streamKey.length >= 3) out = out.split(p.streamKey).join('***');
    if (p.target) {
      const safe = p.target.replace(/^(rtmps?:\/\/[^/]+).*$/i, '$1/***');
      out = out.split(p.target).join(safe);
    }
  }
  out = out.replace(/rtmps?:\/\/[^\s"'<>]+/gi, (m) => {
    if (m.includes('***')) return m;
    try {
      const u = new URL(m);
      return `${u.protocol}//${u.host}/***`;
    } catch {
      return 'rtmp://***';
    }
  });
  return out;
}

function friendlyFfmpegError(s: StreamSession, tail: string[]): string {
  const text = redact(s, tail.join(' '));
  const low = text.toLowerCase();
  if (/unknown encoder|encoder .* not found|not compiled|no such filter/.test(low)) {
    return `FFmpeg could not start the video encoder. In Output settings, choose another encoder. Detail: ${clean(text, 240)}`;
  }
  if (/connection refused|could not connect|connection to tcp|failed to resolve hostname|name or service not known/.test(low)) {
    return `Could not connect to ${s.destinationHost}. Check the stream URL, port and internet connection. Detail: ${clean(text, 200)}`;
  }
  if (/input\/output error|broken pipe|server error|failed to update header|connection reset/.test(low)) {
    return `The RTMP server at ${s.destinationHost} closed the connection. Check the stream key and that the destination is ready for a stream. Detail: ${clean(text, 200)}`;
  }
  if (/timed out|timeout/.test(low)) {
    return `The connection to ${s.destinationHost} timed out. Check the URL and internet connection.`;
  }
  const last = tail.filter((l) => l && !/^\s*$/.test(l)).slice(-2).join(' ');
  return `FFmpeg stopped${last ? `: ${clean(last, 260)}` : ' unexpectedly.'}`;
}

// ---------- Public views ----------

function publicSession(s: StreamSession): PublicStreamSession {
  const endedAt = s.endedAt;
  const stats = { ...s.stats };
  // FFmpeg's tee muxer reports bitrate=N/A. Fall back to a real measured rate from
  // the WebM bytes received over the session so the Stats dock never shows a blank
  // bitrate while a multistream is running.
  if ((!stats.bitrateKbps || !Number.isFinite(stats.bitrateKbps)) && s.live && s.bytesIn > 0) {
    const refMs = stats.outTimeMs > 500 ? stats.outTimeMs : Math.max(500, (endedAt || Date.now()) - s.startedAt);
    stats.bitrateKbps = Math.max(1, Math.round((s.bytesIn * 8) / refMs));
  }
  return {
    id: s.id,
    status: s.status,
    error: s.error || null,
    live: s.live,
    record: s.record,
    connected: s.connected,
    startedAt: new Date(s.startedAt).toISOString(),
    startedAtMs: s.startedAt,
    endedAt: endedAt ? new Date(endedAt).toISOString() : null,
    elapsedMs: Math.max(0, (endedAt || Date.now()) - s.startedAt),
    destinationName: s.destinationName,
    destinationHost: s.destinationHost,
    destinations: (s.destinations || []).map((d) => ({ name: d.name, host: d.host, status: d.status, error: d.error || '', outputIndex: d.outputIndex })),
    width: s.width,
    height: s.height,
    fps: s.fps,
    videoBitrateKbps: s.videoBitrateKbps,
    audioBitrateKbps: s.audioBitrateKbps,
    encoder: s.encoder,
    preset: s.preset,
    keyframeSec: s.keyframeSec,
    bytesIn: s.bytesIn,
    recordingBytes: s.rawBytes,
    recordingName: s.recordingName,
    recordingAssetId: s.recordingAssetId,
    recordingError: s.recordingError || null,
    recordingAsset: s.recordingAsset || null,
    stats,
  };
}

function remember(s: StreamSession) {
  const pub = publicSession(s);
  const i = history.findIndex((h) => h.id === pub.id);
  if (i >= 0) history.splice(i, 1);
  history.unshift(pub);
  if (history.length > 16) history.length = 16;
}

export function getStreamStatus() {
  const active = activeId ? sessions.get(activeId) : null;
  return {
    active: active && !active.finalized ? publicSession(active) : null,
    recent: history,
    info: getStreamInfo(),
    serverTime: new Date().toISOString(),
  };
}

// ---------- FFmpeg live encoder ----------

function buildFfmpegArgs(s: StreamSession): string[] {
  const gop = Math.max(1, Math.round(s.fps * s.keyframeSec));
  const encoderArgs = s.encoder === 'h264_nvenc'
    ? [
        '-c:v', 'h264_nvenc', '-preset', 'p4', '-tune', 'll', '-rc', 'cbr', '-zerolatency', '1',
        '-b:v', `${s.videoBitrateKbps}k`, '-maxrate', `${s.videoBitrateKbps}k`, '-bufsize', `${s.videoBitrateKbps * 2}k`,
        '-g', String(gop), '-keyint_min', String(gop), '-pix_fmt', 'yuv420p', '-r', String(s.fps),
      ]
    : [
        '-c:v', 'libx264', '-preset', s.preset, '-tune', 'zerolatency',
        '-b:v', `${s.videoBitrateKbps}k`, '-maxrate', `${s.videoBitrateKbps}k`, '-bufsize', `${s.videoBitrateKbps * 2}k`,
        '-g', String(gop), '-keyint_min', String(gop), '-sc_threshold', '0', '-pix_fmt', 'yuv420p', '-r', String(s.fps),
      ];
  const base = [
    '-hide_banner', '-loglevel', 'warning', '-nostats', '-stats_period', '0.5',
    '-fflags', '+genpts',
    '-f', 'webm', '-i', 'pipe:0',
    '-map', '0:v:0', '-map', '0:a:0?',
    ...encoderArgs,
    '-c:a', 'aac', '-b:a', `${s.audioBitrateKbps}k`, '-ar', '48000', '-ac', '2',
  ];
  const dests = Array.isArray(s.destinations) && s.destinations.length ? s.destinations : [];
  if (dests.length <= 1) {
    // Single destination keeps the original FLV output arguments exactly.
    return [
      ...base,
      '-f', 'flv', '-flvflags', 'no_duration_filesize',
      '-progress', 'pipe:1',
      dests[0]?.target || s.target,
    ];
  }
  // Multistream: encode H.264/AAC once and let the tee muxer fan the stream out.
  // Tested with FFmpeg 6.1.1: the tee default does not abort when a slave fails, so the
  // primary target uses onfail=abort explicitly and stops the session with an error.
  // Later targets use onfail=ignore so one dead secondary does not interrupt the others.
  const escapeTeeUrl = (url: string) => url.replace(/[\\'\[\],;]/g, (ch) => `\\${ch}`);
  const teeSpec = dests.map((d, i) => `[f=flv${i === 0 ? ':onfail=abort' : ':onfail=ignore'}]${escapeTeeUrl(d.target)}`).join('|');
  return [
    ...base,
    '-f', 'tee',
    '-progress', 'pipe:1',
    teeSpec,
  ];
}

async function consumeLines(stream: ReadableStream<Uint8Array> | undefined | null, onLine: (line: string) => void) {
  if (!stream) return;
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
        const line = buffer.slice(0, nl).replace(/\r$/, '');
        buffer = buffer.slice(nl + 1);
        if (line) onLine(line);
      }
    }
  } catch { /* stream closed */ }
  const rest = (buffer + decoder.decode()).trim();
  if (rest) onLine(rest);
}

function parseProgressLine(s: StreamSession, rawLine: string) {
  const line = rawLine.trim();
  const eq = line.indexOf('=');
  if (eq < 0) return;
  const key = line.slice(0, eq);
  const value = line.slice(eq + 1);
  const num = Number.parseFloat(value);
  if (!Number.isFinite(num)) return;
  if (key === 'frame') s.stats.frame = Math.max(0, Math.round(num));
  else if (key === 'fps') s.stats.fps = Math.round(num * 100) / 100;
  else if (key === 'bitrate') s.stats.bitrateKbps = Math.round(num * 10) / 10;
  else if (key === 'speed') s.stats.speed = Math.round(num * 100) / 100;
  else if (key === 'out_time_us' || key === 'out_time_ms') s.stats.outTimeMs = Math.max(0, Math.round(num / 1000));
  else if (key === 'drop_frames') s.stats.dropFrames = Math.max(0, Math.round(num));
  else if (key === 'dup_frames') s.stats.dupFrames = Math.max(0, Math.round(num));
  else return;
  s.stats.lastProgressAt = Date.now();
}

function launchFfmpeg(s: StreamSession) {
  if (s.ffmpeg || !s.live || s.stopping || s.finalized) return;
  try {
    const proc = Bun.spawn([FFMPEG, ...buildFfmpegArgs(s)], {
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'pipe',
      env: { ...process.env },
    });
    s.ffmpeg = proc;
    consumeLines(proc.stdout, (line) => parseProgressLine(s, line)).catch(() => {});
    consumeLines(proc.stderr, (line) => {
      const rawLine = String(line || '');
      // In tee mode FFmpeg logs per-output failures like "Slave muxer #1 failed: ...".
      // Mark that destination as failed while the remaining outputs keep streaming.
      if (s.destinations.length > 1) {
        const m = rawLine.match(/Slave muxer #(\d+)\s+failed/i) || rawLine.match(/tee[^\n]*?#(\d+)[^\n]*?fail/i);
        if (m) {
          const idx = Number(m[1]);
          const dest = s.destinations.find((d) => d.outputIndex === idx);
          if (dest && dest.status !== 'failed') {
            dest.status = 'failed';
            const rawDetail = clean(redact(s, rawLine.replace(/^.*?failed:?\s*/i, '').replace(/,?\s*continuing with \d+\/\d+ slaves\.?/i, '')), 200);
            const friendly = /error opening|connection to tcp|cannot open connection|error number|aborting/i.test(rawLine)
              ? `Could not connect to ${dest.host}. Check the URL, port and network.`
              : rawDetail;
            dest.error = friendly || 'The target closed or refused the connection.';
          }
        }
      }
      const safe = redact(s, line).trim();
      if (!safe) return;
      s.stderrTail.push(safe);
      if (s.stderrTail.length > 30) s.stderrTail.shift();
    }).catch(() => {});
    proc.exited.then((code: number) => {
      s.ffmpegExited = true;
      if (s.finalized || s.stopping || s.finalizePromise) return;
      if (code !== 0) {
        failSession(s, friendlyFfmpegError(s, s.stderrTail));
      } else {
        // FFmpeg ended on its own (for example the destination closed the stream).
        failSession(s, `The stream to ${s.destinationHost} ended.`);
      }
    }).catch(() => {
      s.ffmpegExited = true;
      if (!s.finalized && !s.stopping && !s.finalizePromise) failSession(s, 'The FFmpeg process stopped.');
    });
  } catch (e: any) {
    failSession(s, `Could not start FFmpeg: ${clean(e?.message || e, 200)}`);
  }
}

// ---------- Recording and finalizing ----------

function openRawWriter(s: StreamSession) {
  if (s.rawWriter || !s.record) return;
  try {
    mkdirSync(STREAM_TMP, { recursive: true });
    s.rawWriter = Bun.file(s.rawPath).writer();
  } catch (e: any) {
    s.recordingError = `Could not start the local recording file: ${clean(e?.message || e, 180)}`;
  }
}

function safeRecordingName(name: string): string {
  const base = clean(name, 110).replace(/[\\/:*?"<>|]+/g, '-').replace(/\.webm$/i, '').trim();
  return base || `MODUS Stream ${localStamp()}`;
}

async function finalizeRecording(s: StreamSession) {
  if (!s.record) return;
  const rawExists = existsSync(s.rawPath);
  if (!s.rawWriter && !rawExists) return;
  try { await s.rawWriter?.end(); } catch { /* ignore */ }
  s.rawWriter = null;
  if (!rawExists || s.rawBytes < 128 || statSync(s.rawPath).size < 128) {
    try { if (rawExists) unlinkSync(s.rawPath); } catch { /* ignore */ }
    if (!s.recordingError) s.recordingError = 'The recording was too short to save.';
    return;
  }
  // MediaRecorder WebM files have no duration or cues. Remux with FFmpeg when possible so players
  // can seek; if that fails, keep the raw WebM (it still plays in browsers).
  let sourcePath = s.rawPath;
  const remuxPath = join(STREAM_TMP, `final-${s.id}.webm`);
  try {
    const res = await runCmd(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-fflags', '+genpts', '-i', s.rawPath, '-c', 'copy', '-f', 'webm', remuxPath], 180000);
    if (res.code === 0 && existsSync(remuxPath) && statSync(remuxPath).size > 512) sourcePath = remuxPath;
  } catch { /* use the raw WebM */ }
  try {
    const asset = await createAssetFromPath(sourcePath, {
      name: `${safeRecordingName(s.recordingName)}.webm`,
      kind: 'video',
      mime: 'video/webm',
      ext: 'webm',
      folderId: s.folderId,
      projectId: s.projectId,
      ownerId: s.userId,
      tags: ['stream recording'],
      source: 'stream-recording',
      move: true,
      meta: {
        recording: true,
        width: s.width,
        height: s.height,
        fps: s.fps,
        source: 'MODUS Broadcast Studio',
        recordedAt: new Date(s.startedAt).toISOString(),
        destinationHost: s.live ? s.destinationHost : '',
      },
    });
    s.recordingAsset = asset;
    s.recordingAssetId = asset.id;
  } catch (e: any) {
    s.recordingError = `The recording could not be saved to the library: ${clean(e?.message || e, 220)}`;
  } finally {
    for (const p of [s.rawPath, remuxPath]) {
      try { if (existsSync(p)) unlinkSync(p); } catch { /* ignore */ }
    }
  }
}

function finishSession(s: StreamSession, opts: { killFfmpeg?: boolean } = {}): Promise<void> {
  if (s.finalizePromise) return s.finalizePromise;
  s.stopping = true;
  s.status = 'stopping';
  if (s.startupTimer) { clearTimeout(s.startupTimer); s.startupTimer = null; }
  const ws = s.ws;
  s.ws = null;
  s.connected = false;
  if (ws) {
    try { ws.close(s.error ? 1011 : 1000, s.error ? 'Stream failed' : 'Stream stopped'); } catch { /* ignore */ }
  }
  s.finalizePromise = (async () => {
    // Let all queued media chunks reach the encoder and the recording file first.
    try { await s.writeChain; } catch { /* ignore */ }
    if (s.ffmpeg) {
      const proc = s.ffmpeg;
      if (opts.killFfmpeg) {
        try { proc.kill('SIGKILL'); } catch { /* ignore */ }
      } else {
        try { proc.stdin?.end(); } catch { /* ignore */ }
      }
      if (!s.ffmpegExited) {
        const exited = await Promise.race([
          proc.exited.then(() => true).catch(() => true),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 9000)),
        ]);
        if (!exited) {
          try { proc.kill('SIGKILL'); } catch { /* ignore */ }
          try { await proc.exited; } catch { /* ignore */ }
        }
      }
    }
    await finalizeRecording(s);
    s.endedAt = Date.now();
    s.status = s.error ? 'error' : 'ended';
    s.finalized = true;
    if (activeId === s.id) activeId = null;
    sessions.delete(s.id);
    remember(s);
  })().catch(async (e: any) => {
    if (!s.error) s.error = `Stream stop error: ${clean(e?.message || e, 220)}`;
    s.endedAt = Date.now();
    s.status = 'error';
    s.finalized = true;
    if (activeId === s.id) activeId = null;
    sessions.delete(s.id);
    remember(s);
  });
  return s.finalizePromise;
}

function failSession(s: StreamSession, message: string) {
  if (s.finalized || s.finalizePromise) return;
  const msg = redact(s, clean(message, 500)) || 'The stream stopped because of an error.';
  s.error = msg;
  void finishSession(s, { killFfmpeg: true });
}

// ---------- Ingest and writes ----------

const encoderPipeFailures = new Set<string>();

function failEncoderPipe(s: StreamSession) {
  if (encoderPipeFailures.has(s.id) || s.finalized || s.finalizePromise || s.stopping) return;
  encoderPipeFailures.add(s.id);
  const proc = s.ffmpeg;
  const finish = () => {
    if (s.finalized || s.finalizePromise || s.stopping) return;
    const friendly = friendlyFfmpegError(s, s.stderrTail);
    const msg = /FFmpeg stopped unexpectedly/.test(friendly)
      ? `The RTMP server at ${s.destinationHost} closed the connection. Check the stream URL and stream key.`
      : friendly;
    failSession(s, msg);
  };
  // Let FFmpeg exit and flush its error output so the message names the real cause.
  if (proc && !s.ffmpegExited) {
    Promise.race([
      proc.exited.catch(() => 0),
      new Promise<number>((resolve) => setTimeout(() => resolve(-1), 2500)),
    ]).then(() => setTimeout(finish, 80)).catch(() => finish());
  } else {
    setTimeout(finish, 80);
  }
}

function enqueueChunk(s: StreamSession, buf: Buffer) {
  if (s.finalized || s.stopping || !buf.length) return;
  if (s.chunks === 0) {
    if (s.startupTimer) { clearTimeout(s.startupTimer); s.startupTimer = null; }
    s.status = 'active';
    for (const d of s.destinations) {
      if (d.status !== 'failed') d.status = 'live';
    }
    openRawWriter(s);
  }
  s.chunks += 1;
  s.bytesIn += buf.length;
  const MAX_QUEUE = 64 * 1024 * 1024;
  if (s.queueBytes + buf.length > MAX_QUEUE) {
    failSession(s, 'The encoder is not keeping up with the stream. Lower the resolution, frame rate or bitrate and try again.');
    return;
  }
  s.queueBytes += buf.length;
  s.writeChain = s.writeChain.then(async () => {
    try {
      if (s.rawWriter) {
        try {
          const w: any = s.rawWriter.write(buf);
          if (w && typeof w.then === 'function') await w;
          const fl: any = s.rawWriter.flush();
          if (fl && typeof fl.then === 'function') await fl;
          s.rawBytes += buf.length;
        } catch (e: any) {
          if (!s.recordingError) s.recordingError = `Could not write the local recording file: ${clean(e?.message || e, 180)}`;
          s.rawWriter = null;
        }
      }
      if (s.ffmpeg && s.ffmpeg.stdin && !s.ffmpegExited) {
        try {
          const sink: any = s.ffmpeg.stdin;
          const w: any = sink.write(buf);
          if (w && typeof w.then === 'function') await w;
          const fl: any = typeof sink.flush === 'function' ? sink.flush() : null;
          if (fl && typeof fl.then === 'function') await fl;
        } catch {
          failEncoderPipe(s);
        }
      }
    } finally {
      s.queueBytes = Math.max(0, s.queueBytes - buf.length);
    }
  });
}

// ---------- Start and stop (called by API routes) ----------

export function startStreamSession(user: any, input: any) {
  const live = Boolean(input?.live);
  const record = Boolean(input?.record);
  if (!live && !record) throw new StreamError(400, 'Choose Go Live, Record, or both.');
  if (activeId && sessions.has(activeId)) {
    throw new StreamError(409, 'A stream or recording is already running. Stop it before you start another one.');
  }
  const info = getStreamInfo();
  if (live && !info.ready) throw new StreamError(503, info.error || 'FFmpeg with RTMP and H.264 support is required for live streaming.');
  if (live && !info.rtmp) throw new StreamError(503, 'This FFmpeg build has no RTMP support.');

  const v = input?.video && typeof input.video === 'object' ? input.video : {};
  const a = input?.audio && typeof input.audio === 'object' ? input.audio : {};
  const width = evenInt(v.width, 320, 3840, 1920);
  const height = evenInt(v.height, 240, 2160, 1080);
  const fps = clampInt(v.fps, 15, 60, 30);
  const videoBitrateKbps = clampInt(v.bitrateKbps, 500, 20000, 4500);
  const audioBitrateKbps = clampInt(a.bitrateKbps, 64, 320, 160);
  const keyframeSec = clampInt(v.keyframeSec, 1, 10, 2);
  const encoder: 'libx264' | 'h264_nvenc' = v.encoder === 'h264_nvenc' ? 'h264_nvenc' : 'libx264';
  const preset = PRESETS.includes(String(v.preset)) ? String(v.preset) : 'veryfast';
  if (live) {
    if (encoder === 'h264_nvenc' && !info.encoders.h264_nvenc) throw new StreamError(400, 'NVIDIA NVENC is not available in this FFmpeg build. Choose the software x264 encoder.');
    if (encoder === 'libx264' && !info.encoders.libx264) throw new StreamError(400, 'The x264 encoder is not available in this FFmpeg build. Choose another encoder.');
  }

  let target = '';
  let destinationHost = '';
  let destinationName = '';
  let streamKey = '';
  const destStates: StreamDestinationState[] = [];
  if (live) {
    const rawList: any[] = Array.isArray(input?.destinations) && input.destinations.length
      ? input.destinations
      : (input?.destination ? [input.destination] : []);
    if (!rawList.length) throw new StreamError(400, 'Add at least one RTMP destination URL and stream key before going live.');
    if (rawList.length > 6) throw new StreamError(400, 'Multistream supports up to 6 RTMP destinations per session.');
    const seen = new Set<string>();
    for (const raw of rawList) {
      const dest = normalizeDestination(raw || {});
      if (seen.has(dest.target)) continue; // dedupe identical destination URLs
      seen.add(dest.target);
      destStates.push({
        name: clean(raw?.name, 80) || dest.host,
        host: dest.host,
        target: dest.target,
        streamKey: String(raw?.key || '').trim(),
        status: 'connecting',
        error: '',
        outputIndex: destStates.length,
      });
    }
    if (!destStates.length) throw new StreamError(400, 'Add at least one RTMP destination URL and stream key before going live.');
    const first = destStates[0];
    target = first.target;
    destinationHost = first.host;
    destinationName = first.name;
    streamKey = first.streamKey;
  }

  const id = uid('str_');
  const token = crypto.randomUUID().replace(/-/g, '');
  const ts = Date.now();
  const session: StreamSession = {
    id,
    token,
    userId: user?.id || null,
    createdAt: ts,
    startedAt: ts,
    endedAt: null,
    status: 'starting',
    error: '',
    live,
    record,
    destinationName,
    destinationHost,
    target,
    streamKey,
    destinations: destStates,
    width,
    height,
    fps,
    videoBitrateKbps,
    audioBitrateKbps,
    encoder,
    preset,
    keyframeSec,
    recordingName: safeRecordingName(String(input?.recordingName || '')),
    folderId: input?.folderId ? String(input.folderId) : null,
    projectId: input?.projectId ? String(input.projectId) : null,
    ws: null,
    connected: false,
    ffmpeg: null,
    ffmpegExited: false,
    rawPath: join(STREAM_TMP, `rec-${id}.webm`),
    rawWriter: null,
    rawBytes: 0,
    chunks: 0,
    bytesIn: 0,
    queueBytes: 0,
    writeChain: Promise.resolve(),
    stderrTail: [],
    stats: { frame: 0, fps: 0, bitrateKbps: 0, speed: 0, outTimeMs: 0, dropFrames: 0, dupFrames: 0, lastProgressAt: 0 },
    startupTimer: null,
    stopping: false,
    finalized: false,
    finalizePromise: null,
    recordingAssetId: null,
    recordingError: '',
    recordingAsset: null,
  };
  session.startupTimer = setTimeout(() => {
    session.startupTimer = null;
    if (!session.finalized && session.chunks === 0) {
      failSession(session, 'No video or audio arrived from the browser. Check that the preview page is open, then try again.');
    }
  }, 20000);
  sessions.set(id, session);
  activeId = id;
  return {
    session: publicSession(session),
    wsPath: `/api/stream/ingest?id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`,
  };
}

export async function stopStreamSession(id?: string) {
  const sid = id ? String(id) : activeId;
  const s = sid ? sessions.get(sid) : null;
  if (!s) {
    const recent = (sid && history.find((h) => h.id === sid)) || (!sid ? history[0] : null) || null;
    return { session: recent, stopped: false };
  }
  if (s.finalizePromise) {
    await s.finalizePromise.catch(() => {});
  } else {
    await finishSession(s, { killFfmpeg: false });
  }
  const pub = history.find((h) => h.id === sid) || publicSession(s);
  return { session: pub, stopped: true };
}

// ---------- WebSocket upgrade and handlers ----------

export function handleStreamUpgrade(req: Request, srv: any, url: URL): Response | undefined {
  const jsonRes = (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  if ((req.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return jsonRes('Expected a WebSocket upgrade.', 426);
  const id = url.searchParams.get('id') || '';
  const token = url.searchParams.get('token') || '';
  const s = sessions.get(id);
  if (!s || !token || s.token !== token) return jsonRes('Stream session not found or already closed.', 404);
  if (s.finalized || s.stopping) return jsonRes('This stream session is closed.', 409);
  if (s.ws) return jsonRes('This stream session already has a browser connected.', 409);
  const data: WsData = { sessionId: id, token };
  const upgraded = srv.upgrade(req, { data });
  if (!upgraded) return jsonRes('WebSocket upgrade failed.', 400);
  return undefined;
}

export const streamWebSocket = {
  maxPayloadLength: 16 * 1024 * 1024,
  perMessageDeflate: false,
  open(ws: any) {
    const data = ws?.data as WsData | undefined;
    const s = data ? sessions.get(data.sessionId) : null;
    if (!s || s.token !== data?.token || s.finalized || s.stopping) {
      try { ws.close(1008, 'Invalid stream session'); } catch { /* ignore */ }
      return;
    }
    if (s.ws && s.ws !== ws) {
      try { ws.close(1008, 'Already connected'); } catch { /* ignore */ }
      return;
    }
    s.ws = ws;
    s.connected = true;
    if (s.live) launchFfmpeg(s);
  },
  message(ws: any, message: any) {
    const data = ws?.data as WsData | undefined;
    const s = data ? sessions.get(data.sessionId) : null;
    if (!s || s.ws !== ws || s.finalized || s.stopping) return;
    if (typeof message === 'string') return; // text frames are reserved for control messages
    let buf: Buffer;
    if (Buffer.isBuffer(message)) buf = message;
    else if (message instanceof ArrayBuffer) buf = Buffer.from(message);
    else if (ArrayBuffer.isView(message)) buf = Buffer.from(message.buffer, message.byteOffset, message.byteLength);
    else return;
    enqueueChunk(s, buf);
  },
  close(ws: any) {
    const data = ws?.data as WsData | undefined;
    const s = data ? sessions.get(data.sessionId) : null;
    if (!s) return;
    if (s.ws !== ws) return; // already detached by stop or failure
    s.ws = null;
    s.connected = false;
    if (!s.finalized && !s.finalizePromise) {
      // The browser closed the stream (Stop, reload or closed tab): finish and save the recording.
      void finishSession(s, { killFfmpeg: false });
    }
  },
};

// ---------- Startup cleanup and shutdown safety ----------

try {
  for (const name of readdirSync(STREAM_TMP)) {
    if (/^(rec|final)-.*\.webm$/i.test(name)) {
      try { unlinkSync(join(STREAM_TMP, name)); } catch { /* ignore */ }
    }
  }
} catch { /* ignore */ }

process.once('exit', () => {
  for (const s of sessions.values()) {
    try { s.ffmpeg?.kill('SIGKILL'); } catch { /* ignore */ }
  }
});
