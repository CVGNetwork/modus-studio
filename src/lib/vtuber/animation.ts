// MODUS VTuber Studio — pose blending, procedural animations and motion-clip playback helpers.
import type { AnimationDef, BodyState, ExpressionParams, FaceState, HandsState, MotionClip, MotionFrame, Pose2D, TrackingFrame } from './types';
import { ANIMATION_BY_ID, NEUTRAL_PARAMS } from './data';
import { clamp01, clampNum } from './types';

export type AnimationResult = {
  pose: Pose2D;
  legL: number;
  legR: number;
  bounce: number;
  armOffset: [number, number];
  expression: Partial<ExpressionParams>;
  finished: boolean;
};

function clonePose(p: Pose2D): Pose2D {
  return { ...p, arms: [...p.arms] as [number, number, number, number] };
}

/** Layer a procedural animation over a base pose. All values are real joint/rig offsets. */
export function applyAnimation(base: Pose2D, animationId: string, elapsedSec: number, intensity = 1, speed = 1, lookup?: Record<string, AnimationDef>): AnimationResult {
  const registry = lookup || ANIMATION_BY_ID;
  const def: AnimationDef | undefined = registry[animationId];
  const pose = clonePose(base);
  const res: AnimationResult = { pose, legL: 0, legR: 0, bounce: 0, armOffset: [0, 0], expression: {}, finished: false };
  if (!def) return res;
  const k = clampNum(intensity, 0, 1.5);
  const t = Math.max(0, elapsedSec * clampNum(speed, 0.1, 3));
  let at = t;
  if (def.loop) {
    at = t % Math.max(0.1, def.duration);
  } else if (t >= def.duration) {
    res.finished = true;
    at = def.duration;
  }
  const m = def.motion;
  const pi = Math.PI;
  const easeInOut = (x: number) => 0.5 - Math.cos(clamp01(x) * pi) * 0.5;

  // Custom keyframe animations: interpolate pose channels and expression keys directly.
  if (Array.isArray(def.keyframes) && def.keyframes.length >= 1) {
    const keys = [...def.keyframes].sort((a, b) => a.t - b.t);
    let ka = keys[0], kb = keys[keys.length - 1], mix = 0;
    if (at <= ka.t) { kb = ka; }
    else if (at >= kb.t) { ka = kb; }
    else {
      for (let i = 0; i < keys.length - 1; i++) {
        if (at >= keys[i].t && at <= keys[i + 1].t) {
          ka = keys[i]; kb = keys[i + 1];
          const span = Math.max(0.0001, kb.t - ka.t);
          mix = (at - ka.t) / span;
          break;
        }
      }
    }
    const numLerp = (x: number, y: number) => x + (y - x) * mix * k;
    const val = (key: typeof ka, field: 'lean' | 'bodyY' | 'headTilt'): number => {
      const v = key.pose?.[field];
      return typeof v === 'number' && Number.isFinite(v) ? v : base[field];
    };
    pose.lean = numLerp(val(ka, 'lean'), val(kb, 'lean'));
    pose.bodyY = numLerp(val(ka, 'bodyY'), val(kb, 'bodyY'));
    pose.headTilt = numLerp(val(ka, 'headTilt'), val(kb, 'headTilt'));
    const legA = ka.pose?.legs ?? base.legs ?? 0;
    const legB = kb.pose?.legs ?? base.legs ?? 0;
    pose.legs = Math.round(legA + (legB - legA) * mix);
    pose.prop = kb.pose?.prop ?? ka.pose?.prop ?? base.prop;
    for (let i = 0; i < 4; i++) {
      const av = ka.pose?.arms?.[i];
      const bv = kb.pose?.arms?.[i];
      const a0 = typeof av === 'number' ? av : base.arms[i];
      const b0 = typeof bv === 'number' ? bv : base.arms[i];
      pose.arms[i] = numLerp(a0, b0);
    }
    const exprKeys = new Set<keyof ExpressionParams>([
      ...Object.keys(ka.expression || {}) as (keyof ExpressionParams)[],
      ...Object.keys(kb.expression || {}) as (keyof ExpressionParams)[],
    ]);
    for (const key of exprKeys) {
      const av = ka.expression?.[key];
      const bv = kb.expression?.[key];
      if (typeof av === 'number' || typeof bv === 'number') {
        const a0 = typeof av === 'number' ? av : 0;
        const b0 = typeof bv === 'number' ? bv : 0;
        res.expression[key] = a0 + (b0 - a0) * mix;
      }
    }
    pose.arms = pose.arms.map((a) => clampNum(a, -130, 220)) as any;
    return res;
  }

  switch (m) {
    case 'idle': {
      const b = Math.sin(at * 1.55);
      pose.bodyY += b * 1.7 * k;
      pose.arms[0] += b * 1.6 * k; pose.arms[2] += b * 1.6 * k;
      pose.headTilt += Math.sin(at * 0.72) * 1.8 * k;
      pose.lean += Math.sin(at * 0.55) * 0.8 * k;
      break;
    }
    case 'breathe': {
      const b = Math.sin(at * 1.35);
      pose.bodyY += b * 1.4 * k;
      pose.arms[0] += b * 1.2 * k; pose.arms[2] += b * 1.2 * k;
      res.expression.eyeOpen = 0.97;
      break;
    }
    case 'sway': {
      const b = Math.sin(at * 1.7);
      pose.lean += b * 5.5 * k;
      pose.bodyY += Math.cos(at * 3.4) * 1.5 * k;
      pose.headTilt += Math.sin(at * 1.7 + 0.7) * 4 * k;
      pose.arms[0] += b * 4 * k; pose.arms[2] -= b * 4 * k;
      break;
    }
    case 'wave': {
      const w = Math.sin(at * 11);
      pose.arms[2] = 148 + w * 17 * k;
      pose.arms[3] = 184 + Math.sin(at * 11 + 0.35) * 21 * k;
      pose.headTilt += Math.sin(at * 2.2) * 2 * k;
      res.expression.mouthSmile = 0.85;
      res.expression.eyeSmile = 0.7;
      break;
    }
    case 'talk': {
      pose.arms[0] += Math.sin(at * 3.2) * 9 * k;
      pose.arms[1] += Math.sin(at * 3.2 + 0.6) * 12 * k;
      pose.arms[2] += Math.sin(at * 2.5 + 1) * 14 * k;
      pose.arms[3] += Math.sin(at * 2.5 + 1.5) * 16 * k;
      pose.headTilt += Math.sin(at * 3.8) * 2.5 * k;
      pose.bodyY += Math.sin(at * 5.5) * 1.1 * k;
      res.expression.mouthOpen = 0.12 + Math.abs(Math.sin(at * 7.5)) * 0.22 * k;
      break;
    }
    case 'walk': {
      const ph = at * (2 * pi / 1.1);
      res.legL = Math.sin(ph) * 30 * k;
      res.legR = -Math.sin(ph) * 30 * k;
      res.bounce = Math.abs(Math.sin(ph)) * 0.22 * k;
      pose.arms[0] += -Math.sin(ph) * 18 * k; pose.arms[1] += -Math.sin(ph) * 10 * k;
      pose.arms[2] += Math.sin(ph) * 18 * k; pose.arms[3] += Math.sin(ph) * 10 * k;
      pose.lean += 4 * k;
      pose.bodyY += Math.abs(Math.sin(ph)) * 2 * k;
      break;
    }
    case 'run': {
      const ph = at * (2 * pi / 0.72);
      res.legL = Math.sin(ph) * 46 * k;
      res.legR = -Math.sin(ph) * 46 * k;
      res.bounce = Math.abs(Math.sin(ph)) * 0.42 * k;
      res.armOffset = [-26 * Math.sin(ph) * k, 26 * Math.sin(ph) * k];
      pose.arms[0] += -Math.sin(ph) * 24 * k; pose.arms[2] += Math.sin(ph) * 24 * k;
      pose.lean += 10 * k;
      break;
    }
    case 'dance': {
      const ph = at * (2 * pi / 2.4);
      const s = Math.sin(ph), c = Math.sin(ph * 2);
      pose.arms[0] = 115 + s * 52 * k;
      pose.arms[1] = 162 + s * 42 * k;
      pose.arms[2] = 115 - s * 52 * k;
      pose.arms[3] = 162 - s * 42 * k;
      pose.lean += s * 6.5 * k;
      pose.headTilt += -s * 7 * k + c * 2 * k;
      pose.bodyY += Math.abs(c) * 5 * k;
      res.bounce = Math.abs(c) * 0.45 * k;
      res.legL = s * 14 * k; res.legR = -s * 14 * k;
      res.expression.mouthSmile = 0.7;
      break;
    }
    case 'sit': {
      pose.bodyY = Math.max(pose.bodyY, 22);
      pose.legs = pose.legs || 1;
      pose.arms[0] += Math.sin(at * 1.6) * 1.4 * k;
      pose.arms[2] += Math.sin(at * 1.6 + 0.5) * 1.4 * k;
      pose.headTilt += Math.sin(at * 0.8) * 1.5 * k;
      break;
    }
    case 'jump': {
      const p = clamp01(at / def.duration);
      const up = Math.sin(pi * clamp01((p - 0.12) / 0.62));
      res.bounce = up * 0.85 * k;
      pose.bodyY = -up * 24 * k + (p < 0.12 || p > 0.78 ? Math.sin(pi * (p < 0.12 ? p / 0.12 : (p - 0.78) / 0.22)) * 5 * k : 0);
      const armsUp = easeInOut((p - 0.08) / 0.2) * (1 - easeInOut((p - 0.72) / 0.2));
      pose.arms[0] += armsUp * 100 * k; pose.arms[1] += armsUp * 120 * k;
      pose.arms[2] += armsUp * 100 * k; pose.arms[3] += armsUp * 120 * k;
      res.expression.mouthSmile = armsUp * 0.7;
      break;
    }
    case 'laugh': {
      const b = Math.abs(Math.sin(at * 12));
      pose.bodyY += b * 3.2 * k;
      pose.headTilt += Math.sin(at * 12) * 2 * k;
      pose.arms[0] = 40 + Math.sin(at * 12) * 3 * k;
      pose.arms[1] = -74 + Math.sin(at * 12) * 3 * k;
      res.expression.mouthSmile = 0.95; res.expression.eyeSmile = 0.9;
      res.expression.mouthOpen = 0.3 + b * 0.25 * k;
      break;
    }
    case 'cry': {
      const sh = Math.sin(at * 17);
      pose.bodyY += 4 + Math.abs(sh) * 1.4 * k;
      pose.headTilt += sh * 1.2 * k;
      pose.arms[0] += (66 - pose.arms[0]) * 0.85 * k; pose.arms[1] += (-122 - pose.arms[1]) * 0.85 * k;
      pose.arms[2] += (66 - pose.arms[2]) * 0.85 * k; pose.arms[3] += (-122 - pose.arms[3]) * 0.85 * k;
      res.expression.tear = 0.95; res.expression.mouthSmile = -0.65; res.expression.browAngle = 0.8;
      res.expression.eyeOpen = 0.55;
      break;
    }
    case 'point': {
      const lift = easeInOut(at / 0.3);
      pose.arms[2] += (96 - pose.arms[2]) * lift * k;
      pose.arms[3] += (98 - pose.arms[3]) * lift * k;
      pose.lean -= 3 * lift * k;
      pose.headTilt -= 2 * lift * k;
      res.expression.mouthSmile = 0.35;
      break;
    }
    case 'celebrate': {
      const b = Math.abs(Math.sin(at * 5.2));
      pose.arms[0] = 136 + Math.sin(at * 5.2) * 16 * k;
      pose.arms[1] = 170 + Math.sin(at * 5.2 + 0.4) * 14 * k;
      pose.arms[2] = 136 - Math.sin(at * 5.2) * 16 * k;
      pose.arms[3] = 170 - Math.sin(at * 5.2 + 0.4) * 14 * k;
      res.bounce = b * 0.45 * k;
      pose.bodyY -= b * 5 * k;
      pose.headTilt += Math.sin(at * 2.6) * 3 * k;
      res.expression.mouthSmile = 0.95; res.expression.eyeSmile = 0.85;
      break;
    }
    case 'react': {
      const p = clamp01(at / def.duration);
      const recoil = Math.sin(pi * clamp01(p * 1.15));
      pose.bodyY -= recoil * 4 * k;
      pose.arms[0] += recoil * 42 * k; pose.arms[1] += recoil * 74 * k;
      pose.arms[2] += recoil * 42 * k; pose.arms[3] += recoil * 74 * k;
      pose.headTilt += recoil * 3 * k;
      res.expression.browUp = 0.9; res.expression.mouthOpen = 0.55; res.expression.eyeOpen = 1.1;
      break;
    }
    default: break;
  }
  // Collapse arm angles to sane rig values after offsets.
  pose.arms = pose.arms.map((a) => clampNum(a, -130, 220)) as any;
  return res;
}

