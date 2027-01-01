// Dual interface preferences and workspace layouts for MODUS Broadcast Studio.
// OBS Studio Mode and Streamlabs Mode share one streaming config; this file only
// stores how each interface is arranged. Nothing here touches scenes, sources,
// stream keys or output settings.

export type StreamingMode = 'obs' | 'streamlabs';

export type StudioPanelId =
  | 'scenes' | 'sources' | 'filters' | 'mixer' | 'controls' | 'props'
  | 'multistream' | 'widgets' | 'stats' | 'output' | 'history';

export const STUDIO_PANELS: { id: StudioPanelId; label: string }[] = [
  { id: 'scenes', label: 'Scenes' },
  { id: 'sources', label: 'Sources' },
  { id: 'mixer', label: 'Audio Mixer' },
  { id: 'controls', label: 'Controls' },
  { id: 'props', label: 'Source Properties' },
  { id: 'filters', label: 'Filters' },
  { id: 'widgets', label: 'Widgets & Alerts' },
  { id: 'stats', label: 'Stats' },
  { id: 'multistream', label: 'Multistream' },
  { id: 'output', label: 'Output Settings' },
  { id: 'history', label: 'Recent Sessions' },
];

export type DockZone = 'left' | 'right' | 'bottom';
export const DOCK_ZONES: { id: DockZone; label: string }[] = [
  { id: 'left', label: 'Left side' },
  { id: 'right', label: 'Right side' },
  { id: 'bottom', label: 'Bottom toolbar' },
];

export type CreatorTab = 'dashboard' | 'activity' | 'alerts' | 'chat' | 'health';
export const CREATOR_TABS: { id: CreatorTab; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'activity', label: 'Activity' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'chat', label: 'Chat' },
  { id: 'health', label: 'Health' },
];

export type FloatingRect = { x: number; y: number; w: number; h: number };

export type StudioModeLayout = {
  hidden: StudioPanelId[];
  floating: StudioPanelId[];
  dockOrder: StudioPanelId[];
  /** Where each panel sits in the fixed app frame. Hidden and floating panels keep their zone as the dock target. */
  zones: Record<StudioPanelId, DockZone>;
  /** Panel shown in the bottom toolbar dock. */
  bottomActive: StudioPanelId;
  floatingPos: Partial<Record<StudioPanelId, FloatingRect>>;
  previewPct: number;
  dockHeight: number;
  rightWidth: number;
  railCollapsed: boolean;
  rightCollapsed: boolean;
  creatorTab: CreatorTab;
  accent: string;
  chatBot: boolean;
  blockedChatUsers: string[];
};

export type SavedStudioLayout = {
  id: string;
  name: string;
  mode: StreamingMode;
  layout: StudioModeLayout;
  savedAt: number;
};

export type StudioUiState = {
  version: 1;
  mode: StreamingMode;
  modeShortcut: string;
  layouts: Record<StreamingMode, StudioModeLayout>;
  savedLayouts: SavedStudioLayout[];
};

const STORAGE_KEY = 'modus.streaming.ui.v1';
const PANEL_IDS = STUDIO_PANELS.map((p) => p.id);
const OBS_ORDER: StudioPanelId[] = ['scenes', 'sources', 'mixer', 'controls', 'props', 'filters', 'widgets', 'stats', 'multistream', 'output', 'history'];
const SL_ORDER: StudioPanelId[] = ['scenes', 'sources', 'mixer', 'props', 'filters', 'controls', 'widgets', 'stats', 'multistream', 'output', 'history'];
const OBS_ZONES: Record<StudioPanelId, DockZone> = {
  scenes: 'left', sources: 'left', filters: 'left',
  controls: 'right', props: 'right', output: 'right', history: 'right',
  mixer: 'bottom', widgets: 'bottom', multistream: 'bottom', stats: 'bottom',
};
const SL_ZONES: Record<StudioPanelId, DockZone> = {
  scenes: 'left', sources: 'left', filters: 'left',
  props: 'right', controls: 'right', output: 'right', history: 'right',
  mixer: 'bottom', widgets: 'bottom', multistream: 'bottom', stats: 'bottom',
};

const clampNum = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};

function sanitizePanelList(value: unknown): StudioPanelId[] {
  if (!Array.isArray(value)) return [];
  const out: StudioPanelId[] = [];
  for (const item of value) if (PANEL_IDS.includes(item) && !out.includes(item)) out.push(item);
  return out;
}

function sanitizeOrder(value: unknown): StudioPanelId[] {
  const out = sanitizePanelList(value);
  for (const id of PANEL_IDS) if (!out.includes(id)) out.push(id);
  return out;
}

function sanitizeZones(value: unknown, fallback: Record<StudioPanelId, DockZone>): Record<StudioPanelId, DockZone> {
  const out = { ...fallback };
  if (!value || typeof value !== 'object') return out;
  const raw = value as Record<string, unknown>;
  for (const id of PANEL_IDS) {
    const z = raw[id];
    if (z === 'left' || z === 'right' || z === 'bottom') out[id] = z;
  }
  return out;
}

