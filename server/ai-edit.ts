import { existsSync, statSync } from 'node:fs';
import { db, now, getSetting } from './db';
import { analyzeMediaSignals, transcribeWithWhisper, type MediaSignals } from './media';
import { chatLLM, llmConfigured } from './ai';

// AI Edit planner: deterministic local edit planning from real FFmpeg signal analysis.
// An optional OpenAI-compatible local LLM only chooses plan parameters; every cut is
// computed locally from measured speech pauses, scene cuts, loudness and beats.

export type MediaAnalysis = {
  assetId: string;
  duration: number;
  silences: { start: number; end: number }[];
  speech: { start: number; end: number }[];
  scenes: { time: number; score: number }[];
  beats: { time: number; strength: number }[];
  loudness?: number[];
  stats: MediaSignals['stats'];
  engine: string;
};

export type AiEditOp =
  | { op: 'replace_track'; track: 0; clips: { assetId: string; start: number; duration: number; inPoint: number; speed?: number; volume?: number; transition?: 'cut' | 'fade' }[] }
  | { op: 'add_audio'; assetId: string; start?: number; volume?: number; loopToDuration?: boolean }
  | { op: 'set_grade'; preset: 'cinematic' | 'warm' | 'cool' | 'noir' | 'vivid' | 'clean' }
  | { op: 'add_titles'; cues: { text: string; start: number; end: number }[] }
  | { op: 'set_export'; aspect: '16:9' | '9:16' | '1:1' };

export type EditPlan = {
  engine: string;
  summary: string;
  analysis: MediaAnalysis;
  ops: AiEditOp[];
  notes: string[];
};

const GRADES = ['cinematic', 'warm', 'cool', 'noir', 'vivid', 'clean'] as const;
type Grade = (typeof GRADES)[number];
const GOALS = ['rough_cut', 'scene_cut', 'beat_sync', 'short_form', 'grade'] as const;
type Goal = (typeof GOALS)[number];

const r2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function fingerprint(asset: any, extra = ''): string {
  let size = 0;
  try { size = statSync(asset.path).size; } catch { /* handled by caller */ }
  return `${asset.version || 1}:${asset.updated_at || ''}:${size}:${extra}`;
}

async function cachedValue<T>(key: string, fp: string, force: boolean, compute: () => Promise<T>): Promise<T> {
  if (!force) {
    const row = db.query('SELECT data FROM media_analysis WHERE asset_id = ?').get(key) as { data: string } | null;
    if (row) {
      try {
        const parsed = JSON.parse(row.data);
        if (parsed && parsed.fingerprint === fp) return parsed.value as T;
      } catch { /* recompute */ }
    }
  }
  const value = await compute();
  db.query('INSERT INTO media_analysis (asset_id, data, created_at) VALUES (?, ?, ?) ON CONFLICT(asset_id) DO UPDATE SET data = excluded.data, created_at = excluded.created_at').run(
    key, JSON.stringify({ fingerprint: fp, value }), now(),
  );
  return value;
}

export async function getMediaAnalysis(asset: any, opts: { force?: boolean; includeBeats?: boolean } = {}): Promise<MediaAnalysis> {
  if (!asset || !asset.path || !existsSync(asset.path)) throw new Error('The stored media file is missing from disk.');
  const dur = Number(asset.meta?.duration || 0);
  const includeBeats = opts.includeBeats ?? (asset.kind === 'audio' || (dur > 0 && dur <= 1800));
  const fp = fingerprint(asset, `beats${includeBeats ? 1 : 0}`);
  return cachedValue<MediaAnalysis>(asset.id, fp, Boolean(opts.force), async () => {
    const sig = await analyzeMediaSignals(asset.path, { includeBeats });
    const analysis: MediaAnalysis = {
      assetId: asset.id,
      duration: r2(sig.duration),
      silences: sig.silences.slice(0, 4000).map((s) => ({ start: r2(s.start), end: r2(s.end) })),
      speech: sig.speech.slice(0, 4000).map((s) => ({ start: r2(s.start), end: r2(s.end) })),
      scenes: sig.scenes.slice(0, 4000).map((s) => ({ time: r2(s.time), score: s.score })),
      beats: sig.beats.slice(0, 8000).map((b) => ({ time: r2(b.time), strength: b.strength })),
      loudness: sig.energyPerSec.slice(0, 20000).map((v) => r2(v)),
      stats: sig.stats,
      engine: 'FFmpeg signal analysis (local)',
    };
    return analysis;
  });
}

// ---------- Helpers ----------

