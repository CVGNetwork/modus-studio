import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Sparkles, FolderKanban, Images, Wand2, PenTool, SlidersHorizontal, Clapperboard, Disc3, Music, AudioLines,
  Captions, Scissors, ImagePlay, Box, Workflow, RefreshCw, MonitorPlay, Cpu, Share2, Settings, Search, Menu, X, ChevronDown, Command, CircleDot, ShieldCheck, BookOpen, Radio,
  Palette, ExternalLink, Maximize2, Download, MoreHorizontal, PersonStanding,
} from 'lucide-react';
import { useAuth, useToast, useWorkspace } from '../lib/store';
import { api } from '../lib/api';
import { useVisitedPanes } from '../lib/panes';
import { APP_VERSION, APP_VERSION_SHORT } from '../lib/changelog';
import { initNowPlaying } from '../lib/nowPlaying';
import NowPlayingBar from './NowPlayingBar';
import { BrandMark } from './BrandMark';
import { AppearanceControls } from './AppearanceControls';
import WelcomeModal from './WelcomeModal';
import UpdatePopup from './UpdatePopup';
import { isPopoutWindow, openToolWindow, popoutUrl } from '../lib/windows';
import { cx } from './ui';

export type NavItem = { path: string; label: string; icon: any; desc: string; badge?: string };
export type NavSection = { label: string; items: NavItem[] };

export const NAV: NavSection[] = [
  {
    label: 'Workspace',
    items: [
      { path: '/', label: 'Dashboard', icon: LayoutDashboard, desc: 'Studio overview, system health and active work' },
      { path: '/core', label: 'Creative Core', icon: Sparkles, desc: 'Unified AI production assistant and planner' },
      { path: '/projects', label: 'Projects', icon: FolderKanban, desc: 'Local projects, version history and studio links' },
      { path: '/media', label: 'Media', icon: Images, desc: 'All uploaded content — browse, use or delete any file' },
    ],
  },
  {
    label: 'Create',
    items: [
      { path: '/image', label: 'Image Studio', icon: Wand2, desc: 'Text-to-image, image-to-image and image tools' },
      { path: '/image-pro', label: 'Image Studio Pro', icon: Palette, desc: 'Professional Photoshop and GIMP workspaces on one shared engine' },
      { path: '/design', label: 'Design Studio', icon: PenTool, desc: 'Thumbnails, covers, posters, logos and layered graphics' },
      { path: '/photo', label: 'Photo Studio', icon: SlidersHorizontal, desc: 'Layered photo editing, compositing, color and retouching' },
      { path: '/video', label: 'Video Generation', icon: Clapperboard, desc: 'Text-to-video and image-to-video motion scenes' },
    ],
  },
  {
    label: 'Produce',
    items: [
      { path: '/video-pro', label: 'Video Studio Pro', icon: Palette, desc: 'Seven pro workspaces: edit, motion VFX, encode, audio, puppets, animate and plugins' },
      { path: '/music-videos', label: 'Music Video Studio', icon: Disc3, desc: 'Beat-synced AMV, GMV, lyric and cinematic music videos' },
      { path: '/music-pro', label: 'Music Studio Pro', icon: Music, desc: 'Twelve DAW workspaces, shared engine, instruments, audio editor, mixer, AI music and mastering' },
      { path: '/audio', label: 'Audio Editor', icon: AudioLines, desc: 'Trim, clean, restore, effect and synthesize audio' },
      { path: '/captions', label: 'Caption Studio', icon: Captions, desc: 'Transcribe, style, translate, burn in and export SRT/VTT' },
      { path: '/broadcast', label: 'MODUS Broadcast Studio', icon: Radio, desc: 'OBS-style scenes, templates, widgets, recording and multistream RTMP' },
      { path: '/vtuber', label: 'MODUS VTuber Studio', icon: PersonStanding, desc: '2D and VRM avatar studio: auto-rig, tracking, poses, keyframes, drawing, MIDI, lip sync, emotes, automation and output' },
      { path: '/clipper', label: 'Auto Clipper', icon: Scissors, desc: 'Automatic gameplay highlights for Shorts, Reels and TikTok' },
      { path: '/gif', label: 'GIF Studio', icon: ImagePlay, desc: 'Video and image to GIF, boomerang loops and stickers' },
      { path: '/animation', label: '3D & Animation', icon: Box, desc: '3D scene builder, materials, lights, keyframes and GLB export' },
    ],
  },
  {
    label: 'Automate',
    items: [
      { path: '/workflows', label: 'Workflow Builder', icon: Workflow, desc: 'Visual node pipelines connecting every studio' },
      { path: '/converter', label: 'Media Converter', icon: RefreshCw, desc: 'Batch conversion for video, audio, image, GIF and subtitles' },
      { path: '/renders', label: 'Render Center', icon: MonitorPlay, desc: 'Export queue, progress tracking and job history' },
    ],
  },
  {
    label: 'Studio',
    items: [
      { path: '/models', label: 'Model Manager', icon: Cpu, desc: 'Local models, hardware fit, licenses and ComfyUI checkpoints' },
      { path: '/social', label: 'Social Publisher', icon: Share2, desc: 'Platform connections, clip import, scheduling and verified publishing' },
      { path: '/guides', label: 'How-to Guides', icon: BookOpen, desc: 'Step-by-step guides for every studio and platform' },
      { path: '/download', label: 'Download & Updates', icon: Download, desc: 'Download MODUS from GitHub Releases and install automatic updates' },
      { path: '/settings', label: 'Settings', icon: Settings, desc: 'Connectors, backups and studio preferences' },
    ],
  },
];

