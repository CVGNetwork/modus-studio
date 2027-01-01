// MODUS Professional Image Studio — shared catalog for both workspace layouts.
import {
  MousePointer2, Frame, SquareDashed, CircleDashed, Lasso, PenLine, Wand2, Sparkles, Crop, Scan, Slice, Pipette, Crosshair, Ruler,
  Bandage, Brush, Pencil, Stamp, History, Eraser, Droplet, PaintBucket, Blend, Droplets, Sun, Flame, Waves, PenTool, MousePointer,
  Type, Hand, RotateCw, ZoomIn, Move, FlipHorizontal, Scaling, Scissors, Contrast, SlidersHorizontal, Layers, Shapes, Focus,
  LayoutGrid, Aperture, Target, ArrowUpRight, Grid3x3, Square, Circle, Folder, Palette, List, Component, Info, Navigation,
  Pipette as ColorIcon, Image as ImageIcon, TextCursorInput, Pilcrow, PanelLeft, PanelRight, Clock, BookOpen, SwatchBook, Paintbrush,
  type LucideIcon,
} from 'lucide-react';

export type WorkspaceId = 'photoshop' | 'gimp';

export type ToolDef = {
  id: string;
  label: string;
  base?: string; // engine behavior alias
  icon: LucideIcon;
  shortcut?: string;
  hint: string;
  defaults?: Record<string, any>;
};

export const TOOL_DEFAULTS: Record<string, any> = {
  // brush family
  brush: 'soft-round', size: 28, hardness: 40, opacity: 100, flow: 100, smoothing: 20, spacing: 15, angle: 0, roundness: 100, dynamics: 'off', force: 100, paintMode: 'normal',
  eraserOpacity: 100, tolerance: 32, contiguous: true, sampleAll: false, sampleSize: 'Point',
  // selection
  selectionMode: 'new', feather: 0, antialias: true, selectByColor: false, lassoWidth: 10, lassoContrast: 10, lassoFrequency: 40,
  // crop
  cropRatio: 'Free', cropW: 0, cropH: 0, cropRes: 72, cropStraighten: 0, cropDelete: false,
  // move / transform
  autoSelect: false, moveTarget: 'Layer', transformControls: true, transformTarget: 'Layer', direction: 'Forward', interpolation: 'Bicubic', preview: true, rotateGuides: 'None',
  scaleX: 100, scaleY: 100, lockAspect: true, shearX: 0, shearY: 0,
  // text
  fontFamily: 'Arial', fontStyle: 'Bold', fontSize: 72, textAlign: 'left', textColor: '#ffffff', antiAlias: 'Sharp', orientation: 'Horizontal',
  // shape
  shapeFill: '#ff2333', shapeStroke: '#ffffff', shapeStrokeWidth: 0, shapeRadius: 18, shapeSides: 6,
  // paint bucket / gradient / pattern
  bucketFill: 'fg', bucketArea: 'contiguous', bucketTolerance: 32, bucketOpacity: 100, bucketMode: 'normal',
  gradientType: 'linear', gradientMode: 'fg-bg', gradientReverse: false, gradientOpacity: 100, gradientDither: true,
  pattern: 'stripes-diagonal', patternOpacity: 100,
  // retouch
  cloneSample: 'current', aligned: true, healMode: 'Normal', redEyePupil: 50, redEyeDarken: 60,
  blurMode: 'blur', blurStrength: 50, smudgeStrength: 50, dodgeRange: 'midtones', exposure: 30, spongeMode: 'desaturate',
  historySource: 0,
  // pen / path
  penMode: 'Path', autoAddDelete: true, pathRadius: 2,
  // view / zoom / ruler
  viewAngle: 0, zoomMode: 'in', zoomAll: false, rulerUnit: 'px', colorSamplerSize: 'Point',
  // retouch clone labels
  sampling: 'All Layers',
};

