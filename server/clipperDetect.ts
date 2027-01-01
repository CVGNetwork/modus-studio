import { chatLLM, llmConfigured } from './ai';
import { parseJsonLoose } from './vision';
import type { MediaSignals } from './media';
import type { ChatEvent, ContentProfile, DimensionScores, GameProfile, TranscriptData } from './clipperPro';

// Candidate detection, duplicate merging, chat attachment and context-aware boundaries.

export type SignalStats = {
  meanEnergy: number; peakEnergy: number; jump: number; sceneCount: number; sceneDensity: number;
  activityRatio: number; silenceCover: number; hookEnergy: number; payoffEnergy: number; peakTime: number;
  transcriptWords: number;
};

export type Candidate = {
  id: string;
  anchorStart: number; anchorEnd: number; peakTime: number;
  start: number; end: number;
  sources: string[];
  tags: string[];
  title: string; titleLocked?: boolean;
  summary: string;
  categoryHint: string; categoryLocked?: boolean;
  quote: string; quoteStart?: number; quoteEnd?: number;
  keywords: string[];
  events: string[];
  reaction: string;
  semantic: Partial<DimensionScores>;
  chatEvent: ChatEvent | null;
  vision: { events: string[]; reaction: string; summary: string; evidence: string[]; confidence: number; model: string; game?: string; category?: string } | null;
  evidence: { type: string; text: string; time?: number }[];
  boundaryNotes: string[];
  signal: SignalStats;
};

export type SpeechLLMInfo = {
  requested: boolean; used: boolean; model: string; chunksTotal: number; chunksScanned: number;
  momentsFound: number; failed: number; error?: string; coverageNote: string;
};

export type SignalCandidateOpts = { desiredDuration: number; limit: number };
export type BoundaryOpts = { desiredDuration: number; minDuration: number; maxDuration: number; preMargin: number; postMargin: number };

export type GeneralRule = { id: string; label: string; category: string; phrases: string[]; dims: Partial<DimensionScores> };

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const clamp01 = (n: number) => clamp(n, 0, 1);
const mean = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

export const GENERAL_RULES: GeneralRule[] = [
  {
    id: 'funny', label: 'Funny moment', category: 'funny',
    phrases: ['funny', 'hilarious', 'laughing', 'laugh', 'lmao', 'lol', 'haha', 'joke', 'joking', 'kidding', 'that\'s hilarious', 'i can\'t believe', 'are you serious', 'you have to be kidding'],
    dims: { humor: 68, entertainment: 58, payoff: 52, surprise: 45 },
  },
  {
    id: 'sarcasm', label: 'Sarcastic remark', category: 'funny',
    phrases: ['sarcasm', 'sarcastic', 'yeah right', 'sure buddy', 'totally not', 'what a surprise', 'oh great', 'nice going', 'real smooth', 'genius idea'],
    dims: { humor: 58, surprise: 48, entertainment: 50, payoff: 45 },
  },
  {
    id: 'unexpected', label: 'Unexpected moment', category: 'unexpected',
    phrases: ['no way', 'what the', 'what just happened', 'wait what', 'unexpected', 'out of nowhere', 'suddenly', 'i did not see that', 'didn\'t see that coming', 'insane', 'crazy', 'actually happened'],
    dims: { surprise: 66, entertainment: 54, hook: 52 },
  },
  {
    id: 'dramatic', label: 'Dramatic moment', category: 'dramatic',
    phrases: ['dramatic', 'tragic', 'betrayed', 'betrayal', 'everything changed', 'it was over', 'last chance', 'turning point', 'final moment', 'ended badly', 'plot twist'],
    dims: { emotion: 62, story: 60, payoff: 52 },
  },
  {
    id: 'emotional', label: 'Emotional moment', category: 'emotional',
    phrases: ['crying', 'cried', 'tears', 'heartbroken', 'i love', 'i miss', 'so sad', 'scared', 'afraid', 'terrified', 'angry', 'furious', 'proud', 'thank you', 'means everything'],
    dims: { emotion: 68, story: 52, payoff: 46 },
  },
  {
    id: 'story', label: 'Story moment', category: 'memorable',
    phrases: ['story', 'one time', 'years ago', 'happened to me', 'then suddenly', 'after that', 'in the end', 'finally', 'turns out', 'long story short', 'believe it or not'],
    dims: { story: 65, context: 58, payoff: 50, hook: 45 },
  },
  {
    id: 'informative', label: 'Informative moment', category: 'informative',
    phrases: ['how to', 'the reason', 'because', 'you need to', 'the trick is', 'remember that', 'the key is', 'first step', 'second step', 'means that', 'this works', 'learned that', 'tip', 'explain', 'explained'],
    dims: { story: 50, context: 60, standalone: 64, hook: 46 },
  },
  {
    id: 'clutch', label: 'Clutch moment', category: 'skillful',
    phrases: ['clutch', 'clutched', 'last second', 'almost died', 'almost lost', 'one hp', '1 hp', 'last hp', 'came back', 'comeback', 'game winner', 'match point', 'buzzer beater'],
    dims: { skill: 65, surprise: 58, emotion: 52, payoff: 58 },
  },
  {
    id: 'fail', label: 'Something went wrong', category: 'funny',
    phrases: ['went wrong', 'failed', 'fail', 'oops', 'my bad', 'mistake', 'messed up', 'glitch', 'bug', 'broken', 'that backfired', 'backfired', 'wrong button', 'misclick'],
    dims: { humor: 54, surprise: 55, entertainment: 50, payoff: 46 },
  },
  {
    id: 'boss', label: 'Boss fight', category: 'gameplay',
    phrases: ['boss fight', 'boss', 'boss down', 'boss defeated', 'final phase', 'second phase', 'phase two', 'mini boss'],
    dims: { skill: 62, rarity: 55, payoff: 55, emotion: 42 },
  },
  {
    id: 'discovery', label: 'Discovery', category: 'unexpected',
    phrases: ['secret', 'easter egg', 'hidden', 'rare drop', 'legendary', 'found it', 'i found', 'never seen this', 'first time seeing', 'new discovery'],
    dims: { rarity: 66, surprise: 58, visual: 54 },
  },
];

