// Per-module workspace frame layouts. Stored in this browser, keyed by module path.
export type FramePanelId = 'tools' | 'inspector' | 'tasks';
export type FrameDock = 'left' | 'right' | 'bottom' | 'floating' | 'hidden';
export type FramePresetId = 'professional' | 'compact' | 'beginner' | 'advanced' | 'dual';

export type FrameLayout = {
  preset: FramePresetId | 'custom';
  dock: Record<FramePanelId, FrameDock>;
  order: FramePanelId[];
  leftWidth: number;
  rightWidth: number;
  bottomHeight: number;
  floatPos: Partial<Record<FramePanelId, { x: number; y: number }>>;
};

export type WorkspacePreset = {
  id: FramePresetId;
  name: string;
  desc: string;
  layout: FrameLayout;
};

const KEY = 'modus.workspace.layouts.v1';
export const FRAME_PANEL_IDS: FramePanelId[] = ['tools', 'inspector', 'tasks'];
export const FRAME_PANEL_LABEL: Record<FramePanelId, string> = {
  tools: 'Module tools',
  inspector: 'Inspector',
  tasks: 'Task panel',
};

export const WORKSPACE_PRESETS: WorkspacePreset[] = [
  {
    id: 'professional',
    name: 'Professional',
    desc: 'Tools left, inspector right and a compact task panel at the bottom.',
    layout: {
      preset: 'professional',
      dock: { tools: 'left', inspector: 'right', tasks: 'bottom' },
      order: ['tools', 'inspector', 'tasks'],
      leftWidth: 212, rightWidth: 276, bottomHeight: 148, floatPos: {},
    },
  },
  {
    id: 'compact',
    name: 'Compact',
    desc: 'Narrower rails for smaller displays and more canvas space.',
    layout: {
      preset: 'compact',
      dock: { tools: 'left', inspector: 'right', tasks: 'bottom' },
      order: ['tools', 'inspector', 'tasks'],
      leftWidth: 172, rightWidth: 232, bottomHeight: 104, floatPos: {},
    },
  },
  {
    id: 'beginner',
    name: 'Beginner',
    desc: 'One clear tools rail and the main workspace; the inspector is hidden.',
    layout: {
      preset: 'beginner',
      dock: { tools: 'left', inspector: 'hidden', tasks: 'bottom' },
      order: ['tools', 'inspector', 'tasks'],
      leftWidth: 196, rightWidth: 250, bottomHeight: 124, floatPos: {},
    },
  },
  {
    id: 'advanced',
    name: 'Advanced',
    desc: 'All panels open with a taller task panel for queue monitoring.',
    layout: {
      preset: 'advanced',
      dock: { tools: 'left', inspector: 'right', tasks: 'bottom' },
      order: ['tasks', 'tools', 'inspector'],
      leftWidth: 220, rightWidth: 300, bottomHeight: 196, floatPos: {},
    },
  },
  {
    id: 'dual',
    name: 'Dual monitor',
    desc: 'The inspector floats so you can move it to a second display.',
    layout: {
      preset: 'dual',
      dock: { tools: 'left', inspector: 'floating', tasks: 'bottom' },
      order: ['tools', 'inspector', 'tasks'],
      leftWidth: 204, rightWidth: 276, bottomHeight: 132,
      floatPos: { inspector: { x: 0, y: 0 } },
    },
  },
];

export function getPreset(id: FramePresetId): WorkspacePreset {
  return WORKSPACE_PRESETS.find((p) => p.id === id) || WORKSPACE_PRESETS[0];
}

export function defaultLayout(moduleId: string): FrameLayout {
  // The full pro studios already have their own production chrome; the frame still
  // gives them a compact starting layout.
  if (moduleId === '/music-pro' || moduleId === '/video-pro' || moduleId === '/image-pro' || moduleId === '/broadcast') {
    return { ...getPreset('compact').layout, dock: { ...getPreset('compact').layout.dock }, floatPos: {} };
  }
  return cloneLayout(getPreset('professional').layout);
}

function cloneLayout(layout: FrameLayout): FrameLayout {
  return {
    ...layout,
    dock: { ...layout.dock },
    order: [...layout.order],
    floatPos: JSON.parse(JSON.stringify(layout.floatPos || {})),
  };
}

function validDock(value: unknown): value is FrameDock {
  return value === 'left' || value === 'right' || value === 'bottom' || value === 'floating' || value === 'hidden';
}

function validPreset(value: unknown): value is FrameLayout['preset'] {
  return value === 'custom' || WORKSPACE_PRESETS.some((p) => p.id === value);
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, Math.round(v)));
}

