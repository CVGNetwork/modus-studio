// MODUS Music Studio Pro — AI Music Studio client helpers.
// Server calls keep API keys server-side. Local lyric tools are deterministic
// template generators and are labelled as rule-based in the UI.

import { api, waitForJob } from '../api';

export type MusicProviderModel = { id: string; label: string };

export type MusicProviderInfo = {
  id: string;
  name: string;
  description: string;
  requiresKey: boolean;
  hasKey: boolean;
  configured: boolean;
  enabled: boolean;
  capabilities: string[];
  models: MusicProviderModel[];
  defaultModel?: string;
  settings: Record<string, any>;
  localAvailable?: boolean | null;
  statusNote?: string;
  docsUrl?: string;
};

export type AiMusicProviderPatch = {
  apiKey?: string;
  baseUrl?: string;
  token?: string;
  enabled?: boolean;
  defaultModel?: string;
  settings?: Record<string, any>;
};

export type AiMusicMode = 'simple' | 'custom' | 'instrumental' | 'lyrics' | 'extend' | 'remake';

export const AI_MODE_LABELS: Record<AiMusicMode, { label: string; desc: string }> = {
  simple: { label: 'Simple', desc: 'Describe the song in one prompt and let the provider build it.' },
  custom: { label: 'Custom', desc: 'Control genre, mood, tempo, key, structure, vocals and production.' },
  instrumental: { label: 'Instrumental', desc: 'Generate music with no vocals.' },
  lyrics: { label: 'Lyrics to Song', desc: 'Use your own lyrics and arrange them into song sections.' },
  extend: { label: 'Extend', desc: 'Continue an existing generated track or stem.' },
  remake: { label: 'Remake / Variation', desc: 'Create a new arrangement or variation of audio you own.' },
};

export type AiGenerateRequest = {
  providerId: string;
  mode: AiMusicMode;
  prompt: string;
  lyrics?: string;
  title?: string;
  instrumental?: boolean;
  durationSec: number;
  model?: string;
  seed?: number;
  bpm?: number;
  keyScale?: string;
  timeSignature?: string;
  styleTags?: string[];
  sourceAssetId?: string;
};

export type AiGenerationSettings = {
  providerId: string;
  mode: AiMusicMode;
  prompt: string;
  lyrics: string;
  title: string;
  instrumental: boolean;
  durationSec: number;
  model: string;
  seed: string;
  bpm: number;
  keyScale: string;
  timeSignature: string;
  vocalType: string;
  vocalGender: string;
  vocalIntensity: string;
  vocalStyle: string;
  language: string;
  genre: string;
  subgenre: string;
  mood: string;
  energy: string;
  instrumentation: string;
  productionStyle: string;
  structure: string;
  musicalDirection: string;
  includeSections: string[];
  styleTags: string[];
  sourceAssetId: string;
};

export type AiPromptPreset = {
  id: string;
  name: string;
  prompt: string;
  genre: string;
  mood: string;
  styleTags: string[];
};

export type PromptHistoryItem = { id: string; text: string; at: string; mode?: AiMusicMode; title?: string };
export type SavedGeneration = { name: string; savedAt: string; settings: AiGenerationSettings };

export const AI_DURATION_OPTIONS = [
  { value: 30, label: '30 sec' },
  { value: 60, label: '1 min' },
  { value: 90, label: '1 min 30 sec' },
  { value: 120, label: '2 min' },
  { value: 180, label: '3 min' },
  { value: 240, label: '4 min' },
  { value: 300, label: '5 min' },
  { value: 380, label: '6 min 20 sec' },
  { value: 600, label: '10 min' },
];

export const AI_VOCAL_STYLES = ['Rap', 'Singing', 'Spoken word', 'Whispering', 'Aggressive', 'Melodic', 'Atmospheric', 'Distorted', 'Chanted', 'Harmonized'];
export const AI_VOCAL_GENDERS = ['Any', 'Female', 'Male', 'Duet', 'Group / Choir', 'Androgynous'];
export const AI_VOCAL_INTENSITIES = ['Soft', 'Medium', 'Powerful'];
export const AI_LANGUAGES = ['English', 'Spanish', 'French', 'German', 'Portuguese', 'Italian', 'Japanese', 'Korean', 'Instrumental (no language)'];
export const AI_SONG_SECTIONS = ['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Post-Chorus', 'Breakdown', 'Bridge', 'Drop', 'Rap Verse', 'Outro'];
export const AI_LYRIC_SECTION_TYPES = AI_SONG_SECTIONS;
export const AI_ENERGY_LEVELS = ['Low', 'Medium', 'High', 'Explosive'];

export const AI_GENRE_PRESETS = [
  'Industrial techno', 'Dark synthwave', 'Cyberpunk electronic', 'Trap', 'Drill', 'Boom bap', 'Lo-fi hip hop', 'House', 'Progressive house',
  'Drum and bass', 'Dubstep', 'Ambient', 'Cinematic score', 'Orchestral', 'Synth pop', 'Indie rock', 'Alt metal', 'R&B', 'Neo soul',
  'Jazz fusion', 'Funk', 'Reggae', 'Afrobeat', 'Pop punk', 'Piano ballad', 'Chiptune', 'Experimental noise',
];

export const AI_MOOD_PRESETS = [
  'Dark', 'Aggressive', 'Haunting', 'Melancholic', 'Hopeful', 'Euphoric', 'Chill', 'Dreamy', 'Epic', 'Tense', 'Mysterious',
  'Nostalgic', 'Romantic', 'Triumphant', 'Gritty', 'Playful', 'Serene', 'Paranoid',
];

