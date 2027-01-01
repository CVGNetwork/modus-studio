import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download, Monitor, Copy, Check, RefreshCw, ShieldCheck, ExternalLink, Info,
  ArrowRight, Package, Power, Trash2, Globe, BarChart3, TrendingUp, Clock,
} from 'lucide-react';
import { PageHeader, Badge, InfoNote, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useToast } from '../lib/store';
import {
  GITHUB_OWNER, GITHUB_REPO, GITHUB_INSTALLER_URL, GITHUB_RELEASE_URL, GITHUB_FEED_URL,
} from '../lib/release';
import {
  assetKindLabel, fetchGitHubDownloads, readCachedGitHubDownloads, readGitHubDownloadHistory,
  type GitHubDownloadHistoryPoint, type GitHubDownloadStats,
} from '../lib/githubDownloads';
import '../styles/download.css';

type UpdateCheck = {
  checkedAt: string;
  latestVersion: string;
  available: boolean;
  upToDate: boolean;
  currentVersion: string;
  publishedAt: string;
  notes: string[];
  file: { platform: string; filename: string; url: string; size: number; sha256: string } | null;
  error: string;
  feedVersion: string;
};

type PendingUpdate = {
  version: string;
  filename: string;
  size: number;
  sha256: string;
  downloadedAt: string;
  notes?: string[];
};

type UpdateDownloadState = {
  busy: boolean;
  phase: 'idle' | 'checking' | 'downloading' | 'verifying' | 'ready' | 'installing' | 'error';
  percent: number;
  bytes: number;
  total: number;
  error: string;
  version: string;
};

type UpdateAutoState = {
  enabled: boolean;
  skippedVersion: string;
  nextCheckAt: string;
  lastRunAt: string;
  status: 'idle' | 'disabled' | 'no-feed' | 'checking' | 'downloading' | 'installing' | 'waiting' | 'error';
  message: string;
};

type UpdateStatus = {
  currentVersion: string;
  platform: 'windows' | 'linux' | 'unsupported';
  standalone: boolean;
  launcherRunning: boolean;
  feedUrl: string;
  feedSource: 'env' | 'package' | 'default' | 'none' | 'config';
  feedConfigured: boolean;
  publicBaseUrl: string;
  autoRestartSupported: boolean;
  check: UpdateCheck | null;
  pending: PendingUpdate | null;
  download: UpdateDownloadState;
  auto: UpdateAutoState;
};

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
}

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString();
}

function formatCount(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Math.max(0, Math.round(n)).toLocaleString();
}

// Older servers may not send newer update fields; fill safe defaults so the page still renders.
function normalizeUpdateStatus(s: UpdateStatus | null): UpdateStatus | null {
  if (!s) return s;
  return {
    ...s,
    autoRestartSupported: Boolean(s.autoRestartSupported),
    download: s.download || { busy: false, phase: 'idle', percent: 0, bytes: 0, total: 0, error: '', version: '' },
    auto: s.auto || { enabled: true, skippedVersion: '', nextCheckAt: '', lastRunAt: '', status: 'idle', message: '' },
  };
}

