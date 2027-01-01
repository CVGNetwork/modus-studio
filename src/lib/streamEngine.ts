// MODUS Broadcast Studio runtime engine: canvas scene compositor, Web Audio mixer,
// capture sources, MediaRecorder and WebSocket ingest to the local server.
// The engine is UI-agnostic; Streaming.tsx drives it and renders the controls.
import type { StreamAudioCfg, StreamScene, StreamSource } from './streaming';
import { DEFAULT_MEDIA_AUDIO } from './streaming';
import { filterColor, filterNumber, isAudioFilterKind, isVideoFilterKind, type StreamFilter } from './streamFilters';
import { applySpeaker, cameraVideoConstraints, micAudioConstraints } from './devices';

export type EngineEvent =
  | { type: 'capture-started'; sourceId: string }
  | { type: 'capture-ended'; sourceId: string }
  | { type: 'source-status'; sourceId: string; status: 'ready' | 'error'; message?: string }
  | { type: 'ingest-closed'; code: number; reason: string; expected: boolean };

type StripScope = 'mic' | 'desktop' | 'master' | 'media';
type StripNodes = {
  input: GainNode; output: GainNode; filterNodes: AudioNode[]; filterSig: string;
  volume: GainNode; analyser: AnalyserNode; monitor: GainNode;
  scope: StripScope; mediaId?: string;
};

export type StreamAlertPayload = { title?: string; subtitle?: string; accent?: string; durationMs?: number };

type Runtime = {
  kind: 'video' | 'image';
  type: StreamSource['type'];
  el: HTMLVideoElement | HTMLImageElement;
  srcKey?: string;
  stream?: MediaStream | null;
  sourceNode?: MediaStreamAudioSourceNode;
  sceneGate?: GainNode;
  mediaSource?: MediaElementAudioSourceNode;
  mediaNodes?: StripNodes;
};

type Ingest = {
  rec: MediaRecorder;
  ws: WebSocket;
  stream: MediaStream;
  expectedStop: boolean;
};

export type StreamTransitionType = 'cut' | 'fade' | 'wipe' | 'slide';

const clampGain = (value: number) => Math.max(0, Math.min(1.5, Number.isFinite(value) ? value : 1));
const clampAlpha = (value: number) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 1));

function captureErrorMessage(error: any, what: string): string {
  const name = String(error?.name || '');
  if (name === 'NotAllowedError' || name === 'AbortError') return `${what} was cancelled or permission was denied.`;
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return what === 'Microphone' ? 'No microphone was found on this computer.' : what === 'Camera' ? 'No camera was found on this computer.' : 'No screen or window was available.';
  if (name === 'NotReadableError' || name === 'TrackStartError') return `${what} is already in use by another app.`;
  if (name === 'OverconstrainedError') return 'The selected device does not support these settings.';
  if (name === 'SecurityError') return `${what} is blocked by the browser security rules.`;
  return `${what} could not start: ${String(error?.message || error || 'unknown error')}`;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of String(text || '').split(/\r?\n/)) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(''); continue; }
    let line = '';
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (!line || ctx.measureText(test).width <= maxWidth) line = test;
      else { lines.push(line); line = word; }
    }
    lines.push(line);
  }
  return lines.length ? lines : [''];
}

export class StreamEngine {
  canvas: HTMLCanvasElement | null = null;
  private host: HTMLElement | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private scenes: StreamScene[] = [];
  private activeSceneId = '';
  private audio: StreamAudioCfg | null = null;
  private runtimes = new Map<string, Runtime>();
  private listener: (event: EngineEvent) => void;
  private raf = 0;
  private transition: { snapshot: HTMLCanvasElement; start: number; durationMs: number; type: 'fade' | 'wipe' | 'slide' } | null = null;
  private transitionScratch: HTMLCanvasElement | null = null;

  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterAnalyser: AnalyserNode | null = null;
  private masterFilterNodes: AudioNode[] = [];
  private masterFilterSig = '';
  private streamDest: MediaStreamAudioDestinationNode | null = null;

  // Studio Mode preview, Multiview grid and Streamlabs-style alert / goal widgets.
  private previewCanvas: HTMLCanvasElement | null = null;
  private previewCtx: CanvasRenderingContext2D | null = null;
  private previewSceneId: string | null = null;
  private multiviewCanvas: HTMLCanvasElement | null = null;
  private multiviewCtx: CanvasRenderingContext2D | null = null;
  private auxScratch: HTMLCanvasElement | null = null;
  private filterCanvasA: HTMLCanvasElement | null = null;
  private filterCanvasB: HTMLCanvasElement | null = null;
  private activeAlert: { title: string; subtitle: string; accent: string; start: number; durationMs: number } | null = null;
  private alertLog: { title: string; subtitle: string; accent: string; at: number }[] = [];
  private desktopBus: GainNode | null = null;
  private desktopNodes: StripNodes | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micNodes: StripNodes | null = null;
  private levelBuf: Float32Array | null = null;

  private ingest: Ingest | null = null;
  private worker: Worker | null = null;
  private workerUrl = '';
  private fallbackTimer = 0;
  private destroyed = false;

  constructor(listener: (event: EngineEvent) => void = () => {}) {
    this.listener = listener;
  }

  private emit(event: EngineEvent) {
    try { this.listener(event); } catch { /* UI errors must not stop the engine */ }
  }

  // ---------- Canvas and preview ----------

