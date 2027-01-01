import { useMemo, useState } from 'react';
import { Diamond, Plus, Trash2 } from 'lucide-react';
import { EFFECTS } from '../../lib/videoPro/catalog';
import { addShapeClip, addTitleClip, clamp, evalKeyframes, evaluateClip, fmtTc, getClip, removeKeyframe, r3, setKeyframe, uid } from '../../lib/videoPro/engine';
import type { Clip } from '../../lib/videoPro/types';
import { PanelFrame } from './Dock';
import { PreviewControls, PreviewStage } from './PreviewStage';
import { MediaPanel } from './MediaPanel';
import { TimelinePanel } from './TimelinePanel';
import { EffectControlsPanel, appendClipEffect } from './EffectPanels';
import { TextPanel, HistoryPanel } from './TextPanels';
import { AiPanel } from './AiPanel';
import { useVp } from './ctx';

const BASE_PROPS: { key: string; label: string; base: (c: Clip) => number; min: number; max: number }[] = [
  { key: 'opacity', label: 'Opacity', base: (c) => c.opacity ?? 1, min: 0, max: 1 },
  { key: 'scale', label: 'Scale', base: (c) => c.scale ?? 100, min: 5, max: 300 },
  { key: 'x', label: 'Position X', base: (c) => c.x ?? 0, min: -0.5, max: 1.5 },
  { key: 'y', label: 'Position Y', base: (c) => c.y ?? 0, min: -0.5, max: 1.5 },
  { key: 'rotation', label: 'Rotation', base: (c) => c.rotation ?? 0, min: -180, max: 180 },
  { key: 'volume', label: 'Volume', base: (c) => c.volume ?? 1, min: 0, max: 2 },
];

function propList(clip: Clip, defsMap: Map<string, any>) {
  const list: { key: string; label: string; base: number; min?: number; max?: number; fxUid?: string; fxKey?: string; step?: number }[] = BASE_PROPS.map((p) => ({ key: p.key, label: p.label, base: p.base(clip), min: p.min, max: p.max }));
  for (const inst of clip.effects) {
    const def = defsMap.get(inst.id); if (!def) continue;
    for (const pr of def.params) if ((pr.kind || 'range') === 'range') list.push({ key: `fx:${inst.uid}:${pr.key}`, label: `${def.label} · ${pr.label}`, base: Number(inst.params[pr.key] ?? pr.default), min: pr.min, max: pr.max, fxUid: inst.uid, fxKey: pr.key });
  }
  return list;
}

function AeCompPanel() {
  const vp = useVp(); const { project, apply, playhead, select, selectedId } = vp;
  const sel = getClip(project, selectedId);
  return (
    <div className="vpa-comp">
      <div className="vpa-comp-view"><PreviewStage showBadge={false} /></div>
      <PreviewControls compact />
      <div className="vpa-comp-bar">
        <button type="button" className="vpm-btn primary" onClick={() => { const r = addTitleClip(project, playhead); apply(() => r.project, 'New text layer'); select(r.clip.id); }}><Plus size={12} /> Text Layer</button>
        <button type="button" className="vpm-btn" onClick={() => { const r = addShapeClip(project, playhead); apply(() => r.project, 'New shape layer'); select(r.clip.id); }}><Plus size={12} /> Shape Layer</button>
        <span className="vpa-grow" />
        <span className="vpe-hint">{sel ? `Layer: ${sel.name} · ${fmtTc(playhead, project.fps)}` : 'Select a layer in the timeline'}</span>
      </div>
    </div>
  );
}

