import { analyzeMediaSignals, type MediaSignals } from './media';
import { llmConfigured, getLlmStatus } from './ai';
import { getSetting } from './db';
import {
  CONTENT_PROFILES, getClipperSettings, getGameProfile, getClipTranscript,
  analyzeChatLog, DIMENSION_KEYS, type ChatAnalysis, type ClipperSettings, type ContentProfile,
  type DimensionScores, type GameProfile, type TranscriptData, type ChatEvent,
} from './clipperPro';
import {
  generateSignalCandidates, generateKeywordCandidates, findTranscriptMomentsWithLLM, mergeCandidates,
  attachChatEvents, refineBoundaries, type Candidate, type SpeechLLMInfo,
} from './clipperDetect';
import {
  scoreCandidate, enrichCandidatesWithVision, resolveCategory, finalizeCandidateText, buildSuggestions,
  formatDimensionsForStorage, type ScoreResult, type VisionEnrichSummary,
} from './clipperScore';
import { getPreferenceProfile, type PreferenceProfile } from './clipperLearning';

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export type ClipperAnalyzeOptions = {
  gameProfile?: string; profile?: string; contentProfile?: string; contentType?: string;
  count?: number; minDur?: number; maxDur?: number; durationPreset?: string | number;
  speech?: boolean; forceSpeech?: boolean; vision?: boolean; llmTranscript?: boolean;
  chatText?: string; chatStartOffset?: number;
  excludeCategories?: string[]; excludeRanges?: any;
  preMargin?: number; postMargin?: number;
  weights?: Partial<Record<string, number>>;
  maxLlmChunks?: number;
};

export type ClipperMomentOut = {
  start: number; end: number; score: number; tags: string[]; title: string; rank: number;
  classification: string; category: string; summary: string; quote: string;
  dimensions: Record<string, number>; reasons: string[]; evidence: { type: string; text: string; time?: number }[];
  suggestions: { title: string; description: string; hashtags: string[]; template: string; aspect: string };
  source: string; profile: string; contentProfile: string; preferenceAdjustment: number;
  boundaryNotes: string[];
};

export type ClipperAnalyzeResult = {
  duration: number;
  events: { time: number; energy: number; scene: number; speech: number; motion: number }[];
  stats: MediaSignals['stats'];
  moments: ClipperMomentOut[];
  engine: string;
  vision: VisionEnrichSummary;
  transcript: {
    available: boolean; cached: boolean; language: string; engine: string; segments: number; words: number;
    wordsAvailable: boolean; note: string; speechLlm: SpeechLLMInfo | null; keywordCandidates: number;
  };
  chat: ChatAnalysis & { attached: number; ignored: number };
  gameProfile: { id: string; name: string; category: string; description: string };
  contentProfile: { id: string; label: string; description: string; weights: Record<string, number> };
  thresholds: ClipperSettings['thresholds'];
  learningEnabled: boolean;
  warnings: string[];
  gameGuess: { name: string; confidence: number } | null;
  pipeline: { signalCandidates: number; speechCandidates: number; keywordCandidates: number; merged: number; totalBeforeCap: number; skippedExcluded: number; visionExamined: number; visionSkipped: number };
};

function fmtClock(sec: number) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

function parseTimeToken(raw: string): number | null {
  const s = raw.trim();
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
  const parts = s.split(':').map(Number);
  if (parts.length < 2 || parts.length > 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0] * 3600 + parts[1] * 60 + parts[2];
}

export function parseExcludeRanges(raw: any): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  const push = (a: number | null, b: number | null) => {
    if (a === null || b === null) return;
    const start = Math.max(0, Math.min(a, b)), end = Math.max(a, b);
    if (end > start + 0.1) out.push({ start, end });
  };
  if (Array.isArray(raw)) {
    for (const item of raw.slice(0, 100)) {
      if (item && typeof item === 'object') push(Number(item.start), Number(item.end));
      else if (typeof item === 'string') out.push(...parseExcludeRanges(item));
    }
  } else if (typeof raw === 'string' && raw.trim()) {
    for (const piece of raw.split(/[,;\n]+/)) {
      const m = piece.trim().match(/^([\d:.]+)\s*[-–—to]+\s*([\d:.]+)$/i);
      if (m) push(parseTimeToken(m[1]), parseTimeToken(m[2]));
      // Single timestamps like "12:00" are treated as invalid range markers and skipped.
    }
  }
  return out;
}

