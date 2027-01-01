// MODUS Video Studio Pro — shared timeline engine, grading compiler, render-spec builder, persistence.
import { EFFECTS, GRADE_PRESETS, applyGradePreset, transitionById, type EffectDef } from './catalog';
import {
  defaultShape, defaultTitle, emptyGrade, type Clip, type EffectInstance, type ExportSettings, type Grade, type Keyframe, type MediaRef, type Precomp, type Track, type VpProject,
} from './types';

export const uid = (p = 'id_') => `${p}${Math.random().toString(36).slice(2, 9)}`;
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const r3 = (v: number) => Math.max(0, Math.round(v * 1000) / 1000);
export const fmtTc = (t: number, fps = 30) => {
  const s = Math.max(0, t); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60); const f = Math.min(Math.max(0, Math.round(fps) - 1), Math.floor((s - Math.floor(s)) * fps + 1e-6));
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}:${String(f).padStart(2, '0')}`;
};
export const fmtDur = (t: number) => { const s = Math.max(0, t); return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`; };
export const snapTime = (t: number, fps: number) => Math.round(t * fps) / fps;

const TRACK_COLORS = ['#8b5cf6', '#22d3ee', '#f472b6', '#34d399', '#f59e0b', '#fb7185', '#60a5fa'];

export function newProject(name = 'Untitled Sequence'): VpProject {
  const now = new Date().toISOString();
  return {
    schema: 'modus.videopro/1', localId: uid('vp_'), modusProjectId: null, name, width: 1920, height: 1080, fps: 30,
    tracks: [
      { id: 'V1', name: 'V1', kind: 'video', color: '#8b5cf6', locked: false, hidden: false, muted: false, solo: false, height: 74, order: 1, volume: 1 },
      { id: 'V2', name: 'V2', kind: 'video', color: '#22d3ee', locked: false, hidden: false, muted: false, solo: false, height: 64, order: 2, volume: 1 },
      { id: 'A1', name: 'A1', kind: 'audio', color: '#34d399', locked: false, hidden: false, muted: false, solo: false, height: 56, order: 1, volume: 1 },
      { id: 'A2', name: 'A2', kind: 'audio', color: '#f59e0b', locked: false, hidden: false, muted: false, solo: false, height: 56, order: 2, volume: 1 },
    ],
    clips: [], markers: [], captions: [], precomps: [], media: [], characters: [], takes: [], luts: {}, multicam: { angles: [] },
    animate: { frames: [], fps: 12, onionSkin: true, onionPrev: 1, onionNext: 1, currentFrame: 0, symbols: [], width: 960, height: 540 },
    createdAt: now, updatedAt: now,
  };
}

export function mediaFromAsset(a: any): MediaRef | null {
  const kind = a.kind === 'video' ? 'video' : a.kind === 'audio' ? 'audio' : a.kind === 'gif' ? 'gif' : (a.kind === 'image' ? 'image' : null);
  if (!kind) return null;
  const meta = a.meta && typeof a.meta === 'object' ? a.meta : {};
  return {
    assetId: a.id, name: a.name || 'Media', kind, duration: Number(meta.duration || (kind === 'image' ? 5 : 5)), width: Number(meta.width || 0) || undefined, height: Number(meta.height || 0) || undefined,
    hasAudio: Boolean(meta.hasAudio ?? (kind === 'video' || kind === 'audio')), mime: a.mime, ext: a.ext, tags: Array.isArray(a.tags) ? a.tags : [], favorite: Boolean(meta.favorite), fileUrl: a.fileUrl || `/api/assets/${a.id}/file`, thumbUrl: a.thumbUrl || `/api/assets/${a.id}/thumb`, missing: false,
  };
}

export function projectDuration(p: VpProject): number {
  let end = 0;
  for (const c of p.clips) end = Math.max(end, c.start + c.duration);
  for (const c of p.captions) end = Math.max(end, c.end);
  for (const m of p.markers) end = Math.max(end, m.time);
  return Math.max(8, r3(end + 0.5));
}
export function clipEnd(c: Clip) { return c.start + c.duration; }
export function getMedia(p: VpProject, assetId?: string) { return assetId ? p.media.find((m) => m.assetId === assetId) : undefined; }
export function getTrack(p: VpProject, id: string) { return p.tracks.find((t) => t.id === id); }
export function getClip(p: VpProject, id?: string | null) { return id ? p.clips.find((c) => c.id === id) : undefined; }
export function videoTracksTopDown(p: VpProject) { return p.tracks.filter((t) => t.kind === 'video').sort((a, b) => b.order - a.order); }
export function audioTracks(p: VpProject) { return p.tracks.filter((t) => t.kind === 'audio').sort((a, b) => a.order - b.order); }

export function makeClip(kind: Clip['kind'], trackId: string, opts: Partial<Clip> = {}): Clip {
  return {
    id: uid('clip_'), trackId, kind, name: opts.name || (kind === 'title' ? 'Title' : kind === 'shape' ? 'Shape' : 'Clip'), start: 0, duration: 4, inPoint: 0, speed: 1, reversed: false,
    volume: kind === 'audio' || kind === 'video' ? 1 : 0, opacity: 1, scale: 100, x: 0, y: 0, rotation: 0, fadeIn: 0, fadeOut: 0,
    effects: [], audioEffects: [], grade: emptyGrade(), keyframes: {}, ...opts,
  };
}

export function addMedia(p: VpProject, media: MediaRef): VpProject {
  if (p.media.some((m) => m.assetId === media.assetId)) return { ...p, media: p.media.map((m) => m.assetId === media.assetId ? { ...m, ...media } : m) };
  return { ...p, media: [...p.media, media], updatedAt: new Date().toISOString() };
}
export function replaceMedia(p: VpProject, assetId: string, patch: Partial<MediaRef>): VpProject {
  return { ...p, media: p.media.map((m) => m.assetId === assetId ? { ...m, ...patch } : m), updatedAt: new Date().toISOString() };
}

