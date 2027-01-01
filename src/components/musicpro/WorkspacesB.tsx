// MODUS Music Studio Pro — Cubase, Studio One and REAPER style workspaces.
// Each layout has its own workflow; every control edits the shared MPProject or drives the shared engine.

import { useEffect, useState, type MouseEvent } from 'react';
import type { DawWorkspaceProps, MusicProApi } from './shared';
import {
  MP_SCALES, NOTE_NAMES, mpUid, snapBeat, clampParam, beatsPerBar, projectEndBeat,
  type MPClip, type MPEffectInstance, type MPNote, type MPParamValue, type MPProject, type MPTrack,
} from '../../lib/musicPro/types';
import { BUILTIN_PLUGINS, defaultParams, pluginById, type MusicParamDef, type MusicPluginManifest } from '../../lib/musicPro/effects';
import { INSTRUMENT_PRESETS, type InstrumentPreset } from '../../lib/musicPro/instruments';
import '../../styles/musicpro-workspaces-b.css';

// ---------- small shared helpers (file-local, not exported) ----------

function pluginCatalog(api: MusicProApi): MusicPluginManifest[] {
  const extra = (api.installedPlugins || []).filter((p) => !BUILTIN_PLUGINS.some((b) => b.id === p.id));
  return [...BUILTIN_PLUGINS, ...extra];
}

function usePersisted<T>(key: string, initial: T | (() => T)): [T, (value: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) return JSON.parse(raw) as T;
    } catch { /* ignore unreadable or blocked storage */ }
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  });
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage may be full or blocked */ }
  }, [key, value]);
  return [value, setValue];
}

function fmtBeat(beat: number, barLen: number): string {
  const b = Math.max(0, beat);
  const bar = Math.floor(b / barLen) + 1;
  const inBar = b - Math.floor(b / barLen) * barLen;
  return `${bar}.${(inBar + 1).toFixed(2).replace(/\.?0+$/, '')}`;
}

function addEffectToTrack(api: MusicProApi, track: MPTrack, pluginId: string): void {
  const plugin = pluginById(pluginId, api.installedPlugins || []);
  if (!plugin) { api.toast('Select a plugin first.', 'error'); return; }
  const fx: MPEffectInstance = { id: mpUid('fx'), pluginId: plugin.id, name: plugin.name, enabled: true, params: defaultParams(plugin) };
  api.updateTrack(track.id, { inserts: [...track.inserts, fx] });
  api.toast(`${plugin.name} added to ${track.name}.`, 'success');
}

function patchEffect(api: MusicProApi, track: MPTrack, fxId: string, patch: Partial<MPEffectInstance>): void {
  api.updateTrack(track.id, { inserts: track.inserts.map((x) => (x.id === fxId ? { ...x, ...patch } : x)) });
}

function setEffectParam(api: MusicProApi, track: MPTrack, fxId: string, key: string, value: MPParamValue): void {
  api.updateTrack(track.id, {
    inserts: track.inserts.map((x) => (x.id === fxId ? { ...x, params: { ...x.params, [key]: value } } : x)),
  });
}

function firstMidiClipFor(project: MPProject, trackId: string | null | undefined): MPClip | null {
  if (!trackId) return null;
  return project.clips.find((c) => c.trackId === trackId && c.kind === 'midi' && (c.sessionSlot === null || c.sessionSlot === undefined)) || null;
}

function selectedMidiClip(api: MusicProApi): MPClip | null {
  const direct = api.project.clips.find((c) => c.id === api.selectedClipId && c.kind === 'midi') || null;
  if (direct) return direct;
  return firstMidiClipFor(api.project, api.selectedTrackId);
}

function ParamControl({ def, value, onChange }: { def: MusicParamDef; value: MPParamValue; onChange: (v: MPParamValue) => void }) {
  const isSelect = Array.isArray(def.options) && def.options.length > 0;
  const isBool = typeof def.default === 'boolean';
  const isText = def.kind === 'text';
  return (
    <label className="mpb-param">
      <span className="mpb-param-label">{def.label}</span>
      {isSelect ? (
        <select className="mpb-input mpb-input-sm" value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {def.options!.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : isBool ? (
        <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
      ) : isText ? (
        <input className="mpb-input mpb-input-sm" value={String(value)} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <span className="mpb-param-range">
          <input
            type="range"
            className="mpb-range"
            min={def.min ?? 0}
            max={def.max ?? 100}
            step={def.step ?? 0.01}
            value={Number(value)}
            onChange={(e) => onChange(Number(e.target.value))}
          />
          <span className="mpb-param-value">{Number(value).toFixed(stepDecimals(def.step))}{def.unit ? ` ${def.unit}` : ''}</span>
        </span>
      )}
    </label>
  );
}

function stepDecimals(step: number | undefined): number {
  const s = step ?? 0.01;
  if (s >= 1) return 0;
  if (s >= 0.1) return 1;
  if (s >= 0.01) return 2;
  return 3;
}

/** Shared FX chain editor for the Cubase inspector and the REAPER FX panel. */
function FxChain({ api, track }: { api: MusicProApi; track: MPTrack | null }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [pick, setPick] = useState('');
  const catalog = pluginCatalog(api);
  if (!track) return <div className="mpb-empty">Select a track to edit its inserts.</div>;
  return (
    <div className="mpb-fx">
      {track.inserts.length === 0 && <div className="mpb-empty">No inserts on {track.name}.</div>}
      {track.inserts.map((fx, i) => {
        const plugin = catalog.find((p) => p.id === fx.pluginId);
        const open = expanded === fx.id;
        return (
          <div key={fx.id} className={`mpb-fx-item${fx.enabled ? '' : ' is-off'}`}>
            <div className="mpb-fx-row">
              <span className="mpb-index">{i + 1}</span>
              <input
                type="checkbox"
                checked={fx.enabled}
                title="Enable or bypass this insert"
                onChange={(e) => patchEffect(api, track, fx.id, { enabled: e.target.checked })}
              />
              <span className="mpb-fx-name">{fx.name}</span>
              <span className="mpb-kind-dot">{plugin ? plugin.kind : 'fx'}</span>
              <button type="button" className="mpb-btn mpb-btn-xs" onClick={() => setExpanded(open ? null : fx.id)} disabled={!plugin}>
                {open ? 'Hide' : 'Edit'}
              </button>
              <button type="button" className="mpb-btn mpb-btn-xs mpb-btn-danger" title="Remove insert" onClick={() => api.updateTrack(track.id, { inserts: track.inserts.filter((x) => x.id !== fx.id) })}>×</button>
            </div>
            {open && plugin && (
              <div className="mpb-fx-params">
                {plugin.params.map((def) => (
                  <ParamControl
                    key={def.key}
                    def={def}
                    value={fx.params?.[def.key] ?? def.default}
                    onChange={(v) => setEffectParam(api, track, fx.id, def.key, v)}
                  />
                ))}
                {plugin.params.length === 0 && <div className="mpb-empty">This plugin has no parameters.</div>}
              </div>
            )}
          </div>
        );
      })}
      <div className="mpb-fx-add">
        <select className="mpb-input mpb-input-sm" value={pick} onChange={(e) => setPick(e.target.value)} title="Choose a MODUS plugin">
          <option value="">Add insert…</option>
          {catalog.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.kind})</option>)}
        </select>
        <button type="button" className="mpb-btn mpb-btn-sm" disabled={!pick} onClick={() => { addEffectToTrack(api, track, pick); setPick(''); }}>Add</button>
      </div>
    </div>
  );
}

function MiniTransport({ api }: { api: MusicProApi }) {
  const barLen = beatsPerBar(api.project);
  const pos = api.playheadBeat >= 0 ? fmtBeat(api.playheadBeat, barLen) : 'Stopped';
  return (
    <div className="mpb-transport">
      <button type="button" className="mpb-btn mpb-btn-play" onClick={() => api.play({})}>▶ Play</button>
      <button type="button" className="mpb-btn" onClick={() => api.stop()} disabled={!api.playing}>■ Stop</button>
      <span className="mpb-pos">{pos}</span>
      <span className="mpb-readout">{api.project.bpm} BPM · {api.project.timeSignatureNumerator}/{api.project.timeSignatureDenominator} · {NOTE_NAMES[api.project.keyRoot]} {MP_SCALES[api.project.scaleId]?.label || api.project.scaleId}</span>
    </div>
  );
}

function Empty({ children }: { children: string }) {
  return <div className="mpb-empty">{children}</div>;
}

// =====================================================================
// CUBASE WORKSPACE
// =====================================================================

type ChordSlot = { root: number; quality: string };
type ChordMap = Record<string, ChordSlot>;
const CUBASE_CHORD_KEY = 'modus.music.pro.cubase.chords.v1';
const CUBASE_TEMPO_KEY = 'modus.music.pro.cubase.tempo.v1';

