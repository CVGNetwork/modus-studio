import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Share2, Plus, RefreshCw, Send, Clock, Copy, Trash2, Pencil, ExternalLink, Info, AlertTriangle, CheckCircle2, Film,
  Image as ImageIcon, X, Download, ShieldCheck, Link2, FolderOpen, Plug, Unplug, Play, BookOpen, Upload,
} from 'lucide-react';
import { PageHeader, Badge, Spinner, InfoNote, EmptyState, Modal, Tabs, AssetPicker, cx } from '../components/ui';
import { api, downloadText, formatDate, timeAgo } from '../lib/api';
import { useAuth, useToast, useWorkspace } from '../lib/store';
import type { Asset, Post } from '../lib/types';
import RecordingImports from '../components/RecordingImports';
import '../styles/automation.css';

type Platform = {
  id: string; name: string; color: string; configured: boolean; connected: boolean; canPublish: boolean; canImport: boolean;
  mode: 'publish' | 'export_only'; requiredEnv: string[]; missingEnv: string[]; note: string; setupUrl: string; capabilities: string[];
  oauthReady: boolean; limitations?: string[]; accountName?: string | null; accountId?: string | null; connectedAt?: string | null; legacy?: boolean;
};
type SocialStatus = { platforms: Platform[]; privacyNote: string; graphVersion: string };

type PickRef = { id: string; name: string; thumbUrl?: string };

type FormState = {
  title: string;
  description: string;
  hashtags: string;
  platforms: string[];
  asset: PickRef | null;
  thumb: PickRef | null;
  scheduledAt: string;
};

type PlatformResult = { id?: string; url?: string; title?: string; status?: string; privacy?: string; privacyStatus?: string };
type TwitchClip = { id: string; title: string; url: string; thumbnailUrl: string; viewCount: number; duration: number; createdAt: string; creatorName: string };

const EMPTY_FORM: FormState = { title: '', description: '', hashtags: '', platforms: [], asset: null, thumb: null, scheduledAt: '' };

const PLATFORM_LIMITS: Record<string, string[]> = {
  youtube: ['Title up to 100 characters', 'Description up to 5000 characters', 'Video: MP4, MOV or WebM', 'Privacy from YOUTUBE_PRIVACY_STATUS (default private)'],
  twitch: ['No direct video publishing', 'Twitch clips can be imported into the library', 'Use the Export Kit for manual uploads'],
  tiktok: ['Caption up to 2200 characters', 'Video: MP4, MOV or WebM, 9:16 recommended', 'File up to 4 GB; length limited by the creator account'],
  instagram: ['Caption up to 2200 characters', 'Reels: 9:16, 3 seconds to 15 minutes, 300 MB max', '100 API posts per 24 hours'],
  facebook: ['Facebook Pages only', 'Reels: 3 to 90 seconds, 9:16 recommended', '30 API posts per 24 hours'],
};

function parseHashtags(input: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input.split(/[\s,]+/)) {
    const t = raw.trim().replace(/^#+/, '');
    if (!t) continue;
    const tag = `#${t}`;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 30) break;
  }
  return out;
}

function toLocalInput(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function statusTone(s: string): 'green' | 'amber' | 'red' | 'blue' | 'neutral' {
  if (s === 'published') return 'green';
  if (s === 'scheduled') return 'blue';
  if (s === 'failed') return 'red';
  return 'neutral';
}

function safeFileSlug(s: string): string {
  return (s || 'post').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 44) || 'post';
}

function platformBadge(pl: Platform): { tone: 'green' | 'blue' | 'neutral' | 'amber' | 'purple'; label: string } {
  if (pl.connected && pl.mode === 'publish') return { tone: 'green', label: 'Connected' };
  if (pl.connected && pl.canImport) return { tone: 'blue', label: 'Connected · import' };
  if (pl.mode === 'export_only') return { tone: 'purple', label: pl.configured ? 'Not connected' : 'Export kit only' };
  if (!pl.configured) return { tone: 'neutral', label: 'Needs server credentials' };
  return { tone: 'neutral', label: 'Not connected' };
}

function resultLabel(id: string, r: PlatformResult | undefined): string {
  if (!r) return 'Not sent';
  if (id === 'tiktok') return r.status === 'PUBLISH_COMPLETE' ? 'Published' : `Sent to TikTok (${String(r.status || 'processing').replace(/_/g, ' ').toLowerCase()})`;
  if (id === 'youtube' && r.privacyStatus) return `Published (${r.privacyStatus})`;
  return 'Published';
}

