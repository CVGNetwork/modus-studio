import { useEffect, useState } from 'react';
import {
  AlertTriangle, Bug, Download, ExternalLink, GitBranch, Send, ShieldCheck,
} from 'lucide-react';
import { Modal, InfoNote, Badge, Spinner } from './ui';
import { api } from '../lib/api';
import { useToast } from '../lib/store';
import '../styles/bug-report.css';

type BugStatus = 'queued' | 'working' | 'verifying' | 'fixed' | 'failed' | 'needs_setup';

type BugReport = {
  id: string;
  title: string;
  description: string;
  status: BugStatus;
  message: string;
  branch: string;
  commit: string;
  prUrl: string;
  hasPatch: boolean;
  checks: string;
  appVersion: string;
  platform: string;
  createdAt: string;
  updatedAt: string;
  startedAt: string;
  finishedAt: string;
};

type AutofixInfo = {
  ready: boolean;
  sourceCheckout: boolean;
  agentConfigured: boolean;
  agentName: string;
  prConfigured: boolean;
  githubRepo: string;
  timeoutMinutes: number;
  message: string;
};

type BugsPayload = { autofix: AutofixInfo; reports: BugReport[] };

const STATUS_LABEL: Record<BugStatus, { label: string; tone: 'neutral' | 'green' | 'amber' | 'red' | 'blue' }> = {
  queued: { label: 'Queued', tone: 'blue' },
  working: { label: 'Fixing', tone: 'amber' },
  verifying: { label: 'Checking', tone: 'amber' },
  fixed: { label: 'Fixed', tone: 'green' },
  failed: { label: 'Failed', tone: 'red' },
  needs_setup: { label: 'Needs setup', tone: 'neutral' },
};

function isActive(status: BugStatus): boolean {
  return status === 'queued' || status === 'working' || status === 'verifying';
}

export default function BugReportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [autofix, setAutofix] = useState<AutofixInfo | null>(null);
  const [reports, setReports] = useState<BugReport[]>([]);

  const active = reports.some((r) => isActive(r.status));

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    api<BugsPayload>('/api/bugs')
      .then((d) => {
        if (cancelled) return;
        setAutofix(d.autofix);
        setReports(d.reports || []);
      })
      .catch((e: any) => {
        if (!cancelled) setLoadError(e?.message || 'Could not read bug reports.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [open]);

  // Follow queued reports until the fixer finishes or needs setup.
  useEffect(() => {
    if (!open || !active) return;
    const timer = setInterval(async () => {
      try {
        const d = await api<BugsPayload>('/api/bugs');
        setAutofix(d.autofix);
        setReports(d.reports || []);
      } catch { /* the server may be restarting */ }
    }, 2000);
    return () => clearInterval(timer);
  }, [open, active]);

  const canSubmit = title.trim().length >= 3 && description.trim().length >= 10 && !submitting;

  async function submit() {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const res = await api<{ report: BugReport; autofix: AutofixInfo }>('/api/bugs', {
        method: 'POST',
        body: { title: title.trim(), description: description.trim() },
      });
      setAutofix(res.autofix);
      setReports((prev) => [res.report, ...prev.filter((r) => r.id !== res.report.id)]);
      setTitle('');
      setDescription('');
      if (res.autofix.ready) toast.success('Bug reported. Automatic fix started.');
      else toast.info('Bug report saved on this computer.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not send the bug report.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Report a bug"
      subtitle="Send a bug report and let MODUS try to fix it automatically."
      size="lg"
      footer={
        <div className="bug-footer">
          <button type="button" className="btn" onClick={onClose}>Close</button>
          <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={!canSubmit}>
            {submitting ? <Spinner size={13} /> : <Send size={14} />}Report bug
          </button>
        </div>
      }
    >
      <div className="bug-form" data-testid="bug-report-dialog">
        {loading && (
          <div className="visual-loading"><Spinner size={14} /><span>Reading auto-fix status…</span></div>
        )}
        {loadError && (
          <InfoNote tone="amber" icon={<AlertTriangle size={15} />}><strong>Could not read bug reports.</strong> {loadError}</InfoNote>
        )}
        {autofix && (
          <InfoNote tone={autofix.ready ? 'green' : 'amber'} icon={autofix.ready ? <ShieldCheck size={15} /> : <AlertTriangle size={15} />}>
            <strong>{autofix.ready ? 'Automatic fix is ready.' : 'Automatic fixing is not set up yet.'}</strong>{' '}
            {autofix.ready
              ? `Reports go to ${autofix.agentName || 'the configured AI agent'} in a separate copy of the code. Typecheck and build must pass. A fix is saved on a branch and is not live until you merge and release it.${autofix.prConfigured ? ' A pull request opens automatically.' : ' Set MODUS_AUTOFIX_GITHUB_REPO and MODUS_AUTOFIX_GITHUB_TOKEN in .env to open pull requests automatically.'}`
              : autofix.message}
          </InfoNote>
        )}

        <label className="field">
          <span className="label">Bug title</span>
          <input
            className="input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Short summary, for example: Export button does nothing"
            aria-label="Bug title"
            maxLength={140}
          />
          <span className="field-hint">{title.length} / 140 characters</span>
        </label>
        <label className="field">
          <span className="label">What went wrong?</span>
          <textarea
            className="textarea"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe what you did, what you expected, and what happened. Do not include private information."
            aria-label="Bug description"
            maxLength={6000}
          />
          <span className="field-hint">{description.length} / 6000 characters</span>
        </label>

        {reports.length > 0 && (
          <div className="bug-list">
            <div className="label">Recent reports</div>
            {reports.slice(0, 8).map((r) => {
              const meta = STATUS_LABEL[r.status] || STATUS_LABEL.queued;
              return (
                <div className="bug-item" key={r.id}>
                  <div className="bug-item-head">
                    <span className="bug-item-title">{r.title}</span>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                  </div>
                  {r.message && <div className="bug-item-msg">{r.message}</div>}
                  <div className="bug-item-meta">
                    <span>{new Date(r.createdAt).toLocaleString()}</span>
                    {r.branch && <span><GitBranch size={11} /> <code>{r.branch}</code></span>}
                    {r.commit && <span><code>{r.commit.slice(0, 8)}</code></span>}
                    {r.prUrl && (
                      <a href={r.prUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={11} />Pull request</a>
                    )}
                    {r.hasPatch && (
                      <a href={`/api/bugs/${encodeURIComponent(r.id)}/patch`} download><Download size={11} />Download patch</a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <InfoNote tone="neutral" icon={<Bug size={15} />}>
          MODUS saves each report on this computer. Automatic fixing only runs in the source copy with an AI coding agent. It works in a separate copy, checks typecheck and build, and never changes the running version directly.
        </InfoNote>
      </div>
    </Modal>
  );
}
