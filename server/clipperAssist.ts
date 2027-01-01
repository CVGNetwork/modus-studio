import { chatLLM, llmConfigured } from './ai';
import { parseJsonLoose } from './vision';

// Natural-language search across analyzed clips. Intent parsing can use the optional local
// LLM; matching and explanations always run on real stored clip metadata, scores and evidence.

export type AssistantConcept = {
  label: string;
  categories: string[];
  terms: string[];
  minDimension?: { key: string; min: number } | null;
};

export type AssistantFilters = {
  concepts: AssistantConcept[];
  maxDuration: number | null;
  minDuration: number | null;
  minScore: number;
  count: number;
  sortBy: 'score' | 'newest' | 'longest';
  excludeCategories: string[];
};

export type AssistantInterpret = {
  filters: AssistantFilters;
  method: string;
  note: string;
  usedLlm: boolean;
};

const CATEGORIES = ['funny', 'unexpected', 'skillful', 'dramatic', 'informative', 'emotional', 'memorable', 'gameplay', 'conversation', 'reaction', 'music'];

const WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, 'a couple': 2, 'a few': 4,
};

export function defaultAssistantFilters(): AssistantFilters {
  return { concepts: [], maxDuration: null, minDuration: null, minScore: 0, count: 12, sortBy: 'score', excludeCategories: [] };
}

function cleanTerm(s: string) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9\s'#-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
}

function normalizeFilters(raw: any): AssistantFilters {
  const base = defaultAssistantFilters();
  if (!raw || typeof raw !== 'object') return base;
  const concepts: AssistantConcept[] = [];
  if (Array.isArray(raw.concepts)) {
    for (const c of raw.concepts.slice(0, 5)) {
      if (!c || typeof c !== 'object') continue;
      const categories = (Array.isArray(c.categories) ? c.categories : []).map((x: any) => String(x).toLowerCase().trim()).filter((x: string) => CATEGORIES.includes(x)).slice(0, 4);
      const terms = [...new Set([...(Array.isArray(c.terms) ? c.terms : Array.isArray(c.keywords) ? c.keywords : []).map(cleanTerm).filter((t: string) => t.length >= 2), ...categories])].slice(0, 18);
      let minDimension: AssistantConcept['minDimension'] = null;
      if (c.minDimension && typeof c.minDimension === 'object' && c.minDimension.key) {
        const min = Number(c.minDimension.min);
        if (Number.isFinite(min)) minDimension = { key: String(c.minDimension.key).slice(0, 24), min: Math.max(0, Math.min(100, min)) };
      }
      if (categories.length || terms.length || minDimension) concepts.push({ label: String(c.label || categories[0] || 'filter').slice(0, 28), categories, terms, minDimension });
    }
  }
  const numOrNull = (v: any, lo: number, hi: number) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : null;
  };
  const maxDuration = numOrNull(raw.maxDuration, 3, 3600);
  const minDuration = numOrNull(raw.minDuration, 0, 3600);
  return {
    concepts,
    maxDuration, minDuration,
    minScore: Math.max(0, Math.min(100, Number(raw.minScore) || 0)),
    count: Math.max(1, Math.min(20, Math.round(Number(raw.count) || 12))),
    sortBy: raw.sortBy === 'newest' || raw.sortBy === 'longest' ? raw.sortBy : 'score',
    excludeCategories: (Array.isArray(raw.excludeCategories) ? raw.excludeCategories : []).map((x: any) => String(x).toLowerCase()).filter((x: string) => CATEGORIES.includes(x)).slice(0, 6),
  };
}

function concept(label: string, categories: string[], terms: string[], minDimension: AssistantConcept['minDimension'] = null): AssistantConcept {
  return { label, categories, terms: [...new Set([...terms.map(cleanTerm), ...categories])].filter(Boolean), minDimension };
}