export const TOOLS: ToolDef[] = [
  // 1 Move + Artboard
  { id: 'move', label: 'Move', icon: Move, shortcut: 'V', hint: 'Drag to move the active layer. With Auto Select, click a layer on the canvas.' },
  { id: 'artboard', label: 'Artboard', icon: Frame, hint: 'Drag a rectangle to create a new document (artboard) from that region.' },
  // 2 Marquee
  { id: 'marqueeRect', label: 'Rectangular Marquee', icon: SquareDashed, shortcut: 'M', hint: 'Drag a rectangular selection. Shift constrains to a square.' },
  { id: 'marqueeEllipse', label: 'Elliptical Marquee', icon: CircleDashed, shortcut: 'M', hint: 'Drag an elliptical selection. Shift constrains to a circle.' },
  // 3 Lasso
  { id: 'lasso', label: 'Lasso', icon: Lasso, shortcut: 'L', hint: 'Draw a freehand selection loop.' },
  { id: 'lassoPolygon', label: 'Polygonal Lasso', base: 'lassoPolygon', icon: PenLine, shortcut: 'L', hint: 'Click points to build a polygon selection. Double-click or press Enter to close.' },
  { id: 'lassoMagnetic', label: 'Magnetic Lasso', icon: Focus, shortcut: 'L', hint: 'Drag near edges; points snap to the strongest nearby contrast edge.' },
  // 4 Object / Quick / Wand
  { id: 'objectSelect', label: 'Object Selection', base: 'quickSelect', icon: Sparkles, shortcut: 'W', hint: 'Brush over an object to select similar nearby colors. Grows the selection as you paint.' },
  { id: 'quickSelect', label: 'Quick Selection', base: 'quickSelect', icon: Brush, shortcut: 'W', hint: 'Paint a selection over the area you want to select.' },
  { id: 'magicWand', label: 'Magic Wand', icon: Wand2, shortcut: 'W', hint: 'Click to select contiguous pixels similar to the clicked color.' },
  // 5 Crop
  { id: 'crop', label: 'Crop', icon: Crop, shortcut: 'C', hint: 'Drag a crop box, adjust it with handles, then press Enter or Apply Crop.' },
  { id: 'perspectiveCrop', label: 'Perspective Crop', icon: Scan, shortcut: 'C', hint: 'Crop and straighten with a numeric angle (perspective correction is angle-based).' },
  { id: 'slice', label: 'Slice', icon: Slice, shortcut: 'C', hint: 'Drag a slice region, then export the slice as PNG from the options bar.' },
  // 6 Eyedropper
  { id: 'eyedropper', label: 'Eyedropper', icon: Pipette, shortcut: 'I', hint: 'Click to pick a foreground color. Alt-click picks the background color.' },
  { id: 'colorSampler', label: 'Color Sampler', icon: Crosshair, shortcut: 'I', hint: 'Click up to 4 points to read color values in Info.' },
  { id: 'rulerTool', label: 'Ruler', icon: Ruler, shortcut: 'I', hint: 'Drag to measure distance and angle on the canvas.' },
  // 7 Healing
  { id: 'spotHeal', label: 'Spot Healing Brush', icon: Bandage, shortcut: 'J', hint: 'Paint over blemishes. Surrounding pixels are averaged into the area.' },
  { id: 'healBrush', label: 'Healing Brush', icon: Bandage, shortcut: 'J', hint: 'Alt-click a clean source, then paint to clone with soft healing edges.' },
  { id: 'patch', label: 'Patch', icon: SquareDashed, shortcut: 'J', hint: 'Drag from a clean source area to the area you want to repair.' },
  { id: 'redEye', label: 'Red Eye', icon: Focus, shortcut: 'J', hint: 'Click a red pupil to remove the red channel from it.' },
  // 8 Paint
  { id: 'brush', label: 'Brush', icon: Brush, shortcut: 'B', hint: 'Paint with the foreground color.' },
  { id: 'pencil', label: 'Pencil', icon: Pencil, shortcut: 'B', hint: 'Paint hard-edged aliased pixels.' },
  { id: 'colorReplace', label: 'Color Replacement', icon: Droplet, shortcut: 'B', hint: 'Paint over pixels similar to where the stroke starts and replace them with the foreground color.' },
  { id: 'mixerBrush', label: 'Mixer Brush', icon: Blend, shortcut: 'B', hint: 'Blends the sampled canvas color with the foreground color as you paint.' },
  // 9 Clone
  { id: 'cloneStamp', label: 'Clone Stamp', icon: Stamp, shortcut: 'S', hint: 'Alt-click a source, then paint to clone pixels.' },
  { id: 'patternStamp', label: 'Pattern Stamp', icon: Stamp, shortcut: 'S', hint: 'Paint the active pattern into the layer.' },
  // 10 History
  { id: 'historyBrush', label: 'History Brush', icon: History, shortcut: 'Y', hint: 'Paint pixels from an earlier history state into the active layer.' },
  // 11 Eraser
  { id: 'eraser', label: 'Eraser', icon: Eraser, shortcut: 'E', hint: 'Erase pixels from the active layer.' },
  { id: 'bgEraser', label: 'Background Eraser', icon: Eraser, shortcut: 'E', hint: 'Erase pixels similar to the color under the first stroke point.' },
  // 12 Gradient
  { id: 'gradient', label: 'Gradient', icon: Aperture, shortcut: 'G', hint: 'Drag to draw a gradient into the active layer.' },
  { id: 'paintBucket', label: 'Paint Bucket', icon: PaintBucket, shortcut: 'G', hint: 'Click to fill a similar-color region with the foreground color, background color or pattern.' },
  // 13 Blur
  { id: 'blurTool', label: 'Blur', icon: Droplets, shortcut: 'R', hint: 'Paint to blur pixels. Alt-paint to sharpen.' },
  { id: 'sharpenTool', label: 'Sharpen', icon: Sparkles, shortcut: 'R', hint: 'Paint to sharpen local detail.' },
  { id: 'smudgeTool', label: 'Smudge', icon: Hand, shortcut: 'R', hint: 'Drag to push and smear pixels.' },
  // 14 Dodge
  { id: 'dodge', label: 'Dodge', icon: Sun, shortcut: 'O', hint: 'Paint to lighten pixels. Alt-paint to burn.' },
  { id: 'burn', label: 'Burn', icon: Flame, shortcut: 'O', hint: 'Paint to darken pixels.' },
  { id: 'sponge', label: 'Sponge', icon: Waves, shortcut: 'O', hint: 'Paint to desaturate or saturate pixels.' },
  // 15 Pen
  { id: 'pen', label: 'Pen', icon: PenTool, shortcut: 'P', hint: 'Click to add path anchors. Click the first point or press Enter to finish.' },
  { id: 'freeformPen', label: 'Freeform Pen', icon: PenLine, shortcut: 'P', hint: 'Drag to draw a freehand path.' },
  // 16 Path select
  { id: 'pathSelect', label: 'Path Selection', icon: MousePointer, shortcut: 'A', hint: 'Drag a saved path to move it.' },
  { id: 'directSelect', label: 'Direct Selection', icon: MousePointer2, shortcut: 'A', hint: 'Drag a path anchor point.' },
  // 17 Shapes
  { id: 'shapeRect', label: 'Rectangle', icon: Square, shortcut: 'U', hint: 'Drag to create a rectangle shape layer.' },
  { id: 'shapeRoundRect', label: 'Rounded Rectangle', icon: SquareDashed, shortcut: 'U', hint: 'Drag to create a rounded rectangle shape layer.' },
  { id: 'shapeEllipse', label: 'Ellipse', icon: Circle, shortcut: 'U', hint: 'Drag to create an ellipse shape layer.' },
  { id: 'shapePolygon', label: 'Polygon', icon: Shapes, shortcut: 'U', hint: 'Drag to create a polygon shape layer.' },
  { id: 'shapeLine', label: 'Line', icon: Slice, shortcut: 'U', hint: 'Drag to create a line shape layer.' },
  { id: 'customShape', label: 'Custom Shape', base: 'shapeStar', icon: Sparkles, shortcut: 'U', hint: 'Drag to create a star / custom shape layer.' },
  // 18 Type
  { id: 'typeHorizontal', label: 'Horizontal Type', icon: Type, shortcut: 'T', hint: 'Click to add horizontal text, then type in the floating editor.' },
  { id: 'typeVertical', label: 'Vertical Type', base: 'typeHorizontal', icon: TextCursorInput, shortcut: 'T', hint: 'Click to add vertical text; orientation is vertical.' },
  // 19 Hand
  { id: 'hand', label: 'Hand', icon: Hand, shortcut: 'H', hint: 'Drag to pan the canvas. Hold Space with any tool.' },
  // 20 Rotate View
  { id: 'rotateView', label: 'Rotate View', icon: RotateCw, shortcut: 'R', hint: 'Drag to rotate the canvas view. Shift snaps to 15°.' },
  // 21 Zoom
  { id: 'zoom', label: 'Zoom', icon: ZoomIn, shortcut: 'Z', hint: 'Click to zoom in, Alt-click to zoom out. Drag to zoom to a region.' },

  // ---- GIMP-specific tools ----
  { id: 'scissorsSelect', label: 'Scissors Select', base: 'lassoPolygon', icon: Scissors, shortcut: 'I', hint: 'Click edge points to build a selection polygon (scissors-style edge selection).' },
  { id: 'fuzzySelect', label: 'Fuzzy Select', base: 'magicWand', icon: Wand2, shortcut: 'U', hint: 'Select contiguous pixels similar to the clicked color.' },
  { id: 'selectByColor', label: 'Select by Color', base: 'magicWand', icon: Target, shortcut: 'Shift+O', hint: 'Select all pixels in the image similar to the clicked color.' },
  { id: 'foregroundSelect', label: 'Foreground Select', base: 'quickSelect', icon: Sparkles, shortcut: 'R', hint: 'Paint over the foreground to build a selection.' },
  { id: 'airbrush', label: 'Airbrush', base: 'brush', icon: Droplets, shortcut: 'A', hint: 'Soft low-flow brush for gradual shading.' },
  { id: 'ink', label: 'Ink', base: 'brush', icon: PenTool, shortcut: 'K', hint: 'Hard-edged ink stroke.' },
  { id: 'myPaintBrush', label: 'MyPaint Brush', base: 'brush', icon: Paintbrush, shortcut: 'Y', hint: 'Textured expressive brush preset.' },
  { id: 'alignTool', label: 'Align', base: 'move', icon: LayoutGrid, shortcut: 'Q', hint: 'Align the active layer to the canvas using the options bar.' },
  { id: 'rotateTool', label: 'Rotate', icon: RotateCw, shortcut: 'Shift+R', hint: 'Drag to rotate the active layer around its center.' },
  { id: 'scaleTool', label: 'Scale', icon: Scaling, shortcut: 'Shift+S', hint: 'Drag to scale the active layer.' },
  { id: 'shearTool', label: 'Shear', icon: ArrowUpRight, shortcut: 'Shift+H', hint: 'Drag horizontally to shear the active layer, then click Apply shear.' },
  { id: 'perspectiveTool', label: 'Perspective', icon: Grid3x3, shortcut: 'Shift+P', hint: 'Drag to apply a perspective-like corner shear to the active layer.' },
  { id: 'flipTool', label: 'Flip', icon: FlipHorizontal, shortcut: 'Shift+F', hint: 'Click the canvas to flip the active layer. Choose Horizontal or Vertical in options.' },
  { id: 'unifiedTransform', label: 'Unified Transform', base: 'move', icon: Move, shortcut: 'Shift+T', hint: 'Use the transform handles to move, scale and rotate the active layer.' },
  { id: 'handleTransform', label: 'Handle Transform', base: 'move', icon: Scaling, shortcut: 'Shift+L', hint: 'Drag handles to scale, rotate or move the active layer.' },
  { id: 'warpTransform', label: 'Warp Transform', icon: Waves, shortcut: 'W', hint: 'Drag on the canvas to push pixels like a liquify warp.' },
  { id: 'perspectiveClone', label: 'Perspective Clone', base: 'cloneStamp', icon: Stamp, shortcut: 'C', hint: 'Alt-click a source, then paint to clone (orthogonal clone).' },
  { id: 'blurSharpen', label: 'Blur/Sharpen', base: 'blurTool', icon: Droplets, shortcut: 'Shift+U', hint: 'Paint to blur; select Sharpen in options to sharpen.' },
  { id: 'dodgeBurn', label: 'Dodge/Burn', base: 'dodge', icon: Sun, shortcut: 'Shift+D', hint: 'Paint to dodge; select Burn in options.' },
  { id: 'pathsGimp', label: 'Paths', base: 'pen', icon: PenTool, shortcut: 'B', hint: 'Click to add path anchors. Click the first anchor or press Enter to finish.' },
  { id: 'colorPickerGimp', label: 'Color Picker', base: 'eyedropper', icon: Pipette, shortcut: 'O', hint: 'Click to pick a foreground color.' },
  { id: 'bucketGimp', label: 'Bucket Fill', base: 'paintBucket', icon: PaintBucket, shortcut: 'Shift+B', hint: 'Click to fill a region with FG color, BG color or pattern.' },
];

