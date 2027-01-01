import { useEffect, useMemo, useRef, useState } from 'react';
import { X, RotateCcw, Play, Check, Loader2, AlertTriangle, FileDown, FolderOpen, Upload, ArrowUpRight, Info as InfoIcon, Search, Keyboard, Monitor, HardDrive, Layers as LayersIcon } from 'lucide-react';
import { Modal, Spinner } from '../ui';
import { applyPixelEffect, getEffectDef } from '../../lib/proImage/pixelEffects';
import { rasterSourceCanvas, findLayer, flattenToCanvas, canvasToBlob, type ProDoc, type CanvasAnchor } from '../../lib/proImage/engine';
import { EXPORT_FORMATS, exportDoc, exportFileName, downloadBlob, type ExportFormat } from '../../lib/proImage/formats';
import { TOOLS, type WorkspaceId } from '../../lib/proImage/catalog';
import { TOOLS as TOOL_LIST } from '../../lib/proImage/catalog';
import { FILTER_DEFS as ALL_FILTERS } from '../../lib/proImage/pixelEffects';
import { uploadAsset, api, formatBytes } from '../../lib/api';
import type { Asset } from '../../lib/types';
import { APP_VERSION } from '../../lib/changelog';
import { useNavigate } from 'react-router-dom';

const cls = (...p: (string | false | null | undefined)[]) => p.filter(Boolean).join(' ');

