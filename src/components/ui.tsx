import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  X, Upload, Search, Image as ImageIcon, Film, Music, FileText, Box, File, Sparkles, Loader2, Check, AlertCircle, Inbox, Clock, Play, ArrowLeft,
} from 'lucide-react';
import { api, uploadAsset, formatBytes, kindLabel } from '../lib/api';
import type { Asset } from '../lib/types';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export function Spinner({ size = 16, className = '' }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={cx('spin', className)} aria-hidden />;
}

export function Badge({ children, tone = 'neutral', dot = false }: { children: ReactNode; tone?: 'neutral' | 'green' | 'amber' | 'red' | 'blue' | 'purple' | 'dark'; dot?: boolean }) {
  return (
    <span className={`badge badge-${tone}`}>
      {dot && <span className="badge-dot" />}
      {children}
    </span>
  );
}

// Studio pages get a direct MODUS Hub button in the page header, so every studio
// has a clear way back to the Dashboard even when the top bar is narrow or hidden.
const STUDIO_HUB_PATHS = new Set([
  '/core', '/image', '/image-pro', '/design', '/photo', '/video', '/video-pro',
  '/music-videos', '/music-pro', '/audio', '/captions', '/broadcast', '/streaming', '/vtuber', '/clipper', '/gif', '/converter',
  '/animation', '/workflows',
]);

