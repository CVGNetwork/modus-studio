// Pop-out tool windows. Each tool opens in its own browser window with a compact
// title bar and its own copy of the MODUS interface, so two tools can sit side by side.

export const POPOUT_PREFIX = 'modus-tool-';

export function popoutWindowName(path: string): string {
  const slug = path.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase();
  return `${POPOUT_PREFIX}${slug || 'dashboard'}`;
}

export function isPopoutWindow(search: string, windowName?: string): boolean {
  try {
    if (new URLSearchParams(search).get('popout') === '1') return true;
  } catch { /* ignore */ }
  return Boolean(windowName && windowName.startsWith(POPOUT_PREFIX));
}

export function popoutUrl(path: string): string {
  const clean = (path || '/').split('?')[0].split('#')[0] || '/';
  return `${clean}${clean === '/' ? '/?popout=1' : '?popout=1'}`.replace('//?', '/?');
}

export function openToolWindow(path: string): Window | null {
  if (typeof window === 'undefined') return null;
  const clean = (path || '/').split('?')[0].split('#')[0] || '/';
  const url = clean === '/' ? '/?popout=1' : `${clean}?popout=1`;
  const availW = window.screen?.availWidth || 1440;
  const availH = window.screen?.availHeight || 900;
  const width = Math.max(860, Math.min(1480, Math.round(availW * 0.74)));
  const height = Math.max(600, Math.min(980, Math.round(availH * 0.84)));
  const left = Math.max(0, Math.round((availW - width) / 2));
  const top = Math.max(0, Math.round((availH - height) / 2));
  const features = `popup=yes,width=${width},height=${height},left=${left},top=${top}`;
  try {
    return window.open(url, popoutWindowName(clean), features);
  } catch {
    return null;
  }
}
