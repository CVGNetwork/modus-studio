import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Download, Info, RefreshCw, ShieldCheck } from 'lucide-react';
import { Modal, Spinner } from './ui';
import { api } from '../lib/api';
import '../styles/update-popup.css';

type UpdateFile = { platform: string; filename: string; url: string; size: number; sha256: string };
type UpdateCheck = {
  checkedAt: string;
  latestVersion: string;
  available: boolean;
  upToDate: boolean;
  currentVersion: string;
  publishedAt: string;
  notes: string[];
  file: UpdateFile | null;
  error: string;
};
type PendingUpdate = { version: string; filename: string; size: number; sha256: string; downloadedAt: string; notes?: string[] };
type UpdateDownload = {
  busy: boolean;
  phase: 'idle' | 'checking' | 'downloading' | 'verifying' | 'ready' | 'installing' | 'error';
  percent: number;
  bytes: number;
  total: number;
  error: string;
  version: string;
};
type UpdateStatus = {
  currentVersion: string;
  platform: 'windows' | 'linux' | 'unsupported';
  standalone: boolean;
  launcherRunning: boolean;
  feedUrl: string;
  feedConfigured: boolean;
  autoRestartSupported: boolean;
  check: UpdateCheck | null;
  pending: PendingUpdate | null;
  download: UpdateDownload;
  auto: { enabled: boolean; skippedVersion: string; status: string; message: string };
};

const DISMISS_KEY = 'modus.update.popup.dismissed';

function readDismissed(): string {
  try { return localStorage.getItem(DISMISS_KEY) || ''; } catch { return ''; }
}

