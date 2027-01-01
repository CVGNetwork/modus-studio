import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Captions as CaptionsIcon, Upload, Download, Plus, Trash2, Sparkles, Languages, Flame, Film, Music, Save, FileText, X,
  CheckCircle2, Play, Pause, Info, Clock, Settings as SettingsIcon, RefreshCw, ArrowRight, Type,
  Undo2, Redo2, Search, Scissors, Merge, Gauge,
} from 'lucide-react';
import { PageHeader, Badge, Segmented, RangeField, Toggle, Spinner, InfoNote, EmptyState, AssetPicker, AssetThumb, ProgressBar, cx } from '../components/ui';
import { api, runJob, saveTextAsset, downloadText, fmtTime, formatBytes, timeAgo } from '../lib/api';
import { useAuth, useWorkspace, useToast } from '../lib/store';
import type { Asset } from '../lib/types';
import '../styles/audio.css';
import '../styles/pro-captions.css';

type Cue = { id: string; start: number; end: number; text: string; speaker?: string };
type SimpleCue = { start: number; end: number; text: string; speaker?: string };
type CapStyle = {
  font: string; fontSize: number; color: string; highlight: string; outline: number; shadow: number;
  background: boolean; bold: boolean; uppercase: boolean; position: 'top' | 'center' | 'bottom'; karaoke: boolean;
};

const FONTS = ['Arial Black', 'Arial', 'Impact', 'Verdana', 'Georgia', 'Courier New', 'Trebuchet MS'];
const uid = () => `c_${Math.random().toString(36).slice(2, 10)}`;
const round2 = (n: number) => Math.round(n * 100) / 100;
const pad2 = (n: number) => String(Math.floor(n)).padStart(2, '0');