export function lerpPose(a: Pose2D, b: Pose2D, k: number): Pose2D {
  const t = clamp01(k);
  const l = (x: number, y: number) => x + (y - x) * t;
  return {
    arms: [l(a.arms[0], b.arms[0]), l(a.arms[1], b.arms[1]), l(a.arms[2], b.arms[2]), l(a.arms[3], b.arms[3])],
    lean: l(a.lean, b.lean),
    bodyY: l(a.bodyY, b.bodyY),
    headTilt: l(a.headTilt, b.headTilt),
    legs: t < 0.5 ? a.legs : b.legs,
    prop: b.prop || a.prop,
  };
}

export function combineExpression(base: ExpressionParams, overlay: Partial<ExpressionParams>, amount: number): ExpressionParams {
  const out = { ...base };
  const k = clamp01(amount);
  for (const key of Object.keys(overlay) as (keyof ExpressionParams)[]) {
    const v = overlay[key];
    if (typeof v !== 'number') continue;
    out[key] = out[key] + (v - out[key]) * k;
  }
  return out;
}

export function mirrorPose(p: Pose2D): Pose2D {
  return {
    arms: [p.arms[2], p.arms[3], p.arms[0], p.arms[1]],
    lean: -p.lean, bodyY: p.bodyY, headTilt: -p.headTilt, legs: p.legs, prop: p.prop,
  };
}

