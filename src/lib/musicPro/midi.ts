// MODUS Music Studio Pro — Standard MIDI File (SMF) read and write.
// Export: format 1 SMF, 480 PPQ, one conductor track plus one track per MIDI track.
// Import: format 0 and format 1, PPQ timing, running status, note on/off, tempo,
// time signature and track name meta events. SMPTE timing and format 2 are rejected
// with a clear error. All note times are converted to beats relative to the clip.

import {
  MP_COLORS, beatsPerBar, makeTrack, mpUid,
  type MPClip, type MPNote, type MPProject, type MPTrack,
} from './types';

const PPQ = 480;

// ---------- Writing ----------

type RawEvent = { tick: number; prio: number; data: number[] };

function vlq(value: number): number[] {
  let n = Math.max(0, Math.floor(value));
  const out = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
}

function asciiBytes(text: string): number[] {
  const bytes = new TextEncoder().encode(text);
  return Array.from(bytes);
}

function be32(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

function encodeTrack(events: RawEvent[]): number[] {
  const sorted = [...events].sort((a, b) => a.tick - b.tick || a.prio - b.prio);
  const body: number[] = [];
  let last = 0;
  for (const e of sorted) {
    const tick = Math.max(0, Math.round(e.tick));
    body.push(...vlq(tick - last), ...e.data);
    last = tick;
  }
  body.push(...vlq(0), 0xff, 0x2f, 0x00);
  return [...asciiBytes('MTrk'), ...be32(body.length), ...body];
}

function clampMidi(v: number): number {
  return Math.max(0, Math.min(127, Math.round(v)));
}

function metaText(type: number, text: string): number[] {
  const bytes = asciiBytes(text);
  return [0xff, type, ...vlq(bytes.length), ...bytes];
}

/**
 * Export the arrangement to a type 1 Standard MIDI File.
 * Only MIDI clips on the arrangement timeline are written (session clips, muted clips
 * and audio clips are skipped). Drum tracks are written on MIDI channel 10.
 */
export function exportMidiFile(project: MPProject): Uint8Array {
  const bpm = Math.max(30, Math.min(300, Number(project.bpm) || 120));
  const usPerQuarter = Math.max(1, Math.round(60000000 / bpm));
  const tempoEv: RawEvent[] = [
    { tick: 0, prio: 0, data: metaText(0x03, String(project.name || 'MODUS Production').slice(0, 100)) },
    { tick: 0, prio: 1, data: [0xff, 0x51, 0x03, (usPerQuarter >> 16) & 0xff, (usPerQuarter >> 8) & 0xff, usPerQuarter & 0xff] },
    {
      tick: 0, prio: 2,
      data: [
        0xff, 0x58, 0x04,
        Math.max(1, Math.min(255, Math.round(project.timeSignatureNumerator || 4))),
        Math.max(0, Math.min(7, Math.round(Math.log2(Math.max(1, project.timeSignatureDenominator || 4))))),
        24, 8,
      ],
    },
  ];
  const markers = [...(project.markers || [])].sort((a, b) => a.beat - b.beat);
  let markerPrio = 3;
  for (const m of markers) {
    if (!m || typeof m.name !== 'string') continue;
    tempoEv.push({ tick: Math.max(0, Math.round((Number(m.beat) || 0) * PPQ)), prio: markerPrio++, data: metaText(0x06, m.name.slice(0, 120)) });
  }

  // Assign non-drum tracks to channels 1-9 and 11-16, round robin. Drums use channel 10.
  const melodicChannels = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];
  let melodicNext = 0;
  const contentTracks: number[][] = [];

  for (const track of project.tracks) {
    const clips = project.clips.filter((c) =>
      c.trackId === track.id && c.kind === 'midi' && !c.muted && (c.sessionSlot === null || c.sessionSlot === undefined));
    if (!clips.length) continue;
    const isDrum = track.kind === 'drum';
    const channel = isDrum ? 9 : melodicChannels[melodicNext++ % melodicChannels.length];
    const events: RawEvent[] = [
      { tick: 0, prio: 0, data: metaText(0x03, String(track.name || 'Track').slice(0, 100)) },
    ];
    let noteCount = 0;
    for (const clip of clips) {
      const clipStart = Math.max(0, Number(clip.startBeat) || 0);
      const clipLen = Math.max(0.01, Number(clip.lengthBeats) || 0.25);
      for (const n of clip.notes || []) {
        if (!n || !Number.isFinite(Number(n.pitch))) continue;
        const relStart = Number(n.start) || 0;
        if (relStart < 0 || relStart >= clipLen) continue;
        const relLen = Math.max(0.01, Math.min(Number(n.length) || 0.25, clipLen - relStart));
        const startTick = Math.max(0, Math.round((clipStart + relStart) * PPQ));
        const endTick = Math.max(startTick + 1, Math.round((clipStart + relStart + relLen) * PPQ));
        const pitch = clampMidi(n.pitch);
        const vel = clampMidi((Number(n.velocity) || 0.8) * 127);
        events.push({ tick: startTick, prio: 2, data: [0x90 | channel, pitch, Math.max(1, vel)] });
        events.push({ tick: endTick, prio: 0, data: [0x80 | channel, pitch, 0] });
        noteCount++;
      }
    }
    if (noteCount > 0) contentTracks.push(encodeTrack(events));
  }

  const conductor = encodeTrack(tempoEv);
  const allTracks = [conductor, ...contentTracks];
  const header = [
    ...asciiBytes('MThd'), 0, 0, 0, 6,
    0, 1, // format 1
    (allTracks.length >> 8) & 0xff, allTracks.length & 0xff,
    (PPQ >> 8) & 0xff, PPQ & 0xff,
  ];
  const flat: number[] = [];
  for (const t of allTracks) for (const b of t) flat.push(b);
  const out = new Uint8Array(header.length + flat.length);
  out.set(header, 0);
  out.set(flat, header.length);
  return out;
}