const CHORD_QUALITIES: { id: string; label: string; suffix: string; intervals: number[] }[] = [
  { id: 'maj', label: 'Major', suffix: '', intervals: [0, 4, 7] },
  { id: 'min', label: 'Minor', suffix: 'm', intervals: [0, 3, 7] },
  { id: 'dim', label: 'Diminished', suffix: 'dim', intervals: [0, 3, 6] },
  { id: 'aug', label: 'Augmented', suffix: 'aug', intervals: [0, 4, 8] },
  { id: 'sus2', label: 'Sus2', suffix: 'sus2', intervals: [0, 2, 7] },
  { id: 'sus4', label: 'Sus4', suffix: 'sus4', intervals: [0, 5, 7] },
  { id: 'maj7', label: 'Major 7', suffix: 'maj7', intervals: [0, 4, 7, 11] },
  { id: 'min7', label: 'Minor 7', suffix: 'm7', intervals: [0, 3, 7, 10] },
  { id: 'dom7', label: 'Dominant 7', suffix: '7', intervals: [0, 4, 7, 10] },
  { id: 'm7b5', label: 'Half-diminished', suffix: 'm7b5', intervals: [0, 3, 6, 10] },
  { id: 'add9', label: 'Add 9', suffix: 'add9', intervals: [0, 4, 7, 14] },
  { id: 'power', label: 'Power (5)', suffix: '5', intervals: [0, 7] },
];

function chordName(slot: ChordSlot): string {
  const q = CHORD_QUALITIES.find((x) => x.id === slot.quality) || CHORD_QUALITIES[0];
  return `${NOTE_NAMES[((slot.root % 12) + 12) % 12]}${q.suffix}`;
}

function CubaseKeyEditor({ api }: { api: MusicProApi }) {
  const track = api.selectedTrack;
  const clip = selectedMidiClip(api);
  const [newPitch, setNewPitch] = useState(60);
  const [newStart, setNewStart] = useState(0);
  const [newLength, setNewLength] = useState(0.5);
  const [newVel, setNewVel] = useState(0.8);
  const [selNote, setSelNote] = useState<string | null>(null);
  const scale = MP_SCALES[api.project.scaleId] || MP_SCALES.minor;
  const low = 48, high = 72, rows = high - low + 1;
  const step = 0.25;
  const cols = clip ? Math.min(64, Math.max(8, Math.round(clip.lengthBeats / step))) : 0;
  const scalePcs = new Set(scale.steps.map((s) => (s + api.project.keyRoot) % 12));

  const addFromGrid = (e: MouseEvent<HTMLDivElement>) => {
    if (!clip || !track || clip.locked) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / rect.width;
    const fy = (e.clientY - rect.top) / rect.height;
    const rawBeat = clampParam(fx * clip.lengthBeats, 0, clip.lengthBeats - step);
    const snap = api.project.snap > 0 ? api.project.snap : step;
    const start = clampParam(snapBeat(rawBeat, snap), 0, Math.max(0, clip.lengthBeats - 0.05));
    const pitch = clampParam(high - Math.floor(fy * rows), low, high);
    const n = api.addNote(clip.id, pitch, start, Math.min(0.5, clip.lengthBeats - start));
    if (n) { setSelNote(n.id); api.previewNote(track.id, pitch, 0.8); }
  };

  return (
    <div className="mpb-keyeditor">
      {!clip || !track ? (
        <Empty>Select a MIDI track or a MIDI clip to edit notes. Use the arrangement strip to select or add a clip.</Empty>
      ) : (
        <>
          <div className="mpb-row mpb-row-wrap">
            <span className="mpb-chip" style={{ borderColor: track.color }}>{clip.name}</span>
            <span className="mpb-muted">{clip.notes?.length || 0} notes · {clip.lengthBeats} beats · click the grid to add</span>
            <button type="button" className="mpb-btn mpb-btn-sm" onClick={() => api.openPianoRoll(clip.id)}>Open full Piano Roll ↗</button>
          </div>
          <div className="mpb-miniroll-wrap">
            <div className="mpb-miniroll-keys" aria-hidden="true">
              {Array.from({ length: rows }, (_, i) => {
                const p = high - i;
                return <div key={p} className={`mpb-miniroll-key${p % 12 === 0 ? ' is-c' : ''}`}>{p % 12 === 0 ? `C${Math.floor(p / 12) - 1}` : ''}</div>;
              })}
            </div>
            <div
              className="mpb-miniroll"
              style={{ aspectRatio: `${Math.max(2, cols / 2)} / 1`, minHeight: 150 }}
              onClick={addFromGrid}
              title="Click to add a note"
            >
              {Array.from({ length: rows }, (_, i) => {
                const p = high - i;
                return <div key={p} className="mpb-miniroll-row" style={{ top: `${(i / rows) * 100}%`, height: `${100 / rows}%` }} />;
              })}
              {clip.notes?.map((n) => {
                const topIdx = high - n.pitch;
                if (topIdx < 0 || topIdx >= rows) return null;
                const inScale = scalePcs.has(((n.pitch % 12) + 12) % 12) || api.project.scaleId === 'chromatic';
                return (
                  <button
                    key={n.id}
                    type="button"
                    className={`mpb-miniroll-note${selNote === n.id ? ' is-sel' : ''}${inScale ? '' : ' is-out'}`}
                    style={{
                      left: `${(n.start / clip.lengthBeats) * 100}%`,
                      width: `${Math.max(2, (n.length / clip.lengthBeats) * 100)}%`,
                      top: `${(topIdx / rows) * 100}%`,
                      height: `${100 / rows}%`,
                      background: track.color,
                    }}
                    title={`MIDI ${n.pitch} · ${NOTE_NAMES[n.pitch % 12]}${Math.floor(n.pitch / 12) - 1} · start ${n.start} · len ${n.length}`}
                    onClick={(e) => { e.stopPropagation(); setSelNote(n.id); api.previewNote(track.id, n.pitch, n.velocity); }}
                  />
                );
              })}
            </div>
          </div>
          <div className="mpb-note-add">
            <label className="mpb-field">Pitch
              <select className="mpb-input mpb-input-sm" value={newPitch} onChange={(e) => setNewPitch(Number(e.target.value))}>
                {Array.from({ length: 49 }, (_, i) => 36 + i).map((p) => <option key={p} value={p}>{NOTE_NAMES[p % 12]}{Math.floor(p / 12) - 1} ({p})</option>)}
              </select>
            </label>
            <label className="mpb-field">Start
              <input type="number" className="mpb-input mpb-input-sm mpb-num" min={0} max={Math.max(0, clip.lengthBeats - 0.05)} step={0.25} value={newStart} onChange={(e) => setNewStart(Number(e.target.value))} />
            </label>
            <label className="mpb-field">Length
              <input type="number" className="mpb-input mpb-input-sm mpb-num" min={0.05} max={clip.lengthBeats} step={0.25} value={newLength} onChange={(e) => setNewLength(Number(e.target.value))} />
            </label>
            <label className="mpb-field">Velocity
              <input type="number" className="mpb-input mpb-input-sm mpb-num" min={0.05} max={1} step={0.05} value={newVel} onChange={(e) => setNewVel(Number(e.target.value))} />
            </label>
            <button type="button" className="mpb-btn mpb-btn-sm" onClick={() => api.previewNote(track.id, newPitch, newVel)}>♪ Hear</button>
            <button
              type="button"
              className="mpb-btn mpb-btn-sm mpb-btn-accent"
              disabled={clip.locked || newStart < 0 || newStart >= clip.lengthBeats}
              onClick={() => {
                const start = clampParam(newStart, 0, clip.lengthBeats - 0.025);
                const len = clampParam(newLength, 0.025, clip.lengthBeats - start);
                const n = api.addNote(clip.id, clampParam(Math.round(newPitch), 0, 127), start, len);
                if (n) { api.updateNote(clip.id, n.id, { velocity: clampParam(newVel, 0.05, 1) }); setSelNote(n.id); api.toast('Note added.', 'success'); }
              }}
            >+ Add note</button>
          </div>
          <div className="mpb-note-list">
            {(clip.notes || []).slice().sort((a, b) => a.start - b.start).slice(0, 12).map((n) => (
              <div key={n.id} className={`mpb-note-row${selNote === n.id ? ' is-sel' : ''}`} onClick={() => { setSelNote(n.id); api.previewNote(track.id, n.pitch, n.velocity); }}>
                <span>{NOTE_NAMES[n.pitch % 12]}{Math.floor(n.pitch / 12) - 1}</span>
                <span>start {n.start.toFixed(2)}</span>
                <span>len {n.length.toFixed(2)}</span>
                <span>vel {Math.round(n.velocity * 100)}</span>
                <button type="button" className="mpb-btn mpb-btn-xs mpb-btn-danger" disabled={clip.locked} onClick={(e) => { e.stopPropagation(); api.removeNote(clip.id, n.id); if (selNote === n.id) setSelNote(null); }}>×</button>
              </div>
            ))}
            {(clip.notes?.length || 0) > 12 && <div className="mpb-muted">Showing the first 12 notes. Open the full Piano Roll to edit all notes.</div>}
            {(clip.notes?.length || 0) === 0 && <div className="mpb-muted">No notes yet. Click the grid or use Add note.</div>}
          </div>
        </>
      )}
    </div>
  );
}

