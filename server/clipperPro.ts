import { existsSync, statSync } from 'node:fs';
import { db, now, parseJson, getSetting, setSetting } from './db';
import { analyzeMediaSignals, transcribeWithWhisper, type MediaSignals, type AssCue, type WhisperWord } from './media';
import { extractFrames, cleanupFrames, parseJsonLoose } from './vision';
import { chatLLM, llmConfigured } from './ai';

// MODUS Auto Clipper intelligence engine.
// Local signals come from FFmpeg. Speech and semantic scores come only from the optional
// Whisper and LLM endpoints configured in Settings, or from imported chat logs / rules.
// Nothing here invents a game event or an emotion score without evidence.

export type DimensionKey =
  | 'entertainment' | 'surprise' | 'emotion' | 'skill' | 'rarity' | 'humor' | 'audience'
  | 'audio' | 'visual' | 'story' | 'context' | 'replay' | 'standalone' | 'hook' | 'payoff';

export const DIMENSION_KEYS: DimensionKey[] = [
  'entertainment', 'surprise', 'emotion', 'skill', 'rarity', 'humor', 'audience',
  'audio', 'visual', 'story', 'context', 'replay', 'standalone', 'hook', 'payoff',
];

export const DIMENSION_LABELS: Record<DimensionKey, string> = {
  entertainment: 'Entertainment', surprise: 'Surprise', emotion: 'Emotional intensity', skill: 'Gameplay skill',
  rarity: 'Rarity', humor: 'Humor', audience: 'Audience reaction', audio: 'Audio intensity', visual: 'Visual importance',
  story: 'Story significance', context: 'Context completeness', replay: 'Replay value', standalone: 'Standalone quality',
  hook: 'Opening hook', payoff: 'Ending payoff',
};

type DimensionWeights = Record<DimensionKey, number>;
export type DimensionScores = Record<DimensionKey, number>;

export function emptyDimensions(): DimensionScores {
  return Object.fromEntries(DIMENSION_KEYS.map((k) => [k, 0])) as DimensionScores;
}

function normalizeWeights(raw: Partial<DimensionWeights> | undefined, fallback: DimensionWeights): DimensionWeights {
  const out = { ...fallback };
  if (raw && typeof raw === 'object') {
    for (const k of DIMENSION_KEYS) {
      const v = Number((raw as any)[k]);
      if (Number.isFinite(v)) out[k] = Math.max(0, Math.min(5, v));
    }
  }
  const total = DIMENSION_KEYS.reduce((s, k) => s + out[k], 0) || 1;
  for (const k of DIMENSION_KEYS) out[k] = out[k] / total;
  return out;
}

function clamp(n: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, n)); }
function clamp01(n: number) { return clamp(n, 0, 1); }
function r1(n: number) { return Math.round(n * 10) / 10; }
function r2(n: number) { return Math.round(n * 100) / 100; }
function fmtClock(sec: number) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
}

// ---------- Content and scoring profiles ----------

export type ContentProfile = {
  id: string; label: string; description: string; weights: DimensionWeights;
  preMargin: number; postMargin: number; minDuration: number; maxDuration: number;
  preferredTemplate: string; preferredAspect: string;
};

function contentProfile(
  id: string, label: string, description: string, weights: Partial<DimensionWeights>,
  extra: Partial<Pick<ContentProfile, 'preMargin' | 'postMargin' | 'minDuration' | 'maxDuration' | 'preferredTemplate' | 'preferredAspect'>> = {},
): ContentProfile {
  const base = emptyDimensions() as unknown as DimensionWeights;
  for (const k of DIMENSION_KEYS) base[k] = 0.01;
  return {
    id, label, description, weights: normalizeWeights(weights, base),
    preMargin: extra.preMargin ?? 2.5, postMargin: extra.postMargin ?? 4.5,
    minDuration: extra.minDuration ?? 8, maxDuration: extra.maxDuration ?? 45,
    preferredTemplate: extra.preferredTemplate ?? 'clean', preferredAspect: extra.preferredAspect ?? '9:16',
  };
}

export const CONTENT_PROFILES: Record<string, ContentProfile> = {
  universal: contentProfile('universal', 'Universal', 'Balanced model for mixed footage.', {
    entertainment: .12, surprise: .08, emotion: .06, skill: .06, rarity: .04, humor: .08, audience: .04, audio: .07, visual: .07,
    story: .06, context: .08, replay: .05, standalone: .07, hook: .06, payoff: .06,
  }, { preMargin: 2.5, postMargin: 4.5 }),
  gaming: contentProfile('gaming', 'Gaming', 'Weights skill, visual events, rarity and payoff. Loud noise alone is not enough.', {
    entertainment: .10, surprise: .08, emotion: .04, skill: .18, rarity: .06, humor: .02, audience: .04, audio: .08, visual: .14,
    story: .02, context: .06, replay: .06, standalone: .03, hook: .04, payoff: .05,
  }, { preMargin: 3, postMargin: 5, minDuration: 10, maxDuration: 35, preferredTemplate: 'clean', preferredAspect: '9:16' }),
  funny: contentProfile('funny', 'Funny moments', 'Favors jokes, punchlines, laughter and complete comedic setups, including quiet ones.', {
    entertainment: .14, surprise: .09, emotion: .05, skill: 0, rarity: .01, humor: .27, audience: .05, audio: .06, visual: .03,
    story: .03, context: .08, replay: .05, standalone: .07, hook: .03, payoff: .04,
  }, { preMargin: 4, postMargin: 4.5, minDuration: 8, maxDuration: 30, preferredTemplate: 'clean' }),
  podcasts: contentProfile('podcasts', 'Podcasts', 'Favors stories, strong opinions, punchlines and complete context.', {
    entertainment: .08, surprise: .03, emotion: .06, skill: 0, rarity: .02, humor: .13, audience: .03, audio: .02, visual: .01,
    story: .22, context: .12, replay: .05, standalone: .11, hook: .06, payoff: .06,
  }, { preMargin: 5, postMargin: 5, minDuration: 20, maxDuration: 90, preferredTemplate: 'clean', preferredAspect: '9:16' }),
  reactions: contentProfile('reactions', 'Reactions', 'Favors sudden emotional reactions, surprise and visual reaction shots.', {
    entertainment: .14, surprise: .15, emotion: .20, skill: 0, rarity: .02, humor: .08, audience: .07, audio: .11, visual: .08,
    story: .01, context: .03, replay: .05, standalone: .02, hook: .01, payoff: .03,
  }, { preMargin: 3, postMargin: 5, minDuration: 6, maxDuration: 25, preferredTemplate: 'hype' }),
  interviews: contentProfile('interviews', 'Interviews', 'Favors strong answers, memorable quotes and complete questions and answers.', {
    entertainment: .07, surprise: .05, emotion: .11, skill: .02, rarity: .02, humor: .07, audience: .02, audio: .03, visual: .04,
    story: .18, context: .12, replay: .04, standalone: .10, hook: .06, payoff: .07,
  }, { preMargin: 4, postMargin: 4, minDuration: 15, maxDuration: 75, preferredTemplate: 'clean' }),
  tutorials: contentProfile('tutorials', 'Tutorials', 'Favors clear explanations, useful steps and standalone lessons.', {
    entertainment: .05, surprise: .03, emotion: .02, skill: .05, rarity: .02, humor: .03, audience: .02, audio: .03, visual: .09,
    story: .14, context: .15, replay: .07, standalone: .17, hook: .07, payoff: .06,
  }, { preMargin: 3, postMargin: 3, minDuration: 15, maxDuration: 90, preferredTemplate: 'clean', preferredAspect: '16:9' }),
  commentary: contentProfile('commentary', 'Commentary', 'Favors opinions, funny remarks and strong spoken segments.', {
    entertainment: .12, surprise: .07, emotion: .07, skill: .04, rarity: .01, humor: .11, audience: .06, audio: .06, visual: .06,
    story: .11, context: .08, replay: .05, standalone: .06, hook: .05, payoff: .05,
  }, { preMargin: 3.5, postMargin: 4.5, minDuration: 15, maxDuration: 70 }),
  storytelling: contentProfile('storytelling', 'Storytelling', 'Favors setup, turn and payoff across a complete story.', {
    entertainment: .08, surprise: .08, emotion: .14, skill: 0, rarity: .02, humor: .08, audience: .03, audio: .04, visual: .03,
    story: .22, context: .09, replay: .04, standalone: .07, hook: .04, payoff: .08,
  }, { preMargin: 5, postMargin: 5, minDuration: 25, maxDuration: 120, preferredTemplate: 'clean' }),
  livestreams: contentProfile('livestreams', 'Livestreams', 'Combines game events, streamer reactions and chat spikes.', {
    entertainment: .11, surprise: .07, emotion: .07, skill: .08, rarity: .03, humor: .11, audience: .10, audio: .07, visual: .07,
    story: .03, context: .06, replay: .06, standalone: .04, hook: .04, payoff: .06,
  }, { preMargin: 3.5, postMargin: 5, minDuration: 10, maxDuration: 45 }),
  music: contentProfile('music', 'Music content', 'Favors musical peaks, drops and strong visual moments.', {
    entertainment: .12, surprise: .05, emotion: .13, skill: .04, rarity: .02, humor: .01, audience: .04, audio: .22, visual: .16,
    story: .01, context: .05, replay: .05, standalone: .02, hook: .04, payoff: .04,
  }, { preMargin: 3, postMargin: 4, minDuration: 10, maxDuration: 40 }),
};