export function normalizeLayout(raw: any, moduleId = '/'): FrameLayout {
  const base = defaultLayout(moduleId);
  if (!raw || typeof raw !== 'object') return base;
  const dock = { ...base.dock };
  for (const id of FRAME_PANEL_IDS) {
    if (validDock(raw.dock?.[id])) dock[id] = raw.dock[id];
  }
  const order = FRAME_PANEL_IDS.filter((id) => Array.isArray(raw.order) && raw.order.includes(id));
  for (const id of FRAME_PANEL_IDS) if (!order.includes(id)) order.push(id);
  const floatPos: FrameLayout['floatPos'] = {};
  for (const id of FRAME_PANEL_IDS) {
    const pos = raw.floatPos?.[id];
    if (pos && Number.isFinite(Number(pos.x)) && Number.isFinite(Number(pos.y))) {
      floatPos[id] = { x: Math.round(Number(pos.x)), y: Math.round(Number(pos.y)) };
    }
  }
  return {
    preset: validPreset(raw.preset) ? raw.preset : 'custom',
    dock,
    order,
    leftWidth: clamp(raw.leftWidth, 150, 420, base.leftWidth),
    rightWidth: clamp(raw.rightWidth, 190, 480, base.rightWidth),
    bottomHeight: clamp(raw.bottomHeight, 72, 420, base.bottomHeight),
    floatPos,
  };
}

type Store = {
  active: Record<string, FrameLayout>;
  saved: Record<string, Record<string, FrameLayout>>;
};

function emptyStore(): Store {
  return { active: {}, saved: {} };
}

function loadStore(): Store {
  if (typeof window === 'undefined') return emptyStore();
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || 'null');
    const store = emptyStore();
    if (raw?.active && typeof raw.active === 'object') {
      for (const [id, layout] of Object.entries(raw.active)) store.active[id] = normalizeLayout(layout, id);
    }
    if (raw?.saved && typeof raw.saved === 'object') {
      for (const [id, layouts] of Object.entries(raw.saved)) {
        if (!layouts || typeof layouts !== 'object') continue;
        store.saved[id] = {};
        for (const [name, layout] of Object.entries(layouts as Record<string, any>)) {
          if (typeof name === 'string' && name.trim()) store.saved[id][name] = normalizeLayout(layout, id);
        }
      }
    }
    return store;
  } catch {
    return emptyStore();
  }
}

function saveStore(store: Store) {
  try { window.localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* storage can be blocked */ }
}

export function loadModuleLayout(moduleId: string): FrameLayout {
  const store = loadStore();
  const existing = store.active[moduleId];
  return existing ? normalizeLayout(existing, moduleId) : defaultLayout(moduleId);
}

export function saveModuleLayout(moduleId: string, layout: FrameLayout) {
  const store = loadStore();
  store.active[moduleId] = normalizeLayout(layout, moduleId);
  saveStore(store);
}

export function listNamedLayouts(moduleId: string): { name: string; layout: FrameLayout }[] {
  const store = loadStore();
  const layouts = store.saved[moduleId] || {};
  return Object.keys(layouts).sort((a, b) => a.localeCompare(b)).map((name) => ({ name, layout: normalizeLayout(layouts[name], moduleId) }));
}

export function saveNamedLayout(moduleId: string, name: string, layout: FrameLayout): boolean {
  const clean = name.trim().slice(0, 48);
  if (!clean) return false;
  const store = loadStore();
  if (!store.saved[moduleId]) store.saved[moduleId] = {};
  store.saved[moduleId][clean] = normalizeLayout(layout, moduleId);
  saveStore(store);
  return true;
}

export function deleteNamedLayout(moduleId: string, name: string) {
  const store = loadStore();
  if (!store.saved[moduleId]) return;
  delete store.saved[moduleId][name];
  if (!Object.keys(store.saved[moduleId]).length) delete store.saved[moduleId];
  saveStore(store);
}

export function exportLayoutBundle(moduleId: string): string {
  const store = loadStore();
  return JSON.stringify({
    format: 'modus-workspace-layouts',
    version: 1,
    module: moduleId,
    active: loadModuleLayout(moduleId),
    saved: store.saved[moduleId] || {},
  }, null, 2);
}

export function importLayoutBundle(moduleId: string, raw: string): { ok: true; active?: FrameLayout; savedCount: number } | { ok: false; error: string } {
  let data: any;
  try { data = JSON.parse(raw); } catch { return { ok: false, error: 'That file is not valid JSON.' }; }
  if (!data || typeof data !== 'object' || data.format !== 'modus-workspace-layouts') {
    return { ok: false, error: 'This is not a MODUS workspace layout export.' };
  }
  const store = loadStore();
  let savedCount = 0;
  if (data.saved && typeof data.saved === 'object') {
    if (!store.saved[moduleId]) store.saved[moduleId] = {};
    for (const [name, layout] of Object.entries(data.saved as Record<string, any>)) {
      const clean = String(name).trim().slice(0, 48);
      if (!clean) continue;
      store.saved[moduleId][clean] = normalizeLayout(layout, moduleId);
      savedCount++;
    }
  }
  let active: FrameLayout | undefined;
  if (data.active && typeof data.active === 'object') {
    active = normalizeLayout(data.active, moduleId);
    store.active[moduleId] = active;
  }
  saveStore(store);
  return { ok: true, active, savedCount };
}

export function cloneFrameLayout(layout: FrameLayout): FrameLayout {
  return cloneLayout(layout);
}
