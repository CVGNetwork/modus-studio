import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, ArrowDown, Maximize2, X, Save, Upload, Download, RotateCcw, ExternalLink, ChevronDown,
  FolderKanban, Cpu, HardDrive, CheckCircle2, XCircle, Clock, Play, SlidersHorizontal, Layers, Activity,
} from 'lucide-react';
import { useToast, useWorkspace } from '../lib/store';
import { useShellData } from '../lib/shellData';
import { api, formatBytes, timeAgo, projectTypeLabel, statusLabel } from '../lib/api';
import { isPopoutWindow, openToolWindow } from '../lib/windows';
import {
  FRAME_PANEL_IDS, FRAME_PANEL_LABEL, WORKSPACE_PRESETS, cloneFrameLayout, defaultLayout, deleteNamedLayout,
  exportLayoutBundle, importLayoutBundle, listNamedLayouts, loadModuleLayout, normalizeLayout, saveModuleLayout,
  saveNamedLayout, type FrameDock, type FrameLayout, type FramePanelId, type FramePresetId,
} from '../lib/workspaceLayout';
import { navByPath, primaryItem, workspaceProfileFor, type WorkspaceProfile } from '../lib/navData';
import { cx } from './ui';

type Slot = 'left' | 'right' | 'bottom';

const DOCK_FALLBACK: Record<FramePanelId, FrameDock> = { tools: 'left', inspector: 'right', tasks: 'bottom' };
const SLOT_IDS: Record<Slot, FramePanelId> = { left: 'tools', right: 'inspector', bottom: 'tasks' };

function panelIcon(id: FramePanelId) {
  if (id === 'tools') return <Layers size={13} />;
  if (id === 'inspector') return <SlidersHorizontal size={13} />;
  return <Activity size={13} />;
}

export default function WorkspaceFrame({ moduleId, children }: { moduleId: string; children: ReactNode }) {
  const profile = workspaceProfileFor(moduleId);
  if (!profile) return <>{children}</>;
  // These studios already include their own full production chrome and layout system.
  if (profile.chrome === 'native') return <div className="wsf-native" data-workspace-module={moduleId}>{children}</div>;
  return <FramedWorkspace moduleId={moduleId} profile={profile}>{children}</FramedWorkspace>;
}