// ---------- Motion clip sampling ----------

function mirrorHand(h: HandsState['left']): HandsState['left'] {
  if (!h) return null;
  return { ...h, x: -h.x, rotation: -h.rotation, landmarks: h.landmarks };
}

function mirrorBody(b: BodyState | null): BodyState | null {
  if (!b) return null;
  return {
    ...b, centerX: -b.centerX, lean: -b.lean, bodyYaw: -b.bodyYaw, shoulderTilt: -b.shoulderTilt,
    armL: { ...b.armR, spread: -b.armR.spread }, armR: { ...b.armL, spread: -b.armL.spread },
    legL: { ...b.legR }, legR: { ...b.legL },
    points: b.points.map((p) => ({ ...p, x: 1 - p.x })),
  };
}

export function mirrorTrackingFrame(frame: TrackingFrame): TrackingFrame {
  return {
    ts: frame.ts,
    face: frame.face ? { ...frame.face, yaw: -frame.face.yaw, roll: -frame.face.roll, x: -frame.face.x, gazeX: -frame.face.gazeX } : null,
    hands: { left: mirrorHand(frame.hands.right), right: mirrorHand(frame.hands.left) },
    body: mirrorBody(frame.body),
  };
}

export function clipDuration(clip: MotionClip): number {
  const start = clip.trimStart ?? 0;
  const end = clip.trimEnd ?? clip.duration;
  return Math.max(0.1, end - start);
}