function fitsOnTrack(p: VpProject, trackId: string, start: number, duration: number, ignoreId?: string): boolean {
  return !p.clips.some((c) => c.trackId === trackId && c.id !== ignoreId && c.start < start + duration - 0.02 && c.start + c.duration > start + 0.02);
}
export function pickTrackFor(p: VpProject, kind: 'video' | 'audio', start: number, duration: number, prefer?: string): string | null {
  if (prefer) { const t = getTrack(p, prefer); if (t && t.kind === kind && !t.locked) return t.id; }
  const list = p.tracks.filter((t) => t.kind === kind && !t.locked).sort((a, b) => a.order - b.order);
  for (const t of list) if (fitsOnTrack(p, t.id, start, duration)) return t.id;
  return null;
}
export function addTrack(p: VpProject, kind: 'video' | 'audio', name?: string): { project: VpProject; trackId: string } {
  const list = p.tracks.filter((t) => t.kind === kind); const n = list.length + 1; let id = `${kind === 'video' ? 'V' : 'A'}${n}`; while (p.tracks.some((t) => t.id === id)) id = `${id}_${Math.floor(Math.random() * 90 + 10)}`;
  const order = Math.max(0, ...list.map((t) => t.order)) + 1;
  const track: Track = { id, name: name || id, kind, color: TRACK_COLORS[(n - 1) % TRACK_COLORS.length], locked: false, hidden: false, muted: false, solo: false, height: kind === 'video' ? 68 : 56, order, volume: 1 };
  return { project: { ...p, tracks: [...p.tracks, track], updatedAt: new Date().toISOString() }, trackId: id };
}

export function addClipToTimeline(p: VpProject, media: MediaRef, opts: { trackId?: string; start?: number; duration?: number } = {}): { project: VpProject; clip: Clip; error?: string } {
  const isAudio = media.kind === 'audio'; const kind: Clip['kind'] = isAudio ? 'audio' : media.kind === 'image' ? 'image' : media.kind === 'gif' ? 'image' : 'video';
  const start = Math.max(0, r3(opts.start ?? 0));
  const srcDur = Math.max(0.2, Number(media.duration) || 5);
  const duration = r3(Math.max(0.2, Math.min(opts.duration ?? (kind === 'image' && media.kind !== 'gif' ? 5 : srcDur), kind === 'video' || isAudio ? srcDur : 3600)));
  let trackId = pickTrackFor(p, isAudio ? 'audio' : 'video', start, duration, opts.trackId);
  let next = p;
  if (!trackId) { const added = addTrack(next, isAudio ? 'audio' : 'video'); next = added.project; trackId = added.trackId; }
  const clip = makeClip(kind, trackId, { assetId: media.assetId, assetKind: media.kind, name: media.name, start, duration, inPoint: 0, volume: isAudio || kind === 'video' ? 1 : 0, scale: 100, opacity: 1 });
  return { project: { ...next, clips: [...next.clips, clip], updatedAt: new Date().toISOString() }, clip };
}

export function addTitleClip(p: VpProject, start: number, template?: Partial<Clip['title']>): { project: VpProject; clip: Clip } {
  const trackId = pickTrackFor(p, 'video', start, 4) || addTrack(p, 'video').trackId;
  if (!getTrack(p, trackId)) p = addTrack(p, 'video').project;
  const title = { ...defaultTitle(), ...(template || {}) };
  const clip = makeClip('title', trackId, { name: title.text.split('\n')[0].slice(0, 26) || 'Title', start: r3(start), duration: 4, fadeIn: 0.3, fadeOut: 0.3, title });
  return { project: { ...p, clips: [...p.clips, clip], updatedAt: new Date().toISOString() }, clip };
}
export function addShapeClip(p: VpProject, start: number, shape?: Partial<Clip['shape']>): { project: VpProject; clip: Clip } {
  const trackId = pickTrackFor(p, 'video', start, 4) || addTrack(p, 'video').trackId;
  const clip = makeClip('shape', trackId, { name: 'Shape Layer', start: r3(start), duration: 4, scale: 100, opacity: 1, shape: { ...defaultShape(), ...(shape || {}) } });
  return { project: { ...p, clips: [...p.clips, clip], updatedAt: new Date().toISOString() }, clip };
}

function shiftKeyframes(kfs: Record<string, Keyframe[]>, delta: number): Record<string, Keyframe[]> {
  const out: Record<string, Keyframe[]> = {};
  for (const [k, list] of Object.entries(kfs || {})) { const moved = (list || []).map((kf) => ({ t: r3(kf.t - delta), v: kf.v })).filter((kf) => kf.t >= -0.001); if (moved.length) out[k] = moved; }
  return out;
}

export function splitClip(p: VpProject, clipId: string, time: number): { project: VpProject; rightId?: string; error?: string } {
  const c = getClip(p, clipId); if (!c) return { project: p, error: 'Clip not found.' };
  const t = r3(time); if (t <= c.start + 0.05 || t >= c.start + c.duration - 0.05) return { project: p, error: 'Move the playhead inside the clip to split it.' };
  const off = t - c.start;
  const isMotion = c.kind === 'video' || c.kind === 'audio' || c.kind === 'nested';
  const right = makeClip(c.kind, c.trackId, {
    ...c, id: uid('clip_'), start: t, duration: r3(c.duration - off), inPoint: r3(c.inPoint + (isMotion ? off * c.speed : 0)),
    fadeIn: 0, effects: c.effects.map((e) => ({ ...e, uid: uid('fx_'), params: { ...e.params } })), audioEffects: c.audioEffects.map((e) => ({ ...e, uid: uid('fx_'), params: { ...e.params } })),
    grade: { ...c.grade }, keyframes: shiftKeyframes(c.keyframes, off), transitionIn: undefined, linkedId: undefined, groupId: undefined, parentId: undefined,
    title: c.title ? { ...c.title } : undefined, shape: c.shape ? { ...c.shape } : undefined,
  });
  const left: Clip = { ...c, duration: off, fadeOut: 0, keyframes: Object.fromEntries(Object.entries(c.keyframes || {}).map(([k, list]) => [k, (list || []).filter((kf) => kf.t <= off + 0.001)])) };
  return { project: { ...p, clips: [...p.clips.map((x) => x.id === clipId ? left : x), right], updatedAt: new Date().toISOString() }, rightId: right.id };
}

