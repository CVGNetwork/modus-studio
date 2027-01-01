import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  BookOpen, Search, Clock, ArrowRight, Lightbulb, Terminal, X, Film, Music, Image as ImageIcon,
  Workflow, Share2, ShieldCheck, Wrench, Rocket, Link2, Check, Info, ArrowUp,
} from 'lucide-react';
import { PageHeader, Badge, InfoNote, EmptyState, cx } from '../components/ui';
import { GUIDES, GUIDE_CATEGORY_ORDER, guideMatches, type Guide } from '../lib/guides';
import { useAuth } from '../lib/store';
import '../styles/guides.css';

type BadgeTone = 'neutral' | 'green' | 'amber' | 'red' | 'blue' | 'purple' | 'dark';

const CATEGORY_ICONS: Record<string, typeof BookOpen> = {
  'Get started': Rocket,
  'Video & AI editing': Film,
  'Music & audio': Music,
  'Images & design': ImageIcon,
  'Automation & AI': Workflow,
  'Publishing': Share2,
  'Studio admin': ShieldCheck,
  'Studio help': Wrench,
};

const CATEGORY_TONES: Record<string, BadgeTone> = {
  'Get started': 'green',
  'Video & AI editing': 'blue',
  'Music & audio': 'purple',
  'Images & design': 'amber',
  'Automation & AI': 'blue',
  'Publishing': 'green',
  'Studio admin': 'neutral',
  'Studio help': 'amber',
};

const GUIDE_NUMBER: Record<string, number> = Object.fromEntries(GUIDES.map((g, i) => [g.id, i + 1]));

function categoryIcon(category: string) {
  return CATEGORY_ICONS[category] || BookOpen;
}

function jumpToGuide(id: string, updateHash = true) {
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (updateHash) {
    const next = `${window.location.pathname}${window.location.search}#${id}`;
    if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== next) {
      try { window.history.replaceState(null, '', next); } catch { /* ignore */ }
    }
  }
}