function GraphEditorPanel() {
  const vp = useVp(); const { project, apply, selectedId, playhead, defsMap, toast } = vp; const clip = getClip(project, selectedId);
  const props = clip ? propList(clip, defsMap) : []; const keyframed = props.filter((p) => (clip?.keyframes?.[p.key] || []).length > 0);
  const [propKey, setPropKey] = useState<string>(''); const [drag, setDrag] = useState<number | null>(null);
  if (!clip) return <div className="vpe-empty">Select a layer to edit animation curves. Keyframes on transform, opacity, volume and effect parameters appear in the Graph Editor.</div>;
  const currentKey = propKey && props.some((p) => p.key === propKey) ? propKey : (keyframed[0]?.key || props[0]?.key || 'opacity');
  const prop = props.find((p) => p.key === currentKey) || props[0]; const kfs = [...(clip.keyframes?.[currentKey] || [])].sort((a, b) => a.t - b.t);
  const local = clamp(playhead - clip.start, 0, clip.duration);
  const W = 560, H = 190, PAD = 26; const vals = kfs.map((k) => k.v); const vmin = Math.min(prop.base, ...vals), vmax = Math.max(prop.base, ...vals); const span = Math.max(1e-6, vmax - vmin); const lo = vmin - span * 0.15, hi = vmax + span * 0.15;
  const xOf = (t: number) => PAD + (t / Math.max(0.01, clip.duration)) * (W - PAD * 2); const yOf = (v: number) => PAD + (1 - (v - lo) / (hi - lo)) * (H - PAD * 2);
  const valAt = (t: number) => kfs.length ? evalKeyframes(kfs, t, prop.base) : prop.base;
  const sample: [number, number][] = []; for (let i = 0; i <= 80; i++) { const t = (i / 80) * clip.duration; sample.push([xOf(t), yOf(valAt(t))]); }
  const path = sample.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const svgRef = { current: null as SVGSVGElement | null };
  const setPoint = (idx: number, clientX: number, clientY: number, svgEl: SVGSVGElement | null) => {
    if (!kfs[idx]) return; const r = (svgEl || svgRef.current)?.getBoundingClientRect(); if (!r) return;
    const sx = (clientX - r.left) / r.width * W, sy = (clientY - r.top) / r.height * H;
    let nt = clamp(((sx - PAD) / (W - PAD * 2)) * clip.duration, 0, clip.duration); let nv = clamp(lo + (1 - (sy - PAD) / (H - PAD * 2)) * (hi - lo), prop.min !== undefined ? prop.min : -1e6, prop.max !== undefined ? prop.max : 1e6);
    const k = kfs[idx]; const list = (clip.keyframes[currentKey] || []).filter((x) => !(Math.abs(x.t - k.t) < 0.01 && Math.abs(x.v - k.v) < 1e-6)); list.push({ t: r3(nt), v: Number(nv.toFixed(4)) }); list.sort((a, b) => a.t - b.t);
    apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, keyframes: { ...c.keyframes, [currentKey]: list } } : c) }), 'Edit curve keyframe');
  };
  const addAtPlayhead = () => { if (Math.abs(local) < 0 || true) { apply((p) => setKeyframe(p, clip.id, currentKey, local, Number(valAt(local).toFixed(4))), 'Add keyframe'); toast.success(`Keyframe added at ${fmtTc(playhead, project.fps)} for ${prop.label}.`); } };
  const wiggle = () => {
    // Procedural wiggle generator: smooth pseudo-random motion stored as real keyframes.
    const base = prop.base; const dur = Math.max(0.4, clip.duration); const step = 0.08; const list: { t: number; v: number }[] = []; const seed = Math.random() * 10;
    for (let t = 0; t <= dur + 1e-6; t += step) { const tt = r3(Math.min(dur, t)); const w = Math.sin(tt * 9.1 + seed) * 0.55 + Math.sin(tt * 17.3 + seed * 2.1) * 0.3 + Math.sin(tt * 4.7 + seed * 0.7) * 0.15; const range = prop.max !== undefined && prop.min !== undefined ? (prop.max - prop.min) : 1; const amp = prop.key === 'rotation' ? 7 : prop.key === 'x' || prop.key === 'y' ? 0.035 : prop.key === 'scale' ? 6 : 0.12 * Math.max(1, base); list.push({ t: tt, v: Number(clamp(base + w * amp, prop.min ?? -1e6, prop.max ?? 1e6).toFixed(4)) }); void range; }
    apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, keyframes: { ...c.keyframes, [currentKey]: list } } : c) }), 'Procedural wiggle'); toast.success(`Procedural wiggle written as ${list.length} keyframes on ${prop.label}.`);
  };
  return (
    <div className="vpa-graph">
      <div className="vpa-graph-bar">
        <label>Property<select value={currentKey} onChange={(e) => setPropKey(e.target.value)} aria-label="Graph property">{props.map((p) => <option key={p.key} value={p.key}>{p.label}{(clip.keyframes?.[p.key] || []).length ? ` (${(clip.keyframes[p.key] || []).length} kf)` : ''}</option>)}</select></label>
        <button type="button" className="vpm-btn primary" onClick={addAtPlayhead}><Diamond size={11} /> Add keyframe at playhead</button>
        <button type="button" className="vpm-btn" title="Generate smooth procedural motion keyframes on this property" onClick={wiggle}>Procedural wiggle</button>
        <span className="vpa-grow" /><span className="vpe-hint">Value range {prop.min ?? '—'} … {prop.max ?? '—'} · {kfs.length} keyframes · drag points to reshape, double-click to delete</span>
      </div>
      <svg className="vpa-graph-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" ref={(el) => { svgRef.current = el; }} onPointerMove={(e) => { if (drag !== null) setPoint(drag, e.clientX, e.clientY, e.currentTarget); }} onPointerUp={() => setDrag(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map((u) => <g key={u} stroke="rgba(255,255,255,.08)" strokeWidth="1"><line x1={PAD + u * (W - PAD * 2)} y1={PAD} x2={PAD + u * (W - PAD * 2)} y2={H - PAD} /><line x1={PAD} y1={PAD + u * (H - PAD * 2)} x2={W - PAD} y2={PAD + u * (H - PAD * 2)} /></g>)}
        <line x1={xOf(local)} y1={PAD} x2={xOf(local)} y2={H - PAD} stroke="#f43f5e" strokeWidth="1.2" />
        <path d={path} fill="none" stroke="#22d3ee" strokeWidth="2" />
        {kfs.map((k, i) => <g key={i}><circle cx={xOf(k.t)} cy={yOf(k.v)} r="5" fill="#fff" stroke="#0891b2" strokeWidth="2" style={{ cursor: 'grab' }} onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget.ownerSVGElement as any)?.setPointerCapture?.(e.pointerId); setDrag(i); }} onDoubleClick={(e) => { e.stopPropagation(); apply((p) => removeKeyframe(p, clip.id, currentKey, k.t), 'Delete curve keyframe'); }} /></g>)}
        <text x={PAD} y={H - 6} fill="rgba(255,255,255,.45)" fontSize="10">0s</text><text x={W - PAD} y={H - 6} fill="rgba(255,255,255,.45)" fontSize="10" textAnchor="end">{clip.duration.toFixed(1)}s</text>
        <text x={4} y={PAD + 4} fill="rgba(255,255,255,.45)" fontSize="10">{hi.toFixed(2)}</text><text x={4} y={H - PAD} fill="rgba(255,255,255,.45)" fontSize="10">{lo.toFixed(2)}</text>
      </svg>
      {kfs.length === 0 && <div className="vpe-hint vpa-graph-hint">No keyframes on this property yet. Press “Add keyframe at playhead”, move the playhead, change the value in Effect Controls (or drag in this graph after adding two points), or use Procedural wiggle.</div>}
    </div>
  );
}