function CubaseChordTrack({ api }: { api: MusicProApi }) {
  const [chords, setChords] = usePersisted<ChordMap>(CUBASE_CHORD_KEY, {
    0: { root: 9, quality: 'min' }, 1: { root: 5, quality: 'maj' }, 2: { root: 0, quality: 'maj' }, 3: { root: 7, quality: 'maj' },
  });
  const [root, setRoot] = useState(0);
  const [quality, setQuality] = useState('maj');
  const barLen = beatsPerBar(api.project);
  const bars = 8;
  const setBar = (bar: number, slot: ChordSlot) => setChords((prev) => ({ ...prev, [String(bar)]: slot }));
  const clearBar = (bar: number) => setChords((prev) => { const next = { ...prev }; delete next[String(bar)]; return next; });

  const writeChords = () => {
    const p = api.project;
    const slots = Array.from({ length: bars }, (_, bar) => ({ bar, slot: chords[String(bar)] })).filter((x) => x.slot);
    if (!slots.length) { api.toast('Place at least one chord on the chord track first.', 'error'); return; }
    const sel = api.selectedTrack;
    const target = sel && (sel.kind === 'midi' || sel.kind === 'drum') ? sel : p.tracks.find((t) => t.kind === 'midi');
    if (!target) { api.toast('No MIDI track is available for the chord MIDI. Add a MIDI track first.', 'error'); return; }
    const notes: MPNote[] = [];
    for (const { bar, slot } of slots) {
      const q = CHORD_QUALITIES.find((x) => x.id === slot.quality) || CHORD_QUALITIES[0];
      for (const iv of q.intervals) {
        notes.push({ id: mpUid('n'), pitch: clampParam(48 + slot.root + iv, 0, 127), start: bar * barLen, length: Math.max(0.1, barLen * 0.95), velocity: 0.78 });
      }
    }
    const lastBar = Math.max(...slots.map((s) => s.bar));
    const needLen = (lastBar + 1) * barLen;
    const existing = p.clips.find((c) => c.trackId === target.id && c.kind === 'midi' && (c.sessionSlot === null || c.sessionSlot === undefined));
    if (existing) {
      if (existing.locked) { api.toast(`${existing.name} is locked. Unlock it before writing chords.`, 'error'); return; }
      if (existing.lengthBeats < needLen) api.updateClip(existing.id, { lengthBeats: needLen });
      api.replaceClipNotes(existing.id, notes, 'Write chord track to MIDI');
      api.selectClip(existing.id, target.id);
      api.toast(`${notes.length} chord notes written to "${existing.name}" on ${target.name}.`, 'success');
    } else {
      const clip = api.addClip({ trackId: target.id, kind: 'midi', name: 'Chord Track MIDI', startBeat: 0, lengthBeats: needLen, notes });
      api.selectClip(clip.id, target.id);
      api.toast(`${notes.length} chord notes written to a new clip "${clip.name}" on ${target.name}.`, 'success');
    }
  };

  return (
    <div className="mpb-chordtrack">
      <div className="mpb-row mpb-row-wrap">
        <label className="mpb-field">Root
          <select className="mpb-input mpb-input-sm" value={root} onChange={(e) => setRoot(Number(e.target.value))}>
            {NOTE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}
          </select>
        </label>
        <label className="mpb-field">Quality
          <select className="mpb-input mpb-input-sm" value={quality} onChange={(e) => setQuality(e.target.value)}>
            {CHORD_QUALITIES.map((q) => <option key={q.id} value={q.id}>{q.label}</option>)}
          </select>
        </label>
        <span className="mpb-muted">Chosen: <strong>{chordName({ root, quality })}</strong>. Click a bar to place it.</span>
      </div>
      <div className="mpb-chord-bars">
        {Array.from({ length: bars }, (_, bar) => {
          const slot = chords[String(bar)];
          return (
            <div key={bar} className={`mpb-chord-bar${slot ? ' has-chord' : ''}`}>
              <span className="mpb-chord-barno">Bar {bar + 1}</span>
              <button type="button" className="mpb-chord-slot" title={`Place ${chordName({ root, quality })} in bar ${bar + 1}`} onClick={() => setBar(bar, { root, quality })}>
                {slot ? chordName(slot) : '—'}
              </button>
              {slot && <button type="button" className="mpb-chord-clear" title="Clear this bar" onClick={() => clearBar(bar)}>×</button>}
            </div>
          );
        })}
      </div>
      <div className="mpb-row mpb-row-wrap">
        <button type="button" className="mpb-btn mpb-btn-sm mpb-btn-accent" onClick={writeChords}>Write chords to MIDI</button>
        <button type="button" className="mpb-btn mpb-btn-sm" onClick={() => setChords({})}>Clear all chords</button>
        <span className="mpb-muted">Writes real MIDI notes to the selected MIDI track (or the first MIDI track). Stored in this browser.</span>
      </div>
    </div>
  );
}

function CubaseTempoTrack({ api }: { api: MusicProApi }) {
  const [points, setPoints] = usePersisted<{ beat: number; bpm: number }[]>(CUBASE_TEMPO_KEY, () => [{ beat: 0, bpm: api.project.bpm }]);
  const [beat, setBeat] = useState(0);
  const [bpm, setBpm] = useState(api.project.bpm);
  const sorted = [...points].sort((a, b) => a.beat - b.beat);
  const maxBeat = Math.max(16, ...sorted.map((p) => p.beat + 4));
  const W = 460, H = 96, PAD = 10;
  const minBpm = 40, maxBpm = 220;
  const xOf = (b: number) => PAD + (b / maxBeat) * (W - PAD * 2);
  const yOf = (v: number) => H - PAD - ((clampParam(v, minBpm, maxBpm) - minBpm) / (maxBpm - minBpm)) * (H - PAD * 2);
  const poly = sorted.map((p) => `${xOf(p.beat).toFixed(1)},${yOf(p.bpm).toFixed(1)}`).join(' ');

  const addPoint = () => {
    if (!Number.isFinite(beat) || beat < 0) { api.toast('Beat must be 0 or higher.', 'error'); return; }
    if (!Number.isFinite(bpm) || bpm < 30 || bpm > 300) { api.toast('BPM must be between 30 and 300.', 'error'); return; }
    setPoints((prev) => {
      const rest = prev.filter((p) => Math.abs(p.beat - beat) > 0.001);
      return [...rest, { beat, bpm }].sort((a, b) => a.beat - b.beat);
    });
    api.toast(`Tempo point ${bpm} BPM at beat ${beat} saved.`, 'success');
  };
  const removePoint = (b: number) => {
    if (sorted.length <= 1) { api.toast('Keep at least one tempo point.', 'error'); return; }
    setPoints(sorted.filter((p) => p.beat !== b));
  };
  const applyBpm = () => {
    const first = sorted[0];
    if (!first) return;
    const value = clampParam(Math.round(first.bpm), 30, 300);
    api.updateProject((p) => ({ ...p, bpm: value }), `Tempo ${value} BPM`);
    api.toast(`Project BPM set to ${value}. The curve is a reference editor; playback uses the project BPM.`, 'success');
  };

  return (
    <div className="mpb-tempotrack">
      <div className="mpb-muted">Tempo map (sets project BPM). The curve is a reference editor; the shared engine plays at one project BPM.</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="mpb-tempo-svg" role="img" aria-label="Tempo map curve">
        <line x1={PAD} y1={yOf(60)} x2={W - PAD} y2={yOf(60)} className="mpb-tempo-grid" />
        <line x1={PAD} y1={yOf(120)} x2={W - PAD} y2={yOf(120)} className="mpb-tempo-grid" />
        <text x={PAD + 2} y={yOf(120) - 3} className="mpb-tempo-label">120</text>
        <text x={PAD + 2} y={yOf(60) - 3} className="mpb-tempo-label">60</text>
        {sorted.length > 1 ? (
          <polyline points={poly} className="mpb-tempo-line" />
        ) : (
          <line x1={xOf(sorted[0]?.beat ?? 0)} y1={yOf(sorted[0]?.bpm ?? 100)} x2={W - PAD} y2={yOf(sorted[0]?.bpm ?? 100)} className="mpb-tempo-line" />
        )}
        {sorted.map((p) => (
          <g key={p.beat}>
            <circle cx={xOf(p.beat)} cy={yOf(p.bpm)} r={4} className="mpb-tempo-dot" />
            <text x={xOf(p.beat) + 6} y={yOf(p.bpm) - 6} className="mpb-tempo-label">{p.bpm}@{p.beat}</text>
          </g>
        ))}
      </svg>
      <div className="mpb-row mpb-row-wrap">
        <label className="mpb-field">Beat
          <input type="number" className="mpb-input mpb-input-sm mpb-num" min={0} step={1} value={beat} onChange={(e) => setBeat(Number(e.target.value))} />
        </label>
        <label className="mpb-field">BPM
          <input type="number" className="mpb-input mpb-input-sm mpb-num" min={30} max={300} step={1} value={bpm} onChange={(e) => setBpm(Number(e.target.value))} />
        </label>
        <button type="button" className="mpb-btn mpb-btn-sm" onClick={addPoint}>Set tempo point</button>
        <button type="button" className="mpb-btn mpb-btn-sm mpb-btn-accent" onClick={applyBpm} title="Sets project BPM from the first tempo point">Use in project</button>
      </div>
      <div className="mpb-tempo-points">
        {sorted.map((p) => (
          <span key={p.beat} className="mpb-tag">beat {p.beat} · {p.bpm} BPM
            <button type="button" className="mpb-tag-x" title="Remove tempo point" onClick={() => removePoint(p.beat)}>×</button>
          </span>
        ))}
      </div>
    </div>
  );
}

