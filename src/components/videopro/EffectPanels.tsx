import { useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Diamond, Download, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { defaultParams, EFFECTS, EFFECT_CATEGORIES, TRANSITIONS, transitionById, transitionRef, type EffectDef, type TransitionDef } from '../../lib/videoPro/catalog';
import { clamp, evalKeyframes, evaluateClip, getClip, getMedia, getTrack, removeKeyframe, r3, setKeyframe } from '../../lib/videoPro/engine';
import { downloadText } from '../../lib/videoPro/download';
import { pluginTransitionDefs } from '../../lib/videoPro/plugins';
import type { Clip, EffectInstance } from '../../lib/videoPro/types';
import { useVp } from './ctx';

const PRESET_KEY = 'modus.videopro.presets.v1';
type UserPreset = { id: string; name: string; effectId: string; effectName: string; params: Record<string, any>; createdAt: string; plugin?: boolean };
function loadPresets(): UserPreset[] { try { const p = JSON.parse(localStorage.getItem(PRESET_KEY) || '[]'); return Array.isArray(p) ? p : []; } catch { return []; } }
function savePresets(list: UserPreset[]) { try { localStorage.setItem(PRESET_KEY, JSON.stringify(list)); } catch {} }

export function appendClipEffect(clip: Clip, def: EffectDef, params?: Record<string, any>, label?: string): Clip {
  const inst: EffectInstance = { uid: 'fx_' + Math.random().toString(36).slice(2, 9), id: def.id, name: def.label, enabled: true, params: { ...defaultParams(def), ...(params || {}) }, pluginId: def.pluginId };
  return def.audio ? { ...clip, audioEffects: [...clip.audioEffects, inst] } : { ...clip, effects: [...clip.effects, inst] };
}

export function EffectsPanel() {
  const vp = useVp(); const { project, apply, defs, defsMap, catalog, selectedId, toast } = vp;
  const [tab, setTab] = useState<'effects' | 'transitions' | 'presets'>('effects');
  const [q, setQ] = useState(''); const [openCats, setOpenCats] = useState<Record<string, boolean>>({ 'Color correction': true, 'Blur': true, 'Color grading': true, 'Stylization': true });
  const [trDur, setTrDur] = useState(0.6); const [presets, setPresets] = useState<UserPreset[]>(loadPresets);
  const [presetName, setPresetName] = useState(''); const [presetFx, setPresetFx] = useState(''); const importRef = useRef<HTMLInputElement>(null);
  const clip = getClip(project, selectedId);
  const transitions = useMemo(() => [...TRANSITIONS, ...pluginTransitionDefs(catalog)], [catalog]);
  const cats = useMemo(() => [...new Set(defs.map((d) => d.category))], [defs]);
  const filtered = defs.filter((d) => !q.trim() || d.label.toLowerCase().includes(q.toLowerCase()) || d.category.toLowerCase().includes(q.toLowerCase()) || d.description.toLowerCase().includes(q.toLowerCase()));
  const pluginPresets = (catalog?.installed || []).filter((m: any) => m.enabled && m.presets?.length).flatMap((m: any) => m.presets.map((p: any) => ({ pluginId: m.id, pluginName: m.name, name: p.name, params: p.params, effectId: `plugin:${m.id}` })));

  const applyEffect = (def: EffectDef) => {
    if (!clip) { toast.info('Select a clip on the timeline first, then click an effect to apply it.'); return; }
    if (def.audio && !(clip.kind === 'audio' || clip.kind === 'video')) { toast.info('Audio effects apply to audio clips or clips with sound.'); return; }
    if (!def.audio && (clip.kind === 'audio' || clip.kind === 'shape' || clip.kind === 'nested')) { toast.info('Video effects apply to video, image and title clips.'); return; }
    if (def.audio && clip.kind === 'image') { toast.info('Image clips have no audio.'); return; }
    apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? appendClipEffect(c, def) : c) }), `Add ${def.label}`); toast.success(`${def.label} added to "${clip.name}".`);
  };
  const applyTrans = (t: TransitionDef) => {
    if (!clip) { toast.info('Select the incoming clip on the timeline, then choose a transition.'); return; }
    if (clip.kind === 'audio') { toast.info('Transitions apply to visual clips.'); return; }
    const ref = transitionRef(t.id, trDur);
    apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, transitionIn: ref } : c) }), `Apply ${t.label}`); toast.success(ref ? `${t.label} (${trDur.toFixed(2)}s) set at the start of "${clip.name}".` : 'Transition removed (hard cut).');
  };
  const savePreset = () => {
    if (!clip) { toast.info('Select a clip with an effect to save a preset.'); return; }
    const all = [...clip.effects, ...clip.audioEffects]; const inst = all.find((e) => e.uid === presetFx) || all[all.length - 1];
    if (!inst) { toast.info('The selected clip has no effect to save.'); return; }
    const def = defsMap.get(inst.id); const name = presetName.trim() || `${def?.label || inst.name || inst.id} preset`;
    const next: UserPreset[] = [{ id: 'pr_' + Math.random().toString(36).slice(2, 8), name, effectId: inst.id, effectName: def?.label || inst.id, params: { ...inst.params }, createdAt: new Date().toISOString(), plugin: def?.plugin }, ...presets];
    setPresets(next); savePresets(next); setPresetName(''); toast.success(`Saved preset "${name}".`);
  };
  const applyUserPreset = (pr: UserPreset) => { if (!clip) { toast.info('Select a clip first.'); return; } const def = defsMap.get(pr.effectId); if (!def) { toast.error('The plugin or effect for this preset is not installed or enabled.'); return; } apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? appendClipEffect(c, def, pr.params) : c) }), `Apply preset ${pr.name}`); toast.success(`Preset "${pr.name}" applied.`); };

  return (
    <div className="vpe-root">
      <div className="vpe-tabs">
        <button type="button" className={tab === 'effects' ? 'on' : ''} onClick={() => setTab('effects')}>Effects <span>{defs.length}</span></button>
        <button type="button" className={tab === 'transitions' ? 'on' : ''} onClick={() => setTab('transitions')}>Transitions <span>{transitions.length}</span></button>
        <button type="button" className={tab === 'presets' ? 'on' : ''} onClick={() => setTab('presets')}>Presets <span>{presets.length + pluginPresets.length}</span></button>
      </div>
      {tab === 'effects' && <>
        <label className="vpe-search"><Search size={12} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search effects and categories…" aria-label="Search effects" /></label>
        <div className="vpe-hint">{clip ? <>Selected: <strong>{clip.name}</strong>. Click an effect to add it.</> : 'Select a clip, then click an effect.'}</div>
        <div className="vpe-list">
          {q.trim() ? filtered.map((d) => <EffectRow key={d.id} def={d} onAdd={() => applyEffect(d)} />) : cats.map((cat) => {
            const isOpen = openCats[cat] ?? false; const list = defs.filter((d) => d.category === cat);
            return (
              <div key={cat} className="vpe-cat">
                <button type="button" className="vpe-cat-head" onClick={() => setOpenCats((o) => ({ ...o, [cat]: !isOpen }))}>{isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}<span>{cat}</span><em>{list.length}</em></button>
                {isOpen && <div className="vpe-cat-body">{list.map((d) => <EffectRow key={d.id} def={d} onAdd={() => applyEffect(d)} />)}</div>}
              </div>
            );
          })}
        </div>
      </>}
      {tab === 'transitions' && <>
        <div className="vpe-tr-top"><label>Duration <input type="number" min={0.15} max={3} step={0.05} value={trDur} onChange={(e) => setTrDur(clamp(Number(e.target.value) || 0.6, 0.15, 3))} /> s</label><span className="vpe-hint">Select a clip. The transition is placed at its start and renders with FFmpeg xfade on the base track; overlays fade in or out.</span></div>
        <div className="vpe-tr-grid">{transitions.map((t) => <button type="button" key={t.id} className={`vpe-tr ${clip?.transitionIn?.type === t.id ? 'on' : ''}`} title={t.description} onClick={() => applyTrans(t)}><span className={`vpe-tr-ico tr-${t.id}`} /><strong>{t.label}</strong><small>{t.description}</small></button>)}</div>
      </>}
      {tab === 'presets' && <>
        <div className="vpe-preset-save">
          <select value={presetFx} onChange={(e) => setPresetFx(e.target.value)} aria-label="Effect to save as preset"><option value="">Effect on selected clip…</option>{clip && [...clip.effects, ...clip.audioEffects].map((e) => <option key={e.uid} value={e.uid}>{defsMap.get(e.id)?.label || e.name || e.id}</option>)}</select>
          <input value={presetName} onChange={(e) => setPresetName(e.target.value)} placeholder="Preset name" aria-label="Preset name" />
          <button type="button" className="vpm-btn primary" onClick={savePreset} disabled={!clip}>Save preset</button>
          <button type="button" className="vpm-btn" title="Export all user presets as JSON" onClick={() => downloadText('modus-videopro-presets.json', JSON.stringify(presets, null, 2), 'application/json')}><Download size={12} /> Export</button>
          <button type="button" className="vpm-btn" title="Import presets from JSON" onClick={() => importRef.current?.click()}><Upload size={12} /> Import</button>
          <input ref={importRef} type="file" accept=".json,application/json" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { const arr = JSON.parse(await f.text()); if (!Array.isArray(arr)) throw new Error('The file must contain a JSON array of presets.'); const clean: UserPreset[] = arr.filter((x: any) => x && x.name && x.effectId && x.params).map((x: any) => ({ id: 'pr_' + Math.random().toString(36).slice(2, 8), name: String(x.name).slice(0, 60), effectId: String(x.effectId), effectName: String(x.effectName || x.effectId), params: x.params || {}, createdAt: new Date().toISOString(), plugin: Boolean(x.plugin) })); const next = [...clean, ...presets]; setPresets(next); savePresets(next); toast.success(`Imported ${clean.length} preset${clean.length === 1 ? '' : 's'}.`); } catch (err: any) { toast.error(err?.message || 'Could not import presets.'); } }} />
        </div>
        <div className="vpe-preset-list">
          <h4>Your presets</h4>
          {presets.length ? presets.map((pr) => <div key={pr.id} className="vpe-preset"><button type="button" className="vpe-preset-main" onClick={() => applyUserPreset(pr)} title="Apply preset to the selected clip"><strong>{pr.name}</strong><small>{pr.effectName}{pr.plugin ? ' · plugin' : ''}</small></button><button type="button" className="vpd-btn" title="Delete preset" onClick={() => { const next = presets.filter((x) => x.id !== pr.id); setPresets(next); savePresets(next); }}><Trash2 size={12} /></button></div>) : <div className="vpe-hint">No user presets yet. Add an effect, tune it, then save it here.</div>}
          <h4>Plugin presets</h4>
          {pluginPresets.length ? pluginPresets.map((pp: any, i: number) => { const def = defsMap.get(pp.effectId); return <div key={i} className="vpe-preset"><button type="button" className="vpe-preset-main" disabled={!def} onClick={() => { if (!clip || !def) return; apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? appendClipEffect(c, def, pp.params) : c) }), `Apply ${pp.name}`); toast.success(`Plugin preset "${pp.name}" applied.`); }}><strong>{pp.name}</strong><small>{pp.pluginName} · v{def ? '' : 'plugin disabled'}</small></button></div>; }) : <div className="vpe-hint">Install a plugin with presets to see them here.</div>}
        </div>
      </>}
    </div>
  );
}

