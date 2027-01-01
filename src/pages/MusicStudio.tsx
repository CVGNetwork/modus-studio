import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Music, Play, Square, Shuffle, Download, Library, Trash2, Layers, Info, Plus, X, Dice5, FileMusic,
  Volume2, Save, ArrowRight, RefreshCw, ListMusic, SlidersHorizontal, AudioLines,
  Undo2, Redo2, Copy, ClipboardPaste, FolderOpen, Repeat, FileJson, HardDriveDownload, Database, Upload,
  Wand2, KeyboardMusic, FileText, Sparkles, Drum, Timer, Camera,
} from 'lucide-react';
import { PageHeader, Badge, Segmented, RangeField, Spinner, InfoNote, AssetPicker, Toggle, cx } from '../components/ui';
import SynthLabPanel from '../components/SynthLabPanel';
import BeatFactoryPanel from '../components/BeatFactoryPanel';
import SamplePoolPanel from '../components/SamplePoolPanel';
import { api, uploadAsset, saveTextAsset, runJob, formatBytes, fmtTime, timeAgo } from '../lib/api';
import { useAuth, useWorkspace, useToast } from '../lib/store';
import type { Asset } from '../lib/types';
import * as M from '../lib/music';
import { generateSong, writeLyricsFor, songLengthOptions, SONG_VOCAL_LABEL, type GeneratedSong, type SongVocalMode } from '../lib/songwriter';
import { MUSIC_LEVELS, musicLevelMeta, readMusicLevel, writeMusicLevel, type MusicLevel } from '../lib/musicLevels';
import {
  KIT_SLOT_META, fetchPoolAssets, poolCategoryOf, readKitConfig, writeKitConfig,
  type KitConfig, type KitSlotConfig, type KitSlotId,
} from '../lib/samplePool';
import { genreForBeatStyle, type GeneratedBeat } from '../lib/beatFactory';
import { reportNowPlaying, stopNowPlaying } from '../lib/nowPlaying';
import '../styles/audio.css';
import '../styles/synth.css';
import '../styles/factory.css';
import '../styles/pro-music.css';

function hintFromPrompt(text: string): { genre?: string; mood?: string } {
  const t = text.toLowerCase();
  const out: { genre?: string; mood?: string } = {};
  const genreMap: [RegExp, string][] = [
    [/\b(dark ?synth|cyber|industrial|darkwave|fallout|wasteland|neon|synth)\b/, 'dark-synth'],
    [/\b(phonk|memphis|drift)\b/, 'phonk'],
    [/\b(drum ?and ?bass|dnb|jungle|breakbeat)\b/, 'dnb'],
    [/\b(trap|808|hip[- ]?hop|drill)\b/, 'trap'],
    [/\b(lo[- ]?fi|lofi|chillhop|dusty|jazz)\b/, 'lofi'],
    [/\b(house|techno|dance|club|four on the floor)\b/, 'house'],
    [/\b(retro ?wave|synth ?wave|80s|arpegg|outrun)\b/, 'retrowave'],
    [/\b(cinematic|orchestral|score|soundtrack|trailer)\b/, 'cinematic'],
    [/\b(ambient|drone|calm|meditat|atmos)\b/, 'ambient'],
    [/\b(rock|metal|punk|guitar)\b/, 'rock'],
  ];
  for (const [re, id] of genreMap) if (re.test(t)) { out.genre = id; break; }
  if (/\b(dark|horror|sinister|ominous|fallout|wasteland|noir)\b/.test(t)) out.mood = 'dark';
  else if (/\b(epic|heroic|huge|grand)\b/.test(t)) out.mood = 'epic';
  else if (/\b(aggressive|hard|brutal|intense|angry|metal)\b/.test(t)) out.mood = 'aggressive';
  else if (/\b(energetic|fast|upbeat|driving|hype|dance)\b/.test(t)) out.mood = 'energetic';
  else if (/\b(chill|calm|mellow|relax|soft|lazy|ambient)\b/.test(t)) out.mood = 'chill';
  return out;
}

function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function safeSlug(s: string): string {
  return (s || 'modus-song').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'modus-song';
}

const clampBpm = (v: number) => Math.max(40, Math.min(220, Math.round(v) || 100));
const freqToNorm = (f: number) => Math.max(0, Math.min(1, Math.log(Math.max(20, Math.min(20000, f)) / 20) / Math.log(1000)));
const normToFreq = (n: number) => Math.round(20 * Math.pow(1000, Math.max(0, Math.min(1, n))));
const fmtFreq = (f: number) => (f >= 1000 ? `${(f / 1000).toFixed(1)} kHz` : `${Math.round(f)} Hz`);
const fmtPan = (p: number) => (Math.abs(p) < 0.03 ? 'C' : p < 0 ? `L${Math.round(-p * 100)}` : `R${Math.round(p * 100)}`);

type LiveState = {
  ctx: AudioContext;
  engine: M.MixEngine;
  metroGain: GainNode;
  timer: number;
  raf: number;
  nextTime: number;
  section: number;
  step: number;
  stepAbs: number;
  countInBeats: number;
  countInEnd: number;
  timeline: { time: number; step: number; section: number; patternId: M.ArrangeSection }[];
};

type MetroPrefs = { on: boolean; level: number; countIn: boolean };
const METRO_KEY = 'modus.music.metronome.v1';

function readMetroPrefs(): MetroPrefs {
  try {
    const raw = localStorage.getItem(METRO_KEY);
    const p = raw ? JSON.parse(raw) : null;
    return {
      on: Boolean(p?.on),
      level: Math.max(0, Math.min(1, Number.isFinite(Number(p?.level)) ? Number(p.level) : 0.5)),
      countIn: Boolean(p?.countIn),
    };
  } catch {
    return { on: false, level: 0.5, countIn: false };
  }
}

