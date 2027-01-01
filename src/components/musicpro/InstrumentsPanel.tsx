import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Layers, Music2, Play, Plus, RotateCcw, Search, SlidersHorizontal, Volume2 } from 'lucide-react';
import type { MusicProApi } from './shared';
import {
  INSTRUMENT_CATEGORIES, INSTRUMENT_PRESETS, type InstrumentPreset,
} from '../../lib/musicPro/instruments';
import { MP_COLORS, type MPEngineId, type MPTrack } from '../../lib/musicPro/types';
import '../../styles/musicpro-instruments.css';

type ParamValue = number | string | boolean;

const ENGINE_LABELS: Record<MPEngineId, string> = {
  analog: 'Analog',
  fm: 'FM',
  wavetable: 'Wavetable',
  additive: 'Additive',
  physical: 'Physical',
  granular: 'Granular',
  sampler: 'Sampler',
  drum: 'Drum machine',
};

const WAVE_OPTIONS = ['sawtooth', 'square', 'triangle', 'sine'];
const WHITE_KEYS = [
  { label: 'C4', pitch: 60 }, { label: 'D4', pitch: 62 }, { label: 'E4', pitch: 64 }, { label: 'F4', pitch: 65 },
  { label: 'G4', pitch: 67 }, { label: 'A4', pitch: 69 }, { label: 'B4', pitch: 71 }, { label: 'C5', pitch: 72 },
];
const BLACK_KEYS = [
  { label: 'C#4', pitch: 61, afterWhite: 0 }, { label: 'D#4', pitch: 63, afterWhite: 1 },
  { label: 'F#4', pitch: 66, afterWhite: 3 }, { label: 'G#4', pitch: 68, afterWhite: 4 },
  { label: 'A#4', pitch: 70, afterWhite: 5 },
];

function isEngine(v: string): v is MPEngineId {
  return v in ENGINE_LABELS;
}

function paramRange(key: string, value: number): { min: number; max: number; step: number; unit: string } {
  const k = key.toLowerCase();
  if (/^h[1-9]$/.test(k)) return { min: 0, max: 1.5, step: 0.01, unit: '' };
  if (k === 'cutoff') return { min: 60, max: 16000, step: 10, unit: 'Hz' };
  if (k === 'brightness' || k === 'tonehz' || k === 'tone') return { min: 100, max: 14000, step: 50, unit: 'Hz' };
  if (k === 'resonance' || k === 'q') return { min: 0.1, max: 15, step: 0.1, unit: '' };
  if (k === 'ratio') return { min: 0.25, max: 8, step: 0.05, unit: '' };
  if (k === 'index') return { min: 0, max: 10, step: 0.05, unit: '' };
  if (k === 'detune') return { min: 0, max: 60, step: 0.5, unit: 'ct' };
  if (k === 'tune') return { min: -24, max: 24, step: 0.5, unit: 'st' };
  if (k === 'lforate') return { min: 0.05, max: 20, step: 0.05, unit: 'Hz' };
  if (k === 'attack' || k === 'decay' || k === 'release' || k === 'indexdecay' || k === 'moddecay') return { min: 0.001, max: 3, step: 0.005, unit: 's' };
  if (k === 'grainms') return { min: 5, max: 300, step: 1, unit: 'ms' };
  if (k === 'density') return { min: 1, max: 120, step: 1, unit: '' };
  if (k === 'startsec') return { min: 0, max: 30, step: 0.05, unit: 's' };
  if (k === 'sustain') return { min: 0, max: 1, step: 0.01, unit: '' };
  if (k === 'spread') return { min: 0, max: 2.5, step: 0.05, unit: '' };
  if (['mix', 'sub', 'noise', 'envamount', 'morph', 'lfodepth', 'glide', 'vibrato', 'perc', 'damping', 'gain', 'punch'].includes(k)) {
    return { min: 0, max: 1.5, step: 0.01, unit: '' };
  }
  if (value <= 1 && value >= 0) return { min: 0, max: 1, step: 0.01, unit: '' };
  if (value < 0) return { min: -48, max: 48, step: 0.5, unit: '' };
  return { min: 0, max: Math.max(2, Math.ceil(value * 2 * 10) / 10), step: 0.01, unit: '' };
}

