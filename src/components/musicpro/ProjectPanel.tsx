// MODUS Music Studio Pro — project management panel.
// Project info, snapshots, .mpjson export/import, templates, missing media and export history.
// Everything here is local to the browser or the MODUS library. There is no cloud sync.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import type { MusicProApi } from './shared';
import type { MPProject, MPTrack, MPClip, MPNote, MPEngineId } from '../../lib/musicPro/types';
import {
  MP_COLORS, MP_SCALES, MP_SNAP_OPTIONS, MP_TIME_SIGNATURES, NOTE_NAMES,
  createStarterProject, makeTrack, normalizeProject, mpUid, projectEndBeat, beatsPerBar, beatsToSeconds,
  resolveClipAssetId,
} from '../../lib/musicPro/types';
import '../../styles/musicpro-projects.css';

const SNAP_KEY = 'modus.music.pro.snapshots.v1';
const HISTORY_KEY = 'modus.music.pro.mastering.history.v1';

type SnapRecord = { id: string; name: string; at: string; project: MPProject };
type HistoryRow = { key: string; name: string; at: string; lufs: string; truePeak: string };
type PendingImport = { fileName: string; project: MPProject; tracks: number; clips: number };
type MissingRow = { clip: MPClip; assetId: string | null; trackName: string };
type TemplateDef = { id: string; name: string; desc: string; build: () => MPProject };

// ---------- Local storage helpers ----------

function readSnapshots(): SnapRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(SNAP_KEY) || '[]');
    const arr: any[] = Array.isArray(raw) ? raw : [];
    const out: SnapRecord[] = [];
    arr.forEach((entry: any, index: number) => {
      if (!entry || typeof entry !== 'object') return;
      const proj = entry.project && typeof entry.project === 'object'
        ? entry.project
        : (Array.isArray(entry.tracks) ? entry : null);
      if (!proj) return;
      out.push({
        id: String(entry.id || proj.id || `snap_${index}`),
        name: String(entry.name || proj.name || 'Snapshot'),
        at: String(entry.at || entry.savedAt || entry.createdAt || ''),
        project: proj as MPProject,
      });
    });
    return out;
  } catch {
    return [];
  }
}

function historyValue(value: any, unit: string): string {
  if (typeof value === 'number' && Number.isFinite(value)) return `${value.toFixed(1)} ${unit}`;
  if (typeof value === 'string' && value.trim()) return value.trim();
  return '—';
}

function readHistory(): HistoryRow[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(HISTORY_KEY) || '[]');
    const arr: any[] = Array.isArray(raw) ? raw : (Array.isArray(raw?.history) ? raw.history : []);
    return arr.map((entry: any, index: number) => {
      const analysis = entry?.analysis && typeof entry.analysis === 'object' ? entry.analysis : {};
      return {
        key: String(entry?.id || index),
        name: String(entry?.name || entry?.title || entry?.fileName || 'Untitled export'),
        at: String(entry?.at || entry?.date || entry?.exportedAt || entry?.createdAt || ''),
        lufs: historyValue(entry?.lufs ?? entry?.integratedLufs ?? analysis?.lufs, 'LUFS'),
        truePeak: historyValue(entry?.truePeakDb ?? entry?.truePeak ?? analysis?.truePeakDb, 'dBTP'),
      };
    }).slice(0, 40);
  } catch {
    return [];
  }
}

function fmtWhen(iso: string): string {
  if (!iso) return 'Unknown time';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

function isAudioAsset(asset: any): boolean {
  if (!asset || typeof asset !== 'object') return false;
  const kind = String(asset.kind ?? asset.assetType ?? asset.mediaType ?? '').toLowerCase();
  const mime = String(asset.mime ?? asset.mimeType ?? asset.contentType ?? '').toLowerCase();
  const type = String(asset.type ?? '').toLowerCase();
  return kind.includes('audio') || mime.startsWith('audio/') || type.startsWith('audio/');
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function slugify(name: string): string {
  const slug = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return slug || 'modus-project';
}

// ---------- Small form controls ----------

function ConfirmButton(props: {
  label: string;
  confirmLabel?: string;
  onConfirm: () => void;
  className?: string;
  title?: string;
  confirmTitle?: string;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return undefined;
    const timer = window.setTimeout(() => setArmed(false), 5000);
    return () => window.clearTimeout(timer);
  }, [armed]);
  const cls = props.className || '';
  if (!armed) {
    return (
      <button type="button" className={`mppj-btn ${cls}`} title={props.title} onClick={() => setArmed(true)}>
        {props.label}
      </button>
    );
  }
  return (
    <span className="mppj-confirm-inline">
      <button
        type="button"
        className={`mppj-btn mppj-btn-danger ${cls}`}
        title={props.confirmTitle || 'Click again to confirm'}
        onClick={() => { setArmed(false); props.onConfirm(); }}
      >
        {props.confirmLabel || 'Confirm'}
      </button>
      <button type="button" className="mppj-btn mppj-btn-ghost mppj-btn-sm" onClick={() => setArmed(false)}>
        Cancel
      </button>
    </span>
  );
}

function TextField(props: {
  value: string;
  onCommit: (value: string) => void;
  placeholder?: string;
  ariaLabel: string;
  maxLength?: number;
}) {
  const { value, onCommit } = props;
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);
  return (
    <input
      type="text"
      value={draft}
      placeholder={props.placeholder}
      maxLength={props.maxLength}
      aria-label={props.ariaLabel}
      autoComplete="off"
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => onCommit(draft)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
        else if (e.key === 'Escape') { setDraft(value); e.currentTarget.blur(); }
      }}
    />
  );
}