export const TOOL_BY_ID: Record<string, ToolDef> = Object.fromEntries(TOOLS.map((t) => [t.id, t]));
export const baseToolId = (id: string) => TOOL_BY_ID[id]?.base || id;

// Photoshop vertical toolbar groups, exact order from the brief.
export const PS_TOOL_GROUPS: { label: string; tools: string[] }[] = [
  { label: 'Move and Artboard', tools: ['move', 'artboard'] },
  { label: 'Rectangular and Elliptical Marquee', tools: ['marqueeRect', 'marqueeEllipse'] },
  { label: 'Lasso, Polygonal Lasso and Magnetic Lasso', tools: ['lasso', 'lassoPolygon', 'lassoMagnetic'] },
  { label: 'Object Selection, Quick Selection and Magic Wand', tools: ['objectSelect', 'quickSelect', 'magicWand'] },
  { label: 'Crop, Perspective Crop and Slice', tools: ['crop', 'perspectiveCrop', 'slice'] },
  { label: 'Eyedropper, Color Sampler and Ruler', tools: ['eyedropper', 'colorSampler', 'rulerTool'] },
  { label: 'Spot Healing, Healing Brush, Patch and Red Eye', tools: ['spotHeal', 'healBrush', 'patch', 'redEye'] },
  { label: 'Brush, Pencil, Color Replacement and Mixer Brush', tools: ['brush', 'pencil', 'colorReplace', 'mixerBrush'] },
  { label: 'Clone Stamp and Pattern Stamp', tools: ['cloneStamp', 'patternStamp'] },
  { label: 'History Brush', tools: ['historyBrush'] },
  { label: 'Eraser and Background Eraser', tools: ['eraser', 'bgEraser'] },
  { label: 'Gradient and Paint Bucket', tools: ['gradient', 'paintBucket'] },
  { label: 'Blur, Sharpen and Smudge', tools: ['blurTool', 'sharpenTool', 'smudgeTool'] },
  { label: 'Dodge, Burn and Sponge', tools: ['dodge', 'burn', 'sponge'] },
  { label: 'Pen and Freeform Pen', tools: ['pen', 'freeformPen'] },
  { label: 'Path Selection and Direct Selection', tools: ['pathSelect', 'directSelect'] },
  { label: 'Rectangle, Rounded Rectangle, Ellipse, Polygon, Line and Custom Shape', tools: ['shapeRect', 'shapeRoundRect', 'shapeEllipse', 'shapePolygon', 'shapeLine', 'customShape'] },
  { label: 'Horizontal Type and Vertical Type', tools: ['typeHorizontal', 'typeVertical'] },
  { label: 'Hand', tools: ['hand'] },
  { label: 'Rotate View', tools: ['rotateView'] },
  { label: 'Zoom', tools: ['zoom'] },
];

