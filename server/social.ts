import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { db, now, uid, parseJson, json, assetRow, logActivity, TMP_DIR } from './db';
import { createAssetFromPath } from './storage';

const env = (k: string) => (process.env[k] || '').trim();
const enc = encodeURIComponent;
const GRAPH_VERSION = () => env('META_GRAPH_VERSION') || 'v27.0';
const PLATFORM_NAMES: Record<string, string> = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram Reels', facebook: 'Facebook Reels', twitch: 'Twitch' };

export type PlatformStatus = {
  id: string;
  name: string;
  color: string;
  mode: 'publish' | 'export_only';
  configured: boolean;
  connected: boolean;
  canPublish: boolean;
  canImport: boolean;
  accountName?: string | null;
  accountId?: string | null;
  connectedAt?: string | null;
  requiredEnv: string[];
  missingEnv: string[];
  setupUrl: string;
  note: string;
  capabilities: string[];
  oauthReady: boolean;
  limitations: string[];
  legacy?: boolean;
};

type AccountRow = {
  platform: string;
  access_token: string | null;
  refresh_token: string | null;
  expires_at: string | null;
  account_id: string | null;
  account_name: string | null;
  scopes: string | null;
  extra: string | null;
  created_at: string;
  updated_at: string;
};

function getAccount(platform: string): AccountRow | null {
  return (db.query('SELECT * FROM social_accounts WHERE platform = ?').get(platform) as AccountRow | null) || null;
}

function saveAccount(platform: string, data: { access_token: string; refresh_token?: string | null; expires_at?: string | null; account_id?: string | null; account_name?: string | null; scopes?: string; extra?: Record<string, any> }) {
  const prev = getAccount(platform);
  const ts = now();
  db.query(`INSERT INTO social_accounts (platform, access_token, refresh_token, expires_at, account_id, account_name, scopes, extra, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(platform) DO UPDATE SET access_token = excluded.access_token, refresh_token = excluded.refresh_token, expires_at = excluded.expires_at, account_id = excluded.account_id, account_name = excluded.account_name, scopes = excluded.scopes, extra = excluded.extra, updated_at = excluded.updated_at`).run(
    platform,
    data.access_token,
    data.refresh_token !== undefined ? data.refresh_token : prev?.refresh_token ?? null,
    data.expires_at !== undefined ? data.expires_at : prev?.expires_at ?? null,
    data.account_id !== undefined ? data.account_id : prev?.account_id ?? null,
    data.account_name !== undefined ? data.account_name : prev?.account_name ?? null,
    data.scopes !== undefined ? data.scopes : prev?.scopes ?? '',
    json(data.extra !== undefined ? { ...parseJson(prev?.extra, {}), ...data.extra } : parseJson(prev?.extra, {})),
    prev?.created_at || ts,
    ts,
  );
}

function updateAccount(platform: string, patch: { access_token?: string; refresh_token?: string | null; expires_at?: string | null; account_name?: string | null; account_id?: string | null; extra?: Record<string, any> }) {
  const prev = getAccount(platform);
  if (!prev) return;
  saveAccount(platform, {
    access_token: patch.access_token ?? prev.access_token ?? '',
    refresh_token: patch.refresh_token !== undefined ? patch.refresh_token : prev.refresh_token,
    expires_at: patch.expires_at !== undefined ? patch.expires_at : prev.expires_at,
    account_id: patch.account_id !== undefined ? patch.account_id : prev.account_id,
    account_name: patch.account_name !== undefined ? patch.account_name : prev.account_name,
    scopes: prev.scopes || '',
    extra: patch.extra !== undefined ? { ...parseJson(prev.extra, {}), ...patch.extra } : parseJson(prev.extra, {}),
  });
}

function missing(keys: string[]): string[] {
  return keys.filter((k) => !env(k));
}

function legacyYouTubeReady(): boolean {
  return Boolean(env('YOUTUBE_CLIENT_ID') && env('YOUTUBE_CLIENT_SECRET') && env('YOUTUBE_REFRESH_TOKEN'));
}

export function socialStatus(): { platforms: PlatformStatus[]; privacyNote: string; graphVersion: string } {
  return {
    graphVersion: GRAPH_VERSION(),
    platforms: [
      {
        id: 'youtube', name: 'YouTube', color: '#ff4d4d', mode: 'publish',
        requiredEnv: ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET'], missingEnv: missing(['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET']),
        configured: missing(['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET']).length === 0,
        ...(() => {
          const acc = getAccount('youtube');
          const connected = Boolean(acc?.access_token || acc?.refresh_token || legacyYouTubeReady());
          return {
            connected, canPublish: connected, canImport: false, oauthReady: missing(['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET']).length === 0,
            accountName: acc?.account_name || (legacyYouTubeReady() ? 'YouTube channel (environment refresh token)' : null),
            accountId: acc?.account_id || null, connectedAt: acc?.created_at || null, legacy: !acc && legacyYouTubeReady(),
          };
        })(),
        setupUrl: 'https://developers.google.com/youtube/v3/guides/uploading_a_video',
        note: 'Real resumable uploads through the YouTube Data API. Connect your channel with Google OAuth, then publish videos with privacy from YOUTUBE_PRIVACY_STATUS (default private).',
        capabilities: ['OAuth channel connection', 'Resumable MP4/WEBM upload', 'Title, description, tags, category', 'Privacy: private / unlisted / public', 'List channel uploads and stream recordings', 'Scheduled local publish'],
        limitations: ['The default Google API quota allows about 100 uploads per day per project.', 'An advanced refresh token from YOUTUBE_REFRESH_TOKEN also works without the Connect button.'],
      },
      {
        id: 'tiktok', name: 'TikTok', color: '#25f4ee', mode: 'publish',
        requiredEnv: ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'], missingEnv: missing(['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET']),
        configured: missing(['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET']).length === 0,
        ...(() => {
          const acc = getAccount('tiktok');
          return { connected: Boolean(acc?.access_token), canPublish: Boolean(acc?.access_token), canImport: false, oauthReady: missing(['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET']).length === 0, accountName: acc?.account_name || null, accountId: acc?.account_id || null, connectedAt: acc?.created_at || null };
        })(),
        setupUrl: 'https://developers.tiktok.com/doc/content-posting-api-get-started',
        note: 'Real Direct Post uploads with FILE_UPLOAD chunks through the TikTok Content Posting API. The app must be approved for the video.publish scope and Direct Post.',
        capabilities: ['OAuth account connection', 'Direct Post video upload (chunks)', 'Caption with hashtags', 'Creator info + privacy check'],
        limitations: ['TikTok app review is required. Unaudited apps can only post to private viewing mode.', 'Your registered redirect URI must be HTTPS, so TikTok OAuth usually needs a public HTTPS tunnel or domain (MODUS_PUBLIC_URL).', 'Video files up to 4 GB; allowed length depends on the creator account.'],
      },
      {
        id: 'instagram', name: 'Instagram Reels', color: '#e1306c', mode: 'publish',
        requiredEnv: ['META_APP_ID', 'META_APP_SECRET'], missingEnv: missing(['META_APP_ID', 'META_APP_SECRET']),
        configured: missing(['META_APP_ID', 'META_APP_SECRET']).length === 0,
        ...(() => {
          const acc = getAccount('instagram');
          const extra = parseJson<any>(acc?.extra, {});
          const ready = Boolean(acc?.access_token && extra.igUserId);
          return { connected: ready, canPublish: ready, canImport: false, oauthReady: missing(['META_APP_ID', 'META_APP_SECRET']).length === 0, accountName: acc?.account_name || null, accountId: acc?.account_id || null, connectedAt: acc?.created_at || null };
        })(),
        setupUrl: 'https://developers.facebook.com/documentation/instagram-platform/content-publishing/resumable-uploads',
        note: 'Real Reels publishing with resumable upload through Facebook Login for Business. Requires a Facebook Page linked to an Instagram professional account and a Meta app with instagram_content_publish access.',
        capabilities: ['OAuth (Facebook Login) connection', 'Resumable local file upload', 'Reels caption', 'Page + Instagram account discovery'],
        limitations: ['Reels: 9:16 recommended, 3 seconds to 15 minutes, 300 MB maximum.', 'Up to 100 API-published posts per 24 hours.', 'App Review / Business Verification is needed to publish for accounts you do not manage. Tokens are long-lived Page tokens; reconnect if Meta revokes them.'],
      },
      {
        id: 'facebook', name: 'Facebook Reels', color: '#1877f2', mode: 'publish',
        requiredEnv: ['META_APP_ID', 'META_APP_SECRET'], missingEnv: missing(['META_APP_ID', 'META_APP_SECRET']),
        configured: missing(['META_APP_ID', 'META_APP_SECRET']).length === 0,
        ...(() => {
          const acc = getAccount('facebook');
          const extra = parseJson<any>(acc?.extra, {});
          const ready = Boolean(acc?.access_token && extra.pageId);
          return { connected: ready, canPublish: ready, canImport: false, oauthReady: missing(['META_APP_ID', 'META_APP_SECRET']).length === 0, accountName: acc?.account_name || null, accountId: acc?.account_id || null, connectedAt: acc?.created_at || null };
        })(),
        setupUrl: 'https://developers.facebook.com/documentation/video-api/guides/reels-publishing',
        note: 'Real Facebook Page Reels publishing with resumable upload through the Graph API. Requires a Meta app with pages_manage_posts and a Facebook Page.',
        capabilities: ['OAuth (Facebook Login) connection', 'Page discovery', 'Resumable Reels upload', 'Title + description'],
        limitations: ['Facebook Pages only (not personal profiles).', 'Reels must be 3 to 90 seconds long and are limited to 30 API posts per 24 hours.', 'App Review may be needed for Pages you do not manage.'],
      },
      {
        id: 'twitch', name: 'Twitch', color: '#9146ff', mode: 'export_only',
        requiredEnv: ['TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET'], missingEnv: missing(['TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET']),
        configured: missing(['TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET']).length === 0,
        ...(() => {
          const acc = getAccount('twitch');
          return { connected: Boolean(acc?.access_token), canPublish: false, canImport: Boolean(acc?.access_token), oauthReady: missing(['TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET']).length === 0, accountName: acc?.account_name || null, accountId: acc?.account_id || null, connectedAt: acc?.created_at || null };
        })(),
        setupUrl: 'https://dev.twitch.tv/docs/api/reference/videos',
        note: 'Twitch does not offer general third-party video publishing. Connect Twitch to list your past broadcasts with the official API, import clips, and pull recordings through the optional local yt-dlp tool. Use Auto Clipper and the Export Kit for manual uploads.',
        capabilities: ['OAuth connection', 'List past broadcasts (VODs) with the official API', 'List recent channel clips', 'Import clip MP4 into the library', 'Download recordings with optional local yt-dlp', 'Export Kit for manual upload'],
        limitations: ['Clip download through the official API needs channel/editor rights on the channel (scope channel:manage:clips or editor:manage:clips).', 'Twitch has no official API to download past broadcasts. MODUS lists them with the official API and downloads them only with yt-dlp installed on this PC; you can also download them from the Twitch Video Producer dashboard and upload the file.', 'Past broadcasts expire after the channel retention period. Subscriber-only VODs cannot be fetched by download tools.', 'Direct publishing to Twitch stays disabled; MODUS prepares clips and captions for manual upload.'],
      },
    ],
    privacyNote: 'MODUS connects only through official platform APIs. An account shows Connected only after a real OAuth token exchange succeeds. Tokens stay on this computer in the workspace database and are never sent to the browser. Nothing is published unless a platform API confirms it.',
  };
}

