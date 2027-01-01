import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Sparkles, AlertTriangle, ExternalLink, Wand2 } from 'lucide-react';
import { Spinner } from '../ui';
import { api, fmtTime } from '../../lib/api';
import { useToast } from '../../lib/store';
import type { Clip } from '../../lib/types';
import { ClipWhy } from './ClipIntel';

type Match = Clip & { matchScore?: number; matchReasons?: string[] };

const EXAMPLES = [
  'Find the five funniest moments',
  'Find moments where chat exploded',
  'Find the best reactions',
  'Find every unexpected event',
  'Find moments where something went completely wrong',
  'Find the best moments for YouTube Shorts under 45 seconds',
  'Find every boss fight but ignore ordinary gameplay',
];

export default function ClipperFind({ projectId, onOpen }: { projectId?: string; onOpen: (clip: Clip) => void }) {
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<any>(null);
  const [openWhy, setOpenWhy] = useState<string | null>(null);

  const run = async (text?: string) => {
    const q = (text ?? query).trim();
    if (!q) { toast.error('Type what you want to find.'); return; }
    setQuery(q);
    setBusy(true); setError(''); setResult(null);
    try {
      const data = await api('/api/clipper/assistant', { body: { query: q, projectId: projectId || undefined } });
      setResult(data);
    } catch (e: any) {
      setError(e?.message || 'Search failed.');
    } finally { setBusy(false); }
  };

  const matches: Match[] = result?.matches || [];

  return (
    <div className="intel-wrap">
      <section className="studio-panel intel-panel">
        <div className="studio-panel-title">
          <span><Wand2 size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />AI Clip Finder</span>
          <span className="eyebrow">NATURAL-LANGUAGE CLIP SEARCH</span>
        </div>
        <p className="intel-lede">
          Ask for clips in plain words. MODUS reads the metadata, reasons, evidence, transcript quotes and chat events saved with your analyzed clips, then returns real saved clips that match. A configured local LLM only helps parse your request into filters. It does not watch raw video here, and it never invents clips that are not in your library.
        </p>
        <div className="cf-search-row">
          <textarea
            className="input cf-input"
            rows={2}
            value={query}
            maxLength={600}
            placeholder="For example: Find the five funniest moments, but ignore ordinary gameplay and focus on moments where something unexpected happens."
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void run(); }}
            aria-label="Ask for clips"
          />
          <button type="button" className="btn btn-primary cf-run" onClick={() => void run()} disabled={busy || !query.trim()}>
            {busy ? <Spinner size={14} /> : <Sparkles size={14} />}{busy ? 'Searching…' : 'Find clips'}
          </button>
        </div>
        <div className="cf-examples">
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" className="cf-example" onClick={() => void run(ex)} disabled={busy}>{ex}</button>
          ))}
        </div>
        <div className="field-hint">
          Searches clips you can access{projectId ? ' in the active project' : ''}. Run analysis on recordings in the Studio tab first so clips carry scores, quotes, evidence and chat data. Speech searches need a Whisper transcript; game-event searches need vision labels, transcript keywords or imported chat.
        </div>
      </section>

      {error && <div className="inline-error"><AlertTriangle size={14} /><span>{error}</span></div>}

      {result && (
        <section className="studio-panel intel-panel">
          <div className="intel-result-head">
            <div>
              <div className="section-title"><Search size={15} />{matches.length} match{matches.length === 1 ? '' : 'es'} from {result.totalConsidered} analyzed clip{result.totalConsidered === 1 ? '' : 's'}</div>
              <div className="field-hint">Method: {result.method}. {result.interpretation || ''}</div>
            </div>
            {result.relaxed && <span className="tag clip-tag-warn">relaxed match</span>}
          </div>
          {result.note && <div className="intel-note"><AlertTriangle size={13} /><span>{result.note}</span></div>}
          {matches.length === 0 ? (
            <div className="intel-empty">
              No saved clips match that request. Try fewer conditions, run analysis on more recordings, or check that speech/vision/chat data is available for the moments you want. You can also search titles and categories in the Library tab.
            </div>
          ) : (
            <div className="cf-results">
              {matches.map((clip) => (
                <article key={clip.id} className="cf-card">
                  <div className="cf-preview">
                    <video
                      className="cf-video"
                      src={clip.assetFileUrl || `/api/assets/${clip.asset_id}/file`}
                      poster={clip.assetThumbUrl || clip.thumbUrl}
                      controls
                      preload="metadata"
                    />
                    <div className="cf-preview-meta mono-small">
                      <span>{fmtTime(clip.start)}–{fmtTime(clip.end)}</span>
                      <span>·</span>
                      <span>{fmtTime(Math.max(0, clip.end - clip.start))}</span>
                      <Badge2 text={`score ${Math.round(clip.score)}`} />
                      {clip.classification && <Badge2 text={clip.classification} />}
                      {clip.category && <span className="tag">{clip.category}</span>}
                    </div>
                  </div>
                  <div className="cf-body">
                    <div className="cf-title-row">
                      <h4>{clip.title}</h4>
                      {clip.favorite ? <span className="tag">★ favorite</span> : null}
                    </div>
                    <div className="mono-small muted">{clip.assetName || clip.asset_id} · {clip.status}{clip.exported_asset_id ? ' · exported' : ''}</div>
                    {(clip.matchReasons || []).length > 0 && (
                      <ul className="cf-match-why">
                        {(clip.matchReasons || []).map((r, i) => <li key={i}>{r}</li>)}
                      </ul>
                    )}
                    {clip.summary && <p className="cf-summary">{clip.summary}</p>}
                    <div className="cf-actions">
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => onOpen(clip)}><ExternalLink size={12} />Open in Studio</button>
                      <button type="button" className="btn btn-sm" onClick={() => setOpenWhy(openWhy === clip.id ? null : clip.id)}>{openWhy === clip.id ? 'Hide details' : 'Why this clip'}</button>
                      <Link className="btn btn-sm" to="/social">Social Publisher</Link>
                    </div>
                    {openWhy === clip.id && <ClipWhy clip={clip} />}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {!result && !busy && !error && (
        <div className="intel-empty intel-empty-box">
          No search yet. Type a request above or pick an example. Results show real timestamps, previews, scores and match reasons.
        </div>
      )}
    </div>
  );
}

function Badge2({ text }: { text: string }) {
  return <span className="tag cf-score-tag">{text}</span>;
}
