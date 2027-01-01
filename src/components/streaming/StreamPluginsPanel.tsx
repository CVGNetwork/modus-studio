// MODUS Plugin Manager for MODUS Broadcast Studio. Native MODUS filters run in
// the browser; installed OBS / Streamlabs binaries are reported read-only and
// are never executed or claimed as loaded.
import { useCallback, useEffect, useState } from 'react';
import { Puzzle, RefreshCw, Check, AlertTriangle, Film, RadioTower, Monitor, FolderOpen } from 'lucide-react';
import { api } from '../../lib/api';
import { Spinner } from '../ui';

type PluginFile = { name: string; bytes: number; format: string };
type PluginRoot = { path: string; exists: boolean; files: PluginFile[] };
type PluginCatalog = {
  builtinFilters: { video: string[]; audio: string[] };
  obs: { installed: boolean; roots: PluginRoot[]; pluginCount: number; scannedAt: string };
  streamlabs: { installed: boolean; roots: PluginRoot[]; note?: string };
  ffmpeg: { ready: boolean; tee: boolean };
  notes: string[];
};

const fmtBytes = (n: number) => {
  const b = Number(n) || 0;
  if (b >= 1024 * 1024 * 1024) return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
};

function RootList({ roots }: { roots: PluginRoot[] }) {
  const existing = roots.filter((r) => r.exists);
  if (!existing.length) return <p className="spp-note">No plugin folders were found in the standard locations on this computer.</p>;
  return (
    <div className="spp-roots">
      {existing.map((r) => (
        <div key={r.path} className="spp-root">
          <div className="spp-root-path"><FolderOpen size={12} /><span className="truncate" title={r.path}>{r.path}</span><span className="mono-small">{r.files.length} file{r.files.length === 1 ? '' : 's'}</span></div>
          {r.files.length > 0 && (
            <div className="spp-files">
              {r.files.slice(0, 30).map((f) => (
                <div key={f.name} className="spp-file">
                  <span className="truncate" title={f.name}>{f.name}</span>
                  <span className="mono-small">{f.format.toUpperCase()} · {fmtBytes(f.bytes)}</span>
                </div>
              ))}
              {r.files.length > 30 && <div className="spp-note">+ {r.files.length - 30} more files</div>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export default function StreamPluginsPanel({ canWrite }: { canWrite: boolean }) {
  const [catalog, setCatalog] = useState<PluginCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (forceScan = false) => {
    try {
      setError('');
      if (forceScan) {
        setScanning(true);
        const res = await api<{ catalog: PluginCatalog }>('/api/stream/plugins/scan', { method: 'POST', body: {} });
        setCatalog(res.catalog);
      } else {
        setLoading(true);
        const res = await api<PluginCatalog>('/api/stream/plugins');
        setCatalog(res);
      }
    } catch (e: any) {
      setError(e?.message || 'Could not read the plugin catalog.');
    } finally {
      setLoading(false);
      setScanning(false);
    }
  }, []);

  useEffect(() => { void load(false); }, [load]);

  if (loading && !catalog) {
    return <div className="spp-wrap"><div className="spp-loading"><Spinner size={16} /> Checking native filters and OBS / Streamlabs installs…</div></div>;
  }
  if (error && !catalog) {
    return (
      <div className="spp-wrap">
        <div className="spp-banner err"><AlertTriangle size={14} /><span>{error}</span></div>
        <button type="button" className="btn btn-sm" onClick={() => void load(false)}><RefreshCw size={12} />Try again</button>
      </div>
    );
  }
  if (!catalog) return null;

  return (
    <div className="spp-wrap" data-testid="plugins-panel">
      <div className="spp-banner">
        <Puzzle size={15} />
        <div>
          <strong>Built-in filters run for real. Installed OBS binaries are detected and reported only.</strong>
          <p>OBS and Streamlabs plugins are native DLL / SO / dylib modules for the OBS process (libobs). MODUS Broadcast Studio runs in the browser and Bun server, so it cannot load or execute them. It ships its own native filter pack, broadcast widgets and real multistreaming. Detected binaries are shown here for information only.</p>
        </div>
      </div>

      <div className="spp-grid">
        <section className="spp-card">
          <h4><Film size={14} />Native video filters</h4>
          <div className="spp-chips">{catalog.builtinFilters.video.map((n) => <span key={n} className="spp-chip">{n}</span>)}</div>
          <p className="spp-note">Add them in the Filters dock on any Image, Video, Webcam, Screen or Color source. They render live into the program canvas.</p>
        </section>
        <section className="spp-card">
          <h4><RadioTower size={14} />Native audio filters</h4>
          <div className="spp-chips">{catalog.builtinFilters.audio.map((n) => <span key={n} className="spp-chip">{n}</span>)}</div>
          <p className="spp-note">Add them in the Filters dock on the Microphone, Desktop audio, Master output or a video file's audio strip.</p>
        </section>
        <section className="spp-card">
          <h4><RadioTower size={14} />Multistream encoder</h4>
          <div className={`spp-status ${catalog.ffmpeg.tee && catalog.ffmpeg.ready ? 'ok' : 'warn'}`}>
            {catalog.ffmpeg.tee && catalog.ffmpeg.ready ? <Check size={14} /> : <AlertTriangle size={14} />}
            <span>{catalog.ffmpeg.tee && catalog.ffmpeg.ready ? 'FFmpeg tee muxer ready — one encode to up to 6 RTMP targets.' : 'FFmpeg tee or RTMP support is missing. Update FFmpeg to multistream.'}</span>
          </div>
          <p className="spp-note">Targets live in the Multistream dock. One H.264/AAC encode is fanned out by FFmpeg; one failed secondary target does not stop the other outputs.</p>
        </section>
        <section className="spp-card">
          <h4><SparkleIcon />Streamlabs-style widgets</h4>
          <div className="spp-chips"><span className="spp-chip">Alert Box</span><span className="spp-chip">Goal Bar</span><span className="spp-chip">Countdown</span><span className="spp-chip">Chat Box</span><span className="spp-chip">Event log</span></div>
          <p className="spp-note">Local Alert Box, Goal Bar, Countdown Timer and Chat Box sources draw real overlays. Trigger test alerts from the Widgets dock or the Streamlabs Mode Creator Dashboard. The Chat Box, its local chat bot and local user blocking work only in this browser. Platform accounts, follow / sub / member / tip events, real chat and moderation APIs are not connected to Twitch, YouTube or Streamlabs. Viewer counts, virtual camera output and stream automation rules are not included.</p>
        </section>
      </div>

      <section className="spp-card">
        <div className="spp-card-head">
          <h4><Monitor size={14} />OBS Studio on this computer</h4>
          <span className={`spp-badge ${catalog.obs.installed ? 'found' : ''}`}>{catalog.obs.installed ? `Detected · ${catalog.obs.pluginCount} plugin file${catalog.obs.pluginCount === 1 ? '' : 's'}` : 'Not detected'}</span>
        </div>
        <RootList roots={catalog.obs.roots} />
        <p className="spp-note">Detected plugin files are listed for information. They cannot be loaded into this browser studio. Scanned {catalog.obs.scannedAt ? new Date(catalog.obs.scannedAt).toLocaleTimeString() : 'just now'}.</p>
      </section>

      <section className="spp-card">
        <div className="spp-card-head">
          <h4><Monitor size={14} />Streamlabs OBS on this computer</h4>
          <span className={`spp-badge ${catalog.streamlabs.installed ? 'found' : ''}`}>{catalog.streamlabs.installed ? 'Detected' : 'Not detected'}</span>
        </div>
        <RootList roots={catalog.streamlabs.roots} />
        <p className="spp-note">{catalog.streamlabs.note || 'Streamlabs themes, widgets and plugin binaries are not loaded. The Alert Box and Goal Bar widgets above are native MODUS overlays.'}</p>
      </section>

      {catalog.notes.length > 0 && (
        <section className="spp-card">
          <h4><AlertTriangle size={14} />Honest limits</h4>
          <ul className="spp-notes">{catalog.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </section>
      )}

      {error && <div className="spp-banner err"><AlertTriangle size={14} /><span>{error}</span></div>}
      <div className="row gap-8">
        <button type="button" className="btn btn-sm btn-soft" onClick={() => void load(true)} disabled={scanning || !canWrite} title={canWrite ? 'Scan the OBS and Streamlabs folders again' : 'Read-only role'}>
          {scanning ? <Spinner size={12} /> : <RefreshCw size={12} />}{scanning ? 'Scanning…' : 'Rescan folders'}
        </button>
        <span className="mono-small">Read-only scan. Nothing is installed and no binary is executed.</span>
      </div>
    </div>
  );
}

function SparkleIcon() {
  return <Puzzle size={14} />;
}
