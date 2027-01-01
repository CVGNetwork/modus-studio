// MODUS Music Studio Pro — Workspaces C: Bitwig, Reason, Pro Tools.
// Every control below is connected to the shared project model or the audio engine.

import { useMemo, useState } from 'react';
import type { DawWorkspaceProps } from './shared';
import type { MPNote, MPTrack, MPClip, MPEffectInstance, MPAutomation, MPAutomationParam, MPParamValue } from '../../lib/musicPro/types';
import { mpUid, clampParam } from '../../lib/musicPro/types';
import { BUILTIN_PLUGINS, defaultParams, pluginById, type MusicPluginManifest, type MusicParamDef } from '../../lib/musicPro/effects';
import { INSTRUMENT_PRESETS, instrumentPresetById } from '../../lib/musicPro/instruments';
import '../../styles/musicpro-workspaces-c.css';

// ---------- Shared small controls ----------

function Range({ label, value, min, max, step, unit = '', onChange, compact = false }: {
  label: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void; compact?: boolean;
}) {
  const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  const shown = Number.isFinite(value) ? value.toFixed(digits) : '0';
  return (
    <label className={`wc-range${compact ? ' wc-range-compact' : ''}`}>
      <span className="wc-range-label">{label}</span>
      <input type="range" min={min} max={max} step={step} value={Number.isFinite(value) ? clampParam(value, min, max) : min} onChange={(e) => onChange(Number(e.target.value))} />
      <b className="wc-range-val">{shown}{unit}</b>
    </label>
  );
}

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function useTrackUpdaters(api: DawWorkspaceProps['api']) {
  const updateFx = (track: MPTrack, fxId: string, patch: Partial<MPEffectInstance>) => {
    api.updateProject((p) => ({
      ...p,
      updatedAt: new Date().toISOString(),
      tracks: p.tracks.map((t) => (t.id !== track.id ? t : { ...t, inserts: t.inserts.map((fx) => (fx.id === fxId ? { ...fx, ...patch } : fx)) })),
    }), 'Edit insert');
  };
  const updateFxParam = (track: MPTrack, fxId: string, key: string, value: MPParamValue) => {
    api.updateProject((p) => ({
      ...p,
      updatedAt: new Date().toISOString(),
      tracks: p.tracks.map((t) => (t.id !== track.id ? t : { ...t, inserts: t.inserts.map((fx) => (fx.id === fxId ? { ...fx, params: { ...fx.params, [key]: value } } : fx)) })),
    }), 'Edit insert parameter');
  };
  const removeFx = (track: MPTrack, fxId: string) => {
    api.updateProject((p) => ({
      ...p,
      updatedAt: new Date().toISOString(),
      tracks: p.tracks.map((t) => (t.id !== track.id ? t : { ...t, inserts: t.inserts.filter((fx) => fx.id !== fxId) })),
    }), 'Remove insert');
  };
  const addFx = (track: MPTrack, plugin: MusicPluginManifest) => {
    if (track.inserts.some((fx) => fx.pluginId === plugin.id)) { api.toast(`${plugin.name} is already on ${track.name}.`, 'info'); return; }
    const fx: MPEffectInstance = { id: mpUid('fx'), pluginId: plugin.id, name: plugin.name, enabled: true, params: defaultParams(plugin) };
    api.updateProject((p) => ({
      ...p,
      updatedAt: new Date().toISOString(),
      tracks: p.tracks.map((t) => (t.id !== track.id ? t : { ...t, inserts: [...t.inserts, fx] })),
    }), `Add ${plugin.name}`);
    api.toast(`Added ${plugin.name} to ${track.name}.`, 'success');
  };
  const updateInstrumentParam = (track: MPTrack, key: string, value: MPParamValue) => {
    if (!track.instrument) return;
    api.updateTrack(track.id, { instrument: { ...track.instrument, params: { ...track.instrument.params, [key]: value } } });
  };
  return { updateFx, updateFxParam, removeFx, addFx, updateInstrumentParam };
}