const fmtSec = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function mergeRanges(ranges: { start: number; end: number }[], bridge: number): { start: number; end: number }[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const out: { start: number; end: number }[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end + bridge) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out;
}

// Keep a timeline buildable on very long sources: bridge the smallest gaps until at or below maxCount clips.
function limitRanges(ranges: { start: number; end: number }[], maxCount: number): { ranges: { start: number; end: number }[]; merged: boolean } {
  let next = [...ranges].sort((a, b) => a.start - b.start);
  let merged = false;
  if (next.length <= maxCount) return { ranges: next, merged };
  while (next.length > maxCount) {
    let smallest = 0;
    let gap = Infinity;
    for (let i = 1; i < next.length; i++) {
      const g = next[i].start - next[i - 1].end;
      if (g < gap) { gap = g; smallest = i - 1; }
    }
    next[smallest] = { start: next[smallest].start, end: next[smallest + 1].end };
    next.splice(smallest + 1, 1);
    merged = true;
  }
  return { ranges: next, merged };
}

function rangesToClips(assetId: string, ranges: { start: number; end: number }[], opts: { transition: 'cut' | 'fade'; volume: number; startAt?: number }): { assetId: string; start: number; duration: number; inPoint: number; speed: number; volume: number; transition: 'cut' | 'fade' }[] {
  const clips: { assetId: string; start: number; duration: number; inPoint: number; speed: number; volume: number; transition: 'cut' | 'fade' }[] = [];
  let cursor = opts.startAt ?? 0;
  for (const r of ranges) {
    const dur = r.end - r.start;
    if (dur < 0.2) continue;
    clips.push({ assetId, start: r2(cursor), duration: r2(dur), inPoint: r2(r.start), speed: 1, volume: opts.volume, transition: opts.transition });
    cursor += dur;
  }
  return clips;
}

function extractTitle(message: string): string | null {
  const m = message.match(/\btitle(?:\s+text)?\s*[:=]?\s*["“']([^"”'\n]{2,60})["”']/i) || message.match(/\btitle\s*[:=]\s*([^\n.]{2,60})/i);
  const t = m ? m[1].trim() : '';
  return t ? t.slice(0, 60) : null;
}

function parseCustomMessage(message: string, analysis: MediaAnalysis, hasMusic: boolean): { goal: Goal | null; targetDuration: number | null; aspect?: '16:9' | '9:16' | '1:1'; grade?: Grade; titleText: string | null } {
  const lower = message.toLowerCase();
  let targetDuration: number | null = null;
  const secMatch = lower.match(/(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds)\b/);
  const minMatch = lower.match(/(\d+(?:\.\d+)?)\s*(m|min|mins|minute|minutes)\b/);
  if (secMatch) targetDuration = Number(secMatch[1]);
  else if (minMatch) targetDuration = Number(minMatch[1]) * 60;
  if (targetDuration !== null) targetDuration = Math.round(clamp(targetDuration, 15, 180));
  let aspect: '16:9' | '9:16' | '1:1' | undefined;
  if (/\b(vertical|9:16|portrait|reel|reels|tiktok|short|shorts)\b/.test(lower)) aspect = '9:16';
  else if (/\b(square|1:1)\b/.test(lower)) aspect = '1:1';
  else if (/\b(16:9|landscape|youtube|widescreen)\b/.test(lower)) aspect = '16:9';
  let grade: Grade | undefined;
  if (/\bnoir\b/.test(lower)) grade = 'noir';
  else if (/\bwarm\b/.test(lower)) grade = 'warm';
  else if (/\bcooler\b|\bcold\b|\bblue\s+(?:tone|look|colou?r|grade)\b|\bcool\s+(?:tone|look|colou?r|grade|blue)\b/.test(lower)) grade = 'cool';
  else if (/\bvivid\b|\bsaturat/.test(lower)) grade = 'vivid';
  else if (/\bclean\b|\bnatural\b/.test(lower)) grade = 'clean';
  else if (/\bcinematic\b|\bgrade\b|\bcolor\b|\bcolour\b|\blook\b/.test(lower)) grade = 'cinematic';
  const titleText = extractTitle(message);
  const wantsBeat = /\bbeat\b|\bbeats\b|\bsync\b|\brhythm\b|\btempo\b|\bsong\b|\bmusic\b/.test(lower);
  const wantsScene = /\bscene\b|\bscenes\b|\bshot\b|\bshots\b|\bcut by shot/.test(lower);
  const wantsSilence = /\bsilence\b|\bsilences\b|\bpause\b|\bpauses\b|\bdead air\b|\brough cut\b|\btighten\b|\bgaps?\b/.test(lower);
  const wantsShort = /\bshort\b|\bshorts\b|\bvertical\b|\breel\b|\breels\b|\btiktok\b|\bhighlight\b|\bhighlights\b|\bbest moments?\b|\bclip it\b/.test(lower);
  let goal: Goal | null = null;
  if (wantsBeat && hasMusic) goal = 'beat_sync';
  else if (wantsSilence) goal = 'rough_cut';
  else if (wantsScene) goal = 'scene_cut';
  else if (wantsShort) goal = 'short_form';
  else if (wantsBeat && !hasMusic) goal = analysis.scenes.length >= 2 ? 'scene_cut' : 'rough_cut';
  else if (grade) goal = 'grade';
  return { goal, targetDuration, aspect, grade, titleText };
}