// ---------- HTTP helpers ----------

async function httpJson(url: string, opts: RequestInit = {}, timeoutMs = 30000): Promise<{ ok: boolean; status: number; data: any; text: string }> {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  let data: any = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
  return { ok: res.ok, status: res.status, data, text };
}

function apiError(label: string, r: { status: number; data: any; text: string }): string {
  const detail = r.data?.error?.message || r.data?.error_description || r.data?.error?.error_description ||
    (typeof r.data?.error === 'string' ? r.data.error : '') || r.data?.message || (r.text || '').slice(0, 240);
  return `${label} (${r.status}): ${detail || 'unknown error'}`;
}

function expiresIso(seconds: number | string | undefined | null): string {
  const s = Number(seconds);
  return new Date(Date.now() + (Number.isFinite(s) && s > 0 ? s : 3600) * 1000).toISOString();
}

type PageInfo = { id: string; name: string; access_token?: string; instagram_business_account?: { id: string; username?: string } };

async function fetchMetaPages(userToken: string): Promise<PageInfo[]> {
  const ver = GRAPH_VERSION();
  const r = await httpJson(`https://graph.facebook.com/${ver}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=100&access_token=${enc(userToken)}`);
  if (!r.ok) throw new Error(apiError('Facebook Page lookup failed', r));
  return Array.isArray(r.data?.data) ? r.data.data : [];
}

// ---------- OAuth start ----------

export function createOAuthStart(platformRaw: string, origin: string): { url: string; redirectUri: string } {
  const platform = String(platformRaw || '').toLowerCase();
  const name = PLATFORM_NAMES[platform];
  if (!name) throw new Error('Unknown platform.');
  const st = socialStatus().platforms.find((p) => p.id === platform)!;
  if (!st.configured) throw new Error(`Set ${st.missingEnv.join(', ')} in the server environment (.env) first, then restart MODUS.`);
  const base = (origin || env('MODUS_PUBLIC_URL') || 'http://127.0.0.1:8787').replace(/\/+$/, '');
  const redirectUri = `${base}/api/social/oauth/${platform}/callback`;
  const state = uid('st_') + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  db.query('DELETE FROM oauth_states WHERE created_at < ?').run(new Date(Date.now() - 30 * 60 * 1000).toISOString());
  db.query('INSERT INTO oauth_states (state, platform, origin, user_id, created_at) VALUES (?, ?, ?, ?, ?)').run(state, platform, base, null, now());
  let url = '';
  if (platform === 'youtube') {
    const scope = 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly';
    url = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${enc(env('YOUTUBE_CLIENT_ID'))}&redirect_uri=${enc(redirectUri)}&response_type=code&scope=${enc(scope)}&access_type=offline&prompt=consent&include_granted_scopes=true&state=${enc(state)}`;
  } else if (platform === 'tiktok') {
    url = `https://www.tiktok.com/v2/auth/authorize/?client_key=${enc(env('TIKTOK_CLIENT_KEY'))}&scope=${enc('user.info.basic,video.publish')}&redirect_uri=${enc(redirectUri)}&state=${enc(state)}&response_type=code`;
  } else if (platform === 'instagram' || platform === 'facebook') {
    const scope = platform === 'instagram'
      ? 'pages_show_list,pages_read_engagement,instagram_basic,instagram_content_publish'
      : 'pages_show_list,pages_read_engagement,pages_manage_posts';
    url = `https://www.facebook.com/${GRAPH_VERSION()}/dialog/oauth?client_id=${enc(env('META_APP_ID'))}&redirect_uri=${enc(redirectUri)}&state=${enc(state)}&response_type=code&scope=${enc(scope)}`;
  } else if (platform === 'twitch') {
    url = `https://id.twitch.tv/oauth2/authorize?client_id=${enc(env('TWITCH_CLIENT_ID'))}&redirect_uri=${enc(redirectUri)}&response_type=code&scope=${enc('channel:manage:clips editor:manage:clips')}&state=${enc(state)}&force_verify=true`;
  }
  return { url, redirectUri };
}

// ---------- OAuth callback ----------