function NumField(props: {
  value: number | null;
  min: number;
  max: number;
  step?: number;
  onCommit: (value: number | null) => void;
  ariaLabel: string;
  suffix?: string;
  allowEmpty?: boolean;
  placeholder?: string;
}) {
  const { value, allowEmpty } = props;
  const fallback = value === null || value === undefined ? '' : String(value);
  const [draft, setDraft] = useState(fallback);
  useEffect(() => { setDraft(fallback); }, [fallback]);
  const commit = () => {
    const txt = draft.trim();
    if (txt === '') {
      if (allowEmpty) { props.onCommit(null); return; }
      setDraft(fallback);
      return;
    }
    const n = Number(txt);
    if (!Number.isFinite(n)) { setDraft(fallback); return; }
    const clamped = Math.max(props.min, Math.min(props.max, n));
    props.onCommit(clamped);
    setDraft(String(clamped));
  };
  return (
    <span className="mppj-numwrap">
      <input
        type="number"
        value={draft}
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        placeholder={props.placeholder}
        aria-label={props.ariaLabel}
        inputMode="decimal"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
          else if (e.key === 'Escape') { setDraft(fallback); e.currentTarget.blur(); }
        }}
      />
      {props.suffix ? <em>{props.suffix}</em> : null}
    </span>
  );
}

function NotesField(props: { value: string; onCommit: (value: string) => void }) {
  const { value, onCommit } = props;
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);
  return (
    <textarea
      rows={2}
      value={draft}
      placeholder="Session notes, mix reminders, lyric ideas…"
      aria-label="Project notes"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => onCommit(draft)}
    />
  );
}

// ---------- Template builders (all use real project data) ----------

function nt(pitch: number, start: number, length: number, velocity = 0.82): MPNote {
  return { id: mpUid('n'), pitch, start, length, velocity };
}

function instTrack(
  name: string, kind: 'midi' | 'drum', presetId: string, presetName: string, engine: MPEngineId, extra: Partial<MPTrack> = {},
): MPTrack {
  return makeTrack({ ...extra, name, kind, instrument: { engine, presetId, name: presetName, params: {} } });
}

function audioTrack(name: string, extra: Partial<MPTrack> = {}): MPTrack {
  return makeTrack({ name, kind: 'audio', color: MP_COLORS[3], volumeDb: -6, ...extra });
}

function midiClip(track: MPTrack, name: string, lengthBeats: number, notes: MPNote[], extra: Partial<MPClip> = {}): MPClip {
  return { id: mpUid('clp'), trackId: track.id, name, kind: 'midi', startBeat: 0, lengthBeats, notes, sessionSlot: null, ...extra };
}

function assemble(
  name: string, bpm: number, tracks: MPTrack[], clips: MPClip[], extra: Partial<MPProject> = {},
): MPProject {
  const base = createStarterProject(name);
  const now = new Date().toISOString();
  const arrangementEnd = clips
    .filter((c) => c.sessionSlot === null || c.sessionSlot === undefined)
    .reduce((max, c) => Math.max(max, c.startBeat + c.lengthBeats), 0);
  const loopEnd = Math.max(16, Math.ceil(arrangementEnd / 4) * 4);
  return {
    ...base,
    id: mpUid('prj'),
    name,
    createdAt: now,
    updatedAt: now,
    bpm,
    keyRoot: 9,
    scaleId: 'minor',
    snap: 0.25,
    swing: 0,
    humanize: 0,
    loopStart: 0,
    loopEnd,
    loopEnabled: true,
    metronome: false,
    countIn: false,
    master: { volumeDb: 0, effects: [], returnReverb: 0.22, returnDelay: 0.18 },
    tracks,
    clips,
    automation: [],
    markers: [],
    sections: arrangementEnd > 0
      ? [{ id: mpUid('sec'), name: 'Main', startBeat: 0, lengthBeats: loopEnd, kind: 'verse' }]
      : [],
    scenes: [
      { id: 'scene_1', name: 'Scene 1' },
      { id: 'scene_2', name: 'Scene 2' },
      { id: 'scene_3', name: 'Scene 3' },
      { id: 'scene_4', name: 'Scene 4' },
    ],
    lyrics: '',
    chordTrack: [],
    scratchpad: [],
    notes: '',
    ...extra,
  };
}

function starterTemplate(): MPProject {
  return createStarterProject('Starter Beat');
}

function blankTemplate(): MPProject {
  const inst = instTrack('Instrument 1', 'midi', 'analog.saw_lead', 'Analog Saw Lead', 'analog', {
    color: MP_COLORS[4], volumeDb: -6,
  });
  const audio = audioTrack('Audio 1');
  return assemble('Blank Session', 120, [inst, audio], [], { keyRoot: 0, scaleId: 'major', loopEnd: 16 });
}

