// MODUS Music Studio Pro — Live mixer built on the shared project model.
// Every fader, pan, send, insert and routing control edits real project data
// and the engine applies fader/pan/send changes to live playback.

import { useMemo } from 'react';
import { Plus, Trash2, Volume2 } from 'lucide-react';
import type { MusicProApi } from './shared';
import type { MPEffectInstance, MPTrack, MPParamValue } from '../../lib/musicPro/types';
import { mpUid } from '../../lib/musicPro/types';
import type { MusicPluginManifest } from '../../lib/musicPro/effects';
import '../../styles/musicpro-mixer.css';

function defaultsFor(plugin: MusicPluginManifest): Record<string, MPParamValue> {
  const out: Record<string, MPParamValue> = {};
  for (const p of plugin.params || []) out[p.key] = p.default as MPParamValue;
  return out;
}

function addEffect(api: MusicProApi, pluginId: string, target: 'track' | 'master', track?: MPTrack) {
  const plugin = api.plugins.find((p) => p.id === pluginId);
  if (!plugin) return;
  const fx: MPEffectInstance = { id: mpUid('fx'), pluginId: plugin.id, name: plugin.name, enabled: true, params: defaultsFor(plugin) };
  if (target === 'master') {
    api.updateProject((p) => ({ ...p, master: { ...p.master, effects: [...p.master.effects, fx] } }), `Add ${plugin.name} to master`);
  } else if (track) {
    api.updateProject((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === track.id ? { ...t, inserts: [...t.inserts, fx] } : t)) }), `Add ${plugin.name}`);
  }
}

function updateEffect(api: MusicProApi, fxId: string, patch: Partial<MPEffectInstance>, target: 'track' | 'master', trackId?: string) {
  if (target === 'master') {
    api.updateProject((p) => ({ ...p, master: { ...p.master, effects: p.master.effects.map((f) => (f.id === fxId ? { ...f, ...patch } : f)) } }));
  } else if (trackId) {
    api.updateProject((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, inserts: t.inserts.map((f) => (f.id === fxId ? { ...f, ...patch } : f)) } : t)) }));
  }
}

function removeEffect(api: MusicProApi, fxId: string, target: 'track' | 'master', trackId?: string) {
  if (target === 'master') {
    api.updateProject((p) => ({ ...p, master: { ...p.master, effects: p.master.effects.filter((f) => f.id !== fxId) } }));
  } else if (trackId) {
    api.updateProject((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, inserts: t.inserts.filter((f) => f.id !== fxId) } : t)) }));
  }
}

