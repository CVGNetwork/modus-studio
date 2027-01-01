import { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, Square, Volume2 } from 'lucide-react';
import { uploadAsset } from '../../lib/api';
import { micAudioConstraints } from '../../lib/devices';
import { EFFECTS, defaultParams } from '../../lib/videoPro/catalog';
import { addClipToTimeline, clamp, fmtTc, getClip, getMedia, getTrack, mediaFromAsset, r3 } from '../../lib/videoPro/engine';
import { downloadText } from '../../lib/videoPro/download';
import type { Clip } from '../../lib/videoPro/types';
import { appendClipEffect } from './EffectPanels';
import { Waveform, loadWave } from './TimelinePanel';
import { useVp } from './ctx';

const audioDef = (id: string) => EFFECTS.find((e) => e.id === id)!;

export function AudioMixerPanel() {
  const vp = useVp(); const { project, apply, playing, playhead } = vp; const aTracks = project.tracks.filter((t) => t.kind === 'audio').sort((a, b) => a.order - b.order);
  const vTracks = project.tracks.filter((t) => t.kind === 'video' && project.clips.some((c) => c.trackId === t.id && c.kind === 'video')).sort((a, b) => a.order - b.order);
  const [levels, setLevels] = useState<Record<string, number>>({});
  useEffect(() => { if (!playing) return; const id = setInterval(() => { const lv: Record<string, number> = {}; for (const t of [...aTracks, ...vTracks]) { const active = project.clips.some((c) => c.trackId === t.id && (c.kind === 'audio' || c.kind === 'video') && playhead >= c.start && playhead < c.start + c.duration); lv[t.id] = active && !t.muted && !t.hidden ? 25 + Math.random() * 60 * (t.volume ?? 1) : 0; } setLevels(lv); }, 140); return () => clearInterval(id); }, [playing, playhead, project, aTracks.length, vTracks.length]);
  const strip = (t: any, isAudio: boolean) => {
    const db = t.volume <= 0.001 ? -60 : Math.round(20 * Math.log10(t.volume) * 10) / 10;
    const setVol = (v: number) => apply((p) => ({ ...p, tracks: p.tracks.map((x) => x.id === t.id ? { ...x, volume: v } : x) }), 'Track volume');
    return (
      <div key={t.id} className={`vpa-strip ${t.muted || t.hidden ? 'is-off' : ''}`} data-mixer-track={t.id} style={{ ['--track-color' as any]: t.color }}>
        <div className="vpa-strip-name">{t.name}<small>{isAudio ? 'Audio' : 'Video'}</small></div>
        <div className="vpa-pan" title="Pan is fixed to center in this build">C</div>
        <div className="vpa-fader-wrap">
          <div className="vpa-meter"><i style={{ height: `${Math.min(100, levels[t.id] || (t.muted ? 0 : 8))}%` }} /></div>
          <input className="vpa-fader" type="range" min={0} max={2} step={0.01} value={t.volume ?? 1} aria-label={`${t.name} volume`} onChange={(e) => setVol(Number(e.target.value))} />
        </div>
        <div className="vpa-db">{db <= -59 ? '-∞' : `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`}</div>
        <div className="vpa-sbtns">
          <button type="button" className={t.muted ? 'on mute' : ''} title="Mute track" onClick={() => apply((p) => ({ ...p, tracks: p.tracks.map((x) => x.id === t.id ? { ...x, muted: !x.muted } : x) }), 'Mute track')}>M</button>
          <button type="button" className={t.solo ? 'on solo' : ''} title="Solo track" onClick={() => apply((p) => ({ ...p, tracks: p.tracks.map((x) => x.id === t.id ? { ...x, solo: !x.solo } : x) }), 'Solo track')}>S</button>
        </div>
      </div>
    );
  };
  return (
    <div className="vpa-mixer">
      <div className="vpa-mixer-head"><strong>Track Mixer</strong><span>Faders change preview volume and the exported audio mix (baked clips only in export when keyframed). Meter is an activity estimate from playing clips.</span></div>
      <div className="vpa-strips">{aTracks.map((t) => strip(t, true))}{vTracks.map((t) => strip(t, false))}</div>
      {aTracks.length === 0 && vTracks.length === 0 && <div className="vpe-hint">No audio tracks.</div>}
    </div>
  );
}