const SECTION_BLURB: Record<string, string> = {
  Workspace: 'Plan, organize and keep every production in view.',
  Create: 'Generate images, graphics, photo edits and motion.',
  Produce: 'Edit video, music, audio, captions, clips, GIFs and 3D.',
  Automate: 'Chain studios, convert media and track every render.',
  Studio: 'Manage models, platforms, downloads, updates, help and studio settings.',
};

// Direct tabs on the top bar. Lower tiers drop off first as the window narrows;
// every tool stays reachable from More (and the mobile menu).
const PRIMARY_NAV: { path: string; label: string; icon: any; tier: 'always' | 'sm' | 'md' | 'lg' }[] = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard, tier: 'always' },
  { path: '/media', label: 'Media', icon: Images, tier: 'always' },
  { path: '/projects', label: 'Projects', icon: FolderKanban, tier: 'sm' },
  { path: '/image-pro', label: 'Image Studio Pro', icon: Wand2, tier: 'md' },
  { path: '/video-pro', label: 'Video Studio Pro', icon: Clapperboard, tier: 'always' },
  { path: '/music-pro', label: 'Music Studio Pro', icon: Music, tier: 'md' },
  { path: '/audio', label: 'Audio Editor', icon: AudioLines, tier: 'lg' },
];

type MenuPos = { left: number; width: number; caret: number };

const ALL_NAV = [
  ...NAV.flatMap((s) => s.items.map((i) => ({ ...i, section: s.label }))),
  { path: '/whats-new', label: "What's New", icon: Sparkles, desc: 'Current version and full update log', section: 'Studio' },
];

const WHATS_NEW_ITEM: NavItem = { path: '/whats-new', label: "What's New", icon: Sparkles, desc: 'Current version and full update log' };
const MODUS_MEANING = 'Modular Operations Design Utility System';
const MODUS_BRAND_TIP = `MODUS — ${MODUS_MEANING}`;

function brandShort(gpuName?: string): string {
  if (!gpuName) return 'LOCAL ENGINE';
  const short = gpuName.replace(/NVIDIA|GeForce|AMD|Radeon/gi, '').trim().split(/\s+/).slice(0, 2).join(' ');
  return short || gpuName;
}

