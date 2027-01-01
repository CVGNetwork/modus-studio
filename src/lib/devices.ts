// MODUS — preferred microphone, camera and audio output for this browser.
// Device IDs are browser-specific, so preferences stay in localStorage and are
// applied as "ideal" constraints. If a saved device is missing, the browser
// falls back to the system default instead of failing capture.

export type DevicePrefs = { micId: string; cameraId: string; speakerId: string };
export type DeviceOption = { id: string; label: string };
export type DeviceLists = { mics: DeviceOption[]; cameras: DeviceOption[]; speakers: DeviceOption[]; unsupported: boolean };

const KEY = 'modus.devices.v1';
const EMPTY: DevicePrefs = { micId: '', cameraId: '', speakerId: '' };

export function getDevicePrefs(): DevicePrefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...EMPTY };
    const p = JSON.parse(raw);
    return {
      micId: typeof p?.micId === 'string' ? p.micId : '',
      cameraId: typeof p?.cameraId === 'string' ? p.cameraId : '',
      speakerId: typeof p?.speakerId === 'string' ? p.speakerId : '',
    };
  } catch {
    return { ...EMPTY };
  }
}

export function saveDevicePrefs(patch: Partial<DevicePrefs>): DevicePrefs {
  const next = { ...getDevicePrefs(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ }
  return next;
}

export function micAudioConstraints(extra: MediaTrackConstraints = {}): MediaTrackConstraints {
  const id = getDevicePrefs().micId;
  return { ...extra, ...(id ? { deviceId: { ideal: id } } : {}) };
}

export function cameraVideoConstraints(extra: MediaTrackConstraints = {}): MediaTrackConstraints {
  const id = getDevicePrefs().cameraId;
  return { ...extra, ...(id ? { deviceId: { ideal: id } } : {}) };
}

export async function listDevices(): Promise<DeviceLists> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return { mics: [], cameras: [], speakers: [], unsupported: true };
  }
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    const pick = (kind: MediaDeviceKind, base: string) => all
      .filter((d) => d.kind === kind)
      .map((d, i) => ({ id: d.deviceId, label: d.label || `${base} ${i + 1}` }));
    return {
      mics: pick('audioinput', 'Microphone'),
      cameras: pick('videoinput', 'Camera'),
      speakers: pick('audiooutput', 'Audio output'),
      unsupported: false,
    };
  } catch {
    return { mics: [], cameras: [], speakers: [], unsupported: false };
  }
}

export async function requestDeviceAccess(): Promise<{ ok: boolean; error?: string }> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return { ok: false, error: 'This browser cannot access microphones or cameras.' };
  }
  let ok = false;
  const errors: string[] = [];
  for (const constraints of [{ audio: true }, { video: true }]) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints as MediaStreamConstraints);
      stream.getTracks().forEach((t) => t.stop());
      ok = true;
    } catch (e: any) {
      if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') errors.push('blocked');
      else if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError') errors.push('missing');
      else errors.push(String(e?.message || 'failed'));
    }
  }
  if (ok) return { ok: true };
  if (errors.includes('blocked')) return { ok: false, error: 'Access was blocked. Allow microphone and camera access for this site in the browser, then try again.' };
  if (errors.every((e) => e === 'missing')) return { ok: false, error: 'No microphone or camera was found. Connect a device and try again.' };
  return { ok: false, error: 'Could not open a microphone or camera. Close other apps that use the device and try again.' };
}

export async function applySpeaker(target: any, speakerId?: string): Promise<boolean> {
  const id = speakerId ?? getDevicePrefs().speakerId;
  if (!target || !id || typeof target.setSinkId !== 'function') return false;
  try {
    await target.setSinkId(id);
    return true;
  } catch {
    return false;
  }
}

export function supportsOutputSelection(): boolean {
  return typeof navigator !== 'undefined' && typeof window !== 'undefined'
    && (typeof (window as any).AudioContext !== 'undefined' || typeof (window as any).webkitAudioContext !== 'undefined');
}

// Play a short tone through the selected output. Browsers that do not support
// setSinkId still play the tone on the system output; the message says so.
export async function testSpeaker(): Promise<{ ok: boolean; message: string }> {
  const Ctor: any = typeof window !== 'undefined' ? ((window as any).AudioContext || (window as any).webkitAudioContext) : null;
  if (!Ctor) return { ok: false, message: 'Web Audio is not available in this browser.' };
  try {
    const ctx = new Ctor();
    const pref = getDevicePrefs().speakerId;
    const canSelect = typeof ctx.setSinkId === 'function';
    let applied = false;
    if (pref && canSelect) {
      try { await ctx.setSinkId(pref); applied = true; } catch { applied = false; }
    }
    try { if (ctx.state === 'suspended') await ctx.resume(); } catch { /* ignore */ }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.08;
    osc.type = 'sine';
    osc.frequency.value = 660;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => { try { osc.stop(); ctx.close?.(); } catch { /* ignore */ } }, 320);
    if (!pref) return { ok: true, message: 'Played a test tone on the system default output.' };
    if (!canSelect) return { ok: true, message: 'Played a test tone on the system default output. This browser cannot choose an audio output.' };
    if (!applied) return { ok: false, message: 'Could not play on the selected audio output. Check that the device is connected and allowed.' };
    return { ok: true, message: 'Played a test tone on the selected audio output.' };
  } catch (e: any) {
    return { ok: false, message: e?.message || 'Could not play a test tone.' };
  }
}
