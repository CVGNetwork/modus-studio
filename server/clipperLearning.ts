import { db, now, uid } from './db';
import { getClipperSettings } from './clipperPro';

// Preference learning for Auto Clipper. It uses only real user actions in this studio:
// Good/Bad ratings on clip candidates and performance numbers entered by the user.
// It never fetches platform analytics and never claims to predict virality.

export type FeedbackRow = { category: string; good: number; bad: number; total: number; delta: number; note: string };
export type PerformanceRow = {
  category: string; clips: number; avgViews: number; avgLikes: number; avgComments: number; avgShares: number;
  avgWatchPct: number; engagementIndex: number; delta: number; note: string;
};
export type LearningAdjustment = { delta: number; reason: string };
export type PreferenceProfile = {
  learningEnabled: boolean;
  feedback: FeedbackRow[];
  performance: PerformanceRow[];
  adjustments: Record<string, LearningAdjustment>;
  totals: { feedback: number; performance: number };
  notes: string[];
};

function safeCategory(raw: any): string {
  return String(raw || 'memorable').trim().toLowerCase().slice(0, 40) || 'memorable';
}

function engagementIndex(r: { views: number; likes: number; comments: number; shares: number; avg_watch_pct: number; followers_gained?: number }): number {
  return Math.log10(1 + Math.max(0, r.views)) + 2 * Math.log10(1 + Math.max(0, r.likes))
    + 2.5 * Math.log10(1 + Math.max(0, r.comments)) + 3 * Math.log10(1 + Math.max(0, r.shares))
    + 1.5 * Math.log10(1 + Math.max(0, r.followers_gained || 0)) + 0.5 * Math.max(0, Math.min(100, r.avg_watch_pct));
}

export function getPreferenceProfile(userId: string | null): PreferenceProfile {
  const settings = getClipperSettings(userId);
  const notes: string[] = [];
  const fid = userId || 'local';
  const fbRows = db.query('SELECT category, verdict, COUNT(*) AS n FROM clipper_feedback WHERE COALESCE(user_id, ?) = ? GROUP BY category, verdict').all(fid, fid) as { category: string; verdict: string; n: number }[];
  const map = new Map<string, { good: number; bad: number }>();
  let feedbackTotal = 0;
  for (const r of fbRows) {
    const cat = safeCategory(r.category);
    const cur = map.get(cat) || { good: 0, bad: 0 };
    if (r.verdict === 'good') cur.good += r.n;
    else if (r.verdict === 'bad') cur.bad += r.n;
    map.set(cat, cur);
    feedbackTotal += r.n;
  }
  const feedback: FeedbackRow[] = [...map.entries()].map(([category, v]) => {
    const total = v.good + v.bad;
    // One click is weak evidence; wait for at least two ratings in a category.
    const raw = total >= 2 ? ((v.good - v.bad) / total) * 4 : 0;
    const delta = Math.round(raw * 10) / 10;
    const note = total < 2
      ? 'Needs at least 2 ratings in this category before it changes scores.'
      : delta > 0 ? `${v.good} Good vs ${v.bad} Bad ratings: a small positive boost.` : delta < 0 ? `${v.bad} Bad vs ${v.good} Good ratings: a small negative adjustment.` : 'Good and Bad ratings are balanced, so no change.';
    return { category, good: v.good, bad: v.bad, total, delta, note };
  }).sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));

  const perfRows = db.query(`SELECT category, COUNT(*) AS clips, AVG(views) AS avgViews, AVG(likes) AS avgLikes, AVG(comments) AS avgComments,
    AVG(shares) AS avgShares, AVG(avg_watch_pct) AS avgWatchPct, AVG(followers_gained) AS avgFollowers
    FROM clipper_performance WHERE COALESCE(user_id, ?) = ? GROUP BY category`).all(fid, fid) as any[];
  const performanceTotal = perfRows.reduce((n, r) => n + Number(r.clips || 0), 0);
  const performanceRows = perfRows.map((r) => ({
    category: safeCategory(r.category), clips: Number(r.clips || 0), views: Number(r.avgViews || 0), likes: Number(r.avgLikes || 0), comments: Number(r.avgComments || 0),
    shares: Number(r.avgShares || 0), avg_watch_pct: Number(r.avgWatchPct || 0), followers_gained: Number(r.avgFollowers || 0),
  }));
  const allIndices = performanceRows.map((r) => engagementIndex(r));
  const overallAvg = allIndices.length ? allIndices.reduce((a, b) => a + b, 0) / allIndices.length : 0;
  const std = allIndices.length > 1 ? Math.sqrt(allIndices.reduce((s, x) => s + (x - overallAvg) ** 2, 0) / allIndices.length) : 0;
  const performance: PerformanceRow[] = performanceRows.map((r, i) => {
    const idx = allIndices[i];
    const totalClipRows = performanceTotal;
    let delta = 0;
    if (totalClipRows >= 2 && std > 0.05) {
      delta = Math.round(Math.max(-4, Math.min(4, ((idx - overallAvg) / std) * 1.8)) * 10) / 10;
    }
    const note = totalClipRows < 2
      ? 'Add performance numbers for at least 2 clips before this changes scores.'
      : std <= 0.05 ? 'All saved clips have similar engagement, so no change.'
      : delta > 0 ? `Engagement for this category is above your clip average (${r.clips} clip${r.clips === 1 ? '' : 's'} with stats).`
      : delta < 0 ? `Engagement for this category is below your clip average (${r.clips} clip${r.clips === 1 ? '' : 's'} with stats).` : 'Engagement matches your clip average, so no change.';
    return {
      category: r.category, clips: Number(perfRows[i]?.clips || 0), avgViews: Math.round(r.views), avgLikes: Math.round(r.likes),
      avgComments: Math.round(r.comments), avgShares: Math.round(r.shares), avgWatchPct: Math.round(r.avg_watch_pct * 10) / 10,
      engagementIndex: Math.round(idx * 100) / 100, delta, note,
    };
  }).sort((a, b) => b.engagementIndex - a.engagementIndex || a.category.localeCompare(b.category));

  const adjustments: Record<string, LearningAdjustment> = {};
  if (!settings.learningEnabled) {
    notes.push('Preference learning is turned off in Auto Clipper settings. Scores use the selected content profile only.');
  } else {
    if (feedbackTotal < 2) notes.push('Feedback learning needs at least 2 Good/Bad ratings in a category before it changes scores.');
    if (performanceTotal < 2) notes.push('Performance learning needs stats for at least 2 clips before it changes scores.');
    const cats = new Set([...feedback.map((f) => f.category), ...performance.map((p) => p.category)]);
    for (const cat of cats) {
      const f = feedback.find((x) => x.category === cat);
      const p = performance.find((x) => x.category === cat);
      const raw = (f?.delta || 0) + (p?.delta || 0);
      const delta = Math.round(Math.max(-6, Math.min(6, raw)) * 10) / 10;
      if (Math.abs(delta) >= 0.1) {
        const parts: string[] = [];
        if (f?.delta) parts.push(`feedback ${f.delta > 0 ? '+' : ''}${f.delta}`);
        if (p?.delta) parts.push(`performance ${p.delta > 0 ? '+' : ''}${p.delta}`);
        adjustments[cat] = { delta, reason: `Your ${cat} preference adjusts this score by ${delta > 0 ? '+' : ''}${delta} (${parts.join(', ')}).` };
      }
    }
    if (!Object.keys(adjustments).length) notes.push('No category has enough good/bad ratings or performance data yet to change scores.');
  }
  return { learningEnabled: settings.learningEnabled, feedback, performance, adjustments, totals: { feedback: feedbackTotal, performance: performanceTotal }, notes };
}

