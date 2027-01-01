import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioWaveform, Play, Square, Download, Library, Save, Trash2, Eraser, Power, Info, Piano, Repeat, Dice5, SlidersHorizontal,
} from 'lucide-react';
import { Badge, RangeField, Segmented, Toggle, InfoNote, Spinner, cx } from './ui';
import { uploadAsset } from '../lib/api';
import { useToast } from '../lib/store';
import type { Asset } from '../lib/types';
import type { MusicLevel } from '../lib/musicLevels';
import { reportNowPlaying, stopNowPlaying } from '../lib/nowPlaying';
import {
  SYNTH_PRESETS, ARP_PATTERNS, ARP_RATES, SYNTH_KEY_MAP, KEY_LABELS,
  clonePreset, newCustomPreset, normalizeSynthPreset, isBlackKey, buildKeyboardMidi,
  SynthEngine, sequenceToSynthNotes, buildArpNotes, renderSynthWav,
  type SynthPreset, type SynthWave, type SynthArpPattern,
} from '../lib/synth';

const CUSTOM_KEY = 'modus.music.synth.presets.v1';
const SEQ_LEN = 16;
const SEQ_BASE = 48; // C3..C5 grid
const DEFAULT_SEQ: (number | null)[] = [
  60, null, 63, null, 67, null, 70, null, 72, null, 70, null, 67, null, 63, null,
];

function readCustomPresets(): SynthPreset[] {
  try {
    const raw = localStorage.getItem(CUSTOM_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(arr)) return [];
    return arr.map(normalizeSynthPreset).filter(Boolean).slice(0, 40) as SynthPreset[];
  } catch {
    return [];
  }
}

function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

const WAVES: { value: SynthWave; label: string }[] = [
  { value: 'sawtooth', label: 'Saw' },
  { value: 'square', label: 'Square' },
  { value: 'pulse', label: 'Pulse' },
  { value: 'triangle', label: 'Triangle' },
  { value: 'sine', label: 'Sine' },
  { value: 'noise', label: 'Noise' },
];

function holdSteps(lane: (number | null)[], step: number, maxSteps: number): number {
  const n = lane.length;
  let hold = 1;
  while (hold < maxSteps && hold < n && (lane[step + hold] === null || lane[step + hold] === undefined)) hold++;
  return hold;
}

function isHeldNote(lane: (number | null)[], step: number, value: number, maxHold: number): boolean {
  if (lane[step] !== null && lane[step] !== undefined) return false;
  const n = lane.length;
  for (let k = 1; k <= maxHold && k < n; k++) {
    const idx = ((step - k) % n + n) % n;
    const v = lane[idx];
    if (v !== null && v !== undefined) return v === value;
  }
  return false;
}