function hasPhrase(text: string, phrase: string): boolean {
  const p = phrase.trim().toLowerCase();
  if (!p) return false;
  const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  try {
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(text);
  } catch {
    return text.toLowerCase().includes(p);
  }
}

function fmtClock(sec: number) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

function blankStats(peakTime = 0): SignalStats {
  return { meanEnergy: 0, peakEnergy: 0, jump: 0, sceneCount: 0, sceneDensity: 0, activityRatio: 0, silenceCover: 0, hookEnergy: 0, payoffEnergy: 0, peakTime, transcriptWords: 0 };
}

export function computeSignalStats(signals: MediaSignals, start: number, end: number, peakTime = start, transcript?: TranscriptData | null): SignalStats {
  const duration = Math.max(0.5, end - start);
  const a = Math.max(0, Math.floor(start));
  const b = Math.min(signals.energyPerSec.length, Math.max(a + 1, Math.ceil(end)));
  const loc = signals.energyPerSec.slice(a, b);
  const act = signals.speechPerSec.slice(a, b);
  const p = clamp(Math.floor(peakTime || (start + end) / 2), 0, Math.max(0, signals.energyPerSec.length - 1));
  const before = signals.energyPerSec.slice(Math.max(0, p - 8), p);
  const base = before.length ? mean(before) : (signals.energyPerSec[p] || 0);
  const localPeak = Math.max(signals.energyPerSec[p] || 0, ...loc, 0);
  const jump = clamp01(((signals.energyPerSec[p] || 0) - base) * 1.6);
  let maxJump = jump;
  for (let s = a; s < b; s++) {
    const prior = signals.energyPerSec.slice(Math.max(0, s - 6), s);
    const priorMean = prior.length ? mean(prior) : (signals.energyPerSec[s] || 0);
    maxJump = Math.max(maxJump, clamp01(((signals.energyPerSec[s] || 0) - priorMean) * 1.6));
  }
  const scenes = signals.scenes.filter((sc) => sc.time >= start && sc.time <= end);
  const sceneCount = scenes.length;
  const sceneEnergy = mean(scenes.map((sc) => sc.score));
  const sceneDensity = clamp01(sceneCount / Math.max(1, duration / 4));
  const transcriptWords = transcript?.words?.length
    ? transcript.words.filter((w) => w.start >= start && w.start <= end).length
    : transcript?.segments?.length
      ? transcript.segments.filter((s) => s.end > start && s.start < end).reduce((n, s) => n + s.text.split(/\s+/).filter(Boolean).length, 0)
      : 0;
  const hookEnd = Math.min(end, start + 3);
  const hookA = Math.max(0, Math.floor(start));
  const hookB = Math.min(signals.energyPerSec.length, Math.max(hookA + 1, Math.ceil(hookEnd)));
  const hookEnergy = clamp01(mean(signals.energyPerSec.slice(hookA, hookB)) * 0.7 + (signals.scenes.some((sc) => sc.time >= start && sc.time <= hookEnd) ? 0.3 : 0));
  const payStart = start + duration * 0.62;
  const payA = Math.max(0, Math.floor(payStart));
  const payoffEnergy = clamp01(Math.max(0, ...signals.energyPerSec.slice(payA, Math.max(payA + 1, b))));
  const silenceCover = clamp01(signals.silences.reduce((n, s) => n + Math.max(0, Math.min(end, s.end) - Math.max(start, s.start)), 0) / duration);
  return {
    meanEnergy: Math.round(mean(loc) * 1000) / 1000,
    peakEnergy: Math.round(clamp01(Math.max(localPeak, sceneEnergy * 0.5)) * 1000) / 1000,
    jump: Math.round(maxJump * 100) / 100,
    sceneCount, sceneDensity: Math.round(sceneDensity * 100) / 100,
    activityRatio: Math.round(mean(act) * 1000) / 1000,
    silenceCover: Math.round(silenceCover * 100) / 100,
    hookEnergy: Math.round(hookEnergy * 1000) / 1000,
    payoffEnergy: Math.round(payoffEnergy * 1000) / 1000,
    peakTime: peakTime || start,
    transcriptWords,
  };
}

function newCandidate(partial: Partial<Candidate> & { anchorStart: number; anchorEnd: number }): Candidate {
  const base: Candidate = {
    id: `c_${Math.random().toString(36).slice(2, 10)}`,
    anchorStart: partial.anchorStart, anchorEnd: partial.anchorEnd, peakTime: partial.peakTime ?? (partial.anchorStart + partial.anchorEnd) / 2,
    start: partial.anchorStart, end: partial.anchorEnd,
    sources: [], tags: [], title: '', summary: '', categoryHint: '',
    quote: '', keywords: [], events: [], reaction: '', semantic: {}, chatEvent: null, vision: null,
    evidence: [], boundaryNotes: [], signal: blankStats(partial.peakTime ?? partial.anchorStart),
  };
  return { ...base, ...partial, id: partial.id || base.id };
}

// ---------- Signal candidates (loudness jumps, scene bursts, quiet talking windows) ----------