// GIMP compact toolbox sections, matching the brief's order.
export const GIMP_TOOL_SECTIONS: { label: string; tools: string[]; cols: number }[] = [
  { label: 'Selection', cols: 4, tools: ['marqueeRect', 'marqueeEllipse', 'lasso', 'foregroundSelect', 'fuzzySelect', 'selectByColor', 'scissorsSelect'] },
  { label: 'Paint', cols: 4, tools: ['brush', 'pencil', 'airbrush', 'ink', 'myPaintBrush', 'eraser', 'cloneStamp', 'healBrush', 'perspectiveClone', 'blurSharpen', 'smudgeTool', 'dodgeBurn'] },
  { label: 'Transform', cols: 4, tools: ['move', 'alignTool', 'crop', 'rotateTool', 'scaleTool', 'shearTool', 'perspectiveTool', 'flipTool', 'unifiedTransform', 'handleTransform', 'warpTransform'] },
  { label: 'Other', cols: 4, tools: ['pathsGimp', 'colorPickerGimp', 'zoom', 'rulerTool', 'typeHorizontal', 'bucketGimp', 'gradient'] },
];

export type PanelId =
  | 'color' | 'swatches' | 'adjustments' | 'properties' | 'layers' | 'channels' | 'paths' | 'history' | 'navigator'
  | 'brushes' | 'brushSettings' | 'character' | 'paragraph' | 'info' | 'gradients' | 'patterns' | 'toolOptions' | 'fonts';