export async function handleOAuthCallback(platformRaw: string, code: string, state: string): Promise<{ platform: string; accountName: string }> {
  const platform = String(platformRaw || '').toLowerCase();
  const name = PLATFORM_NAMES[platform];
  if (!name) throw new Error('Unknown platform.');
  if (!code) throw new Error('The platform did not return an authorization code. Try connecting again.');
  const st = db.query('SELECT * FROM oauth_states WHERE state = ?').get(state) as any;
  if (!st || st.platform !== platform) throw new Error('The sign-in request is unknown or expired. Start the connection again from Social Publisher.');
  const age = Date.now() - new Date(st.created_at).getTime();
  db.query('DELETE FROM oauth_states WHERE state = ?').run(state);
  if (!Number.isFinite(age) || age > 15 * 60 * 1000) throw new Error('The sign-in request expired after 15 minutes. Start the connection again.');
  const redirectUri = `${st.origin || env('MODUS_PUBLIC_URL') || 'http://127.0.0.1:8787'}/api/social/oauth/${platform}/callback`;
  const status = socialStatus().platforms.find((p) => p.id === platform)!;
  if (!status.configured) throw new Error(`Set ${status.missingEnv.join(', ')} in the server environment (.env) first.`);

  let accountName = name;
  let accountId: string | null = null;
  if (platform === 'youtube') {
    const r = await httpJson('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: env('YOUTUBE_CLIENT_ID'), client_secret: env('YOUTUBE_CLIENT_SECRET'), redirect_uri: redirectUri, grant_type: 'authorization_code' }).toString(),
    });
    if (!r.ok || !r.data?.access_token) throw new Error(apiError('YouTube sign-in failed', r));
    const token = String(r.data.access_token);
    let channelTitle = 'YouTube channel';
    try {
      const c = await httpJson('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { Authorization: `Bearer ${token}` } });
      const item = Array.isArray(c.data?.items) ? c.data.items[0] : null;
      if (item) { channelTitle = item.snippet?.title || channelTitle; accountId = item.id || null; }
    } catch { /* channel name is optional */ }
    accountName = channelTitle;
    saveAccount('youtube', { access_token: token, refresh_token: r.data.refresh_token || undefined, expires_at: expiresIso(r.data.expires_in), account_id: accountId, account_name: accountName, scopes: String(r.data.scope || '') });
  } else if (platform === 'tiktok') {
    const r = await httpJson('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' },
      body: new URLSearchParams({ client_key: env('TIKTOK_CLIENT_KEY'), client_secret: env('TIKTOK_CLIENT_SECRET'), code, grant_type: 'authorization_code', redirect_uri: redirectUri }).toString(),
    });
    if (!r.ok || !r.data?.access_token) throw new Error(apiError('TikTok sign-in failed', r));
    const token = String(r.data.access_token);
    accountId = r.data.open_id ? String(r.data.open_id) : null;
    try {
      const u = await httpJson('https://open.tiktokapis.com/v2/user/info/?fields=display_name,username,open_id', { headers: { Authorization: `Bearer ${token}` } });
      const info = u.data?.data?.user;
      if (info) { accountName = info.display_name || info.username || 'TikTok account'; accountId = info.open_id || accountId; }
      const errCode = u.data?.error?.code;
      if (errCode && errCode !== 'ok') throw new Error(u.data.error.message || errCode);
    } catch (e: any) {
      if (!accountName || accountName === name) throw new Error(`TikTok connected but account info failed: ${e?.message || e}. Check that the app has the user.info.basic scope.`);
    }
    saveAccount('tiktok', { access_token: token, refresh_token: r.data.refresh_token || null, expires_at: expiresIso(r.data.expires_in), account_id: accountId, account_name: accountName || 'TikTok account', scopes: String(r.data.scope || ''), extra: { openId: accountId } });
  } else if (platform === 'instagram' || platform === 'facebook') {
    const ver = GRAPH_VERSION();
    const basic = await httpJson(`https://graph.facebook.com/${ver}/oauth/access_token?client_id=${enc(env('META_APP_ID'))}&redirect_uri=${enc(redirectUri)}&client_secret=${enc(env('META_APP_SECRET'))}&code=${enc(code)}`);
    if (!basic.ok || !basic.data?.access_token) throw new Error(apiError('Meta sign-in failed', basic));
    let userToken = String(basic.data.access_token);
    // Exchange for a long-lived user token when possible, so Page tokens stay valid.
    try {
      const ll = await httpJson(`https://graph.facebook.com/${ver}/oauth/access_token?grant_type=fb_exchange_token&client_id=${enc(env('META_APP_ID'))}&client_secret=${enc(env('META_APP_SECRET'))}&fb_exchange_token=${enc(userToken)}`);
      if (ll.ok && ll.data?.access_token) userToken = String(ll.data.access_token);
    } catch { /* keep the short-lived token */ }
    const pages = await fetchMetaPages(userToken);
    if (!pages.length) throw new Error('No Facebook Page is available for this Meta account. Instagram and Facebook Reels publishing needs a Facebook Page you manage.');
    const preferred = env('META_PAGE_ID');
    if (platform === 'instagram') {
      const page = pages.find((p) => p.instagram_business_account && p.instagram_business_account.id && (!preferred || p.id === preferred)) || pages.find((p) => p.instagram_business_account && p.instagram_business_account.id);
      if (!page || !page.instagram_business_account) throw new Error('No Instagram professional account is linked to your Facebook Pages. Link an Instagram professional account to a Page, then connect again.');
      const ig = page.instagram_business_account;
      accountName = ig.username ? `@${ig.username}` : page.name;
      accountId = ig.id;
      saveAccount('instagram', { access_token: String(page.access_token || userToken), refresh_token: null, expires_at: null, account_id: accountId, account_name: accountName, scopes: 'instagram_basic,instagram_content_publish,pages_read_engagement', extra: { pageId: page.id, pageName: page.name, igUserId: ig.id, igUsername: ig.username || null } });
      logActivity(st.user_id || null, 'social.connect', `Connected Instagram Reels account ${accountName}.`);
    } else {
      const page = pages.find((p) => !preferred || p.id === preferred) || pages[0];
      accountName = page.name;
      accountId = page.id;
      saveAccount('facebook', { access_token: String(page.access_token || userToken), refresh_token: null, expires_at: null, account_id: accountId, account_name: accountName, scopes: 'pages_manage_posts,pages_read_engagement,pages_show_list', extra: { pageId: page.id, pageName: page.name } });
      logActivity(st.user_id || null, 'social.connect', `Connected Facebook Page ${accountName}.`);
    }
  } else if (platform === 'twitch') {
    const r = await httpJson('https://id.twitch.tv/oauth2/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: env('TWITCH_CLIENT_ID'), client_secret: env('TWITCH_CLIENT_SECRET'), code, grant_type: 'authorization_code', redirect_uri: redirectUri }).toString(),
    });
    if (!r.ok || !r.data?.access_token) throw new Error(apiError('Twitch sign-in failed', r));
    const token = String(r.data.access_token);
    const u = await httpJson('https://api.twitch.tv/helix/users', { headers: { Authorization: `Bearer ${token}`, 'Client-Id': env('TWITCH_CLIENT_ID') } });
    if (!u.ok) throw new Error(apiError('Twitch user lookup failed', u));
    const user = Array.isArray(u.data?.data) ? u.data.data[0] : null;
    accountId = user?.id || null;
    accountName = user ? `${user.display_name} (@${user.login})` : 'Twitch account';
    saveAccount('twitch', { access_token: token, refresh_token: r.data.refresh_token || null, expires_at: expiresIso(r.data.expires_in), account_id: accountId, account_name: accountName, scopes: String(r.data.scope || 'channel:manage:clips editor:manage:clips'), extra: { userId: accountId, login: user?.login || null } });
  }

  if (platform === 'youtube' || platform === 'tiktok' || platform === 'twitch') logActivity(st.user_id || null, 'social.connect', `Connected ${name} account ${accountName}.`);
  return { platform, accountName };
}

export function disconnectPlatform(platformRaw: string): void {
  const platform = String(platformRaw || '').toLowerCase();
  if (!PLATFORM_NAMES[platform]) throw new Error('Unknown platform.');
  db.query('DELETE FROM social_accounts WHERE platform = ?').run(platform);
  db.query('DELETE FROM oauth_states WHERE platform = ?').run(platform);
  logActivity(null, 'social.disconnect', `Disconnected ${PLATFORM_NAMES[platform]}.`);
}

// ---------- Token refresh ----------

function needsRefresh(row: AccountRow): boolean {
  if (!row.expires_at) return false;
  const t = new Date(row.expires_at).getTime();
  return Number.isFinite(t) && t < Date.now() + 2 * 60 * 1000;
}

let legacyYt: { token: string; expiresAt: number } | null = null;