function clipAudioClips(project: any): Clip[] { return project.clips.filter((c: Clip) => c.kind === 'audio' || (c.kind === 'video')); }
export function WaveformPanel({ initialMode = 'wave' }: { initialMode?: 'wave' | 'spectral' }) {
  const vp = useVp(); const { project, apply, playhead, selectedId, select, fps, toast } = vp;
  const list = clipAudioClips(project); const clip = getClip(project, selectedId && (getClip(project, selectedId)?.kind === 'audio' || getClip(project, selectedId)?.kind === 'video') ? selectedId : null) || list[0];
  const [sel, setSel] = useState<[number, number] | null>(null); const [wave, setWave] = useState<'wave' | 'spectral'>(initialMode);
  const media = clip ? getMedia(project, clip.assetId) : undefined; const url = media?.fileUrl;
  const addFx = (id: string) => { if (!clip) return; const def = audioDef(id); if (!def) return; apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? appendClipEffect(c, def) : c) }), `Add ${def.label}`); toast.success(`${def.label} added to ${clip.name}.`); };
  const canvasRef = useRef<HTMLCanvasElement>(null); const [specStatus, setSpecStatus] = useState('Decode audio to see the spectral display.');
  const centerFreq = sel ? Math.round(60 * Math.pow(10000 / 60, (1 - (sel[0] + sel[1]) / 2 / 100))) : 1000;
  useEffect(() => {
    if (wave !== 'spectral' || !url) return; let cancelled = false;
    (async () => {
      const buf = await loadWave(url); if (!buf || cancelled) { setSpecStatus('Could not decode this audio for the spectral display.'); return; }
      const cv = canvasRef.current; if (!cv) return; const W = cv.clientWidth || 640, H = cv.clientHeight || 220; const dpr = Math.min(2, window.devicePixelRatio || 1); cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); const ctx = cv.getContext('2d'); if (!ctx) return; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#060912'; ctx.fillRect(0, 0, W, H);
      const data = buf.getChannelData(0); const sr = buf.sampleRate; const dur = Math.min(buf.duration - clip!.inPoint, clip!.duration * clip!.speed); const cols = Math.min(220, Math.floor(W / 2)), rows = 64; const bands = Array.from({ length: rows }, (_, i) => 55 * Math.pow(12000 / 55, i / (rows - 1))); const N = 1024;
      const grid: number[][] = [];
      for (let c = 0; c < cols; c++) { const startSec = clip!.inPoint + (c / cols) * dur; const s0 = Math.floor(startSec * sr); let colMax = 1e-9; const col: number[] = [];
        for (let r = 0; r < rows; r++) { const f = bands[r]; const w = 2 * Math.PI * f / sr; const coeff = 2 * Math.cos(w); let s1 = 0, s2 = 0; for (let n = 0; n < N; n += 3) { const x = data[s0 + n] || 0; const s0v = x + coeff * s1 - s2; s2 = s1; s1 = s0v; } const power = Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2)) / N; col.push(power); if (power > colMax) colMax = power; }
        grid.push(col.map((v) => Math.log10(1 + (v / colMax) * 60) / Math.log10(61)));
      }
      for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) { const v = Math.max(0, Math.min(1, grid[c][r])); const R = Math.round(8 + 255 * Math.pow(v, 1.7)); const G = Math.round(6 + 200 * Math.pow(v, 2.6)); const B = Math.round(35 + 210 * Math.pow(v, 0.8) * (1 - v * 0.6)); ctx.fillStyle = `rgb(${Math.min(255, R)},${Math.min(255, G)},${Math.min(255, B)})`; ctx.fillRect((c / cols) * W, H - ((r + 1) / rows) * H, W / cols + 0.6, H / rows + 0.6); }
      ctx.fillStyle = 'rgba(255,255,255,.65)'; ctx.font = '10px monospace'; ctx.textAlign = 'left'; for (const f of [100, 500, 1000, 3000, 8000, 12000]) { const y = H - (Math.log(f / 55) / Math.log(12000 / 55)) * H; ctx.fillText(`${f >= 1000 ? (f / 1000).toFixed(f >= 10000 ? 0 : 1) + 'k' : f} Hz`, 4, Math.max(10, Math.min(H - 2, y - 2))); ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(0, y, W, 1); ctx.fillStyle = 'rgba(255,255,255,.65)'; }
      setSpecStatus(`Spectral band-energy view · ${cols} time slices × ${rows} log bands · Goertzel analysis of the decoded clip audio`);
    })();
    return () => { cancelled = true; };
  }, [wave, url, clip?.id, clip?.inPoint, clip?.duration, clip?.speed]);
  if (!clip) return <div className="vpe-empty">Add an audio or video clip to the timeline to edit its waveform, spectrum and audio effects.</div>;
  return (
    <div className="vpa-wave-root">
      <div className="vpa-wave-toolbar">
        <label>Clip <select value={clip.id} aria-label="Audio clip to edit" onChange={(e) => { select(e.target.value); setSel(null); }}>{list.map((c) => <option key={c.id} value={c.id}>{c.kind === 'audio' ? '♪' : '🎬'} {c.name} ({getTrack(project, c.trackId)?.name})</option>)}</select></label>
        <button type="button" className={`vpm-btn ${wave === 'wave' ? 'on' : ''}`} onClick={() => setWave('wave')}>Waveform</button><button type="button" className={`vpm-btn ${wave === 'spectral' ? 'on' : ''}`} onClick={() => setWave('spectral')}>Spectral</button>
        <span className="vpa-wave-info">{clip.inPoint.toFixed(2)}s → {(clip.inPoint + clip.duration * clip.speed).toFixed(2)}s · {clip.speed}× · vol {Math.round((clip.volume ?? 1) * 100)}% · {clip.audioEffects.length} FX</span>
      </div>
      <div className="vpa-wave-body">
        {wave === 'wave' ? (url ? <div className="vpa-bigwave"><Waveform url={url} color="#34d399" inPoint={clip.inPoint} duration={clip.duration} speed={clip.speed} height={190} /><div className="vpa-playline" style={{ left: `${clamp((playhead - clip.start) / clip.duration, 0, 1) * 100}%` }} /></div> : <div className="vpe-empty">Media offline for this clip.</div>)
          : <div className="vpa-spec-wrap"><canvas ref={canvasRef} className="vpa-spec" onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); const y = clamp(1 - (e.clientY - r.top) / r.height, 0, 1); setSel([y * 100, y * 100]); (e.currentTarget as HTMLElement).dataset.dragY = String(e.clientY); e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture?.(e.pointerId)) { const r = e.currentTarget.getBoundingClientRect(); const y0 = clamp(1 - (Number(e.currentTarget.dataset.dragY || e.clientY) - r.top) / r.height, 0, 1), y1 = clamp(1 - (e.clientY - r.top) / r.height, 0, 1); setSel([Math.min(y0, y1) * 100, Math.max(y0, y1) * 100]); } }} onPointerUp={(e) => { e.currentTarget.releasePointerCapture?.(e.pointerId); }} title="Drag across a frequency band to select it for spectral repair" />
            {sel && <div className="vpa-spec-sel" style={{ top: `${sel[0]}%`, height: `${Math.max(1.5, sel[1] - sel[0])}%` }}><span>{sel[1] - sel[0] < 3 ? 'Click-drag a wider band' : `~${centerFreq} Hz · drag to select`}</span></div>}
            <div className="vpa-spec-foot"><span>{specStatus}</span>{sel && sel[1] - sel[0] >= 3 && <button type="button" className="vpm-btn primary" title="Add a narrow notch filter at the selected frequency (rendered by FFmpeg)" onClick={() => { apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, audioChain: [...(c.audioChain || []), `equalizer=f=${centerFreq}:t=q:w=2:g=-24`] } : c) }), 'Spectral repair'); toast.success(`Spectral repair: notch at ~${centerFreq} Hz added to "${clip.name}". It is applied in the FFmpeg export audio chain.`); }}>Apply spectral repair (notch {centerFreq} Hz)</button>}</div></div>}
      </div>
      <div className="vpa-wave-actions">
        <button type="button" className="vpm-btn" onClick={() => addFx('audio_gain')}>Normalize gain +3 dB</button>
        <button type="button" className="vpm-btn" onClick={() => { addFx('audio_loudness'); }}>Loudness −16 LUFS</button>
        <button type="button" className="vpm-btn" onClick={() => addFx('audio_denoise')}>Noise reduction</button>
        <button type="button" className="vpm-btn" onClick={() => addFx('audio_restoration')}>Restoration</button>
        <button type="button" className="vpm-btn" onClick={() => addFx('audio_voice_focus')}>Voice focus</button>
        <button type="button" className="vpm-btn" onClick={() => addFx('audio_compressor')}>Compressor</button>
        <button type="button" className="vpm-btn" onClick={() => addFx('audio_limiter')}>Limiter</button>
        <button type="button" className="vpm-btn" onClick={() => addFx('audio_reverb')}>Reverb</button>
        <button type="button" className="vpm-btn" onClick={() => addFx('audio_delay')}>Delay</button>
        <button type="button" className="vpm-btn" onClick={() => addFx('audio_pitch')}>Pitch shift</button>
        <button type="button" className="vpm-btn" onClick={() => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, reversed: !c.reversed } : c) }), 'Reverse audio')}>{clip.reversed ? 'Un-reverse' : 'Reverse'}</button>
        {clip.audioChain?.length ? <button type="button" className="vpm-btn" onClick={() => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, audioChain: [] } : c) }), 'Clear spectral repairs')}>Clear {clip.audioChain.length} spectral repair{clip.audioChain.length === 1 ? '' : 's'}</button> : null}
      </div>
    </div>
  );
}

