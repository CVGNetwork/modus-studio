// MODUS Music Studio Pro — AI Music Studio panel.
// Every generation and stem job goes through the real server provider adapters.
// Lyric helpers are deterministic rule-based tools and are labelled as such.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles, Settings2, RefreshCw, KeyRound, Star, Trash2, Wand2, Music2, Scissors, Plus, X,
  Save, Download, Info, CheckCircle2, AlertTriangle, ExternalLink, ChevronDown, ChevronUp,
  Play, ListMusic, Clock3,
} from 'lucide-react';
import type { MusicProApi } from './shared';
import * as AI from '../../lib/musicPro/ai';
import type {
  AiGenerationSettings, AiMusicMode, AiMusicProviderPatch, MusicProviderInfo, PromptHistoryItem, SavedGeneration,
} from '../../lib/musicPro/ai';
import { MP_SCALES, NOTE_NAMES, MP_TIME_SIGNATURES } from '../../lib/musicPro/types';
import '../../styles/musicpro-ai.css';

type ProviderFull = MusicProviderInfo & {
  purpose?: 'generate' | 'stems' | 'both';
  notice?: string;
  keyEnv?: string;
  maxDurationSec?: number;
};

type GeneratedTrack = { asset: any; title: string; meta?: string };
type StemItem = { name: string; asset: any };
type SectionTab = 'create' | 'stems' | 'history';
type ImportMode = 'audio' | 'riff' | 'stems';

type Props = {
  api: MusicProApi;
  onImportToDaw?: (assetId: string, name: string, opts?: { mode?: ImportMode }) => Promise<void> | void;
};

const MODES = Object.keys(AI.AI_MODE_LABELS) as AiMusicMode[];
const REWRITE_STYLES: { id: 'punchier' | 'shorter' | 'rhymed' | 'darker' | 'poetic'; label: string }[] = [
  { id: 'punchier', label: 'Punchier' },
  { id: 'shorter', label: 'Shorter' },
  { id: 'rhymed', label: 'Rhymed' },
  { id: 'darker', label: 'Darker' },
  { id: 'poetic', label: 'Poetic' },
];
const VOCAL_TYPES = ['Lead vocal', 'Rap vocal', 'Harmony vocal', 'Choir', 'Spoken word', 'Backing vocals', 'Instrumental'];
const KEY_OPTIONS: string[] = (() => {
  const out: string[] = [];
  for (const root of NOTE_NAMES) {
    for (const sc of Object.values(MP_SCALES)) out.push(`${root} ${sc.label.toLowerCase()}`);
  }
  return out;
})();

function audioUrl(assetId: string): string {
  return `/api/assets/${encodeURIComponent(assetId)}/file`;
}

function fmtWhen(value: any): string {
  if (!value) return '';
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString();
}

