import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Settings as SettingsIcon, Save, RefreshCw, ShieldCheck, Cpu, BrainCircuit, Mic, Boxes, HardDrive, Database, Archive,
  Trash2, RotateCcw, Plus, KeyRound, Lock, Eye, EyeOff, Server, CheckCircle2, AlertTriangle, XCircle, Info, Activity,
  FolderKanban, Images, Users, ExternalLink, Clock, Plug, FileKey, Download, Palette, FolderOpen, Camera, Volume2,
} from 'lucide-react';
import { PageHeader, Badge, Spinner, InfoNote, EmptyState, cx } from '../components/ui';
import { AppearanceControls } from '../components/AppearanceControls';
import { api, formatBytes, formatDate, timeAgo } from '../lib/api';
import { APP_VERSION } from '../lib/changelog';
import { useAuth, useToast, useWorkspace } from '../lib/store';
import { getDevicePrefs, saveDevicePrefs, listDevices, requestDeviceAccess, testSpeaker, type DevicePrefs, type DeviceLists } from '../lib/devices';
import '../styles/workspace.css';

const TABS = [
  { id: 'general', label: 'General', icon: SettingsIcon },
  { id: 'devices', label: 'Export & devices', icon: HardDrive },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'connectors', label: 'Connectors', icon: Plug },
  { id: 'credentials', label: 'Credentials', icon: FileKey },
  { id: 'backups', label: 'Backups & recovery', icon: Archive },
  { id: 'about', label: 'About', icon: Info },
] as const;

type TabId = typeof TABS[number]['id'];

const ENV_HELP: Record<string, string> = {
  MODUS_LLM_API_KEY: 'Optional API key for your OpenAI-compatible LLM endpoint. Leave unset for local servers such as Ollama or llama.cpp.',
  YOUTUBE_CLIENT_ID: 'Google OAuth client ID for YouTube (Web application client in Google Cloud Console). Use Connect on Social Publisher after you add the ID and secret.',
  YOUTUBE_CLIENT_SECRET: 'Google OAuth client secret for YouTube. Stays on this server only.',
  YOUTUBE_REFRESH_TOKEN: 'Optional legacy path: a refresh token for the YouTube channel. With the client ID and secret, uploads work without the Connect button.',
  YOUTUBE_PRIVACY_STATUS: 'Privacy for new YouTube uploads: private, unlisted or public. Default is private.',
  YOUTUBE_CATEGORY_ID: 'YouTube category id for uploads. Default 10 (Music).',
  TIKTOK_CLIENT_KEY: 'TikTok Login Kit client key from the TikTok developer portal. Direct Post also needs the app approved for the video.publish scope.',
  TIKTOK_CLIENT_SECRET: 'TikTok Login Kit client secret. Stays on this server only.',
  TIKTOK_PRIVACY_LEVEL: 'Requested TikTok privacy level (for example SELF_ONLY). MODUS uses it only when the creator account allows it. Default SELF_ONLY.',
  TIKTOK_ACCESS_TOKEN: 'Legacy/reserved. Use the Connect button on Social Publisher with TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET instead.',
  TIKTOK_OPEN_ID: 'Legacy/reserved. The TikTok open id is stored automatically when you connect the account.',
  META_APP_ID: 'Meta (Facebook) app ID. Used to connect Instagram Reels and Facebook Reels through Facebook Login.',
  META_APP_SECRET: 'Meta app secret. Stays on this server only.',
  META_GRAPH_VERSION: 'Graph API version for Meta calls. Default v27.0. Change only when you intend to upgrade.',
  META_PAGE_ID: 'Optional preferred Facebook Page id when the Meta account manages several Pages.',
  META_ACCESS_TOKEN: 'Legacy/reserved. Use the Connect button with META_APP_ID and META_APP_SECRET instead.',
  META_IG_USER_ID: 'Legacy/reserved. The Instagram account id is found automatically from the linked Facebook Page.',
  TWITCH_CLIENT_ID: 'Twitch application client ID. Needed to connect Twitch and import channel clips. Twitch publishing stays export-only.',
  TWITCH_CLIENT_SECRET: 'Twitch application client secret. Stays on this server only.',
  TWITCH_CHANNEL_LOGIN: 'Optional Twitch channel login used when listing and importing clips. Leave empty to use the connected account own channel.',
  MODUS_PUBLIC_URL: 'Public base URL of this MODUS server (for example an HTTPS tunnel). Used for OAuth callbacks when the page origin is not reachable from the provider. TikTok requires an HTTPS redirect URL.',
  MODUS_MAX_UPLOAD_GB: 'Maximum upload size in GB for resumable chunk uploads. Default 25. Long recordings go to disk in 32 MB chunks and resume after a dropped connection.',
  YTDLP_PATH: 'Optional full path to the yt-dlp executable used by Import stream recordings. When empty, MODUS looks in data/tools then on PATH.',
  YTDLP_COOKIES_FROM_BROWSER: 'Optional browser name (chrome, edge, firefox) so yt-dlp can read private or age-restricted YouTube videos you own. Only used for recording imports you start.',
  YTDLP_COOKIES_FILE: 'Optional path to a cookies.txt file for yt-dlp. Used when YTDLP_COOKIES_FROM_BROWSER is empty.',
  BLENDER_PATH: 'Path to the Blender executable, for example C:/Program Files/Blender Foundation/Blender 4.2/blender.exe.',
  FFMPEG_PATH: 'Optional path to a specific FFmpeg executable. MODUS uses the bundled or PATH FFmpeg when empty.',
};

