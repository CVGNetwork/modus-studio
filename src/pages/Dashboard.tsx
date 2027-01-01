import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Sparkles, FolderKanban, Images, MonitorPlay, Scissors, ArrowRight, Cpu, HardDrive, MemoryStick, Activity, Server, Boxes,
  AudioLines, BrainCircuit, Mic, CheckCircle2, XCircle, AlertTriangle, Clock, RefreshCw, Wand2, PenTool, SlidersHorizontal,
  Clapperboard, Disc3, Music, Radio, PersonStanding, Palette, Play, Plus, Star, Bug, Upload, Zap, ExternalLink,
  ListChecks, Layers, ChevronRight,
} from 'lucide-react';
import { Badge, AssetThumb, InfoNote, EmptyState, Spinner, Modal, cx } from '../components/ui';
import { api, formatBytes, timeAgo, statusLabel, projectTypeLabel, kindLabel } from '../lib/api';
import { useAuth, useToast, useWorkspace } from '../lib/store';
import { NAV, readLastStudioRoute, navByPath } from '../lib/navData';
import { openToolWindow } from '../lib/windows';
import RatingModal from '../components/RatingModal';
import BugReportModal from '../components/BugReportModal';
import { APP_VERSION, CHANGELOG, CHANGE_KINDS, CHANGE_KIND_LABEL } from '../lib/changelog';
import { markRatingPrompted, ratingPrompted, readRating, type ModusRating } from '../lib/feedback';
import { BrandMark } from '../components/BrandMark';
import type { Asset, Project } from '../lib/types';
import '../styles/workspace.css';

const STUDIO_TAGS = ['production', 'music-video', 'design', 'image', 'video', 'music', 'clips', 'captions', 'workflow', 'animation'];

const FEATURED_STUDIOS: { path: string; name: string; icon: any; tag: string; desc: string; types: string[] }[] = [
  { path: '/core', name: 'Creative Core', icon: Sparkles, tag: 'Plan', desc: 'Plan and launch multi-step productions with the local AI assistant.', types: [] },
  { path: '/image-pro', name: 'Image Studio', icon: Palette, tag: 'Image', desc: 'Canvas, toolbars, layers, masks, properties and effects.', types: ['image', 'design'] },
  { path: '/video-pro', name: 'Video Studio', icon: Clapperboard, tag: 'Video', desc: 'Preview monitors, timeline, media browser, effects, audio mixer and properties.', types: ['video', 'music-video', 'clips', 'animation'] },
  { path: '/music-pro', name: 'Music Studio', icon: Music, tag: 'Audio', desc: 'Arrangement, piano roll, mixer, instrument browser, effects and recording.', types: ['music', 'music-video'] },
  { path: '/audio', name: 'Audio Studio', icon: AudioLines, tag: 'Audio', desc: 'Audio editor for trimming, cleanup, restoration, effects and synthesis.', types: ['music', 'clips'] },
  { path: '/broadcast', name: 'Streaming Studio', icon: Radio, tag: 'Live', desc: 'OBS and Streamlabs workspace modes with scenes, sources, audio and multistream.', types: ['production'] },
  { path: '/vtuber', name: 'VTuber Studio', icon: PersonStanding, tag: 'Avatar', desc: 'Avatar preview, tracking controls, poses, animation, model editor, expressions, accessories and webcam tracking.', types: ['animation'] },
  { path: '/image', name: 'Image Generator', icon: Wand2, tag: 'Generate', desc: 'Fast text-to-image, image-to-image and reference generation.', types: ['image'] },
  { path: '/design', name: 'Design Studio', icon: PenTool, tag: 'Design', desc: 'Thumbnails, covers, posters, logos and layered graphics.', types: ['design'] },
  { path: '/music-videos', name: 'Music Video Studio', icon: Disc3, tag: 'Video', desc: 'Beat-synced AMV, GMV, lyric and cinematic music videos.', types: ['music-video'] },
];

const RESUME_BY_TYPE: Record<string, string> = {
  production: '/broadcast', 'music-video': '/music-videos', design: '/image-pro', image: '/image-pro', video: '/video-pro',
  music: '/music-pro', clips: '/clipper', captions: '/captions', workflow: '/workflows', animation: '/animation',
};

type ActivityRow = {
  id: string;
  category: 'active' | 'completed' | 'failed' | 'upload' | 'other';
  title: string;
  detail: string;
  at: string;
  badge: string;
  tone: 'green' | 'amber' | 'red' | 'blue' | 'neutral';
  to: string;
  icon: any;
};

function formatReleaseDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function Meter({ pct, tone }: { pct: number; tone?: 'warn' | 'danger' | 'info' }) {
  const v = Math.max(0, Math.min(100, pct));
  return <div className="meter"><i className={cx(tone, v >= 92 && 'danger', v >= 78 && v < 92 && !tone && 'warn')} style={{ width: `${v}%` }} /></div>;
}

