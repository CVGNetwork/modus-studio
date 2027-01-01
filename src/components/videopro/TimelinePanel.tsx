import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Eye, EyeOff, Lock, LockOpen, Magnet, Minus, Plus, Scissors, Trash2, Unlock, Volume2, VolumeX, Headphones, Layers, Flag, ZoomIn, ZoomOut, ChevronUp, ChevronDown } from 'lucide-react';
import { fmtTc, clamp, addClipToTimeline, addMarker, addShapeClip, addTitleClip, addTrack, clipEnd, createPrecomp, deleteClips, duplicateClip, getClip, getMedia, getTrack, groupClips, linkClips, moveClip, projectDuration, rollEdit, slideClip, slipClip, splitClip, trimClip, ungroupClips, videoTracksTopDown, audioTracks } from '../../lib/videoPro/engine';
import type { Clip, Track, VpProject } from '../../lib/videoPro/types';
import { useVp } from './ctx';

// ---------- waveform decoding cache ----------
const waveCache = new Map<string, AudioBuffer | null>();
const wavePending = new Map<string, Promise<AudioBuffer | null>>();
export function loadWave(url: string): Promise<AudioBuffer | null> {
  if (waveCache.has(url)) return Promise.resolve(waveCache.get(url) || null);
  if (wavePending.has(url)) return wavePending.get(url)!;
  const p = (async () => {
    try {
      const res = await fetch(url); if (!res.ok) throw new Error('fetch'); const buf = await res.arrayBuffer();
      const AC = window.AudioContext || (window as any).webkitAudioContext; const ctx = new AC();
      const decoded = await ctx.decodeAudioData(buf.slice(0)); ctx.close().catch(() => {});
      waveCache.set(url, decoded); return decoded;
    } catch { waveCache.set(url, null); return null; }
  })().finally(() => wavePending.delete(url));
  wavePending.set(url, p); return p;
}
export function Waveform({ url, color, inPoint, duration, speed, height }: { url: string; color: string; inPoint: number; duration: number; speed: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [buf, setBuf] = useState<AudioBuffer | null>(() => waveCache.get(url) || null);
  useEffect(() => { let on = true; if (!waveCache.has(url)) loadWave(url).then((b) => { if (on) setBuf(b); }); else setBuf(waveCache.get(url) || null); return () => { on = false; }; }, [url]);
  const draw = useCallback(() => {
    const cv = ref.current; if (!cv) return; const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1); cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const g = cv.getContext('2d'); if (!g) return; g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
    if (!buf) { g.strokeStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke(); return; }
    const data = buf.getChannelData(0); const sr = buf.sampleRate; const sp = Math.max(0.25, speed || 1); const startSec = Math.max(0, inPoint); const totalSamples = Math.max(1, duration * sp * sr);
    const step = Math.max(1, Math.floor(totalSamples / w)); const mid = h / 2;
    g.fillStyle = color; g.globalAlpha = 0.85;
    for (let x = 0; x < w; x++) { const s0 = Math.floor(startSec * sr + x * (totalSamples / w)); let mn = 1, mx = -1; for (let i = 0; i < step; i += Math.max(1, Math.floor(step / 24))) { const v = data[s0 + i] ?? 0; if (v < mn) mn = v; if (v > mx) mx = v; } const y1 = mid - mx * mid * 0.9, y2 = mid - mn * mid * 0.9; g.fillRect(x, y1, 1, Math.max(1, y2 - y1)); }
    g.globalAlpha = 1;
  }, [buf, color, inPoint, duration, speed]);
  useEffect(() => { draw(); const ro = new ResizeObserver(draw); if (ref.current) ro.observe(ref.current); return () => ro.disconnect(); }, [draw]);
  return <canvas ref={ref} className="vpt-wave" style={{ height }} />;
}

function snapPointsFor(p: VpProject, exclude: Set<string>, playhead: number): number[] {
  const pts = [0, playhead]; for (const c of p.clips) if (!exclude.has(c.id)) { pts.push(c.start, clipEnd(c)); } for (const m of p.markers) pts.push(m.time); return pts;
}

type CtxMenu = { x: number; y: number; clipId: string } | null;
type DragState = { id: string; mode: 'move' | 'trimL' | 'trimR'; startX: number; origStart: number; origDur: number; origTrackId: string; pps: number; moved: boolean; previewStart: number; previewDur: number; previewTrackId: string };

