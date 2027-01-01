import { chatLLM, llmConfigured } from './ai';
import { extractFrames, cleanupFrames, parseJsonLoose } from './vision';
import type { ContentProfile, DimensionScores, DimensionKey, GameProfile } from './clipperPro';
import { DIMENSION_KEYS, DIMENSION_LABELS, classifyScore } from './clipperPro';
import type { Candidate } from './clipperDetect';

// Scoring, category rules, vision enrichment and auto-edit suggestions.

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const clamp01 = (n: number) => clamp(n, 0, 1);
const round1 = (n: number) => Math.round(n * 10) / 10;

const VALID_CATEGORIES = ['funny', 'unexpected', 'skillful', 'dramatic', 'informative', 'emotional', 'memorable', 'gameplay', 'conversation', 'reaction', 'music'];

function fmtClock(sec: number) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

export function effectiveWeights(content: ContentProfile, game: GameProfile): Record<DimensionKey, number> {
  const w: Record<DimensionKey, number> = { ...content.weights };
  const gameW = game.config.weights || {};
  const keys = Object.keys(gameW) as DimensionKey[];
  const influence = ['gaming', 'livestreams', 'reactions'].includes(content.id) ? 0.4 : 0.2;
  if (keys.length && game.category === 'game') {
    for (const k of keys) {
      const gw = Number(gameW[k]);
      if (DIMENSION_KEYS.includes(k) && Number.isFinite(gw)) w[k] = w[k] * (1 - influence) + Math.max(0, Math.min(5, gw)) * influence;
    }
  }
  const total = DIMENSION_KEYS.reduce((s, k) => s + w[k], 0) || 1;
  for (const k of DIMENSION_KEYS) w[k] = w[k] / total;
  return w;
}

export function resolveCategory(c: Candidate, content: ContentProfile, game: GameProfile): string {
  const hint = String(c.categoryHint || '').toLowerCase();
  if (hint && VALID_CATEGORIES.includes(hint)) {
    if (c.categoryLocked || hint !== 'reaction' || c.signal.jump >= 0.22 || c.reaction) return hint;
  }
  const reaction = c.reaction.toLowerCase();
  if (reaction === 'laugh' || reaction === 'rage' || reaction === 'shout' || reaction === 'scared' || reaction === 'hype' || reaction === 'surprised' || reaction === 'sad') return 'reaction';
  const sem = c.semantic;
  const scores: Record<string, number> = {
    funny: (sem.humor || 0) * 1.0 + (c.tags.includes('funny') ? 15 : 0),
    unexpected: (sem.surprise || 0) * 0.8 + (sem.rarity || 0) * 0.5,
    skillful: (sem.skill || 0) * 1.0 + (sem.rarity || 0) * 0.15,
    dramatic: (sem.story || 0) * 0.55 + (sem.emotion || 0) * 0.55,
    emotional: (sem.emotion || 0) * 0.9,
    informative: (sem.standalone || 0) * 0.4 + (sem.context || 0) * 0.35 + (content.id === 'tutorials' ? 20 : 0),
    reaction: reaction && reaction !== 'calm' && reaction !== 'none' ? 65 : 0,
    gameplay: game.category === 'game' || content.id === 'gaming' ? 28 + (sem.skill || 0) * 0.4 + (sem.visual || 0) * 0.2 : 0,
    conversation: ['podcasts', 'interviews'].includes(content.id) ? 24 : 0,
    music: content.id === 'music' ? 30 + (sem.visual || 0) * 0.2 : 0,
    memorable: c.quote ? 20 : 8,
  };
  let best = 'memorable', bestScore = -1;
  for (const [cat, sc] of Object.entries(scores)) {
    if (cat === 'gameplay' && sem.skill !== undefined && sem.skill >= 62 && content.id === 'gaming') continue; // prefer skillful when the evidence is a specific play
    if (sc > bestScore) { bestScore = sc; best = cat; }
  }
  if (bestScore < 15) {
    if (['gaming'].includes(content.id) || game.category === 'game') return 'gameplay';
    if (content.id === 'funny') return 'funny';
    if (content.id === 'reactions') return 'reaction';
    if (content.id === 'tutorials') return 'informative';
    if (content.id === 'podcasts' || content.id === 'interviews') return 'conversation';
    if (content.id === 'music') return 'music';
    return 'memorable';
  }
  if (best === 'gameplay' && (sem.skill || 0) >= 58) return 'skillful';
  return best;
}

