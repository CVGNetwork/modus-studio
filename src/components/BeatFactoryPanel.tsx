import { useMemo, useState } from 'react';
import {
  Drum, Play, Square, Shuffle, Dice5, Save, Library, Download, Info, ListMusic, Database, RefreshCw, Volume2,
} from 'lucide-react';
import { Badge, InfoNote, RangeField, Segmented, Spinner, Toggle, cx } from './ui';
import { useToast } from '../lib/store';
import { fmtTime } from '../lib/api';
import type { Asset } from '../lib/types';
import type { MusicLevel } from '../lib/musicLevels';
import * as M from '../lib/music';
import {
  BEAT_STYLES, BEAT_COMPLEXITIES, BEAT_BAR_OPTIONS, beatStyleMeta, generateBeat,
  type BeatBarCount, type BeatComplexity, type BeatStyle, type GeneratedBeat,
} from '../lib/beatFactory';
import {
  KIT_SLOT_META, poolCategoryOf, isPoolAsset, type KitConfig, type KitSlotConfig, type KitSlotId,
} from '../lib/samplePool';

const clampBpm = (v: number) => Math.max(40, Math.min(220, Math.round(v) || 100));
const LENGTH_OPTIONS: { value: string; label: string }[] = [
  { value: 'full', label: 'Full sample' },
  { value: '0.1', label: '0.1 s' }, { value: '0.25', label: '0.25 s' }, { value: '0.5', label: '0.5 s' },
  { value: '1', label: '1 s' }, { value: '2', label: '2 s' }, { value: '4', label: '4 s' },
];

export type BeatFactoryPanelProps = {
  level: MusicLevel;
  onSetLevel: (level: MusicLevel) => void;
  canWrite: boolean;
  pool: Asset[];
  poolLoading: boolean;
  kit: KitConfig;
  kitErrors: Record<string, string>;
  onKitChange: (slot: KitSlotId, patch: Partial<KitSlotConfig>) => void;
  onAuditionSlot: (slot: M.DrumTrack) => void;
  onOpenPool: () => void;
  playing: boolean;
  onPlayToggle: () => void;
  onGenerated: (gen: GeneratedBeat) => void;
  onOpenPatterns: () => void;
  rootNote: number;
  scaleId: string;
  mood: string;
  onRootNoteChange: (key: number) => void;
  onScaleChange: (scale: string) => void;
  onMoodChange: (mood: string) => void;
  exportFormat: 'wav' | 'mp3' | 'flac' | 'ogg';
  onExportFormatChange: (fmt: 'wav' | 'mp3' | 'flac' | 'ogg') => void;
  renderBusy: string;
  exportError: string;
  onRender: () => Promise<void> | void;
};