export function TimelinePanel({ mode = 'full' }: { mode?: 'full' | 'layers' | 'audio' | 'mini' }) {
  const vp = useVp(); const { project, apply, playhead, setPlayhead, selectedIds, select, zoom, setZoom, snapping, setSnapping, duration, fps } = vp;
  const [drag, setDrag] = useState<DragState | null>(null); const dragRef = useRef<DragState | null>(null);
  const [ctxMenu, setCtxMenu] = useState<CtxMenu>(null); const [renaming, setRenaming] = useState<string | null>(null); const [dropHint, setDropHint] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null); const rulerRef = useRef<HTMLDivElement>(null);
  const pps = zoom; const tlWidth = Math.max(900, Math.ceil((Math.max(duration, projectDuration(project)) + 2) * pps));
  const HEAD = 174;
  const vTracks = videoTracksTopDown(project); const aTracks = audioTracks(project);
  const tracks = mode === 'audio' ? aTracks : mode === 'layers' ? vTracks : [...vTracks, ...aTracks];
  const selected = selectedIds;

  useEffect(() => { const close = () => setCtxMenu(null); window.addEventListener('click', close); return () => window.removeEventListener('click', close); }, []);
  useEffect(() => { const openClip = (e: Event) => { const d = (e as CustomEvent).detail; if (d?.clipId) select(d.clipId); }; window.addEventListener('vpt-focus-clip', openClip); return () => window.removeEventListener('vpt-focus-clip', openClip); }, [select]);

  const timeFromEvent = (clientX: number) => { const rect = rulerRef.current?.getBoundingClientRect(); if (!rect) return 0; return Math.max(0, Math.min(projectDuration(project), (clientX - rect.left) / pps)); };
  const scrub = (e: React.PointerEvent) => { if ((e.target as HTMLElement).closest('.vpt-clip')) return; const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId); setPlayhead(Math.round(timeFromEvent(e.clientX) * fps) / fps); };
  const scrubMove = (e: React.PointerEvent) => { if (e.currentTarget.hasPointerCapture?.(e.pointerId)) setPlayhead(Math.round(timeFromEvent(e.clientX) * fps) / fps); };

  const selectedClip = getClip(project, selected[selected.length - 1]);

  const doSplit = () => {
    if (!selectedClip) return; const r = splitClip(project, selectedClip.id, playhead); if (r.error) { vp.toast.info(r.error); return; } apply(() => r.project, 'Split clip'); if (r.rightId) select(r.rightId);
  };
  const doDelete = (ripple = false) => { if (!selected.length) return; apply((p) => deleteClips(p, selected, ripple), ripple ? 'Ripple delete' : 'Delete clips'); select(null); };
  const doDuplicate = () => { if (!selectedClip) return; const r = duplicateClip(project, selectedClip.id); if (r.project !== project) { apply(() => r.project, 'Duplicate clip'); if (r.clip) select(r.clip.id); } };
  const doNest = () => {
    if (!selected.length) { vp.toast.info('Select one or more visual clips to nest.'); return; }
    const r = createPrecomp(project, selected); if (r.error) { vp.toast.info(r.error); return; } apply(() => r.project, 'Create nested sequence'); vp.toast.success('Nested sequence created. Double click the nested clip to open it as Source.');
  };

  const detachAudio = (clipId: string) => {
    const c = getClip(project, clipId); if (!c || c.kind !== 'video' || !c.assetId) return; const media = getMedia(project, c.assetId); if (!media || media.hasAudio === false) { vp.toast.info('This clip has no audio.'); return; }
    apply((p) => {
      const audioTrack = p.tracks.filter((t) => t.kind === 'audio' && !t.locked).sort((a, b) => a.order - b.order).find((t) => !p.clips.some((x) => x.trackId === t.id && x.start < c.start + c.duration - 0.02 && x.start + x.duration > c.start + 0.02)) || p.tracks.find((t) => t.kind === 'audio');
      if (!audioTrack) return p; const lk = 'lnk_' + Math.random().toString(36).slice(2, 8);
      const audio = { ...JSON.parse(JSON.stringify(c)), id: 'clip_' + Math.random().toString(36).slice(2, 9), kind: 'audio', assetKind: 'audio', trackId: audioTrack.id, name: c.name.replace(/\.[^.]+$/, '') + ' — audio', volume: 1, audioEffects: [], linkedId: lk, opacity: 1, scale: 100, x: 0, y: 0 };
      return { ...p, clips: [...p.clips.map((x) => x.id === c.id ? { ...x, volume: 0, linkedId: lk } : x), audio] };
    }, 'Detach audio');
    vp.toast.success('Audio detached to an audio track and linked to the video clip.');
  };

  const addTitle = () => { const r = addTitleClip(project, playhead); apply(() => r.project, 'Add title'); select(r.clip.id); };
  const addShape = () => { const r = addShapeClip(project, playhead); apply(() => r.project, 'Add shape layer'); select(r.clip.id); };

  // ---------- clip pointer interactions ----------
  const beginDrag = (e: React.PointerEvent, clip: Clip, modeD: DragState['mode']) => {
    if (e.button !== 0) return; e.stopPropagation();
    const tr = getTrack(project, clip.trackId); if (tr?.locked) { vp.toast.info(`Track ${tr.name} is locked.`); return; }
    if (mode === 'full' && e.shiftKey) select(clip.id, true); else if (!selectedIds.includes(clip.id)) select(clip.id, false);
    const st: DragState = { id: clip.id, mode: modeD, startX: e.clientX, origStart: clip.start, origDur: clip.duration, origTrackId: clip.trackId, pps, moved: false, previewStart: clip.start, previewDur: clip.duration, previewTrackId: clip.trackId };
    dragRef.current = st; setDrag(st); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const moveDrag = (e: React.PointerEvent) => {
    const st = dragRef.current; if (!st) return; const dx = e.clientX - st.startX; const dt = dx / st.pps; const clip = getClip(project, st.id); if (!clip) return;
    let next: DragState = { ...st, moved: st.moved || Math.abs(dx) > 2 };
    const others = new Set<string>([st.id]); if (clip.linkedId) project.clips.forEach((c) => { if (c.linkedId === clip.linkedId) others.add(c.id); }); if (clip.groupId) project.clips.forEach((c) => { if (c.groupId === clip.groupId) others.add(c.id); });
    const pts = snapPointsFor(project, others, playhead);
    if (st.mode === 'move') {
      let ns = Math.max(0, st.origStart + dt);
      if (snapping) { const th = 8 / pps; for (const pt of pts) { if (Math.abs(ns - pt) <= th) { ns = pt; break; } if (Math.abs(ns + st.origDur - pt) <= th) { ns = Math.max(0, pt - st.origDur); break; } } }
      let targetTrack = st.previewTrackId;
      if (mode === 'full') { const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null; const lane = el?.closest('[data-lane-track]') as HTMLElement | null; if (lane?.dataset.laneTrack) { const tt = getTrack(project, lane.dataset.laneTrack); const want = clip.kind === 'audio' ? 'audio' : 'video'; if (tt && tt.kind === want && !tt.locked) targetTrack = tt.id; } }
      next = { ...next, previewStart: ns, previewTrackId: targetTrack };
    } else if (st.mode === 'trimL') {
      let ns = st.origStart + dt; const minD = 0.1; ns = clamp(ns, 0, st.origStart + st.origDur - minD);
      if (clip.kind === 'video' || clip.kind === 'audio') ns = Math.max(ns, st.origStart - clip.inPoint / Math.max(0.01, clip.speed));
      if (snapping) { const th = 8 / pps; for (const pt of pts) if (Math.abs(ns - pt) <= th) ns = pt; }
      const nd = Math.max(minD, st.origStart + st.origDur - ns);
      next = { ...next, previewStart: Math.max(0, ns), previewDur: nd };
    } else {
      let ne = st.origStart + st.origDur + dt; const media = getMedia(project, clip.assetId);
      const maxD = clip.kind === 'video' || clip.kind === 'audio' ? Math.max(0.1, ((media?.duration || 1e9) - clip.inPoint) / Math.max(0.01, clip.speed)) : 3600;
      ne = clamp(ne, st.origStart + 0.1, st.origStart + maxD);
      if (snapping) { const th = 8 / pps; for (const pt of pts) if (Math.abs(ne - pt) <= th) ne = pt; }
      next = { ...next, previewDur: Math.max(0.1, ne - st.origStart) };
    }
    dragRef.current = next; setDrag(next);
  };
  const endDrag = (e: React.PointerEvent) => {
    const st = dragRef.current; dragRef.current = null; setDrag(null); if (st && e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!st || !st.moved) return;
    if (st.mode === 'move') { const pts = snapPointsFor(project, new Set([st.id]), playhead); apply((p) => moveClip(p, st.id, st.previewStart, mode === 'full' ? st.previewTrackId : undefined, pts, 6 / pps).project, 'Move clip'); }
    else if (st.mode === 'trimL') { apply((p) => trimClip(p, st.id, 'left', st.previewStart, [], 0), 'Trim clip start'); }
    else { apply((p) => trimClip(p, st.id, 'right', st.previewStart + st.previewDur, [], 0), 'Trim clip end'); }
  };

  const handleClipClick = (e: React.MouseEvent, clip: Clip) => {
    if (ctxMenu) { setCtxMenu(null); return; }
    if (selectedIds.includes(clip.id) && e.shiftKey) return;
  };
  const handleDoubleClick = (clip: Clip) => {
    if (clip.kind === 'nested') { const comp = project.precomps.find((c) => c.id === clip.precompId); vp.toast.info(comp ? `Nested sequence "${comp.name}" (${comp.clips.length} clips, ${comp.duration.toFixed(1)}s). Render and preview it through this nested clip.` : 'Nested sequence not found.'); return; }
    const media = getMedia(project, clip.assetId); if (media?.fileUrl) { vp.setPreviewSource({ assetId: media.assetId, name: media.name, url: media.fileUrl, duration: media.duration }); vp.toast.info('Opened in the Source Monitor.'); }
  };

  // ---------- drag-drop from Media panel ----------
  const onLaneDrop = (e: React.DragEvent, track: Track) => {
    e.preventDefault(); setDropHint(null); const assetId = e.dataTransfer.getData('application/x-vp-media') || e.dataTransfer.getData('text/plain'); if (!assetId) return;
    const media = project.media.find((m) => m.assetId === assetId); if (!media) { vp.toast.info('Add this media to the project panel first, then drop it on the timeline.'); return; }
    if ((track.kind === 'audio') !== (media.kind === 'audio')) { vp.toast.info(`This media does not match track ${track.name} (${track.kind}).`); return; }
    if (track.locked) { vp.toast.info(`Track ${track.name} is locked.`); return; }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect(); const t = Math.max(0, (e.clientX - rect.left) / pps);
    const snapT = snapping ? Math.round(t * fps) / fps : Math.round(t * 100) / 100;
    const r = addClipToTimeline(project, media, { trackId: track.id, start: snapT }); if (r.error) { vp.toast.error(r.error); return; }
    apply(() => r.project, 'Add clip to timeline'); select(r.clip.id);
  };

  // ---------- ruler ticks ----------
  const tickStep = useMemo(() => { const steps = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]; return steps.find((s) => s * pps >= 56) || 600; }, [pps]);
  const ticks: number[] = []; for (let t = 0; t <= tlWidth / pps; t += tickStep) ticks.push(Math.round(t * 100) / 100);
  const minor = tickStep / 4;

  const clipVisual = (c: Clip) => {
    const isDragging = drag?.id === c.id && drag.moved;
    const preview = isDragging ? drag : null;
    const start = preview ? preview.previewStart : c.start, dur = preview ? preview.previewDur : c.duration;
    const media = getMedia(project, c.assetId); const sel = selectedIds.includes(c.id);
    const isAudio = c.kind === 'audio'; const color = isAudio ? (c.color || '#10b981') : c.kind === 'title' ? '#f59e0b' : c.kind === 'shape' ? '#ec4899' : c.kind === 'nested' ? '#6366f1' : (c.color || getTrack(project, c.trackId)?.color || '#8b5cf6');
    const titleOrShape = c.kind === 'title' || c.kind === 'shape';
    const showWave = isAudio && media?.fileUrl;
    const xf = c.transitionIn && c.transitionIn.type !== 'cut';
    return (
      <div
        key={c.id} className={`vpt-clip ${sel ? 'is-selected' : ''} ${isDragging ? 'is-dragging' : ''} ${c.kind} ${xf ? 'has-transition' : ''}`}
        data-clip-id={c.id} data-clip-kind={c.kind}
        style={{ left: start * pps, width: Math.max(8, dur * pps), ['--clip-color' as any]: color, backgroundImage: media?.thumbUrl && !isAudio && !titleOrShape ? `linear-gradient(180deg, rgba(8,10,18,.30), rgba(8,10,18,.78)), url(${media.thumbUrl})` : undefined }}
        onPointerDown={(e) => beginDrag(e, c, 'move')} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}
        onClick={(e) => handleClipClick(e, c)} onDoubleClick={() => handleDoubleClick(c)} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); if (!selectedIds.includes(c.id)) select(c.id); setCtxMenu({ x: e.clientX, y: e.clientY, clipId: c.id }); }} title={`${c.name} · ${fmtTc(c.start, fps)} → ${fmtTc(clipEnd(c), fps)}`}
      >
        {xf && <span className="vpt-tr-badge" title="Transition at clip start">⧉</span>}
        {showWave && <div className="vpt-wave-wrap" style={{ left: isDragging && drag?.mode === 'trimL' ? -((preview!.previewStart - c.start) * pps) : 0, width: Math.max(8, (isDragging ? dur : c.duration) * pps) }}><Waveform url={media!.fileUrl!} color="#d1fae5" height={getTrack(project, c.trackId)?.height ? getTrack(project, c.trackId)!.height - 20 : 36} inPoint={c.inPoint + (isDragging && drag?.mode === 'trimL' ? (start - c.start) * c.speed : 0)} duration={dur} speed={c.speed} /></div>}
        <div className="vpt-clip-head">
          <span className="vpt-clip-name">{c.kind === 'title' ? `T ${c.title?.text?.split('\n')[0] || c.name}` : c.kind === 'shape' ? `◆ ${c.name}` : c.kind === 'nested' ? `▣ ${c.name}` : c.kind === 'audio' ? `♪ ${c.name}` : c.kind === 'image' ? `▧ ${c.name}` : c.name}</span>
          <span className="vpt-clip-badges">
            {c.effects.length > 0 && <span title={`${c.effects.length} effect(s)`}>fx</span>}
            {c.audioEffects.length > 0 && <span title={`${c.audioEffects.length} audio effect(s)`}>♫fx</span>}
            {Object.keys(c.keyframes || {}).length > 0 && <span title="Has keyframes">◆</span>}
            {c.chromaKey && <span title="Chroma key">◐</span>}
            {c.reversed && <span title="Reversed">↶</span>}
            {Math.abs(c.speed - 1) > 0.01 && <span title="Speed">{c.speed.toFixed(2)}×</span>}
            {c.groupId && <span title="Grouped">❏</span>}
            {c.linkedId && <span title="Linked">⛓</span>}
          </span>
        </div>
        {c.kind === 'title' && c.title && <div className="vpt-title-prev" style={{ color: c.title.color, fontFamily: c.title.fontFamily }}>{c.title.text}</div>}
        {c.kind === 'shape' && c.shape && <div className="vpt-shape-prev" style={{ background: c.shape.fill }} />}
        {!isDragging && <div className="vpt-handle is-left" title="Trim start" onPointerDown={(e) => beginDrag(e, c, 'trimL')} onPointerMove={moveDrag} onPointerUp={endDrag} onClick={(e) => e.stopPropagation()} />}
        {!isDragging && <div className="vpt-handle is-right" title="Trim end" onPointerDown={(e) => beginDrag(e, c, 'trimR')} onPointerMove={moveDrag} onPointerUp={endDrag} onClick={(e) => e.stopPropagation()} />}
        {isDragging && <span className="vpt-drag-tip">{fmtTc(start, fps)}{preview && preview.previewTrackId !== c.trackId ? ` → ${getTrack(project, preview.previewTrackId)?.name}` : ''}</span>}
      </div>
    );
  };

  const TrackHead = ({ t }: { t: Track }) => (
    <div className="vpt-track-head" data-track-head={t.id} style={{ ['--track-color' as any]: t.color }}>
      <div className="vpt-th-row">
        <input type="color" className="vpt-color" value={/^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#8b5cf6'} title="Track color" aria-label={`Track color ${t.name}`} onChange={(e) => apply((p) => ({ ...p, tracks: p.tracks.map((x) => x.id === t.id ? { ...x, color: e.target.value } : x) }), 'Track color')} />
        {renaming === t.id
          ? <input className="vpt-rename" autoFocus defaultValue={t.name} onBlur={(e) => { const v = e.target.value.trim().slice(0, 24) || t.id; setRenaming(null); if (v !== t.name) apply((p) => ({ ...p, tracks: p.tracks.map((x) => x.id === t.id ? { ...x, name: v } : x) }), 'Rename track'); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }} />
          : <button type="button" className="vpt-track-name" title="Double-click to rename track" onDoubleClick={() => setRenaming(t.id)}>{t.name}</button>}
        <span className={`vpt-kind ${t.kind}`}>{t.kind === 'video' ? 'V' : 'A'}</span>
      </div>
      <div className="vpt-th-btns">
        <button type="button" className={`vpt-tb ${t.locked ? 'on' : ''}`} title={t.locked ? 'Unlock track' : 'Lock track'} aria-label={`Lock ${t.name}`} onClick={() => apply((p) => ({ ...p, tracks: p.tracks.map((x) => x.id === t.id ? { ...x, locked: !x.locked } : x) }), 'Toggle track lock')}>{t.locked ? <Lock size={11} /> : <LockOpen size={11} />}</button>
        {t.kind === 'video'
          ? <button type="button" className={`vpt-tb ${t.hidden ? 'warn' : ''}`} title={t.hidden ? 'Show track' : 'Hide track'} aria-label={`Hide ${t.name}`} onClick={() => apply((p) => ({ ...p, tracks: p.tracks.map((x) => x.id === t.id ? { ...x, hidden: !x.hidden } : x) }), 'Toggle track visibility')}>{t.hidden ? <EyeOff size={11} /> : <Eye size={11} />}</button>
          : <button type="button" className={`vpt-tb ${t.muted ? 'warn' : ''}`} title={t.muted ? 'Unmute track' : 'Mute track'} aria-label={`Mute ${t.name}`} onClick={() => apply((p) => ({ ...p, tracks: p.tracks.map((x) => x.id === t.id ? { ...x, muted: !x.muted } : x) }), 'Toggle track mute')}>{t.muted ? <VolumeX size={11} /> : <Volume2 size={11} />}</button>}
        <button type="button" className={`vpt-tb ${t.solo ? 'solo' : ''}`} title="Solo track" aria-label={`Solo ${t.name}`} onClick={() => apply((p) => ({ ...p, tracks: p.tracks.map((x) => x.id === t.id ? { ...x, solo: !x.solo } : x) }), 'Toggle track solo')}><Headphones size={11} /></button>
        {!['V1', 'A1'].includes(t.id) && mode === 'full' && <button type="button" className="vpt-tb danger" title="Delete empty track" aria-label={`Delete ${t.name}`} onClick={() => { if (project.clips.some((c) => c.trackId === t.id)) { vp.toast.info('Remove or move the clips on this track before deleting it.'); return; } apply((p) => ({ ...p, tracks: p.tracks.filter((x) => x.id !== t.id) }), 'Delete track'); }}>×</button>}
      </div>
    </div>
  );

  return (
    <div className={`vpt-root mode-${mode}`} onClick={() => ctxMenu && setCtxMenu(null)}>
      <div className="vpt-toolbar">
        <span className="vpt-tool-label">Timeline</span>
        <button type="button" className="vpt-btn" title="Split clip at playhead (S)" onClick={doSplit}><Scissors size={13} /> Split</button>
        <button type="button" className="vpt-btn" title="Duplicate selected clip (Ctrl+D)" onClick={doDuplicate}><Copy size={13} /> Duplicate</button>
        <button type="button" className="vpt-btn danger" title="Delete selected clips (Delete)" onClick={() => doDelete(false)}><Trash2 size={13} /> Delete</button>
        <button type="button" className="vpt-btn" title="Ripple delete selected clips and close the gap" onClick={() => doDelete(true)}>Ripple Del</button>
        <span className="vpt-sep" />
        <button type="button" className="vpt-btn" title="Slip edit: move the source in/out window 0.5s earlier (Alt+←)" onClick={() => selectedClip && apply((p) => slipClip(p, selectedClip.id, -0.5), 'Slip edit')} disabled={!selectedClip}>{selectedClip?.kind === 'audio' ? 'Slip ◀' : 'Slip ◀'}</button>
        <button type="button" className="vpt-btn" title="Slip edit: move the source in/out window 0.5s later (Alt+→)" onClick={() => selectedClip && apply((p) => slipClip(p, selectedClip.id, 0.5), 'Slip edit')} disabled={!selectedClip}>Slip ▶</button>
        <button type="button" className="vpt-btn" title="Slide selected clip 0.5s earlier and trim neighbors" onClick={() => selectedClip && apply((p) => slideClip(p, selectedClip.id, -0.5), 'Slide edit')} disabled={!selectedClip}>Slide ◀</button>
        <button type="button" className="vpt-btn" title="Slide selected clip 0.5s later and trim neighbors" onClick={() => selectedClip && apply((p) => slideClip(p, selectedClip.id, 0.5), 'Slide edit')} disabled={!selectedClip}>Slide ▶</button>
        <button type="button" className="vpt-btn" title="Rolling edit: move the cut between this clip and the next one 0.5s earlier" onClick={() => selectedClip && apply((p) => rollEdit(p, selectedClip.id, -0.5), 'Rolling edit')} disabled={!selectedClip}>Roll ◀</button>
        <button type="button" className="vpt-btn" title="Rolling edit: move the cut between this clip and the next one 0.5s later" onClick={() => selectedClip && apply((p) => rollEdit(p, selectedClip.id, 0.5), 'Rolling edit')} disabled={!selectedClip}>Roll ▶</button>
        <span className="vpt-sep" />
        <button type="button" className="vpt-btn" title="Nest selected visual clips as a nested sequence" onClick={doNest}><Layers size={13} /> Nest</button>
        <button type="button" className="vpt-btn" title="Group selected clips (Ctrl+G)" onClick={() => selected.length >= 2 && apply((p) => groupClips(p, selected), 'Group clips')} disabled={selected.length < 2}>Group</button>
        <button type="button" className="vpt-btn" title="Ungroup selected clips (Ctrl+Shift+G)" onClick={() => selected.length && apply((p) => ungroupClips(p, selected), 'Ungroup clips')}>Ungroup</button>
        {selectedClip?.kind === 'video' && <button type="button" className="vpt-btn" title="Detach audio to a linked audio track" onClick={() => detachAudio(selectedClip.id)}>Detach Audio</button>}
        <span className="vpt-sep" />
        {mode !== 'audio' && <button type="button" className="vpt-btn" title="Add title at playhead" onClick={addTitle}>+ Title</button>}
        <button type="button" className="vpt-btn" title="Add shape layer at playhead" onClick={addShape}>+ Shape</button>
        <button type="button" className="vpt-btn" title="Add marker at playhead (M)" onClick={() => apply((p) => addMarker(p, playhead), 'Add marker')}><Flag size={13} /> Marker</button>
        {mode === 'full' && <button type="button" className="vpt-btn" title="Add a video track" onClick={() => apply((p) => addTrack(p, 'video').project, 'Add video track')}>+ V Track</button>}
        {mode === 'full' && <button type="button" className="vpt-btn" title="Add an audio track" onClick={() => apply((p) => addTrack(p, 'audio').project, 'Add audio track')}>+ A Track</button>}
        <span className="vpt-grow" />
        <button type="button" className={`vpt-btn ${snapping ? 'on' : ''}`} title="Toggle timeline snapping" aria-pressed={snapping} onClick={() => setSnapping(!snapping)}><Magnet size={13} /> Snap</button>
        <button type="button" className="vpt-btn" title="Zoom out (-)" onClick={() => setZoom(clamp(zoom / 1.25, 10, 360))}><ZoomOut size={13} /></button>
        <input className="vpt-zoom" type="range" min={10} max={360} step={1} value={zoom} aria-label="Timeline zoom" onChange={(e) => setZoom(Number(e.target.value))} />
        <button type="button" className="vpt-btn" title="Zoom in (+)" onClick={() => setZoom(clamp(zoom * 1.25, 10, 360))}><ZoomIn size={13} /></button>
        <span className="vpt-zoom-val">{Math.round(zoom)} px/s</span>
      </div>

      <div className="vpt-scroll" ref={scrollRef}>
        <div className="vpt-grid" style={{ width: HEAD + tlWidth }}>
          <div className="vpt-ruler-row">
            <div className="vpt-corner" style={{ width: HEAD }}><span>{fmtTc(playhead, fps)}</span><small>{mode === 'layers' ? 'Layers' : mode === 'audio' ? 'Audio tracks' : 'Video + Audio'}</small></div>
            <div className="vpt-ruler" ref={rulerRef} style={{ width: tlWidth }} onPointerDown={scrub} onPointerMove={scrubMove} title="Click or drag to move the playhead">
              {ticks.map((t) => <div key={t} className="vpt-tick" style={{ left: t * pps }}><span>{t >= 60 ? `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}` : `${t}s`}</span></div>)}
              {Array.from({ length: Math.ceil(tlWidth / Math.max(1, minor * pps)) }).map((_, i) => { const t = i * minor; if (ticks.some((x) => Math.abs(x - t) < 0.01)) return null; return <i key={i} className="vpt-minor" style={{ left: t * pps }} />; })}
              {project.markers.map((m) => <div key={m.id} className="vpt-marker" style={{ left: m.time * pps, background: m.color }} title={`${m.label} · ${fmtTc(m.time, fps)}`} onPointerDown={(e) => { e.stopPropagation(); setPlayhead(m.time); }}>{m.label.slice(0, 10)}</div>)}
              <div className="vpt-playhead-head" style={{ left: playhead * pps }} />
            </div>
          </div>
          {tracks.length === 0 && <div className="vpt-empty">No tracks in this view. Add a track or change workspace.</div>}
          {tracks.map((t) => (
            <div key={t.id} className={`vpt-track-row ${t.kind} ${t.hidden ? 'is-hidden' : ''}`} style={{ height: t.height, ['--track-color' as any]: t.color }}>
              <div className="vpt-head-sticky" style={{ width: HEAD }}><TrackHead t={t} /></div>
              <div className={`vpt-lane ${dropHint === t.id ? 'is-drop' : ''}`} data-lane-track={t.id} style={{ width: tlWidth, height: t.height }}
                onPointerDown={(e) => { if (e.target === e.currentTarget) { e.currentTarget.setPointerCapture(e.pointerId); setPlayhead(Math.round(Math.max(0, (e.clientX - e.currentTarget.getBoundingClientRect().left) / pps) * fps) / fps); select(null); } }}
                onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture?.(e.pointerId)) setPlayhead(Math.round(Math.max(0, (e.clientX - e.currentTarget.getBoundingClientRect().left) / pps) * fps) / fps); }}
                onDragOver={(e) => { if (e.dataTransfer.types.includes('application/x-vp-media') || e.dataTransfer.types.includes('text/plain')) { e.preventDefault(); setDropHint(t.id); } }}
                onDragLeave={() => setDropHint((h) => h === t.id ? null : h)} onDrop={(e) => onLaneDrop(e, t)}>
                {project.clips.filter((c) => c.trackId === t.id).map(clipVisual)}
                {drag && drag.moved && drag.previewTrackId === t.id && drag.previewTrackId !== drag.origTrackId && (() => { const c = getClip(project, drag.id); return c ? <div className="vpt-clip is-dragging is-ghost" style={{ left: drag.previewStart * pps, width: Math.max(8, drag.previewDur * pps), ['--clip-color' as any]: t.color }}><div className="vpt-clip-head"><span className="vpt-clip-name">{c.name}</span></div></div> : null; })()}
              </div>
            </div>
          ))}
          <div className="vpt-playhead-line" style={{ left: HEAD + playhead * pps }} />
        </div>
      </div>
      <div className="vpt-status">
        <span>{tracks.length} tracks · {project.clips.length} clips</span>
        <span>{project.precomps.length} nested · {project.markers.length} markers</span>
        <span>Drag clips to move · drag edges to trim · drag media from Project panel · right-click for clip menu</span>
      </div>

      {ctxMenu && (() => {
        const c = getClip(project, ctxMenu.clipId); if (!c) return null; const close = () => setCtxMenu(null);
        const item = (label: string, fn: () => void, danger = false) => <button type="button" key={label} className={danger ? 'danger' : ''} onClick={() => { close(); fn(); }}>{label}</button>;
        return (
          <div className="vpt-ctx" style={{ left: Math.min(window.innerWidth - 230, ctxMenu.x), top: Math.min(window.innerHeight - 300, ctxMenu.y) }} onClick={(e) => e.stopPropagation()}>
            <div className="vpt-ctx-title">{c.name}</div>
            {item('Split at playhead', doSplit)}
            {item('Duplicate', doDuplicate)}
            {c.kind === 'video' && item('Detach audio', () => detachAudio(c.id))}
            {item(selected.length > 1 ? 'Nest selected as sequence' : 'Create nested sequence from this clip', () => { const ids = selectedIds.includes(c.id) ? selectedIds : [c.id]; const r = createPrecomp(project, ids); if (r.error) { vp.toast.info(r.error); return; } apply(() => r.project, 'Create nested sequence'); })}
            {item('Group selected', () => apply((p) => groupClips(p, selectedIds.includes(c.id) ? selectedIds : [c.id]), 'Group clips'))}
            {item('Ungroup', () => apply((p) => ungroupClips(p, selected.length ? selected : [c.id]), 'Ungroup clips'))}
            {item('Link selected clips', () => { if (selected.length < 2) { vp.toast.info('Shift-click another clip first to link them.'); return; } apply((p) => linkClips(p, selected), 'Link clips'); })}
            {item('Add marker at clip start', () => apply((p) => addMarker(p, c.start, c.name), 'Add marker'))}
            {item('Move start to playhead', () => apply((p) => moveClip(p, c.id, playhead).project, 'Move clip to playhead'))}
            {item(selectedIds.length > 1 ? `Delete ${selectedIds.length} clips` : 'Delete', () => doDelete(false), true)}
            {item('Ripple delete', () => doDelete(true), true)}
          </div>
        );
      })()}
    </div>
  );
}
