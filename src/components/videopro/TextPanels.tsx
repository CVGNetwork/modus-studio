import { useMemo, useRef, useState } from 'react';
import { Download, Plus, Trash2, Upload } from 'lucide-react';
import { FONTS, TITLE_TEMPLATES } from '../../lib/videoPro/catalog';
import { addShapeClip, addTitleClip, buildSrt, fmtTc, getClip, getMedia, parseSrt, projectDuration, uid } from '../../lib/videoPro/engine';
import { downloadText } from '../../lib/videoPro/download';
import { PreviewStage } from './PreviewStage';
import { useVp } from './ctx';

export function TextPanel() {
  const vp = useVp(); const { project, apply, playhead, selectedId, select, toast, fps } = vp; const clip = getClip(project, selectedId);
  const isTitle = clip?.kind === 'title' && clip.title, isShape = clip?.kind === 'shape' && clip.shape;
  const [srtOpen, setSrtOpen] = useState(false); const srtRef = useRef<HTMLInputElement>(null);
  const addTemplate = (id: string) => { const t = TITLE_TEMPLATES.find((x) => x.id === id); if (!t) return; const r = addTitleClip(project, playhead, t.make()); apply(() => r.project, `Add ${t.label}`); select(r.clip.id); toast.success(`${t.label} added at ${fmtTc(playhead, fps)}. Edit the text and style here.`); };
  const setTitle = (patch: Partial<NonNullable<typeof clip>['title']>, label = 'Edit title') => { if (!clip) return; apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id && c.title ? { ...c, title: { ...c.title, ...patch }, name: c.title.text.split('\n')[0].slice(0, 26) || 'Title' } : c) }), label); };
  const setShape = (patch: Partial<NonNullable<typeof clip>['shape']>, label = 'Edit shape') => { if (!clip) return; apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id && c.shape ? { ...c, shape: { ...c.shape, ...patch } } : c) }), label); };
  const addCap = () => apply((p) => ({ ...p, captions: [...p.captions, { id: uid('cap_'), start: Math.round(playhead * fps) / fps, end: Math.round(playhead * fps) / fps + 2.5, text: 'New caption' }] }), 'Add caption');
  const updCap = (id: string, patch: any, label = 'Edit caption') => apply((p) => ({ ...p, captions: p.captions.map((c) => c.id === id ? { ...c, ...patch } : c) }), label);
  const dur = projectDuration(project);
  return (
    <div className="vpg-root">
      <div className="vpg-scroll">
        <section className="vpf-sec">
          <h4>Create Graphics</h4>
          <div className="vpg-actions"><button type="button" className="vpm-btn primary" onClick={() => addTemplate('headline')}><Plus size={12} /> Title</button><button type="button" className="vpm-btn" onClick={() => { const r = addShapeClip(project, playhead); apply(() => r.project, 'Add shape layer'); select(r.clip.id); }}><Plus size={12} /> Shape</button></div>
          <div className="vpg-templates">{TITLE_TEMPLATES.map((t) => <button type="button" key={t.id} className="vpg-template" title={t.description} onClick={() => addTemplate(t.id)}><strong>{t.label}</strong><small>{t.description}</small></button>)}</div>
        </section>
        {isTitle && clip?.title && (
          <section className="vpf-sec" data-title-editor>
            <h4>Text & Style <span>{clip.name}</span></h4>
            <textarea className="vpg-textarea" rows={2} value={clip.title.text} aria-label="Title text" onChange={(e) => setTitle({ text: e.target.value }, 'Edit title text')} placeholder="Type your title…" />
            <div className="vpg-row2">
              <label>Font<select value={clip.title.fontFamily} aria-label="Font family" onChange={(e) => setTitle({ fontFamily: e.target.value })}>{FONTS.map((f) => <option key={f}>{f}</option>)}</select></label>
              <label>Size<input type="range" min={0.025} max={0.18} step={0.002} value={clip.title.fontSize} aria-label="Font size" onChange={(e) => setTitle({ fontSize: Number(e.target.value) })} /></label>
              <label>Color<input type="color" value={clip.title.color} aria-label="Text color" onChange={(e) => setTitle({ color: e.target.value })} /></label>
              <label>Align<select value={clip.title.align} aria-label="Text alignment" onChange={(e) => setTitle({ align: e.target.value as any })}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
            </div>
            <div className="vpg-row3">
              <button type="button" className={`vpm-btn ${clip.title.bold ? 'on' : ''}`} onClick={() => setTitle({ bold: !clip.title!.bold })}><b>B</b></button>
              <button type="button" className={`vpm-btn ${clip.title.italic ? 'on' : ''}`} onClick={() => setTitle({ italic: !clip.title!.italic })}><i>I</i></button>
              <button type="button" className={`vpm-btn ${clip.title.underline ? 'on' : ''}`} onClick={() => setTitle({ underline: !clip.title!.underline })}><u>U</u></button>
              <button type="button" className={`vpm-btn ${clip.title.shadow ? 'on' : ''}`} onClick={() => setTitle({ shadow: !clip.title!.shadow })}>Shadow</button>
              <button type="button" className={`vpm-btn ${clip.title.gradient ? 'on' : ''}`} onClick={() => setTitle({ gradient: !clip.title!.gradient })}>Gradient</button>
              {clip.title.gradient && <label>To <input type="color" value={clip.title.gradientColor || '#38bdf8'} aria-label="Gradient second color" onChange={(e) => setTitle({ gradientColor: e.target.value })} /></label>}
            </div>
            <div className="vpg-grid2">
              <label>Spacing<input type="range" min={-2} max={20} step={0.5} value={clip.title.tracking} aria-label="Character spacing" onChange={(e) => setTitle({ tracking: Number(e.target.value) })} /></label>
              <label>Line height<input type="range" min={0.8} max={2} step={0.05} value={clip.title.lineHeight} aria-label="Line spacing" onChange={(e) => setTitle({ lineHeight: Number(e.target.value) })} /></label>
              <label>Position X<input type="range" min={0} max={1} step={0.01} value={clip.title.x} aria-label="Title X" onChange={(e) => setTitle({ x: Number(e.target.value) })} /></label>
              <label>Position Y<input type="range" min={0} max={1} step={0.01} value={clip.title.y} aria-label="Title Y" onChange={(e) => setTitle({ y: Number(e.target.value) })} /></label>
              <label>Width<input type="range" min={0.2} max={1} step={0.02} value={clip.title.width} aria-label="Title width" onChange={(e) => setTitle({ width: Number(e.target.value) })} /></label>
              <label>Outline<input type="range" min={0} max={16} step={0.5} value={clip.title.outline} aria-label="Outline width" onChange={(e) => setTitle({ outline: Number(e.target.value) })} /></label>
              <label>Outline color<input type="color" value={clip.title.outlineColor} aria-label="Outline color" onChange={(e) => setTitle({ outlineColor: e.target.value })} /></label>
              <label>Background<input type="color" value={clip.title.bg || '#000000'} aria-label="Background color" onChange={(e) => setTitle({ bg: e.target.value })} /></label>
              <label>Box opacity<input type="range" min={0} max={1} step={0.05} value={clip.title.bgOpacity} aria-label="Background opacity" onChange={(e) => setTitle({ bgOpacity: Number(e.target.value) })} /></label>
              <label>Animation<select value={clip.title.anim || ''} aria-label="Text animation" onChange={(e) => setTitle({ anim: e.target.value })}><option value="">None</option><option value="fade">Fade in</option><option value="slide">Slide in</option><option value="zoom">Zoom pop</option><option value="typewriter">Typewriter (preview)</option></select></label>
            </div>
            <div className="vpg-actions"><button type="button" className="vpm-btn" onClick={() => setTitle({ bg: '' })}>Remove background</button><span className="vpf-note">Title animation plays in the preview. The FFmpeg export burns titles and shapes with fades.</span></div>
          </section>
        )}
        {isShape && clip?.shape && (
          <section className="vpf-sec" data-shape-editor>
            <h4>Shape Layer</h4>
            <div className="vpg-row2">
              <label>Shape<select value={clip.shape.shape} aria-label="Shape type" onChange={(e) => setShape({ shape: e.target.value as any })}><option value="rect">Rectangle</option><option value="ellipse">Ellipse</option><option value="triangle">Triangle</option><option value="line">Line</option></select></label>
              <label>Fill<input type="color" value={clip.shape.fill} aria-label="Shape fill" onChange={(e) => setShape({ fill: e.target.value })} /></label>
              <label>Stroke<input type="color" value={clip.shape.stroke} aria-label="Shape stroke" onChange={(e) => setShape({ stroke: e.target.value })} /></label>
              <label>Stroke width<input type="range" min={0} max={20} step={0.5} value={clip.shape.strokeWidth} onChange={(e) => setShape({ strokeWidth: Number(e.target.value) })} /></label>
              <label>X<input type="range" min={0} max={1} step={0.01} value={clip.shape.x} aria-label="Shape X" onChange={(e) => setShape({ x: Number(e.target.value) })} /></label>
              <label>Y<input type="range" min={0} max={1} step={0.01} value={clip.shape.y} aria-label="Shape Y" onChange={(e) => setShape({ y: Number(e.target.value) })} /></label>
              <label>Width<input type="range" min={0.02} max={1} step={0.01} value={clip.shape.w} aria-label="Shape width" onChange={(e) => setShape({ w: Number(e.target.value) })} /></label>
              <label>Height<input type="range" min={0.02} max={1} step={0.01} value={clip.shape.h} aria-label="Shape height" onChange={(e) => setShape({ h: Number(e.target.value) })} /></label>
            </div>
          </section>
        )}
        <section className="vpf-sec">
          <h4>Captions & Subtitles <span>{project.captions.length}</span></h4>
          <div className="vpg-actions"><button type="button" className="vpm-btn primary" onClick={addCap}><Plus size={12} /> Add caption at playhead</button><button type="button" className="vpm-btn" onClick={() => srtRef.current?.click()}><Upload size={12} /> Import SRT</button><button type="button" className="vpm-btn" onClick={() => downloadText(`${project.name.replace(/[^\w-]+/g, '_')}.srt`, buildSrt(project.captions), 'text/plain')} disabled={!project.captions.length}><Download size={12} /> Export SRT</button><input ref={srtRef} type="file" accept=".srt,.vtt,.txt" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; const cues = parseSrt(await f.text()); if (!cues.length) { toast.error('No timed cues were found in that subtitle file.'); return; } apply((p) => ({ ...p, captions: [...p.captions, ...cues.map((c) => ({ id: uid('cap_'), start: Math.round(c.start * fps) / fps, end: Math.round(c.end * fps) / fps, text: c.text }))].sort((a, b) => a.start - b.start) }), 'Import captions'); toast.success(`Imported ${cues.length} caption cues.`); }} /></div>
          {project.captions.length === 0 && <div className="vpe-hint">No captions yet. Add cues here, import SRT, or use AI Tools → Generate captions (needs a Whisper server in Settings). Captions burn into exports on a top overlay track and follow the playhead.</div>}
          <div className="vpg-caps">{project.captions.slice().sort((a, b) => a.start - b.start).map((c, i) => (
            <div key={c.id} className={`vpg-cap ${playhead >= c.start && playhead < c.end ? 'is-live' : ''}`}>
              <div className="vpg-cap-head"><span>#{i + 1}</span><input type="number" step={0.1} min={0} value={c.start} aria-label="Caption start" onChange={(e) => updCap(c.id, { start: Math.max(0, Number(e.target.value) || 0) })} /><span>→</span><input type="number" step={0.1} min={0.1} value={c.end} aria-label="Caption end" onChange={(e) => updCap(c.id, { end: Math.max(c.start + 0.2, Number(e.target.value) || 0) })} /><button type="button" className="vpd-btn" title="Jump to caption" onClick={() => vp.setPlayhead(c.start)}>▶</button><button type="button" className="vpd-btn" title="Delete caption" onClick={() => apply((p) => ({ ...p, captions: p.captions.filter((x) => x.id !== c.id) }), 'Delete caption')}><Trash2 size={11} /></button></div>
              <textarea rows={2} value={c.text} aria-label="Caption text" onChange={(e) => updCap(c.id, { text: e.target.value })} />
            </div>
          ))}</div>
        </section>
      </div>
    </div>
  );
}

