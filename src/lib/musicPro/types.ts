// MODUS Music Studio Pro — shared project model.
// Every DAW workspace, the mixer, the mastering page and the renderer use this one model.

export type MPNote = { id: string; pitch: number; start: number; length: number; velocity: number; channel?: number };

export type MPEngineId = 'analog' | 'fm' | 'wavetable' | 'additive' | 'physical' | 'granular' | 'sampler' | 'drum';

export type MPInstrument = {
  engine: MPEngineId;
  presetId: string;
  name: string;
  params: Record<string, number | string | boolean>;
  /** Library audio asset used by the sampler engine. */
  sampleAssetId?: string | null;
};

export type MPParamValue = number | string | boolean;
export type MPEffectInstance = {
  id: string;
  pluginId: string;
  name: string;
  enabled: boolean;
  params: Record<string, MPParamValue>;
};

export type MPTrackKind = 'midi' | 'audio' | 'drum' | 'bus';

export type MPTrack = {
  id: string;
  name: string;
  kind: MPTrackKind;
  color: string;
  instrument?: MPInstrument | null;
  volumeDb: number;
  pan: number;
  mute: boolean;
  solo: boolean;
  arm: boolean;
  monitor: boolean;
  input: string;
  output: string;
  group?: string;
  parentId?: string | null;
  height?: number;
  sends: { reverb: number; delay: number };
  inserts: MPEffectInstance[];
};

export type MPTake = { id: string; name: string; assetId?: string | null; offsetSec?: number; recordedAt: string };

export type MPClip = {
  id: string;
  trackId: string;
  name: string;
  kind: 'midi' | 'audio';
  startBeat: number;
  lengthBeats: number;
  /** MIDI notes. start and length are beats relative to the clip start. */
  notes?: MPNote[];
  patternId?: string | null;
  patternName?: string;
  /** Set for clips in the session / clip-launch grid. Null or undefined for arrangement clips. */
  sessionSlot?: number | null;
  assetId?: string | null;
  fileName?: string;
  audioOffsetSec?: number;
  audioGainDb?: number;
  loop?: boolean;
  warp?: boolean;
  gainDb?: number;
  fadeInBeats?: number;
  fadeOutBeats?: number;
  locked?: boolean;
  muted?: boolean;
  takes?: MPTake[];
  activeTakeId?: string | null;
  color?: string;
};

export type MPAutomationParam = 'volumeDb' | 'pan' | 'filter' | 'sendReverb' | 'sendDelay';
export type MPAutomation = {
  id: string;
  name: string;
  trackId: string | 'master';
  param: MPAutomationParam;
  points: { beat: number; value: number }[];
  enabled: boolean;
};

export type MPMarker = { id: string; name: string; beat: number; color?: string };
export type MPSection = { id: string; name: string; startBeat: number; lengthBeats: number; kind?: string };
export type MPScene = { id: string; name: string };

export type MPEffectChainPreset = { id: string; name: string; effects: MPEffectInstance[]; savedAt: string; scope: 'track' | 'master' };

export type MPMasterState = {
  volumeDb: number;
  effects: MPEffectInstance[];
  returnReverb: number;
  returnDelay: number;
};

export type MPProject = {
  schema: 'modus.musicpro/1';
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  bpm: number;
  timeSignatureNumerator: number;
  timeSignatureDenominator: number;
  keyRoot: number;
  scaleId: string;
  swing: number;
  snap: number;
  humanize: number;
  loopStart: number;
  loopEnd: number;
  loopEnabled: boolean;
  punchIn: number | null;
  punchOut: number | null;
  metronome: boolean;
  countIn: boolean;
  master: MPMasterState;
  tracks: MPTrack[];
  clips: MPClip[];
  automation: MPAutomation[];
  markers: MPMarker[];
  sections: MPSection[];
  scenes: MPScene[];
  lyrics: string;
  chordTrack: { beat: number; chord: string }[];
  scratchpad: MPClip[];
  notes: string;
};

export const MP_COLORS = ['#ff3b49', '#ff8a3d', '#ffc53d', '#4cd27a', '#35c9d6', '#4c8dff', '#b06bff', '#ff5fb2', '#a8b0bf'];