export function CubaseWorkspace({ api }: DawWorkspaceProps) {
  const [lowerTab, setLowerTab] = useState<'key' | 'chord' | 'tempo'>('key');
  const p = api.project;
  const track = api.selectedTrack;
  const barLen = beatsPerBar(p);
  const endBeat = Math.max(16, Math.ceil(projectEndBeat(p) / barLen) * barLen);
  const beatW = 24;

  const addClip = () => {
    if (!track) { api.toast('Select a track first.', 'error'); return; }
    if (track.kind === 'bus') { api.toast('A bus track cannot hold clips. Select a MIDI or audio track.', 'error'); return; }
    const own = p.clips.filter((c) => c.trackId === track.id && (c.sessionSlot === null || c.sessionSlot === undefined));
    const start = own.length ? Math.ceil(Math.max(...own.map((c) => c.startBeat + c.lengthBeats)) / barLen) * barLen : 0;
    const clip = api.addClip({
      trackId: track.id, kind: track.kind === 'audio' ? 'audio' : 'midi', name: track.kind === 'audio' ? 'Audio Event' : 'MIDI Part',
      startBeat: start, lengthBeats: barLen, notes: [],
    });
    api.selectClip(clip.id, track.id);
    api.toast(`${track.kind === 'audio' ? 'Audio event' : 'MIDI part'} added at bar ${Math.floor(start / barLen) + 1}.`, 'success');
  };

  const quantizeAll = (snap: number) => {
    let count = 0;
    api.updateProject((proj) => ({
      ...proj, snap,
      clips: proj.clips.map((c) => {
        if (c.kind !== 'midi' || !c.notes?.length) return c;
        return { ...c, notes: c.notes.map((n) => { count++; const s = snapBeat(n.start, snap); return { ...n, start: clampParam(s, 0, Math.max(0, c.lengthBeats - 0.01)) }; }) };
      }),
    }), snap > 0 ? `Quantize ${snap} beat` : 'Snap off');
    api.toast(snap > 0 ? `Grid set to ${snap} beat and ${count} MIDI notes quantized.` : 'Snap turned off. Existing notes were not moved.', 'success');
  };

  return (
    <div className="mpb mpb-cubase">
      <div className="mpb-topbar">
        <span className="mpb-ws-tag">CUBASE · PROJECT</span>
        <MiniTransport api={api} />
      </div>
      <div className="mpb-cubase-main">
        <aside className="mpb-panel mpb-inspector">
          <div className="mpb-panel-head">Inspector</div>
          {!track ? <Empty>Select a track.</Empty> : (
            <>
              <div className="mpb-track-title"><span className="mpb-swatch" style={{ background: track.color }} /><strong>{track.name}</strong><span className="mpb-muted">{track.kind}</span></div>
              <label className="mpb-field mpb-field-col">Name
                <input className="mpb-input" value={track.name} onChange={(e) => api.updateTrack(track.id, { name: e.target.value })} />
              </label>
              <label className="mpb-field mpb-field-col">Volume <span className="mpb-param-value">{track.volumeDb.toFixed(1)} dB</span>
                <input type="range" className="mpb-range" min={-40} max={6} step={0.5} value={track.volumeDb} onChange={(e) => api.updateTrack(track.id, { volumeDb: Number(e.target.value) })} />
              </label>
              <label className="mpb-field mpb-field-col">Pan <span className="mpb-param-value">{track.pan === 0 ? 'C' : track.pan < 0 ? `L${Math.round(-track.pan * 100)}` : `R${Math.round(track.pan * 100)}`}</span>
                <input type="range" className="mpb-range" min={-1} max={1} step={0.05} value={track.pan} onChange={(e) => api.updateTrack(track.id, { pan: Number(e.target.value) })} />
              </label>
              <label className="mpb-field mpb-field-col">Reverb send <span className="mpb-param-value">{Math.round((track.sends?.reverb || 0) * 100)}%</span>
                <input type="range" className="mpb-range" min={0} max={1} step={0.01} value={track.sends?.reverb || 0} onChange={(e) => api.updateTrack(track.id, { sends: { ...track.sends, reverb: Number(e.target.value) } })} />
              </label>
              <label className="mpb-field mpb-field-col">Delay send <span className="mpb-param-value">{Math.round((track.sends?.delay || 0) * 100)}%</span>
                <input type="range" className="mpb-range" min={0} max={1} step={0.01} value={track.sends?.delay || 0} onChange={(e) => api.updateTrack(track.id, { sends: { ...track.sends, delay: Number(e.target.value) } })} />
              </label>
              <div className="mpb-row mpb-gap">
                <button type="button" className={`mpb-btn mpb-btn-sm${track.mute ? ' is-on' : ''}`} onClick={() => api.updateTrack(track.id, { mute: !track.mute })}>Mute</button>
                <button type="button" className={`mpb-btn mpb-btn-sm${track.solo ? ' is-on' : ''}`} onClick={() => api.updateTrack(track.id, { solo: !track.solo })}>Solo</button>
              </div>
              <div className="mpb-subhead">Inserts</div>
              <FxChain api={api} track={track} />
            </>
          )}
        </aside>
        <div className="mpb-cubase-center">
          <div className="mpb-tracklist-strip">
            {p.tracks.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`mpb-track-pill${t.id === api.selectedTrackId ? ' is-sel' : ''}`}
                style={{ borderBottomColor: t.color }}
                onClick={() => api.selectTrack(t.id)}
              >
                <span className="mpb-swatch" style={{ background: t.color }} />
                {t.name}
                <span className="mpb-muted">{t.kind}</span>
              </button>
            ))}
            <button type="button" className="mpb-btn mpb-btn-xs" onClick={() => { const t = api.addTrack({ name: `MIDI ${p.tracks.filter((x) => x.kind === 'midi').length + 1}`, kind: 'midi' }); api.selectTrack(t.id); api.toast(`${t.name} added.`, 'success'); }}>+ MIDI track</button>
          </div>
          <section className="mpb-panel mpb-lowerzone">
            <div className="mpb-tabs">
              {(['key', 'chord', 'tempo'] as const).map((id) => (
                <button key={id} type="button" className={`mpb-tab${lowerTab === id ? ' is-sel' : ''}`} onClick={() => setLowerTab(id)}>
                  {id === 'key' ? 'Key Editor' : id === 'chord' ? 'Chord Track' : 'Tempo Track'}
                </button>
              ))}
              <span className="mpb-muted mpb-tab-note">{lowerTab === 'key' ? 'Mini key editor' : lowerTab === 'chord' ? 'Chord slots (8 bars)' : 'Reference tempo lane'}</span>
            </div>
            {lowerTab === 'key' && <CubaseKeyEditor api={api} />}
            {lowerTab === 'chord' && <CubaseChordTrack api={api} />}
            {lowerTab === 'tempo' && <CubaseTempoTrack api={api} />}
          </section>
        </div>
      </div>
      <section className="mpb-panel mpb-arrange-panel">
        <div className="mpb-panel-head">
          Project Window — Arrangement
          <span className="mpb-head-actions">
            <button type="button" className="mpb-btn mpb-btn-xs" onClick={addClip}>+ MIDI part</button>
            <button type="button" className="mpb-btn mpb-btn-xs" disabled={!api.selectedClip} onClick={() => api.selectedClip && api.duplicateClip(api.selectedClip.id)}>Duplicate</button>
            <button type="button" className="mpb-btn mpb-btn-xs mpb-btn-danger" disabled={!api.selectedClip} onClick={() => api.selectedClip && api.removeClip(api.selectedClip.id)}>Delete</button>
            <span className="mpb-sep" />
            <span className="mpb-muted">Quantize:</span>
            {[0.25, 0.5, 1].map((s) => <button key={s} type="button" className={`mpb-btn mpb-btn-xs${p.snap === s ? ' is-on' : ''}`} onClick={() => quantizeAll(s)}>{s === 0.25 ? '1/16' : s === 0.5 ? '1/8' : '1/4'}</button>)}
            <button type="button" className={`mpb-btn mpb-btn-xs${p.snap === 0 ? ' is-on' : ''}`} onClick={() => quantizeAll(0)}>Off</button>
          </span>
        </div>
        <div className="mpb-arrange-scroll">
          <div className="mpb-arrange" style={{ width: endBeat * beatW + 110 }}>
            <div className="mpb-ruler" style={{ marginLeft: 100, width: endBeat * beatW }}>
              {Array.from({ length: Math.ceil(endBeat / barLen) }, (_, i) => (
                <span key={i} className="mpb-ruler-bar" style={{ left: i * barLen * beatW }}>{i + 1}</span>
              ))}
              {api.playheadBeat >= 0 && <span className="mpb-playhead" style={{ left: api.playheadBeat * beatW }} />}
            </div>
            {p.tracks.map((t) => (
              <div key={t.id} className={`mpb-lane${t.id === api.selectedTrackId ? ' is-sel' : ''}`}>
                <div className="mpb-lane-head" onClick={() => api.selectTrack(t.id)} title={t.name}>
                  <span className="mpb-swatch" style={{ background: t.color }} />
                  <span className="mpb-lane-name">{t.name}</span>
                  <button type="button" className={`mpb-mini-toggle${t.mute ? ' is-on' : ''}`} title="Mute" onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { mute: !t.mute }); }}>M</button>
                  <button type="button" className={`mpb-mini-toggle${t.solo ? ' is-on' : ''}`} title="Solo" onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { solo: !t.solo }); }}>S</button>
                </div>
                <div className="mpb-lane-body" style={{ width: endBeat * beatW }} onClick={() => api.selectTrack(t.id)}>
                  {p.clips.filter((c) => c.trackId === t.id && (c.sessionSlot === null || c.sessionSlot === undefined)).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`mpb-clip${c.id === api.selectedClipId ? ' is-sel' : ''}${c.muted ? ' is-muted' : ''}`}
                      style={{ left: c.startBeat * beatW, width: Math.max(18, c.lengthBeats * beatW), background: `${t.color}33`, borderColor: t.color }}
                      title={`${c.name} · start ${c.startBeat} · ${c.lengthBeats} beats`}
                      onClick={(e) => { e.stopPropagation(); api.selectClip(c.id, t.id); }}
                      onDoubleClick={(e) => { e.stopPropagation(); api.selectClip(c.id, t.id); if (c.kind === 'midi') api.openPianoRoll(c.id); }}
                    >
                      <span className="mpb-clip-name">{c.name}</span>
                      {c.kind === 'midi' && <span className="mpb-clip-dots" aria-hidden="true">{Array.from({ length: Math.min(28, Math.max(1, Math.round((c.notes?.length || 0) / 2))) }, (_, i) => <i key={i} style={{ background: t.color }} />)}</span>}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {api.playheadBeat >= 0 && <span className="mpb-playhead mpb-playhead-body" style={{ left: 100 + api.playheadBeat * beatW }} />}
          </div>
        </div>
        <div className="mpb-muted mpb-foot-note">Selected part: {api.selectedClip ? `${api.selectedClip.name} (${api.selectedClip.lengthBeats} beats)` : 'none'}. Double-click a part to open the Piano Roll.</div>
      </section>
    </div>
  );
}

