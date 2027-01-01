// Music Studio creation levels. The level changes which controls are visible in the
// studio; it never changes audio quality, saved songs, patterns or renders.

export type MusicLevel = 'easy' | 'advanced' | 'expert';

export const MUSIC_LEVEL_KEY = 'modus.music.level.v1';

export const MUSIC_LEVELS: { id: MusicLevel; label: string; desc: string }[] = [
  { id: 'easy', label: 'Easy', desc: 'Start fast: song presets, big Beat Factory controls, Song Maker, the Synth Lab keyboard and the Sample Pool basics. Mixer, FX and expert panels are hidden.' },
  { id: 'advanced', label: 'Advanced', desc: 'Full studio: Patterns with mixer, track FX and master rack, Beat Factory with sample kits, Song Maker tools, full Synth Lab and Sample Pool management.' },
  { id: 'expert', label: 'Expert', desc: 'Everything unlocked: Beat Factory per-pad sample trim (start and length), Synth Lab expert parameters (LFO, drive, unison, glide, keytrack, filter env amount, polyphony) and every tool.' },
];

export function isMusicLevel(v: any): v is MusicLevel {
  return v === 'easy' || v === 'advanced' || v === 'expert';
}

export function readMusicLevel(): MusicLevel {
  try {
    const raw = localStorage.getItem(MUSIC_LEVEL_KEY);
    if (isMusicLevel(raw)) return raw;
  } catch { /* storage blocked */ }
  return 'advanced';
}

export function writeMusicLevel(level: MusicLevel): void {
  try { localStorage.setItem(MUSIC_LEVEL_KEY, level); } catch { /* storage blocked */ }
}

export function musicLevelMeta(level: MusicLevel): { id: MusicLevel; label: string; desc: string } {
  return MUSIC_LEVELS.find((l) => l.id === level) || MUSIC_LEVELS[1];
}

export function levelRank(level: MusicLevel): number {
  return level === 'easy' ? 0 : level === 'advanced' ? 1 : 2;
}
