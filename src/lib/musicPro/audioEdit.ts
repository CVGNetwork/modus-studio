// MODUS Music Studio Pro — shared offline audio editing helpers.
// These functions copy real sample data, render offline through real Web Audio
// graphs, and return new channel arrays. Nothing here simulates processing.

import { encodeWav } from '../music';
import { uploadAsset } from '../api';
import { buildEffectStage, type MusicPluginManifest } from './effects';
import { analyzeAudio, type AudioAnalysis } from './analysis';
import { mpUid, resolveClipAssetId, type MPClip, type MPTake, type MPProject } from './types';
import type { MusicProApi } from '../../components/musicpro/shared';

export const SILENCE_THRESHOLD = 0.003;

export function clampNum(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

export function dbToLin(db: number): number {
  return Math.pow(10, db / 20);
}

export function linToDb(v: number): number {
  return v <= 0.000001 ? -120 : 20 * Math.log10(v);
}

export function channelPeak(channels: Float32Array[]): number {
  let peak = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) { const a = Math.abs(ch[i]); if (a > peak) peak = a; }
  return peak;
}

export function channelRms(channels: Float32Array[]): number {
  let sum = 0, n = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) { sum += ch[i] * ch[i]; n++; }
  return n ? Math.sqrt(sum / n) : 0;
}

export function copyChannelsFromBuffer(buffer: AudioBuffer): Float32Array[] {
  const out: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) out.push(new Float32Array(buffer.getChannelData(c)));
  return out;
}

/** Create an AudioBuffer from channel arrays (for analysis or preview). */
export function makeAudioBuffer(channels: Float32Array[], sampleRate: number): AudioBuffer {
  const nCh = Math.min(2, Math.max(1, channels.length));
  const len = Math.max(1, channels[0]?.length || 1);
  const ctx = new OfflineAudioContext(nCh, len, sampleRate);
  const buf = ctx.createBuffer(channels.length, len, sampleRate);
  for (let c = 0; c < channels.length; c++) buf.copyToChannel(channels[c] as any, c);
  return buf;
}

export function analyzeChannels(channels: Float32Array[], sampleRate: number): AudioAnalysis {
  return analyzeAudio(makeAudioBuffer(channels, sampleRate));
}

export function wavBlobFromChannels(channels: Float32Array[], sampleRate: number): Blob {
  return encodeWav(channels, sampleRate);
}

/** Apply a gain multiplier to a sample range (inclusive start, exclusive end). */
export function applyGainRange(channels: Float32Array[], start: number, end: number, gain: number): Float32Array[] {
  const out = channels.map((c) => new Float32Array(c));
  const len = out[0]?.length || 0;
  const a = clampNum(Math.floor(start), 0, len), b = clampNum(Math.ceil(end), 0, len);
  for (const ch of out) for (let i = a; i < b; i++) ch[i] *= gain;
  return out;
}

/** Scale the whole clip so its highest sample sits at targetDb (e.g. -1 dBFS). */
export function normalizeToDb(channels: Float32Array[], targetDb: number): Float32Array[] {
  const peak = channelPeak(channels);
  if (peak < 1e-7) return channels.map((c) => new Float32Array(c));
  const gain = dbToLin(targetDb) / peak;
  return applyGainRange(channels, 0, channels[0]?.length || 0, gain);
}

/** Reverse samples in [start, end) for every channel. */
export function reverseRange(channels: Float32Array[], start: number, end: number): Float32Array[] {
  const out = channels.map((c) => new Float32Array(c));
  const len = out[0]?.length || 0;
  const a = clampNum(Math.floor(start), 0, len), b = clampNum(Math.floor(end), 0, len);
  for (const ch of out) {
    for (let i = a, j = b - 1; i < j; i++, j--) { const t = ch[i]; ch[i] = ch[j]; ch[j] = t; }
  }
  return out;
}

/** Linear fade over [start, end). direction 'in' ramps 0→1, 'out' ramps 1→0. */
export function fadeRange(channels: Float32Array[], start: number, end: number, direction: 'in' | 'out'): Float32Array[] {
  const out = channels.map((c) => new Float32Array(c));
  const len = out[0]?.length || 0;
  const a = clampNum(Math.floor(start), 0, len), b = clampNum(Math.floor(end), 0, len);
  const span = Math.max(1, b - a);
  for (const ch of out) {
    for (let i = a; i < b; i++) {
      const p = (i - a) / span;
      ch[i] *= direction === 'in' ? p : 1 - p;
    }
  }
  return out;
}

/** Find first and last sample above threshold across channels. Returns sample indices. */
export function findAudibleRange(channels: Float32Array[], threshold = SILENCE_THRESHOLD): { start: number; end: number } {
  const len = channels[0]?.length || 0;
  const nCh = channels.length;
  let start = 0;
  outerStart: for (; start < len; start++) {
    for (let c = 0; c < nCh; c++) if (Math.abs(channels[c][start]) >= threshold) break outerStart;
  }
  let end = len;
  outerEnd: for (; end > start; end--) {
    for (let c = 0; c < nCh; c++) if (Math.abs(channels[c][end - 1]) >= threshold) break outerEnd;
  }
  return { start: Math.min(start, len), end: Math.max(start, end) };
}