async function getAccessToken(platform: string): Promise<{ token: string; row: AccountRow }> {
  const name = PLATFORM_NAMES[platform] || platform;
  if (platform === 'youtube') {
    const acc = getAccount('youtube');
    if (acc && acc.access_token && !needsRefresh(acc)) return { token: acc.access_token, row: acc };
    if (acc && acc.refresh_token) return { token: await refreshAccount(acc), row: getAccount('youtube')! };
    if (legacyYouTubeReady()) {
      if (legacyYt && legacyYt.expiresAt > Date.now() + 60 * 1000) {
        return { token: legacyYt.token, row: { platform: 'youtube', access_token: legacyYt.token, refresh_token: env('YOUTUBE_REFRESH_TOKEN'), expires_at: new Date(legacyYt.expiresAt).toISOString(), account_id: null, account_name: 'YouTube channel (environment refresh token)', scopes: null, extra: null, created_at: now(), updated_at: now() } };
      }
      const r = await httpJson('https://oauth2.googleapis.com/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: env('YOUTUBE_CLIENT_ID'), client_secret: env('YOUTUBE_CLIENT_SECRET'), refresh_token: env('YOUTUBE_REFRESH_TOKEN'), grant_type: 'refresh_token' }).toString(),
      });
      if (!r.ok || !r.data?.access_token) throw new Error(apiError('YouTube token refresh failed', r));
      legacyYt = { token: String(r.data.access_token), expiresAt: Date.now() + (Number(r.data.expires_in) || 3600) * 1000 };
      return { token: legacyYt.token, row: { platform: 'youtube', access_token: legacyYt.token, refresh_token: env('YOUTUBE_REFRESH_TOKEN'), expires_at: new Date(legacyYt.expiresAt).toISOString(), account_id: null, account_name: 'YouTube channel (environment refresh token)', scopes: null, extra: null, created_at: now(), updated_at: now() } };
    }
    throw new Error('YouTube is not connected. Use Connect on Social Publisher, or set YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET and YOUTUBE_REFRESH_TOKEN in .env.');
  }
  const acc = getAccount(platform);
  if (!acc || !acc.access_token) throw new Error(`${name} is not connected. Use Connect on Social Publisher first.`);
  if (platform === 'meta' || platform === 'instagram' || platform === 'facebook') return { token: acc.access_token, row: acc };
  if (needsRefresh(acc)) {
    if (!acc.refresh_token) throw new Error(`${name} access expired and no refresh token is stored. Reconnect the account.`);
    return { token: await refreshAccount(acc), row: getAccount(platform)! };
  }
  return { token: acc.access_token, row: acc };
}

async function refreshAccount(acc: AccountRow): Promise<string> {
  const platform = acc.platform;
  let r: { ok: boolean; status: number; data: any; text: string };
  if (platform === 'youtube') {
    r = await httpJson('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: env('YOUTUBE_CLIENT_ID'), client_secret: env('YOUTUBE_CLIENT_SECRET'), refresh_token: acc.refresh_token || '', grant_type: 'refresh_token' }).toString(),
    });
  } else if (platform === 'tiktok') {
    r = await httpJson('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' },
      body: new URLSearchParams({ client_key: env('TIKTOK_CLIENT_KEY'), client_secret: env('TIKTOK_CLIENT_SECRET'), refresh_token: acc.refresh_token || '', grant_type: 'refresh_token' }).toString(),
    });
  } else if (platform === 'twitch') {
    r = await httpJson('https://id.twitch.tv/oauth2/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: env('TWITCH_CLIENT_ID'), client_secret: env('TWITCH_CLIENT_SECRET'), refresh_token: acc.refresh_token || '', grant_type: 'refresh_token' }).toString(),
    });
  } else {
    throw new Error('This platform token cannot be refreshed automatically. Reconnect the account.');
  }
  if (!r.ok || !r.data?.access_token) throw new Error(apiError(`${PLATFORM_NAMES[platform] || platform} token refresh failed`, r));
  updateAccount(platform, {
    access_token: String(r.data.access_token),
    refresh_token: r.data.refresh_token ? String(r.data.refresh_token) : undefined,
    expires_at: expiresIso(r.data.expires_in),
  });
  return String(r.data.access_token);
}

// ---------- Connection test ----------

export async function testPlatform(platformRaw: string): Promise<{ ok: boolean; message: string; accountName?: string }> {
  const platform = String(platformRaw || '').toLowerCase();
  const name = PLATFORM_NAMES[platform];
  if (!name) return { ok: false, message: 'Unknown platform.' };
  try {
    const { token, row } = await getAccessToken(platform);
    if (platform === 'youtube') {
      const r = await httpJson('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error(apiError('YouTube check failed', r));
      const item = Array.isArray(r.data?.items) ? r.data.items[0] : null;
      if (item) {
        const title = item.snippet?.title || 'YouTube channel';
        if (getAccount('youtube')) updateAccount('youtube', { account_name: title, account_id: item.id || undefined });
        return { ok: true, accountName: title, message: `Connected to YouTube channel "${title}".` };
      }
      return { ok: true, accountName: row.account_name || undefined, message: 'YouTube token is valid. No channel was returned (does this Google account have a YouTube channel?).' };
    }
    if (platform === 'tiktok') {
      const r = await httpJson('https://open.tiktokapis.com/v2/user/info/?fields=display_name,username', { headers: { Authorization: `Bearer ${token}` } });
      const errCode = r.data?.error?.code;
      if (!r.ok || (errCode && errCode !== 'ok')) throw new Error(r.data?.error?.message || apiError('TikTok check failed', r));
      const info = r.data?.data?.user;
      const title = info?.display_name || info?.username || row.account_name || 'TikTok account';
      updateAccount('tiktok', { account_name: title });
      return { ok: true, accountName: title, message: `Connected to TikTok account "${title}".` };
    }
    if (platform === 'instagram') {
      const ver = GRAPH_VERSION();
      const extra = parseJson<any>(row.extra, {});
      const r = await httpJson(`https://graph.facebook.com/${ver}/${enc(String(extra.igUserId))}?fields=username,name&access_token=${enc(token)}`);
      if (!r.ok) throw new Error(apiError('Instagram check failed', r));
      const title = r.data?.username ? `@${r.data.username}` : row.account_name || 'Instagram account';
      updateAccount('instagram', { account_name: title });
      return { ok: true, accountName: title, message: `Connected to Instagram account ${title}${extra.pageName ? ` via Page "${extra.pageName}"` : ''}.` };
    }
    if (platform === 'facebook') {
      const ver = GRAPH_VERSION();
      const extra = parseJson<any>(row.extra, {});
      const r = await httpJson(`https://graph.facebook.com/${ver}/${enc(String(extra.pageId))}?fields=name&access_token=${enc(token)}`);
      if (!r.ok) throw new Error(apiError('Facebook check failed', r));
      const title = r.data?.name || row.account_name || 'Facebook Page';
      updateAccount('facebook', { account_name: title });
      return { ok: true, accountName: title, message: `Connected to Facebook Page "${title}".` };
    }
    if (platform === 'twitch') {
      const r = await httpJson('https://api.twitch.tv/helix/users', { headers: { Authorization: `Bearer ${token}`, 'Client-Id': env('TWITCH_CLIENT_ID') } });
      if (!r.ok) throw new Error(apiError('Twitch check failed', r));
      const user = Array.isArray(r.data?.data) ? r.data.data[0] : null;
      const title = user ? `${user.display_name} (@${user.login})` : row.account_name || 'Twitch account';
      updateAccount('twitch', { account_name: title });
      return { ok: true, accountName: title, message: `Connected to Twitch account ${title}.` };
    }
    return { ok: false, message: 'Unknown platform.' };
  } catch (e: any) {
    return { ok: false, message: String(e?.message || e || 'Connection test failed.') };
  }
}

// ---------- Twitch clip import ----------

async function twitchHelix(path: string, token: string): Promise<{ ok: boolean; status: number; data: any; text: string }> {
  return httpJson(`https://api.twitch.tv/helix/${path}`, { headers: { Authorization: `Bearer ${token}`, 'Client-Id': env('TWITCH_CLIENT_ID') } });
}

export async function listTwitchClips(): Promise<{ clips: { id: string; title: string; url: string; thumbnailUrl: string; viewCount: number; duration: number; createdAt: string; creatorName: string }[]; accountName?: string }> {
  const { token, row } = await getAccessToken('twitch');
  if (!env('TWITCH_CLIENT_ID')) throw new Error('TWITCH_CLIENT_ID is not configured on the server.');
  const extra = parseJson<any>(row.extra, {});
  const myId = extra.userId || row.account_id;
  let broadcasterId = myId;
  const channelLogin = env('TWITCH_CHANNEL_LOGIN');
  if (channelLogin) {
    const u = await twitchHelix(`users?login=${enc(channelLogin)}`, token);
    if (!u.ok) throw new Error(apiError('Twitch channel lookup failed', u));
    const user = Array.isArray(u.data?.data) ? u.data.data[0] : null;
    if (!user) throw new Error(`Twitch channel "${channelLogin}" was not found. Check TWITCH_CHANNEL_LOGIN.`);
    broadcasterId = user.id;
  }
  if (!broadcasterId) throw new Error('Twitch account id is missing. Reconnect Twitch.');
  const r = await twitchHelix(`clips?broadcaster_id=${enc(String(broadcasterId))}&first=20`, token);
  if (!r.ok) throw new Error(apiError('Twitch clip list failed', r));
  const clips = (Array.isArray(r.data?.data) ? r.data.data : []).map((c: any) => ({
    id: String(c.id), title: String(c.title || 'Twitch clip'), url: String(c.url || ''), thumbnailUrl: String(c.thumbnail_url || '').replace('%{width}', '320').replace('%{height}', '180'),
    viewCount: Number(c.view_count || 0), duration: Number(c.duration || 0), createdAt: c.created_at || '', creatorName: c.creator_name || '',
  }));
  return { clips, accountName: row.account_name || undefined };
}

export async function importTwitchClip(clipIdRaw: string, userId: string | null, projectId?: string | null): Promise<{ asset: any }> {
  const clipId = String(clipIdRaw || '').trim();
  if (!clipId) throw new Error('Choose a Twitch clip to import.');
  const { token, row } = await getAccessToken('twitch');
  if (!env('TWITCH_CLIENT_ID')) throw new Error('TWITCH_CLIENT_ID is not configured on the server.');
  const extra = parseJson<any>(row.extra, {});
  const editorId = extra.userId || row.account_id;
  if (!editorId) throw new Error('Twitch account id is missing. Reconnect Twitch.');
  let broadcasterId = editorId;
  const channelLogin = env('TWITCH_CHANNEL_LOGIN');
  if (channelLogin) {
    const u = await twitchHelix(`users?login=${enc(channelLogin)}`, token);
    if (!u.ok) throw new Error(apiError('Twitch channel lookup failed', u));
    const user = Array.isArray(u.data?.data) ? u.data.data[0] : null;
    if (!user) throw new Error(`Twitch channel "${channelLogin}" was not found.`);
    broadcasterId = user.id;
  }
  const metaRes = await twitchHelix(`clips?id=${enc(clipId)}`, token);
  if (!metaRes.ok) throw new Error(apiError('Twitch clip lookup failed', metaRes));
  const meta = Array.isArray(metaRes.data?.data) ? metaRes.data.data[0] : null;
  const dl = await twitchHelix(`clips/downloads?broadcaster_id=${enc(String(broadcasterId))}&editor_id=${enc(String(editorId))}&clip_id=${enc(clipId)}`, token);
  if (!dl.ok) throw new Error(`${apiError('Twitch refused the clip download', dl)}. The connected account must be the channel broadcaster or an editor for that channel.`);
  const item = Array.isArray(dl.data?.data) ? dl.data.data[0] : null;
  const downloadUrl = item?.landscape_download_url || item?.portrait_download_url || '';
  if (!downloadUrl) throw new Error('Twitch did not return a download URL for this clip. It may still be processing or the account lacks rights.');
  let fileRes = await fetch(downloadUrl, { signal: AbortSignal.timeout(5 * 60 * 1000) });
  if (!fileRes.ok) fileRes = await fetch(downloadUrl, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5 * 60 * 1000) });
  if (!fileRes.ok) throw new Error(`Clip download failed (${fileRes.status}). The temporary Twitch URL may have expired. Try again.`);
  if (!existsSync(TMP_DIR)) mkdirSync(TMP_DIR, { recursive: true });
  const tmp = join(TMP_DIR, `twitch_${uid()}.mp4`);
  try {
    const bytes = new Uint8Array(await fileRes.arrayBuffer());
    if (!bytes.byteLength) throw new Error('Twitch returned an empty clip file.');
    await Bun.write(tmp, bytes);
    const title = String(meta?.title || 'Twitch clip').slice(0, 150);
    const asset = await createAssetFromPath(tmp, {
      name: `Twitch — ${title}.mp4`, kind: 'video', mime: 'video/mp4', ext: 'mp4', projectId: projectId || null, ownerId: userId,
      tags: ['twitch', 'clip', 'imported'], source: 'twitch-import',
      meta: { twitchClipId: clipId, twitchUrl: meta?.url || null, creator: meta?.creator_name || null, duration: meta?.duration ? Number(meta.duration) : undefined, viewCount: meta?.view_count ? Number(meta.view_count) : undefined, engine: 'Twitch Helix clip import' },
    });
    logActivity(userId, 'social.twitch_import', `Imported Twitch clip "${title}" into the library.`);
    return { asset };
  } finally {
    try { if (existsSync(tmp)) unlinkSync(tmp); } catch { }
  }
}