// ---------- Game recognition profiles ----------

export type GameEventRule = { key: string; label: string; keywords: string[]; weight: number; category?: string };
export type GameProfileConfig = {
  description: string;
  events: GameEventRule[];
  weights: Partial<DimensionWeights>;
  preMargin?: number;
  postMargin?: number;
  minDuration?: number;
  maxDuration?: number;
  preferredTemplate?: string;
  preferredAspect?: string;
};
export type GameProfile = {
  id: string; name: string; category: string; description: string; builtin: boolean;
  config: GameProfileConfig; created_at?: string; updated_at?: string;
};

function ev(key: string, label: string, keywords: string[], weight = 1, category?: string): GameEventRule {
  return { key, label, keywords, weight, category };
}

type BuiltinSeed = { id: string; name: string; category: string; description: string; events: GameEventRule[]; weights?: Partial<DimensionWeights>; pre?: number; post?: number; min?: number; max?: number };

const BUILTIN_GAME_SEEDS: BuiltinSeed[] = [
  {
    id: 'universal', name: 'Universal', category: 'general',
    description: 'Any game or content type. Uses audio peaks, scene cuts, speech and optional vision.',
    events: [
      ev('clutch', 'Clutch moment', ['clutch', '1v1', '1v2', '1v3', '1v4', '1v5', 'last second', 'comeback', 'match point'], 1.2, 'skillful'),
      ev('victory', 'Victory', ['victory', 'we won', 'win', 'winner', 'champion', 'gg'], 1.0, 'gameplay'),
      ev('defeat', 'Defeat', ['defeat', 'we lost', 'lost', 'game over', 'you died'], 0.65, 'unexpected'),
      ev('fail', 'Fail moment', ['fail', 'failed', 'mistake', 'oops', 'my bad', 'i messed up', 'went wrong'], 0.8, 'funny'),
      ev('funny', 'Funny moment', ['funny', 'hilarious', 'laugh', 'joke', 'lmao', 'what the'], 0.8, 'funny'),
    ],
  },
  {
    id: 'fps', name: 'FPS / Shooter', category: 'game',
    description: 'FPS, tactical shooter and arena shooter cue sets.',
    events: [
      ev('kill', 'Kill', ['kill', 'killed', 'eliminated', 'frag', 'headshot', 'one tap', 'picked off'], 0.8, 'gameplay'),
      ev('multi_kill', 'Multi-kill', ['double kill', 'triple kill', 'quad kill', 'multi kill', 'ace', 'team wipe', 'wipe'], 1.3, 'skillful'),
      ev('headshot', 'Headshot', ['headshot', 'one tap', 'sniped', 'no scope', 'noscope'], 1.0, 'skillful'),
      ev('clutch', 'Clutch play', ['clutch', '1v1', '1v2', '1v3', '1v4', '1v5', 'clutched', 'defuse'], 1.3, 'skillful'),
      ev('victory', 'Victory', ['victory', 'we won', 'round win', 'match win', 'gg'], 1.0, 'gameplay'),
      ev('defeat', 'Death or defeat', ['died', 'death', 'defeat', 'we lost', 'lost the round'], 0.6, 'unexpected'),
      ev('fail', 'Fail moment', ['fail', 'missed', 'team killed', 'friendly fire', 'my bad', 'oops'], 0.8, 'funny'),
    ],
    weights: { skill: .22, visual: .16, surprise: .09, payoff: .06 },
  },
  {
    id: 'battle_royale', name: 'Battle Royale', category: 'game',
    description: 'Battle royale cue set: final circles, knockouts, revives and wins.',
    events: [
      ev('victory', 'Victory Royale', ['victory royale', 'chicken dinner', 'winner winner', 'we won', 'last one standing', 'win'], 1.4, 'gameplay'),
      ev('clutch', 'Last-circle clutch', ['final circle', 'last circle', 'zone', 'storm', 'clutch', '1v1', '1v2', '1v3', '1v4'], 1.3, 'skillful'),
      ev('knockdown', 'Knockout', ['knocked', 'knockdown', 'downed', 'eliminated', 'thirst', 'finish'], 0.9, 'gameplay'),
      ev('revive', 'Revive', ['revive', 'revived', 'respawn', 'reboot', 'card'], 0.75, 'gameplay'),
      ev('elimination', 'Kill', ['kill', 'killed', 'elimination', 'headshot', 'snipe'], 0.85, 'gameplay'),
      ev('defeat', 'Eliminated', ['eliminated', 'died', 'third party', 'third-partied', 'fell off', 'we lost'], 0.65, 'unexpected'),
      ev('loot', 'Rare loot', ['legendary', 'golden', 'mythic', 'rare drop', 'loot'], 0.8, 'unexpected'),
    ],
    weights: { skill: .2, rarity: .08, visual: .13, surprise: .1, payoff: .07 },
  },
  {
    id: 'moba', name: 'MOBA', category: 'game',
    description: 'MOBA cue set: multikills, objectives, towers and team fights.',
    events: [
      ev('multi_kill', 'Multikill', ['double kill', 'triple kill', 'quadra kill', 'penta kill', 'pentakill', 'ace'], 1.4, 'skillful'),
      ev('objective', 'Major objective', ['baron', 'dragon', 'nashor', 'rift herald', 'steal', 'stolen', 'elder'], 1.2, 'gameplay'),
      ev('objective', 'Tower or inhibitor', ['tower', 'inhibitor', 'nexus', 'backdoor', 'base race'], 1.0, 'gameplay'),
      ev('clutch', 'Team-fight clutch', ['clutch', 'team fight', 'teamfight', '1v2', '1v3', 'comeback', 'outplay'], 1.2, 'skillful'),
      ev('victory', 'Victory', ['victory', 'gg', 'we won', 'match win'], 1.0, 'gameplay'),
      ev('fail', 'Fail', ['missed smite', 'fail', 'threw', 'int', 'my bad', 'got caught'], 0.75, 'funny'),
    ],
    weights: { skill: .22, story: .04, visual: .14, surprise: .1, payoff: .07 },
  },
  {
    id: 'horror', name: 'Horror', category: 'game',
    description: 'Horror cue set: jump scares, chases and scared reactions.',
    events: [
      ev('jump_scare', 'Jump scare', ['jump scare', 'jumpscare', 'scared', 'scream', 'screamed', 'monster', 'behind you'], 1.3, 'unexpected'),
      ev('chase', 'Chase', ['chase', 'chased', 'run', 'running', 'hide', 'hiding', 'locked'], 0.9, 'dramatic'),
      ev('discovery', 'Discovery', ['secret', 'hidden', 'found', 'clue', 'note', 'door'], 0.8, 'unexpected'),
      ev('fail', 'Death or fail', ['died', 'death', 'killed me', 'caught', 'game over', 'fail'], 0.75, 'unexpected'),
    ],
    weights: { surprise: .16, emotion: .14, audio: .13, visual: .12, context: .045 },
    pre: 4, post: 5,
  },
  {
    id: 'racing', name: 'Racing', category: 'game',
    description: 'Racing cue set: overtakes, drifts, crashes and finishes.',
    events: [
      ev('overtake', 'Overtake', ['overtake', 'overtook', 'passed', 'pass', 'inside line'], 0.9, 'skillful'),
      ev('finish', 'Photo finish', ['photo finish', 'finish line', 'won', 'win', 'first place', 'P1', 'new record'], 1.4, 'gameplay'),
      ev('drift', 'Drift', ['drift', 'drifting', 'perfect drift', 'clean lap'], 0.8, 'skillful'),
      ev('crash', 'Crash', ['crash', 'crashed', 'wall', 'spin', 'spun out', 'flip'], 0.85, 'unexpected'),
      ev('fail', 'Fail', ['wrong way', 'missed checkpoint', 'penalty', 'last place', 'fail'], 0.7, 'funny'),
    ],
    weights: { skill: .2, visual: .16, surprise: .1, payoff: .07 },
    pre: 4, post: 4.5,
  },
  {
    id: 'sports', name: 'Sports', category: 'game',
    description: 'Sports game and sports broadcast cue set.',
    events: [
      ev('goal', 'Goal or score', ['goal', 'touchdown', 'score', 'scored', 'buzzer beater', 'home run', 'slam dunk', 'three pointer'], 1.2, 'skillful'),
      ev('clutch', 'Clutch play', ['clutch', 'game winner', 'match point', 'penalty save', 'last second', 'comeback'], 1.3, 'skillful'),
      ev('save', 'Big save', ['save', 'saved', 'block', 'interception', 'catch'], 0.9, 'gameplay'),
      ev('victory', 'Victory', ['win', 'victory', 'champions', 'won'], 1.0, 'gameplay'),
      ev('fail', 'Fail', ['missed', 'fail', 'own goal', 'air ball', 'dropped'], 0.75, 'funny'),
    ],
    weights: { skill: .2, emotion: .09, visual: .15, surprise: .1, payoff: .08 },
  },
  {
    id: 'rpg', name: 'RPG / Boss', category: 'game',
    description: 'RPG and boss-fight cue set: boss phases, rare loot and story reveals.',
    events: [
      ev('boss', 'Boss fight', ['boss', 'phase two', 'second phase', 'final phase', 'mini boss'], 1.2, 'gameplay'),
      ev('boss_defeat', 'Boss defeated', ['boss down', 'boss defeated', 'boss killed', 'finally beat', 'after so many tries'], 1.4, 'skillful'),
      ev('rare_loot', 'Rare loot', ['legendary', 'mythic', 'exotic', 'rare drop', 'god roll', 'set item', 'unique'], 1.1, 'unexpected'),
      ev('secret', 'Secret or easter egg', ['secret', 'easter egg', 'hidden area', 'secret ending', 'found a hidden'], 1.0, 'unexpected'),
      ev('story', 'Story reveal', ['story', 'cutscene', 'reveal', 'twist', 'ending', 'he was', 'she was'], 0.9, 'dramatic'),
      ev('near_death', 'Near death', ['one hp', 'low health', 'almost died', 'nearly died', 'last hit', 'clutch'], 1.1, 'dramatic'),
      ev('fail', 'Fail', ['died', 'death', 'failed', 'mistake', 'got greedy'], 0.7, 'unexpected'),
    ],
    weights: { skill: .19, rarity: .1, story: .08, visual: .13, surprise: .09, context: .06 },
    pre: 3.5, post: 5.5, min: 12, max: 45,
  },
  {
    id: 'sandbox', name: 'Sandbox / Creative', category: 'game',
    description: 'Sandbox, building and physics game cue set: glitches, builds and funny failures.',
    events: [
      ev('glitch', 'Glitch or physics fail', ['glitch', 'physics', 'bug', 'flying', 'launched', 'broke', 'clip', 'clipped'], 1.0, 'funny'),
      ev('build', 'Impressive build', ['built', 'build', 'finished', 'contraption', 'machine', 'factory'], 0.85, 'gameplay'),
      ev('fail', 'Fail', ['fail', 'exploded', 'died', 'fell', 'missed', 'my bad', 'oops'], 0.8, 'funny'),
      ev('discovery', 'Discovery', ['secret', 'found', 'easter egg', 'hidden', 'new'], 0.85, 'unexpected'),
      ev('funny', 'Funny moment', ['funny', 'hilarious', 'laugh', 'joke', 'what the'], 0.9, 'funny'),
    ],
    weights: { humor: .1, surprise: .12, visual: .12, entertainment: .09 },
  },
  {
    id: 'party', name: 'Party / Social Deduction', category: 'game',
    description: 'Party and social deduction cue set: betrayals, votes and reveals.',
    events: [
      ev('betrayal', 'Betrayal', ['betray', 'betrayed', 'traitor', 'liar', 'lying', 'backstab', 'sus'], 1.1, 'dramatic'),
      ev('reveal', 'Role reveal', ['impostor', 'imposter', 'ejected', 'vote', 'voted', 'crewmate', 'was the'], 0.95, 'unexpected'),
      ev('clutch', 'Clutch win', ['clutch', 'last second', 'we won', 'win', 'comeback'], 1.1, 'skillful'),
      ev('fail', 'Fail', ['wrong vote', 'self report', 'fail', 'threw', 'mistake'], 0.75, 'funny'),
      ev('funny', 'Funny moment', ['funny', 'laugh', 'hilarious', 'joke', 'what'], 0.8, 'funny'),
    ],
    weights: { humor: .13, surprise: .11, story: .06, emotion: .07 },
  },
  {
    id: 'platformer', name: 'Platformer / Speedrun', category: 'game',
    description: 'Platformer and speedrun cue set: skips, records and no-hit runs.',
    events: [
      ev('record', 'Record or personal best', ['world record', 'personal best', 'new record', 'PB', 'sub'], 1.3, 'skillful'),
      ev('shortcut', 'Skip or shortcut', ['skip', 'skipped', 'shortcut', 'clip', 'clipped', 'out of bounds', 'oob'], 1.1, 'skillful'),
      ev('clutch', 'Frame-perfect or clutch', ['frame perfect', 'pixel perfect', 'clutch', 'one try', 'no hit', 'no damage'], 1.2, 'skillful'),
      ev('deathless', 'Deathless run', ['deathless', 'no deaths', 'flawless', 'perfect run'], 1.25, 'skillful'),
      ev('fail', 'Fail or choke', ['choked', 'died', 'fail', 'missed', 'so close', 'one pixel'], 0.85, 'unexpected'),
      ev('glitch', 'Glitch', ['glitch', 'bug', 'physics', 'launched', 'wall clip'], 0.85, 'funny'),
    ],
    weights: { skill: .25, rarity: .09, visual: .13, surprise: .09, payoff: .07 },
    pre: 2.5, post: 4,
  },
  {
    id: 'fighting', name: 'Fighting', category: 'game',
    description: 'Fighting game cue set: combos, perfects, parries and KO finishes.',
    events: [
      ev('combo', 'Combo', ['combo', 'combo string', 'juggle', 'touch of death', 'toD'], 1.05, 'skillful'),
      ev('perfect', 'Perfect or dominant round', ['perfect', 'flawless', 'double perfect', 'no damage'], 1.35, 'skillful'),
      ev('clutch', 'Clutch comeback', ['clutch', 'comeback', 'reverse sweep', 'last pixel', 'magic pixel', 'rage quit'], 1.3, 'skillful'),
      ev('ko', 'KO finish', ['KO', 'knockout', 'finisher', 'super finish', 'fatality'], 1.1, 'gameplay'),
      ev('fail', 'Fail', ['dropped combo', 'fail', 'missed', 'whiffed', 'mistake'], 0.75, 'funny'),
    ],
    weights: { skill: .24, surprise: .1, visual: .14, payoff: .07 },
  },
  {
    id: 'survival', name: 'Survival / Crafting', category: 'game',
    description: 'Survival and crafting cue set: hordes, raids, tames and close calls.',
    events: [
      ev('horde', 'Horde or raid', ['horde', 'raid', 'swarmed', 'siege', 'wave', 'blood moon'], 1.2, 'dramatic'),
      ev('near_death', 'Near death', ['one hp', 'almost died', 'starving', 'freezing', 'last hit', 'clutch'], 1.1, 'dramatic'),
      ev('discovery', 'Rare find', ['legendary', 'rare', 'blueprint', 'tamed', 'tame', 'found a'], 0.9, 'unexpected'),
      ev('build', 'Base build', ['base', 'built', 'finished the base', 'trap', 'farm'], 0.75, 'gameplay'),
      ev('fail', 'Fail', ['died', 'lost everything', 'destroyed', 'blew up', 'fail'], 0.85, 'funny'),
    ],
    weights: { skill: .14, rarity: .08, story: .06, emotion: .09, visual: .13, surprise: .09 },
    pre: 4, post: 5.5,
  },
  {
    id: 'strategy', name: 'Strategy / RTS', category: 'game',
    description: 'Strategy and RTS cue set: rushes, comebacks and decisive battles.',
    events: [
      ev('rush', 'Rush or timing attack', ['rush', 'all in', 'all-in', 'timing attack', 'cheese'], 1.05, 'skillful'),
      ev('comeback', 'Comeback', ['comeback', 'reverse sweep', 'down a base', 'clutch', 'gg'], 1.25, 'dramatic'),
      ev('battle', 'Decisive battle', ['battle', 'fight', 'won the fight', 'wiped', 'destroyed the army'], 0.95, 'gameplay'),
      ev('victory', 'Victory', ['victory', 'we won', 'gg', 'surrender'], 1.0, 'gameplay'),
      ev('fail', 'Fail', ['fail', 'threw', 'lost everything', 'mismanaged', 'misclick'], 0.75, 'funny'),
    ],
    weights: { story: .08, skill: .19, surprise: .1, context: .08, payoff: .08 },
  },
];

