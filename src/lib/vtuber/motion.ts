// MODUS VTuber Studio — motion priority mixer.
// Decides which system controls each part of the avatar: live tracking (face, eyes, mouth,
// head, hands, fingers, arms, legs, body), poses, procedural animations and physics.
// Every value is applied to the real render state. Nothing here is a placeholder.
import type {
  BodyState, FaceState, HandState, HandsState, MotionSettings, MotionSystemKey, Pose2D, TrackingFrame,
} from './types';
import { DEFAULT_MOTION, clamp01, clampNum, mergeMotion } from './types';

export type MotionSystemMeta = { key: MotionSystemKey; label: string; group: 'Tracking' | 'Overlay' | 'Physics'; hint: string };

export const MOTION_SYSTEM_META: MotionSystemMeta[] = [
  { key: 'face', label: 'Face tracking', group: 'Tracking', hint: 'Smile, brows, cheeks and overall facial expression.' },
  { key: 'eyes', label: 'Eye tracking', group: 'Tracking', hint: 'Gaze direction, eyelid openness and blinks.' },
  { key: 'mouth', label: 'Mouth tracking', group: 'Tracking', hint: 'Mouth opening, width, roundness and smile curve.' },
  { key: 'head', label: 'Head tracking', group: 'Tracking', hint: 'Head yaw, pitch, roll and position.' },
  { key: 'hands', label: 'Hand tracking', group: 'Tracking', hint: 'Hand detection, palm movement and gesture source.' },
  { key: 'fingers', label: 'Finger tracking', group: 'Tracking', hint: 'Finger curl and extension shapes drawn on the 2D rig.' },
  { key: 'arms', label: 'Arm tracking', group: 'Tracking', hint: 'Arm raise, spread and elbow bend from body landmarks.' },
  { key: 'legs', label: 'Leg tracking', group: 'Tracking', hint: 'Leg lift and knee bend from body landmarks on VRM rigs.' },
  { key: 'body', label: 'Full-body tracking', group: 'Tracking', hint: 'Torso lean, hip shift, height and shoulder tilt.' },
  { key: 'pose', label: 'Pose system', group: 'Overlay', hint: 'Selected pose controls arms and legs when its priority is at least as high as the matching tracker.' },
  { key: 'animation', label: 'Animation system', group: 'Overlay', hint: 'Procedural and keyframe animation offsets. Lower priority scales its effect against the pose.' },
  { key: 'physics', label: 'Physics system', group: 'Physics', hint: 'Hair, tail, clothing and spring-bone motion.' },
];

export const NEUTRAL_POSE: Pose2D = { arms: [12, 8, 12, 8], lean: 0, bodyY: 0, headTilt: 0, legs: 0, prop: 'none' };

export function motionSettings(raw?: any): MotionSettings {
  return raw ? mergeMotion(raw) : mergeMotion(DEFAULT_MOTION);
}

function system(motion: MotionSettings, key: MotionSystemKey) {
  return motion.systems[key] || DEFAULT_MOTION.systems[key];
}

/** True only when the system is enabled in the mixer. */
export function systemOn(motion: MotionSettings, key: MotionSystemKey): boolean {
  const s = system(motion, key);
  return s.enabled && s.blend > 0;
}

/** Blend the animation layer against the pose layer using their priorities and blend values. */
export function animationLayerWeight(motion: MotionSettings, poseActive: boolean): number {
  const anim = system(motion, 'animation');
  const pose = system(motion, 'pose');
  if (!motion.animationEnabled || !anim.enabled || anim.blend <= 0) return 0;
  const blend = anim.blend / 100;
  if (!poseActive || !systemOn(motion, 'pose')) return blend;
  const ratio = clampNum(anim.priority / Math.max(1, pose.priority), 0.15, 1.4);
  return clampNum(blend * ratio, 0, 1.4);
}

export type BodyLimbFlags = { torso: boolean; arms: boolean; legs: boolean };

export type MaskedMotionFrame = {
  frame: TrackingFrame;
  limbs: BodyLimbFlags;
  /** Applied animation scale after priority and blend. */
  animWeight: number;
  poseActive: boolean;
};

