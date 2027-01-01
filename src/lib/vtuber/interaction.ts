// MODUS VTuber Studio — interaction automation helpers, sound effects, emotes and templates.
// Real local execution: workflows are evaluated in the page and drive the same actions as hotkeys.
import type {
  AutomationAction, AutomationActionType, AutomationCondition, AutomationEvent, AutomationTrigger, AutomationWorkflow, CreativeMode, EmoteDef, SfxName,
} from './types';
import { uid } from './types';

export const SFX_NAMES: SfxName[] = ['chime', 'pop', 'coin', 'whoosh', 'fail', 'sparkle'];
export const SFX_LABELS: Record<SfxName, string> = {
  chime: 'Chime (two notes)', pop: 'Pop', coin: 'Coin', whoosh: 'Whoosh', fail: 'Fail buzz', sparkle: 'Sparkle arpeggio',
};

export const CREATIVE_MODES: { id: CreativeMode; label: string; poseId: string; hint: string }[] = [
  { id: 'drawing', label: 'Drawing Mode', poseId: 'gaming-keyboard-mouse', hint: 'Right arm follows the pen tip; left hand rests near the canvas.' },
  { id: 'painting', label: 'Painting Mode', poseId: 'sit-leaning-forward', hint: 'Seated lean with a wider brush arm sweep.' },
  { id: 'modeling', label: '3D Modeling Mode', poseId: 'gaming-concentrating', hint: 'Focused posture, right arm follows the viewport pointer.' },
  { id: 'programming', label: 'Programming Mode', poseId: 'gaming-keyboard-mouse', hint: 'Typing posture with a smaller arm range for the cursor.' },
  { id: 'music', label: 'Music Production Mode', poseId: 'gaming-controller', hint: 'Hands over a desk; pointer drives the right arm like a fader.' },
  { id: 'gaming', label: 'Gaming Mode', poseId: 'gaming-controller', hint: 'Controller posture; pointer movement adds a small aim lean.' },
  { id: 'desktop', label: 'General Desktop Mode', poseId: 'stand-neutral', hint: 'Neutral posture; pointer drives the right arm lightly.' },
];

export const AUTOMATION_EVENT_KINDS = [
  { id: 'follow', label: 'New follower' },
  { id: 'subscriber', label: 'New subscriber' },
  { id: 'gift', label: 'Gifted subscription' },
  { id: 'donation', label: 'Donation' },
  { id: 'cheer', label: 'Cheer' },
  { id: 'raid', label: 'Raid' },
  { id: 'chat', label: 'Chat message' },
  { id: 'redeem', label: 'Channel point redemption' },
  { id: 'superchat', label: 'YouTube Super Chat' },
  { id: 'membership', label: 'YouTube membership' },
  { id: 'stream_start', label: 'Stream starting' },
  { id: 'stream_end', label: 'Stream ending' },
  { id: 'api', label: 'Custom API event' },
];

export const AUTOMATION_ACTION_LABELS: Record<AutomationActionType, string> = {
  expression: 'Change expression', pose: 'Change pose', animation: 'Play animation', accessory: 'Toggle accessory', background: 'Change background',
  physics: 'Physics on/off', sound: 'Play sound effect', spawn: 'Spawn and throw object', message: 'Show message', bounce: 'Bounce avatar', confetti: 'Confetti burst',
};

export const AUTOMATION_SCHEMA_EXAMPLE = `{
  "event": "redeem",
  "user": "ViewerName",
  "reward": "Heart Attack",
  "text": "optional message",
  "amount": 0
}`;

export function newAction(type: AutomationActionType = 'expression'): AutomationAction {
  const value = type === 'expression' ? 'happy' : type === 'pose' ? 'social-wave' : type === 'animation' ? 'anim-wave'
    : type === 'accessory' ? 'cat-ears' : type === 'background' ? 'green' : type === 'physics' ? 'on'
    : type === 'sound' ? 'chime' : type === 'spawn' ? '❤️' : type === 'message' ? 'Hello {user}!' : '';
  return { id: uid('act'), type, value, delayMs: 0 };
}

export function newWorkflow(name = 'New workflow'): AutomationWorkflow {
  return {
    id: uid('wf'),
    name,
    enabled: true,
    trigger: { type: 'event', eventKind: 'redeem', match: '' },
    condition: { enabled: false, field: 'reward', op: 'contains', value: '' },
    actions: [newAction('expression')],
    cooldownMs: 1500,
    layout: {
      trigger: { x: 12, y: 14 }, condition: { x: 252, y: 14 },
      'act-0': { x: 492, y: 14 },
    },
  };
}