export function deleteClips(p: VpProject, ids: string[], ripple = false): VpProject {
  const set = new Set(ids); const removed = p.clips.filter((c) => set.has(c.id)); if (!removed.length) return p;
  let clips = p.clips.filter((c) => !set.has(c.id));
  if (ripple) {
    // Ripple delete: close each affected track at the earliest removed clip on that track.
    const byTrack = new Map<string, Clip[]>();
    for (const c of removed) { if (!byTrack.has(c.trackId)) byTrack.set(c.trackId, []); byTrack.get(c.trackId)!.push(c); }
    for (const [trackId, list] of byTrack) {
      const first = list.sort((a, b) => a.start - b.start)[0]; const shift = list.reduce((s, c) => s + c.duration, 0); const cutStart = first.start, cutEnd = Math.max(...list.map(clipEnd));
      clips = clips.map((c) => c.trackId === trackId && c.start >= cutEnd - 0.02 ? { ...c, start: r3(c.start - shift) } : c);
      void cutStart;
    }
  }
  return { ...p, clips, updatedAt: new Date().toISOString() };
}

export function duplicateClip(p: VpProject, clipId: string): { project: VpProject; clip?: Clip; error?: string } {
  const c = getClip(p, clipId); if (!c) return { project: p, error: 'Clip not found.' };
  const start = r3(c.start + c.duration);
  const trackId = pickTrackFor(p, c.kind === 'audio' ? 'audio' : 'video', start, c.duration, c.trackId) || c.trackId;
  const copy: Clip = { ...JSON.parse(JSON.stringify(c)), id: uid('clip_'), start, trackId, linkedId: undefined, groupId: undefined };
  copy.effects = (copy.effects || []).map((e) => ({ ...e, uid: uid('fx_') })); copy.audioEffects = (copy.audioEffects || []).map((e) => ({ ...e, uid: uid('fx_') }));
  return { project: { ...p, clips: [...p.clips, copy], updatedAt: new Date().toISOString() }, clip: copy };
}

export function linkedIds(p: VpProject, clip: Clip): string[] {
  const ids = new Set<string>([clip.id]);
  if (clip.linkedId) p.clips.forEach((c) => { if (c.linkedId === clip.linkedId) ids.add(c.id); });
  if (clip.groupId) p.clips.forEach((c) => { if (c.groupId === clip.groupId) ids.add(c.id); });
  return [...ids];
}
export function groupClips(p: VpProject, ids: string[]): VpProject {
  if (ids.length < 2) return p; const g = uid('grp_');
  return { ...p, clips: p.clips.map((c) => ids.includes(c.id) ? { ...c, groupId: g } : c), updatedAt: new Date().toISOString() };
}
export function ungroupClips(p: VpProject, ids: string[]): VpProject {
  return { ...p, clips: p.clips.map((c) => ids.includes(c.id) ? { ...c, groupId: undefined } : c), updatedAt: new Date().toISOString() };
}
export function linkClips(p: VpProject, ids: string[]): VpProject {
  if (ids.length < 2) return p; const l = uid('lnk_');
  return { ...p, clips: p.clips.map((c) => ids.includes(c.id) ? { ...c, linkedId: l } : c), updatedAt: new Date().toISOString() };
}

/** Move a clip (and linked/group clips) in time and between compatible tracks, with snapping. */
export function moveClip(p: VpProject, clipId: string, desiredStart: number, desiredTrackId?: string, snapPoints: number[] = [], snapThreshold = 0.08): { project: VpProject; start: number; snappedTo?: number } {
  const clip = getClip(p, clipId); if (!clip) return { project: p, start: 0 };
  const ids = linkedIds(p, clip); const members = p.clips.filter((c) => ids.includes(c.id));
  const moving = members.find((c) => c.id === clip.id)!;
  const minStart = Math.min(...members.map((c) => c.start));
  let start = Math.max(0, r3(desiredStart)); let snappedTo: number | undefined;
  for (const pt of [0, ...snapPoints]) {
    if (Math.abs(start - pt) <= snapThreshold) { start = r3(Math.max(0, pt)); snappedTo = pt; break; }
    const end = start + moving.duration;
    if (Math.abs(end - pt) <= snapThreshold) { start = r3(Math.max(0, pt - moving.duration)); snappedTo = pt; break; }
  }
  const delta = start - moving.start;
  // Track change applies to the main clip only; linked clips stay on their tracks.
  let newTrackId = moving.trackId;
  if (desiredTrackId && desiredTrackId !== moving.trackId) {
    const t = getTrack(p, desiredTrackId); const targetKind = moving.kind === 'audio' ? 'audio' : 'video';
    if (t && t.kind === targetKind && !t.locked) {
      const overlap = p.clips.some((c) => c.trackId === desiredTrackId && c.id !== clip.id && !ids.includes(c.id) && c.start < start + moving.duration - 0.02 && c.start + c.duration > start + 0.02);
      if (!overlap) newTrackId = desiredTrackId;
    }
  }
  const nextClips = p.clips.map((c) => {
    if (c.id === moving.id) return { ...c, start: r3(Math.max(0, c.start + delta)), trackId: newTrackId };
    if (ids.includes(c.id)) return { ...c, start: r3(Math.max(0, c.start + delta)) };
    return c;
  });
  if (delta === 0 && newTrackId === moving.trackId) return { project: p, start: moving.start, snappedTo };
  return { project: { ...p, clips: nextClips, updatedAt: new Date().toISOString() }, start: moving.start + delta, snappedTo };
}

export function trimClip(p: VpProject, clipId: string, edge: 'left' | 'right', time: number, snapPoints: number[] = [], snapThreshold = 0.08): VpProject {
  const c = getClip(p, clipId); if (!c) return p; const track = getTrack(p, c.trackId); if (track?.locked) return p;
  let t = r3(time);
  for (const pt of snapPoints) if (Math.abs(t - pt) <= snapThreshold) { t = r3(pt); break; }
  const media = getMedia(p, c.assetId);
  if (edge === 'left') {
    const maxStart = c.start + c.duration - 0.1; const minStart = Math.max(0, c.start - c.inPoint / Math.max(0.01, c.speed));
    const ns = clamp(t, c.kind === 'title' || c.kind === 'shape' || c.kind === 'image' || c.kind === 'nested' ? 0 : minStart, maxStart);
    const delta = ns - c.start;
    return { ...p, clips: p.clips.map((x) => x.id === clipId ? { ...x, start: r3(ns), duration: r3(x.duration - delta), inPoint: r3(Math.max(0, x.inPoint + delta * x.speed)) } : x), updatedAt: new Date().toISOString() };
  }
  const srcMax = c.kind === 'video' || c.kind === 'audio' ? Math.max(0.1, ((media?.duration || c.inPoint + c.duration * c.speed) - c.inPoint) / Math.max(0.01, c.speed)) : 3600;
  const nd = clamp(t - c.start, 0.1, srcMax);
  return { ...p, clips: p.clips.map((x) => x.id === clipId ? { ...x, duration: r3(nd) } : x), updatedAt: new Date().toISOString() };
}

