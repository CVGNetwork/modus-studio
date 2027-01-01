import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Sparkles, FolderKanban, Images, MoreHorizontal, Menu, X, ChevronDown, ChevronUp, Command,
  CircleDot, ShieldCheck, Search, Bell, ListChecks, Plug, Puzzle, Users, Cpu, ExternalLink, Maximize2, Palette,
  Star, RotateCcw, Settings, CheckCircle2, XCircle, Clock, Play, RefreshCw, Download, Activity,
  HardDrive, MemoryStick, ArrowRight,
} from 'lucide-react';
import { useAppearance, updateAppearance } from '../lib/appearance';
import { useAuth, useToast, useWorkspace } from '../lib/store';
import { api, formatBytes, statusLabel, timeAgo } from '../lib/api';
import { useVisitedPanes } from '../lib/panes';
import { APP_VERSION, APP_VERSION_SHORT } from '../lib/changelog';
import { initNowPlaying } from '../lib/nowPlaying';
import { BUILTIN_PLUGINS } from '../lib/musicPro/effects';
import NowPlayingBar from './NowPlayingBar';
import { BrandMark } from './BrandMark';
import { AppearanceControls } from './AppearanceControls';
import WelcomeModal from './WelcomeModal';
import UpdatePopup from './UpdatePopup';
import { isPopoutWindow, openToolWindow, popoutUrl } from '../lib/windows';
import { cx } from './ui';
import {
  ALL_NAV, NAV, PRIMARY_NAV, SECTION_BLURB, WHATS_NEW_ITEM, navByPath, pathIsActive, primaryItem, workspaceProfileFor,
} from '../lib/navData';
import { applySavedOrder, useNavPrefs } from '../lib/navPrefs';
import WorkspaceFrame from './WorkspaceFrame';
import { ShellDataContext, type ShellActivity, type ShellUpdateStatus } from '../lib/shellData';
import type { Job } from '../lib/types';

export { NAV };

type MenuPos = { left: number; width: number; caret: number };
type ToolbarPanel = 'notifications' | 'tasks' | 'integrations' | 'plugins' | 'account' | 'hardware' | null;

const MODUS_MEANING = 'Modular Operations Design Utility System';
const MODUS_BRAND_TIP = `MODUS — ${MODUS_MEANING}`;
// Native studios with a fixed full-window app root. In a pop-out window they
// sit below the 50 px window bar so their own chrome stays reachable.
const FIXED_APP_WINDOW_PATHS = new Set(['/image-pro', '/video-pro', '/broadcast']);
const DISMISSED_KEY = 'modus.notifications.dismissed.v1';
const COLLAPSED_KEY = 'modus.nav.collapsed.v1';

function brandShort(gpuName?: string): string {
  if (!gpuName) return 'LOCAL ENGINE';
  const short = gpuName.replace(/NVIDIA|GeForce|AMD|Radeon/gi, '').trim().split(/\s+/).slice(0, 2).join(' ');
  return short || gpuName;
}

function loadDismissed(): Set<string> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(DISMISSED_KEY) || '[]');
    return new Set(Array.isArray(raw) ? raw.filter((x: unknown) => typeof x === 'string') : []);
  } catch { return new Set(); }
}

type Notice = { id: string; tone: 'red' | 'amber' | 'blue' | 'green'; icon: any; title: string; detail: string; to?: string; at?: string };