// =====================================================================
// STUDIO ONE WORKSPACE
// =====================================================================

type ScratchItem = { id: string; name: string; at: string; clips: MPClip[] };
const SCRATCH_KEY = 'modus.music.pro.scratchpad.v1';

function StudioOneBrowser({ api }: { api: MusicProApi }) {
  const [tab, setTab] = useState<'instruments' | 'effects'>('instruments');
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const presets = INSTRUMENT_PRESETS.filter((x) => !q || `${x.name} ${x.category} ${x.tags.join(' ')}`.toLowerCase().includes(q));
  const fx = pluginCatalog(api).filter((x) => !q || `${x.name} ${x.kind} ${x.category} ${x.tags.join(' ')}`.toLowerCase().includes(q));
  const track = api.selectedTrack;

  const addInstrumentTrack = (preset: InstrumentPreset) => {
    const t = api.addTrack({
      name: preset.name, kind: preset.engine === 'drum' ? 'drum' : 'midi',
      instrument: { engine: preset.engine, presetId: preset.id, name: preset.name, params: { ...preset.params }, sampleAssetId: null },
    });
    api.selectTrack(t.id);
    api.toast(`${preset.name} loaded on new track "${t.name}"${preset.engine === 'sampler' ? '. Load a sample in the Instrument Lab to play audio.' : '.'}`, 'success');
  };

  return (
    <aside className="mpb-panel mpb-browser">
      <div className="mpb-panel-head">Browser</div>
      <div className="mpb-tabs mpb-tabs-sm">
        <button type="button" className={`mpb-tab${tab === 'instruments' ? ' is-sel' : ''}`} onClick={() => setTab('instruments')}>Instruments ({INSTRUMENT_PRESETS.length})</button>
        <button type="button" className={`mpb-tab${tab === 'effects' ? ' is-sel' : ''}`} onClick={() => setTab('effects')}>Effects ({pluginCatalog(api).length})</button>
      </div>
      <input className="mpb-input mpb-search" placeholder="Search…" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="mpb-browser-list">
        {tab === 'instruments' ? presets.map((preset) => (
          <div key={preset.id} className="mpb-browser-item">
            <div className="mpb-browser-info">
              <strong>{preset.name}</strong>
              <span className="mpb-muted">{preset.category} · {preset.engine}</span>
            </div>
            <button type="button" className="mpb-btn mpb-btn-xs" title="Audition sound" onClick={() => api.engine.auditionInstrument(preset, 60, 0.45)}>♪</button>
            <button type="button" className="mpb-btn mpb-btn-xs mpb-btn-accent" title="Add a track with this instrument" onClick={() => addInstrumentTrack(preset)}>+ Track</button>
          </div>
        )) : fx.map((plugin) => (
          <div key={plugin.id} className="mpb-browser-item">
            <div className="mpb-browser-info">
              <strong>{plugin.name}</strong>
              <span className="mpb-muted">{plugin.kind} · {plugin.category}</span>
            </div>
            <button
              type="button"
              className="mpb-btn mpb-btn-xs mpb-btn-accent"
              disabled={!track}
              title={track ? `Add to ${track.name}` : 'Select a track first'}
              onClick={() => track && addEffectToTrack(api, track, plugin.id)}
            >+ Insert</button>
          </div>
        ))}
        {tab === 'instruments' && presets.length === 0 && <Empty>No instruments match that search.</Empty>}
        {tab === 'effects' && fx.length === 0 && <Empty>No effects match that search.</Empty>}
      </div>
      <div className="mpb-browser-foot mpb-muted">
        {tab === 'effects' ? (track ? `Inserts go to: ${track.name}` : 'Select a track to add inserts.') : 'Click + Track to load an instrument on a new track.'}
      </div>
    </aside>
  );
}

function StudioOnePattern({ api }: { api: MusicProApi }) {
  const track = api.selectedTrack;
  const clip = selectedMidiClip(api);
  const clipArrangement = clip && (clip.sessionSlot === null || clip.sessionSlot === undefined) ? clip : null;
  const beatLen = 4;
  const steps = 16, stepLen = 0.25;
  const existing = clipArrangement?.notes || [];
  const hasStep = (i: number) => existing.some((n) => n.pitch === 72 && Math.abs(n.start - i * stepLen) < 0.06);

  const toggle = (i: number) => {
    if (!clipArrangement || !track) return;
    const beat = i * stepLen;
    if (beat >= clipArrangement.lengthBeats - 0.01) { api.toast('The pattern clip is shorter than 4 beats. Make it longer first.', 'error'); return; }
    const matches = existing.filter((n) => n.pitch === 72 && Math.abs(n.start - beat) < 0.06);
    if (matches.length) matches.forEach((n) => api.removeNote(clipArrangement.id, n.id));
    else { api.addNote(clipArrangement.id, 72, beat, stepLen); api.previewNote(track.id, 72, 0.8); }
  };
  const createPattern = () => {
    if (!track) { api.toast('Select a MIDI or drum track first.', 'error'); return; }
    if (track.kind !== 'midi' && track.kind !== 'drum') { api.toast('Patterns need a MIDI or drum track.', 'error'); return; }
    const existingClip = firstMidiClipFor(api.project, track.id);
    if (existingClip) { api.selectClip(existingClip.id, track.id); api.toast(`Editing "${existingClip.name}" on ${track.name}.`, 'info'); return; }
    const c = api.addClip({ trackId: track.id, kind: 'midi', name: 'Pattern 1', startBeat: 0, lengthBeats: beatLen, notes: [], patternName: 'Pattern 1', patternId: mpUid('pat') });
    api.selectClip(c.id, track.id);
    api.toast(`Pattern clip created on ${track.name}.`, 'success');
  };

  return (
    <section className="mpb-panel mpb-pattern">
      <div className="mpb-panel-head">
        Pattern — C5 steps (1/16)
        {!clipArrangement && <button type="button" className="mpb-btn mpb-btn-xs mpb-btn-accent" onClick={createPattern}>{track && firstMidiClipFor(api.project, track.id) ? 'Use track clip' : 'Create pattern clip'}</button>}
      </div>
      {!clipArrangement ? (
        <Empty>Select a MIDI clip in the arrangement (or create a pattern clip) to toggle C5 steps.</Empty>
      ) : (
        <>
          <div className="mpb-steps">
            {Array.from({ length: steps }, (_, i) => {
              const on = hasStep(i);
              const disabled = i * stepLen >= clipArrangement.lengthBeats - 0.01;
              return (
                <button
                  key={i}
                  type="button"
                  className={`mpb-step${on ? ' is-on' : ''}${i % 4 === 0 ? ' is-downbeat' : ''}`}
                  disabled={disabled}
                  title={`Step ${i + 1} · beat ${(i * stepLen).toFixed(2)}`}
                  onClick={() => toggle(i)}
                />
              );
            })}
          </div>
          <div className="mpb-muted">Clip: {clipArrangement.name} · {Math.round(clipArrangement.lengthBeats / stepLen)} sixteenth steps available. Toggling adds or removes real MIDI note C5 (72).</div>
        </>
      )}
    </section>
  );
}

