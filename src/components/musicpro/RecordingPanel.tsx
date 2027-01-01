// MODUS Music Studio Pro — Recording panel.
// Audio recording captures the microphone with MediaRecorder and saves a real
// audio clip. MIDI recording captures the computer keyboard into a real MIDI clip.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleDot, KeyboardMusic, Mic, Square, Info, Trash2 } from 'lucide-react';
import type { MusicProApi } from './shared';
import type { MPNote } from '../../lib/musicPro/types';
import { mpUid, beatsPerBar, snapBeat } from '../../lib/musicPro/types';
import '../../styles/musicpro-recording.css';

const KEY_PITCHES: Record<string, number> = {
  a: 60, w: 61, s: 62, e: 63, d: 64, f: 65, t: 66, g: 67, y: 68, h: 69, u: 70, j: 71, k: 72, o: 73, l: 74, p: 75, ';': 76,
};
const BLACK_KEYS = new Set([1, 3, 6, 8, 10]);
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function noteName(p: number) {
  return `${NOTE_NAMES[((p % 12) + 12) % 12]}${Math.floor(p / 12) - 1}`;
}

export default function RecordingPanel({ api }: { api: MusicProApi }) {
  const project = api.project;
  const selectedTrack = api.selectedTrack;
  const selectedClip = api.selectedClip;
  const midiTrack = selectedTrack && (selectedTrack.kind === 'midi' || selectedTrack.kind === 'drum') ? selectedTrack : null;

  const [midiRec, setMidiRec] = useState(false);
  const [captured, setCaptured] = useState(0);
  const [held, setHeld] = useState<Record<string, number>>({});
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [octaveShift, setOctaveShift] = useState(0);

  const midiRecRef = useRef(false);
  const bufferRef = useRef<MPNote[]>([]);
  const openRef = useRef<Map<string, { pitch: number; startBeat: number; velocity: number }>>(new Map());
  const recordStartRef = useRef(0);
  const octaveRef = useRef(0);
  const debounceTimer = useRef<number | null>(null);
  const [takeCount, setTakeCount] = useState(0);
  octaveRef.current = octaveShift;

  const finishMidiRecording = useCallback(() => {
    if (!midiRecRef.current) return;
    midiRecRef.current = false;
    setMidiRec(false);
    // Close any keys still held.
    const nowBeat = api.engine.getPositionBeat();
    for (const [key, info] of openRef.current) {
      const end = nowBeat >= 0 ? nowBeat : info.startBeat + 0.25;
      bufferRef.current.push({ id: mpUid('n'), pitch: info.pitch, start: Math.max(0, info.startBeat - recordStartRef.current), length: Math.max(0.1, end - info.startBeat), velocity: info.velocity });
      openRef.current.delete(key);
    }
    setHeld({});
    const notes = bufferRef.current.slice().sort((a, b) => a.start - b.start);
    bufferRef.current = [];
    if (!notes.length) {
      setMessage('No MIDI notes were captured. Hold a key while the transport is rolling.');
      return;
    }
    const track = api.selectedTrack && (api.selectedTrack.kind === 'midi' || api.selectedTrack.kind === 'drum') ? api.selectedTrack : null;
    if (!track) {
      setMessage('No MIDI or drum track is selected, so the take was discarded.');
      setError('Select a MIDI or drum track before MIDI recording.');
      return;
    }
    const bar = beatsPerBar(api.project);
    const clipStart = Math.max(0, recordStartRef.current);
    const maxEnd = Math.max(...notes.map((n) => n.start + n.length), 0.5);
    const lengthBeats = Math.max(bar, Math.ceil((maxEnd + 0.25) / bar) * bar);
    const name = `MIDI Take ${takeCount + 1}`;
    const clip = api.addClip({ trackId: track.id, kind: 'midi', name, startBeat: clipStart, lengthBeats, notes: [], sessionSlot: null });
    api.replaceClipNotes(clip.id, notes.map((n) => ({ ...n, start: Math.max(0, n.start) })), 'MIDI recording');
    api.selectClip(clip.id, track.id);
    setTakeCount((c) => c + 1);
    setMessage(`Recorded ${notes.length} notes on "${track.name}" as "${name}" (${lengthBeats} beats at beat ${clipStart.toFixed(2)}).`);
    setError('');
  }, [api, takeCount]);

  const startMidiRecording = useCallback(async () => {
    if (!midiTrack) { setError('Select a MIDI or drum track first.'); setMessage(''); return; }
    setMessage(''); setError('');
    try {
      if (!api.engine.isPlaying()) {
        const from = api.playheadBeat >= 0 ? api.playheadBeat : 0;
        await api.play({ fromBeat: from, mode: 'arrangement' });
        recordStartRef.current = from;
      } else {
        recordStartRef.current = api.engine.getPositionBeat();
      }
      if (api.engine.getPositionBeat() < 0) recordStartRef.current = 0;
      bufferRef.current = [];
      openRef.current.clear();
      midiRecRef.current = true;
      setMidiRec(true);
      setCaptured(0);
    } catch (e: any) {
      setError(String(e?.message || e || 'Could not start playback.'));
    }
  }, [api, midiTrack]);

  // Computer keyboard MIDI capture. Keys are only intercepted while MIDI recording is active
  // and focus is not inside a text field.
  useEffect(() => {
    if (!midiRec) return;
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      const base = KEY_PITCHES[key];
      if (base === undefined) return;
      e.preventDefault();
      if (e.repeat || openRef.current.has(key)) return;
      const pitch = Math.max(0, Math.min(127, base + octaveRef.current * 12));
      const now = api.engine.getPositionBeat();
      const startBeat = now >= 0 ? now : recordStartRef.current;
      openRef.current.set(key, { pitch, startBeat, velocity: 0.85 });
      setHeld((h) => ({ ...h, [pitch]: Date.now() }));
      if (midiTrack) api.previewNote(midiTrack.id, pitch, 0.85);
    };
    const up = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const info = openRef.current.get(key);
      if (!info) return;
      openRef.current.delete(key);
      const now = api.engine.getPositionBeat();
      const end = now >= 0 ? now : info.startBeat + 0.25;
      const note: MPNote = {
        id: mpUid('n'), pitch: info.pitch,
        start: Math.max(0, info.startBeat - recordStartRef.current),
        length: Math.max(0.1, end - info.startBeat), velocity: info.velocity,
      };
      bufferRef.current.push(note);
      setCaptured(bufferRef.current.length);
      setHeld((h) => { const n = { ...h }; delete n[info.pitch]; return n; });
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => { window.removeEventListener('keydown', down, true); window.removeEventListener('keyup', up, true); };
  }, [midiRec, api, midiTrack]);

  // Flush sustained notes shortly after the transport stops so the take closes cleanly.
  useEffect(() => {
    if (!midiRec) return;
    if (api.playing) return;
    if (debounceTimer.current) window.clearTimeout(debounceTimer.current);
    debounceTimer.current = window.setTimeout(() => { finishMidiRecording(); }, 120);
    return () => { if (debounceTimer.current) window.clearTimeout(debounceTimer.current); };
  }, [midiRec, api.playing, finishMidiRecording]);

  const keys = useMemo(() => {
    const out: { key: string; pitch: number; black: boolean }[] = [];
    for (const [key, base] of Object.entries(KEY_PITCHES)) {
      const pitch = base + octaveShift * 12;
      out.push({ key, pitch, black: BLACK_KEYS.has(((pitch % 12) + 12) % 12) });
    }
    return out;
  }, [octaveShift]);

  const bar = beatsPerBar(project);
  const punchInfo = project.punchIn !== null && project.punchOut !== null
    ? `Punch range: beat ${project.punchIn} to ${project.punchOut}. Note: the engine currently plays the whole range; punch boundaries are stored in the project but do not auto-stop audio recording.`
    : 'No punch range set. Set punch in/out in Projects. The engine stores these values; audio recording stops when you press Stop.';

  return (
    <section className="mrec-wrap studio-panel">
      <div className="mrec-head">
        <div>
          <h3><CircleDot size={15} /> Recording</h3>
          <p>Two real capture paths: microphone audio through the browser recorder, and MIDI notes from the computer keyboard. Nothing is simulated.</p>
        </div>
      </div>

      <div className="mrec-grid">
        <div className="mrec-card">
          <h4><Mic size={14} /> Audio recording (microphone)</h4>
          <p className="mrec-note">Uses your browser microphone permission (<code>getUserMedia</code> + <code>MediaRecorder</code>). When you stop, the take uploads to the project asset library and is added as an audio clip at the beat where recording started. The transport starts at the current playhead.</p>
          <div className="mrec-status-row">
            <button type="button" className={`btn btn-sm ${api.recording ? 'btn-primary mrec-rec-on' : ''}`} onClick={() => api.record()}>
              {api.recording ? <><Square size={12} /> Stop audio recording</> : <><Mic size={13} /> Record audio</>}
            </button>
            <span className={`mrec-state ${api.recording ? 'on' : ''}`}>{api.recording ? 'Recording microphone… press Stop to save the take.' : 'Idle'}</span>
          </div>
          <ul className="mrec-list">
            <li>Audio format follows the browser recorder (usually WebM/Opus or Ogg).</li>
            <li>The take becomes a new audio track named “Mic Take …”.</li>
            <li>If microphone access is denied or unavailable, recording stops with an error and no clip is added.</li>
          </ul>
        </div>

        <div className="mrec-card">
          <h4><KeyboardMusic size={14} /> MIDI recording (computer keyboard)</h4>
          <p className="mrec-note">Plays your selected MIDI or drum track and records what you play into a new MIDI clip. Playback starts at the current playhead if it is stopped.</p>
          <div className="mrec-status-row">
            <button type="button" className="btn btn-sm" disabled={!midiTrack} onClick={() => { if (midiRec) finishMidiRecording(); else void startMidiRecording(); }}>
              {midiRec ? <><Square size={12} /> Finish MIDI take</> : <><CircleDot size={13} /> Start MIDI recording</>}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => api.stop()} disabled={!api.playing && !midiRec}>Stop playback</button>
            <label className="mrec-oct">Octave <button type="button" className="mrec-mini" onClick={() => setOctaveShift((o) => Math.max(-2, o - 1))}>−</button><strong>{octaveShift >= 0 ? `+${octaveShift}` : octaveShift}</strong><button type="button" className="mrec-mini" onClick={() => setOctaveShift((o) => Math.min(2, o + 1))}>+</button></label>
          </div>
          {!midiTrack && <div className="mrec-warn"><Info size={13} /> Select a MIDI or drum track to record notes.</div>}
          {midiTrack && <div className="mrec-trackline">Target: <strong>{midiTrack.name}</strong> · {midiRec ? `recording · ${captured} notes captured` : 'armed for keyboard capture'}</div>}
          <div className="mrec-kb" aria-label="Computer keyboard MIDI keys">
            {keys.map((k) => (
              <div key={k.key} className={`mrec-k ${k.black ? 'black' : 'white'} ${held[k.pitch] ? 'down' : ''}`} title={`${k.key.toUpperCase()} → ${noteName(k.pitch)}`}>
                <span className="mrec-k-name">{k.black ? '♯' : '♮'}</span>
                <strong>{k.key.toUpperCase()}</strong>
                <em>{noteName(k.pitch)}</em>
              </div>
            ))}
          </div>
          <p className="mrec-hint">Row keys: A W S E D F T G Y H U J K O L P ; — play the on-screen keys above. Notes preview through the selected track instrument. Keep focus off text fields while playing.</p>
        </div>

        <div className="mrec-card">
          <h4><Info size={14} /> Transport, punch and count-in</h4>
          <div className="mrec-toggle-row">
            <label><input type="checkbox" checked={project.metronome} onChange={(e) => api.updateProject((p) => ({ ...p, metronome: e.target.checked }))} /> Metronome click</label>
            <label><input type="checkbox" checked={project.countIn} onChange={(e) => api.updateProject((p) => ({ ...p, countIn: e.target.checked }))} /> Count-in one bar</label>
            <label><input type="checkbox" checked={project.loopEnabled} onChange={(e) => api.updateProject((p) => ({ ...p, loopEnabled: e.target.checked }))} /> Loop {project.loopStart}–{project.loopEnd}</label>
          </div>
          <div className="mrec-facts">
            <div><span>Bar length</span><strong>{bar} beats ({project.timeSignatureNumerator}/{project.timeSignatureDenominator})</strong></div>
            <div><span>Current beat</span><strong>{api.playing ? api.playheadBeat.toFixed(2) : (api.playheadBeat >= 0 ? api.playheadBeat.toFixed(2) : '0.00')}</strong></div>
            <div><span>Snap</span><strong>{snapBeat(0.25, project.snap || 0.25)} beat grid</strong></div>
            <div><span>Sample rate</span><strong>Device default (render uses 44.1 kHz)</strong></div>
          </div>
          <p className="mrec-note">{punchInfo}</p>
          <p className="mrec-note">Hardware MIDI controllers (Web MIDI) are not wired in this build. Keyboard capture works without extra hardware.</p>
        </div>
      </div>

      {(message || error) && (
        <div className={`mrec-msg ${error ? 'err' : ''}`} role="status">
          {error ? <Trash2 size={13} /> : <Info size={13} />}
          <span>{error || message}</span>
        </div>
      )}
    </section>
  );
}