async function classifyWithLLM(message: string, asset: any, analysis: MediaAnalysis, music: { asset: any; analysis: MediaAnalysis } | null): Promise<{ goal: Goal; targetDuration?: number | null; aspect?: '16:9' | '9:16' | '1:1' | null; grade?: Grade | null; titleText?: string | null; summary?: string } | null> {
  const model = getSetting('llm_model', '') || 'local model';
  const raw = await chatLLM(
    [
      {
        role: 'system',
        content: 'You are the MODUS edit planner for a local video editor. Choose ONE goal from: "rough_cut" (remove silences/pauses from talking footage), "scene_cut" (split the source into shots at scene changes), "beat_sync" (cut source footage onto the beat grid of an attached music track), "short_form" (make a highlight cut, optionally vertical), "grade" (apply a color look only). Reply with ONLY JSON: {"goal":"...","targetDuration":number|null,"aspect":"16:9"|"9:16"|"1:1"|null,"grade":"cinematic"|"warm"|"cool"|"noir"|"vivid"|"clean"|null,"titleText":string|null,"summary":string}. Rules: beat_sync only when a music track is attached; short_form targetDuration is 15 to 180 seconds; titleText is a short opening title only if the user asked for a title; summary is one short sentence describing the plan. Do not invent facts about the footage.',
      },
      {
        role: 'user',
        content: JSON.stringify({
          request: message,
          source: { name: asset.name, durationSec: analysis.duration, speechSeconds: analysis.stats.speechSeconds, silenceSeconds: analysis.stats.silenceSeconds, sceneCuts: analysis.stats.sceneCuts, bpm: analysis.stats.bpm },
          musicAttached: Boolean(music),
          music: music ? { name: music.asset.name, durationSec: music.analysis.duration, bpm: music.analysis.stats.bpm, beatCount: music.analysis.stats.beatCount } : null,
        }),
      },
    ],
    { json: true, temperature: 0.2, maxTokens: 420 },
  );
  let parsed: any;
  try {
    parsed = JSON.parse(String(raw).replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim());
  } catch {
    return null;
  }
  if (!parsed || !GOALS.includes(parsed.goal)) return null;
  const goal = parsed.goal as Goal;
  if (goal === 'beat_sync' && !music) return null;
  const out: { goal: Goal; targetDuration?: number | null; aspect?: '16:9' | '9:16' | '1:1' | null; grade?: Grade | null; titleText?: string | null; summary?: string } = { goal };
  if (parsed.targetDuration !== undefined && parsed.targetDuration !== null) {
    const n = Number(parsed.targetDuration);
    if (Number.isFinite(n)) out.targetDuration = Math.round(clamp(n, 15, 180));
  }
  if (parsed.aspect === '16:9' || parsed.aspect === '9:16' || parsed.aspect === '1:1') out.aspect = parsed.aspect;
  else out.aspect = null;
  if (GRADES.includes(parsed.grade)) out.grade = parsed.grade as Grade;
  else out.grade = null;
  if (typeof parsed.titleText === 'string' && parsed.titleText.trim()) out.titleText = parsed.titleText.trim().slice(0, 60).replace(/[\r\n]+/g, ' ');
  else out.titleText = null;
  if (typeof parsed.summary === 'string' && parsed.summary.trim()) out.summary = parsed.summary.trim().slice(0, 300);
  return out;
}

// ---------- Plan builders ----------

