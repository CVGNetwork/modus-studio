// MODUS Music Studio Pro — GarageBand-style workspace.
// Simple tracks, Smart Instruments that write real MIDI, built-in MIDI loop
// templates and a software instrument browser, all on the shared project.

import { useMemo, useState } from 'react';
import { Play, Square, Circle, Plus, Music, KeyboardMusic, Mic, Drum, Volume2, Search, Repeat, ChevronRight } from 'lucide-react';
import type { DawWorkspaceProps } from './shared';
import type { MPNote, MPTrack } from '../../lib/musicPro/types';
import { mpUid, beatsPerBar, projectEndBeat, NOTE_NAMES, MP_SCALES, MP_COLORS } from '../../lib/musicPro/types';
import { INSTRUMENT_PRESETS, instrumentPresetById, type InstrumentPreset } from '../../lib/musicPro/instruments';
import '../../styles/musicpro-workspaces-e.css';

type NoteSeed = { pitch: number; start: number; length: number; velocity?: number };

const CHORDS: { id: string; label: string; intervals: number[] }[] = [
  { id: 'maj', label: 'Major', intervals: [0, 4, 7] },
  { id: 'min', label: 'Minor', intervals: [0, 3, 7] },
  { id: 'sus2', label: 'Sus2', intervals: [0, 2, 7] },
  { id: 'sus4', label: 'Sus4', intervals: [0, 5, 7] },
  { id: '7', label: '7th', intervals: [0, 4, 7, 10] },
  { id: 'm7', label: 'Minor 7th', intervals: [0, 3, 7, 10] },
  { id: 'maj7', label: 'Major 7th', intervals: [0, 4, 7, 11] },
  { id: 'dim', label: 'Dim', intervals: [0, 3, 6] },
  { id: 'add9', label: 'Add9', intervals: [0, 2, 4, 7] },
  { id: '6', label: '6th', intervals: [0, 4, 7, 9] },
  { id: 'm9', label: 'm9', intervals: [0, 3, 7, 10, 14] },
  { id: 'maj9', label: 'Maj9', intervals: [0, 4, 7, 11, 14] },
];

const ROOT_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

type LoopTemplate = {
  id: string; name: string; desc: string; presetId: string; kind: 'midi' | 'drum'; lengthBeats: number;
  build: (keyRoot: number) => NoteSeed[];
};

