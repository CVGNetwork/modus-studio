// MODUS Music Studio Pro — AI provider manager, adapters and stem separation.
// Keys live in data/music/providers.json on this computer and never return to the browser.
// Every provider call is a real HTTP request to the official or local endpoint.
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync, rmSync, readdirSync, statSync } from 'node:fs';
import { join, basename, extname } from 'node:path';
import { DATA_DIR, OUTPUT_DIR, TMP_DIR, now, uid, parseJson, assetRow } from './db';
import { createAssetFromPath } from './storage';

const MUSIC_DIR = join(DATA_DIR, 'music');
const PROVIDERS_FILE = join(MUSIC_DIR, 'providers.json');
const HISTORY_FILE = join(MUSIC_DIR, 'ai-history.json');
if (!existsSync(MUSIC_DIR)) mkdirSync(MUSIC_DIR, { recursive: true });

export type MusicAiMode = 'simple' | 'custom' | 'instrumental' | 'lyrics' | 'extend' | 'remake';
export type MusicProviderId = 'elevenlabs' | 'stability' | 'replicate' | 'acestep-local' | 'demucs-local';

const REPLICATE_VERSIONS = {
  aceStep: '74e3a7d383b18815e277de5223f5fe9d53d38832de15aa567fe729fa129d0d85',
  musicgen: '671ac645ce5e552cc63a54a2bbff63fcf798043055d2dac5fc9e36a837eedcfb',
  demucs: '25a173108cff36ef9f80f854c162d01df9e6528be175794b81158fa03836d953',
};

type ProviderDef = {
  id: MusicProviderId;
  name: string;
  description: string;
  requiresKey: boolean;
  keyEnv: string;
  models: { id: string; label: string; maxDurationSec: number }[];
  defaultModel: string;
  capabilities: MusicAiMode[];
  docsUrl: string;
  purpose: 'generate' | 'stems' | 'both';
  localDefaultBase?: string;
  notice?: string;
};

const PROVIDER_DEFS: ProviderDef[] = [
  {
    id: 'elevenlabs', name: 'ElevenLabs Music',
    description: 'Hosted full-song generation with vocals or instrumental output and stem separation. Uses your own ElevenLabs API key.',
    requiresKey: true, keyEnv: 'ELEVENLABS_API_KEY', models: [{ id: 'music_v2_5', label: 'Eleven Music v2.5', maxDurationSec: 300 }, { id: 'music_v2', label: 'Eleven Music v2', maxDurationSec: 300 }, { id: 'music_v1', label: 'Eleven Music v1', maxDurationSec: 300 }],
    defaultModel: 'music_v2_5', capabilities: ['simple', 'custom', 'instrumental', 'lyrics'], docsUrl: 'https://elevenlabs.io/docs/api-reference/music', purpose: 'both',
    notice: 'Public pricing lists a 5-minute duration limit. No dedicated extend or remix endpoint is documented; structured lyrics use the Music v2/v2.5 composition plan.',
  },
  {
    id: 'stability', name: 'Stability Stable Audio 3.0',
    description: 'Hosted text-to-audio instrumental generation up to 380 seconds. Uses your own Stability AI API key.',
    requiresKey: true, keyEnv: 'STABILITY_API_KEY', models: [{ id: 'stable-audio-3', label: 'Stable Audio 3.0', maxDurationSec: 380 }],
    defaultModel: 'stable-audio-3', capabilities: ['instrumental'], docsUrl: 'https://docs.stability.ai/api-reference/stable-audio/text-to-audio', purpose: 'generate',
    notice: 'Instrumental text-to-audio only. Sung vocals, lyric sheets, extend, remake and stem separation are not offered by this endpoint. Prompts are English-only.',
  },
  {
    id: 'replicate', name: 'Replicate (ACE-Step 1.5 / MusicGen)',
    description: 'Hosted ACE-Step 1.5 for songs with lyrics or MusicGen for instrumentals, plus Demucs stem separation. Uses your own Replicate API token.',
    requiresKey: true, keyEnv: 'REPLICATE_API_TOKEN', models: [{ id: 'ace-step-1.5', label: 'ACE-Step 1.5 (vocals + lyrics)', maxDurationSec: 600 }, { id: 'musicgen', label: 'MusicGen (instrumental only)', maxDurationSec: 120 }],
    defaultModel: 'ace-step-1.5', capabilities: ['simple', 'custom', 'instrumental', 'lyrics'], docsUrl: 'https://replicate.com/docs/reference/http', purpose: 'both',
    notice: 'Community models pinned to fixed versions. ACE-Step needs a lyric sheet for vocal songs. MusicGen is instrumental only. No extend or remake is wired to these versions. Output files are downloaded at once because Replicate removes them after one hour.',
  },
  {
    id: 'acestep-local', name: 'ACE-Step 1.5 (local API)',
    description: 'Runs the open ACE-Step 1.5 REST server on this computer (default http://127.0.0.1:8001). No cloud key is required unless you set ACESTEP_API_KEY on the server.',
    requiresKey: false, keyEnv: 'ACESTEP_API_KEY', models: [{ id: 'ace-step-1.5', label: 'ACE-Step 1.5', maxDurationSec: 600 }],
    defaultModel: 'ace-step-1.5', capabilities: ['simple', 'custom', 'instrumental', 'lyrics'], docsUrl: 'https://github.com/ACE-Step/ACE-Step-1.5/blob/main/docs/en/API.md', purpose: 'generate', localDefaultBase: 'http://127.0.0.1:8001',
    notice: 'Start the local server with "uv run acestep-api" from an ACE-Step 1.5 checkout. Model quality and speed depend on your GPU or CPU. Extend, remake and stem separation are not wired to this local adapter.',
  },
  {
    id: 'demucs-local', name: 'Demucs (local CLI)',
    description: 'Separates a song on this computer with the open-source Demucs command (htdemucs: vocals, drums, bass, other).',
    requiresKey: false, keyEnv: '', models: [{ id: 'htdemucs', label: 'htdemucs (4 stems)', maxDurationSec: 0 }, { id: 'htdemucs_6s', label: 'htdemucs_6s (adds guitar + piano, slower)', maxDurationSec: 0 }],
    defaultModel: 'htdemucs', capabilities: [], docsUrl: 'https://github.com/adefossez/demucs', purpose: 'stems',
    notice: 'Needs the demucs command or uvx on PATH. Separation runs locally and can take minutes on CPU. The Demucs model-weight license is unclear; check before commercial redistribution.',
  },
];

const MODES: MusicAiMode[] = ['simple', 'custom', 'instrumental', 'lyrics', 'extend', 'remake'];

type StoredProvider = { apiKey?: string; baseUrl?: string; defaultModel?: string; enabled?: boolean; settings?: Record<string, any> };
type ProviderStore = { providers: Record<string, StoredProvider> };

export type MusicAiHistoryEntry = { id: string; provider: string; mode: string; title: string; prompt: string; at: string; jobId: string; status: 'running' | 'done' | 'failed'; error?: string; assetId?: string };

export type MusicProviderStatus = {
  id: string; name: string; description: string; requiresKey: boolean; hasKey: boolean; keyEnv: string;
  configured: boolean; enabled: boolean; capabilities: MusicAiMode[];
  models: { id: string; label: string }[]; defaultModel: string; maxDurationSec: number;
  settings: Record<string, any>; localAvailable: boolean | null; statusNote: string; docsUrl: string;
  purpose: 'generate' | 'stems' | 'both'; notice: string;
};

