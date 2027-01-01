// MODUS Music Studio Pro — Maschine / MPC pad studio.
// Real pad performance with kit banks, note repeat, keyboard and chord modes,
// a 16-pad step grid that writes MIDI to the shared project, pattern variations,
// scene launching and sample slicing with real onset detection.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Drum, Play, Square, Plus, Repeat, Scissors, KeyboardMusic, Copy } from 'lucide-react';
import type { DawWorkspaceProps } from './shared';
import type { MPClip, MPNote } from '../../lib/musicPro/types';
import { MP_SCALES, NOTE_NAMES, mpUid, beatsPerBar } from '../../lib/musicPro/types';
import { instrumentPresetById, type InstrumentPreset } from '../../lib/musicPro/instruments';
import { loadClipAudio, makeAudioBuffer } from '../../lib/musicPro/audioEdit';
import { midiNoteName } from '../../lib/musicPro/pitch';
import '../../styles/musicpro-advanced.css';

const PAD_PITCHES = [36, 37, 38, 39, 40, 41, 42, 43, 45, 46, 47, 48, 49, 50, 51, 56];
const PAD_LABELS = ['Kick', 'Rim', 'Snare', 'Clap', 'Snare 2', 'Low Tom', 'Closed Hat', 'Perc', 'Mid Tom', 'Open Hat', 'Floor Tom', 'Tom 4', 'Crash', 'Perc 2', 'Ride', 'Cowbell'];
const KEYBOARD_KEYS = '1234qwerasdfzxcv';
const BANKS: { id: string; label: string; presetId: string }[] = [
  { id: 'A', label: 'A · MODUS Drum', presetId: 'drum.machine' },
  { id: 'B', label: 'B · 808 Electro', presetId: 'drum.808_kit' },
  { id: 'C', label: 'C · Studio Acoustic', presetId: 'drum.acoustic_kit' },
  { id: 'D', label: 'D · Lo-fi Dust', presetId: 'drum.lofi_kit' },
];
const REPEAT_RATES = [{ label: '1/4', beats: 0.5 }, { label: '1/8', beats: 0.25 }, { label: '1/16', beats: 0.125 }, { label: '1/32', beats: 0.0625 }];
const STEPS = 16;

function presetInstrument(preset: InstrumentPreset) {
  return { engine: preset.engine, presetId: preset.id, name: preset.name, params: { ...preset.params } };
}

/** Detect onset positions in a clip using an energy envelope and pick up to maxSlices regions. */
function detectSlices(channels: Float32Array[], sampleRate: number, maxSlices = 16): { startSample: number; endSample: number; onset: boolean }[] {
  const n = channels[0]?.length || 0;
  if (!n) return [];
  const frame = Math.max(64, Math.floor(sampleRate * 0.01));
  const frames = Math.floor(n / frame);
  if (frames < 4) return [{ startSample: 0, endSample: n, onset: false }];
  const env = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    const base = f * frame;
    for (let i = 0; i < frame; i++) {
      let v = 0;
      for (const ch of channels) v += ch[base + i] || 0;
      v /= channels.length;
      sum += v * v;
    }
    env[f] = Math.sqrt(sum / frame);
  }
  const flux = new Float32Array(frames);
  let sum = 0;
  for (let f = 1; f < frames; f++) {
    flux[f] = Math.max(0, env[f] - env[f - 1]);
    sum += flux[f];
  }
  const mean = sum / Math.max(1, frames - 1);
  let variance = 0;
  for (let f = 1; f < frames; f++) variance += (flux[f] - mean) ** 2;
  const std = Math.sqrt(variance / Math.max(1, frames - 1));
  const threshold = Math.max(0.002, mean + std * 0.9);
  const minGapFrames = Math.max(2, Math.floor(0.08 / 0.01));
  const candidates: { frame: number; score: number }[] = [];
  for (let f = 2; f < frames - 1; f++) {
    if (flux[f] < threshold) continue;
    if (flux[f] < flux[f - 1] || flux[f] < flux[f + 1]) continue;
    candidates.push({ frame: f, score: flux[f] });
  }
  candidates.sort((a, b) => b.score - a.score);
  const picked: number[] = [];
  for (const c of candidates) {
    if (picked.length >= maxSlices - 1) break;
    if (c.frame * frame < minGapFrames * frame) continue;
    if (picked.some((p) => Math.abs(p - c.frame) < minGapFrames)) continue;
    picked.push(c.frame);
  }
  picked.sort((a, b) => a - b);
  const points = [0, ...picked.map((f) => f * frame), n];
  const slices: { startSample: number; endSample: number; onset: boolean }[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    if (b - a < Math.floor(sampleRate * 0.02)) continue;
    slices.push({ startSample: a, endSample: b, onset: i > 0 });
  }
  return slices.slice(0, maxSlices);
}

