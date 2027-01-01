import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  FolderKanban, Plus, Search, RefreshCw, Film, Layers, Pencil, Trash2, History, ArrowRight, ArrowLeft, Save,
  Star, Download, ExternalLink, Upload, RotateCcw, Check, X, Image as ImageIcon, Clock, ShieldCheck, AlertTriangle, Sparkles,
} from 'lucide-react';
import { PageHeader, Badge, Modal, AssetThumb, AssetPicker, EmptyState, Spinner, InfoNote, Tabs, cx } from '../components/ui';
import { api, formatBytes, timeAgo, formatDate, statusLabel, projectTypeLabel, kindLabel } from '../lib/api';
import { useAuth, useToast, useWorkspace } from '../lib/store';
import type { Asset, Project } from '../lib/types';
import '../styles/workspace.css';

const TYPES = ['production', 'music-video', 'design', 'image', 'video', 'music', 'clips', 'captions', 'workflow', 'animation'];
const STATUSES = ['draft', 'in_progress', 'review', 'complete', 'archived'];
const ACCENTS = ['#ff2333', '#57d5ff', '#ffb347', '#ff7a9c', '#c79bff', '#7dffb2'];

function statusTone(s: string): 'green' | 'amber' | 'blue' | 'purple' | 'neutral' {
  if (s === 'complete') return 'green';
  if (s === 'in_progress') return 'blue';
  if (s === 'review') return 'amber';
  if (s === 'archived') return 'neutral';
  return 'purple';
}

function studioLink(p: { id: string; type: string }): { to: string; label: string } {
  const map: Record<string, { to: string; label: string }> = {
    'music-video': { to: `/music-videos?project=${p.id}`, label: 'Open Music Video Studio' },
    design: { to: `/design?project=${p.id}`, label: 'Open Design Studio' },
    image: { to: `/image?project=${p.id}`, label: 'Open Image Studio' },
    video: { to: `/video?project=${p.id}`, label: 'Open Video Generation' },
    music: { to: `/music?project=${p.id}`, label: 'Open Music Studio' },
    clips: { to: `/clipper?project=${p.id}`, label: 'Open Auto Clipper' },
    captions: { to: `/captions?project=${p.id}`, label: 'Open Caption Studio' },
    workflow: { to: `/workflows?project=${p.id}`, label: 'Open Workflow Builder' },
    animation: { to: '/animation', label: 'Open 3D & Animation' },
    production: { to: '/core', label: 'Open Creative Core' },
  };
  return map[p.type] || { to: '/core', label: 'Open Creative Core' };
}

type ProjectForm = { name: string; description: string; type: string; status: string; accent: string; coverAssetId: string | null };

function emptyForm(): ProjectForm {
  return { name: '', description: '', type: 'production', status: 'draft', accent: '#ff2333', coverAssetId: null };
}

