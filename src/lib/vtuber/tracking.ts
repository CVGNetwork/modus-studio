// MODUS VTuber Studio — local MediaPipe tracking (face, both hands, full body).
// All models and WebAssembly run from this MODUS server. No camera frame leaves the computer.
import type {
  BodyState, FaceState, GestureAction, GestureBinding, HandState, HandsState, TrackingFrame, TrackingSettings,
} from './types';
import { clampNum, clamp01 } from './types';

// MediaPipe Tasks Vision sends anonymous usage logs to odml.pa.googleapis.com when it runs.
// MODUS VTuber Studio blocks that endpoint so tracking stays local: no camera frames, landmarks
// or tracking data leave this computer. The local tracker does not need the endpoint.
if (typeof window !== 'undefined' && !(window as any).__modusVtuberLocalOnly) {
  (window as any).__modusVtuberLocalOnly = true;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    let url = '';
    try { url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url; } catch { url = ''; }
    if (/odml\.pa\.googleapis\.com/i.test(url)) {
      return Promise.reject(new Error('External MediaPipe usage logging is blocked in local-only mode.'));
    }
    return nativeFetch(input, init);
  }) as typeof window.fetch;
}

export const MODELS = {
  face: '/vtuber/models/face_landmarker.task',
  hands: '/vtuber/models/hand_landmarker.task',
  pose: '/vtuber/models/pose_landmarker.task',
  wasm: '/mediapipe/wasm',
};

type TaskKey = 'face' | 'hands' | 'pose';
type Cache = {
  face?: any; hands?: any; pose?: any;
  delegates: Partial<Record<TaskKey, 'GPU' | 'CPU'>>;
  lastTs: Partial<Record<TaskKey, number>>;
};
const cache: Cache = { delegates: {}, lastTs: {} };
const pending = new Map<TaskKey, Promise<any>>();
let filesetPromise: Promise<any> | null = null;
let tasksPromise: Promise<any> | null = null;

export function trackerLoaded(): Record<TaskKey, boolean> {
  return { face: Boolean(cache.face), hands: Boolean(cache.hands), pose: Boolean(cache.pose) };
}

export function trackerDelegates(): Partial<Record<TaskKey, 'GPU' | 'CPU'>> {
  return { ...cache.delegates };
}

async function loadTasks() {
  if (!tasksPromise) tasksPromise = import('@mediapipe/tasks-vision');
  return await tasksPromise;
}

async function loadFileset() {
  if (!filesetPromise) {
    filesetPromise = (async () => {
      const tasks = await loadTasks();
      return await tasks.FilesetResolver.forVisionTasks(MODELS.wasm);
    })();
  }
  return await filesetPromise;
}

async function createTask(key: TaskKey, delegate: 'GPU' | 'CPU'): Promise<any> {
  const tasks = await loadTasks();
  const fileset = await loadFileset();
  const modelAssetPath = key === 'face' ? MODELS.face : key === 'hands' ? MODELS.hands : MODELS.pose;
  if (key === 'face') {
    return await tasks.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: false,
    });
  }
  if (key === 'hands') {
    return await tasks.HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  }
  return await tasks.PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath, delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
    outputSegmentationMasks: false,
  });
}

async function ensureTask(key: TaskKey, wanted: 'GPU' | 'CPU'): Promise<any> {
  const current = cache[key];
  if (current && cache.delegates[key] === wanted) return current;
  // A landmarker running mode and delegate is fixed at creation, so recreate on delegate change.
  const flight = pending.get(key);
  if (flight) {
    await flight;
    if (cache[key] && cache.delegates[key] === wanted) return cache[key];
  }
  const p = (async () => {
    try {
      if (cache[key]) { try { cache[key].close(); } catch { /* ignore */ } }
      cache[key] = undefined;
      try {
        const made = await createTask(key, wanted);
        cache[key] = made;
        cache.delegates[key] = wanted;
        cache.lastTs[key] = 0;
        return made;
      } catch (err) {
        if (wanted === 'GPU') {
          const made = await createTask(key, 'CPU');
          cache[key] = made;
          cache.delegates[key] = 'CPU';
          cache.lastTs[key] = 0;
          return made;
        }
        throw err;
      }
    } finally {
      pending.delete(key);
    }
  })();
  pending.set(key, p);
  return await p;
}

export async function loadTrackerTasks(modes: TaskKey[], delegate: 'GPU' | 'CPU'): Promise<{ loaded: TaskKey[]; delegates: Partial<Record<TaskKey, 'GPU' | 'CPU'>> }> {
  const loaded: TaskKey[] = [];
  for (const m of modes) {
    await ensureTask(m, delegate);
    loaded.push(m);
  }
  return { loaded, delegates: trackerDelegates() };
}

function nextTs(key: TaskKey, tsMs: number): number {
  const last = cache.lastTs[key] || 0;
  const next = Math.max(Math.round(tsMs), last + 1);
  cache.lastTs[key] = next;
  return next;
}

export function closeTrackerTasks() {
  for (const key of ['face', 'hands', 'pose'] as TaskKey[]) {
    try { cache[key]?.close?.(); } catch { /* ignore */ }
    cache[key] = undefined;
  }
  cache.delegates = {};
  cache.lastTs = {};
}

// ---------- Landmark math ----------

