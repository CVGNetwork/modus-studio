import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  MonitorPlay, RefreshCw, X, Download, ExternalLink, Trash2, RotateCcw, ChevronDown, ChevronUp,
  Clock, AlertTriangle, Check, Film, Image as ImageIcon, Scissors, Music, Sparkles, Workflow, Captions, Disc3,
} from 'lucide-react';
import { PageHeader, Badge, Spinner, InfoNote, EmptyState, ProgressBar, Metric } from '../components/ui';
import { api, fmtTime, formatBytes, timeAgo } from '../lib/api';
import { useAuth, useWorkspace, useToast } from '../lib/store';
import type { Asset, Job } from '../lib/types';
import '../styles/clipper.css';

type TabKey = 'active' | 'done' | 'failed' | 'all';

const TYPE_META: Record<string, { label: string; icon: any }> = {
  image_generate: { label: 'Image generation', icon: ImageIcon },
  image_op: { label: 'Image tool', icon: ImageIcon },
  motion_video: { label: 'Motion scene', icon: Film },
  music_video_render: { label: 'Music video', icon: Disc3 },
  timeline_render: { label: 'Timeline export', icon: Film },
  audio_fx: { label: 'Audio effect', icon: Music },
  audio_sfx: { label: 'SFX synthesis', icon: Sparkles },
  gif: { label: 'GIF creation', icon: Sparkles },
  convert: { label: 'Format conversion', icon: RefreshCw },
  caption_burn: { label: 'Caption burn-in', icon: Captions },
  clip_export: { label: 'Clip export', icon: Scissors },
  workflow: { label: 'Workflow run', icon: Workflow },
};

function typeMeta(type: string) {
  return TYPE_META[type] || { label: type, icon: MonitorPlay };
}

function statusTone(status: string): 'neutral' | 'blue' | 'green' | 'red' | 'amber' {
  if (status === 'queued') return 'neutral';
  if (status === 'running') return 'blue';
  if (status === 'done') return 'green';
  if (status === 'failed') return 'red';
  return 'amber';
}

function statusLabel(status: string) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function outputAsset(job: Job): Asset | null {
  return job.asset || job.output?.asset || job.output?.assets?.[0] || null;
}

function jobDurationMs(job: Job): number | null {
  if (!job.started_at) return null;
  const start = new Date(job.started_at).getTime();
  const end = job.finished_at ? new Date(job.finished_at).getTime() : Date.now();
  if (Number.isNaN(start) || Number.isNaN(end)) return null;
  return Math.max(0, end - start);
}

function summariseInput(input: Record<string, any>): string {
  const parts: string[] = [];
  for (const key of ['prompt', 'assetId', 'audioAssetId', 'videoAssetId', 'engine', 'style', 'aspect', 'target', 'format', 'op', 'workflowId']) {
    const v = input?.[key];
    if (v !== undefined && v !== null && v !== '') {
      const s = String(v);
      parts.push(`${key}: ${s.length > 46 ? `${s.slice(0, 46)}…` : s}`);
    }
  }
  return parts.slice(0, 4).join(' · ') || 'No summary fields';
}

