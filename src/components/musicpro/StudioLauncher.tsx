// MODUS Studio Launcher — choose a studio or module without losing the shared project.

import { useEffect } from 'react';
import { Music, SlidersHorizontal, KeyboardMusic, Cpu, Library, Sparkles, AudioLines, CircleDot, FolderOpen, Scissors, X } from 'lucide-react';
import type { DawWorkspaceId, MusicProTab } from './shared';
import { DAW_WORKSPACES } from './shared';
import '../../styles/musicpro-advanced.css';

const MODULES: { id: MusicProTab; label: string; desc: string; icon: any }[] = [
  { id: 'audioeditor', label: 'Audio Editor', desc: 'Offline waveform edits and processed WAV takes', icon: Scissors },
  { id: 'mixer', label: 'Mixer', desc: 'Faders, sends, inserts, bus routing and master', icon: SlidersHorizontal },
  { id: 'instruments', label: 'Instruments', desc: '53 synth, sampler and drum presets', icon: KeyboardMusic },
  { id: 'plugins', label: 'Plugins', desc: 'Native MODUS plugins, manifests and binary scan report', icon: Cpu },
  { id: 'library', label: 'Sound Library', desc: 'Audio assets, exports and uploads', icon: Library },
  { id: 'ai', label: 'AI Music Studio', desc: 'Provider-backed generation and stem separation', icon: Sparkles },
  { id: 'mastering', label: 'Mastering', desc: 'Measure, master, render and export', icon: AudioLines },
  { id: 'recording', label: 'Recording', desc: 'Microphone audio and computer-keyboard MIDI', icon: CircleDot },
  { id: 'projects', label: 'Projects', desc: 'Snapshots, templates, export/import and history', icon: FolderOpen },
  { id: 'reports', label: 'Feature Reports', desc: 'Honest implemented / partial / unavailable lists', icon: Music },
];

export default function StudioLauncher({
  open, currentWorkspace, projectName, onClose, onChooseWorkspace, onChooseTab,
}: {
  open: boolean;
  currentWorkspace: DawWorkspaceId;
  projectName: string;
  onClose: () => void;
  onChooseWorkspace: (id: DawWorkspaceId) => void;
  onChooseTab: (tab: MusicProTab) => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="mpx-launcher-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="mpx-launcher" role="dialog" aria-modal="true" aria-label="MODUS Studio Launcher">
        <div className="mpx-launcher-head">
          <div>
            <span className="mpx-launcher-eyebrow">MODUS STUDIO LAUNCHER</span>
            <h3>Choose your production environment</h3>
            <p>Project: <strong>{projectName || 'Untitled Production'}</strong>. Every studio shares this project, the same audio engine, instruments, sound library and export system. Switching never closes or discards your work.</p>
          </div>
          <button type="button" className="mp-btn mp-btn-sm" onClick={onClose}><X size={13} /> Close</button>
        </div>

        <div className="mpx-launcher-section">
          <h4>Studio environments · {DAW_WORKSPACES.length}</h4>
          <div className="mpx-launcher-grid">
            {DAW_WORKSPACES.map((w) => (
              <button key={w.id} type="button" className={`mpx-launcher-card ${w.id === currentWorkspace ? 'is-current' : ''}`} onClick={() => onChooseWorkspace(w.id)}>
                <div>
                  <strong>{w.label}</strong>
                  {w.id === currentWorkspace && <span className="mpx-launcher-current">Current</span>}
                </div>
                <span className="mpx-launcher-desc">{w.desc}</span>
                <span className="mpx-launcher-ref">{w.ref}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="mpx-launcher-section">
          <h4>Production modules</h4>
          <div className="mpx-launcher-modules">
            {MODULES.map((m) => {
              const Icon = m.icon;
              return (
                <button key={m.id} type="button" className="mpx-launcher-module" onClick={() => onChooseTab(m.id)}>
                  <Icon size={15} />
                  <span><strong>{m.label}</strong><small>{m.desc}</small></span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="mpx-launcher-foot">
          <span>Scope: shared stereo Web Audio engine. Native ASIO/WASAPI/Core Audio drivers and binary VST/VST3/AU/CLAP/LV2 hosting are not implemented. AI features need your own provider.</span>
        </div>
      </div>
    </div>
  );
}