type Vec = { x: number; y: number; z: number };
function dist2(a: Vec, b: Vec): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
function dist3(a: Vec, b: Vec): number {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z - b.z) * 0.6);
}
function angleAt(a: Vec, b: Vec, c: Vec): number {
  const v1 = { x: a.x - b.x, y: a.y - b.y, z: (a.z - b.z) * 0.5 };
  const v2 = { x: c.x - b.x, y: c.y - b.y, z: (c.z - b.z) * 0.5 };
  const d = v1.x * v2.x + v1.y * v2.y + v1.z * v2.z;
  const n1 = Math.hypot(v1.x, v1.y, v1.z) || 1e-6;
  const n2 = Math.hypot(v2.x, v2.y, v2.z) || 1e-6;
  return Math.acos(clampNum(d / (n1 * n2), -1, 1)) * (180 / Math.PI);
}

function normalizeLm(lm: any): Vec {
  return { x: Number(lm?.x) || 0, y: Number(lm?.y) || 0, z: Number(lm?.z) || 0 };
}

function blendMap(result: any): Record<string, number> {
  const out: Record<string, number> = {};
  const cats = result?.faceBlendshapes?.[0]?.categories || [];
  for (const c of cats) {
    const name = String(c?.categoryName || c?.displayName || '');
    if (!name) continue;
    out[name] = clamp01(Number(c?.score) || 0);
  }
  return out;
}

export function processFaceResult(result: any): FaceState | null {
  const raw = result?.faceLandmarks?.[0];
  if (!Array.isArray(raw) || raw.length < 100) return null;
  const lm = raw.map(normalizeLm);
  const nose = lm[1], cheekL = lm[234], cheekR = lm[454], forehead = lm[10], chin = lm[152];
  const eyeLOuter = lm[33], eyeLInner = lm[133], eyeROuter = lm[263], eyeRInner = lm[362];
  const eyeLUp = lm[159], eyeLDown = lm[145], eyeRUp = lm[386], eyeRDown = lm[374];
  const bs = blendMap(result);
  const b = (name: string, fallback = 0) => (name in bs ? bs[name] : fallback);

  const faceW = Math.max(0.04, Math.hypot(cheekR.x - cheekL.x, cheekR.y - cheekL.y));
  const faceH = Math.max(0.05, Math.hypot(chin.x - forehead.x, chin.y - forehead.y));
  const midCheekX = (cheekL.x + cheekR.x) / 2;
  const midCheekY = (cheekL.y + cheekR.y) / 2;

  // Landmark geometry for head rotation: stable under normal lighting.
  const yaw = clampNum(((nose.x - midCheekX) / faceW) * 2.9, -1.2, 1.2);
  const eyeMidY = (eyeLUp.y + eyeRUp.y + eyeLDown.y + eyeRDown.y) / 4;
  const tNose = (nose.y - eyeMidY) / Math.max(0.03, chin.y - eyeMidY);
  const pitch = clampNum((0.47 - tNose) * 2.8, -1.2, 1.2);
  const eyeDy = (eyeRUp.y + eyeRDown.y) / 2 - (eyeLUp.y + eyeLDown.y) / 2;
  const eyeDx = Math.max(0.03, Math.abs((eyeROuter.x + eyeRInner.x) / 2 - (eyeLOuter.x + eyeLInner.x) / 2));
  const roll = clampNum(Math.atan2(eyeDy, eyeDx) * 1.25, -1.2, 1.2);
  const x = clampNum((nose.x - 0.5) * 2, -1, 1);
  const y = clampNum((0.5 - nose.y) * 2, -1, 1);

  // Eye openness from blendshapes with a landmark fallback.
  const earL = dist2(eyeLUp, eyeLDown) / Math.max(0.01, dist2(eyeLOuter, eyeLInner));
  const earR = dist2(eyeRUp, eyeRDown) / Math.max(0.01, dist2(eyeROuter, eyeRInner));
  const geoL = clamp01((earL - 0.06) / 0.2);
  const geoR = clamp01((earR - 0.06) / 0.2);
  const hasBlink = 'eyeBlinkLeft' in bs || 'eyeBlinkRight' in bs;
  const eyeOpenL = hasBlink ? clamp01(1 - b('eyeBlinkLeft')) : geoL;
  const eyeOpenR = hasBlink ? clamp01(1 - b('eyeBlinkRight')) : geoR;

  // Mouth from blendshapes and lip distance.
  const lipGap = dist2(lm[13], lm[14]) / faceH;
  const jaw = b('jawOpen', clamp01((lipGap - 0.015) / 0.22));
  const mouthOpen = clamp01(jaw * 1.15);
  const smileL = b('mouthSmileLeft'), smileR = b('mouthSmileRight');
  const frownL = b('mouthFrownLeft'), frownR = b('mouthFrownRight');
  const smile = clampNum((smileL + smileR) / 2 - (frownL + frownR) / 2 * 0.8, -1, 1);
  const mouthWide = clamp01((b('mouthStretchLeft') + b('mouthStretchRight')) / 2 + Math.max(0, smile) * 0.6);
  const mouthRound = clamp01((b('mouthPucker') + b('mouthFunnel')) / 2);
  const browUp = clamp01(b('browInnerUp') * 0.55 + (b('browOuterUpLeft') + b('browOuterUpRight')) / 2 * 0.6);
  const browDown = clamp01((b('browDownLeft') + b('browDownRight')) / 2);
  const cheekPuff = clamp01(b('cheekPuff'));
  const lookOutL = b('eyeLookOutLeft'), lookInL = b('eyeLookInLeft'), lookOutR = b('eyeLookOutRight'), lookInR = b('eyeLookInRight');
  const gazeX = clampNum((lookOutL + lookInR - lookInL - lookOutR) / 1.6, -1, 1);
  const gazeY = clampNum((b('eyeLookUpLeft') + b('eyeLookUpRight') - b('eyeLookDownLeft') - b('eyeLookDownRight')) / 1.6, -1, 1);

  return {
    detected: true,
    yaw, pitch, roll, x, y,
    eyeOpenL, eyeOpenR,
    smile, mouthOpen, mouthWide, mouthRound,
    browUp, browDown, cheekPuff,
    gazeX, gazeY,
    confidence: 0.99,
  };
}