export type ScoreResult = {
  score: number; dimensions: DimensionScores; classification: string; category: string;
  reasons: string[]; topFactors: { key: DimensionKey; label: string; value: number; weight: number }[];
  preferenceAdjustment: number; preferenceNote: string;
};

export function scoreCandidate(
  c: Candidate, content: ContentProfile, game: GameProfile,
  opts: { thresholds: { legendary: number; exceptional: number; highValue: number; interesting: number }; adjustment?: { delta: number; reason: string } | null; assetName?: string },
): ScoreResult {
  const s = c.signal;
  const sem = c.semantic || {};
  const dims = Object.fromEntries(DIMENSION_KEYS.map((k) => [k, 0])) as DimensionScores;
  const category = resolveCategory(c, content, game);
  const hasVision = Boolean(c.vision);

  // Audio intensity: measured loudness and jump only.
  dims.audio = clamp(100 * (0.45 * s.meanEnergy + 0.35 * s.peakEnergy + 0.35 * s.jump), 0, 100);

  // Visual importance: scene cuts plus model/vision judgement when present.
  const baseVisual = clamp(100 * clamp01(0.45 * clamp01(s.sceneCount / 3) + 0.35 * s.sceneDensity + (hasVision && c.vision!.events.length ? 0.35 : 0) + (hasVision && c.vision!.evidence.length ? 0.15 : 0)), 0, 100);
  dims.visual = sem.visual !== undefined ? clamp(0.65 * sem.visual + 0.35 * baseVisual, 0, 100) : baseVisual;

  dims.surprise = sem.surprise !== undefined
    ? clamp(0.65 * sem.surprise + 0.35 * clamp(100 * (s.jump * 0.75 + s.sceneDensity * 0.15), 0, 100), 0, 100)
    : clamp(100 * (s.jump * 0.7 + s.sceneDensity * 0.15), 0, 100);

  const reactionKey = String(c.reaction || '').toLowerCase();
  const reactionBoost = ['laugh', 'shout', 'rage', 'scared', 'surprised', 'hype', 'sad'].includes(reactionKey) ? 28 : 0;
  const emotionProxy = clamp(100 * (s.jump * 0.55 + Math.max(0, s.peakEnergy - 0.4) * 0.45), 0, 100);
  dims.emotion = sem.emotion !== undefined
    ? clamp(0.75 * sem.emotion + 0.25 * emotionProxy + (reactionBoost ? 6 : 0), 0, 100)
    : clamp(emotionProxy * 0.75 + reactionBoost, 0, 100);

  dims.humor = sem.humor !== undefined
    ? clamp(sem.humor + (reactionKey === 'laugh' ? 8 : 0), 0, 100)
    : reactionKey === 'laugh' ? 58 : c.tags.includes('funny') ? 42 : 0;

  dims.skill = sem.skill !== undefined ? clamp(sem.skill, 0, 100) : 0;
  dims.rarity = sem.rarity !== undefined ? clamp(sem.rarity, 0, 100) : 0;
  dims.audience = c.chatEvent ? clamp(c.chatEvent.strength * 100, 0, 100) : sem.audience !== undefined ? clamp(sem.audience, 0, 100) : 0;

  // Story significance: model/transcript judgement or continuous-talking window.
  dims.story = sem.story !== undefined ? clamp(sem.story, 0, 100) : 0;

  // Context completeness from real boundary alignment and quote coverage.
  let context = 52;
  const startAdjusted = c.boundaryNotes.some((n) => n.startsWith('Start adjusted'));
  const endAdjusted = c.boundaryNotes.some((n) => n.startsWith('End adjusted'));
  if (startAdjusted) context += 10;
  if (endAdjusted) context += 10;
  if (c.quoteStart !== undefined && c.quoteEnd !== undefined) {
    if (c.quoteStart >= c.start - 0.6 && c.quoteEnd <= c.end + 0.6) context += 18;
    else context -= 16;
  }
  if (s.transcriptWords >= 8) context += 8;
  if (s.silenceCover <= 0.25 && s.activityRatio >= 0.55) context += 4;
  if (c.end - c.start >= 6) context += 3;
  if (c.chatEvent && c.chatEvent.end <= c.end + 0.5) context += 4;
  dims.context = clamp(context, 15, 100);

  const hookProxy = clamp(100 * (0.55 * s.hookEnergy + 0.35 * s.jump + 0.25 * clamp01(s.sceneCount / 2)), 0, 100);
  dims.hook = sem.hook !== undefined ? clamp(0.7 * sem.hook + 0.3 * hookProxy, 0, 100) : hookProxy;

  const chatBoost = c.chatEvent ? c.chatEvent.strength * 100 : 0;
  const payoffProxy = clamp(100 * (0.45 * s.payoffEnergy + 0.3 * s.jump + 0.2 * clamp01(chatBoost / 100) + (reactionBoost ? 0.12 : 0)), 0, 100);
  dims.payoff = sem.payoff !== undefined ? clamp(0.7 * sem.payoff + 0.3 * payoffProxy, 0, 100) : payoffProxy;

  const entCalc = clamp(
    0.2 * dims.humor + 0.16 * dims.surprise + 0.14 * dims.emotion + 0.14 * dims.skill + 0.06 * dims.rarity
    + 0.1 * dims.story + 0.1 * dims.audience + 0.06 * dims.audio + 0.04 * dims.visual, 0, 100,
  );
  dims.entertainment = sem.entertainment !== undefined ? clamp(0.65 * sem.entertainment + 0.35 * entCalc, 0, 100) : entCalc;

  dims.replay = clamp(0.35 * dims.entertainment + 0.25 * dims.surprise + 0.2 * dims.emotion + 0.1 * dims.humor + 0.1 * dims.rarity, 0, 100);

  const standaloneCalc = clamp(0.35 * dims.context + 0.25 * dims.hook + 0.2 * dims.payoff + 0.2 * dims.entertainment, 0, 100);
  dims.standalone = sem.standalone !== undefined ? clamp(0.65 * sem.standalone + 0.35 * standaloneCalc, 0, 100) : standaloneCalc;

  for (const k of DIMENSION_KEYS) dims[k] = round1(dims[k]);

  const weights = effectiveWeights(content, game);
  const weighted = DIMENSION_KEYS.map((k) => ({ key: k, label: DIMENSION_LABELS[k], value: dims[k], weight: weights[k], contribution: dims[k] * weights[k] }));
  const raw = weighted.reduce((n, x) => n + x.contribution, 0);
  // Calibration curve: a strong, complete semantic moment reaches the top tiers, while a
  // single loud noise without skill, story or payoff stays in the middle range.
  const calibrated = clamp(100 * Math.pow(clamp01(raw / 100), 0.82), 0, 100);
  const adj = opts.adjustment && opts.adjustment.delta ? opts.adjustment : null;
  const finalScore = round1(clamp(calibrated + (adj?.delta || 0), 0, 100));
  const classification = classifyScore(finalScore, opts.thresholds);

  const topFactors = weighted
    .filter((x) => x.value >= 1 && x.weight > 0.008)
    .sort((a, b) => b.contribution - a.contribution).slice(0, 6)
    .map(({ key, label, value, weight }) => ({ key, label, value: round1(value), weight: Math.round(weight * 1000) / 1000 }));

  const reasons: string[] = [];
  const evidenceSorted = [...c.evidence].sort((a, b) => {
    const rank = (t: string) => (t === 'speech' ? 3 : t === 'vision' ? 3 : t === 'chat' ? 2 : 1);
    return rank(b.type) - rank(a.type);
  });
  for (const e of evidenceSorted) {
    if (reasons.length >= 4) break;
    reasons.push(e.text);
  }
  if (!reasons.length) reasons.push(`Signal score from loudness, scene cuts and context (${Math.round(dims.audio)} audio, ${Math.round(dims.visual)} visual).`);
  if (topFactors.length) reasons.push(`Top score factors: ${topFactors.map((f) => `${f.label} ${Math.round(f.value)}`).join(', ')}.`);
  if (c.boundaryNotes.length) reasons.push(...c.boundaryNotes.slice(0, 2));
  if (adj) reasons.push(adj.reason);
  const preferenceNote = adj?.reason || '';

  return { score: finalScore, dimensions: dims, classification, category, reasons: reasons.slice(0, 9), topFactors, preferenceAdjustment: adj?.delta || 0, preferenceNote };
}