export function interpretRules(queryRaw: string): AssistantInterpret {
  const q = String(queryRaw || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const filters = defaultAssistantFilters();
  const concepts: AssistantConcept[] = [];
  const add = (c: AssistantConcept) => {
    if (!concepts.some((x) => x.label === c.label)) concepts.push(c);
  };
  if (/\b(funny|funniest|humor|humorous|hilarious|comedy|laugh|laughs|laughing|joke|jokes|punchline)\b/.test(q)) {
    add(concept('Funny moments', ['funny'], ['funny', 'humor', 'humorous', 'laugh', 'laughing', 'joke', 'jokes', 'hilarious', 'comedy', 'punchline']));
  }
  if (/\b(sarcastic|sarcasm|sarcastically)\b/.test(q)) {
    add(concept('Sarcasm', ['funny'], ['sarcastic', 'sarcasm', 'yeah right', 'sure buddy', 'nice going']));
  }
  if (/\b(killed|kill|kills|died|death|deaths|eliminated|eliminations|knocked)\b/.test(q) && !/\balmost died|nearly died\b/.test(q)) {
    add(concept('Kills and deaths', ['gameplay', 'unexpected'], ['kill', 'killed', 'death', 'died', 'eliminated', 'elimination', 'knockdown', 'knocked', 'respawn']));
  }
  if (/\b(boss|bosses|boss fight|boss fights)\b/.test(q)) add(concept('Boss fights', ['gameplay', 'skillful'], ['boss', 'boss fight', 'boss defeated']));
  if (/\b(reaction|reactions|reacted|reacting)\b/.test(q) && !/chat|audience|viewer/.test(q)) {
    add(concept('Reactions', ['reaction'], ['reaction', 'laugh', 'shout', 'rage', 'scared', 'surprised', 'hype', 'streamer']));
  }
  if (/\b(chat|audience|viewers?)\b/.test(q) && /\b(explod\w*|went (wild|crazy)|wild|crazy|spike[sd]?|react\w*|spam\w*|blew up|hyped?)\b/.test(q)) {
    add(concept('Chat reaction spikes', [], ['chat spike', 'chat reaction', 'audience', 'chat exploded', 'chat went wild', 'chat reacts'], { key: 'audience', min: 40 }));
  } else if (/\b(chat|audience)\b/.test(q) && /\b(react\w*|moment|moments|clip|clips)\b/.test(q)) {
    add(concept('Audience reaction', [], ['chat spike', 'chat reaction', 'audience', 'chat'], { key: 'audience', min: 25 }));
  }
  if (/\b(impressive|best gameplay|insane gameplay|skillful|skilled|clutch|clutches|outplay|plays?|play)\b/.test(q) && !/funny|joke/.test(q)) {
    add(concept('Impressive gameplay', ['gameplay', 'skillful'], ['clutch', 'skillful', 'skill', 'boss', 'multi-kill', 'headshot', 'ace', 'combo', 'outplay', 'world record', 'speedrun', 'gameplay', 'pentakill']));
  }
  if (/\b(gameplay|gaming)\b/.test(q) && !/\b(ignore|skip|no)\b.{0,20}\bgameplay\b/.test(q) && !/funny|impressive|clutch/.test(q)) {
    add(concept('Gameplay', ['gameplay', 'skillful'], ['gameplay', 'game', 'kill', 'boss', 'victory', 'clutch', 'objective']));
  }
  if (/\b(conversation|conversations|podcast|talk|talking|interview|discussion|story|stories)\b/.test(q)) {
    add(concept('Conversations and stories', ['conversation', 'memorable'], ['conversation', 'podcast', 'story', 'interview', 'discussion', 'quote', 'talking']));
  }
  if (/\b(unexpected|surprising|surprise|surprises|unpredictable|sudden|out of nowhere)\b/.test(q)) {
    add(concept('Unexpected events', ['unexpected'], ['unexpected', 'surprise', 'surprising', 'sudden', 'out of nowhere', 'no way', 'glitch', 'insane']));
  }
  if (/\b(almost died|almost lost|nearly died|near death|close call|one hp|clutch)\b/.test(q)) {
    add(concept('Near-death and clutch', ['skillful', 'dramatic'], ['almost died', 'almost lost', 'nearly died', 'near death', 'one hp', 'last hp', 'clutch', 'close call']));
  }
  if (/\b(went wrong|went completely wrong|fail|fails|failed|failure|blooper|mistake|disaster|backfired|messed up)\b/.test(q)) {
    add(concept('Moments that went wrong', ['funny', 'unexpected'], ['went wrong', 'fail', 'failed', 'mistake', 'oops', 'glitch', 'backfired', 'messed up', 'choked']));
  }
  if (/\b(insane|crazy|wild|legendary)\b/.test(q) && !concepts.length) {
    add(concept('Wild moments', ['unexpected', 'memorable', 'funny'], ['insane', 'crazy', 'wild', 'unexpected', 'legendary', 'loud reaction']));
  }
  if (/\b(short|shorts|tiktok|reels?|vertical)\b/.test(q)) filters.maxDuration = 60;
  if (/\b(ignore|skip|exclude|no)\b.{0,24}\b(ordinary )?gameplay\b/.test(q)) filters.excludeCategories.push('gameplay');
  if (/\b(ignore|skip|exclude|no)\b.{0,24}\b(music|talking|conversation)s?\b/.test(q)) {
    if (/music/.test(q)) filters.excludeCategories.push('music');
    if (/talking|conversation/.test(q)) filters.excludeCategories.push('conversation');
  }
  if (/\b(above|over|at least|score)\s+(\d{2,3})\b/.test(q)) {
    const m = q.match(/\b(?:above|over|at least|score)\s+(\d{2,3})\b/);
    if (m) filters.minScore = Math.max(0, Math.min(100, Number(m[1])));
  }
  const countMatch = q.match(/\b(?:find|give|show|pick|top|best)\s+(?:me\s+)?(?:the\s+)?(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|\d{1,2}|a couple|a few)\b/) || q.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2})\s+(?:funniest|best|funny|good|great|top)\b/);
  if (countMatch) {
    const key = countMatch[1];
    filters.count = WORD_NUMBERS[key] || Number(key) || 12;
  } else if (/\b(every|all)\b/.test(q)) filters.count = 20;
  if (/\b(newest|latest|recent)\b/.test(q)) filters.sortBy = 'newest';
  else if (/\b(longest)\b/.test(q)) filters.sortBy = 'longest';
  if (/\b(ignore|skip|exclude)\b/.test(q) && /\bordinary gameplay\b/.test(q)) filters.concepts = concepts;
  filters.concepts = concepts.slice(0, 4);
  filters.count = Math.max(1, Math.min(20, filters.count));
  const desc = describeFilters(filters);
  return {
    filters,
    method: 'Keyword rules (no LLM needed)',
    note: `Matched from saved clip titles, categories, tags, reasons, evidence, quotes and score dimensions. ${desc}`,
    usedLlm: false,
  };
}