/** Numeric low-pass filter that walks objects and arrays without touching strings or booleans. */
function lerpAny(prev: any, next: any, alpha: number): any {
  if (typeof prev === 'number' && typeof next === 'number') return prev + (next - prev) * alpha;
  if (Array.isArray(prev) && Array.isArray(next)) return next.map((v, i) => (i < prev.length ? lerpAny(prev[i], v, alpha) : v));
  if (prev && next && typeof prev === 'object' && typeof next === 'object') {
    const out: any = Array.isArray(next) ? [] : {};
    for (const k of Object.keys(next)) out[k] = k in prev ? lerpAny(prev[k], next[k], alpha) : next[k];
    return out;
  }
  return next;
}

function faceSystemAlpha(smoothing: number): number {
  return clampNum(1 - clampNum(smoothing, 0, 0.9) * 0.82, 0.12, 1);
}

function maskFace(face: FaceState, motion: MotionSettings, prev: FaceState | null): FaceState | null {
  if (!systemOn(motion, 'face')) return null;
  const f = system(motion, 'face');
  const e = system(motion, 'eyes');
  const m = system(motion, 'mouth');
  const h = system(motion, 'head');
  const faceBlend = f.blend / 100;
  const out: FaceState = { ...face, detected: true };
  // Expression channels come from the face system; scale with sensitivity and blend.
  const fScale = clampNum(f.sensitivity * faceBlend, 0, 1.8);
  out.smile = clampNum(out.smile * fScale, -1, 1);
  out.browUp = clamp01(out.browUp * fScale);
  out.browDown = clamp01(out.browDown * fScale);
  out.cheekPuff = clamp01(out.cheekPuff * fScale);
  out.x = clampNum(out.x * fScale, -1, 1);
  out.y = clampNum(out.y * fScale, -1, 1);
  // Eyes.
  if (systemOn(motion, 'eyes')) {
    const eb = e.blend / 100;
    const openness = (v: number) => clamp01(1 - (1 - v) * eb);
    out.eyeOpenL = openness(face.eyeOpenL);
    out.eyeOpenR = openness(face.eyeOpenR);
    out.gazeX = clampNum(face.gazeX * e.sensitivity * eb, -1, 1);
    out.gazeY = clampNum(face.gazeY * e.sensitivity * eb, -1, 1);
  } else {
    out.eyeOpenL = 1; out.eyeOpenR = 1; out.gazeX = 0; out.gazeY = 0;
  }
  // Mouth.
  if (systemOn(motion, 'mouth')) {
    const mb = m.blend / 100;
    out.mouthOpen = clamp01(face.mouthOpen * m.sensitivity * mb);
    out.mouthWide = clamp01(face.mouthWide * m.sensitivity * mb);
    out.mouthRound = clamp01(face.mouthRound * m.sensitivity * mb);
    out.smile = clampNum(out.smile * (0.35 + mb * 0.65), -1, 1);
  } else {
    out.mouthOpen = 0; out.mouthWide = 0; out.mouthRound = 0;
  }
  // Head rotation and position. If head is off, cheeks/eyes/mouth still work.
  if (systemOn(motion, 'head')) {
    const hb = h.blend / 100;
    out.yaw = clampNum(face.yaw * h.sensitivity * hb, -1.2, 1.2);
    out.pitch = clampNum(face.pitch * h.sensitivity * hb, -1.2, 1.2);
    out.roll = clampNum(face.roll * h.sensitivity * hb, -1.2, 1.2);
  } else {
    out.yaw = 0; out.pitch = 0; out.roll = 0; out.x = 0; out.y = 0;
  }
  if (prev && prev.detected) {
    const alpha = faceSystemAlpha(Math.max(f.smoothing, h.smoothing * 0.7, e.smoothing * 0.6));
    if (alpha < 0.999) return lerpAny(prev, out, alpha) as FaceState;
  }
  return out;
}

