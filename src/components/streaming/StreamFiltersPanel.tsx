// OBS-style per-source and per-audio-strip filter rack for MODUS Broadcast Studio.
// Every filter here is processed for real by streamEngine.ts.
import { useEffect, useMemo, useState } from 'react';
import { Filter, Plus, Trash2, AudioLines, Video, Puzzle } from 'lucide-react';
import type { StreamAudioCfg, StreamSource } from '../../lib/streaming';
import {
  STREAM_FILTERS, filterSummary, isAudioFilterKind, newStreamFilter, type StreamFilter, type StreamFilterKind,
} from '../../lib/streamFilters';

type Props = {
  sources: StreamSource[];
  selectedSourceId: string | null;
  audioFilters: StreamAudioCfg['filters'];
  disabled: boolean;
  onSelectSource: (id: string) => void;
  onChangeSourceFilters: (sourceId: string, filters: StreamFilter[]) => void;
  onChangeAudioFilters: (scope: 'mic' | 'desktop' | 'master', filters: StreamFilter[]) => void;
  onOpenPlugins: () => void;
};

type Target = { kind: 'source'; id: string } | { kind: 'audio'; scope: 'mic' | 'desktop' | 'master' };

function sourceCategory(src: StreamSource): 'video' | 'both' | null {
  if (src.type === 'media') return 'both';
  if (src.type === 'display' || src.type === 'camera' || src.type === 'image' || src.type === 'color') return 'video';
  return null;
}

function newFilterId(kind: StreamFilterKind): string {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `flt_${kind}_${rand}`;
}

function targetKey(t: Target): string {
  return t.kind === 'source' ? `src:${t.id}` : `audio:${t.scope}`;
}