// ---------- Hands ----------

const HAND_FINGERS: number[][] = [
  [1, 2, 3, 4], // thumb
  [5, 6, 7, 8], // index
  [9, 10, 11, 12], // middle
  [13, 14, 15, 16], // ring
  [17, 18, 19, 20], // little
];

type HandHistory = { samples: { t: number; x: number; y: number }[] };
const handHistory: Record<'Left' | 'Right', HandHistory> = { Left: { samples: [] }, Right: { samples: [] } };

function mirrorX(x: number, mirror: boolean): number {
  return mirror ? 1 - x : x;
}

function fingerExtension(lm: Vec[], fingerIndex: number): number {
  const wrist = lm[0];
  if (fingerIndex === 0) {
    const cmc = lm[1], mcp = lm[2], ip = lm[3], tip = lm[4];
    const chain = dist3(cmc, mcp) + dist3(mcp, ip) + dist3(ip, tip);
    const direct = dist3(cmc, tip);
    return clamp01((direct / Math.max(1e-5, chain) - 0.62) / 0.36);
  }
  const [mcpI, pipI, dipI, tipI] = HAND_FINGERS[fingerIndex];
  const mcp = lm[mcpI], pip = lm[pipI], dip = lm[dipI], tip = lm[tipI];
  const chain = dist3(wrist, mcp) + dist3(mcp, pip) + dist3(pip, dip) + dist3(dip, tip);
  const direct = dist3(wrist, tip);
  const straight = clamp01((direct / Math.max(1e-5, chain) - 0.7) / 0.24);
  const angle = angleAt(mcp, pip, dip);
  const straightAngle = clamp01((angle - 105) / 70);
  return clamp01(straight * 0.55 + straightAngle * 0.45);
}

function detectHandGesture(lm: Vec[], ext: number[], pinch: number, rotation: number, size: number, history: HandHistory, t: number): { gesture: string; confidence: number } {
  const e = ext.map((v) => v > 0.55);
  const count = e.slice(1).filter(Boolean).length;
  const thumb = ext[0] > 0.52;
  const indexTip = lm[8], thumbTip = lm[4], middleTip = lm[12];
  const wrist = lm[0];
  const indexMcp = lm[5];

  // Wave uses palm movement history and an open hand.
  history.samples.push({ t, x: lm[9].x, y: lm[9].y });
  history.samples = history.samples.filter((s) => t - s.t <= 750);
  let wave = false;
  if (e[1] && e[2] && e[3] && e[4] && t - (history.samples[0]?.t || t) > 220) {
    let minX = 1, maxX = 0, turns = 0, lastDir = 0;
    for (let i = 1; i < history.samples.length; i++) {
      const dx = history.samples[i].x - history.samples[i - 1].x;
      if (Math.abs(dx) < 0.002) continue;
      minX = Math.min(minX, history.samples[i].x); maxX = Math.max(maxX, history.samples[i].x);
      const dir = Math.sign(dx);
      if (lastDir && dir !== lastDir) turns++;
      lastDir = dir;
    }
    if (maxX - minX > 0.055 && turns >= 2) wave = true;
  }
  if (wave) return { gesture: 'wave', confidence: 0.82 };

  if (thumb && e[1] && e[2] && e[3] && e[4]) return { gesture: 'open_palm', confidence: ext[1] && ext[2] ? 0.93 : 0.8 };
  if (pinch > 0.72) {
    if (e[2] && e[3] && e[4]) return { gesture: 'ok', confidence: clamp01(pinch * 0.9 + 0.1) };
    if (!e[2] && !e[3] && !e[4] && !e[1]) return { gesture: 'finger_heart', confidence: clamp01(pinch) };
    if (!e[2] && !e[3] && !e[4]) return { gesture: 'pinch', confidence: clamp01(pinch) };
  }
  if (thumb && count === 0) {
    if (thumbTip.y < indexMcp.y - 0.02 && Math.abs(thumbTip.x - indexMcp.x) < 0.12) return { gesture: 'thumbs_up', confidence: 0.86 };
    if (thumbTip.y > wrist.y + 0.02) return { gesture: 'thumbs_down', confidence: 0.82 };
  }
  if (count === 1 && e[1]) return { gesture: 'pointing', confidence: clamp01(ext[1]) };
  if (count === 2 && e[1] && e[2] && !e[3] && !e[4]) {
    const spread = Math.abs(indexTip.x - middleTip.x);
    return { gesture: spread > 0.028 ? 'peace' : 'two_fingers', confidence: 0.88 };
  }
  if (count === 2 && e[1] && e[4] && !e[2] && !e[3]) return { gesture: 'rock', confidence: 0.84 };
  if (count === 3 && e[1] && e[2] && e[3] && !e[4]) return { gesture: 'three_fingers', confidence: 0.82 };
  if (count === 4) return { gesture: 'four_fingers', confidence: 0.84 };
  if (count === 0 && !thumb) return { gesture: 'fist', confidence: 0.88 };
  if (count === 0) return { gesture: 'fist', confidence: 0.74 };
  if (count <= 1) return { gesture: 'grab', confidence: 0.6 };
  return { gesture: 'unknown', confidence: 0.35 };
}