export type PanelDef = { id: PanelId; label: string; gimpLabel?: string; icon: LucideIcon };
export const PANEL_DEFS: PanelDef[] = [
  { id: 'color', label: 'Color', icon: Palette },
  { id: 'swatches', label: 'Swatches', gimpLabel: 'Color Palette', icon: SwatchBook },
  { id: 'adjustments', label: 'Adjustments', icon: SlidersHorizontal },
  { id: 'properties', label: 'Properties', icon: Info },
  { id: 'layers', label: 'Layers', icon: Layers },
  { id: 'channels', label: 'Channels', icon: Component },
  { id: 'paths', label: 'Paths', icon: PenTool },
  { id: 'history', label: 'History', gimpLabel: 'Undo History', icon: History },
  { id: 'navigator', label: 'Navigator', gimpLabel: 'Navigation', icon: Navigation },
  { id: 'brushes', label: 'Brushes', icon: Brush },
  { id: 'brushSettings', label: 'Brush Settings', icon: SlidersHorizontal },
  { id: 'character', label: 'Character', icon: Type },
  { id: 'paragraph', label: 'Paragraph', icon: Pilcrow },
  { id: 'info', label: 'Info', icon: Info },
  { id: 'gradients', label: 'Gradients', icon: Aperture },
  { id: 'patterns', label: 'Patterns', icon: LayoutGrid },
  { id: 'toolOptions', label: 'Tool Options', icon: SlidersHorizontal },
  { id: 'fonts', label: 'Fonts', icon: BookOpen },
];
export const PANEL_BY_ID: Record<string, PanelDef> = Object.fromEntries(PANEL_DEFS.map((p) => [p.id, p]));