function sanitizeFloatingPos(value: unknown): Partial<Record<StudioPanelId, FloatingRect>> {
  const out: Partial<Record<StudioPanelId, FloatingRect>> = {};
  if (!value || typeof value !== 'object') return out;
  for (const id of PANEL_IDS) {
    const r = (value as Record<string, unknown>)[id];
    if (!r || typeof r !== 'object') continue;
    const rr = r as Record<string, unknown>;
    out[id] = {
      x: clampNum(rr.x, -400, 4000, 80),
      y: clampNum(rr.y, 0, 3000, 80),
      w: clampNum(rr.w, 280, 1400, 430),
      h: clampNum(rr.h, 160, 1200, 360),
    };
  }
  return out;
}

export function defaultModeLayout(mode: StreamingMode): StudioModeLayout {
  if (mode === 'streamlabs') {
    return {
      hidden: ['controls', 'filters', 'widgets', 'stats', 'multistream', 'output', 'history'],
      floating: [],
      dockOrder: [...SL_ORDER],
      zones: { ...SL_ZONES },
      bottomActive: 'mixer',
      floatingPos: {},
      previewPct: 100,
      dockHeight: 280,
      rightWidth: 340,
      railCollapsed: false,
      rightCollapsed: false,
      creatorTab: 'dashboard',
      accent: '#2fe0b4',
      chatBot: true,
      blockedChatUsers: [],
    };
  }
  return {
    hidden: [],
    floating: [],
    dockOrder: [...OBS_ORDER],
    zones: { ...OBS_ZONES },
    bottomActive: 'mixer',
    floatingPos: {},
    previewPct: 88,
    dockHeight: 300,
    rightWidth: 320,
    railCollapsed: false,
    rightCollapsed: false,
    creatorTab: 'dashboard',
    accent: '#2fe0b4',
    chatBot: true,
    blockedChatUsers: [],
  };
}

export function defaultStudioUi(): StudioUiState {
  return {
    version: 1,
    mode: 'obs',
    modeShortcut: 'shift+i',
    layouts: { obs: defaultModeLayout('obs'), streamlabs: defaultModeLayout('streamlabs') },
    savedLayouts: [],
  };
}

export function sanitizeModeLayout(raw: unknown, mode: StreamingMode): StudioModeLayout {
  const base = defaultModeLayout(mode);
  if (!raw || typeof raw !== 'object') return base;
  const d = raw as Record<string, unknown>;
  const creatorTab = CREATOR_TABS.some((t) => t.id === d.creatorTab) ? d.creatorTab as CreatorTab : base.creatorTab;
  const accent = /^#[0-9a-f]{6}$/i.test(String(d.accent || '')) ? String(d.accent) : base.accent;
  const zones = sanitizeZones(d.zones, base.zones);
  const hidden = sanitizePanelList(d.hidden);
  const floating = sanitizePanelList(d.floating);
  let bottomActive: StudioPanelId = PANEL_IDS.includes(d.bottomActive as StudioPanelId) ? d.bottomActive as StudioPanelId : base.bottomActive;
  if (zones[bottomActive] !== 'bottom') {
    const firstBottom = PANEL_IDS.find((id) => zones[id] === 'bottom' && !hidden.includes(id) && !floating.includes(id))
      || PANEL_IDS.find((id) => zones[id] === 'bottom')
      || bottomActive;
    bottomActive = firstBottom;
  }
  return {
    hidden,
    floating,
    dockOrder: sanitizeOrder(d.dockOrder),
    zones,
    bottomActive,
    floatingPos: sanitizeFloatingPos(d.floatingPos),
    previewPct: clampNum(d.previewPct, 50, 100, base.previewPct),
    dockHeight: clampNum(d.dockHeight, 170, 480, base.dockHeight),
    rightWidth: clampNum(d.rightWidth, 280, 540, base.rightWidth),
    railCollapsed: Boolean(d.railCollapsed),
    rightCollapsed: Boolean(d.rightCollapsed),
    creatorTab: creatorTab as CreatorTab,
    accent,
    chatBot: d.chatBot !== false,
    blockedChatUsers: Array.isArray(d.blockedChatUsers)
      ? d.blockedChatUsers.filter((x): x is string => typeof x === 'string').map((x) => x.trim().slice(0, 24)).filter(Boolean).slice(0, 30)
      : [],
  };
}

function sanitizeSavedLayouts(raw: unknown): SavedStudioLayout[] {
  if (!Array.isArray(raw)) return [];
  const out: SavedStudioLayout[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    if (s.mode !== 'obs' && s.mode !== 'streamlabs') continue;
    const mode: StreamingMode = s.mode;
    out.push({
      id: String(s.id || newId('layout')).slice(0, 40),
      name: String(s.name || 'Workspace layout').slice(0, 48),
      mode,
      layout: sanitizeModeLayout(s.layout, mode),
      savedAt: Number.isFinite(Number(s.savedAt)) ? Number(s.savedAt) : Date.now(),
    });
  }
  return out;
}