function KeyframeEditorPanel() {
  const vp = useVp(); const { project, apply, selectedId, defsMap } = vp; const clip = getClip(project, selectedId);
  if (!clip) return <div className="vpe-empty">Select a layer to list and edit its keyframes.</div>;
  const props = propList(clip, defsMap); const rows = props.filter((p) => (clip.keyframes?.[p.key] || []).length > 0);
  const update = (key: string, oldT: number, patch: Partial<{ t: number; v: number }>) => apply((p) => ({ ...p, clips: p.clips.map((c) => { if (c.id !== clip.id) return c; const list = (c.keyframes[key] || []).map((k) => Math.abs(k.t - oldT) < 0.015 ? { ...k, ...patch } : k).sort((a, b) => a.t - b.t); return { ...c, keyframes: { ...c.keyframes, [key]: list } }; }) }), 'Edit keyframe');
  return (
    <div className="vpa-kf">
      <div className="vpe-hint">{clip.name}: {rows.length} animated {rows.length === 1 ? 'property' : 'properties'}. Use the Graph Editor or Effect Controls to add keyframes.</div>
      {rows.map((p) => (
        <div key={p.key} className="vpa-kf-row">
          <div className="vpa-kf-label">{p.label}<span>{(clip.keyframes[p.key] || []).length} kf</span></div>
          <div className="vpa-kf-list">{(clip.keyframes[p.key] || []).slice().sort((a, b) => a.t - b.t).map((k, i) => (
            <span key={i} className="vpa-kf-chip"><input type="number" step={0.05} min={0} max={clip.duration} value={k.t} aria-label="Keyframe time" onChange={(e) => update(p.key, k.t, { t: clamp(Number(e.target.value) || 0, 0, clip.duration) })} /><input type="number" step={p.step ?? 0.01} value={k.v} aria-label="Keyframe value" onChange={(e) => update(p.key, k.t, { v: Number(e.target.value) || 0 })} /><button type="button" title="Delete keyframe" onClick={() => apply((pp) => removeKeyframe(pp, clip.id, p.key, k.t), 'Delete keyframe')}><Trash2 size={10} /></button></span>
          ))}</div>
        </div>
      ))}
      {rows.length === 0 && <div className="vpe-empty small">No keyframes yet. Add transform, opacity, volume or effect-parameter keyframes in Effect Controls, or use the Graph Editor.</div>}
    </div>
  );
}