function toSec(t: string): number {
  const s = t.trim().replace(',', '.');
  const parts = s.split(':').map((x) => Number(x));
  if (!parts.length || parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function fmtSub(sec: number, comma: boolean): string {
  const total = Math.max(0, Math.round(sec * 1000));
  const ms = total % 1000;
  const tot = Math.floor(total / 1000);
  const h = Math.floor(tot / 3600);
  const m = Math.floor((tot % 3600) / 60);
  const s = tot % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}${comma ? ',' : '.'}${String(ms).padStart(3, '0')}`;
}

function shortTime(sec: number): string {
  const total = Math.max(0, Math.round(sec * 1000));
  const ms = total % 1000;
  const tot = Math.floor(total / 1000);
  const m = Math.floor(tot / 60);
  const s = tot % 60;
  return `${m}:${pad2(s)}.${String(Math.floor(ms / 100))}`;
}

function buildSrt(cues: SimpleCue[]): string {
  return cues.map((c, i) => `${i + 1}\n${fmtSub(c.start, true)} --> ${fmtSub(c.end, true)}\n${c.speaker ? `${c.speaker}: ` : ''}${c.text.trim()}`).join('\n\n') + '\n';
}

function buildVtt(cues: SimpleCue[]): string {
  return 'WEBVTT\n\n' + cues.map((c, i) => `${i + 1}\n${fmtSub(c.start, false)} --> ${fmtSub(c.end, false)}\n${c.speaker ? `<v ${c.speaker}>` : ''}${c.text.trim()}`).join('\n\n') + '\n';
}

function parseSubs(text: string): Cue[] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = clean.split(/\n{2,}/);
  const cues: Cue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
    if (!lines.length) continue;
    if (/^WEBVTT/i.test(lines[0]) || /^NOTE\b/i.test(lines[0]) || /^STYLE\b/i.test(lines[0])) continue;
    const tIdx = lines.findIndex((l) => l.includes('-->'));
    if (tIdx < 0) continue;
    const [aRaw, bRaw] = lines[tIdx].split('-->');
    const start = toSec((aRaw || '').trim());
    const endRaw = (bRaw || '').trim().split(/\s+/)[0] || '0';
    const end = toSec(endRaw);
    const body = lines.slice(tIdx + 1).join(' ');
    let speaker: string | undefined;
    let bodyText = body;
    const vm = body.match(/^<v(?:\.[^\s>]+)?\s+([^>]+)>([\s\S]*?)(?:<\/v>)?$/i);
    if (vm) {
      speaker = vm[1].replace(/<[^>]+>/g, '').trim();
      bodyText = vm[2];
    }
    bodyText = bodyText.replace(/<[^>]+>/g, '').replace(/\{\\[^}]+\}/g, '').replace(/\s+/g, ' ').trim();
    if (!speaker) {
      const sm = bodyText.match(/^([A-Z][A-Z0-9 _.-]{1,18}):\s+(.+)$/);
      if (sm) { speaker = sm[1]; bodyText = sm[2]; }
    }
    if (bodyText) cues.push({ id: uid(), start, end: Math.max(end, start + 0.3), text: bodyText, speaker: speaker || undefined });
  }
  return cues.sort((x, y) => x.start - y.start);
}

function cleanCues(list: Cue[]): SimpleCue[] {
  return list
    .filter((c) => c.text.trim().length > 0 && c.end > c.start)
    .map((c) => ({ start: round2(Math.max(0, c.start)), end: round2(c.end), text: c.text.trim(), speaker: c.speaker?.trim() || undefined }))
    .sort((a, b) => a.start - b.start);
}

const DEFAULT_STYLE: CapStyle = {
  font: 'Arial Black', fontSize: 54, color: '#ffffff', highlight: '#ff2333', outline: 3, shadow: 2,
  background: false, bold: true, uppercase: false, position: 'bottom', karaoke: false,
};

// Pro caption looks. Each preset writes real values into the existing style state.
const STYLE_PRESETS: { id: string; label: string; hint: string; style: CapStyle }[] = [
  { id: 'clean', label: 'Clean', hint: 'Light readable text, no outline, soft shadow', style: { font: 'Arial', fontSize: 46, color: '#ffffff', highlight: '#ffd43b', outline: 0, shadow: 2, background: false, bold: false, uppercase: false, position: 'bottom', karaoke: false } },
  { id: 'youtube', label: 'YouTube', hint: 'Bold white text with a dark outline and red karaoke highlight', style: { font: 'Arial Black', fontSize: 54, color: '#ffffff', highlight: '#ff2333', outline: 3, shadow: 2, background: false, bold: true, uppercase: false, position: 'bottom', karaoke: false } },
  { id: 'tiktok', label: 'TikTok Bold', hint: 'Large centered uppercase words with karaoke fill', style: { font: 'Arial Black', fontSize: 62, color: '#ffffff', highlight: '#fe2c55', outline: 4, shadow: 3, background: false, bold: true, uppercase: true, position: 'center', karaoke: true } },
  { id: 'cinema', label: 'Cinema', hint: 'Warm serif text with a subtle shadow', style: { font: 'Georgia', fontSize: 44, color: '#fff7e6', highlight: '#ffd27a', outline: 1, shadow: 2, background: false, bold: false, uppercase: false, position: 'bottom', karaoke: false } },
  { id: 'karaoke', label: 'Karaoke Box', hint: 'Bold uppercase text in a dark box with word highlight', style: { font: 'Verdana', fontSize: 54, color: '#ffffff', highlight: '#ff2333', outline: 3, shadow: 2, background: true, bold: true, uppercase: true, position: 'bottom', karaoke: true } },
  { id: 'gaming', label: 'Gaming', hint: 'Impact uppercase text, heavy outline, cyan highlight, top placement', style: { font: 'Impact', fontSize: 60, color: '#ffffff', highlight: '#00e5ff', outline: 5, shadow: 3, background: false, bold: true, uppercase: true, position: 'top', karaoke: false } },
];

const CUSTOM_STYLES_KEY = 'modus.captions.styles.v1';
const FAST_CPS = 20;

type CustomStylePreset = { id: string; label: string; style: CapStyle };

function styleEquals(a: CapStyle, b: CapStyle): boolean {
  return (Object.keys(DEFAULT_STYLE) as (keyof CapStyle)[]).every((k) => a[k] === b[k]);
}

function cueCps(text: string, start: number, end: number): number | null {
  const chars = text.replace(/\s+/g, ' ').trim().length;
  const dur = end - start;
  if (!chars || !(dur > 0)) return null;
  return chars / dur;
}

export default function CaptionsPage() {
  const { activeProjectId } = useWorkspace();
  const { canWrite } = useAuth();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const projectId = searchParams.get('project') || activeProjectId || '';
  const assetParam = searchParams.get('asset') || searchParams.get('video') || '';
  const promptParam = searchParams.get('prompt') || '';

  const [media, setMedia] = useState<Asset | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [mediaElDur, setMediaElDur] = useState(0);
  const [videoDims, setVideoDims] = useState<{ w: number; h: number } | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [previewH, setPreviewH] = useState(400);

  const [cues, setCues] = useState<Cue[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [style, setStyle] = useState<CapStyle>({ ...DEFAULT_STYLE });
  const [customStyles, setCustomStyles] = useState<CustomStylePreset[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_STYLES_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) return [];
      return arr
        .filter((p: any) => p && typeof p.label === 'string' && p.style && typeof p.style === 'object')
        .map((p: any) => ({ id: String(p.id || uid()), label: String(p.label).slice(0, 40), style: { ...DEFAULT_STYLE, ...p.style } as CapStyle }));
    } catch { return []; }
  });
  const [presetName, setPresetName] = useState('');
  const [cueQuery, setCueQuery] = useState('');
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [shiftBy, setShiftBy] = useState('0.5');
  const [scaleBy, setScaleBy] = useState('1');
  const [scaleAnchor, setScaleAnchor] = useState<'first' | 'zero'>('first');
  const [histInfo, setHistInfo] = useState({ undo: 0, redo: 0 });

  const [subAssets, setSubAssets] = useState<Asset[]>([]);
  const [subBusy, setSubBusy] = useState('');
  const [subError, setSubError] = useState('');
  const [importError, setImportError] = useState('');

  const [transcribing, setTranscribing] = useState(false);
  const [transcribeError, setTranscribeError] = useState('');
  const [translateLang, setTranslateLang] = useState('Spanish');
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState('');

  const [burnBusy, setBurnBusy] = useState(false);
  const [burnProgress, setBurnProgress] = useState(0);
  const [burnError, setBurnError] = useState('');
  const [result, setResult] = useState<Asset | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const previewBoxRef = useRef<HTMLDivElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const cuesRef = useRef<Cue[]>([]);
  const histRef = useRef<{ undo: Cue[][]; redo: Cue[][] }>({ undo: [], redo: [] });
  const lastEditRef = useRef<{ tag: string; at: number } | null>(null);

  useEffect(() => {
    try { localStorage.setItem(CUSTOM_STYLES_KEY, JSON.stringify(customStyles)); } catch { /* storage full or blocked */ }
  }, [customStyles]);

  // Deep link: /captions?asset=<id>
  useEffect(() => {
    if (!assetParam) return;
    let cancelled = false;
    (async () => {
      try {
        const d = await api(`/api/assets/${assetParam}`);
        if (!cancelled && d.asset && ['video', 'audio'].includes(d.asset.kind)) {
          setMedia(d.asset as Asset);
          if (searchParams.get('prompt') && !cues.length) {
            setTranslateLang(searchParams.get('prompt') || 'Spanish');
          }
        }
      } catch { /* asset not available */ }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetParam]);

  const loadSubAssets = useCallback(async () => {
    try {
      const d = await api('/api/assets?kind=subtitle&limit=100');
      setSubAssets(d.assets || []);
    } catch { setSubAssets([]); }
  }, []);
  useEffect(() => { loadSubAssets(); }, [loadSubAssets]);

  // Reset playback state when the media changes.
  useEffect(() => {
    setCurrentTime(0);
    setMediaElDur(0);
    setIsPlaying(false);
    setVideoDims(null);
    setResult(null);
    setBurnError('');
    setTranscribeError('');
    setBurnProgress(0);
  }, [media?.id]);

  // Measure the preview box so the live caption preview scales with it.
  useEffect(() => {
    const el = previewBoxRef.current;
    if (!el) return;
    const update = () => setPreviewH(el.clientHeight || 400);
    update();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(update);
      ro.observe(el);
    }
    window.addEventListener('resize', update);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [media?.id]);

  const mediaDur = mediaElDur || Number(media?.meta?.duration) || 0;

  const seek = (t: number) => {
    const el = media?.kind === 'audio' ? audioRef.current : videoRef.current;
    const clamped = Math.max(0, mediaDur > 0 ? Math.min(t, mediaDur) : t);
    if (el) { try { el.currentTime = clamped; } catch { /* not seekable yet */ } }
    setCurrentTime(clamped);
  };

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) el.play().catch((e: any) => toast.error(e?.message || 'Could not play this video.'));
    else el.pause();
  };

  // Cue history and edits. Typing in one field coalesces into one undo step.
  const syncHistory = () => setHistInfo({ undo: histRef.current.undo.length, redo: histRef.current.redo.length });

  const pushHistory = (prev: Cue[], tag: string) => {
    const now = Date.now();
    const last = lastEditRef.current;
    const coalesce = Boolean(last && last.tag === tag && now - last.at < 800 && histRef.current.undo.length > 0);
    lastEditRef.current = { tag, at: now };
    if (!coalesce) histRef.current.undo = [...histRef.current.undo.slice(-59), prev];
    histRef.current.redo = [];
    syncHistory();
  };

  const applyCues = (tag: string, updater: (prev: Cue[]) => Cue[]) => {
    const prev = cuesRef.current;
    const next = updater(prev);
    if (next === prev) return;
    pushHistory(prev, tag);
    cuesRef.current = next;
    setCues(next);
  };

  const resetCues = (list: Cue[]) => {
    cuesRef.current = list;
    setCues(list);
    setSelectedId(list[0]?.id || '');
    histRef.current = { undo: [], redo: [] };
    lastEditRef.current = null;
    syncHistory();
  };

  const undo = () => {
    const h = histRef.current;
    if (!h.undo.length) return;
    const prev = h.undo[h.undo.length - 1];
    h.undo = h.undo.slice(0, -1);
    h.redo = [cuesRef.current, ...h.redo].slice(0, 60);
    cuesRef.current = prev;
    setCues(prev);
    setSelectedId((id) => (prev.some((c) => c.id === id) ? id : prev[0]?.id || ''));
    lastEditRef.current = null;
    syncHistory();
  };

  const redo = () => {
    const h = histRef.current;
    if (!h.redo.length) return;
    const next = h.redo[0];
    h.redo = h.redo.slice(1);
    h.undo = [...h.undo.slice(-59), cuesRef.current];
    cuesRef.current = next;
    setCues(next);
    setSelectedId((id) => (next.some((c) => c.id === id) ? id : next[0]?.id || ''));
    lastEditRef.current = null;
    syncHistory();
  };

  const replaceCues = (list: Cue[]) => {
    resetCues(list);
  };

  const askReplace = (count: number): boolean => {
    if (!cues.length) return true;
    return window.confirm(`Replace the current ${cues.length} cue${cues.length === 1 ? '' : 's'} with ${count} cue${count === 1 ? '' : 's'}?`);
  };

  // ---------- Cue actions ----------
  const updateCue = (id: string, patch: Partial<Cue>) => {
    const tag = `edit:${id}:${Object.keys(patch).sort().join(',')}`;
    applyCues(tag, (prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const removeCue = (id: string) => {
    const prev = cuesRef.current;
    const next = prev.filter((c) => c.id !== id);
    if (next.length === prev.length) return;
    applyCues('remove', () => next);
    if (selectedId === id) setSelectedId(next[0]?.id || '');
  };

  const addCue = () => {
    const t = round2(Math.max(0, Math.min(currentTime, mediaDur > 0 ? Math.max(0, mediaDur - 0.5) : currentTime)));
    const cue: Cue = { id: uid(), start: t, end: round2(t + 2.5), text: '' };
    applyCues('add', (prev) => [...prev, cue].sort((a, b) => a.start - b.start || a.end - b.end));
    setSelectedId(cue.id);
  };

  const sortCues = () => {
    const prev = cuesRef.current;
    const sorted = [...prev].sort((a, b) => a.start - b.start || a.end - b.end);
    if (sorted.every((c, i) => c.id === prev[i].id)) { toast.info('Cues are already in start-time order.'); return; }
    applyCues('sort', () => sorted);
    toast.success('Cues sorted by start time.');
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError('');
    setSubError('');
    try {
      const text = await file.text();
      const list = parseSubs(text);
      if (!list.length) { setImportError(`No timed cues were found in "${file.name}". Use a valid .srt or .vtt file.`); return; }
      if (!askReplace(list.length)) return;
      replaceCues(list);
      toast.success(`Imported ${list.length} cues from "${file.name}".`);
    } catch (e: any) {
      setImportError(e?.message || 'Could not read the subtitle file.');
    } finally {
      if (importRef.current) importRef.current.value = '';
    }
  };

  const loadSubAsset = async (asset: Asset) => {
    setSubError('');
    setImportError('');
    setSubBusy(asset.id);
    try {
      const res = await fetch(asset.fileUrl, { credentials: 'same-origin' });
      if (!res.ok) throw new Error(`Could not load the subtitle file (${res.status}).`);
      const text = await res.text();
      const list = parseSubs(text);
      if (!list.length) throw new Error('No timed cues were found in this subtitle file.');
      if (!askReplace(list.length)) return;
      replaceCues(list);
      toast.success(`Loaded ${list.length} cues from "${asset.name}".`);
    } catch (e: any) {
      setSubError(e?.message || 'Could not load the subtitle asset.');
    } finally {
      setSubBusy('');
    }
  };

  const validCues = useMemo(() => cleanCues(cues), [cues]);
  const invalidCount = cues.length - validCues.length;

  // Reading-speed summary across valid cues. FAST_CPS is the warning threshold.
  const reading = useMemo(() => {
    let chars = 0; let speech = 0; let fast = 0;
    for (const c of validCues) {
      const dur = c.end - c.start;
      if (!(dur > 0)) continue;
      chars += c.text.length;
      speech += dur;
      if (c.text.length / dur > FAST_CPS) fast += 1;
    }
    const startMin = validCues.length ? Math.min(...validCues.map((c) => c.start)) : 0;
    const endMax = validCues.length ? Math.max(...validCues.map((c) => c.end)) : 0;
    return { count: validCues.length, chars, speech, span: Math.max(0, endMax - startMin), avg: speech > 0 ? chars / speech : 0, fast };
  }, [validCues]);

  const indexedCues = useMemo(() => cues.map((c, i) => ({ cue: c, index: i })), [cues]);
  const cueFilter = cueQuery.trim().toLowerCase();
  const visibleCues = useMemo(() => (cueFilter ? indexedCues.filter(({ cue }) => `${cue.text} ${cue.speaker || ''}`.toLowerCase().includes(cueFilter)) : indexedCues), [indexedCues, cueFilter]);
  const matchCount = cueFilter ? visibleCues.length : 0;

  const exportSubs = (kind: 'srt' | 'vtt') => {
    const valid = cleanCues(cues);
    if (!valid.length) { toast.error('Add at least one cue with valid timing and text first.'); return; }
    const base = (media?.name || 'modus-captions').replace(/\.[^.]+$/, '');
    downloadText(`${base}.${kind}`, kind === 'srt' ? buildSrt(valid) : buildVtt(valid), kind === 'vtt' ? 'text/vtt' : 'application/x-subrip');
    toast.success(`${kind.toUpperCase()} downloaded (${valid.length} cues).`);
  };

  const saveSubs = async (kind: 'srt' | 'vtt') => {
    const valid = cleanCues(cues);
    if (!valid.length) { toast.error('Add at least one cue with valid timing and text first.'); return; }
    if (!canWrite) { toast.error('Your role cannot save assets to the library.'); return; }
    setSubBusy(kind);
    setSubError('');
    try {
      const content = kind === 'srt' ? buildSrt(valid) : buildVtt(valid);
      const base = (media?.name || 'MODUS captions').replace(/\.[^.]+$/, '');
      const { asset } = await saveTextAsset(`${base} — captions.${kind}`, content, kind === 'vtt' ? 'text/vtt' : 'application/x-subrip', {
        projectId: projectId || null, tags: ['captions', 'subtitles', kind], source: 'caption-studio', kind: 'subtitle',
      });
      toast.success(`Saved "${asset.name}" to the library.`);
      loadSubAssets();
    } catch (e: any) {
      setSubError(e?.message || 'Could not save the subtitle file.');
    } finally {
      setSubBusy('');
    }
  };

  // ---------- Transcribe / translate / burn ----------
  const transcribe = async () => {
    if (!media) { setTranscribeError('Choose a video or audio asset first.'); return; }
    if (!canWrite) { setTranscribeError('Your role cannot run transcription.'); return; }
    setTranscribeError('');
    setTranscribing(true);
    try {
      const res = await api('/api/captions/transcribe', { body: { assetId: media.id } });
      const list: Cue[] = (res.segments || [])
        .map((s: any) => {
          const start = Number(s.start) || 0;
          const end = Number(s.end) || 0;
          return { id: uid(), start, end: Math.max(end, start + 0.3), text: String(s.text || '').trim() };
        })
        .filter((c: Cue) => c.text);
      if (!list.length) throw new Error('The transcription returned no timed segments.');
      if (!askReplace(list.length)) return;
      replaceCues(list);
      toast.success(`Transcribed ${list.length} cues${res.language ? ` (${res.language})` : ''} with ${res.engine}.`);
    } catch (e: any) {
      setTranscribeError(e?.message || 'Transcription failed.');
    } finally {
      setTranscribing(false);
    }
  };

  const translate = async () => {
    const list = cues.filter((c) => c.text.trim().length > 0);
    if (!list.length) { setTranslateError('Add cues with text before translating.'); return; }
    const target = translateLang.trim();
    if (!target) { setTranslateError('Enter a target language, for example Spanish or Japanese.'); return; }
    if (!canWrite) { setTranslateError('Your role cannot run translation.'); return; }
    setTranslateError('');
    setTranslating(true);
    try {
      const payload = list.map((c) => ({ start: round2(c.start), end: round2(c.end), text: c.text.trim() }));
      const res = await api('/api/captions/translate', { body: { cues: payload, targetLanguage: target } });
      const out: any[] = Array.isArray(res.cues) ? res.cues : [];
      if (out.length !== list.length) throw new Error('The translation did not match the cue count. Try again with fewer cues.');
      const map = new Map<string, string>();
      list.forEach((c, i) => map.set(c.id, String(out[i]?.text ?? c.text)));
      applyCues('translate', (prev) => prev.map((c) => (map.has(c.id) ? { ...c, text: map.get(c.id) || c.text } : c)));
      toast.success(`Translated ${list.length} cues to ${target} with ${res.engine}.`);
    } catch (e: any) {
      setTranslateError(e?.message || 'Translation failed.');
    } finally {
      setTranslating(false);
    }
  };

  const burnDims = useMemo(() => {
    const mw = Number(media?.meta?.width) || videoDims?.w || 1280;
    const mh = Number(media?.meta?.height) || videoDims?.h || 720;
    return { width: Math.max(256, Math.round(mw / 2) * 2), height: Math.max(256, Math.round(mh / 2) * 2) };
  }, [media?.id, media?.meta?.width, media?.meta?.height, videoDims]);

  const burn = async () => {
    if (!media || media.kind !== 'video') { setBurnError('Burn-in needs a video asset. For audio, export SRT or VTT instead.'); return; }
    if (!canWrite) { setBurnError('Your role cannot run render jobs.'); return; }
    const valid = cleanCues(cues).map((c) => ({ start: c.start, end: c.end, text: c.text, ...(c.speaker ? { speaker: c.speaker } : {}) }));
    if (!valid.length) { setBurnError('Add at least one cue with valid timing and text before burning captions.'); return; }
    if (burnBusy) return;
    setBurnError('');
    setBurnProgress(0);
    setBurnBusy(true);
    try {
      const job = await runJob('caption_burn', {
        videoAssetId: media.id, cues: valid, width: burnDims.width, height: burnDims.height, projectId: projectId || undefined,
        style: {
          font: style.font, fontSize: style.fontSize, color: style.color, highlight: style.highlight, outline: style.outline, shadow: style.shadow,
          background: style.background, bold: style.bold, position: style.position, karaoke: style.karaoke, uppercase: style.uppercase,
        },
      }, (j) => setBurnProgress(Number(j?.progress) || 0));
      const asset = job.output?.asset as Asset | undefined;
      if (!asset) throw new Error('The burn-in job finished without an output asset.');
      setResult(asset);
      setBurnProgress(100);
      toast.success('Captions burned in with FFmpeg libass — saved to the library.');
    } catch (e: any) {
      setBurnError(e?.message || 'Caption burn-in failed.');
    } finally {
      setBurnBusy(false);
    }
  };

  // ---------- Pro style presets ----------
  const applyStylePreset = (label: string, next: CapStyle) => {
    setStyle({ ...next });
    toast.success(`Applied the ${label} style preset.`);
  };

  const saveStylePreset = () => {
    const label = presetName.trim();
    if (!label) { toast.error('Enter a name for the style preset first.'); return; }
    const item: CustomStylePreset = {
      id: `cs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      label: label.slice(0, 40),
      style: { ...style },
    };
    setCustomStyles((prev) => [...prev.filter((p) => p.label.toLowerCase() !== item.label.toLowerCase()), item]);
    setPresetName('');
    toast.success(`Saved style preset “${item.label}” for this browser.`);
  };

  const deleteStylePreset = (id: string) => {
    const target = customStyles.find((p) => p.id === id);
    if (!target) return;
    setCustomStyles((prev) => prev.filter((p) => p.id !== id));
    toast.info(`Deleted style preset “${target.label}”.`);
  };

  // ---------- Pro timing and text tools ----------
  const selectedCueNow = (): Cue | null => cuesRef.current.find((c) => c.id === selectedId) || cuesRef.current[0] || null;

  const shiftAllCues = () => {
    if (!cuesRef.current.length) { toast.error('Add cues first.'); return; }
    const offset = Number(shiftBy);
    if (!Number.isFinite(offset) || offset < 0) { toast.error('Shift must be 0 or more seconds.'); return; }
    if (offset === 0) { toast.info('Enter a shift greater than 0 seconds.'); return; }
    applyCues('shift', (prev) => prev.map((c) => ({ ...c, start: round2(c.start + offset), end: round2(c.end + offset) })));
    toast.success(`Shifted all cues later by ${offset.toFixed(2)} s.`);
  };

  const scaleAllCues = () => {
    if (!cuesRef.current.length) { toast.error('Add cues first.'); return; }
    const factor = Number(scaleBy);
    if (!Number.isFinite(factor) || factor < 0.1 || factor > 10) { toast.error('Scale factor must be between 0.1 and 10.'); return; }
    if (Math.abs(factor - 1) < 0.0001) { toast.info('Scale factor is 1 — timing does not change.'); return; }
    applyCues('scale', (prev) => {
      const anchor = scaleAnchor === 'first' ? Math.min(...prev.map((c) => c.start)) : 0;
      return prev.map((c) => {
        const start = round2(Math.max(0, anchor + (c.start - anchor) * factor));
        const end = round2(Math.max(start + 0.05, anchor + (c.end - anchor) * factor));
        return { ...c, start, end };
      });
    });
    toast.success(`Scaled all cue timing by ${factor.toFixed(2)}× (${scaleAnchor === 'first' ? 'from the first cue' : 'from 0:00'}).`);
  };

  const replaceAllCues = () => {
    if (!cuesRef.current.length) { toast.error('Add cues first.'); return; }
    if (!findText) { toast.error('Enter the text to find.'); return; }
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let pattern: RegExp;
    try { pattern = new RegExp(escaped, matchCase ? 'g' : 'gi'); } catch { toast.error('The search text is not valid.'); return; }
    let changed = 0;
    applyCues('replace', (prev) => prev.map((c) => {
      const nextText = c.text.replace(pattern, () => replaceText);
      if (nextText === c.text) return c;
      changed += 1;
      return { ...c, text: nextText };
    }));
    if (!changed) toast.info('No cue text matches that search.');
    else toast.success(`Replaced text in ${changed} cue${changed === 1 ? '' : 's'}.`);
  };

  const splitSelectedAtPlayhead = () => {
    const cue = selectedCueNow();
    if (!cue) { toast.error('Select a cue first.'); return; }
    const t = round2(currentTime);
    if (t <= cue.start + 0.05 || t >= cue.end - 0.05) {
      toast.error(`Move the playhead inside the selected cue first (${fmtTime(cue.start)}–${fmtTime(cue.end)}).`);
      return;
    }
    const words = cue.text.trim().split(/\s+/).filter(Boolean);
    const fraction = (t - cue.start) / Math.max(0.01, cue.end - cue.start);
    let cut = Math.round(words.length * fraction);
    if (words.length >= 2) cut = Math.max(1, Math.min(words.length - 1, cut));
    else cut = words.length;
    const second: Cue = { id: uid(), start: t, end: cue.end, text: words.slice(cut).join(' '), speaker: cue.speaker };
    applyCues('split', (prev) => {
      const idx = prev.findIndex((c) => c.id === cue.id);
      if (idx < 0) return prev;
      const copy = [...prev];
      copy.splice(idx, 1, { ...cue, end: t, text: words.slice(0, cut).join(' ') }, second);
      return copy;
    });
    setSelectedId(second.id);
    toast.success(`Split cue at ${fmtTime(t)}. Edit both parts if needed.`);
  };

  const mergeSelectedWithNext = () => {
    const cue = selectedCueNow();
    if (!cue) { toast.error('Select a cue first.'); return; }
    const sorted = [...cuesRef.current].sort((a, b) => a.start - b.start || a.end - b.end);
    const idx = sorted.findIndex((c) => c.id === cue.id);
    if (idx < 0 || idx >= sorted.length - 1) { toast.error('There is no next cue to merge with.'); return; }
    const a = sorted[idx];
    const b = sorted[idx + 1];
    const merged: Cue = {
      id: a.id, start: a.start, end: Math.max(a.end, b.end), speaker: a.speaker || b.speaker,
      text: [a.text.trim(), b.text.trim()].filter(Boolean).join(' '),
    };
    applyCues('merge', (prev) => prev.filter((c) => c.id !== b.id).map((c) => (c.id === a.id ? merged : c)).sort((x, y) => x.start - y.start || x.end - y.end));
    setSelectedId(a.id);
    toast.success('Merged the selected cue with the next cue.');
  };

  const setCueStartAtPlayhead = () => {
    const cue = selectedCueNow();
    if (!cue) { toast.error('Select a cue first.'); return; }
    const t = round2(Math.max(0, currentTime));
    if (t >= cue.end - 0.05) { toast.error('The playhead must be before the cue end.'); return; }
    if (round2(cue.start) === t) { toast.info('The selected cue already starts at the playhead.'); return; }
    applyCues('start-at', (prev) => prev.map((c) => (c.id === cue.id ? { ...c, start: t } : c)));
    toast.success(`Cue start set to ${fmtTime(t)}.`);
  };

  const setCueEndAtPlayhead = () => {
    const cue = selectedCueNow();
    if (!cue) { toast.error('Select a cue first.'); return; }
    const t = round2(Math.max(0, currentTime));
    if (t <= cue.start + 0.05) { toast.error('The playhead must be after the cue start.'); return; }
    if (round2(cue.end) === t) { toast.info('The selected cue already ends at the playhead.'); return; }
    applyCues('end-at', (prev) => prev.map((c) => (c.id === cue.id ? { ...c, end: t } : c)));
    toast.success(`Cue end set to ${fmtTime(t)}.`);
  };

  const jumpToCue = (cue: Cue) => {
    setSelectedId(cue.id);
    seek(cue.start);
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-cue-id="${cue.id}"]`);
      if (el && typeof (el as HTMLElement).scrollIntoView === 'function') (el as HTMLElement).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  };

  const jumpToMatch = () => {
    const q = cueQuery.trim().toLowerCase();
    if (!q) { toast.info('Type text or a speaker name in the cue search first.'); return; }
    const hit = cues.find((c) => `${c.text} ${c.speaker || ''}`.toLowerCase().includes(q));
    if (!hit) { toast.info('No cue matches the search.'); return; }
    jumpToCue(hit);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (key === 'y' || (key === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- Preview ----------
  const activeCue = useMemo(() => cues.find((c) => currentTime >= c.start && currentTime < c.end) || null, [cues, currentTime]);
  const selectedCue = cues.find((c) => c.id === selectedId) || cues[0] || null;
  const previewCue = activeCue || (!isPlaying ? selectedCue : null);

  const scale = Math.max(0.25, previewH / 720);
  const overlayStyle: CSSProperties = {
    fontFamily: `"${style.font}", Arial, sans-serif`,
    fontSize: Math.max(9, style.fontSize * scale),
    fontWeight: style.bold ? 900 : 500,
    color: style.color,
    textTransform: style.uppercase ? 'uppercase' : 'none',
    WebkitTextStrokeWidth: Math.max(0, style.outline * scale),
    WebkitTextStrokeColor: '#000000',
    paintOrder: 'stroke fill',
    textShadow: style.shadow > 0 ? `0 ${Math.max(1, Math.round(2.2 * style.shadow * scale))}px ${Math.max(2, Math.round(3.4 * style.shadow * scale))}px rgba(0,0,0,0.88)` : 'none',
    background: style.background ? 'rgba(0,0,0,0.78)' : 'transparent',
    padding: style.background ? `${Math.round(6 * scale)}px ${Math.round(14 * scale)}px` : '0',
    borderRadius: style.background ? Math.round(8 * scale) : '0',
    lineHeight: 1.2,
    textAlign: 'center',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    maxWidth: '94%',
  };

  const captionWords = (cue: Cue) => {
    const words = cue.text.split(/\s+/).filter(Boolean);
    if (!style.karaoke) return cue.text;
    const progress = activeCue && activeCue.id === cue.id ? Math.max(0, Math.min(1, (currentTime - cue.start) / Math.max(0.1, cue.end - cue.start))) : 0.6;
    const upto = Math.min(words.length - 1, Math.floor(progress * words.length));
    return words.map((w, i) => (
      <span key={i} style={i <= upto ? { color: style.highlight } : undefined}>{w}{i < words.length - 1 ? ' ' : ''}</span>
    ));
  };

  return (
    <div className="page cp-page">
      <PageHeader
        eyebrow="CAPTION STUDIO · CVG NETWORK STUDIOS"
        title="Caption Studio"
        icon={<CaptionsIcon size={20} />}
        subtitle="Write, transcribe, style, translate and burn in captions. Preview karaoke and gaming caption styles live, export SRT and VTT, and render captioned MP4 files locally with FFmpeg."
        actions={
          <>
            <input ref={importRef} type="file" accept=".srt,.vtt,text/vtt,text/plain" hidden onChange={(e) => importFile(e.target.files?.[0])} />
            <button type="button" className="btn btn-sm" onClick={() => importRef.current?.click()}><Upload size={14} />Import SRT / VTT</button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setPickerOpen(true)}><Film size={14} />{media ? 'Change media' : 'Choose media'}</button>
          </>
        }
      />

      <div className="cp-top">
        {/* Left column: source + style */}
        <div className="col gap-14 cp-left">
          <section className="studio-panel">
            <div className="studio-panel-title"><span className="row gap-6"><Film size={15} className="accent" />Source media</span>{media && <Badge tone="green">{media.kind === 'video' ? 'VIDEO' : 'AUDIO'}</Badge>}</div>
            {media ? (
              <>
                <div className="cp-source-card">
                  <AssetThumb asset={media} className="cp-source-thumb" showKind />
                  <div className="grow">
                    <div className="ae-source-name truncate" title={media.name}>{media.name}</div>
                    <div className="mono-small">
                      {mediaDur > 0 ? `${fmtTime(mediaDur)} · ` : ''}{burnDims.width}×{burnDims.height} · {formatBytes(media.size)}
                    </div>
                  </div>
                </div>
                <div className="row gap-6 wrap">
                  <button type="button" className="btn btn-sm" onClick={() => setPickerOpen(true)}><RefreshCw size={13} />Replace media</button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setMedia(null)}><X size={13} />Close</button>
                </div>
                {promptParam && <p className="field-hint">Tip: the “{promptParam}” request came from Creative Core. Set the target language below, then press Translate.</p>}
              </>
            ) : (
              <EmptyState icon={<CaptionsIcon size={22} />} title="No media chosen" text="Pick a video or audio asset from your library. Captions can also be written and exported without media." action={<button type="button" className="btn btn-primary" onClick={() => setPickerOpen(true)}><Film size={15} />Choose media</button>} />
            )}

            <div className="divider" />
            <div className="cp-sub-head"><span className="label">Subtitle files in library</span><span className="mono-small">{subAssets.length}</span></div>
            {subAssets.length === 0 ? (
              <p className="field-hint">No subtitle assets yet. Saved SRT/VTT files and exports appear here for reuse.</p>
            ) : (
              <div className="cp-subs-list">
                {subAssets.map((a) => (
                  <div className="cp-sub-item" key={a.id}>
                    <span className="row gap-6 grow" style={{ minWidth: 0 }}>
                      <FileText size={14} className="accent" />
                      <span className="truncate" title={a.name}>{a.name}</span>
                    </span>
                    <span className="row gap-4">
                      <button type="button" className="btn btn-sm" onClick={() => loadSubAsset(a)} disabled={subBusy === a.id}>{subBusy === a.id ? <Spinner size={12} /> : 'Load'}</button>
                      <a className="btn btn-sm btn-icon btn-ghost" href={`/api/assets/${a.id}/download`} title={`Download ${a.name}`} aria-label={`Download ${a.name}`}><Download size={13} /></a>
                    </span>
                  </div>
                ))}
              </div>
            )}
            {subError && <div className="inline-error"><Info size={14} /><span>{subError}</span></div>}
            <p className="field-hint">Loading a subtitle asset replaces the current cue list. Use Import SRT / VTT above for files on this computer.</p>
          </section>

          <section className="studio-panel">
            <div className="studio-panel-title"><span className="row gap-6"><Type size={15} className="accent" />Caption style</span><button type="button" className="btn btn-sm btn-ghost" onClick={() => setStyle({ ...DEFAULT_STYLE })}>Reset</button></div>
            <div className="label" style={{ marginBottom: 6 }}>Style presets</div>
            <div className="cp-preset-row">
              {STYLE_PRESETS.map((p) => (
                <button key={p.id} type="button" className={cx('cp-preset-btn', styleEquals(style, p.style) && 'active')} onClick={() => applyStylePreset(p.label, p.style)} title={p.hint}>{p.label}</button>
              ))}
              {customStyles.map((p) => (
                <span key={p.id} className="cp-preset-custom">
                  <button type="button" className={cx('cp-preset-btn', styleEquals(style, p.style) && 'active')} onClick={() => applyStylePreset(p.label, p.style)} title={`Custom style saved in this browser`}>{p.label}</button>
                  <button type="button" className="btn btn-sm btn-icon btn-ghost" onClick={() => deleteStylePreset(p.id)} title={`Delete style preset “${p.label}”`} aria-label={`Delete style preset ${p.label}`}><X size={12} /></button>
                </span>
              ))}
            </div>
            <div className="cp-style-actions">
              <input
                className="input input-sm cp-style-preset-name"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveStylePreset(); } }}
                placeholder="Save current style as…"
                maxLength={40}
                aria-label="Custom style preset name"
              />
              <button type="button" className="btn btn-sm" onClick={saveStylePreset}><Save size={13} />Save style</button>
              <span className="cp-pro-hint">Style presets stay in this browser.</span>
            </div>
            <div className="form-grid">
              <label className="field">
                <span className="label">Font</span>
                <select className="select" value={style.font} onChange={(e) => setStyle((s) => ({ ...s, font: e.target.value }))}>
                  {FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </label>
              <div className="cp-color-field">
                <label className="field grow">
                  <span className="label">Text color</span>
                  <input type="color" value={style.color} onChange={(e) => setStyle((s) => ({ ...s, color: e.target.value }))} aria-label="Caption text color" />
                </label>
                <label className="field grow">
                  <span className="label">Karaoke / speaker</span>
                  <input type="color" value={style.highlight} onChange={(e) => setStyle((s) => ({ ...s, highlight: e.target.value }))} aria-label="Caption highlight color" />
                </label>
              </div>
            </div>
            <RangeField label="Font size" value={style.fontSize} min={24} max={110} step={1} suffix=" px" onChange={(v) => setStyle((s) => ({ ...s, fontSize: v }))} />
            <div className="form-grid">
              <RangeField label="Outline" value={style.outline} min={0} max={8} step={0.5} suffix=" px" onChange={(v) => setStyle((s) => ({ ...s, outline: v }))} />
              <RangeField label="Shadow" value={style.shadow} min={0} max={8} step={0.5} suffix=" px" onChange={(v) => setStyle((s) => ({ ...s, shadow: v }))} />
            </div>
            <div className="field">
              <span className="label">Position</span>
              <Segmented value={style.position} onChange={(v) => setStyle((s) => ({ ...s, position: v }))} options={[{ value: 'top', label: 'Top' }, { value: 'center', label: 'Center' }, { value: 'bottom', label: 'Bottom' }]} />
            </div>
            <div className="cp-toggle-grid">
              <Toggle checked={style.bold} onChange={(v) => setStyle((s) => ({ ...s, bold: v }))} label="Bold" />
              <Toggle checked={style.uppercase} onChange={(v) => setStyle((s) => ({ ...s, uppercase: v }))} label="UPPERCASE" />
              <Toggle checked={style.background} onChange={(v) => setStyle((s) => ({ ...s, background: v }))} label="Background box" />
              <Toggle checked={style.karaoke} onChange={(v) => setStyle((s) => ({ ...s, karaoke: v }))} label="Karaoke highlight" hint="Fills words in the highlight color as the cue plays." />
            </div>
            <InfoNote tone="neutral" icon={<Info size={15} />}>
              The box preview matches the burn-in layout. Burn-in scales the font size relative to your video height, and uses FFmpeg libass with the selected font (the font must be installed on this computer).
            </InfoNote>
          </section>
        </div>

        {/* Right column: preview + actions + result */}
        <div className="col gap-14 cp-right">
          <section className="studio-panel">
            <div className="studio-panel-title">
              <span className="row gap-6"><Play size={15} className="accent" />Preview</span>
              <div className="row gap-6">
                {previewCue && !activeCue && <Badge tone="amber">STYLE PREVIEW</Badge>}
                {invalidCount > 0 && <Badge tone="amber">{invalidCount} CUE{invalidCount === 1 ? '' : 'S'} NEED FIXING</Badge>}
                <Badge tone="green">BURN {burnDims.width}×{burnDims.height}</Badge>
              </div>
            </div>

            {media ? (
              <>
                <div className="cp-preview-box" ref={previewBoxRef}>
                  {media.kind === 'video' ? (
                    <video
                      key={media.id}
                      ref={videoRef}
                      src={media.fileUrl}
                      className="cp-video"
                      playsInline
                      onClick={togglePlay}
                      onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                      onLoadedMetadata={(e) => {
                        setMediaElDur(e.currentTarget.duration || 0);
                        if (e.currentTarget.videoWidth) setVideoDims({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight });
                      }}
                      onPlay={() => setIsPlaying(true)}
                      onPause={() => setIsPlaying(false)}
                      onEnded={() => setIsPlaying(false)}
                    />
                  ) : (
                    <div className="cp-audio-stage">
                      <div className="cp-audio-art"><Music size={34} /></div>
                      <div className="cp-audio-name truncate" title={media.name}>{media.name}</div>
                      <div className="mono-small">Audio asset — caption preview uses the current playback position</div>
                    </div>
                  )}
                  <div className="cp-overlay" data-pos={style.position}>
                    {previewCue && (
                      <div className={cx('cp-caption', activeCue ? '' : 'is-preview')} style={overlayStyle}>
                        {previewCue.speaker && (
                          <div className="cp-caption-speaker" style={{ color: style.highlight, fontSize: '0.52em' }}>{previewCue.speaker}</div>
                        )}
                        <div>{captionWords(previewCue)}</div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="cp-transport">
                  {media.kind === 'video' ? (
                    <>
                      <button type="button" className="btn btn-sm btn-primary" onClick={togglePlay}>{isPlaying ? <Pause size={14} /> : <Play size={14} />}{isPlaying ? 'Pause' : 'Play'}</button>
                      <input
                        className="range cp-seek"
                        type="range"
                        min={0}
                        max={Math.max(0.1, mediaDur)}
                        step={0.01}
                        value={Math.min(currentTime, Math.max(0.1, mediaDur))}
                        onChange={(e) => seek(Number(e.target.value))}
                        aria-label="Seek video"
                      />
                      <span className="mono-small cp-time">{fmtTime(currentTime)} / {fmtTime(mediaDur)}</span>
                      <button type="button" className="btn btn-sm" onClick={() => seek(previewCue ? previewCue.start : 0)} title="Jump to the previewed cue start"><Clock size={14} />Cue start</button>
                    </>
                  ) : (
                    <>
                      <audio
                        key={media.id}
                        ref={audioRef}
                        src={media.fileUrl}
                        controls
                        className="ae-audio grow"
                        data-np-title={media.name}
                        data-np-source="Caption Studio"
                        data-np-kind="Source audio"
                        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                        onLoadedMetadata={(e) => setMediaElDur(e.currentTarget.duration || 0)}
                        onSeeked={(e) => setCurrentTime(e.currentTarget.currentTime)}
                        onPlay={() => setIsPlaying(true)}
                        onPause={() => setIsPlaying(false)}
                        onEnded={() => setIsPlaying(false)}
                      />
                      <button type="button" className="btn btn-sm" onClick={() => seek(previewCue ? previewCue.start : 0)} title="Jump to the previewed cue start"><Clock size={14} />Cue start</button>
                    </>
                  )}
                </div>
              </>
            ) : (
              <EmptyState
                icon={<CaptionsIcon size={22} />}
                title="Choose media to start"
                text="Pick a video or audio asset to preview captions in place, transcribe it with a local Whisper endpoint, or burn captions into a new MP4."
                action={<button type="button" className="btn btn-primary" onClick={() => setPickerOpen(true)}><Film size={15} />Choose media</button>}
              />
            )}
          </section>

          <section className="studio-panel">
            <div className="studio-panel-title"><span className="row gap-6"><Sparkles size={15} className="accent" />Caption tools</span><Badge>{cues.length} CUE{cues.length === 1 ? '' : 'S'}</Badge></div>
            <div className="cp-transcribe-row">
              <button type="button" className="btn" onClick={transcribe} disabled={transcribing || !media || !canWrite} title={!media ? 'Choose media first' : !canWrite ? 'Your role cannot run transcription' : 'Transcribe with your configured Whisper endpoint'}>
                {transcribing ? <Spinner size={15} /> : <Sparkles size={15} />}{transcribing ? 'Transcribing…' : 'Auto transcribe (Whisper)'}
              </button>
              <Link to="/settings" className="btn btn-sm btn-ghost"><SettingsIcon size={13} />Whisper and LLM settings</Link>
            </div>
            <p className="field-hint">Transcription sends the audio only to the Whisper-compatible endpoint you configure in Settings (for example a local faster-whisper-server). No endpoint is called until you press the button.</p>
            {transcribeError && (
              <div className="inline-error">
                <Info size={14} />
                <span>{transcribeError} <Link to="/settings" className="accent bold">Open Settings</Link> to add a Whisper URL, or import an SRT/VTT file and edit it here.</span>
              </div>
            )}

            <div className="divider" />

            <div className="cp-transcribe-row">
              <button type="button" className="btn btn-primary" onClick={burn} disabled={burnBusy || !media || media.kind !== 'video' || !cues.length || !canWrite} title={!media || media.kind !== 'video' ? 'Burn-in needs a video asset' : !cues.length ? 'Add cues first' : !canWrite ? 'Your role cannot run render jobs' : 'Burn captions into a new MP4 with FFmpeg libass'}>
                {burnBusy ? <Spinner size={15} /> : <Flame size={15} />}{burnBusy ? 'Burning captions…' : 'Burn captions into MP4'}
              </button>
              <span className="mono-small">{media?.kind === 'video' ? `Uses ${validCues.length} valid cue${validCues.length === 1 ? '' : 's'} · ${burnDims.width}×${burnDims.height} · MP4 (H.264 + AAC)` : 'Select a video asset to enable burn-in'}</span>
            </div>
            {burnBusy && (
              <div className="ae-job">
                <div className="row between gap-8"><span className="mono-small">FFmpeg is rendering the captioned video on this computer…</span><span className="mono-small">{Math.round(burnProgress)}%</span></div>
                <ProgressBar value={burnProgress} />
              </div>
            )}
            {burnError && <div className="inline-error"><Info size={14} /><span>{burnError}</span></div>}
            {media?.kind === 'audio' && <p className="field-hint">Audio assets cannot show burned-in text. Export the cues as SRT or VTT below, or load the audio in Video Studio Pro to pair captions with visuals.</p>}
          </section>

          {result && (
            <section className="studio-panel cp-result">
              <div className="studio-panel-title"><span className="row gap-6"><CheckCircle2 size={15} className="accent" />Captioned video ready</span><Badge tone="green" dot>SAVED TO LIBRARY</Badge></div>
              <video key={result.id} src={result.fileUrl} controls className="video-frame" />
              <div className="ae-source-card">
                <div className="ae-source-icon"><Film size={18} /></div>
                <div className="grow">
                  <div className="ae-source-name truncate" title={result.name}>{result.name}</div>
                  <div className="mono-small">{result.meta?.width || burnDims.width}×{result.meta?.height || burnDims.height} · {result.meta?.cueCount ?? validCues.length} cues · {formatBytes(result.size)} · {timeAgo(result.created_at)}</div>
                </div>
              </div>
              <div className="ae-result-actions">
                <a className="btn btn-sm btn-primary" href={`/api/assets/${result.id}/download`}><Download size={14} />Download MP4</a>
                <Link to="/video-pro" className="btn btn-sm"><ArrowRight size={14} />Open Video Studio Pro</Link>
                <Link to={`/renders`} className="btn btn-sm btn-ghost">Render Center</Link>
              </div>
              <p className="field-hint">The captioned MP4 is saved as a new asset. Check it in the library, download it, or open Video Studio Pro to add music, titles or more scenes.</p>
            </section>
          )}
        </div>
      </div>

      {/* Cue editor */}
      <section className="studio-panel cp-cue-card">
        <div className="cp-cue-toolbar">
          <div className="row gap-8 wrap">
            <div className="studio-panel-title"><span className="row gap-6"><FileText size={15} className="accent" />Cue editor</span></div>
            <Badge>{validCues.length} VALID{invalidCount > 0 ? ` · ${invalidCount} TO FIX` : ''}</Badge>
          </div>
          <div className="row gap-6 wrap">
            <button type="button" className="btn btn-sm btn-soft" onClick={addCue}><Plus size={14} />Add cue at {fmtTime(currentTime)}</button>
            <button type="button" className="btn btn-sm" onClick={sortCues} disabled={cues.length < 2}><Clock size={14} />Sort by start</button>
            <button type="button" className="btn btn-sm" onClick={() => importRef.current?.click()}><Upload size={14} />Import</button>
            <button type="button" className="btn btn-sm" onClick={() => exportSubs('srt')}><Download size={14} />Export SRT</button>
            <button type="button" className="btn btn-sm" onClick={() => exportSubs('vtt')}><Download size={14} />Export VTT</button>
            <button type="button" className="btn btn-sm" onClick={() => saveSubs('srt')} disabled={subBusy === 'srt' || !canWrite}>{subBusy === 'srt' ? <Spinner size={13} /> : <Save size={14} />}Save SRT</button>
            <button type="button" className="btn btn-sm" onClick={() => saveSubs('vtt')} disabled={subBusy === 'vtt' || !canWrite}>{subBusy === 'vtt' ? <Spinner size={13} /> : <Save size={14} />}Save VTT</button>
          </div>
        </div>

        <div className="cp-tools-row">
          <div className="cp-translate-group">
            <label className="field">
              <span className="label">Translate cues to</span>
              <input className="input input-sm" value={translateLang} onChange={(e) => setTranslateLang(e.target.value)} placeholder="Spanish, Japanese, French…" style={{ width: 190 }} />
            </label>
            <button type="button" className="btn btn-sm btn-primary" onClick={translate} disabled={translating || !cues.length || !canWrite} title="Translate cue text with your configured local LLM endpoint">
              {translating ? <Spinner size={13} /> : <Languages size={14} />}{translating ? 'Translating…' : 'Translate'}
            </button>
          </div>
          <span className="mono-small">Translation needs a local LLM endpoint in Settings (Ollama, llama.cpp or another OpenAI-compatible server). Timing is kept; only text changes.</span>
        </div>
        <div className="cp-pro-grid">
          <div className="cp-pro-block">
            <div className="cp-pro-title"><Clock size={13} />Timing tools</div>
            <div className="cp-pro-row">
              <label className="cp-pro-field">
                <span className="label">Shift all (s)</span>
                <input className="input input-sm" type="number" min={0} step={0.05} value={shiftBy} onChange={(e) => setShiftBy(e.target.value)} style={{ width: 92 }} aria-label="Shift all cues later by seconds" />
              </label>
              <button type="button" className="btn btn-sm" onClick={shiftAllCues} disabled={!cues.length} title="Move every cue later by this many seconds"><ArrowRight size={13} />Shift later</button>
              <label className="cp-pro-field">
                <span className="label">Scale timing</span>
                <input className="input input-sm" type="number" min={0.1} max={10} step={0.05} value={scaleBy} onChange={(e) => setScaleBy(e.target.value)} style={{ width: 88 }} aria-label="Scale cue timing factor" />
              </label>
              <label className="cp-pro-field">
                <span className="label">Anchor</span>
                <select className="select input-sm" value={scaleAnchor} onChange={(e) => setScaleAnchor(e.target.value as 'first' | 'zero')} style={{ width: 116 }} aria-label="Scale timing anchor">
                  <option value="first">First cue</option>
                  <option value="zero">0:00</option>
                </select>
              </label>
              <button type="button" className="btn btn-sm" onClick={scaleAllCues} disabled={!cues.length} title="Multiply all cue start and end times by this factor"><Gauge size={13} />Scale timing</button>
            </div>
            <div className="cp-pro-row">
              <button type="button" className="btn btn-sm" onClick={splitSelectedAtPlayhead} disabled={!cues.length} title="Split the selected cue at the current preview or playhead time"><Scissors size={13} />Split at playhead</button>
              <button type="button" className="btn btn-sm" onClick={mergeSelectedWithNext} disabled={cues.length < 2} title="Join the selected cue with the next cue by start time"><Merge size={13} />Merge with next</button>
              <button type="button" className="btn btn-sm" onClick={setCueStartAtPlayhead} disabled={!cues.length} title="Set the selected cue start to the playhead"><Clock size={13} />Start = playhead</button>
              <button type="button" className="btn btn-sm" onClick={setCueEndAtPlayhead} disabled={!cues.length} title="Set the selected cue end to the playhead"><Clock size={13} />End = playhead</button>
            </div>
            <div className="cp-pro-hint">Playhead: {fmtTime(currentTime)}. Split, merge and playhead buttons use the selected cue. Shift must be 0 or more; scale factor must be 0.1 to 10.</div>
          </div>
          <div className="cp-pro-block">
            <div className="cp-pro-title"><Search size={13} />Find and replace</div>
            <div className="cp-pro-row">
              <label className="cp-pro-field grow">
                <span className="label">Find</span>
                <input className="input input-sm" value={findText} onChange={(e) => setFindText(e.target.value)} placeholder="Text to find…" />
              </label>
              <label className="cp-pro-field grow">
                <span className="label">Replace with</span>
                <input className="input input-sm" value={replaceText} onChange={(e) => setReplaceText(e.target.value)} placeholder="New text (empty removes)" />
              </label>
              <button type="button" className="btn btn-sm" onClick={replaceAllCues} disabled={!cues.length || !findText} title="Replace matching text in every cue"><RefreshCw size={13} />Replace all</button>
            </div>
            <Toggle checked={matchCase} onChange={setMatchCase} label="Match case" />
            <div className="cp-pro-hint">Replace changes cue text only. Timing, speakers and karaoke word timing stay as they are. Use Ctrl+Z to undo.</div>
          </div>
        </div>

        <div className="cp-reading-bar">
          <Gauge size={14} className="accent" />
          <span><strong>Reading speed:</strong> {reading.count} valid cue{reading.count === 1 ? '' : 's'} · timeline {fmtTime(reading.span)} · speech {fmtTime(reading.speech)} · average <strong>{reading.avg.toFixed(1)} CPS</strong></span>
          {reading.fast > 0
            ? <Badge tone="amber">{reading.fast} fast cue{reading.fast === 1 ? '' : 's'} over {FAST_CPS} CPS</Badge>
            : reading.count > 0 ? <Badge tone="green">All cues at or under {FAST_CPS} CPS</Badge> : null}
          {cues.length > 0 && <span className="cp-pro-hint">Fast cues are marked in the list. Shorten the text or extend the time to slow them down.</span>}
        </div>

        <div className="cp-search-row">
          <Search size={14} style={{ color: 'var(--muted)' }} />
          <input className="input input-sm cp-search-input" value={cueQuery} onChange={(e) => setCueQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); jumpToMatch(); } }} placeholder="Search cues by text or speaker…" aria-label="Search cues" />
          {cueQuery && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setCueQuery('')}><X size={13} />Clear</button>}
          <button type="button" className="btn btn-sm" onClick={jumpToMatch} disabled={!cueQuery.trim() || matchCount === 0} title="Jump the playhead to the first matching cue"><Play size={13} />Jump to match</button>
          <span className="cp-match-count">{cueFilter ? `${matchCount} of ${cues.length} cue${cues.length === 1 ? '' : 's'}` : `${cues.length} cue${cues.length === 1 ? '' : 's'}`}</span>
          <span className="row gap-6" style={{ marginLeft: 'auto' }}>
            <button type="button" className="btn btn-sm" onClick={undo} disabled={!histInfo.undo} title={`Undo cue edit (Ctrl+Z) · ${histInfo.undo} step${histInfo.undo === 1 ? '' : 's'}`}><Undo2 size={13} />Undo</button>
            <button type="button" className="btn btn-sm" onClick={redo} disabled={!histInfo.redo} title={`Redo cue edit (Ctrl+Y or Ctrl+Shift+Z) · ${histInfo.redo} step${histInfo.redo === 1 ? '' : 's'}`}><Redo2 size={13} />Redo</button>
          </span>
        </div>

        {translateError && (
          <div className="inline-error">
            <Info size={14} />
            <span>{translateError} <Link to="/settings" className="accent bold">Open Settings</Link> to configure a local LLM endpoint.</span>
          </div>
        )}
        {importError && <div className="inline-error"><Info size={14} /><span>{importError}</span></div>}

        {cues.length === 0 ? (
          <EmptyState
            icon={<CaptionsIcon size={22} />}
            title="No cues yet"
            text="Add a cue at the playhead, import an SRT or VTT file, load a subtitle asset from the library, or run Auto transcribe with a Whisper endpoint."
            action={
              <div className="row gap-8 wrap center">
                <button type="button" className="btn btn-primary" onClick={addCue}><Plus size={15} />Add first cue</button>
                <button type="button" className="btn" onClick={() => importRef.current?.click()}><Upload size={15} />Import SRT / VTT</button>
              </div>
            }
          />
        ) : (
          <>
            {visibleCues.length === 0 && (
              <div className="cp-pro-hint" style={{ padding: '8px 2px' }}>No cues match “{cueQuery.trim()}”. Clear the search to see all cues.</div>
            )}
            <div className="cp-cue-list">
            {visibleCues.map(({ cue: c, index: i }) => {
              const invalid = !c.text.trim() || c.end <= c.start;
              const active = activeCue?.id === c.id;
              const cps = cueCps(c.text, c.start, c.end);
              const fast = cps !== null && cps > FAST_CPS;
              return (
                <div
                  key={c.id}
                  data-cue-id={c.id}
                  className={cx('cp-cue-row', selectedId === c.id && 'selected', invalid && 'invalid', active && 'active-cue')}
                  onClick={() => setSelectedId(c.id)}
                >
                  <span className="cp-cue-idx mono" title={`Cue ${i + 1}`}>{i + 1}</span>
                  <div className="cp-cue-times" onClick={(e) => e.stopPropagation()}>
                    <label className="cp-time-field">
                      <span className="label">Start</span>
                      <input className="input input-sm" type="number" min={0} step={0.05} value={round2(c.start)} onChange={(e) => updateCue(c.id, { start: Math.max(0, Number(e.target.value) || 0) })} title={`${fmtSub(c.start, true)} — seconds`} />
                    </label>
                    <span className="cp-time-sep">→</span>
                    <label className="cp-time-field">
                      <span className="label">End</span>
                      <input className="input input-sm" type="number" min={0} step={0.05} value={round2(c.end)} onChange={(e) => updateCue(c.id, { end: Math.max(0, Number(e.target.value) || 0) })} title={`${fmtSub(c.end, true)} — seconds`} />
                    </label>
                  </div>
                  <textarea
                    className="textarea cp-cue-text"
                    rows={2}
                    value={c.text}
                    placeholder="Caption text…"
                    aria-label={`Caption text for cue ${i + 1}`}
                    onChange={(e) => updateCue(c.id, { text: e.target.value })}
                    onFocus={() => setSelectedId(c.id)}
                  />
                  <input
                    className="input input-sm cp-cue-speaker"
                    value={c.speaker || ''}
                    placeholder="Speaker"
                    aria-label={`Speaker for cue ${i + 1}`}
                    onChange={(e) => updateCue(c.id, { speaker: e.target.value || undefined })}
                    onFocus={() => setSelectedId(c.id)}
                  />
                  <div className="cp-cue-btns" onClick={(e) => e.stopPropagation()}>
                    {cps !== null && <span className={cx('cp-cps', fast && 'fast')} title={`${Math.round(c.text.replace(/\s+/g, ' ').trim().length)} characters in ${(c.end - c.start).toFixed(2)} s${fast ? ` — above ${FAST_CPS} characters per second` : ''}`}>{cps.toFixed(1)} CPS</span>}
                    <span className="mono-small cp-cue-dur" title={`${fmtSub(c.start, true)} → ${fmtSub(c.end, true)}`}>{shortTime(c.start)} · {(c.end - c.start).toFixed(2)}s</span>
                    <button type="button" className="btn btn-sm btn-icon" onClick={() => { setSelectedId(c.id); seek(c.start); if (media?.kind === 'video' && videoRef.current?.paused) videoRef.current.play().catch(() => { /* blocked */ }); }} title="Jump to this cue" aria-label={`Jump to cue ${i + 1}`}><Play size={13} /></button>
                    <button type="button" className="btn btn-sm btn-icon btn-danger" onClick={() => removeCue(c.id)} title="Delete cue" aria-label={`Delete cue ${i + 1}`}><Trash2 size={13} /></button>
                  </div>
                </div>
              );
            })}
            </div>
          </>
        )}
        <p className="field-hint">Times are in seconds. Cues with empty text or an end time before the start are skipped when you export or burn in (they stay here so you can fix them). The highlighted row is the cue shown in the preview when nothing is playing. Cues above {FAST_CPS} characters per second get a red CPS badge. Undo and redo cover cue edits, not style changes.</p>
      </section>

      <AssetPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(assets) => { if (assets[0]) setMedia(assets[0]); }}
        kinds={['video', 'audio']}
        title="Choose video or audio"
        projectId={projectId || null}
      />
    </div>
  );
}
