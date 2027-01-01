// Feature completeness reports panel — honest implemented / partial / unavailable lists.

import { useMemo, useState } from 'react';
import { AudioLines, FolderOpen, X } from 'lucide-react';
import type { MusicProApi, DawWorkspaceId } from './shared';
import { DAW_WORKSPACES } from './shared';
import { STUDIO_REPORTS, reportCounts, reportToMarkdown, allReportsMarkdown, type StudioReport, type FeatureItem } from '../../lib/musicPro/featureReports';
import '../../styles/musicpro-advanced.css';

function downloadText(name: string, text: string) {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function FeatureList({ title, items, tone }: { title: string; items: FeatureItem[]; tone: 'ok' | 'partial' | 'no' }) {
  return (
    <section className={`mpx-report-col is-${tone}`}>
      <h4>{title} <span>{items.length}</span></h4>
      {items.length === 0 && <p className="mpx-empty">Nothing listed in this category.</p>}
      <ul>
        {items.map((it, i) => (
          <li key={i}>
            <strong>{it.name}</strong>
            <span>{it.note}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function FeatureReportsPanel({ api, onOpenWorkspace }: { api: MusicProApi; onOpenWorkspace: (id: DawWorkspaceId) => void }) {
  const [reportId, setReportId] = useState(STUDIO_REPORTS[0].id);
  const report: StudioReport = useMemo(() => STUDIO_REPORTS.find((r) => r.id === reportId) || STUDIO_REPORTS[0], [reportId]);
  const counts = reportCounts(report);
  const workspaceId = DAW_WORKSPACES.some((w) => w.id === report.id) ? (report.id as DawWorkspaceId) : null;

  const totals = useMemo(() => {
    let implemented = 0, partial = 0, unavailable = 0;
    for (const r of STUDIO_REPORTS) {
      const c = reportCounts(r);
      implemented += c.implemented; partial += c.partial; unavailable += c.unavailable;
    }
    return { implemented, partial, unavailable };
  }, []);

  return (
    <section className="mpx-reports">
      <div className="mpx-head">
        <div>
          <h3><AudioLines size={16} /> Feature Completeness Reports</h3>
          <p>Honest status for every studio, instrument collection, mixer, plugin system, AI studio, project system and audio engine. A feature is marked implemented only where real working code exists.</p>
        </div>
        <div className="mpx-bank-row">
          <button type="button" className="mp-btn" onClick={() => downloadText('modus-feature-reports.md', allReportsMarkdown())}>Download All Reports (.md)</button>
          <button type="button" className="mp-btn" onClick={() => downloadText(`modus-report-${report.id}.md`, reportToMarkdown(report))}>Download This Report</button>
        </div>
      </div>

      <div className="mpx-report-summary">
        <span className="mpx-rep-pill is-ok">{totals.implemented} implemented</span>
        <span className="mpx-rep-pill is-partial">{totals.partial} partial</span>
        <span className="mpx-rep-pill is-no">{totals.unavailable} unavailable</span>
        <span className="mpx-hint">across {STUDIO_REPORTS.length} reports</span>
      </div>

      <div className="mpx-reports-layout">
        <nav className="mpx-report-nav" aria-label="Report list">
          {STUDIO_REPORTS.map((r) => {
            const c = reportCounts(r);
            return (
              <button key={r.id} type="button" className={`mpx-report-link ${r.id === reportId ? 'active' : ''}`} onClick={() => setReportId(r.id)}>
                <strong>{r.name}</strong>
                <span>{r.kind} · {c.implemented} done / {c.partial} partial / {c.unavailable} missing</span>
              </button>
            );
          })}
        </nav>

        <div className="mpx-panel mpx-report-main">
          <div className="mpx-report-title">
            <div>
              <span className="mpx-report-kind">{report.kind === 'daw' ? 'Studio environment' : report.kind === 'studio' ? 'Instrument / tool studio' : 'System module'}</span>
              <h3>{report.name}</h3>
              <p>{report.summary}</p>
            </div>
            <div className="mpx-bank-row">
              {workspaceId && <button type="button" className="mp-btn mp-btn-primary" onClick={() => onOpenWorkspace(workspaceId)}><FolderOpen size={13} /> Open Environment</button>}
              <button type="button" className="mp-btn" onClick={() => api.setTab('daw')}><X size={13} /> Back to Workspaces</button>
            </div>
          </div>
          <div className="mpx-report-counts">
            <span className="mpx-rep-pill is-ok">{counts.implemented} implemented</span>
            <span className="mpx-rep-pill is-partial">{counts.partial} partial</span>
            <span className="mpx-rep-pill is-no">{counts.unavailable} unavailable</span>
          </div>
          <div className="mpx-report-grid">
            <FeatureList title="Implemented" items={report.implemented} tone="ok" />
            <FeatureList title="Partially implemented" items={report.partial} tone="partial" />
            <FeatureList title="Unavailable" items={report.unavailable} tone="no" />
          </div>
          <div className="mpx-report-note">
            <strong>Global limits:</strong> All environments use the shared stereo browser Web Audio engine and MPProject format. A native ASIO/WASAPI/Core Audio/JACK/PipeWire engine and binary VST2/VST3/AU/CLAP/LV2 hosting are not implemented. AI features require your own provider key or local server. MODUS is an original implementation and does not include proprietary code, assets or trademarks of the applications that inspire these workflows.
          </div>
        </div>
      </div>
    </section>
  );
}