export default function BeatFactoryPanel(props: BeatFactoryPanelProps) {
  const {
    level, onSetLevel, canWrite, pool, poolLoading, kit, kitErrors, onKitChange, onAuditionSlot, onOpenPool,
    playing, onPlayToggle, onGenerated, onOpenPatterns, rootNote, scaleId, mood, onRootNoteChange, onScaleChange,
    onMoodChange, exportFormat, onExportFormatChange, renderBusy, exportError, onRender,
  } = props;
  const toast = useToast();
  const [style, setStyle] = useState<BeatStyle>('trap');
  const [bars, setBars] = useState<BeatBarCount>(4);
  const [complexity, setComplexity] = useState<BeatComplexity>('standard');
  const [addBass, setAddBass] = useState(true);
  const [addChords, setAddChords] = useState(true);
  const [addMelody, setAddMelody] = useState(false);
  const [addFills, setAddFills] = useState(true);
  const [seed, setSeed] = useState('4207');
  const [bpm, setBpm] = useState(BEAT_STYLES[0].bpm);
  const [lastBeat, setLastBeat] = useState<GeneratedBeat | null>(null);

  const meta = beatStyleMeta(style);
  const poolSamples = useMemo(() => pool.filter(isPoolAsset), [pool]);
  const kitInUse = useMemo(() => KIT_SLOT_META.filter((m) => kit[m.slot].assetId), [kit]);
  const showKit = level !== 'easy';
  const showTrim = level === 'expert';

  const pickStyle = (id: BeatStyle) => {
    setStyle(id);
    setBpm(beatStyleMeta(id).bpm);
  };

  const randomSeed = () => setSeed(String(Math.floor(1000 + Math.random() * 89999)));

  const generate = () => {
    const gen = generateBeat({
      seed: seed.trim() || String(Date.now()), style, bars, complexity,
      addBass, addChords, addMelody, addFills, key: rootNote, scale: scaleId, mood,
    });
    const useBpm = clampBpm(bpm);
    const adjusted: GeneratedBeat = {
      ...gen, bpm: useBpm,
      summary: gen.summary.replace(`${gen.bpm} BPM`, `${useBpm} BPM`),
    };
    setLastBeat(adjusted);
    onGenerated(adjusted);
    toast.success(`Beat generated: ${adjusted.summary}. Loaded into the Patterns workspace.${level === 'easy' ? '' : kitInUse.length ? ` Sample kit active on ${kitInUse.length} slot${kitInUse.length === 1 ? '' : 's'}.` : ''}`);
  };

  return (
    <div className="studio-layout ms-layout bf-layout">
      <div className="col gap-14 ms-left">
        <section className="studio-panel">
          <div className="studio-panel-title">
            <span className="row gap-6"><Drum size={15} className="accent" />Beat Factory</span>
            <Badge tone="green">RULES + CHANCE</Badge>
          </div>
          <p className="field-hint">Pick a style and press Generate beat. MODUS writes real drum patterns (and optional bass, chords, melody and fills) into the DAW patterns and arrangement, ready to play, edit, mix and render.</p>

          <div className="field">
            <span className="label">Style</span>
            <div className="bf-style-grid">
              {BEAT_STYLES.map((s) => (
                <button key={s.id} type="button" className={cx('bf-style-card', style === s.id && 'active')} onClick={() => pickStyle(s.id)} title={`${s.desc} · ${s.bpm} BPM`}>
                  <strong>{s.label}</strong>
                  <span>{s.bpm} BPM</span>
                </button>
              ))}
            </div>
            <span className="field-hint bf-style-desc">{meta.desc} · recommended {meta.bpm} BPM.</span>
          </div>

          <div className="form-grid">
            <div className="field">
              <span className="label">Loop length</span>
              <Segmented size="sm" value={String(bars)} onChange={(v) => setBars(Number(v) as BeatBarCount)} options={BEAT_BAR_OPTIONS.map((b) => ({ value: String(b), label: `${b} bar${b === 1 ? '' : 's'}` }))} />
            </div>
            <div className="field">
              <span className="label">Complexity</span>
              <Segmented size="sm" value={complexity} onChange={(v) => setComplexity(v as BeatComplexity)} options={BEAT_COMPLEXITIES.map((c) => ({ value: c.id, label: c.label }))} />
            </div>
            <label className="field"><span className="label">Key</span>
              <select className="select" value={rootNote} onChange={(e) => onRootNoteChange(Number(e.target.value))}>
                {M.NOTE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}
              </select>
            </label>
            <label className="field"><span className="label">Scale</span>
              <select className="select" value={scaleId} onChange={(e) => onScaleChange(e.target.value)}>
                {M.SCALE_IDS.map((id) => <option key={id} value={id}>{M.SCALES[id].label}</option>)}
              </select>
            </label>
            <label className="field"><span className="label">Mood</span>
              <select className="select" value={mood} onChange={(e) => onMoodChange(e.target.value)}>
                {M.MOODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
            <label className="field"><span className="label">BPM</span>
              <input className="input" type="number" min={40} max={220} value={bpm} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) setBpm(n); }} onBlur={() => setBpm((b) => clampBpm(b))} aria-label="Beat Factory tempo" />
            </label>
          </div>

          <div className="row gap-8 wrap bf-toggles">
            <Toggle checked={addBass} onChange={setAddBass} label="Bass line" hint="Bass lane notes locked to the style and key." />
            <Toggle checked={addChords} onChange={setAddChords} label="Chords" hint="Pad lane chord degrees from the progression." />
            <Toggle checked={addMelody} onChange={setAddMelody} label="Melody" hint="Lead lane motif in the chosen key and scale." />
            <Toggle checked={addFills} onChange={setAddFills} label="Fills and variation" hint="Adds variation, breakdown and fill bars to the loop." />
          </div>

          <div className="row gap-6 bf-seed-row">
            <label className="field grow"><span className="label">Seed</span>
              <input className="input input-sm mono" value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="4207" aria-label="Beat Factory seed" />
            </label>
            <button type="button" className="btn btn-sm btn-icon" onClick={randomSeed} title="Random seed" aria-label="Random beat seed"><Dice5 size={14} /></button>
          </div>

          <button type="button" className="btn btn-primary btn-block" onClick={generate} title="Generate real patterns and load them into the DAW">
            <Shuffle size={15} />Generate beat
          </button>
          <p className="field-hint">Same seed and settings always write the same beat. Generate loads patterns A–D, the arrangement, key, scale and BPM into the DAW; Undo in Patterns brings the previous song back.</p>
          <InfoNote tone="amber" icon={<Info size={15} />}>
            Beat Factory writes patterns with rules and chance. It is not an audio model and it does not generate vocals. All drums play from the built-in synth voices or from samples you put in your Sample Pool.
          </InfoNote>
        </section>

        {showKit ? (
          <section className="studio-panel bf-kit">
            <div className="studio-panel-title">
              <span className="row gap-6"><Volume2 size={15} className="accent" />Drum kit &amp; sample options</span>
              <Badge tone={kitInUse.length ? 'green' : 'neutral'}>{kitInUse.length ? `${kitInUse.length} SLOT${kitInUse.length === 1 ? '' : 'S'} ON SAMPLES` : 'SYNTH KIT'}</Badge>
            </div>
            <p className="field-hint">
              Choose <strong>Synth</strong> (built-in voice) or a sample from your Sample Pool for each drum slot. The kit is used in live playback, Beat Factory, Patterns, Song Maker songs and offline renders. Settings are saved in this browser{showTrim ? '; at Expert level you can also trim the start and length of each sample slice' : '; Start and Length trims are available at Expert level'}.
            </p>
            <div className="row gap-6 wrap bf-kit-meta">
              <button type="button" className="btn btn-sm" onClick={onOpenPool}><Database size={13} />Open Sample Pool</button>
              {poolSamples.length === 0 && !poolLoading && <span className="field-hint">The pool is empty. Upload or add samples first.</span>}
              {poolLoading && <span className="row gap-6"><Spinner size={13} /><span className="mono-small">Loading pool…</span></span>}
            </div>
            {kitInUse.length > 0 && (
              <div className="bf-kit-badges">
                {kitInUse.map((m) => {
                  const a = poolSamples.find((p) => p.id === kit[m.slot].assetId);
                  return <Badge key={m.slot} tone="purple">{m.label}: {a ? a.name : 'missing sample'}</Badge>;
                })}
              </div>
            )}
            <div className="bf-kit-list">
              {KIT_SLOT_META.map((slot) => {
                const cfg = kit[slot.slot];
                const missing = Boolean(cfg.assetId) && !poolSamples.some((p) => p.id === cfg.assetId);
                const err = kitErrors[slot.slot];
                return (
                  <div key={slot.slot} className={cx('bf-kit-row', cfg.assetId && 'has-sample')}>
                    <div className="bf-kit-row-head">
                      <div className="grow">
                        <div className="bf-kit-slot">{slot.label}</div>
                        <div className="mono-small dim">{slot.hint}</div>
                      </div>
                      <button type="button" className="btn btn-sm btn-soft" onClick={() => onAuditionSlot(slot.slot)} title={`Audition the ${slot.label} slot`}><Play size={12} fill="currentColor" />Audition</button>
                    </div>
                    <label className="field">
                      <span className="label">Source</span>
                      <select
                        className="select input-sm"
                        value={cfg.assetId || ''}
                        onChange={(e) => onKitChange(slot.slot, { assetId: e.target.value || null })}
                        aria-label={`${slot.label} sample source`}
                      >
                        <option value="">Synth — built-in {slot.label} voice</option>
                        {missing && <option value={cfg.assetId || ''}>Missing sample — choose another</option>}
                        {poolSamples.map((a) => (
                          <option key={a.id} value={a.id}>{a.name} · {poolCategoryOf(a)}</option>
                        ))}
                      </select>
                    </label>
                    {missing && <div className="field-hint bf-warn">The selected sample is no longer in the pool, so the built-in synth voice plays instead. Choose another sample or Synth.</div>}
                    {err && <div className="inline-error"><Info size={13} /><span>{err}</span></div>}
                    {cfg.assetId && (
                      <div className="bf-kit-params">
                        <RangeField label="Tune" value={cfg.tune} min={-12} max={12} step={1} suffix=" st" onChange={(v) => onKitChange(slot.slot, { tune: Math.round(v) })} />
                        <RangeField label="Level" value={Math.round(cfg.gain * 100)} min={0} max={150} step={5} suffix="%" onChange={(v) => onKitChange(slot.slot, { gain: v / 100 })} />
                        {showTrim && (
                          <>
                            <RangeField label="Start" value={Math.round(cfg.startPct * 100)} min={0} max={90} step={1} suffix="%" onChange={(v) => onKitChange(slot.slot, { startPct: v / 100 })} />
                            <label className="field">
                              <span className="label">Length</span>
                              <select
                                className="select input-sm"
                                value={cfg.lengthSec == null ? 'full' : String(cfg.lengthSec)}
                                onChange={(e) => onKitChange(slot.slot, { lengthSec: e.target.value === 'full' ? null : Number(e.target.value) })}
                                aria-label={`${slot.label} sample length`}
                              >
                                {LENGTH_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                              </select>
                            </label>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {!showTrim && (
              <p className="field-hint bf-level-hint">Advanced level: assign samples, Tune and Level. Switch to <button type="button" className="bf-link-btn" onClick={() => onSetLevel('expert')}>Expert</button> to unlock per-slot sample Start and Length trims.</p>
            )}
          </section>
        ) : (
          <InfoNote tone="neutral" icon={<Info size={15} />}>
            Drum kit &amp; sample options are hidden at Easy level. Switch to <button type="button" className="bf-link-btn" onClick={() => onSetLevel('advanced')}>Advanced</button> to assign Sample Pool sounds to drum slots, or <button type="button" className="bf-link-btn" onClick={() => onSetLevel('expert')}>Expert</button> for Start and Length trims. You can still upload samples in the Sample Pool workspace.
          </InfoNote>
        )}
      </div>

      <div className="col gap-14 ms-main">
        <div className="card ms-transport bf-transport">
          <button type="button" className={cx('btn ms-play-btn', playing ? 'btn-danger' : 'btn-primary')} onClick={onPlayToggle} aria-label={playing ? 'Stop playback' : 'Play current beat loop'}>
            {playing ? <Square size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}{playing ? 'Stop' : 'Play loop'}
          </button>
          <div className="grow mono-small">
            {lastBeat
              ? <><strong className="accent">{lastBeat.styleLabel}</strong> · {lastBeat.bars} bar{lastBeat.bars === 1 ? '' : 's'} · {lastBeat.bpm} BPM · {lastBeat.sections.length} section{lastBeat.sections.length === 1 ? '' : 's'}</>
              : 'Generate a beat to load it into the DAW.'}
          </div>
          <button type="button" className="btn btn-sm" onClick={onOpenPatterns} title="Open the generated beat in the Patterns workspace"><ListMusic size={13} />Open in Patterns</button>
        </div>

        {!lastBeat ? (
          <section className="studio-panel bf-empty">
            <Drum size={22} className="accent" />
            <h3>Build a beat in one click</h3>
            <p className="field-hint">Choose a style, loop length and complexity on the left, then press Generate beat. The beat loads into the DAW patterns and arrangement immediately: press Play loop to hear it, render it to the library, or open Patterns to edit every step.</p>
            <div className="sm-empty-steps">
              <div><strong>1 · Style</strong><span>Ten drum styles from Trap and Drill to House, Drum &amp; Bass and Cinematic.</span></div>
              <div><strong>2 · Sound</strong><span>Use the built-in synth kit, or load sample hits from your Sample Pool into each slot.</span></div>
              <div><strong>3 · Output</strong><span>Play the loop, render WAV / MP3 / FLAC / OGG to the library, or edit in Patterns.</span></div>
            </div>
          </section>
        ) : (
          <>
            <section className="studio-panel">
              <div className="studio-panel-title">
                <span className="row gap-6"><ListMusic size={15} className="accent" />Generated beat</span>
                <button type="button" className="btn btn-sm btn-ghost" onClick={generate} title="Generate again with the same settings"><RefreshCw size={13} />Regenerate</button>
              </div>
              <div className="sm-meta-chips">
                <Badge tone="green">{lastBeat.styleLabel}</Badge>
                <Badge>{lastBeat.bars} bars</Badge>
                <Badge>{lastBeat.bpm} BPM</Badge>
                <Badge>{M.NOTE_NAMES[rootNote]} {M.SCALES[scaleId]?.label || scaleId}</Badge>
                <Badge>{BEAT_COMPLEXITIES.find((c) => c.id === lastBeat.complexity)?.label || lastBeat.complexity}</Badge>
                <Badge>seed {lastBeat.seed}</Badge>
              </div>
              <div className="bf-sections">
                {lastBeat.sections.map((sec, i) => (
                  <div key={`${sec.pattern}-${i}`} className="bf-section-row">
                    <span className="bf-section-index">{i + 1}</span>
                    <span className="grow">{sec.name}</span>
                    <Badge tone={sec.pattern === 'B' || sec.pattern === 'D' ? 'amber' : sec.pattern === 'C' ? 'purple' : 'green'}>pattern {sec.pattern}</Badge>
                    <span className="mono-small">{sec.bars} bar{sec.bars === 1 ? '' : 's'} · {fmtTime((sec.bars * 16 * 60) / clampBpm(lastBeat.bpm) / 4)}</span>
                  </div>
                ))}
              </div>
              <div className="bf-pattern-chips">
                {M.ARRANGE_SECTIONS.map((s) => (
                  <span key={s} className={cx('bf-pattern-chip', !M.patternIsEmpty(lastBeat.patterns[s]) && 'on')}>Pattern {s}</span>
                ))}
                <span className="mono-small dim">A main groove · B variation + fill · C breakdown · D intro / pickup</span>
              </div>
              <p className="field-hint">The loop length in Patterns is {fmtTime((lastBeat.bars * 16 * 60) / clampBpm(lastBeat.bpm) / 4)} ({lastBeat.bars} bars at {lastBeat.bpm} BPM). Undo in Patterns restores the previous song.</p>
            </section>

            <section className="studio-panel">
              <div className="studio-panel-title">
                <span className="row gap-6"><Save size={15} className="accent" />Render loop to library</span>
                <Badge>LOCAL</Badge>
              </div>
              <label className="field">
                <span className="label">Library format</span>
                <select className="select input-sm" value={exportFormat} onChange={(e) => onExportFormatChange(e.target.value as typeof exportFormat)} aria-label="Beat Factory export format">
                  <option value="wav">WAV — browser render (16-bit, 44.1 kHz)</option>
                  <option value="mp3">MP3 — FFmpeg master, −14 LUFS</option>
                  <option value="flac">FLAC — FFmpeg master, −14 LUFS</option>
                  <option value="ogg">OGG — FFmpeg master, −14 LUFS</option>
                </select>
              </label>
              <div className="ms-export-btns">
                <button type="button" className="btn btn-primary btn-block" disabled={Boolean(renderBusy) || !canWrite} onClick={() => onRender()} title={!canWrite ? 'Viewer accounts cannot add assets to the library.' : `Render the beat loop to ${exportFormat.toUpperCase()} and save it to the library`}>
                  {renderBusy ? <Spinner size={15} /> : <Library size={15} />}{renderBusy ? 'Rendering…' : `Render loop to library (${exportFormat.toUpperCase()})`}
                </button>
              </div>
              {renderBusy && <div className="inline-success"><Spinner size={14} /><span>{renderBusy}</span></div>}
              {exportError && <div className="inline-error"><Info size={14} /><span>{exportError}</span></div>}
              <p className="field-hint">
                Rendering uses the loaded DAW arrangement ({fmtTime((lastBeat.bars * 16 * 60) / clampBpm(lastBeat.bpm) / 4)}), the active drum kit{kitInUse.length ? ` (${kitInUse.length} sample slot${kitInUse.length === 1 ? '' : 's'})` : ''}, mixer, track FX, master rack, swing and humanize. WAV is rendered in this browser; MP3, FLAC and OGG are mastered with FFmpeg on this computer.
              </p>
              <div className="row gap-6 wrap">
                <button type="button" className="btn btn-sm btn-ghost" onClick={onOpenPatterns}><Download size={13} />More export tools in Patterns</button>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