export function processHandsResult(result: any, mirror: boolean, nowMs: number): HandsState {
  const out: HandsState = { left: null, right: null };
  const all: any[] = result?.landmarks || [];
  const worlds: any[] = result?.worldLandmarks || [];
  const handed: any[] = result?.handedness || [];
  for (let i = 0; i < all.length && i < 2; i++) {
    const raw = all[i];
    if (!Array.isArray(raw) || raw.length < 21) continue;
    const lm = raw.map(normalizeLm);
    const wlm = (worlds[i] && worlds[i].length >= 21 ? worlds[i] : raw).map(normalizeLm);
    const cat = handed[i]?.[0];
    let side: 'Left' | 'Right' = cat?.categoryName === 'Left' ? 'Left' : 'Right';
    const score = clamp01(Number(cat?.score) || 0.85);
    // When an input is mirrored by software, MediaPipe's handedness labels flip. Our video feed is raw, so labels are used as-is.
    if (out[side === 'Left' ? 'left' : 'right']) {
      side = side === 'Left' ? 'Right' : 'Left';
      if (out[side === 'Left' ? 'left' : 'right']) continue;
    }
    const fingers: [number, number, number, number, number] = [0, 1, 2, 3, 4].map((f) => fingerExtension(wlm, f)) as any;
    const palm = lm[9];
    const wrist = lm[0];
    const thumbTip = lm[4], indexTip = lm[8];
    const pinchDist = dist2(thumbTip, indexTip);
    const handScale = Math.max(0.04, dist2(wrist, palm));
    const pinch = clamp01(1 - pinchDist / (handScale * 1.05));
    const mx = mirrorX(palm.x, mirror);
    // Rotation of the hand: wrist to middle knuckle, in image space (after mirror).
    const pdx = mirror ? -(palm.x - wrist.x) : (palm.x - wrist.x);
    const pdy = -(palm.y - wrist.y);
    const rotation = Math.atan2(pdx, pdy) * (180 / Math.PI);
    const hist = handHistory[side];
    const { gesture, confidence } = detectHandGesture(lm, fingers, pinch, rotation, handScale, hist, nowMs);
    const state: HandState = {
      detected: true,
      handedness: side,
      confidence: score,
      fingers,
      pinch,
      gesture,
      gestureConfidence: Math.round(confidence * 100) / 100,
      x: clampNum((mx - 0.5) * 2, -1.4, 1.4),
      y: clampNum((0.5 - palm.y) * 2, -1.4, 1.4),
      rotation: Math.round(rotation * 10) / 10,
      size: handScale,
      landmarks: raw.map((p: any) => [Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0]),
    };
    if (side === 'Left') out.left = state; else out.right = state;
  }
  return out;
}

// ---------- Body / pose ----------

