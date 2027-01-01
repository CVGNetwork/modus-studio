// MODUS Video Studio Pro — effects, transitions, grading presets, templates, export presets.
import type { CSSProperties } from 'react';
import { defaultTitle, type Grade, type TitleProps, type TransitionRef, type WorkspaceId } from './types';

export type ParamDef = { key: string; label: string; min?: number; max?: number; step?: number; default: any; unit?: string; kind?: 'range' | 'color' | 'check' | 'select'; options?: string[] };
export type EffectDef = {
  id: string; label: string; category: string; description: string; audio?: boolean; params: ParamDef[];
  css?: (p: Record<string, any>) => string; ffmpeg?: (p: Record<string, any>) => string; audioFfmpeg?: (p: Record<string, any>) => string;
  overlayStyle?: (p: Record<string, any>) => CSSProperties; clipStyle?: (p: Record<string, any>) => CSSProperties; note?: string; plugin?: boolean; pluginId?: string;
};
const n = (v: any) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const f3 = (v: number) => (Math.round(v * 1000) / 1000).toFixed(3);
const R = (key: string, label: string, min: number, max: number, def: number, step = 1, unit = ''): ParamDef => ({ key, label, min, max, default: def, step, unit, kind: 'range' });
const C = (key: string, label: string, def = '#38bdf8'): ParamDef => ({ key, label, default: def, kind: 'color' });
const K = (key: string, label: string, def = true): ParamDef => ({ key, label, default: def, kind: 'check' });
const S = (key: string, label: string, def: string, options: string[]): ParamDef => ({ key, label, default: def, kind: 'select', options });

export const EFFECT_CATEGORIES = ['Color correction', 'Color grading', 'Blur', 'Sharpen', 'Distortion', 'Glitch', 'Chromatic aberration', 'VHS', 'Film grain', 'Noise', 'Glow', 'Lighting', 'Lens', 'Keying', 'Masking', 'Compositing', 'Motion', 'Stylization', 'Audio effects'];

const d = {
  exposure: { exposure: 20 },
  contrast: { contrast: 30 },
  shadows: { shadows: 30, highlights: -10, blacks: 5, whites: 0 },
  temperature: { temperature: 35 },
  tint: { tint: 30 },
  saturation: { saturation: 35 },
  vibrance: { vibrance: 40 },
  hue: { hue: 25 },
  blur: { radius: 6 },
  sharpen: { amount: 120, radius: 3 },
  distort: { k1: 18 },
  rgbsplit: { shift: 6 },
  glitch: { shift: 8, noise: 16, blend: 25 },
  vhs: { intensity: 55, chroma: 6, noise: 10, jitter: 20 },
  grain: { amount: 14, soft: 1 },
  noise: { amount: 18 },
  denoise: { strength: 6, luma: 4 },
  glow: { radius: 10, intensity: 45 },
  blooms: { intensity: 55, threshold: 60 },
  brightness: { level: 15 },
  gamma: { gamma: 1.2 },
  vignette: { amount: 55 },
  lens: { k1: 10, vignette: 30, flare: 20 },
  key: { similarity: 0.3, blend: 0.1 },
  maskRect: { x: 10, y: 10, w: 80, h: 80 },
  maskEllipse: { feather: 30 },
  wipe: { progress: 65 },
  opacity: { opacity: 85 },
  temporal: { frames: 4, strength: 50 },
  motionBlur: { radius: 8, frames: 6 },
  pixelate: { size: 12 },
  stylize: { amount: 55, saturation: 140 },
  audioGain: { gain: 3 },
  audioCut: { freq: 100 },
  audioEq: { freq: 3200, gain: 4, q: 1.2 },
  audioComp: { threshold: 0.12, ratio: 4, attack: 10, release: 180 },
  limiter: { limit: 95, attack: 5, release: 60 },
  denoiseA: { nr: 14, nf: -30 },
  reverb: { decay: 1.4, wet: 30, tone: 3600 },
  delay: { delay: 0.28, decay: 0.4 },
  mod: { rate: 1.2, depth: 50, mix: 60 },
  pitch: { semitones: 3 },
  loudness: { i: -16, tp: -1.5, lra: 11 },
  voice: { lowcut: 85, presence: 5, comp: 3.5 },
  widen: { width: 1.6 },
  crush: { bits: 8, mix: 50 },
} as const;

function curveMaster(p: Record<string, any>) {
  const shadows = n(p.shadows), highlights = n(p.highlights), blacks = n(p.blacks), whites = n(p.whites);
  const p0 = Math.max(0, Math.min(0.35, 0.0 + blacks / 600 + shadows / 2500));
  const p1 = Math.max(0.02, Math.min(0.6, 0.25 + shadows / 500 + blacks / 1400));
  const p2 = Math.max(0.4, Math.min(0.96, 0.75 + highlights / 500 + whites / 1400));
  const p3 = Math.max(0.65, Math.min(1, 1.0 + whites / 600 + highlights / 2500));
  return `curves=all='0/${f3(p0)} 0.25/${f3(p1)} 0.75/${f3(p2)} 1/${f3(p3)}'`;
}