function buildRoughCut(asset: any, analysis: MediaAnalysis): { ops: AiEditOp[]; summary: string; notes: string[] } {
  const notes: string[] = [];
  const dur = analysis.duration;
  if (!analysis.stats.speechSeconds && !analysis.silences.length) {
    return { ops: [], summary: 'No pauses were detected in this source. It has no audio track, or the audio is continuous (music or constant sound), so there are no silences to remove.', notes: ['Pick another quick action such as Cut by scene, Short highlight, or grade the timeline.'] };
  }
  const pad = 0.12;
  const kept = mergeRanges(
    analysis.speech
      .map((s) => ({ start: Math.max(0, s.start - pad), end: Math.min(dur, s.end + pad) }))
      .filter((s) => s.end - s.start > 0.35),
    0.3,
  );
  if (!kept.length) {
    return { ops: [], summary: 'Only silence was found in this source, so there is nothing useful to keep.', notes: [] };
  }
  const limited = limitRanges(kept, 200);
  if (limited.merged) notes.push('Many short pauses were bridged so the cut stays at or below 200 clips. This keeps the timeline and export practical on multi-hour sources.');
  const clips = rangesToClips(asset.id, limited.ranges, { transition: 'cut', volume: 1 });
  const newLength = clips.reduce((a, c) => a + c.duration, 0);
  const saved = Math.max(0, dur - newLength);
  const ops: AiEditOp[] = [{ op: 'replace_track', track: 0, clips }];
  if (saved < 1.5) notes.push('Only a few pauses were found, so the cut is close to the original length. Lower background noise or use Cut by scene for a different result.');
  notes.push('Silence detection uses an FFmpeg loudness threshold (-35 dB for 0.45 s or more) on the local audio track. Always preview the cut.');
  return { ops, summary: `Removed ${fmtSec(saved)} of pauses from ${fmtSec(dur)}: ${clips.length} source clip${clips.length === 1 ? '' : 's'} kept, new timeline length ${fmtSec(newLength)}.`, notes };
}

function buildSceneCut(asset: any, analysis: MediaAnalysis, aspect?: '16:9' | '9:16' | '1:1'): { ops: AiEditOp[]; summary: string; notes: string[] } {
  const notes: string[] = [];
  const dur = analysis.duration;
  const cutTimes = analysis.scenes.map((s) => s.time).filter((t) => t > 0.3 && t < dur - 0.3).sort((a, b) => a - b);
  if (!cutTimes.length) {
    return { ops: [], summary: 'No clear scene changes were detected. The source may be a single continuous shot, animation, or gameplay with few hard cuts.', notes: ['Try Short highlight or Cut to music beat instead, or cut manually on the timeline.'] };
  }
  const ranges: { start: number; end: number }[] = [];
  let cursor = 0;
  for (const t of cutTimes) {
    if (t - cursor >= 1.0) {
      ranges.push({ start: cursor, end: t });
      cursor = t;
    }
  }
  if (dur - cursor >= 0.3) ranges.push({ start: cursor, end: dur });
  else if (ranges.length) ranges[ranges.length - 1].end = dur;
  if (ranges.length < 2) {
    return { ops: [], summary: 'Only one shot was detected. Scene changes are too close together or too weak to split usefully.', notes: ['Try Cut to music beat or Short highlight instead.'] };
  }
  const limited = limitRanges(ranges, 120);
  if (limited.merged) notes.push('Close scene cuts were merged so the timeline stays at or below 120 shots.');
  const clips = rangesToClips(asset.id, limited.ranges, { transition: 'fade', volume: 1 });
  const ops: AiEditOp[] = [{ op: 'replace_track', track: 0, clips }];
  if (aspect) ops.push({ op: 'set_export', aspect });
  notes.push('Scene cuts are measured at 2 samples per second on a small copy of each frame, so cut times are accurate to about 0.5 s.');
  notes.push('Each shot starts with a short fade. You can change or trim clips on the timeline and undo this edit.');
  return { ops, summary: `Split the source into ${clips.length} shots at ${analysis.stats.sceneCuts} detected scene change${analysis.stats.sceneCuts === 1 ? '' : 's'} across ${fmtSec(dur)}.`, notes };
}