export function processPoseResult(result: any, mirror: boolean): BodyState | null {
  const raw = result?.landmarks?.[0];
  if (!Array.isArray(raw) || raw.length < 29) return null;
  const ptsRaw: { x: number; y: number; z: number; v: number }[] = raw.map((p: any) => ({ x: Number(p.x) || 0, y: Number(p.y) || 0, z: Number(p.z) || 0, v: Number(p.visibility ?? 1) }));
  const worldRaw = result?.worldLandmarks?.[0];
  const W = worldRaw && worldRaw.length >= 29 ? worldRaw.map((p: any) => ({ x: Number(p.x) || 0, y: Number(p.y) || 0, z: Number(p.z) || 0 })) : ptsRaw;
  const P = ptsRaw.map((p) => ({ ...p, x: mirrorX(p.x, mirror) }));
  const Wp = (W as { x: number; y: number; z: number }[]).map((p) => ({ x: mirrorX(p.x, mirror), y: p.y, z: p.z }));
  const keyVis = [0, 11, 12, 13, 14, 15, 16, 23, 24].map((i) => ptsRaw[i]?.v ?? 0);
  const visibility = keyVis.reduce((a, b) => a + b, 0) / keyVis.length;
  if (visibility < 0.25) return null;

  const shL = P[11], shR = P[12], hipL = P[23], hipR = P[24];
  const shoulderMid = { x: (shL.x + shR.x) / 2, y: (shL.y + shR.y) / 2, z: (shL.z + shR.z) / 2 };
  const hipMid = { x: (hipL.x + hipR.x) / 2, y: (hipL.y + hipR.y) / 2, z: (hipL.z + hipR.z) / 2 };
  const torsoMid = { x: (shoulderMid.x + hipMid.x) / 2, y: (shoulderMid.y + hipMid.y) / 2, z: (shoulderMid.z + hipMid.z) / 2 };
  const shoulderW = Math.max(0.06, dist2(shL, shR));
  const hipW = Math.max(0.06, dist2(hipL, hipR));
  const bodyH = Math.max(0.1, dist2(shoulderMid, hipMid));
  const centerX = clampNum((torsoMid.x - 0.5) * 2.4, -1.2, 1.2);
  const centerY = clampNum((0.5 - torsoMid.y) * 2.4, -1.2, 1.2);
  const lean = clampNum((shoulderMid.x - hipMid.x) / (shoulderW * 1.2), -1, 1);
  const shoulderTilt = clampNum((shL.y - shR.y) / shoulderW, -1, 1);
  const noseX = P[0].x;
  const bodyYaw = clampNum(((noseX - shoulderMid.x) / shoulderW) * 2.2 + (hipW - shoulderW) * 2.2, -1, 1);
  const scale = clampNum(shoulderW / 0.25, 0.4, 2.2);

  const armFor = (side: 'L' | 'R') => {
    const si = side === 'L' ? 11 : 12;
    const ei = side === 'L' ? 13 : 14;
    const wi = side === 'L' ? 15 : 16;
    void Wp; void si; void ei; void wi;
    const sideSign = side === 'L' ? Math.sign(P[si].x - torsoMid.x) || 1 : Math.sign(P[si].x - torsoMid.x) || -1;
    const sd = P[si], ed = P[ei], wd = P[wi];
    const outwardE = (ed.x - sd.x) * sideSign;
    const downE = ed.y - sd.y;
    const outwardW = (wd.x - ed.x) * sideSign;
    const downW = wd.y - ed.y;
    const upper = Math.atan2(outwardE, downE) * (180 / Math.PI);
    const foreAbs = Math.atan2(outwardW, downW) * (180 / Math.PI);
    let bend = foreAbs - upper;
    while (bend > 180) bend -= 360;
    while (bend < -180) bend += 360;
    const spread = clampNum(((wd.x - sd.x) * sideSign) / shoulderW, -1.6, 1.6);
    return { raise: clampNum(upper, -100, 190), spread, bend: clampNum(bend, -150, 150) };
  };
  const legFor = (side: 'L' | 'R') => {
    const hi = side === 'L' ? 23 : 24;
    const ki = side === 'L' ? 25 : 26;
    const ai = side === 'L' ? 27 : 28;
    const h = P[hi], k = P[ki], a = P[ai];
    const vis = Math.min(ptsRaw[hi]?.v ?? 0, ptsRaw[ki]?.v ?? 0, ptsRaw[ai]?.v ?? 0);
    if (vis < 0.25) return { lift: 0, bend: 0 };
    const kneeAngle = angleAt(h, k, a);
    const lift = clampNum((h.y - k.y) / Math.max(0.08, bodyH), -0.6, 1);
    const bend = clampNum((150 - kneeAngle) / 120, 0, 1);
    return { lift, bend };
  };
  const armL = armFor('L'), armR = armFor('R');
  const legL = legFor('L'), legR = legFor('R');
  return {
    detected: true,
    visibility: Math.round(clamp01(visibility) * 100) / 100,
    centerX, centerY, scale, lean, bodyYaw, shoulderTilt,
    armL, armR, legL, legR,
    points: P.map((p) => ({ x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000, z: Math.round(p.z * 1000) / 1000, v: Math.round(clamp01(p.v) * 100) / 100 })),
  };
}

// ---------- Video detection ----------

export type RawDetectResult = { frame: TrackingFrame; warnings: string[] };

let procCanvas: HTMLCanvasElement | null = null;

/** Apply preview brightness / contrast to a downscaled copy before landmark detection. */
export function preprocessCamera(video: HTMLVideoElement, brightness: number, contrast: number): HTMLVideoElement | HTMLCanvasElement {
  const b = clampNum(brightness || 1, 0.5, 2), c = clampNum(contrast || 1, 0.5, 2);
  if (Math.abs(b - 1) < 0.01 && Math.abs(c - 1) < 0.01) return video;
  const vw = video.videoWidth || 0, vh = video.videoHeight || 0;
  if (!vw || !vh) return video;
  const scale = Math.min(1, 640 / vw);
  const w = Math.max(1, Math.round(vw * scale)), h = Math.max(1, Math.round(vh * scale));
  if (!procCanvas) procCanvas = document.createElement('canvas');
  if (procCanvas.width !== w) procCanvas.width = w;
  if (procCanvas.height !== h) procCanvas.height = h;
  const ctx = procCanvas.getContext('2d');
  if (!ctx) return video;
  ctx.filter = `brightness(${b}) contrast(${c})`;
  ctx.drawImage(video, 0, 0, w, h);
  ctx.filter = 'none';
  return procCanvas;
}

export function detectFrame(source: HTMLVideoElement | HTMLCanvasElement, nowMs: number, settings: Pick<TrackingSettings, 'faceEnabled' | 'handsEnabled' | 'bodyEnabled' | 'mirror'>): RawDetectResult {
  const warnings: string[] = [];
  const frame: TrackingFrame = { face: null, hands: { left: null, right: null }, body: null, ts: nowMs };
  if (settings.faceEnabled && cache.face) {
    try {
      const res = cache.face.detectForVideo(source, nextTs('face', nowMs));
      frame.face = processFaceResult(res);
    } catch (e: any) { warnings.push(`Face: ${e?.message || 'tracking failed'}`); }
  }
  if (settings.handsEnabled && cache.hands) {
    try {
      const res = cache.hands.detectForVideo(source, nextTs('hands', nowMs));
      frame.hands = processHandsResult(res, settings.mirror, nowMs);
    } catch (e: any) { warnings.push(`Hands: ${e?.message || 'tracking failed'}`); }
  }
  if (settings.bodyEnabled && cache.pose) {
    try {
      const res = cache.pose.detectForVideo(source, nextTs('pose', nowMs));
      frame.body = processPoseResult(res, settings.mirror);
    } catch (e: any) { warnings.push(`Body: ${e?.message || 'tracking failed'}`); }
  }
  return { frame, warnings };
}