// ---------- Vision enrichment ----------

export type VisionEnrichSummary = {
  requested: boolean; used: boolean; model: string; tagged: number; failed: number; skipped: number; error?: string;
  gameGuess?: { name: string; confidence: number } | null;
};

const VISION_EVENT_TYPES = ['kill', 'multi_kill', 'headshot', 'boss', 'boss_defeat', 'victory', 'defeat', 'clutch', 'objective', 'rare_loot', 'secret', 'glitch', 'funny', 'jump_scare', 'fail', 'story', 'other'];
const VISION_REACTIONS = ['laugh', 'shout', 'rage', 'scared', 'surprised', 'hype', 'sad', 'calm', 'none'];

function visionPrompt(content: ContentProfile, game: GameProfile) {
  const cues = game.config.events.slice(0, 14).map((e) => `${e.key}: ${e.label} (${e.keywords.slice(0, 5).join(', ')})`).join('\n');
  return `The 3 images are frames from one candidate clip, in time order (early, middle, late). Content type: ${content.label}. Game recognition profile: ${game.name}.${cues ? `\nProfile cue labels:\n${cues}` : ''}

Be careful and honest: only report what is clearly visible in these frames. Never guess a kill, boss, victory screen or reaction from genre alone. OCR visible on-screen text when it clearly shows event text (victory, defeat, boss name, score, rare item).
Return ONLY JSON with this shape:
{"game":"name or unknown","game_confidence":0.0,"events":[{"type":"kill|multi_kill|headshot|boss|boss_defeat|victory|defeat|clutch|objective|rare_loot|secret|glitch|funny|jump_scare|fail|story|other","label":"short event label or profile cue label","confidence":0.0}],"reaction":"laugh|shout|rage|scared|surprised|hype|sad|calm|none","reaction_confidence":0.0,"summary":"one short factual sentence about what the frames show","category":"funny|unexpected|skillful|dramatic|informative|emotional|memorable|gameplay|conversation|reaction|music","scores":{"entertainment":0,"surprise":0,"emotion":0,"skill":0,"rarity":0,"humor":0,"visual":0,"story":0,"hook":0,"payoff":0,"standalone":0},"evidence":["short visible fact"],"confidence":0.0}
Scores are 0 to 10. Use 0 for anything the frames do not support. Use [] and "none" when nothing is clear. event confidence and overall confidence are 0 to 1.`;
}