export function newId(prefix: string): string {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 10) : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${rand}`;
}

export function loadStudioUi(): StudioUiState {
  const base = defaultStudioUi();
  if (typeof window === 'undefined') return base;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return base;
    const d = data as Record<string, any>;
    const mode: StreamingMode = d.mode === 'streamlabs' ? 'streamlabs' : 'obs';
    const shortcut = typeof d.modeShortcut === 'string' && /^[a-z0-9+]+$/.test(d.modeShortcut) ? d.modeShortcut : base.modeShortcut;
    return {
      version: 1,
      mode,
      modeShortcut: shortcut,
      layouts: {
        obs: sanitizeModeLayout(d.layouts?.obs, 'obs'),
        streamlabs: sanitizeModeLayout(d.layouts?.streamlabs, 'streamlabs'),
      },
      savedLayouts: sanitizeSavedLayouts(d.savedLayouts),
    };
  } catch {
    return base;
  }
}

export function saveStudioUi(ui: StudioUiState) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ui));
  } catch { /* storage can be full or blocked; layout still works this session */ }
}

// ---------- Keyboard shortcut helpers ----------

const MOD_KEYS = ['ctrl', 'alt', 'shift', 'meta'];
const MOD_LABELS: Record<string, string> = { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', meta: 'Meta' };

function normalizeKey(key: string): string {
  const k = String(key || '').toLowerCase();
  if (k === ' ') return 'space';
  if (k === 'escape') return 'escape';
  if (k === '+') return 'plus';
  return k;
}

export function shortcutFromKeyboardEvent(e: { key: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }): string | null {
  const key = normalizeKey(e.key);
  if (!key || key === 'control' || key === 'shift' || key === 'alt' || key === 'meta' || key === 'escape' || key === 'tab') return null;
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('ctrl');
  if (e.altKey) parts.push('alt');
  if (e.shiftKey) parts.push('shift');
  if (e.metaKey) parts.push('meta');
  // Single keys are allowed only for F1–F12 so typing in the studio does not switch modes.
  if (parts.length === 0 && !/^f([1-9]|1[0-2])$/.test(key)) return null;
  return [...parts, key].join('+');
}

export function shortcutLabel(combo: string): string {
  return String(combo || '').split('+').map((part) => {
    if (MOD_LABELS[part]) return MOD_LABELS[part];
    if (part === 'space') return 'Space';
    if (part.length === 1) return part.toUpperCase();
    return part.charAt(0).toUpperCase() + part.slice(1);
  }).join(' + ');
}

export function matchesShortcut(e: { key: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }, combo: string): boolean {
  const parts = String(combo || '').split('+').filter(Boolean);
  if (!parts.length) return false;
  const key = parts[parts.length - 1];
  const mods = parts.slice(0, -1);
  if (normalizeKey(e.key) !== key) return false;
  return MOD_KEYS.every((m) => mods.includes(m) === Boolean((e as any)[`${m}Key`]));
}

// ---------- Workspace layout import / export ----------

export type WorkspaceLayoutsFile = {
  app: 'MODUS Broadcast Studio';
  kind: 'modus-workspace-layouts';
  version: 1;
  exportedAt: string;
  currentLayouts: Record<StreamingMode, StudioModeLayout>;
  savedLayouts: SavedStudioLayout[];
};

export function serializeWorkspaceLayouts(ui: StudioUiState): string {
  const file: WorkspaceLayoutsFile = {
    app: 'MODUS Broadcast Studio',
    kind: 'modus-workspace-layouts',
    version: 1,
    exportedAt: new Date().toISOString(),
    currentLayouts: { obs: ui.layouts.obs, streamlabs: ui.layouts.streamlabs },
    savedLayouts: ui.savedLayouts,
  };
  return JSON.stringify(file, null, 2);
}

export function parseWorkspaceLayoutsFile(text: string): { currentLayouts: Record<StreamingMode, StudioModeLayout>; savedLayouts: SavedStudioLayout[] } | { error: string } {
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object') return { error: 'The file is not a JSON object.' };
    if (data.kind !== 'modus-workspace-layouts' || data.app !== 'MODUS Broadcast Studio') {
      return { error: 'This is not a MODUS workspace layouts file. Export it from Settings → Workspace.' };
    }
    if (Number(data.version) !== 1) return { error: 'This workspace layouts file has an unsupported version.' };
    if (!data.currentLayouts || typeof data.currentLayouts !== 'object') return { error: 'The file has no current layouts.' };
    return {
      currentLayouts: {
        obs: sanitizeModeLayout(data.currentLayouts.obs, 'obs'),
        streamlabs: sanitizeModeLayout(data.currentLayouts.streamlabs, 'streamlabs'),
      },
      savedLayouts: sanitizeSavedLayouts(data.savedLayouts),
    };
  } catch {
    return { error: 'The file is not valid JSON.' };
  }
}