export default function DownloadPage() {
  const toast = useToast();
  const [upd, setUpd] = useState<UpdateStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [updError, setUpdError] = useState('');
  const [updBusy, setUpdBusy] = useState('');
  const [copied, setCopied] = useState('');
  const [installResult, setInstallResult] = useState<{ autoRestart: boolean; message: string; version: string } | null>(null);
  const chainInstallRef = useRef(false);
  const [gh, setGh] = useState<GitHubDownloadStats | null>(() => readCachedGitHubDownloads());
  const [ghHistory, setGhHistory] = useState<GitHubDownloadHistoryPoint[]>(() => readGitHubDownloadHistory());
  const [ghBusy, setGhBusy] = useState(false);
  const [ghError, setGhError] = useState('');
  const ghLastRequestRef = useRef(0);

  const loadDownloads = useCallback(async (force: boolean) => {
    if (force && Date.now() - ghLastRequestRef.current < 20000) {
      toast.info('Download counts were refreshed a moment ago. Try again in a few seconds.');
      return;
    }
    if (force) ghLastRequestRef.current = Date.now();
    setGhBusy(true);
    setGhError('');
    try {
      const res = await fetchGitHubDownloads({ force });
      setGh(res.stats);
      setGhHistory(res.history);
      if (res.error) {
        setGhError(res.error);
        if (force) toast.error(res.error);
      } else if (force) {
        toast.success('GitHub download counts refreshed.');
      }
    } catch (e: any) {
      const message = String(e?.message || 'Could not read download counts from GitHub.');
      setGhError(message);
      if (force) toast.error(message);
    } finally {
      setGhBusy(false);
    }
  }, [toast]);

  const load = useCallback(async () => {
    setLoading(true);
    setUpdError('');
    try {
      const status = await api<UpdateStatus>('/api/update/status');
      setUpd(normalizeUpdateStatus(status));
    } catch (e: any) {
      setUpdError(e?.message || 'Could not read update status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { void loadDownloads(false); }, [loadDownloads]);

  // Follow a download until the server finishes verifying the package, then install it.
  useEffect(() => {
    if (!upd?.download?.busy) return;
    const timer = setInterval(async () => {
      try {
        const s = normalizeUpdateStatus(await api<UpdateStatus>('/api/update/status'));
        if (!s) return;
        setUpd(s);
        if (!s.download.busy) {
          if (s.download.phase === 'ready') toast.success(`Update v${s.download.version} downloaded and verified with SHA-256.`);
          if (s.download.phase === 'error') toast.error(s.download.error || 'The update download failed.');
        }
      } catch { /* the server may be restarting or unreachable for a moment */ }
    }, 700);
    return () => clearInterval(timer);
  }, [upd?.download?.busy, toast]);

  // Keep this page in step with automatic update checks on GitHub.
  useEffect(() => {
    if (!upd?.auto?.enabled || upd.download.busy) return;
    const timer = setInterval(async () => {
      try {
        const s = normalizeUpdateStatus(await api<UpdateStatus>('/api/update/status'));
        if (!s) return;
        setUpd((prev) => (prev && prev.download.busy ? prev : s));
      } catch { /* the server may be restarting or unreachable for a moment */ }
    }, 5000);
    return () => clearInterval(timer);
  }, [upd?.auto?.enabled, upd?.download?.busy]);

  useEffect(() => {
    if (!upd || typeof window === 'undefined' || window.location.hash !== '#updates') return;
    const t = setTimeout(() => document.getElementById('updates')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
    return () => clearTimeout(t);
  }, [upd]);

  const copy = async (text: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? '' : c)), 1800);
      toast.success(`${label} copied.`);
    } catch {
      toast.error('Could not copy. Select the text and copy it by hand.');
    }
  };

  const setAuto = async (enabled: boolean) => {
    setUpdBusy('auto');
    try {
      const s = await api<UpdateStatus>('/api/update/auto', { method: 'PUT', body: { enabled } });
      setUpd(normalizeUpdateStatus(s));
      setInstallResult(null);
      toast.success(s.auto.enabled ? 'Automatic updates turned on.' : 'Automatic updates turned off.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not change the automatic update setting.');
    } finally {
      setUpdBusy('');
    }
  };

  const checkUpdates = async () => {
    setUpdBusy('check');
    setInstallResult(null);
    try {
      const s = await api<UpdateStatus>('/api/update/check', { method: 'POST', body: {} });
      setUpd(normalizeUpdateStatus(s));
      if (s.check?.error) toast.error(s.check.error);
      else if (s.check?.available) toast.success(`Update v${s.check.latestVersion} is available on GitHub.`);
      else toast.success('MODUS is up to date.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not check for updates.');
    } finally {
      setUpdBusy('');
    }
  };

  const installUpdate = useCallback(async () => {
    setUpdBusy('install');
    try {
      const res = await api<any>('/api/update/install', { method: 'POST', body: {} });
      if (res.status) setUpd(normalizeUpdateStatus(res.status));
      setInstallResult({ autoRestart: Boolean(res.autoRestart), message: String(res.message || ''), version: String(res.version || '') });
      toast.success(String(res.message || 'Update armed.'));
    } catch (e: any) {
      toast.error(e?.message || 'Could not install the update.');
    } finally {
      setUpdBusy('');
    }
  }, [toast]);

  // After the user presses Download & install, install without a second press.
  useEffect(() => {
    if (!chainInstallRef.current || upd?.download?.busy) return;
    if (upd?.pending) {
      chainInstallRef.current = false;
      void installUpdate();
    } else if (upd?.download?.phase === 'error') {
      chainInstallRef.current = false;
    }
  }, [upd, installUpdate]);

  const downloadUpdate = async () => {
    setUpdBusy('download');
    setInstallResult(null);
    chainInstallRef.current = true;
    try {
      const s = await api<UpdateStatus>('/api/update/download', { method: 'POST', body: {} });
      setUpd(normalizeUpdateStatus(s));
    } catch (e: any) {
      chainInstallRef.current = false;
      toast.error(e?.message || 'Could not start the update download.');
    } finally {
      setUpdBusy('');
    }
  };

  const discardUpdate = async () => {
    setUpdBusy('discard');
    chainInstallRef.current = false;
    try {
      const s = await api<UpdateStatus>('/api/update/pending', { method: 'DELETE' });
      setUpd(normalizeUpdateStatus(s));
      setInstallResult(null);
      toast.success('Downloaded update discarded.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not discard the update.');
    } finally {
      setUpdBusy('');
    }
  };

  const updatePending = upd?.pending || null;
  const latestNotes = (updatePending?.notes && updatePending.notes.length > 0 ? updatePending.notes : upd?.check?.notes) || [];
  const updateAvailable = Boolean(updatePending || upd?.download?.busy || (upd?.check?.available && upd?.check?.file));
  const latestVersion = updatePending?.version || upd?.download?.version || upd?.check?.latestVersion || '';
  const platformLabel = upd?.platform === 'windows' ? 'WINDOWS' : upd?.platform === 'linux' ? 'LINUX' : 'DESKTOP';
  const ghFirst = ghHistory[0];
  const ghSince = gh && ghFirst && ghHistory.length > 1
    ? `Since ${new Date(ghFirst.at).toLocaleDateString()}: +${formatCount(Math.max(0, gh.totals.downloads - ghFirst.downloads))} all assets, +${formatCount(Math.max(0, gh.totals.packageDownloads - ghFirst.packageDownloads))} packages.`
    : (gh ? 'The first daily count is saved on this computer.' : '');

  return (
    <div className="page dl-page">
      <PageHeader
        eyebrow="STUDIO / GITHUB DOWNLOAD & UPDATES"
        icon={<Download size={20} />}
        title="Download & Updates"
        subtitle="Download the one-file Windows installer from GitHub Releases. MODUS checks GitHub for updates and installs them automatically."
        actions={
          <>
            {upd?.currentVersion && <Badge tone="green">VERSION v{upd.currentVersion}</Badge>}
            {updateAvailable && latestVersion && <Badge tone="amber"><RefreshCw size={11} /> UPDATE v{latestVersion}</Badge>}
            <button className="btn btn-sm" onClick={load} disabled={loading}>{loading ? <Spinner size={13} /> : <RefreshCw size={14} />}Refresh</button>
          </>
        }
      />

      {loading && !upd && (
        <div className="visual-loading"><Spinner size={16} /><span>Reading update status…</span></div>
      )}
      {updError && !upd && (
        <InfoNote tone="amber" icon={<Info size={15} />}>
          <strong>Could not load update status.</strong> {updError}
          <div style={{ marginTop: 8 }}><button className="btn btn-sm" onClick={load}>Try again</button></div>
        </InfoNote>
      )}

      <div className="dl-gh-wrap">
        <section className="card card-pad dl-pkg dl-gh-card">
          <div className="dl-pkg-head">
            <span className="dl-pkg-icon"><Monitor size={21} /></span>
            <div className="dl-pkg-title">
              <h3>MODUS for Windows 10 / 11</h3>
              <div className="row gap-6 wrap">
                <Badge tone="neutral">x64 · ONE-FILE INSTALLER</Badge>
                <Badge tone="green">GITHUB RELEASES</Badge>
                {upd?.currentVersion && <Badge tone="green">v{upd.currentVersion}</Badge>}
              </div>
            </div>
          </div>
          <p className="dl-pkg-desc">
            One file, <code>MODUS-Setup.exe</code>, with the complete MODUS app inside: launcher, built-in updater, Bun runtime, server, web app, image engine and demo media. No account, no access key, no ZIP and no unzip step.
          </p>

          <div className="dl-file-meta">
            <div><span>FILE</span><code>MODUS-Setup.exe</code></div>
            <div><span>SOURCE</span><strong>GitHub Releases</strong></div>
            <div><span>32-BIT?</span><strong>64-bit only</strong></div>
          </div>

          <div className="dl-pkg-actions">
            <a className="btn btn-primary dl-btn-main" href={GITHUB_INSTALLER_URL} target="_blank" rel="noreferrer">
              <Download size={15} />Download &amp; install for Windows
            </a>
            <a className="btn btn-sm" href={GITHUB_RELEASE_URL} target="_blank" rel="noreferrer" title="Open the latest GitHub Release">
              <ExternalLink size={13} />GitHub release page
            </a>
          </div>

          <div className="dl-install">
            <div className="dl-install-title"><ArrowRight size={13} />How it installs</div>
            <ol className="dl-steps">
              <li>Press <strong>Download &amp; install for Windows</strong>. GitHub downloads one file: <code>MODUS-Setup.exe</code>.</li>
              <li>Open <code>MODUS-Setup.exe</code> once. It installs to <code>%LOCALAPPDATA%\Programs\MODUS</code>, adds Desktop and Start Menu shortcuts, keeps existing <code>data</code> and <code>.env</code>, and starts MODUS. No unzip, no admin rights, no account and no access key are needed.</li>
              <li>Updates come from GitHub Releases. MODUS checks when it starts and every 10 minutes, downloads a newer version, verifies SHA-256, installs it and opens again by itself. You never unpack or unzip anything.</li>
            </ol>
          </div>

          <InfoNote tone="amber" icon={<Info size={15} />}>
            <strong>Browser limit:</strong> a browser cannot open a download by itself, so open <code>MODUS-Setup.exe</code> once after it saves. <code>MODUS-Setup.exe</code> and <code>MODUS.exe</code> are unsigned, so Windows SmartScreen may show a warning: choose More info → Run anyway if you trust the source.
          </InfoNote>
        </section>

        <section className="card card-pad dl-card dl-count-card" aria-label="GitHub download counts">
          <div className="dl-card-head">
            <span className="dl-ic"><BarChart3 size={16} /></span>
            <div>
              <h2>GitHub download counts</h2>
              <p>Real download totals from GitHub Releases for <code>{GITHUB_OWNER}/{GITHUB_REPO}</code>. GitHub counts each file download.</p>
            </div>
            <button type="button" className="btn btn-sm dl-count-refresh" onClick={() => void loadDownloads(true)} disabled={ghBusy}>
              {ghBusy ? <Spinner size={13} /> : <RefreshCw size={14} />}Refresh counts
            </button>
          </div>

          {ghError && <InfoNote tone="amber" icon={<Info size={15} />}>{ghError}</InfoNote>}
          {!gh && ghBusy && (
            <div className="visual-loading"><Spinner size={16} /><span>Reading download counts from GitHub…</span></div>
          )}
          {!gh && !ghBusy && (
            <div className="dl-update-actions">
              <button type="button" className="btn btn-sm" onClick={() => void loadDownloads(true)}><RefreshCw size={14} />Load download counts</button>
            </div>
          )}

          {gh && (
            <>
              <div className="dl-count-kpis">
                <div className="dl-count-kpi primary">
                  <span>PACKAGE DOWNLOADS</span>
                  <strong>{formatCount(gh.totals.packageDownloads)}</strong>
                  <em>Setup.exe, ZIP and Linux package</em>
                </div>
                <div className="dl-count-kpi">
                  <span>ALL ASSET DOWNLOADS</span>
                  <strong>{formatCount(gh.totals.downloads)}</strong>
                  <em>Includes {formatCount(gh.totals.feedDownloads)} update feed downloads</em>
                </div>
                <div className="dl-count-kpi">
                  <span>LATEST RELEASE</span>
                  <strong>{formatCount(gh.totals.latestDownloads)}</strong>
                  <em>{gh.totals.latestVersion ? `v${gh.totals.latestVersion} · ${formatCount(gh.totals.latestPackageDownloads)} package downloads` : 'No published release'}</em>
                </div>
                <div className="dl-count-kpi">
                  <span>RELEASES TRACKED</span>
                  <strong>{formatCount(gh.totals.releases)}</strong>
                  <em>Published releases on GitHub</em>
                </div>
              </div>

              {gh.latestRelease && gh.latestRelease.assets.length > 0 && (
                <div className="dl-count-assets">
                  <div className="dl-count-subhead"><Package size={13} />Latest release v{gh.latestRelease.version} · files</div>
                  <div className="dl-count-file-grid">
                    {gh.latestRelease.assets.map((a) => (
                      <a key={a.name} className="dl-count-file" href={a.downloadUrl} target="_blank" rel="noreferrer" title={`${assetKindLabel(a.kind)} · open ${a.name} on GitHub Releases`}>
                        <code>{a.name}</code>
                        <span>{formatCount(a.downloads)} download{a.downloads === 1 ? '' : 's'}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {gh.releases.length > 0 && (
                <div className="dl-count-releases">
                  <div className="dl-count-subhead"><TrendingUp size={13} />Download counts by release</div>
                  <div className="dl-count-table" role="table" aria-label="GitHub downloads by release">
                    <div className="dl-count-row dl-count-head" role="row"><span>Release</span><span>Published</span><span>Packages</span><span>All files</span></div>
                    {gh.releases.slice(0, 10).map((r) => (
                      <div className="dl-count-row" role="row" key={r.id}>
                        <span className="dl-count-tag">
                          <a href={r.htmlUrl} target="_blank" rel="noreferrer" title={`Open ${r.tag} on GitHub Releases`}>{r.tag}</a>
                          {r.version === gh.totals.latestVersion && <Badge tone="green">LATEST</Badge>}
                          {r.prerelease && <Badge tone="amber">PRE</Badge>}
                        </span>
                        <span>{formatDate(r.publishedAt)}</span>
                        <strong>{formatCount(r.packageDownloads)}</strong>
                        <strong>{formatCount(r.downloads)}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="dl-count-meta">
                <span><Clock size={12} />{gh.source === 'github' ? 'Read from GitHub' : 'Saved copy'} · {formatDate(gh.fetchedAt)}</span>
                {ghSince && <span>{ghSince}</span>}
              </div>
              <p className="dl-count-note">GitHub counts every download of each release file. Package downloads count only Setup.exe, ZIP and Linux packages. Update feed downloads are latest.json and manifest.json. MODUS keeps the last result on this computer.</p>
            </>
          )}
        </section>

        <section id="updates" className="card card-pad dl-card dl-update-card">
          <div className="dl-card-head">
            <span className="dl-ic"><RefreshCw size={16} /></span>
            <div>
              <h2>Automatic updates from GitHub</h2>
              <p>All updates are published on GitHub Releases. Automatic updates are on by default: installed copies check, download, verify and install a newer version without you unpacking a file.</p>
            </div>
          </div>

          {updError && (
            <InfoNote tone="amber" icon={<Info size={15} />}><strong>Could not read update status.</strong> {updError}</InfoNote>
          )}

          {upd && (
            <>
              <div className="row gap-6 wrap">
                <Badge tone="green">CURRENT v{upd.currentVersion}</Badge>
                <Badge tone="neutral">{platformLabel}</Badge>
                <Badge tone="green">GITHUB UPDATES</Badge>
                {upd.standalone && <Badge tone="neutral">DESKTOP APP INSTALLED</Badge>}
                {upd.launcherRunning && <Badge tone="green">LAUNCHER ACTIVE</Badge>}
                {updateAvailable && latestVersion && <Badge tone="amber">UPDATE v{latestVersion} AVAILABLE</Badge>}
              </div>

              <div className="dl-update-box">
                <div className="dl-update-head">
                  <span className="dl-update-title"><Globe size={14} />Update source: GitHub Releases</span>
                  <a className="btn btn-sm" href={GITHUB_RELEASE_URL} target="_blank" rel="noreferrer"><ExternalLink size={13} />Open releases</a>
                </div>
                <p className="dl-update-help">
                  No feed setup and no key are needed. MODUS reads the GitHub update feed directly and accepts every new release published there.
                </p>
                <div className="dl-url-row">
                  <div className="dl-url-main">
                    <span className="dl-url-tag">GITHUB UPDATE FEED</span>
                    <code>{GITHUB_FEED_URL}</code>
                  </div>
                  <button type="button" className="btn btn-sm btn-icon" onClick={() => copy(GITHUB_FEED_URL, 'feed', 'Update feed link')} title="Copy update feed link" aria-label="Copy update feed link">
                    {copied === 'feed' ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>
              </div>

              <div className="dl-update-box">
                <div className="dl-update-head">
                  <span className="dl-update-title"><RefreshCw size={14} />Automatic install</span>
                  <Badge tone={upd.auto.enabled ? 'green' : 'neutral'}>{upd.auto.enabled ? 'ON' : 'OFF'}</Badge>
                </div>
                <p className="dl-update-help">
                  MODUS checks GitHub when it starts and every 10 minutes. A newer version downloads in the background, passes its SHA-256 check, installs and opens again by itself. Automatic restarts wait for active renders, imports, workflows and live streams to finish. Your projects, settings, <code>.env</code> and <code>data</code> folder stay.
                </p>
                <div className="dl-update-actions">
                  <button type="button" className="btn btn-sm" onClick={() => setAuto(!upd.auto.enabled)} disabled={!!updBusy || upd.download.busy}>
                    {updBusy === 'auto' ? <Spinner size={13} /> : <RefreshCw size={14} />}
                    {upd.auto.enabled ? 'Turn off automatic updates' : 'Turn on automatic updates'}
                  </button>
                  {upd.auto.enabled && upd.auto.nextCheckAt && <span className="fs-11 muted">Next check {formatDate(upd.auto.nextCheckAt)}</span>}
                </div>
                {upd.auto.enabled && upd.auto.message && (
                  <p className="dl-update-help" role="status">{upd.auto.message}</p>
                )}
                {!upd.auto.enabled && (
                  <p className="dl-update-help">MODUS will not check or download updates by itself. Press Check for updates below when you want an update.</p>
                )}
              </div>

              <div className="dl-update-actions">
                <button className="btn btn-primary btn-sm" onClick={checkUpdates} disabled={!!updBusy || upd.download.busy}>
                  {updBusy === 'check' ? <Spinner size={13} /> : <RefreshCw size={14} />}Check for updates
                </button>
                {upd.check?.checkedAt && <span className="fs-11 muted">Last checked {formatDate(upd.check.checkedAt)}</span>}
              </div>

              {upd.check?.error && (
                <InfoNote tone="amber" icon={<Info size={15} />}><strong>Update check failed.</strong> {upd.check.error}</InfoNote>
              )}

              {upd.download.busy && (
                <div className="dl-update-box avail">
                  <div className="dl-update-head">
                    <span className="dl-update-title">Downloading update v{upd.download.version || upd.check?.latestVersion || ''}…</span>
                    <strong>{Math.max(0, Math.min(100, upd.download.percent || 0))}%</strong>
                  </div>
                  <div className="dl-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(0, Math.min(100, upd.download.percent || 0))}>
                    <span style={{ width: `${Math.max(2, Math.min(100, upd.download.percent || 0))}%` }} />
                  </div>
                  <div className="dl-update-meta">
                    <span>{upd.download.phase === 'verifying' ? 'Checking size and SHA-256…' : 'Downloading from GitHub Releases…'}</span>
                    <span>{formatBytes(upd.download.bytes)}{upd.download.total ? ` of ${formatBytes(upd.download.total)}` : ''}</span>
                  </div>
                </div>
              )}

              {!upd.download.busy && updatePending && (
                <div className="dl-update-box avail">
                  <div className="dl-update-head">
                    <span className="dl-update-title"><Package size={14} />Update v{updatePending.version} is downloaded and verified</span>
                    <Badge tone="green"><ShieldCheck size={12} /> SHA-256 OK</Badge>
                  </div>
                  <div className="dl-update-meta">
                    <span><code>{updatePending.filename}</code></span>
                    <span>{formatBytes(updatePending.size)}</span>
                    <span>Downloaded {formatDate(updatePending.downloadedAt)}</span>
                  </div>
                  {latestNotes.length > 0 && (
                    <ul className="dl-update-notes">{latestNotes.map((n, i) => <li key={i}>{n}</li>)}</ul>
                  )}
                  <div className="dl-update-actions">
                    <button className="btn btn-primary btn-sm" onClick={installUpdate} disabled={!!updBusy}>
                      {updBusy === 'install' ? <Spinner size={13} /> : <Power size={14} />}
                      {upd.autoRestartSupported ? 'Install and restart' : 'Install on next start'}
                    </button>
                    <button className="btn btn-sm" onClick={discardUpdate} disabled={!!updBusy}>
                      {updBusy === 'discard' ? <Spinner size={13} /> : <Trash2 size={14} />}Discard
                    </button>
                  </div>
                  <p className="dl-update-help">
                    {upd.autoRestartSupported
                      ? 'MODUS closes, applies the verified update and opens again automatically. Automatic updates also install this update by themselves.'
                      : 'MODUS installs this update the next time it starts. With MODUS.exe as the launcher, it installs and restarts by itself.'}
                  </p>
                </div>
              )}

              {!upd.download.busy && !updatePending && upd.check?.available && upd.check.file && (
                <div className="dl-update-box avail">
                  <div className="dl-update-head">
                    <span className="dl-update-title"><Download size={14} />Update v{upd.check.latestVersion} is available on GitHub</span>
                    <div className="row gap-6 wrap">
                      <Badge tone="green">v{upd.check.latestVersion}</Badge>
                      {upd.check.publishedAt && <span className="fs-11 muted">Published {formatDate(upd.check.publishedAt)}</span>}
                    </div>
                  </div>
                  {upd.check.notes.length > 0 && (
                    <ul className="dl-update-notes">{upd.check.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
                  )}
                  <div className="dl-update-meta">
                    <span><code>{upd.check.file.filename}</code></span>
                    <span>{formatBytes(upd.check.file.size)}</span>
                    <span>Platform: {upd.platform}</span>
                  </div>
                  <div className="dl-update-actions">
                    <button className="btn btn-primary btn-sm" onClick={downloadUpdate} disabled={!!updBusy}>
                      {updBusy === 'download' ? <Spinner size={13} /> : <Download size={14} />}Download &amp; install update
                    </button>
                    <a className="btn btn-sm" href={GITHUB_RELEASE_URL} target="_blank" rel="noreferrer"><ExternalLink size={13} />View on GitHub</a>
                  </div>
                  <p className="dl-update-help">MODUS downloads the verified update from GitHub Releases, checks its SHA-256 and installs it with no unpack or unzip step.</p>
                </div>
              )}

              {upd.download.phase === 'error' && !updatePending && (
                <InfoNote tone="amber" icon={<Info size={15} />}>
                  <strong>The update download failed.</strong> {upd.download.error || 'Unknown error.'}
                  {upd.check?.available && (
                    <div style={{ marginTop: 8 }}><button className="btn btn-sm" onClick={downloadUpdate} disabled={!!updBusy}>Try download again</button></div>
                  )}
                </InfoNote>
              )}

              {upd.check && !upd.check.error && upd.check.upToDate && !upd.download.busy && !updatePending && (
                <InfoNote tone="neutral" icon={<ShieldCheck size={15} />}>
                  <strong>MODUS v{upd.currentVersion} is up to date.</strong>{' '}
                  {upd.check.latestVersion && upd.check.latestVersion !== upd.currentVersion ? `GitHub lists v${upd.check.latestVersion}, which is not newer than this build.` : ''}
                </InfoNote>
              )}

              {installResult && (
                <InfoNote tone={installResult.autoRestart ? 'green' : 'amber'} icon={<Info size={15} />}>
                  <strong>{installResult.autoRestart ? 'Restarting to install the update.' : 'Update armed for the next start.'}</strong> {installResult.message}
                  {installResult.autoRestart
                    ? ' The app closes, installs the update and opens again. If it does not reopen, start MODUS.exe again.'
                    : ' Close the MODUS window (or tray → Quit MODUS), then start MODUS again. The update is applied before the server starts.'}
                </InfoNote>
              )}

              <p className="dl-update-help">Updates replace app code and assets only. Your <code>data</code> folder, <code>.env</code>, runtime, launcher and start scripts are never overwritten. A package that fails its SHA-256 check is not installed.</p>
            </>
          )}
        </section>
      </div>

      <div className="visual-footer-notes">
        <InfoNote tone="amber" icon={<Info size={15} />}>
          <strong>FFmpeg is required for video, audio, GIF, captions, rendering and streaming tools.</strong> It is not included in the download. Install FFmpeg on the computer (or set <code>FFMPEG_PATH</code> in <code>.env</code>). Libraries, Projects, Design Studio, Photo Studio, Image Studio and the core server work without it.
        </InfoNote>
        <InfoNote tone="neutral" icon={<ShieldCheck size={15} />}>
          <strong>No account, no access key and no publisher server are needed.</strong> Fresh copies listen only on this computer at <code>http://127.0.0.1:8787/</code>. Projects, uploads, settings and backups stay in the local <code>data</code> folder.
        </InfoNote>
        <InfoNote tone="neutral" icon={<Package size={15} />}>
          <strong>Packages include Bun and Sharp.</strong> Bun is MIT licensed; Sharp uses libvips (LGPL-3.0) and is Apache-2.0 licensed. Optional engines (ComfyUI, local LLM and Whisper servers, Blender, yt-dlp, platform credentials) are separate installs.
        </InfoNote>
      </div>
    </div>
  );
}