function StudioOneScratchpad({ api }: { api: MusicProApi }) {
  const [items, setItems] = usePersisted<ScratchItem[]>(SCRATCH_KEY, []);
  const [name, setName] = useState('');

  const saveCurrent = () => {
    const clips = api.project.clips.filter((c) => c.sessionSlot === null || c.sessionSlot === undefined);
    if (!clips.length) { api.toast('There are no arrangement clips to store in the scratchpad.', 'error'); return; }
    const item: ScratchItem = { id: mpUid('scr'), name: name.trim() || `Scratch ${items.length + 1}`, at: new Date().toISOString(), clips: JSON.parse(JSON.stringify(clips)) as MPClip[] };
    setItems((prev) => [item, ...prev].slice(0, 12));
    setName('');
    api.toast(`"${item.name}" stored (${clips.length} clips, arrangement only).`, 'success');
  };
  const loadItem = (item: ScratchItem) => {
    const trackIds = new Set(api.project.tracks.map((t) => t.id));
    const clips = (JSON.parse(JSON.stringify(item.clips)) as MPClip[]).filter((c) => trackIds.has(c.trackId));
    if (!clips.length) { api.toast('None of the tracks in this scratchpad exist in the current project.', 'error'); return; }
    api.updateProject((p) => ({
      ...p,
      clips: [...p.clips.filter((c) => c.sessionSlot !== null && c.sessionSlot !== undefined), ...clips],
    }), `Load scratchpad "${item.name}"`);
    api.toast(`Scratchpad "${item.name}" loaded: ${clips.length} clips replaced the arrangement clips. Tracks were kept.`, 'success');
  };
  const removeItem = (id: string) => setItems((prev) => prev.filter((x) => x.id !== id));

  return (
    <section className="mpb-panel mpb-scratch">
      <div className="mpb-panel-head">Scratchpad — browser storage</div>
      <div className="mpb-row mpb-gap">
        <input className="mpb-input mpb-input-sm" placeholder="Scratch name" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="button" className="mpb-btn mpb-btn-sm mpb-btn-accent" onClick={saveCurrent}>Save arrangement</button>
      </div>
      <div className="mpb-scratch-list">
        {items.map((item) => (
          <div key={item.id} className="mpb-scratch-item">
            <div className="mpb-browser-info">
              <strong>{item.name}</strong>
              <span className="mpb-muted">{item.clips.length} clips · {new Date(item.at).toLocaleString()}</span>
            </div>
            <button type="button" className="mpb-btn mpb-btn-xs mpb-btn-accent" onClick={() => loadItem(item)}>Load</button>
            <button type="button" className="mpb-btn mpb-btn-xs mpb-btn-danger" onClick={() => removeItem(item.id)}>Delete</button>
          </div>
        ))}
        {items.length === 0 && <div className="mpb-muted">No scratchpads saved yet. A scratchpad stores arrangement clips in this browser only; it is not saved to the project file.</div>}
      </div>
    </section>
  );
}

function StudioOneConsole({ api }: { api: MusicProApi }) {
  const p = api.project;
  return (
    <section className="mpb-panel mpb-console">
      <div className="mpb-panel-head">Console</div>
      <div className="mpb-console-strips">
        {p.tracks.map((t) => (
          <div key={t.id} className={`mpb-strip${t.id === api.selectedTrackId ? ' is-sel' : ''}`} onClick={() => api.selectTrack(t.id)}>
            <div className="mpb-strip-color" style={{ background: t.color }} />
            <div className="mpb-strip-name" title={t.name}>{t.name}</div>
            <div className="mpb-muted mpb-strip-meta">{t.kind} · {t.inserts.length} inserts</div>
            <input type="range" className="mpb-range mpb-fader" min={-40} max={6} step={0.5} value={t.volumeDb} title={`Volume ${t.volumeDb.toFixed(1)} dB`} onChange={(e) => api.updateTrack(t.id, { volumeDb: Number(e.target.value) })} onClick={(e) => e.stopPropagation()} />
            <div className="mpb-param-value">{t.volumeDb.toFixed(1)} dB</div>
            <input type="range" className="mpb-range" min={-1} max={1} step={0.05} value={t.pan} title={`Pan ${t.pan.toFixed(2)}`} onChange={(e) => api.updateTrack(t.id, { pan: Number(e.target.value) })} onClick={(e) => e.stopPropagation()} />
            <div className="mpb-row mpb-gap-xs">
              <button type="button" className={`mpb-btn mpb-btn-xs${t.mute ? ' is-on' : ''}`} onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { mute: !t.mute }); }}>M</button>
              <button type="button" className={`mpb-btn mpb-btn-xs${t.solo ? ' is-on' : ''}`} onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { solo: !t.solo }); }}>S</button>
            </div>
          </div>
        ))}
        <div className="mpb-strip mpb-strip-master">
          <div className="mpb-strip-color" style={{ background: '#ff2333' }} />
          <div className="mpb-strip-name">Master</div>
          <div className="mpb-muted mpb-strip-meta">Master bus</div>
          <input type="range" className="mpb-range mpb-fader" min={-24} max={6} step={0.5} value={p.master.volumeDb} title="Master volume" onChange={(e) => api.updateProject((pr) => ({ ...pr, master: { ...pr.master, volumeDb: Number(e.target.value) } }), 'Master volume')} />
          <div className="mpb-param-value">{p.master.volumeDb.toFixed(1)} dB</div>
          <label className="mpb-field mpb-field-col">Reverb return
            <input type="range" className="mpb-range" min={0} max={1} step={0.01} value={p.master.returnReverb} onChange={(e) => api.updateProject((pr) => ({ ...pr, master: { ...pr.master, returnReverb: Number(e.target.value) } }), 'Reverb return')} />
          </label>
          <label className="mpb-field mpb-field-col">Delay return
            <input type="range" className="mpb-range" min={0} max={1} step={0.01} value={p.master.returnDelay} onChange={(e) => api.updateProject((pr) => ({ ...pr, master: { ...pr.master, returnDelay: Number(e.target.value) } }), 'Delay return')} />
          </label>
        </div>
      </div>
    </section>
  );
}