/** Run all requested models on one still image (used by Diagnostics "Test with image"). */
export async function detectStillImage(image: HTMLImageElement | HTMLCanvasElement, modes: TaskKey[], delegate: 'GPU' | 'CPU', mirror = true): Promise<{ frame: TrackingFrame; delegates: Partial<Record<TaskKey, 'GPU' | 'CPU'>>; tookMs: number }> {
  await loadTrackerTasks(modes, delegate);
  const started = performance.now();
  const frame: TrackingFrame = { face: null, hands: { left: null, right: null }, body: null, ts: Date.now() };
  // Landmarkers are in VIDEO mode; switch temporarily to IMAGE, then restore.
  for (const key of modes) {
    const inst = cache[key];
    if (!inst) continue;
    try {
      if (typeof inst.setOptions === 'function') await inst.setOptions({ runningMode: 'IMAGE' });
      if (key === 'face') frame.face = processFaceResult(inst.detect(image));
      else if (key === 'hands') frame.hands = processHandsResult(inst.detect(image), mirror, Date.now());
      else frame.body = processPoseResult(inst.detect(image), mirror);
    } finally {
      try { if (typeof inst.setOptions === 'function') await inst.setOptions({ runningMode: 'VIDEO' }); } catch { /* ignore */ }
      cache.lastTs[key] = 0;
    }
  }
  return { frame, delegates: trackerDelegates(), tookMs: Math.round(performance.now() - started) };
}

// ---------- Calibration, smoothing, gestures ----------

export function emptyFrame(): TrackingFrame {
  return { face: null, hands: { left: null, right: null }, body: null, ts: 0 };
}

export function resetTrackingState() {
  handHistory.Left.samples = [];
  handHistory.Right.samples = [];
}

function deadZone(v: number, dz: number): number {
  if (!dz) return v;
  const a = Math.abs(v);
  if (a <= dz) return 0;
  return Math.sign(v) * ((a - dz) / (1 - dz));
}

function smoothVal(prev: number, next: number, alpha: number): number {
  return prev + (next - prev) * alpha;
}

export function inferAutoExpression(face: FaceState | null, threshold: number): string | null {
  if (!face || !face.detected) return null;
  const t = threshold;
  const open = (face.eyeOpenL + face.eyeOpenR) / 2;
  if (face.smile > t + 0.12 && face.mouthOpen > 0.34) return 'laughing';
  if (face.smile > t) return 'happy';
  if (face.browDown > t && face.browUp < 0.25) return 'angry';
  if (face.browUp > t + 0.15 && face.mouthOpen > 0.3) return 'surprised';
  if (face.smile < -t * 0.45 && face.browUp > 0.2) return 'sad';
  if (open < 0.35 && face.mouthOpen > 0.35) return 'sleepy';
  return null;
}

/** Smoothing + calibration filter. One instance per camera session. */
export class TrackingFilter {
  private prev: TrackingFrame | null = null;
  private prevRaw: TrackingFrame | null = null;

  reset() { this.prev = null; this.prevRaw = null; }