function describeFilters(f: AssistantFilters): string {
  const parts: string[] = [];
  if (f.concepts.length) parts.push(`filters: ${f.concepts.map((c) => `${c.label}${c.minDimension ? ` (${c.minDimension.key} ≥ ${c.minDimension.min})` : ''}`).join(' + ')}`);
  if (f.maxDuration) parts.push(`duration ≤ ${f.maxDuration}s`);
  if (f.minDuration) parts.push(`duration ≥ ${f.minDuration}s`);
  if (f.minScore) parts.push(`score ≥ ${f.minScore}`);
  if (f.excludeCategories.length) parts.push(`excluded categories: ${f.excludeCategories.join(', ')}`);
  parts.push(`sort: ${f.sortBy}`);
  parts.push(`limit: ${f.count}`);
  return `Search ${parts.join('; ')}.`;
}

export async function interpretAssistantQuery(query: string): Promise<AssistantInterpret> {
  const rule = interpretRules(query);
  const cfg = llmConfigured();
  if (!cfg.ready) return rule;
  try {
    const prompt = `Convert this video clip library request into JSON search filters. Request: "${String(query).slice(0, 500)}"

Fields:
- "concepts": array of AND filters. Each concept has "label", "categories" (subset of ${CATEGORIES.join(', ')}), "terms" (lowercase words or short phrases that may appear in clip titles, summaries, quotes, evidence, tags, reasons or asset names), and optional "minDimension" {"key":"audience","min":40} when the user asks about chat/audience reaction spikes.
- "maxDuration": seconds or null. Use 60 for YouTube Shorts, TikTok or Reels requests.
- "minDuration": seconds or null.
- "minScore": 0-100.
- "count": 1-20. If the user gives a number, use it; if the user says every/all, use 20; otherwise 12.
- "sortBy": "score" | "newest" | "longest".
- "excludeCategories": array of categories to ignore when the user says to ignore them.

Rules: only encode what the user asks. Do not invent concepts. For example "funniest moments where chat exploded" gives a funny concept (categories ["funny"], terms ["funny","laugh","joke","humor"]) and a chat concept (categories [], terms ["chat spike","chat","audience"], minDimension {"key":"audience","min":40}). Return ONLY this JSON object.`;
    const raw = await chatLLM([
      { role: 'system', content: 'You convert natural-language clip searches into strict JSON filters for a metadata search. Return JSON only. Never invent clips or events.' },
      { role: 'user', content: prompt },
    ], { json: true, temperature: 0.1, maxTokens: 600, timeoutMs: 25000 });
    const data = parseJsonLoose(raw);
    if (!data || typeof data !== 'object') return { ...rule, note: `${rule.note} The LLM reply was not valid JSON, so keyword rules were used instead.` };
    const f = normalizeFilters(data);
    // If the LLM returned an empty filter set for a query that rules understood, keep the rule result.
    const hasMeaning = f.concepts.length || f.maxDuration || f.minDuration || f.minScore || f.excludeCategories.length;
    if (!hasMeaning && rule.filters.concepts.length) return { ...rule, note: `${rule.note} The LLM returned no filters, so keyword rules were used instead.` };
    return {
      filters: f, usedLlm: true,
      method: `Local LLM (${cfg.model}) parsed the request; matching ran on saved clip metadata and evidence`,
      note: `The model parsed the request into search filters; clips are matched against saved scores, categories, tags and evidence, not guessed. ${describeFilters(f)}`,
    };
  } catch (e: any) {
    return { ...rule, note: `${rule.note} The LLM parser was not reachable (${String(e?.message || e).slice(0, 100)}), so keyword rules were used.` };
  }
}