function prettyKey(key: string): string {
  return key.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

function formatValue(key: string, value: ParamValue): string {
  if (typeof value === 'number') {
    if (key === 'cutoff' || key === 'brightness' || key === 'toneHz' || key === 'tone') return `${Math.round(value)} Hz`;
    if (key === 'attack' || key === 'decay' || key === 'release') return `${value.toFixed(3)} s`;
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
  }
  return String(value);
}

function makeInstrument(preset: InstrumentPreset, params: Record<string, ParamValue>) {
  const sampleAssetId = typeof params.sampleAssetId === 'string' && params.sampleAssetId ? params.sampleAssetId : null;
  return {
    engine: preset.engine,
    presetId: preset.id,
    name: preset.name,
    params: { ...params },
    ...(preset.engine === 'sampler' ? { sampleAssetId } : {}),
  };
}

export default function InstrumentsPanel({ api }: { api: MusicProApi }) {
  const [search, setSearch] = useState('');
  const [engineFilter, setEngineFilter] = useState<'all' | MPEngineId>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [selectedId, setSelectedId] = useState<string>(INSTRUMENT_PRESETS[0]?.id || '');
  const [draftParams, setDraftParams] = useState<Record<string, ParamValue>>({ ...(INSTRUMENT_PRESETS[0]?.params || {}) });
  const [targetTrackId, setTargetTrackId] = useState<string>('');
  const [activePitch, setActivePitch] = useState<number | null>(null);
  const [lastAction, setLastAction] = useState('');
  const keyTimer = useRef<number | null>(null);

  const regularTracks = useMemo(() => api.project.tracks.filter((t) => t.kind !== 'bus'), [api.project.tracks]);

  // Sync the assign target with the globally selected track when it is a regular track.
  useEffect(() => {
    if (api.selectedTrackId && regularTracks.some((t) => t.id === api.selectedTrackId)) {
      setTargetTrackId(api.selectedTrackId);
    } else if (!targetTrackId || !regularTracks.some((t) => t.id === targetTrackId)) {
      setTargetTrackId(regularTracks[0]?.id || '');
    }
  }, [api.selectedTrackId, regularTracks, targetTrackId]);

  useEffect(() => () => { if (keyTimer.current !== null) window.clearTimeout(keyTimer.current); }, []);

  const presets = INSTRUMENT_PRESETS;
  const engines = useMemo(() => [...new Set(presets.map((p) => p.engine))] as MPEngineId[], [presets]);
  const representedCategories = useMemo(() => {
    const present = new Set(presets.map((p) => p.category));
    const ordered = INSTRUMENT_CATEGORIES.filter((c) => present.has(c));
    for (const c of present) if (!ordered.includes(c)) ordered.push(c);
    return ordered;
  }, [presets]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return presets.filter((p) => {
      if (engineFilter !== 'all' && p.engine !== engineFilter) return false;
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return [p.name, p.category, p.description, p.engine, ...p.tags].join(' ').toLowerCase().includes(q);
    });
  }, [presets, search, engineFilter, categoryFilter]);

  const selectedPreset = presets.find((p) => p.id === selectedId) || null;
  const selectedIndex = selectedPreset ? presets.findIndex((p) => p.id === selectedPreset.id) : 0;
  const selectedTrack = api.selectedTrack;
  const selectedInstrument = selectedTrack?.instrument || null;
  const audioAssets = useMemo(
    () => (api.libraryAssets || []).filter((a) => a && a.id && (
      String(a.mime || a.mimeType || a.type || '').toLowerCase().includes('audio')
      || String(a.kind || '').toLowerCase() === 'audio'
      || /\.(wav|mp3|ogg|flac|m4a|aac|webm)$/i.test(String(a.name || a.filename || ''))
    )),
    [api.libraryAssets],
  );

  const pickPreset = (p: InstrumentPreset) => {
    setSelectedId(p.id);
    setDraftParams({ ...p.params });
    setLastAction('');
  };

  const setParam = (key: string, value: ParamValue) => {
    setDraftParams((prev) => ({ ...prev, [key]: value }));
    setLastAction('');
  };

  const audition = (preset: InstrumentPreset, params: Record<string, ParamValue>) => {
    if (preset.engine === 'sampler' && !params.sampleAssetId) {
      api.toast('Load an audio asset into the sampler before auditioning.', 'info');
      return;
    }
    try {
      api.engine.auditionInstrument({ ...preset, params }, 60, 0.75, 0.85);
    } catch (e: any) {
      api.toast(e?.message || 'Audio preview could not start.', 'error');
    }
  };

  const assignToTrack = () => {
    if (!selectedPreset) return;
    const track = regularTracks.find((t) => t.id === targetTrackId);
    if (!track) {
      api.toast('Select a target track first.', 'error');
      return;
    }
    if (selectedPreset.engine === 'sampler' && !draftParams.sampleAssetId) {
      api.toast('The sampler has no audio asset yet. Choose one in the sampler settings.', 'info');
    }
    api.updateTrack(track.id, { instrument: makeInstrument(selectedPreset, draftParams) });
    api.selectTrack(track.id);
    setLastAction(`Assigned ${selectedPreset.name} to ${track.name}.`);
    api.toast(`Assigned ${selectedPreset.name} to ${track.name}.`, 'success');
  };

  const createTrack = () => {
    if (!selectedPreset) return;
    const created = api.addTrack({
      name: selectedPreset.name,
      kind: selectedPreset.engine === 'drum' ? 'drum' : 'midi',
      instrument: makeInstrument(selectedPreset, draftParams),
      volumeDb: -6,
      pan: 0,
      mute: false,
      solo: false,
      arm: false,
      monitor: false,
      sends: { reverb: 0.12, delay: 0 },
      inserts: [],
      output: 'master',
      color: MP_COLORS[Math.max(0, selectedIndex) % MP_COLORS.length],
    });
    if (created) {
      api.selectTrack(created.id);
      setTargetTrackId(created.id);
      setLastAction(`Created track "${selectedPreset.name}".`);
      api.toast(`Created track "${selectedPreset.name}".`, 'success');
    }
  };

  const hitKey = (pitch: number) => {
    if (!selectedTrack) { api.toast('Select a track first.', 'info'); return; }
    if (!selectedInstrument) { api.toast(`Track "${selectedTrack.name}" has no instrument. Assign one first.`, 'info'); return; }
    setActivePitch(pitch);
    if (keyTimer.current !== null) window.clearTimeout(keyTimer.current);
    keyTimer.current = window.setTimeout(() => setActivePitch(null), 170);
    try {
      api.previewNote(selectedTrack.id, pitch, 0.85);
    } catch (e: any) {
      api.toast(e?.message || 'Note preview could not start.', 'error');
    }
  };

  const updateSelectedTrackParam = (track: MPTrack, key: string, value: ParamValue) => {
    const inst = track.instrument;
    if (!inst) return;
    const nextParams = { ...inst.params, [key]: value };
    api.updateTrack(track.id, {
      instrument: {
        ...inst,
        params: nextParams,
        ...(key === 'sampleAssetId' && inst.engine === 'sampler' ? { sampleAssetId: typeof value === 'string' && value ? value : null } : {}),
      },
    });
  };

  const selectedMidiClip = useMemo(() => {
    if (api.selectedClip?.kind === 'midi') return api.selectedClip;
    if (!selectedTrack) return null;
    return api.project.clips.find((c) => c.trackId === selectedTrack.id && c.kind === 'midi') || null;
  }, [api.selectedClip, api.project.clips, selectedTrack]);

  const draftEntries = selectedPreset
    ? Object.entries(draftParams).filter(([k]) => !(selectedPreset.engine === 'sampler' && k === 'sampleAssetId'))
    : [];

  return (
    <div className="mpi-panel">
      <div className="mpi-head">
        <div className="mpi-title">
          <span className="mpi-title-icon"><SlidersHorizontal size={18} /></span>
          <div>
            <h2>Instruments</h2>
            <p>Real Web Audio sound engines. Audition a preset, shape its parameters, then assign it to a track.</p>
          </div>
        </div>
        <div className="mpi-stats">
          <span><strong>{presets.length}</strong> presets</span>
          <span><strong>{engines.length}</strong> engines</span>
          <span><strong>{representedCategories.length}</strong> categories</span>
        </div>
      </div>

      <div className="mpi-layout">
        <section className="mpi-library">
          <div className="mpi-search">
            <Search size={15} />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search presets, tags, engines…"
              aria-label="Search instrument presets"
            />
            {search && <button type="button" className="mpi-clear" onClick={() => setSearch('')}>Clear</button>}
          </div>
          <div className="mpi-engines" role="tablist" aria-label="Filter by engine">
            <button
              type="button"
              className={`mpi-chip ${engineFilter === 'all' ? 'active' : ''}`}
              onClick={() => setEngineFilter('all')}
            >
              All <em>{presets.length}</em>
            </button>
            {engines.map((eng) => (
              <button
                key={eng}
                type="button"
                className={`mpi-chip ${engineFilter === eng ? 'active' : ''}`}
                onClick={() => setEngineFilter(eng)}
              >
                {ENGINE_LABELS[eng] || eng} <em>{presets.filter((p) => p.engine === eng).length}</em>
              </button>
            ))}
          </div>
          <div className="mpi-filter-row">
            <label>
              Category
              <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                <option value="all">All categories</option>
                {representedCategories.map((cat) => (
                  <option key={cat} value={cat}>{cat} ({presets.filter((p) => p.category === cat).length})</option>
                ))}
              </select>
            </label>
            <span className="mpi-count">{filtered.length} of {presets.length} presets</span>
          </div>
          <div className="mpi-list" role="listbox" aria-label="Instrument presets">
            {filtered.length === 0 && (
              <div className="mpi-empty">
                No preset matches this search and filter. Try another engine or clear the search.
              </div>
            )}
            {filtered.map((p) => {
              const active = p.id === selectedId;
              return (
                <div key={p.id} className={`mpi-item ${active ? 'active' : ''}`}>
                  <button
                    type="button"
                    className="mpi-item-main"
                    onClick={() => pickPreset(p)}
                    role="option"
                    aria-selected={active}
                  >
                    <span className="mpi-item-name">{p.name}</span>
                    <span className="mpi-item-meta">
                      <span className="mpi-badge">{ENGINE_LABELS[p.engine] || p.engine}</span>
                      <span>{p.category}</span>
                      <span className="mpi-tags">{p.tags.slice(0, 3).join(' · ')}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="mpi-item-play"
                    title={`Audition ${p.name}`}
                    aria-label={`Audition ${p.name}`}
                    onClick={(e) => { e.stopPropagation(); pickPreset(p); audition(p, p.params); }}
                  >
                    <Play size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        <section className="mpi-detail">
          {!selectedPreset ? (
            <div className="mpi-empty">Choose a preset from the library to see its parameters.</div>
          ) : (
            <>
              <div className="mpi-detail-head">
                <div>
                  <div className="mpi-detail-badges">
                    <span className="mpi-badge">{ENGINE_LABELS[selectedPreset.engine] || selectedPreset.engine}</span>
                    <span className="mpi-badge ghost">{selectedPreset.category}</span>
                  </div>
                  <h3>{selectedPreset.name}</h3>
                  <p>{selectedPreset.description}</p>
                </div>
                <div className="mpi-detail-actions">
                  <button
                    type="button"
                    className="mpi-btn primary"
                    onClick={() => audition(selectedPreset, draftParams)}
                  >
                    <Play size={14} /> Audition edits
                  </button>
                  <button
                    type="button"
                    className="mpi-btn"
                    title="Reset parameters to preset defaults"
                    onClick={() => { setDraftParams({ ...selectedPreset.params }); setLastAction(''); }}
                  >
                    <RotateCcw size={14} /> Reset
                  </button>
                </div>
              </div>

              {selectedPreset.engine === 'sampler' && (
                <div className="mpi-sampler">
                  <label htmlFor="mpi-sample-asset">Sampler audio asset</label>
                  <select
                    id="mpi-sample-asset"
                    value={typeof draftParams.sampleAssetId === 'string' ? draftParams.sampleAssetId : ''}
                    onChange={(e) => setParam('sampleAssetId', e.target.value)}
                  >
                    <option value="">— No audio asset loaded —</option>
                    {audioAssets.map((a: any) => (
                      <option key={a.id} value={a.id}>{a.name || a.title || a.id}</option>
                    ))}
                  </select>
                  <p>
                    {audioAssets.length === 0
                      ? 'No audio assets are in the library yet. Upload audio in Sound Library, then come back and select it.'
                      : 'The sampler plays the selected library audio asset chromatically. Set the root tuning with Tune and start offset with Start.'}
                  </p>
                </div>
              )}

              <div className="mpi-params">
                {draftEntries.length === 0 && <div className="mpi-empty">This preset has no editable parameters.</div>}
                {draftEntries.map(([key, value]) => {
                  if (typeof value === 'boolean') {
                    return (
                      <label key={key} className="mpi-param toggle">
                        <span className="mpi-param-label">{prettyKey(key)}</span>
                        <input
                          type="checkbox"
                          checked={value}
                          onChange={(e) => setParam(key, e.target.checked)}
                        />
                        <span className="mpi-param-value">{value ? 'On' : 'Off'}</span>
                      </label>
                    );
                  }
                  if (typeof value === 'string') {
                    let options: string[] | null = null;
                    if (key === 'wave1' || key === 'wave2') options = WAVE_OPTIONS;
                    else if (key === 'mode') options = ['pluck', 'mallet', 'stretch'];
                    return (
                      <label key={key} className="mpi-param">
                        <span className="mpi-param-label">{prettyKey(key)}</span>
                        {options ? (
                          <select value={value} onChange={(e) => setParam(key, e.target.value)}>
                            {options.map((o) => <option key={o} value={o}>{o}</option>)}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={value}
                            onChange={(e) => setParam(key, e.target.value)}
                          />
                        )}
                        <span className="mpi-param-value">{options ? value : 'text'}</span>
                      </label>
                    );
                  }
                  const bounds = paramRange(key, value);
                  const min = Math.min(bounds.min, value);
                  const max = Math.max(bounds.max, value);
                  return (
                    <label key={key} className="mpi-param">
                      <span className="mpi-param-label">{prettyKey(key)}</span>
                      <input
                        type="range"
                        min={min}
                        max={max}
                        step={bounds.step}
                        value={value}
                        onChange={(e) => setParam(key, Number(e.target.value))}
                        aria-label={`${selectedPreset.name} ${key}`}
                      />
                      <span className="mpi-param-value">{formatValue(key, value)}{bounds.unit ? ` ${bounds.unit}` : ''}</span>
                    </label>
                  );
                })}
              </div>

              <div className="mpi-assign">
                <div className="mpi-assign-row">
                  <label htmlFor="mpi-target-track">Target track</label>
                  <select
                    id="mpi-target-track"
                    value={targetTrackId}
                    onChange={(e) => setTargetTrackId(e.target.value)}
                  >
                    {regularTracks.length === 0 && <option value="">No tracks yet</option>}
                    {regularTracks.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}{t.instrument ? ` (${t.instrument.name})` : ''}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="mpi-btn primary"
                    onClick={assignToTrack}
                    disabled={!targetTrackId}
                  >
                    <Check size={14} /> Assign to selected track
                  </button>
                  <button type="button" className="mpi-btn" onClick={createTrack}>
                    <Plus size={14} /> Create track with this instrument
                  </button>
                </div>
                {lastAction && <div className="mpi-last-action"><Check size={13} /> {lastAction}</div>}
              </div>
            </>
          )}
        </section>
      </div>

      <section className="mpi-track-card">
        <div className="mpi-track-head">
          <div className="mpi-track-title">
            <Volume2 size={16} />
            <h3>Selected track instrument</h3>
            {selectedTrack
              ? <span className="mpi-track-name">{selectedTrack.name}</span>
              : <span className="mpi-track-name muted">No track selected</span>}
          </div>
          {selectedMidiClip && (
            <button type="button" className="mpi-btn" onClick={() => api.openPianoRoll(selectedMidiClip.id)}>
              <Music2 size={14} /> Open piano roll
            </button>
          )}
        </div>

        {!selectedTrack && (
          <div className="mpi-empty">Select a track in the DAW, or assign a preset above to start.</div>
        )}

        {selectedTrack && !selectedInstrument && (
          <div className="mpi-empty">
            <Layers size={16} /> Track &ldquo;{selectedTrack.name}&rdquo; is a {selectedTrack.kind === 'bus' ? 'bus' : selectedTrack.kind === 'audio' ? 'audio' : selectedTrack.kind} track and has no instrument. Choose a preset above and assign it to add one.
          </div>
        )}

        {selectedTrack && selectedInstrument && (
          <div className="mpi-track-body">
            <div className="mpi-track-params">
              <div className="mpi-track-meta">
                <span className="mpi-badge">{ENGINE_LABELS[selectedInstrument.engine] || selectedInstrument.engine}</span>
                <strong>{selectedInstrument.name}</strong>
                <span className="mpi-preset-id">{selectedInstrument.presetId}</span>
              </div>
              {Object.entries(selectedInstrument.params).filter(([, v]) => typeof v === 'number').map(([key, raw]) => {
                const value = raw as number;
                const bounds = paramRange(key, value);
                return (
                  <label key={key} className="mpi-param">
                    <span className="mpi-param-label">{prettyKey(key)}</span>
                    <input
                      type="range"
                      min={Math.min(bounds.min, value)}
                      max={Math.max(bounds.max, value)}
                      step={bounds.step}
                      value={value}
                      onChange={(e) => updateSelectedTrackParam(selectedTrack, key, Number(e.target.value))}
                      aria-label={`${selectedTrack.name} ${key}`}
                    />
                    <span className="mpi-param-value">{formatValue(key, value)}{bounds.unit ? ` ${bounds.unit}` : ''}</span>
                  </label>
                );
              })}
              {selectedInstrument.engine === 'sampler' && (
                <label className="mpi-param">
                  <span className="mpi-param-label">sample asset</span>
                  <select
                    value={typeof selectedInstrument.params.sampleAssetId === 'string' ? selectedInstrument.params.sampleAssetId : (selectedInstrument.sampleAssetId || '')}
                    onChange={(e) => updateSelectedTrackParam(selectedTrack, 'sampleAssetId', e.target.value)}
                    aria-label={`${selectedTrack.name} sampler audio asset`}
                  >
                    <option value="">— No audio asset loaded —</option>
                    {audioAssets.map((a: any) => (
                      <option key={a.id} value={a.id}>{a.name || a.title || a.id}</option>
                    ))}
                  </select>
                  <span className="mpi-param-value" />
                </label>
              )}
              {Object.entries(selectedInstrument.params).filter(([, v]) => typeof v !== 'number').length > 0 && (
                <div className="mpi-track-flags">
                  {Object.entries(selectedInstrument.params).filter(([k, v]) => typeof v !== 'number' && !(selectedInstrument.engine === 'sampler' && k === 'sampleAssetId')).map(([k, v]) => (
                    <span key={k} className="mpi-flag">{k}: {String(v)}</span>
                  ))}
                </div>
              )}
            </div>

            <div className="mpi-keyboard-wrap">
              <div className="mpi-keyboard-head">
                <span>Play the selected track (C4 – C5)</span>
                <button
                  type="button"
                  className="mpi-btn"
                  onClick={() => {
                    try { api.previewNote(selectedTrack.id, 60, 0.85); } catch (e: any) { api.toast(e?.message || 'Note preview could not start.', 'error'); }
                  }}
                >
                  <Play size={13} /> Play C4
                </button>
              </div>
              <div className="mpi-keyboard" role="group" aria-label="Playable keyboard for selected track">
                <div className="mpi-white-keys">
                  {WHITE_KEYS.map((k) => (
                    <button
                      key={k.pitch}
                      type="button"
                      className={`mpi-key white ${activePitch === k.pitch ? 'active' : ''}`}
                      onPointerDown={() => hitKey(k.pitch)}
                      aria-label={`Play ${k.label}`}
                    >
                      <span>{k.label}</span>
                    </button>
                  ))}
                </div>
                {BLACK_KEYS.map((k) => (
                  <button
                    key={k.pitch}
                    type="button"
                    className={`mpi-key black ${activePitch === k.pitch ? 'active' : ''}`}
                    style={{ left: `calc(${(k.afterWhite + 1) * 12.5}% - 3.4%)` }}
                    onPointerDown={() => hitKey(k.pitch)}
                    aria-label={`Play ${k.label}`}
                  >
                    <span>{k.label}</span>
                  </button>
                ))}
              </div>
              <p className="mpi-hint">
                Click a key to preview through the real track instrument. Notes play at full velocity through the monitor bus.
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