/** Trim leading and trailing samples below threshold, keeping a 10 ms pad. */
export function trimSilence(channels: Float32Array[], sampleRate: number, threshold = SILENCE_THRESHOLD): { channels: Float32Array[]; startSample: number; endSample: number } {
  const { start, end } = findAudibleRange(channels, threshold);
  const len = channels[0]?.length || 0;
  if (start >= end) return { channels: channels.map((c) => new Float32Array(c)), startSample: 0, endSample: len };
  const pad = Math.round(sampleRate * 0.01);
  const a = Math.max(0, start - pad), b = Math.min(len, end + pad);
  return { channels: channels.map((c) => c.slice(a, b)), startSample: a, endSample: b };
}

export function sliceChannels(channels: Float32Array[], startSample: number, endSample: number): Float32Array[] {
  const len = channels[0]?.length || 0;
  const a = clampNum(Math.floor(startSample), 0, len), b = clampNum(Math.floor(endSample), a + 1, len);
  return channels.map((c) => c.slice(a, b));
}

/** Render channel arrays through one real native MODUS effect stage (offline, same length). */
export async function renderThroughPlugin(
  channels: Float32Array[], sampleRate: number, plugin: Pick<MusicPluginManifest, 'engine' | 'params'>, params: Record<string, any>,
): Promise<Float32Array[]> {
  const len = Math.max(1, channels[0]?.length || 1);
  const ctx = new OfflineAudioContext(channels.length, len, sampleRate);
  const buf = ctx.createBuffer(channels.length, len, sampleRate);
  for (let c = 0; c < channels.length; c++) buf.copyToChannel(channels[c] as any, c);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const stage = buildEffectStage(ctx, plugin, params);
  if (!stage) throw new Error('This plugin has no audio effect stage and cannot be rendered.');
  src.connect(stage.input);
  stage.output.connect(ctx.destination);
  src.start(0);
  const rendered = await ctx.startRendering();
  const out: Float32Array[] = [];
  for (let c = 0; c < rendered.numberOfChannels; c++) out.push(new Float32Array(rendered.getChannelData(c)));
  return out;
}

/** Replace a sample range in the full buffer with processed channels, preserving timing. */
export function spliceRange(full: Float32Array[], processed: Float32Array[], startSample: number): Float32Array[] {
  const out = full.map((c) => new Float32Array(c));
  const a = clampNum(Math.floor(startSample), 0, out[0]?.length || 0);
  for (let c = 0; c < out.length; c++) {
    const src = processed[Math.min(c, processed.length - 1)];
    const n = Math.min(src.length, out[c].length - a);
    out[c].set(src.subarray(0, n), a);
  }
  return out;
}

export type CommitTakeOptions = {
  source: string;
  name: string;
  /** Extra clip fields to update with the new take (for example trim timing). */
  clipPatch?: Partial<MPClip>;
  successNote?: string;
};

/** Upload processed channels as WAV, append a take to the clip and make it active. */
export async function commitProcessedTake(
  api: MusicProApi, clip: MPClip, channels: Float32Array[], sampleRate: number, opts: CommitTakeOptions,
): Promise<{ assetId: string; take: MPTake; buffer: AudioBuffer } | null> {
  try {
    const blob = wavBlobFromChannels(channels, sampleRate);
    const safeName = opts.name.replace(/[^\w .-]+/g, '').trim() || 'audio-edit';
    const fileName = `${safeName}.wav`;
    const { asset } = await uploadAsset(blob, {
      name: fileName, kind: 'audio', source: opts.source, tags: ['music-pro', 'edited'],
      meta: { project: api.project.name, edit: opts.name },
    });
    const assetId = String(asset.id);
    const takeId = mpUid('tk');
    const take: MPTake = { id: takeId, name: opts.name, assetId, offsetSec: 0, recordedAt: new Date().toISOString() };
    const cur = api.project.clips.find((c) => c.id === clip.id) || clip;
    const takes = [...(cur.takes || []).filter((t) => t.assetId), take];
    api.updateClip(clip.id, {
      ...(opts.clipPatch || {}),
      assetId,
      activeTakeId: takeId,
      fileName,
      audioOffsetSec: 0,
      takes,
    });
    const buffer = makeAudioBuffer(channels, sampleRate);
    await api.reloadLibrary();
    api.toast(opts.successNote || `"${opts.name}" saved as a new library WAV and added as a take.`, 'success');
    return { assetId, take, buffer };
  } catch (e: any) {
    api.toast(`Audio edit failed: ${String(e?.message || e || 'unknown error')}`, 'error');
    return null;
  }
}

/** Create a helper that loads the active audio buffer for a clip. */
export async function loadClipAudio(api: MusicProApi, clip: MPClip): Promise<{ buffer: AudioBuffer; channels: Float32Array[]; sampleRate: number; assetId: string } | null> {
  const assetId = resolveClipAssetId(clip);
  if (!assetId) return null;
  const buffer = await api.engine.loadAssetBuffer(assetId);
  if (!buffer) return null;
  return { buffer, channels: copyChannelsFromBuffer(buffer), sampleRate: buffer.sampleRate, assetId };
}

/** Build an updated arrangement clone with only audio clips kept, useful for checks. */
export function audioClipsOf(project: MPProject): MPClip[] {
  return project.clips.filter((c) => c.kind === 'audio' && (c.sessionSlot === null || c.sessionSlot === undefined));
}
