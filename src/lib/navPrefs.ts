import { useSyncExternalStore } from 'react';

export type NavPrefs = {
  favorites: string[];
  order: string[];
};

const KEY = 'modus.nav.prefs.v1';
const EMPTY: NavPrefs = { favorites: [], order: [] };

function cleanList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of value) {
    if (typeof raw !== 'string') continue;
    const p = raw.trim();
    if (!p.startsWith('/') || seen.has(p)) continue;
    seen.add(p);
    out.push(p);
  }
  return out;
}

function load(): NavPrefs {
  if (typeof window === 'undefined') return EMPTY;
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || 'null');
    return { favorites: cleanList(raw?.favorites), order: cleanList(raw?.order) };
  } catch {
    return EMPTY;
  }
}

let current: NavPrefs = load();
const listeners = new Set<() => void>();

function persist(next: NavPrefs) {
  current = next;
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage can be blocked */ }
  for (const fn of [...listeners]) fn();
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function useNavPrefs() {
  const prefs = useSyncExternalStore(subscribe, () => current, () => current);
  return {
    ...prefs,
    toggleFavorite(path: string) {
      const favorites = current.favorites.includes(path)
        ? current.favorites.filter((p) => p !== path)
        : [...current.favorites, path];
      persist({ ...current, favorites });
    },
    /** Move a module one step inside the supplied ordered list. */
    moveItem(path: string, direction: -1 | 1, list: string[]) {
      const base = cleanList(list);
      const order = base.filter((p) => current.order.includes(p)).sort((a, b) => current.order.indexOf(a) - current.order.indexOf(b));
      for (const p of base) if (!order.includes(p)) order.push(p);
      const index = order.indexOf(path);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= order.length) return;
      [order[index], order[target]] = [order[target], order[index]];
      // Keep any paths that are not part of this list at the end of the saved order.
      const rest = current.order.filter((p) => !order.includes(p));
      persist({ ...current, order: [...order, ...rest] });
    },
    reset() { persist(EMPTY); },
  };
}

/** Sort items by the user's saved order; items without a saved index keep their source order. */
export function applySavedOrder<T extends { path: string }>(items: T[], order: string[]): T[] {
  if (!order.length) return items;
  const index = new Map(order.map((p, i) => [p, i]));
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => {
      const ai = index.get(a.item.path);
      const bi = index.get(b.item.path);
      if (ai === undefined && bi === undefined) return a.i - b.i;
      if (ai === undefined) return 1;
      if (bi === undefined) return -1;
      return ai - bi;
    })
    .map((x) => x.item);
}