export const AI_INSTRUMENT_PRESETS = [
  'Distorted bass', '808 sub bass', 'Analog saw lead', 'FM electric piano', 'Warm analog pads', 'Wavetable plucks', 'Granular textures',
  'Live drums', 'Electronic drum machine', 'TR-style percussion', 'Choir', 'Strings section', 'Brass section', 'Woodwinds',
  'Pipe organ', 'Piano', 'Acoustic guitar', 'Electric guitar', 'Rhodes', 'Arpeggiated synth', 'Modular blips', 'Sound design risers',
  'Cinematic impacts', 'Foley percussion',
];

export const AI_PRODUCTION_PRESETS = [
  'Club mastering', 'Streaming loud and clean', 'Vintage tape saturation', 'Wide stereo mix', 'Dry and intimate', 'Lo-fi cassette',
  'Cinematic widescreen', 'Heavy compression and distortion', 'Clean jazz club', 'Bedroom pop', 'Wall of sound', 'Minimal dub',
];

export const AI_VOCAL_PRESETS = [
  'Haunting female vocal with reverb', 'Aggressive male rap vocals', 'Whispered close vocal', 'Chanted group vocals',
  'Melodic pop hook vocal', 'Distorted screamo vocal', 'Soulful R&B runs', 'Spoken word narration', 'Robotic vocoder vocal',
  'Harmonized choir backing',
];

export const AI_PROMPT_TEMPLATES: { id: string; name: string; hint: string; sections: { label: string; placeholder: string }[] }[] = [
  {
    id: 'full_production', name: 'Full production brief', hint: 'Describe genre, drums, bass, harmony, vocals, atmosphere and mix.',
    sections: [
      { label: 'Genre and era', placeholder: 'Dark aggressive industrial techno, late 90s warehouse' },
      { label: 'Drums', placeholder: 'Heavy four-on-the-floor kick, distorted snare, metallic hats, glitch fills' },
      { label: 'Bass and synths', placeholder: 'Overdriven Reese bass, haunting detuned pads, acid lead' },
      { label: 'Vocals', placeholder: 'Haunting female vocal, whispered verses, chanted chorus' },
      { label: 'Structure and energy', placeholder: 'Cold intro, tense build, explosive drop, cinematic breakdown, hard outro' },
      { label: 'Mix and master', placeholder: 'Wide stereo mix, tape saturation, loud club master' },
    ],
  },
  {
    id: 'rap_beat', name: 'Rap / hip-hop record', hint: 'Beat, 808, flow and hook direction.',
    sections: [
      { label: 'Subgenre', placeholder: 'Dark Memphis trap or boom bap' },
      { label: 'Tempo and feel', placeholder: '140 BPM, half-time drums, heavy swing' },
      { label: 'Drums and 808', placeholder: 'Hard kick, crisp snare, rolling hi-hats, sliding 808 bass' },
      { label: 'Sample / melody', placeholder: 'Dusty soul sample, eerie choir, detuned keys' },
      { label: 'Vocal delivery', placeholder: 'Aggressive male rap verse, melodic female hook, ad-libs' },
      { label: 'Structure', placeholder: 'Hook, 16-bar verse, hook, bridge, verse, hook out' },
    ],
  },
  {
    id: 'cinematic', name: 'Cinematic score', hint: 'Orchestration, thematic idea and dynamics.',
    sections: [
      { label: 'Scene', placeholder: 'Final standoff in a burning wasteland city at dawn' },
      { label: 'Orchestration', placeholder: 'Low strings ostinato, heroic brass, choir, hybrid drums' },
      { label: 'Theme', placeholder: 'A four-note rising motif that returns in the brass' },
      { label: 'Dynamics', placeholder: 'Quiet opening, slow build, huge climax at 60 percent, fragile outro' },
      { label: 'Texture and mix', placeholder: 'Huge cinematic hall reverb, deep sub, wide percussion' },
    ],
  },
  {
    id: 'electronic_loop', name: 'Electronic club track', hint: 'Groove, sound design and DJ structure.',
    sections: [
      { label: 'Style', placeholder: 'Melodic techno or progressive house, 124 BPM' },
      { label: 'Groove', placeholder: 'Driving kick, offbeat open hats, tight clap, shaker groove' },
      { label: 'Sound design', placeholder: 'Analog arp, wide detuned pads, liquid bass, glitch transitions' },
      { label: 'Structure', placeholder: 'DJ intro, groove, breakdown, euphoric drop, second drop, outro' },
      { label: 'Production', placeholder: 'Clean club mix, deep low end, bright airy top' },
    ],
  },
  {
    id: 'ballad', name: 'Emotional ballad', hint: 'Story, harmony and restrained vocal.',
    sections: [
      { label: 'Story', placeholder: 'Two people saying goodbye at a train station in the rain' },
      { label: 'Genre and tempo', placeholder: 'Cinematic piano ballad, 72 BPM' },
      { label: 'Instruments', placeholder: 'Grand piano, soft strings, warm bass, subtle brushed drums' },
      { label: 'Vocal', placeholder: 'Intimate fragile female vocal, soft harmonies in the last chorus' },
      { label: 'Structure', placeholder: 'Piano intro, verse, pre-chorus, chorus, bridge, final chorus, piano outro' },
    ],
  },
];

