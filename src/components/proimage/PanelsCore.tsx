import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Eye, EyeOff, Lock, Unlock, Plus, FolderPlus, Trash2, Copy, ArrowUp, ArrowDown, Anchor, Image as ImageIcon, Type, Shapes, Folder,
  ChevronRight, ChevronDown, Check, X, Layers, Component, PenTool, History as HistoryIcon, Navigation, Info as InfoIcon, Save, FilePlus2,
  CornerDownRight, Sparkles, Maximize, ZoomIn, ZoomOut, ArrowRightToLine, Eraser,
} from 'lucide-react';
import {
  BLEND_MODES, selectionBounds, renderComposite, updateLayer, type ProDoc, type ProLayer,
} from '../../lib/proImage/engine';
import type { PanelCtx } from './panelCtx';

export function PanelEmpty({ text }: { text: string }) {
  return <div className="pro-panel-empty">{text}</div>;
}

function LayerThumb({ layer }: { layer: ProLayer }) {
  if (layer.type === 'group') return <span className="pro-layer-thumb pro-thumb-group"><Folder size={15} /></span>;
  if (layer.type === 'text') return <span className="pro-layer-thumb pro-thumb-type" style={{ color: layer.color || '#fff' }}>T</span>;
  if (layer.type === 'shape') {
    return (
      <span className="pro-layer-thumb pro-thumb-shape">
        <i style={{ background: layer.fill || '#fff', borderRadius: layer.shape === 'ellipse' ? '50%' : layer.shape === 'roundRect' ? '4px' : layer.shape === 'line' ? '0' : '1px', height: layer.shape === 'line' ? 3 : '70%', width: layer.shape === 'line' ? '85%' : '70%' }} />
      </span>
    );
  }
  return (
    <span className="pro-layer-thumb">
      {layer.src ? <img src={layer.src} alt="" draggable={false} /> : <ImageIcon size={13} />}
    </span>
  );
}

type LayerRowProps = { ctx: PanelCtx; layer: ProLayer; depth: number };