  attach(canvas: HTMLCanvasElement, host: HTMLElement) {
    this.detachCanvas();
    this.destroyed = false;
    this.canvas = canvas;
    this.host = host;
    this.ctx2d = canvas.getContext('2d', { alpha: false });
    const loop = (ts: number) => {
      if (this.destroyed || !this.canvas) return;
      this.drawNow(ts);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  detachCanvas() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.canvas = null;
    this.host = null;
    this.ctx2d = null;
  }

  setOutputSize(width: number, height: number) {
    const canvas = this.canvas;
    if (!canvas) return;
    if (!this.ingest && width > 0 && height > 0 && (canvas.width !== width || canvas.height !== height)) {
      canvas.width = width;
      canvas.height = height;
    }
    this.drawNow();
  }

  /** Studio Mode preview, Multiview and projector surfaces. Pass null to detach a surface. */
  setAuxSurfaces(opts: { previewCanvas?: HTMLCanvasElement | null; previewSceneId?: string | null; multiviewCanvas?: HTMLCanvasElement | null }) {
    if (opts.previewCanvas !== undefined) {
      this.previewCanvas = opts.previewCanvas;
      this.previewCtx = opts.previewCanvas ? opts.previewCanvas.getContext('2d') : null;
    }
    if (opts.previewSceneId !== undefined) this.previewSceneId = opts.previewSceneId;
    if (opts.multiviewCanvas !== undefined) {
      this.multiviewCanvas = opts.multiviewCanvas;
      this.multiviewCtx = opts.multiviewCanvas ? opts.multiviewCanvas.getContext('2d') : null;
    }
    this.drawAux(performance.now());
  }

  /** Show a Streamlabs-style alert on any Alert Box widget sources. */
  triggerAlert(payload: StreamAlertPayload = {}) {
    const accent = /^#[0-9a-f]{6}$/i.test(String(payload.accent || '')) ? String(payload.accent) : '#ff2333';
    const alert = {
      title: String(payload.title || 'NEW FOLLOWER').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60).toUpperCase() || 'NEW FOLLOWER',
      subtitle: String(payload.subtitle || 'Thanks for the support!').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 90),
      accent,
      start: performance.now(),
      durationMs: Math.max(1200, Math.min(20000, Math.round(Number(payload.durationMs) || 5000))),
    };
    this.activeAlert = alert;
    this.alertLog.unshift({ title: alert.title, subtitle: alert.subtitle, accent: alert.accent, at: Date.now() });
    if (this.alertLog.length > 20) this.alertLog.length = 20;
    this.drawNow(alert.start);
  }

  clearAlert() {
    this.activeAlert = null;
    this.drawNow();
  }

  getAlertLog() {
    return this.alertLog.slice();
  }

  syncScenes(scenes: StreamScene[], activeSceneId: string, transition: { type: StreamTransitionType; durationMs: number }) {
    const prevActive = this.activeSceneId;
    const canvas = this.canvas;
    const kind = transition?.type === 'fade' || transition?.type === 'wipe' || transition?.type === 'slide' ? transition.type : 'cut';
    if (canvas && prevActive && prevActive !== activeSceneId) {
      if (kind !== 'cut' && transition.durationMs > 0) {
        try {
          const snapshot = document.createElement('canvas');
          snapshot.width = canvas.width;
          snapshot.height = canvas.height;
          snapshot.getContext('2d')?.drawImage(canvas, 0, 0);
          this.transition = { snapshot, start: performance.now(), durationMs: transition.durationMs, type: kind };
        } catch { /* skip the transition if a snapshot cannot be made */ }
      } else {
        // A cut (or a zero length transition) cancels any transition still running.
        this.transition = null;
      }
    }
    this.scenes = scenes;
    this.activeSceneId = activeSceneId;

    const wanted = new Map<string, StreamSource>();
    for (const scene of scenes) for (const src of scene.sources) wanted.set(src.id, src);
    for (const [id, rt] of [...this.runtimes]) {
      if (!wanted.has(id)) this.destroyRuntime(id, rt);
    }
    for (const src of wanted.values()) {
      if (src.type === 'image' || src.type === 'media') {
        this.ensureMediaRuntime(src);
        const rt = this.runtimes.get(src.id);
        if (rt && rt.type === 'media' && rt.el instanceof HTMLVideoElement) rt.el.loop = src.loop !== false;
      }
      const cap = this.runtimes.get(src.id);
      if (cap && (cap.type === 'display' || cap.type === 'camera')) cap.stream = cap.stream || null;
    }
    this.applyAudioValues();
    this.drawNow();
  }

  private ensureMediaRuntime(src: StreamSource) {
    const url = src.assetId ? `/api/assets/${encodeURIComponent(src.assetId)}/file` : (src.assetUrl || '');
    if (!url) return;
    const key = `${src.type}:${src.assetId || src.assetUrl}`;
    const existing = this.runtimes.get(src.id);
    const wantedKind: 'image' | 'video' = src.type === 'image' ? 'image' : 'video';
    if (existing && existing.srcKey === key && existing.kind === wantedKind) return;
    if (existing) this.destroyRuntime(src.id, existing);

    if (src.type === 'image') {
      const el = document.createElement('img');
      el.alt = '';
      el.decoding = 'async';
      const rt: Runtime = { kind: 'image', type: 'image', el, srcKey: key };
      this.runtimes.set(src.id, rt);
      el.onload = () => { if (this.runtimes.get(src.id) === rt) this.emit({ type: 'source-status', sourceId: src.id, status: 'ready' }); };
      el.onerror = () => { if (this.runtimes.get(src.id) === rt) this.emit({ type: 'source-status', sourceId: src.id, status: 'error', message: 'The image could not be loaded.' }); };
      if (this.host) this.host.appendChild(el);
      el.src = url;
      return;
    }

    const el = document.createElement('video');
    el.playsInline = true;
    el.preload = 'auto';
    el.loop = src.loop !== false;
    const rt: Runtime = { kind: 'video', type: 'media', el, srcKey: key };
    this.runtimes.set(src.id, rt);
    el.addEventListener('loadeddata', () => { if (this.runtimes.get(src.id) === rt) this.emit({ type: 'source-status', sourceId: src.id, status: 'ready' }); });
    el.addEventListener('error', () => { if (this.runtimes.get(src.id) === rt) this.emit({ type: 'source-status', sourceId: src.id, status: 'error', message: 'The video file could not be loaded in this browser. Use MP4 (H.264) or WebM.' }); });
    if (this.host) this.host.appendChild(el);
    el.src = url;
    void el.play().catch(() => { /* playback waits for a click or stream start */ });
    this.attachMediaAudio(src.id, rt);
  }

  private attachMediaAudio(id: string, rt: Runtime) {
    if (rt.mediaSource || !(rt.el instanceof HTMLVideoElement)) return;
    try {
      const ctx = this.ensureAudio();
      const node = ctx.createMediaElementSource(rt.el);
      const nodes = this.buildStrip(node, 'media', id);
      rt.mediaSource = node;
      rt.mediaNodes = nodes;
      this.applyAudioValues();
    } catch { /* video still shows if its audio cannot be routed */ }
  }

  // ---------- Capture sources ----------

  async openCapture(source: StreamSource): Promise<void> {
    const md = navigator.mediaDevices;
    if (!md) throw new Error('Camera, microphone and screen capture need the local browser window.');
    let stream: MediaStream;
    if (source.type === 'display') {
      if (!md.getDisplayMedia) throw new Error('Screen capture is not available in this browser.');
      try {
        stream = await md.getDisplayMedia({ video: { frameRate: { ideal: 30, max: 60 } } as MediaTrackConstraints, audio: true });
      } catch (e: any) {
        throw new Error(captureErrorMessage(e, 'Screen capture'));
      }
    } else if (source.type === 'camera') {
      if (!md.getUserMedia) throw new Error('Camera capture is not available in this browser.');
      const video: MediaTrackConstraints = cameraVideoConstraints({ width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } });
      if (source.deviceId) video.deviceId = { exact: source.deviceId };
      try {
        stream = await md.getUserMedia({ video, audio: false });
      } catch (e: any) {
        throw new Error(captureErrorMessage(e, 'Camera'));
      }
    } else {
      throw new Error('This source does not use camera or screen capture.');
    }
    this.attachCaptureStream(source, stream);
  }

  private attachCaptureStream(source: StreamSource, stream: MediaStream) {
    const old = this.runtimes.get(source.id);
    if (old) this.destroyRuntime(source.id, old);
    const el = document.createElement('video');
    el.muted = true;
    el.playsInline = true;
    el.autoplay = true;
    el.srcObject = stream;
    const rt: Runtime = { kind: 'video', type: source.type, el, stream };
    this.runtimes.set(source.id, rt);
    if (this.host) this.host.appendChild(el);
    void el.play().catch(() => {});
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.addEventListener('ended', () => {
        if (this.runtimes.get(source.id) !== rt) return;
        rt.stream = null;
        this.disconnectDisplayAudio(rt);
        this.applyAudioValues();
        this.emit({ type: 'capture-ended', sourceId: source.id });
      });
    }
    if (stream.getAudioTracks().length) {
      try {
        const ctx = this.ensureAudio();
        const node = ctx.createMediaStreamSource(stream);
        const gate = ctx.createGain();
        gate.gain.value = this.isSourceAudible(source.id) ? 1 : 0;
        node.connect(gate);
        gate.connect(this.desktopBus!);
        rt.sourceNode = node;
        rt.sceneGate = gate;
      } catch { /* the screen can still be shown without its audio */ }
    }
    this.applyAudioValues();
    this.drawNow();
    this.emit({ type: 'capture-started', sourceId: source.id });
    if (stream.getVideoTracks()[0]) this.emit({ type: 'source-status', sourceId: source.id, status: 'ready' });
  }

  private disconnectDisplayAudio(rt: Runtime) {
    try { rt.sceneGate?.disconnect(); } catch { /* ignore */ }
    try { rt.sourceNode?.disconnect(); } catch { /* ignore */ }
    rt.sceneGate = undefined;
    rt.sourceNode = undefined;
  }

  isSourceLive(id: string): boolean {
    const rt = this.runtimes.get(id);
    if (!rt) return false;
    if (rt.type === 'display' || rt.type === 'camera') return Boolean(rt.stream && rt.stream.getVideoTracks().some((t) => t.readyState === 'live'));
    if (rt.type === 'image') return (rt.el as HTMLImageElement).complete && (rt.el as HTMLImageElement).naturalWidth > 0;
    if (rt.type === 'media') return (rt.el as HTMLVideoElement).readyState >= 2;
    return true;
  }

  async mediaControl(id: string, action: 'play' | 'pause' | 'restart') {
    const rt = this.runtimes.get(id);
    if (!rt || !(rt.el instanceof HTMLVideoElement)) return;
    const el = rt.el;
    if (action === 'pause') { el.pause(); return; }
    try {
      await this.resumeAudio();
      if (action === 'restart') el.currentTime = 0;
      await el.play();
    } catch {
      this.emit({ type: 'source-status', sourceId: id, status: 'error', message: 'Playback was blocked by the browser. Click Play again.' });
    }
  }

  // ---------- Audio mixer ----------

  private ensureAudio(): AudioContext {
    if (this.audioCtx) return this.audioCtx;
    const Ctor: any = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctor) throw new Error('This browser does not support Web Audio.');
    const ctx: AudioContext = new Ctor({ sampleRate: 48000, latencyHint: 'interactive' });
    this.audioCtx = ctx;
    // Route monitor playback to the preferred audio output when the browser supports it.
    void applySpeaker(ctx);
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 1;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;
    this.masterAnalyser = analyser;
    this.streamDest = ctx.createMediaStreamDestination();
    this.masterGain.connect(analyser);
    analyser.connect(this.streamDest);
    this.desktopBus = ctx.createGain();
    this.desktopBus.gain.value = 1;
    this.desktopNodes = this.buildStrip(this.desktopBus, 'desktop');
    for (const [id, rt] of this.runtimes) {
      if (rt.type === 'media' && !rt.mediaSource) this.attachMediaAudio(id, rt);
    }
    this.applyAudioValues();
    return ctx;
  }

  async resumeAudio() {
    try {
      const ctx = this.ensureAudio();
      if (ctx.state === 'suspended') await ctx.resume();
    } catch { /* audio can stay suspended until the next click */ }
  }

  private buildStrip(source: AudioNode, scope: StripScope, mediaId?: string): StripNodes {
    const ctx = this.audioCtx!;
    const input = ctx.createGain();
    const output = ctx.createGain();
    const volume = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;
    const monitor = ctx.createGain();
    monitor.gain.value = 0;
    source.connect(input);
    input.connect(output);
    output.connect(volume);
    volume.connect(analyser);
    analyser.connect(this.masterGain!);
    volume.connect(monitor);
    monitor.connect(ctx.destination);
    return { input, output, filterNodes: [], filterSig: '', volume, analyser, monitor, scope, mediaId };
  }

  // ---------- OBS-style audio filter rack (real Web Audio / sample processing) ----------

  private filtersForStrip(scope: StripScope, mediaId?: string): StreamFilter[] {
    let raw: StreamFilter[] = [];
    if (scope === 'media') {
      for (const sc of this.scenes) {
        const src = sc.sources.find((s) => s.id === mediaId);
        if (src) { raw = src.filters || []; break; }
      }
    } else {
      raw = this.audio?.filters?.[scope] || [];
    }
    return raw.filter((f) => f && f.enabled !== false && isAudioFilterKind(f.kind));
  }

  private createAudioFilterNode(f: StreamFilter): AudioNode | null {
    const ctx = this.audioCtx;
    if (!ctx) return null;
    try {
      if (f.kind === 'gain') {
        const g = ctx.createGain();
        g.gain.value = Math.pow(10, filterNumber(f, 'gainDb', 0) / 20);
        return g;
      }
      if (f.kind === 'highpass' || f.kind === 'lowpass') {
        const b = ctx.createBiquadFilter();
        b.type = f.kind;
        b.frequency.value = filterNumber(f, 'freq', f.kind === 'highpass' ? 80 : 12000);
        b.Q.value = 0.707;
        return b;
      }
      if (f.kind === 'compressor') {
        const d = ctx.createDynamicsCompressor();
        d.threshold.value = filterNumber(f, 'thresholdDb', -18);
        d.ratio.value = Math.max(1, filterNumber(f, 'ratio', 4));
        d.attack.value = filterNumber(f, 'attackMs', 10) / 1000;
        d.release.value = filterNumber(f, 'releaseMs', 200) / 1000;
        d.knee.value = 12;
        return d;
      }
      if (f.kind === 'limiter') {
        const d = ctx.createDynamicsCompressor();
        d.threshold.value = filterNumber(f, 'thresholdDb', -1);
        d.ratio.value = 20;
        d.attack.value = 0.001;
        d.release.value = filterNumber(f, 'releaseMs', 60) / 1000;
        d.knee.value = 0;
        return d;
      }
      if (f.kind === 'gate') {
        // Sample-level gate with an attack/release envelope. ScriptProcessor is used only
        // for this node so the gate works in every Chromium/WebKit build without extra files.
        const sp = ctx.createScriptProcessor(1024, 2, 2);
        const threshold = Math.pow(10, filterNumber(f, 'thresholdDb', -38) / 20);
        const attack = Math.max(0.001, filterNumber(f, 'attackMs', 5) / 1000);
        const release = Math.max(0.005, filterNumber(f, 'releaseMs', 180) / 1000);
        const atkCoef = Math.exp(-1 / (ctx.sampleRate * attack));
        const relCoef = Math.exp(-1 / (ctx.sampleRate * release));
        let env = 0;
        sp.onaudioprocess = (ev) => {
          const input = ev.inputBuffer;
          const output = ev.outputBuffer;
          const chans = Math.min(input.numberOfChannels, output.numberOfChannels);
          const frames = output.length;
          for (let i = 0; i < frames; i++) {
            let peak = 0;
            for (let c = 0; c < chans; c++) {
              const v = Math.abs(input.getChannelData(c)[i] || 0);
              if (v > peak) peak = v;
            }
            const target = peak >= threshold ? 1 : 0;
            env = target + (env - target) * (target > env ? atkCoef : relCoef);
            if (env < 0.0005) env = 0;
            for (let c = 0; c < chans; c++) {
              output.getChannelData(c)[i] = (input.getChannelData(c)[i] || 0) * env;
            }
          }
        };
        return sp;
      }
    } catch { /* an unsupported node is skipped; other filters still work */ }
    return null;
  }

  private rebuildStripFilters(strip: StripNodes, filters: StreamFilter[]) {
    const ctx = this.audioCtx;
    if (!ctx) return;
    const sig = JSON.stringify(filters);
    if (sig === strip.filterSig) return;
    try { strip.input.disconnect(); } catch { /* ignore */ }
    for (const n of strip.filterNodes) { try { n.disconnect(); } catch { /* ignore */ } }
    const nodes: AudioNode[] = [];
    let prev: AudioNode = strip.input;
    for (const f of filters) {
      const node = this.createAudioFilterNode(f);
      if (!node) continue;
      try { prev.connect(node); prev = node; nodes.push(node); } catch { /* skip broken filter */ }
    }
    try { prev.connect(strip.output); } catch { /* ignore */ }
    strip.filterNodes = nodes;
    strip.filterSig = sig;
  }

  private applyAudioFilters() {
    const ctx = this.audioCtx;
    if (!ctx) return;
    if (this.masterGain && this.masterAnalyser) {
      const filters = (this.audio?.filters?.master || []).filter((f) => f && f.enabled !== false && isAudioFilterKind(f.kind));
      const sig = JSON.stringify(filters);
      if (sig !== this.masterFilterSig) {
        try { this.masterGain.disconnect(); } catch { /* ignore */ }
        for (const n of this.masterFilterNodes) { try { n.disconnect(); } catch { /* ignore */ } }
        const nodes: AudioNode[] = [];
        let prev: AudioNode = this.masterGain;
        for (const f of filters) {
          const node = this.createAudioFilterNode(f);
          if (!node) continue;
          try { prev.connect(node); prev = node; nodes.push(node); } catch { /* skip */ }
        }
        try { prev.connect(this.masterAnalyser); } catch { /* ignore */ }
        this.masterFilterNodes = nodes;
        this.masterFilterSig = sig;
      }
    }
    if (this.desktopNodes) this.rebuildStripFilters(this.desktopNodes, this.filtersForStrip('desktop'));
    if (this.micNodes) this.rebuildStripFilters(this.micNodes, this.filtersForStrip('mic'));
    for (const rt of this.runtimes.values()) {
      if (rt.mediaNodes && rt.mediaNodes.mediaId) {
        this.rebuildStripFilters(rt.mediaNodes, this.filtersForStrip('media', rt.mediaNodes.mediaId));
      }
    }
  }

  setAudioConfig(audio: StreamAudioCfg) {
    this.audio = audio;
    this.applyAudioValues();
  }

  private isSourceAudible(id: string): boolean {
    const scene = this.scenes.find((s) => s.id === this.activeSceneId);
    const src = scene?.sources.find((s) => s.id === id);
    return Boolean(src && src.visible);
  }

  private applyStrip(nodes: StripNodes, volume: number, muted: boolean, monitor: boolean) {
    nodes.volume.gain.value = muted ? 0 : clampGain(volume);
    nodes.monitor.gain.value = monitor ? 1 : 0;
  }

  private applyAudioValues() {
    const a = this.audio;
    const ctx = this.audioCtx;
    if (!a || !ctx) return;
    if (this.masterGain) this.masterGain.gain.value = a.master.muted ? 0 : clampGain(a.master.volume);
    if (this.desktopNodes) this.applyStrip(this.desktopNodes, a.desktop.volume, a.desktop.muted, a.desktop.monitor);
    if (this.micNodes) this.applyStrip(this.micNodes, a.mic.volume, a.mic.muted, a.mic.monitor);
    this.applyAudioFilters();
    for (const [id, rt] of this.runtimes) {
      const active = this.isSourceAudible(id);
      if (rt.sceneGate) rt.sceneGate.gain.value = active ? 1 : 0;
      if (rt.mediaNodes) {
        const cfg = a.media[id] || DEFAULT_MEDIA_AUDIO;
        this.applyStrip(rt.mediaNodes, active ? cfg.volume : 0, cfg.muted || !active, cfg.monitor && active);
      }
    }
  }

  hasMic(): boolean {
    return Boolean(this.micStream && this.micStream.getAudioTracks().some((t) => t.readyState === 'live'));
  }

  async enableMic(deviceId?: string) {
    const md = navigator.mediaDevices;
    if (!md?.getUserMedia) throw new Error('Microphone capture is not available in this browser.');
    const audio: MediaTrackConstraints = micAudioConstraints({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
    if (deviceId) audio.deviceId = { exact: deviceId };
    let stream: MediaStream;
    try {
      stream = await md.getUserMedia({ audio, video: false });
    } catch (e: any) {
      throw new Error(captureErrorMessage(e, 'Microphone'));
    }
    this.disableMic();
    try {
      const ctx = this.ensureAudio();
      if (ctx.state === 'suspended') { try { await ctx.resume(); } catch { /* ignore */ } }
      const source = ctx.createMediaStreamSource(stream);
      const nodes = this.buildStrip(source, 'mic');
      this.micStream = stream;
      this.micSource = source;
      this.micNodes = nodes;
      const track = stream.getAudioTracks()[0];
      if (track) {
        track.addEventListener('ended', () => {
          if (this.micStream === stream) {
            this.disableMic();
            this.emit({ type: 'capture-ended', sourceId: 'mic' });
          }
        });
      }
      this.applyAudioValues();
    } catch (e) {
      try { stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      throw e;
    }
  }

  disableMic() {
    const stream = this.micStream;
    const source = this.micSource;
    const nodes = this.micNodes;
    this.micStream = null;
    this.micSource = null;
    this.micNodes = null;
    try { source?.disconnect(); } catch { /* ignore */ }
    try { nodes?.input.disconnect(); nodes?.output.disconnect(); nodes?.filterNodes.forEach((n) => n.disconnect()); } catch { /* ignore */ }
    try { nodes?.volume.disconnect(); nodes?.analyser.disconnect(); nodes?.monitor.disconnect(); } catch { /* ignore */ }
    try { stream?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
  }

  async listDevices(kind: 'videoinput' | 'audioinput'): Promise<{ deviceId: string; label: string }[]> {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return [];
      const list = await navigator.mediaDevices.enumerateDevices();
      return list.filter((d) => d.kind === kind).map((d, i) => ({
        deviceId: d.deviceId,
        label: d.label || `${kind === 'videoinput' ? 'Camera' : 'Microphone'} ${i + 1}`,
      }));
    } catch {
      return [];
    }
  }

  readLevels(): Record<string, number> {
    const out: Record<string, number> = { master: 0, mic: 0, desktop: 0 };
    if (!this.audioCtx) return out;
    if (!this.levelBuf) this.levelBuf = new Float32Array(256);
    const buf = this.levelBuf;
    const read = (analyser: AnalyserNode | null | undefined): number => {
      if (!analyser) return 0;
      try {
        analyser.getFloatTimeDomainData(buf as any);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        return Math.min(1, rms * 3.5);
      } catch {
        return 0;
      }
    };
    out.master = read(this.masterAnalyser);
    out.mic = read(this.micNodes?.analyser);
    out.desktop = read(this.desktopNodes?.analyser);
    for (const [id, rt] of this.runtimes) {
      if (rt.mediaNodes) out[id] = read(rt.mediaNodes.analyser);
    }
    return out;
  }

  // ---------- Output: MediaRecorder + WebSocket ingest ----------

  async prepareOutput(mic?: { enabled?: boolean; deviceId?: string }) {
    const ctx = this.ensureAudio();
    try { if (ctx.state === 'suspended') await ctx.resume(); } catch { /* ignore */ }
    if (mic?.enabled && !this.hasMic()) {
      await this.enableMic(mic.deviceId || undefined);
    }
    for (const rt of this.runtimes.values()) {
      if (rt.el instanceof HTMLVideoElement) {
        try { await rt.el.play(); } catch { /* continue; the stream can still run */ }
      }
    }
    this.applyAudioValues();
  }

  async startIngest(opts: { wsPath: string; width: number; height: number; fps: number; videoBitrateKbps: number }): Promise<void> {
    if (this.ingest) throw new Error('A stream or recording is already running.');
    const canvas = this.canvas;
    if (!canvas) throw new Error('The preview canvas is not ready.');
    canvas.width = opts.width;
    canvas.height = opts.height;
    this.drawNow();
    const ctx = this.ensureAudio();
    try { if (ctx.state === 'suspended') await ctx.resume(); } catch { /* ignore */ }
    if (!this.streamDest) throw new Error('The audio mixer is not ready.');
    const mime = ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm'].find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) || '';
    if (typeof MediaRecorder === 'undefined' || !mime) throw new Error('This browser cannot record WebM video. Open MODUS in the packaged Chromium browser.');
    const stream = canvas.captureStream(opts.fps);
    const audioTrack = this.streamDest.stream.getAudioTracks()[0];
    if (audioTrack) stream.addTrack(audioTrack);
    const captureBits = Math.max(1500, Math.round(opts.videoBitrateKbps * 1.25)) * 1000;
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: captureBits, audioBitsPerSecond: 128000 });
    } catch {
      rec = new MediaRecorder(stream, { mimeType: mime });
    }
    const wsUrl = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}${opts.wsPath}`;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let ing: Ingest | null = null;
      const ws = new WebSocket(wsUrl);
      const timer = window.setTimeout(() => fail('The local streaming engine did not answer. Check that the MODUS server is running.'), 10000);

      function fail(message: string) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        try { ws.onopen = null; ws.onclose = null; ws.onerror = null; ws.onmessage = null; } catch { /* ignore */ }
        try { ws.close(1000, 'Failed'); } catch { /* ignore */ }
        stream.getVideoTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
        try { if (rec.state !== 'inactive') rec.stop(); } catch { /* ignore */ }
        reject(new Error(message));
      }

      ws.onopen = () => {
        if (settled) return;
        window.clearTimeout(timer);
        ing = { rec, ws, stream, expectedStop: false };
        this.ingest = ing;
        rec.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            try { if (ws.readyState === WebSocket.OPEN) ws.send(ev.data); } catch { /* ignore */ }
          }
        };
        ws.onclose = (ev) => {
          if (this.ingest === ing) {
            const wasExpected = Boolean(ing?.expectedStop);
            this.clearIngest(ing || undefined);
            if (!wasExpected) this.emit({ type: 'ingest-closed', code: ev.code, reason: ev.reason || '', expected: false });
          }
        };
        ws.onerror = () => { /* the close handler reports the failure */ };
        try {
          rec.start(500);
        } catch (e: any) {
          this.clearIngest(ing);
          fail(`The video recorder could not start: ${String(e?.message || e)}`);
          return;
        }
        this.startWorker(opts.fps);
        settled = true;
        resolve();
      };
      ws.onerror = () => {
        if (!settled) fail('The local streaming engine refused the WebSocket connection.');
      };
      ws.onclose = (ev) => {
        if (!settled) fail(ev.reason || 'The local streaming engine closed the connection before the stream started.');
      };
    });
  }

  hasIngest(): boolean {
    return Boolean(this.ingest);
  }

  async stopIngest(): Promise<void> {
    const ing = this.ingest;
    if (!ing) return;
    ing.expectedStop = true;
    this.stopWorker();
    const rec = ing.rec;
    if (rec.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          window.clearTimeout(t);
          resolve();
        };
        const t = window.setTimeout(finish, 2500);
        rec.addEventListener('stop', () => finish(), { once: true });
        try { rec.stop(); } catch { finish(); }
      });
    }
    const ws = ing.ws;
    if (ws.readyState === WebSocket.OPEN) {
      const start = Date.now();
      while (ws.bufferedAmount > 0 && Date.now() - start < 1500) {
        await new Promise((r) => window.setTimeout(r, 40));
      }
      try { ws.close(1000, 'Stopped'); } catch { /* ignore */ }
    }
    this.clearIngest(ing);
  }

  private clearIngest(ing?: Ingest) {
    const cur = ing || this.ingest;
    if (!cur) return;
    if (this.ingest === cur) this.ingest = null;
    this.stopWorker();
    const ws = cur.ws;
    try { ws.onopen = null; ws.onclose = null; ws.onerror = null; ws.onmessage = null; } catch { /* ignore */ }
    try { if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.close(1000, 'Closed'); } catch { /* ignore */ }
    cur.rec.ondataavailable = null;
    try { if (cur.rec.state !== 'inactive') cur.rec.stop(); } catch { /* ignore */ }
    cur.stream.getVideoTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
  }

  private startWorker(fps: number) {
    this.stopWorker();
    const ms = Math.max(16, 1000 / Math.max(1, fps));
    try {
      const code = "let t=null;onmessage=function(e){var d=e.data||{};if(d.type==='start'){if(t)clearInterval(t);t=setInterval(function(){postMessage(1)},Math.max(16,d.ms||33));}else{if(t)clearInterval(t);t=null;}};";
      const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
      const worker = new Worker(url);
      this.workerUrl = url;
      worker.onmessage = () => { if (this.ingest) this.drawNow(performance.now()); };
      worker.postMessage({ type: 'start', ms });
      this.worker = worker;
    } catch {
      this.fallbackTimer = window.setInterval(() => { if (this.ingest) this.drawNow(performance.now()); }, ms);
    }
  }

  private stopWorker() {
    if (this.worker) {
      try { this.worker.postMessage({ type: 'stop' }); this.worker.terminate(); } catch { /* ignore */ }
      this.worker = null;
    }
    if (this.workerUrl) {
      try { URL.revokeObjectURL(this.workerUrl); } catch { /* ignore */ }
      this.workerUrl = '';
    }
    if (this.fallbackTimer) {
      window.clearInterval(this.fallbackTimer);
      this.fallbackTimer = 0;
    }
  }

  // ---------- Drawing ----------

  private destroyRuntime(id: string, rt: Runtime) {
    if (this.runtimes.get(id) === rt) this.runtimes.delete(id);
    if (rt.type === 'display' || rt.type === 'camera') this.disconnectDisplayAudio(rt);
    try { rt.mediaSource?.disconnect(); } catch { /* ignore */ }
    if (rt.mediaNodes) {
      try { rt.mediaNodes.input.disconnect(); rt.mediaNodes.output.disconnect(); rt.mediaNodes.filterNodes.forEach((n) => n.disconnect()); } catch { /* ignore */ }
      try { rt.mediaNodes.volume.disconnect(); rt.mediaNodes.analyser.disconnect(); rt.mediaNodes.monitor.disconnect(); } catch { /* ignore */ }
    }
    if (rt.stream) {
      try { rt.stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
    }
    if (rt.el instanceof HTMLVideoElement) {
      try { rt.el.pause(); } catch { /* ignore */ }
      try { rt.el.srcObject = null; } catch { /* ignore */ }
      try { rt.el.removeAttribute('src'); rt.el.load(); } catch { /* ignore */ }
    } else {
      rt.el.onload = null;
      rt.el.onerror = null;
      try { rt.el.removeAttribute('src'); } catch { /* ignore */ }
    }
    try { rt.el.remove(); } catch { /* ignore */ }
  }

  drawNow(ts?: number) {
    const ctx = this.ctx2d;
    const canvas = this.canvas;
    if (!ctx || !canvas) return;
    const now = ts ?? performance.now();
    const W = canvas.width;
    const H = canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);
    const scene = this.scenes.find((s) => s.id === this.activeSceneId) || this.scenes[0];
    if (scene) {
      // Sources are listed top first, so draw from the end of the array to the start.
      for (let i = scene.sources.length - 1; i >= 0; i--) {
        const src = scene.sources[i];
        if (src && src.visible) this.drawSource(ctx, src, W, H, now);
      }
    }
    if (this.transition) {
      const tr = this.transition;
      const p = Math.max(0, Math.min(1, (now - tr.start) / Math.max(1, tr.durationMs)));
      if (p < 1) {
        ctx.globalAlpha = 1;
        if (tr.type === 'fade') {
          // Crossfade: the old scene fades out over the new scene.
          ctx.globalAlpha = 1 - p;
          ctx.drawImage(tr.snapshot, 0, 0, W, H);
          ctx.globalAlpha = 1;
        } else if (tr.type === 'wipe') {
          // Wipe: the new scene is revealed from left to right; the old scene stays on the right.
          const edge = Math.max(0, Math.min(W, W * p));
          const sx = tr.snapshot.width * p;
          const sw = Math.max(0, tr.snapshot.width - sx);
          ctx.save();
          ctx.beginPath();
          ctx.rect(edge, 0, W - edge, H);
          ctx.clip();
          if (sw > 0) ctx.drawImage(tr.snapshot, sx, 0, sw, tr.snapshot.height, edge, 0, W - edge, H);
          ctx.restore();
        } else if (tr.type === 'slide') {
          // Slide: the new scene pushes the old scene out to the left.
          if (!this.transitionScratch) this.transitionScratch = document.createElement('canvas');
          const scratch = this.transitionScratch;
          if (scratch.width !== W || scratch.height !== H) { scratch.width = W; scratch.height = H; }
          const sctx = scratch.getContext('2d');
          if (sctx) {
            sctx.setTransform(1, 0, 0, 1, 0, 0);
            sctx.globalAlpha = 1;
            sctx.clearRect(0, 0, W, H);
            sctx.drawImage(canvas, 0, 0, W, H);
            ctx.save();
            ctx.fillStyle = '#000000';
            ctx.fillRect(0, 0, W, H);
            ctx.drawImage(tr.snapshot, -W * p, 0, W, H);
            ctx.drawImage(scratch, W * (1 - p), 0, W, H);
            ctx.restore();
          }
        }
      } else {
        this.transition = null;
      }
    }
    ctx.restore();
    this.drawAux(now);
  }

  private drawSceneTo(ctx: CanvasRenderingContext2D, scene: StreamScene | null | undefined, W: number, H: number, now: number) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);
    if (scene) {
      for (let i = scene.sources.length - 1; i >= 0; i--) {
        const src = scene.sources[i];
        if (src && src.visible) this.drawSource(ctx, src, W, H, now);
      }
    }
    ctx.restore();
  }

  private drawAux(now: number) {
    // Studio Mode preview: the next scene, not yet on air.
    if (this.previewCanvas && this.previewCtx) {
      const c = this.previewCanvas;
      const scene = this.scenes.find((s) => s.id === this.previewSceneId) || null;
      this.drawSceneTo(this.previewCtx, scene, c.width, c.height, now);
    }
    // Multiview grid: Program, Preview and every scene in one canvas.
    if (this.multiviewCanvas && this.multiviewCtx) {
      const c = this.multiviewCanvas;
      const mctx = this.multiviewCtx;
      const W = c.width;
      const H = c.height;
      mctx.save();
      mctx.setTransform(1, 0, 0, 1, 0, 0);
      mctx.fillStyle = '#06070a';
      mctx.fillRect(0, 0, W, H);
      const scenes = this.scenes.slice(0, 16);
      if (scenes.length) {
        const n = scenes.length;
        const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
        const rows = Math.ceil(n / cols);
        const pad = 4;
        const cw = (W - pad * (cols + 1)) / cols;
        const ch = (H - pad * (rows + 1)) / rows;
        if (!this.auxScratch) this.auxScratch = document.createElement('canvas');
        const scratch = this.auxScratch;
        if (scratch.width !== 640 || scratch.height !== 360) { scratch.width = 640; scratch.height = 360; }
        const sctx = scratch.getContext('2d');
        scenes.forEach((sc, i) => {
          if (!sctx) return;
          const col = i % cols;
          const row = Math.floor(i / cols);
          const cx = pad + col * (cw + pad);
          const cy = pad + row * (ch + pad);
          this.drawSceneTo(sctx, sc, 640, 360, now);
          const labelH = Math.min(22, Math.max(12, ch * 0.14));
          const innerH = ch - labelH;
          const ar = 640 / 360;
          let dw = cw;
          let dh = cw / ar;
          if (dh > innerH) { dh = innerH; dw = dh * ar; }
          mctx.fillStyle = '#000000';
          mctx.fillRect(cx, cy, cw, ch);
          mctx.drawImage(scratch, cx + (cw - dw) / 2, cy + (innerH - dh) / 2, dw, dh);
          mctx.fillStyle = 'rgba(8,9,12,0.92)';
          mctx.fillRect(cx, cy + ch - labelH, cw, labelH);
          mctx.textBaseline = 'middle';
          mctx.textAlign = 'left';
          mctx.font = `600 ${Math.max(9, labelH * 0.55)}px "Inter", sans-serif`;
          const isProgram = sc.id === this.activeSceneId;
          const isPreview = !isProgram && sc.id === this.previewSceneId;
          mctx.fillStyle = isProgram ? '#ff6671' : '#e8e8ee';
          mctx.fillText(sc.name, cx + 6, cy + ch - labelH / 2, cw * 0.58);
          if (isProgram || isPreview) {
            mctx.textAlign = 'right';
            mctx.font = `700 ${Math.max(8, labelH * 0.48)}px "JetBrains Mono", monospace`;
            mctx.fillStyle = isProgram ? '#ff5964' : '#f5b942';
            mctx.fillText(isProgram ? 'PROGRAM' : 'PREVIEW', cx + cw - 6, cy + ch - labelH / 2);
          }
          mctx.strokeStyle = isProgram ? '#ff2333' : isPreview ? '#f5b942' : 'rgba(255,255,255,0.14)';
          mctx.lineWidth = isProgram ? 2.5 : 1.5;
          mctx.strokeRect(cx + 0.75, cy + 0.75, cw - 1.5, ch - 1.5);
        });
      }
      mctx.restore();
    }
  }

  private colorFilterString(f: StreamFilter): string {
    const brightness = Math.max(0, 1 + filterNumber(f, 'brightness', 0) / 100);
    const contrast = Math.max(0, 1 + filterNumber(f, 'contrast', 0) / 100);
    const saturate = Math.max(0, 1 + filterNumber(f, 'saturation', 0) / 100);
    const hue = filterNumber(f, 'hue', 0);
    return `brightness(${brightness}) contrast(${contrast}) saturate(${saturate}) hue-rotate(${hue}deg)`;
  }

  private drawMediaFit(ctx: CanvasRenderingContext2D, media: CanvasImageSource, nw: number, nh: number, x: number, y: number, w: number, h: number, fit: StreamSource['fit']) {
    if (fit === 'stretch') {
      ctx.drawImage(media, x, y, w, h);
      return;
    }
    const scale = fit === 'cover' ? Math.max(w / nw, h / nh) : Math.min(w / nw, h / nh);
    const dw = nw * scale;
    const dh = nh * scale;
    const dx = x + (w - dw) / 2;
    const dy = y + (h - dh) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.drawImage(media, dx, dy, dw, dh);
    ctx.restore();
  }

  private getFilterCanvas(which: 'a' | 'b', w: number, h: number): HTMLCanvasElement {
    let c = which === 'a' ? this.filterCanvasA : this.filterCanvasB;
    if (!c) {
      c = document.createElement('canvas');
      if (which === 'a') this.filterCanvasA = c; else this.filterCanvasB = c;
    }
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    return c;
  }

  private applyChromaPixels(data: Uint8ClampedArray, f: StreamFilter) {
    const hex = filterColor(f, 'keyColor', '#00ff00');
    const kr = parseInt(hex.slice(1, 3), 16) / 255;
    const kg = parseInt(hex.slice(3, 5), 16) / 255;
    const kb = parseInt(hex.slice(5, 7), 16) / 255;
    const sim = filterNumber(f, 'similarity', 40) / 100;
    const smooth = Math.max(0.0001, (filterNumber(f, 'smoothness', 10) / 100) * 0.5);
    const spill = Math.max(0, Math.min(1, filterNumber(f, 'spill', 20) / 100));
    const th = sim * 0.65;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (!a) continue;
      const r = data[i] / 255;
      const g = data[i + 1] / 255;
      const b = data[i + 2] / 255;
      const dr = r - kr;
      const dg = g - kg;
      const db = b - kb;
      const dist = Math.sqrt((dr * dr + dg * dg + db * db) / 3);
      let keep = (dist - th) / smooth;
      if (keep < 0) keep = 0;
      else if (keep > 1) keep = 1;
      if (spill > 0 && data[i + 1] > data[i] && data[i + 1] > data[i + 2]) {
        const over = data[i + 1] - Math.max(data[i], data[i + 2]);
        data[i + 1] = Math.max(0, Math.round(data[i + 1] - over * spill));
      }
      data[i + 3] = Math.round(a * keep);
    }
  }

  private applySharpenPixels(data: Uint8ClampedArray, w: number, h: number, amount: number) {
    if (w < 3 || h < 3 || w * h > 900000) return;
    const src = new Uint8ClampedArray(data);
    const a = Math.min(1.2, amount * 1.2);
    const center = 1 + 4 * a;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) {
          const v = src[i + c] * center
            - src[i - 4 + c] * a - src[i + 4 + c] * a
            - src[i - w * 4 + c] * a - src[i + w * 4 + c] * a;
          data[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
      }
    }
  }

  private drawFilteredMedia(ctx: CanvasRenderingContext2D, src: StreamSource, x: number, y: number, w: number, h: number, media: CanvasImageSource, nw: number, nh: number, filters: StreamFilter[], now: number) {
    const crop = filters.find((f) => f.kind === 'crop');
    let dx = x;
    let dy = y;
    let dw = w;
    let dh = h;
    if (crop) {
      const cl = Math.max(0, Math.min(0.45, filterNumber(crop, 'left', 0) / 100));
      const cr = Math.max(0, Math.min(0.45, filterNumber(crop, 'right', 0) / 100));
      const ct = Math.max(0, Math.min(0.45, filterNumber(crop, 'top', 0) / 100));
      const cb = Math.max(0, Math.min(0.45, filterNumber(crop, 'bottom', 0) / 100));
      const pad = Math.max(0, Math.min(0.45, filterNumber(crop, 'pad', 0) / 100));
      dx = x + w * cl;
      dw = w * Math.max(0.02, 1 - cl - cr);
      dy = y + h * ct;
      dh = h * Math.max(0.02, 1 - ct - cb);
      if (pad > 0) {
        dx += dw * pad;
        dy += dh * pad;
        dw *= Math.max(0.02, 1 - 2 * pad);
        dh *= Math.max(0.02, 1 - 2 * pad);
      }
    }
    if (dw < 1 || dh < 1) return;
    const sharpen = filters.find((f) => f.kind === 'sharpen');
    const sharpenAmount = sharpen ? filterNumber(sharpen, 'amount', 0) / 100 : 0;
    const chroma = filters.find((f) => f.kind === 'chroma');
    const color = filters.find((f) => f.kind === 'color');
    const scroll = filters.find((f) => f.kind === 'scroll');
    const maxDim = sharpenAmount > 0 ? 640 : 960;
    const scale = Math.min(1, maxDim / Math.max(dw, dh));
    const sw = Math.max(2, Math.round(dw * scale));
    const sh = Math.max(2, Math.round(dh * scale));
    const A = this.getFilterCanvas('a', sw, sh);
    const ac = A.getContext('2d', { willReadFrequently: true });
    if (!ac) return;
    ac.setTransform(1, 0, 0, 1, 0, 0);
    ac.globalAlpha = 1;
    ac.clearRect(0, 0, sw, sh);
    if (color) ac.filter = this.colorFilterString(color);
    this.drawMediaFit(ac, media, nw, nh, 0, 0, sw, sh, src.fit || 'contain');
    ac.filter = 'none';
    if (chroma || sharpenAmount > 0) {
      const img = ac.getImageData(0, 0, sw, sh);
      if (chroma) this.applyChromaPixels(img.data, chroma);
      if (sharpenAmount > 0) this.applySharpenPixels(img.data, sw, sh, sharpenAmount);
      ac.putImageData(img, 0, 0);
    }
    let source: HTMLCanvasElement = A;
    if (scroll) {
      const sx = filterNumber(scroll, 'speedX', 0);
      const sy = filterNumber(scroll, 'speedY', 0);
      if (sx !== 0 || sy !== 0) {
        const ox = ((sx * now / 1000) % sw + sw) % sw;
        const oy = ((sy * now / 1000) % sh + sh) % sh;
        const B = this.getFilterCanvas('b', sw, sh);
        const bc = B.getContext('2d');
        if (bc) {
          bc.setTransform(1, 0, 0, 1, 0, 0);
          bc.clearRect(0, 0, sw, sh);
          bc.save();
          bc.beginPath();
          bc.rect(0, 0, sw, sh);
          bc.clip();
          for (let tx = -1; tx <= 1; tx++) {
            for (let ty = -1; ty <= 1; ty++) bc.drawImage(A, ox + tx * sw, oy + ty * sh);
          }
          bc.restore();
          source = B;
        }
      }
    }
    ctx.drawImage(source, 0, 0, sw, sh, dx, dy, dw, dh);
  }

  private drawStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, points: number) {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const rad = i % 2 === 0 ? r : r * 0.45;
      const a = -Math.PI / 2 + (i * Math.PI) / points;
      const px = cx + Math.cos(a) * rad;
      const py = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  private drawAlert(ctx: CanvasRenderingContext2D, src: StreamSource, W: number, H: number, now: number) {
    const a = this.activeAlert;
    if (!a) return;
    const elapsed = now - a.start;
    if (elapsed > a.durationMs) { this.activeAlert = null; return; }
    const x = src.x * W;
    const y = src.y * H;
    const w = src.w * W;
    const h = src.h * H;
    if (w <= 4 || h <= 4) return;
    const fadeIn = Math.min(1, elapsed / 280);
    const fadeOut = Math.min(1, Math.max(0, (a.durationMs - elapsed) / 420));
    const alpha = Math.max(0, Math.min(fadeIn, fadeOut)) * clampAlpha(src.opacity ?? 1);
    const pop = 1 + (1 - Math.min(1, elapsed / 420)) * 0.08;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x + w / 2, y + h / 2);
    ctx.scale(pop, pop);
    ctx.translate(-(x + w / 2), -(y + h / 2));
    roundRectPath(ctx, x, y, w, h, Math.min(Math.max(8, 22 * (H / 1080)), h * 0.22));
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, 'rgba(12,12,18,0.96)');
    grad.addColorStop(1, 'rgba(30,30,42,0.94)');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.save();
    ctx.shadowColor = a.accent;
    ctx.shadowBlur = 24 * (H / 1080);
    ctx.strokeStyle = a.accent;
    ctx.lineWidth = Math.max(2, 4 * (H / 1080));
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = a.accent;
    ctx.fillRect(x + w * 0.035, y + h * 0.2, Math.max(4, w * 0.012), h * 0.6);
    const cx = x + w * 0.145;
    const cy = y + h * 0.5;
    const r = Math.min(h * 0.3, w * 0.07);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = a.accent;
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    this.drawStar(ctx, cx, cy, r * 0.6, 5);
    const titlePx = Math.max(12, Math.min(h * 0.3, w * 0.078));
    const subPx = Math.max(10, titlePx * 0.42);
    const tx = x + w * 0.25;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${titlePx}px "Bebas Neue", "Space Grotesk", sans-serif`;
    ctx.fillText(a.title, tx, y + h * 0.37, w * 0.69);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = `500 ${subPx}px "Space Grotesk", sans-serif`;
    ctx.fillText(a.subtitle, tx, y + h * 0.69, w * 0.69);
    // Short celebratory particle burst for the first 1.5 seconds.
    if (elapsed < 1500) {
      const life = 1 - elapsed / 1500;
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2 + 0.35;
        const dist = (0.12 + 0.5 * (1 - life * life)) * Math.max(w, h);
        const px = x + w / 2 + Math.cos(ang) * dist * 0.75;
        const py = y + h * 0.4 + Math.sin(ang) * dist * 0.45 - (1 - life) * h * 0.25;
        ctx.globalAlpha = alpha * life * 0.85;
        ctx.fillStyle = i % 3 === 0 ? '#ffffff' : a.accent;
        ctx.fillRect(px, py, Math.max(2, 5 * (H / 1080)), Math.max(2, 5 * (H / 1080)));
      }
    }
    ctx.restore();
  }

  private drawGoal(ctx: CanvasRenderingContext2D, src: StreamSource, W: number, H: number) {
    const x = src.x * W;
    const y = src.y * H;
    const w = src.w * W;
    const h = src.h * H;
    if (w <= 8 || h <= 8) return;
    const accent = /^#[0-9a-f]{6}$/i.test(String(src.widgetAccent || '')) ? String(src.widgetAccent) : '#ff2333';
    const label = String(src.widgetLabel || 'Follower Goal').slice(0, 40);
    const value = Math.max(0, Number(src.widgetValue) || 0);
    const target = Math.max(1, Number(src.widgetTarget) || 1);
    const ratio = Math.max(0, Math.min(1, value / target));
    const cur = String(src.widgetCurrency || '');
    const radius = Math.min(Math.max(6, 16 * (H / 1080)), h * 0.35);
    ctx.save();
    roundRectPath(ctx, x, y, w, h, radius);
    ctx.fillStyle = 'rgba(10,11,16,0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = Math.max(1, 2 * (H / 1080));
    ctx.stroke();
    const padX = Math.min(w * 0.04, 28 * (W / 1920));
    const fontPx = Math.max(9, Math.min(h * 0.26, w * 0.03));
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${fontPx}px "Space Grotesk", sans-serif`;
    ctx.fillText(label, x + padX, y + h * 0.3, w * 0.52);
    ctx.textAlign = 'right';
    ctx.fillStyle = accent;
    ctx.font = `700 ${fontPx}px "JetBrains Mono", monospace`;
    const valueText = `${cur}${Math.round(value).toLocaleString()} / ${cur}${Math.round(target).toLocaleString()} · ${Math.round(ratio * 100)}%`;
    ctx.fillText(valueText, x + w - padX, y + h * 0.3, w * 0.44);
    const bx = x + padX;
    const bw = w - padX * 2;
    const by = y + h * 0.56;
    const bh = Math.max(4, h * 0.22);
    roundRectPath(ctx, bx, by, bw, bh, bh / 2);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fill();
    if (ratio > 0) {
      ctx.save();
      roundRectPath(ctx, bx, by, bw, bh, bh / 2);
      ctx.clip();
      const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      g.addColorStop(0, accent);
      g.addColorStop(1, '#ffffff');
      ctx.fillStyle = g;
      ctx.fillRect(bx, by, Math.max(bh, bw * ratio), bh);
      ctx.restore();
    }
    ctx.restore();
  }

  private drawCountdown(ctx: CanvasRenderingContext2D, src: StreamSource, W: number, H: number) {
    const x = src.x * W;
    const y = src.y * H;
    const w = src.w * W;
    const h = src.h * H;
    if (w <= 8 || h <= 8) return;
    const accent = /^#[0-9a-f]{6}$/i.test(String(src.widgetAccent || '')) ? String(src.widgetAccent) : '#ff2333';
    const label = String(src.widgetLabel || 'Starting in').slice(0, 40);
    const total = Math.max(1, Number(src.widgetTarget) || 300);
    const endsAt = Number.isFinite(Number(src.widgetEndsAt)) ? Number(src.widgetEndsAt) : 0;
    const remainMs = endsAt > 0 ? Math.max(0, endsAt - Date.now()) : total * 1000;
    const totalSec = Math.ceil(remainMs / 1000);
    const hh = Math.floor(totalSec / 3600);
    const mm = Math.floor((totalSec % 3600) / 60);
    const ss = totalSec % 60;
    const clock = totalSec >= 3600
      ? `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
      : `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    const radius = Math.min(Math.max(8, 22 * (H / 1080)), h * 0.24);
    ctx.save();
    roundRectPath(ctx, x, y, w, h, radius);
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, 'rgba(12,12,18,0.92)');
    grad.addColorStop(1, 'rgba(28,28,40,0.9)');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(2, 4 * (H / 1080));
    ctx.stroke();
    const labelPx = Math.max(10, Math.min(h * 0.2, w * 0.06));
    const clockPx = Math.max(18, Math.min(h * 0.5, w * 0.25));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    ctx.font = `600 ${labelPx}px "JetBrains Mono", monospace`;
    ctx.fillText(label.toUpperCase(), x + w / 2, y + h * 0.28, w * 0.86);
    ctx.fillStyle = totalSec === 0 ? 'rgba(255,255,255,0.45)' : '#ffffff';
    ctx.font = `700 ${clockPx}px "JetBrains Mono", monospace`;
    ctx.fillText(clock, x + w / 2, y + h * 0.63, w * 0.86);
    ctx.restore();
  }

  private drawChat(ctx: CanvasRenderingContext2D, src: StreamSource, W: number, H: number) {
    const x = src.x * W;
    const y = src.y * H;
    const w = src.w * W;
    const h = src.h * H;
    if (w < 20 || h < 20) return;
    const accent = /^#[0-9a-f]{6}$/i.test(String(src.widgetAccent || '')) ? String(src.widgetAccent) : '#2fe0b4';
    const radius = Math.min(18, w * 0.04);
    ctx.save();
    ctx.fillStyle = 'rgba(12, 13, 17, 0.82)';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, radius);
    else ctx.rect(x, y, w, h);
    ctx.fill();
    const headerH = Math.min(46, h * 0.13);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(x, y, w, headerH);
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(x + headerH * 0.5, y + headerH / 2, Math.max(3, headerH * 0.12), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.max(11, headerH * 0.36)}px "Space Grotesk", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('STREAM CHAT · LOCAL', x + headerH * 0.88, y + headerH / 2, w - headerH * 1.8);
    const messages = Array.isArray(src.chatMessages) ? src.chatMessages.slice(-6) : [];
    const bodyTop = y + headerH + 8;
    const bodyH = Math.max(10, h - headerH - 14);
    if (messages.length === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = `500 ${Math.max(11, Math.min(18, h * 0.075))}px "Inter", sans-serif`;
      ctx.fillText('No messages yet. Open Creator → Chat to send a local message.', x + 14, bodyTop + bodyH * 0.35, w - 28);
      ctx.restore();
      return;
    }
    const rowH = Math.min(bodyH / Math.min(5, messages.length), Math.max(24, h * 0.14));
    const fontSize = Math.max(11, Math.min(24, rowH * 0.42));
    ctx.font = `600 ${fontSize}px "Inter", sans-serif`;
    let rowY = bodyTop;
    for (const msg of messages.slice(-5)) {
      const userColor = /^#[0-9a-f]{6}$/i.test(String(msg.accent || '')) ? String(msg.accent) : accent;
      const user = String(msg.user || 'Viewer');
      ctx.fillStyle = userColor;
      ctx.fillText(user, x + 14, rowY + rowH * 0.45, w * 0.3);
      const userW = Math.min(ctx.measureText(user).width, w * 0.3);
      ctx.fillStyle = '#f2f3f7';
      ctx.font = `500 ${fontSize}px "Inter", sans-serif`;
      ctx.fillText(`${String(msg.text || '')}`.slice(0, 180), x + 14 + userW + fontSize * 0.4, rowY + rowH * 0.45, w - 28 - userW - fontSize * 0.4);
      ctx.font = `600 ${fontSize}px "Inter", sans-serif`;
      rowY += rowH;
    }
    ctx.restore();
  }

  private drawSource(ctx: CanvasRenderingContext2D, src: StreamSource, W: number, H: number, now: number) {
    const x = src.x * W;
    const y = src.y * H;
    const w = src.w * W;
    const h = src.h * H;
    if (w <= 0 || h <= 0) return;
    ctx.save();
    ctx.globalAlpha = clampAlpha(src.opacity ?? 1);
    if (src.type === 'text') {
      this.drawText(ctx, src, W, H);
      ctx.restore();
      return;
    }
    const active = (src.filters || []).filter((f) => f && f.enabled !== false && isVideoFilterKind(f.kind));
    if (src.type === 'color') {
      const color = active.find((f) => f.kind === 'color');
      if (color) ctx.filter = this.colorFilterString(color);
      ctx.fillStyle = /^#[0-9a-f]{6}$/i.test(String(src.backgroundColor || '')) ? String(src.backgroundColor) : '#101014';
      ctx.fillRect(x, y, w, h);
      ctx.filter = 'none';
      ctx.restore();
      return;
    }
    if (src.type === 'alert') {
      this.drawAlert(ctx, src, W, H, now);
      ctx.restore();
      return;
    }
    if (src.type === 'goal') {
      this.drawGoal(ctx, src, W, H);
      ctx.restore();
      return;
    }
    if (src.type === 'countdown') {
      this.drawCountdown(ctx, src, W, H);
      ctx.restore();
      return;
    }
    if (src.type === 'chat') {
      this.drawChat(ctx, src, W, H);
      ctx.restore();
      return;
    }
    const rt = this.runtimes.get(src.id);
    const el = rt?.el;
    let media: CanvasImageSource | null = null;
    let nw = 0;
    let nh = 0;
    if (el instanceof HTMLVideoElement) {
      if (el.readyState >= 2 && el.videoWidth > 0 && el.videoHeight > 0) {
        media = el;
        nw = el.videoWidth;
        nh = el.videoHeight;
      }
    } else if (el instanceof HTMLImageElement) {
      if (el.complete && el.naturalWidth > 0 && el.naturalHeight > 0) {
        media = el;
        nw = el.naturalWidth;
        nh = el.naturalHeight;
      }
    }
    if (media) {
      if (!active.length) this.drawMediaFit(ctx, media, nw, nh, x, y, w, h, src.fit || 'contain');
      else this.drawFilteredMedia(ctx, src, x, y, w, h, media, nw, nh, active, now);
    }
    ctx.restore();
  }

  private drawText(ctx: CanvasRenderingContext2D, src: StreamSource, W: number, H: number) {
    const x = src.x * W;
    const y = src.y * H;
    const w = src.w * W;
    const h = src.h * H;
    const baseAlpha = clampAlpha(src.opacity ?? 1);
    const px = Math.max(8, (src.fontSize ?? 72) * (H / 1080));
    const weight = src.fontWeight ?? 700;
    const family = String(src.fontFamily || 'Space Grotesk').replace(/['"]/g, '');
    const font = `${weight} ${px}px "${family}", sans-serif`;
    const bgAlpha = clampAlpha(src.backgroundOpacity ?? 0.85);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    if (bgAlpha > 0 && src.backgroundColor) {
      ctx.globalAlpha = baseAlpha * bgAlpha;
      ctx.fillStyle = src.backgroundColor;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = baseAlpha;
    }
    ctx.font = font;
    ctx.textBaseline = 'top';
    ctx.textAlign = src.align || 'center';
    const pad = Math.min(px * 0.38, w * 0.08, h * 0.12);
    const maxWidth = Math.max(1, w - pad * 2);
    const lines = wrapText(ctx, src.text || '', maxWidth);
    const lineHeight = px * 1.12;
    const totalHeight = lines.length * lineHeight;
    const startY = y + (h - totalHeight) / 2;
    const tx = ctx.textAlign === 'left' ? x + pad : ctx.textAlign === 'right' ? x + w - pad : x + w / 2;
    ctx.fillStyle = src.color || '#ffffff';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1, (src.outlineWidth ?? 4) * (H / 1080));
    ctx.strokeStyle = src.outlineColor || '#000000';
    for (let i = 0; i < lines.length; i++) {
      const ly = startY + i * lineHeight;
      if (src.outline) ctx.strokeText(lines[i], tx, ly);
      ctx.fillText(lines[i], tx, ly);
    }
    ctx.restore();
  }

  // ---------- Teardown ----------

  async destroy() {
    this.destroyed = true;
    if (this.ingest) {
      this.ingest.expectedStop = true;
      try { await this.stopIngest(); } catch { /* ignore */ }
    }
    this.stopWorker();
    for (const [id, rt] of [...this.runtimes]) this.destroyRuntime(id, rt);
    this.disableMic();
    try { await this.audioCtx?.close(); } catch { /* ignore */ }
    this.audioCtx = null;
    this.masterGain = null;
    this.masterAnalyser = null;
    this.streamDest = null;
    this.desktopBus = null;
    this.desktopNodes = null;
    this.levelBuf = null;
    this.transition = null;
    this.transitionScratch = null;

    this.detachCanvas();
  }
}
