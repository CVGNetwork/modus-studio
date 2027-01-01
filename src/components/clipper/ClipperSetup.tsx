import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Trash2, Save, Upload, Download, AlertTriangle, RefreshCw, BrainCircuit, SlidersHorizontal, Gamepad2, RotateCcw, Check } from 'lucide-react';
import { Spinner } from '../ui';
import { api } from '../../lib/api';
import { useToast } from '../../lib/store';

type EventRow = { label: string; keywords: string; category: string; weight: string };
type ProfileForm = {
  id: string; name: string; category: string; description: string;
  preMargin: string; postMargin: string; minDuration: string; maxDuration: string;
  preferredTemplate: string; preferredAspect: string; events: EventRow[];
};
const BLANK_EVENT: EventRow = { label: '', keywords: '', category: 'gameplay', weight: '1' };
const BLANK_FORM: ProfileForm = {
  id: '', name: '', category: 'custom', description: '', preMargin: '3', postMargin: '5', minDuration: '10', maxDuration: '45',
  preferredTemplate: 'clean', preferredAspect: '9:16', events: [{ ...BLANK_EVENT }],
};
const EVENT_CATEGORIES = ['gameplay', 'skillful', 'funny', 'unexpected', 'dramatic', 'emotional', 'memorable', 'reaction', 'informative'];