const LOOP_TEMPLATES: LoopTemplate[] = [
  {
    id: 'four-floor', name: 'Four on the Floor', desc: '4-beat house drums: kick on every beat, clap on 2 & 4, off-beat hats', presetId: 'drum.machine', kind: 'drum', lengthBeats: 4,
    build: () => {
      const n: NoteSeed[] = [];
      for (let b = 0; b < 4; b++) { n.push({ pitch: 36, start: b, length: 0.25, velocity: 0.95 }); n.push({ pitch: 42, start: b + 0.5, length: 0.15, velocity: 0.55 }); }
      n.push({ pitch: 38, start: 1, length: 0.25, velocity: 0.85 }, { pitch: 38, start: 3, length: 0.25, velocity: 0.85 });
      return n;
    },
  },
  {
    id: 'boom-bap', name: 'Boom Bap Groove', desc: '4-beat swung-feel drums with kick syncopation, snare on 2 & 4 and eighth hats', presetId: 'drum.lofi_kit', kind: 'drum', lengthBeats: 4,
    build: () => [
      { pitch: 36, start: 0, length: 0.25, velocity: 0.95 }, { pitch: 36, start: 0.75, length: 0.25, velocity: 0.8 }, { pitch: 36, start: 2.5, length: 0.25, velocity: 0.9 },
      { pitch: 38, start: 1, length: 0.25, velocity: 0.88 }, { pitch: 38, start: 3, length: 0.25, velocity: 0.88 },
      { pitch: 42, start: 0, length: 0.15, velocity: 0.5 }, { pitch: 42, start: 0.5, length: 0.15, velocity: 0.42 }, { pitch: 42, start: 1, length: 0.15, velocity: 0.5 }, { pitch: 42, start: 1.5, length: 0.15, velocity: 0.42 },
      { pitch: 42, start: 2, length: 0.15, velocity: 0.5 }, { pitch: 42, start: 2.5, length: 0.15, velocity: 0.42 }, { pitch: 42, start: 3, length: 0.15, velocity: 0.5 }, { pitch: 42, start: 3.5, length: 0.15, velocity: 0.46 },
    ],
  },
  {
    id: 'pop-chords', name: 'Pop Piano Chords', desc: '8-beat I–V–vi–IV progression in the project key on FM electric piano', presetId: 'fm.electric_piano', kind: 'midi', lengthBeats: 8,
    build: (keyRoot) => {
      const base = 48 + (keyRoot % 12);
      const progression: { root: number; type: 'maj' | 'min' }[] = [{ root: 0, type: 'maj' }, { root: 7, type: 'maj' }, { root: 9, type: 'min' }, { root: 5, type: 'maj' }];
      const out: NoteSeed[] = [];
      progression.forEach((c, i) => {
        const notes = c.type === 'maj' ? [0, 4, 7] : [0, 3, 7];
        for (const iv of notes) out.push({ pitch: base + c.root + iv, start: i * 2, length: 1.8, velocity: 0.68 });
      });
      return out;
    },
  },
  {
    id: 'synth-bass', name: 'Synth Bass Groove', desc: '8-beat 808-style bass pattern in the project key with octave jumps', presetId: 'analog.sub808', kind: 'midi', lengthBeats: 8,
    build: (keyRoot) => {
      const root = 36 + (keyRoot % 12);
      const steps: [number, number][] = [[0, 0.55], [0.75, 0.35], [1.5, 0.45], [2, 0.5], [2.5, 0.4], [3.25, 0.55], [4, 0.55], [4.75, 0.35], [5.5, 0.45], [6, 0.5], [6.5, 0.4], [7.25, 0.55]];
      return steps.map(([start, length], i) => ({ pitch: root + (i === 4 || i === 10 ? 12 : 0), start, length, velocity: i === 0 || i === 6 ? 0.92 : 0.78 }));
    },
  },
];

function makeInstrument(preset: InstrumentPreset) {
  return { engine: preset.engine, presetId: preset.id, name: preset.name, params: {} };
}

function presetById(id: string): InstrumentPreset {
  return instrumentPresetById(id) || INSTRUMENT_PRESETS[0];
}

function TrackIcon({ track }: { track: MPTrack }) {
  if (track.kind === 'drum') return <Drum size={13} />;
  if (track.kind === 'audio') return <Mic size={13} />;
  if (track.kind === 'bus') return <Volume2 size={13} />;
  return <KeyboardMusic size={13} />;
}

