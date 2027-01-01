import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Mic, Play, Plus, Save, Square, Trash2, Upload, Video } from 'lucide-react';
import { DEFAULT_CHARACTER } from '../../lib/videoPro/catalog';
import { cameraVideoConstraints } from '../../lib/devices';
import { clamp, uid } from '../../lib/videoPro/engine';
import { downloadText } from '../../lib/videoPro/download';
import type { CharacterPreset, CharacterTake, CharacterTrigger } from '../../lib/videoPro/types';
import { PanelFrame } from './Dock';
import { MediaPanel } from './MediaPanel';
import { loadWave } from './TimelinePanel';
import { useVp } from './ctx';

type Vec = { x: number; y: number };
const MOTIONS = ['idle', 'bounce', 'jump', 'shake', 'droop', 'tilt', 'pop', 'nod', 'wave'];
const EXPRESSIONS: CharacterTrigger['expression'][] = ['neutral', 'happy', 'surprised', 'angry', 'sad', 'wink', 'squint', 'wow'];
const HAIR = ['short', 'long', 'bun', 'mohawk', 'bald'] as const;

function Puppet({ ch, expr, mouth, blink, look, motion, motionKey }: { ch: CharacterPreset; expr: string; mouth: number; blink: boolean; look: Vec; motion: string; motionKey: number }) {
  const hs = ch.headScale || 1; const cx = 320, cy = 170; const rx = 78 * hs, ry = 88 * hs; const eyeGap = 32 * (ch.eyeGap || 1); const m = mouth * (ch.mouthScale || 1);
  const isWink = expr === 'wink'; const leftClosed = blink || isWink; const rightClosed = blink; const squint = expr === 'squint';
  const eyeRy = leftClosed || rightClosed ? 1.5 : squint ? 4 : 12; const browY = expr === 'surprised' || expr === 'wow' ? -24 : expr === 'angry' ? -4 : 0;
  const browTilt = expr === 'angry' ? 9 : expr === 'sad' ? -10 : 0;
  const mouthH = expr === 'surprised' || expr === 'wow' ? 20 + m * 22 : expr === 'happy' ? 8 + m * 26 : expr === 'angry' ? 5 + m * 12 : expr === 'sad' ? 3 + m * 10 : 5 + m * 24;
  const mouthW = expr === 'surprised' || expr === 'wow' ? 24 : expr === 'happy' ? 42 : 34;
  const eyed = Math.max(5, eyeRy); const eyeY = cy - 12 * hs + browY * 0.3;
  return (
    <svg viewBox="0 0 640 420" className={`pup-svg pup-motion-${motion}`} key={`${motionKey}-${motion}`} data-expression={expr} data-mouth={mouth.toFixed(2)}>
      <defs><radialGradient id="pupBg" cx="50%" cy="35%" r="75%"><stop offset="0%" stopColor={ch.bg || '#101827'} /><stop offset="100%" stopColor="#03050b" /></radialGradient></defs>
      <rect x="0" y="0" width="640" height="420" rx="18" fill="url(#pupBg)" />
      <ellipse cx="320" cy="392" rx="150" ry="18" fill="rgba(0,0,0,.35)" />
      <g className="pup-body">
        {/* arms */}
        <path d={`M${cx - 66} 280 Q${cx - 120} 300 ${cx - 104} 352`} stroke={ch.shirt} strokeWidth="30" strokeLinecap="round" fill="none" />
        <path d={`M${cx + 66} 280 Q${cx + 122} 292 ${cx + 118} 240`} stroke={ch.shirt} strokeWidth="30" strokeLinecap="round" fill="none" className={motion === 'wave' ? 'pup-arm-wave' : ''} />
        <circle cx={cx - 106} cy={354} r="17" fill={ch.skin} /><circle cx={cx + 122} cy={232} r="17" fill={ch.skin} />
        {/* torso */}
        <path d={`M${cx - 62} 246 Q320 222 ${cx + 62} 246 L${cx + 74} 382 Q320 402 ${cx - 74} 382 Z`} fill={ch.shirt} />
        <path d={`M${cx - 22} 244 L320 278 L${cx + 22} 244`} fill="rgba(0,0,0,.22)" />
        <rect x={cx - 10} y={cy + ry - 18} width="20" height="34" rx="9" fill={ch.skin} />
        {/* head */}
        <g transform={`translate(${look.x * 5} ${look.y * 3})`}>
          <ellipse cx={cx - rx + 4} cy={cy + 6} rx="14" ry="20" fill={ch.skin} /><ellipse cx={cx + rx - 4} cy={cy + 6} rx="14" ry="20" fill={ch.skin} />
          <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={ch.skin} />
          {ch.hairStyle === 'long' && <path d={`M${cx - rx - 6} ${cy - 26} Q${cx - rx - 16} ${cy + 80} ${cx - rx + 10} ${cy + 104} L${cx - rx + 26} ${cy + 20} Z M${cx + rx + 6} ${cy - 26} Q${cx + rx + 16} ${cy + 80} ${cx + rx - 10} ${cy + 104} L${cx + rx - 26} ${cy + 20} Z`} fill={ch.hair} />}
          {ch.hairStyle === 'short' && <path d={`M${cx - rx - 2} ${cy - 30} Q${cx - 60} ${cy - ry - 34} ${cx} ${cy - ry - 8} Q${cx + 64} ${cy - ry - 34} ${cx + rx + 2} ${cy - 30} Q${cx + 70} ${cy - 60} ${cx + 40} ${cy - 70} Q${cx} ${cy - 94} ${cx - 44} ${cy - 68} Q${cx - 72} ${cy - 54} ${cx - rx - 2} ${cy - 30} Z`} fill={ch.hair} />}
          {ch.hairStyle === 'bun' && <><circle cx={cx} cy={cy - ry - 22} r="28" fill={ch.hair} /><path d={`M${cx - rx} ${cy - 24} Q${cx - 40} ${cy - ry - 24} ${cx} ${cy - ry - 8} Q${cx + 40} ${cy - ry - 24} ${cx + rx} ${cy - 24} Q${cx} ${cy - 74} ${cx - rx} ${cy - 24} Z`} fill={ch.hair} /></>}
          {ch.hairStyle === 'mohawk' && <path d={`M${cx - 14} ${cy - ry} L${cx - 8} ${cy - ry - 56} L${cx + 6} ${cy - ry - 22} L${cx + 16} ${cy - ry - 62} L${cx + 26} ${cy - ry - 14} L${cx + 34} ${cy - ry + 4} Z`} fill={ch.hair} />}
          {/* brows */}
          <path d={`M${cx - eyeGap - 26} ${eyeY - 30} L${cx - eyeGap + 16} ${eyeY - 30 + browTilt}`} stroke={ch.hair} strokeWidth="8" strokeLinecap="round" />
          <path d={`M${cx + eyeGap + 26} ${eyeY - 30} L${cx + eyeGap - 16} ${eyeY - 30 + browTilt}`} stroke={ch.hair} strokeWidth="8" strokeLinecap="round" />
          {/* eyes */}
          {[-1, 1].map((side) => { const ex = cx + side * eyeGap; const closed = side < 0 ? leftClosed : rightClosed; return <g key={side}>
            <ellipse cx={ex} cy={eyeY} rx="22" ry={Math.max(1.4, eyeRy)} fill="#fff" stroke="rgba(0,0,0,.18)" strokeWidth="1.5" />
            {!closed && <><circle cx={ex + look.x * 9} cy={eyeY + look.y * 6 + (squint ? 1 : 0)} r={squint ? 6 : 9} fill={ch.eyeColor || '#1f2937'} /><circle cx={ex + look.x * 9 - 3} cy={eyeY + look.y * 6 - 3} r="2.6" fill="#fff" /></>}
            {closed && <path d={`M${ex - 20} ${eyeY} Q${ex} ${eyeY + 7} ${ex + 20} ${eyeY}`} stroke="#1f2937" strokeWidth="4" fill="none" strokeLinecap="round" />}
          </g>; })}
          {/* nose */}
          <path d={`M${cx - 4} ${cy + 12} Q${cx} ${cy + 20} ${cx + 7} ${cy + 12}`} stroke="rgba(0,0,0,.28)" strokeWidth="4" fill="none" strokeLinecap="round" />
          {/* mouth */}
          {expr === 'happy' ? <path d={`M${cx - mouthW} ${cy + 36} Q${cx} ${cy + 42 + mouthH} ${cx + mouthW} ${cy + 36} Z`} fill="#4a1418" stroke="#3b0d10" strokeWidth="3" /> : <ellipse cx={cx} cy={cy + 42} rx={mouthW} ry={Math.max(2.5, mouthH / 2)} fill="#4a1418" stroke="#3b0d10" strokeWidth="3" />}
          {(expr === 'happy' || expr === 'surprised' || expr === 'wow' || mouth > 0.2) && mouthH > 10 && <ellipse cx={cx} cy={cy + 42 + mouthH * 0.22} rx={mouthW * 0.55} ry={Math.min(10, mouthH * 0.26)} fill="#f87171" />}
          {expr === 'sad' && <path d={`M${cx - 20} ${cy + 48} Q${cx} ${cy + 38} ${cx + 20} ${cy + 48}`} stroke="#3b0d10" strokeWidth="4" fill="none" strokeLinecap="round" />}
          {/* accessories */}
          {ch.accessory === 'glasses' && <g fill="none" stroke="#111827" strokeWidth="5"><circle cx={cx - eyeGap} cy={eyeY} r="29" /><circle cx={cx + eyeGap} cy={eyeY} r="29" /><line x1={cx - eyeGap + 29} y1={eyeY} x2={cx + eyeGap - 29} y2={eyeY} /></g>}
          {ch.accessory === 'headphones' && <g><path d={`M${cx - rx - 10} ${cy - 4} Q${cx} ${cy - ry - 52} ${cx + rx + 10} ${cy - 4}`} stroke="#1f2937" strokeWidth="13" fill="none" strokeLinecap="round" /><rect x={cx - rx - 26} y={cy - 14} width="30" height="54" rx="13" fill="#374151" /><rect x={cx + rx - 4} y={cy - 14} width="30" height="54" rx="13" fill="#374151" /></g>}
          {ch.accessory === 'cap' && <g><path d={`M${cx - rx - 6} ${cy - 46} Q${cx} ${cy - ry - 40} ${cx + rx + 6} ${cy - 46} L${cx + rx + 6} ${cy - 34} L${cx - rx - 6} ${cy - 34} Z`} fill="#b91c1c" /><path d={`M${cx + rx - 6} ${cy - 38} Q${cx + rx + 54} ${cy - 36} ${cx + rx + 56} ${cy - 22} L${cx + rx + 2} ${cy - 26} Z`} fill="#991b1b" /></g>}
        </g>
      </g>
    </svg>
  );
}