// ---------- Stream recording lists (official APIs) ----------

function parseIsoDuration(iso: string): number {
  const m = String(iso || '').match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (!m) return 0;
  return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
}

function parseTwitchDuration(raw: string): number {
  const m = String(raw || '').match(/^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
  if (!m) return 0;
  return Number(m[1] || 0) * 86400 + Number(m[2] || 0) * 3600 + Number(m[3] || 0) * 60 + Number(m[4] || 0);
}

export type YouTubeRecording = { id: string; title: string; url: string; thumbnailUrl: string; duration: number; publishedAt: string; wasLive: boolean };

// Lists the connected channel's uploads (stream recordings are uploads with live metadata) via the YouTube Data API.
// Official download: none. The actual file comes from the optional local yt-dlp tool in recording-import.ts.
export async function listYouTubeRecordings(limitRaw = 30): Promise<{ videos: YouTubeRecording[]; accountName?: string | null; note: string }> {
  const limit = Math.max(1, Math.min(50, Math.floor(Number(limitRaw) || 30)));
  const { token, row } = await getAccessToken('youtube');
  const auth = { headers: { Authorization: `Bearer ${token}` } };
  const ch = await httpJson('https://www.googleapis.com/youtube/v3/channels?part=contentDetails,snippet&mine=true', auth);
  if (!ch.ok) {
    const reason = String(ch.data?.error?.errors?.[0]?.reason || '');
    if (ch.status === 403 && /insufficient|forbidden|accessNotConfigured/i.test(reason + ch.text)) {
      throw new Error('YouTube did not let MODUS read your uploads. Reconnect YouTube with Connect on Social Publisher (it asks for the youtube.readonly scope). If you use YOUTUBE_REFRESH_TOKEN, issue it with the youtube.readonly scope.');
    }
    throw new Error(apiError('YouTube channel lookup failed', ch));
  }
  const item = Array.isArray(ch.data?.items) ? ch.data.items[0] : null;
  const uploads = item?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) throw new Error('No YouTube channel was found for this Google account. Create a channel on YouTube, then try again.');
  const accountName = item?.snippet?.title || row.account_name || null;
  const pl = await httpJson(`https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&playlistId=${enc(String(uploads))}&maxResults=50`, auth);
  if (!pl.ok) throw new Error(apiError('YouTube uploads list failed', pl));
  const ids: string[] = (Array.isArray(pl.data?.items) ? pl.data.items : []).map((x: any) => x?.contentDetails?.videoId).filter(Boolean);
  if (!ids.length) return { videos: [], accountName, note: 'No uploads were returned for this channel.' };
  const vid = await httpJson(`https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,liveStreamingDetails&id=${enc(ids.slice(0, 50).join(','))}&maxResults=50`, auth);
  if (!vid.ok) throw new Error(apiError('YouTube recording details failed', vid));
  const videos: YouTubeRecording[] = (Array.isArray(vid.data?.items) ? vid.data.items : []).map((v: any) => ({
    id: String(v.id), title: String(v.snippet?.title || 'YouTube video'), url: `https://www.youtube.com/watch?v=${v.id}`,
    thumbnailUrl: String(v.snippet?.thumbnails?.medium?.url || v.snippet?.thumbnails?.default?.url || ''),
    duration: parseIsoDuration(String(v.contentDetails?.duration || '')),
    publishedAt: String(v.snippet?.publishedAt || ''),
    wasLive: Boolean(v.liveStreamingDetails?.actualStartTime),
  })).filter((v: YouTubeRecording) => v.id && v.duration > 0);
  videos.sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)));
  return { videos: videos.slice(0, limit), accountName, note: 'Listed with the YouTube Data API. Stream recordings show a LIVE badge.' };
}

export type TwitchVideo = { id: string; title: string; url: string; thumbnailUrl: string; duration: number; createdAt: string; viewCount: number; type: string };

