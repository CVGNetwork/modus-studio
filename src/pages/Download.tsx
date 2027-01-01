import { useCallback, useEffect, useState } from 'react';
import {
  Download, Monitor, Terminal, Copy, Check, RefreshCw, ShieldCheck, Wifi, Globe, KeyRound,
  Server, ExternalLink, Info, HardDrive, ArrowRight, Lock, FolderOpen, Package, Upload,
  Trash2, Power,
} from 'lucide-react';
import { PageHeader, Badge, InfoNote, Spinner, cx } from '../components/ui';
import { api } from '../lib/api';
import { useToast } from '../lib/store';
import '../styles/download.css';

type DownloadFile = {
  id?: string;
  platformId: string;
  platform: string;
  filename: string;
  url: string;
  directUrl?: string;
  size: number;
  sha256?: string;
  minOs?: string;
  notes?: string;
  requirements?: string;
  launch?: string;
  includes?: string[];
};

type AccessInfo = {
  bindHost: string;
  localUrl: string;
  lanEnabled: boolean;
  lanUrls: string[];
  keyRequired: boolean;
  warning: string;
};

type ReleaseFile = { filename: string; label: string; size: number; required: boolean };

type DownloadsPayload = {
  version: string;
  builtAt: string | null;
  bunVersion: string | null;
  downloads: DownloadFile[];
  releaseFiles?: ReleaseFile[];
  update?: {
    publicBaseUrl: string;
    publicShareUrl?: string;
    latestFeedUrl: string;
    feedUrl: string;
    feedConfigured: boolean;
    launcherExe: boolean;
  };
  access: AccessInfo;
};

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
  feedSource: 'config' | 'env' | 'package' | 'none';
  feedConfigured: boolean;
  publicBaseUrl: string;
  autoRestartSupported: boolean;
  check: UpdateCheck | null;
  pending: PendingUpdate | null;
  download: UpdateDownloadState;
  auto: UpdateAutoState;
};