// ---------- Reading ----------

export type ParsedMidiTrack = {
  name: string;
  /** MIDI channel 1-16 (channel 10 is the drum channel). */
  channel: number;
  notes: MPNote[];
  lengthBeats: number;
};

export type ParsedMidi = {
  format: number;
  ppq: number;
  bpm: number | null;
  timeSignature: [number, number] | null;
  tracks: ParsedMidiTrack[];
};

function readU32(bytes: Uint8Array, pos: number): number {
  return ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
}

function readU16(bytes: Uint8Array, pos: number): number {
  return (bytes[pos] << 8) | bytes[pos + 1];
}

function chunkText(bytes: Uint8Array, pos: number): string {
  return String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
}

/**
 * Parse a Standard MIDI File from an ArrayBuffer or Uint8Array.
 * Throws descriptive errors for invalid, truncated, SMPTE-timed or format 2 files.
 */
export function parseMidiFile(data: ArrayBuffer | Uint8Array): ParsedMidi {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.length < 14) throw new Error('The MIDI file is too short to contain a header.');
  if (chunkText(bytes, 0) !== 'MThd') throw new Error('This is not a Standard MIDI File (missing MThd header).');
  const headerLen = readU32(bytes, 4);
  if (headerLen < 6 || 8 + headerLen > bytes.length) throw new Error('The MIDI header is truncated or damaged.');
  const format = readU16(bytes, 8);
  const declaredTracks = readU16(bytes, 10);
  const division = readU16(bytes, 12);
  if (format !== 0 && format !== 1) {
    throw new Error(format === 2 ? 'MIDI format 2 (independent sequences) is not supported. Export a format 0 or 1 file instead.' : `MIDI format ${format} is not supported.`);
  }
  if (division & 0x8000) throw new Error('SMPTE time division is not supported. Use a PPQ (ticks per quarter note) MIDI file.');
  const ppq = division & 0x7fff;
  if (ppq <= 0) throw new Error('The MIDI file has an invalid PPQ resolution.');

  let bpm: number | null = null;
  let timeSignature: [number, number] | null = null;
  const tracks: ParsedMidiTrack[] = [];
  let pos = 8 + headerLen;
  let chunksRead = 0;

  const readVlq = (end: number): number => {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      if (pos >= end) throw new Error('The MIDI file ends inside a variable-length value.');
      const b = bytes[pos++];
      value = (value << 7) | (b & 0x7f);
      if (!(b & 0x80)) return value;
    }
    throw new Error('Invalid MIDI variable-length value (more than 4 bytes).');
  };

  while (pos + 8 <= bytes.length && chunksRead < declaredTracks) {
    const id = chunkText(bytes, pos);
    const len = readU32(bytes, pos + 4);
    const start = pos + 8;
    const end = start + len;
    if (end > bytes.length) {
      if (id === 'MTrk') throw new Error('A MIDI track chunk is truncated.');
      break;
    }
    pos = end;
    chunksRead++;
    if (id !== 'MTrk') continue; // skip unknown chunks safely

    // ----- Parse one track chunk -----
    let p = start;
    let tick = 0;
    let running = 0;
    let name = '';
    let seenChannel = 0;
    const open = new Map<string, { startTick: number; velocity: number; channel: number; pitch: number }[]>();
    const notes: MPNote[] = [];
    let maxTick = 0;

    const readByte = (): number => {
      if (p >= end) throw new Error('A MIDI track chunk ends inside an event.');
      return bytes[p++];
    };
    const readData = (): number => {
      const b = readByte();
      return b; // data bytes are 0-127 in valid files; tolerate bit 7 set in damaged files
    };
    const trackVlq = (): number => {
      let value = 0;
      for (let i = 0; i < 4; i++) {
        const b = readByte();
        value = (value << 7) | (b & 0x7f);
        if (!(b & 0x80)) return value;
      }
      throw new Error('Invalid MIDI variable-length value in a track.');
    };

    let ended = false;
    while (p < end && !ended) {
      tick += trackVlq();
      if (tick > maxTick) maxTick = tick;
      if (p >= end) break;
      let b = bytes[p];
      let status: number;
      if (b & 0x80) {
        status = b;
        p++;
        if (status < 0xf0) running = status;
      } else {
        if (!running) throw new Error('A MIDI track uses running status before any status byte.');
        status = running;
      }

      if (status === 0xff) {
        // Meta event
        const type = readByte();
        const ml = trackVlq();
        const mEnd = p + ml;
        if (mEnd > end) throw new Error('A MIDI meta event is truncated.');
        if (type === 0x2f) {
          ended = true;
          p = mEnd;
          continue;
        }
        if (type === 0x03) {
          name = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(p, mEnd));
        } else if (type === 0x51 && ml === 3) {
          const micros = (bytes[p] << 16) | (bytes[p + 1] << 8) | bytes[p + 2];
          if (micros > 0 && bpm === null) bpm = Math.round((60000000 / micros) * 100) / 100;
        } else if (type === 0x58 && ml >= 2) {
          const num = bytes[p];
          const denPow = bytes[p + 1];
          if (num > 0 && denPow >= 0 && denPow <= 6 && timeSignature === null) {
            timeSignature = [num, Math.pow(2, denPow)];
          }
        }
        p = mEnd;
        continue;
      }
      if (status === 0xf0 || status === 0xf7) {
        // SysEx event: skip length + payload
        const sl = trackVlq();
        p += sl;
        if (p > end) throw new Error('A MIDI SysEx event is truncated.');
        continue;
      }
      if (status >= 0xf0) {
        throw new Error(`Unsupported MIDI system message 0x${status.toString(16)}.`);
      }

      const type = status & 0xf0;
      const channel = (status & 0x0f) + 1; // 1-16
      if (type === 0xc0 || type === 0xd0) {
        readData(); // program change / channel pressure: one data byte
        continue;
      }
      const d1 = readData();
      const d2 = readData();
      if (type === 0x90 && d2 > 0) {
        seenChannel = channel;
        const key = `${channel}:${d1}`;
        const list = open.get(key) || [];
        list.push({ startTick: tick, velocity: Math.max(1, Math.min(127, d2)), channel, pitch: d1 });
        open.set(key, list);
      } else if (type === 0x80 || (type === 0x90 && d2 === 0)) {
        const key = `${channel}:${d1}`;
        const list = open.get(key);
        if (list && list.length) {
          const started = list.shift()!;
          if (!list.length) open.delete(key);
          const lenTicks = Math.max(1, tick - started.startTick);
          seenChannel = started.channel;
          notes.push({
            id: mpUid('n'),
            pitch: Math.max(0, Math.min(127, started.pitch)),
            start: started.startTick / PPQ,
            length: lenTicks / PPQ,
            velocity: started.velocity / 127,
            channel: started.channel,
          });
        }
      }
      // Other channel messages (aftertouch, pitch bend, CC) are skipped; d1 and d2 were read.
    }

    // Close notes that never received a note-off at the last event tick.
    const closeTick = Math.max(maxTick, tick);
    for (const list of open.values()) {
      for (const started of list) {
        const lenTicks = Math.max(1, closeTick - started.startTick);
        notes.push({
          id: mpUid('n'),
          pitch: Math.max(0, Math.min(127, started.pitch)),
          start: started.startTick / PPQ,
          length: lenTicks / PPQ,
          velocity: started.velocity / 127,
          channel: started.channel,
        });
      }
    }
    if (!notes.length) continue;
    notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    const lengthBeats = Math.max(0, ...notes.map((n) => n.start + n.length));
    tracks.push({
      name: name.trim() || `MIDI Track ${tracks.length + 1}`,
      channel: seenChannel || 1,
      notes,
      lengthBeats,
    });
  }

  if (chunksRead === 0) throw new Error('The MIDI file contains no track chunks.');
  return { format, ppq, bpm, timeSignature, tracks };
}