function InsertList({ api, fxList, target, trackId }: { api: MusicProApi; fxList: MPEffectInstance[]; target: 'track' | 'master'; trackId?: string }) {
  const selectable = api.plugins.filter((p) => p.kind !== 'midi');
  return (
    <div className="mpx-inserts">
      {fxList.map((fx) => {
        const plugin = api.plugins.find((p) => p.id === fx.pluginId);
        const numeric = (plugin?.params || []).filter((p) => typeof p.default === 'number').slice(0, 1);
        return (
          <div key={fx.id} className={`mpx-insert ${fx.enabled ? '' : 'mpx-insert-off'}`}>
            <div className="mpx-insert-top">
              <label className="mpx-insert-name" title={fx.name}>
                <input type="checkbox" checked={fx.enabled} onChange={(e) => updateEffect(api, fx.id, { enabled: e.target.checked }, target, trackId)} aria-label={`Enable ${fx.name}`} />
                <span>{fx.name}</span>
              </label>
              <button type="button" className="mpx-icon-btn" onClick={() => removeEffect(api, fx.id, target, trackId)} title={`Remove ${fx.name}`} aria-label={`Remove ${fx.name}`}><Trash2 size={11} /></button>
            </div>
            {numeric.map((def) => {
              const val = Number(fx.params?.[def.key] ?? def.default);
              const min = def.min ?? 0, max = def.max ?? 1, step = def.step ?? 0.01;
              return (
                <label key={def.key} className="mpx-insert-param">
                  <span>{def.label}</span>
                  <input type="range" min={min} max={max} step={step} value={Number.isFinite(val) ? val : Number(def.default)}
                    onChange={(e) => updateEffect(api, fx.id, { params: { ...fx.params, [def.key]: Number(e.target.value) } }, target, trackId)} />
                  <em>{Number.isFinite(val) ? val.toFixed(step < 0.1 ? 2 : 1) : ''}</em>
                </label>
              );
            })}
          </div>
        );
      })}
      <select className="mpx-add" value="" onChange={(e) => { if (e.target.value) { addEffect(api, e.target.value, target, api.project.tracks.find((t) => t.id === trackId)); e.target.value = ''; } }} aria-label="Add insert effect">
        <option value="">+ Add effect…</option>
        {selectable.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </div>
  );
}

function ChannelStrip({ api, track, buses }: { api: MusicProApi; track: MPTrack; buses: MPTrack[] }) {
  const isBus = track.kind === 'bus';
  const selected = api.selectedTrackId === track.id;
  const upd = (patch: Partial<MPTrack>) => api.updateTrack(track.id, patch);
  return (
    <div className={`mpx-strip ${selected ? 'mpx-strip-selected' : ''} ${isBus ? 'mpx-strip-bus' : ''}`} style={{ ['--strip-color' as any]: track.color || '#ff2333' }}>
      <button type="button" className="mpx-strip-head" onClick={() => api.selectTrack(track.id)} title="Select track">
        <span className="mpx-strip-dot" style={{ background: track.color || '#ff2333' }} />
        <span className="mpx-strip-name">{track.name}</span>
        <em>{track.kind}</em>
      </button>
      {!isBus && (
        <div className="mpx-pan-row">
          <span>L</span>
          <input type="range" min={-1} max={1} step={0.01} value={track.pan} onChange={(e) => upd({ pan: Number(e.target.value) })} aria-label={`${track.name} pan`} />
          <span>R</span>
        </div>
      )}
      <div className="mpx-sends">
        <label><span>Rev</span><input type="range" min={0} max={1} step={0.01} value={track.sends.reverb} onChange={(e) => upd({ sends: { ...track.sends, reverb: Number(e.target.value) } })} aria-label={`${track.name} reverb send`} /><em>{Math.round(track.sends.reverb * 100)}</em></label>
        <label><span>Dly</span><input type="range" min={0} max={1} step={0.01} value={track.sends.delay} onChange={(e) => upd({ sends: { ...track.sends, delay: Number(e.target.value) } })} aria-label={`${track.name} delay send`} /><em>{Math.round(track.sends.delay * 100)}</em></label>
      </div>
      <div className="mpx-fader-row">
        <input type="range" className="mpx-fader" min={-60} max={12} step={0.5} value={Math.max(-60, Math.min(12, track.volumeDb))} onChange={(e) => upd({ volumeDb: Number(e.target.value) })} aria-label={`${track.name} volume`} />
        <span className="mpx-db">{track.volumeDb <= -59.5 ? '-∞' : `${track.volumeDb > 0 ? '+' : ''}${track.volumeDb.toFixed(1)}`} dB</span>
      </div>
      <div className="mpx-buttons">
        <button type="button" className={`mpx-btn ${track.mute ? 'on mpx-mute' : ''}`} onClick={() => upd({ mute: !track.mute })} title="Mute" aria-pressed={track.mute}>M</button>
        <button type="button" className={`mpx-btn ${track.solo ? 'on mpx-solo' : ''}`} onClick={() => upd({ solo: !track.solo })} title="Solo" aria-pressed={track.solo}>S</button>
        {!isBus && <button type="button" className={`mpx-btn ${track.arm ? 'on mpx-arm' : ''}`} onClick={() => upd({ arm: !track.arm })} title="Record arm" aria-pressed={track.arm}>R</button>}
      </div>
      {!isBus && (
        <label className="mpx-route">
          <span>Output</span>
          <select value={buses.some((b) => b.id === track.output) ? track.output : 'master'} onChange={(e) => upd({ output: e.target.value })}>
            <option value="master">Master</option>
            {buses.filter((b) => b.id !== track.id).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
      )}
      {isBus && <div className="mpx-bus-note">Bus → Master</div>}
      <InsertList api={api} fxList={track.inserts} target="track" trackId={track.id} />
    </div>
  );
}

export default function MixerPanel({ api }: { api: MusicProApi }) {
  const project = api.project;
  const buses = useMemo(() => project.tracks.filter((t) => t.kind === 'bus'), [project.tracks]);
  const regular = useMemo(() => project.tracks.filter((t) => t.kind !== 'bus'), [project.tracks]);
  const updateMaster = (patch: Partial<typeof project.master>) => api.updateProject((p) => ({ ...p, master: { ...p.master, ...patch } }));
  return (
    <section className="mpx-wrap studio-panel">
      <div className="mpx-head">
        <div>
          <h3><Volume2 size={15} /> Mixer</h3>
          <p>Faders, pan, sends, inserts and routing are real project values. Fader, pan and send moves are heard during playback from the shared engine. Effect changes rebuild the live chain.</p>
        </div>
        <button type="button" className="btn btn-sm" onClick={() => api.addTrack({ name: 'New Mixer Track', kind: 'audio', instrument: null })}><Plus size={13} /> Add audio track</button>
        <button type="button" className="btn btn-sm" onClick={() => api.addTrack({ name: `Bus ${buses.length + 1}`, kind: 'bus', instrument: null })}><Plus size={13} /> Add bus</button>
      </div>
      <div className="mpx-board">
        {regular.map((t) => <ChannelStrip key={t.id} api={api} track={t} buses={buses} />)}
        {buses.map((t) => <ChannelStrip key={t.id} api={api} track={t} buses={buses} />)}
        <div className="mpx-strip mpx-master">
          <div className="mpx-strip-head mpx-master-head"><span className="mpx-strip-dot" style={{ background: '#ff2333' }} /><span className="mpx-strip-name">Master</span><em>output</em></div>
          <div className="mpx-sends">
            <label><span>Rev</span><input type="range" min={0} max={1} step={0.01} value={project.master.returnReverb} onChange={(e) => updateMaster({ returnReverb: Number(e.target.value) })} aria-label="Reverb return" /><em>{Math.round(project.master.returnReverb * 100)}</em></label>
            <label><span>Dly</span><input type="range" min={0} max={1} step={0.01} value={project.master.returnDelay} onChange={(e) => updateMaster({ returnDelay: Number(e.target.value) })} aria-label="Delay return" /><em>{Math.round(project.master.returnDelay * 100)}</em></label>
          </div>
          <div className="mpx-fader-row">
            <input type="range" className="mpx-fader" min={-60} max={12} step={0.5} value={Math.max(-60, Math.min(12, project.master.volumeDb))} onChange={(e) => updateMaster({ volumeDb: Number(e.target.value) })} aria-label="Master volume" />
            <span className="mpx-db">{project.master.volumeDb <= -59.5 ? '-∞' : `${project.master.volumeDb > 0 ? '+' : ''}${project.master.volumeDb.toFixed(1)}`} dB</span>
          </div>
          <div className="mpx-buttons"><span className="mpx-honest">Master inserts:</span></div>
          <InsertList api={api} fxList={project.master.effects} target="master" />
        </div>
      </div>
      <p className="mpx-foot">Tip: mute any track that has Solo active. Solo wins over mute for other tracks. Bus routing and new inserts take effect immediately in live playback; use Mastering for the measured render.</p>
    </section>
  );
}
