// MODUS Video Studio Pro — generic FFmpeg renderer for the shared timeline engine.
// Renders multi-track sequences with keyframed effect chains, grading, overlays, titles,
// shapes, nested precomps and an audio mix. Runs as an isolated FFmpeg job.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { TMP_DIR, uid } from './db';
import { FFMPEG, escFilterPath, makeGif, probeMedia, runCmd, runFFmpeg } from './media';

export type VpTitleSpec = { text: string; fontFamily?: string; fontSize?: number; color?: string; bold?: boolean; italic?: boolean; align?: 'left' | 'center' | 'right'; x?: number; y?: number; width?: number; outline?: number; outlineColor?: string; shadow?: boolean; bg?: string; bgOpacity?: number; tracking?: number; lineHeight?: number; underline?: boolean };
export type VpShapeSpec = { shape: 'rect' | 'ellipse' | 'line' | 'triangle'; fill?: string; stroke?: string; strokeWidth?: number; x: number; y: number; w: number; h: number; opacity?: number };
export type VpClipSpec = {
  id: string; trackId: string; kind: 'video' | 'image' | 'audio' | 'title' | 'shape' | 'nested';
  assetId?: string; assetKind?: string; name?: string;
  start: number; duration: number; inPoint?: number; speed?: number; reversed?: boolean;
  volume?: number; opacity?: number; scale?: number; x?: number; y?: number;
  chromaKey?: boolean; chromaColor?: string; chromaSimilarity?: number; chromaBlend?: number;
  blend?: string;
  preChain?: string[]; audioChain?: string[]; fadeIn?: number; fadeOut?: number;
  transitionIn?: { type: string; duration: number; xfade?: string };
  title?: VpTitleSpec; shape?: VpShapeSpec; titleAnim?: string;
};
export type VpTrackSpec = { id: string; name?: string; kind: 'video' | 'audio'; hidden?: boolean; muted?: boolean; solo?: boolean; locked?: boolean; volume?: number; order: number };
export type VpRenderSpec = {
  width: number; height: number; fps: number; duration: number;
  format: 'mp4' | 'mov' | 'webm' | 'gif' | 'wav' | 'mp3';
  encoder?: string; preset?: string; crf?: number; videoBitrate?: string; audioBitrate?: string; audioOnly?: boolean;
  tracks: VpTrackSpec[]; clips: VpClipSpec[]; precomps?: Record<string, { name?: string; duration: number; tracks: VpTrackSpec[]; clips: VpClipSpec[] }>;
  assetPaths?: Record<string, string>;
  luts?: Record<string, { name?: string; size: number; data: string }>;
};

const VIDEO_ALLOW = new Set(['eq', 'colorbalance', 'colorlevels', 'curves', 'hue', 'vibrance', 'noise', 'unsharp', 'gblur', 'boxblur', 'avgblur', 'rgbashift', 'chromashift', 'colorchannelmixer', 'vignette', 'lenscorrection', 'tmix', 'chromakey', 'colorkey', 'lut3d', 'haldclut', 'selectivecolor', 'deshake', 'vidstabtransform', 'minterpolate', 'rotate', 'crop', 'scale', 'pad', 'fps', 'format', 'fade', 'reverse', 'setpts', 'dimensions', 'bilateral', 'hqdn3d', 'atadenoise', 'grain', 'elbg', 'palettegen', 'unsharp', 'cas', 'convolution', 'edge', 'emboss', 'negate', 'curves', 'pseudocolor', 'colortemperature', 'exposure', 'sharpen', 'v360', 'scroll', 'erosion', 'dilation']);
const AUDIO_ALLOW = new Set(['highpass', 'lowpass', 'afftdn', 'anlmdn', 'acompressor', 'alimiter', 'equalizer', 'aecho', 'chorus', 'flanger', 'aphaser', 'adelay', 'volume', 'atempo', 'loudnorm', 'dynaudnorm', 'compand', 'firequalizer', 'rubberband', 'asetrate', 'aresample', 'tremolo', 'vibrato', 'acrusher', 'agate', 'apad', 'atrim', 'asetpts', 'afade', 'areverse', 'aformat', 'pan', 'stereotools', 'extrastereo', 'acrossfade']);
const XFADE_NAMES = new Set(['fade', 'fadeblack', 'dissolve', 'wipeleft', 'wiperight', 'wipeup', 'wipedown', 'slideleft', 'slideright', 'slideup', 'slidedown', 'zoomin', 'circleopen', 'circleclose', 'radial', 'pixelize', 'smoothleft', 'smoothright', 'smoothup', 'smoothdown', 'diagtl', 'diagtr', 'diagbl', 'diagbr', 'hlwind', 'hrwind', 'vuwind', 'vdwind', 'coverleft', 'coverright', 'revealleft', 'revealright']);