export function GarageBandWorkspace({ api }: DawWorkspaceProps) {
  const project = api.project;
  const arrangement = useMemo(() => project.clips.filter((c) => c.sessionSlot === null || c.sessionSlot === undefined), [project.clips]);
  const tracks = useMemo(() => project.tracks.filter((t) => t.kind !== 'bus'), [project.tracks]);
  const selectedTrack = api.selectedTrack && api.selectedTrack.kind !== 'bus' ? api.selectedTrack : null;
  const [smartMode, setSmartMode] = useState<'piano' | 'bass' | 'strings'>('piano');
  const [rootPc, setRootPc] = useState(() => ((project.keyRoot % 12) + 12) % 12);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');

  const bar = beatsPerBar(project);
  const totalBeats = Math.max(16, Math.ceil(Math.max(projectEndBeat(project), 8) / bar) * bar);
  const bars = Math.ceil(totalBeats / bar);
  const snap = project.snap > 0 ? project.snap : 0.25;
  const keyLabel = `${NOTE_NAMES[project.keyRoot]} ${MP_SCALES[project.scaleId]?.label || project.scaleId}`;

  const categories = useMemo(() => ['All', ...Array.from(new Set(INSTRUMENT_PRESETS.map((p) => p.category)))], []);
  const browserPresets = useMemo(() => INSTRUMENT_PRESETS.filter((p) => (category === 'All' || p.category === category) && (!search.trim() || `${p.name} ${p.category} ${p.engine} ${p.tags.join(' ')}`.toLowerCase().includes(search.trim().toLowerCase()))), [category, search]);

  /** Append real MIDI notes to the selected track's MIDI region (creating or extending one as needed). */
  const writeNotes = (seeds: NoteSeed[], label: string): boolean => {
    const track = api.selectedTrack;
    if (!track || !track.instrument || (track.kind !== 'midi' && track.kind !== 'drum')) {
      api.toast('Select a software instrument track first.', 'info');
      return false;
    }
    if (track.kind === 'drum') {
      api.toast('Smart Instruments write melodic notes. Select a MIDI instrument track.', 'info');
      return false;
    }
    const currentProject = api.project;
    const selected = api.selectedClip;
    let clip = selected && selected.kind === 'midi' && selected.trackId === track.id && (selected.sessionSlot === null || selected.sessionSlot === undefined)
      ? selected : null;
    if (!clip) clip = currentProject.clips.find((c) => c.trackId === track.id && c.kind === 'midi' && (c.sessionSlot === null || c.sessionSlot === undefined)) || null;
    const playhead = Math.max(0, api.playheadBeat >= 0 ? api.playheadBeat : 0);
    if (!clip) {
      const start = Math.floor(playhead / bar) * bar;
      clip = api.addClip({ trackId: track.id, kind: 'midi', name: `${track.name} Region`, startBeat: start, lengthBeats: bar * 2, notes: [] });
    }
    const latest = api.project.clips.find((c) => c.id === clip!.id) || clip;
    let rel = Math.max(0, playhead - latest.startBeat);
    rel = Math.round(rel / snap) * snap;
    const maxLen = Math.max(...seeds.map((s) => s.start + s.length), 0.25);
    const newLen = rel + maxLen > latest.lengthBeats ? Math.ceil((rel + maxLen) / bar) * bar : latest.lengthBeats;
    const added: MPNote[] = seeds.map((s) => ({
      id: mpUid('n'), pitch: Math.max(0, Math.min(127, Math.round(s.pitch))), start: rel + s.start, length: Math.max(0.05, s.length), velocity: s.velocity ?? 0.8,
    }));
    if (newLen !== latest.lengthBeats) api.updateClip(latest.id, { lengthBeats: newLen });
    api.replaceClipNotes(latest.id, [...(latest.notes || []), ...added]);
    api.selectClip(latest.id, track.id);
    api.toast(`${label} written to "${latest.name}" at beat ${(latest.startBeat + rel).toFixed(2)}.`, 'success');
    return true;
  };

  const previewNotes = (trackId: string, pitches: number[]) => {
    pitches.forEach((pitch, i) => { window.setTimeout(() => api.previewNote(trackId, pitch, 0.85), i * 110); });
  };

  const addPresetTrack = (preset: InstrumentPreset) => {
    const kind: MPTrack['kind'] = preset.engine === 'drum' ? 'drum' : (preset.category === 'Sampler' ? 'midi' : 'midi');
    const t = api.addTrack({
      name: preset.engine === 'drum' ? `${preset.name} Drummer` : preset.name,
      kind,
      instrument: makeInstrument(preset),
      color: MP_COLORS[project.tracks.length % MP_COLORS.length],
      volumeDb: -8,
      pan: 0,
      sends: { reverb: preset.category === 'Pad' || preset.category === 'Ambient' ? 0.25 : 0.08, delay: 0 },
    });
    api.selectTrack(t.id);
    api.toast(`Added track "${t.name}".`, 'success');
  };

  const addEmptyRegion = () => {
    const track = api.selectedTrack;
    if (!track || (track.kind !== 'midi' && track.kind !== 'drum')) { api.toast('Select a MIDI or drum track to add a region.', 'info'); return; }
    const own = arrangement.filter((c) => c.trackId === track.id && c.kind === 'midi');
    const at = own.length ? Math.max(...own.map((c) => c.startBeat + c.lengthBeats)) : 0;
    const c = api.addClip({ trackId: track.id, kind: 'midi', name: `${track.name} Region ${own.length + 1}`, startBeat: at, lengthBeats: bar * 2, notes: [] });
    api.selectClip(c.id, track.id);
    api.toast(`Added empty MIDI region at beat ${at}.`, 'success');
  };

  const addLoop = (tpl: LoopTemplate) => {
    const preset = presetById(tpl.presetId);
    const track = api.addTrack({
      name: `Loop – ${tpl.name}`, kind: tpl.kind, instrument: makeInstrument(preset),
      color: MP_COLORS[project.tracks.length % MP_COLORS.length], volumeDb: -7, pan: 0, sends: { reverb: 0.08, delay: 0 },
    });
    const notes: MPNote[] = tpl.build(project.keyRoot).map((s) => ({ id: mpUid('n'), pitch: s.pitch, start: s.start, length: s.length, velocity: s.velocity ?? 0.8 }));
    const clip = api.addClip({ trackId: track.id, kind: 'midi', name: tpl.name, startBeat: 0, lengthBeats: tpl.lengthBeats, notes });
    api.selectTrack(track.id);
    api.selectClip(clip.id, track.id);
    api.toast(`Created "${tpl.name}" on new track "${track.name}" (${notes.length} notes, ${tpl.lengthBeats} beats at ${project.bpm} BPM).`, 'success');
  };

  const smartWrite = (intervals: number[], label: string) => {
    const track = api.selectedTrack;
    if (!track || !track.instrument) { api.toast('Select a software instrument track first.', 'info'); return; }
    if (track.kind === 'drum') { api.toast('Smart Instruments write melodic notes. Select a MIDI instrument track.', 'info'); return; }
    let base = 60, length = 1.5;
    if (smartMode === 'strings') { base = 48; length = 4; }
    if (smartMode === 'bass') { base = 36; length = 1; }
    const pitches = intervals.map((iv) => base + rootPc + iv);
    if (writeNotes(pitches.map((pitch) => ({ pitch, start: 0, length, velocity: 0.8 })), label)) previewNotes(track.id, pitches.slice(0, 4));
  };

  const activeSmartNotes = useMemo(() => {
    if (smartMode === 'bass') return [36 + rootPc];
    const base = smartMode === 'strings' ? 48 : 60;
    return [base + rootPc];
  }, [rootPc, smartMode]);

  return (
    <div className="mpwe">
      <div className="mpwe-top">
        <div className="mpwe-brand"><Music size={14} /> GarageBand-style <span>Simple tracks · Smart Instruments · built-in MIDI loops</span></div>
        <div className="mpwe-transport">
          <button type="button" className="mpwe-play" onClick={() => { if (api.engine.isPlaying()) api.stop(); else api.play({ fromBeat: Math.max(0, api.playheadBeat), mode: 'arrangement' }); }}>{api.playing ? <><Square size={13} /> Stop</> : <><Play size={14} /> Play</>}</button>
          <button type="button" className={api.recording ? 'mpwe-rec on' : 'mpwe-rec'} onClick={() => api.record()}><Circle size={12} fill={api.recording ? 'currentColor' : 'none'} /> {api.recording ? 'Stop recording' : 'Record'}</button>
          <button type="button" className={project.loopEnabled ? 'mpwe-chip on' : 'mpwe-chip'} onClick={() => api.updateProject((p) => ({ ...p, loopEnabled: !p.loopEnabled }))}><Repeat size={12} /> Loop {project.loopEnabled ? 'on' : 'off'}</button>
          <label className="mpwe-bpm">Tempo <input type="number" min={30} max={300} value={Math.round(project.bpm)} onChange={(e) => api.updateProject((p) => ({ ...p, bpm: Math.max(30, Math.min(300, Number(e.target.value) || p.bpm)) }))} /> BPM</label>
          <span className="mpwe-key">{keyLabel}</span>
        </div>
      </div>

      <div className="mpwe-toolbar">
        <button type="button" className="mpwe-btn" onClick={() => addPresetTrack(presetById('analog.saw_lead'))}><KeyboardMusic size={12} /> + Software Instrument</button>
        <button type="button" className="mpwe-btn" onClick={() => { const t = api.addTrack({ name: `Audio ${project.tracks.length + 1}`, kind: 'audio', instrument: null, color: '#35c9d6' }); api.selectTrack(t.id); api.toast(`Added audio track "${t.name}" — record with the Record button.`, 'success'); }}><Mic size={12} /> + Audio / Microphone</button>
        <button type="button" className="mpwe-btn" onClick={() => addPresetTrack(presetById('drum.acoustic_kit'))}><Drum size={12} /> + Drummer</button>
        <button type="button" className="mpwe-btn" onClick={addEmptyRegion}><Plus size={12} /> Empty MIDI region</button>
        <span className="mpwe-count">{tracks.length} tracks · {arrangement.length} regions · {bars} bars</span>
      </div>

      <div className="mpwe-body">
        <div className="mpwe-main">
          <div className="mpwe-tracks">
            {tracks.length === 0 && <div className="mpwe-empty">No tracks yet. Add a Software Instrument, Audio track or Drummer to start.</div>}
            {tracks.map((t) => {
              const sel = api.selectedTrackId === t.id;
              const armed = t.arm;
              return (
                <div key={t.id} className={`mpwe-track ${sel ? 'sel' : ''} ${armed ? 'armed' : ''}`}>
                  <button type="button" className="mpwe-track-head" onClick={() => { api.selectTrack(t.id); const c = arrangement.find((x) => x.trackId === t.id); if (c) api.selectClip(c.id, t.id); }} title={`Select ${t.name}`}>
                    <span className="mpwe-icon" style={{ background: t.color || '#ff2333' }}><TrackIcon track={t} /></span>
                    <span className="mpwe-tname">{t.name}<em>{t.instrument?.name || (t.kind === 'audio' ? 'Audio track' : t.kind)}</em></span>
                  </button>
                  <div className="mpwe-tbtns">
                    <button type="button" className={t.mute ? 'on m' : ''} onClick={() => api.updateTrack(t.id, { mute: !t.mute })} title="Mute">M</button>
                    <button type="button" className={t.solo ? 'on s' : ''} onClick={() => api.updateTrack(t.id, { solo: !t.solo })} title="Solo">S</button>
                    <button type="button" className={armed ? 'on a' : ''} onClick={() => api.updateTrack(t.id, { arm: !armed })} title="Record arm">●</button>
                  </div>
                  <div className="mpwe-tsliders">
                    <label>Vol <input type="range" min={-40} max={6} step={0.5} value={Math.max(-40, Math.min(6, t.volumeDb))} onChange={(e) => api.updateTrack(t.id, { volumeDb: Number(e.target.value) })} aria-label={`${t.name} volume`} /></label>
                    <label>Pan <input type="range" min={-1} max={1} step={0.01} value={t.pan} onChange={(e) => api.updateTrack(t.id, { pan: Number(e.target.value) })} aria-label={`${t.name} pan`} /></label>
                  </div>
                  <div className="mpwe-lane">
                    <div className="mpwe-lane-grid" aria-hidden>{Array.from({ length: bars }, (_, i) => <span key={i} />)}</div>
                    {arrangement.filter((c) => c.trackId === t.id).map((c) => (
                      <button key={c.id} type="button" className={`mpwe-clip ${api.selectedClipId === c.id ? 'sel' : ''}`} style={{ left: `${Math.max(0, Math.min(97, (c.startBeat / totalBeats) * 100))}%`, width: `${Math.max(2, Math.min(100, (c.lengthBeats / totalBeats) * 100))}%`, borderColor: t.color || '#ff2333' }}
                        onClick={() => { api.selectClip(c.id, t.id); api.selectTrack(t.id); }}
                        onDoubleClick={() => { if (c.kind === 'midi') api.openPianoRoll(c.id); }}
                        title={`${c.name} · beat ${c.startBeat} · ${c.lengthBeats} beats${c.kind === 'midi' ? ' · double-click for Piano Roll' : ''}`}>
                        <span>{c.name}</span>
                        {c.kind === 'midi' && <em>{c.notes?.length || 0} notes</em>}
                      </button>
                    ))}
                    {api.playing && (() => {
                      const activeTrack = api.selectedTrackId === t.id;
                      return activeTrack ? <span className="mpwe-playhead" style={{ left: `${Math.max(0, Math.min(100, (api.playheadBeat / totalBeats) * 100))}%` }} /> : null;
                    })()}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mpwe-smart">
            <div className="mpwe-smart-head">
              <strong><KeyboardMusic size={13} /> Smart Instruments</strong>
              {(['piano', 'bass', 'strings'] as const).map((m) => (
                <button key={m} type="button" className={smartMode === m ? 'mpwe-tab on' : 'mpwe-tab'} onClick={() => setSmartMode(m)}>{m === 'piano' ? 'Smart Piano' : m === 'bass' ? 'Smart Bass' : 'Smart Strings'}</button>
              ))}
              <label className="mpwe-root">Root <select value={rootPc} onChange={(e) => setRootPc(Number(e.target.value))}>{ROOT_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}</select></label>
            </div>
            {!selectedTrack?.instrument ? (
              <p className="mpwe-note">Select a software instrument track to write chords and bass lines from the Smart Instruments. Notes are written into the track's MIDI region at the playhead.</p>
            ) : selectedTrack.kind === 'drum' ? (
              <p className="mpwe-note">“{selectedTrack.name}” is a drum track. Smart Instruments write melodic notes — select a MIDI instrument track.</p>
            ) : smartMode === 'bass' ? (
              <>
                <div className="mpwe-bass-grid">
                  {ROOT_NAMES.map((n, i) => <button key={n} type="button" className="mpwe-bass-key" onClick={() => smartWrite([i - rootPc + (i < rootPc ? 12 : 0)], `Bass ${n}`)}><strong>{n}</strong><em>{NOTE_NAMES[i]}2</em></button>)}
                </div>
                <p className="mpwe-note">Click a root to write a one-beat bass note at the playhead (octave 2) and hear it through {selectedTrack.instrument.name}. Root selector above does not change these keys.</p>
              </>
            ) : (
              <>
                <div className="mpwe-kbd" role="group" aria-label={`${smartMode} chord keys in ${ROOT_NAMES[rootPc]}`}>
                  {CHORDS.map((ch, i) => {
                    const pitches = ch.intervals.map((iv) => (smartMode === 'strings' ? 48 : 60) + rootPc + iv);
                    return (
                      <button key={ch.id} type="button" className={`mpwe-chord ${i % 2 ? 'alt' : ''}`} onClick={() => smartWrite(ch.intervals, `${ROOT_NAMES[rootPc]} ${ch.label}`)} title={pitches.map((p) => `${NOTE_NAMES[p % 12]}${Math.floor(p / 12) - 1}`).join(' ')}>
                        <strong>{ROOT_NAMES[rootPc]} {ch.label}</strong>
                        <em>{pitches.length} notes · {(smartMode === 'strings' ? 4 : 1.5)} beat{smartMode === 'strings' ? 's' : ''}</em>
                      </button>
                    );
                  })}
                </div>
                <p className="mpwe-note">Smart {smartMode === 'strings' ? 'Strings' : 'Piano'}: root {ROOT_NAMES[rootPc]} ({smartMode === 'strings' ? 'octave 3, sustained whole notes' : 'octave 4, 1.5-beat chords'}) → writes real MIDI notes into {selectedTrack.instrument.name} at the playhead and previews the chord. Active register preview: {activeSmartNotes.map((p) => `${NOTE_NAMES[p % 12]}${Math.floor(p / 12) - 1}`).join(', ')}.</p>
              </>
            )}
          </div>

          <div className="mpwe-browser">
            <div className="mpwe-browser-head">
              <strong><Music size={13} /> Loop &amp; instrument browser</strong>
              <span className="mpwe-note">Built-in MIDI loop templates are generated note data, not recorded Apple Loops.</span>
            </div>
            <div className="mpwe-loops">
              {LOOP_TEMPLATES.map((tpl) => (
                <div key={tpl.id} className="mpwe-loop">
                  <strong>{tpl.name}</strong>
                  <p>{tpl.desc}</p>
                  <button type="button" className="mpwe-btn" onClick={() => addLoop(tpl)}>Create track + region <ChevronRight size={12} /></button>
                </div>
              ))}
            </div>
            <div className="mpwe-preset-filter">
              <label className="mpwe-search"><Search size={12} /><input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search 53 instrument presets…" aria-label="Search instrument presets" /></label>
              <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filter instrument category">{categories.map((c) => <option key={c} value={c}>{c}</option>)}</select>
              <span className="mpwe-count">{browserPresets.length} presets</span>
            </div>
            <div className="mpwe-preset-list">
              {browserPresets.map((p) => (
                <button key={p.id} type="button" className="mpwe-preset" onClick={() => addPresetTrack(p)} title={`Create a new track with ${p.name}`}>
                  <span>{p.name}</span><em>{p.category} · {p.engine}</em><Plus size={12} />
                </button>
              ))}
              {browserPresets.length === 0 && <div className="mpwe-note">No presets match this filter.</div>}
            </div>
          </div>
        </div>

        <aside className="mpwe-side">
          <div className="mpwe-side-title">Section markers</div>
          {project.markers.length === 0 && <p className="mpwe-note">No markers yet.</p>}
          {project.markers.map((m) => (
            <div key={m.id} className="mpwe-marker"><span><strong>{m.name}</strong><em>bar {Math.floor(m.beat / bar) + 1} · beat {m.beat}</em></span><button type="button" className="mpwe-mini" onClick={() => api.play({ fromBeat: m.beat, mode: 'arrangement' })} title="Start arrangement playback from this marker">Play from here</button></div>
          ))}
          <div className="mpwe-side-title">Arrangement sections</div>
          {project.sections.length === 0 && <p className="mpwe-note">No sections yet.</p>}
          {project.sections.map((s) => <div key={s.id} className="mpwe-marker"><span><strong>{s.name}</strong><em>beat {s.startBeat} · {s.lengthBeats} beats</em></span></div>)}
          <div className="mpwe-side-title">Mini mixer</div>
          {tracks.map((t) => (
            <div key={t.id} className="mpwe-mixrow">
              <span className="mpwe-mixname"><i style={{ background: t.color || '#ff2333' }} />{t.name}</span>
              <input type="range" min={-40} max={6} step={0.5} value={Math.max(-40, Math.min(6, t.volumeDb))} onChange={(e) => api.updateTrack(t.id, { volumeDb: Number(e.target.value) })} aria-label={`${t.name} mixer volume`} />
              <button type="button" className="mpwe-mini" onClick={() => api.updateTrack(t.id, { mute: !t.mute })}>{t.mute ? 'Unmute' : 'Mute'}</button>
            </div>
          ))}
          <div className="mpwe-mixrow mpwe-master">
            <span className="mpwe-mixname"><i style={{ background: '#ff2333' }} />Master</span>
            <input type="range" min={-24} max={12} step={0.5} value={Math.max(-24, Math.min(12, project.master.volumeDb))} onChange={(e) => api.updateProject((p) => ({ ...p, master: { ...p.master, volumeDb: Number(e.target.value) } }))} aria-label="Master volume" />
            <em>{project.master.volumeDb.toFixed(1)} dB</em>
          </div>
        </aside>
      </div>
    </div>
  );
}

export default GarageBandWorkspace;