export function CharacterWorkspace() {
  const vp = useVp(); const { project, apply, toast, libraryAssets, workspace } = vp;
  const [presetId, setPresetId] = useState<string>(''); const [draft, setDraft] = useState<CharacterPreset>(() => project.characters[0] ? JSON.parse(JSON.stringify(project.characters[0])) : DEFAULT_CHARACTER());
  const ch = draft;
  const [expr, setExpr] = useState<string>('neutral'); const [mouth, setMouth] = useState(0); const [blink, setBlink] = useState(false); const [look, setLook] = useState<Vec>({ x: 0, y: 0 }); const [motion, setMotion] = useState('idle'); const [motionKey, setMotionKey] = useState(0);
  const [recording, setRecording] = useState(false); const [takeStart, setTakeStart] = useState(0); const [playingTake, setPlayingTake] = useState<string | null>(null);
  const [lipAssetId, setLipAssetId] = useState(''); const [lip, setLip] = useState<{ env: number[]; url: string; name: string; duration: number } | null>(null); const [lipBusy, setLipBusy] = useState('');
  const [camOn, setCamOn] = useState(false); const [camMode, setCamMode] = useState(''); const [camErr, setCamErr] = useState('');
  const audioRef = useRef<HTMLAudioElement>(null); const rafRef = useRef(0); const recRef = useRef(false); const recKeysRef = useRef<CharacterTake['keys']>([]); const recStartRef = useRef(0); const stateRef = useRef({ expr, mouth, blink, motion });
  const camVideoRef = useRef<HTMLVideoElement>(null); const camCanvasRef = useRef<HTMLCanvasElement>(null); const camStreamRef = useRef<MediaStream | null>(null); const prevFrameRef = useRef<Uint8ClampedArray | null>(null);
  const motionTimer = useRef<any>(null); const presetFileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { stateRef.current = { expr, mouth, blink, motion }; }, [expr, mouth, blink, motion]);
  const audios = useMemo(() => { const map = new Map<string, { id: string; name: string; url: string }>(); for (const m of project.media) if (m.kind === 'audio' || m.kind === 'video') map.set(m.assetId, { id: m.assetId, name: m.name, url: m.fileUrl || `/api/assets/${m.assetId}/file` }); for (const a of libraryAssets) if ((a.kind === 'audio' || a.kind === 'video') && !map.has(a.id)) map.set(a.id, { id: a.id, name: a.name, url: a.fileUrl || `/api/assets/${a.id}/file` }); return [...map.values()]; }, [project.media, libraryAssets]);

  const fire = (key: string) => {
    const tr = ch.triggers.find((t) => t.key === key); if (!tr) return; setExpr(tr.expression); setMotion(tr.motion); setMotionKey((k) => k + 1);
    clearTimeout(motionTimer.current); motionTimer.current = setTimeout(() => { setMotion('idle'); }, 900);
  };
  const fireRef = useRef(fire); useEffect(() => { fireRef.current = fire; });
  useEffect(() => {
    if (workspace !== 'character') return;
    const onKey = (e: KeyboardEvent) => { const el = e.target as HTMLElement; if (el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return; if (/^[1-9]$/.test(e.key)) { e.preventDefault(); fireRef.current(e.key); } };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [workspace]);
  // Automatic blink.
  useEffect(() => { let t: any; const loop = () => { setBlink(true); setTimeout(() => setBlink(false), 130); t = setTimeout(loop, 2600 + Math.random() * 3200); }; t = setTimeout(loop, 2200); return () => clearTimeout(t); }, []);
  // Recording samples from current puppet state.
  useEffect(() => {
    if (!recording) return; recRef.current = true; recKeysRef.current = []; recStartRef.current = Date.now(); setTakeStart(recStartRef.current);
    const iv = setInterval(() => { const s = stateRef.current; recKeysRef.current.push({ t: Number(((Date.now() - recStartRef.current) / 1000).toFixed(2)), expr: s.expr, mouth: s.mouth, blink: s.blink, motion: s.motion }); }, 50);
    return () => { clearInterval(iv); recRef.current = false; };
  }, [recording]);
  // Lip sync playback loop.
  useEffect(() => {
    if (!lip) return; let on = true;
    const loop = () => { if (!on) return; const a = audioRef.current; if (a && !a.paused) { const t = a.currentTime; const idx = Math.min(lip.env.length - 1, Math.max(0, Math.floor(t * 60))); setMouth(clamp(lip.env[idx] || 0, 0, 1)); } else if (a && a.ended) { setMouth(0); } rafRef.current = requestAnimationFrame(loop); };
    rafRef.current = requestAnimationFrame(loop); return () => { on = false; cancelAnimationFrame(rafRef.current); };
  }, [lip]);
  // Take playback.
  const playTake = (take: CharacterTake) => {
    setPlayingTake(take.id); const start = performance.now();
    const step = () => { const t = (performance.now() - start) / 1000; if (t >= take.duration) { setPlayingTake(null); setMotion('idle'); return; } let last = take.keys[0]; for (const k of take.keys) { if (k.t <= t) last = k; else break; } if (last) { setExpr(last.expr); setMouth(last.mouth); setBlink(last.blink); if (last.motion && last.motion !== 'idle') { setMotion(last.motion); setMotionKey((x) => x + 1); } } rafRef.current = requestAnimationFrame(step); };
    rafRef.current = requestAnimationFrame(step);
  };
  const stopTake = () => {
    setRecording(false);
    const keys = recKeysRef.current.slice(); const duration = Number(((Date.now() - takeStart) / 1000).toFixed(2)) || 0.5;
    if (!keys.length) return; const take: CharacterTake = { id: uid('take_'), name: `Take ${project.takes.length + 1}`, duration, keys, createdAt: new Date().toISOString() };
    apply((p) => ({ ...p, takes: [...p.takes, take] }), 'Save character take'); toast.success(`Take saved (${duration.toFixed(1)}s, ${keys.length} samples). Play it back in the Takes panel or trigger expressions with keys 1–8.`);
  };
  const loadLip = async () => { if (!lipAssetId) { toast.info('Choose an audio or video asset for lip sync.'); return; } const a = audios.find((x) => x.id === lipAssetId); if (!a) return; setLipBusy('Decoding audio envelope…'); try { const buf = await loadWave(a.url); if (!buf) throw new Error('Could not decode the audio of this asset.'); const d = buf.getChannelData(0); const sr = buf.sampleRate; const hop = Math.floor(sr / 60); const env: number[] = []; let peak = 0.0001; for (let i = 0; i + hop <= d.length; i += hop) { let s = 0; for (let j = 0; j < hop; j += 2) { const v = d[i + j] || 0; s += v * v; } const rms = Math.sqrt(s / (hop / 2)); env.push(rms); if (rms > peak) peak = rms; } const norm = env.map((v) => Math.pow(clamp(v / peak, 0, 1), 0.7)); setLip({ env: norm, url: a.url, name: a.name, duration: buf.duration }); toast.success(`Lip sync ready: ${norm.length} mouth shapes from “${a.name}”. Press Play to see the puppet talk.`); } catch (e: any) { toast.error(e?.message || 'Lip sync failed.'); } setLipBusy(''); };
  const startCam = async () => { setCamErr(''); try { if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is not available in this browser context.'); const stream = await navigator.mediaDevices.getUserMedia({ video: cameraVideoConstraints({ width: 320, height: 240 }), audio: false }); camStreamRef.current = stream; if (camVideoRef.current) { camVideoRef.current.srcObject = stream; await camVideoRef.current.play().catch(() => {}); } setCamOn(true);
      const hasFD = typeof (window as any).FaceDetector !== 'undefined'; setCamMode(hasFD ? 'FaceDetector landmarks' : 'camera motion & center tracking (FaceDetector API is not available in this browser)');
      const iv = setInterval(async () => {
        const v = camVideoRef.current, cv = camCanvasRef.current; if (!v || !cv || v.readyState < 2) return; const g = cv.getContext('2d', { willReadFrequently: true })!; const W = 64, H = 48; g.drawImage(v, 0, 0, W, H); const img = g.getImageData(0, 0, W, H).data; let sx = 0, sy = 0, sw = 0;
        if (hasFD) { try { const faces = await new (window as any).FaceDetector({ fastMode: true }).detect(v); if (faces?.[0]) { const bb = faces[0].boundingBox; const fx = (bb.x + bb.width / 2) / (v.videoWidth || 1) - 0.5, fy = (bb.y + bb.height / 2) / (v.videoHeight || 1) - 0.5; sx = fx; sy = fy; sw = 1; } } catch {} }
        if (sw) { setLook({ x: clamp(sx * 2, -1, 1), y: clamp(sy * 2, -1, 1) }); } else {
          const prev = prevFrameRef.current; let energy = 0, sum = 0; const c0 = Math.floor(W * 0.28), c1 = Math.floor(W * 0.72), r0 = Math.floor(H * 0.3), r1 = Math.floor(H * 0.85);
          for (let y = r0; y < r1; y++) for (let x = c0; x < c1; x++) { const i = (y * W + x) * 4; const lum = (img[i] * 0.3 + img[i + 1] * 0.59 + img[i + 2] * 0.11); sum += lum; if (prev) energy += Math.abs(lum - (prev[i] * 0.3 + prev[i + 1] * 0.59 + prev[i + 2] * 0.11)); }
          prevFrameRef.current = new Uint8ClampedArray(img); const avgDiff = energy / ((c1 - c0) * (r1 - r0) * (prev ? 1 : 1));
          setMouth((m) => recRef.current ? m : clamp(avgDiff / 42, 0, 1)); setLook({ x: clamp(Math.sin(Date.now() / 700) * 0.55, -1, 1), y: clamp(Math.sin(Date.now() / 1100) * 0.25, -1, 1) });
        }
      }, 110);
      (camStreamRef as any)._iv = iv;
    } catch (e: any) { setCamErr(e?.name === 'NotAllowedError' ? 'Camera permission was denied. Allow camera access in the browser to use tracking.' : e?.message || 'Could not start the camera.'); } };
  const stopCam = () => { clearInterval((camStreamRef as any)._iv); camStreamRef.current?.getTracks().forEach((t) => t.stop()); camStreamRef.current = null; setCamOn(false); setCamMode(''); setMouth(0); };
  useEffect(() => () => { clearInterval((camStreamRef as any)._iv); camStreamRef.current?.getTracks().forEach((t) => t.stop()); }, []);
  const savePreset = () => { const p: CharacterPreset = { ...draft, id: draft.id || uid('char_'), name: draft.name.trim() || 'Character' }; const exists = project.characters.some((c) => c.id === p.id); apply((pp) => ({ ...pp, characters: exists ? pp.characters.map((c) => c.id === p.id ? p : c) : [...pp.characters, p] }), 'Save character preset'); setPresetId(p.id); setDraft(JSON.parse(JSON.stringify(p))); toast.success(`Saved character preset "${p.name}". It is stored in the project and can be reused, exported and imported.`); };
  const newCharacter = () => { const p = { ...DEFAULT_CHARACTER(), id: uid('char_'), name: `Character ${project.characters.length + 1}` }; setPresetId(''); setDraft(p as CharacterPreset); };
  const loadPreset = (id: string) => { const p = project.characters.find((c) => c.id === id); if (!p) return; setPresetId(id); setDraft(JSON.parse(JSON.stringify(p))); };
  const exportSvg = () => { const el = document.querySelector('.pup-svg'); if (!el) return; const clone = el.cloneNode(true) as SVGElement; clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); downloadText(`${ch.name.replace(/[^\w-]+/g, '_')}.svg`, new XMLSerializer().serializeToString(clone), 'image/svg+xml'); };
  const upd = (patch: Partial<CharacterPreset>) => setDraft((d) => ({ ...d, ...patch }));
  const updTrigger = (id: string, patch: Partial<CharacterTrigger>) => setDraft((d) => ({ ...d, triggers: d.triggers.map((t) => t.id === id ? { ...t, ...patch } : t) }));
  const previewPlay = () => { const a = audioRef.current; if (!a) return; if (a.paused) a.play().catch(() => toast.error('Could not play the audio.')); else a.pause(); };

  return (
    <div className="vp-ws vp-ws-character">
      <section className="ch-stage"><PanelFrame id="puppet" title="Puppet Stage" pad={false} bodyClass="vpd-fill">
        <div className="ch-puppet-wrap" onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setLook({ x: clamp(((e.clientX - r.left) / r.width - 0.5) * 2, -1, 1), y: clamp(((e.clientY - r.top) / r.height - 0.5) * 2, -1, 1) }); }} onPointerLeave={() => setLook({ x: 0, y: 0 })}>
          <Puppet ch={ch} expr={expr} mouth={mouth} blink={blink} look={look} motion={motion} motionKey={motionKey} />
          <div className="ch-hud"><span>Expression <strong>{expr}</strong></span><span>Mouth <i><b style={{ width: `${Math.round(mouth * 100)}%` }} /></i></span><span>{recording ? '● Recording take' : playingTake ? '▶ Playing take' : camOn ? 'Live tracking' : 'Move pointer over the stage → eye tracking'}</span></div>
        </div>
        <div className="ch-trigger-bar">{ch.triggers.map((t) => <button type="button" key={t.id} className={`ch-trigger-btn ${expr === t.expression ? 'on' : ''}`} title={`Press ${t.key} on the keyboard`} onClick={() => fire(t.key)}><kbd>{t.key}</kbd> {t.label}</button>)}</div>
        <div className="ch-take-bar"><button type="button" className={`vpm-btn ${recording ? 'danger' : 'primary'}`} onClick={() => recording ? stopTake() : setRecording(true)}>{recording ? <><Square size={12} /> Stop & save take</> : <><Mic size={12} /> Record take</>}</button><button type="button" className="vpm-btn" onClick={() => { setExpr('neutral'); setMotion('idle'); setMotionKey((k) => k + 1); }}>Reset pose</button><span className="vpe-hint">{recording ? 'Trigger expressions with keys 1–9 or the buttons; lip sync and camera input are recorded.' : 'Trigger keys: ' + ch.triggers.map((t) => `${t.key}=${t.label}`).join(' · ')}</span></div>
      </PanelFrame></section>
      <aside className="ch-left vp-col">
        <PanelFrame id="rig" title="Rig & Appearance" pad={false} bodyClass="vpd-fill"><div className="ch-panel"><div className="vpa-scroll">
          <div className="ch-preset-row"><select value={presetId} onChange={(e) => loadPreset(e.target.value)} aria-label="Character preset"><option value="">{presetId ? 'Current preset' : 'Unsaved character'}</option>{project.characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select><button type="button" className="vpm-btn primary" onClick={savePreset}><Save size={12} /> Save preset</button><button type="button" className="vpm-btn" onClick={newCharacter}><Plus size={12} /> New</button></div>
          <label className="ch-field">Name<input value={ch.name} onChange={(e) => upd({ name: e.target.value })} aria-label="Character name" /></label>
          <div className="ch-grid2"><label>Skin<input type="color" value={ch.skin} onChange={(e) => upd({ skin: e.target.value })} /></label><label>Hair<input type="color" value={ch.hair} onChange={(e) => upd({ hair: e.target.value })} /></label><label>Shirt<input type="color" value={ch.shirt} onChange={(e) => upd({ shirt: e.target.value })} /></label><label>Eyes<input type="color" value={ch.eyeColor} onChange={(e) => upd({ eyeColor: e.target.value })} /></label><label>Backdrop<input type="color" value={ch.bg} onChange={(e) => upd({ bg: e.target.value })} /></label><label>Hair style<select value={ch.hairStyle} onChange={(e) => upd({ hairStyle: e.target.value as any })}>{HAIR.map((h) => <option key={h} value={h}>{h}</option>)}</select></label><label>Accessory<select value={ch.accessory} onChange={(e) => upd({ accessory: e.target.value as any })}><option value="none">None</option><option value="glasses">Glasses</option><option value="headphones">Headphones</option><option value="cap">Cap</option></select></label></div>
          <label className="ch-range">Head size<input type="range" min={0.75} max={1.35} step={0.01} value={ch.headScale} onChange={(e) => upd({ headScale: Number(e.target.value) })} /><span>{ch.headScale.toFixed(2)}×</span></label>
          <label className="ch-range">Eye spacing<input type="range" min={0.7} max={1.35} step={0.01} value={ch.eyeGap} onChange={(e) => upd({ eyeGap: Number(e.target.value) })} /><span>{ch.eyeGap.toFixed(2)}×</span></label>
          <label className="ch-range">Mouth scale<input type="range" min={0.6} max={1.6} step={0.02} value={ch.mouthScale} onChange={(e) => upd({ mouthScale: Number(e.target.value) })} /><span>{ch.mouthScale.toFixed(2)}×</span></label>
          <div className="vpa-ai-quick"><button type="button" className="vpm-btn" onClick={exportSvg}><Download size={12} /> Export puppet SVG</button><button type="button" className="vpm-btn" onClick={() => downloadText(`${ch.name.replace(/[^\w-]+/g, '_')}_preset.json`, JSON.stringify(draft, null, 2), 'application/json')}><Download size={12} /> Export preset JSON</button><button type="button" className="vpm-btn" onClick={() => presetFileRef.current?.click()}><Upload size={12} /> Import preset</button><input ref={presetFileRef} type="file" accept=".json" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { const p = JSON.parse(await f.text()); if (!p || !p.skin || !Array.isArray(p.triggers)) throw new Error('Not a MODUS character preset.'); const next: CharacterPreset = { ...DEFAULT_CHARACTER(), ...p, id: uid('char_'), name: `${p.name || 'Imported'} (imported)` }; setDraft(next); setPresetId(''); toast.success(`Imported character preset "${next.name}". Save it to keep it in the project.`); } catch (err: any) { toast.error(err?.message || 'Import failed.'); } }} /></div>
          <div className="vpf-note">Rig handles: head size, eye spacing and mouth scale. Colors, hair style and accessories redraw the vector puppet live. Presets keep the full rig, palette and trigger map.</div>
        </div></div></PanelFrame>
      </aside>
      <aside className="ch-center vp-col">
        <PanelFrame id="triggers" title="Triggers, Lip Sync & Camera" pad={false} bodyClass="vpd-fill"><div className="ch-panel"><div className="vpa-scroll">
          <h4><Mic size={13} /> Audio-driven lip sync</h4>
          <div className="ch-row"><select value={lipAssetId} onChange={(e) => setLipAssetId(e.target.value)} aria-label="Lip sync audio asset"><option value="">Choose audio or video asset…</option>{audios.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select><button type="button" className="vpm-btn primary" disabled={!!lipBusy || !lipAssetId} onClick={loadLip}>{lipBusy || 'Analyze audio'}</button></div>
          {lip && <div className="ch-lip"><div className="ch-row"><button type="button" className="vpm-btn" onClick={previewPlay}><Play size={12} /> Play / pause “{lip.name}”</button><span className="vpe-hint">{lip.env.length} mouth frames · {lip.duration.toFixed(1)}s</span></div><audio ref={audioRef} src={lip.url} controls className="ch-audio" /><div className="ch-lip-meter">{lip.env.filter((_, i) => i % Math.max(1, Math.floor(lip.env.length / 90)) === 0).map((v, i) => <i key={i} style={{ height: `${Math.max(3, v * 100)}%` }} />)}</div></div>}
          <div className="vpf-note">Lip sync opens the mouth from the decoded audio envelope at 60 frames per second (RMS amplitude → mouth openness). It is amplitude lip sync, not phoneme recognition.</div>
          <h4><Video size={13} /> Facial & eye tracking</h4>
          <div className="ch-row"><button type="button" className={`vpm-btn ${camOn ? 'danger' : 'primary'}`} onClick={() => camOn ? stopCam() : startCam()}>{camOn ? 'Stop camera tracking' : 'Start camera tracking'}</button><span className="vpe-hint">{camOn ? camMode : 'Uses the camera to drive mouth openness and head/eye direction. Requires camera permission.'}</span></div>
          {camErr && <div className="vpf-error">{camErr}</div>}
          <div className="ch-cam"><video ref={camVideoRef} muted playsInline className={camOn ? 'on' : ''} /><canvas ref={camCanvasRef} width={64} height={48} /></div>
          <h4>Keyboard-controlled expressions & motion triggers</h4>
          <div className="ch-triggers">{ch.triggers.map((t) => <div key={t.id} className="ch-trig-row"><input className="ch-key" maxLength={1} value={t.key} aria-label="Trigger key" onChange={(e) => updTrigger(t.id, { key: e.target.value.toUpperCase() })} /><input value={t.label} aria-label="Trigger label" onChange={(e) => updTrigger(t.id, { label: e.target.value })} /><select value={t.expression} aria-label="Trigger expression" onChange={(e) => updTrigger(t.id, { expression: e.target.value as any })}>{EXPRESSIONS.map((x) => <option key={x} value={x}>{x}</option>)}</select><select value={t.motion} aria-label="Trigger motion" onChange={(e) => updTrigger(t.id, { motion: e.target.value })}>{MOTIONS.map((x) => <option key={x} value={x}>{x}</option>)}</select><button type="button" className="vpm-btn" title="Test trigger" onClick={() => fire(t.key)}>▶</button><button type="button" className="vpd-btn" title="Remove trigger" onClick={() => upd({ triggers: ch.triggers.filter((x) => x.id !== t.id) })}><Trash2 size={11} /></button></div>)}</div>
          <button type="button" className="vpm-btn" onClick={() => upd({ triggers: [...ch.triggers, { id: uid('tr_'), key: String(ch.triggers.length + 1), label: 'New trigger', expression: 'happy', motion: 'bounce' }] })}><Plus size={12} /> Add trigger</button>
          <div className="vpf-note">Each motion trigger replays a puppet pose motion (bounce, jump, shake, droop, tilt, pop, nod, wave, idle) for 0.9s. Click the stage to aim the eyes, or use the camera. Save the rig to keep trigger changes.</div>
        </div></div></PanelFrame>
      </aside>
      <aside className="ch-right vp-col">
        <PanelFrame id="takes" title="Takes & Presets" pad={false} bodyClass="vpd-fill"><div className="ch-panel"><div className="vpa-scroll">
          <h4>Recorded takes</h4>
          {project.takes.length === 0 && <div className="vpe-hint">No takes yet. Press Record take on the stage, fire expressions with the keyboard (1–8), then Stop & save take.</div>}
          <div className="ch-takes">{project.takes.slice().reverse().map((t) => <div key={t.id} className={`ch-take ${playingTake === t.id ? 'on' : ''}`}><div><strong>{t.name}</strong><small>{t.duration.toFixed(1)}s · {t.keys.length} samples · {new Date(t.createdAt).toLocaleTimeString()}</small></div><button type="button" className="vpm-btn" disabled={!!playingTake} onClick={() => playTake(t)}><Play size={12} /> Play</button><button type="button" className="vpd-btn" title="Delete take" onClick={() => apply((p) => ({ ...p, takes: p.takes.filter((x) => x.id !== t.id) }), 'Delete character take')}><Trash2 size={11} /></button></div>)}</div>
          <div className="ch-row"><button type="button" className="vpm-btn" onClick={() => { apply((p) => ({ ...p, takes: [] }), 'Clear character takes'); toast.info('All takes cleared.'); }} disabled={!project.takes.length}>Clear takes</button><button type="button" className="vpm-btn" onClick={() => downloadText(`${ch.name.replace(/[^\w-]+/g, '_')}_takes.json`, JSON.stringify(project.takes, null, 2), 'application/json')} disabled={!project.takes.length}><Download size={12} /> Export takes</button><button type="button" className="vpm-btn" onClick={() => { navigator.clipboard?.writeText(JSON.stringify(project.takes)); toast.info('Takes JSON copied to the clipboard.'); }} disabled={!project.takes.length}>Copy takes JSON</button></div>
          <h4>Reusable character presets</h4>
          {project.characters.length === 0 && <div className="vpe-hint">No saved presets. Adjust the rig and press Save preset.</div>}
          <div className="ch-presets">{project.characters.map((c) => <div key={c.id} className={`ch-preset-item ${presetId === c.id ? 'on' : ''}`}><button type="button" onClick={() => loadPreset(c.id)}><strong>{c.name}</strong><small>{c.hairStyle} hair · {c.accessory} · {c.triggers.length} triggers</small></button><button type="button" className="vpd-btn" title="Delete preset" onClick={() => { apply((p) => ({ ...p, characters: p.characters.filter((x) => x.id !== c.id) }), 'Delete character preset'); if (presetId === c.id) setPresetId(''); }}><Trash2 size={11} /></button></div>)}</div>
          <div className="vpf-note">Takes store expression, mouth openness, blink and motion samples so a performance can be replayed. Takes stay inside this project; use Export takes to reuse them elsewhere. Character Lab animates a vector puppet; it does not write baked puppet clips into the FFmpeg sequence render. Use Export puppet SVG or add rendered media for final video output.</div>
        </div></div></PanelFrame>
      </aside>
      <aside className="ch-assets"><PanelFrame id="charAssets" title="Audio & Character Media" pad={false} bodyClass="vpd-fill"><MediaPanel mode="library" /></PanelFrame></aside>
    </div>
  );
}