export function AudioLevelsPanel() {
  const vp = useVp(); const { project, apply, selectedId, toast, goEncode } = vp; const clips = clipAudioClips(project); const clip = getClip(project, selectedId && clips.some((c) => c.id === selectedId) ? selectedId : null) || clips.find((c) => c.kind === 'audio') || clips[0];
  const media = clip ? getMedia(project, clip.assetId) : undefined; const [stats, setStats] = useState<any>(null); const [status, setStatus] = useState('');
  const measure = async () => { if (!clip || !media?.fileUrl) { toast.info('Select an audio clip or video clip with sound first.'); return; } setStatus('Measuring decoded audio…'); try { const buf = await loadWave(media.fileUrl); if (!buf) throw new Error('Could not decode audio.'); const d = buf.getChannelData(0); const sr = buf.sampleRate; const s0 = Math.floor(clip.inPoint * sr), s1 = Math.min(d.length, Math.floor((clip.inPoint + clip.duration * clip.speed) * sr)); let sum = 0, peak = 0, count = 0; for (let i = s0; i < s1; i += 2) { const v = d[i] || 0; sum += v * v; if (Math.abs(v) > peak) peak = Math.abs(v); count++; } const rms = Math.sqrt(sum / Math.max(1, count)); const rmsDb = rms > 0.000001 ? 20 * Math.log10(rms) : -90; const peakDb = peak > 0.000001 ? 20 * Math.log10(peak) : -90; const lufs = rms > 0.000001 ? -0.691 + 10 * Math.log10(rms * rms) - 3 : -70; setStats({ rmsDb, peakDb, lufs, duration: (s1 - s0) / sr, sampleRate: sr, channels: buf.numberOfChannels }); setStatus('Measurement based on decoded source audio before clip effects. Final loudness is set by the export chain (loudnorm / alimiter).'); } catch (e: any) { setStatus(e?.message || 'Measurement failed.'); } };
  const addFx = (id: string) => { if (!clip) return; apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? appendClipEffect(c, audioDef(id)) : c) }), 'Mastering effect'); toast.success(`${audioDef(id).label} added.`); };
  return (
    <div className="vpa-master">
      <div className="vpa-master-head"><strong>Loudness & Mastering</strong><span>{clip ? `Target: ${clip.name}` : 'No audio clip selected'}</span></div>
      <div className="vpa-master-actions"><button type="button" className="vpm-btn primary" onClick={measure} disabled={!clip}>Measure loudness (RMS / peak)</button><button type="button" className="vpm-btn" onClick={() => addFx('audio_loudness')} disabled={!clip}>Add loudnorm −16 LUFS</button><button type="button" className="vpm-btn" onClick={() => addFx('audio_limiter')} disabled={!clip}>Add limiter</button><button type="button" className="vpm-btn" onClick={() => addFx('audio_compressor')} disabled={!clip}>Add compressor</button><button type="button" className="vpm-btn" onClick={() => goEncode({ format: 'wav', width: 0, height: 0, presetName: 'WAV Audio Master', encoder: 'pcm', audioBitrate: 'PCM 48 kHz' })}>Send WAV mixdown to Media Encoder →</button><button type="button" className="vpm-btn" onClick={() => goEncode({ format: 'mp3', width: 0, height: 0, presetName: 'MP3 320 kbps', encoder: 'libmp3lame', audioBitrate: '320k' })}>Send MP3 mixdown →</button></div>
      {stats ? <div className="vpa-stats"><div><span>RMS</span><strong>{stats.rmsDb.toFixed(1)} dBFS</strong></div><div><span>Peak</span><strong>{stats.peakDb.toFixed(1)} dBFS</strong></div><div><span>Est. loudness</span><strong>{stats.lufs.toFixed(1)} LUFS</strong></div><div><span>Source span</span><strong>{stats.duration.toFixed(1)} s</strong></div><div><span>Format</span><strong>{stats.sampleRate} Hz · {stats.channels} ch</strong></div></div> : <div className="vpe-hint">Press Measure loudness to analyze the decoded clip audio. Loudness numbers are an RMS-based estimate for the selected clip; use Media Encoder to export the full mix as WAV or MP3.</div>}
      <div className="vpa-meter-big"><div className="vpa-meter-big-bar"><i style={{ width: `${stats ? clamp((stats.rmsDb + 60) / 60, 0, 1) * 100 : 0}%` }} /></div><div className="vpa-meter-scale"><span>-60</span><span>-36</span><span>-24</span><span>-12</span><span>-6</span><span>0 dBFS</span></div></div>
      <div className="vpa-chain">{clip && [...clip.audioEffects, ...(clip.audioChain || []).map((c, i) => ({ uid: 'raw' + i, id: 'spectral_repair', name: c } as any))].length > 0 ? [...clip.audioEffects.map((e) => EFFECTS.find((d) => d.id === e.id)?.label || e.name || e.id), ...(clip.audioChain || []).map((c) => `Spectral repair: ${c}`)].map((n, i) => <span key={i} className="vpa-chain-chip">{i + 1}. {n}</span>) : <span className="vpe-hint">No mastering effects on the target clip yet. Effect parameters are edited in the Effects Rack / Effect Controls panel.</span>}</div>
      {status && <div className="vpf-note">{status}</div>}
    </div>
  );
}