export function buildAutomationTemplates(): AutomationWorkflow[] {
  const mk = (name: string, trigger: AutomationTrigger, condition: AutomationCondition, actions: AutomationAction[], cooldownMs = 1500): AutomationWorkflow => ({
    id: uid('wf'), name, enabled: true, trigger, condition, actions, cooldownMs, builtin: true,
    layout: {
      trigger: { x: 12, y: 14 }, condition: { x: 252, y: 14 },
      ...Object.fromEntries(actions.map((a, i) => [`act-${i}`, { x: 492, y: 14 + i * 104 }])),
    },
  });
  const act = (type: AutomationActionType, value: string, delayMs = 0): AutomationAction => ({ id: uid('act'), type, value, delayMs });
  return [
    mk('Heart reward reaction', { type: 'event', eventKind: 'redeem', match: '' }, { enabled: true, field: 'reward', op: 'contains', value: 'heart' }, [
      act('sound', 'pop'), act('spawn', '❤️'), act('confetti', ''), act('expression', 'happy'), act('pose', 'social-heart-hands'),
      act('message', '{user} sent a heart!'), act('sound', 'chime', 1600), act('pose', 'stand-neutral', 1600), act('expression', 'neutral', 1600),
    ]),
    mk('New follower wave', { type: 'event', eventKind: 'follow', match: '' }, { enabled: false, field: 'user', op: 'contains', value: '' }, [
      act('expression', 'happy'), act('pose', 'social-wave'), act('sound', 'sparkle'), act('spawn', '✨'), act('message', 'Welcome, {user}!'),
    ]),
    mk('Chat keyword dance', { type: 'event', eventKind: 'chat', match: '' }, { enabled: true, field: 'text', op: 'contains', value: 'dance' }, [
      act('animation', 'anim-dance'), act('expression', 'excited'), act('confetti', ''), act('message', '{user} wants a dance!'),
    ]),
    mk('Interval sparkle', { type: 'timer', intervalSec: 30 }, { enabled: false, field: 'eventKind', op: 'equals', value: '' }, [
      act('spawn', '✨'), act('bounce', ''), act('sound', 'sparkle'),
    ], 1000),
    mk('Raid confetti', { type: 'event', eventKind: 'raid', match: '' }, { enabled: false, field: 'amount', op: 'gt', value: '0' }, [
      act('confetti', ''), act('sound', 'chime'), act('expression', 'surprised'), act('spawn', '🎉'), act('message', 'Raid from {user}!'),
    ]),
    mk('Key G → happy wave', { type: 'key', key: 'g' }, { enabled: false, field: 'eventKind', op: 'equals', value: '' }, [
      act('expression', 'happy'), act('pose', 'social-wave'),
    ], 800),
    mk('Peace gesture → peace pose', { type: 'gesture', gesture: 'peace' }, { enabled: false, field: 'eventKind', op: 'equals', value: '' }, [
      act('expression', 'happy'), act('pose', 'social-peace'), act('spawn', '✌️'),
    ], 800),
  ];
}

export const DEFAULT_EMOTES: EmoteDef[] = [
  { id: 'em-wave', name: 'Wave hello', icon: '👋', poseId: 'social-wave', expressionId: 'happy', animationId: 'anim-wave', sound: 'sparkle', fx: 'spawn', message: 'Hi!', builtin: true },
  { id: 'em-heart', name: 'Heart', icon: '💖', poseId: 'social-heart-hands', expressionId: 'happy', animationId: 'anim-idle', sound: 'chime', fx: 'spawn', message: 'Love you!', builtin: true },
  { id: 'em-laugh', name: 'Laugh', icon: '😂', poseId: 'react-laughing', expressionId: 'laughing', animationId: 'anim-laugh', sound: 'pop', fx: 'bounce', builtin: true },
  { id: 'em-shock', name: 'Shocked', icon: '😱', poseId: 'react-surprised', expressionId: 'shocked', animationId: 'anim-react', sound: 'whoosh', fx: 'confetti', builtin: true },
  { id: 'em-angry', name: 'Angry', icon: '😠', poseId: 'react-angry', expressionId: 'angry', animationId: 'anim-idle', sound: 'fail', fx: 'bounce', builtin: true },
  { id: 'em-dance', name: 'Dance party', icon: '💃', poseId: 'stand-neutral', expressionId: 'excited', animationId: 'anim-dance', sound: 'coin', fx: 'confetti', message: 'Dance time!', builtin: true },
];

// ---------- Automation event parsing and matching ----------
const str = (v: any) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const num = (v: any) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

export function parseAutomationEvent(raw: unknown): AutomationEvent | null {
  let obj: any = raw;
  if (typeof raw === 'string') { try { obj = JSON.parse(raw); } catch { return null; } }
  if (!obj || typeof obj !== 'object') return null;
  const kind = str(obj.event || obj.eventKind || obj.type).trim().toLowerCase();
  if (!kind) return null;
  return {
    eventKind: kind, user: str(obj.user || obj.username || obj.name).slice(0, 80), text: str(obj.text || obj.message).slice(0, 300),
    reward: str(obj.reward || obj.rewardName || obj.title).slice(0, 120), amount: num(obj.amount ?? obj.value ?? obj.bits), ts: Date.now(),
  };
}