export function mpUid(prefix = 'mp'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const MP_SCALES: Record<string, { label: string; steps: number[] }> = {
  major: { label: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
  minor: { label: 'Natural minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  dorian: { label: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  phrygian: { label: 'Phrygian', steps: [0, 1, 3, 5, 7, 8, 10] },
  lydian: { label: 'Lydian', steps: [0, 2, 4, 6, 7, 9, 11] },
  mixolydian: { label: 'Mixolydian', steps: [0, 2, 4, 5, 7, 9, 10] },
  harmonicMinor: { label: 'Harmonic minor', steps: [0, 2, 3, 5, 7, 8, 11] },
  pentatonicMinor: { label: 'Pentatonic minor', steps: [0, 3, 5, 7, 10] },
  pentatonicMajor: { label: 'Pentatonic major', steps: [0, 2, 4, 7, 9] },
  blues: { label: 'Blues', steps: [0, 3, 5, 6, 7, 10] },
  chromatic: { label: 'Chromatic', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
};

export const MP_SNAP_OPTIONS = [
  { value: 0, label: 'Off' },
  { value: 0.125, label: '1/32' },
  { value: 0.25, label: '1/16' },
  { value: 0.5, label: '1/8' },
  { value: 1, label: '1/4' },
  { value: 2, label: '1/2' },
  { value: 4, label: 'Bar' },
];

export const MP_TIME_SIGNATURES: [number, number][] = [[4, 4], [3, 4], [5, 4], [6, 8], [7, 8], [2, 4]];

export function snapBeat(beat: number, snap: number): number {
  if (!snap || snap <= 0) return Math.round(beat * 1000) / 1000;
  return Math.round(beat / snap) * snap;
}

export function clampParam(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

export function dbToGain(db: number): number {
  return Math.pow(10, clampParam(db, -80, 24) / 20);
}

export function gainToDb(g: number): number {
  return g <= 0.00001 ? -80 : 20 * Math.log10(g);
}

export function emptyEffect(id: string, name: string, pluginId: string, params: Record<string, MPParamValue> = {}): MPEffectInstance {
  return { id: id || mpUid('fx'), pluginId, name, enabled: true, params };
}

export function makeTrack(partial: Partial<MPTrack> & Pick<MPTrack, 'name' | 'kind'>): MPTrack {
  const i = Math.floor(Math.random() * MP_COLORS.length);
  return {
    id: mpUid('trk'),
    color: MP_COLORS[i],
    instrument: partial.kind === 'midi' || partial.kind === 'drum'
      ? { engine: partial.kind === 'drum' ? 'drum' : 'analog', presetId: partial.kind === 'drum' ? 'drum.machine' : 'analog.saw_lead', name: partial.kind === 'drum' ? 'MODUS Drum Machine' : 'Analog Saw Lead', params: {} }
      : null,
    volumeDb: -6,
    pan: 0,
    mute: false,
    solo: false,
    arm: false,
    monitor: false,
    input: 'In 1',
    output: 'master',
    parentId: null,
    sends: { reverb: 0, delay: 0 },
    inserts: [],
    ...partial,
  };
}

function note(pitch: number, start: number, length: number, velocity = 0.85): MPNote {
  return { id: mpUid('n'), pitch, start, length, velocity };
}

/** Starter 4-bar project: drums, bass, lead, keys and an empty audio track. Plays immediately. */
export function createStarterProject(name = 'Untitled Production'): MPProject {
  const now = new Date().toISOString();
  const drums = makeTrack({ name: 'Drums', kind: 'drum', color: MP_COLORS[0], volumeDb: -5, instrument: { engine: 'drum', presetId: 'drum.machine', name: 'MODUS Drum Machine', params: {} } });
  const bass = makeTrack({ name: 'Bass', kind: 'midi', color: MP_COLORS[1], volumeDb: -7, instrument: { engine: 'analog', presetId: 'analog.sub808', name: 'Sub 808 Bass', params: {} } });
  const lead = makeTrack({ name: 'Lead', kind: 'midi', color: MP_COLORS[4], volumeDb: -10, pan: 0.08, instrument: { engine: 'analog', presetId: 'analog.saw_lead', name: 'Analog Saw Lead', params: {} } });
  const keys = makeTrack({ name: 'Keys', kind: 'midi', color: MP_COLORS[6], volumeDb: -12, pan: -0.1, instrument: { engine: 'fm', presetId: 'fm.electric_piano', name: 'FM Electric Piano', params: {} }, sends: { reverb: 0.24, delay: 0 } });
  const audio = makeTrack({ name: 'Audio 1', kind: 'audio', color: MP_COLORS[3], volumeDb: -6, instrument: null });

  const drumNotes: MPNote[] = [];
  for (let bar = 0; bar < 4; bar++) {
    const b = bar * 4;
    for (let beat = 0; beat < 4; beat++) drumNotes.push(note(36, b + beat, 0.25, beat === 0 ? 1 : 0.86));
    drumNotes.push(note(38, b + 1, 0.25, 0.9), note(38, b + 3, 0.25, 0.9));
    for (let i = 0; i < 8; i++) drumNotes.push(note(i % 2 === 0 ? 42 : 46, b + i * 0.5, 0.18, i % 2 === 0 ? 0.62 : 0.44));
    if (bar === 3) drumNotes.push(note(38, b + 3.5, 0.2, 0.72), note(38, b + 3.75, 0.2, 0.8));
  }
  const root = 33; // A1
  const bassNotes: MPNote[] = [];
  for (let bar = 0; bar < 4; bar++) {
    const base = bar * 4;
    const r = root + (bar === 1 ? 3 : bar === 3 ? 5 : 0);
    bassNotes.push(note(r, base, 0.9, 0.9), note(r, base + 1.5, 0.45, 0.78), note(r + 12, base + 2, 0.7, 0.82), note(r, base + 3, 0.55, 0.85));
  }
  const keyChords = [[57, 60, 64], [57, 60, 65], [55, 59, 62], [56, 60, 63]];
  const keysNotes: MPNote[] = [];
  keyChords.forEach((ch, bar) => {
    if (bar === 0) return;
    for (const p of ch) keysNotes.push(note(p, bar * 4, 3.4, 0.55));
  });
  const leadMotif: [number, number, number][] = [
    [69, 0, 0.75], [72, 1, 0.5], [76, 1.75, 0.75], [74, 2.75, 0.5], [72, 3.25, 0.6],
    [69, 4, 0.75], [71, 5, 0.5], [72, 5.75, 1.25], [76, 7.25, 0.5],
    [74, 8, 0.75], [71, 9, 0.75], [67, 10, 0.75], [69, 10.75, 1.1],
    [72, 12, 0.75], [76, 13, 0.5], [74, 13.75, 0.5], [72, 14.5, 1.2],
  ];
  const leadNotes = leadMotif.map(([p, s, l]) => note(p, s, l, 0.78));

  return {
    schema: 'modus.musicpro/1',
    id: mpUid('prj'),
    name,
    createdAt: now,
    updatedAt: now,
    bpm: 100,
    timeSignatureNumerator: 4,
    timeSignatureDenominator: 4,
    keyRoot: 9,
    scaleId: 'minor',
    swing: 0,
    snap: 0.25,
    humanize: 0,
    loopStart: 0,
    loopEnd: 16,
    loopEnabled: true,
    punchIn: null,
    punchOut: null,
    metronome: false,
    countIn: false,
    master: { volumeDb: 0, effects: [], returnReverb: 0.22, returnDelay: 0.18 },
    tracks: [drums, bass, lead, keys, audio],
    clips: [
      { id: mpUid('clp'), trackId: drums.id, name: 'Drum Pattern 1', kind: 'midi', startBeat: 0, lengthBeats: 16, notes: drumNotes, patternId: 'pat_drums_a', patternName: 'Pattern 1' },
      { id: mpUid('clp'), trackId: bass.id, name: 'Bass Line', kind: 'midi', startBeat: 0, lengthBeats: 16, notes: bassNotes, patternId: 'pat_bass_a', patternName: 'Pattern 1' },
      { id: mpUid('clp'), trackId: lead.id, name: 'Lead Melody', kind: 'midi', startBeat: 0, lengthBeats: 16, notes: leadNotes, patternId: 'pat_lead_a', patternName: 'Pattern 1' },
      { id: mpUid('clp'), trackId: keys.id, name: 'Chord Pad', kind: 'midi', startBeat: 0, lengthBeats: 16, notes: keysNotes, patternId: 'pat_keys_a', patternName: 'Pattern 1' },
      { id: mpUid('clp'), trackId: drums.id, name: 'Drum Pattern 1', kind: 'midi', startBeat: 0, lengthBeats: 4, notes: drumNotes.filter((n) => n.start < 4).map((n) => ({ ...n, id: mpUid('n'), start: n.start })), patternId: 'pat_drums_a', patternName: 'Pattern 1', sessionSlot: 0 },
      { id: mpUid('clp'), trackId: bass.id, name: 'Bass Line', kind: 'midi', startBeat: 0, lengthBeats: 4, notes: bassNotes.filter((n) => n.start < 4).map((n) => ({ ...n, id: mpUid('n') })), patternId: 'pat_bass_a', patternName: 'Pattern 1', sessionSlot: 0 },
      { id: mpUid('clp'), trackId: lead.id, name: 'Lead Melody', kind: 'midi', startBeat: 0, lengthBeats: 4, notes: leadNotes.filter((n) => n.start < 4).map((n) => ({ ...n, id: mpUid('n') })), patternId: 'pat_lead_a', patternName: 'Pattern 1', sessionSlot: 0 },
      { id: mpUid('clp'), trackId: keys.id, name: 'Chord Pad', kind: 'midi', startBeat: 0, lengthBeats: 4, notes: keysNotes.filter((n) => n.start < 4).map((n) => ({ ...n, id: mpUid('n') })), patternId: 'pat_keys_a', patternName: 'Pattern 1', sessionSlot: 0 },
    ],
    automation: [],
    markers: [{ id: mpUid('mrk'), name: 'Intro', beat: 0 }, { id: mpUid('mrk'), name: 'Main', beat: 4 }],
    sections: [{ id: mpUid('sec'), name: 'Main', startBeat: 0, lengthBeats: 16, kind: 'verse' }],
    scenes: [{ id: 'scene_1', name: 'Scene 1' }, { id: 'scene_2', name: 'Scene 2' }],
    lyrics: '',
    chordTrack: [{ beat: 0, chord: 'Am' }, { beat: 8, chord: 'F' }],
    scratchpad: [],
    notes: '',
  };
}

/** Merge loaded project data with defaults, so older or partial files still open safely. */
export function normalizeProject(raw: any): MPProject {
  const base = createStarterProject(raw?.name ? String(raw.name) : 'Untitled Production');
  if (!raw || typeof raw !== 'object') return base;
  const num = (v: any, d: number, a: number, b: number) => (Number.isFinite(Number(v)) ? clampParam(Number(v), a, b) : d);
  const tracks: MPTrack[] = Array.isArray(raw.tracks) ? raw.tracks.filter((t: any) => t && t.id && t.name).map((t: any) => makeTrack({
    ...t,
    kind: ['midi', 'audio', 'drum', 'bus'].includes(t.kind) ? t.kind : 'midi',
    volumeDb: num(t.volumeDb, -6, -80, 12),
    pan: num(t.pan, 0, -1, 1),
    sends: { reverb: num(t.sends?.reverb, 0, 0, 1), delay: num(t.sends?.delay, 0, 0, 1) },
    inserts: Array.isArray(t.inserts) ? t.inserts : [],
    input: String(t.input || 'In 1'),
    output: String(t.output || 'master'),
    mute: Boolean(t.mute), solo: Boolean(t.solo), arm: Boolean(t.arm), monitor: Boolean(t.monitor),
    instrument: t.instrument && typeof t.instrument === 'object' ? t.instrument : null,
  })) : base.tracks;
  if (!tracks.length) tracks.push(...base.tracks);
  const trackIds = new Set(tracks.map((t) => t.id));
  const clips: MPClip[] = (Array.isArray(raw.clips) ? raw.clips : base.clips)
    .filter((c: any) => c && c.id && trackIds.has(c.trackId))
    .map((c: any) => ({
      ...c,
      kind: c.kind === 'audio' ? 'audio' : 'midi',
      startBeat: num(c.startBeat, 0, 0, 100000),
      lengthBeats: num(c.lengthBeats, 4, 0.25, 100000),
      notes: Array.isArray(c.notes) ? c.notes.filter((n: any) => n && Number.isFinite(Number(n.pitch))).map((n: any) => ({
        id: String(n.id || mpUid('n')), pitch: num(n.pitch, 60, 0, 127), start: num(n.start, 0, 0, 100000), length: num(n.length, 0.25, 0.01, 100000), velocity: num(n.velocity, 0.8, 0.01, 1), channel: Number(n.channel) || 0,
      })) : [],
      muted: Boolean(c.muted), locked: Boolean(c.locked), loop: Boolean(c.loop), warp: Boolean(c.warp),
      sessionSlot: c.sessionSlot === null || c.sessionSlot === undefined ? null : Number(c.sessionSlot),
    }));
  return {
    ...base,
    ...raw,
    schema: 'modus.musicpro/1',
    id: String(raw.id || base.id),
    name: String(raw.name || base.name),
    bpm: num(raw.bpm, 100, 30, 300),
    timeSignatureNumerator: num(raw.timeSignatureNumerator, 4, 1, 16),
    timeSignatureDenominator: [2, 4, 8, 16].includes(Number(raw.timeSignatureDenominator)) ? Number(raw.timeSignatureDenominator) : 4,
    keyRoot: num(raw.keyRoot, 9, 0, 11),
    scaleId: MP_SCALES[raw.scaleId] ? raw.scaleId : 'minor',
    swing: num(raw.swing, 0, 0, 0.75),
    snap: num(raw.snap, 0.25, 0, 4),
    humanize: num(raw.humanize, 0, 0, 1),
    loopStart: num(raw.loopStart, 0, 0, 100000),
    loopEnd: num(raw.loopEnd, 16, 1, 100000),
    loopEnabled: raw.loopEnabled !== false,
    punchIn: raw.punchIn === null || raw.punchIn === undefined ? null : num(raw.punchIn, 0, 0, 100000),
    punchOut: raw.punchOut === null || raw.punchOut === undefined ? null : num(raw.punchOut, 0, 0, 100000),
    metronome: Boolean(raw.metronome),
    countIn: Boolean(raw.countIn),
    master: {
      volumeDb: num(raw.master?.volumeDb, 0, -80, 12),
      effects: Array.isArray(raw.master?.effects) ? raw.master.effects : [],
      returnReverb: num(raw.master?.returnReverb, 0.22, 0, 1),
      returnDelay: num(raw.master?.returnDelay, 0.18, 0, 1),
    },
    tracks,
    clips,
    automation: Array.isArray(raw.automation) ? raw.automation.filter((a: any) => a && a.id && Array.isArray(a.points)) : [],
    markers: Array.isArray(raw.markers) ? raw.markers : [],
    sections: Array.isArray(raw.sections) ? raw.sections : [],
    scenes: Array.isArray(raw.scenes) && raw.scenes.length ? raw.scenes : base.scenes,
    lyrics: String(raw.lyrics || ''),
    chordTrack: Array.isArray(raw.chordTrack) ? raw.chordTrack : [],
    scratchpad: Array.isArray(raw.scratchpad) ? raw.scratchpad : [],
    notes: String(raw.notes || ''),
  };
}

export function clipEndBeat(c: MPClip): number {
  return c.startBeat + c.lengthBeats;
}

export function projectEndBeat(p: MPProject): number {
  let end = 0;
  for (const c of p.clips) if (c.sessionSlot === null || c.sessionSlot === undefined) end = Math.max(end, clipEndBeat(c));
  for (const a of p.automation) for (const pt of a.points) end = Math.max(end, pt.beat);
  for (const m of p.markers) end = Math.max(end, m.beat);
  return Math.max(4, Math.ceil(end));
}

export function resolveClipAssetId(c: MPClip): string | null {
  if (c.kind !== 'audio') return null;
  if (c.takes?.length) {
    const active = c.takes.find((t) => t.id === c.activeTakeId) || c.takes[0];
    if (active?.assetId) return active.assetId;
  }
  return c.assetId || null;
}

export function activeTakeOffset(c: MPClip): number {
  if (c.takes?.length) {
    const active = c.takes.find((t) => t.id === c.activeTakeId) || c.takes[0];
    if (active) return active.offsetSec || 0;
  }
  return c.audioOffsetSec || 0;
}

export function automationValueAt(a: MPAutomation, beat: number, fallback: number): number {
  if (!a.enabled || !a.points.length) return fallback;
  const pts = [...a.points].sort((x, y) => x.beat - y.beat);
  if (beat <= pts[0].beat) return pts[0].value;
  if (beat >= pts[pts.length - 1].beat) return pts[pts.length - 1].value;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i], p1 = pts[i + 1];
    if (beat >= p0.beat && beat <= p1.beat) {
      const t = (beat - p0.beat) / Math.max(0.0001, p1.beat - p0.beat);
      return p0.value + (p1.value - p0.value) * t;
    }
  }
  return fallback;
}

export function beatsToSeconds(beats: number, bpm: number): number {
  return beats * 60 / Math.max(30, bpm || 100);
}

export function secondsToBeats(seconds: number, bpm: number): number {
  return seconds * Math.max(30, bpm || 100) / 60;
}

export function beatsPerBar(p: Pick<MPProject, 'timeSignatureNumerator' | 'timeSignatureDenominator'>): number {
  return p.timeSignatureNumerator * (4 / p.timeSignatureDenominator);
}