export const AI_PROMPT_PRESETS: AiPromptPreset[] = [
  { id: 'industrial_techno', name: 'Dark industrial techno', genre: 'Industrial techno', mood: 'Aggressive', styleTags: ['industrial techno', 'distorted bass', 'haunting female vocals', 'heavy electronic drums', 'glitch effects', 'cinematic breakdown'], prompt: 'Dark aggressive industrial techno with distorted bass, haunting female vocals, heavy electronic drums, glitch effects, and a cinematic breakdown.' },
  { id: 'cyberpunk_chase', name: 'Cyberpunk chase', genre: 'Dark synthwave', mood: 'Tense', styleTags: ['synthwave', 'analog arpeggio', 'punchy drums', 'gritty bass', 'neon atmosphere'], prompt: 'Fast cyberpunk synthwave chase with racing analog arpeggios, punchy drum machine, gritty bass, glowing neon pads and a dramatic final lift.' },
  { id: 'memphis_trap', name: 'Dark Memphis trap', genre: 'Trap', mood: 'Dark', styleTags: ['trap', '808 slides', 'dark piano', 'phonk cowbell', 'aggressive rap'], prompt: 'Dark Memphis trap beat with heavy 808 slides, crisp rolling hats, eerie piano loop, distorted vocal chops and an aggressive rap hook.' },
  { id: 'lofi_rain', name: 'Lo-fi rain study', genre: 'Lo-fi hip hop', mood: 'Chill', styleTags: ['lofi hip hop', 'vinyl noise', 'jazzy keys', 'soft boom bap drums'], prompt: 'Warm lo-fi hip hop with dusty boom bap drums, jazzy Rhodes chords, vinyl crackle, soft bass and rain outside the window.' },
  { id: 'cinematic_trailer', name: 'Epic trailer score', genre: 'Cinematic score', mood: 'Epic', styleTags: ['orchestral', 'hybrid percussion', 'choir', 'brass', 'rising tension'], prompt: 'Epic cinematic trailer score with low string ostinato, thunderous hybrid percussion, heroic brass fanfare, choir and a massive final impact.' },
  { id: 'house_sunset', name: 'Melodic house sunset', genre: 'Progressive house', mood: 'Euphoric', styleTags: ['melodic house', 'warm bassline', 'plucked synths', 'soft female vocal'], prompt: 'Uplifting melodic house at 122 BPM with warm rolling bass, plucked analog chords, airy pads, soft female vocal hook and a clean club mix.' },
  { id: 'midtempo_dnb', name: 'Liquid drum and bass', genre: 'Drum and bass', mood: 'Hopeful', styleTags: ['liquid dnb', 'fast breakbeats', 'reese bass', 'piano chords', 'airy vocal'], prompt: 'Liquid drum and bass with fast rolling breakbeats, warm sub bass, lush piano chords, airy female vocal and a soulful atmosphere.' },
  { id: 'horror_ambient', name: 'Horror ambient bed', genre: 'Ambient', mood: 'Haunting', styleTags: ['dark ambient', 'granular textures', 'sub drone', 'bowed metal', 'whispers'], prompt: 'Slow horror ambient soundscape with sub drones, bowed metal, granular textures, distant whispers and no drums.' },
];

// ---------- Provider client ----------

export async function getMusicProviders(): Promise<{ providers: MusicProviderInfo[]; history: any[] }> {
  const data = await api<{ providers: MusicProviderInfo[]; history?: any[] }>('/api/music/ai/providers');
  return { providers: Array.isArray(data.providers) ? data.providers : [], history: Array.isArray(data.history) ? data.history : [] };
}

export async function saveMusicProvider(id: string, patch: AiMusicProviderPatch): Promise<{ provider: MusicProviderInfo }> {
  const data = await api<{ provider: MusicProviderInfo }>(`/api/music/ai/providers/${encodeURIComponent(id)}`, { method: 'PUT', body: patch });
  return data;
}

export async function testMusicProvider(id: string): Promise<{ ok: boolean; message: string }> {
  const data = await api<{ ok: boolean; message?: string }>(`/api/music/ai/providers/${encodeURIComponent(id)}/test`, { method: 'POST', body: {} });
  return { ok: Boolean(data.ok), message: String(data.message || (data.ok ? 'Connection check passed.' : 'Connection check failed.')) };
}

export async function generateAiMusic(req: AiGenerateRequest): Promise<{ job: any }> {
  return await api<{ job: any }>('/api/music/ai/generate', { method: 'POST', body: req });
}

export async function separateStems(assetId: string, providerId = 'auto'): Promise<{ job: any }> {
  return await api<{ job: any }>('/api/music/ai/stems', { method: 'POST', body: { assetId, providerId } });
}

export async function generateAiMusicAndWait(req: AiGenerateRequest, onUpdate?: (job: any) => void): Promise<any> {
  const { job } = await generateAiMusic(req);
  return await waitForJob(job.id, onUpdate);
}

export async function separateStemsAndWait(assetId: string, providerId = 'auto', onUpdate?: (job: any) => void): Promise<any> {
  const { job } = await separateStems(assetId, providerId);
  return await waitForJob(job.id, onUpdate);
}

export function providerSupports(provider: Pick<MusicProviderInfo, 'capabilities'> | null | undefined, mode: AiMusicMode): boolean {
  return Boolean(provider && Array.isArray(provider.capabilities) && provider.capabilities.includes(mode));
}

// ---------- Prompt builder ----------

