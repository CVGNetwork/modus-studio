import { useEffect, useMemo, useRef, useState } from 'react';
import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import { ChevronLeft, ChevronRight, Download, Film, Image as ImageIcon, Pause, Play, Plus, Save, Trash2 } from 'lucide-react';
import { DEFAULT_SYMBOLS } from '../../lib/videoPro/catalog';
import { addShapeClip, addTitleClip, clamp, fmtTc, getClip, r3, setKeyframe, uid } from '../../lib/videoPro/engine';
import { downloadBlob } from '../../lib/videoPro/download';
import type { AnimateSymbol } from '../../lib/videoPro/types';
import { PanelFrame } from './Dock';
import { TimelinePanel } from './TimelinePanel';
import { TextPanel } from './TextPanels';
import { useVp } from './ctx';

const FW = 480, FH = 270;

function SymbolSvg({ symbol, size = 46 }: { symbol: AnimateSymbol; size?: number }) {
  if (symbol.kind !== 'shape') return <span className="an-sym-text" style={{ color: symbol.color, fontSize: size * 0.6 }}>{symbol.content === 'heart' ? '♥' : symbol.content === 'bolt' ? 'ϟ' : symbol.content.slice(0, 1)}</span>;
  const c = symbol.color; const common = { fill: c, stroke: 'rgba(0,0,0,.25)', strokeWidth: 1.5 };
  return (
    <svg width={size} height={size} viewBox="0 0 48 48">
      {symbol.content === 'star' && <polygon points="24,3 30,17 45,18 33,28 37,44 24,35 11,44 15,28 3,18 18,17" {...common} />}
      {symbol.content === 'heart' && <path d="M24 42 C6 30 4 18 11 11 C17 5 24 10 24 15 C24 10 31 5 37 11 C44 18 42 30 24 42 Z" {...common} />}
      {symbol.content === 'bolt' && <polygon points="27,2 8,28 21,28 17,46 40,19 26,19" {...common} />}
      {symbol.content === 'circle' && <circle cx="24" cy="24" r="19" {...common} />}
      {symbol.content === 'triangle' && <polygon points="24,5 44,42 4,42" {...common} />}
      {symbol.content === 'arrow' && <polygon points="4,18 28,18 28,6 46,24 28,42 28,30 4,30" {...common} />}
      {!['star', 'heart', 'bolt', 'circle', 'triangle', 'arrow'].includes(symbol.content) && <rect x="6" y="6" width="36" height="36" rx="7" {...common} />}
    </svg>
  );
}
function symbolShape(s: AnimateSymbol): 'rect' | 'ellipse' | 'triangle' | 'line' {
  if (s.content === 'circle' || s.content === 'heart') return 'ellipse'; if (s.content === 'triangle' || s.content === 'star' || s.content === 'bolt') return 'triangle'; if (s.content === 'arrow') return 'line'; return 'rect';
}