function EffectRow({ def, onAdd }: { def: EffectDef; onAdd: () => void }) {
  return (
    <div className="vpe-row" data-effect-id={def.id}>
      <button type="button" className="vpe-row-main" onClick={onAdd} title={def.description}><strong>{def.label}</strong>{def.plugin && <span className="vpe-plugin-badge">PLUGIN</span>}{def.audio && <span className="vpe-audio-badge">AUDIO</span>}<small>{def.description}</small></button>
      <button type="button" className="vpe-add" onClick={onAdd} title={`Add ${def.label} to the selected clip`} aria-label={`Add ${def.label}`}><Plus size={13} /></button>
    </div>
  );
}

// ---------- Effect Controls ----------
function ParamRow({ clip, inst, def, param, onChange }: { clip: Clip; inst: EffectInstance; def: EffectDef; param: any; onChange: (v: any) => void }) {
  const vp = useVp(); const localTime = clamp(vp.playhead - clip.start, 0, clip.duration); const key = `fx:${inst.uid}:${param.key}`;
  const kfs = clip.keyframes?.[key] || []; const value = kfs.length ? evalKeyframes(kfs, localTime, Number(inst.params[param.key] ?? param.default)) : (inst.params[param.key] ?? param.default);
  const kAt = kfs.find((k) => Math.abs(k.t - localTime) < 0.03);
  const toggleKf = () => { vp.apply((p) => kAt ? removeKeyframe(p, clip.id, key, localTime) : setKeyframe(p, clip.id, key, localTime, Number(value)), kAt ? 'Remove keyframe' : 'Add keyframe'); };
  const kind = param.kind || 'range';
  return (
    <div className={`vpf-row ${kAt ? 'has-kf' : ''}`} data-param={`${inst.id}:${param.key}`}>
      <label className="vpf-label" title={param.label}>{param.label}</label>
      {kind === 'range' && <>
        <input type="range" min={param.min} max={param.max} step={param.step ?? 1} value={Number(value)} aria-label={`${def.label} ${param.label}`} onChange={(e) => onChange(Number(e.target.value))} />
        <input className="vpf-num" type="number" min={param.min} max={param.max} step={param.step ?? 1} value={Math.round(Number(value) * 100) / 100} aria-label={`${param.label} value`} onChange={(e) => onChange(Number(e.target.value))} /><span className="vpf-unit">{param.unit || ''}</span>
        <button type="button" className={`vpf-kf ${kAt ? 'on' : ''} ${kfs.length ? 'animated' : ''}`} title={kAt ? 'Remove keyframe at playhead' : 'Add keyframe at playhead'} aria-label="Toggle keyframe" onClick={toggleKf}><Diamond size={11} fill={kAt ? 'currentColor' : 'none'} /></button>
      </>}
      {kind === 'color' && <input type="color" value={/^#[0-9a-f]{6}$/i.test(String(value)) ? String(value) : '#000000'} aria-label={`${param.label} color`} onChange={(e) => onChange(e.target.value)} />}
      {kind === 'check' && <input type="checkbox" checked={Boolean(value)} aria-label={param.label} onChange={(e) => onChange(e.target.checked)} />}
      {kind === 'select' && <select value={String(value)} aria-label={param.label} onChange={(e) => onChange(e.target.value)}>{(param.options || []).map((o: string) => <option key={o}>{o}</option>)}</select>}
    </div>
  );
}

export function EffectControlsPanel() {
  const vp = useVp(); const { project, apply, playhead, defsMap, selectedId, toast } = vp;
  const clip = getClip(project, selectedId); if (!clip) return <div className="vpe-empty">Select a clip on the timeline to edit its transform, speed, opacity, effects, keyframes and transitions.</div>;
  const localTime = clamp(playhead - clip.start, 0, clip.duration); const track = getTrack(project, clip.trackId); const media = getMedia(project, clip.assetId);
  const ev = evaluateClip(clip, localTime, defsMap, project);
  const propVal = (prop: string, base: number) => evalKeyframes(clip.keyframes?.[prop], localTime, base);
  const setProp = (prop: string, value: number, label: string) => {
    apply((p) => ({ ...p, clips: p.clips.map((c) => { if (c.id !== clip.id) return c; if (c.keyframes?.[prop]?.length) { const list = [...c.keyframes[prop]].filter((k) => Math.abs(k.t - localTime) > 0.02); list.push({ t: r3(localTime), v: value }); list.sort((a, b) => a.t - b.t); return { ...c, keyframes: { ...c.keyframes, [prop]: list } }; } return { ...c, [prop]: value }; }) }), label);
  };
  const togglePropKf = (prop: string, value: number) => { const list = clip.keyframes?.[prop] || []; const exists = list.some((k) => Math.abs(k.t - localTime) < 0.03); apply((p) => exists ? removeKeyframe(p, clip.id, prop, localTime) : setKeyframe(p, clip.id, prop, localTime, value), exists ? 'Remove keyframe' : 'Add keyframe'); };
  const KF = ({ prop, value }: { prop: string; value: number }) => { const list = clip.keyframes?.[prop] || []; const at = list.some((k) => Math.abs(k.t - localTime) < 0.03); return <button type="button" className={`vpf-kf ${at ? 'on' : ''} ${list.length ? 'animated' : ''}`} title={at ? 'Remove keyframe at playhead' : 'Add keyframe at playhead'} aria-label={`Keyframe ${prop}`} onClick={() => togglePropKf(prop, value)}><Diamond size={11} fill={at ? 'currentColor' : 'none'} /></button>; };
  const Prop = ({ label, prop, min, max, step = 1, unit = '', base, scale = 1 }: any) => { const v = propVal(prop, base) * scale; const list = clip.keyframes?.[prop] || []; return <div className="vpf-row"><label className="vpf-label">{label}</label><input type="range" min={min} max={max} step={step} value={v} aria-label={label} onChange={(e) => setProp(prop, Number(e.target.value) / scale, `Set ${label}`)} /><input className="vpf-num" type="number" min={min} max={max} step={step} value={Math.round(v * 100) / 100} aria-label={`${label} number`} onChange={(e) => setProp(prop, Number(e.target.value) / scale, `Set ${label}`)} /><span className="vpf-unit">{unit}</span><KF prop={prop} value={base} />{list.length > 0 && <span className="vpf-kfcount">{list.length}kf</span>}</div>; };
  const updInst = (inst: EffectInstance, key: string, value: any) => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id !== clip.id ? c : ({ ...c, effects: c.effects.map((e) => e.uid === inst.uid ? { ...e, params: { ...e.params, [key]: value } } : e), audioEffects: c.audioEffects.map((e) => e.uid === inst.uid ? { ...e, params: { ...e.params, [key]: value } } : e) })) }), 'Edit effect parameter');
  const toggleInst = (inst: EffectInstance) => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id !== clip.id ? c : ({ ...c, effects: c.effects.map((e) => e.uid === inst.uid ? { ...e, enabled: !e.enabled } : e), audioEffects: c.audioEffects.map((e) => e.uid === inst.uid ? { ...e, enabled: !e.enabled } : e) })) }), 'Toggle effect');
  const removeInst = (inst: EffectInstance) => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id !== clip.id ? c : ({ ...c, effects: c.effects.filter((e) => e.uid !== inst.uid), audioEffects: c.audioEffects.filter((e) => e.uid !== inst.uid), keyframes: Object.fromEntries(Object.entries(c.keyframes || {}).filter(([k]) => !k.startsWith(`fx:${inst.uid}:`))) })) }), 'Remove effect');
  const allInst = [...clip.effects.map((e) => ({ inst: e, audio: false })), ...clip.audioEffects.map((e) => ({ inst: e, audio: true }))];
  const transition = clip.transitionIn;

  return (
    <div className="vpf-root">
      <div className="vpf-head"><strong>{clip.name}</strong><span className={`vpm-kind ${clip.kind}`}>{clip.kind}</span><span>{track?.name}</span><span>{clip.duration.toFixed(2)}s · in {clip.inPoint.toFixed(2)}s</span>{media && <span>{media.width ? `${media.width}×${media.height}` : ''}</span>}</div>
      <div className="vpf-scroll">
        <section className="vpf-sec">
          <h4>Transform & Compositing</h4>
          <Prop label="Opacity" prop="opacity" min={0} max={100} unit="%" base={clip.opacity ?? 1} scale={100} />
          <Prop label="Scale" prop="scale" min={5} max={300} unit="%" base={clip.scale ?? 100} />
          {clip.kind !== 'audio' && <Prop label="Position X" prop="x" min={-50} max={150} unit="%" base={clip.x ?? 0} scale={100} />}
          {clip.kind !== 'audio' && <Prop label="Position Y" prop="y" min={-50} max={150} unit="%" base={clip.y ?? 0} scale={100} />}
          {clip.kind !== 'audio' && <Prop label="Rotation" prop="rotation" min={-180} max={180} unit="°" base={clip.rotation ?? 0} />}
          {clip.kind !== 'audio' && clip.kind !== 'title' && clip.kind !== 'shape' && !(clip.kind === 'video' && clip.scale === 100) && <span className="vpf-note">Scale, X and Y position overlay clips on the Program monitor and in the FFmpeg export.</span>}
          {(clip.kind === 'video' || clip.kind === 'audio') && <Prop label="Volume" prop="volume" min={0} max={200} unit="%" base={clip.volume ?? 1} scale={100} />}
          {clip.kind === 'video' && <label className="vpf-check"><input type="checkbox" checked={Boolean(clip.reversed)} onChange={(e) => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, reversed: e.target.checked } : c) }), 'Reverse clip')} /> Reverse playback {clip.reversed && <em>· preview plays backwards and export reverses the clip</em>}</label>}
        </section>
        <section className="vpf-sec">
          <h4>Time, Fades & Keyframes</h4>
          <div className="vpf-row"><label className="vpf-label">Speed</label><input type="range" min={0.25} max={4} step={0.05} value={clip.speed} aria-label="Speed" onChange={(e) => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, speed: Number(e.target.value) } : c) }), 'Set clip speed')} /><input className="vpf-num" type="number" min={0.25} max={4} step={0.05} value={clip.speed} aria-label="Speed number" onChange={(e) => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, speed: clamp(Number(e.target.value) || 1, 0.25, 4) } : c) }), 'Set clip speed')} /><span className="vpf-unit">×</span></div>
          <div className="vpf-row"><label className="vpf-label">Fade In</label><input type="range" min={0} max={Math.max(1, clip.duration / 2)} step={0.05} value={clip.fadeIn} aria-label="Fade in" onChange={(e) => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, fadeIn: Number(e.target.value) } : c) }), 'Set fade in')} /><span className="vpf-unit">{clip.fadeIn.toFixed(2)}s</span></div>
          <div className="vpf-row"><label className="vpf-label">Fade Out</label><input type="range" min={0} max={Math.max(1, clip.duration / 2)} step={0.05} value={clip.fadeOut} aria-label="Fade out" onChange={(e) => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, fadeOut: Number(e.target.value) } : c) }), 'Set fade out')} /><span className="vpf-unit">{clip.fadeOut.toFixed(2)}s</span></div>
          {clip.kind !== 'audio' && <div className="vpf-row"><label className="vpf-label">Transition</label><select value={transition?.type || 'cut'} aria-label="Clip transition" onChange={(e) => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, transitionIn: transitionRef(e.target.value, transition?.duration || 0.5) } : c) }), 'Set transition')}>{TRANSITIONS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>{transition && <><input className="vpf-num" type="number" min={0.15} max={3} step={0.05} value={transition.duration} aria-label="Transition duration" onChange={(e) => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, transitionIn: transitionRef(transition.type, clamp(Number(e.target.value) || 0.5, 0.15, 3)) } : c) }), 'Set transition duration')} /><span className="vpf-unit">s</span></>}</div>}
          <span className="vpf-note">Keyframes animate in the live Program monitor. Export flattens keyframed values to the clip midpoint value; transitions, fades, speed, reverse, opacity and effects render in FFmpeg.</span>
        </section>
        {clip.kind === 'video' && (
          <section className="vpf-sec">
            <h4>Chroma Key</h4>
            <label className="vpf-check"><input type="checkbox" checked={Boolean(clip.chromaKey)} onChange={(e) => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, chromaKey: e.target.checked, chromaColor: c.chromaColor || '#00ff00', chromaSimilarity: c.chromaSimilarity ?? 0.28, chromaBlend: c.chromaBlend ?? 0.1 } : c) }), 'Toggle chroma key')} /> Remove key color on overlay tracks (V2 and higher)</label>
            {clip.chromaKey && <><div className="vpf-row"><label className="vpf-label">Key color</label><input type="color" value={clip.chromaColor || '#00ff00'} aria-label="Chroma key color" onChange={(e) => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, chromaColor: e.target.value } : c) }), 'Chroma key color')} /></div>
              <div className="vpf-row"><label className="vpf-label">Similarity</label><input type="range" min={0.02} max={1} step={0.01} value={clip.chromaSimilarity ?? 0.28} aria-label="Chroma similarity" onChange={(e) => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, chromaSimilarity: Number(e.target.value) } : c) }), 'Chroma similarity')} /><span className="vpf-unit">{clip.chromaSimilarity ?? 0.28}</span></div>
              <div className="vpf-row"><label className="vpf-label">Blend</label><input type="range" min={0} max={0.5} step={0.01} value={clip.chromaBlend ?? 0.1} aria-label="Chroma blend" onChange={(e) => apply((p) => ({ ...p, clips: p.clips.map((c) => c.id === clip.id ? { ...c, chromaBlend: Number(e.target.value) } : c) }), 'Chroma blend')} /><span className="vpf-unit">{clip.chromaBlend ?? 0.1}</span></div></>}
          </section>
        )}
        <section className="vpf-sec">
          <h4>Applied Effects <span>{allInst.length}</span></h4>
          {allInst.length === 0 && <div className="vpe-hint">No effects on this clip. Open the Effects panel and click an effect to add it. Plugin effects appear in the same list.</div>}
          {allInst.map(({ inst, audio }) => {
            const def = defsMap.get(inst.id);
            return (
              <div key={inst.uid} className={`vpf-fx ${inst.enabled ? '' : 'is-off'}`} data-fx-id={inst.id}>
                <div className="vpf-fx-head">
                  <input type="checkbox" checked={inst.enabled} title="Enable or bypass effect" aria-label={`Enable ${def?.label || inst.id}`} onChange={() => toggleInst(inst)} />
                  <strong>{def?.label || inst.name || inst.id}</strong>{def?.plugin && <span className="vpe-plugin-badge">PLUGIN</span>}{audio && <span className="vpe-audio-badge">AUDIO</span>}
                  <span className="vpf-grow" />
                  <button type="button" className="vpd-btn" title="Reset parameters to defaults" onClick={() => { if (!def) return; apply((p) => ({ ...p, clips: p.clips.map((c) => c.id !== clip.id ? c : ({ ...c, effects: c.effects.map((e) => e.uid === inst.uid ? { ...e, params: defaultParams(def) } : e), audioEffects: c.audioEffects.map((e) => e.uid === inst.uid ? { ...e, params: defaultParams(def) } : e) })) }), 'Reset effect'); }}>Reset</button>
                  <button type="button" className="vpd-btn" title="Remove effect" onClick={() => removeInst(inst)}><X size={12} /></button>
                </div>
                {def ? <>{def.params.map((pr) => <ParamRow key={pr.key} clip={clip} inst={inst} def={def} param={pr} onChange={(v) => updInst(inst, pr.key, v)} />)}{def.note && <div className="vpf-note">{def.note}</div>}</> : <div className="vpf-note">This effect is unavailable. The plugin may be disabled or uninstalled. The clip keeps its settings.</div>}
              </div>
            );
          })}
          {clip.grade.lutId && <div className="vpf-note">LUT applied: {project.luts[clip.grade.lutId]?.name || clip.grade.lutId}. The preview uses a CSS approximation; the FFmpeg export applies lut3d.</div>}
          {ev && void localTime && null}
        </section>
      </div>
    </div>
  );
}