export function slipClip(p: VpProject, clipId: string, delta: number): VpProject {
  const c = getClip(p, clipId); if (!c || !(c.kind === 'video' || c.kind === 'audio')) return p; const media = getMedia(p, c.assetId); const srcDur = media?.duration || 0;
  const maxIn = Math.max(0, srcDur - c.duration * c.speed); const ni = clamp(c.inPoint + delta * c.speed, 0, maxIn);
  return { ...p, clips: p.clips.map((x) => x.id === clipId ? { ...x, inPoint: r3(ni) } : x), updatedAt: new Date().toISOString() };
}
export function slideClip(p: VpProject, clipId: string, delta: number): VpProject {
  const c = getClip(p, clipId); if (!c) return p;
  const others = p.clips.filter((x) => x.trackId === c.trackId && x.id !== clipId).sort((a, b) => a.start - b.start);
  const prev = others.filter((x) => clipEnd(x) <= c.start + 0.03).sort((a, b) => clipEnd(b) - clipEnd(a))[0];
  const next = others.filter((x) => x.start >= clipEnd(c) - 0.03).sort((a, b) => a.start - b.start)[0];
  const d = r3(delta);
  if (prev && next) {
    if (c.start + d < prev.start + 0.1 || next.start + d < c.start + 0.1 + d) return p;
    return { ...p, clips: p.clips.map((x) => x.id === c.id ? { ...x, start: r3(x.start + d) } : x.id === prev.id ? { ...x, duration: r3(x.duration + d) } : x.id === next.id ? { ...x, start: r3(x.start + d), duration: r3(x.duration - d), inPoint: r3(x.inPoint + d * x.speed) } : x), updatedAt: new Date().toISOString() };
  }
  return { ...p, clips: p.clips.map((x) => x.id === c.id ? { ...x, start: r3(Math.max(0, x.start + d)) } : x), updatedAt: new Date().toISOString() };
}
export function rollEdit(p: VpProject, clipId: string, delta: number): VpProject {
  const c = getClip(p, clipId); if (!c) return p; const media = getMedia(p, c.assetId);
  const next = p.clips.filter((x) => x.trackId === c.trackId && x.id !== c.id && Math.abs(x.start - clipEnd(c)) <= 0.06).sort((a, b) => a.start - b.start)[0];
  if (!next) return p; const d = r3(delta);
  const maxPrev = c.kind === 'video' || c.kind === 'audio' ? ((media?.duration || c.inPoint + c.duration * c.speed) - c.inPoint) / c.speed - c.duration : 3600;
  const nd = clamp(d, Math.max(-c.duration + 0.1, -next.duration + 0.1), Math.max(0, maxPrev));
  if (Math.abs(nd) < 0.001) return p;
  return { ...p, clips: p.clips.map((x) => x.id === c.id ? { ...x, duration: r3(x.duration + nd) } : x.id === next.id ? { ...x, start: r3(x.start + nd), duration: r3(x.duration - nd), inPoint: r3(Math.max(0, x.inPoint + nd * x.speed)) } : x), updatedAt: new Date().toISOString() };
}

export function createPrecomp(p: VpProject, clipIds: string[], name?: string): { project: VpProject; precompId?: string; error?: string } {
  const selected = p.clips.filter((c) => clipIds.includes(c.id) && ['video', 'image', 'title', 'shape', 'nested'].includes(c.kind));
  if (!selected.length) return { project: p, error: 'Select video, image, title, shape or nested clips to nest.' };
  const minStart = Math.min(...selected.map((c) => c.start)); const maxEnd = Math.max(...selected.map(clipEnd)); const dur = r3(maxEnd - minStart);
  const usedTrackIds = [...new Set(selected.map((c) => c.trackId))];
  const tracks = usedTrackIds.map((id, i) => { const t = getTrack(p, id); return t ? { ...t, id: `P_${id}`, order: i + 1 } : { id: `P_${id}`, name: id, kind: 'video' as const, color: '#8b5cf6', locked: false, hidden: false, muted: false, solo: false, height: 64, order: i + 1, volume: 1 }; });
  const mapTrack = new Map(usedTrackIds.map((id, i) => [id, `P_${id}`]));
  const compClips = selected.map((c) => ({ ...JSON.parse(JSON.stringify(c)), id: uid('clip_'), trackId: mapTrack.get(c.trackId)!, start: r3(c.start - minStart), linkedId: undefined }));
  const comp: Precomp = { id: uid('comp_'), name: name || `Nested Sequence ${p.precomps.length + 1}`, duration: dur, tracks, clips: compClips };
  const baseTrack = usedTrackIds.map((id) => getTrack(p, id)).find((t) => t?.kind === 'video')?.id || pickTrackFor(p, 'video', minStart, dur) || p.tracks.find((t) => t.kind === 'video')!.id;
  const nested = makeClip('nested', baseTrack, { name: comp.name, start: minStart, duration: dur, inPoint: 0, volume: 0, precompId: comp.id, scale: 100, opacity: 1 });
  const rest = p.clips.filter((c) => !clipIds.includes(c.id));
  return { project: { ...p, precomps: [...p.precomps, comp], clips: [...rest, nested], updatedAt: new Date().toISOString() }, precompId: comp.id };
}

export function addMarker(p: VpProject, time: number, label?: string): VpProject {
  const m = { id: uid('mk_'), time: r3(time), label: label || `Marker ${p.markers.length + 1}`, color: ['#f59e0b', '#22d3ee', '#f472b6', '#34d399'][p.markers.length % 4], note: '' };
  return { ...p, markers: [...p.markers, m].sort((a, b) => a.time - b.time), updatedAt: new Date().toISOString() };
}

