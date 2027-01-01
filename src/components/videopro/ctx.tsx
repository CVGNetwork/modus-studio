import { createContext, useContext, type ReactNode } from 'react';
import type { Asset } from '../../lib/types';
import type { EffectDef } from '../../lib/videoPro/catalog';
import type { PluginCatalog } from '../../lib/videoPro/plugins';
import type { ExportSettings, HistoryEntry, VpProject, WorkspaceId } from '../../lib/videoPro/types';

export type FloatRect = { x: number; y: number; w: number; h: number };
export type WsLayout = { floats: Record<string, FloatRect>; closed: string[]; collapsed: Record<string, boolean>; heights: Record<string, number> };
export const emptyLayout = (): WsLayout => ({ floats: {}, closed: [], collapsed: {}, heights: {} });

export const WORKSPACE_PANELS: Record<WorkspaceId, { id: string; title: string }[]> = {
  premiere: [
    { id: 'media', title: 'Project & Media' }, { id: 'preview', title: 'Program Monitor' }, { id: 'source', title: 'Source Monitor' }, { id: 'timeline', title: 'Timeline' },
    { id: 'effectControls', title: 'Effect Controls' }, { id: 'effects', title: 'Effects & Transitions' }, { id: 'color', title: 'Color Grading' }, { id: 'scopes', title: 'Scopes' },
    { id: 'audioMixer', title: 'Audio Track Mixer' }, { id: 'text', title: 'Essential Graphics & Titles' }, { id: 'ai', title: 'MODUS AI Tools' }, { id: 'metadata', title: 'Metadata' }, { id: 'history', title: 'History' },
  ],
  aftereffects: [
    { id: 'aePreview', title: 'Composition' }, { id: 'aeProject', title: 'Project' }, { id: 'layers', title: 'Layers' }, { id: 'aeTimeline', title: 'Layer Timeline' },
    { id: 'effectControls', title: 'Effect Controls' }, { id: 'aeGraph', title: 'Graph Editor' }, { id: 'aeKeyframes', title: 'Keyframe Editor' }, { id: 'aeTools', title: 'Shape & Text Tools' },
    { id: 'aeMotion', title: 'VFX, Masks & Parenting' }, { id: 'ai', title: 'AI & Tracking' }, { id: 'history', title: 'History' },
  ],
  mediaencoder: [
    { id: 'queue', title: 'Queue' }, { id: 'encodeSettings', title: 'Preset Browser & Encoding Settings' }, { id: 'encodeSource', title: 'Source & Output Preview' }, { id: 'encodePresets', title: 'Custom Presets' }, { id: 'encodeWatch', title: 'Watched Jobs & System' },
  ],
  audition: [
    { id: 'auditionTracks', title: 'Multitrack Editor' }, { id: 'waveform', title: 'Waveform Editor' }, { id: 'spectral', title: 'Spectral Frequency Display' }, { id: 'audioMixer', title: 'Mixer' },
    { id: 'audioFx', title: 'Effects Rack' }, { id: 'audioLevels', title: 'Loudness & Mastering' }, { id: 'voiceover', title: 'Voiceover Recorder' }, { id: 'ai', title: 'AI Audio Tools' },
  ],
  character: [
    { id: 'puppet', title: 'Puppet Stage' }, { id: 'rig', title: 'Rig & Appearance' }, { id: 'triggers', title: 'Triggers & Lip Sync' }, { id: 'takes', title: 'Takes & Presets' }, { id: 'charAssets', title: 'Audio & Character Media' },
  ],
  animate: [
    { id: 'anStage', title: 'Stage' }, { id: 'flipbook', title: 'Flipbook & Onion Skin' }, { id: 'anLayers', title: 'Timeline & Tweening' }, { id: 'symbols', title: 'Symbol Library' }, { id: 'anVector', title: 'Vector Tools' }, { id: 'anExport', title: 'Animate Export' },
  ],
  plugins: [{ id: 'pluginManager', title: 'Plugin Manager' }],
};

export type VpContextValue = {
  project: VpProject; apply: (fn: (p: VpProject) => VpProject, label?: string) => void; replaceProject: (p: VpProject, label?: string) => void;
  undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean; history: HistoryEntry[];
  playhead: number; setPlayhead: (t: number) => void; playing: boolean; setPlaying: (v: boolean) => void; togglePlay: () => void; duration: number; fps: number;
  selectedId: string | null; selectedIds: string[]; select: (id: string | null, additive?: boolean) => void; selectMany: (ids: string[]) => void;
  workspace: WorkspaceId; setWorkspace: (w: WorkspaceId) => void;
  defs: EffectDef[]; defsMap: Map<string, EffectDef>; catalog: PluginCatalog | null; refreshPlugins: (force?: boolean) => Promise<void>;
  libraryAssets: Asset[]; refreshLibrary: () => Promise<void>;
  layout: WsLayout; setLayout: (updater: (l: WsLayout) => WsLayout) => void; resetLayout: () => void;
  panelOpen: (id: string) => boolean; openPanel: (id: string) => void; closePanel: (id: string) => void; detachPanel: (id: string) => void; dockPanel: (id: string) => void; toggleCollapse: (id: string) => void; setFloat: (id: string, rect: FloatRect) => void; setPanelHeight: (id: string, h: number) => void;
  zoom: number; setZoom: (z: number) => void; snapping: boolean; setSnapping: (v: boolean) => void;
  exportDraft: Partial<ExportSettings> | null; setExportDraft: (v: Partial<ExportSettings> | null) => void; goEncode: (draft?: Partial<ExportSettings> | null) => void;
  toast: { success: (m: string) => void; error: (m: string) => void; info: (m: string) => void };
  fullscreen: boolean; setFullscreen: (v: boolean) => void;
  gradeBypass: boolean; setGradeBypass: (v: boolean) => void;
  openPluginManager: () => void;
  previewSource: { assetId: string; name: string; url: string; duration: number } | null; setPreviewSource: (v: { assetId: string; name: string; url: string; duration: number } | null) => void;
  bakedDefsFor: (id: string) => EffectDef[];
};

export const VpContext = createContext<VpContextValue | null>(null);
export function useVp(): VpContextValue {
  const ctx = useContext(VpContext);
  if (!ctx) throw new Error('useVp must be used inside Video Studio Pro.');
  return ctx;
}
export function PanelShell({ children }: { children: ReactNode }) { return <>{children}</>; }
