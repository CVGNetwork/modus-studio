import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Star, Download, ExternalLink, AlertTriangle, BarChart3, Send, RefreshCw } from 'lucide-react';
import { Spinner } from '../ui';
import { api, fmtTime, timeAgo } from '../../lib/api';
import { useToast } from '../../lib/store';
import type { Clip } from '../../lib/types';
import { ClipWhy, CATEGORIES } from './ClipIntel';

const PLATFORMS = [
  { id: 'youtube', label: 'YouTube Shorts' }, { id: 'tiktok', label: 'TikTok' },
  { id: 'instagram', label: 'Instagram Reels' }, { id: 'facebook', label: 'Facebook Reels' },
  { id: 'twitch', label: 'Twitch' },
];

type StatsForm = { views: string; likes: string; comments: string; shares: string; avgWatchPct: string; followersGained: string };
const EMPTY_STATS: StatsForm = { views: '', likes: '', comments: '', shares: '', avgWatchPct: '', followersGained: '' };

export default function ClipperLibrary({ canWrite, onOpen }: { canWrite: boolean; onOpen: (clip: Clip) => void }) {
  const toast = useToast();
  const [clips, setClips] = useState<Clip[]>([]);
  const [posts, setPosts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [favOnly, setFavOnly] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [whyId, setWhyId] = useState<string | null>(null);
  const [statsId, setStatsId] = useState<string | null>(null);
  const [stats, setStats] = useState<StatsForm>(EMPTY_STATS);
  const [postId, setPostId] = useState<string | null>(null);
  const [postForm, setPostForm] = useState<{ title: string; description: string; hashtags: string; platforms: string[]; scheduledAt: string }>({
    title: '', description: '', hashtags: '', platforms: ['youtube'], scheduledAt: '',
  });

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams({ limit: '300' });
      if (q.trim()) params.set('q', q.trim());
      if (status) params.set('status', status);
      if (category) params.set('category', category);
      if (favOnly) params.set('favorite', '1');
      const [c, p] = await Promise.all([api(`/api/clips?${params.toString()}`), api('/api/posts').catch(() => ({ posts: [] }))]);
      setClips(c.clips || []);
      setPosts(p.posts || []);
    } catch (e: any) {
      setError(e?.message || 'Could not load the clip library.');
    } finally { setLoading(false); }
  }, [q, status, category, favOnly]);

  useEffect(() => {
    const t = window.setTimeout(() => { void load(); }, 250);
    return () => window.clearTimeout(t);
  }, [load]);

  const postsByAsset = useMemo(() => {
    const map: Record<string, any[]> = {};
    for (const p of posts) {
      if (!p.asset_id) continue;
      (map[p.asset_id] ||= []).push(p);
    }
    return map;
  }, [posts]);

  const toggleFavorite = async (clip: Clip) => {
    setBusyId(clip.id);
    try {
      const data = await api(`/api/clips/${clip.id}`, { body: { favorite: !clip.favorite } });
      setClips((prev) => prev.map((c) => (c.id === clip.id ? { ...c, ...data.clip } : c)));
    } catch (e: any) {
      toast.error(e?.message || 'Could not update favorite.');
    } finally { setBusyId(null); }
  };

  const openStats = (clip: Clip) => {
    if (statsId === clip.id) { setStatsId(null); return; }
    setStatsId(clip.id);
    setStats(EMPTY_STATS);
  };

  const saveStats = async (clip: Clip) => {
    if (!canWrite) { toast.error('Your role cannot save performance stats.'); return; }
    setBusyId(clip.id);
    try {
      const num = (v: string) => Math.max(0, Number(v) || 0);
      await api('/api/clipper/performance', {
        body: {
          clipId: clip.id, views: num(stats.views), likes: num(stats.likes), comments: num(stats.comments),
          shares: num(stats.shares), avgWatchPct: Math.min(100, num(stats.avgWatchPct)), followersGained: num(stats.followersGained),
        },
      });
      toast.success('Performance stats saved. Preference learning updates on the next analysis (see Setup).');
      setStatsId(null);
    } catch (e: any) {
      toast.error(e?.message || 'Could not save performance stats.');
    } finally { setBusyId(null); }
  };

  const openPost = (clip: Clip) => {
    if (postId === clip.id) { setPostId(null); return; }
    const sug = clip.suggestions || {};
    setPostId(clip.id);
    setPostForm({
      title: sug.title || clip.title || '',
      description: sug.description || clip.summary || '',
      hashtags: (sug.hashtags || []).join(' '),
      platforms: ['youtube'],
      scheduledAt: '',
    });
  };

  const createPost = async (clip: Clip) => {
    if (!canWrite) { toast.error('Your role cannot create posts.'); return; }
    if (!clip.exported_asset_id) { toast.error('Export this clip in Studio first. Posts need the finished video asset.'); return; }
    if (!postForm.title.trim()) { toast.error('Type a post title.'); return; }
    if (!postForm.platforms.length) { toast.error('Choose at least one platform.'); return; }
    setBusyId(clip.id);
    try {
      const scheduledAt = postForm.scheduledAt ? new Date(postForm.scheduledAt).toISOString() : undefined;
      const data = await api('/api/posts', {
        body: {
          title: postForm.title.trim(), description: postForm.description.trim(),
          hashtags: postForm.hashtags.split(/[\s,]+/).map((h) => h.trim()).filter(Boolean),
          platforms: postForm.platforms, assetId: clip.exported_asset_id, scheduledAt,
        },
      });
      const post = data.post;
      setPosts((prev) => [post, ...prev]);
      setPostId(null);
      toast.success(post.status === 'scheduled' ? 'Post scheduled in Social Publisher.' : 'Post saved as a draft in Social Publisher.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not create the post.');
    } finally { setBusyId(null); }
  };

  return (
    <div className="intel-wrap">
      <section className="studio-panel intel-panel">
        <div className="studio-panel-title">
          <span><Search size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Clip Library</span>
          <span className="eyebrow">SAVED HIGHLIGHTS · SEARCH · STATS · POSTS</span>
        </div>
        <p className="intel-lede">
          Every analyzed candidate is stored with its recording, range, category, score, reasons and export status. Search and filter here, star favorites, enter real platform numbers for learning, and prepare a draft or scheduled post from an exported clip. MODUS does not read platform analytics by itself. Posts use the Social Publisher queue and only publish through accounts you connect there.
        </p>
        <div className="cl-filter-row">
          <label className="clip-pro-search cl-lib-search">
            <Search size={14} />
            <input className="input input-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles, quotes, reasons, tags, evidence…" aria-label="Search clip library" />
          </label>
          <select className="select input-sm" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by review status">
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
          <select className="select input-sm" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filter by category">
            <option value="">All categories</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <label className="clip-check"><input type="checkbox" checked={favOnly} onChange={(e) => setFavOnly(e.target.checked)} /><span>Favorites only</span></label>
          <button type="button" className="btn btn-sm" onClick={() => void load()} disabled={loading}><RefreshCw size={13} />Refresh</button>
        </div>
      </section>

      {error && <div className="inline-error"><AlertTriangle size={14} /><span>{error}</span></div>}
      {loading && clips.length === 0 ? (
        <div className="loading-block"><Spinner size={18} /><span>Loading clips…</span></div>
      ) : clips.length === 0 ? (
        <div className="intel-empty intel-empty-box">
          {q || status || category || favOnly
            ? 'No clips match these filters. Clear the search or filters.'
            : 'No clips saved yet. Run analysis in the Studio tab or add a manual marker from the preview to start your library.'}
        </div>
      ) : (
        <div className="cl-list">
          {clips.map((clip) => {
            const exported = Boolean(clip.exported_asset_id);
            const related = clip.exported_asset_id ? (postsByAsset[clip.exported_asset_id] || []) : [];
            const src = exported ? (clip.exportedFileUrl || clip.assetFileUrl) : (clip.assetFileUrl || `/api/assets/${clip.asset_id}/file`);
            const relatedStats = statsId === clip.id;
            return (
              <article key={clip.id} className="cl-card">
                <div className="cl-preview">
                  <video className="cl-video" src={src} poster={exported ? clip.exportedThumbUrl : (clip.assetThumbUrl || clip.thumbUrl)} controls preload="metadata" />
                  <div className="cl-preview-badges">
                    <span className="tag cf-score-tag">score {Math.round(Number(clip.score) || 0)}</span>
                    {clip.classification && <span className="tag">{clip.classification}</span>}
                    {clip.category && <span className="tag">{clip.category}</span>}
                    {clip.favorite ? <span className="tag"><Star size={10} /> favorite</span> : null}
                  </div>
                </div>
                <div className="cl-body">
                  <div className="cl-title-row">
                    <div>
                      <h4>{clip.title}</h4>
                      <div className="mono-small muted">
                        {clip.assetName || clip.asset_id} · {fmtTime(clip.start)}–{fmtTime(clip.end)} ({fmtTime(Math.max(0, clip.end - clip.start))}) · {timeAgo(clip.created_at)}
                      </div>
                    </div>
                    <span className={`tag cl-status-${clip.status}`}>{clip.status}</span>
                  </div>
                  <div className="cl-tags">
                    {(clip.tags || []).slice(0, 8).map((t) => <span key={t} className="tag">{t}</span>)}
                    <span className="tag">{clip.source || clip.profile}</span>
                    <span className={`tag ${exported ? 'cl-tag-ok' : ''}`}>{exported ? 'exported' : 'not exported'}</span>
                    {related.map((p) => (
                      <span key={p.id} className="tag cl-tag-post">{p.status} · {(p.platforms || []).join('/')}</span>
                    ))}
                  </div>
                  <div className="cl-actions">
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => onOpen(clip)}><ExternalLink size={12} />Open in Studio</button>
                    <button type="button" className="btn btn-sm" onClick={() => void toggleFavorite(clip)} disabled={!canWrite || busyId === clip.id} title={canWrite ? 'Toggle favorite' : 'Your role cannot change favorites'}>
                      <Star size={12} fill={clip.favorite ? 'currentColor' : 'none'} />{clip.favorite ? 'Starred' : 'Star'}
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => setWhyId(whyId === clip.id ? null : clip.id)}>{whyId === clip.id ? 'Hide details' : 'Why this clip'}</button>
                    {exported ? (
                      <a className="btn btn-sm" href={clip.exportedDownloadUrl || `/api/assets/${clip.exported_asset_id}/download`}><Download size={12} />Download</a>
                    ) : (
                      <span className="field-hint cl-inline-hint">Export in Studio to download</span>
                    )}
                    <button type="button" className="btn btn-sm" onClick={() => openStats(clip)} disabled={!canWrite} title={canWrite ? 'Enter real platform numbers' : 'Your role cannot save stats'}>
                      <BarChart3 size={12} />Performance stats
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => openPost(clip)} disabled={!canWrite || !exported} title={!exported ? 'Export the clip first' : 'Prepare a draft or scheduled post'}>
                      <Send size={12} />Create post
                    </button>
                  </div>

                  {whyId === clip.id && <ClipWhy clip={clip} />}

                  {relatedStats && (
                    <div className="cl-subform">
                      <div className="label"><BarChart3 size={12} /> REAL PERFORMANCE NUMBERS (YOU ENTER THEM)</div>
                      <div className="field-hint">Use numbers from the platform's analytics screen. MODUS stores them for your preference profile and never fetches them automatically. Stats need at least 2 clips in a category before they change scores.</div>
                      <div className="cl-form-grid">
                        {([['views', 'Views'], ['likes', 'Likes'], ['comments', 'Comments'], ['shares', 'Shares'], ['avgWatchPct', 'Avg watch %'], ['followersGained', 'Followers gained']] as [keyof StatsForm, string][]).map(([k, label]) => (
                          <label key={k} className="field">
                            <span className="label">{label.toUpperCase()}</span>
                            <input className="input input-sm mono" type="number" min={0} step={k === 'avgWatchPct' ? 0.1 : 1} max={k === 'avgWatchPct' ? 100 : undefined} value={stats[k]} onChange={(e) => setStats((s) => ({ ...s, [k]: e.target.value }))} />
                          </label>
                        ))}
                      </div>
                      <div className="cl-subform-actions">
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => void saveStats(clip)} disabled={busyId === clip.id}>{busyId === clip.id ? <Spinner size={12} /> : null}Save stats</button>
                        <button type="button" className="btn btn-sm" onClick={() => setStatsId(null)}>Cancel</button>
                      </div>
                    </div>
                  )}

                  {postId === clip.id && (
                    <div className="cl-subform">
                      <div className="label"><Send size={12} /> POST FROM THIS CLIP</div>
                      {!exported ? (
                        <div className="field-hint">Export this clip in Studio first. A post needs the finished video asset.</div>
                      ) : (
                        <>
                          <div className="field-hint">Creates a draft, or a scheduled item when you pick a future time. Publishing needs connected accounts and approval in <Link to="/social" className="accent">Social Publisher</Link>. X/Twitter is not a connected platform in MODUS.</div>
                          <label className="field"><span className="label">TITLE</span><input className="input input-sm" maxLength={100} value={postForm.title} onChange={(e) => setPostForm((f) => ({ ...f, title: e.target.value }))} /></label>
                          <label className="field"><span className="label">DESCRIPTION</span><textarea className="input input-sm" rows={3} maxLength={5000} value={postForm.description} onChange={(e) => setPostForm((f) => ({ ...f, description: e.target.value }))} /></label>
                          <label className="field"><span className="label">HASHTAGS</span><input className="input input-sm" value={postForm.hashtags} onChange={(e) => setPostForm((f) => ({ ...f, hashtags: e.target.value }))} placeholder="#shorts #clips" /></label>
                          <div className="field">
                            <span className="label">PLATFORMS</span>
                            <div className="cl-platform-checks">
                              {PLATFORMS.map((p) => (
                                <label key={p.id} className="clip-check">
                                  <input type="checkbox" checked={postForm.platforms.includes(p.id)} onChange={() => setPostForm((f) => ({ ...f, platforms: f.platforms.includes(p.id) ? f.platforms.filter((x) => x !== p.id) : [...f.platforms, p.id] }))} />
                                  <span>{p.label}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                          <label className="field cl-schedule-field">
                            <span className="label">SCHEDULE (OPTIONAL — LEAVE EMPTY FOR A DRAFT)</span>
                            <input className="input input-sm" type="datetime-local" value={postForm.scheduledAt} onChange={(e) => setPostForm((f) => ({ ...f, scheduledAt: e.target.value }))} />
                          </label>
                          <div className="cl-subform-actions">
                            <button type="button" className="btn btn-sm btn-primary" onClick={() => void createPost(clip)} disabled={busyId === clip.id}>{busyId === clip.id ? <Spinner size={12} /> : <Send size={12} />}{postForm.scheduledAt ? 'Schedule post' : 'Save draft post'}</button>
                            <button type="button" className="btn btn-sm" onClick={() => setPostId(null)}>Cancel</button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
