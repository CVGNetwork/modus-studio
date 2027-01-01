import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Images, Upload, Search, RefreshCw, FolderPlus, Folder, X, Check, Trash2, Copy, Download, Pencil, History, RotateCcw,
  Film, Scissors, Captions, ImagePlay, RefreshCw as ConvertIcon, AudioLines, Disc3, SlidersHorizontal, PenTool, ArrowRight,
  AlertTriangle, Layers, Clock, Play, FileText, Info, Plus, Save, ExternalLink,
} from 'lucide-react';
import { PageHeader, Badge, Modal, AssetThumb, EmptyState, Spinner, InfoNote, ProgressBar, cx } from '../components/ui';
import { api, uploadAsset, formatBytes, timeAgo, formatDate, kindLabel } from '../lib/api';
import { useAuth, useToast, useWorkspace } from '../lib/store';
import type { Asset, Folder as FolderType } from '../lib/types';
import '../styles/workspace.css';

const KINDS = ['image', 'video', 'audio', 'gif', 'subtitle', 'model', 'other'];

function usageLinks(a: Asset, projectId: string | null): { to: string; label: string; icon: any; onClick?: () => void }[] {
  const pid = a.project_id || projectId || '';
  const q = pid ? `project=${pid}&` : '';
  const out: { to: string; label: string; icon: any; onClick?: () => void }[] = [];
  if (a.kind === 'image' || a.kind === 'gif') {
    out.push({ to: `/photo?${q}asset=${a.id}`, label: 'Photo Studio', icon: SlidersHorizontal });
    out.push({ to: `/design?${q}asset=${a.id}`, label: 'Design Studio', icon: PenTool });
    out.push({ to: `/converter`, label: 'Convert', icon: ConvertIcon });
  }
  if (a.kind === 'video') {
    out.push({ to: '/editor', label: 'Send to Editor', icon: Film, onClick: () => { try { localStorage.setItem('modus.editor.pending', JSON.stringify({ assetId: a.id, name: a.name, at: Date.now() })); } catch {} } });
    out.push({ to: `/clipper${pid ? `?${q.slice(0, -1)}` : ''}`, label: 'Auto Clipper', icon: Scissors });
    out.push({ to: `/captions?asset=${a.id}${pid ? `&project=${pid}` : ''}`, label: 'Captions', icon: Captions });
    out.push({ to: '/gif', label: 'GIF Studio', icon: ImagePlay });
    out.push({ to: '/converter', label: 'Convert', icon: ConvertIcon });
  }
  if (a.kind === 'audio') {
    out.push({ to: `/audio?asset=${a.id}${pid ? `&project=${pid}` : ''}`, label: 'Audio Editor', icon: AudioLines });
    out.push({ to: '/music-videos', label: 'Music Video Studio', icon: Disc3 });
    out.push({ to: `/captions?asset=${a.id}${pid ? `&project=${pid}` : ''}`, label: 'Captions', icon: Captions });
    out.push({ to: '/converter', label: 'Convert', icon: ConvertIcon });
  }
  if (a.kind === 'subtitle') {
    out.push({ to: '/captions', label: 'Caption Studio', icon: Captions });
    out.push({ to: '/converter', label: 'Convert', icon: ConvertIcon });
  }
  return out;
}