export function sanitizeChain(chain: string, kind: 'video' | 'audio'): string {
  const c = String(chain || '').trim().replace(/^,|,$/g, '');
  if (!c) return '';
  if (c.length > 1200 || /[^A-Za-z0-9_.:=+\-*/(),'#@ ]/.test(c)) return '';
  const allow = kind === 'video' ? VIDEO_ALLOW : AUDIO_ALLOW;
  const parts = c.split(',').map((x) => x.trim()).filter(Boolean);
  const ok: string[] = [];
  for (const part of parts) {
    const name = part.split('=')[0].trim();
    if (!/^[a-z0-9_]+$/.test(name) || !allow.has(name)) continue;
    ok.push(part);
  }
  return ok.join(',');
}

const escXml = (s: any) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const safeColor = (c: any, fb = '#ffffff') => /^#[0-9a-fA-F]{6}$/.test(String(c || '')) ? String(c) : (/^#[0-9a-fA-F]{8}$/.test(String(c || '')) ? String(c) : fb);
const fontSafe = (f: any) => ['Arial', 'Arial Black', 'Georgia', 'Impact', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS', 'Tahoma', 'Segoe UI', 'Inter'].includes(String(f)) ? String(f) : 'Arial';

async function titlePng(t: VpTitleSpec, W: number, H: number, out: string) {
  const fs = Math.max(8, Math.round((t.fontSize ?? 0.08) * H * 10) / 10);
  const x = Math.round((t.x ?? 0.5) * W), y = Math.round((t.y ?? 0.45) * H);
  const anchor = t.align === 'left' ? 'start' : t.align === 'right' ? 'end' : 'middle';
  const maxW = Math.round((t.width ?? 0.9) * W);
  const lines = String(t.text ?? '').split(/\r?\n/).slice(0, 12);
  const lh = fs * (t.lineHeight ?? 1.2);
  const weight = t.bold ? 800 : 500;
  const style = t.italic ? 'italic' : 'normal';
  const family = fontSafe(t.fontFamily);
  const outline = Math.max(0, Math.min(20, Number(t.outline) || 0));
  const tracking = Number(t.tracking) || 0;
  const pad = Math.round(fs * 0.45) + outline;
  const bold = fs * 0.62;
  const textColor = safeColor(t.color, '#ffffff');
  const outlineColor = safeColor(t.outlineColor, '#000000');
  const bg = t.bg && /^#[0-9a-fA-F]{6}$/.test(t.bg) ? t.bg : '';
  const bgOp = Math.max(0, Math.min(1, t.bgOpacity ?? 0.65));
  const boxW = Math.min(W - 8, maxW + pad * 2);
  const boxH = lines.length * lh + pad * 1.6;
  const bx = anchor === 'start' ? x - pad : anchor === 'end' ? x - boxW + pad : x - boxW / 2;
  const by = y - pad;
  const tspans = lines.map((ln, i) => `<tspan x="${x}" dy="${i === 0 ? 0 : lh}">${escXml(ln) || ' '}</tspan>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
${bg ? `<rect x="${Math.round(bx)}" y="${Math.round(by)}" width="${Math.round(boxW)}" height="${Math.round(boxH)}" rx="${Math.round(fs * 0.2)}" fill="${bg}" fill-opacity="${bgOp}"/>` : ''}
<text x="${x}" y="${y + fs * 0.82}" font-family="${escXml(family)}" font-size="${fs}" font-weight="${weight}" font-style="${style}" text-anchor="${anchor}" letter-spacing="${tracking}" fill="${textColor}" ${t.shadow !== false ? `filter="url(#ds)"` : ''} ${outline > 0 ? `stroke="${outlineColor}" stroke-width="${outline * 2}" stroke-linejoin="round" paint-order="stroke fill"` : ''}>${tspans}</text>
${t.underline ? `<line x1="${x - fs * 2}" y1="${Math.round(y + lines.length * lh + fs * 0.1)}" x2="${x + fs * 2}" y2="${Math.round(y + lines.length * lh + fs * 0.1)}" stroke="${textColor}" stroke-width="${Math.max(2, fs * 0.06)}"/>` : ''}
<defs><filter id="ds" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="${Math.max(2, Math.round(fs * 0.05))}" stdDeviation="${Math.max(1.5, fs * 0.05)}" flood-color="#000000" flood-opacity="0.65"/></filter></defs>
</svg>`;
  await sharp(Buffer.from(svg)).png().toFile(out);
}

async function shapePng(s: VpShapeSpec, W: number, H: number, out: string) {
  const fill = safeColor(s.fill, '#ffffff');
  const stroke = s.stroke && /^#[0-9a-fA-F]{6}$/.test(s.stroke) ? s.stroke : 'none';
  const sw = Math.max(0, Math.min(60, Number(s.strokeWidth) || 0));
  const op = Math.max(0, Math.min(1, s.opacity ?? 1));
  const x = Math.round((s.x ?? 0) * W), y = Math.round((s.y ?? 0) * H), w = Math.max(1, Math.round((s.w ?? 0.2) * W)), h = Math.max(1, Math.round((s.h ?? 0.15) * H));
  let el = '';
  if (s.shape === 'ellipse') el = `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
  else if (s.shape === 'line') el = `<line x1="${x}" y1="${y}" x2="${x + w}" y2="${y + h}" stroke="${stroke !== 'none' ? stroke : fill}" stroke-width="${Math.max(1, sw)}" stroke-linecap="round"/>`;
  else if (s.shape === 'triangle') el = `<polygon points="${x + w / 2},${y} ${x + w},${y + h} ${x},${y + h}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
  else el = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.round(Math.min(w, h) * 0.06)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><g opacity="${op}">${el}</g></svg>`;
  await sharp(Buffer.from(svg)).png().toFile(out);
}

function atempoChain(speed: number): string {
  let s = Math.max(0.25, Math.min(4, speed || 1)); const out: string[] = [];
  while (s > 2.001) { out.push('atempo=2'); s /= 2; }
  while (s < 0.5) { out.push('atempo=0.5'); s /= 0.5; }
  if (Math.abs(s - 1) > 0.001) out.push(`atempo=${s.toFixed(4)}`);
  return out.join(',');
}

type ProbeCache = Map<string, any>;

async function hasAudio(path: string, cache: ProbeCache): Promise<boolean> {
  if (!path || !existsSync(path)) return false;
  if (!cache.has(path)) cache.set(path, await probeMedia(path));
  return Boolean(cache.get(path).hasAudio);
}

function parseFrameSize(w: number, h: number, fps: number) {
  return { W: Math.max(16, Math.round(w / 2) * 2), H: Math.max(16, Math.round(h / 2) * 2), fps: Math.max(1, Math.min(120, Number(fps) || 30)) };
}

async function renderInternal(spec: VpRenderSpec, outPath: string, depth: number, onProgress: (p: number) => void): Promise<{ duration: number; width: number; height: number; fps: number; hasAudio: boolean }> {
  if (depth > 2) throw new Error('Nested sequence depth is too deep.');
  const { W, H, fps } = parseFrameSize(spec.width, spec.height, spec.fps);
  const duration = Math.max(0.1, Math.min(4 * 3600, Number(spec.duration) || 0));
  const work = join(TMP_DIR, `vp_${uid('r')}`);
  mkdirSync(work, { recursive: true });
  const lutPaths: Record<string, string> = {};
  for (const [id, lut] of Object.entries(spec.luts || {})) {
    try {
      if (!/^[a-z0-9_]+$/i.test(id) || !lut || !Number.isFinite(Number(lut.size)) || Number(lut.size) < 2 || Number(lut.size) > 65) continue;
      const bytes = Buffer.from(String(lut.data || ''), 'base64'); const size = Math.round(Number(lut.size)); const need = size * size * size * 3; if (bytes.length < need) continue;
      const lines = [`TITLE "MODUS LUT"`, `LUT_3D_SIZE ${size}`];
      for (let i = 0; i < size ** 3; i++) lines.push(`${(bytes[i * 3] / 255).toFixed(6)} ${(bytes[i * 3 + 1] / 255).toFixed(6)} ${(bytes[i * 3 + 2] / 255).toFixed(6)}`);
      const file = join(work, `lut_${id}.cube`); writeFileSync(file, lines.join('\n') + '\n', 'utf8'); lutPaths[id] = file;
    } catch {}
  }
  const resolveFrag = (raw: string, kind: 'video' | 'audio'): string => {
    const clean = sanitizeChain(raw, kind); if (!clean) return '';
    const withLut = clean.replace(/lut3d=lut:([a-z0-9_]+)/gi, (_m, id: string) => lutPaths[id] ? `lut3d=file='${escFilterPath(lutPaths[id])}'` : '');
    return withLut.replace(/^,|,$/g, '');
  };
  const assetPaths = spec.assetPaths || {};
  const pathOf = (id?: string) => (id ? assetPaths[id] || '' : '');
  const probeCache: ProbeCache = new Map();
  const tracks = (spec.tracks || []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const videoTracks = tracks.filter((t) => t.kind === 'video');
  const audioTracks = tracks.filter((t) => t.kind === 'audio');
  const anyVideoSolo = videoTracks.some((t) => t.solo);
  const anyAudioSolo = audioTracks.some((t) => t.solo);
  const allowedTracks = (kind: 'video' | 'audio') => {
    const list = kind === 'video' ? videoTracks : audioTracks; const anySolo = kind === 'video' ? anyVideoSolo : anyAudioSolo;
    return new Set(list.filter((t) => !t.hidden && !t.muted && (anySolo ? t.solo : true)).map((t) => t.id));
  };
  const activeVideo = allowedTracks('video'), activeAudio = allowedTracks('audio');
  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const clips = (spec.clips || []).filter((c) => c && Number(c.duration) > 0.01 && Number(c.start) >= -0.01 && Number(c.start) < duration + 0.5);
  const visualClips = clips.filter((c) => ['video', 'image', 'title', 'shape', 'nested'].includes(c.kind) && activeVideo.has(c.trackId) && !trackById.get(c.trackId)?.hidden);
  const audioClips = clips.filter((c) => c.kind === 'audio' && activeAudio.has(c.trackId));
  const progress = (p: number) => { try { onProgress(Math.max(0, Math.min(99, p))); } catch {} };

  const precompFiles = new Map<string, string>();
  async function getPrecompFile(compId: string): Promise<string> {
    if (precompFiles.has(compId)) return precompFiles.get(compId)!;
    const comp = spec.precomps?.[compId];
    if (!comp) throw new Error(`Nested sequence "${compId}" was not found.`);
    const file = join(work, `comp_${precompFiles.size}.mp4`);
    precompFiles.set(compId, file);
    await renderInternal({ width: W, height: H, fps, duration: Math.max(0.1, comp.duration || duration), format: 'mp4', encoder: 'libx264', crf: 20, tracks: comp.tracks, clips: comp.clips, precomps: spec.precomps, assetPaths, luts: spec.luts, audioOnly: false, skipAudio: true } as any, file, depth + 1, () => {});
    return file;
  }

  // Source input arguments and trimming for a visual/audio clip.
  async function sourceArgsFor(clip: VpClipSpec, forAudio = false): Promise<{ args: string[]; isImage: boolean; srcDur: number; tmpPng?: string; nestedFile?: string }> {
    const speed = Math.max(0.25, Math.min(4, Number(clip.speed) || 1));
    const srcDur = Math.max(0.05, clip.duration * speed);
    if (clip.kind === 'title' || clip.kind === 'shape') {
      const png = join(work, `art_${clip.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`);
      if (clip.kind === 'title') await titlePng(clip.title || { text: '' }, W, H, png); else await shapePng(clip.shape || { shape: 'rect', x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, W, H, png);
      return { args: ['-loop', '1', '-framerate', String(fps), '-t', (clip.duration + 0.25).toFixed(3), '-i', png], isImage: true, srcDur: clip.duration, tmpPng: png };
    }
    if (clip.kind === 'nested') {
      const compId = (clip as any).precompId || (clip as any).compId || '';
      const file = await getPrecompFile(compId);
      return { args: ['-ss', String(clip.inPoint ?? 0), '-t', (srcDur + 0.1).toFixed(3), '-i', file], isImage: false, srcDur, nestedFile: file };
    }
    const path = pathOf(clip.assetId) || (clip as any).localPath || '';
    if (!path || !existsSync(path)) throw new Error(`Media is offline for clip "${clip.name || clip.id}". Relink or replace the media.`);
    const kind = clip.assetKind || (['image'].includes(clip.kind) ? 'image' : 'video');
    if (kind === 'image' || clip.kind === 'image') return { args: ['-loop', '1', '-framerate', String(fps), '-t', (clip.duration + 0.25).toFixed(3), '-i', path], isImage: true, srcDur: clip.duration };
    if (kind === 'gif') return { args: ['-stream_loop', '-1', '-t', (srcDur + 0.15).toFixed(3), '-i', path], isImage: false, srcDur };
    if (forAudio) return { args: ['-ss', String(Math.max(0, clip.inPoint ?? 0)), '-t', (srcDur + 0.1).toFixed(3), '-i', path], isImage: false, srcDur };
    return { args: ['-ss', String(Math.max(0, clip.inPoint ?? 0)), '-t', (srcDur + 0.1).toFixed(3), '-i', path], isImage: false, srcDur };
  }

  // ---------- 1. Base video track ----------
  let current = '';
  const cleanup: string[] = [];
  const baseTrack = videoTracks.find((t) => activeVideo.has(t.id) && visualClips.some((c) => c.trackId === t.id));
  const baseRaw = baseTrack ? visualClips.filter((c) => c.trackId === baseTrack.id).sort((a, b) => a.start - b.start) : [];
  const baseClips: VpClipSpec[] = [];
  for (const c of baseRaw) { if (baseClips.length && c.start < baseClips[baseClips.length - 1].start + baseClips[baseClips.length - 1].duration - 0.02) continue; baseClips.push(c); }

  async function renderBaseSegment(clip: VpClipSpec, segDur: number, idx: number): Promise<string> {
    const out = join(work, `base_${idx}.mp4`);
    cleanup.push(out);
    const speed = Math.max(0.25, Math.min(4, Number(clip.speed) || 1));
    const src = await sourceArgsFor(clip);
    const chain = [sourceArgsFor === null ? '' : ''].filter(Boolean);
    const prep: string[] = [];
    if (clip.kind === 'video' || clip.kind === 'nested' || clip.assetKind === 'gif') {
      if (clip.reversed) prep.push('reverse');
      if (Math.abs(speed - 1) > 0.001) prep.push(`setpts=(PTS-STARTPTS)/${speed.toFixed(4)}`);
      if (clip.kind === 'nested' || clip.reversed) { const srcDur = clip.duration * speed; prep.unshift(`trim=duration=${(srcDur + 0.2).toFixed(3)}`, 'setpts=PTS-STARTPTS'); }
    }
    prep.push(`fps=${fps}`);
    prep.push(depth === 0 ? `scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1` : `scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`);
    for (const f of clip.preChain || []) { const s = resolveFrag(f, 'video'); if (s) prep.push(s); }
    prep.push(`tpad=stop_mode=clone:stop_duration=1.5`, `trim=duration=${segDur.toFixed(3)}`, 'setpts=PTS-STARTPTS');
    const fadeIn = Math.max(0, Math.min(clip.duration / 2, Number(clip.fadeIn) || 0));
    const fadeOut = Math.max(0, Math.min(clip.duration / 2, Number(clip.fadeOut) || 0));
    if (fadeIn > 0.03) prep.push(`fade=t=in:st=0:d=${fadeIn.toFixed(3)}`);
    if (fadeOut > 0.03) prep.push(`fade=t=out:st=${Math.max(0, segDur - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}`);
    prep.push('format=yuv420p');
    void chain;
    await runFFmpeg([...src.args, '-an', '-vf', prep.join(','), '-r', String(fps), '-t', segDur.toFixed(3), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', out], { totalDuration: segDur });
    return out;
  }

  async function renderBaseBlack(segDur: number, idx: number): Promise<string> {
    const out = join(work, `black_${idx}.mp4`);
    cleanup.push(out);
    await runFFmpeg(['-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=${fps}:d=${segDur.toFixed(3)}`, '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', '-pix_fmt', 'yuv420p', '-t', segDur.toFixed(3), out], { totalDuration: segDur });
    return out;
  }

  if (!baseClips.length) {
    current = await renderBaseBlack(duration, 0);
    progress(18);
  } else {
    type Seg = { file: string; xfade?: { type: string; dur: number; at: number } };
    const segs: Seg[] = [];
    let cursor = 0, idx = 0; let prev: VpClipSpec | null = null;
    const pushGap = async (gap: number) => { const g = await renderBaseBlack(gap, idx++); segs.push({ file: g }); cursor += gap; };
    for (const clip of baseClips) {
      const gap = Math.max(0, clip.start - cursor);
      const tr = clip.transitionIn; const xfType = tr && tr.type !== 'cut' ? (tr.xfade && XFADE_NAMES.has(tr.xfade) ? tr.xfade : XFADE_NAMES.has(tr.type) ? tr.type : 'fade') : '';
      const adjacent = Boolean(xfType) && gap <= 0.06 && prev !== null;
      if (xfType && adjacent) {
        const trDur = Math.max(0.12, Math.min(2, Number(tr?.duration) || 0.5, Math.min(clip.duration, prev!.duration) * 0.5));
        const file = await renderBaseSegment(clip, clip.duration + trDur, idx++);
        // The rendered segment is trDur longer than the timeline slot; start the transition trDur before the clip start.
        segs.push({ file, xfade: { type: xfType, dur: trDur, at: Math.max(0, clip.start - trDur) } });
      } else {
        if (gap > 0.02) await pushGap(gap);
        if (xfType) {
          const trDur = Math.max(0.12, Math.min(1.2, clip.duration * 0.4));
          const raw = await renderBaseSegment(clip, clip.duration, idx++);
          const blk = await renderBaseBlack(trDur, idx++);
          const out = join(work, `pre_${idx}.mp4`); cleanup.push(out);
          await runFFmpeg(['-i', blk, '-i', raw, '-filter_complex', `[0:v]settb=AVTB,setpts=PTS-STARTPTS,fps=${fps},format=yuv420p[b];[1:v]settb=AVTB,setpts=PTS-STARTPTS,fps=${fps},format=yuv420p[c];[b][c]xfade=transition=${xfType}:duration=${trDur.toFixed(3)}:offset=0[v]`, '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-t', clip.duration.toFixed(3), out], { totalDuration: clip.duration });
          segs.push({ file: out });
        } else { const file = await renderBaseSegment(clip, clip.duration, idx++); segs.push({ file }); }
      }
      cursor = Math.max(cursor, clip.start + clip.duration); prev = clip;
      progress(4 + 16 * Math.min(1, cursor / duration));
    }
    if (cursor < duration - 0.03) await pushGap(duration - cursor);
    const hasXf = segs.some((s) => s.xfade);
    current = join(work, 'base.mp4'); cleanup.push(current);
    if (!hasXf) {
      const list = join(work, 'concat.txt'); cleanup.push(list);
      writeFileSync(list, segs.map((s) => `file '${s.file.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
      await runFFmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-an', '-c', 'copy', current], { totalDuration: duration });
    } else {
      const args: string[] = []; for (const s of segs) args.push('-i', s.file);
      const parts: string[] = [`[0:v]settb=AVTB,setpts=PTS-STARTPTS,fps=${fps},format=yuv420p[v0]`];
      let prevLabel = '[v0]'; let combined = (await probeMedia(segs[0].file)).duration || 0;
      for (let i = 1; i < segs.length; i++) {
        const d = (await probeMedia(segs[i].file)).duration || 0;
        parts.push(`[${i}:v]settb=AVTB,setpts=PTS-STARTPTS,fps=${fps},format=yuv420p[si${i}]`);
        if (segs[i].xfade) {
          const dur = segs[i].xfade!.dur; const offset = Math.max(0, Math.min(segs[i].xfade!.at, combined - dur - 0.02));
          parts.push(`${prevLabel}[si${i}]xfade=transition=${segs[i].xfade!.type}:duration=${dur.toFixed(3)}:offset=${offset.toFixed(3)}[v${i}]`);
          combined = offset + Math.max(dur, d);
        } else { parts.push(`${prevLabel}[si${i}]concat=n=2:v=1:a=0[v${i}]`); combined += d; }
        prevLabel = `[v${i}]`;
      }
      args.push('-filter_complex', parts.join(';'), '-map', prevLabel, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-t', duration.toFixed(3), current);
      await runFFmpeg(args, { totalDuration: duration });
    }
    progress(24);
  }

  // ---------- 2. Overlay tracks (ProRes 4444 alpha, then overlay passes) ----------
  const overlayTracks = videoTracks.filter((t) => activeVideo.has(t.id) && t.id !== baseTrack?.id);
  const overlays: VpClipSpec[] = [];
  for (const t of overlayTracks) for (const c of visualClips.filter((x) => x.trackId === t.id).sort((a, b) => a.start - b.start)) overlays.push(c);
  let ovCount = 0;
  for (const clip of overlays) {
    ovCount++;
    const ovFile = join(work, `ov_${ovCount}.mov`); cleanup.push(ovFile);
    const src = await sourceArgsFor(clip);
    const speed = Math.max(0.25, Math.min(4, Number(clip.speed) || 1));
    const isMotion = clip.kind === 'video' || clip.kind === 'nested' || clip.assetKind === 'gif';
    const scalePct = Math.max(5, Math.min(300, Number(clip.scale) || 100));
    const ow = Math.max(2, Math.round((W * scalePct) / 100 / 2) * 2);
    const px = Math.round(Math.max(0, Math.min(W - ow, (Number(clip.x) || 0) * W)));
    const fullFrame = scalePct >= 99.5 && px <= 0;
    const filters: string[] = [];
    if (isMotion) {
      if (clip.reversed) filters.push('reverse');
      if (Math.abs(speed - 1) > 0.001) filters.push(`setpts=(PTS-STARTPTS)/${speed.toFixed(4)}`);
    }
    filters.push(`fps=${fps}`);
    if (fullFrame) filters.push(`scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos`, `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black@0`);
    else filters.push(`scale=${ow}:-2:flags=lanczos`);
    const preF = (clip.preChain || []).map((f) => resolveFrag(f, 'video')).filter(Boolean);
    filters.push(...preF);
    filters.push('format=rgba');
    if (clip.chromaKey) {
      const col = safeColor(clip.chromaColor, '#00ff00').replace('#', '0x');
      filters.push(`chromakey=${col}:${Math.max(0.01, Math.min(1, clip.chromaSimilarity ?? 0.28)).toFixed(3)}:${Math.max(0, Math.min(1, clip.chromaBlend ?? 0.1)).toFixed(3)}`);
    }
    const op = Math.max(0, Math.min(1, clip.opacity ?? 1));
    if (op < 0.999) filters.push(`colorchannelmixer=aa=${op.toFixed(3)}`);
    const fIn = Math.max(0, Math.min(clip.duration / 2, Number(clip.fadeIn) || 0));
    const fOut = Math.max(0, Math.min(clip.duration / 2, Number(clip.fadeOut) || 0));
    if (fIn > 0.03) filters.push(`fade=t=in:st=0:d=${fIn.toFixed(3)}:alpha=1`);
    if (fOut > 0.03) filters.push(`fade=t=out:st=${Math.max(0, clip.duration - fOut).toFixed(3)}:d=${fOut.toFixed(3)}:alpha=1`);
    filters.push('format=yuva444p10le');
    let fgChain = filters.join(',');
    let fgInput = '[0:v]';
    if (isMotion) { /* tpad to hold last frame if the source is short */ fgChain = fgChain.replace(/format=rgba/, 'tpad=stop_mode=clone:stop_duration=1.5,trim=duration=' + clip.duration.toFixed(3) + ',setpts=PTS-STARTPTS,format=rgba'); }
    if (fullFrame) {
      await runFFmpeg([...src.args, '-an', '-vf', fgChain, '-r', String(fps), '-t', clip.duration.toFixed(3), '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le', ovFile], { totalDuration: clip.duration });
    } else {
      const py = Math.round(Math.max(0, Math.min(H - 2, (Number(clip.y) || 0) * H)));
      const graph = `[0:v]${fgChain}[fg];color=c=black@0.0:s=${W}x${H}:r=${fps}:d=${(clip.duration + 0.2).toFixed(3)},format=rgba,trim=duration=${clip.duration.toFixed(3)},setpts=PTS-STARTPTS[bg];[bg][fg]overlay=x=${px}:y=${py}:shortest=1:format=auto,format=yuva444p10le[v]`;
      await runFFmpeg([...src.args, '-filter_complex', graph, '-map', '[v]', '-an', '-r', String(fps), '-t', clip.duration.toFixed(3), '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le', ovFile], { totalDuration: clip.duration });
    }
    const next = join(work, `ovpass_${ovCount}.mp4`); cleanup.push(next);
    await runFFmpeg(['-i', current, '-i', ovFile, '-filter_complex', `[0:v][1:v]overlay=0:0:enable='between(t,${clip.start.toFixed(3)},${(clip.start + clip.duration).toFixed(3)})':eof_action=pass:format=auto[v]`, '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-t', duration.toFixed(3), next], { totalDuration: duration });
    current = next;
    progress(24 + 26 * (ovCount / Math.max(1, overlays.length)));
  }
  progress(50);

  // ---------- 3. Audio mix ----------
  const audioInputs: { file: string; args: string[]; chain: string; start: number; dur: number }[] = [];
  for (const clip of audioClips) {
    const p = pathOf(clip.assetId); if (!p || !(await hasAudio(p, probeCache))) continue;
    const t = trackById.get(clip.trackId); const speed = Math.max(0.25, Math.min(4, Number(clip.speed) || 1));
    const srcDur = Math.max(0.05, clip.duration * speed);
    const filters: string[] = ['asetpts=PTS-STARTPTS'];
    if (clip.reversed) filters.push('areverse');
    const at = atempoChain(speed); if (at) filters.push(at);
    const vol = Math.max(0, Math.min(4, Number(clip.volume ?? 1))) * Math.max(0, Math.min(4, Number(t?.volume ?? 1)));
    filters.push(`volume=${vol.toFixed(3)}`);
    const fIn = Math.max(0, Math.min(clip.duration / 2, Number(clip.fadeIn) || 0)), fOut = Math.max(0, Math.min(clip.duration / 2, Number(clip.fadeOut) || 0));
    for (const f of clip.audioChain || []) { const s = sanitizeChain(f, 'audio'); if (s) filters.push(s); }
    if (fIn > 0.02) filters.push(`afade=t=in:st=0:d=${fIn.toFixed(3)}`);
    if (fOut > 0.02) filters.push(`afade=t=out:st=${Math.max(0, clip.duration - fOut).toFixed(3)}:d=${fOut.toFixed(3)}`);
    filters.push(`atrim=duration=${clip.duration.toFixed(3)}`, 'asetpts=PTS-STARTPTS', 'aformat=sample_rates=48000:channel_layouts=stereo', `adelay=${Math.round(Math.max(0, clip.start) * 1000)}|${Math.round(Math.max(0, clip.start) * 1000)}`);
    audioInputs.push({ file: p, args: ['-ss', String(Math.max(0, clip.inPoint ?? 0)), '-t', (srcDur + 0.1).toFixed(3), '-i', p], chain: filters.join(','), start: clip.start, dur: clip.duration });
  }
  const includeVideoAudio = !(spec as any).skipAudio;
  if (includeVideoAudio) {
    for (const clip of visualClips) {
      if (!['video', 'nested'].includes(clip.kind) || clip.kind === 'nested') continue;
      const p = pathOf(clip.assetId); if (!p || !(await hasAudio(p, probeCache))) continue;
      const vol = Number(clip.volume ?? 1); if (vol <= 0.0001) continue;
      const t = trackById.get(clip.trackId); const speed = Math.max(0.25, Math.min(4, Number(clip.speed) || 1));
      const filters: string[] = ['asetpts=PTS-STARTPTS'];
      if (clip.reversed) filters.push('areverse');
      const at = atempoChain(speed); if (at) filters.push(at);
      filters.push(`volume=${(vol * Math.max(0, Math.min(4, Number(t?.volume ?? 1)))).toFixed(3)}`);
      for (const f of clip.audioChain || []) { const s = sanitizeChain(f, 'audio'); if (s) filters.push(s); }
      const fIn = Math.max(0, Math.min(clip.duration / 2, Number(clip.fadeIn) || 0)), fOut = Math.max(0, Math.min(clip.duration / 2, Number(clip.fadeOut) || 0));
      if (fIn > 0.02) filters.push(`afade=t=in:st=0:d=${fIn.toFixed(3)}`);
      if (fOut > 0.02) filters.push(`afade=t=out:st=${Math.max(0, clip.duration - fOut).toFixed(3)}:d=${fOut.toFixed(3)}`);
      filters.push(`atrim=duration=${clip.duration.toFixed(3)}`, 'asetpts=PTS-STARTPTS', 'aformat=sample_rates=48000:channel_layouts=stereo', `adelay=${Math.round(Math.max(0, clip.start) * 1000)}|${Math.round(Math.max(0, clip.start) * 1000)}`);
      audioInputs.push({ file: p, args: ['-ss', String(Math.max(0, clip.inPoint ?? 0)), '-t', (clip.duration * speed + 0.1).toFixed(3), '-i', p], chain: filters.join(','), start: clip.start, dur: clip.duration });
    }
  }
  const uniqueAudio = audioInputs;
  const audioOut = join(work, 'mix.m4a'); cleanup.push(audioOut);
  const hasAudioOut = uniqueAudio.length > 0 && !(spec as any).skipAudio;
  if (hasAudioOut) {
    const args: string[] = []; uniqueAudio.forEach((a) => args.push(...a.args));
    const parts = uniqueAudio.map((a, i) => `[${i}:a]${a.chain}[a${i}]`);
    parts.push(`${uniqueAudio.map((_, i) => `[a${i}]`).join('')}amix=inputs=${uniqueAudio.length}:duration=longest:normalize=0:dropout_transition=0,alimiter=limit=0.95:level=0[amix]`);
    args.push('-filter_complex', parts.join(';'), '-map', '[amix]', '-t', duration.toFixed(3), '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', audioOut);
    try { await runFFmpeg(args, { totalDuration: duration }); } catch (e: any) { throw new Error(`Audio mix failed: ${e?.message || e}`); }
  }
  progress(62);

  // ---------- 4. Final encode ----------
  const fmt = spec.format || 'mp4';
  if (fmt === 'wav' || fmt === 'mp3') {
    if (!hasAudioOut) throw new Error('There is no audio to export. Add an audio clip to an unmuted audio track, or a video clip with sound on an unmuted track.');
    const args: string[] = []; uniqueAudio.forEach((a) => args.push(...a.args));
    const parts = uniqueAudio.map((a, i) => `[${i}:a]${a.chain}[a${i}]`);
    parts.push(`${uniqueAudio.map((_, i) => `[a${i}]`).join('')}amix=inputs=${uniqueAudio.length}:duration=longest:normalize=0:dropout_transition=0,alimiter=limit=0.95:level=0,apad,atrim=duration=${duration.toFixed(3)}[amix]`);
    const enc = fmt === 'wav' ? ['-c:a', 'pcm_s16le', '-ar', '48000'] : ['-c:a', 'libmp3lame', '-b:a', spec.audioBitrate || '192k', '-ar', '48000'];
    await runFFmpeg([...args, '-filter_complex', parts.join(';'), '-map', '[amix]', ...enc, outPath], { totalDuration: duration, onProgress: (p) => progress(62 + p * 0.37) });
    progress(100);
    return { duration, width: 0, height: 0, fps, hasAudio: true };
  }
  if (fmt === 'gif') {
    await makeGif(current, { fps: Math.min(15, fps), width: Math.min(720, W), dither: 'bayer' }, outPath, (p) => progress(62 + p * 0.37));
    progress(100);
    return { duration, width: Math.min(720, W), height: Math.round(H * Math.min(720, W) / W / 2) * 2, fps: Math.min(15, fps), hasAudio: false };
  }
  const audioArgs: string[] = hasAudioOut ? ['-i', audioOut] : [];
  const audioMap = hasAudioOut ? ['-map', '[v]', '-map', '1:a', ...(fmt === 'webm' ? ['-c:a', 'libopus', '-b:a', spec.audioBitrate || '160k'] : fmt === 'mov' && (spec.encoder === 'prores_ks' || (spec as any).codec === 'prores') ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'aac', '-b:a', spec.audioBitrate || '192k'])] : ['-map', '[v]', '-an'];
  const vCodec = spec.encoder || (spec as any).codec || (fmt === 'webm' ? 'libvpx-vp9' : 'libx264');
  let vArgs: string[] = [];
  if (fmt === 'webm') vArgs = ['-c:v', vCodec === 'libvpx' ? 'libvpx' : 'libvpx-vp9', '-crf', String(Math.max(0, Math.min(63, Number(spec.crf ?? 32)))), '-b:v', vCodec === 'libvpx' ? (spec.videoBitrate || '4M') : '0', '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1', '-pix_fmt', 'yuv420p'];
  else if (vCodec === 'prores_ks' || vCodec === 'prores') vArgs = ['-c:v', 'prores_ks', '-profile:v', '3', '-pix_fmt', 'yuv422p10le', '-vendor', 'apl0'];
  else if (vCodec === 'h264_nvenc') vArgs = ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', String(Math.max(0, Math.min(51, Number(spec.crf ?? 20)))), '-b:v', spec.videoBitrate || '0', '-pix_fmt', 'yuv420p'];
  else if (vCodec === 'libx265') vArgs = ['-c:v', 'libx265', '-preset', spec.preset || 'medium', '-crf', String(Math.max(0, Math.min(51, Number(spec.crf ?? 20)))), '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p'];
  else vArgs = ['-c:v', 'libx264', '-preset', spec.preset || 'veryfast', '-crf', String(Math.max(0, Math.min(51, Number(spec.crf ?? 20)))), '-pix_fmt', 'yuv420p', ...(spec.videoBitrate ? ['-maxrate', spec.videoBitrate, '-bufsize', spec.videoBitrate] : [])];
  if (fmt === 'mp4' || fmt === 'mov') vArgs.push('-movflags', '+faststart');
  const finalArgs = ['-i', current, ...audioArgs, '-filter_complex', '[0:v]format=yuv420p[v]', ...audioMap, ...vArgs, '-r', String(fps), '-t', duration.toFixed(3), ...(fmt === 'mp4' ? ['-f', 'mp4'] : fmt === 'mov' ? ['-f', 'mov'] : ['-f', 'webm']), outPath];
  await runFFmpeg(finalArgs, { totalDuration: duration, onProgress: (p) => progress(62 + p * 0.37) });
  progress(100);
  return { duration, width: W, height: H, fps, hasAudio: hasAudioOut };
}

export async function renderVideoProject(spec: VpRenderSpec, outPath: string, onProgress: (p: number) => void = () => {}): Promise<{ duration: number; width: number; height: number; fps: number; hasAudio: boolean; format: string }> {
  const work = join(TMP_DIR, `vpjob_${uid('r')}`);
  mkdirSync(work, { recursive: true });
  try {
    const tmpOut = join(work, `output.${spec.format === 'gif' ? 'gif' : spec.format === 'wav' ? 'wav' : spec.format === 'mp3' ? 'mp3' : spec.format === 'webm' ? 'webm' : spec.format === 'mov' ? 'mov' : 'mp4'}`);
    const res = await renderInternal(spec, tmpOut, 0, onProgress);
    if (!existsSync(tmpOut)) throw new Error('The renderer did not create an output file.');
    try { const { copyFileSync } = await import('node:fs'); copyFileSync(tmpOut, outPath); } catch (e: any) { throw new Error(`Could not write the export file: ${e?.message || e}`); }
    return { ...res, format: spec.format };
  } finally {
    try { rmSync(work, { recursive: true, force: true }); } catch {}
  }
}

export async function hardwareEncoderAvailable(encoder: string): Promise<boolean> {
  if (!encoder) return false;
  const r = await runCmd(FFMPEG, ['-hide_banner', '-encoders'], 10000);
  return r.stdout.includes(encoder);
}