export type DockState = {
  id: string;
  tabs: PanelId[];
  active: PanelId;
  collapsed?: boolean;
  height?: number; // px for stacked docks; undefined = flex
  floating?: { x: number; y: number; w: number; h: number } | null;
};
export type WorkspaceLayout = {
  rightWidth: number;
  leftWidth: number;
  docks: DockState[];
  hidden: PanelId[];
  toolOptionsCollapsed?: boolean;
  multiWindow?: boolean;
};
export type Layouts = Record<WorkspaceId, WorkspaceLayout>;

export const defaultLayouts = (): Layouts => ({
  photoshop: {
    rightWidth: 296,
    leftWidth: 46,
    hidden: [],
    docks: [
      { id: 'ps-top', tabs: ['color', 'swatches', 'adjustments'], active: 'color', height: 206 },
      { id: 'ps-mid', tabs: ['layers', 'channels', 'paths'], active: 'layers' },
      { id: 'ps-bottom', tabs: ['properties', 'history', 'navigator', 'brushes', 'brushSettings', 'character', 'paragraph', 'info', 'gradients', 'patterns'], active: 'properties', height: 242 },
    ],
  },
  gimp: {
    rightWidth: 286,
    leftWidth: 196,
    hidden: [],
    toolOptionsCollapsed: false,
    multiWindow: false,
    docks: [
      { id: 'gimp-upper', tabs: ['layers', 'channels', 'paths'], active: 'layers' },
      { id: 'gimp-lower', tabs: ['brushes', 'patterns', 'gradients'], active: 'brushes', height: 212 },
    ],
  },
});

