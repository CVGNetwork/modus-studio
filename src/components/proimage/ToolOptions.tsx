import { useEffect } from 'react';
import {
  AlignHorizontalJustifyStart, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd, AlignVerticalJustifyStart, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd,
  ArrowDownUp, ArrowLeftRight, Check, Minus, Plus, RotateCcw, Maximize, Crop as CropIcon, Download, Trash2,
} from 'lucide-react';
import { BRUSH_PRESETS, GRADIENTS, PATTERNS, baseToolId, type WorkspaceId } from '../../lib/proImage/catalog';

export type ToolOptionsActions = {
  cropActive: boolean;
  onCropApply: () => void;
  onCropCancel: () => void;
  setCropSize: (w: number, h: number) => void;
  onAlign: (kind: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom') => void;
  onDistribute: (axis: 'h' | 'v') => void;
  rotateActiveLayer: (angle: number, dir: string) => void;
  scaleActiveLayer: (sx: number, sy: number) => void;
  applyShear: () => void;
  applyPerspective: () => void;
  resetTransform: () => void;
  applyFlip: () => void;
  onExportSlice: () => void;
  onClearSlices: () => void;
  sliceCount: number;
  onClearSamples: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  onActual: () => void;
  onZoomAllWindows: () => void;
  onResetViewRotation: () => void;
  onPathToSelection: () => void;
  onSelectionToPath: () => void;
  onStrokePath: () => void;
  onFillPath: () => void;
  setTool: (id: string) => void;
  historyLabels: string[];
  layersCount: number;
  pathsCount: number;
};

type Props = {
  toolId: string;
  workspace: WorkspaceId;
  opts: Record<string, any>;
  setOpt: (key: string, value: any) => void;
  actions: ToolOptionsActions;
};

const SEL_MODES: { id: string; label: string }[] = [
  { id: 'new', label: 'New' }, { id: 'add', label: 'Add' }, { id: 'subtract', label: 'Subtract' }, { id: 'intersect', label: 'Intersect' },
];

function SelectionModeField({ opts, setOpt, workspace }: { opts: Record<string, any>; setOpt: (k: string, v: any) => void; workspace: WorkspaceId }) {
  return (
    <div className="pro-opt pro-opt-mode">
      <span className="pro-opt-label">Selection Mode</span>
      <div className="pro-seg" role="group" aria-label="Selection mode">
        {SEL_MODES.map((m) => (
          <button key={m.id} type="button" className={opts.selectionMode === m.id ? 'active' : ''} onClick={() => setOpt('selectionMode', m.id)}
            title={`${workspace === 'gimp' && m.id === 'new' ? 'Replace' : m.label} selection`}>
            {workspace === 'gimp' && m.id === 'new' ? 'Replace' : m.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function AlignButtons({ onAlign }: { onAlign: ToolOptionsActions['onAlign'] }) {
  return (
    <div className="pro-opt">
      <span className="pro-opt-label">Align</span>
      <div className="pro-btn-row">
        <button type="button" className="pro-mini" title="Align left edges" onClick={() => onAlign('left')}><AlignHorizontalJustifyStart size={14} /></button>
        <button type="button" className="pro-mini" title="Align horizontal centers" onClick={() => onAlign('hcenter')}><AlignHorizontalJustifyCenter size={14} /></button>
        <button type="button" className="pro-mini" title="Align right edges" onClick={() => onAlign('right')}><AlignHorizontalJustifyEnd size={14} /></button>
        <button type="button" className="pro-mini" title="Align top edges" onClick={() => onAlign('top')}><AlignVerticalJustifyStart size={14} /></button>
        <button type="button" className="pro-mini" title="Align vertical centers" onClick={() => onAlign('vcenter')}><AlignVerticalJustifyCenter size={14} /></button>
        <button type="button" className="pro-mini" title="Align bottom edges" onClick={() => onAlign('bottom')}><AlignVerticalJustifyEnd size={14} /></button>
      </div>
    </div>
  );
}

function InterpolationField({ opts, setOpt }: { opts: Record<string, any>; setOpt: (k: string, v: any) => void }) {
  return (
    <label className="pro-opt">
      <span className="pro-opt-label">Interpolation</span>
      <select className="pro-select" value={opts.interpolation || 'Bicubic'} onChange={(e) => setOpt('interpolation', e.target.value)} title="Sampling quality for rendered image transforms">
        <option value="Nearest">None (Nearest)</option>
        <option value="Bilinear">Linear</option>
        <option value="Bicubic">Cubic (Best)</option>
      </select>
    </label>
  );
}

function BrushFields({ opts, setOpt, kind }: { opts: Record<string, any>; setOpt: (k: string, v: any) => void; kind: string }) {
  const isPencil = kind === 'pencil';
  const showFlow = !isPencil && kind !== 'mixer' && kind !== 'history';
  return (
    <>
      <label className="pro-opt">
        <span className="pro-opt-label">Brush</span>
        <select className="pro-select" value={opts.brush} onChange={(e) => {
          const bp = BRUSH_PRESETS.find((b) => b.id === e.target.value);
          setOpt('brush', e.target.value);
          if (bp) { setOpt('hardness', Math.round(bp.hardness)); setOpt('flow', bp.flow); setOpt('spacing', bp.spacing); }
        }} title="Brush preset">
          {BRUSH_PRESETS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
        </select>
      </label>
      <label className="pro-opt pro-opt-size">
        <span className="pro-opt-label">Size</span>
        <div className="pro-range-wrap">
          <input type="range" min={1} max={400} step={1} value={Number(opts.size) || 28} onChange={(e) => setOpt('size', Number(e.target.value))} />
          <input className="pro-num" type="number" min={1} max={400} value={Number(opts.size) || 28} onChange={(e) => setOpt('size', Math.max(1, Number(e.target.value)))} aria-label="Brush size" />
          <span className="pro-unit">px</span>
        </div>
      </label>
      {!isPencil && (
        <label className="pro-opt">
          <span className="pro-opt-label">Hardness</span>
          <div className="pro-range-wrap">
            <input type="range" min={0} max={100} value={Number(opts.hardness)} onChange={(e) => setOpt('hardness', Number(e.target.value))} />
            <input className="pro-num" type="number" min={0} max={100} value={Number(opts.hardness)} onChange={(e) => setOpt('hardness', Math.max(0, Math.min(100, Number(e.target.value))))} />
            <span className="pro-unit">%</span>
          </div>
        </label>
      )}
      <label className="pro-opt">
        <span className="pro-opt-label">Opacity</span>
        <div className="pro-range-wrap">
          <input type="range" min={0} max={100} value={Number(opts.opacity)} onChange={(e) => setOpt('opacity', Number(e.target.value))} />
          <input className="pro-num" type="number" min={0} max={100} value={Number(opts.opacity)} onChange={(e) => setOpt('opacity', Math.max(0, Math.min(100, Number(e.target.value))))} />
          <span className="pro-unit">%</span>
        </div>
      </label>
      {showFlow && (
        <label className="pro-opt">
          <span className="pro-opt-label">Flow</span>
          <div className="pro-range-wrap">
            <input type="range" min={1} max={100} value={Number(opts.flow)} onChange={(e) => setOpt('flow', Number(e.target.value))} />
            <input className="pro-num" type="number" min={1} max={100} value={Number(opts.flow)} onChange={(e) => setOpt('flow', Math.max(1, Math.min(100, Number(e.target.value))))} />
            <span className="pro-unit">%</span>
          </div>
        </label>
      )}
      {!isPencil && (
        <>
          <label className="pro-opt">
            <span className="pro-opt-label">Smoothing</span>
            <div className="pro-range-wrap">
              <input type="range" min={0} max={100} value={Number(opts.smoothing)} onChange={(e) => setOpt('smoothing', Number(e.target.value))} />
              <input className="pro-num" type="number" min={0} max={100} value={Number(opts.smoothing)} onChange={(e) => setOpt('smoothing', Number(e.target.value))} />
              <span className="pro-unit">%</span>
            </div>
          </label>
          <label className="pro-opt">
            <span className="pro-opt-label">Aspect Ratio</span>
            <div className="pro-range-wrap">
              <input type="range" min={10} max={200} value={Number(opts.roundness ?? 100)} onChange={(e) => setOpt('roundness', Number(e.target.value))} />
              <input className="pro-num" type="number" min={10} max={200} value={Number(opts.roundness ?? 100)} onChange={(e) => setOpt('roundness', Number(e.target.value))} />
              <span className="pro-unit">%</span>
            </div>
          </label>
          <label className="pro-opt">
            <span className="pro-opt-label">Angle</span>
            <div className="pro-range-wrap">
              <input type="range" min={-180} max={180} value={Number(opts.angle || 0)} onChange={(e) => setOpt('angle', Number(e.target.value))} />
              <input className="pro-num" type="number" min={-180} max={180} value={Number(opts.angle || 0)} onChange={(e) => setOpt('angle', Number(e.target.value))} />
              <span className="pro-unit">°</span>
            </div>
          </label>
          <label className="pro-opt">
            <span className="pro-opt-label">Spacing</span>
            <div className="pro-range-wrap">
              <input type="range" min={1} max={150} value={Number(opts.spacing)} onChange={(e) => setOpt('spacing', Number(e.target.value))} />
              <input className="pro-num" type="number" min={1} max={150} value={Number(opts.spacing)} onChange={(e) => setOpt('spacing', Number(e.target.value))} />
              <span className="pro-unit">%</span>
            </div>
          </label>
        </>
      )}
      <label className="pro-opt">
        <span className="pro-opt-label">Dynamics</span>
        <select className="pro-select" value={opts.dynamics || 'off'} onChange={(e) => setOpt('dynamics', e.target.value)} title="Stroke fade dynamics">
          <option value="off">Off</option>
          <option value="fade">Fade</option>
          <option value="speed">Speed</option>
        </select>
      </label>
      <label className="pro-opt">
        <span className="pro-opt-label">Force</span>
        <div className="pro-range-wrap">
          <input type="range" min={1} max={100} value={Number(opts.force ?? 100)} onChange={(e) => setOpt('force', Number(e.target.value))} />
          <input className="pro-num" type="number" min={1} max={100} value={Number(opts.force ?? 100)} onChange={(e) => setOpt('force', Number(e.target.value))} />
          <span className="pro-unit">%</span>
        </div>
      </label>
      <label className="pro-opt">
        <span className="pro-opt-label">Mode</span>
        <select className="pro-select" value={opts.paintMode || 'normal'} onChange={(e) => setOpt('paintMode', e.target.value)} title="Paint blend mode">
          <option value="normal">Normal</option>
          <option value="multiply">Multiply</option>
          <option value="screen">Screen</option>
          <option value="overlay">Overlay</option>
          <option value="erase">Erase</option>
        </select>
      </label>
    </>
  );
}

export default function ToolOptions({ toolId, workspace, opts, setOpt, actions }: Props) {
  const base = baseToolId(toolId);
  const gimp = workspace === 'gimp';

  // Interpolation option updates the shared renderer quality.
  useEffect(() => {
    import('../../lib/proImage/engine').then((m) => { m.renderSettings.interpolation = opts.interpolation || 'Bicubic'; });
  }, [opts.interpolation]);

  if (base === 'brush' || ['pencil', 'mixerBrush', 'colorReplace'].includes(base) || ['airbrush', 'ink', 'myPaintBrush', 'pencil', 'mixerBrush', 'colorReplace'].includes(toolId)) {
    const kind = toolId === 'airbrush' ? 'airbrush' : toolId === 'pencil' ? 'pencil' : toolId === 'mixerBrush' ? 'mixer' : toolId === 'colorReplace' ? 'colorReplace' : toolId === 'ink' ? 'ink' : toolId === 'myPaintBrush' ? 'myPaint' : base;
    return <div className="pro-tool-options-fields">
      <BrushFields opts={opts} setOpt={setOpt} kind={kind} />
      {toolId === 'myPaintBrush' && <div className="pro-opt-hint">MyPaint brush uses textured presets (Charcoal, Chalk, Splatter). Pick one in the Brush list.</div>}
      {toolId === 'airbrush' && <div className="pro-opt-hint">Airbrush paints soft, low-flow stamps. Lower Flow for gradual shading.</div>}
    </div>;
  }

  if (base === 'eraser' || base === 'bgEraser') {
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Brush</span>
        <select className="pro-select" value={opts.brush} onChange={(e) => setOpt('brush', e.target.value)}>{BRUSH_PRESETS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select>
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Size</span><div className="pro-range-wrap">
        <input type="range" min={1} max={400} value={Number(opts.size)} onChange={(e) => setOpt('size', Number(e.target.value))} />
        <input className="pro-num" type="number" min={1} max={400} value={Number(opts.size)} onChange={(e) => setOpt('size', Number(e.target.value))} /><span className="pro-unit">px</span>
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">Hardness</span><div className="pro-range-wrap">
        <input type="range" min={0} max={100} value={Number(opts.hardness)} onChange={(e) => setOpt('hardness', Number(e.target.value))} />
        <input className="pro-num" type="number" min={0} max={100} value={Number(opts.hardness)} onChange={(e) => setOpt('hardness', Number(e.target.value))} /><span className="pro-unit">%</span>
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">Opacity</span><div className="pro-range-wrap">
        <input type="range" min={0} max={100} value={Number(opts.opacity)} onChange={(e) => setOpt('opacity', Number(e.target.value))} />
        <input className="pro-num" type="number" min={0} max={100} value={Number(opts.opacity)} onChange={(e) => setOpt('opacity', Number(e.target.value))} /><span className="pro-unit">%</span>
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">Flow</span><div className="pro-range-wrap">
        <input type="range" min={1} max={100} value={Number(opts.flow)} onChange={(e) => setOpt('flow', Number(e.target.value))} />
        <input className="pro-num" type="number" min={1} max={100} value={Number(opts.flow)} onChange={(e) => setOpt('flow', Number(e.target.value))} /><span className="pro-unit">%</span>
      </div></label>
      {base === 'bgEraser' && <>
        <label className="pro-opt"><span className="pro-opt-label">Tolerance</span><div className="pro-range-wrap">
          <input type="range" min={1} max={120} value={Number(opts.tolerance)} onChange={(e) => setOpt('tolerance', Number(e.target.value))} />
          <input className="pro-num" type="number" min={1} max={120} value={Number(opts.tolerance)} onChange={(e) => setOpt('tolerance', Number(e.target.value))} />
        </div></label>
        <label className="pro-opt"><span className="pro-opt-label">Sampling</span>
          <select className="pro-select" value={opts.sampling} onChange={(e) => setOpt('sampling', e.target.value)}><option>Continuous</option><option>Once</option><option>Background Swatch</option></select>
        </label>
      </>}
      {gimp && base === 'eraser' && <label className="pro-opt"><span className="pro-opt-label">Dynamics</span>
        <select className="pro-select" value={opts.dynamics || 'off'} onChange={(e) => setOpt('dynamics', e.target.value)}><option value="off">Off</option><option value="fade">Fade</option><option value="speed">Speed</option></select>
      </label>}
    </div>;
  }

  if (base === 'crop' || base === 'perspectiveCrop' || toolId === 'perspectiveCrop') {
    const applyRatio = (ratio: string) => {
      setOpt('cropRatio', ratio);
      const docW = Number(opts._docW) || 0, docH = Number(opts._docH) || 0;
      let r = 0;
      if (ratio === '1:1') r = 1;
      else if (ratio === '4:3') r = 4 / 3;
      else if (ratio === '3:2') r = 3 / 2;
      else if (ratio === '16:9') r = 16 / 9;
      else if (ratio === '4:5') r = 4 / 5;
      else if (ratio === '9:16') r = 9 / 16;
      else if (ratio === 'Original' && docW && docH) r = docW / docH;
      if (r > 0 && docW > 0) {
        let w = docW, h = Math.round(docW / r);
        if (h > docH) { h = docH; w = Math.round(docH * r); }
        actions.setCropSize(w, h);
      }
    };
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Aspect Ratio</span>
        <select className="pro-select" value={opts.cropRatio || 'Free'} onChange={(e) => applyRatio(e.target.value)}>
          <option value="Free">Free</option><option value="Original">Original Ratio</option><option value="1:1">1 : 1 (Square)</option>
          <option value="4:3">4 : 3</option><option value="3:2">3 : 2</option><option value="16:9">16 : 9</option><option value="4:5">4 : 5</option><option value="9:16">9 : 16</option>
        </select>
      </label>
      <label className="pro-opt pro-opt-cropdim"><span className="pro-opt-label">Width</span>
        <input className="pro-num wide" type="number" min={1} value={Number(opts.cropW) || 0} onChange={(e) => actions.setCropSize(Number(e.target.value), Number(opts.cropH) || 0)} aria-label="Crop width" />
      </label>
      <label className="pro-opt pro-opt-cropdim"><span className="pro-opt-label">Height</span>
        <input className="pro-num wide" type="number" min={1} value={Number(opts.cropH) || 0} onChange={(e) => actions.setCropSize(Number(opts.cropW) || 0, Number(e.target.value))} aria-label="Crop height" />
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Resolution</span>
        <div className="pro-range-wrap"><input className="pro-num wide" type="number" min={1} max={1200} value={Number(opts.cropRes) || 72} onChange={(e) => setOpt('cropRes', Math.max(1, Number(e.target.value)))} /><span className="pro-unit">ppi</span></div>
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Straighten</span><div className="pro-range-wrap">
        <input type="range" min={-20} max={20} step={0.5} value={Number(opts.cropStraighten) || 0} onChange={(e) => setOpt('cropStraighten', Number(e.target.value))} />
        <input className="pro-num" type="number" min={-20} max={20} step={0.5} value={Number(opts.cropStraighten) || 0} onChange={(e) => setOpt('cropStraighten', Number(e.target.value))} /><span className="pro-unit">°</span>
      </div></label>
      <label className="pro-opt pro-opt-check" title="When on, pixels outside the crop rectangle are deleted from raster layers.">
        <input type="checkbox" checked={!!opts.cropDelete} onChange={(e) => setOpt('cropDelete', e.target.checked)} /><span>Delete Cropped Pixels</span>
      </label>
      <div className="pro-opt-actions">
        <button type="button" className="pro-btn primary" onClick={actions.onCropApply} title="Apply crop (Enter)"><Check size={13} />Apply Crop</button>
        <button type="button" className="pro-btn" onClick={actions.onCropCancel} title="Cancel crop (Esc)">Cancel</button>
      </div>
      {toolId === 'perspectiveCrop' && <div className="pro-opt-hint">Perspective Crop uses crop + numeric Straighten angle to level converging lines. Full four-corner perspective correction is not available.</div>}
    </div>;
  }

  if (toolId === 'slice') {
    return <div className="pro-tool-options-fields">
      <div className="pro-opt-hint">Drag on the canvas to define a slice region. Slices export the visible composite as cropped PNG files.</div>
      <div className="pro-opt-actions">
        <button type="button" className="pro-btn primary" disabled={actions.sliceCount === 0} onClick={actions.onExportSlice}><Download size={13} />Export slice PNG</button>
        <button type="button" className="pro-btn" disabled={actions.sliceCount === 0} onClick={actions.onClearSlices}><Trash2 size={13} />Clear slices ({actions.sliceCount})</button>
      </div>
    </div>;
  }

  if (toolId === 'artboard') {
    return <div className="pro-tool-options-fields"><div className="pro-opt-hint">Drag a rectangle on the canvas to create a new document from that region. The current document stays open in its tab.</div></div>;
  }

  if (base === 'move' || toolId === 'alignTool') {
    return <div className="pro-tool-options-fields">
      <label className="pro-opt pro-opt-check"><input type="checkbox" checked={!!opts.autoSelect} onChange={(e) => setOpt('autoSelect', e.target.checked)} /><span>Auto Select</span></label>
      <label className="pro-opt"><span className="pro-opt-label">Target</span>
        <select className="pro-select" value={opts.moveTarget || 'Layer'} onChange={(e) => setOpt('moveTarget', e.target.value)}><option>Layer</option><option>Group</option></select>
      </label>
      <label className="pro-opt pro-opt-check"><input type="checkbox" checked={!!opts.transformControls} onChange={(e) => setOpt('transformControls', e.target.checked)} /><span>Transform Controls</span></label>
      <AlignButtons onAlign={actions.onAlign} />
      {(toolId === 'alignTool' || gimp) && <div className="pro-opt">
        <span className="pro-opt-label">Distribute</span>
        <div className="pro-btn-row">
          <button type="button" className="pro-mini" title="Distribute horizontally (centers active layer between canvas edges)" onClick={() => actions.onDistribute('h')}><ArrowLeftRight size={14} /></button>
          <button type="button" className="pro-mini" title="Distribute vertically (centers active layer between canvas edges)" onClick={() => actions.onDistribute('v')}><ArrowDownUp size={14} /></button>
        </div>
      </div>}
      {['unifiedTransform', 'handleTransform'].includes(toolId) && <>
        <InterpolationField opts={opts} setOpt={setOpt} />
        <label className="pro-opt pro-opt-check"><input type="checkbox" checked={opts.lockAspect !== false} onChange={(e) => setOpt('lockAspect', e.target.checked)} /><span>Keep Aspect</span></label>
        <button type="button" className="pro-btn" onClick={actions.resetTransform}><RotateCcw size={12} />Reset Transform</button>
      </>}
      {toolId === 'alignTool' && <div className="pro-opt-hint">Align buttons move the active layer to the canvas edge or center. Distribute buttons center it on each axis.</div>}
    </div>;
  }

  if (base === 'marqueeRect' || base === 'marqueeEllipse' || base === 'lasso' || base === 'lassoPolygon' || base === 'quickSelect' || base === 'magicWand' || toolId === 'scissorsSelect') {
    const isWand = base === 'magicWand';
    const isQuick = base === 'quickSelect';
    const isLasso = base === 'lasso' || base === 'lassoPolygon';
    const byColor = toolId === 'selectByColor';
    return <div className="pro-tool-options-fields">
      <SelectionModeField opts={opts} setOpt={setOpt} workspace={workspace} />
      {isWand && <>
        <label className="pro-opt"><span className="pro-opt-label">Tolerance</span><div className="pro-range-wrap">
          <input type="range" min={0} max={120} value={Number(opts.tolerance)} onChange={(e) => setOpt('tolerance', Number(e.target.value))} />
          <input className="pro-num" type="number" min={0} max={120} value={Number(opts.tolerance)} onChange={(e) => setOpt('tolerance', Number(e.target.value))} />
        </div></label>
        {!byColor && <label className="pro-opt pro-opt-check"><input type="checkbox" checked={!!opts.contiguous} onChange={(e) => setOpt('contiguous', e.target.checked)} /><span>Contiguous</span></label>}
        <label className="pro-opt pro-opt-check"><input type="checkbox" checked={!!opts.sampleAll} onChange={(e) => setOpt('sampleAll', e.target.checked)} /><span>Sample All Layers</span></label>
        {byColor && <div className="pro-opt-hint">Select by Color always selects matching pixels across the whole canvas.</div>}
      </>}
      {isQuick && <>
        <label className="pro-opt"><span className="pro-opt-label">Size</span><div className="pro-range-wrap">
          <input type="range" min={4} max={200} value={Number(opts.size)} onChange={(e) => setOpt('size', Number(e.target.value))} />
          <input className="pro-num" type="number" min={4} max={200} value={Number(opts.size)} onChange={(e) => setOpt('size', Number(e.target.value))} /><span className="pro-unit">px</span>
        </div></label>
        <label className="pro-opt pro-opt-check"><input type="checkbox" checked={!!opts.sampleAll} onChange={(e) => setOpt('sampleAll', e.target.checked)} /><span>Sample All Layers</span></label>
      </>}
      <label className="pro-opt"><span className="pro-opt-label">Feather</span><div className="pro-range-wrap">
        <input type="range" min={0} max={50} value={Number(opts.feather) || 0} onChange={(e) => setOpt('feather', Number(e.target.value))} />
        <input className="pro-num" type="number" min={0} max={50} value={Number(opts.feather) || 0} onChange={(e) => setOpt('feather', Number(e.target.value))} /><span className="pro-unit">px</span>
      </div></label>
      {!isWand && !isQuick && <label className="pro-opt pro-opt-check"><input type="checkbox" checked={opts.antialias !== false} onChange={(e) => setOpt('antialias', e.target.checked)} /><span>Anti-Aliasing</span></label>}
      {gimp && (toolId === 'foregroundSelect' || isQuick) && <div className="pro-opt-hint">Foreground Select: paint over the subject. The selection grows from similar colors inside the brush.</div>}
      {toolId === 'scissorsSelect' && <div className="pro-opt-hint">Click edge points around the subject. Press Enter or double-click to close. Edge contrast ({opts.lassoContrast}%) refines snapping.</div>}
      {(base === 'lasso' || base === 'lassoPolygon') && <div className="pro-opt-hint">Feather softens selection edges. Smoothing enhances the outline while drawing.</div>}
      {gimp && !isWand && !isQuick && !isLasso && <label className="pro-opt pro-opt-check"><input type="checkbox" checked={!!opts.roundCorners} onChange={(e) => setOpt('roundCorners', e.target.checked)} /><span>Rounded Corners</span></label>}
    </div>;
  }

  if (base === 'eyedropper') {
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Sample Size</span>
        <select className="pro-select" value={opts.sampleSize} onChange={(e) => setOpt('sampleSize', e.target.value)}><option>Point</option><option>3 by 3 Average</option><option>5 by 5 Average</option><option>11 by 11 Average</option></select>
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Sample</span>
        <select className="pro-select" value={opts.sampleAll ? 'All Layers' : 'Current Layer'} onChange={(e) => setOpt('sampleAll', e.target.value === 'All Layers')}><option>Current Layer</option><option>All Layers</option></select>
      </label>
    </div>;
  }
  if (toolId === 'colorSampler') {
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Sample Size</span>
        <select className="pro-select" value={opts.sampleSize} onChange={(e) => setOpt('sampleSize', e.target.value)}><option>Point</option><option>3 by 3 Average</option><option>5 by 5 Average</option></select>
      </label>
      <button type="button" className="pro-btn" onClick={actions.onClearSamples}>Clear Samples</button>
      <div className="pro-opt-hint">Up to 4 color samples are shown in the Info panel and on the canvas.</div>
    </div>;
  }
  if (toolId === 'rulerTool') {
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Unit</span>
        <select className="pro-select" value={opts.rulerUnit} onChange={(e) => setOpt('rulerUnit', e.target.value)}><option value="px">Pixels</option><option value="in">Inches</option><option value="cm">Centimeters</option><option value="mm">Millimeters</option><option value="%">Percent</option></select>
      </label>
      <div className="pro-opt-hint">Drag on the canvas to measure distance and angle. Hold Shift to constrain to 45° steps.</div>
    </div>;
  }

  if (toolId === 'spotHeal' || toolId === 'healBrush' || toolId === 'patch' || toolId === 'redEye') {
    if (toolId === 'redEye') {
      return <div className="pro-tool-options-fields">
        <label className="pro-opt"><span className="pro-opt-label">Pupil Size</span><div className="pro-range-wrap">
          <input type="range" min={10} max={100} value={Number(opts.redEyePupil)} onChange={(e) => setOpt('redEyePupil', Number(e.target.value))} />
          <input className="pro-num" type="number" min={10} max={100} value={Number(opts.redEyePupil)} onChange={(e) => setOpt('redEyePupil', Number(e.target.value))} /><span className="pro-unit">%</span>
        </div></label>
        <label className="pro-opt"><span className="pro-opt-label">Darken Amount</span><div className="pro-range-wrap">
          <input type="range" min={0} max={100} value={Number(opts.redEyeDarken)} onChange={(e) => setOpt('redEyeDarken', Number(e.target.value))} />
          <input className="pro-num" type="number" min={0} max={100} value={Number(opts.redEyeDarken)} onChange={(e) => setOpt('redEyeDarken', Number(e.target.value))} /><span className="pro-unit">%</span>
        </div></label>
        <div className="pro-opt-hint">Click the red pupil. Red-dominant pixels inside the pupil radius are replaced with neutral dark pupil color.</div>
      </div>;
    }
    if (toolId === 'patch') {
      return <div className="pro-tool-options-fields">
        <div className="pro-opt-hint">Drag from a clean source area to the area to repair. Feather blends the patch boundary.</div>
        <label className="pro-opt"><span className="pro-opt-label">Feather</span><div className="pro-range-wrap">
          <input type="range" min={0} max={30} value={Number(opts.feather) || 0} onChange={(e) => setOpt('feather', Number(e.target.value))} />
          <input className="pro-num" type="number" min={0} max={30} value={Number(opts.feather) || 0} onChange={(e) => setOpt('feather', Number(e.target.value))} /><span className="pro-unit">px</span>
        </div></label>
      </div>;
    }
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Size</span><div className="pro-range-wrap">
        <input type="range" min={1} max={300} value={Number(opts.size)} onChange={(e) => setOpt('size', Number(e.target.value))} />
        <input className="pro-num" type="number" min={1} max={300} value={Number(opts.size)} onChange={(e) => setOpt('size', Number(e.target.value))} /><span className="pro-unit">px</span>
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">Hardness</span><div className="pro-range-wrap">
        <input type="range" min={0} max={100} value={Number(opts.hardness)} onChange={(e) => setOpt('hardness', Number(e.target.value))} />
        <input className="pro-num" type="number" min={0} max={100} value={Number(opts.hardness)} onChange={(e) => setOpt('hardness', Number(e.target.value))} /><span className="pro-unit">%</span>
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">Opacity</span><div className="pro-range-wrap">
        <input type="range" min={0} max={100} value={Number(opts.opacity)} onChange={(e) => setOpt('opacity', Number(e.target.value))} />
        <input className="pro-num" type="number" min={0} max={100} value={Number(opts.opacity)} onChange={(e) => setOpt('opacity', Number(e.target.value))} /><span className="pro-unit">%</span>
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">Mode</span>
        <select className="pro-select" value={opts.healMode || 'Normal'} onChange={(e) => setOpt('healMode', e.target.value)}><option>Normal</option><option>Replace</option><option>Multiply</option><option>Screen</option></select>
      </label>
      {toolId === 'healBrush' && <div className="pro-opt-hint">Alt-click a clean source on the canvas, then paint over the area to heal.</div>}
      {toolId === 'spotHeal' && <div className="pro-opt-hint">Paint over a blemish. Pixels are replaced by the surrounding ring color while keeping texture.</div>}
    </div>;
  }

  if (base === 'cloneStamp' || toolId === 'patternStamp') {
    const patternStamp = toolId === 'patternStamp';
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Brush</span>
        <select className="pro-select" value={opts.brush} onChange={(e) => setOpt('brush', e.target.value)}>{BRUSH_PRESETS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select>
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Size</span><div className="pro-range-wrap">
        <input type="range" min={1} max={400} value={Number(opts.size)} onChange={(e) => setOpt('size', Number(e.target.value))} />
        <input className="pro-num" type="number" min={1} max={400} value={Number(opts.size)} onChange={(e) => setOpt('size', Number(e.target.value))} /><span className="pro-unit">px</span>
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">Hardness</span><div className="pro-range-wrap">
        <input type="range" min={0} max={100} value={Number(opts.hardness)} onChange={(e) => setOpt('hardness', Number(e.target.value))} />
        <input className="pro-num" type="number" min={0} max={100} value={Number(opts.hardness)} onChange={(e) => setOpt('hardness', Number(e.target.value))} /><span className="pro-unit">%</span>
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">Opacity</span><div className="pro-range-wrap">
        <input type="range" min={0} max={100} value={Number(opts.opacity)} onChange={(e) => setOpt('opacity', Number(e.target.value))} />
        <input className="pro-num" type="number" min={0} max={100} value={Number(opts.opacity)} onChange={(e) => setOpt('opacity', Number(e.target.value))} /><span className="pro-unit">%</span>
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">Flow</span><div className="pro-range-wrap">
        <input type="range" min={1} max={100} value={Number(opts.flow)} onChange={(e) => setOpt('flow', Number(e.target.value))} />
        <input className="pro-num" type="number" min={1} max={100} value={Number(opts.flow)} onChange={(e) => setOpt('flow', Number(e.target.value))} /><span className="pro-unit">%</span>
      </div></label>
      {patternStamp ? <>
        <label className="pro-opt"><span className="pro-opt-label">Pattern</span>
          <select className="pro-select" value={opts.pattern} onChange={(e) => setOpt('pattern', e.target.value)}>{PATTERNS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
        </label>
        <label className="pro-opt pro-opt-check"><input type="checkbox" checked={!!opts.aligned} onChange={(e) => setOpt('aligned', e.target.checked)} /><span>Aligned</span></label>
      </> : <>
        <label className="pro-opt"><span className="pro-opt-label">Sample</span>
          <select className="pro-select" value={opts.sampleAll ? 'All Layers' : 'Current Layer'} onChange={(e) => setOpt('sampleAll', e.target.value === 'All Layers')}><option>Current Layer</option><option>All Layers</option></select>
        </label>
        <label className="pro-opt pro-opt-check"><input type="checkbox" checked={!!opts.aligned} onChange={(e) => setOpt('aligned', e.target.checked)} /><span>Aligned</span></label>
        <div className="pro-opt-hint">Alt-click a source point on the canvas, then paint to clone.</div>
      </>}
    </div>;
  }

  if (toolId === 'historyBrush') {
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Brush</span>
        <select className="pro-select" value={opts.brush} onChange={(e) => setOpt('brush', e.target.value)}>{BRUSH_PRESETS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select>
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Size</span><div className="pro-range-wrap">
        <input type="range" min={1} max={400} value={Number(opts.size)} onChange={(e) => setOpt('size', Number(e.target.value))} />
        <input className="pro-num" type="number" min={1} max={400} value={Number(opts.size)} onChange={(e) => setOpt('size', Number(e.target.value))} /><span className="pro-unit">px</span>
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">Opacity</span><div className="pro-range-wrap">
        <input type="range" min={0} max={100} value={Number(opts.opacity)} onChange={(e) => setOpt('opacity', Number(e.target.value))} />
        <input className="pro-num" type="number" min={0} max={100} value={Number(opts.opacity)} onChange={(e) => setOpt('opacity', Number(e.target.value))} /><span className="pro-unit">%</span>
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">Source</span>
        <select className="pro-select" value={Number(opts.historySource) || 0} onChange={(e) => setOpt('historySource', Number(e.target.value))}>
          {(actions.historyLabels.length ? actions.historyLabels : ['Open']).map((l, i) => <option key={i} value={i}>{i + 1}. {l}</option>)}
        </select>
      </label>
      <div className="pro-opt-hint">Paint to restore pixels from the chosen history state into the active layer.</div>
    </div>;
  }

  if (base === 'gradient') {
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Type</span>
        <select className="pro-select" value={opts.gradientType} onChange={(e) => setOpt('gradientType', e.target.value)}><option value="linear">Linear</option><option value="radial">Radial</option><option value="angle">Angle</option><option value="reflected">Reflected</option></select>
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Mode</span>
        <select className="pro-select" value={opts.gradientMode} onChange={(e) => setOpt('gradientMode', e.target.value)}><option value="fg-bg">Foreground to Background</option><option value="fg-transparent">Foreground to Transparent</option><option value="preset">Preset Gradient</option></select>
      </label>
      {opts.gradientMode === 'preset' && <label className="pro-opt"><span className="pro-opt-label">Gradient Preset</span>
        <select className="pro-select" value={opts.gradientPreset || 'sunset'} onChange={(e) => setOpt('gradientPreset', e.target.value)}>{GRADIENTS.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}</select>
      </label>}
      <label className="pro-opt pro-opt-check"><input type="checkbox" checked={!!opts.gradientReverse} onChange={(e) => setOpt('gradientReverse', e.target.checked)} /><span>Reverse</span></label>
      <label className="pro-opt"><span className="pro-opt-label">Opacity</span><div className="pro-range-wrap">
        <input type="range" min={0} max={100} value={Number(opts.gradientOpacity)} onChange={(e) => setOpt('gradientOpacity', Number(e.target.value))} />
        <input className="pro-num" type="number" min={0} max={100} value={Number(opts.gradientOpacity)} onChange={(e) => setOpt('gradientOpacity', Number(e.target.value))} /><span className="pro-unit">%</span>
      </div></label>
      <label className="pro-opt pro-opt-check"><input type="checkbox" checked={!!opts.gradientDither} onChange={(e) => setOpt('gradientDither', e.target.checked)} /><span>Dither</span></label>
      <div className="pro-opt-hint">Drag on the canvas to draw the gradient. With no selection it covers the whole layer box.</div>
    </div>;
  }

  if (base === 'paintBucket') {
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Fill Type</span>
        <select className="pro-select" value={opts.bucketFill} onChange={(e) => setOpt('bucketFill', e.target.value)}><option value="fg">Foreground Color</option><option value="bg">Background Color</option><option value="pattern">Pattern</option></select>
      </label>
      {opts.bucketFill === 'pattern' && <label className="pro-opt"><span className="pro-opt-label">Pattern</span>
        <select className="pro-select" value={opts.pattern} onChange={(e) => setOpt('pattern', e.target.value)}>{PATTERNS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
      </label>}
      <label className="pro-opt"><span className="pro-opt-label">Affected Area</span>
        <select className="pro-select" value={opts.bucketArea} onChange={(e) => setOpt('bucketArea', e.target.value)}><option value="contiguous">Contiguous</option><option value="all">All Similar Pixels</option></select>
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Threshold</span><div className="pro-range-wrap">
        <input type="range" min={0} max={120} value={Number(opts.bucketTolerance)} onChange={(e) => setOpt('bucketTolerance', Number(e.target.value))} />
        <input className="pro-num" type="number" min={0} max={120} value={Number(opts.bucketTolerance)} onChange={(e) => setOpt('bucketTolerance', Number(e.target.value))} />
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">Opacity</span><div className="pro-range-wrap">
        <input type="range" min={0} max={100} value={Number(opts.bucketOpacity)} onChange={(e) => setOpt('bucketOpacity', Number(e.target.value))} />
        <input className="pro-num" type="number" min={0} max={100} value={Number(opts.bucketOpacity)} onChange={(e) => setOpt('bucketOpacity', Number(e.target.value))} /><span className="pro-unit">%</span>
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">Mode</span>
        <select className="pro-select" value={opts.bucketMode} onChange={(e) => setOpt('bucketMode', e.target.value)}><option value="normal">Normal</option><option value="multiply">Multiply</option><option value="screen">Screen</option><option value="overlay">Overlay</option></select>
      </label>
    </div>;
  }

  if (['blurTool', 'sharpenTool', 'smudgeTool', 'blurSharpen'].includes(toolId)) {
    const isSmudge = toolId === 'smudgeTool';
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Brush</span>
        <select className="pro-select" value={opts.brush} onChange={(e) => setOpt('brush', e.target.value)}>{BRUSH_PRESETS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select>
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Size</span><div className="pro-range-wrap">
        <input type="range" min={1} max={300} value={Number(opts.size)} onChange={(e) => setOpt('size', Number(e.target.value))} />
        <input className="pro-num" type="number" min={1} max={300} value={Number(opts.size)} onChange={(e) => setOpt('size', Number(e.target.value))} /><span className="pro-unit">px</span>
      </div></label>
      {isSmudge ? <>
        <label className="pro-opt"><span className="pro-opt-label">Strength</span><div className="pro-range-wrap">
          <input type="range" min={1} max={100} value={Number(opts.smudgeStrength)} onChange={(e) => setOpt('smudgeStrength', Number(e.target.value))} />
          <input className="pro-num" type="number" min={1} max={100} value={Number(opts.smudgeStrength)} onChange={(e) => setOpt('smudgeStrength', Number(e.target.value))} /><span className="pro-unit">%</span>
        </div></label>
        <label className="pro-opt"><span className="pro-opt-label">Mode</span>
          <select className="pro-select" value={opts.blurMode === 'sharpen' ? 'sharpen' : 'normal'} onChange={(e) => setOpt('blurMode', e.target.value === 'sharpen' ? 'sharpen' : 'blur')}><option value="normal">Normal</option><option value="sharpen">Darken &amp; Lighten</option></select>
        </label>
      </> : <>
        <label className="pro-opt"><span className="pro-opt-label">Strength</span><div className="pro-range-wrap">
          <input type="range" min={1} max={100} value={Number(opts.blurStrength)} onChange={(e) => setOpt('blurStrength', Number(e.target.value))} />
          <input className="pro-num" type="number" min={1} max={100} value={Number(opts.blurStrength)} onChange={(e) => setOpt('blurStrength', Number(e.target.value))} /><span className="pro-unit">%</span>
        </div></label>
        {toolId === 'blurSharpen' && <label className="pro-opt"><span className="pro-opt-label">Mode</span>
          <select className="pro-select" value={opts.blurMode || 'blur'} onChange={(e) => setOpt('blurMode', e.target.value)}><option value="blur">Blur</option><option value="sharpen">Sharpen</option></select>
        </label>}
        {base === 'blurTool' && toolId !== 'blurSharpen' && <div className="pro-opt-hint">Alt-drag temporarily switches Blur ↔ Sharpen.</div>}
      </>}
      <label className="pro-opt pro-opt-check"><input type="checkbox" checked={!!opts.sampleAll} onChange={(e) => setOpt('sampleAll', e.target.checked)} /><span>Sample All Layers</span></label>
    </div>;
  }

  if (['dodge', 'burn', 'sponge', 'dodgeBurn'].includes(toolId)) {
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Brush</span>
        <select className="pro-select" value={opts.brush} onChange={(e) => setOpt('brush', e.target.value)}>{BRUSH_PRESETS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select>
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Size</span><div className="pro-range-wrap">
        <input type="range" min={1} max={300} value={Number(opts.size)} onChange={(e) => setOpt('size', Number(e.target.value))} />
        <input className="pro-num" type="number" min={1} max={300} value={Number(opts.size)} onChange={(e) => setOpt('size', Number(e.target.value))} /><span className="pro-unit">px</span>
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">Range</span>
        <select className="pro-select" value={opts.dodgeRange} onChange={(e) => setOpt('dodgeRange', e.target.value)}><option value="shadows">Shadows</option><option value="midtones">Midtones</option><option value="highlights">Highlights</option></select>
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Exposure</span><div className="pro-range-wrap">
        <input type="range" min={1} max={100} value={Number(opts.exposure)} onChange={(e) => setOpt('exposure', Number(e.target.value))} />
        <input className="pro-num" type="number" min={1} max={100} value={Number(opts.exposure)} onChange={(e) => setOpt('exposure', Number(e.target.value))} /><span className="pro-unit">%</span>
      </div></label>
      {toolId === 'dodgeBurn' && <label className="pro-opt"><span className="pro-opt-label">Type</span>
        <select className="pro-select" value={opts.dodgeBurnType || 'dodge'} onChange={(e) => setOpt('dodgeBurnType', e.target.value)}><option value="dodge">Dodge</option><option value="burn">Burn</option></select>
      </label>}
      {toolId === 'sponge' && <label className="pro-opt"><span className="pro-opt-label">Mode</span>
        <select className="pro-select" value={opts.spongeMode} onChange={(e) => setOpt('spongeMode', e.target.value)}><option value="desaturate">Desaturate</option><option value="saturate">Saturate</option></select>
      </label>}
      {(base === 'dodge' || toolId === 'burn') && toolId !== 'dodgeBurn' && <div className="pro-opt-hint">Alt-drag temporarily switches Dodge ↔ Burn.</div>}
    </div>;
  }

  if (base === 'pen' || base === 'pathSelect' || base === 'directSelect') {
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Path Mode</span>
        <select className="pro-select" value={opts.penMode || 'Path'} onChange={(e) => setOpt('penMode', e.target.value)}>
          <option value="Path">Path</option><option value="Selection">Path → Selection on finish</option>
        </select>
      </label>
      <label className="pro-opt pro-opt-check"><input type="checkbox" checked={opts.autoAddDelete !== false} onChange={(e) => setOpt('autoAddDelete', e.target.checked)} /><span>Auto Add/Delete Anchors</span></label>
      {base === 'pathSelect' || base === 'directSelect' ? <>
        <button type="button" className="pro-btn" disabled={actions.pathsCount === 0} onClick={actions.onPathToSelection}>Path to Selection</button>
        <button type="button" className="pro-btn" disabled={actions.pathsCount === 0} onClick={actions.onStrokePath}>Stroke Path</button>
        <button type="button" className="pro-btn" disabled={actions.pathsCount === 0} onClick={actions.onFillPath}>Fill Path</button>
        <div className="pro-opt-hint">{base === 'pathSelect' ? 'Drag a path to move all its anchors.' : 'Drag an anchor point to reshape the path.'}</div>
      </> : <>
        <button type="button" className="pro-btn" disabled={actions.pathsCount === 0} onClick={actions.onStrokePath}>Stroke Active Path</button>
        <button type="button" className="pro-btn" disabled={actions.pathsCount === 0} onClick={actions.onPathToSelection}>Make Selection from Path</button>
        {actions.pathsCount === 0 && <div className="pro-opt-hint">Click on the canvas to start a path. Click the first anchor or press Enter to finish.</div>}
      </>}
    </div>;
  }

  if (toolId.startsWith('shape') || toolId === 'customShape') {
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Fill</span>
        <input type="color" className="pro-color" value={opts.shapeFill} onChange={(e) => setOpt('shapeFill', e.target.value)} />
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Stroke</span>
        <input type="color" className="pro-color" value={opts.shapeStroke} onChange={(e) => setOpt('shapeStroke', e.target.value)} />
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Stroke Width</span><div className="pro-range-wrap">
        <input type="range" min={0} max={80} value={Number(opts.shapeStrokeWidth)} onChange={(e) => setOpt('shapeStrokeWidth', Number(e.target.value))} />
        <input className="pro-num" type="number" min={0} max={80} value={Number(opts.shapeStrokeWidth)} onChange={(e) => setOpt('shapeStrokeWidth', Number(e.target.value))} /><span className="pro-unit">px</span>
      </div></label>
      {toolId === 'shapeRoundRect' && <label className="pro-opt"><span className="pro-opt-label">Corner Radius</span><div className="pro-range-wrap">
        <input type="range" min={0} max={200} value={Number(opts.shapeRadius)} onChange={(e) => setOpt('shapeRadius', Number(e.target.value))} />
        <input className="pro-num" type="number" min={0} max={200} value={Number(opts.shapeRadius)} onChange={(e) => setOpt('shapeRadius', Number(e.target.value))} /><span className="pro-unit">px</span>
      </div></label>}
      {(toolId === 'shapePolygon' || toolId === 'customShape') && <label className="pro-opt"><span className="pro-opt-label">Sides</span>
        <input className="pro-num wide" type="number" min={3} max={20} value={Number(opts.shapeSides)} onChange={(e) => setOpt('shapeSides', Math.max(3, Math.min(20, Number(e.target.value))))} />
      </label>}
      <div className="pro-opt-hint">Drag on the canvas to create a shape layer. Hold Shift to constrain proportions.</div>
    </div>;
  }

  if (base === 'typeHorizontal') {
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Font</span>
        <select className="pro-select" value={opts.fontFamily} onChange={(e) => setOpt('fontFamily', e.target.value)}>
          {['Arial', 'Arial Black', 'Impact', 'Bahnschrift', 'Space Grotesk', 'Bebas Neue', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS'].map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Font Style</span>
        <select className="pro-select" value={opts.fontStyle} onChange={(e) => setOpt('fontStyle', e.target.value)}><option>Regular</option><option>Bold</option><option>Italic</option><option>Bold Italic</option><option>Black</option></select>
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Size</span>
        <div className="pro-range-wrap"><input className="pro-num wide" type="number" min={4} max={800} value={Number(opts.fontSize)} onChange={(e) => setOpt('fontSize', Math.max(4, Math.min(800, Number(e.target.value))))} /><span className="pro-unit">pt</span></div>
      </label>
      <div className="pro-opt"><span className="pro-opt-label">Alignment</span>
        <div className="pro-seg">
          {(['left', 'center', 'right'] as const).map((a) => <button key={a} type="button" className={opts.textAlign === a ? 'active' : ''} onClick={() => setOpt('textAlign', a)}>{a === 'left' ? 'Left' : a === 'center' ? 'Center' : 'Right'}</button>)}
        </div>
      </div>
      <label className="pro-opt"><span className="pro-opt-label">Color</span>
        <input type="color" className="pro-color" value={opts.textColor} onChange={(e) => setOpt('textColor', e.target.value)} />
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Anti-Aliasing</span>
        <select className="pro-select" value={opts.antiAlias} onChange={(e) => setOpt('antiAlias', e.target.value)}><option>Sharp</option><option>Crisp</option><option>Strong</option><option>Smooth</option></select>
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Orientation</span>
        <select className="pro-select" value={toolId === 'typeVertical' ? 'Vertical' : 'Horizontal'} onChange={(e) => actions.setTool(e.target.value === 'Vertical' ? 'typeVertical' : 'typeHorizontal')}><option>Horizontal</option><option>Vertical</option></select>
      </label>
    </div>;
  }

  if (toolId === 'rotateTool' || toolId === 'rotateView') {
    if (toolId === 'rotateView') {
      return <div className="pro-tool-options-fields">
        <label className="pro-opt"><span className="pro-opt-label">View Rotation</span><div className="pro-range-wrap">
          <input type="range" min={-180} max={180} value={Number(opts.viewAngle) || 0} onChange={(e) => setOpt('viewAngle', Number(e.target.value))} />
          <input className="pro-num" type="number" min={-180} max={180} value={Number(opts.viewAngle) || 0} onChange={(e) => setOpt('viewAngle', Number(e.target.value))} /><span className="pro-unit">°</span>
        </div></label>
        <button type="button" className="pro-btn" onClick={actions.onResetViewRotation}><RotateCcw size={12} />Reset View</button>
        <div className="pro-opt-hint">Drag on the canvas to rotate the view. Shift snaps to 15°. View rotation does not change pixels.</div>
      </div>;
    }
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Transform Target</span>
        <select className="pro-select" value={opts.transformTarget} onChange={(e) => setOpt('transformTarget', e.target.value)}><option value="Layer">Layer</option><option value="Selection">Selection</option><option value="Path">Path</option></select>
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Direction</span>
        <select className="pro-select" value={opts.direction} onChange={(e) => setOpt('direction', e.target.value)}><option value="Forward">Forward (clockwise)</option><option value="Backward">Backward (counter-clockwise)</option></select>
      </label>
      <InterpolationField opts={opts} setOpt={setOpt} />
      <label className="pro-opt" title="Clipping is handled non-destructively: layer pixels outside the canvas stay available.">
        <span className="pro-opt-label">Clipping</span>
        <select className="pro-select" value="Adjust" disabled><option value="Adjust">Adjust (non-destructive)</option></select>
      </label>
      <label className="pro-opt pro-opt-check"><input type="checkbox" checked={opts.preview !== false} onChange={(e) => setOpt('preview', e.target.checked)} /><span>Preview</span></label>
      <label className="pro-opt"><span className="pro-opt-label">Guides</span>
        <select className="pro-select" value={opts.rotateGuides} onChange={(e) => setOpt('rotateGuides', e.target.value)}><option value="None">No guides</option><option value="Center">Center lines</option><option value="Grid">Grid</option></select>
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Angle</span><div className="pro-range-wrap">
        <input type="range" min={-180} max={180} value={Number(opts.layerAngle ?? 0)} onChange={(e) => setOpt('layerAngle', Number(e.target.value))} />
        <input className="pro-num" type="number" min={-360} max={360} value={Number(opts.layerAngle ?? 0)} onChange={(e) => setOpt('layerAngle', Number(e.target.value))} /><span className="pro-unit">°</span>
      </div></label>
      <div className="pro-opt-actions">
        <button type="button" className="pro-btn primary" onClick={() => actions.rotateActiveLayer(Number(opts.layerAngle) || 0, opts.direction)} title="Rotate the active target by the angle using the chosen direction"><Check size={13} />Rotate</button>
        <button type="button" className="pro-btn" onClick={actions.resetTransform}><RotateCcw size={12} />Reset</button>
      </div>
      <div className="pro-opt-hint">Drag on the canvas to rotate. Transform Target: Layer rotates the active layer, Path rotates the active path, Selection rotates the selection outline.</div>
    </div>;
  }

  if (toolId === 'scaleTool') {
    return <div className="pro-tool-options-fields">
      <InterpolationField opts={opts} setOpt={setOpt} />
      <label className="pro-opt"><span className="pro-opt-label">Width</span><div className="pro-range-wrap">
        <input type="range" min={5} max={400} value={Number(opts.scaleX)} onChange={(e) => { const v = Number(e.target.value); setOpt('scaleX', v); if (opts.lockAspect !== false) setOpt('scaleY', v); }} />
        <input className="pro-num" type="number" min={5} max={400} value={Number(opts.scaleX)} onChange={(e) => { const v = Number(e.target.value); setOpt('scaleX', v); if (opts.lockAspect !== false) setOpt('scaleY', v); }} /><span className="pro-unit">%</span>
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">Height</span><div className="pro-range-wrap">
        <input type="range" min={5} max={400} value={Number(opts.scaleY)} onChange={(e) => { const v = Number(e.target.value); setOpt('scaleY', v); if (opts.lockAspect !== false) setOpt('scaleX', v); }} />
        <input className="pro-num" type="number" min={5} max={400} value={Number(opts.scaleY)} onChange={(e) => { const v = Number(e.target.value); setOpt('scaleY', v); if (opts.lockAspect !== false) setOpt('scaleX', v); }} /><span className="pro-unit">%</span>
      </div></label>
      <label className="pro-opt pro-opt-check"><input type="checkbox" checked={opts.lockAspect !== false} onChange={(e) => setOpt('lockAspect', e.target.checked)} /><span>Lock Aspect</span></label>
      <div className="pro-opt-actions">
        <button type="button" className="pro-btn primary" onClick={() => actions.scaleActiveLayer(Number(opts.scaleX) / 100, Number(opts.scaleY) / 100)}><Check size={13} />Apply Scale</button>
        <button type="button" className="pro-btn" onClick={actions.resetTransform}><RotateCcw size={12} />Reset</button>
      </div>
      <div className="pro-opt-hint">Drag on the canvas to scale the active layer from its center. Shift keeps proportions.</div>
    </div>;
  }

  if (toolId === 'shearTool' || toolId === 'perspectiveTool') {
    return <div className="pro-tool-options-fields">
      <InterpolationField opts={opts} setOpt={setOpt} />
      <label className="pro-opt"><span className="pro-opt-label">{toolId === 'perspectiveTool' ? 'Horizontal Shear' : 'Shear X'}</span><div className="pro-range-wrap">
        <input type="range" min={-80} max={80} value={Number(opts.shearX) || 0} onChange={(e) => setOpt('shearX', Number(e.target.value))} />
        <input className="pro-num" type="number" min={-100} max={100} value={Number(opts.shearX) || 0} onChange={(e) => setOpt('shearX', Number(e.target.value))} /><span className="pro-unit">%</span>
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">{toolId === 'perspectiveTool' ? 'Vertical Shear' : 'Shear Y'}</span><div className="pro-range-wrap">
        <input type="range" min={-80} max={80} value={Number(opts.shearY) || 0} onChange={(e) => setOpt('shearY', Number(e.target.value))} />
        <input className="pro-num" type="number" min={-100} max={100} value={Number(opts.shearY) || 0} onChange={(e) => setOpt('shearY', Number(e.target.value))} /><span className="pro-unit">%</span>
      </div></label>
      <div className="pro-opt-actions">
        <button type="button" className="pro-btn primary" onClick={toolId === 'perspectiveTool' ? actions.applyPerspective : actions.applyShear}><Check size={13} />{toolId === 'perspectiveTool' ? 'Apply Perspective' : 'Apply Shear'}</button>
        <button type="button" className="pro-btn" onClick={actions.resetTransform}><RotateCcw size={12} />Reset</button>
      </div>
      <div className="pro-opt-hint">{toolId === 'perspectiveTool'
        ? 'Drag on the canvas to shear the active layer on both axes. This is an affine perspective-style correction, not a four-corner keystone warp.'
        : 'Drag horizontally on the canvas to shear the active layer, then click Apply Shear. Shear bakes into pixels.'}</div>
    </div>;
  }

  if (toolId === 'flipTool') {
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Flip Type</span>
        <select className="pro-select" value={opts.flipDirection || 'horizontal'} onChange={(e) => setOpt('flipDirection', e.target.value)}><option value="horizontal">Horizontal</option><option value="vertical">Vertical</option></select>
      </label>
      <label className="pro-opt"><span className="pro-opt-label">Transform Target</span>
        <select className="pro-select" value={opts.transformTarget} onChange={(e) => setOpt('transformTarget', e.target.value)}><option value="Layer">Layer</option><option value="Selection">Selection</option><option value="Path">Path</option></select>
      </label>
      <button type="button" className="pro-btn primary" onClick={actions.applyFlip}><Check size={13} />Flip Now</button>
      <div className="pro-opt-hint">Click the canvas or press Flip Now to mirror the active layer. Selection target flips the selection inside its bounds; Path mirrors the active path.</div>
    </div>;
  }

  if (toolId === 'warpTransform') {
    return <div className="pro-tool-options-fields">
      <label className="pro-opt"><span className="pro-opt-label">Size</span><div className="pro-range-wrap">
        <input type="range" min={10} max={400} value={Number(opts.size)} onChange={(e) => setOpt('size', Number(e.target.value))} />
        <input className="pro-num" type="number" min={10} max={400} value={Number(opts.size)} onChange={(e) => setOpt('size', Number(e.target.value))} /><span className="pro-unit">px</span>
      </div></label>
      <label className="pro-opt"><span className="pro-opt-label">Strength</span><div className="pro-range-wrap">
        <input type="range" min={10} max={100} value={Number(opts.warpStrength ?? 70)} onChange={(e) => setOpt('warpStrength', Number(e.target.value))} />
        <input className="pro-num" type="number" min={10} max={100} value={Number(opts.warpStrength ?? 70)} onChange={(e) => setOpt('warpStrength', Number(e.target.value))} /><span className="pro-unit">%</span>
      </div></label>
      <InterpolationField opts={opts} setOpt={setOpt} />
      <div className="pro-opt-hint">Drag on the canvas to push pixels like a liquify warp. Strokes bake into the active layer on release.</div>
    </div>;
  }

  if (base === 'hand' || base === 'zoom') {
    return <div className="pro-tool-options-fields">
      <div className="pro-btn-row">
        <button type="button" className="pro-btn" onClick={actions.onZoomIn} title="Zoom in"><Plus size={13} />Zoom In</button>
        <button type="button" className="pro-btn" onClick={actions.onZoomOut} title="Zoom out"><Minus size={13} />Zoom Out</button>
        <button type="button" className="pro-btn" onClick={actions.onFit} title="Fit document in window"><Maximize size={13} />Fit Screen</button>
        <button type="button" className="pro-btn" onClick={actions.onActual} title="100%">100%</button>
      </div>
      {base === 'zoom' && <>
        <label className="pro-opt"><span className="pro-opt-label">Zoom Mode</span>
          <select className="pro-select" value={opts.zoomMode} onChange={(e) => setOpt('zoomMode', e.target.value)}><option value="in">Zoom In</option><option value="out">Zoom Out</option></select>
        </label>
        <label className="pro-opt pro-opt-check"><input type="checkbox" checked={!!opts.zoomAll} onChange={(e) => setOpt('zoomAll', e.target.checked)} /><span>Zoom All Windows</span></label>
        <button type="button" className="pro-btn" onClick={actions.onZoomAllWindows} disabled={!opts.zoomAll}>Apply Zoom to All Documents</button>
      </>}
      <div className="pro-opt-hint">{base === 'hand' ? 'Drag to pan. Hold Space with any tool, or use the mouse wheel.' : 'Click to zoom, Alt-click to zoom out, or drag a region to zoom into it.'}</div>
    </div>;
  }

  return <div className="pro-tool-options-fields"><div className="pro-opt-hint">No options for this tool. Select a tool to see its settings here.</div></div>;
}

export function ToolOptionsIcon() { return <CropIcon size={12} />; }
