import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Download, ExternalLink, Film, FolderOpen, RefreshCw, Youtube, Twitch, CheckCircle2 } from 'lucide-react';
import { Badge, InfoNote, ProgressBar, Spinner } from './ui';
import { api, formatBytes, timeAgo } from '../lib/api';
import { useToast } from '../lib/store';

type PlatformLite = { id: string; name: string; configured?: boolean; connected?: boolean; canImport?: boolean; accountName?: string | null };

type ImportRow = {
  id: string;
  platform: string;
  platformLabel?: string;
  url: string;
  title: string;
  status: 'queued' | 'downloading' | 'done' | 'failed' | 'cancelled' | string;
  progress: number;
  bytes: number;
  total_bytes: number;
  speed: string;
  eta: string;
  error?: string | null;
  asset_id?: string | null;
  duration?: number | null;
  created_at: string;
};

type ToolInfo = { available: boolean; path?: string | null; version?: string | null; exeName?: string; toolsDir?: string; installHint?: string };

type YouTubeItem = { id: string; title: string; url: string; thumbnailUrl: string; duration: number; publishedAt: string; wasLive: boolean };
type TwitchItem = { id: string; title: string; url: string; thumbnailUrl: string; duration: number; createdAt: string; viewCount: number };

type Props = {
  youtube?: PlatformLite | null;
  twitch?: PlatformLite | null;
  activeProjectId?: string | null;
  canWrite: boolean;
};

const isActive = (s: string) => s === 'queued' || s === 'downloading';
const statusText: Record<string, string> = { queued: 'Queued', downloading: 'Downloading', done: 'Done', failed: 'Failed', cancelled: 'Cancelled' };
const statusTone = (s: string): 'amber' | 'blue' | 'green' | 'red' | 'neutral' => (s === 'queued' ? 'amber' : s === 'downloading' ? 'blue' : s === 'done' ? 'green' : s === 'failed' ? 'red' : 'neutral');

