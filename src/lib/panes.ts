import { useSyncExternalStore } from 'react';

// Small shared store for the keep-alive tab list, so the sidebar can mark tabs
// that stay open and running in the background.

let visited: string[] = [];
const listeners = new Set<() => void>();

export function publishVisitedPanes(paths: string[]) {
  if (paths.length === visited.length && paths.every((p, i) => p === visited[i])) return;
  visited = paths;
  listeners.forEach((listener) => listener());
}

function subscribe(callback: () => void) {
  listeners.add(callback);
  return () => { listeners.delete(callback); };
}

function snapshot() {
  return visited;
}

export function useVisitedPanes(): string[] {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

// True when the page is the active tab. Used by pages with global shortcuts so
// they do not react while they are hidden in the background.
export function isPaneActive(path: string): boolean {
  const el = document.querySelector(`[data-keepalive-pane="${path}"]`);
  return !el || el.getAttribute('data-active') === 'true';
}