function overlapsRange(c: Candidate, ranges: { start: number; end: number }[]): boolean {
  for (const r of ranges) {
    const overlap = Math.max(0, Math.min(c.end, r.end) - Math.max(c.start, r.start));
    const center = (c.start + c.end) / 2;
    if ((center >= r.start && center <= r.end) || overlap >= Math.max(1, (c.end - c.start) * 0.4)) return true;
  }
  return false;
}

type Scored = { c: Candidate; res: ScoreResult };

function scoreAll(
  cands: Candidate[], content: ContentProfile, game: GameProfile, thresholds: ClipperSettings['thresholds'],
  prefs: PreferenceProfile, learningEnabled: boolean, assetName: string,
): Scored[] {
  return cands.map((c) => {
    const category = resolveCategory(c, content, game);
    const adj = learningEnabled && prefs.adjustments[category] ? prefs.adjustments[category] : null;
    const res = scoreCandidate(c, content, game, { thresholds, adjustment: adj, assetName });
    return { c, res };
  });
}

export async function runClipperAnalysis(asset: any, opts: ClipperAnalyzeOptions, userId: string | null): Promise<ClipperAnalyzeResult> {
  const warnings: string[] = [];
  const duration = Number(asset?.meta?.duration || 0) || 0;
  if (!asset?.path) throw new Error('Recording file is missing from the asset.');
  const signals = await analyzeMediaSignals(asset.path, { includeBeats: false });
  const totalDuration = signals.duration;

  const settings = getClipperSettings(userId);
  const thresholds = { ...settings.thresholds };
  const contentId = String(opts.contentProfile || opts.contentType || 'universal').toLowerCase();
  const contentBase = CONTENT_PROFILES[contentId] || CONTENT_PROFILES.universal;
  const content: ContentProfile = { ...contentBase, weights: { ...contentBase.weights } };
  const game = getGameProfile(opts.gameProfile || opts.profile || 'universal');
  const count = clamp(Math.floor(Number(opts.count ?? 5)) || 5, 1, 30);
  const gameMin = game.category === 'game' && game.id !== 'universal' ? Number(game.config.minDuration) : NaN;
  const gameMax = game.category === 'game' && game.id !== 'universal' ? Number(game.config.maxDuration) : NaN;
  const defaultMin = Number.isFinite(gameMin) && gameMin > 0 ? gameMin : content.minDuration;
  const defaultMax = Number.isFinite(gameMax) && gameMax > 0 ? gameMax : content.maxDuration;
  const minDurRaw = clamp(Number(opts.minDur ?? defaultMin) || 8, 3, 60);
  const maxDurRaw = clamp(Number(opts.maxDur ?? Math.max(defaultMin, defaultMax)) || 18, 3, 300);
  const minDur = Math.min(minDurRaw, maxDurRaw);
  const maxDur = Math.max(minDurRaw, maxDurRaw);
  const presetRaw = opts.durationPreset;
  const presetNum = typeof presetRaw === 'number' ? presetRaw : (typeof presetRaw === 'string' && /^\d+$/.test(presetRaw) ? Number(presetRaw) : null);
  const fixedPreset = presetNum && presetNum >= 3 && presetNum <= 300 ? presetNum : null;
  const contextMin = fixedPreset ? Math.max(3, fixedPreset - 3) : minDur;
  const contextMax = fixedPreset ? Math.min(300, fixedPreset + 5) : maxDur;
  const contentMarginDefault = game.category === 'game' && game.id !== 'universal' ? { pre: game.config.preMargin ?? 3, post: game.config.postMargin ?? 5 } : { pre: content.preMargin, post: content.postMargin };
  const preMarginOverride = opts.preMargin !== undefined && opts.preMargin !== null && Number.isFinite(Number(opts.preMargin));
  const postMarginOverride = opts.postMargin !== undefined && opts.postMargin !== null && Number.isFinite(Number(opts.postMargin));
  const preMargin = preMarginOverride ? clamp(Number(opts.preMargin), 0, 15) : contentMarginDefault.pre;
  const postMargin = postMarginOverride ? clamp(Number(opts.postMargin), 0, 15) : contentMarginDefault.post;
  const desiredDefault = fixedPreset || clamp(Math.round((minDur + maxDur) / 2), minDur, maxDur);
  // Custom weights from a request or a recognition pack override the content profile.
  if (opts.weights && typeof opts.weights === 'object') {
    for (const k of DIMENSION_KEYS) {
      const v = Number((opts.weights as any)[k]);
      if (Number.isFinite(v)) content.weights[k] = content.weights[k] * 0.4 + clamp(v, 0, 5) * 0.6;
    }
    const tot = DIMENSION_KEYS.reduce((s, k) => s + content.weights[k], 0) || 1;
    for (const k of DIMENSION_KEYS) content.weights[k] = content.weights[k] / tot;
  }
  void duration;

  // 1) Speech: Whisper transcript cache, then optional LLM transcript scan.
  let transcript: TranscriptData | null = null;
  let transcriptNote = '';
  let speechLlm: SpeechLLMInfo | null = null;
  let keywordCandidates = 0;
  if (opts.speech === false) {
    transcriptNote = 'Speech analysis was off for this run. No transcript, quotes or speech-based scores were used.';
  } else {
    const wurl = (getSetting('whisper_url') || '').trim();
    if (!wurl) {
      transcriptNote = 'No Whisper endpoint is configured, so no transcript, quotes or speech-based scores were used. Add a local Whisper-compatible server in Settings → Connectors.';
      warnings.push('Speech analysis skipped: no Whisper endpoint is configured.');
    } else {
      try {
        transcript = await getClipTranscript(asset, { force: Boolean(opts.forceSpeech) });
      } catch (e: any) {
        transcriptNote = `Speech analysis failed: ${String(e?.message || e).slice(0, 220)}. Signal analysis still ran.`;
        warnings.push(transcriptNote);
      }
    }
  }

  const cfg = llmConfigured();
  if (transcript) {
    const parts: string[] = [];
    parts.push(`Whisper (${transcript.engine}${transcript.cached ? ', cached' : ''}) returned ${transcript.segments.length} segment${transcript.segments.length === 1 ? '' : 's'} and ${transcript.words.length} word timing${transcript.words.length === 1 ? '' : 's'}${transcript.wordsAvailable ? '' : ' (no word-level timings; caption fallback uses segment timing)'}.`);
    if (cfg.ready && opts.llmTranscript !== false) {
      let llmStatusReachable = true;
      try { const st = await getLlmStatus(); llmStatusReachable = Boolean(st.reachable); } catch { llmStatusReachable = false; }
      if (llmStatusReachable) {
        try {
          const found = await findTranscriptMomentsWithLLM(transcript, content, game, signals, { desiredDuration: desiredDefault, maxChunks: Number(opts.maxLlmChunks) || 18 });
          speechLlm = found.info;
          parts.push(found.info.used
            ? `Speech model (${found.info.model}) scanned ${found.info.chunksScanned} of ${found.info.chunksTotal} transcript windows and proposed ${found.info.momentsFound} spoken moment${found.info.momentsFound === 1 ? '' : 's'}. ${found.info.coverageNote}`
            : `Speech model (${found.info.model}) returned no spoken moments.${found.info.error ? ` Error: ${found.info.error}` : ''} ${found.info.coverageNote}`);
          if (found.info.error) warnings.push(`Speech model scan: ${found.info.error}`);
          if (found.info.chunksScanned < found.info.chunksTotal) warnings.push(`Speech model covered ${found.info.chunksScanned} of ${found.info.chunksTotal} transcript windows. Keyword rules covered the full transcript.`);
          transcript = { ...transcript };
          (transcript as any).__llmMoments = found.moments;
        } catch (e: any) {
          speechLlm = { requested: true, used: false, model: cfg.model, chunksTotal: 0, chunksScanned: 0, momentsFound: 0, failed: 1, error: String(e?.message || e).slice(0, 220), coverageNote: '' };
          warnings.push(`Speech model scan failed: ${speechLlm.error}. Keyword rules were still used.`);
          parts.push(`Speech model scan failed: ${speechLlm.error}. Keyword rules were still used.`);
        }
      } else {
        speechLlm = { requested: true, used: false, model: cfg.model, chunksTotal: 0, chunksScanned: 0, momentsFound: 0, failed: 1, error: 'The configured LLM endpoint is not reachable.', coverageNote: '' };
        warnings.push('Speech model scan skipped: the configured LLM endpoint is not reachable. Keyword rules were used instead.');
        parts.push('The configured LLM endpoint was not reachable, so speech moments use keyword rules only (not model judgement).');
      }
    } else if (opts.llmTranscript !== false) {
      speechLlm = { requested: false, used: false, model: '', chunksTotal: 0, chunksScanned: 0, momentsFound: 0, failed: 0, error: 'No local LLM endpoint is configured.', coverageNote: '' };
      parts.push('No local LLM endpoint is configured, so speech moments use keyword rules only. Keyword hits are not humour or story understanding.');
      warnings.push('No local LLM endpoint: speech analysis used keyword rules only.');
    }
    transcriptNote = parts.join(' ');
  }

  // 2) Chat log intelligence (optional, parsed from real pasted/uploaded text).
  const chatRaw = analyzeChatLog(String(opts.chatText || ''), {
    duration: totalDuration, startOffset: Number(opts.chatStartOffset) || 0,
    recordedAt: asset.meta?.recordedAt || undefined,
  });
  const chat: ChatAnalysis & { attached: number; ignored: number } = { ...chatRaw, attached: 0, ignored: 0 };

  // 3) Candidates from independent systems.
  const signalCands = generateSignalCandidates(signals, content, game, { desiredDuration: desiredDefault, limit: count });
  const keywordCands = transcript ? generateKeywordCandidates(transcript, content, game, desiredDefault) : [];
  keywordCandidates = keywordCands.length;
  const llmMoments: Candidate[] = transcript ? (((transcript as any).__llmMoments as Candidate[]) || []) : [];
  const allInput = [...signalCands, ...keywordCands, ...llmMoments];
  const merged = mergeCandidates(allInput);
  const clusters = merged.clusters;

  // 4) Chat spikes attach to candidates with real audio/visual/speech evidence; chat never creates a clip.
  const chatAttach = attachChatEvents(clusters, chat.events);
  chat.attached = chatAttach.attached;
  chat.ignored = chatAttach.ignoredEvents;
  if (chat.imported) {
    chat.note += chat.events.length
      ? ` Attached to ${chatAttach.attached} candidate moment${chatAttach.attached === 1 ? '' : 's'}${chatAttach.ignoredEvents ? `; ${chatAttach.ignoredEvents} spike${chatAttach.ignoredEvents === 1 ? '' : 's'} had no nearby audio/visual/speech evidence and did not create clips` : ''}.`
      : ' No clear chat spikes were found; chat did not change any score.';
  }

  // 5) Context-aware boundaries: preserve setup and payoff, snap to real boundaries.
  refineBoundaries(clusters, signals, transcript, { desiredDuration: desiredDefault, minDuration: contextMin, maxDuration: contextMax, preMargin, postMargin });

  // 6) Preliminary score and exclusions.
  const prefs = getPreferenceProfile(userId);
  const learningEnabled = settings.learningEnabled;
  const excludedCats = new Set((Array.isArray(opts.excludeCategories) ? opts.excludeCategories : []).map((x) => String(x).toLowerCase().trim()).filter(Boolean));
  const excludedRanges = parseExcludeRanges(opts.excludeRanges);
  const mentionsExcluded = (c: Candidate) => {
    if (!excludedCats.size) return false;
    if (excludedCats.has(resolveCategory(c, content, game))) return true;
    return [...c.tags, ...c.keywords, ...c.events].some((t) => excludedCats.has(String(t).toLowerCase()));
  };
  let skippedExcluded = 0;
  let active = clusters.filter((c) => {
    if (mentionsExcluded(c) || overlapsRange(c, excludedRanges)) { skippedExcluded++; return false; }
    return true;
  });
  let scored = scoreAll(active, content, game, thresholds, prefs, learningEnabled, asset.name || 'recording');

  // 7) Optional vision pass on the strongest candidates (bounded by count, time and budget).
  let vision: VisionEnrichSummary = { requested: opts.vision !== false, used: false, model: cfg.model || '', tagged: 0, failed: 0, skipped: 0, error: undefined };
  let visionExamined = 0;
  const visionTopLimit = Math.min(18, Math.max(count + 4, 10));
  const visionCap = opts.vision !== false && cfg.ready ? scored.slice().sort((a, b) => b.res.score - a.res.score).slice(0, visionTopLimit) : [];
  if (opts.vision === false) {
    vision.error = 'Vision pass is off for this run.';
    warnings.push('Vision model pass is off; kills, deaths, other game events and visual reactions were not labelled.');
  } else if (!cfg.ready) {
    vision.error = 'No local LLM endpoint is configured.';
    warnings.push('No local LLM endpoint is configured, so kills, deaths, other game events and visual reactions were not labelled. Add a vision-capable model in Settings → Local LLM.');
  } else if (visionCap.length) {
    const visionCands = visionCap.map((s) => s.c);
    visionExamined = visionCands.length;
    try {
      const vres = await enrichCandidatesWithVision(asset.path, visionCands, { content, game });
      vision = { ...vres, requested: true, skipped: Math.max(0, scored.length - visionExamined) };
      if (!vres.used) {
        warnings.push(`Vision pass did not label any candidate: ${vres.error || 'the model returned no clear events or reactions'}. Signal and speech evidence are used instead.`);
      } else {
        const skipped = Math.max(0, scored.length - visionExamined) + vres.skipped;
        if (skipped > 0) warnings.push(`Vision pass examined the top ${visionExamined} candidate${visionExamined === 1 ? '' : 's'}; ${skipped} weaker or extra candidate${skipped === 1 ? '' : 's'} were skipped to keep the run bounded.`);
        if (vres.error) warnings.push(`Some vision calls failed: ${vres.error}`);
      }
      // Recompute categories and drop newly excluded categories/ranges after vision can change them.
      active = active.filter((c) => {
        if (mentionsExcluded(c) || overlapsRange(c, excludedRanges)) { skippedExcluded++; return false; }
        return true;
      });
      scored = scoreAll(active, content, game, thresholds, prefs, learningEnabled, asset.name || 'recording');
    } catch (e: any) {
      vision.failed++;
      vision.error = String(e?.message || e || 'Vision pass failed.').slice(0, 220);
      warnings.push(`Vision pass failed: ${vision.error}. Signal and speech evidence are used instead.`);
    }
  }

  // 8) Final text, suggestions and ranking.
  scored.sort((a, b) => b.res.score - a.res.score || a.c.start - b.c.start);
  const chosen = scored.slice(0, count);
  const moments: ClipperMomentOut[] = chosen.map(({ c, res }, i) => {
    const text = finalizeCandidateText(c, res.category, content, game);
    const suggestions = buildSuggestions(c, res.category, text.title, text.summary, content, game, asset.name || 'recording', res.dimensions);
    return {
      start: Number(c.start.toFixed(2)), end: Number(c.end.toFixed(2)), score: res.score,
      tags: text.tags, title: text.title, rank: i + 1,
      classification: res.classification, category: res.category, summary: text.summary, quote: text.quote,
      dimensions: formatDimensionsForStorage(res.dimensions), reasons: res.reasons,
      evidence: c.evidence.map((e) => ({ type: e.type, text: e.text, ...(e.time !== undefined ? { time: Number(e.time.toFixed(2)) } : {}) })),
      suggestions, source: c.sources.join('+') || 'signal', profile: game.id, contentProfile: content.id,
      preferenceAdjustment: res.preferenceAdjustment, boundaryNotes: c.boundaryNotes,
    };
  });

  // 9) Transparent engine summary.
  const events: ClipperAnalyzeResult['events'] = [];
  for (let t = 0; t < signals.energyPerSec.length; t++) {
    events.push({
      time: t, energy: Number((signals.energyPerSec[t] || 0).toFixed(3)),
      scene: Number((signals.scenePerSec[t] || 0).toFixed(3)),
      speech: signals.speechPerSec[t] || 0,
      motion: Number((signals.scenePerSec[t] || 0).toFixed(3)),
    });
  }
  const engineParts: string[] = [];
  engineParts.push(`Signals (FFmpeg): per-second loudness, silence/activity and scene-cut scan; ${signalCands.length} signal candidate${signalCands.length === 1 ? '' : 's'} from peaks, scene bursts and${['podcasts', 'interviews', 'tutorials', 'commentary', 'storytelling', 'funny', 'universal'].includes(content.id) ? ' continuous talking windows' : ' no talking-window pass for this content type'}.`);
  engineParts.push(`Profiles: ${content.label} content model + ${game.name} game profile.`);
  engineParts.push(`Speech: ${transcriptNote}`);
  engineParts.push(`Chat: ${chat.note}`);
  if (opts.vision === false) engineParts.push('Vision: off for this run.');
  else if (!cfg.ready) engineParts.push('Vision: not run (no local vision-capable LLM configured).');
  else if (vision.used) engineParts.push(`Vision: ${vision.model} labelled ${vision.tagged} of ${visionExamined} examined candidate${visionExamined === 1 ? '' : 's'}${vision.skipped ? `; ${vision.skipped} skipped` : ''}${vision.failed ? `; ${vision.failed} failed` : ''}${vision.gameGuess ? `; likely game: ${vision.gameGuess.name} (${Math.round(vision.gameGuess.confidence * 100)}%)` : ''}. Labels are model guesses from 3 sampled frames; review them.`);
  else if (visionExamined) engineParts.push(`Vision: ${vision.model} did not label any candidate${vision.error ? ` (${vision.error})` : ''}; signal and speech evidence were used.`);
  else engineParts.push('Vision: no candidate was sent to the vision model.');
  engineParts.push(`Scoring: 15-factor weighted MODUS Highlight model, classification tiers Legendary ≥${thresholds.legendary}, Exceptional ≥${thresholds.exceptional}, High-value ≥${thresholds.highValue}, Interesting ≥${thresholds.interesting}. Multi-system duplicates merged: ${merged.mergedCount}. Context-aware boundaries use ${preMargin}s lead and ${postMargin}s tail${fixedPreset ? ` with target ${fixedPreset}s` : ` within ${contextMin}–${contextMax}s`}; excluded ${skippedExcluded} candidate${skippedExcluded === 1 ? '' : 's'}.`);
  engineParts.push(learningEnabled
    ? `Preference learning: on. ${Object.keys(prefs.adjustments).length ? `Active adjustments: ${Object.entries(prefs.adjustments).map(([k, v]) => `${k} ${v.delta > 0 ? '+' : ''}${v.delta}`).join(', ')}.` : 'No category has enough ratings or performance data yet, so scores used the content model only.'}`
    : 'Preference learning: off. Scores used the content model only.');
  if (!moments.length) engineParts.push('No candidate passed the current scans, exclusions and thresholds. Try another content type, game profile, lower clip count, disable exclusions, or add a Whisper/LLM endpoint.');

  return {
    duration: Number(totalDuration.toFixed(2)), events, stats: signals.stats, moments,
    engine: engineParts.join(' '), vision, chat,
    transcript: {
      available: Boolean(transcript), cached: Boolean(transcript?.cached), language: transcript?.language || '', engine: transcript?.engine || '',
      segments: transcript?.segments.length || 0, words: transcript?.words.length || 0, wordsAvailable: Boolean(transcript?.wordsAvailable),
      note: transcriptNote, speechLlm, keywordCandidates,
    },
    gameProfile: { id: game.id, name: game.name, category: game.category, description: game.description },
    contentProfile: { id: content.id, label: content.label, description: content.description, weights: content.weights },
    thresholds, learningEnabled, warnings,
    gameGuess: vision.gameGuess || null,
    pipeline: {
      signalCandidates: signalCands.length, speechCandidates: llmMoments.length + keywordCands.length, keywordCandidates,
      merged: merged.mergedCount, totalBeforeCap: scored.length, skippedExcluded,
      visionExamined, visionSkipped: Math.max(0, scored.length - visionExamined) + (vision.skipped || 0),
    },
  };
}