export const EFFECTS: EffectDef[] = [
  // ---------- Color ----------
  { id: 'exposure', label: 'Exposure', category: 'Color correction', description: 'Raise or lower overall exposure in stops (approximate).', params: [R('exposure', 'Exposure', -100, 100, 20, 1, '%')], css: (p) => `brightness(${Math.max(5, 100 + n(p.exposure) * 0.65)}%)`, ffmpeg: (p) => `eq=brightness=${f3(n(p.exposure) / 220)}` },
  { id: 'contrast', label: 'Contrast', category: 'Color correction', description: 'Expand or reduce the tonal range.', params: [R('contrast', 'Contrast', -100, 100, 30, 1)], css: (p) => `contrast(${Math.max(5, 100 + n(p.contrast) * 0.8)}%)`, ffmpeg: (p) => `eq=contrast=${f3(Math.max(0.05, 1 + n(p.contrast) / 100))}` },
  { id: 'highlights_shadows', label: 'Highlights & Shadows', category: 'Color correction', description: 'Recover highlights and lift shadows with a master curve.', params: [R('highlights', 'Highlights', -100, 100, -10), R('shadows', 'Shadows', -100, 100, 30), R('whites', 'Whites', -100, 100, 0), R('blacks', 'Blacks', -100, 100, 5)], css: (p) => `brightness(${100 + n(p.shadows) * 0.25 + n(p.highlights) * 0.15}%) contrast(${100 + (n(p.highlights) - n(p.shadows)) * 0.12}%)`, ffmpeg: (p) => curveMaster(p) },
  { id: 'temperature', label: 'Temperature', category: 'Color correction', description: 'Warm or cool the white balance.', params: [R('temperature', 'Temperature', -100, 100, 35)], css: (p) => `sepia(${Math.max(0, n(p.temperature) * 0.45)}%) ${n(p.temperature) < 0 ? `hue-rotate(${Math.abs(n(p.temperature)) * 0.25}deg) saturate(105%)` : ''}`, ffmpeg: (p) => { const k = n(p.temperature) / 260; return `colorbalance=rs=${f3(k)}:bs=${f3(-k)}:rm=${f3(k)}:bm=${f3(-k)}`; } },
  { id: 'tint', label: 'Tint', category: 'Color correction', description: 'Shift the green–magenta balance.', params: [R('tint', 'Tint', -100, 100, 30)], css: (p) => `sepia(${Math.abs(n(p.tint)) * 0.2}%) hue-rotate(${n(p.tint) > 0 ? 270 : 70}deg) saturate(${100 + Math.abs(n(p.tint)) * 0.4}%)`, ffmpeg: (p) => { const k = n(p.tint) / 260; return `colorbalance=gs=${f3(k)}:bm=${f3(k)}`; } },
  { id: 'saturation', label: 'Saturation', category: 'Color correction', description: 'Adjust overall color intensity.', params: [R('saturation', 'Saturation', -100, 100, 35)], css: (p) => `saturate(${Math.max(0, 100 + n(p.saturation) * 1.2)}%)`, ffmpeg: (p) => `eq=saturation=${f3(Math.max(0, 1 + n(p.saturation) / 100))}` },
  { id: 'vibrance', label: 'Vibrance', category: 'Color correction', description: 'Boost muted colors without clipping skin tones.', params: [R('vibrance', 'Vibrance', -100, 100, 40)], css: (p) => `saturate(${Math.max(0, 100 + n(p.vibrance) * 0.8)}%)`, ffmpeg: (p) => `vibrance=intensity=${f3(Math.max(-1, Math.min(1, n(p.vibrance) / 100)))}` },
  { id: 'hue_shift', label: 'Hue Shift', category: 'Color correction', description: 'Rotate hue around the color wheel.', params: [R('hue', 'Hue', -180, 180, 25, 1, '°')], css: (p) => `hue-rotate(${n(p.hue)}deg)`, ffmpeg: (p) => `hue=h=${f3(n(p.hue))}` },
  { id: 'monochrome', label: 'Monochrome', category: 'Color grading', description: 'Classic black and white with contrast control.', params: [R('contrast', 'Contrast', -50, 100, 25)], css: (p) => `grayscale(100%) contrast(${100 + n(p.contrast) * 0.6}%)`, ffmpeg: (p) => `hue=s=0,eq=contrast=${f3(1 + n(p.contrast) / 100)}` },
  { id: 'sepia', label: 'Sepia Tone', category: 'Color grading', description: 'Warm vintage monochrome tone.', params: [R('amount', 'Amount', 0, 100, 80)], css: (p) => `sepia(${n(p.amount)}%) contrast(105%)`, ffmpeg: (p) => `hue=s=0,colorbalance=rs=${f3(n(p.amount) / 300)}:gs=${f3(n(p.amount) / 600)}:bs=${f3(-n(p.amount) / 400)}` },
  { id: 'teal_orange', label: 'Teal & Orange', category: 'Color grading', description: 'Blockbuster split-tone look with saturated warm skin.', params: [R('strength', 'Strength', 0, 100, 55), R('contrast', 'Contrast', 0, 100, 20)], css: (p) => `contrast(${100 + n(p.contrast) * 0.4}%) saturate(${100 + n(p.strength) * 0.45}%) sepia(${n(p.strength) * 0.18}%)`, ffmpeg: (p) => { const k = n(p.strength) / 300; return `colorbalance=rs=${f3(k)}:bs=${f3(-k)}:rh=${f3(k)}:bh=${f3(-k)}:gh=${f3(k / 2)},eq=contrast=${f3(1 + n(p.contrast) / 200)}:saturation=${f3(1 + n(p.strength) / 200)}`; } },
  { id: 'cold_night', label: 'Cold Night', category: 'Color grading', description: 'Cool blue grade with lifted shadows.', params: [R('strength', 'Strength', 0, 100, 50)], css: (p) => `saturate(${100 - n(p.strength) * 0.35}%) contrast(112%) hue-rotate(${n(p.strength) * 0.2}deg)`, ffmpeg: (p) => { const k = n(p.strength) / 300; return `colorbalance=rs=${f3(-k)}:bs=${f3(k)}:bm=${f3(k * 0.6)},eq=saturation=${f3(1 - n(p.strength) / 350)}:contrast=1.08`; } },
  // ---------- Blur / Sharpen ----------
  { id: 'gaussian_blur', label: 'Gaussian Blur', category: 'Blur', description: 'Smooth Gaussian blur.', params: [R('radius', 'Radius', 0, 40, 6, 0.5, 'px')], css: (p) => `blur(${n(p.radius)}px)`, ffmpeg: (p) => `gblur=sigma=${f3(Math.max(0.1, n(p.radius)))}` },
  { id: 'motion_blur', label: 'Motion Blur', category: 'Blur', description: 'Blend adjacent frames into a directional smear.', params: [R('radius', 'Strength', 0, 20, 8), R('frames', 'Frames', 2, 12, 6)], css: (p) => `blur(${n(p.radius) / 5}px) contrast(108%)`, ffmpeg: (p) => `tmix=frames=${Math.max(2, Math.round(n(p.frames)))},eq=contrast=1.05` },
  { id: 'radial_blur', label: 'Radial Blur', category: 'Blur', description: 'Dreamy edge blur with vignette falloff.', params: [R('radius', 'Radius', 0, 30, 8, 0.5), R('vignette', 'Edge falloff', 0, 30, 12)], css: (p) => `blur(${n(p.radius)}px) brightness(104%)`, ffmpeg: (p) => `gblur=sigma=${f3(Math.max(0.1, n(p.radius)))},vignette=angle=PI/${f3(3 + n(p.vignette) / 8)}` },
  { id: 'sharpen', label: 'Sharpen', category: 'Sharpen', description: 'Crisp edge sharpening.', params: [R('amount', 'Amount', 0, 300, 120), R('radius', 'Radius', 1, 10, 3)], css: (p) => `contrast(${100 + n(p.amount) * 0.12}%)`, ffmpeg: (p) => `unsharp=5:5:${f3(n(p.amount) / 100)}:5:5:0` },
  { id: 'unsharp_mask', label: 'Unsharp Mask', category: 'Sharpen', description: 'Thresholded unsharp mask for fine detail.', params: [R('amount', 'Amount', 0, 300, 130), R('radius', 'Radius', 1, 12, 4)], css: (p) => `contrast(${100 + n(p.amount) * 0.1}%) saturate(103%)`, ffmpeg: (p) => `unsharp=7:7:${f3(n(p.amount) / 100)}:7:7:0` },
  { id: 'detail_enhance', label: 'Detail Enhance', category: 'Sharpen', description: 'Micro-contrast and local detail boost.', params: [R('amount', 'Amount', 0, 100, 45)], css: (p) => `contrast(${100 + n(p.amount) * 0.25}%) saturate(106%)`, ffmpeg: (p) => `unsharp=5:5:${f3(0.4 + n(p.amount) / 85)}:3:3:0,eq=contrast=1.04` },
  // ---------- Distortion / Glitch / Chromatic ----------
  { id: 'lens_distortion', label: 'Lens Distortion', category: 'Distortion', description: 'Barrel or pincushion lens correction curve.', params: [R('k1', 'Distortion', -100, 100, 18), R('k2', 'Edge curve', -50, 50, 0)], css: (p) => `contrast(${100 + Math.abs(n(p.k1)) * 0.08}%)`, note: 'Lens distortion is applied in the FFmpeg export; preview shows the crop effect.', ffmpeg: (p) => `lenscorrection=k1=${f3(n(p.k1) / 170)}:k2=${f3(n(p.k2) / 200)}:i=1`, clipStyle: (p) => ({ transform: `scale(${1 + Math.abs(n(p.k1)) / 900})` }) },
  { id: 'pixelate', label: 'Pixelate', category: 'Distortion', description: 'Mosaic pixel blocks.', params: [R('size', 'Block size', 2, 40, 12, 1, 'px')], css: (p) => `contrast(${100 + n(p.size) * 0.5}%)`, ffmpeg: (p) => { const s = Math.max(2, Math.round(n(p.size))); return `scale=iw/${s}:ih/${s}:flags=neighbor,scale=iw*${s}:ih*${s}:flags=neighbor`; } },
  { id: 'rgb_split', label: 'RGB Split', category: 'Chromatic aberration', description: 'Offset red and blue channels for chromatic separation.', params: [R('shift', 'RGB shift', 0, 40, 6, 1, 'px')], css: () => '', ffmpeg: (p) => `rgbashift=rh=${Math.round(n(p.shift))}:bh=-${Math.round(n(p.shift))}`, note: 'Channel split is applied in the export.' },
  { id: 'chromatic_aberration', label: 'Chromatic Aberration', category: 'Chromatic aberration', description: 'Lens-style color fringing on high-contrast edges.', params: [R('shift', 'Fringe', 0, 30, 4), R('blur', 'Edge blur', 0, 10, 2)], css: (p) => `contrast(${100 + n(p.shift) * 2}%) saturate(108%)`, ffmpeg: (p) => `rgbashift=rh=${Math.round(n(p.shift))}:bh=-${Math.round(n(p.shift))},gblur=sigma=${f3(0.2 + n(p.blur) / 10)}` },
  { id: 'glitch_tears', label: 'Glitch Tears', category: 'Glitch', description: 'Digital tearing with RGB split and noise.', params: [R('shift', 'RGB shift', 0, 40, 8), R('noise', 'Noise', 0, 80, 16), R('blend', 'Frame trail', 0, 90, 25)], css: (p) => `contrast(112%) saturate(125%) hue-rotate(${Math.round(n(p.shift) * 6)}deg)`, ffmpeg: (p) => { const fr = Math.max(1, Math.round(1 + n(p.blend) / 18)); return `rgbashift=rh=${Math.round(n(p.shift))}:bh=-${Math.round(n(p.shift))},noise=alls=${Math.round(n(p.noise))}:allf=t${fr > 1 ? `,tmix=frames=${fr}` : ''}`; } },
  { id: 'datamosh', label: 'Datamosh', category: 'Glitch', description: 'Melted frame blending with blocky noise and color tearing.', params: [R('trail', 'Frame trail', 2, 12, 5), R('noise', 'Noise', 0, 60, 12), R('shift', 'RGB shift', 0, 30, 6)], css: (p) => `contrast(118%) saturate(130%) hue-rotate(${Math.round(n(p.shift) * 8)}deg)`, ffmpeg: (p) => `tmix=frames=${Math.max(2, Math.round(n(p.trail)))},noise=alls=${Math.round(n(p.noise))}:allf=t,rgbashift=rh=${Math.round(n(p.shift))}:bh=-${Math.round(n(p.shift))}` },
  { id: 'vhs', label: 'VHS Look', category: 'VHS', description: 'Soft chroma, tape noise, scanlines and warped colors.', params: [R('intensity', 'Intensity', 0, 100, 55), R('chroma', 'Chroma bleed', 0, 20, 6), R('noise', 'Tape noise', 0, 40, 10), R('jitter', 'Scanlines', 0, 100, 20)], css: (p) => `contrast(${100 + n(p.intensity) * 0.15}%) saturate(${110 + n(p.chroma) * 4}%) sepia(${n(p.intensity) * 0.12}%)`, ffmpeg: (p) => `eq=contrast=${f3(1 + n(p.intensity) / 500)}:saturation=${f3(1 + n(p.chroma) / 50)},chromashift=cbh=${Math.round(n(p.chroma))}:crh=-${Math.round(n(p.chroma))},noise=alls=${Math.round(n(p.noise))}:allf=t`, overlayStyle: (p) => ({ backgroundImage: `repeating-linear-gradient(0deg, rgba(0,0,0,${f3(n(p.jitter) / 400)}) 0px, rgba(0,0,0,${f3(n(p.jitter) / 400)}) 1px, transparent 1px, transparent 3px)` }) },
  { id: 'vhs_tracking', label: 'VHS Tracking', category: 'VHS', description: 'Wavy tape tracking error with chroma shift and smeared frames.', params: [R('jitter', 'Tracking error', 0, 100, 40), R('chroma', 'Chroma shift', 0, 25, 8), R('trail', 'Trail', 1, 6, 2)], css: (p) => `contrast(110%) saturate(120%) sepia(8%)`, ffmpeg: (p) => `chromashift=cbh=${Math.round(n(p.chroma))}:crh=-${Math.round(n(p.chroma))},noise=alls=${Math.round(6 + n(p.jitter) / 6)}:allf=t${Math.round(n(p.trail)) > 1 ? `,tmix=frames=${Math.round(n(p.trail))}` : ''}`, overlayStyle: (p) => ({ backgroundImage: `repeating-linear-gradient(90deg, rgba(255,255,255,${f3(n(p.jitter) / 800)}) 0px, transparent 2px, transparent 9px)` }) },
  // ---------- Grain / Noise / Glow ----------
  { id: 'film_grain', label: 'Film Grain', category: 'Film grain', description: 'Temporal luminance grain like scanned film.', params: [R('amount', 'Grain', 0, 60, 14), R('soft', 'Softness', 0, 10, 1, 0.5)], css: (p) => `contrast(${102 + n(p.amount) * 0.1}%)`, ffmpeg: (p) => `noise=alls=${Math.round(n(p.amount))}:allf=t`, overlayStyle: (p) => ({ backgroundImage: 'radial-gradient(rgba(255,255,255,.06) 1px, transparent 1px)', backgroundSize: '3px 3px', opacity: f3(Math.min(1, n(p.amount) / 45)) }) },
  { id: 'fine_grain', label: 'Fine Grain', category: 'Film grain', description: 'Subtle 35mm style grain.', params: [R('amount', 'Grain', 0, 30, 7)], css: (p) => `contrast(${101 + n(p.amount) * 0.08}%)`, ffmpeg: (p) => `noise=alls=${Math.round(n(p.amount))}:allf=t+u` },
  { id: 'noise_add', label: 'Add Noise', category: 'Noise', description: 'Uniform digital noise.', params: [R('amount', 'Noise', 0, 80, 18)], css: () => '', ffmpeg: (p) => `noise=alls=${Math.round(n(p.amount))}:allf=t`, note: 'Noise is applied in the FFmpeg export.' },
  { id: 'reduce_noise', label: 'Reduce Noise', category: 'Noise', description: 'Temporal and spatial denoise for flat areas.', params: [R('strength', 'Strength', 0, 20, 6, 0.5), R('luma', 'Chroma', 0, 20, 4, 0.5)], css: (p) => `blur(${n(p.strength) / 14}px)`, ffmpeg: (p) => `hqdn3d=${f3(Math.max(0.1, n(p.strength)))}:${f3(Math.max(0.1, n(p.luma)))}:${f3(Math.max(0.1, n(p.strength) * 1.5))}:${f3(Math.max(0.1, n(p.luma) * 1.5))}` },
  { id: 'denoise_strong', label: 'Denoise Strong', category: 'Noise', description: 'Aggressive cleanup for low-light footage.', params: [R('strength', 'Strength', 0, 20, 12, 0.5)], css: (p) => `blur(${n(p.strength) / 9}px)`, ffmpeg: (p) => `hqdn3d=${f3(n(p.strength))}:${f3(n(p.strength))}:${f3(n(p.strength) * 2)}:${f3(n(p.strength) * 2)},gblur=sigma=0.35` },
  { id: 'glow', label: 'Glow', category: 'Glow', description: 'Soft dreamy bloom around bright areas.', params: [R('radius', 'Radius', 0, 40, 10, 0.5), R('intensity', 'Intensity', 0, 100, 45)], css: (p) => `drop-shadow(0 0 ${n(p.radius)}px rgba(255,255,255,${f3(n(p.intensity) / 140)})) brightness(${100 + n(p.intensity) * 0.12}%)`, ffmpeg: (p) => `gblur=sigma=${f3(Math.max(0.1, n(p.radius) / 3))},eq=brightness=${f3(n(p.intensity) / 700)}:contrast=1.02:saturation=1.05` },
  { id: 'bloom', label: 'Bloom', category: 'Glow', description: 'High-key bloom for highlights.', params: [R('intensity', 'Intensity', 0, 100, 55), R('threshold', 'Threshold', 0, 100, 60)], css: (p) => `brightness(${100 + n(p.intensity) * 0.15}%) drop-shadow(0 0 ${f3(n(p.threshold) / 8)}px rgba(255,244,214,.55))`, ffmpeg: (p) => `gblur=sigma=${f3(0.6 + n(p.threshold) / 30)},eq=brightness=${f3(n(p.intensity) / 550)}:contrast=1.03` },
  // ---------- Lighting / Lens ----------
  { id: 'lighting_brightness', label: 'Brightness', category: 'Lighting', description: 'Simple luminance correction.', params: [R('level', 'Brightness', -100, 100, 15)], css: (p) => `brightness(${Math.max(5, 100 + n(p.level))}%)`, ffmpeg: (p) => `eq=brightness=${f3(n(p.level) / 250)}` },
  { id: 'gamma', label: 'Gamma', category: 'Lighting', description: 'Adjust midtone brightness without changing black or white.', params: [R('gamma', 'Gamma', 0.4, 2.5, 1.2, 0.05)], css: (p) => `brightness(${Math.round(100 * Math.pow(Math.max(0.2, n(p.gamma)), 0.55))}%)`, ffmpeg: (p) => `eq=gamma=${f3(Math.max(0.1, Math.min(4, n(p.gamma))))}` },
  { id: 'vignette', label: 'Vignette', category: 'Lighting', description: 'Darken the corners of the frame.', params: [R('amount', 'Amount', 0, 100, 55)], css: (p) => `brightness(${100 - n(p.amount) * 0.05}%)`, overlayStyle: (p) => ({ boxShadow: `inset 0 0 ${Math.round(30 + n(p.amount) * 2.2)}px ${Math.round(10 + n(p.amount) * 0.9)}px rgba(0,0,0,${f3(0.25 + n(p.amount) / 170)})` }), ffmpeg: (p) => `vignette=angle=PI/${f3(Math.max(2.6, 7.5 - n(p.amount) / 18))}` },
  { id: 'lens_flare', label: 'Lens Flare', category: 'Lens', description: 'Warm optical flare wash across the frame.', params: [R('intensity', 'Intensity', 0, 100, 40), R('warmth', 'Warmth', 0, 100, 50)], css: (p) => `brightness(${100 + n(p.intensity) * 0.12}%) sepia(${n(p.warmth) * 0.25}%)`, overlayStyle: (p) => ({ backgroundImage: `radial-gradient(circle at 78% 22%, rgba(255,214,150,${f3(n(p.intensity) / 180)}) 0%, rgba(255,140,80,${f3(n(p.intensity) / 420)}) 18%, transparent 52%)` }), ffmpeg: (p) => { const k = n(p.intensity) / 400; return `colorbalance=rs=${f3(k)}:gs=${f3(k / 2)}:bs=${f3(-k / 2)},eq=brightness=${f3(k / 2)}`; } },
  { id: 'lens_correction', label: 'Lens & Vignette', category: 'Lens', description: 'Barrel correction combined with a subtle vignette.', params: [R('k1', 'Distortion', -100, 100, 10), R('vignette', 'Vignette', 0, 100, 30)], css: (p) => `contrast(103%)`, overlayStyle: (p) => ({ boxShadow: `inset 0 0 ${Math.round(n(p.vignette) * 1.8)}px rgba(0,0,0,${f3(n(p.vignette) / 220)})` }), ffmpeg: (p) => `lenscorrection=k1=${f3(n(p.k1) / 170)}:k2=0:i=1,vignette=angle=PI/${f3(Math.max(2.8, 7 - n(p.vignette) / 22))}` },
  // ---------- Keying / Masking / Compositing ----------
  { id: 'chroma_key_green', label: 'Chroma Key (Green)', category: 'Keying', description: 'Remove a green screen and composite over lower tracks.', params: [R('similarity', 'Similarity', 0.05, 1, 0.3, 0.01), R('blend', 'Blend', 0, 0.5, 0.1, 0.01)], css: () => '', ffmpeg: (p) => `chromakey=0x00ff00:${f3(n(p.similarity))}:${f3(n(p.blend))}`, note: 'Keying is applied in the FFmpeg export. Put the clip on an overlay track (V2 or higher).' },
  { id: 'chroma_key_blue', label: 'Chroma Key (Blue)', category: 'Keying', description: 'Remove a blue screen.', params: [R('similarity', 'Similarity', 0.05, 1, 0.3, 0.01), R('blend', 'Blend', 0, 0.5, 0.1, 0.01)], css: () => '', ffmpeg: (p) => `chromakey=0x0000ff:${f3(n(p.similarity))}:${f3(n(p.blend))}`, note: 'Keying is applied in the FFmpeg export. Put the clip on an overlay track (V2 or higher).' },
  { id: 'luma_key', label: 'Luma Key', category: 'Keying', description: 'Key out dark or bright luminance areas with colorkey.', params: [R('color', 'Key color', 0, 255, 0), R('similarity', 'Similarity', 0.05, 1, 0.25, 0.01), R('blend', 'Blend', 0, 0.5, 0.08, 0.01)], css: () => '', ffmpeg: (p) => `colorkey=0x${Math.max(0, Math.min(255, Math.round(n(p.color)))).toString(16).padStart(2, '0').repeat(3)}:${f3(n(p.similarity))}:${f3(n(p.blend))}`, note: 'Applied in the FFmpeg export.' },
  { id: 'spill_suppress', label: 'Spill Suppress', category: 'Keying', description: 'Reduce green or blue color spill on keyed edges.', params: [S('channel', 'Spill color', 'green', ['green', 'blue']), R('amount', 'Amount', 0, 100, 40)], css: () => '', ffmpeg: (p) => p.channel === 'blue' ? `colorchannelmixer=bb=${f3(1 - n(p.amount) / 180)}:br=${f3(n(p.amount) / 700)}` : `colorchannelmixer=gg=${f3(1 - n(p.amount) / 180)}:gr=${f3(n(p.amount) / 700)}`, note: 'Spill suppression is applied in the FFmpeg export.' },
  { id: 'mask_rect', label: 'Rectangle Mask', category: 'Masking', description: 'Crop the layer to a rectangular region (percent of frame).', params: [R('x', 'X', 0, 90, 10, 1, '%'), R('y', 'Y', 0, 90, 10, 1, '%'), R('w', 'Width', 5, 100, 80, 1, '%'), R('h', 'Height', 5, 100, 80, 1, '%')], css: () => '', clipStyle: (p) => ({ clipPath: `inset(${n(p.y)}% ${Math.max(0, 100 - n(p.x) - n(p.w))}% ${Math.max(0, 100 - n(p.y) - n(p.h))}% ${n(p.x)}%)` }), ffmpeg: (p) => `crop=iw*${f3(n(p.w) / 100)}:ih*${f3(n(p.h) / 100)}:iw*${f3(n(p.x) / 100)}:ih*${f3(n(p.y) / 100)}` },
  { id: 'mask_ellipse', label: 'Ellipse Mask', category: 'Masking', description: 'Soft oval mask around the subject.', params: [R('feather', 'Feather', 0, 100, 30)], css: () => '', clipStyle: (p) => ({ clipPath: 'ellipse(46% 46% at 50% 50%)', maskImage: `radial-gradient(ellipse at center, #000 ${100 - n(p.feather) * 0.4}%, transparent ${100 - n(p.feather) * 0.05}%)` }), ffmpeg: (p) => `vignette=angle=PI/${f3(Math.max(2.8, 5 + n(p.feather) / 20))}`, note: 'The FFmpeg export uses a soft oval vignette mask.' },
  { id: 'mask_wipe', label: 'Linear Wipe Mask', category: 'Masking', description: 'Reveal a layer with a hard linear wipe.', params: [R('progress', 'Reveal', 0, 100, 65, 1, '%')], css: () => '', clipStyle: (p) => ({ clipPath: `inset(0 ${100 - n(p.progress)}% 0 0)` }), ffmpeg: (p) => `crop=iw*${f3(Math.max(0.01, n(p.progress) / 100))}:ih:0:0` },
  { id: 'layer_opacity', label: 'Layer Opacity', category: 'Compositing', description: 'Blend the layer over lower tracks.', params: [R('opacity', 'Opacity', 0, 100, 85, 1, '%')], css: (p) => `opacity(${n(p.opacity) / 100})`, ffmpeg: (p) => `colorchannelmixer=aa=${f3(n(p.opacity) / 100)}` },
  { id: 'screen_glow', label: 'Screen Composite', category: 'Compositing', description: 'Lifts the layer and lowers contrast for a screen-like composite.', params: [R('strength', 'Strength', 0, 100, 50), K('screen', 'Screen blend in preview', true)], css: (p) => `brightness(${100 + n(p.strength) * 0.4}%) contrast(${100 - n(p.strength) * 0.25}%)`, overlayStyle: (p) => (p.screen ? { mixBlendMode: 'screen' as any } : {}), ffmpeg: (p) => `eq=brightness=${f3(n(p.strength) / 400)}:contrast=${f3(1 - n(p.strength) / 350)},colorchannelmixer=aa=${f3(Math.max(0.3, 1 - n(p.strength) / 220))}`, note: 'Screen blend is shown in the preview; the FFmpeg export approximates it as a lifted semi-transparent composite.' },
  // ---------- Motion / Stylization ----------
  { id: 'temporal_smooth', label: 'Temporal Smooth', category: 'Motion', description: 'Blend neighboring frames to smooth noise and motion.', params: [R('frames', 'Frames', 2, 12, 4), R('strength', 'Strength', 0, 100, 50)], css: (p) => `blur(${n(p.frames) / 16}px)`, ffmpeg: (p) => `tmix=frames=${Math.max(2, Math.round(n(p.frames)))}` },
  { id: 'stabilize', label: 'Stabilize', category: 'Motion', description: 'Remove camera shake with FFmpeg deshake.', params: [R('strength', 'Edge strength', 0, 100, 40), R('smooth', 'Smoothness', 0, 100, 55)], css: () => '', ffmpeg: (p) => `deshake=rx=16:ry=16:edge=${Math.max(1, Math.round(n(p.strength) / 12))}:blocksize=8:contrast=125`, note: 'Stabilization is applied in the FFmpeg export; preview plays the original clip.' },
  { id: 'cartoon', label: 'Cartoon', category: 'Stylization', description: 'Posterized colors and bold edges.', params: [R('amount', 'Strength', 0, 100, 55), R('saturation', 'Saturation', 60, 220, 140)], css: (p) => `saturate(${n(p.saturation)}%) contrast(${100 + n(p.amount) * 0.7}%)`, ffmpeg: (p) => `gblur=sigma=0.6,eq=contrast=${f3(1 + n(p.amount) / 150)}:saturation=${f3(n(p.saturation) / 100)},unsharp=5:5:1.2:5:5:0` },
  { id: 'comic', label: 'Comic Ink', category: 'Stylization', description: 'High-contrast ink look with strong edges.', params: [R('amount', 'Strength', 0, 100, 60)], css: (p) => `contrast(${100 + n(p.amount) * 0.9}%) saturate(125%)`, ffmpeg: (p) => `unsharp=7:7:${f3(1 + n(p.amount) / 50)}:7:7:0,eq=contrast=${f3(1.2 + n(p.amount) / 250)}:saturation=1.15` },
  { id: 'noir', label: 'Film Noir', category: 'Stylization', description: 'High-contrast black and white with crushed shadows.', params: [R('contrast', 'Contrast', 0, 100, 45), R('brightness', 'Brightness', -50, 50, -5)], css: (p) => `grayscale(100%) contrast(${100 + n(p.contrast)}%) brightness(${100 + n(p.brightness)}%)`, ffmpeg: (p) => `hue=s=0,eq=contrast=${f3(1 + n(p.contrast) / 80)}:brightness=${f3(n(p.brightness) / 200)}` },
  { id: 'neon', label: 'Neon Pop', category: 'Stylization', description: 'Vivid saturated neon colors with bright edges.', params: [R('saturation', 'Saturation', 100, 260, 170), R('glow', 'Edge glow', 0, 30, 8)], css: (p) => `saturate(${n(p.saturation)}%) contrast(125%) drop-shadow(0 0 ${n(p.glow)}px #22d3ee)`, ffmpeg: (p) => `unsharp=5:5:1.3:5:5:0,eq=contrast=1.16:saturation=${f3(n(p.saturation) / 100)},gblur=sigma=${f3(n(p.glow) / 14)}` },
  { id: 'dreamy', label: 'Dreamy', category: 'Stylization', description: 'Soft focus with lifted warm highlights.', params: [R('softness', 'Softness', 0, 20, 4, 0.5, 'px'), R('glow', 'Glow', 0, 60, 18)], css: (p) => `blur(${n(p.softness)}px) brightness(${100 + n(p.glow) * 0.25}%) saturate(108%)`, ffmpeg: (p) => `gblur=sigma=${f3(n(p.softness) / 1.6)},eq=brightness=${f3(n(p.glow) / 500)}:saturation=1.08` },
  // ---------- Audio effects ----------
  { id: 'audio_gain', label: 'Gain', category: 'Audio effects', audio: true, description: 'Boost or cut level in dB.', params: [R('gain', 'Gain', -24, 24, 3, 0.5, 'dB')], audioFfmpeg: (p) => `volume=${f3(n(p.gain))}dB` },
  { id: 'audio_highpass', label: 'High-Pass Filter', category: 'Audio effects', audio: true, description: 'Remove low rumble below the cutoff.', params: [R('freq', 'Cutoff', 20, 800, 100, 1, 'Hz')], audioFfmpeg: (p) => `highpass=f=${Math.round(n(p.freq))}` },
  { id: 'audio_lowpass', label: 'Low-Pass Filter', category: 'Audio effects', audio: true, description: 'Remove high hiss above the cutoff.', params: [R('freq', 'Cutoff', 1000, 20000, 8000, 50, 'Hz')], audioFfmpeg: (p) => `lowpass=f=${Math.round(n(p.freq))}` },
  { id: 'audio_eq_presence', label: 'EQ Presence', category: 'Audio effects', audio: true, description: 'Bell EQ for clarity and presence.', params: [R('freq', 'Frequency', 800, 12000, 3200, 50, 'Hz'), R('gain', 'Gain', -18, 18, 4, 0.5, 'dB'), R('q', 'Q', 0.3, 6, 1.2, 0.1)], audioFfmpeg: (p) => `equalizer=f=${Math.round(n(p.freq))}:t=q:w=${f3(n(p.q))}:g=${f3(n(p.gain))}` },
  { id: 'audio_eq_bass', label: 'EQ Bass & Air', category: 'Audio effects', audio: true, description: 'Low-shelf style bass boost and high air.', params: [R('bass', 'Bass', -18, 18, 4, 0.5, 'dB'), R('air', 'Air', -18, 18, 2, 0.5, 'dB')], audioFfmpeg: (p) => `equalizer=f=100:t=q:w=0.9:g=${f3(n(p.bass))},equalizer=f=10000:t=q:w=0.9:g=${f3(n(p.air))}` },
  { id: 'audio_compressor', label: 'Compressor', category: 'Audio effects', audio: true, description: 'Dynamic range compression.', params: [R('threshold', 'Threshold', 0.01, 0.9, 0.12, 0.01), R('ratio', 'Ratio', 1, 20, 4, 0.5), R('attack', 'Attack', 1, 200, 10, 1, 'ms'), R('release', 'Release', 20, 1000, 180, 10, 'ms')], audioFfmpeg: (p) => `acompressor=threshold=${f3(n(p.threshold))}:ratio=${f3(n(p.ratio))}:attack=${Math.round(n(p.attack))}:release=${Math.round(n(p.release))}` },
  { id: 'audio_limiter', label: 'Limiter', category: 'Audio effects', audio: true, description: 'Prevent peaks above the ceiling.', params: [R('limit', 'Ceiling', 50, 100, 95, 1, '%'), R('attack', 'Attack', 1, 50, 5, 1, 'ms'), R('release', 'Release', 10, 500, 60, 5, 'ms')], audioFfmpeg: (p) => `alimiter=limit=${f3(n(p.limit) / 100)}:attack=${Math.round(n(p.attack))}:release=${Math.round(n(p.release))}` },
  { id: 'audio_denoise', label: 'Noise Reduction', category: 'Audio effects', audio: true, description: 'Broadband spectral denoise with optional voice noise floor.', params: [R('nr', 'Reduction', 0, 40, 14, 1, 'dB'), R('nf', 'Noise floor', -60, -10, -30, 1, 'dB')], audioFfmpeg: (p) => `afftdn=nr=${f3(n(p.nr))}:nf=${Math.round(n(p.nf))}` },
  { id: 'audio_restoration', label: 'Audio Restoration', category: 'Audio effects', audio: true, description: 'Afftdn plus non-local means for clicks, hum and hiss.', params: [R('nr', 'Reduction', 0, 40, 18, 1, 'dB'), R('smooth', 'NL-means strength', 0, 20, 8, 1)], audioFfmpeg: (p) => `highpass=f=70,afftdn=nr=${f3(n(p.nr))}:nf=-32,anlmdn=s=${f3(Math.max(0.0001, n(p.smooth) / 1000))}` },
  { id: 'audio_voice_focus', label: 'Voice Focus', category: 'Audio effects', audio: true, description: 'Broadcast voice chain: low cut, presence, compression.', params: [R('lowcut', 'Low cut', 40, 200, 85, 1, 'Hz'), R('presence', 'Presence', 0, 12, 5, 0.5, 'dB'), R('comp', 'Compression', 1, 10, 3.5, 0.5, ':1')], audioFfmpeg: (p) => `highpass=f=${Math.round(n(p.lowcut))},equalizer=f=3200:t=q:w=1.2:g=${f3(n(p.presence))},acompressor=threshold=0.12:ratio=${f3(n(p.comp))}:attack=10:release=180` },
  { id: 'audio_reverb', label: 'Reverb', category: 'Audio effects', audio: true, description: 'Echo-based hall reverb with tone shaping.', params: [R('decay', 'Decay', 0.2, 3.5, 1.4, 0.1, 's'), R('wet', 'Wet', 0, 80, 30, 1, '%'), R('tone', 'Tone', 1000, 9000, 3600, 100, 'Hz')], audioFfmpeg: (p) => `aecho=0.8:0.85:${Math.round(n(p.decay) * 500)}:${f3(0.25 + n(p.wet) / 250)},equalizer=f=${Math.round(n(p.tone))}:t=q:w=1:g=2` },
  { id: 'audio_delay', label: 'Delay', category: 'Audio effects', audio: true, description: 'Tempo-friendly slap-back delay.', params: [R('delay', 'Time', 0.05, 1.2, 0.28, 0.01, 's'), R('feedback', 'Feedback', 0.1, 0.8, 0.4, 0.05)], audioFfmpeg: (p) => `aecho=0.8:0.88:${Math.round(n(p.delay) * 1000)}:${f3(n(p.feedback))}` },
  { id: 'audio_chorus', label: 'Chorus', category: 'Audio effects', audio: true, description: 'Lush layered chorus.', params: [R('in', 'In gain', 0, 1, 0.6, 0.05), R('out', 'Out gain', 0, 1, 0.5, 0.05), R('delay', 'Delay', 40, 90, 55, 1, 'ms'), R('depth', 'Depth', 1, 8, 3, 0.5), R('speed', 'Speed', 0.1, 5, 0.6, 0.1, 'Hz')], audioFfmpeg: (p) => `chorus=0.6:0.9:${Math.round(n(p.delay))}:${f3(n(p.depth))}:0.4:0.25:${f3(n(p.speed))}:0.3:0.5` },
  { id: 'audio_flanger', label: 'Flanger', category: 'Audio effects', audio: true, description: 'Metallic jet flanger sweep.', params: [R('delay', 'Delay', 0, 30, 4, 1, 'ms'), R('depth', 'Depth', 0, 10, 3, 0.5), R('speed', 'Speed', 0.05, 5, 0.4, 0.05, 'Hz')], audioFfmpeg: (p) => `flanger=delay=${Math.round(n(p.delay))}:depth=${f3(n(p.depth))}:speed=${f3(n(p.speed))}` },
  { id: 'audio_phaser', label: 'Phaser', category: 'Audio effects', audio: true, description: 'Sweeping phase-shift effect.', params: [R('in', 'In gain', 0, 1, 0.8, 0.05), R('out', 'Out gain', 0, 1, 0.74, 0.05), R('delay', 'Delay', 1, 6, 3, 0.5, 'ms'), R('speed', 'Speed', 0.1, 4, 0.5, 0.1, 'Hz')], audioFfmpeg: (p) => `aphaser=in_gain=${f3(n(p.in))}:out_gain=${f3(n(p.out))}:delay=${f3(n(p.delay))}:speed=${f3(n(p.speed))}` },
  { id: 'audio_tremolo', label: 'Tremolo', category: 'Audio effects', audio: true, description: 'Amplitude modulation.', params: [R('rate', 'Rate', 0.5, 14, 4, 0.5, 'Hz'), R('depth', 'Depth', 0, 1, 0.6, 0.05)], audioFfmpeg: (p) => `tremolo=f=${f3(n(p.rate))}:d=${f3(n(p.depth))}` },
  { id: 'audio_vibrato', label: 'Vibrato', category: 'Audio effects', audio: true, description: 'Pitch modulation wobble.', params: [R('rate', 'Rate', 0.5, 14, 5, 0.5, 'Hz'), R('depth', 'Depth', 0, 1, 0.5, 0.05)], audioFfmpeg: (p) => `vibrato=f=${f3(n(p.rate))}:d=${f3(n(p.depth))}` },
  { id: 'audio_pitch', label: 'Pitch Shift', category: 'Audio effects', audio: true, description: 'Change pitch in semitones while keeping timing (librubberband).', params: [R('semitones', 'Semitones', -12, 12, 3, 1, 'st')], audioFfmpeg: (p) => `rubberband=pitch=${f3(Math.pow(2, n(p.semitones) / 12))}` },
  { id: 'audio_loudness', label: 'Loudness Normalize', category: 'Audio effects', audio: true, description: 'Two-pass style loudness target using FFmpeg loudnorm.', params: [R('i', 'Integrated', -30, -8, -16, 0.5, 'LUFS'), R('tp', 'True peak', -6, 0, -1.5, 0.1, 'dB'), R('lra', 'LRA', 1, 20, 11, 1)], audioFfmpeg: (p) => `loudnorm=I=${f3(n(p.i))}:TP=${f3(n(p.tp))}:LRA=${f3(n(p.lra))}` },
  { id: 'audio_exciter', label: 'Aural Exciter', category: 'Audio effects', audio: true, description: 'Adds high-frequency harmonic sparkle.', params: [R('amount', 'Amount', 0, 10, 3, 0.5)], audioFfmpeg: (p) => `crystalizer=i=${f3(Math.max(0.1, n(p.amount) / 4))}` },
  { id: 'audio_widen', label: 'Stereo Width', category: 'Audio effects', audio: true, description: 'Increase stereo separation.', params: [R('width', 'Width', 0.5, 3, 1.6, 0.1)], audioFfmpeg: (p) => `extrastereo=m=${f3(n(p.width))}` },
  { id: 'audio_crush', label: 'Bit Crusher', category: 'Audio effects', audio: true, description: 'Lo-fi distortion and sample reduction.', params: [R('bits', 'Bits', 2, 12, 7, 1), R('mix', 'Mix', 0, 100, 50, 1, '%')], audioFfmpeg: (p) => `acrusher=bits=${Math.max(1, Math.round(n(p.bits)))}:mix=${f3(n(p.mix) / 100)}` },
];