// =====================================================================
// Effect dialog (adjustments and filters) with live preview
// =====================================================================
export function EffectDialog({
  open, kind, effectId, doc, layerId, selection, initialParams, onApply, onClose, onNotify,
}: {
  open: boolean;
  kind: 'adjustment' | 'filter';
  effectId: string;
  doc: ProDoc | null;
  layerId: string;
  selection: HTMLCanvasElement | null;
  initialParams?: Record<string, any>;
  onApply: (params: Record<string, any>) => Promise<void> | void;
  onClose: () => void;
  onNotify?: (text: string, tone?: 'info' | 'error' | 'success') => void;
}) {
  const def = getEffectDef(effectId);
  const [params, setParams] = useState<Record<string, any>>({});
  const [baseReady, setBaseReady] = useState(0);
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const [dims, setDims] = useState({ w: 0, h: 0, sw: 0, sh: 0 });
  const baseRef = useRef<ImageData | null>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const origRef = useRef<HTMLCanvasElement>(null);
  const layer = doc ? findLayer(doc, layerId) : null;

  const defaults = useMemo(() => {
    const p: Record<string, any> = {};
    for (const pr of def?.params || []) p[pr.key] = pr.default;
    if (initialParams) for (const [k, v] of Object.entries(initialParams)) p[k] = v;
    return p;
  }, [effectId, open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    setParams(defaults);
    setError('');
    setBaseReady(0);
    baseRef.current = null;
  }, [open, effectId, defaults]);

  // Prepare a downscaled working copy of the active layer for fast live preview.
  useEffect(() => {
    if (!open || !doc || !layer) return;
    let cancelled = false;
    setBusy(true);
    (async () => {
      try {
        const src = await rasterSourceCanvas(layer);
        if (cancelled) return;
        const maxSide = 420;
        const scale = Math.min(1, maxSide / Math.max(1, src.width, src.height));
        const sw = Math.max(1, Math.round(src.width * scale)), sh = Math.max(1, Math.round(src.height * scale));
        const small = document.createElement('canvas');
        small.width = sw; small.height = sh;
        const c = small.getContext('2d', { willReadFrequently: true })!;
        c.imageSmoothingQuality = 'high';
        c.drawImage(src, 0, 0, sw, sh);
        baseRef.current = c.getImageData(0, 0, sw, sh);
        setDims({ w: src.width, h: src.height, sw, sh });
        if (origRef.current) {
          origRef.current.width = sw; origRef.current.height = sh;
          origRef.current.getContext('2d')!.putImageData(baseRef.current, 0, 0);
        }
        setBaseReady((v) => v + 1);
      } catch (e: any) {
        setError(e?.message || 'Could not prepare the preview.');
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, doc?.id, layerId, effectId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Recompute preview when parameters change.
  useEffect(() => {
    if (!open || !baseRef.current || !def) return;
    let cancelled = false;
    setBusy(true);
    const timer = window.setTimeout(() => {
      try {
        const input = baseRef.current!;
        const out = applyPixelEffect(input, kind, effectId, params);
        if (cancelled) return;
        const target = previewRef.current;
        if (target) {
          target.width = input.width; target.height = input.height;
          target.getContext('2d')!.putImageData(out, 0, 0);
        }
        setError('');
      } catch (e: any) {
        if (!cancelled) setError(e?.message || 'Preview failed.');
      } finally {
        if (!cancelled) setBusy(false);
      }
    }, 110);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [open, params, baseReady, effectId, kind, def]);

  if (!open || !def) return null;

  const setParam = (key: string, value: any) => setParams((p) => ({ ...p, [key]: value }));
  const reset = () => setParams({ ...defaults });
  const apply = async () => {
    if (!layer) return;
    setApplying(true);
    try {
      await onApply(params);
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Could not apply the effect.');
      onNotify?.(e?.message || 'Could not apply the effect.', 'error');
    } finally { setApplying(false); }
  };
  const isLayerEffect = kind === 'filter' && ['drop_shadow', 'inner_shadow', 'outer_glow', 'inner_glow', 'stroke', 'bevel_emboss'].includes(effectId);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={<span className="pro-dialog-title"><span className="pro-dialog-badge">{kind === 'adjustment' ? 'Adjustment' : 'Filter'}</span>{def.label}</span>}
      subtitle={`Target: ${layer ? layer.name : 'active layer'} · ${dims.w} × ${dims.h} px${selection ? ' · selection active' : ''}`}
      footer={
        <div className="pro-dialog-footer-row">
          <button type="button" className="btn btn-ghost" onClick={reset}><RotateCcw size={14} /> Reset</button>
          <span className="grow" />
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={apply} disabled={applying || !layer}><Check size={14} /> {applying ? 'Applying…' : 'Apply'}</button>
        </div>
      }
    >
      <div className="pro-effect-dialog">
        <div className="pro-effect-preview-col">
          <div className="pro-effect-preview-box">
            <div className="pro-checker" />
            {busy && <div className="pro-effect-preview-busy"><Spinner size={18} /> Updating preview…</div>}
            <canvas ref={previewRef} className="pro-effect-preview-canvas" />
          </div>
          <div className="pro-effect-orig-row">
            <div className="pro-effect-orig-box"><div className="pro-checker" /><canvas ref={origRef} /></div>
            <div className="pro-effect-preview-meta">
              <b>Live preview</b>
              <span>{kind === 'filter' && isLayerEffect ? 'Preview shows the effect on the layer pixels. The final look is blended through layer effects.' : 'Preview shows the active layer with current settings.'}</span>
              {selection && <span className="pro-effect-warn">Selection mask is applied when you click Apply. The preview shows the full layer.</span>}
              {!layer && <span className="pro-effect-warn">The target layer no longer exists.</span>}
            </div>
          </div>
        </div>
        <div className="pro-effect-controls">
          <div className="pro-effect-controls-head">
            <b>{def.label}</b>
            <span>{def.params.length ? `${def.params.length} setting${def.params.length === 1 ? '' : 's'}` : 'No settings'}</span>
          </div>
          {def.params.length === 0 && <div className="pro-effect-noparams">This adjustment has no settings. Click Apply to run it on the active layer.</div>}
          {def.params.map((pr) => (
            <div className="pro-effect-param" key={pr.key}>
              <div className="pro-effect-param-top">
                <label htmlFor={`fx-${effectId}-${pr.key}`}>{pr.label}</label>
                {(!pr.kind || pr.kind === 'range') && <span className="pro-effect-numwrap"><input id={`fx-${effectId}-${pr.key}`} type="number" className="pro-num" min={pr.min} max={pr.max} step={pr.step ?? 1} value={Number(params[pr.key] ?? pr.default)} onChange={(e) => setParam(pr.key, Math.max(pr.min ?? -Infinity, Math.min(pr.max ?? Infinity, Number(e.target.value))))} /><em>{pr.unit || ''}</em></span>}
              </div>
              {(!pr.kind || pr.kind === 'range') && <input type="range" min={pr.min} max={pr.max} step={pr.step ?? 1} value={Number(params[pr.key] ?? pr.default)} onChange={(e) => setParam(pr.key, Number(e.target.value))} aria-label={pr.label} />}
              {pr.kind === 'color' && <input type="color" value={String(params[pr.key] ?? pr.default)} onChange={(e) => setParam(pr.key, e.target.value)} aria-label={pr.label} />}
              {pr.kind === 'check' && <label className="pro-check-inline"><input type="checkbox" checked={Boolean(params[pr.key] ?? pr.default)} onChange={(e) => setParam(pr.key, e.target.checked)} /><span>Enable {pr.label}</span></label>}
            </div>
          ))}
          {error && <div className="pro-dialog-error"><AlertTriangle size={14} /> {error}</div>}
          <div className="pro-effect-note">
            <InfoIcon size={13} />
            <span>Adjustments and filters change real layer pixels. Non-raster layers (text, shape, vector) are rasterized on Apply. Use Undo (Ctrl+Z) to revert.</span>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// =====================================================================
// New document dialog
// =====================================================================
export type NewDocOptions = { name: string; width: number; height: number; resolution: number; background: 'white' | 'transparent' | 'black' | 'fg' };

const DOC_PRESETS: { label: string; w: number; h: number; res?: number; group: string }[] = [
  { label: 'Default 1280 × 720', w: 1280, h: 720, group: 'Common' },
  { label: 'Full HD 1920 × 1080', w: 1920, h: 1080, group: 'Common' },
  { label: '4K UHD 3840 × 2160', w: 3840, h: 2160, group: 'Common' },
  { label: 'Square 1080 × 1080', w: 1080, h: 1080, group: 'Social' },
  { label: 'Portrait 1080 × 1920', w: 1080, h: 1920, group: 'Social' },
  { label: 'Story / Reel 1080 × 1920', w: 1080, h: 1920, group: 'Social' },
  { label: 'YouTube Thumbnail 1280 × 720', w: 1280, h: 720, group: 'Social' },
  { label: 'Open Graph 1200 × 630', w: 1200, h: 630, group: 'Web' },
  { label: 'Web 1440 × 900', w: 1440, h: 900, group: 'Web' },
  { label: 'A4 Print 300 ppi', w: 2480, h: 3508, res: 300, group: 'Print' },
  { label: 'A4 Landscape 300 ppi', w: 3508, h: 2480, res: 300, group: 'Print' },
  { label: 'Letter 300 ppi', w: 2550, h: 3300, res: 300, group: 'Print' },
];

export function NewDocDialog({ open, onClose, onCreate }: { open: boolean; onClose: () => void; onCreate: (o: NewDocOptions) => void }) {
  const [name, setName] = useState('Untitled-1');
  const [width, setWidth] = useState(1280);
  const [height, setHeight] = useState(720);
  const [resolution, setResolution] = useState(72);
  const [background, setBackground] = useState<NewDocOptions['background']>('white');
  const [preset, setPreset] = useState('Default 1280 × 720');

  useEffect(() => {
    if (!open) return;
    setName('Untitled-1'); setWidth(1280); setHeight(720); setResolution(72); setBackground('white'); setPreset('Default 1280 × 720');
  }, [open]);

  const applyPreset = (label: string) => {
    setPreset(label);
    const p = DOC_PRESETS.find((x) => x.label === label);
    if (p) { setWidth(p.w); setHeight(p.h); if (p.res) setResolution(p.res); else if (resolution === 300) setResolution(72); }
  };
  const valid = width >= 1 && height >= 1 && width <= 10000 && height <= 10000 && resolution >= 10 && resolution <= 1200;
  const submit = () => { if (valid) onCreate({ name: name.trim() || 'Untitled', width: Math.round(width), height: Math.round(height), resolution: Math.round(resolution), background }); };

  return (
    <Modal
      open={open} onClose={onClose} title="New Document" subtitle="Create a blank document in the shared MODUS image engine" size="md"
      footer={<div className="pro-dialog-footer-row"><span className="grow" /><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={!valid} onClick={submit}>Create</button></div>}
    >
      <div className="pro-form">
        <label className="pro-form-field"><span>Document name</span><input className="pro-input" value={name} onChange={(e) => setName(e.target.value)} autoFocus onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} /></label>
        <label className="pro-form-field"><span>Preset</span>
          <select className="pro-select" value={preset} onChange={(e) => applyPreset(e.target.value)}>
            {Array.from(new Set(DOC_PRESETS.map((p) => p.group))).map((grp) => (
              <optgroup key={grp} label={grp}>{DOC_PRESETS.filter((p) => p.group === grp).map((p) => <option key={p.label} value={p.label}>{p.label}</option>)}</optgroup>
            ))}
          </select>
        </label>
        <div className="pro-form-grid">
          <label className="pro-form-field"><span>Width (px)</span><input type="number" className="pro-num wide" min={1} max={10000} value={width} onChange={(e) => setWidth(Number(e.target.value))} /></label>
          <label className="pro-form-field"><span>Height (px)</span><input type="number" className="pro-num wide" min={1} max={10000} value={height} onChange={(e) => setHeight(Number(e.target.value))} /></label>
          <label className="pro-form-field"><span>Resolution (ppi)</span><input type="number" className="pro-num wide" min={10} max={1200} value={resolution} onChange={(e) => setResolution(Number(e.target.value))} /></label>
          <label className="pro-form-field"><span>Color mode</span><select className="pro-select" value="RGB" disabled title="The shared engine works in RGB 8-bit"><option value="RGB">RGB 8-bit</option></select></label>
        </div>
        <label className="pro-form-field"><span>Background contents</span>
          <select className="pro-select" value={background} onChange={(e) => setBackground(e.target.value as NewDocOptions['background'])}>
            <option value="white">White</option><option value="transparent">Transparent</option><option value="black">Black</option><option value="fg">Foreground color</option>
          </select>
        </label>
        {!valid && <div className="pro-dialog-error"><AlertTriangle size={14} /> Width and height must be 1–10000 px, resolution 10–1200 ppi.</div>}
        <div className="pro-form-note">Colour mode is RGB 8-bit in both workspaces. Large documents use more memory (width × height × 4 bytes per layer).</div>
      </div>
    </Modal>
  );
}

// =====================================================================
// Image Size dialog
// =====================================================================
export function ImageSizeDialog({ open, doc, onClose, onApply }: { open: boolean; doc: ProDoc | null; onClose: () => void; onApply: (o: { width: number; height: number; resolution: number }) => void }) {
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const [resolution, setResolution] = useState(72);
  const [constrain, setConstrain] = useState(true);
  useEffect(() => {
    if (open && doc) { setWidth(doc.width); setHeight(doc.height); setResolution(doc.resolution || 72); setConstrain(true); }
  }, [open, doc?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!doc) return null;
  const ratio = doc.width / Math.max(1, doc.height);
  const setW = (v: number) => { const n = Math.max(1, Math.min(10000, Math.round(v || 0))); setWidth(n); if (constrain) setHeight(Math.max(1, Math.round(n / ratio))); };
  const setH = (v: number) => { const n = Math.max(1, Math.min(10000, Math.round(v || 0))); setHeight(n); if (constrain) setWidth(Math.max(1, Math.round(n * ratio))); };
  const pct = doc.width ? Math.round((width / doc.width) * 100) : 100;
  return (
    <Modal open={open} onClose={onClose} title="Image Size" subtitle={`Current: ${doc.width} × ${doc.height} px at ${doc.resolution} ppi`} size="md"
      footer={<div className="pro-dialog-footer-row"><span className="grow" /><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={width < 1 || height < 1 || width > 10000 || height > 10000} onClick={() => onApply({ width, height, resolution })}>Resize</button></div>}>
      <div className="pro-form">
        <div className="pro-form-grid">
          <label className="pro-form-field"><span>Width (px)</span><input type="number" className="pro-num wide" min={1} max={10000} value={width} onChange={(e) => setW(Number(e.target.value))} /></label>
          <label className="pro-form-field"><span>Height (px)</span><input type="number" className="pro-num wide" min={1} max={10000} value={height} onChange={(e) => setH(Number(e.target.value))} /></label>
          <label className="pro-form-field"><span>Resolution (ppi)</span><input type="number" className="pro-num wide" min={10} max={1200} value={resolution} onChange={(e) => setResolution(Math.max(10, Math.min(1200, Number(e.target.value) || 72)))} /></label>
          <label className="pro-form-field"><span>Scale</span><input className="pro-num wide" value={`${pct}%`} readOnly /></label>
        </div>
        <label className="pro-check-inline"><input type="checkbox" checked={constrain} onChange={(e) => setConstrain(e.target.checked)} /><span>Constrain proportions</span></label>
        <div className="pro-form-note">Resize resamples every layer, mask, path, guide and text position with high-quality bicubic scaling. The document is capped at 10000 px on each side.</div>
      </div>
    </Modal>
  );
}

// =====================================================================
// Canvas Size dialog
// =====================================================================
const ANCHORS: { id: CanvasAnchor; label: string }[] = [
  { id: 'top-left', label: 'Top left' }, { id: 'top', label: 'Top center' }, { id: 'top-right', label: 'Top right' },
  { id: 'left', label: 'Middle left' }, { id: 'center', label: 'Center' }, { id: 'right', label: 'Middle right' },
  { id: 'bottom-left', label: 'Bottom left' }, { id: 'bottom', label: 'Bottom center' }, { id: 'bottom-right', label: 'Bottom right' },
];

export function CanvasSizeDialog({ open, doc, onClose, onApply }: { open: boolean; doc: ProDoc | null; onClose: () => void; onApply: (o: { width: number; height: number; anchor: CanvasAnchor }) => void }) {
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const [anchor, setAnchor] = useState<CanvasAnchor>('center');
  useEffect(() => { if (open && doc) { setWidth(doc.width); setHeight(doc.height); setAnchor('center'); } }, [open, doc?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!doc) return null;
  const dw = width - doc.width, dh = height - doc.height;
  return (
    <Modal open={open} onClose={onClose} title="Canvas Size" subtitle={`Current: ${doc.width} × ${doc.height} px`} size="md"
      footer={<div className="pro-dialog-footer-row"><span className="grow" /><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={width < 1 || height < 1 || width > 10000 || height > 10000} onClick={() => onApply({ width, height, anchor })}>Apply</button></div>}>
      <div className="pro-form">
        <div className="pro-form-grid">
          <label className="pro-form-field"><span>Width (px)</span><input type="number" className="pro-num wide" min={1} max={10000} value={width} onChange={(e) => setWidth(Math.max(0, Number(e.target.value)))} /></label>
          <label className="pro-form-field"><span>Height (px)</span><input type="number" className="pro-num wide" min={1} max={10000} value={height} onChange={(e) => setHeight(Math.max(0, Number(e.target.value)))} /></label>
        </div>
        <div className="pro-form-field"><span>Anchor</span>
          <div className="pro-anchor-grid" role="group" aria-label="Anchor">
            {ANCHORS.map((a) => (
              <button key={a.id} type="button" className={cls('pro-anchor-cell', anchor === a.id && 'active')} title={a.label} aria-label={a.label} onClick={() => setAnchor(a.id)}>{anchor === a.id ? <span className="pro-anchor-dot" /> : null}</button>
            ))}
          </div>
        </div>
        <div className="pro-form-note">New size: {width} × {height} px ({dw >= 0 ? '+' : ''}{dw} px wide, {dh >= 0 ? '+' : ''}{dh} px tall). Existing content moves according to the anchor. Added canvas is transparent.</div>
      </div>
    </Modal>
  );
}

// =====================================================================
// Export dialog
// =====================================================================
type ExportFormatChoice = ExportFormat | 'modus';
const MODUS_LIMIT = 'Native MODUS project file (JSON). Preserves layers, masks, effects, paths, text, guides, alpha channels, dimensions and settings.';

export function ExportDialog({ open, doc, onClose, onNotify, onModusSaved }: {
  open: boolean; doc: ProDoc | null; onClose: () => void;
  onNotify?: (text: string, tone?: 'info' | 'error' | 'success') => void;
  onModusSaved?: () => void;
}) {
  const [format, setFormat] = useState<ExportFormatChoice>('png');
  const [quality, setQuality] = useState(92);
  const [result, setResult] = useState<{ blob: Blob; url: string; size: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [projectId, setProjectId] = useState('');
  const [tags, setTags] = useState('image-studio-pro, export');
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [downloaded, setDownloaded] = useState('');

  useEffect(() => {
    if (!open) return;
    setResult(null); setError(''); setSavedMsg(''); setDownloaded(''); setBusy(false);
    api('/api/projects').then((d) => setProjects((d.projects || []).map((p: any) => ({ id: p.id, name: p.name })))).catch(() => setProjects([]));
  }, [open]);

  useEffect(() => {
    if (!open || !doc) return;
    let cancelled = false;
    let localUrl = '';
    setBusy(true); setError(''); setDownloaded('');
    const timer = window.setTimeout(async () => {
      try {
        const blob = await exportDoc(doc, format, { quality: Math.max(0.05, Math.min(1, quality / 100)) });
        if (cancelled) return;
        const previewable = ['png', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'modus'].includes(format);
        if (previewable) localUrl = URL.createObjectURL(blob.type ? blob : new Blob([blob], { type: format === 'svg' ? 'image/svg+xml' : 'text/plain' }));
        setResult({ blob, url: localUrl, size: blob.size });
      } catch (e: any) {
        if (!cancelled) { setError(e?.message || 'Export failed.'); setResult(null); }
      } finally {
        if (!cancelled) setBusy(false);
      }
    }, 140);
    return () => { cancelled = true; window.clearTimeout(timer); if (localUrl) URL.revokeObjectURL(localUrl); };
  }, [open, format, quality, doc]);

  if (!doc) return null;
  const spec = format === 'modus' ? null : EXPORT_FORMATS.find((f) => f.value === format);
  const limits = format === 'modus' ? MODUS_LIMIT : spec?.limits || '';
  const fileName = exportFileName(doc, format);
  const qualityRelevant = format === 'jpeg' || format === 'webp';

  const download = () => {
    if (!result) return;
    downloadBlob(result.blob, format === 'modus' && !fileName.endsWith('.modus') ? `${fileName}.modus` : fileName);
    setDownloaded(fileName);
    if (format === 'modus') onModusSaved?.();
    onNotify?.(`Downloaded ${fileName}.`, 'success');
  };

  const saveToLibrary = async () => {
    if (!result) return;
    setSaving(true); setSavedMsg('');
    try {
      const blob = result.blob.type ? result.blob : new Blob([result.blob], { type: format === 'svg' ? 'image/svg+xml' : 'application/octet-stream' });
      const { asset } = await uploadAsset(blob, {
        name: fileName, projectId: projectId || null,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean), source: 'image-studio-pro',
      });
      setSavedMsg(`Saved to Asset Library as “${asset.name}”.`);
      onNotify?.(`Saved “${asset.name}” to the MODUS Asset Library.`, 'success');
    } catch (e: any) {
      setSavedMsg('');
      onNotify?.(e?.message || 'Could not save to the Asset Library.', 'error');
    } finally { setSaving(false); }
  };

  return (
    <Modal
      open={open} onClose={onClose} size="lg" title="Export / Save a Copy"
      subtitle={`${doc.name} · ${doc.width} × ${doc.height} px · ${doc.layers.length} layers`}
      footer={<div className="pro-dialog-footer-row"><span className="pro-export-foot-info">{busy ? 'Preparing…' : result ? formatBytes(result.size) : ''}</span><span className="grow" /><button type="button" className="btn btn-ghost" onClick={onClose}>Close</button><button type="button" className="btn btn-primary" disabled={!result || busy} onClick={download}><FileDown size={14} /> Download {fileName}</button></div>}
    >
      <div className="pro-export-dialog">
        <div className="pro-export-left">
          <div className="pro-export-preview">
            <div className="pro-checker" />
            {busy && <div className="pro-effect-preview-busy"><Spinner size={18} /> Rendering export…</div>}
            {result?.url && ['png', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(format) && <img src={result.url} alt="Export preview" />}
            {format === 'psd' && <div className="pro-export-icon"><LayersIcon size={34} /><span>Layered PSD</span></div>}
            {format === 'tiff' && <div className="pro-export-icon"><LayersIcon size={34} /><span>TIFF image</span></div>}
            {format === 'pdf' && <div className="pro-export-icon"><FileDown size={34} /><span>Single-page PDF</span></div>}
            {format === 'modus' && <div className="pro-export-icon"><FolderOpen size={34} /><span>MODUS project</span></div>}
          </div>
          <div className="pro-export-limit"><InfoIcon size={13} /><span>{limits}</span></div>
        </div>
        <div className="pro-export-right">
          <div className="pro-form">
            <label className="pro-form-field"><span>Format</span>
              <select className="pro-select" value={format} onChange={(e) => { setFormat(e.target.value as ExportFormatChoice); setSavedMsg(''); }}>
                <option value="modus">MODUS Project (.modus) — native, full layers</option>
                {EXPORT_FORMATS.map((f) => <option key={f.value} value={f.value}>{f.label} (.{f.ext}) — {f.limits}</option>)}
              </select>
            </label>
            {qualityRelevant && (
              <label className="pro-form-field"><span>Quality: {quality}%</span><input type="range" min={5} max={100} value={quality} onChange={(e) => setQuality(Number(e.target.value))} /></label>
            )}
            <div className="pro-export-meta">
              <div><span>File name</span><b>{fileName}</b></div>
              <div><span>Estimated size</span><b>{busy ? '…' : result ? formatBytes(result.size) : '—'}</b></div>
              <div><span>Status</span><b>{downloaded ? `Downloaded ${downloaded}` : 'Not downloaded yet'}</b></div>
            </div>
            {error && <div className="pro-dialog-error"><AlertTriangle size={14} /> {error}</div>}
          </div>
          <div className="pro-export-library">
            <div className="pro-prop-section">Save a copy to MODUS</div>
            <div className="pro-form-grid">
              <label className="pro-form-field"><span>Project</span>
                <select className="pro-select" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                  <option value="">Asset Library only (no project)</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <label className="pro-form-field"><span>Tags (comma separated)</span><input className="pro-input" value={tags} onChange={(e) => setTags(e.target.value)} /></label>
            </div>
            <button type="button" className="btn btn-primary" disabled={!result || busy || saving} onClick={saveToLibrary}>
              {saving ? <Loader2 size={14} className="spin" /> : <Upload size={14} />} Save to Asset Library{projectId ? ' and Project' : ''}
            </button>
            {savedMsg && <div className="pro-export-saved"><Check size={13} /> {savedMsg}</div>}
            <div className="pro-form-note">This writes a new asset through the MODUS upload API. Save current edits as .modus first to keep layers. PSD export writes layered raster pixels and does not write masks, live text, paths or smart objects. XCF export is not offered.</div>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// =====================================================================
// Preferences dialog
// =====================================================================
export type ProPrefs = {
  rulerUnit: 'px' | 'in' | 'cm' | 'mm' | '%';
  defaultWorkspace: WorkspaceId;
  tooltips: boolean;
  maxHistory: number;
  fitOnOpen: boolean;
};
export const DEFAULT_PREFS: ProPrefs = { rulerUnit: 'px', defaultWorkspace: 'photoshop', tooltips: true, maxHistory: 30, fitOnOpen: true };

export function PreferencesDialog({ open, onClose, prefs, onChange }: { open: boolean; onClose: () => void; prefs: ProPrefs; onChange: (p: ProPrefs) => void }) {
  const set = (patch: Partial<ProPrefs>) => onChange({ ...prefs, ...patch });
  return (
    <Modal open={open} onClose={onClose} title="Preferences" subtitle="Workspace settings are saved in this browser" size="md"
      footer={<div className="pro-dialog-footer-row"><span className="grow" /><button type="button" className="btn btn-primary" onClick={onClose}>Done</button></div>}>
      <div className="pro-form">
        <div className="pro-prop-section">General</div>
        <label className="pro-form-field"><span>Default workspace on open</span>
          <select className="pro-select" value={prefs.defaultWorkspace} onChange={(e) => set({ defaultWorkspace: e.target.value as WorkspaceId })}>
            <option value="photoshop">Photoshop Workspace</option><option value="gimp">GIMP Workspace</option>
          </select>
        </label>
        <label className="pro-form-field"><span>Rulers unit</span>
          <select className="pro-select" value={prefs.rulerUnit} onChange={(e) => set({ rulerUnit: e.target.value as ProPrefs['rulerUnit'] })}>
            <option value="px">Pixels</option><option value="in">Inches</option><option value="cm">Centimeters</option><option value="mm">Millimeters</option><option value="%">Percent</option>
          </select>
        </label>
        <label className="pro-check-inline"><input type="checkbox" checked={prefs.tooltips} onChange={(e) => set({ tooltips: e.target.checked })} /><span>Show tooltips on toolbar and panel buttons</span></label>
        <label className="pro-check-inline"><input type="checkbox" checked={prefs.fitOnOpen} onChange={(e) => set({ fitOnOpen: e.target.checked })} /><span>Fit document on screen when opened</span></label>
        <label className="pro-form-field"><span>Maximum undo history states: {prefs.maxHistory}</span>
          <input type="range" min={10} max={60} step={5} value={prefs.maxHistory} onChange={(e) => set({ maxHistory: Number(e.target.value) })} />
        </label>
        <div className="pro-form-note">Panel layout, tool options, swatches, recent files and these preferences persist in localStorage for each workspace. Use Window → Workspace → Reset to restore default panels.</div>
      </div>
    </Modal>
  );
}

// =====================================================================
// Keyboard shortcuts dialog
// =====================================================================
export const SHORTCUT_GROUPS: { title: string; items: [string, string][] }[] = [
  { title: 'File', items: [['Ctrl+N', 'New document'], ['Ctrl+O', 'Open file'], ['Ctrl+S', 'Save .modus project'], ['Ctrl+Shift+S', 'Save As (.modus)'], ['Ctrl+Alt+S', 'Save a Copy (opens Export)'], ['Ctrl+Alt+E', 'Export As'], ['Ctrl+W', 'Close document'], ['Ctrl+Tab', 'Next document'], ['Ctrl+Shift+Tab', 'Previous document']] },
  { title: 'Edit', items: [['Ctrl+Z', 'Undo'], ['Ctrl+Shift+Z / Ctrl+Y', 'Redo'], ['Ctrl+X', 'Cut selection'], ['Ctrl+C', 'Copy selection (or active layer)'], ['Ctrl+V', 'Paste as new layer'], ['Ctrl+T', 'Free Transform (Move tool with transform handles)'], ['Alt+Backspace', 'Fill with foreground color'], ['Ctrl+Backspace', 'Fill with background color'], ['Delete', 'Clear selected pixels / delete active layer if no selection']] },
  { title: 'Select', items: [['Ctrl+A', 'Select all'], ['Ctrl+D / Ctrl+Shift+A', 'Deselect'], ['Ctrl+Shift+D', 'Reselect'], ['Ctrl+Shift+I', 'Inverse selection'], ['Shift+Click', 'Add to selection while drawing'], ['Alt+Click', 'Subtract from selection while drawing']] },
  { title: 'Layers & Adjustments', items: [['Ctrl+Shift+N', 'New layer'], ['Ctrl+J', 'Duplicate layer'], ['Ctrl+G', 'Group layers'], ['Ctrl+Shift+G', 'Ungroup layers'], ['Ctrl+E', 'Merge down'], ['Ctrl+Shift+E', 'Merge visible'], ['Ctrl+Alt+Shift+E', 'Flatten image'], ['Ctrl+L', 'Levels'], ['Ctrl+M', 'Curves'], ['Ctrl+U', 'Hue/Saturation'], ['Ctrl+I', 'Invert'], ['Ctrl+B', 'Color Balance'], ['Ctrl+Alt+F', 'Repeat last filter/adjustment']] },
  { title: 'View', items: [['Ctrl++ / Ctrl+=', 'Zoom in'], ['Ctrl+-', 'Zoom out'], ['Ctrl+0', 'Fit on screen'], ['Ctrl+1', 'Actual pixels (100%)'], ['Ctrl+R', 'Show/hide rulers'], ['Ctrl+;', 'Show/hide guides'], ["Ctrl+'", 'Show/hide grid'], ['Ctrl+Shift+;', 'Snap on/off'], ['Tab', 'Hide/show panels (focus mode)'], ['F', 'Fullscreen editing'], ['Esc', 'Cancel draft path, crop preview or exit fullscreen']] },
  { title: 'Tools', items: [['V', 'Move'], ['M', 'Marquee (rect/ellipse)'], ['L', 'Lasso'], ['W', 'Quick Selection / Magic Wand'], ['C', 'Crop'], ['I', 'Eyedropper'], ['J', 'Spot Healing'], ['B', 'Brush'], ['S', 'Clone Stamp'], ['E', 'Eraser'], ['G', 'Gradient / Paint Bucket'], ['U', 'Shape'], ['T', 'Horizontal Type'], ['P', 'Pen'], ['A', 'Path Selection'], ['H', 'Hand'], ['R', 'Rotate View'], ['Z', 'Zoom'], ['X', 'Swap foreground/background colors'], ['D', 'Default colors'], ['[ / ]', 'Decrease / increase brush size']] },
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  useEffect(() => { if (open) setQ(''); }, [open]);
  const groups = SHORTCUT_GROUPS.map((g) => ({ ...g, items: g.items.filter(([k, v]) => !q || `${k} ${v}`.toLowerCase().includes(q.toLowerCase())) })).filter((g) => g.items.length);
  return (
    <Modal open={open} onClose={onClose} title="Keyboard Shortcuts" subtitle="Shortcuts work in both workspaces" size="lg">
      <div className="pro-shortcuts-dialog">
        <div className="pro-shortcuts-search"><Search size={14} /><input className="pro-input grow" placeholder="Search shortcuts…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></div>
        <div className="pro-shortcuts-cols">
          {groups.map((g) => (
            <div className="pro-shortcuts-group" key={g.title}>
              <div className="pro-prop-section">{g.title}</div>
              {g.items.map(([k, v]) => <div className="pro-shortcut-row" key={k}><kbd>{k}</kbd><span>{v}</span></div>)}
            </div>
          ))}
          {groups.length === 0 && <div className="pro-panel-empty">No shortcuts match “{q}”.</div>}
        </div>
        <div className="pro-form-note">Shortcuts are ignored while you type in a text field or the canvas text editor. Use Edit → Keyboard Shortcuts to view this list.</div>
      </div>
    </Modal>
  );
}

// =====================================================================
// System information dialog
// =====================================================================
export function SystemInfoDialog({ open, onClose, workspace, docCount, doc }: { open: boolean; onClose: () => void; workspace: WorkspaceId; docCount: number; doc: ProDoc | null }) {
  const [webpOk, setWebpOk] = useState(true);
  useEffect(() => {
    if (!open) return;
    try { const c = document.createElement('canvas'); c.width = 2; c.height = 2; setWebpOk(c.toDataURL('image/webp').startsWith('data:image/webp')); } catch { setWebpOk(false); }
  }, [open]);
  if (!open) return null;
  const nav = navigator as any;
  let storageChars = 0;
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i) || ''; storageChars += k.length + (localStorage.getItem(k) || '').length; } } catch { /* storage blocked */ }
  const rows: [string, string][] = [
    ['MODUS version', `v${APP_VERSION}`],
    ['Application', 'MODUS Professional Image Studio'],
    ['Active workspace', workspace === 'gimp' ? 'GIMP Workspace' : 'Photoshop Workspace'],
    ['Open documents', String(docCount)],
    ['Active document', doc ? `${doc.name} · ${doc.width} × ${doc.height} px · ${doc.resolution} ppi · ${doc.layers.length} layers` : 'None'],
    ['Browser', nav.userAgent || 'Unknown'],
    ['Platform', nav.platform || 'Unknown'],
    ['CPU threads', String(nav.hardwareConcurrency ?? 'Unknown')],
    ['Device memory', nav.deviceMemory ? `~${nav.deviceMemory} GB` : 'Not reported by browser'],
    ['Screen', `${window.screen.width} × ${window.screen.height} px · DPR ${window.devicePixelRatio}`],
    ['Language', navigator.language],
    ['WebP encode support', webpOk ? 'Yes' : 'No (WebP export uses canvas encoder)'],
    ['Local storage used', `${(storageChars / 1024).toFixed(1)} KB of saved workspace/project data`],
    ['Canvas limit', 'Documents up to 10000 px per side (browser memory limited)'],
    ['Zoom range', '1% – 3200%'],
    ['PSD import/export library', 'ag-psd 34.4.6'],
    ['XCF import library', '@theprogrammingiantpanda/xcfreader 1.1.0'],
    ['TIFF library', 'utif 3.1.0'],
    ['GIF library', 'gifenc 1.0.3'],
    ['PDF libraries', 'pdf-lib 1.17.1 (export) · pdfjs-dist 4.10.38 (import)'],
    ['Render engine', 'Shared MODUS ProImage canvas engine (OffscreenCanvas not required)'],
  ];
  return (
    <Modal open={open} onClose={onClose} title="System Information" subtitle="Runtime, libraries and limits for this browser" size="lg">
      <div className="pro-sysinfo">
        <table><tbody>{rows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody></table>
        <div className="pro-form-note">XCF import reads pixel layers and groups from the XCF file. XCF export is not supported. PSD export is flattened-layer raster PSD; live text, masks, paths and smart objects are not written. SVG and PDF export flatten the composite.</div>
      </div>
    </Modal>
  );
}

// =====================================================================
// Help / manual / about dialogs
// =====================================================================
export type HelpKind = 'help' | 'tools' | 'manual' | 'gimp-about' | 'about';

export function HelpDialog({ open, kind, workspace, onClose }: { open: boolean; kind: HelpKind; workspace: WorkspaceId; onClose: () => void }) {
  const [q, setQ] = useState('');
  useEffect(() => { if (open) setQ(''); }, [open, kind]);
  if (!open) return null;
  const titles: Record<HelpKind, string> = {
    help: 'MODUS Help', tools: 'Tool Documentation', manual: 'MODUS GIMP Workspace Manual',
    'gimp-about': 'About MODUS GIMP Workspace', about: 'About MODUS Professional Image Studio',
  };
  const subtitles: Record<HelpKind, string> = {
    help: 'Quick start, workflows and workspace overview', tools: 'Every tool, its shortcut and what it does',
    manual: 'How the GIMP workspace is organized', 'gimp-about': 'Original MODUS branding on a GIMP-style desktop layout', about: 'Shared engine · two desktop workspaces',
  };
  const tools = TOOL_LIST.filter((t) => !q || `${t.label} ${t.hint} ${t.shortcut || ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal open={open} onClose={onClose} title={titles[kind]} subtitle={subtitles[kind]} size="lg">
      <div className="pro-help-dialog">
        {kind === 'help' && (
          <>
            <div className="pro-help-grid">
              <section><h4>1 · Choose a workspace</h4><p>Use the workspace switcher at the top left to select the <b>Photoshop Workspace</b> (menus, options bar, vertical tool strip, right panel docks) or the <b>GIMP Workspace</b> (left toolbox grid, Tool Options beneath, upper and lower right docks). Both edit the same documents with the same engine.</p></section>
              <section><h4>2 · Open or create</h4><p>File → New (<kbd>Ctrl+N</kbd>) creates a blank document. File → Open (<kbd>Ctrl+O</kbd>) imports PSD, XCF, PNG, JPG, WEBP, GIF, TIFF, BMP, SVG, PDF or a saved .modus project. File → Open from Asset Library pulls any MODUS asset directly onto the canvas.</p></section>
              <section><h4>3 · Paint, select, adjust</h4><p>Pick a tool (the options bar or Tool Options panel changes), set brush/selection settings, paint on the canvas. Use Select for marquees, lassos, Magic Wand, Color Range, feather and grow. Apply Adjustments and Filters from their dialogs with live preview. Each change is tracked in History with Undo/Redo.</p></section>
              <section><h4>4 · Layers and masks</h4><p>Double-click a layer name to rename it. Drag layers to reorder. Right-click for duplicate, delete, rasterize, layer style, mask and clipping commands. Layer masks use the active selection. Layer effects (drop shadow, glow, stroke, bevel) stay editable on the layer.</p></section>
              <section><h4>5 · Save and export</h4><p>File → Save writes a native .modus project (layers, masks, effects, paths, text, guides, alpha channels and settings). File → Export or Export As downloads PNG, JPG, WEBP, GIF, TIFF, BMP, SVG, PDF or layered PSD. Save a Copy to the Asset Library or a project from the Export dialog.</p></section>
              <section><h4>6 · Transfer to other MODUS studios</h4><p>Use the Send To button (or File → Send To) to upload the flattened composite and open it in Design Studio, Photo Studio, AI Studio (Image Studio) or Video Studio, or save it to the Asset Library and Project Manager.</p></section>
            </div>
            <div className="pro-help-note"><InfoIcon size={14} /><span>All image processing runs locally in your browser through the shared MODUS image engine. No external image service is called.</span></div>
          </>
        )}
        {kind === 'tools' && (
          <>
            <div className="pro-shortcuts-search"><Search size={14} /><input className="pro-input grow" placeholder="Search tools…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></div>
            <div className="pro-tools-doc-list">
              {tools.map((t) => (
                <div className="pro-tool-doc-row" key={t.id}>
                  <span className="pro-tool-doc-icon"><t.icon size={15} /></span>
                  <div><b>{t.label}</b>{t.shortcut && <kbd>{t.shortcut}</kbd>}<p>{t.hint}</p></div>
                </div>
              ))}
              {tools.length === 0 && <div className="pro-panel-empty">No tools match “{q}”.</div>}
            </div>
            <div className="pro-form-note">Some GIMP tool names map to shared engine behaviors (for example Airbrush shares the Brush engine, MyPaint Brush uses textured presets, Perspective Clone uses the Clone engine with a foreground-focused sampling mode, Handle Transform shares Free Transform).</div>
          </>
        )}
        {kind === 'manual' && (
          <div className="pro-help-grid">
            <section><h4>Left toolbox</h4><p>A compact icon grid holds four groups: Selection, Paint, Transform and Other. Hover a tool to read its name and shortcut. Click a tool button with a small corner arrow, or right-click / click-and-hold the button, to open the tool flyout and choose a related tool. Foreground and background color swatches sit below the toolbox; the small black/white icon resets them and the curved arrow swaps them.</p></section>
            <section><h4>Tool Options</h4><p>The active tool’s settings sit directly below the toolbox. For example Paintbrush shows Brush, Size, Aspect Ratio, Angle, Spacing, Dynamics, Force, Opacity and Paint Mode. Rotate shows Transform Target, Direction, Interpolation, Clipping, Preview and Guides. Bucket Fill shows Fill Type, Affected Area, Threshold and Opacity. Selection tools show Replace, Add, Subtract, Intersect, Feather, Rounded Corners and Anti-Aliasing where the engine supports them.</p></section>
            <section><h4>Right docks</h4><p>The upper dock holds Layers, Channels and Paths tabs. The lower dock holds Brushes, Patterns and Gradients tabs. Extra tabs or floating windows can be opened from Windows → Dockable Dialogs: Undo History, Color Palette, Fonts, Navigation, Tool Options, Color, Adjustments, Properties, Character, Paragraph, Info, Brush Settings. Drag dock splitters to resize. Drag tabs onto another dock to regroup. Use the tab menu to detach a panel into a floating window, collapse it, or close it. Windows → Recently Closed Docks brings closed panels back and Windows → Reset Window Positions restores the GIMP layout.</p></section>
            <section><h4>GIMP menus</h4><p>File, Edit, Select, View, Image, Layer, Colors, Tools, Filters, Windows and Help follow the GIMP order. Menu items run on the shared engine. Items that need a selection, an alpha channel or a raster layer stay enabled only when they can act.</p></section>
            <section><h4>Layers panel</h4><p>The top of the panel has the layer mode (blend) list, opacity slider and lock buttons for Pixels, Position and Alpha. Rows show visibility, a thumbnail, the name, group expanders and mask/clipping badges. Bottom buttons create a new layer or group, raise or lower the active layer, duplicate, anchor (merge down), and delete.</p></section>
            <section><h4>Differences from GIMP</h4><p>MODUS uses its own engine and original branding. GIMP’s GEGL stack and plug-in catalog are not included; filters and colors use MODUS’s built-in 8-bit RGB engine. GIMP-specific image modes beyond RGB 8-bit (precision modes, CMYK, soft-proof color management) are shown but not applied.</p></section>
          </div>
        )}
        {kind === 'gimp-about' && (
          <div className="pro-about-box">
            <div className="pro-about-logo">MODUS <span>GIMP Workspace</span></div>
            <p>Version {APP_VERSION} · part of MODUS Professional Image Studio. This workspace recreates the traditional GIMP desktop structure: left toolbox grid, Tool Options beneath the toolbox, upper and lower right docks, GIMP menu order and a compact status bar. It shares one image engine with the Photoshop workspace, so documents, layers, masks, filters and file formats are identical between layouts.</p>
            <p>MODUS is an independent product. GIMP is a trademark of its respective developers. This workspace is a layout recreation with original MODUS branding and does not contain GIMP source code, GEGL or GIMP plug-ins.</p>
          </div>
        )}
        {kind === 'about' && (
          <div className="pro-about-box">
            <div className="pro-about-logo">MODUS <span>Professional Image Studio</span></div>
            <p>Version {APP_VERSION} · two recognizable desktop editing workspaces (Photoshop and GIMP layouts) on one shared raster, vector, text and layer engine, with real adjustments, filters, selections, paths, masks, effects, undo history and import/export.</p>
            <p>Adobe Photoshop and GIMP are trademarks of their respective owners. MODUS provides original branding and independent implementations of recognizable desktop layouts. Active workspace: {workspace === 'gimp' ? 'GIMP Workspace' : 'Photoshop Workspace'}.</p>
          </div>
        )}
      </div>
    </Modal>
  );
}

// =====================================================================
// Send To / MODUS integration dialog
// =====================================================================
export function IntegrationDialog({ open, doc, projectDefault, onClose, onNotify }: {
  open: boolean; doc: ProDoc | null; projectDefault?: string | null;
  onClose: () => void; onNotify?: (text: string, tone?: 'info' | 'error' | 'success') => void;
}) {
  const navigate = useNavigate();
  const [preview, setPreview] = useState('');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [projectId, setProjectId] = useState(projectDefault || '');
  const [tags, setTags] = useState('image-studio-pro, composite');
  const [busy, setBusy] = useState<string | null>(null);
  const [savedAsset, setSavedAsset] = useState<Asset | null>(null);
  const cacheRef = useRef<{ projectId: string; asset: Asset } | null>(null);

  useEffect(() => {
    if (!open || !doc) return;
    let cancelled = false; let url = '';
    setPreparing(true); setSavedAsset(null); cacheRef.current = null; setBusy(null);
    setProjectId(projectDefault || '');
    api('/api/projects').then((d) => { if (!cancelled) setProjects((d.projects || []).map((p: any) => ({ id: p.id, name: p.name }))); }).catch(() => { if (!cancelled) setProjects([]); });
    (async () => {
      try {
        const canvas = await flattenToCanvas(doc);
        const b = await canvasToBlob(canvas, 'image/png');
        if (cancelled) return;
        url = URL.createObjectURL(b);
        setBlob(b); setPreview(url);
      } catch (e: any) {
        if (!cancelled) onNotify?.(e?.message || 'Could not render the composite.', 'error');
      } finally { if (!cancelled) setPreparing(false); }
    })();
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [open, doc]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!doc) return null;

  const ensureAsset = async (label: string): Promise<Asset | null> => {
    if (savedAsset) return savedAsset;
    if (cacheRef.current && cacheRef.current.projectId === projectId) { setSavedAsset(cacheRef.current.asset); return cacheRef.current.asset; }
    if (!blob) return null;
    setBusy(label);
    try {
      const { asset } = await uploadAsset(blob, {
        name: `${doc.name.replace(/\.[^.]+$/, '') || 'composite'}.png`,
        projectId: projectId || null,
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean), source: 'image-studio-pro',
      });
      cacheRef.current = { projectId, asset };
      setSavedAsset(asset);
      return asset;
    } catch (e: any) {
      onNotify?.(e?.message || 'Upload failed. Check the MODUS server connection.', 'error');
      return null;
    } finally { setBusy(null); }
  };

  const q = () => (projectId ? `&project=${encodeURIComponent(projectId)}` : '');
  const saveHere = async () => { const a = await ensureAsset('save'); if (a) onNotify?.(`Saved “${a.name}” to the MODUS Asset Library${projectId ? ' and project' : ''}.`, 'success'); };
  const openIn = async (target: 'design' | 'photo' | 'image' | 'video' | 'editor' | 'gif') => {
    const label = target === 'image' ? 'ai' : target;
    const a = await ensureAsset(label);
    if (!a) return;
    onNotify?.(`Transferred “${a.name}” to ${target === 'image' ? 'AI Studio (Image Studio)' : target === 'design' ? 'Design Studio' : target === 'photo' ? 'Photo Studio' : target === 'video' ? 'Video Studio' : target === 'editor' ? 'Video Editor' : 'GIF Studio'}.`, 'success');
    const paths: Record<string, string> = {
      design: `/design?asset=${a.id}${q()}`,
      photo: `/photo?asset=${a.id}${q()}`,
      image: `/image?asset=${a.id}${q()}&prompt=${encodeURIComponent(`Refine the imported Image Studio Pro composite “${doc.name}”`)}`,
      video: `/video?asset=${a.id}${q()}`,
      editor: `/editor?project=${encodeURIComponent(projectId || '')}`,
      gif: `/gif?asset=${a.id}${q()}`,
    };
    onClose();
    navigate(paths[target]);
  };

  const Row = ({ title, sub, icon, action, onClick, label }: { title: string; sub: string; icon: React.ReactNode; action: string; onClick: () => void; label: string }) => (
    <div className="pro-transfer-row">
      <span className="pro-transfer-icon">{icon}</span>
      <div className="pro-transfer-info"><b>{title}</b><p>{sub}</p></div>
      <button type="button" className="btn btn-ghost" disabled={!blob || !!busy} onClick={onClick}>{busy === label ? <Loader2 size={14} className="spin" /> : <ArrowUpRight size={14} />} {busy === label ? 'Transferring…' : action}</button>
    </div>
  );

  return (
    <Modal open={open} onClose={onClose} title="Send To / MODUS Integration" subtitle="Flatten the composite to PNG and transfer it directly to another MODUS studio" size="lg">
      <div className="pro-integration-dialog">
        <div className="pro-transfer-preview">
          <div className="pro-checker" />
          {preview ? <img src={preview} alt="Flattened composite preview" /> : preparing ? <div className="pro-effect-preview-busy"><Spinner size={18} /> Rendering composite…</div> : null}
        </div>
        <div className="pro-transfer-form">
          <label className="pro-form-field"><span>Destination project (Project Manager)</span>
            <select className="pro-select" value={projectId} onChange={(e) => { setProjectId(e.target.value); setSavedAsset(null); }}>
              <option value="">No project (Asset Library only)</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="pro-form-field"><span>Tags for the new asset</span><input className="pro-input" value={tags} onChange={(e) => setTags(e.target.value)} /></label>
          <div className="pro-form-note">The transfer uploads one flattened PNG asset through the MODUS API. Save the .modus project for layered hand-off. {savedAsset && <>Uploaded as “{savedAsset.name}”.</>}</div>
        </div>
        <div className="pro-transfer-list">
          <Row title="Asset Library &amp; Project Manager" sub="Save the PNG to the shared library. With a project selected it is also attached to that project." icon={<FolderOpen size={16} />} action={savedAsset ? 'Saved — Save Again' : 'Save to Library'} label="save" onClick={saveHere} />
          <Row title="Design Studio" sub="Open the PNG in Design Studio. Design Studio covers MODUS thumbnail, cover, poster, logo and brand-layout workflows (there is no separate Thumbnail Creator, Texture Creator or Brand Studio page)." icon={<LayersIcon size={16} />} action="Open in Design Studio" label="design" onClick={() => openIn('design')} />
          <Row title="Photo Studio" sub="Open the PNG as a layered editing source in the MODUS Photo Studio." icon={<Monitor size={16} />} action="Open in Photo Studio" label="photo" onClick={() => openIn('photo')} />
          <Row title="AI Studio (Image Studio)" sub="Open the PNG as the img2img reference in MODUS Image Studio / AI Studio." icon={<Search size={16} />} action="Send to AI Studio" label="ai" onClick={() => openIn('image')} />
          <Row title="Video Studio" sub="Open the PNG as the Image → Video reference for a new motion scene." icon={<Play size={16} />} action="Send to Video Studio" label="video" onClick={() => openIn('video')} />
          <Row title="Video Editor" sub="Attach the asset to the destination project and open its timeline in the Video Editor." icon={<Monitor size={16} />} action="Open Project in Video Editor" label="editor" onClick={() => openIn('editor')} />
          <Row title="GIF Studio" sub="Open the PNG for GIF, loop and sticker creation." icon={<Play size={16} />} action="Open in GIF Studio" label="gif" onClick={() => openIn('gif')} />
          <Row title="Video Studio / Brand assets via Design Studio" sub="For thumbnails and brand kits, use Design Studio above; its presets include YouTube thumbnails and social covers." icon={<InfoIcon size={16} />} action="Open Design Studio" label="design" onClick={() => openIn('design')} />
        </div>
        <div className="pro-help-note"><InfoIcon size={14} /><span>MODUS File Manager maps to the Asset Library and Project Manager. This MODUS build has no pages named File Manager, Thumbnail Creator, Texture Creator or Brand Studio, so transfers target the studios that provide those functions.</span></div>
      </div>
    </Modal>
  );
}

// =====================================================================
// Color Range dialog
// =====================================================================
export function ColorRangeDialog({ open, onClose, initialColor, onApply }: {
  open: boolean; onClose: () => void; initialColor: string;
  onApply: (o: { color: string; tolerance: number; mode: 'new' | 'add' | 'subtract' | 'intersect' }) => void;
}) {
  const [color, setColor] = useState(initialColor);
  const [tolerance, setTolerance] = useState(40);
  const [mode, setMode] = useState<'new' | 'add' | 'subtract' | 'intersect'>('new');
  useEffect(() => { if (open) { setColor(initialColor); setTolerance(40); setMode('new'); } }, [open, initialColor]);
  return (
    <Modal open={open} onClose={onClose} title="Color Range" subtitle="Select pixels similar to a target color across the composite" size="md"
      footer={<div className="pro-dialog-footer-row"><span className="grow" /><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" onClick={() => onApply({ color, tolerance, mode })}>Select</button></div>}>
      <div className="pro-form">
        <div className="pro-form-grid">
          <label className="pro-form-field"><span>Sampled color</span><input type="color" value={color} onChange={(e) => setColor(e.target.value)} /></label>
          <label className="pro-form-field"><span>Selection mode</span>
            <select className="pro-select" value={mode} onChange={(e) => setMode(e.target.value as any)}><option value="new">Replace selection</option><option value="add">Add to selection</option><option value="subtract">Subtract from selection</option><option value="intersect">Intersect with selection</option></select>
          </label>
        </div>
        <label className="pro-form-field"><span>Fuzziness / tolerance: {tolerance}</span><input type="range" min={0} max={140} value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} /></label>
        <div className="pro-form-note">Color Range compares every composite pixel against the chosen color in RGB space. Lower tolerance selects closer colors; higher tolerance includes more shades.</div>
      </div>
    </Modal>
  );
}

// =====================================================================
// Fill dialog
// =====================================================================
export type FillContents = 'fg' | 'bg' | 'white' | 'black' | 'gray50' | 'pattern';
export function FillDialog({ open, onClose, onApply }: {
  open: boolean; onClose: () => void;
  onApply: (o: { contents: FillContents; opacity: number; preserveAlpha: boolean }) => void;
}) {
  const [contents, setContents] = useState<FillContents>('fg');
  const [opacity, setOpacity] = useState(100);
  const [preserveAlpha, setPreserveAlpha] = useState(false);
  useEffect(() => { if (open) { setContents('fg'); setOpacity(100); setPreserveAlpha(false); } }, [open]);
  return (
    <Modal open={open} onClose={onClose} title="Fill" subtitle="Fill the active selection or the whole active layer" size="md"
      footer={<div className="pro-dialog-footer-row"><span className="grow" /><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" onClick={() => onApply({ contents, opacity, preserveAlpha })}>OK</button></div>}>
      <div className="pro-form">
        <label className="pro-form-field"><span>Contents</span>
          <select className="pro-select" value={contents} onChange={(e) => setContents(e.target.value as FillContents)}>
            <option value="fg">Foreground Color</option><option value="bg">Background Color</option><option value="white">White</option><option value="black">Black</option><option value="gray50">50% Gray</option><option value="pattern">Pattern (from Patterns panel)</option>
          </select>
        </label>
        <label className="pro-form-field"><span>Opacity: {opacity}%</span><input type="range" min={1} max={100} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} /></label>
        <label className="pro-check-inline"><input type="checkbox" checked={preserveAlpha} onChange={(e) => setPreserveAlpha(e.target.checked)} /><span>Preserve transparency (only paint where pixels already exist)</span></label>
        <div className="pro-form-note">Fill respects the active selection mask. Non-raster layers are rasterized if you fill them.</div>
      </div>
    </Modal>
  );
}

// =====================================================================
// Stroke dialog
// =====================================================================
export function StrokeDialog({ open, onClose, hasSelection, hasPath, onApply }: {
  open: boolean; onClose: () => void; hasSelection: boolean; hasPath: boolean;
  onApply: (o: { width: number; color: string; opacity: number }) => void;
}) {
  const [width, setWidth] = useState(3);
  const [color, setColor] = useState('#ff2333');
  const [opacity, setOpacity] = useState(100);
  useEffect(() => { if (open) { setWidth(3); setColor('#ff2333'); setOpacity(100); } }, [open]);
  return (
    <Modal open={open} onClose={onClose} title="Stroke" subtitle="Stroke the active path, or the active selection outline" size="md"
      footer={<div className="pro-dialog-footer-row"><span className="grow" /><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={!hasSelection && !hasPath} onClick={() => onApply({ width, color, opacity })}>Stroke</button></div>}>
      <div className="pro-form">
        <div className="pro-form-grid">
          <label className="pro-form-field"><span>Width (px)</span><input type="number" className="pro-num wide" min={1} max={200} value={width} onChange={(e) => setWidth(Math.max(1, Math.min(200, Number(e.target.value) || 1)))} /></label>
          <label className="pro-form-field"><span>Color</span><input type="color" value={color} onChange={(e) => setColor(e.target.value)} /></label>
          <label className="pro-form-field"><span>Opacity: {opacity}%</span><input type="range" min={1} max={100} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} /></label>
        </div>
        <div className="pro-form-note">{hasPath ? 'The active path is stroked with the chosen color and width.' : hasSelection ? 'The selection outline is traced into a temporary path and stroked on the active layer.' : 'Make a selection or select a path first.'}</div>
      </div>
    </Modal>
  );
}

// =====================================================================
// Print Size dialog
// =====================================================================
export function PrintSizeDialog({ open, doc, onClose, onApply }: { open: boolean; doc: ProDoc | null; onClose: () => void; onApply: (o: { resolution: number }) => void }) {
  const [resolution, setResolution] = useState(72);
  useEffect(() => { if (open && doc) setResolution(doc.resolution || 72); }, [open, doc?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!doc) return null;
  const wIn = doc.width / Math.max(1, resolution), hIn = doc.height / Math.max(1, resolution);
  return (
    <Modal open={open} onClose={onClose} title="Print Size" subtitle="Set print resolution; pixel dimensions do not change" size="md"
      footer={<div className="pro-dialog-footer-row"><span className="grow" /><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" onClick={() => onApply({ resolution })}>Set</button></div>}>
      <div className="pro-form">
        <div className="pro-form-grid">
          <label className="pro-form-field"><span>Width</span><input className="pro-num wide" value={`${wIn.toFixed(2)} in / ${(wIn * 2.54).toFixed(2)} cm`} readOnly /></label>
          <label className="pro-form-field"><span>Height</span><input className="pro-num wide" value={`${hIn.toFixed(2)} in / ${(hIn * 2.54).toFixed(2)} cm`} readOnly /></label>
          <label className="pro-form-field"><span>Resolution (ppi)</span><input type="number" className="pro-num wide" min={10} max={2400} value={resolution} onChange={(e) => setResolution(Math.max(10, Math.min(2400, Number(e.target.value) || 72)))} /></label>
        </div>
        <div className="pro-form-note">Pixels: {doc.width} × {doc.height}. Higher ppi gives a smaller printed size at the same pixel count.</div>
      </div>
    </Modal>
  );
}

// =====================================================================
// Layer Style dialog (persistent layer effects)
// =====================================================================
export const LAYER_STYLE_IDS = ['drop_shadow', 'inner_shadow', 'outer_glow', 'inner_glow', 'stroke', 'bevel_emboss'] as const;
export const STYLE_KEY: Record<string, string> = { drop_shadow: 'dropShadow', inner_shadow: 'innerShadow', outer_glow: 'outerGlow', inner_glow: 'innerGlow', stroke: 'stroke', bevel_emboss: 'bevel' };
function styleSummary(id: string, entry: any): string {
  if (!entry) return '';
  if (id === 'stroke') return `Width ${entry.width}px · ${entry.color}`;
  if (id === 'drop_shadow' || id === 'inner_shadow') return `Distance ${Math.round(entry.distance || 0)}px · Blur ${entry.blur}px · ${Math.round((entry.opacity || 0) * 100)}%`;
  if (id === 'outer_glow' || id === 'inner_glow') return `Blur ${entry.blur}px · ${Math.round((entry.opacity || 0) * 100)}% · ${entry.color}`;
  if (id === 'bevel_emboss') return `Depth ${entry.depth}% · Size ${entry.size}px · ${entry.angle}°`;
  return '';
}
export function LayerStyleDialog({ open, layer, onClose, onEdit, onToggle, onRemove }: {
  open: boolean; layer: ProDoc['layers'][number] | null; onClose: () => void;
  onEdit: (effectId: string) => void; onToggle: (effectId: string, enabled: boolean) => void; onRemove: (effectId: string) => void;
}) {
  if (!layer) return null;
  const fx = (layer.effects || {}) as any;
  const anyOn = LAYER_STYLE_IDS.some((id) => fx[STYLE_KEY[id]]?.enabled);
  return (
    <Modal open={open} onClose={onClose} title="Layer Style" subtitle={`${layer.name} · effects stay editable and render non-destructively`} size="md"
      footer={<div className="pro-dialog-footer-row"><span className="pro-form-note grow">Effects preview live in the canvas.</span><button type="button" className="btn btn-primary" onClick={onClose}>Done</button></div>}>
      <div className="pro-layerstyle-dialog">
        {LAYER_STYLE_IDS.map((id) => {
          const def = ALL_FILTERS.find((f) => f.id === id);
          const entry = fx[STYLE_KEY[id]];
          const on = !!entry?.enabled;
          const summary = styleSummary(id, entry);
          return (
            <div className={`pro-layerstyle-row ${on ? 'on' : ''}`} key={id}>
              <label className="pro-check-inline"><input type="checkbox" checked={on} onChange={(e) => { if (e.target.checked && !entry) onEdit(id); else onToggle(id, e.target.checked); }} /><span>{def?.label || id}</span></label>
              <span className="pro-layerstyle-summary">{on ? summary : 'Off'}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onEdit(id)} title={`Edit ${def?.label || id} settings`}>{on ? 'Edit…' : 'Enable…'}</button>
              {entry && <button type="button" className="btn btn-ghost btn-sm" onClick={() => onRemove(id)} title="Remove effect"><X size={13} /></button>}
            </div>
          );
        })}
        <div className="pro-form-note">Effects: Drop Shadow, Inner Shadow, Outer Glow, Inner Glow, Stroke, Bevel and Emboss. Each effect stores its own parameters in the .modus project and on PSD/text/shape layers.</div>
        {!anyOn && <div className="pro-help-note"><InfoIcon size={14} /><span>No effects enabled yet. Choose “Enable…” on an effect to adjust it with live preview.</span></div>}
      </div>
    </Modal>
  );
}

// =====================================================================
// Filter Gallery dialog
// =====================================================================
export function FilterGalleryDialog({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (effectId: string) => void }) {
  const [q, setQ] = useState('');
  useEffect(() => { if (open) setQ(''); }, [open]);
  const groups = Array.from(new Set(ALL_FILTERS.map((f) => f.group || 'Other')));
  return (
    <Modal open={open} onClose={onClose} title="Filter Gallery" subtitle="Choose a filter, then adjust settings with live preview" size="lg">
      <div className="pro-gallery-dialog">
        <div className="pro-shortcuts-search"><Search size={14} /><input className="pro-input grow" placeholder="Search filters…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></div>
        <div className="pro-gallery-groups">
          {groups.map((grp) => {
            const list = ALL_FILTERS.filter((f) => (f.group || 'Other') === grp && (!q || `${f.label} ${grp}`.toLowerCase().includes(q.toLowerCase())));
            if (!list.length) return null;
            return (
              <div key={grp} className="pro-gallery-group">
                <div className="pro-prop-section">{grp}</div>
                <div className="pro-gallery-grid">
                  {list.map((f) => (
                    <button key={f.id} type="button" className="pro-gallery-card" onClick={() => { onClose(); onPick(f.id); }} title={`${f.label} — ${f.params.length} adjustable setting${f.params.length === 1 ? '' : 's'}`}>
                      <span className="pro-gallery-thumb"><Play size={18} /></span>
                      <b>{f.label}</b>
                      <em>{f.params.length ? f.params.map((p) => p.label).slice(0, 2).join(', ') : 'No settings'}</em>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}


