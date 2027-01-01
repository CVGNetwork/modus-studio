// MODUS VTuber Studio — external tracking connection manager.
// Implements a real WebSocket JSON tracking input. It is NOT a VMC, OSC, UDP, OpenXR or
// VTube Studio API client; those protocols are not implemented and are labelled as such.
import type { BodyState, ExternalTrackingSettings, FaceState, HandState, HandsState, TrackingFrame } from './types';
import { clamp01, clampNum } from './types';

export type ExternalStatus = 'off' | 'connecting' | 'connected' | 'error';
export type ExternalEvent = { at: number; text: string };
export type ExternalFrameMeta = { receivedAt: number; count: number; lastFields: string[]; lastError: string };

const emptyFace = (): FaceState => ({
  detected: true, yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, eyeOpenL: 1, eyeOpenR: 1, smile: 0, mouthOpen: 0, mouthWide: 0, mouthRound: 0,
  browUp: 0, browDown: 0, cheekPuff: 0, gazeX: 0, gazeY: 0, confidence: 0.8,
});
const emptyHand = (handedness: 'Left' | 'Right'): HandState => ({
  detected: true, handedness, confidence: 0.8, fingers: [0.5, 0.5, 0.5, 0.5, 0.5], pinch: 0, gesture: 'unknown', gestureConfidence: 0.5,
  x: 0, y: 0, rotation: 0, size: 0.1, landmarks: [],
});
const emptyBody = (): BodyState => ({
  detected: true, visibility: 0.8, centerX: 0, centerY: 0, scale: 1, lean: 0, bodyYaw: 0, shoulderTilt: 0,
  armL: { raise: 12, spread: 0, bend: 0 }, armR: { raise: 12, spread: 0, bend: 0 }, legL: { lift: 0, bend: 0 }, legR: { lift: 0, bend: 0 },
  points: Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, v: 0.8 })),
});

const n = (v: any, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

function sanitizeFace(raw: any): FaceState | null {
  if (!raw || typeof raw !== 'object') return null;
  const f = emptyFace();
  return {
    ...f,
    yaw: clampNum(n(raw.yaw, 0), -1.2, 1.2), pitch: clampNum(n(raw.pitch, 0), -1.2, 1.2), roll: clampNum(n(raw.roll, 0), -1.2, 1.2),
    x: clampNum(n(raw.x, 0), -1, 1), y: clampNum(n(raw.y, 0), -1, 1),
    eyeOpenL: clamp01(n(raw.eyeOpenL, 1)), eyeOpenR: clamp01(n(raw.eyeOpenR, 1)),
    smile: clampNum(n(raw.smile, 0), -1, 1), mouthOpen: clamp01(n(raw.mouthOpen, 0)), mouthWide: clamp01(n(raw.mouthWide, 0)), mouthRound: clamp01(n(raw.mouthRound, 0)),
    browUp: clamp01(n(raw.browUp, 0)), browDown: clamp01(n(raw.browDown, 0)), cheekPuff: clamp01(n(raw.cheekPuff, 0)),
    gazeX: clampNum(n(raw.gazeX, 0), -1, 1), gazeY: clampNum(n(raw.gazeY, 0), -1, 1), confidence: clamp01(n(raw.confidence, 0.8)),
  };
}

function sanitizeHand(raw: any, handedness: 'Left' | 'Right'): HandState | null {
  if (!raw || typeof raw !== 'object') return null;
  const h = emptyHand(handedness);
  const fingers = Array.isArray(raw.fingers) && raw.fingers.length >= 5 ? raw.fingers.slice(0, 5).map((v: any) => clamp01(n(v, 0.5))) : h.fingers;
  return {
    ...h, fingers: fingers as HandState['fingers'],
    pinch: clamp01(n(raw.pinch, 0)), gesture: typeof raw.gesture === 'string' ? raw.gesture : 'unknown', gestureConfidence: clamp01(n(raw.gestureConfidence, 0.5)),
    x: clampNum(n(raw.x, 0), -1.4, 1.4), y: clampNum(n(raw.y, 0), -1.4, 1.4), rotation: n(raw.rotation, 0), size: clampNum(n(raw.size, 0.1), 0.01, 1), confidence: clamp01(n(raw.confidence, 0.8)),
    landmarks: Array.isArray(raw.landmarks) ? raw.landmarks.slice(0, 21).map((p: any) => [n(p?.[0], 0), n(p?.[1], 0), n(p?.[2], 0)]) : [],
  };
}

function sanitizeBody(raw: any): BodyState | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = emptyBody();
  return {
    ...b, visibility: clamp01(n(raw.visibility, 0.8)),
    centerX: clampNum(n(raw.centerX, 0), -1.2, 1.2), centerY: clampNum(n(raw.centerY, 0), -1.2, 1.2), scale: clampNum(n(raw.scale, 1), 0.4, 3),
    lean: clampNum(n(raw.lean, 0), -1, 1), bodyYaw: clampNum(n(raw.bodyYaw, 0), -1, 1), shoulderTilt: clampNum(n(raw.shoulderTilt, 0), -1, 1),
    armL: { raise: clampNum(n(raw.armL?.raise, 12), -100, 190), spread: clampNum(n(raw.armL?.spread, 0), -1.6, 1.6), bend: clampNum(n(raw.armL?.bend, 0), -150, 150) },
    armR: { raise: clampNum(n(raw.armR?.raise, 12), -100, 190), spread: clampNum(n(raw.armR?.spread, 0), -1.6, 1.6), bend: clampNum(n(raw.armR?.bend, 0), -150, 150) },
    legL: { lift: clampNum(n(raw.legL?.lift, 0), -0.6, 1), bend: clamp01(n(raw.legL?.bend, 0)) },
    legR: { lift: clampNum(n(raw.legR?.lift, 0), -0.6, 1), bend: clamp01(n(raw.legR?.bend, 0)) },
    points: Array.isArray(raw.points) && raw.points.length >= 33
      ? raw.points.slice(0, 33).map((p: any) => ({ x: clamp01(n(p?.x, 0.5)), y: clamp01(n(p?.y, 0.5)), z: clampNum(n(p?.z, 0), -2, 2), v: clamp01(n(p?.v, 0.8)) }))
      : b.points,
  };
}

