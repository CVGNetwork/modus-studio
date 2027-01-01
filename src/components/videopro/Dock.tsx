import { useRef, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, GripVertical, PictureInPicture2, X } from 'lucide-react';
import { useVp } from './ctx';

export function PanelFrame({ id, title, icon, actions, children, className = '', bodyClass = '', pad = true }: {
  id: string; title: string; icon?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string; pad?: boolean;
}) {
  const vp = useVp(); const l = vp.layout; const closed = l.closed.includes(id); const float = l.floats[id]; const collapsed = Boolean(l.collapsed[id]);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const resizeRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const heightResize = useRef<{ y: number; h: number } | null>(null);
  if (closed) return null;

  const startDrag = (e: React.PointerEvent) => {
    if (!float) return; if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); dragRef.current = { dx: e.clientX - float.x, dy: e.clientY - float.y };
  };
  const onDrag = (e: React.PointerEvent) => {
    if (!dragRef.current || !float) return; const nx = Math.max(0, Math.min(window.innerWidth - 120, e.clientX - dragRef.current.dx)); const ny = Math.max(0, Math.min(window.innerHeight - 60, e.clientY - dragRef.current.dy));
    vp.setFloat(id, { ...float, x: nx, y: ny });
  };
  const startResize = (e: React.PointerEvent) => { if (!float) return; e.preventDefault(); e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); resizeRef.current = { x: e.clientX, y: e.clientY, w: float.w, h: float.h }; };
  const onResize = (e: React.PointerEvent) => {
    if (!resizeRef.current || !float) return; const r = resizeRef.current; vp.setFloat(id, { ...float, w: Math.max(260, Math.min(window.innerWidth - float.x, r.w + e.clientX - r.x)), h: Math.max(180, Math.min(window.innerHeight - float.y, r.h + e.clientY - r.y)) });
  };
  const startHeight = (e: React.PointerEvent) => { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); heightResize.current = { y: e.clientY, h: l.heights[id] || (e.currentTarget.parentElement?.getBoundingClientRect().height || 240) }; };
  const onHeight = (e: React.PointerEvent) => { if (!heightResize.current) return; vp.setPanelHeight(id, Math.max(88, Math.min(900, heightResize.current.h + e.clientY - heightResize.current.y))); };

  const header = (floating: boolean) => (
    <header className={`vpd-head ${floating ? 'is-float' : ''}`} onPointerDown={floating ? startDrag : undefined} onPointerMove={floating ? onDrag : undefined} data-panel-id={id}>
      {floating && <GripVertical size={12} className="vpd-grip" />}
      {icon && <span className="vpd-ico">{icon}</span>}
      <span className="vpd-title">{title}</span>
      <div className="vpd-actions">{actions}</div>
      {!floating && <button type="button" className="vpd-btn" title={collapsed ? 'Expand panel' : 'Collapse panel'} aria-label={collapsed ? 'Expand panel' : 'Collapse panel'} onClick={() => vp.toggleCollapse(id)}>{collapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}</button>}
      {floating
        ? <button type="button" className="vpd-btn" title="Dock panel back" aria-label="Dock panel back" onClick={() => vp.dockPanel(id)}><PictureInPicture2 size={13} /></button>
        : <button type="button" className="vpd-btn" title="Detach panel to a floating window" aria-label="Detach panel" onClick={() => vp.detachPanel(id)}><PictureInPicture2 size={13} /></button>}
      <button type="button" className="vpd-btn" title="Close panel (reopen from the Window menu)" aria-label="Close panel" onClick={() => vp.closePanel(id)}><X size={13} /></button>
    </header>
  );

  if (float) {
    return (
      <div className={`vpd-float ${className}`} style={{ left: float.x, top: float.y, width: float.w, height: float.h }} data-float-panel={id}>
        {header(true)}
        <div className={`vpd-body ${pad ? 'is-pad' : ''} ${bodyClass}`}>{children}</div>
        <div className="vpd-float-resize" onPointerDown={startResize} onPointerMove={onResize} title="Resize panel" />
      </div>
    );
  }
  return (
    <section className={`vpd-panel ${className} ${collapsed ? 'is-collapsed' : ''}`} data-panel={id} style={!collapsed && l.heights[id] ? { height: l.heights[id] } : undefined}>
      {header(false)}
      {!collapsed && <div className={`vpd-body ${pad ? 'is-pad' : ''} ${bodyClass}`}>{children}</div>}
      {!collapsed && <div className="vpd-height-resize" onPointerDown={startHeight} onPointerMove={onHeight} title="Resize panel height" />}
    </section>
  );
}