// Lists the connected channel's past broadcasts via the official Twitch Helix Get Videos endpoint (type=archive).
export async function listTwitchVideos(limitRaw = 30): Promise<{ videos: TwitchVideo[]; accountName?: string; channelLogin?: string | null; note: string }> {
  const limit = Math.max(1, Math.min(100, Math.floor(Number(limitRaw) || 30)));
  const { token, row } = await getAccessToken('twitch');
  if (!env('TWITCH_CLIENT_ID')) throw new Error('TWITCH_CLIENT_ID is not configured on the server.');
  const extra = parseJson<any>(row.extra, {});
  let channelLogin: string | null = env('TWITCH_CHANNEL_LOGIN') || extra.login || null;
  let userId = extra.userId || row.account_id || null;
  if (env('TWITCH_CHANNEL_LOGIN')) {
    const u = await twitchHelix(`users?login=${enc(env('TWITCH_CHANNEL_LOGIN'))}`, token);
    if (!u.ok) throw new Error(apiError('Twitch channel lookup failed', u));
    const user = Array.isArray(u.data?.data) ? u.data.data[0] : null;
    if (!user) throw new Error(`Twitch channel "${env('TWITCH_CHANNEL_LOGIN')}" was not found. Check TWITCH_CHANNEL_LOGIN.`);
    userId = user.id || userId;
    channelLogin = user.login || channelLogin;
  }
  if (!userId) throw new Error('Twitch account id is missing. Reconnect Twitch.');
  const r = await twitchHelix(`videos?user_id=${enc(String(userId))}&type=archive&first=${limit}`, token);
  if (!r.ok) throw new Error(apiError('Twitch past-broadcast list failed', r));
  const videos: TwitchVideo[] = (Array.isArray(r.data?.data) ? r.data.data : []).map((v: any) => ({
    id: String(v.id), title: String(v.title || 'Twitch stream'), url: String(v.url || `https://www.twitch.tv/videos/${v.id}`),
    thumbnailUrl: String(v.thumbnail_url || '').replace('%{width}', '440').replace('%{height}', '248'),
    duration: parseTwitchDuration(String(v.duration || '')), createdAt: String(v.created_at || ''), viewCount: Number(v.view_count || 0), type: String(v.type || 'archive'),
  })).filter((v: TwitchVideo) => v.id);
  return { videos, accountName: row.account_name || undefined, channelLogin, note: 'Listed with the official Twitch Helix API (past broadcasts). Twitch has no API to download VODs; MODUS downloads the file with the optional local yt-dlp tool.' };
}

// ---------- Publishing ----------

type PostRow = any;

function readSlice(path: string, start: number, length: number): Uint8Array<ArrayBuffer> {
  const fd = openSync(path, 'r');
  try {
    const buf = Buffer.allocUnsafe(length);
    const read = readSync(fd, buf, 0, length, start);
    // Copy into a fresh ArrayBuffer so the bytes can be used directly as a fetch body.
    return new Uint8Array(buf.subarray(0, read));
  } finally {
    closeSync(fd);
  }
}

function captionFor(post: PostRow): string {
  const hashtags: string[] = parseJson(post.hashtags, []);
  const body = [post.title || '', post.description || ''].filter(Boolean).join('\n\n');
  return `${body}${hashtags.length ? '\n\n' + hashtags.join(' ') : ''}`.trim();
}

async function uploadToYouTube(token: string, post: PostRow, asset: any): Promise<{ id: string; url: string; title: string; privacyStatus: string }> {
  if (!asset || !existsSync(asset.path)) throw new Error('The post has no video file to upload.');
  const size = statSync(asset.path).size;
  const privacyRaw = (env('YOUTUBE_PRIVACY_STATUS') || 'private').toLowerCase();
  const privacyStatus = ['private', 'unlisted', 'public'].includes(privacyRaw) ? privacyRaw : 'private';
  const hashtags: string[] = parseJson(post.hashtags, []);
  const description = captionFor(post).slice(0, 4900);
  const snippet = {
    title: String(post.title || 'MODUS upload').slice(0, 95),
    description,
    tags: hashtags.map((h) => String(h).replace(/^#/, '')).slice(0, 15),
    categoryId: env('YOUTUBE_CATEGORY_ID') || '10',
  };
  const metadata = { snippet, status: { privacyStatus, selfDeclaredMadeForKids: false } };
  // Use a plain fetch for init so the resumable Location response header is available.
  const initRes = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Length': String(size), 'X-Upload-Content-Type': asset.mime || 'video/mp4',
    },
    body: JSON.stringify(metadata),
    signal: AbortSignal.timeout(45000),
  });
  if (!initRes.ok) {
    const text = await initRes.text();
    throw new Error(`YouTube upload session failed (${initRes.status}): ${text.slice(0, 300)}`);
  }
  const sessionUrl = initRes.headers.get('location');
  if (!sessionUrl) throw new Error('YouTube did not return a resumable upload URL.');
  const chunkSize = 8 * 1024 * 1024;
  let offset = 0;
  let last: any = null;
  while (offset < size) {
    const len = Math.min(chunkSize, size - offset);
    const body = readSlice(asset.path, offset, len);
    const res = await fetch(sessionUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`, 'Content-Type': asset.mime || 'video/mp4',
        'Content-Length': String(len), 'Content-Range': `bytes ${offset}-${offset + len - 1}/${size}`,
      },
      body,
      signal: AbortSignal.timeout(15 * 60 * 1000),
    });
    if (res.status === 308) {
      offset += len;
      continue;
    }
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data.id) {
      throw new Error(`YouTube upload failed (${res.status}): ${data?.error?.message || 'unknown error'}`);
    }
    last = data;
    break;
  }
  if (!last?.id) throw new Error('YouTube upload did not return a video id. Check your quota and try again.');
  return { id: last.id, url: `https://www.youtube.com/watch?v=${last.id}`, title: last.snippet?.title || metadata.snippet.title, privacyStatus: last.status?.privacyStatus || privacyStatus };
}

async function publishTikTok(token: string, post: PostRow, asset: any): Promise<{ id: string; status: string; privacy: string; url?: string }> {
  if (!asset || !existsSync(asset.path)) throw new Error('The post has no video file to upload.');
  const size = statSync(asset.path).size;
  if (size > 4 * 1024 * 1024 * 1024) throw new Error('TikTok accepts video files up to 4 GB.');
  const ci = await httpJson('https://open.tiktokapis.com/v2/post/publish/creator_info/query/', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' }, body: '{}',
  });
  const ciErr = ci.data?.error;
  if (!ci.ok || (ciErr && ciErr.code && ciErr.code !== 'ok')) throw new Error(ciErr?.message || apiError('TikTok creator info failed', ci));
  const creator = ci.data?.data || {};
  const allowed: string[] = Array.isArray(creator.privacy_level_options) ? creator.privacy_level_options : [];
  if (!allowed.length) throw new Error('TikTok returned no allowed privacy levels. Check that the app is approved for Direct Post (video.publish).');
  const preferred = (env('TIKTOK_PRIVACY_LEVEL') || 'SELF_ONLY').toUpperCase();
  const privacy = allowed.includes(preferred) ? preferred : allowed.includes('SELF_ONLY') ? 'SELF_ONLY' : allowed[0];
  const duration = Number(asset?.meta?.duration || 0);
  const maxDur = Number(creator.max_video_post_duration_sec || 0);
  if (maxDur > 0 && duration > maxDur + 0.5) throw new Error(`This TikTok creator account allows videos up to ${maxDur} seconds; the attached video is ${Math.round(duration)} seconds.`);
  if (!/\.(mp4|mov|webm)$/i.test(asset.path) || !['video/mp4', 'video/quicktime', 'video/webm'].includes(String(asset.mime || '').toLowerCase())) {
    // Re-encode? TikTok accepts mp4/mov/webm only.
    if (asset.ext && !['mp4', 'mov', 'webm'].includes(String(asset.ext).toLowerCase())) throw new Error('TikTok accepts MP4, MOV or WebM video. Convert the attached video first.');
  }
  const chunkSize = size <= 5 * 1024 * 1024 ? size : 10 * 1024 * 1024;
  const totalChunks = size <= 5 * 1024 * 1024 ? 1 : Math.max(1, Math.floor(size / chunkSize));
  const caption = captionFor(post).slice(0, 2200);
  const init = await httpJson('https://open.tiktokapis.com/v2/post/publish/video/init/', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({
      post_info: { privacy_level: privacy, title: caption, disable_duet: false, disable_comment: false, disable_stitch: false, brand_content_toggle: false },
      source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunkSize, total_chunk_count: totalChunks },
    }),
  });
  const initErr = init.data?.error;
  if (!init.ok || (initErr && initErr.code && initErr.code !== 'ok')) throw new Error(initErr?.message || apiError('TikTok upload init failed', init));
  const publishId = init.data?.data?.publish_id;
  const uploadUrl = init.data?.data?.upload_url;
  if (!publishId || !uploadUrl) throw new Error('TikTok did not return an upload URL. Confirm the app is approved for the Content Posting API FILE_UPLOAD flow.');
  const mime = /webm/i.test(asset.ext || '') ? 'video/webm' : /mov/i.test(asset.ext || '') ? 'video/quicktime' : 'video/mp4';
  let offset = 0;
  for (let i = 0; i < totalChunks; i++) {
    const remaining = size - offset;
    const len = i === totalChunks - 1 ? remaining : Math.min(chunkSize, remaining);
    if (len <= 0) break;
    const res = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mime, 'Content-Length': String(len), 'Content-Range': `bytes ${offset}-${offset + len - 1}/${size}` },
      body: readSlice(asset.path, offset, len),
      signal: AbortSignal.timeout(15 * 60 * 1000),
    });
    if (![200, 201, 206].includes(res.status)) {
      const text = await res.text().catch(() => '');
      throw new Error(`TikTok chunk upload failed (${res.status}): ${text.slice(0, 240) || 'upload URL may have expired; try again'}`);
    }
    offset += len;
  }
  let status = 'PROCESSING_UPLOAD';
  let failReason = '';
  let publicId: string | null = null;
  for (let attempt = 0; attempt < 16; attempt++) {
    await new Promise((r) => setTimeout(r, attempt === 0 ? 1500 : 3000));
    const st = await httpJson('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify({ publish_id: publishId }),
    });
    const d = st.data?.data || {};
    status = String(d.status || status);
    if (d.publicaly_available_post_id || d.publicly_available_post_id) publicId = String(Array.isArray(d.publicaly_available_post_id) ? d.publicaly_available_post_id[0] : d.publicaly_available_post_id || d.publicly_available_post_id);
    if (status === 'PUBLISH_COMPLETE') break;
    if (status === 'FAILED') { failReason = String(d.fail_reason || 'TikTok rejected the post'); break; }
  }
  if (status === 'FAILED') throw new Error(`TikTok publish failed: ${failReason}`);
  const result: { id: string; status: string; privacy: string; url?: string } = { id: String(publishId), status, privacy };
  if (publicId) result.url = `https://www.tiktok.com/video/${publicId}`;
  return result;
}