function buildBeatSync(asset: any, analysis: MediaAnalysis, music: { asset: any; analysis: MediaAnalysis } | null): { ops: AiEditOp[]; summary: string; notes: string[] } {
  const notes: string[] = [];
  if (!music) return { ops: [], summary: 'Beat sync needs a music track. Choose an audio asset from the library and try again.', notes: [] };
  const ma = music.analysis;
  const bpmVal = ma.stats.bpm;
  if (!bpmVal || ma.beats.length < 4) {
    return { ops: [], summary: 'No steady beat grid was found in the selected music track. Pick a track with strong drums or a clear pulse.', notes: [`Analyzed "${music.asset.name}" (${fmtSec(ma.duration)}) but the low-band onset detector found no stable tempo between 70 and 180 BPM.`] };
  }
  const bpm: number = bpmVal;
  const beats = ma.beats.filter((b) => b.time >= 0 && b.time < ma.duration).sort((a, b) => a.time - b.time);
  const beatPeriod = 60 / bpm;
  const beatsPerClip = Math.max(2, Math.min(16, Math.round((2.5 * bpm) / 60)));
  const firstBeat = beats[0].time;
  const musicEnd = Math.min(ma.duration, analysis.duration > 0 ? Infinity : ma.duration);
  const timelineEnd = musicEnd - firstBeat;
  const srcDur = analysis.duration;
  const clips: { assetId: string; start: number; duration: number; inPoint: number; speed: number; volume: number; transition: 'cut' | 'fade' }[] = [];
  let srcCursor = 0;
  let looped = false;
  let i = 0;
  const maxClips = 200;
  let truncated = false;
  while (i < beats.length) {
    const tlStart = beats[i].time - firstBeat;
    if (tlStart >= timelineEnd - 0.15) break;
    const boundaryIdx = Math.min(beats.length - 1, i + beatsPerClip);
    let tlEnd = boundaryIdx > i ? beats[boundaryIdx].time - firstBeat : tlStart + beatPeriod * beatsPerClip;
    tlEnd = Math.min(tlEnd, timelineEnd);
    let dur = tlEnd - tlStart;
    if (dur < 0.35) { i += beatsPerClip; continue; }
    if (srcDur > 0.4 && srcDur <= srcCursor + 0.35) {
      srcCursor = 0;
      looped = true;
    }
    if (srcDur > 0) dur = Math.min(dur, srcDur - srcCursor);
    if (dur < 0.35) break;
    clips.push({ assetId: asset.id, start: r2(tlStart), duration: r2(dur), inPoint: r2(srcCursor), speed: 1, volume: 0, transition: 'cut' });
    srcCursor += dur;
    if (clips.length >= maxClips) {
      // Merge the last clip boundary by extending the final clip to the timeline end.
      const last = clips[clips.length - 1];
      last.duration = r2(Math.max(last.duration, timelineEnd - last.start));
      truncated = i + beatsPerClip < beats.length;
      break;
    }
    i += beatsPerClip;
  }
  if (!clips.length) return { ops: [], summary: 'The beat grid was too short to build a cut. Try another music track.', notes: [] };
  const ops: AiEditOp[] = [
    { op: 'replace_track', track: 0, clips },
    { op: 'add_audio', assetId: music.asset.id, start: 0, volume: 1 },
  ];
  if (looped) notes.push('The source footage was shorter than the music, so it loops on the beat to cover the full track.');
  if (truncated) notes.push('The cut was limited to 200 clips; the last clip covers the remaining tail. Trim the music or cut a shorter section for very long tracks.');
  notes.push(`Tempo ${bpm} BPM, one cut every ${beatsPerClip} beat${beatsPerClip === 1 ? '' : 's'} (about ${(beatPeriod * beatsPerClip).toFixed(2)} s). The music clip is added on A1 and the source audio is muted on V1.`);
  return { ops, summary: `Cut the source on the beat at ${bpm} BPM: ${clips.length} clip${clips.length === 1 ? '' : 's'} across ${fmtSec(timelineEnd)}, synced to "${music.asset.name}".`, notes };
}