// ---------- Creative presets used by panels and tools ----------
export type PatternDef = { id: string; label: string };
export const PATTERNS: PatternDef[] = [
  { id: 'stripes-diagonal', label: 'Diagonal Stripes' },
  { id: 'stripes-horizontal', label: 'Horizontal Stripes' },
  { id: 'dots', label: 'Polka Dots' },
  { id: 'checker', label: 'Checkerboard' },
  { id: 'grid', label: 'Grid Lines' },
  { id: 'waves', label: 'Waves' },
  { id: 'bricks', label: 'Bricks' },
  { id: 'triangles', label: 'Triangles' },
  { id: 'chevron', label: 'Chevron' },
  { id: 'noise', label: 'Fine Noise' },
];

export function makePatternCanvas(id: string, fg: string, bg: string, size = 256): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg; ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = fg; ctx.strokeStyle = fg;
  const s = size;
  if (id === 'stripes-diagonal') {
    ctx.lineWidth = s * 0.09;
    for (let i = -s; i < s * 2; i += s * 0.22) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + s, s); ctx.stroke(); }
  } else if (id === 'stripes-horizontal') {
    for (let y = 0; y < s; y += s * 0.16) ctx.fillRect(0, y, s, s * 0.08);
  } else if (id === 'dots') {
    const step = s / 4;
    for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) {
      ctx.beginPath(); ctx.arc(x * step + ((y % 2) * step) / 2, y * step, s * 0.055, 0, Math.PI * 2); ctx.fill();
    }
  } else if (id === 'checker') {
    const n = 8, cs = s / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if ((x + y) % 2 === 0) ctx.fillRect(x * cs, y * cs, cs, cs);
  } else if (id === 'grid') {
    ctx.lineWidth = Math.max(1, s * 0.025);
    for (let k = 0; k <= 4; k++) {
      const p = (k / 4) * s;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(s, p); ctx.stroke();
    }
  } else if (id === 'waves') {
    ctx.lineWidth = s * 0.045;
    for (let row = 0; row < 6; row++) {
      ctx.beginPath();
      for (let x = 0; x <= s; x += 4) { const y = row * (s / 5) + Math.sin((x / s) * Math.PI * 4) * (s * 0.05); if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke();
    }
  } else if (id === 'bricks') {
    const bh = s / 6, bw = s / 3;
    for (let row = 0; row < 6; row++) {
      const y = row * bh, off = row % 2 ? -bw / 2 : 0;
      ctx.strokeRect(off, y, bw, bh); ctx.strokeRect(off + bw, y, bw, bh); ctx.strokeRect(off + bw * 2, y, bw, bh);
    }
  } else if (id === 'triangles') {
    const n = 4, ts = s / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const px = x * ts, py = y * ts;
      ctx.beginPath(); ctx.moveTo(px + ts / 2, py); ctx.lineTo(px + ts, py + ts); ctx.lineTo(px, py + ts); ctx.closePath();
      ctx.fill();
    }
  } else if (id === 'chevron') {
    ctx.lineWidth = s * 0.06;
    for (let row = 0; row < 6; row++) {
      const y = row * (s / 5);
      ctx.beginPath(); ctx.moveTo(0, y + s * 0.1); ctx.lineTo(s / 2, y); ctx.lineTo(s, y + s * 0.1); ctx.stroke();
    }
  } else {
    for (let i = 0; i < 2600; i++) {
      const x = (Math.sin(i * 12.9898) * 43758.5453) % 1, y = (Math.sin(i * 78.233) * 12543.123) % 1;
      const v = Math.abs(Math.sin(i * 3.17));
      ctx.globalAlpha = 0.35 + v * 0.5;
      ctx.fillStyle = v > 0.5 ? fg : '#ffffff';
      ctx.fillRect(Math.abs(x) * s, Math.abs(y) * s, 2 + v * 2, 2 + v * 2);
    }
  }
  return c;
}