export function MetadataPanel() {
  const vp = useVp(); const { project, apply, selectedId, playhead, fps, toast } = vp; const clip = getClip(project, selectedId); const media = clip ? getMedia(project, clip.assetId) : undefined;
  const total = project.clips.reduce((s, c) => s + c.duration, 0); const videoCount = project.clips.filter((c) => ['video', 'image', 'nested', 'title', 'shape'].includes(c.kind)).length;
  return (
    <div className="vpg-root"><div className="vpg-scroll">
      <section className="vpf-sec"><h4>Sequence Metadata</h4>
        <dl className="vpg-dl"><dt>Name</dt><dd>{project.name}</dd><dt>Canvas</dt><dd>{project.width} × {project.height} · {project.fps} fps</dd><dt>Duration</dt><dd>{fmtTc(projectDuration(project), project.fps)}</dd><dt>Tracks</dt><dd>{project.tracks.filter((t) => t.kind === 'video').length} video · {project.tracks.filter((t) => t.kind === 'audio').length} audio</dd><dt>Clips</dt><dd>{project.clips.length} ({videoCount} visual) · {total.toFixed(1)}s total</dd><dt>Nested sequences</dt><dd>{project.precomps.length}</dd><dt>Markers</dt><dd>{project.markers.length}</dd><dt>Captions</dt><dd>{project.captions.length}</dd><dt>Media online</dt><dd>{project.media.filter((m) => vp.libraryAssets.length === 0 || vp.libraryAssets.some((a) => a.id === m.assetId)).length}/{project.media.length}</dd><dt>MODUS Project</dt><dd>{project.modusProjectId || 'Saved locally (not linked yet)'}</dd></dl>
      </section>
      {clip && <section className="vpf-sec"><h4>Selected Clip</h4>
        <dl className="vpg-dl"><dt>Name</dt><dd>{clip.name}</dd><dt>Kind</dt><dd>{clip.kind}{clip.assetKind ? ` / ${clip.assetKind}` : ''}</dd><dt>Timeline</dt><dd>{fmtTc(clip.start, fps)} → {fmtTc(clip.start + clip.duration, fps)}</dd><dt>Source in</dt><dd>{clip.inPoint.toFixed(2)}s · speed {clip.speed}×{clip.reversed ? ' reversed' : ''}</dd><dt>Effects</dt><dd>{clip.effects.length} video · {clip.audioEffects.length} audio</dd><dt>Keyframed properties</dt><dd>{Object.keys(clip.keyframes || {}).length ? Object.entries(clip.keyframes || {}).map(([k, v]) => `${k} (${v.length})`).join(', ') : 'None'}</dd>{media && <><dt>Source media</dt><dd>{media.name} · {media.width || '?'}×{media.height || '?'} · {media.duration.toFixed(2)}s</dd><dt>Tags</dt><dd>{media.tags.join(', ') || '—'}</dd></>}</dl>
      </section>}
      <section className="vpf-sec"><h4>Markers</h4>
        {project.markers.length === 0 && <div className="vpe-hint">No markers. Press M or use the Timeline Marker button.</div>}
        {project.markers.map((m) => <div key={m.id} className="vpg-marker"><span className="vpg-mk-dot" style={{ background: m.color }} /><input value={m.label} aria-label="Marker label" onChange={(e) => apply((p) => ({ ...p, markers: p.markers.map((x) => x.id === m.id ? { ...x, label: e.target.value } : x) }), 'Rename marker')} /><button type="button" onClick={() => vp.setPlayhead(m.time)}>{fmtTc(m.time, fps)}</button><button type="button" className="vpd-btn" title="Delete marker" onClick={() => apply((p) => ({ ...p, markers: p.markers.filter((x) => x.id !== m.id) }), 'Delete marker')}><Trash2 size={11} /></button></div>)}
      </section>
    </div></div>
  );
}