async function graphJson(url: string, opts: RequestInit = {}, timeoutMs = 60000) {
  return httpJson(url, opts, timeoutMs);
}

async function publishInstagram(token: string, row: AccountRow, post: PostRow, asset: any): Promise<{ id: string; url?: string; status: string }> {
  if (!asset || !existsSync(asset.path)) throw new Error('The post has no video file to upload.');
  const extra = parseJson<any>(row.extra, {});
  const igUserId = String(extra.igUserId || '');
  if (!igUserId) throw new Error('Instagram account is incomplete (missing IG user id). Reconnect Instagram.');
  const size = statSync(asset.path).size;
  const duration = Number(asset?.meta?.duration || 0);
  if (size > 300 * 1024 * 1024) throw new Error(`Instagram Reels accept files up to 300 MB; this file is ${(size / (1024 * 1024)).toFixed(0)} MB. Compress the video first.`);
  if (duration && duration > 900.5) throw new Error(`Instagram Reels allow up to 15 minutes; this video is ${Math.round(duration / 60)} minutes. Cut it shorter first.`);
  if (duration && duration < 2.5) throw new Error('Instagram Reels need a video of at least 3 seconds.');
  const ver = GRAPH_VERSION();
  const caption = captionFor(post).slice(0, 2200);
  const container = await graphJson(`https://graph.facebook.com/${ver}/${enc(igUserId)}/media`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ media_type: 'REELS', upload_type: 'resumable', caption, share_to_feed: true }),
  });
  if (!container.ok || !container.data?.id) throw new Error(apiError('Instagram Reels container failed', container));
  const creationId = String(container.data.id);
  const uploadUri = String(container.data.uri || `https://rupload.facebook.com/ig-api-upload/${ver}/${creationId}`);
  const bytes = new Uint8Array(readFileSync(asset.path));
  const up = await fetch(uploadUri, {
    method: 'POST',
    headers: { Authorization: `OAuth ${token}`, offset: '0', file_size: String(size), 'Content-Type': 'application/octet-stream' },
    body: bytes,
    signal: AbortSignal.timeout(15 * 60 * 1000),
  });
  const upText = await up.text().catch(() => '');
  if (!up.ok) throw new Error(`Instagram video upload failed (${up.status}): ${upText.slice(0, 240)}`);
  let ready = false;
  let lastStatus = '';
  for (let attempt = 0; attempt < 24; attempt++) {
    await new Promise((r) => setTimeout(r, attempt === 0 ? 3000 : 5000));
    const st = await graphJson(`https://graph.facebook.com/${ver}/${enc(creationId)}?fields=status_code,video_status&access_token=${enc(token)}`);
    if (!st.ok) throw new Error(apiError('Instagram processing check failed', st));
    const code = String(st.data?.status_code || '');
    lastStatus = code || JSON.stringify(st.data?.video_status || {});
    if (code === 'FINISHED' || code === 'PUBLISHED') { ready = true; break; }
    if (code === 'ERROR' || code === 'EXPIRED') {
      const detail = st.data?.video_status?.error?.message || st.data?.video_status?.error?.error_description || lastStatus;
      throw new Error(`Instagram could not process the video: ${detail}`);
    }
  }
  if (!ready) throw new Error(`Instagram is still processing the video (${lastStatus || 'not finished after 2 minutes'}). Try publishing again in a minute; if the container expired, MODUS uploads it again.`);
  const pub = await graphJson(`https://graph.facebook.com/${ver}/${enc(igUserId)}/media_publish`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ creation_id: creationId, access_token: token }).toString(),
  });
  if (!pub.ok || !pub.data?.id) throw new Error(apiError('Instagram publish failed', pub));
  const mediaId = String(pub.data.id);
  let url: string | undefined;
  try {
    const link = await graphJson(`https://graph.facebook.com/${ver}/${enc(mediaId)}?fields=permalink&access_token=${enc(token)}`);
    if (link.ok && link.data?.permalink) url = String(link.data.permalink);
  } catch { /* permalink is optional */ }
  return { id: mediaId, url, status: 'published' };
}

