import { useMemo, useState } from 'react';
import { Sparkles, History, Rocket, Wrench, RefreshCw, Plus, CheckCircle2, ChevronRight } from 'lucide-react';
import { PageHeader, Badge, cx } from '../components/ui';
import {
  APP_VERSION, APP_RELEASED, CHANGELOG, CHANGE_KINDS, CHANGE_KIND_LABEL,
  type ChangeKind, type Release,
} from '../lib/changelog';
import '../styles/whats-new.css';

type Tone = 'neutral' | 'green' | 'amber' | 'red' | 'blue' | 'purple' | 'dark';

const KIND_ICON: Record<ChangeKind, typeof Plus> = { new: Plus, fixed: Wrench, updated: RefreshCw };
const KIND_TONE: Record<ChangeKind, Tone> = { new: 'green', fixed: 'amber', updated: 'blue' };

function formatDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export default function WhatsNew() {
  const [filter, setFilter] = useState<'all' | ChangeKind>('all');

  const latest = CHANGELOG[0];
  const totals = useMemo(() => {
    const t: Record<'all' | ChangeKind, number> = { all: 0, new: 0, fixed: 0, updated: 0 };
    for (const rel of CHANGELOG) {
      for (const item of rel.items) {
        t.all += 1;
        t[item.kind] += 1;
      }
    }
    return t;
  }, []);

  const latestCounts = useMemo(() => {
    const t: Record<ChangeKind, number> = { new: 0, fixed: 0, updated: 0 };
    for (const item of latest.items) t[item.kind] += 1;
    return t;
  }, [latest]);

  const releases = useMemo(() => {
    return CHANGELOG.map((rel) => ({
      rel,
      items: filter === 'all' ? rel.items : rel.items.filter((i) => i.kind === filter),
    })).filter((entry) => entry.items.length > 0);
  }, [filter]);

  return (
    <div className="wn-page">
      <PageHeader
        eyebrow="Product updates"
        title="What's New"
        icon={<Sparkles size={20} />}
        subtitle="The current MODUS version and the full update log: what is new, what was fixed and what was updated in each release."
        actions={<Badge tone="green" dot>v{APP_VERSION} · Current</Badge>}
      />

      <section className="card wn-hero" aria-label="Current version">
        <div className="wn-hero-ver">
          <div className="wn-ver-label">Current version</div>
          <div className="wn-ver-big">v{APP_VERSION}</div>
          <div className="wn-ver-date"><History size={12} /> Released {formatDate(APP_RELEASED)}</div>
        </div>
        <div className="wn-hero-main">
          <div className="wn-hero-title-row">
            <Rocket size={17} />
            <h2>{latest.title}</h2>
            <Badge tone="dark">Latest</Badge>
          </div>
          <p className="wn-hero-summary">{latest.summary}</p>
          <div className="wn-hero-stats">
            {CHANGE_KINDS.map((kind) => {
              const Icon = KIND_ICON[kind];
              return (
                <button
                  key={kind}
                  type="button"
                  className={cx('wn-stat', `wn-k-${kind}`, filter === kind && 'active')}
                  onClick={() => setFilter(filter === kind ? 'all' : kind)}
                  title={`Show only ${CHANGE_KIND_LABEL[kind].toLowerCase()} items`}
                >
                  <Icon size={14} />
                  <span className="wn-stat-num">{latestCounts[kind]}</span>
                  <span className="wn-stat-label">{CHANGE_KIND_LABEL[kind]} · {shortDate(latest.date)}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="wn-meaning" aria-label="MODUS meaning">
        <span className="wn-meaning-label">WHAT MODUS MEANS</span>
        <div className="wn-meaning-words">
          {['Modular', 'Operations', 'Design', 'Utility', 'System'].map((word) => (
            <span key={word}><strong>{word[0]}</strong>{word.slice(1)}</span>
          ))}
        </div>
        <span className="wn-meaning-text">Modular, Operations, Design, Utility, System.</span>
      </section>

      <div className="wn-toolbar">
        <div className="wn-filters" role="tablist" aria-label="Filter updates">
          <button
            type="button"
            className={cx('chip', filter === 'all' && 'active')}
            onClick={() => setFilter('all')}
          >
            All updates <span className="wn-chip-n">{totals.all}</span>
          </button>
          {CHANGE_KINDS.map((kind) => {
            const Icon = KIND_ICON[kind];
            return (
              <button
                key={kind}
                type="button"
                className={cx('chip', filter === kind && 'active')}
                onClick={() => setFilter(kind)}
              >
                <Icon size={12} /> {CHANGE_KIND_LABEL[kind]} <span className="wn-chip-n">{totals[kind]}</span>
              </button>
            );
          })}
        </div>
        <div className="wn-releases-jump">
          {CHANGELOG.map((rel, i) => (
            <a key={rel.version} href={`#v${rel.version}`} className="wn-ver-link">
              <ChevronRight size={12} /> v{rel.version}{i === 0 ? ' (current)' : ''}
            </a>
          ))}
        </div>
      </div>

      {releases.length === 0 && (
        <div className="card card-pad wn-empty">
          <CheckCircle2 size={20} />
          <div>
            <strong>No {filter === 'all' ? '' : `${CHANGE_KIND_LABEL[filter].toLowerCase()} `}items in this log.</strong>
            <div className="field-hint">Choose another filter to see the rest of the update log.</div>
          </div>
        </div>
      )}

      <div className="wn-releases">
        {releases.map(({ rel, items }) => (
          <ReleaseCard key={rel.version} rel={rel} items={items} latest={rel.version === latest.version} showAll={filter === 'all'} />
        ))}
      </div>

      <div className="wn-foot">
        <CheckCircle2 size={13} />
        <span>This log lists the changes in the build that is running now. Versions are shown as major.minor.patch.</span>
      </div>
    </div>
  );
}

function ReleaseCard({ rel, items, latest, showAll }: { rel: Release; items: Release['items']; latest: boolean; showAll: boolean }) {
  const kinds = CHANGE_KINDS.filter((k) => items.some((i) => i.kind === k));
  return (
    <article className="card wn-release" id={`v${rel.version}`}>
      <header className="wn-release-head">
        <span className="wn-version-pill">v{rel.version}</span>
        {latest && <Badge tone="green" dot>Current release</Badge>}
        <span className="wn-release-date"><History size={12} /> {formatDate(rel.date)}</span>
        <span className="wn-release-count">{rel.items.length} change{rel.items.length === 1 ? '' : 's'}</span>
      </header>
      <div className="wn-release-body">
        <h3 className="wn-release-title">{rel.title}</h3>
        <p className="wn-release-summary">{rel.summary}</p>
        {kinds.map((kind) => {
          const Icon = KIND_ICON[kind];
          const kindItems = items.filter((i) => i.kind === kind);
          return (
            <section key={kind} className={cx('wn-group', `wn-k-${kind}`)}>
              <h4 className="wn-group-head">
                <Icon size={13} />
                <span>{CHANGE_KIND_LABEL[kind]}</span>
                <span className="wn-group-count">{kindItems.length}</span>
              </h4>
              <ul className="wn-list">
                {kindItems.map((item, i) => (
                  <li key={`${kind}-${i}`} className="wn-item">
                    <span className="wn-item-dot" aria-hidden />
                    <span>{item.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        {!showAll && kinds.length === 0 && <div className="field-hint">No items for this filter in this release.</div>}
      </div>
    </article>
  );
}