export type AssistantClip = {
  id: string; asset_id: string; title: string; start: number; end: number; score: number; status: string;
  category: string; classification: string; summary: string; quote: string; tags: string[]; reasons: string[];
  evidence: { type?: string; text: string }[]; suggestions: any; dimensions: Record<string, number>;
  profile: string; favorite: boolean; exported_asset_id?: string | null; assetName?: string; assetFileUrl?: string; assetThumbUrl?: string;
  created_at: string;
};

export type AssistantMatch = AssistantClip & { matchScore: number; matchReasons: string[] };

function clipText(c: AssistantClip): string {
  const parts: (string | undefined)[] = [
    c.title, c.summary, c.quote, c.category, c.classification, c.profile, c.assetName,
    ...(c.tags || []), ...(c.reasons || []), ...((c.evidence || []).map((e) => e?.text)),
    c.suggestions?.title, c.suggestions?.description, ...(c.suggestions?.hashtags || []),
  ];
  return parts.filter(Boolean).join(' ').toLowerCase();
}

function matchConcept(c: AssistantClip, text: string, con: AssistantConcept): { ok: boolean; score: number; why: string[] } {
  let ok = false; let score = 0; const why: string[] = [];
  if (con.minDimension) {
    const v = Number(c.dimensions?.[con.minDimension.key] || 0);
    if (v < con.minDimension.min) return { ok: false, score: 0, why: [] };
    ok = true; score += 5;
    why.push(`${con.minDimension.key} score ${Math.round(v)} ≥ ${con.minDimension.min}`);
  }
  if (con.categories.includes(String(c.category || '').toLowerCase())) {
    ok = true; score += 8; why.push(`category ${c.category}`);
  }
  const hitTerms = con.terms.filter((t) => t && text.includes(t));
  if (hitTerms.length) {
    ok = true; score += Math.min(8, 3 + hitTerms.length); why.push(`mentions ${hitTerms.slice(0, 3).map((t) => `"${t}"`).join(', ')}`);
  }
  return { ok, score, why };
}