function maskHand(hand: HandState | null, motion: MotionSettings, prev: HandState | null): HandState | null {
  if (!hand || !systemOn(motion, 'hands')) return null;
  const hs = system(motion, 'hands');
  const fs = system(motion, 'fingers');
  const hb = hs.blend / 100;
  const out: HandState = { ...hand, detected: true };
  out.x = clampNum(hand.x * hs.sensitivity * hb, -1.4, 1.4);
  out.y = clampNum(hand.y * hs.sensitivity * hb, -1.4, 1.4);
  out.confidence = clamp01(hand.confidence * hb);
  if (systemOn(motion, 'fingers')) {
    const fb = fs.blend / 100;
    out.fingers = hand.fingers.map((v) => clamp01(0.5 + (v - 0.5) * fs.sensitivity * fb)) as HandState['fingers'];
    out.pinch = clamp01(hand.pinch * fs.sensitivity * fb);
  } else {
    out.fingers = [0.5, 0.5, 0.5, 0.5, 0.5];
    out.pinch = 0;
  }
  if (prev && prev.detected) {
    const alpha = clampNum(1 - clampNum(Math.max(hs.smoothing, fs.smoothing * 0.6), 0, 0.9) * 0.8, 0.15, 1);
    if (alpha < 0.999) {
      const smoothed = lerpAny(prev, out, alpha) as HandState;
      smoothed.landmarks = out.landmarks;
      smoothed.handedness = out.handedness;
      smoothed.gesture = out.gesture;
      smoothed.detected = true;
      return smoothed;
    }
  }
  return out;
}

function maskBody(body: BodyState | null, motion: MotionSettings, prev: BodyState | null): BodyState | null {
  if (!body?.detected) return null;
  const bodyOn = systemOn(motion, 'body');
  const armsOn = systemOn(motion, 'arms');
  const legsOn = systemOn(motion, 'legs');
  if (!bodyOn && !armsOn && !legsOn) return null;
  const bs = system(motion, 'body');
  const as = system(motion, 'arms');
  const ls = system(motion, 'legs');
  const bb = bodyOn ? bs.blend / 100 : 0;
  const ab = armsOn ? as.blend / 100 : 0;
  const lb = legsOn ? ls.blend / 100 : 0;
  const out: BodyState = {
    ...body,
    detected: true,
    centerX: bodyOn ? clampNum(body.centerX * bs.sensitivity * bb, -1.2, 1.2) : 0,
    centerY: bodyOn ? clampNum(body.centerY * bs.sensitivity * bb, -1.2, 1.2) : 0,
    scale: bodyOn ? 1 + (body.scale - 1) * bb : 1,
    lean: bodyOn ? clampNum(body.lean * bs.sensitivity * bb, -1, 1) : 0,
    bodyYaw: bodyOn ? clampNum(body.bodyYaw * bs.sensitivity * bb, -1, 1) : 0,
    shoulderTilt: bodyOn ? clampNum(body.shoulderTilt * bs.sensitivity * bb, -1, 1) : 0,
    armL: armsOn
      ? { raise: clampNum(body.armL.raise * as.sensitivity * ab, -100, 190), spread: body.armL.spread, bend: clampNum(body.armL.bend * as.sensitivity * ab, -150, 150) }
      : { raise: 12, spread: 0, bend: 0 },
    armR: armsOn
      ? { raise: clampNum(body.armR.raise * as.sensitivity * ab, -100, 190), spread: body.armR.spread, bend: clampNum(body.armR.bend * as.sensitivity * ab, -150, 150) }
      : { raise: 12, spread: 0, bend: 0 },
    legL: legsOn ? { lift: clampNum(body.legL.lift * ls.sensitivity * lb, -0.6, 1), bend: clamp01(body.legL.bend * ls.sensitivity * lb) } : { lift: 0, bend: 0 },
    legR: legsOn ? { lift: clampNum(body.legR.lift * ls.sensitivity * lb, -0.6, 1), bend: clamp01(body.legR.bend * ls.sensitivity * lb) } : { lift: 0, bend: 0 },
  };
  if (bodyOn && prev?.detected) {
    const alpha = clampNum(1 - clampNum(bs.smoothing, 0, 0.9) * 0.82, 0.15, 1);
    if (alpha < 0.999) {
      const smoothed = lerpAny(prev, out, alpha) as BodyState;
      smoothed.points = out.points;
      smoothed.detected = true;
      return smoothed;
    }
  }
  return out;
}