function FlipbookStage({ cur, setCur, playing, drawTool, brushColor, brushSize, onCommit }: { cur: number; setCur: (n: number) => void; playing: boolean; drawTool: 'pen' | 'eraser'; brushColor: string; brushSize: number; onCommit: (dataUrl: string) => void }) {
  const vp = useVp(); const { project, selectedId, defsMap } = vp; const anim = project.animate; const frames = anim.frames || [];
  const drawRef = useRef<HTMLCanvasElement>(null); const drawing = useRef(false); const last = useRef<{ x: number; y: number } | null>(null);
  const clearOverlay = () => { const cv = drawRef.current; if (!cv) return; const g = cv.getContext('2d'); g?.clearRect(0, 0, FW, FH); };
  useEffect(() => { clearOverlay(); }, [cur, frames.length]);
  const pos = (e: React.PointerEvent) => { const r = drawRef.current!.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * FW, y: ((e.clientY - r.top) / r.height) * FH }; };
  const down = (e: React.PointerEvent) => { if (playing) return; e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drawing.current = true; last.current = pos(e); const g = drawRef.current!.getContext('2d')!; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = drawTool === 'eraser' ? brushSize * 2.2 : brushSize; g.strokeStyle = brushColor; g.globalCompositeOperation = drawTool === 'eraser' ? 'destination-out' : 'source-over'; g.beginPath(); const p = last.current; g.arc(p.x, p.y, Math.max(0.5, g.lineWidth / 2), 0, Math.PI * 2); g.fillStyle = brushColor; if (drawTool !== 'eraser') g.fill(); };
  const move = (e: React.PointerEvent) => { if (!drawing.current) return; const p = pos(e); const g = drawRef.current!.getContext('2d')!; g.beginPath(); g.moveTo(last.current!.x, last.current!.y); g.lineTo(p.x, p.y); g.stroke(); last.current = p; };
  const up = () => {
    if (!drawing.current) return; drawing.current = false; last.current = null;
    const base = document.createElement('canvas'); base.width = FW; base.height = FH; const g = base.getContext('2d')!; g.fillStyle = '#0b1020'; g.fillRect(0, 0, FW, FH);
    const finish = () => { g.drawImage(drawRef.current!, 0, 0); onCommit(base.toDataURL('image/png')); clearOverlay(); };
    if (frames[cur]) { const img = new Image(); img.onload = () => { g.drawImage(img, 0, 0, FW, FH); finish(); }; img.onerror = finish; img.src = frames[cur]; } else finish();
  };
  // Onion skins
  const onion = anim.onionSkin && !playing; const prev = onion ? frames.slice(Math.max(0, cur - (anim.onionPrev || 1)), cur) : []; const next = onion ? frames.slice(cur + 1, cur + 1 + (anim.onionNext || 1)) : [];
  // Motion path overlay for selected vector shape
  const sel = getClip(project, selectedId); const path = useMemo(() => { if (!sel || !sel.kind || !['title', 'shape'].includes(sel.kind)) return null; const xs = sel.keyframes?.x || [], ys = sel.keyframes?.y || []; if (xs.length < 2 && ys.length < 2) return null; const pts: string[] = []; for (let i = 0; i <= 30; i++) { const t = (i / 30) * sel.duration; const vx = xs.length ? evalKf(xs, t, sel.x ?? 0) : (sel.x ?? 0), vy = ys.length ? evalKf(ys, t, sel.y ?? 0) : (sel.y ?? 0); pts.push(`${((vx + 0.15) * 100).toFixed(2)},${((vy + 0.25) * 100).toFixed(2)}`); } return pts.join(' '); }, [sel]);
  return (
    <div className="an-stage-wrap">
      <div className="an-stage" style={{ aspectRatio: `${FW} / ${FH}` }}>
        {prev.map((src, i) => <img key={`p${i}`} src={src} className="an-onion prev" alt="" draggable={false} style={{ opacity: 0.34 - i * 0.12 }} />)}
        {next.map((src, i) => <img key={`n${i}`} src={src} className="an-onion next" alt="" draggable={false} style={{ opacity: 0.24 - i * 0.1 }} />)}
        {frames[cur] ? <img src={frames[cur]} className="an-frame-img" alt="" draggable={false} /> : <div className="an-blank">{frames.length === 0 ? 'Blank flipbook — draw on the stage to create frame 1' : 'Blank frame'}</div>}
        <canvas ref={drawRef} width={FW} height={FH} className="an-draw" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
        {path && <svg className="an-motion-path" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points={path} fill="none" stroke="#f472b6" strokeWidth="0.5" strokeDasharray="1.4 1.1" vectorEffect="non-scaling-stroke" /></svg>}
        <div className="an-stage-badge">Frame {frames.length ? cur + 1 : 0} / {frames.length} · {FW}×{FH} · {anim.fps} fps{onion ? ' · onion skin' : ''}</div>
      </div>
    </div>
  );
}
function evalKf(list: { t: number; v: number }[], t: number, fb: number) { if (!list.length) return fb; const s = [...list].sort((a, b) => a.t - b.t); if (t <= s[0].t) return s[0].v; if (t >= s[s.length - 1].t) return s[s.length - 1].v; for (let i = 0; i < s.length - 1; i++) if (t >= s[i].t && t <= s[i + 1].t) { const u = (t - s[i].t) / Math.max(1e-6, s[i + 1].t - s[i].t); return s[i].v + (s[i + 1].v - s[i].v) * u; } return fb; }

