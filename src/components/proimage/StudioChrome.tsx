import { useState, type CSSProperties } from 'react';
import { Check, ChevronDown, ChevronRight, ExternalLink, PanelRight, X, AlertTriangle, Info, CheckCircle2 } from 'lucide-react';
import { PanelContent, type PanelUI } from './Panels';
import { PANEL_BY_ID, type DockState, type PanelId, type WorkspaceId } from '../../lib/proImage/catalog';
import type { PanelCtx } from './panelCtx';

export type MenuItem =
  | 'sep'
  | {
      label: string;
      shortcut?: string;
      onClick?: () => void;
      disabled?: boolean;
      checked?: boolean;
      hint?: string;
      children?: MenuItem[];
      danger?: boolean;
    };
export type MenuDef = { id: string; label: string; items: MenuItem[] };

function MenuList({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  return (
    <>
      {items.map((item, i) => {
        if (item === 'sep') return <div key={`sep-${i}`} className="pro-menu-sep" role="separator" />;
        const hasChildren = !!(item.children && item.children.length);
        const disabled = !!item.disabled;
        return (
          <div key={`${item.label}-${i}`} className={`pro-menu-item ${disabled ? 'disabled' : ''} ${hasChildren && !disabled ? 'has-sub' : ''} ${item.danger ? 'danger' : ''}`} role="menuitem" aria-disabled={disabled}>
            <button
              type="button"
              disabled={disabled}
              title={item.hint || undefined}
              onClick={() => {
                if (hasChildren || disabled) return;
                item.onClick?.();
                onClose();
              }}
            >
              <span className="pro-menu-check">{item.checked ? <Check size={12} /> : null}</span>
              <span className="pro-menu-label">{item.label}</span>
              {item.shortcut && <span className="pro-menu-shortcut">{item.shortcut}</span>}
              {hasChildren && <span className="pro-menu-arrow"><ChevronRight size={12} /></span>}
            </button>
            {hasChildren && !disabled && (
              <div className="pro-submenu" role="menu">
                <MenuList items={item.children!} onClose={onClose} />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

export function ProMenuBar({ menus, open, onOpenChange, workspace }: {
  menus: MenuDef[]; open: string | null; onOpenChange: (id: string | null) => void; workspace: WorkspaceId;
}) {
  const close = () => onOpenChange(null);
  return (
    <>
      {open && <div className="pro-menu-overlay" onMouseDown={close} onContextMenu={(e) => { e.preventDefault(); close(); }} />}
      <div className={`pro-menubar pro-menubar-${workspace}`} role="menubar" aria-label={`${workspace === 'gimp' ? 'GIMP' : 'Photoshop'} menu bar`}>
        {menus.map((m) => (
          <div className="pro-menu-wrap" key={m.id}>
            <button
              type="button"
              className={`pro-menubar-btn ${open === m.id ? 'open' : ''}`}
              role="menuitem"
              aria-haspopup="true"
              aria-expanded={open === m.id}
              onMouseDown={(e) => { e.preventDefault(); onOpenChange(open === m.id ? null : m.id); }}
              onMouseEnter={() => { if (open && open !== m.id) onOpenChange(m.id); }}
            >
              {m.label}
            </button>
            {open === m.id && (
              <div className="pro-menu-drop" role="menu">
                <MenuList items={m.items} onClose={close} />
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

export function ToastStack({ toasts }: { toasts: { id: number; text: string; tone: 'info' | 'error' | 'success' }[] }) {
  if (!toasts.length) return null;
  return (
    <div className="pro-toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`pro-toast pro-toast-${t.tone}`}>
          {t.tone === 'error' ? <AlertTriangle size={14} /> : t.tone === 'success' ? <CheckCircle2 size={14} /> : <Info size={14} />}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}

export function DockView({
  dock, workspace, ctx, ui, hidden, onActivate, onCollapse, onDetach, onClosePanel, onMovePanel, dragOver, setDragOverDock,
  onDockBack, isFloating, style,
}: {
  dock: DockState; workspace: WorkspaceId; ctx: PanelCtx | null; ui: PanelUI; hidden: PanelId[];
  onActivate: (dockId: string, panelId: PanelId) => void; onCollapse: (dockId: string) => void;
  onDetach: (dockId: string, panelId: PanelId) => void; onClosePanel: (panelId: PanelId) => void;
  onMovePanel: (panelId: PanelId, targetDockId: string) => void; dragOver: boolean;
  setDragOverDock: (id: string | null) => void; onDockBack?: (dockId: string) => void; isFloating?: boolean; style?: CSSProperties;
}) {
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; panelId: PanelId; dockId: string } | null>(null);
  const tabs = dock.tabs.filter((t) => !hidden.includes(t));
  if (!tabs.length) return null;
  const active = tabs.includes(dock.active) ? dock.active : tabs[0];
  const gimp = workspace === 'gimp';
  return (
    <div
      className={`pro-dock ${isFloating ? 'pro-dock-float' : ''} ${dock.collapsed ? 'collapsed' : ''} ${dragOver ? 'drag-over' : ''}`}
      style={style}
      data-dock-id={dock.id}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('application/x-pro-panel')) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (!dragOver) setDragOverDock(dock.id); } }}
      onDragLeave={(e) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setDragOverDock(null); }}
      onDrop={(e) => {
        e.preventDefault();
        const id = e.dataTransfer.getData('application/x-pro-panel') as PanelId;
        setDragOverDock(null);
        if (id) onMovePanel(id, dock.id);
      }}
    >
      <div className="pro-dock-tabs" role="tablist">
        {tabs.map((p) => {
          const def = PANEL_BY_ID[p];
          const Icon = def?.icon;
          return (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={active === p}
              className={`pro-dock-tab ${active === p ? 'active' : ''}`}
              title={`${gimp && def?.gimpLabel ? def.gimpLabel : def?.label || p} — drag to another dock, right-click for options`}
              draggable
              onDragStart={(e) => { e.dataTransfer.setData('application/x-pro-panel', p); e.dataTransfer.effectAllowed = 'move'; }}
              onClick={() => onActivate(dock.id, p)}
              onContextMenu={(e) => { e.preventDefault(); onActivate(dock.id, p); setTabMenu({ x: Math.min(e.clientX, window.innerWidth - 190), y: Math.min(e.clientY, window.innerHeight - 150), panelId: p, dockId: dock.id }); }}
            >
              {Icon && <Icon size={12} />}
              <span>{gimp && def?.gimpLabel ? def.gimpLabel : def?.label || p}</span>
            </button>
          );
        })}
        <span className="grow" />
        <button type="button" className="pro-dock-btn" title={dock.collapsed ? 'Expand panel group' : 'Collapse panel group'} aria-label={dock.collapsed ? 'Expand panel group' : 'Collapse panel group'} onClick={() => onCollapse(dock.id)}>
          {dock.collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
        </button>
        {isFloating && onDockBack ? (
          <button type="button" className="pro-dock-btn" title="Dock panel back into the side column" aria-label="Dock panel back" onClick={() => onDockBack(dock.id)}><PanelRight size={13} /></button>
        ) : (
          <button type="button" className="pro-dock-btn" title="Detach this panel into a floating window" aria-label="Detach panel to floating window" onClick={() => onDetach(dock.id, active)}><ExternalLink size={13} /></button>
        )}
        <button type="button" className="pro-dock-btn" title="Close this panel (restore from the Window menu)" aria-label="Close panel" onClick={() => onClosePanel(active)}><X size={13} /></button>
      </div>
      {!dock.collapsed && (
        <div className="pro-dock-body">
          <PanelContent panelId={active} ctx={ctx} ui={ui} />
        </div>
      )}
      {tabMenu && (
        <>
          <div className="pro-ctx-backdrop" onMouseDown={() => setTabMenu(null)} onContextMenu={(e) => { e.preventDefault(); setTabMenu(null); }} />
          <div className="pro-ctx-menu" style={{ position: 'fixed', left: tabMenu.x, top: tabMenu.y, zIndex: 230 }} role="menu">
            {!isFloating && <button type="button" className="pro-ctx-item" onClick={() => { const m = tabMenu; setTabMenu(null); onDetach(m.dockId, m.panelId); }}><span>Detach to Floating Window</span></button>}
            {isFloating && onDockBack && <button type="button" className="pro-ctx-item" onClick={() => { const m = tabMenu; setTabMenu(null); onDockBack(m.dockId); }}><span>Dock Back into Side Column</span></button>}
            <button type="button" className="pro-ctx-item" onClick={() => { const m = tabMenu; setTabMenu(null); onCollapse(m.dockId); }}><span>{dock.collapsed ? 'Expand Panel Group' : 'Collapse Panel Group'}</span></button>
            <button type="button" className="pro-ctx-item" onClick={() => { const m = tabMenu; setTabMenu(null); onClosePanel(m.panelId); }}><span>Close “{PANEL_BY_ID[tabMenu.panelId]?.label}”</span></button>
          </div>
        </>
      )}
    </div>
  );
}

export function FloatingDock({
  dock, workspace, ctx, ui, hidden, onActivate, onCollapse, onDetach, onClosePanel, onMovePanel, dragOver, setDragOverDock,
  onDockBack, onFloatDrag, onFloatResize,
}: {
  dock: DockState; workspace: WorkspaceId; ctx: PanelCtx | null; ui: PanelUI; hidden: PanelId[];
  onActivate: (dockId: string, panelId: PanelId) => void; onCollapse: (dockId: string) => void;
  onDetach: (dockId: string, panelId: PanelId) => void; onClosePanel: (panelId: PanelId) => void;
  onMovePanel: (panelId: PanelId, targetDockId: string) => void; dragOver: boolean; setDragOverDock: (id: string | null) => void;
  onDockBack: (dockId: string) => void; onFloatDrag: (e: React.PointerEvent, dockId: string) => void; onFloatResize: (e: React.PointerEvent, dockId: string) => void;
}) {
  if (!dock.floating) return null;
  const active = dock.tabs.find((t) => !hidden.includes(t)) || dock.tabs[0];
  const def = PANEL_BY_ID[active];
  return (
    <div className="pro-float" style={{ left: dock.floating.x, top: dock.floating.y, width: dock.floating.w, height: dock.floating.h }} data-float-id={dock.id}>
      <div className="pro-float-bar" onPointerDown={(e) => onFloatDrag(e, dock.id)} title="Drag to move the floating panel">
        <span className="pro-float-title">{def?.label || 'Panel'} — floating</span>
        <button type="button" className="pro-mini" title="Dock back into the side column" onClick={() => onDockBack(dock.id)}><PanelRight size={12} /> Dock</button>
        <button type="button" className="pro-mini" title="Close floating panel" aria-label="Close floating panel" onClick={() => onClosePanel(active)}><X size={12} /></button>
      </div>
      <div className="pro-float-body">
        <DockView
          dock={dock} workspace={workspace} ctx={ctx} ui={ui} hidden={hidden}
          onActivate={onActivate} onCollapse={onCollapse} onDetach={onDetach} onClosePanel={onClosePanel}
          onMovePanel={onMovePanel} dragOver={dragOver} setDragOverDock={setDragOverDock} onDockBack={onDockBack} isFloating
        />
      </div>
      <div className="pro-float-resize" onPointerDown={(e) => onFloatResize(e, dock.id)} title="Drag to resize the floating panel" />
    </div>
  );
}