export type MusicAiInput = {
  providerId: MusicProviderId; mode: MusicAiMode; prompt: string; lyrics: string; title: string; style: string;
  instrumental: boolean; durationSec: number; model: string; seed?: number; bpm?: number; keyScale: string;
  timeSignature: string; sourceAssetId?: string; projectId?: string;
};

function readJsonFile<T>(file: string, fallback: T): T {
  try {
    if (!existsSync(file)) return fallback;
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(file: string, value: any) {
  try { writeFileSync(file, JSON.stringify(value, null, 2)); } catch { /* keep the server alive if disk write fails */ }
}

function loadStore(): ProviderStore {
  const raw = readJsonFile<any>(PROVIDERS_FILE, { providers: {} });
  return raw && typeof raw === 'object' && raw.providers && typeof raw.providers === 'object' ? raw : { providers: {} };
}

function saveStore(store: ProviderStore) {
  writeJsonFile(PROVIDERS_FILE, store);
}

function defOf(id: string): ProviderDef | undefined {
  return PROVIDER_DEFS.find((d) => d.id === id);
}

function resolveBaseUrl(def: ProviderDef, cfg: StoredProvider): string {
  if (def.id === 'acestep-local') return String(cfg.baseUrl || def.localDefaultBase || 'http://127.0.0.1:8001').replace(/\/+$/, '');
  return '';
}

function getKey(def: ProviderDef, cfg: StoredProvider): string {
  return String(cfg.apiKey || (def.keyEnv ? process.env[def.keyEnv] : '') || '').trim();
}

const localProbeCache = new Map<string, { at: number; value: boolean }>();
async function probeAceStep(baseUrl: string): Promise<boolean> {
  const hit = localProbeCache.get(baseUrl);
  if (hit && Date.now() - hit.at < 10000) return hit.value;
  let ok = false;
  for (const path of ['/health', '/docs', '/']) {
    try {
      const res = await fetch(`${baseUrl}${path}`, { signal: AbortSignal.timeout(1200) });
      if (res.status < 500) { ok = true; break; }
    } catch { /* try the next path */ }
  }
  localProbeCache.set(baseUrl, { at: Date.now(), value: ok });
  return ok;
}

type DemucsCli = { kind: 'demucs' | 'uvx'; command: string };
function findDemucsCli(): DemucsCli | null {
  const direct = Bun.which('demucs');
  if (direct) return { kind: 'demucs', command: direct };
  const uvx = Bun.which('uvx');
  if (uvx) return { kind: 'uvx', command: uvx };
  return null;
}

async function providerStatus(def: ProviderDef, cfg: StoredProvider): Promise<MusicProviderStatus> {
  const key = getKey(def, cfg);
  const enabled = cfg.enabled !== false;
  const selectedModel = cfg.defaultModel && def.models.some((m) => m.id === cfg.defaultModel) ? cfg.defaultModel : def.defaultModel;
  let localAvailable: boolean | null = null;
  let configured = enabled && (!def.requiresKey || Boolean(key));
  let statusNote = '';
  const settings: Record<string, any> = { ...(cfg.settings && typeof cfg.settings === 'object' ? cfg.settings : {}) };
  delete settings.apiKey; delete settings.token; delete settings.key;
  if (def.id === 'acestep-local') {
    const baseUrl = resolveBaseUrl(def, cfg);
    settings.baseUrl = baseUrl;
    localAvailable = await probeAceStep(baseUrl);
    configured = enabled && localAvailable;
    statusNote = localAvailable
      ? `ACE-Step API answers at ${baseUrl}.`
      : `ACE-Step API did not answer at ${baseUrl}. Start it with "uv run acestep-api" and press Test.`;
  } else if (def.id === 'demucs-local') {
    const cli = findDemucsCli();
    localAvailable = Boolean(cli);
    configured = enabled && localAvailable;
    statusNote = cli ? `Demucs runner available: ${cli.kind === 'uvx' ? 'uvx demucs' : 'demucs'}.` : 'No demucs or uvx command found on PATH. Install Demucs with "uv tool install demucs" or "pip install demucs", then restart MODUS.';
  } else if (!enabled) {
    statusNote = 'Provider is disabled.';
  } else if (def.requiresKey && !key) {
    statusNote = `No API key saved. Add a key here or set ${def.keyEnv} in .env and restart MODUS.`;
  } else if (def.requiresKey) {
    statusNote = key ? `API key is saved${cfg.apiKey ? '' : ` (from ${def.keyEnv})`}. Press Test to check the provider.` : '';
  }
  const maxDurationSec = Math.max(...def.models.map((m) => m.maxDurationSec || 0));
  return {
    id: def.id, name: def.name, description: def.description, requiresKey: def.requiresKey, hasKey: Boolean(key), keyEnv: def.keyEnv,
    configured, enabled, capabilities: def.capabilities, models: def.models.map((m) => ({ id: m.id, label: m.label })), defaultModel: selectedModel, maxDurationSec,
    settings, localAvailable, statusNote, docsUrl: def.docsUrl, purpose: def.purpose, notice: def.notice || '',
  };
}

export async function listMusicProviders(): Promise<MusicProviderStatus[]> {
  const store = loadStore();
  const out: MusicProviderStatus[] = [];
  for (const def of PROVIDER_DEFS) out.push(await providerStatus(def, store.providers[def.id] || {}));
  return out;
}

export async function getMusicProvider(id: string): Promise<MusicProviderStatus | null> {
  const def = defOf(id);
  if (!def) return null;
  const store = loadStore();
  return providerStatus(def, store.providers[id] || {});
}

export function listMusicHistory(): MusicAiHistoryEntry[] {
  const raw = readJsonFile<any>(HISTORY_FILE, []);
  return Array.isArray(raw) ? raw.filter((x) => x && x.id).slice(0, 40) : [];
}

function saveHistory(list: MusicAiHistoryEntry[]) {
  writeJsonFile(HISTORY_FILE, list.slice(0, 40));
}

function appendHistory(entry: MusicAiHistoryEntry) {
  const list = listMusicHistory();
  list.unshift(entry);
  saveHistory(list);
}

function updateHistory(id: string, patch: Partial<MusicAiHistoryEntry>) {
  const list = listMusicHistory().map((x) => (x.id === id ? { ...x, ...patch } : x));
  saveHistory(list);
}

export function updateMusicProvider(id: string, patch: any): void {
  const def = defOf(id);
  if (!def) throw new Error('Unknown music provider.');
  const store = loadStore();
  const cur: StoredProvider = { ...(store.providers[id] || {}) };
  const body = patch && typeof patch === 'object' ? patch : {};
  if ('apiKey' in body) {
    const key = String(body.apiKey ?? '').trim().slice(0, 400);
    if (key) cur.apiKey = key; else delete cur.apiKey;
  }
  if ('enabled' in body) cur.enabled = Boolean(body.enabled);
  if ('defaultModel' in body) {
    const model = String(body.defaultModel ?? '').trim();
    if (model && !def.models.some((m) => m.id === model)) throw new Error(`Unknown model for ${def.name}.`);
    if (model) cur.defaultModel = model; else delete cur.defaultModel;
  }
  if ('baseUrl' in body && def.id === 'acestep-local') {
    const raw = String(body.baseUrl ?? '').trim().slice(0, 300);
    if (raw) {
      let url: URL;
      try { url = new URL(raw); } catch { throw new Error('Base URL must start with http:// or https://.'); }
      if (!/^https?:$/.test(url.protocol)) throw new Error('Base URL must start with http:// or https://.');
      cur.baseUrl = raw.replace(/\/+$/, '');
    } else delete cur.baseUrl;
  }
  if ('settings' in body && body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings)) {
    const clean: Record<string, any> = {};
    for (const [k, v] of Object.entries(body.settings).slice(0, 20)) {
      if (['apiKey', 'token', 'key', 'secret'].includes(k)) continue;
      if (['string', 'number', 'boolean'].includes(typeof v)) clean[String(k).slice(0, 40)] = typeof v === 'string' ? v.slice(0, 400) : v;
    }
    cur.settings = clean;
  }
  store.providers[id] = cur;
  saveStore(store);
  localProbeCache.clear();
}

function redact(text: string, secrets: string[]): string {
  let out = String(text || '');
  for (const s of secrets) if (s && s.length >= 4) out = out.split(s).join('***');
  return out;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function responseError(res: Response, label: string, secrets: string[]): Promise<string> {
  let text = '';
  try { text = await res.text(); } catch { /* ignore */ }
  let msg = text.slice(0, 400);
  try {
    const j = JSON.parse(text);
    msg = String(j?.detail?.message || j?.detail?.status || (typeof j?.detail === 'string' ? j.detail : '') || j?.detail?.[0]?.msg || j?.message || j?.error || msg);
  } catch { /* plain text */ }
  return redact(`${label} returned HTTP ${res.status}${msg ? `: ${msg.slice(0, 300)}` : ''}`, secrets);
}

export async function testMusicProvider(id: string): Promise<{ ok: boolean; message: string }> {
  const def = defOf(id);
  if (!def) throw new Error('Unknown music provider.');
  const store = loadStore();
  const cfg = store.providers[id] || {};
  const key = getKey(def, cfg);
  const secrets = [key];
  if (id === 'demucs-local') {
    const cli = findDemucsCli();
    return cli
      ? { ok: true, message: `Demucs runner found (${cli.kind === 'uvx' ? 'uvx demucs' : 'demucs'}). Test this on a short audio file first; separation time depends on the model and hardware. No audio was processed for this test.` }
      : { ok: false, message: 'No demucs or uvx command was found on PATH. Install Demucs, then restart MODUS.' };
  }
  if (id === 'acestep-local') {
    const baseUrl = resolveBaseUrl(def, cfg);
    try {
      const res = await fetch(`${baseUrl}/docs`, { signal: AbortSignal.timeout(2500) });
      localProbeCache.set(baseUrl, { at: Date.now(), value: res.status < 500 });
      return res.status < 500
        ? { ok: true, message: `A server answers at ${baseUrl} (HTTP ${res.status}). This check does not start a generation; press Generate to send a task.` }
        : { ok: false, message: `The server at ${baseUrl} answered HTTP ${res.status}. Check that ACE-Step 1.5 API is running.` };
    } catch (e: any) {
      return { ok: false, message: `ACE-Step API did not answer at ${baseUrl}: ${redact(e?.message || 'connection failed', secrets)}. Start it with "uv run acestep-api".` };
    }
  }
  if (!key) return { ok: false, message: `No API key is saved. Add a key or set ${def.keyEnv} in .env and restart MODUS.` };
  try {
    if (id === 'elevenlabs') {
      const res = await fetch('https://api.elevenlabs.io/v1/models', { headers: { 'xi-api-key': key }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) return { ok: false, message: await responseError(res, 'ElevenLabs key check', secrets) };
      return { ok: true, message: 'ElevenLabs accepted the API key (model list read). No paid generation was started.' };
    }
    if (id === 'stability') {
      const res = await fetch('https://api.stability.ai/v2beta/audio/results/modustest', { headers: { Authorization: `Bearer ${key}`, Accept: 'audio/*' }, signal: AbortSignal.timeout(15000) });
      if (res.status === 401 || res.status === 403) return { ok: false, message: await responseError(res, 'Stability AI key check', secrets) };
      if (res.status >= 500) return { ok: false, message: `Stability AI answered HTTP ${res.status}. Try again later.` };
      localProbeCache.set('stability-test', { at: Date.now(), value: true });
      return { ok: true, message: `Stability AI accepted the key (harmless result lookup returned HTTP ${res.status}). No paid generation was started.` };
    }
    if (id === 'replicate') {
      const res = await fetch('https://api.replicate.com/v1/account', { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) return { ok: false, message: await responseError(res, 'Replicate token check', secrets) };
      const data: any = await res.json().catch(() => ({}));
      return { ok: true, message: `Replicate accepted the token${data?.username ? ` for ${data.username}` : ''}. No prediction was started.` };
    }
  } catch (e: any) {
    return { ok: false, message: redact(`Could not reach ${def.name}: ${e?.message || 'network error'}`, secrets) };
  }
  return { ok: false, message: 'This provider does not have a test yet.' };
}

export function validateMusicAiInput(body: any): MusicAiInput {
  if (!body || typeof body !== 'object') throw new Error('Missing request body.');
  const providerId = String(body.providerId || '').trim();
  const def = defOf(providerId);
  if (!def) throw new Error('Unknown music provider.');
  const mode = String(body.mode || 'simple').trim() as MusicAiMode;
  if (!MODES.includes(mode)) throw new Error('Unknown AI music mode.');
  const prompt = String(body.prompt || '').trim().slice(0, 4000);
  const lyrics = String(body.lyrics || '').trim().slice(0, 8000);
  if (!prompt && !(mode === 'lyrics' && lyrics)) throw new Error('Write a prompt or musical direction first.');
  if (mode === 'lyrics' && !lyrics) throw new Error('Lyrics-to-Song mode needs a lyric sheet.');
  const durationRaw = Number(body.durationSec);
  const durationSec = Math.round(Math.max(3, Math.min(600, Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : 60)));
  const modelRaw = String(body.model || '').trim().slice(0, 80);
  const model = modelRaw || def.defaultModel;
  if (modelRaw && !def.models.some((m) => m.id === modelRaw)) throw new Error(`Unknown model for ${def.name}: ${modelRaw}`);
  const seedNum = Number(body.seed);
  const seed = body.seed !== '' && body.seed !== null && body.seed !== undefined && Number.isFinite(seedNum) ? Math.max(0, Math.floor(seedNum)) : undefined;
  const bpmNum = Number(body.bpm);
  const bpm = Number.isFinite(bpmNum) && bpmNum > 0 ? Math.max(30, Math.min(300, Math.round(bpmNum))) : undefined;
  return {
    providerId: providerId as MusicProviderId, mode, prompt, lyrics,
    title: String(body.title || '').trim().slice(0, 100),
    style: String(body.style || '').trim().slice(0, 600),
    instrumental: Boolean(body.instrumental) || mode === 'instrumental',
    durationSec, model, seed, bpm,
    keyScale: String(body.keyScale || '').trim().slice(0, 40),
    timeSignature: String(body.timeSignature || '').trim().slice(0, 10),
    sourceAssetId: body.sourceAssetId ? String(body.sourceAssetId) : undefined,
    projectId: body.projectId ? String(body.projectId) : undefined,
  };
}

const MODE_LABEL: Record<MusicAiMode, string> = { simple: 'Simple', custom: 'Custom', instrumental: 'Instrumental', lyrics: 'Lyrics-to-Song', extend: 'Song Extension', remake: 'Remake / Variation' };

/** Throws a clear error when the provider, key, model or mode cannot run this request. */
export async function assertProviderCanGenerate(input: MusicAiInput): Promise<void> {
  const status = await getMusicProvider(input.providerId);
  if (!status) throw new Error('Unknown music provider.');
  if (!status.enabled) throw new Error(`${status.name} is disabled in the Provider Manager.`);
  if (status.requiresKey && !status.hasKey) throw new Error(`${status.name} has no API key. Add one in the Provider Manager or set ${status.keyEnv} in .env.`);
  if (input.providerId === 'acestep-local' && status.configured === false) throw new Error(status.statusNote || 'The local ACE-Step API is not reachable.');
  if (!status.capabilities.includes(input.mode)) {
    if (input.mode === 'extend' || input.mode === 'remake') {
      throw new Error(`${status.name} does not provide song extension or remake through its current public API. Choose another provider in the Provider Manager. No provider currently wired in MODUS supports these two modes.`);
    }
    throw new Error(`${status.name} cannot run ${MODE_LABEL[input.mode]} mode. It supports: ${status.capabilities.map((c) => MODE_LABEL[c]).join(', ') || 'stem separation only'}.`);
  }
  if (input.providerId === 'replicate' && input.model === 'musicgen' && input.mode !== 'instrumental') {
    throw new Error('MusicGen makes instrumental music only. Choose ACE-Step 1.5 for vocals or lyrics, or switch to Instrumental mode.');
  }
  if (input.providerId === 'elevenlabs' && input.model === 'music_v1' && input.lyrics.trim() && (input.mode === 'lyrics' || input.mode === 'custom')) {
    throw new Error('Structured lyric sheets need Eleven Music v2 or v2.5. Choose music_v2_5, or remove the lyric sheet for prompt-only v1 generation.');
  }
  if (input.providerId === 'stability' && input.mode !== 'instrumental') {
    throw new Error('Stable Audio 3.0 in MODUS is wired for Instrumental mode only.');
  }
}

function promptText(v: MusicAiInput): string {
  return `${v.prompt}${v.style ? `. Style: ${v.style}` : ''}${v.instrumental ? '. Instrumental, no vocals.' : ''}`.trim();
}

function outPathFor(ext: string): string {
  return join(OUTPUT_DIR, `musicai_${uid()}.${ext || 'mp3'}`);
}

async function writeAudioResponse(res: Response, ext: string, label: string, secrets: string[]): Promise<string> {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error(`${label} returned empty audio.`);
  if (ct.includes('json') || ct.includes('text/')) {
    let msg = buf.toString('utf8').slice(0, 300);
    try { const j = JSON.parse(msg); msg = String(j?.detail?.message || (typeof j?.detail === 'string' ? j.detail : '') || j?.message || j?.error || msg); } catch { /* keep text */ }
    throw new Error(redact(`${label} returned an error instead of audio: ${msg}`, secrets));
  }
  const extFromType = ct.includes('mpeg') || ct.includes('mp3') ? 'mp3' : ct.includes('wav') ? 'wav' : ct.includes('flac') ? 'flac' : ct.includes('ogg') ? 'ogg' : ct.includes('mp4') || ct.includes('m4a') ? 'm4a' : ext;
  const out = outPathFor(extFromType);
  await Bun.write(out, buf);
  return out;
}

async function downloadAudioUrl(url: string, key: string | null, extHint: string, label: string, secrets: string[]): Promise<{ path: string; ext: string }> {
  let u: URL;
  try { u = new URL(url); } catch { throw new Error(`${label} returned an invalid audio URL.`); }
  if (!/^https?:$/.test(u.protocol)) throw new Error(`${label} returned an unsupported audio URL.`);
  const res = await fetch(u, { headers: key ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(5 * 60 * 1000) });
  if (!res.ok) throw new Error(await responseError(res, `${label} audio download`, secrets));
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const urlExt = extname(u.pathname).slice(1).toLowerCase();
  const ext = ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac'].includes(urlExt) ? urlExt : ct.includes('mpeg') ? 'mp3' : ct.includes('wav') ? 'wav' : ct.includes('flac') ? 'flac' : extHint || 'mp3';
  const out = outPathFor(ext);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error(`${label} returned empty audio.`);
  await Bun.write(out, buf);
  return { path: out, ext };
}

type GeneratedAudio = { path: string; ext: string; provider: string; model: string; engine: string; title: string; durationSec?: number; notice?: string; cleanup: string[] };

function splitLyricsForPlan(lyrics: string, durationMs: number): { text: string; duration_ms: number; positive_styles: string[] }[] {
  const lines = lyrics.replace(/\r/g, '').split('\n');
  const blocks: string[] = [];
  let cur: string[] = [];
  const flush = () => { const t = cur.join('\n').trim(); if (t) blocks.push(t); cur = []; };
  for (const line of lines) {
    if (/^\s*\[[^\]]+\]\s*$/.test(line) && cur.length) flush();
    cur.push(line);
  }
  flush();
  let parts = blocks.length ? blocks : [lyrics.trim()].filter(Boolean);
  const maxChunks = Math.max(1, Math.floor(durationMs / 3000));
  if (parts.length > maxChunks) {
    const merged: string[] = []; const per = Math.ceil(parts.length / maxChunks);
    for (let i = 0; i < parts.length; i += per) merged.push(parts.slice(i, i + per).join('\n'));
    parts = merged;
  }
  const chunkMs = Math.max(3000, Math.min(120000, Math.floor(durationMs / Math.max(1, parts.length))));
  return parts.map((text) => ({ text: text.slice(0, 4000), duration_ms: chunkMs, positive_styles: ['modern production'] }));
}

async function elevenLabsGenerate(v: MusicAiInput, key: string, setProgress: (p: number) => void): Promise<GeneratedAudio> {
  const secrets = [key];
  const model = v.model || 'music_v2_5';
  const maxMs = 300000;
  const lengthMs = Math.min(maxMs, Math.max(3000, v.durationSec * 1000));
  const base = 'https://api.elevenlabs.io';
  const headers: Record<string, string> = { 'xi-api-key': key, 'Content-Type': 'application/json' };
  let body: any;
  if ((v.mode === 'lyrics' || v.mode === 'custom') && v.lyrics.trim()) {
    if (model === 'music_v1') throw new Error('Structured lyric sheets need Eleven Music v2 or v2.5.');
    const styles = v.style.split(/[,;]+/).map((s) => s.trim()).filter(Boolean).slice(0, 6);
    const chunks = splitLyricsForPlan(v.lyrics, Math.min(maxMs, Math.max(3000, v.durationSec * 1000)));
    for (const c of chunks) if (styles.length) c.positive_styles = styles;
    body = { composition_plan: { chunks }, model_id: model };
  } else {
    body = {
      prompt: redact(promptText(v), secrets).slice(0, 4100),
      music_length_ms: lengthMs,
      model_id: model,
      force_instrumental: Boolean(v.instrumental),
    };
  }
  setProgress(12);
  const res = await fetch(`${base}/v1/music?output_format=mp3_44100_128&enable_logging=true`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15 * 60 * 1000) });
  if (!res.ok) throw new Error(await responseError(res, 'ElevenLabs Music', secrets));
  setProgress(82);
  const path = await writeAudioResponse(res, 'mp3', 'ElevenLabs Music', secrets);
  return { path, ext: 'mp3', provider: 'elevenlabs', model, engine: 'ElevenLabs Music API', title: v.title || 'ElevenLabs Song', durationSec: lengthMs / 1000, cleanup: [path] };
}

async function stabilityGenerate(v: MusicAiInput, key: string, setProgress: (p: number) => void): Promise<GeneratedAudio> {
  const secrets = [key];
  if (v.mode !== 'instrumental') throw new Error('Stable Audio 3.0 in MODUS runs Instrumental mode only.');
  const duration = Math.round(Math.max(1, Math.min(380, v.durationSec)));
  const form = new FormData();
  form.append('prompt', promptText(v).slice(0, 10000));
  form.append('model', 'stable-audio-3');
  form.append('duration', String(duration));
  if (v.seed !== undefined) form.append('seed', String(Math.min(4294967294, v.seed)));
  form.append('output_format', 'mp3');
  setProgress(10);
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, Accept: 'audio/*' };
  const res = await fetch('https://api.stability.ai/v2beta/audio/stable-audio/text-to-audio', { method: 'POST', headers, body: form, signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(await responseError(res, 'Stable Audio', secrets));
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  let path: string;
  if (ct.includes('audio/')) {
    setProgress(80);
    path = await writeAudioResponse(res, 'mp3', 'Stable Audio', secrets);
  } else {
    const created: any = await res.json().catch(() => ({}));
    const id = String(created?.id || '');
    if (!id) throw new Error('Stable Audio did not return a generation id. Check the account quota and try again.');
    const started = Date.now();
    for (;;) {
      if (Date.now() - started > 15 * 60 * 1000) throw new Error('Stable Audio generation timed out after 15 minutes. Check the Stability dashboard.');
      await sleep(2500);
      setProgress(15 + Math.min(65, (Date.now() - started) / 1000 * 0.4));
      const poll = await fetch(`https://api.stability.ai/v2beta/audio/results/${encodeURIComponent(id)}`, { headers, signal: AbortSignal.timeout(30000) });
      const pct = (poll.headers.get('content-type') || '').toLowerCase();
      if (poll.status === 202) continue;
      if (!poll.ok) throw new Error(await responseError(poll, 'Stable Audio poll', secrets));
      if (pct.includes('audio/')) { setProgress(80); path = await writeAudioResponse(poll, 'mp3', 'Stable Audio', secrets); break; }
      // Some gateways answer 200 with JSON status while the job is still running.
      const j: any = await poll.json().catch(() => null);
      const st = String(j?.status || '').toLowerCase();
      if (st === 'failed' || st === 'error') throw new Error(`Stable Audio generation failed: ${String(j?.error || 'unknown error').slice(0, 300)}`);
      if (st === 'succeeded' || st === 'complete' || st === 'completed') throw new Error('Stable Audio finished without audio bytes. Try the request again.');
    }
  }
  return { path, ext: 'mp3', provider: 'stability', model: 'stable-audio-3', engine: 'Stability Stable Audio 3.0 API', title: v.title || 'Stable Audio Instrumental', durationSec: duration, notice: 'Instrumental only. Prompts are English-only on the Stability API.', cleanup: [path] };
}

async function replicateWait(version: string, input: Record<string, any>, key: string, setProgress: (p: number) => void, secrets: string[]): Promise<any> {
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'wait' };
  setProgress(8);
  const res = await fetch('https://api.replicate.com/v1/predictions', { method: 'POST', headers, body: JSON.stringify({ version, input }), signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(await responseError(res, 'Replicate', secrets));
  let pred: any = await res.json();
  const started = Date.now();
  while (!['succeeded', 'failed', 'canceled'].includes(String(pred?.status || ''))) {
    if (!pred?.id) throw new Error('Replicate did not return a prediction id.');
    if (Date.now() - started > 25 * 60 * 1000) throw new Error('Replicate prediction timed out after 25 minutes. Check replicate.com/predictions.');
    await sleep(3000);
    setProgress(12 + Math.min(70, (Date.now() - started) / 1000 * 0.35));
    const poll = await fetch(`https://api.replicate.com/v1/predictions/${encodeURIComponent(pred.id)}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(30000) });
    if (!poll.ok) throw new Error(await responseError(poll, 'Replicate poll', secrets));
    pred = await poll.json();
  }
  if (pred.status !== 'succeeded') throw new Error(redact(`Replicate prediction ${pred.status}: ${String(pred.error || 'no details').slice(0, 400)}`, secrets));
  return pred;
}

function firstOutputUrl(output: any): string {
  if (typeof output === 'string') return output;
  if (Array.isArray(output)) { for (const x of output) { if (typeof x === 'string') return x; if (x && typeof x.url === 'string') return x.url; } }
  if (output && typeof output === 'object') {
    for (const k of ['url', 'audio', 'output']) if (typeof output[k] === 'string') return output[k];
  }
  return '';
}

async function replicateGenerate(v: MusicAiInput, key: string, setProgress: (p: number) => void): Promise<GeneratedAudio> {
  const secrets = [key];
  const model = v.model || 'ace-step-1.5';
  if (model === 'musicgen') {
    if (v.mode !== 'instrumental') throw new Error('MusicGen makes instrumental music only. Switch to Instrumental mode or choose ACE-Step 1.5.');
    const input: Record<string, any> = {
      model_version: 'stereo-melody-large',
      prompt: promptText(v).slice(0, 500),
      duration: Math.round(Math.max(1, Math.min(120, v.durationSec))),
      output_format: 'wav',
    };
    const pred = await replicateWait(REPLICATE_VERSIONS.musicgen, input, key, setProgress, secrets);
    const url = firstOutputUrl(pred.output);
    if (!url) throw new Error('MusicGen finished without an audio output URL.');
    setProgress(86);
    const dl = await downloadAudioUrl(url, key, 'wav', 'MusicGen', secrets);
    return { path: dl.path, ext: dl.ext, provider: 'replicate', model: 'musicgen', engine: 'Replicate · meta/musicgen (stereo-melody-large)', title: v.title || 'MusicGen Instrumental', durationSec: input.duration, notice: 'MusicGen makes instrumental music only. The released MusicGen weights are non-commercial; check the model license before release.', cleanup: [dl.path] };
  }
  const lyrics = v.instrumental ? '[Instrumental]' : v.lyrics;
  if (!v.instrumental && !lyrics.trim()) throw new Error('ACE-Step needs a lyric sheet for vocal songs. Press Write lyrics first, or switch to Instrumental mode.');
  const input: Record<string, any> = {
    prompt: promptText(v).slice(0, 512),
    lyrics: lyrics.slice(0, 4096),
    duration: Math.round(Math.max(10, Math.min(600, v.durationSec))),
    inference_steps: 8,
    guidance_scale: 7,
    seed: v.seed !== undefined ? v.seed : -1,
    output_format: 'mp3',
    batch_size: 1,
    thinking: true,
  };
  if (v.bpm && v.bpm >= 30 && v.bpm <= 300) input.bpm = v.bpm;
  if (v.keyScale) input.key_scale = v.keyScale;
  if (['2', '3', '4', '6'].includes(v.timeSignature)) input.time_signature = v.timeSignature;
  const pred = await replicateWait(REPLICATE_VERSIONS.aceStep, input, key, setProgress, secrets);
  const url = firstOutputUrl(pred.output);
  if (!url) throw new Error('ACE-Step finished without an audio output URL.');
  setProgress(86);
  const dl = await downloadAudioUrl(url, key, 'mp3', 'ACE-Step', secrets);
  return { path: dl.path, ext: dl.ext, provider: 'replicate', model: 'ace-step-1.5', engine: 'Replicate · fishaudio/ace-step-1.5', title: v.title || 'ACE-Step Song', durationSec: input.duration, notice: 'ACE-Step 1.5 on Replicate is a community-hosted model. Output files were downloaded before the one-hour expiry window.', cleanup: [dl.path] };
}

function aceStepLocalItem(response: any, taskId?: string): any {
  const data = response?.data;
  if (Array.isArray(data)) {
    if (taskId) { const hit = data.find((x: any) => String(x?.task_id || x?.id || '') === taskId); if (hit) return hit; }
    return data[0] || null;
  }
  if (data && typeof data === 'object') return taskId && data[taskId] ? data[taskId] : data;
  if (Array.isArray(response)) return response[0] || null;
  return response || null;
}

async function aceStepLocalGenerate(v: MusicAiInput, key: string, setProgress: (p: number) => void): Promise<GeneratedAudio> {
  const store = loadStore();
  const def = defOf('acestep-local')!;
  const baseUrl = resolveBaseUrl(def, store.providers['acestep-local'] || {});
  const secrets = [key];
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) };
  const body: Record<string, any> = {
    prompt: promptText(v),
    lyrics: v.instrumental ? '[Instrumental]' : v.lyrics,
    audio_duration: Math.round(Math.max(10, Math.min(600, v.durationSec))),
    audio_format: 'mp3',
    task_type: 'text2music',
    inference_steps: 8,
    guidance_scale: 7,
    batch_size: 1,
    thinking: true,
  };
  if (!v.instrumental && !v.lyrics.trim()) throw new Error('This vocal task needs a lyric sheet. Write lyrics first or use Instrumental mode.');
  if (v.bpm && v.bpm >= 30 && v.bpm <= 300) body.bpm = v.bpm;
  if (v.keyScale) body.key_scale = v.keyScale;
  if (['2', '3', '4', '6'].includes(v.timeSignature)) body.time_signature = Number(v.timeSignature);
  setProgress(8);
  let res: Response;
  try {
    res = await fetch(`${baseUrl}/release_task`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) });
  } catch (e: any) {
    throw new Error(`ACE-Step API did not answer at ${baseUrl}: ${redact(e?.message || 'connection failed', secrets)}. Start it with "uv run acestep-api".`);
  }
  if (!res.ok) throw new Error(await responseError(res, 'ACE-Step local /release_task', secrets));
  const created: any = await res.json().catch(() => ({}));
  const taskId = String(created?.task_id || created?.data?.task_id || (Array.isArray(created?.data) ? created.data[0]?.task_id ?? created.data[0] : '') || created?.id || '');
  if (!taskId) throw new Error('ACE-Step local API did not return a task_id. Check that the server is ACE-Step 1.5.');
  const started = Date.now();
  let item: any = null;
  for (;;) {
    if (Date.now() - started > 30 * 60 * 1000) throw new Error('ACE-Step local generation timed out after 30 minutes. Check the ACE-Step terminal.');
    await sleep(3000);
    setProgress(12 + Math.min(66, (Date.now() - started) / 1000 * 0.3));
    let q: Response;
    try {
      q = await fetch(`${baseUrl}/query_result`, { method: 'POST', headers, body: JSON.stringify({ task_id_list: [taskId] }), signal: AbortSignal.timeout(30000) });
    } catch (e: any) { throw new Error(`ACE-Step API stopped answering while polling: ${redact(e?.message || 'connection failed', secrets)}`); }
    if (!q.ok) throw new Error(await responseError(q, 'ACE-Step local /query_result', secrets));
    const j: any = await q.json().catch(() => ({}));
    const it = aceStepLocalItem(j, taskId);
    const rawStatus = it?.status ?? it?.state ?? j?.status;
    const status = typeof rawStatus === 'string' ? rawStatus.toLowerCase() : Number(rawStatus);
    if (status === 1 || status === 'succeeded' || status === 'success' || status === 'done' || status === 'completed') { item = it; break; }
    if (status === 2 || status === 'failed' || status === 'error') throw new Error(`ACE-Step local generation failed: ${String(it?.error || it?.message || it?.result || 'unknown error').slice(0, 300)}`);
  }
  const rawOut = item?.file || item?.audio_url || item?.url || item?.output || (Array.isArray(item?.outputs) ? item.outputs[0] : '') || item?.result?.file || item?.result?.url || (typeof item?.result === 'string' ? item.result : '');
  let outUrl = '';
  if (typeof rawOut === 'string' && rawOut.trim()) {
    const s = rawOut.trim();
    if (/^https?:\/\//i.test(s)) outUrl = s;
    else if (s.startsWith('/v1/audio')) outUrl = `${baseUrl}${s}`;
    else outUrl = `${baseUrl}/v1/audio?path=${encodeURIComponent(s)}`;
  }
  if (!outUrl) throw new Error('ACE-Step local finished but did not return an audio file path.');
  setProgress(84);
  let dl: Response;
  try {
    dl = await fetch(outUrl, { headers: key ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(5 * 60 * 1000) });
  } catch (e: any) { throw new Error(`Could not download the ACE-Step audio: ${redact(e?.message || 'connection failed', secrets)}`); }
  if (!dl.ok) throw new Error(await responseError(dl, 'ACE-Step local audio download', secrets));
  const path = await writeAudioResponse(dl, 'mp3', 'ACE-Step local', secrets);
  return { path, ext: 'mp3', provider: 'acestep-local', model: 'ace-step-1.5', engine: 'ACE-Step 1.5 local REST API', title: v.title || 'ACE-Step Local Song', durationSec: body.audio_duration, notice: 'Rendered by the local ACE-Step 1.5 server on this computer. Speed and quality depend on your hardware and the installed model.', cleanup: [path] };
}

function walkAudioFiles(dir: string, out: string[] = []): string[] {
  let entries: string[] = [];
  try { entries = readdirSync(dir); } catch { return out; }
  for (const name of entries) {
    const full = join(dir, name);
    let st; try { st = statSync(full); } catch { continue; }
    if (st.isDirectory()) walkAudioFiles(full, out);
    else if (['.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac'].includes(extname(name).toLowerCase())) out.push(full);
  }
  return out;
}

const STEM_LABELS: Record<string, string> = {
  vocals: 'Vocals', vocal: 'Vocals', drums: 'Drums', drum: 'Drums', bass: 'Bass', other: 'Other', others: 'Other', instrumental: 'Instrumental', accompaniment: 'Accompaniment',
  guitar: 'Guitar', piano: 'Piano', keyboard: 'Keys', keys: 'Keys', synth: 'Synth', melody: 'Melody', no_vocals: 'Instrumental', nvocals: 'Instrumental',
};

function stemLabelFromFile(file: string): string {
  const base = basename(file, extname(file));
  const cleaned = base.toLowerCase().replace(/^\d+[\s._-]*/, '').replace(/\b(stem|stems)\b/g, '').replace(/^[\s._-]+|[\s._-]+$/g, '');
  const direct = STEM_LABELS[cleaned];
  if (direct) return direct;
  const hitKey = Object.keys(STEM_LABELS).find((k) => cleaned === k || cleaned.endsWith('_' + k) || cleaned.includes(k));
  if (hitKey) return STEM_LABELS[hitKey];
  return cleaned ? cleaned.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Stem';
}

async function extractZip(zipPath: string, destDir: string): Promise<string[]> {
  mkdirSync(destDir, { recursive: true });
  let lastErr = '';
  for (const cmd of [['tar', '-xf', zipPath, '-C', destDir], ['unzip', '-o', zipPath, '-d', destDir]]) {
    try {
      const proc = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'pipe' });
      const code = await proc.exited;
      if (code === 0) return walkAudioFiles(destDir);
      lastErr = await new Response(proc.stderr).text();
    } catch (e: any) { lastErr = e?.message || String(e); }
  }
  throw new Error(`Could not extract the stem archive (${(lastErr || 'tar and unzip were not available').slice(0, 200)}).`);
}

async function elevenLabsStems(row: any, key: string, model: string, setProgress: (p: number) => void): Promise<{ files: { file: string; label: string }[]; cleanup: string[]; engine: string }> {
  const secrets = [key];
  const buf = await Bun.file(row.path).arrayBuffer();
  const form = new FormData();
  form.append('file', new File([buf], row.name || `audio.${row.ext || 'mp3'}`, { type: row.mime || 'audio/mpeg' }));
  form.append('stem_variation_id', model === 'two_stems_v1' ? 'two_stems_v1' : 'six_stems_v1');
  setProgress(10);
  const res = await fetch('https://api.elevenlabs.io/v1/music/stem-separation?output_format=mp3_44100_192', { method: 'POST', headers: { 'xi-api-key': key }, body: form, signal: AbortSignal.timeout(20 * 60 * 1000) });
  if (!res.ok) throw new Error(await responseError(res, 'ElevenLabs stem separation', secrets));
  setProgress(70);
  const dir = join(TMP_DIR, `stems_${uid()}`);
  mkdirSync(dir, { recursive: true });
  const zip = join(dir, 'stems.zip');
  await Bun.write(zip, Buffer.from(await res.arrayBuffer()));
  const files = await extractZip(zip, join(dir, 'out'));
  if (!files.length) { rmSync(dir, { recursive: true, force: true }); throw new Error('The ElevenLabs stem archive contained no audio files.'); }
  setProgress(82);
  return { files: files.filter((f) => !f.toLowerCase().endsWith('.zip')).map((file) => ({ file, label: stemLabelFromFile(file) })), cleanup: [dir], engine: `ElevenLabs Stem Separation (${model === 'two_stems_v1' ? 'two_stems_v1' : 'six_stems_v1'})` };
}

async function replicateStems(row: any, key: string, setProgress: (p: number) => void): Promise<{ files: { file: string; label: string }[]; cleanup: string[]; engine: string }> {
  const secrets = [key];
  const fd = await Bun.file(row.path).arrayBuffer();
  if (fd.byteLength > 45 * 1024 * 1024) throw new Error('This audio file is larger than 45 MB, too large to send inline to Replicate. Use the local Demucs option for large files.');
  const dataUrl = `data:${row.mime || 'audio/mpeg'};base64,${Buffer.from(fd).toString('base64')}`;
  const input = { audio: dataUrl, model_name: 'htdemucs', output_format: 'wav' };
  const pred = await replicateWait(REPLICATE_VERSIONS.demucs, input, key, setProgress, secrets);
  const output = pred.output && typeof pred.output === 'object' && !Array.isArray(pred.output) ? pred.output : {};
  const dir = join(TMP_DIR, `stems_${uid()}`);
  mkdirSync(dir, { recursive: true });
  const files: { file: string; label: string }[] = [];
  try {
    for (const [name, val] of Object.entries(output)) {
      if (typeof val !== 'string' || !/^https?:\/\//i.test(val)) continue;
      setProgress(82 + Math.min(10, files.length * 2));
      const dl = await downloadAudioUrl(val, key, 'wav', `Demucs ${name}`, secrets);
      const dest = join(dir, `${name}${extname(dl.path)}`);
      try { const p = dl.path; const bytes = await Bun.file(p).arrayBuffer(); await Bun.write(dest, bytes); unlinkSync(p); } catch { /* keep path */ }
      files.push({ file: existsSync(dest) ? dest : dl.path, label: STEM_LABELS[name.toLowerCase()] || name });
    }
    if (!files.length) throw new Error('Demucs finished without usable stem files.');
    return { files, cleanup: [dir, ...files.map((f) => f.file)], engine: 'Replicate · cjwbw/demucs (htdemucs)' };
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

async function localDemucsStems(row: any, model: string, setProgress: (p: number) => void): Promise<{ files: { file: string; label: string }[]; cleanup: string[]; engine: string }> {
  const cli = findDemucsCli();
  if (!cli) throw new Error('No demucs or uvx command was found on PATH. Install Demucs with "uv tool install demucs" or "pip install demucs", then restart MODUS.');
  const modelName = model === 'htdemucs_6s' ? 'htdemucs_6s' : 'htdemucs';
  const outDir = join(TMP_DIR, `demucs_${uid()}`);
  mkdirSync(outDir, { recursive: true });
  const args = cli.kind === 'uvx'
    ? ['uvx', 'demucs', '-n', modelName, '--out', outDir, row.path]
    : ['-n', modelName, '--out', outDir, row.path];
  setProgress(12);
  let proc;
  try {
    proc = Bun.spawn(cli.kind === 'uvx' ? [cli.command, ...args] : [cli.command, ...args], { stdout: 'pipe', stderr: 'pipe' });
  } catch (e: any) {
    rmSync(outDir, { recursive: true, force: true });
    throw new Error(`Could not start Demucs: ${e?.message || 'command failed to start'}`);
  }
  // Report gentle progress while the external process runs.
  const started = Date.now();
  const ticker = setInterval(() => { setProgress(Math.min(78, 15 + (Date.now() - started) / 1000 * 0.35)); }, 1500);
  let code = -1;
  try {
    code = await proc.exited;
  } finally {
    clearInterval(ticker);
  }
  if (code !== 0) {
    const stderr = await new Response(proc.stderr).text().catch(() => '');
    rmSync(outDir, { recursive: true, force: true });
    throw new Error(`Demucs failed with exit code ${code}: ${stderr.slice(-500) || 'no error text'}`);
  }
  const files = walkAudioFiles(outDir).map((file) => ({ file, label: stemLabelFromFile(file) }));
  if (!files.length) { rmSync(outDir, { recursive: true, force: true }); throw new Error('Demucs finished without writing stem files. Check its output in the terminal.'); }
  setProgress(84);
  return { files, cleanup: [outDir], engine: `Demucs local CLI (${modelName})` };
}

export async function resolveStemProvider(providerId: string): Promise<'elevenlabs' | 'replicate' | 'demucs-local'> {
  const store = loadStore();
  const canEleven = store.providers.elevenlabs?.enabled !== false && Boolean(getKey(defOf('elevenlabs')!, store.providers.elevenlabs || {}));
  const canReplicate = store.providers.replicate?.enabled !== false && Boolean(getKey(defOf('replicate')!, store.providers.replicate || {}));
  const canLocal = store.providers['demucs-local']?.enabled !== false && Boolean(findDemucsCli());
  const req = String(providerId || 'auto');
  if (req === 'auto' || req === '') {
    if (canEleven) return 'elevenlabs';
    if (canReplicate) return 'replicate';
    if (canLocal) return 'demucs-local';
    throw new Error('No stem separation provider is ready. Add an ElevenLabs or Replicate API key in the Provider Manager, or install Demucs on this computer.');
  }
  if (req === 'elevenlabs') { if (!canEleven) throw new Error('ElevenLabs has no API key. Add one in the Provider Manager.'); return 'elevenlabs'; }
  if (req === 'replicate') { if (!canReplicate) throw new Error('Replicate has no API token. Add one in the Provider Manager.'); return 'replicate'; }
  if (req === 'demucs-local') { if (!canLocal) throw new Error('Demucs was not found on PATH. Install Demucs with "uv tool install demucs", then restart MODUS.'); return 'demucs-local'; }
  throw new Error('Unknown stem separation provider.');
}

async function runGenerate(v: MusicAiInput, setProgress: (p: number) => void): Promise<GeneratedAudio> {
  const store = loadStore();
  const cfg = store.providers[v.providerId] || {};
  const def = defOf(v.providerId)!;
  const key = getKey(def, cfg);
  switch (v.providerId) {
    case 'elevenlabs': return elevenLabsGenerate(v, key, setProgress);
    case 'stability': return stabilityGenerate(v, key, setProgress);
    case 'replicate': return replicateGenerate(v, key, setProgress);
    case 'acestep-local': return aceStepLocalGenerate(v, key, setProgress);
    default: throw new Error(`${def.name} cannot generate music.`);
  }
}

export async function musicGenerateJob(input: any, job: any, setProgress: (p: number) => void): Promise<any> {
  const v = validateMusicAiInput(input);
  v.projectId = input.projectId || job?.project_id || undefined;
  await assertProviderCanGenerate(v);
  const histId = uid('aih_');
  const title = v.title || v.prompt.slice(0, 60) || 'AI Song';
  appendHistory({ id: histId, provider: v.providerId, mode: v.mode, title, prompt: v.prompt.slice(0, 240), at: now(), jobId: job?.id || '', status: 'running' });
  let gen: GeneratedAudio | null = null;
  try {
    gen = await runGenerate(v, setProgress);
    setProgress(93);
    const modeText = v.mode === 'instrumental' ? 'Instrumental' : v.mode === 'lyrics' ? 'Lyrics Song' : v.mode === 'custom' ? 'Custom Song' : 'AI Song';
    const asset = await createAssetFromPath(gen.path, {
      name: `${title} — ${modeText}.${gen.ext}`, kind: 'audio', ext: gen.ext,
      projectId: v.projectId || null, ownerId: job?.user_id || null,
      tags: ['ai-music', 'generated', v.providerId, v.mode, gen.model],
      source: 'music-studio-pro',
      meta: {
        engine: gen.engine, provider: gen.provider, providerName: defOf(v.providerId)?.name || v.providerId, model: gen.model, mode: v.mode,
        prompt: v.prompt, style: v.style, lyrics: v.lyrics, title, instrumental: v.instrumental,
        durationSec: gen.durationSec ?? v.durationSec, bpm: v.bpm ?? null, keyScale: v.keyScale || null, timeSignature: v.timeSignature || null,
        seed: v.seed ?? null, external: v.providerId !== 'acestep-local', notice: gen.notice || null,
      },
    });
    updateHistory(histId, { status: 'done', assetId: asset.id });
    return { asset, assets: [asset], provider: v.providerId, mode: v.mode, model: gen.model };
  } catch (e: any) {
    updateHistory(histId, { status: 'failed', error: String(e?.message || e).slice(0, 300) });
    throw e;
  } finally {
    if (gen) for (const p of gen.cleanup) { try { if (existsSync(p)) { if (statSync(p).isDirectory()) rmSync(p, { recursive: true, force: true }); else unlinkSync(p); } } catch { /* best effort */ } }
  }
}

export async function musicStemsJob(input: any, job: any, setProgress: (p: number) => void): Promise<any> {
  const row = assetRow(String(input.assetId || ''));
  if (!row) throw new Error('Source audio asset not found.');
  if (row.kind !== 'audio') throw new Error('Stem separation needs an audio asset.');
  const provider = await resolveStemProvider(String(input.providerId || 'auto'));
  const projectId = input.projectId || row.project_id || job?.project_id || null;
  const baseName = String(row.name || 'Track').replace(/\.[^.]+$/, '');
  const histId = uid('aih_');
  appendHistory({ id: histId, provider, mode: 'stems', title: `Stems · ${baseName}`, prompt: `Separate stems from ${row.name}`, at: now(), jobId: job?.id || '', status: 'running' });
  let result: { files: { file: string; label: string }[]; cleanup: string[]; engine: string } | null = null;
  try {
    let model = String(input.model || '');
    if (provider === 'elevenlabs') {
      model = model === 'two_stems_v1' ? 'two_stems_v1' : 'six_stems_v1';
      const store = loadStore();
      result = await elevenLabsStems(row, getKey(defOf('elevenlabs')!, store.providers.elevenlabs || {}), model, setProgress);
    } else if (provider === 'replicate') {
      const store = loadStore();
      result = await replicateStems(row, getKey(defOf('replicate')!, store.providers.replicate || {}), setProgress);
    } else {
      result = await localDemucsStems(row, model || 'htdemucs', setProgress);
    }
    setProgress(88);
    const assets: any[] = [];
    const stems: { name: string; asset: any }[] = [];
    const usedNames: Record<string, number> = {};
    for (const f of result.files) {
      let label = f.label || 'Stem';
      if (usedNames[label] !== undefined) { usedNames[label] += 1; label = `${label} ${usedNames[label] + 1}`; } else usedNames[label] = 0;
      const ext = extname(f.file).slice(1).toLowerCase() || 'wav';
      const stemKey = label.toLowerCase().replace(/\s+\d+$/, '').replace(/\s+/g, '-');
      const asset = await createAssetFromPath(f.file, {
        name: `${baseName} — ${label}.${ext}`, kind: 'audio', ext, projectId, ownerId: job?.user_id || null,
        tags: [...parseJson<string[]>(row.tags, []), 'stem', 'stems', provider, stemKey],
        source: 'music-studio-pro',
        meta: { derivedFrom: row.id, stem: label, stemKey, provider, engine: result.engine, notice: 'Separated from an existing recording. Stem quality depends on the source mix and model.' },
      });
      assets.push(asset);
      stems.push({ name: label, asset });
      setProgress(88 + Math.min(8, assets.length));
    }
    updateHistory(histId, { status: 'done', assetId: assets[0]?.id });
    return { assets, stems, provider, sourceAssetId: row.id, engine: result.engine };
  } catch (e: any) {
    updateHistory(histId, { status: 'failed', error: String(e?.message || e).slice(0, 300) });
    throw e;
  } finally {
    if (result) for (const p of result.cleanup) { try { if (existsSync(p)) { if (statSync(p).isDirectory()) rmSync(p, { recursive: true, force: true }); else unlinkSync(p); } } catch { /* best effort */ } }
  }
}