export function AnimateWorkspace() {
  const vp = useVp(); const { project, apply, playhead, selectedId, select, toast, goEncode, duration } = vp; const anim = project.animate; const frames = anim.frames || [];
  const [cur, setCur] = useState(0); const [playing, setPlaying] = useState(false); const [tool, setTool] = useState<'pen' | 'eraser'>('pen'); const [color, setColor] = useState('#f472b6'); const [size, setSize] = useState(8);
  const [symName, setSymName] = useState(''); const [symIcon, setSymIcon] = useState('star'); const [symColor, setSymColor] = useState('#38bdf8'); const [target, setTarget] = useState({ x: 0.6, y: 0.3, scale: 100, rotation: 0 }); const [exporting, setExporting] = useState('');
  const symbols = anim.symbols.length ? anim.symbols : DEFAULT_SYMBOLS; const sel = getClip(project, selectedId);
  const setAnim = (patch: Partial<typeof anim>, label = 'Animate edit') => apply((p) => ({ ...p, animate: { ...p.animate, ...patch } }), label);
  useEffect(() => { if (cur >= Math.max(1, frames.length)) setCur(Math.max(0, frames.length - 1)); }, [frames.length, cur]);
  useEffect(() => { if (!playing) return; const ms = Math.max(40, Math.round(1000 / Math.max(1, anim.fps || 12))); const iv = setInterval(() => setCur((c) => frames.length ? (c + 1) % frames.length : 0), ms); return () => clearInterval(iv); }, [playing, anim.fps, frames.length]);
  useEffect(() => { if (frames.length <= 1 && playing) setPlaying(false); }, [frames.length, playing]);
  const commitDrawing = (dataUrl: string) => { const next = [...frames]; if (next.length === 0) next.push(dataUrl); else next[cur] = dataUrl; setAnim({ frames: next, currentFrame: cur }, next.length === 1 && !frames.length ? 'Draw frame 1' : 'Draw on frame'); };
  const addFrame = (blank = false) => { if (frames.length >= 48) { toast.info('Flipbook is limited to 48 frames for browser storage.'); return; } const blankUrl = blank || !frames[cur] ? blankFrame() : frames[cur]; const next = [...frames]; const at = frames.length ? cur + 1 : 0; next.splice(at, 0, blankUrl); setAnim({ frames: next }, 'Add frame'); setCur(at); };
  const deleteFrame = (i: number) => { if (!frames.length) return; const next = frames.filter((_, idx) => idx !== i); setAnim({ frames: next }, 'Delete frame'); setCur(Math.max(0, Math.min(next.length - 1, i))); };
  const clearFrame = () => { if (!frames.length) return; const next = [...frames]; next[cur] = blankFrame(); setAnim({ frames: next }, 'Clear frame'); };
  const stepFrame = (d: number) => { if (!frames.length) return; setCur((c) => (c + d + frames.length) % frames.length); };

  const loadFrameCanvas = (src: string) => new Promise<HTMLCanvasElement>((res) => { const cv = document.createElement('canvas'); cv.width = FW; cv.height = FH; const g = cv.getContext('2d')!; g.fillStyle = '#000'; g.fillRect(0, 0, FW, FH); const img = new Image(); img.onload = () => { g.drawImage(img, 0, 0, FW, FH); res(cv); }; img.onerror = () => res(cv); img.src = src; });
  const exportGif = async () => {
    if (!frames.length) { toast.info('Draw at least one frame first.'); return; } setExporting('Encoding GIF…');
    try {
      const gif = GIFEncoder(); const delay = Math.max(30, Math.round(1000 / Math.max(1, anim.fps || 12)));
      for (const f of frames) { const cv = await loadFrameCanvas(f); const data = cv.getContext('2d')!.getImageData(0, 0, FW, FH).data; const pal = quantize(data, 256, { format: 'rgb565' }); const idx = applyPalette(data, pal, 'rgb565'); gif.writeFrame(idx, FW, FH, { palette: pal, delay }); }
      gif.finish(); const bytes = gif.bytes(); downloadBlob(`${project.name.replace(/[^\w-]+/g, '_')}_flipbook.gif`, new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: 'image/gif' })); toast.success(`GIF exported: ${frames.length} frames at ${anim.fps} fps (${FW}×${FH}).`);
    } catch (e: any) { toast.error(e?.message || 'GIF export failed.'); } setExporting('');
  };
  const exportSheet = async () => {
    if (!frames.length) { toast.info('Draw at least one frame first.'); return; } setExporting('Building sprite sheet…');
    try { const cols = Math.ceil(Math.sqrt(frames.length)), rows = Math.ceil(frames.length / cols); const cv = document.createElement('canvas'); cv.width = cols * FW; cv.height = rows * FH; const g = cv.getContext('2d')!; for (let i = 0; i < frames.length; i++) { const fc = await loadFrameCanvas(frames[i]); g.drawImage(fc, (i % cols) * FW, Math.floor(i / cols) * FH); } const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, 'image/png')); if (!blob) throw new Error('Could not build the sprite sheet.'); downloadBlob(`${project.name.replace(/[^\w-]+/g, '_')}_spritesheet_${cols}x${rows}.png`, blob); toast.success(`Sprite sheet exported: ${cols}×${rows} cells, ${frames.length} frames.`); } catch (e: any) { toast.error(e?.message || 'Sprite sheet failed.'); } setExporting('');
  };
  const exportFrame = async () => { if (!frames[cur]) { toast.info('No frame to export.'); return; } const cv = await loadFrameCanvas(frames[cur]); const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, 'image/png')); if (blob) downloadBlob(`frame_${String(cur + 1).padStart(2, '0')}.png`, blob); };

  const insertSymbol = (s: AnimateSymbol) => {
    if (s.kind !== 'shape') { const r = addTitleClip(project, playhead, { text: s.content === 'heart' ? '♥' : s.content === 'bolt' ? 'ϟ' : s.content, color: s.color, fontSize: 0.14, fontFamily: 'Arial Black', anim: 'zoom' }); apply(() => r.project, 'Insert symbol'); select(r.clip.id); toast.success(`Symbol "${s.name}" inserted as a text layer.`); return; }
    const r = addShapeClip(project, playhead, { shape: symbolShape(s), fill: s.color, stroke: '#ffffff', strokeWidth: 0, x: 0.38, y: 0.3, w: 0.22, h: 0.24 }); apply(() => r.project, 'Insert symbol'); select(r.clip.id); toast.success(`Symbol "${s.name}" inserted as a shape layer at the playhead. Keyframe its transform or create a tween.`);
  };
  const addSymbol = () => { const name = symName.trim() || `Symbol ${symbols.length + 1}`; const base = anim.symbols.length ? anim.symbols : [...DEFAULT_SYMBOLS]; const next = [...base, { id: uid('sym_'), name, kind: 'shape' as const, content: symIcon, color: symColor }]; setAnim({ symbols: next }, 'Add symbol'); setSymName(''); toast.success(`Saved "${name}" to the project symbol library.`); };
  const removeSymbol = (id: string) => { const base = anim.symbols.length ? anim.symbols : [...DEFAULT_SYMBOLS]; setAnim({ symbols: base.filter((s) => s.id !== id) }, 'Remove symbol'); };
  const addVector = (shape: 'rect' | 'ellipse' | 'triangle' | 'line') => { const r = addShapeClip(project, playhead, { shape, fill: color, stroke: '#ffffff', strokeWidth: 2, x: 0.15, y: 0.2, w: 0.28, h: 0.28 }); apply(() => r.project, 'Add vector shape'); select(r.clip.id); };
  const tween = () => {
    if (!sel) { toast.info('Select a shape or title layer on the timeline first.'); return; }
    const startLocal = clamp(playhead - sel.start, 0, sel.duration); const endT = sel.duration;
    if (endT - startLocal < 0.1) { toast.info('Move the playhead earlier inside the clip before creating a tween.'); return; }
    const curX = sel.keyframes?.x?.length ? evalKf(sel.keyframes.x, startLocal, sel.x ?? 0) : (sel.x ?? 0); const curY = sel.keyframes?.y?.length ? evalKf(sel.keyframes.y, startLocal, sel.y ?? 0) : (sel.y ?? 0); const curS = sel.keyframes?.scale?.length ? evalKf(sel.keyframes.scale, startLocal, sel.scale ?? 100) : (sel.scale ?? 100); const curR = sel.keyframes?.rotation?.length ? evalKf(sel.keyframes.rotation, startLocal, sel.rotation ?? 0) : (sel.rotation ?? 0);
    apply((p) => { let n = setKeyframe(p, sel.id, 'x', startLocal, curX); n = setKeyframe(n, sel.id, 'y', startLocal, curY); n = setKeyframe(n, sel.id, 'scale', startLocal, curS); n = setKeyframe(n, sel.id, 'rotation', startLocal, curR); n = setKeyframe(n, sel.id, 'x', endT, target.x); n = setKeyframe(n, sel.id, 'y', endT, target.y); n = setKeyframe(n, sel.id, 'scale', endT, target.scale); n = setKeyframe(n, sel.id, 'rotation', endT, target.rotation); return n; }, 'Create motion tween'); toast.success(`Tween created on "${sel.name}" from ${fmtTc(playhead, project.fps)} to clip end. The motion path shows on the stage; keyframes flatten to midpoint values in FFmpeg export.`);
  };

  return (
    <div className="vp-ws vp-ws-animate">
      <aside className="an-symbols"><PanelFrame id="symbols" title="Symbol Library" pad={false} bodyClass="vpd-fill">
        <div className="an-panel"><div className="an-sym-grid">{symbols.map((s) => <div key={s.id} className="an-sym"><button type="button" className="an-sym-main" title={`Insert ${s.name} at playhead`} onClick={() => insertSymbol(s)}><SymbolSvg symbol={s} /><span>{s.name}</span></button><button type="button" className="an-sym-del" title="Remove custom symbol" onClick={() => removeSymbol(s.id)}>×</button></div>)}</div>
          <div className="an-sym-add"><input value={symName} onChange={(e) => setSymName(e.target.value)} placeholder="New symbol name" aria-label="New symbol name" /><select value={symIcon} onChange={(e) => setSymIcon(e.target.value)} aria-label="Symbol icon"><option value="star">Star</option><option value="heart">Heart</option><option value="bolt">Lightning</option><option value="circle">Circle</option><option value="triangle">Triangle</option><option value="arrow">Arrow</option><option value="♥">♥ Heart text</option><option value="ϟ">ϟ Bolt text</option></select><input type="color" value={symColor} onChange={(e) => setSymColor(e.target.value)} aria-label="Symbol color" /><button type="button" className="vpm-btn primary" onClick={addSymbol}><Plus size={12} /> Add symbol</button></div>
          <div className="vpf-note">Symbols are reusable vector/text elements stored in this project. Insert them as shape layers, then animate with keyframes or tweens. Character animation uses the Character Lab workspace.</div>
        </div>
      </PanelFrame></aside>
      <section className="an-stage-cell"><PanelFrame id="anStage" title="Stage" pad={false} bodyClass="vpd-fill">
        <div className="an-stage-panel"><FlipbookStage cur={cur} setCur={setCur} playing={playing} drawTool={tool} brushColor={color} brushSize={size} onCommit={commitDrawing} />
          <div className="an-stage-tools"><button type="button" className={`vpm-btn ${tool === 'pen' ? 'on' : ''}`} onClick={() => setTool('pen')}>Pen</button><button type="button" className={`vpm-btn ${tool === 'eraser' ? 'on' : ''}`} onClick={() => setTool('eraser')}>Eraser</button><input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Brush color" title="Brush color" /><label>Size <input type="range" min={1} max={48} value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Brush size" /></label><span className="vpe-hint">Draw with the pen or eraser on the stage. Onion skin, playback, tween path and current vector layers update live.</span></div>
        </div>
      </PanelFrame></section>
      <aside className="an-vector"><PanelFrame id="anVector" title="Vector Tools & Tweening" pad={false} bodyClass="vpd-fill">
        <div className="an-panel"><div className="vpa-scroll">
          <h4>Vector drawing</h4>
          <div className="vpa-ai-quick"><button type="button" className="vpm-btn" onClick={() => addVector('rect')}>+ Rectangle</button><button type="button" className="vpm-btn" onClick={() => addVector('ellipse')}>+ Ellipse</button><button type="button" className="vpm-btn" onClick={() => addVector('triangle')}>+ Triangle</button><button type="button" className="vpm-btn" onClick={() => addVector('line')}>+ Line</button></div>
          <div className="vpf-note">Shapes are timeline layers with fill, stroke, size and position. Edit their geometry in Essential Graphics / Shape & Text tools, and animate them with Effect Controls or the Graph Editor in Motion & VFX.</div>
          <h4>Motion tween</h4>
          {sel ? <div className="an-tween"><strong>{sel.name}</strong><span>Playhead {fmtTc(playhead, project.fps)} · clip {sel.start.toFixed(2)}s → {(sel.start + sel.duration).toFixed(2)}s</span>
            <div className="an-tween-grid"><label>End X (0–1)<input type="number" min={0} max={1} step={0.01} value={target.x} onChange={(e) => setTarget({ ...target, x: clamp(Number(e.target.value), 0, 1) })} /></label><label>End Y (0–1)<input type="number" min={0} max={1} step={0.01} value={target.y} onChange={(e) => setTarget({ ...target, y: clamp(Number(e.target.value), 0, 1) })} /></label><label>End scale %<input type="number" min={5} max={300} value={target.scale} onChange={(e) => setTarget({ ...target, scale: clamp(Number(e.target.value) || 100, 5, 300) })} /></label><label>End rotation °<input type="number" min={-360} max={360} value={target.rotation} onChange={(e) => setTarget({ ...target, rotation: Number(e.target.value) || 0 })} /></label></div>
            <button type="button" className="vpm-btn primary" onClick={tween}>Create tween to clip end</button></div> : <div className="vpe-hint">Select a shape or title layer to set the tween end position, scale and rotation. The start values are sampled at the playhead; the motion path is drawn on the stage.</div>}
          <TextPanel />
        </div></div>
      </PanelFrame></aside>
      <aside className="an-export"><PanelFrame id="anExport" title="Animate Export" pad={false} bodyClass="vpd-fill">
        <div className="an-panel"><div className="an-export-body">
          <div className="ven-summary"><span>{frames.length} flipbook frames · {anim.fps} fps · {((frames.length) / Math.max(1, anim.fps)).toFixed(1)}s</span><span>Timeline: {duration.toFixed(1)}s · {project.clips.length} clips</span></div>
          {exporting && <div className="vpa-ai-busy">{exporting}</div>}
          <div className="vpa-ai-quick"><button type="button" className="vpm-btn primary" disabled={!!exporting || !frames.length} onClick={exportGif}><Film size={12} /> Export flipbook GIF</button><button type="button" className="vpm-btn" disabled={!!exporting || !frames.length} onClick={exportSheet}><ImageIcon size={12} /> Export sprite sheet PNG</button><button type="button" className="vpm-btn" disabled={!frames[cur]} onClick={exportFrame}><Download size={12} /> Export current frame</button><button type="button" className="vpm-btn" onClick={() => goEncode({ format: 'mp4', presetName: 'Animate vector video' })}>Export vector timeline in Media Encoder →</button></div>
          <div className="vpf-note">Flipbook frames export as GIF and sprite sheet PNG directly in the browser. Vector layers, titles and keyframes export as video through Media Encoder (FFmpeg). The flipbook brush layer is not mixed into the FFmpeg sequence.</div>
        </div></div>
      </PanelFrame></aside>
      <section className="an-flipbook"><PanelFrame id="flipbook" title="Flipbook & Onion Skin" pad={false} bodyClass="vpd-fill">
        <div className="an-fb">
          <div className="an-fb-controls"><button type="button" className="vpm-btn" title="Previous frame" onClick={() => stepFrame(-1)}><ChevronLeft size={13} /></button><button type="button" className="vpm-btn primary" onClick={() => setPlaying(!playing)} disabled={frames.length <= 1}>{playing ? <Pause size={12} /> : <Play size={12} />} {playing ? 'Pause' : 'Play'}</button><button type="button" className="vpm-btn" title="Next frame" onClick={() => stepFrame(1)}><ChevronRight size={13} /></button><span className="an-fb-count">Frame {frames.length ? cur + 1 : 0} / {frames.length}</span><button type="button" className="vpm-btn" title="Duplicate current frame and insert after it" onClick={() => addFrame(false)}><Plus size={12} /> Add frame</button><button type="button" className="vpm-btn" title="Insert a blank frame" onClick={() => addFrame(true)}>+ Blank frame</button><button type="button" className="vpm-btn" title="Clear current frame" onClick={clearFrame}>Clear</button><button type="button" className="vpm-btn danger" title="Delete current frame" onClick={() => deleteFrame(cur)} disabled={!frames.length}><Trash2 size={12} /></button>
            <span className="vpa-grow" /><label className="an-check"><input type="checkbox" checked={anim.onionSkin} onChange={(e) => setAnim({ onionSkin: e.target.checked }, 'Toggle onion skin')} /> Onion skin</label><label>Before <input type="number" min={0} max={4} value={anim.onionPrev} onChange={(e) => setAnim({ onionPrev: clamp(Number(e.target.value) || 0, 0, 4) }, 'Onion prev')} /></label><label>After <input type="number" min={0} max={4} value={anim.onionNext} onChange={(e) => setAnim({ onionNext: clamp(Number(e.target.value) || 0, 0, 4) }, 'Onion next')} /></label><label>FPS <input type="number" min={2} max={30} value={anim.fps} onChange={(e) => setAnim({ fps: clamp(Number(e.target.value) || 12, 2, 30) }, 'Frame rate')} /></label></div>
          <div className="an-fb-strip">{frames.map((f, i) => <button type="button" key={i} className={`an-fb-cell ${i === cur ? 'on' : ''}`} onClick={() => { setPlaying(false); setCur(i); }} title={`Frame ${i + 1}`}><img src={f} alt="" /><span>{i + 1}</span><em onClick={(e) => { e.stopPropagation(); deleteFrame(i); }}>×</em></button>)}{frames.length === 0 && <div className="vpe-hint">No frames yet. Draw on the stage or press “+ Blank frame”. Onion skin ghosts the neighboring frames while you draw.</div>}</div>
          <div className="an-fb-note"><Save size={11} /> Flipbook frames are stored in the project as PNG data URLs (limit 48 frames). Use Clear or delete frames to keep browser storage small.</div>
        </div>
      </PanelFrame></section>
      <section className="an-timeline"><PanelFrame id="anLayers" title="Timeline & Vector Keyframes" pad={false} bodyClass="vpd-fill vpd-timeline"><TimelinePanel mode="full" /></PanelFrame></section>
    </div>
  );
}
function blankFrame(): string { const cv = document.createElement('canvas'); cv.width = FW; cv.height = FH; const g = cv.getContext('2d')!; g.fillStyle = '#0b1020'; g.fillRect(0, 0, FW, FH); return cv.toDataURL('image/png'); }