export type GradientStop = { offset: number; color: string };
export type GradientDef = { id: string; label: string; stops: GradientStop[] };
export const GRADIENTS: GradientDef[] = [
  { id: 'black-white', label: 'Black to White', stops: [{ offset: 0, color: '#000000' }, { offset: 1, color: '#ffffff' }] },
  { id: 'sunset', label: 'Sunset', stops: [{ offset: 0, color: '#ff3d6e' }, { offset: 0.5, color: '#ff9a3d' }, { offset: 1, color: '#ffe66d' }] },
  { id: 'ocean', label: 'Ocean', stops: [{ offset: 0, color: '#03203c' }, { offset: 0.55, color: '#1b6ca8' }, { offset: 1, color: '#7ce8e6' }] },
  { id: 'fire', label: 'Fire', stops: [{ offset: 0, color: '#210000' }, { offset: 0.45, color: '#e62117' }, { offset: 1, color: '#ffd23f' }] },
  { id: 'neon', label: 'Neon', stops: [{ offset: 0, color: '#ff00cc' }, { offset: 0.5, color: '#6f00ff' }, { offset: 1, color: '#00f0ff' }] },
  { id: 'forest', label: 'Forest', stops: [{ offset: 0, color: '#0c2a1a' }, { offset: 0.6, color: '#2e7d32' }, { offset: 1, color: '#c5e86c' }] },
  { id: 'pastel', label: 'Pastel', stops: [{ offset: 0, color: '#ffc6e5' }, { offset: 0.5, color: '#c1e1ff' }, { offset: 1, color: '#d9ffd6' }] },
  { id: 'gold', label: 'Gold', stops: [{ offset: 0, color: '#3d2b00' }, { offset: 0.45, color: '#ffcc33' }, { offset: 0.65, color: '#fff1a8' }, { offset: 1, color: '#8a5a00' }] },
];
export function gradientCss(stops: GradientStop[], angle = 135): string {
  return `linear-gradient(${angle}deg, ${stops.map((s) => `${s.color} ${Math.round(s.offset * 100)}%`).join(', ')})`;
}

export type BrushPreset = { id: string; label: string; tip: 'round' | 'soft' | 'calligraphy' | 'splatter' | 'chalk'; hardness: number; flow: number; spacing: number; angle?: number; roundness?: number };
export const BRUSH_PRESETS: BrushPreset[] = [
  { id: 'soft-round', label: 'Soft Round', tip: 'soft', hardness: 0, flow: 100, spacing: 15 },
  { id: 'hard-round', label: 'Hard Round', tip: 'round', hardness: 100, flow: 100, spacing: 12 },
  { id: 'ink', label: 'Ink', tip: 'round', hardness: 100, flow: 100, spacing: 8 },
  { id: 'airbrush', label: 'Airbrush', tip: 'soft', hardness: 0, flow: 25, spacing: 10 },
  { id: 'calligraphy', label: 'Calligraphy', tip: 'calligraphy', hardness: 100, flow: 100, spacing: 8, angle: -35, roundness: 28 },
  { id: 'charcoal', label: 'Charcoal', tip: 'chalk', hardness: 35, flow: 75, spacing: 12 },
  { id: 'chalk', label: 'Chalk', tip: 'chalk', hardness: 55, flow: 80, spacing: 16 },
  { id: 'splatter', label: 'Splatter', tip: 'splatter', hardness: 85, flow: 100, spacing: 45 },
];
export const BRUSH_BY_ID: Record<string, BrushPreset> = Object.fromEntries(BRUSH_PRESETS.map((b) => [b.id, b]));

export const SWATCHES_DEFAULT = [
  '#000000', '#3d3d3d', '#7a7a7a', '#b5b5b5', '#ffffff', '#ff2333', '#ff7a1a', '#ffd23f', '#b6ff3b', '#1fd66b',
  '#00c2a8', '#00b3ff', '#2f6bff', '#6a3dff', '#b23dff', '#ff3db8', '#ff8fa3', '#7a4b2a', '#c89b6d', '#f1e3c8',
  '#0d1b2a', '#1b263b', '#415a77', '#778da9', '#e0e1dd', '#2d1e2f', '#5e2b4d', '#9c4f6c', '#e8a598', '#3c2a1e',
];

export const SHAPE_TOOL_MAP: Record<string, string> = {
  shapeRect: 'rect', shapeRoundRect: 'roundRect', shapeEllipse: 'ellipse', shapePolygon: 'polygon', shapeLine: 'line', customShape: 'star',
};

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 3200;
