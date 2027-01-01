// MODUS Music Studio Pro — Restoration Studio (RX-style).
// Real spectrogram view, drag time/frequency selection, spectral repair,
// denoise, declick, dehum, dereverb, dialogue isolation, wind reduction,
// take commit and batch restoration of every audio clip in the project.

import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Play, Square, Scissors, Sparkles, Volume2 } from 'lucide-react';
import type { DawWorkspaceProps } from './shared';
import {
  computeSpectrogram, spectralDenoise, dehum, declick, suppressReverb, isolateDialogue,
  windReduction, spectralRepair, runRestorationChain, RESTORATION_PRESETS, type SpectralSelection,
} from '../../lib/musicPro/restoration';
import { commitProcessedTake, loadClipAudio, makeAudioBuffer } from '../../lib/musicPro/audioEdit';
import '../../styles/musicpro-advanced.css';

type LoadedAudio = {
  clipId: string;
  sampleRate: number;
  duration: number;
  /** The source state before the current working pass (for Reset). */
  original: Float32Array[];
  channels: Float32Array[];
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export default function RestorationWorkspace({ api }: DawWorkspaceProps) {
  const { project } = api;
  const [clipId, setClipId] = useState('');
  const [loaded, setLoaded] = useState<LoadedAudio | null>(null);
  const [selection, setSelection] = useState<SpectralSelection | null>(null);
  const [scope, setScope] = useState<'selection' | 'clip'>('clip');
  const [presetId, setPresetId] = useState(RESTORATION_PRESETS[0].id);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [batch, setBatch] = useState<{ active: boolean; done: number; total: number; failed: number } | null>(null);

  const [denoiseDb, setDenoiseDb] = useState(18);
  const [denoiseSens, setDenoiseSens] = useState(1.8);
  const [noiseSec, setNoiseSec] = useState(1.2);
  const [humFreq, setHumFreq] = useState<50 | 60>(60);
  const [humHarm, setHumHarm] = useState(6);
  const [declickSens, setDeclickSens] = useState(0.5);
  const [declickWidth, setDeclickWidth] = useState(4);
  const [dereverbDb, setDereverbDb] = useState(12);
  const [dereverbThresh, setDereverbThresh] = useState(0.55);
  const [dialogueStrength, setDialogueStrength] = useState(0.6);
  const [windStrength, setWindStrength] = useState(0.5);
  const [repairDb, setRepairDb] = useState(36);
  const [repairHeal, setRepairHeal] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ t: number; hz: number } | null>(null);

  const audioClips = useMemo(() => project.clips.filter((c) => c.kind === 'audio' && c.assetId), [project.clips]);
  const activeClip = useMemo(() => {
    return project.clips.find((c) => c.id === clipId && c.kind === 'audio')
      || (api.selectedClip?.kind === 'audio' ? api.selectedClip : null)
      || audioClips[0]
      || null;
  }, [api.selectedClip, audioClips, clipId, project.clips]);

  useEffect(() => {
    if (loaded && activeClip && loaded.clipId !== activeClip.id) {
      setLoaded(null); setSelection(null); setDirty(false);
    }
  }, [activeClip, loaded]);

  const preset = RESTORATION_PRESETS.find((p) => p.id === presetId) || RESTORATION_PRESETS[0];

  const spec = useMemo(() => {
    if (!loaded) return null;
    return computeSpectrogram(loaded.channels, loaded.sampleRate, { fftSize: 1024, maxFrames: 560 });
  }, [loaded]);

  // Paint spectrogram pixels (time on X, frequency low at bottom, dB mapped to colour).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!spec || !canvas || !spec.frameCount || !spec.bins) return;
    canvas.width = spec.frameCount;
    canvas.height = spec.bins;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(spec.frameCount, spec.bins);
    const range = Math.max(12, spec.maxDb - spec.minDb);
    for (let x = 0; x < spec.frameCount; x++) {
      const frame = spec.frames[x];
      for (let bin = 0; bin < spec.bins; bin++) {
        const t = clamp((frame[bin] - spec.minDb) / range, 0, 1);
        let r: number, g: number, b: number;
        if (t < 0.5) {
          const u = t / 0.5;
          r = Math.round(8 + u * 20); g = Math.round(4 + u * 150); b = Math.round(30 + u * 210);
        } else {
          const u = (t - 0.5) / 0.5;
          r = Math.round(28 + u * 227); g = Math.round(154 + Math.sin(u * Math.PI) * 80 - u * 40); b = Math.round(240 * (1 - u));
        }
        const idx = (((spec.bins - 1 - bin) * spec.frameCount) + x) * 4;
        img.data[idx] = clamp(r, 0, 255);
        img.data[idx + 1] = clamp(g, 0, 255);
        img.data[idx + 2] = clamp(b, 0, 255);
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [spec]);

  const loadClip = async () => {
    if (!activeClip) { api.toast('Select an audio clip or record/import audio first.', 'info'); return; }
    setBusy(true);
    try {
      const data = await loadClipAudio(api, activeClip);
      if (!data) { api.toast('This clip has no audio sample to load.', 'error'); return; }
      setLoaded({
        clipId: activeClip.id, sampleRate: data.sampleRate, duration: data.buffer.duration,
        original: data.channels.map((c) => new Float32Array(c)),
        channels: data.channels.map((c) => new Float32Array(c)),
      });
      setSelection({ startSec: 0, endSec: data.buffer.duration, lowHz: 30, highHz: data.sampleRate / 2 });
      setScope('clip'); setDirty(false);
      api.toast(`Loaded "${activeClip.name}" (${data.buffer.duration.toFixed(2)} s, ${data.sampleRate} Hz). Drag the spectrogram to select a time and frequency region.`, 'success');
    } catch (e: any) {
      api.toast(`Could not load audio: ${String(e?.message || e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const normSelection = (a: { t: number; hz: number }, b: { t: number; hz: number }): SpectralSelection => ({
    startSec: clamp(Math.min(a.t, b.t), 0, loaded?.duration || 0),
    endSec: clamp(Math.max(a.t, b.t), 0, loaded?.duration || 0),
    lowHz: clamp(Math.min(a.hz, b.hz), 0, (loaded?.sampleRate || 44100) / 2),
    highHz: clamp(Math.max(a.hz, b.hz), 0, (loaded?.sampleRate || 44100) / 2),
  });

  const eventPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const y = clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    const dur = loaded?.duration || 0;
    const nyq = (loaded?.sampleRate || 44100) / 2;
    return { t: x * dur, hz: (1 - y) * nyq };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!loaded) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const pos = eventPos(e);
    dragRef.current = pos;
    setSelection(normSelection(pos, pos));
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!loaded || !dragRef.current) return;
    if (e.buttons === 0) { dragRef.current = null; return; }
    setSelection(normSelection(dragRef.current, eventPos(e)));
  };
  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!loaded || !dragRef.current) return;
    setSelection(normSelection(dragRef.current, eventPos(e)));
    dragRef.current = null;
  };

  const stopPreview = () => api.engine.stopPreview();

  const previewOriginal = () => {
    if (!loaded) return;
    api.engine.previewBuffer(makeAudioBuffer(loaded.original, loaded.sampleRate));
  };
  const previewWorking = () => {
    if (!loaded) return;
    api.engine.previewBuffer(makeAudioBuffer(loaded.channels, loaded.sampleRate));
  };
  const previewSelectionAudio = () => {
    if (!loaded || !selection) return;
    const a = clamp(Math.floor(selection.startSec * loaded.sampleRate), 0, loaded.channels[0]?.length || 0);
    const b = clamp(Math.ceil(selection.endSec * loaded.sampleRate), a + 1, loaded.channels[0]?.length || 0);
    if (b - a < 32) { api.toast('Selection is too short to preview.', 'info'); return; }
    api.engine.previewBuffer(makeAudioBuffer(loaded.channels.map((c) => c.slice(a, b)), loaded.sampleRate));
  };

  const applyTool = async (
    label: string, processFn: (channels: Float32Array[], sampleRate: number) => Float32Array[],
    mode: 'selection' | 'clip' = scope, requireSelection = false,
  ) => {
    if (!loaded) { api.toast('Load a clip first.', 'info'); return; }
    if ((requireSelection || mode === 'selection') && (!selection || selection.endSec - selection.startSec < 0.01)) {
      api.toast('Drag a time/frequency selection in the spectrogram first, or switch Apply Target to Whole clip.', 'info');
      return;
    }
    const snapshot = loaded;
    setBusy(true);
    await new Promise((r) => window.setTimeout(r, 20));
    try {
      if (mode === 'selection' && selection) {
        const n = snapshot.channels[0]?.length || 0;
        const a = clamp(Math.floor(selection.startSec * snapshot.sampleRate), 0, n);
        const b = clamp(Math.ceil(selection.endSec * snapshot.sampleRate), a + 1, n);
        const seg = snapshot.channels.map((c) => c.slice(a, b));
        const processed = processFn(seg, snapshot.sampleRate);
        const next = snapshot.channels.map((c) => new Float32Array(c));
        for (let c = 0; c < next.length; c++) {
          const p = processed[Math.min(c, processed.length - 1)];
          const usable = Math.min(p.length, b - a);
          for (let i = 0; i < usable; i++) next[c][a + i] = Number.isFinite(p[i]) ? clamp(p[i], -1, 1) : 0;
        }
        setLoaded({ ...snapshot, channels: next });
      } else {
        const processed = processFn(snapshot.channels, snapshot.sampleRate);
        const clean = processed.map((ch) => {
          const out = new Float32Array(ch.length);
          for (let i = 0; i < ch.length; i++) out[i] = Number.isFinite(ch[i]) ? clamp(ch[i], -1, 1) : 0;
          return out;
        });
        setLoaded({ ...snapshot, channels: clean });
      }
      setDirty(true);
      api.toast(`${label} applied offline to ${mode === 'selection' ? 'the selection' : 'the whole clip'}. Preview the result or commit it as a take.`, 'success');
    } catch (e: any) {
      api.toast(`${label} failed: ${String(e?.message || e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const repairSelection = () => {
    if (!selection) { api.toast('Drag a time/frequency selection in the spectrogram first.', 'info'); return; }
    void applyTool('Spectral repair', (ch, sr) => spectralRepair(ch, sr, selection, { amountDb: repairDb, heal: repairHeal }), 'clip', true);
  };

  const applyPreset = (mode: 'selection' | 'clip') => {
    void applyTool(`${preset.label} preset`, (ch, sr) => runRestorationChain(ch, sr, preset), mode);
  };

  const resetToOriginal = () => {
    if (!loaded) return;
    setLoaded({ ...loaded, channels: loaded.original.map((c) => new Float32Array(c)) });
    setDirty(false);
    api.toast('Working audio reset to the last loaded/committed state.', 'info');
  };

  const commitResult = async () => {
    if (!loaded) return;
    const clip = project.clips.find((c) => c.id === loaded.clipId) || activeClip;
    if (!clip) { api.toast('The source clip no longer exists.', 'error'); return; }
    setBusy(true);
    try {
      const committed = await commitProcessedTake(api, clip, loaded.channels, loaded.sampleRate, {
        source: 'music-pro-restoration',
        name: `Restored ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`,
        successNote: `Restored audio committed to "${clip.name}" as a new WAV take.`,
      });
      if (committed) {
        const copy = loaded.channels.map((c) => new Float32Array(c));
        setLoaded({ ...loaded, original: copy, channels: copy });
        setDirty(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const batchRestore = async () => {
    if (!audioClips.length) { api.toast('There are no audio clips with samples to restore.', 'info'); return; }
    if (batch?.active) return;
    const clips = [...audioClips];
    setBatch({ active: true, done: 0, total: clips.length, failed: 0 });
    let done = 0, failed = 0;
    for (const clip of clips) {
      try {
        const data = await loadClipAudio(api, clip);
        if (!data) { failed++; }
        else {
          const processed = runRestorationChain(data.channels, data.sampleRate, preset);
          const committed = await commitProcessedTake(api, clip, processed, data.sampleRate, {
            source: 'music-pro-restoration-batch', name: `${preset.label} take`, successNote: `Batch restored "${clip.name}".`,
          });
          if (committed) done++; else failed++;
        }
      } catch {
        failed++;
      }
      setBatch({ active: true, done, total: clips.length, failed });
      await new Promise((r) => window.setTimeout(r, 0));
    }
    setBatch({ active: false, done, total: clips.length, failed });
    api.toast(`Batch restoration finished: ${done} of ${clips.length} audio clip${clips.length === 1 ? '' : 's'} restored${failed ? `, ${failed} failed` : ''}. Each processed clip has a new active take.`, failed ? 'error' : 'success');
  };

  const nyq = loaded ? loaded.sampleRate / 2 : 22050;
  const selPct = loaded && selection ? {
    left: (selection.startSec / Math.max(0.001, loaded.duration)) * 100,
    width: ((selection.endSec - selection.startSec) / Math.max(0.001, loaded.duration)) * 100,
    top: (1 - selection.highHz / nyq) * 100,
    height: ((selection.highHz - selection.lowHz) / nyq) * 100,
  } : null;

  return (
    <div className="mpx-rx">
      <div className="mpx-head">
        <div>
          <h3><AudioLines size={16} /> Restoration Studio</h3>
          <p>Load a clip, view its spectrogram, drag a time/frequency selection and repair audio with real STFT and filter processing. Commit results as WAV takes or batch-restore every audio clip.</p>
        </div>
        <div className="mpx-mode-switch">
          <button type="button" onClick={stopPreview}><Square size={12} /> Stop Preview</button>
        </div>
      </div>

      <div className="mpx-toolbar">
        <label className="mpx-field">
          <span>Audio clip</span>
          <select value={activeClip?.id || ''} onChange={(e) => { setClipId(e.target.value); setLoaded(null); setSelection(null); setDirty(false); }}>
            {!audioClips.length && <option value="">No audio clips in project</option>}
            {audioClips.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <button type="button" className="mp-btn mp-btn-primary" onClick={() => void loadClip()} disabled={!activeClip || busy}>
          <Scissors size={13} /> {busy ? 'Working…' : loaded ? 'Reload Clip' : 'Load & Analyze Spectrogram'}
        </button>
        <div className="mpx-mode-switch" role="group" aria-label="Apply target">
          <button type="button" className={scope === 'clip' ? 'active' : ''} onClick={() => setScope('clip')}>Apply: Whole Clip</button>
          <button type="button" className={scope === 'selection' ? 'active' : ''} onClick={() => setScope('selection')}>Apply: Selection</button>
        </div>
        <button type="button" className="mp-btn" onClick={previewOriginal} disabled={!loaded}><Play size={13} /> Original</button>
        <button type="button" className="mp-btn" onClick={previewWorking} disabled={!loaded}><Play size={13} /> Working</button>
        <button type="button" className="mp-btn" onClick={previewSelectionAudio} disabled={!loaded || !selection}>Play Selection</button>
        <button type="button" className="mp-btn" onClick={resetToOriginal} disabled={!loaded || !dirty}>Reset to Source</button>
        <button type="button" className="mp-btn mp-btn-primary" onClick={() => void commitResult()} disabled={!loaded || !dirty || busy}>
          <Volume2 size={13} /> {busy ? 'Saving…' : 'Commit as Take'}
        </button>
      </div>

      {!loaded && (
        <div className="mpx-empty-panel">
          <strong>Select an audio clip and click Load & Analyze Spectrogram.</strong>
          <p>Restoration runs offline on sample data in your browser through Web Audio buffers and pure TypeScript DSP. It is not the commercial iZotope RX and uses no iZotope code, models or assets.</p>
        </div>
      )}

      {loaded && spec && (
        <>
          <section className="mpx-panel">
            <div className="mpx-panel-head">
              <h4>Spectrogram · {activeClip?.name} · {loaded.duration.toFixed(2)} s · {loaded.sampleRate} Hz</h4>
              <div className="mpx-bank-row">
                <span className="mpx-hint">Drag to select time × frequency. Top = {Math.round(nyq)} Hz, left = 0 s.</span>
                <button type="button" className="mp-btn mp-btn-sm" onClick={() => setSelection({ startSec: 0, endSec: loaded.duration, lowHz: 30, highHz: loaded.sampleRate / 2 })}>Select All</button>
              </div>
            </div>
            <div className="mpx-rx-spec-wrap" style={{ aspectRatio: '16 / 5' }}>
              <canvas
                ref={canvasRef}
                className="mpx-rx-spec-canvas"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={() => { dragRef.current = null; }}
                aria-label="Audio spectrogram. Drag to select a time and frequency region."
              />
              {selPct && (
                <div className="mpx-rx-selection" style={{ left: `${selPct.left}%`, top: `${selPct.top}%`, width: `${selPct.width}%`, height: `${selPct.height}%` }} />
              )}
              <div className="mpx-rx-freq-axis" aria-hidden="true">
                {[0.95, 0.75, 0.5, 0.25, 0.05].map((f) => <span key={f} style={{ top: `${(1 - f) * 100}%` }}>{Math.round(f * nyq)} Hz</span>)}
              </div>
            </div>
            {selection && (
              <div className="mpx-rx-sel-readout">
                <span><b>Selection:</b> {(selection.endSec - selection.startSec).toFixed(2)} s · {selection.startSec.toFixed(2)} → {selection.endSec.toFixed(2)} s</span>
                <span>{Math.round(selection.lowHz)} Hz → {Math.round(selection.highHz)} Hz</span>
                <span>{spec.frameCount} frames · {spec.bins} bins · range {Math.round(spec.maxDb - spec.minDb)} dB</span>
              </div>
            )}
            <p className="mpx-hint">The spectrogram uses a 1024-point STFT and log magnitude colour map. Selection is rectangular in time and frequency. Spectral tools process sample data offline; the display is a linear frequency scale.</p>
          </section>

          <div className="mpx-rx-layout">
            <section className="mpx-panel">
              <div className="mpx-panel-head"><h4>Preset Cleanup Chains</h4></div>
              <div className="mpx-rx-presets">
                {RESTORATION_PRESETS.map((p) => (
                  <button key={p.id} type="button" className={`mpx-rx-preset ${p.id === presetId ? 'active' : ''}`} onClick={() => setPresetId(p.id)}>
                    <strong>{p.label}</strong>
                    <span>{p.desc}</span>
                  </button>
                ))}
              </div>
              <div className="mpx-toolbar mpx-toolbar-tight">
                <button type="button" className="mp-btn mp-btn-primary" onClick={() => applyPreset('clip')} disabled={busy}>
                  <Sparkles size={13} /> Run "{preset.label}" on Whole Clip
                </button>
                <button type="button" className="mp-btn" onClick={() => applyPreset('selection')} disabled={busy || !selection}>Run on Selection</button>
                <button type="button" className="mp-btn" onClick={() => void batchRestore()} disabled={busy || Boolean(batch?.active) || !audioClips.length}>
                  Batch Restore All Audio Clips ({audioClips.length})
                </button>
              </div>
              {batch && (
                <p className="mpx-result">
                  {batch.active ? `Restoring ${batch.done} / ${batch.total} clips…` : `Batch done: ${batch.done} / ${batch.total} restored${batch.failed ? `, ${batch.failed} failed` : ''}.`}
                  {batch.failed > 0 ? ' Failed clips are reported above.' : ''}
                </p>
              )}
              <p className="mpx-hint">Batch restore loads every audio clip with a sample, runs the selected preset chain and commits a new active WAV take per clip. It keeps the original takes and assets.</p>

              <div className="mpx-panel-head mpx-panel-head-gap"><h4>Manual Repair</h4></div>
              <div className="mpx-rx-manual">
                <div className="mpx-slider">
                  <span>Spectral repair attenuation <b>{repairDb} dB</b></span>
                  <input type="range" min={6} max={60} step={1} value={repairDb} onChange={(e) => setRepairDb(Number(e.target.value))} />
                </div>
                <label className="mpx-check"><input type="checkbox" checked={repairHeal} onChange={(e) => setRepairHeal(e.target.checked)} /> Soften selection edges (feathered mask)</label>
                <button type="button" className="mp-btn mp-btn-primary" onClick={repairSelection} disabled={busy || !selection}>Repair Selection Time × Frequency</button>
                <p className="mpx-hint">Spectral repair attenuates or removes the highlighted time and frequency region in the STFT domain. Use it to remove a cough, click, squeak or short noise inside the selected rectangle.</p>
              </div>
            </section>

            <section className="mpx-panel">
              <div className="mpx-panel-head">
                <h4>Processing Tools</h4>
                <span className="mpx-hint">Target: {scope === 'clip' ? 'whole clip' : 'spectrogram selection'}</span>
              </div>
              <div className="mpx-rx-tools">
                <div className="mpx-rx-tool">
                  <h5>Spectral Denoise</h5>
                  <p>Learn noise from the first seconds of the target and reduce it with an STFT gain mask.</p>
                  <label className="mpx-slider"><span>Reduction <b>{denoiseDb} dB</b></span><input type="range" min={3} max={40} step={1} value={denoiseDb} onChange={(e) => setDenoiseDb(Number(e.target.value))} /></label>
                  <label className="mpx-slider"><span>Sensitivity <b>{denoiseSens.toFixed(1)}×</b></span><input type="range" min={0.8} max={4} step={0.1} value={denoiseSens} onChange={(e) => setDenoiseSens(Number(e.target.value))} /></label>
                  <label className="mpx-slider"><span>Noise profile <b>{noiseSec.toFixed(1)} s</b></span><input type="range" min={0.2} max={4} step={0.1} value={noiseSec} onChange={(e) => setNoiseSec(Number(e.target.value))} /></label>
                  <button type="button" className="mp-btn mp-btn-sm" onClick={() => void applyTool('Spectral denoise', (ch, sr) => spectralDenoise(ch, sr, { reductionDb: denoiseDb, sensitivity: denoiseSens, noiseProfileSec: noiseSec }))} disabled={busy}>Apply Denoise</button>
                </div>

                <div className="mpx-rx-tool">
                  <h5>De-hum</h5>
                  <p>Narrow notch filters on mains hum and its harmonics.</p>
                  <div className="mpx-toolbar mpx-toolbar-tight">
                    <div className="mpx-mode-switch">
                      <button type="button" className={humFreq === 50 ? 'active' : ''} onClick={() => setHumFreq(50)}>50 Hz</button>
                      <button type="button" className={humFreq === 60 ? 'active' : ''} onClick={() => setHumFreq(60)}>60 Hz</button>
                    </div>
                  </div>
                  <label className="mpx-slider"><span>Harmonics <b>{humHarm}</b></span><input type="range" min={1} max={12} step={1} value={humHarm} onChange={(e) => setHumHarm(Number(e.target.value))} /></label>
                  <button type="button" className="mp-btn mp-btn-sm" onClick={() => void applyTool('De-hum', (ch, sr) => dehum(ch, sr, { frequency: humFreq, harmonics: humHarm, depth: 0.8 }))} disabled={busy}>Apply De-hum</button>
                </div>

                <div className="mpx-rx-tool">
                  <h5>De-click & De-crackle</h5>
                  <p>Detect isolated outliers and interpolate them from neighbouring samples.</p>
                  <label className="mpx-slider"><span>Sensitivity <b>{Math.round(declickSens * 100)}%</b></span><input type="range" min={0.05} max={0.95} step={0.05} value={declickSens} onChange={(e) => setDeclickSens(Number(e.target.value))} /></label>
                  <label className="mpx-slider"><span>Max click width <b>{declickWidth} samples</b></span><input type="range" min={1} max={12} step={1} value={declickWidth} onChange={(e) => setDeclickWidth(Number(e.target.value))} /></label>
                  <button type="button" className="mp-btn mp-btn-sm" onClick={() => void applyTool('De-click', (ch, sr) => declick(ch, sr, { sensitivity: declickSens, maxWidth: declickWidth }))} disabled={busy}>Apply De-click</button>
                </div>

                <div className="mpx-rx-tool">
                  <h5>De-reverb</h5>
                  <p>Temporal spectral expander lowers reverb tails and room wash.</p>
                  <label className="mpx-slider"><span>Reduction <b>{dereverbDb} dB</b></span><input type="range" min={2} max={30} step={1} value={dereverbDb} onChange={(e) => setDereverbDb(Number(e.target.value))} /></label>
                  <label className="mpx-slider"><span>Threshold <b>{Math.round(dereverbThresh * 100)}%</b></span><input type="range" min={0.2} max={0.9} step={0.05} value={dereverbThresh} onChange={(e) => setDereverbThresh(Number(e.target.value))} /></label>
                  <button type="button" className="mp-btn mp-btn-sm" onClick={() => void applyTool('De-reverb', (ch, sr) => suppressReverb(ch, sr, { reductionDb: dereverbDb, threshold: dereverbThresh }))} disabled={busy}>Apply De-reverb</button>
                </div>

                <div className="mpx-rx-tool">
                  <h5>Dialogue Isolation</h5>
                  <p>Band-limit to the speech range and gate steady background noise.</p>
                  <label className="mpx-slider"><span>Strength <b>{Math.round(dialogueStrength * 100)}%</b></span><input type="range" min={0} max={1} step={0.05} value={dialogueStrength} onChange={(e) => setDialogueStrength(Number(e.target.value))} /></label>
                  <button type="button" className="mp-btn mp-btn-sm" onClick={() => void applyTool('Dialogue isolation', (ch, sr) => isolateDialogue(ch, sr, { strength: dialogueStrength }))} disabled={busy}>Apply Dialogue Isolation</button>
                </div>

                <div className="mpx-rx-tool">
                  <h5>Wind & Rumble Reduction</h5>
                  <p>High-pass rumble filter plus low-mid peaking cut for wind noise.</p>
                  <label className="mpx-slider"><span>Strength <b>{Math.round(windStrength * 100)}%</b></span><input type="range" min={0} max={1} step={0.05} value={windStrength} onChange={(e) => setWindStrength(Number(e.target.value))} /></label>
                  <button type="button" className="mp-btn mp-btn-sm" onClick={() => void applyTool('Wind reduction', (ch, sr) => windReduction(ch, sr, { strength: windStrength }))} disabled={busy}>Apply Wind Reduction</button>
                </div>
              </div>
              <p className="mpx-hint">All tools are deterministic offline DSP: no cloud models and no pretrained AI restoration. "AI-assisted" restoration is not implemented; the preset chains, spectral selection and batch processing are manual/algorithmic tools.</p>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