function LayerRow({ ctx, layer, depth }: LayerRowProps) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(layer.name);
  const [drop, setDrop] = useState<'above' | 'below' | 'inside' | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const dragIdRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const active = ctx.doc.selectedLayerId === layer.id;
  const gimp = ctx.workspace === 'gimp';
  const children = layer.type === 'group' ? ctx.doc.layers.filter((l) => (l.parentId || null) === layer.id) : [];

  useEffect(() => { setName(layer.name); }, [layer.name]);
  useEffect(() => {
    if (editing) { inputRef.current?.focus(); inputRef.current?.select(); }
  }, [editing]);

  const commitName = () => {
    setEditing(false);
    const next = name.trim();
    if (next && next !== layer.name) ctx.ops.rename(layer.id, next);
    else setName(layer.name);
  };

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const f = (e.clientY - r.top) / Math.max(1, r.height);
    let pos: 'above' | 'below' | 'inside';
    if (layer.type === 'group') pos = f < 0.28 ? 'above' : f > 0.72 ? 'below' : 'inside';
    else pos = f < 0.5 ? 'above' : 'below';
    setDrop(pos);
    e.dataTransfer.dropEffect = 'move';
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    const srcId = e.dataTransfer.getData('application/x-pro-layer') || dragIdRef.current || layerDragSrc.current;
    setDrop(null);
    if (srcId && srcId !== layer.id) ctx.ops.moveTo(srcId, layer.id, drop || 'above');
    dragIdRef.current = null; layerDragSrc.current = null;
  };

  const menuItem = (label: string, fn: () => void, opts: { disabled?: boolean; hint?: string } = {}) => (
    <button key={label} type="button" className="pro-ctx-item" disabled={opts.disabled} title={opts.hint} onClick={() => { setMenu(null); fn(); }}>
      <span>{label}</span>{opts.disabled && opts.hint ? <em>{opts.hint}</em> : null}
    </button>
  );

  return (
    <>
      <div
        className={`pro-layer-row ${active ? 'active' : ''} ${drop ? `drop-${drop}` : ''} ${layer.visible ? '' : 'is-hidden'}`}
        style={{ paddingLeft: 4 + depth * 14 }}
        draggable={!editing}
        onDragStart={(e) => {
          dragIdRef.current = layer.id; layerDragSrc.current = layer.id;
          e.dataTransfer.setData('application/x-pro-layer', layer.id);
          e.dataTransfer.setData('text/plain', layer.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => { setDrop(null); dragIdRef.current = null; layerDragSrc.current = null; }}
        onDragOver={onDragOver}
        onDragLeave={() => setDrop(null)}
        onDrop={onDrop}
        onClick={() => ctx.ops.select(layer.id)}
        onContextMenu={(e) => { e.preventDefault(); ctx.ops.select(layer.id); setMenu({ x: Math.min(e.clientX, window.innerWidth - 220), y: Math.min(e.clientY, window.innerHeight - 330) }); }}
        title={`${layer.name} · ${layer.type} layer`}
      >
        <button type="button" className="pro-eye" aria-label={layer.visible ? 'Hide layer' : 'Show layer'} title={layer.visible ? 'Hide layer' : 'Show layer'}
          onClick={(e) => { e.stopPropagation(); ctx.ops.setProps({ visible: !layer.visible }, layer.visible ? 'Hide layer' : 'Show layer', layer.id); }}>
          {layer.visible ? <Eye size={13} /> : <EyeOff size={13} />}
        </button>
        <span className="pro-layer-indent">
          {layer.type === 'group' && (
            <button type="button" className="pro-layer-expand" title={layer.expanded ? 'Collapse group' : 'Expand group'} onClick={(e) => { e.stopPropagation(); ctx.ops.setProps({ expanded: !(layer.expanded !== false) }, 'Toggle group', layer.id); }}>
              {layer.expanded !== false ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </button>
          )}
        </span>
        <LayerThumb layer={layer} />
        {layer.maskSrc && layer.maskEnabled !== false && <span className="pro-layer-maskthumb" title="Layer mask"><img src={layer.maskSrc} alt="mask" draggable={false} /></span>}
        <div className="pro-layer-text">
          {editing ? (
            <input
              ref={inputRef}
              className="pro-layer-rename"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={commitName}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') commitName(); if (e.key === 'Escape') { setName(layer.name); setEditing(false); } }}
            />
          ) : (
            <span className="pro-layer-name" onDoubleClick={(e) => { e.stopPropagation(); setEditing(true); }} title="Double-click to rename">{layer.name}</span>
          )}
          <span className="pro-layer-sub">
            {layer.type !== 'raster' && layer.type !== 'paint' ? layer.type : layer.src ? 'pixels' : 'empty'}
            {layer.clipping ? ' · clipped' : ''}
            {layer.effects && Object.values(layer.effects).some((x: any) => x?.enabled) ? ' · fx' : ''}
            {layer.opacity < 0.999 ? ` · ${Math.round(layer.opacity * 100)}%` : ''}
          </span>
        </div>
        <span className="pro-layer-badges">
          {layer.effects && Object.values(layer.effects).some((x: any) => x?.enabled) && <span className="pro-fx-badge" title="Layer effects">fx</span>}
          {layer.clipping && <CornerDownRight size={11} className="pro-clip-badge" aria-label="Clipping mask" />}
          {(layer.locked || layer.lockPixels || layer.lockPosition || layer.lockAlpha) && <Lock size={11} className="pro-lock-badge" aria-label="Locked" />}
        </span>
      </div>
      {layer.type === 'group' && layer.expanded !== false && children.length > 0 && (
        <div className="pro-layer-children">
          {[...children].reverse().map((c) => <LayerRow key={c.id} ctx={ctx} layer={c} depth={depth + 1} />)}
        </div>
      )}
      {menu && (
        <>
          <div className="pro-ctx-backdrop" onMouseDown={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }} />
          <div className="pro-ctx-menu" style={{ position: 'fixed', left: menu.x, top: menu.y, zIndex: 220 }} role="menu">
            {menuItem('Rename Layer', () => setEditing(true))}
            {menuItem('Duplicate Layer', () => ctx.ops.duplicate(layer.id))}
            {menuItem('Delete Layer', () => ctx.ops.deleteLayer(layer.id))}
            <div className="pro-ctx-sep" />
            {menuItem('Rasterize Layer', () => ctx.ops.rasterize(layer.id), { disabled: layer.type === 'raster' || layer.type === 'paint' || layer.type === 'group', hint: layer.type === 'group' ? 'groups are containers' : 'already raster' })}
            {menuItem('Layer Style…', () => ctx.ops.openLayerStyle(layer.id), { disabled: layer.type === 'group', hint: 'not for groups' })}
            <div className="pro-ctx-sep" />
            {menuItem(layer.maskSrc ? 'Delete Layer Mask' : 'Add Layer Mask from Selection', () => layer.maskSrc ? ctx.ops.deleteMask(layer.id) : ctx.ops.maskFromSelection(layer.id), { disabled: !layer.maskSrc && !ctx.selection, hint: !ctx.selection ? 'make a selection first' : undefined })}
            {layer.maskSrc && menuItem(layer.maskEnabled === false ? 'Enable Layer Mask' : 'Disable Layer Mask', () => ctx.ops.toggleMaskEnabled(layer.id))}
            {menuItem(layer.clipping ? 'Release Clipping Mask' : 'Create Clipping Mask', () => ctx.ops.setProps({ clipping: !layer.clipping }, layer.clipping ? 'Release clipping mask' : 'Create clipping mask', layer.id))}
            <div className="pro-ctx-sep" />
            {menuItem('Bring Forward', () => ctx.ops.raise(layer.id))}
            {menuItem('Send Backward', () => ctx.ops.lower(layer.id))}
            {menuItem('Merge Down', () => ctx.ops.mergeDown(layer.id), { disabled: layer.type === 'group' })}
          </div>
        </>
      )}
    </>
  );
}

// Shared drag source between layer rows (dataTransfer is not readable during dragover in all browsers).
const layerDragSrc: { current: string | null } = { current: null };

export function LayersPanel({ ctx }: { ctx: PanelCtx }) {
  const { doc, activeLayer } = ctx;
  const gimp = ctx.workspace === 'gimp';
  const roots = useMemo(() => doc.layers.filter((l) => !l.parentId).reverse(), [doc.layers]);
  const listRef = useRef<HTMLDivElement>(null);

  const liveProp = (patch: Partial<ProLayer>) => {
    if (!activeLayer) return;
    ctx.onPreview(updateLayer(ctx.doc, activeLayer.id, patch));
  };
  const commitLive = (label: string) => {
    if (!activeLayer) return;
    ctx.onPushHistory(label);
  };
  const toggleLock = (key: 'locked' | 'lockPixels' | 'lockPosition' | 'lockAlpha') => {
    if (!activeLayer) return;
    ctx.ops.setProps({ [key]: !activeLayer[key] } as Partial<ProLayer>, 'Toggle layer lock', activeLayer.id);
  };

  // Keep the selected row visible when selection changes.
  useEffect(() => {
    const el = listRef.current?.querySelector('.pro-layer-row.active') as HTMLElement | null;
    if (el && listRef.current) {
      const r = el.getBoundingClientRect(), pr = listRef.current.getBoundingClientRect();
      if (r.top < pr.top) listRef.current.scrollTop -= pr.top - r.top + 8;
      else if (r.bottom > pr.bottom) listRef.current.scrollTop += r.bottom - pr.bottom + 8;
    }
  }, [doc.selectedLayerId]);

  return (
    <div className="pro-layers-panel">
      <div className="pro-layers-top">
        <div className="pro-field-row">
          <span className="pro-mini-label">Mode</span>
          <select className="pro-select grow" value={activeLayer?.blendMode || 'normal'} disabled={!activeLayer}
            onChange={(e) => activeLayer && ctx.ops.setProps({ blendMode: e.target.value as any }, 'Layer blend mode', activeLayer.id)} title="Layer blend mode">
            {BLEND_MODES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </select>
        </div>
        <div className="pro-field-row">
          <span className="pro-mini-label">Opacity</span>
          <input type="range" className="grow" min={0} max={100} value={Math.round((activeLayer?.opacity ?? 1) * 100)} disabled={!activeLayer}
            onChange={(e) => liveProp({ opacity: Number(e.target.value) / 100 })} onPointerUp={() => commitLive('Layer opacity')} onKeyUp={() => commitLive('Layer opacity')} aria-label="Layer opacity" />
          <span className="pro-mini-val">{Math.round((activeLayer?.opacity ?? 1) * 100)}%</span>
        </div>
        <div className="pro-field-row">
          <span className="pro-mini-label">Fill</span>
          <input type="range" className="grow" min={0} max={100} value={Math.round((activeLayer?.fillOpacity ?? 1) * 100)} disabled={!activeLayer}
            onChange={(e) => liveProp({ fillOpacity: Number(e.target.value) / 100 })} onPointerUp={() => commitLive('Layer fill')} onKeyUp={() => commitLive('Layer fill')} aria-label="Layer fill opacity" />
          <span className="pro-mini-val">{Math.round((activeLayer?.fillOpacity ?? 1) * 100)}%</span>
        </div>
        <div className="pro-field-row pro-lock-row">
          <span className="pro-mini-label">Lock</span>
          <button type="button" className={`pro-mini ${activeLayer?.lockPixels ? 'active' : ''}`} disabled={!activeLayer} onClick={() => toggleLock('lockPixels')} title="Lock transparent pixels (prevent painting)">Pixels</button>
          <button type="button" className={`pro-mini ${activeLayer?.lockPosition ? 'active' : ''}`} disabled={!activeLayer} onClick={() => toggleLock('lockPosition')} title="Lock layer position">Position</button>
          <button type="button" className={`pro-mini ${activeLayer?.lockAlpha ? 'active' : ''}`} disabled={!activeLayer} onClick={() => toggleLock('lockAlpha')} title="Lock layer alpha channel">Alpha</button>
          <button type="button" className={`pro-mini ${activeLayer?.locked ? 'active' : ''}`} disabled={!activeLayer} onClick={() => toggleLock('locked')} title="Lock all layer editing">{activeLayer?.locked ? <Lock size={11} /> : <Unlock size={11} />}</button>
        </div>
      </div>
      <div className="pro-layer-list" ref={listRef}>
        {roots.length === 0 && <PanelEmpty text="No layers. Create a layer with the + button below." />}
        {roots.map((l) => <LayerRow key={l.id} ctx={ctx} layer={l} depth={0} />)}
      </div>
      <div className="pro-layer-actions" role="toolbar" aria-label="Layer actions">
        <button type="button" className="pro-mini" onClick={ctx.ops.addRaster} title="New Layer"><Plus size={14} /></button>
        <button type="button" className="pro-mini" onClick={ctx.ops.addGroup} title="New Group"><FolderPlus size={14} /></button>
        <button type="button" className="pro-mini" onClick={() => activeLayer && ctx.ops.raise(activeLayer.id)} disabled={!activeLayer} title="Raise Layer"><ArrowUp size={14} /></button>
        <button type="button" className="pro-mini" onClick={() => activeLayer && ctx.ops.lower(activeLayer.id)} disabled={!activeLayer} title="Lower Layer"><ArrowDown size={14} /></button>
        <button type="button" className="pro-mini" onClick={() => activeLayer && ctx.ops.duplicate(activeLayer.id)} disabled={!activeLayer} title="Duplicate Layer"><Copy size={14} /></button>
        <button type="button" className="pro-mini" onClick={() => activeLayer && ctx.ops.mergeDown(activeLayer.id)} disabled={!activeLayer || activeLayer.type === 'group'} title={gimp ? 'Anchor Layer (merge down)' : 'Merge Down'}><Anchor size={14} /></button>
        <button type="button" className="pro-mini danger" onClick={() => activeLayer && ctx.ops.deleteLayer(activeLayer.id)} disabled={!activeLayer} title="Delete Layer"><Trash2 size={14} /></button>
      </div>
    </div>
  );
}

export function ChannelsPanel({ ctx }: { ctx: PanelCtx }) {
  const { doc } = ctx;
  const alphaChannels = doc.alphaChannels || [];
  const composites: { id: string; label: string; bg: string }[] = [
    { id: 'RGB', label: 'RGB', bg: 'linear-gradient(135deg,#ff4d4d 0%,#4dff88 50%,#4d7dff 100%)' },
    { id: 'R', label: 'Red', bg: '#ff4d4d' },
    { id: 'G', label: 'Green', bg: '#4dff88' },
    { id: 'B', label: 'Blue', bg: '#4d7dff' },
  ];
  const view = ctx.channelView || 'RGB';
  const selectedChannel = view.startsWith('sel:') ? view.slice(4) : null;
  return (
    <div className="pro-channels-panel">
      <div className="pro-channel-list">
        {composites.map((c) => (
          <button key={c.id} type="button" className={`pro-channel-row ${view === c.id ? 'active' : ''}`} onClick={() => ctx.ops.setChannelView(c.id)} title={`View ${c.label} channel`}>
            <span className="pro-channel-eye"><Eye size={12} /></span>
            <span className="pro-channel-thumb" style={{ background: c.bg }} />
            <span className="pro-channel-name">{c.label}</span>
          </button>
        ))}
        {alphaChannels.map((ch, i) => (
          <button key={ch.id} type="button" className={`pro-channel-row ${view === `sel:${ch.id}` ? 'active' : ''}`} onClick={() => ctx.ops.setChannelView(`sel:${ch.id}`)} title={`View alpha channel ${ch.name}`}>
            <span className="pro-channel-eye" />
            <span className="pro-channel-thumb pro-alpha-thumb"><img src={ch.src} alt="" draggable={false} /></span>
            <span className="pro-channel-name">{ch.name}<em>Alpha {i + 1}</em></span>
          </button>
        ))}
      </div>
      <div className="pro-channel-hint">Channel view is display-only. Choose RGB to return to the composite.</div>
      <div className="pro-layer-actions" role="toolbar" aria-label="Channel actions">
        <button type="button" className="pro-mini" disabled={!ctx.selection} onClick={ctx.ops.addAlphaFromSelection} title={ctx.selection ? 'Save selection as alpha channel' : 'Make a selection first to save an alpha channel'}><Save size={14} /></button>
        <button type="button" className="pro-mini" disabled={!selectedChannel} onClick={() => selectedChannel && ctx.ops.loadChannelSelection(selectedChannel)} title={selectedChannel ? 'Load channel as selection' : 'Select an alpha channel to load it'}><ArrowRightToLine size={14} /></button>
        <button type="button" className="pro-mini danger" disabled={!selectedChannel} onClick={() => selectedChannel && ctx.ops.deleteChannel(selectedChannel)} title={selectedChannel ? 'Delete alpha channel' : 'Select an alpha channel to delete it'}><Trash2 size={14} /></button>
      </div>
    </div>
  );
}

function pathPreviewPoints(layer: { points: { x: number; y: number }[] }) {
  if (!layer.points.length) return { pts: [], vb: '0 0 1 1' };
  const xs = layer.points.map((p) => p.x), ys = layer.points.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const w = Math.max(1, maxX - minX), h = Math.max(1, maxY - minY);
  const pad = Math.max(w, h) * 0.12;
  return { pts: layer.points.map((p) => `${p.x},${p.y}`), vb: `${minX - pad} ${minY - pad} ${w + pad * 2} ${h + pad * 2}` };
}

export function PathsPanel({ ctx }: { ctx: PanelCtx }) {
  const paths = ctx.doc.paths || [];
  const activeId = ctx.activePathId;
  const active = paths.find((p) => p.id === activeId) || null;
  const workPath = paths.find((p) => p.name === 'Work Path');
  return (
    <div className="pro-paths-panel">
      <div className="pro-channel-list">
        {paths.length === 0 && <PanelEmpty text="No saved paths. Draw with the Pen tool or convert a selection to a path." />}
        {paths.map((p) => {
          const pv = pathPreviewPoints(p);
          return (
            <button key={p.id} type="button" className={`pro-channel-row ${activeId === p.id ? 'active' : ''}`} onClick={() => ctx.setActivePathId(p.id)}
              onDoubleClick={() => { const n = window.prompt('Path name', p.name); if (n && n.trim()) ctx.ops.renamePath(p.id, n.trim()); }}
              title={`${p.name} · ${p.points.length} anchor points. Double-click to rename.`}>
              <span className="pro-channel-eye">{activeId === p.id ? <PenTool size={11} /> : null}</span>
              <span className="pro-channel-thumb pro-path-thumb">
                {p.points.length > 1 ? (
                  <svg viewBox={pv.vb} preserveAspectRatio="xMidYMid meet"><polyline points={pv.pts.join(' ')} fill="none" stroke="#b9c6d6" strokeWidth={Math.max(1, parseFloat(pv.vb.split(' ')[2]) / 22)} /></svg>
                ) : <PenTool size={12} />}
              </span>
              <span className="pro-channel-name">{p.name}<em>{p.points.length} points</em></span>
            </button>
          );
        })}
      </div>
      <div className="pro-layer-actions" role="toolbar" aria-label="Path actions">
        <button type="button" className="pro-mini" onClick={ctx.ops.createPath} title="Create new work path"><FilePlus2 size={14} /></button>
        <button type="button" className="pro-mini" disabled={!ctx.selection} onClick={ctx.ops.selectionToPath} title={ctx.selection ? 'Make Work Path from selection' : 'Make a selection first'}><Component size={14} /></button>
        <button type="button" className="pro-mini" disabled={!active} onClick={() => active && ctx.ops.pathToSelection(active.id)} title={active ? 'Load path as selection' : 'Select a path first'}><Check size={14} /></button>
        <button type="button" className="pro-mini" disabled={!active} onClick={() => active && ctx.ops.fillPath(active.id)} title={active ? 'Fill path with foreground color' : 'Select a path first'}><Layers size={14} /></button>
        <button type="button" className="pro-mini" disabled={!active} onClick={() => active && ctx.ops.strokePath(active.id)} title={active ? 'Stroke path with brush' : 'Select a path first'}><PenTool size={14} /></button>
        <button type="button" className="pro-mini danger" disabled={!active} onClick={() => active ? ctx.ops.deletePath(active.id) : workPath && ctx.ops.deletePath(workPath.id)} title={active ? 'Delete path' : 'Select a path first'}><Trash2 size={14} /></button>
      </div>
    </div>
  );
}

export function HistoryPanel({ ctx }: { ctx: PanelCtx }) {
  const { entries, index, jump } = ctx.history;
  return (
    <div className="pro-history-panel">
      <div className="pro-channel-list">
        {entries.length === 0 && <PanelEmpty text="No history states yet." />}
        {entries.map((e, i) => (
          <button key={i} type="button" className={`pro-channel-row pro-history-row ${i === index ? 'active' : ''} ${i > index ? 'future' : ''}`} onClick={() => jump(i)} title={i === index ? 'Current state' : 'Revert to this state'}>
            <span className="pro-history-step">{i === 0 ? <HistoryIcon size={12} /> : i}</span>
            <span className="pro-channel-name">{e.label}</span>
          </button>
        ))}
      </div>
      <div className="pro-layer-actions" role="toolbar" aria-label="History actions">
        <button type="button" className="pro-mini" onClick={ctx.ops.snapshotDoc} title="New document from current state"><FilePlus2 size={14} /></button>
        <button type="button" className="pro-mini" disabled={index >= entries.length - 1} onClick={() => jump(entries.length - 1)} title="Go to latest state"><ChevronDown size={14} /></button>
      </div>
    </div>
  );
}

export function NavigatorPanel({ ctx }: { ctx: PanelCtx }) {
  const { doc, view, viewport } = ctx;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState<{ left: number; top: number; w: number; h: number }>({ left: 0, top: 0, w: 0, h: 0 });
  const thumbW = 236;
  const scale = Math.min(thumbW / doc.width, 150 / doc.height);
  const tw = Math.max(1, Math.round(doc.width * scale)), th = Math.max(1, Math.round(doc.height * scale));

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    let cancelled = false;
    renderComposite(doc).then((full) => {
      if (cancelled) return;
      const c = el.getContext('2d');
      if (!c) return;
      el.width = tw; el.height = th;
      c.clearRect(0, 0, tw, th);
      c.imageSmoothingEnabled = true;
      c.drawImage(full, 0, 0, tw, th);
    }).catch(() => { /* ignore preview errors for invalid intermediate state */ });
    return () => { cancelled = true; };
  }, [doc, tw, th]);

  useEffect(() => {
    if (!viewport.w || !viewport.h) return;
    const z = view.zoom;
    const visW = viewport.w / z, visH = viewport.h / z;
    const centerX = doc.width / 2 - view.panX / z, centerY = doc.height / 2 - view.panY / z;
    const left = (centerX - visW / 2) * scale, top = (centerY - visH / 2) * scale;
    setBox({ left, top, w: visW * scale, h: visH * scale });
  }, [view.panX, view.panY, view.zoom, viewport.w, viewport.h, doc.width, doc.height, scale]);

  const jump = (e: React.PointerEvent) => {
    const el = canvasRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return;
    ctx.ops.panTo(fx * doc.width, fy * doc.height);
  };
  const zoomPct = Math.round(view.zoom * 100);

  return (
    <div className="pro-navigator-panel">
      <div className="pro-nav-preview-wrap" style={{ width: thumbW, minHeight: 92 }}>
        <div className="pro-nav-frame" style={{ width: tw, height: th }}>
          <div className="pro-checker" />
          <canvas ref={canvasRef} className="pro-nav-canvas" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); jump(e); }} onPointerMove={(e) => { if (e.buttons === 1) jump(e); }} title="Click or drag to pan the document" />
          {viewport.w > 0 && (
            <div className="pro-nav-viewport" style={{ left: box.left, top: box.top, width: Math.max(4, box.w), height: Math.max(4, box.h) }} />
          )}
        </div>
      </div>
      <div className="pro-nav-zoom-row">
        <button type="button" className="pro-mini" onClick={ctx.ops.zoomOut} title="Zoom Out"><ZoomOut size={13} /></button>
        <input type="range" min={1} max={3200} step={1} value={Math.min(3200, Math.max(1, zoomPct))} onChange={(e) => ctx.ops.setZoom(Number(e.target.value) / 100)} aria-label="Zoom" title="Zoom (1%–3200%)" />
        <button type="button" className="pro-mini" onClick={ctx.ops.zoomIn} title="Zoom In"><ZoomIn size={13} /></button>
      </div>
      <div className="pro-nav-bottom">
        <input type="number" className="pro-num" min={1} max={3200} value={zoomPct}
          onChange={(e) => { const v = Number(e.target.value); if (v >= 1 && v <= 3200) ctx.ops.setZoom(v / 100); }} aria-label="Zoom percent" />
        <span>%</span>
        <button type="button" className="pro-mini" onClick={ctx.ops.fitScreen} title="Fit on screen">Fit</button>
        <button type="button" className="pro-mini" onClick={ctx.ops.actualPixels} title="Actual pixels (100%)">1:1</button>
      </div>
    </div>
  );
}