// ---------- Keyframes ----------
export function evalKeyframes(list: Keyframe[] | undefined, t: number, fallback: number): number {
  if (!list || !list.length) return fallback;
  const sorted = [...list].sort((a, b) => a.t - b.t);
  if (t <= sorted[0].t) return sorted[0].v;
  if (t >= sorted[sorted.length - 1].t) return sorted[sorted.length - 1].v;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i], b = sorted[i + 1]; if (t >= a.t && t <= b.t) { const u = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t); return a.v + (b.v - a.v) * u; }
  }
  return fallback;
}
export function setKeyframe(p: VpProject, clipId: string, prop: string, t: number, v: number): VpProject {
  return { ...p, clips: p.clips.map((c) => {
    if (c.id !== clipId) return c; const list = [...(c.keyframes[prop] || [])].filter((k) => Math.abs(k.t - t) > 0.02); list.push({ t: r3(t), v }); list.sort((a, b) => a.t - b.t);
    return { ...c, keyframes: { ...c.keyframes, [prop]: list } };
  }), updatedAt: new Date().toISOString() };
}
export function removeKeyframe(p: VpProject, clipId: string, prop: string, t: number): VpProject {
  return { ...p, clips: p.clips.map((c) => { if (c.id !== clipId) return c; const list = (c.keyframes[prop] || []).filter((k) => Math.abs(k.t - t) > 0.03); const kf = { ...c.keyframes }; if (list.length) kf[prop] = list; else delete kf[prop]; return { ...c, keyframes: kf }; }), updatedAt: new Date().toISOString() };
}

// ---------- Grading ----------
export function gradeCss(g: Grade): string {
  const parts: string[] = [];
  const bright = 100 + g.exposure * 0.45 + g.shadows * 0.12 + g.highlights * 0.08 + g.blacks * 0.02;
  const ctr = 100 + g.contrast * 0.8 + (g.highlights - g.shadows) * 0.08 + g.whites * 0.04;
  if (Math.abs(bright - 100) > 0.3) parts.push(`brightness(${clamp(bright, 5, 260).toFixed(1)}%)`);
  if (Math.abs(ctr - 100) > 0.3) parts.push(`contrast(${clamp(ctr, 5, 300).toFixed(1)}%)`);
  const sat = 100 + g.saturation + g.vibrance * 0.5 + g.hslSat;
  if (Math.abs(sat - 100) > 0.3) parts.push(`saturate(${clamp(sat, 0, 320).toFixed(1)}%)`);
  if (g.temperature > 0) parts.push(`sepia(${(g.temperature * 0.32).toFixed(1)}%)`);
  else if (g.temperature < 0) parts.push(`hue-rotate(${(g.temperature * 0.12).toFixed(1)}deg)`);
  if (Math.abs(g.hslHue) > 0.3) parts.push(`hue-rotate(${g.hslHue.toFixed(1)}deg)`);
  if (g.saturation <= -99) parts.push('grayscale(100%)');
  return parts.join(' ');
}

export function gradeChain(g: Grade): string[] {
  const out: string[] = [];
  const contrast = clamp(1 + g.contrast / 100, 0.05, 3);
  const sat = clamp(1 + g.saturation / 100 + g.vibrance / 180, 0, 3);
  const bright = clamp((g.exposure * 0.45 + g.shadows * 0.12 + g.highlights * 0.08) / 260, -0.6, 0.6);
  const gamma = clamp(1 - g.shadows / 420 + g.highlights / 520 - g.blacks / 500 + g.whites / 500, 0.2, 3);
  out.push(`eq=contrast=${r3(contrast)}:brightness=${r3(bright)}:saturation=${r3(sat)}:gamma=${r3(gamma)}`);
  // Master tone curve from highlights/shadows/whites/blacks.
  if (g.highlights || g.shadows || g.whites || g.blacks) {
    const p0 = clamp(0.5 + g.blacks / 600 + g.shadows / 2500, 0, 0.35); // cropped to sensible output range below
    const p1 = clamp(0.25 + g.shadows / 500 + g.blacks / 1400, 0.02, 0.6);
    const p2 = clamp(0.75 + g.highlights / 500 + g.whites / 1400, 0.4, 0.96);
    const p3 = clamp(1.0 + g.whites / 600 + g.highlights / 2500, 0.65, 1);
    out.push(`curves=all='0/${r3(Math.min(0.35, p0))} 0.25/${r3(p1)} 0.75/${r3(p2)} 1/${r3(p3)}'`);
  }
  const temp = g.temperature / 280, tn = g.tint / 280;
  const rs = clamp(g.wheelLift[0] / 200 + g.wheelGamma[0] / 200 + g.wheelGain[0] / 200 + temp + g.selective.reds / 300, -0.7, 0.7);
  const gs = clamp(g.wheelLift[1] / 200 + g.wheelGamma[1] / 200 + g.wheelGain[1] / 200 + tn + g.selective.greens / 300 + g.selective.yellows / 500, -0.7, 0.7);
  const bs = clamp(g.wheelLift[2] / 200 + g.wheelGamma[2] / 200 + g.wheelGain[2] / 200 - temp + tn + g.selective.blues / 300 + g.selective.cyans / 500, -0.7, 0.7);
  const rm = clamp(g.wheelGamma[0] / 250 + g.wheelGain[0] / 250 + temp * 0.7 + g.selective.reds / 400 + g.selective.magentas / 500, -0.7, 0.7);
  const gm = clamp(g.wheelGamma[1] / 250 + g.wheelGain[1] / 250 + tn * 0.7 + g.selective.greens / 400, -0.7, 0.7);
  const bm = clamp(g.wheelGamma[2] / 250 + g.wheelGain[2] / 250 - temp * 0.7 + tn * 0.7 + g.selective.blues / 400 + g.selective.cyans / 500, -0.7, 0.7);
  const rh = clamp(g.wheelGain[0] / 250 + temp * 0.6 + g.selective.reds / 400 + g.selective.magentas / 500, -0.7, 0.7);
  const gh = clamp(g.wheelGain[1] / 250 + tn * 0.5 + g.selective.yellows / 500, -0.7, 0.7);
  const bh = clamp(g.wheelGain[2] / 250 - temp * 0.6 + g.selective.blues / 350 + g.selective.cyans / 400, -0.7, 0.7);
  if (Math.abs(rs) + Math.abs(gs) + Math.abs(bs) + Math.abs(rm) + Math.abs(gm) + Math.abs(bm) + Math.abs(rh) + Math.abs(gh) + Math.abs(bh) > 0.02) out.push(`colorbalance=rs=${r3(rs)}:gs=${r3(gs)}:bs=${r3(bs)}:rm=${r3(rm)}:gm=${r3(gm)}:bm=${r3(bm)}:rh=${r3(rh)}:gh=${r3(gh)}:bh=${r3(bh)}`);
  if (Math.abs(g.vibrance) > 0.5) out.push(`vibrance=intensity=${r3(clamp(g.vibrance / 100, -1, 1))}`);
  if (Math.abs(g.hslHue) > 0.5 || Math.abs(g.hslSat) > 0.5) out.push(`hue=h=${r3(g.hslHue)}:s=${r3(clamp(g.hslSat / 100, -1, 1))}`);
  if (g.curve && g.curve.length >= 2) {
    const custom = g.curve.map((pt) => `${r3(clamp(pt.x, 0, 1))}/${r3(clamp(pt.y, 0, 1))}`).join(' ');
    const isDefault = g.curve.length === 5 && g.curve.every((pt, i) => Math.abs(pt.x - i / 4) < 0.01 && Math.abs(pt.y - i / 4) < 0.01);
    if (!isDefault) out.push(`curves=all='${custom}'`);
  }
  if (g.lutId) out.push(`lut3d=lut:${g.lutId}`);
  return out;
}