export function searchAssistantClips(clips: AssistantClip[], f: AssistantFilters): { matches: AssistantMatch[]; relaxed: boolean; note: string } {
  const prep = clips.filter((c) => c.status !== 'rejected').map((c) => ({ c, text: clipText(c) }));
  const basePass = (c: AssistantClip) => {
    const dur = Math.max(0, (Number(c.end) || 0) - (Number(c.start) || 0));
    if (f.maxDuration !== null && dur > f.maxDuration + 0.05) return false;
    if (f.minDuration !== null && dur < f.minDuration - 0.05) return false;
    if ((Number(c.score) || 0) < f.minScore) return false;
    if (f.excludeCategories.includes(String(c.category || '').toLowerCase())) return false;
    return true;
  };
  const evaluate = (required: AssistantConcept[]) => {
    const found: AssistantMatch[] = [];
    for (const { c, text } of prep) {
      if (!basePass(c)) continue;
      let allOk = true; let bonus = 0; const why: string[] = [];
      for (const con of required) {
        const m = matchConcept(c, text, con);
        if (!m.ok) { allOk = false; break; }
        bonus += m.score; why.push(`${con.label}: ${m.why.join(', ')}`);
      }
      if (!allOk) continue;
      found.push({ ...c, matchScore: Math.round(((Number(c.score) || 0) + bonus) * 10) / 10, matchReasons: why });
    }
    return found;
  };
  let required = f.concepts;
  let matches = required.length ? evaluate(required) : prep.filter(({ c }) => basePass(c)).map(({ c }) => ({ ...c, matchScore: Number(c.score) || 0, matchReasons: [] as string[] }));
  let relaxed = false;
  let note = '';
  if (!matches.length && required.length > 1) {
    // Try the main (first) concept only, and say so honestly.
    required = [f.concepts[0]];
    matches = evaluate(required);
    if (matches.length) { relaxed = true; note = 'No clip matched every part of the request. Results below match only the main part. Add more analyzed clips with speech, vision or chat data, or loosen the filters.'; }
  }
  if (!matches.length) {
    note = note || (f.concepts.length
      ? 'No saved clip matched these filters. Analyze more recordings with speech/vision enabled, import a matching chat log, or change the request. The assistant never invents clips.'
      : 'No saved clip is in the library yet. Run Analyze footage in Auto Clipper Studio first.');
  }
  const sorted = matches.sort((a, b) => {
    if (f.sortBy === 'newest') return String(b.created_at || '').localeCompare(String(a.created_at || '')) || b.matchScore - a.matchScore;
    if (f.sortBy === 'longest') return (b.end - b.start) - (a.end - a.start) || b.matchScore - a.matchScore;
    return b.matchScore - a.matchScore || b.score - a.score;
  }).slice(0, f.count);
  return { matches: sorted, relaxed, note };
}
