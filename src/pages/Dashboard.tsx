import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  LayoutDashboard, Sparkles, FolderKanban, Images, MonitorPlay, Scissors, Workflow, ArrowRight, Cpu, HardDrive, MemoryStick,
  Activity, Server, Boxes, AudioLines, BrainCircuit, Mic, Film, CheckCircle2, XCircle, AlertTriangle, Clock, RefreshCw,
  Wand2, PenTool, SlidersHorizontal, Clapperboard, Disc3, Music, Captions, ImagePlay, RefreshCw as ConvertIcon, Share2, Users, Settings, Play, Zap, BookOpen, Star, Bug,
  Plus, Wrench, PersonStanding,
} from 'lucide-react';
import { PageHeader, Metric, Badge, AssetThumb, ProgressBar, InfoNote, EmptyState, Spinner, cx } from '../components/ui';
import { api, formatBytes, timeAgo, statusLabel, projectTypeLabel, kindLabel, fmtTime } from '../lib/api';
import { useAuth, useWorkspace } from '../lib/store';
import { NAV } from '../components/Shell';
import RatingModal from '../components/RatingModal';
import BugReportModal from '../components/BugReportModal';
import { APP_VERSION, CHANGELOG, CHANGE_KINDS, CHANGE_KIND_LABEL, type ChangeKind } from '../lib/changelog';
import { markRatingPrompted, ratingPrompted, readRating, type ModusRating } from '../lib/feedback';
import type { Asset, Project } from '../lib/types';
import '../styles/workspace.css';

const LAUNCH_ICONS: Record<string, any> = {
  '/': LayoutDashboard, '/core': Sparkles, '/projects': FolderKanban, '/assets': Images, '/image': Wand2, '/design': PenTool, '/photo': SlidersHorizontal,
  '/video': Clapperboard, '/music-videos': Disc3, '/audio': AudioLines, '/captions': Captions, '/clipper': Scissors,
  '/gif': ImagePlay, '/animation': Boxes, '/workflows': Workflow, '/converter': ConvertIcon, '/renders': MonitorPlay, '/models': Cpu, '/social': Share2, '/settings': Settings, '/broadcast': MonitorPlay, '/vtuber': PersonStanding,
};

const FEATURED_MODULES = [
  { to: '/broadcast', icon: MonitorPlay, tag: 'Live', label: 'MODUS Broadcast Studio', desc: 'OBS + Streamlabs-style scenes, audio, recording and multistream.' },
  { to: '/vtuber', icon: PersonStanding, tag: 'Avatar', label: 'MODUS VTuber Studio', desc: '2D and VRM avatars, auto-rig, face/hand/body tracking, poses, keyframes, drawing mode, MIDI, lip sync, emotes, node automation and output window.' },
  { to: '/video-pro', icon: Clapperboard, tag: 'Video', label: 'Video Studio Pro', desc: 'Edit, motion VFX, encoder, audio suite and animation.' },
  { to: '/music-pro', icon: Music, tag: 'Audio', label: 'Music Studio Pro', desc: 'DAW workspaces, synths, song maker, stems and mastering.' },
  { to: '/image-pro', icon: Wand2, tag: 'Image', label: 'Image Studio Pro', desc: 'Layers, masks, filters, PSD and pro image editing.' },
];