function fmtDur(seconds: number): string {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

export default function RecordingImports({ youtube, twitch, activeProjectId, canWrite }: Props) {
  const toast = useToast();
  const [imports, setImports] = useState<ImportRow[]>([]);
  const [tool, setTool] = useState<ToolInfo | null>(null);
  const [maxUploadGb, setMaxUploadGb] = useState(25);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [toolError, setToolError] = useState('');
  const [url, setUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [ytVideos, setYtVideos] = useState<YouTubeItem[]>([]);
  const [ytLoading, setYtLoading] = useState(false);
  const [ytLoaded, setYtLoaded] = useState(false);
  const [ytError, setYtError] = useState('');
  const [twVideos, setTwVideos] = useState<TwitchItem[]>([]);
  const [twLoading, setTwLoading] = useState(false);
  const [twLoaded, setTwLoaded] = useState(false);
  const [twError, setTwError] = useState('');

  const prevStatus = useRef<Record<string, string>>({});

  const loadImports = useCallback(async (refreshTool = false) => {
    if (refreshTool) setRefreshing(true);
    try {
      const d = await api(`/api/imports${refreshTool ? '?tool=refresh' : ''}`);
      const rows: ImportRow[] = Array.isArray(d.imports) ? d.imports : [];
      for (const r of rows) {
        const prev = prevStatus.current[r.id];
        if (prev && isActive(prev) && r.status === 'done') toast.success(`Imported "${r.title}" into the library.`);
        if (prev && isActive(prev) && r.status === 'failed' && r.error) toast.error(`${r.platformLabel || r.platform}: ${r.error}`);
        prevStatus.current[r.id] = r.status;
      }
      setImports(rows);
      if (d.ytdlp) setTool(d.ytdlp as ToolInfo);
      if (Number.isFinite(Number(d.maxUploadGb))) setMaxUploadGb(Number(d.maxUploadGb));
      setToolError('');
    } catch (e: any) {
      setToolError(e?.message || 'Could not load recording imports.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast]);

  const loadYouTube = useCallback(async () => {
    setYtLoading(true);
    setYtError('');
    try {
      const d = await api('/api/social/youtube/recordings');
      setYtVideos(Array.isArray(d.videos) ? d.videos : []);
      setYtLoaded(true);
    } catch (e: any) {
      setYtError(e?.message || 'Could not load YouTube uploads.');
      setYtVideos([]);
    } finally {
      setYtLoading(false);
    }
  }, []);

  const loadTwitchVods = useCallback(async () => {
    setTwLoading(true);
    setTwError('');
    try {
      const d = await api('/api/social/twitch/videos');
      setTwVideos(Array.isArray(d.videos) ? d.videos : []);
      setTwLoaded(true);
    } catch (e: any) {
      setTwError(e?.message || 'Could not load Twitch past broadcasts.');
      setTwVideos([]);
    } finally {
      setTwLoading(false);
    }
  }, []);

  useEffect(() => { void loadImports(false); }, [loadImports]);
  useEffect(() => {
    if (youtube?.connected) void loadYouTube();
    else { setYtVideos([]); setYtLoaded(false); setYtError(''); }
  }, [youtube?.connected, loadYouTube]);
  useEffect(() => {
    if (twitch?.connected) void loadTwitchVods();
    else { setTwVideos([]); setTwLoaded(false); setTwError(''); }
  }, [twitch?.connected, loadTwitchVods]);

  // Poll while something is queued or downloading.
  useEffect(() => {
    if (!imports.some((i) => isActive(i.status))) return;
    const t = window.setTimeout(() => { void loadImports(false); }, 1500);
    return () => window.clearTimeout(t);
  }, [imports, loadImports]);

  const startImport = async (payload: { url: string; title?: string; duration?: number }) => {
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    if (!tool?.available) { toast.error('Install yt-dlp first. See the setup note in the panel.'); return; }
    setSubmitting(true);
    try {
      const d = await api('/api/imports', { body: { ...payload, projectId: activeProjectId || undefined } });
      const row: ImportRow | undefined = d?.import;
      if (row) {
        prevStatus.current[row.id] = row.status;
        setImports((list) => [row, ...list.filter((x) => x.id !== row.id)]);
      }
      setUrl('');
      toast.success(`Import queued: ${row?.title || payload.title || 'recording'}`.slice(0, 150));
    } catch (e: any) {
      toast.error(e?.message || 'Could not start the import.');
    } finally {
      setSubmitting(false);
    }
  };

  const cancelOne = async (imp: ImportRow) => {
    setBusyId(imp.id);
    try {
      const d = await api(`/api/imports/${imp.id}/cancel`, { method: 'POST', body: {} });
      if (d?.import) {
        prevStatus.current[imp.id] = d.import.status;
        setImports((list) => list.map((x) => (x.id === imp.id ? d.import : x)));
      }
    } catch (e: any) {
      toast.error(e?.message || 'Could not cancel the import.');
    } finally {
      setBusyId(null);
    }
  };

  const removeOne = async (imp: ImportRow) => {
    setBusyId(imp.id);
    try {
      await api(`/api/imports/${imp.id}`, { method: 'DELETE' });
      delete prevStatus.current[imp.id];
      setImports((list) => list.filter((x) => x.id !== imp.id));
    } catch (e: any) {
      toast.error(e?.message || 'Could not remove the import.');
    } finally {
      setBusyId(null);
    }
  };

  const activeCount = imports.filter((i) => isActive(i.status)).length;
  const toolReady = Boolean(tool?.available);

  return (
    <section className="col gap-10" id="recording-imports">
      <div className="row between wrap gap-10">
        <div className="section-title"><Download size={16} className="accent" />Import stream recordings</div>
        <div className="row gap-8 wrap">
          {toolReady ? (
            <Badge tone="green" dot>yt-dlp {tool?.version ? `v${tool.version}` : 'ready'}</Badge>
          ) : (
            <Badge tone="amber" dot>yt-dlp missing</Badge>
          )}
          <button type="button" className="btn btn-sm" onClick={() => loadImports(true)} disabled={refreshing || loading}>
            {refreshing ? <Spinner size={13} /> : <RefreshCw size={13} />}Refresh status
          </button>
        </div>
      </div>

      <div className="card card-pad col gap-12 sp-import-panel">
        {toolError && <div className="inline-error"><AlertTriangle size={14} /><span>{toolError}</span></div>}

        <div className="fs-12 muted lh-16">
          List long stream recordings from YouTube and Twitch and pull them into your library. The lists come from the official platform APIs. YouTube and Twitch have <strong>no official download endpoint</strong> for recordings, so the file is fetched by the open-source <span className="mono">yt-dlp</span> tool on this computer, only when you press Import. Use it only for recordings you own or have permission to save. For direct file uploads up to {maxUploadGb} GB with automatic resume, use <Link to="/assets" className="accent">Asset Library → Upload files</Link>.
        </div>

        {!loading && !toolReady && (
          <InfoNote tone="amber" icon={<AlertTriangle size={15} />}>
            <strong>One-time setup: add yt-dlp.</strong> Download the single-file build ({tool?.exeName || 'yt-dlp.exe'}) from{' '}
            <a href="https://github.com/yt-dlp/yt-dlp/releases/latest" target="_blank" rel="noreferrer noopener" className="accent">github.com/yt-dlp/yt-dlp/releases</a>{' '}
            and put it in <span className="mono">{tool?.toolsDir || 'data/tools'}</span> inside the MODUS project folder. Then press Refresh status. You can also set <span className="mono">YTDLP_PATH</span> to the full path in <span className="mono">.env</span> and restart MODUS, or install it on your PATH. For private or age-restricted YouTube videos, set <span className="mono">YTDLP_COOKIES_FROM_BROWSER=chrome</span> (or edge / firefox) in <span className="mono">.env</span> and restart.
          </InfoNote>
        )}
        {toolReady && (
          <div className="mono-small dim sp-import-toolpath" title={tool?.path || ''}>Local downloader: {tool?.path}</div>
        )}

        <div className="sp-import-link row gap-8 wrap">
          <input
            className="input grow"
            style={{ minWidth: 240 }}
            placeholder="Paste a YouTube video link or Twitch past-broadcast link (twitch.tv/videos/…)"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && url.trim() && toolReady && !submitting) void startImport({ url: url.trim() }); }}
            disabled={!canWrite || submitting}
            aria-label="Recording link"
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => { if (url.trim()) void startImport({ url: url.trim() }); }}
            disabled={!canWrite || submitting || !url.trim() || !toolReady}
            title={!toolReady ? 'Install yt-dlp first' : 'Download this recording into the library'}
          >
            {submitting ? <Spinner size={13} /> : <Download size={13} />}Import from link
          </button>
        </div>

        <div className="sp-import-grid">
          <div className="sp-import-source">
            <div className="row between gap-8 wrap">
              <div className="row gap-6"><Youtube size={15} className="sp-yt-icon" /><strong className="fs-12">YouTube uploads &amp; stream recordings</strong></div>
              {youtube?.connected && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => loadYouTube()} disabled={ytLoading || !canWrite}>
                  {ytLoading ? <Spinner size={12} /> : <RefreshCw size={12} />}Refresh list
                </button>
              )}
            </div>
            {!youtube?.connected ? (
              <div className="fs-12 muted lh-16">Connect YouTube in Platform connections above. MODUS asks for the youtube.readonly scope when you connect. After connecting, your uploads and past live streams appear here.</div>
            ) : ytError ? (
              <div className="col gap-6">
                <div className="inline-error"><AlertTriangle size={14} /><span>{ytError}</span></div>
                <div><button type="button" className="btn btn-sm" onClick={() => loadYouTube()} disabled={ytLoading}>Try again</button></div>
              </div>
            ) : ytLoading && !ytVideos.length ? (
              <div className="loading-block"><Spinner size={15} /><span>Reading YouTube uploads…</span></div>
            ) : ytLoaded && !ytVideos.length ? (
              <div className="fs-12 muted lh-16">No uploads were returned for {youtube.accountName || 'this channel'}.</div>
            ) : ytVideos.length ? (
              <div className="sp-import-list">
                {ytVideos.map((v) => (
                  <div key={v.id} className="sp-rec-row">
                    <div className="sp-rec-thumb">{v.thumbnailUrl ? <img src={v.thumbnailUrl} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <Film size={18} />}</div>
                    <div className="grow col gap-2" style={{ minWidth: 0 }}>
                      <div className="truncate fw-600 fs-12" title={v.title}>{v.title}</div>
                      <div className="mono-small">{v.wasLive && <span className="sp-rec-live">STREAM</span>}{fmtDur(v.duration)} · {v.publishedAt ? timeAgo(v.publishedAt) : ''}</div>
                    </div>
                    <div className="row gap-6">
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => startImport({ url: v.url, title: v.title, duration: v.duration })} disabled={!canWrite || !toolReady || submitting} title={!toolReady ? 'Install yt-dlp first' : 'Download this recording into the library'}>Import</button>
                      <a className="btn btn-sm btn-ghost" href={v.url} target="_blank" rel="noreferrer noopener" title="Open on YouTube"><ExternalLink size={13} /></a>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="fs-12 muted lh-16">The uploads list loads automatically. Press Refresh list to read it again.</div>
            )}
          </div>

          <div className="sp-import-source">
            <div className="row between gap-8 wrap">
              <div className="row gap-6"><Twitch size={15} className="sp-tw-icon" /><strong className="fs-12">Twitch past broadcasts</strong></div>
              {twitch?.connected && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => loadTwitchVods()} disabled={twLoading || !canWrite}>
                  {twLoading ? <Spinner size={12} /> : <RefreshCw size={12} />}Refresh list
                </button>
              )}
            </div>
            {!twitch?.connected ? (
              <div className="fs-12 muted lh-16">Connect Twitch in Platform connections above. MODUS reads your past broadcasts with the official Twitch Helix API.</div>
            ) : twError ? (
              <div className="col gap-6">
                <div className="inline-error"><AlertTriangle size={14} /><span>{twError}</span></div>
                <div><button type="button" className="btn btn-sm" onClick={() => loadTwitchVods()} disabled={twLoading}>Try again</button></div>
              </div>
            ) : twLoading && !twVideos.length ? (
              <div className="loading-block"><Spinner size={15} /><span>Reading Twitch past broadcasts…</span></div>
            ) : twLoaded && !twVideos.length ? (
              <div className="fs-12 muted lh-16">No past broadcasts were returned for {twitch.accountName || 'this channel'}. Turn on “Store past broadcasts” in Twitch stream settings before your next stream.</div>
            ) : twVideos.length ? (
              <div className="sp-import-list">
                {twVideos.map((v) => (
                  <div key={v.id} className="sp-rec-row">
                    <div className="sp-rec-thumb">{v.thumbnailUrl ? <img src={v.thumbnailUrl} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <Film size={18} />}</div>
                    <div className="grow col gap-2" style={{ minWidth: 0 }}>
                      <div className="truncate fw-600 fs-12" title={v.title}>{v.title}</div>
                      <div className="mono-small">{fmtDur(v.duration)} · {v.createdAt ? timeAgo(v.createdAt) : ''}{v.viewCount ? ` · ${v.viewCount.toLocaleString()} views` : ''}</div>
                    </div>
                    <div className="row gap-6">
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => startImport({ url: v.url, title: v.title, duration: v.duration })} disabled={!canWrite || !toolReady || submitting} title={!toolReady ? 'Install yt-dlp first' : 'Download this recording into the library'}>Import</button>
                      <a className="btn btn-sm btn-ghost" href={v.url} target="_blank" rel="noreferrer noopener" title="Open on Twitch"><ExternalLink size={13} /></a>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="fs-12 muted lh-16">The past-broadcast list loads automatically. Press Refresh list to read it again.</div>
            )}
            <div className="field-hint">
              Twitch has no API to download VODs. MODUS lists them with the official API and downloads the file with local yt-dlp. Subscriber-only VODs cannot be downloaded: use the Download option in the Twitch Video Producer dashboard, then upload the file in Asset Library. Past broadcasts expire after the channel retention period.
            </div>
          </div>
        </div>

        <div className="divider" style={{ margin: '2px 0' }} />

        <div className="col gap-8">
          <div className="row between gap-8 wrap">
            <div className="label">Recording imports</div>
            <span className="fs-11 dim">{activeCount ? `${activeCount} active · ${imports.length} total` : imports.length ? `${imports.length} in history` : 'Queue empty'}</span>
          </div>
          {imports.length === 0 ? (
            <div className="fs-12 muted lh-16">No recording imports yet. Press Import on a recording above, or paste a link. Imported files go to {activeProjectId ? 'the active project and the asset library' : 'the asset library'} as video assets. Only one download runs at a time, so long recordings keep full disk speed.</div>
          ) : (
            <div className="col gap-8">
              {imports.map((imp) => {
                const active = isActive(imp.status);
                const pct = Math.max(0, Math.min(100, Number(imp.progress) || 0));
                return (
                  <div key={imp.id} className="sp-import-item">
                    <div className="row between gap-10 wrap">
                      <div className="grow col gap-4" style={{ minWidth: 0 }}>
                        <div className="row gap-6 wrap">
                          <Badge tone={imp.platform === 'youtube' ? 'red' : 'purple'}>{imp.platformLabel || imp.platform}</Badge>
                          <strong className="truncate fs-12" title={imp.title}>{imp.title}</strong>
                          <Badge tone={statusTone(imp.status)} dot>{statusText[imp.status] || imp.status}</Badge>
                        </div>
                        <div className="mono-small">
                          {imp.status === 'downloading' || imp.status === 'queued' ? (
                            <>
                              {imp.bytes > 0 ? formatBytes(imp.bytes) : 'Starting…'}
                              {imp.total_bytes > 0 ? ` / ${formatBytes(imp.total_bytes)}` : ''}
                              {imp.speed ? ` · ${imp.speed}` : ''}
                              {imp.eta ? ` · ${imp.eta} left` : ''}
                              {imp.progress > 0 ? ` · ${Math.round(pct)}%` : ''}
                            </>
                          ) : imp.status === 'done' ? (
                            <>{formatBytes(imp.bytes)}{imp.duration ? ` · ${fmtDur(Number(imp.duration))}` : ''} · saved to the library</>
                          ) : imp.status === 'cancelled' ? (
                            <>Cancelled. Remove this row or start the import again.</>
                          ) : imp.status === 'failed' ? (
                            <>The download did not finish.</>
                          ) : (
                            <>Waiting in the queue…</>
                          )}
                        </div>
                        {imp.error && <div className="inline-error"><AlertTriangle size={13} /><span>{imp.error}</span></div>}
                        {imp.status === 'done' && imp.asset_id && (
                          <div className="row gap-6 wrap">
                            <Link className="btn btn-sm btn-soft" to="/assets"><FolderOpen size={13} />Open library</Link>
                            <span className="row gap-4 fs-11" style={{ color: 'var(--accent)' }}><CheckCircle2 size={12} />Asset saved{activeProjectId ? ' to the active project' : ''}</span>
                          </div>
                        )}
                      </div>
                      <div className="row gap-6">
                        {active && (
                          <button type="button" className="btn btn-sm" onClick={() => cancelOne(imp)} disabled={busyId === imp.id}>
                            {busyId === imp.id ? <Spinner size={12} /> : null}Cancel
                          </button>
                        )}
                        {!active && (
                          <button type="button" className="btn btn-sm btn-ghost" onClick={() => removeOne(imp)} disabled={busyId === imp.id}>
                            {busyId === imp.id ? <Spinner size={12} /> : null}Remove
                          </button>
                        )}
                      </div>
                    </div>
                    {active && <ProgressBar value={pct} tone="blue" />}
                  </div>
                );
              })}
            </div>
          )}
          <div className="field-hint">
            Progress is saved on the server, so a page refresh does not stop a running download. MODUS keeps one download at a time and picks up queued imports in order. The file is saved at up to 1080p (best available quality up to that height) to keep 1–3 hour recordings manageable.
          </div>
        </div>
      </div>
    </section>
  );
}