export async function enrichCandidatesWithVision(
  videoPath: string, cands: Candidate[], ctx: { content: ContentProfile; game: GameProfile },
): Promise<VisionEnrichSummary> {
  const cfg = llmConfigured();
  const model = cfg.model || '';
  const summary: VisionEnrichSummary = { requested: true, used: false, model, tagged: 0, failed: 0, skipped: 0, gameGuess: null };
  if (!cands.length) return summary;
  if (!cfg.ready) { summary.error = 'No local LLM endpoint is configured.'; return summary; }
  const started = Date.now();
  const BUDGET_MS = 120000;
  let hardFailure = false;
  const gameVotes = new Map<string, { count: number; conf: number }>();
  const prompt = visionPrompt(ctx.content, ctx.game);
  for (const c of cands) {
    if (hardFailure) { summary.skipped++; continue; }
    if (Date.now() - started > BUDGET_MS) { summary.skipped++; continue; }
    const span = Math.max(0.5, c.end - c.start);
    const times = [c.start + span * 0.16, c.start + span * 0.5, c.start + span * 0.84];
    const { images, files } = await extractFrames(videoPath, times, 640);
    try {
      if (!images.length) {
        summary.failed++;
        summary.error = summary.error || 'Could not extract frames from the video for the vision pass.';
        if (summary.tagged === 0) hardFailure = true;
        continue;
      }
      const raw = await chatLLM([
        { role: 'system', content: 'You are MODUS Highlight Intelligence, a careful visual analyst for gameplay and livestream clips. You only report evidence visible in the frames and you never invent events. Reply with JSON only.' },
        { role: 'user', content: [{ type: 'text', text: prompt }, ...images.map((url) => ({ type: 'image_url', image_url: { url } }))] },
      ], { temperature: 0.1, maxTokens: 700, timeoutMs: 50000 });
      const data = parseJsonLoose(raw);
      if (!data || typeof data !== 'object') {
        summary.failed++;
        summary.error = summary.error || 'The vision model did not return valid JSON.';
        if (summary.tagged === 0) hardFailure = true;
        continue;
      }
      const confidence = Number.isFinite(Number(data.confidence)) ? clamp01(Number(data.confidence)) : 0.55;
      if (confidence < 0.4) continue;
      const rawEvents: any[] = Array.isArray(data.events) ? data.events : [];
      const events: { key: string; label: string; confidence: number }[] = [];
      for (const e of rawEvents.slice(0, 4)) {
        if (e && typeof e === 'object') {
          const key = String(e.type || '').toLowerCase().trim();
          const label = String(e.label || key).replace(/\s+/g, ' ').trim().slice(0, 40);
          const ec = Number.isFinite(Number(e.confidence)) ? clamp01(Number(e.confidence)) : confidence;
          if (label && ec >= 0.4) events.push({ key: VISION_EVENT_TYPES.includes(key) ? key : 'other', label, confidence: ec });
        } else if (typeof e === 'string' && e.trim()) {
          const label = e.trim().slice(0, 40);
          const key = label.toLowerCase().replace(/[\s-]+/g, '_');
          events.push({ key: VISION_EVENT_TYPES.includes(key) ? key : 'other', label, confidence });
        }
      }
      const reaction = String(data.reaction || '').toLowerCase().trim();
      const rConf = Number.isFinite(Number(data.reaction_confidence)) ? clamp01(Number(data.reaction_confidence)) : 0.55;
      const reactionOk = VISION_REACTIONS.includes(reaction) && reaction !== 'none' && reaction !== 'calm' && rConf >= 0.45;
      const scoresIn = data.scores && typeof data.scores === 'object' ? data.scores : {};
      const scoreKeys: (keyof DimensionScores)[] = ['entertainment', 'surprise', 'emotion', 'skill', 'rarity', 'humor', 'visual', 'story', 'hook', 'payoff', 'standalone'];
      const semantic: Partial<DimensionScores> = {};
      for (const k of scoreKeys) {
        const v = Number(scoresIn[k]);
        if (Number.isFinite(v) && v > 0) {
          const sc = clamp(Math.round(v * 10), 0, 100);
          if (sc >= 25) semantic[k] = Math.max(semantic[k] || 0, Math.round(sc * (0.55 + 0.45 * confidence)));
        }
      }
      if (!events.length && !reactionOk && !Object.keys(semantic).length) continue;
      for (const k of Object.keys(semantic) as (keyof DimensionScores)[]) c.semantic[k] = Math.max(c.semantic[k] || 0, semantic[k]!);
      if (reactionOk) {
        c.reaction = reaction;
        const rb = Math.round((55 + 35 * rConf) * (0.6 + 0.4 * confidence));
        if (reaction === 'laugh') { c.semantic.humor = Math.max(c.semantic.humor || 0, rb); c.semantic.entertainment = Math.max(c.semantic.entertainment || 0, rb * 0.8); }
        if (reaction === 'shout' || reaction === 'hype') { c.semantic.emotion = Math.max(c.semantic.emotion || 0, rb); c.semantic.payoff = Math.max(c.semantic.payoff || 0, rb * 0.75); }
        if (reaction === 'scared' || reaction === 'surprised') { c.semantic.surprise = Math.max(c.semantic.surprise || 0, rb * 0.95); c.semantic.emotion = Math.max(c.semantic.emotion || 0, rb * 0.85); }
        if (reaction === 'rage' || reaction === 'sad') { c.semantic.emotion = Math.max(c.semantic.emotion || 0, rb); }
        if (reaction === 'rage') c.semantic.surprise = Math.max(c.semantic.surprise || 0, rb * 0.6);
        c.semantic.emotion = Math.max(c.semantic.emotion || 0, rb * 0.65);
        if (reaction === 'sad') c.semantic.story = Math.max(c.semantic.story || 0, rb * 0.7);
      }
      const evLabels = [...new Set(events.map((e) => e.label))];
      const evKeys = new Set(events.map((e) => e.key));
      for (const label of evLabels) c.tags = [...new Set([...c.tags, label.toLowerCase()])].slice(0, 12);
      c.events = [...new Set([...c.events, ...evLabels])].slice(0, 8);
      c.sources = [...new Set([...c.sources, 'vision'])];
      if (evKeys.has('rare_loot') || evKeys.has('secret')) c.semantic.rarity = Math.max(c.semantic.rarity || 0, 62);
      const gameName = String(data.game || '').trim().slice(0, 60);
      const gameConf = Number.isFinite(Number(data.game_confidence)) ? clamp01(Number(data.game_confidence)) : 0;
      if (gameName && gameName.toLowerCase() !== 'unknown' && gameConf >= 0.45) {
        const cur = gameVotes.get(gameName) || { count: 0, conf: 0 };
        cur.count++; cur.conf += gameConf;
        gameVotes.set(gameName, cur);
      }
      const evidenceLines = (Array.isArray(data.evidence) ? data.evidence : []).map((x: any) => String(x).trim()).filter(Boolean).slice(0, 3);
      const visionSummary = String(data.summary || '').trim().slice(0, 300);
      const vision: NonNullable<Candidate['vision']> = {
        events: evLabels, reaction: reactionOk ? reaction : '', summary: visionSummary, evidence: evidenceLines,
        confidence, model, ...(gameName && gameName.toLowerCase() !== 'unknown' ? { game: gameName } : {}),
      };
      c.vision = { ...vision, category: undefined };
      const cat = String(data.category || '').toLowerCase();
      if (VALID_CATEGORIES.includes(cat) && cat !== 'gameplay' && !c.categoryLocked) c.categoryHint = cat;
      else if (VALID_CATEGORIES.includes(cat) && cat === 'gameplay' && !c.categoryLocked) c.categoryHint = c.categoryHint || 'gameplay';
      // If no explicit category, derive one from visible events.
      if (!c.categoryHint && (evLabels.length || reactionOk)) {
        if (['funny', 'fail', 'glitch'].some((k) => evKeys.has(k) || (reactionOk && reaction === 'laugh'))) c.categoryHint = 'funny';
        else if (['clutch', 'multi_kill', 'boss_defeat', 'headshot', 'objective'].some((k) => evKeys.has(k))) c.categoryHint = 'skillful';
        else if (['rare_loot', 'secret'].some((k) => evKeys.has(k))) c.categoryHint = 'unexpected';
        else if (evKeys.has('story')) c.categoryHint = 'dramatic';
        else if (reactionOk) c.categoryHint = 'reaction';
        else if (evLabels.length) c.categoryHint = 'gameplay';
      }
      if (!c.titleLocked) {
        const mainEvent = evLabels[0] || '';
        const reactionLabel = reactionOk ? `${reaction} reaction` : '';
        if (mainEvent && reactionLabel) { c.title = `${mainEvent} + ${reactionLabel}`.slice(0, 90); c.titleLocked = true; }
        else if (mainEvent) { c.title = mainEvent.slice(0, 90); c.titleLocked = true; }
        else if (reactionLabel) { c.title = `Streamer ${reactionLabel}`.slice(0, 90); c.titleLocked = true; }
      }
      if (visionSummary && (!c.summary || c.summary.startsWith('Loud') || c.summary.startsWith('Sudden') || c.summary.startsWith('Transcript contains') || c.summary.startsWith('Continuous') || c.summary.startsWith('Rapid'))) {
        c.summary = `Vision model (${model}) on 3 frames: ${visionSummary}`;
      }
      const evText = `Vision model (${model}) looked at 3 frames from ${fmtClock(c.start)}–${fmtClock(c.end)}: ${evLabels.length ? `visible likely ${evLabels.join(', ')}` : 'no clear game event'}${reactionOk ? `, ${reaction} reaction` : ''}${evidenceLines.length ? `; ${evidenceLines.join('; ')}` : visionSummary ? `; ${visionSummary}` : ''} (confidence ${confidence.toFixed(2)}). Model guess from sampled frames; review it.`;
      c.evidence.push({ type: 'vision', time: c.start, text: evText });
      summary.tagged++;
      void cat;
    } catch (e: any) {
      summary.failed++;
      summary.error = summary.error || String(e?.message || e || 'Vision request failed.').slice(0, 220);
      if (summary.tagged === 0) hardFailure = true;
    } finally {
      cleanupFrames(files);
    }
  }
  summary.used = summary.tagged > 0;
  let bestGame: { name: string; confidence: number } | null = null;
  for (const [name, v] of gameVotes) {
    const avg = v.conf / v.count;
    if (!bestGame || v.count > (gameVotes.get(bestGame.name)?.count || 0) || (v.count === (gameVotes.get(bestGame.name)?.count || 0) && avg > bestGame.confidence)) bestGame = { name, confidence: Math.round(avg * 100) / 100 };
  }
  summary.gameGuess = bestGame;
  return summary;
}

