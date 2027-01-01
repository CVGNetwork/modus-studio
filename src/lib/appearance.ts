import { useSyncExternalStore } from 'react';

export type ThemeId = 'red' | 'ember' | 'cyan' | 'violet' | 'lime';
export type DensityId = 'comfortable' | 'compact';
export type WidthId = 'full' | 'centered';
export type NavLayoutId = 'deck' | 'sidebar';
export type CornerId = 'rounded' | 'sharp';

export type Appearance = {
  theme: ThemeId;
  density: DensityId;
  width: WidthId;
  nav: NavLayoutId;
  corners: CornerId;
};

export type ThemeOption = {
  id: ThemeId;
  name: string;
  desc: string;
  colors: [string, string, string];
};

export const THEMES: ThemeOption[] = [
  { id: 'red', name: 'Blackout Red', desc: 'Classic black and red.', colors: ['#ff2333', '#ff6a5c', '#140a0b'] },
  { id: 'ember', name: 'Ember Orange', desc: 'Warm orange on smoked black.', colors: ['#ff7a1a', '#ffc46b', '#181006'] },
  { id: 'cyan', name: 'Cyber Cyan', desc: 'Cool cyan on deep navy.', colors: ['#00c8ff', '#7ce7ff', '#07131c'] },
  { id: 'violet', name: 'Neon Violet', desc: 'Violet and pink glow.', colors: ['#b06bff', '#ff7bd9', '#130b1f'] },
  { id: 'lime', name: 'Acid Lime', desc: 'Bright lime on dark olive.', colors: ['#9be22d', '#d4ff5c', '#0c1206'] },
];

export const DEFAULT_APPEARANCE: Appearance = {
  theme: 'red',
  density: 'comfortable',
  width: 'full',
  nav: 'deck',
  corners: 'rounded',
};

export const APPEARANCE_KEY = 'modus.appearance.v1';

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function normalize(raw: Partial<Appearance> | null | undefined): Appearance {
  return {
    theme: pick(raw?.theme, THEMES.map((t) => t.id), DEFAULT_APPEARANCE.theme),
    density: pick(raw?.density, ['comfortable', 'compact'] as const, DEFAULT_APPEARANCE.density),
    width: pick(raw?.width, ['full', 'centered'] as const, DEFAULT_APPEARANCE.width),
    nav: pick(raw?.nav, ['deck', 'sidebar'] as const, DEFAULT_APPEARANCE.nav),
    corners: pick(raw?.corners, ['rounded', 'sharp'] as const, DEFAULT_APPEARANCE.corners),
  };
}

function load(): Appearance {
  if (typeof window === 'undefined') return { ...DEFAULT_APPEARANCE };
  try {
    const raw = window.localStorage.getItem(APPEARANCE_KEY);
    return normalize(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

export function applyAppearance(a: Appearance = current): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = a.theme;
  root.dataset.density = a.density;
  root.dataset.width = a.width;
  root.dataset.nav = a.nav;
  root.dataset.corners = a.corners;
  root.style.colorScheme = 'dark';
}

let current: Appearance = load();
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function initAppearance(): void {
  current = load();
  applyAppearance(current);
}

export function updateAppearance(patch: Partial<Appearance>): void {
  const next = normalize({ ...current, ...patch });
  if (
    next.theme === current.theme &&
    next.density === current.density &&
    next.width === current.width &&
    next.nav === current.nav &&
    next.corners === current.corners
  ) return;
  current = next;
  try {
    window.localStorage.setItem(APPEARANCE_KEY, JSON.stringify(current));
  } catch { /* localStorage may be blocked */ }
  applyAppearance(current);
  emit();
}

export function resetAppearance(): void {
  const next = { ...DEFAULT_APPEARANCE };
  current = next;
  try {
    window.localStorage.removeItem(APPEARANCE_KEY);
  } catch { /* ignore */ }
  applyAppearance(current);
  emit();
}

export function useAppearance() {
  const state = useSyncExternalStore(subscribe, () => current, () => current);
  return { state, setAppearance: updateAppearance, resetAppearance };
}
