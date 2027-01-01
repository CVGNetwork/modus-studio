import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Sun, SlidersHorizontal, Palette, Droplet, Sparkles, RotateCcw, Plus, Trash2, Check, X, Wand2,
  Brush, Eraser, Type as TypeIcon, AlignLeft, AlignCenter, AlignRight, AlignJustify, Pipette, Layers, Image as ImageIcon,
} from 'lucide-react';
import { ADJUSTMENT_DEFS, FILTER_DEFS } from '../../lib/proImage/pixelEffects';
import { BLEND_MODES, updateLayer, type ProLayer, type ProDoc } from '../../lib/proImage/engine';
import { BRUSH_PRESETS, GRADIENTS, PATTERNS, gradientCss, makePatternCanvas } from '../../lib/proImage/catalog';
import ToolOptions from './ToolOptions';
import type { PanelCtx } from './panelCtx';

// ---------- Color helpers ----------
export function hexToRgb(hex: string): [number, number, number] {
  let h = (hex || '').trim().replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return [0, 0, 0];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
export function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
}
export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  h = ((h % 360) + 360) % 360 / 360; s = Math.max(0, Math.min(100, s)) / 100; l = Math.max(0, Math.min(100, l)) / 100;
  if (s === 0) { const v = Math.round(l * 255); return [v, v, v]; }
  const hue2rgb = (p: number, q: number, t: number) => {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  return [Math.round(hue2rgb(p, q, h + 1 / 3) * 255), Math.round(hue2rgb(p, q, h) * 255), Math.round(hue2rgb(p, q, h - 1 / 3) * 255)];
}
export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0; const s = max === 0 ? 0 : d / max, v = max;
  if (max !== min) {
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [Math.round(h * 360), Math.round(s * 100), Math.round(v * 100)];
}
export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  h = ((h % 360) + 360) % 360 / 60; s = Math.max(0, Math.min(100, s)) / 100; v = Math.max(0, Math.min(100, v)) / 100;
  const i = Math.floor(h), f = h - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  const m = [ [v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q] ][i % 6];
  return [Math.round(m[0] * 255), Math.round(m[1] * 255), Math.round(m[2] * 255)];
}

