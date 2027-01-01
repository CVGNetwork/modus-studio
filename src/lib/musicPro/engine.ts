// MODUS Music Studio Pro — shared Web Audio engine.
// One engine powers live playback, clip launching, note previews, mixdown and stem renders
// for every DAW workspace. Audio clips are decoded once and reused.

import {
  MPProject, MPTrack, MPClip, MPNote, MPEffectInstance, automationValueAt, beatsToSeconds, beatsPerBar,
  clipEndBeat, dbToGain, projectEndBeat, resolveClipAssetId, activeTakeOffset, clampParam,
} from './types';
import { BUILTIN_PLUGINS, MusicPluginManifest, buildEffectStage, applyMidiEffects, makeImpulse, pluginById } from './effects';
import { InstrumentPreset, instrumentPresetById, createInstrumentVoice } from './instruments';

export type PlayOptions = { fromBeat?: number; mode?: 'arrangement' | 'session'; sceneSlot?: number | null };
export type RenderOptions = { startBeat?: number; endBeat?: number; sampleRate?: number; onlyTrackId?: string; includeMasterFx?: boolean };
type Strip = {
  input: GainNode;
  filter: BiquadFilterNode;
  volume: GainNode;
  pan: StereoPannerNode;
  mute: GainNode;
  reverbSend: GainNode;
  delaySend: GainNode;
  output: AudioNode;
  effectSignature: string;
};

const DEFAULT_SR = 44100;

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

function trackSig(track: MPTrack): string {
  return JSON.stringify([track.inserts.map((x) => [x.pluginId, x.enabled, x.params]), track.output, track.kind]);
}

function makeStrip(
  ctx: BaseAudioContext,
  track: MPTrack,
  dest: AudioNode,
  reverbIn: AudioNode,
  delayIn: AudioNode,
  plugins: MusicPluginManifest[],
  withIds = false,
): Strip {
  const input = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 20000;
  filter.Q.value = 0.71;
  let tail: AudioNode = input;
  for (const fx of track.inserts) {
    if (!fx.enabled) continue;
    const plugin = plugins.find((p) => p.id === fx.pluginId) || BUILTIN_PLUGINS.find((p) => p.id === fx.pluginId);
    if (!plugin || plugin.kind === 'midi') continue;
    const stage = buildEffectStage(ctx, plugin, fx.params);
    if (!stage) continue;
    tail.connect(stage.input);
    tail = stage.output;
  }
  tail.connect(filter);
  const volume = ctx.createGain();
  volume.gain.value = dbToGain(track.volumeDb);
  const pan = ctx.createStereoPanner();
  pan.pan.value = clamp(track.pan, -1, 1);
  const mute = ctx.createGain();
  const reverbSend = ctx.createGain();
  reverbSend.gain.value = clamp(track.sends?.reverb || 0, 0, 1);
  const delaySend = ctx.createGain();
  delaySend.gain.value = clamp(track.sends?.delay || 0, 0, 1);
  filter.connect(volume).connect(pan).connect(mute);
  mute.connect(dest);
  mute.connect(reverbSend).connect(reverbIn);
  mute.connect(delaySend).connect(delayIn);
  return { input, filter, volume, pan, mute, reverbSend, delaySend, output: dest, effectSignature: trackSig(track) + (withIds ? '' : '') };
}

type Graph = {
  masterInput: GainNode;
  strips: Map<string, Strip>;
  masterVolume: GainNode;
  masterEffectsOut: GainNode;
  reverbIn: GainNode;
  delayIn: GainNode;
  returnReverb: GainNode;
  returnDelay: GainNode;
};