function buildShortForm(asset: any, analysis: MediaAnalysis, music: { asset: any; analysis: MediaAnalysis } | null, targetRaw: number | undefined, aspectRaw: string | undefined, gradeRaw: string | undefined, titleText: string | null): { ops: AiEditOp[]; summary: string; notes: string[] } {
  const notes: string[] = [];
  const dur = analysis.duration;
  let target = Math.round(clamp(Number(targetRaw || 40), 15, 180));
  if (dur < 5) return { ops: [], summary: 'The source is too short to build a highlight edit.', notes: [] };
  if (target > dur - 1) { target = Math.max(5, Math.round(dur - 1)); notes.push(`The source (${fmtSec(dur)}) is shorter than the requested length, so the edit uses the strongest moments within the full source (${fmtSec(target)}).`); }
  const secCount = dur;
  const loud = (analysis.loudness && analysis.loudness.length ? analysis.loudness : new Array(Math.ceil(secCount)).fill(0)) as number[];
  const speechAt = (t: number) => analysis.speech.some((s) => t >= s.start && t < s.end) ? 1 : 0;
  const sceneHits = (t: number, len: number) => analysis.scenes.filter((s) => s.time >= t && s.time < t + len).reduce((a, s) => a + s.score * 2.0, 0);
  // Windows are sized to the requested length so the picker can fill the target closely.
  const winLen = clamp(Math.round(target / 4), 4, 10);
  const candidates: { start: number; end: number; score: number }[] = [];
  for (let t = 0; t <= dur - winLen; t += 1) {
    const a = Math.min(loud.length - 1, Math.floor(t));
    const slice = loud.slice(a, Math.min(loud.length, a + winLen));
    const avgE = slice.length ? slice.reduce((x, y) => x + y, 0) / slice.length : 0;
    const maxE = slice.length ? Math.max(...slice) : 0;
    const baseSlice = loud.slice(Math.max(0, a - 10), a);
    const base = baseSlice.length ? baseSlice.reduce((x, y) => x + y, 0) / baseSlice.length : avgE;
    const jump = Math.max(0, Math.min(1, (avgE - base) * 1.6 + (maxE - base) * 0.6));
    const speech = (speechAt(t) + speechAt(t + winLen / 2) + speechAt(t + winLen - 1)) / 3;
    const sceneStrength = Math.min(1, sceneHits(t, winLen));
    const score = 0.45 * avgE + 0.2 * maxE + 0.2 * jump + 0.1 * speech + 0.35 * sceneStrength + (speech > 0 ? 0.08 : 0);
    candidates.push({ start: t, end: Math.min(dur, t + winLen), score });
  }
  candidates.sort((x, y) => y.score - x.score);
  const chosen: { start: number; end: number; score: number }[] = [];
  let total = 0;
  const overlaps = (start: number, end: number) => chosen.some((r) => start < r.end - 0.02 && end > r.start + 0.02);
  for (const c of candidates) {
    if (total >= target - 0.05) break;
    const remaining = target - total;
    const len = Math.min(c.end - c.start, remaining);
    if (len < 1.5) continue;
    // Centre shorter picks on the strongest point when the remaining budget is small.
    let start = c.start;
    if (len < c.end - c.start) start = clamp(c.start + Math.round(((c.end - c.start) - len) / 2), 0, dur - len);
    const end = Math.min(dur, start + len);
    if (end - start < 1.2 || overlaps(start, end)) continue;
    chosen.push({ start: r2(start), end: r2(end), score: c.score });
    total += end - start;
  }
  if (!chosen.length) return { ops: [], summary: 'No strong highlight moments were found in this source.', notes: [] };
  chosen.sort((a, b) => a.start - b.start);
  const chosenRanges = chosen.map((c) => ({ start: c.start, end: c.end }));

  // Dynamic cuts: split each highlight at scene changes inside it when the clip count stays reasonable.
  const splitRanges: { start: number; end: number }[] = [];
  for (const r of chosenRanges) {
    const inner = analysis.scenes.map((s) => s.time).filter((t) => t > r.start + 1.0 && t < r.end - 1.0).sort((a, b) => a - b);
    let cur = r.start;
    for (const t of inner) {
      if (t - cur >= 0.8 && r.end - t >= 0.8) { splitRanges.push({ start: r2(cur), end: r2(t) }); cur = t; }
    }
    splitRanges.push({ start: r2(cur), end: r2(r.end) });
  }
  const limitedRanges = splitRanges.length <= 30 ? splitRanges : chosenRanges.slice(0, 30);
  const cleanRanges = mergeRanges(limitedRanges, 0);
  // Re-chronologize merged ranges; drop any accidental overlap.
  const finalRanges: { start: number; end: number }[] = [];
  for (const r of [...cleanRanges].sort((a, b) => a.start - b.start)) {
    const last = finalRanges[finalRanges.length - 1];
    if (last && r.start < last.end) { last.end = Math.max(last.end, r.end); continue; }
    finalRanges.push({ ...r });
  }
  const hasSpeech = analysis.stats.speechSeconds > 4;
  const v1Volume = hasSpeech ? 1 : 0.6;
  const clips = rangesToClips(asset.id, finalRanges, { transition: 'fade', volume: v1Volume });
  const totalLen = clips.reduce((a, c) => a + c.duration, 0);
  const grade: Grade = GRADES.includes(gradeRaw as Grade) ? (gradeRaw as Grade) : 'vivid';
  const aspect: '16:9' | '9:16' | '1:1' = aspectRaw === '16:9' || aspectRaw === '9:16' || aspectRaw === '1:1' ? aspectRaw : '9:16';
  const ops: AiEditOp[] = [
    { op: 'replace_track', track: 0, clips },
    { op: 'set_grade', preset: grade },
    { op: 'set_export', aspect },
  ];
  if (music) ops.push({ op: 'add_audio', assetId: music.asset.id, start: 0, volume: hasSpeech ? 0.22 : 0.9, loopToDuration: true });
  if (titleText) ops.push({ op: 'add_titles', cues: [{ text: titleText, start: 0, end: Math.min(3.2, totalLen) }] });
  notes.push(`Highlights are scored from loudness, loudness jumps, speech activity and scene cuts using local FFmpeg analysis. This is signal analysis, not a semantic vision model that "watches" the footage.`);
  if (music) notes.push(hasSpeech ? 'The music is mixed at 22% under the source audio so speech stays clear.' : 'The music is mixed at 90%; the source has little speech.');
  notes.push('Preview the clips on the timeline before export. You can trim, reorder, or undo the whole edit.');
  return { ops, summary: `Built a ${fmtSec(totalLen)} ${aspect === '9:16' ? 'vertical ' : aspect === '1:1' ? 'square ' : ''}highlight cut from ${chosen.length} strongest moment${chosen.length === 1 ? '' : 's'} (${clips.length} clip${clips.length === 1 ? '' : 's'}).`, notes };
}