const PLATFORM_INFO: Record<string, { title: string; icon: any; badge: string; filename: string; fallbackNotes: string; steps: string[]; directPath: string }> = {
  windows: {
    title: 'Windows 10 / 11',
    icon: Monitor,
    badge: 'x64 · STANDALONE ZIP',
    filename: 'modus-windows-x64.zip',
    fallbackNotes: 'Standalone package with MODUS.exe (tray icon, own app window, background server, built-in updater), Install MODUS.cmd for Desktop and Start Menu shortcuts, the Bun runtime, MODUS server, built web app, Sharp image engine and demo seed media. No admin rights are needed.',
    directPath: '/get/windows',
    steps: [
      'Press Download for Windows and wait for the ZIP file.',
      'Extract all files to a folder. Keep MODUS.exe, runtime, server and dist in the same folder.',
      'Easy install: double-click Install MODUS.cmd. It copies MODUS to %LOCALAPPDATA%\\Programs\\MODUS, adds Desktop and Start Menu shortcuts and starts the app. No admin rights are needed. Or double-click MODUS.exe to run from this folder; Start MODUS.cmd is a console fallback. Windows SmartScreen may warn because the launcher is unsigned: choose More info → Run anyway if you trust the source.',
      'The app opens http://127.0.0.1:8787/. First start creates the data folder and the demo workspace. No account, no access key and no server from the publisher are needed for local use. With internet access, updates are checked automatically when the app starts and every 10 minutes; you can also open Download → Updates (or tray → Check for updates). The update feed is built into this package.',
    ],
  },
  linux: {
    title: 'Linux',
    icon: Terminal,
    badge: 'x86_64 · STANDALONE TAR.GZ',
    filename: 'modus-linux-x64.tar.gz',
    fallbackNotes: 'Standalone tar.gz package with a start script that opens the browser, the built-in updater, the Bun runtime, MODUS server, built web app, Sharp libvips libraries and demo seed media. Works on x86_64 Linux with glibc or musl.',
    directPath: '/get/linux',
    steps: [
      'Press Download for Linux and wait for the tar.gz file.',
      'Run: tar -xzf modus-linux-x64.tar.gz && cd MODUS',
      'Run: bash start-modus.sh (or chmod +x start-modus.sh, then ./start-modus.sh). MODUS opens your browser when xdg-open is available.',
      'First start creates the data folder and the demo workspace. No account, no access key and no server from the publisher are needed for local use. Updates are checked and downloaded automatically when the internet is available. Stop the server and run start-modus.sh again to apply a downloaded update, or install it from Download → Updates.',
    ],
  },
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

export default function DownloadPage() {
  const toast = useToast();
  const [data, setData] = useState<DownloadsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [upd, setUpd] = useState<UpdateStatus | null>(null);
  const [updError, setUpdError] = useState('');
  const [feedInput, setFeedInput] = useState('');
  const [feedDirty, setFeedDirty] = useState(false);
  const [updBusy, setUpdBusy] = useState('');
  const [installResult, setInstallResult] = useState<{ autoRestart: boolean; message: string; version: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setUpdError('');
    try {
      const [res, status] = await Promise.all([
        api<DownloadsPayload>('/api/downloads'),
        api<UpdateStatus>('/api/update/status').catch((e: any) => {
          setUpdError(e?.message || 'Could not read update status.');
          return null;
        }),
      ]);
      setData(res);
      if (status) {
        setUpd(status);
        setFeedInput(status.feedUrl || '');
        setFeedDirty(false);
      }
    } catch (e: any) {
      setError(e?.message || 'Could not load download information.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Follow a download until the server finishes verifying the package.
  useEffect(() => {
    if (!upd?.download?.busy) return;
    const timer = setInterval(async () => {
      try {
        const s = await api<UpdateStatus>('/api/update/status');
        setUpd(s);
        if (!s.download.busy) {
          if (s.download.phase === 'ready') toast.success(`Update v${s.download.version} downloaded and verified with SHA-256.`);
          if (s.download.phase === 'error') toast.error(s.download.error || 'The update download failed.');
        }
      } catch { /* the server may be restarting or unreachable for a moment */ }
    }, 700);
    return () => clearInterval(timer);
  }, [upd?.download?.busy, toast]);

  // Keep this page in step with background automatic update checks while it is open.
  useEffect(() => {
    if (!upd?.auto?.enabled || upd.download.busy) return;
    const timer = setInterval(async () => {
      try {
        const s = await api<UpdateStatus>('/api/update/status');
        setUpd((prev) => (prev && prev.download.busy ? prev : s));
      } catch { /* the server may be restarting or unreachable for a moment */ }
    }, 5000);
    return () => clearInterval(timer);
  }, [upd?.auto?.enabled, upd?.download?.busy]);

  useEffect(() => {
    if (!data || typeof window === 'undefined' || window.location.hash !== '#updates') return;
    const t = setTimeout(() => document.getElementById('updates')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
    return () => clearTimeout(t);
  }, [data]);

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

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://modus-studio.localhost:8787';
  const access = data?.access;
  const version = data?.version || '';
  const byPlatform = (id: string) => data?.downloads.find((d) => d.platformId === id) || null;
  const localUrl = access?.localUrl || 'http://modus-studio.localhost:8787/';
  const lanUrls = access?.lanUrls || [];
  const directLinks = [
    { key: 'windows', label: 'Dedicated Windows download', url: `${origin}/get/windows`, hint: 'Starts the Windows ZIP download directly.', icon: Monitor },
    { key: 'linux', label: 'Dedicated Linux download', url: `${origin}/get/linux`, hint: 'Starts the Linux tar.gz download directly.', icon: Terminal },
    { key: 'page', label: 'Download page', url: `${origin}/download`, hint: 'This page, with all packages and access details.', icon: Download },
    { key: 'manifest', label: 'Download manifest (JSON)', url: `${origin}/api/downloads`, hint: 'Version, file sizes, SHA-256 hashes and access status.', icon: Server },
  ];

  const saveFeed = async () => {
    setUpdBusy('feed');
    try {
      const s = await api<UpdateStatus>('/api/update/feed', { method: 'PUT', body: { url: feedInput.trim() } });
      setUpd(s);
      setFeedInput(s.feedUrl || '');
      setFeedDirty(false);
      setInstallResult(null);
      toast.success(s.feedConfigured ? 'Update feed saved.' : 'Update feed cleared.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not save the update feed.');
    } finally {
      setUpdBusy('');
    }
  };

  const setAuto = async (enabled: boolean) => {
    setUpdBusy('auto');
    try {
      const s = await api<UpdateStatus>('/api/update/auto', { method: 'PUT', body: { enabled } });
      setUpd(s);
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
      setUpd(s);
      if (s.check?.error) toast.error(s.check.error);
      else if (s.check?.available) toast.success(`Update v${s.check.latestVersion} is available.`);
      else toast.success('MODUS is up to date.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not check for updates.');
    } finally {
      setUpdBusy('');
    }
  };

  const downloadUpdate = async () => {
    setUpdBusy('download');
    setInstallResult(null);
    try {
      const s = await api<UpdateStatus>('/api/update/download', { method: 'POST', body: {} });
      setUpd(s);
    } catch (e: any) {
      toast.error(e?.message || 'Could not start the update download.');
    } finally {
      setUpdBusy('');
    }
  };

  const installUpdate = async () => {
    setUpdBusy('install');
    try {
      const res = await api<any>('/api/update/install', { method: 'POST', body: {} });
      if (res.status) setUpd(res.status);
      setInstallResult({ autoRestart: Boolean(res.autoRestart), message: String(res.message || ''), version: String(res.version || '') });
      toast.success(String(res.message || 'Update armed.'));
    } catch (e: any) {
      toast.error(e?.message || 'Could not install the update.');
    } finally {
      setUpdBusy('');
    }
  };

  const discardUpdate = async () => {
    setUpdBusy('discard');
    try {
      const s = await api<UpdateStatus>('/api/update/pending', { method: 'DELETE' });
      setUpd(s);
      setInstallResult(null);
      toast.success('Downloaded update discarded.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not discard the update.');
    } finally {
      setUpdBusy('');
    }
  };

  const publicBase = (data?.update?.publicBaseUrl || upd?.publicBaseUrl || '').replace(/\/+$/, '');
  const publicShareUrl = data?.update?.publicShareUrl || publicBase;
  const publicLinks = publicBase ? [
    { key: 'public-folder', label: publicShareUrl !== publicBase ? 'Public releases page' : 'Public download folder', url: publicShareUrl },
    { key: 'public-windows', label: 'Windows direct link', url: `${publicBase}/modus-windows-x64.zip` },
    { key: 'public-linux', label: 'Linux direct link', url: `${publicBase}/modus-linux-x64.tar.gz` },
    { key: 'public-feed', label: 'Update feed (latest.json)', url: data?.update?.latestFeedUrl || `${publicBase}/latest.json` },
  ] : [];
  const feedSourceLabel = upd?.feedSource === 'config' ? 'saved in Download → Updates' : upd?.feedSource === 'env' ? 'from MODUS_UPDATE_URL in .env' : upd?.feedSource === 'package' ? 'default feed built into this package' : 'not configured';
  const releaseFiles = data?.releaseFiles || [];
  const updatePending = upd?.pending || null;
  const latestNotes = (updatePending?.notes && updatePending.notes.length > 0 ? updatePending.notes : upd?.check?.notes) || [];

  return (
    <div className="page dl-page">
      <PageHeader
        eyebrow="STUDIO / DOWNLOAD, UPDATES & DEVICES"
        icon={<Download size={20} />}
        title="Download MODUS"
        subtitle="Download the standalone MODUS app for Windows or Linux, install verified updates, or open this studio from another device. Packages include the launcher, built-in updater, server, web app, Bun runtime and image engine."
        actions={
          <>
            {version && <Badge tone="green">VERSION v{version}</Badge>}
            {data?.builtAt && <Badge tone="neutral">BUILT {new Date(data.builtAt).toLocaleDateString()}</Badge>}
            <button className="btn btn-sm" onClick={load} disabled={loading}>{loading ? <Spinner size={13} /> : <RefreshCw size={14} />}Refresh</button>
          </>
        }
      />

      {loading && !data && (
        <div className="visual-loading"><Spinner size={16} /><span>Reading download packages and network addresses…</span></div>
      )}
      {error && (
        <InfoNote tone="amber" icon={<Info size={15} />}>
          <strong>Could not load the download list.</strong> {error}
          <div style={{ marginTop: 8 }}><button className="btn btn-sm" onClick={load}>Try again</button></div>
        </InfoNote>
      )}

      {data && (
        <>
          <div className="dl-access-grid">
            <section className="card card-pad dl-card">
              <div className="dl-card-head">
                <span className="dl-ic"><Wifi size={16} /></span>
                <div>
                  <h2>Open MODUS on another device</h2>
                  <p>Use these addresses in any browser on the same network as this computer.</p>
                </div>
              </div>
              <div className="dl-url-list">
                <div className="dl-url-row">
                  <div className="dl-url-main">
                    <span className="dl-url-tag">THIS COMPUTER</span>
                    <code>{localUrl}</code>
                  </div>
                  <button className="btn btn-sm btn-icon" onClick={() => copy(localUrl, 'local', 'Local address')} title="Copy local address" aria-label="Copy local address">
                    {copied === 'local' ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>
                {access?.lanEnabled && lanUrls.map((u) => (
                  <div className="dl-url-row dl-url-lan" key={u}>
                    <div className="dl-url-main">
                      <span className="dl-url-tag">OTHER DEVICES · SAME NETWORK</span>
                      <code>{u}</code>
                    </div>
                    <button className="btn btn-sm btn-icon" onClick={() => copy(u, `lan-${u}`, 'Network address')} title="Copy network address" aria-label={`Copy network address ${u}`}>
                      {copied === `lan-${u}` ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                  </div>
                ))}
              </div>

              {access?.lanEnabled && lanUrls.length === 0 && (
                <InfoNote tone="amber" icon={<Info size={15} />}>No active network adapter with an IPv4 address was found. Connect this computer to Wi-Fi or a network cable.</InfoNote>
              )}

              {!access?.lanEnabled && (
                <InfoNote tone="amber" icon={<Info size={15} />}>
                  <strong>Sharing with other devices is off.</strong> This server listens on loopback only ({access?.bindHost || '127.0.0.1'}). To share it on your local network, set <code>MODUS_HOST=0.0.0.0</code> and <code>MODUS_ACCESS_KEY=your-secret-key</code> in the host <code>.env</code> file, then restart MODUS. Keep the access key set when other devices can reach the server.
                </InfoNote>
              )}

              <div className="dl-key-row">
                {access?.keyRequired ? (
                  <Badge tone="green"><ShieldCheck size={12} /> Access key required for other devices</Badge>
                ) : (
                  <Badge tone="amber"><KeyRound size={12} /> No access key set</Badge>
                )}
                {access?.lanEnabled && (
                  <Badge tone="neutral"><Globe size={12} /> LAN binding: {access.bindHost}</Badge>
                )}
                {access?.keyRequired && (
                  <a className="btn btn-ghost btn-sm" href="/remote-logout" title="Clear the access cookie in this browser"><Lock size={13} />Lock this browser</a>
                )}
              </div>
              {access?.warning && (
                <InfoNote tone="amber" icon={<Info size={15} />}>{access.warning} Set <code>MODUS_ACCESS_KEY</code> in <code>.env</code> and restart MODUS.</InfoNote>
              )}

              <ol className="dl-steps dl-access-steps">
                <li><strong>Keep this computer on</strong> and leave MODUS running. Other devices cannot reach it when the server stops.</li>
                <li><strong>On the other device</strong>, open any browser and enter the network address shown above (for example <code>http://192.168.1.20:8787/</code>). The name <code>modus-studio.localhost</code> works only on this computer; other devices must use the network address.</li>
                <li><strong>Enter the access key</strong> if asked. It is the <code>MODUS_ACCESS_KEY</code> value in the <code>.env</code> file on this computer. The browser remembers it for 30 days.</li>
                <li><strong>For internet access outside this network</strong>, use a secure HTTPS tunnel or a reverse proxy that points to port 8787, and set <code>MODUS_PUBLIC_URL</code> to that HTTPS address. Keep <code>MODUS_ACCESS_KEY</code> on. This page does not create a public address or change your router.</li>
              </ol>
            </section>

            <section className="card card-pad dl-card dl-network-card">
              <div className="dl-card-head">
                <span className="dl-ic"><Globe size={16} /></span>
                <div>
                  <h2>Browsers and internet access</h2>
                  <p>What works from outside this computer.</p>
                </div>
              </div>
              <ul className="dl-check-list">
                <li><ShieldCheck size={14} /><div><strong>All modern browsers on other devices:</strong> Chrome, Edge, Firefox, Safari, Brave and Vivaldi work when they can reach the address.</div></li>
                <li><KeyRound size={14} /><div><strong>Access key gate:</strong> when <code>MODUS_ACCESS_KEY</code> is set, other devices and tunnel visitors get a login page. Requests on this computer (loopback) stay keyless.</div></li>
                <li><Wifi size={14} /><div><strong>Same network only by default:</strong> the network address works on Wi-Fi or Ethernet in this home or office. Windows Firewall may ask to allow Node/Bun on private networks. Allow private networks only if you trust them.</div></li>
                <li><Globe size={14} /><div><strong>Public internet needs a tunnel or port forwarding:</strong> use Cloudflare Tunnel, Tailscale, a VPS reverse proxy or router port forwarding with HTTPS. Do not open raw port 8787 to the internet without TLS and the access key.</div></li>
                <li><Server size={14} /><div><strong>Change OAuth redirects:</strong> set <code>MODUS_PUBLIC_URL</code> to the outside HTTPS address so social platform callbacks use it.</div></li>
              </ul>
              <InfoNote tone="neutral" icon={<Info size={15} />}>
                <strong>No public URL is created automatically.</strong> The name <code>modus-studio.localhost</code> always points to the device that opens it. Other devices need the network address or your own tunnel or domain.
              </InfoNote>
            </section>
          </div>

          <div className="dl-section-head">
            <div>
              <h2><HardDrive size={17} /> Download for another computer</h2>
              <p>Full portable packages with the MODUS server and runtime. Build version {version}{data.bunVersion ? ` · Bun ${data.bunVersion}` : ''}.</p>
            </div>
            {data.builtAt && <span className="fs-11 muted mono">BUILT {formatDate(data.builtAt)}</span>}
          </div>

          <div className="dl-grid">
            {(['windows', 'linux'] as const).map((pid) => {
              const info = PLATFORM_INFO[pid];
              const item = byPlatform(pid);
              const Icon = info.icon;
              const publicFileUrl = publicBase ? `${publicBase}/${info.filename}` : '';
              return (
                <section className="card card-pad dl-pkg" key={pid}>
                  <div className="dl-pkg-head">
                    <span className="dl-pkg-icon"><Icon size={21} /></span>
                    <div className="dl-pkg-title">
                      <h3>MODUS for {info.title}</h3>
                      <div className="row gap-6 wrap">
                        <Badge tone="neutral">{info.badge}</Badge>
                        {(item || publicBase) && <Badge tone="green">v{version}</Badge>}
                      </div>
                    </div>
                  </div>
                  <p className="dl-pkg-desc">{item?.notes || info.fallbackNotes}</p>
                  {item?.requirements && <p className="dl-pkg-req"><strong>Needs:</strong> {item.requirements}</p>}

                  {item ? (
                    <>
                      <div className="dl-file-meta">
                        <div><span>FILE</span><code>{item.filename}</code></div>
                        <div><span>SIZE</span><strong>{formatBytes(item.size)}</strong></div>
                        <div><span>32-BIT?</span><strong>64-bit only</strong></div>
                      </div>
                      {item.sha256 && (
                        <div className="dl-hash">
                          <span>SHA-256</span>
                          <code title={item.sha256}>{item.sha256}</code>
                          <button className="btn btn-sm btn-icon" onClick={() => copy(item.sha256 || '', `sha-${pid}`, 'SHA-256 hash')} title="Copy SHA-256" aria-label={`Copy SHA-256 for ${info.title}`}>
                            {copied === `sha-${pid}` ? <Check size={13} /> : <Copy size={13} />}
                          </button>
                        </div>
                      )}
                      <div className="dl-pkg-actions">
                        <a className="btn btn-primary dl-btn-main" href={item.url} download={item.filename}>
                          <Download size={15} />Download for {info.title}
                        </a>
                        <a className="btn btn-sm" href={item.directUrl || info.directPath} title={`Dedicated link ${info.directPath}`}>
                          <ExternalLink size={13} />Dedicated link
                        </a>
                      </div>
                      {item.includes && item.includes.length > 0 && (
                        <div className="dl-includes">
                          <span>INCLUDED</span>
                          <div className="row gap-6 wrap">{item.includes.map((x) => <span className="chip" key={x}>{x}</span>)}</div>
                        </div>
                      )}
                    </>
                  ) : publicFileUrl ? (
                    <>
                      <div className="dl-file-meta">
                        <div><span>FILE</span><code>{info.filename}</code></div>
                        <div><span>SOURCE</span><strong>GitHub Releases</strong></div>
                        <div><span>32-BIT?</span><strong>64-bit only</strong></div>
                      </div>
                      <div className="dl-pkg-actions">
                        <a className="btn btn-primary dl-btn-main" href={publicFileUrl} download={info.filename}>
                          <Download size={15} />Download for {info.title}
                        </a>
                        <a className="btn btn-sm" href={publicShareUrl} target="_blank" rel="noreferrer" title="Open the public release page">
                          <ExternalLink size={13} />Release page
                        </a>
                      </div>
                    </>
                  ) : (
                    <div className="dl-missing">
                      <InfoNote tone="amber" icon={<Info size={15} />}>
                        <strong>The {info.title} package is not built yet.</strong> On the host computer run <code>bun run downloads:build</code>, then press Refresh.
                      </InfoNote>
                    </div>
                  )}

                  <div className="dl-install">
                    <div className="dl-install-title"><ArrowRight size={13} />How to start it</div>
                    <ol className="dl-steps">
                      {info.steps.map((s, i) => <li key={i}>{s}</li>)}
                    </ol>
                  </div>
                </section>
              );
            })}
          </div>

          <section id="updates" className="dl-updates-grid">
            <div className="card card-pad dl-card dl-update-card">
              <div className="dl-card-head">
                <span className="dl-ic"><RefreshCw size={16} /></span>
                <div>
                  <h2>Standalone app &amp; updates</h2>
                  <p>Installed copies check an update feed automatically, download the package, verify SHA-256 and install it without touching your data.</p>
                </div>
              </div>

              {updError && (
                <InfoNote tone="amber" icon={<Info size={15} />}><strong>Could not read update status.</strong> {updError}</InfoNote>
              )}
              {!upd && !updError && (
                <div className="visual-loading"><Spinner size={14} /><span>Reading update status…</span></div>
              )}

              {upd && (
                <>
                  <div className="row gap-6 wrap">
                    <Badge tone="green">CURRENT v{upd.currentVersion}</Badge>
                    <Badge tone="neutral">{upd.platform === 'windows' ? 'WINDOWS' : upd.platform === 'linux' ? 'LINUX' : 'UNSUPPORTED OS'}</Badge>
                    <Badge tone={upd.feedConfigured ? 'green' : 'amber'}>{upd.feedConfigured ? 'FEED SET' : 'NO FEED SET'}</Badge>
                    {upd.standalone && <Badge tone="neutral">MODUS.exe INSTALLED</Badge>}
                    {upd.launcherRunning && <Badge tone="green">DESKTOP APP</Badge>}
                  </div>

                  <div className="dl-update-box">
                    <div className="dl-update-head">
                      <span className="dl-update-title">Update feed</span>
                      <span className="fs-11 muted">Source: {feedSourceLabel}</span>
                    </div>
                    <div className="dl-feed-form">
                      <input
                        type="url"
                        value={feedInput}
                        onChange={(e) => { setFeedInput(e.target.value); setFeedDirty(true); }}
                        placeholder="https://your-host/modus/latest.json"
                        aria-label="Update feed URL"
                        spellCheck={false}
                      />
                      <button className="btn btn-sm" onClick={saveFeed} disabled={!!updBusy || !feedDirty}>
                        {updBusy === 'feed' ? <Spinner size={13} /> : <Check size={14} />}Save feed
                      </button>
                      {feedInput && (
                        <button type="button" className="btn btn-sm" onClick={() => { setFeedInput(''); setFeedDirty(true); }} disabled={!!updBusy}>Clear</button>
                      )}
                    </div>
                    <p className="dl-update-help">Paste the link to <code>latest.json</code> from the publisher. Remote feed URLs must use <code>https://</code>; <code>http://</code> is accepted only for localhost testing.</p>
                  </div>

                  <div className="dl-update-box">
                    <div className="dl-update-head">
                      <span className="dl-update-title"><RefreshCw size={14} />Automatic updates</span>
                      <Badge tone={upd.auto.enabled ? 'green' : 'neutral'}>{upd.auto.enabled ? 'ON' : 'OFF'}</Badge>
                    </div>
                    <p className="dl-update-help">
                      When this computer has internet access, MODUS checks the update feed when it starts and every 10 minutes. It downloads a new version, checks its size and SHA-256, installs it and restarts by itself. Automatic restarts wait for active render jobs, recording imports, workflows and live streams to finish.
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
                    {upd.auto.enabled && upd.auto.skippedVersion && upd.check?.latestVersion === upd.auto.skippedVersion && !/skipped/i.test(upd.auto.message || '') && (
                      <p className="dl-update-help">Automatic install is skipped for v{upd.auto.skippedVersion}. Press Download update to get it.</p>
                    )}
                    {!upd.auto.enabled && (
                      <p className="dl-update-help">MODUS will not check or download updates by itself. Use Check for updates below when you want an update.</p>
                    )}
                  </div>

                  {!upd.feedConfigured && (
                    <InfoNote tone="amber" icon={<Info size={15} />}>
                      <strong>No update feed is configured yet.</strong> This MODUS build has no default feed. Paste the publisher's <code>latest.json</code> link above and press Save feed, or set <code>MODUS_UPDATE_URL</code> in <code>.env</code> and restart. Automatic updates also need this feed.
                    </InfoNote>
                  )}

                  {upd.feedConfigured && (
                    <div className="dl-update-actions">
                      <button className="btn btn-primary btn-sm" onClick={checkUpdates} disabled={!!updBusy || upd.download.busy}>
                        {updBusy === 'check' ? <Spinner size={13} /> : <RefreshCw size={14} />}Check for updates
                      </button>
                      {upd.check?.checkedAt && <span className="fs-11 muted">Last checked {formatDate(upd.check.checkedAt)}</span>}
                    </div>
                  )}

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
                        <span>{upd.download.phase === 'verifying' ? 'Checking size and SHA-256…' : 'Downloading package to data/updates…'}</span>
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
                        {upd.auto.enabled
                          ? (upd.autoRestartSupported
                              ? 'Automatic updates are on. MODUS installs this update and restarts after active work finishes. You can also install it now.'
                              : 'Automatic updates are on. MODUS installs this update the next time it starts. You can also arm it now.')
                          : (upd.autoRestartSupported
                              ? 'MODUS closes, applies the verified update and opens again automatically.'
                              : 'This MODUS server was not started by MODUS.exe. The update installs the next time MODUS starts: close this server window (or use tray → Quit MODUS), then open MODUS again.')}
                      </p>
                    </div>
                  )}

                  {!upd.download.busy && !updatePending && upd.check?.available && upd.check.file && (
                    <div className="dl-update-box avail">
                      <div className="dl-update-head">
                        <span className="dl-update-title"><Download size={14} />Update v{upd.check.latestVersion} is available</span>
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
                          {updBusy === 'download' ? <Spinner size={13} /> : <Download size={14} />}Download update
                        </button>
                      </div>
                      <p className="dl-update-help">MODUS downloads the package to <code>data/updates</code> and checks its size and SHA-256. With automatic updates on, MODUS does this for you at the next check. Nothing is replaced until install.</p>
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
                      {upd.check.latestVersion && upd.check.latestVersion !== upd.currentVersion ? `The update feed lists v${upd.check.latestVersion}, which is not newer than this build.` : ''}
                    </InfoNote>
                  )}

                  {installResult && (
                    <InfoNote tone={installResult.autoRestart ? 'green' : 'amber'} icon={<Info size={15} />}>
                      <strong>{installResult.autoRestart ? 'Restarting to install the update.' : 'Update armed for the next start.'}</strong> {installResult.message}
                      {installResult.autoRestart
                        ? ' The app closes, installs the update and opens again. If it does not reopen, start MODUS.exe again.'
                        : ' Close the MODUS server window (or tray → Quit MODUS), then start MODUS again. The update is applied before the server starts.'}
                    </InfoNote>
                  )}

                  <p className="dl-update-help">Updates replace app code and assets only. Your <code>data</code> folder, <code>.env</code>, runtime, launcher and start scripts are never overwritten. A package that fails its SHA-256 check is not installed.</p>
                </>
              )}
            </div>

            <div className="card card-pad dl-card dl-share-card">
              <div className="dl-card-head">
                <span className="dl-ic"><Upload size={16} /></span>
                <div>
                  <h2>Shareable download link</h2>
                  <p>Send one link so other people can download the standalone app and receive updates.</p>
                </div>
              </div>

              {publicBase ? (
                <>
                  <InfoNote tone="green" icon={<ShieldCheck size={15} />}>
                    <strong>Public link is configured.</strong> Share the folder link or a direct file link below. Installed copies use the update feed link to find new versions.
                  </InfoNote>
                  <div className="dl-url-list">
                    {publicLinks.map((l) => (
                      <div className="dl-url-row" key={l.key}>
                        <div className="dl-url-main">
                          <span className="dl-url-tag"><Globe size={12} /> {l.label}</span>
                          <code>{l.url}</code>
                        </div>
                        <div className="row gap-6">
                          <button className="btn btn-sm btn-icon" onClick={() => copy(l.url, `public-${l.key}`, l.label)} title={`Copy ${l.label}`} aria-label={`Copy ${l.label}`}>
                            {copied === `public-${l.key}` ? <Check size={14} /> : <Copy size={14} />}
                          </button>
                          <a className="btn btn-sm btn-icon" href={l.url} target="_blank" rel="noreferrer" title={`Open ${l.label}`} aria-label={`Open ${l.label}`}><ExternalLink size={14} /></a>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <InfoNote tone="amber" icon={<Info size={15} />}>
                  <strong>No public link is configured yet.</strong> This MODUS server does not host files on the internet. The links later on this page work only while this server runs and only for devices that can reach it. To give other people an internet link, upload the release files to an HTTPS static host or GitHub Releases.
                </InfoNote>
              )}

              {releaseFiles.length > 0 && (data?.downloads?.length || 0) > 0 && (
                <div className="dl-includes">
                  <span>RELEASE FILES TO UPLOAD TOGETHER</span>
                  <ul className="dl-file-list">
                    {releaseFiles.map((f) => (
                      <li key={f.filename}><code>{f.filename}</code><span>{f.size > 0 ? formatBytes(f.size) : 'not built'}</span></li>
                    ))}
                  </ul>
                </div>
              )}

              {!publicBase && (
                <ol className="dl-steps">
                  <li><strong>Upload the files</strong> to one HTTPS folder or a GitHub Releases tag. Keep <code>latest.json</code> next to the package files: relative file links in the feed resolve beside it.</li>
                  <li><strong>Set the host variables</strong> in this computer's <code>.env</code>: <code>MODUS_DOWNLOAD_BASE_URL=https://your-host/modus</code> and <code>MODUS_UPDATE_URL=https://your-host/modus/latest.json</code>. Restart MODUS. This page then shows the public links here.</li>
                  <li><strong>Preconfigure new installs:</strong> rebuild with those two variables set. The build writes <code>update-defaults.json</code> into each package, so new copies check the feed automatically. On any installed copy you can also paste the feed link in Download → Updates.</li>
                  <li><strong>For each new version:</strong> run <code>bun run build</code> and <code>bun run downloads:build</code>, then upload the new package files and <code>latest.json</code> to the same place. Installed copies with automatic updates on find, download and install it with no button press.</li>
                </ol>
              )}

              <InfoNote tone="neutral" icon={<Info size={15} />}>
                {publicBase ? (
                  <><strong>Honest limits:</strong> new versions are published by the MODUS maintainer on the release page above; this copy checks the update feed for them. <code>MODUS.exe</code> is unsigned, so Windows SmartScreen may show a warning. FFmpeg is still not bundled.</>
                ) : (
                  <><strong>Honest limits:</strong> hosting, a domain name, code signing and automatic publishing are not included. A public link works only after you upload the files. <code>MODUS.exe</code> is unsigned, so Windows SmartScreen may show a warning. FFmpeg is still not bundled.</>
                )}
              </InfoNote>
            </div>
          </section>

          <section className="card card-pad dl-direct">
            <div className="dl-card-head">
              <span className="dl-ic"><ExternalLink size={16} /></span>
              <div>
                <h2>Dedicated download links</h2>
                <p>Direct links for other devices and scripted downloads. They work from any browser that can reach this server.</p>
              </div>
            </div>
            <div className="dl-url-list">
              {directLinks.map((l) => {
                const Icon = l.icon;
                return (
                  <div className="dl-url-row" key={l.key}>
                    <div className="dl-url-main">
                      <span className="dl-url-tag"><Icon size={12} /> {l.label}</span>
                      <code>{l.url}</code>
                      <span className="dl-url-hint">{l.hint}</span>
                    </div>
                    <div className="row gap-6">
                      <button className="btn btn-sm btn-icon" onClick={() => copy(l.url, `direct-${l.key}`, l.label)} title={`Copy ${l.label} link`} aria-label={`Copy ${l.label} link`}>
                        {copied === `direct-${l.key}` ? <Check size={14} /> : <Copy size={14} />}
                      </button>
                      <a className="btn btn-sm btn-icon" href={l.url} target="_blank" rel="noreferrer" title={`Open ${l.label}`} aria-label={`Open ${l.label}`}><ExternalLink size={14} /></a>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <div className="visual-footer-notes">
            <InfoNote tone="amber" icon={<Info size={15} />}>
              <strong>FFmpeg is required for video, audio, GIF, captions, rendering and streaming tools.</strong> It is not included in the download packages. Install FFmpeg on the new computer (or set <code>FFMPEG_PATH</code> in <code>.env</code>). Libraries, Projects, Design Studio, Photo Studio, Image Studio and the core server work without it.
            </InfoNote>
            <InfoNote tone="neutral" icon={<FolderOpen size={15} />}>
              <strong>Your data stays on the computer that runs the server.</strong> Projects, uploads, settings and backups live in the <code>data</code> folder inside the MODUS package folder. Copy that folder to move a studio to a new computer or to keep a manual backup. Each new computer starts with its own empty studio and demo workspace.
            </InfoNote>
            <InfoNote tone="neutral" icon={<ShieldCheck size={15} />}>
              <strong>Keep network access private.</strong> MODUS has no user accounts on the host. When you enable <code>MODUS_HOST=0.0.0.0</code>, set a long random <code>MODUS_ACCESS_KEY</code> in <code>.env</code>. For internet access use HTTPS through a tunnel or reverse proxy, and never share the access key in public.
            </InfoNote>
            <InfoNote tone="neutral" icon={<HardDrive size={15} />}>
              <strong>Portable packages include Bun and Sharp.</strong> Bun is MIT licensed; Sharp uses libvips (LGPL-3.0) and is Apache-2.0 licensed. Optional external engines (ComfyUI, local LLM and Whisper servers, Blender, yt-dlp, platform credentials) are separate installs and are not in the packages.
            </InfoNote>
          </div>
        </>
      )}
    </div>
  );
}