function buildGraph(ctx: BaseAudioContext, project: MPProject, plugins: MusicPluginManifest[], includeMasterFx = true): Graph {
  const masterInput = ctx.createGain();
  const reverbIn = ctx.createGain();
  const delayIn = ctx.createGain();
  const returnReverb = ctx.createGain();
  const returnDelay = ctx.createGain();
  returnReverb.gain.value = clamp(project.master.returnReverb, 0, 1);
  returnDelay.gain.value = clamp(project.master.returnDelay, 0, 1);

  // Shared reverb return (generated impulse) and tempo-independent stereo delay return.
  const conv = ctx.createConvolver();
  conv.buffer = makeImpulse(ctx, 2.6, 0.45);
  reverbIn.connect(conv).connect(returnReverb);
  const delayL = ctx.createDelay(2);
  const delayR = ctx.createDelay(2);
  const sr = ctx.sampleRate || DEFAULT_SR;
  delayL.delayTime.value = (60 / Math.max(30, project.bpm)) * 0.75; // dotted 8th at current tempo
  delayR.delayTime.value = (60 / Math.max(30, project.bpm)) * 0.5;
  delayIn.connect(delayL);
  delayIn.connect(delayR);
  const fbL = ctx.createGain(); fbL.gain.value = 0.36;
  const fbR = ctx.createGain(); fbR.gain.value = 0.36;
  const merger = ctx.createChannelMerger(2);
  delayL.connect(fbL).connect(delayR);
  delayR.connect(fbR).connect(delayL);
  delayL.connect(merger, 0, 0);
  delayR.connect(merger, 0, 1);
  merger.connect(returnDelay);

  const masterVolume = ctx.createGain();
  masterVolume.gain.value = dbToGain(project.master.volumeDb);
  const masterOut = ctx.createGain();
  masterOut.gain.value = 0.9;

  // Master fader first, then the master insert chain, so a limiter on the master bus
  // really catches the boosted signal and controls the final output ceiling.
  masterInput.connect(masterVolume);
  let masterTail: AudioNode = masterVolume;
  if (includeMasterFx) {
    for (const fx of project.master.effects || []) {
      if (!fx.enabled) continue;
      const plugin = plugins.find((p) => p.id === fx.pluginId) || BUILTIN_PLUGINS.find((p) => p.id === fx.pluginId);
      if (!plugin || plugin.kind === 'midi') continue;
      const stage = buildEffectStage(ctx, plugin, fx.params);
      if (!stage) continue;
      masterTail.connect(stage.input);
      masterTail = stage.output;
    }
  }
  masterTail.connect(masterOut);
  returnReverb.connect(masterOut);
  returnDelay.connect(masterOut);
  masterOut.connect(ctx.destination);
  const masterEffectsOut = masterOut as unknown as GainNode;

  // Bus strips first, then regular tracks. Every strip feeds either the master or another bus input.
  const strips = new Map<string, Strip>();
  const busTracks = project.tracks.filter((t) => t.kind === 'bus');
  const regular = project.tracks.filter((t) => t.kind !== 'bus');
  for (const t of busTracks) {
    const strip = makeStrip(ctx, t, masterInput, reverbIn, delayIn, plugins);
    strips.set(t.id, strip);
  }
  for (const t of regular) {
    const target = t.output && t.output !== 'master' && strips.has(t.output) ? strips.get(t.output)!.input : masterInput;
    const strip = makeStrip(ctx, t, target, reverbIn, delayIn, plugins);
    strips.set(t.id, strip);
  }
  return { masterInput, strips, masterVolume, masterEffectsOut, reverbIn, delayIn, returnReverb, returnDelay };
}

function midiPluginsFor(track: MPTrack, plugins: MusicPluginManifest[]): { plugin: MusicPluginManifest; params: Record<string, any> }[] {
  const out: { plugin: MusicPluginManifest; params: Record<string, any> }[] = [];
  for (const fx of track.inserts || []) {
    if (!fx.enabled) continue;
    const p = plugins.find((x) => x.id === fx.pluginId) || BUILTIN_PLUGINS.find((x) => x.id === fx.pluginId);
    if (p && p.kind === 'midi') out.push({ plugin: p, params: fx.params });
  }
  return out;
}

function presetForTrack(track: MPTrack): InstrumentPreset {
  const inst = track.instrument;
  if (!inst) return instrumentPresetById('analog.saw_lead');
  const base = instrumentPresetById(inst.presetId);
  return { ...base, engine: inst.engine || base.engine, name: inst.name || base.name, params: { ...base.params, ...(inst.params || {}) } };
}

export class MusicProEngine {
  ctx: AudioContext | null = null;
  private plugins: MusicPluginManifest[] = BUILTIN_PLUGINS;
  private project: MPProject | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private bufferPromises = new Map<string, Promise<AudioBuffer | null>>();
  private previewBufferCache: AudioBuffer | null = null;
  private graph: Graph | null = null;
  private playing = false;
  private mode: 'arrangement' | 'session' = 'arrangement';
  private sceneSlot: number | null = null;
  private startCtxTime = 0;
  private startBeat = 0;
  private initialLen = 0;
  private loopStart = 0;
  private loopEnd = 16;
  private loopLen = 16;
  private loop = false;
  private totalElapsedBeats = 0;
  private schedElapsed = -1;
  private timer: number | null = null;
  private stopTimer: number | null = null;
  private raf: number | null = null;
  private activeVoices: { stop?: () => void }[] = [];
  private activeSources: AudioScheduledSourceNode[] = [];
  private monitorNode: GainNode | null = null;
  private previewSource: AudioBufferSourceNode | null = null;
  private previewVoice: { stop?: () => void } | null = null;
  private listeners = new Set<() => void>();
  private startedAtMs = 0;
  onTick?: (beat: number) => void;

  setPlugins(plugins: MusicPluginManifest[]): void {
    this.plugins = plugins.length ? plugins : BUILTIN_PLUGINS;
  }

  getPlugins(): MusicPluginManifest[] {
    return this.plugins;
  }