export const defaultParams = (def: EffectDef): Record<string, any> => Object.fromEntries(def.params.map((p) => [p.key, p.default]));
export const effectsForCategory = (cat: string) => EFFECTS.filter((e) => e.category === cat);

// ---------- Transitions ----------
export type TransitionDef = { id: string; label: string; xfade: string; duration: number; description: string; plugin?: boolean; pluginId?: string };
export const TRANSITIONS: TransitionDef[] = [
  { id: 'cut', label: 'Hard Cut', xfade: '', duration: 0, description: 'No transition. Instant cut.' },
  { id: 'cross_dissolve', label: 'Cross Dissolve', xfade: 'fade', duration: 0.5, description: 'Smooth opacity blend between clips.' },
  { id: 'fade_black', label: 'Dip to Black', xfade: 'fadeblack', duration: 0.6, description: 'Fade out through black, then fade in.' },
  { id: 'dissolve', label: 'Film Dissolve', xfade: 'dissolve', duration: 0.6, description: 'Noise-masked film dissolve.' },
  { id: 'wipe_left', label: 'Wipe Left', xfade: 'wipeleft', duration: 0.5, description: 'Wipe from right to left.' },
  { id: 'wipe_right', label: 'Wipe Right', xfade: 'wiperight', duration: 0.5, description: 'Wipe from left to right.' },
  { id: 'wipe_up', label: 'Wipe Up', xfade: 'wipeup', duration: 0.5, description: 'Wipe from bottom to top.' },
  { id: 'wipe_down', label: 'Wipe Down', xfade: 'wipedown', duration: 0.5, description: 'Wipe from top to bottom.' },
  { id: 'slide_left', label: 'Slide Left', xfade: 'slideleft', duration: 0.5, description: 'New clip pushes the old clip to the left.' },
  { id: 'slide_right', label: 'Slide Right', xfade: 'slideright', duration: 0.5, description: 'New clip pushes the old clip to the right.' },
  { id: 'slide_up', label: 'Slide Up', xfade: 'slideup', duration: 0.5, description: 'New clip slides up from below.' },
  { id: 'slide_down', label: 'Slide Down', xfade: 'slidedown', duration: 0.5, description: 'New clip slides down from above.' },
  { id: 'zoom_in', label: 'Zoom In', xfade: 'zoomin', duration: 0.6, description: 'Zoom through the cut.' },
  { id: 'circle_open', label: 'Circle Open', xfade: 'circleopen', duration: 0.6, description: 'Circular iris reveal.' },
  { id: 'radial', label: 'Radial Wipe', xfade: 'radial', duration: 0.6, description: 'Clock-sweep radial reveal.' },
  { id: 'smooth_left', label: 'Smooth Left', xfade: 'smoothleft', duration: 0.6, description: 'Soft sliding wipe.' },
  { id: 'smooth_right', label: 'Smooth Right', xfade: 'smoothright', duration: 0.6, description: 'Soft sliding wipe to the right.' },
  { id: 'pixelize', label: 'Pixelize', xfade: 'pixelize', duration: 0.6, description: 'Pixel blocks resolve into the new clip.' },
  { id: 'diag_tl', label: 'Diagonal Top Left', xfade: 'diagtl', duration: 0.6, description: 'Diagonal wipe from the top left.' },
  { id: 'light_leak', label: 'Light Leak Wipe', xfade: 'fade', duration: 0.7, description: 'Warm dissolve that reads like a light leak.' },
];
export const transitionById = (id?: string) => TRANSITIONS.find((t) => t.id === id) || TRANSITIONS[1];
export function transitionRef(id: string, duration?: number): TransitionRef | undefined {
  const t = transitionById(id); if (!t || t.id === 'cut') return undefined;
  return { type: t.id, xfade: t.xfade, duration: Math.max(0.1, Math.min(3, duration ?? t.duration)) };
}
export function transitionProgressStyle(type: string | undefined, p: number): CSSProperties {
  const e = Math.max(0, Math.min(1, p)); const t = type || '';
  if (!t || t === 'cut') return {};
  if (t === 'fade_black' || t === 'light_leak') return { opacity: e < 0.5 ? e * 2 : (1 - e) * 2 + 0.0001 };
  if (t.includes('wipe_left') || t === 'slide_right') return { clipPath: `inset(0 0 0 ${(1 - e) * 100}%)` };
  if (t.includes('wipe_right') || t === 'slide_left' || t.includes('smooth_left')) return { clipPath: `inset(0 ${(1 - e) * 100}% 0 0)` };
  if (t.includes('wipe_up') || t === 'slide_down') return { clipPath: `inset(${(1 - e) * 100}% 0 0 0)` };
  if (t.includes('wipe_down') || t === 'slide_up') return { clipPath: `inset(0 0 ${(1 - e) * 100}% 0)` };
  if (t === 'zoom_in') return { opacity: Math.min(1, e * 1.8), transform: `scale(${1.18 - e * 0.18})` };
  if (t === 'circle_open') return { clipPath: `circle(${e * 75}% at 50% 50%)` };
  if (t === 'radial') return { clipPath: `polygon(50% 50%, ${50 + e * 80}% 0%, 100% ${e * 50}%, 100% 100%, 0% 100%, 0% ${(1 - e) * 50}%)` };
  if (t === 'diag_tl') return { clipPath: `polygon(0 0, ${e * 100}% 0, ${e * 100}% 100%, 0 ${e * 100}%)` };
  if (t === 'pixelize') return { opacity: e, filter: `blur(${((1 - e) * 8).toFixed(1)}px)` };
  if (t === 'smooth_right') return { clipPath: `inset(0 0 0 ${(1 - e) * 100}%)` };
  return { opacity: e };
}