export function generateSignalCandidates(signals: MediaSignals, content: ContentProfile, game: GameProfile, opts: SignalCandidateOpts): Candidate[] {
  const duration = signals.duration;
  const desired = Math.max(4, opts.desiredDuration);
  const loud = signals.energyPerSec;
  const out: Candidate[] = [];
  const peakScores: { s: number; score: number; energy: number; jump: number; scene: number; activity: number }[] = [];
  for (let s = 0; s < loud.length; s++) {
    const e = loud[s] || 0;
    const prior = loud.slice(Math.max(0, s - 8), s);
    const base = prior.length ? mean(prior) : e;
    const jump = clamp01((e - base) * 1.6);
    const scene = signals.scenePerSec[s] || 0;
    const activity = signals.speechPerSec[s] || 0;
    peakScores.push({ s, score: 0.4 * e + 0.34 * jump + 0.2 * scene + 0.06 * activity, energy: e, jump, scene, activity });
  }
  const sortedScores = [...peakScores].map((p) => p.score).sort((a, b) => a - b);
  const q75 = sortedScores[Math.floor(sortedScores.length * 0.75)] || 0.2;
  const threshold = Math.max(0.22, q75 * 0.86);
  const localPeaks = peakScores.filter((p, i, arr) => {
    const prev = arr[i - 1]?.score ?? -1, next = arr[i + 1]?.score ?? -1;
    const local = p.score >= prev && p.score >= next;
    return local && p.score >= threshold && (p.jump >= 0.18 || p.energy >= 0.5 || p.scene >= 0.22);
  }).sort((a, b) => b.score - a.score);
  const chosenTimes: number[] = [];
  const maxSignal = Math.max(8, Math.min(40, opts.limit * 3));
  for (const p of localPeaks) {
    if (out.length >= maxSignal) break;
    if (chosenTimes.some((t) => Math.abs(t - p.s) < 2.4)) continue;
    chosenTimes.push(p.s);
    const aStart = Math.max(0, p.s - 1.2);
    const aEnd = Math.min(duration, p.s + 2.6);
    const tags: string[] = [];
    if (p.jump >= 0.35) tags.push('loudness jump');
    if (p.energy >= 0.58) tags.push('loud audio');
    if (p.scene >= 0.25) tags.push('scene cut');
    const dominantReaction = p.jump >= 0.3;
    const label = dominantReaction ? 'Sudden reaction peak' : p.scene >= 0.25 ? 'Fast action cut' : 'Loud moment';
    const jumpPct = Math.round(p.jump * 100);
    out.push(newCandidate({
      anchorStart: aStart, anchorEnd: aEnd, peakTime: p.s + 0.5, start: Math.max(0, p.s - 2.5), end: Math.min(duration, p.s + 5.5),
      sources: ['signal-audio'], tags,
      title: label, summary: `${label}: measured audio energy ${Math.round(p.energy * 100)}%${jumpPct ? ` with a ${jumpPct}% loudness jump from the previous seconds` : ''}${p.scene >= 0.25 ? ' and a scene cut' : ''}.`,
      categoryHint: dominantReaction ? 'reaction' : p.scene >= 0.25 ? 'gameplay' : '',
      semantic: { audio: Math.round(clamp01(p.energy * 0.7 + p.jump * 0.5) * 100), surprise: Math.round(p.jump * 70) },
      evidence: [{ type: 'audio', time: p.s, text: `Audio energy ${Math.round(p.energy * 100)}% at ${fmtClock(p.s)}; loudness jump ${jumpPct}% vs prior 8s.` }],
    }));
  }
  // Scene bursts missed by the loudness list.
  for (let s = 0; s < signals.scenePerSec.length && out.length < maxSignal; s++) {
    if ((signals.scenePerSec[s] || 0) < 0.5) continue;
    if (out.some((c) => Math.abs(c.peakTime - s) < 3)) continue;
    const aStart = Math.max(0, s - 1);
    const aEnd = Math.min(duration, s + 2.5);
    out.push(newCandidate({
      anchorStart: aStart, anchorEnd: aEnd, peakTime: s + 0.5, start: Math.max(0, s - 2), end: Math.min(duration, s + 5),
      sources: ['signal-visual'], tags: ['fast action', 'scene cut'], title: 'Rapid scene cuts',
      summary: `Rapid visual changes near ${fmtClock(s)} (scene-cut signal).`,
      semantic: { visual: Math.round(clamp01(signals.scenePerSec[s]) * 70) },
      evidence: [{ type: 'visual', time: s, text: `Scene-cut score ${Math.round((signals.scenePerSec[s] || 0) * 100)}% at ${fmtClock(s)}.` }],
    }));
  }
  // Talking/quiet windows for podcast, interview, tutorial, commentary and story profiles.
  const talkWeight = content.weights.humor + content.weights.story + content.weights.context + content.weights.standalone;
  if (!['music', 'reactions'].includes(content.id) && talkWeight >= 0.27) {
    const regions = signals.speech.filter((r) => r.end - r.start >= Math.max(6, desired * 0.55));
    const maxTalk = Math.max(4, Math.min(24, opts.limit * 3));
    let talkCount = 0;
    for (const r of regions) {
      if (talkCount >= maxTalk) break;
      const step = Math.max(6, desired * 0.82);
      for (let t = r.start; t + 5 <= r.end && talkCount < maxTalk; t += step) {
        const winEnd = Math.min(duration, r.end, t + desired);
        if (winEnd - t < 5) continue;
        const mid = (t + winEnd) / 2;
        if (out.some((c) => Math.abs((c.anchorStart + c.anchorEnd) / 2 - mid) < Math.max(4, desired * 0.4))) continue;
        const stats = computeSignalStats(signals, t, winEnd, mid);
        if (stats.silenceCover > 0.4) continue;
        talkCount++;
        out.push(newCandidate({
          anchorStart: t, anchorEnd: winEnd, peakTime: mid, start: t, end: winEnd,
          sources: ['signal-talk'], tags: ['continuous speech'], title: 'Spoken segment',
          summary: `Continuous talking or audio activity from ${fmtClock(t)} to ${fmtClock(winEnd)} with no large silence gap and no loudness spike.`,
          categoryHint: content.id === 'tutorials' ? 'informative' : content.id === 'podcasts' || content.id === 'interviews' ? 'conversation' : '',
          semantic: { context: 55, standalone: 46, story: content.weights.story >= 0.15 ? 48 : 38, hook: stats.hookEnergy >= 0.35 ? 42 : 30, payoff: 34 },
          evidence: [{ type: 'audio', time: t, text: `Silence scan found continuous audio activity for ${Math.round(winEnd - t)}s at ${fmtClock(t)}.` }],
        }));
      }
    }
  }
  return out.sort((a, b) => a.anchorStart - b.anchorStart);
}

