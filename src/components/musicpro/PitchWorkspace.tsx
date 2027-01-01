// MODUS Music Studio Pro — Vocal & Pitch Studio (Melodyne-style).
// Real pitch detection and sample-level offline rendering: pitch shift,
// vibrato, formant colour, gain and timing nudge per detected note.

import { useEffect, useMemo, useState } from 'react';
import { AudioLines, Play, Square, Sparkles, Volume2 } from 'lucide-react';
import type { DawWorkspaceProps } from './shared';
import { MP_SCALES, NOTE_NAMES } from '../../lib/musicPro/types';
import { commitProcessedTake, loadClipAudio, makeAudioBuffer } from '../../lib/musicPro/audioEdit';
import {
  detectPitchNotes, renderPitchEdits, defaultPitchEdit, snapMidiToScale, midiNoteName,
  type PitchNoteEvent, type PitchNoteEdit,
} from '../../lib/musicPro/pitch';
import '../../styles/musicpro-advanced.css';

type LoadedAudio = {
  clipId: string;
  sampleRate: number;
  duration: number;
  /** Unedited source channels. All renders are computed from this source. */
  channels: Float32Array[];
};

const SCALE_IDS = Object.keys(MP_SCALES).filter((id) => id !== 'chromatic');

export default function PitchWorkspace({ api }: DawWorkspaceProps) {
  const { project } = api;
  const [clipId, setClipId] = useState('');
  const [loaded, setLoaded] = useState<LoadedAudio | null>(null);
  const [notes, setNotes] = useState<PitchNoteEvent[]>([]);
  const [edits, setEdits] = useState<Record<string, PitchNoteEdit>>({});
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [minHz, setMinHz] = useState(65);
  const [maxHz, setMaxHz] = useState(1100);
  const [sensitivity, setSensitivity] = useState(0.62);
  const [pxPerSec, setPxPerSec] = useState(90);
  const [busy, setBusy] = useState(false);
  const [resultChannels, setResultChannels] = useState<Float32Array[] | null>(null);
  const [resultInfo, setResultInfo] = useState('');

  const audioClips = useMemo(() => project.clips.filter((c) => c.kind === 'audio' && c.assetId), [project.clips]);
  const activeClip = useMemo(() => {
    return project.clips.find((c) => c.id === clipId && c.kind === 'audio')
      || (api.selectedClip?.kind === 'audio' ? api.selectedClip : null)
      || audioClips[0]
      || null;
  }, [api.selectedClip, audioClips, clipId, project.clips]);

  // If the selected clip changes, unload audio from the previous clip.
  useEffect(() => {
    if (loaded && activeClip && loaded.clipId !== activeClip.id) {
      setLoaded(null); setNotes([]); setEdits({}); setSelectedNoteId(null); setResultChannels(null); setResultInfo('');
    }
  }, [activeClip, loaded]);

  const selectedNote = useMemo(() => notes.find((n) => n.id === selectedNoteId) || null, [notes, selectedNoteId]);
  const selectedEdit = selectedNote ? (edits[selectedNote.id] || defaultPitchEdit()) : null;
  const editCount = Object.values(edits).filter((e) => {
    const d = defaultPitchEdit();
    return e.semitones !== d.semitones || e.cents !== d.cents || e.vibratoDepth !== d.vibratoDepth || e.formantSemitones !== d.formantSemitones || e.gainDb !== d.gainDb || e.timeNudgeMs !== d.timeNudgeMs;
  }).length;

  const analyze = async () => {
    if (!activeClip) { api.toast('Select an audio clip or record/import audio first.', 'info'); return; }
    setBusy(true);
    try {
      const data = await loadClipAudio(api, activeClip);
      if (!data) { api.toast('This clip has no audio sample to analyze.', 'error'); return; }
      const detected = detectPitchNotes(data.channels, data.sampleRate, {
        minHz: Math.max(30, Math.min(2000, minHz)), maxHz: Math.max(60, Math.min(4000, maxHz)), sensitivity,
      });
      setLoaded({
        clipId: activeClip.id, sampleRate: data.sampleRate, duration: data.buffer.duration,
        channels: data.channels.map((c) => new Float32Array(c)),
      });
      setNotes(detected);
      setEdits({});
      setSelectedNoteId(detected[0]?.id || null);
      setResultChannels(null);
      setResultInfo('');
      api.toast(
        detected.length ? `Detected ${detected.length} pitch note${detected.length === 1 ? '' : 's'} in "${activeClip.name}". Click a note on the timeline to edit it.`
          : 'No stable pitched notes found. Lower the minimum frequency or raise sensitivity and analyze again.',
        detected.length ? 'success' : 'info',
      );
    } catch (e: any) {
      api.toast(`Pitch analysis failed: ${String(e?.message || e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const clearResult = () => { setResultChannels(null); setResultInfo(''); };

  const updateEdit = (patch: Partial<PitchNoteEdit>) => {
    if (!selectedNote) return;
    setEdits((prev) => ({ ...prev, [selectedNote.id]: { ...(prev[selectedNote.id] || defaultPitchEdit()), ...patch } }));
    clearResult();
  };

  const resetSelected = () => {
    if (!selectedNote) return;
    setEdits((prev) => { const next = { ...prev }; delete next[selectedNote.id]; return next; });
    clearResult();
  };

  const resetAllEdits = () => {
    setEdits({}); clearResult();
    api.toast('All pitch edits reset. The source audio is unchanged.', 'info');
  };

  const snapSelected = () => {
    if (!selectedNote || !selectedEdit) return;
    const current = selectedNote.midi + selectedEdit.semitones + selectedEdit.cents / 100;
    const snapped = snapMidiToScale(current, project.keyRoot, project.scaleId);
    updateEdit({ semitones: snapped - selectedNote.midi, cents: 0 });
    api.toast(`Snapped note to ${midiNoteName(snapped)}.`, 'success');
  };

  const snapAll = () => {
    if (!notes.length) { api.toast('Analyze a clip first.', 'info'); return; }
    setEdits((prev) => {
      const next = { ...prev };
      for (const n of notes) {
        const target = snapMidiToScale(n.midi, project.keyRoot, project.scaleId);
        next[n.id] = { ...(prev[n.id] || defaultPitchEdit()), semitones: target - n.midi, cents: 0 };
      }
      return next;
    });
    clearResult();
    api.toast(`Snapped ${notes.length} notes to ${NOTE_NAMES[project.keyRoot % 12]} ${MP_SCALES[project.scaleId]?.label || project.scaleId}.`, 'success');
  };

  const tuneAll = () => {
    if (!notes.length) { api.toast('Analyze a clip first.', 'info'); return; }
    setEdits((prev) => {
      const next = { ...prev };
      for (const n of notes) {
        next[n.id] = { ...(prev[n.id] || defaultPitchEdit()), semitones: -n.cents / 100, cents: 0 };
      }
      return next;
    });
    clearResult();
    api.toast(`Tuned ${notes.length} notes to the nearest semitone.`, 'success');
  };

  const detectKeyAndScale = () => {
    if (!notes.length) { api.toast('Analyze a clip first.', 'info'); return; }
    const weights = new Array(12).fill(0);
    let total = 0;
    for (const n of notes) {
      const w = Math.max(0.05, n.endSec - n.startSec);
      const pc = ((Math.round(n.midi) % 12) + 12) % 12;
      weights[pc] += w; total += w;
    }
    let best = { root: 0, scaleId: 'major', score: -1 };
    for (const scaleId of SCALE_IDS) {
      const steps = MP_SCALES[scaleId].steps;
      for (let root = 0; root < 12; root++) {
        let score = 0;
        for (let pc = 0; pc < 12; pc++) {
          if (steps.includes(((pc - root) % 12 + 12) % 12)) score += weights[pc];
        }
        score /= Math.max(0.001, total);
        if (weights[root] > 0) score += 0.08;
        if (score > best.score) best = { root, scaleId, score };
      }
    }
    api.updateProject((p) => ({ ...p, keyRoot: best.root, scaleId: best.scaleId }), 'Detected key and scale');
    api.toast(`Detected ${NOTE_NAMES[best.root]} ${MP_SCALES[best.scaleId].label} (${Math.round(Math.min(1, best.score) * 100)}% pitch-class fit) and saved it to the project.`, 'success');
  };

  const renderResult = (announce = false) => {
    if (!loaded) return null;
    if (!editCount) {
      if (announce) api.toast('No note changes to render. Edit a note first.', 'info');
      return null;
    }
    try {
      const res = renderPitchEdits(loaded.channels, loaded.sampleRate, notes, edits);
      if (!res.processedNotes) {
        if (announce) api.toast(res.message, 'info');
        return null;
      }
      setResultChannels(res.channels);
      setResultInfo(res.message);
      if (announce) api.toast(res.message, 'success');
      return res;
    } catch (e: any) {
      api.toast(`Pitch render failed: ${String(e?.message || e)}`, 'error');
      return null;
    }
  };

  const previewOriginal = () => {
    if (!loaded) return;
    api.engine.previewBuffer(makeAudioBuffer(loaded.channels, loaded.sampleRate));
  };

  const previewResult = () => {
    const res = renderResult(true);
    if (res) api.engine.previewBuffer(makeAudioBuffer(res.channels, loaded!.sampleRate));
  };

  const previewNoteAudio = () => {
    if (!loaded || !selectedNote) return;
    const a = Math.max(0, Math.floor(selectedNote.startSec * loaded.sampleRate));
    const b = Math.min(loaded.channels[0]?.length || 0, Math.ceil(selectedNote.endSec * loaded.sampleRate));
    if (b - a < 32) return;
    const buf = makeAudioBuffer(loaded.channels.map((c) => c.slice(a, b)), loaded.sampleRate);
    api.engine.previewBuffer(buf);
  };

  const stopPreview = () => api.engine.stopPreview();

  const commitResult = async () => {
    if (!loaded) return;
    const clip = project.clips.find((c) => c.id === loaded.clipId) || activeClip;
    if (!clip) { api.toast('The source clip no longer exists.', 'error'); return; }
    const res = renderResult(true);
    if (!res) return;
    setBusy(true);
    try {
      const committed = await commitProcessedTake(api, clip, res.channels, loaded.sampleRate, {
        source: 'music-pro-pitch',
        name: `Pitch Edit ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`,
        successNote: `Pitch edits committed to "${clip.name}" as a new WAV take. Analyze the clip again to tune the processed take.`,
      });
      if (committed) {
        setLoaded(null); setNotes([]); setEdits({}); setSelectedNoteId(null); setResultChannels(null); setResultInfo('');
      }
    } finally {
      setBusy(false);
    }
  };

  // ------- Timeline geometry -------
  const timeline = useMemo(() => {
    if (!loaded) return null;
    if (!notes.length) return { minMidi: 48, maxMidi: 72, rowH: 18, height: 25 * 18, width: 640 };
    let min = Infinity, max = -Infinity;
    for (const n of notes) { min = Math.min(min, n.midi); max = Math.max(max, n.midi); }
    const minMidi = Math.floor(min) - 3;
    const maxMidi = Math.ceil(max) + 3;
    const rowH = 18;
    const height = Math.max(12, maxMidi - minMidi + 1) * rowH;
    const width = Math.max(640, Math.ceil(loaded.duration * pxPerSec));
    return { minMidi, maxMidi, rowH, height, width };
  }, [loaded, notes, pxPerSec]);

  const gridLines = useMemo(() => {
    if (!loaded || !timeline) return [] as { midi: number; top: number }[];
    const lines: { midi: number; top: number }[] = [];
    for (let m = timeline.maxMidi; m >= timeline.minMidi; m--) {
      if (((m % 12) + 12) % 12 === 0) lines.push({ midi: m, top: (timeline.maxMidi - m) * timeline.rowH });
    }
    return lines;
  }, [loaded, timeline]);

  const targetMidi = selectedNote && selectedEdit ? selectedNote.midi + selectedEdit.semitones + selectedEdit.cents / 100 : null;
  const targetCents = targetMidi !== null ? Math.round((targetMidi - Math.round(targetMidi)) * 100) : 0;

  return (
    <div className="mpx-pitch">
      <div className="mpx-head">
        <div>
          <h3><AudioLines size={16} /> Vocal & Pitch Studio</h3>
          <p>Detect notes in an audio clip, then edit pitch, vibrato, formant colour and timing per note. Renders and WAV takes use real offline DSP.</p>
        </div>
        <div className="mpx-mode-switch">
          <button type="button" className={api.playing ? '' : 'active'} onClick={stopPreview}><Square size={12} /> Stop Preview</button>
        </div>
      </div>

      <div className="mpx-toolbar">
        <label className="mpx-field">
          <span>Audio clip</span>
          <select value={activeClip?.id || ''} onChange={(e) => { setClipId(e.target.value); clearResult(); }}>
            {!audioClips.length && <option value="">No audio clips in project</option>}
            {audioClips.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="mpx-field mpx-field-sm">
          <span>Min Hz</span>
          <input type="number" min={30} max={1000} step={5} value={minHz} onChange={(e) => setMinHz(Math.max(30, Math.min(1000, Number(e.target.value) || 65)))} />
        </label>
        <label className="mpx-field mpx-field-sm">
          <span>Max Hz</span>
          <input type="number" min={100} max={4000} step={10} value={maxHz} onChange={(e) => setMaxHz(Math.max(100, Math.min(4000, Number(e.target.value) || 1100)))} />
        </label>
        <label className="mpx-field mpx-field-sm">
          <span>Sensitivity {sensitivity.toFixed(2)}</span>
          <input type="range" min={0.3} max={0.9} step={0.01} value={sensitivity} onChange={(e) => setSensitivity(Number(e.target.value))} />
        </label>
        <button type="button" className="mp-btn mp-btn-primary" onClick={() => void analyze()} disabled={!activeClip || busy}>
          <Sparkles size={13} /> {busy ? 'Analyzing…' : loaded ? 'Analyze Again' : 'Analyze Clip'}
        </button>
        <button type="button" className="mp-btn" onClick={detectKeyAndScale} disabled={!notes.length}>Detect Key & Scale</button>
        <label className="mpx-field mpx-field-sm">
          <span>Project key</span>
          <select value={project.keyRoot} onChange={(e) => api.updateProject((p) => ({ ...p, keyRoot: Number(e.target.value) }), 'Key')}>
            {NOTE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}
          </select>
        </label>
        <label className="mpx-field mpx-field-sm">
          <span>Scale</span>
          <select value={project.scaleId} onChange={(e) => api.updateProject((p) => ({ ...p, scaleId: e.target.value }), 'Scale')}>
            {Object.entries(MP_SCALES).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}
          </select>
        </label>
        <button type="button" className="mp-btn" onClick={snapAll} disabled={!notes.length}>Snap All to Scale</button>
        <button type="button" className="mp-btn" onClick={tuneAll} disabled={!notes.length}>Tune All to Semitone</button>
      </div>

      {!loaded && (
        <div className="mpx-empty-panel">
          <strong>Select an audio clip and click Analyze Clip.</strong>
          <p>Detection uses normalized autocorrelation and works best on solo vocals or monophonic instruments. Polyphonic chords are reported as one dominant pitch per frame; polyphonic note editing is not implemented.</p>
        </div>
      )}

      {loaded && timeline && (
        <>
          <section className="mpx-panel">
            <div className="mpx-panel-head">
              <h4>Pitch Timeline · {activeClip?.name} · {notes.length} notes</h4>
              <div className="mpx-bank-row">
                <label className="mpx-field mpx-field-sm">
                  <span>Zoom {pxPerSec}px/s</span>
                  <input type="range" min={40} max={220} step={10} value={pxPerSec} onChange={(e) => setPxPerSec(Number(e.target.value))} />
                </label>
                <span className="mpx-hint">{loaded.duration.toFixed(2)} s · {loaded.sampleRate} Hz · {loaded.channels.length} ch</span>
              </div>
            </div>
            <div className="mpx-pitch-scroll">
              <div className="mpx-pitch-inner" style={{ width: timeline.width, height: timeline.height + 24 }}>
                <div className="mpx-pitch-ruler" style={{ width: timeline.width }}>
                  {Array.from({ length: Math.ceil(loaded.duration) + 1 }, (_, s) => (
                    <span key={s} className="mpx-pitch-tick" style={{ left: s * pxPerSec }}>{s}s</span>
                  ))}
                </div>
                <div className="mpx-pitch-rows" style={{ top: 24, width: timeline.width, height: timeline.height }}>
                  {gridLines.map((g) => (
                    <div key={g.midi} className="mpx-pitch-octave" style={{ top: g.top }}>
                      <span>{midiNoteName(g.midi)}</span>
                    </div>
                  ))}
                  {notes.map((n) => {
                    const e = edits[n.id];
                    const shift = e ? e.semitones + e.cents / 100 : 0;
                    const label = `${midiNoteName(n.midi)}${n.cents >= 0 ? '+' : ''}${n.cents}¢`;
                    const edited = Math.abs(shift) > 0.001 || (e && (e.vibratoDepth > 0 || e.formantSemitones !== 0 || e.gainDb !== 0 || e.timeNudgeMs !== 0));
                    const top = (timeline.maxMidi - n.midi) * timeline.rowH;
                    const left = n.startSec * pxPerSec;
                    const width = Math.max(12, (n.endSec - n.startSec) * pxPerSec);
                    return (
                      <button
                        key={n.id}
                        type="button"
                        className={`mpx-pitch-note ${n.id === selectedNoteId ? 'is-selected' : ''} ${edited ? 'is-edited' : ''}`}
                        style={{ top, left, width, height: timeline.rowH - 3 }}
                        onClick={() => { setSelectedNoteId(n.id); clearResult(); }}
                        title={`${label} · ${n.hz.toFixed(1)} Hz · ${(n.endSec - n.startSec).toFixed(2)} s · confidence ${Math.round(n.confidence * 100)}%${e ? ` · edit ${shift >= 0 ? '+' : ''}${shift.toFixed(2)} st` : ''}`}
                      >
                        <span>{label}{Math.abs(shift) > 0.001 ? ` → ${midiNoteName(n.midi + shift)}` : ''}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <p className="mpx-hint">Blobs show detected notes. Orange blobs have edits. Click a blob to edit; the timeline maps time horizontally and MIDI pitch vertically.</p>
          </section>

          <div className="mpx-pitch-layout">
            <section className="mpx-panel">
              <div className="mpx-panel-head">
                <h4>Preview & Render</h4>
                <span className="mpx-hint">{editCount} edited note{editCount === 1 ? '' : 's'}</span>
              </div>
              <div className="mpx-toolbar mpx-toolbar-tight">
                <button type="button" className="mp-btn" onClick={previewOriginal}><Play size={13} /> Play Original</button>
                <button type="button" className="mp-btn" onClick={previewResult} disabled={!editCount || busy}><Play size={13} /> Preview Result</button>
                <button type="button" className="mp-btn" onClick={stopPreview}><Square size={13} /> Stop</button>
                <button type="button" className="mp-btn mp-btn-primary" onClick={() => void commitResult()} disabled={!editCount || busy}>
                  <Volume2 size={13} /> {busy ? 'Saving…' : 'Commit as New WAV Take'}
                </button>
                <button type="button" className="mp-btn" onClick={resetAllEdits} disabled={!editCount}>Reset All Edits</button>
              </div>
              {resultInfo && <p className="mpx-result">{resultInfo}</p>}
              <p className="mpx-hint">Commit renders the edited notes offline, uploads a WAV to the library, adds it as a take and makes it the active clip audio. The original take stays in the take list. Undo restores the clip state only; the new WAV asset remains in the library.</p>
              <div className="mpx-pitch-scale-summary">
                <strong>Scale-aware tools</strong>
                <span>{NOTE_NAMES[project.keyRoot % 12]} {MP_SCALES[project.scaleId]?.label || project.scaleId}. Snap uses the nearest note in the current project key and scale. Tune All shifts each note to its nearest equal-tempered semitone.</span>
              </div>
            </section>

            <aside className="mpx-panel">
              <div className="mpx-panel-head">
                <h4>Note Inspector</h4>
                {selectedNote && <button type="button" className="mp-btn mp-btn-sm" onClick={previewNoteAudio}><Play size={12} /> Audition Note</button>}
              </div>
              {!selectedNote && <p className="mpx-empty">Select a note blob on the pitch timeline.</p>}
              {selectedNote && selectedEdit && (
                <div className="mpx-pitch-inspector">
                  <div className="mpx-note-facts">
                    <span><b>{midiNoteName(selectedNote.midi)}</b> detected {selectedNote.cents >= 0 ? '+' : ''}{selectedNote.cents}¢</span>
                    <span>{selectedNote.hz.toFixed(2)} Hz · {selectedNote.startSec.toFixed(2)}–{selectedNote.endSec.toFixed(2)} s</span>
                    <span>Confidence {Math.round(selectedNote.confidence * 100)}% · level {(selectedNote.level * 100).toFixed(1)}%</span>
                    {targetMidi !== null && <span className="mpx-target">Target: <b>{midiNoteName(targetMidi)}</b> {targetCents >= 0 ? '+' : ''}{targetCents}¢</span>}
                  </div>

                  <div className="mpx-pitch-quick">
                    <button type="button" className="mp-btn mp-btn-sm" onClick={() => updateEdit({ semitones: selectedEdit.semitones - 1 })}>−1 st</button>
                    <button type="button" className="mp-btn mp-btn-sm" onClick={() => updateEdit({ semitones: selectedEdit.semitones - 0.5 })}>−0.5</button>
                    <button type="button" className="mp-btn mp-btn-sm" onClick={() => updateEdit({ semitones: 0, cents: 0 })}>0</button>
                    <button type="button" className="mp-btn mp-btn-sm" onClick={() => updateEdit({ semitones: selectedEdit.semitones + 0.5 })}>+0.5</button>
                    <button type="button" className="mp-btn mp-btn-sm" onClick={() => updateEdit({ semitones: selectedEdit.semitones + 1 })}>+1 st</button>
                    <button type="button" className="mp-btn mp-btn-sm" onClick={snapSelected}>Snap to Scale</button>
                    <button type="button" className="mp-btn mp-btn-sm" onClick={resetSelected}>Reset Note</button>
                  </div>

                  <label className="mpx-slider">
                    <span>Pitch offset <b>{selectedEdit.semitones.toFixed(2)} st</b></span>
                    <div className="mpx-slider-row">
                      <input type="range" min={-12} max={12} step={0.05} value={selectedEdit.semitones} onChange={(e) => updateEdit({ semitones: Number(e.target.value) })} />
                      <input type="number" min={-24} max={24} step={0.1} value={Number(selectedEdit.semitones.toFixed(2))} onChange={(e) => updateEdit({ semitones: Math.max(-24, Math.min(24, Number(e.target.value) || 0)) })} aria-label="Pitch offset semitones" />
                    </div>
                  </label>
                  <label className="mpx-slider">
                    <span>Fine cents <b>{selectedEdit.cents.toFixed(0)}¢</b></span>
                    <input type="range" min={-100} max={100} step={1} value={selectedEdit.cents} onChange={(e) => updateEdit({ cents: Number(e.target.value) })} />
                  </label>
                  <label className="mpx-slider">
                    <span>Vibrato depth <b>{selectedEdit.vibratoDepth.toFixed(2)} st</b></span>
                    <input type="range" min={0} max={1.5} step={0.05} value={selectedEdit.vibratoDepth} onChange={(e) => updateEdit({ vibratoDepth: Number(e.target.value) })} />
                  </label>
                  <label className="mpx-slider">
                    <span>Vibrato rate <b>{selectedEdit.vibratoRate.toFixed(1)} Hz</b></span>
                    <input type="range" min={3.5} max={8.5} step={0.1} value={selectedEdit.vibratoRate} onChange={(e) => updateEdit({ vibratoRate: Number(e.target.value) })} />
                  </label>
                  <label className="mpx-slider">
                    <span>Formant colour <b>{selectedEdit.formantSemitones >= 0 ? '+' : ''}{selectedEdit.formantSemitones.toFixed(1)} st</b></span>
                    <input type="range" min={-4} max={4} step={0.1} value={selectedEdit.formantSemitones} onChange={(e) => updateEdit({ formantSemitones: Number(e.target.value) })} />
                  </label>
                  <label className="mpx-slider">
                    <span>Note gain <b>{selectedEdit.gainDb >= 0 ? '+' : ''}{selectedEdit.gainDb.toFixed(1)} dB</b></span>
                    <input type="range" min={-12} max={12} step={0.5} value={selectedEdit.gainDb} onChange={(e) => updateEdit({ gainDb: Number(e.target.value) })} />
                  </label>
                  <label className="mpx-slider">
                    <span>Time nudge <b>{selectedEdit.timeNudgeMs >= 0 ? '+' : ''}{selectedEdit.timeNudgeMs.toFixed(0)} ms</b></span>
                    <input type="range" min={-150} max={150} step={5} value={selectedEdit.timeNudgeMs} onChange={(e) => updateEdit({ timeNudgeMs: Number(e.target.value) })} />
                  </label>
                  <p className="mpx-hint">Formant colour is a three-band peaking EQ (700 Hz / 1.22 kHz / 2.6 kHz) scaled by the formant value; it is spectral colouring, not full vocal-tract resynthesis. Time nudge moves the note with edge fades and can overlap neighbouring notes.</p>
                </div>
              )}
            </aside>
          </div>
        </>
      )}

      {loaded && !notes.length && (
        <div className="mpx-empty-panel">
          <strong>No pitched notes were detected in this clip.</strong>
          <p>Try a lower Min Hz, a higher sensitivity, or a solo/monophonic section. The clip stays loaded for re-analysis.</p>
        </div>
      )}
    </div>
  );
}