export function StudioHubLink({ className = '', label = 'MODUS Hub' }: { className?: string; label?: string }) {
  return (
    <Link to="/" className={`btn hub-link ${className}`.trim()} title="Back to MODUS main hub" aria-label="Back to MODUS main hub" onClick={(e) => e.currentTarget.blur()}>
      <ArrowLeft size={14} /><span>{label}</span>
    </Link>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions, icon }: { eyebrow?: string; title: string; subtitle?: string; actions?: ReactNode; icon?: ReactNode }) {
  const { pathname } = useLocation();
  const path = pathname.replace(/\/+$/, '') || '/';
  const showHub = STUDIO_HUB_PATHS.has(path);
  return (
    <div className="page-header">
      <div className="page-header-main">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1 className="page-title">
          {icon && <span className="page-title-icon">{icon}</span>}
          {title}
        </h1>
        {subtitle && <p className="page-sub">{subtitle}</p>}
      </div>
      {(actions || showHub) && (
        <div className="page-actions">
          {showHub && <StudioHubLink />}
          {actions}
        </div>
      )}
    </div>
  );
}

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: string; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal modal-${size}`} role="dialog" aria-modal="true">
        <div className="modal-header">
          <div>
            <div className="modal-title">{title}</div>
            {subtitle && <div className="modal-sub">{subtitle}</div>}
          </div>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon || <Inbox size={24} />}</div>
      <div className="empty-title">{title}</div>
      {text && <div className="empty-text">{text}</div>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function LoadingBlock({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="loading-block">
      <Spinner size={20} />
      <span>{label}</span>
    </div>
  );
}

export function ProgressBar({ value, tone = 'green', showLabel = false }: { value: number; tone?: 'green' | 'amber' | 'red' | 'blue'; showLabel?: boolean }) {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className="progress-wrap">
      <div className="progress-track">
        <div className={`progress-fill progress-${tone}`} style={{ width: `${v}%` }} />
      </div>
      {showLabel && <span className="progress-label">{Math.round(v)}%</span>}
    </div>
  );
}

export function Segmented<T extends string>({ options, value, onChange, size = 'md', className = '' }: { options: { value: T; label: ReactNode; icon?: ReactNode }[]; value: T; onChange: (v: T) => void; size?: 'sm' | 'md'; className?: string }) {
  return (
    <div className={cx('segmented', `segmented-${size}`, className)} role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value} className={cx('segmented-item', value === o.value && 'active')} onClick={() => onChange(o.value)}>
          {o.icon}{o.label}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { value: T; label: ReactNode; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="tabs">
      {tabs.map((t) => (
        <button key={t.value} type="button" className={cx('tab', value === t.value && 'active')} onClick={() => onChange(t.value)}>
          {t.label}
          {t.count !== undefined && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function RangeField({ label, value, min, max, step = 1, onChange, suffix = '', disabled = false }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; suffix?: string; disabled?: boolean }) {
  return (
    <label className={cx('field range-field', disabled && 'disabled')}>
      <div className="range-head">
        <span className="label">{label}</span>
        <span className="range-value mono">{typeof value === 'number' ? Math.round(value * 100) / 100 : value}{suffix}</span>
      </div>
      <input className="range" type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: string }) {
  return (
    <label className="toggle-row">
      <button type="button" role="switch" aria-checked={checked} className={cx('toggle', checked && 'on')} onClick={() => onChange(!checked)}>
        <span className="toggle-knob" />
      </button>
      <span>
        <span className="toggle-label">{label}</span>
        {hint && <span className="toggle-hint">{hint}</span>}
      </span>
    </label>
  );
}

export function KindIcon({ kind, size = 16 }: { kind: string; size?: number }) {
  if (kind === 'image') return <ImageIcon size={size} />;
  if (kind === 'video') return <Film size={size} />;
  if (kind === 'audio') return <Music size={size} />;
  if (kind === 'gif') return <Sparkles size={size} />;
  if (kind === 'subtitle') return <FileText size={size} />;
  if (kind === 'model') return <Box size={size} />;
  return <File size={size} />;
}

export function AssetThumb({ asset, className = '', showKind = false, contain = false }: { asset: Asset | null | undefined; className?: string; showKind?: boolean; contain?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [asset?.id, asset?.updated_at]);
  if (!asset) return <div className={cx('asset-thumb asset-thumb-empty', className)}><File size={22} /></div>;
  const isImageLike = asset.kind === 'image' || asset.kind === 'gif';
  const showImg = !failed && ((isImageLike) || asset.hasThumb);
  return (
    <div className={cx('asset-thumb', contain && 'contain', className)}>
      {showImg ? (
        <img src={asset.thumbUrl} alt={asset.name} loading="lazy" onError={() => setFailed(true)} style={contain ? { objectFit: 'contain' } : undefined} />
      ) : (
        <div className={`asset-thumb-fallback fallback-${asset.kind}`}>
          <KindIcon kind={asset.kind} size={26} />
          <span>{kindLabel(asset.kind)}</span>
        </div>
      )}
      {showKind && <span className="asset-kind-pill"><KindIcon kind={asset.kind} size={12} />{kindLabel(asset.kind)}</span>}
      {asset.kind === 'video' && <span className="asset-play-pill"><Play size={12} fill="currentColor" /></span>}
    </div>
  );
}

export function AssetPicker({
  open, onClose, onPick, kinds, multiple = false, title = 'Choose an asset', projectId, allowUpload = true,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (assets: Asset[]) => void;
  kinds?: string[];
  multiple?: boolean;
  title?: string;
  projectId?: string | null;
  allowUpload?: boolean;
}) {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(false);
  const [kind, setKind] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setSelected([]);
    setQuery('');
    setKind('all');
    setUploadError('');
    setLoading(true);
    const params = new URLSearchParams({ limit: '300' });
    if (projectId) params.set('projectId', projectId);
    api(`/api/assets?${params.toString()}`)
      .then((d) => setAssets(d.assets || []))
      .catch((e) => setUploadError(e.message))
      .finally(() => setLoading(false));
  }, [open, projectId]);

  const tabs = useMemo(() => {
    const base = kinds?.length ? ['all', ...kinds] : ['all', 'image', 'video', 'audio', 'gif', 'subtitle'];
    return base;
  }, [kinds]);

  const filtered = useMemo(() => {
    return assets.filter((a) => {
      if (kind !== 'all' && a.kind !== kind) return false;
      if (kinds?.length && kind === 'all' && !kinds.includes(a.kind)) return false;
      if (query && !`${a.name} ${a.tags.join(' ')}`.toLowerCase().includes(query.toLowerCase())) return false;
      return true;
    });
  }, [assets, kind, query, kinds]);

  const toggle = (id: string) => {
    if (multiple) setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
    else setSelected([id]);
  };

  const confirm = () => {
    const picked = filtered.filter((a) => selected.includes(a.id));
    const allPicked = picked.length ? picked : assets.filter((a) => selected.includes(a.id));
    if (!allPicked.length) return;
    onPick(allPicked);
    onClose();
  };

  const handleUpload = async (files: FileList | null) => {
    const list = Array.from(files || []);
    if (!list.length) return;
    setUploading(true); setUploadPct(0); setUploadError('');
    try {
      // In multiple mode several files upload one after another and all land in the selection.
      for (let i = 0; i < list.length; i++) {
        const { asset } = await uploadAsset(list[i], {
          projectId: projectId || null, tags: ['uploaded'], source: 'studio-upload',
          onProgress: (p) => setUploadPct(((i + p / 100) / list.length) * 100),
        });
        setAssets((a) => [asset, ...a]);
        if (multiple) setSelected((s) => (s.includes(asset.id) ? s : [...s, asset.id]));
        else { onPick([asset]); onClose(); break; }
      }
    } catch (e: any) {
      setUploadError(e.message || 'Upload failed.');
    } finally {
      setUploading(false);
      setUploadPct(0);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={title} subtitle={projectId ? 'Showing assets in the selected project and shared library.' : 'All assets you can access.'} size="xl"
      footer={
        <>
          <div className="muted" style={{ marginRight: 'auto' }}>{selected.length ? `${selected.length} selected` : multiple ? 'Select one or more assets' : 'Select an asset'}</div>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!selected.length} onClick={confirm}><Check size={15} />Use selection</button>
        </>
      }>
      <div className="picker-toolbar">
        <div className="search-box grow"><Search size={15} /><input className="input" placeholder="Search assets…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
        {allowUpload && (
          <>
            <input ref={fileRef} type="file" hidden multiple={multiple} onChange={(e) => handleUpload(e.target.files)} />
            <button className="btn" onClick={() => fileRef.current?.click()} disabled={uploading}>{uploading ? <Spinner /> : <Upload size={15} />}{uploading ? `Uploading ${uploadPct}%` : 'Upload'}</button>
          </>
        )}
      </div>
      <div className="picker-tabs">
        {tabs.map((t) => (
          <button key={t} className={cx('chip', kind === t && 'active')} onClick={() => setKind(t)}>{t === 'all' ? 'All' : kindLabel(t)}</button>
        ))}
      </div>
      {uploadError && <div className="inline-error"><AlertCircle size={14} />{uploadError}</div>}
      {loading ? <LoadingBlock label="Loading library…" /> : filtered.length === 0 ? (
        <EmptyState icon={<ImageIcon size={22} />} title="No assets here" text="Upload a file or change the filter." />
      ) : (
        <div className="picker-grid">
          {filtered.map((a) => (
            <button key={a.id} type="button" className={cx('picker-card', selected.includes(a.id) && 'selected')} onClick={() => toggle(a.id)} onDoubleClick={() => { if (!multiple) { onPick([a]); onClose(); } }}>
              <AssetThumb asset={a} className="picker-thumb" showKind />
              <div className="picker-meta">
                <div className="picker-name" title={a.name}>{a.name}</div>
                <div className="picker-sub">{formatBytes(a.size)} · {a.ext?.toUpperCase() || 'FILE'}</div>
              </div>
              {selected.includes(a.id) && <span className="picker-check"><Check size={13} /></span>}
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

export function InfoNote({ children, tone = 'neutral', icon }: { children: ReactNode; tone?: 'neutral' | 'green' | 'amber' | 'red' | 'blue'; icon?: ReactNode }) {
  return (
    <div className={`info-note info-${tone}`}>
      <span className="info-icon">{icon || <AlertCircle size={15} />}</span>
      <div>{children}</div>
    </div>
  );
}

export function Metric({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: string; tone?: string }) {
  return (
    <div className="metric">
      <div className="metric-label">{label}</div>
      <div className={cx('metric-value', tone && `tone-${tone}`)}>{value}</div>
      {sub && <div className="metric-sub">{sub}</div>}
    </div>
  );
}

export function TimeBadge({ children }: { children: ReactNode }) {
  return <span className="time-badge"><Clock size={12} />{children}</span>;
}
