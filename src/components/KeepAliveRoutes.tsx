import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Navigate, NavigationType, UNSAFE_LocationContext, useLocation, useNavigationType, type Location,
} from 'react-router-dom';
import { publishVisitedPanes } from '../lib/panes';

export type KeepAliveRoute = { path: string; element: ReactNode };

type Pane = { path: string; version: number };
type LocationCtx = { location: Location; navigationType: NavigationType };

function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed || '/';
}

// Keeps each studio mounted after its first visit, so switching sidebar tabs
// behaves like switching browser tabs: state, timers, uploads and running work
// stay alive in the background.
export function KeepAliveRoutes({ routes }: { routes: KeepAliveRoute[] }) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const rawPath = normalizePath(location.pathname);
  const matched = routes.some((r) => r.path === rawPath);
  const activePath = matched ? rawPath : '/';

  const [panes, setPanes] = useState<Pane[]>(() => [{ path: activePath, version: 0 }]);
  const panesRef = useRef(panes);
  panesRef.current = panes;

  const prevPathRef = useRef(activePath);
  const lastSearchRef = useRef<Record<string, string>>({ [activePath]: location.search });
  const lastCtxRef = useRef<Record<string, LocationCtx>>({});
  const scrollRef = useRef<Record<string, number>>({});

  const activeCtx = useMemo<LocationCtx>(() => ({ location, navigationType }), [location, navigationType]);
  // Give each hidden pane its own last URL, so URL params from the active tab
  // (for example ?project= or ?asset=) never leak into background tabs.
  if (matched) lastCtxRef.current[activePath] = activeCtx;

  // Bookkeeping when the route changes. Runs before paint so the right pane shows at once.
  useLayoutEffect(() => {
    if (!matched) return;
    const prevPath = prevPathRef.current;
    if (prevPath === activePath) {
      // Same pane; a studio updated its own URL params (for example ?project=).
      lastSearchRef.current[activePath] = location.search;
      return;
    }
    prevPathRef.current = activePath;

    const cur = panesRef.current;
    const existing = cur.some((p) => p.path === activePath);
    const previousSearch = lastSearchRef.current[activePath];
    lastSearchRef.current[activePath] = location.search;

    let next = cur;
    if (!existing) {
      next = [...cur, { path: activePath, version: 0 }];
    } else if (location.search && previousSearch !== undefined && previousSearch !== location.search) {
      // A link arrived with new options (for example /captions?asset=... or
      // /core?prompt=...). Start a fresh instance for that target at the top.
      next = cur.map((p) => (p.path === activePath ? { path: p.path, version: p.version + 1 } : p));
      scrollRef.current[activePath] = 0;
    }
    if (next !== cur) {
      panesRef.current = next;
      setPanes(next);
    }
  }, [activePath, location.search, matched]);

  // Track the scroll position of the active pane while it is visible. The browser
  // resets scroll as soon as a tall pane is hidden, so it must be saved on scroll,
  // not when leaving the pane.
  useEffect(() => {
    if (!matched) return;
    const path = activePath;
    const onScroll = () => {
      if (prevPathRef.current === path) scrollRef.current[path] = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [activePath, matched]);

  // Restore the saved scroll position for the pane that is active now.
  useLayoutEffect(() => {
    if (!matched) return;
    window.scrollTo(0, scrollRef.current[activePath] || 0);
  }, [activePath, matched]);

  // Unknown paths redirect to the Dashboard without dropping the cached panes.
  // While the redirect runs, the Dashboard pane is shown as the active pane.
  const rendered = panes.some((p) => p.path === activePath) ? panes : [...panes, { path: activePath, version: 0 }];
  const renderedKey = rendered.map((p) => p.path).join('|');
  useEffect(() => {
    publishVisitedPanes(renderedKey ? renderedKey.split('|') : []);
  }, [renderedKey]);

  return (
    <>
      {!matched && <Navigate to="/" replace />}
      {rendered.map((pane) => {
        const route = routes.find((r) => r.path === pane.path);
        if (!route) return null;
        const active = pane.path === activePath;
        const ctx = active ? activeCtx : (lastCtxRef.current[pane.path] || activeCtx);
        return (
          <div
            key={`${pane.path}#${pane.version}`}
            className="keepalive-pane"
            data-keepalive-pane={pane.path}
            data-active={active ? 'true' : 'false'}
            hidden={!active}
            aria-hidden={!active}
          >
            <UNSAFE_LocationContext.Provider value={ctx}>
              {route.element}
            </UNSAFE_LocationContext.Provider>
          </div>
        );
      })}
    </>
  );
}