function AeMotionPanel() {
  const vp = useVp(); const { project, apply, selectedId, defsMap, toast } = vp; const clip = getClip(project, selectedId); const vis = project.clips.filter((c) => ['video', 'image', 'title', 'shape', 'nested'].includes(c.kind));
  const add = (id: string) => { if (!clip) { toast.info('Select a layer first.'); return; } const def = EFFECTS.find((e) => e.id === id); if (!def) return; apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? appendClipEffect(c, def) : c) }), `Add ${def.label}`); toast.success(`${def.label} added to "${clip.name}". Edit parameters in Effect Controls; press the diamond to keyframe them.`); };
  const wiggleAll = () => { if (!clip) { toast.info('Select a layer first.'); return; } const dur = Math.max(0.5, clip.duration); const seed = Math.random() * 10; const xs: { t: number; v: number }[] = [], ys: { t: number; v: number }[] = [], rots: { t: number; v: number }[] = [];
    for (let t = 0; t <= dur + 1e-6; t += 0.1) { const tt = r3(Math.min(dur, t)); xs.push({ t: tt, v: r3(clamp((clip.x ?? 0) + 0.028 * (Math.sin(tt * 5.1 + seed) + 0.5 * Math.sin(tt * 11.7 + seed * 2)), 0, 0.75)) }); ys.push({ t: tt, v: r3(clamp((clip.y ?? 0) + 0.022 * (Math.sin(tt * 6.3 + seed * 1.3) + 0.5 * Math.sin(tt * 13.1 + seed)), 0, 0.8)) }); rots.push({ t: tt, v: Number((1.8 * Math.sin(tt * 7.7 + seed)).toFixed(2)) }); }
    apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, keyframes: { ...c.keyframes, x: xs, y: ys, rotation: rots } } : c) }), 'Procedural handheld wiggle'); toast.success(`Handheld wiggle keyframes added to "${clip.name}" (${xs.length} samples each for position and rotation).`); };
  const clearAnim = () => { if (!clip) return; apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, parentId: undefined, keyframes: Object.fromEntries(Object.entries(c.keyframes || {}).filter(([k]) => !['x', 'y', 'rotation', 'scale', 'opacity'].includes(k))) } : c) }), 'Clear transform animation'); };
  return (
    <div className="vpa-motion">
      <div className="vpe-hint">{clip ? <>Layer: <strong>{clip.name}</strong></> : 'Select a visual layer.'}</div>
      <h4>Effects & Masks</h4>
      <div className="vpa-ai-quick">
        <button type="button" className="vpm-btn" onClick={() => add('chroma_key_green')}>Chroma Key (Green)</button>
        <button type="button" className="vpm-btn" onClick={() => add('chroma_key_blue')}>Chroma Key (Blue)</button>
        <button type="button" className="vpm-btn" onClick={() => add('glow')}>Glow</button>
        <button type="button" className="vpm-btn" onClick={() => add('lens_flare')}>Lens Flare</button>
        <button type="button" className="vpm-btn" onClick={() => add('lens_distortion')}>Lens Distortion</button>
        <button type="button" className="vpm-btn" onClick={() => add('gaussian_blur')}>Gaussian Blur</button>
        <button type="button" className="vpm-btn" onClick={() => add('mask_rect')}>Rectangle Mask</button>
        <button type="button" className="vpm-btn" onClick={() => add('mask_ellipse')}>Ellipse Mask</button>
        <button type="button" className="vpm-btn" onClick={() => add('mask_wipe')}>Linear Wipe Mask</button>
      </div>
      <h4>Procedural Animation</h4>
      <div className="vpa-ai-quick"><button type="button" className="vpm-btn primary" onClick={wiggleAll}>Handheld wiggle → keyframes</button><button type="button" className="vpm-btn" onClick={clearAnim}>Clear transform keyframes</button></div>
      <h4>Parenting</h4>
      <label className="vpa-parent">Parent layer<select value={clip?.parentId || ''} aria-label="Parent layer" disabled={!clip} onChange={(e) => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip?.id ? { ...c, parentId: e.target.value || undefined } : c) }), 'Set parent layer')}><option value="">None</option>{vis.filter((c) => c.id !== clip?.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <div className="vpf-note">A child layer follows the parent layer's animated X/Y offsets. Masks, keyframed effect parameters and parenting render in the live preview. FFmpeg export flattens keyframes to the clip midpoint; use static masks, opacity, chroma key, glow, lighting and distortion effects in the final render. True camera solves, 3D extrusion and track mattes are not included.</div>
    </div>
  );
}