export function defaultEffectDefs(defs: EffectDef[] = EFFECTS): Map<string, EffectDef> { return new Map(defs.map((e) => [e.id, e])); }

export type EvaluatedClip = {
  opacity: number; scale: number; x: number; y: number; rotation: number; volume: number;
  params: Record<string, Record<string, any>>; css: string; overlayStyles: Record<string, any>[]; clipStyles: Record<string, any>; preChain: string[]; audioChain: string[];
};
export function evaluateClip(clip: Clip, localTime: number, defsMap: Map<string, EffectDef>, project?: VpProject): EvaluatedClip {
  const kf = (prop: string, base: number) => evalKeyframes(clip.keyframes?.[prop], localTime, base);
  const opacity = clamp(kf('opacity', clip.opacity ?? 1), 0, 1), scale = kf('scale', clip.scale ?? 100), x = kf('x', clip.x ?? 0), y = kf('y', clip.y ?? 0), rotation = kf('rotation', clip.rotation ?? 0);
  const volume = Math.max(0, kf('volume', clip.volume ?? 1));
  const cssParts: string[] = []; const overlayStyles: Record<string, any>[] = []; const clipStyles: Record<string, any> = {}; const preChain: string[] = []; const audioChain: string[] = [];
  const params: Record<string, Record<string, any>> = {};
  for (const inst of clip.effects || []) {
    if (!inst.enabled) continue; const def = defsMap.get(inst.id); if (!def) continue;
    const p: Record<string, any> = { ...inst.params };
    for (const pd of def.params) { if ((pd.kind || 'range') === 'range') { const key = `fx:${inst.uid}:${pd.key}`; if (clip.keyframes?.[key]) p[pd.key] = evalKeyframes(clip.keyframes[key], localTime, Number(p[pd.key] ?? pd.default)); } }
    params[inst.uid] = p;
    if (def.css) { const s = def.css(p); if (s) cssParts.push(s); }
    if (def.overlayStyle) { const s = def.overlayStyle(p); if (s && Object.keys(s).length) overlayStyles.push(s); }
    if (def.clipStyle) { const s = def.clipStyle(p); if (s) Object.assign(clipStyles, s); }
    if (def.ffmpeg) { const s = def.ffmpeg(p); if (s) preChain.push(s); }
    if (def.audioFfmpeg) { const s = def.audioFfmpeg(p); if (s) audioChain.push(s); }
  }
  for (const inst of clip.audioEffects || []) {
    if (!inst.enabled) continue; const def = defsMap.get(inst.id); if (!def) continue;
    const p: Record<string, any> = { ...inst.params };
    for (const pd of def.params) { if ((pd.kind || 'range') === 'range') { const key = `fx:${inst.uid}:${pd.key}`; if (clip.keyframes?.[key]) p[pd.key] = evalKeyframes(clip.keyframes[key], localTime, Number(p[pd.key] ?? pd.default)); } }
    params[inst.uid] = p;
    if (def.audioFfmpeg) { const s = def.audioFfmpeg(p); if (s) audioChain.push(s); }
  }
  if (clip.audioChain?.length) audioChain.push(...clip.audioChain);
  const gradeCssStr = gradeCss(clip.grade || emptyGrade());
  if (gradeCssStr) cssParts.push(gradeCssStr);
  preChain.push(...gradeChain(clip.grade || emptyGrade()));
  let transform = '';
  if (Math.abs(scale - 100) > 0.05) transform += ` scale(${r3(scale / 100)})`;
  if (Math.abs(rotation) > 0.05) transform += ` rotate(${r3(rotation)}deg)`;
  if (clip.matteFrom) void clip.matteFrom;
  if (project) {
    // Parent transform inheritance for layer animation.
    let parent = clip.parentId; let depth = 0;
    while (parent && depth++ < 6) { const pc = project.clips.find((c) => c.id === parent); if (!pc) break; const px = evalKeyframes(pc.keyframes?.['x'], localTime, pc.x ?? 0), py = evalKeyframes(pc.keyframes?.['y'], localTime, pc.y ?? 0); transform += ` translate(${r3((px) * 100)}%, ${r3((py + 0.18) * 100)}%)`; parent = pc.parentId; }
  }
  return { opacity, scale, x, y, rotation, volume, params, css: cssParts.join(' '), overlayStyles, clipStyles, preChain: preChain.filter(Boolean), audioChain: audioChain.filter(Boolean) };
}