export function buildAiPrompt(settings: Partial<AiGenerationSettings>): string {
  const s = settings || {};
  const parts: string[] = [];
  const head = [s.genre, s.subgenre].filter((x) => x && String(x).trim()).join(' / ');
  const moodEnergy = [s.mood, s.energy && `${s.energy} energy`].filter((x) => x && String(x).trim()).join(', ');
  if (head) parts.push(`Style: ${head}${moodEnergy ? ` (${moodEnergy})` : ''}.`);
  else if (moodEnergy) parts.push(`Mood: ${moodEnergy}.`);
  if (s.instrumentation?.trim()) parts.push(`Instrumentation: ${s.instrumentation.trim()}.`);
  const vocalBits = [
    s.vocalType && s.vocalType !== 'Instrumental' ? s.vocalType : '',
    s.vocalGender && s.vocalGender !== 'Any' ? `${s.vocalGender} voice` : '',
    s.vocalStyle ? `${s.vocalStyle} delivery` : '',
    s.vocalIntensity ? `${s.vocalIntensity} intensity` : '',
  ].filter(Boolean);
  if (s.instrumental || s.mode === 'instrumental') parts.push('Instrumental: no vocals.');
  else if (vocalBits.length) parts.push(`Vocals: ${vocalBits.join(', ')}.`);
  if (s.language && !/^instrumental/i.test(s.language)) parts.push(`Language: ${s.language}.`);
  if (s.productionStyle?.trim()) parts.push(`Production: ${s.productionStyle.trim()}.`);
  if (s.musicalDirection?.trim()) parts.push(`Musical direction: ${s.musicalDirection.trim()}.`);
  if (s.structure?.trim()) parts.push(`Structure: ${s.structure.trim()}.`);
  if (Array.isArray(s.styleTags) && s.styleTags.length) parts.push(`Tags: ${s.styleTags.join(', ')}.`);
  if (s.prompt?.trim()) parts.push(s.prompt.trim());
  if (s.bpm) parts.push(`Tempo: ${s.bpm} BPM.`);
  if (s.keyScale?.trim()) parts.push(`Key: ${s.keyScale.trim()}.`);
  if (s.timeSignature && s.timeSignature !== 'auto') parts.push(`Time signature: ${s.timeSignature}.`);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

// ---------- Local storage helpers ----------

export const AI_SAVED_GEN_KEY = 'modus.music.ai.saved.v1';
export const AI_FAVORITE_PROMPT_KEY = 'modus.music.ai.favprompts.v1';
export const AI_PROMPT_HISTORY_KEY = 'modus.music.ai.history.v1';

export function defaultAiSettings(providerId = 'modus-local'): AiGenerationSettings {
  return {
    providerId, mode: 'simple', prompt: '', lyrics: '', title: '',
    instrumental: false, durationSec: 120, model: '', seed: '', bpm: 110, keyScale: 'A minor',
    timeSignature: '4/4', vocalType: 'Lead vocal', vocalGender: 'Any', vocalIntensity: 'Medium', vocalStyle: 'Singing',
    language: 'English', genre: '', subgenre: '', mood: '', energy: 'High', instrumentation: '', productionStyle: '',
    structure: 'Intro, Verse, Pre-Chorus, Chorus, Bridge, Chorus, Outro', musicalDirection: '', includeSections: ['Intro', 'Verse', 'Chorus', 'Bridge', 'Outro'], styleTags: [],
    sourceAssetId: '',
  };
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: any): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadGenerationSettings(): AiGenerationSettings {
  const base = defaultAiSettings();
  const raw = readJson<Partial<AiGenerationSettings> | null>(AI_SAVED_GEN_KEY, null);
  if (!raw || typeof raw !== 'object') return base;
  const listKeys: (keyof AiGenerationSettings)[] = ['includeSections', 'styleTags'];
  const out: any = { ...base };
  for (const key of Object.keys(base)) {
    const v = (raw as any)[key];
    if (v === undefined || v === null) continue;
    if (listKeys.includes(key as keyof AiGenerationSettings)) {
      if (Array.isArray(v)) out[key] = v.filter((x) => typeof x === 'string');
    } else if (typeof (base as any)[key] === 'number') {
      const n = Number(v);
      if (Number.isFinite(n)) out[key] = n;
    } else if (typeof (base as any)[key] === 'boolean') {
      out[key] = Boolean(v);
    } else {
      out[key] = String(v);
    }
  }
  return out as AiGenerationSettings;
}

export function saveGenerationSettings(settings: AiGenerationSettings): boolean {
  return writeJson(AI_SAVED_GEN_KEY, { ...settings, savedAt: new Date().toISOString() });
}

export function readSavedGenerations(): SavedGeneration[] {
  const raw = readJson<any[]>(AI_SAVED_GEN_KEY + '.presets', []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s) => s && typeof s === 'object' && s.settings && typeof s.settings === 'object')
    .map((s) => ({ name: String(s.name || 'Untitled preset').slice(0, 80), savedAt: String(s.savedAt || new Date().toISOString()), settings: { ...defaultAiSettings(), ...s.settings } }))
    .slice(0, 60);
}

export function saveNamedGeneration(name: string, settings: AiGenerationSettings): boolean {
  const label = name.trim().slice(0, 80);
  if (!label) return false;
  const list = readSavedGenerations().filter((s) => s.name !== label);
  list.unshift({ name: label, savedAt: new Date().toISOString(), settings: { ...settings } });
  return writeJson(AI_SAVED_GEN_KEY + '.presets', list.slice(0, 60));
}

export function deleteNamedGeneration(name: string): void {
  const list = readSavedGenerations().filter((s) => s.name !== name);
  writeJson(AI_SAVED_GEN_KEY + '.presets', list);
}