function defaultGameConfig(seed: BuiltinSeed): GameProfileConfig {
  return {
    description: seed.description,
    events: seed.events,
    weights: seed.weights || {},
    preMargin: seed.pre ?? 3, postMargin: seed.post ?? 5,
    minDuration: seed.min ?? 10, maxDuration: seed.max ?? 45,
    preferredTemplate: 'clean', preferredAspect: '9:16',
  };
}

export const BUILTIN_GAME_PROFILES: GameProfile[] = BUILTIN_GAME_SEEDS.map((seed) => ({
  id: seed.id, name: seed.name, category: seed.category, description: seed.description, builtin: true, config: defaultGameConfig(seed),
}));

export function sanitizeGameConfig(raw: any): GameProfileConfig {
  const eventsIn = Array.isArray(raw?.events) ? raw.events.slice(0, 24) : [];
  const events: GameEventRule[] = [];
  for (const e of eventsIn) {
    if (!e || typeof e !== 'object') continue;
    const key = String(e.key || e.label || '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').slice(0, 32) || `event_${events.length + 1}`;
    const label = String(e.label || key).trim().slice(0, 48) || key;
    const keywords = (Array.isArray(e.keywords) ? e.keywords : String(e.keywords || '').split(','))
      .map((k: any) => String(k).trim().toLowerCase()).filter(Boolean).slice(0, 24);
    const weight = clamp(Number(e.weight) || 1, 0.1, 3);
    if (!keywords.length) continue;
    events.push({ key, label, keywords, weight, category: e.category ? String(e.category).slice(0, 24) : undefined });
  }
  return {
    description: String(raw?.description || '').trim().slice(0, 400),
    events,
    weights: raw?.weights && typeof raw.weights === 'object' ? raw.weights : {},
    preMargin: clamp(Number(raw?.preMargin ?? 3), 0, 15),
    postMargin: clamp(Number(raw?.postMargin ?? 5), 0, 15),
    minDuration: clamp(Number(raw?.minDuration ?? 10), 3, 300),
    maxDuration: clamp(Number(raw?.maxDuration ?? 45), 3, 300),
    preferredTemplate: ['clean', 'hype', 'flash', 'montage', 'shake', 'cinematic'].includes(String(raw?.preferredTemplate)) ? String(raw.preferredTemplate) : 'clean',
    preferredAspect: ['9:16', '1:1', '16:9', '4:5'].includes(String(raw?.preferredAspect)) ? String(raw.preferredAspect) : '9:16',
  };
}