export default function PadsWorkspace({ api }: DawWorkspaceProps) {
  const { project } = api;
  const [padMode, setPadMode] = useState<'pads' | 'keyboard' | 'chord'>('pads');
  const [bankId, setBankId] = useState('A');
  const [velocity, setVelocity] = useState(0.85);
  const [noteRepeat, setNoteRepeat] = useState(false);
  const [repeatRate, setRepeatRate] = useState('1/16');
  const [activePad, setActivePad] = useState<number | null>(null);
  const [muted, setMuted] = useState<Set<number>>(new Set());
  const [targetTrackId, setTargetTrackId] = useState('');
  const [clipId, setClipId] = useState('');
  const [keyboardRoot, setKeyboardRoot] = useState(60);
  const [sliceClipId, setSliceClipId] = useState('');
  const [sliceBuffers, setSliceBuffers] = useState<AudioBuffer[]>([]);
  const [sliceOnsetFlags, setSliceOnsetFlags] = useState<boolean[]>([]);
  const [padSource, setPadSource] = useState<'kit' | 'slices'>('kit');
  const [slicing, setSlicing] = useState(false);
  const repeatTimer = useRef<number | null>(null);
  const flashTimers = useRef<number[]>([]);

  const bank = BANKS.find((b) => b.id === bankId) || BANKS[0];
  const bankPreset = useMemo(() => instrumentPresetById(bank.presetId), [bank.presetId]);

  const eligibleTracks = useMemo(() => project.tracks.filter((t) => t.kind === 'midi' || t.kind === 'drum'), [project.tracks]);
  const targetTrack = useMemo(() => {
    return project.tracks.find((t) => t.id === targetTrackId)
      || (api.selectedTrack && (api.selectedTrack.kind === 'midi' || api.selectedTrack.kind === 'drum') ? api.selectedTrack : null)
      || eligibleTracks.find((t) => t.instrument?.engine === 'drum')
      || eligibleTracks[0]
      || null;
  }, [api.selectedTrack, eligibleTracks, project.tracks, targetTrackId]);

  const trackClips = useMemo(() => {
    if (!targetTrack) return [] as MPClip[];
    return project.clips
      .filter((c) => c.trackId === targetTrack.id && c.kind === 'midi' && (c.sessionSlot === null || c.sessionSlot === undefined))
      .sort((a, b) => a.startBeat - b.startBeat);
  }, [project.clips, targetTrack]);

  const activeClip = useMemo(() => trackClips.find((c) => c.id === clipId) || trackClips[0] || null, [clipId, trackClips]);
  const audioClips = useMemo(() => project.clips.filter((c) => c.kind === 'audio' && c.assetId), [project.clips]);
  const sliceClip = useMemo(() => {
    return project.clips.find((c) => c.id === sliceClipId && c.kind === 'audio' && c.assetId)
      || (api.selectedClip?.kind === 'audio' && api.selectedClip.assetId ? api.selectedClip : null)
      || audioClips[0]
      || null;
  }, [api.selectedClip, audioClips, project.clips, sliceClipId]);

  useEffect(() => () => {
    if (repeatTimer.current !== null) window.clearInterval(repeatTimer.current);
    for (const t of flashTimers.current) window.clearTimeout(t);
  }, []);

  // Diatonic triads derived from the project key and scale for chord pads.
  const chordPads = useMemo(() => {
    const steps = MP_SCALES[project.scaleId]?.steps || MP_SCALES.major.steps;
    const rootPc = ((project.keyRoot % 12) + 12) % 12;
    const out: { label: string; pitches: number[] }[] = [];
    for (let degree = 0; degree < 7; degree++) {
      const offsets = [0, 2, 4].map((d) => {
        const idx = degree + d;
        const octave = Math.floor(idx / 7) * 12;
        return octave + steps[idx % 7];
      });
      const rootMidi = 48 + rootPc + steps[degree];
      const third = offsets[1] - offsets[0];
      const fifth = offsets[2] - offsets[0];
      const quality = third <= 3 && fifth <= 6 ? 'dim' : third <= 3 ? 'm' : third >= 4 && fifth >= 8 ? 'aug' : '';
      out.push({ label: `${NOTE_NAMES[((rootMidi % 12) + 12) % 12]}${quality}`, pitches: offsets.map((o) => 48 + rootPc + o) });
    }
    for (let degree = 0; degree < 7; degree++) {
      const base = out[degree];
      out.push({ label: `${base.label} +8va`, pitches: base.pitches.map((p) => p + 12) });
    }
    return out;
  }, [project.keyRoot, project.scaleId]);

  const ensureClip = (): MPClip | null => {
    if (activeClip) return activeClip;
    if (!targetTrack) {
      api.toast('Create or select a MIDI/drum track first.', 'info');
      return null;
    }
    const count = trackClips.length + 1;
    const created = api.addClip({
      trackId: targetTrack.id, kind: 'midi', name: `Pattern ${count}`, startBeat: 0, lengthBeats: 4,
      patternId: mpUid('pat'), patternName: `Pattern ${count}`,
    });
    setClipId(created.id);
    return created;
  };

  const createDrumTrack = () => {
    const t = api.addTrack({ name: `${bank.label.split('· ')[1] || 'Pads'} Kit`, kind: 'drum', instrument: presetInstrument(bankPreset), volumeDb: -4 });
    setTargetTrackId(t.id);
    setClipId('');
    api.toast(`Created drum track with ${bankPreset.name}.`, 'success');
  };

  const applyBankToTrack = () => {
    if (!targetTrack) { api.toast('Select a MIDI or drum track first.', 'info'); return; }
    api.updateTrack(targetTrack.id, { instrument: presetInstrument(bankPreset), kind: 'drum' });
    api.toast(`Track "${targetTrack.name}" now uses ${bankPreset.name}.`, 'success');
  };

  const flashPad = (i: number) => {
    setActivePad(i);
    const t = window.setTimeout(() => {
      setActivePad((cur) => (cur === i ? null : cur));
      flashTimers.current = flashTimers.current.filter((x) => x !== t);
    }, 140);
    flashTimers.current.push(t);
  };

  const triggerPad = (index: number) => {
    flashPad(index);
    if (muted.has(index)) return;
    if (padMode === 'pads') {
      if (padSource === 'slices' && sliceBuffers.length) {
        const buf = sliceBuffers[index];
        if (buf) api.engine.previewBuffer(buf);
        return;
      }
      api.engine.auditionInstrument(bankPreset, PAD_PITCHES[index], 0.75, velocity);
      return;
    }
    if (!targetTrack) { api.toast('Select or create a track to play pitched pads.', 'info'); return; }
    if (padMode === 'keyboard') {
      api.previewNote(targetTrack.id, keyboardRoot + index, velocity);
      return;
    }
    const chord = chordPads[index];
    if (chord) api.engine.previewChord(targetTrack, chord.pitches.map((p) => p + (keyboardRoot - 60)), velocity, 1.2);
  };

  const stopRepeat = () => {
    if (repeatTimer.current !== null) {
      window.clearInterval(repeatTimer.current);
      repeatTimer.current = null;
    }
  };

  const holdPad = (index: number) => {
    stopRepeat();
    triggerPad(index);
    if (!noteRepeat) return;
    const rate = REPEAT_RATES.find((r) => r.label === repeatRate) || REPEAT_RATES[2];
    const ms = Math.max(35, (60 / Math.max(30, project.bpm)) * rate.beats * 1000);
    repeatTimer.current = window.setInterval(() => triggerPad(index), ms);
  };

  // Computer keyboard pad triggers.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      const idx = KEYBOARD_KEYS.indexOf(e.key.toLowerCase());
      if (idx < 0) return;
      e.preventDefault();
      holdPad(idx);
    };
    const up = (e: KeyboardEvent) => {
      const idx = KEYBOARD_KEYS.indexOf(e.key.toLowerCase());
      if (idx >= 0) stopRepeat();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  });

  const toggleStep = (step: number, padIndex: number) => {
    const pitch = PAD_PITCHES[padIndex];
    if (muted.has(padIndex)) return;
    const clip = ensureClip();
    if (!clip) return;
    triggerPad(padIndex);
    const beat = step * 0.25;
    const existing = (clip.notes || []).find((n) => n.pitch === pitch && Math.abs(n.start - beat) < 0.04);
    if (existing) {
      api.removeNote(clip.id, existing.id);
    } else {
      const note = api.addNote(clip.id, pitch, beat, 0.22);
      if (note) api.updateNote(clip.id, note.id, { velocity });
    }
  };

  const duplicatePattern = (variation: boolean) => {
    const src = ensureClip();
    if (!src || !targetTrack) return;
    const notes: MPNote[] = (src.notes || []).map((n) => ({ ...n, id: mpUid('n') }));
    if (variation) {
      for (let b = 0; b < src.lengthBeats; b += 0.5) {
        const at = b + 0.25;
        if (at >= src.lengthBeats) break;
        if (!notes.some((n) => n.pitch === 42 && Math.abs(n.start - at) < 0.03)) {
          notes.push({ id: mpUid('n'), pitch: 42, start: at, length: 0.12, velocity: 0.38 });
        }
        if (Math.floor(b * 2) % 4 === 3 && !notes.some((n) => n.pitch === 38 && Math.abs(n.start - b) < 0.03)) {
          notes.push({ id: mpUid('n'), pitch: 38, start: b, length: 0.18, velocity: 0.42 });
        }
      }
    }
    const name = variation ? `${src.name} Var` : `${src.name} Copy`;
    const created = api.addClip({
      trackId: targetTrack.id, kind: 'midi', name, startBeat: src.startBeat + src.lengthBeats,
      lengthBeats: src.lengthBeats, patternId: mpUid('pat'), patternName: name,
    });
    api.replaceClipNotes(created.id, notes);
    setClipId(created.id);
    api.toast(`${variation ? 'Variation' : 'Pattern copy'} "${name}" created at beat ${created.startBeat}.`, 'success');
  };

  const clearPattern = () => {
    if (!activeClip) return;
    api.replaceClipNotes(activeClip.id, []);
    api.toast(`Cleared notes in "${activeClip.name}".`, 'info');
  };

  const sliceSelectedClip = async () => {
    if (!sliceClip) { api.toast('No audio clip with a sample is available. Record or import audio first.', 'info'); return; }
    setSlicing(true);
    try {
      const loaded = await loadClipAudio(api, sliceClip);
      if (!loaded) { api.toast('Could not decode this clip sample.', 'error'); return; }
      const slices = detectSlices(loaded.channels, loaded.sampleRate, 16);
      if (!slices.length) { api.toast('No audio regions found in this clip.', 'info'); return; }
      const buffers = slices.map((s) => makeAudioBuffer(
        loaded.channels.map((c) => c.slice(s.startSample, s.endSample)), loaded.sampleRate,
      ));
      setSliceBuffers(buffers);
      setSliceOnsetFlags(slices.map((s) => s.onset));
      setPadSource('slices');
      const onsets = slices.filter((s) => s.onset).length;
      api.toast(`Chopped "${sliceClip.name}" into ${buffers.length} slice${buffers.length === 1 ? '' : 's'} (${onsets} onset${onsets === 1 ? '' : 's'} detected). Pads 1-${buffers.length} now play the slices.`, 'success');
    } catch (e: any) {
      api.toast(`Slicing failed: ${String(e?.message || e)}`, 'error');
    } finally {
      setSlicing(false);
    }
  };

  const barLen = beatsPerBar(project);
  const noteAt = (pitch: number, step: number) => (activeClip?.notes || []).find((n) => n.pitch === pitch && Math.abs(n.start - step * 0.25) < 0.05);
  const padLabel = (i: number) => {
    if (padMode === 'keyboard') return midiNoteName(keyboardRoot + i);
    if (padMode === 'chord') return chordPads[i]?.label || '—';
    if (padSource === 'slices' && sliceBuffers.length) return sliceBuffers[i] ? `Slice ${i + 1}${sliceOnsetFlags[i] ? ' •' : ''}` : 'Empty';
    return PAD_LABELS[i];
  };

  return (
    <div className="mpx-pads" data-mode={padMode}>
      <div className="mpx-head">
        <div>
          <h3><Drum size={16} /> Maschine / MPC Pad Studio</h3>
          <p>Play 16 velocity pads, record steps into the shared project, chop audio to pads and launch patterns as scenes.</p>
        </div>
        <div className="mpx-mode-switch" role="group" aria-label="Pad play mode">
          <button type="button" className={padMode === 'pads' ? 'active' : ''} onClick={() => setPadMode('pads')}>Pad Mode</button>
          <button type="button" className={padMode === 'keyboard' ? 'active' : ''} onClick={() => setPadMode('keyboard')}><KeyboardMusic size={12} /> Keyboard</button>
          <button type="button" className={padMode === 'chord' ? 'active' : ''} onClick={() => setPadMode('chord')}>Chord</button>
        </div>
      </div>

      <div className="mpx-toolbar">
        <label className="mpx-field">
          <span>Track</span>
          <select value={targetTrack?.id || ''} onChange={(e) => { setTargetTrackId(e.target.value); setClipId(''); }}>
            {!eligibleTracks.length && <option value="">No MIDI/drum tracks</option>}
            {eligibleTracks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <button type="button" className="mp-btn" onClick={createDrumTrack}><Plus size={13} /> New Drum Track</button>
        <button type="button" className="mp-btn" onClick={applyBankToTrack} disabled={!targetTrack}><Drum size={13} /> Use Bank Kit on Track</button>
        {padMode === 'keyboard' && (
          <label className="mpx-field">
            <span>Start note</span>
            <select value={keyboardRoot} onChange={(e) => setKeyboardRoot(Number(e.target.value))}>
              <option value={36}>C2</option><option value={48}>C3</option><option value={60}>C4</option><option value={72}>C5</option>
            </select>
          </label>
        )}
        {padMode === 'chord' && <span className="mpx-hint">Diatonic chords in {NOTE_NAMES[((project.keyRoot % 12) + 12) % 12]} {MP_SCALES[project.scaleId]?.label || project.scaleId} · pads 1-7 low octave, 8-14 high octave</span>}
        <label className="mpx-field">
          <span>Velocity {Math.round(velocity * 100)}</span>
          <input type="range" min={0.1} max={1} step={0.05} value={velocity} onChange={(e) => setVelocity(Number(e.target.value))} />
        </label>
        <button type="button" className={`mp-btn ${noteRepeat ? 'mp-btn-on' : ''}`} onClick={() => setNoteRepeat((v) => !v)} title="Hold a pad or key to repeat it at the selected rate">
          <Repeat size={13} /> Note Repeat {noteRepeat ? 'On' : 'Off'}
        </button>
        <select value={repeatRate} onChange={(e) => setRepeatRate(e.target.value)} aria-label="Note repeat rate">
          {REPEAT_RATES.map((r) => <option key={r.label} value={r.label}>{r.label}</option>)}
        </select>
        <span className="mpx-hint">Keys: 1 2 3 4 / Q W E R / A S D F / Z X C V</span>
      </div>

      <div className="mpx-pads-layout">
        <section className="mpx-panel">
          <div className="mpx-panel-head">
            <h4>{padMode === 'pads' ? 'Pads' : padMode === 'keyboard' ? 'Chromatic Pads' : 'Chord Pads'}</h4>
            {padMode === 'pads' && (
              <div className="mpx-bank-row">
                {BANKS.map((b) => (
                  <button key={b.id} type="button" className={`mpx-bank ${padMode === 'pads' && padSource === 'kit' && bankId === b.id ? 'active' : ''}`} onClick={() => { setBankId(b.id); setPadSource('kit'); }} title={instrumentPresetById(b.presetId).description}>
                    {b.label}
                  </button>
                ))}
                {sliceBuffers.length > 0 && (
                  <button type="button" className={`mpx-bank ${padSource === 'slices' ? 'active' : ''}`} onClick={() => setPadSource('slices')}>
                    Slices ({sliceBuffers.length})
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="mpx-pad-grid">
            {PAD_PITCHES.map((pitch, i) => (
              <button
                key={i}
                type="button"
                className={`mpx-pad ${activePad === i ? 'is-hit' : ''} ${muted.has(i) ? 'is-muted' : ''} ${padMode === 'chord' && !chordPads[i] ? 'is-empty' : ''}`}
                onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); holdPad(i); }}
                onPointerUp={stopRepeat}
                onPointerLeave={stopRepeat}
                onPointerCancel={stopRepeat}
                onContextMenu={(e) => { e.preventDefault(); setMuted((prev) => { const next = new Set(prev); if (next.has(i)) next.delete(i); else next.add(i); return next; }); }}
                title={muted.has(i) ? 'Right-click to unmute this pad' : `${padLabel(i)} · right-click to mute`}
              >
                <span className="mpx-pad-num">{i + 1}</span>
                <span className="mpx-pad-name">{padLabel(i)}</span>
                {padMode === 'pads' && padSource === 'kit' && <span className="mpx-pad-sub">note {pitch}</span>}
                {muted.has(i) && <span className="mpx-pad-mute">M</span>}
              </button>
            ))}
          </div>
          <p className="mpx-hint">Right-click a pad to mute it. Hold a pad with Note Repeat on to repeat. In Slice mode the first 16 detected regions play directly; the step grid still sequences drum-kit MIDI.</p>
        </section>

        <aside className="mpx-panel mpx-side">
          <div className="mpx-panel-head"><h4>Pattern & Scenes</h4></div>
          <div className="mpx-toolbar mpx-toolbar-tight">
            <label className="mpx-field">
              <span>Active pattern</span>
              <select value={activeClip?.id || ''} onChange={(e) => setClipId(e.target.value)}>
                {!trackClips.length && <option value="">No patterns yet</option>}
                {trackClips.map((c) => <option key={c.id} value={c.id}>{c.name} (bar {Math.floor(c.startBeat / barLen) + 1})</option>)}
              </select>
            </label>
            <button type="button" className="mp-btn" onClick={() => { if (!ensureClip()) return; api.toast(activeClip ? `Editing "${activeClip.name}". Click steps to add notes, or create a new pattern.` : 'New pattern ready. Click steps to add notes.'); }}><Plus size={13} /> New Pattern</button>
            <button type="button" className="mp-btn" onClick={() => duplicatePattern(false)} disabled={!targetTrack}><Copy size={13} /> Duplicate</button>
            <button type="button" className="mp-btn" onClick={() => duplicatePattern(true)} disabled={!targetTrack}><Copy size={13} /> Add Variation</button>
            <button type="button" className="mp-btn" onClick={clearPattern} disabled={!activeClip}>Clear Notes</button>
          </div>
          <p className="mpx-hint">{activeClip ? `Editing "${activeClip.name}" · ${((activeClip.notes || []).length)} notes · starts beat ${activeClip.startBeat} · ${activeClip.lengthBeats} beats` : 'No pattern on this track yet. Click a step to create one.'}</p>
          <div className="mpx-scene-list">
            {trackClips.map((c, idx) => {
              const isCurrent = activeClip?.id === c.id;
              const isPlaying = api.playing && api.playheadBeat >= c.startBeat && api.playheadBeat < c.startBeat + c.lengthBeats;
              return (
                <div key={c.id} className={`mpx-scene ${isCurrent ? 'is-current' : ''} ${isPlaying ? 'is-playing' : ''}`}>
                  <button type="button" className="mpx-scene-pick" onClick={() => { setClipId(c.id); api.selectClip(c.id, targetTrack?.id || null); }}>
                    <strong>Scene {idx + 1} · {c.name}</strong>
                    <span>bar {Math.floor(c.startBeat / barLen) + 1} · {(c.notes || []).length} notes</span>
                  </button>
                  {isPlaying
                    ? <button type="button" className="mp-btn mp-btn-sm" onClick={api.stop}><Square size={12} /> Stop</button>
                    : <button type="button" className="mp-btn mp-btn-sm" onClick={() => { setClipId(c.id); api.selectClip(c.id, targetTrack?.id || null); api.play({ fromBeat: c.startBeat }); }}><Play size={12} /> Launch</button>}
                </div>
              );
            })}
            {!trackClips.length && <p className="mpx-empty">Patterns on the selected track appear here as launchable scenes.</p>}
          </div>
          <div className="mpx-groove">
            <label className="mpx-field">
              <span>Project swing {Math.round(project.swing * 100)}%</span>
              <input type="range" min={0} max={0.75} step={0.01} value={project.swing} onChange={(e) => api.updateProject((p) => ({ ...p, swing: Number(e.target.value) }), 'Swing')} />
            </label>
            <label className="mpx-field">
              <span>Project humanize {Math.round(project.humanize * 100)}%</span>
              <input type="range" min={0} max={1} step={0.01} value={project.humanize} onChange={(e) => api.updateProject((p) => ({ ...p, humanize: Number(e.target.value) }), 'Humanize')} />
            </label>
            <span className="mpx-hint">Swing and humanize are applied by the shared engine during arrangement playback.</span>
          </div>
        </aside>
      </div>

      <section className="mpx-panel">
        <div className="mpx-panel-head">
          <h4>Step Sequencer · 16 steps (1/16 notes) · {activeClip?.name || 'new pattern'}</h4>
          <span className="mpx-hint">Click a cell to toggle a note. Row labels use kit notes (pitch).</span>
        </div>
        <div className="mpx-step-wrap">
          <div className="mpx-step-grid">
            <div className="mpx-step-row mpx-step-header">
              <span className="mpx-step-label">Pad</span>
              {Array.from({ length: STEPS }, (_, s) => (
                <span key={s} className={`mpx-step-num ${s % 4 === 0 ? 'is-beat' : ''}`}>{s + 1}</span>
              ))}
            </div>
            {PAD_PITCHES.map((pitch, row) => (
              <div key={pitch} className={`mpx-step-row ${row === activePad ? 'is-row-active' : ''}`}>
                <span className="mpx-step-label" title={`${PAD_LABELS[row]} · note ${pitch}`}>{PAD_LABELS[row]}</span>
                {Array.from({ length: STEPS }, (_, s) => {
                  const note = noteAt(pitch, s);
                  return (
                    <button
                      key={s}
                      type="button"
                      className={`mpx-step ${note ? 'is-on' : ''} ${s % 4 === 0 ? 'is-beat' : ''}`}
                      style={note ? { opacity: 0.55 + Math.min(0.45, note.velocity * 0.45) } : undefined}
                      onClick={() => toggleStep(s, row)}
                      title={`${PAD_LABELS[row]} step ${s + 1}${note ? ` · velocity ${Math.round(note.velocity * 100)}` : ''}`}
                      aria-pressed={Boolean(note)}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mpx-panel">
        <div className="mpx-panel-head">
          <h4><Scissors size={14} /> Sample Slicer</h4>
          <span className="mpx-hint">Detect onsets in an audio clip, chop it into regions and play them on the 16 pads.</span>
        </div>
        <div className="mpx-toolbar">
          <label className="mpx-field">
            <span>Audio clip</span>
            <select value={sliceClip?.id || ''} onChange={(e) => setSliceClipId(e.target.value)}>
              {!audioClips.length && <option value="">No audio clips in project</option>}
              {audioClips.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <button type="button" className="mp-btn mp-btn-primary" onClick={() => void sliceSelectedClip()} disabled={!sliceClip || slicing}>
            <Scissors size={13} /> {slicing ? 'Slicing…' : 'Slice to 16 Pads'}
          </button>
          {sliceBuffers.length > 0 && (
            <>
              <button type="button" className={`mp-btn ${padSource === 'slices' ? 'mp-btn-on' : ''}`} onClick={() => setPadSource('slices')}>Slice Pads ({sliceBuffers.length})</button>
              <button type="button" className="mp-btn" onClick={() => { setSliceBuffers([]); setSliceOnsetFlags([]); setPadSource('kit'); }}>Clear Slices</button>
            </>
          )}
        </div>
        {sliceBuffers.length > 0 && (
          <p className="mpx-hint">Pads 1-{sliceBuffers.length} play slices from "{sliceClip?.name}". Marked regions had detected onsets. Switch to a kit bank or "Use Bank Kit on Track" to return to drum synthesis.</p>
        )}
      </section>
    </div>
  );
}