export function VoiceoverPanel() {
  const vp = useVp(); const { apply, playhead, project, toast, refreshLibrary } = vp; const [recording, setRecording] = useState(false); const [elapsed, setElapsed] = useState(0); const [blob, setBlob] = useState<Blob | null>(null); const [url, setUrl] = useState(''); const [err, setErr] = useState(''); const [saving, setSaving] = useState(false);
  const recRef = useRef<MediaRecorder | null>(null); const chunksRef = useRef<Blob[]>([]); const timerRef = useRef<any>(null); const streamRef = useRef<MediaStream | null>(null);
  const start = async () => { setErr(''); try { if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access is not available in this browser context.'); const stream = await navigator.mediaDevices.getUserMedia({ audio: micAudioConstraints({ echoCancellation: true, noiseSuppression: true }) }); streamRef.current = stream; const mr = new MediaRecorder(stream); chunksRef.current = []; mr.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); }; mr.onstop = () => { const b = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' }); setBlob(b); setUrl(URL.createObjectURL(b)); stream.getTracks().forEach((t) => t.stop()); }; recRef.current = mr; mr.start(); setRecording(true); setElapsed(0); timerRef.current = setInterval(() => setElapsed((e) => e + 0.1), 100); } catch (e: any) { setErr(e?.name === 'NotAllowedError' ? 'Microphone permission was denied. Allow microphone access in the browser, or import an audio file instead.' : e?.message || 'Could not start recording.'); } };
  const stop = () => { try { recRef.current?.stop(); } catch {} clearInterval(timerRef.current); setRecording(false); };
  useEffect(() => () => { clearInterval(timerRef.current); streamRef.current?.getTracks().forEach((t) => t.stop()); }, []);
  const saveTake = async () => { if (!blob) return; setSaving(true);     try { const ext = blob.type.includes('mp4') ? 'm4a' : 'webm'; const file = new File([blob], `Voiceover take ${new Date().toLocaleTimeString().replace(/:/g, '-')}.${ext}`, { type: blob.type || 'audio/webm' }); const res = await uploadAsset(file, { name: file.name, source: 'video-studio-pro', tags: ['voiceover', 'take'], kind: 'audio' }); const ref = mediaFromAsset(res.asset); if (!ref) throw new Error('The uploaded take was not recognized as audio.'); let newClipId = ''; apply((p) => { const base = p.media.some((m) => m.assetId === ref.assetId) ? p : { ...p, media: [...p.media, ref] }; const r = addClipToTimeline(base, ref, { start: r3(playhead) }); newClipId = r.clip.id; return r.project; }, 'Add voiceover take'); if (newClipId) selectTake(newClipId); setBlob(null); await refreshLibrary(); toast.success('Voiceover take saved to MODUS and added to the timeline at the playhead.'); } catch (e: any) { toast.error(e?.message || 'Could not save the take.'); } setSaving(false); };
  const selectTake = (id: string) => vp.select(id);
  return (
    <div className="vpa-vo">
      <div className="vpa-master-head"><strong>Voiceover Recorder</strong><span>{recording ? `Recording… ${elapsed.toFixed(1)}s` : blob ? 'Take ready to review' : 'Record a voiceover from your microphone'}</span></div>
      <div className="vpa-vo-btns"><button type="button" className="vpm-btn primary" onClick={start} disabled={recording}><Mic size={13} /> Record</button><button type="button" className="vpm-btn danger" onClick={stop} disabled={!recording}><Square size={12} /> Stop</button>{elapsed > 0 && <span className="vpa-vo-time">{fmtTc(elapsed, 30)}</span>}</div>
      {err && <div className="vpf-error">{err}</div>}
      {url && <audio className="vpa-vo-audio" src={url} controls />}
      {blob && <div className="vpa-vo-save"><button type="button" className="vpm-btn primary" onClick={saveTake} disabled={saving}>{saving ? 'Saving…' : 'Save take to Media & add to timeline'}</button><span className="vpf-note">Takes are uploaded to the MODUS Asset Library so the renderer can use them. Playback is placed at the current playhead.</span></div>}
      <div className="vpf-note">Input: preferred microphone from Settings (or system default) with echo cancellation and noise suppression. Format: the browser's MediaRecorder WebM/Opus (or MP4/AAC) audio. Use the Waveform and Effects Rack panels to clean up and level the take.</div>
    </div>
  );
}