// ---------- Grade presets ----------
export const GRADE_PRESETS: { id: string; label: string; grade: Partial<Grade> }[] = [
  { id: 'neutral', label: 'Neutral', grade: {} },
  { id: 'cinematic', label: 'Cinematic', grade: { contrast: 22, saturation: -8, temperature: -8, shadows: 10, highlights: -12, vibrance: 14, wheelGain: [4, 2, -6], wheelLift: [-4, 0, 6] } },
  { id: 'teal_orange', label: 'Teal & Orange', grade: { contrast: 18, vibrance: 28, saturation: 6, temperature: 14, wheelGain: [10, 2, -10], wheelLift: [-8, 2, 10], wheelGamma: [2, 4, -4] } },
  { id: 'warm_film', label: 'Warm Film', grade: { temperature: 20, contrast: 12, saturation: -6, vibrance: 12, shadows: 14, blacks: 6, highlights: -8 } },
  { id: 'cold_night', label: 'Cold Night', grade: { temperature: -26, tint: -6, contrast: 16, saturation: -18, blacks: -10, shadows: -6, wheelLift: [-6, 0, 12] } },
  { id: 'noir', label: 'Noir', grade: { saturation: -100, contrast: 34, blacks: -14, highlights: 12, whites: 6 } },
  { id: 'vivid', label: 'Vivid Pop', grade: { vibrance: 34, saturation: 16, contrast: 14, whites: 8, temperature: 4 } },
  { id: 'vintage', label: 'Vintage Fade', grade: { contrast: -12, saturation: -16, temperature: 16, shadows: 26, blacks: 18, highlights: -16, wheelLift: [8, 3, -8] } },
  { id: 'dream', label: 'Dream Glow', grade: { exposure: 6, highlights: -10, shadows: 18, temperature: 8, tint: 8, vibrance: 14, saturation: -4 } },
];
export function applyGradePreset(base: Grade, preset: Partial<Grade>): Grade {
  return { ...base, ...preset, wheelLift: [...(preset.wheelLift || base.wheelLift)] as [number, number, number], wheelGamma: [...(preset.wheelGamma || base.wheelGamma)] as [number, number, number], wheelGain: [...(preset.wheelGain || base.wheelGain)] as [number, number, number], selective: { ...base.selective, ...(preset.selective || {}) }, curve: preset.curve || base.curve };
}