export default function ClipperSetup({ canWrite }: { canWrite: boolean }) {
  const toast = useToast();
  const [profiles, setProfiles] = useState<any[]>([]);
  const [builtinIds, setBuiltinIds] = useState<string[]>([]);
  const [prefs, setPrefs] = useState<any>(null);
  const [settings, setSettings] = useState<any>(null);
  const [ai, setAi] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [form, setForm] = useState<ProfileForm>(BLANK_FORM);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [thresholds, setThresholds] = useState({ legendary: 90, exceptional: 80, highValue: 70, interesting: 55 });
  const [learningEnabled, setLearningEnabled] = useState(true);
  const [importResult, setImportResult] = useState<any>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [p, s, a] = await Promise.all([api('/api/clipper/profiles'), api('/api/clipper/preferences'), api('/api/ai/status').catch(() => null)]);
      setProfiles(p.profiles || []);
      setBuiltinIds(p.builtinIds || []);
      setPrefs(s.preferences || null);
      setSettings(s.settings || null);
      if (s.settings?.thresholds) setThresholds({ ...s.settings.thresholds });
      setLearningEnabled(s.settings?.learningEnabled !== false);
      setAi(a);
      setSelectedProfileId((cur) => cur || p.profiles?.[0]?.id || '');
    } catch (e: any) {
      setError(e?.message || 'Could not load Auto Clipper setup.');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const customCount = profiles.filter((p) => !builtinIds.includes(p.id) && !p.builtin).length;
  const selected = profiles.find((p) => p.id === selectedProfileId) || null;

  const startNew = () => {
    setForm({ ...BLANK_FORM, events: [{ ...BLANK_EVENT }] });
    toast.info('New profile form ready. Add a name and at least one event rule.');
  };

  const duplicateOrEdit = (p: any) => {
    const isBuiltin = builtinIds.includes(p.id) || p.builtin;
    const cfg = p.config || {};
    setForm({
      id: isBuiltin ? '' : p.id,
      name: isBuiltin ? `${p.name} copy`.slice(0, 60) : p.name,
      category: isBuiltin ? 'custom' : (p.category || 'custom'),
      description: cfg.description || p.description || '',
      preMargin: String(cfg.preMargin ?? 3), postMargin: String(cfg.postMargin ?? 5),
      minDuration: String(cfg.minDuration ?? 10), maxDuration: String(cfg.maxDuration ?? 45),
      preferredTemplate: cfg.preferredTemplate || 'clean', preferredAspect: cfg.preferredAspect || '9:16',
      events: (cfg.events || []).length
        ? cfg.events.map((e: any) => ({ label: e.label || e.key || '', keywords: (e.keywords || []).join(', '), category: e.category || 'gameplay', weight: String(e.weight ?? 1) }))
        : [{ ...BLANK_EVENT }],
    });
    toast.info(isBuiltin ? `Copied "${p.name}" into the editor as a new custom profile.` : `Editing "${p.name}".`);
  };

  const saveProfile = async () => {
    if (!canWrite) { toast.error('Your role cannot edit profiles.'); return; }
    if (!form.name.trim()) { toast.error('Type a profile name.'); return; }
    const events = form.events
      .map((e) => ({ label: e.label.trim(), keywords: e.keywords.split(',').map((k) => k.trim()).filter(Boolean), category: e.category || 'gameplay', weight: Number(e.weight) || 1 }))
      .filter((e) => e.label && e.keywords.length);
    if (!events.length) { toast.error('Add at least one event rule with a label and keywords.'); return; }
    setBusy('profile');
    try {
      const body = {
        id: form.id || undefined, name: form.name.trim(), category: form.category,
        config: {
          description: form.description.trim(), events, weights: {},
          preMargin: Number(form.preMargin), postMargin: Number(form.postMargin),
          minDuration: Number(form.minDuration), maxDuration: Number(form.maxDuration),
          preferredTemplate: form.preferredTemplate, preferredAspect: form.preferredAspect,
        },
      };
      const data = await api('/api/clipper/profiles', { body });
      toast.success(`Saved profile "${data.profile.name}".`);
      setForm(BLANK_FORM.id ? { ...BLANK_FORM, events: [{ ...BLANK_EVENT }] } : { ...BLANK_FORM, events: [{ ...BLANK_EVENT }] });
      setSelectedProfileId(data.profile.id);
      await load();
    } catch (e: any) {
      toast.error(e?.message || 'Could not save the profile.');
    } finally { setBusy(''); }
  };

  const removeProfile = async (p: any) => {
    if (!canWrite) { toast.error('Your role cannot delete profiles.'); return; }
    if (builtinIds.includes(p.id) || p.builtin) { toast.error('Built-in profiles cannot be deleted. Copy it to a new custom profile instead.'); return; }
    if (!window.confirm(`Delete custom game profile "${p.name}"? Clips already saved keep their data.`)) return;
    setBusy(`del-${p.id}`);
    try {
      await api(`/api/clipper/profiles/${p.id}`, { method: 'DELETE' });
      toast.success(`Deleted "${p.name}".`);
      if (form.id === p.id) setForm({ ...BLANK_FORM, events: [{ ...BLANK_EVENT }] });
      await load();
    } catch (e: any) {
      toast.error(e?.message || 'Could not delete the profile.');
    } finally { setBusy(''); }
  };

  const importFile = async (file: File | null) => {
    if (!file) return;
    if (!canWrite) { toast.error('Your role cannot import profiles.'); return; }
    setBusy('import'); setImportResult(null);
    try {
      const text = await file.text();
      let parsed: any;
      try { parsed = JSON.parse(text); } catch { throw new Error('The file is not valid JSON.'); }
      const data = await api('/api/clipper/profiles/import', { body: { pack: parsed } });
      setImportResult(data);
      toast.success(`Imported ${data.imported?.length || 0} profile(s); skipped ${data.skipped || 0}.`);
      await load();
    } catch (e: any) {
      toast.error(e?.message || 'Could not import the profile pack.');
    } finally { setBusy(''); }
  };

  const saveSettings = async () => {
    if (!canWrite) { toast.error('Your role cannot change settings.'); return; }
    setBusy('settings');
    try {
      const data = await api('/api/clipper/settings', { method: 'PUT', body: { thresholds, learningEnabled } });
      setSettings(data.settings || null);
      setPrefs(data.preferences || null);
      if (data.settings?.thresholds) setThresholds({ ...data.settings.thresholds });
      toast.success('Scoring thresholds and learning setting saved.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not save settings.');
    } finally { setBusy(''); }
  };

  const resetPrefs = async () => {
    if (!canWrite) { toast.error('Your role cannot reset preferences.'); return; }
    if (!window.confirm('Reset the preference profile? This deletes all Good/Bad ratings and saved performance numbers used for learning.')) return;
    setBusy('reset');
    try {
      const data = await api('/api/clipper/preferences', { method: 'DELETE' });
      setPrefs(data.preferences || null);
      toast.success('Preference profile reset.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not reset preferences.');
    } finally { setBusy(''); }
  };

  if (loading && !profiles.length) return <div className="loading-block"><Spinner size={18} /><span>Loading setup…</span></div>;

  return (
    <div className="intel-wrap">
      {error && <div className="inline-error"><AlertTriangle size={14} /><span>{error}</span></div>}

      <section className="studio-panel intel-panel">
        <div className="studio-panel-title">
          <span><Gamepad2 size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Recognition Profiles</span>
          <span className="eyebrow">GAME DETECTION RULES · DOWNLOADABLE PACKS</span>
        </div>
        <p className="intel-lede">
          A game profile is a set of event rules: each rule has a label, trigger words and a category. Transcript keywords, chat text and optional vision labels can trigger these rules. Rules do not read game memory or telemetry, and they only fire when the words or labels appear in real analysis data. Games without a profile still work through audio, scene, speech and vision analysis.
        </p>
        <div className="cs-profile-grid">
          {profiles.map((p) => {
            const isBuiltin = builtinIds.includes(p.id) || p.builtin;
            const active = selectedProfileId === p.id;
            return (
              <button key={p.id} type="button" className={`cs-profile-card ${active ? 'active' : ''}`} onClick={() => setSelectedProfileId(p.id)}>
                <div className="cs-profile-card-top">
                  <strong>{p.name}</strong>
                  <span className={`tag ${isBuiltin ? '' : 'cl-tag-ok'}`}>{isBuiltin ? 'built-in' : 'custom'}</span>
                </div>
                <span className="cs-profile-desc">{p.description || p.category}</span>
                <span className="mono-small muted">{(p.config?.events || []).length} event rule{(p.config?.events || []).length === 1 ? '' : 's'} · {p.category}</span>
              </button>
            );
          })}
        </div>
        {selected && (
          <div className="cs-profile-detail">
            <div className="row between gap-8">
              <div>
                <strong>{selected.name}</strong> <span className="mono-small muted">· id {selected.id} · {selected.category}</span>
                <div className="field-hint">{selected.description || 'No description.'} Default margins {selected.config?.preMargin ?? 3}s before / {selected.config?.postMargin ?? 5}s after · {selected.config?.minDuration ?? 10}–{selected.config?.maxDuration ?? 45}s · suggested format {selected.config?.preferredTemplate || 'clean'} · {selected.config?.preferredAspect || '9:16'}</div>
              </div>
              <div className="row gap-8">
                <button type="button" className="btn btn-sm" onClick={() => duplicateOrEdit(selected)} disabled={!canWrite}><Plus size={12} />{builtinIds.includes(selected.id) || selected.builtin ? 'Copy to custom' : 'Edit'}</button>
                {!(builtinIds.includes(selected.id) || selected.builtin) && (
                  <button type="button" className="btn btn-sm btn-danger" onClick={() => void removeProfile(selected)} disabled={!canWrite || busy === `del-${selected.id}`}><Trash2 size={12} />Delete</button>
                )}
              </div>
            </div>
            <div className="cs-event-list">
              {(selected.config?.events || []).map((e: any) => (
                <div key={e.key} className="cs-event-row">
                  <span className="tag">{e.label}</span>
                  <span className="mono-small muted">×{e.weight} · {e.category || 'gameplay'}</span>
                  <span className="cs-event-words">{(e.keywords || []).join(', ')}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="cs-pack-row">
          <a className={`btn btn-sm ${customCount ? '' : 'btn-disabled'}`} href="/api/clipper/profiles/export" onClick={(e) => { if (!customCount) { e.preventDefault(); toast.info('No custom profiles to export yet.'); } }}><Download size={12} />Export custom profiles</a>
          <a className="btn btn-sm" href="/api/clipper/profiles/export?all=1"><Download size={12} />Export all profiles (starter pack)</a>
          <label className={`btn btn-sm ${canWrite ? '' : 'btn-disabled'}`}>
            <Upload size={12} />Import profile pack (.json)
            <input type="file" accept=".json,application/json" hidden disabled={!canWrite || busy === 'import'} onChange={(e) => { const f = e.target.files?.[0] || null; e.currentTarget.value = ''; void importFile(f); }} />
          </label>
          {busy === 'import' && <Spinner size={13} />}
        </div>
        {importResult && (
          <div className="intel-note">
            <Check size={13} />
            <span>Imported {importResult.imported?.length || 0} profile(s): {(importResult.imported || []).map((p: any) => p.name).join(', ') || 'none'}. Skipped {importResult.skipped || 0} (duplicate name or no valid event rules).{importResult.errors?.length ? ` Errors: ${importResult.errors.join('; ')}` : ''}</span>
          </div>
        )}
      </section>

      <section className="studio-panel intel-panel">
        <div className="studio-panel-title">
          <span><Plus size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />{form.id ? 'Edit Custom Profile' : 'Create Custom Profile'}</span>
          <span className="eyebrow">EVENT RULES · MARGINS · FORMAT</span>
        </div>
        <div className="cs-form-grid">
          <label className="field"><span className="label">PROFILE NAME</span><input className="input input-sm" maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Extraction shooter boss runs" /></label>
          <label className="field"><span className="label">CATEGORY</span><input className="input input-sm" maxLength={24} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="game / custom" /></label>
          <label className="field cs-span-2"><span className="label">DESCRIPTION</span><input className="input input-sm" maxLength={400} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What this game and these rules detect" /></label>
          <label className="field"><span className="label">LEAD-IN (S)</span><input className="input input-sm mono" type="number" min={0} max={15} value={form.preMargin} onChange={(e) => setForm({ ...form, preMargin: e.target.value })} /></label>
          <label className="field"><span className="label">TAIL (S)</span><input className="input input-sm mono" type="number" min={0} max={15} value={form.postMargin} onChange={(e) => setForm({ ...form, postMargin: e.target.value })} /></label>
          <label className="field"><span className="label">MIN CLIP (S)</span><input className="input input-sm mono" type="number" min={3} max={300} value={form.minDuration} onChange={(e) => setForm({ ...form, minDuration: e.target.value })} /></label>
          <label className="field"><span className="label">MAX CLIP (S)</span><input className="input input-sm mono" type="number" min={3} max={300} value={form.maxDuration} onChange={(e) => setForm({ ...form, maxDuration: e.target.value })} /></label>
          <label className="field"><span className="label">SUGGESTED TEMPLATE</span>
            <select className="select input-sm" value={form.preferredTemplate} onChange={(e) => setForm({ ...form, preferredTemplate: e.target.value })}>
              {['clean', 'hype', 'flash', 'montage', 'shake', 'cinematic'].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label className="field"><span className="label">SUGGESTED ASPECT</span>
            <select className="select input-sm" value={form.preferredAspect} onChange={(e) => setForm({ ...form, preferredAspect: e.target.value })}>
              {['9:16', '4:5', '1:1', '16:9'].map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        </div>
        <div className="field">
          <div className="row between gap-8">
            <span className="label">EVENT RULES (LABEL · KEYWORDS · CATEGORY · WEIGHT)</span>
            <button type="button" className="btn btn-sm" onClick={() => setForm({ ...form, events: [...form.events, { ...BLANK_EVENT }].slice(0, 24) })} disabled={form.events.length >= 24}><Plus size={12} />Add rule</button>
          </div>
          <div className="cs-event-editor">
            {form.events.map((ev, i) => (
              <div key={i} className="cs-event-edit-row">
                <input className="input input-sm" placeholder="Label (e.g. Boss defeat)" value={ev.label} maxLength={48} onChange={(e) => setForm({ ...form, events: form.events.map((x, j) => j === i ? { ...x, label: e.target.value } : x) })} aria-label="Event label" />
                <input className="input input-sm" placeholder="Keywords, comma separated (boss defeated, boss down)" value={ev.keywords} onChange={(e) => setForm({ ...form, events: form.events.map((x, j) => j === i ? { ...x, keywords: e.target.value } : x) })} aria-label="Event keywords" />
                <select className="select input-sm" value={ev.category} onChange={(e) => setForm({ ...form, events: form.events.map((x, j) => j === i ? { ...x, category: e.target.value } : x) })} aria-label="Event category">
                  {EVENT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <input className="input input-sm mono cs-weight-input" type="number" min={0.1} max={3} step={0.1} value={ev.weight} onChange={(e) => setForm({ ...form, events: form.events.map((x, j) => j === i ? { ...x, weight: e.target.value } : x) })} aria-label="Event weight" title="Event weight 0.1–3" />
                <button type="button" className="btn btn-sm btn-danger btn-icon" onClick={() => setForm({ ...form, events: form.events.filter((_, j) => j !== i) })} disabled={form.events.length <= 1} title="Remove rule" aria-label="Remove rule"><Trash2 size={12} /></button>
              </div>
            ))}
          </div>
          <div className="field-hint">Each rule needs a label and at least one keyword. Keywords are matched against transcript quotes, chat messages and vision labels. They are not magical game sensors.</div>
        </div>
        <div className="cs-form-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveProfile()} disabled={!canWrite || busy === 'profile'}>{busy === 'profile' ? <Spinner size={12} /> : <Save size={12} />}{form.id ? 'Save changes' : 'Create profile'}</button>
          <button type="button" className="btn btn-sm" onClick={startNew}><Plus size={12} />Clear form (new profile)</button>
          {!canWrite && <span className="field-hint">Your role cannot edit profiles.</span>}
        </div>
      </section>

      <div className="cs-two-col">
        <section className="studio-panel intel-panel">
          <div className="studio-panel-title">
            <span><SlidersHorizontal size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Scoring Thresholds &amp; Learning</span>
            <span className="eyebrow">0–100 CLASSIFICATION</span>
          </div>
          <div className="cs-form-grid">
            {([['legendary', 'Legendary ≥'], ['exceptional', 'Exceptional ≥'], ['highValue', 'High-value ≥'], ['interesting', 'Interesting ≥']] as [keyof typeof thresholds, string][]).map(([k, label]) => (
              <label key={k} className="field">
                <span className="label">{label.toUpperCase()}</span>
                <input className="input input-sm mono" type="number" min={0} max={100} value={thresholds[k]} onChange={(e) => setThresholds((t) => ({ ...t, [k]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) }))} />
              </label>
            ))}
          </div>
          <div className="field-hint">The server enforces order: Legendary ≥ Exceptional ≥ High-value; Interesting sits below them. Scores under Interesting become Low priority. Changes apply to the next analysis.</div>
          <label className="clip-check cs-learning-check">
            <input type="checkbox" checked={learningEnabled} disabled={!canWrite} onChange={(e) => setLearningEnabled(e.target.checked)} />
            <span>Use my feedback and entered performance numbers to adjust future scores (small, capped ±6 points)</span>
          </label>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveSettings()} disabled={!canWrite || busy === 'settings'}>{busy === 'settings' ? <Spinner size={12} /> : <Save size={12} />}Save scoring settings</button>
          <div className="field-hint">Learning uses only real Good/Bad ratings in Studio and stats you enter yourself. It does not read platform analytics and does not predict virality with certainty.</div>
        </section>

        <section className="studio-panel intel-panel">
          <div className="studio-panel-title">
            <span><BrainCircuit size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Optional AI Engines</span>
            <span className="eyebrow">LOCAL ENDPOINTS</span>
          </div>
          <div className="cs-ai-rows">
            <div className="cs-ai-row">
              <strong>Speech recognition (Whisper)</strong>
              <span className={`tag ${ai?.whisper?.configured ? 'cl-tag-ok' : ''}`}>{ai?.whisper?.configured ? (ai?.whisper?.reachable ? 'reachable' : 'configured, not reachable') : 'not configured'}</span>
              <span className="field-hint">Needed for word-level caption timings, transcript quotes, speech keyword search and the LLM transcript scan. Set it in <Link to="/settings" className="accent">Settings → Connectors</Link>.</span>
            </div>
            <div className="cs-ai-row">
              <strong>Local LLM (vision + speech scan + assistant intent)</strong>
              <span className={`tag ${ai?.llm?.configured ? 'cl-tag-ok' : ''}`}>{ai?.llm?.configured ? (ai?.llm?.reachable ? `reachable · ${ai.llm.model || ''}` : 'configured, not reachable') : 'not configured'}</span>
              <span className="field-hint">Labels kills, deaths, reactions and stream elements from 3 sampled frames per candidate; scans transcript windows; parses assistant requests. Set it in <Link to="/settings" className="accent">Settings → Local LLM</Link>. Without it, audio/scene signals, rules and chat analysis still work.</span>
            </div>
            <div className="cs-ai-row">
              <strong>Chat log import &amp; game profiles</strong>
              <span className="tag cl-tag-ok">built in</span>
              <span className="field-hint">Paste or load a .txt/.log/.json/.jsonl/.csv chat log in Studio → Highlight analysis to align chat spikes with the video. Game profiles here supply keyword rules. OBS, Twitch, Kick, YouTube Live, voice, Stream Deck and game-telemetry integrations are not built in; use exported recordings and optional Whisper/LLM endpoints.</span>
            </div>
          </div>
        </section>
      </div>

      <section className="studio-panel intel-panel">
        <div className="studio-panel-title">
          <span><BrainCircuit size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Your Preference Profile</span>
          <div className="row gap-8">
            <button type="button" className="btn btn-sm" onClick={() => void load()}><RefreshCw size={12} />Refresh</button>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => void resetPrefs()} disabled={!canWrite || busy === 'reset'}>{busy === 'reset' ? <Spinner size={12} /> : <RotateCcw size={12} />}Reset profile</button>
          </div>
        </div>
        {!prefs ? <div className="field-hint">No preference profile loaded.</div> : (
          <>
            <div className="mono-small muted">Total ratings: {prefs.totals?.feedback || 0} · Total performance stat rows: {prefs.totals?.performance || 0} · Learning {prefs.learningEnabled ? 'on' : 'off'}</div>
            {(prefs.notes || []).length > 0 && (
              <ul className="cw-reasons cs-pref-notes">
                {(prefs.notes || []).map((n: string, i: number) => <li key={i}>{n}</li>)}
              </ul>
            )}
            {Object.keys(prefs.adjustments || {}).length > 0 && (
              <div className="cs-pref-block">
                <div className="label">ACTIVE SCORE ADJUSTMENTS (CAPPED ±6)</div>
                <div className="cs-pref-chips">
                  {Object.entries(prefs.adjustments || {}).map(([cat, a]: any) => (
                    <span key={cat} className="tag">{cat}: {a.delta > 0 ? '+' : ''}{a.delta} — {a.reason}</span>
                  ))}
                </div>
              </div>
            )}
            {(prefs.feedback || []).length > 0 && (
              <div className="cs-pref-block">
                <div className="label">GOOD / BAD FEEDBACK BY CATEGORY</div>
                <table className="cs-table">
                  <thead><tr><th>Category</th><th>Good</th><th>Bad</th><th>Delta</th><th>Note</th></tr></thead>
                  <tbody>
                    {prefs.feedback.map((r: any) => <tr key={r.category}><td>{r.category}</td><td>{r.good}</td><td>{r.bad}</td><td>{r.delta > 0 ? '+' : ''}{r.delta}</td><td>{r.note}</td></tr>)}
                  </tbody>
                </table>
              </div>
            )}
            {(prefs.performance || []).length > 0 && (
              <div className="cs-pref-block">
                <div className="label">ENTERED PERFORMANCE BY CATEGORY</div>
                <table className="cs-table">
                  <thead><tr><th>Category</th><th>Clips</th><th>Avg views</th><th>Avg likes</th><th>Avg comments</th><th>Avg shares</th><th>Avg watch %</th><th>Delta</th></tr></thead>
                  <tbody>
                    {prefs.performance.map((r: any) => (
                      <tr key={r.category}><td>{r.category}</td><td>{r.clips}</td><td>{r.avgViews}</td><td>{r.avgLikes}</td><td>{r.avgComments}</td><td>{r.avgShares}</td><td>{r.avgWatchPct}</td><td title={r.note}>{r.delta > 0 ? '+' : ''}{r.delta}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {(prefs.feedback || []).length === 0 && (prefs.performance || []).length === 0 && (
              <div className="field-hint">Nothing learned yet. Rate clips Good or Bad in Studio, or enter real platform numbers in the Library tab. At least 2 ratings or 2 stat rows in a category are needed before scores adjust.</div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