export default function Assets() {
  const navigate = useNavigate();
  const { user, isAdmin, canWrite } = useAuth();
  const toast = useToast();
  const { projects, activeProjectId, refreshProjects } = useWorkspace();

  const [assets, setAssets] = useState<Asset[]>([]);
  const [folders, setFolders] = useState<FolderType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [folderId, setFolderId] = useState('');
  const [sort, setSort] = useState('recent');
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const [uploadTarget, setUploadTarget] = useState<string>(activeProjectId || '');
  const [uploading, setUploading] = useState(false);
  const [uploadCount, setUploadCount] = useState({ done: 0, total: 0, failed: 0 });
  const [uploadProgress, setUploadProgress] = useState<{ name: string; pct: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [bulkProject, setBulkProject] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ asset: Asset; versions: any[] } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editName, setEditName] = useState('');
  const [editProject, setEditProject] = useState('');
  const [editFolder, setEditFolder] = useState('');
  const [editTags, setEditTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [versionNote, setVersionNote] = useState('');
  const [versionUploading, setVersionUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const versionFileRef = useRef<HTMLInputElement>(null);
  const searchTimer = useRef<any>(null);

  useEffect(() => {
    if (uploadTarget === '' && activeProjectId) setUploadTarget(activeProjectId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProjectId]);

  const loadFolders = useCallback(async () => {
    try {
      const d = await api('/api/folders');
      setFolders(d.folders || []);
    } catch {}
  }, []);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ limit: '400' });
      if (q.trim()) params.set('q', q.trim());
      if (kind) params.set('kind', kind);
      if (projectFilter) params.set('projectId', projectFilter);
      if (folderId) params.set('folderId', folderId);
      if (sort === 'name' || sort === 'size') params.set('sort', sort);
      const d = await api(`/api/assets?${params.toString()}`);
      setAssets(d.assets || []);
      setError('');
    } catch (e: any) {
      setError(e?.message || 'Could not load the asset library.');
    } finally {
      setLoading(false);
    }
  }, [q, kind, projectFilter, folderId, sort]);

  useEffect(() => {
    loadFolders();
  }, [loadFolders]);

  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(searchTimer.current);
  }, [load, q]);

  useEffect(() => {
    setSelected(new Set());
  }, [q, kind, projectFilter, folderId, sort]);

  const projectName = (id?: string | null) => projects.find((p) => p.id === id)?.name || '';
  const folderName = (id?: string | null) => folders.find((f) => f.id === id)?.name || '';

  const refreshAll = async () => {
    await Promise.all([load(), loadFolders(), refreshProjects()]);
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || !files.length) return;
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    const list = Array.from(files);
    setUploading(true);
    setUploadCount({ done: 0, total: list.length, failed: 0 });
    setUploadProgress({ name: list[0]?.name || '', pct: 0 });
    let failed = 0;
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      setUploadProgress({ name: f.name, pct: 0 });
      try {
        await uploadAsset(f, {
          projectId: uploadTarget || null, folderId: folderId || null, tags: ['uploaded'], source: 'asset-library',
          onProgress: (p) => setUploadProgress({ name: f.name, pct: p }),
        });
      } catch (e: any) {
        failed++;
        toast.error(`${f.name}: ${e?.message || 'Upload failed.'}`);
      }
      setUploadCount({ done: i + 1, total: list.length, failed });
    }
    setUploading(false);
    setUploadProgress(null);
    if (fileRef.current) fileRef.current.value = '';
    const uploaded = list.length - failed;
    if (uploaded > 0) toast.success(`Uploaded ${uploaded} of ${list.length} file(s) to the library.`);
    await refreshAll();
  };

  const createFolder = async () => {
    const name = newFolderName.trim();
    if (!name) return;
    try {
      await api('/api/folders', { body: { name } });
      setNewFolderName('');
      setNewFolderOpen(false);
      toast.success(`Folder "${name}" created.`);
      loadFolders();
    } catch (e: any) {
      toast.error(e?.message || 'Could not create the folder.');
    }
  };

  const deleteFolder = async (f: FolderType) => {
    if (!window.confirm(`Delete folder "${f.name}"? Assets inside it stay in the library.`)) return;
    try {
      await api(`/api/folders/${f.id}`, { method: 'DELETE' });
      if (folderId === f.id) setFolderId('');
      toast.success('Folder deleted.');
      refreshAll();
    } catch (e: any) {
      toast.error(e?.message || 'Could not delete the folder.');
    }
  };

  const toggleSelect = (id: string) => {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };

  const bulkMove = async () => {
    if (!selected.size || !bulkProject) return;
    setBulkBusy(true);
    const target = bulkProject === 'none' ? null : bulkProject;
    let ok = 0;
    for (const id of Array.from(selected)) {
      try {
        await api(`/api/assets/${id}`, { method: 'PATCH', body: { projectId: target } });
        ok++;
      } catch (e: any) {
        toast.error(e?.message || 'Move failed.');
      }
    }
    setBulkBusy(false);
    setBulkProject('');
    toast.success(`Moved ${ok} asset(s).`);
    setSelected(new Set());
    refreshAll();
  };

  const bulkDelete = async () => {
    if (!selected.size) return;
    if (!window.confirm(`Delete ${selected.size} selected asset(s)? This cannot be undone. Files and their versions are removed from MODUS storage.`)) return;
    setBulkBusy(true);
    let ok = 0;
    for (const id of Array.from(selected)) {
      try {
        await api(`/api/assets/${id}`, { method: 'DELETE' });
        ok++;
      } catch (e: any) {
        toast.error(e?.message || 'Delete failed.');
      }
    }
    setBulkBusy(false);
    toast.success(`Deleted ${ok} asset(s).`);
    setSelected(new Set());
    refreshAll();
  };

  const openDetail = async (id: string) => {
    setDetailId(id);
    setDetail(null);
    setDetailLoading(true);
    setTagInput('');
    setVersionNote('');
    try {
      const d = await api(`/api/assets/${id}`);
      setDetail(d);
      setEditName(d.asset.name);
      setEditProject(d.asset.project_id || '');
      setEditFolder(d.asset.folder_id || '');
      setEditTags(d.asset.tags || []);
    } catch (e: any) {
      toast.error(e?.message || 'Could not open the asset.');
      setDetailId(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const closeDetail = () => {
    setDetailId(null);
    setDetail(null);
  };

  const saveDetail = async () => {
    if (!detail) return;
    if (!editName.trim()) { toast.error('Asset name is required.'); return; }
    setSaving(true);
    try {
      await api(`/api/assets/${detail.asset.id}`, { method: 'PATCH', body: { name: editName.trim(), projectId: editProject || null, folderId: editFolder || null, tags: editTags } });
      toast.success('Asset details saved.');
      await openDetail(detail.asset.id);
      await refreshAll();
    } catch (e: any) {
      toast.error(e?.message || 'Could not save the asset.');
    } finally {
      setSaving(false);
    }
  };

  const duplicateAsset = async (a: Asset) => {
    try {
      const d = await api(`/api/assets/${a.id}/duplicate`, { body: {} });
      toast.success(`Created "${d.asset.name}".`);
      if (detailId === a.id) await openDetail(d.asset.id);
      await refreshAll();
    } catch (e: any) {
      toast.error(e?.message || 'Could not duplicate the asset.');
    }
  };

  const deleteAsset = async (a: Asset) => {
    if (!window.confirm(`Delete "${a.name}"? This removes the file and all versions from MODUS storage.`)) return;
    setDeleting(true);
    try {
      await api(`/api/assets/${a.id}`, { method: 'DELETE' });
      toast.success('Asset deleted.');
      if (detailId === a.id) closeDetail();
      await refreshAll();
    } catch (e: any) {
      toast.error(e?.message || 'Could not delete the asset.');
    } finally {
      setDeleting(false);
    }
  };

  const addTag = () => {
    const parts = tagInput.split(',').map((t) => t.trim()).filter(Boolean);
    if (!parts.length) return;
    setEditTags((t) => Array.from(new Set([...t, ...parts])).slice(0, 30));
    setTagInput('');
  };

  const uploadVersion = async (file: File | undefined) => {
    if (!file || !detail) return;
    setVersionUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file, file.name);
      fd.append('note', versionNote.trim() || `Uploaded ${file.name}`);
      await api(`/api/assets/${detail.asset.id}/versions`, { form: fd });
      toast.success('New version uploaded.');
      setVersionNote('');
      await openDetail(detail.asset.id);
      await refreshAll();
    } catch (e: any) {
      toast.error(e?.message || 'Version upload failed.');
    } finally {
      setVersionUploading(false);
      if (versionFileRef.current) versionFileRef.current.value = '';
    }
  };

  const restoreVersion = async (vid: string, version: number) => {
    if (!detail) return;
    if (!window.confirm(`Restore ${detail.asset.name} to version ${version}? The current file is kept as a version first.`)) return;
    try {
      await api(`/api/assets/${detail.asset.id}/versions/${vid}/restore`, { body: {} });
      toast.success(`Restored to version ${version}.`);
      await openDetail(detail.asset.id);
      await refreshAll();
    } catch (e: any) {
      toast.error(e?.message || 'Could not restore the version.');
    }
  };

  const canDelete = (a: Asset) => Boolean(user && (isAdmin || a.owner_id === user.id));
  const a = detail?.asset || null;
  const activeFilters = Boolean(q || kind || projectFilter || folderId || sort !== 'recent');

  const preview = useMemo(() => {
    if (!a) return null;
    if (a.kind === 'image' || a.kind === 'gif') return <div className="detail-preview"><img src={a.fileUrl} alt={a.name} /></div>;
    if (a.kind === 'video') return <div className="detail-preview"><video src={a.fileUrl} controls playsInline preload="metadata" /></div>;
    if (a.kind === 'audio') return <div className="detail-preview" style={{ padding: 22 }}><audio src={a.fileUrl} controls preload="metadata" data-np-title={a.name} data-np-source="Media" data-np-kind={`${(a.ext || 'audio').toUpperCase()} asset`} /></div>;
    return (
      <div className="detail-preview">
        <div className="col center gap-8" style={{ padding: 26, color: 'var(--muted)' }}>
          <FileText size={30} />
          <div className="fs-13">{kindLabel(a.kind)} file · {a.ext?.toUpperCase()}</div>
          <a className="btn btn-sm" href={`/api/assets/${a.id}/download`}><Download size={13} />Download to view</a>
        </div>
      </div>
    );
  }, [a]);

  return (
    <div className="page">
      <PageHeader
        eyebrow="All uploaded content"
        title="Media"
        icon={<Images size={20} />}
        subtitle="Every image, video, audio file, GIF, subtitle and export you uploaded or generated. Use files in any studio, or delete files you no longer need with the trash button."
        actions={
          <>
            <button className="btn" onClick={() => { setLoading(true); refreshAll(); }}><RefreshCw size={15} />Refresh</button>
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => handleFiles(e.target.files)} />
            <button className="btn btn-primary" onClick={() => fileRef.current?.click()} disabled={uploading || !canWrite}>
              {uploading ? <Spinner size={15} /> : <Upload size={15} />}
              {uploading ? `Uploading ${Math.min(uploadCount.done + 1, uploadCount.total)}/${uploadCount.total} · ${Math.round(uploadProgress?.pct || 0)}%` : 'Upload files'}
            </button>
          </>
        }
      />

      {error && <InfoNote tone="red">{error}</InfoNote>}

      <div className="card card-pad col gap-12">
        <div className="lib-toolbar">
          <div className="search-box"><Search size={15} /><input className="input" placeholder="Search by name, tag or source…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <select className="select" style={{ width: 170 }} value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} aria-label="Filter by project">
            <option value="">All projects</option>
            <option value="none">No project</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select className="select" style={{ width: 150 }} value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort assets">
            <option value="recent">Newest first</option>
            <option value="name">Name A–Z</option>
            <option value="size">Largest first</option>
          </select>
          {activeFilters && (
            <button className="btn btn-ghost" onClick={() => { setQ(''); setKind(''); setProjectFilter(''); setFolderId(''); setSort('recent'); }}><X size={14} />Clear filters</button>
          )}
        </div>
        <div className="row gap-6 wrap">
          <button className={cx('chip', !kind && 'active')} onClick={() => setKind('')}>All types</button>
          {KINDS.map((k) => (
            <button key={k} className={cx('chip', kind === k && 'active')} onClick={() => setKind(k)}>{kindLabel(k)}</button>
          ))}
        </div>
        <div className="folder-strip">
          <span className="row gap-4 fs-11 dim" style={{ marginRight: 4 }}><Folder size={13} />FOLDERS</span>
          <button className={cx('chip', !folderId && 'active')} onClick={() => setFolderId('')}>All</button>
          {folders.map((f) => (
            <span key={f.id} className="row gap-4">
              <button className={cx('chip', folderId === f.id && 'active')} onClick={() => setFolderId(f.id)}>
                <Folder size={12} />{f.name}<span className="dim">· {f.asset_count ?? 0}</span>
              </button>
              {canWrite && <button className="chip-x" onClick={() => deleteFolder(f)} title={`Delete folder ${f.name}`} aria-label={`Delete folder ${f.name}`}><X size={10} /></button>}
            </span>
          ))}
          {canWrite && (
            newFolderOpen ? (
              <span className="row gap-4">
                <input className="input input-sm" style={{ width: 150 }} placeholder="Folder name" value={newFolderName} autoFocus onChange={(e) => setNewFolderName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') createFolder(); if (e.key === 'Escape') setNewFolderOpen(false); }} />
                <button className="btn btn-sm btn-primary" onClick={createFolder} disabled={!newFolderName.trim()}><Check size={13} /></button>
                <button className="btn btn-sm btn-ghost" onClick={() => setNewFolderOpen(false)}><X size={13} /></button>
              </span>
            ) : (
              <button className="chip" onClick={() => setNewFolderOpen(true)}><FolderPlus size={12} />New folder</button>
            )
          )}
        </div>
        <div className="divider" style={{ margin: '2px 0' }} />
        <div className="lib-toolbar">
          <span className="label">Upload into</span>
          <select className="select input-sm" style={{ width: 230 }} value={uploadTarget} onChange={(e) => setUploadTarget(e.target.value)} aria-label="Upload destination project">
            <option value="">No project (shared library)</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {folderId && <Badge tone="green"><Folder size={11} />{folderName(folderId)}</Badge>}
          {uploading && <span className="fs-12 muted">Uploading {Math.min(uploadCount.done + 1, uploadCount.total)}/{uploadCount.total}… {uploadCount.failed ? `(${uploadCount.failed} failed)` : ''}</span>}
          {!canWrite && <span className="fs-12 warn-text">Read-only account: upload and edits are disabled.</span>}
          <span className="toolbar-spacer" />
          <span className="fs-12 dim">{assets.length} asset{assets.length === 1 ? '' : 's'}</span>
        </div>
        <div className="field-hint">
          Uploads use resumable 32 MB chunks written straight to disk, so 1–3 hour recordings work and a dropped connection resumes from the last saved chunk. The size limit is set by <span className="mono">MODUS_MAX_UPLOAD_GB</span> on the server (default 25 GB per file). You can also <Link to="/social#recording-imports" className="accent">import recordings from YouTube or Twitch in Social Publisher</Link>.
        </div>
        {uploading && (
          <div className="asset-upload-progress" role="status" aria-live="polite">
            <div className="row between gap-10 wrap">
              <span className="fs-12 row gap-6"><Spinner size={12} /><span>Uploading file {Math.min(uploadCount.done + 1, uploadCount.total)} of {uploadCount.total}: <strong className="truncate" title={uploadProgress?.name}>{uploadProgress?.name || '…'}</strong></span></span>
              <span className="mono-small">{Math.round(uploadProgress?.pct || 0)}%{uploadCount.failed ? ` · ${uploadCount.failed} failed` : ''}</span>
            </div>
            <ProgressBar value={uploadProgress?.pct || 0} />
            <span className="field-hint">Keep this tab open until the upload finishes. Large footage is sent in 32 MB chunks, written to disk and retried automatically if the connection drops.</span>
          </div>
        )}
      </div>

      {selected.size > 0 && (
        <div className="bulk-bar">
          <span className="fs-13 fw-600">{selected.size} selected</span>
          <button className="btn btn-sm btn-ghost" onClick={() => setSelected(new Set())}>Clear</button>
          <div className="divider-v" style={{ height: 22 }} />
          <select className="select input-sm" style={{ width: 210 }} value={bulkProject} onChange={(e) => setBulkProject(e.target.value)} aria-label="Move selected to project">
            <option value="">Move to project…</option>
            <option value="none">No project (shared library)</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button className="btn btn-sm btn-soft" onClick={bulkMove} disabled={!bulkProject || bulkBusy}>{bulkBusy ? <Spinner size={13} /> : <Folder size={13} />}Move</button>
          <button className="btn btn-sm btn-danger" onClick={bulkDelete} disabled={bulkBusy}><Trash2 size={13} />Delete</button>
        </div>
      )}

      {loading ? (
        <div className="loading-block"><Spinner size={20} /><span>Loading library…</span></div>
      ) : !assets.length ? (
        <EmptyState
          icon={<Images size={24} />}
          title={activeFilters ? 'No assets match these filters' : 'Your library is empty'}
          text={activeFilters ? 'Change the search, type, project or folder filter.' : 'Upload music, footage, images and references. Generated results from the studios are saved here automatically.'}
          action={activeFilters ? <button className="btn" onClick={() => { setQ(''); setKind(''); setProjectFilter(''); setFolderId(''); setSort('recent'); }}>Clear filters</button> : <button className="btn btn-primary" onClick={() => fileRef.current?.click()} disabled={!canWrite}><Upload size={15} />Upload files</button>}
        />
      ) : (
        <div className="asset-grid">
          {assets.map((asset) => {
            const isSel = selected.has(asset.id);
            return (
              <div key={asset.id} className={cx('asset-card asset-wrap', isSel && 'selected', !canWrite && 'no-select')} style={{ cursor: 'pointer' }}>
                <button
                  className={cx('asset-select', isSel && 'on')}
                  onClick={(e) => { e.stopPropagation(); toggleSelect(asset.id); }}
                  title={isSel ? 'Deselect' : 'Select asset'}
                  aria-label={isSel ? 'Deselect asset' : 'Select asset'}
                  aria-pressed={isSel}
                >{isSel && <Check size={13} />}</button>
                {canDelete(asset) && (
                  <button
                    type="button"
                    className="asset-trash"
                    title={`Delete ${asset.name}`}
                    aria-label={`Delete ${asset.name}`}
                    disabled={deleting}
                    onClick={(e) => { e.stopPropagation(); deleteAsset(asset); }}
                  >
                    {deleting ? <Spinner size={13} /> : <Trash2 size={13} />}
                  </button>
                )}
                <div onClick={() => openDetail(asset.id)} onKeyDown={(e) => { if (e.key === 'Enter') openDetail(asset.id); }} role="button" tabIndex={0} aria-label={`Open ${asset.name}`}>
                  <AssetThumb asset={asset} showKind />
                  <div className="asset-info">
                    <div className="asset-name" title={asset.name}>{asset.name}</div>
                    <div className="asset-meta">
                      <span>{formatBytes(asset.size)}</span><span>·</span><span>{asset.ext?.toUpperCase()}</span>{asset.version > 1 && <><span>·</span><span>v{asset.version}</span></>}
                    </div>
                    {(asset.project_id || (asset.tags || []).length > 0) && (
                      <div className="asset-tags">
                        {asset.project_id && projectName(asset.project_id) && <span className="tag" style={{ color: 'var(--accent)' }}>{projectName(asset.project_id)}</span>}
                        {asset.folder_id && folderName(asset.folder_id) && <span className="tag"><Folder size={9} style={{ verticalAlign: -1 }} /> {folderName(asset.folder_id)}</span>}
                        {(asset.tags || []).slice(0, 3).map((t) => <span key={t} className="tag">{t}</span>)}
                        {(asset.tags || []).length > 3 && <span className="tag">+{(asset.tags || []).length - 3}</span>}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(detailId)}
        onClose={closeDetail}
        title={a ? a.name : 'Asset'}
        subtitle={a ? `${kindLabel(a.kind)} · ${a.ext?.toUpperCase()} · ${formatBytes(a.size)} · version ${a.version} · ${timeAgo(a.updated_at)}` : undefined}
        size="xl"
        footer={
          a ? (
            <>
              {canDelete(a) && <button className="btn btn-danger" style={{ marginRight: 'auto' }} onClick={() => deleteAsset(a)} disabled={deleting}>{deleting ? <Spinner size={14} /> : <Trash2 size={14} />}Delete</button>}
              <button className="btn" onClick={() => duplicateAsset(a)} disabled={!canWrite}><Copy size={14} />Duplicate</button>
              <a className="btn" href={`/api/assets/${a.id}/download`}><Download size={14} />Download</a>
              {canWrite && <button className="btn btn-primary" onClick={saveDetail} disabled={saving || !editName.trim()}>{saving ? <Spinner size={14} /> : <Save size={14} />}Save details</button>}
            </>
          ) : undefined
        }
      >
        {detailLoading ? (
          <div className="loading-block"><Spinner size={20} /><span>Opening asset…</span></div>
        ) : detail && a ? (
          <>
            {preview}
            <div className="row gap-6 wrap">
              <Badge tone="green">{kindLabel(a.kind)}</Badge>
              <Badge tone="neutral">Source: {a.source || 'upload'}</Badge>
              {a.version > 1 && <Badge tone="purple">v{a.version}</Badge>}
              {a.meta?.width && a.meta?.height && <Badge tone="blue">{a.meta.width}×{a.meta.height}</Badge>}
              {a.meta?.duration && <Badge tone="blue">{Number(a.meta.duration).toFixed(1)}s</Badge>}
            </div>

            {usageLinks(a, activeProjectId || null).length > 0 && (
              <div>
                <div className="label mb-6">Use this asset in</div>
                <div className="row gap-6 wrap">
                  {usageLinks(a, activeProjectId || null).map((u) => {
                    const Icon = u.icon;
                    return (
                      <button key={u.to + u.label} className="btn btn-sm" onClick={() => { u.onClick?.(); closeDetail(); navigate(u.to); }}>
                        <Icon size={14} />{u.label}<ArrowRight size={12} />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="divider" style={{ margin: '2px 0' }} />
            <div className="form-grid">
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label className="label" htmlFor="asset-name">Name</label>
                <input id="asset-name" className="input" value={editName} onChange={(e) => setEditName(e.target.value)} disabled={!canWrite} />
              </div>
              <div className="field">
                <label className="label" htmlFor="asset-project">Project</label>
                <select id="asset-project" className="select" value={editProject} onChange={(e) => setEditProject(e.target.value)} disabled={!canWrite}>
                  <option value="">No project (shared library)</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label className="label" htmlFor="asset-folder">Folder</label>
                <select id="asset-folder" className="select" value={editFolder} onChange={(e) => setEditFolder(e.target.value)} disabled={!canWrite}>
                  <option value="">No folder</option>
                  {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label className="label" htmlFor="asset-tags">Tags</label>
                <div className="tag-input-row">
                  {editTags.map((t) => (
                    <span key={t} className="chip chip-removable" style={{ padding: '3px 5px 3px 9px', fontSize: 11.5 }}>{t}
                      <button className="chip-x" type="button" disabled={!canWrite} onClick={() => setEditTags((x) => x.filter((y) => y !== t))} aria-label={`Remove tag ${t}`}><X size={10} /></button>
                    </span>
                  ))}
                  <input
                    id="asset-tags"
                    value={tagInput}
                    disabled={!canWrite}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(); } }}
                    onBlur={addTag}
                    placeholder={editTags.length ? 'Add tag…' : 'Type a tag and press Enter'}
                  />
                </div>
              </div>
            </div>

            {Object.keys(a.meta || {}).length > 0 && (
              <details>
                <summary className="fs-12 muted" style={{ cursor: 'pointer' }}>Generation metadata</summary>
                <pre className="pre-wrap fs-11 mono" style={{ marginTop: 8, padding: 10, borderRadius: 9, background: '#0a0e0b', border: '1px solid var(--line)', color: 'var(--text-2)', maxHeight: 180, overflow: 'auto' }}>{JSON.stringify(a.meta, null, 2)}</pre>
              </details>
            )}

            <div className="divider" style={{ margin: '2px 0' }} />
            <div>
              <div className="panel-title"><h3><History size={15} />Version history</h3><span className="mono-small">{detail.versions.length} version{detail.versions.length === 1 ? '' : 's'}</span></div>
              {canWrite && (
                <div className="form-row mb-12">
                  <input ref={versionFileRef} type="file" hidden onChange={(e) => uploadVersion(e.target.files?.[0])} />
                  <input className="input grow" style={{ minWidth: 180 }} placeholder="Version note (optional)" value={versionNote} onChange={(e) => setVersionNote(e.target.value)} />
                  <button className="btn" onClick={() => versionFileRef.current?.click()} disabled={versionUploading}>{versionUploading ? <Spinner size={14} /> : <Upload size={14} />}Upload new version</button>
                </div>
              )}
              <div className="col gap-8">
                {detail.versions.map((v: any, i: number) => {
                  const current = i === 0;
                  return (
                    <div key={v.id} className="version-row">
                      <span className={cx('step-num', current && 'done')}>v{v.version}</span>
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div className="fs-13 fw-500">{v.note || 'Version'}{current && <span style={{ marginLeft: 7 }}><Badge tone="green">Current</Badge></span>}</div>
                        <div className="fs-11 dim">{formatDate(v.created_at)} · {timeAgo(v.created_at)}</div>
                      </div>
                      {!current && canWrite && <button className="btn btn-sm" onClick={() => restoreVersion(v.id, v.version)}><RotateCcw size={13} />Restore</button>}
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        ) : !detailLoading ? (
          <EmptyState icon={<AlertTriangle size={22} />} title="Asset not available" text="It may have been deleted, or you do not have access." />
        ) : null}
      </Modal>
    </div>
  );
}