export default function StreamFiltersPanel({
  sources, selectedSourceId, audioFilters, disabled, onSelectSource, onChangeSourceFilters, onChangeAudioFilters, onOpenPlugins,
}: Props) {
  const filterable = useMemo(() => sources.filter((s) => sourceCategory(s) !== null), [sources]);
  const selected = sources.find((s) => s.id === selectedSourceId) || null;
  const [target, setTarget] = useState<Target>(() => {
    if (selected && sourceCategory(selected)) return { kind: 'source', id: selected.id };
    return { kind: 'audio', scope: 'mic' };
  });
  const [addKind, setAddKind] = useState<StreamFilterKind>('chroma');

  // Follow the selected source when it can take filters; keep audio targets otherwise.
  useEffect(() => {
    if (!selectedSourceId) return;
    const src = sources.find((s) => s.id === selectedSourceId);
    if (src && sourceCategory(src)) setTarget({ kind: 'source', id: src.id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSourceId]);

  // If a source target disappears, fall back to the microphone strip.
  useEffect(() => {
    if (target.kind === 'source' && !sources.some((s) => s.id === target.id)) setTarget({ kind: 'audio', scope: 'mic' });
  }, [sources, target]);

  const currentSource = target.kind === 'source' ? sources.find((s) => s.id === target.id) || null : null;
  const category = currentSource ? sourceCategory(currentSource) : null;
  const filters: StreamFilter[] = target.kind === 'source'
    ? (currentSource?.filters || [])
    : (audioFilters[target.scope] || []);
  const allowedCategories = target.kind === 'source'
    ? (category === 'both' ? ['video', 'audio'] : ['video'])
    : ['audio'];
  const colorOnly = target.kind === 'source' && currentSource?.type === 'color';
  const availableDefs = STREAM_FILTERS.filter((d) => colorOnly ? d.kind === 'color' : allowedCategories.includes(d.category));
  const pickKind = availableDefs.some((d) => d.kind === addKind) ? addKind : (availableDefs[0]?.kind || 'gain');

  function commit(next: StreamFilter[]) {
    if (target.kind === 'source') onChangeSourceFilters(target.id, next);
    else onChangeAudioFilters(target.scope, next);
  }

  function addFilter() {
    if (disabled) return;
    commit([...filters, newStreamFilter(pickKind, newFilterId(pickKind))]);
  }

  function updateFilter(id: string, patch: Partial<StreamFilter>) {
    commit(filters.map((f) => f.id === id ? { ...f, ...patch } : f));
  }

  function updateParam(id: string, key: string, value: number | string) {
    commit(filters.map((f) => f.id === id ? { ...f, params: { ...f.params, [key]: value } } : f));
  }

  return (
    <section className="st-panel st-filters-panel" data-testid="filters-panel">
      <div className="st-panel-head">
        <span className="st-panel-title"><Filter size={14} />Filters</span>
        <button type="button" className="st-link-btn" onClick={onOpenPlugins} title="Open plugin capabilities"><Puzzle size={12} />Capabilities</button>
      </div>

      <label className="field">
        <span className="label">Filter target</span>
        <select
          className="select input-sm"
          aria-label="Filter target"
          value={targetKey(target)}
          onChange={(e) => {
            const v = e.target.value;
            if (v.startsWith('src:')) {
              const id = v.slice(4);
              setTarget({ kind: 'source', id });
              onSelectSource(id);
            } else {
              setTarget({ kind: 'audio', scope: v.slice(6) as 'mic' | 'desktop' | 'master' });
            }
          }}
        >
          {filterable.length > 0 && (
            <optgroup label="Sources (video + media audio)">
              {filterable.map((s) => <option key={s.id} value={`src:${s.id}`}>{s.name}</option>)}
            </optgroup>
          )}
          <optgroup label="Audio mixer strips">
            <option value="audio:mic">Microphone</option>
            <option value="audio:desktop">Desktop audio</option>
            <option value="audio:master">Master output</option>
          </optgroup>
        </select>
      </label>

      <div className="sfp-add-row">
        <select className="select input-sm grow" aria-label="Filter to add" value={pickKind} disabled={disabled || !availableDefs.length} onChange={(e) => setAddKind(e.target.value as StreamFilterKind)}>
          {availableDefs.map((d) => (
            <option key={d.kind} value={d.kind}>{d.category === 'video' ? 'Video' : 'Audio'} · {d.name}</option>
          ))}
        </select>
        <button type="button" className="btn btn-sm btn-soft" onClick={addFilter} disabled={disabled || !availableDefs.length}><Plus size={12} />Add</button>
      </div>

      {filters.length === 0 ? (
        <p className="st-hint">
          No filters on this target. Add a real filter above. Text, Alert, Goal and Countdown sources do not take filters in this build.
        </p>
      ) : (
        <div className="sfp-list">
          {filters.map((f) => {
            const def = STREAM_FILTERS.find((d) => d.kind === f.kind);
            if (!def) return null;
            const isAudio = isAudioFilterKind(f.kind);
            return (
              <div key={f.id} className={`sfp-card ${f.enabled ? '' : 'off'}`} data-testid={`filter-${f.kind}`}>
                <div className="sfp-card-head">
                  <label className="sfp-enable" title={f.enabled ? 'Disable filter' : 'Enable filter'}>
                    <input type="checkbox" checked={f.enabled} disabled={disabled} onChange={(e) => updateFilter(f.id, { enabled: e.target.checked })} aria-label={`Enable ${def.name}`} />
                    {isAudio ? <AudioLines size={12} /> : <Video size={12} />}
                    <span>{def.name}</span>
                  </label>
                  <span className="mono-small sfp-summary">{filterSummary(f)}</span>
                  <button type="button" className="st-icon-btn sfp-remove" title={`Remove ${def.name}`} aria-label={`Remove ${def.name}`} onClick={() => commit(filters.filter((x) => x.id !== f.id))} disabled={disabled}><Trash2 size={12} /></button>
                </div>
                <p className="sfp-desc">{def.description}</p>
                <div className="sfp-params">
                  {def.params.map((p) => {
                    const value = f.params?.[p.key] ?? p.default;
                    if (p.type === 'color') {
                      return (
                        <label key={p.key} className="sfp-param sfp-param-color">
                          <span>{p.label}</span>
                          <input type="color" value={String(value)} disabled={disabled || !f.enabled} onChange={(e) => updateParam(f.id, p.key, e.target.value)} aria-label={`${def.name} ${p.label}`} />
                        </label>
                      );
                    }
                    return (
                      <label key={p.key} className="sfp-param">
                        <span className="sfp-param-label"><span>{p.label}</span><span className="mono-small">{value}{p.unit ? ` ${p.unit}` : ''}</span></span>
                        <input
                          type="range"
                          className="st-slider"
                          min={p.min ?? 0}
                          max={p.max ?? 100}
                          step={p.step ?? 1}
                          value={Number(value)}
                          disabled={disabled || !f.enabled}
                          onChange={(e) => updateParam(f.id, p.key, Number(e.target.value))}
                          aria-label={`${def.name} ${p.label}`}
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="st-hint">Filters render live into the program canvas or Web Audio graph. Video filters apply to visual sources; media audio filters apply to a video file's sound.</p>
    </section>
  );
}