/** Parse one WebSocket message in the MODUS external tracking JSON schema. */
export function parseExternalTrackingMessage(data: string): { frame: Partial<TrackingFrame>; fields: string[]; error?: string } {
  let raw: any;
  try { raw = JSON.parse(data); } catch { return { frame: {}, fields: [], error: 'Message is not valid JSON.' }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { frame: {}, fields: [], error: 'Message must be a JSON object.' };
  const frame: Partial<TrackingFrame> = {};
  const fields: string[] = [];
  if (raw.face && typeof raw.face === 'object') { const face = sanitizeFace(raw.face); if (face) { frame.face = face; fields.push('face'); } }
  if (raw.hands && typeof raw.hands === 'object') {
    const left = sanitizeHand(raw.hands.left, 'Left');
    const right = sanitizeHand(raw.hands.right, 'Right');
    if (left || right) { frame.hands = { left, right }; fields.push('hands'); }
  }
  if (raw.body && typeof raw.body === 'object') { const body = sanitizeBody(raw.body); if (body) { frame.body = body; fields.push('body'); } }
  if (!fields.length) return { frame: {}, fields: [], error: 'No face, hands or body object was found.' };
  frame.ts = Date.now();
  return { frame, fields };
}

/** Combine webcam and external frames using the mapping switches and source priority. */
export function mergeExternalFrame(base: TrackingFrame, ext: TrackingFrame | null, cfg: ExternalTrackingSettings, now: number): TrackingFrame {
  if (!ext || !cfg.enabled || now - ext.ts > 1200) return base;
  const take = (mapped: boolean, extValue: any, baseValue: any, priority: 'webcam-first' | 'external-first') => {
    if (!mapped || extValue == null) return baseValue;
    if (priority === 'webcam-first' && baseValue != null) return baseValue;
    return extValue;
  };
  return {
    ts: now,
    face: take(cfg.mapFace, ext.face, base.face, cfg.priority),
    hands: {
      left: take(cfg.mapHands, ext.hands?.left || null, base.hands.left, cfg.priority),
      right: take(cfg.mapHands, ext.hands?.right || null, base.hands.right, cfg.priority),
    },
    body: take(cfg.mapBody, ext.body, base.body, cfg.priority) as BodyState | null,
  };
}

export const EXTERNAL_SCHEMA_EXAMPLE = `{
  "face": { "yaw": 0.1, "pitch": -0.05, "roll": 0.02,
            "eyeOpenL": 0.9, "eyeOpenR": 0.9, "smile": 0.4,
            "mouthOpen": 0.25, "gazeX": 0.1, "gazeY": 0 },
  "hands": { "left": { "fingers": [0.8,0.9,0.9,0.8,0.7],
                       "pinch": 0.1, "gesture": "open_palm",
                       "x": -0.4, "y": 0.1, "rotation": 0 },
             "right": null },
  "body": { "lean": 0.1, "bodyYaw": 0.05, "armL": { "raise": 35, "bend": 20 },
            "armR": { "raise": 12, "bend": 0 }, "legL": { "lift": 0, "bend": 0 } }
}`;

/** Thin browser WebSocket client used by the connection manager. */
export class ExternalTrackingClient {
  private ws: WebSocket | null = null;
  private status: ExternalStatus = 'off';
  private lastFrame: TrackingFrame | null = null;
  private meta: ExternalFrameMeta = { receivedAt: 0, count: 0, lastFields: [], lastError: '' };
  private stopped = true;

  constructor(
    private readonly onStatus: (status: ExternalStatus, message: string) => void,
    private readonly onFrame: (frame: TrackingFrame, meta: ExternalFrameMeta) => void,
  ) {}

  getStatus() { return this.status; }
  getLastFrame() { return this.lastFrame; }
  getMeta() { return this.meta; }

  connect(url: string) {
    this.disconnect();
    const clean = url.trim();
    if (!/^wss?:\/\/[^\s]+$/i.test(clean)) {
      this.setStatus('error', 'Enter a full WebSocket address, for example ws://127.0.0.1:8765/tracking.');
      return;
    }
    this.stopped = false;
    this.setStatus('connecting', `Connecting to ${clean}…`);
    let ws: WebSocket;
    try { ws = new WebSocket(clean); } catch (e: any) { this.setStatus('error', e?.message || 'WebSocket could not start.'); return; }
    this.ws = ws;
    ws.onopen = () => {
      if (this.stopped || this.ws !== ws) return;
      this.setStatus('connected', 'Connected. Waiting for tracking JSON frames.');
      try { ws.send(JSON.stringify({ type: 'hello', client: 'MODUS VTuber Studio', schema: 'modus-tracking-v1' })); } catch { /* optional hello */ }
    };
    ws.onmessage = (ev) => {
      if (this.stopped || this.ws !== ws) return;
      const text = typeof ev.data === 'string' ? ev.data : '';
      const parsed = parseExternalTrackingMessage(text);
      if (parsed.error) {
        this.meta = { ...this.meta, lastError: parsed.error };
        return;
      }
      const now = Date.now();
      const prev = this.lastFrame;
      const frame: TrackingFrame = {
        ts: now,
        face: parsed.frame.face ?? prev?.face ?? null,
        hands: parsed.frame.hands ?? prev?.hands ?? { left: null, right: null },
        body: parsed.frame.body ?? prev?.body ?? null,
      };
      this.lastFrame = frame;
      this.meta = { receivedAt: now, count: this.meta.count + 1, lastFields: parsed.fields, lastError: '' };
      this.onFrame(frame, this.meta);
    };
    ws.onerror = () => {
      if (this.stopped || this.ws !== ws) return;
      this.meta = { ...this.meta, lastError: 'Socket error. Check the address, port and that the sender is running.' };
      this.setStatus('error', 'WebSocket error. Check the address, port and that the sender is running. Browsers block ws:// from an https:// page.');
    };
    ws.onclose = () => {
      if (this.stopped || this.ws !== ws) return;
      this.ws = null;
      this.setStatus('off', 'Connection closed by the sender.');
    };
  }

  disconnect() {
    this.stopped = true;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      try { ws.onopen = null; ws.onmessage = null; ws.onerror = null; ws.onclose = null; ws.close(); } catch { /* ignore */ }
    }
    if (this.status !== 'off') this.setStatus('off', 'Disconnected.');
  }

  private setStatus(status: ExternalStatus, message: string) {
    this.status = status;
    this.onStatus(status, message);
  }
}
