import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Download, RotateCcw, Save, Trash2, Upload } from 'lucide-react';
import { GRADE_PRESETS, applyGradePreset } from '../../lib/videoPro/catalog';
import { clamp, exportCubeLut, evaluateClip, getClip, getMedia, gradeCss, parseCubeToLut, r3 } from '../../lib/videoPro/engine';
import { downloadText } from '../../lib/videoPro/download';
import type { Clip, Grade, Keyframe } from '../../lib/videoPro/types';
import { useVp } from './ctx';

const CUSTOM_KEY = 'modus.videopro.gradepresets.v1';
type CustomGrade = { id: string; name: string; grade: Grade };
const loadCustom = (): CustomGrade[] => { try { const x = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };

function ColorWheel({ label, value, onChange }: { label: string; value: [number, number, number]; onChange: (v: [number, number, number]) => void }) {
  const ref = useRef<HTMLDivElement>(null); const drag = useRef(false);
  const max = 100; // -100..100 per channel encoded from puck position
  const x = (value[0] - value[2]) / 2 / max; // -1..1 mapped to radius
  const y = -(value[1] - (value[0] + value[2]) / 2) / max;
  const set = (e: React.PointerEvent | React.MouseEvent) => {
    const r = ref.current?.getBoundingClientRect(); if (!r) return; let dx = ((e.clientX - r.left) / r.width - 0.5) * 2, dy = -(((e.clientY - r.top) / r.height - 0.5) * 2); const len = Math.hypot(dx, dy); if (len > 0.92) { dx = (dx / len) * 0.92; dy = (dy / len) * 0.92; }
    const R = clamp(Math.round((dx + 0.5 * (Math.abs(dx) + Math.abs(dy)) * 0) * max), -max, max), G = clamp(Math.round(-dy * max), -max, max), B = clamp(Math.round((-dx * 0.5 - dy * 0.5) * max), -max, max);
    onChange([R, G, B]);
  };
  return (
    <div className="vpc-wheel-wrap">
      <div ref={ref} className="vpc-wheel" title={`${label} color wheel · drag to shift color`} onPointerDown={(e) => { drag.current = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); set(e); }} onPointerMove={(e) => { if (drag.current) set(e); }} onPointerUp={() => { drag.current = false; }}>
        <span className="vpc-wheel-puck" style={{ left: `${50 + x * 45}%`, top: `${50 + y * 45}%` }} />
      </div>
      <div className="vpc-wheel-label">{label}</div>
      <div className="vpc-wheel-rgb"><span>{value[0]}</span><span>{value[1]}</span><span>{value[2]}</span></div>
    </div>
  );
}