function GuideCard({
  guide, active, copied, onGo, onCopy,
}: {
  guide: Guide;
  active: boolean;
  copied: boolean;
  onGo: (id: string) => void;
  onCopy: (id: string) => void;
}) {
  const tone = CATEGORY_TONES[guide.category] || 'neutral';
  const related = (guide.related || [])
    .map((id) => GUIDES.find((g) => g.id === id))
    .filter((g): g is Guide => Boolean(g));
  const number = GUIDE_NUMBER[guide.id] || 1;

  return (
    <article id={guide.id} className={cx('studio-panel gd-guide', active && 'is-active')} aria-labelledby={`${guide.id}-title`}>
      <header className="gd-guide-head">
        <div className="gd-guide-meta">
          <Badge tone={tone} dot>{guide.category}</Badge>
          <span className="gd-read"><Clock size={12} />{guide.readMinutes} min read</span>
          <span className="gd-num mono">GUIDE {String(number).padStart(2, '0')}</span>
          <button
            type="button"
            className={cx('gd-anchor-btn', copied && 'copied')}
            onClick={() => onCopy(guide.id)}
            title={copied ? 'Direct link copied' : 'Copy a direct link to this guide'}
            aria-label={`Copy a direct link to ${guide.title}`}
          >
            {copied ? <Check size={13} /> : <Link2 size={13} />}
          </button>
          {copied && <span className="gd-copied-note" role="status">Link copied</span>}
        </div>
        <h2 id={`${guide.id}-title`} className="gd-guide-title">{guide.title}</h2>
        <p className="gd-guide-summary">{guide.summary}</p>
      </header>

      <ol className="gd-steps">
        {guide.steps.map((step, i) => (
          <li key={i} className="gd-step">
            <span className="gd-step-num" aria-hidden>{i + 1}</span>
            <div className="gd-step-body">
              <h3 className="gd-step-title">{step.title}</h3>
              <p className="gd-step-text">{step.body}</p>
              {step.code && step.code.length > 0 && (
                <div className="gd-code">
                  <div className="gd-code-head"><Terminal size={12} />Command / .env</div>
                  <pre><code>{step.code.join('\n')}</code></pre>
                </div>
              )}
              {step.tip && (
                <div className="gd-tip">
                  <Lightbulb size={14} aria-hidden />
                  <span>{step.tip}</span>
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>

      {related.length > 0 && (
        <div className="gd-related">
          <span className="gd-related-label">Continue with</span>
          {related.map((r) => (
            <button key={r.id} type="button" className="gd-related-btn" onClick={() => onGo(r.id)} title={`Open guide: ${r.title}`}>
              <span className="gd-related-text">{r.title.length > 52 ? `${r.title.slice(0, 50)}…` : r.title}</span>
              <ArrowRight size={11} />
            </button>
          ))}
        </div>
      )}
    </article>
  );
}

export default function Guides() {
  const { studioName } = useAuth();
  const location = useLocation();
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const copyTimer = useRef<number | null>(null);

  const filtered = useMemo(() => GUIDES.filter((g) => guideMatches(g, query)), [query]);
  const grouped = useMemo(
    () =>
      GUIDE_CATEGORY_ORDER
        .map((category) => ({ category, guides: filtered.filter((g) => g.category === category) }))
        .filter((group) => group.guides.length > 0),
    [filtered],
  );
  const totalSteps = useMemo(() => GUIDES.reduce((sum, g) => sum + g.steps.length, 0), []);

  // Deep links: /guides#ai-edit opens the page at that guide.
  useEffect(() => {
    const raw = location.hash.replace(/^#/, '');
    if (!raw) return;
    let id = raw;
    try { id = decodeURIComponent(raw); } catch { /* keep raw id */ }
    if (!GUIDES.some((g) => g.id === id)) return;
    setActiveId(id);
    setQuery('');
    const timer = window.setTimeout(() => jumpToGuide(id, false), 90);
    return () => window.clearTimeout(timer);
  }, [location.hash]);

  // Highlight the guide that is currently near the top of the viewport.
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        let current = '';
        for (const g of filtered) {
          const el = document.getElementById(g.id);
          if (!el) continue;
          if (el.getBoundingClientRect().top <= 150) current = g.id;
        }
        if (current) setActiveId(current);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [filtered]);

  useEffect(() => () => {
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
  }, []);

  const goToGuide = (id: string) => {
    setActiveId(id);
    if (query) {
      setQuery('');
      window.setTimeout(() => jumpToGuide(id), 70);
    } else {
      jumpToGuide(id);
    }
  };

  const copyGuideLink = async (id: string) => {
    const url = `${window.location.origin}${window.location.pathname}#${id}`;
    let copied = false;
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
    } catch {
      copied = false;
    }
    if (!copied) {
      try { window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${id}`); } catch { /* ignore */ }
    }
    setCopiedId(id);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopiedId(''), 1800);
  };

  const backToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });

  return (
    <div className="page gd-page">
      <PageHeader
        eyebrow="HELP CENTER · MODUS MANUAL"
        title="How-to Guides"
        icon={<BookOpen size={20} />}
        subtitle="Step-by-step guides for every studio: long videos, AI Edit, music and audio tools, platform connections, AI engines, backups and fixes. Every step uses the real names of buttons and screens in MODUS."
        actions={
          <>
            <Badge tone="green" dot>{GUIDES.length} GUIDES · WORKS OFFLINE</Badge>
            <Link to="/settings" className="btn"><Wrench size={14} />Open Settings</Link>
          </>
        }
      />

      <section className="studio-panel gd-search-panel" aria-label="Search guides">
        <div className="search-box gd-search-box">
          <Search size={15} />
          <input
            className="input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search guides: long videos, silence, beat, FX rack, OAuth, backup…"
            aria-label="Search how-to guides"
          />
          {query && (
            <button type="button" className="gd-search-clear" onClick={() => setQuery('')} aria-label="Clear search">
              <X size={14} />
            </button>
          )}
        </div>
        <div className="gd-search-meta">
          <span className="gd-search-count" aria-live="polite">
            {query.trim()
              ? <>Showing <strong>{filtered.length}</strong> of {GUIDES.length} guides</>
              : <><strong>{GUIDES.length}</strong> guides · {totalSteps} steps · local-first</>}
          </span>
        </div>
      </section>

      <div className="gd-layout">
        {/* Left: sticky contents */}
        <aside className="gd-nav" aria-label="Guide contents">
          <div className="studio-panel gd-nav-panel">
            <div className="studio-panel-title">
              <span className="row gap-6"><BookOpen size={15} className="accent" />Manual contents</span>
              <span className="eyebrow">{filtered.length}/{GUIDES.length}</span>
            </div>
            <div className="gd-nav-scroll">
              {grouped.length === 0 ? (
                <p className="gd-nav-empty">No guides match your search. Clear the search to see all {GUIDES.length} guides.</p>
              ) : (
                grouped.map(({ category, guides }) => {
                  const Icon = categoryIcon(category);
                  return (
                    <div key={category} className="gd-nav-group">
                      <div className="gd-nav-group-label">
                        <Icon size={11} />
                        <span className="gd-nav-group-name">{category}</span>
                        <span className="n">{guides.length}</span>
                      </div>
                      <div className="gd-nav-list">
                        {guides.map((g) => {
                          const on = activeId === g.id;
                          return (
                            <button
                              key={g.id}
                              type="button"
                              className={cx('gd-nav-item', on && 'active')}
                              onClick={() => goToGuide(g.id)}
                              aria-current={on ? 'location' : undefined}
                              title={g.title}
                            >
                              <span className="gd-nav-dot" aria-hidden />
                              <span className="gd-nav-item-text">
                                <span className="gd-nav-item-title">{g.title}</span>
                                <span className="gd-nav-item-time">{g.readMinutes} min · {g.steps.length} steps</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            {filtered.length > 0 && (
              <div className="gd-nav-foot">
                <button type="button" className="btn btn-sm btn-ghost gd-top-btn" onClick={backToTop}>
                  <ArrowUp size={13} />Back to top
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* Main: guides */}
        <div className="gd-main">
          <InfoNote tone="neutral" icon={<Info size={15} />}>
            <strong>How to use this manual:</strong> search above or pick a guide on the left. Guides state what each tool really does and where its limits are. Built-in tools run on this computer; optional engines (ComfyUI, local LLM, Whisper, Blender) and platform accounts work only after you connect them yourself.
          </InfoNote>

          {grouped.length === 0 ? (
            <EmptyState
              icon={<Search size={24} />}
              title="No guides match your search"
              text={`Nothing matched “${query.trim()}”. Try a different word, or clear the search to see all ${GUIDES.length} guides.`}
              action={<button type="button" className="btn btn-primary" onClick={() => setQuery('')}><X size={14} />Clear search</button>}
            />
          ) : (
            grouped.map(({ category, guides }) => {
              const Icon = categoryIcon(category);
              return (
                <section key={category} className="gd-cat-section" aria-label={category}>
                  <div className="gd-cat-heading">
                    <span className="gd-cat-icon" aria-hidden><Icon size={14} /></span>
                    <h2>{category}</h2>
                    <span className="gd-cat-count">{guides.length} guide{guides.length === 1 ? '' : 's'}</span>
                  </div>
                  <div className="gd-guides-list">
                    {guides.map((g) => (
                      <GuideCard
                        key={g.id}
                        guide={g}
                        active={activeId === g.id}
                        copied={copiedId === g.id}
                        onGo={goToGuide}
                        onCopy={copyGuideLink}
                      />
                    ))}
                  </div>
                </section>
              );
            })
          )}

          <div className="gd-foot-note">
            MODUS manual · {studioName}. {GUIDES.length} guides, {totalSteps} steps. Guides describe features as built; anything that needs an external engine, credential or account says so.
          </div>
        </div>
      </div>
    </div>
  );
}