function buildGrade(gradeRaw: string | undefined, message: string): { ops: AiEditOp[]; summary: string; notes: string[] } {
  let preset: Grade = GRADES.includes(gradeRaw as Grade) ? (gradeRaw as Grade) : 'cinematic';
  if (!GRADES.includes(gradeRaw as Grade)) {
    const m = message.toLowerCase();
    if (/\bnoir\b/.test(m)) preset = 'noir';
    else if (/\bwarm\b/.test(m)) preset = 'warm';
    else if (/\bcooler\b|\bcold\b|\bblue\s+(?:tone|look|colou?r|grade)\b|\bcool\s+(?:tone|look|colou?r|grade|blue)\b/.test(m)) preset = 'cool';
    else if (/\bvivid\b|\bsaturat/.test(m)) preset = 'vivid';
    else if (/\bclean\b|\bnatural\b/.test(m)) preset = 'clean';
  }
  const looks: Record<Grade, string> = { cinematic: 'slightly higher contrast and richer color', warm: 'warmer, golden color', cool: 'cooler, blue-toned color', noir: 'high-contrast black and white', vivid: 'brighter, strongly saturated color', clean: 'neutral natural color' };
  return { ops: [{ op: 'set_grade', preset }], summary: `Applied the ${preset} color look (${looks[preset]}) to V1 and V2 clips.`, notes: ['Color looks change clip brightness, contrast and saturation in the editor. Fine-tune the selected clip in Inspector, or undo to remove the look.'] };
}

// ---------- Public planner ----------