// ---------- Export presets ----------
export type ExportPreset = { id: string; label: string; platform: string; format: 'mp4' | 'mov' | 'webm' | 'gif' | 'wav' | 'mp3'; width: number; height: number | 'auto'; fps: number; encoder: string; crf: number; videoBitrate?: string; audioBitrate: string; note: string };
export const EXPORT_PRESETS: ExportPreset[] = [
  { id: 'youtube_1080p', label: 'YouTube 1080p', platform: 'YouTube', format: 'mp4', width: 1920, height: 1080, fps: 30, encoder: 'libx264', crf: 18, videoBitrate: '16M', audioBitrate: '192k', note: 'H.264 High, AAC 192k, faststart. Standard upload master.' },
  { id: 'youtube_4k', label: 'YouTube 4K', platform: 'YouTube', format: 'mp4', width: 3840, height: 2160, fps: 30, encoder: 'libx264', crf: 17, videoBitrate: '45M', audioBitrate: '256k', note: '4K UHD H.264 master for YouTube uploads.' },
  { id: 'youtube_1080p60', label: 'YouTube 1080p60', platform: 'YouTube', format: 'mp4', width: 1920, height: 1080, fps: 60, encoder: 'libx264', crf: 18, videoBitrate: '20M', audioBitrate: '256k', note: '60 fps master for gaming and motion content.' },
  { id: 'shorts', label: 'YouTube Shorts / Reels', platform: 'YouTube Shorts, Instagram Reels', format: 'mp4', width: 1080, height: 1920, fps: 30, encoder: 'libx264', crf: 19, videoBitrate: '12M', audioBitrate: '192k', note: '9:16 vertical 1080×1920.' },
  { id: 'tiktok', label: 'TikTok', platform: 'TikTok', format: 'mp4', width: 1080, height: 1920, fps: 30, encoder: 'libx264', crf: 20, videoBitrate: '10M', audioBitrate: '192k', note: '9:16 vertical H.264 MP4.' },
  { id: 'reels', label: 'Instagram Reels', platform: 'Instagram', format: 'mp4', width: 1080, height: 1920, fps: 30, encoder: 'libx264', crf: 19, videoBitrate: '12M', audioBitrate: '192k', note: '9:16 vertical MP4 for Reels.' },
  { id: 'facebook', label: 'Facebook Video', platform: 'Facebook', format: 'mp4', width: 1920, height: 1080, fps: 30, encoder: 'libx264', crf: 20, videoBitrate: '12M', audioBitrate: '160k', note: '16:9 H.264 MP4 for Facebook.' },
  { id: 'twitch', label: 'Twitch VOD', platform: 'Twitch', format: 'mp4', width: 1920, height: 1080, fps: 60, encoder: 'libx264', crf: 20, videoBitrate: '8M', audioBitrate: '160k', note: 'Constant-friendly 60 fps MP4 for Twitch VODs.' },
  { id: 'web_720p', label: 'Web Video 720p', platform: 'Web', format: 'mp4', width: 1280, height: 720, fps: 30, encoder: 'libx264', crf: 23, videoBitrate: '5M', audioBitrate: '128k', note: 'Lightweight web embed.' },
  { id: 'webm_vp9', label: 'WebM VP9', platform: 'Web (open)', format: 'webm', width: 1920, height: 1080, fps: 30, encoder: 'libvpx-vp9', crf: 32, audioBitrate: '160k', note: 'VP9 + Opus in WebM.' },
  { id: 'archive_prores', label: 'Archival ProRes 422 HQ', platform: 'Archive', format: 'mov', width: 1920, height: 1080, fps: 30, encoder: 'prores_ks', crf: 18, audioBitrate: 'PCM', note: 'ProRes 422 HQ, PCM stereo audio. Large file, high quality.' },
  { id: 'archive_h265', label: 'Archival H.265 10-bit', platform: 'Archive', format: 'mp4', width: 3840, height: 2160, fps: 30, encoder: 'libx265', crf: 20, videoBitrate: '30M', audioBitrate: '256k', note: 'HEVC master with smaller files than H.264 4K.' },
  { id: 'gif', label: 'Animated GIF', platform: 'Social / Web', format: 'gif', width: 720, height: 'auto', fps: 15, encoder: 'gif', crf: 20, audioBitrate: '', note: 'Palette-optimized GIF up to 720 px wide, 15 fps.' },
  { id: 'wav_master', label: 'WAV Audio Master', platform: 'Audio', format: 'wav', width: 0, height: 0, fps: 30, encoder: 'pcm', crf: 0, audioBitrate: 'PCM 48 kHz', note: '48 kHz 16-bit stereo WAV mixdown.' },
  { id: 'mp3_audio', label: 'MP3 320 kbps', platform: 'Audio', format: 'mp3', width: 0, height: 0, fps: 30, encoder: 'libmp3lame', crf: 0, audioBitrate: '320k', note: '48 kHz MP3 audio mixdown.' },
  { id: 'custom', label: 'Custom Settings', platform: 'Custom', format: 'mp4', width: 1920, height: 1080, fps: 30, encoder: 'libx264', crf: 20, videoBitrate: '12M', audioBitrate: '192k', note: 'Set format, resolution, frame rate, codec, bitrate and quality.' },
];
export const presetById = (id: string) => EXPORT_PRESETS.find((p) => p.id === id) || EXPORT_PRESETS[0];

