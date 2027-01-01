// MODUS Music Studio Pro — Piano Roll.
// Full note editor: draw, move, resize, velocity lane, quantize, humanize, scale tools and chords.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MPClip, MPNote, MPTrack } from '../../lib/musicPro/types';
import { MP_SCALES, MP_SNAP_OPTIONS, NOTE_NAMES, mpUid, snapBeat } from '../../lib/musicPro/types';
import '../../styles/musicpro-pianoroll.css';

export type PianoRollProps = {
  clip: MPClip | null;
  track: MPTrack | null;
  bpm: number;
  timeSignature: string;
  /** Song position in beats. */
  playheadBeat: number;
  playing: boolean;
  projectKeyRoot: number;
  projectScaleId: string;
  onClose: () => void;
  onChange: (notes: MPNote[], label?: string) => void;
  onPreview: (pitch: number, velocity?: number) => void;
  onSeek?: (beat: number) => void;
};

const PITCH_MIN = 24; // C1
const PITCH_MAX = 107; // B7
const ROW_H = 16;
const KEY_W = 54;
const ROWS = PITCH_MAX - PITCH_MIN + 1;
const LANE_H = 58;
const MIN_LEN = 0.0625;

const BLACK_CLASSES = new Set([1, 3, 6, 8, 10]);

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

function noteName(pitch: number): string {
  const p = Math.round(pitch);
  return `${NOTE_NAMES[((p % 12) + 12) % 12]}${Math.floor(p / 12) - 1}`;
}

function barLengthFromSig(sig: string): number {
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(String(sig || '4/4'));
  if (!m) return 4;
  const num = Number(m[1]) || 4;
  const den = Number(m[2]) || 4;
  return Math.max(0.5, num * (4 / den));
}

function nearestInScale(pitch: number, root: number, scaleId: string): number {
  const steps = MP_SCALES[scaleId]?.steps || MP_SCALES.chromatic.steps;
  for (let d = 0; d <= 6; d++) {
    for (const sign of d === 0 ? [1] : [-1, 1]) {
      const p = pitch + sign * d;
      const pc = (((p - root) % 12) + 12) % 12;
      if (steps.includes(pc)) return p;
    }
  }
  return pitch;
}

function isInScale(pitch: number, root: number, scaleId: string): boolean {
  const steps = MP_SCALES[scaleId]?.steps || MP_SCALES.chromatic.steps;
  const pc = (((pitch - root) % 12) + 12) % 12;
  return steps.includes(pc);
}

function detectKey(notes: MPNote[]): { root: number; scaleId: string; pct: number } | null {
  if (!notes.length) return null;
  const weights = new Array<number>(12).fill(0);
  let total = 0;
  for (const n of notes) {
    const w = Math.max(0.05, n.length) * clamp(n.velocity, 0.1, 1);
    weights[((Math.round(n.pitch) % 12) + 12) % 12] += w;
    total += w;
  }
  if (total <= 0) return null;
  let best = { root: 0, scaleId: 'major', pct: 0 };
  for (let root = 0; root < 12; root++) {
    for (const [scaleId, def] of Object.entries(MP_SCALES)) {
      if (scaleId === 'chromatic') continue;
      // Root and fifth weights get a small tonal bias to break ties between relative modes.
      let score = 0;
      for (const step of def.steps) {
        const w = weights[(root + step) % 12];
        score += w;
        if (step === 0) score += w * 0.35;
        if (step === 7) score += w * 0.12;
      }
      const pct = score / (total * 1.47);
      if (pct > best.pct) best = { root, scaleId, pct: clamp(pct, 0, 1) };
    }
  }
  return best;
}

type DragMode = 'create' | 'move' | 'resize' | 'velocity' | 'marquee';
type DragState = {
  mode: DragMode;
  startX: number;
  startY: number;
  gridLeft: number;
  gridTop: number;
  initial: MPNote[];
  selected: string[];
  anchorId?: string;
  anchorBeat?: number;
  anchorPitch?: number;
  anchorTime?: number;
  pxPerBeat: number;
  clipLength: number;
  snap: number;
  lastPitch?: number;
};

const CHORD_TYPES: { id: string; label: string; intervals: number[] }[] = [
  { id: 'maj', label: 'Major', intervals: [0, 4, 7] },
  { id: 'min', label: 'Minor', intervals: [0, 3, 7] },
  { id: '7th', label: '7th', intervals: [0, 4, 7, 10] },
  { id: 'dim', label: 'Dim', intervals: [0, 3, 6] },
  { id: 'sus4', label: 'Sus4', intervals: [0, 5, 7] },
];

