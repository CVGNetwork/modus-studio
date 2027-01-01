// MODUS Music Studio Pro — Workspaces A: FL Studio, Ableton Live, Logic Pro.
// Every control is wired to the shared project model and engine through MusicProApi.

import { useMemo, useState } from 'react';
import type { DawWorkspaceProps, MusicProApi } from './shared';
import { BUILTIN_PLUGINS, defaultParams, type MusicParamDef, type MusicPluginManifest } from '../../lib/musicPro/effects';
import { INSTRUMENT_PRESETS, instrumentPresetById } from '../../lib/musicPro/instruments';
import { mpUid, emptyEffect, type MPNote, type MPTrack, type MPClip, type MPEffectInstance } from '../../lib/musicPro/types';
import '../../styles/musicpro-workspaces-a.css';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const fmt = (v: number, unit = '') => `${Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)}${unit}`;

function allPlugins(api: MusicProApi): MusicPluginManifest[] {
  const out = [...BUILTIN_PLUGINS];
  for (const p of api.plugins || []) if (p && p.id && !out.some((x) => x.id === p.id)) out.push(p);
  for (const p of api.installedPlugins || []) if (p && p.id && !out.some((x) => x.id === p.id)) out.push(p);
  return out;
}

function pluginFor(api: MusicProApi, id: string): MusicPluginManifest | undefined {
  return allPlugins(api).find((p) => p.id === id);
}

function numericDefs(plugin: MusicPluginManifest | undefined): MusicParamDef[] {
  if (!plugin) return [];
  return plugin.params.filter((p) => (p.kind === 'range' || p.kind === undefined) && typeof p.default === 'number' && p.min !== undefined && p.max !== undefined);
}

function Knob({ label, value, min, max, step = 0.01, unit = '', onChange, size = 'md' }: {
  label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void; size?: 'sm' | 'md' | 'lg';
}) {
  const safe = Number.isFinite(value) ? value : min;
  const pct = clamp((safe - min) / Math.max(0.0001, max - min), 0, 1) * 100;
  return (
    <label className={`mpwa-knob mpwa-knob-${size}`}>
      <span className="mpwa-knob-label">{label}</span>
      <span className="mpwa-knob-track" style={{ ['--mpwa-fill' as any]: `${pct}%` }}>
        <input type="range" min={min} max={max} step={step} value={safe} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
      </span>
      <span className="mpwa-knob-val">{fmt(safe, unit)}</span>
    </label>
  );
}

function trackIcon(t: MPTrack): string {
  if (t.kind === 'drum') return '◉';
  if (t.kind === 'audio') return '∿';
  if (t.kind === 'bus') return '⊞';
  const e = t.instrument?.engine;
  return e === 'fm' ? '◈' : e === 'wavetable' ? '≋' : e === 'sampler' ? '▣' : '♪';
}

/** A short real MIDI pattern used when adding a new session clip. */
function defaultClipNotes(track: MPTrack, lengthBeats: number): MPNote[] {
  const n = (pitch: number, start: number, length: number, velocity = 0.82): MPNote => ({ id: mpUid('n'), pitch, start, length, velocity });
  if (track.kind === 'drum' || track.instrument?.engine === 'drum') {
    return [n(36, 0, 0.25, 1), n(42, 0.5, 0.2, 0.6), n(38, 1, 0.25, 0.9), n(42, 1.5, 0.2, 0.55), n(36, 2, 0.25, 0.94), n(42, 2.5, 0.2, 0.6), n(38, 3, 0.25, 0.9), n(46, 3.5, 0.2, 0.6)].filter((x) => x.start < lengthBeats);
  }
  const root = 57;
  const len = Math.max(0.25, lengthBeats / 8);
  const pitches = [root, root + 3, root + 7, root + 10, root + 7, root + 3, root + 12, root + 7];
  const out: MPNote[] = [];
  for (let i = 0; i < lengthBeats / 0.5; i++) out.push(n(pitches[i % pitches.length], i * 0.5, len, i % 4 === 0 ? 0.86 : 0.7));
  return out;
}

function addEffectToTrack(api: MusicProApi, track: MPTrack, plugin: MusicPluginManifest) {
  const fx: MPEffectInstance = emptyEffect(mpUid('fx'), plugin.name, plugin.id, defaultParams(plugin));
  api.updateTrack(track.id, { inserts: [...track.inserts, fx] });
  api.toast(`Added ${plugin.name} to ${track.name}.`, 'success');
}