export type ImportMidiOptions = {
  /** Also apply the file tempo and time signature to the project. Default false. */
  applyTempo?: boolean;
};

/**
 * Append parsed MIDI tracks to a project as new MIDI / drum tracks with arrangement clips.
 * Returns a new project object; the input project is not changed.
 */
export function importMidiTracks(project: MPProject, parsed: ParsedMidi, opts: ImportMidiOptions = {}): MPProject {
  const next: MPProject = {
    ...project,
    tracks: [...project.tracks],
    clips: [...project.clips],
    updatedAt: new Date().toISOString(),
  };
  const bar = Math.max(1, beatsPerBar(project));
  let added = 0;
  for (const t of parsed.tracks) {
    if (!t.notes.length) continue;
    const isDrum = t.channel === 10;
    const color = MP_COLORS[(next.tracks.length + added) % MP_COLORS.length];
    const track: MPTrack = makeTrack({
      name: (t.name || `MIDI ${added + 1}`).slice(0, 60),
      kind: isDrum ? 'drum' : 'midi',
      color,
      volumeDb: isDrum ? -6 : -8,
      instrument: isDrum
        ? { engine: 'drum', presetId: 'drum.machine', name: 'MODUS Drum Machine', params: {} }
        : { engine: 'analog', presetId: 'analog.saw_lead', name: 'Analog Saw Lead', params: {} },
    });
    const duration = Math.max(t.lengthBeats, ...t.notes.map((n) => n.start + n.length));
    const lengthBeats = Math.max(bar, Math.ceil((duration - 1e-6) / bar) * bar);
    const notes: MPNote[] = t.notes.map((n) => ({
      id: mpUid('n'),
      pitch: Math.max(0, Math.min(127, Math.round(n.pitch))),
      start: Math.max(0, n.start),
      length: Math.max(0.01, n.length),
      velocity: Math.max(0.01, Math.min(1, n.velocity)),
      channel: n.channel,
    }));
    const clip: MPClip = {
      id: mpUid('clp'),
      trackId: track.id,
      name: t.name.slice(0, 60) || `MIDI ${added + 1}`,
      kind: 'midi',
      startBeat: 0,
      lengthBeats,
      notes,
      patternId: null,
      sessionSlot: null,
    };
    next.tracks.push(track);
    next.clips.push(clip);
    added++;
  }
  if (opts.applyTempo) {
    if (parsed.bpm !== null && Number.isFinite(parsed.bpm)) {
      next.bpm = Math.max(30, Math.min(300, parsed.bpm));
    }
    if (parsed.timeSignature) {
      const [num, den] = parsed.timeSignature;
      if (num >= 1 && num <= 16 && [2, 4, 8, 16].includes(den)) {
        next.timeSignatureNumerator = num;
        next.timeSignatureDenominator = den;
      }
    }
  }
  return next;
}