export function InfoPanel({ ctx }: { ctx: PanelCtx }) {
  const { doc, view, cursor, activeLayer, selection } = ctx;
  const bounds = selection ? selectionBounds(selection) : null;
  const mem = doc.width * doc.height * 4 * Math.max(1, doc.layers.length);
  const memLabel = mem > 1024 * 1024 ? `${(mem / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(mem / 1024))} KB`;
  const row = (label: string, value: ReactNode) => <div className="pro-info-row"><span>{label}</span><b>{value}</b></div>;
  return (
    <div className="pro-info-panel">
      <div className="pro-info-section">Document</div>
      {row('Name', doc.name)}
      {row('Dimensions', `${doc.width} × ${doc.height} px`)}
      {row('Resolution', `${doc.resolution} ppi`)}
      {row('Color mode', doc.mode === 'RGB' ? 'RGB 8-bit' : doc.mode)}
      {row('Zoom', `${(view.zoom * 100).toFixed(view.zoom < 0.1 ? 1 : 0)}%`)}
      {row('View rotation', `${(view.rotation || 0).toFixed(1)}°`)}
      {row('Open documents', ctx.docCount)}
      {row('Est. layer memory', memLabel)}
      <div className="pro-info-section">Pointer</div>
      <div className="pro-info-row"><span>Position</span><b>{cursor?.inside ? `${Math.round(cursor.x)}, ${Math.round(cursor.y)} px` : '—'}</b></div>
      <div className="pro-info-row"><span>Sample</span><b>{cursor?.inside && cursor.color ? (<><i className="pro-color-dot" style={{ background: cursor.color }} />{cursor.color.toUpperCase()}</>) : '—'}</b></div>
      <div className="pro-info-section">Selection &amp; layer</div>
      {row('Selection', bounds ? `${bounds.w} × ${bounds.h} px at ${bounds.x}, ${bounds.y}` : 'None')}
      {row('Active layer', activeLayer ? activeLayer.name : 'None')}
      {activeLayer && activeLayer.type !== 'group' && row('Layer box', `${Math.round(activeLayer.x)}, ${Math.round(activeLayer.y)} · ${Math.round(activeLayer.width)} × ${Math.round(activeLayer.height)}`)}
      {activeLayer && activeLayer.type !== 'group' && row('Layer angle', `${(activeLayer.rotation || 0).toFixed(1)}°`)}
      {row('Channels', `${(doc.alphaChannels || []).length} alpha`)}
      {row('Paths', `${(doc.paths || []).length}`)}
    </div>
  );
}