async function publishFacebook(token: string, row: AccountRow, post: PostRow, asset: any): Promise<{ id: string; url?: string; status: string }> {
  if (!asset || !existsSync(asset.path)) throw new Error('The post has no video file to upload.');
  const extra = parseJson<any>(row.extra, {});
  const pageId = String(extra.pageId || '');
  if (!pageId) throw new Error('Facebook Page is incomplete (missing Page id). Reconnect Facebook.');
  const size = statSync(asset.path).size;
  const duration = Number(asset?.meta?.duration || 0);
  if (duration && duration > 90.5) throw new Error(`Facebook Reels allow 3 to 90 seconds; this video is ${Math.round(duration)} seconds. Cut a shorter clip first.`);
  if (duration && duration < 2.5) throw new Error('Facebook Reels need a video of at least 3 seconds.');
  const ver = GRAPH_VERSION();
  const start = await graphJson(`https://graph.facebook.com/${ver}/${enc(pageId)}/video_reels`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ upload_phase: 'start', access_token: token }),
  });
  if (!start.ok || !start.data?.video_id) throw new Error(apiError('Facebook Reels start failed', start));
  const videoId = String(start.data.video_id);
  const uploadUrl = String(start.data.upload_url || `https://rupload.facebook.com/video-upload/${ver}/${videoId}`);
  const bytes = new Uint8Array(readFileSync(asset.path));
  const up = await fetch(uploadUrl, {
    method: 'POST',
    headers: { Authorization: `OAuth ${token}`, offset: '0', file_size: String(size), 'Content-Type': 'application/octet-stream' },
    body: bytes,
    signal: AbortSignal.timeout(15 * 60 * 1000),
  });
  if (!up.ok) {
    const t = await up.text().catch(() => '');
    throw new Error(`Facebook Reels upload failed (${up.status}): ${t.slice(0, 240)}`);
  }
  let uploadComplete = false;
  let processingReady = false;
  let lastStatus = '';
  for (let attempt = 0; attempt < 24; attempt++) {
    await new Promise((r) => setTimeout(r, attempt === 0 ? 3000 : 4000));
    const st = await graphJson(`https://graph.facebook.com/${ver}/${enc(videoId)}?fields=status&access_token=${enc(token)}`);
    if (!st.ok) throw new Error(apiError('Facebook Reels processing check failed', st));
    const s = st.data?.status || {};
    const upStatus = s.uploading_phase?.status || s.video_status || '';
    const proc = s.processing_phase?.status || '';
    lastStatus = `${upStatus}${proc ? '/' + proc : ''}`;
    if (String(upStatus).toLowerCase() === 'error' || String(proc).toLowerCase() === 'error' || s.video_status === 'error') {
      const detail = s.processing_phase?.error?.message || s.error?.message || lastStatus;
      throw new Error(`Facebook could not process the Reel: ${detail}`);
    }
    if (String(upStatus).toLowerCase() === 'complete' || s.video_status === 'ready' || s.video_status === 'upload_complete') {
      uploadComplete = true;
      if (!proc || ['complete', 'ready'].includes(String(proc).toLowerCase())) { processingReady = true; break; }
    }
  }
  if (!uploadComplete && !processingReady) throw new Error(`Facebook upload did not finish in time (${lastStatus || 'unknown status'}). Try again.`);
  void processingReady;
  const finish = await graphJson(`https://graph.facebook.com/${ver}/${enc(pageId)}/video_reels`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ access_token: token, video_id: videoId, upload_phase: 'finish', video_state: 'PUBLISHED', description: captionFor(post).slice(0, 2200), title: String(post.title || 'MODUS Reel').slice(0, 100) }).toString(),
  });
  if (!finish.ok) throw new Error(apiError('Facebook Reels publish failed', finish));
  return { id: videoId, url: `https://www.facebook.com/reel/${videoId}`, status: 'published' };
}

export async function publishPost(postId: string, userId: string | null): Promise<any> {
  const post = db.query('SELECT * FROM posts WHERE id = ?').get(postId) as PostRow;
  if (!post) throw new Error('Post not found.');
  const platforms: string[] = parseJson(post.platforms, []);
  if (!platforms.length) throw new Error('Choose at least one platform.');
  const status = socialStatus();
  const unsupported: string[] = [];
  const unconfigured: string[] = [];
  for (const id of platforms) {
    const p = status.platforms.find((s) => s.id === id);
    if (!p) { unsupported.push(id); continue; }
    if (p.mode !== 'publish') unsupported.push(p.name);
    else if (!p.configured) unconfigured.push(`${p.name} (set ${p.missingEnv.join(', ')} in .env, then restart MODUS)`);
    else if (!p.connected) unconfigured.push(`${p.name} (use Connect on Social Publisher)`);
  }
  if (unsupported.length) throw new Error(`Direct publishing is not enabled for: ${unsupported.join(', ')}. Use the Export Kit and upload manually, or remove those platforms from this post.`);
  if (unconfigured.length) throw new Error(`Connect the official platform APIs first: ${unconfigured.join('; ')}.`);
  const asset = post.asset_id ? assetRow(post.asset_id) : null;
  if (!asset) throw new Error('Attach a video asset before publishing.');

  const prev = parseJson<any>(post.result, {});
  const results: Record<string, any> = { ...(prev.results || {}) };
  const errors: Record<string, string> = {};
  const attempted: string[] = [];

  for (const platform of platforms) {
    if (results[platform] && !results[platform].error) continue; // already published in an earlier attempt
    attempted.push(platform);
    try {
      if (platform === 'youtube') {
        if (!asset || !existsSync(asset.path)) throw new Error('The post has no video file to upload.');
        const { token } = await getAccessToken('youtube');
        results.youtube = await uploadToYouTube(token, post, asset);
      } else if (platform === 'tiktok') {
        const { token } = await getAccessToken('tiktok');
        results.tiktok = await publishTikTok(token, post, asset);
      } else if (platform === 'instagram') {
        const { token, row } = await getAccessToken('instagram');
        results.instagram = await publishInstagram(token, row, post, asset);
      } else if (platform === 'facebook') {
        const { token, row } = await getAccessToken('facebook');
        results.facebook = await publishFacebook(token, row, post, asset);
      } else {
        throw new Error('Unknown platform.');
      }
      logActivity(userId, 'social.publish_platform', `Published "${post.title}" to ${PLATFORM_NAMES[platform]}.`);
    } catch (e: any) {
      errors[platform] = String(e?.message || e).slice(0, 500);
    }
  }

  const failed = Object.keys(errors);
  const succeededAll = platforms.every((id) => results[id] && !results[id].error);
  const attempts = [...(Array.isArray(prev.attempts) ? prev.attempts : []), { at: now(), platforms: attempted.length ? attempted : platforms }].slice(-20);
  const nextResult: Record<string, any> = { ...prev, results, attempts, partial: !succeededAll && failed.length > 0 && platforms.some((id) => results[id] && !results[id].error) };
  if (failed.length) {
    nextResult.errors = errors;
    nextResult.lastError = failed.map((id) => `${PLATFORM_NAMES[id] || id}: ${errors[id]}`).join(' | ').slice(0, 1200);
    nextResult.failedAt = now();
  } else {
    delete nextResult.errors;
    delete nextResult.lastError;
    delete nextResult.failedAt;
    delete nextResult.partial;
  }
  if (!failed.length) {
    db.query("UPDATE posts SET status = 'published', published_at = ?, result = ?, updated_at = ? WHERE id = ?").run(now(), json(nextResult), now(), postId);
    logActivity(userId, 'social.publish', `Published "${post.title}" to ${platforms.map((p) => PLATFORM_NAMES[p] || p).join(', ')}.`);
  } else {
    db.query("UPDATE posts SET status = 'failed', result = ?, updated_at = ? WHERE id = ?").run(json(nextResult), now(), postId);
    logActivity(userId, 'social.publish_failed', `Publish "${post.title}" had errors: ${nextResult.lastError.slice(0, 220)}`);
  }
  return db.query('SELECT * FROM posts WHERE id = ?').get(postId);
}

export function hydratePost(row: any) {
  if (!row) return null;
  const asset = row.asset_id ? assetRow(row.asset_id) : null;
  const thumb = row.thumb_asset_id ? assetRow(row.thumb_asset_id) : null;
  return {
    ...row,
    hashtags: parseJson(row.hashtags, []),
    platforms: parseJson(row.platforms, []),
    result: parseJson(row.result, {}),
    assetName: asset?.name || null,
    assetUrl: asset ? `/api/assets/${asset.id}/file` : null,
    thumbUrl: thumb ? `/api/assets/${thumb.id}/thumb` : asset ? `/api/assets/${asset.id}/thumb` : null,
  };
}

export async function processScheduledPosts() {
  const due = db.query("SELECT * FROM posts WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= ?").all(now()) as any[];
  for (const post of due) {
    const platforms: string[] = parseJson(post.platforms, []);
    const status = socialStatus();
    const canAuto = platforms.length > 0 && platforms.every((id) => {
      const p = status.platforms.find((s) => s.id === id);
      return p && p.mode === 'publish' && p.canPublish;
    });
    if (canAuto) {
      try {
        await publishPost(post.id, post.user_id || null);
      } catch (e: any) {
        const result = { ...(parseJson(post.result, {})), manualQueue: true, note: `Scheduled time reached, but publishing could not start: ${String(e?.message || e).slice(0, 300)}`, dueAt: post.scheduled_at };
        db.query('UPDATE posts SET result = ?, updated_at = ? WHERE id = ?').run(json(result), now(), post.id);
      }
    } else {
      const result = { ...(parseJson(post.result, {})), manualQueue: true, note: 'Scheduled time reached. Auto-publishing is not available for one or more selected platforms (not connected or export-only). Connect the platform or export the platform kit and upload manually.', dueAt: post.scheduled_at };
      db.query('UPDATE posts SET result = ?, updated_at = ? WHERE id = ?').run(json(result), now(), post.id);
    }
  }
}