export default function SynthLabPanel({ canWrite, projectId, onRendered, onUseAsSample, level = 'expert', onLevelChange }: {
  canWrite: boolean;
  projectId: string;
  onRendered?: (asset: Asset) => void;
  onUseAsSample?: (asset: Asset) => void;
  level?: MusicLevel;
  onLevelChange?: (level: MusicLevel) => void;
}) {
  const toast = useToast();
  const [custom, setCustom] = useState<SynthPreset[]>(() => readCustomPresets());
  const presets = useMemo(() => [...SYNTH_PRESETS, ...custom], [custom]);
  const [presetId, setPresetId] = useState('fat-bass');
  const [patch, setPatch] = useState<SynthPreset>(() => clonePreset(SYNTH_PRESETS.find((p) => p.id === 'fat-bass') || SYNTH_PRESETS[0]));
  const [presetName, setPresetName] = useState('');
  const [activeNotes, setActiveNotes] = useState<number[]>([]);
  const [octaveBase, setOctaveBase] = useState(3);

  // Step sequencer + render state.
  const [seqSteps, setSeqSteps] = useState<(number | null)[]>(() => [...DEFAULT_SEQ]);
  const [seqBpm, setSeqBpm] = useState(110);
  const [renderBars, setRenderBars] = useState<'1' | '2' | '4'>('1');
  const [seqPlaying, setSeqPlaying] = useState(false);
  const [seqStep, setSeqStep] = useState(-1);
  const [renderBusy, setRenderBusy] = useState('');
  const [renderError, setRenderError] = useState('');
  const [lastSaved, setLastSaved] = useState<Asset | null>(null);

  const engineRef = useRef<SynthEngine | null>(null);
  const seqTimerRef = useRef<number | null>(null);
  const seqRafRef = useRef<number | null>(null);
  const seqLiveRef = useRef<{ nextTime: number; step: number; timeline: { time: number; step: number }[] } | null>(null);
  const npTokenRef = useRef<number | null>(null);
  const pressedKeysRef = useRef<Map<string, number>>(new Map());
  const seqStepsRef = useRef(seqSteps);
  const seqBpmRef = useRef(seqBpm);
  useEffect(() => { seqStepsRef.current = seqSteps; }, [seqSteps]);
  useEffect(() => { seqBpmRef.current = seqBpm; }, [seqBpm]);

  // Create the engine on mount; dispose on unmount so sound never lingers.
  useEffect(() => {
    const eng = new SynthEngine(patch);
    eng.onActive = (notes) => setActiveNotes(notes);
    engineRef.current = eng;
    return () => {
      if (seqTimerRef.current !== null) window.clearInterval(seqTimerRef.current);
      if (seqRafRef.current !== null) cancelAnimationFrame(seqRafRef.current);
      if (npTokenRef.current !== null) { stopNowPlaying(npTokenRef.current); npTokenRef.current = null; }
      eng.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const syncPatch = useCallback((next: SynthPreset) => {
    setPatch(next);
    engineRef.current?.setPreset(next);
  }, []);

  const change = useCallback((fn: (p: SynthPreset) => SynthPreset) => {
    setPatch((prev) => {
      const next = fn(clonePreset(prev));
      engineRef.current?.setPreset(next);
      return next;
    });
  }, []);

  const selectPreset = (id: string) => {
    const found = presets.find((p) => p.id === id);
    if (!found) return;
    const next = clonePreset(found);
    setPresetId(id);
    setPresetName(found.category === 'User' ? found.name : '');
    engineRef.current?.panic();
    syncPatch(next);
  };

  const saveCustom = () => {
    const name = presetName.trim() || `${patch.name} Copy`;
    const created = newCustomPreset(patch, name);
    const next = [...custom, created].slice(-40);
    setCustom(next);
    try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(next)); } catch { toast.error('Browser storage is full. Delete an old custom patch first.'); return; }
    setPresetId(created.id);
    syncPatch(created);
    toast.success(`Saved custom synth patch "${created.name}".`);
  };

  const deleteCustom = () => {
    const cur = presets.find((p) => p.id === presetId);
    if (!cur || cur.category !== 'User') return;
    const next = custom.filter((p) => p.id !== presetId);
    setCustom(next);
    try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    const fallback = SYNTH_PRESETS[1];
    setPresetId(fallback.id);
    setPresetName('');
    syncPatch(clonePreset(fallback));
    toast.info(`Deleted custom patch "${cur.name}".`);
  };

  // ---------- Computer keyboard ----------
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || t?.isContentEditable) return;
      const semi = SYNTH_KEY_MAP[e.key.toLowerCase()];
      if (semi === undefined) return;
      e.preventDefault();
      if (pressedKeysRef.current.has(e.key.toLowerCase())) return;
      const midi = 12 * (octaveBase + 1) + semi;
      pressedKeysRef.current.set(e.key.toLowerCase(), midi);
      engineRef.current?.keyDown(midi);
    };
    const up = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const midi = pressedKeysRef.current.get(k);
      if (midi === undefined) return;
      pressedKeysRef.current.delete(k);
      engineRef.current?.keyUp(midi);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, [octaveBase]);

  // Release mouse keys when the window loses focus so notes never stick.
  useEffect(() => {
    const blur = () => {
      pressedKeysRef.current.clear();
      engineRef.current?.panic();
    };
    window.addEventListener('blur', blur);
    return () => window.removeEventListener('blur', blur);
  }, []);

  const pressKey = (midi: number) => { engineRef.current?.keyDown(midi); };
  const releaseKey = (midi: number) => { engineRef.current?.keyUp(midi); };

  const keyboard = useMemo(() => buildKeyboardMidi(octaveBase), [octaveBase]);
  const baseMidi = keyboard[0];
  const activeSet = useMemo(() => new Set(activeNotes), [activeNotes]);

  // ---------- Loop sequencer (live playback) ----------
  const stopSeq = useCallback(() => {
    if (npTokenRef.current !== null) { stopNowPlaying(npTokenRef.current); npTokenRef.current = null; }
    if (seqTimerRef.current !== null) { window.clearInterval(seqTimerRef.current); seqTimerRef.current = null; }
    if (seqRafRef.current !== null) { cancelAnimationFrame(seqRafRef.current); seqRafRef.current = null; }
    seqLiveRef.current = null;
    setSeqPlaying(false);
    setSeqStep(-1);
  }, []);

  useEffect(() => () => {
    if (seqTimerRef.current !== null) window.clearInterval(seqTimerRef.current);
    if (seqRafRef.current !== null) cancelAnimationFrame(seqRafRef.current);
  }, []);

  const startSeq = () => {
    const eng = engineRef.current;
    if (!eng) return;
    if (seqPlaying) { stopSeq(); eng.panic(); return; }
    try {
      if (!seqStepsRef.current.some((v) => v !== null && v !== undefined)) {
        toast.info('Place at least one note on the 16-step grid first.');
        return;
      }
      const now = eng.now();
      const st = { nextTime: now + 0.08, step: 0, timeline: [] as { time: number; step: number }[] };
      seqLiveRef.current = st;
      const tick = () => {
        const s = seqLiveRef.current;
        if (!s) return;
        const bpmNow = Math.max(50, Math.min(200, seqBpmRef.current || 110));
        const stepDur = 60 / bpmNow / 4;
        const ahead = eng.now() + 0.13;
        let guard = 0;
        while (s.nextTime < ahead && guard++ < 32) {
          const steps = seqStepsRef.current;
          const midi = steps[s.step];
          if (midi !== null && midi !== undefined) {
            const hold = holdSteps(steps, s.step, 4);
            eng.playScheduled(midi, 0.9, s.nextTime, Math.max(0.04, hold * stepDur * 0.92));
          }
          s.timeline.push({ time: s.nextTime, step: s.step });
          if (s.timeline.length > 64) s.timeline.splice(0, s.timeline.length - 64);
          s.step = (s.step + 1) % SEQ_LEN;
          s.nextTime += stepDur;
        }
      };
      const loop = () => {
        const s = seqLiveRef.current;
        if (!s) return;
        const t = eng.now();
        let cur = -1;
        for (let i = s.timeline.length - 1; i >= 0; i--) if (s.timeline[i].time <= t + 0.002) { cur = s.timeline[i].step; break; }
        setSeqStep((prev) => (prev === cur ? prev : cur));
        seqRafRef.current = requestAnimationFrame(loop);
      };
      tick();
      seqTimerRef.current = window.setInterval(tick, 25);
      seqRafRef.current = requestAnimationFrame(loop);
      setSeqPlaying(true);
      const bpmNow = Math.max(50, Math.min(200, seqBpm || 110));
      npTokenRef.current = reportNowPlaying({
        title: `Synth loop · ${patch.name}`,
        source: 'Music Studio · Synth Lab',
        kind: 'Synth loop',
        detail: `${bpmNow} BPM · 16-step sequencer`,
      }, { stop: () => { stopSeq(); engineRef.current?.panic(); } });
    } catch (e: any) {
      toast.error(e?.message || 'Could not start the step sequencer.');
      stopSeq();
    }
  };

  const toggleSeqNote = (step: number, midi: number) => {
    setSeqSteps((prev) => prev.map((v, i) => (i === step ? (v === midi ? null : midi) : v)));
  };

  // ---------- Render loop to WAV ----------
  const seqHasNotes = seqSteps.some((v) => v !== null && v !== undefined);
  const bars = Number(renderBars) || 1;
  const loopSec = bars * SEQ_LEN * (60 / Math.max(50, Math.min(200, seqBpm || 110)) / 4);

  const renderLoop = async (mode: 'library' | 'download') => {
    if (renderBusy) return;
    if (mode === 'library' && !canWrite) { toast.error('Your role cannot add assets to the library.'); return; }
    setRenderError('');
    let notes;
    if (seqHasNotes) {
      notes = sequenceToSynthNotes(seqSteps, seqBpm, bars);
    } else {
      const held = activeNotes;
      if (!held.length) {
        const msg = 'Place notes on the 16-step grid or hold keys on the keyboard to render a loop.';
        setRenderError(msg);
        toast.error(msg);
        return;
      }
      // Empty grid: arpeggiate held keys when the arp is on, otherwise hold them as a chord.
      notes = patch.arp.on
        ? buildArpNotes(held, patch, loopSec)
        : held.map((m, i) => ({ midi: m, start: i * 0.01, dur: loopSec * 0.96, vel: 0.85 }));
    }
    if (!notes.length) { setRenderError('No notes to render.'); return; }
    const fileName = `Synth Lab — ${patch.name}${bars === 1 ? ' loop' : ` ${bars} bars`}.wav`;
    setRenderBusy(mode === 'library' ? 'Rendering loop offline in the browser…' : 'Rendering WAV for download…');
    try {
      const res = await renderSynthWav({ preset: patch, notes, loopSec, tailSec: 1.4 });
      if (mode === 'download') {
        downloadBlob(fileName, res.blob);
        toast.success(`Synth loop rendered locally (${res.duration.toFixed(1)} s). Check your downloads.`);
        return;
      }
      const { asset } = await uploadAsset(new File([res.blob], fileName, { type: 'audio/wav' }), {
        projectId: projectId || null,
        tags: ['music', 'synth', 'synth-lab', 'generated', 'wav', patch.category.toLowerCase()],
        source: 'music-studio',
        meta: {
          preset: patch.name, bpm: seqBpm, bars, duration: res.duration, loopSec: res.loopSec,
          key: patch.id, arp: patch.arp.on, engine: 'MODUS Synth Lab — Web Audio offline render',
          osc: patch.osc.filter((o) => o.on).map((o) => o.wave),
        },
      });
      setLastSaved(asset as Asset);
      onRendered?.(asset as Asset);
      toast.success(`Saved "${asset.name}" (${res.duration.toFixed(1)} s) to the library.`);
    } catch (e: any) {
      const msg = e?.message || 'Synth render failed.';
      setRenderError(msg);
      toast.error(msg);
    } finally {
      setRenderBusy('');
    }
  };

  const seqRows = useMemo(() => Array.from({ length: 25 }, (_, i) => SEQ_BASE + 24 - i), []);
  const activeNames = activeNotes.map((m) => {
    const oct = Math.floor(m / 12) - 1;
    const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    return `${names[((m % 12) + 12) % 12]}${oct}`;
  });
  const curPreset = presets.find((p) => p.id === presetId);
  const isCustom = curPreset?.category === 'User';
  const keyHint = (semi: number) => KEY_LABELS[semi] || '';

  return (
    <div className="syn-lab">
      <section className="studio-panel syn-head">
        <div className="syn-head-row">
          <div>
            <div className="studio-panel-title"><span className="row gap-6"><AudioWaveform size={15} className="accent" />Synth Lab · advanced synthesizer</span><Badge tone="green">REAL WEB AUDIO</Badge></div>
            <p className="field-hint syn-head-desc">3 oscillators + sub + noise, resonant filter with envelope, amp ADSR, LFO, drive, unison, glide, arpeggiator and a 16-step loop sequencer. Play with the on-screen keyboard or your computer keys, then render a real WAV loop to the library. Everything runs locally in this browser.</p>
          </div>
          <div className="syn-preset-picker">
            <label className="field">
              <span className="label">Patch</span>
              <select className="select" value={presetId} onChange={(e) => selectPreset(e.target.value)} aria-label="Synth patch">
                <optgroup label="Factory patches">
                  {SYNTH_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.category}</option>)}
                </optgroup>
                {custom.length > 0 && (
                  <optgroup label="My patches">
                    {custom.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </optgroup>
                )}
              </select>
            </label>
            {level !== 'easy' && (
              <div className="syn-save-row">
                <input className="input input-sm grow" value={presetName} onChange={(e) => setPresetName(e.target.value)} placeholder="Patch name" maxLength={40} aria-label="Custom patch name" />
                <button type="button" className="btn btn-sm btn-primary" onClick={saveCustom} title="Save the current settings as a custom patch in this browser"><Save size={13} />Save patch</button>
                {isCustom && <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={deleteCustom} title="Delete custom patch" aria-label="Delete custom patch"><Trash2 size={13} /></button>}
              </div>
            )}
          </div>
        </div>
        <div className="syn-preset-chips">
          {presets.map((p) => (
            <button key={p.id} type="button" className={cx('syn-chip', p.id === presetId && 'active')} onClick={() => selectPreset(p.id)} title={`${p.name} · ${p.category}`}>{p.name}</button>
          ))}
        </div>
        {level !== 'expert' && (
          <InfoNote tone="neutral" icon={<Info size={15} />}>
            {level === 'easy' ? (
              <>
                Easy view: preset patches, the keyboard and quick tone controls. Switch to{' '}
                <button type="button" className="ms-link-btn" onClick={() => onLevelChange?.('advanced')}>Advanced</button> for oscillators, filter envelope, arpeggiator, sequencer and loop render, or{' '}
                <button type="button" className="ms-link-btn" onClick={() => onLevelChange?.('expert')}>Expert</button> for every synth parameter.
              </>
            ) : (
              <>
                Advanced view: standard synth controls. Switch to{' '}
                <button type="button" className="ms-link-btn" onClick={() => onLevelChange?.('expert')}>Expert</button> to show the Expert parameters: LFO, drive, unison spread, glide, filter env amount, keytrack and polyphony.
              </>
            )}
          </InfoNote>
        )}
      </section>

      <div className="syn-layout">
        {/* Controls */}
        <div className="col gap-14 syn-controls">
          {level === 'easy' && (
            <section className="studio-panel syn-quick-panel">
              <div className="studio-panel-title"><span className="row gap-6"><SlidersHorizontal size={15} className="accent" />Quick sound controls</span><Badge tone="green">EASY</Badge></div>
              <RangeField label="Master volume" value={patch.volume} min={0} max={1} step={0.01} onChange={(v) => change((p) => { p.volume = v; return p; })} />
              <RangeField label="Cutoff" value={Math.round(patch.filter.cutoff)} min={40} max={12000} step={10} suffix=" Hz" onChange={(v) => change((p) => { p.filter.cutoff = v; return p; })} />
              <RangeField label="Resonance" value={patch.filter.resonance} min={0} max={24} step={0.5} onChange={(v) => change((p) => { p.filter.resonance = v; return p; })} />
              <div className="syn-two-col">
                <div className="syn-env-box">
                  <div className="syn-env-title">Amp envelope</div>
                  <RangeField label="Attack" value={patch.ampEnv.a} min={0.002} max={2} step={0.002} suffix=" s" onChange={(v) => change((p) => { p.ampEnv.a = v; return p; })} />
                  <RangeField label="Decay" value={patch.ampEnv.d} min={0.005} max={2} step={0.005} suffix=" s" onChange={(v) => change((p) => { p.ampEnv.d = v; return p; })} />
                  <RangeField label="Sustain" value={patch.ampEnv.s} min={0} max={1} step={0.01} onChange={(v) => change((p) => { p.ampEnv.s = v; return p; })} />
                  <RangeField label="Release" value={patch.ampEnv.r} min={0.01} max={3} step={0.01} suffix=" s" onChange={(v) => change((p) => { p.ampEnv.r = v; return p; })} />
                </div>
              </div>
              <p className="field-hint">These four controls shape the sound you hear from the keyboard. Oscillator waves, filter envelope, arpeggiator, sequencer and loop render open at Advanced level.</p>
            </section>
          )}
          {level !== 'easy' && (
          <section className="studio-panel">
            <div className="studio-panel-title"><span className="row gap-6"><AudioWaveform size={15} className="accent" />Oscillators</span><Badge>{patch.osc.filter((o) => o.on).length} / 3 ON</Badge></div>
            <div className="syn-osc-list">
              {patch.osc.map((o, i) => (
                <div className={cx('syn-osc-row', !o.on && 'is-off')} key={i}>
                  <div className="syn-osc-head">
                    <label className="syn-check"><input type="checkbox" checked={o.on} onChange={(e) => change((p) => { p.osc[i].on = e.target.checked; return p; })} /><span>OSC {i + 1}</span></label>
                    <select className="select input-sm syn-wave-select" value={o.wave} onChange={(e) => change((p) => { p.osc[i].wave = e.target.value as SynthWave; p.osc[i].on = true; return p; })} aria-label={`Oscillator ${i + 1} wave`}>
                      {WAVES.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}
                    </select>
                    <label className="syn-mini-field"><span>OCT</span>
                      <select className="select input-sm" value={o.octave} onChange={(e) => change((p) => { p.osc[i].octave = Number(e.target.value); return p; })} aria-label={`Oscillator ${i + 1} octave`}>
                        {[-2, -1, 0, 1, 2].map((v) => <option key={v} value={v}>{v > 0 ? `+${v}` : v}</option>)}
                      </select>
                    </label>
                    <label className="syn-mini-field"><span>SEMI</span>
                      <select className="select input-sm" value={o.semitone} onChange={(e) => change((p) => { p.osc[i].semitone = Number(e.target.value); return p; })} aria-label={`Oscillator ${i + 1} semitone`}>
                        {[-12, -7, -5, 0, 5, 7, 12].map((v) => <option key={v} value={v}>{v > 0 ? `+${v}` : v}</option>)}
                      </select>
                    </label>
                    <span className="syn-osc-level mono-small">{Math.round(o.level * 100)}%</span>
                  </div>
                  <div className="syn-osc-sliders">
                    <RangeField label="Detune" value={o.detune} min={-50} max={50} step={1} suffix=" ct" onChange={(v) => change((p) => { p.osc[i].detune = v; return p; })} />
                    <RangeField label="Level" value={o.level} min={0} max={1} step={0.01} onChange={(v) => change((p) => { p.osc[i].level = v; return p; })} />
                  </div>
                </div>
              ))}
            </div>
          </section>
          )}

          {level !== 'easy' && (
          <section className="studio-panel">
            <div className="studio-panel-title"><span className="row gap-6"><Dice5 size={15} className="accent" />Mix, filter and envelopes</span><Badge>SUBTRACTIVE</Badge></div>
            <div className="syn-sub-head">Sub oscillator &amp; noise</div>
            <div className="syn-mix-grid">
              <label className="syn-check"><input type="checkbox" checked={patch.sub.on} onChange={(e) => change((p) => { p.sub.on = e.target.checked; return p; })} /><span>Sub on</span></label>
              <select className="select input-sm" value={patch.sub.wave} onChange={(e) => change((p) => { p.sub.wave = e.target.value as 'sine' | 'triangle' | 'square'; return p; })} aria-label="Sub oscillator wave">
                <option value="sine">Sine</option><option value="triangle">Triangle</option><option value="square">Square</option>
              </select>
              <label className="syn-mini-field"><span>OCT</span>
                <select className="select input-sm" value={patch.sub.octave} onChange={(e) => change((p) => { p.sub.octave = Number(e.target.value); return p; })} aria-label="Sub oscillator octave">
                  {[-2, -1, 0, 1].map((v) => <option key={v} value={v}>{v > 0 ? `+${v}` : v}</option>)}
                </select>
              </label>
              <label className="syn-check"><input type="checkbox" checked={patch.noise.on} onChange={(e) => change((p) => { p.noise.on = e.target.checked; return p; })} /><span>Noise on</span></label>
            </div>
            <div className="syn-two-col">
              <RangeField label="Sub level" value={patch.sub.level} min={0} max={1} step={0.01} onChange={(v) => change((p) => { p.sub.level = v; return p; })} />
              <RangeField label="Noise level" value={patch.noise.level} min={0} max={1} step={0.01} onChange={(v) => change((p) => { p.noise.level = v; return p; })} />
              <RangeField label="Master volume" value={patch.volume} min={0} max={1} step={0.01} onChange={(v) => change((p) => { p.volume = v; return p; })} />
              {level === 'expert' && (
                <>
                  <RangeField label="Unison voices" value={patch.unison.voices} min={1} max={5} step={1} onChange={(v) => change((p) => { p.unison.voices = v; return p; })} />
                  <RangeField label="Unison spread" value={patch.unison.spread} min={0} max={60} step={1} suffix=" ct" onChange={(v) => change((p) => { p.unison.spread = v; return p; })} />
                  <RangeField label="Glide" value={patch.glide} min={0} max={0.4} step={0.005} suffix=" s" onChange={(v) => change((p) => { p.glide = v; return p; })} />
                  <RangeField label="Drive" value={patch.drive} min={0} max={1} step={0.01} onChange={(v) => change((p) => { p.drive = v; return p; })} />
                  <RangeField label="Polyphony" value={patch.polyphony} min={1} max={12} step={1} onChange={(v) => change((p) => { p.polyphony = v; return p; })} />
                </>
              )}
            </div>
            {level !== 'expert' && (
              <p className="field-hint">Expert parameters (unison voices and spread, glide, drive, polyphony, filter env amount and keytrack) are hidden at Advanced level. Switch to Expert to show them; their values stay saved.</p>
            )}

            <div className="syn-sub-head">Resonant filter</div>
            <div className="syn-mix-grid syn-filter-grid">
              <label className="field"><span className="label">Type</span>
                <select className="select input-sm" value={patch.filter.type} onChange={(e) => change((p) => { p.filter.type = e.target.value as SynthPreset['filter']['type']; return p; })} aria-label="Filter type">
                  <option value="lowpass">Low-pass</option><option value="bandpass">Band-pass</option><option value="highpass">High-pass</option>
                </select>
              </label>
              <RangeField label="Cutoff" value={Math.round(patch.filter.cutoff)} min={40} max={12000} step={10} suffix=" Hz" onChange={(v) => change((p) => { p.filter.cutoff = v; return p; })} />
              <RangeField label="Resonance" value={patch.filter.resonance} min={0} max={24} step={0.5} onChange={(v) => change((p) => { p.filter.resonance = v; return p; })} />
              {level === 'expert' && (
                <>
                  <RangeField label="Env amount" value={patch.filter.envAmount} min={-100} max={100} step={5} suffix="%" onChange={(v) => change((p) => { p.filter.envAmount = v; return p; })} />
                  <RangeField label="Keytrack" value={patch.filter.keytrack} min={0} max={100} step={5} suffix="%" onChange={(v) => change((p) => { p.filter.keytrack = v; return p; })} />
                </>
              )}
            </div>
            <div className="syn-two-col">
              <div className="syn-env-box">
                <div className="syn-env-title">Filter envelope</div>
                <RangeField label="Attack" value={patch.filterEnv.a} min={0.002} max={2} step={0.002} suffix=" s" onChange={(v) => change((p) => { p.filterEnv.a = v; return p; })} />
                <RangeField label="Decay" value={patch.filterEnv.d} min={0.005} max={2} step={0.005} suffix=" s" onChange={(v) => change((p) => { p.filterEnv.d = v; return p; })} />
                <RangeField label="Sustain" value={patch.filterEnv.s} min={0} max={1} step={0.01} onChange={(v) => change((p) => { p.filterEnv.s = v; return p; })} />
                <RangeField label="Release" value={patch.filterEnv.r} min={0.01} max={3} step={0.01} suffix=" s" onChange={(v) => change((p) => { p.filterEnv.r = v; return p; })} />
              </div>
              <div className="syn-env-box">
                <div className="syn-env-title">Amp envelope</div>
                <RangeField label="Attack" value={patch.ampEnv.a} min={0.002} max={2} step={0.002} suffix=" s" onChange={(v) => change((p) => { p.ampEnv.a = v; return p; })} />
                <RangeField label="Decay" value={patch.ampEnv.d} min={0.005} max={2} step={0.005} suffix=" s" onChange={(v) => change((p) => { p.ampEnv.d = v; return p; })} />
                <RangeField label="Sustain" value={patch.ampEnv.s} min={0} max={1} step={0.01} onChange={(v) => change((p) => { p.ampEnv.s = v; return p; })} />
                <RangeField label="Release" value={patch.ampEnv.r} min={0.01} max={3} step={0.01} suffix=" s" onChange={(v) => change((p) => { p.ampEnv.r = v; return p; })} />
              </div>
            </div>

            {level === 'expert' && (
              <>
                <div className="syn-sub-head">Expert · LFO</div>
                <div className="syn-mix-grid syn-lfo-grid">
                  <label className="field"><span className="label">Target</span>
                    <select className="select input-sm" value={patch.lfo.target} onChange={(e) => change((p) => { p.lfo.target = e.target.value as SynthPreset['lfo']['target']; return p; })} aria-label="LFO target">
                      <option value="off">Off</option><option value="pitch">Pitch (vibrato)</option><option value="filter">Filter (sweep)</option><option value="amp">Amp (tremolo)</option>
                    </select>
                  </label>
                  <label className="field"><span className="label">Wave</span>
                    <select className="select input-sm" value={patch.lfo.wave} onChange={(e) => change((p) => { p.lfo.wave = e.target.value as SynthPreset['lfo']['wave']; return p; })} aria-label="LFO wave">
                      <option value="sine">Sine</option><option value="triangle">Triangle</option><option value="square">Square</option><option value="sawtooth">Saw</option>
                    </select>
                  </label>
                  <RangeField label="Rate" value={patch.lfo.rate} min={0.05} max={20} step={0.05} suffix=" Hz" onChange={(v) => change((p) => { p.lfo.rate = v; return p; })} />
                  <RangeField label="Depth" value={patch.lfo.depth} min={0} max={1} step={0.01} onChange={(v) => change((p) => { p.lfo.depth = v; return p; })} />
                </div>
              </>
            )}
          </section>
          )}

          {level !== 'easy' && (
          <section className="studio-panel">
            <div className="studio-panel-title"><span className="row gap-6"><Repeat size={15} className="accent" />Arpeggiator</span><Badge tone={patch.arp.on ? 'green' : 'neutral'}>{patch.arp.on ? 'ON' : 'OFF'}</Badge></div>
            <Toggle
              checked={patch.arp.on}
              onChange={(v) => change((p) => { p.arp.on = v; return p; })}
              label="Arpeggiator on"
              hint="Hold one or more keys (or notes on the grid) and the arpeggiator steps through them in the chosen order."
            />
            <div className="syn-two-col">
              <label className="field"><span className="label">Pattern</span>
                <select className="select input-sm" value={patch.arp.pattern} onChange={(e) => change((p) => { p.arp.pattern = e.target.value as SynthArpPattern; return p; })} aria-label="Arpeggiator pattern">
                  {ARP_PATTERNS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                </select>
              </label>
              <label className="field"><span className="label">Rate</span>
                <select className="select input-sm" value={patch.arp.rate} onChange={(e) => change((p) => { p.arp.rate = Number(e.target.value); return p; })} aria-label="Arpeggiator rate">
                  {ARP_RATES.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                </select>
              </label>
              <RangeField label="Octaves" value={patch.arp.octaves} min={1} max={4} step={1} onChange={(v) => change((p) => { p.arp.octaves = v; return p; })} />
              <RangeField label="Gate" value={Math.round(patch.arp.gate * 100)} min={5} max={150} step={5} suffix="%" onChange={(v) => change((p) => { p.arp.gate = v / 100; return p; })} />
            </div>
            <label className="syn-check syn-hold-check"><input type="checkbox" checked={patch.arp.hold} onChange={(e) => change((p) => { p.arp.hold = e.target.checked; return p; })} /><span>Hold / latch arpeggio after keys are released</span></label>
          </section>
          )}
        </div>

        {/* Play + sequence + render */}
        <div className="col gap-14 syn-play">
          <section className="studio-panel">
            <div className="studio-panel-title"><span className="row gap-6"><Piano size={15} className="accent" />Keyboard</span><Badge tone={activeNotes.length ? 'green' : 'neutral'}>{activeNotes.length ? `${activeNotes.length} NOTE${activeNotes.length === 1 ? '' : 'S'}` : 'READY'}</Badge></div>
            <div className="syn-key-toolbar">
              <div className="row gap-6">
                <button type="button" className="btn btn-sm" onClick={() => setOctaveBase((o) => Math.max(1, o - 1))} title="Shift keyboard down one octave">Oct −</button>
                <span className="syn-oct-label mono-small">C{octaveBase} – C{octaveBase + 2}</span>
                <button type="button" className="btn btn-sm" onClick={() => setOctaveBase((o) => Math.min(6, o + 1))} title="Shift keyboard up one octave">Oct +</button>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => { pressedKeysRef.current.clear(); engineRef.current?.panic(); }} title="Stop all sounding notes and the arpeggio"><Power size={13} />All notes off</button>
            </div>
            <div className="syn-note-display mono-small">
              {activeNames.length ? <span className="accent">● {activeNames.join(' · ')}</span> : <span>Press keys with the mouse or A W S E D F T G Y H U J K{patch.arp.on ? ' · arpeggiator ' + (patch.arp.hold ? 'latched' : 'active') : ''}</span>}
            </div>
            <div className="syn-keyboard" role="group" aria-label="Synth keyboard">
              {keyboard.map((midi) => {
                const black = isBlackKey(midi);
                const semi = midi - baseMidi;
                const label = KEY_LABELS[semi] || '';
                return (
                  <button
                    key={midi}
                    type="button"
                    className={cx('syn-key', black ? 'is-black' : 'is-white', activeSet.has(midi) && 'is-active')}
                    onPointerDown={(e) => { e.preventDefault(); pressKey(midi); }}
                    onPointerUp={() => releaseKey(midi)}
                    onPointerLeave={() => releaseKey(midi)}
                    onPointerCancel={() => releaseKey(midi)}
                    title={`${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][midi % 12]}${Math.floor(midi / 12) - 1}${label ? ` · key ${label}` : ''}`}
                    aria-label={`Note ${midi}`}
                  >
                    <span className="syn-key-label">{label}</span>
                    {!black && midi % 12 === 0 && <span className="syn-key-note">C{Math.floor(midi / 12) - 1}</span>}
                  </button>
                );
              })}
            </div>
            <p className="field-hint">Click or touch a key. Computer keys A W S E D F T G Y H U J K play the first octave from C{octaveBase}; use Oct −/+ for the rest of the range. With the arpeggiator on, hold keys to step through the pattern.</p>
          </section>

          {level !== 'easy' && (
          <section className="studio-panel syn-seq-panel">
            <div className="studio-panel-title"><span className="row gap-6"><AudioWaveform size={15} className="accent" />16-step loop sequencer</span><Badge tone={seqPlaying ? 'green' : 'neutral'}>{seqPlaying ? `STEP ${seqStep + 1}` : 'STOPPED'}</Badge></div>
            <div className="syn-seq-toolbar">
              <button type="button" className={cx('btn btn-sm', seqPlaying ? 'btn-danger' : 'btn-primary')} onClick={startSeq}>
                {seqPlaying ? <Square size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}{seqPlaying ? 'Stop loop' : 'Play loop'}
              </button>
              <label className="field syn-bpm-field"><span className="label">BPM</span>
                <input className="input input-sm" type="number" min={50} max={200} value={seqBpm} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) setSeqBpm(Math.max(50, Math.min(200, n))); }} aria-label="Sequencer tempo" />
              </label>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => { if (seqPlaying) stopSeq(); engineRef.current?.panic(); setSeqSteps(Array(SEQ_LEN).fill(null)); }} title="Clear the step grid"><Eraser size={13} />Clear grid</button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => { if (seqPlaying) stopSeq(); engineRef.current?.panic(); setSeqSteps([...DEFAULT_SEQ]); }} title="Restore the demo riff">Demo riff</button>
            </div>
            <div className="syn-seq-scroll">
              <div className="syn-seq-grid">
                <div className="syn-seq-row syn-seq-ruler">
                  <div className="syn-seq-label">Key</div>
                  {Array.from({ length: SEQ_LEN }, (_, s) => (
                    <div key={s} className={cx('syn-stepnum', s % 4 === 0 && 'beat', seqStep === s && 'active')}>{s + 1}</div>
                  ))}
                </div>
                {seqRows.map((midi) => (
                  <div className="syn-seq-row" key={midi}>
                    <div className={cx('syn-seq-label mono', midi % 12 === 0 && 'is-c')}>{['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][midi % 12]}{Math.floor(midi / 12) - 1}</div>
                    {Array.from({ length: SEQ_LEN }, (_, s) => {
                      const on = seqSteps[s] === midi;
                      const held = !on && isHeldNote(seqSteps, s, midi, 4);
                      return (
                        <button
                          key={s}
                          type="button"
                          className={cx('syn-cell', on && 'active', held && 'held', seqStep === s && 'now')}
                          onClick={() => toggleSeqNote(s, midi)}
                          title={on ? `Remove note at step ${s + 1}` : `Place ${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][midi % 12]}${Math.floor(midi / 12) - 1} at step ${s + 1}`}
                          aria-label={`Step ${s + 1} note ${midi}`}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
            <p className="field-hint">Click a cell to place or remove a note. One note per step; notes hold up to 4 steps. 16 steps = 1 bar of 16th notes. Play loop previews it live; Render exports it offline with the current patch.</p>
          </section>
          )}

          {level !== 'easy' && (
          <section className="studio-panel">
            <div className="studio-panel-title"><span className="row gap-6"><Library size={15} className="accent" />Render synth loop</span><Badge>WAV · 44.1 kHz</Badge></div>
            <div className="syn-render-row">
              <div className="field">
                <span className="label">Loop length</span>
                <Segmented size="sm" value={renderBars} onChange={(v) => setRenderBars(v)} options={[{ value: '1', label: '1 bar' }, { value: '2', label: '2 bars' }, { value: '4', label: '4 bars' }]} />
              </div>
              <span className="syn-loop-len mono-small">≈ {loopSec.toFixed(2)} s loop + release tail</span>
            </div>
            <div className="ms-export-btns">
              <button type="button" className="btn btn-primary btn-block" disabled={Boolean(renderBusy) || !canWrite} onClick={() => renderLoop('library')} title={!canWrite ? 'Viewer accounts cannot add assets to the library.' : 'Render the grid (or held keys with the arpeggiator) to a WAV and save it to the asset library'}>
                {renderBusy ? <Spinner size={14} /> : <Library size={15} />}{renderBusy ? renderBusy : 'Render loop to library'}
              </button>
              <button type="button" className="btn btn-block" disabled={Boolean(renderBusy)} onClick={() => renderLoop('download')}><Download size={15} />Download loop WAV</button>
            </div>
            {renderError && <div className="inline-error"><Info size={14} /><span>{renderError}</span></div>}
            {lastSaved && (
              <div className="syn-saved">
                <div className="grow">
                  <div className="syn-saved-name truncate" title={lastSaved.name}>{lastSaved.name}</div>
                  <div className="mono-small">Saved to the library · {Math.round(Number(lastSaved.meta?.duration || 0) * 10) / 10} s</div>
                </div>
                <a className="btn btn-sm" href={`/api/assets/${lastSaved.id}/download`}><Download size={13} />Download</a>
                {onUseAsSample && <button type="button" className="btn btn-sm btn-soft" onClick={() => onUseAsSample(lastSaved)} title="Load this loop as the DAW sampler sound">Send to sampler</button>}
              </div>
            )}
            <InfoNote icon={<Info size={15} />}>
              The render is real audio from the same synth engine you hear live: it uses the current patch (oscillators, filter, envelopes, LFO and drive) and the notes on the grid. If the grid is empty, held keys are rendered as an arpeggio when the arpeggiator is on, or held as a chord when it is off. Rendering runs offline in this browser; nothing is sent to an external service.
            </InfoNote>
          </section>
          )}
        </div>
      </div>
    </div>
  );
}