const DASH_UPDATE_LIMIT = 2;
const UPDATE_KIND_ICON: Record<ChangeKind, typeof Plus> = { new: Plus, fixed: Wrench, updated: RefreshCw };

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
  const { user, isAdmin, studioName } = useAuth();
  const { activeProjectId } = useWorkspace();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [rating, setRating] = useState<ModusRating | null>(null);
  const [ratingOpen, setRatingOpen] = useState(false);
  const [bugOpen, setBugOpen] = useState(false);
  const timer = useRef<any>(null);

  const load = useCallback(async (force = false) => {
    try {
      if (force) {
        await api('/api/system?force=1').catch(() => {});
      }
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
    load();
    timer.current = setInterval(() => load(), 30000);
    return () => clearInterval(timer.current);
  }, [load]);

  // Read the saved rating and show the popup once per app version.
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

  const stats = useMemo(() => {
    if (!data) return [];
    const c = data.counts || {};
    return [
      { label: 'Projects', value: c.projects ?? 0, icon: FolderKanban, to: '/projects' },
      { label: 'Library assets', value: c.assets ?? 0, icon: Images, to: '/assets' },
      { label: 'Completed renders', value: c.renders ?? 0, icon: MonitorPlay, to: '/renders' },
      { label: 'Pending clips', value: c.pendingClips ?? 0, icon: Scissors, to: '/clipper' },
      { label: 'Workflows', value: c.workflows ?? 0, icon: Workflow, to: '/workflows' },
      { label: 'Library storage', value: formatBytes(storageBytes), icon: HardDrive, to: '/assets' },
    ];
  }, [data, storageBytes]);

  const firstName = (user?.name || '').trim().split(/\s+/)[0] || 'Creator';
  const latestRelease = CHANGELOG[0];

  if (loading) {
    return <div className="page"><PageHeader eyebrow={studioName} title="Dashboard" subtitle="Loading your private studio…" /><div className="loading-block"><Spinner size={20} /><span>Reading workspace…</span></div></div>;
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow={`${user?.role === 'viewer' ? 'Team workspace' : 'Private workspace'} · ${studioName}`}
        title="Dashboard"
        icon={<LayoutDashboard size={20} />}
        subtitle="One platform for every creative discipline. Start a production, check the engines and jump back into active work."
        actions={
          <>
            <button className="btn" onClick={() => { setRefreshing(true); load(true); }} disabled={refreshing}>{refreshing ? <Spinner size={15} /> : <RefreshCw size={15} />}Refresh</button>
            <Link className="btn" to="/guides"><BookOpen size={15} />How-to Guides</Link>
            <Link className="btn" to="/projects"><FolderKanban size={15} />Projects</Link>
            <Link className="btn btn-primary" to="/core"><Sparkles size={15} />Open Creative Core</Link>
          </>
        }
      />

      {error && <InfoNote tone="red">{error}</InfoNote>}

      <section className="dash-hero">
        <div className="dash-hero-grid">
          <div className="dash-hero-copy">
            <div className="eyebrow">MODUS — CREATE WITHOUT LIMITS.</div>
            <div className="dash-hero-title">ONE PLATFORM. <span>EVERY CREATIVE DISCIPLINE.</span></div>
            <p className="dash-hero-sub">
              Welcome back, <strong style={{ color: 'var(--text)' }}>{firstName}</strong>. Jump into a featured module, browse every tool, or open Creative Core to plan a full production.
            </p>
            <div className="dash-hero-actions">
              <button type="button" className="dash-rate-pill" onClick={() => setRatingOpen(true)} title="Rate MODUS and send feedback">
                <Star size={14} fill="currentColor" />{rating ? `Your rating: ${rating.rating}/5` : 'Rate MODUS'}
              </button>
              <button type="button" className="dash-rate-pill dash-bug-pill" onClick={() => setBugOpen(true)} title="Report a bug and let MODUS try to fix it automatically">
                <Bug size={14} />Report a bug
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => document.getElementById('dash-all-modules')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                <Boxes size={14} />Browse all modules
              </button>
            </div>
          </div>
          <div className="dash-featured">
            <div className="dash-featured-head">
              <span className="dash-featured-label">Featured modules</span>
              <Link to="/guides" className="dash-featured-more">How-to Guides<ArrowRight size={12} /></Link>
            </div>
            <div className="dash-feature-grid">
              {FEATURED_MODULES.map((m) => {
                const Icon = m.icon;
                return (
                  <Link key={m.to} to={m.to} className="dash-feature" title={`Open ${m.label}`}>
                    <span className="dash-feature-icon"><Icon size={17} /></span>
                    <span className="dash-feature-body">
                      <span className="dash-feature-top"><strong>{m.label}</strong><span className="dash-feature-tag">{m.tag}</span></span>
                      <span className="dash-feature-desc">{m.desc}</span>
                    </span>
                    <ArrowRight size={14} className="dash-feature-arrow" />
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <div className="dash-stats">
        {stats.map((s) => {
          const Icon = s.icon;
          return (
            <Link key={s.label} to={s.to} className="metric card-hover" style={{ display: 'block', color: 'inherit' }}>
              <div className="metric-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Icon size={13} />{s.label}</div>
              <div className="metric-value">{s.value}</div>
            </Link>
          );
        })}
      </div>

      <section className="card card-pad dash-updates" aria-label="Latest updates">
        <div className="panel-title">
          <h2><Sparkles size={16} />What's new</h2>
          <Link to="/whats-new" className="btn btn-ghost btn-sm">All updates<ArrowRight size={14} /></Link>
        </div>
        <div className="dash-update-head">
          <div className="dash-update-meta">
            <Badge tone="green" dot>v{latestRelease.version}</Badge>
            <span>Latest release</span>
            <span>·</span>
            <span>{formatReleaseDate(latestRelease.date)}</span>
          </div>
          <h3 className="dash-update-title">{latestRelease.title}</h3>
        </div>
        <div className="dash-update-groups">
          {CHANGE_KINDS.map((kind) => {
            const kindItems = latestRelease.items.filter((item) => item.kind === kind);
            if (!kindItems.length) return null;
            const Icon = UPDATE_KIND_ICON[kind];
            const extra = kindItems.length - DASH_UPDATE_LIMIT;
            return (
              <div key={kind} className={cx('dash-update-group', `dash-update-${kind}`)}>
                <div className="dash-update-group-head">
                  <Icon size={12} />
                  <span>{CHANGE_KIND_LABEL[kind]}</span>
                  <span className="dash-update-count">{kindItems.length}</span>
                </div>
                <ul className="dash-update-list">
                  {kindItems.slice(0, DASH_UPDATE_LIMIT).map((item, i) => (
                    <li key={i}>{item.text}</li>
                  ))}
                </ul>
                {extra > 0 && (
                  <Link to="/whats-new" className="dash-update-more">
                    View {extra} more in What's New<ArrowRight size={11} />
                  </Link>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <div className="dash-cols">
        <div className="col gap-16" style={{ minWidth: 0 }}>
          <section className="card card-pad">
            <div className="panel-title">
              <h2><FolderKanban size={16} />Continue work</h2>
              <Link to="/projects" className="btn btn-ghost btn-sm">All projects<ArrowRight size={14} /></Link>
            </div>
            {data?.projects?.length ? (
              <div className="proj-grid">
                {(data.projects as Project[]).slice(0, 4).map((p) => (
                  <Link key={p.id} to="/projects" className={cx('proj-card', p.id === activeProjectId && 'active')}>
                    <div className="proj-cover">
                      {p.coverUrl ? <img src={p.coverUrl} alt={p.name} loading="lazy" /> : <div className="proj-cover-fallback"><Film size={30} /></div>}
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
              <EmptyState icon={<FolderKanban size={22} />} title="No projects yet" text="Create a project or let Creative Core build one for you." action={<Link to="/core" className="btn btn-primary btn-sm"><Sparkles size={14} />Start with Creative Core</Link>} />
            )}
          </section>

          <section className="card card-pad">
            <div className="panel-title">
              <h2><Images size={16} />Recent assets</h2>
              <Link to="/assets" className="btn btn-ghost btn-sm">Open library<ArrowRight size={14} /></Link>
            </div>
            {data?.assets?.length ? (
              <div className="asset-grid asset-grid-sm">
                {(data.assets as Asset[]).slice(0, 8).map((a) => (
                  <Link key={a.id} to="/assets" className="asset-card">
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

          <section id="dash-all-modules" className="card card-pad">
            <div className="panel-title">
              <h2><Boxes size={16} />All modules</h2>
              <span className="eyebrow">{NAV.reduce((n, s) => n + s.items.length, 0)} connected tools</span>
            </div>
            {NAV.map((section) => (
              <div key={section.label} style={{ marginBottom: 12 }}>
                <div className="nav-label" style={{ padding: '4px 0 6px' }}>{section.label}</div>
                <div className="launch-grid">
                  {section.items.map((item) => {
                    const Icon = LAUNCH_ICONS[item.path] || item.icon;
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

        <div className="col gap-16" style={{ minWidth: 0 }}>
          <section className="card card-pad">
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

          <section className="card card-pad">
            <div className="panel-title">
              <h2><Zap size={16} />Engines & connectors</h2>
              <Link to="/settings" className="btn btn-ghost btn-sm">Configure<ArrowRight size={14} /></Link>
            </div>
            <div className="connector-list">
              <Connector
                icon={Cpu}
                name="Local procedural engine"
                desc="Original art, motion scenes and audio tools run on this computer. No account needed."
                tone="green"
                status="Ready"
              />
              <Connector
                icon={Boxes}
                name="ComfyUI"
                desc={ai?.comfyui?.reachable ? `${ai.comfyui.url} · ${ai.comfyui.checkpoints?.length ?? 0} checkpoint(s)` : ai?.comfyui?.url ? `Not reachable at ${ai.comfyui.url}` : 'No ComfyUI URL set. Add one in Settings to use diffusion models.'}
                tone={ai?.comfyui?.reachable ? 'green' : ai?.comfyui?.url ? 'red' : 'neutral'}
                status={ai?.comfyui?.reachable ? 'Connected' : ai?.comfyui?.url ? 'Offline' : 'Not set'}
              />
              <Connector
                icon={BrainCircuit}
                name="Local LLM"
                desc={ai?.llm?.reachable ? `${ai.llm.model} at ${ai.llm.url}` : ai?.llm?.configured ? `Not reachable at ${ai.llm.url}` : 'Optional OpenAI-compatible endpoint for Creative Core plans and translation.'}
                tone={ai?.llm?.reachable ? 'green' : ai?.llm?.configured ? 'red' : 'neutral'}
                status={ai?.llm?.reachable ? 'Connected' : ai?.llm?.configured ? 'Offline' : 'Not set'}
              />
              <Connector
                icon={Mic}
                name="Whisper speech-to-text"
                desc={ai?.whisper?.reachable ? `${ai.whisper.url}` : ai?.whisper?.configured ? `Not reachable at ${ai.whisper.url}` : 'Optional local Whisper server for automatic transcription.'}
                tone={ai?.whisper?.reachable ? 'green' : ai?.whisper?.configured ? 'red' : 'neutral'}
                status={ai?.whisper?.reachable ? 'Connected' : ai?.whisper?.configured ? 'Offline' : 'Not set'}
              />
              <Connector
                icon={Server}
                name="Blender"
                desc={ai?.blender?.available ? `${ai.blender.version || 'Blender'} · ${ai.blender.path}` : 'Not found. Set the Blender path in Settings for external 3D work.'}
                tone={ai?.blender?.available ? 'green' : 'neutral'}
                status={ai?.blender?.available ? 'Available' : 'Not set'}
              />
            </div>
            {ai?.privacy && <div className="mt-12"><InfoNote tone="blue">{ai.privacy}</InfoNote></div>}
          </section>

          <section className="card card-pad">
            <div className="panel-title">
              <h2><Clock size={16} />Recent jobs</h2>
              <Link to="/renders" className="btn btn-ghost btn-sm">Render Center<ArrowRight size={14} /></Link>
            </div>
            {data?.jobs?.length ? (
              <div>
                {data.jobs.slice(0, 6).map((j: any) => (
                  <div className="list-row" key={j.id}>
                    <div className="list-row-icon">{j.status === 'done' ? <CheckCircle2 size={15} color="var(--accent)" /> : j.status === 'failed' ? <XCircle size={15} color="var(--danger)" /> : j.status === 'running' ? <Spinner size={14} /> : <Clock size={15} />}</div>
                    <div className="list-row-main">
                      <div className="list-row-title">{j.label}</div>
                      <div className="list-row-sub">{j.status === 'running' ? `Rendering ${Math.round(j.progress || 0)}%` : `${statusLabel(j.status)} · ${timeAgo(j.created_at)}`}</div>
                      {j.status === 'running' && <div className="mt-4"><ProgressBar value={j.progress || 0} /></div>}
                    </div>
                    <Badge tone={j.status === 'done' ? 'green' : j.status === 'failed' ? 'red' : j.status === 'running' ? 'blue' : 'neutral'}>{statusLabel(j.status)}</Badge>
                  </div>
                ))}
              </div>
            ) : (
              <div className="muted fs-12">No jobs yet. Renders, conversions and exports will appear here.</div>
            )}
          </section>

          <section className="card card-pad">
            <div className="panel-title">
              <h2><Activity size={16} />Recent activity</h2>
            </div>
            {data?.activity?.length ? (
              <div>
                {data.activity.slice(0, 8).map((a: any) => (
                  <div className="list-row" key={a.id}>
                    <div className="list-row-main">
                      <div className="list-row-title" style={{ fontWeight: 450 }}>{a.detail || a.action}</div>
                      <div className="list-row-sub">{a.user_name || 'System'} · {a.action} · {timeAgo(a.created_at)}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="muted fs-12">No activity recorded yet.</div>
            )}
          </section>

          <InfoNote tone="neutral" icon={<AlertTriangle size={15} />}>
            Local processing depends on this computer's hardware. AI models such as Stable Diffusion, FLUX, Whisper and music models are not installed by default. Add them in Model Manager or Settings when you need them.
          </InfoNote>
        </div>
      </div>

      <RatingModal open={ratingOpen} onClose={closeRating} onSaved={setRating} />
      <BugReportModal open={bugOpen} onClose={() => setBugOpen(false)} />
    </div>
  );
}