// ---------- Title templates ----------
export const FONTS = ['Arial', 'Arial Black', 'Georgia', 'Impact', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS', 'Tahoma', 'Segoe UI', 'Inter'];
export const TITLE_TEMPLATES: { id: string; label: string; description: string; make: () => TitleProps }[] = [
  { id: 'headline', label: 'Bold Headline', description: 'Large centered headline with outline and shadow.', make: () => ({ ...defaultTitle(), text: 'BOLD HEADLINE', fontSize: 0.095, y: 0.4, outline: 4, shadow: true }) },
  { id: 'lower_third', label: 'Lower Third', description: 'Name bar in the lower-left corner.', make: () => ({ ...defaultTitle(), text: 'Alex Morgan\nVideo Editor', fontFamily: 'Arial', fontSize: 0.048, bold: true, align: 'left', x: 0.06, y: 0.76, width: 0.55, bg: '#0f172a', bgOpacity: 0.82, outline: 1, outlineColor: '#0f172a', tracking: 0.5, anim: 'slide' }) },
  { id: 'subtitle', label: 'Subtitle', description: 'White subtitle with a semi-transparent box.', make: () => ({ ...defaultTitle(), text: 'Add your subtitle here', fontFamily: 'Arial', fontSize: 0.044, y: 0.84, width: 0.82, bg: '#000000', bgOpacity: 0.62, outline: 1, shadow: false }) },
  { id: 'cinematic', label: 'Cinematic Title', description: 'Wide-tracked serif title with fade animation.', make: () => ({ ...defaultTitle(), text: 'A NEW CHAPTER', fontFamily: 'Georgia', fontSize: 0.072, bold: false, tracking: 8, y: 0.44, outline: 0, shadow: true, anim: 'fade' }) },
  { id: 'gradient_pop', label: 'Gradient Pop', description: 'Vibrant gradient text for social edits.', make: () => ({ ...defaultTitle(), text: 'GO VIRAL', fontFamily: 'Arial Black', fontSize: 0.11, color: '#fef08a', gradient: true, gradientColor: '#f43f5e', outline: 5, outlineColor: '#111827', anim: 'zoom' }) },
  { id: 'minimal', label: 'Minimal Caption', description: 'Clean small caption with no outline.', make: () => ({ ...defaultTitle(), text: 'minimal caption', fontFamily: 'Arial', fontSize: 0.04, bold: false, y: 0.86, outline: 0, shadow: false }) },
  { id: 'quote', label: 'Quote Card', description: 'Boxed quote with italic text.', make: () => ({ ...defaultTitle(), text: '“Every frame tells a story.”', fontFamily: 'Georgia', italic: true, fontSize: 0.058, y: 0.42, width: 0.72, bg: '#111827', bgOpacity: 0.78, outline: 0, anim: 'slide' }) },
  { id: 'ticker', label: 'Breaking Ticker', description: 'Bold full-width bar at the bottom.', make: () => ({ ...defaultTitle(), text: 'BREAKING  •  MODUS VIDEO STUDIO', fontFamily: 'Arial Black', fontSize: 0.04, align: 'left', x: 0.04, y: 0.9, width: 0.92, bg: '#dc2626', bgOpacity: 0.95, outline: 0, shadow: false, anim: 'slide' }) },
];

// ---------- Workspaces ----------
export const WORKSPACES: { id: WorkspaceId; label: string; short: string; hint: string; accent: string }[] = [
  { id: 'premiere', label: 'Edit Studio', short: 'Edit', hint: 'Multitrack NLE editing layout', accent: '#8b5cf6' },
  { id: 'aftereffects', label: 'Motion & VFX', short: 'Motion', hint: 'Layer animation, keyframes and graph editor', accent: '#22d3ee' },
  { id: 'mediaencoder', label: 'Media Encoder', short: 'Encode', hint: 'Export queue, presets and batch encoding', accent: '#f59e0b' },
  { id: 'audition', label: 'Audio Suite', short: 'Audio', hint: 'Waveform, spectrum, mixer and mastering', accent: '#34d399' },
  { id: 'character', label: 'Character Lab', short: 'Puppet', hint: 'Puppet rig, lip sync, triggers and takes', accent: '#f472b6' },
  { id: 'animate', label: 'Vector Animate', short: 'Animate', hint: 'Frame-by-frame, onion skin and symbols', accent: '#fb7185' },
  { id: 'plugins', label: 'Plugin Manager', short: 'Plugins', hint: 'Install, validate and manage plugins', accent: '#a3e635' },
];

export const SHORTCUTS: { keys: string; label: string }[] = [
  { keys: 'Space', label: 'Play / pause' }, { keys: 'S', label: 'Split clip at playhead' }, { keys: 'Delete / Backspace', label: 'Delete selected clips' },
  { keys: 'Ctrl + Z', label: 'Undo' }, { keys: 'Ctrl + Shift + Z / Ctrl + Y', label: 'Redo' }, { keys: 'Ctrl + S', label: 'Save project' },
  { keys: 'Ctrl + D', label: 'Duplicate selected clip' }, { keys: 'Ctrl + G', label: 'Group selected clips' }, { keys: 'Ctrl + Shift + G', label: 'Ungroup' },
  { keys: 'M', label: 'Add marker at playhead' }, { keys: '← / →', label: 'Step one frame' }, { keys: 'Home / End', label: 'Go to start / end' },
  { keys: 'I / O', label: 'Set in / out point in playhead range' }, { keys: '+ / -', label: 'Zoom timeline in / out' }, { keys: '1–9 (Character Lab)', label: 'Fire expression trigger' },
];
export const DEFAULT_CHARACTER = () => ({
  id: 'char_' + Math.random().toString(36).slice(2, 8), name: 'MODUS Mascot', skin: '#f2c49b', hair: '#3b2416', hairStyle: 'short' as const, shirt: '#7c3aed', bg: '#101827', eyeColor: '#1f2937',
  headScale: 1, eyeGap: 1, mouthScale: 1, accessory: 'headphones' as const,
  triggers: [
    { id: 't1', key: '1', label: 'Happy', expression: 'happy' as const, motion: 'bounce' }, { id: 't2', key: '2', label: 'Surprised', expression: 'surprised' as const, motion: 'jump' },
    { id: 't3', key: '3', label: 'Angry', expression: 'angry' as const, motion: 'shake' }, { id: 't4', key: '4', label: 'Sad', expression: 'sad' as const, motion: 'droop' },
    { id: 't5', key: '5', label: 'Wink', expression: 'wink' as const, motion: 'tilt' }, { id: 't6', key: '6', label: 'Wow', expression: 'wow' as const, motion: 'pop' },
    { id: 't7', key: '7', label: 'Squint', expression: 'squint' as const, motion: 'nod' }, { id: 't8', key: '8', label: 'Neutral', expression: 'neutral' as const, motion: 'idle' },
  ],
});
export const DEFAULT_SYMBOLS = [
  { id: 'sym_star', name: 'Star', kind: 'shape' as const, content: 'star', color: '#fbbf24' }, { id: 'sym_heart', name: 'Heart', kind: 'shape' as const, content: 'heart', color: '#fb7185' },
  { id: 'sym_bolt', name: 'Lightning', kind: 'shape' as const, content: 'bolt', color: '#facc15' }, { id: 'sym_circle', name: 'Circle', kind: 'shape' as const, content: 'circle', color: '#38bdf8' },
  { id: 'sym_tri', name: 'Triangle', kind: 'shape' as const, content: 'triangle', color: '#34d399' }, { id: 'sym_arrow', name: 'Arrow', kind: 'shape' as const, content: 'arrow', color: '#c084fc' },
];