  apply(raw: TrackingFrame, s: TrackingSettings): TrackingFrame {
    if (!raw.face && !raw.hands.left && !raw.hands.right && !raw.body) {
      // Keep the previous frame for a short time so brief detector dropouts do not snap the avatar.
      const prev = this.prev;
      if (prev && raw.ts - prev.ts < 450) return { ...prev, ts: raw.ts };
      this.prev = raw;
      this.prevRaw = raw;
      return raw;
    }
    const prev = this.prev || raw;
    const pr = this.prevRaw || raw;
    // Jitter reduction adds a second, gentler low-pass pass on top of the smoothing slider.
    const alpha = clampNum(1 - clampNum(s.smoothing + (s.jitterReduction || 0) * 0.45, 0, 0.96), 0.04, 1);
    const faceSens = s.faceSensitivity * s.sensitivity * s.amplification;
    const handSens = s.handSensitivity * s.sensitivity;
    const bodySens = s.bodySensitivity * s.sensitivity * s.poseSensitivity;

    let face: FaceState | null = null;
    if (raw.face) {
      const f = raw.face, pf = prev.face && prev.face.detected ? prev.face : f;
      const prf = pr.face || f;
      const cal = s.calibrate;
      const pred = (k: 'yaw' | 'pitch' | 'roll' | 'gazeX' | 'gazeY') => {
        const dx = f[k] - prf[k];
        return f[k] + clampNum(dx * (s.prediction || 0), -0.25, 0.25);
      };
      const yawRaw = clampNum(deadZone(pred('yaw') - cal.yaw, s.deadZone) * faceSens, -1, 1);
      const pitchRaw = clampNum(deadZone(pred('pitch') - cal.pitch, s.deadZone) * faceSens, -1, 1);
      const rollRaw = clampNum(deadZone(pred('roll') - cal.roll, s.deadZone) * faceSens, -1, 1);
      const eyeBase = Math.max(0.55, cal.eyeOpen || 1);
      const eyeBlink = (v: number) => clamp01(1 - (1 - clamp01(v / eyeBase)) * s.blinkSensitivity);
      const mouthBase = Math.max(0.4, 1);
      face = {
        detected: true,
        yaw: smoothVal(pf.yaw, yawRaw, alpha),
        pitch: smoothVal(pf.pitch, pitchRaw, alpha),
        roll: smoothVal(pf.roll, rollRaw, alpha),
        x: clampNum(smoothVal(pf.x, clampNum(f.x * faceSens, -1, 1), alpha), -1, 1),
        y: clampNum(smoothVal(pf.y, clampNum(f.y * faceSens, -1, 1), alpha), -1, 1),
        eyeOpenL: clamp01(smoothVal(pf.eyeOpenL, eyeBlink(f.eyeOpenL), alpha)),
        eyeOpenR: clamp01(smoothVal(pf.eyeOpenR, eyeBlink(f.eyeOpenR), alpha)),
        smile: clampNum(smoothVal(pf.smile, f.smile * s.sensitivity, alpha), -1, 1),
        mouthOpen: clamp01(smoothVal(pf.mouthOpen, clamp01(f.mouthOpen * s.mouthSensitivity * mouthBase), alpha)),
        mouthWide: clamp01(smoothVal(pf.mouthWide, f.mouthWide, alpha)),
        mouthRound: clamp01(smoothVal(pf.mouthRound, f.mouthRound, alpha)),
        browUp: clamp01(smoothVal(pf.browUp, clamp01(f.browUp * s.sensitivity), alpha)),
        browDown: clamp01(smoothVal(pf.browDown, clamp01(f.browDown * s.sensitivity), alpha)),
        cheekPuff: clamp01(smoothVal(pf.cheekPuff, f.cheekPuff, alpha)),
        gazeX: clampNum(smoothVal(pf.gazeX, clampNum((pred('gazeX') - cal.gazeX) * s.sensitivity, -1, 1), alpha), -1, 1),
        gazeY: clampNum(smoothVal(pf.gazeY, clampNum((pred('gazeY') - cal.gazeY) * s.sensitivity, -1, 1), alpha), -1, 1),
        confidence: f.confidence,
      };
    }

    const smoothHand = (next: HandState | null, before: HandState | null): HandState | null => {
      if (!next) return null;
      const b = before && before.detected ? before : next;
      const a = clampNum(alpha + 0.12, 0.08, 1);
      return {
        ...next,
        fingers: next.fingers.map((v, i) => clamp01(smoothVal(b.fingers[i], clamp01(v * s.handSensitivity), a))) as any,
        pinch: clamp01(smoothVal(b.pinch, next.pinch, a)),
        x: smoothVal(b.x, next.x, a),
        y: smoothVal(b.y, next.y, a),
        rotation: smoothVal(b.rotation, next.rotation, a),
        size: smoothVal(b.size, next.size, a),
      };
    };
    const hands: HandsState = {
      left: smoothHand(raw.hands.left, prev.hands.left),
      right: smoothHand(raw.hands.right, prev.hands.right),
    };

    let body: BodyState | null = null;
    if (raw.body) {
      const bo = raw.body, pb = prev.body && prev.body.detected ? prev.body : bo;
      const a = clampNum(alpha * 0.9 + 0.1, 0.08, 1);
      body = {
        ...bo,
        visibility: bo.visibility,
        centerX: clampNum(smoothVal(pb.centerX, clampNum(bo.centerX * bodySens, -1.2, 1.2), a), -1.2, 1.2),
        centerY: clampNum(smoothVal(pb.centerY, clampNum(bo.centerY * bodySens, -1.2, 1.2), a), -1.2, 1.2),
        scale: smoothVal(pb.scale, bo.scale, a),
        lean: clampNum(smoothVal(pb.lean, clampNum(deadZone(bo.lean, s.deadZone) * bodySens, -1, 1), a), -1, 1),
        bodyYaw: clampNum(smoothVal(pb.bodyYaw, clampNum(bo.bodyYaw * bodySens, -1, 1), a), -1, 1),
        shoulderTilt: clampNum(smoothVal(pb.shoulderTilt, clampNum(bo.shoulderTilt * bodySens, -1, 1), a), -1, 1),
        armL: {
          raise: clampNum(smoothVal(pb.armL.raise, clampNum(bo.armL.raise * bodySens, -100, 190), a), -100, 190),
          spread: clampNum(smoothVal(pb.armL.spread, clampNum(bo.armL.spread * bodySens, -1.6, 1.6), a), -1.6, 1.6),
          bend: clampNum(smoothVal(pb.armL.bend, clampNum(bo.armL.bend * (0.5 + bodySens * 0.5), -150, 150), a), -150, 150),
        },
        armR: {
          raise: clampNum(smoothVal(pb.armR.raise, clampNum(bo.armR.raise * bodySens, -100, 190), a), -100, 190),
          spread: clampNum(smoothVal(pb.armR.spread, clampNum(bo.armR.spread * bodySens, -1.6, 1.6), a), -1.6, 1.6),
          bend: clampNum(smoothVal(pb.armR.bend, clampNum(bo.armR.bend * (0.5 + bodySens * 0.5), -150, 150), a), -150, 150),
        },
        legL: {
          lift: clampNum(smoothVal(pb.legL.lift, clampNum(bo.legL.lift * bodySens, -0.6, 1), a), -0.6, 1),
          bend: clamp01(smoothVal(pb.legL.bend, clamp01(bo.legL.bend * bodySens), a)),
        },
        legR: {
          lift: clampNum(smoothVal(pb.legR.lift, clampNum(bo.legR.lift * bodySens, -0.6, 1), a), -0.6, 1),
          bend: clamp01(smoothVal(pb.legR.bend, clamp01(bo.legR.bend * bodySens), a)),
        },
      };
    }

    // Optional occlusion hold: if one tracker drops out for a short time, keep its last valid values.
    if (s.occlusionPrediction && prev && raw.ts - prev.ts < 450) {
      const keep = (v: any) => v !== null && v !== undefined;
      if (!face && keep(prev.face)) face = prev.face;
      if (!hands.left && keep(prev.hands.left)) hands.left = prev.hands.left;
      if (!hands.right && keep(prev.hands.right)) hands.right = prev.hands.right;
      if (!body && keep(prev.body)) body = prev.body;
    }
    const out: TrackingFrame = { face, hands, body, ts: raw.ts };
    this.prev = out;
    this.prevRaw = raw;
    return out;
  }
}