function Connector({ icon, name, desc, tone, status }: { icon: any; name: string; desc: string; tone: 'green' | 'amber' | 'red' | 'neutral'; status: string }) {
  const Icon = icon;
  return (
    <div className="connector-row">
      <div className={cx('connector-icon', tone === 'green' && 'on')}><Icon size={16} /></div>
      <div className="grow">
        <div className="connector-name">{name}</div>
        <div className="connector-desc">{desc}</div>
      </div>
      <Badge tone={tone} dot>{status}</Badge>
    </div>
  );
}

export default function Dashboard() {
  const { user, studioName } = useAuth();
  const { activeProjectId, activeProject, setActiveProjectId, projects: workspaceProjects, refreshProjects } = useWorkspace();
  const toast = useToast();
  const navigate = useNavigate();
  const popOutStudio = (path: string, label: string) => {
    const win = openToolWindow(path);
    if (win) toast.success(`${label} opened in its own window. It keeps running when you change pages here.`);
    else toast.error('The browser blocked the new window. Allow pop-ups for this site and try again.');
  };
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [rating, setRating] = useState<ModusRating | null>(null);
  const [ratingOpen, setRatingOpen] = useState(false);
  const [bugOpen, setBugOpen] = useState(false);
  const [activityFilter, setActivityFilter] = useState<'all' | 'active' | 'completed' | 'failed' | 'upload'>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createType, setCreateType] = useState('production');
  const [createDesc, setCreateDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const timer = useRef<any>(null);

  const load = useCallback(async (force = false) => {
    try {
      if (force) await api('/api/system?force=1').catch(() => {});
      const d = await api('/api/dashboard');
      setData(d);
      setError('');
    } catch (e: any) {
      setError(e?.message || 'Could not load the dashboard.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    timer.current = setInterval(() => { void load(); }, 30000);
    return () => clearInterval(timer.current);
  }, [load]);

  useEffect(() => { setRating(readRating()); }, []);
  useEffect(() => {
    if (loading || ratingOpen) return;
    const saved = readRating();
    if ((saved && saved.appVersion === APP_VERSION) || ratingPrompted(APP_VERSION)) return;
    const t = window.setTimeout(() => setRatingOpen(true), 1500);
    return () => window.clearTimeout(t);
  }, [loading, ratingOpen]);

  const closeRating = () => {
    markRatingPrompted(APP_VERSION);
    setRatingOpen(false);
  };

  const system = data?.system;
  const ai = data?.ai;
  const gpu = system?.gpu || ai?.gpu;
  const storageBytes = data?.storageBytes || 0;
  const disk = system?.disk;
  const mem = system?.memory;
  const counts = data?.counts || {};
  const allProjects: Project[] = workspaceProjects.length ? workspaceProjects : (data?.projects || []);

  const stats = useMemo(() => [
    { label: 'Total projects', value: counts.projects ?? 0, icon: FolderKanban, to: '/projects', hint: 'Saved in this studio' },
    { label: 'Library assets', value: counts.assets ?? 0, icon: Images, to: '/media', hint: 'Images, video, audio and more' },
    { label: 'Completed renders', value: counts.renders ?? 0, icon: MonitorPlay, to: '/renders', hint: 'Finished render and export jobs' },
    { label: 'Pending clips', value: counts.pendingClips ?? 0, icon: Scissors, to: '/clipper', hint: 'Clips waiting for review' },
    { label: 'Active workflows', value: counts.workflows ?? 0, icon: ListChecks, to: '/workflows', hint: 'Saved workflow pipelines' },
    { label: 'Library storage', value: formatBytes(storageBytes), icon: HardDrive, to: '/media', hint: disk ? `${formatBytes(disk.free)} free on disk` : 'Used by library assets' },
  ], [counts, storageBytes, disk]);

  const jobList: any[] = data?.jobs || [];
  const activeJobs = jobList.filter((j) => j.status === 'running' || j.status === 'queued');
  const activityRows = useMemo<ActivityRow[]>(() => {
    const rows: ActivityRow[] = [];
    for (const j of jobList) {
      const at = j.finished_at || j.started_at || j.created_at;
      if (j.status === 'running' || j.status === 'queued') {
        rows.push({
          id: `job-${j.id}`, category: 'active', title: j.label,
          detail: j.status === 'running' ? `Background process · ${Math.round(j.progress || 0)}% complete` : 'Queued background process',
          at, badge: j.status === 'running' ? 'Active process' : 'Queued', tone: 'blue', to: '/renders',
          icon: j.status === 'running' ? <Play size={14} /> : <Clock size={14} />,
        });
      } else if (j.status === 'failed' || j.status === 'cancelled') {
        rows.push({
          id: `job-${j.id}`, category: 'failed', title: j.label,
          detail: j.error ? String(j.error).slice(0, 160) : `Task ${statusLabel(j.status).toLowerCase()}`,
          at, badge: statusLabel(j.status), tone: j.status === 'failed' ? 'red' : 'neutral', to: '/renders',
          icon: j.status === 'failed' ? <XCircle size={14} /> : <AlertTriangle size={14} />,
        });
      } else if (j.status === 'done') {
        const isExport = /export|render|convert|burn|clip|encode/i.test(`${j.label} ${j.type || ''}`);
        rows.push({
          id: `job-${j.id}`, category: 'completed', title: j.label,
          detail: isExport ? 'Export or render finished and saved' : 'Background task completed',
          at, badge: isExport ? 'Export complete' : 'Completed task', tone: 'green', to: '/renders',
          icon: <CheckCircle2 size={14} />,
        });
      }
    }
    for (const a of data?.activity || []) {
      const action = String(a.action || '');
      const isUpload = /upload|asset\.create|import/i.test(action);
      rows.push({
        id: `act-${a.id}`, category: isUpload ? 'upload' : 'other',
        title: a.detail || action,
        detail: `${a.user_name || 'Local studio'} · ${action}`,
        at: a.created_at,
        badge: isUpload ? 'Upload' : 'Studio activity',
        tone: isUpload ? 'blue' : 'neutral',
        to: isUpload ? '/media' : '/projects',
        icon: isUpload ? <Upload size={14} /> : <Activity size={14} />,
      });
    }
    return rows.sort((a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime()).slice(0, 16);
  }, [data, jobList]);

  const activityCounts = useMemo(() => ({
    active: activityRows.filter((r) => r.category === 'active').length,
    completed: activityRows.filter((r) => r.category === 'completed').length,
    failed: activityRows.filter((r) => r.category === 'failed').length,
    upload: activityRows.filter((r) => r.category === 'upload').length,
  }), [activityRows]);
  const visibleActivity = activityFilter === 'all' ? activityRows : activityRows.filter((r) => r.category === activityFilter);

  const latestRelease = CHANGELOG[0];
  const moduleUpdates = useMemo(
    () => latestRelease.items.filter((i) => /studio|module|workspace|dashboard|navigation|panel|canvas|timeline|mixer|player|editor/i.test(i.text)),
    [latestRelease],
  );

  const lastRoute = readLastStudioRoute();
  const lastRouteItem = lastRoute ? navByPath(lastRoute) : null;
  const resumeTarget = lastRoute || (activeProject ? RESUME_BY_TYPE[activeProject.type] || '' : '');
  const resumeItem = resumeTarget ? navByPath(resumeTarget) : null;
  const resumeLabel = resumeItem?.label || '';

  const lastReleaseTotal = latestRelease.items.length;
  const shownRelease = CHANGE_KINDS.reduce((n, k) => n + Math.min(3, latestRelease.items.filter((i) => i.kind === k).length), 0);

  function statusFor(path: string): { label: string; tone: 'green' | 'amber' | 'red' | 'blue' | 'neutral' } {
    if (path === '/core') return ai?.llm?.reachable ? { label: 'LLM connected', tone: 'green' } : { label: 'Local planner ready', tone: 'green' };
    if (path === '/image-pro') return ai?.comfyui?.reachable ? { label: 'ComfyUI connected', tone: 'green' } : { label: 'Local engine ready', tone: 'green' };
    if (path === '/image') return ai?.comfyui?.reachable ? { label: 'ComfyUI connected', tone: 'green' } : { label: 'Local engine ready', tone: 'green' };
    if (path === '/video-pro' || path === '/music-videos') return system?.tools?.ffmpeg ? { label: 'FFmpeg ready', tone: 'green' } : { label: 'FFmpeg missing', tone: 'amber' };
    if (path === '/music-pro') return { label: '15 studio environments', tone: 'green' };
    if (path === '/audio') return { label: 'Web Audio ready', tone: 'green' };
    if (path === '/broadcast') return { label: 'OBS + Streamlabs modes', tone: 'green' };
    if (path === '/vtuber') return { label: 'Tracking workspaces ready', tone: 'green' };
    if (path === '/design') return { label: 'Shared image engine ready', tone: 'green' };
    return { label: 'Ready', tone: 'neutral' };
  }

  function recentProjectFor(studio: typeof FEATURED_STUDIOS[number]): Project | null {
    if (studio.path === '/core') return activeProject || allProjects[0] || null;
    const matches = allProjects.filter((p) => studio.types.includes(p.type));
    return matches.find((p) => p.id === activeProjectId) || matches[0] || null;
  }

  async function createProject() {
    const name = createName.trim();
    if (!name) { setCreateError('Enter a project name.'); return; }
    setCreating(true);
    setCreateError('');
    try {
      const res = await api<any>('/api/projects', {
        method: 'POST',
        body: { name, description: createDesc.trim(), type: createType, status: 'draft', accent: '#ff2333' },
      });
      const project = res?.project;
      await refreshProjects();
      if (project?.id) setActiveProjectId(project.id);
      toast.success(`Project “${name}” created.`);
      setCreateOpen(false);
      setCreateName('');
      setCreateDesc('');
      setCreateType('production');
      void load();
      if (project?.id) navigate(`/projects?project=${project.id}`);
    } catch (e: any) {
      setCreateError(e?.message || 'Could not create the project.');
    } finally {
      setCreating(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="dash-v2 dash-v2-loading">
        <Spinner size={24} /><span>Loading your studio…</span>
      </div>
    );
  }

  return (
    <div className="page dash-v2">
      {error && (
        <div className="dash-error-banner">
          <AlertTriangle size={15} /><span>{error}</span>
          <button type="button" className="btn btn-sm" onClick={() => { setRefreshing(true); void load(true); }}>Retry</button>
        </div>
      )}

      {/* 1. Welcome and Creative Command Center */}
      <section className="dash-cmd" aria-label="Welcome and creative command center">
        <div className="dash-cmd-glow" aria-hidden="true" />
        <div className="dash-cmd-main">
          <div className="dash-cmd-brand">
            <BrandMark size={40} />
            <div>
              <div className="dash-cmd-wordmark">MOD<span>U</span>S <em>STUDIO</em></div>
              <div className="dash-cmd-workspace"><span className="pulse-dot" />{studioName} · Local workspace</div>
            </div>
          </div>
          <h1 className="dash-cmd-title">Welcome back to <span>MODUS.</span></h1>
          <p className="dash-cmd-sub">Your complete creative production environment. Continue a project, open a studio, or let Creative Core plan your next release.</p>

          <div className="dash-cmd-actions">
            <button type="button" className="btn btn-primary dash-cmd-primary" onClick={() => { setCreateError(''); setCreateOpen(true); }}>
              <Plus size={16} />Create Project
            </button>
            <Link to="/projects" className="btn"><FolderKanban size={15} />Open Project</Link>
            <Link to={resumeTarget || '/projects'} className="btn" title={resumeItem ? `Resume in ${resumeItem.label}` : 'Open your last studio or project list'}>
              <Play size={14} />Resume Previous Session
            </Link>
            <Link to="/core" className="btn btn-soft"><Sparkles size={15} />Open Creative Core</Link>
          </div>

          <div className="dash-cmd-workspace-row">
            <div className="dash-cmd-current">
              <span className="eyebrow">CURRENT WORKSPACE</span>
              <div className="dash-cmd-current-main">
                <span className="dash-cmd-current-icon">{activeProject ? <FolderKanban size={15} /> : <Layers size={15} />}</span>
                <div>
                  <strong>{activeProject ? activeProject.name : 'No active project'}</strong>
                  <span>{activeProject ? `${projectTypeLabel(activeProject.type)} · ${statusLabel(activeProject.status)} · ${activeProject.assetCount ?? 0} assets` : 'Choose a project from the toolbar or open Projects to begin.'}</span>
                </div>
              </div>
            </div>
            <div className="dash-cmd-resume">
              <span className="eyebrow">RESUME</span>
              <div className="dash-cmd-resume-text">
                {resumeItem ? <><strong>{resumeItem.label}</strong><span>{lastRouteItem ? 'Last studio session on this computer' : 'Last studio used by the active project'}</span></> : <><strong>No recent studio session</strong><span>Open a studio to start a session</span></>}
              </div>
            </div>
          </div>
        </div>

        <div className="dash-cmd-side">
          <div className="dash-cmd-tools">
            <button type="button" className="dash-mini-btn" onClick={() => { setRefreshing(true); void load(true); }} disabled={refreshing}>
              <RefreshCw size={13} className={refreshing ? 'spin' : ''} />{refreshing ? 'Refreshing…' : 'Refresh data'}
            </button>
            <button type="button" className="dash-mini-btn" onClick={() => setRatingOpen(true)}>
              <Star size={13} />{rating ? `Rated ${rating.rating}/5` : 'Rate MODUS'}
            </button>
            <button type="button" className="dash-mini-btn" onClick={() => setBugOpen(true)}>
              <Bug size={13} />Report a bug
            </button>
          </div>
          <div className="dash-cmd-pulse">
            <div className="dash-cmd-pulse-head"><span className="eyebrow">STUDIO PULSE</span><Badge tone={activeJobs.length ? 'blue' : 'green'} dot>{activeJobs.length ? `${activeJobs.length} active` : 'Idle'}</Badge></div>
            <div className="dash-cmd-pulse-grid">
              <div><strong>{counts.projects ?? 0}</strong><span>Projects</span></div>
              <div><strong>{counts.renders ?? 0}</strong><span>Renders</span></div>
              <div><strong>{counts.assets ?? 0}</strong><span>Assets</span></div>
            </div>
            <div className="dash-cmd-pulse-foot">
              <span><Cpu size={12} />{gpu ? gpu.name : 'CPU rendering mode'}</span>
              <Link to="/whats-new" className="dash-cmd-version">v{APP_VERSION} <ChevronRight size={12} /></Link>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Featured Studios */}
      <section className="dash-section" aria-label="Featured studios">
        <div className="dash-section-head">
          <div>
            <span className="eyebrow">FEATURED STUDIOS</span>
            <h2>Pick up where your ideas live</h2>
            <p>Each studio opens in its own professional workspace with the tools it needs.</p>
          </div>
          <div className="dash-section-links">
            <Link to="/guides" className="btn btn-ghost btn-sm"><Zap size={13} />Guides</Link>
            <Link to="/projects" className="btn btn-ghost btn-sm">All projects <ArrowRight size={13} /></Link>
          </div>
        </div>
        <div className="studio-grid">
          {FEATURED_STUDIOS.map((studio) => {
            const Icon = studio.icon;
            const status = statusFor(studio.path);
            const recent = recentProjectFor(studio);
            return (
              <article key={studio.path} className="studio-card">
                <div className="studio-card-head">
                  <span className="studio-card-icon"><Icon size={19} /></span>
                  <span className="studio-card-tag">{studio.tag}</span>
                </div>
                <h3>{studio.name}</h3>
                <p>{studio.desc}</p>
                <div className="studio-card-status">
                  <Badge tone={status.tone} dot>{status.label}</Badge>
                  {recent && <span className="studio-card-recent" title={recent.name}><FolderKanban size={11} />{recent.name} · {timeAgo(recent.updated_at)}</span>}
                  {!recent && <span className="studio-card-recent muted">No recent project</span>}
                </div>
                <div className="studio-card-actions">
                  <Link to={studio.path} className="studio-card-launch" aria-label={`Launch ${studio.name}`}>
                    <Play size={13} fill="currentColor" /><span>Launch studio</span><ArrowRight size={13} />
                  </Link>
                  <button type="button" className="studio-card-pop" onClick={() => popOutStudio(studio.path, studio.name)} title={`Open ${studio.name} in its own independent window`} aria-label={`Pop out ${studio.name} in a new window`}>
                    <ExternalLink size={13} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* 3. Production Overview */}
      <section className="dash-section" aria-label="Production overview">
        <div className="dash-section-head">
          <div>
            <span className="eyebrow">PRODUCTION OVERVIEW</span>
            <h2>Your studio at a glance</h2>
            <p>Live totals from this local MODUS workspace.</p>
          </div>
          <Link to="/renders" className="btn btn-ghost btn-sm"><MonitorPlay size={13} />Render Center</Link>
        </div>
        <div className="dash-kpi-grid">
          {stats.map((s) => {
            const Icon = s.icon;
            return (
              <Link key={s.label} to={s.to} className="dash-kpi">
                <span className="dash-kpi-icon"><Icon size={16} /></span>
                <span className="dash-kpi-label">{s.label}</span>
                <strong className="dash-kpi-value">{s.value}</strong>
                <span className="dash-kpi-hint">{s.hint}</span>
              </Link>
            );
          })}
        </div>
      </section>

      <div className="dash-v2-cols">
        <div className="dash-v2-main">
          {/* 4. Recent Projects */}
          <section className="dash-panel" aria-label="Recent projects">
            <div className="panel-title">
              <h2><FolderKanban size={16} />Recent Projects</h2>
              <Link to="/projects" className="btn btn-ghost btn-sm">All projects<ArrowRight size={14} /></Link>
            </div>
            {data?.projects?.length ? (
              <div className="proj-grid">
                {(data.projects as Project[]).slice(0, 6).map((p) => (
                  <Link key={p.id} to={`/projects?project=${p.id}`} className={cx('proj-card', p.id === activeProjectId && 'active')}>
                    <div className="proj-cover">
                      {p.coverUrl ? <img src={p.coverUrl} alt={p.name} loading="lazy" /> : <div className="proj-cover-fallback"><Clapperboard size={28} /></div>}
                      <div className="proj-cover-top"><Badge tone="green">{projectTypeLabel(p.type)}</Badge></div>
                    </div>
                    <div className="proj-body">
                      <div className="proj-name">{p.name}</div>
                      <div className="proj-desc">{p.description || 'No description yet.'}</div>
                      <div className="proj-foot"><span>{statusLabel(p.status)}</span><span>·</span><span>{p.assetCount ?? 0} assets</span><span>·</span><span>{timeAgo(p.updated_at)}</span></div>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <EmptyState icon={<FolderKanban size={22} />} title="No projects yet" text="Create a project or let Creative Core build one for you." action={<button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}><Plus size={14} />Create Project</button>} />
            )}
          </section>

          {/* 5. What's New */}
          <section className="dash-panel dash-whats-new" aria-label="What's new">
            <div className="panel-title">
              <h2><Sparkles size={16} />What's New</h2>
              <Link to="/whats-new" className="btn btn-ghost btn-sm">Full release notes<ArrowRight size={14} /></Link>
            </div>
            <div className="dash-wn-head">
              <div className="dash-wn-meta">
                <Badge tone="green" dot>v{latestRelease.version} · Latest version</Badge>
                <span>{formatReleaseDate(latestRelease.date)}</span>
                <span>·</span>
                <span>{lastReleaseTotal} changes</span>
              </div>
              <h3>{latestRelease.title}</h3>
              <p>{latestRelease.summary}</p>
            </div>
            <div className="dash-wn-grid">
              {CHANGE_KINDS.map((kind) => {
                const items = latestRelease.items.filter((i) => i.kind === kind);
                if (!items.length) return null;
                const Icon = kind === 'new' ? Plus : kind === 'fixed' ? CheckCircle2 : RefreshCw;
                return (
                  <div key={kind} className={cx('dash-wn-group', `kind-${kind}`)}>
                    <div className="dash-wn-group-head">
                      <span className="dash-wn-kind-icon"><Icon size={12} /></span>
                      <strong>{kind === 'updated' ? 'Improvements' : CHANGE_KIND_LABEL[kind]}</strong>
                      <em>{items.length}</em>
                    </div>
                    <ul>
                      {items.slice(0, 3).map((it, i) => <li key={i}>{it.text}</li>)}
                    </ul>
                  </div>
                );
              })}
            </div>
            {moduleUpdates.length > 0 && (
              <div className="dash-wn-modules">
                <div className="dash-wn-modules-head"><Layers size={13} /><strong>Studio &amp; module updates</strong><span>{moduleUpdates.length} included</span></div>
                <div className="dash-wn-module-list">
                  {moduleUpdates.slice(0, 2).map((it, i) => (
                    <div key={i} className="dash-wn-module-row">
                      <Badge tone={it.kind === 'new' ? 'green' : it.kind === 'fixed' ? 'amber' : 'blue'}>{it.kind === 'new' ? 'New' : it.kind === 'fixed' ? 'Fix' : 'Update'}</Badge>
                      <span>{it.text}</span>
                    </div>
                  ))}
                </div>
                {lastReleaseTotal > shownRelease + 2 && (
                  <Link to="/whats-new" className="dash-wn-more">Read all {lastReleaseTotal} changes in What's New <ArrowRight size={12} /></Link>
                )}
              </div>
            )}
          </section>

          {/* Lower: system + connectors */}
          <section className="dash-panel">
            <div className="panel-title">
              <h2><Zap size={16} />Engines &amp; connectors</h2>
              <Link to="/settings" className="btn btn-ghost btn-sm">Configure<ArrowRight size={14} /></Link>
            </div>
            <div className="connector-list">
              <Connector icon={Cpu} name="Local procedural engine" desc="Original art, motion scenes and audio tools run on this computer. No account needed." tone="green" status="Ready" />
              <Connector icon={Boxes} name="ComfyUI" desc={ai?.comfyui?.reachable ? `${ai.comfyui.url} · ${ai.comfyui.checkpoints?.length ?? 0} checkpoint(s)` : ai?.comfyui?.url ? `Not reachable at ${ai.comfyui.url}` : 'No ComfyUI URL set. Add one in Settings to use diffusion models.'} tone={ai?.comfyui?.reachable ? 'green' : ai?.comfyui?.url ? 'red' : 'neutral'} status={ai?.comfyui?.reachable ? 'Connected' : ai?.comfyui?.url ? 'Offline' : 'Not set'} />
              <Connector icon={BrainCircuit} name="Local LLM" desc={ai?.llm?.reachable ? `${ai.llm.model} at ${ai.llm.url}` : ai?.llm?.configured ? `Not reachable at ${ai.llm.url}` : 'Optional OpenAI-compatible endpoint for Creative Core plans and translation.'} tone={ai?.llm?.reachable ? 'green' : ai?.llm?.configured ? 'red' : 'neutral'} status={ai?.llm?.reachable ? 'Connected' : ai?.llm?.configured ? 'Offline' : 'Not set'} />
              <Connector icon={Mic} name="Whisper speech-to-text" desc={ai?.whisper?.reachable ? `${ai.whisper.url}` : ai?.whisper?.configured ? `Not reachable at ${ai.whisper.url}` : 'Optional local Whisper server for automatic transcription.'} tone={ai?.whisper?.reachable ? 'green' : ai?.whisper?.configured ? 'red' : 'neutral'} status={ai?.whisper?.reachable ? 'Connected' : ai?.whisper?.configured ? 'Offline' : 'Not set'} />
              <Connector icon={Server} name="Blender" desc={ai?.blender?.available ? `${ai.blender.version || 'Blender'} · ${ai.blender.path}` : 'Not found. Set the Blender path in Settings for external 3D work.'} tone={ai?.blender?.available ? 'green' : 'neutral'} status={ai?.blender?.available ? 'Available' : 'Not set'} />
            </div>
            {ai?.privacy && <div className="mt-12"><InfoNote tone="blue">{ai.privacy}</InfoNote></div>}
          </section>

          {/* All modules */}
          <section className="dash-panel" aria-label="All modules">
            <div className="panel-title">
              <h2><Boxes size={16} />All modules</h2>
              <span className="eyebrow">{NAV.reduce((n, s) => n + s.items.length, 0)} connected tools</span>
            </div>
            {NAV.map((section) => (
              <div key={section.label} className="dash-all-section">
                <div className="nav-label">{section.label}</div>
                <div className="launch-grid">
                  {section.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link key={item.path} to={item.path} className="launch-card" title={item.desc}>
                        <span className="launch-card-icon"><Icon size={16} /></span>
                        <span className="grow" style={{ minWidth: 0 }}><strong>{item.label}</strong><span>{item.desc}</span></span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </section>
        </div>

        <aside className="dash-v2-side">
          {/* 6. Activity Center */}
          <section className="dash-panel dash-activity" aria-label="Activity center">
            <div className="panel-title">
              <h2><Activity size={16} />Activity Center</h2>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setRefreshing(true); void load(true); }}><RefreshCw size={13} />Refresh</button>
            </div>
            <div className="dash-activity-filters" role="group" aria-label="Filter activity">
              {([
                ['all', 'All', activityRows.length],
                ['active', 'Active', activityCounts.active],
                ['completed', 'Completed', activityCounts.completed],
                ['failed', 'Failed', activityCounts.failed],
                ['upload', 'Uploads', activityCounts.upload],
              ] as const).map(([id, label, count]) => (
                <button key={id} type="button" className={cx('dash-filter-chip', activityFilter === id && 'active')} onClick={() => setActivityFilter(id)} aria-pressed={activityFilter === id}>
                  {label}<span>{count}</span>
                </button>
              ))}
            </div>
            {visibleActivity.length ? (
              <div className="dash-activity-list">
                {visibleActivity.map((row) => (
                  <Link key={row.id} to={row.to} className="dash-activity-row">
                    <span className={cx('dash-activity-icon', row.category)}>{row.icon}</span>
                    <span className="dash-activity-main">
                      <strong>{row.title}</strong>
                      <span>{row.detail}</span>
                      <em>{timeAgo(row.at)}</em>
                    </span>
                    <Badge tone={row.tone}>{row.badge}</Badge>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="dash-activity-empty">
                {activityFilter === 'all' ? 'No activity yet. Exports, uploads, finished tasks, failed tasks and active background processes appear here.' : `No ${activityFilter} activity in the recent list.`}
              </div>
            )}
            <div className="dash-activity-foot">
              <Link to="/renders">Render Center <ArrowRight size={12} /></Link>
              <Link to="/media">Media Library <ArrowRight size={12} /></Link>
            </div>
          </section>

          {/* System health */}
          <section className="dash-panel">
            <div className="panel-title">
              <h2><Server size={16} />System health</h2>
              <Badge tone={gpu ? 'green' : 'amber'} dot>{gpu ? 'GPU detected' : 'CPU mode'}</Badge>
            </div>
            <div className="system-grid">
              <div className="sys-row">
                <div className="sys-row-label"><Cpu size={11} style={{ verticalAlign: -1 }} /> Graphics</div>
                <div className="sys-row-value" title={gpu?.name}>{gpu ? gpu.name : 'No NVIDIA GPU'}</div>
                <div className="sys-row-sub">{gpu ? `${gpu.memoryUsedMb} / ${gpu.memoryTotalMb} MB VRAM · ${gpu.utilization}% · ${gpu.temperature}°C` : 'FFmpeg + Sharp run on CPU.'}</div>
                {gpu && gpu.memoryTotalMb > 0 && <Meter pct={(gpu.memoryUsedMb / gpu.memoryTotalMb) * 100} />}
              </div>
              <div className="sys-row">
                <div className="sys-row-label"><MemoryStick size={11} style={{ verticalAlign: -1 }} /> Memory</div>
                <div className="sys-row-value">{formatBytes(mem?.used)} <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>/ {formatBytes(mem?.total)}</span></div>
                <div className="sys-row-sub">{mem ? `${Math.round((mem.used / Math.max(1, mem.total)) * 100)}% in use` : 'Unavailable'}</div>
                {mem && <Meter pct={(mem.used / Math.max(1, mem.total)) * 100} tone="info" />}
              </div>
              <div className="sys-row">
                <div className="sys-row-label"><HardDrive size={11} style={{ verticalAlign: -1 }} /> Storage</div>
                <div className="sys-row-value">{disk ? formatBytes(disk.free) : '—'} <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>free</span></div>
                <div className="sys-row-sub">MODUS library uses {formatBytes(storageBytes)}{disk ? ` · ${formatBytes(disk.total)} disk` : ''}</div>
                {disk && <Meter pct={(disk.used / Math.max(1, disk.total)) * 100} />}
              </div>
              <div className="sys-row">
                <div className="sys-row-label"><Activity size={11} style={{ verticalAlign: -1 }} /> Processor</div>
                <div className="sys-row-value">{system?.cpu?.cores ?? '—'} <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>threads</span></div>
                <div className="sys-row-sub" title={system?.cpu?.model}>{system?.cpu?.model || 'CPU'} · load {Number(system?.cpu?.load || 0).toFixed(2)}</div>
              </div>
            </div>
            <div className="divider" />
            <div className="col gap-6">
              <div className="kv"><span>FFmpeg / FFprobe</span><span className="mono-small">{system?.tools?.ffmpeg ? 'Available' : 'Missing'}</span></div>
              <div className="kv"><span>Sharp image engine</span><span className="mono-small">Available</span></div>
              <div className="kv"><span>Blender</span><span className="mono-small">{system?.tools?.blender?.available ? (system.tools.blender.version || 'Available') : 'Not configured'}</span></div>
              <div className="kv"><span>Platform</span><span className="mono-small">{system?.platform || '—'}</span></div>
            </div>
          </section>

          {/* Recent assets */}
          <section className="dash-panel">
            <div className="panel-title">
              <h2><Images size={16} />Recent assets</h2>
              <Link to="/media" className="btn btn-ghost btn-sm">Open library<ArrowRight size={14} /></Link>
            </div>
            {data?.assets?.length ? (
              <div className="asset-grid asset-grid-sm">
                {(data.assets as Asset[]).slice(0, 6).map((a) => (
                  <Link key={a.id} to="/media" className="asset-card">
                    <AssetThumb asset={a} />
                    <div className="asset-info">
                      <div className="asset-name" title={a.name}>{a.name}</div>
                      <div className="asset-meta">{kindLabel(a.kind)} · {formatBytes(a.size)}</div>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <EmptyState icon={<Images size={22} />} title="Library is empty" text="Upload media or generate art in a studio. Every result is saved here." />
            )}
          </section>

          <InfoNote tone="neutral" icon={<AlertTriangle size={15} />}>
            Local processing depends on this computer's hardware. AI models such as Stable Diffusion, FLUX, Whisper and music models are not installed by default. Add them in Model Manager or Settings when you need them.
          </InfoNote>
        </aside>
      </div>

      {/* Create Project quick modal */}
      <Modal
        open={createOpen}
        onClose={() => { if (!creating) setCreateOpen(false); }}
        title={<span className="dash-create-title"><Plus size={17} />Create Project</span>}
        subtitle="A new local project opens in Projects with the details panel ready."
        size="md"
        footer={
          <>
            <button type="button" className="btn" onClick={() => setCreateOpen(false)} disabled={creating}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={() => { void createProject(); }} disabled={creating || !createName.trim()}>
              {creating ? <Spinner size={14} /> : <Plus size={15} />}{creating ? 'Creating…' : 'Create project'}
            </button>
          </>
        }
      >
        <div className="col gap-12">
          {createError && <div className="inline-error"><AlertTriangle size={14} /><span>{createError}</span></div>}
          <div className="field">
            <label className="label" htmlFor="dash-new-name">Project name</label>
            <input id="dash-new-name" className="input" value={createName} onChange={(e) => setCreateName(e.target.value)} placeholder="e.g. Crimson Horizon — Music Video" maxLength={100} autoFocus onKeyDown={(e) => { if (e.key === 'Enter' && createName.trim() && !creating) void createProject(); }} />
          </div>
          <div className="form-grid">
            <div className="field">
              <label className="label" htmlFor="dash-new-type">Project type</label>
              <select id="dash-new-type" className="select" value={createType} onChange={(e) => setCreateType(e.target.value)}>
                {STUDIO_TAGS.map((t) => <option key={t} value={t}>{projectTypeLabel(t)}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="label">Workspace</label>
              <div className="input dash-readonly-field">{studioName} · Local</div>
            </div>
          </div>
          <div className="field">
            <label className="label" htmlFor="dash-new-desc">Description <span className="muted">(optional)</span></label>
            <textarea id="dash-new-desc" className="textarea" rows={3} value={createDesc} onChange={(e) => setCreateDesc(e.target.value)} placeholder="What are you making?" maxLength={2000} />
          </div>
          <div className="dash-create-hint"><InfoNote tone="neutral">You can add a cover, assets and versions after the project is created. When a studio is open, the active project is used automatically.</InfoNote></div>
        </div>
      </Modal>

      <RatingModal open={ratingOpen} onClose={closeRating} onSaved={setRating} />
      <BugReportModal open={bugOpen} onClose={() => setBugOpen(false)} />
    </div>
  );
}