function FramedWorkspace({ moduleId, profile, children }: { moduleId: string; profile: WorkspaceProfile; children: ReactNode }) {
  const toast = useToast();
  const { projects, activeProjectId, setActiveProjectId, system } = useWorkspace();
  const shell = useShellData();
  const [layout, setLayout] = useState<FrameLayout>(() => loadModuleLayout(moduleId));
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const [menu, setMenu] = useState<'layouts' | 'panels' | null>(null);
  const [saved, setSaved] = useState(() => listNamedLayouts(moduleId));
  const [saveName, setSaveName] = useState('');
  const [drag, setDrag] = useState<{ kind: 'left' | 'right' | 'bottom'; startX: number; startY: number; value: number } | null>(null);
  const [floatDrag, setFloatDrag] = useState<{ id: FramePanelId; startX: number; startY: number; x: number; y: number } | null>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inAppWindow = typeof window !== 'undefined' && isPopoutWindow(window.location.search, window.name);

  useEffect(() => {
    const initial = loadModuleLayout(moduleId);
    setLayout(initial);
    layoutRef.current = initial;
    setSaved(listNamedLayouts(moduleId));
    setMenu(null);
  }, [moduleId]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) setMenu(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menu]);

  function commit(next: FrameLayout, persist = true) {
    const normalized = normalizeLayout(next, moduleId);
    layoutRef.current = normalized;
    setLayout(normalized);
    if (persist) saveModuleLayout(moduleId, normalized);
  }

  function update(patch: Partial<FrameLayout>, persist = true) {
    commit({ ...layoutRef.current, ...patch, preset: patch.preset ?? 'custom' }, persist);
  }

  // Panel resizing with pointer events.
  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const cur = layoutRef.current;
      const next = { ...cur, preset: 'custom' as const };
      if (drag.kind === 'left') next.leftWidth = Math.max(150, Math.min(420, Math.round(drag.value + (e.clientX - drag.startX))));
      if (drag.kind === 'right') next.rightWidth = Math.max(190, Math.min(480, Math.round(drag.value - (e.clientX - drag.startX))));
      if (drag.kind === 'bottom') next.bottomHeight = Math.max(72, Math.min(420, Math.round(drag.value - (e.clientY - drag.startY))));
      layoutRef.current = normalizeLayout(next, moduleId);
      setLayout(layoutRef.current);
    };
    const up = () => {
      saveModuleLayout(moduleId, layoutRef.current);
      setDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [drag, moduleId]);

  // Dragging a floating panel.
  useEffect(() => {
    if (!floatDrag) return;
    const move = (e: PointerEvent) => {
      const cur = layoutRef.current;
      const maxX = Math.max(8, window.innerWidth - 260);
      const maxY = Math.max(76, window.innerHeight - 110);
      const x = Math.max(4, Math.min(maxX, floatDrag.x + (e.clientX - floatDrag.startX)));
      const y = Math.max(76, Math.min(maxY, floatDrag.y + (e.clientY - floatDrag.startY)));
      const next = { ...cur, floatPos: { ...cur.floatPos, [floatDrag.id]: { x, y } } };
      layoutRef.current = normalizeLayout(next, moduleId);
      setLayout(layoutRef.current);
    };
    const up = () => {
      saveModuleLayout(moduleId, layoutRef.current);
      setFloatDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [floatDrag, moduleId]);

  function applyPreset(id: FramePresetId) {
    const preset = WORKSPACE_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    commit(cloneFrameLayout(preset.layout));
    setMenu(null);
    if (id === 'dual') toast.info('Dual monitor preset: the inspector floats. Use "Open window" to move the module to a second display.');
    else toast.success(`${preset.name} workspace layout applied to ${profile.label}.`);
  }

  function dockPanel(id: FramePanelId, dock: FrameDock) {
    const cur = layoutRef.current;
    const floatPos = { ...cur.floatPos };
    if (dock === 'floating' && !floatPos[id]) {
      floatPos[id] = { x: Math.max(24, window.innerWidth - 340), y: 140 };
    }
    commit({ ...cur, preset: 'custom', dock: { ...cur.dock, [id]: dock }, floatPos });
    setMenu(null);
  }

  function openWindow() {
    const win = openToolWindow(moduleId);
    if (win) toast.success(`${profile.label} opened in its own window. It keeps running while you use other MODUS windows.`);
    else toast.error('The browser blocked the new window. Allow pop-ups for this site and try again.');
  }

  function saveNamed() {
    const name = saveName.trim() || `${WORKSPACE_PRESETS.find((p) => p.id === layout.preset)?.name || 'Custom'} ${new Date().toLocaleDateString()}`;
    if (!saveNamedLayout(moduleId, name, layout)) {
      toast.error('Enter a layout name.');
      return;
    }
    setSaved(listNamedLayouts(moduleId));
    setSaveName('');
    toast.success(`Layout "${name}" saved for ${profile.label}.`);
  }

  function loadNamed(name: string) {
    const found = saved.find((s) => s.name === name);
    if (!found) return;
    commit(cloneFrameLayout(found.layout));
    setMenu(null);
    toast.success(`Loaded layout "${name}".`);
  }

  function removeNamed(name: string) {
    deleteNamedLayout(moduleId, name);
    setSaved(listNamedLayouts(moduleId));
    toast.info(`Deleted saved layout "${name}".`);
  }

  function exportLayouts() {
    const text = exportLayoutBundle(moduleId);
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `modus-${moduleId.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'module'}-layout.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success('Workspace layouts exported.');
  }

  async function importLayouts(file: File) {
    try {
      const text = await file.text();
      const res = importLayoutBundle(moduleId, text);
      if (!res.ok) { toast.error(res.error); return; }
      setSaved(listNamedLayouts(moduleId));
      if (res.active) {
        commit(res.active);
        toast.success(`Imported active layout and ${res.savedCount} saved layout(s).`);
      } else {
        toast.success(`Imported ${res.savedCount} saved layout(s).`);
      }
      setMenu(null);
    } catch (e: any) {
      toast.error(e?.message || 'Could not read the layout file.');
    }
  }

  function resetLayout() {
    commit(defaultLayout(moduleId));
    setMenu(null);
    toast.info('Default workspace layout restored for this module.');
  }

  const leftPanels = layout.order.filter((id) => layout.dock[id] === 'left');
  const rightPanels = layout.order.filter((id) => layout.dock[id] === 'right');
  const bottomPanels = layout.order.filter((id) => layout.dock[id] === 'bottom');
  const floatingPanels = layout.order.filter((id) => layout.dock[id] === 'floating');
  const hasBottom = bottomPanels.length > 0;
  const gridStyle: React.CSSProperties = {
    gridTemplateColumns: `${leftPanels.length ? layout.leftWidth : 0}px minmax(0, 1fr) ${rightPanels.length ? layout.rightWidth : 0}px`,
    gridTemplateRows: hasBottom ? `minmax(0, 1fr) ${layout.bottomHeight}px` : 'minmax(0, 1fr)',
    gridTemplateAreas: hasBottom ? '"left center right" "left bottom right"' : '"left center right"',
  };

  const panelTitle = (id: FramePanelId) => {
    if (id === 'inspector') return profile.label === 'Audio Studio' ? 'Inspector' : `${profile.label} inspector`;
    return FRAME_PANEL_LABEL[id];
  };

  function panelActions(id: FramePanelId, floating = false) {
    const dock = layout.dock[id];
    return (
      <div className="wsf-panel-actions" onPointerDown={(e) => e.stopPropagation()}>
        {floating && <button type="button" className="wsf-icon-btn" title="Dock in left slot" aria-label="Dock left" onClick={() => dockPanel(id, 'left')}><ArrowLeft size={12} /></button>}
        {dock !== 'left' && !floating && <button type="button" className="wsf-icon-btn" title="Move to left slot" aria-label="Move to left slot" onClick={() => dockPanel(id, 'left')}><ArrowLeft size={12} /></button>}
        {dock !== 'right' && !floating && <button type="button" className="wsf-icon-btn" title="Move to right slot" aria-label="Move to right slot" onClick={() => dockPanel(id, 'right')}><ArrowRight size={12} /></button>}
        {dock !== 'bottom' && !floating && <button type="button" className="wsf-icon-btn" title="Move to bottom slot" aria-label="Move to bottom slot" onClick={() => dockPanel(id, 'bottom')}><ArrowDown size={12} /></button>}
        {!floating && <button type="button" className="wsf-icon-btn" title="Float panel" aria-label="Float panel" onClick={() => dockPanel(id, 'floating')}><Maximize2 size={12} /></button>}
        {floating && <button type="button" className="wsf-icon-btn" title="Dock panel back in the workspace" aria-label="Dock panel" onClick={() => dockPanel(id, DOCK_FALLBACK[id])}><ArrowLeft size={12} /></button>}
        <button type="button" className="wsf-icon-btn" title="Hide panel (restore from Panels)" aria-label="Hide panel" onClick={() => dockPanel(id, 'hidden')}><X size={12} /></button>
      </div>
    );
  }

  function renderPanelBody(id: FramePanelId) {
    if (id === 'tools') return <ToolsPanel profile={profile} />;
    if (id === 'inspector') {
      return (
        <InspectorPanel
          profile={profile}
          moduleId={moduleId}
          projects={projects}
          activeProjectId={activeProjectId}
          setActiveProjectId={setActiveProjectId}
          system={system}
        />
      );
    }
    return <TasksPanel />;
  }

  const surfaceProps = (id: FramePanelId) => ({
    panel: id,
  });

  function renderPanel(id: FramePanelId, floating = false) {
    return (
      <section key={id} className={cx('wsf-panel', `wsf-panel-${id}`, floating && 'is-floating')} {...surfaceProps(id)}>
        <header
          className={cx('wsf-panel-head', floating && 'is-draggable')}
          onPointerDown={floating ? (e) => {
            if ((e.target as Element).closest('button')) return;
            const pos = layout.floatPos[id] || { x: Math.max(24, window.innerWidth - 340), y: 140 };
            const x = pos.x === 0 && pos.y === 0 ? Math.max(24, window.innerWidth - 340) : pos.x;
            const y = pos.x === 0 && pos.y === 0 ? 140 : pos.y;
            setFloatDrag({ id, startX: e.clientX, startY: e.clientY, x, y });
          } : undefined}
        >
          <span className="wsf-panel-title">{panelIcon(id)}<span>{panelTitle(id)}</span></span>
          {panelActions(id, floating)}
        </header>
        <div className="wsf-panel-body">{renderPanelBody(id)}</div>
      </section>
    );
  }

  return (
    <div className="wsf" data-module={moduleId} data-preset={layout.preset}>
      <div className="wsf-toolbar" ref={toolbarRef}>
        <div className="wsf-toolbar-left">
          <span className="wsf-module-mark"><profile.icon size={14} /></span>
          <div className="wsf-toolbar-name">
            <strong>{profile.label}</strong>
            <span>Production workspace</span>
          </div>
          <span className="wsf-toolbar-status"><i />Workspace ready</span>
        </div>
        <div className="wsf-toolbar-right">
          <label className="wsf-select-wrap" title="Workspace preset">
            <span className="wsf-select-label">Preset</span>
            <select
              className="wsf-select"
              value={layout.preset}
              onChange={(e) => {
                const value = e.target.value;
                if (value === 'custom') return;
                applyPreset(value as FramePresetId);
              }}
              aria-label="Workspace preset"
            >
              {layout.preset === 'custom' && <option value="custom">Custom</option>}
              {WORKSPACE_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <ChevronDown size={12} />
          </label>

          <div className="wsf-menu-wrap">
            <button type="button" className={cx('wsf-tool-btn', menu === 'panels' && 'active')} onClick={() => setMenu(menu === 'panels' ? null : 'panels')} aria-expanded={menu === 'panels'}>
              <Layers size={13} /><span>Panels</span>
            </button>
            {menu === 'panels' && (
              <div className="wsf-menu" role="menu" aria-label="Workspace panels">
                <div className="wsf-menu-title">Show and dock panels</div>
                {FRAME_PANEL_IDS.map((id) => {
                  const dock = layout.dock[id];
                  return (
                    <div key={id} className="wsf-menu-row">
                      <span className="wsf-menu-row-label">{FRAME_PANEL_LABEL[id]}</span>
                      <div className="wsf-dock-group">
                        {(['left', 'right', 'bottom', 'floating'] as FrameDock[]).map((d) => (
                          <button
                            key={d}
                            type="button"
                            className={cx('wsf-dock-btn', dock === d && 'active')}
                            title={`Dock ${FRAME_PANEL_LABEL[id].toLowerCase()} ${d}`}
                            onClick={() => dockPanel(id, d)}
                          >{d === 'left' ? <ArrowLeft size={11} /> : d === 'right' ? <ArrowRight size={11} /> : d === 'bottom' ? <ArrowDown size={11} /> : <Maximize2 size={11} />}</button>
                        ))}
                        <button type="button" className={cx('wsf-dock-btn', dock === 'hidden' && 'active')} title="Hide panel" onClick={() => dockPanel(id, 'hidden')}><X size={11} /></button>
                      </div>
                    </div>
                  );
                })}
                <div className="wsf-menu-hint">Use the arrows on each panel header to move it. Drag panel edges to resize.</div>
              </div>
            )}
          </div>

          <div className="wsf-menu-wrap">
            <button type="button" className={cx('wsf-tool-btn', menu === 'layouts' && 'active')} onClick={() => setMenu(menu === 'layouts' ? null : 'layouts')} aria-expanded={menu === 'layouts'}>
              <Save size={13} /><span>Layouts</span>
            </button>
            {menu === 'layouts' && (
              <div className="wsf-menu wsf-menu-wide" role="menu" aria-label="Workspace layouts">
                <div className="wsf-menu-title">Saved layouts for {profile.label}</div>
                {saved.length ? (
                  <div className="wsf-saved-list">
                    {saved.map((s) => (
                      <div key={s.name} className="wsf-saved-row">
                        <button type="button" className="wsf-saved-load" onClick={() => loadNamed(s.name)} title={`Load ${s.name}`}>{s.name}</button>
                        <button type="button" className="wsf-icon-btn" onClick={() => removeNamed(s.name)} title={`Delete ${s.name}`} aria-label={`Delete ${s.name}`}><X size={12} /></button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="wsf-menu-hint">No saved layouts for this module yet. Each module keeps its own layouts.</div>
                )}
                <div className="wsf-save-row">
                  <input
                    className="input wsf-save-input"
                    placeholder="Layout name"
                    value={saveName}
                    maxLength={48}
                    onChange={(e) => setSaveName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') saveNamed(); }}
                  />
                  <button type="button" className="btn btn-primary btn-sm" onClick={saveNamed}><Save size={12} />Save layout</button>
                </div>
                <div className="wsf-menu-actions">
                  <button type="button" className="wsf-tool-btn" onClick={exportLayouts}><Download size={13} />Export</button>
                  <button type="button" className="wsf-tool-btn" onClick={() => fileRef.current?.click()}><Upload size={13} />Import</button>
                  <button type="button" className="wsf-tool-btn" onClick={resetLayout}><RotateCcw size={13} />Reset</button>
                </div>
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void importLayouts(file);
                    e.target.value = '';
                  }}
                />
                <div className="wsf-menu-hint">Presets: {WORKSPACE_PRESETS.map((p) => p.name).join(' · ')}. Exports include the active layout and saved layouts for this module.</div>
              </div>
            )}
          </div>

          {!inAppWindow && (
            <button type="button" className="wsf-tool-btn wsf-open-win" onClick={openWindow} title="Open this module in its own independent window — move it to a second monitor">
              <ExternalLink size={13} /><span>Open window</span>
            </button>
          )}
        </div>
      </div>

      <div className="wsf-grid" style={gridStyle}>
        <aside className="wsf-slot wsf-slot-left" aria-label="Module tools">
          {leftPanels.map((id) => renderPanel(id))}
          {leftPanels.length > 0 && (
            <div
              className="wsf-resizer wsf-resizer-left"
              role="separator"
              aria-label="Resize left panel"
              onPointerDown={(e) => { e.preventDefault(); setDrag({ kind: 'left', startX: e.clientX, startY: e.clientY, value: layout.leftWidth }); }}
            />
          )}
        </aside>

        <div className="wsf-center">{children}</div>

        <aside className="wsf-slot wsf-slot-right" aria-label="Inspector">
          {rightPanels.length > 0 && (
            <div
              className="wsf-resizer wsf-resizer-right"
              role="separator"
              aria-label="Resize right panel"
              onPointerDown={(e) => { e.preventDefault(); setDrag({ kind: 'right', startX: e.clientX, startY: e.clientY, value: layout.rightWidth }); }}
            />
          )}
          {rightPanels.map((id) => renderPanel(id))}
        </aside>

        <div className="wsf-slot wsf-slot-bottom" aria-label="Task panel">
          {hasBottom && (
            <div
              className="wsf-resizer wsf-resizer-bottom"
              role="separator"
              aria-label="Resize bottom panel"
              onPointerDown={(e) => { e.preventDefault(); setDrag({ kind: 'bottom', startX: e.clientX, startY: e.clientY, value: layout.bottomHeight }); }}
            />
          )}
          {bottomPanels.map((id) => renderPanel(id))}
        </div>
      </div>

      {floatingPanels.map((id) => {
        const stored = layout.floatPos[id];
        const startX = stored && (stored.x !== 0 || stored.y !== 0) ? stored.x : Math.max(24, (typeof window !== 'undefined' ? window.innerWidth : 1400) - 360);
        const startY = stored && (stored.x !== 0 || stored.y !== 0) ? stored.y : 140;
        return (
          <div key={id} className="wsf-float" style={{ left: startX, top: startY }}>
            {renderPanel(id, true)}
          </div>
        );
      })}
    </div>
  );
}

function ToolsPanel({ profile }: { profile: WorkspaceProfile }) {
  const related = profile.related.map((p) => navByPath(p)).filter(Boolean) as NonNullable<ReturnType<typeof navByPath>>[];
  return (
    <div className="wsf-tools">
      <div className="wsf-module-summary">
        <span className="wsf-module-icon"><profile.icon size={17} /></span>
        <div>
          <strong>{profile.label}</strong>
          <p>{profile.blurb}</p>
        </div>
      </div>

      {profile.modeNote && <div className="wsf-mode-note">{profile.modeNote}</div>}

      <div className="wsf-section-label">Module tools</div>
      <ul className="wsf-feature-list">
        {profile.features.map((f) => <li key={f}><CheckCircle2 size={12} /><span>{f}</span></li>)}
      </ul>

      {related.length > 0 && (
        <>
          <div className="wsf-section-label">Related studios</div>
          <div className="wsf-link-list">
            {related.map((item) => {
              const Icon = item.icon;
              return (
                <Link key={item.path} to={item.path} className="wsf-link-row" title={item.desc}>
                  <Icon size={14} /><span>{item.label}</span><ArrowRight size={12} />
                </Link>
              );
            })}
          </div>
        </>
      )}

      <div className="wsf-section-label">Workspace</div>
      <div className="wsf-link-list">
        <Link to="/" className="wsf-link-row"><Layers size={14} /><span>Dashboard</span><ArrowRight size={12} /></Link>
        <Link to="/projects" className="wsf-link-row"><FolderKanban size={14} /><span>Projects</span><ArrowRight size={12} /></Link>
        <Link to="/media" className="wsf-link-row"><Play size={14} /><span>Media Library</span><ArrowRight size={12} /></Link>
      </div>
    </div>
  );
}

function InspectorPanel({
  profile, moduleId, projects, activeProjectId, setActiveProjectId, system,
}: {
  profile: WorkspaceProfile;
  moduleId: string;
  projects: any[];
  activeProjectId: string;
  setActiveProjectId: (id: string) => void;
  system: any;
}) {
  const active = projects.find((p) => p.id === activeProjectId) || null;
  const sys = system?.system;
  const ai = system?.ai;
  const gpu = sys?.gpu;
  const mem = sys?.memory;
  const disk = sys?.disk;
  const primary = primaryItem(moduleId);
  const navItem = navByPath(moduleId) || primary;
  const storage = Number(system?.storageBytes || 0);
  const services = [
    { name: 'ComfyUI', ok: Boolean(ai?.comfyui?.reachable), set: Boolean(ai?.comfyui?.url), state: ai?.comfyui?.reachable ? 'Connected' : ai?.comfyui?.url ? 'Offline' : 'Not set' },
    { name: 'Local LLM', ok: Boolean(ai?.llm?.reachable), set: Boolean(ai?.llm?.configured), state: ai?.llm?.reachable ? 'Connected' : ai?.llm?.configured ? 'Offline' : 'Not set' },
    { name: 'Whisper', ok: Boolean(ai?.whisper?.reachable), set: Boolean(ai?.whisper?.configured), state: ai?.whisper?.reachable ? 'Connected' : ai?.whisper?.configured ? 'Offline' : 'Not set' },
  ];
  return (
    <div className="wsf-inspector">
      <div className="wsf-section-label">Active project</div>
      <select
        className="select wsf-project-select"
        value={activeProjectId}
        onChange={(e) => setActiveProjectId(e.target.value)}
        aria-label="Active project"
      >
        <option value="">All projects</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {active ? (
        <div className="wsf-project-card">
          <div className="wsf-project-cover">
            {active.coverUrl ? <img src={active.coverUrl} alt={active.name} loading="lazy" /> : <profile.icon size={20} />}
          </div>
          <div className="wsf-project-info">
            <strong title={active.name}>{active.name}</strong>
            <span>{projectTypeLabel(active.type)} · {statusLabel(active.status)}</span>
            <span>{active.assetCount ?? 0} assets · {timeAgo(active.updated_at)}</span>
          </div>
          <Link to="/projects" className="wsf-mini-link">Open project <ArrowRight size={11} /></Link>
        </div>
      ) : (
        <div className="wsf-project-empty">
          <span>No active project. Choose one above or open Projects.</span>
          <Link to="/projects" className="wsf-mini-link">Open Projects <ArrowRight size={11} /></Link>
        </div>
      )}

      <div className="wsf-section-label">Module</div>
      <div className="wsf-kv"><span>Workspace</span><strong>{profile.label}</strong></div>
      <div className="wsf-kv"><span>Mode</span><strong>Production layout</strong></div>
      <div className="wsf-kv"><span>Route</span><strong>{navItem?.path || moduleId}</strong></div>
      <div className="wsf-kv"><span>Layout</span><strong>{profile.chrome === 'native' ? 'Built-in studio chrome' : 'Customizable frame'}</strong></div>
      <div className="wsf-hint-box">
        {profile.modeNote ? <span>{profile.modeNote}</span> : <span>Use the Panels and Layouts menus above to move, dock, resize, hide, save or export workspace panels.</span>}
      </div>

      <div className="wsf-section-label">System</div>
      <div className="wsf-kv"><Cpu size={12} /><span>Graphics</span><strong title={gpu?.name}>{gpu ? gpu.name : 'CPU mode'}</strong></div>
      {gpu && <div className="wsf-subline">{gpu.memoryUsedMb} / {gpu.memoryTotalMb} MB VRAM · {gpu.utilization}%</div>}
      <div className="wsf-kv"><HardDrive size={12} /><span>Memory</span><strong>{mem ? `${formatBytes(mem.used)} / ${formatBytes(mem.total)}` : '—'}</strong></div>
      <div className="wsf-kv"><HardDrive size={12} /><span>Storage</span><strong>{disk ? `${formatBytes(disk.free)} free` : '—'}</strong></div>
      <div className="wsf-subline">Library uses {formatBytes(storage)} · FFmpeg {sys?.tools?.ffmpeg ? 'ready' : 'missing'} · Blender {sys?.tools?.blender?.available ? 'ready' : 'not set'}</div>

      <div className="wsf-section-label">Connected services</div>
      <div className="wsf-service-list">
        {services.map((s) => (
          <div key={s.name} className="wsf-service-row">
            <span className={cx('wsf-dot', s.ok && 'on')} />
            <span>{s.name}</span>
            <em>{s.state}</em>
          </div>
        ))}
      </div>
      <Link to="/settings" className="wsf-mini-link">Configure connections <ArrowRight size={11} /></Link>
    </div>
  );
}

function TasksPanel() {
  const { jobs, update, refresh } = useShellData();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, []);
  const active = jobs.filter((j) => j.status === 'running' || j.status === 'queued');
  const recent = jobs.filter((j) => j.status !== 'running' && j.status !== 'queued').slice(0, 5);
  return (
    <div className="wsf-tasks">
      <div className="wsf-tasks-head">
        <div className="wsf-task-summary">
          <Activity size={13} />
          <strong>{active.length ? `${active.length} active` : 'No active tasks'}</strong>
          <span>· {jobs.length} recent job{jobs.length === 1 ? '' : 's'}</span>
          {update?.pending && <span className="wsf-task-update">· Update pending</span>}
        </div>
        <div className="wsf-task-actions">
          <button type="button" className="wsf-mini-btn" onClick={refresh} title="Refresh background task status"><RotateCcw size={11} />Refresh</button>
          <Link to="/renders" className="wsf-mini-btn">Render Center <ArrowRight size={11} /></Link>
        </div>
      </div>
      {jobs.length === 0 ? (
        <div className="wsf-task-empty">Background renders, exports and conversions will appear here. Start a render in any studio to see live progress.</div>
      ) : (
        <div className="wsf-task-list">
          {[...active, ...recent].map((j) => (
            <div key={j.id} className="wsf-task-row">
              <span className="wsf-task-status-icon">
                {j.status === 'done' ? <CheckCircle2 size={13} /> : j.status === 'failed' ? <XCircle size={13} /> : j.status === 'running' ? <Play size={12} /> : <Clock size={13} />}
              </span>
              <div className="wsf-task-main">
                <strong title={j.label}>{j.label}</strong>
                <span>{j.status === 'running' ? `Running ${Math.round(j.progress || 0)}%` : `${statusLabel(j.status)} · ${timeAgo(j.created_at)}`}</span>
                {j.status === 'running' && <div className="wsf-task-bar"><i style={{ width: `${Math.max(2, Math.min(100, j.progress || 0))}%` }} /></div>}
              </div>
              <span className={cx('wsf-task-badge', j.status)}>{statusLabel(j.status)}</span>
            </div>
          ))}
        </div>
      )}
      <span className="wsf-task-clock" aria-hidden="true">Updated {Math.max(0, Math.round((now - 0) / 1000)) > 0 ? timeAgo(new Date(now - 10000).toISOString()) : 'now'}</span>
    </div>
  );
}