/** Gesture and hotkey helper: fires a binding after it is held for the delay and respects cooldown. */
export class GestureActionEngine {
  private heldSince: Record<string, number> = {};
  private lastFired: Record<string, number> = {};

  reset() { this.heldSince = {}; this.lastFired = {}; }

  evaluate(hands: HandsState, bindings: GestureBinding[], s: Pick<TrackingSettings, 'gestureEnabled' | 'gestureDelayMs' | 'gestureCooldownMs' | 'gestureConfidence'>, now: number): { binding: GestureBinding; gesture: string }[] {
    if (!s.gestureEnabled) return [];
    const fired: { binding: GestureBinding; gesture: string }[] = [];
    const handsList: { side: 'left' | 'right'; hand: HandState }[] = [];
    if (hands.left) handsList.push({ side: 'left', hand: hands.left });
    if (hands.right) handsList.push({ side: 'right', hand: hands.right });
    for (const b of bindings) {
      if (!b.enabled) continue;
      const matched: { hand: HandState; gesture: string }[] = [];
      const checkHand = (listed: { side: 'left' | 'right'; hand: HandState }) => {
        if (b.hand !== 'either' && b.hand !== listed.side) return;
        const h = listed.hand;
        if (h.gestureConfidence < s.gestureConfidence) return;
        if (!b.combo) {
          if (h.gesture === b.gesture) matched.push({ hand: h, gesture: h.gesture });
        } else {
          const other = handsList.find((o) => o.side !== listed.side)?.hand;
          if (other && h.gesture === b.gesture && other.gesture === b.combo && other.gestureConfidence >= s.gestureConfidence) {
            matched.push({ hand: h, gesture: `${b.gesture}+${b.combo}` });
          } else if (other && h.gesture === b.combo && other.gesture === b.gesture && other.gestureConfidence >= s.gestureConfidence) {
            matched.push({ hand: h, gesture: `${b.combo}+${b.gesture}` });
          }
        }
      };
      if (b.combo) {
        // For a combo, scan both hands; duplicate triggers are removed below.
        for (const listed of handsList) checkHand(listed);
      } else {
        for (const listed of handsList) checkHand(listed);
      }
      if (!matched.length) { delete this.heldSince[b.id]; continue; }
      if (this.heldSince[b.id] === undefined) this.heldSince[b.id] = now;
      const held = now - this.heldSince[b.id];
      const last = this.lastFired[b.id] ?? -1e9;
      if (held >= s.gestureDelayMs && now - last >= s.gestureCooldownMs) {
        this.lastFired[b.id] = now;
        fired.push({ binding: b, gesture: matched[0].gesture });
        this.heldSince[b.id] = now;
      }
    }
    return fired;
  }
}

/** Typical gesture names that the rule classifier can detect, for binding controls. */
export const RECOGNIZABLE_GESTURES = [
  'open_palm', 'fist', 'pointing', 'peace', 'rock', 'ok', 'pinch', 'finger_heart',
  'thumbs_up', 'thumbs_down', 'two_fingers', 'three_fingers', 'four_fingers', 'wave', 'grab', 'unknown',
];

// Simple test helper used by automation and the in-app image test.
export function summarizeTrackingFrame(frame: TrackingFrame): string {
  const parts: string[] = [];
  if (frame.face?.detected) parts.push(`face yaw ${frame.face.yaw.toFixed(2)} pitch ${frame.face.pitch.toFixed(2)} mouth ${frame.face.mouthOpen.toFixed(2)}`);
  if (frame.hands.left) parts.push(`left ${frame.hands.left.gesture}`);
  if (frame.hands.right) parts.push(`right ${frame.hands.right.gesture}`);
  if (frame.body?.detected) parts.push(`body arms L${Math.round(frame.body.armL.raise)} R${Math.round(frame.body.armR.raise)}`);
  return parts.join(' · ') || 'nothing detected';
}

export function actionLabel(action: GestureAction): string {
  if (!action || action.type === 'none') return 'No action';
  if (action.type === 'toggleAccessory') return `Toggle accessory: ${action.value}`;
  if (action.type === 'background') return `Background: ${action.value}`;
  if (action.type === 'togglePhysics') return `Physics ${action.value}`;
  if (action.type === 'hotkey') return `Press key ${action.value}`;
  return `${action.type[0].toUpperCase() + action.type.slice(1)}: ${action.value}`;
}