export function updateEffectParam(clip: Clip, uidKey: string, patch: Record<string, any>): Clip {
  return { ...clip, effects: clip.effects.map((e) => e.uid === uidKey ? { ...e, params: { ...e.params, ...patch } } : e), audioEffects: clip.audioEffects.map((e) => e.uid === uidKey ? { ...e, params: { ...e.params, ...patch } } : e) };
}

export function applyPresetToGrade(p: VpProject, clipId: string, presetId: string): VpProject {
  const pr = GRADE_PRESETS.find((x) => x.id === presetId); if (!pr) return p;
  return { ...p, clips: p.clips.map((c) => c.id === clipId ? { ...c, grade: applyGradePreset(c.grade, pr.grade) } : c), updatedAt: new Date().toISOString() };
}

// ---------- Export / render ----------
export function effectiveSize(settings: Pick<ExportSettings, 'width' | 'height'>, project: VpProject): { width: number; height: number } {
  if (settings.width <= 0) return { width: 0, height: 0 };
  const W = Math.max(64, Math.min(7680, Math.round(settings.width / 2) * 2));
  let H = settings.height === 0 || (settings.height as any) === 'auto' ? Math.round(W * project.height / project.width / 2) * 2 : Math.round(Number(settings.height) / 2) * 2;
  H = Math.max(64, Math.min(7680, H));
  return { width: W, height: H };
}

export function compileRenderSpec(project: VpProject, settings: ExportSettings, defs: EffectDef[] = EFFECTS): any {
  const defsMap = defaultEffectDefs(defs);
  const size = effectiveSize(settings, project);
  const W = size.width || project.width, H = size.height || project.height;
  const fps = Math.max(1, Math.min(120, Number(settings.fps) || project.fps));
  const duration = projectDuration(project);
  const audioOnly = settings.format === 'wav' || settings.format === 'mp3';
  const convertClip = (c: Clip, trackIdOverride?: string, shift = 0): any => {
    const ev = evaluateClip(c, c.duration / 2, defsMap, project);
    const base: any = {
      id: c.id, trackId: trackIdOverride || c.trackId, kind: c.kind === 'image' && c.assetKind !== 'image' ? 'image' : c.kind, assetId: c.assetId, assetKind: c.assetKind, name: c.name,
      start: Math.max(0, r3(c.start - shift)), duration: r3(c.duration), inPoint: r3(c.inPoint), speed: c.speed, reversed: c.reversed,
      volume: c.kind === 'video' || c.kind === 'audio' ? ev.volume : 0, opacity: ev.opacity, scale: ev.scale, x: ev.x, y: ev.y,
      chromaKey: Boolean(c.chromaKey), chromaColor: c.chromaColor || '#00ff00', chromaSimilarity: c.chromaSimilarity ?? 0.28, chromaBlend: c.chromaBlend ?? 0.1,
      preChain: ev.preChain, audioChain: c.kind === 'audio' || c.kind === 'video' ? ev.audioChain : [], fadeIn: c.fadeIn || 0, fadeOut: c.fadeOut || 0,
      transitionIn: c.transitionIn ? { type: c.transitionIn.xfade || c.transitionIn.type, xfade: c.transitionIn.xfade, duration: c.transitionIn.duration } : undefined,
      title: c.title ? { ...c.title } : undefined, shape: c.shape ? { ...c.shape } : undefined, precompId: c.precompId,
    };
    if (c.kind === 'image' || (c.assetKind === 'gif' && c.kind === 'video')) base.kind = c.assetKind === 'gif' ? 'video' : 'image';
    if (c.kind === 'image' && c.assetKind === 'gif') { base.kind = 'video'; base.assetKind = 'gif'; }
    return base;
  };
  const tracks = project.tracks.map((t) => ({ id: t.id, name: t.name, kind: t.kind, hidden: t.hidden, muted: t.muted, solo: t.solo, locked: t.locked, volume: t.volume ?? 1, order: t.order }));
  const clips: any[] = project.clips.map((c) => convertClip(c));
  // Captions are burned in as styled title layers on a virtual top video track.
  if (project.captions.length && !audioOnly) {
    const capTrack = '__captions'; const maxOrder = Math.max(0, ...project.tracks.filter((t) => t.kind === 'video').map((t) => t.order)) + 1;
    tracks.push({ id: capTrack, name: 'Captions', kind: 'video', hidden: false, muted: false, solo: false, locked: false, volume: 1, order: maxOrder });
    for (const cap of project.captions) {
      if (!cap.text.trim()) continue;
      clips.push({ id: cap.id, trackId: capTrack, kind: 'title', name: 'Caption', start: cap.start, duration: Math.max(0.2, cap.end - cap.start), inPoint: 0, speed: 1, reversed: false, volume: 0, opacity: 1, scale: 100, x: 0, y: 0, preChain: [], audioChain: [], fadeIn: 0.08, fadeOut: 0.08, title: { text: cap.text, fontFamily: 'Arial', fontSize: 0.046, color: '#ffffff', bold: true, italic: false, align: 'center', x: 0.5, y: 0.83, width: 0.86, outline: 1, outlineColor: '#000000', shadow: false, bg: '#000000', bgOpacity: 0.66, tracking: 0, lineHeight: 1.2, underline: false } });
    }
  }
  const precomps: Record<string, any> = {};
  for (const comp of project.precomps) {
    precomps[comp.id] = { name: comp.name, duration: comp.duration, tracks: comp.tracks.map((t) => ({ id: t.id, name: t.name, kind: t.kind, hidden: t.hidden, muted: t.muted, solo: t.solo, locked: t.locked, volume: t.volume ?? 1, order: t.order })), clips: comp.clips.map((c) => convertClip(c)) };
  }
  return {
    name: project.name, projectId: project.modusProjectId || undefined, width: W, height: H, fps, duration,
    format: settings.format, encoder: settings.encoder, crf: settings.crf, videoBitrate: settings.videoBitrate, audioBitrate: settings.audioBitrate || '192k', audioOnly, presetName: settings.presetName || settings.presetId,
    tracks, clips, precomps, luts: project.luts,
  };
}