export default function RenderCenter() {
  const { projects } = useWorkspace();
  const { canWrite } = useAuth();
  const toast = useToast();

  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState<TabKey>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number>(0);
  const [refreshing, setRefreshing] = useState(false);
  const tickRef = useRef(0);

  const load = useCallback(async (silent = false) => {
    const my = ++tickRef.current;
    if (!silent) setRefreshing(true);
    try {
      const data = await api('/api/jobs?limit=120');
      if (my !== tickRef.current) return;
      setJobs(data.jobs || []);
      setLoadError('');
      setLastUpdated(Date.now());
    } catch (e: any) {
      if (my === tickRef.current) setLoadError(e?.message || 'Could not load the render queue.');
    } finally {
      if (my === tickRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    load(false);
    const t = setInterval(() => load(true), 2500);
    return () => clearInterval(t);
  }, [load]);

  const projectName = useCallback((id?: string | null) => {
    if (!id) return '';
    return projects.find((p) => p.id === id)?.name || '';
  }, [projects]);

  const active = useMemo(() => jobs.filter((j) => j.status === 'queued' || j.status === 'running'), [jobs]);
  const done = useMemo(() => jobs.filter((j) => j.status === 'done'), [jobs]);
  const failed = useMemo(() => jobs.filter((j) => j.status === 'failed' || j.status === 'cancelled'), [jobs]);
  const counts: Record<TabKey, number> = { active: active.length, done: done.length, failed: failed.length, all: jobs.length };

  const shown = useMemo(() => {
    if (tab === 'active') return active;
    if (tab === 'done') return done;
    if (tab === 'failed') return failed;
    return jobs;
  }, [tab, jobs, active, done, failed]);

  const queuedCount = active.filter((j) => j.status === 'queued').length;
  const runningCount = active.filter((j) => j.status === 'running').length;
  const hardFailed = jobs.filter((j) => j.status === 'failed').length;

  const act = async (job: Job, action: 'cancel' | 'remove' | 'retry') => {
    setBusy(job.id);
    try {
      if (action === 'cancel') {
        await api(`/api/jobs/${job.id}`, { method: 'DELETE' });
        toast.success(`Cancelled “${job.label}”.`);
      } else if (action === 'remove') {
        await api(`/api/jobs/${job.id}`, { method: 'DELETE' });
        setJobs((prev) => prev.filter((j) => j.id !== job.id));
        toast.success('Job record removed. Output files in the library are not deleted.');
      } else {
        const res = await api('/api/jobs', { body: { type: job.type, input: job.input || {}, label: job.label } });
        toast.success(`Queued again as a new job${res.job?.id ? ` (${res.job.id})` : ''}.`);
      }
      if (expanded === job.id && action === 'remove') setExpanded(null);
      await load(true);
    } catch (e: any) {
      toast.error(e?.message || 'The action failed.');
    } finally {
      setBusy(null);
    }
  };

  const tabs: { key: TabKey; label: string }[] = [
    { key: 'active', label: 'Active' },
    { key: 'done', label: 'Completed' },
    { key: 'failed', label: 'Failed' },
    { key: 'all', label: 'All' },
  ];

  return (
    <div className="page rc-page">
      <PageHeader
        eyebrow="AUTOMATE · RENDER CENTER"
        title="Render Center"
        icon={<MonitorPlay size={20} />}
        subtitle="Track every local render, export and conversion job. See live progress, read errors, retry failed work and open finished assets."
        actions={
          <>
            <Badge tone={active.length ? 'blue' : 'green'} dot>{active.length ? `${active.length} active` : 'Queue idle'}</Badge>
            <button className="btn" onClick={() => load(false)} disabled={refreshing}>
              <RefreshCw size={15} className={refreshing ? 'spin' : ''} />Refresh
            </button>
          </>
        }
      />

      <div className="rc-metrics">
        <Metric label="Active jobs" value={active.length} sub={`${queuedCount} queued · ${runningCount} running`} tone={active.length ? 'blue' : undefined} />
        <Metric label="Completed" value={done.length} sub="Rendered and saved to the library" tone="green" />
        <Metric label="Failed / cancelled" value={failed.length} sub={`${hardFailed} failed · ${failed.length - hardFailed} cancelled`} tone={failed.length ? 'amber' : undefined} />
        <Metric label="Jobs loaded" value={jobs.length} sub={lastUpdated ? `Updated ${new Date(lastUpdated).toLocaleTimeString()}` : 'Recent history'} />
      </div>

      {loadError && (
        <div className="inline-error"><AlertTriangle size={14} /><span>{loadError} <button className="btn-link" onClick={() => load(false)}>Try again</button></span></div>
      )}

      <div className="rc-tabs-row">
        <div className="tabs">
          {tabs.map((t) => (
            <button key={t.key} type="button" className={`tab ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>
              {t.label}<span className="tab-count">{counts[t.key]}</span>
            </button>
          ))}
        </div>
        <div className="mono-small rc-poll-note"><span className="pulse-dot" />Auto-refresh every 2.5 s</div>
      </div>

      {loading ? (
        <div className="loading-block"><Spinner size={20} /><span>Loading render queue…</span></div>
      ) : shown.length === 0 ? (
        <EmptyState
          icon={<MonitorPlay size={24} />}
          title={tab === 'active' ? 'No active renders' : tab === 'done' ? 'No completed renders yet' : tab === 'failed' ? 'No failed or cancelled jobs' : 'No jobs yet'}
          text={tab === 'active' ? 'The queue is empty. Start a render in any studio — image generation, video, editor export, audio, GIF, conversion or a workflow.' : 'Jobs appear here as soon as you run a tool anywhere in MODUS.'}
          action={
            <div className="tool-row" style={{ justifyContent: 'center' }}>
              <Link to="/image" className="btn btn-primary btn-sm"><ImageIcon size={14} />Image Studio</Link>
              <Link to="/editor" className="btn btn-sm"><Film size={14} />Video Editor</Link>
              <Link to="/workflows" className="btn btn-sm"><Workflow size={14} />Workflows</Link>
            </div>
          }
        />
      ) : (
        <div className="rc-list">
          {shown.map((job) => {
            const meta = typeMeta(job.type);
            const Icon = meta.icon;
            const asset = job.status === 'done' ? outputAsset(job) : null;
            const pName = projectName(job.project_id);
            const durMs = jobDurationMs(job);
            const isExpanded = expanded === job.id;
            const isBusy = busy === job.id;
            const isActive = job.status === 'queued' || job.status === 'running';
            return (
              <article key={job.id} className={`rc-job rc-job-${job.status}`}>
                <div className="rc-job-main">
                  <div className={`rc-job-icon rc-job-icon-${job.status}`}><Icon size={17} /></div>

                  <div className="rc-job-body">
                    <div className="rc-job-titlerow">
                      <div className="rc-job-title truncate" title={job.label}>{job.label}</div>
                      <Badge tone={statusTone(job.status)} dot>{statusLabel(job.status)}</Badge>
                    </div>
                    <div className="rc-job-meta">
                      <span className="rc-type-tag">{meta.label}</span>
                      {pName && <span className="rc-meta-item"><span className="rc-meta-dot" />{pName}</span>}
                      <span className="rc-meta-item"><Clock size={11} />{timeAgo(job.created_at)}</span>
                      {durMs !== null && <span className="rc-meta-item mono">{job.status === 'running' ? 'elapsed ' : ''}{fmtTime(durMs / 1000)}</span>}
                      {job.output?.width && job.output?.height && <span className="rc-meta-item mono">{job.output.width}×{job.output.height}</span>}
                    </div>
                    <div className="rc-job-summary truncate" title={summariseInput(job.input || {})}>{summariseInput(job.input || {})}</div>

                    {isActive && (
                      <div className="rc-progress-row">
                        <ProgressBar value={job.progress || 0} tone={job.status === 'queued' ? 'amber' : 'blue'} showLabel />
                        <span className="rc-progress-state">{job.status === 'queued' ? 'Waiting for the local worker…' : 'Rendering locally…'}</span>
                      </div>
                    )}

                    {job.status === 'failed' && job.error && (
                      <div className="inline-error rc-job-error"><AlertTriangle size={14} /><span>{job.error}</span></div>
                    )}

                    {asset && (
                      <div className="rc-asset-row">
                        <div className="rc-asset-thumb">
                          {asset.hasThumb || ['image', 'gif'].includes(asset.kind) ? (
                            <img src={asset.thumbUrl || `/api/assets/${asset.id}/thumb`} alt={asset.name} loading="lazy" />
                          ) : (
                            <MonitorPlay size={18} />
                          )}
                        </div>
                        <div className="grow" style={{ minWidth: 0 }}>
                          <div className="rc-asset-name truncate" title={asset.name}>{asset.name}</div>
                          <div className="mono-small">{asset.ext?.toUpperCase()} · {formatBytes(asset.size)} · saved to library</div>
                        </div>
                        <div className="rc-asset-actions">
                          <a className="btn btn-sm btn-primary" href={`/api/assets/${asset.id}/download`}><Download size={13} />Download</a>
                          <a className="btn btn-sm" href={asset.fileUrl || `/api/assets/${asset.id}/file`} target="_blank" rel="noreferrer"><ExternalLink size={13} />Open</a>
                          <Link className="btn btn-sm btn-ghost" to="/assets">Library</Link>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="rc-job-actions">
                    {job.status === 'queued' && (
                      <button className="btn btn-sm btn-warn" onClick={() => act(job, 'cancel')} disabled={!canWrite || isBusy}>
                        {isBusy ? <Spinner size={13} /> : <X size={13} />}Cancel
                      </button>
                    )}
                    {job.status === 'running' && (
                      <span className="rc-run-note" title="Running jobs are not interrupted to avoid half-written files.">Running — cannot cancel safely</span>
                    )}
                    {(job.status === 'failed' || job.status === 'cancelled') && (
                      job.type === 'workflow' ? (
                        <Link to="/workflows" className="btn btn-sm btn-soft" title="Workflow runs start from the Workflow Builder"><Workflow size={13} />Workflows</Link>
                      ) : (
                        <button className="btn btn-sm btn-soft" onClick={() => act(job, 'retry')} disabled={!canWrite || isBusy} title="Queue the same job again as a new job">
                          {isBusy ? <Spinner size={13} /> : <RotateCcw size={13} />}Retry
                        </button>
                      )
                    )}
                    {!isActive && (
                      <button className="btn btn-sm btn-ghost btn-icon" onClick={() => act(job, 'remove')} disabled={!canWrite || isBusy} title="Remove this record (keeps library files)" aria-label="Remove job record">
                        <Trash2 size={14} />
                      </button>
                    )}
                    <button className="btn btn-sm btn-ghost btn-icon" onClick={() => setExpanded(isExpanded ? null : job.id)} title={isExpanded ? 'Hide details' : 'Show details'} aria-label={isExpanded ? 'Hide details' : 'Show details'} aria-expanded={isExpanded}>
                      {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="rc-job-details">
                    <div className="rc-detail-grid">
                      <div>
                        <div className="label">JOB ID</div>
                        <div className="mono fs-11">{job.id}</div>
                      </div>
                      <div>
                        <div className="label">TYPE</div>
                        <div className="mono fs-11">{job.type}</div>
                      </div>
                      <div>
                        <div className="label">CREATED</div>
                        <div className="fs-12">{new Date(job.created_at).toLocaleString()}</div>
                      </div>
                      <div>
                        <div className="label">STARTED / FINISHED</div>
                        <div className="fs-12">{job.started_at ? new Date(job.started_at).toLocaleTimeString() : '—'} / {job.finished_at ? new Date(job.finished_at).toLocaleTimeString() : job.status === 'running' ? 'running' : '—'}</div>
                      </div>
                    </div>
                    <div>
                      <div className="label" style={{ marginBottom: 5 }}>INPUT</div>
                      <pre className="rc-json">{JSON.stringify(job.input || {}, null, 2)}</pre>
                    </div>
                    {job.output && Object.keys(job.output).length > 0 && (
                      <div>
                        <div className="label" style={{ marginBottom: 5 }}>OUTPUT SUMMARY</div>
                        <pre className="rc-json">{JSON.stringify({
                          ...Object.fromEntries(Object.entries(job.output).filter(([k]) => !['asset', 'assets'].includes(k))),
                          ...(asset ? { asset: { id: asset.id, name: asset.name, kind: asset.kind, size: asset.size } } : {}),
                        }, null, 2)}</pre>
                      </div>
                    )}
                    {job.status === 'failed' && job.error && (
                      <div>
                        <div className="label" style={{ marginBottom: 5 }}>ERROR</div>
                        <pre className="rc-json rc-json-error">{job.error}</pre>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <InfoNote tone="neutral" icon={<Check size={15} />}>
        <strong>How the queue works:</strong> MODUS processes local jobs one at a time in a background worker. Interrupted jobs are re-queued when the server restarts. Removing a record only clears the history entry — it never deletes files from the library. Retrying a failed job creates a new job with the same input. Jobs stay on this computer; external endpoints run only when you configure and choose them.
      </InfoNote>
    </div>
  );
}
