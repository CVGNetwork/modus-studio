// Real GitHub Releases download counts for the MODUS repository.
// GitHub counts each asset download on Releases. MODUS reads the public GitHub
// REST API, keeps the last result in local storage for offline or rate-limited
// use, and saves one local snapshot per day so growth can be shown over time.
import { GITHUB_OWNER, GITHUB_REPO } from './release';

export type GitHubAssetKind = 'installer' | 'package' | 'feed' | 'other';

export type GitHubDownloadAsset = {
  name: string;
  downloads: number;
  size: number;
  kind: GitHubAssetKind;
  updatedAt: string;
  downloadUrl: string;
};

export type GitHubDownloadRelease = {
  id: string;
  tag: string;
  name: string;
  version: string;
  htmlUrl: string;
  publishedAt: string;
  prerelease: boolean;
  downloads: number;
  packageDownloads: number;
  feedDownloads: number;
  assets: GitHubDownloadAsset[];
};

export type GitHubDownloadTotals = {
  releases: number;
  downloads: number;
  packageDownloads: number;
  feedDownloads: number;
  latestVersion: string;
  latestTag: string;
  latestDownloads: number;
  latestPackageDownloads: number;
  latestPublishedAt: string;
};

export type GitHubDownloadStats = {
  source: 'github' | 'cache';
  fetchedAt: string;
  repo: string;
  totals: GitHubDownloadTotals;
  latestRelease: GitHubDownloadRelease | null;
  releases: GitHubDownloadRelease[];
};

export type GitHubDownloadHistoryPoint = {
  at: string;
  downloads: number;
  packageDownloads: number;
};

export type GitHubDownloadsResult = {
  stats: GitHubDownloadStats;
  history: GitHubDownloadHistoryPoint[];
  error: string;
};