// ---------- Persistence ----------
const DRAFT_KEY = 'modus.videopro.draft.v1';
const PROJECTS_KEY = 'modus.videopro.projects.v1';
export function loadDraft(): VpProject | null {
  try { const raw = localStorage.getItem(DRAFT_KEY); if (!raw) return null; const p = JSON.parse(raw); return p && p.schema === 'modus.videopro/1' ? normalizeProject(p) : null; } catch { return null; }
}
export function saveDraft(p: VpProject) { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(p)); } catch {} }
export function normalizeProject(p: VpProject): VpProject {
  const base = newProject(p.name || 'Untitled Sequence');
  return { ...base, ...p, tracks: Array.isArray(p.tracks) && p.tracks.length ? p.tracks : base.tracks, clips: (p.clips || []).map((c) => ({ ...makeClip(c.kind, c.trackId), ...c, effects: c.effects || [], audioEffects: c.audioEffects || [], grade: { ...emptyGrade(), ...(c.grade || {}) }, keyframes: c.keyframes || {} })), captions: p.captions || [], markers: p.markers || [], precomps: p.precomps || [], media: p.media || [], characters: p.characters || [], takes: p.takes || [], luts: p.luts || {}, animate: { ...base.animate, ...(p.animate || {}) }, multicam: p.multicam || { angles: [] } };
}
export function listLocalProjects(): { localId: string; name: string; updatedAt: string }[] {
  try { const list = JSON.parse(localStorage.getItem(PROJECTS_KEY) || '[]'); return Array.isArray(list) ? list.map((x: any) => ({ localId: x.localId, name: x.name, updatedAt: x.updatedAt })).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))) : []; } catch { return []; }
}
export function saveLocalProject(p: VpProject): VpProject {
  const next = { ...p, updatedAt: new Date().toISOString() };
  try { const list = JSON.parse(localStorage.getItem(PROJECTS_KEY) || '[]'); const kept = (Array.isArray(list) ? list : []).filter((x: any) => x.localId !== next.localId); kept.unshift(next); localStorage.setItem(PROJECTS_KEY, JSON.stringify(kept.slice(0, 30))); localStorage.setItem(DRAFT_KEY, JSON.stringify(next)); } catch {}
  return next;
}
export function loadLocalProject(localId: string): VpProject | null {
  try { const list = JSON.parse(localStorage.getItem(PROJECTS_KEY) || '[]'); const found = (Array.isArray(list) ? list : []).find((x: any) => x.localId === localId); return found ? normalizeProject(found) : null; } catch { return null; }
}
export function deleteLocalProject(localId: string) { try { const list = JSON.parse(localStorage.getItem(PROJECTS_KEY) || '[]'); localStorage.setItem(PROJECTS_KEY, JSON.stringify((Array.isArray(list) ? list : []).filter((x: any) => x.localId !== localId))); } catch {} }

export function exportProjectJson(p: VpProject): string { return JSON.stringify({ ...p, exportedAt: new Date().toISOString(), app: 'MODUS Video Studio Pro' }, null, 2); }

export function parseSrt(text: string): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = []; const blocks = String(text || '').replace(/\r/g, '').split(/\n{2,}/);
  const tc = (s: string) => { const m = s.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/); return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / (m[4].length === 3 ? 1000 : 100) : NaN; };
  for (const b of blocks) { const lines = b.split('\n').map((l) => l.trim()).filter(Boolean); if (!lines.length) continue; const ti = lines.findIndex((l) => l.includes('-->')); if (ti < 0) continue; const [a, z] = lines[ti].split('-->'); const start = tc(a), end = tc(z || ''); const body = lines.slice(ti + 1).join('\n'); if (Number.isFinite(start) && Number.isFinite(end) && body) out.push({ start, end, text: body }); }
  return out;
}
export function buildSrt(cues: { start: number; end: number; text: string }[]): string {
  const tc = (t: number) => { const ms = Math.round(Math.max(0, t) * 1000); const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000), r = ms % 1000; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(r).padStart(3, '0')}`; };
  return cues.map((c, i) => `${i + 1}\n${tc(c.start)} --> ${tc(c.end)}\n${c.text}\n`).join('\n');
}

export function parseCubeToLut(name: string, text: string): { id: string; name: string; size: number; data: string } {
  const lines = String(text || '').replace(/\r/g, '').split('\n'); let size = 0; const vals: number[] = [];
  for (const raw of lines) { const line = raw.replace(/#.*$/, '').trim(); if (!line) continue; const u = line.toUpperCase(); if (u.startsWith('LUT_3D_SIZE')) { size = parseInt(line.split(/\s+/)[1], 10); continue; } if (u.startsWith('TITLE') || u.startsWith('DOMAIN') || u.startsWith('LUT_1D')) continue; const parts = line.split(/\s+/).map(Number); if (parts.length === 3 && parts.every(Number.isFinite)) vals.push(...parts); }
  if (!size || size < 2 || size > 65) throw new Error('The LUT must be a 3D .cube file with LUT_3D_SIZE between 2 and 65.');
  if (vals.length < size * size * size * 3) throw new Error(`The LUT has ${vals.length / 3} entries but ${size}³ = ${size ** 3} are required.`);
  const bytes = new Uint8Array(size * size * size * 3); for (let i = 0; i < bytes.length; i++) bytes[i] = Math.max(0, Math.min(255, Math.round(vals[i] * 255)));
  let bin = ''; const chunk = 0x8000; for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return { id: uid('lut_').replace(/[^a-z0-9_]/gi, ''), name, size, data: btoa(bin) };
}
export function exportCubeLut(lut: { name: string; size: number; data: string }): string {
  const bin = atob(lut.data); const out = [`TITLE "${lut.name}"`, `LUT_3D_SIZE ${lut.size}`];
  for (let i = 0; i < lut.size ** 3; i++) { const r = bin.charCodeAt(i * 3) / 255, g = bin.charCodeAt(i * 3 + 1) / 255, b = bin.charCodeAt(i * 3 + 2) / 255; out.push(`${r.toFixed(6)} ${g.toFixed(6)} ${b.toFixed(6)}`); }
  return out.join('\n') + '\n';
}
export function identityCubeLut(name: string, size = 17): string {
  const out = [`TITLE "${name}"`, `LUT_3D_SIZE ${size}`];
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) out.push(`${(r / (size - 1)).toFixed(6)} ${(g / (size - 1)).toFixed(6)} ${(b / (size - 1)).toFixed(6)}`);
  return out.join('\n') + '\n';
}