export function recordFeedback(userId: string | null, clip: any, verdictRaw: string, reasonRaw = ''): PreferenceProfile {
  const verdict = verdictRaw === 'good' ? 'good' : verdictRaw === 'bad' ? 'bad' : '';
  if (!verdict) throw new Error('Choose Good or Bad.');
  const category = safeCategory(clip.category || (Array.isArray(parseJsonSafe(clip.tags)) ? parseJsonSafe(clip.tags)[0] : '') || 'memorable');
  db.query('INSERT INTO clipper_feedback (id, user_id, clip_id, asset_id, category, verdict, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    uid('cfb_'), userId || 'local', clip.id, clip.asset_id || null, category, verdict, String(reasonRaw || '').slice(0, 300), now(),
  );
  return getPreferenceProfile(userId);
}

function parseJsonSafe(raw: any) {
  try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return []; }
}

export function savePerformance(userId: string | null, clip: any, input: any): PreferenceProfile {
  const num = (v: any, max = 1e12) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.min(max, n) : 0;
  };
  const category = safeCategory(clip.category || 'memorable');
  const values = {
    platform: String(input?.platform || '').trim().slice(0, 40),
    views: num(input?.views), likes: num(input?.likes), comments: num(input?.comments), shares: num(input?.shares),
    avgWatchPct: Math.min(100, num(input?.avgWatchPct)), followers: num(input?.followersGained),
  };
  db.query(`INSERT INTO clipper_performance (clip_id, user_id, asset_id, category, platform, views, likes, comments, shares, avg_watch_pct, followers_gained, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(clip_id) DO UPDATE SET user_id = excluded.user_id, asset_id = excluded.asset_id, category = excluded.category, platform = excluded.platform,
      views = excluded.views, likes = excluded.likes, comments = excluded.comments, shares = excluded.shares, avg_watch_pct = excluded.avg_watch_pct,
      followers_gained = excluded.followers_gained, updated_at = excluded.updated_at`).run(
    clip.id, userId || 'local', clip.asset_id || null, category, values.platform,
    values.views, values.likes, values.comments, values.shares, values.avgWatchPct, values.followers, now(),
  );
  return getPreferenceProfile(userId);
}

export function resetPreferences(userId: string | null): PreferenceProfile {
  const fid = userId || 'local';
  db.query('DELETE FROM clipper_feedback WHERE COALESCE(user_id, ?) = ?').run(fid, fid);
  db.query('DELETE FROM clipper_performance WHERE COALESCE(user_id, ?) = ?').run(fid, fid);
  return getPreferenceProfile(userId);
}