export function listGameProfiles(): GameProfile[] {
  const rows = db.query('SELECT * FROM clipper_game_profiles ORDER BY created_at ASC').all() as any[];
  const custom: GameProfile[] = rows.map((r) => ({
    id: r.id, name: r.name, category: r.category || 'custom', description: r.description || '',
    builtin: false, config: sanitizeGameConfig(parseJson(r.config, {})), created_at: r.created_at, updated_at: r.updated_at,
  }));
  return [...BUILTIN_GAME_PROFILES, ...custom];
}

export function getGameProfile(idRaw: string | undefined): GameProfile {
  const id = String(idRaw || 'universal');
  const aliases: Record<string, string> = { chat: 'universal', custom: 'universal', fps_shooter: 'fps', battle_royale_game: 'battle_royale' };
  const wanted = aliases[id] || id;
  const all = listGameProfiles();
  return all.find((p) => p.id === wanted) || all.find((p) => p.id === 'universal')!;
}

export function saveGameProfile(input: any, ownerId: string | null): GameProfile {
  const name = String(input?.name || '').trim().slice(0, 60);
  if (!name) throw new Error('Profile name is required.');
  const rawConfig = input?.config && typeof input.config === 'object' ? input.config : input;
  const config = sanitizeGameConfig(rawConfig);
  if (!config.events.length) throw new Error('Add at least one event rule with a label and one or more keywords.');
  const requestedId = String(input?.id || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 40);
  const existingBuiltin = BUILTIN_GAME_PROFILES.some((p) => p.id === requestedId);
  const id = requestedId && !existingBuiltin && !requestedId.startsWith('builtin') ? requestedId : `custom_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
  const ts = now();
  if (input?.id && !existingBuiltin) {
    const old = db.query('SELECT id FROM clipper_game_profiles WHERE id = ?').get(String(input.id)) as any;
    if (old) {
      db.query('UPDATE clipper_game_profiles SET name = ?, category = ?, description = ?, config = ?, updated_at = ? WHERE id = ?').run(name, String(input?.category || 'custom').slice(0, 24), config.description, JSON.stringify(config), ts, old.id);
      const row = db.query('SELECT * FROM clipper_game_profiles WHERE id = ?').get(old.id) as any;
      return { id: row.id, name: row.name, category: row.category, description: row.description, builtin: false, config: parseJson(row.config, config) as GameProfileConfig, created_at: row.created_at, updated_at: row.updated_at };
    }
  }
  db.query('INSERT INTO clipper_game_profiles (id, name, category, description, config, builtin, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)').run(
    id, name, String(input?.category || 'custom').slice(0, 24), config.description, JSON.stringify(config), ownerId, ts, ts,
  );
  return { id, name, category: String(input?.category || 'custom'), description: config.description, builtin: false, config, created_at: ts, updated_at: ts };
}

export function deleteGameProfile(id: string): boolean {
  const row = db.query('SELECT id FROM clipper_game_profiles WHERE id = ?').get(id) as any;
  if (!row) return false;
  db.query('DELETE FROM clipper_game_profiles WHERE id = ?').run(id);
  return true;
}

export function importGameProfilePack(pack: any, ownerId: string | null): { imported: GameProfile[]; skipped: number; errors: string[] } {
  const list = Array.isArray(pack) ? pack : Array.isArray(pack?.profiles) ? pack.profiles : pack?.name ? [pack] : [];
  const imported: GameProfile[] = [];
  const errors: string[] = [];
  let skipped = 0;
  for (const item of list.slice(0, 60)) {
    try {
      const name = String(item?.name || '').trim();
      const rawConfig = item?.config && typeof item.config === 'object' ? item.config : item;
      const cfg = sanitizeGameConfig(rawConfig);
      if (!name || !cfg.events.length) { skipped++; continue; }
      const exists = db.query('SELECT id FROM clipper_game_profiles WHERE name = ? COLLATE NOCASE').get(name) as any;
      const builtInName = BUILTIN_GAME_PROFILES.some((p) => p.name.toLowerCase() === name.toLowerCase());
      if (exists || builtInName) { skipped++; continue; }
      imported.push(saveGameProfile({ name: `${name}`.slice(0, 60), category: item?.category || 'imported', config: cfg }, ownerId));
    } catch (e: any) {
      errors.push(String(e?.message || e).slice(0, 160));
    }
  }
  return { imported, skipped, errors };
}

// ---------- Per-user settings ----------

export type ClipperThresholds = { legendary: number; exceptional: number; highValue: number; interesting: number };
export type ClipperSettings = { thresholds: ClipperThresholds; learningEnabled: boolean };

const DEFAULT_THRESHOLDS: ClipperThresholds = { legendary: 90, exceptional: 80, highValue: 70, interesting: 55 };

function settingsKey(userId: string | null) { return `clipper_settings_${userId || 'local'}`; }

export function getClipperSettings(userId: string | null): ClipperSettings {
  const raw = parseJson<any>(getSetting(settingsKey(userId), ''), {});
  const t = raw?.thresholds || {};
  const num = (v: any, fb: number) => Number.isFinite(Number(v)) ? clamp(Number(v), 0, 100) : fb;
  const exceptional = num(t.exceptional, DEFAULT_THRESHOLDS.exceptional);
  const thresholds: ClipperThresholds = {
    legendary: Math.max(exceptional, num(t.legendary, DEFAULT_THRESHOLDS.legendary)),
    exceptional,
    highValue: Math.min(exceptional, num(t.highValue, DEFAULT_THRESHOLDS.highValue)),
    interesting: num(t.interesting, DEFAULT_THRESHOLDS.interesting),
  };
  return { thresholds, learningEnabled: raw?.learningEnabled !== false };
}

export function setClipperSettings(userId: string | null, patch: any): ClipperSettings {
  const cur = getClipperSettings(userId);
  const rawT = patch?.thresholds && typeof patch.thresholds === 'object' ? patch.thresholds : {};
  const num = (v: any, fb: number) => Number.isFinite(Number(v)) ? clamp(Number(v), 0, 100) : fb;
  const exceptional = num(rawT.exceptional, cur.thresholds.exceptional);
  const thresholds: ClipperThresholds = {
    legendary: Math.max(exceptional, num(rawT.legendary, cur.thresholds.legendary)),
    exceptional,
    highValue: Math.min(exceptional, num(rawT.highValue, cur.thresholds.highValue)),
    interesting: num(rawT.interesting, cur.thresholds.interesting),
  };
  const learningEnabled = patch?.learningEnabled !== undefined ? Boolean(patch.learningEnabled) : cur.learningEnabled;
  const next: ClipperSettings = { thresholds, learningEnabled };
  setSetting(settingsKey(userId), JSON.stringify(next));
  return next;
}

export function classifyScore(score: number, t: ClipperThresholds): string {
  if (score >= t.legendary) return 'Legendary';
  if (score >= t.exceptional) return 'Exceptional';
  if (score >= t.highValue) return 'High-value';
  if (score >= t.interesting) return 'Interesting';
  return 'Low priority';
}

// ---------- Transcript cache and word-level caption cues ----------

export type TranscriptSegment = { start: number; end: number; text: string; words?: WhisperWord[] };
export type TranscriptData = {
  segments: TranscriptSegment[]; words: WhisperWord[]; language: string; engine: string;
  cached: boolean; fingerprint: string; wordsAvailable: boolean;
};

function assetFingerprint(asset: any, extra = ''): string {
  let size = 0, mtime = 0;
  try { const st = statSync(asset.path); size = st.size; mtime = Math.floor(st.mtimeMs); } catch { /* handled by caller */ }
  return `${asset.id}:${asset.version || 1}:${size}:${mtime}:${extra}`;
}

export async function getClipTranscript(asset: any, opts: { force?: boolean } = {}): Promise<TranscriptData> {
  if (!asset?.path || !existsSync(asset.path)) throw new Error('The stored recording file is missing from disk.');
  const wurl = getSetting('whisper_url');
  if (!wurl) throw new Error('No Whisper endpoint is configured. Add a local OpenAI-compatible Whisper server URL in Settings.');
  const model = getSetting('whisper_model', 'whisper-1');
  const fp = assetFingerprint(asset, `transcript:${wurl}:${model}`);
  if (!opts.force) {
    const row = db.query('SELECT * FROM clipper_transcripts WHERE asset_id = ?').get(asset.id) as any;
    if (row && row.fingerprint === fp) {
      const words = parseJson<WhisperWord[]>(row.words, []);
      return {
        segments: parseJson<TranscriptSegment[]>(row.segments, []), words,
        language: row.language || '', engine: row.engine || 'Whisper-compatible endpoint', cached: true,
        fingerprint: fp, wordsAvailable: words.length > 0,
      };
    }
  }
  const res = await transcribeWithWhisper(asset.path, wurl, model);
  const words: WhisperWord[] = (res.words || []).map((w) => ({ word: w.word, start: r2(w.start), end: r2(w.end), ...(w.probability !== undefined ? { probability: w.probability } : {}) }));
  const segments: TranscriptSegment[] = (res.segments || []).map((s) => ({
    start: r2(Math.max(0, s.start)), end: r2(Math.max(s.start + 0.1, s.end)), text: String(s.text || '').trim(),
    ...(s.words?.length ? { words: s.words } : {}),
  })).filter((s) => s.text);
  db.query(`INSERT INTO clipper_transcripts (asset_id, language, segments, words, engine, fingerprint, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(asset_id) DO UPDATE SET language = excluded.language, segments = excluded.segments, words = excluded.words, engine = excluded.engine, fingerprint = excluded.fingerprint, created_at = excluded.created_at`).run(
    asset.id, res.language || '', JSON.stringify(segments), JSON.stringify(words), res.engine || 'Whisper-compatible endpoint', fp, now(),
  );
  return { segments, words, language: res.language || '', engine: res.engine || 'Whisper-compatible endpoint', cached: false, fingerprint: fp, wordsAvailable: words.length > 0 };
}

const PROFANITY = ['fuck', 'fucking', 'fucked', 'shit', 'bitch', 'asshole', 'cunt', 'dick', 'bastard', 'motherfucker', 'faggot', 'slut', 'whore'];
function cleanCaptionWord(word: string, mode: 'keep' | 'mask' | 'remove'): string {
  const bare = word.replace(/^[^a-zA-Z0-9']+|[^a-zA-Z0-9']+$/g, '').toLowerCase();
  if (!PROFANITY.includes(bare)) return word;
  if (mode === 'keep') return word;
  if (mode === 'remove') return '';
  return word.replace(/[A-Za-z]/g, '*');
}

// Build caption cues for a clip range from word timings (when Whisper returned them) or
// segment timings (fallback). Times are shifted to clip start. Profanity handling is real.
export function buildClipCaptionCues(
  transcript: TranscriptData | null | undefined, start: number, end: number,
  opts: { profanity?: 'keep' | 'mask' | 'remove'; wordsPerCue?: number } = {},
): AssCue[] {
  if (!transcript) return [];
  const prof = opts.profanity || 'keep';
  const maxWords = clamp(Number(opts.wordsPerCue) || 4, 1, 8);
  const clipDur = Math.max(0.2, end - start);
  const cues: AssCue[] = [];
  const words = transcript.words?.length
    ? transcript.words.filter((w) => w.end > start + 0.02 && w.start < end - 0.02)
    : [];
  if (words.length) {
    let cur: WhisperWord[] = [];
    const flush = () => {
      if (!cur.length) return;
      const texts = cur.map((w) => cleanCaptionWord(w.word, prof)).filter(Boolean);
      if (texts.length) {
        const a = clamp(cur[0].start - start, 0, clipDur);
        const b = clamp(cur[cur.length - 1].end - start, a + 0.05, clipDur);
        cues.push({ start: r2(a), end: r2(b), text: texts.join(' ').replace(/\s+([,.!?])/g, '$1').trim() });
      }
      cur = [];
    };
    let prevEnd = 0;
    for (const w of words) {
      if (cur.length && (cur.length >= maxWords || w.start - prevEnd > 0.75 || /[.!?]$/.test(cur[cur.length - 1].word))) flush();
      cur.push(w);
      prevEnd = w.end;
    }
    flush();
    return cues;
  }
  // Fallback: split transcript segments that overlap the clip into short timed lines.
  for (const seg of transcript.segments) {
    if (seg.end <= start + 0.05 || seg.start >= end - 0.05) continue;
    const a = Math.max(seg.start, start);
    const b = Math.min(seg.end, end);
    const text = seg.text.trim();
    if (!text || b - a < 0.15) continue;
    const parts = text.split(/\s+/).filter(Boolean);
    const chunks: string[][] = [];
    for (let i = 0; i < parts.length; i += maxWords) chunks.push(parts.slice(i, i + maxWords));
    const totalChars = parts.reduce((n, w) => n + w.length + 1, 0) || 1;
    let cursor = a;
    for (const chunk of chunks) {
      const chars = chunk.reduce((n, w) => n + w.length + 1, 0);
      const dur = (b - a) * (chars / totalChars);
      const wordsOut = chunk.map((w) => cleanCaptionWord(w, prof)).filter(Boolean);
      if (wordsOut.length) cues.push({ start: r2(clamp(cursor - start, 0, clipDur)), end: r2(clamp(cursor + dur - start, 0.05, clipDur)), text: wordsOut.join(' ') });
      cursor += dur;
    }
  }
  return cues.filter((c) => c.end > c.start + 0.03 && c.text.trim()).slice(0, 600);
}

// ---------- Chat log intelligence ----------

export type ChatEvent = {
  start: number; end: number; center: number; messages: number; bucketPeak: number; baseline: number;
  uniqueUsers: number; repeatedMessages: number; topTerms: { term: string; count: number }[];
  strength: number; reason: string;
};
export type ChatAnalysis = {
  imported: boolean; messages: number; used: number; events: ChatEvent[]; note: string;
  topTerms: { term: string; count: number }[];
};

type ChatMessage = { time: number; user: string; text: string };

function parseClockTime(raw: string): number | null {
  const s = raw.trim();
  const parts = s.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n)) || parts.length < 2 || parts.length > 3) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

function extractChatTimeAndText(obj: any): { time: number; rel: 'absolute' | 'relative'; user: string; text: string } | null {
  if (!obj || typeof obj !== 'object') return null;
  const rawTime = obj.created_at ?? obj.timestamp ?? obj.time ?? obj.createdAt ?? obj.t;
  const textRaw = obj.content ?? obj.message?.body ?? obj.message ?? obj.text ?? obj.body ?? obj.comment;
  const text = typeof textRaw === 'string' ? textRaw.trim() : '';
  if (!text) return null;
  const user = String(obj.commenter?.display_name ?? obj.commenter?.name ?? obj.user?.display_name ?? obj.username ?? obj.user ?? obj.author ?? 'viewer').slice(0, 40);
  if (typeof rawTime === 'number' && Number.isFinite(rawTime)) return { time: rawTime, rel: 'relative', user, text };
  const s = String(rawTime ?? '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) {
    const ms = new Date(s.replace(' ', 'T')).getTime();
    if (Number.isFinite(ms)) return { time: ms / 1000, rel: 'absolute', user, text };
  }
  const secs = parseClockTime(s);
  if (secs !== null) return { time: secs, rel: 'relative', user, text };
  const n = Number(s);
  if (Number.isFinite(n)) return { time: n, rel: 'relative', user, text };
  return null;
}

export function analyzeChatLog(chatTextRaw: string, opts: { duration: number; startOffset?: number; recordedAt?: string }): ChatAnalysis {
  const chatText = String(chatTextRaw || '');
  const empty: ChatAnalysis = { imported: false, messages: 0, used: 0, events: [], note: 'No chat log was imported.', topTerms: [] };
  if (!chatText.trim()) return empty;
  if (chatText.length > 2_000_000) {
    return { ...empty, imported: true, note: 'The chat log is larger than 2 MB and was not parsed. Trim it to the recording window and try again.' };
  }
  const duration = Math.max(1, Number(opts.duration) || 1);
  const startOffset = Math.max(0, Number(opts.startOffset) || 0);
  const parsed: { time: number; rel: 'absolute' | 'relative'; user: string; text: string }[] = [];
  const trimmed = chatText.trim();
  let parsedAsJson = false;
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const data = JSON.parse(trimmed);
      const arr = Array.isArray(data) ? data : Array.isArray(data?.comments) ? data.comments : Array.isArray(data?.messages) ? data.messages : null;
      if (arr) {
        for (const item of arr.slice(0, 50000)) {
          const m = extractChatTimeAndText(item);
          if (m) parsed.push(m);
        }
        parsedAsJson = parsed.length > 0;
      }
    } catch {
      // Try JSON Lines (Twitch chat downloader and similar tools write one object per line).
      const lines = trimmed.split(/\r?\n/).filter(Boolean).slice(0, 50000);
      let ok = 0;
      for (const line of lines) {
        try {
          const m = extractChatTimeAndText(JSON.parse(line));
          if (m) { parsed.push(m); ok++; }
        } catch { /* not JSONL */ }
      }
      parsedAsJson = ok > 0;
    }
  }
  if (!parsedAsJson) {
    for (const rawLine of trimmed.split(/\r?\n/).slice(0, 50000)) {
      const line = rawLine.trim();
      if (!line) continue;
      // ISO / date-time line: [2027-01-01T20:00:00Z] user: message
      let m = line.match(/^\[?(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?)\]?\s*(?:[#@][^:]{1,30}[:\s]+)?(?:([^:>]{1,40})[:>]\s*)?(.*)$/);
      if (m) {
        const ms = new Date(m[1].replace(' ', 'T')).getTime();
        if (Number.isFinite(ms) && m[3].trim()) {
          parsed.push({ time: ms / 1000, rel: 'absolute', user: (m[2] || 'viewer').trim(), text: m[3].trim() });
          continue;
        }
      }
      // [h:mm:ss] user: message, [mm:ss] message, or plain timestamp user: message
      m = line.match(/^\[?(\d{1,3}:\d{2}(?::\d{2})?)\]?\s*(?:([^:>]{1,40})[:>]\s*)?(.*)$/);
      if (m) {
        const secs = parseClockTime(m[1]);
        if (secs !== null && m[3].trim()) {
          parsed.push({ time: secs, rel: 'relative', user: (m[2] || 'viewer').trim(), text: m[3].trim() });
          continue;
        }
      }
      // Seconds format: 12.5 user: message
      m = line.match(/^(\d+(?:\.\d+)?)\s+(?:([^:>]{1,40})[:>]\s+)?(.+)$/);
      if (m) {
        parsed.push({ time: Number(m[1]), rel: 'relative', user: (m[2] || 'viewer').trim(), text: m[3].trim() });
        continue;
      }
      // CSV: timestamp,user,message
      if (line.includes(',')) {
        const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
        if (cols.length >= 2) {
          const t = parseClockTime(cols[0]) ?? (/^\d+(?:\.\d+)?$/.test(cols[0]) ? Number(cols[0]) : null);
          const iso = /^\d{4}-\d{2}-\d{2}[T ]/.test(cols[0]);
          const text = cols[cols.length - 1];
          const user = cols.length >= 3 ? cols[1] : 'viewer';
          if (text && (t !== null || iso)) {
            if (iso) {
              const ms = new Date(cols[0].replace(' ', 'T')).getTime();
              if (Number.isFinite(ms)) parsed.push({ time: ms / 1000, rel: 'absolute', user, text });
            } else parsed.push({ time: Number(t), rel: 'relative', user, text });
            continue;
          }
        }
      }
      // Plain message with no timestamp: spaced 4 seconds apart only when timestamp lines were absent?
      // Skip un-timestamped lines: they cannot be synchronized to the video.
    }
  }
  if (!parsed.length) {
    return { ...empty, imported: true, note: 'No timestamped chat lines were found. Use lines like [01:23] user: message, ISO timestamps, or Twitch JSONL/CSV with timestamps.' };
  }
  // Align absolute timestamps to the recording start when it is known.
  const absMs = parsed.filter((p) => p.rel === 'absolute').map((p) => p.time * 1000);
  const recordedMs = opts.recordedAt ? new Date(opts.recordedAt).getTime() : NaN;
  let responseBase = Number.isFinite(recordedMs) ? recordedMs : null;
  let usedAbsoluteBase = false;
  if (absMs.length) {
    if (responseBase === null) {
      responseBase = Math.min(...absMs);
      usedAbsoluteBase = true;
    }
  }
  const messages: ChatMessage[] = [];
  for (const p of parsed) {
    let t: number;
    if (p.rel === 'relative') t = p.time + startOffset;
    else {
      t = (p.time * 1000 - (responseBase as number)) / 1000 + (usedAbsoluteBase ? startOffset : 0);
    }
    if (!Number.isFinite(t)) continue;
    if (t < -1 || t > duration + 2) continue;
    messages.push({ time: clamp(t, 0, duration), user: p.user, text: p.text.slice(0, 500) });
  }
  messages.sort((a, b) => a.time - b.time);
  if (!messages.length) {
    return { ...empty, imported: true, note: 'The chat log has timestamps, but none fall inside the recording length. Check that the log matches this recording and adjust the start offset.' };
  }
  // 2-second buckets.
  const bucketSec = 2;
  const bucketCount = Math.max(1, Math.ceil(duration / bucketSec));
  const counts = new Array(bucketCount).fill(0);
  for (const m of messages) counts[Math.min(bucketCount - 1, Math.floor(m.time / bucketSec))]++;
  const nonzero = counts.filter((n) => n > 0);
  const mean = messages.length / bucketCount;
  const sorted = [...counts].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] || 0;
  const topTermsMap = new Map<string, number>();
  for (const m of messages) {
    for (const tokenRaw of m.text.split(/\s+/).slice(0, 30)) {
      const token = tokenRaw.replace(/^[^\w]+|[^\w]+$/g, '');
      if (token.length < 2 || token.length > 24) continue;
      if (/^(the|and|you|that|this|with|have|what|your|from|just|like|for|was|are|but|not|its|it's|lol)$/i.test(token)) continue;
      const key = token;
      topTermsMap.set(key, (topTermsMap.get(key) || 0) + 1);
    }
  }
  const topTerms = [...topTermsMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([term, count]) => ({ term, count }));
  const threshold = Math.max(3, Math.ceil(mean * 4 + median * 2 + 1));
  const spikeIdx: number[] = [];
  for (let i = 0; i < bucketCount; i++) {
    if (counts[i] >= threshold) spikeIdx.push(i);
  }
  // Cluster nearby spikes (within 4 s).
  const clusters: { a: number; b: number }[] = [];
  for (const i of spikeIdx) {
    const last = clusters[clusters.length - 1];
    if (last && i * bucketSec <= last.b + 4) last.b = (i + 1) * bucketSec;
    else clusters.push({ a: i * bucketSec, b: (i + 1) * bucketSec });
  }
  // Also check repeated emote/message bursts even when the raw count is modest (e.g. 5 x KEKW in 3 s).
  for (let i = 0; i < bucketCount; i++) {
    const a = i * bucketSec, b = a + 4;
    if (clusters.some((c) => a < c.b && b > c.a - 1)) continue;
    const win = messages.filter((m) => m.time >= a && m.time < b);
    if (win.length < 3) continue;
    const countsTok = new Map<string, number>();
    for (const m of win) for (const tok of new Set(m.text.split(/\s+/).map((t) => t.replace(/^[^\w]+|[^\w]+$/g, '')).filter((t) => t.length >= 2))) {
      countsTok.set(tok, (countsTok.get(tok) || 0) + 1);
    }
    const maxRepeat = Math.max(0, ...countsTok.values());
    if (maxRepeat >= Math.max(3, Math.ceil(win.length * 0.6))) {
      clusters.push({ a, b });
      i += 1; // skip ahead
    }
  }
  clusters.sort((x, y) => x.a - y.a);
  const mergedClusters: { a: number; b: number }[] = [];
  for (const c of clusters) {
    const last = mergedClusters[mergedClusters.length - 1];
    if (last && c.a <= last.b + 3) last.b = Math.max(last.b, c.b);
    else mergedClusters.push({ ...c });
  }
  const events: ChatEvent[] = [];
  for (const c of mergedClusters.slice(0, 60)) {
    const start = Math.max(0, c.a - 1);
    const end = Math.min(duration, c.b + 2.5);
    const win = messages.filter((m) => m.time >= start && m.time <= end);
    if (win.length < 3) continue;
    const peak = Math.max(...counts.slice(Math.floor(c.a / bucketSec), Math.max(1, Math.ceil(c.b / bucketSec))), 0);
    const users = new Set(win.map((m) => m.user.toLowerCase())).size;
    const msgMap = new Map<string, number>();
    const termMap = new Map<string, number>();
    for (const m of win) {
      const norm = m.text.toLowerCase().trim();
      msgMap.set(norm, (msgMap.get(norm) || 0) + 1);
      for (const tokRaw of m.text.split(/\s+/).slice(0, 20)) {
        const tok = tokRaw.replace(/^[^\w]+|[^\w]+$/g, '');
        if (tok.length >= 2 && tok.length <= 24) termMap.set(tok, (termMap.get(tok) || 0) + 1);
      }
    }
    const repeatedMessages = [...msgMap.values()].reduce((n, v) => n + (v >= 2 ? v - 1 : 0), 0);
    const terms = [...termMap.entries()].filter(([, n]) => n >= Math.max(2, Math.ceil(win.length * 0.35))).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([term, count]) => ({ term, count }));
    const baselinePerWindow = Math.max(0.1, mean * Math.max(1, (end - start) / bucketSec));
    const strength = clamp01((Math.log2(1 + win.length) / 5) * 0.55 + clamp01(peak / Math.max(3, threshold * 1.5)) * 0.25 + clamp01(repeatedMessages / Math.max(1, win.length)) * 0.2);
    const reason = `Chat spike: ${win.length} messages in ${Math.round(end - start)}s (window baseline ~${baselinePerWindow.toFixed(1)}), ${peak} in one 2s bucket${terms.length ? `, top: ${terms.map((t) => `${t.term} ×${t.count}`).join(', ')}` : ''}.`;
    events.push({ start: r2(start), end: r2(end), center: r2((start + end) / 2), messages: win.length, bucketPeak: peak, baseline: r2(baselinePerWindow), uniqueUsers: users, repeatedMessages, topTerms: terms, strength: r2(strength), reason });
  }
  const used = events.reduce((n, e) => n + e.messages, 0);
  const offsetNote = usedAbsoluteBase
    ? ` Chat uses absolute timestamps and no recording start time was saved, so the earliest message was aligned to offset ${startOffset}s.`
    : startOffset ? ` First chat line mapped to ${startOffset}s in the recording.` : '';
  return {
    imported: true, messages: messages.length, used, events, topTerms,
    note: `Parsed ${messages.length} timestamped chat message${messages.length === 1 ? '' : 's'} across ${fmtClock(duration)}; ${events.length} reaction spike${events.length === 1 ? '' : 's'} found (${used} messages in spikes). Chat only boosts moments that also have audio, visual or speech evidence; it never creates a clip by itself.${offsetNote}`,
  };
}