const CACHE_KEY = 'modus.githubDownloads.v1';
const HISTORY_KEY = 'modus.githubDownloads.history.v1';
const CACHE_TTL_MS = 10 * 60 * 1000;
const HISTORY_LIMIT = 180;
const API_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases?per_page=100`;

type GitHubRawAsset = {
  name?: unknown;
  download_count?: unknown;
  size?: unknown;
  updated_at?: unknown;
  browser_download_url?: unknown;
};

type GitHubRawRelease = {
  id?: unknown;
  tag_name?: unknown;
  name?: unknown;
  html_url?: unknown;
  published_at?: unknown;
  created_at?: unknown;
  prerelease?: unknown;
  draft?: unknown;
  assets?: unknown;
};

export function assetKindLabel(kind: GitHubAssetKind): string {
  if (kind === 'installer') return 'Windows installer';
  if (kind === 'package') return 'Package';
  if (kind === 'feed') return 'Update feed';
  return 'Other asset';
}

function assetKind(name: string): GitHubAssetKind {
  const n = name.toLowerCase();
  if (n.endsWith('.json')) return 'feed';
  if (n.endsWith('.exe')) return 'installer';
  if (/\.(zip|tar\.gz|tgz|tar\.xz|dmg|appimage|deb|rpm)$/.test(n)) return 'package';
  return 'other';
}

function toCount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function normalizeRelease(raw: GitHubRawRelease): GitHubDownloadRelease | null {
  if (!raw || raw.draft === true) return null;
  const tag = String(raw.tag_name || '').trim();
  if (!tag) return null;
  const assets: GitHubDownloadAsset[] = (Array.isArray(raw.assets) ? raw.assets : []).map((item: GitHubRawAsset) => {
    const name = String(item?.name || 'asset');
    return {
      name,
      downloads: toCount(item?.download_count),
      size: toCount(item?.size),
      kind: assetKind(name),
      updatedAt: String(item?.updated_at || ''),
      downloadUrl: String(item?.browser_download_url || ''),
    };
  });
  const downloads = assets.reduce((sum, a) => sum + a.downloads, 0);
  const packageDownloads = assets.filter((a) => a.kind === 'installer' || a.kind === 'package').reduce((sum, a) => sum + a.downloads, 0);
  const feedDownloads = assets.filter((a) => a.kind === 'feed').reduce((sum, a) => sum + a.downloads, 0);
  return {
    id: String(raw.id ?? tag),
    tag,
    name: String(raw.name || tag),
    version: tag.replace(/^v/i, ''),
    htmlUrl: String(raw.html_url || `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/tag/${encodeURIComponent(tag)}`),
    publishedAt: String(raw.published_at || raw.created_at || ''),
    prerelease: Boolean(raw.prerelease),
    downloads,
    packageDownloads,
    feedDownloads,
    assets,
  };
}

function buildStats(releases: GitHubDownloadRelease[], fetchedAt: string, source: 'github' | 'cache'): GitHubDownloadStats {
  const sorted = [...releases].sort((a, b) => new Date(b.publishedAt || 0).getTime() - new Date(a.publishedAt || 0).getTime());
  const latest = sorted.find((r) => !r.prerelease) || sorted[0] || null;
  const totals: GitHubDownloadTotals = {
    releases: sorted.length,
    downloads: sorted.reduce((sum, r) => sum + r.downloads, 0),
    packageDownloads: sorted.reduce((sum, r) => sum + r.packageDownloads, 0),
    feedDownloads: sorted.reduce((sum, r) => sum + r.feedDownloads, 0),
    latestVersion: latest?.version || '',
    latestTag: latest?.tag || '',
    latestDownloads: latest?.downloads || 0,
    latestPackageDownloads: latest?.packageDownloads || 0,
    latestPublishedAt: latest?.publishedAt || '',
  };
  return { source, fetchedAt, repo: `${GITHUB_OWNER}/${GITHUB_REPO}`, totals, latestRelease: latest, releases: sorted };
}

function readCache(): { fetchedAt: string; releases: GitHubDownloadRelease[] } | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (!parsed || typeof parsed.fetchedAt !== 'string' || !Array.isArray(parsed.releases)) return null;
    return parsed as { fetchedAt: string; releases: GitHubDownloadRelease[] };
  } catch {
    return null;
  }
}

export function readGitHubDownloadHistory(): GitHubDownloadHistoryPoint[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((p: any) => p && typeof p.at === 'string' && Number.isFinite(Number(p.downloads)) && Number.isFinite(Number(p.packageDownloads)));
  } catch {
    return [];
  }
}

function recordHistory(stats: GitHubDownloadStats): GitHubDownloadHistoryPoint[] {
  const list = readGitHubDownloadHistory();
  const day = stats.fetchedAt.slice(0, 10);
  const point: GitHubDownloadHistoryPoint = {
    at: stats.fetchedAt,
    downloads: stats.totals.downloads,
    packageDownloads: stats.totals.packageDownloads,
  };
  const last = list[list.length - 1];
  if (last && last.at.slice(0, 10) === day) list[list.length - 1] = point;
  else list.push(point);
  const trimmed = list.slice(-HISTORY_LIMIT);
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed)); } catch { /* storage can be full or blocked */ }
  return trimmed;
}

export function readCachedGitHubDownloads(): GitHubDownloadStats | null {
  const cache = readCache();
  if (!cache) return null;
  return buildStats(cache.releases, cache.fetchedAt, 'cache');
}

function githubErrorMessage(res: Response): string {
  if (res.status === 403 || res.status === 429) {
    const reset = Number(res.headers.get('x-ratelimit-reset') || 0);
    if (reset) return `GitHub's public API limit is used up. It resets at ${new Date(reset * 1000).toLocaleTimeString()}.`;
    return "GitHub's public API limit is used up. Try again later.";
  }
  if (res.status === 404) return 'GitHub Releases were not found for this repository.';
  return `GitHub returned status ${res.status}.`;
}

export async function fetchGitHubDownloads(options: { force?: boolean } = {}): Promise<GitHubDownloadsResult> {
  const cache = readCache();
  const cachedHistory = readGitHubDownloadHistory();
  const cacheTime = cache ? new Date(cache.fetchedAt).getTime() : 0;
  if (!options.force && cache && Number.isFinite(cacheTime) && Date.now() - cacheTime < CACHE_TTL_MS) {
    return { stats: buildStats(cache.releases, cache.fetchedAt, 'cache'), history: cachedHistory, error: '' };
  }

  try {
    const res = await fetch(API_URL, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) throw new Error(githubErrorMessage(res));
    const raw = await res.json();
    if (!Array.isArray(raw)) throw new Error('GitHub returned an unexpected release list.');
    const releases = raw.map((r) => normalizeRelease(r as GitHubRawRelease)).filter(Boolean) as GitHubDownloadRelease[];
    const fetchedAt = new Date().toISOString();
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ fetchedAt, releases })); } catch { /* storage can be full or blocked */ }
    const stats = buildStats(releases, fetchedAt, 'github');
    const history = recordHistory(stats);
    return { stats, history, error: '' };
  } catch (e: any) {
    const message = String(e?.message || e || 'Could not reach GitHub.');
    if (cache) {
      return {
        stats: buildStats(cache.releases, cache.fetchedAt, 'cache'),
        history: cachedHistory,
        error: `${message} Showing the last saved GitHub counts.`,
      };
    }
    throw new Error(message);
  }
}
