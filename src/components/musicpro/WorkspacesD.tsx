// MODUS Music Studio Pro — Audacity-style waveform editing workspace and
// Adobe Audition-style repair/diagnostics + multitrack workspace.
// All audio operations use real sample data, real offline Web Audio rendering
// and upload edited WAV files as new takes in the MODUS library.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play, Square, Circle, Scissors, Copy, Trash2, RotateCcw, Volume2, Wand2, Download, Info,
  ChevronRight, FileAudio, Activity,
} from 'lucide-react';
import type { DawWorkspaceProps } from './shared';
import type { MPClip, MPTrack } from '../../lib/musicPro/types';
import { mpUid, activeTakeOffset, resolveClipAssetId } from '../../lib/musicPro/types';
import { computeWaveformPeaks, computeSpectrum, fmtDb, fmtLufs } from '../../lib/musicPro/analysis';
import { BUILTIN_PLUGINS, type MusicPluginManifest } from '../../lib/musicPro/effects';
import {
  analyzeChannels, channelPeak, clampNum, linToDb, copyChannelsFromBuffer, loadClipAudio, commitProcessedTake,
  normalizeToDb, reverseRange, fadeRange, trimSilence, renderThroughPlugin, sliceChannels, makeAudioBuffer,
  wavBlobFromChannels, type CommitTakeOptions,
} from '../../lib/musicPro/audioEdit';
import '../../styles/musicpro-workspaces-d.css';

type AudioLoaded = {
  buffer: AudioBuffer;
  channels: Float32Array[];
  sampleRate: number;
  peaks: { min: Float32Array; max: Float32Array };
  duration: number;
};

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
  a.href = url; a.download = `${name}.wav`;
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function clipAtProject(clip: MPClip | null, track: MPTrack | null | undefined): string {
  return `${clip?.name || 'audio'}${track ? ` — ${track.name}` : ''}`;
}

function WaveCanvas({ peaks, selection, height = 128, spectrum, color = '#4aa3ff' }: {
  peaks: { min: Float32Array; max: Float32Array } | null;
  selection?: { start: number; end: number } | null;
  height?: number;
  spectrum?: { freqs: number[]; db: number[] } | null;
  color?: string;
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
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();
    if (selection && selection.end > selection.start) {
      const x0 = selection.start * W, x1 = selection.end * W;
      ctx.fillStyle = 'rgba(74, 163, 255, 0.22)';
      ctx.fillRect(x0, 0, Math.max(1, x1 - x0), H);
      ctx.strokeStyle = 'rgba(74, 163, 255, 0.75)';
      ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x0, H); ctx.moveTo(x1, 0); ctx.lineTo(x1, H); ctx.stroke();
    }
    if (spectrum) {
      const { freqs, db } = spectrum;
      if (freqs.length) {
        const minDb = -100, maxDb = 0;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let i = 0; i < freqs.length; i++) {
          const x = (i / Math.max(1, freqs.length - 1)) * W;
          const v = clampNum((db[i] - minDb) / (maxDb - minDb), 0, 1);
          const y = H - v * (H - 8) - 4;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } else if (peaks) {
      const n = peaks.min.length;
      const mid = H / 2;
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = (i / Math.max(1, n - 1)) * W;
        const y0 = mid - peaks.max[i] * mid * 1.9;
        const y1 = mid - peaks.min[i] * mid * 1.9;
        ctx.rect(x, Math.min(y0, y1), Math.max(1, W / n), Math.max(1, Math.abs(y1 - y0)));
      }
      ctx.fill();
    }
    if (!peaks && !spectrum) {
      ctx.fillStyle = '#8a8f9c';
      ctx.font = '12px sans-serif';
      ctx.fillText('Load an audio clip to see the waveform.', 14, H / 2 + 4);
    }
  }, [peaks, selection, spectrum, color]);
  return <canvas ref={ref} className="mpwd-canvas" width={920} height={height} aria-label="Audio waveform" />;
}

/** Convert a pointer position on a waveform canvas to seconds (0..duration). */
function canvasSec(e: React.MouseEvent<HTMLCanvasElement>, duration: number): number {
  const r = e.currentTarget.getBoundingClientRect();
  const p = (e.clientX - r.left) / Math.max(1, r.width);
  return clampNum(p, 0, 1) * duration;
}