export function HistoryPanel() {
  const vp = useVp(); const { history, undo, redo, canUndo, canRedo } = vp;
  return (
    <div className="vpg-root"><div className="vpg-scroll">
      <div className="vpg-actions"><button type="button" className="vpm-btn" disabled={!canUndo} onClick={undo}>↶ Undo</button><button type="button" className="vpm-btn" disabled={!canRedo} onClick={redo}>Redo ↷</button><span className="vpf-note">{history.length} steps in this session</span></div>
      <ol className="vpg-history">{history.slice().reverse().map((h, i) => <li key={h.id} className={i === 0 ? 'is-current' : ''}><span>{h.label}</span><time>{new Date(h.at).toLocaleTimeString()}</time></li>)}</ol>
    </div></div>
  );
}

export function SourcePanel() {
  const vp = useVp(); const src = vp.previewSource;
  return (
    <div className="vpp-source-panel">
      <PreviewStage sourceMode height={undefined} showBadge={false} />
      {src && <div className="vpg-actions"><button type="button" className="vpm-btn primary" onClick={() => { const m = vp.project.media.find((x) => x.assetId === src.assetId); if (!m) { vp.toast.info('Add this asset to the project panel first.'); return; } vp.apply((p) => { const r = addClipSafe(p, m, vp.playhead); return r; }, 'Insert from Source Monitor'); }}><Plus size={12} /> Insert at playhead</button></div>}
    </div>
  );
}
import { addClipToTimeline } from '../../lib/videoPro/engine';
function addClipSafe(p: any, m: any, at: number) { return addClipToTimeline(p, m, { start: at }).project; }