export function StudioOneWorkspace({ api }: DawWorkspaceProps) {
  const p = api.project;
  const barLen = beatsPerBar(p);
  const endBeat = Math.max(16, Math.ceil(projectEndBeat(p) / barLen) * barLen);
  const beatW = 28;
  const track = api.selectedTrack;

  const addClip = () => {
    if (!track) { api.toast('Select a track first.', 'error'); return; }
    if (track.kind === 'bus') { api.toast('Select a MIDI or audio track.', 'error'); return; }
    const own = p.clips.filter((c) => c.trackId === track.id && (c.sessionSlot === null || c.sessionSlot === undefined));
    const start = own.length ? Math.ceil(Math.max(...own.map((c) => c.startBeat + c.lengthBeats)) / barLen) * barLen : 0;
    const clip = api.addClip({
      trackId: track.id, kind: track.kind === 'audio' ? 'audio' : 'midi', name: track.kind === 'audio' ? 'Audio Event' : 'MIDI Part',
      startBeat: start, lengthBeats: barLen, notes: [],
    });
    api.selectClip(clip.id, track.id);
    api.toast(`${clip.kind === 'audio' ? 'Audio event' : 'MIDI part'} added at bar ${Math.floor(start / barLen) + 1}.`, 'success');
  };

  return (
    <div className="mpb mpb-studioone">
      <div className="mpb-topbar">
        <span className="mpb-ws-tag">STUDIO ONE · ARRANGEMENT</span>
        <MiniTransport api={api} />
      </div>
      <div className="mpb-s1-main">
        <StudioOneBrowser api={api} />
        <div className="mpb-s1-center">
          <div className="mpb-row mpb-row-wrap">
            <button type="button" className="mpb-btn mpb-btn-sm" onClick={addClip}>+ MIDI part</button>
            <button type="button" className="mpb-btn mpb-btn-sm" disabled={!api.selectedClip} onClick={() => api.selectedClip && api.duplicateClip(api.selectedClip.id)}>Duplicate part</button>
            <button type="button" className="mpb-btn mpb-btn-sm mpb-btn-danger" disabled={!api.selectedClip} onClick={() => api.selectedClip && api.removeClip(api.selectedClip.id)}>Delete part</button>
            <span className="mpb-muted">Selected: {api.selectedClip ? `${api.selectedClip.name} · ${api.selectedClip.lengthBeats} beats` : 'none'}</span>
          </div>
          <section className="mpb-panel mpb-arrange-panel">
            <div className="mpb-panel-head">Arrangement</div>
            <div className="mpb-s1-arrange">
              <div className="mpb-s1-grid">
                <div className="mpb-s1-ruler" style={{ marginLeft: 96 }}>
                  {Array.from({ length: Math.ceil(endBeat / barLen) }, (_, i) => (
                    <span key={i} className="mpb-ruler-bar" style={{ left: i * barLen * beatW }}>{i + 1}</span>
                  ))}
                  {api.playheadBeat >= 0 && <span className="mpb-playhead" style={{ left: api.playheadBeat * beatW }} />}
                </div>
                {p.tracks.filter((t) => t.kind !== 'bus').map((t) => (
                  <div key={t.id} className={`mpb-lane${t.id === api.selectedTrackId ? ' is-sel' : ''}`}>
                    <div className="mpb-lane-head" onClick={() => api.selectTrack(t.id)}>
                      <span className="mpb-swatch" style={{ background: t.color }} />
                      <span className="mpb-lane-name">{t.name}</span>
                    </div>
                    <div className="mpb-lane-body" style={{ width: endBeat * beatW }} onClick={() => api.selectTrack(t.id)}>
                      {p.clips.filter((c) => c.trackId === t.id && (c.sessionSlot === null || c.sessionSlot === undefined)).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className={`mpb-clip${c.id === api.selectedClipId ? ' is-sel' : ''}${c.muted ? ' is-muted' : ''}`}
                          style={{ left: c.startBeat * beatW, width: Math.max(18, c.lengthBeats * beatW), background: `${t.color}33`, borderColor: t.color }}
                          title={`${c.name} · ${c.startBeat}–${c.startBeat + c.lengthBeats} beats`}
                          onClick={(e) => { e.stopPropagation(); api.selectClip(c.id, t.id); }}
                          onDoubleClick={(e) => { e.stopPropagation(); api.selectClip(c.id, t.id); if (c.kind === 'midi') api.openPianoRoll(c.id); }}
                        >
                          <span className="mpb-clip-name">{c.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                {api.playheadBeat >= 0 && <span className="mpb-playhead mpb-playhead-body" style={{ left: 96 + api.playheadBeat * beatW }} />}
              </div>
            </div>
          </section>
          <div className="mpb-s1-bottom">
            <StudioOnePattern api={api} />
            <StudioOneScratchpad api={api} />
          </div>
        </div>
      </div>
      <StudioOneConsole api={api} />
    </div>
  );
}

// =====================================================================
// REAPER WORKSPACE
// =====================================================================

function reaperOrder(tracks: MPTrack[]): { track: MPTrack; child: boolean }[] {
  const buses = tracks.filter((t) => t.kind === 'bus');
  const regular = tracks.filter((t) => t.kind !== 'bus');
  const out: { track: MPTrack; child: boolean }[] = [];
  const placed = new Set<string>();
  for (const b of buses) {
    out.push({ track: b, child: false });
    for (const r of regular) if (r.output === b.id) { out.push({ track: r, child: true }); placed.add(r.id); }
  }
  for (const r of regular) if (!placed.has(r.id)) out.push({ track: r, child: false });
  return out;
}

function ReaperRouting({ api }: { api: MusicProApi }) {
  const track = api.selectedTrack;
  const p = api.project;
  const buses = p.tracks.filter((t) => t.kind === 'bus');
  const dests = ['master', ...buses.map((b) => b.id)];
  const destName = (id: string) => id === 'master' ? 'Master' : (p.tracks.find((t) => t.id === id)?.name || 'Unknown bus');

  return (
    <section className="mpb-panel mpb-routing">
      <div className="mpb-panel-head">Routing Matrix &amp; Sends</div>
      {track ? (
        <>
          <div className="mpb-routing-summary">
            <span className="mpb-swatch" style={{ background: track.color }} />
            <strong>{track.name}</strong>
            <span className="mpb-arrow">→</span>
            <span>{destName(track.output)}</span>
            <span className="mpb-arrow">→</span>
            <span>Master</span>
            <span className="mpb-muted">· sends: reverb {Math.round((track.sends?.reverb || 0) * 100)}%, delay {Math.round((track.sends?.delay || 0) * 100)}%</span>
          </div>
          <div className="mpb-row mpb-row-wrap">
            <label className="mpb-field">Output
              <select className="mpb-input mpb-input-sm" value={track.output || 'master'} onChange={(e) => api.updateTrack(track.id, { output: e.target.value })}>
                <option value="master">Master</option>
                {buses.filter((b) => b.id !== track.id).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            <label className="mpb-field">Reverb send
              <input type="range" className="mpb-range" min={0} max={1} step={0.01} value={track.sends?.reverb || 0} onChange={(e) => api.updateTrack(track.id, { sends: { ...track.sends, reverb: Number(e.target.value) } })} />
            </label>
            <label className="mpb-field">Delay send
              <input type="range" className="mpb-range" min={0} max={1} step={0.01} value={track.sends?.delay || 0} onChange={(e) => api.updateTrack(track.id, { sends: { ...track.sends, delay: Number(e.target.value) } })} />
            </label>
          </div>
        </>
      ) : <Empty>Select a track to see its routing and sends.</Empty>}
      <div className="mpb-matrix-wrap">
        <table className="mpb-matrix">
          <thead>
            <tr>
              <th>Track</th>
              {dests.map((d) => <th key={d} title={destName(d)}>{destName(d)}</th>)}
            </tr>
          </thead>
          <tbody>
            {p.tracks.map((t) => (
              <tr key={t.id} className={t.id === api.selectedTrackId ? 'is-sel' : ''}>
                <td>
                  <button type="button" className="mpb-matrix-track" onClick={() => api.selectTrack(t.id)}>
                    <span className="mpb-swatch" style={{ background: t.color }} />{t.name}
                  </button>
                </td>
                {dests.map((d) => {
                  const disabled = d === t.id;
                  const active = (t.output || 'master') === d;
                  return (
                    <td key={d}>
                      <button
                        type="button"
                        className={`mpb-matrix-cell${active ? ' is-on' : ''}`}
                        disabled={disabled}
                        title={disabled ? 'A bus cannot route to itself' : `Route ${t.name} to ${destName(d)}`}
                        onClick={() => api.updateTrack(t.id, { output: d })}
                      >{active ? '●' : ''}</button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ReaperActions({ api }: { api: MusicProApi }) {
  const p = api.project;
  const selClip = p.clips.find((c) => c.id === api.selectedClipId) || null;
  const midiSel = selClip && selClip.kind === 'midi' ? selClip : null;

  const quantizeAll = () => {
    const snap = p.snap > 0 ? p.snap : 0.25;
    let count = 0;
    api.updateProject((proj) => ({
      ...proj,
      clips: proj.clips.map((c) => {
        if (c.kind !== 'midi' || !c.notes?.length) return c;
        return {
          ...c,
          notes: c.notes.map((n) => {
            count++;
            return { ...n, start: clampParam(snapBeat(n.start, snap), 0, Math.max(0, c.lengthBeats - 0.01)) };
          }),
        };
      }),
    }), `Quantize all MIDI to ${snap}`);
    api.toast(count ? `${count} MIDI notes quantized to ${snap} beat (grid step).` : 'No MIDI notes to quantize.', count ? 'success' : 'info');
  };

  const humanizeAll = () => {
    let count = 0;
    api.updateProject((proj) => ({
      ...proj,
      clips: proj.clips.map((c) => {
        if (c.kind !== 'midi' || !c.notes?.length) return c;
        return {
          ...c,
          notes: c.notes.map((n) => {
            count++;
            const jitter = (Math.random() - 0.5) * 0.05;
            const vJit = (Math.random() - 0.5) * 0.16;
            return {
              ...n,
              start: clampParam(n.start + jitter, 0, Math.max(0, c.lengthBeats - 0.01)),
              velocity: clampParam(n.velocity + vJit, 0.05, 1),
            };
          }),
        };
      }),
    }), 'Humanize all MIDI');
    api.toast(count ? `${count} MIDI notes humanized (±0.025 beat, ±0.08 velocity).` : 'No MIDI notes to humanize.', count ? 'success' : 'info');
  };

  const transpose = (delta: number) => {
    if (!midiSel) { api.toast('Select a MIDI region first.', 'error'); return; }
    if (midiSel.locked) { api.toast(`${midiSel.name} is locked.`, 'error'); return; }
    const notes = (midiSel.notes || []).map((n) => ({ ...n, pitch: clampParam(n.pitch + delta, 0, 127) }));
    api.replaceClipNotes(midiSel.id, notes, `Transpose ${delta > 0 ? '+' : ''}${delta} st`);
    api.toast(`${midiSel.name} transposed ${delta > 0 ? '+' : ''}${delta} semitones.`, 'success');
  };

  const addBus = () => {
    const count = p.tracks.filter((t) => t.kind === 'bus').length;
    const t = api.addTrack({ name: `Folder Bus ${count + 1}`, kind: 'bus' });
    api.selectTrack(t.id);
    api.toast(`${t.name} added. Route tracks into it from the routing matrix.`, 'success');
  };
  const loopToClip = () => {
    if (!selClip) return;
    api.updateProject((proj) => ({ ...proj, loopStart: selClip.startBeat, loopEnd: selClip.startBeat + selClip.lengthBeats, loopEnabled: true }), 'Loop to selected region');
    api.toast(`Loop set to ${selClip.startBeat}–${selClip.startBeat + selClip.lengthBeats} beats.`, 'success');
  };
  const duplicateSel = () => { if (selClip) { api.duplicateClip(selClip.id); api.toast(`${selClip.name} duplicated.`, 'success'); } };
  const deleteSel = () => { if (selClip) { api.removeClip(selClip.id); api.toast('Selected region deleted.', 'success'); } };

  return (
    <section className="mpb-panel mpb-actions">
      <div className="mpb-panel-head">Actions &amp; Macros</div>
      <div className="mpb-action-grid">
        <button type="button" className="mpb-btn mpb-btn-sm" onClick={quantizeAll} title="Quantize every MIDI note to the grid step (0.25 beat if snap is Off)">Quantize all MIDI</button>
        <button type="button" className="mpb-btn mpb-btn-sm" onClick={humanizeAll} title="Add small random timing and velocity changes to every MIDI note">Humanize all MIDI</button>
        <button type="button" className="mpb-btn mpb-btn-sm" disabled={!midiSel} onClick={() => transpose(12)}>Transpose +12 st</button>
        <button type="button" className="mpb-btn mpb-btn-sm" disabled={!midiSel} onClick={() => transpose(-12)}>Transpose −12 st</button>
        <button type="button" className="mpb-btn mpb-btn-sm" disabled={!selClip} onClick={duplicateSel}>Duplicate region</button>
        <button type="button" className="mpb-btn mpb-btn-sm" disabled={!selClip} onClick={loopToClip}>Loop to region</button>
        <button type="button" className="mpb-btn mpb-btn-sm mpb-btn-accent" onClick={addBus}>+ Folder bus</button>
        <button type="button" className="mpb-btn mpb-btn-sm mpb-btn-danger" disabled={!selClip} onClick={deleteSel}>Delete region</button>
      </div>
      <div className="mpb-muted">
        Target for transpose/duplicate/delete/loop: {selClip ? `${selClip.name}${selClip.kind === 'midi' ? ` (${selClip.notes?.length || 0} notes)` : ' (audio)'}` : 'no region selected'}. Actions edit project data immediately.
      </div>
    </section>
  );
}

function ReaperRegions({ api }: { api: MusicProApi }) {
  const p = api.project;
  const barLen = beatsPerBar(p);
  const clips = p.clips.filter((c) => c.sessionSlot === null || c.sessionSlot === undefined);
  const endBeat = Math.max(16, Math.ceil(projectEndBeat(p) / barLen) * barLen);
  const beatW = 12;
  return (
    <section className="mpb-panel mpb-regions">
      <div className="mpb-panel-head">Region Render Matrix</div>
      <div className="mpb-mini-timeline" style={{ width: endBeat * beatW + 4 }}>
        {clips.map((c) => {
          const track = p.tracks.find((t) => t.id === c.trackId);
          const top = Math.max(0, p.tracks.findIndex((t) => t.id === c.trackId));
          return (
            <button
              key={c.id}
              type="button"
              className={`mpb-mini-region${c.id === api.selectedClipId ? ' is-sel' : ''}`}
              style={{ left: c.startBeat * beatW, width: Math.max(6, c.lengthBeats * beatW), top: top * 7, background: track?.color || '#888' }}
              title={`${c.name} · ${track?.name || 'Track'}`}
              onClick={() => api.selectClip(c.id, c.trackId)}
            />
          );
        })}
        {api.playheadBeat >= 0 && <span className="mpb-playhead" style={{ left: api.playheadBeat * beatW }} />}
      </div>
      <div className="mpb-region-table-wrap">
        <table className="mpb-region-table">
          <thead><tr><th>Region</th><th>Track</th><th>Start</th><th>Length</th><th>Actions</th></tr></thead>
          <tbody>
            {clips.slice().sort((a, b) => a.startBeat - b.startBeat).map((c) => {
              const track = p.tracks.find((t) => t.id === c.trackId);
              return (
                <tr key={c.id} className={c.id === api.selectedClipId ? 'is-sel' : ''}>
                  <td><span className="mpb-swatch" style={{ background: track?.color || '#888' }} />{c.name}{c.kind === 'audio' ? ' (audio)' : ''}</td>
                  <td>{track?.name || '—'}</td>
                  <td>{fmtBeat(c.startBeat, barLen)}</td>
                  <td>{c.lengthBeats} beats</td>
                  <td className="mpb-region-actions">
                    <button type="button" className="mpb-btn mpb-btn-xs" onClick={() => api.selectClip(c.id, c.trackId)}>Select</button>
                    {c.kind === 'midi' && (
                      <button type="button" className="mpb-btn mpb-btn-xs mpb-btn-accent" title="Open this region in the Piano Roll" onClick={() => { api.selectClip(c.id, c.trackId); api.openPianoRoll(c.id); }}>Open MIDI</button>
                    )}
                  </td>
                </tr>
              );
            })}
            {clips.length === 0 && <tr><td colSpan={5}><div className="mpb-empty">No arrangement regions yet.</div></td></tr>}
          </tbody>
        </table>
      </div>
      <div className="mpb-muted">Render matrix lists arrangement regions. Use Mixdown / Stem export in the Mastering tab for WAV renders.</div>
    </section>
  );
}

export function ReaperWorkspace({ api }: DawWorkspaceProps) {
  const p = api.project;
  const track = api.selectedTrack;
  const order = reaperOrder(p.tracks);
  const buses = p.tracks.filter((t) => t.kind === 'bus');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const isHidden = (row: { track: MPTrack; child: boolean }) => row.child && Boolean(collapsed[p.tracks.find((t) => t.kind === 'bus' && t.id === row.track.output)?.id || '']);

  return (
    <div className="mpb mpb-reaper">
      <div className="mpb-topbar">
        <span className="mpb-ws-tag">REAPER · COMPACT</span>
        <MiniTransport api={api} />
        <button type="button" className="mpb-btn mpb-btn-xs" onClick={() => { const t = api.addTrack({ name: `Track ${p.tracks.filter((x) => x.kind !== 'bus').length + 1}`, kind: 'midi' }); api.selectTrack(t.id); api.toast(`${t.name} added.`, 'success'); }}>+ Track</button>
      </div>
      <div className="mpb-reaper-grid">
        <div className="mpb-reaper-left">
          <section className="mpb-panel mpb-reaper-tracks">
            <div className="mpb-panel-head">Tracks — folders and routing <span className="mpb-muted">({buses.length} folder {buses.length === 1 ? 'bus' : 'buses'})</span></div>
            {order.map((row) => {
              const t = row.track;
              if (isHidden(row)) return null;
              const isBus = t.kind === 'bus';
              return (
                <div key={t.id} className={`mpb-reaper-row${t.id === api.selectedTrackId ? ' is-sel' : ''}${row.child ? ' is-child' : ''}`}>
                  {isBus && (
                    <button type="button" className="mpb-folder-toggle" title={collapsed[t.id] ? 'Show tracks in folder' : 'Collapse folder'} onClick={() => setCollapsed((c) => ({ ...c, [t.id]: !c[t.id] }))}>
                      {collapsed[t.id] ? '▸' : '▾'}
                    </button>
                  )}
                  {row.child && <span className="mpb-tree-branch" aria-hidden="true">└</span>}
                  <span className="mpb-swatch" style={{ background: t.color }} />
                  <button type="button" className="mpb-reaper-name" title={t.name} onClick={() => api.selectTrack(t.id)}>
                    {t.name}
                    <span className="mpb-muted">{isBus ? 'folder bus' : t.kind}</span>
                  </button>
                  <input type="range" className="mpb-range mpb-range-vol" min={-40} max={6} step={0.5} value={t.volumeDb} title={`Volume ${t.volumeDb.toFixed(1)} dB`} onChange={(e) => api.updateTrack(t.id, { volumeDb: Number(e.target.value) })} />
                  <span className="mpb-param-value mpb-reaper-db">{t.volumeDb.toFixed(1)}</span>
                  <input type="range" className="mpb-range mpb-range-pan" min={-1} max={1} step={0.05} value={t.pan} title={`Pan ${t.pan.toFixed(2)}`} onChange={(e) => api.updateTrack(t.id, { pan: Number(e.target.value) })} />
                  <div className="mpb-reaper-btns">
                    <button type="button" className={`mpb-mini-toggle${t.mute ? ' is-on' : ''}`} title="Mute" onClick={() => api.updateTrack(t.id, { mute: !t.mute })}>M</button>
                    <button type="button" className={`mpb-mini-toggle${t.solo ? ' is-on' : ''}`} title="Solo" onClick={() => api.updateTrack(t.id, { solo: !t.solo })}>S</button>
                    <button type="button" className={`mpb-mini-toggle mpb-rec${t.arm ? ' is-on' : ''}`} title="Record arm" disabled={isBus} onClick={() => api.updateTrack(t.id, { arm: !t.arm })}>R</button>
                  </div>
                </div>
              );
            })}
          </section>
          <section className="mpb-panel">
            <div className="mpb-panel-head">FX Chain — {track ? track.name : 'no track selected'}</div>
            <FxChain api={api} track={track} />
          </section>
        </div>
        <div className="mpb-reaper-right">
          <ReaperRouting api={api} />
          <ReaperActions api={api} />
        </div>
      </div>
      <ReaperRegions api={api} />
    </div>
  );
}