// ============================================================================
// 1. FL Studio — Channel Rack, step sequencer, Playlist, mini Mixer
// ============================================================================
export function FLWorkspace({ api }: DawWorkspaceProps) {
  const p = api.project;
  const tracks = p.tracks;
  const sel = api.selectedTrack || tracks.find((t) => t.kind !== 'bus') || tracks[0] || null;
  const [addFxId, setAddFxId] = useState('');

  const arrangementClips = useMemo(() => p.clips.filter((c) => c.sessionSlot === null || c.sessionSlot === undefined), [p.clips]);
  const totalBeats = useMemo(() => {
    let maxEnd = 16;
    for (const c of arrangementClips) maxEnd = Math.max(maxEnd, c.startBeat + c.lengthBeats);
    return Math.ceil(maxEnd / 4) * 4;
  }, [arrangementClips]);
  const bars = Math.ceil(totalBeats / 4);

  const patternClip: MPClip | null = sel
    ? (p.clips.find((c) => c.id === api.selectedClipId && c.trackId === sel.id && c.kind === 'midi' && (c.sessionSlot === null || c.sessionSlot === undefined))
      || p.clips.find((c) => c.trackId === sel.id && c.kind === 'midi' && (c.sessionSlot === null || c.sessionSlot === undefined))
      || null)
    : null;

  const stepPitch = sel?.kind === 'drum' || sel?.instrument?.engine === 'drum' ? 36 : 60;
  const STEPS = 16;
  const stepActive = (i: number) => Boolean(patternClip && (patternClip.notes || []).some((n) => Math.abs(n.start - i * 0.5) < 0.06 && (sel?.kind === 'drum' ? n.pitch === 36 : n.pitch === 60)));

  const toggleStep = (i: number) => {
    if (!sel) return;
    if (sel.kind === 'bus') { api.toast('Select a MIDI or drum channel to edit steps.', 'info'); return; }
    if (sel.kind === 'audio') { api.toast('Audio channels have no step data. Add a MIDI channel for steps.', 'info'); return; }
    let clip = patternClip;
    if (!clip) {
      clip = api.addClip({ trackId: sel.id, kind: 'midi', name: `${sel.name} Pattern`, startBeat: 0, lengthBeats: 8, notes: [] });
      if (!clip) return;
    }
    const start = i * 0.5;
    if (start >= clip.lengthBeats) {
      api.updateClip(clip.id, { lengthBeats: 8 });
    }
    const existing = (clip.notes || []).find((n) => Math.abs(n.start - start) < 0.06 && (sel.kind === 'drum' ? n.pitch === 36 : n.pitch === 60));
    if (existing) api.removeNote(clip.id, existing.id);
    else api.addNote(clip.id, stepPitch, start, 0.4);
    api.selectClip(clip.id, sel.id);
  };

  const addPattern = () => {
    if (!sel || sel.kind === 'bus' || sel.kind === 'audio') { api.toast('Select a MIDI or drum channel first.', 'info'); return; }
    const own = arrangementClips.filter((c) => c.trackId === sel.id && c.kind === 'midi');
    const at = own.length ? Math.max(...own.map((c) => c.startBeat + c.lengthBeats)) : 0;
    const clip = api.addClip({ trackId: sel.id, kind: 'midi', name: `${sel.name} Pattern ${own.length + 1}`, startBeat: at, lengthBeats: 8, notes: [] });
    if (clip) { api.selectTrack(sel.id); api.selectClip(clip.id, sel.id); api.toast(`New pattern placed at bar ${Math.floor(at / 4) + 1}.`, 'success'); }
  };

  const addChannel = () => {
    const preset = INSTRUMENT_PRESETS.find((x) => x.engine === 'analog' && x.category === 'Leads') || INSTRUMENT_PRESETS[0];
    const count = tracks.filter((t) => t.kind !== 'bus').length + 1;
    const t = api.addTrack({
      name: `Channel ${count}`, kind: 'midi',
      instrument: { engine: preset.engine, presetId: preset.id, name: preset.name, params: {} },
      inserts: [emptyEffect(mpUid('fx'), 'MODUS Console EQ', 'com.modus.music.eq3', defaultParams(BUILTIN_PLUGINS[0]))],
    });
    if (t) api.selectTrack(t.id);
  };

  const fxPlugins = allPlugins(api).filter((x) => x.kind === 'effect' || x.kind === 'analyzer' || x.kind === 'utility');

  return (
    <div className="mpwa mpwa-fl">
      <div className="mpwa-topbar">
        <div className="mpwa-brand"><span className="mpwa-dot" /> FL Studio <span className="mpwa-ref">Channel Rack · Step Sequencer · Playlist</span></div>
        <div className="mpwa-tools">
          <button className="mpwa-btn mpwa-btn-accent" onClick={addChannel}>+ Add Channel</button>
          <button className="mpwa-btn" onClick={addPattern}>+ Add Pattern</button>
          <span className="mpwa-sep" />
          <label className="mpwa-inline">Swing
            <select value={p.swing} onChange={(e) => api.updateProject((pr) => ({ ...pr, swing: Number(e.target.value) }), 'Swing')}>
              {[0, 0.15, 0.25, 0.35, 0.5, 0.65].map((v) => <option key={v} value={v}>{Math.round(v * 100)}%</option>)}
            </select>
          </label>
          <label className="mpwa-inline">Humanize
            <select value={p.humanize} onChange={(e) => api.updateProject((pr) => ({ ...pr, humanize: Number(e.target.value) }), 'Humanize')}>
              {[0, 0.2, 0.4, 0.6, 0.8, 1].map((v) => <option key={v} value={v}>{Math.round(v * 100)}%</option>)}
            </select>
          </label>
        </div>
      </div>

      <div className="mpwa-fl-grid">
        <section className="mpwa-panel mpwa-rack">
          <div className="mpwa-panel-head">
            <span>Channel Rack</span>
            <span className="mpwa-muted">{tracks.length} channels</span>
          </div>
          <div className="mpwa-rack-list">
            {tracks.map((t, idx) => {
              const active = sel?.id === t.id;
              return (
                <div key={t.id} className={`mpwa-rack-row${active ? ' is-active' : ''}`} onClick={() => api.selectTrack(t.id)}>
                  <button className={`mpwa-led${!t.mute && !(p.tracks.some((x) => x.solo) && !t.solo) ? ' is-on' : ''}`} title={t.mute ? 'Unmute channel' : 'Mute channel'}
                    onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { mute: !t.mute }); }}>{idx + 1}</button>
                  <button className={`mpwa-ms${t.solo ? ' is-solo' : ''}`} title="Solo" onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { solo: !t.solo }); }}>S</button>
                  <span className="mpwa-rack-name" title={`${t.name} — ${t.instrument?.name || t.kind}`}>
                    <span className="mpwa-ico" style={{ color: t.color }}>{trackIcon(t)}</span>
                    <span className="mpwa-ellipsis">{t.name}</span>
                  </span>
                  <div className="mpwa-rack-knobs">
                    <Knob size="sm" label="Vol" value={t.volumeDb} min={-48} max={6} step={0.5} unit=" dB" onChange={(v) => api.updateTrack(t.id, { volumeDb: v })} />
                    <Knob size="sm" label="Pan" value={t.pan} min={-1} max={1} step={0.02} onChange={(v) => api.updateTrack(t.id, { pan: v })} />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mpwa-panel-head mpwa-step-head">
            <span>Step Sequencer — {sel ? sel.name : 'No channel'}</span>
            <span className="mpwa-muted">{patternClip ? `${patternClip.name} · ${stepPitch === 36 ? 'Kick 36' : 'C5'}` : 'show empty, default pattern allows notes'}</span>
          </div>
          <div className="mpwa-step-shell">
            <div className="mpwa-steps">
              {Array.from({ length: STEPS }, (_, i) => (
                <button key={i} className={`mpwa-step${stepActive(i) ? ' is-on' : ''}${i % 4 === 0 ? ' is-beat' : ''}${patternClip && !stepActive(i) ? ' has-clip' : ''}`}
                  disabled={!sel || sel.kind === 'bus' || sel.kind === 'audio'}
                  onClick={() => toggleStep(i)} title={`Step ${i + 1} · beat ${(i * 0.5).toFixed(1)}`}>
                  <span className="mpwa-step-dot" />
                </button>
              ))}
            </div>
            <div className="mpwa-step-foot">
              <span className="mpwa-muted">16 steps · 1/16 notes · 2 bars</span>
              <div className="mpwa-row-gap">
                {patternClip ? (
                  <>
                    <button className="mpwa-btn mpwa-btn-sm" onClick={() => api.selectClip(patternClip.id, sel?.id || null)}>Select</button>
                    <button className="mpwa-btn mpwa-btn-sm mpwa-btn-accent" onClick={() => api.openPianoRoll(patternClip.id)}>Open Piano Roll</button>
                  </>
                ) : (
                  <button className="mpwa-btn mpwa-btn-sm mpwa-btn-accent" disabled={!sel || sel.kind === 'bus' || sel.kind === 'audio'} onClick={() => toggleStep(0)}>Create Pattern & Place Step 1</button>
                )}
              </div>
            </div>
          </div>

          <div className="mpwa-panel-head">
            <span>Mixer</span>
            <span className="mpwa-muted">Master {p.master.volumeDb.toFixed(1)} dB</span>
          </div>
          <div className="mpwa-fl-mixer">
            {tracks.map((t) => (
              <div key={t.id} className="mpwa-mix-strip">
                <div className="mpwa-mix-color" style={{ background: t.color }} />
                <span className="mpwa-mix-name" title={t.name}>{t.name}</span>
                <input className="mpwa-vfader" type="range" min={-48} max={6} step={0.5} value={t.volumeDb} aria-label={`${t.name} volume`} onChange={(e) => api.updateTrack(t.id, { volumeDb: Number(e.target.value) })} />
                <input type="range" min={-1} max={1} step={0.02} value={t.pan} aria-label={`${t.name} pan`} onChange={(e) => api.updateTrack(t.id, { pan: Number(e.target.value) })} />
                <span className="mpwa-muted mpwa-tiny">{t.volumeDb.toFixed(1)} dB</span>
              </div>
            ))}
            <div className="mpwa-mix-strip mpwa-mix-master">
              <div className="mpwa-mix-color" style={{ background: '#ffc53d' }} />
              <span className="mpwa-mix-name">Master</span>
              <input className="mpwa-vfader" type="range" min={-24} max={6} step={0.5} value={p.master.volumeDb} aria-label="Master volume" onChange={(e) => api.updateProject((pr) => ({ ...pr, master: { ...pr.master, volumeDb: Number(e.target.value) } }), 'Master volume')} />
              <span className="mpwa-muted mpwa-tiny">{p.master.volumeDb.toFixed(1)} dB</span>
            </div>
          </div>
        </section>

        <section className="mpwa-panel mpwa-playlist">
          <div className="mpwa-panel-head">
            <span>Playlist</span>
            <span className="mpwa-muted">{bars} bars · {arrangementClips.length} clips</span>
          </div>
          <div className="mpwa-timeline-head">
            <div className="mpwa-lane-label">Patterns</div>
            <div className="mpwa-ruler">
              {Array.from({ length: bars }, (_, b) => <span key={b} className="mpwa-ruler-bar" style={{ left: `${(b / bars) * 100}%`, width: `${100 / bars}%` }}>{b + 1}</span>)}
            </div>
          </div>
          <div className="mpwa-playlist-body">
            {tracks.map((t) => (
              <div key={t.id} className={`mpwa-lane${sel?.id === t.id ? ' is-active' : ''}`}>
                <button className="mpwa-lane-label mpwa-lane-btn" onClick={() => api.selectTrack(t.id)} title={t.name}>
                  <span style={{ color: t.color }}>{trackIcon(t)}</span> <span className="mpwa-ellipsis">{t.name}</span>
                </button>
                <div className="mpwa-lane-grid">
                  {Array.from({ length: bars }, (_, b) => <span key={b} className="mpwa-grid-line" style={{ left: `${(b / bars) * 100}%` }} />)}
                  {arrangementClips.filter((c) => c.trackId === t.id).map((c) => {
                    const left = (c.startBeat / totalBeats) * 100;
                    const width = Math.max(1.5, (c.lengthBeats / totalBeats) * 100);
                    const isSel = api.selectedClipId === c.id;
                    return (
                      <button key={c.id} className={`mpwa-clip${isSel ? ' is-selected' : ''}${c.muted ? ' is-muted' : ''}`}
                        style={{ left: `${left}%`, width: `${width}%`, background: `${t.color}2b`, borderColor: t.color }}
                        title={`${c.name} · bar ${Math.floor(c.startBeat / 4) + 1} · ${c.lengthBeats} beats${c.kind === 'midi' ? ' · double-click for Piano Roll' : ''}`}
                        onClick={(e) => { e.stopPropagation(); api.selectClip(c.id, t.id); }}
                        onDoubleClick={(e) => { e.stopPropagation(); api.selectClip(c.id, t.id); if (c.kind === 'midi') api.openPianoRoll(c.id); }}>
                        {c.kind === 'midi' && (
                          <span className="mpwa-clip-notes" aria-hidden>
                            {(c.notes || []).slice(0, 60).map((n) => (
                              <i key={n.id} style={{ left: `${clamp((n.start / Math.max(0.25, c.lengthBeats)) * 100, 0, 98)}%`, bottom: `${clamp(((n.pitch - 36) / 48) * 100, 0, 94)}%` }} />
                            ))}
                          </span>
                        )}
                        <span className="mpwa-clip-name">{c.name}</span>
                      </button>
                    );
                  })}
                  {api.playing && api.activeSceneSlot === null && api.playheadBeat >= 0 && (
                    <span className="mpwa-playhead" style={{ left: `${clamp((api.playheadBeat / totalBeats) * 100, 0, 100)}%` }} />
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="mpwa-fl-bottom">
            <div className="mpwa-fx-quick">
              <span className="mpwa-sub">Quick FX on selected channel</span>
              <div className="mpwa-row-gap">
                <select value={addFxId} onChange={(e) => setAddFxId(e.target.value)} aria-label="Effect to add">
                  <option value="">Choose effect…</option>
                  {fxPlugins.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
                <button className="mpwa-btn mpwa-btn-sm" disabled={!sel || !addFxId || sel.kind === 'bus'} onClick={() => {
                  const pl = fxPlugins.find((x) => x.id === addFxId);
                  if (pl && sel) { addEffectToTrack(api, sel, pl); setAddFxId(''); }
                }}>Add</button>
              </div>
              <div className="mpwa-chip-row">
                {(sel?.inserts || []).map((fx) => (
                  <span key={fx.id} className={`mpwa-chip${fx.enabled ? ' is-on' : ''}`} title={fx.enabled ? 'Enabled' : 'Bypassed'}>
                    {fx.name}
                    <button className="mpwa-chip-x" title="Toggle bypass" onClick={() => sel && api.updateTrack(sel.id, { inserts: sel.inserts.map((x) => x.id === fx.id ? { ...x, enabled: !x.enabled } : x) })}>{fx.enabled ? '●' : '○'}</button>
                    <button className="mpwa-chip-x" title="Remove" onClick={() => sel && api.updateTrack(sel.id, { inserts: sel.inserts.filter((x) => x.id !== fx.id) })}>×</button>
                  </span>
                ))}
                {(!sel || !sel.inserts.length) && <span className="mpwa-muted mpwa-tiny">No effects on this channel.</span>}
              </div>
            </div>
            <div className="mpwa-clip-actions">
              <span className="mpwa-sub">Selected clip</span>
              {api.selectedClip ? (
                <div className="mpwa-row-gap">
                  <span className="mpwa-ellipsis mpwa-muted mpwa-tiny">{api.selectedClip.name}</span>
                  <button className="mpwa-btn mpwa-btn-sm" onClick={() => api.duplicateClip(api.selectedClip!.id)}>Duplicate</button>
                  <button className="mpwa-btn mpwa-btn-sm mpwa-btn-danger" onClick={() => api.removeClip(api.selectedClip!.id)}>Delete</button>
                </div>
              ) : <span className="mpwa-muted mpwa-tiny">Click a clip in the Playlist.</span>}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

// ============================================================================
// 2. Ableton Live — Session View, Arrangement View, Device Chain, Macros
// ============================================================================
const SCENES = [0, 1, 2, 3];

export function AbletonWorkspace({ api }: DawWorkspaceProps) {
  const p = api.project;
  const [view, setView] = useState<'session' | 'arrangement'>('session');
  const tracks = p.tracks.filter((t) => t.kind !== 'bus');
  const sel = api.selectedTrack && api.selectedTrack.kind !== 'bus' ? api.selectedTrack : null;
  const plugins = allPlugins(api);
  const fxPlugins = plugins.filter((x) => x.kind === 'effect' || x.kind === 'analyzer' || x.kind === 'utility');
  const [addFxId, setAddFxId] = useState(fxPlugins[0]?.id || '');
  const [openFxId, setOpenFxId] = useState<string | null>(null);

  const clipAt = (trackId: string, slot: number) => p.clips.find((c) => c.trackId === trackId && c.sessionSlot === slot) || null;
  const arrClips = p.clips.filter((c) => c.sessionSlot === null || c.sessionSlot === undefined);
  let maxBeat = 16;
  for (const c of arrClips) maxBeat = Math.max(maxBeat, c.startBeat + c.lengthBeats);
  const totalBeats = Math.ceil(maxBeat / 4) * 4;
  const bars = totalBeats / 4;

  const launchSlot = (track: MPTrack, slot: number) => {
    const existing = clipAt(track.id, slot);
    api.selectTrack(track.id);
    if (existing) api.selectClip(existing.id, track.id);
    api.launchScene(slot);
  };

  const createSlotClip = (track: MPTrack, slot: number) => {
    if (track.kind === 'audio') { api.toast('Session audio clips come from the Library or recorder. Use a MIDI or drum track for new clips.', 'info'); return; }
    const clip = api.addClip({ trackId: track.id, kind: 'midi', name: `${track.name} ${slot + 1}`, startBeat: 0, lengthBeats: 4, sessionSlot: slot, notes: defaultClipNotes(track, 4) });
    if (clip) { api.selectTrack(track.id); api.selectClip(clip.id, track.id); api.toast(`Created "${clip.name}" in scene ${slot + 1}.`, 'success'); }
  };

  const patchFxParam = (fxId: string, key: string, value: any) => {
    if (!sel) return;
    api.updateTrack(sel.id, { inserts: sel.inserts.map((x) => x.id === fxId ? { ...x, params: { ...x.params, [key]: value } } : x) });
  };

  return (
    <div className="mpwa mpwa-ableton">
      <div className="mpwa-topbar">
        <div className="mpwa-brand"><span className="mpwa-dot" style={{ background: '#4c8dff' }} /> Ableton Live <span className="mpwa-ref">Session · Arrangement · Devices</span></div>
        <div className="mpwa-view-toggle">
          <button className={view === 'session' ? 'is-active' : ''} onClick={() => setView('session')}>Session View</button>
          <button className={view === 'arrangement' ? 'is-active' : ''} onClick={() => setView('arrangement')}>Arrangement View</button>
        </div>
        <div className="mpwa-tools">
          {view === 'session' ? (
            <button className="mpwa-btn mpwa-btn-accent" onClick={() => { const s = 0; api.launchScene(s); }}>▷ Play Scene 1</button>
          ) : (
            <button className="mpwa-btn mpwa-btn-accent" onClick={() => api.play({ mode: 'arrangement', fromBeat: 0 })}>▷ Play Arrangement</button>
          )}
          <button className="mpwa-btn" onClick={() => api.stop()}>■ Stop</button>
          {api.playing && api.activeSceneSlot !== null && <span className="mpwa-pill mpwa-pill-live">● Scene {api.activeSceneSlot + 1} playing</span>}
        </div>
      </div>

      <div className="mpwa-ab-layout">
        <div className="mpwa-ab-main">
          {view === 'session' ? (
            <section className="mpwa-panel">
              <div className="mpwa-panel-head"><span>Session View</span><span className="mpwa-muted">Click a clip to launch its scene. Click + to create a clip.</span></div>
              <div className="mpwa-ab-scroll">
                <div className="mpwa-ab-grid" style={{ gridTemplateColumns: `116px repeat(${tracks.length}, minmax(112px, 1fr))` }}>
                  <div className="mpwa-ab-corner">Scenes</div>
                  {tracks.map((t) => (
                    <button key={t.id} className={`mpwa-ab-trackhead${sel?.id === t.id ? ' is-selected' : ''}`} onClick={() => api.selectTrack(t.id)} title={t.name}>
                      <span className="mpwa-ab-track-name"><i style={{ background: t.color }} /> {t.name}</span>
                      <span className="mpwa-muted mpwa-tiny mpwa-ellipsis">{t.instrument?.name || (t.kind === 'audio' ? 'Audio track' : t.kind)}</span>
                    </button>
                  ))}
                  {SCENES.map((slot) => (
                    <div key={slot} className="mpwa-ab-scene-row" style={{ display: 'contents' }}>
                      <button className={`mpwa-ab-scene${api.playing && api.activeSceneSlot === slot ? ' is-playing' : ''}`} onClick={() => api.launchScene(slot)} title={`Launch scene ${slot + 1}`}>
                        <span className="mpwa-ab-trigger">▶</span>
                        <span>Scene {slot + 1}</span>
                      </button>
                      {tracks.map((t) => {
                        const clip = clipAt(t.id, slot);
                        const playing = api.playing && api.activeSceneSlot === slot;
                        return (
                          <div key={t.id} className={`mpwa-ab-slot${playing ? ' is-playing' : ''}`}>
                            {clip ? (
                              <div className="mpwa-ab-clip-wrap">
                                <button className="mpwa-clip mpwa-ab-clip" style={{ background: `${t.color}30`, borderColor: t.color }}
                                  onClick={() => launchSlot(t, slot)} title={`Launch "${clip.name}" in scene ${slot + 1}`}>
                                  {playing && <span className="mpwa-ab-playbar" />}
                                  <span className="mpwa-clip-name">{clip.name}</span>
                                </button>
                                <div className="mpwa-ab-clip-tools">
                                  {clip.kind === 'midi' && <button className="mpwa-mini-btn" title="Edit in Piano Roll" onClick={() => { api.selectClip(clip.id, t.id); api.openPianoRoll(clip.id); }}>✎</button>}
                                  <button className="mpwa-mini-btn" title="Rename clip" onClick={() => {
                                    const name = window.prompt('Clip name', clip.name);
                                    if (name && name.trim()) api.updateClip(clip.id, { name: name.trim() });
                                  }}>Aa</button>
                                  <button className="mpwa-mini-btn mpwa-mini-danger" title="Delete clip" onClick={() => api.removeClip(clip.id)}>×</button>
                                </div>
                              </div>
                            ) : (
                              <button className="mpwa-ab-empty" onClick={() => createSlotClip(t, slot)} title={`Create clip on ${t.name} in scene ${slot + 1}`}>+</button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </section>
          ) : (
            <section className="mpwa-panel">
              <div className="mpwa-panel-head"><span>Arrangement View</span><span className="mpwa-muted">{bars} bars · double-click MIDI clips to edit</span></div>
              <div className="mpwa-timeline-head">
                <div className="mpwa-lane-label">Tracks</div>
                <div className="mpwa-ruler">
                  {Array.from({ length: bars }, (_, b) => <span key={b} className="mpwa-ruler-bar" style={{ left: `${(b / bars) * 100}%`, width: `${100 / bars}%` }}>{b + 1}</span>)}
                </div>
              </div>
              <div className="mpwa-playlist-body">
                {tracks.map((t) => (
                  <div key={t.id} className={`mpwa-lane${sel?.id === t.id ? ' is-active' : ''}`}>
                    <button className="mpwa-lane-label mpwa-lane-btn" onClick={() => api.selectTrack(t.id)} title={t.name}>
                      <span style={{ color: t.color }}>{trackIcon(t)}</span> <span className="mpwa-ellipsis">{t.name}</span>
                    </button>
                    <div className="mpwa-lane-grid">
                      {Array.from({ length: bars }, (_, b) => <span key={b} className="mpwa-grid-line" style={{ left: `${(b / bars) * 100}%` }} />)}
                      {arrClips.filter((c) => c.trackId === t.id).map((c) => (
                        <button key={c.id} className={`mpwa-clip${api.selectedClipId === c.id ? ' is-selected' : ''}${c.muted ? ' is-muted' : ''}`}
                          style={{ left: `${(c.startBeat / totalBeats) * 100}%`, width: `${Math.max(1.5, (c.lengthBeats / totalBeats) * 100)}%`, background: `${t.color}2b`, borderColor: t.color }}
                          title={`${c.name} · ${c.lengthBeats} beats`}
                          onClick={(e) => { e.stopPropagation(); api.selectClip(c.id, t.id); api.selectTrack(t.id); }}
                          onDoubleClick={(e) => { e.stopPropagation(); if (c.kind === 'midi') api.openPianoRoll(c.id); }}>
                          <span className="mpwa-clip-name">{c.name}</span>
                        </button>
                      ))}
                      {api.playing && api.activeSceneSlot === null && api.playheadBeat >= 0 && (
                        <span className="mpwa-playhead" style={{ left: `${clamp((api.playheadBeat / totalBeats) * 100, 0, 100)}%` }} />
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div className="mpwa-ab-arr-foot">
                <button className="mpwa-btn mpwa-btn-sm" disabled={!sel || sel.kind === 'audio'} title={sel?.kind === 'audio' ? 'Select a MIDI or drum track to add a clip' : 'Add a 1-bar MIDI clip at the end of the selected track'} onClick={() => {
                  if (!sel || sel.kind === 'audio') return;
                  const end = arrClips.filter((c) => c.trackId === sel.id).reduce((m, c) => Math.max(m, c.startBeat + c.lengthBeats), 0);
                  const clip = api.addClip({ trackId: sel.id, kind: 'midi', name: `${sel.name} Clip`, startBeat: end, lengthBeats: 4, notes: defaultClipNotes(sel, 4) });
                  if (clip) api.selectClip(clip.id, sel.id);
                }}>+ Add 1-bar clip to selected track at end</button>
                {api.selectedClip && (api.selectedClip.sessionSlot === null || api.selectedClip.sessionSlot === undefined) ? (
                  <>
                    <span className="mpwa-muted mpwa-tiny mpwa-ellipsis">Selected: {api.selectedClip.name}</span>
                    <button className="mpwa-btn mpwa-btn-sm" onClick={() => api.duplicateClip(api.selectedClip!.id)}>Duplicate</button>
                    <button className="mpwa-btn mpwa-btn-sm mpwa-btn-danger" onClick={() => api.removeClip(api.selectedClip!.id)}>Delete</button>
                  </>
                ) : <span className="mpwa-muted mpwa-tiny">Select a clip to duplicate or delete it.</span>}
              </div>
            </section>
          )}
        </div>

        <aside className="mpwa-ab-side">
          <section className="mpwa-panel mpwa-browser">
            <div className="mpwa-panel-head"><span>Browser</span><span className="mpwa-muted">Effects</span></div>
            <div className="mpwa-browser-list">
              {fxPlugins.map((fx) => (
                <button key={fx.id} className="mpwa-browser-item" disabled={!sel} title={sel ? `Add ${fx.name} to ${sel.name}` : 'Select a track first'}
                  onClick={() => sel && addEffectToTrack(api, sel, fx)}>
                  <span className="mpwa-browser-tag">{fx.category}</span>
                  <span className="mpwa-ellipsis">{fx.name}</span>
                  <span className="mpwa-plus">+</span>
                </button>
              ))}
            </div>
          </section>

          <section className="mpwa-panel mpwa-devices">
            <div className="mpwa-panel-head"><span>Device Chain</span><span className="mpwa-muted">{sel ? sel.name : 'Master'}</span></div>
            {sel ? (
              <>
                <div className="mpwa-device-add">
                  <select value={addFxId} onChange={(e) => setAddFxId(e.target.value)} aria-label="Effect to add">
                    {fxPlugins.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                  </select>
                  <button className="mpwa-btn mpwa-btn-sm mpwa-btn-accent" onClick={() => { const pl = fxPlugins.find((x) => x.id === addFxId); if (pl) addEffectToTrack(api, sel, pl); }}>+ Add Device</button>
                </div>
                {sel.inserts.length === 0 && <div className="mpwa-empty-note">No devices on this track yet. Add one above or click an effect in the Browser.</div>}
                {sel.inserts.map((fx, i) => {
                  const pl = pluginFor(api, fx.pluginId);
                  const defs = numericDefs(pl);
                  const open = openFxId === fx.id;
                  return (
                    <div key={fx.id} className={`mpwa-device${fx.enabled ? '' : ' is-bypassed'}`}>
                      <div className="mpwa-device-head">
                        <button className={`mpwa-power${fx.enabled ? ' is-on' : ''}`} title={fx.enabled ? 'Bypass device' : 'Enable device'}
                          onClick={() => api.updateTrack(sel.id, { inserts: sel.inserts.map((x) => x.id === fx.id ? { ...x, enabled: !x.enabled } : x) })}>⏻</button>
                        <span className="mpwa-device-idx">{i + 1}</span>
                        <button className="mpwa-device-name" onClick={() => setOpenFxId(open ? null : fx.id)} title="Show or hide parameters">
                          <span className="mpwa-ellipsis">{fx.name}</span><span className="mpwa-caret">{open ? '▾' : '▸'}</span>
                        </button>
                        <button className="mpwa-mini-btn mpwa-mini-danger" title="Remove device" onClick={() => api.updateTrack(sel.id, { inserts: sel.inserts.filter((x) => x.id !== fx.id) })}>×</button>
                      </div>
                      {open && (
                        <div className="mpwa-device-params">
                          {pl && defs.length > 0 && defs.map((d) => {
                            const v = Number(fx.params?.[d.key] ?? d.default);
                            return (
                              <Knob key={d.key} size="sm" label={d.label} value={v} min={d.min ?? 0} max={d.max ?? 1} step={d.step ?? 0.01} unit={d.unit ? ` ${d.unit}` : ''} onChange={(val) => patchFxParam(fx.id, d.key, val)} />
                            );
                          })}
                          {pl && defs.length === 0 && <span className="mpwa-muted mpwa-tiny">This device has no editable range parameters.</span>}
                          {!pl && <span className="mpwa-muted mpwa-tiny">Manifest unavailable for this device.</span>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            ) : <div className="mpwa-empty-note">Select a track to see its device chain. The macros below control the master volume.</div>}

            <div className="mpwa-panel-head"><span>Macros</span><span className="mpwa-muted">{sel ? sel.name : 'Master'}</span></div>
            {sel ? (
              <div className="mpwa-macro-grid">
                <Knob label="Volume" value={sel.volumeDb} min={-48} max={6} step={0.5} unit=" dB" onChange={(v) => api.updateTrack(sel.id, { volumeDb: v })} />
                <Knob label="Pan" value={sel.pan} min={-1} max={1} step={0.02} onChange={(v) => api.updateTrack(sel.id, { pan: v })} />
                <Knob label="Reverb Send" value={sel.sends.reverb} min={0} max={1} step={0.01} onChange={(v) => api.updateTrack(sel.id, { sends: { ...sel.sends, reverb: v } })} />
                <Knob label="Delay Send" value={sel.sends.delay} min={0} max={1} step={0.01} onChange={(v) => api.updateTrack(sel.id, { sends: { ...sel.sends, delay: v } })} />
              </div>
            ) : (
              <div className="mpwa-macro-grid mpwa-macro-grid-1">
                <Knob label="Master Volume" value={p.master.volumeDb} min={-24} max={6} step={0.5} unit=" dB" onChange={(v) => api.updateProject((pr) => ({ ...pr, master: { ...pr.master, volumeDb: v } }), 'Master volume')} />
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

// ============================================================================
// 3. Logic Pro — Tracks Area, Smart Controls, Drummer, Live Loops
// ============================================================================
type DrummerPreset = 'Rock' | 'Pop' | 'Hip-Hop' | 'Electronic' | 'Jazz';
const DRUMMER_PRESETS: DrummerPreset[] = ['Rock', 'Pop', 'Hip-Hop', 'Electronic', 'Jazz'];

function drummerNotes(preset: DrummerPreset): MPNote[] {
  const out: MPNote[] = [];
  const add = (pitch: number, start: number, velocity: number, length = 0.2) => out.push({ id: mpUid('n'), pitch, start, length, velocity });
  if (preset === 'Rock') {
    for (let bar = 0; bar < 2; bar++) {
      const b = bar * 4;
      add(36, b, 1); add(36, b + 2, 0.92); add(36, b + 2.5, 0.72);
      add(38, b + 1, 0.95); add(38, b + 3, 0.95);
      for (let i = 0; i < 8; i++) add(i === 7 ? 46 : 42, b + i * 0.5, i % 2 === 0 ? 0.68 : 0.5);
      if (bar === 0) add(49, 0, 0.85, 0.4);
      if (bar === 1) { add(45, b + 2.75, 0.7); add(47, b + 3.25, 0.74); add(41, b + 3.5, 0.78); }
    }
  } else if (preset === 'Pop') {
    for (let bar = 0; bar < 2; bar++) {
      const b = bar * 4;
      add(36, b, 1); add(36, b + 2, 0.88); add(36, b + 2.5, 0.78);
      add(38, b + 1, 0.92); add(39, b + 1, 0.66); add(38, b + 3, 0.94); add(39, b + 3, 0.68);
      for (let i = 0; i < 16; i++) add(42, b + i * 0.25, i % 4 === 2 ? 0.6 : i % 2 === 0 ? 0.42 : 0.28);
      if (bar === 0) add(49, 0, 0.8, 0.4);
      add(46, b + 3.5, 0.55, 0.25);
    }
  } else if (preset === 'Hip-Hop') {
    const kicks = [0, 1.75, 2.5, 4, 5.75, 6.5];
    for (const k of kicks) add(36, k, k === 0 || k === 4 ? 1 : 0.82);
    for (const s of [1, 3, 5, 7]) { add(38, s, 0.9); add(38, s + 0.02, 0.55, 0.12); }
    for (let i = 0; i < 32; i++) { if (i % 8 === 5 || i % 8 === 7) continue; add(42, i * 0.25, i % 4 === 0 ? 0.6 : i % 2 === 0 ? 0.44 : 0.3); }
    add(46, 3.5, 0.5, 0.22); add(46, 7.5, 0.5, 0.22); add(36, 7.75, 0.6);
  } else if (preset === 'Electronic') {
    for (let b = 0; b < 8; b++) {
      add(36, b, 1);
      add(39, b + 0.5, 0.42, 0.14); add(39, b + 1, 0.86); add(39, b + 0.5, 0.4, 0.14);
      add(42, b + 0.25, 0.34, 0.12); add(42, b + 0.75, 0.34, 0.12);
      add(46, b + 0.5, 0.68, 0.22);
    }
    add(49, 0, 0.85, 0.4); add(49, 4, 0.7, 0.35);
  } else {
    for (let bar = 0; bar < 2; bar++) {
      const b = bar * 4;
      add(51, b, 0.72, 0.3); add(51, b + 1, 0.45, 0.25); add(51, b + 1.5, 0.62, 0.25); add(51, b + 2, 0.66, 0.3); add(51, b + 3, 0.46, 0.25); add(51, b + 3.5, 0.6, 0.25);
      add(42, b + 1, 0.42, 0.16); add(42, b + 3, 0.42, 0.16);
      add(36, b, 0.6, 0.3);
      add(38, b + 0.75, 0.34, 0.14); add(38, b + 1.75, 0.42, 0.14); add(38, b + 3.25, 0.36, 0.14);
      add(45, b + 2.5, 0.5, 0.2); add(47, b + 3.5, 0.55, 0.2);
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

export function LogicWorkspace({ api }: DawWorkspaceProps) {
  const p = api.project;
  const tracks = p.tracks.filter((t) => t.kind !== 'bus');
  const sel = api.selectedTrack && api.selectedTrack.kind !== 'bus' ? api.selectedTrack : null;
  const plugins = allPlugins(api);
  const [drummerPreset, setDrummerPreset] = useState<DrummerPreset>('Rock');

  const arrClips = p.clips.filter((c) => c.sessionSlot === null || c.sessionSlot === undefined);
  let maxBeat = 16;
  for (const c of arrClips) maxBeat = Math.max(maxBeat, c.startBeat + c.lengthBeats);
  const totalBeats = Math.ceil(maxBeat / 4) * 4;
  const bars = totalBeats / 4;

  const firstFx = sel?.inserts.find((x) => x.pluginId) || null;
  const firstFxDefs = numericDefs(pluginFor(api, firstFx?.pluginId || '')).slice(0, 2);
  const patchFxParam = (fxId: string, key: string, value: number) => {
    if (!sel) return;
    api.updateTrack(sel.id, { inserts: sel.inserts.map((x) => x.id === fxId ? { ...x, params: { ...x.params, [key]: value } } : x) });
  };

  const placeDrummer = (preset: DrummerPreset) => {
    setDrummerPreset(preset);
    const kit = instrumentPresetById('drum.acoustic_kit');
    const tName = `Drummer – ${preset}`;
    let track = p.tracks.find((t) => t.name === tName);
    if (!track) {
      track = api.addTrack({
        name: tName, kind: 'drum',
        instrument: { engine: 'drum', presetId: kit.id, name: kit.name, params: { ...kit.params } },
        volumeDb: -5,
      });
    }
    if (!track) return;
    const existing = p.clips.find((c) => c.trackId === track!.id && c.sessionSlot === null && c.name === `${tName} Region`);
    const notes = drummerNotes(preset);
    if (existing) {
      api.replaceClipNotes(existing.id, notes, `Drummer: ${preset}`);
      api.selectTrack(track.id); api.selectClip(existing.id, track.id);
    } else {
      const clip = api.addClip({ trackId: track.id, kind: 'midi', name: `${tName} Region`, startBeat: 0, lengthBeats: 8, notes });
      if (clip) { api.selectTrack(track.id); api.selectClip(clip.id, track.id); }
    }
    api.toast(`Drummer "${preset}" wrote an 8-beat region on ${tName}.`, 'success');
  };

  const liveLoopCard = (track: MPTrack, slot: number) => {
    const clip = p.clips.find((c) => c.trackId === track.id && c.sessionSlot === slot);
    if (clip) {
      const playing = api.playing && api.activeSceneSlot === slot;
      return (
        <button className={`mpwa-loop-card${playing ? ' is-playing' : ''}`} style={{ borderColor: t0(track.color, playing), background: `${track.color}22` }}
          title={`Launch "${clip.name}" (scene ${slot + 1})`}
          onClick={() => { api.selectTrack(track.id); api.selectClip(clip.id, track.id); api.launchScene(slot); }}>
          <span className="mpwa-loop-name mpwa-ellipsis">{clip.name}</span>
          <span className="mpwa-loop-meta">{clip.kind === 'midi' ? `${(clip.notes || []).length} notes` : 'Audio'} · Scene {slot + 1}</span>
          {playing && <span className="mpwa-loop-live">● Playing</span>}
        </button>
      );
    }
    return (
      <button className="mpwa-loop-card mpwa-loop-add" onClick={() => {
        if (track.kind === 'audio') { api.toast('Use a MIDI or drum track for new Live Loops cells.', 'info'); return; }
        const c = api.addClip({ trackId: track.id, kind: 'midi', name: `${track.name} Loop ${slot + 1}`, startBeat: 0, lengthBeats: 4, sessionSlot: slot, notes: defaultClipNotes(track, 4) });
        if (c) { api.selectTrack(track.id); api.selectClip(c.id, track.id); api.toast(`Created "${c.name}". Click it again to launch scene ${slot + 1}.`, 'success'); }
      }} title={`Create a 1-bar loop cell for ${track.name} in scene ${slot + 1}`}>
        <span className="mpwa-loop-name">+ New Loop</span>
        <span className="mpwa-loop-meta">Scene {slot + 1}</span>
      </button>
    );
  };

  return (
    <div className="mpwa mpwa-logic">
      <div className="mpwa-topbar">
        <div className="mpwa-brand"><span className="mpwa-dot" style={{ background: '#ff8a3d' }} /> Logic Pro <span className="mpwa-ref">Tracks Area · Smart Controls · Drummer · Live Loops</span></div>
        <div className="mpwa-tools">
          <button className="mpwa-btn mpwa-btn-accent" onClick={() => api.play({ mode: 'arrangement', fromBeat: 0 })}>▷ Play Tracks</button>
          <button className="mpwa-btn" onClick={() => api.stop()}>■ Stop</button>
          {api.playing && api.activeSceneSlot !== null && <span className="mpwa-pill mpwa-pill-live">● Live Loop scene {api.activeSceneSlot + 1}</span>}
        </div>
      </div>

      <div className="mpwa-lg-layout">
        <div className="mpwa-lg-main">
          <section className="mpwa-panel">
            <div className="mpwa-panel-head"><span>Tracks Area</span><span className="mpwa-muted">{tracks.length} tracks · {bars} bars</span></div>
            <div className="mpwa-timeline-head">
              <div className="mpwa-lg-trackcol">Track</div>
              <div className="mpwa-ruler">
                {Array.from({ length: bars }, (_, b) => <span key={b} className="mpwa-ruler-bar" style={{ left: `${(b / bars) * 100}%`, width: `${100 / bars}%` }}>{b + 1}</span>)}
              </div>
            </div>
            <div className="mpwa-playlist-body">
              {tracks.map((t) => (
                <div key={t.id} className={`mpwa-lane mpwa-lg-lane${sel?.id === t.id ? ' is-active' : ''}`}>
                  <div className={`mpwa-lg-trackcol mpwa-lg-trackhead${sel?.id === t.id ? ' is-selected' : ''}`} onClick={() => api.selectTrack(t.id)}>
                    <span className="mpwa-ico" style={{ color: t.color }}>{trackIcon(t)}</span>
                    <span className="mpwa-ellipsis mpwa-lg-tname" title={t.name}>{t.name}</span>
                    <div className="mpwa-lg-tbtns">
                      <button className={`mpwa-ms${t.mute ? ' is-mute' : ''}`} title="Mute" onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { mute: !t.mute }); }}>M</button>
                      <button className={`mpwa-ms${t.solo ? ' is-solo' : ''}`} title="Solo" onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { solo: !t.solo }); }}>S</button>
                      <button className={`mpwa-rec${t.arm ? ' is-armed' : ''}`} title={t.arm ? 'Disarm record' : 'Record-enable'} onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { arm: !t.arm }); }}>R</button>
                    </div>
                    <input className="mpwa-lg-mini-range" type="range" min={-48} max={6} step={0.5} value={t.volumeDb} aria-label={`${t.name} volume`} onClick={(e) => e.stopPropagation()} onChange={(e) => api.updateTrack(t.id, { volumeDb: Number(e.target.value) })} />
                    <input className="mpwa-lg-mini-range" type="range" min={-1} max={1} step={0.02} value={t.pan} aria-label={`${t.name} pan`} onClick={(e) => e.stopPropagation()} onChange={(e) => api.updateTrack(t.id, { pan: Number(e.target.value) })} />
                  </div>
                  <div className="mpwa-lane-grid">
                    {Array.from({ length: bars }, (_, b) => <span key={b} className="mpwa-grid-line" style={{ left: `${(b / bars) * 100}%` }} />)}
                    {arrClips.filter((c) => c.trackId === t.id).map((c) => (
                      <button key={c.id} className={`mpwa-clip${api.selectedClipId === c.id ? ' is-selected' : ''}${c.muted ? ' is-muted' : ''}`}
                        style={{ left: `${(c.startBeat / totalBeats) * 100}%`, width: `${Math.max(1.5, (c.lengthBeats / totalBeats) * 100)}%`, background: `${t.color}2b`, borderColor: t.color }}
                        title={`${c.name} · ${c.lengthBeats} beats${c.kind === 'midi' ? ' · double-click to edit' : ''}`}
                        onClick={(e) => { e.stopPropagation(); api.selectClip(c.id, t.id); api.selectTrack(t.id); }}
                        onDoubleClick={(e) => { e.stopPropagation(); if (c.kind === 'midi') api.openPianoRoll(c.id); }}>
                        <span className="mpwa-clip-name">{c.name}</span>
                      </button>
                    ))}
                    {api.playing && api.activeSceneSlot === null && api.playheadBeat >= 0 && (
                      <span className="mpwa-playhead" style={{ left: `${clamp((api.playheadBeat / totalBeats) * 100, 0, 100)}%` }} />
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="mpwa-lg-tracks-foot">
              <button className="mpwa-btn mpwa-btn-sm" onClick={() => {
                const preset = INSTRUMENT_PRESETS.find((x) => x.engine === 'fm') || INSTRUMENT_PRESETS[0];
                const t = api.addTrack({ name: `Instrument ${tracks.length + 1}`, kind: 'midi', instrument: { engine: preset.engine, presetId: preset.id, name: preset.name, params: {} } });
                if (t) api.selectTrack(t.id);
              }}>+ Add Track</button>
              {api.selectedClip && (api.selectedClip.sessionSlot === null || api.selectedClip.sessionSlot === undefined) && (
                <>
                  <span className="mpwa-muted mpwa-tiny mpwa-ellipsis">Selected: {api.selectedClip.name}</span>
                  <button className="mpwa-btn mpwa-btn-sm" onClick={() => api.duplicateClip(api.selectedClip!.id)}>Duplicate</button>
                  <button className="mpwa-btn mpwa-btn-sm mpwa-btn-danger" onClick={() => api.removeClip(api.selectedClip!.id)}>Delete</button>
                </>
              )}
            </div>
          </section>

          <section className="mpwa-panel">
            <div className="mpwa-panel-head"><span>Live Loops</span><span className="mpwa-muted">Cells launch with their scene; + creates a real MIDI loop</span></div>
            <div className="mpwa-loops-grid" style={{ gridTemplateColumns: `repeat(${Math.min(4, Math.max(1, tracks.length))}, minmax(0, 1fr))` }}>
              {tracks.slice(0, 8).map((t) => (
                <div key={t.id} className="mpwa-loop-col">
                  <div className="mpwa-loop-colhead"><i style={{ background: t.color }} /><span className="mpwa-ellipsis">{t.name}</span></div>
                  {SCENES.map((slot) => <div key={slot}>{liveLoopCard(t, slot)}</div>)}
                </div>
              ))}
            </div>
            <div className="mpwa-lg-loops-foot">
              <button className="mpwa-btn mpwa-btn-sm" onClick={() => api.launchScene(0)}>▷ Launch Scene 1</button>
              <button className="mpwa-btn mpwa-btn-sm" onClick={() => api.launchScene(1)}>▷ Launch Scene 2</button>
              <button className="mpwa-btn mpwa-btn-sm" onClick={() => api.stop()}>■ Stop Loops</button>
            </div>
          </section>
        </div>

        <aside className="mpwa-lg-side">
          <section className="mpwa-panel">
            <div className="mpwa-panel-head"><span>Smart Controls</span><span className="mpwa-muted">{sel ? sel.name : 'Select a track'}</span></div>
            {sel ? (
              <div className="mpwa-smart-grid">
                <Knob size="lg" label="Volume" value={sel.volumeDb} min={-48} max={6} step={0.5} unit=" dB" onChange={(v) => api.updateTrack(sel.id, { volumeDb: v })} />
                <Knob size="lg" label="Pan" value={sel.pan} min={-1} max={1} step={0.02} onChange={(v) => api.updateTrack(sel.id, { pan: v })} />
                <Knob label="Reverb" value={sel.sends.reverb} min={0} max={1} step={0.01} onChange={(v) => api.updateTrack(sel.id, { sends: { ...sel.sends, reverb: v } })} />
                <Knob label="Delay" value={sel.sends.delay} min={0} max={1} step={0.01} onChange={(v) => api.updateTrack(sel.id, { sends: { ...sel.sends, delay: v } })} />
                {firstFx && firstFxDefs.length === 0 && <div className="mpwa-empty-note mpwa-span2">First insert has no continuous parameters to map.</div>}
                {firstFx && firstFxDefs.map((d) => (
                  <div key={d.key} className="mpwa-smart-mapped">
                    <Knob label={`${firstFx.name.split(' ').slice(-1)[0]}: ${d.label}`} value={Number(firstFx.params?.[d.key] ?? d.default)} min={d.min ?? 0} max={d.max ?? 1} step={d.step ?? 0.01} unit={d.unit ? ` ${d.unit}` : ''} onChange={(v) => patchFxParam(firstFx.id, d.key, v)} />
                  </div>
                ))}
                {!firstFx && <div className="mpwa-empty-note mpwa-span2">Add an effect to this track in Ableton's Device Chain or the Plugins tab to map effect controls here.</div>}
              </div>
            ) : <div className="mpwa-empty-note">Select a track to edit its Smart Controls.</div>}
            <div className="mpwa-panel-head"><span>Channel Strip</span><span className="mpwa-muted">Selected track</span></div>
            {sel ? (
              <div className="mpwa-lg-strip">
                <div className="mpwa-row-gap">
                  <button className={`mpwa-btn mpwa-btn-sm${sel.mute ? ' is-on' : ''}`} onClick={() => api.updateTrack(sel.id, { mute: !sel.mute })}>{sel.mute ? 'Muted' : 'Mute'}</button>
                  <button className={`mpwa-btn mpwa-btn-sm${sel.solo ? ' is-on' : ''}`} onClick={() => api.updateTrack(sel.id, { solo: !sel.solo })}>{sel.solo ? 'Solo On' : 'Solo'}</button>
                  <button className={`mpwa-btn mpwa-btn-sm${sel.arm ? ' is-on' : ''}`} onClick={() => api.updateTrack(sel.id, { arm: !sel.arm })}>{sel.arm ? 'Armed' : 'Arm'}</button>
                </div>
                <div className="mpwa-lg-strip-inserts">
                  {sel.inserts.length === 0 && <span className="mpwa-muted mpwa-tiny">No inserts on {sel.name}.</span>}
                  {sel.inserts.map((fx, i) => (
                    <div key={fx.id} className="mpwa-lg-strip-row">
                      <span className="mpwa-device-idx">{i + 1}</span>
                      <span className="mpwa-ellipsis">{fx.name}</span>
                      <button className="mpwa-mini-btn" title={fx.enabled ? 'Bypass' : 'Enable'} onClick={() => api.updateTrack(sel.id, { inserts: sel.inserts.map((x) => x.id === fx.id ? { ...x, enabled: !x.enabled } : x) })}>{fx.enabled ? '●' : '○'}</button>
                    </div>
                  ))}
                </div>
                <label className="mpwa-inline">Input
                  <select value={sel.input} onChange={(e) => api.updateTrack(sel.id, { input: e.target.value })}>
                    {['In 1', 'In 2', 'In 1-2'].map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                </label>
              </div>
            ) : <div className="mpwa-empty-note">No track selected.</div>}
          </section>

          <section className="mpwa-panel">
            <div className="mpwa-panel-head"><span>Drummer</span><span className="mpwa-muted">Writes real MIDI regions</span></div>
            <div className="mpwa-drummer-presets">
              {DRUMMER_PRESETS.map((x) => (
                <button key={x} className={`mpwa-btn mpwa-btn-sm${drummerPreset === x ? ' is-on' : ''}`} onClick={() => placeDrummer(x)}>{x}</button>
              ))}
            </div>
            <div className="mpwa-empty-note">Pick a drummer style. Each style writes its own 2-bar drum groove (kick, snare, hats, cymbals) into a dedicated "Drummer – {drummerPreset}" track. Click again to rewrite the same region.</div>
            <button className="mpwa-btn mpwa-btn-sm mpwa-btn-accent" onClick={() => placeDrummer(drummerPreset)}>Write {drummerPreset} Drummer Region</button>
          </section>
        </aside>
      </div>
    </div>
  );
}

function t0(color: string, playing: boolean): string {
  return playing ? '#f4f4f6' : `${color}88`;
}