// ---------- Transcript keyword candidates ----------

export function generateKeywordCandidates(transcript: TranscriptData, content: ContentProfile, game: GameProfile, desired: number): Candidate[] {
  const out: Candidate[] = [];
  const segs = transcript.segments || [];
  if (!segs.length) return out;
  const maxWin = Math.max(18, Math.min(75, desired + 6));
  const gameEvents = game.config.events || [];
  const seen = new Set<string>();
  for (let i = 0; i < segs.length; i++) {
    const winSegs: typeof segs = [segs[i]];
    let winStart = segs[i].start, winEnd = segs[i].end;
    for (let j = i + 1; j < Math.min(segs.length, i + 3); j++) {
      if (segs[j].end - winStart > maxWin) break;
      winSegs.push(segs[j]);
      winEnd = segs[j].end;
    }
    const text = winSegs.map((s) => s.text).join(' ').trim();
    if (!text) continue;
    const lower = text.toLowerCase();
    const hits: { label: string; category: string; phrase: string; dims: Partial<DimensionScores>; priority: number }[] = [];
    for (const rule of GENERAL_RULES) {
      const matched = rule.phrases.filter((p) => hasPhrase(lower, p)).slice(0, 3);
      if (matched.length) hits.push({ label: rule.label, category: rule.category, phrase: matched.join(', '), dims: rule.dims, priority: Object.values(rule.dims).reduce((a, b) => a + (b || 0), 0) });
    }
    for (const ev of gameEvents) {
      const matched = ev.keywords.filter((k) => hasPhrase(lower, k)).slice(0, 3);
      if (!matched.length) continue;
      const boost = ev.weight || 1;
      const skillDim = game.category === 'game' ? clamp(48 + 16 * boost, 0, 86) : clamp(30 + 12 * boost, 0, 62);
      hits.push({
        label: ev.label, category: ev.category || 'gameplay', phrase: matched.join(', '),
        dims: { skill: skillDim, visual: 50 * boost, rarity: (ev.key === 'rare_loot' || ev.key === 'secret' || ev.key === 'discovery' || ev.key === 'record' ? 62 : 34) * boost, surprise: 46 * boost, payoff: 48 * boost },
        priority: 42 * boost, gameEvent: ev.key,
      } as any);
    }
    if (!hits.length) continue;
    const key = `${Math.round(winStart)}:${hits.map((h) => h.label).join('|')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    hits.sort((a, b) => b.priority - a.priority);
    const best = hits[0];
    const semantic: Partial<DimensionScores> = {};
    for (const h of hits) for (const [k, v] of Object.entries(h.dims)) {
      const key2 = k as keyof DimensionScores;
      semantic[key2] = Math.max(semantic[key2] || 0, clamp(v || 0, 0, 100));
    }
    const keywords = [...new Set(hits.flatMap((h) => h.phrase.split(', ')))].slice(0, 8);
    const isKeywordOnly = true;
    out.push(newCandidate({
      anchorStart: winStart, anchorEnd: winEnd, peakTime: (winStart + winEnd) / 2, start: winStart, end: winEnd,
      sources: ['speech-keyword'],
      tags: [best.category, ...keywords.map((k) => `transcript: ${k}`).slice(0, 3)],
      title: best.label, summary: `Transcript contains "${hits.map((h) => h.phrase).slice(0, 2).join('", "')}" in: "${text.slice(0, 190)}". Keyword rule match, not a model judgement.`,
      categoryHint: best.category,
      quote: text.slice(0, 420), quoteStart: winStart, quoteEnd: winEnd,
      keywords, events: hits.map((h) => h.label).slice(0, 4),
      semantic,
      evidence: hits.slice(0, 3).map((h) => ({ type: 'speech', time: winStart, text: `Transcript keyword match "${h.phrase}" (${h.label}) at ${fmtClock(winStart)}: "${text.slice(0, 140)}${text.length > 140 ? '…' : ''}".` })),
      // Keep title editable; keyword titles are simple labels, not model facts.
      titleLocked: false, categoryLocked: false,
    }));
    void isKeywordOnly;
    if (out.length >= 90) break;
  }
  return out;
}

// ---------- Optional LLM scan of the transcript ----------

type TranscriptChunk = { index: number; start: number; end: number; text: string; energy: number };

function buildTranscriptChunks(transcript: TranscriptData, signals: MediaSignals): TranscriptChunk[] {
  const chunks: TranscriptChunk[] = [];
  let curStart = 0, curEnd = 0, lines: string[] = [], chars = 0;
  const flush = () => {
    if (lines.length && curEnd > curStart + 1) {
      const a = Math.max(0, Math.floor(curStart)), b = Math.ceil(curEnd);
      const energy = mean(signals.energyPerSec.slice(a, Math.min(signals.energyPerSec.length, b)));
      chunks.push({ index: chunks.length, start: curStart, end: curEnd, text: lines.join('\n'), energy });
    }
    lines = []; chars = 0;
  };
  for (const s of transcript.segments) {
    if (lines.length && (s.end - curStart > 80 || chars + s.text.length > 1900)) flush();
    if (!lines.length) curStart = s.start;
    lines.push(`[${fmtClock(s.start)}] ${s.text}`);
    chars += s.text.length + 12;
    curEnd = s.end;
  }
  flush();
  for (let i = 0; i < chunks.length; i++) chunks[i].index = i;
  return chunks;
}

export async function findTranscriptMomentsWithLLM(
  transcript: TranscriptData, content: ContentProfile, game: GameProfile, signals: MediaSignals,
  opts: { desiredDuration: number; maxChunks?: number; budgetMs?: number },
): Promise<{ moments: Candidate[]; info: SpeechLLMInfo }> {
  const cfg = llmConfigured();
  const model = cfg.model || '';
  const chunksAll = buildTranscriptChunks(transcript, signals);
  const maxChunks = clamp(Number(opts.maxChunks) || 18, 1, 36);
  const info: SpeechLLMInfo = {
    requested: true, used: false, model, chunksTotal: chunksAll.length, chunksScanned: 0, momentsFound: 0, failed: 0,
    coverageNote: '',
  };
  const moments: Candidate[] = [];
  if (!cfg.ready) { info.error = 'No local LLM endpoint is configured.'; return { moments, info }; }
  if (!chunksAll.length) { info.coverageNote = 'The transcript has no timed segments.'; return { moments, info }; }
  const chosen = new Set<number>();
  if (chunksAll.length <= maxChunks) {
    chunksAll.forEach((c) => chosen.add(c.index));
  } else {
    for (let k = 0; k < maxChunks; k++) chosen.add(Math.round((k * (chunksAll.length - 1)) / Math.max(1, maxChunks - 1)));
    for (const c of [...chunksAll].sort((a, b) => b.energy - a.energy)) {
      if (chosen.size >= maxChunks) break;
      chosen.add(c.index);
    }
  }
  const chunks = [...chosen].sort((a, b) => a - b).map((i) => chunksAll[i]);
  const coveredSec = chunks.reduce((n, c) => n + (c.end - c.start), 0);
  const duration = Math.max(1, signals.duration);
  const allowedCats = ['funny', 'unexpected', 'skillful', 'dramatic', 'informative', 'emotional', 'memorable', 'gameplay', 'conversation', 'reaction', 'music'];
  const budget = opts.budgetMs || 150000;
  const started = Date.now();
  let hardFailure = false;
  info.chunksTotal = chunksAll.length;
  for (const chunk of chunks) {
    if (hardFailure) break;
    if (Date.now() - started > budget) { info.error = info.error || `Stopped after ${Math.round(budget / 1000)}s time budget.`; break; }
    const gameHint = game.config.events.slice(0, 10).map((e) => `${e.label} (${e.keywords.slice(0, 4).join(', ')})`).join('; ');
    const prompt = `Video time range: ${fmtClock(chunk.start)} to ${fmtClock(chunk.end)}. Content type: ${content.label}. Game/content profile: ${game.name}.${gameHint ? ` Known cue labels: ${gameHint}.` : ''}

Transcript lines (timestamps are in []):
${chunk.text}

Find only genuinely clip-worthy moments supported by this transcript. A quiet funny line, a strong opinion, a story payoff or a useful explanation can be strong; ordinary talk is not. Do not invent events that are not in the text. For each moment give the setup and payoff time range in seconds from the start of the whole video (not from the chunk). Aim for roughly ${Math.round(opts.desiredDuration)} seconds unless the context needs more.
Return ONLY JSON:
{"moments":[{"start":0,"end":20,"title":"short title","category":"funny|unexpected|skillful|dramatic|informative|emotional|memorable|gameplay|conversation|reaction|music","quote":"exact quote from the transcript","summary":"why this moment matters and what the payoff is","scores":{"entertainment":0,"surprise":0,"emotion":0,"skill":0,"rarity":0,"humor":0,"story":0,"hook":0,"payoff":0,"standalone":0},"confidence":0.0}]}
Scores are 0 to 10. Use 0 for dimensions with no evidence. Return {"moments":[]} when nothing stands out.`;
    try {
      const raw = await chatLLM([
        { role: 'system', content: 'You are MODUS Highlight Intelligence. You read transcripts carefully and select moments that make a complete, standalone clip. You never invent quotes, reactions or events. Reply with JSON only.' },
        { role: 'user', content: prompt },
      ], { json: true, temperature: 0.2, maxTokens: 1400, timeoutMs: 55000 });
      info.chunksScanned++;
      const data = parseJsonLoose(raw);
      const list = Array.isArray(data?.moments) ? data.moments : [];
      let acceptedInChunk = 0;
      for (const m of list.slice(0, 8)) {
        if (!m || typeof m !== 'object') continue;
        let start = Number(m.start), end = Number(m.end);
        if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
        if (end < start) [start, end] = [end, start];
        start = clamp(start, Math.max(0, chunk.start - 1), chunk.end + 1);
        end = clamp(end, start + 3, Math.min(signals.duration, chunk.end + 1));
        if (end - start < 3) continue;
        const confidence = clamp01(Number(m.confidence) || 0);
        if (confidence < 0.35) continue;
        const category = allowedCats.includes(String(m.category)) ? String(m.category) : '';
        const quote = String(m.quote || '').trim().slice(0, 420);
        const summary = String(m.summary || '').trim().slice(0, 400);
        if (!quote && !summary) continue;
        const title = String(m.title || '').trim().slice(0, 90) || (category ? category[0].toUpperCase() + category.slice(1) + ' moment' : 'Conversation moment');
        const semantic: Partial<DimensionScores> = {};
        const scores = m.scores && typeof m.scores === 'object' ? m.scores : {};
        for (const k of ['entertainment', 'surprise', 'emotion', 'skill', 'rarity', 'humor', 'story', 'hook', 'payoff', 'standalone'] as const) {
          const v = Number(scores[k]);
          if (Number.isFinite(v) && v > 0) semantic[k] = clamp(Math.round(v * 10), 0, 100);
        }
        if (!Object.keys(semantic).length) semantic.entertainment = Math.round(confidence * 55);
        moments.push(newCandidate({
          anchorStart: start, anchorEnd: end, peakTime: (start + end) / 2, start, end,
          sources: ['speech-llm'],
          tags: [category || 'conversation', 'speech model'],
          title, titleLocked: true,
          summary: summary || `Speech model selected this quote: "${quote.slice(0, 140)}"`,
          categoryHint: category, categoryLocked: Boolean(category),
          quote, quoteStart: start, quoteEnd: end,
          keywords: [], events: [], reaction: '',
          semantic,
          evidence: [{ type: 'speech', time: start, text: `Speech model (${model}) selected ${fmtClock(start)}–${fmtClock(end)} (confidence ${confidence.toFixed(2)}): "${quote.slice(0, 160) || summary.slice(0, 160)}"${summary && quote ? ` — ${summary.slice(0, 150)}` : ''}. Model guess; review the clip.` }],
        }));
        acceptedInChunk++;
        info.momentsFound++;
      }
      info.used = info.used || acceptedInChunk > 0;
    } catch (e: any) {
      info.failed++;
      info.error = info.error || String(e?.message || e || 'Speech model request failed.').slice(0, 220);
      if (info.chunksScanned === 0) hardFailure = true;
    }
  }
  const pct = Math.round((coveredSec / Math.max(1, duration)) * 170) / 10;
  info.coverageNote = `Speech model scanned ${info.chunksScanned} of ${chunksAll.length} transcript windows (about ${Math.min(100, Math.max(0, Math.round((coveredSec / duration) * 100)))}% of the recording, ${fmtClock(coveredSec)} of ${fmtClock(duration)}).` + (chunksAll.length > chunks.length ? ' For a very long transcript, select a shorter recording or raise the chunk budget in code to cover more.' : '');
  return { moments, info };
}

// ---------- Duplicate merge ----------

function priority(c: Candidate): number {
  let p = 0;
  if (c.sources.includes('speech-llm')) p += 80;
  if (c.sources.includes('vision')) p += 80;
  if (c.sources.includes('speech-keyword')) p += 50;
  if (c.sources.includes('signal-talk')) p += 10;
  p += Object.values(c.semantic).reduce((a, b) => a + (b || 0), 0) / 20;
  return p;
}

function dedupeStrings(list: string[]): string[] {
  return [...new Set(list.map((x) => String(x).trim()).filter(Boolean))];
}

export function mergeCandidates(input: Candidate[]): { clusters: Candidate[]; mergedCount: number } {
  const sorted = [...input].sort((a, b) => priority(b) - priority(a) || a.anchorStart - b.anchorStart);
  const clusters: Candidate[] = [];
  let mergedCount = 0;
  for (const c of sorted) {
    const cMid = (c.anchorStart + c.anchorEnd) / 2;
    const cDur = Math.max(0.5, c.anchorEnd - c.anchorStart);
    let target: Candidate | null = null;
    for (const k of clusters) {
      const kDur = Math.max(0.5, k.anchorEnd - k.anchorStart);
      const overlap = Math.max(0, Math.min(c.anchorEnd, k.anchorEnd) - Math.max(c.anchorStart, k.anchorStart));
      const ratio = overlap / Math.min(cDur, kDur);
      const kMid = (k.anchorStart + k.anchorEnd) / 2;
      if (ratio >= 0.35 || Math.abs(cMid - kMid) <= 2.5) { target = k; break; }
    }
    if (!target) { clusters.push({ ...c, sources: [...c.sources], tags: [...c.tags], keywords: [...c.keywords], events: [...c.events], evidence: [...c.evidence], boundaryNotes: [...c.boundaryNotes], semantic: { ...c.semantic } }); continue; }
    mergedCount++;
    target.anchorStart = Math.min(target.anchorStart, c.anchorStart);
    target.anchorEnd = Math.max(target.anchorEnd, c.anchorEnd);
    target.sources = dedupeStrings([...target.sources, ...c.sources]);
    target.tags = dedupeStrings([...target.tags, ...c.tags]).slice(0, 12);
    target.keywords = dedupeStrings([...target.keywords, ...c.keywords]).slice(0, 12);
    target.events = dedupeStrings([...target.events, ...c.events]).slice(0, 8);
    for (const [k, v] of Object.entries(c.semantic)) {
      const key = k as keyof DimensionScores;
      target.semantic[key] = Math.max(target.semantic[key] || 0, v || 0);
    }
    if (c.chatEvent && (!target.chatEvent || c.chatEvent.strength > target.chatEvent.strength)) target.chatEvent = c.chatEvent;
    if (c.vision && (!target.vision || c.vision.confidence > target.vision.confidence)) target.vision = c.vision;
    if (c.reaction && !target.reaction) target.reaction = c.reaction;
    // Prefer a model/vision title and summary. A keyword or signal title stays editable.
    if (c.titleLocked && !target.titleLocked) { target.title = c.title; target.titleLocked = true; }
    else if (!target.title && c.title) target.title = c.title;
    if ((c.sources.includes('speech-llm') || c.sources.includes('vision')) && c.summary && (!target.summary || target.sources.length <= 1 || target.summary.startsWith('Loud') || target.summary.startsWith('Sudden') || target.summary.startsWith('Transcript contains') || target.summary.startsWith('Continuous'))) {
      target.summary = c.summary;
    } else if (!target.summary && c.summary) target.summary = c.summary;
    if (c.categoryLocked && !target.categoryLocked) { target.categoryHint = c.categoryHint; target.categoryLocked = true; }
    else if (!target.categoryHint && c.categoryHint) target.categoryHint = c.categoryHint;
    if (c.quote && (!target.quote || (c.sources.includes('speech-llm') && c.quote.length > target.quote.length) || (target.sources.includes('signal-audio') && target.quote.length === 0))) {
      target.quote = c.quote; target.quoteStart = c.quoteStart; target.quoteEnd = c.quoteEnd;
    }
    target.quoteStart = target.quoteStart !== undefined ? Math.min(target.quoteStart, c.quoteStart ?? target.quoteStart) : c.quoteStart;
    target.quoteEnd = target.quoteEnd !== undefined ? Math.max(target.quoteEnd, c.quoteEnd ?? target.quoteEnd) : c.quoteEnd;
    target.peakTime = target.peakTime || c.peakTime;
    const seen = new Set(target.evidence.map((e) => e.text));
    for (const evd of c.evidence) { if (!seen.has(evd.text) && target.evidence.length < 16) { target.evidence.push(evd); seen.add(evd.text); } }
  }
  return { clusters, mergedCount };
}

// ---------- Chat attachment ----------

export function attachChatEvents(cands: Candidate[], chatEvents: ChatEvent[]): { attached: number; usedEvents: number; ignoredEvents: number } {
  if (!chatEvents.length) return { attached: 0, usedEvents: 0, ignoredEvents: 0 };
  const used = new Set<ChatEvent>();
  let attached = 0;
  for (const c of cands) {
    const cStart = c.anchorStart, cEnd = c.anchorEnd, cMid = (cStart + cEnd) / 2;
    let best: ChatEvent | null = null;
    let bestScore = 0;
    for (const ev of chatEvents) {
      const overlap = Math.max(0, Math.min(cEnd, ev.end) - Math.max(cStart, ev.start));
      const dist = Math.abs(ev.center - cMid);
      const near = dist <= 6.5 || overlap > 0.5;
      if (!near) continue;
      const score = ev.strength + (overlap > 0 ? 0.25 : 0) - clamp(dist, 0, 10) * 0.02;
      if (score > bestScore) { bestScore = score; best = ev; }
    }
    if (!best) continue;
    c.chatEvent = best;
    used.add(best);
    attached++;
    c.sources = dedupeStrings([...c.sources, 'chat']);
    c.tags = dedupeStrings([...c.tags, 'chat spike', 'audience reaction']).slice(0, 12);
    c.semantic.audience = Math.max(c.semantic.audience || 0, Math.round(clamp01(best.strength) * 100));
    c.evidence.push({ type: 'chat', time: best.center, text: `${best.reason} (evidence only; chat activity does not create a clip by itself.)` });
  }
  return { attached, usedEvents: used.size, ignoredEvents: chatEvents.length - used.size };
}

// ---------- Context-aware boundaries ----------

function nearestSnapStart(t: number, signals: MediaSignals, transcript: TranscriptData | null): { time: number; reason: string } | null {
  let best: { time: number; reason: string; dist: number } | null = null;
  const consider = (time: number, reason: string) => {
    const d = Math.abs(time - t);
    if (d <= 1.8 && (!best || d < best.dist)) best = { time, reason, dist: d };
  };
  for (const s of signals.silences) {
    consider(s.end, `start aligned to audio onset after silence at ${fmtClock(s.end)}`);
    consider(s.start, `start aligned to silence at ${fmtClock(s.start)}`);
  }
  for (const sc of signals.scenes) consider(sc.time, `start aligned to scene cut at ${fmtClock(sc.time)}`);
  for (const seg of (transcript?.segments || [])) consider(seg.start, `start aligned to sentence start at ${fmtClock(seg.start)}`);
  if (!best) return null;
  const b = best as { time: number; reason: string; dist: number };
  return { time: b.time, reason: b.reason };
}

function nearestSnapEnd(t: number, signals: MediaSignals, transcript: TranscriptData | null): { time: number; reason: string } | null {
  let best: { time: number; reason: string; dist: number } | null = null;
  const consider = (time: number, reason: string) => {
    const d = Math.abs(time - t);
    if (d <= 1.9 && (!best || d < best.dist)) best = { time, reason, dist: d };
  };
  for (const s of signals.silences) {
    consider(s.start, `end aligned to silence at ${fmtClock(s.start)} to avoid trailing dead air`);
    consider(s.end, `end aligned to audio return at ${fmtClock(s.end)}`);
  }
  for (const sc of signals.scenes) consider(sc.time, `end aligned to scene cut at ${fmtClock(sc.time)}`);
  for (const seg of (transcript?.segments || [])) consider(seg.end, `end aligned to the end of the sentence at ${fmtClock(seg.end)}`);
  if (!best) return null;
  const b = best as { time: number; reason: string; dist: number };
  return { time: b.time, reason: b.reason };
}

export function refineBoundaries(cands: Candidate[], signals: MediaSignals, transcript: TranscriptData | null, opts: BoundaryOpts): Candidate[] {
  const duration = signals.duration;
  const minDur = Math.max(3, opts.minDuration);
  const maxDur = Math.max(minDur, opts.maxDuration);
  const desired = clamp(opts.desiredDuration, minDur, maxDur);
  const pre = clamp(opts.preMargin, 0, 15);
  const post = clamp(opts.postMargin, 0, 15);
  for (const c of cands) {
    const notes: string[] = [];
    let aStart = clamp(Math.min(c.anchorStart, c.anchorEnd), 0, duration);
    let aEnd = clamp(Math.max(c.anchorStart + 0.8, c.anchorEnd), 0, duration);
    if (c.quoteStart !== undefined && c.quoteEnd !== undefined) {
      if (c.quoteStart < aStart) aStart = c.quoteStart;
      if (c.quoteEnd > aEnd) { aEnd = c.quoteEnd; notes.push(`Anchor extended to include the complete quote at ${fmtClock(c.quoteStart)}–${fmtClock(c.quoteEnd)}.`); }
    }
    if (c.chatEvent && c.chatEvent.center <= aEnd + 6.5) {
      const targetEnd = Math.min(duration, Math.max(aEnd, c.chatEvent.end + 0.5));
      if (targetEnd > aEnd + 0.5) { aEnd = targetEnd; notes.push(`Anchor extended to follow the chat reaction to ${fmtClock(targetEnd)}.`); }
    }
    const anchorSpan = Math.max(1, aEnd - aStart);
    let want = desired;
    if (c.quoteStart !== undefined && c.quoteEnd !== undefined && c.quoteEnd - c.quoteStart + Math.max(2, pre * 0.5) + Math.max(2, post * 0.5) > want) {
      want = Math.min(maxDur, c.quoteEnd - c.quoteStart + 4);
      if (want > desired + 1) notes.push(`Target length raised to ${Math.round(want)}s so the quote keeps its setup and payoff.`);
    }
    if (anchorSpan + pre * 0.35 + post * 0.35 > want) want = Math.min(maxDur, anchorSpan + 4);
    want = clamp(Math.max(want, anchorSpan + 2), minDur, maxDur);
    let start = aStart - pre;
    let end = aEnd + post;
    if (end - start < want) end = start + want;
    if (end - start > want) {
      const excess = (end - start) - want;
      const cutStart = Math.min(excess * 0.55, Math.max(0, start - (c.quoteStart !== undefined ? c.quoteStart - 0.5 : aStart - 0.5)));
      start += cutStart;
      end -= excess - cutStart;
    }
    start = clamp(start, 0, Math.max(0, duration - Math.min(want, duration)));
    end = clamp(end, Math.min(duration, start + 3), duration);
    if (end - start < minDur) end = clamp(start + minDur, 0, duration);
    if (end - start > maxDur) start = clamp(end - maxDur, 0, duration);
    // Snap to the nearest natural start/end boundary only if the result still fits the duration limits.
    const snapS = nearestSnapStart(start, signals, transcript);
    const snapE = nearestSnapEnd(end, signals, transcript);
    let newStart = snapS ? snapS.time : start;
    let newEnd = snapE ? snapE.time : end;
    if (newEnd - newStart < minDur && snapS) newStart = Math.min(start, newStart);
    if (newEnd - newStart > maxDur && snapE) newEnd = Math.max(start + Math.min(maxDur, want), end - 1);
    if (newEnd - newStart >= Math.max(4, minDur * 0.82) && newEnd - newStart <= maxDur + 0.5) {
      if (snapS && Math.abs(newStart - start) > 0.05) notes.push(`Start adjusted: ${snapS.reason}.`);
      if (snapE && Math.abs(newEnd - end) > 0.05) notes.push(`End adjusted: ${snapE.reason}.`);
      start = newStart; end = newEnd;
    }
    // Keep a small reaction tail when the last second is still loud and room remains.
    if (signals.energyPerSec[Math.floor(end)] > 0.55 && end < duration - 0.5 && end - start + 1 <= maxDur) {
      end = Math.min(duration, end + 1);
      notes.push('End extended by 1s while audio energy was still high so the reaction is not cut off.');
    }
    if (end - start < Math.min(3, duration)) { start = 0; end = Math.min(duration, Math.max(3, duration)); }
    c.start = Math.round(clamp(start, 0, duration - 0.5) * 100) / 100;
    c.end = Math.round(clamp(end, c.start + 0.5, duration) * 100) / 100;
    c.boundaryNotes = notes;
    c.signal = computeSignalStats(signals, c.start, c.end, c.peakTime, transcript);
  }
  return cands;
}

export function formatSignalStatLine(c: Candidate): string {
  const s = c.signal;
  const parts: string[] = [];
  parts.push(`Audio energy ${Math.round(s.peakEnergy * 100)}%`);
  if (s.jump >= 0.15) parts.push(`loudness jump ${Math.round(s.jump * 100)}%`);
  if (s.sceneCount) parts.push(`${s.sceneCount} scene cut${s.sceneCount === 1 ? '' : 's'}`);
  if (c.signal.transcriptWords) parts.push(`${c.signal.transcriptWords} transcript words`);
  return parts.join(' · ');
}
