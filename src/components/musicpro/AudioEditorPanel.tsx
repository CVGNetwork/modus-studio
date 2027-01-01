// MODUS Music Studio Pro — dedicated Audio Editor module.
// Real sample-level offline editing on decoded project audio clips:
// preview any edit, then apply it as a new WAV take in the server library.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Scissors, Play, Square, RotateCcw, Download, Wand2, Info, Trash2, Check, Volume2, Save,
} from 'lucide-react';
import type { MusicProApi } from './shared';
import type { MPClip } from '../../lib/musicPro/types';
import { resolveClipAssetId, activeTakeOffset } from '../../lib/musicPro/types';
import { computeWaveformPeaks, fmtDb, fmtLufs, computeSpectrum } from '../../lib/musicPro/analysis';
import type { MusicPluginManifest } from '../../lib/musicPro/effects';
import {
  analyzeChannels, clampNum, channelPeak, linToDb, loadClipAudio, commitProcessedTake, makeAudioBuffer,
  normalizeToDb, applyGainRange, reverseRange, fadeRange, trimSilence, sliceChannels, renderThroughPlugin,
  spliceRange, wavBlobFromChannels, copyChannelsFromBuffer,
} from '../../lib/musicPro/audioEdit';
import '../../styles/musicpro-audioeditor.css';

type Loaded = { buffer: AudioBuffer; channels: Float32Array[]; sampleRate: number; duration: number; peaks: { min: Float32Array; max: Float32Array } };
type Preview = { channels: Float32Array[]; sampleRate: number; label: string; trimStartSec?: number; trimLengthSec?: number; note?: string };

function defaultParams(plugin: MusicPluginManifest): Record<string, any> {
  const out: Record<string, any> = {};
  for (const p of plugin.params || []) out[p.key] = p.default;
  return out;
}

function safeName(s: string): string {
  return (s || 'clip').replace(/[^\w .-]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'clip';
}

function downloadChannels(channels: Float32Array[], sampleRate: number, name: string) {
  const blob = wavBlobFromChannels(channels, sampleRate);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `${safeName(name)}.wav`;
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function WaveView({ peaks, selection, height = 150, color = '#ff5964', label }: {
  peaks: { min: Float32Array; max: Float32Array } | null;
  selection?: { start: number; end: number } | null;
  height?: number;
  color?: string;
  label: string;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#090a0d';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    for (let b = 1; b < 8; b++) { const x = (b / 8) * W; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();
    if (selection && selection.end > selection.start) {
      const x0 = selection.start * W, x1 = selection.end * W;
      ctx.fillStyle = 'rgba(255, 89, 100, 0.2)';
      ctx.fillRect(x0, 0, Math.max(1, x1 - x0), H);
      ctx.strokeStyle = 'rgba(255, 89, 100, 0.75)';
      ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x0, H); ctx.moveTo(x1, 0); ctx.lineTo(x1, H); ctx.stroke();
    }
    if (peaks && peaks.min.length) {
      const n = peaks.min.length, mid = H / 2;
      ctx.fillStyle = color;
      for (let i = 0; i < n; i++) {
        const x = (i / Math.max(1, n - 1)) * W;
        const y0 = mid - peaks.max[i] * mid * 1.9;
        const y1 = mid - peaks.min[i] * mid * 1.9;
        ctx.fillRect(x, Math.min(y0, y1), Math.max(1, W / n), Math.max(1, Math.abs(y1 - y0)));
      }
    }
  }, [peaks, selection, color]);
  return <canvas ref={ref} className="mpae-canvas" width={920} height={height} aria-label={label} />;
}

function fmtTime(sec: number): string {
  return `${Math.max(0, sec).toFixed(2)} s`;
}

