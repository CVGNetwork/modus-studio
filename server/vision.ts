import { existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { chatLLM, llmConfigured } from './ai';
import { TMP_DIR, uid } from './db';
import { FFMPEG, runCmd, elementPosition, type DetectedElement, type DetectedMoment } from './media';

// Optional vision pass for Auto Clipper. It uses the local OpenAI-compatible LLM endpoint
// from Settings (must accept image input, for example llava, qwen2.5-vl or llama3.2-vision).
// Frames are sent only to that endpoint. Every label is a model guess and needs review.

export type VisionSummary = {
  requested: boolean;
  used: boolean;
  model: string;
  tagged: number;
  failed: number;
  skipped: number;
  error?: string;
};

const EVENT_META: Record<string, { tag: string; title: string; bonus: number }> = {
  kill: { tag: 'kill', title: 'Kill', bonus: 1 },
  multi_kill: { tag: 'multi-kill', title: 'Multi-kill', bonus: 1.2 },
  death: { tag: 'death', title: 'Death', bonus: 1 },
  knockdown: { tag: 'knockdown', title: 'Knockdown', bonus: 0.8 },
  objective: { tag: 'objective', title: 'Objective play', bonus: 0.9 },
  victory: { tag: 'victory', title: 'Victory', bonus: 1.1 },
  defeat: { tag: 'defeat', title: 'Defeat', bonus: 0.8 },
  boss: { tag: 'boss fight', title: 'Boss fight', bonus: 1 },
  clutch: { tag: 'clutch', title: 'Clutch play', bonus: 1.1 },
  jump_scare: { tag: 'jump scare', title: 'Jump scare', bonus: 0.9 },
  fail: { tag: 'fail', title: 'Fail moment', bonus: 0.8 },
  funny: { tag: 'funny', title: 'Funny moment', bonus: 0.8 },
  other: { tag: 'game moment', title: 'Game moment', bonus: 0.5 },
};

const REACTION_META: Record<string, { tag: string; title: string }> = {
  laugh: { tag: 'streamer laugh', title: 'laugh' },
  shout: { tag: 'streamer shout', title: 'shout' },
  rage: { tag: 'streamer rage', title: 'rage' },
  scared: { tag: 'streamer scared', title: 'scared' },
  surprised: { tag: 'streamer surprised', title: 'surprised' },
  hype: { tag: 'streamer hype', title: 'hype' },
  sad: { tag: 'streamer sad', title: 'sad' },
};

const CLIP_SYSTEM = 'You classify short gameplay or livestream clips for a video highlight tool. You are careful and honest: only report a game event or a streamer reaction when the frames show clear evidence. Never guess from genre alone.';

const CLIP_PROMPT = `The 3 images are frames from one short clip of a gameplay or livestream recording, in time order. Identify what happens in this clip. It can be any game: shooter, battle royale, racing, sports, fighting, horror, survival, sandbox, strategy or party game.

Events (the main visible game moment, 0 to 2 items):
- "kill": an enemy or opponent is eliminated; visible kill feed, kill confirm, enemy death or score for a kill.
- "multi_kill": several eliminations in quick succession.
- "death": the player character dies, is eliminated, knocked down or waits to respawn.
- "objective": capture, goal, checkpoint, round objective, defuse or escort.
- "victory": win screen, round win or match victory.
- "defeat": loss screen or match defeat.
- "boss": boss fight or boss defeated.
- "clutch": last-second comeback or match-winning play.
- "jump_scare": horror scare or sudden fright.
- "fail": funny mistake, blooper or game fail.
- "funny": comic moment.
- "other": a clear game moment that fits none of these.

Reaction (only when a facecam, webcam or VTuber avatar is visible and shows it): one of "laugh", "shout", "rage", "scared", "surprised", "hype", "sad", "calm" or "none".

Return ONLY this JSON object and no other text:
{"events":["kill"],"reaction":"shout","confidence":0.8,"reaction_confidence":0.8,"summary":"short description"}
Use [] and "none" with low confidence when nothing is clear.`;

const ELEMENT_SYSTEM = 'You find fixed overlay elements in livestream or gameplay video frames. You only report regions that are clearly visible. Coordinates are exact fractions of the full frame.';

const ELEMENT_PROMPT = `The 2 images are frames from the same recording. Find fixed on-screen stream or game interface elements that can be cropped: a webcam facecam box, a VTuber avatar or model, a chat box or chat column, or a game HUD such as a health bar, ammo counter, minimap, scoreboard, hotbar, kill feed, compass or objective text.

Coordinates are fractions from 0 to 1 of the full frame: x and y are the top-left corner, w and h are the width and height. Example: {"type":"webcam","label":"Webcam","x":0.02,"y":0.55,"w":0.25,"h":0.35,"confidence":0.9}.
Rules: only include elements you can clearly see; do not include the full-screen gameplay area; keep boxes tight; type must be webcam, vtuber, chat, hud or other; label max 3 words; confidence 0 to 1.

Return ONLY JSON: {"elements":[...]}. Return {"elements":[]} when nothing is visible.`;

export function parseJsonLoose(text: string): any | null {
  if (!text) return null;
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  const tryParse = (s: string) => { try { return JSON.parse(s); } catch { return null; } };
  const direct = tryParse(t);
  if (direct) return direct;
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a >= 0 && b > a) return tryParse(t.slice(a, b + 1));
  return null;
}