  ensureContext(): AudioContext {
    if (!this.ctx) {
      const Ctor: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctor) throw new Error('This browser does not support Web Audio.');
      this.ctx = new Ctor({ latencyHint: 'interactive' });
      this.monitorNode = this.ctx.createGain();
      this.monitorNode.gain.value = 0.85;
      this.monitorNode.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => { /* user gesture needed */ });
    return this.ctx;
  }

  setProject(project: MPProject): void {
    const prev = this.project;
    this.project = project;
    if (!this.ctx || !this.graph) return;
    // If routing or insert chains changed while playing, rebuild the graph and continue from here.
    let structural = false;
    if (prev) {
      const prevMap = new Map(prev.tracks.map((t) => [t.id, t]));
      if (prev.tracks.length !== project.tracks.length) structural = true;
      for (const t of project.tracks) {
        const old = prevMap.get(t.id);
        if (!old || trackSig(old) !== trackSig(t)) { structural = true; break; }
      }
    }
    if (structural && this.playing) {
      const beat = this.getPositionBeat();
      this.stop();
      this.startInternal(beat);
      return;
    }
    this.applyMix();
  }

  private applyMix(): void {
    const p = this.project, g = this.graph, ctx = this.ctx;
    if (!p || !g || !ctx) return;
    const anySolo = p.tracks.some((t) => t.solo);
    for (const t of p.tracks) {
      const strip = g.strips.get(t.id);
      if (!strip) continue;
      const audible = !t.mute && (!anySolo || t.solo);
      strip.mute.gain.setTargetAtTime(audible ? 1 : 0, ctx.currentTime, 0.012);
      strip.volume.gain.setTargetAtTime(dbToGain(t.volumeDb), ctx.currentTime, 0.012);
      strip.pan.pan.setTargetAtTime(clamp(t.pan, -1, 1), ctx.currentTime, 0.012);
      strip.reverbSend.gain.setTargetAtTime(clamp(t.sends?.reverb || 0, 0, 1), ctx.currentTime, 0.02);
      strip.delaySend.gain.setTargetAtTime(clamp(t.sends?.delay || 0, 0, 1), ctx.currentTime, 0.02);
    }
    g.masterVolume.gain.setTargetAtTime(dbToGain(p.master.volumeDb), ctx.currentTime, 0.012);
    g.returnReverb.gain.setTargetAtTime(clamp(p.master.returnReverb, 0, 1), ctx.currentTime, 0.02);
    g.returnDelay.gain.setTargetAtTime(clamp(p.master.returnDelay, 0, 1), ctx.currentTime, 0.02);
  }

  // ---------- Audio buffer loading ----------

  async decodeArrayBuffer(data: ArrayBuffer): Promise<AudioBuffer> {
    const Ctor: typeof OfflineAudioContext = window.OfflineAudioContext || (window as any).webkitOfflineAudioContext;
    if (!Ctor) throw new Error('This browser does not support Web Audio decoding.');
    const ctx = new Ctor(1, 1, DEFAULT_SR);
    return await new Promise<AudioBuffer>((resolve, reject) => { ctx.decodeAudioData(data.slice(0), resolve, reject); });
  }

  async loadAssetBuffer(assetId: string): Promise<AudioBuffer | null> {
    if (!assetId) return null;
    if (this.buffers.has(assetId)) return this.buffers.get(assetId)!;
    if (this.bufferPromises.has(assetId)) return this.bufferPromises.get(assetId)!;
    const task = (async () => {
      try {
        const res = await fetch(`/api/assets/${encodeURIComponent(assetId)}/file`, { credentials: 'same-origin' });
        if (!res.ok) throw new Error(`Asset file request failed (${res.status}).`);
        const buf = await this.decodeArrayBuffer(await res.arrayBuffer());
        this.buffers.set(assetId, buf);
        return buf;
      } catch {
        return null;
      } finally {
        this.bufferPromises.delete(assetId);
      }
    })();
    this.bufferPromises.set(assetId, task);
    return task;
  }

  getBuffer(assetId: string | null | undefined): AudioBuffer | null {
    return assetId ? this.buffers.get(assetId) || null : null;
  }

  async preloadProject(project: MPProject): Promise<void> {
    const ids = new Set<string>();
    for (const c of project.clips) {
      if (c.kind === 'audio') { const id = resolveClipAssetId(c); if (id) ids.add(id); }
    }
    for (const t of project.tracks) if (t.instrument?.sampleAssetId) ids.add(t.instrument.sampleAssetId);
    await Promise.all([...ids].map((id) => this.loadAssetBuffer(id)));
  }

  // ---------- Transport ----------

  private totalSongElapsedBeats(): number {
    const p = this.project!;
    if (this.mode === 'session') return this.loopEnd;
    return Math.max(4, projectEndBeat(p));
  }

  async play(opts: PlayOptions = {}): Promise<void> {
    const p = this.project;
    if (!p) throw new Error('No project is loaded.');
    if (p.bpm < 30 || p.bpm > 300) throw new Error('Tempo must be between 30 and 300 BPM.');
    await this.preloadProject(p);
    this.ensureContext();
    this.mode = opts.mode || 'arrangement';
    this.sceneSlot = this.mode === 'session' ? (opts.sceneSlot ?? 0) : null;
    const start = opts.fromBeat ?? 0;
    this.startInternal(start);
  }

  private startInternal(fromBeat: number): void {
    const p = this.project;
    const ctx = this.ensureContext();
    if (!p) return;
    if (this.timer !== null) { window.clearInterval(this.timer); this.timer = null; }
    if (this.stopTimer !== null) { window.clearTimeout(this.stopTimer); this.stopTimer = null; }
    if (this.raf !== null) { window.cancelAnimationFrame(this.raf); this.raf = null; }
    this.stopSources();
    this.graph = buildGraph(ctx, p, this.plugins);
    this.applyMix();
    const spb = 60 / Math.max(30, p.bpm);
    this.loop = Boolean(p.loopEnabled);
    this.mode = this.mode || 'arrangement';

    let startBeat = Math.max(0, fromBeat);
    if (this.mode === 'session') {
      this.loop = true;
      let loopEnd = 4;
      for (const c of p.clips) if (c.sessionSlot === this.sceneSlot) loopEnd = Math.max(loopEnd, c.lengthBeats);
      this.loopStart = 0;
      this.loopEnd = loopEnd;
      startBeat = 0;
    } else if (this.loop) {
      this.loopStart = Math.max(0, p.loopStart);
      this.loopEnd = Math.max(this.loopStart + 1, p.loopEnd);
      if (startBeat >= this.loopEnd || startBeat < this.loopStart) startBeat = this.loopStart;
    } else {
      this.loopStart = 0;
      this.loopEnd = Math.max(4, projectEndBeat(p));
      if (startBeat >= this.loopEnd) startBeat = 0;
    }
    this.startBeat = startBeat;
    this.loopLen = Math.max(0.25, this.loopEnd - this.loopStart);
    this.initialLen = this.mode === 'arrangement' && this.loop ? Math.max(0, this.loopEnd - startBeat) : (this.mode === 'arrangement' ? Math.max(0.25, this.totalSongElapsedBeats() - startBeat) : this.loopLen);
    this.totalElapsedBeats = this.mode === 'arrangement' && !this.loop ? Math.max(0, projectEndBeat(p) - startBeat) : Infinity;

    const countInBeats = p.countIn && this.mode === 'arrangement' ? Math.max(1, Math.round(beatsPerBar(p))) : 0;
    const base = ctx.currentTime + 0.12;
    if (countInBeats > 0) {
      const barBeat = beatsPerBar(p);
      for (let i = 0; i < countInBeats; i++) {
        const accent = i === 0;
        this.scheduleClick(ctx, base + i * spb, accent, 0.9);
      }
      this.startCtxTime = base + countInBeats * spb;
      this.schedElapsed = 0;
      // A tiny initial pre-roll click on beat 0 when the count-in ends.
      this.scheduleClick(ctx, this.startCtxTime, true, 0.35);
      if (barBeat < 1) { /* unreachable with valid signatures */ }
    } else {
      this.startCtxTime = base;
      this.schedElapsed = 0;
    }
    this.startedAtMs = Date.now();
    this.playing = true;
    this.onTick?.(this.getPositionBeat());
    if (!this.loop && this.mode === 'arrangement') {
      const stopIn = (this.startCtxTime - ctx.currentTime + this.totalElapsedBeats * spb + 0.75) * 1000;
      this.stopTimer = window.setTimeout(() => { if (this.playing) this.stop(); }, Math.max(50, stopIn));
    }
    // Push first scheduler window immediately, then every 25 ms.
    this.tick();
    this.timer = window.setInterval(() => this.tick(), 25);
    const loop = () => {
      if (!this.playing) return;
      this.onTick?.(this.getPositionBeat());
      this.raf = window.requestAnimationFrame(loop);
    };
    this.raf = window.requestAnimationFrame(loop);
  }

  private scheduleClick(ctx: AudioContext, time: number, accent: boolean, level = 0.6): void {
    try {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = accent ? 1560 : 1040;
      g.gain.setValueAtTime(0.0001, Math.max(0, time));
      g.gain.exponentialRampToValueAtTime(0.9 * level, Math.max(0, time) + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, Math.max(0, time) + 0.05);
      osc.connect(g).connect(this.graph?.masterInput || this.monitorNode || ctx.destination);
      osc.start(Math.max(0, time));
      osc.stop(Math.max(0, time) + 0.07);
      this.activeSources.push(osc);
    } catch { /* click must never stop playback */ }
  }

  stop(): void {
    this.playing = false;
    if (this.timer !== null) { window.clearInterval(this.timer); this.timer = null; }
    if (this.stopTimer !== null) { window.clearTimeout(this.stopTimer); this.stopTimer = null; }
    if (this.raf !== null) { window.cancelAnimationFrame(this.raf); this.raf = null; }
    this.stopSources();
    this.schedElapsed = -1;
    if (this.graph) {
      try { this.graph.masterEffectsOut.disconnect(); } catch { /* ignore */ }
      this.graph = null;
    }
    this.onTick?.(-1);
  }

  private stopSources(): void {
    for (const v of this.activeVoices) { try { v.stop?.(); } catch { /* ignore */ } }
    for (const s of this.activeSources) { try { s.stop(); } catch { /* ignore */ } }
    this.activeVoices = [];
    this.activeSources = [];
  }

  isPlaying(): boolean {
    return this.playing;
  }

  private elapsedNow(): number {
    if (!this.playing || !this.ctx) return 0;
    return Math.max(0, (this.ctx.currentTime - this.startCtxTime) * Math.max(30, this.project?.bpm || 100) / 60);
  }

  /** Current song position in beats, or -1 when stopped. */
  getPositionBeat(): number {
    if (!this.playing || !this.project) return -1;
    const elapsed = this.elapsedNow();
    if (this.mode === 'session') return elapsed % this.loopLen;
    if (!this.loop) return Math.min(projectEndBeat(this.project), this.startBeat + elapsed);
    if (elapsed < this.initialLen) return this.startBeat + elapsed;
    return this.loopStart + ((elapsed - this.initialLen) % this.loopLen);
  }

  getActiveSessionScene(): number | null {
    return this.mode === 'session' ? this.sceneSlot : null;
  }

  /** Called by the page to keep automation, faders and meters fresh. */
  private tick(): void {
    const p = this.project, ctx = this.ctx, g = this.graph;
    if (!p || !ctx || !g || !this.playing) return;
    const spb = 60 / Math.max(30, p.bpm);
    const elapsed = this.elapsedNow();
    const lookahead = 0.15 / spb; // 150 ms lookahead in beats
    const horizon = elapsed + lookahead;
    // Apply automation at the current beat (throttled to the scheduler tick).
    this.applyAutomation(this.getPositionBeat());
    // Schedule loop segments until the lookahead horizon is covered.
    let guard = 0;
    while (this.schedElapsed < horizon && guard++ < 8) {
      let segStartElapsed: number, segEndElapsed: number, songBase: number, isLoopPass: boolean;
      if (this.mode === 'session') {
        const idx = Math.floor(this.schedElapsed / this.loopLen);
        segStartElapsed = idx * this.loopLen;
        segEndElapsed = segStartElapsed + this.loopLen;
        songBase = 0;
        isLoopPass = true;
      } else if (!this.loop) {
        segStartElapsed = 0;
        segEndElapsed = Math.max(0.25, this.totalElapsedBeats);
        songBase = this.startBeat;
        isLoopPass = false;
      } else if (this.initialLen > 0 && this.schedElapsed < this.initialLen) {
        segStartElapsed = 0;
        segEndElapsed = this.initialLen;
        songBase = this.startBeat;
        isLoopPass = false;
      } else {
        const idx = Math.floor((this.schedElapsed - this.initialLen) / this.loopLen);
        segStartElapsed = this.initialLen + idx * this.loopLen;
        segEndElapsed = segStartElapsed + this.loopLen;
        songBase = this.loopStart;
        isLoopPass = true;
      }
      const toElapsed = Math.min(horizon, segEndElapsed);
      if (toElapsed <= this.schedElapsed + 1e-9) {
        this.schedElapsed = segEndElapsed;
        if (this.mode === 'arrangement' && !this.loop) break;
        continue;
      }
      const originTime = this.startCtxTime + segStartElapsed * spb;
      const songFrom = songBase + (this.schedElapsed - segStartElapsed);
      const songTo = songBase + (toElapsed - segStartElapsed);
      const atSegmentStart = this.schedElapsed <= segStartElapsed + 1e-6;
      this.scheduleRange(songFrom, songTo, songBase, originTime, atSegmentStart, isLoopPass, spb);
      if (p.metronome) this.scheduleMetronome(songFrom, songTo, songBase, originTime, spb);
      this.schedElapsed = toElapsed;
      if (this.mode === 'arrangement' && !this.loop && this.schedElapsed >= segEndElapsed - 1e-9) break;
    }
  }

  private applyAutomation(beat: number): void {
    const p = this.project, g = this.graph, ctx = this.ctx;
    if (!p || !g || !ctx || beat < 0) return;
    const now = ctx.currentTime;
    const anySolo = p.tracks.some((t) => t.solo);
    for (const a of p.automation) {
      if (!a.enabled || !a.points.length) continue;
      const v = automationValueAt(a, beat, NaN);
      if (!Number.isFinite(v)) continue;
      if (a.trackId === 'master') {
        if (a.param === 'volumeDb') g.masterVolume.gain.setTargetAtTime(dbToGain(v), now, 0.03);
        else if (a.param === 'sendReverb') g.returnReverb.gain.setTargetAtTime(clamp(v, 0, 1), now, 0.03);
        else if (a.param === 'sendDelay') g.returnDelay.gain.setTargetAtTime(clamp(v, 0, 1), now, 0.03);
        continue;
      }
      const t = p.tracks.find((x) => x.id === a.trackId);
      const strip = g.strips.get(a.trackId);
      if (!t || !strip) continue;
      if (a.param === 'volumeDb') strip.volume.gain.setTargetAtTime(dbToGain(v), now, 0.03);
      else if (a.param === 'pan') strip.pan.pan.setTargetAtTime(clamp(v, -1, 1), now, 0.03);
      else if (a.param === 'filter') strip.filter.frequency.setTargetAtTime(60 * Math.pow(300, clamp(v, 0, 1)), now, 0.03);
      else if (a.param === 'sendReverb') strip.reverbSend.gain.setTargetAtTime(clamp(v, 0, 1), now, 0.03);
      else if (a.param === 'sendDelay') strip.delaySend.gain.setTargetAtTime(clamp(v, 0, 1), now, 0.03);
    }
    // Keep unautomated gains honest when the project changed.
    for (const t of p.tracks) {
      if (p.automation.some((a) => a.enabled && a.points.length && a.trackId === t.id && a.param === 'volumeDb')) continue;
      const strip = g.strips.get(t.id);
      if (strip) {
        strip.volume.gain.setTargetAtTime(dbToGain(t.volumeDb), now, 0.03);
        strip.mute.gain.setTargetAtTime(!t.mute && (!anySolo || t.solo) ? 1 : 0, now, 0.02);
      }
    }
  }

  private scheduleRange(songFrom: number, songTo: number, songBase: number, originTime: number, atSegmentStart: boolean, isLoopPass: boolean, spb: number): void {
    const p = this.project, ctx = this.ctx, g = this.graph;
    if (!p || !ctx || !g) return;
    const anySolo = p.tracks.some((t) => t.solo);
    const timeAt = (songBeat: number) => Math.max(ctx.currentTime, originTime + (songBeat - songBase) * spb);
    const buffers = Object.fromEntries(this.buffers.entries());

    // Metronome inside arrangement mode is handled separately (song range), not in session mode.
    for (const track of p.tracks) {
      if (track.kind === 'bus') continue;
      if (track.mute || (anySolo && !track.solo)) continue;
      const strip = g.strips.get(track.id);
      if (!strip) continue;
      const clips = p.clips.filter((c) => c.trackId === track.id && (this.mode === 'session' ? c.sessionSlot === this.sceneSlot : c.sessionSlot === null || c.sessionSlot === undefined));
      const preset = presetForTrack(track);
      const midiFx = midiPluginsFor(track, this.plugins);
      for (const clip of clips) {
        if (clip.muted) continue;
        if (clip.kind === 'midi') {
          const baseNotes: MPNote[] = clip.notes || [];
          const effective = midiFx.length ? applyMidiEffects(baseNotes, midiFx, clip.lengthBeats).map((n, i) => ({ ...n, id: `fx${i}` })) : baseNotes;
          const swing = clamp(p.swing, 0, 0.75);
          for (const note of effective) {
            if (note.start < 0 || note.start >= clip.lengthBeats) continue;
            const songBeat = clip.startBeat + note.start;
            if (songBeat < songFrom - 1e-6 || songBeat >= songTo - 1e-6) continue;
            // Swing delays odd 16th notes; humanize adds small seeded-looking random timing and velocity.
            let swungBeat = songBeat;
            const sixteenth = Math.round(note.start * 4);
            if (swing > 0 && sixteenth % 2 === 1) swungBeat += swing * 0.12;
            const h = clamp(p.humanize, 0, 1);
            if (h > 0) swungBeat += (Math.random() - 0.5) * 0.035 * h;
            const when = timeAt(swungBeat);
            const durBeats = Math.max(0.03, Math.min(note.length, clip.lengthBeats - note.start));
            const vel = clamp(note.velocity + (h > 0 ? (Math.random() - 0.5) * 0.18 * h : 0), 0.03, 1);
            const voice = createInstrumentVoice(ctx, strip.input, { preset, pitch: note.pitch, velocity: vel, when, duration: durBeats * spb * 0.92, sampleBuffers: buffers });
            this.activeVoices.push(voice);
          }
        } else if (clip.kind === 'audio') {
          const assetId = resolveClipAssetId(clip);
          const buffer = assetId ? this.buffers.get(assetId) : null;
          if (!buffer) continue;
          const clipEnd = clipEndBeat(clip);
          const clipStartSong = clip.startBeat;
          // Start audio that begins in this window.
          if (clipStartSong >= songFrom - 1e-6 && clipStartSong < songTo - 1e-6) {
            this.scheduleAudioClip(ctx, strip.input, buffer, timeAt(clipStartSong), clip, activeTakeOffset(clip), Math.max(0.02, clip.lengthBeats * spb), Boolean(clip.loop), 0);
          } else if (atSegmentStart && isLoopPass && clipStartSong < songBase - 1e-6 && clipEnd > songBase + 1e-6) {
            // Clip spans the loop boundary; resume it in sync at the loop start.
            const intoSec = (songBase - clipStartSong) * spb + activeTakeOffset(clip);
            this.scheduleAudioClip(ctx, strip.input, buffer, timeAt(songBase), clip, intoSec, Math.max(0.02, (clipEnd - songBase) * spb), Boolean(clip.loop), 0);
          }
        }
      }
    }
  }

  private scheduleAudioClip(ctx: BaseAudioContext, dest: AudioNode, buffer: AudioBuffer, when: number, clip: MPClip, offsetSec: number, durationSec: number, loop: boolean, extraGain: number): void {
    try {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const gain = ctx.createGain();
      gain.gain.value = dbToGain((clip.audioGainDb || 0) + (clip.gainDb || 0) + extraGain);
      const dur = Math.min(durationSec, clip.warp ? durationSec : Math.max(0.05, buffer.duration - Math.max(0, offsetSec)));
      if (loop) {
        src.loop = true;
        src.loopStart = 0;
        src.loopEnd = buffer.duration;
        src.start(Math.max(0, when), Math.max(0, offsetSec));
        src.stop(Math.max(0, when) + Math.max(0.02, durationSec));
      } else {
        const off = Math.max(0, offsetSec);
        if (off >= buffer.duration) return;
        const playLen = Math.min(Math.max(0.02, durationSec), buffer.duration - off);
        src.start(Math.max(0, when), off, playLen);
        if (clip.warp) src.playbackRate.value = clamp(buffer.duration / Math.max(0.05, durationSec), 0.25, 4);
      }
      // Fade in and out inside the clip window.
      const fadeIn = Math.max(0, Math.min(durationSec / 2, (clip.fadeInBeats || 0) * (60 / Math.max(30, this.project?.bpm || 100))));
      const fadeOut = Math.max(0, Math.min(durationSec / 2, (clip.fadeOutBeats || 0) * (60 / Math.max(30, this.project?.bpm || 100))));
      const baseGain = gain.gain.value;
      if (fadeIn > 0.001) { gain.gain.setValueAtTime(0.0001, Math.max(0, when)); gain.gain.linearRampToValueAtTime(baseGain, Math.max(0, when) + fadeIn); }
      if (fadeOut > 0.001) { gain.gain.setValueAtTime(baseGain, Math.max(0, when) + Math.max(fadeIn, durationSec - fadeOut)); gain.gain.linearRampToValueAtTime(0.0001, Math.max(0, when) + durationSec); }
      src.connect(gain).connect(dest);
      this.activeSources.push(src);
    } catch { /* a single failed clip must not stop the mix */ }
  }

  private scheduleMetronome(songFrom: number, songTo: number, songBase: number, originTime: number, spb: number): void {
    const p = this.project, ctx = this.ctx;
    if (!p || !ctx) return;
    const bar = beatsPerBar(p);
    const firstBeat = Math.ceil(songFrom - 1e-6);
    for (let b = firstBeat; b < songTo - 1e-6; b++) {
      const barPos = ((b % bar) + bar) % bar;
      const accent = Math.abs(barPos - Math.round(barPos)) < 0.001;
      const time = Math.max(ctx.currentTime, originTime + (b - songBase) * spb);
      this.scheduleClick(ctx, time, accent, 0.45);
    }
  }

  // ---------- Previews ----------

  private previewDest(): AudioNode {
    const ctx = this.ensureContext();
    return this.monitorNode || ctx.destination;
  }

  previewNote(track: MPTrack, pitch: number, velocity = 0.85, durationSec = 0.55): void {
    const ctx = this.ensureContext();
    this.stopPreview();
    const preset = presetForTrack(track);
    const buffers = Object.fromEntries(this.buffers.entries());
    const voice = createInstrumentVoice(ctx, this.previewDest(), { preset, pitch, velocity, when: ctx.currentTime + 0.01, duration: durationSec, sampleBuffers: buffers });
    this.previewVoice = voice;
  }

  auditionInstrument(preset: InstrumentPreset, pitch = 60, durationSec = 0.6, velocity = 0.85): void {
    const ctx = this.ensureContext();
    this.stopPreview();
    const buffers = Object.fromEntries(this.buffers.entries());
    const voice = createInstrumentVoice(ctx, this.previewDest(), { preset, pitch, velocity, when: ctx.currentTime + 0.01, duration: durationSec, sampleBuffers: buffers });
    this.previewVoice = voice;
  }

  /** Play several pitches of a track instrument together (pad chord mode). */
  previewChord(track: MPTrack, pitches: number[], velocity = 0.8, durationSec = 1.1): void {
    if (!pitches.length) return;
    const ctx = this.ensureContext();
    this.stopPreview();
    const preset = presetForTrack(track);
    const buffers = Object.fromEntries(this.buffers.entries());
    const when = ctx.currentTime + 0.01;
    const voices = pitches.map((pitch) => createInstrumentVoice(ctx, this.previewDest(), {
      preset, pitch, velocity, when, duration: durationSec, sampleBuffers: buffers,
    }));
    this.previewVoice = { stop: () => { for (const v of voices) { try { v.stop?.(); } catch { /* ignore */ } } } };
  }

  previewBuffer(buffer: AudioBuffer): void {
    const ctx = this.ensureContext();
    this.stopPreview();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.previewDest());
    src.start();
    this.previewBufferCache = buffer;
    this.previewSource = src;
  }

  stopPreview(): void {
    try { this.previewSource?.stop(); } catch { /* ignore */ }
    try { this.previewVoice?.stop?.(); } catch { /* ignore */ }
    this.previewSource = null;
    this.previewVoice = null;
  }

  // ---------- Offline render ----------

  async renderMixdown(project: MPProject, opts: RenderOptions = {}): Promise<AudioBuffer> {
    const sr = opts.sampleRate || DEFAULT_SR;
    await this.preloadProject(project);
    const spb = 60 / Math.max(30, project.bpm);
    const startBeat = Math.max(0, opts.startBeat ?? 0);
    const endBeat = Math.max(startBeat + 1, opts.endBeat ?? projectEndBeat(project));
    const tailSec = 1.2;
    const durationSec = (endBeat - startBeat) * spb + tailSec;
    const OfflineCtor: typeof OfflineAudioContext = window.OfflineAudioContext || (window as any).webkitOfflineAudioContext;
    if (!OfflineCtor) throw new Error('This browser does not support offline audio rendering.');
    const ctx = new OfflineCtor(2, Math.ceil(durationSec * sr), sr);
    const graph = buildGraph(ctx, project, this.plugins, opts.includeMasterFx !== false);
    const anySolo = project.tracks.some((t) => t.solo);
    const buffers = Object.fromEntries(this.buffers.entries());

    // Apply final static mixer values.
    for (const t of project.tracks) {
      const strip = graph.strips.get(t.id);
      if (!strip) continue;
      const only = opts.onlyTrackId;
      const audible = only ? t.id === only : (!t.mute && (!anySolo || t.solo));
      strip.mute.gain.value = audible ? 1 : 0;
      strip.volume.gain.value = dbToGain(t.volumeDb);
      strip.pan.pan.value = clamp(t.pan, -1, 1);
      strip.reverbSend.gain.value = clamp(t.sends?.reverb || 0, 0, 1);
      strip.delaySend.gain.value = clamp(t.sends?.delay || 0, 0, 1);
    }

    for (const clip of project.clips) {
      if (clip.sessionSlot !== null && clip.sessionSlot !== undefined) continue;
      if (clip.muted) continue;
      const clipEnd = clipEndBeat(clip);
      if (clipEnd <= startBeat || clip.startBeat >= endBeat) continue;
      const track = project.tracks.find((t) => t.id === clip.trackId);
      if (!track || track.kind === 'bus') continue;
      if (opts.onlyTrackId && track.id !== opts.onlyTrackId) continue;
      if (track.mute || (anySolo && !track.solo && !opts.onlyTrackId)) continue;
      const strip = graph.strips.get(track.id);
      if (!strip) continue;
      if (clip.kind === 'midi') {
        const midiFx = midiPluginsFor(track, this.plugins);
        const preset = presetForTrack(track);
        const baseNotes = clip.notes || [];
        const notes = midiFx.length ? applyMidiEffects(baseNotes, midiFx, clip.lengthBeats) : baseNotes;
        const swing = clamp(project.swing, 0, 0.75);
        for (const note of notes) {
          if (note.start < 0 || note.start >= clip.lengthBeats) continue;
          let songBeat = clip.startBeat + note.start;
          const sixteenth = Math.round(note.start * 4);
          if (swing > 0 && sixteenth % 2 === 1) songBeat += swing * 0.12;
          if (songBeat < startBeat || songBeat >= endBeat) continue;
          const when = Math.max(0, (songBeat - startBeat) * spb);
          const dur = Math.min(note.length, clip.lengthBeats - note.start) * spb * 0.92;
          createInstrumentVoice(ctx, strip.input, { preset, pitch: note.pitch, velocity: clamp(note.velocity, 0.03, 1), when, duration: Math.max(0.03, dur), sampleBuffers: buffers });
        }
      } else if (clip.kind === 'audio') {
        const assetId = resolveClipAssetId(clip);
        const buffer = assetId ? this.buffers.get(assetId) : null;
        if (!buffer) continue;
        const effectiveStart = Math.max(clip.startBeat, startBeat);
        const effectiveEnd = Math.min(clipEnd, endBeat);
        if (effectiveEnd <= effectiveStart) continue;
        const when = Math.max(0, (effectiveStart - startBeat) * spb);
        const off = activeTakeOffset(clip) + (effectiveStart - clip.startBeat) * spb;
        const durationSec = Math.max(0.02, (effectiveEnd - effectiveStart) * spb);
        try {
          const src = ctx.createBufferSource();
          src.buffer = buffer;
          const gain = ctx.createGain();
          const baseGain = dbToGain((clip.audioGainDb || 0) + (clip.gainDb || 0));
          gain.gain.value = baseGain;
          if (clip.loop) {
            src.loop = true; src.loopStart = 0; src.loopEnd = buffer.duration;
            src.start(when, off % buffer.duration);
            src.stop(when + durationSec);
          } else {
            if (off >= buffer.duration) continue;
            const len = Math.min(durationSec, buffer.duration - off);
            src.start(when, off, len);
            if (clip.warp) src.playbackRate.value = clamp(buffer.duration / Math.max(0.05, durationSec), 0.25, 4);
          }
          const fadeIn = Math.min(durationSec / 2, (clip.fadeInBeats || 0) * spb);
          const fadeOut = Math.min(durationSec / 2, (clip.fadeOutBeats || 0) * spb);
          if (fadeIn > 0.001) { gain.gain.setValueAtTime(0.0001, when); gain.gain.linearRampToValueAtTime(baseGain, when + fadeIn); }
          if (fadeOut > 0.001) { gain.gain.setValueAtTime(baseGain, when + Math.max(fadeIn, durationSec - fadeOut)); gain.gain.linearRampToValueAtTime(0.0001, when + durationSec); }
          src.connect(gain).connect(strip.input);
        } catch { /* skip clip */ }
      }
    }
    // Automation: sample enabled lanes and step them every 0.05 beat on the offline graph.
    for (const a of project.automation) {
      if (!a.enabled || !a.points.length) continue;
      const sampleStep = 0.1;
      for (let b = startBeat; b <= endBeat; b += sampleStep) {
        const v = automationValueAt(a, b, NaN);
        if (!Number.isFinite(v)) continue;
        const t = Math.max(0, (b - startBeat) * spb);
        if (a.trackId === 'master') {
          if (a.param === 'volumeDb') graph.masterVolume.gain.setValueAtTime(dbToGain(v), t);
          else if (a.param === 'sendReverb') graph.returnReverb.gain.setValueAtTime(clamp(v, 0, 1), t);
          else if (a.param === 'sendDelay') graph.returnDelay.gain.setValueAtTime(clamp(v, 0, 1), t);
        } else {
          const strip = graph.strips.get(a.trackId);
          if (!strip) continue;
          if (a.param === 'volumeDb') strip.volume.gain.setValueAtTime(dbToGain(v), t);
          else if (a.param === 'pan') strip.pan.pan.setValueAtTime(clamp(v, -1, 1), t);
          else if (a.param === 'filter') strip.filter.frequency.setValueAtTime(60 * Math.pow(300, clamp(v, 0, 1)), t);
          else if (a.param === 'sendReverb') strip.reverbSend.gain.setValueAtTime(clamp(v, 0, 1), t);
          else if (a.param === 'sendDelay') strip.delaySend.gain.setValueAtTime(clamp(v, 0, 1), t);
        }
      }
    }
    return await ctx.startRendering();
  }

  async renderStems(project: MPProject, opts: RenderOptions = {}): Promise<{ track: MPTrack; buffer: AudioBuffer }[]> {
    const out: { track: MPTrack; buffer: AudioBuffer }[] = [];
    for (const t of project.tracks) {
      if (t.kind === 'bus') continue;
      if (!project.clips.some((c) => c.trackId === t.id && (c.sessionSlot === null || c.sessionSlot === undefined))) continue;
      const buffer = await this.renderMixdown(project, { ...opts, onlyTrackId: t.id, includeMasterFx: false });
      out.push({ track: t, buffer });
    }
    return out;
  }
}