export default function Social() {
  const { canWrite, user } = useAuth();
  const isAdmin = Boolean(user && ['owner', 'admin'].includes(user.role));
  const toast = useToast();
  const { activeProjectId } = useWorkspace();
  const [searchParams, setSearchParams] = useSearchParams();

  const [status, setStatus] = useState<SocialStatus | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [tab, setTab] = useState<'all' | 'draft' | 'scheduled' | 'published' | 'failed'>('all');

  const [composerOpen, setComposerOpen] = useState(false);
  const [editing, setEditing] = useState<Post | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [picker, setPicker] = useState<'asset' | 'thumb' | null>(null);

  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [postErrors, setPostErrors] = useState<Record<string, string>>({});
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [connectBusy, setConnectBusy] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; message: string }>>({});

  const [clips, setClips] = useState<TwitchClip[]>([]);
  const [clipsLoading, setClipsLoading] = useState(false);
  const [clipsError, setClipsError] = useState('');
  const [importingId, setImportingId] = useState<string | null>(null);
  const [imported, setImported] = useState<Record<string, Asset>>({});

  const handledParam = useRef(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const [st, ps] = await Promise.all([api('/api/social/status') as Promise<SocialStatus>, api('/api/posts') as Promise<{ posts: Post[] }>]);
      setStatus(st);
      setPosts(ps.posts || []);
      setLoadError('');
    } catch (e: any) {
      setLoadError(e?.message || 'Could not load social publishing data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const platforms = status?.platforms || [];
  const platformById = useMemo(() => Object.fromEntries(platforms.map((p) => [p.id, p])) as Record<string, Platform>, [platforms]);
  const twitch = platformById.twitch;

  const loadTwitchClips = useCallback(async () => {
    setClipsLoading(true);
    setClipsError('');
    try {
      const d = await api('/api/social/twitch/clips');
      setClips(Array.isArray(d.clips) ? d.clips : []);
    } catch (e: any) {
      setClipsError(e?.message || 'Could not load Twitch clips.');
      setClips([]);
    } finally {
      setClipsLoading(false);
    }
  }, []);

  // Handle the redirect back from a platform OAuth flow.
  useEffect(() => {
    if (handledParam.current || !status) return;
    const connected = searchParams.get('connected');
    const error = searchParams.get('error');
    const message = searchParams.get('message');
    if (!connected && !error) return;
    handledParam.current = true;
    if (connected) {
      const name = platformById[connected]?.name || connected;
      toast.success(`${name} connected.`);
      load(true);
      if (twitch?.connected) loadTwitchClips();
    }
    if (error) {
      const name = platformById[error]?.name || error;
      toast.error(message ? `${name}: ${message}` : `${name} connection failed.`);
    }
    const next = new URLSearchParams(searchParams);
    next.delete('connected'); next.delete('error'); next.delete('message');
    setSearchParams(next, { replace: true });
  }, [searchParams, status, platformById, twitch, load, loadTwitchClips, setSearchParams, toast]);

  useEffect(() => {
    if (twitch?.connected && user && canWrite) loadTwitchClips();
    // Load once when Twitch becomes connected.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [twitch?.connected]);

  const counts = useMemo(() => ({
    all: posts.length,
    draft: posts.filter((p) => p.status === 'draft').length,
    scheduled: posts.filter((p) => p.status === 'scheduled').length,
    published: posts.filter((p) => p.status === 'published').length,
    failed: posts.filter((p) => p.status === 'failed').length,
  }), [posts]);

  const shownPosts = useMemo(() => (tab === 'all' ? posts : posts.filter((p) => p.status === tab)), [posts, tab]);

  const openNew = () => {
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    setEditing(null);
    setForm({ ...EMPTY_FORM, platforms: ['youtube'] });
    setFormError('');
    setComposerOpen(true);
  };

  const openEdit = (p: Post) => {
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    setEditing(p);
    setForm({
      title: p.title,
      description: p.description || '',
      hashtags: (p.hashtags || []).join(' '),
      platforms: [...(p.platforms || [])],
      asset: p.asset_id ? { id: p.asset_id, name: p.assetName || 'Attached video', thumbUrl: p.thumbUrl || undefined } : null,
      thumb: p.thumb_asset_id ? { id: p.thumb_asset_id, name: 'Thumbnail image', thumbUrl: p.thumbUrl || undefined } : null,
      scheduledAt: toLocalInput(p.scheduled_at),
    });
    setFormError('');
    setComposerOpen(true);
  };

  const openDuplicate = (p: Post) => {
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    setEditing(null);
    setForm({
      title: `${p.title} (copy)`.slice(0, 100),
      description: p.description || '',
      hashtags: (p.hashtags || []).join(' '),
      platforms: [...(p.platforms || [])],
      asset: p.asset_id ? { id: p.asset_id, name: p.assetName || 'Attached video', thumbUrl: p.thumbUrl || undefined } : null,
      thumb: p.thumb_asset_id ? { id: p.thumb_asset_id, name: 'Thumbnail image', thumbUrl: p.thumbUrl || undefined } : null,
      scheduledAt: '',
    });
    setFormError('');
    setComposerOpen(true);
  };

  const togglePlatform = (id: string) => {
    setForm((f) => ({ ...f, platforms: f.platforms.includes(id) ? f.platforms.filter((x) => x !== id) : [...f.platforms, id] }));
  };

  const parsedHashtags = useMemo(() => parseHashtags(form.hashtags), [form.hashtags]);
  const scheduledFuture = useMemo(() => {
    if (!form.scheduledAt) return false;
    const d = new Date(form.scheduledAt);
    return !Number.isNaN(d.getTime()) && d.getTime() > Date.now();
  }, [form.scheduledAt]);

  const savePost = async () => {
    if (!canWrite) { setFormError('Your account is read-only.'); return; }
    const title = form.title.trim();
    if (!title) { setFormError('Add a title for the post.'); return; }
    if (title.length > 100) { setFormError('Titles can have at most 100 characters.'); return; }
    if (!form.platforms.length) { setFormError('Choose at least one platform.'); return; }
    let scheduledIso: string | null = null;
    if (form.scheduledAt) {
      const d = new Date(form.scheduledAt);
      if (Number.isNaN(d.getTime())) { setFormError('Enter a valid schedule date and time.'); return; }
      scheduledIso = d.toISOString();
    }
    const payload = {
      title,
      description: form.description,
      hashtags: parsedHashtags,
      platforms: form.platforms,
      assetId: form.asset?.id || null,
      thumbAssetId: form.thumb?.id || null,
      scheduledAt: scheduledIso,
      status: scheduledFuture ? 'scheduled' : 'draft',
    };
    setSaving(true);
    setFormError('');
    try {
      if (editing) await api(`/api/posts/${editing.id}`, { method: 'PATCH', body: payload });
      else await api('/api/posts', { body: payload });
      toast.success(editing ? 'Post updated.' : scheduledFuture ? 'Post scheduled in the local queue.' : 'Draft saved.');
      setComposerOpen(false);
      setEditing(null);
      await load();
    } catch (e: any) {
      setFormError(e?.message || 'Could not save the post.');
    } finally {
      setSaving(false);
    }
  };

  const removePost = async (p: Post) => {
    if (!canWrite) return;
    if (!window.confirm(`Delete post "${p.title}"? This removes the draft or record. Published posts on external platforms are not affected.`)) return;
    setDeletingId(p.id);
    try {
      await api(`/api/posts/${p.id}`, { method: 'DELETE' });
      toast.success('Post deleted.');
      await load();
    } catch (e: any) {
      toast.error(e?.message || 'Could not delete the post.');
    } finally {
      setDeletingId(null);
    }
  };

  const publishNow = async (p: Post) => {
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    setPublishingId(p.id);
    setPostErrors((m) => { const c = { ...m }; delete c[p.id]; return c; });
    try {
      const { post } = await api(`/api/posts/${p.id}/publish`, { method: 'POST', body: {} });
      const results: Record<string, PlatformResult> = post?.result?.results || {};
      const errors: Record<string, string> = post?.result?.errors || {};
      if (post?.status === 'published') {
        const links = Object.entries(results).map(([, r]) => r?.url).filter(Boolean);
        toast.success(links.length ? `Published: ${links.join('  ')}` : 'Published through the official API.');
      } else {
        const okNames = Object.keys(results).map((id) => platformById[id]?.name || id);
        const failNames = Object.keys(errors).map((id) => platformById[id]?.name || id);
        const msg = `Published to ${okNames.join(', ') || 'none'}; failed on ${failNames.join(', ') || 'one or more platforms'}. ${post?.result?.lastError || ''}`.trim();
        setPostErrors((m) => ({ ...m, [p.id]: msg }));
        toast.error(msg);
      }
      await load();
    } catch (e: any) {
      const msg = e?.message || 'Publishing failed.';
      setPostErrors((m) => ({ ...m, [p.id]: msg }));
      toast.error(msg);
      await load();
    } finally {
      setPublishingId(null);
    }
  };

  const connect = async (pl: Platform) => {
    if (!isAdmin) { toast.error('Only the studio owner or an admin can connect platform accounts.'); return; }
    setConnectingId(pl.id);
    try {
      const data = await api(`/api/social/oauth/${pl.id}/start?origin=${encodeURIComponent(window.location.origin)}`);
      if (!data?.url) throw new Error('The server did not return a sign-in URL.');
      window.location.href = data.url;
    } catch (e: any) {
      toast.error(e?.message || `Could not start the ${pl.name} connection.`);
      setConnectingId(null);
    }
  };

  const disconnect = async (pl: Platform) => {
    if (!isAdmin) return;
    if (!window.confirm(`Disconnect ${pl.name}${pl.accountName ? ` (${pl.accountName})` : ''}?\n\nThe stored token is deleted from this computer. Existing published posts on the platform are not changed.`)) return;
    setBusyId(pl.id);
    try {
      await api(`/api/social/disconnect/${pl.id}`, { method: 'POST', body: {} });
      setTestResults((m) => { const c = { ...m }; delete c[pl.id]; return c; });
      if (pl.id === 'twitch') { setClips([]); setImported({}); }
      toast.success(`${pl.name} disconnected.`);
      await load(true);
    } catch (e: any) {
      toast.error(e?.message || `Could not disconnect ${pl.name}.`);
    } finally {
      setBusyId(null);
    }
  };

  const test = async (pl: Platform) => {
    if (!isAdmin) return;
    setBusyId(pl.id);
    try {
      const res = await api(`/api/social/test/${pl.id}`, { method: 'POST', body: {} });
      setTestResults((m) => ({ ...m, [pl.id]: { ok: Boolean(res.ok), message: res.message || (res.ok ? 'Connection works.' : 'Connection failed.') } }));
      if (res.ok) { toast.success(res.message || `${pl.name} connection works.`); await load(true); }
      else toast.error(res.message || `${pl.name} connection test failed.`);
    } catch (e: any) {
      const msg = e?.message || 'Connection test failed.';
      setTestResults((m) => ({ ...m, [pl.id]: { ok: false, message: msg } }));
      toast.error(msg);
    } finally {
      setBusyId(null);
    }
  };

  const importClip = async (clip: TwitchClip) => {
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    setImportingId(clip.id);
    try {
      const d = await api('/api/social/twitch/import', { method: 'POST', body: { clipId: clip.id, projectId: activeProjectId || undefined } });
      if (d?.asset) {
        setImported((m) => ({ ...m, [clip.id]: d.asset }));
        toast.success(`Imported "${clip.title}" into the library.`);
      } else {
        toast.error('The import finished without an asset.');
      }
    } catch (e: any) {
      toast.error(e?.message || 'Could not import the Twitch clip.');
    } finally {
      setImportingId(null);
    }
  };

  const buildExportKit = (p: Post): string => {
    const lines: string[] = [];
    const selected = platforms.filter((pl) => (p.platforms || []).includes(pl.id));
    const published = p.result?.results || {};
    lines.push(`MODUS EXPORT KIT — ${p.title}`);
    lines.push(`Generated: ${new Date().toLocaleString()}`);
    lines.push(`Status: ${p.status}${p.scheduled_at ? ` · scheduled for ${formatDate(p.scheduled_at)}` : ''}${p.published_at ? ` · published ${formatDate(p.published_at)}` : ''}`);
    lines.push('');
    lines.push('=== MEDIA ===');
    lines.push(`Video: ${p.assetName || 'No video attached'}`);
    if (p.asset_id) lines.push(`Download video: ${window.location.origin}/api/assets/${p.asset_id}/download`);
    if (p.thumb_asset_id) lines.push(`Download thumbnail: ${window.location.origin}/api/assets/${p.thumb_asset_id}/download`);
    lines.push('');
    lines.push('=== TITLE ===');
    lines.push(p.title);
    lines.push('');
    lines.push('=== DESCRIPTION / CAPTION ===');
    lines.push(p.description || '(empty)');
    lines.push('');
    lines.push('=== HASHTAGS ===');
    lines.push((p.hashtags || []).join(' ') || '(none)');
    lines.push('');
    lines.push('=== PLATFORM CHECKLIST ===');
    if (!selected.length) lines.push('(no platforms selected)');
    for (const pl of selected) {
      const done = published[pl.id];
      const state = done
        ? `uploaded via API${done.url ? ` — ${done.url}` : ''}`
        : pl.mode !== 'publish'
          ? 'manual upload only (direct publishing is not enabled for this platform)'
          : pl.canPublish
            ? 'direct publishing available — not uploaded yet'
            : !pl.configured
              ? `server credentials not configured (${pl.missingEnv.join(', ')}) — upload manually`
              : 'account not connected — upload manually';
      lines.push(`[${done ? 'x' : ' '}] ${pl.name} — ${state}`);
      for (const cap of pl.capabilities) lines.push(`      • ${cap}`);
      for (const lim of PLATFORM_LIMITS[pl.id] || []) lines.push(`      • ${lim}`);
      lines.push(`      Note: ${pl.note}`);
      lines.push(`      Setup guide: ${pl.setupUrl}`);
    }
    lines.push('');
    lines.push('Upload the video file in each platform’s official app or studio. Unless a post shows a real published result with a link, MODUS did not upload it for you.');
    return lines.join('\n');
  };

  const exportKit = (p: Post) => {
    downloadText(`${safeFileSlug(p.title)}-export-kit.txt`, buildExportKit(p), 'text/plain');
    toast.success('Export kit downloaded. Upload the media manually on each platform that is not published.');
  };

  const publishReadiness = (p: Post): { canDirect: boolean; reason: string } => {
    if (p.status === 'published') return { canDirect: false, reason: 'This post is already published.' };
    if (!p.asset_id) return { canDirect: false, reason: 'Attach a video asset before publishing.' };
    const selected = (p.platforms || []).map((id) => platformById[id]).filter(Boolean) as Platform[];
    if (!selected.length) return { canDirect: false, reason: 'Choose at least one platform.' };
    const exportOnly = selected.filter((pl) => pl.mode !== 'publish');
    if (exportOnly.length) return { canDirect: false, reason: `Direct publishing is not enabled for ${exportOnly.map((pl) => pl.name).join(', ')}. Use the Export Kit for those platforms, or remove them from this post.` };
    const noCreds = selected.filter((pl) => !pl.configured);
    if (noCreds.length) return { canDirect: false, reason: `Add the OAuth app credentials on the server first: ${noCreds.map((pl) => `${pl.name} (${pl.missingEnv.join(', ')})`).join('; ')}. Or export the kit and upload manually.` };
    const disconnected = selected.filter((pl) => !pl.canPublish);
    if (disconnected.length) return { canDirect: false, reason: `Connect the official account first: ${disconnected.map((pl) => pl.name).join(', ')}. Use the Connect button in Platform connections above.` };
    const results: Record<string, PlatformResult> = p.result?.results || {};
    const pending = selected.filter((pl) => !results[pl.id]);
    if (selected.length > pending.length && pending.length > 0) {
      return { canDirect: true, reason: `Ready to retry ${pending.map((pl) => pl.name).join(', ')}. Platforms that already succeeded are skipped.` };
    }
    return { canDirect: true, reason: 'Ready for direct upload through the official API.' };
  };

  const selectedInComposer = form.platforms.map((id) => platformById[id]).filter(Boolean) as Platform[];

  return (
    <div className="page sp-page">
      <PageHeader
        eyebrow="STUDIO · SOCIAL PUBLISHER"
        title="Social Publisher"
        icon={<Share2 size={20} />}
        subtitle="Connect real platform accounts, publish through official APIs, import stream recordings and Twitch clips, and keep export kits for manual uploads. MODUS never fakes a connection or a published post."
        actions={
          <>
            <Link to="/guides#platforms" className="btn"><BookOpen size={15} />Platform guides</Link>
            <button className="btn" onClick={() => load(true)} disabled={refreshing || loading}>{refreshing ? <Spinner size={14} /> : <RefreshCw size={14} />}Refresh</button>
            <button className="btn btn-primary" onClick={openNew} disabled={!canWrite} title={!canWrite ? 'Read-only account' : 'Create a post'}><Plus size={15} />New post</button>
          </>
        }
      />

      {loading ? (
        <div className="card"><div className="loading-block"><Spinner size={18} /><span>Checking platform connections and posts…</span></div></div>
      ) : loadError && !status ? (
        <InfoNote tone="red"><strong>Could not load the Social Publisher.</strong> {loadError} <button className="btn-link" onClick={() => load()}>Try again</button></InfoNote>
      ) : status ? (
        <>
          {/* ---------- Platform status ---------- */}
          <section className="col gap-10">
            <div className="section-title"><Link2 size={16} className="accent" />Platform connections</div>
            {!isAdmin && (
              <InfoNote tone="neutral" icon={<Info size={15} />}>Platform accounts are connected by the studio owner or an admin. You can still prepare posts and export kits.</InfoNote>
            )}
            <div className="sp-platforms">
              {platforms.map((pl) => {
                const badge = platformBadge(pl);
                const busy = busyId === pl.id || connectBusy === pl.id;
                const testInfo = testResults[pl.id];
                const callbackUrl = `${window.location.origin}/api/social/oauth/${pl.id}/callback`;
                return (
                  <article key={pl.id} className="sp-platform" style={{ ['--plat-color' as any]: pl.color }}>
                    <div className="sp-platform-top">
                      <span className="sp-platform-dot" />
                      <h3>{pl.name}</h3>
                      <Badge tone={badge.tone} dot>{badge.label}</Badge>
                    </div>
                    <div className="sp-platform-mode">
                      {pl.mode === 'publish' ? 'Direct publish via official API' : pl.id === 'twitch' ? 'Manual upload + Twitch clip import' : 'Manual upload — direct posting not enabled'}
                      {pl.connected && pl.accountName ? <span className="sp-platform-account"> · {pl.accountName}</span> : ''}
                    </div>
                    <p className="sp-platform-note">{pl.note}</p>
                    {pl.connected && pl.connectedAt && !pl.legacy && (
                      <div className="sp-platform-connected mono-small">
                        <ShieldCheck size={11} /> Connected {timeAgo(pl.connectedAt)}{pl.accountId ? ` · ID ${pl.accountId}` : ''}
                      </div>
                    )}
                    {pl.legacy && (
                      <div className="sp-platform-connected mono-small"><ShieldCheck size={11} /> Using YOUTUBE_REFRESH_TOKEN from the server environment.</div>
                    )}
                    {pl.limitations && pl.limitations.length > 0 && (
                      <ul className="sp-platform-limits">
                        {pl.limitations.map((l) => <li key={l}>{l}</li>)}
                      </ul>
                    )}
                    {pl.missingEnv.length > 0 && (
                      <div className="sp-env">
                        <span className="label">SERVER ENV VARS NEEDED</span>
                        <div className="sp-env-chips">{pl.missingEnv.map((k) => <span key={k} className="sp-env-chip mono">{k}</span>)}</div>
                      </div>
                    )}
                    {pl.configured && (
                      <details className="sp-oauth-details">
                        <summary>OAuth redirect URI for your app settings</summary>
                        <code className="sp-callback-url">{callbackUrl}</code>
                        <div className="field-hint">Register this exact URL in the {pl.name} developer app. It uses the same address you opened MODUS with ({window.location.origin}). Add the client ID/secret keys to <span className="mono">.env</span> and restart MODUS before connecting. {pl.id === 'tiktok' ? 'TikTok requires an HTTPS redirect URI, so use a public HTTPS URL in MODUS_PUBLIC_URL and open MODUS on that URL.' : ''}</div>
                      </details>
                    )}
                    <div className="sp-platform-caps">{pl.capabilities.map((c) => <span key={c} className="sp-cap">{c}</span>)}</div>
                    {testInfo && (
                      <div className={cx('sp-test-result', testInfo.ok ? 'ok' : 'fail')}>
                        {testInfo.ok ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                        <span>{testInfo.message}</span>
                      </div>
                    )}
                    <div className="sp-platform-actions">
                      {isAdmin && pl.configured && !pl.connected && (
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => connect(pl)} disabled={busy}>
                          {connectingId === pl.id ? <Spinner size={13} /> : <Plug size={13} />}Connect {pl.name}
                        </button>
                      )}
                      {isAdmin && pl.configured && pl.connected && pl.legacy && (
                        <button type="button" className="btn btn-sm btn-soft" onClick={() => connect(pl)} disabled={busy}>
                          {connectingId === pl.id ? <Spinner size={13} /> : <Plug size={13} />}Connect with OAuth instead
                        </button>
                      )}
                      {isAdmin && pl.connected && (
                        <button type="button" className="btn btn-sm" onClick={() => test(pl)} disabled={busy} title="Call the platform API to verify the stored token">
                          {busy && testResults[pl.id] === undefined ? <Spinner size={13} /> : <RefreshCw size={13} />}Test
                        </button>
                      )}
                      {isAdmin && pl.connected && !pl.legacy && (
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => disconnect(pl)} disabled={busy} title="Delete the stored token from this computer">
                          {busy ? <Spinner size={13} /> : <Unplug size={13} />}Disconnect
                        </button>
                      )}
                      {!pl.configured && (
                        <span className="field-hint">Add {pl.missingEnv.join(' and ')} to the server <span className="mono">.env</span>, restart MODUS, then connect here.</span>
                      )}
                    </div>
                    <a className="mm-link sp-platform-link" href={pl.setupUrl} target="_blank" rel="noreferrer noopener">Official setup guide <ExternalLink size={11} /></a>
                  </article>
                );
              })}
            </div>
            <InfoNote tone="neutral" icon={<ShieldCheck size={15} />}>{status.privacyNote}</InfoNote>
          </section>

          {/* ---------- Twitch clip import ---------- */}
          {twitch && (twitch.configured || twitch.connected) && (
            <section className="col gap-10">
              <div className="row between wrap gap-10">
                <div className="section-title"><Upload size={16} className="accent" />Twitch clip import</div>
                <div className="row gap-8 wrap">
                  {twitch.connected && (
                    <button type="button" className="btn btn-sm" onClick={loadTwitchClips} disabled={clipsLoading}>
                      {clipsLoading ? <Spinner size={13} /> : <RefreshCw size={13} />}Refresh clips
                    </button>
                  )}
                  <a className="btn btn-sm btn-ghost" href={twitch.setupUrl} target="_blank" rel="noreferrer noopener"><ExternalLink size={13} />Twitch API docs</a>
                </div>
              </div>
              <div className="card card-pad sp-twitch-panel">
                {!twitch.connected ? (
                  <div className="fs-12 muted lh-16">Connect Twitch above with an account that is the channel broadcaster or an editor for your channel. MODUS then lists recent clips and imports the MP4 files into your library for editing. Twitch has no general video publishing API, so posting stays manual via the Export Kit.</div>
                ) : clipsError ? (
                  <div className="inline-error"><AlertTriangle size={14} /><span>{clipsError}</span></div>
                ) : clipsLoading && !clips.length ? (
                  <div className="loading-block"><Spinner size={16} /><span>Reading clips from Twitch…</span></div>
                ) : !clips.length ? (
                  <div className="fs-12 muted lh-16">No clips were returned for {twitch.accountName || 'this channel'}{' '}. Create clips on Twitch first, or check the TWITCH_CHANNEL_LOGIN value on the server.</div>
                ) : (
                  <div className="sp-clip-grid">
                    {clips.map((c) => {
                      const asset = imported[c.id];
                      return (
                        <div key={c.id} className="sp-clip-card">
                          <div className="sp-clip-thumb">
                            {c.thumbnailUrl ? <img src={c.thumbnailUrl} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <Film size={22} />}
                            <span className="sp-clip-dur">{Math.round(c.duration)}s</span>
                          </div>
                          <div className="sp-clip-body">
                            <div className="sp-clip-title truncate" title={c.title}>{c.title}</div>
                            <div className="mono-small">{c.creatorName || 'Twitch'} · {c.viewCount.toLocaleString()} views · {c.createdAt ? timeAgo(c.createdAt) : ''}</div>
                            {asset ? (
                              <div className="sp-clip-imported">
                                <span><CheckCircle2 size={12} /> Imported</span>
                                <Link className="btn btn-sm btn-soft" to="/assets">Open library</Link>
                              </div>
                            ) : (
                              <div className="row gap-6 wrap">
                                <button type="button" className="btn btn-sm btn-primary" onClick={() => importClip(c)} disabled={!canWrite || importingId === c.id}>
                                  {importingId === c.id ? <Spinner size={13} /> : <Download size={13} />}{importingId === c.id ? 'Importing…' : 'Import clip'}
                                </button>
                                {c.url && <a className="btn btn-sm btn-ghost" href={c.url} target="_blank" rel="noreferrer noopener"><Play size={13} />Twitch</a>}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="field-hint" style={{ marginTop: 10 }}>
                  Imported clips go to {activeProjectId ? 'the active project and the asset library' : 'the asset library'} as MP4 assets. You can send them to the Video Editor, Auto Clipper or Converter. Twitch clip downloads use the official Helix clip download endpoint and need the connected account to have channel or editor rights.
                </div>
              </div>
            </section>
          )}

          {/* ---------- Stream recording imports (YouTube + Twitch) ---------- */}
          <RecordingImports youtube={platformById.youtube} twitch={twitch} activeProjectId={activeProjectId} canWrite={canWrite} />

          {/* ---------- Posts ---------- */}
          <section className="col gap-12">
            <div className="row between wrap gap-10">
              <div className="section-title"><FolderOpen size={16} className="accent" />Posts &amp; schedules</div>
              <button className="btn btn-sm btn-soft" onClick={openNew} disabled={!canWrite}><Plus size={13} />New post</button>
            </div>

            <Tabs
              tabs={[
                { value: 'all', label: 'All', count: counts.all },
                { value: 'draft', label: 'Drafts', count: counts.draft },
                { value: 'scheduled', label: 'Scheduled', count: counts.scheduled },
                { value: 'published', label: 'Published', count: counts.published },
                { value: 'failed', label: 'Failed', count: counts.failed },
              ]}
              value={tab}
              onChange={setTab}
            />

            {posts.length === 0 ? (
              <EmptyState
                icon={<Share2 size={24} />}
                title="No posts yet"
                text="Create a post to prepare a title, description, hashtags, thumbnail and video for YouTube, TikTok, Instagram Reels and Facebook Reels. Connect accounts above to publish directly, or export an upload kit for manual uploads."
                action={<button className="btn btn-primary" onClick={openNew} disabled={!canWrite}><Plus size={15} />Create your first post</button>}
              />
            ) : shownPosts.length === 0 ? (
              <EmptyState icon={<Info size={22} />} title={`No ${tab} posts`} text="Choose another tab to see the rest of your posts." />
            ) : (
              <div className="sp-posts">
                {shownPosts.map((p) => {
                  const readiness = publishReadiness(p);
                  const results: Record<string, PlatformResult> = p.result?.results || {};
                  const errors: Record<string, string> = p.result?.errors || {};
                  const clientError = postErrors[p.id] || '';
                  const genericError = p.status === 'failed' && !Object.keys(errors).length ? (p.result?.lastError || '') : '';
                  const isPublished = p.status === 'published';
                  const selectedPlats = (p.platforms || []).map((id) => platformById[id]).filter(Boolean) as Platform[];
                  const resultEntries = selectedPlats.filter((pl) => results[pl.id]);
                  return (
                    <article key={p.id} className="sp-post">
                      <div className="sp-post-top">
                        <div className="sp-thumb">
                          {p.thumbUrl ? <img src={p.thumbUrl} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : p.assetName ? <Film size={22} /> : <ImageIcon size={22} />}
                        </div>
                        <div className="grow">
                          <div className="sp-post-title-row">
                            <h3 className="sp-post-title">{p.title}</h3>
                            <Badge tone={statusTone(p.status)} dot>{p.status}</Badge>
                          </div>
                          <div className="sp-post-chips">
                            {selectedPlats.length === 0 && <span className="muted fs-11">No platforms selected</span>}
                            {selectedPlats.map((pl) => {
                              const done = results[pl.id];
                              const failed = errors[pl.id];
                              return (
                                <span key={pl.id} className={cx('sp-plat-chip', done && 'done', failed && 'failed')} title={done ? resultLabel(pl.id, done) : failed || 'Not published yet'}>
                                  <span className="sp-plat-dot" style={{ background: pl.color }} />{pl.name}
                                  {done ? <CheckCircle2 size={11} className="sp-chip-state ok" /> : failed ? <AlertTriangle size={11} className="sp-chip-state bad" /> : null}
                                </span>
                              );
                            })}
                          </div>
                          <div className="sp-post-meta-row">
                            {p.asset_id ? (
                              <a href={p.assetUrl || '#'} target="_blank" rel="noreferrer" className="sp-meta-link"><Film size={11} />{p.assetName || 'Attached video'}</a>
                            ) : (
                              <span className="muted fs-11">No video attached</span>
                            )}
                            {p.scheduled_at && <span className="time-badge"><Clock size={11} />{p.status === 'scheduled' ? 'Scheduled for' : 'Scheduled'} {formatDate(p.scheduled_at)}</span>}
                            {p.published_at && <span className="time-badge"><CheckCircle2 size={11} />Published {formatDate(p.published_at)}</span>}
                            <span className="time-badge">Updated {timeAgo(p.updated_at)}</span>
                          </div>
                        </div>
                      </div>

                      {p.description && <p className="sp-post-desc">{p.description}</p>}
                      {p.hashtags?.length > 0 && (
                        <div className="sp-post-tags">{p.hashtags.map((h) => <span key={h} className="sp-hashtag">{h}</span>)}</div>
                      )}

                      {resultEntries.length > 0 && (
                        <div className="sp-results">
                          {resultEntries.map((pl) => {
                            const r = results[pl.id];
                            return (
                              <div key={pl.id} className="sp-result-row">
                                <span className="sp-plat-chip"><span className="sp-plat-dot" style={{ background: pl.color }} />{pl.name}</span>
                                <Badge tone="green" dot>{resultLabel(pl.id, r)}</Badge>
                                {r.url ? (
                                  <a href={r.url} target="_blank" rel="noreferrer" className="accent sp-result-link">{r.url}</a>
                                ) : r.id ? (
                                  <span className="mono-small">ID {r.id}</span>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {p.status === 'published' && results.youtube?.privacyStatus === 'private' && (
                        <div className="field-hint">The YouTube upload is private. Change it in YouTube Studio, or set <span className="mono">YOUTUBE_PRIVACY_STATUS</span> on the server before publishing next time.</div>
                      )}
                      {Object.keys(errors).length > 0 && (
                        <div className="inline-error sp-error-list">
                          <AlertTriangle size={14} />
                          <div>
                            {selectedPlats.filter((pl) => errors[pl.id]).map((pl) => (
                              <div key={pl.id}><strong>{pl.name}:</strong> {errors[pl.id]}</div>
                            ))}
                          </div>
                        </div>
                      )}
                      {clientError && <div className="inline-error"><AlertTriangle size={14} /><span>{clientError}</span></div>}
                      {genericError && !clientError && <div className="inline-error"><AlertTriangle size={14} /><span>{genericError}</span></div>}
                      {p.result?.manualQueue && (
                        <InfoNote tone="amber" icon={<AlertTriangle size={14} />}>{p.result.note || 'Scheduled time reached, but auto-publishing is not available for one or more selected platforms. Export the platform kit and upload manually.'}</InfoNote>
                      )}
                      {!isPublished && !clientError && !genericError && (
                        <div className={cx('sp-ready', readiness.canDirect ? 'ok' : 'hold')}>
                          {readiness.canDirect ? <CheckCircle2 size={13} /> : <Info size={13} />}
                          <span>{readiness.reason}</span>
                        </div>
                      )}

                      <div className="sp-post-actions">
                        <button
                          className="btn btn-sm btn-primary"
                          onClick={() => publishNow(p)}
                          disabled={!canWrite || !readiness.canDirect || publishingId === p.id}
                          title={readiness.canDirect ? 'Upload through the official platform APIs' : readiness.reason}
                        >
                          {publishingId === p.id ? <Spinner size={13} /> : <Send size={13} />}
                          {publishingId === p.id ? 'Publishing…' : isPublished ? 'Published' : p.status === 'failed' ? 'Retry publish' : 'Publish now'}
                        </button>
                        <button className="btn btn-sm" onClick={() => exportKit(p)} title="Download title, caption, hashtags, media links and a per-platform checklist for manual upload">
                          <Download size={13} />Export kit
                        </button>
                        <button className="btn btn-sm btn-ghost" onClick={() => openEdit(p)} disabled={!canWrite || isPublished} title={isPublished ? 'Published posts are locked. Duplicate the content into a new post instead.' : 'Edit post'}>
                          <Pencil size={13} />Edit
                        </button>
                        <button className="btn btn-sm btn-ghost" onClick={() => openDuplicate(p)} disabled={!canWrite} title="Create a new post from this content"><Copy size={13} />Duplicate</button>
                        <button className="btn btn-sm btn-ghost btn-icon" onClick={() => removePost(p)} disabled={!canWrite || deletingId === p.id} title="Delete post" aria-label={`Delete post ${p.title}`}>
                          {deletingId === p.id ? <Spinner size={13} /> : <Trash2 size={13} />}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            {posts.length > 0 && (
              <div className="muted fs-12 lh-16">
                Scheduled posts are checked by the local MODUS server. When a post is due, MODUS publishes it automatically only if every selected platform is connected for direct publishing. Otherwise it is flagged for manual upload and you can use its export kit. Retries skip platforms that already succeeded.
              </div>
            )}
          </section>
        </>
      ) : null}

      {/* ---------- Composer ---------- */}
      <Modal
        open={composerOpen}
        onClose={() => { if (!saving) { setComposerOpen(false); setEditing(null); } }}
        title={editing ? 'Edit post' : 'New post'}
        subtitle={editing ? (editing.status === 'published' ? 'Published posts are locked.' : 'Changes are saved to the local studio database.') : 'Prepare one post for one or more platforms.'}
        size="lg"
        footer={
          <>
            <button className="btn" onClick={() => { setComposerOpen(false); setEditing(null); }} disabled={saving}>Cancel</button>
            <button className="btn btn-primary" onClick={savePost} disabled={saving || !canWrite}>
              {saving ? <Spinner size={14} /> : scheduledFuture ? <Clock size={14} /> : <Plus size={14} />}
              {editing ? 'Save changes' : scheduledFuture ? 'Schedule post' : 'Save draft'}
            </button>
          </>
        }
      >
        <label className="field">
          <div className="range-head"><span className="label">TITLE</span><span className="mono-small">{form.title.length}/100</span></div>
          <input className="input" value={form.title} maxLength={100} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="Wasteland Echoes — official music video" />
        </label>

        <label className="field">
          <div className="range-head"><span className="label">DESCRIPTION / CAPTION</span><span className="mono-small">{form.description.length}</span></div>
          <textarea className="textarea" rows={5} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} placeholder="Describe the video, add credits and a call to action…" />
        </label>

        <label className="field">
          <span className="label">HASHTAGS</span>
          <input className="input" value={form.hashtags} onChange={(e) => setForm((f) => ({ ...f, hashtags: e.target.value }))} placeholder="gaming musicvideo wasteland modus" />
          <span className="field-hint">Separate with spaces or commas. MODUS adds the # sign and removes duplicates ({parsedHashtags.length}/30).</span>
        </label>
        {parsedHashtags.length > 0 && <div className="sp-post-tags">{parsedHashtags.map((h) => <span key={h} className="sp-hashtag">{h}</span>)}</div>}

        <div className="field">
          <span className="label">PLATFORMS</span>
          <div className="sp-plat-picker">
            {platforms.map((pl) => {
              const on = form.platforms.includes(pl.id);
              const sub = pl.mode === 'publish'
                ? pl.canPublish ? `Direct publish · ${pl.accountName || 'connected'}` : !pl.configured ? 'Needs server credentials (export kit only for now)' : 'Account not connected (export kit only for now)'
                : pl.id === 'twitch' ? 'Export kit only · clip import on this page' : 'Export kit only';
              return (
                <button key={pl.id} type="button" className={cx('sp-plat-toggle', on && 'active')} onClick={() => togglePlatform(pl.id)} aria-pressed={on}>
                  <span className="sp-plat-dot" style={{ background: pl.color }} />
                  <span className="grow">
                    <strong>{pl.name}</strong>
                    <span>{sub}</span>
                  </span>
                  {on ? <CheckCircle2 size={15} className="accent" /> : <span className="sp-plat-off" />}
                </button>
              );
            })}
          </div>
          {form.platforms.length === 0 && <span className="field-hint">Choose at least one platform.</span>}
          {selectedInComposer.some((pl) => pl.mode !== 'publish') && (
            <span className="field-hint">Selected post includes export-only platforms. You can save, schedule and export the kit for them; direct “Publish now” needs a post with only publish-capable platforms. For Twitch, import clips above and upload the export manually.</span>
          )}
          {selectedInComposer.some((pl) => pl.mode === 'publish' && !pl.canPublish) && (
            <span className="field-hint">A selected platform is not connected yet. You can still save the draft and connect the account in Platform connections before publishing.</span>
          )}
        </div>

        <div className="form-grid">
          <div className="field">
            <span className="label">VIDEO ASSET (REQUIRED TO PUBLISH)</span>
            {form.asset ? (
              <div className="sp-picked">
                <div className="sp-picked-thumb">{form.asset.thumbUrl ? <img src={form.asset.thumbUrl} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <Film size={18} />}</div>
                <div className="grow"><div className="fs-12 fw-550 truncate">{form.asset.name}</div><div className="mono-small">video · {form.asset.id.slice(-6)}</div></div>
                <button className="btn btn-sm" type="button" onClick={() => setPicker('asset')}>Change</button>
                <button className="btn btn-sm btn-ghost btn-icon" type="button" onClick={() => setForm((f) => ({ ...f, asset: null }))} title="Remove video" aria-label="Remove video"><X size={13} /></button>
              </div>
            ) : (
              <button className="btn btn-soft" type="button" onClick={() => setPicker('asset')}><Film size={14} />Choose video</button>
            )}
          </div>
          <div className="field">
            <span className="label">THUMBNAIL (OPTIONAL)</span>
            {form.thumb ? (
              <div className="sp-picked">
                <div className="sp-picked-thumb">{form.thumb.thumbUrl ? <img src={form.thumb.thumbUrl} alt="" /> : <ImageIcon size={18} />}</div>
                <div className="grow"><div className="fs-12 fw-550 truncate">{form.thumb.name}</div><div className="mono-small">image · {form.thumb.id.slice(-6)}</div></div>
                <button className="btn btn-sm" type="button" onClick={() => setPicker('thumb')}>Change</button>
                <button className="btn btn-sm btn-ghost btn-icon" type="button" onClick={() => setForm((f) => ({ ...f, thumb: null }))} title="Remove thumbnail" aria-label="Remove thumbnail"><X size={13} /></button>
              </div>
            ) : (
              <button className="btn" type="button" onClick={() => setPicker('thumb')}><ImageIcon size={14} />Choose thumbnail</button>
            )}
          </div>
        </div>

        <div className="form-grid">
          <label className="field">
            <span className="label">SCHEDULE (OPTIONAL)</span>
            <input className="input" type="datetime-local" value={form.scheduledAt} onChange={(e) => setForm((f) => ({ ...f, scheduledAt: e.target.value }))} />
            <span className="field-hint">A future time saves the post as scheduled. Leave empty for a draft.</span>
          </label>
          <div className="field">
            <span className="label">SCHEDULE STATUS</span>
            <div className="sp-schedule-box">
              {form.scheduledAt ? (
                scheduledFuture
                  ? <><Clock size={14} className="accent" /><span>Scheduled for <strong>{formatDate(new Date(form.scheduledAt).toISOString())}</strong></span><button type="button" className="btn-link" onClick={() => setForm((f) => ({ ...f, scheduledAt: '' }))}>Clear</button></>
                  : <><Info size={14} className="warn-text" /><span>The chosen time is in the past. The post saves as a draft.</span></>
              ) : (
                <><Info size={14} /><span>Draft — nothing will be sent automatically.</span></>
              )}
            </div>
          </div>
        </div>

        {selectedInComposer.length > 0 && (
          <div className="sp-limits">
            <span className="label">PLATFORM NOTES</span>
            {selectedInComposer.map((pl) => (
              <div key={pl.id} className="sp-limit-row">
                <span className="sp-plat-chip"><span className="sp-plat-dot" style={{ background: pl.color }} />{pl.name}</span>
                <span className="muted fs-12">{(PLATFORM_LIMITS[pl.id] || []).join(' · ')}</span>
                {pl.mode === 'publish' && !pl.canPublish && <Badge tone="amber">{!pl.configured ? `Needs ${pl.missingEnv.join(', ') || 'credentials'}` : 'Not connected'}</Badge>}
                {pl.mode !== 'publish' && <Badge tone="purple">Export kit only</Badge>}
              </div>
            ))}
          </div>
        )}

        {formError && <div className="inline-error"><AlertTriangle size={14} /><span>{formError}</span></div>}
      </Modal>

      <AssetPicker
        open={picker === 'asset'}
        onClose={() => setPicker(null)}
        onPick={(assets: Asset[]) => { const a = assets[0]; if (a) setForm((f) => ({ ...f, asset: { id: a.id, name: a.name, thumbUrl: a.thumbUrl } })); }}
        kinds={['video']}
        title="Choose the video for this post"
      />
      <AssetPicker
        open={picker === 'thumb'}
        onClose={() => setPicker(null)}
        onPick={(assets: Asset[]) => { const a = assets[0]; if (a) setForm((f) => ({ ...f, thumb: { id: a.id, name: a.name, thumbUrl: a.thumbUrl } })); }}
        kinds={['image']}
        title="Choose a thumbnail image"
      />
    </div>
  );
}