function bytesLabel(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '';
  return `${(n / 1024 / 1024).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

// Shows every user a clear pop-up when a newer MODUS version is found. The server
// auto-updater already checks, downloads, verifies and installs in the background;
// this pop-up explains what is happening and offers a one-press install.
export default function UpdatePopup() {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [dismissed, setDismissed] = useState(readDismissed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [phase, setPhase] = useState<'idle' | 'downloading' | 'installing' | 'armed'>('idle');
  const [result, setResult] = useState<{ version: string; autoRestart: boolean; message: string } | null>(null);
  const chainRef = useRef(false);
  const busyRef = useRef(false);

  async function readStatus(): Promise<UpdateStatus | null> {
    try {
      const raw = await api<UpdateStatus>('/api/update/status');
      const s: UpdateStatus = {
        ...raw,
        autoRestartSupported: Boolean(raw.autoRestartSupported),
        download: raw.download || { busy: false, phase: 'idle', percent: 0, bytes: 0, total: 0, error: '', version: '' },
        auto: raw.auto || { enabled: true, skippedVersion: '', status: 'idle', message: '' },
      };
      setStatus(s);
      return s;
    } catch {
      return null;
    }
  }

  useEffect(() => {
    const first = setTimeout(() => { void readStatus(); }, 1200);
    return () => clearTimeout(first);
  }, []);

  const live = Boolean(status?.download?.busy) || busy || phase === 'downloading' || phase === 'installing';
  useEffect(() => {
    const timer = setInterval(() => { void readStatus(); }, live ? 800 : 15000);
    return () => clearInterval(timer);
  }, [live]);

  const pending = status?.pending || null;
  const downloading = Boolean(status?.download?.busy);
  const latest = pending?.version || status?.download?.version || status?.check?.latestVersion || '';
  const updateFound = Boolean(status && latest && (pending || downloading || (status.check?.available && status.check.file)));
  const visible = Boolean(updateFound && latest && latest !== dismissed);

  async function armInstall() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const res = await api<any>('/api/update/install', { method: 'POST', body: {} });
      if (res?.status) {
        const st = res.status;
        setStatus({
          ...st,
          autoRestartSupported: Boolean(st.autoRestartSupported),
          download: st.download || { busy: false, phase: 'installing', percent: 100, bytes: 0, total: 0, error: '', version: latest },
          auto: st.auto || { enabled: true, skippedVersion: '', status: 'installing', message: '' },
        });
      }
      chainRef.current = false;
      setResult({
        version: String(res?.version || latest),
        autoRestart: Boolean(res?.autoRestart),
        message: String(res?.message || ''),
      });
      setPhase(res?.autoRestart ? 'installing' : 'armed');
    } catch (e: any) {
      chainRef.current = false;
      setPhase('idle');
      setError(e?.message || 'Could not install the update. Open Download & Updates and try again.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  // One button: download (if needed), verify, then install/arm automatically.
  async function downloadAndInstall() {
    if (busyRef.current || downloading) return;
    if (pending) { await armInstall(); return; }
    busyRef.current = true;
    setBusy(true);
    setError('');
    setResult(null);
    setPhase('downloading');
    chainRef.current = true;
    try {
      const s = await api<UpdateStatus>('/api/update/download', { method: 'POST', body: {} });
      setStatus(s);
      busyRef.current = false;
      setBusy(false);
      // If the package was already ready, install it now. Otherwise the polling effect
      // watches the download and calls armInstall() without a second button press.
      if (s?.pending && s.pending.version === latest) {
        chainRef.current = false;
        await armInstall();
      }
    } catch (e: any) {
      chainRef.current = false;
      setPhase('idle');
      setError(e?.message || 'Could not start the update download. Check the internet connection and try again.');
      busyRef.current = false;
      setBusy(false);
    }
  }

  // When the download finishes after the button press, install without a second press.
  useEffect(() => {
    if (!chainRef.current || phase !== 'downloading' || busyRef.current) return;
    if (pending) {
      chainRef.current = false;
      void armInstall();
    } else if (status?.download?.phase === 'error' && !status.download.busy) {
      chainRef.current = false;
      setPhase('idle');
      setError(status.download.error || 'The update download failed. Check the internet connection and try again.');
    } else if (status?.download?.phase === 'ready' && !status.download.busy && !pending) {
      // Rare: verified but pending metadata is not visible yet. Ask the server once more.
      void readStatus();
    }
  }, [pending, phase, status?.download?.phase, status?.download?.busy]);

  function dismiss() {
    if (latest) {
      try { localStorage.setItem(DISMISS_KEY, latest); } catch { /* ignore */ }
      setDismissed(latest);
    }
    setError('');
  }

  if (!visible || !status) return null;

  const launcher = Boolean(status.autoRestartSupported || status.launcherRunning);
  const notes = (pending?.notes && pending.notes.length > 0 ? pending.notes : status.check?.notes) || [];
  const shownNotes = notes.slice(0, 6);
  const percent = Math.max(0, Math.min(100, Math.round(status.download.percent || 0)));
  const downloadError = status.download.phase === 'error' && !pending ? status.download.error : '';
  const installedState = phase === 'installing' || phase === 'armed' || Boolean(result);
  const autoRestart = result ? result.autoRestart : launcher;

  const title = (
    <>
      <span className="up-title-icon"><Download size={17} /></span>
      Update available · v{latest}
    </>
  );
  const subtitle = `You have MODUS v${status.currentVersion}. Version ${latest} is ready to install.`;

  let primary: ReactNode;
  if (result) {
    primary = <button type="button" className="btn btn-primary" onClick={dismiss}>Close</button>;
  } else if (pending && !downloading) {
    primary = (
      <button type="button" className="btn btn-primary" onClick={() => void armInstall()} disabled={busy}>
        {busy ? <Spinner size={13} /> : <RefreshCw size={14} />}
        {busy ? 'Installing…' : launcher ? 'Install and restart' : 'Install on next start'}
      </button>
    );
  } else if (downloading) {
    primary = (
      <button type="button" className="btn btn-primary" disabled>
        <Spinner size={13} />Downloading… {percent}%
      </button>
    );
  } else {
    primary = (
      <button type="button" className="btn btn-primary" onClick={() => void downloadAndInstall()} disabled={busy || !status.check?.file}>
        {busy ? <Spinner size={13} /> : <Download size={14} />}
        {busy ? 'Starting…' : launcher ? 'Download and install' : 'Download and prepare'}
      </button>
    );
  }

  return (
    <Modal
      open={visible}
      onClose={dismiss}
      size="md"
      title={title}
      subtitle={subtitle}
      footer={
        <>
          {!result && <button type="button" className="btn" onClick={dismiss} disabled={busy && phase !== 'downloading'}>Later</button>}
          {primary}
        </>
      }
    >
      <div className="up-pop" data-testid="update-popup">
        <div className="up-versions">
          <span className="up-ver-pill">Current v{status.currentVersion}</span>
          <ArrowRight size={14} />
          <span className="up-ver-pill up-ver-new">New v{latest}</span>
          {status.check?.file?.size ? <span className="up-size">{bytesLabel(status.check.file.size)}</span> : null}
        </div>

        {result ? (
          <div className={`up-box ${result.autoRestart ? 'up-ok' : 'up-warn'}`} role="status">
            <div className="up-box-head">
              {result.autoRestart ? <Spinner size={15} /> : <CheckCircle2 size={16} />}
              <strong>{result.autoRestart ? `Installing v${result.version} and restarting MODUS` : `Update v${result.version} is ready for the next start`}</strong>
            </div>
            <p>
              {result.autoRestart
                ? 'MODUS closes for a moment, applies the verified update and opens again by itself. Do not open a second copy.'
                : 'Close MODUS fully (tray → Quit MODUS, or press Ctrl+C in the server window). Then open MODUS again. The update installs before MODUS starts.'}
            </p>
          </div>
        ) : downloading ? (
          <div className="up-box up-download" role="status">
            <div className="up-box-head">
              <Download size={15} />
              <strong>Downloading update v{latest}… {percent}%</strong>
            </div>
            <div className="up-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
              <span style={{ width: `${Math.max(2, percent)}%` }} />
            </div>
            <p>
              {status.download.phase === 'verifying'
                ? 'Checking the file size and SHA-256 hash…'
                : 'MODUS downloads the update, checks its SHA-256 hash, then installs it automatically.'}
              {status.download.bytes > 0 ? ` ${bytesLabel(status.download.bytes)}${status.download.total ? ` of ${bytesLabel(status.download.total)}` : ''} downloaded.` : ''}
            </p>
          </div>
        ) : pending ? (
          <div className="up-box up-ok" role="status">
            <div className="up-box-head">
              <ShieldCheck size={16} />
              <strong>Update v{pending.version} is downloaded and verified</strong>
            </div>
            <p>
              SHA-256 check passed. Press <strong>{launcher ? 'Install and restart' : 'Install on next start'}</strong>.
              {launcher
                ? ' MODUS closes, replaces only app files and opens again with your projects, settings and data kept.'
                : ' Then close MODUS and open it again to finish the install. Your projects, settings and data stay.'}
            </p>
          </div>
        ) : (
          <div className="up-box up-how" role="status">
            <div className="up-box-head">
              <Info size={15} />
              <strong>How the update installs</strong>
            </div>
            {launcher ? (
              <ol className="up-steps">
                <li>Press <strong>Download and install</strong> (or let MODUS do it by itself).</li>
                <li>MODUS downloads the package and checks its SHA-256 hash.</li>
                <li>MODUS closes, installs the update and opens again automatically. Your data stays in the data folder.</li>
              </ol>
            ) : (
              <ol className="up-steps">
                <li>Press <strong>Download and prepare</strong> (or let MODUS do it by itself).</li>
                <li>MODUS downloads the package and checks its SHA-256 hash.</li>
                <li>Close MODUS fully, then open it again. The update installs before MODUS starts. Your data stays in the data folder.</li>
              </ol>
            )}
            <p className="up-auto-note">
              {status.auto.enabled
                ? 'Automatic updates are on. MODUS also downloads and installs this update by itself, and waits while a render, import, workflow or live stream is active.'
                : 'Automatic updates are off. Use the button above to get this update. You can turn automatic updates on in Download & Updates.'}
            </p>
          </div>
        )}

        {shownNotes.length > 0 && (
          <div className="up-notes-wrap">
            <span className="up-notes-title">What is new in v{latest}</span>
            <ul className="up-notes">
              {shownNotes.map((n, i) => <li key={i}>{n}</li>)}
            </ul>
          </div>
        )}

        {(error || downloadError) && (
          <div className="up-box up-err" role="alert">
            <div className="up-box-head"><Info size={15} /><strong>Update problem</strong></div>
            <p>{error || downloadError}</p>
          </div>
        )}

        <p className="up-foot-note">
          Your projects, files, settings, <code>.env</code> and <code>data</code> folder are never overwritten.{' '}
          <Link to="/download#updates" onClick={dismiss}>Open Download &amp; Updates</Link>
        </p>
      </div>
    </Modal>
  );
}