// ---------- Color panel ----------
export function ColorPanel({ ctx }: { ctx: PanelCtx }) {
  const [target, setTarget] = useState<'fg' | 'bg'>('fg');
  const [mode, setMode] = useState<'rgb' | 'hsl' | 'hsv'>('rgb');
  const color = target === 'fg' ? ctx.fg : ctx.bg;
  const [r, g, b] = hexToRgb(color);
  const [hslH, hslS, hslL] = rgbToHsl(r, g, b);
  const [hsvH, hsvS, hsvV] = rgbToHsv(r, g, b);
  const [hexText, setHexText] = useState(color);
  useEffect(() => { setHexText(color); }, [color]);
  const apply = (c: string) => { if (target === 'fg') ctx.setFg(c); else ctx.setBg(c); };
  const setRgb = (nr: number, ng: number, nb: number) => apply(rgbToHex(nr, ng, nb));

  const slider = (label: string, value: number, min: number, max: number, onChange: (v: number) => void, gradient?: string, suffix = '') => (
    <div className="pro-color-slider" key={label}>
      <span className="pro-color-slider-label">{label}</span>
      <input type="range" min={min} max={max} value={Math.round(value)} onChange={(e) => onChange(Number(e.target.value))}
        style={gradient ? { background: gradient } : undefined} aria-label={label} />
      <input type="number" className="pro-num" min={min} max={max} value={Math.round(value)} onChange={(e) => onChange(Number(e.target.value))} aria-label={`${label} value`} />
      {suffix && <span className="pro-color-unit">{suffix}</span>}
    </div>
  );

  return (
    <div className="pro-color-panel">
      <div className="pro-color-head">
        <div className="pro-color-pair">
          <button type="button" className={`pro-color-chip fg ${target === 'fg' ? 'active' : ''}`} style={{ background: ctx.fg }} onClick={() => setTarget('fg')} title="Foreground color (click to edit)" aria-label="Foreground color" />
          <button type="button" className={`pro-color-chip bg ${target === 'bg' ? 'active' : ''}`} style={{ background: ctx.bg }} onClick={() => setTarget('bg')} title="Background color (click to edit)" aria-label="Background color" />
        </div>
        <div className="pro-color-target">
          <span className="pro-mini-label">{target === 'fg' ? 'Foreground' : 'Background'}</span>
          <input type="color" value={color} onChange={(e) => apply(e.target.value)} title="Open system color picker" aria-label="Color picker" />
        </div>
        <div className="pro-color-tabs">
          {(['rgb', 'hsl', 'hsv'] as const).map((m) => (
            <button key={m} type="button" className={`pro-mini ${mode === m ? 'active' : ''}`} onClick={() => setMode(m)}>{m.toUpperCase()}</button>
          ))}
        </div>
      </div>
      <div className="pro-color-hexrow">
        <span className="pro-mini-label">HEX</span>
        <input className="pro-input pro-hex-input" value={hexText}
          onChange={(e) => { setHexText(e.target.value); const v = e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`; if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v)) apply(v.toLowerCase()); }}
          onBlur={() => setHexText(color)} aria-label="Hex color" spellCheck={false} />
        <span className="pro-color-preview" style={{ background: color }} />
      </div>
      <div className="pro-color-sliders">
        {mode === 'rgb' && (<>
          {slider('R', r, 0, 255, (v) => setRgb(v, g, b), 'linear-gradient(90deg,#000,#f00)')}
          {slider('G', g, 0, 255, (v) => setRgb(r, v, b), 'linear-gradient(90deg,#000,#0f0)')}
          {slider('B', b, 0, 255, (v) => setRgb(r, g, v), 'linear-gradient(90deg,#000,#00f)')}
        </>)}
        {mode === 'hsl' && (<>
          {slider('H', hslH, 0, 360, (v) => { const [nr, ng, nb] = hslToRgb(v, hslS, hslL); apply(rgbToHex(nr, ng, nb)); }, 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)', '°')}
          {slider('S', hslS, 0, 100, (v) => { const [nr, ng, nb] = hslToRgb(hslH, v, hslL); apply(rgbToHex(nr, ng, nb)); }, 'linear-gradient(90deg,#888,#f00)', '%')}
          {slider('L', hslL, 0, 100, (v) => { const [nr, ng, nb] = hslToRgb(hslH, hslS, v); apply(rgbToHex(nr, ng, nb)); }, 'linear-gradient(90deg,#000,#f00,#fff)', '%')}
        </>)}
        {mode === 'hsv' && (<>
          {slider('H', hsvH, 0, 360, (v) => { const [nr, ng, nb] = hsvToRgb(v, hsvS, hsvV); apply(rgbToHex(nr, ng, nb)); }, 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)', '°')}
          {slider('S', hsvS, 0, 100, (v) => { const [nr, ng, nb] = hsvToRgb(hsvH, v, hsvV); apply(rgbToHex(nr, ng, nb)); }, 'linear-gradient(90deg,#fff,#f00)', '%')}
          {slider('V', hsvV, 0, 100, (v) => { const [nr, ng, nb] = hsvToRgb(hsvH, hsvS, v); apply(rgbToHex(nr, ng, nb)); }, 'linear-gradient(90deg,#000,#f00)', '%')}
        </>)}
      </div>
      <div className="pro-color-swatches">
        {ctx.swatches.slice(0, 28).map((s, i) => (
          <button key={`${s}-${i}`} type="button" className="pro-swatch-mini" style={{ background: s }} title={`${s} — click to set ${target === 'fg' ? 'foreground' : 'background'}`} onClick={() => apply(s)} aria-label={`Swatch ${s}`} />
        ))}
      </div>
    </div>
  );
}

// ---------- Swatches panel ----------
export function SwatchesPanel({ ctx }: { ctx: PanelCtx }) {
  return (
    <div className="pro-swatches-panel">
      <div className="pro-swatches-grid">
        {ctx.swatches.map((s, i) => (
          <button key={`${s}-${i}`} type="button" className="pro-swatch" style={{ background: s }} title={`${s} — click to set foreground · Alt/right-click removes`}
            onClick={(e) => { if (e.altKey) ctx.removeSwatch(s); else ctx.setFg(s); }}
            onContextMenu={(e) => { e.preventDefault(); ctx.removeSwatch(s); }} aria-label={`Swatch ${s}`} />
        ))}
      </div>
      <div className="pro-panel-footer">
        <button type="button" className="pro-btn small" onClick={() => ctx.addSwatch(ctx.fg)} title="Add the foreground color to the swatches"><Plus size={12} /> Add FG Color</button>
        <span className="pro-hint-inline">{ctx.swatches.length} colors</span>
      </div>
    </div>
  );
}

// ---------- Adjustments panel ----------
const ADJ_GROUPS: { title: string; ids: string[] }[] = [
  { title: 'Light & Tone', ids: ['brightness_contrast', 'levels', 'curves', 'exposure', 'shadows_highlights', 'desaturate'] },
  { title: 'Color', ids: ['vibrance', 'hue_saturation', 'color_balance', 'temperature_tint', 'colorize', 'black_white', 'channel_mixer'] },
  { title: 'Creative', ids: ['invert', 'posterize', 'threshold'] },
];
const ADJ_ICON: Record<string, ReactNode> = {
  brightness_contrast: <Sun size={13} />, levels: <SlidersHorizontal size={13} />, curves: <SlidersHorizontal size={13} />, exposure: <Sun size={13} />,
  shadows_highlights: <Sun size={13} />, vibrance: <Sparkles size={13} />, hue_saturation: <Palette size={13} />, color_balance: <Palette size={13} />,
  temperature_tint: <Droplet size={13} />, colorize: <Palette size={13} />, black_white: <Droplet size={13} />, channel_mixer: <SlidersHorizontal size={13} />,
  invert: <RotateCcw size={13} />, posterize: <Layers size={13} />, threshold: <Layers size={13} />, desaturate: <Droplet size={13} />,
};

export function AdjustmentsPanel({ ctx }: { ctx: PanelCtx }) {
  return (
    <div className="pro-adjustments-panel">
      {ADJ_GROUPS.map((grp) => (
        <div key={grp.title} className="pro-adj-group">
          <div className="pro-adj-title">{grp.title}</div>
          {grp.ids.map((id) => {
            const def = ADJUSTMENT_DEFS.find((d) => d.id === id);
            if (!def) return null;
            return (
              <button key={id} type="button" className="pro-adj-btn" title={`Adjust ${def.label} with live preview`} onClick={() => ctx.ops.openEffect('adjustment', id)}>
                {ADJ_ICON[id] || <SlidersHorizontal size={13} />}<span>{def.label}</span>
              </button>
            );
          })}
        </div>
      ))}
      <div className="pro-adjustments-note">Adjustments apply to the active layer and respect the active selection.</div>
    </div>
  );
}

// ---------- Properties panel ----------
export function PropertiesPanel({ ctx }: { ctx: PanelCtx }) {
  const layer = ctx.activeLayer;
  const [name, setName] = useState(layer?.name || '');
  useEffect(() => { setName(layer?.name || ''); }, [layer?.id, layer?.name]);
  if (!layer) return <div className="pro-properties-panel"><div className="pro-panel-empty">Select a layer to view its properties.</div><DocProps ctx={ctx} /></div>;
  const mixed = layer.type !== 'raster' && layer.type !== 'paint';
  const set = (patch: Partial<ProLayer>, label: string) => ctx.ops.setProps(patch, label, layer.id);
  const commitName = () => { const n = name.trim(); if (n && n !== layer.name) ctx.ops.rename(layer.id, n); else setName(layer.name); };
  return (
    <div className="pro-properties-panel">
      <div className="pro-prop-head">
        <span className="pro-prop-kind">{layer.type}</span>
        <input className="pro-input grow" value={name} onChange={(e) => setName(e.target.value)} onBlur={commitName}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setName(layer.name); }} aria-label="Layer name" />
      </div>
      <div className="pro-prop-grid">
        <label>X<input type="number" className="pro-num" value={Math.round(layer.x)} disabled={layer.type === 'group' || layer.lockPosition || layer.locked} onChange={(e) => set({ x: Number(e.target.value) }, 'Layer position')} /></label>
        <label>Y<input type="number" className="pro-num" value={Math.round(layer.y)} disabled={layer.type === 'group' || layer.lockPosition || layer.locked} onChange={(e) => set({ y: Number(e.target.value) }, 'Layer position')} /></label>
        <label>W<input type="number" className="pro-num" value={Math.round(layer.width)} disabled={layer.type === 'group' || layer.type === 'text' || layer.locked} onChange={(e) => set({ width: Math.max(1, Number(e.target.value)) }, 'Layer size')} /></label>
        <label>H<input type="number" className="pro-num" value={Math.round(layer.height)} disabled={layer.type === 'group' || layer.type === 'text' || layer.locked} onChange={(e) => set({ height: Math.max(1, Number(e.target.value)) }, 'Layer size')} /></label>
        <label>Angle<input type="number" className="pro-num" value={Math.round(layer.rotation || 0)} disabled={layer.type === 'group' || layer.locked} onChange={(e) => set({ rotation: Number(e.target.value) }, 'Layer rotation')} /></label>
        <label>Fill %<input type="number" className="pro-num" min={0} max={100} value={Math.round((layer.fillOpacity ?? 1) * 100)} disabled={layer.type === 'group'} onChange={(e) => set({ fillOpacity: Math.max(0, Math.min(1, Number(e.target.value) / 100)) }, 'Layer fill')} /></label>
      </div>
      <div className="pro-prop-row">
        <span>Blend</span>
        <select className="pro-select grow" value={layer.blendMode} onChange={(e) => set({ blendMode: e.target.value as any }, 'Layer blend mode')}>
          {BLEND_MODES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
        </select>
      </div>
      <div className="pro-prop-row">
        <span>Opacity</span>
        <input type="range" className="grow" min={0} max={100} value={Math.round(layer.opacity * 100)}
          onChange={(e) => ctx.onPreview(updateLayer(ctx.doc, layer.id, { opacity: Number(e.target.value) / 100 }))}
          onPointerUp={() => ctx.onPushHistory('Layer opacity')} onKeyUp={() => ctx.onPushHistory('Layer opacity')} aria-label="Layer opacity" />
        <b>{Math.round(layer.opacity * 100)}%</b>
      </div>
      {layer.type === 'text' && (
        <>
          <textarea className="pro-input pro-prop-text" rows={2} value={layer.text || ''} placeholder={mixed ? 'Layer text' : ''}
            onChange={(e) => ctx.ops.setProps({ text: e.target.value }, 'Edit text', layer.id)} aria-label="Text content" />
          <div className="pro-prop-grid">
            <label>Font<input className="pro-input" value={layer.fontFamily || 'Arial'} onChange={(e) => set({ fontFamily: e.target.value }, 'Font family')} /></label>
            <label>Size<input type="number" className="pro-num" min={4} max={800} value={layer.fontSize || 48} onChange={(e) => set({ fontSize: Math.max(4, Number(e.target.value)) }, 'Font size')} /></label>
            <label>Color<input type="color" value={layer.color || '#ffffff'} onChange={(e) => set({ color: e.target.value }, 'Text color')} /></label>
          </div>
          <div className="pro-prop-row">
            <span>Alignment</span>
            <div className="pro-btnrow">
              {(['left', 'center', 'right'] as const).map((al) => (
                <button key={al} type="button" className={`pro-mini ${(layer.textAlign || 'left') === al ? 'active' : ''}`} title={`Align ${al}`} onClick={() => set({ textAlign: al }, 'Text alignment')}>
                  {al === 'left' ? <AlignLeft size={12} /> : al === 'center' ? <AlignCenter size={12} /> : al === 'right' ? <AlignRight size={12} /> : <AlignJustify size={12} />}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      {layer.type === 'shape' && (
        <div className="pro-prop-grid">
          <label>Fill<input type="color" value={layer.fill || '#ffffff'} onChange={(e) => set({ fill: e.target.value }, 'Shape fill')} /></label>
          <label>Stroke<input type="color" value={layer.stroke || '#000000'} onChange={(e) => set({ stroke: e.target.value }, 'Shape stroke')} /></label>
          <label>Stroke W<input type="number" className="pro-num" min={0} max={200} value={layer.strokeWidth || 0} onChange={(e) => set({ strokeWidth: Math.max(0, Number(e.target.value)) }, 'Shape stroke width')} /></label>
        </div>
      )}
      <div className="pro-prop-section">Mask</div>
      {layer.maskSrc ? (
        <div className="pro-prop-maskrow">
          <button type="button" className="pro-btn small" onClick={() => set({ maskEnabled: layer.maskEnabled === false }, 'Toggle layer mask')}>{layer.maskEnabled === false ? 'Enable Mask' : 'Disable Mask'}</button>
          <button type="button" className="pro-btn small" onClick={() => ctx.ops.deleteMask(layer.id)}><Trash2 size={12} /> Delete Mask</button>
          <button type="button" className="pro-btn small" disabled={!ctx.selection} onClick={() => ctx.ops.maskFromSelection(layer.id)} title={ctx.selection ? 'Replace mask with active selection' : 'Make a selection first'}><ImageIcon size={12} /> Replace</button>
        </div>
      ) : (
        <button type="button" className="pro-btn small wide" disabled={!ctx.selection} onClick={() => ctx.ops.maskFromSelection(layer.id)} title={ctx.selection ? 'Add a layer mask from the active selection' : 'Make a selection first to create a mask from it'}><ImageIcon size={12} /> Add Mask from Selection</button>
      )}
      <div className="pro-prop-maskrow">
        <button type="button" className="pro-btn small" disabled={layer.type === 'group'} onClick={() => ctx.ops.openLayerStyle(layer.id)} title="Open layer style effects"><Sparkles size={12} /> Layer Style</button>
        <button type="button" className="pro-btn small" disabled={layer.type === 'raster' || layer.type === 'paint' || layer.type === 'group'} onClick={() => ctx.ops.rasterize(layer.id)} title="Rasterize layer to pixels"><ImageIcon size={12} /> Rasterize</button>
      </div>
    </div>
  );
}

function DocProps({ ctx }: { ctx: PanelCtx }) {
  const d = ctx.doc;
  return (
    <div className="pro-doc-props">
      <div className="pro-prop-section">Document</div>
      <div className="pro-prop-grid">
        <label>Width<input className="pro-num" value={d.width} readOnly /></label>
        <label>Height<input className="pro-num" value={d.height} readOnly /></label>
        <label>Resolution<input className="pro-num" value={d.resolution} readOnly /></label>
      </div>
      <div className="pro-prop-maskrow">
        <button type="button" className="pro-btn small" onClick={ctx.ops.openImageSize}>Image Size…</button>
        <button type="button" className="pro-btn small" onClick={ctx.ops.openCanvasSize}>Canvas Size…</button>
      </div>
    </div>
  );
}

// ---------- Brushes panel ----------
export function BrushesPanel({ ctx }: { ctx: PanelCtx }) {
  const current = ctx.opts.brush || 'soft-round';
  const applyPreset = (b: typeof BRUSH_PRESETS[number]) => {
    ctx.setOpt('brush', b.id);
    ctx.setOpt('hardness', b.hardness);
    ctx.setOpt('flow', b.flow);
    ctx.setOpt('spacing', b.spacing);
    if (b.angle !== undefined) ctx.setOpt('angle', b.angle);
    if (b.roundness !== undefined) ctx.setOpt('roundness', b.roundness);
  };
  return (
    <div className="pro-brushes-panel">
      <div className="pro-brush-list">
        {BRUSH_PRESETS.map((b) => (
          <button key={b.id} type="button" className={`pro-brush-row ${current === b.id ? 'active' : ''}`} onClick={() => applyPreset(b)} title={`${b.label} — hardness ${b.hardness}%, flow ${b.flow}%, spacing ${b.spacing}%`}>
            <span className={`pro-brush-tip tip-${b.tip}`}><i style={{ opacity: 0.25 + (b.hardness / 100) * 0.75 }} /></span>
            <span className="pro-brush-meta"><b>{b.label}</b><em>{b.tip === 'soft' ? 'Soft tip' : b.tip === 'round' ? 'Round tip' : b.tip === 'calligraphy' ? 'Flat tip' : 'Textured tip'} · {b.spacing}% spacing</em></span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- Brush Settings panel ----------
export function BrushSettingsPanel({ ctx }: { ctx: PanelCtx }) {
  const o = ctx.opts;
  const range = (key: string, label: string, min: number, max: number, suffix: string, step = 1) => (
    <div className="pro-setting-row" key={key}>
      <span className="pro-mini-label">{label}</span>
      <input type="range" className="grow" min={min} max={max} step={step} value={Number(o[key] ?? 0)} onChange={(e) => ctx.setOpt(key, Number(e.target.value))} aria-label={label} />
      <input type="number" className="pro-num" min={min} max={max} step={step} value={Number(o[key] ?? 0)} onChange={(e) => ctx.setOpt(key, Math.max(min, Math.min(max, Number(e.target.value))))} aria-label={`${label} value`} />
      <span className="pro-mini-val">{suffix}</span>
    </div>
  );
  const tip = o.brushTip || 'soft';
  return (
    <div className="pro-brush-settings-panel">
      <div className="pro-tip-preview"><span className={`pro-brush-tip big tip-${tip}`}><i style={{ opacity: 0.25 + (Number(o.hardness ?? 50) / 100) * 0.75 }} /></span></div>
      <div className="pro-setting-row">
        <span className="pro-mini-label">Preset</span>
        <select className="pro-select grow" value={o.brush || 'soft-round'} onChange={(e) => {
          const b = BRUSH_PRESETS.find((x) => x.id === e.target.value);
          if (b) { ctx.setOpt('brush', b.id); ctx.setOpt('hardness', b.hardness); ctx.setOpt('flow', b.flow); ctx.setOpt('spacing', b.spacing); ctx.setOpt('brushTip', b.tip); }
        }}>{BRUSH_PRESETS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select>
      </div>
      {range('size', 'Size', 1, 400, 'px')}
      {range('hardness', 'Hardness', 0, 100, '%')}
      {range('spacing', 'Spacing', 1, 150, '%')}
      {range('roundness', 'Aspect Ratio', 10, 200, '%')}
      {range('angle', 'Angle', -180, 180, '°')}
      {range('flow', 'Flow', 1, 100, '%')}
      {range('smoothing', 'Smoothing', 0, 100, '%')}
      <div className="pro-setting-row">
        <span className="pro-mini-label">Mode</span>
        <select className="pro-select grow" value={o.paintMode || 'normal'} onChange={(e) => ctx.setOpt('paintMode', e.target.value)}>
          <option value="normal">Normal</option><option value="multiply">Multiply</option><option value="screen">Screen</option><option value="overlay">Overlay</option><option value="erase">Erase</option>
        </select>
      </div>
      <div className="pro-setting-row">
        <span className="pro-mini-label">Dynamics</span>
        <select className="pro-select grow" value={o.dynamics || 'off'} onChange={(e) => ctx.setOpt('dynamics', e.target.value)}><option value="off">Off</option><option value="fade">Fade</option><option value="speed">Speed</option></select>
      </div>
    </div>
  );
}

// ---------- Fonts panel ----------
export const FONT_FAMILIES = ['Arial', 'Arial Black', 'Bahnschrift', 'Bebas Neue', 'Courier New', 'Georgia', 'Impact', 'Inter', 'Montserrat', 'Oswald', 'Poppins', 'Roboto', 'Roboto Mono', 'Segoe UI', 'Space Grotesk', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'];

export function FontsPanel({ ctx }: { ctx: PanelCtx }) {
  const [q, setQ] = useState('');
  const [size, setSize] = useState(22);
  const activeText = ctx.activeLayer?.type === 'text' ? ctx.activeLayer : null;
  const fonts = FONT_FAMILIES.filter((f) => f.toLowerCase().includes(q.toLowerCase()));
  const pick = (f: string) => {
    if (activeText) ctx.ops.setProps({ fontFamily: f }, 'Font family', activeText.id);
    ctx.setOpt('fontFamily', f);
  };
  const current = activeText?.fontFamily || ctx.opts.fontFamily || 'Arial';
  return (
    <div className="pro-fonts-panel">
      <div className="pro-panel-footer top">
        <input className="pro-input grow" placeholder="Filter fonts…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter fonts" />
        <input type="number" className="pro-num" min={8} max={200} value={size} onChange={(e) => setSize(Math.max(8, Math.min(200, Number(e.target.value))))} title="Preview size" aria-label="Font preview size" />
      </div>
      <div className="pro-font-list">
        {fonts.map((f) => (
          <button key={f} type="button" className={`pro-font-row ${current === f ? 'active' : ''}`} onClick={() => pick(f)} title={`Use ${f}`}>
            <span className="pro-font-sample" style={{ fontFamily: `"${f}", sans-serif`, fontSize: size }}>MODUS Studio</span>
            <span className="pro-font-name">{f}</span>
          </button>
        ))}
        {fonts.length === 0 && <div className="pro-panel-empty">No fonts match this filter.</div>}
      </div>
    </div>
  );
}

// ---------- Character panel ----------
export function CharacterPanel({ ctx }: { ctx: PanelCtx }) {
  const layer = ctx.activeLayer?.type === 'text' ? ctx.activeLayer : null;
  const o = ctx.opts;
  const val = {
    fontFamily: layer ? (layer.fontFamily || 'Arial') : (o.fontFamily || 'Arial'),
    fontSize: layer ? Number(layer.fontSize || 48) : Number(o.fontSize || 48),
    fontWeight: layer ? Number(layer.fontWeight || 400) : (o.fontStyle === 'Bold' || o.fontStyle === 'Bold Italic' || o.fontStyle === 'Black' ? (o.fontStyle === 'Black' ? 900 : 700) : 400),
    italic: layer ? !!layer.italic : (o.fontStyle === 'Italic' || o.fontStyle === 'Bold Italic'),
    color: layer ? (layer.color || '#ffffff') : (o.textColor || '#ff2333'),
    lineHeight: layer ? Number(layer.lineHeight || 1.2) : 1.2,
    letterSpacing: layer ? Number(layer.letterSpacing || 0) : 0,
    underline: layer ? !!layer.underline : false,
    vertical: layer ? layer.orientation === 'vertical' : false,
  };
  const apply = (patch: Record<string, any>, label: string) => {
    if (layer) ctx.ops.setProps(patch as Partial<ProLayer>, label, layer.id);
    else {
      const optPatch: Record<string, any> = {};
      if ('fontFamily' in patch) optPatch.fontFamily = patch.fontFamily;
      if ('fontSize' in patch) optPatch.fontSize = patch.fontSize;
      if ('color' in patch) optPatch.textColor = patch.color;
      if ('fontWeight' in patch || 'italic' in patch) {
        const w = patch.fontWeight ?? val.fontWeight, it = patch.italic ?? val.italic;
        optPatch.fontStyle = w >= 900 ? 'Black' : w >= 700 ? (it ? 'Bold Italic' : 'Bold') : (it ? 'Italic' : 'Regular');
      }
      for (const [k, v] of Object.entries(optPatch)) ctx.setOpt(k, v);
    }
  };
  const styleValue = val.fontWeight >= 900 ? 'Black' : val.fontWeight >= 700 ? (val.italic ? 'Bold Italic' : 'Bold') : (val.italic ? 'Italic' : 'Regular');
  return (
    <div className="pro-character-panel">
      <div className="pro-char-grid">
        <label>Font<select className="pro-select" value={val.fontFamily} onChange={(e) => apply({ fontFamily: e.target.value }, 'Font family')}>{FONT_FAMILIES.map((f) => <option key={f} value={f}>{f}</option>)}</select></label>
        <label>Style<select className="pro-select" value={styleValue} onChange={(e) => {
          const v = e.target.value;
          apply({ fontWeight: v === 'Black' ? 900 : v.startsWith('Bold') ? 700 : 400, italic: v.includes('Italic') }, 'Font style');
        }}><option>Regular</option><option>Bold</option><option>Italic</option><option>Bold Italic</option><option>Black</option></select></label>
        <label>Size<input type="number" className="pro-num" min={4} max={800} value={Math.round(val.fontSize)} onChange={(e) => apply({ fontSize: Math.max(4, Math.min(800, Number(e.target.value))) }, 'Font size')} /></label>
        <label>Leading<input type="number" className="pro-num" min={6} max={400} step={0.05} value={val.lineHeight} onChange={(e) => apply({ lineHeight: Math.max(0.6, Math.min(4, Number(e.target.value))) }, 'Leading')} /></label>
        <label>Tracking<input type="number" className="pro-num" min={-50} max={500} value={val.letterSpacing} onChange={(e) => apply({ letterSpacing: Number(e.target.value) }, 'Tracking')} /></label>
        <label>Color<input type="color" value={val.color} onChange={(e) => apply({ color: e.target.value }, 'Text color')} /></label>
      </div>
      <div className="pro-char-buttons">
        <button type="button" className={`pro-mini ${val.fontWeight >= 700 ? 'active' : ''}`} onClick={() => apply({ fontWeight: val.fontWeight >= 700 ? 400 : 700 }, 'Bold')} title="Bold"><b>B</b></button>
        <button type="button" className={`pro-mini ${val.italic ? 'active' : ''}`} onClick={() => apply({ italic: !val.italic }, 'Italic')} title="Italic"><i>I</i></button>
        <button type="button" className={`pro-mini ${val.underline ? 'active' : ''}`} onClick={() => apply({ underline: !val.underline }, 'Underline')} title="Underline"><u>U</u></button>
        <span className="pro-sep" />
        <button type="button" className={`pro-mini ${!val.vertical ? 'active' : ''}`} onClick={() => layer ? ctx.ops.setProps({ orientation: 'horizontal' }, 'Text orientation', layer.id) : ctx.ops.setTool('typeHorizontal')} title="Horizontal text">Horizontal</button>
        <button type="button" className={`pro-mini ${val.vertical ? 'active' : ''}`} onClick={() => layer ? ctx.ops.setProps({ orientation: 'vertical' }, 'Text orientation', layer.id) : ctx.ops.setTool('typeVertical')} title="Vertical text">Vertical</button>
        <button type="button" className="pro-mini" onClick={() => ctx.ops.setTool('typeHorizontal')} title="Convert active layer to text tool editing"><TypeIcon size={12} /></button>
      </div>
      <div className="pro-char-hint">{layer ? `Editing text layer “${layer.name}”. Changes apply immediately.` : 'No text layer active. These settings apply to the next text layer.'}</div>
    </div>
  );
}

// ---------- Paragraph panel ----------
export function ParagraphPanel({ ctx }: { ctx: PanelCtx }) {
  const layer = ctx.activeLayer?.type === 'text' ? ctx.activeLayer : null;
  const align = layer ? (layer.textAlign || 'left') : (ctx.opts.textAlign || 'left');
  const setAlign = (a: 'left' | 'center' | 'right') => {
    if (layer) ctx.ops.setProps({ textAlign: a }, 'Paragraph alignment', layer.id);
    ctx.setOpt('textAlign', a);
  };
  return (
    <div className="pro-paragraph-panel">
      <div className="pro-para-row">
        <span className="pro-mini-label">Alignment</span>
        <div className="pro-btnrow">
          <button type="button" className={`pro-mini ${align === 'left' ? 'active' : ''}`} onClick={() => setAlign('left')} title="Align left"><AlignLeft size={13} /></button>
          <button type="button" className={`pro-mini ${align === 'center' ? 'active' : ''}`} onClick={() => setAlign('center')} title="Align center"><AlignCenter size={13} /></button>
          <button type="button" className={`pro-mini ${align === 'right' ? 'active' : ''}`} onClick={() => setAlign('right')} title="Align right"><AlignRight size={13} /></button>
        </div>
      </div>
      <div className="pro-para-row">
        <span className="pro-mini-label">Direction</span>
        <div className="pro-btnrow">
          <button type="button" className="pro-mini active" title="Left-to-right text direction (supported)">LTR</button>
          <button type="button" className="pro-mini" disabled title="Right-to-left paragraphs are not supported by the text renderer">RTL</button>
        </div>
      </div>
      <div className="pro-para-hint">{layer ? `Paragraph settings for “${layer.name}”. Use Character (leading, tracking) for line and letter spacing.` : 'Select a text layer or use the Text tool. Alignment applies to new text.'}</div>
    </div>
  );
}

// ---------- Gradients panel ----------
export function GradientsPanel({ ctx }: { ctx: PanelCtx }) {
  const o = ctx.opts;
  const mode = o.gradientMode || 'fg-bg';
  const preset = o.gradientPreset || 'sunset';
  const choose = (id: string) => { ctx.setOpt('gradientMode', 'preset'); ctx.setOpt('gradientPreset', id); };
  return (
    <div className="pro-gradients-panel">
      <button type="button" className={`pro-gradient-row ${mode === 'fg-bg' ? 'active' : ''}`} onClick={() => ctx.setOpt('gradientMode', 'fg-bg')} title="Foreground to Background gradient">
        <span className="pro-gradient-bar" style={{ background: `linear-gradient(90deg, ${ctx.fg}, ${ctx.bg})` }} /><span>Foreground to Background</span>
      </button>
      <button type="button" className={`pro-gradient-row ${mode === 'fg-transparent' ? 'active' : ''}`} onClick={() => ctx.setOpt('gradientMode', 'fg-transparent')} title="Foreground to Transparent gradient">
        <span className="pro-gradient-bar" style={{ background: `linear-gradient(90deg, ${ctx.fg}, transparent), repeating-conic-gradient(#666 0 25%, #888 0 50%) 0 0 / 10px 10px` }} /><span>Foreground to Transparent</span>
      </button>
      <div className="pro-adj-title">Presets</div>
      {GRADIENTS.map((g) => (
        <button key={g.id} type="button" className={`pro-gradient-row ${mode === 'preset' && preset === g.id ? 'active' : ''}`} onClick={() => choose(g.id)} title={`${g.label} gradient preset`}>
          <span className="pro-gradient-bar" style={{ background: gradientCss(g.stops, 90) }} /><span>{g.label}</span>
        </button>
      ))}
      <div className="pro-panel-footer">
        <span className="pro-hint-inline">Type:</span>
        <select className="pro-select" value={o.gradientType || 'linear'} onChange={(e) => ctx.setOpt('gradientType', e.target.value)} aria-label="Gradient type">
          <option value="linear">Linear</option><option value="radial">Radial</option><option value="angle">Angle</option><option value="reflected">Reflected</option>
        </select>
      </div>
    </div>
  );
}

// ---------- Patterns panel ----------
export function PatternsPanel({ ctx }: { ctx: PanelCtx }) {
  const previews = useMemo(() => {
    const out: { id: string; label: string; url: string }[] = [];
    for (const p of PATTERNS) {
      const c = makePatternCanvas(p.id, ctx.fg, ctx.bg, 64);
      out.push({ id: p.id, label: p.label, url: c.toDataURL('image/png') });
    }
    return out;
  }, [ctx.fg, ctx.bg]);
  const current = ctx.opts.pattern || 'stripes-diagonal';
  return (
    <div className="pro-patterns-panel">
      <div className="pro-pattern-grid">
        {previews.map((p) => (
          <button key={p.id} type="button" className={`pro-pattern-tile ${current === p.id ? 'active' : ''}`} onClick={() => ctx.setOpt('pattern', p.id)} title={`Use pattern: ${p.label}`}>
            <img src={p.url} alt="" draggable={false} /><span>{p.label}</span>
          </button>
        ))}
      </div>
      <div className="pro-hint-inline pad">Pattern colors follow foreground ({ctx.fg}) and background ({ctx.bg}).</div>
    </div>
  );
}

// __TOOLS_MORE__