export default function PianoRoll(props: PianoRollProps) {
  const { clip, track, bpm, timeSignature, playheadBeat, playing, projectKeyRoot, projectScaleId, onClose, onChange, onPreview, onSeek } = props;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [snap, setSnap] = useState(0.25);
  const [scaleLock, setScaleLock] = useState(true);
  const [quantizeLengths, setQuantizeLengths] = useState(false);
  const [arpDir, setArpDir] = useState<'up' | 'down' | 'updown'>('up');
  const [zoom, setZoom] = useState(56);
  const [keyRoot, setKeyRoot] = useState(projectKeyRoot);
  const [scaleId, setScaleId] = useState(MP_SCALES[projectScaleId] ? projectScaleId : 'minor');
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);

  const gridRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const laneShiftRef = useRef<HTMLDivElement | null>(null);
  const rulerShiftRef = useRef<HTMLDivElement | null>(null);
  const clipboardRef = useRef<MPNote[]>([]);
  const lastGridRef = useRef<{ beat: number; pitch: number }>({ beat: 0, pitch: 60 });
  const dragRef = useRef<DragState | null>(null);
  const notesRef = useRef<MPNote[]>([]);
  const selectedRef = useRef<Set<string>>(new Set());
  const lastPitchPreviewRef = useRef<number | null>(null);

  const notes = clip?.notes || [];
  notesRef.current = notes;
  selectedRef.current = selected;

  const px = zoom;
  const gridW = Math.max(360, (clip?.lengthBeats || 4) * px);
  const barBeats = barLengthFromSig(timeSignature);
  const clipLength = Math.max(0.25, clip?.lengthBeats || 4);
  const clipIsMidi = Boolean(clip && clip.kind === 'midi');
  const timeSigNum = Number(String(timeSignature).split('/')[0]) || 4;
  const timeSigDen = Number(String(timeSignature).split('/')[1]) || 4;

  useEffect(() => {
    setKeyRoot(projectKeyRoot);
    setScaleId(MP_SCALES[projectScaleId] ? projectScaleId : 'minor');
  }, [projectKeyRoot, projectScaleId]);

  useEffect(() => {
    setSelected(new Set());
    setMarquee(null);
    dragRef.current = null;
    setSnap((s) => (s === 0.25 ? s : 0.25));
    if (clip && scrollRef.current) {
      // Center the visible area around the middle of the clip's pitch range.
      const pitches = (clip.notes || []).map((n) => n.pitch);
      const focus = pitches.length ? pitches.reduce((a, b) => a + b, 0) / pitches.length : 60;
      const top = (PITCH_MAX - focus) * ROW_H - 110;
      scrollRef.current.scrollTop = clamp(top, 0, Math.max(0, ROWS * ROW_H - 280));
      scrollRef.current.scrollLeft = 0;
      if (laneShiftRef.current) laneShiftRef.current.style.transform = 'translateX(0px)';
      if (rulerShiftRef.current) rulerShiftRef.current.style.transform = 'translateX(0px)';
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip?.id]);

  const suggestion = useMemo(() => detectKey(notes), [notes]);

  const commit = useCallback((next: MPNote[], selectedIds?: Iterable<string>, label?: string) => {
    if (!clip) return;
    const clean = next
      .map((n) => ({
        ...n,
        pitch: clamp(Math.round(n.pitch), PITCH_MIN, PITCH_MAX),
        start: Math.round(clamp(n.start, 0, Math.max(0, clipLength - MIN_LEN)) * 10000) / 10000,
        length: Math.round(clamp(n.length, MIN_LEN, clipLength) * 10000) / 10000,
        velocity: Math.round(clamp(n.velocity, 0.02, 1) * 1000) / 1000,
      }))
      .filter((n) => n.start < clipLength - 0.0001);
    notesRef.current = clean;
    if (selectedIds) {
      const s = new Set(selectedIds);
      selectedRef.current = s;
      setSelected(s);
    }
    onChange(clean, label);
  }, [clip, clipLength, onChange]);

  const targetNotes = useCallback((all: MPNote[]): MPNote[] => {
    const sel = selectedRef.current;
    if (!sel.size) return all;
    const picked = all.filter((n) => sel.has(n.id));
    return picked.length ? picked : all;
  }, []);

  const updateSelected = useCallback((fn: (n: MPNote, index: number, picked: MPNote[]) => MPNote, all = false): MPNote[] => {
    const current = notesRef.current;
    const sel = selectedRef.current;
    let picked: MPNote[];
    if (all || !sel.size) picked = current;
    else picked = current.filter((n) => sel.has(n.id));
    if (!picked.length) picked = current;
    const sorted = [...picked].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    const indexMap = new Map(sorted.map((n, i) => [n.id, i]));
    return current.map((n) => {
      const idx = indexMap.get(n.id);
      return idx === undefined ? n : fn({ ...n }, idx, sorted);
    });
  }, []);

  const focusGrid = () => {
    // Keep keyboard shortcuts working after clicking toolbar buttons.
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      const tag = document.activeElement.tagName;
      if (tag === 'BUTTON' || tag === 'SELECT' || tag === 'INPUT') document.activeElement.blur();
    }
  };

  // ---------- Pointer helpers ----------

  const pointToGrid = (clientX: number, clientY: number, left: number, top: number) => {
    return { x: clientX - left, y: clientY - top };
  };

  const endDrag = useCallback(() => {
    dragRef.current = null;
    setMarquee(null);
    lastPitchPreviewRef.current = null;
  }, []);

  const beginDrag = useCallback((mode: DragMode, e: React.PointerEvent, extra: Partial<DragState> = {}) => {
    if (!clip || !gridRef.current) return;
    const rect = gridRef.current.getBoundingClientRect();
    const state: DragState = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      gridLeft: rect.left,
      gridTop: rect.top,
      initial: notesRef.current.map((n) => ({ ...n })),
      selected: [...selectedRef.current],
      pxPerBeat: px,
      clipLength,
      snap,
      ...extra,
    };
    dragRef.current = state;
  }, [clip, px, clipLength, snap]);

  // Window-level pointer handlers for an active drag or marquee.
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || !clip) return;
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      const deltaBeatsRaw = dx / d.pxPerBeat;
      const deltaBeats = d.snap > 0 ? snapBeat(deltaBeatsRaw, d.snap) : Math.round(deltaBeatsRaw * 100) / 100;
      const minLen = d.snap > 0 ? Math.min(d.snap, 0.25) : 0.0625;

      if (d.mode === 'create' && d.anchorId) {
        const measured = d.snap > 0
          ? Math.max(minLen, snapBeat(deltaBeatsRaw, d.snap))
          : Math.max(minLen, Math.round(deltaBeatsRaw * 100) / 100);
        const length = clamp(measured, minLen, d.clipLength - (d.anchorBeat || 0));
        commit(d.initial.map((n) => (n.id === d.anchorId ? { ...n, length } : n)), d.selected);
        return;
      }
      if (d.mode === 'marquee') {
        const p = pointToGrid(e.clientX, e.clientY, d.gridLeft, d.gridTop);
        const x1 = clamp(Math.min(0, p.x), -1e6, 1e6);
        const y1 = clamp(Math.min(0, p.y), -1e6, 1e6);
        const x2 = p.x;
        const y2 = p.y;
        const rect = { x1: d.startX - d.gridLeft, y1: d.startY - d.gridTop, x2: p.x, y2: p.y };
        setMarquee({ x1: rect.x1, y1: rect.y1, x2: rect.x2, y2: rect.y2 });
        const loX = Math.min(rect.x1, rect.x2), hiX = Math.max(rect.x1, rect.x2);
        const loY = Math.min(rect.y1, rect.y2), hiY = Math.max(rect.y1, rect.y2);
        const hits = d.initial.filter((n) => {
          const nx1 = n.start * d.pxPerBeat;
          const nx2 = (n.start + n.length) * d.pxPerBeat;
          const ny1 = (PITCH_MAX - n.pitch) * ROW_H;
          const ny2 = ny1 + ROW_H;
          return nx2 >= loX && nx1 <= hiX && ny2 >= loY && ny1 <= hiY;
        }).map((n) => n.id);
        const s = new Set(hits);
        selectedRef.current = s;
        setSelected(s);
        void x1; void y1; void x2; void y2;
        return;
      }
      if (d.mode === 'move') {
        const sel = new Set(d.selected);
        const picked = d.initial.filter((n) => sel.has(n.id));
        if (!picked.length) return;
        const minStart = Math.min(...picked.map((n) => n.start));
        const maxEnd = Math.max(...picked.map((n) => n.start + n.length));
        let beatDelta = d.snap > 0 ? snapBeat(deltaBeatsRaw, d.snap) : Math.round(deltaBeatsRaw * 100) / 100;
        beatDelta = clamp(beatDelta, -minStart, Math.max(0, d.clipLength - maxEnd));
        let pitchDelta = -Math.round(dy / ROW_H);
        const pitches = picked.map((n) => clamp(n.pitch + pitchDelta, PITCH_MIN, PITCH_MAX));
        pitchDelta = clamp(pitchDelta, PITCH_MIN - Math.min(...picked.map((n) => n.pitch)), PITCH_MAX - Math.max(...picked.map((n) => n.pitch)));
        if (scaleLock) {
          // Choose the closest transposition where every moved note lands in the project scale.
          const baseDelta = pitchDelta;
          let found = false;
          for (let step = 0; step <= 12 && !found; step++) {
            for (const sign of step === 0 ? [1] : [-1, 1]) {
              const tryDelta = baseDelta + sign * step;
              const test = picked.map((n) => n.pitch + tryDelta);
              if (test.every((p) => p >= PITCH_MIN && p <= PITCH_MAX && isInScale(p, keyRoot, scaleId))) {
                pitchDelta = tryDelta;
                found = true;
                break;
              }
            }
          }
        }
        const next = d.initial.map((n) => {
          if (!sel.has(n.id)) return n;
          return { ...n, start: clamp(n.start + beatDelta, 0, d.clipLength - n.length), pitch: clamp(n.pitch + pitchDelta, PITCH_MIN, PITCH_MAX) };
        });
        commit(next, d.selected);
        const lead = next.find((n) => n.id === d.anchorId) || next.find((n) => sel.has(n.id));
        if (lead && lastPitchPreviewRef.current !== lead.pitch) {
          lastPitchPreviewRef.current = lead.pitch;
          onPreview(lead.pitch, lead.velocity);
        }
        void pitches;
        return;
      }
      if (d.mode === 'resize') {
        const sel = new Set(d.selected);
        const picked = d.initial.filter((n) => sel.has(n.id));
        if (!picked.length) return;
        const anchor = d.initial.find((n) => n.id === d.anchorId) || picked[0];
        const rawLen = anchor.length + deltaBeatsRaw;
        let newLen = d.snap > 0 ? snapBeat(rawLen, d.snap) : Math.round(rawLen * 100) / 100;
        newLen = clamp(newLen, minLen, d.clipLength - anchor.start);
        const diff = newLen - anchor.length;
        const next = d.initial.map((n) => {
          if (!sel.has(n.id)) return n;
          const len = clamp(n.length + diff, MIN_LEN, d.clipLength - n.start);
          return { ...n, length: len };
        });
        commit(next, d.selected);
        return;
      }
      if (d.mode === 'velocity') {
        const barH = LANE_H - 8;
        const laneTop = d.gridTop;
        const rel = clamp((e.clientY - laneTop - 4) / barH, 0, 1);
        const vel = Math.round(clamp(1 - rel, 0.05, 1) * 100) / 100;
        const sel = new Set(d.selected);
        const anchor = d.anchorId;
        const applyAll = Boolean(anchor && sel.has(anchor) && sel.size > 0);
        const ids = applyAll ? sel : new Set(anchor ? [anchor] : []);
        const next = d.initial.map((n) => (ids.has(n.id) ? { ...n, velocity: vel } : n));
        commit(next, applyAll ? d.selected : [anchor || '']);
      }
    };
    const onUp = () => {
      if (dragRef.current) endDrag();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [clip, commit, endDrag, keyRoot, scaleId, scaleLock, onPreview]);

  // ---------- Grid gestures ----------

  const onGridPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!clip || !clipIsMidi || e.button !== 0 || !gridRef.current) return;
    focusGrid();
    const rect = gridRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (y < 0 || y > ROWS * ROW_H) return;
    const rawPitch = clamp(PITCH_MAX - Math.floor(y / ROW_H), PITCH_MIN, PITCH_MAX);
    const rawBeat = x / px;
    if (rawBeat < 0 || rawBeat >= clipLength) return;

    if (e.shiftKey) {
      e.preventDefault();
      beginDrag('marquee', e);
      return;
    }
    let pitch = rawPitch;
    if (scaleLock) pitch = nearestInScale(pitch, keyRoot, scaleId);
    let beat = snap > 0 ? snapBeat(rawBeat, snap) : Math.round(rawBeat * 1000) / 1000;
    beat = clamp(beat, 0, clipLength - MIN_LEN);
    lastGridRef.current = { beat, pitch };
    const baseLen = snap > 0 ? Math.min(1, Math.max(0.125, snap)) : 0.25;
    const length = clamp(baseLen, MIN_LEN, clipLength - beat);
    const note: MPNote = { id: mpUid('n'), pitch, start: beat, length, velocity: 0.82 };
    const next = [...notesRef.current, note];
    commit(next, [note.id], 'Add note');
    onPreview(pitch, note.velocity);
    lastPitchPreviewRef.current = pitch;
    beginDrag('create', e, { anchorId: note.id, anchorBeat: beat, anchorPitch: pitch, selected: [note.id] });
  };

  const onNotePointerDown = (e: React.PointerEvent<HTMLElement>, note: MPNote, mode: 'move' | 'resize') => {
    if (e.button !== 0 || !clip || !clipIsMidi) return;
    e.stopPropagation();
    e.preventDefault();
    focusGrid();
    const cur = selectedRef.current;
    let nextSel: Set<string>;
    if (mode === 'resize') {
      if (e.shiftKey) { nextSel = new Set(cur); nextSel.add(note.id); }
      else if (cur.has(note.id)) nextSel = new Set(cur);
      else nextSel = new Set([note.id]);
    } else if (e.shiftKey) {
      nextSel = new Set(cur);
      if (nextSel.has(note.id)) nextSel.delete(note.id); else nextSel.add(note.id);
    } else if (cur.has(note.id)) {
      nextSel = new Set(cur);
    } else {
      nextSel = new Set([note.id]);
    }
    selectedRef.current = nextSel;
    setSelected(nextSel);
    lastGridRef.current = { beat: note.start, pitch: note.pitch };
    if (mode === 'move') {
      onPreview(note.pitch, note.velocity);
      lastPitchPreviewRef.current = note.pitch;
    }
    if (nextSel.size && nextSel.has(note.id)) {
      beginDrag(mode, e, { anchorId: note.id, selected: [...nextSel], anchorBeat: note.start, anchorPitch: note.pitch, anchorTime: note.start });
    }
  };

  const onGridDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!clip || !clipIsMidi || !gridRef.current) return;
    const rect = gridRef.current.getBoundingClientRect();
    const beat = clamp(snap > 0 ? snapBeat((e.clientX - rect.left) / px, snap) : (e.clientX - rect.left) / px, 0, clipLength - MIN_LEN);
    onSeek?.(clip.startBeat + beat);
  };

  // ---------- Velocity lane gestures ----------

  const onLanePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!clip || !clipIsMidi) return;
    const target = e.target as HTMLElement;
    const noteId = target.dataset.noteId;
    if (!noteId) return;
    e.preventDefault();
    focusGrid();
    const cur = selectedRef.current;
    const nextSel = cur.has(noteId) && !e.shiftKey ? new Set(cur) : new Set([noteId]);
    selectedRef.current = nextSel;
    setSelected(nextSel);
    const laneRect = e.currentTarget.getBoundingClientRect();
    beginDrag('velocity', e, { anchorId: noteId, selected: [...nextSel], gridLeft: laneRect.left, gridTop: laneRect.top });
    // Apply the first value immediately at the pointer position.
    const rel = clamp((e.clientY - laneRect.top - 4) / (LANE_H - 8), 0, 1);
    const vel = Math.round(clamp(1 - rel, 0.05, 1) * 100) / 100;
    const next = notesRef.current.map((n) => (nextSel.has(n.id) ? { ...n, velocity: vel } : n));
    commit(next, [...nextSel]);
  };

  // ---------- Actions ----------

  const deleteSelected = useCallback(() => {
    const sel = selectedRef.current;
    if (!sel.size) return;
    commit(notesRef.current.filter((n) => !sel.has(n.id)), [], 'Delete notes');
  }, [commit]);

  const copySelected = useCallback(() => {
    const sel = selectedRef.current;
    const picked = notesRef.current.filter((n) => sel.has(n.id));
    if (!picked.length) return;
    const minStart = Math.min(...picked.map((n) => n.start));
    clipboardRef.current = picked.map((n) => ({ ...n, start: n.start - minStart }));
  }, []);

  const pasteClipboard = useCallback(() => {
    if (!clip || !clipboardRef.current.length) return;
    const basePitch = lastGridRef.current.pitch;
    const anchorBeat = playing
      ? snap > 0 ? snapBeat(playheadBeat - clip.startBeat, snap) : playheadBeat - clip.startBeat
      : lastGridRef.current.beat;
    let targetStart = clamp(anchorBeat, 0, Math.max(0, clipLength - MIN_LEN));
    const minStart = Math.min(...clipboardRef.current.map((n) => n.start));
    // When pasting with the playhead, use the playhead position. Otherwise use the last clicked grid cell.
    if (!playing) targetStart = clamp(lastGridRef.current.beat, 0, Math.max(0, clipLength - MIN_LEN));
    void minStart;
    const pasted: MPNote[] = [];
    for (const c of clipboardRef.current) {
      const start = targetStart + c.start;
      if (start >= clipLength - 0.001) continue;
      let pitch = basePitch + (c.pitch - (clipboardRef.current[0]?.pitch ?? basePitch));
      if (scaleLock) pitch = nearestInScale(pitch, keyRoot, scaleId);
      pasted.push({ ...c, id: mpUid('n'), pitch: clamp(pitch, PITCH_MIN, PITCH_MAX), start: clamp(start, 0, clipLength - MIN_LEN), length: clamp(c.length, MIN_LEN, clipLength - start) });
    }
    if (!pasted.length) return;
    commit([...notesRef.current, ...pasted], pasted.map((n) => n.id), 'Paste notes');
  }, [clip, clipLength, commit, keyRoot, playing, playheadBeat, scaleId, scaleLock, snap]);

  const quantize = () => {
    if (!clip || snap <= 0) return;
    const next = updateSelected((n) => {
      const start = snapBeat(n.start, snap);
      const length = quantizeLengths ? Math.max(snap, snapBeat(n.length, snap)) : n.length;
      return { ...n, start, length };
    });
    commit(next, undefined, 'Quantize');
  };

  const humanize = () => {
    if (!clip) return;
    const next = updateSelected((n) => ({
      ...n,
      start: clamp(n.start + (Math.random() - 0.5) * 0.04, 0, clipLength - n.length),
      velocity: clamp(n.velocity + (Math.random() - 0.5) * 0.24, 0.05, 1),
    }));
    commit(next, undefined, 'Humanize');
  };

  const legato = () => {
    if (!clip) return;
    const current = notesRef.current;
    const sel = selectedRef.current;
    let target = sel.size ? current.filter((n) => sel.has(n.id)) : current;
    if (!target.length) target = current;
    if (!target.length) return;
    const targetIds = new Set(target.map((n) => n.id));
    const sorted = [...target].sort((a, b) => a.start - b.start);
    const lenById = new Map<string, number>();
    for (let i = 0; i < sorted.length; i++) {
      const n = sorted[i];
      const nextStart = i + 1 < sorted.length ? sorted[i + 1].start : clipLength;
      const len = Math.max(MIN_LEN, Math.min(clipLength - n.start, nextStart - n.start));
      lenById.set(n.id, len);
    }
    const next = current.map((n) => (targetIds.has(n.id) ? { ...n, length: lenById.get(n.id) || n.length } : n));
    commit(next, undefined, 'Legato');
  };

  const transpose = (semitones: number) => {
    if (!clip) return;
    const next = updateSelected((n) => {
      let pitch = clamp(n.pitch + semitones, PITCH_MIN, PITCH_MAX);
      if (scaleLock) pitch = nearestInScale(pitch, keyRoot, scaleId);
      return { ...n, pitch };
    });
    commit(next, undefined, `Transpose ${semitones > 0 ? '+' : ''}${semitones}`);
  };

  const velocityScale = (factor: number) => {
    const next = updateSelected((n) => ({ ...n, velocity: clamp(n.velocity * factor, 0.05, 1) }));
    commit(next, undefined, `Velocity ×${factor}`);
  };

  const strum = () => {
    if (!clip) return;
    const picked = targetNotes(notesRef.current).slice().sort((a, b) => a.pitch - b.pitch || a.start - b.start);
    if (picked.length < 2) return;
    const shiftById = new Map<string, number>();
    picked.forEach((n, i) => shiftById.set(n.id, i * 0.04));
    const next = notesRef.current.map((n) => {
      const shift = shiftById.get(n.id);
      return shift === undefined ? n : { ...n, start: clamp(n.start + shift, 0, clipLength - n.length) };
    });
    commit(next, undefined, 'Strum');
  };

  const reverseSelected = () => {
    if (!clip) return;
    const picked = targetNotes(notesRef.current);
    if (!picked.length) return;
    const spanStart = Math.min(...picked.map((n) => n.start));
    const spanEnd = Math.max(...picked.map((n) => n.start + n.length));
    const ids = new Set(picked.map((n) => n.id));
    const next = notesRef.current.map((n) => {
      if (!ids.has(n.id)) return n;
      return { ...n, start: clamp(spanStart + (spanEnd - (n.start + n.length)), 0, clipLength - n.length) };
    });
    commit(next, undefined, 'Reverse notes');
  };

  const duplicateSelected = () => {
    if (!clip) return;
    const picked = targetNotes(notesRef.current);
    if (!picked.length) return;
    const spanStart = Math.min(...picked.map((n) => n.start));
    const spanEnd = Math.max(...picked.map((n) => n.start + n.length));
    const spanLen = Math.max(MIN_LEN, spanEnd - spanStart);
    const dups: MPNote[] = [];
    for (const n of picked) {
      const start = n.start + spanLen;
      if (start >= clipLength - 0.001) continue;
      dups.push({ ...n, id: mpUid('n'), start: clamp(start, 0, clipLength - MIN_LEN), length: clamp(n.length, MIN_LEN, clipLength - start) });
    }
    if (!dups.length) return;
    commit([...notesRef.current, ...dups], dups.map((n) => n.id), 'Duplicate notes');
  };

  const arpeggiate = () => {
    if (!clip) return;
    const sel = selectedRef.current;
    const picked = sel.size ? notesRef.current.filter((n) => sel.has(n.id)) : notesRef.current;
    if (!picked.length) return;
    const pitchesAsc = [...new Set(picked.map((n) => n.pitch))].sort((a, b) => a - b);
    if (!pitchesAsc.length) return;
    const step = snap > 0 ? Math.max(0.0625, snap) : 0.25;
    const spanStart = Math.min(...picked.map((n) => n.start));
    const spanEnd = Math.min(clipLength, Math.max(...picked.map((n) => n.start + n.length)));
    const span = Math.max(step, spanEnd - spanStart);
    let seq: number[];
    if (arpDir === 'down') seq = [...pitchesAsc].reverse();
    else if (arpDir === 'updown') {
      const up = pitchesAsc;
      const down = [...pitchesAsc].reverse().slice(1, -1);
      seq = [...up, ...down];
    } else seq = pitchesAsc;
    const count = Math.max(1, Math.min(128, Math.floor(span / step)));
    const arpNotes: MPNote[] = [];
    for (let i = 0; i < count; i++) {
      const start = spanStart + i * step;
      if (start >= clipLength - 0.001) break;
      let pitch = seq[i % seq.length];
      if (scaleLock) pitch = nearestInScale(pitch, keyRoot, scaleId);
      arpNotes.push({ id: mpUid('n'), pitch, start, length: Math.max(MIN_LEN, Math.min(step * 0.9, clipLength - start)), velocity: picked[0].velocity });
    }
    const pickedIds = new Set(picked.map((n) => n.id));
    const next = [...notesRef.current.filter((n) => !pickedIds.has(n.id)), ...arpNotes];
    commit(next, arpNotes.map((n) => n.id), 'Arpeggiate');
  };

  const insertChord = (intervals: number[]) => {
    if (!clip) return;
    const baseBeatRaw = lastGridRef.current.beat;
    const beat = clamp(snap > 0 ? snapBeat(baseBeatRaw, snap) : baseBeatRaw, 0, clipLength - MIN_LEN);
    let root = lastGridRef.current.pitch;
    if (scaleLock) root = nearestInScale(root, keyRoot, scaleId);
    const chordLen = clamp(snap > 0 ? Math.max(snap, 0.5) : 1, MIN_LEN, clipLength - beat);
    const chordNotes: MPNote[] = intervals.map((iv, i) => {
      let pitch = clamp(root + iv, PITCH_MIN, PITCH_MAX);
      if (scaleLock) {
        // Keep chord voicings faithful to the chord type; only the root snaps to the scale.
        pitch = clamp(root + iv, PITCH_MIN, PITCH_MAX);
        void i;
      }
      return { id: mpUid('n'), pitch, start: beat, length: chordLen, velocity: 0.78 };
    });
    onPreview(root, 0.8);
    commit([...notesRef.current, ...chordNotes], chordNotes.map((n) => n.id), 'Insert chord');
  };

  const randomize = () => {
    if (!clip) return;
    const steps = MP_SCALES[scaleId]?.steps || MP_SCALES.minor.steps;
    const barLen = Math.min(clipLength, barBeats);
    const step = snap > 0 ? Math.min(0.5, Math.max(0.125, snap)) : 0.25;
    const totalSteps = Math.max(2, Math.floor(barLen / step));
    const baseOctave = clamp(nearestInScale(lastGridRef.current.pitch, keyRoot, scaleId), 48, 72);
    const pattern: MPNote[] = [];
    let idx = 0;
    for (let i = 0; i < totalSteps; i++) {
      // 65% density on 16ths, always place the first note.
      if (i !== 0 && Math.random() > 0.65) continue;
      const deg = steps[Math.floor(Math.random() * steps.length)];
      const octaveJump = Math.random() < 0.22 ? 12 : 0;
      const pitch = clamp(nearestInScale(baseOctave + deg + octaveJump, keyRoot, scaleId), PITCH_MIN, PITCH_MAX);
      const lenSteps = Math.random() < 0.2 ? 2 : 1;
      pattern.push({
        id: mpUid('n'),
        pitch,
        start: i * step,
        length: Math.max(MIN_LEN, Math.min(step * lenSteps * 0.9, barLen - i * step)),
        velocity: 0.62 + Math.round(Math.random() * 30) / 100,
      });
      idx++;
      if (idx > 96) break;
    }
    onPreview(pattern[0]?.pitch ?? baseOctave, 0.8);
    commit(pattern, pattern.map((n) => n.id), 'Randomize 1 bar');
  };

  const clearAll = () => {
    if (!clip) return;
    commit([], [], 'Clear notes');
  };

  const selectAll = () => {
    const ids = notesRef.current.map((n) => n.id);
    const s = new Set(ids);
    selectedRef.current = s;
    setSelected(s);
  };

  // ---------- Keyboard shortcuts ----------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!clip || !clipIsMidi) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key;
      if (mod && key.toLowerCase() === 'a') { e.preventDefault(); selectAll(); return; }
      if (mod && key.toLowerCase() === 'c') { e.preventDefault(); copySelected(); return; }
      if (mod && key.toLowerCase() === 'v') { e.preventDefault(); pasteClipboard(); return; }
      if (mod && key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); return; }
      if (key === 'Delete' || key === 'Backspace') { e.preventDefault(); deleteSelected(); return; }
      if (key === 'Escape') { const s = new Set<string>(); selectedRef.current = s; setSelected(s); return; }
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key)) return;
      const sel = selectedRef.current;
      if (!sel.size) return;
      e.preventDefault();
      const unit = snap > 0 ? snap : 0.25;
      const cur = notesRef.current;
      let next = cur;
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        const v = key === 'ArrowUp' ? 1 : -1;
        if (e.altKey) {
          const delta = v * unit;
          next = cur.map((n) => (sel.has(n.id) ? { ...n, length: clamp(n.length + delta, MIN_LEN, clipLength - n.start) } : n));
        } else {
          const semis = e.shiftKey ? v * 12 : v;
          next = cur.map((n) => {
            if (!sel.has(n.id)) return n;
            let pitch = clamp(n.pitch + semis, PITCH_MIN, PITCH_MAX);
            if (scaleLock) pitch = nearestInScale(pitch, keyRoot, scaleId);
            return { ...n, pitch };
          });
        }
      } else {
        const v = key === 'ArrowRight' ? 1 : -1;
        if (e.altKey) {
          const delta = v * unit;
          next = cur.map((n) => (sel.has(n.id) ? { ...n, length: clamp(n.length + delta, MIN_LEN, clipLength - n.start) } : n));
        } else {
          const picked = cur.filter((n) => sel.has(n.id));
          if (!picked.length) return;
          const delta = v * (e.shiftKey ? unit : unit) * (e.shiftKey ? 1 : 1);
          const minStart = Math.min(...picked.map((n) => n.start));
          const maxEnd = Math.max(...picked.map((n) => n.start + n.length));
          const clampedDelta = delta > 0 ? Math.min(delta, clipLength - maxEnd) : Math.max(delta, -minStart);
          next = cur.map((n) => (sel.has(n.id) ? { ...n, start: clamp(n.start + clampedDelta, 0, clipLength - n.length) } : n));
        }
      }
      const picked = next.filter((n) => sel.has(n.id));
      commit(next);
      const lead = picked[0];
      if (lead && lastPitchPreviewRef.current !== lead.pitch) {
        lastPitchPreviewRef.current = lead.pitch;
        onPreview(lead.pitch, lead.velocity);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clip, clipIsMidi, clipLength, commit, copySelected, deleteSelected, duplicateSelected, keyRoot, onPreview, pasteClipboard, scaleId, scaleLock, snap]);

  // ---------- Render helpers ----------

  const selectedSingle = useMemo(() => {
    if (selected.size !== 1) return null;
    const id = [...selected][0];
    return notes.find((n) => n.id === id) || null;
  }, [notes, selected]);

  const onScroll = () => {
    const left = scrollRef.current?.scrollLeft || 0;
    if (laneShiftRef.current) laneShiftRef.current.style.transform = `translateX(${-left}px)`;
    if (rulerShiftRef.current) rulerShiftRef.current.style.transform = `translateX(${-left}px)`;
  };

  const rulerMarks = useMemo(() => {
    const marks: { beat: number; bar: number; major: boolean }[] = [];
    const total = clip?.lengthBeats || 4;
    const step = barBeats >= 1 ? Math.min(1, barBeats / 4) : barBeats;
    for (let b = 0; b < total - 0.0001; b += step) {
      const barIndex = Math.round(b / barBeats);
      const isBar = Math.abs(b / barBeats - Math.round(b / barBeats)) < 0.001;
      marks.push({ beat: b, bar: barIndex + 1, major: isBar });
    }
    return marks;
  }, [clip?.lengthBeats, barBeats]);

  const playheadRel = clip && playing ? playheadBeat - clip.startBeat : -1;

  if (!clip) {
    return (
      <div className="mpr-root mpr-empty">
        <div className="mpr-empty-icon">🎹</div>
        <div className="mpr-empty-title">Piano Roll</div>
        <div className="mpr-empty-text">Select a MIDI clip in a workspace, then click <strong>Piano Roll</strong> to edit its notes here.</div>
      </div>
    );
  }

  if (clip.kind !== 'midi') {
    return (
      <div className="mpr-root mpr-empty">
        <div className="mpr-empty-icon">🎚</div>
        <div className="mpr-empty-title">Piano Roll</div>
        <div className="mpr-empty-text">“{clip.name}” is an audio clip. Piano Roll edits MIDI clips only.</div>
        <button className="mpr-btn" onClick={onClose}>Close</button>
      </div>
    );
  }

  const hasSelection = selected.size > 0;
  const scaleOptions = Object.entries(MP_SCALES);

  return (
    <div className="mpr-root" onMouseDown={(e) => e.stopPropagation()}>
      <div className="mpr-head">
        <div className="mpr-title">
          <span className="mpr-title-dot" style={{ background: track?.color || '#ff2333' }} />
          <span className="mpr-title-name">Piano Roll</span>
          <span className="mpr-title-clip">{clip.name}{clip.patternName ? ` · ${clip.patternName}` : ''}</span>
          <span className="mpr-title-meta">{notes.length} note{notes.length === 1 ? '' : 's'} · {clip.lengthBeats} beats · {bpm} BPM · {timeSignature}</span>
        </div>
        <div className="mpr-keyinfo" title="Estimated from the notes in this clip, weighted by length and velocity.">
          {suggestion ? (
            <>Suggested key: <strong>{NOTE_NAMES[suggestion.root]} {MP_SCALES[suggestion.scaleId]?.label || suggestion.scaleId}</strong> · {Math.round(suggestion.pct * 100)}% in scale</>
          ) : (
            <>Suggested key: add notes to analyze</>
          )}
        </div>
        <button className="mpr-close" onClick={onClose} title="Close Piano Roll">✕</button>
      </div>

      <div className="mpr-toolbar">
        <span className="mpr-group">
          <label className="mpr-mini-label">Snap</label>
          <select className="mpr-select" value={snap} onChange={(e) => setSnap(Number(e.target.value))}>
            {MP_SNAP_OPTIONS.filter((o) => o.value <= 2).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </span>
        <span className="mpr-group">
          <label className="mpr-mini-label">Grid key</label>
          <select className="mpr-select" value={keyRoot} onChange={(e) => setKeyRoot(Number(e.target.value))}>
            {NOTE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}
          </select>
          <select className="mpr-select" value={scaleId} onChange={(e) => setScaleId(e.target.value)}>
            {scaleOptions.map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}
          </select>
          {suggestion && (
            <button className="mpr-btn mpr-btn-ghost" title="Use the suggested key for grid highlighting and scale lock" onClick={() => { setKeyRoot(suggestion.root); setScaleId(suggestion.scaleId); }}>
              Use suggested
            </button>
          )}
        </span>
        <label className="mpr-check" title="New notes, transposes and randomize stay inside the selected scale">
          <input type="checkbox" checked={scaleLock} onChange={(e) => setScaleLock(e.target.checked)} /> Scale lock
        </label>
        <span className="mpr-group">
          <button className="mpr-btn" onClick={quantize} disabled={snap <= 0} title={hasSelection ? 'Quantize selected notes' : 'Quantize all notes'}>Quantize</button>
          <label className="mpr-check mpr-check-inline" title="Also quantize note lengths">
            <input type="checkbox" checked={quantizeLengths} onChange={(e) => setQuantizeLengths(e.target.checked)} /> lengths
          </label>
          <button className="mpr-btn" onClick={humanize} title="Small random timing and velocity changes">Humanize</button>
          <button className="mpr-btn" onClick={legato} title="Extend notes to meet the next note">Legato</button>
        </span>
        <span className="mpr-group">
          <span className="mpr-mini-label">Transpose</span>
          <button className="mpr-btn" onClick={() => transpose(-12)}>−12</button>
          <button className="mpr-btn" onClick={() => transpose(12)}>+12</button>
        </span>
        <span className="mpr-group">
          <span className="mpr-mini-label">Velocity</span>
          <button className="mpr-btn" onClick={() => velocityScale(0.8)} title="Scale velocity by 0.8">×0.8</button>
          <button className="mpr-btn" onClick={() => velocityScale(1.1)} title="Scale velocity by 1.1">×1.1</button>
        </span>
        <span className="mpr-group">
          <button className="mpr-btn" onClick={duplicateSelected} title="Copy selected notes one span later (Ctrl+D)">Duplicate</button>
          <button className="mpr-btn" onClick={selectAll} title="Select all notes (Ctrl+A)">Select all</button>
          <button className="mpr-btn" onClick={clearAll} disabled={!notes.length}>Clear</button>
        </span>
        <span className="mpr-group">
          <select className="mpr-select" value={arpDir} onChange={(e) => setArpDir(e.target.value as 'up' | 'down' | 'updown')} title="Arpeggio direction">
            <option value="up">Up</option>
            <option value="down">Down</option>
            <option value="updown">Up/Down</option>
          </select>
          <button className="mpr-btn" onClick={arpeggiate} title="Turn selected notes into an arpeggio">Arpeggio</button>
          <button className="mpr-btn" onClick={strum} title="Offset selected notes by 0.04 beats each">Strum</button>
          <button className="mpr-btn" onClick={reverseSelected} title="Mirror selected notes in time">Reverse</button>
          <button className="mpr-btn" onClick={randomize} title="Replace notes with a random 1-bar pattern in the grid scale">Randomize 1 bar</button>
        </span>
        <span className="mpr-group">
          <span className="mpr-mini-label">Chord</span>
          {CHORD_TYPES.map((c) => (
            <button key={c.id} className="mpr-btn" onClick={() => insertChord(c.intervals)} title={`Insert ${c.label} chord at the last clicked grid cell`}>{c.label}</button>
          ))}
        </span>
        <span className="mpr-group mpr-zoom">
          <button className="mpr-btn" onClick={() => setZoom((z) => clamp(z - 8, 24, 140))} title="Zoom out">Zoom −</button>
          <button className="mpr-btn" onClick={() => setZoom((z) => clamp(z + 8, 24, 140))} title="Zoom in">Zoom +</button>
        </span>
      </div>

      <div className="mpr-ruler-wrap">
        <div className="mpr-ruler-shift" ref={rulerShiftRef}>
          <div className="mpr-ruler-inner" style={{ width: KEY_W + gridW, paddingLeft: KEY_W }}>
            <div className="mpr-ruler" style={{ width: gridW }} onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const beat = clamp((e.clientX - rect.left) / px, 0, clipLength);
              onSeek?.(clip.startBeat + (snap > 0 ? snapBeat(beat, snap) : beat));
            }}>
              {rulerMarks.map((m) => (
                <div key={m.beat} className={`mpr-ruler-mark ${m.major ? 'major' : ''}`} style={{ left: m.beat * px }}>
                  {m.major ? m.bar : (m.beat % 1 === 0 ? Math.floor(m.beat) + 1 : '')}
                </div>
              ))}
              {marquee && null}
            </div>
          </div>
        </div>
      </div>

      <div className="mpr-scroll" ref={scrollRef} onScroll={onScroll}>
        <div className="mpr-body-row" style={{ width: KEY_W + gridW, height: ROWS * ROW_H }}>
          <div className="mpr-keys" style={{ width: KEY_W }}>
            {Array.from({ length: ROWS }, (_, i) => {
              const pitch = PITCH_MAX - i;
              const pc = pitch % 12;
              const black = BLACK_CLASSES.has(pc);
              const isC = pc === 0;
              const inKey = isInScale(pitch, keyRoot, scaleId);
              return (
                <button
                  key={pitch}
                  type="button"
                  className={`mpr-key ${black ? 'black' : 'white'} ${isC ? 'is-c' : ''} ${inKey ? 'in-key' : ''}`}
                  style={{ height: ROW_H }}
                  onPointerDown={(e) => { e.preventDefault(); onPreview(pitch, 0.85); lastGridRef.current = { ...lastGridRef.current, pitch }; if (e.altKey) insertChord([0, 4, 7]); }}
                  title={noteName(pitch)}
                >
                  {isC ? `C${Math.floor(pitch / 12) - 1}` : ''}
                </button>
              );
            })}
          </div>

          <div
            className="mpr-grid"
            ref={gridRef}
            data-clip-id={clip.id}
            style={{
              width: gridW,
              height: ROWS * ROW_H,
              ['--mpr-px' as any]: `${px}px`,
              ['--mpr-bar' as any]: `${px * barBeats}px`,
            }}
            onPointerDown={onGridPointerDown}
            onDoubleClick={onGridDoubleClick}
            onContextMenu={(e) => e.preventDefault()}
          >
            <div className="mpr-rows">
              {Array.from({ length: ROWS }, (_, i) => {
                const pitch = PITCH_MAX - i;
                const pc = pitch % 12;
                const black = BLACK_CLASSES.has(pc);
                const inKey = isInScale(pitch, keyRoot, scaleId);
                return (
                  <div
                    key={pitch}
                    className={`mpr-row ${black ? 'black' : ''} ${inKey ? 'in-key' : 'out-key'} ${(pitch - keyRoot + 12) % 12 === 0 ? 'root' : ''}`}
                    style={{ top: i * ROW_H, height: ROW_H }}
                  />
                );
              })}
            </div>
            <div className="mpr-beats" />
            <div className="mpr-notes">
              {notes.map((n) => {
                if (n.start >= clipLength) return null;
                const isSel = selected.has(n.id);
                const left = n.start * px;
                const width = Math.max(5, Math.min(n.length, clipLength - n.start) * px);
                const top = (PITCH_MAX - clamp(n.pitch, PITCH_MIN, PITCH_MAX)) * ROW_H + 1;
                const hue = 350 - clamp(n.velocity, 0, 1) * 22;
                return (
                  <div
                    key={n.id}
                    data-note-id={n.id}
                    className={`mpr-note ${isSel ? 'selected' : ''} ${scaleLock && !isInScale(n.pitch, keyRoot, scaleId) ? 'off-key' : ''}`}
                    style={{
                      left,
                      top,
                      width,
                      height: ROW_H - 2,
                      background: track ? `linear-gradient(180deg, ${n.velocity > 0.8 ? '#ff5662' : n.velocity > 0.55 ? '#ff3b49' : '#c92432'}, ${track.color}22)` : undefined,
                      opacity: clamp(0.55 + n.velocity * 0.45, 0.55, 1),
                      ['--mpr-hue' as any]: hue,
                    }}
                    title={`${noteName(n.pitch)} · start ${n.start.toFixed(2)} · length ${n.length.toFixed(2)} · velocity ${Math.round(n.velocity * 127)}`}
                    onPointerDown={(e) => onNotePointerDown(e, n, 'move')}
                  >
                    {width > 30 && <span className="mpr-note-label">{noteName(n.pitch)}</span>}
                    <span
                      className="mpr-note-handle"
                      title="Drag to resize"
                      onPointerDown={(e) => onNotePointerDown(e, n, 'resize')}
                    />
                  </div>
                );
              })}
            </div>
            {marquee && (
              <div
                className="mpr-marquee"
                style={{
                  left: Math.min(marquee.x1, marquee.x2),
                  top: Math.min(marquee.y1, marquee.y2),
                  width: Math.abs(marquee.x2 - marquee.x1),
                  height: Math.abs(marquee.y2 - marquee.y1),
                }}
              />
            )}
            {playheadRel >= 0 && playheadRel <= clipLength && (
              <div className="mpr-playhead" style={{ left: playheadRel * px }} />
            )}
          </div>
        </div>
      </div>

      <div className="mpr-lane-outer">
        <div className="mpr-lane-gutter" style={{ width: KEY_W }}>
          <div className="mpr-lane-title">Velocity</div>
          <div className="mpr-lane-sub">127</div>
          <div className="mpr-lane-sub">0</div>
        </div>
        <div className="mpr-lane-view">
          <div className="mpr-lane-shift" ref={laneShiftRef}>
            <div
              className="mpr-lane"
              style={{
                width: gridW,
                height: LANE_H,
                ['--mpr-px' as any]: `${px}px`,
                ['--mpr-bar' as any]: `${px * barBeats}px`,
              }}
              onPointerDown={onLanePointerDown}
            >
              <div className="mpr-lane-grid" />
              {notes.map((n) => {
                if (n.start >= clipLength) return null;
                const left = n.start * px;
                const h = Math.max(3, clamp(n.velocity, 0, 1) * (LANE_H - 8));
                const isSel = selected.has(n.id);
                return (
                  <div
                    key={n.id}
                    data-note-id={n.id}
                    className={`mpr-vel ${isSel ? 'selected' : ''}`}
                    style={{ left, height: h, bottom: 4, width: Math.max(5, Math.min(18, Math.max(6, n.length * px - 2))) }}
                    title={`Velocity ${Math.round(n.velocity * 127)} — drag up or down`}
                  >
                    <span className="mpr-vel-cap" />
                  </div>
                );
              })}
              {playheadRel >= 0 && playheadRel <= clipLength && (
                <div className="mpr-lane-playhead" style={{ left: playheadRel * px }} />
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="mpr-footer">
        <div className="mpr-inspector">
          {selectedSingle ? (
            <>
              <span className="mpr-mini-label">Note</span>
              <label className="mpr-field">Pitch
                <input
                  type="number"
                  min={PITCH_MIN}
                  max={PITCH_MAX}
                  value={selectedSingle.pitch}
                  onChange={(e) => {
                    const p = clamp(Math.round(Number(e.target.value) || 60), PITCH_MIN, PITCH_MAX);
                    commit(notesRef.current.map((n) => (n.id === selectedSingle.id ? { ...n, pitch: p } : n)));
                    onPreview(p, selectedSingle.velocity);
                  }}
                />
                <span className="mpr-field-sub">{noteName(selectedSingle.pitch)}</span>
              </label>
              <label className="mpr-field">Start
                <input
                  type="number"
                  step={0.05}
                  min={0}
                  max={clipLength}
                  value={Number(selectedSingle.start.toFixed(3))}
                  onChange={(e) => {
                    const st = clamp(Number(e.target.value) || 0, 0, clipLength - MIN_LEN);
                    commit(notesRef.current.map((n) => (n.id === selectedSingle.id ? { ...n, start: st } : n)));
                  }}
                />
              </label>
              <label className="mpr-field">Length
                <input
                  type="number"
                  step={0.05}
                  min={MIN_LEN}
                  max={clipLength}
                  value={Number(selectedSingle.length.toFixed(3))}
                  onChange={(e) => {
                    const len = clamp(Number(e.target.value) || 0.25, MIN_LEN, clipLength - selectedSingle.start);
                    commit(notesRef.current.map((n) => (n.id === selectedSingle.id ? { ...n, length: len } : n)));
                  }}
                />
              </label>
              <label className="mpr-field">Velocity
                <input
                  type="range"
                  min={1}
                  max={127}
                  value={Math.round(selectedSingle.velocity * 127)}
                  onChange={(e) => {
                    const v = Number(e.target.value) / 127;
                    commit(notesRef.current.map((n) => (n.id === selectedSingle.id ? { ...n, velocity: v } : n)));
                  }}
                />
                <span className="mpr-field-sub">{Math.round(selectedSingle.velocity * 127)}</span>
              </label>
            </>
          ) : hasSelection ? (
            <span className="mpr-hint"><strong>{selected.size} notes selected.</strong> Drag to move, drag the right edge to resize, or edit velocity in the lane below.</span>
          ) : (
            <span className="mpr-hint">Click the grid to add a note and drag to set its length. Drag notes to move them. Shift+drag empty space selects several notes.</span>
          )}
        </div>
        <div className="mpr-shortcuts" title="Keyboard shortcuts">
          ↑↓ transpose · Shift+↑↓ octave · ←→ move · Alt+arrows length · Del delete · Ctrl+C/V/D · Ctrl+A
        </div>
      </div>
    </div>
  );
}
