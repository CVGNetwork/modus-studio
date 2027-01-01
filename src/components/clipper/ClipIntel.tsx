import { Sparkles, ListChecks, Quote } from 'lucide-react';
import { fmtTime } from '../../lib/api';
import type { Clip } from '../../lib/types';

export const DIMENSIONS: [string, string][] = [
  ['entertainment', 'Entertainment'], ['surprise', 'Surprise'], ['emotion', 'Emotional intensity'],
  ['skill', 'Gameplay skill'], ['rarity', 'Rarity'], ['humor', 'Humor'], ['audience', 'Audience reaction'],
  ['audio', 'Audio intensity'], ['visual', 'Visual importance'], ['story', 'Story significance'],
  ['context', 'Context completeness'], ['replay', 'Replay value'], ['standalone', 'Standalone quality'],
  ['hook', 'Opening hook'], ['payoff', 'Ending payoff'],
];

export const CATEGORIES = [
  'funny', 'unexpected', 'skillful', 'dramatic', 'informative', 'emotional', 'memorable',
  'gameplay', 'conversation', 'reaction', 'music',
];

export function ClipWhy({ clip, onApply }: { clip: Clip; onApply?: () => void }) {
  const dims = clip.dimensions || {};
  const reasons = clip.reasons || [];
  const evidence = clip.evidence || [];
  const sug = clip.suggestions || {};
  const hasIntel = reasons.length > 0 || evidence.length > 0 || Object.keys(dims).length > 0 || sug.title;
  if (!hasIntel) {
    return <div className="field-hint">This clip has no stored intelligence details yet. Run a new analysis to get reasons, evidence and 15-factor scores.</div>;
  }
  return (
    <div className="cw-wrap">
      {clip.summary && <p className="cw-summary">{clip.summary}</p>}
      {clip.quote && <blockquote className="cw-quote"><Quote size={13} /><span>{clip.quote}</span></blockquote>}
      {reasons.length > 0 && (
        <div className="cw-block">
          <div className="label">WHY THIS CLIP</div>
          <ul className="cw-reasons">
            {reasons.map((r, i) => <li key={i}>{r}</li>)}
          </ul>
        </div>
      )}
      {evidence.length > 0 && (
        <div className="cw-block">
          <div className="label"><ListChecks size={12} /> EVIDENCE ({evidence.length})</div>
          <ul className="cw-evidence">
            {evidence.map((e, i) => (
              <li key={i}>
                {e.time !== undefined ? <span className="cw-ev-time mono-small">{fmtTime(Number(e.time))}</span> : null}
                {e.type ? <span className="tag cw-ev-type">{e.type}</span> : null}
                <span>{e.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {Object.keys(dims).length > 0 && (
        <div className="cw-block">
          <div className="label">15-FACTOR SCORE BREAKDOWN</div>
          <div className="cw-dims">
            {DIMENSIONS.map(([key, label]) => {
              const val = Math.max(0, Math.min(100, Number(dims[key] || 0)));
              return (
                <div key={key} className="cw-dim" title={`${label}: ${Math.round(val)} / 100`}>
                  <span className="cw-dim-label">{label}</span>
                  <span className="cw-dim-track"><span className="cw-dim-fill" style={{ width: `${Math.max(2, val)}%` }} /></span>
                  <span className="cw-dim-val mono-small">{Math.round(val)}</span>
                </div>
              );
            })}
          </div>
          <div className="field-hint">Scores come from measured signals, transcript/chat evidence and optional model labels. A zero means no evidence for that factor in this run — it is not proof that the moment lacks it.</div>
        </div>
      )}
      {(sug.title || sug.description || (sug.hashtags || []).length > 0) && (
        <div className="cw-block cw-sug">
          <div className="label"><Sparkles size={12} /> SUGGESTED POST KIT</div>
          {sug.title && <div className="cw-sug-row"><strong>Title:</strong> <span>{sug.title}</span></div>}
          {sug.description && <div className="cw-sug-row"><strong>Description:</strong> <span>{sug.description}</span></div>}
          {(sug.hashtags || []).length > 0 && <div className="cw-sug-row"><strong>Hashtags:</strong> <span>{(sug.hashtags || []).join(' ')}</span></div>}
          <div className="cw-sug-row mono-small">Suggested format: {sug.template || 'clean'} · {sug.aspect || '9:16'}</div>
          {onApply && (
            <button type="button" className="btn btn-sm" onClick={onApply}>
              <Sparkles size={12} />Apply suggested title and format
            </button>
          )}
        </div>
      )}
    </div>
  );
}