export function AeWorkspace() {
  return (
    <div className="vp-ws vp-ws-ae">
      <aside className="ae-left vp-col">
        <PanelFrame id="aeProject" title="Project" pad={false} bodyClass="vpd-fill"><MediaPanel /></PanelFrame>
        <PanelFrame id="aeTools" title="Shape & Text Tools" pad={false} bodyClass="vpd-fill"><TextPanel /></PanelFrame>
        <PanelFrame id="history" title="History" pad={false} bodyClass="vpd-fill"><HistoryPanel /></PanelFrame>
      </aside>
      <section className="ae-comp"><PanelFrame id="aePreview" title="Composition" pad={false} bodyClass="vpd-fill"><AeCompPanel /></PanelFrame></section>
      <section className="ae-graph"><PanelFrame id="aeGraph" title="Graph Editor" pad={false} bodyClass="vpd-fill"><GraphEditorPanel /></PanelFrame></section>
      <aside className="ae-right vp-col">
        <PanelFrame id="effectControls" title="Effect Controls" pad={false} bodyClass="vpd-fill"><EffectControlsPanel /></PanelFrame>
        <PanelFrame id="aeKeyframes" title="Keyframe Editor" pad={false} bodyClass="vpd-fill"><KeyframeEditorPanel /></PanelFrame>
        <PanelFrame id="aeMotion" title="VFX, Masks & Parenting" pad={false} bodyClass="vpd-fill"><AeMotionPanel /></PanelFrame>
        <PanelFrame id="ai" title="AI & Tracking" pad={false} bodyClass="vpd-fill"><AiPanel /></PanelFrame>
      </aside>
      <section className="ae-layers"><PanelFrame id="aeTimeline" title="Layer Timeline" pad={false} bodyClass="vpd-fill vpd-timeline"><TimelinePanel mode="layers" /></PanelFrame></section>
      <section className="ae-extra" />
    </div>
  );
}