function CurveEditor({ curve, onChange }: { curve: { x: number; y: number }[]; onChange: (c: { x: number; y: number }[]) => void }) {
  const ref = useRef<SVGSVGElement>(null); const [dragIdx, setDragIdx] = useState<number | null>(null);
  const pts = curve.slice().sort((a, b) => a.x - b.x);
  const toSvg = (e: { clientX: number; clientY: number }) => { const r = ref.current!.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp(1 - (e.clientY - r.top) / r.height, 0, 1) }; };
  const move = (i: number, p: { x: number; y: number }) => { const next = curve.map((pt, idx) => idx === i ? { x: i === 0 ? 0 : i === curve.length - 1 ? 1 : Math.min(1 - (0.02 * (curve.length - 1 - i)), Math.max(0.02 * i, p.x)), y: p.y } : pt); onChange(next); };
  const onDown = (e: React.PointerEvent, i: number) => { e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId); setDragIdx(i); };
  const path = curve.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${(pt.x * 100).toFixed(2)} ${((1 - pt.y) * 100).toFixed(2)}`).join(' ');
  return (
    <div className="vpc-curve-wrap">
      <svg ref={ref} className="vpc-curve" viewBox="0 0 100 100" preserveAspectRatio="none" onPointerMove={(e) => { if (dragIdx !== null) move(dragIdx, toSvg(e)); }} onPointerUp={() => setDragIdx(null)} onClick={(e) => { if ((e.target as Element).tagName === 'rect' || (e.target as Element).classList.contains('vpc-curve-bg')) { const p = toSvg(e); const next = [...curve, { x: r3(p.x), y: r3(p.y) }].sort((a, b) => a.x - b.x); onChange(next); } }}>
        <rect className="vpc-curve-bg" x="0" y="0" width="100" height="100" fill="transparent" />
        {[20, 40, 60, 80].map((v) => <g key={v} stroke="rgba(255,255,255,.08)" strokeWidth="0.4"><line x1={v} y1="0" x2={v} y2="100" /><line x1="0" y1={v} x2="100" y2={v} /></g>)}
        <line x1="0" y1="100" x2="100" y2="0" stroke="rgba(255,255,255,.14)" strokeWidth="0.5" strokeDasharray="2 2" />
        <path d={path} fill="none" stroke="#a78bfa" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
        {curve.map((pt, i) => <circle key={i} cx={pt.x * 100} cy={(1 - pt.y) * 100} r="2.4" fill="#fff" stroke="#7c3aed" strokeWidth="1" style={{ cursor: 'grab' }} onPointerDown={(e) => onDown(e, i)} onDoubleClick={(e) => { e.stopPropagation(); if (curve.length > 2 && i !== 0 && i !== curve.length - 1) onChange(curve.filter((_, idx) => idx !== i)); }} />)}
      </svg>
      <div className="vpc-curve-foot"><span>Click to add a point · drag to shape · double-click a point to remove</span><button type="button" className="vpm-btn" onClick={() => onChange([{ x: 0, y: 0 }, { x: 0.25, y: 0.25 }, { x: 0.5, y: 0.5 }, { x: 0.75, y: 0.75 }, { x: 1, y: 1 }])}><RotateCcw size={11} /> Reset</button></div>
    </div>
  );
}

function gradeToCube(g: Grade, size = 17): string {
  const out = [`TITLE "MODUS Grade"`, `LUT_3D_SIZE ${size}`];
  const lut = (v: number) => {
    v = clamp(v, 0, 1);
    const c = 1 + g.contrast / 100; v = (v - 0.5) * c + 0.5 + (g.exposure * 0.45 + g.shadows * 0.12 + g.highlights * 0.08) / 100;
    v = clamp(v, 0, 1); const s = clamp(1 + g.saturation / 100 + g.vibrance / 180, 0, 3);
    return s;
  };
  for (let b = 0; b < size; b++) for (let gg = 0; gg < size; gg++) for (let r = 0; r < size; r++) {
    let R = r / (size - 1), G = gg / (size - 1), B = b / (size - 1); const s = lut(R);
    // build new value keeping saturation multiplier across channels
    const f = (v: number, ch: 'r' | 'g' | 'b') => {
      let x = (v - 0.5) * (1 + g.contrast / 100) + 0.5 + (g.exposure * 0.45 + g.shadows * 0.15 + g.highlights * 0.08 + (ch === 'r' ? g.selective.reds : ch === 'g' ? g.selective.greens : g.selective.blues) * 0.12) / 100;
      if (ch === 'r') x += (g.temperature / 280 + g.wheelGain[0] / 250 + g.wheelLift[0] / 300) * 0.35;
      if (ch === 'g') x += (g.tint / 280 + g.wheelGain[1] / 250 + g.wheelLift[1] / 300) * 0.35;
      if (ch === 'b') x += (-g.temperature / 280 + g.wheelGain[2] / 250 + g.wheelLift[2] / 300) * 0.35;
      return x;
    };
    let rr = f(R, 'r'), gr = f(G, 'g'), br = f(B, 'b'); const luma = 0.2126 * rr + 0.7152 * gr + 0.0722 * br; rr = luma + (rr - luma) * s; gr = luma + (gr - luma) * s; br = luma + (br - luma) * s;
    out.push(`${clamp(rr, 0, 1).toFixed(6)} ${clamp(gr, 0, 1).toFixed(6)} ${clamp(br, 0, 1).toFixed(6)}`);
  }
  return out.join('\n') + '\n';
}

export function ColorPanel() {
  const vp = useVp(); const { project, apply, selectedId, defsMap, toast, gradeBypass, setGradeBypass } = vp;
  const clip = getClip(project, selectedId);
  const [customs, setCustoms] = useState<CustomGrade[]>(loadCustom); const [name, setName] = useState(''); const lutRef = useRef<HTMLInputElement>(null);
  const sortedCurve = useMemo(() => (clip?.grade.curve || []).map((p, i) => ({ p, i })).sort((a, b) => a.p.x - b.p.x).map((x) => x.p), [clip?.grade.curve]);
  if (!clip) return <div className="vpe-empty">Select a video, image or title clip to grade it. Use the Color workspace panel beside the Program monitor and scopes.</div>;
  const g = clip.grade;
  const setGrade = (patch: Partial<Grade>, label = 'Color grade') => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, grade: { ...c.grade, ...patch } } : c) }), label);
  const saveCustom = () => { const nm = name.trim() || `Grade ${customs.length + 1}`; const next = [{ id: 'cg_' + Math.random().toString(36).slice(2, 8), name: nm, grade: JSON.parse(JSON.stringify(clip.grade)) }, ...customs]; setCustoms(next); try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(next)); } catch {} setName(''); toast.success(`Saved grading preset "${nm}".`); };
  const Slider = ({ label, k, min, max, step = 1, unit = '' }: { label: string; k: keyof Grade; min: number; max: number; step?: number; unit?: string }) => (
    <div className="vpc-row"><label>{label}</label><input type="range" min={min} max={max} step={step} value={Number((g as any)[k] ?? 0)} aria-label={label} onChange={(e) => setGrade({ [k]: Number(e.target.value) } as any, label)} /><span>{Math.round(Number((g as any)[k] ?? 0) * 100) / 100}{unit}</span></div>
  );
  const lutList = Object.entries(project.luts);
  return (
    <div className="vpc-root">
      <div className="vpc-top">
        <div className="vpc-clipname"><strong>{clip.name}</strong><span>Color grading · {clip.kind}</span></div>
        <button type="button" className={`vpm-btn ${gradeBypass ? 'on' : ''}`} title="Toggle before/after grade bypass in the Program monitor" aria-pressed={gradeBypass} onClick={() => setGradeBypass(!gradeBypass)}><ArrowLeftRight size={12} /> Before / After {gradeBypass ? '(showing before)' : ''}</button>
        <button type="button" className="vpm-btn" title="Reset grade to neutral" onClick={() => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, grade: { ...g, exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, temperature: 0, tint: 0, saturation: 0, vibrance: 0, wheelLift: [0, 0, 0], wheelGamma: [0, 0, 0], wheelGain: [0, 0, 0], hslHue: 0, hslSat: 0, selective: { reds: 0, yellows: 0, greens: 0, cyans: 0, blues: 0, magentas: 0 }, lutId: undefined, curve: [{ x: 0, y: 0 }, { x: 0.25, y: 0.25 }, { x: 0.5, y: 0.5 }, { x: 0.75, y: 0.75 }, { x: 1, y: 1 }] } } : c) }), 'Reset grade')}><RotateCcw size={12} /> Reset</button>
      </div>
      <div className="vpc-scroll">
        <section className="vpc-sec">
          <h4>Grading Presets</h4>
          <div className="vpc-presets">{GRADE_PRESETS.map((pr) => <button type="button" key={pr.id} className="vpc-preset" onClick={() => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, grade: applyGradePreset(c.grade, pr.grade) } : c) }), `Grade preset ${pr.label}`)}>{pr.label}</button>)}</div>
          {customs.length > 0 && <div className="vpc-presets">{customs.map((c) => <span key={c.id} className="vpc-preset custom"><button type="button" onClick={() => apply((p) => ({ ...p, clips: p.clips.map((x) => x.id === clip.id ? { ...x, grade: { ...c.grade } } : x) }), `Custom grade ${c.name}`)}>{c.name}</button><button type="button" title="Delete custom preset" onClick={() => { const next = customs.filter((x) => x.id !== c.id); setCustoms(next); localStorage.setItem(CUSTOM_KEY, JSON.stringify(next)); }}><Trash2 size={10} /></button></span>)}</div>}
          <div className="vpc-save"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Save current grade as preset…" aria-label="Custom grade preset name" /><button type="button" className="vpm-btn primary" onClick={saveCustom}><Save size={12} /> Save</button></div>
        </section>
        <section className="vpc-sec">
          <h4>Basic Correction</h4>
          <div className="vpc-grid2">
            <Slider label="Exposure" k="exposure" min={-100} max={100} />
            <Slider label="Contrast" k="contrast" min={-100} max={100} />
            <Slider label="Highlights" k="highlights" min={-100} max={100} />
            <Slider label="Shadows" k="shadows" min={-100} max={100} />
            <Slider label="Whites" k="whites" min={-100} max={100} />
            <Slider label="Blacks" k="blacks" min={-100} max={100} />
            <Slider label="Temperature" k="temperature" min={-100} max={100} />
            <Slider label="Tint" k="tint" min={-100} max={100} />
            <Slider label="Saturation" k="saturation" min={-100} max={100} />
            <Slider label="Vibrance" k="vibrance" min={-100} max={100} />
          </div>
        </section>
        <section className="vpc-sec">
          <h4>Color Wheels</h4>
          <div className="vpc-wheels">
            <ColorWheel label="Lift (shadows)" value={g.wheelLift} onChange={(v) => setGrade({ wheelLift: v }, 'Lift wheel')} />
            <ColorWheel label="Gamma (midtones)" value={g.wheelGamma} onChange={(v) => setGrade({ wheelGamma: v }, 'Gamma wheel')} />
            <ColorWheel label="Gain (highlights)" value={g.wheelGain} onChange={(v) => setGrade({ wheelGain: v }, 'Gain wheel')} />
          </div>
        </section>
        <section className="vpc-sec">
          <h4>Curves</h4>
          <CurveEditor curve={clip.grade.curve} onChange={(c) => setGrade({ curve: c }, 'Curves')} />
        </section>
        <section className="vpc-sec">
          <h4>HSL & Selective Color</h4>
          <div className="vpc-grid2"><Slider label="Hue" k="hslHue" min={-180} max={180} unit="°" /><Slider label="Saturation (HSL)" k="hslSat" min={-100} max={100} /></div>
          <div className="vpc-grid3">{([['reds', 'Reds'], ['yellows', 'Yellows'], ['greens', 'Greens'], ['cyans', 'Cyans'], ['blues', 'Blues'], ['magentas', 'Magentas']] as const).map(([k, label]) => (
            <div className="vpc-row" key={k}><label>{label}</label><input type="range" min={-100} max={100} value={g.selective[k]} aria-label={`Selective ${label}`} onChange={(e) => setGrade({ selective: { ...g.selective, [k]: Number(e.target.value) } }, `Selective ${label}`)} /><span>{g.selective[k]}</span></div>
          ))}</div>
        </section>
        <section className="vpc-sec">
          <h4>LUTs (.cube)</h4>
          <div className="vpc-lut-row">
            <select value={g.lutId || ''} aria-label="Apply LUT" onChange={(e) => setGrade({ lutId: e.target.value || undefined }, 'Apply LUT')}><option value="">No LUT</option>{lutList.map(([id, l]) => <option key={id} value={id}>{l.name} · {l.size}³</option>)}</select>
            <button type="button" className="vpm-btn" onClick={() => lutRef.current?.click()}><Upload size={12} /> Import .cube</button>
            <input ref={lutRef} type="file" accept=".cube" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { const lut = parseCubeToLut(f.name.replace(/\.cube$/i, ''), await f.text()); apply((p) => ({ ...p, luts: { ...p.luts, [lut.id]: { name: lut.name, size: lut.size, data: lut.data } }, clips: p.clips.map((c) => c.id === clip.id ? { ...c, grade: { ...c.grade, lutId: lut.id } } : c) }), 'Import LUT'); toast.success(`Imported ${lut.name} (${lut.size}³) and applied it. Export applies it with FFmpeg lut3d; the live preview shows a CSS approximation.`); } catch (err: any) { toast.error(err?.message || 'Could not import the LUT.'); } }} />
            {g.lutId && project.luts[g.lutId] && <button type="button" className="vpm-btn" onClick={() => downloadText(`${project.luts[g.lutId!].name || 'lut'}.cube`, exportCubeLut(project.luts[g.lutId!]), 'text/plain')}><Download size={12} /> Export LUT</button>}
            <button type="button" className="vpm-btn" title="Download a .cube approximation of the current grade" onClick={() => downloadText(`${clip.name.replace(/[^\w-]+/g, '_')}_grade.cube`, gradeToCube(g), 'text/plain')}><Download size={12} /> Current grade .cube</button>
          </div>
          <span className="vpf-note">LUT preview uses the clip's filter approximation. The FFmpeg export loads the 3D LUT with lut3d. Grade CSS used in scopes: {gradeCss(g) || 'neutral'}</span>
        </section>
      </div>
    </div>
  );
}

// ---------- Scopes ----------
type ScopeKind = 'waveform' | 'parade' | 'vectorscope' | 'histogram';
export function ScopesPanel() {
  const vp = useVp(); const { project, playhead, defsMap } = vp; const [kind, setKind] = useState<ScopeKind>('waveform'); const [status, setStatus] = useState('Sampling frame…');
  const canvasRef = useRef<HTMLCanvasElement>(null); const imageRef = useRef<ImageData | null>(null); const [tick, setTick] = useState(0);
  const base = useMemo(() => {
    const vt = project.tracks.filter((t) => t.kind === 'video' && !t.hidden); if (!vt.length) return null; const anySolo = vt.some((t) => t.solo); const ok = vt.filter((t) => anySolo ? t.solo : true).sort((a, b) => a.order - b.order);
    for (const t of ok) { const c = project.clips.find((x) => x.trackId === t.id && ['video', 'image', 'nested'].includes(x.kind) && playhead >= x.start && playhead < x.start + x.duration); if (c) return c; }
    return null;
  }, [project, playhead]);

  // Sample the frame from the base clip at reduced size with CSS filters applied.
  useEffect(() => {
    let cancelled = false; const SW = 160, SH = 90;
    const drawSample = async () => {
      if (!base) { imageRef.current = null; setStatus('No video at playhead'); setTick((x) => x + 1); return; }
      const media = getMedia(project, base.assetId); const url = media?.proxyFileUrl || media?.fileUrl; if (!url) { imageRef.current = null; setStatus('Base clip has no image (title, shape or nested)'); setTick((x) => x + 1); return; }
      const local = clamp(playhead - base.start, 0, base.duration); const ev = evaluateClip(base, local, defsMap, project);
      const cv = document.createElement('canvas'); cv.width = SW; cv.height = SH; const g = cv.getContext('2d', { willReadFrequently: true }); if (!g) return;
      g.fillStyle = '#000'; g.fillRect(0, 0, SW, SH); try { g.filter = ev.css || 'none'; } catch {}
      try {
        if (base.kind === 'image' || base.assetKind === 'gif' || base.assetKind === 'image') { const img = new Image(); img.crossOrigin = 'anonymous'; img.src = url; await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('load')); }); const sc = Math.min(SW / img.naturalWidth, SH / img.naturalHeight); const dw = img.naturalWidth * sc, dh = img.naturalHeight * sc; g.drawImage(img, (SW - dw) / 2, (SH - dh) / 2, dw, dh); }
        else { const v = document.createElement('video'); v.muted = true; v.src = url; v.preload = 'auto'; await new Promise<void>((res, rej) => { const to = setTimeout(() => rej(new Error('timeout')), 2500); v.onloadeddata = () => { clearTimeout(to); res(); }; v.onerror = () => { clearTimeout(to); rej(new Error('load')); }; }); v.currentTime = clamp(base.inPoint + local * (base.speed || 1), 0, Math.max(0, (media?.duration || 0) - 0.03)); await new Promise<void>((res) => { const to = setTimeout(res, 1200); v.onseeked = () => { clearTimeout(to); res(); }; }); const sc = Math.min(SW / (v.videoWidth || SW), SH / (v.videoHeight || SH)); const dw = (v.videoWidth || SW) * sc, dh = (v.videoHeight || SH) * sc; g.drawImage(v, (SW - dw) / 2, (SH - dh) / 2, dw, dh); }
        if (cancelled) return; imageRef.current = g.getImageData(0, 0, SW, SH); setStatus(`${base.name} · ${SW}×${SH} sample${ev.css ? ' · filters applied' : ''}`); setTick((x) => x + 1);
      } catch { if (cancelled) return; try { imageRef.current = g.getImageData(0, 0, SW, SH); setStatus(`${base.name} · raw frame sample`); } catch { imageRef.current = null; } setTick((x) => x + 1); }
    };
    const timer = setTimeout(drawSample, 90); return () => { cancelled = true; clearTimeout(timer); };
  }, [base?.id, base?.inPoint, base?.speed, base?.duration, playhead, project, defsMap]);

  useEffect(() => {
    const cv = canvasRef.current; if (!cv) return; const dpr = Math.min(2, window.devicePixelRatio || 1); const W = cv.clientWidth || 460, H = cv.clientHeight || 220; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); const ctx = cv.getContext('2d'); if (!ctx) return; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#070a12'; ctx.fillRect(0, 0, W, H); const img = imageRef.current;
    if (!img) { ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.font = '12px Arial'; ctx.textAlign = 'center'; ctx.fillText('No scope data. Move the playhead onto a video or image clip.', W / 2, H / 2); return; }
    const d = img.data, sw = img.width, sh = img.height;
    if (kind === 'histogram') {
      const hist = [new Float32Array(256), new Float32Array(256), new Float32Array(256), new Float32Array(256)]; const max = d.length / 4;
      for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2]; hist[0][r]++; hist[1][g]++; hist[2][b]++; hist[3][Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)]++; }
      const peak = Math.max(...hist.flatMap((h) => [...h].map((v) => v))) || 1; const colors = ['rgba(255,70,70,.75)', 'rgba(70,255,120,.75)', 'rgba(80,140,255,.75)', 'rgba(255,255,255,.65)'];
      ctx.strokeStyle = 'rgba(255,255,255,.08)'; for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo((W * i) / 4, 0); ctx.lineTo((W * i) / 4, H); ctx.stroke(); }
      hist.forEach((h, hi) => { ctx.beginPath(); ctx.moveTo(0, H); for (let x = 0; x < 256; x++) { const px = (x / 255) * W; const norm = Math.pow(h[x] / peak, 0.45); ctx.lineTo(px, H - norm * (H - 12)); } ctx.lineTo(W, H); ctx.strokeStyle = colors[hi]; ctx.lineWidth = hi === 3 ? 1 : 1.4; ctx.stroke(); });
    } else if (kind === 'waveform' || kind === 'parade') {
      const panels = kind === 'parade' ? 3 : 1; const pw = W / panels; ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.font = '10px monospace'; ctx.textAlign = 'left';
      for (let p = 0; p < panels; p++) { ctx.strokeStyle = 'rgba(255,255,255,.07)'; for (let i = 0; i <= 4; i++) { ctx.beginPath(); ctx.moveTo(p * pw, (H * i) / 4); ctx.lineTo((p + 1) * pw, (H * i) / 4); ctx.stroke(); } ctx.fillText(kind === 'parade' ? ['R', 'G', 'B'][p] : 'IRE 100 / 50 / 0', p * pw + 5, 12); }
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { const i = (y * sw + x) * 4; for (let p = 0; p < panels; p++) { const v = kind === 'parade' ? d[i + p] : Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]); const px = p * pw + (x / sw) * pw, py = H - (v / 255) * (H - 4) - 2; ctx.fillStyle = kind === 'parade' ? (p === 0 ? 'rgba(255,80,80,.30)' : p === 1 ? 'rgba(80,255,130,.30)' : 'rgba(100,150,255,.30)') : `rgba(140,240,200,${(0.12 + v / 600).toFixed(2)})`; ctx.fillRect(px, py, 1, 1); } }
    } else {
      // Vectorscope: draw Cb/Cr points around a circle with color targets.
      const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.43; ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 1; [1, 0.75, 0.5, 0.25].forEach((k) => { ctx.beginPath(); ctx.arc(cx, cy, R * k, 0, Math.PI * 2); ctx.stroke(); }); ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();
      const targets: [string, number, number][] = [['R', 0.63, -0.40], ['Mg', 0.41, 0.56], ['B', -0.15, 0.86], ['Cy', -0.5, 0.5], ['G', -0.59, -0.59], ['Yl', 0.3, 0.6]].map(([n, u, v]) => [n as string, u as number, v as number]);
      // Standard vectorscope target angles (Cb horizontal, Cr vertical): approximate target positions in unit disk.
      const realTargets: [string, number, number][] = [['R', 0.71, -0.42], ['Mg', 0.42, 0.56], ['B', -0.36, 0.78], ['Cy', -0.72, 0.42], ['G', -0.6, -0.6], ['Yl', 0.6, 0.6]];
      void targets;
      ctx.font = '10px Arial'; ctx.textAlign = 'center';
      for (const [n, u, v] of realTargets) { const tx = cx + u * R, ty = cy - v * R; ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillText(n, tx, ty - 8); ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.strokeRect(tx - 7, ty - 7, 14, 14); }
      for (let y = 0; y < sh; y += 1) for (let x = 0; x < sw; x += 1) { const i = (y * sw + x) * 4; const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255; const cb = -0.168736 * r - 0.331264 * g + 0.5 * b; const cr = 0.5 * r - 0.418688 * g - 0.081312 * b; const px = cx + (cb * 1.9) * R, py = cy - (cr * 1.9) * R; ctx.fillStyle = `rgba(${d[i]},${d[i + 1]},${d[i + 2]},.32)`; ctx.fillRect(px, py, 1.4, 1.4); }
      ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fillRect(cx - 2, cy - 2, 4, 4);
    }
  }, [kind, tick]);

  return (
    <div className="vps-root">
      <div className="vps-tabs">{(['waveform', 'parade', 'vectorscope', 'histogram'] as ScopeKind[]).map((k) => <button type="button" key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{k === 'parade' ? 'RGB Parade' : k === 'waveform' ? 'Waveform' : k === 'vectorscope' ? 'Vectorscope' : 'Histogram'}</button>)}</div>
      <div className="vps-canvas-wrap"><canvas ref={canvasRef} className="vps-canvas" /></div>
      <div className="vps-status">{status}</div>
    </div>
  );
}