function FxParamControl({ def, value, onChange }: { def: MusicParamDef; value: MPParamValue | undefined; onChange: (v: MPParamValue) => void }) {
  const current = value === undefined ? def.default : value;
  if (def.kind === 'select' && def.options) {
    return (
      <label className="wc-select-row">
        <span>{def.label}</span>
        <select value={String(current)} onChange={(e) => onChange(e.target.value)}>
          {def.options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </label>
    );
  }
  if (def.kind === 'toggle' || typeof def.default === 'boolean') {
    return (
      <label className="wc-toggle-row">
        <input type="checkbox" checked={Boolean(current)} onChange={(e) => onChange(e.target.checked)} />
        <span>{def.label}</span>
      </label>
    );
  }
  const min = def.min ?? 0, max = def.max ?? 1, step = def.step ?? 0.01;
  return <Range compact label={def.label} value={Number(current)} min={min} max={max} step={step} unit={def.unit ? ` ${def.unit}` : ''} onChange={onChange} />;
}

function paramRange(key: string, raw: number): { min: number; max: number; step: number } {
  const k = key.toLowerCase();
  let min = 0, max = Math.max(1, Math.abs(raw) * 2), step = 0.01;
  if (k.includes('cutoff') || k.includes('freq')) { min = 40; max = 14000; step = 10; }
  else if (k.includes('resonance') || k === 'q') { min = 0.1; max = 14; step = 0.1; }
  else if (k.includes('attack') || k.includes('release') || k.includes('decay')) { min = 0.001; max = 3; step = 0.005; }
  else if (k.includes('sustain') || k.includes('mix') || k.includes('amount') || k.includes('depth') || k.includes('morph')) { min = 0; max = k.includes('morph') ? 1 : 1; step = 0.01; }
  else if (k.includes('detune')) { min = 0; max = 60; step = 1; }
  else if (k.includes('ratio') || k.includes('index') || k.includes('harmonics') || k.includes('density')) { min = 0.1; max = Math.max(8, raw * 2); step = 0.1; }
  else if (k.startsWith('h') && k.length <= 2) { min = 0; max = 1; step = 0.01; }
  else if (k === 'octaves' || k === 'repeats' || k === 'pitchshift') { min = k === 'pitchshift' ? -24 : 1; max = 24; step = 1; }
  return { min, max: Math.max(max, raw), step };
}

// ---------- BITWIG WORKSPACE ----------

const BW_MOD_PARAMS: { id: MPAutomationParam; label: string }[] = [
  { id: 'volumeDb', label: 'Volume' },
  { id: 'pan', label: 'Pan' },
  { id: 'filter', label: 'Filter' },
  { id: 'sendReverb', label: 'Reverb send' },
  { id: 'sendDelay', label: 'Delay send' },
];

const BW_SHAPES = [
  { id: 'lfoSlow', label: 'LFO slow (4 beats)' },
  { id: 'lfoFast', label: 'LFO fast (1 beat)' },
  { id: 'rampUp', label: 'Ramp up' },
  { id: 'rampDown', label: 'Ramp down' },
  { id: 'random', label: 'Random steps' },
];

function bwBaseAndAmp(param: MPAutomationParam, track: MPTrack): { base: number; amp: number; min: number; max: number } {
  switch (param) {
    case 'volumeDb': return { base: clampParam(track.volumeDb, -36, 6), amp: 6, min: -60, max: 12 };
    case 'pan': return { base: track.pan, amp: 0.85, min: -0.95, max: 0.95 };
    case 'filter': return { base: 0.85, amp: 0.6, min: 0.05, max: 1 };
    case 'sendReverb': return { base: track.sends.reverb, amp: 0.5, min: 0, max: 1 };
    case 'sendDelay': return { base: track.sends.delay, amp: 0.5, min: 0, max: 1 };
    default: return { base: 0.5, amp: 0.5, min: 0, max: 1 };
  }
}

function buildModPoints(shape: string, param: MPAutomationParam, track: MPTrack, beats: number): { beat: number; value: number }[] {
  const { base, amp, min, max } = bwBaseAndAmp(param, track);
  const pts: { beat: number; value: number }[] = [];
  let seed = 0;
  for (let i = 0; i < 13; i++) seed = (seed * 31 + track.name.charCodeAt(i % Math.max(1, track.name.length)) + i * 7) >>> 0;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const step = shape === 'random' ? 1 : 0.25;
  const count = Math.round(beats / step);
  for (let i = 0; i <= count; i++) {
    const beat = i * step;
    let off = 0;
    if (shape === 'lfoSlow') off = Math.sin((beat / 4) * Math.PI * 2);
    else if (shape === 'lfoFast') off = Math.sin((beat / 1) * Math.PI * 2);
    else if (shape === 'rampUp') off = -1 + 2 * (beat / beats);
    else if (shape === 'rampDown') off = 1 - 2 * (beat / beats);
    else off = rnd() * 2 - 1;
    pts.push({ beat, value: Number(clampParam(base + off * amp, min, max).toFixed(3)) });
  }
  return pts;
}

export function BitwigWorkspace({ api }: DawWorkspaceProps) {
  const { project } = api;
  const tracks = project.tracks.filter((t) => t.kind !== 'bus');
  const [modParam, setModParam] = useState<MPAutomationParam>('filter');
  const [modShape, setModShape] = useState('lfoSlow');
  const [modBeats, setModBeats] = useState(16);
  const [deviceOpen, setDeviceOpen] = useState<string | null>(null);
  const selected = api.selectedTrack;
  const { updateFx, updateFxParam, removeFx, addFx } = useTrackUpdaters(api);
  const effectPlugins = useMemo(() => api.plugins.filter((p) => p.kind !== 'midi'), [api.plugins]);
  const midiPlugins = useMemo(() => api.plugins.filter((p) => p.kind === 'midi'), [api.plugins]);
  const selectedLanes = project.automation.filter((a) => a.trackId === api.selectedTrackId);
  const arrangementClips = project.clips.filter((c) => c.sessionSlot === null || c.sessionSlot === undefined);
  const scenes = [0, 1, 2, 3];
  const timelineBeats = Math.max(project.loopEnd || 0, ...arrangementClips.map((c) => c.startBeat + c.lengthBeats), 16);

  const createModulation = () => {
    if (!selected) { api.toast('Select a track first.', 'info'); return; }
    const points = buildModPoints(modShape, modParam, selected, modBeats);
    const lane: MPAutomation = {
      id: mpUid('aut'), name: `Modulator: ${BW_MOD_PARAMS.find((x) => x.id === modParam)?.label || modParam} (${BW_SHAPES.find((x) => x.id === modShape)?.label || modShape})`,
      trackId: selected.id, param: modParam, points, enabled: true,
    };
    api.updateProject((p) => ({
      ...p, updatedAt: new Date().toISOString(),
      automation: [...p.automation.filter((a) => !(a.trackId === selected.id && a.param === modParam)), lane],
    }), 'Create modulation lane');
    api.toast(`Wrote ${points.length} automation points for ${selected.name}. The engine plays this lane during playback and render.`, 'success');
  };

  const toggleLane = (id: string, enabled: boolean) => {
    api.updateProject((p) => ({ ...p, automation: p.automation.map((a) => (a.id === id ? { ...a, enabled } : a)) }), 'Toggle automation');
  };
  const removeLane = (id: string) => {
    api.updateProject((p) => ({ ...p, automation: p.automation.filter((a) => a.id !== id) }), 'Delete automation');
  };
  const addSessionClip = (track: MPTrack, slot: number) => {
    const clip = api.addClip({ trackId: track.id, kind: track.kind === 'audio' ? 'audio' : 'midi', name: `${track.name} · Slot ${slot + 1}`, startBeat: 0, lengthBeats: 4, sessionSlot: slot, notes: [] });
    api.selectClip(clip.id, track.id);
    api.toast(`Created session clip on ${track.name}. Open the piano roll or record to fill it.`, 'info');
  };

  return (
    <div className="bw-root">
      <div className="bw-top">
        <div className="bw-brand"><span className="bw-dot" />BITWIG-STYLE · CLIP LAUNCHER + MODULAR DEVICES</div>
        <div className="bw-transport">
          <button className={`wc-btn ${api.playing && api.activeSceneSlot !== null ? 'wc-btn-on' : ''}`} onClick={() => api.play({ mode: 'arrangement', fromBeat: Math.max(0, api.playheadBeat) })}>▶ Play Arrangement</button>
          <button className="wc-btn" onClick={api.stop}>■ Stop</button>
          {api.playing && <span className="wc-live">LIVE {api.activeSceneSlot !== null ? `· Scene ${api.activeSceneSlot + 1}` : '· Arrangement'}</span>}
        </div>
        <div className="bw-groove">
          <Range compact label="Swing" value={project.swing} min={0} max={0.75} step={0.01} onChange={(v) => api.updateProject((p) => ({ ...p, swing: v }), 'Swing')} />
          <Range compact label="Humanize" value={project.humanize} min={0} max={1} step={0.01} onChange={(v) => api.updateProject((p) => ({ ...p, humanize: v }), 'Humanize')} />
        </div>
      </div>

      <div className="bw-grid">
        <section className="bw-panel bw-launcher">
          <div className="bw-panel-head">
            <b>Clip Launcher</b>
            <span>Session clips launch per scene (looped)</span>
          </div>
          <div className="bw-launch-grid" style={{ gridTemplateColumns: `110px repeat(${tracks.length}, minmax(86px, 1fr))` }}>
            <div className="bw-corner">Scene</div>
            {tracks.map((t) => (
              <button key={t.id} className={`bw-track-head${api.selectedTrackId === t.id ? ' sel' : ''}`} onClick={() => api.selectTrack(t.id)} title="Select track">
                <i style={{ background: t.color }} />{t.name}
              </button>
            ))}
            {scenes.map((slot) => (
              <div className="bw-scene-row" key={slot} style={{ display: 'contents' }}>
                <button
                  className={`bw-scene-btn${api.playing && api.activeSceneSlot === slot ? ' on' : ''}`}
                  onClick={() => api.launchScene(slot)}
                  title={`Launch all clips in scene ${slot + 1}`}
                >▶ Scene {slot + 1}</button>
                {tracks.map((t) => {
                  const clip = project.clips.find((c) => c.trackId === t.id && c.sessionSlot === slot);
                  const armedNow = api.playing && api.activeSceneSlot === slot;
                  return (
                    <div className="bw-cell" key={t.id}>
                      {clip ? (
                        <button
                          className={`bw-clip${api.selectedClipId === clip.id ? ' sel' : ''}${armedNow ? ' playing' : ''}${clip.muted ? ' muted' : ''}`}
                          style={{ borderLeftColor: t.color }}
                          onClick={() => { api.selectClip(clip.id, t.id); }}
                          onDoubleClick={() => { api.selectClip(clip.id, t.id); api.play({ mode: 'session', sceneSlot: slot }); }}
                          title="Click selects. Double-click launches this scene."
                        >
                          <span>{clip.name}</span>
                          <em>{clip.kind === 'midi' ? `${clip.notes?.length || 0} notes` : 'audio'} · {clip.lengthBeats}b</em>
                          {armedNow && <i className="bw-clip-play">▶</i>}
                        </button>
                      ) : (
                        <button className="bw-empty" onClick={() => addSessionClip(t, slot)} title={`Create session clip on ${t.name}`}>+ clip</button>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          {api.selectedClip && api.selectedClip.sessionSlot !== null && api.selectedClip.sessionSlot !== undefined && (
            <div className="bw-clip-actions">
              <span>Selected: <b>{api.selectedClip.name}</b></span>
              {api.selectedClip.kind === 'midi' && <button className="wc-btn" onClick={() => api.openPianoRoll(api.selectedClip!.id)}>Open Note Editor</button>}
              <button className="wc-btn" onClick={() => api.updateClip(api.selectedClip!.id, { muted: !api.selectedClip!.muted })}>{api.selectedClip.muted ? 'Unmute' : 'Mute'} clip</button>
            </div>
          )}
        </section>

        <section className="bw-panel bw-arranger">
          <div className="bw-panel-head"><b>Arranger</b><span>{timelineBeats} beats · click to play from position</span></div>
          <div className="bw-arr">
            {tracks.map((t) => (
              <div className="bw-arr-row" key={t.id}>
                <span className="bw-arr-name"><i style={{ background: t.color }} />{t.name}</span>
                <div className="bw-arr-lane" onClick={(e) => {
                  const el = e.currentTarget;
                  const rect = el.getBoundingClientRect();
                  const beat = Math.max(0, Math.min(timelineBeats, ((e.clientX - rect.left) / rect.width) * timelineBeats));
                  api.play({ mode: 'arrangement', fromBeat: Math.floor(beat * 4) / 4 });
                }}>
                  {arrangementClips.filter((c) => c.trackId === t.id).map((c) => (
                    <button
                      key={c.id}
                      className={`bw-arr-clip${api.selectedClipId === c.id ? ' sel' : ''}`}
                      style={{ left: `${(c.startBeat / timelineBeats) * 100}%`, width: `${Math.max(2, (c.lengthBeats / timelineBeats) * 100)}%`, background: `${t.color}2e`, borderColor: t.color }}
                      onClick={(e) => { e.stopPropagation(); api.selectClip(c.id, t.id); }}
                      onDoubleClick={(e) => { e.stopPropagation(); if (c.kind === 'midi') api.openPianoRoll(c.id); else api.selectClip(c.id, t.id); }}
                      title={`${c.name} · beat ${c.startBeat} · ${c.lengthBeats} beats`}
                    >{c.name}</button>
                  ))}
                  {api.playheadBeat >= 0 && <div className="bw-arr-playhead" style={{ left: `${clampParam(api.playheadBeat, 0, timelineBeats) / timelineBeats * 100}%` }} />}
                </div>
              </div>
            ))}
          </div>
        </section>

        <aside className="bw-panel bw-inspector">
          <div className="bw-panel-head"><b>Inspector</b><span>{selected ? selected.name : 'No track selected'}</span></div>
          {!selected ? (
            <p className="wc-muted">Select a track in the launcher, arranger or mixer to edit its devices and macros.</p>
          ) : (
            <>
              <div className="bw-macros">
                <div className="bw-sub">Macros · {selected.name}</div>
                <div className="bw-macro-grid">
                  <Range compact label="Volume" value={selected.volumeDb} min={-48} max={6} step={0.5} unit=" dB" onChange={(v) => api.updateTrack(selected.id, { volumeDb: v })} />
                  <Range compact label="Pan" value={selected.pan} min={-1} max={1} step={0.01} onChange={(v) => api.updateTrack(selected.id, { pan: v })} />
                  <Range compact label="Reverb send" value={selected.sends.reverb} min={0} max={1} step={0.01} onChange={(v) => api.updateTrack(selected.id, { sends: { ...selected.sends, reverb: v } })} />
                  <Range compact label="Delay send" value={selected.sends.delay} min={0} max={1} step={0.01} onChange={(v) => api.updateTrack(selected.id, { sends: { ...selected.sends, delay: v } })} />
                </div>
              </div>

              <div className="bw-sub">Device chain</div>
              <div className="bw-chain">
                <div className="bw-device bw-device-inst">
                  <span>Instrument</span>
                  <b>{selected.instrument?.name || (selected.kind === 'audio' ? 'Audio input' : 'No instrument')}</b>
                </div>
                {selected.inserts.filter((fx) => { const pl = api.plugins.find((p) => p.id === fx.pluginId) || pluginById(fx.pluginId); return pl?.kind !== 'midi'; }).map((fx) => {
                  const pl = api.plugins.find((p) => p.id === fx.pluginId) || pluginById(fx.pluginId);
                  if (!pl) return null;
                  const open = deviceOpen === fx.id;
                  return (
                    <div className={`bw-device${fx.enabled ? '' : ' off'}${open ? ' open' : ''}`} key={fx.id}>
                      <div className="bw-device-head">
                        <input type="checkbox" checked={fx.enabled} onChange={(e) => updateFx(selected, fx.id, { enabled: e.target.checked })} title="Enable device" />
                        <button className="bw-device-name" onClick={() => setDeviceOpen(open ? null : fx.id)}>{fx.name}</button>
                        <button className="wc-x" onClick={() => removeFx(selected, fx.id)} title="Remove device">✕</button>
                      </div>
                      {open && (
                        <div className="bw-device-params">
                          {pl.params.map((def) => (
                            <FxParamControl key={def.key} def={def} value={fx.params[def.key]} onChange={(v) => updateFxParam(selected, fx.id, def.key, v)} />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="bw-add-row">
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const pl = effectPlugins.find((p) => p.id === e.target.value);
                    if (pl) addFx(selected, pl);
                    e.target.value = '';
                  }}
                >
                  <option value="">+ Add audio device…</option>
                  {effectPlugins.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>

              <div className="bw-sub">Note FX (MIDI devices)</div>
              <div className="bw-chain">
                {selected.inserts.filter((fx) => { const pl = api.plugins.find((p) => p.id === fx.pluginId) || pluginById(fx.pluginId); return pl?.kind === 'midi'; }).map((fx) => {
                  const pl = api.plugins.find((p) => p.id === fx.pluginId) || pluginById(fx.pluginId);
                  if (!pl) return null;
                  const open = deviceOpen === fx.id;
                  return (
                    <div className={`bw-device bw-midi${fx.enabled ? '' : ' off'}${open ? ' open' : ''}`} key={fx.id}>
                      <div className="bw-device-head">
                        <input type="checkbox" checked={fx.enabled} onChange={(e) => updateFx(selected, fx.id, { enabled: e.target.checked })} title="Enable note FX" />
                        <button className="bw-device-name" onClick={() => setDeviceOpen(open ? null : fx.id)}>{fx.name}</button>
                        <button className="wc-x" onClick={() => removeFx(selected, fx.id)} title="Remove note FX">✕</button>
                      </div>
                      {open && (
                        <div className="bw-device-params">
                          {pl.params.map((def) => (
                            <FxParamControl key={def.key} def={def} value={fx.params[def.key]} onChange={(v) => updateFxParam(selected, fx.id, def.key, v)} />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="bw-add-row">
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const pl = midiPlugins.find((p) => p.id === e.target.value);
                    if (pl) addFx(selected, pl);
                    e.target.value = '';
                  }}
                >
                  <option value="">+ Add Note FX…</option>
                  {midiPlugins.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
            </>
          )}
        </aside>

        <section className="bw-panel bw-modulators">
          <div className="bw-panel-head"><b>Modulators</b><span>Writes real automation lanes that the engine plays back</span></div>
          <div className="bw-mod-build">
            <label>Target
              <select value={modParam} onChange={(e) => setModParam(e.target.value as MPAutomationParam)}>
                {BW_MOD_PARAMS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
            <label>Shape
              <select value={modShape} onChange={(e) => setModShape(e.target.value)}>
                {BW_SHAPES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </label>
            <label>Length
              <select value={modBeats} onChange={(e) => setModBeats(Number(e.target.value))}>
                {[4, 8, 16, 32].map((b) => <option key={b} value={b}>{b} beats</option>)}
              </select>
            </label>
            <button className="wc-btn wc-btn-accent" disabled={!selected} onClick={createModulation}>Create modulation lane</button>
          </div>
          <div className="bw-lanes">
            {selectedLanes.length === 0 && <p className="wc-muted">No automation lanes on {selected?.name || 'the selected track'} yet. Create one above, or add a lane from the Mixer.</p>}
            {selectedLanes.map((a) => {
              const vals = a.points.map((p) => p.value);
              const mn = Math.min(...vals), mx = Math.max(...vals);
              const span = mx - mn || 1;
              const beatMax = Math.max(1, ...a.points.map((p) => p.beat));
              const pts = a.points.map((p) => `${(p.beat / beatMax) * 240},${34 - ((p.value - mn) / span) * 28}`).join(' ');
              return (
                <div className={`bw-lane${a.enabled ? '' : ' off'}`} key={a.id}>
                  <label className="bw-lane-name">
                    <input type="checkbox" checked={a.enabled} onChange={(e) => toggleLane(a.id, e.target.checked)} />
                    <span title={a.name}>{a.name}</span>
                  </label>
                  <svg viewBox="0 0 240 40" className="bw-lane-svg" preserveAspectRatio="none" aria-label={`Automation lane ${a.name}`}>
                    <polyline points={pts} fill="none" stroke={selected?.color || '#ff8a3d'} strokeWidth="1.6" />
                    {a.points.map((p, i) => <circle key={i} cx={(p.beat / beatMax) * 240} cy={34 - ((p.value - mn) / span) * 28} r="1.8" fill="#fff" />)}
                  </svg>
                  <span className="bw-lane-count">{a.points.length} pts</span>
                  <button className="wc-x" onClick={() => removeLane(a.id)} title="Delete lane">✕</button>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}

// ---------- REASON WORKSPACE ----------

function ReasonKnob({ label, value, min, max, step, unit = '', onChange }: { label: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void }) {
  const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  const pct = clampParam((value - min) / (max - min || 1), 0, 1);
  return (
    <label className="rs-knob">
      <span className="rs-knob-dial" style={{ ['--rs-turn' as any]: `${-135 + pct * 270}deg` }}>
        <i />
        <input type="range" min={min} max={max} step={step} value={clampParam(value, min, max)} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
      </span>
      <span className="rs-knob-label">{label}</span>
      <b className="rs-knob-val">{value.toFixed(digits)}{unit}</b>
    </label>
  );
}

export function ReasonWorkspace({ api }: DawWorkspaceProps) {
  const { project } = api;
  const [flipped, setFlipped] = useState(false);
  const [instPick, setInstPick] = useState(INSTRUMENT_PRESETS[0].id);
  const [fxPick, setFxPick] = useState(BUILTIN_PLUGINS.find((p) => p.kind === 'effect')?.id || '');
  const [seqTrackId, setSeqTrackId] = useState<string | null>(null);
  const selected = api.selectedTrack;
  const { updateFx, updateFxParam, removeFx, updateInstrumentParam, addFx } = useTrackUpdaters(api);
  const regular = project.tracks.filter((t) => t.kind !== 'bus');
  const effectPlugins = useMemo(() => api.plugins.filter((p) => p.kind === 'effect' || p.kind === 'utility'), [api.plugins]);
  const seqTrack = project.tracks.find((t) => t.id === (seqTrackId || api.selectedTrackId)) || null;
  const seqClips = seqTrack ? project.clips.filter((c) => c.trackId === seqTrack.id) : [];

  const addInstrument = () => {
    const preset = INSTRUMENT_PRESETS.find((p) => p.id === instPick) || INSTRUMENT_PRESETS[0];
    const kind: MPTrack['kind'] = preset.engine === 'drum' ? 'drum' : 'midi';
    const track = api.addTrack({
      name: preset.name, kind, instrument: { engine: preset.engine, presetId: preset.id, name: preset.name, params: { ...preset.params } },
    });
    api.selectTrack(track.id);
    setSeqTrackId(track.id);
    api.toast(`Added device "${preset.name}" as a new track.`, 'success');
  };
  const addEffect = () => {
    if (!selected) { api.toast('Select a track first.', 'info'); return; }
    const pl = effectPlugins.find((p) => p.id === fxPick);
    if (pl) addFx(selected, pl);
  };

  // Routing diagram geometry.
  const W = 960, H = 330;
  const n = Math.max(1, regular.length);
  const pos = new Map<string, { x: number; y: number }>();
  regular.forEach((t, i) => {
    const x = n === 1 ? W / 2 : 70 + i * ((W - 140) / (n - 1));
    pos.set(t.id, { x, y: 58 });
  });
  const masterPos = { x: W / 2, y: 292 };
  const revPos = { x: 130, y: 292 };
  const delPos = { x: 260, y: 292 };
  const cable = (a: { x: number; y: number }, b: { x: number; y: number }) => `M ${a.x} ${a.y + 26} C ${a.x} ${a.y + 110}, ${b.x} ${b.y - 90}, ${b.x} ${b.y - 26}`;

  return (
    <div className="rs-root">
      <div className="rs-top">
        <div className="rs-brand"><span className="rs-logo" />REASON-STYLE · VIRTUAL RACK</div>
        <div className="rs-toolbar">
          <select value={instPick} onChange={(e) => setInstPick(e.target.value)} title="Instrument preset for the new device">
            {INSTRUMENT_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.engine}</option>)}
          </select>
          <button className="wc-btn wc-btn-accent" onClick={addInstrument}>+ Instrument Device</button>
          <select value={fxPick} onChange={(e) => setFxPick(e.target.value)} title="Effect for the selected track">
            {effectPlugins.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button className="wc-btn" disabled={!selected} onClick={addEffect}>+ Effect to {selected?.name || 'track'}</button>
          <button className={`wc-btn${flipped ? ' wc-btn-accent' : ''}`} onClick={() => setFlipped((f) => !f)}>{flipped ? 'Show Rack' : 'Flip Rack / Cabling'}</button>
        </div>
        <div className="rs-transport">
          <button className="wc-btn" onClick={() => api.play({ mode: 'arrangement', fromBeat: Math.max(0, api.playheadBeat) })}>▶ Play</button>
          <button className="wc-btn" onClick={api.stop}>■ Stop</button>
          <button className={`wc-btn${api.recording ? ' rec-on' : ''}`} onClick={api.record}>{api.recording ? '● Recording' : '● Rec'}</button>
        </div>
      </div>

      {flipped ? (
        <div className="rs-cabling">
          <div className="rs-cabling-head">
            <b>Rear panel · signal routing</b>
            <span>Audio path: track → master or bus. Send cables connect only when a send is above 0.</span>
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} className="rs-cable-svg" role="img" aria-label="Signal routing diagram">
            <rect x="0" y="0" width={W} height={H} fill="#17120f" />
            {regular.map((t) => {
              const a = pos.get(t.id)!;
              const targetId = t.output && t.output !== 'master' && pos.has(t.output) ? t.output : null;
              const b = targetId ? pos.get(targetId)! : masterPos;
              return (
                <g key={`c-${t.id}`}>
                  <path d={cable(a, b)} fill="none" stroke={t.color} strokeWidth="2.4" opacity="0.85" />
                  {(t.sends.reverb > 0 || t.sends.delay > 0) && (
                    <>
                      {t.sends.reverb > 0 && <path d={cable(a, revPos)} fill="none" stroke="#e0b34a" strokeWidth={1 + t.sends.reverb * 4} opacity="0.75" />}
                      {t.sends.delay > 0 && <path d={cable(a, delPos)} fill="none" stroke="#4ab6e0" strokeWidth={1 + t.sends.delay * 4} opacity="0.75" />}
                    </>
                  )}
                </g>
              );
            })}
            <path d={cable(revPos, masterPos)} fill="none" stroke="#e0b34a" strokeWidth="2" opacity="0.8" />
            <path d={cable(delPos, masterPos)} fill="none" stroke="#4ab6e0" strokeWidth="2" opacity="0.8" />
            {regular.map((t) => {
              const a = pos.get(t.id)!;
              return (
                <g key={`n-${t.id}`} onClick={() => api.selectTrack(t.id)} style={{ cursor: 'pointer' }}>
                  <rect x={a.x - 46} y={a.y - 24} width="92" height="50" rx="4" fill="#261c18" stroke={api.selectedTrackId === t.id ? '#ffb35c' : t.color} strokeWidth="1.4" />
                  <text x={a.x} y={a.y - 4} textAnchor="middle" fontSize="9" fill="#f3e7df" fontWeight="700">{t.name.slice(0, 12)}</text>
                  <text x={a.x} y={a.y + 10} textAnchor="middle" fontSize="8" fill="#b9a79b">→ {t.output === 'master' || !t.output ? 'Master' : (project.tracks.find((x) => x.id === t.output)?.name || 'Master')}</text>
                  <text x={a.x} y={a.y + 21} textAnchor="middle" fontSize="7" fill="#9a887c">Rv {Math.round(t.sends.reverb * 100)}% · Dl {Math.round(t.sends.delay * 100)}%</text>
                </g>
              );
            })}
            {[{ p: revPos, label: 'Reverb Return', note: `${Math.round(project.master.returnReverb * 100)}%`, c: '#e0b34a' }, { p: delPos, label: 'Delay Return', note: `${Math.round(project.master.returnDelay * 100)}%`, c: '#4ab6e0' }].map((r) => (
              <g key={r.label}>
                <rect x={r.p.x - 56} y={r.p.y - 24} width="112" height="48" rx="4" fill="#241a15" stroke={r.c} />
                <text x={r.p.x} y={r.p.y - 4} textAnchor="middle" fontSize="9" fill="#f3e7df" fontWeight="700">{r.label}</text>
                <text x={r.p.x} y={r.p.y + 10} textAnchor="middle" fontSize="8" fill="#b9a79b">Level {r.note}</text>
              </g>
            ))}
            <g>
              <rect x={masterPos.x - 70} y={masterPos.y - 26} width="140" height="54" rx="4" fill="#2c1f1a" stroke="#ff5a4a" strokeWidth="1.6" />
              <text x={masterPos.x} y={masterPos.y - 5} textAnchor="middle" fontSize="10" fill="#fff" fontWeight="700">Master Output</text>
              <text x={masterPos.x} y={masterPos.y + 10} textAnchor="middle" fontSize="8" fill="#c9b6aa">Vol {project.master.volumeDb.toFixed(1)} dB · {project.master.effects.filter((e) => e.enabled).length} master FX</text>
            </g>
          </svg>
          <div className="rs-cable-legend">
            <span><i style={{ background: '#ffb35c' }} /> Track audio</span>
            <span><i style={{ background: '#e0b34a' }} /> Reverb send (width = level)</span>
            <span><i style={{ background: '#4ab6e0' }} /> Delay send (width = level)</span>
          </div>
        </div>
      ) : (
        <div className="rs-rack">
          {regular.map((t) => {
            const preset = t.instrument ? instrumentPresetById(t.instrument.presetId) : null;
            const instParams = t.instrument ? { ...(preset?.params || {}), ...t.instrument.params } : {};
            const numericParams = Object.entries(instParams).filter(([, v]) => typeof v === 'number').slice(0, 2);
            const isSel = api.selectedTrackId === t.id;
            return (
              <div className={`rs-module${isSel ? ' sel' : ''}`} key={t.id} onClick={() => api.selectTrack(t.id)} style={{ borderColor: isSel ? t.color : undefined }}>
                <div className="rs-module-side" style={{ background: t.color }}>
                  <span>{t.kind === 'audio' ? 'AUDIO' : t.kind === 'drum' ? 'DRUM' : 'SYNTH'}</span>
                  <b>{t.name}</b>
                  <em>{t.instrument?.engine?.toUpperCase() || 'INPUT'}</em>
                </div>
                <div className="rs-module-body">
                  <div className="rs-module-head">
                    <b>{t.name}</b>
                    <span>{t.instrument ? `${t.instrument.name} · ${t.instrument.engine}` : 'Audio channel strip'}</span>
                    <div className="rs-module-btns">
                      <button className={`rs-tiny${t.mute ? ' on' : ''}`} onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { mute: !t.mute }); }}>M</button>
                      <button className={`rs-tiny${t.solo ? ' on' : ''}`} onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { solo: !t.solo }); }}>S</button>
                      <button className={`rs-tiny${t.arm ? ' rec' : ''}`} onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { arm: !t.arm }); }}>●</button>
                    </div>
                  </div>
                  <div className="rs-knob-row">
                    <ReasonKnob label="Level" value={t.volumeDb} min={-48} max={6} step={0.5} unit=" dB" onChange={(v) => api.updateTrack(t.id, { volumeDb: v })} />
                    <ReasonKnob label="Pan" value={t.pan} min={-1} max={1} step={0.01} onChange={(v) => api.updateTrack(t.id, { pan: v })} />
                    <ReasonKnob label="Reverb" value={t.sends.reverb} min={0} max={1} step={0.01} onChange={(v) => api.updateTrack(t.id, { sends: { ...t.sends, reverb: v } })} />
                    <ReasonKnob label="Delay" value={t.sends.delay} min={0} max={1} step={0.01} onChange={(v) => api.updateTrack(t.id, { sends: { ...t.sends, delay: v } })} />
                    {numericParams.map(([key, raw]) => {
                      if (!t.instrument) return null;
                      const rg = paramRange(key, raw as number);
                      return <ReasonKnob key={key} label={key} value={raw as number} min={rg.min} max={rg.max} step={rg.step} onChange={(v) => updateInstrumentParam(t, key, v)} />;
                    })}
                    <button className="rs-audition" onClick={(e) => { e.stopPropagation(); api.previewNote(t.id, t.kind === 'drum' ? 36 : 60, 0.8); }} title="Audition this module">▶ Audition</button>
                  </div>
                </div>
                {t.inserts.length > 0 && (
                  <div className="rs-fx-row">
                    {t.inserts.filter((fx) => { const pl = api.plugins.find((p) => p.id === fx.pluginId) || pluginById(fx.pluginId); return pl?.kind !== 'midi'; }).map((fx) => {
                      const pl = api.plugins.find((p) => p.id === fx.pluginId) || pluginById(fx.pluginId);
                      if (!pl) return null;
                      const defs = pl.params.slice(0, 3);
                      return (
                        <div className={`rs-fx${fx.enabled ? '' : ' off'}`} key={fx.id} onClick={(e) => e.stopPropagation()}>
                          <div className="rs-fx-head">
                            <input type="checkbox" checked={fx.enabled} onChange={(e) => updateFx(t, fx.id, { enabled: e.target.checked })} title="Enable effect" />
                            <b>{fx.name}</b>
                            <button className="wc-x" onClick={() => removeFx(t, fx.id)} title="Remove effect">✕</button>
                          </div>
                          <div className="rs-knob-row">
                            {defs.map((d) => <FxParamControl key={d.key} def={d} value={fx.params[d.key]} onChange={(v) => updateFxParam(t, fx.id, d.key, v)} />)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="rs-bottom">
        {selected && (
          <div className="rs-inspector">
            <div className="rs-insp-head">
              <b>Selected: {selected.name}</b>
              <span>{selected.kind} · output → {selected.output === 'master' || !selected.output ? 'Master' : (project.tracks.find((x) => x.id === selected.output)?.name || 'Master')}</span>
              <button className="wc-btn" onClick={() => api.engine.auditionInstrument(instrumentPresetById(selected.instrument?.presetId || 'analog.saw_lead'), 60, 0.6)}>Preview instrument</button>
            </div>
            <div className="rs-insp-params">
              {selected.instrument && Object.entries(selected.instrument.params).filter(([, v]) => typeof v === 'number').map(([key, raw]) => {
                const rg = paramRange(key, raw as number);
                return (
                  <Range key={key} compact label={key} value={raw as number} min={rg.min} max={rg.max} step={rg.step} onChange={(v) => updateInstrumentParam(selected, key, v)} />
                );
              })}
              {selected.instrument && Object.entries(selected.instrument.params).filter(([, v]) => typeof v === 'number').length === 0 && (
                <span className="wc-muted">This device uses its preset defaults. Use the Audition button or the Rack knobs for level, sends and effects.</span>
              )}
              {!selected.instrument && <span className="wc-muted">Audio track: load an audio clip from the Sound Library to play audio through this channel.</span>}
            </div>
          </div>
        )}
        <div className="rs-sequencer">
          <div className="rs-seq-tracks">
            <b>Sequencer</b>
            {regular.map((t) => (
              <button
                key={t.id}
                className={`rs-seq-track${(seqTrackId || api.selectedTrackId) === t.id ? ' sel' : ''}`}
                onClick={() => { setSeqTrackId(t.id); api.selectTrack(t.id); }}
              >
                <i style={{ background: t.color }} />{t.name}
                <span className="rs-seq-flags">
                  <em className={t.mute ? 'on' : ''} onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { mute: !t.mute }); }}>M</em>
                  <em className={t.solo ? 'on' : ''} onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { solo: !t.solo }); }}>S</em>
                  <em className={t.arm ? 'on rec' : ''} onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { arm: !t.arm }); }}>●</em>
                </span>
              </button>
            ))}
          </div>
          <div className="rs-seq-lanes">
            {!seqTrack ? <p className="wc-muted">Select a track to see its clips.</p> : (
              <>
                <div className="rs-seq-head">
                  <span>{seqTrack.name} clips</span>
                  <button className="wc-btn" onClick={() => { const c = api.addClip({ trackId: seqTrack.id, kind: seqTrack.kind === 'audio' ? 'audio' : 'midi', name: `${seqTrack.name} Clip`, startBeat: 0, lengthBeats: 4, notes: [] }); api.selectClip(c.id, seqTrack.id); }}>+ Clip</button>
                </div>
                <div className="rs-seq-strip">
                  {seqClips.length === 0 && <span className="wc-muted">No clips. Add a clip to this track.</span>}
                  {seqClips.map((c) => (
                    <button
                      key={c.id}
                      className={`rs-seq-clip${api.selectedClipId === c.id ? ' sel' : ''}`}
                      onClick={() => api.selectClip(c.id, seqTrack.id)}
                      onDoubleClick={() => { api.selectClip(c.id, seqTrack.id); api.play({ fromBeat: c.startBeat, mode: 'arrangement' }); }}
                      title="Double-click plays from this clip"
                    >
                      <b>{c.sessionSlot !== null && c.sessionSlot !== undefined ? `Slot ${c.sessionSlot + 1} · ` : ''}{c.name}</b>
                      <em>beat {c.startBeat} · {c.lengthBeats}b · {c.kind === 'midi' ? `${c.notes?.length || 0} notes` : 'audio'}</em>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- PRO TOOLS WORKSPACE ----------

type PtTake = { name: string; savedAt: string; notes: MPNote[] };
const PT_PLAYLIST_KEY = 'modus.music.pro.protools.playlists.v1';
type PtMode = 'select' | 'grabber' | 'trim' | 'scrub';

function readPlaylists(): Record<string, PtTake[]> {
  try {
    const raw = localStorage.getItem(PT_PLAYLIST_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
}
function writePlaylists(data: Record<string, PtTake[]>): void {
  try { localStorage.setItem(PT_PLAYLIST_KEY, JSON.stringify(data)); } catch { /* storage full or blocked */ }
}

export function ProToolsWorkspace({ api }: DawWorkspaceProps) {
  const { project } = api;
  const [view, setView] = useState<'edit' | 'mix'>('edit');
  const [tool, setTool] = useState<PtMode>('grabber');
  const [playlists, setPlaylists] = useState<Record<string, PtTake[]>>(() => readPlaylists());
  const [takeName, setTakeName] = useState('');
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [groupName, setGroupName] = useState('Group 1');
  const selected = api.selectedClip;
  const selectedTrack = api.selectedTrack;
  const tracks = project.tracks.filter((t) => t.kind !== 'bus');
  const buses = project.tracks.filter((t) => t.kind === 'bus');
  const clips = project.clips.filter((c) => c.sessionSlot === null || c.sessionSlot === undefined);
  const timelineBeats = Math.max(project.loopEnd || 0, ...clips.map((c) => c.startBeat + c.lengthBeats), 16);
  const barBeats = (project.timeSignatureNumerator || 4) * 4 / (project.timeSignatureDenominator || 4);
  const barCount = Math.ceil(timelineBeats / barBeats);
  const takes = selected ? (playlists[selected.id] || []) : [];

  const persist = (next: Record<string, PtTake[]>) => { setPlaylists(next); writePlaylists(next); };
  const saveTake = () => {
    if (!selected) { api.toast('Select a MIDI clip first.', 'info'); return; }
    if (selected.kind !== 'midi') { api.toast('Playlist takes store MIDI note data. Audio clips keep their takes in Clip view.', 'info'); return; }
    const name = takeName.trim() || `Take ${takes.length + 1}`;
    const take: PtTake = { name, savedAt: new Date().toISOString(), notes: (selected.notes || []).map((n) => ({ ...n })) };
    persist({ ...playlists, [selected.id]: [...takes, take] });
    setTakeName('');
    api.toast(`Saved playlist take "${name}" (${take.notes.length} notes) for "${selected.name}".`, 'success');
  };
  const restoreTake = (take: PtTake) => {
    if (!selected) return;
    api.replaceClipNotes(selected.id, take.notes.map((n) => ({ ...n, id: mpUid('n') })), `Restore playlist "${take.name}"`);
    api.toast(`Restored "${take.name}" into "${selected.name}".`, 'success');
  };
  const deleteTake = (idx: number) => {
    if (!selected) return;
    const nextTakes = takes.filter((_, i) => i !== idx);
    persist({ ...playlists, [selected.id]: nextTakes });
  };

  const handleClipClick = (clip: MPClip, track: MPTrack) => {
    api.selectClip(clip.id, track.id);
    if (tool === 'grabber') {
      if (clip.kind === 'midi' && clip.notes?.length) api.previewNote(track.id, clip.notes[0].pitch, 0.7);
      else if (clip.kind === 'midi') api.previewNote(track.id, track.kind === 'drum' ? 36 : 60, 0.7);
      else api.toast('Audio clip selected. Use Scrub to preview audio.', 'info');
    } else if (tool === 'scrub') {
      if (clip.kind === 'audio') {
        void (async () => {
          const id = clip.assetId || clip.takes?.find((t) => t.id === clip.activeTakeId)?.assetId || clip.takes?.[0]?.assetId;
          if (!id) { api.toast('This audio clip has no media asset yet.', 'info'); return; }
          const buf = await api.engine.loadAssetBuffer(id);
          if (buf) { api.engine.previewBuffer(buf); api.toast('Scrubbing audio clip. Use Stop to end preview.', 'info'); }
          else api.toast('Could not load the audio media for this clip.', 'error');
        })();
      } else if (clip.notes?.length) {
        const pitches = [...new Set(clip.notes.map((n) => n.pitch))].slice(0, 4);
        pitches.forEach((p, i) => window.setTimeout(() => api.previewNote(track.id, p, 0.65), i * 160));
        api.toast('Scrubbing MIDI clip (first notes).', 'info');
      } else api.toast('This clip has no notes or media to scrub.', 'info');
    } else if (tool === 'trim') {
      // Trim mode: select and reveal the length editor below.
    }
  };
  const toggleGroupTrack = (id: string) => setGroupIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const groupAction = (action: 'mute' | 'solo' | 'arm' | 'clearSolo' | 'clearMute') => {
    const ids = new Set(groupIds);
    if (!ids.size) { api.toast('Check at least one track in the Groups panel first.', 'info'); return; }
    const targets = project.tracks.filter((t) => ids.has(t.id));
    api.updateProject((p) => ({
      ...p, updatedAt: new Date().toISOString(),
      tracks: p.tracks.map((t) => {
        if (!ids.has(t.id)) return t;
        if (action === 'mute') return { ...t, mute: !t.mute };
        if (action === 'solo') return { ...t, solo: !t.solo };
        if (action === 'arm') return { ...t, arm: !t.arm };
        if (action === 'clearSolo') return { ...t, solo: false };
        return { ...t, mute: false };
      }),
    }), `${groupName}: ${action}`);
    api.toast(`${groupName}: ${action} applied to ${targets.length} track${targets.length === 1 ? '' : 's'}.`, 'success');
  };

  return (
    <div className="pt-root">
      <div className="pt-top">
        <div className="pt-brand"><span className="pt-mark" />PRO TOOLS-STYLE · EDIT / MIX</div>
        <div className="pt-viewtabs">
          <button className={view === 'edit' ? 'on' : ''} onClick={() => setView('edit')}>Edit</button>
          <button className={view === 'mix' ? 'on' : ''} onClick={() => setView('mix')}>Mix</button>
        </div>
        <div className="pt-transport">
          <button className="wc-btn" onClick={() => api.play({ mode: 'arrangement', fromBeat: Math.max(0, api.playheadBeat) })}>▶ Play</button>
          <button className="wc-btn" onClick={api.stop}>■ Stop</button>
          <button className={`wc-btn${api.recording ? ' rec-on' : ''}`} onClick={api.record}>{api.recording ? '● Recording' : '● Record'}</button>
          <button className="wc-btn" onClick={() => api.engine.stopPreview()}>Stop preview</button>
          <span className="pt-pos">{api.playheadBeat >= 0 ? `Bar ${Math.floor(api.playheadBeat / barBeats) + 1} · Beat ${(api.playheadBeat % barBeats + 1).toFixed(2)}` : 'Stopped'}</span>
        </div>
      </div>

      {view === 'edit' ? (
        <div className="pt-edit">
          <div className="pt-tools">
            <span className="pt-tool-label">Tools</span>
            {([
              ['grabber', '✋ Grabber', 'Selects and auditions clip content'],
              ['select', '▭ Select', 'Selects clips only'],
              ['trim', '⇥ Trim', 'Selects clip and shows length controls'],
              ['scrub', '≈ Scrub', 'Auditions the clip under the cursor'],
            ] as [PtMode, string, string][]).map(([id, label, hint]) => (
              <button key={id} className={tool === id ? 'on' : ''} onClick={() => setTool(id)} title={hint}>{label}</button>
            ))}
            <span className="pt-tool-hint">{tool === 'grabber' ? 'Grabber: click a clip to select and audition it.' : tool === 'select' ? 'Select: click a clip to select it without audition.' : tool === 'trim' ? 'Trim: click a clip, then set its length in the clip editor.' : 'Scrub: click a clip to preview its audio or first notes.'}</span>
          </div>

          <div className="pt-ruler">
            <div className="pt-ruler-corner">Tracks</div>
            <div className="pt-ruler-bars">
              {Array.from({ length: barCount }, (_, i) => (
                <button key={i} className="pt-ruler-bar" style={{ width: `${(barBeats / timelineBeats) * 100}%` }} onClick={() => api.play({ mode: 'arrangement', fromBeat: i * barBeats })} title={`Play from bar ${i + 1}`}>{i + 1}</button>
              ))}
            </div>
          </div>

          <div className="pt-lanes">
            {tracks.map((t) => (
              <div className={`pt-lane${api.selectedTrackId === t.id ? ' sel' : ''}`} key={t.id}>
                <button className="pt-lane-head" onClick={() => api.selectTrack(t.id)}>
                  <i style={{ background: t.color }} />
                  <span>{t.name}</span>
                  <em className={`${t.mute ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { mute: !t.mute }); }}>M</em>
                  <em className={`${t.solo ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { solo: !t.solo }); }}>S</em>
                  <em className={`${t.arm ? 'on rec' : ''}`} onClick={(e) => { e.stopPropagation(); api.updateTrack(t.id, { arm: !t.arm }); }}>●</em>
                </button>
                <div className="pt-lane-body" onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const beat = clampParam(((e.clientX - rect.left) / rect.width) * timelineBeats, 0, timelineBeats);
                  if (e.target === e.currentTarget) api.play({ mode: 'arrangement', fromBeat: Math.floor(beat * 4) / 4 });
                }}>
                  {clips.filter((c) => c.trackId === t.id).map((c) => (
                    <div
                      key={c.id}
                      role="button"
                      tabIndex={0}
                      className={`pt-clip${api.selectedClipId === c.id ? ' sel' : ''}${c.muted ? ' muted' : ''}${c.locked ? ' locked' : ''}${tool === 'trim' ? ' trim' : ''}`}
                      style={{ left: `${(c.startBeat / timelineBeats) * 100}%`, width: `${Math.max(1.5, (c.lengthBeats / timelineBeats) * 100)}%`, background: `${t.color}38`, borderColor: t.color }}
                      onClick={(e) => { e.stopPropagation(); handleClipClick(c, t); }}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleClipClick(c, t); } }}
                      title={`${c.name} · ${c.lengthBeats} beats`}
                    >
                      <span>{c.name}</span>
                      {c.kind === 'midi' && (
                        <span className="pt-clip-notes">
                          {(c.notes || []).slice(0, 40).map((n, i) => (
                            <i key={i} style={{ left: `${clampParam(n.start / Math.max(0.25, c.lengthBeats), 0, 1) * 100}%`, bottom: `${clampParam((n.pitch - 24) / 84, 0, 1) * 100}%` }} />
                          ))}
                        </span>
                      )}
                    </div>
                  ))}
                  {api.playheadBeat >= 0 && <div className="pt-playhead" style={{ left: `${clampParam(api.playheadBeat, 0, timelineBeats) / timelineBeats * 100}%` }} />}
                </div>
              </div>
            ))}
          </div>

          <div className="pt-bottom">
            <section className="pt-panel pt-clip-editor">
              <div className="pt-panel-head"><b>Clip Editor</b><span>{selected ? `${selected.name} · ${selected.kind}` : 'No clip selected'}</span></div>
              {!selected ? (
                <p className="wc-muted">Click a clip in the timeline to edit it. Double-click in most workspaces opens the piano roll; here use "Open Piano Roll" after selecting.</p>
              ) : (
                <div className="pt-clip-form">
                  <label>Name<input type="text" value={selected.name} onChange={(e) => api.updateClip(selected.id, { name: e.target.value })} /></label>
                  <label>Start beat<input type="number" min={0} step={0.25} value={selected.startBeat} onChange={(e) => api.updateClip(selected.id, { startBeat: Math.max(0, Number(e.target.value) || 0) })} /></label>
                  <label>Length (beats)<input type="number" min={0.25} step={0.25} value={selected.lengthBeats} onChange={(e) => api.updateClip(selected.id, { lengthBeats: Math.max(0.25, Number(e.target.value) || 0.25) })} /></label>
                  {selected.kind === 'audio' && (
                    <label>Clip gain (dB)<input type="number" min={-36} max={24} step={0.5} value={selected.audioGainDb ?? 0} onChange={(e) => api.updateClip(selected.id, { audioGainDb: clampParam(Number(e.target.value) || 0, -36, 24) })} /></label>
                  )}
                  {selected.kind === 'midi' && tool === 'trim' && (
                    <div className="pt-trim-row">
                      <button className="wc-btn" onClick={() => api.updateClip(selected.id, { lengthBeats: Math.max(0.25, selected.lengthBeats - 0.25) })}>− 0.25 beat</button>
                      <button className="wc-btn" onClick={() => api.updateClip(selected.id, { lengthBeats: selected.lengthBeats + 0.25 })}>+ 0.25 beat</button>
                      <button className="wc-btn" onClick={() => {
                        const notes = selected.notes || [];
                        const last = notes.reduce((m, n) => Math.max(m, n.start + n.length), 0);
                        if (last > 0) { api.updateClip(selected.id, { lengthBeats: Math.max(0.25, Math.ceil(last * 4) / 4) }); api.toast(`Trimmed clip to ${Math.max(0.25, Math.ceil(last * 4) / 4)} beats to fit its notes.`, 'success'); }
                        else api.toast('This clip has no notes to fit.', 'info');
                      }}>Fit to notes</button>
                    </div>
                  )}
                  <div className="pt-clip-btns">
                    {selected.kind === 'midi' && <button className="wc-btn wc-btn-accent" onClick={() => api.openPianoRoll(selected.id)}>Open Piano Roll</button>}
                    <button className="wc-btn" onClick={() => api.duplicateClip(selected.id)}>Duplicate</button>
                    <button className="wc-btn" onClick={() => api.updateClip(selected.id, { muted: !selected.muted })}>{selected.muted ? 'Unmute' : 'Mute'}</button>
                    <button className="wc-btn" onClick={() => api.updateClip(selected.id, { locked: !selected.locked })}>{selected.locked ? 'Unlock' : 'Lock'}</button>
                    <button className="wc-btn wc-btn-danger" onClick={() => { api.removeClip(selected.id); api.toast(`Deleted clip "${selected.name}".`, 'info'); }}>Delete</button>
                  </div>
                </div>
              )}
            </section>

            <section className="pt-panel pt-playlists">
              <div className="pt-panel-head"><b>Playlists</b><span>{selected ? `${selected.name} · ${takes.length} saved take${takes.length === 1 ? '' : 's'}` : 'Select a clip'}</span></div>
              <div className="pt-take-new">
                <input type="text" placeholder="Take name (optional)" value={takeName} onChange={(e) => setTakeName(e.target.value)} maxLength={40} />
                <button className="wc-btn wc-btn-accent" disabled={!selected || selected.kind !== 'midi'} onClick={saveTake} title={selected?.kind === 'audio' ? 'Playlist takes store MIDI note data' : 'Save a copy of this clip\'s notes as an alternate take'}>Save Take</button>
              </div>
              <p className="wc-muted">Stores alternate note data for the selected MIDI clip in this browser. Restore swaps the notes into the shared project.</p>
              <div className="pt-take-list">
                {!selected && <span className="wc-muted">Select a MIDI clip to see its takes.</span>}
                {selected && selected.kind === 'audio' && <span className="wc-muted">Audio clips: use takes in the clip data instead. Playlists here are for MIDI note data.</span>}
                {selected && selected.kind === 'midi' && takes.length === 0 && <span className="wc-muted">No takes saved for "{selected.name}" yet.</span>}
                {takes.map((tk, i) => (
                  <div className="pt-take" key={`${tk.savedAt}-${i}`}>
                    <div><b>{tk.name}</b><em>{tk.notes.length} notes · {new Date(tk.savedAt).toLocaleString()}</em></div>
                    <button className="wc-btn" onClick={() => restoreTake(tk)}>Restore</button>
                    <button className="wc-x" onClick={() => deleteTake(i)} title="Delete take">✕</button>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      ) : (
        <div className="pt-mix">
          <div className="pt-mix-strips">
            {project.tracks.map((t) => {
              const isSel = api.selectedTrackId === t.id;
              return (
                <div className={`pt-strip${isSel ? ' sel' : ''}`} key={t.id} onClick={() => api.selectTrack(t.id)}>
                  <div className="pt-strip-color" style={{ background: t.color }} />
                  <button className="pt-strip-name" onClick={() => api.selectTrack(t.id)} title="Select track">{t.name}</button>
                  <select
                    className="pt-strip-out"
                    value={t.output === 'master' || !t.output ? 'master' : t.output}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => { api.updateTrack(t.id, { output: e.target.value }); api.toast(`${t.name} routed to ${e.target.value === 'master' ? 'Master' : (project.tracks.find((x) => x.id === e.target.value)?.name || 'bus')}.`, 'info'); }}
                    title="Bus routing"
                  >
                    <option value="master">→ Master</option>
                    {buses.filter((b) => b.id !== t.id).map((b) => <option key={b.id} value={b.id}>→ {b.name}</option>)}
                  </select>
                  <div className="pt-strip-inserts">
                    {t.inserts.length === 0 && <em>no inserts</em>}
                    {t.inserts.map((fx) => (
                      <button
                        key={fx.id}
                        className={`pt-insert${fx.enabled ? '' : ' off'}`}
                        onClick={(e) => { e.stopPropagation(); api.updateProject((p) => ({ ...p, tracks: p.tracks.map((x) => x.id === t.id ? { ...x, inserts: x.inserts.map((f) => f.id === fx.id ? { ...f, enabled: !f.enabled } : f) } : x) }), 'Toggle insert'); }}
                        title="Click to enable or bypass this insert"
                      >{fx.enabled ? '●' : '○'} {fx.name}</button>
                    ))}
                  </div>
                  <div className="pt-strip-sends">
                    <Range compact label="Rev" value={t.sends.reverb} min={0} max={1} step={0.01} onChange={(v) => api.updateTrack(t.id, { sends: { ...t.sends, reverb: v } })} />
                    <Range compact label="Dly" value={t.sends.delay} min={0} max={1} step={0.01} onChange={(v) => api.updateTrack(t.id, { sends: { ...t.sends, delay: v } })} />
                  </div>
                  <div className="pt-strip-pan">
                    <Range compact label="Pan" value={t.pan} min={-1} max={1} step={0.01} onChange={(v) => api.updateTrack(t.id, { pan: v })} />
                  </div>
                  <div className="pt-strip-btns" onClick={(e) => e.stopPropagation()}>
                    <button className={t.mute ? 'on' : ''} onClick={() => api.updateTrack(t.id, { mute: !t.mute })} title="Mute">M</button>
                    <button className={t.solo ? 'on' : ''} onClick={() => api.updateTrack(t.id, { solo: !t.solo })} title="Solo">S</button>
                    <button className={t.arm ? 'on rec' : ''} onClick={() => api.updateTrack(t.id, { arm: !t.arm })} title="Record arm">●</button>
                  </div>
                  <div className="pt-fader" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="range" min={-60} max={6} step={0.5} value={t.volumeDb}
                      onChange={(e) => api.updateTrack(t.id, { volumeDb: Number(e.target.value) })}
                      aria-label={`${t.name} fader`}
                    />
                    <b>{t.volumeDb.toFixed(1)} dB</b>
                  </div>
                </div>
              );
            })}
          </div>
          <aside className="pt-groups">
            <div className="pt-panel-head"><b>Groups</b><span>Apply edits to several tracks</span></div>
            <label className="pt-group-name">Group name
              <input type="text" value={groupName} onChange={(e) => setGroupName(e.target.value)} maxLength={24} />
            </label>
            <div className="pt-group-tracks">
              {project.tracks.map((t) => (
                <label key={t.id}>
                  <input type="checkbox" checked={groupIds.includes(t.id)} onChange={() => toggleGroupTrack(t.id)} />
                  <i style={{ background: t.color }} />
                  <span>{t.name}</span>
                </label>
              ))}
            </div>
            <div className="pt-group-btns">
              <button className="wc-btn" onClick={() => groupAction('mute')}>Mute group</button>
              <button className="wc-btn" onClick={() => groupAction('solo')}>Solo group</button>
              <button className="wc-btn" onClick={() => groupAction('arm')}>Arm group</button>
              <button className="wc-btn" onClick={() => groupAction('clearSolo')}>Clear group solo</button>
              <button className="wc-btn" onClick={() => groupAction('clearMute')}>Clear group mute</button>
            </div>
            <div className="pt-group-info">
              <b>{groupIds.length} track{groupIds.length === 1 ? '' : 's'} checked</b>
              <p className="wc-muted">Buttons toggle or clear that property on the checked tracks. Track selection and fader edits remain single-track.</p>
            </div>
            <div className="pt-group-master">
              <b>Master</b>
              <Range compact label="Master level" value={project.master.volumeDb} min={-30} max={6} step={0.5} unit=" dB" onChange={(v) => api.updateProject((p) => ({ ...p, master: { ...p.master, volumeDb: v } }), 'Master volume')} />
              <Range compact label="Reverb return" value={project.master.returnReverb} min={0} max={1} step={0.01} onChange={(v) => api.updateProject((p) => ({ ...p, master: { ...p.master, returnReverb: v } }), 'Reverb return')} />
              <Range compact label="Delay return" value={project.master.returnDelay} min={0} max={1} step={0.01} onChange={(v) => api.updateProject((p) => ({ ...p, master: { ...p.master, returnDelay: v } }), 'Delay return')} />
            </div>
          </aside>
        </div>
      )}
      <div className="pt-foot">
        <span>{tracks.length} audio/MIDI tracks · {buses.length} bus{buses.length === 1 ? '' : 'es'} · {clips.length} arrangement clips</span>
        <span>{selectedTrack ? `Selected track: ${selectedTrack.name}` : 'No track selected'}</span>
        <span>View: {view === 'edit' ? `Edit · ${tool} tool` : 'Mix'}</span>
      </div>
    </div>
  );
}