export function Shell({ children }: { children: ReactNode }) {
  const { studioName, user } = useAuth();
  const toast = useToast();
  const { projects, activeProjectId, setActiveProjectId, system } = useWorkspace();
  const { state: appearance } = useAppearance();
  const location = useLocation();
  const navigate = useNavigate();
  const navPrefs = useNavPrefs();
  const visited = useVisitedPanes();
  const visitedSet = useMemo(() => new Set(visited), [visited]);

  const [mobileOpen, setMobileOpen] = useState(false);
  const [megaOpen, setMegaOpen] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<MenuPos | null>(null);
  const [megaQuery, setMegaQuery] = useState('');
  const [customizing, setCustomizing] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [toolbarPanel, setToolbarPanel] = useState<ToolbarPanel>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [collapsed, setCollapsed] = useState(() => {
    try { return window.localStorage.getItem(COLLAPSED_KEY) === '1'; } catch { return false; }
  });
  const [jobs, setJobs] = useState<Job[]>([]);
  const [activity, setActivity] = useState<ShellActivity[]>([]);
  const [updateStatus, setUpdateStatus] = useState<ShellUpdateStatus>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [dismissed, setDismissed] = useState<Set<string>>(loadDismissed);
  const paletteInputRef = useRef<HTMLInputElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const megaSearchRef = useRef<HTMLInputElement>(null);

  const rawPath = location.pathname.replace(/\/+$/, '') || '/';
  const activePath = rawPath === '/assets' ? '/media' : rawPath;

  const orderedSections = useMemo(() => NAV.map((sec) => ({ ...sec, baseItems: sec.items, items: applySavedOrder(sec.items, navPrefs.order) })), [navPrefs.order]);
  const orderedAll = useMemo(() => orderedSections.flatMap((s) => s.items.map((item) => ({ ...item, section: s.label }))), [orderedSections]);
  const orderedPrimary = useMemo(() => {
    const pos = new Map(orderedAll.map((item, i) => [item.path, i]));
    return [...PRIMARY_NAV].sort((a, b) => (pos.get(a.path) ?? 999) - (pos.get(b.path) ?? 999));
  }, [orderedAll]);
  const allOrderedWithExtras = useMemo(() => [...orderedAll, { ...WHATS_NEW_ITEM, section: 'Studio' }], [orderedAll]);

  const current = useMemo(() => {
    if (activePath === '/') return ALL_NAV[0];
    return ALL_NAV.find((n) => activePath === n.path || activePath.startsWith(n.path + '/')) || null;
  }, [activePath]);

  const refreshShell = useCallback(async () => {
    const [jobsRes, updateRes] = await Promise.all([
      api<any>('/api/jobs?limit=18').catch(() => null),
      api<any>('/api/update/status').catch(() => null),
    ]);
    if (Array.isArray(jobsRes?.jobs)) setJobs(jobsRes.jobs);
    if (updateRes) setUpdateStatus(updateRes);
    const actRes = await api<any>('/api/activity?limit=14').catch(() => null);
    if (Array.isArray(actRes?.activity)) setActivity(actRes.activity);
    setLoadedAt(Date.now());
  }, []);

  useEffect(() => {
    void refreshShell();
    const timer = window.setInterval(() => { void refreshShell(); }, 20000);
    return () => window.clearInterval(timer);
  }, [refreshShell]);

  const updateBadge = Boolean(updateStatus?.pending || updateStatus?.download?.busy || (updateStatus?.check?.available && updateStatus?.check?.file));
  const activeTasks = useMemo(() => jobs.filter((j) => j.status === 'running' || j.status === 'queued'), [jobs]);

  const notices = useMemo<Notice[]>(() => {
    const list: Notice[] = [];
    const latest = updateStatus?.check?.latest || APP_VERSION;
    if (updateStatus?.check?.available && updateStatus?.check?.file) {
      list.push({ id: `update-${latest}`, tone: 'green', icon: Sparkles, title: `MODUS ${latest} is available`, detail: 'A newer GitHub release is ready in Download & Updates.', to: '/download' });
    } else if (updateStatus?.pending) {
      list.push({ id: 'update-pending', tone: 'blue', icon: Download, title: 'Update downloaded', detail: 'Restart MODUS to finish installing the update.', to: '/download' });
    }
    for (const j of jobs.filter((job) => job.status === 'failed').slice(0, 3)) {
      list.push({ id: `job-${j.id}-failed`, tone: 'red', icon: XCircle, title: `Task failed: ${j.label}`, detail: j.error ? String(j.error).slice(0, 140) : 'Open Render Center for details.', to: '/renders', at: j.finished_at || j.created_at });
    }
    for (const j of activeTasks.slice(0, 4)) {
      list.push({
        id: `job-${j.id}-${j.status}`, tone: 'blue', icon: j.status === 'running' ? Play : Clock,
        title: `${j.status === 'running' ? 'Task running' : 'Task queued'}: ${j.label}`,
        detail: j.status === 'running' ? `${Math.round(j.progress || 0)}% complete` : 'Waiting for a render worker.', to: '/renders', at: j.started_at || j.created_at,
      });
    }
    const ai = system?.ai;
    if (ai?.comfyui?.url && !ai?.comfyui?.reachable) {
      list.push({ id: 'comfy-offline', tone: 'amber', icon: Cpu, title: 'ComfyUI is not reachable', detail: `Check the endpoint in Settings (${ai.comfyui.url}).`, to: '/settings' });
    }
    if (ai?.llm?.configured && !ai?.llm?.reachable) {
      list.push({ id: 'llm-offline', tone: 'amber', icon: Cpu, title: 'Local LLM is offline', detail: `Creative Core cannot reach ${ai.llm.url}.`, to: '/settings' });
    }
    return list;
  }, [jobs, activeTasks, updateStatus, system]);
  const visibleNotices = useMemo(() => notices.filter((n) => !dismissed.has(n.id)), [notices, dismissed]);
  const noticeCount = visibleNotices.length;

  function dismissNotices(ids: string[]) {
    const next = new Set(dismissed);
    for (const id of ids) next.add(id);
    // Keep the stored list bounded.
    const bounded = [...next].slice(-120);
    const finalSet = new Set(bounded);
    setDismissed(finalSet);
    try { window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(bounded)); } catch { /* ignore */ }
  }

  useEffect(() => {
    if (activePath !== '/projects' && activePath !== '/media' && activePath !== '/') {
      try { window.localStorage.setItem('modus.lastStudioRoute.v1', activePath); } catch { /* ignore */ }
    }
  }, [activePath]);

  useEffect(() => {
    const el = document.documentElement;
    window.localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0');
    if (collapsed) document.body.classList.add('nav-collapsed'); else document.body.classList.remove('nav-collapsed');
    return () => { document.body.classList.remove('nav-collapsed'); void el; };
  }, [collapsed]);

  useEffect(() => {
    if (!megaOpen) return;
    const onResize = () => setMegaOpen(null);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [megaOpen]);

  useEffect(() => {
    setMobileOpen(false);
    setMegaOpen(null);
    setAppearanceOpen(false);
    setToolbarPanel(null);
    setMegaQuery('');
    setCustomizing(false);
  }, [location.pathname]);

  useEffect(() => { initNowPlaying(); }, []);
  useEffect(() => { if (paletteOpen) setTimeout(() => paletteInputRef.current?.focus(), 30); }, [paletteOpen]);
  useEffect(() => { if (megaOpen === 'more') setTimeout(() => megaSearchRef.current?.focus(), 40); }, [megaOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        setPaletteQuery('');
        setPaletteIndex(0);
        setToolbarPanel(null);
      }
      if (e.key === 'Escape') {
        setPaletteOpen(false);
        setMegaOpen(null);
        setAppearanceOpen(false);
        setToolbarPanel(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!megaOpen) return;
    const onDown = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) setMegaOpen(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [megaOpen]);

  useEffect(() => {
    if (!appearanceOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (t?.closest('.appearance-popover') || t?.closest('.appearance-trigger')) return;
      setAppearanceOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [appearanceOpen]);

  useEffect(() => {
    if (!toolbarPanel) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (t?.closest('.tb-popover') || t?.closest('.tb-trigger')) return;
      setToolbarPanel(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [toolbarPanel]);

  const results = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    const navHits = allOrderedWithExtras
      .filter((n) => !q || `${n.label} ${n.desc} ${n.section}`.toLowerCase().includes(q))
      .map((n) => ({ kind: 'route' as const, id: n.path, label: n.label, sub: `${n.section} · ${n.desc}`, icon: n.icon, path: n.path }));
    const projectHits = projects
      .filter((p) => q && p.name.toLowerCase().includes(q))
      .slice(0, 5)
      .map((p) => ({ kind: 'project' as const, id: p.id, label: p.name, sub: `Project · ${p.type}`, icon: FolderKanban, path: '/projects' }));
    return [...navHits, ...projectHits].slice(0, 14);
  }, [paletteQuery, projects, allOrderedWithExtras]);

  useEffect(() => setPaletteIndex(0), [paletteQuery]);

  const go = (item: (typeof results)[number]) => {
    if (item.kind === 'project') {
      const proj = projects.find((p) => p.id === item.id);
      if (proj) setActiveProjectId(proj.id);
      navigate('/projects');
    } else navigate(item.path);
    setPaletteOpen(false);
    setPaletteQuery('');
  };

  const moreGroups = useMemo(() => {
    const base = orderedSections.map((sec) => ({
      label: sec.label,
      allPaths: sec.baseItems.map((i) => i.path),
      items: sec.label === 'Studio' ? [...sec.items, WHATS_NEW_ITEM] : sec.items,
    }));
    const q = megaQuery.trim().toLowerCase();
    if (!q) return base;
    return base
      .map((sec) => ({ ...sec, items: sec.items.filter((i) => `${i.label} ${i.desc}`.toLowerCase().includes(q)) }))
      .filter((sec) => sec.items.length > 0);
  }, [orderedSections, megaQuery]);

  const favoriteItems = useMemo(() => navPrefs.favorites.map((p) => allOrderedWithExtras.find((n) => n.path === p)).filter(Boolean) as typeof allOrderedWithExtras, [navPrefs.favorites, allOrderedWithExtras]);
  const totalTools = NAV.reduce((n, s) => n + s.items.length, 0) + 1;
  const moreActive = !PRIMARY_NAV.some((p) => pathIsActive(activePath, p.path));
  const popout = isPopoutWindow(location.search, typeof window !== 'undefined' ? window.name : '');
  const gpu = system?.system?.gpu;
  const sys = system?.system;
  const ai = system?.ai;
  const isSidebar = appearance.nav === 'sidebar';
  const framedProfile = workspaceProfileFor(activePath);
  const framedPath = framedProfile?.chrome === 'framed' ? activePath : '';
  const effectPlugins = BUILTIN_PLUGINS.filter((p) => p.kind !== 'midi');
  const midiPlugins = BUILTIN_PLUGINS.filter((p) => p.kind === 'midi');

  function toggleMore(el?: HTMLElement) {
    if (megaOpen === 'more') {
      setMegaOpen(null);
      return;
    }
    if (el && typeof window !== 'undefined' && headerRef.current) {
      const header = headerRef.current.getBoundingClientRect();
      const trigger = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const width = Math.min(980, vw - 24);
      const triggerLeft = trigger.left - header.left;
      const maxLeft = Math.max(12, vw - width - 12);
      const left = Math.max(12, Math.min(triggerLeft, maxLeft));
      const caret = Math.max(24, Math.min(width - 24, trigger.left + trigger.width / 2 - header.left - left));
      setMenuPos({ left, width, caret });
    }
    setToolbarPanel(null);
    setAppearanceOpen(false);
    setMegaOpen('more');
  }

  function toggleToolbarPanel(panel: Exclude<ToolbarPanel, null>) {
    setToolbarPanel((cur) => (cur === panel ? null : panel));
    setMegaOpen(null);
    setAppearanceOpen(false);
  }

  function popOutModule(path: string, label: string) {
    const win = openToolWindow(path);
    if (win) {
      toast.success(`${label} opened in its own window. It keeps running when you change pages here.`);
      setMegaOpen(null);
    } else {
      toast.error('The browser blocked the new window. Allow pop-ups for this site and try again.');
    }
  }

  function popCurrentOut() {
    const label = current?.label || 'Dashboard';
    const win = openToolWindow(activePath);
    if (win) toast.success(`${label} opened in its own window. It keeps running when you change pages here.`);
    else toast.error('The browser blocked the new window. Allow pop-ups for this site and try again.');
  }

  function switchNavMode() {
    updateAppearance({ nav: isSidebar ? 'deck' : 'sidebar' });
    setToolbarPanel(null);
    toast.info(isSidebar ? 'Horizontal navigation enabled.' : 'Vertical navigation enabled. Use the sidebar button to collapse it.');
  }

  const shellDataValue = useMemo(() => ({ jobs, activity, update: updateStatus, loadedAt, refresh: refreshShell }), [jobs, activity, updateStatus, loadedAt, refreshShell]);

  const sidebarSections = useMemo(() => {
    const sections = orderedSections.map((sec) => ({ label: sec.label, items: sec.label === 'Studio' ? [...sec.items, WHATS_NEW_ITEM] : sec.items }));
    return sections;
  }, [orderedSections]);

  if (popout) {
    const PopIcon = current?.icon || LayoutDashboard;
    const fixedAppChrome = FIXED_APP_WINDOW_PATHS.has(activePath);
    const pickOptions = [...NAV.map((sec) => ({ label: sec.label, items: sec.items })), { label: 'Studio', items: [WHATS_NEW_ITEM] }];
    return (
      <div className={cx('popout-shell', 'app-window', fixedAppChrome && 'has-native-fixed')}>
        <header className="popout-bar">
          <NavLink to={popoutUrl(activePath)} className="popout-brand" title={MODUS_BRAND_TIP}>
            <BrandMark size={30} />
            <span className="brand-name">MOD<span className="brand-hot">U</span>S<span className="brand-dot">.</span></span>
          </NavLink>
          <span className="popout-divider" aria-hidden="true" />
          <div className="popout-tool-pick">
            <PopIcon size={15} />
            <select value={current?.path || activePath} onChange={(e) => navigate(popoutUrl(e.target.value))} aria-label="Switch tool in this window" title="Switch tool in this window">
              {pickOptions.map((sec) => (
                <optgroup label={sec.label} key={sec.label}>
                  {sec.items.map((item) => <option key={item.path} value={item.path}>{item.label}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="popout-actions">
            <span className="popout-window-tag" title="This module runs as an independent window. Other MODUS windows stay open when you change pages in the main window.">APP WINDOW</span>
            <Link className="btn btn-sm" to={activePath} onClick={() => { window.name = ''; }} title="Open the full MODUS interface in this window">
              <Maximize2 size={13} /><span>Full app</span>
            </Link>
            <button type="button" className="btn btn-sm btn-icon" onClick={() => window.close()} aria-label="Close window" title="Close this window"><X size={15} /></button>
          </div>
        </header>
        {!fixedAppChrome && <NowPlayingBar />}
        <main className={cx('content', 'popout-content', framedPath && 'has-workspace-frame', fixedAppChrome && 'is-native-fixed')}>
          {framedPath ? <WorkspaceFrame moduleId={framedPath}>{children}</WorkspaceFrame> : children}
        </main>
      </div>
    );
  }

  return (
    <ShellDataContext.Provider value={shellDataValue}>
      <div className={cx('app-shell', megaOpen && 'mega-open', isSidebar && 'is-sidebar-nav')}>
        {mobileOpen && <div className="sidebar-overlay" onClick={() => setMobileOpen(false)} />}
        <aside className={cx('sidebar mobile-nav', mobileOpen && 'open')} aria-label="Main navigation">
          <div className="brand-block" title={MODUS_BRAND_TIP}>
            <BrandMark size={40} />
            <div className="sidebar-brand-text">
              <div className="brand-name">MOD<span className="brand-hot">U</span>S<span className="brand-dot">.</span></div>
              <div className="brand-sub" title={studioName}>{studioName.toUpperCase()}</div>
            </div>
            <button className="btn btn-ghost btn-icon sidebar-close" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X size={18} /></button>
          </div>
          <nav className="nav-scroll" aria-label="All modules">
            {favoriteItems.length > 0 && (
              <div className="nav-section nav-favorites">
                <div className="nav-label"><Star size={11} fill="currentColor" /> Favorites</div>
                {favoriteItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink key={`fav-${item.path}`} to={item.path} end={item.path === '/'} className={() => cx('nav-item', pathIsActive(activePath, item.path) && 'active')} title={item.desc}>
                      <Icon size={16} strokeWidth={1.9} /><span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </div>
            )}
            {sidebarSections.map((section) => (
              <div className="nav-section" key={section.label}>
                <div className="nav-label">{section.label}</div>
                {section.items.map((item) => (
                  <NavLink key={item.path} to={item.path} end={item.path === '/'} className={() => cx('nav-item', pathIsActive(activePath, item.path) && 'active')} title={item.path === '/download' && updateBadge ? `${item.desc} — update available on GitHub` : item.desc}>
                    <item.icon size={16} strokeWidth={1.9} />
                    <span>{item.label}</span>
                    {item.path === '/download' && updateBadge && <span className="nav-update-badge" title="New update on GitHub">Update</span>}
                    {item.path === '/core' && <span className="nav-ai-dot" title="AI assistant" />}
                    {navPrefs.favorites.includes(item.path) && <Star size={11} className="nav-fav-mark" fill="currentColor" />}
                    {visitedSet.has(item.path) && item.path !== activePath && (
                      <span className="nav-live-dot" title="Open and kept running in the background" aria-label="Kept running in the background" />
                    )}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
          <div className="sidebar-foot">
            <div className="sidebar-foot-row"><ShieldCheck size={14} /><span>LOCAL STUDIO</span><span className="sidebar-version">v{APP_VERSION}</span></div>
            <div className="sidebar-foot-note">Local-first. No sign-in. Your files stay on this computer unless you choose an external endpoint.</div>
          </div>
        </aside>

        <div className="main-area">
          <header className={cx('topdeck', megaOpen && 'is-open')} ref={headerRef} onMouseLeave={() => setMegaOpen(null)}>
            <div className="topdeck-bar">
              <button className="topdeck-icon-btn topdeck-mobile" onClick={() => setMobileOpen(true)} aria-label="Open menu"><Menu size={18} /></button>
              <button
                type="button"
                className="topdeck-side-toggle"
                onClick={() => setCollapsed((v) => !v)}
                title={collapsed ? 'Expand vertical navigation' : 'Collapse vertical navigation'}
                aria-label={collapsed ? 'Expand vertical navigation' : 'Collapse vertical navigation'}
                aria-expanded={!collapsed}
              ><Menu size={16} /><span>{collapsed ? 'Expand navigation' : 'Collapse navigation'}</span></button>
              <span className="topdeck-side-title">MODUS <em>·</em> {activePath === '/' ? 'Dashboard' : current?.label || 'Studio'}</span>
              <NavLink to="/" className="topdeck-brand" title={`MODUS Studio — ${MODUS_MEANING} · Back to Dashboard`} aria-label="MODUS Studio — Back to Dashboard">
                <BrandMark size={34} />
                <span className="topdeck-brand-text">
                  <span className="brand-name">MOD<span className="brand-hot">U</span>S</span>
                  <span className="studio-row">
                    <span className="studio-rule" aria-hidden="true" />
                    <span className="studio-word">STUDIO</span>
                    <span className="studio-dot" aria-hidden="true" />
                  </span>
                </span>
              </NavLink>

              <nav className="topdeck-nav" aria-label="Primary navigation">
                {orderedPrimary.map((item) => {
                  const Icon = item.icon;
                  const desc = primaryItem(item.path)?.label === 'Image Studio' ? 'Image Studio — canvas, layers, masks, properties and effects'
                    : primaryItem(item.path)?.label === 'Video Studio' ? 'Video Studio — preview monitors, timeline, media, effects, mixer and properties'
                    : primaryItem(item.path)?.label === 'Music Studio' ? 'Music Studio — arrangement, piano roll, mixer, instruments, effects and recording'
                    : primaryItem(item.path)?.label === 'Audio Studio' ? 'Audio Studio — audio editor, effects, restoration and synthesis'
                    : primaryItem(item.path)?.label === 'Streaming Studio' ? 'Streaming Studio — OBS and Streamlabs workspace modes'
                    : primaryItem(item.path)?.label === 'VTuber Studio' ? 'VTuber Studio — avatar preview, tracking, poses, animation, model, expressions, accessories and webcam'
                    : navByPath(item.path)?.desc || item.label;
                  const isActive = pathIsActive(activePath, item.path);
                  return (
                    <div className="topdeck-item" key={item.path}>
                      <NavLink
                        to={item.path}
                        end={item.path === '/'}
                        className={cx('topdeck-link', 'topdeck-tab', isActive && 'active')}
                        title={desc}
                        data-tip={desc}
                        aria-label={`${item.label} — ${desc}`}
                      >
                        <Icon size={14} strokeWidth={1.9} />
                        <span>{item.label}</span>
                      </NavLink>
                    </div>
                  );
                })}
                <div className="topdeck-item">
                  <button
                    type="button"
                    className={cx('topdeck-link', 'topdeck-more', (megaOpen === 'more' || moreActive) && 'active', megaOpen === 'more' && 'open')}
                    onClick={(e) => toggleMore(e.currentTarget)}
                    aria-expanded={megaOpen === 'more'}
                    aria-haspopup="true"
                    aria-label="More modules and tools"
                    title="More modules, administrative tools, favorites and navigation order"
                    data-tip="More — remaining modules, admin tools, favorites and order"
                  >
                    <MoreHorizontal size={15} strokeWidth={1.9} />
                    <span>More</span>
                    <ChevronDown size={12} className="topdeck-chevron" />
                  </button>
                </div>
              </nav>
            </div>

            <div className="topdeck-subbar">
              <div className="subbar-context">
                {current ? (
                  <>
                    <span className="subbar-current-icon"><current.icon size={13} /></span>
                    <span className="subbar-current">{current.label}</span>
                    <span className="subbar-sep">/</span>
                    <span className="subbar-section">{current.section}</span>
                  </>
                ) : (
                  <><span className="subbar-current-icon"><LayoutDashboard size={13} /></span><span className="subbar-current">MODUS Studio</span></>
                )}
              </div>
              <div className="topdeck-actions">
                <div className="project-switch" title="Active project — used as the default in studios">
                  <span className="project-switch-label">PROJECT</span>
                  <select value={activeProjectId} onChange={(e) => setActiveProjectId(e.target.value)} className="project-select" aria-label="Active project">
                    <option value="">All projects</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  <ChevronDown size={12} className="project-switch-arrow" />
                </div>
                <button type="button" className="cmd-trigger" onClick={() => { setPaletteOpen(true); setToolbarPanel(null); }} aria-label="Open command palette (Ctrl K)">
                  <Search size={14} /><span className="cmd-text">Search modules, tools or projects…</span><span className="cmd-key">Ctrl K</span>
                </button>

                <button type="button" className="topdeck-icon-btn tb-trigger topbar-nav-toggle" onClick={switchNavMode} title={isSidebar ? 'Use horizontal top navigation' : 'Use vertical navigation'} aria-label={isSidebar ? 'Use horizontal top navigation' : 'Use vertical navigation'}>
                  <Menu size={15} />
                </button>
                <button type="button" className={cx('topdeck-icon-btn tb-trigger', toolbarPanel === 'hardware' && 'is-active')} onClick={() => toggleToolbarPanel('hardware')} title="Hardware information" aria-label="Hardware information">
                  <Cpu size={15} />
                </button>
                <button type="button" className={cx('topdeck-icon-btn tb-trigger', toolbarPanel === 'tasks' && 'is-active')} onClick={() => toggleToolbarPanel('tasks')} title={`Background tasks — ${activeTasks.length} active`} aria-label={`Background tasks, ${activeTasks.length} active`}>
                  <ListChecks size={15} />
                  {activeTasks.length > 0 && <span className="tb-count tb-count-live">{activeTasks.length}</span>}
                </button>
                <button type="button" className={cx('topdeck-icon-btn tb-trigger', toolbarPanel === 'notifications' && 'is-active')} onClick={() => toggleToolbarPanel('notifications')} title={`Notifications${noticeCount ? ` — ${noticeCount} new` : ''}`} aria-label={`Notifications, ${noticeCount} new`}>
                  <Bell size={15} />
                  {noticeCount > 0 && <span className="tb-count">{noticeCount}</span>}
                </button>
                <button type="button" className={cx('topdeck-icon-btn tb-trigger', toolbarPanel === 'integrations' && 'is-active')} onClick={() => toggleToolbarPanel('integrations')} title="Connected integrations" aria-label="Connected integrations">
                  <Plug size={15} />
                </button>
                <button type="button" className={cx('topdeck-icon-btn tb-trigger', toolbarPanel === 'plugins' && 'is-active')} onClick={() => toggleToolbarPanel('plugins')} title="Plugin status" aria-label="Plugin status">
                  <Puzzle size={15} />
                </button>
                <button type="button" className={cx('topdeck-icon-btn tb-trigger', toolbarPanel === 'account' && 'is-active')} onClick={() => toggleToolbarPanel('account')} title="Account and team access" aria-label="Account and team access">
                  <Users size={15} />
                </button>
                <span className="subbar-divider" aria-hidden="true" />
                <button
                  type="button"
                  className={cx('topdeck-icon-btn appearance-trigger', appearanceOpen && 'is-active')}
                  onClick={() => { setAppearanceOpen((v) => !v); setMegaOpen(null); setToolbarPanel(null); }}
                  aria-label="Appearance, layout and windows"
                  aria-expanded={appearanceOpen}
                  title="Appearance, layout and windows"
                ><Palette size={15} /></button>
                <button type="button" className="topdeck-icon-btn" onClick={popCurrentOut} aria-label={`Pop out ${current?.label || 'Dashboard'} in its own window`} title={`Open ${current?.label || 'Dashboard'} in its own independent window`}>
                  <ExternalLink size={14} />
                </button>
                <NavLink to="/whats-new" className={({ isActive }) => cx('topbar-tab', isActive && 'active')} title="Current version and full update log">
                  <Sparkles size={13} />
                  <span className="topbar-tab-label">What's New</span>
                  <span className="topbar-tab-ver">v{APP_VERSION_SHORT}</span>
                  {updateBadge && <i className="topbar-update-dot" title="Update available" />}
                </NavLink>
                <button type="button" className="engine-pill tb-trigger" onClick={() => toggleToolbarPanel('hardware')} title={gpu ? `${gpu.name} · ${gpu.memoryUsedMb}/${gpu.memoryTotalMb} MB VRAM · ${gpu.utilization}%` : 'No NVIDIA GPU metrics available'} aria-label="Hardware information">
                  <span className="pulse-dot" />
                  <span className="engine-text">{brandShort(gpu?.name)}</span>
                </button>
              </div>
            </div>

            {megaOpen === 'more' && (
              <div
                className={cx('mega-panel', 'mega-panel-all', customizing && 'is-customizing')}
                role="menu"
                aria-label="All modules and tools"
                style={menuPos ? { left: menuPos.left, width: menuPos.width, ['--mega-caret-x' as any]: `${menuPos.caret}px` } : undefined}
              >
                <div className="mega-head">
                  <div>
                    <div className="mega-title">Modules &amp; tools</div>
                    <div className="mega-sub">Search every studio, favorite the ones you use most and arrange navigation in your own order.</div>
                  </div>
                  <div className="mega-head-actions">
                    <label className="mega-search">
                      <Search size={14} />
                      <input
                        ref={megaSearchRef}
                        value={megaQuery}
                        onChange={(e) => setMegaQuery(e.target.value)}
                        placeholder="Search modules and tools…"
                        aria-label="Search modules and tools"
                      />
                      {megaQuery && <button type="button" onClick={() => setMegaQuery('')} aria-label="Clear module search"><X size={12} /></button>}
                    </label>
                    <button type="button" className={cx('btn btn-sm', customizing && 'btn-primary')} onClick={() => setCustomizing((v) => !v)} title="Favorite and reorder modules">
                      <Settings size={13} />{customizing ? 'Done' : 'Customize'}
                    </button>
                    {(navPrefs.favorites.length > 0 || navPrefs.order.length > 0) && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => { navPrefs.reset(); toast.info('Navigation order and favorites reset.'); }} title="Reset favorites and custom order">
                        <RotateCcw size={13} />Reset
                      </button>
                    )}
                  </div>
                </div>

                {favoriteItems.length > 0 && (
                  <div className="mega-favorites">
                    <span className="mega-favorites-label"><Star size={11} fill="currentColor" /> Favorites</span>
                    <div className="mega-fav-chips">
                      {favoriteItems.map((item) => {
                        const Icon = item.icon;
                        return (
                          <Link key={`chip-${item.path}`} to={item.path} className={cx('mega-fav-chip', pathIsActive(activePath, item.path) && 'active')} onClick={() => setMegaOpen(null)} title={item.desc}>
                            <Icon size={12} /><span>{item.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                )}

                {customizing && (
                  <div className="mega-customize-note">Customize mode: use ★ to add or remove a favorite and the arrows to move a module in its group. The top navigation and sidebar follow this order.</div>
                )}

                {moreGroups.length === 0 && <div className="mega-empty">No modules match “{megaQuery}”. Try “image”, “audio”, “caption” or “render”.</div>}

                {moreGroups.map((sec) => (
                  <div className="mega-section" key={sec.label}>
                    <div className="mega-section-title">{sec.label}<span>{SECTION_BLURB[sec.label]}</span></div>
                    <div className="mega-grid">
                      {sec.items.map((item, idx) => {
                        const Icon = item.icon;
                        const itemActive = pathIsActive(activePath, item.path);
                        const isFav = navPrefs.favorites.includes(item.path);
                        const inBaseList = sec.allPaths.includes(item.path);
                        const canMove = customizing && inBaseList && !megaQuery.trim();
                        return (
                          <div key={item.path} className={cx('mega-card-wrap', itemActive && 'active', isFav && 'is-fav')}>
                            <NavLink to={item.path} end={item.path === '/'} role="menuitem" className={cx('mega-card', itemActive && 'active')} title={item.desc} onClick={() => setMegaOpen(null)}>
                              <span className="mega-card-icon"><Icon size={17} strokeWidth={1.9} /></span>
                              <span className="mega-card-text">
                                <strong>
                                  {item.label}
                                  {item.path === '/download' && updateBadge && <span className="nav-update-badge" title="New update on GitHub">Update</span>}
                                  {item.path === '/core' && <span className="nav-ai-dot" title="AI assistant" />}
                                </strong>
                                <span className="mega-desc">{item.desc}</span>
                              </span>
                              {visitedSet.has(item.path) && item.path !== activePath && <span className="nav-live-dot" title="Kept running in the background" />}
                            </NavLink>
                            <div className="mega-card-actions">
                              <button type="button" className="mega-mini-btn mega-pop-btn" onClick={(e) => { e.preventDefault(); e.stopPropagation(); popOutModule(item.path, item.label); }} title={`Open ${item.label} in its own window`} aria-label={`Open ${item.label} in a new window`}>
                                <ExternalLink size={11} />
                              </button>
                              <button type="button" className={cx('mega-mini-btn', isFav && 'is-on')} onClick={() => navPrefs.toggleFavorite(item.path)} title={isFav ? `Remove ${item.label} from favorites` : `Add ${item.label} to favorites`} aria-label={isFav ? `Remove ${item.label} from favorites` : `Add ${item.label} to favorites`} aria-pressed={isFav}>
                                <Star size={11} fill={isFav ? 'currentColor' : 'none'} />
                              </button>
                              {customizing && (
                                <>
                                  <button type="button" className="mega-mini-btn" disabled={!canMove || idx === 0} onClick={() => navPrefs.moveItem(item.path, -1, sec.allPaths)} title="Move earlier" aria-label={`Move ${item.label} earlier`}><ChevronUp size={11} /></button>
                                  <button type="button" className="mega-mini-btn" disabled={!canMove || idx === sec.items.length - 1} onClick={() => navPrefs.moveItem(item.path, 1, sec.allPaths)} title="Move later" aria-label={`Move ${item.label} later`}><ChevronDown size={11} /></button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <div className="mega-foot">
                  <span><ShieldCheck size={12} /> LOCAL STUDIO · v{APP_VERSION}</span>
                  <span>{totalTools} tools · {favoriteItems.length} favorite{favoriteItems.length === 1 ? '' : 's'} · Ctrl K to search</span>
                </div>
              </div>
            )}

            {toolbarPanel && (
              <div className="tb-popover" role="dialog" aria-label={toolbarPanel} data-panel={toolbarPanel}>
                {toolbarPanel === 'notifications' && (
                  <>
                    <div className="tb-pop-head">
                      <div><div className="tb-pop-title"><Bell size={15} />Notifications</div><div className="tb-pop-sub">Live status from tasks, updates and local services.</div></div>
                      {visibleNotices.length > 0 && <button type="button" className="tb-link-btn" onClick={() => dismissNotices(visibleNotices.map((n) => n.id))}>Clear all</button>}
                    </div>
                    <div className="tb-pop-body">
                      {visibleNotices.length === 0 ? (
                        <div className="tb-empty"><CheckCircle2 size={20} /><strong>No new notifications</strong><span>Failed tasks, running renders, updates and offline services will appear here.</span></div>
                      ) : visibleNotices.map((n) => {
                        const Icon = n.icon;
                        const inner = (
                          <>
                            <span className={cx('tb-notice-icon', n.tone)}><Icon size={14} /></span>
                            <span className="tb-notice-text"><strong>{n.title}</strong><span>{n.detail}</span>{n.at && <em>{timeAgo(n.at)}</em>}</span>
                            {n.to && <ArrowRight size={13} />}
                          </>
                        );
                        return n.to ? (
                          <Link key={n.id} to={n.to} className="tb-notice" onClick={() => { setToolbarPanel(null); dismissNotices([n.id]); }}>{inner}</Link>
                        ) : (
                          <div key={n.id} className="tb-notice">{inner}</div>
                        );
                      })}
                    </div>
                    <div className="tb-pop-foot"><Link to="/renders" onClick={() => setToolbarPanel(null)}>Open Render Center</Link><Link to="/download" onClick={() => setToolbarPanel(null)}>Check updates</Link></div>
                  </>
                )}

                {toolbarPanel === 'tasks' && (
                  <>
                    <div className="tb-pop-head">
                      <div><div className="tb-pop-title"><ListChecks size={15} />Background tasks</div><div className="tb-pop-sub">{activeTasks.length} active · {jobs.length} recent job{jobs.length === 1 ? '' : 's'}</div></div>
                      <button type="button" className="tb-link-btn" onClick={refreshShell}><RefreshCw size={12} />Refresh</button>
                    </div>
                    <div className="tb-pop-body">
                      {jobs.length === 0 ? (
                        <div className="tb-empty"><ListChecks size={20} /><strong>No background tasks</strong><span>Renders, conversions and exports appear here while they run and after they finish.</span></div>
                      ) : jobs.slice(0, 9).map((j) => (
                        <div key={j.id} className="tb-task-row">
                          <span className={cx('tb-task-icon', j.status)}>{j.status === 'done' ? <CheckCircle2 size={14} /> : j.status === 'failed' ? <XCircle size={14} /> : j.status === 'running' ? <Play size={13} /> : <Clock size={14} />}</span>
                          <div className="tb-task-main">
                            <strong>{j.label}</strong>
                            <span>{j.status === 'running' ? `Running ${Math.round(j.progress || 0)}%` : `${statusLabel(j.status)} · ${timeAgo(j.created_at)}`}</span>
                            {j.status === 'running' && <div className="wsf-task-bar"><i style={{ width: `${Math.max(2, Math.min(100, j.progress || 0))}%` }} /></div>}
                          </div>
                          <span className={cx('wsf-task-badge', j.status)}>{statusLabel(j.status)}</span>
                        </div>
                      ))}
                    </div>
                    <div className="tb-pop-foot"><Link to="/renders" onClick={() => setToolbarPanel(null)}>Open Render Center</Link><Link to="/workflows" onClick={() => setToolbarPanel(null)}>Workflows</Link></div>
                  </>
                )}

                {toolbarPanel === 'integrations' && (
                  <>
                    <div className="tb-pop-head">
                      <div><div className="tb-pop-title"><Plug size={15} />Connected integrations</div><div className="tb-pop-sub">Local engines and services from your current settings.</div></div>
                      <Link to="/settings" className="tb-link-btn" onClick={() => setToolbarPanel(null)}>Configure</Link>
                    </div>
                    <div className="tb-pop-body">
                      {[
                        { name: 'Local procedural engine', detail: 'Image, motion and audio tools on this computer', ok: true, configured: true, state: 'Ready' },
                        { name: 'ComfyUI', detail: ai?.comfyui?.reachable ? `${ai.comfyui.url} · ${ai.comfyui.checkpoints?.length ?? 0} checkpoint(s)` : ai?.comfyui?.url || 'No ComfyUI URL set', ok: Boolean(ai?.comfyui?.reachable), configured: Boolean(ai?.comfyui?.url) },
                        { name: 'Local LLM', detail: ai?.llm?.reachable ? `${ai.llm.model || 'Model'} · ${ai.llm.url}` : ai?.llm?.url || 'Optional OpenAI-compatible endpoint', ok: Boolean(ai?.llm?.reachable), configured: Boolean(ai?.llm?.configured || ai?.llm?.url) },
                        { name: 'Whisper speech-to-text', detail: ai?.whisper?.reachable ? ai.whisper.url : ai?.whisper?.url || 'Optional local transcription server', ok: Boolean(ai?.whisper?.reachable), configured: Boolean(ai?.whisper?.configured || ai?.whisper?.url) },
                        { name: 'Blender', detail: ai?.blender?.available ? `${ai.blender.version || 'Blender'} · ${ai.blender.path || 'available'}` : 'Not configured', ok: Boolean(ai?.blender?.available || sys?.tools?.blender?.available), configured: Boolean(ai?.blender?.available || sys?.tools?.blender?.available) },
                      ].map((s) => (
                        <div key={s.name} className="tb-integration-row">
                          <span className={cx('tb-service-dot', s.ok && 'on')} />
                          <div><strong>{s.name}</strong><span>{s.detail}</span></div>
                          <em className={s.ok ? 'ok' : s.configured ? 'warn' : ''}>{s.ok ? 'Connected' : s.configured ? 'Offline' : 'Not set'}</em>
                        </div>
                      ))}
                      <div className="tb-note"><ShieldCheck size={12} />Social Publisher and streaming destinations have their own connection panels inside those studios.</div>
                    </div>
                    <div className="tb-pop-foot"><Link to="/settings" onClick={() => setToolbarPanel(null)}>Open Settings</Link><Link to="/models" onClick={() => setToolbarPanel(null)}>Model Manager</Link></div>
                  </>
                )}

                {toolbarPanel === 'plugins' && (
                  <>
                    <div className="tb-pop-head">
                      <div><div className="tb-pop-title"><Puzzle size={15} />Plugin status</div><div className="tb-pop-sub">Audio plugins available in this build.</div></div>
                    </div>
                    <div className="tb-pop-body">
                      <div className="tb-plugin-stats">
                        <div><strong>{effectPlugins.length}</strong><span>Effect plugins</span></div>
                        <div><strong>{midiPlugins.length}</strong><span>MIDI plugins</span></div>
                        <div><strong>{BUILTIN_PLUGINS.length}</strong><span>Native total</span></div>
                      </div>
                      <div className="tb-plugin-list">
                        {BUILTIN_PLUGINS.slice(0, 6).map((p) => (
                          <div key={p.id} className="tb-plugin-row"><span className="tb-service-dot on" /><strong>{p.name}</strong><em>{p.kind === 'midi' ? 'MIDI' : 'Effect'}</em></div>
                        ))}
                        {BUILTIN_PLUGINS.length > 6 && <div className="tb-note">+ {BUILTIN_PLUGINS.length - 6} more built-in plugins in Music Studio.</div>}
                      </div>
                      <div className="tb-plugin-warning">
                        <strong>External plugin formats</strong>
                        <span>VST3, VST2, AU, CLAP and LV2 binary hosting is not part of this build. MODUS uses its native browser audio engine.</span>
                      </div>
                      <div className="tb-note"><ShieldCheck size={12} />Project files store native plugin settings and custom parameters.</div>
                    </div>
                    <div className="tb-pop-foot"><Link to="/music-pro" onClick={() => setToolbarPanel(null)}>Open Music Studio</Link><Link to="/guides" onClick={() => setToolbarPanel(null)}>Plugin guide</Link></div>
                  </>
                )}

                {toolbarPanel === 'account' && (
                  <>
                    <div className="tb-pop-head">
                      <div><div className="tb-pop-title"><Users size={15} />Account &amp; team</div><div className="tb-pop-sub">MODUS runs locally on this computer.</div></div>
                    </div>
                    <div className="tb-pop-body">
                      <div className="tb-account-card">
                        <span className="tb-account-avatar">{(user?.name || 'M').slice(0, 1).toUpperCase()}</span>
                        <div>
                          <strong>{user?.name || 'Local Studio Owner'}</strong>
                          <span>{user?.email || 'No email — local profile'}</span>
                          <em>{studioName} · Local owner</em>
                        </div>
                      </div>
                      <div className="tb-account-row"><span>Workspace</span><strong>{studioName}</strong></div>
                      <div className="tb-account-row"><span>Access</span><strong>{isAccessLabel(user?.role)}</strong></div>
                      <div className="tb-account-row"><span>Sign-in</span><strong>Not used (local-only)</strong></div>
                      <div className="tb-note"><ShieldCheck size={12} />Team invites, cloud roles and remote sharing are not enabled. Projects, assets and settings are stored on this computer.</div>
                      <div className="tb-account-actions">
                        <Link to="/projects" className="btn btn-sm" onClick={() => setToolbarPanel(null)}><FolderKanban size={13} />Projects</Link>
                        <Link to="/settings" className="btn btn-sm" onClick={() => setToolbarPanel(null)}><Settings size={13} />Studio settings</Link>
                      </div>
                    </div>
                  </>
                )}

                {toolbarPanel === 'hardware' && (
                  <>
                    <div className="tb-pop-head">
                      <div><div className="tb-pop-title"><Cpu size={15} />Hardware information</div><div className="tb-pop-sub">Live local system and render engine status.</div></div>
                      <button type="button" className="tb-link-btn" onClick={refreshShell}><RefreshCw size={12} />Refresh</button>
                    </div>
                    <div className="tb-pop-body">
                      {gpu ? (
                        <div className="tb-hw-card">
                          <div className="tb-hw-row"><span><Cpu size={12} />Graphics</span><strong>{gpu.name}</strong></div>
                          <div className="tb-hw-bar"><i style={{ width: `${Math.max(2, Math.min(100, gpu.memoryTotalMb ? (gpu.memoryUsedMb / gpu.memoryTotalMb) * 100 : 0))}%` }} /></div>
                          <div className="tb-hw-sub">{gpu.memoryUsedMb} / {gpu.memoryTotalMb} MB VRAM · {gpu.utilization}% load · {gpu.temperature}°C</div>
                        </div>
                      ) : (
                        <div className="tb-hw-card"><div className="tb-hw-row"><span><Cpu size={12} />Graphics</span><strong>CPU mode</strong></div><div className="tb-hw-sub">No NVIDIA GPU metrics found. FFmpeg, Sharp and browser audio run on the CPU.</div></div>
                      )}
                      <div className="tb-hw-grid">
                        <div><span><MemoryStick size={12} />Memory</span><strong>{sys?.memory ? `${formatBytes(sys.memory.used)} / ${formatBytes(sys.memory.total)}` : '—'}</strong></div>
                        <div><span><HardDrive size={12} />Disk</span><strong>{sys?.disk ? `${formatBytes(sys.disk.free)} free` : '—'}</strong></div>
                        <div><span><Activity size={12} />Processor</span><strong>{sys?.cpu?.cores ? `${sys.cpu.cores} threads` : '—'}</strong></div>
                        <div><span>Platform</span><strong>{sys?.platform || '—'}</strong></div>
                      </div>
                      {sys?.cpu?.model && <div className="tb-note">{sys.cpu.model} · load {Number(sys.cpu.load || 0).toFixed(2)}</div>}
                      <div className="tb-hw-tools">
                        <span className={sys?.tools?.ffmpeg ? 'ok' : 'off'}>FFmpeg</span>
                        <span className={sys?.tools?.blender?.available ? 'ok' : 'off'}>Blender</span>
                        <span className="ok">Sharp</span>
                        <span className="ok">Web Audio</span>
                      </div>
                      <div className="tb-note"><ShieldCheck size={12} />Library storage: {formatBytes(Number(system?.storageBytes || 0))}. Hardware metrics refresh with Settings and Dashboard refreshes.</div>
                    </div>
                    <div className="tb-pop-foot"><Link to="/settings" onClick={() => setToolbarPanel(null)}>Open Settings</Link><Link to="/models" onClick={() => setToolbarPanel(null)}>Model Manager</Link></div>
                  </>
                )}
              </div>
            )}

            {appearanceOpen && (
              <div className="appearance-popover" role="dialog" aria-label="Appearance, layout and windows">
                <AppearanceControls onClose={() => setAppearanceOpen(false)} />
              </div>
            )}
          </header>
          <NowPlayingBar />
          <main className={cx('content', framedPath && 'has-workspace-frame')}>
            {framedPath ? <WorkspaceFrame moduleId={framedPath}>{children}</WorkspaceFrame> : children}
          </main>
        </div>

        {paletteOpen && (
          <div className="palette-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setPaletteOpen(false); }}>
            <div className="palette" role="dialog" aria-modal="true" aria-label="Global command palette">
              <div className="palette-input-row">
                <Command size={17} />
                <input
                  ref={paletteInputRef}
                  value={paletteQuery}
                  onChange={(e) => setPaletteQuery(e.target.value)}
                  placeholder="Jump to a studio, tool or project…"
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') { e.preventDefault(); setPaletteIndex((i) => Math.min(results.length - 1, i + 1)); }
                    if (e.key === 'ArrowUp') { e.preventDefault(); setPaletteIndex((i) => Math.max(0, i - 1)); }
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && results[paletteIndex]?.kind === 'route') {
                      e.preventDefault();
                      const hit = results[paletteIndex];
                      popOutModule(hit.path, hit.label);
                      setPaletteOpen(false);
                      setPaletteQuery('');
                      return;
                    }
                    if (e.key === 'Enter' && results[paletteIndex]) { e.preventDefault(); go(results[paletteIndex]); }
                  }}
                />
                <span className="cmd-key">ESC</span>
              </div>
              <div className="palette-results">
                {results.length === 0 && <div className="palette-empty">No matches. Try “image”, “music”, “clips” or a project name.</div>}
                {results.map((r, i) => {
                  const Icon = r.icon;
                  return (
                    <button key={`${r.kind}-${r.id}`} className={cx('palette-item', i === paletteIndex && 'active')} onMouseEnter={() => setPaletteIndex(i)} onClick={() => go(r)}>
                      <span className="palette-icon"><Icon size={17} /></span>
                      <span className="palette-text"><strong>{r.label}</strong><span>{r.sub}</span></span>
                      {r.kind === 'route' ? <span className="palette-tag">OPEN</span> : <span className="palette-tag">PROJECT</span>}
                    </button>
                  );
                })}
              </div>
              <div className="palette-foot"><span><CircleDot size={11} /> {totalTools} tools · {favoriteItems.length} favorite{favoriteItems.length === 1 ? '' : 's'}</span><span>↑↓ move · Enter open · Ctrl+Enter new window</span></div>
            </div>
          </div>
        )}
        <UpdatePopup />
        <WelcomeModal />
      </div>
    </ShellDataContext.Provider>
  );
}

function isAccessLabel(role?: string): string {
  if (role === 'owner') return 'Local owner · full access';
  if (role === 'admin') return 'Local admin · full access';
  if (role === 'editor') return 'Editor';
  if (role === 'viewer') return 'Viewer';
  return 'Local owner · full access';
}