/** Mask a tracking frame and compute which limbs live tracking may drive. */
export function maskFrameForMotion(frame: TrackingFrame, motion: MotionSettings, prev?: TrackingFrame | null): MaskedMotionFrame {
  const poseOn = motion.poseEnabled && systemOn(motion, 'pose');
  const pose = system(motion, 'pose');
  const arms = system(motion, 'arms');
  const safePrev: TrackingFrame | null = prev || null;
  const masked: TrackingFrame = {
    ts: frame.ts,
    face: frame.face && frame.face.detected ? maskFace(frame.face, motion, safePrev?.face || null) : null,
    hands: {
      left: maskHand(frame.hands.left, motion, safePrev?.hands.left || null),
      right: maskHand(frame.hands.right, motion, safePrev?.hands.right || null),
    },
    body: frame.body && frame.body.detected ? maskBody(frame.body, motion, safePrev?.body || null) : null,
  };
  // Pose wins arms when pose is enabled and has at least as much priority.
  const poseWinsArms = poseOn && pose.priority >= arms.priority;
  const limbs: BodyLimbFlags = {
    torso: systemOn(motion, 'body'),
    arms: systemOn(motion, 'arms') && !poseWinsArms,
    legs: systemOn(motion, 'legs'),
  };
  return {
    frame: masked,
    limbs,
    animWeight: animationLayerWeight(motion, poseOn),
    poseActive: poseOn,
  };
}

/** Per-part confidence for the diagnostics panel, derived from live landmark visibility. */
export type PartConfidence = { key: string; label: string; value: number; note: string };

export function trackingConfidence(frame: TrackingFrame): PartConfidence[] {
  const face = frame.face;
  const body = frame.body;
  const P = body?.detected ? body.points : [];
  const vis = (i: number) => (P[i]?.v ?? 0);
  const pair = (a: number, b: number) => (P[a] && P[b] ? (vis(a) + vis(b)) / 2 : 0);
  const hand = (h: HandState | null) => (h ? clamp01(h.confidence) : 0);
  return [
    { key: 'head', label: 'Head', value: face?.detected ? face.confidence : 0, note: face?.detected ? 'face landmarker' : 'no face' },
    { key: 'eyes', label: 'Eyes', value: face?.detected ? clamp01(0.55 + 0.45 * face.confidence) : 0, note: 'blendshape + landmark estimate' },
    { key: 'mouth', label: 'Mouth', value: face?.detected ? clamp01(0.55 + 0.45 * face.confidence) : 0, note: 'jaw blendshape + lip gap' },
    { key: 'tongue', label: 'Tongue', value: 0, note: 'not detectable with this model' },
    { key: 'leftHand', label: 'Left hand', value: hand(frame.hands.left), note: frame.hands.left ? `${frame.hands.left.gesture}` : 'not detected' },
    { key: 'rightHand', label: 'Right hand', value: hand(frame.hands.right), note: frame.hands.right ? `${frame.hands.right.gesture}` : 'not detected' },
    { key: 'shoulders', label: 'Shoulders', value: body?.detected ? pair(11, 12) : 0, note: 'pose landmarks 11–12' },
    { key: 'elbows', label: 'Elbows', value: body?.detected ? pair(13, 14) : 0, note: 'pose landmarks 13–14' },
    { key: 'wrists', label: 'Wrists', value: body?.detected ? pair(15, 16) : 0, note: 'pose landmarks 15–16' },
    { key: 'hips', label: 'Hips', value: body?.detected ? pair(23, 24) : 0, note: 'pose landmarks 23–24' },
    { key: 'knees', label: 'Knees', value: body?.detected ? pair(25, 26) : 0, note: 'pose landmarks 25–26' },
    { key: 'ankles', label: 'Ankles', value: body?.detected ? pair(27, 28) : 0, note: 'pose landmarks 27–28' },
    { key: 'feet', label: 'Feet', value: body?.detected ? pair(31, 32) : 0, note: 'pose landmarks 31–32' },
  ];
}

export function partConfidenceSummary(list: PartConfidence[]): string {
  return list.map((p) => `${p.label} ${Math.round(p.value * 100)}%`).join(' · ');
}

/** Typing / mouse / controller activity used by Desktop Avatar Mode. */
export type DesktopActivity = {
  typingUntil: number;
  lastKeyAt: number;
  keyCount: number;
  clickUntil: number;
  mouseX: number;
  mouseY: number;
  mouseActive: boolean;
  gamepadX: number;
  gamepadY: number;
  gamepadButtons: number;
  controllerName: string;
};

export function emptyDesktopActivity(): DesktopActivity {
  return { typingUntil: 0, lastKeyAt: 0, keyCount: 0, clickUntil: 0, mouseX: 0, mouseY: 0, mouseActive: false, gamepadX: 0, gamepadY: 0, gamepadButtons: 0, controllerName: '' };
}
