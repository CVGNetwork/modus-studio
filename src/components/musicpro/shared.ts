// Shared UI contracts for MODUS Music Studio Pro workspaces and panels.

import type { MPProject, MPTrack, MPClip, MPNote } from '../../lib/musicPro/types';
import type { MusicPluginManifest } from '../../lib/musicPro/effects';
import type { MusicProEngine } from '../../lib/musicPro/engine';

export type MusicProTab = 'daw' | 'audioeditor' | 'ai' | 'instruments' | 'plugins' | 'library' | 'mixer' | 'mastering' | 'recording' | 'projects' | 'reports';

export type DawWorkspaceId = 'fl' | 'ableton' | 'logic' | 'cubase' | 'studioone' | 'reaper' | 'bitwig' | 'reason' | 'protools' | 'audacity' | 'audition' | 'garageband' | 'pads' | 'pitch' | 'restoration';

export type MusicProApi = {
  project: MPProject;
  activeTab: MusicProTab;
  setTab: (tab: MusicProTab) => void;
  selectedTrackId: string | null;
  selectedClipId: string | null;
  selectedTrack: MPTrack | null;
  selectedClip: MPClip | null;
  selectTrack: (id: string | null) => void;
  selectClip: (id: string | null, trackId?: string | null) => void;
  updateProject: (updater: (p: MPProject) => MPProject, label?: string) => void;
  updateTrack: (id: string, patch: Partial<MPTrack>) => void;
  updateClip: (id: string, patch: Partial<MPClip>) => void;
  addTrack: (partial?: Partial<MPTrack> & { name?: string; kind?: MPTrack['kind'] }) => MPTrack;
  addClip: (clip: Partial<MPClip> & { trackId: string; kind: 'midi' | 'audio' }) => MPClip;
  removeTrack: (id: string) => void;
  removeClip: (id: string) => void;
  duplicateClip: (id: string) => void;
  addNote: (clipId: string, pitch: number, startBeat: number, lengthBeats?: number) => MPNote | null;
  updateNote: (clipId: string, noteId: string, patch: Partial<MPNote>) => void;
  removeNote: (clipId: string, noteId: string) => void;
  replaceClipNotes: (clipId: string, notes: MPNote[], label?: string) => void;
  playing: boolean;
  playheadBeat: number;
  activeSceneSlot: number | null;
  play: (opts?: { fromBeat?: number; mode?: 'arrangement' | 'session'; sceneSlot?: number | null }) => void;
  stop: () => void;
  launchScene: (slot: number) => void;
  previewNote: (trackId: string, pitch: number, velocity?: number) => void;
  record: () => void;
  recording: boolean;
  engine: MusicProEngine;
  plugins: MusicPluginManifest[];
  installedPlugins: MusicPluginManifest[];
  toast: (msg: string, kind?: 'success' | 'error' | 'info') => void;
  openPianoRoll: (clipId: string) => void;
  libraryAssets: any[];
  reloadLibrary: () => Promise<void>;
  onOpenPianoRoll: (clipId: string) => void;
  saveSnapshot: (name?: string) => void;
  exportMidi: () => void;
  newProject: () => void;
};

export type DawWorkspaceProps = { api: MusicProApi };

export const DAW_WORKSPACES: { id: DawWorkspaceId; label: string; ref: string; desc: string }[] = [
  { id: 'fl', label: 'FL Studio', ref: 'Channel Rack, step sequencer, Piano Roll, Playlist and Mixer', desc: 'Pattern-based beat making and arrangement' },
  { id: 'ableton', label: 'Ableton Live', ref: 'Session View, Arrangement View, clip launching and device chains', desc: 'Non-linear performance and loop recording' },
  { id: 'logic', label: 'Logic Pro', ref: 'Tracks Area, Live Loops, Smart Controls, Drummer and channel strips', desc: 'Session players, comping and smart controls' },
  { id: 'cubase', label: 'Cubase', ref: 'Project window, inspectors, Key/Drum editing, Chord Track and tempo lanes', desc: 'Deep MIDI editing and project organization' },
  { id: 'studioone', label: 'Studio One', ref: 'Arrangement, Browser, Console, Pattern editor and Scratchpad', desc: 'Drag-and-drop production and mastering workflow' },
  { id: 'reaper', label: 'REAPER', ref: 'Compact track layouts, folders, routing matrix, actions and macros', desc: 'Fast, flexible routing and custom workflows' },
  { id: 'bitwig', label: 'Bitwig Studio', ref: 'Clip launcher, Arranger, modular devices, modulators and note effects', desc: 'Modular sound design and generative MIDI' },
  { id: 'reason', label: 'Reason', ref: 'Virtual rack, modular instruments, effects and cables', desc: 'Rack-style hardware-inspired routing' },
  { id: 'protools', label: 'Pro Tools', ref: 'Edit window, Mix window, groups, playlists and bus routing', desc: 'Multitrack recording and professional mixing' },
  { id: 'audacity', label: 'Audacity', ref: 'Waveform track lanes, time selection, destructive edits, effect render and WAV export', desc: 'Direct waveform editing and audio utilities' },
  { id: 'audition', label: 'Adobe Audition', ref: 'Waveform and multitrack views, spectrum, diagnostics, repair processing and take history', desc: 'Audio repair, diagnostics and multitrack cleanup' },
  { id: 'garageband', label: 'GarageBand', ref: 'Simple tracks, Smart Instruments, Drummer, loop browser and mini mixer', desc: 'Fast song sketching with Smart Instruments and built-in loops' },
  { id: 'pads', label: 'Maschine / MPC', ref: '16 pads, kit banks, patterns, step grid, scenes, note repeat, chord mode and sample slicing', desc: 'Pad performance and pattern-based beats' },
  { id: 'pitch', label: 'Vocal & Pitch', ref: 'Note detection, pitch timeline, note pitch, vibrato, formant, gain and timing edits', desc: 'Melodyne-style vocal tuning and timing' },
  { id: 'restoration', label: 'Restoration (RX)', ref: 'Spectrogram selection, spectral repair, denoise, declick, dehum, dereverb and batch cleanup', desc: 'Audio repair and restoration' },
];