function shortText(text: string, max = 150): string {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function extractAssets(job: any): any[] {
  const out = job?.output || {};
  if (Array.isArray(out.assets) && out.assets.length) return out.assets.filter((a: any) => a && a.id);
  if (out.asset && out.asset.id) return [out.asset];
  if (Array.isArray(out.stems)) return out.stems.map((s: any) => s?.asset).filter((a: any) => a && a.id);
  return [];
}

function extractStems(job: any): StemItem[] {
  const out = job?.output || {};
  if (Array.isArray(out.stems)) {
    const list = out.stems
      .filter((s: any) => s && s.asset && s.asset.id)
      .map((s: any) => ({ name: String(s.name || s.asset.name || 'Stem'), asset: s.asset }));
    if (list.length) return list;
  }
  return extractAssets(job).map((a: any) => ({ name: String(a.name || 'Stem'), asset: a }));
}

function providerBadge(p: ProviderFull): { label: string; cls: string } {
  if (p.purpose === 'stems' || p.purpose === 'both') {
    // Stem-capable providers use the same configured/ready rules below.
  }
  if (!p.enabled) return { label: 'Disabled', cls: 'badge' };
  if (p.configured) {
    if (!p.requiresKey) return { label: p.localAvailable ? 'Local ready' : 'Configured', cls: 'badge badge-green' };
    return { label: 'Configured', cls: 'badge badge-green' };
  }
  if (p.requiresKey) return { label: p.hasKey ? 'Needs check' : 'Needs API key', cls: 'badge badge-amber' };
  return { label: p.localAvailable === false ? 'Local unavailable' : 'Needs setup', cls: 'badge badge-amber' };
}

function purposeLabel(p: ProviderFull): string {
  if (p.purpose === 'both') return 'Generate + Stems';
  if (p.purpose === 'stems') return 'Stems only';
  return 'Generate';
}

function composePrompt(s: AiGenerationSettings): string {
  if (s.mode === 'custom' || s.mode === 'lyrics') {
    const hasContent = [s.prompt, s.genre, s.subgenre, s.mood, s.instrumentation, s.productionStyle, s.musicalDirection]
      .some((v) => String(v || '').trim().length > 0)
      || s.styleTags.length > 0
      || (s.energy !== '' && s.energy !== 'High')
      || (s.vocalStyle !== '' && s.vocalStyle !== 'Singing')
      || (s.vocalType !== '' && s.vocalType !== 'Lead vocal')
      || (s.vocalGender !== '' && s.vocalGender !== 'Any')
      || (s.language !== '' && s.language !== 'English')
      || (s.vocalIntensity !== '' && s.vocalIntensity !== 'Medium');
    if (!hasContent) return '';
    return AI.buildAiPrompt({ ...s, prompt: s.prompt.trim() });
  }
  const parts: string[] = [];
  if (s.prompt.trim()) parts.push(s.prompt.trim());
  if (s.styleTags.length) parts.push(`Style: ${s.styleTags.join(', ')}.`);
  if (s.instrumental || s.mode === 'instrumental') parts.push('Instrumental, no vocals.');
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export default function AIMusicStudio({ api, onImportToDaw }: Props) {
  const [providers, setProviders] = useState<ProviderFull[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [providersLoading, setProvidersLoading] = useState(true);
  const [providersError, setProvidersError] = useState('');

  const [settings, setSettings] = useState<AiGenerationSettings>(() => AI.loadGenerationSettings());
  const [section, setSection] = useState<SectionTab>('create');

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editProviderId, setEditProviderId] = useState('');
  const [draft, setDraft] = useState({ apiKey: '', baseUrl: '', defaultModel: '', enabled: true });
  const [savingProvider, setSavingProvider] = useState(false);
  const [testingProvider, setTestingProvider] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const [tagInput, setTagInput] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [templateValues, setTemplateValues] = useState<Record<string, string>>({});

  const [generating, setGenerating] = useState(false);
  const [genProgress, setGenProgress] = useState(0);
  const [genStage, setGenStage] = useState('');
  const [genError, setGenError] = useState('');
  const [genMeta, setGenMeta] = useState('');
  const [generatedTracks, setGeneratedTracks] = useState<GeneratedTrack[]>([]);

  const [stemSourceId, setStemSourceId] = useState('');
  const [stemExtraName, setStemExtraName] = useState('');
  const [stemProvider, setStemProvider] = useState('auto');
  const [stemRunning, setStemRunning] = useState(false);
  const [stemProgress, setStemProgress] = useState(0);
  const [stemError, setStemError] = useState('');
  const [stemItems, setStemItems] = useState<StemItem[]>([]);
  const [stemEngine, setStemEngine] = useState('');
  const [stemAddingAll, setStemAddingAll] = useState(false);

  const [presetName, setPresetName] = useState('');
  const [savedList, setSavedList] = useState<SavedGeneration[]>(() => AI.readSavedGenerations());
  const [promptHistory, setPromptHistory] = useState<PromptHistoryItem[]>(() => AI.readPromptHistory());
  const [favorites, setFavorites] = useState<string[]>(() => AI.readFavoritePrompts());

  const [rhymeWord, setRhymeWord] = useState('');
  const [rhymes, setRhymes] = useState<string[]>([]);
  const [adlibs, setAdlibs] = useState<string[]>([]);
  const [arrangement, setArrangement] = useState<{ section: string; suggestion: string }[]>([]);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Persist the generation form in local storage on every change.
  useEffect(() => { AI.saveGenerationSettings(settings); }, [settings]);

  const refreshProviders = useCallback(async (silent = false) => {
    if (!silent) setProvidersLoading(true);
    try {
      const data = await AI.getMusicProviders();
      if (!mountedRef.current) return;
      const list = (Array.isArray(data.providers) ? data.providers : []) as ProviderFull[];
      setProviders(list);
      setHistory(Array.isArray(data.history) ? data.history : []);
      setProvidersError('');
      setSettings((prev) => {
        let p = list.find((x) => x.id === prev.providerId);
        if (!p || p.purpose === 'stems') {
          p = list.find((x) => x.purpose !== 'stems' && x.configured && x.enabled)
            || list.find((x) => x.purpose !== 'stems')
            || p;
        }
        if (!p) return prev;
        const model = p.models.some((m) => m.id === prev.model) ? prev.model : (p.defaultModel || p.models[0]?.id || '');
        if (p.id === prev.providerId && model === prev.model) return prev;
        return { ...prev, providerId: p.id, model };
      });
    } catch (e: any) {
      if (!mountedRef.current) return;
      if (!silent) setProvidersError(String(e?.message || e || 'Could not load providers.'));
    } finally {
      if (!silent && mountedRef.current) setProvidersLoading(false);
    }
  }, []);

  useEffect(() => { void refreshProviders(); }, [refreshProviders]);

  // ---------- Derived provider state ----------
  const genProviders = useMemo(() => providers.filter((p) => p.purpose !== 'stems'), [providers]);
  const stemProviders = useMemo(() => providers.filter((p) => p.purpose === 'stems' || p.purpose === 'both'), [providers]);
  const configuredGen = useMemo(() => genProviders.filter((p) => p.configured && p.enabled), [genProviders]);
  const currentProvider = useMemo(() => {
    const p = providers.find((x) => x.id === settings.providerId);
    return p && p.purpose !== 'stems' ? p : null;
  }, [providers, settings.providerId]);
  const effectiveModel = currentProvider
    ? (currentProvider.models.some((m) => m.id === settings.model) ? settings.model : (currentProvider.defaultModel || currentProvider.models[0]?.id || ''))
    : settings.model;
  const maxDuration = Number(currentProvider?.maxDurationSec) || 0;
  const effectiveDuration = maxDuration > 0 ? Math.min(settings.durationSec, maxDuration) : settings.durationSec;
  const promptPreview = useMemo(() => composePrompt(settings), [settings]);

  const audioAssets = useMemo(() => {
    const map = new Map<string, any>();
    for (const a of api.libraryAssets || []) if (a && a.kind === 'audio' && a.id) map.set(a.id, a);
    for (const t of generatedTracks) if (t.asset && t.asset.id) map.set(t.asset.id, t.asset);
    return Array.from(map.values());
  }, [api.libraryAssets, generatedTracks]);

  const stemSourceOptions = useMemo(() => {
    const list = [...audioAssets];
    if (stemSourceId && !list.some((a) => a.id === stemSourceId)) {
      list.unshift({ id: stemSourceId, name: stemExtraName || 'Selected audio asset' });
    }
    return list;
  }, [audioAssets, stemSourceId, stemExtraName]);

  useEffect(() => {
    if (!stemSourceId && audioAssets.length) setStemSourceId(audioAssets[0].id);
  }, [audioAssets, stemSourceId]);

  const readyStemProviders = useMemo(
    () => stemProviders.filter((p) => p.configured && p.enabled),
    [stemProviders],
  );

  // ---------- Provider settings draft ----------
  useEffect(() => {
    setTestResult(null);
  }, [editProviderId]);

  useEffect(() => {
    if (!settingsOpen || !editProviderId) return;
    const p = providers.find((x) => x.id === editProviderId);
    if (!p) return;
    setDraft({
      apiKey: '',
      baseUrl: String(p.settings?.baseUrl || ''),
      defaultModel: p.models.some((m) => m.id === p.defaultModel) ? (p.defaultModel || '') : (p.models[0]?.id || ''),
      enabled: p.enabled !== false,
    });
  }, [providers, editProviderId, settingsOpen]);

  const openSettings = (providerId?: string) => {
    const id = providerId || settings.providerId || providers[0]?.id || '';
    if (providerId) setEditProviderId(providerId);
    else if (!editProviderId) setEditProviderId(id);
    setSettingsOpen(true);
  };

  const selectProvider = (id: string) => {
    const p = providers.find((x) => x.id === id);
    if (!p || p.purpose === 'stems') return;
    setSettings((prev) => ({
      ...prev,
      providerId: id,
      model: p.models.some((m) => m.id === prev.model) ? prev.model : (p.defaultModel || p.models[0]?.id || ''),
    }));
  };

  const setField = <K extends keyof AiGenerationSettings>(key: K, value: AiGenerationSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const applySettingsObject = (next: AiGenerationSettings) => {
    setSettings((prev) => {
      const merged = { ...AI.defaultAiSettings(), ...next };
      if (!providers.some((p) => p.id === merged.providerId && p.purpose !== 'stems')) merged.providerId = prev.providerId;
      return merged;
    });
  };

  // ---------- Validation ----------
  const blockers = useMemo(() => {
    const list: string[] = [];
    const modeLabel = AI.AI_MODE_LABELS[settings.mode].label;
    if (!currentProvider) {
      list.push(providersLoading ? 'Providers are still loading.' : 'No music generation provider is selected.');
    } else {
      if (!currentProvider.enabled) list.push(`${currentProvider.name} is disabled. Enable it in Provider Settings.`);
      else if (!currentProvider.configured) list.push(currentProvider.statusNote || `${currentProvider.name} is not configured yet.`);
      if (!AI.providerSupports(currentProvider, settings.mode)) {
        if (settings.mode === 'remake') {
          list.push('No provider wired in MODUS supports Remake / Variation yet. Use Extend where available, or edit the audio in the DAW.');
        } else if (settings.mode === 'extend') {
          list.push(`${currentProvider.name} has no Extend endpoint wired. Use Simple, Custom, Instrumental or Lyrics mode instead.`);
        } else {
          const caps = currentProvider.capabilities.map((c) => AI.AI_MODE_LABELS[c as AiMusicMode]?.label || c).join(', ');
          list.push(`${currentProvider.name} cannot run ${modeLabel} mode. Supported modes: ${caps || 'stem separation only'}.`);
        }
      }
    }
    if (settings.mode === 'lyrics' && !settings.lyrics.trim()) list.push('Lyrics to Song mode needs a lyric sheet.');
    if (!promptPreview && !(settings.mode === 'lyrics' && settings.lyrics.trim())) list.push('Write a prompt or musical direction first.');
    if ((settings.mode === 'extend' || settings.mode === 'remake') && !settings.sourceAssetId) list.push('Select a source audio asset for this mode.');
    if (currentProvider?.id === 'replicate' && effectiveModel === 'musicgen' && settings.mode !== 'instrumental') {
      list.push('MusicGen makes instrumentals only. Choose ACE-Step 1.5 for songs, or switch to Instrumental mode.');
    }
    if (currentProvider?.id === 'elevenlabs' && effectiveModel === 'music_v1' && settings.lyrics.trim() && (settings.mode === 'lyrics' || settings.mode === 'custom')) {
      list.push('Structured lyric sheets need Eleven Music v2 or v2.5. Choose music_v2_5 or remove the lyric sheet.');
    }
    if (generating) list.push('A generation job is running.');
    return list;
  }, [currentProvider, providersLoading, settings, promptPreview, effectiveModel, generating]);

  const canGenerate = blockers.length === 0 && Boolean(currentProvider);

  // ---------- Provider settings actions ----------
  const handleSaveProvider = async () => {
    if (!editProviderId) return;
    const p = providers.find((x) => x.id === editProviderId);
    if (!p) return;
    setSavingProvider(true);
    try {
      const patch: AiMusicProviderPatch = {
        enabled: draft.enabled,
        defaultModel: draft.defaultModel || p.defaultModel || p.models[0]?.id,
      };
      if (p.id === 'acestep-local') patch.baseUrl = draft.baseUrl.trim() || 'http://127.0.0.1:8001';
      if (draft.apiKey.trim()) patch.apiKey = draft.apiKey.trim();
      await AI.saveMusicProvider(p.id, patch);
      if (!mountedRef.current) return;
      setDraft((d) => ({ ...d, apiKey: '' }));
      api.toast(`${p.name} settings saved on the server.`, 'success');
      await refreshProviders(true);
    } catch (e: any) {
      const msg = String(e?.message || e || 'Could not save provider settings.');
      if (mountedRef.current) {
        setTestResult({ ok: false, message: msg });
        api.toast(msg, 'error');
      }
    } finally {
      if (mountedRef.current) setSavingProvider(false);
    }
  };

  const handleTestProvider = async () => {
    if (!editProviderId) return;
    const p = providers.find((x) => x.id === editProviderId);
    if (!p) return;
    setTestingProvider(true);
    setTestResult(null);
    try {
      const res = await AI.testMusicProvider(editProviderId);
      if (!mountedRef.current) return;
      setTestResult(res);
      api.toast(res.message, res.ok ? 'success' : 'error');
      await refreshProviders(true);
    } catch (e: any) {
      const msg = String(e?.message || e || 'The connection test failed.');
      if (mountedRef.current) {
        setTestResult({ ok: false, message: msg });
        api.toast(msg, 'error');
      }
    } finally {
      if (mountedRef.current) setTestingProvider(false);
    }
  };

  // ---------- Generation ----------
  const handleGenerate = async () => {
    if (generating) return;
    if (!canGenerate || !currentProvider) {
      api.toast(blockers[0] || 'Generation is not ready yet.', 'error');
      return;
    }
    setGenerating(true);
    setGenError('');
    setGenMeta('');
    setGenProgress(0);
    setGenStage('Queued');
    const seedNum = settings.seed.trim() !== '' && Number.isFinite(Number(settings.seed)) ? Math.max(0, Math.floor(Number(settings.seed))) : undefined;
    const req: AI.AiGenerateRequest = {
      providerId: currentProvider.id,
      mode: settings.mode,
      prompt: promptPreview,
      lyrics: (settings.mode === 'lyrics' || settings.mode === 'custom') ? settings.lyrics.trim() : '',
      title: settings.title.trim(),
      instrumental: Boolean(settings.instrumental) || settings.mode === 'instrumental',
      durationSec: effectiveDuration,
      model: effectiveModel,
      seed: seedNum,
      bpm: Number(settings.bpm) > 0 ? Number(settings.bpm) : undefined,
      keyScale: settings.keyScale.trim(),
      timeSignature: settings.timeSignature,
      styleTags: settings.styleTags,
      sourceAssetId: (settings.mode === 'extend' || settings.mode === 'remake') ? settings.sourceAssetId : undefined,
    };
    try {
      const job = await AI.generateAiMusicAndWait(req, (j) => {
        if (!mountedRef.current) return;
        const pct = Number(j?.progress);
        if (Number.isFinite(pct)) setGenProgress(pct);
        const st = String(j?.status || 'queued');
        setGenStage(st === 'running' ? `Provider job running… ${Number.isFinite(pct) ? `${Math.round(pct)}%` : ''}`.trim() : st === 'queued' ? 'Queued on the server' : st);
      });
      if (!mountedRef.current) return;
      const assets = extractAssets(job);
      if (!assets.length) throw new Error('The job finished but returned no audio asset.');
      const out = job?.output || {};
      const modeLabel = AI.AI_MODE_LABELS[req.mode].label;
      const meta = `${currentProvider.name} · ${out.model || effectiveModel} · ${modeLabel} · ${effectiveDuration}s`;
      setGenMeta(meta);
      setGenProgress(100);
      setGenStage('Finished');
      setGeneratedTracks((prev) => {
        const known = new Set(prev.map((t) => t.asset.id));
        const added = assets.filter((a) => !known.has(a.id)).map((a) => ({ asset: a, title: String(a.name || req.title || 'AI Track'), meta }));
        return [...added, ...prev].slice(0, 16);
      });
      const historyText = promptPreview || req.lyrics;
      if (historyText) setPromptHistory(AI.addPromptHistory(historyText, { mode: req.mode, title: req.title || undefined }));
      api.toast(`Generated ${assets.length} track${assets.length === 1 ? '' : 's'} with ${currentProvider.name}.`, 'success');
      void refreshProviders(true);
      try { await api.reloadLibrary(); } catch { /* library refresh is optional */ }
    } catch (e: any) {
      const msg = String(e?.message || e || 'Music generation failed.');
      if (mountedRef.current) {
        setGenError(msg);
        setGenStage('');
        api.toast(msg, 'error');
        void refreshProviders(true);
      }
    } finally {
      if (mountedRef.current) setGenerating(false);
    }
  };

  const handleAddToDaw = async (asset: any, mode: ImportMode = 'audio', name?: string) => {
    if (!asset || !asset.id) return;
    if (!onImportToDaw) {
      api.toast('Open Music Studio Pro to add AI tracks to the DAW.', 'error');
      return;
    }
    try {
      await Promise.resolve(onImportToDaw(String(asset.id), String(name || asset.name || 'AI Track'), { mode }));
    } catch (e: any) {
      api.toast(String(e?.message || e || 'Could not add the audio to the DAW.'), 'error');
    }
  };

  const handleVariation = (track: GeneratedTrack) => {
    setSettings((prev) => ({
      ...prev,
      mode: 'extend',
      sourceAssetId: track.asset.id,
      title: prev.title ? `${prev.title} (variation)` : '',
      prompt: prev.prompt || `Continue and vary ${track.title}. Keep the main mood and groove, add a new section.`,
    }));
    setSection('create');
    api.toast('Loaded this track as the Extend source. Note: Extend needs a provider with an extension endpoint.', 'info');
  };

  const handleOpenStemsFor = (assetId: string, label: string) => {
    setStemSourceId(assetId);
    setStemExtraName(label);
    setStemError('');
    setStemItems([]);
    setSection('stems');
  };

  // ---------- Prompt helpers ----------
  const addTag = () => {
    const raw = tagInput.trim().replace(/,+$/g, '');
    if (!raw) return;
    const parts = raw.split(',').map((x) => x.trim()).filter(Boolean);
    setSettings((prev) => ({ ...prev, styleTags: Array.from(new Set([...prev.styleTags, ...parts])).slice(0, 24) }));
    setTagInput('');
  };
  const removeTag = (tag: string) => setSettings((prev) => ({ ...prev, styleTags: prev.styleTags.filter((t) => t !== tag) }));

  const applyPromptPreset = (preset: AI.AiPromptPreset) => {
    setSettings((prev) => ({
      ...prev,
      prompt: preset.prompt,
      genre: preset.genre,
      mood: preset.mood,
      styleTags: [...preset.styleTags],
    }));
    api.toast(`Loaded prompt preset: ${preset.name}.`, 'info');
  };

  const activeTemplate = useMemo(() => AI.AI_PROMPT_TEMPLATES.find((t) => t.id === templateId) || null, [templateId]);
  const pickTemplate = (id: string) => {
    setTemplateId(id);
    setTemplateValues({});
  };
  const applyTemplate = (append: boolean) => {
    if (!activeTemplate) return;
    const lines = activeTemplate.sections
      .map((s) => ({ label: s.label, value: (templateValues[s.label] || '').trim() }))
      .filter((x) => x.value)
      .map((x) => `${x.label}: ${x.value}.`);
    if (!lines.length) {
      api.toast('Fill at least one template field first.', 'info');
      return;
    }
    const text = lines.join(' ');
    setSettings((prev) => ({ ...prev, prompt: append && prev.prompt.trim() ? `${prev.prompt.trim()} ${text}` : text }));
    setTemplateId('');
    api.toast('Prompt template added to the prompt box.', 'success');
  };

  const toggleSection = (sec: string) => {
    setSettings((prev) => ({
      ...prev,
      includeSections: prev.includeSections.includes(sec) ? prev.includeSections.filter((x) => x !== sec) : [...prev.includeSections, sec],
    }));
  };

  // ---------- Lyric helpers ----------
  const lyricThemePrompt = () => promptPreview || AI.buildAiPrompt({ ...settings, prompt: settings.prompt.trim() }) || settings.title.trim();
  const handleWriteLyrics = () => {
    const src = settings.prompt.trim() || lyricThemePrompt();
    if (!src && !settings.title.trim()) {
      api.toast('Add a prompt or title first so the lyric helper has a theme.', 'info');
      return;
    }
    const text = AI.writeLyrics({
      prompt: src,
      title: settings.title,
      genre: settings.genre,
      mood: settings.mood,
      vocalStyle: settings.vocalStyle,
      sections: settings.includeSections.length ? settings.includeSections : undefined,
      seed: settings.seed || settings.title || src,
      language: settings.language,
    });
    setField('lyrics', text);
    api.toast('Wrote rule-based lyrics from your prompt. Edit them freely.', 'success');
  };

  const handleRewrite = (style: 'punchier' | 'shorter' | 'rhymed' | 'darker' | 'poetic') => {
    if (!settings.lyrics.trim()) { api.toast('Write or paste lyrics first.', 'info'); return; }
    setField('lyrics', AI.rewriteLyrics(settings.lyrics, style));
    api.toast(`Lyrics rewritten (${style}).`, 'success');
  };

  const insertSection = (sec: string) => {
    const block = AI.buildSectionPrompt(sec);
    setSettings((prev) => ({ ...prev, lyrics: `${prev.lyrics.trimEnd()}${prev.lyrics.trim() ? '\n\n' : ''}${block}\n` }));
  };

  const findRhymes = () => {
    const w = rhymeWord.trim();
    if (!w) { api.toast('Type a word to find rhymes.', 'info'); return; }
    const list = AI.rhymeSuggestions(w);
    setRhymes(list);
    if (!list.length) api.toast(`No close rhymes for "${w}" in the built-in families.`, 'info');
  };

  const appendRhyme = (word: string) => {
    setSettings((prev) => ({ ...prev, lyrics: `${prev.lyrics}${prev.lyrics && !/\s$/.test(prev.lyrics) ? ' ' : ''}${word}` }));
  };

  const handleAdlibs = () => {
    if (!settings.lyrics.trim()) { api.toast('Write or paste lyrics first.', 'info'); return; }
    const list = AI.generateAdlibs(settings.lyrics);
    if (!list.length) { api.toast('No ad-libs suggested for this lyric text.', 'info'); return; }
    setAdlibs(list);
    const block = list.slice(0, 5).map((x) => `(${x})`).join(' ');
    setSettings((prev) => ({ ...prev, lyrics: `${prev.lyrics.trimEnd()}\n\n${block}` }));
    api.toast('Added ad-lib suggestions at the end of the lyrics.', 'success');
  };

  const handleArrangement = () => {
    if (!settings.lyrics.trim()) { api.toast('Write or paste lyrics first.', 'info'); return; }
    const list = AI.generateVocalArrangement(settings.lyrics);
    setArrangement(list);
    if (!list.length) api.toast('No section tags found. Add tags such as [Verse] or [Chorus].', 'info');
  };

  // ---------- Prompt history / favorites / saved ----------
  const restorePrompt = (item: { text: string; mode?: AiMusicMode; title?: string }) => {
    setSettings((prev) => ({ ...prev, prompt: item.text, mode: item.mode && MODES.includes(item.mode) ? item.mode : prev.mode, title: item.title || prev.title }));
    setSection('create');
    api.toast('Prompt restored.', 'info');
  };
  const pushPromptToHistory = () => {
    const text = (promptPreview || settings.prompt).trim();
    if (!text) { api.toast('Nothing to save yet. Write a prompt first.', 'info'); return; }
    setPromptHistory(AI.addPromptHistory(text, { mode: settings.mode, title: settings.title || undefined }));
    api.toast('Prompt saved to local history.', 'success');
  };
  const toggleFavorite = (text: string) => {
    const value = text.trim();
    if (!value) return;
    setFavorites(AI.toggleFavoritePrompt(value));
  };
  const clearHistory = () => {
    AI.clearPromptHistory();
    setPromptHistory([]);
    api.toast('Prompt history cleared.', 'info');
  };
  const savePreset = () => {
    const label = presetName.trim() || settings.title.trim() || `AI preset ${new Date().toLocaleDateString()}`;
    const ok = AI.saveNamedGeneration(label, settings);
    if (ok) {
      setSavedList(AI.readSavedGenerations());
      setPresetName('');
      api.toast(`Saved generation preset "${label}".`, 'success');
    } else api.toast('Could not save the preset in this browser.', 'error');
  };
  const loadPreset = (saved: SavedGeneration) => {
    applySettingsObject(saved.settings);
    api.toast(`Loaded preset "${saved.name}".`, 'success');
  };
  const removePreset = (name: string) => {
    AI.deleteNamedGeneration(name);
    setSavedList(AI.readSavedGenerations());
    api.toast(`Deleted preset "${name}".`, 'info');
  };

  // ---------- Stems ----------
  const stemBlockers = useMemo(() => {
    const list: string[] = [];
    if (!stemSourceId) list.push('Choose a source audio asset first.');
    if (!readyStemProviders.length) {
      list.push('No stem separation provider is ready. Add an ElevenLabs or Replicate key in Provider Settings, or install Demucs on this computer.');
    } else if (stemProvider !== 'auto') {
      const p = stemProviders.find((x) => x.id === stemProvider);
      if (!p) list.push('The selected stem provider is not available.');
      else if (!p.enabled) list.push(`${p.name} is disabled. Enable it in Provider Settings.`);
      else if (!p.configured) list.push(p.statusNote || `${p.name} is not ready.`);
      else list.push(...[]);
    }
    if (stemRunning) list.push('A stem separation job is running.');
    return list;
  }, [stemSourceId, readyStemProviders, stemProvider, stemProviders, stemRunning]);
  const canRunStems = stemBlockers.length === 0;

  const handleRunStems = async () => {
    if (!canRunStems) { api.toast(stemBlockers[0] || 'Stem separation is not ready.', 'error'); return; }
    setStemRunning(true);
    setStemError('');
    setStemProgress(0);
    setStemItems([]);
    setStemEngine('');
    try {
      const job = await AI.separateStemsAndWait(stemSourceId, stemProvider, (j) => {
        if (!mountedRef.current) return;
        const pct = Number(j?.progress);
        if (Number.isFinite(pct)) setStemProgress(pct);
      });
      if (!mountedRef.current) return;
      const items = extractStems(job);
      if (!items.length) throw new Error('The stem job finished but returned no stems.');
      setStemItems(items);
      setStemEngine(String(job?.output?.engine || job?.output?.provider || ''));
      setStemProgress(100);
      api.toast(`Separated ${items.length} stem${items.length === 1 ? '' : 's'}.`, 'success');
      void refreshProviders(true);
      try { await api.reloadLibrary(); } catch { /* optional */ }
    } catch (e: any) {
      const msg = String(e?.message || e || 'Stem separation failed.');
      if (mountedRef.current) {
        setStemError(msg);
        api.toast(msg, 'error');
        void refreshProviders(true);
      }
    } finally {
      if (mountedRef.current) setStemRunning(false);
    }
  };

  const handleAddAllStems = async () => {
    if (!stemItems.length || stemAddingAll) return;
    setStemAddingAll(true);
    try {
      for (const item of stemItems) await handleAddToDaw(item.asset, 'stems', item.name);
    } finally {
      if (mountedRef.current) setStemAddingAll(false);
    }
  };

  const historyProviderName = (id: string) => providers.find((p) => p.id === id)?.name || id;

  const openStemProviderSettings = () => {
    const preferred = stemProviders.find((p) => !p.configured) || stemProviders[0];
    if (preferred) openSettings(preferred.id);
    else setSettingsOpen(true);
  };

  // ================= Render =================
  return (
    <div className="ai-studio">
      <section className="studio-panel ai-panel">
        <div className="ai-head">
          <div className="grow">
            <div className="ai-title">
              <Sparkles size={17} className="accent" />
              <span>AI Music Studio</span>
              <span className="badge">Provider-backed</span>
            </div>
            <div className="field-hint">
              Generate songs through your own provider accounts, separate stems and send results to the DAW. Suno has no public self-serve API and is not connected here.
            </div>
          </div>
          <div className="ai-head-actions">
            <button type="button" className="btn btn-sm" onClick={() => void refreshProviders()} disabled={providersLoading}>
              <RefreshCw size={13} /> Refresh
            </button>
            <button
              type="button"
              className={`btn btn-sm${settingsOpen ? ' active' : ''}`}
              onClick={() => (settingsOpen ? setSettingsOpen(false) : openSettings())}
            >
              <Settings2 size={13} /> Provider settings
            </button>
          </div>
        </div>

        {providersError && (
          <div className="info-note ai-note ai-note-error">
            <AlertTriangle size={15} className="info-icon" />
            <div className="grow">
              Could not load AI providers: {providersError}{' '}
              <button type="button" className="btn-link" onClick={() => void refreshProviders()}>Retry</button>
            </div>
          </div>
        )}

        {!providersLoading && !providersError && providers.length > 0 && configuredGen.length === 0 && (
          <div className="info-note ai-note ai-note-warn">
            <AlertTriangle size={15} className="info-icon" />
            <div>
              <strong>No AI music provider is configured yet.</strong> Lyric helper tools and all DAW features still work. Add an API key for ElevenLabs, Stability AI or Replicate in Provider Settings, or start the local ACE-Step 1.5 API. Keys are stored on this computer only.
            </div>
          </div>
        )}

        {providersLoading && providers.length === 0 && (
          <div className="ai-empty">Checking provider status on the server…</div>
        )}

        {providers.length > 0 && (
          <div className="ai-provider-cards" role="list" aria-label="Music providers">
            {providers.map((p) => {
              const badge = providerBadge(p);
              const active = currentProvider?.id === p.id;
              const isStemsOnly = p.purpose === 'stems';
              return (
                <div key={p.id} role="listitem" className={`ai-provider-card${active ? ' active' : ''}${isStemsOnly ? ' stems-only' : ''}`}>
                  <div className="ai-provider-main">
                    <button
                      type="button"
                      className="ai-provider-pick"
                      onClick={() => (isStemsOnly ? openSettings(p.id) : selectProvider(p.id))}
                      title={isStemsOnly ? 'This provider is used in the Stems tab. Open settings.' : `Select ${p.name} for generation`}
                    >
                      <span className="ai-provider-name">{p.name}</span>
                      <span className="ai-provider-sub">{purposeLabel(p)}</span>
                    </button>
                    <div className="ai-provider-badges">
                      <span className={badge.cls}>{badge.label}</span>
                      {active && <span className="badge badge-blue">Selected</span>}
                    </div>
                  </div>
                  <div className="ai-provider-foot">
                    <span className="ai-provider-note" title={p.statusNote || p.description}>{p.statusNote || p.description}</span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm btn-icon"
                      onClick={() => openSettings(p.id)}
                      title={`Open ${p.name} settings`}
                      aria-label={`Open ${p.name} settings`}
                    >
                      <Settings2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {settingsOpen && (
          <div className="ai-settings">
            <div className="ai-settings-head">
              <div className="row gap-6">
                <KeyRound size={14} className="accent" />
                <strong>Provider Settings</strong>
                <span className="field-hint ai-inline-hint">Keys are saved server-side in data/music/providers.json and never sent back to the browser. Environment variables also work.</span>
              </div>
              <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => setSettingsOpen(false)} aria-label="Close provider settings">
                <X size={14} />
              </button>
            </div>

            {providers.length === 0 ? (
              <div className="field-hint">Providers are not loaded yet.</div>
            ) : (
              <>
                <div className="ai-settings-tabs" role="tablist" aria-label="Choose provider to configure">
                  {providers.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      role="tab"
                      aria-selected={editProviderId === p.id}
                      className={`ai-set-chip${editProviderId === p.id ? ' active' : ''}`}
                      onClick={() => setEditProviderId(p.id)}
                    >
                      {p.name}
                      <span className={`ai-set-dot${p.configured && p.enabled ? ' ok' : ' off'}`} />
                    </button>
                  ))}
                </div>

                {(() => {
                  const p = providers.find((x) => x.id === editProviderId);
                  if (!p) return <div className="field-hint">Choose a provider above to configure it.</div>;
                  const badge = providerBadge(p);
                  const isLocal = !p.requiresKey;
                  return (
                    <div className="ai-settings-body">
                      <div className="ai-settings-provider-head">
                        <div>
                          <div className="row gap-6 wrap">
                            <strong>{p.name}</strong>
                            <span className={badge.cls}>{badge.label}</span>
                            <span className="badge">{purposeLabel(p)}</span>
                          </div>
                          <div className="field-hint">{p.description}</div>
                        </div>
                        {p.docsUrl && (
                          <a className="btn btn-sm" href={p.docsUrl} target="_blank" rel="noreferrer noopener">
                            Provider docs <ExternalLink size={12} />
                          </a>
                        )}
                      </div>

                      <div className="ai-settings-grid">
                        {p.requiresKey && (
                          <label className="field">
                            <span className="ai-label">API key {p.hasKey ? '(saved)' : ''}</span>
                            <input
                              className="input input-sm"
                              type="password"
                              autoComplete="off"
                              spellCheck={false}
                              value={draft.apiKey}
                              placeholder={p.hasKey ? 'Key is saved — leave blank to keep it' : 'Paste your API key'}
                              onChange={(e) => setDraft((d) => ({ ...d, apiKey: e.target.value }))}
                            />
                            <span className="field-hint">
                              {p.keyEnv ? <>Or set <code>{p.keyEnv}</code> in the server .env file. </> : null}
                              Leave blank to keep the current saved key.
                            </span>
                          </label>
                        )}

                        {p.id === 'acestep-local' && (
                          <label className="field">
                            <span className="ai-label">Local ACE-Step base URL</span>
                            <input
                              className="input input-sm"
                              type="text"
                              spellCheck={false}
                              value={draft.baseUrl}
                              placeholder="http://127.0.0.1:8001"
                              onChange={(e) => setDraft((d) => ({ ...d, baseUrl: e.target.value }))}
                            />
                            <span className="field-hint">Start the open ACE-Step 1.5 REST server with <code>uv run acestep-api</code>.</span>
                          </label>
                        )}

                        <label className="field">
                          <span className="ai-label">Default model</span>
                          <select
                            className="select input-sm"
                            value={draft.defaultModel}
                            onChange={(e) => setDraft((d) => ({ ...d, defaultModel: e.target.value }))}
                          >
                            {p.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                          </select>
                        </label>

                        <label className="field ai-check-field">
                          <span className="ai-label">Provider enabled</span>
                          <label className="ai-check">
                            <input
                              type="checkbox"
                              checked={draft.enabled}
                              onChange={(e) => setDraft((d) => ({ ...d, enabled: e.target.checked }))}
                            />
                            <span>Allow MODUS to use this provider</span>
                          </label>
                        </label>
                      </div>

                      {(p.statusNote || p.notice) && (
                        <div className="ai-settings-notices">
                          {p.statusNote && (
                            <div className={`ai-status-line${p.configured && p.enabled ? ' ok' : ''}`}>
                              {p.configured && p.enabled ? <CheckCircle2 size={13} /> : <Info size={13} />}
                              <span>{p.statusNote}</span>
                            </div>
                          )}
                          {p.notice && (
                            <div className="ai-status-line muted">
                              <Info size={13} />
                              <span>{p.notice}</span>
                            </div>
                          )}
                          {isLocal && p.id === 'acestep-local' && p.localAvailable === false && (
                            <div className="field-hint">The check is a quick local probe. Save and press Test after starting the server.</div>
                          )}
                        </div>
                      )}

                      <div className="ai-settings-actions">
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleSaveProvider()} disabled={savingProvider || testingProvider}>
                          <Save size={13} /> {savingProvider ? 'Saving…' : 'Save settings'}
                        </button>
                        <button type="button" className="btn btn-sm" onClick={() => void handleTestProvider()} disabled={savingProvider || testingProvider}>
                          {testingProvider ? 'Testing…' : 'Test connection'}
                        </button>
                        {draft.apiKey.trim() && (
                          <span className="field-hint ai-inline-hint">Save the new key first, then test.</span>
                        )}
                      </div>

                      {testResult && (
                        <div className={`ai-test-result${testResult.ok ? ' ok' : ' fail'}`}>
                          {testResult.ok ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
                          <span>{testResult.message}</span>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        )}
      </section>

      <div className="ai-section-tabs">
        <div className="segmented" role="tablist" aria-label="AI Music Studio sections">
          {([
            { id: 'create' as SectionTab, label: 'Create', icon: <Sparkles size={13} /> },
            { id: 'stems' as SectionTab, label: 'Stems', icon: <Scissors size={13} /> },
            { id: 'history' as SectionTab, label: 'Presets & History', icon: <ListMusic size={13} /> },
          ]).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={section === t.id}
              className={`segmented-item${section === t.id ? ' active' : ''}`}
              onClick={() => setSection(t.id)}
            >
              {t.icon} {t.label}
              {t.id === 'stems' && stemItems.length > 0 && <span className="ai-count">{stemItems.length}</span>}
            </button>
          ))}
        </div>
        <span className="field-hint ai-section-hint">
          {currentProvider ? `Selected provider: ${currentProvider.name}` : 'No generation provider selected'}
        </span>
      </div>

      {section === 'create' && (
        <>
          <section className="studio-panel ai-panel">
            <div className="ai-mode-tabs" role="tablist" aria-label="Generation mode">
              {MODES.map((m) => {
                const info = AI.AI_MODE_LABELS[m];
                const supported = currentProvider ? AI.providerSupports(currentProvider, m) : false;
                return (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={settings.mode === m}
                    className={`ai-mode-tab${settings.mode === m ? ' active' : ''}${supported ? '' : ' unsupported'}`}
                    onClick={() => {
                      setSettings((prev) => ({
                        ...prev,
                        mode: m,
                        instrumental: m === 'instrumental' ? true : (m === 'simple' || m === 'custom' || m === 'lyrics') ? prev.instrumental : prev.instrumental,
                      }));
                    }}
                    title={info.desc}
                  >
                    {info.label}
                  </button>
                );
              })}
            </div>
            <div className="ai-mode-desc">
              <Info size={13} /> {AI.AI_MODE_LABELS[settings.mode].desc}
              {settings.mode === 'remake' && <span className="badge badge-amber">Not wired by any provider</span>}
              {settings.mode === 'extend' && currentProvider && !AI.providerSupports(currentProvider, 'extend') && <span className="badge badge-amber">Selected provider has no Extend endpoint</span>}
            </div>

            <div className="ai-prompt-presets">
              <span className="ai-label">Quick prompt presets</span>
              <div className="ai-chip-row">
                {AI.AI_PROMPT_PRESETS.map((preset) => (
                  <button key={preset.id} type="button" className="chip ai-preset-chip" onClick={() => applyPromptPreset(preset)} title={preset.prompt}>
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="ai-prompt-templates">
              <span className="ai-label">Prompt templates</span>
              <div className="ai-chip-row">
                {AI.AI_PROMPT_TEMPLATES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`chip${templateId === t.id ? ' active' : ''}`}
                    onClick={() => (templateId === t.id ? setTemplateId('') : pickTemplate(t.id))}
                  >
                    {t.name} {templateId === t.id ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                  </button>
                ))}
              </div>
              {activeTemplate && (
                <div className="ai-template-box">
                  <div className="field-hint">{activeTemplate.hint}</div>
                  <div className="ai-form-grid">
                    {activeTemplate.sections.map((s) => (
                      <label key={s.label} className="field">
                        <span className="ai-label">{s.label}</span>
                        <input
                          className="input input-sm"
                          type="text"
                          value={templateValues[s.label] || ''}
                          placeholder={s.placeholder}
                          onChange={(e) => setTemplateValues((v) => ({ ...v, [s.label]: e.target.value }))}
                        />
                      </label>
                    ))}
                  </div>
                  <div className="ai-btn-row">
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => applyTemplate(false)}><Wand2 size={13} /> Replace prompt</button>
                    <button type="button" className="btn btn-sm" onClick={() => applyTemplate(true)}><Plus size={13} /> Append to prompt</button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTemplateId('')}>Cancel</button>
                  </div>
                </div>
              )}
            </div>

            <div className="ai-form-grid ai-form-top">
              <label className="field">
                <span className="ai-label">Title</span>
                <input
                  className="input input-sm"
                  type="text"
                  value={settings.title}
                  placeholder="Song title (optional)"
                  onChange={(e) => setField('title', e.target.value)}
                />
              </label>
              <label className="field ai-span-2">
                <span className="ai-label">Prompt / musical direction</span>
                <textarea
                  className="textarea ai-prompt-textarea"
                  rows={4}
                  value={settings.prompt}
                  placeholder={settings.mode === 'lyrics' ? 'Describe the sound, arrangement and mood. The lyric sheet is below.' : 'Describe the song: genre, instruments, energy, vocals, structure, mix…'}
                  onChange={(e) => setField('prompt', e.target.value)}
                />
                <span className="field-hint">
                  {settings.mode === 'custom' || settings.mode === 'lyrics'
                    ? 'The server prompt combines this text with the custom fields below.'
                    : 'This prompt is sent as written, plus any style tags.'}
                </span>
              </label>
            </div>

            <div className="ai-prompt-foot">
              <div className="ai-tags">
                <span className="ai-label">Style tags</span>
                <div className="ai-tag-list">
                  {settings.styleTags.map((tag) => (
                    <span key={tag} className="chip chip-removable ai-tag">
                      {tag}
                      <button type="button" className="chip-x" onClick={() => removeTag(tag)} aria-label={`Remove tag ${tag}`}><X size={10} /></button>
                    </span>
                  ))}
                  {!settings.styleTags.length && <span className="field-hint">No tags yet. Add short tags like "distorted bass" or "female vocal".</span>}
                </div>
                <div className="ai-tag-add">
                  <input
                    className="input input-sm"
                    type="text"
                    value={tagInput}
                    placeholder="Add a tag and press Enter"
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }}
                  />
                  <button type="button" className="btn btn-sm" onClick={addTag}><Plus size={13} /> Add</button>
                </div>
              </div>
              <div className="ai-prompt-actions">
                <button type="button" className="btn btn-sm" onClick={pushPromptToHistory} title="Save the current prompt to local prompt history"><Save size={13} /> Save prompt</button>
                <button
                  type="button"
                  className={`btn btn-sm btn-icon${favorites.includes(promptPreview.trim()) ? ' active' : ''}`}
                  onClick={() => toggleFavorite(promptPreview)}
                  title={favorites.includes(promptPreview.trim()) ? 'Remove prompt from favorites' : 'Add prompt to favorites'}
                  aria-label="Toggle prompt favorite"
                >
                  <Star size={14} />
                </button>
              </div>
            </div>

            <div className="ai-form-grid">
              <label className="field">
                <span className="ai-label">Duration</span>
                <select className="select input-sm" value={settings.durationSec} onChange={(e) => setField('durationSec', Number(e.target.value))}>
                  {AI.AI_DURATION_OPTIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                </select>
                {maxDuration > 0 && settings.durationSec > maxDuration && (
                  <span className="field-hint ai-warn-text">The provider limit is {maxDuration} sec. The request will use {effectiveDuration} sec.</span>
                )}
              </label>

              <label className="field">
                <span className="ai-label">Model</span>
                <select
                  className="select input-sm"
                  value={effectiveModel}
                  onChange={(e) => setField('model', e.target.value)}
                  disabled={!currentProvider || currentProvider.models.length === 0}
                >
                  {!currentProvider && <option value={settings.model}>{settings.model || 'Select a provider first'}</option>}
                  {currentProvider?.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
                {currentProvider && (
                  <span className="field-hint">Model list comes from the server provider adapter.</span>
                )}
              </label>

              <label className="field">
                <span className="ai-label">Seed</span>
                <input
                  className="input input-sm"
                  type="number"
                  min={0}
                  step={1}
                  value={settings.seed}
                  placeholder="Random if empty"
                  onChange={(e) => setField('seed', e.target.value)}
                />
              </label>

              <label className="field">
                <span className="ai-label">BPM</span>
                <input
                  className="input input-sm"
                  type="number"
                  min={30}
                  max={300}
                  value={settings.bpm}
                  onChange={(e) => setField('bpm', Math.max(30, Math.min(300, Number(e.target.value) || 110)))}
                />
              </label>

              <label className="field">
                <span className="ai-label">Key / scale</span>
                <select className="select input-sm" value={settings.keyScale} onChange={(e) => setField('keyScale', e.target.value)}>
                  {!KEY_OPTIONS.includes(settings.keyScale) && <option value={settings.keyScale}>{settings.keyScale || 'Auto'}</option>}
                  {KEY_OPTIONS.map((k) => <option key={k} value={k}>{k.replace(/\b\w/g, (c) => c.toUpperCase())}</option>)}
                </select>
              </label>

              <label className="field">
                <span className="ai-label">Time signature</span>
                <select className="select input-sm" value={settings.timeSignature} onChange={(e) => setField('timeSignature', e.target.value)}>
                  <option value="auto">Auto</option>
                  {MP_TIME_SIGNATURES.map(([n, d]) => (
                    <option key={`${n}/${d}`} value={`${n}/${d}`}>{n}/{d}</option>
                  ))}
                </select>
              </label>

              <label className="field ai-check-field">
                <span className="ai-label">Instrumental</span>
                <label className="ai-check">
                  <input
                    type="checkbox"
                    checked={settings.instrumental || settings.mode === 'instrumental'}
                    disabled={settings.mode === 'instrumental'}
                    onChange={(e) => setField('instrumental', e.target.checked)}
                  />
                  <span>No vocals</span>
                </label>
              </label>

              {(settings.mode === 'extend' || settings.mode === 'remake') && (
                <label className="field ai-span-2">
                  <span className="ai-label">Source audio asset</span>
                  <select
                    className="select input-sm"
                    value={settings.sourceAssetId}
                    onChange={(e) => setField('sourceAssetId', e.target.value)}
                  >
                    <option value="">Choose an audio asset…</option>
                    {audioAssets.map((a) => (
                      <option key={a.id} value={a.id}>{a.name || a.id}</option>
                    ))}
                  </select>
                  <span className="field-hint">Pick a generated track, a recording or an uploaded asset from the library.</span>
                </label>
              )}
            </div>

            {(settings.mode === 'custom' || settings.mode === 'lyrics') && (
              <div className="ai-custom-fields">
                <div className="ai-subhead">
                  <span>Custom direction</span>
                  <span className="badge">Used in prompt</span>
                </div>
                <div className="ai-form-grid">
                  <label className="field">
                    <span className="ai-label">Genre</span>
                    <input
                      className="input input-sm"
                      type="text"
                      list="ai-genre-list"
                      value={settings.genre}
                      placeholder="e.g. Industrial techno"
                      onChange={(e) => setField('genre', e.target.value)}
                    />
                    <datalist id="ai-genre-list">{AI.AI_GENRE_PRESETS.map((g) => <option key={g} value={g} />)}</datalist>
                  </label>
                  <label className="field">
                    <span className="ai-label">Subgenre</span>
                    <input className="input input-sm" type="text" value={settings.subgenre} placeholder="e.g. Acid warehouse" onChange={(e) => setField('subgenre', e.target.value)} />
                  </label>
                  <label className="field">
                    <span className="ai-label">Mood</span>
                    <input
                      className="input input-sm"
                      type="text"
                      list="ai-mood-list"
                      value={settings.mood}
                      placeholder="e.g. Haunting"
                      onChange={(e) => setField('mood', e.target.value)}
                    />
                    <datalist id="ai-mood-list">{AI.AI_MOOD_PRESETS.map((g) => <option key={g} value={g} />)}</datalist>
                  </label>
                  <label className="field">
                    <span className="ai-label">Energy</span>
                    <select className="select input-sm" value={settings.energy} onChange={(e) => setField('energy', e.target.value)}>
                      {AI.AI_ENERGY_LEVELS.map((x) => <option key={x} value={x}>{x}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span className="ai-label">Vocal type</span>
                    <select className="select input-sm" value={settings.vocalType} onChange={(e) => setField('vocalType', e.target.value)}>
                      {VOCAL_TYPES.map((x) => <option key={x} value={x}>{x}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span className="ai-label">Vocal gender</span>
                    <select className="select input-sm" value={settings.vocalGender} onChange={(e) => setField('vocalGender', e.target.value)}>
                      {AI.AI_VOCAL_GENDERS.map((x) => <option key={x} value={x}>{x}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span className="ai-label">Vocal intensity</span>
                    <select className="select input-sm" value={settings.vocalIntensity} onChange={(e) => setField('vocalIntensity', e.target.value)}>
                      {AI.AI_VOCAL_INTENSITIES.map((x) => <option key={x} value={x}>{x}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span className="ai-label">Vocal style</span>
                    <input
                      className="input input-sm"
                      type="text"
                      list="ai-vocal-style-list"
                      value={settings.vocalStyle}
                      placeholder="Singing, Rap, Spoken word…"
                      onChange={(e) => setField('vocalStyle', e.target.value)}
                    />
                    <datalist id="ai-vocal-style-list">{AI.AI_VOCAL_STYLES.map((x) => <option key={x} value={x} />)}</datalist>
                  </label>
                  <label className="field">
                    <span className="ai-label">Language</span>
                    <select className="select input-sm" value={settings.language} onChange={(e) => setField('language', e.target.value)}>
                      {AI.AI_LANGUAGES.map((x) => <option key={x} value={x}>{x}</option>)}
                    </select>
                  </label>
                  <label className="field ai-span-2">
                    <span className="ai-label">Instrumentation</span>
                    <input
                      className="input input-sm"
                      type="text"
                      list="ai-instrument-list"
                      value={settings.instrumentation}
                      placeholder="e.g. Distorted bass, analog saw lead, 808 kick"
                      onChange={(e) => setField('instrumentation', e.target.value)}
                    />
                    <datalist id="ai-instrument-list">{AI.AI_INSTRUMENT_PRESETS.map((g) => <option key={g} value={g} />)}</datalist>
                  </label>
                  <label className="field">
                    <span className="ai-label">Production style</span>
                    <input
                      className="input input-sm"
                      type="text"
                      list="ai-production-list"
                      value={settings.productionStyle}
                      placeholder="e.g. Club mastering"
                      onChange={(e) => setField('productionStyle', e.target.value)}
                    />
                    <datalist id="ai-production-list">{AI.AI_PRODUCTION_PRESETS.map((g) => <option key={g} value={g} />)}</datalist>
                  </label>
                  <label className="field">
                    <span className="ai-label">Structure</span>
                    <input
                      className="input input-sm"
                      type="text"
                      value={settings.structure}
                      placeholder="Intro, Verse, Chorus, Bridge, Outro"
                      onChange={(e) => setField('structure', e.target.value)}
                    />
                  </label>
                  <label className="field ai-span-3">
                    <span className="ai-label">Musical direction</span>
                    <textarea
                      className="textarea ai-direction-textarea"
                      rows={2}
                      value={settings.musicalDirection}
                      placeholder="Extra notes for the provider: dynamics, references, what to avoid…"
                      onChange={(e) => setField('musicalDirection', e.target.value)}
                    />
                  </label>
                </div>
                <div className="ai-section-picks">
                  <span className="ai-label">Song sections to include</span>
                  <div className="ai-chip-row">
                    {AI.AI_SONG_SECTIONS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        className={`chip${settings.includeSections.includes(sec) ? ' active' : ''}`}
                        onClick={() => toggleSection(sec)}
                        aria-pressed={settings.includeSections.includes(sec)}
                      >
                        {sec}
                      </button>
                    ))}
                  </div>
                  {settings.includeSections.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setField('includeSections', AI.AI_SONG_SECTIONS.filter((s) => settings.includeSections.includes(s)))}
                      title="Order the selected sections to match the song section list"
                    >
                      Sort selected sections
                    </button>
                  )}
                </div>
                {!settings.prompt.trim() && (
                  <div className="field-hint">
                    The fields above are combined into the prompt by the {AI.AI_MODE_LABELS[settings.mode].label} builder.
                  </div>
                )}
              </div>
            )}

            {(settings.mode === 'custom' || settings.mode === 'lyrics') && (
              <div className="ai-lyrics">
                <div className="ai-subhead">
                  <span className="row gap-6"><Wand2 size={13} className="accent" /> Lyrics</span>
                  <span className="badge">Local helper tools · rule-based</span>
                </div>

                <textarea
                  className="textarea ai-lyrics-textarea"
                  rows={9}
                  value={settings.lyrics}
                  placeholder={settings.mode === 'lyrics' ? 'Paste or write your lyric sheet with [Verse], [Chorus] tags…' : 'Optional lyric sheet for the song…'}
                  onChange={(e) => setField('lyrics', e.target.value)}
                />

                <div className="ai-btn-row">
                  <button type="button" className="btn btn-primary btn-sm" onClick={handleWriteLyrics}><Wand2 size={13} /> Write lyrics</button>
                  <button type="button" className="btn btn-sm" onClick={() => handleAdlibs()}><Plus size={13} /> Add ad-libs</button>
                  <button type="button" className="btn btn-sm" onClick={handleArrangement}><ListMusic size={13} /> Vocal arrangement</button>
                </div>

                <div className="ai-rewrite-row">
                  <span className="field-hint">Rewrite:</span>
                  {REWRITE_STYLES.map((r) => (
                    <button key={r.id} type="button" className="btn btn-ghost btn-sm" onClick={() => handleRewrite(r.id)}>{r.label}</button>
                  ))}
                </div>

                <div className="ai-lyric-tools">
                  <div className="ai-lyric-tool">
                    <span className="ai-label">Insert section prompt</span>
                    <div className="ai-chip-row">
                      {AI.AI_SONG_SECTIONS.map((sec) => (
                        <button key={sec} type="button" className="chip ai-small-chip" onClick={() => insertSection(sec)} title={AI.buildSectionPrompt(sec)}>
                          + {sec}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="ai-lyric-tool">
                    <span className="ai-label">Rhyme finder</span>
                    <div className="ai-inline-row">
                      <input
                        className="input input-sm"
                        type="text"
                        value={rhymeWord}
                        placeholder="Type a word, e.g. night"
                        onChange={(e) => setRhymeWord(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); findRhymes(); } }}
                      />
                      <button type="button" className="btn btn-sm" onClick={findRhymes}>Find rhymes</button>
                    </div>
                    {rhymes.length > 0 && (
                      <div className="ai-chip-row ai-rhyme-list">
                        {rhymes.map((w) => (
                          <button key={w} type="button" className="chip ai-small-chip" onClick={() => appendRhyme(w)} title={`Append "${w}" to lyrics`}>
                            {w} <Plus size={10} />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {adlibs.length > 0 && (
                  <div className="ai-helper-result">
                    <span className="ai-label">Suggested ad-libs</span>
                    <div className="ai-chip-row">
                      {adlibs.map((a) => <span key={a} className="chip ai-small-chip">{a}</span>)}
                    </div>
                  </div>
                )}

                {arrangement.length > 0 && (
                  <div className="ai-helper-result">
                    <span className="ai-label">Vocal arrangement advice</span>
                    <ul className="ai-advice-list">
                      {arrangement.map((row, i) => (
                        <li key={`${row.section}-${i}`}><strong>{row.section}:</strong> {row.suggestion}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="field-hint">
                  These lyric helpers are deterministic rule-based tools built into MODUS, not AI models. Provider output quality depends on the selected provider and model.
                </div>
              </div>
            )}

            {blockers.length > 0 && (
              <div className="ai-blockers" role="status">
                <div className="row gap-6"><AlertTriangle size={14} /><strong>Generation is not ready</strong></div>
                <ul>
                  {blockers.map((b, i) => <li key={i}>{b}</li>)}
                </ul>
              </div>
            )}

            <div className="ai-generate-row">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={() => void handleGenerate()}
                disabled={!canGenerate || generating}
              >
                <Sparkles size={16} /> {generating ? 'Generating…' : `Generate with ${currentProvider ? currentProvider.name : 'provider'}`}
              </button>
              {generating && (
                <div className="ai-progress">
                  <div className="ai-progress-bar"><div className="ai-progress-fill" style={{ width: `${Math.max(2, Math.min(100, genProgress))}%` }} /></div>
                  <span className="field-hint ai-progress-label">{genStage || 'Working…'} {genProgress > 0 ? `${Math.round(genProgress)}%` : ''}</span>
                </div>
              )}
              {!generating && canGenerate && currentProvider && (
                <span className="field-hint ai-inline-hint">
                  Sends a real request to {currentProvider.name} using {effectiveModel}. Duration {effectiveDuration}s.
                </span>
              )}
            </div>

            {genError && (
              <div className="ai-error-box" role="alert">
                <AlertTriangle size={14} />
                <div><strong>Generation failed.</strong> {genError}</div>
              </div>
            )}

            {generatedTracks.length > 0 && (
              <div className="ai-results">
                <div className="ai-subhead">
                  <span className="row gap-6"><Music2 size={14} className="accent" /> Generated tracks this session</span>
                  <span className="badge">{generatedTracks.length}</span>
                </div>
                {generatedTracks.map((track) => (
                  <div key={track.asset.id} className="ai-track-card">
                    <div className="ai-track-head">
                      <div className="grow">
                        <div className="ai-track-title">{track.title}</div>
                        <div className="field-hint">
                          {track.meta || 'Generated audio'}
                          {track.asset.id === generatedTracks[0].asset.id && genMeta ? '' : ''}
                        </div>
                      </div>
                      <a className="btn btn-ghost btn-sm btn-icon" href={`/api/assets/${encodeURIComponent(track.asset.id)}/download`} title="Download audio" aria-label="Download audio">
                        <Download size={14} />
                      </a>
                    </div>
                    <audio className="ai-audio" controls preload="none" src={audioUrl(track.asset.id)} />
                    <div className="ai-track-actions">
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleAddToDaw(track.asset, 'audio', track.title)}>
                        <Play size={12} /> Add to DAW
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => void handleAddToDaw(track.asset, 'riff', track.title)} title="Import the audio as a riff clip on the selected track">
                        <Music2 size={12} /> Add riff
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => handleOpenStemsFor(track.asset.id, track.title)}>
                        <Scissors size={12} /> Separate stems
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => handleVariation(track)} title="Load this track as the source for Extend / variation">
                        <ChevronUp size={12} /> Make variation
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {generatedTracks.length === 0 && !generating && (
              <div className="ai-empty">
                No tracks generated in this session yet. Finished audio appears here with players and DAW import buttons.
              </div>
            )}
          </section>
        </>
      )}

      {section === 'stems' && (
        <section className="studio-panel ai-panel">
          <div className="ai-subhead">
            <span className="row gap-6"><Scissors size={15} className="accent" /> Stem Separation</span>
            <span className="badge">Real provider job</span>
          </div>
          <div className="field-hint">
            Separate an existing recording into stems with ElevenLabs, Replicate (Demucs) or a local Demucs install. Results are saved as new library assets and can be sent to the DAW as audio tracks. Stem quality depends on the source mix and model.
          </div>

          <div className="ai-form-grid ai-stem-form">
            <label className="field ai-span-2">
              <span className="ai-label">Source audio asset</span>
              <select
                className="select input-sm"
                value={stemSourceId}
                onChange={(e) => { setStemSourceId(e.target.value); setStemExtraName(''); }}
              >
                {stemSourceOptions.length === 0 && <option value="">No audio assets available</option>}
                {stemSourceOptions.map((a) => (
                  <option key={a.id} value={a.id}>{a.name || a.id}</option>
                ))}
              </select>
              <span className="field-hint">Choose a generated track, recording or library audio asset.</span>
            </label>

            <label className="field">
              <span className="ai-label">Stem provider</span>
              <select className="select input-sm" value={stemProvider} onChange={(e) => setStemProvider(e.target.value)}>
                <option value="auto">Auto (best ready provider)</option>
                {stemProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}{p.configured && p.enabled ? '' : ' — not ready'}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="ai-btn-row">
            <button type="button" className="btn btn-sm" onClick={() => void api.reloadLibrary()} title="Reload audio assets from the library">
              <RefreshCw size={13} /> Refresh library assets
            </button>
            <button type="button" className="btn btn-sm" onClick={openStemProviderSettings}>
              <Settings2 size={13} /> Stem provider settings
            </button>
            {stemItems.length > 0 && (
              <span className="badge" title={stemSourceOptions.find((a) => a.id === stemSourceId)?.name || ''}>
                Source: {shortText(stemSourceOptions.find((a) => a.id === stemSourceId)?.name || 'none', 28)}
              </span>
            )}
          </div>

          {stemSourceOptions.length === 0 && (
            <div className="info-note ai-note">
              <Info size={15} className="info-icon" />
              <div>No audio assets yet. Generate a track in the Create tab, record in the DAW, or upload audio to the library. Then press Refresh library assets.</div>
            </div>
          )}

          {stemBlockers.length > 0 && (
            <div className="ai-blockers" role="status">
              <div className="row gap-6"><AlertTriangle size={14} /><strong>Stem separation is not ready</strong></div>
              <ul>
                {stemBlockers.map((b, i) => <li key={i}>{b}</li>)}
              </ul>
            </div>
          )}

          <div className="ai-generate-row">
            <button type="button" className="btn btn-primary btn-lg" onClick={() => void handleRunStems()} disabled={!canRunStems || stemRunning}>
              <Scissors size={15} /> {stemRunning ? 'Separating stems…' : 'Separate stems'}
            </button>
            {stemRunning && (
              <div className="ai-progress">
                <div className="ai-progress-bar"><div className="ai-progress-fill" style={{ width: `${Math.max(2, Math.min(100, stemProgress))}%` }} /></div>
                <span className="field-hint ai-progress-label">Running stem separation… {stemProgress > 0 ? `${Math.round(stemProgress)}%` : ''}</span>
              </div>
            )}
          </div>

          {stemError && (
            <div className="ai-error-box" role="alert">
              <AlertTriangle size={14} />
              <div><strong>Stem separation failed.</strong> {stemError}</div>
            </div>
          )}

          {stemItems.length > 0 && (
            <div className="ai-results">
              <div className="ai-subhead">
                <span className="row gap-6"><Scissors size={14} className="accent" /> Separated stems ({stemItems.length})</span>
                <div className="row gap-6">
                  {stemEngine && <span className="badge">{stemEngine}</span>}
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleAddAllStems()} disabled={stemAddingAll}>
                    <Plus size={13} /> {stemAddingAll ? 'Adding…' : 'Add all stems to DAW'}
                  </button>
                </div>
              </div>
              {stemItems.map((item, idx) => (
                <div key={`${item.asset.id}-${idx}`} className="ai-track-card">
                  <div className="ai-track-head">
                    <div className="grow">
                      <div className="ai-track-title">{item.name}</div>
                      <div className="field-hint">{item.asset.name || 'Stem audio'}</div>
                    </div>
                    <a className="btn btn-ghost btn-sm btn-icon" href={`/api/assets/${encodeURIComponent(item.asset.id)}/download`} title="Download stem" aria-label="Download stem">
                      <Download size={14} />
                    </a>
                  </div>
                  <audio className="ai-audio" controls preload="none" src={audioUrl(item.asset.id)} />
                  <div className="ai-track-actions">
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleAddToDaw(item.asset, 'stems', item.name)}>
                      <Play size={12} /> Add to DAW
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => handleOpenStemsFor(item.asset.id, item.name)}>
                      <Scissors size={12} /> Separate this stem again
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {stemItems.length === 0 && !stemRunning && stemSourceOptions.length > 0 && (
            <div className="ai-empty">
              No stems separated yet in this session. Pick a source and provider above, then press Separate stems.
            </div>
          )}
        </section>
      )}

      {section === 'history' && (
        <>
          <section className="studio-panel ai-panel">
            <div className="ai-subhead">
              <span className="row gap-6"><Save size={14} className="accent" /> Saved generation presets</span>
              <span className="badge">This browser</span>
            </div>
            <div className="field-hint">Save the full generation form (provider, mode, prompt, lyrics and all custom fields) and load it later.</div>
            <div className="ai-inline-row ai-preset-save">
              <input
                className="input input-sm"
                type="text"
                value={presetName}
                placeholder={settings.title ? `Preset name (default: ${settings.title})` : 'Preset name'}
                onChange={(e) => setPresetName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); savePreset(); } }}
              />
              <button type="button" className="btn btn-primary btn-sm" onClick={savePreset}><Save size={13} /> Save current settings</button>
            </div>
            {savedList.length === 0 ? (
              <div className="field-hint">No saved generation presets yet.</div>
            ) : (
              <div className="ai-list">
                {savedList.map((s) => (
                  <div key={s.name} className="ai-list-row">
                    <div className="grow">
                      <div className="ai-list-title">{s.name}</div>
                      <div className="field-hint">
                        {AI.AI_MODE_LABELS[s.settings.mode]?.label || s.settings.mode} · {providers.find((p) => p.id === s.settings.providerId)?.name || s.settings.providerId} · {fmtWhen(s.savedAt)}
                      </div>
                    </div>
                    <button type="button" className="btn btn-sm" onClick={() => loadPreset(s)}>Load</button>
                    <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={() => removePreset(s.name)} title="Delete preset" aria-label={`Delete preset ${s.name}`}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="studio-panel ai-panel">
            <div className="ai-subhead">
              <span className="row gap-6"><Clock3 size={14} className="accent" /> Prompt history &amp; favorites</span>
              <span className="badge">This browser</span>
            </div>
            {favorites.length > 0 && (
              <div className="ai-helper-result">
                <span className="ai-label">Favorite prompts</span>
                <div className="ai-chip-row">
                  {favorites.map((f) => (
                    <button key={f} type="button" className="chip ai-small-chip" onClick={() => restorePrompt({ text: f })} title={f}>
                      <Star size={11} /> {shortText(f, 52)}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {promptHistory.length === 0 ? (
              <div className="field-hint">No prompt history yet. Prompts are saved locally when you generate or press Save prompt.</div>
            ) : (
              <>
                <div className="ai-list">
                  {promptHistory.slice(0, 25).map((h) => (
                    <div key={h.id} className="ai-list-row">
                      <button
                        type="button"
                        className={`btn btn-ghost btn-sm btn-icon${favorites.includes(h.text) ? ' active' : ''}`}
                        onClick={() => toggleFavorite(h.text)}
                        title={favorites.includes(h.text) ? 'Remove from favorites' : 'Add to favorites'}
                        aria-label="Toggle favorite prompt"
                      >
                        <Star size={13} />
                      </button>
                      <button type="button" className="ai-history-text grow" onClick={() => restorePrompt(h)} title="Click to restore this prompt">
                        <span className="ai-list-title">{h.title || shortText(h.text, 70)}</span>
                        <span className="field-hint">{h.mode ? `${AI.AI_MODE_LABELS[h.mode]?.label || h.mode} · ` : ''}{fmtWhen(h.at)} — {shortText(h.text, 130)}</span>
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => restorePrompt(h)}>Restore</button>
                    </div>
                  ))}
                </div>
                <div className="ai-btn-row">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={clearHistory}><Trash2 size={13} /> Clear history</button>
                </div>
              </>
            )}
            <div className="field-hint">Prompt history, favorites and saved presets are stored in this browser only. Nothing is sent to a provider until you press Generate.</div>
          </section>

          <section className="studio-panel ai-panel">
            <div className="ai-subhead">
              <span className="row gap-6"><ListMusic size={14} className="accent" /> Server AI history</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refreshProviders(true)} disabled={providersLoading}>
                <RefreshCw size={12} /> Refresh
              </button>
            </div>
            <div className="field-hint">Recent AI generation and stem jobs recorded by the MODUS server. Keys stay on the server; only job summaries are shown here.</div>
            {history.length === 0 ? (
              <div className="field-hint">No AI jobs recorded on the server yet.</div>
            ) : (
              <div className="ai-list">
                {history.map((h) => {
                  const statusCls = h.status === 'done' ? 'badge badge-green' : h.status === 'failed' ? 'badge badge-red' : 'badge badge-amber';
                  const asset = audioAssets.find((a) => a.id === h.assetId) || { id: h.assetId, name: h.title || 'AI Track', kind: 'audio' };
                  return (
                    <div key={h.id} className="ai-history-card">
                      <div className="ai-list-row">
                        <div className="grow">
                          <div className="ai-list-title">{h.title || 'AI job'}</div>
                          <div className="field-hint">
                            {historyProviderName(h.provider)} · {h.mode === 'stems' ? 'Stems' : (AI.AI_MODE_LABELS[h.mode as AiMusicMode]?.label || h.mode)} · {fmtWhen(h.at)}
                          </div>
                          {h.prompt && <div className="field-hint ai-history-prompt">{shortText(h.prompt, 160)}</div>}
                          {h.error && <div className="ai-history-error">{shortText(h.error, 220)}</div>}
                        </div>
                        <span className={statusCls}>{h.status}</span>
                      </div>
                      {h.assetId && h.status === 'done' && (
                        <div className="ai-history-asset">
                          <audio className="ai-audio" controls preload="none" src={audioUrl(h.assetId)} />
                          <div className="ai-track-actions">
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleAddToDaw(asset, 'audio', h.title)}>
                              <Play size={12} /> Add to DAW
                            </button>
                            <button type="button" className="btn btn-sm" onClick={() => handleOpenStemsFor(h.assetId, h.title || 'Generated audio')}>
                              <Scissors size={12} /> Separate stems
                            </button>
                            <a className="btn btn-sm" href={`/api/assets/${encodeURIComponent(h.assetId)}/download`}>
                              <Download size={12} /> Download
                            </a>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
