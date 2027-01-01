// Rating popup helpers: local rating memory and the prefilled GitHub feedback issue.
import { APP_VERSION } from './changelog';

export const FEEDBACK_REPO_OWNER = 'twitchtvchemicalvalleygaming-source';
export const FEEDBACK_REPO = 'modus-feedback';
export const FEEDBACK_REPO_URL = `https://github.com/${FEEDBACK_REPO_OWNER}/${FEEDBACK_REPO}`;
export const RATING_STORAGE_KEY = 'modus.rating.v1';
export const RATING_PROMPTED_KEY = 'modus.rating.prompted.v1';

export const RATING_TAGS = ['Easy to use', 'Fast', 'Great tools', 'Missing a tool', 'Found a bug', 'Hard to learn'] as const;

export type ModusRating = {
  rating: number;
  tags: string[];
  comment: string;
  appVersion: string;
  updatedAt: string;
  sentAt?: string;
};

export type RatingIssue = { title: string; body: string; url: string };

export function ratingWord(rating: number): string {
  if (rating >= 5) return 'Excellent';
  if (rating === 4) return 'Very good';
  if (rating === 3) return 'Good';
  if (rating === 2) return 'Could be better';
  if (rating === 1) return 'Needs work';
  return 'Pick a star rating';
}

export function ratingStars(rating: number): string {
  const n = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}

function platformName(): string {
  try {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    if (/Windows/i.test(ua)) return 'Windows';
    if (/Android/i.test(ua)) return 'Android';
    if (/Mac OS X|Macintosh/i.test(ua)) return 'macOS';
    if (/Linux/i.test(ua)) return 'Linux';
  } catch { /* ignore */ }
  return 'Unknown';
}

export function buildRatingIssue(rating: number, tags: string[], comment: string): RatingIssue {
  const n = Math.max(1, Math.min(5, Math.round(Number(rating) || 0)));
  const cleanComment = comment.trim().slice(0, 2000);
  const lines: string[] = [
    `**My rating:** ${ratingStars(n)} (${n}/5 — ${ratingWord(n)})`,
  ];
  if (tags.length) lines.push(`**Quick tags:** ${tags.join(', ')}`);
  if (cleanComment) lines.push(`**Comment:**\n${cleanComment}`);
  lines.push(`---\n**App:** MODUS v${APP_VERSION}\n**Platform:** ${platformName()}\n**From:** Dashboard rating popup`);
  const body = lines.join('\n\n');
  const title = `Rating ${n}/5 — MODUS v${APP_VERSION}`;
  const url = `${FEEDBACK_REPO_URL}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  return { title, body, url };
}

export function readRating(): ModusRating | null {
  try {
    const raw = localStorage.getItem(RATING_STORAGE_KEY);
    if (!raw) return null;
    const r = JSON.parse(raw);
    const n = Math.round(Number(r?.rating));
    if (!(n >= 1 && n <= 5)) return null;
    return {
      rating: n,
      tags: Array.isArray(r.tags) ? r.tags.filter((t: unknown) => typeof t === 'string').slice(0, 8) : [],
      comment: typeof r.comment === 'string' ? r.comment.slice(0, 2000) : '',
      appVersion: typeof r.appVersion === 'string' ? r.appVersion : '',
      updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : '',
      sentAt: typeof r.sentAt === 'string' ? r.sentAt : undefined,
    };
  } catch {
    return null;
  }
}

export function saveRating(r: ModusRating) {
  try { localStorage.setItem(RATING_STORAGE_KEY, JSON.stringify(r)); } catch { /* storage may be blocked */ }
}

export function markRatingPrompted(version = APP_VERSION) {
  try { localStorage.setItem(RATING_PROMPTED_KEY, version); } catch { /* ignore */ }
}

export function ratingPrompted(version = APP_VERSION): boolean {
  try { return localStorage.getItem(RATING_PROMPTED_KEY) === version; } catch { return true; }
}