export function sampleMotionClip(clip: MotionClip, elapsedSec: number, speed = 1, mirror = false): { frame: TrackingFrame; finished: boolean; localTime: number } {
  const start = clampNum(clip.trimStart ?? 0, 0, Math.max(0, clip.duration - 0.05));
  const end = clampNum(clip.trimEnd ?? clip.duration, start + 0.05, clip.duration);
  const span = Math.max(0.05, end - start);
  const t = Math.max(0, elapsedSec * clampNum(speed, 0.1, 4));
  let local: number;
  let finished = false;
  if (clip.loop) {
    local = start + (t % span);
  } else {
    local = Math.min(end, start + t);
    finished = t >= span;
  }
  const frames = clip.frames;
  if (!frames.length) {
    const empty: TrackingFrame = { face: null, hands: { left: null, right: null }, body: null, ts: Date.now() };
    return { frame: empty, finished, localTime: local };
  }
  let idx = 0;
  for (let i = 0; i < frames.length; i++) {
    if (frames[i].t <= local) idx = i; else break;
  }
  const f = frames[idx];
  const base: TrackingFrame = {
    face: f.face ? { ...f.face, detected: true } : null,
    hands: { left: f.hands.left ? { ...f.hands.left } : null, right: f.hands.right ? { ...f.hands.right } : null },
    body: f.body ? { ...f.body, detected: true, points: f.body.points.map((p) => ({ ...p })) } : null,
    ts: Date.now(),
  };
  return { frame: mirror ? mirrorTrackingFrame(base) : base, finished, localTime: local };
}

export function makeMotionFrame(t: number, frame: TrackingFrame, meta?: { expression?: string; pose?: string }): MotionFrame {
  return {
    t: Math.round(t * 100) / 100,
    face: frame.face ? { ...frame.face } : null,
    hands: {
      left: frame.hands.left ? { ...frame.hands.left, landmarks: frame.hands.left.landmarks.map((p) => [...p]) } : null,
      right: frame.hands.right ? { ...frame.hands.right, landmarks: frame.hands.right.landmarks.map((p) => [...p]) } : null,
    },
    body: frame.body ? { ...frame.body, points: frame.body.points.map((p) => ({ ...p })) } : null,
    expression: meta?.expression,
    pose: meta?.pose,
  };
}

export function defaultPose2D(): Pose2D {
  return { arms: [12, 8, 12, 8], lean: 0, bodyY: 0, headTilt: 0, prop: 'none' };
}

export const NEUTRAL_EXPRESSION = NEUTRAL_PARAMS;