function electronicDropTemplate(): MPProject {
  const drums = instTrack('Four-on-Floor Drums', 'drum', 'drum.machine', 'MODUS Drum Machine', 'drum', {
    color: MP_COLORS[0], volumeDb: -5,
  });
  const bass = instTrack('Rolling Acid Bass', 'midi', 'analog.square_bass', 'Square Acid Bass', 'analog', {
    color: MP_COLORS[1], volumeDb: -8,
  });
  const arp = instTrack('Sync Arpeggio', 'midi', 'wt.lead_sync', 'Wavetable Sync Lead', 'wavetable', {
    color: MP_COLORS[4], volumeDb: -11, pan: 0.12, sends: { reverb: 0.16, delay: 0.22 },
  });
  const pad = instTrack('Supersaw Chords', 'midi', 'analog.supersaw_pad', 'Supersaw Pad', 'analog', {
    color: MP_COLORS[6], volumeDb: -13, pan: -0.1, sends: { reverb: 0.38, delay: 0.04 },
  });
  const audio = audioTrack('Audio 1');

  const drumsN: MPNote[] = [];
  for (let bar = 0; bar < 4; bar++) {
    const b = bar * 4;
    for (let i = 0; i < 4; i++) drumsN.push(nt(36, b + i, 0.25, i === 0 ? 1 : 0.9));
    drumsN.push(nt(39, b + 1, 0.25, 0.82), nt(39, b + 3, 0.25, 0.82));
    for (let i = 0; i < 8; i++) {
      if (i % 2 === 1) drumsN.push(nt(46, b + i * 0.5, 0.3, 0.55));
      else drumsN.push(nt(42, b + i * 0.5, 0.15, 0.36));
    }
  }
  drumsN.push(nt(49, 0, 1, 0.5));

  const bassN: MPNote[] = [];
  const bassRoots = [33, 29, 36, 31];
  const bassSeq: [number, number][] = [[0, 0], [0.5, 0], [1, 12], [1.5, 0], [2, 0], [2.5, 12], [3, 0], [3.5, 7]];
  bassRoots.forEach((root, bar) => {
    for (const [off, semi] of bassSeq) {
      bassN.push(nt(root + semi, bar * 4 + off, 0.4, off % 1 === 0 ? 0.88 : 0.7));
    }
  });

  const arpN: MPNote[] = [];
  const arpChords = [[69, 72, 76, 81], [65, 69, 72, 77], [60, 64, 67, 72], [67, 71, 74, 79]];
  const arpPattern = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 1, 2, 3];
  arpChords.forEach((chord, bar) => {
    arpPattern.forEach((idx, step) => {
      arpN.push(nt(chord[idx] ?? 69, bar * 4 + step * 0.25, 0.22, step % 4 === 0 ? 0.84 : 0.68));
    });
  });

  const padN: MPNote[] = [];
  const padChords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
  padChords.forEach((chord, bar) => {
    for (const p of chord) padN.push(nt(p, bar * 4, 3.85, 0.52));
  });

  const clips = [
    midiClip(drums, 'Drop Beat', 16, drumsN),
    midiClip(bass, 'Acid Bass', 16, bassN),
    midiClip(arp, 'Sync Arp', 16, arpN),
    midiClip(pad, 'Supersaw Chords', 16, padN),
  ];
  return assemble('Electronic Drop', 128, [drums, bass, arp, pad, audio], clips, {
    swing: 0.06,
    master: { volumeDb: -1, effects: [], returnReverb: 0.25, returnDelay: 0.2 },
    markers: [{ id: mpUid('mrk'), name: 'Drop', beat: 0 }],
  });
}

function hipHopTemplate(): MPProject {
  const drums = instTrack('Boom Bap Drums', 'drum', 'drum.808_kit', '808 Electro Kit', 'drum', {
    color: MP_COLORS[0], volumeDb: -4,
  });
  const bass = instTrack('808 Bass', 'midi', 'analog.sub808', 'Sub 808 Bass', 'analog', {
    color: MP_COLORS[1], volumeDb: -6,
  });
  const keys = instTrack('Lo-Fi Keys', 'midi', 'fm.electric_piano', 'FM Electric Piano', 'fm', {
    color: MP_COLORS[6], volumeDb: -10, pan: -0.08, sends: { reverb: 0.22, delay: 0.08 },
  });
  const audio = audioTrack('Vocal Booth');

  const drumN: MPNote[] = [];
  for (let bar = 0; bar < 4; bar++) {
    const b = bar * 4;
    drumN.push(nt(36, b, 0.3, 1), nt(36, b + 1.5, 0.25, 0.8), nt(36, b + 2.5, 0.25, 0.85));
    drumN.push(nt(38, b + 1, 0.3, 0.9), nt(38, b + 3, 0.3, 0.9));
    for (let i = 0; i < 8; i++) drumN.push(nt(42, b + i * 0.5, 0.12, i % 2 === 0 ? 0.55 : 0.4));
    drumN.push(nt(42, b + 2.75, 0.1, 0.32), nt(46, b + 3.5, 0.25, 0.45));
    if (bar === 3) drumN.push(nt(38, b + 3.75, 0.18, 0.55));
  }

  const bassN: MPNote[] = [];
  [33, 33, 29, 31].forEach((root, bar) => {
    const b = bar * 4;
    bassN.push(nt(root, b, 1.3, 0.9), nt(root, b + 1.75, 0.7, 0.76), nt(root + 12, b + 2.5, 0.5, 0.8), nt(root, b + 3.25, 0.65, 0.84));
  });

  const keysN: MPNote[] = [];
  const chords = [[57, 60, 64], [57, 60, 65], [55, 59, 62], [56, 60, 63]];
  chords.forEach((chord, bar) => {
    for (const p of chord) keysN.push(nt(p, bar * 4, 3.2, 0.55));
  });

  const clips = [
    midiClip(drums, 'Boom Bap Beat', 16, drumN),
    midiClip(bass, '808 Line', 16, bassN),
    midiClip(keys, 'Minor Keys', 16, keysN),
  ];
  return assemble('Hip-Hop Booth', 86, [drums, bass, keys, audio], clips, {
    swing: 0.22,
    humanize: 0.12,
    master: { volumeDb: -1, effects: [], returnReverb: 0.24, returnDelay: 0.18 },
  });
}

function cinematicTemplate(): MPProject {
  const strings = instTrack('Orchestral Strings', 'midi', 'analog.orchestral_strings', 'Orchestral Strings', 'analog', {
    color: MP_COLORS[6], volumeDb: -9, pan: -0.12, sends: { reverb: 0.45, delay: 0.04 },
  });
  const braam = instTrack('Low Braam', 'midi', 'analog.cinematic_braam', 'Cinematic Braam', 'analog', {
    color: MP_COLORS[0], volumeDb: -8, sends: { reverb: 0.3, delay: 0 },
  });
  const piano = instTrack('Studio Grand', 'midi', 'analog.grand', 'Studio Grand Tone', 'analog', {
    color: MP_COLORS[4], volumeDb: -7, pan: 0.1, sends: { reverb: 0.32, delay: 0.05 },
  });
  const audio = audioTrack('Foley & FX');

  const stringsN: MPNote[] = [];
  const chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
  chords.forEach((chord, bar) => {
    stringsN.push(nt((chord[0] ?? 57) - 12, bar * 4, 3.9, 0.5));
    for (const p of chord) stringsN.push(nt(p, bar * 4, 3.9, 0.58));
  });

  const braamN = [nt(33, 0, 7.5, 0.8), nt(33, 8, 3.8, 0.65), nt(45, 8, 3.8, 0.5)];

  const pianoN = [
    nt(69, 0, 1.4, 0.72), nt(72, 1.5, 0.9, 0.66), nt(76, 2.5, 1.4, 0.7),
    nt(72, 4.25, 0.75, 0.62), nt(69, 5.25, 2.4, 0.68),
    nt(67, 8, 1.25, 0.64), nt(64, 9.25, 1.4, 0.6), nt(69, 11, 4.2, 0.66),
    nt(45, 0, 3.2, 0.5), nt(41, 4, 3.2, 0.5), nt(48, 8, 3.2, 0.5), nt(43, 12, 3.4, 0.52),
  ];

  const clips = [
    midiClip(strings, 'String Chords', 16, stringsN),
    midiClip(braam, 'Braam Accents', 16, braamN),
    midiClip(piano, 'Piano Theme', 16, pianoN),
  ];
  return assemble('Cinematic Sketch', 80, [strings, braam, piano, audio], clips, {
    master: { volumeDb: -1, effects: [], returnReverb: 0.3, returnDelay: 0.18 },
  });
}