export function eventMatchesTrigger(trigger: AutomationTrigger, evt: AutomationEvent, matchValue: string): boolean {
  if (trigger.type === 'manual') return evt.eventKind === 'manual';
  if (trigger.type === 'event') {
    if (trigger.eventKind && trigger.eventKind !== evt.eventKind) return false;
    const m = (matchValue || trigger.match || '').trim().toLowerCase();
    if (!m) return true;
    return `${evt.reward} ${evt.text} ${evt.user} ${evt.eventKind}`.toLowerCase().includes(m);
  }
  if (trigger.type === 'key') return evt.eventKind === 'key' && (evt.text || '').toLowerCase() === String(trigger.key || '').toLowerCase();
  if (trigger.type === 'gesture') return evt.eventKind === 'gesture' && (evt.text || '').toLowerCase() === String(trigger.gesture || '').toLowerCase();
  return false;
}

export function conditionMatches(cond: AutomationCondition, evt: AutomationEvent): boolean {
  if (!cond.enabled) return true;
  const raw = cond.field === 'amount' ? evt.amount : cond.field === 'eventKind' ? evt.eventKind : cond.field === 'user' ? evt.user : cond.field === 'text' ? evt.text : evt.reward;
  const want = cond.value.trim();
  if (!want) return true;
  if (cond.op === 'gt') return Number(raw) > Number(want);
  if (cond.op === 'lt') return Number(raw) < Number(want);
  const a = String(raw ?? '').toLowerCase(), b = want.toLowerCase();
  return cond.op === 'equals' ? a === b : a.includes(b);
}

/** Replace {user}, {text}, {reward}, {amount} and {event} placeholders. */
export function templateText(text: string, evt: AutomationEvent | null): string {
  return String(text || '')
    .replace(/\{user\}/gi, evt?.user || 'friend')
    .replace(/\{text\}/gi, evt?.text || '')
    .replace(/\{reward\}/gi, evt?.reward || '')
    .replace(/\{amount\}/gi, evt ? String(evt.amount) : '0')
    .replace(/\{event\}/gi, evt?.eventKind || 'manual');
}

// ---------- Local Web Audio sound effects (no audio files required) ----------
let sfxCtx: AudioContext | null = null;
function audioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!AC) return null;
  if (!sfxCtx) { try { sfxCtx = new AC(); } catch { return null; } }
  if (sfxCtx && sfxCtx.state === 'suspended') { void sfxCtx.resume().catch(() => { /* needs a gesture */ }); }
  return sfxCtx;
}

export function playSfx(name: SfxName): boolean {
  const ctx = audioCtx();
  if (!ctx) return false;
  const now = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.value = 0.16;
  master.connect(ctx.destination);
  const tone = (freq: number, start: number, dur: number, type: OscillatorType = 'sine', endFreq?: number) => {
    const osc = ctx.createOscillator(); const g = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, now + start);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + start + dur);
    g.gain.setValueAtTime(0.0001, now + start);
    g.gain.exponentialRampToValueAtTime(0.9, now + start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
    osc.connect(g); g.connect(master); osc.start(now + start); osc.stop(now + start + dur + 0.02);
  };
  if (name === 'chime') { tone(880, 0, 0.22); tone(1318.5, 0.13, 0.32); }
  else if (name === 'pop') { tone(520, 0, 0.11, 'sine', 150); }
  else if (name === 'coin') { tone(987.8, 0, 0.09, 'square'); tone(1318.5, 0.08, 0.24, 'square'); }
  else if (name === 'fail') { tone(196, 0, 0.16, 'sawtooth', 150); tone(146.8, 0.15, 0.26, 'sawtooth', 110); }
  else if (name === 'sparkle') { [1046.5, 1318.5, 1568, 2093].forEach((f, i) => tone(f, i * 0.055, 0.18, 'triangle')); }
  else if (name === 'whoosh') {
    const len = Math.floor(ctx.sampleRate * 0.3);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const filter = ctx.createBiquadFilter(); filter.type = 'bandpass'; filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(300, now); filter.frequency.exponentialRampToValueAtTime(2200, now + 0.28);
    src.connect(filter); filter.connect(master); src.start(now);
  }
  return true;
}

export function playSfxByName(name: string): boolean {
  if (name === 'none' || !name) return false;
  if ((SFX_NAMES as string[]).includes(name)) return playSfx(name as SfxName);
  return false;
}

export function spawnTextForValue(value?: string): string {
  const v = String(value || '').trim();
  if (!v) return '✨';
  if (/^(heart|hearts|love)$/i.test(v)) return '❤️';
  if (/^(star|stars)$/i.test(v)) return '⭐';
  if (/^(sparkle|sparkles)$/i.test(v)) return '✨';
  if (/^(confetti)$/i.test(v)) return '🎉';
  return v.slice(0, 12);
}