export default function AudioEditorPanel({ api }: { api: MusicProApi }) {
  const project = api.project;
  const allAudio = useMemo(() => project.clips.filter((c) => c.kind === 'audio' && (c.sessionSlot === null || c.sessionSlot === undefined)), [project.clips]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(() => allAudio[0]?.id || null);
  const clip = useMemo(() => project.clips.find((c) => c.id === selectedClipId) || null, [project.clips, selectedClipId]);
  const [audio, setAudio] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState('');
  const [gainDb, setGainDb] = useState(0);
  const [fxId, setFxId] = useState('com.modus.music.eq3');
  const [fxParams, setFxParams] = useState<Record<string, any>>({});
  const [message, setMessage] = useState('');

  const assetId = clip ? resolveClipAssetId(clip) : null;

  useEffect(() => {
    if (selectedClipId && !allAudio.some((c) => c.id === selectedClipId)) {
      setSelectedClipId(allAudio[0]?.id || null);
      setSelection(null); setPreview(null);
    }
  }, [allAudio, selectedClipId]);

  const setLoadedFromChannels = useCallback((channels: Float32Array[], sampleRate: number) => {
    try {
      const buf = makeAudioBuffer(channels, sampleRate);
      const peaks = computeWaveformPeaks(buf, 900);
      setAudio({ buffer: buf, channels, sampleRate, duration: buf.duration, peaks });
    } catch { /* ignore redraw failure */ }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setAudio(null); setPreview(null); setSelection(null); setError(''); setMessage('');
    if (!clip) { setLoading(false); return; }
    if (!assetId) { setLoading(false); setError('This audio clip has no asset. Relink or add audio from the library.'); return; }
    setLoading(true);
    (async () => {
      try {
        const loaded = await loadClipAudio(api, clip);
        if (cancelled) return;
        if (!loaded) { setError('The audio file could not be decoded. It may be missing from the library or use an unsupported codec.'); return; }
        const peaks = computeWaveformPeaks(loaded.buffer, 900);
        setAudio({ buffer: loaded.buffer, channels: loaded.channels, sampleRate: loaded.sampleRate, duration: loaded.buffer.duration, peaks });
      } catch (e: any) {
        if (!cancelled) setError(String(e?.message || 'The audio file could not be decoded.'));
      } finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [api, clip?.id, assetId, clip?.activeTakeId]);

  // Stop preview playback on clip change or unmount.
  useEffect(() => () => { try { api.engine.stopPreview(); } catch { /* ignore */ } }, [api]);

  const fxPlugins = useMemo(() => api.plugins.filter((p) => p.kind !== 'midi'), [api.plugins]);
  const fxPlugin = fxPlugins.find((p) => p.id === fxId) || fxPlugins[0] || null;
  useEffect(() => {
    if (!fxPlugin) return;
    setFxParams(defaultParams(fxPlugin));
  }, [fxPlugin?.id]);

  const diag = useMemo(() => (audio ? analyzeChannels(audio.channels, audio.sampleRate) : null), [audio]);
  const spectrum = useMemo(() => (audio ? computeSpectrum(audio.buffer, 2048) : null), [audio]);
  const previewInfo = useMemo(() => (preview ? analyzeChannels(preview.channels, preview.sampleRate) : null), [preview]);
  const previewPeaks = useMemo(() => (preview ? computeWaveformPeaks(makeAudioBuffer(preview.channels, preview.sampleRate), 700) : null), [preview]);
  const previewSpectrum = useMemo(() => (preview ? computeSpectrum(makeAudioBuffer(preview.channels, preview.sampleRate), 2048) : null), [preview]);

  const dragRef = useRef<number | null>(null);
  const secAt = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!audio) return 0;
    const r = e.currentTarget.getBoundingClientRect();
    return clampNum((e.clientX - r.left) / Math.max(1, r.width), 0, 1) * audio.duration;
  };
  const onDown = (e: React.MouseEvent<HTMLCanvasElement>) => { if (!audio) return; const s = secAt(e); dragRef.current = s; setSelection({ start: s, end: s }); };
  const onMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!audio || dragRef.current === null) return;
    const s = secAt(e); const a = Math.min(dragRef.current, s), b = Math.max(dragRef.current, s);
    if (b - a > 0.005) setSelection({ start: a, end: b });
  };
  const onUp = () => { dragRef.current = null; };

  const selSamples = (): [number, number] | null => {
    if (!audio || !selection || selection.end - selection.start < 0.005) return null;
    const len = audio.channels[0].length;
    return [clampNum(Math.floor(selection.start * audio.sampleRate), 0, len), clampNum(Math.ceil(selection.end * audio.sampleRate), 0, len)];
  };

  const stopPreview = () => { try { api.engine.stopPreview(); } catch { /* ignore */ } setPreviewing(false); };
  const playPreview = () => {
    if (!preview) return;
    if (previewing) { stopPreview(); return; }
    try {
      api.engine.previewBuffer(makeAudioBuffer(preview.channels, preview.sampleRate));
      setPreviewing(true);
      const dur = preview.channels[0].length / preview.sampleRate;
      window.setTimeout(() => setPreviewing(false), dur * 1000 + 250);
    } catch (e: any) { api.toast(String(e?.message || 'Preview playback failed.'), 'error'); }
  };

  const makePreview = (label: string, channels: Float32Array[], extra: Partial<Preview> = {}) => {
    if (!audio) return;
    setPreviewing(false);
    try { api.engine.stopPreview(); } catch { /* ignore */ }
    setPreview({ channels, sampleRate: audio.sampleRate, label, ...extra });
    setMessage('');
  };

  const opGain = () => {
    if (!audio) return;
    if (Math.abs(gainDb) < 0.05) { api.toast('Set a gain value other than 0.0 dB first.', 'info'); return; }
    const factor = Math.pow(10, gainDb / 20);
    makePreview(`Gain ${gainDb >= 0 ? '+' : ''}${gainDb.toFixed(1)} dB`, applyGainRange(audio.channels, 0, audio.channels[0].length, factor));
  };
  const opNormalize = () => { if (!audio) return; makePreview('Normalize -1 dBFS', normalizeToDb(audio.channels, -1)); };
  const opReverse = () => {
    if (!audio) return;
    const r = selSamples();
    makePreview(r ? 'Reverse selection' : 'Reverse clip', reverseRange(audio.channels, r ? r[0] : 0, r ? r[1] : audio.channels[0].length));
  };
  const opFade = (dir: 'in' | 'out') => {
    if (!audio) return;
    const r = selSamples();
    makePreview(`${dir === 'in' ? 'Fade in' : 'Fade out'}${r ? ' selection' : ' clip'}`, fadeRange(audio.channels, r ? r[0] : 0, r ? r[1] : audio.channels[0].length, dir));
  };
  const opTrimSilence = () => {
    if (!audio) return;
    const r = trimSilence(audio.channels, audio.sampleRate);
    const newLen = r.endSample - r.startSample;
    if (newLen < 10 || newLen >= audio.channels[0].length - 2) { api.toast('No removable silence was found at the 0.003 threshold.', 'info'); return; }
    const startSec = r.startSample / audio.sampleRate;
    const lenSec = newLen / audio.sampleRate;
    makePreview('Trim silence', r.channels, {
      trimStartSec: startSec, trimLengthSec: lenSec,
      note: `Silence trimmed: removes ${startSec.toFixed(2)} s from the start and ${(audio.duration - r.endSample / audio.sampleRate).toFixed(2)} s from the end. Applying moves the clip start and shortens its length.`,
    });
  };
  const opTrimSelection = () => {
    if (!audio) return;
    const r = selSamples();
    if (!r) { api.toast('Drag a selection on the waveform first.', 'info'); return; }
    const startSec = r[0] / audio.sampleRate;
    const lenSec = (r[1] - r[0]) / audio.sampleRate;
    makePreview('Trim to selection', sliceChannels(audio.channels, r[0], r[1]), {
      trimStartSec: startSec, trimLengthSec: lenSec,
      note: `Keeps ${startSec.toFixed(2)}–${(r[1] / audio.sampleRate).toFixed(2)} s. Applying moves the clip start by ${lenSec.toFixed(2)} s of audio and sets its length to match.`,
    });
  };

  const opEffect = async () => {
    if (!audio || !fxPlugin || busy) return;
    setBusy(`Preview ${fxPlugin.name}`); setError('');
    try {
      const sr = audio.sampleRate;
      const r = selSamples();
      const source = r ? sliceChannels(audio.channels, r[0], r[1]) : audio.channels;
      const processed = await renderThroughPlugin(source, sr, fxPlugin, fxParams);
      const out = r ? spliceRange(audio.channels, processed, r[0]) : processed;
      makePreview(`FX ${fxPlugin.name}${r ? ' (selection)' : ''}`, out, {
        note: r
          ? `The selected range was rendered through ${fxPlugin.name} and written back into the full clip at the same position. Effect tails end at the selection boundary.`
          : `The whole clip was rendered through ${fxPlugin.name}. Tails are cut at the clip end.`,
      });
    } catch (e: any) {
      setError(`Effect preview failed: ${String(e?.message || e)}`);
    } finally { setBusy(''); }
  };

  const applyPreview = async () => {
    if (!clip || !preview || !audio || busy) return;
    setBusy('Apply preview'); setError('');
    try {
      const spb = 60 / Math.max(30, api.project.bpm);
      const clipPatch: Partial<MPClip> = {};
      if (preview.trimStartSec !== undefined) {
        clipPatch.startBeat = clip.startBeat + preview.trimStartSec / spb;
        clipPatch.lengthBeats = Math.max(0.05, (preview.trimLengthSec || (preview.channels[0].length / preview.sampleRate)) / spb);
        clipPatch.fadeInBeats = 0;
        clipPatch.fadeOutBeats = 0;
      }
      const res = await commitProcessedTake(api, clip, preview.channels, preview.sampleRate, {
        source: 'music-pro-audio-editor', name: preview.label, clipPatch,
        successNote: `"${preview.label}" applied: new WAV uploaded to the library and added as a take.`,
      });
      if (res) {
        setLoadedFromChannels(preview.channels, preview.sampleRate);
        setPreview(null); setSelection(null); setPreviewing(false);
        setMessage(`Applied "${preview.label}". A new take is active; the previous audio remains in the take list and library.`);
      }
    } catch (e: any) {
      setError(`Apply failed: ${String(e?.message || e)}`);
    } finally { setBusy(''); }
  };

  const takes = (clip?.takes || []).filter((t) => t.assetId);
  const currentAudioAsset = clip ? resolveClipAssetId(clip) : null;
  const activeTakeId = clip?.activeTakeId || takes.find((t) => t.assetId === currentAudioAsset)?.id || null;
  const useTake = (takeId: string) => {
    if (!clip) return;
    const t = takes.find((x) => x.id === takeId);
    if (!t || !t.assetId) return;
    try { api.engine.stopPreview(); } catch { /* ignore */ }
    api.updateClip(clip.id, { activeTakeId: t.id, assetId: t.assetId, audioOffsetSec: t.offsetSec || 0, fileName: `${t.name}.wav` });
    setPreview(null); setSelection(null);
    api.toast(`Switched "${clip.name}" to take "${t.name}".`, 'info');
  };

  const hasSelection = !!selection && selection.end - selection.start > 0.005;
  const effectiveGain = Number(clip?.audioGainDb || 0);

  return (
    <section className="mpae studio-panel">
      <div className="mpae-head">
        <div>
          <h3><Scissors size={15} /> Audio Editor</h3>
          <p>Real offline waveform editing on project audio clips. Preview each edit, then apply it. Applied edits upload a new WAV to the library and add a new take — originals stay in the library and older takes stay on the clip.</p>
        </div>
        <span className="mpae-pill">44.1 kHz renders · real sample edits</span>
      </div>

      <div className="mpae-clipbar">
        <label>Audio clip
          <select value={selectedClipId || ''} onChange={(e) => setSelectedClipId(e.target.value || null)} aria-label="Select audio clip">
            <option value="">Select an audio clip…</option>
            {allAudio.map((c) => <option key={c.id} value={c.id}>{c.name} — {project.tracks.find((t) => t.id === c.trackId)?.name || 'track'} · beat {c.startBeat}</option>)}
          </select>
        </label>
        {clip && <span className="mpae-meta">beat {clip.startBeat.toFixed(2)} · {clip.lengthBeats.toFixed(2)} beats · clip gain {effectiveGain >= 0 ? '+' : ''}{effectiveGain.toFixed(1)} dB · {(clip.takes || []).filter((t) => t.assetId).length} takes</span>}
      </div>

      {allAudio.length === 0 && (
        <div className="mpae-empty">This project has no audio clips yet. Add audio from the Sound Library (upload or “Add at playhead”), record a microphone take in the Recording tab, or send audio from AI Music Studio. MIDI clips can be edited in the Piano Roll.</div>
      )}
      {clip && loading && <div className="mpae-empty">Loading audio…</div>}
      {clip && error && !audio && <div className="mpae-empty err">{error}</div>}

      {clip && audio && (
        <>
          <div className="mpae-info">
            <div><span>Duration</span><strong>{fmtTime(audio.duration)}</strong></div>
            <div><span>Format</span><strong>{audio.sampleRate} Hz · {audio.channels.length} ch</strong></div>
            <div><span>Peak</span><strong>{fmtDb(linToDb(channelPeak(audio.channels)))}</strong></div>
            <div><span>RMS / LUFS</span><strong>{diag ? `${fmtDb(diag.rmsDb)} / ${fmtLufs(diag.lufs)}` : '—'}</strong></div>
            <div><span>Clipped samples</span><strong>{diag?.clippingSamples ?? '—'}</strong></div>
            <div><span>Selection</span><strong>{hasSelection ? `${selection!.start.toFixed(2)} – ${selection!.end.toFixed(2)} s` : 'none'}</strong></div>
          </div>

          <div className="mpae-editor-grid">
            <div className="mpae-card">
              <div className="mpae-card-head">
                <strong>Source waveform</strong>
                <span>{hasSelection ? 'Drag for a new selection • operations use the selection when one exists' : 'Click and drag on the waveform to select a time range'}</span>
              </div>
              <div className="mpae-canvas-wrap">
                <WaveView peaks={audio.peaks} selection={selection} label="Source audio waveform" color="#ff5964" />
                <canvas className="mpae-hit" aria-label="Waveform selection surface" onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={() => { dragRef.current = null; }} />
              </div>
              <div className="mpae-ruler"><span>0.00 s</span><span>{(audio.duration * 0.25).toFixed(2)} s</span><span>{(audio.duration * 0.5).toFixed(2)} s</span><span>{(audio.duration * 0.75).toFixed(2)} s</span><span>{audio.duration.toFixed(2)} s</span></div>
              <div className="mpae-actions">
                <button type="button" className="mpae-btn" onClick={opNormalize}>Normalize to −1 dBFS</button>
                <button type="button" className="mpae-btn" onClick={opReverse}><RotateCcw size={12} /> Reverse {hasSelection ? 'selection' : 'clip'}</button>
                <button type="button" className="mpae-btn" onClick={() => opFade('in')}>Fade in</button>
                <button type="button" className="mpae-btn" onClick={() => opFade('out')}>Fade out</button>
                <button type="button" className="mpae-btn" disabled={!hasSelection} onClick={opTrimSelection}><Scissors size={12} /> Trim to selection</button>
                <button type="button" className="mpae-btn" onClick={opTrimSilence}>Trim silence</button>
                <button type="button" className="mpae-btn" disabled={!hasSelection} onClick={() => setSelection(null)}>Clear selection</button>
                <label className="mpae-gain">Gain <input type="range" min={-24} max={12} step={0.5} value={gainDb} onChange={(e) => setGainDb(Number(e.target.value))} aria-label="Sample gain in dB" /> <em>{gainDb >= 0 ? '+' : ''}{gainDb.toFixed(1)} dB</em></label>
                <button type="button" className="mpae-btn" onClick={opGain}>Preview gain</button>
                <button type="button" className="mpae-btn" onClick={() => downloadChannels(audio.channels, audio.sampleRate, `${safeName(clip.name)}-current`)}><Download size={12} /> Download current WAV</button>
              </div>
              <p className="mpae-note">These preview operations build a new buffer with real sample math: peak scaling, a linear gain multiplier, reversing samples, linear fades, cutting the selection or trimming leading/trailing samples below 0.003 amplitude. Nothing is uploaded until you press “Apply preview to clip”.</p>
            </div>

            <div className="mpae-side">
              <div className="mpae-card">
                <div className="mpae-card-head"><strong><Wand2 size={13} /> Effect rack</strong><span>Allowlisted native Web Audio DSP</span></div>
                <label className="mpae-field">Effect
                  <select value={fxPlugin?.id || ''} onChange={(e) => setFxId(e.target.value)} aria-label="Effect plugin">{fxPlugins.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.category}</option>)}</select>
                </label>
                {fxPlugin && (
                  <div className="mpae-params">
                    {(fxPlugin.params || []).map((p) => {
                      const v = fxParams[p.key] ?? p.default;
                      if (p.options && p.options.length) {
                        return <label key={p.key} className="mpae-field"><span>{p.label}</span><select value={String(v)} onChange={(e) => setFxParams((prev) => ({ ...prev, [p.key]: e.target.value }))}>{p.options.map((o) => <option key={o} value={o}>{o}</option>)}</select></label>;
                      }
                      if (typeof p.default === 'boolean') {
                        return <label key={p.key} className="mpae-toggle"><input type="checkbox" checked={Boolean(v)} onChange={(e) => setFxParams((prev) => ({ ...prev, [p.key]: e.target.checked }))} /> {p.label}</label>;
                      }
                      const min = Number.isFinite(Number(p.min)) ? Number(p.min) : 0;
                      const max = Number.isFinite(Number(p.max)) ? Number(p.max) : (typeof p.default === 'number' && p.default > 1 ? 100 : 1);
                      const step = Number.isFinite(Number(p.step)) ? Number(p.step) : 0.01;
                      return (
                        <label key={p.key} className="mpae-range">
                          <span>{p.label}</span>
                          <input type="range" min={min} max={max} step={step} value={Number.isFinite(Number(v)) ? Number(v) : Number(p.default) || 0} onChange={(e) => setFxParams((prev) => ({ ...prev, [p.key]: Number(e.target.value) }))} />
                          <em>{Number(v).toFixed(step < 0.1 ? 2 : 1)}{p.unit || ''}</em>
                        </label>
                      );
                    })}
                  </div>
                )}
                <button type="button" className="mpae-btn primary" disabled={!!busy || !fxPlugin} onClick={() => void opEffect()}>{hasSelection ? 'Preview effect on selection' : 'Preview effect on full clip'}</button>
                <p className="mpae-note">Effects render offline through the same real native MODUS DSP stages used in playback: the effect is rendered over the selected region (or full clip) and the result is written back into the buffer. Delay and reverb tails are cut at the rendered window end.</p>
              </div>

              <div className="mpae-card">
                <div className="mpae-card-head"><strong>Take history</strong><span>{takes.length} processed take{takes.length === 1 ? '' : 's'}</span></div>
                {takes.length === 0 && <p className="mpae-note">No processed takes yet. Each applied edit adds a WAV take here; the original library asset stays available.</p>}
                {takes.map((t) => (
                  <div key={t.id} className={`mpae-take ${t.id === activeTakeId ? 'on' : ''}`}>
                    <button type="button" onClick={() => useTake(t.id)} title="Make this take active on the clip">{t.id === activeTakeId ? '● ' : '○ '}{t.name}</button>
                    <em>{new Date(t.recordedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</em>
                  </div>
                ))}
                <p className="mpae-note">Switching takes is instant and non-destructive. Edits made before switching remain in the clip take list and in the library. There is no separate undo stack beyond takes and project snapshots.</p>
              </div>
            </div>
          </div>

          {preview && (
            <div className="mpae-preview">
              <div className="mpae-preview-head">
                <strong><Info size={13} /> Preview: {preview.label}</strong>
                <span>{fmtTime(preview.channels[0].length / preview.sampleRate)} · {preview.channels.length} ch</span>
                {previewInfo && <span className="mpae-meta">{fmtLufs(previewInfo.lufs)} · peak {fmtDb(previewInfo.peakDb)} · true peak {fmtDb(previewInfo.truePeakDb)} dBTP</span>}
              </div>
              <WaveView peaks={previewPeaks} height={92} color="#ffd166" label="Preview waveform" />
              <div className="mpae-preview-btns">
                <button type="button" className="mpae-btn" onClick={playPreview}>{previewing ? <><Square size={12} /> Stop preview</> : <><Volume2 size={12} /> Play preview</>}</button>
                <button type="button" className="mpae-btn primary" disabled={!!busy} onClick={() => void applyPreview()}><Check size={12} /> {busy === 'Apply preview' ? 'Applying…' : 'Apply preview to clip'}</button>
                <button type="button" className="mpae-btn" disabled={!!busy} onClick={() => { stopPreview(); setPreview(null); }}><Trash2 size={12} /> Discard preview</button>
                <span className="mpae-note">{preview.note || (preview.trimStartSec !== undefined ? 'Applying updates clip timing and length to match the trimmed audio.' : 'Applying adds a new WAV take to the clip and library.')}</span>
              </div>
            </div>
          )}

          {(message || error) && <div className={`mpae-msg ${error ? 'err' : ''}`} role="status"><Info size={13} /><span>{error || message}</span></div>}

          <details className="mpae-details">
            <summary>Source spectrum &amp; clip notes</summary>
            <div className="mpae-spec">
              {spectrum && (() => {
                const W = 900, H = 100;
                const pts: string[] = [];
                for (let i = 0; i < spectrum.freqs.length; i++) {
                  const x = (i / Math.max(1, spectrum.freqs.length - 1)) * W;
                  const v = clampNum((spectrum.db[i] + 100) / 100, 0, 1);
                  pts.push(`${x.toFixed(1)},${(H - v * (H - 8) - 4).toFixed(1)}`);
                }
                return <svg viewBox={`0 0 ${W} ${H}`} className="mpae-svg" role="img" aria-label="Source audio spectrum"><polyline points={pts.join(' ')} fill="none" stroke="#ff5964" strokeWidth="1.6" /></svg>;
              })()}
            </div>
            <p className="mpae-note">Apply-able edits are uploaded as WAV via the local server asset library. The active take offset is pointer {clip.audioOffsetSec?.toFixed(2) || '0.00'} s, clip base offset {activeTakeOffset(clip).toFixed(2)} s. Project tempo {project.bpm} BPM sets the beat-to-second conversion for trimmed clips.</p>
          </details>
        </>
      )}
    </section>
  );
}