// Short click routed to its own gain node, so the metronome level is independent
// of the master rack and the click timing uses the same Web Audio clock as notes.
function scheduleMetroClick(ctx: AudioContext, dest: AudioNode, time: number, accent: boolean) {
  try {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = accent ? 1560 : 1040;
    const peak = accent ? 0.85 : 0.55;
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(peak, time + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
    osc.connect(g);
    g.connect(dest);
    osc.start(time);
    osc.stop(time + 0.07);
  } catch {
    /* a click is never allowed to stop playback */
  }
}

type Snapshot = {
  editId: M.ArrangeSection;
  patterns: M.PatternSet;
  arrangement: M.ArrangeItem[];
  vols: Record<M.TrackKey, number>;
  mutes: Partial<Record<M.TrackKey, boolean>>;
  solos: Partial<Record<M.TrackKey, boolean>>;
  trackFx: Record<M.TrackKey, M.TrackFx>;
  masterFx: M.MasterFx;
  bpm: number;
  swing: number;
  humanize: number;
  genre: string;
  mood: string;
  seed: string;
  rootNote: number;
  scaleId: string;
  lyrics: string;
};

type SongSlot = { id: string; name: string; savedAt: string; song: M.SavedSong };
const SLOTS_KEY = 'modus.music.songslots.v1';
const MAX_SLOTS = 12;

type MixSnapshotData = {
  vols: Record<M.TrackKey, number>;
  mutes: Partial<Record<M.TrackKey, boolean>>;
  solos: Partial<Record<M.TrackKey, boolean>>;
  trackFx: Record<M.TrackKey, M.TrackFx>;
  masterFx: M.MasterFx;
};
type MixSnapshot = { id: string; name: string; savedAt: string; mix: MixSnapshotData };
const MIX_SNAP_KEY = 'modus.music.mixsnaps.v1';
const MAX_MIX_SNAPS = 12;

function readMixSnaps(): MixSnapshot[] {
  try {
    const arr = JSON.parse(localStorage.getItem(MIX_SNAP_KEY) || '[]');
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((s) => s && s.id && s.name && s.mix && typeof s.mix === 'object')
      .map((s) => ({
        id: String(s.id), name: String(s.name).slice(0, 60), savedAt: String(s.savedAt || new Date().toISOString()),
        mix: {
          vols: { ...M.DEFAULT_LEVELS, ...(s.mix.vols || {}) },
          mutes: { ...(s.mix.mutes || {}) }, solos: { ...(s.mix.solos || {}) },
          trackFx: M.normalizeTrackFx(s.mix.trackFx), masterFx: M.normalizeMasterFx(s.mix.masterFx),
        },
      }))
      .slice(0, MAX_MIX_SNAPS);
  } catch {
    return [];
  }
}

type UserPreset = {
  id: string; name: string; savedAt: string;
  prompt: string; useHints: boolean; genre: string; mood: string; rootNote: number; scaleId: string;
  steps: number; bpm: number; swing: number; humanize: number; seed: string;
  smPrompt: string; smLength: number; smVocal: SongVocalMode; smSeed: string;
};
const USER_PRESET_KEY = 'modus.music.userpresets.v1';
const MAX_USER_PRESETS = 16;
const USER_SM_LENGTHS = songLengthOptions().map((o) => o.value);

function readUserPresets(): UserPreset[] {
  try {
    const arr = JSON.parse(localStorage.getItem(USER_PRESET_KEY) || '[]');
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((p) => p && p.id && p.name)
      .map((p): UserPreset => ({
        id: String(p.id), name: String(p.name).slice(0, 60), savedAt: String(p.savedAt || new Date().toISOString()),
        prompt: String(p.prompt || ''), useHints: p.useHints !== false,
        genre: M.GENRES.some((g) => g.id === p.genre) ? String(p.genre) : 'dark-synth',
        mood: M.MOODS.some((m) => m.id === p.mood) ? String(p.mood) : 'dark',
        rootNote: Math.max(0, Math.min(11, Math.round(Number(p.rootNote)) || 0)),
        scaleId: M.SCALE_IDS.includes(String(p.scaleId)) ? String(p.scaleId) : 'minor',
        steps: [16, 32, 64].includes(Number(p.steps)) ? Number(p.steps) : 16,
        bpm: clampBpm(Number(p.bpm) || 100),
        swing: Math.max(0, Math.min(1, Number(p.swing) || 0)),
        humanize: Math.max(0, Math.min(1, Number(p.humanize) || 0)),
        seed: String(p.seed || '4207'),
        smPrompt: String(p.smPrompt || ''),
        smLength: USER_SM_LENGTHS.includes(Number(p.smLength)) ? Number(p.smLength) : 60,
        smVocal: p.smVocal === 'instrumental' ? 'instrumental' : 'vocal',
        smSeed: String(p.smSeed || '1984'),
      }))
      .slice(0, MAX_USER_PRESETS);
  } catch {
    return [];
  }
}

function readSlots(): SongSlot[] {
  try {
    const raw = localStorage.getItem(SLOTS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(arr)) return [];
    return arr.filter((s) => s && s.id && s.song).slice(0, MAX_SLOTS);
  } catch {
    return [];
  }
}

function fitArrangement(arr: M.ArrangeItem[], pats: M.PatternSet): M.ArrangeItem[] {
  const out: M.ArrangeItem[] = [];
  let bars = 0;
  for (const it of arr) {
    const unit = (pats[it.pattern] || pats.A).steps / 16;
    let repeat = Math.max(1, Math.min(8, it.repeat));
    while (repeat > 0 && bars + repeat * unit > M.MAX_SONG_BARS) repeat -= 1;
    if (repeat > 0) { out.push({ ...it, repeat }); bars += repeat * unit; }
  }
  return out;
}

export default function MusicStudio() {
  const { activeProjectId } = useWorkspace();
  const { canWrite } = useAuth();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const projectId = searchParams.get('project') || activeProjectId || '';

  // Composer state
  const [prompt, setPrompt] = useState(searchParams.get('prompt') || 'Dark cinematic synth with a driving bass line and neon pads');
  const [useHints, setUseHints] = useState(true);
  const [genre, setGenre] = useState('dark-synth');
  const [mood, setMood] = useState('dark');
  const [rootNote, setRootNote] = useState(9);
  const [scaleId, setScaleId] = useState('minor');
  const [steps, setSteps] = useState(16);
  const [bpm, setBpm] = useState(96);
  const [swing, setSwing] = useState(0);
  const [humanize, setHumanize] = useState(0);
  const [seed, setSeed] = useState('4207');

  // Workspaces: Patterns (DAW) | Beat Factory | Song Maker | Synth Lab | Sample Pool
  const [workspace, setWorkspace] = useState<'patterns' | 'factory' | 'songmaker' | 'synth' | 'pool'>('patterns');
  const [level, setLevel] = useState<MusicLevel>(() => readMusicLevel());
  const levelMeta = musicLevelMeta(level);
  const [lyricsDoc, setLyricsDoc] = useState('');

  // Dedicated Sample Pool (library audio assets tagged 'sample-pool').
  const [pool, setPool] = useState<Asset[]>([]);
  const [poolLoading, setPoolLoading] = useState(true);
  const reloadPool = useCallback(async () => {
    setPoolLoading(true);
    try {
      const list = await fetchPoolAssets();
      setPool(list);
    } catch {
      // Keep the previous list if the library request fails.
    } finally {
      setPoolLoading(false);
    }
  }, []);
  useEffect(() => { reloadPool(); }, [reloadPool]);

  // Beat Factory drum kit: pool sample assignment per slot + sample options.
  const [kitCfg, setKitCfg] = useState<KitConfig>(() => readKitConfig());
  useEffect(() => { writeKitConfig(kitCfg); }, [kitCfg]);
  const [kitBuffers, setKitBuffers] = useState<Record<string, { buffer?: AudioBuffer; error?: string; loading?: boolean }>>({});
  const kitBuffersRef = useRef(kitBuffers);
  useEffect(() => { kitBuffersRef.current = kitBuffers; }, [kitBuffers]);
  const kitDecodingRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Song Maker state (Suno-style prompt-to-song workspace)
  const [smPrompt, setSmPrompt] = useState('Dark synth anthem about neon rain and lost signals in the city at night');
  const [smLength, setSmLength] = useState(60);
  const [smVocal, setSmVocal] = useState<SongVocalMode>('vocal');
  const [smSeed, setSmSeed] = useState('1984');
  const [smLyrics, setSmLyrics] = useState('');
  const [song, setSong] = useState<GeneratedSong | null>(null);

  // Patterns / arrangement / mixer
  const [patterns, setPatterns] = useState<M.PatternSet>(() => M.composeTrack({ seed: '4207', genre: 'dark-synth', mood: 'dark', key: 9, scale: 'minor', steps: 16 }));
  const [editId, setEditId] = useState<M.ArrangeSection>('A');
  const [arrangement, setArrangement] = useState<M.ArrangeItem[]>([{ pattern: 'A', repeat: 1 }, { pattern: 'A', repeat: 1 }, { pattern: 'B', repeat: 1 }, { pattern: 'A', repeat: 1 }]);
  const [vols, setVols] = useState<Record<M.TrackKey, number>>({ ...M.DEFAULT_LEVELS });
  const [mutes, setMutes] = useState<Partial<Record<M.TrackKey, boolean>>>({});
  const [solos, setSolos] = useState<Partial<Record<M.TrackKey, boolean>>>({});
  const [trackFx, setTrackFx] = useState<Record<M.TrackKey, M.TrackFx>>(() => M.defaultTrackFx());
  const [masterFx, setMasterFx] = useState<M.MasterFx>({ ...M.DEFAULT_MASTER_FX });

  // Transport
  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState<{ step: number; section: number; patternId: M.ArrangeSection } | null>(null);
  const [countInBeat, setCountInBeat] = useState(0);
  const [metroPrefs, setMetroPrefs] = useState<MetroPrefs>(() => readMetroPrefs());
  const metroOnRef = useRef(metroPrefs.on);
  const metroLevelRef = useRef(metroPrefs.level);
  const countInRef = useRef(metroPrefs.countIn);
  const liveRef = useRef<LiveState | null>(null);
  const npTokenRef = useRef<number | null>(null);

  useEffect(() => {
    metroOnRef.current = metroPrefs.on;
    metroLevelRef.current = metroPrefs.level;
    countInRef.current = metroPrefs.countIn;
    try { localStorage.setItem(METRO_KEY, JSON.stringify(metroPrefs)); } catch { /* storage blocked */ }
    const st = liveRef.current;
    if (st) {
      try { st.metroGain.gain.setTargetAtTime(metroPrefs.level, st.ctx.currentTime, 0.015); } catch { try { st.metroGain.gain.value = metroPrefs.level; } catch { /* closed */ } }
    }
  }, [metroPrefs]);

  // Sampler
  const [samplerAsset, setSamplerAsset] = useState<Asset | null>(null);
  const [samplerState, setSamplerState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [samplerError, setSamplerError] = useState('');
  const [samplerDuration, setSamplerDuration] = useState(0);
  const [sampleNote, setSampleNote] = useState(60);
  const [pickerOpen, setPickerOpen] = useState(false);
  const samplerBufferRef = useRef<AudioBuffer | null>(null);

  // Songs / presets / history
  const [slots, setSlots] = useState<SongSlot[]>(() => readSlots());
  const [slotName, setSlotName] = useState('');
  const [mixSnaps, setMixSnaps] = useState<MixSnapshot[]>(() => readMixSnaps());
  const [mixSnapName, setMixSnapName] = useState('');
  const [compareAId, setCompareAId] = useState('');
  const [compareBId, setCompareBId] = useState('');
  const [compareSide, setCompareSide] = useState<'A' | 'B' | null>(null);
  const compareSnapA = mixSnaps.find((s) => s.id === compareAId) || null;
  const compareSnapB = mixSnaps.find((s) => s.id === compareBId) || null;
  const compareReady = Boolean(compareSnapA && compareSnapB && compareSnapA.id !== compareSnapB.id);
  const [userPresets, setUserPresets] = useState<UserPreset[]>(() => readUserPresets());
  const [userPresetName, setUserPresetName] = useState('');
  const [songBusy, setSongBusy] = useState('');
  const [songPickerOpen, setSongPickerOpen] = useState(false);
  const songFileRef = useRef<HTMLInputElement>(null);
  const undoRef = useRef<Snapshot[]>([]);
  const redoRef = useRef<Snapshot[]>([]);
  const [histVersion, setHistVersion] = useState(0);
  const lastHistRef = useRef<{ tag: string; at: number }>({ tag: '', at: 0 });
  const clipRef = useRef<M.MusicPattern | null>(null);
  const [hasClip, setHasClip] = useState(false);

  // Export / library
  const [renderBusy, setRenderBusy] = useState('');
  const [exportError, setExportError] = useState('');
  const [exportFormat, setExportFormat] = useState<'wav' | 'mp3' | 'flac' | 'ogg'>('wav');
  const [playerAsset, setPlayerAsset] = useState<Asset | null>(null);
  const [recent, setRecent] = useState<Asset[]>([]);
  const [recentLoading, setRecentLoading] = useState(true);

  const levels = useMemo(() => {
    const anySolo = M.TRACK_KEYS.some((k) => solos[k]);
    const out = {} as Record<M.TrackKey, number>;
    for (const k of M.TRACK_KEYS) out[k] = mutes[k] || (anySolo && !solos[k]) ? 0 : vols[k];
    return out;
  }, [vols, mutes, solos]);

  const levelsRef = useRef(levels);
  const patternsRef = useRef(patterns);
  const arrangementRef = useRef(arrangement);
  const bpmRef = useRef(bpm);
  const swingRef = useRef(swing);
  const humanizeRef = useRef(humanize);
  const keyRef = useRef(rootNote);
  const scaleRef = useRef(scaleId);
  const sampleNoteRef = useRef(sampleNote);
  const trackFxRef = useRef(trackFx);
  const masterFxRef = useRef(masterFx);
  useEffect(() => { levelsRef.current = levels; }, [levels]);
  useEffect(() => { patternsRef.current = patterns; }, [patterns]);
  useEffect(() => { arrangementRef.current = arrangement; }, [arrangement]);
  useEffect(() => { bpmRef.current = bpm; }, [bpm]);
  useEffect(() => { swingRef.current = swing; }, [swing]);
  useEffect(() => { humanizeRef.current = humanize; }, [humanize]);
  useEffect(() => { keyRef.current = rootNote; }, [rootNote]);
  useEffect(() => { scaleRef.current = scaleId; }, [scaleId]);
  useEffect(() => { sampleNoteRef.current = sampleNote; }, [sampleNote]);
  useEffect(() => { trackFxRef.current = trackFx; }, [trackFx]);
  useEffect(() => { masterFxRef.current = masterFx; }, [masterFx]);

  const poolMap = useMemo(() => new Map(pool.map((a) => [a.id, a])), [pool]);

  // Decode any pool sample assigned to a drum slot (cached by asset id).
  useEffect(() => {
    for (const meta of KIT_SLOT_META) {
      const id = kitCfg[meta.slot].assetId;
      if (!id || kitDecodingRef.current.has(id)) continue;
      const existing = kitBuffersRef.current[id];
      if (existing && (existing.buffer || existing.loading)) continue;
      const asset = poolMap.get(id);
      if (!asset) continue;
      kitDecodingRef.current.add(id);
      setKitBuffers((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), loading: true, error: undefined } }));
      M.decodeAudioFromUrl(asset.fileUrl)
        .then((buf) => {
          kitDecodingRef.current.delete(id);
          if (mountedRef.current) setKitBuffers((prev) => ({ ...prev, [id]: { buffer: buf } }));
        })
        .catch((e: any) => {
          kitDecodingRef.current.delete(id);
          if (mountedRef.current) setKitBuffers((prev) => ({ ...prev, [id]: { error: e?.message || 'Could not decode this sample in the browser.' } }));
        });
    }
  }, [kitCfg, poolMap]);

  // Sample kit passed to live playback and offline render. Slots without a decoded
  // pool sample fall back to the built-in synth voice.
  const sampleKit = useMemo<M.SampleKit>(() => {
    const out: M.SampleKit = {};
    for (const meta of KIT_SLOT_META) {
      const cfg = kitCfg[meta.slot];
      if (!cfg.assetId || !poolMap.has(cfg.assetId)) continue;
      const entry = kitBuffers[cfg.assetId];
      if (!entry?.buffer) continue;
      out[meta.slot] = { buffer: entry.buffer, tune: cfg.tune, gain: cfg.gain, startPct: cfg.startPct, lengthSec: cfg.lengthSec };
    }
    return out;
  }, [kitCfg, kitBuffers, poolMap]);
  const sampleKitRef = useRef(sampleKit);
  useEffect(() => { sampleKitRef.current = sampleKit; }, [sampleKit]);
  const kitErrors = useMemo<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const meta of KIT_SLOT_META) {
      const cfg = kitCfg[meta.slot];
      if (!cfg.assetId || !poolMap.has(cfg.assetId)) continue;
      const entry = kitBuffers[cfg.assetId];
      if (entry?.error) out[meta.slot] = entry.error;
    }
    return out;
  }, [kitCfg, kitBuffers, poolMap]);
  const samplerReady = samplerState === 'ready' || Boolean(sampleKit.sampler);

  const pattern = patterns[editId];
  const bars = M.arrangementBars(patterns, arrangement);
  const expandedArr = useMemo(() => M.expandArrangement(arrangement), [arrangement]);
  const sectionItemIndex = useMemo(() => {
    const out: number[] = [];
    arrangement.forEach((it, idx) => { for (let r = 0; r < it.repeat; r++) out.push(idx); });
    return out;
  }, [arrangement]);
  const totalDur = useMemo(() => {
    if (!arrangement.length) return 0;
    const totalSteps = expandedArr.reduce((sum, s) => sum + (patterns[s] || patterns.A).steps, 0);
    return (totalSteps * 60) / clampBpm(bpm) / 4;
  }, [patterns, expandedArr, arrangement.length, bpm]);
  const playedCount = arrangement.length ? expandedArr.length : 0;

  // Keep the live mixer in sync with track FX, master rack and tempo changes.
  useEffect(() => {
    const st = liveRef.current;
    if (!st) return;
    st.engine.update(trackFx, masterFx, 60 / clampBpm(bpm) / 4);
  }, [trackFx, masterFx, bpm]);

  const loadRecent = useCallback(async () => {
    setRecentLoading(true);
    try {
      const d = await api('/api/assets?kind=audio&limit=100');
      const list: Asset[] = (d.assets || []).filter((a: Asset) => a.source === 'music-studio' || (a.tags || []).includes('daw'));
      setRecent(list.slice(0, 16));
    } catch {
      setRecent([]);
    } finally {
      setRecentLoading(false);
    }
  }, []);
  useEffect(() => { loadRecent(); }, [loadRecent]);

  // ---------- History ----------
  const snapshotNow = (): Snapshot => ({
    editId, patterns, arrangement, vols, mutes, solos, trackFx, masterFx,
    bpm, swing, humanize, genre, mood, seed, rootNote, scaleId, lyrics: lyricsDoc,
  });

  const pushHistory = (tag = '') => {
    const nowMs = Date.now();
    if (tag && lastHistRef.current.tag === tag && nowMs - lastHistRef.current.at < 700) {
      lastHistRef.current.at = nowMs;
      return;
    }
    lastHistRef.current = { tag, at: nowMs };
    undoRef.current.push(snapshotNow());
    if (undoRef.current.length > 60) undoRef.current.shift();
    redoRef.current = [];
    setHistVersion((v) => v + 1);
  };

  const applySnapshot = (s: Snapshot) => {
    setEditId(s.editId);
    setPatterns(s.patterns);
    setSteps(s.patterns.A.steps);
    setArrangement(s.arrangement);
    setVols({ ...s.vols });
    setMutes({ ...s.mutes });
    setSolos({ ...s.solos });
    setTrackFx(M.normalizeTrackFx(s.trackFx));
    setMasterFx({ ...s.masterFx });
    setBpm(s.bpm);
    setSwing(s.swing);
    setHumanize(s.humanize);
    setGenre(s.genre);
    setMood(s.mood);
    setSeed(s.seed);
    setRootNote(s.rootNote);
    setScaleId(s.scaleId);
    setLyricsDoc(s.lyrics || '');
  };

  const undo = () => {
    const prev = undoRef.current.pop();
    if (!prev) return;
    redoRef.current.push(snapshotNow());
    applySnapshot(prev);
    lastHistRef.current = { tag: '', at: 0 };
    setHistVersion((v) => v + 1);
  };
  const redo = () => {
    const next = redoRef.current.pop();
    if (!next) return;
    undoRef.current.push(snapshotNow());
    applySnapshot(next);
    lastHistRef.current = { tag: '', at: 0 };
    setHistVersion((v) => v + 1);
  };
  const canUndo = histVersion >= 0 && undoRef.current.length > 0;
  const canRedo = histVersion >= 0 && redoRef.current.length > 0;

  // ---------- Transport ----------
  const stopPlay = useCallback(() => {
    const st = liveRef.current;
    if (st) {
      window.clearInterval(st.timer);
      cancelAnimationFrame(st.raf);
      try { st.engine.dispose(); } catch { /* disconnected */ }
      st.ctx.close().catch(() => { /* already closed */ });
      liveRef.current = null;
    }
    if (npTokenRef.current !== null) { stopNowPlaying(npTokenRef.current); npTokenRef.current = null; }
    setPlaying(false);
    setPlayhead(null);
    setCountInBeat(0);
  }, []);

  useEffect(() => () => {
    const st = liveRef.current;
    if (st) {
      window.clearInterval(st.timer);
      cancelAnimationFrame(st.raf);
      st.ctx.close().catch(() => { /* closed */ });
      liveRef.current = null;
    }
    if (npTokenRef.current !== null) { stopNowPlaying(npTokenRef.current); npTokenRef.current = null; }
  }, []);

  const describeDawPlayback = () => {
    const bpmNow = clampBpm(bpm);
    if (workspace === 'factory') {
      return { title: slotName.trim() || 'Beat Factory loop', source: 'Music Studio · Beat Factory', kind: 'Generated beat', detail: `${bpmNow} BPM` };
    }
    if (workspace === 'songmaker') {
      return {
        title: song?.title || slotName.trim() || 'Song Maker song',
        source: 'Music Studio · Song Maker',
        kind: 'Generated song',
        detail: song ? `${song.bpm} BPM · ${fmtTime(song.actualSec)}` : `${bpmNow} BPM`,
      };
    }
    if (song) {
      return { title: song.title, source: 'Music Studio · Patterns', kind: 'Generated song', detail: `${song.bpm} BPM · ${fmtTime(song.actualSec)}` };
    }
    return { title: slotName.trim() || baseName(), source: 'Music Studio · Patterns', kind: 'Pattern arrangement', detail: `${bpmNow} BPM` };
  };

  const startPlay = async () => {
    if (liveRef.current) return;
    try {
      const Ctor: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctor) { toast.error('This browser does not support Web Audio playback.'); return; }
      const ctx = new Ctor();
      await ctx.resume();
      const stepDur0 = 60 / clampBpm(bpmRef.current || 100) / 4;
      const engine = M.createMixEngine(ctx, { trackFx: trackFxRef.current, masterFx: masterFxRef.current, stepDur: stepDur0 });
      // Metronome bus sits outside the master rack. Clicks share the same AudioContext
      // clock as the sequencer, so they stay locked to the beat.
      const metroGain = ctx.createGain();
      metroGain.gain.value = Math.max(0, Math.min(1, metroLevelRef.current));
      metroGain.connect(ctx.destination);
      const beatDur0 = stepDur0 * 4;
      const startAt = ctx.currentTime + 0.08;
      const preRollBeats = countInRef.current ? 4 : 0;
      for (let i = 0; i < preRollBeats; i++) scheduleMetroClick(ctx, metroGain, startAt + i * beatDur0, i === 0);
      const st: LiveState = { ctx, engine, metroGain, timer: 0, raf: 0, nextTime: startAt + preRollBeats * beatDur0, section: 0, step: 0, stepAbs: 0, countInBeats: preRollBeats, countInEnd: startAt + preRollBeats * beatDur0, timeline: [] };
      liveRef.current = st;

      const tick = () => {
        const s = liveRef.current;
        if (!s) return;
        const bpmNow = Math.max(40, Math.min(220, bpmRef.current || 100));
        const stepDur = 60 / bpmNow / 4;
        const ahead = s.ctx.currentTime + 0.14;
        let guard = 0;
        while (s.nextTime < ahead && guard++ < 64) {
          const arr = M.expandArrangement(arrangementRef.current);
          const patId = arr[s.section % arr.length];
          const pat = patternsRef.current[patId] || patternsRef.current.A;
          if (s.step >= pat.steps) { s.step = 0; s.section += 1; continue; }
          const offset = M.swingOffset(s.step, swingRef.current, stepDur) + M.humanizeOffset(s.stepAbs, humanizeRef.current, stepDur);
          const t = s.nextTime + offset;
          // One click per quarter note (every 4 sixteenth steps); beat 1 of each bar is accented.
          if (metroOnRef.current && s.stepAbs % 4 === 0) {
            scheduleMetroClick(s.ctx, s.metroGain, Math.max(s.ctx.currentTime, s.nextTime), s.stepAbs % 16 === 0);
          }
          M.scheduleStep(s.ctx, s.engine.master, pat, s.step, Math.max(s.ctx.currentTime, t), {
            stepDur, levels: levelsRef.current, samplerBuffer: samplerBufferRef.current, sampleNote: sampleNoteRef.current,
            sampleKit: sampleKitRef.current,
            padBaseMidi: 48 + keyRef.current, scale: scaleRef.current, trackInputs: s.engine.trackInputs,
          });
          s.timeline.push({ time: s.nextTime, step: s.step, section: s.section, patternId: patId });
          if (s.timeline.length > 96) s.timeline.splice(0, s.timeline.length - 96);
          s.step += 1;
          s.stepAbs += 1;
          if (s.step >= pat.steps) { s.step = 0; s.section += 1; }
          s.nextTime += stepDur;
        }
      };

      const loop = () => {
        const s = liveRef.current;
        if (!s) return;
        const now = s.ctx.currentTime;
        let cur: LiveState['timeline'][number] | null = null;
        for (let i = s.timeline.length - 1; i >= 0; i--) {
          if (s.timeline[i].time <= now + 0.002) { cur = s.timeline[i]; break; }
        }
        if (cur) {
          const picked = cur;
          setPlayhead((prev) => (prev && prev.step === picked.step && prev.section === picked.section && prev.patternId === picked.patternId ? prev : { step: picked.step, section: picked.section, patternId: picked.patternId }));
        }
        if (s.countInBeats > 0) {
          const beatNow = 60 / clampBpm(bpmRef.current || 100);
          const remain = s.countInEnd > now + 0.002 ? Math.max(1, Math.min(s.countInBeats, Math.ceil((s.countInEnd - now) / beatNow))) : 0;
          setCountInBeat((prev) => (prev === remain ? prev : remain));
        }
        s.raf = requestAnimationFrame(loop);
      };

      tick();
      st.timer = window.setInterval(tick, 25);
      st.raf = requestAnimationFrame(loop);
      setPlaying(true);
      npTokenRef.current = reportNowPlaying(describeDawPlayback(), { stop: () => stopPlay() });
    } catch (e: any) {
      toast.error(e?.message || 'Could not start audio playback.');
      stopPlay();
    }
  };

  // ---------- Pattern editing ----------
  const updatePattern = (fn: (p: M.MusicPattern) => M.MusicPattern) => {
    setPatterns((prev) => ({ ...prev, [editId]: fn(prev[editId]) }));
  };

  const toggleDrum = (track: M.DrumTrack, step: number) => {
    pushHistory();
    updatePattern((p) => {
      const lane = [...p.drums[track]];
      const cur = lane[step] || 0;
      lane[step] = cur === 0 ? 0.72 : cur < 0.95 ? 1 : 0;
      return { ...p, drums: { ...p.drums, [track]: lane } };
    });
  };

  const toggleNote = (laneId: 'bass' | 'lead', step: number, midi: number) => {
    pushHistory();
    updatePattern((p) => {
      const lane = [...p[laneId]];
      lane[step] = lane[step] === midi ? null : midi;
      return laneId === 'bass' ? { ...p, bass: lane } : { ...p, lead: lane };
    });
  };

  const cyclePad = (step: number) => {
    pushHistory();
    updatePattern((p) => {
      const lane = [...p.pad];
      const cur = lane[step];
      const len = M.scaleLength(scaleId);
      lane[step] = cur === null || cur === undefined ? 0 : cur + 1 >= len ? null : cur + 1;
      return { ...p, pad: lane };
    });
  };

  const changeSteps = (n: number) => {
    pushHistory();
    const next = M.ARRANGE_SECTIONS.reduce((acc, k) => { acc[k] = M.resizePattern(patterns[k], n); return acc; }, {} as M.PatternSet);
    setSteps(n);
    setPatterns(next);
    const fit = fitArrangement(arrangement, next);
    if (fit.length !== arrangement.length || fit.some((it, i) => it.repeat !== arrangement[i]?.repeat)) {
      toast.info(`Arrangement trimmed to stay within ${M.MAX_SONG_BARS} bars.`);
    }
    setArrangement(fit.length ? fit : [{ pattern: 'A', repeat: 1 }]);
  };

  const changeKey = (next: number) => {
    pushHistory();
    const diff = next - rootNote;
    setRootNote(next);
    if (diff !== 0) setPatterns((prev) => M.ARRANGE_SECTIONS.reduce((acc, k) => { acc[k] = M.transposePattern(prev[k], diff); return acc; }, {} as M.PatternSet));
  };

  const changeScale = (next: string) => {
    pushHistory();
    setScaleId(next);
    setPatterns((prev) => M.ARRANGE_SECTIONS.reduce((acc, k) => { acc[k] = M.retunePattern(prev[k], rootNote, next); return acc; }, {} as M.PatternSet));
  };

  const clearEdit = () => {
    if (!window.confirm(`Clear all notes in pattern ${editId}?`)) return;
    pushHistory();
    setPatterns((prev) => ({ ...prev, [editId]: M.clearPattern(prev[editId]) }));
    toast.info(`Pattern ${editId} cleared.`);
    if (editId === 'C' || editId === 'D') setEditId('A');
  };

  const copyPattern = () => {
    clipRef.current = M.clonePattern(pattern);
    setHasClip(true);
    toast.info(`Pattern ${editId} copied. Switch to another pattern tab and paste.`);
  };

  const pastePattern = () => {
    if (!clipRef.current) return;
    pushHistory();
    const source = clipRef.current;
    setPatterns((prev) => {
      const targetSteps = prev[editId].steps;
      const fitted = source.steps === targetSteps ? M.clonePattern(source) : M.resizePattern(source, targetSteps);
      return { ...prev, [editId]: fitted };
    });
    toast.success(`Copied pattern pasted into pattern ${editId}.`);
  };

  const compose = () => {
    pushHistory();
    const hint = useHints ? hintFromPrompt(prompt) : {};
    const useGenre = hint.genre || genre;
    const useMood = hint.mood || mood;
    if (hint.genre) setGenre(hint.genre);
    if (hint.mood) setMood(hint.mood);
    const base = M.composeTrack({ seed: seed.trim() || String(Date.now()), genre: useGenre, mood: useMood, key: rootNote, scale: scaleId, steps });
    const next: M.PatternSet = { A: base.A, B: base.B, C: patterns.C, D: patterns.D };
    setPatterns(next);
    setEditId('A');
    if (!arrangement.length) setArrangement([{ pattern: 'A', repeat: 2 }, { pattern: 'B', repeat: 2 }]);
    else {
      const fit = fitArrangement(arrangement, next);
      if (fit.length !== arrangement.length || fit.some((it, i) => it.repeat !== arrangement[i]?.repeat)) {
        toast.info(`Arrangement trimmed to stay within ${M.MAX_SONG_BARS} bars.`);
        setArrangement(fit.length ? fit : [{ pattern: 'A', repeat: 1 }]);
      }
    }
    const gLabel = M.GENRES.find((g) => g.id === useGenre)?.label || useGenre;
    const mLabel = M.MOODS.find((m) => m.id === useMood)?.label || useMood;
    const hintUsed = hint.genre || hint.mood ? ' Prompt hints applied.' : '';
    toast.success(`Composed patterns A and B — ${gLabel}, ${mLabel}, seed ${seed.trim() || 'random'}.${hintUsed}`);
  };

  const randomizeSeed = () => setSeed(String(Math.floor(1000 + Math.random() * 89999)));

  const patternTabs: { value: M.ArrangeSection; label: string }[] = M.ARRANGE_SECTIONS
    .filter((s) => (level === 'easy' ? (s === 'A' || s === 'B') : (s === 'A' || s === 'B' || !M.patternIsEmpty(patterns[s]))))
    .map((s) => ({ value: s, label: `Edit pattern ${s}` }));

  const changeWorkspace = (w: 'patterns' | 'factory' | 'songmaker' | 'synth' | 'pool') => {
    if ((w === 'synth' || w === 'pool') && playing) stopPlay();
    setWorkspace(w);
  };

  const changeLevel = (next: MusicLevel) => {
    writeMusicLevel(next);
    setLevel(next);
    if (next === 'easy' && (editId === 'C' || editId === 'D')) setEditId('A');
    const m = musicLevelMeta(next);
    toast.info(`Creation level: ${m.label}. ${next === 'easy' ? 'Advanced panels are hidden; your settings are kept.' : next === 'advanced' ? 'Full studio controls are shown.' : 'All Expert controls are unlocked.'}`);
  };

  const applyPreset = (p: (typeof M.SONG_PRESETS)[number]) => {
    pushHistory();
    const next = M.composeTrack({ seed: p.seed, genre: p.genre, mood: p.mood, key: rootNote, scale: 'minor', steps: p.steps });
    setPrompt(`${p.label} — ${p.hint}`);
    setGenre(p.genre); setMood(p.mood); setScaleId('minor'); setBpm(p.bpm); setSwing(p.swing); setHumanize(p.humanize); setSteps(p.steps); setSeed(p.seed);
    setPatterns(next); setEditId('A'); setArrangement(p.arrangement.map((it) => ({ ...it })));
    setVols({ ...M.DEFAULT_LEVELS }); setMutes({}); setSolos({});
    setTrackFx(M.defaultTrackFx());
    setMasterFx({ ...M.DEFAULT_MASTER_FX, gain: 0.92 });
    setSlotName(p.label);
    toast.success(`Loaded preset "${p.label}": ${p.bpm} BPM, ${p.arrangement.reduce((s, it) => s + it.repeat, 0)} sections, key ${M.NOTE_NAMES[rootNote]} minor.`);
  };

  // ---------- Arrangement ----------
  const addSection = (pat: M.ArrangeSection) => {
    if (arrangement.length >= 16) { toast.error('The arrangement can hold 16 sections. Merge repeats or remove a section first.'); return; }
    const unit = (patterns[pat] || patterns.A).steps / 16;
    if (bars + unit > M.MAX_SONG_BARS) { toast.error(`Song length is capped at ${M.MAX_SONG_BARS} bars. Remove a section first.`); return; }
    pushHistory();
    setArrangement((a) => [...a, { pattern: pat, repeat: 1 }]);
  };

  const removeSection = (index: number) => {
    pushHistory();
    setArrangement((a) => a.filter((_, i) => i !== index));
  };

  const cycleRepeat = (index: number) => {
    const cur = arrangement[index];
    if (!cur) return;
    const unit = (patterns[cur.pattern] || patterns.A).steps / 16;
    const otherBars = arrangement.reduce((sum, it, i) => (i === index ? sum : sum + it.repeat * ((patterns[it.pattern] || patterns.A).steps / 16)), 0);
    const curIdx = M.ARRANGE_REPEAT_STEPS.indexOf(cur.repeat);
    const order = [...M.ARRANGE_REPEAT_STEPS.slice(curIdx + 1), ...M.ARRANGE_REPEAT_STEPS.slice(0, curIdx + 1)];
    const next = order.find((r) => otherBars + r * unit <= M.MAX_SONG_BARS);
    if (next === undefined) { toast.error(`Song length is capped at ${M.MAX_SONG_BARS} bars. Remove a section first.`); return; }
    pushHistory();
    setArrangement((a) => a.map((it, i) => (i === index ? { ...it, repeat: next } : it)));
  };

  const moveSection = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= arrangement.length) return;
    pushHistory();
    setArrangement((a) => {
      if (target < 0 || target >= a.length) return a;
      const next = [...a];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const duplicateSection = (index: number) => {
    const cur = arrangement[index];
    if (!cur) return;
    if (arrangement.length >= 16) { toast.error('The arrangement can hold 16 sections. Merge repeats or remove a section first.'); return; }
    const unit = (patterns[cur.pattern] || patterns.A).steps / 16;
    if (bars + unit > M.MAX_SONG_BARS) { toast.error(`Song length is capped at ${M.MAX_SONG_BARS} bars. Remove a section first.`); return; }
    pushHistory();
    setArrangement((a) => {
      const next = [...a];
      next.splice(index + 1, 0, { ...cur });
      return next;
    });
  };

  // ---------- Mixer ----------
  const changeVol = (k: M.TrackKey, v: number) => {
    pushHistory(`vol-${k}`);
    setVols((prev) => ({ ...prev, [k]: v }));
  };
  const toggleMute = (k: M.TrackKey) => {
    pushHistory();
    setMutes((m) => ({ ...m, [k]: !m[k] }));
  };
  const toggleSolo = (k: M.TrackKey) => {
    pushHistory();
    setSolos((s) => ({ ...s, [k]: !s[k] }));
  };
  const patchTrackFx = (k: M.TrackKey, patch: Partial<M.TrackFx>, tag = '') => {
    pushHistory(tag);
    setTrackFx((prev) => ({ ...prev, [k]: { ...prev[k], ...patch } }));
  };
  const changeFilterMode = (k: M.TrackKey, mode: M.FilterMode) => {
    pushHistory();
    setTrackFx((prev) => {
      const cur = prev[k];
      let filter = cur.filter;
      if (mode === 'lowpass' && (cur.filterMode === 'off' || filter > 18000)) filter = 12000;
      if (mode === 'highpass' && (cur.filterMode === 'off' || filter > 4000)) filter = 80;
      if (mode === 'off') filter = 20000;
      return { ...prev, [k]: { ...cur, filterMode: mode, filter } };
    });
  };
  const patchMaster = (patch: Partial<M.MasterFx>, tag = '') => {
    pushHistory(tag);
    setMasterFx((prev) => ({ ...prev, ...patch }));
  };

  // ---------- Mixer snapshots + A/B compare ----------
  const writeMixSnaps = (next: MixSnapshot[]) => {
    setMixSnaps(next);
    try { localStorage.setItem(MIX_SNAP_KEY, JSON.stringify(next)); }
    catch { toast.error('Browser storage is full or blocked. Mix snapshots could not be saved.'); }
  };

  const saveMixSnap = () => {
    if (mixSnaps.length >= MAX_MIX_SNAPS && !mixSnaps.some((s) => s.name === (mixSnapName.trim() || `Mix ${mixSnaps.length + 1}`))) {
      toast.error(`You can keep ${MAX_MIX_SNAPS} mix snapshots. Delete one first.`);
      return;
    }
    const name = (mixSnapName.trim() || `Mix ${mixSnaps.length + 1}`).slice(0, 60);
    const snap: MixSnapshot = {
      id: `mix_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name, savedAt: new Date().toISOString(),
      mix: { vols: { ...vols }, mutes: { ...mutes }, solos: { ...solos }, trackFx: M.normalizeTrackFx(trackFx), masterFx: { ...masterFx } },
    };
    const replaced = mixSnaps.find((s) => s.name === name);
    if (replaced) {
      if (compareAId === replaced.id) setCompareAId(snap.id);
      if (compareBId === replaced.id) setCompareBId(snap.id);
    }
    const next = [snap, ...mixSnaps.filter((s) => s.name !== name)].slice(0, MAX_MIX_SNAPS);
    writeMixSnaps(next);
    setMixSnapName('');
    toast.success(`Saved mix snapshot "${name}" — volumes, pan, sends, mutes, solos, track FX and master rack.`);
  };

  const applyMixData = (mix: MixSnapshotData) => {
    setVols({ ...M.DEFAULT_LEVELS, ...mix.vols });
    setMutes({ ...mix.mutes });
    setSolos({ ...mix.solos });
    setTrackFx(M.normalizeTrackFx(mix.trackFx));
    setMasterFx(M.normalizeMasterFx(mix.masterFx));
  };

  const loadMixSnap = (snap: MixSnapshot) => {
    pushHistory();
    applyMixData(snap.mix);
    toast.info(`Loaded mix snapshot "${snap.name}". Playback updates live when it is playing.`);
  };

  const deleteMixSnap = (id: string) => {
    writeMixSnaps(mixSnaps.filter((s) => s.id !== id));
    if (compareAId === id) setCompareAId('');
    if (compareBId === id) setCompareBId('');
    if (compareSide && (compareAId === id || compareBId === id)) setCompareSide(null);
    toast.info('Mix snapshot deleted.');
  };

  const toggleCompareMix = () => {
    if (!compareSnapA || !compareSnapB || compareSnapA.id === compareSnapB.id) return;
    pushHistory();
    if (compareSide === 'A') {
      applyMixData(compareSnapB.mix);
      setCompareSide('B');
      toast.info(`A/B compare: hearing B — "${compareSnapB.name}".`);
    } else {
      applyMixData(compareSnapA.mix);
      setCompareSide('A');
      toast.info(`A/B compare: hearing A — "${compareSnapA.name}".`);
    }
  };

  const exitCompareMix = () => {
    setCompareSide(null);
    toast.info('A/B compare stopped. The current mix stays in place.');
  };

  // ---------- Saved user presets (Composer + Song Maker settings) ----------
  const writeUserPresets = (next: UserPreset[]) => {
    setUserPresets(next);
    try { localStorage.setItem(USER_PRESET_KEY, JSON.stringify(next)); }
    catch { toast.error('Browser storage is full or blocked. Presets could not be saved.'); }
  };

  const saveUserPreset = () => {
    const name = (userPresetName.trim() || `${M.GENRES.find((g) => g.id === genre)?.label || genre} ${clampBpm(bpm)} BPM`).slice(0, 60);
    if (userPresets.length >= MAX_USER_PRESETS && !userPresets.some((p) => p.name === name)) {
      toast.error(`You can keep ${MAX_USER_PRESETS} presets. Delete one first.`);
      return;
    }
    const preset: UserPreset = {
      id: `up_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, name, savedAt: new Date().toISOString(),
      prompt, useHints, genre, mood, rootNote, scaleId, steps, bpm: clampBpm(bpm), swing, humanize, seed,
      smPrompt, smLength, smVocal, smSeed,
    };
    writeUserPresets([preset, ...userPresets.filter((p) => p.name !== name)].slice(0, MAX_USER_PRESETS));
    setUserPresetName('');
    toast.success(`Saved preset "${name}". It stores Composer and Song Maker settings in this browser.`);
  };

  const applyUserPreset = (p: UserPreset, rebuild: boolean) => {
    pushHistory();
    setPrompt(p.prompt); setUseHints(p.useHints); setGenre(p.genre); setMood(p.mood); setRootNote(p.rootNote); setScaleId(p.scaleId);
    setSteps(p.steps); setBpm(clampBpm(p.bpm)); setSwing(p.swing); setHumanize(p.humanize); setSeed(p.seed);
    setSmPrompt(p.smPrompt); setSmLength(p.smLength); setSmVocal(p.smVocal); setSmSeed(p.smSeed);
    if (!rebuild) {
      toast.info(`Applied preset "${p.name}" to Song Maker settings. Press Generate song to build the song.`);
      return;
    }
    const base = M.composeTrack({ seed: p.seed.trim() || String(Date.now()), genre: p.genre, mood: p.mood, key: p.rootNote, scale: p.scaleId, steps: p.steps });
    const next: M.PatternSet = { A: base.A, B: base.B, C: patterns.C, D: patterns.D };
    setPatterns(next);
    setEditId('A');
    if (!arrangement.length) setArrangement([{ pattern: 'A', repeat: 2 }, { pattern: 'B', repeat: 2 }]);
    else {
      const fit = fitArrangement(arrangement, next);
      if (!fit.length) setArrangement([{ pattern: 'A', repeat: 1 }]);
      else if (fit.length !== arrangement.length || fit.some((it, i) => it.repeat !== arrangement[i]?.repeat)) setArrangement(fit);
    }
    toast.success(`Applied preset "${p.name}" — composed patterns A + B and restored Composer and Song Maker settings.`);
  };

  const deleteUserPreset = (id: string) => {
    writeUserPresets(userPresets.filter((p) => p.id !== id));
    toast.info('Preset deleted.');
  };

  // ---------- Songs: browser slots, files, library ----------
  const baseName = () => {
    const g = M.GENRES.find((x) => x.id === genre)?.label || 'Track';
    const s = M.SCALES[scaleId]?.label || scaleId;
    return `MODUS ${g} — ${M.NOTE_NAMES[rootNote]} ${s} ${clampBpm(bpm)} BPM`;
  };

  const makeSong = (name: string): M.SavedSong => ({
    version: M.SONG_FILE_VERSION,
    name: (name.trim() || baseName()).slice(0, 80),
    savedAt: new Date().toISOString(),
    prompt: (song?.prompt || prompt).slice(0, 500),
    lyrics: lyricsDoc.slice(0, 12000) || undefined,
    genre, mood, rootNote, scaleId, steps: patterns.A.steps, bpm: clampBpm(bpm), swing, humanize, seed: seed.trim() || '4207',
    patterns, arrangement, vols, mutes, solos, trackFx, masterFx, sampleNote,
  });

  const applySong = (song: M.SavedSong) => {
    pushHistory();
    setPatterns(song.patterns);
    setSteps(song.patterns.A.steps);
    setArrangement(M.toArrangeItems(song.arrangement).length ? M.toArrangeItems(song.arrangement) : [{ pattern: 'A', repeat: 1 }]);
    setEditId('A');
    setVols({ ...song.vols });
    setMutes({ ...song.mutes });
    setSolos({ ...song.solos });
    setTrackFx(M.normalizeTrackFx(song.trackFx));
    setMasterFx(M.normalizeMasterFx(song.masterFx));
    setGenre(song.genre); setMood(song.mood); setRootNote(song.rootNote); setScaleId(song.scaleId);
    setBpm(clampBpm(song.bpm)); setSwing(song.swing); setHumanize(song.humanize); setSeed(song.seed);
    if (song.prompt) setPrompt(song.prompt);
    setLyricsDoc(song.lyrics || '');
    setSong(null);
    setSampleNote(song.sampleNote);
    setSlotName(song.name);
  };

  const writeSlots = (next: SongSlot[]) => {
    setSlots(next);
    try {
      localStorage.setItem(SLOTS_KEY, JSON.stringify(next));
    } catch {
      toast.error('Browser storage is full or blocked. Use Export song file or Save to library instead.');
    }
  };

  const saveSlot = () => {
    const name = slotName.trim() || baseName();
    const song = makeSong(name);
    const id = `slot_${Date.now().toString(36)}`;
    const next: SongSlot[] = [{ id, name: song.name, savedAt: song.savedAt, song }, ...slots.filter((s) => s.name !== song.name)].slice(0, MAX_SLOTS);
    writeSlots(next);
    toast.success(`Saved "${song.name}" to this browser (${next.length}/${MAX_SLOTS} slots).`);
  };

  const loadSlot = (slot: SongSlot) => {
    const song = M.normalizeSong(slot.song);
    if (!song) { toast.error('This saved slot could not be read.'); return; }
    applySong(song);
    toast.success(`Loaded "${song.name}" from browser storage.`);
  };

  const deleteSlot = (id: string) => {
    writeSlots(slots.filter((s) => s.id !== id));
    toast.info('Browser slot deleted.');
  };

  const exportSongFile = () => {
    const song = makeSong(slotName.trim() || baseName());
    const blob = new Blob([JSON.stringify(song, null, 2)], { type: 'application/json' });
    downloadBlob(`${safeSlug(song.name)}.modus-song.json`, blob);
    toast.success('Song file downloaded. Import it in any browser on this studio.');
  };

  const importSongFile = async (file: File | undefined) => {
    if (!file) return;
    setSongBusy('Reading song file…');
    try {
      const text = await file.text();
      const song = M.normalizeSong(JSON.parse(text));
      if (!song) throw new Error('This file is not a MODUS song file (version 1 JSON).');
      applySong(song);
      toast.success(`Imported "${song.name}" from ${file.name}.`);
    } catch (e: any) {
      toast.error(e?.message || 'Could not import this song file.');
    } finally {
      setSongBusy('');
      if (songFileRef.current) songFileRef.current.value = '';
    }
  };

  const saveSongToLibrary = async () => {
    if (!canWrite) { toast.error('Your role cannot add assets to the library.'); return; }
    if (songBusy) return;
    const song = makeSong(slotName.trim() || baseName());
    setSongBusy('Saving song to library…');
    try {
      const { asset } = await saveTextAsset(`${safeSlug(song.name)}.modus-song.json`, JSON.stringify(song, null, 2), 'application/json', {
        projectId: projectId || null, tags: ['music', 'daw', 'song', 'json'], source: 'music-studio',
      });
      toast.success(`Saved "${asset.name}" to the Asset Library. Use "Load from library" to reopen it.`);
    } catch (e: any) {
      toast.error(e?.message || 'Could not save the song file to the library.');
    } finally {
      setSongBusy('');
    }
  };

  const loadSongFromLibrary = async (asset: Asset) => {
    setSongBusy('Loading song from library…');
    try {
      const res = await fetch(`/api/assets/${asset.id}/file`, { credentials: 'same-origin' });
      if (!res.ok) throw new Error(`Could not load the file (${res.status}).`);
      const song = M.normalizeSong(JSON.parse(await res.text()));
      if (!song) throw new Error(`"${asset.name}" is not a MODUS song file.`);
      applySong(song);
      toast.success(`Loaded "${song.name}" from the library.`);
    } catch (e: any) {
      toast.error(e?.message || 'Could not load this song file.');
    } finally {
      setSongBusy('');
    }
  };

  // ---------- Sampler ----------
  const loadSample = async (asset: Asset) => {
    setSamplerAsset(asset);
    setSamplerState('loading');
    setSamplerError('');
    try {
      const buf = await M.decodeAudioFromUrl(asset.fileUrl);
      samplerBufferRef.current = buf;
      setSamplerDuration(buf.duration);
      setSamplerState('ready');
      toast.success(`Sample loaded: ${asset.name} (${fmtTime(buf.duration)}).`);
    } catch (e: any) {
      samplerBufferRef.current = null;
      setSamplerDuration(0);
      setSamplerState('error');
      setSamplerError(e?.message || 'Could not decode this audio file in the browser.');
    }
  };
  const clearSample = () => {
    setSamplerAsset(null);
    samplerBufferRef.current = null;
    setSamplerDuration(0);
    setSamplerState('idle');
    setSamplerError('');
  };

  // ---------- Beat Factory kit ----------
  const patchKit = (slot: KitSlotId, patch: Partial<KitSlotConfig>) => {
    setKitCfg((prev) => ({ ...prev, [slot]: { ...prev[slot], ...patch } }));
  };
  const auditionSlot = async (slot: M.DrumTrack) => {
    try {
      await M.previewDrumSlot(slot, sampleKit[slot] || null);
    } catch (e: any) {
      toast.error(e?.message || 'Could not audition this drum slot.');
    }
  };

  const applyGeneratedBeat = (gen: GeneratedBeat) => {
    if (playing) stopPlay();
    pushHistory();
    setGenre(genreForBeatStyle(gen.style));
    setPatterns(gen.patterns);
    setSteps(gen.patterns.A.steps);
    setArrangement(gen.arrangement.map((it) => ({ ...it })));
    setEditId('A');
    setBpm(clampBpm(gen.bpm));
    setSeed(gen.seed);
    setSong(null);
    setLyricsDoc('');
    setSlotName(`${gen.styleLabel} beat`);
  };

  // ---------- Rendering ----------
  const renderInput = (): M.RenderOptions => ({
    patterns, arrangement, bpm, swing, humanize, levels, trackFx, masterFx,
    samplerBuffer: samplerState === 'ready' ? samplerBufferRef.current : null,
    sampleNote: samplerState === 'ready' ? sampleNote : null,
    sampleKit,
    padBaseMidi: 48 + rootNote, scale: scaleId,
  });

  const renderToLibrary = async () => {
    if (!canWrite) { toast.error('Your role cannot add assets to the library.'); return; }
    if (renderBusy) return;
    if (!arrangement.length) { toast.error('Add at least one pattern to the arrangement.'); return; }
    setExportError('');
    const targetFmt = exportFormat;
    setRenderBusy(targetFmt === 'wav' ? 'Rendering full mix in the browser…' : 'Rendering WAV master in the browser…');
    try {
      const res = await M.renderMixToWav(renderInput());
      const base = baseName();
      const wavName = `${base}.wav`;
      setRenderBusy('Saving WAV master to the library…');
      const meta = {
        bpm, swing, humanize, key: M.NOTE_NAMES[rootNote], scale: scaleId, genre, mood, steps, arrangement, bars: res.bars, duration: res.duration, seed: seed.trim(),
        master: { ...masterFx }, trackFx, engine: 'MODUS Web Audio DAW — offline render in the browser',
      };
      const { asset: wavAsset } = await uploadAsset(new File([res.blob], wavName, { type: 'audio/wav' }), {
        projectId: projectId || null,
        tags: ['music', 'daw', 'generated', genre, mood, 'wav'],
        source: 'music-studio',
        meta: { ...meta, format: 'wav', role: targetFmt === 'wav' ? 'final mix' : 'WAV master' },
      });
      let finalAsset = wavAsset as Asset;
      if (targetFmt !== 'wav') {
        setRenderBusy(`WAV master saved. Encoding ${targetFmt.toUpperCase()} and normalizing loudness with FFmpeg…`);
        try {
          const job = await runJob('audio_fx', {
            assetId: wavAsset.id, op: 'master', params: { lufs: -14 }, format: targetFmt, projectId: projectId || undefined,
          });
          const outAsset = job?.output?.asset as Asset | undefined;
          if (!outAsset) throw new Error('The master job finished without an output file.');
          finalAsset = outAsset;
        } catch (e: any) {
          setExportError(`The WAV master was saved to the library, but the ${targetFmt.toUpperCase()} master failed: ${e?.message || e}`);
          setPlayerAsset(wavAsset as Asset);
          loadRecent();
          return;
        }
      }
      setPlayerAsset(finalAsset);
      toast.success(targetFmt === 'wav'
        ? `Rendered ${wavName} (${fmtTime(res.duration)}) to the library.`
        : `Saved WAV master and ${targetFmt.toUpperCase()} master (−14 LUFS, ${fmtTime(res.duration)}) to the library.`);
      loadRecent();
    } catch (e: any) {
      const msg = e?.message || 'Render failed.';
      setExportError(msg);
      toast.error(msg);
    } finally {
      setRenderBusy('');
    }
  };

  const downloadWav = async () => {
    if (renderBusy) return;
    if (!arrangement.length) { toast.error('Add at least one pattern to the arrangement.'); return; }
    setExportError('');
    setRenderBusy('Rendering WAV for download…');
    try {
      const res = await M.renderMixToWav(renderInput());
      downloadBlob(`${baseName()}.wav`, res.blob);
      toast.success(`WAV rendered locally (${fmtTime(res.duration)}). Check your downloads.`);
    } catch (e: any) {
      const msg = e?.message || 'Render failed.';
      setExportError(msg);
      toast.error(msg);
    } finally {
      setRenderBusy('');
    }
  };

  const renderStems = async () => {
    if (!canWrite) { toast.error('Your role cannot add assets to the library.'); return; }
    if (renderBusy) return;
    if (!arrangement.length) { toast.error('Add at least one pattern to the arrangement.'); return; }
    setExportError('');
    const tracks = M.TRACK_KEYS.filter((k) => M.patternHasTrack(patterns, arrangement, k) && (k !== 'sampler' || samplerReady));
    if (!tracks.length) { setExportError('There are no active tracks to render as stems.'); return; }
    const made: Asset[] = [];
    try {
      for (let i = 0; i < tracks.length; i++) {
        const track = tracks[i];
        setRenderBusy(`Rendering stem ${M.TRACK_LABELS[track]} (${i + 1}/${tracks.length})…`);
        const res = await M.renderMixToWav({ ...renderInput(), soloTrack: track });
        const name = `${baseName()} — stem ${M.TRACK_LABELS[track]}.wav`;
        const { asset } = await uploadAsset(new File([res.blob], name, { type: 'audio/wav' }), {
          projectId: projectId || null,
          tags: ['music', 'stem', 'daw', track],
          source: 'music-studio',
          meta: { stemFor: track, bpm, key: M.NOTE_NAMES[rootNote], scale: scaleId, bars: res.bars, duration: res.duration, engine: 'MODUS Web Audio DAW — offline stem render' },
        });
        made.push(asset as Asset);
      }
      setPlayerAsset(made[0] || null);
      toast.success(`Rendered ${made.length} stems to the library.`);
      loadRecent();
    } catch (e: any) {
      const msg = e?.message || 'Stem render failed.';
      setExportError(msg);
      toast.error(msg);
    } finally {
      setRenderBusy('');
    }
  };

  const downloadMidi = () => {
    try {
      const bytes = M.buildMidiFile({ patterns, arrangement, bpm, padBaseMidi: 48 + rootNote, scale: scaleId, sampleNote: samplerState === 'ready' ? sampleNote : null });
      downloadBlob(`${baseName()}.mid`, M.blobFromBytes(bytes, 'audio/midi'));
      toast.success('MIDI file built from the current arrangement (5 tracks, straight timing). Check your downloads.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not build the MIDI file.');
    }
  };

  const openInEditor = () => {
    if (!playerAsset) return;
    window.location.href = `/audio?asset=${encodeURIComponent(playerAsset.id)}`;
  };

  // ---------- Song Maker ----------
  const writeSmLyrics = () => {
    const hint = hintFromPrompt(smPrompt);
    const text = writeLyricsFor({
      prompt: smPrompt, genre: hint.genre || genre, mood: hint.mood || mood,
      seed: smSeed.trim() || '4207', lengthSec: smLength, vocalMode: smVocal,
    });
    setSmLyrics(text);
    toast.success('Wrote original lyrics from your prompt. Edit them freely; Generate song uses this text in vocal mode.');
  };

  const generateFromPrompt = () => {
    const hint = hintFromPrompt(smPrompt);
    const useGenre = hint.genre || genre;
    const useMood = hint.mood || mood;
    const gen = generateSong({
      prompt: smPrompt, genre: useGenre, mood: useMood, key: rootNote, scale: scaleId, bpm: clampBpm(bpm),
      lengthSec: smLength, vocalMode: smVocal, seed: smSeed.trim() || String(Date.now()), lyricsText: smLyrics,
    });
    if (playing) stopPlay();
    pushHistory();
    setGenre(useGenre); setMood(useMood);
    setPatterns(gen.patterns);
    setSteps(gen.patterns.A.steps);
    setArrangement(gen.arrangement);
    setEditId('A');
    setBpm(gen.bpm);
    setSeed(gen.seed);
    setPrompt(gen.prompt);
    setLyricsDoc(gen.lyrics);
    if (gen.vocalMode === 'vocal' && !smLyrics.trim()) setSmLyrics(gen.lyrics);
    setSlotName(gen.title);
    setSong(gen);
    const gLabel = M.GENRES.find((g) => g.id === gen.genre)?.label || gen.genre;
    toast.success(`Generated "${gen.title}" — ${gLabel}, ${gen.sections.length} sections, ${gen.totalBars} bars, ${fmtTime(gen.actualSec)} (target ${fmtTime(gen.lengthSec)}). Loaded into the DAW patterns and arrangement.${hint.genre || hint.mood ? ' Prompt hints applied.' : ''}`);
  };

  const randomizeSmSeed = () => setSmSeed(String(Math.floor(1000 + Math.random() * 89999)));

  const copyLyrics = async () => {
    const text = song?.lyrics || smLyrics;
    if (!text.trim()) { toast.info('No lyrics to copy yet.'); return; }
    try { await navigator.clipboard.writeText(text); toast.success('Lyrics copied.'); }
    catch { toast.error('Clipboard is blocked in this browser.'); }
  };

  const exportLyricsFile = () => {
    const text = song?.lyrics || smLyrics;
    if (!text.trim()) { toast.info('No lyrics to export yet. Press Write lyrics first.'); return; }
    downloadBlob(`${safeSlug(song?.title || slotName || 'lyrics')}.txt`, new Blob([text], { type: 'text/plain' }));
    toast.success('Lyrics text file downloaded.');
  };

  // ---------- Render helpers for grids ----------
  const arrLen = Math.max(1, expandedArr.length);
  const activeSection = playing && playhead ? playhead.section % arrLen : -1;
  const activeArrItem = activeSection >= 0 ? sectionItemIndex[activeSection] : -1;
  const playingThisPattern = Boolean(playing && playhead && playhead.patternId === editId);
  const activeStep = playingThisPattern && playhead ? playhead.step : -1;
  const activeSongSection = playing && song && activeArrItem >= 0 && activeArrItem < song.sections.length ? activeArrItem : -1;
  const bassRows = useMemo(() => M.scaleRows(36 + rootNote, scaleId, 10), [rootNote, scaleId]);
  const leadRows = useMemo(() => M.scaleRows(60 + rootNote, scaleId, 10), [rootNote, scaleId]);
  const stepNumbers = useMemo(() => Array.from({ length: pattern.steps }, (_, i) => i), [pattern.steps]);
  const seqStyle = { '--steps': pattern.steps } as CSSProperties;
  const patternBars = pattern.steps / 16;

  // Transport and history keyboard shortcuts. They are ignored while typing or
  // when a button or control has focus, so Space still presses focused controls.
  const shortcutRef = useRef<{ active: boolean; toggle: () => void; undo: () => void; redo: () => void }>({ active: false, toggle: () => {}, undo: () => {}, redo: () => {} });
  shortcutRef.current = {
    active: workspace === 'patterns' || workspace === 'factory' || workspace === 'songmaker',
    toggle: () => { if (liveRef.current) stopPlay(); else void startPlay(); },
    undo: () => { if (canUndo) undo(); },
    redo: () => { if (canRedo) redo(); },
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = shortcutRef.current;
      if (!s.active || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest('input, textarea, select, button, a, [contenteditable="true"]')) return;
      if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        s.toggle();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo(); else s.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        s.redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="page ms-page">
      <PageHeader
        eyebrow="MUSIC STUDIO · CVG NETWORK STUDIOS"
        title="Music Studio"
        icon={<Music size={20} />}
        subtitle="A full local music factory: build beats in Beat Factory with drum kits from your own Sample Pool, write complete songs in Song Maker, shape sounds in Synth Lab and edit every note in Patterns, with Easy, Advanced and Expert creation levels. Then render WAV, mastered MP3/FLAC/OGG, stems and MIDI locally."
        actions={
          <>
            <Badge tone="green" dot>PRO MUSIC FACTORY · SAMPLE POOL</Badge>
            <Link to="/music-pro" className="btn btn-sm btn-primary"><Sparkles size={14} /> Open Music Studio Pro</Link>
            <Link to="/models" className="btn btn-sm">Music models <ArrowRight size={14} /></Link>
          </>
        }
      />

      <div className="ms-level-bar">
        <div className="ms-level-pick">
          <span className="label">Creation level</span>
          <Segmented value={level} onChange={(v) => changeLevel(v as MusicLevel)} options={MUSIC_LEVELS.map((l) => ({ value: l.id, label: l.label }))} />
        </div>
        <div className="ms-level-desc">
          <Badge tone={level === 'easy' ? 'green' : level === 'advanced' ? 'blue' : 'amber'}>{levelMeta.label.toUpperCase()}</Badge>
          <span className="field-hint">{levelMeta.desc}</span>
        </div>
      </div>

      <div className="ms-workspace-tabs ms-workspace-tabs-5" role="tablist" aria-label="Music Studio workspaces">
        <button type="button" role="tab" aria-selected={workspace === 'patterns'} className={cx('ms-workspace-tab', workspace === 'patterns' && 'active')} onClick={() => changeWorkspace('patterns')}>
          <SlidersHorizontal size={17} />
          <span><strong>Patterns</strong><em>Step sequencer, arrangement, mixer and master rack</em></span>
        </button>
        <button type="button" role="tab" aria-selected={workspace === 'factory'} className={cx('ms-workspace-tab', workspace === 'factory' && 'active')} onClick={() => changeWorkspace('factory')}>
          <Drum size={17} />
          <span><strong>Beat Factory</strong><em>Generate beats with sample kits and loop render</em></span>
        </button>
        <button type="button" role="tab" aria-selected={workspace === 'songmaker'} className={cx('ms-workspace-tab', workspace === 'songmaker' && 'active')} onClick={() => changeWorkspace('songmaker')}>
          <Wand2 size={17} />
          <span><strong>Song Maker</strong><em>Suno-style prompt to full song with structure and lyrics</em></span>
        </button>
        <button type="button" role="tab" aria-selected={workspace === 'synth'} className={cx('ms-workspace-tab', workspace === 'synth' && 'active')} onClick={() => changeWorkspace('synth')}>
          <KeyboardMusic size={17} />
          <span><strong>Synth Lab</strong><em>Advanced synth: 3 oscillators, filter, LFO, arp and loop render</em></span>
        </button>
        <button type="button" role="tab" aria-selected={workspace === 'pool'} className={cx('ms-workspace-tab', workspace === 'pool' && 'active')} onClick={() => changeWorkspace('pool')}>
          <Database size={17} />
          <span><strong>Sample Pool</strong><em>Upload and manage samples for kits and sampler</em></span>
        </button>
      </div>

      {workspace === 'patterns' && (
      <div className="studio-layout ms-layout">
        {/* Left column: composer + songs + export */}
        <div className="col gap-14 ms-left">
          <section className="studio-panel">
            <div className="studio-panel-title"><span className="row gap-6"><Shuffle size={15} className="accent" />Algorithmic composer</span><Badge tone="green">PROCEDURAL</Badge></div>
            <div className="ms-preset-grid">
              {M.SONG_PRESETS.map((p) => (
                <button key={p.id} type="button" className="ms-preset-btn" onClick={() => applyPreset(p)} title={`${p.hint} (loads a new pattern pair, tempo and arrangement)`}>
                  <strong>{p.label}</strong>
                  <span>{p.bpm} BPM · {p.genre.replace('-', ' ')}</span>
                </button>
              ))}
            </div>
            <div className="ms-user-presets">
              <div className="row gap-6">
                <input className="input input-sm grow" value={userPresetName} onChange={(e) => setUserPresetName(e.target.value)} placeholder="Save my preset as…" maxLength={60} aria-label="Custom preset name" />
                <button type="button" className="btn btn-sm" onClick={saveUserPreset} title="Save current Composer and Song Maker settings in this browser"><Save size={13} />Save preset</button>
              </div>
              {userPresets.length > 0 ? (
                <div className="ms-user-preset-list">
                  {userPresets.map((p) => (
                    <span className="ms-user-preset-chip" key={p.id}>
                      <button type="button" className="apply" onClick={() => applyUserPreset(p, true)} title={`Apply "${p.name}" and compose patterns A + B`}>
                        <strong>{p.name}</strong>
                        <em>{clampBpm(p.bpm)} BPM · {p.genre.replace('-', ' ')}</em>
                      </button>
                      <button type="button" className="del" onClick={() => deleteUserPreset(p.id)} aria-label={`Delete preset ${p.name}`} title="Delete preset"><X size={11} /></button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="field-hint">My presets keep the Composer and Song Maker settings (prompt, genre, mood, key, scale, length, tempo, swing, humanize, seed) in this browser. Applying a preset here rebuilds patterns A and B.</p>
              )}
            </div>
            <label className="field">
              <span className="label">Describe the track</span>
              <textarea className="textarea ms-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. dark driving synth track for a neon wasteland chase" />
            </label>
            <Toggle checked={useHints} onChange={setUseHints} label="Read style hints from the prompt" hint="Maps keywords like trap, lo-fi, phonk, drum & bass, epic or dark to a genre and mood." />
            <div className="form-grid">
              <label className="field"><span className="label">Genre</span>
                <select className="select" value={genre} onChange={(e) => { pushHistory(); setGenre(e.target.value); }}>
                  {M.GENRES.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
                </select>
              </label>
              <label className="field"><span className="label">Mood</span>
                <select className="select" value={mood} onChange={(e) => { pushHistory(); setMood(e.target.value); }}>
                  {M.MOODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </label>
              <label className="field"><span className="label">Key</span>
                <select className="select" value={rootNote} onChange={(e) => changeKey(Number(e.target.value))}>
                  {M.NOTE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}
                </select>
              </label>
              <label className="field"><span className="label">Scale</span>
                <select className="select" value={scaleId} onChange={(e) => changeScale(e.target.value)}>
                  {M.SCALE_IDS.map((id) => <option key={id} value={id}>{M.SCALES[id].label}</option>)}
                </select>
              </label>
            </div>
            <div className="row between wrap gap-8">
              <div className="field">
                <span className="label">Pattern length</span>
                <Segmented size="sm" value={String(steps)} onChange={(v) => changeSteps(Number(v))} options={[{ value: '16', label: '16' }, { value: '32', label: '32' }, { value: '64', label: '64' }]} />
              </div>
              <div className="field ms-seed-field">
                <span className="label">Seed</span>
                <div className="row gap-6">
                  <input className="input input-sm mono" value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="4207" aria-label="Composer seed" />
                  <button type="button" className="btn btn-sm btn-icon" onClick={randomizeSeed} title="Random seed" aria-label="Random seed"><Dice5 size={14} /></button>
                </div>
              </div>
            </div>
            <button type="button" className="btn btn-primary btn-block" onClick={compose}><Shuffle size={15} />Compose patterns A + B</button>
            <p className="field-hint">The same seed and settings always write the same patterns. Composing replaces both pattern A and pattern B; your arrangement and mixer stay.</p>
            <InfoNote tone="amber" icon={<Info size={15} />}>
              This composer writes original music from rules and chance. It is not a neural model. Text-to-song with vocals, neural music generation (MusicGen, ACE-Step) and stem separation (Demucs) need separate runtimes that are not installed. See Model Manager for licenses and setup.
            </InfoNote>
          </section>

          {level !== 'easy' && (
          <section className="studio-panel">
            <div className="studio-panel-title"><span className="row gap-6"><Database size={15} className="accent" />Songs &amp; presets</span><Badge>JSON v{M.SONG_FILE_VERSION}</Badge></div>
            <label className="field">
              <span className="label">Song name</span>
              <div className="row gap-6">
                <input className="input input-sm grow" value={slotName} onChange={(e) => setSlotName(e.target.value)} placeholder={baseName()} maxLength={80} />
                <button type="button" className="btn btn-sm btn-primary" onClick={saveSlot} title="Save patterns, arrangement and mixer to this browser"><Save size={13} />Save slot</button>
              </div>
            </label>
            {slots.length > 0 ? (
              <div className="ms-slot-list">
                {slots.map((s) => (
                  <div key={s.id} className="ms-slot-item">
                    <div className="grow">
                      <div className="ms-slot-name truncate" title={s.name}>{s.name}</div>
                      <div className="mono-small">{s.song?.bpm || '—'} BPM · {timeAgo(s.savedAt)}</div>
                    </div>
                    <button type="button" className="btn btn-sm" onClick={() => loadSlot(s)} title="Load this song"><FolderOpen size={13} />Load</button>
                    <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => deleteSlot(s.id)} title="Delete slot" aria-label={`Delete slot ${s.name}`}><Trash2 size={13} /></button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="field-hint">No browser slots yet. Save up to {MAX_SLOTS} songs in this browser, or export a song file to keep it in your library.</p>
            )}
            <div className="ms-song-actions">
              <button type="button" className="btn btn-sm" onClick={exportSongFile}><FileJson size={13} />Export file</button>
              <input ref={songFileRef} type="file" accept=".json,application/json,.modus-song.json" hidden onChange={(e) => importSongFile(e.target.files?.[0])} />
              <button type="button" className="btn btn-sm" onClick={() => songFileRef.current?.click()} disabled={Boolean(songBusy)}><Upload size={13} />Import file</button>
              <button type="button" className="btn btn-sm" onClick={saveSongToLibrary} disabled={!canWrite || Boolean(songBusy)} title={!canWrite ? 'Viewer accounts cannot save files to the library.' : 'Save a .modus-song.json copy in the Asset Library'}><HardDriveDownload size={13} />Save to library</button>
              <button type="button" className="btn btn-sm" onClick={() => setSongPickerOpen(true)} disabled={Boolean(songBusy)}><Library size={13} />Load from library</button>
            </div>
            {songBusy && <div className="inline-success"><Spinner size={14} /><span>{songBusy}</span></div>}
            <p className="field-hint">Song files store patterns, arrangement repeats, tempo, swing, humanize, mixer settings and master rack. The sampler audio and browser slots stay on this computer; the sample pitch is saved.</p>
          </section>
          )}

          <section className="studio-panel">
            <div className="studio-panel-title"><span className="row gap-6"><Save size={15} className="accent" />Render and export</span><Badge>LOCAL</Badge></div>
            <div className="ms-stat-grid">
              <div><span className="label">Length</span><strong>{fmtTime(totalDur)}</strong></div>
              <div><span className="label">Bars</span><strong>{bars % 1 === 0 ? bars : bars.toFixed(1)} / {M.MAX_SONG_BARS}</strong></div>
              <div><span className="label">Key</span><strong>{M.NOTE_NAMES[rootNote]} {scaleId === 'minor' ? 'min' : scaleId === 'major' ? 'maj' : ''}</strong></div>
            </div>
            <label className="field">
              <span className="label">Library format</span>
              <select className="select input-sm" value={exportFormat} onChange={(e) => setExportFormat(e.target.value as typeof exportFormat)} aria-label="Library export format">
                <option value="wav">WAV — browser render (16-bit, 44.1 kHz)</option>
                <option value="mp3">MP3 — FFmpeg master, −14 LUFS</option>
                <option value="flac">FLAC — FFmpeg master, −14 LUFS</option>
                <option value="ogg">OGG — FFmpeg master, −14 LUFS</option>
              </select>
              <span className="field-hint">{exportFormat === 'wav' ? 'Saves the browser-rendered WAV with your master rack.' : 'Saves the browser-rendered WAV master, then encodes a loudness-normalized copy (−14 LUFS) with FFmpeg on this computer.'}</span>
            </label>
            <div className="ms-export-btns">
              <button type="button" className="btn btn-primary btn-block" disabled={Boolean(renderBusy) || !canWrite || !arrangement.length} onClick={renderToLibrary} title={!canWrite ? 'Viewer accounts cannot add assets to the library.' : `Render the arrangement to ${exportFormat.toUpperCase()} and save it to the library`}>
                <Library size={15} />{exportFormat === 'wav' ? 'Render WAV to library' : `Render ${exportFormat.toUpperCase()} to library`}
              </button>
              <button type="button" className="btn btn-block" disabled={Boolean(renderBusy) || !arrangement.length} onClick={downloadWav}><Download size={15} />Download WAV</button>
              {level !== 'easy' && (
                <>
                  <button type="button" className="btn btn-block" disabled={Boolean(renderBusy) || !canWrite || !arrangement.length} onClick={renderStems} title={!canWrite ? 'Viewer accounts cannot add assets to the library.' : 'Render one WAV per active track'}><Layers size={15} />Render stems (one WAV per track)</button>
                  <button type="button" className="btn btn-block" disabled={Boolean(renderBusy) || !arrangement.length} onClick={downloadMidi}><FileMusic size={15} />Download MIDI (5 tracks)</button>
                </>
              )}
            </div>
            {renderBusy && <div className="inline-success"><Spinner size={14} /><span>{renderBusy} Long arrangements can take a little longer.</span></div>}
            {exportError && <div className="inline-error"><Info size={14} /><span>{exportError}</span></div>}
            {!canWrite && <InfoNote tone="neutral" icon={<Info size={15} />}>Viewer accounts can build, play and download patterns locally. Saving renders to the library needs an Editor, Admin or Owner account.</InfoNote>}
            <p className="field-hint">Rendering uses the Web Audio OfflineAudioContext in this browser with the same mixer and master rack as playback, then saves 16-bit 44.1 kHz stereo WAV files to your private library. Nothing is sent to an external service.</p>
          </section>
        </div>

        {/* Main column */}
        <div className="col gap-14 ms-main">
          <div className="card ms-transport">
            <button type="button" className={cx('btn ms-play-btn', playing ? 'btn-danger' : 'btn-primary')} onClick={() => (playing ? stopPlay() : startPlay())} aria-label={playing ? 'Stop playback' : 'Play arrangement'} title={playing ? 'Stop (Space)' : 'Play (Space)'}>
              {playing ? <Square size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}{playing ? 'Stop' : 'Play'}
            </button>
            <Segmented value={editId} onChange={(v) => setEditId(v)} options={patternTabs} />
            <label className="field ms-bpm-field">
              <span className="label">BPM</span>
              <input className="input input-sm" type="number" min={40} max={220} value={bpm} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) { pushHistory('bpm'); setBpm(n); } }} onBlur={() => setBpm((b) => clampBpm(b))} aria-label="Tempo in beats per minute" />
            </label>
            <div className="ms-swing-field"><RangeField label="Swing" value={Math.round(swing * 100)} min={0} max={60} step={1} suffix="%" onChange={(v) => { pushHistory('swing'); setSwing(v / 100); }} /></div>
            <div className="ms-swing-field"><RangeField label="Humanize" value={Math.round(humanize * 100)} min={0} max={100} step={5} suffix="%" onChange={(v) => { pushHistory('humanize'); setHumanize(v / 100); }} /></div>
            <div className="row gap-6 ms-hist-btns">
              <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z) — patterns, arrangement, mixer" aria-label="Undo"><Undo2 size={15} /></button>
              <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Redo2 size={15} /></button>
            </div>
            <div className="ms-transport-meta mono-small">
              {playing && countInBeat > 0 ? (
                <span className="accent">● COUNT-IN · {countInBeat} beat{countInBeat === 1 ? '' : 's'} before pattern {editId}</span>
              ) : playing && playhead ? (
                <span className="accent">● NOW PLAYING · pattern {playhead.patternId} · section {activeSection + 1}/{arrLen} · step {playhead.step + 1}</span>
              ) : (
                <span>{playedCount} section{playedCount === 1 ? '' : 's'} · {arrangement.length} chain block{arrangement.length === 1 ? '' : 's'} · {bars % 1 === 0 ? bars : bars.toFixed(1)} bar{bars === 1 ? '' : 's'} · {fmtTime(totalDur)} · {M.NOTE_NAMES[rootNote]} {M.SCALES[scaleId]?.label}</span>
              )}
            </div>
            <div className="ms-metro-row">
              <span className="row gap-6"><Timer size={14} className="accent" /><span className="label">Metronome</span></span>
              <button type="button" className={cx('btn btn-sm', metroPrefs.on && 'btn-soft')} onClick={() => setMetroPrefs((p) => ({ ...p, on: !p.on }))} aria-pressed={metroPrefs.on} title="Click on every quarter-note beat during playback; beat 1 of each bar is accented. You can toggle it while playing.">
                <Timer size={13} />{metroPrefs.on ? 'Click on' : 'Click off'}
              </button>
              <label className="ms-metro-level" htmlFor="ms-metro-level">
                <span className="ms-mix-ctl-label">LEVEL</span>
                <input id="ms-metro-level" className="range" type="range" min={0} max={1} step={0.05} value={metroPrefs.level} onChange={(e) => setMetroPrefs((p) => ({ ...p, level: Number(e.target.value) }))} aria-label="Metronome level" />
                <span className="mono-small">{Math.round(metroPrefs.level * 100)}%</span>
              </label>
              <label className="ve-check-row ms-master-check ms-countin">
                <input type="checkbox" checked={metroPrefs.countIn} onChange={(e) => setMetroPrefs((p) => ({ ...p, countIn: e.target.checked }))} />
                <span>1-bar count-in</span>
              </label>
              <span className="field-hint">Clicks follow the BPM setting and apply live. Count-in plays 4 clicks before the pattern with the tempo at the moment you press Play. Space: play/stop · Ctrl+Z: undo.</span>
            </div>
          </div>

          <section className="studio-panel ms-seq-panel">
            <div className="ms-seq-toolbar">
              <div className="row gap-8 wrap">
                <div className="studio-panel-title"><span className="row gap-6"><SlidersHorizontal size={15} className="accent" />Sequencer · Pattern {editId}</span></div>
                <Badge tone={playingThisPattern ? 'green' : 'neutral'}>{playingThisPattern ? `STEP ${activeStep + 1}` : pattern.steps === 16 ? '1 BAR' : pattern.steps === 32 ? '2 BARS' : '4 BARS'}</Badge>
                {playing && playhead && playhead.patternId !== editId && <Badge tone="amber">Pattern {playhead.patternId} is playing</Badge>}
              </div>
              <div className="row gap-6 wrap">
                {level !== 'easy' && (
                  <>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={copyPattern} title={`Copy pattern ${editId}`}><Copy size={14} />Copy</button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={pastePattern} disabled={!hasClip} title="Paste the copied pattern into the pattern you are editing"><ClipboardPaste size={14} />Paste</button>
                  </>
                )}
                <button type="button" className="btn btn-sm btn-ghost" onClick={clearEdit}><Trash2 size={14} />Clear pattern</button>
              </div>
            </div>

            <div className="ms-seq-scroll">
              <div className="ms-seq" style={seqStyle}>
                <div className="ms-seq-row ms-ruler">
                  <div className="ms-row-label"><span>Step</span></div>
                  {stepNumbers.map((i) => (
                    <div key={i} className={cx('ms-stepnum', i % 4 === 0 && 'beat', activeStep === i && 'active')}>{i + 1}</div>
                  ))}
                </div>

                {M.DRUM_TRACKS.map((track) => {
                  const lane = pattern.drums[track];
                  const disabled = track === 'sampler' && !samplerReady;
                  return (
                    <div className="ms-seq-row" key={track}>
                      <div className={cx('ms-row-label', disabled && 'muted-label')}>
                        <span>{M.TRACK_LABELS[track]}</span>
                        {disabled && <em>no sample</em>}
                      </div>
                      {lane.map((v, s) => (
                        <button
                          key={s}
                          type="button"
                          disabled={disabled}
                          className={cx('ms-cell', 'ms-drum', v > 0 && 'active', v >= 0.95 && 'accent')}
                          title={disabled ? 'Load a sample in the Sampler panel first.' : `${M.TRACK_LABELS[track]} · step ${s + 1} · ${v > 0 ? (v >= 0.95 ? 'accent (click to clear)' : 'normal (click for accent)') : 'off (click to add)'}`}
                          aria-label={`${M.TRACK_LABELS[track]} step ${s + 1}`}
                          onClick={() => toggleDrum(track, s)}
                        />
                      ))}
                    </div>
                  );
                })}

                {(['bass', 'lead'] as const).map((laneId) => {
                  const rows = laneId === 'bass' ? bassRows : leadRows;
                  const lane = pattern[laneId];
                  const maxHold = laneId === 'bass' ? 8 : 6;
                  return (
                    <div key={laneId}>
                      <div className="ms-lane-head"><span>{M.TRACK_LABELS[laneId]}</span><em>click a cell to place or remove a note · notes hold until the next note in this lane</em></div>
                      {[...rows].reverse().map((midi) => (
                        <div className="ms-seq-row" key={midi}>
                          <div className={cx('ms-row-label', 'mono', lane.includes(midi) && 'has-note')}>{M.midiToName(midi)}</div>
                          {lane.map((v, s) => {
                            const on = v === midi;
                            const held = !on && M.isHeld(lane, s, midi, maxHold);
                            return (
                              <button
                                key={s}
                                type="button"
                                className={cx('ms-cell', 'ms-note', on && 'active', held && 'held')}
                                title={on ? `${M.midiToName(midi)} · step ${s + 1} (click to remove)` : held ? `${M.midiToName(midi)} held over (click to place a new note here)` : `${M.midiToName(midi)} · step ${s + 1}`}
                                aria-label={`${M.TRACK_LABELS[laneId]} ${M.midiToName(midi)} step ${s + 1}`}
                                onClick={() => toggleNote(laneId, s, midi)}
                              />
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  );
                })}

                <div className="ms-lane-head"><span>Pad</span><em>click a step to cycle the chord degree (I to VII)</em></div>
                <div className="ms-seq-row">
                  <div className="ms-row-label"><span>Chords</span></div>
                  {pattern.pad.map((v, s) => (
                    <button
                      key={s}
                      type="button"
                      className={cx('ms-cell', 'ms-pad', v !== null && v !== undefined && 'active')}
                      title={v !== null && v !== undefined ? `Pad chord ${M.ROMAN[v] || v + 1} · step ${s + 1} (click for the next degree)` : `Pad · step ${s + 1} (click to add the I chord)`}
                      aria-label={`Pad step ${s + 1}`}
                      onClick={() => cyclePad(s)}
                    >
                      {v !== null && v !== undefined ? (M.ROMAN[v] || String(v + 1)) : ''}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <p className="field-hint">Drums: click a cell to cycle off → normal → accent. Bass and lead note names follow the selected key and scale; changing key transposes the pattern. Changes apply live while playing. Swing delays odd steps; humanize adds a small timing variation that is identical in playback and render.</p>
          </section>

          <div className="ms-bottom ms-bottom-2">
            <section className="studio-panel ms-arrange">
              <div className="studio-panel-title"><span className="row gap-6"><ListMusic size={15} className="accent" />Arrangement</span><Badge>{arrangement.length} / 16 blocks · {playedCount} played</Badge></div>
              {arrangement.length === 0 ? (
                <p className="field-hint">The arrangement is empty. Add pattern A or B below.</p>
              ) : (
                <div className="ms-arrange-chain">
                  {arrangement.map((item, i) => (
                    <span key={`${item.pattern}-${i}`} className={cx('ms-arr-chip', activeArrItem === i && 'playing')} title={`Block ${i + 1}: pattern ${item.pattern} played ${item.repeat}× · ${item.repeat * patternBars} bars`}>
                      <em>{i + 1}</em><strong>{item.pattern}</strong>
                      <button type="button" className="ms-arr-rep" onClick={() => cycleRepeat(i)} title={`Repeat count: ${item.repeat}×. Click to cycle 1 → 2 → 3 → 4 → 6 → 8.`} aria-label={`Change repeat count for block ${i + 1}, now ${item.repeat}`}>
                        <Repeat size={10} />{item.repeat}×
                      </button>
                      <span className="ms-arr-move">
                        <button type="button" onClick={() => moveSection(i, -1)} disabled={i === 0} title="Move block left" aria-label={`Move block ${i + 1} left`}>‹</button>
                        <button type="button" onClick={() => moveSection(i, 1)} disabled={i === arrangement.length - 1} title="Move block right" aria-label={`Move block ${i + 1} right`}>›</button>
                        <button type="button" onClick={() => duplicateSection(i)} disabled={arrangement.length >= 16} title="Duplicate block after this one" aria-label={`Duplicate block ${i + 1}`}><Copy size={10} /></button>
                      </span>
                      <button type="button" onClick={() => removeSection(i)} aria-label={`Remove block ${i + 1}`} title={`Remove block ${i + 1}`}><X size={11} /></button>
                    </span>
                  ))}
                </div>
              )}
              <div className="row gap-6 wrap">
                {M.ARRANGE_SECTIONS.filter((s) => (level === 'easy' ? (s === 'A' || s === 'B') : (s === 'A' || s === 'B' || !M.patternIsEmpty(patterns[s])))).map((s) => (
                  <button key={s} type="button" className="btn btn-sm" onClick={() => addSection(s)} disabled={arrangement.length >= 16}><Plus size={13} />Add {s}</button>
                ))}
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => { pushHistory(); setArrangement([]); }} disabled={!arrangement.length}><Trash2 size={13} />Clear</button>
                <span className="mono-small ms-arr-meta">{bars % 1 === 0 ? bars : bars.toFixed(1)} / {M.MAX_SONG_BARS} bars · {fmtTime(totalDur)}</span>
              </div>
              <p className="field-hint">Playback loops through the expanded chain. Each block plays pattern A, B, C or D. Use ‹ › to move a block, the copy button to duplicate it, and the repeat badge to play it 1, 2, 3, 4, 6 or 8 times. Song Maker loads C (chorus) and D (bridge, intro, outro) and they appear as extra pattern tabs. Song length is capped at {M.MAX_SONG_BARS} bars.</p>
            </section>

            <section className="studio-panel ms-sampler">
              <div className="studio-panel-title"><span className="row gap-6"><AudioLines size={15} className="accent" />Sampler</span><Badge tone={samplerState === 'ready' ? 'green' : samplerState === 'error' ? 'red' : 'neutral'}>{samplerState === 'ready' ? 'LOADED' : samplerState === 'loading' ? 'LOADING' : samplerState === 'error' ? 'ERROR' : 'EMPTY'}</Badge></div>
              {samplerAsset ? (
                <div className="ms-sampler-card">
                  <div className="row gap-8">
                    <div className="ms-sampler-icon"><Music size={16} /></div>
                    <div className="grow">
                      <div className="ms-sampler-name truncate" title={samplerAsset.name}>{samplerAsset.name}</div>
                      <div className="mono-small">{samplerState === 'ready' ? `${fmtTime(samplerDuration)} decoded` : samplerState === 'loading' ? 'Decoding audio…' : 'Not usable'} · {formatBytes(samplerAsset.size)}</div>
                    </div>
                  </div>
                  {samplerState === 'error' && <div className="inline-error"><Info size={14} /><span>{samplerError}</span></div>}
                  {samplerState === 'loading' && <div className="row gap-6"><Spinner size={14} /><span className="mono-small">Decoding sample…</span></div>}
                  <RangeField label="Sample pitch" value={sampleNote - 60} min={-12} max={12} step={1} suffix=" st" onChange={(v) => setSampleNote(60 + v)} disabled={samplerState !== 'ready'} />
                  <div className="row gap-6 wrap">
                    <button type="button" className="btn btn-sm" onClick={() => setPickerOpen(true)}><RefreshCw size={13} />Replace</button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={clearSample}><X size={13} />Clear</button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="field-hint">Load any audio asset as a sampler sound. Active sampler steps play a short slice, pitched by the sample pitch control.</p>
                  <button type="button" className="btn btn-block" onClick={() => setPickerOpen(true)}><Library size={15} />Choose sampler sound</button>
                </>
              )}
              <div className="ms-pool-quick">
                <span className="label">FROM SAMPLE POOL</span>
                <div className="row gap-6 wrap">
                  <select
                    className="select input-sm grow" value=""
                    onChange={(e) => { const a = pool.find((p) => p.id === e.target.value); if (a) loadSample(a); }}
                    disabled={poolLoading || pool.length === 0}
                    aria-label="Load a sample from the Sample Pool"
                  >
                    <option value="">{poolLoading ? 'Loading Sample Pool…' : pool.length ? `Choose a pool sample (${pool.length})…` : 'Sample Pool is empty'}</option>
                    {pool.map((a) => <option key={a.id} value={a.id}>{a.name} · {poolCategoryOf(a)}</option>)}
                  </select>
                  <button type="button" className="btn btn-sm" onClick={() => changeWorkspace('pool')} title="Open the Sample Pool workspace"><Database size={13} />Sample Pool</button>
                </div>
              </div>
              <InfoNote icon={<Info size={15} />}>Sampler cells need a sample decoded in this browser: load one from your library or the Sample Pool. Beat Factory drum slots can also use pool samples directly as a kit. Samples stay on this computer.</InfoNote>
            </section>
          </div>

          {/* ---------- Mixer + master rack ---------- */}
          {level === 'easy' ? (
            <InfoNote tone="neutral" icon={<Info size={15} />}>
              Mixer, per-track FX and the master rack are hidden at Easy level. Switch to{' '}
              <button type="button" className="ms-link-btn" onClick={() => changeLevel('advanced')}>Advanced</button> to show them. Your mix settings stay saved.
            </InfoNote>
          ) : (
          <section className="studio-panel ms-mixer-full">
            <div className="studio-panel-title">
              <span className="row gap-6"><Volume2 size={15} className="accent" />Mixer · per-track FX</span>
              <span className="row gap-6 wrap">
                <Badge>9 TRACKS</Badge>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => { pushHistory(); setTrackFx(M.defaultTrackFx()); toast.info('Track FX reset to defaults.'); }}><RefreshCw size={13} />Reset track FX</button>
              </span>
            </div>
            <div className="ms-mix-snaps">
              <div className="ms-mix-snaps-head">
                <span className="row gap-6"><Camera size={14} className="accent" /><span className="label">MIXER SNAPSHOTS · A/B COMPARE</span></span>
                <div className="row gap-6 wrap ms-mix-snap-save">
                  <input className="input input-sm" value={mixSnapName} onChange={(e) => setMixSnapName(e.target.value)} placeholder={`Mix ${mixSnaps.length + 1}`} maxLength={60} aria-label="Mix snapshot name" />
                  <button type="button" className="btn btn-sm" onClick={saveMixSnap} title="Save the current volumes, pan, sends, mutes, solos, track FX and master rack as a snapshot"><Camera size={13} />Save mix</button>
                </div>
              </div>
              {mixSnaps.length === 0 ? (
                <p className="field-hint">No mix snapshots yet. Save the current mix to recall volumes, pan, sends, mutes, solos, track FX and the master rack. Save two snapshots to compare them while playing.</p>
              ) : (
                <>
                  <div className="ms-snap-list">
                    {mixSnaps.map((s) => (
                      <div className="ms-snap-item" key={s.id}>
                        <div className="grow">
                          <span className="ms-snap-name">{s.name}</span>
                          <span className="mono-small">{timeAgo(s.savedAt)} · volumes, pan, sends, mutes, solos, track FX, master rack</span>
                        </div>
                        <button type="button" className="btn btn-sm" onClick={() => loadMixSnap(s)} title={`Recall mix snapshot "${s.name}"`}>Load</button>
                        <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => deleteMixSnap(s.id)} title={`Delete mix snapshot "${s.name}"`} aria-label={`Delete mix snapshot ${s.name}`}><Trash2 size={13} /></button>
                      </div>
                    ))}
                  </div>
                  <div className="ms-mix-snap-grid">
                    <label className="ms-mix-snap-pick"><span className="ms-mix-ctl-label">A</span>
                      <select className="select input-sm" value={compareAId} onChange={(e) => { setCompareAId(e.target.value); setCompareSide(null); }} aria-label="Mix snapshot A">
                        <option value="">Choose snapshot A…</option>
                        {mixSnaps.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </label>
                    <label className="ms-mix-snap-pick"><span className="ms-mix-ctl-label">B</span>
                      <select className="select input-sm" value={compareBId} onChange={(e) => { setCompareBId(e.target.value); setCompareSide(null); }} aria-label="Mix snapshot B">
                        <option value="">Choose snapshot B…</option>
                        {mixSnaps.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </label>
                    <div className="ms-mix-snap-pick">
                      <span className="ms-mix-ctl-label">A/B LISTEN</span>
                      <div className="row gap-6 wrap">
                        <button type="button" className={cx('btn btn-sm', compareSide && 'btn-soft')} onClick={toggleCompareMix} disabled={!compareReady} title={compareReady ? 'Switch the live mix between snapshot A and snapshot B. Changes apply during playback.' : 'Save at least two snapshots and choose two different snapshots for A and B.'}>
                          {compareSide === 'A' ? 'Hear B' : compareSide === 'B' ? 'Hear A' : 'Start on A'}
                        </button>
                        {compareSide && <button type="button" className="btn btn-sm btn-ghost" onClick={exitCompareMix}>Exit A/B</button>}
                        {compareSide && <Badge tone="amber">A/B · {compareSide === 'A' ? compareSnapA?.name : compareSnapB?.name}</Badge>}
                      </div>
                    </div>
                  </div>
                  <p className="field-hint">A/B compare switches the live mixer between two snapshots. Press Start on A, then Hear B / Hear A to switch while the song plays. Exit A/B leaves the current mix in place.</p>
                </>
              )}
            </div>
            <div className="ms-mix-grid">
              <div className="ms-mix-tracks">
                {M.TRACK_KEYS.map((k) => {
                  const fx = trackFx[k];
                  return (
                    <div className={cx('ms-mix-strip', mutes[k] && 'is-muted', solos[k] && 'is-solo')} key={k}>
                      <div className="ms-mix-strip-head">
                        <span className="ms-mix-label" title={M.TRACK_LABELS[k]}>{M.TRACK_LABELS[k]}</span>
                        <button type="button" className={cx('ms-mix-btn', mutes[k] && 'mute-on')} onClick={() => toggleMute(k)} title={`Mute ${M.TRACK_LABELS[k]}`} aria-pressed={Boolean(mutes[k])}>M</button>
                        <button type="button" className={cx('ms-mix-btn', solos[k] && 'solo-on')} onClick={() => toggleSolo(k)} title={`Solo ${M.TRACK_LABELS[k]}`} aria-pressed={Boolean(solos[k])}>S</button>
                        <span className="ms-mix-val">{Math.round(vols[k] * 100)}%</span>
                      </div>
                      <div className="ms-mix-ctl">
                        <span className="ms-mix-ctl-label">VOL</span>
                        <input className="range" type="range" min={0} max={1} step={0.01} value={vols[k]} onChange={(e) => changeVol(k, Number(e.target.value))} aria-label={`${M.TRACK_LABELS[k]} volume`} />
                      </div>
                      <div className="ms-mix-ctl">
                        <span className="ms-mix-ctl-label">PAN <em>{fmtPan(fx.pan)}</em></span>
                        <input className="range" type="range" min={-1} max={1} step={0.05} value={fx.pan} onChange={(e) => patchTrackFx(k, { pan: Number(e.target.value) }, `pan-${k}`)} aria-label={`${M.TRACK_LABELS[k]} pan`} />
                      </div>
                      <div className="ms-mix-ctl-pair">
                        <div className="ms-mix-ctl">
                          <span className="ms-mix-ctl-label">REVERB <em>{Math.round(fx.reverb * 100)}%</em></span>
                          <input className="range" type="range" min={0} max={1} step={0.01} value={fx.reverb} onChange={(e) => patchTrackFx(k, { reverb: Number(e.target.value) }, `rev-${k}`)} aria-label={`${M.TRACK_LABELS[k]} reverb send`} />
                        </div>
                        <div className="ms-mix-ctl">
                          <span className="ms-mix-ctl-label">DELAY <em>{Math.round(fx.delay * 100)}%</em></span>
                          <input className="range" type="range" min={0} max={1} step={0.01} value={fx.delay} onChange={(e) => patchTrackFx(k, { delay: Number(e.target.value) }, `dly-${k}`)} aria-label={`${M.TRACK_LABELS[k]} delay send`} />
                        </div>
                      </div>
                      <div className="ms-mix-filter">
                        <label className="ms-mix-ctl-label" htmlFor={`ms-filter-${k}`}>FILTER</label>
                        <select id={`ms-filter-${k}`} className="select input-sm" value={fx.filterMode} onChange={(e) => changeFilterMode(k, e.target.value as M.FilterMode)} aria-label={`${M.TRACK_LABELS[k]} filter type`}>
                          <option value="off">Off</option>
                          <option value="lowpass">Low-pass</option>
                          <option value="highpass">High-pass</option>
                        </select>
                        <div className="ms-mix-ctl">
                          <span className="ms-mix-ctl-label">CUTOFF <em>{fx.filterMode === 'off' ? 'open' : fmtFreq(fx.filter)}</em></span>
                          <input className="range" type="range" min={0} max={1} step={0.005} value={freqToNorm(fx.filter)} disabled={fx.filterMode === 'off'} onChange={(e) => patchTrackFx(k, { filter: normToFreq(Number(e.target.value)) }, `filt-${k}`)} aria-label={`${M.TRACK_LABELS[k]} filter cutoff`} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <aside className="ms-master-rack">
                <div className="studio-panel-title"><span className="row gap-6"><SlidersHorizontal size={15} className="accent" />Master rack</span>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => { pushHistory(); setMasterFx({ ...M.DEFAULT_MASTER_FX }); }} title="Reset the master rack to defaults">Reset</button>
                </div>
                <RangeField label="Master gain" value={masterFx.gain} min={0} max={1.3} step={0.01} suffix="×" onChange={(v) => patchMaster({ gain: v }, 'm-gain')} />
                <RangeField label="Low shelf (140 Hz)" value={masterFx.lowShelf} min={-12} max={12} step={0.5} suffix=" dB" onChange={(v) => patchMaster({ lowShelf: v }, 'm-low')} />
                <RangeField label="High shelf (5.5 kHz)" value={masterFx.highShelf} min={-12} max={12} step={0.5} suffix=" dB" onChange={(v) => patchMaster({ highShelf: v }, 'm-high')} />
                <RangeField label="Compressor threshold" value={masterFx.compThreshold} min={-36} max={0} step={1} suffix=" dB" onChange={(v) => patchMaster({ compThreshold: v }, 'm-thr')} />
                <RangeField label="Compressor ratio" value={masterFx.compRatio} min={1} max={12} step={0.5} suffix=":1" onChange={(v) => patchMaster({ compRatio: v }, 'm-ratio')} />
                <label className="ve-check-row ms-master-check">
                  <input type="checkbox" checked={masterFx.limiter} onChange={(e) => patchMaster({ limiter: e.target.checked })} />
                  <span>Output limiter (ceiling −2 dB)</span>
                </label>
                <p className="field-hint">The master rack runs after the track mixer in both live playback and offline render. The WAV is peak-protected; MP3, FLAC and OGG library masters are also loudness-normalized to −14 LUFS by FFmpeg.</p>
              </aside>
            </div>
          </section>
          )}

          <section className="studio-panel">
            <div className="studio-panel-title"><span className="row gap-6"><Library size={15} className="accent" />Rendered music</span><button type="button" className="btn btn-sm btn-ghost" onClick={loadRecent} disabled={recentLoading}>{recentLoading ? <Spinner size={13} /> : <RefreshCw size={13} />}Refresh</button></div>
            {playerAsset && (
              <div className="ms-player-card">
                <div className="row between gap-8 wrap">
                  <div className="grow">
                    <div className="ms-player-name truncate" title={playerAsset.name}>{playerAsset.name}</div>
                    <div className="mono-small">{playerAsset.meta?.bpm ? `${playerAsset.meta.bpm} BPM` : 'Audio'} · {formatBytes(playerAsset.size)} · {timeAgo(playerAsset.created_at)}</div>
                  </div>
                  <div className="row gap-6 wrap">
                    <button type="button" className="btn btn-sm btn-soft" onClick={openInEditor}><AudioLines size={14} />Open in Audio Editor</button>
                    <a className="btn btn-sm" href={`/api/assets/${playerAsset.id}/download`}><Download size={14} />Download</a>
                  </div>
                </div>
                <audio
                  key={playerAsset.id}
                  controls
                  src={playerAsset.fileUrl}
                  className="ms-audio"
                  data-np-title={playerAsset.name}
                  data-np-source="Music Studio · Rendered music"
                  data-np-kind="Rendered track"
                  data-np-detail={playerAsset.meta?.bpm ? `${playerAsset.meta.bpm} BPM` : ''}
                />
              </div>
            )}
            {recentLoading ? (
              <div className="row gap-8"><Spinner size={15} /><span className="muted">Loading rendered music…</span></div>
            ) : recent.length === 0 ? (
              <p className="field-hint">No music renders yet. Render a mix or stems and the WAV files appear here and in your Asset Library.</p>
            ) : (
              <div className="ms-recent-list">
                {recent.map((a) => (
                  <button type="button" key={a.id} className={cx('ms-recent-item', playerAsset?.id === a.id && 'active')} onClick={() => setPlayerAsset(a)} title="Play this render">
                    <span className="ms-recent-icon"><Music size={15} /></span>
                    <span className="grow">
                      <span className="ms-recent-name">{a.name}</span>
                      <span className="mono-small">{a.meta?.bpm ? `${a.meta.bpm} BPM · ` : ''}{formatBytes(a.size)} · {timeAgo(a.created_at)}</span>
                    </span>
                    <Play size={14} className="accent" />
                  </button>
                ))}
              </div>
            )}
          </section>

          <InfoNote tone="neutral" icon={<Info size={15} />}>
            All sound here is synthesized locally in your browser, or played from samples in your Sample Pool. To use real AI music models (text-to-song with vocals, stem separation), install an open-weight runtime and register it in Model Manager. Check each model license before commercial release.
          </InfoNote>
        </div>
      </div>
      )}

      {workspace === 'factory' && (
        <BeatFactoryPanel
          level={level}
          onSetLevel={changeLevel}
          canWrite={canWrite}
          pool={pool}
          poolLoading={poolLoading}
          kit={kitCfg}
          kitErrors={kitErrors}
          onKitChange={patchKit}
          onAuditionSlot={auditionSlot}
          onOpenPool={() => changeWorkspace('pool')}
          playing={playing}
          onPlayToggle={() => (playing ? stopPlay() : startPlay())}
          onGenerated={applyGeneratedBeat}
          onOpenPatterns={() => changeWorkspace('patterns')}
          rootNote={rootNote}
          scaleId={scaleId}
          mood={mood}
          onRootNoteChange={setRootNote}
          onScaleChange={setScaleId}
          onMoodChange={setMood}
          exportFormat={exportFormat}
          onExportFormatChange={setExportFormat}
          renderBusy={renderBusy}
          exportError={exportError}
          onRender={renderToLibrary}
        />
      )}

      {workspace === 'pool' && (
        <SamplePoolPanel
          level={level}
          canWrite={canWrite}
          pool={pool}
          loading={poolLoading}
          onChanged={reloadPool}
          onUseAsSample={(asset) => { loadSample(asset); toast.info('Loaded into the DAW sampler. Open Patterns and use a sampler step to play it.'); }}
        />
      )}

      {workspace === 'songmaker' && (
        <div className="studio-layout ms-layout sm-layout">
          <div className="col gap-14 ms-left">
            <section className="studio-panel">
              <div className="studio-panel-title"><span className="row gap-6"><Wand2 size={15} className="accent" />Song Maker</span><Badge tone="green">SUNO-STYLE WORKFLOW</Badge></div>
              <label className="field">
                <span className="label">Describe your song</span>
                <textarea className="textarea ms-prompt" value={smPrompt} onChange={(e) => setSmPrompt(e.target.value)} placeholder="e.g. dark synth anthem about neon rain and lost signals" />
                <span className="field-hint">Style words in the prompt (synth, trap, lo-fi, house, cinematic, rock, drum &amp; bass, phonk) set the genre and mood automatically. Keywords shape the title and the auto-written lyrics.</span>
              </label>
              <div className="sm-idea-row">
                {[
                  'Dark synth anthem about neon rain and lost signals in the city at night',
                  'Chill lo-fi love song about rain on the window and old photographs',
                  'Epic cinematic hymn about ashes, fire and a crown on the horizon',
                ].map((idea) => (
                  <button key={idea} type="button" className="sm-idea" onClick={() => setSmPrompt(idea)} title={idea}>{idea.split(' ').slice(0, 4).join(' ')}…</button>
                ))}
              </div>
              {userPresets.length > 0 && (
                <div className="row gap-6 wrap">
                  <span className="label" style={{ alignSelf: 'center' }}>My presets</span>
                  <select
                    className="select input-sm grow" value=""
                    onChange={(e) => { const p = userPresets.find((x) => x.id === e.target.value); if (p) applyUserPreset(p, false); }}
                    aria-label="Apply a saved Composer and Song Maker preset"
                  >
                    <option value="">Apply saved preset settings…</option>
                    {userPresets.map((p) => <option key={p.id} value={p.id}>{p.name} · {clampBpm(p.bpm)} BPM</option>)}
                  </select>
                </div>
              )}
              <div className="form-grid">
                <label className="field"><span className="label">Genre</span>
                  <select className="select" value={genre} onChange={(e) => setGenre(e.target.value)}>
                    {M.GENRES.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
                  </select>
                </label>
                <label className="field"><span className="label">Mood</span>
                  <select className="select" value={mood} onChange={(e) => setMood(e.target.value)}>
                    {M.MOODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select>
                </label>
                <label className="field"><span className="label">Key</span>
                  <select className="select" value={rootNote} onChange={(e) => setRootNote(Number(e.target.value))}>
                    {M.NOTE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}
                  </select>
                </label>
                <label className="field"><span className="label">Scale</span>
                  <select className="select" value={scaleId} onChange={(e) => setScaleId(e.target.value)}>
                    {M.SCALE_IDS.map((id) => <option key={id} value={id}>{M.SCALES[id].label}</option>)}
                  </select>
                </label>
                <label className="field"><span className="label">Tempo (BPM)</span>
                  <input className="input" type="number" min={40} max={220} value={bpm} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) setBpm(n); }} onBlur={() => setBpm((b) => clampBpm(b))} />
                </label>
                <label className="field"><span className="label">Target length</span>
                  <select className="select" value={smLength} onChange={(e) => setSmLength(Number(e.target.value))}>
                    {songLengthOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
              </div>
              <div className="field">
                <span className="label">Vocal mode</span>
                <Segmented value={smVocal} onChange={(v) => setSmVocal(v as SongVocalMode)} options={[{ value: 'instrumental', label: 'Instrumental' }, { value: 'vocal', label: 'Vocal melody + lyrics' }]} />
                <span className="field-hint">Vocal mode loads a synth lead topline and writes lyrics. It does not generate a human singing voice.</span>
              </div>
              {level !== 'easy' && (
                <div className="row gap-6">
                  <label className="field grow"><span className="label">Seed</span>
                    <input className="input input-sm mono" value={smSeed} onChange={(e) => setSmSeed(e.target.value)} placeholder="1984" aria-label="Song Maker seed" />
                  </label>
                  <button type="button" className="btn btn-sm btn-icon" onClick={randomizeSmSeed} title="Random song seed" aria-label="Random song seed"><Dice5 size={14} /></button>
                </div>
              )}
              <label className="field">
                <span className="label">Lyrics {smVocal === 'vocal' ? '(used in vocal mode)' : '(saved for vocal mode)'}</span>
                <textarea className="textarea sm-lyrics-input" value={smLyrics} onChange={(e) => setSmLyrics(e.target.value)} placeholder="Press Write lyrics to write original lyrics from your prompt, or type your own. Leave empty and Generate song writes them for you." />
              </label>
              <div className="row gap-6 wrap">
                <button type="button" className="btn btn-sm btn-soft" onClick={writeSmLyrics}><Wand2 size={13} />Write lyrics</button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSmLyrics('')}><X size={13} />Clear lyrics</button>
              </div>
              <button type="button" className="btn btn-primary btn-block" onClick={generateFromPrompt}><Sparkles size={15} />Generate song</button>
              <p className="field-hint">The same seed and settings write the same song. Generate builds named sections sized to your target length, real patterns for verse, pre-chorus, chorus and bridge, and loads them into the DAW so Play, the mixer and Render work on the result.</p>
              <InfoNote tone="amber" icon={<Info size={15} />}>
                Song Maker writes original music and lyrics locally with rules and chance. It is not a neural model and it does not clone voices. In Vocal mode the lead synth plays the vocal melody line and the lyric sheet follows the sections; realistic sung vocals need a singing model that is not installed.
              </InfoNote>
            </section>

            {level !== 'easy' && (
            <section className="studio-panel">
              <div className="studio-panel-title"><span className="row gap-6"><Save size={15} className="accent" />Song slots &amp; files</span><Badge>{slots.length} saved</Badge></div>
              <div className="ms-song-actions">
                <button type="button" className="btn btn-sm" onClick={saveSlot}><Save size={13} />Save slot</button>
                <button type="button" className="btn btn-sm" onClick={exportSongFile}><FileJson size={13} />Export file</button>
                <button type="button" className="btn btn-sm" onClick={saveSongToLibrary} disabled={!canWrite || Boolean(songBusy)}><HardDriveDownload size={13} />Save to library</button>
                <button type="button" className="btn btn-sm" onClick={() => setSongPickerOpen(true)} disabled={Boolean(songBusy)}><Library size={13} />Load from library</button>
              </div>
              {songBusy && <div className="inline-success"><Spinner size={14} /><span>{songBusy}</span></div>}
              <p className="field-hint">Song files store the four patterns (verse, pre-chorus, chorus, bridge), arrangement repeats, tempo, swing, humanize, mixer settings, master rack and lyrics.</p>
            </section>
            )}
          </div>

          <div className="col gap-14 ms-main">
            {!song ? (
              <section className="studio-panel sm-empty">
                <Wand2 size={22} className="accent" />
                <h3>Describe a song and press Generate song</h3>
                <p className="field-hint">MODUS builds a full arrangement with Intro, Verse, Pre-Chorus, Chorus, Bridge and Outro sections sized to your target length, using genre-specific drums, bass, pads and lead patterns from the same engine as the Patterns workspace. Preview it here, render WAV or mastered MP3/FLAC/OGG, or open it in Patterns to edit every note.</p>
                <div className="sm-empty-steps">
                  <div><strong>1 · Prompt</strong><span>Describe a mood, a theme and a style. Keywords become the title and lyric theme.</span></div>
                  <div><strong>2 · Generate</strong><span>Real sections, chord progressions, melody and original lyrics are written locally.</span></div>
                  <div><strong>3 · Render</strong><span>Play the song, send it to the library as WAV / MP3 / FLAC / OGG, or open it in Patterns.</span></div>
                </div>
              </section>
            ) : (
              <>
                <div className="card ms-transport">
                  <button type="button" className={cx('btn ms-play-btn', playing ? 'btn-danger' : 'btn-primary')} onClick={() => (playing ? stopPlay() : startPlay())} aria-label={playing ? 'Stop playback' : 'Play generated song'}>
                    {playing ? <Square size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}{playing ? 'Stop' : 'Play'}
                  </button>
                  <div className="sm-title-wrap grow">
                    <div className="sm-title">{song.title}</div>
                    <div className="mono-small sm-prompt-line">{song.prompt}</div>
                  </div>
                  <button type="button" className="btn btn-sm" onClick={() => setWorkspace('patterns')} title="Open the generated song in the Patterns workspace"><SlidersHorizontal size={13} />Open in Patterns</button>
                </div>

                <div className="sm-meta-chips">
                  <Badge tone="green">{M.GENRES.find((g) => g.id === song.genre)?.label || song.genre}</Badge>
                  <Badge>{M.MOODS.find((m) => m.id === song.mood)?.label || song.mood}</Badge>
                  <Badge>{song.bpm} BPM</Badge>
                  <Badge>{M.NOTE_NAMES[song.key]} {M.SCALES[song.scale]?.label || song.scale}</Badge>
                  <Badge tone={song.vocalMode === 'vocal' ? 'purple' : 'neutral'}>{SONG_VOCAL_LABEL[song.vocalMode]}</Badge>
                  <Badge>{song.totalBars} bars · {fmtTime(song.actualSec)}</Badge>
                  <Badge>target {fmtTime(song.lengthSec)}</Badge>
                  <Badge>seed {song.seed}</Badge>
                </div>

                <section className="studio-panel">
                  <div className="studio-panel-title"><span className="row gap-6"><ListMusic size={15} className="accent" />Song structure</span><Badge tone={playing ? 'green' : 'neutral'}>{song.sections.length} sections · {playing && activeSongSection >= 0 && song.sections[activeSongSection] ? `NOW: ${song.sections[activeSongSection].name.toUpperCase()}` : 'TIMELINE'}</Badge></div>
                  <div className="sm-timeline" role="list" aria-label="Song structure timeline">
                    {song.sections.map((sec, i) => (
                      <div key={i} role="listitem" className={cx('sm-block', `sm-k-${sec.kind}`, playing && activeSongSection === i && 'playing')} style={{ flexGrow: sec.bars } as CSSProperties} title={`${sec.name} · ${sec.bars} bars · ${fmtTime(sec.startSec)}–${fmtTime(sec.endSec)} · pattern ${sec.pattern}`}>
                        <strong>{sec.name}</strong>
                        <span>{fmtTime(sec.endSec - sec.startSec)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="sm-section-list">
                    {song.sections.map((sec, i) => (
                      <div key={i} className={cx('sm-section-row', playing && activeSongSection === i && 'playing')}>
                        <span className="sm-section-name">{i + 1}. {sec.name}</span>
                        <span className="mono-small">pattern {sec.pattern}</span>
                        <span className="mono-small">{sec.bars} bars · {fmtTime(sec.startSec)}–{fmtTime(sec.endSec)}</span>
                        <span className="sm-section-chords mono-small">{sec.chords.join(' – ')}</span>
                        <span className="mono-small dim">{sec.lines.length ? `${sec.lines.length} lines` : 'instrumental'}</span>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="studio-panel">
                  <div className="studio-panel-title"><span className="row gap-6"><FileText size={15} className="accent" />Lyrics</span>
                    <span className="row gap-6">
                      <button type="button" className="btn btn-sm btn-ghost" onClick={copyLyrics} disabled={!song.lyrics}><Copy size={13} />Copy</button>
                      {level !== 'easy' && <button type="button" className="btn btn-sm btn-ghost" onClick={exportLyricsFile} disabled={!song.lyrics}><Download size={13} />Export .txt</button>}
                    </span>
                  </div>
                  {song.vocalMode === 'instrumental' ? (
                    <p className="field-hint">This song is instrumental, so no lyrics are used. Switch Vocal mode to "Vocal melody + lyrics" and press Generate song to add lyrics and a synth topline.</p>
                  ) : song.lyrics ? (
                    <div className="sm-lyric-sheet">
                      {song.sections.filter((s) => s.lines.length > 0).map((sec, i) => (
                        <div key={i} className="sm-lyric-block">
                          <div className="sm-lyric-head">[{sec.name}]</div>
                          {sec.lines.map((line, li) => <div key={li} className="sm-lyric-line">{line}</div>)}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="field-hint">No lyrics were written for the vocal sections. Add lines in the Lyrics box on the left or press Write lyrics, then press Generate song again.</p>
                  )}
                  {song.lyrics && <p className="field-hint">Lyrics are original lines written by the built-in generator from your prompt words (or edited by you). {song.vocalMode === 'vocal' ? 'The lead synth plays the topline melody across the vocal sections.' : ''}</p>}
                </section>

                <section className="studio-panel">
                  <div className="studio-panel-title"><span className="row gap-6"><Save size={15} className="accent" />Render and export this song</span><Badge>{fmtTime(totalDur)} · {bars % 1 === 0 ? bars : bars.toFixed(1)} bars</Badge></div>
                  <label className="field">
                    <span className="label">Library format</span>
                    <select className="select input-sm" value={exportFormat} onChange={(e) => setExportFormat(e.target.value as typeof exportFormat)} aria-label="Song Maker export format">
                      <option value="wav">WAV — browser render (16-bit, 44.1 kHz)</option>
                      <option value="mp3">MP3 — FFmpeg master, −14 LUFS</option>
                      <option value="flac">FLAC — FFmpeg master, −14 LUFS</option>
                      <option value="ogg">OGG — FFmpeg master, −14 LUFS</option>
                    </select>
                  </label>
                  <div className="ms-export-btns">
                    <button type="button" className="btn btn-primary btn-block" disabled={Boolean(renderBusy) || !canWrite || !arrangement.length} onClick={renderToLibrary} title={!canWrite ? 'Viewer accounts cannot add assets to the library.' : `Render the generated song to ${exportFormat.toUpperCase()} and save it to the library`}>
                      <Library size={15} />{exportFormat === 'wav' ? 'Render WAV to library' : `Render ${exportFormat.toUpperCase()} to library`}
                    </button>
                    <button type="button" className="btn btn-block" disabled={Boolean(renderBusy) || !arrangement.length} onClick={downloadWav}><Download size={15} />Download WAV</button>
                    {level !== 'easy' && (
                      <>
                        <button type="button" className="btn btn-block" onClick={saveSlot} title="Save patterns, arrangement, mixer and lyrics to this browser"><Save size={15} />Save song slot</button>
                        <button type="button" className="btn btn-block" onClick={exportSongFile}><FileJson size={15} />Export song file</button>
                      </>
                    )}
                  </div>
                  {renderBusy && <div className="inline-success"><Spinner size={14} /><span>{renderBusy}</span></div>}
                  {exportError && <div className="inline-error"><Info size={14} /><span>{exportError}</span></div>}
                  {!canWrite && <InfoNote tone="neutral" icon={<Info size={15} />}>Viewer accounts can build and play songs locally. Saving renders to the library needs an Editor, Admin or Owner account.</InfoNote>}
                  <p className="field-hint">Rendering uses the loaded DAW arrangement ({fmtTime(totalDur)}) in the same browser Web Audio engine as Patterns, including the master rack, swing and humanize settings. Nothing is sent to an external service.</p>
                </section>
              </>
            )}
          </div>
        </div>
      )}

      {workspace === 'synth' && (
        <SynthLabPanel
          canWrite={canWrite}
          projectId={projectId}
          level={level}
          onLevelChange={changeLevel}
          onRendered={(asset) => { setPlayerAsset(asset); loadRecent(); }}
          onUseAsSample={(asset) => { loadSample(asset); toast.info('Loaded into the DAW sampler. Open Patterns and use a sampler step to play it.'); }}
        />
      )}

      <AssetPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(assets) => { if (assets[0]) loadSample(assets[0]); }}
        kinds={['audio']}
        title="Choose a sampler sound"
        projectId={projectId || null}
      />
      <AssetPicker
        open={songPickerOpen}
        onClose={() => setSongPickerOpen(false)}
        onPick={(assets) => { if (assets[0]) loadSongFromLibrary(assets[0]); }}
        kinds={['other']}
        title="Choose a saved MODUS song file (.modus-song.json)"
        projectId={null}
      />
    </div>
  );
}
