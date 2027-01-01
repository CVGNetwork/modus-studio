// Independent app windows. Every module can open in its own browser window
// with a compact window bar and its own copy of the MODUS interface, so several
// studios can run side by side and stay open when the main window changes page.
// Each window has a stable name per module, so opening the same module again
// focuses its existing window, while different modules get different windows.

export const POPOUT_PREFIX = 'modus-tool-';

// Keep handles for windows opened from this page. Asking again for the same
// module focuses its window instead of reloading it, so running work is safe.
const openWindows = new Map<string, Window>();

function cleanPath(path: string): string {
  const raw = (path || '/').split('#')[0];
  const pathname = raw.split('?')[0] || '/';
  return pathname.startsWith('/') ? pathname : `/${pathname}`;
}

export function popoutWindowName(path: string): string {
  const slug = cleanPath(path).replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase();
  return `${POPOUT_PREFIX}${slug || 'dashboard'}`;
}

export function isPopoutWindow(search: string, windowName?: string): boolean {
  try {
    if (new URLSearchParams(search).get('popout') === '1') return true;
  } catch { /* ignore */ }
  return Boolean(windowName && windowName.startsWith(POPOUT_PREFIX));
}

export function popoutUrl(path: string): string {
  const raw = (path || '/').split('#')[0];
  const [pathnamePart, query = ''] = raw.split('?');
  const pathname = pathnamePart || '/';
  const params = new URLSearchParams(query);
  params.set('popout', '1');
  return `${pathname}?${params.toString()}`;
}

export function openToolWindow(path: string): Window | null {
  if (typeof window === 'undefined') return null;
  const pathname = cleanPath(path);
  const url = popoutUrl(path);
  const availW = window.screen?.availWidth || 1440;
  const availH = window.screen?.availHeight || 900;
  const width = Math.max(860, Math.min(1480, Math.round(availW * 0.74)));
  const height = Math.max(600, Math.min(980, Math.round(availH * 0.84)));
  const left = Math.max(0, Math.round((availW - width) / 2));
  const top = Math.max(0, Math.round((availH - height) / 2));
  const features = `popup=yes,resizable=yes,scrollbars=yes,width=${width},height=${height},left=${left},top=${top}`;
  const name = popoutWindowName(pathname);
  const existing = openWindows.get(name);
  if (existing && !existing.closed) {
    try {
      if (existing.location.pathname === pathname && new URLSearchParams(existing.location.search).get('popout') === '1') {
        existing.focus();
        return existing;
      }
    } catch { /* the window closed or moved; open a fresh one */ }
    openWindows.delete(name);
  }
  try {
    const win = window.open(url, name, features);
    if (win) openWindows.set(name, win);
    return win;
  } catch {
    return null;
  }
}