function clamp01(n: number) {
  return Math.max(0, Math.min(1, n));
}

async function frameDataUrl(videoPath: string, time: number, outPath: string, width: number): Promise<string | null> {
  try {
    await runCmd(FFMPEG, ['-hide_banner', '-v', 'error', '-y', '-ss', String(Math.max(0, time)), '-i', videoPath, '-frames:v', '1', '-vf', `scale=${width}:-2:flags=bicubic`, '-q:v', '4', outPath], 25000);
    if (!existsSync(outPath)) return null;
    const buf = readFileSync(outPath);
    if (!buf.length) return null;
    return `data:image/jpeg;base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

export async function extractFrames(videoPath: string, times: number[], width: number): Promise<{ images: string[]; files: string[] }> {
  try { mkdirSync(TMP_DIR, { recursive: true }); } catch {}
  const images: string[] = [];
  const files: string[] = [];
  for (const time of times) {
    const file = join(TMP_DIR, `clipvis_${uid()}.jpg`);
    files.push(file);
    const url = await frameDataUrl(videoPath, time, file, width);
    if (url) images.push(url);
  }
  return { images, files };
}

export function cleanupFrames(files: string[]) {
  for (const f of files) { try { unlinkSync(f); } catch {} }
}

function visionMessage(text: string, images: string[]) {
  return {
    role: 'user',
    content: [
      { type: 'text', text },
      ...images.map((url) => ({ type: 'image_url', image_url: { url } })),
    ],
  };
}

// Ask the vision model about each candidate moment. It adds event and reaction tags,
// a clearer title and a score boost, then re-ranks all moments. Failures are reported,
// never hidden: moments without a clear answer keep their signal tags.
export async function enrichMomentsWithVision(videoPath: string, moments: DetectedMoment[]): Promise<{ moments: DetectedMoment[]; vision: VisionSummary }> {
  const cfg = llmConfigured();
  const model = cfg.model || '';
  const out = moments.map((m) => ({ ...m, tags: [...m.tags] }));
  const vision: VisionSummary = { requested: true, used: false, model, tagged: 0, failed: 0, skipped: 0 };
  if (!out.length) return { moments: out, vision };
  if (!cfg.ready) {
    vision.error = 'No local LLM endpoint is configured.';
    return { moments: out, vision };
  }
  const started = Date.now();
  const BUDGET_MS = 90000;
  let hardFailure = false;
  for (const m of out) {
    if (hardFailure) { vision.skipped++; continue; }
    if (Date.now() - started > BUDGET_MS) { vision.skipped++; continue; }
    const span = Math.max(0.1, m.end - m.start);
    const times = [m.start + span * 0.2, m.start + span * 0.5, m.start + span * 0.8];
    const { images, files } = await extractFrames(videoPath, times, 640);
    try {
      if (!images.length) {
        vision.failed++;
        vision.error = vision.error || 'Could not extract frames from the video.';
        if (vision.tagged === 0) hardFailure = true;
        continue;
      }
      const raw = await chatLLM(
        [{ role: 'system', content: CLIP_SYSTEM }, visionMessage(CLIP_PROMPT, images)],
        { temperature: 0.1, maxTokens: 300, timeoutMs: 45000 },
      );
      const data = parseJsonLoose(raw);
      if (!data || typeof data !== 'object') {
        vision.failed++;
        vision.error = vision.error || 'The vision model did not return JSON.';
        continue;
      }
      const confidence = Number.isFinite(Number(data.confidence)) ? clamp01(Number(data.confidence)) : 0.6;
      const rawEvents: any[] = Array.isArray(data.events) ? data.events : data.event ? [data.event] : [];
      const events: string[] = [];
      for (const e of rawEvents) {
        const key = String(e || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
        if (key in EVENT_META && key !== 'other' && !events.includes(key)) events.push(key);
      }
      const acceptedEvents = confidence >= 0.5 ? events.slice(0, 2) : [];
      const reactionKey = String(data.reaction || '').trim().toLowerCase();
      const rConfidence = Number.isFinite(Number(data.reaction_confidence)) ? clamp01(Number(data.reaction_confidence)) : 0.6;
      const reaction = reactionKey in REACTION_META && rConfidence >= 0.5 ? reactionKey : '';
      if (!acceptedEvents.length && !reaction) continue;

      const newTags: string[] = [];
      for (const e of acceptedEvents) newTags.push(EVENT_META[e].tag);
      if (reaction) newTags.push(REACTION_META[reaction].tag);
      m.tags = Array.from(new Set([...newTags, ...m.tags])).slice(0, 6);

      const evTitle = acceptedEvents.length ? EVENT_META[acceptedEvents[0]].title : '';
      const rTitle = reaction ? REACTION_META[reaction].title : '';
      if (evTitle && rTitle) m.title = `${evTitle} + ${rTitle} reaction`.slice(0, 100);
      else if (evTitle) m.title = evTitle;
      else if (rTitle) m.title = `Streamer ${rTitle}`.slice(0, 100);

      const bestBonus = acceptedEvents.reduce((a, e) => Math.max(a, EVENT_META[e].bonus), 0);
      const boost = (acceptedEvents.length ? 10 * bestBonus * (0.6 + 0.4 * confidence) : 0) + (reaction ? 7 * (0.6 + 0.4 * rConfidence) : 0);
      m.score = Number(Math.min(100, m.score + boost).toFixed(1));
      vision.tagged++;
    } catch (e: any) {
      vision.failed++;
      vision.error = vision.error || String(e?.message || e || 'Vision request failed.').slice(0, 220);
      // A refused or unreachable endpoint will fail for every clip; stop after the first total failure.
      if (vision.tagged === 0) hardFailure = true;
    } finally {
      cleanupFrames(files);
    }
  }
  out.sort((a, b) => b.score - a.score || a.start - b.start);
  out.forEach((m, i) => { m.rank = i + 1; });
  vision.used = vision.tagged > 0;
  return { moments: out, vision };
}

const VISION_TYPE_LABEL: Record<string, string> = {
  webcam: 'Webcam', vtuber: 'VTuber model', chat: 'Chat', hud: 'HUD / health bar', other: 'Overlay',
};

function normalizeElementType(raw: any): DetectedElement['type'] {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'webcam' || v === 'facecam' || v === 'camera') return 'webcam';
  if (v === 'vtuber' || v === 'avatar' || v === 'model') return 'vtuber';
  if (v === 'chat' || v === 'chatbox') return 'chat';
  if (v === 'hud' || v === 'health' || v === 'healthbar' || v === 'minimap' || v === 'ui') return 'hud';
  return 'other';
}

// Ask the vision model for named stream elements and boxes in 2 frames from the recording.
export async function detectElementsWithVision(videoPath: string, duration: number): Promise<{ elements: DetectedElement[]; error?: string; model: string; frames: number }> {
  const cfg = llmConfigured();
  const model = cfg.model || '';
  if (!cfg.ready) return { elements: [], error: 'No local LLM endpoint is configured.', model, frames: 0 };
  if (!(duration > 0)) return { elements: [], error: 'Unknown video length.', model, frames: 0 };
  const times = [duration * 0.25, duration * 0.75];
  const { images, files } = await extractFrames(videoPath, times, 1024);
  try {
    if (!images.length) return { elements: [], error: 'Could not extract frames from the video.', model, frames: 0 };
    const raw = await chatLLM(
      [{ role: 'system', content: ELEMENT_SYSTEM }, visionMessage(ELEMENT_PROMPT, images)],
      { temperature: 0.1, maxTokens: 900, timeoutMs: 60000 },
    );
    const data = parseJsonLoose(raw);
    const list = Array.isArray(data?.elements) ? data.elements : [];
    const elements: DetectedElement[] = [];
    list.slice(0, 12).forEach((item: any) => {
      if (!item || typeof item !== 'object') return;
      let x = Number(item.x);
      let y = Number(item.y);
      let w = Number(item.w);
      let h = Number(item.h);
      if (![x, y, w, h].every(Number.isFinite) && [item.x, item.y, item.x2, item.y2].every((n) => Number.isFinite(Number(n)))) {
        x = Number(item.x); y = Number(item.y);
        w = Number(item.x2) - x; h = Number(item.y2) - y;
      }
      if (![x, y, w, h].every(Number.isFinite)) return;
      if (Math.max(Math.abs(x), Math.abs(y), Math.abs(w), Math.abs(h)) > 1.5) { x /= 100; y /= 100; w /= 100; h /= 100; }
      x = clamp01(x); y = clamp01(y);
      w = Math.min(clamp01(w), 1 - x);
      h = Math.min(clamp01(h), 1 - y);
      if (w < 0.03 || h < 0.03 || w * h > 0.7) return;
      const type = normalizeElementType(item.type);
      const pos = elementPosition(x + w / 2, y + h / 2);
      const given = String(item.label || '').replace(/\s+/g, ' ').trim().slice(0, 28);
      const label = given.length >= 2 ? given : `${VISION_TYPE_LABEL[type]} (${pos})`.slice(0, 28);
      const confidence = Number.isFinite(Number(item.confidence)) ? clamp01(Number(item.confidence)) : 0.6;
      const rounded = { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)), w: Number(w.toFixed(4)), h: Number(h.toFixed(4)) };
      const dup = elements.some((e) => {
        const ix = Math.max(0, Math.min(rounded.x + rounded.w, e.src.x + e.src.w) - Math.max(rounded.x, e.src.x));
        const iy = Math.max(0, Math.min(rounded.y + rounded.h, e.src.y + e.src.h) - Math.max(rounded.y, e.src.y));
        return ix * iy >= Math.min(rounded.w * rounded.h, e.src.w * e.src.h) * 0.7;
      });
      if (dup) return;
      elements.push({
        key: `vision-${type}-${Math.round(rounded.x * 100)}-${Math.round(rounded.y * 100)}-${Math.round(rounded.w * 100)}-${Math.round(rounded.h * 100)}`,
        type,
        label: label.slice(0, 28),
        note: `Found by the vision model. Position: ${pos}. Check the box on the preview.`,
        src: rounded,
        confidence: Number(confidence.toFixed(2)),
        method: 'vision',
      });
    });
    elements.sort((a, b) => b.confidence - a.confidence || b.src.w * b.src.h - a.src.w * a.src.h);
    return { elements: elements.slice(0, 6), model, frames: images.length };
  } catch (e: any) {
    return { elements: [], error: String(e?.message || e || 'Vision request failed.').slice(0, 220), model, frames: images.length };
  } finally {
    cleanupFrames(files);
  }
}