export async function planEdit(opts: {
  asset: any;
  goal?: string;
  message?: string;
  audioAsset?: any | null;
  targetDuration?: number;
  aspect?: string;
  grade?: string;
  force?: boolean;
}): Promise<EditPlan> {
  const { asset } = opts;
  const message = String(opts.message || '').trim().slice(0, 1000);
  const goalRaw = String(opts.goal || 'custom').toLowerCase();
  const isAuto = goalRaw === 'custom' || goalRaw === 'auto' || !goalRaw;
  if (isAuto && !message) throw new Error('Describe the edit you want, or choose a quick action.');
  const analysis = await getMediaAnalysis(asset, { force: Boolean(opts.force) });
  const music = opts.audioAsset ? { asset: opts.audioAsset, analysis: await getMediaAnalysis(opts.audioAsset, { force: false, includeBeats: true }) } : null;
  const notes: string[] = [];
  let engine = 'MODUS built-in edit planner (local FFmpeg analysis)';
  let goal: Goal | null = null;
  let targetDuration: number | null = null;
  let aspect: '16:9' | '9:16' | '1:1' | undefined = opts.aspect === '16:9' || opts.aspect === '9:16' || opts.aspect === '1:1' ? opts.aspect : undefined;
  let grade: Grade | undefined = GRADES.includes(opts.grade as Grade) ? (opts.grade as Grade) : undefined;
  let titleText: string | null = null;
  let llmSummary = '';

  if (GOALS.includes(goalRaw as Goal)) {
    goal = goalRaw as Goal;
    if (opts.targetDuration !== undefined) targetDuration = Number(opts.targetDuration) || null;
    // A quick action can still carry an instruction (title, target length, look, aspect).
    if (message) {
      const local = parseCustomMessage(message, analysis, Boolean(music));
      if (targetDuration === null && local.targetDuration !== null) targetDuration = local.targetDuration;
      if (!aspect && local.aspect) aspect = local.aspect;
      if (!grade && local.grade) grade = local.grade;
      if (local.titleText) titleText = local.titleText;
    }
  } else {
    const local = parseCustomMessage(message, analysis, Boolean(music));
    goal = local.goal;
    targetDuration = local.targetDuration;
    aspect = aspect || local.aspect;
    grade = grade || local.grade;
    titleText = local.titleText;
    if (llmConfigured().ready) {
      try {
        const llm = await classifyWithLLM(message, asset, analysis, music);
        if (llm) {
          goal = llm.goal;
          if (llm.targetDuration !== undefined && llm.targetDuration !== null) targetDuration = llm.targetDuration;
          if (llm.aspect) aspect = llm.aspect;
          if (llm.grade) grade = llm.grade;
          if (llm.titleText) titleText = llm.titleText;
          if (llm.summary) llmSummary = llm.summary;
          engine = `Local LLM (${getSetting('llm_model', '') || 'local model'}) + local FFmpeg analysis`;
        }
      } catch (e: any) {
        notes.push(`The configured LLM was not reachable or returned an invalid plan (${String(e?.message || e).slice(0, 160)}). The built-in planner was used instead.`);
      }
    }
  }

  if (!goal) {
    notes.push('I could not map that request to an automatic edit. Try words like "remove silences", "cut by scene", "cut to the music beat", "make a 40 second vertical highlight", "cinematic grade", or "add a title". No timeline changes were planned.');
    return { engine, summary: 'No automatic edit was planned from that description.', analysis, ops: [], notes };
  }

  let built: { ops: AiEditOp[]; summary: string; notes: string[] };
  if (goal === 'rough_cut') built = buildRoughCut(asset, analysis);
  else if (goal === 'scene_cut') built = buildSceneCut(asset, analysis, aspect);
  else if (goal === 'beat_sync') built = buildBeatSync(asset, analysis, music);
  else if (goal === 'short_form') built = buildShortForm(asset, analysis, music, targetDuration ?? undefined, aspect, grade, titleText);
  else built = buildGrade(grade, message);

  if (titleText && goal !== 'short_form' && built.ops.length) {
    const firstAudio = built.ops.find((o) => o.op === 'add_audio');
    void firstAudio;
    if (goal === 'rough_cut' || goal === 'scene_cut') {
      const replace = built.ops.find((o) => o.op === 'replace_track');
      if (replace && replace.op === 'replace_track' && replace.clips.length) {
        const total = replace.clips.reduce((a, c) => Math.max(a, c.start + c.duration), 0);
        built.ops.push({ op: 'add_titles', cues: [{ text: titleText, start: 0, end: Math.min(3.2, total) }] });
      }
    }
  }
  if (/caption|subtitle/i.test(message)) {
    built.notes.push('For captions, apply this plan first, then use "Transcribe + add captions (Whisper)" in the AI Edit panel. It needs a Whisper-compatible server URL in Settings.');
  }
  const summary = built.ops.length ? `${llmSummary ? llmSummary + ' ' : ''}${built.summary}` : built.summary;
  return { engine, summary, analysis, ops: built.ops, notes: [...notes, ...built.notes] };
}

// ---------- Whisper transcript (cached per asset/endpoint) ----------

export async function transcribeAsset(asset: any, whisperUrl: string, model: string): Promise<{ cues: { start: number; end: number; text: string }[]; engine: string; language?: string }> {
  if (!asset || !asset.path || !existsSync(asset.path)) throw new Error('The stored media file is missing from disk.');
  const fp = fingerprint(asset, `transcript:${whisperUrl}:${model}`);
  const cached = await cachedValue<{ cues: { start: number; end: number; text: string }[]; engine: string; language?: string }>(`${asset.id}:transcript`, fp, false, async () => {
    const res = await transcribeWithWhisper(asset.path, whisperUrl, model);
    const cues = res.segments.map((s) => ({ start: r2(Math.max(0, s.start)), end: r2(Math.max(s.start + 0.2, s.end)), text: s.text })).filter((c) => c.text.trim().length > 0);
    if (!cues.length) throw new Error('Whisper returned no speech cues for this file.');
    return { cues, engine: res.engine, language: res.language };
  });
  return cached;
}