const ASPECTS = ['16:9', '9:16', '1:1'];
const QUALITIES = [{ v: 'high', l: 'High quality' }, { v: 'balanced', l: 'Balanced' }, { v: 'fast', l: 'Fast draft' }];

type FormState = Record<string, string>;

function statusBadge(state: { ok: boolean; configured: boolean; label?: string }) {
  if (state.ok) return <Badge tone="green" dot>Connected</Badge>;
  if (state.configured) return <Badge tone="red" dot>Offline</Badge>;
  return <Badge tone="neutral" dot>Not set</Badge>;
}

export default function Settings() {
  const { refresh: refreshAuth, studioName } = useAuth();
  const toast = useToast();
  const { refreshSystem, system: workspaceSystem } = useWorkspace();

  const [tab, setTab] = useState<TabId>('general');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState<FormState>({});
  const [saved, setSaved] = useState<FormState>({});
  const [env, setEnv] = useState<{ key: string; present: boolean; secret: boolean }[]>([]);
  const [dataDir, setDataDir] = useState('');
  const [version, setVersion] = useState(APP_VERSION);
  const [saving, setSaving] = useState(false);
  const [ai, setAi] = useState<any>(workspaceSystem?.ai || null);
  const [sys, setSys] = useState<any>(workspaceSystem?.system || null);
  const [checking, setChecking] = useState(false);

  const [backups, setBackups] = useState<any[]>([]);
  const [backupsLoading, setBackupsLoading] = useState(false);
  const [backupNote, setBackupNote] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoringId, setRestoringId] = useState('');
  const [deletingId, setDeletingId] = useState('');

  const [prefs, setPrefs] = useState<DevicePrefs>(() => getDevicePrefs());
  const [deviceLists, setDeviceLists] = useState<DeviceLists>({ mics: [], cameras: [], speakers: [], unsupported: false });
  const [deviceMsg, setDeviceMsg] = useState('');
  const [granting, setGranting] = useState(false);
  const [testingOut, setTestingOut] = useState(false);
  const [refreshingDevices, setRefreshingDevices] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api('/api/settings');
      const s = d.settings || {};
      const next: FormState = {
        owner_name: s.owner_name || '',
        studio_name: s.studio_name || 'My Studio',
        default_aspect: s.default_aspect || '16:9',
        default_quality: s.default_quality || 'balanced',
        comfyui_url: s.comfyui_url || '',
        comfyui_checkpoint: s.comfyui_checkpoint || '',
        llm_url: s.llm_url || '',
        llm_model: s.llm_model || '',
        whisper_url: s.whisper_url || '',
        whisper_model: s.whisper_model || 'whisper-1',
        blender_path: s.blender_path || '',
        export_path: s.export_path || '',
      };
      setForm(next);
      setSaved(next);
      setEnv(d.env || []);
      setDataDir(d.dataDir || '');
      setVersion(d.version || APP_VERSION);
      setError('');
    } catch (e: any) {
      setError(e?.message || 'Could not load settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadBackups = useCallback(async () => {
    setBackupsLoading(true);
    try {
      const d = await api('/api/backups');
      setBackups(d.backups || []);
    } catch (e: any) {
      toast.error(e?.message || 'Could not load backups.');
    } finally {
      setBackupsLoading(false);
    }
  }, [toast]);

  const checkConnectors = useCallback(async (silent = false) => {
    setChecking(true);
    try {
      const [status, sysData] = await Promise.all([
        api('/api/ai/status?force=1'),
        api('/api/system?force=1').catch(() => null),
      ]);
      setAi(status);
      if (sysData) setSys(sysData.system);
      if (!silent) toast.info('Connector status refreshed.');
    } catch (e: any) {
      if (!silent) toast.error(e?.message || 'Could not check connectors.');
    } finally {
      setChecking(false);
    }
  }, [toast]);

  const refreshDevices = useCallback(async (announce = false) => {
    setRefreshingDevices(true);
    try {
      const d = await listDevices();
      setDeviceLists(d);
      if (d.unsupported) setDeviceMsg('This browser cannot list media devices. Capture uses the system defaults.');
      else if (announce) setDeviceMsg('Device list refreshed.');
    } finally {
      setRefreshingDevices(false);
    }
  }, []);

  useEffect(() => {
    load();
    loadBackups();
    checkConnectors(true);
  }, [load, loadBackups, checkConnectors]);

  useEffect(() => {
    if (tab === 'devices') refreshDevices();
  }, [tab, refreshDevices]);

  const dirty = useMemo(() => Object.keys(form).some((k) => (form[k] ?? '') !== (saved[k] ?? '')), [form, saved]);

  if (loading) {
    return <div className="page"><PageHeader eyebrow="Studio configuration" title="Settings" icon={<SettingsIcon size={20} />} subtitle="Loading settings…" /><div className="loading-block"><Spinner size={20} /><span>Reading configuration…</span></div></div>;
  }

  if (error) {
    return <div className="page"><PageHeader eyebrow="Studio configuration" title="Settings" icon={<SettingsIcon size={20} />} /><InfoNote tone="red">{error}</InfoNote><div><button className="btn" onClick={() => { setLoading(true); load(); }}><RefreshCw size={15} />Try again</button></div></div>;
  }

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const baseline = (k: string) => (form[k] ?? '') !== (saved[k] ?? '');

  const changeDevice = (key: keyof DevicePrefs, value: string) => {
    const next = saveDevicePrefs({ [key]: value });
    setPrefs(next);
    setDeviceMsg('Device choice saved for this browser.');
  };

  const allowDevices = async () => {
    setGranting(true);
    const r = await requestDeviceAccess();
    if (r.ok) {
      await refreshDevices();
      setDeviceMsg('Device access allowed. Device names are now listed.');
      toast.success('Device access allowed.');
    } else {
      const msg = r.error || 'Could not access devices.';
      setDeviceMsg(msg);
      toast.error(msg);
    }
    setGranting(false);
  };

  const runSpeakerTest = async () => {
    setTestingOut(true);
    const r = await testSpeaker();
    if (r.ok) toast.success(r.message);
    else toast.error(r.message);
    setTestingOut(false);
  };

  const save = async () => {
    setSaving(true);
    try {
      const d = await api('/api/settings', { method: 'PUT', body: { settings: form } });
      const s = d.settings || {};
      const next: FormState = { ...form, studio_name: s.studio_name || form.studio_name, comfyui_checkpoint: s.comfyui_checkpoint ?? form.comfyui_checkpoint };
      setForm(next);
      setSaved(next);
      toast.success('Settings saved.');
      await Promise.all([refreshAuth(), refreshSystem(), checkConnectors(true)]);
    } catch (e: any) {
      toast.error(e?.message || 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  };

  const createBackup = async () => {
    setBackupBusy(true);
    try {
      const d = await api('/api/backups', { body: { note: backupNote.trim() } });
      setBackupNote('');
      toast.success(`Backup created (${formatBytes(d.backup?.sizeBytes || 0)}).`);
      await loadBackups();
    } catch (e: any) {
      toast.error(e?.message || 'Could not create a backup.');
    } finally {
      setBackupBusy(false);
    }
  };

  const restoreBackup = async (b: any) => {
    if (!window.confirm(`Restore the workspace from "${b.label}"?\n\nThis replaces the current database, project data and library metadata with the backup contents. A safety backup of the current state is created first.`)) return;
    setRestoringId(b.id);
    try {
      const d = await api(`/api/backups/${b.id}/restore`, { body: {} });
      toast.success(`Workspace restored. Safety backup: ${d.safetyBackupId || 'created'}`);
      await Promise.all([load(), loadBackups(), refreshSystem(), refreshAuth()]);
    } catch (e: any) {
      toast.error(e?.message || 'Restore failed.');
    } finally {
      setRestoringId('');
    }
  };

  const deleteBackup = async (b: any) => {
    if (!window.confirm(`Delete backup "${b.label}"? The backup folder is removed from disk.`)) return;
    setDeletingId(b.id);
    try {
      await api(`/api/backups/${b.id}`, { method: 'DELETE' });
      toast.success('Backup deleted.');
      await loadBackups();
    } catch (e: any) {
      toast.error(e?.message || 'Could not delete the backup.');
    } finally {
      setDeletingId('');
    }
  };

  const comfy = ai?.comfyui || {};
  const llm = ai?.llm || {};
  const whisper = ai?.whisper || {};
  const blender = ai?.blender || { available: false, path: '' };
  const checkpoints: string[] = Array.isArray(comfy.checkpoints) ? comfy.checkpoints : [];
  const gpu = ai?.gpu || sys?.gpu;
  const storageBytes = workspaceSystem?.storageBytes || 0;
  const envPresent = env.filter((e) => e.present).length;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Local studio"
        title="Settings"
        icon={<SettingsIcon size={20} />}
        subtitle="Configure studio preferences, local AI connectors, credentials and backups. Values stay on this computer; the browser never receives secret values."
        actions={
          <>
            <button className="btn" onClick={() => { load(); loadBackups(); checkConnectors(); }}><RefreshCw size={15} />Reload</button>
            {dirty && tab !== 'backups' && tab !== 'credentials' && tab !== 'about' && (
              <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? <Spinner size={15} /> : <Save size={15} />}Save changes</button>
            )}
          </>
        }
      />

      {dirty && <InfoNote tone="amber" icon={<AlertTriangle size={15} />}>You have unsaved changes. Use “Save changes” to apply them.</InfoNote>}

      <div className="settings-nav">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.id} className={cx('chip', tab === t.id && 'active')} onClick={() => setTab(t.id)}>
              <Icon size={13} />{t.label}{t.id === 'backups' && backups.length > 0 ? ` (${backups.length})` : ''}
            </button>
          );
        })}
      </div>

      {tab === 'general' && (
        <>
          <div className="dashboard-cols" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
            <section className="card card-pad settings-section">
              <div className="panel-title"><h2><SettingsIcon size={16} />Studio preferences</h2></div>
              <div className="field">
                <label className="label" htmlFor="st-owner">Your name</label>
                <input id="st-owner" className="input" value={form.owner_name || ''} onChange={(e) => set('owner_name', e.target.value)} maxLength={60} placeholder="e.g. Alex" />
                <div className="field-hint">Used in the welcome greeting on the Dashboard. Stored on this computer.</div>
              </div>
              <div className="field">
                <label className="label" htmlFor="st-name">Studio name</label>
                <input id="st-name" className="input" value={form.studio_name || ''} onChange={(e) => set('studio_name', e.target.value)} maxLength={60} placeholder="My Studio" />
                <div className="field-hint">Shown in the sidebar, Dashboard, Guides and About. Leave empty for My Studio.</div>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="st-aspect">Default aspect ratio</label>
                  <select id="st-aspect" className="select" value={form.default_aspect || '16:9'} onChange={(e) => set('default_aspect', e.target.value)}>
                    {ASPECTS.map((a) => <option key={a} value={a}>{a} {a === '16:9' ? '(landscape)' : a === '9:16' ? '(vertical)' : '(square)'}</option>)}
                  </select>
                  <div className="field-hint">A studio preference saved with the workspace. Each studio keeps its own aspect controls.</div>
                </div>
                <div className="field">
                  <label className="label" htmlFor="st-quality">Default export quality</label>
                  <select id="st-quality" className="select" value={form.default_quality || 'balanced'} onChange={(e) => set('default_quality', e.target.value)}>
                    {QUALITIES.map((q) => <option key={q.v} value={q.v}>{q.l}</option>)}
                  </select>
                  <div className="field-hint">A studio preference. Export dialogs still show exact CRF and bitrate settings.</div>
                </div>
              </div>
              <div className="field">
                <label className="label" htmlFor="st-blender">Blender executable path</label>
                <input id="st-blender" className="input" value={form.blender_path || ''} onChange={(e) => set('blender_path', e.target.value)} placeholder="e.g. C:/Program Files/Blender Foundation/Blender 4.2/blender.exe" />
                <div className="field-hint">Optional. When set, MODUS checks that Blender runs and reports its version. Blender is not installed automatically.</div>
              </div>
              <div className="field">
                <span className="label">FFmpeg (detected)</span>
                <div className="sys-row">
                  <div className="row gap-8 wrap">
                    <Badge tone={sys?.tools?.ffmpeg ? 'green' : 'red'} dot>{sys?.tools?.ffmpeg ? 'Available' : 'Missing'}</Badge>
                    <span className="mono-small" style={{ wordBreak: 'break-all' }}>{sys?.tools?.ffmpeg || 'ffmpeg was not found on PATH'}</span>
                  </div>
                  <div className="fs-11 dim mt-4">FFmpeg and FFprobe handle video, audio, GIF, captions and conversion. You can point to another binary with the FFMPEG_PATH environment variable.</div>
                </div>
              </div>
              <div className="row gap-8">
                <button className="btn btn-primary" onClick={save} disabled={saving || !dirty}>{saving ? <Spinner size={15} /> : <Save size={15} />}Save changes</button>
                <button className="btn" onClick={() => setForm(saved)} disabled={!dirty}>Discard</button>
              </div>
            </section>

            <div className="col gap-16" style={{ minWidth: 0 }}>
              <section className="card card-pad">
                <div className="panel-title"><h2><Cpu size={16} />This computer</h2><button className="btn btn-ghost btn-sm" onClick={() => checkConnectors()} disabled={checking}>{checking ? <Spinner size={13} /> : <RefreshCw size={13} />}Re-check</button></div>
                <div className="col gap-6">
                  <div className="kv"><span>Graphics</span><span>{gpu ? `${gpu.name} · ${gpu.memoryTotalMb} MB` : 'No NVIDIA GPU detected'}</span></div>
                  <div className="kv"><span>Processor</span><span>{sys?.cpu ? `${sys.cpu.cores} threads` : '—'}</span></div>
                  <div className="kv"><span>Memory</span><span>{sys?.memory ? `${formatBytes(sys.memory.used)} / ${formatBytes(sys.memory.total)}` : '—'}</span></div>
                  <div className="kv"><span>Disk</span><span>{sys?.disk ? `${formatBytes(sys.disk.free)} free of ${formatBytes(sys.disk.total)}` : '—'}</span></div>
                  <div className="kv"><span>Library storage</span><span>{formatBytes(storageBytes)}</span></div>
                  <div className="kv"><span>Blender</span><span>{blender.available ? (blender.version || 'Available') : 'Not configured'}</span></div>
                </div>
                {!gpu && <div className="mt-12"><InfoNote tone="amber" icon={<AlertTriangle size={15} />}>No NVIDIA GPU metrics were found. Local engines use CPU mode. Heavy diffusion models will be very slow or will not fit.</InfoNote></div>}
              </section>
              <InfoNote tone="blue" icon={<ShieldCheck size={15} />}>
                MODUS is local-first. The browser talks only to this MODUS server. External endpoints run only when you configure them here and choose them in a studio.
              </InfoNote>
            </div>
          </div>
        </>
      )}

      {tab === 'devices' && (
        <>
          <InfoNote tone="blue" icon={<HardDrive size={15} />}>
            The export folder is saved with this workspace on the server. Microphone, camera and audio output choices are saved in this browser on this computer only.
          </InfoNote>

          <section className="card card-pad settings-section">
            <div className="panel-title"><h2><FolderOpen size={16} />Export location</h2></div>
            <div className="field">
              <label className="label" htmlFor="st-export">Default export folder</label>
              <input id="st-export" className="input" value={form.export_path || ''} onChange={(e) => set('export_path', e.target.value)} placeholder="e.g. D:/MODUS Exports" />
              <div className="field-hint">Full path to a folder on the computer that runs MODUS. MODUS creates the folder when you save if it does not exist. Each Video Studio Pro render is copied there after encoding and also stays in the Media tab. Leave empty to keep exports in MODUS only. Other studios do not copy files to this folder automatically.</div>
            </div>
            <div className="row gap-8">
              <button className="btn btn-primary" onClick={save} disabled={saving || !dirty}>{saving ? <Spinner size={15} /> : <Save size={15} />}Save changes</button>
              <button className="btn" onClick={() => setForm(saved)} disabled={!dirty}>Discard</button>
            </div>
          </section>

          <section className="card card-pad settings-section">
            <div className="panel-title">
              <h2><Mic size={16} />Default microphone, camera and audio output</h2>
              <div className="row gap-6">
                <button className="btn btn-sm" onClick={allowDevices} disabled={granting}>{granting ? <Spinner size={13} /> : <ShieldCheck size={13} />}Allow device access</button>
                <button className="btn btn-sm" onClick={() => refreshDevices(true)} disabled={refreshingDevices}>{refreshingDevices ? <Spinner size={13} /> : <RefreshCw size={13} />}Refresh</button>
              </div>
            </div>
            <div className="form-grid">
              <div className="field">
                <label className="label" htmlFor="dev-mic"><span className="device-cap"><Mic size={12} />Microphone</span></label>
                <select id="dev-mic" className="select" value={prefs.micId} onChange={(e) => changeDevice('micId', e.target.value)}>
                  <option value="">System default</option>
                  {deviceLists.mics.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
                  {prefs.micId && !deviceLists.mics.some((d) => d.id === prefs.micId) && <option value={prefs.micId}>Saved microphone (not listed)</option>}
                </select>
                <div className="field-hint">Used for new recordings and voiceovers in Audio Editor, Audio Suite voiceover, MODUS Broadcast Studio and voice capture. If the saved device is not connected, the system default is used.</div>
              </div>
              <div className="field">
                <label className="label" htmlFor="dev-cam"><span className="device-cap"><Camera size={12} />Camera</span></label>
                <select id="dev-cam" className="select" value={prefs.cameraId} onChange={(e) => changeDevice('cameraId', e.target.value)}>
                  <option value="">System default</option>
                  {deviceLists.cameras.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
                  {prefs.cameraId && !deviceLists.cameras.some((d) => d.id === prefs.cameraId) && <option value={prefs.cameraId}>Saved camera (not listed)</option>}
                </select>
                <div className="field-hint">Used for camera preview in Character Lab and MODUS Broadcast Studio webcam sources unless a studio device is selected there.</div>
              </div>
              <div className="field">
                <label className="label" htmlFor="dev-out"><span className="device-cap"><Volume2 size={12} />Audio output</span></label>
                <select id="dev-out" className="select" value={prefs.speakerId} onChange={(e) => changeDevice('speakerId', e.target.value)}>
                  <option value="">System default</option>
                  {deviceLists.speakers.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
                  {prefs.speakerId && !deviceLists.speakers.some((d) => d.id === prefs.speakerId) && <option value={prefs.speakerId}>Saved audio output (not listed)</option>}
                </select>
                <div className="field-hint">Used for MODUS Broadcast Studio monitor playback. Other studios and the Media player use the system output.</div>
              </div>
            </div>
            {deviceLists.unsupported && (
              <div className="mt-12"><InfoNote tone="amber" icon={<AlertTriangle size={15} />}>This browser does not list media devices. Capture uses the system defaults.</InfoNote></div>
            )}
            {deviceMsg && <div className="device-note" style={{ marginTop: 10 }}>{deviceMsg}</div>}
            <div className="device-row" style={{ marginTop: 12 }}>
              <button className="btn" onClick={runSpeakerTest} disabled={testingOut}>{testingOut ? <Spinner size={14} /> : <Volume2 size={14} />}Test audio output</button>
              <span className="device-note">Plays a short tone. Choosing an audio output needs browser support (Chrome or Edge). Other browsers play on the system output. Device names appear after you allow access, and choices are saved for this browser.</span>
            </div>
          </section>
        </>
      )}

      {tab === 'appearance' && (
        <>
          <InfoNote tone="blue" icon={<Palette size={15} />}>
            Layout, look and style options are saved in this browser only. They do not change project files or other computers. Pop-out windows open a studio in its own browser window so you can work in two windows at the same time.
          </InfoNote>
          <section className="card card-pad appearance-settings">
            <AppearanceControls />
          </section>
        </>
      )}

      {tab === 'connectors' && (
        <>
          <div className="row gap-8 wrap">
            <button className="btn" onClick={() => checkConnectors()} disabled={checking}>{checking ? <Spinner size={15} /> : <RefreshCw size={15} />}{checking ? 'Checking…' : 'Test connections'}</button>
            <span className="fs-12 dim">Status is checked live from this computer. Save changes before testing new URLs.</span>
          </div>

          <section className="card card-pad settings-section">
            <div className="panel-title">
              <h2><Boxes size={16} />ComfyUI — diffusion image generation</h2>
              {statusBadge({ ok: Boolean(comfy.reachable), configured: Boolean(comfy.url || form.comfyui_url) })}
            </div>
            <InfoNote tone="neutral">
              Connect a running ComfyUI instance to generate images with Stable Diffusion, SDXL or compatible FLUX workflows. ComfyUI is a separate free open-source app that runs on this computer or your own server. It is not installed by MODUS.
            </InfoNote>
            <div className="form-grid">
              <div className="field">
                <label className="label" htmlFor="c-url">ComfyUI URL</label>
                <input id="c-url" className="input" value={form.comfyui_url || ''} onChange={(e) => set('comfyui_url', e.target.value)} placeholder="http://127.0.0.1:8188" />
                <div className="field-hint">Local default: http://127.0.0.1:8188. Prompts and reference images go to this URL when you pick the ComfyUI engine.</div>
              </div>
              <div className="field">
                <label className="label" htmlFor="c-ckpt">Checkpoint</label>
                {checkpoints.length > 0 ? (
                  <select id="c-ckpt" className="select" value={form.comfyui_checkpoint || ''} onChange={(e) => set('comfyui_checkpoint', e.target.value)}>
                    <option value="">First available checkpoint (auto)</option>
                    {checkpoints.map((c) => <option key={c} value={c}>{c}</option>)}
                    {form.comfyui_checkpoint && !checkpoints.includes(form.comfyui_checkpoint) && <option value={form.comfyui_checkpoint}>{form.comfyui_checkpoint} (not reported)</option>}
                  </select>
                ) : (
                  <input id="c-ckpt" className="input" value={form.comfyui_checkpoint || ''} onChange={(e) => set('comfyui_checkpoint', e.target.value)} placeholder="e.g. sd_xl_base_1.0.safetensors" />
                )}
                <div className="field-hint">{checkpoints.length > 0 ? `${checkpoints.length} checkpoint(s) reported by ComfyUI.` : 'Connect ComfyUI to list its checkpoints. Leave empty to use the first available.'}</div>
              </div>
            </div>
            {comfy.reachable && (
              <div className="info-note info-green"><span className="info-icon"><CheckCircle2 size={15} /></span><div>ComfyUI is reachable at {comfy.url}. {checkpoints.length ? `Available checkpoints: ${checkpoints.join(', ')}` : 'No checkpoints were reported yet.'}</div></div>
            )}
            {!comfy.reachable && comfy.url && (
              <div className="info-note info-amber"><span className="info-icon"><AlertTriangle size={15} /></span><div>ComfyUI is not reachable at {comfy.url}{comfy.error ? ` (${comfy.error})` : ''}. Start ComfyUI, or check the URL. The local procedural engine keeps working without it.</div></div>
            )}
            <div className="row gap-8">
              <button className="btn btn-primary" onClick={save} disabled={saving || !dirty}><Save size={15} />Save connectors</button>
              <a className="btn" href="https://www.comfy.org/download" target="_blank" rel="noreferrer"><ExternalLink size={14} />ComfyUI download</a>
            </div>
          </section>

          <section className="card card-pad settings-section">
            <div className="panel-title">
              <h2><BrainCircuit size={16} />Local LLM — plan wording & translation</h2>
              {statusBadge({ ok: Boolean(llm.reachable), configured: Boolean(llm.configured || form.llm_url) })}
            </div>
            <InfoNote tone="neutral">
              Optional. Any OpenAI-compatible chat server works, for example Ollama (http://127.0.0.1:11434/v1), llama.cpp server or LM Studio. Creative Core works without it using the built-in rules planner. Translation also needs this endpoint.
            </InfoNote>
            <div className="form-grid">
              <div className="field">
                <label className="label" htmlFor="l-url">Endpoint URL</label>
                <input id="l-url" className="input" value={form.llm_url || ''} onChange={(e) => set('llm_url', e.target.value)} placeholder="http://127.0.0.1:11434/v1" />
                <div className="field-hint">MODUS calls /v1/chat/completions and /v1/models on this URL. Prompts go to the endpoint you enter.</div>
              </div>
              <div className="field">
                <label className="label" htmlFor="l-model">Model name</label>
                <input id="l-model" className="input" value={form.llm_model || ''} onChange={(e) => set('llm_model', e.target.value)} placeholder="e.g. llama3.1:8b or qwen2.5:7b" />
                <div className="field-hint">Use the exact model tag your server reports. No model is installed by MODUS.</div>
              </div>
            </div>
            {llm.reachable && <div className="info-note info-green"><span className="info-icon"><CheckCircle2 size={15} /></span><div>LLM endpoint is reachable at {llm.url} with model “{llm.model}”.</div></div>}
            {!llm.reachable && llm.configured && <div className="info-note info-amber"><span className="info-icon"><AlertTriangle size={15} /></span><div>LLM endpoint is configured but not reachable at {llm.url}{llm.error ? ` (${llm.error})` : ''}.</div></div>}
            {llm.reachable && form.llm_model !== saved.llm_model && <div className="info-note info-blue"><span className="info-icon"><Info size={15} /></span><div>You changed the URL or model name. Save, then test again to verify the new model exists.</div></div>}
            <div className="row gap-8">
              <button className="btn btn-primary" onClick={save} disabled={saving || !dirty}><Save size={15} />Save connectors</button>
            </div>
          </section>

          <section className="card card-pad settings-section">
            <div className="panel-title">
              <h2><Mic size={16} />Whisper — speech-to-text and captions</h2>
              {statusBadge({ ok: Boolean(whisper.reachable), configured: Boolean(whisper.configured || form.whisper_url) })}
            </div>
            <InfoNote tone="neutral">
              Optional. Connect a local OpenAI-compatible Whisper server (for example faster-whisper-server, whisper.cpp server or Speaches) for automatic transcription in Caption Studio. Without it you can still import SRT/VTT files and edit or burn captions.
            </InfoNote>
            <div className="form-grid">
              <div className="field">
                <label className="label" htmlFor="w-url">Whisper server URL</label>
                <input id="w-url" className="input" value={form.whisper_url || ''} onChange={(e) => set('whisper_url', e.target.value)} placeholder="http://127.0.0.1:8000" />
                <div className="field-hint">MODUS sends the selected audio or video file to {"<url>"}/audio/transcriptions.</div>
              </div>
              <div className="field">
                <label className="label" htmlFor="w-model">Model name</label>
                <input id="w-model" className="input" value={form.whisper_model || ''} onChange={(e) => set('whisper_model', e.target.value)} placeholder="whisper-1 or large-v3" />
                <div className="field-hint">The model identifier your server accepts.</div>
              </div>
            </div>
            {whisper.reachable && <div className="info-note info-green"><span className="info-icon"><CheckCircle2 size={15} /></span><div>Whisper endpoint answered at {whisper.url}.</div></div>}
            {!whisper.reachable && whisper.configured && <div className="info-note info-amber"><span className="info-icon"><AlertTriangle size={15} /></span><div>Whisper endpoint is configured but not reachable at {whisper.url}{whisper.error ? ` (${whisper.error})` : ''}.</div></div>}
            <div className="row gap-8">
              <button className="btn btn-primary" onClick={save} disabled={saving || !dirty}><Save size={15} />Save connectors</button>
            </div>
          </section>

          {ai?.privacy && <InfoNote tone="blue" icon={<ShieldCheck size={15} />}>{ai.privacy}</InfoNote>}
        </>
      )}

      {tab === 'credentials' && (
        <>
          <InfoNote tone="blue" icon={<KeyRound size={15} />}>
            Integration credentials are read from server environment variables only. They never reach the browser. Set them in the <code className="mono">.env</code> file in the MODUS folder (or your system environment), then restart MODUS. Values are shown here as present or missing, never in full.
          </InfoNote>
          <section className="card card-pad settings-section">
            <div className="panel-title"><h2><FileKey size={16} />Server credentials</h2><Badge tone={envPresent ? 'green' : 'neutral'}>{envPresent} of {env.length} present</Badge></div>
            <div className="col gap-8">
              {env.map((e) => (
                <div key={e.key} className="env-row">
                  <span className="grow"><span className="env-key">{e.key}</span><div className="fs-11 dim mt-4" style={{ lineHeight: 1.5 }}>{ENV_HELP[e.key] || 'Server environment variable.'}</div></span>
                  {e.present ? <Badge tone="green" dot>Present</Badge> : <Badge tone="neutral">Not set</Badge>}
                </div>
              ))}
            </div>
            <div className="divider" />
            <div className="fs-12 muted" style={{ lineHeight: 1.6 }}>
              Step-by-step platform setup (OAuth apps, redirect URIs, scopes and limits) is in the <Link to="/guides#platforms" className="accent">How-to guides → Platform connections</Link>. Connection status, Connect buttons and setup links are on the <Link to="/social" className="accent">Social Publisher</Link> page. Model licenses are in the <Link to="/models" className="accent">Model Manager</Link>.
            </div>
          </section>
        </>
      )}

      {tab === 'backups' && (
        <>
          <InfoNote tone="amber" icon={<AlertTriangle size={15} />}>
            A backup contains a full snapshot of the workspace database (users, projects, assets, chats, posts, workflows) plus all uploaded files and thumbnails. Backups are stored in the MODUS data folder. Restoring replaces the current workspace. MODUS creates a safety backup first.
          </InfoNote>
          <section className="card card-pad settings-section">
            <div className="panel-title"><h2><Archive size={16} />Create a backup</h2><button className="btn btn-ghost btn-sm" onClick={loadBackups} disabled={backupsLoading}>{backupsLoading ? <Spinner size={13} /> : <RefreshCw size={13} />}Refresh</button></div>
            <div className="form-row">
              <div className="field grow" style={{ minWidth: 220 }}>
                <label className="label" htmlFor="bk-note">Backup label (optional)</label>
                <input id="bk-note" className="input" value={backupNote} onChange={(e) => setBackupNote(e.target.value)} placeholder="e.g. Before music video render" maxLength={160} />
              </div>
              <button className="btn btn-primary" onClick={createBackup} disabled={backupBusy}>{backupBusy ? <Spinner size={15} /> : <Plus size={15} />}{backupBusy ? 'Creating backup…' : 'Create backup now'}</button>
            </div>
          </section>

          <section className="card card-pad settings-section">
            <div className="panel-title"><h2><Database size={16} />Saved backups</h2><span className="mono-small">{backups.length} snapshot{backups.length === 1 ? '' : 's'}</span></div>
            {backupsLoading && !backups.length ? (
              <div className="loading-block"><Spinner size={18} /><span>Loading backups…</span></div>
            ) : !backups.length ? (
              <EmptyState icon={<Archive size={22} />} title="No backups yet" text="Create your first backup to protect projects, assets and settings." action={<button className="btn btn-primary btn-sm" onClick={createBackup} disabled={backupBusy}><Plus size={14} />Create backup now</button>} />
            ) : (
              <div className="col gap-10">
                {backups.map((b) => (
                  <div key={b.id} className="backup-row">
                    <div className="backup-main">
                      <div className="row gap-8 wrap">
                        <span className="backup-title">{b.label || b.note || b.id}</span>
                      </div>
                      <div className="backup-meta">
                        {formatDate(b.createdAt)} · {timeAgo(b.createdAt)} · {formatBytes(b.sizeBytes || 0)}
                        {b.counts && <> · {b.counts.projects ?? '?'} projects · {b.counts.assets ?? '?'} assets</>}
                      </div>
                      <div className="backup-meta mono" style={{ fontSize: 10 }}>{b.id}</div>
                      {Array.isArray(b.includes) && <div className="backup-meta">{b.includes.join(' · ')}</div>}
                    </div>
                    <div className="row gap-6">
                      <button className="btn btn-sm" onClick={() => restoreBackup(b)} disabled={restoringId === b.id || deletingId === b.id || Boolean(restoringId)}>
                        {restoringId === b.id ? <Spinner size={13} /> : <RotateCcw size={13} />}{restoringId === b.id ? 'Restoring…' : 'Restore'}
                      </button>
                      <button className="btn btn-sm btn-danger" onClick={() => deleteBackup(b)} disabled={deletingId === b.id || Boolean(restoringId)} title="Delete backup">
                        {deletingId === b.id ? <Spinner size={13} /> : <Trash2 size={13} />}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {tab === 'about' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.1fr) minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
          <section className="card card-pad settings-section">
            <div className="eyebrow">{studioName || form.studio_name || 'My Studio'}</div>
            <h2 style={{ fontSize: 26, letterSpacing: '-0.04em', marginTop: 6 }}>MODUS<span className="accent">.</span></h2>
            <div className="fs-12 muted" style={{ letterSpacing: '0.12em', fontFamily: 'var(--font-mono)', marginTop: 4 }}>CREATE WITHOUT LIMITS.</div>
            <p className="fs-13 mt-12" style={{ color: 'var(--text-2)', lineHeight: 1.6 }}>
              One private, local-first production environment for image, design, photo, video, music videos, music, audio, captions, clipping, GIF, conversion, 3D and animation, workflows, models and publishing.
            </p>
            <div className="about-meaning">
              <div className="about-meaning-label">WHAT MODUS MEANS</div>
              <div className="about-acronym">
                {[['M', 'Modular'], ['O', 'Operations'], ['D', 'Design'], ['U', 'Utility'], ['S', 'System']].map(([letter, word]) => (
                  <div className="about-letter" key={letter}>
                    <strong>{letter}</strong>
                    <span>{word}</span>
                  </div>
                ))}
              </div>
              <div className="about-meaning-text">MODUS means Modular, Operations, Design, Utility, System.</div>
            </div>
            <div className="divider" />
            <div className="col gap-6">
              <div className="kv"><span>Version</span><span className="mono-small">v{version}</span></div>
              <div className="kv"><span>Mode</span><span>Local studio · no sign-in</span></div>
              <div className="kv"><span>Data folder</span><span className="mono-small" style={{ wordBreak: 'break-all' }}>{dataDir || '—'}</span></div>
              <div className="kv"><span>Server address</span><span className="mono-small">{typeof window !== 'undefined' ? window.location.origin : '—'}</span></div>
              <div className="kv"><span>Database</span><span className="mono-small">SQLite (bun:sqlite) · data/modus.db</span></div>
              <div className="kv"><span>Media engines</span><span className="mono-small">Sharp · FFmpeg · FFprobe · procedural engine</span></div>
              <div className="kv"><span>Library storage</span><span>{formatBytes(storageBytes)}</span></div>
            </div>
          </section>
          <div className="col gap-16" style={{ minWidth: 0 }}>
            <section className="card card-pad settings-section">
              <div className="panel-title"><h2><Info size={16} />What runs on this computer</h2></div>
              <div className="col gap-8 fs-12" style={{ color: 'var(--text-2)', lineHeight: 1.55 }}>
                <div><Badge tone="green">Working</Badge> <span style={{ marginLeft: 6 }}>Procedural art and motion engine, Sharp image tools, FFmpeg audio/video/GIF/captions, DAW and algorithmic composer, timeline editor, music video assembler, workflow runner, 3D scene builder with GLB export, template design and photo layers.</span></div>
                <div><Badge tone="amber">Needs setup</Badge> <span style={{ marginLeft: 6 }}>ComfyUI (Stable Diffusion / FLUX), local LLM (plan wording, AI edit commands, translation), Whisper (transcription and auto captions), Blender path.</span></div>
                <div><Badge tone="green">Needs platform connection</Badge> <span style={{ marginLeft: 6 }}>YouTube, TikTok, Instagram Reels and Facebook Reels publish through official OAuth APIs after you add app credentials on the server and connect the account in Social Publisher. Twitch connects for clip import.</span></div>
                <div><Badge tone="neutral">Export kit only</Badge> <span style={{ marginLeft: 6 }}>Twitch has no direct video publishing API. Export kits prepare files and post text for manual uploads and never claim a real upload happened.</span></div>
              </div>
            </section>
            <InfoNote tone="blue" icon={<Info size={15} />}>
              Model licenses are summarized for guidance in Model Manager. Always open the license link and confirm the terms before commercial use. No AI model weights are bundled with MODUS.
            </InfoNote>
          </div>
        </div>
      )}
    </div>
  );
}