function useAudioClipBuffer(api: DawWorkspaceProps['api'], clip: MPClip | null) {
  const [audio, setAudio] = useState<AudioLoaded | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const assetId = clip ? resolveClipAssetId(clip) : null;
  useEffect(() => {
    let cancelled = false;
    setAudio(null); setError('');
    if (!clip) { setLoading(false); return; }
    if (!assetId) { setLoading(false); setError('This clip has no audio asset yet.'); return; }
    setLoading(true);
    (async () => {
      try {
        const loaded = await loadClipAudio(api, clip);
        if (cancelled) return;
        if (!loaded) { setError('The audio file could not be decoded. It may be missing from the library or use an unsupported codec.'); return; }
        const peaks = computeWaveformPeaks(loaded.buffer, 700);
        setAudio({ buffer: loaded.buffer, channels: loaded.channels, sampleRate: loaded.sampleRate, peaks, duration: loaded.buffer.duration });
      } catch (e: any) {
        if (!cancelled) setError(String(e?.message || 'The audio file could not be decoded.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [api, clip?.id, assetId]);
  const setFromChannels = useCallback((channels: Float32Array[], sampleRate: number) => {
    try {
      const buf = makeAudioBuffer(channels, sampleRate);
      setAudio({ buffer: buf, channels, sampleRate, peaks: computeWaveformPeaks(buf, 700), duration: buf.duration });
    } catch { /* keep previous audio */ }
  }, []);
  return { audio, loading, error, setFromChannels, setError };
}

function audioClips(api: DawWorkspaceProps['api']): MPClip[] {
  return api.project.clips.filter((c) => c.kind === 'audio' && (c.sessionSlot === null || c.sessionSlot === undefined));
}

function defaultPlugin(api: DawWorkspaceProps['api'], id: string): MusicPluginManifest | undefined {
  return api.plugins.find((p) => p.id === id) || api.plugins.find((p) => p.id === id.replace('com.modus.music.', 'com.modus.music.')) || BUILTIN_PLUGINS.find((p) => p.id === id);
}

// ============================== AUDACITY ==============================

export function AudacityWorkspace({ api }: DawWorkspaceProps) {
  const project = api.project;
  const allAudio = useMemo(() => audioClips(api), [api.project.clips]);
  const tracks = useMemo(() => project.tracks.filter((t) => t.kind === 'audio' || allAudio.some((c) => c.trackId === t.id)), [project.tracks, allAudio]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(() => allAudio[0]?.id || null);
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null);
  const [tool, setTool] = useState<'select' | 'move'>('select');
  const [busy, setBusy] = useState('');
  const [fxId, setFxId] = useState('com.modus.music.eq3');

  const clip = useMemo(() => project.clips.find((c) => c.id === selectedClipId) || null, [project.clips, selectedClipId]);
  const track = useMemo(() => (clip ? project.tracks.find((t) => t.id === clip.trackId) || null : null), [project.tracks, clip]);
  const { audio, loading, error, setFromChannels, setError } = useAudioClipBuffer(api, clip);

  // Keep selection valid.
  useEffect(() => {
    if (selectedClipId && !allAudio.some((c) => c.id === selectedClipId)) {
      setSelectedClipId(allAudio[0]?.id || null);
      setSelection(null);
    }
  }, [allAudio, selectedClipId]);
  useEffect(() => { setSelection(null); }, [selectedClipId, clip?.activeTakeId]);

  const dragRef = useRef<{ mode: 'select' | 'move'; startSec: number; startX: number; origStartBeat: number; moved: boolean } | null>(null);
  const spb = 60 / Math.max(30, project.bpm);

  const onMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!clip) return;
    if (tool === 'move') {
      dragRef.current = { mode: 'move', startSec: 0, startX: e.clientX, origStartBeat: clip.startBeat, moved: false };
      return;
    }
    if (!audio) return;
    const sec = canvasSec(e, audio.duration);
    dragRef.current = { mode: 'select', startSec: sec, startX: e.clientX, origStartBeat: clip.startBeat, moved: false };
    setSelection({ start: sec, end: sec });
  };
  const onMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d || !clip) return;
    if (d.mode === 'move') {
      const dx = e.clientX - d.startX;
      if (Math.abs(dx) > 3) d.moved = true;
      const r = e.currentTarget.getBoundingClientRect();
      const beats = (dx / Math.max(1, r.width)) * (audio?.duration || 4) / spb;
      const snap = project.snap > 0 ? project.snap : 0.25;
      const next = Math.max(0, Math.round((d.origStartBeat + beats) / snap) * snap);
      if (next !== clip.startBeat) api.updateClip(clip.id, { startBeat: next });
    } else if (audio) {
      const sec = canvasSec(e, audio.duration);
      const a = Math.min(d.startSec, sec), b = Math.max(d.startSec, sec);
      if (b - a > 0.01) setSelection({ start: a, end: b });
    }
  };
  const onMouseUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d || !clip) return;
    if (d.mode === 'move' && d.moved) api.toast(`Moved "${clip.name}" to beat ${clip.startBeat.toFixed(2)}.`, 'info');
  };

  const runSampleEdit = async (
    label: string,
    transform: (channels: Float32Array[], sr: number) => Float32Array[],
    opts: Omit<CommitTakeOptions, 'source' | 'name'> = {},
  ) => {
    if (!clip || !audio || busy) return;
    setBusy(label); setError('');
    try {
      const out = transform(audio.channels, audio.sampleRate);
      const res = await commitProcessedTake(api, clip, out, audio.sampleRate, { ...opts, source: 'music-pro-audacity', name: label });
      if (res) {
        setFromChannels(out, audio.sampleRate);
        setSelection(null);
      }
    } catch (e: any) {
      api.toast(`${label} failed: ${String(e?.message || e)}`, 'error');
    } finally { setBusy(''); }
  };

  const selSamples = (): [number, number] | null => {
    if (!audio || !selection || selection.end - selection.start < 0.005) return null;
    return [Math.max(0, Math.floor(selection.start * audio.sampleRate)), Math.min(audio.channels[0].length, Math.ceil(selection.end * audio.sampleRate))];
  };

  const trimSilenceAction = async () => {
    if (!clip || !audio || busy) return;
    setBusy('Trim silence'); setError('');
    try {
      const r = trimSilence(audio.channels, audio.sampleRate);
      const newLen = r.endSample - r.startSample;
      if (newLen < 10 || newLen >= audio.channels[0].length - 2) {
        api.toast('No removable silence was found at the 0.003 amplitude threshold.', 'info');
        return;
      }
      const sr = audio.sampleRate;
      const patch: Partial<MPClip> = {
        startBeat: clip.startBeat + (r.startSample / sr) / spb,
        lengthBeats: Math.max(0.05, (newLen / sr) / spb),
        fadeInBeats: 0, fadeOutBeats: 0,
      };
      const res = await commitProcessedTake(api, clip, r.channels, sr, { source: 'music-pro-audacity', name: 'Trim silence', clipPatch: patch });
      if (res) { setFromChannels(r.channels, sr); setSelection(null); }
    } catch (e: any) {
      api.toast(`Trim silence failed: ${String(e?.message || e)}`, 'error');
    } finally { setBusy(''); }
  };

  const trimToSelection = () => {
    if (!clip || !audio || !selection || selection.end - selection.start < 0.02) { api.toast('Drag a selection on the waveform first.', 'info'); return; }
    const start = Math.max(0, selection.start), end = Math.min(audio.duration, selection.end);
    const newOffset = activeTakeOffset(clip) + start;
    api.updateClip(clip.id, {
      startBeat: clip.startBeat + start / spb,
      lengthBeats: Math.max(0.05, (end - start) / spb),
      audioOffsetSec: newOffset,
      fadeInBeats: Math.min(clip.fadeInBeats || 0, (end - start) / spb),
      fadeOutBeats: Math.min(clip.fadeOutBeats || 0, (end - start) / spb),
    });
    api.toast(`Trimmed "${clip.name}" to the selection (${(end - start).toFixed(2)} s).`, 'success');
    setSelection(null);
  };

  const splitAtPlayhead = () => {
    if (!clip) return;
    const rel = api.playheadBeat - clip.startBeat;
    if (rel <= 0.05 || rel >= clip.lengthBeats - 0.05) { api.toast('Move the playhead inside the selected clip to split it.', 'info'); return; }
    const rightId = mpUid('clp');
    const takes = clip.takes || [];
    const right: MPClip = {
      ...clip, id: rightId, name: `${clip.name} (split)`, startBeat: clip.startBeat + rel, lengthBeats: clip.lengthBeats - rel,
      audioOffsetSec: activeTakeOffset(clip) + rel * spb, takes: takes.map((t) => ({ ...t, id: mpUid('tk') })), fadeInBeats: 0,
    };
    api.updateProject((p) => {
      const patched = p.clips.map((c) => (c.id === clip.id ? { ...c, lengthBeats: rel, fadeOutBeats: 0 } : c));
      return { ...p, clips: [...patched, right] };
    }, 'Split audio clip');
    setSelectedClipId(rightId);
    api.toast(`Split "${clip.name}" at beat ${(clip.startBeat + rel).toFixed(2)}.`, 'success');
  };

  const fxPlugins = useMemo(() => api.plugins.filter((p) => p.kind !== 'midi'), [api.plugins]);
  const fxPlugin = fxPlugins.find((p) => p.id === fxId) || fxPlugins[0];

  return (
    <div className="mpwd mpwd-audacity">
      <div className="mpwd-top">
        <div className="mpwd-brand"><FileAudio size={14} /> Audacity-style <span>Waveform editor · selection tools · destructive audio edits</span></div>
        <div className="mpwd-tools">
          <button type="button" className={tool === 'select' ? 'mpwd-btn on' : 'mpwd-btn'} onClick={() => setTool('select')} title="Drag on the waveform to select a time range">Select region</button>
          <button type="button" className={tool === 'move' ? 'mpwd-btn on' : 'mpwd-btn'} onClick={() => setTool('move')} title="Drag the waveform left or right to move the clip on the timeline">Move clip</button>
          <button type="button" className="mpwd-btn" onClick={() => { if (api.engine.isPlaying()) api.stop(); else api.play({ fromBeat: Math.max(0, api.playheadBeat), mode: 'arrangement' }); }}>{api.playing ? <><Square size={12} /> Stop</> : <><Play size={12} /> Play</>}</button>
          <button type="button" className={api.recording ? 'mpwd-btn rec on' : 'mpwd-btn rec'} onClick={() => api.record()}><Circle size={11} fill={api.recording ? 'currentColor' : 'none'} /> {api.recording ? 'Stop rec' : 'Record'}</button>
          <button type="button" className="mpwd-btn" onClick={() => { const t = api.addTrack({ name: `Stereo Track ${project.tracks.length + 1}`, kind: 'audio', instrument: null, volumeDb: -6 }); api.toast(`Added audio track "${t.name}".`, 'success'); }}>+ Stereo track</button>
          <span className="mpwd-meta">{project.bpm} BPM · snap {project.snap || 0.25} · 44.1 kHz render</span>
        </div>
      </div>

      <div className="mpwd-grid">
        <aside className="mpwd-side">
          <div className="mpwd-panel-title">Tracks</div>
          {tracks.length === 0 && <p className="mpwd-note">No audio tracks or audio clips yet. Use “+ Stereo track”, record audio, upload in Sound Library, or import from AI Studio.</p>}
          {tracks.map((t) => (
            <div key={t.id} className={`mpwd-track ${clip?.trackId === t.id ? 'sel' : ''}`}>
              <button type="button" className="mpwd-track-name" onClick={() => { api.selectTrack(t.id); const c = allAudio.find((x) => x.trackId === t.id); if (c) { setSelectedClipId(c.id); api.selectClip(c.id, t.id); } }}>
                <span className="mpwd-dot" style={{ background: t.color || '#4aa3ff' }} />{t.name}
              </button>
              <div className="mpwd-mini-btns">
                <button type="button" className={t.mute ? 'on m' : ''} onClick={() => api.updateTrack(t.id, { mute: !t.mute })} title="Mute track">M</button>
                <button type="button" className={t.solo ? 'on s' : ''} onClick={() => api.updateTrack(t.id, { solo: !t.solo })} title="Solo track">S</button>
              </div>
            </div>
          ))}
          <div className="mpwd-panel-title">Audio clip</div>
          <select className="mpwd-select" value={selectedClipId || ''} onChange={(e) => { const id = e.target.value || null; setSelectedClipId(id); const c = allAudio.find((x) => x.id === id); if (c) { api.selectTrack(c.trackId); api.selectClip(c.id, c.trackId); } }} aria-label="Select audio clip">
            <option value="">Select an audio clip…</option>
            {allAudio.map((c) => <option key={c.id} value={c.id}>{clipAtProject(c, project.tracks.find((t) => t.id === c.trackId))} · beat {c.startBeat}</option>)}
          </select>
          {clip && (
            <div className="mpwd-facts">
              <div><span>Track</span><strong>{track?.name || '—'}</strong></div>
              <div><span>Timeline</span><strong>beat {clip.startBeat.toFixed(2)} · {clip.lengthBeats.toFixed(2)} beats</strong></div>
              <div><span>Active take</span><strong>{(clip.takes || []).find((t) => t.id === clip.activeTakeId)?.name || 'Original asset'}</strong></div>
              <div><span>Takes</span><strong>{clip.takes?.length || 0}</strong></div>
            </div>
          )}
          <div className="mpwd-panel-title">Effect</div>
          <select className="mpwd-select" value={fxPlugin?.id || ''} onChange={(e) => setFxId(e.target.value)} aria-label="Effect to render">
            {fxPlugins.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </aside>

        <main className="mpwd-main">
          {!clip && <div className="mpwd-empty">Select an audio clip to load its waveform. Add audio with Sound Library, Recording, or AI Music Studio.</div>}
          {clip && loading && <div className="mpwd-empty">Loading audio…</div>}
          {clip && error && <div className="mpwd-empty err">{error}</div>}
          {clip && audio && (
            <>
              <div className="mpwd-wave-head">
                <strong>{clip.name}</strong>
                <span>{audio.duration.toFixed(2)} s · {audio.sampleRate} Hz · {audio.channels.length} ch · peak {fmtDb(linToDb(channelPeak(audio.channels)))}</span>
                <span className="mpwd-sel">{selection && selection.end - selection.start > 0.005 ? `Selection ${selection.start.toFixed(2)} – ${selection.end.toFixed(2)} s (${(selection.end - selection.start).toFixed(2)} s)` : 'No selection (drag on waveform)'}</span>
              </div>
              <div className="mpwd-canvas-wrap">
                <WaveCanvas peaks={audio.peaks} selection={selection} color="#4aa3ff" />
                <canvas
                  className="mpwd-hit"
                  aria-label="Waveform selection surface"
                  onMouseDown={onMouseDown}
                  onMouseMove={onMouseMove}
                  onMouseUp={onMouseUp}
                  onMouseLeave={() => { if (dragRef.current?.mode === 'select') dragRef.current = null; }}
                />
              </div>
              <div className="mpwd-actions">
                <button type="button" className="mpwd-btn" disabled={!selection} onClick={trimToSelection}><Scissors size={12} /> Trim to selection</button>
                <button type="button" className="mpwd-btn" onClick={splitAtPlayhead}><Scissors size={12} /> Split at playhead</button>
                <button type="button" className="mpwd-btn" disabled={!!busy} onClick={() => void trimSilenceAction()}><Wand2 size={12} /> Trim silence</button>
                <button type="button" className="mpwd-btn" disabled={!!busy} onClick={() => void runSampleEdit('Normalize -1 dBFS', (ch) => normalizeToDb(ch, -1))}>Normalize</button>
                <button type="button" className="mpwd-btn" disabled={!!busy} onClick={() => void runSampleEdit(selection ? 'Reverse selection' : 'Reverse clip', (ch, sr) => {
                  const r = selSamples(); return reverseRange(ch, r ? r[0] : 0, r ? r[1] : ch[0].length);
                })}><RotateCcw size={12} /> Reverse {selection ? 'selection' : 'clip'}</button>
                <button type="button" className="mpwd-btn" disabled={!!busy || !fxPlugin} onClick={async () => {
                  if (!fxPlugin || !clip || !audio || busy) return;
                  setBusy(`FX ${fxPlugin.name}`); setError('');
                  try {
                    const out = await renderThroughPlugin(audio.channels, audio.sampleRate, fxPlugin, defaultParams(fxPlugin));
                    const res = await commitProcessedTake(api, clip, out, audio.sampleRate, { source: 'music-pro-audacity', name: `FX ${fxPlugin.name}` });
                    if (res) { setFromChannels(out, audio.sampleRate); setSelection(null); }
                  } catch (e: any) { api.toast(`Effect render failed: ${String(e?.message || e)}`, 'error'); }
                  finally { setBusy(''); }
                }}><Wand2 size={12} /> Apply {fxPlugin?.name || 'effect'}</button>
                <button type="button" className="mpwd-btn" onClick={() => api.duplicateClip(clip.id)}><Copy size={12} /> Duplicate</button>
                <button type="button" className="mpwd-btn danger" onClick={() => { api.removeClip(clip.id); api.toast(`Deleted "${clip.name}".`, 'info'); }}><Trash2 size={12} /> Delete</button>
                <button type="button" className="mpwd-btn" onClick={() => downloadChannels(audio.channels, audio.sampleRate, `${safeName(clip.name)}-edited`)}><Download size={12} /> Export WAV</button>
              </div>
              <div className="mpwd-row">
                <label className="mpwd-range">Clip gain <input type="range" min={-24} max={12} step={0.5} value={clampNum(clip.audioGainDb ?? 0, -24, 12)} onChange={(e) => api.updateClip(clip.id, { audioGainDb: Number(e.target.value) })} /> <em>{clampNum(clip.audioGainDb ?? 0, -24, 12).toFixed(1)} dB</em></label>
                <button type="button" className="mpwd-btn" title="Sets the clip fade-in length (0.5 beat, or the selection length if one is selected). For sample-level fades use Fade in on the Audition or Audio Editor panel." onClick={() => api.updateClip(clip.id, { fadeInBeats: selection ? (selection.end - selection.start) / spb : 0.5 })}>Clip fade in {selection ? '(sel. length)' : '(0.5 beat)'}</button>
                <button type="button" className="mpwd-btn" title="Sets the clip fade-out length (0.5 beat, or the selection length if one is selected). For sample-level fades use Fade out on the Audition or Audio Editor panel." onClick={() => api.updateClip(clip.id, { fadeOutBeats: selection ? (selection.end - selection.start) / spb : 0.5 })}>Clip fade out {selection ? '(sel. length)' : '(0.5 beat)'}</button>
                <button type="button" className={clip.muted ? 'mpwd-btn on' : 'mpwd-btn'} onClick={() => api.updateClip(clip.id, { muted: !clip.muted })}>{clip.muted ? 'Unmute clip' : 'Mute clip'}</button>
                <button type="button" className={clip.loop ? 'mpwd-btn on' : 'mpwd-btn'} onClick={() => api.updateClip(clip.id, { loop: !clip.loop })}>Loop {clip.loop ? 'on' : 'off'}</button>
              </div>
              {busy && <div className="mpwd-busy"><Info size={12} /> {busy} — rendering offline and uploading a new WAV take…</div>}
              <p className="mpwd-note">Edits marked Normalize, Reverse, Trim silence and FX render real audio offline, upload a new WAV asset to the library and add it as an active take. Original audio and earlier takes stay in the library. Trim silence updates the clip start and length after rendering.</p>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

// ============================== AUDITION ==============================

const PROCESS_ACTIONS: { id: string; label: string; desc: string; pluginId?: string; kind: 'plugin' | 'normalize' | 'reverse' | 'fadeIn' | 'fadeOut'; params?: Record<string, any> }[] = [
  { id: 'normalize', label: 'Normalize to −1 dBFS', desc: 'Scale peak to −1 dBFS', kind: 'normalize' },
  { id: 'limiter', label: 'Brickwall limiter −1 dB', desc: 'MODUS Brickwall Limiter defaults', pluginId: 'com.modus.music.limiter', kind: 'plugin' },
  { id: 'compressor', label: 'Bus compressor', desc: 'MODUS Bus Compressor defaults', pluginId: 'com.modus.music.compressor', kind: 'plugin' },
  { id: 'deesser', label: 'De-esser', desc: 'MODUS De-Esser defaults', pluginId: 'com.modus.music.deesser', kind: 'plugin' },
  { id: 'lowcut', label: 'Low-cut EQ (hum/rumble cleanup)', desc: 'Console EQ with −12 dB lows (EQ only, not spectral AI denoise)', pluginId: 'com.modus.music.eq3', kind: 'plugin', params: { lowDb: -12, midDb: 0, highDb: 0, midHz: 1000, midQ: 0.9 } },
  { id: 'reverse', label: 'Reverse selection', desc: 'Reverse selected time range, or the whole clip', kind: 'reverse' },
  { id: 'fadeIn', label: 'Fade in', desc: 'Linear fade in over selection or whole clip', kind: 'fadeIn' },
  { id: 'fadeOut', label: 'Fade out', desc: 'Linear fade out over selection or whole clip', kind: 'fadeOut' },
];

type PeakRow = { clipId: string; name: string; beforeDb: number; afterDb: number; gain: number };

export function AuditionWorkspace({ api }: DawWorkspaceProps) {
  const project = api.project;
  const allAudio = useMemo(() => audioClips(api), [api.project.clips]);
  const [view, setView] = useState<'waveform' | 'multitrack'>('waveform');
  const [selectedClipId, setSelectedClipId] = useState<string | null>(() => allAudio[0]?.id || null);
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null);
  const [busy, setBusy] = useState('');
  const [peakRows, setPeakRows] = useState<PeakRow[]>([]);
  const [mtNotice, setMtNotice] = useState('');
  const clip = useMemo(() => project.clips.find((c) => c.id === selectedClipId) || null, [project.clips, selectedClipId]);
  const { audio, loading, error, setFromChannels, setError } = useAudioClipBuffer(api, clip);

  useEffect(() => {
    if (selectedClipId && !allAudio.some((c) => c.id === selectedClipId)) {
      setSelectedClipId(allAudio[0]?.id || null);
      setSelection(null);
    }
  }, [allAudio, selectedClipId]);
  useEffect(() => { setSelection(null); }, [selectedClipId, clip?.activeTakeId]);

  const diag = useMemo(() => (audio ? analyzeChannels(audio.channels, audio.sampleRate) : null), [audio]);
  const spectrum = useMemo(() => (audio ? computeSpectrum(audio.buffer, 2048) : null), [audio]);

  const spb = 60 / Math.max(30, project.bpm);
  const dragRef = useRef<number | null>(null);
  const onDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!audio) return;
    const sec = canvasSec(e, audio.duration);
    dragRef.current = sec;
    setSelection({ start: sec, end: sec });
  };
  const onMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!audio || dragRef.current === null) return;
    const sec = canvasSec(e, audio.duration);
    const a = Math.min(dragRef.current, sec), b = Math.max(dragRef.current, sec);
    if (b - a > 0.005) setSelection({ start: a, end: b });
  };
  const onUp = () => { dragRef.current = null; };

  const runAction = async (act: typeof PROCESS_ACTIONS[number]) => {
    if (!clip || !audio || busy) return;
    setBusy(act.label); setError('');
    try {
      const sr = audio.sampleRate;
      const len = audio.channels[0].length;
      const selA = selection ? clampNum(Math.floor(selection.start * sr), 0, len) : 0;
      const selB = selection ? clampNum(Math.ceil(selection.end * sr), 0, len) : len;
      let out: Float32Array[];
      if (act.kind === 'normalize') out = normalizeToDb(audio.channels, -1);
      else if (act.kind === 'reverse') out = reverseRange(audio.channels, selA, selB);
      else if (act.kind === 'fadeIn') out = fadeRange(audio.channels, selA, selB, 'in');
      else if (act.kind === 'fadeOut') out = fadeRange(audio.channels, selA, selB, 'out');
      else {
        const plugin = act.pluginId ? defaultPlugin(api, act.pluginId) : undefined;
        if (!plugin) throw new Error(`Required effect ${act.pluginId} is not available.`);
        const params = { ...defaultParams(plugin), ...(act.params || {}) };
        out = await renderThroughPlugin(audio.channels, sr, plugin, params);
      }
      const res = await commitProcessedTake(api, clip, out, sr, { source: 'music-pro-audition', name: act.label });
      if (res) { setFromChannels(out, sr); setSelection(null); }
    } catch (e: any) { api.toast(`${act.label} failed: ${String(e?.message || e)}`, 'error'); }
    finally { setBusy(''); }
  };

  const takes = (clip?.takes || []).filter((t) => t.assetId);
  const activeTakeId = clip?.activeTakeId || takes.find((t) => t.assetId === (clip ? resolveClipAssetId(clip) : null))?.id || null;
  const useTake = (takeId: string) => {
    if (!clip) return;
    const t = takes.find((x) => x.id === takeId);
    if (!t || !t.assetId) return;
    api.updateClip(clip.id, { activeTakeId: t.id, assetId: t.assetId, audioOffsetSec: t.offsetSec || 0, fileName: `${t.name}.wav` });
    api.toast(`Using take "${t.name}".`, 'info');
  };

  const matchPeaks = async () => {
    if (busy) return;
    setBusy('Match audio clip peaks'); setMtNotice('');
    const rows: PeakRow[] = [];
    try {
      for (const c of allAudio) {
        const id = resolveClipAssetId(c);
        if (!id) { rows.push({ clipId: c.id, name: c.name, beforeDb: NaN, afterDb: NaN, gain: 0 }); continue; }
        const buf = await api.engine.loadAssetBuffer(id);
        if (!buf) { rows.push({ clipId: c.id, name: c.name, beforeDb: NaN, afterDb: NaN, gain: 0 }); continue; }
        const peak = channelPeak(copyChannelsFromBuffer(buf));
        if (peak < 1e-6) { rows.push({ clipId: c.id, name: c.name, beforeDb: -120, afterDb: -120, gain: 0 }); continue; }
        const beforeDb = linToDb(peak);
        const delta = -3 - beforeDb;
        const beforeGain = Number(c.audioGainDb || 0);
        const gain = clampNum(beforeGain + delta, -24, 24);
        api.updateClip(c.id, { audioGainDb: gain });
        rows.push({ clipId: c.id, name: c.name, beforeDb: beforeDb + beforeGain, afterDb: beforeDb + gain, gain });
      }
      setPeakRows(rows);
      const ok = rows.filter((r) => Number.isFinite(r.beforeDb)).length;
      const skipped = rows.length - ok;
      setMtNotice(`Measured ${rows.length} arrangement audio clip${rows.length === 1 ? '' : 's'}: ${ok} adjusted toward a −3 dBFS peak using clip gain${skipped ? `; ${skipped} skipped because the audio could not be loaded` : ''}. Clip gain is clamped to −24…+24 dB.`);
      api.toast('Clip gains updated from measured peaks.', 'success');
    } catch (e: any) {
      api.toast(`Peak match failed: ${String(e?.message || e)}`, 'error');
    } finally { setBusy(''); }
  };

  const arrEnd = Math.max(4, ...allAudio.map((c) => c.startBeat + c.lengthBeats));
  const tracksWithAudio = project.tracks.filter((t) => allAudio.some((c) => c.trackId === t.id));

  return (
    <div className="mpwd mpwd-audition">
      <div className="mpwd-top">
        <div className="mpwd-brand"><Activity size={14} /> Audition-style <span>Repair diagnostics · waveform &amp; multitrack</span></div>
        <div className="mpwd-tools">
          <button type="button" className={view === 'waveform' ? 'mpwd-btn on' : 'mpwd-btn'} onClick={() => setView('waveform')}>Waveform</button>
          <button type="button" className={view === 'multitrack' ? 'mpwd-btn on' : 'mpwd-btn'} onClick={() => setView('multitrack')}>Multitrack</button>
          <button type="button" className="mpwd-btn" onClick={() => { if (api.engine.isPlaying()) api.stop(); else api.play({ fromBeat: Math.max(0, api.playheadBeat), mode: 'arrangement' }); }}>{api.playing ? <><Square size={12} /> Stop</> : <><Play size={12} /> Play</>}</button>
          <span className="mpwd-meta">{project.bpm} BPM · {allAudio.length} audio clip{allAudio.length === 1 ? '' : 's'}</span>
        </div>
      </div>

      {view === 'waveform' && (
        <div className="mpwd-grid">
          <aside className="mpwd-side">
            <div className="mpwd-panel-title">Source clip</div>
            <select className="mpwd-select" value={selectedClipId || ''} onChange={(e) => { setSelectedClipId(e.target.value || null); const c = allAudio.find((x) => x.id === e.target.value); if (c) { api.selectTrack(c.trackId); api.selectClip(c.id, c.trackId); } }} aria-label="Select audio clip">
              <option value="">Select an audio clip…</option>
              {allAudio.map((c) => <option key={c.id} value={c.id}>{clipAtProject(c, project.tracks.find((t) => t.id === c.trackId))}</option>)}
            </select>
            {!clip && <p className="mpwd-note">No audio clip selected. Add audio from the Sound Library, Recording tab, AI Music Studio or another workspace.</p>}
            {loading && <p className="mpwd-note">Loading audio…</p>}
            {error && <p className="mpwd-note err">{error}</p>}
            {diag && audio && (
              <>
                <div className="mpwd-panel-title">Diagnostics</div>
                <div className="mpwd-facts">
                  <div><span>Duration</span><strong>{audio.duration.toFixed(2)} s</strong></div>
                  <div><span>Sample rate / channels</span><strong>{audio.sampleRate} Hz · {audio.channels.length} ch</strong></div>
                  <div><span>Integrated loudness</span><strong>{fmtLufs(diag.lufs)}</strong></div>
                  <div><span>True peak (est.)</span><strong>{Number.isFinite(diag.truePeakDb) && diag.truePeakDb > -119 ? `${diag.truePeakDb.toFixed(2)} dBTP` : '-∞ dBTP'}</strong></div>
                  <div><span>Sample peak / RMS</span><strong>{fmtDb(diag.peakDb)} / {fmtDb(diag.rmsDb)}</strong></div>
                  <div><span>Crest factor</span><strong>{fmtDb(diag.crestDb)}</strong></div>
                  <div><span>Stereo correlation</span><strong>{diag.correlation.toFixed(2)}</strong></div>
                  <div><span>Clipped samples</span><strong>{diag.clippingSamples}</strong></div>
                </div>
                <p className="mpwd-note">Loudness is a BS.1770-style approximation and true peak uses 4× interpolation. These are measurements, not a certified meter.</p>
              </>
            )}
            {clip && (
              <>
                <div className="mpwd-panel-title">Takes ({takes.length})</div>
                {takes.length === 0 && <p className="mpwd-note">This clip uses its original library asset. Every repair or processed render adds a take here.</p>}
                {takes.map((t) => (
                  <div key={t.id} className={`mpwd-take ${t.id === activeTakeId ? 'on' : ''}`}>
                    <button type="button" onClick={() => useTake(t.id)} title="Make this take the active clip audio">{t.id === activeTakeId ? '● ' : '○ '}{t.name}</button>
                    <em>{new Date(t.recordedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</em>
                  </div>
                ))}
              </>
            )}
          </aside>
          <main className="mpwd-main">
            {clip && audio ? (
              <>
                <div className="mpwd-wave-head">
                  <strong>{clip.name}</strong>
                  <span>{selection && selection.end - selection.start > 0.005 ? `Selection ${selection.start.toFixed(2)} – ${selection.end.toFixed(2)} s` : 'Drag on the waveform to select a repair range'}</span>
                </div>
                <div className="mpwd-canvas-wrap">
                  <WaveCanvas peaks={audio.peaks} selection={selection} color="#7a9cff" />
                  <canvas className="mpwd-hit" aria-label="Audition waveform selection surface" onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={() => { dragRef.current = null; }} />
                </div>
                <div className="mpwd-panel-title">Frequency spectrum (central window)</div>
                <WaveCanvas peaks={null} spectrum={spectrum} height={92} color="#ff5964" />
                <div className="mpwd-panel-title">Repair &amp; process</div>
                <div className="mpwd-actions">
                  {PROCESS_ACTIONS.map((act) => (
                    <button key={act.id} type="button" className="mpwd-btn" disabled={!!busy || !audio} title={act.desc} onClick={() => void runAction(act)}>{act.label}</button>
                  ))}
                  <button type="button" className="mpwd-btn" onClick={() => downloadChannels(audio.channels, audio.sampleRate, `${safeName(clip.name)}-audition`)}><Download size={12} /> Export current WAV</button>
                </div>
                {busy && <div className="mpwd-busy"><Info size={12} /> {busy} — rendering offline and uploading a new WAV take…</div>}
                <p className="mpwd-note">Processes render the selected range (or the full buffer when nothing is selected) through real offline audio effects, upload a new WAV asset and add it as an active take. “Low-cut EQ” is an equalizer for rumble and hum cleanup; this build does not include spectral AI denoise. Switch takes in the list to compare or return to the original.</p>
              </>
            ) : (
              !loading && !error && <div className="mpwd-empty">Select an audio clip to inspect its waveform, spectrum and diagnostics.</div>
            )}
          </main>
        </div>
      )}

      {view === 'multitrack' && (
        <div className="mpwd-mt">
          {allAudio.length === 0 && <div className="mpwd-empty">No arrangement audio clips yet.</div>}
          {allAudio.length > 0 && (
            <>
              <div className="mpwd-mt-head">
                <strong>Multitrack audio session</strong>
                <button type="button" className="mpwd-btn" disabled={!!busy} onClick={() => void matchPeaks()}>Match audio clip peaks (−3 dBFS)</button>
                <button type="button" className="mpwd-btn" onClick={() => setView('waveform')}>Open selected in Waveform</button>
              </div>
              <div className="mpwd-mt-ruler"><span>0</span><span>{Math.round(arrEnd / 4)} bars · {project.bpm} BPM</span></div>
              {tracksWithAudio.map((t) => (
                <div key={t.id} className="mpwd-mt-row">
                  <div className="mpwd-mt-track">
                    <span className="mpwd-dot" style={{ background: t.color || '#7a9cff' }} />
                    <strong>{t.name}</strong>
                    <button type="button" className={t.mute ? 'on m' : ''} onClick={() => api.updateTrack(t.id, { mute: !t.mute })}>M</button>
                    <button type="button" className={t.solo ? 'on s' : ''} onClick={() => api.updateTrack(t.id, { solo: !t.solo })}>S</button>
                  </div>
                  <div className="mpwd-mt-lane">
                    {allAudio.filter((c) => c.trackId === t.id).map((c) => {
                      const selected = c.id === selectedClipId;
                      return (
                        <button key={c.id} type="button" className={`mpwd-mt-clip ${selected ? 'sel' : ''}`} style={{ left: `${(c.startBeat / arrEnd) * 100}%`, width: `${Math.max(2, (c.lengthBeats / arrEnd) * 100)}%`, borderColor: t.color || '#7a9cff' }} onClick={() => { setSelectedClipId(c.id); api.selectClip(c.id, t.id); api.selectTrack(t.id); }} onDoubleClick={() => { setSelectedClipId(c.id); setView('waveform'); }} title={`${c.name} · beat ${c.startBeat} · ${c.lengthBeats} beats${selected ? ' (selected)' : ''}`}>
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              {mtNotice && <div className="mpwd-busy"><Info size={12} /> {mtNotice}</div>}
              {peakRows.length > 0 && (
                <div className="mpwd-table">
                  <div className="mpwd-table-head"><span>Clip</span><span>Measured peak before</span><span>Clip gain</span><span>Result peak after</span></div>
                  {peakRows.map((r) => (
                    <div key={r.clipId} className="mpwd-table-row">
                      <span>{r.name}</span><span>{Number.isFinite(r.beforeDb) ? fmtDb(r.beforeDb) : 'audio unavailable'}</span><span>{r.gain >= 0 ? '+' : ''}{r.gain.toFixed(1)} dB</span><span>{Number.isFinite(r.afterDb) ? fmtDb(r.afterDb) : '—'}</span>
                    </div>
                  ))}
                </div>
              )}
              <p className="mpwd-note">“Match audio clip peaks” decodes every arrangement audio clip, measures its peak, then adjusts clip gain (clamped to −24…+24 dB) so each clip aims for a −3 dBFS peak. It changes clip gain values, not the stored audio files.</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default AudacityWorkspace;