const TEMPLATES: TemplateDef[] = [
  { id: 'starter', name: 'Starter Beat', desc: 'Four-bar drums, bass, lead, keys and an empty audio track. Plays as soon as you press Play.', build: starterTemplate },
  { id: 'blank', name: 'Blank Session', desc: 'One empty MIDI instrument track and one empty audio track in a sixteen-bar loop.', build: blankTemplate },
  { id: 'edm', name: 'Electronic Drop', desc: '128 BPM four-on-the-floor drums, rolling acid bass, sync arpeggio and supersaw chords.', build: electronicDropTemplate },
  { id: 'hiphop', name: 'Hip-Hop Booth', desc: '86 BPM swung drums, 808 bass line, FM keys and an empty vocal booth track.', build: hipHopTemplate },
  { id: 'cinematic', name: 'Cinematic Sketch', desc: '80 BPM orchestral strings, low braam accents and a sparse piano theme.', build: cinematicTemplate },
];

// ---------- Panel ----------

export default function ProjectPanel({ api }: { api: MusicProApi }) {
  const { project } = api;
  const [snapshots, setSnapshots] = useState<SnapRecord[]>(() => readSnapshots());
  const [snapName, setSnapName] = useState('');
  const [history, setHistory] = useState<HistoryRow[]>(() => readHistory());
  const [imported, setImported] = useState<PendingImport | null>(null);
  const [importError, setImportError] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [libraryReady, setLibraryReady] = useState(api.libraryAssets.length > 0);
  const [libraryBusy, setLibraryBusy] = useState(false);
  const [libraryError, setLibraryError] = useState('');

  // Load the library once when this panel opens so missing-media checks use fresh data.
  useEffect(() => {
    if (api.libraryAssets.length > 0) { setLibraryReady(true); return undefined; }
    let cancelled = false;
    setLibraryBusy(true);
    api.reloadLibrary()
      .then(() => { if (!cancelled) { setLibraryReady(true); setLibraryError(''); } })
      .catch((err: any) => {
        if (!cancelled) {
          setLibraryReady(true);
          setLibraryError(err?.message || 'Could not load the library.');
        }
      })
      .finally(() => { if (!cancelled) setLibraryBusy(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (api.libraryAssets.length > 0) setLibraryReady(true);
  }, [api.libraryAssets.length]);

  // Keep snapshots fresh when another tab or the page header writes to the same key.
  useEffect(() => {
    const syncSnapshots = () => setSnapshots(readSnapshots());
    const onStorage = (e: StorageEvent) => {
      if (e.key === SNAP_KEY || e.key === null) syncSnapshots();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', syncSnapshots);
    window.addEventListener('modus:music-snapshots', syncSnapshots);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', syncSnapshots);
      window.removeEventListener('modus:music-snapshots', syncSnapshots);
    };
  }, []);

  const setProject = (patch: Partial<MPProject>, label: string) => {
    api.updateProject((p) => ({ ...p, ...patch }), label);
  };

  const counts = useMemo(() => {
    const arrangement = project.clips.filter((c) => c.sessionSlot === null || c.sessionSlot === undefined).length;
    let noteCount = 0;
    for (const c of project.clips) noteCount += c.notes?.length || 0;
    const endBeat = projectEndBeat(project);
    return {
      tracks: project.tracks.length,
      clips: project.clips.length,
      arrangement,
      session: project.clips.length - arrangement,
      notes: noteCount,
      audio: project.clips.filter((c) => c.kind === 'audio').length,
      automation: project.automation.length,
      endBeat,
    };
  }, [project]);

  const templateSummaries = useMemo(() => TEMPLATES.map((tpl) => {
    const p = tpl.build();
    const arrangement = p.clips.filter((c) => c.sessionSlot === null || c.sessionSlot === undefined).length;
    let noteCount = 0;
    for (const c of p.clips) noteCount += c.notes?.length || 0;
    return {
      tpl,
      bpm: p.bpm,
      keyLabel: `${NOTE_NAMES[p.keyRoot] || 'C'} ${MP_SCALES[p.scaleId]?.label || p.scaleId}`,
      trackCount: p.tracks.length,
      clipCount: p.clips.length,
      sessionCount: p.clips.length - arrangement,
      noteCount,
    };
  }), []);

  const audioAssets = useMemo(() => api.libraryAssets.filter(isAudioAsset), [api.libraryAssets]);

  const missing = useMemo<MissingRow[]>(() => {
    if (!libraryReady) return [];
    const known = new Set(api.libraryAssets.map((a: any) => String(a?.id)));
    const out: MissingRow[] = [];
    for (const clip of project.clips) {
      if (clip.kind !== 'audio') continue;
      const assetId = resolveClipAssetId(clip);
      if (assetId && known.has(String(assetId))) continue;
      const track = project.tracks.find((t) => t.id === clip.trackId);
      out.push({ clip, assetId, trackName: track?.name || 'Unknown track' });
    }
    return out;
  }, [project.clips, project.tracks, api.libraryAssets, libraryReady]);

  // ----- Snapshots -----

  const saveSnapshot = () => {
    const now = new Date();
    const name = snapName.trim() || `${project.name} · ${now.toLocaleString()}`;
    const record: SnapRecord = {
      id: mpUid('snap'),
      name,
      at: now.toISOString(),
      project: JSON.parse(JSON.stringify(api.project)) as MPProject,
    };
    const next = [record, ...readSnapshots().filter((s) => s.id !== record.id)].slice(0, 40);
    try {
      window.localStorage.setItem(SNAP_KEY, JSON.stringify(next));
      setSnapshots(next);
      setSnapName('');
      api.toast(`Snapshot "${name}" saved in this browser`, 'success');
    } catch (err: any) {
      api.toast(`Snapshot not saved: ${err?.message || 'browser storage failed'}`, 'error');
    }
  };

  const restoreSnapshot = (snap: SnapRecord) => {
    try {
      const restored = normalizeProject(JSON.parse(JSON.stringify(snap.project)));
      api.updateProject(() => restored, `Restore snapshot: ${snap.name}`);
      api.toast(`Restored snapshot "${snap.name}"`, 'success');
    } catch (err: any) {
      api.toast(`Restore failed: ${err?.message || 'The snapshot is damaged.'}`, 'error');
    }
  };

  const deleteSnapshot = (snap: SnapRecord) => {
    const next = snapshots.filter((s) => s.id !== snap.id);
    try {
      window.localStorage.setItem(SNAP_KEY, JSON.stringify(next));
      setSnapshots(next);
      api.toast(`Snapshot "${snap.name}" deleted`, 'success');
    } catch (err: any) {
      api.toast(`Snapshot not deleted: ${err?.message || 'browser storage failed'}`, 'error');
    }
  };

  // ----- Export / import -----

  const exportProject = () => {
    try {
      const payload = {
        format: 'modus-mpjson',
        version: 1,
        exportedAt: new Date().toISOString(),
        project: api.project,
      };
      downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), `${slugify(project.name)}.mpjson`);
      api.toast('Project file downloaded', 'success');
    } catch (err: any) {
      api.toast(`Export failed: ${err?.message || 'Could not create the project file.'}`, 'error');
    }
  };

  const onPickImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError('');
    setImported(null);
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('The project file is larger than 20 MB.');
      const text = await file.text();
      let parsed: any;
      try { parsed = JSON.parse(text); } catch { throw new Error('The file is not valid JSON.'); }
      const raw: any = parsed && typeof parsed === 'object' && parsed.project ? parsed.project : parsed;
      if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tracks)) {
        throw new Error('This file is not a MODUS Music Studio Pro project (it has no tracks list).');
      }
      const proj = normalizeProject(raw);
      setImported({ fileName: file.name, project: proj, tracks: proj.tracks.length, clips: proj.clips.length });
    } catch (err: any) {
      const msg = err?.message || 'Could not read the project file.';
      setImportError(msg);
      api.toast(msg, 'error');
    }
  };

  const confirmImport = () => {
    if (!imported) return;
    try {
      const proj = normalizeProject(JSON.parse(JSON.stringify(imported.project)));
      api.updateProject(() => proj, `Import project: ${proj.name}`);
      api.toast(`Imported project "${proj.name}"`, 'success');
      setImported(null);
      setImportError('');
    } catch (err: any) {
      const msg = err?.message || 'Import failed.';
      setImportError(msg);
      api.toast(msg, 'error');
    }
  };

  const newStarter = () => {
    setImported(null);
    setImportError('');
    api.newProject();
  };

  const loadTemplate = (tpl: TemplateDef) => {
    try {
      const fresh = normalizeProject(tpl.build());
      api.updateProject(() => fresh, `Load template: ${tpl.name}`);
      api.toast(`Loaded template "${tpl.name}"`, 'success');
    } catch (err: any) {
      api.toast(`Template failed to load: ${err?.message || 'unknown error'}`, 'error');
    }
  };

  // ----- Missing media / library -----

  const refreshLibrary = async () => {
    setLibraryBusy(true);
    try {
      await api.reloadLibrary();
      setLibraryReady(true);
      setLibraryError('');
      api.toast('Library refreshed', 'success');
    } catch (err: any) {
      setLibraryReady(true);
      setLibraryError(err?.message || 'Could not load the library.');
      api.toast(err?.message || 'Could not load the library.', 'error');
    } finally {
      setLibraryBusy(false);
    }
  };

  const relinkClip = (clipId: string, newAssetId: string) => {
    if (!newAssetId) return;
    const asset = audioAssets.find((a: any) => String(a.id) === newAssetId);
    api.updateProject((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id !== clipId) return c;
        let takes = c.takes;
        if (takes && takes.length) {
          const activeId = c.activeTakeId || takes[0].id;
          takes = takes.map((t) => (t.id === activeId ? { ...t, assetId: newAssetId } : t));
        }
        return {
          ...c,
          assetId: newAssetId,
          takes,
          fileName: asset?.name || asset?.fileName || c.fileName,
        };
      }),
    }), 'Relink missing audio');
    api.toast('Audio clip relinked', 'success');
  };

  const removeMissing = () => {
    const ids = new Set(missing.map((m) => m.clip.id));
    if (!ids.size) return;
    api.updateProject((p) => ({ ...p, clips: p.clips.filter((c) => !ids.has(c.id)) }), 'Remove clips with missing media');
    api.toast(`${ids.size} clip${ids.size === 1 ? '' : 's'} removed`, 'success');
  };

  // ----- Render -----

  const barLen = beatsPerBar(project);
  const lengthBars = counts.endBeat / Math.max(0.25, barLen);
  const lengthSec = Math.round(beatsToSeconds(counts.endBeat, project.bpm));

  const sig = `${project.timeSignatureNumerator}/${project.timeSignatureDenominator}`;
  const sigOptions = MP_TIME_SIGNATURES.map(([n, d]) => `${n}/${d}`);
  if (!sigOptions.includes(sig)) sigOptions.push(sig);

  const snapOptions = [...MP_SNAP_OPTIONS];
  if (!snapOptions.some((o) => o.value === project.snap)) {
    snapOptions.unshift({ value: project.snap, label: `${project.snap} beat` });
  }

  return (
    <div className="mppj">
      {/* Project info */}
      <section className="mppj-card" aria-label="Project settings">
        <div className="mppj-card-head">
          <span className="mppj-title">Project &amp; timeline</span>
          <span className="mppj-pill" title="Project format">modus.musicpro/1</span>
        </div>

        <div className="mppj-fields">
          <label className="mppj-field mppj-field-wide">
            <span>Project name</span>
            <TextField
              value={project.name}
              ariaLabel="Project name"
              maxLength={80}
              onCommit={(v) => {
                const next = v.trim() || 'Untitled Production';
                if (next !== project.name) setProject({ name: next }, 'Rename project');
              }}
            />
          </label>
          <label className="mppj-field">
            <span>Tempo</span>
            <NumField
              value={project.bpm}
              min={30}
              max={300}
              step={1}
              suffix="BPM"
              ariaLabel="Tempo in BPM"
              onCommit={(v) => { if (v !== null) setProject({ bpm: Math.round(v) }, 'Set tempo'); }}
            />
          </label>
          <label className="mppj-field">
            <span>Key</span>
            <select
              value={project.keyRoot}
              aria-label="Project key root"
              onChange={(e) => setProject({ keyRoot: Number(e.target.value) }, 'Set key')}
            >
              {NOTE_NAMES.map((name, i) => <option key={name} value={i}>{name}</option>)}
            </select>
          </label>
          <label className="mppj-field">
            <span>Scale</span>
            <select
              value={project.scaleId}
              aria-label="Project scale"
              onChange={(e) => setProject({ scaleId: e.target.value }, 'Set scale')}
            >
              {Object.entries(MP_SCALES).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}
            </select>
          </label>
          <label className="mppj-field">
            <span>Time signature</span>
            <select
              value={sig}
              aria-label="Time signature"
              onChange={(e) => {
                const [n, d] = e.target.value.split('/').map(Number);
                if (!Number.isFinite(n) || !Number.isFinite(d)) return;
                setProject({ timeSignatureNumerator: n, timeSignatureDenominator: d }, 'Set time signature');
              }}
            >
              {sigOptions.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="mppj-field">
            <span>Grid snap</span>
            <select
              value={project.snap}
              aria-label="Grid snap"
              onChange={(e) => setProject({ snap: Number(e.target.value) }, 'Set grid snap')}
            >
              {snapOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label className="mppj-field">
            <span>Swing</span>
            <div className="mppj-range-row">
              <input
                type="range" min={0} max={0.75} step={0.01} value={project.swing}
                aria-label="Swing amount"
                onChange={(e) => setProject({ swing: Number(e.target.value) }, 'Set swing')}
              />
              <b>{Math.round(project.swing * 100)}%</b>
            </div>
          </label>
          <label className="mppj-field">
            <span>Humanize</span>
            <div className="mppj-range-row">
              <input
                type="range" min={0} max={1} step={0.01} value={project.humanize}
                aria-label="Humanize amount"
                onChange={(e) => setProject({ humanize: Number(e.target.value) }, 'Set humanize')}
              />
              <b>{Math.round(project.humanize * 100)}%</b>
            </div>
          </label>
        </div>

        <div className="mppj-subblock">
          <div className="mppj-toggles">
            <label className="mppj-check">
              <input type="checkbox" checked={project.loopEnabled} onChange={(e) => setProject({ loopEnabled: e.target.checked }, 'Toggle loop')} />
              Loop enabled
            </label>
            <label className="mppj-check">
              <input type="checkbox" checked={project.metronome} onChange={(e) => setProject({ metronome: e.target.checked }, 'Toggle metronome')} />
              Metronome
            </label>
            <label className="mppj-check">
              <input type="checkbox" checked={project.countIn} onChange={(e) => setProject({ countIn: e.target.checked }, 'Toggle count-in')} />
              Count-in (1 bar)
            </label>
          </div>
          <div className="mppj-fields mppj-fields-sm">
            <label className="mppj-field">
              <span>Loop start</span>
              <NumField
                value={project.loopStart}
                min={0}
                max={Math.max(0, project.loopEnd - 1)}
                step={1}
                suffix="beat"
                ariaLabel="Loop start in beats"
                onCommit={(v) => {
                  if (v !== null) setProject({ loopStart: Math.min(v, Math.max(0, project.loopEnd - 1)) }, 'Set loop start');
                }}
              />
            </label>
            <label className="mppj-field">
              <span>Loop end</span>
              <NumField
                value={project.loopEnd}
                min={project.loopStart + 1}
                max={100000}
                step={1}
                suffix="beat"
                ariaLabel="Loop end in beats"
                onCommit={(v) => {
                  if (v !== null) setProject({ loopEnd: Math.max(project.loopStart + 1, v) }, 'Set loop end');
                }}
              />
            </label>
            <label className="mppj-field">
              <span>Punch in</span>
              <NumField
                value={project.punchIn}
                min={0}
                max={100000}
                step={0.25}
                suffix="beat"
                allowEmpty
                placeholder="Off"
                ariaLabel="Punch in beat (empty is off)"
                onCommit={(v) => setProject({ punchIn: v }, 'Set punch in')}
              />
            </label>
            <label className="mppj-field">
              <span>Punch out</span>
              <NumField
                value={project.punchOut}
                min={0}
                max={100000}
                step={0.25}
                suffix="beat"
                allowEmpty
                placeholder="Off"
                ariaLabel="Punch out beat (empty is off)"
                onCommit={(v) => setProject({ punchOut: v }, 'Set punch out')}
              />
            </label>
          </div>
          <div className="mppj-field mppj-topgap">
            <span>Project notes</span>
            <NotesField value={project.notes || ''} onCommit={(v) => { if (v !== (project.notes || '')) setProject({ notes: v }, 'Edit project notes'); }} />
          </div>
        </div>

        <div className="mppj-stats">
          <span className="mppj-stat"><b>{counts.tracks}</b> tracks</span>
          <span className="mppj-stat"><b>{counts.clips}</b> clips <small>({counts.arrangement} arrangement · {counts.session} session)</small></span>
          <span className="mppj-stat"><b>{counts.notes}</b> MIDI notes</span>
          <span className="mppj-stat"><b>{counts.audio}</b> audio clips</span>
          <span className="mppj-stat"><b>{counts.automation}</b> automation lanes</span>
          <span className="mppj-stat">Length <b>{counts.endBeat} beats</b> <small>({lengthBars.toFixed(1)} bars · {lengthSec}s)</small></span>
        </div>
      </section>

      <div className="mppj-grid-2">
        {/* Snapshots */}
        <section className="mppj-card" aria-label="Snapshots">
          <div className="mppj-card-head">
            <span className="mppj-title">Snapshots</span>
            <span className="mppj-head-actions">
              <span className="mppj-pill">{snapshots.length} saved</span>
              <button type="button" className="mppj-btn mppj-btn-sm mppj-btn-ghost" onClick={() => setSnapshots(readSnapshots())}>
                Refresh
              </button>
            </span>
          </div>
          <div className="mppj-inline">
            <input
              type="text"
              value={snapName}
              onChange={(e) => setSnapName(e.target.value)}
              placeholder="Snapshot name (optional)"
              maxLength={60}
              aria-label="Snapshot name"
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); saveSnapshot(); }
              }}
            />
            <button type="button" className="mppj-btn mppj-btn-primary" onClick={saveSnapshot}>Save snapshot</button>
          </div>
          {snapshots.length === 0 ? (
            <div className="mppj-empty mppj-topgap">No snapshots yet. Save one before a big change so you can return to it.</div>
          ) : (
            <div className="mppj-list">
              {snapshots.map((snap) => {
                const tracks = Array.isArray(snap.project?.tracks) ? snap.project.tracks.length : 0;
                const clips = Array.isArray(snap.project?.clips) ? snap.project.clips.length : 0;
                return (
                  <div className="mppj-list-row" key={snap.id}>
                    <div className="mppj-list-main">
                      <div className="mppj-list-name" title={snap.name}>{snap.name}</div>
                      <div className="mppj-list-meta">{fmtWhen(snap.at)} · {tracks} tracks · {clips} clips</div>
                    </div>
                    <div className="mppj-row-actions">
                      <ConfirmButton
                        label="Restore"
                        confirmLabel="Confirm restore"
                        onConfirm={() => restoreSnapshot(snap)}
                        className="mppj-btn-sm"
                        title="Load this snapshot into the studio"
                      />
                      <ConfirmButton
                        label="Delete"
                        confirmLabel="Confirm delete"
                        onConfirm={() => deleteSnapshot(snap)}
                        className="mppj-btn-sm mppj-btn-danger"
                        title="Remove this snapshot"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <p className="mppj-note mppj-topgap">Snapshots are stored in this browser only and do not sync to other devices. The studio also autosaves your current project in this browser.</p>
        </section>

        {/* Export / import */}
        <section className="mppj-card" aria-label="Export and import">
          <div className="mppj-card-head">
            <span className="mppj-title">Export &amp; import</span>
          </div>
          <div className="mppj-actions">
            <button type="button" className="mppj-btn mppj-btn-primary" onClick={exportProject}>Export project (.mpjson)</button>
            <button type="button" className="mppj-btn" onClick={() => fileRef.current?.click()}>Import project…</button>
            <input
              ref={fileRef}
              type="file"
              accept=".mpjson,.json,application/json"
              className="mppj-hidden-file"
              aria-label="Import project file"
              onChange={onPickImport}
            />
            <button type="button" className="mppj-btn" onClick={() => api.exportMidi()} title="Download all arrangement MIDI clips as a Standard MIDI File">Export MIDI (.mid)</button>
            <ConfirmButton
              label="New starter project"
              confirmLabel="Confirm: replace project"
              onConfirm={newStarter}
              className="mppj-btn-danger"
              title="Start again from the starter project"
            />
          </div>

          {importError ? <p className="mppj-banner is-error mppj-topgap" role="alert">{importError}</p> : null}

          {imported ? (
            <div className="mppj-import-pending mppj-topgap" role="status">
              <div>
                <strong>{imported.fileName}</strong> contains “{imported.project.name}” — {imported.tracks} tracks and {imported.clips} clips.
                Importing replaces the project that is open in the studio.
              </div>
              <div className="mppj-inline mppj-topgap">
                <button type="button" className="mppj-btn mppj-btn-primary" onClick={confirmImport}>Replace current project</button>
                <button
                  type="button"
                  className="mppj-btn mppj-btn-ghost"
                  onClick={() => { setImported(null); setImportError(''); }}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}

          <p className="mppj-note mppj-topgap">
            Export writes a JSON project file to your Downloads folder, using the .mpjson format. Audio clips keep references to
            audio assets in your MODUS library; the project file does not contain audio data. MIDI export writes arrangement MIDI
            clips with the project tempo. Nothing is uploaded or synced to a cloud service.
          </p>
        </section>
      </div>

      {/* Templates */}
      <section className="mppj-card" aria-label="Project templates">
        <div className="mppj-card-head">
          <span className="mppj-title">Start from a template</span>
          <span className="mppj-pill">{TEMPLATES.length} templates</span>
        </div>
        <p className="mppj-note">Loading a template replaces the open project. Save a snapshot first if you want to come back to it.</p>
        <div className="mppj-tpl-grid">
          {templateSummaries.map(({ tpl, bpm, keyLabel, trackCount, clipCount, sessionCount, noteCount }) => (
            <div className="mppj-tpl" key={tpl.id}>
              <div className="mppj-tpl-name">{tpl.name}</div>
              <div className="mppj-tpl-meta">{bpm} BPM · {keyLabel}</div>
              <div className="mppj-tpl-desc">{tpl.desc}</div>
              <div className="mppj-tpl-meta">
                {trackCount} tracks · {clipCount - sessionCount} clips{sessionCount ? ` + ${sessionCount} session clips` : ''} · {noteCount} notes
              </div>
              <div className="mppj-tpl-actions">
                <ConfirmButton
                  label="Load template"
                  confirmLabel="Replace project?"
                  onConfirm={() => loadTemplate(tpl)}
                  className="mppj-btn-sm mppj-btn-primary"
                  title={`Load ${tpl.name}`}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="mppj-grid-2">
        {/* Missing media */}
        <section className="mppj-card" aria-label="Missing media">
          <div className="mppj-card-head">
            <span className="mppj-title">Missing media</span>
            <span className="mppj-head-actions">
              <span className={`mppj-pill ${missing.length ? 'is-warn' : ''}`}>{libraryReady ? `${missing.length} missing` : 'checking…'}</span>
              <button type="button" className="mppj-btn mppj-btn-sm mppj-btn-ghost" onClick={refreshLibrary} disabled={libraryBusy}>
                {libraryBusy ? 'Checking…' : 'Refresh library'}
              </button>
            </span>
          </div>
          <p className="mppj-note">Audio clips use audio assets from your MODUS library. A clip with no matching asset cannot play or render.</p>
          {libraryError ? <p className="mppj-banner is-warn mppj-topgap" role="alert">Could not refresh the library: {libraryError}</p> : null}

          {!libraryReady ? (
            <div className="mppj-empty mppj-topgap">Checking library audio assets…</div>
          ) : missing.length === 0 ? (
            <div className="mppj-empty mppj-topgap">
              {counts.audio === 0
                ? 'No missing media. This project has no audio clips yet.'
                : 'No missing media. Every audio clip points to an asset in your library.'}
            </div>
          ) : (
            <>
              <div className="mppj-list">
                {missing.map((row) => (
                  <div className="mppj-list-row mppj-miss" key={row.clip.id}>
                    <div className="mppj-list-main">
                      <div className="mppj-list-name">{row.clip.name || 'Audio clip'}</div>
                      <div className="mppj-list-meta">
                        {row.trackName} · asset: {row.assetId ? <code>{row.assetId}</code> : 'none assigned'}
                        {row.clip.takes?.length ? ' · has takes' : ''}
                      </div>
                    </div>
                    <div className="mppj-relink">
                      <select
                        value=""
                        onChange={(e) => relinkClip(row.clip.id, e.target.value)}
                        disabled={audioAssets.length === 0}
                        aria-label={`Relink ${row.clip.name || 'audio clip'}`}
                      >
                        <option value="">{audioAssets.length ? 'Relink to audio…' : 'No audio assets'}</option>
                        {audioAssets.map((a: any) => (
                          <option key={String(a.id)} value={String(a.id)}>{String(a.name || a.fileName || a.id)}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mppj-row-foot">
                <ConfirmButton
                  label="Remove missing clips"
                  confirmLabel={`Remove ${missing.length} clip${missing.length === 1 ? '' : 's'}`}
                  onConfirm={removeMissing}
                  className="mppj-btn-sm mppj-btn-danger"
                />
                {audioAssets.length === 0 ? (
                  <span className="mppj-note">Upload audio in the Sound Library tab to relink.</span>
                ) : (
                  <span className="mppj-note">Relink replaces the clip asset reference, including the active take.</span>
                )}
              </div>
            </>
          )}
        </section>

        {/* Export history */}
        <section className="mppj-card" aria-label="Export history">
          <div className="mppj-card-head">
            <span className="mppj-title">Export history</span>
            <span className="mppj-head-actions">
              <span className="mppj-pill">{history.length}</span>
              <button type="button" className="mppj-btn mppj-btn-sm mppj-btn-ghost" onClick={() => setHistory(readHistory())}>
                Refresh
              </button>
            </span>
          </div>
          <p className="mppj-note">Exports saved by the Mastering panel in this browser appear here with the loudness and true-peak values measured at export.</p>
          {history.length === 0 ? (
            <div className="mppj-empty mppj-topgap">No exports recorded yet. Render and export a master in the Mastering tab.</div>
          ) : (
            <div className="mppj-list">
              {history.map((row) => (
                <div className="mppj-list-row" key={row.key}>
                  <div className="mppj-list-main">
                    <div className="mppj-list-name">{row.name}</div>
                    <div className="mppj-list-meta">{fmtWhen(row.at)}</div>
                  </div>
                  <div className="mppj-hist-meta">
                    <span>LUFS <b>{row.lufs}</b></span>
                    <span>True peak <b>{row.truePeak}</b></span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Keyboard shortcuts */}
      <section className="mppj-card" aria-label="Keyboard shortcuts">
        <div className="mppj-card-head">
          <span className="mppj-title">Keyboard shortcuts</span>
        </div>
        <div className="mppj-keys">
          <div>
            <div className="mppj-subhead">Transport</div>
            <div className="mppj-key-row"><kbd>Space</kbd><span>Play or stop the arrangement</span></div>
          </div>
          <div>
            <div className="mppj-subhead">Piano Roll</div>
            <div className="mppj-key-row"><kbd>Click + drag</kbd><span>Draw a note on empty grid</span></div>
            <div className="mppj-key-row"><kbd>Drag</kbd><span>Move a note; drag the right edge to resize</span></div>
            <div className="mppj-key-row"><kbd>Delete</kbd><span>Remove selected notes</span></div>
            <div className="mppj-key-row"><kbd>Ctrl/Cmd+C · V · A</kbd><span>Copy, paste, select all notes</span></div>
            <div className="mppj-key-row"><kbd>Arrow keys</kbd><span>Transpose selected notes by one semitone</span></div>
            <div className="mppj-key-row"><kbd>Shift + arrows</kbd><span>Move selected notes by the snap grid</span></div>
            <div className="mppj-key-row"><kbd>Alt + arrows</kbd><span>Change the length of selected notes</span></div>
          </div>
        </div>
        <p className="mppj-note mppj-topgap">
          Project autosave, snapshots and export history live in this browser's local storage. Export a .mpjson file to move a project
          to another computer. Audio files stay in your MODUS library.
        </p>
      </section>
    </div>
  );
}