export function readPromptHistory(): PromptHistoryItem[] {
  const raw = readJson<PromptHistoryItem[]>(AI_PROMPT_HISTORY_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((h) => h && typeof h.text === 'string' && h.text.trim())
    .map((h) => ({ id: String(h.id || `ph_${Math.random().toString(36).slice(2)}`), text: String(h.text).slice(0, 4000), at: String(h.at || new Date().toISOString()), mode: h.mode, title: h.title }))
    .slice(0, 60);
}

export function addPromptHistory(text: string, opts: { mode?: AiMusicMode; title?: string } = {}): PromptHistoryItem[] {
  const value = text.trim();
  if (!value) return readPromptHistory();
  const item: PromptHistoryItem = {
    id: `ph_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    text: value.slice(0, 4000), at: new Date().toISOString(), mode: opts.mode, title: opts.title?.slice(0, 120),
  };
  const list = [item, ...readPromptHistory().filter((h) => h.text !== item.text)].slice(0, 60);
  writeJson(AI_PROMPT_HISTORY_KEY, list);
  return list;
}

export function clearPromptHistory(): void {
  writeJson(AI_PROMPT_HISTORY_KEY, []);
}

export function readFavoritePrompts(): string[] {
  const raw = readJson<string[]>(AI_FAVORITE_PROMPT_KEY, []);
  return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : [];
}

export function toggleFavoritePrompt(text: string): string[] {
  const value = text.trim();
  if (!value) return readFavoritePrompts();
  const cur = readFavoritePrompts();
  const next = cur.includes(value) ? cur.filter((x) => x !== value) : [value, ...cur].slice(0, 60);
  writeJson(AI_FAVORITE_PROMPT_KEY, next);
  return next;
}

// ---------- Local lyric tools (rule-based templates) ----------

function seedNumber(seed: string | number | undefined): number {
  if (typeof seed === 'number' && Number.isFinite(seed)) return seed >>> 0;
  const text = String(seed ?? '');
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function rng(seed: string | number | undefined): () => number {
  let a = seedNumber(seed) || 123456789;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LYR_STOP = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'from', 'about', 'song', 'track', 'music', 'make', 'create', 'write', 'generate', 'style', 'genre', 'mood', 'with', 'that', 'this', 'very', 'like', 'into', 'over']);

function wordsFrom(text: string): string[] {
  const out: string[] = [];
  for (const w of (text || '').toLowerCase().replace(/[^a-z0-9\s'-]+/g, ' ').split(/\s+/)) {
    const clean = w.replace(/^['-]+|['-]+$/g, '');
    if (clean.length >= 3 && !LYR_STOP.has(clean) && !out.includes(clean)) out.push(clean);
  }
  return out;
}

function pick<T>(r: () => number, list: T[]): T {
  return list[Math.floor(r() * list.length) % list.length];
}

const LYRIC_THEMES: Record<string, { nouns: string[]; images: string[]; verbs: string[] }> = {
  dark: { nouns: ['shadow', 'signal', 'silence', 'storm'], images: ['blackout sky', 'broken streetlight', 'static on the radio'], verbs: ['burn', 'break', 'haunt'] },
  aggressive: { nouns: ['pressure', 'engine', 'thunder', 'concrete'], images: ['sirens in the distance', 'fists against the glass', 'sparks on the wire'], verbs: ['hit', 'tear', 'ignite'] },
  chill: { nouns: ['rain', 'window', 'coffee', 'afternoon'], images: ['soft gray morning', 'vinyl spinning slow', 'clouds across the rooftop'], verbs: ['drift', 'breathe', 'float'] },
  epic: { nouns: ['horizon', 'kingdom', 'fire', 'crown'], images: ['mountains in the dawn', 'banners in the wind', 'a city made of light'], verbs: ['rise', 'conquer', 'stand'] },
  romantic: { nouns: ['heartbeat', 'midnight', 'letter', 'promise'], images: ['hands against the cold', 'streetlights in the rain', 'your name in the quiet'], verbs: ['hold', 'remember', 'stay'] },
  default: { nouns: ['midnight', 'echo', 'horizon', 'spark'], images: ['neon in the rain', 'shadows on the highway', 'voices in the static'], verbs: ['run', 'call', 'carry'] },
};

function themeFor(mood: string, genre: string): { nouns: string[]; images: string[]; verbs: string[] } {
  const t = `${mood} ${genre}`.toLowerCase();
  const key = /dark|horror|tense|paranoid|mysterious/.test(t) ? 'dark'
    : /aggressive|angry|gritty|metal|punk|industrial|trap/.test(t) ? 'aggressive'
      : /chill|calm|serene|dreamy|ambient|lofi|lo-fi/.test(t) ? 'chill'
        : /epic|triumphant|heroic|cinematic|orchestral/.test(t) ? 'epic'
          : /romantic|melancholic|nostalgic|hopeful|sad/.test(t) ? 'romantic' : 'default';
  return LYRIC_THEMES[key] || LYRIC_THEMES.default;
}

function fillLine(template: string, words: string[], theme: { nouns: string[]; images: string[]; verbs: string[] }, r: () => number): string {
  const nouns = words.length ? words : theme.nouns;
  const swaps: Record<string, string> = {
    '{noun}': pick(r, nouns), '{noun2}': pick(r, nouns), '{image}': words.length > 1 ? `${pick(r, words)} in the ${pick(r, theme.nouns)}` : pick(r, theme.images),
    '{verb}': pick(r, theme.verbs), '{place}': pick(r, ['city', 'highway', 'ocean', 'rooftop', 'station']),
  };
  let out = template;
  for (const [k, v] of Object.entries(swaps)) out = out.split(k).join(v);
  return out.charAt(0).toUpperCase() + out.slice(1);
}

function sectionLines(kindRaw: string, opts: { prompt: string; genre: string; mood: string; vocalStyle: string }, words: string[], r: () => number): string[] {
  const kind = kindRaw.toLowerCase().replace(/[^a-z]/g, '');
  const theme = themeFor(opts.mood, opts.genre);
  const verse = [
    'I walk through {image} with your {noun} on my mind',
    'Every step on the {place} leaves a {noun} behind',
    'They told me not to {verb}, but the {noun2} calls my name',
    'Another quiet morning and it feels the same',
    'The radio is whispering a {noun} I used to know',
    'I built a little kingdom out of {noun2} and smoke',
  ];
  const pre = [
    'Can you feel the {noun} rising?',
    'Hold your breath, the {noun2} is getting louder',
    'One more step and we are over the edge',
    'Count to three and let the {place} begin',
  ];
  const chorus = [
    '{verb} with the {noun}, we are never coming down',
    'We are {noun2} in the {place}, burning like a crown',
    'Hold on, hold on, let the {noun} carry us home',
    'We are wild and alive, we are not alone',
  ];
  const bridge = [
    'Take it slow, let the {noun} fade away',
    'All the {noun2} we carried turns to gold',
    'If the {place} falls, I will still be here',
    'Quiet now, the {image} knows our name',
  ];
  const outro = [
    'The {noun} fades out slow',
    'Carry the {noun2} home',
    'We are the {image} still',
    'One last {noun} before the silence',
  ];
  const intro = ['(', 'vocals)', '(breath)'];
  if (kind.startsWith('intro')) return [`[Intro]`, opts.vocalStyle.toLowerCase() === 'spoken word' ? 'The room goes quiet.' : '(soft breath, distant pulse)', ''];
  if (kind.startsWith('pre')) return [`[Pre-Chorus]`, ...pre.slice(0, 2).map((t) => fillLine(t, words, theme, r)), ''];
  if (kind.startsWith('chorus') || kind.startsWith('post')) return [`[${kindRaw}]`, ...chorus.map((t) => fillLine(t, words, theme, r)), ''];
  if (kind.startsWith('bridge')) return [`[Bridge]`, ...bridge.slice(0, 3).map((t) => fillLine(t, words, theme, r)), ''];
  if (kind.startsWith('break')) return [`[Breakdown]`, '(low percussion, rising tension)', 'Hold on... hold on...', ''];
  if (kind.startsWith('drop')) return [`[Drop]`, '(instrumental drop)', ''];
  if (kind.startsWith('rap')) return [`[Rap Verse]`, ...verse.slice(1, 5).map((t) => fillLine(t, words, theme, r)), ''];
  if (kind.startsWith('outro')) return [`[Outro]`, ...outro.slice(0, 2).map((t) => fillLine(t, words, theme, r)), ''];
  void intro;
  return [`[${kindRaw}]`, ...verse.slice(0, 4).map((t) => fillLine(t, words, theme, r)), ''];
}

export function buildSectionPrompt(sectionName: string): string {
  const n = (sectionName || 'Verse').toLowerCase();
  if (n.includes('intro')) return '[Intro] sparse texture, set the mood, no full drums yet';
  if (n.includes('pre')) return '[Pre-Chorus] rising tension, lift the harmony, build into the chorus';
  if (n.includes('chorus')) return '[Chorus] biggest hook, full drums, layered vocals, memorable melody';
  if (n.includes('bridge')) return '[Bridge] contrast, strip back or change harmony, emotional peak';
  if (n.includes('outro')) return '[Outro] resolve and fade, leave a lasting motif';
  if (n.includes('rap')) return '[Rap Verse] tight rhythmic flow, punchy delivery, clear consonants';
  if (n.includes('drop')) return '[Drop] release the energy, heavy bass and drums';
  if (n.includes('break')) return '[Breakdown] remove drums, atmospheric textures, quiet tension';
  return '[Verse] clear storytelling, mid energy, leave room for the vocal';
}

export function writeLyrics(opts: { prompt: string; title?: string; genre?: string; mood?: string; vocalStyle?: string; sections?: string[]; seed?: string | number; language?: string }): string {
  const r = rng(opts.seed ?? opts.prompt ?? opts.title ?? 'modus');
  const words = wordsFrom(`${opts.prompt || ''} ${opts.title || ''}`);
  const sections = opts.sections && opts.sections.length ? opts.sections : ['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Verse', 'Chorus', 'Bridge', 'Outro'];
  const ctx = { prompt: opts.prompt || '', genre: opts.genre || '', mood: opts.mood || '', vocalStyle: opts.vocalStyle || 'Singing' };
  const lines = sections.map((s) => sectionLines(s, ctx, words, r).join('\n').trim());
  return lines.join('\n\n');
}

export function rewriteLyrics(text: string, style: 'punchier' | 'shorter' | 'rhymed' | 'darker' | 'poetic'): string {
  const src = (text || '').replace(/\r/g, '').trim();
  if (!src) return '';
  const out: string[] = [];
  for (const rawLine of src.split('\n')) {
    const line = rawLine.trim();
    if (!line) { out.push(''); continue; }
    if (/^\[.*\]$/.test(line) || /^\(.*\)$/.test(line)) { out.push(line); continue; }
    if (style === 'punchier') {
      const shortened = line.replace(/\b(really|very|just|actually|simply|somehow|quietly|slowly)\b/gi, '').replace(/\s+/g, ' ').trim();
      out.push(shortened.replace(/[.]+$/, '!'));
    } else if (style === 'shorter') {
      const words = line.split(/\s+/);
      out.push(words.length > 6 ? words.slice(0, Math.max(4, Math.ceil(words.length * 0.6))).join(' ').replace(/[,;:]$/, '') : line);
    } else if (style === 'darker') {
      out.push(line.replace(/\b(light|gold|sun|smile|warm|bright|hope|home)\b/gi, (m) => ({ light: 'shadow', gold: 'rust', sun: 'black sun', smile: 'silence', warm: 'cold', bright: 'hollow', hope: 'fear', home: 'ruin' } as Record<string, string>)[m.toLowerCase()] || m).replace(/[.]+$/, '.'));
    } else if (style === 'poetic') {
      out.push(line.replace(/\b(is|are|was|were|has|have)\b/gi, (m) => ({ is: 'becomes', are: 'become', was: 'became', were: 'became', has: 'holds', have: 'hold' } as Record<string, string>)[m.toLowerCase()] || m).replace(/[.]+$/, '...'));
    } else if (style === 'rhymed') {
      out.push(line);
    } else {
      out.push(line);
    }
  }
  let result = out.join('\n');
  if (style === 'rhymed') {
    // Pair each verse-like line with a simple end-rhyme partner from a real word family.
    const families: [string, string[]][] = [
      ['night', ['light', 'sight', 'fight']], ['fire', ['higher', 'wire', 'desire']], ['rain', ['pain', 'chain', 'again']],
      ['home', ['alone', 'stone', 'unknown']], ['heart', ['start', 'apart', 'dark']], ['sky', ['high', 'why', 'alive']],
      ['name', ['flame', 'same', 'game']], ['sound', ['ground', 'around', 'found']], ['road', ['load', 'mode', 'code']], ['time', ['line', 'sign', 'shine']],
    ];
    const lines = result.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim() || /^\[|^\(/.test(line.trim())) continue;
      const lower = line.toLowerCase();
      const fam = families.find(([end, words]) => !lower.endsWith(end) && words.some((w) => lower.endsWith(w)));
      if (fam && i + 1 < lines.length && lines[i + 1].trim() && !/^\[|^\(/.test(lines[i + 1].trim())) {
        const next = lines[i + 1].trim();
        const lastWord = next.split(/\s+/).pop()?.replace(/[^a-z]/gi, '').toLowerCase() || '';
        if (lastWord && fam[1].includes(lastWord)) continue;
        if (fam[1].includes(lastWord) || lastWord === fam[0]) continue;
        lines[i + 1] = next.replace(/[.!?]*$/, '') + ', ' + fam[1][0] + '.';
        i++;
      }
    }
    result = lines.join('\n');
  }
  return result;
}

const RHYME_FAMILIES: { suffixes: string[]; words: string[] }[] = [
  { suffixes: ['ight', 'ite'], words: ['light', 'night', 'sight', 'fight', 'bright', 'flight', 'height', 'plight', 'right', 'tonight'] },
  { suffixes: ['ire', 'ier'], words: ['fire', 'higher', 'wire', 'desire', 'entire', 'liar', 'spire', 'choir', 'tire', 'inspire'] },
  { suffixes: ['ain', 'ane', 'eign'], words: ['rain', 'pain', 'chain', 'again', 'train', 'plane', 'main', 'stay', 'flame', 'name'] },
  { suffixes: ['ome', 'own'], words: ['home', 'alone', 'stone', 'unknown', 'zone', 'throne', 'grown', 'own', 'bone', 'shown'] },
  { suffixes: ['art', 'ark'], words: ['heart', 'start', 'apart', 'dark', 'spark', 'mark', 'park', 'arc', 'shark', 'chart'] },
  { suffixes: ['ay', 'ey'], words: ['day', 'away', 'say', 'stay', 'way', 'play', 'grey', 'pray', 'decay', 'breakaway'] },
  { suffixes: ['ame', 'aim'], words: ['name', 'flame', 'same', 'game', 'frame', 'claim', 'came', 'tame', 'shame', 'blame'] },
  { suffixes: ['ound', 'ounde'], words: ['sound', 'ground', 'around', 'found', 'bound', 'wound', 'profound', 'down', 'crown', 'drown'] },
  { suffixes: ['oad', 'ode'], words: ['road', 'load', 'mode', 'code', 'flowed', 'glowed', 'showed', 'rode', 'abode', 'explode'] },
  { suffixes: ['ime', 'yme'], words: ['time', 'line', 'sign', 'shine', 'mine', 'fine', 'crime', 'climb', 'rhyme', 'sublime'] },
  { suffixes: ['old', 'oled'], words: ['gold', 'cold', 'hold', 'told', 'bold', 'sold', 'fold', 'old', 'rolled', 'control'] },
  { suffixes: ['ire', 'y'], words: ['sky', 'high', 'why', 'alive', 'drive', 'strive', 'fly', 'cry', 'goodbye', 'rise'] },
  { suffixes: ['ove', 'uv'], words: ['love', 'above', 'dove', 'glove', 'shove', 'of', 'enough', 'rough', 'tough', 'thereof'] },
  { suffixes: ['eel', 'eal'], words: ['feel', 'real', 'steel', 'heal', 'deal', 'wheel', 'reveal', 'seal', 'kneel', 'ideal'] },
  { suffixes: ['ear', 'eer'], words: ['fear', 'hear', 'near', 'clear', 'year', 'tear', 'appear', 'disappear', 'career', 'cheer'] },
  { suffixes: ['ake', 'aik'], words: ['wake', 'break', 'make', 'take', 'shake', 'lake', 'mistake', 'awake', 'forsake', 'quake'] },
  { suffixes: ['ow', 'oe'], words: ['glow', 'slow', 'go', 'know', 'low', 'shadow', 'arrow', 'tomorrow', 'follow', 'hollow'] },
  { suffixes: ['ing', 'ing'], words: ['sing', 'ring', 'king', 'wing', 'bring', 'string', 'swing', 'running', 'coming', 'burning'] },
  { suffixes: ['ide', 'ied'], words: ['ride', 'side', 'wide', 'inside', 'hide', 'tide', 'pride', 'slide', 'guide', 'divide'] },
  { suffixes: ['ore', 'oor'], words: ['more', 'before', 'door', 'floor', 'war', 'store', 'roar', 'explore', 'score', 'ignore'] },
  { suffixes: ['ate', 'ait'], words: ['late', 'wait', 'fate', 'gate', 'hate', 'great', 'straight', 'weight', 'create', 'escape'] },
  { suffixes: ['end', 'end'], words: ['end', 'friend', 'bend', 'send', 'lend', 'mend', 'pretend', 'defend', 'descend', 'ascend'] },
  { suffixes: ['one', 'own'], words: ['one', 'done', 'run', 'sun', 'none', 'begun', 'undone', 'gun', 'son', 'outrun'] },
  { suffixes: ['ast', 'assed'], words: ['last', 'past', 'fast', 'cast', 'blast', 'contrast', 'forecast', 'outcast', 'vast', 'passed'] },
  { suffixes: ['ing', 'ing'], words: ['dreaming', 'screaming', 'breathing', 'leaving', 'believing', 'falling', 'calling', 'hollow', 'crawling', 'burning'] },
  { suffixes: ['ain', 'ain'], words: ['train', 'brain', 'stain', 'remain', 'explain', 'contain', 'refrain', 'campaign', 'insane', 'domain'] },
  { suffixes: ['ire', 'ire'], words: ['entire', 'retire', 'require', 'admire', 'desire', 'fire', 'higher', 'wire', 'tire', 'choir'] },
  { suffixes: ['ound', 'ound'], words: ['surround', 'rewound', 'unbound', 'confound', 'astound', 'resound', 'background', 'playground', 'battleground', 'mound'] },
  { suffixes: ['ay', 'ay'], words: ['yesterday', 'runaway', 'getaway', 'someday', 'highway', 'always', 'doorway', 'hallway', 'someday', 'shadowplay'] },
  { suffixes: ['ow', 'ow'], words: ['below', 'window', 'rainbow', 'pillow', 'willow', 'bellow', 'mellow', 'yellow', 'follow', 'tomorrow'] },
];

export function rhymeSuggestions(word: string): string[] {
  const w = (word || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return [];
  const families = RHYME_FAMILIES.filter((f) => f.suffixes.some((s) => w.endsWith(s)));
  const found: string[] = [];
  if (families.length) for (const f of families) for (const cand of f.words) if (cand !== w && !found.includes(cand)) found.push(cand);
  else {
    // Fallback: words sharing the last two or three letters.
    const tail = w.length >= 4 ? w.slice(-3) : w.slice(-2);
    for (const f of RHYME_FAMILIES) for (const cand of f.words) if (cand !== w && cand.endsWith(tail) && !found.includes(cand)) found.push(cand);
  }
  return found.slice(0, 12);
}

export function generateAdlibs(lyrics: string): string[] {
  const text = (lyrics || '').toLowerCase();
  const out: string[] = [];
  if (/\b(yeah|yes|ay)\b/.test(text)) out.push('Yeah!');
  if (/\b(fire|burn|flame|light)\b/.test(text)) out.push('Let it burn!', '(hey!)');
  if (/\b(run|chase|fast|speed|drive)\b/.test(text)) out.push('Go!', 'Uh!');
  if (/\b(night|dark|shadow|silence)\b/.test(text)) out.push('(echo) ...', 'Hahaha (low)');
  if (/\b(hold|stay|wait|slow)\b/.test(text)) out.push('Hold on...', '(ooh)');
  if (/\b(we|us|together|alive)\b/.test(text)) out.push('We are alive!', 'Hey! Hey!');
  out.push('Uh-huh', 'Let\'s go!', 'Oh yeah');
  return Array.from(new Set(out)).slice(0, 12);
}

export function generateVocalArrangement(lyrics: string): { section: string; suggestion: string }[] {
  const out: { section: string; suggestion: string }[] = [];
  const src = lyrics || '';
  const re = /\[([^\]]+)\]/g;
  const matches: { name: string; index: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) matches.push({ name: m[1].trim(), index: m.index });
  const sections = matches.length ? matches.map((x) => x.name) : ['Verse', 'Chorus'];
  for (const raw of sections) {
    const s = raw.toLowerCase();
    if (s.includes('intro')) out.push({ section: raw, suggestion: 'No lead vocal. Use a soft breath, spoken teaser or wordless pad vocal.' });
    else if (s.includes('pre')) out.push({ section: raw, suggestion: 'Single lead voice, add a quieter double on the last two lines to lift into the chorus.' });
    else if (s.includes('chorus')) out.push({ section: raw, suggestion: 'Stack lead + two doubles + third above harmony. Add group ad-libs on line ends.' });
    else if (s.includes('bridge')) out.push({ section: raw, suggestion: 'Strip to one voice, add whispered double or low octave; open harmonies on the final line.' });
    else if (s.includes('rap')) out.push({ section: raw, suggestion: 'Main rap vocal front and center; add punch-ins for emphasis and sparse ad-libs between bars.' });
    else if (s.includes('break')) out.push({ section: raw, suggestion: 'No full vocal. Keep a distant harmony tail or filtered phrase from the chorus.' });
    else if (s.includes('outro')) out.push({ section: raw, suggestion: 'Lead voice alone, then one gentle harmony note; let the reverb tail carry the ending.' });
    else out.push({ section: raw, suggestion: 'Lead vocal with a supporting double on line endings; keep backing harmonies lower in the mix.' });
  }
  return out;
}

// Re-export waitForJob for components that want to poll a job directly.
export { waitForJob };