// ---------- Titles, summaries, tags and auto-edit suggestions ----------

export function finalizeCandidateText(c: Candidate, category: string, content: ContentProfile, game: GameProfile): { title: string; summary: string; tags: string[]; quote: string } {
  let title = String(c.title || '').replace(/\s+/g, ' ').trim();
  const quoteShort = c.quote ? c.quote.replace(/\s+/g, ' ').trim().replace(/^["']|["']$/g, '') : '';
  if (!title) {
    if (c.tags.includes('loudness jump') || c.tags.includes('loud audio')) title = 'Loud reaction peak';
    else if (c.tags.includes('fast action') || c.tags.includes('scene cut')) title = 'Fast action cut';
    else if (quoteShort) title = quoteShort.split(/\s+/).slice(0, 8).join(' ');
    else title = `${category[0]?.toUpperCase() || 'Clip'}${category.slice(1)} moment`;
  }
  // Add the quote to simple keyword/signal titles so the title says what happened.
  const generic = /^(funny moment|unexpected moment|dramatic moment|emotional moment|story moment|informative moment|clutch moment|scary moment|frag moment|boss fight|boss defeated|discovery|spoken segment|loud moment|sudden reaction peak|fast action cut|loud reaction peak|peak moment)$/i.test(title);
  if (generic && quoteShort) {
    const short = quoteShort.length > 54 ? quoteShort.slice(0, 51).trimEnd() + '…' : quoteShort;
    title = `${title}: “${short}”`;
  }
  if (title.length > 96) title = title.slice(0, 93).trimEnd() + '…';
  if (!title) title = `Highlight at ${fmtClock(c.start)}`;

  let summary = String(c.summary || '').replace(/\s+/g, ' ').trim();
  if (!summary) {
    const strongest = c.evidence[0]?.text || `Signal score from audio and visual activity near ${fmtClock(c.start)}.`;
    summary = strongest;
  }
  if (summary.length > 380) summary = summary.slice(0, 377).trimEnd() + '…';

  const tags = [...c.tags, category];
  if (game.id !== 'universal' && game.category === 'game') tags.push(game.name);
  if (c.quote) tags.push('has quote');
  if (c.chatEvent) tags.push('chat spike');
  if (c.sources.includes('speech-llm') || c.sources.includes('vision')) tags.push('AI-labelled');
  const cleanTags = [...new Set(tags.map((t) => String(t).trim()).filter(Boolean))].slice(0, 10);
  return { title, summary, tags: cleanTags, quote: quoteShort.slice(0, 300) };
}

export function buildSuggestions(
  c: Candidate, category: string, title: string, summary: string, content: ContentProfile, game: GameProfile, assetName: string, dims: DimensionScores,
): { title: string; description: string; hashtags: string[]; template: string; aspect: string } {
  const clean = (s: string) => s.replace(/[^a-z0-9]/gi, '').toLowerCase();
  const tagCandidates = [
    'shorts', 'clips', clean(category),
    game.category === 'game' && game.id !== 'universal' ? clean(game.name) : '',
    game.category === 'game' ? 'gaming' : clean(content.label),
    clean(assetName.replace(/\.[a-z0-9]+$/i, '').split(/[\s_–—-]+/).slice(0, 2).join('')) || '',
  ].filter((h) => h && h.length >= 2 && h.length <= 24);
  const hashtags = [...new Set(tagCandidates)].slice(0, 7).map((h) => `#${h}`);
  const description = `${summary || title}${c.quote ? '' : ''} Clip from “${assetName}”.`.slice(0, 480);
  // Choose effects from content: no random zooms or flashes on quiet, informative or story moments.
  let template = 'clean';
  const loud = dims.audio >= 52 || c.tags.includes('loudness jump') || c.tags.includes('loud audio');
  if (['gaming', 'livestreams', 'reactions'].includes(content.id)) {
    if (['gameplay', 'skillful', 'reaction'].includes(category) && loud) template = 'hype';
    else if (['dramatic', 'emotional'].includes(category) && dims.visual >= 55) template = 'cinematic';
    else if (category === 'funny' && loud && dims.humor >= 65) template = 'hype';
  } else if (content.id === 'storytelling' && category === 'dramatic' && dims.visual >= 55) {
    template = 'cinematic';
  }
  const aspect = content.preferredAspect || '9:16';
  return { title, description, hashtags, template, aspect };
}

export function formatDimensionsForStorage(dims: DimensionScores): Record<string, number> {
  return Object.fromEntries(DIMENSION_KEYS.map((k) => [k, Math.round((Number(dims[k]) || 0) * 10) / 10]));
}