export default function Projects() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, isAdmin } = useAuth();
  const toast = useToast();
  const { refreshProjects, activeProjectId, setActiveProjectId } = useWorkspace();

  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const searchTimer = useRef<any>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState<ProjectForm>(emptyForm());
  const [saving, setSaving] = useState(false);

  const [detailId, setDetailId] = useState<string | null>(searchParams.get('project') || null);
  const [detail, setDetail] = useState<{ project: Project; assets: Asset[]; versions: any[] } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<'overview' | 'assets' | 'versions'>('overview');
  const [editForm, setEditForm] = useState<ProjectForm>(emptyForm());
  const [dirty, setDirty] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [versionNote, setVersionNote] = useState('');
  const [coverPicker, setCoverPicker] = useState<'create' | 'edit' | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [quickDeleting, setQuickDeleting] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (typeFilter) params.set('type', typeFilter);
      if (statusFilter) params.set('status', statusFilter);
      const d = await api(`/api/projects${params.toString() ? `?${params.toString()}` : ''}`);
      setProjects(d.projects || []);
      setError('');
    } catch (e: any) {
      setError(e?.message || 'Could not load projects.');
    } finally {
      setLoading(false);
    }
  }, [q, typeFilter, statusFilter]);

  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(loadList, q ? 250 : 0);
    return () => clearTimeout(searchTimer.current);
  }, [loadList, q]);

  const loadDetail = useCallback(async (id: string, keepTab = true) => {
    setDetailLoading(true);
    try {
      const d = await api(`/api/projects/${id}`);
      setDetail(d);
      const p: Project = d.project;
      setEditForm({ name: p.name, description: p.description || '', type: p.type, status: p.status, accent: p.accent || '#ff2333', coverAssetId: p.cover_asset_id || null });
      setDirty(false);
      if (!keepTab) setDetailTab('overview');
    } catch (e: any) {
      toast.error(e?.message || 'Could not open the project.');
      setDetailId(null);
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (detailId) loadDetail(detailId);
    else setDetail(null);
  }, [detailId, loadDetail]);

  useEffect(() => {
    const wanted = searchParams.get('project');
    if (wanted && wanted !== detailId) setDetailId(wanted);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const openDetail = (id: string) => {
    setDetailId(id);
    setDetailTab('overview');
    setSearchParams({ project: id }, { replace: true });
  };

  const closeDetail = () => {
    setDetailId(null);
    setDetail(null);
    setSearchParams({}, { replace: true });
  };

  const canEdit = (p: Project | null | undefined): boolean => {
    if (!p || !user) return false;
    return isAdmin || p.owner_id === user.id;
  };

  const openCreate = () => {
    setForm(emptyForm());
    setCreateOpen(true);
  };

  const createProject = async () => {
    if (!form.name.trim()) { toast.error('Enter a project name.'); return; }
    setSaving(true);
    try {
      const d = await api('/api/projects', { body: { ...form, name: form.name.trim() } });
      toast.success(`Project "${d.project.name}" created.`);
      setCreateOpen(false);
      await refreshProjects();
      await loadList();
      openDetail(d.project.id);
    } catch (e: any) {
      toast.error(e?.message || 'Could not create the project.');
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async () => {
    if (!detail || !editForm.name.trim()) { toast.error('Project name is required.'); return; }
    setSavingEdit(true);
    try {
      await api(`/api/projects/${detail.project.id}`, { method: 'PATCH', body: { ...editForm, name: editForm.name.trim() } });
      toast.success('Project saved.');
      await Promise.all([loadDetail(detail.project.id), loadList(), refreshProjects()]);
    } catch (e: any) {
      toast.error(e?.message || 'Could not save the project.');
    } finally {
      setSavingEdit(false);
    }
  };

  const saveVersion = async () => {
    if (!detail) return;
    try {
      const note = versionNote.trim() || `Manual version ${new Date().toLocaleString()}`;
      await api(`/api/projects/${detail.project.id}/versions`, { body: { note } });
      setVersionNote('');
      toast.success('Version saved.');
      loadDetail(detail.project.id);
    } catch (e: any) {
      toast.error(e?.message || 'Could not save a version.');
    }
  };

  const restoreVersion = async (vid: string, note: string) => {
    if (!detail) return;
    if (!window.confirm(`Restore the project to "${note}"? The current state is saved as a recovery version first.`)) return;
    try {
      await api(`/api/projects/${detail.project.id}/versions/${vid}/restore`, { body: {} });
      toast.success('Project restored.');
      await Promise.all([loadDetail(detail.project.id), loadList(), refreshProjects()]);
    } catch (e: any) {
      toast.error(e?.message || 'Could not restore the version.');
    }
  };

  const quickDeleteProject = async (pr: Project) => {
    if (!canEdit(pr)) { toast.error('Only the project owner or studio owner can delete this project.'); return; }
    if (!window.confirm(`Delete project "${pr.name}"? This removes the project and its sharing from MODUS. Library files stay in the Media tab.`)) return;
    setQuickDeleting(pr.id);
    try {
      await api(`/api/projects/${pr.id}`, { method: 'DELETE' });
      toast.success(`Project "${pr.name}" deleted.`);
      if (activeProjectId === pr.id) setActiveProjectId('');
      if (detailId === pr.id) closeDetail();
      await Promise.all([loadList(), refreshProjects()]);
    } catch (e: any) {
      toast.error(e?.message || 'Could not delete the project.');
    } finally {
      setQuickDeleting(null);
    }
  };

  const deleteProject = async () => {
    if (!detail) return;
    if (!window.confirm(`Delete project "${detail.project.name}"? This removes the project and its sharing from MODUS. Library files that were not in the project stay in the library.`)) return;
    setDeleting(true);
    try {
      await api(`/api/projects/${detail.project.id}`, { method: 'DELETE' });
      toast.success('Project deleted.');
      if (activeProjectId === detail.project.id) setActiveProjectId('');
      closeDetail();
      await Promise.all([loadList(), refreshProjects()]);
    } catch (e: any) {
      toast.error(e?.message || 'Could not delete the project.');
    } finally {
      setDeleting(false);
    }
  };

  const setActive = (p: Project) => {
    setActiveProjectId(p.id);
    toast.success(`"${p.name}" is now the active project.`);
  };

  const p = detail?.project || null;
  const editable = canEdit(p);
  const link = p ? studioLink(p) : null;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Local projects and version history"
        title="Projects"
        icon={<FolderKanban size={20} />}
        subtitle="Organize productions, keep version history and move assets between studios."
        actions={
          <>
            <button className="btn" onClick={() => { setLoading(true); loadList(); }}><RefreshCw size={15} />Refresh</button>
            <button className="btn btn-primary" onClick={openCreate}><Plus size={15} />New project</button>
          </>
        }
      />

      {error && <InfoNote tone="red">{error}</InfoNote>}

      <div className="card card-pad">
        <div className="lib-toolbar">
          <div className="search-box grow"><Search size={15} /><input className="input" placeholder="Search projects by name or description…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <select className="select" style={{ width: 170 }} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="Filter by type">
            <option value="">All types</option>
            {TYPES.map((t) => <option key={t} value={t}>{projectTypeLabel(t)}</option>)}
          </select>
          <select className="select" style={{ width: 160 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status">
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
          </select>
          {(q || typeFilter || statusFilter) && (
            <button className="btn btn-ghost" onClick={() => { setQ(''); setTypeFilter(''); setStatusFilter(''); }}><X size={14} />Clear</button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="loading-block"><Spinner size={20} /><span>Loading projects…</span></div>
      ) : !projects.length ? (
        <EmptyState
          icon={<FolderKanban size={24} />}
          title={q || typeFilter || statusFilter ? 'No projects match these filters' : 'No projects yet'}
          text={q || typeFilter || statusFilter ? 'Change the search or filters.' : 'Create a private project, or let Creative Core build one from a request.'}
          action={<div className="row gap-8 wrap center"><button className="btn btn-primary" onClick={openCreate}><Plus size={15} />New project</button><Link to="/core" className="btn"><Sparkles size={15} />Ask Creative Core</Link></div>}
        />
      ) : (
        <div className="proj-grid">
          {projects.map((pr) => (
            <div
              key={pr.id}
              role="button"
              tabIndex={0}
              className={cx('proj-card', pr.id === activeProjectId && 'active')}
              onClick={() => openDetail(pr.id)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(pr.id); } }}
              style={{ padding: 0 }}
            >
              <div className="proj-cover">
                {pr.coverUrl ? <img src={pr.coverUrl} alt="" loading="lazy" /> : <div className="proj-cover-fallback" style={{ color: pr.accent || 'var(--accent)' }}><FolderKanban size={34} /></div>}
                {canEdit(pr) && (
                  <button
                    type="button"
                    className="proj-trash"
                    title={`Delete ${pr.name}`}
                    aria-label={`Delete project ${pr.name}`}
                    disabled={quickDeleting === pr.id}
                    onClick={(e) => { e.stopPropagation(); quickDeleteProject(pr); }}
                  >
                    {quickDeleting === pr.id ? <Spinner size={13} /> : <Trash2 size={13} />}
                  </button>
                )}
                <div className="proj-cover-top">
                  <Badge tone="green">{projectTypeLabel(pr.type)}</Badge>
                  <Badge tone={statusTone(pr.status)}>{statusLabel(pr.status)}</Badge>
                </div>
              </div>
              <div className="proj-body">
                <div className="proj-name">{pr.name}</div>
                <div className="proj-desc">{pr.description || 'No description yet.'}</div>
                <div className="proj-foot">
                  <span>{pr.assetCount ?? 0} assets</span><span>·</span><span>{timeAgo(pr.updated_at)}</span>
                  {pr.id === activeProjectId && <Badge tone="green" dot>Active</Badge>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create project */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New project"
        subtitle="Projects keep related assets, plan steps, storyboard data and versions together."
        size="lg"
        footer={
          <>
            <button className="btn" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={createProject} disabled={saving || !form.name.trim()}>{saving ? <Spinner size={15} /> : <Plus size={15} />}Create project</button>
          </>
        }
      >
        <div className="field">
          <label className="label" htmlFor="np-name">Project name</label>
          <input id="np-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Wasteland Echoes — Music Video" autoFocus />
        </div>
        <div className="field">
          <label className="label" htmlFor="np-desc">Description</label>
          <textarea id="np-desc" className="textarea" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Goal, style, deliverables…" />
        </div>
        <div className="form-grid">
          <div className="field">
            <label className="label" htmlFor="np-type">Type</label>
            <select id="np-type" className="select" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              {TYPES.map((t) => <option key={t} value={t}>{projectTypeLabel(t)}</option>)}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="np-status">Status</label>
            <select id="np-status" className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
            </select>
          </div>
        </div>
        <div className="form-grid">
          <div className="field">
            <span className="label">Accent color</span>
            <div className="row gap-6">
              {ACCENTS.map((c) => (
                <button key={c} type="button" onClick={() => setForm({ ...form, accent: c })} aria-label={`Accent ${c}`} style={{ width: 28, height: 28, borderRadius: 8, background: c, border: form.accent === c ? '2px solid #fff' : '2px solid transparent', cursor: 'pointer' }} />
              ))}
            </div>
          </div>
          <div className="field">
            <span className="label">Cover image (optional)</span>
            <div className="row gap-8">
              <button className="btn" type="button" onClick={() => setCoverPicker('create')}><ImageIcon size={15} />{form.coverAssetId ? 'Change cover' : 'Choose cover'}</button>
              {form.coverAssetId && <button className="btn btn-ghost btn-sm" type="button" onClick={() => setForm({ ...form, coverAssetId: null })}><X size={13} />Remove</button>}
            </div>
          </div>
        </div>
      </Modal>

      {/* Project detail */}
      <Modal
        open={Boolean(detailId)}
        onClose={closeDetail}
        title={detailLoading && !p ? 'Loading project…' : p ? <span className="row gap-8"><span style={{ width: 10, height: 10, borderRadius: 3, background: p.accent || 'var(--accent)', display: 'inline-block' }} />{p.name}</span> : 'Project'}
        subtitle={p ? `${projectTypeLabel(p.type)} · ${statusLabel(p.status)} · updated ${timeAgo(p.updated_at)}` : undefined}
        size="xl"
        footer={
          p ? (
            <>
              {editable && <button className="btn btn-danger" style={{ marginRight: 'auto' }} onClick={deleteProject} disabled={deleting}>{deleting ? <Spinner size={14} /> : <Trash2 size={14} />}Delete project</button>}
              <button className="btn" onClick={() => setActive(p)} disabled={p.id === activeProjectId}><Star size={14} />{p.id === activeProjectId ? 'Active project' : 'Set active'}</button>
              {link && <button className="btn btn-primary" onClick={() => { setActive(p); navigate(link.to); }}><ExternalLink size={14} />{link.label}</button>}
            </>
          ) : undefined
        }
      >
        {detailLoading && !detail ? (
          <div className="loading-block"><Spinner size={20} /><span>Opening project…</span></div>
        ) : detail && p ? (
          <>
            <div className="proj-detail-head">
              <div className="proj-detail-cover">
                {p.coverUrl ? <img src={p.coverUrl} alt="" /> : <div className="proj-cover-fallback"><FolderKanban size={28} /></div>}
              </div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row gap-6 wrap mb-8">
                  <Badge tone="green">{projectTypeLabel(p.type)}</Badge>
                  <Badge tone={statusTone(p.status)}>{statusLabel(p.status)}</Badge>
                  {p.meta?.createdBy === 'creative-core' && <Badge tone="purple">Created by Creative Core</Badge>}
                </div>
                <p className="fs-13" style={{ color: 'var(--text-2)', lineHeight: 1.6 }}>{p.description || 'No description yet.'}</p>
                <div className="row gap-12 wrap mt-12 fs-12 muted">
                  <span><Layers size={13} style={{ verticalAlign: -2 }} /> {detail.assets.length} assets</span>
                  <span><History size={13} style={{ verticalAlign: -2 }} /> {detail.versions.length} versions</span>
                  <span><Clock size={13} style={{ verticalAlign: -2 }} /> Created {formatDate(p.created_at)}</span>
                </div>
                {p.meta?.prompt && <div className="mt-8 fs-12 muted" style={{ lineHeight: 1.5 }}><strong className="dim">Original request:</strong> {String(p.meta.prompt).slice(0, 300)}</div>}
              </div>
            </div>

            <Tabs
              value={detailTab}
              onChange={(v) => setDetailTab(v)}
              tabs={[
                { value: 'overview', label: <><Pencil size={14} />Overview</> },
                { value: 'assets', label: <><Layers size={14} />Assets</>, count: detail.assets.length },
                { value: 'versions', label: <><History size={14} />Versions</>, count: detail.versions.length },
              ]}
            />

            {detailTab === 'overview' && (
              <div className="col gap-12">
                {!editable && <InfoNote tone="amber" icon={<ShieldCheck size={15} />}>This project is read-only.</InfoNote>}
                <div className="field">
                  <label className="label" htmlFor="ep-name">Name</label>
                  <input id="ep-name" className="input" value={editForm.name} disabled={!editable} onChange={(e) => { setEditForm({ ...editForm, name: e.target.value }); setDirty(true); }} />
                </div>
                <div className="field">
                  <label className="label" htmlFor="ep-desc">Description</label>
                  <textarea id="ep-desc" className="textarea" value={editForm.description} disabled={!editable} onChange={(e) => { setEditForm({ ...editForm, description: e.target.value }); setDirty(true); }} />
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label className="label" htmlFor="ep-type">Type</label>
                    <select id="ep-type" className="select" value={editForm.type} disabled={!editable} onChange={(e) => { setEditForm({ ...editForm, type: e.target.value }); setDirty(true); }}>
                      {TYPES.map((t) => <option key={t} value={t}>{projectTypeLabel(t)}</option>)}
                    </select>
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="ep-status">Status</label>
                    <select id="ep-status" className="select" value={editForm.status} disabled={!editable} onChange={(e) => { setEditForm({ ...editForm, status: e.target.value }); setDirty(true); }}>
                      {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
                    </select>
                  </div>
                </div>
                <div className="form-grid">
                  <div className="field">
                    <span className="label">Accent color</span>
                    <div className="row gap-6">
                      {ACCENTS.map((c) => (
                        <button key={c} type="button" disabled={!editable} onClick={() => { setEditForm({ ...editForm, accent: c }); setDirty(true); }} aria-label={`Accent ${c}`} style={{ width: 28, height: 28, borderRadius: 8, background: c, border: editForm.accent === c ? '2px solid #fff' : '2px solid transparent', cursor: editable ? 'pointer' : 'not-allowed' }} />
                      ))}
                    </div>
                  </div>
                  <div className="field">
                    <span className="label">Cover image</span>
                    <div className="row gap-8">
                      <button className="btn" type="button" disabled={!editable} onClick={() => setCoverPicker('edit')}><ImageIcon size={15} />{editForm.coverAssetId ? 'Change cover' : 'Choose cover'}</button>
                      {editForm.coverAssetId && <button className="btn btn-ghost btn-sm" type="button" disabled={!editable} onClick={() => { setEditForm({ ...editForm, coverAssetId: null }); setDirty(true); }}><X size={13} />Remove</button>}
                    </div>
                  </div>
                </div>
                <div className="row gap-8 wrap">
                  <button className="btn btn-primary" onClick={saveEdit} disabled={!editable || savingEdit || !dirty}>{savingEdit ? <Spinner size={15} /> : <Save size={15} />}{dirty ? 'Save changes' : 'Saved'}</button>
                  {editable && (
                    <>
                      <div className="divider-v" style={{ height: 26 }} />
                      <input className="input" style={{ maxWidth: 280 }} placeholder="Version note (optional)" value={versionNote} onChange={(e) => setVersionNote(e.target.value)} />
                      <button className="btn" onClick={saveVersion}><History size={15} />Save version</button>
                    </>
                  )}
                </div>
                <InfoNote tone="neutral">Version history stores project details and studio state. Save a version before big changes so you can restore it later. Studio edits such as music-video storyboards autosave to the project.</InfoNote>
              </div>
            )}

            {detailTab === 'assets' && (
              detail.assets.length ? (
                <div className="asset-grid">
                  {detail.assets.map((a) => (
                    <div key={a.id} className="asset-card">
                      <AssetThumb asset={a} showKind />
                      <div className="asset-info">
                        <div className="asset-name" title={a.name}>{a.name}</div>
                        <div className="asset-meta">{kindLabel(a.kind)} · {formatBytes(a.size)} · v{a.version}</div>
                        <div className="row gap-6 mt-4">
                          <a className="btn btn-sm" href={`/api/assets/${a.id}/download`} title="Download"><Download size={13} />Download</a>
                          {a.kind === 'image' && <Link className="btn btn-sm" to={`/photo?asset=${a.id}`}>Edit<ArrowRight size={12} /></Link>}
                          {(a.kind === 'video' || a.kind === 'audio') && <Link className="btn btn-sm" to={`/audio?asset=${a.id}`}>Audio<ArrowRight size={12} /></Link>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState icon={<Layers size={22} />} title="No assets in this project" text="Upload files in the Asset Library and assign this project, or generate media in a studio with this project active." action={<Link to="/assets" className="btn btn-sm"><Upload size={14} />Open Asset Library</Link>} />
              )
            )}

            {detailTab === 'versions' && (
              <div className="col gap-10">
                <InfoNote tone="neutral" icon={<History size={15} />}>Restoring saves the current project state as a recovery version first, then applies the chosen version.</InfoNote>
                {detail.versions.length === 0 ? (
                  <EmptyState icon={<History size={22} />} title="No saved versions" text="Use “Save version” in Overview to create a restore point before major changes." />
                ) : (
                  detail.versions.map((v, i) => (
                    <div key={v.id} className="version-row">
                      <span className="step-num">{detail.versions.length - i}</span>
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div className="fs-13 fw-500">{v.note || 'Version'}</div>
                        <div className="fs-11 dim">{formatDate(v.created_at)} · {timeAgo(v.created_at)}</div>
                      </div>
                      {editable && <button className="btn btn-sm" onClick={() => restoreVersion(v.id, v.note || 'this version')}><RotateCcw size={13} />Restore</button>}
                    </div>
                  ))
                )}
              </div>
            )}
          </>
        ) : !detailLoading ? (
          <EmptyState icon={<AlertTriangle size={22} />} title="Project not available" text="It may have been deleted, or you do not have access." />
        ) : null}
      </Modal>

      <AssetPicker
        open={coverPicker !== null}
        onClose={() => setCoverPicker(null)}
        kinds={['image', 'gif']}
        title="Choose a cover image"
        onPick={(picked) => {
          const id = picked[0]?.id || null;
          if (coverPicker === 'create') setForm((f) => ({ ...f, coverAssetId: id }));
          else { setEditForm((f) => ({ ...f, coverAssetId: id })); setDirty(true); }
        }}
      />
    </div>
  );
}