export function Shell({ children }: { children: ReactNode }) {
  const { studioName } = useAuth();
  const toast = useToast();
  const { projects, activeProjectId, setActiveProjectId, system } = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [megaOpen, setMegaOpen] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<MenuPos | null>(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [updateBadge, setUpdateBadge] = useState(false);
  const paletteInputRef = useRef<HTMLInputElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  const visited = useVisitedPanes();
  const visitedSet = useMemo(() => new Set(visited), [visited]);
  const rawPath = location.pathname.replace(/\/+$/, '') || '/';
  // /assets is the legacy URL for Media.
  const activePath = rawPath === '/assets' ? '/media' : rawPath;

  const current = useMemo(() => {
    if (activePath === '/') return ALL_NAV[0];
    return ALL_NAV.find((n) => activePath === n.path || activePath.startsWith(n.path + '/')) || null;
  }, [activePath]);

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
  }, [location.pathname]);

  // Start the local Now Playing listeners (native audio players) once for the whole app.
  useEffect(() => { initNowPlaying(); }, []);

  // Show an Update label on the Download & Updates link when GitHub has a newer release.
  useEffect(() => {
    let stopped = false;
    const poll = async () => {
      try {
        const s = await api<any>('/api/update/status');
        if (!stopped) setUpdateBadge(Boolean(s?.pending || s?.download?.busy || (s?.check?.available && s?.check?.file)));
      } catch { /* server offline or restarting */ }
    };
    void poll();
    const timer = setInterval(() => { void poll(); }, 15000);
    return () => { stopped = true; clearInterval(timer); };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        setPaletteQuery('');
        setPaletteIndex(0);
      }
      if (e.key === 'Escape') {
        setPaletteOpen(false);
        setMegaOpen(null);
        setAppearanceOpen(false);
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
    if (paletteOpen) setTimeout(() => paletteInputRef.current?.focus(), 30);
  }, [paletteOpen]);

  const results = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    const navHits = ALL_NAV.filter((n) => !q || `${n.label} ${n.desc} ${n.section}`.toLowerCase().includes(q)).map((n) => ({ kind: 'route' as const, id: n.path, label: n.label, sub: `${n.section} · ${n.desc}`, icon: n.icon, path: n.path }));
    const projectHits = projects.filter((p) => q && p.name.toLowerCase().includes(q)).slice(0, 5).map((p) => ({ kind: 'project' as const, id: p.id, label: p.name, sub: `Project · ${p.type}`, icon: FolderKanban, path: '/projects' }));
    return [...navHits, ...projectHits].slice(0, 12);
  }, [paletteQuery, projects]);

  useEffect(() => setPaletteIndex(0), [paletteQuery]);

  const go = (item: (typeof results)[number]) => {
    if (item.kind === 'project') {
      const proj = projects.find((p) => p.id === item.id);
      if (proj) setActiveProjectId(proj.id);
      navigate('/projects');
    } else {
      navigate(item.path);
    }
    setPaletteOpen(false);
    setPaletteQuery('');
  };

  const gpu = system?.system?.gpu;
  const moreGroups = NAV.map((sec) => ({ label: sec.label, items: sec.label === 'Studio' ? [...sec.items, WHATS_NEW_ITEM] : sec.items }));
  const totalTools = NAV.reduce((n, s) => n + s.items.length, 1);
  const moreActive = !PRIMARY_NAV.some((p) => activePath === p.path || (p.path !== '/' && activePath.startsWith(p.path + '/')));
  const popout = isPopoutWindow(location.search, typeof window !== 'undefined' ? window.name : '');

  // Open the all-tools panel directly below the More button. The left edge
  // lines up with the button when it fits; otherwise the panel shifts in from
  // the viewport edge and the caret still points at the button.
  function toggleMore(el: HTMLElement) {
    if (megaOpen === 'more') { setMegaOpen(null); return; }
    if (typeof window !== 'undefined' && headerRef.current) {
      const header = headerRef.current.getBoundingClientRect();
      const trigger = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const width = Math.min(960, vw - 24);
      const triggerLeft = trigger.left - header.left;
      const maxLeft = Math.max(12, vw - width - 12);
      const left = Math.max(12, Math.min(triggerLeft, maxLeft));
      const caret = Math.max(24, Math.min(width - 24, trigger.left + trigger.width / 2 - header.left - left));
      setMenuPos({ left, width, caret });
    }
    setMegaOpen('more');
  }

  function popCurrentOut() {
    const w = openToolWindow(activePath);
    if (w) toast.success('Opened this studio in a new window.');
    else toast.error('The browser blocked the new window. Allow pop-ups for this site and try again.');
  }

  if (popout) {
    const PopIcon = current?.icon || LayoutDashboard;
    const pickOptions = [...NAV.map((sec) => ({ label: sec.label, items: sec.items })), { label: 'Studio', items: [WHATS_NEW_ITEM] }];
    return (
      <div className="popout-shell">
        <header className="popout-bar">
          <NavLink to={popoutUrl(activePath)} className="popout-brand" title={MODUS_BRAND_TIP}>
            <BrandMark size={30} />
            <span className="brand-name">MOD<span className="brand-hot">U</span>S<span className="brand-dot">.</span></span>
          </NavLink>
          <span className="popout-divider" aria-hidden="true" />
          <div className="popout-tool-pick">
            <PopIcon size={15} />
            <select
              value={current?.path || activePath}
              onChange={(e) => navigate(popoutUrl(e.target.value))}
              aria-label="Switch tool in this window"
              title="Switch tool in this window"
            >
              {pickOptions.map((sec) => (
                <optgroup label={sec.label} key={sec.label}>
                  {sec.items.map((item) => <option key={item.path} value={item.path}>{item.label}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="popout-actions">
            <Link className="btn btn-sm" to={activePath} onClick={() => { window.name = ''; }} title="Open the full MODUS interface in this window">
              <Maximize2 size={13} /><span>Full app</span>
            </Link>
            <button type="button" className="btn btn-sm btn-icon" onClick={() => window.close()} aria-label="Close window" title="Close this window"><X size={15} /></button>
          </div>
        </header>
        <NowPlayingBar />
        <main className="content popout-content">{children}</main>
      </div>
    );
  }

  return (
    <div className={cx('app-shell', megaOpen && 'mega-open')}>
      {mobileOpen && <div className="sidebar-overlay" onClick={() => setMobileOpen(false)} />}
      <aside className={cx('sidebar mobile-nav', mobileOpen && 'open')} aria-label="Mobile navigation">
        <div className="brand-block" title={MODUS_BRAND_TIP}>
          <BrandMark size={44} />
          <div>
            <div className="brand-name">MOD<span className="brand-hot">U</span>S<span className="brand-dot">.</span></div>
            <div className="brand-sub" title={studioName}>{studioName.toUpperCase()}</div>
          </div>
          <button className="btn btn-ghost btn-icon sidebar-close" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X size={18} /></button>
        </div>
        <nav className="nav-scroll" aria-label="Main navigation">
          {NAV.map((section) => (
            <div className="nav-section" key={section.label}>
              <div className="nav-label">{section.label}</div>
              {section.items.map((item) => (
                <NavLink key={item.path} to={item.path} end={item.path === '/'} className={() => cx('nav-item', (activePath === item.path || (item.path !== '/' && activePath.startsWith(item.path + '/'))) && 'active')} title={item.path === '/download' && updateBadge ? `${item.desc} — update available on GitHub` : item.desc}>
                  <item.icon size={16} strokeWidth={1.9} />
                  <span>{item.label}</span>
                  {item.path === '/download' && updateBadge && <span className="nav-update-badge" title="New update on GitHub">Update</span>}
                  {item.path === '/core' && <span className="nav-ai-dot" title="AI assistant" />}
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
        <header
          className={cx('topdeck', megaOpen && 'is-open')}
          ref={headerRef}
          onMouseLeave={() => setMegaOpen(null)}
        >
          <div className="topdeck-bar">
            <button className="topdeck-icon-btn topdeck-mobile" onClick={() => setMobileOpen(true)} aria-label="Open menu"><Menu size={19} /></button>
            <NavLink to="/" className="topdeck-brand" title={`MODUS Studio — ${MODUS_MEANING} · Back to Dashboard`} aria-label="MODUS Studio — Back to Dashboard">
              <BrandMark size={44} />
              <span className="topdeck-brand-text">
                <span className="brand-name">MOD<span className="brand-hot">U</span>S</span>
                <span className="studio-row">
                  <span className="studio-rule" aria-hidden="true" />
                  <span className="studio-word">STUDIO</span>
                  <span className="studio-dot" aria-hidden="true" />
                </span>
              </span>
            </NavLink>

            <nav className="topdeck-nav" aria-label="Main navigation">
              {PRIMARY_NAV.map((item) => {
                const Icon = item.icon;
                const isActive = activePath === item.path || (item.path !== '/' && activePath.startsWith(item.path + '/'));
                return (
                  <div className="topdeck-item" key={item.path}>
                    <NavLink
                      to={item.path}
                      end={item.path === '/'}
                      className={cx('topdeck-link', 'topdeck-tab', item.tier !== 'always' && `topdeck-tab--${item.tier}`, isActive && 'active')}
                      title={ALL_NAV.find((n) => n.path === item.path)?.desc || item.label}
                    >
                      <Icon size={15} strokeWidth={1.9} />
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
                  aria-label="More tools"
                  title="All tools"
                >
                  <MoreHorizontal size={15} strokeWidth={1.9} />
                  <span>More</span>
                  <ChevronDown size={13} className="topdeck-chevron" />
                </button>
              </div>
            </nav>

            <div className="topdeck-actions">
              <div className="project-switch" title="Active project — used as the default in studios">
                <span className="project-switch-label">PROJECT</span>
                <select value={activeProjectId} onChange={(e) => setActiveProjectId(e.target.value)} className="project-select" aria-label="Active project">
                  <option value="">All projects</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <ChevronDown size={13} className="project-switch-arrow" />
              </div>
              <button className="cmd-trigger" onClick={() => setPaletteOpen(true)} aria-label="Open command palette">
                <Search size={15} /><span className="cmd-text">Search or jump to…</span><span className="cmd-key">Ctrl K</span>
              </button>
              <button
                type="button"
                className={cx('topdeck-icon-btn appearance-trigger', appearanceOpen && 'is-active')}
                onClick={() => { setAppearanceOpen((v) => !v); setMegaOpen(null); }}
                aria-label="Layout, style and windows"
                aria-expanded={appearanceOpen}
                title="Layout, style and windows"
              >
                <Palette size={16} />
              </button>
              <button type="button" className="topdeck-icon-btn" onClick={popCurrentOut} aria-label="Pop out this studio" title="Open this studio in a new window">
                <ExternalLink size={15} />
              </button>
              <NavLink to="/whats-new" className={({ isActive }) => cx('topbar-tab', isActive && 'active')} title="Current version and full update log">
                <Sparkles size={14} />
                <span className="topbar-tab-label">What's New</span>
                <span className="topbar-tab-ver">v{APP_VERSION_SHORT}</span>
              </NavLink>
              <div className="engine-pill" title={gpu ? `${gpu.name} · ${gpu.memoryUsedMb}/${gpu.memoryTotalMb} MB VRAM · ${gpu.utilization}%` : 'No NVIDIA GPU metrics available'}>
                <span className="pulse-dot" />
                <span className="engine-text">{brandShort(gpu?.name)}</span>
              </div>
            </div>
          </div>

          {megaOpen === 'more' && (
            <div
              className="mega-panel mega-panel-all"
              role="menu"
              aria-label="All tools"
              style={menuPos ? { left: menuPos.left, width: menuPos.width, ['--mega-caret-x' as any]: `${menuPos.caret}px` } : undefined}
            >
              <div className="mega-head">
                <div>
                  <div className="mega-title">All tools</div>
                  <div className="mega-sub">Every MODUS studio, grouped by section. Common tools are also one click away on the top bar.</div>
                </div>
                <span className="mega-count">{totalTools} tools · {current?.label || 'Studio'}</span>
              </div>
              {moreGroups.map((sec) => (
                <div className="mega-section" key={sec.label}>
                  <div className="mega-section-title">{sec.label}<span>{SECTION_BLURB[sec.label]}</span></div>
                  <div className="mega-grid">
                    {sec.items.map((item) => {
                      const Icon = item.icon;
                      const itemActive = activePath === item.path || (item.path !== '/' && activePath.startsWith(item.path + '/'));
                      return (
                        <NavLink
                          key={item.path}
                          to={item.path}
                          end={item.path === '/'}
                          role="menuitem"
                          className={cx('mega-card', itemActive && 'active')}
                          title={item.desc}
                          onClick={() => setMegaOpen(null)}
                        >
                          <span className="mega-card-icon"><Icon size={17} strokeWidth={1.9} /></span>
                          <span className="mega-card-text">
                            <strong>{item.label}{item.path === '/download' && updateBadge && <span className="nav-update-badge" title="New update on GitHub">Update</span>}</strong>
                            <span className="mega-desc">{item.desc}</span>
                          </span>
                          {visitedSet.has(item.path) && item.path !== activePath && (
                            <span className="nav-live-dot" title="Kept running in the background" />
                          )}
                          {item.path === '/core' && <span className="nav-ai-dot" title="AI assistant" />}
                        </NavLink>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div className="mega-foot">
                <span><ShieldCheck size={12} /> LOCAL STUDIO · v{APP_VERSION}</span>
                <span>{totalTools} tools connected · Ctrl K to search</span>
              </div>
            </div>
          )}

          {appearanceOpen && (
            <div className="appearance-popover" role="dialog" aria-label="Layout, style and windows">
              <AppearanceControls onClose={() => setAppearanceOpen(false)} />
            </div>
          )}
        </header>
        <NowPlayingBar />
        <main className="content">{children}</main>
      </div>

      {paletteOpen && (
        <div className="palette-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setPaletteOpen(false); }}>
          <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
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
            <div className="palette-foot"><span><CircleDot size={11} /> {ALL_NAV.length} tools connected</span><span>↑↓ move · Enter open</span></div>
          </div>
        </div>
      )}
      <UpdatePopup />
      <WelcomeModal />
    </div>
  );
}
