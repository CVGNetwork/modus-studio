import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Clapperboard, Sparkles, Film, ArrowRight, Image as ImageIcon, Shuffle, Download, Library, Info, X,
  Camera, Layers, Play, ShieldCheck, Cpu, RefreshCw, AlertTriangle, CheckCircle2, MonitorPlay, Clock, Wand2,
} from 'lucide-react';
import { PageHeader, Badge, Segmented, RangeField, Spinner, InfoNote, EmptyState, AssetPicker, AssetThumb, ProgressBar } from '../components/ui';
import { api, runJob, fmtTime, formatBytes, timeAgo } from '../lib/api';
import { useAuth, useWorkspace, useToast } from '../lib/store';
import type { Asset } from '../lib/types';
import '../styles/video.css';

const STYLES = [
  { value: 'Cinematic', label: 'Cinematic', hint: 'Teal + amber film grade' },
  { value: 'Wasteland', label: 'Wasteland', hint: 'Rust, embers, dusty sun' },
  { value: 'Neon Noir', label: 'Neon Noir', hint: 'Emerald neon and wet black' },
  { value: 'Horror', label: 'Horror', hint: 'Red light, ash and shadow' },
  { value: 'Retro Synth', label: 'Retro Synth', hint: 'Magenta grid and eclipse sun' },
  { value: 'Cosmic', label: 'Cosmic', hint: 'Nebula blue and cold light' },
];
const ASPECTS = [
  { value: '16:9', label: '16:9', hint: 'Landscape' },
  { value: '9:16', label: '9:16', hint: 'Vertical' },
  { value: '1:1', label: '1:1', hint: 'Square' },
];
const MOTIONS = [
  { value: 'zoom-in', label: 'Slow push in' },
  { value: 'zoom-out', label: 'Slow pull out' },
  { value: 'pan-right', label: 'Pan right' },
  { value: 'pan-left', label: 'Pan left' },
];

function randomSeed() {
  return Math.floor(100000 + Math.random() * 899999);
}

function dimsFor(aspect: string) {
  if (aspect === '9:16') return '720 × 1280';
  if (aspect === '1:1') return '960 × 960';
  return '1280 × 720';
}

export default function VideoStudio() {
  const { activeProjectId, activeProject } = useWorkspace();
  const { canWrite } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlProject = searchParams.get('project') || '';
  const projectId = urlProject || activeProjectId || '';

  const [mode, setMode] = useState<'text' | 'image'>('text');
  const [prompt, setPrompt] = useState(searchParams.get('prompt') || '');
  const [style, setStyle] = useState('Cinematic');
  const [duration, setDuration] = useState(6);
  const [aspect, setAspect] = useState('16:9');
  const [motion, setMotion] = useState('zoom-in');
  const [seed, setSeed] = useState(() => String(randomSeed()));
  const [title, setTitle] = useState('');
  const [reference, setReference] = useState<Asset | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const transferredAssetId = searchParams.get('asset') || '';
  useEffect(() => {
    if (!transferredAssetId) return;
    let cancelled = false;
    api(`/api/assets/${encodeURIComponent(transferredAssetId)}`)
      .then((d) => {
        if (cancelled) return;
        const a: Asset | undefined = d.asset;
        if (!a) return;
        setReference(a);
        setMode('image');
        toast.success(`Loaded “${a.name}” from Image Studio Pro as the image-to-video reference.`);
      })
      .catch(() => { if (!cancelled) toast.error('The transferred asset could not be loaded.'); });
    return () => { cancelled = true; };
  }, [transferredAssetId]); // eslint-disable-line react-hooks/exhaustive-deps

  const [generating, setGenerating] = useState(false);
  const [job, setJob] = useState<any>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Asset | null>(null);
  const [recent, setRecent] = useState<Asset[]>([]);
  const [recentLoading, setRecentLoading] = useState(true);
  const [ai, setAi] = useState<any>(null);
  const [projectName, setProjectName] = useState(activeProject?.name || '');
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    api('/api/assets?kind=video&limit=80')
      .then((d) => {
        if (cancelled) return;
        const list: Asset[] = (d.assets || []).filter((a: Asset) => a.source === 'motion-engine' || (a.tags || []).includes('motion-engine'));
        setRecent(list);
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setRecentLoading(false); });
    api('/api/ai/status')
      .then((d) => { if (!cancelled) setAi(d); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!projectId) { setProjectName(''); return; }
    if (activeProject && activeProject.id === projectId) { setProjectName(activeProject.name); return; }
    api(`/api/projects/${projectId}`)
      .then((d) => { if (!cancelled) setProjectName(d.project?.name || ''); })
      .catch(() => { if (!cancelled) setProjectName(''); });
    return () => { cancelled = true; };
  }, [projectId, activeProject]);

  const refreshingJob = job && (job.status === 'queued' || job.status === 'running');
  const canGenerate = canWrite && prompt.trim().length > 2 && !generating && !refreshingJob && (mode === 'text' || Boolean(reference));
  const aspectLabel = ASPECTS.find((a) => a.value === aspect)?.label || aspect;

  const generate = async () => {
    if (prompt.trim().length < 3) { toast.error('Describe the scene you want to generate.'); return; }
    if (mode === 'image' && !reference) { toast.error('Choose a starting image for Image → Video mode.'); return; }
    setError('');
    setGenerating(true);
    setJob(null);
    const usedRef = mode === 'image' ? reference : null;
    const payload = {
      prompt: prompt.trim(),
      style,
      duration,
      aspect,
      motion,
      seed: seed.trim() || String(randomSeed()),
      title: title.trim() || undefined,
      projectId: projectId || undefined,
      referenceAssetId: usedRef?.id,
      note: usedRef ? 'Reference supplied as visual direction label only; procedural motion engine renders from the prompt.' : undefined,
    };
    try {
      const done = await runJob('motion_video', payload, (j) => setJob(j));
      const asset: Asset | undefined = done.asset || done.output?.asset;
      if (asset) {
        setResult(asset);
        setRecent((r) => [asset, ...r.filter((x) => x.id !== asset.id)]);
        toast.success('Motion scene rendered and saved to the library.');
        setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 80);
      } else {
        throw new Error('The render finished without an output asset.');
      }
    } catch (e: any) {
      setError(e?.message || 'The motion render failed.');
      toast.error(e?.message || 'The motion render failed.');
    } finally {
      setGenerating(false);
    }
  };

  const sendToEditor = (asset: Asset) => {
    localStorage.setItem('modus.editor.pending', JSON.stringify({ assetId: asset.id, name: asset.name, at: Date.now() }));
    toast.success('Sent to Video Editor. The clip is queued on V1.');
    navigate(`/editor${projectId ? `?project=${projectId}` : ''}`);
  };

  const previewStyle = useMemo(() => {
    const maxW = aspect === '9:16' ? 235 : aspect === '1:1' ? 400 : 780;
    return { aspectRatio: aspect.replace(':', ' / '), width: '100%', maxWidth: maxW, margin: '0 auto' } as React.CSSProperties;
  }, [aspect]);

  return (
    <div className="page vs-page">
      <PageHeader
        eyebrow="CREATE · VIDEO GENERATION"
        title="Video Generation"
        icon={<Clapperboard size={20} />}
        subtitle="Render real short motion scenes locally with camera movement, transitions and cinematic grading. The MODUS Motion Engine is procedural — it is not a diffusion video model."
        actions={
          <>
            <Badge tone="green" dot>MODUS Motion Engine</Badge>
            <Link to="/editor" className="btn"><Film size={15} />Open Video Editor</Link>
          </>
        }
      />

      <div className="studio-layout studio-layout-3 studio-layout-right-wide">
        {/* ------------ Controls ------------ */}
        <aside className="studio-panel vs-controls">
          <div className="studio-panel-title"><span><Wand2 size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Scene setup</span><span className="eyebrow">LOCAL</span></div>

          <Segmented
            options={[
              { value: 'text', label: 'Text → Video', icon: <Wand2 size={13} /> },
              { value: 'image', label: 'Image → Video', icon: <ImageIcon size={13} /> },
            ]}
            value={mode}
            onChange={(v) => setMode(v as 'text' | 'image')}
          />

          <div className="field">
            <span className="label">SCENE PROMPT</span>
            <textarea
              className="textarea"
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="A lone wasteland ranger on a ridge, ruined city burning under an amber sun, dust drifting through the frame…"
            />
            <span className="field-hint">Describe subject, setting, mood and light. The local engine turns these cues into original procedural artwork and camera motion.</span>
          </div>

          <div className="field">
            <span className="label">VISUAL STYLE</span>
            <div className="preset-grid">
              {STYLES.map((s) => (
                <button key={s.value} type="button" className={`preset-card ${style === s.value ? 'active' : ''}`} onClick={() => setStyle(s.value)}>
                  <strong>{s.label}</strong>
                  <span>{s.hint}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="form-grid">
            <label className="field">
              <span className="label">CAMERA MOTION</span>
              <select className="select" value={motion} onChange={(e) => setMotion(e.target.value)}>
                {MOTIONS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="label">ASPECT RATIO</span>
              <select className="select" value={aspect} onChange={(e) => setAspect(e.target.value)}>
                {ASPECTS.map((a) => <option key={a.value} value={a.value}>{a.label} · {a.hint}</option>)}
              </select>
            </label>
          </div>

          <RangeField label="DURATION" value={duration} min={3} max={12} step={1} suffix="s" onChange={setDuration} />

          <label className="field">
            <span className="label">ON-SCREEN TITLE <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>(optional)</span></span>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="WASTELAND ECHOES" maxLength={48} />
          </label>

          <div className="form-grid">
            <label className="field">
              <span className="label">SEED</span>
              <div className="row gap-6">
                <input className="input mono" value={seed} onChange={(e) => setSeed(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))} placeholder="Random" />
                <button type="button" className="btn btn-icon" title="Random seed" onClick={() => setSeed(String(randomSeed()))}><Shuffle size={15} /></button>
              </div>
            </label>
            <div className="field">
              <span className="label">OUTPUT</span>
              <div className="vs-output-box mono">{dimsFor(aspect)} · 30fps</div>
            </div>
          </div>

          {mode === 'image' && (
            <div className="field">
              <span className="label">STARTING IMAGE / VISUAL REFERENCE</span>
              {reference ? (
                <div className="vs-ref-card">
                  <AssetThumb asset={reference} className="vs-ref-thumb" />
                  <div className="grow">
                    <div className="truncate fs-12 fw-500">{reference.name}</div>
                    <div className="mono-small">{reference.meta?.width || '?'} × {reference.meta?.height || '?'}</div>
                    <div className="row gap-6 mt-6">
                      <button type="button" className="btn btn-sm" onClick={() => setPickerOpen(true)}>Change</button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setReference(null)}><X size={13} />Remove</button>
                    </div>
                  </div>
                </div>
              ) : (
                <button type="button" className="vs-upload-box" onClick={() => setPickerOpen(true)}>
                  <ImageIcon size={20} />
                  <span>Choose an image from the library</span>
                </button>
              )}
              <InfoNote tone="amber" icon={<AlertTriangle size={15} />}>
                <strong>Image-to-video with a real AI model is not installed.</strong> The local Motion Engine always renders new procedural frames from your prompt. A chosen reference is kept as a visual direction label in project metadata — it is not animated frame-for-frame. True image animation needs a ComfyUI video workflow (for example Wan or LTX); none is configured.
              </InfoNote>
            </div>
          )}

          {mode === 'text' && (
            <div className="field">
              <span className="label">REFERENCE IMAGE <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>(optional prompt guide)</span></span>
              {reference ? (
                <div className="vs-ref-card">
                  <AssetThumb asset={reference} className="vs-ref-thumb" />
                  <div className="grow">
                    <div className="truncate fs-12 fw-500">{reference.name}</div>
                    <div className="mono-small">Direction guide only</div>
                  </div>
                  <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => setReference(null)} aria-label="Remove reference"><X size={14} /></button>
                </div>
              ) : (
                <button type="button" className="btn btn-sm btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setPickerOpen(true)}><ImageIcon size={14} />Add reference image</button>
              )}
            </div>
          )}

          {error && <div className="inline-error"><AlertTriangle size={14} /><span>{error}</span></div>}

          <button className="btn btn-primary btn-lg btn-block" onClick={generate} disabled={!canGenerate}>
            {generating || refreshingJob ? <Spinner size={17} /> : <Sparkles size={17} />}
            {generating || refreshingJob ? 'Rendering motion scene…' : 'Generate motion scene'}
          </button>
          {!canWrite && <div className="field-hint">Your role has read-only access. Ask the owner for editor permission to render.</div>}
          {refreshingJob && <ProgressBar value={job.progress || 0} showLabel />}
        </aside>

        {/* ------------ Stage ------------ */}
        <section className="col gap-14" style={{ minWidth: 0 }}>
          <div className="studio-stage">
            <div className="row between gap-10 wrap mb-12">
              <div className="row gap-8">
                <span className="eyebrow">LIVE PREVIEW</span>
                <Badge tone="green">PROCEDURAL</Badge>
              </div>
              <div className="row gap-8">
                <span className="mono-small"><Camera size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />{MOTIONS.find((m) => m.value === motion)?.label}</span>
                <span className="mono-small">·</span>
                <span className="mono-small">{duration}s · {aspectLabel}</span>
              </div>
            </div>

            {result ? (
              <div ref={resultRef} className="col gap-12">
                <div className="stage-checker vs-original">
                  <video key={result.id} className="vs-result-video" controls src={result.fileUrl} poster={result.thumbUrl} />
                </div>
                <div className="row between gap-10 wrap vs-result-bar">
                  <div className="grow" style={{ minWidth: 180 }}>
                    <div className="row gap-8 wrap">
                      <Badge tone="green" dot><CheckCircle2 size={11} />Rendered</Badge>
                      <span className="fw-600 fs-13 truncate" title={result.name}>{result.name}</span>
                    </div>
                    <div className="mono-small mt-4">
                      {result.meta?.width || '—'}×{result.meta?.height || '—'} · {fmtTime(result.meta?.duration || 0)} · {formatBytes(result.size)} · {result.meta?.engine || 'Motion Engine'} · {timeAgo(result.created_at)}
                    </div>
                  </div>
                  <div className="row gap-8 wrap">
                    <a className="btn btn-soft" href={`/api/assets/${result.id}/download`}><Download size={15} />Download</a>
                    <button className="btn btn-primary" onClick={() => sendToEditor(result)} disabled={!canWrite}><Film size={15} />Send to Video Editor<ArrowRight size={14} /></button>
                    <Link className="btn btn-ghost btn-icon" to="/assets" title="Open Asset Library"><Library size={16} /></Link>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="stage-checker vs-original" style={{ minHeight: 380 }}>
                  <div className="vs-preview" style={previewStyle}>
                    <div className="vs-preview-grid" aria-hidden />
                    <div className="vs-preview-glow" aria-hidden />
                    <div className="vs-preview-top">
                      <span className="vs-preview-tag"><span className="pulse-dot" /> MODUS MOTION ENGINE</span>
                      <span className="vs-preview-tag">{style.toUpperCase()}</span>
                    </div>
                    <div className="vs-preview-mid">
                      <div className="vs-preview-icon"><Clapperboard size={24} /></div>
                      <div className="vs-preview-prompt">{prompt.trim() || 'Your scene preview appears here after rendering.'}</div>
                      {title.trim() && <div className="vs-preview-title">{title.trim().toUpperCase()}</div>}
                    </div>
                    <div className="vs-preview-bottom">
                      <span>{MOTIONS.find((m) => m.value === motion)?.label}</span>
                      <span>{duration}s · {aspect}</span>
                    </div>
                  </div>
                </div>
                <div className="mt-12 row between gap-10 wrap">
                  <div className="muted fs-12">
                    {projectId ? <>Target project: <span className="accent">{projectName || 'Active project'}</span></> : 'No project selected — the result is saved to the shared library.'}
                  </div>
                  <div className="row gap-6">
                    <Badge>Cameras: push · pull · pan</Badge>
                    <Badge>Dissolve transition</Badge>
                    <Badge>Film grade</Badge>
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="card card-pad vs-how">
            <div className="section-title mb-8"><Layers size={16} className="accent" />How the local Motion Engine works</div>
            <div className="vs-how-grid">
              <div><span className="vs-how-num">01</span><strong>Original scene art</strong><p>Your prompt and style select the palette, composition and title treatment. Two original procedural frames are rendered locally.</p></div>
              <div><span className="vs-how-num">02</span><strong>Real camera motion</strong><p>FFmpeg animates the frames with a continuous push, pull or pan, then blends a dissolve between both shots.</p></div>
              <div><span className="vs-how-num">03</span><strong>Graded master</strong><p>Color grade, fade in/out, H.264 MP4 at 30fps. The result lands in the Asset Library and can go straight to the Video Editor.</p></div>
            </div>
          </div>
        </section>

        {/* ------------ Right rail ------------ */}
        <aside className="col gap-14 studio-right">
          <div className="studio-panel">
            <div className="studio-panel-title"><span><Cpu size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Engine status</span><Badge tone="green">READY</Badge></div>
            <div className="kv"><span>Active renderer</span><span>MODUS Motion Engine (procedural)</span></div>
            <div className="kv"><span>Runs on</span><span>Local CPU + FFmpeg</span></div>
            <div className="kv"><span>Watermarks / limits</span><span>None</span></div>
            <div className="kv"><span>ComfyUI endpoint</span><span>{ai ? (ai.comfyui?.reachable ? <span className="accent">Reachable</span> : 'Not connected') : 'Checking…'}</span></div>
            <div className="kv"><span>Diffusion video models</span><span>Not installed</span></div>
            <InfoNote tone={ai?.comfyui?.reachable ? 'blue' : 'neutral'} icon={<Info size={15} />}>
              {ai?.comfyui?.reachable
                ? 'ComfyUI is reachable, but AI video workflows are not wired into this build. Motion Engine remains the active renderer.'
                : 'AI video generation (Wan, LTX, AnimateDiff via ComfyUI) is not installed. See Model Manager for licenses and requirements. Motion Engine works now with no downloads.'}
            </InfoNote>
            {projectId && (
              <div className="vs-target">
                <div className="mono-small">TARGET PROJECT</div>
                <div className="fs-12 fw-500 truncate mt-4">{projectName || 'Loading project…'}</div>
                <button className="btn btn-sm btn-ghost mt-6" style={{ alignSelf: 'flex-start', marginLeft: -8 }} onClick={() => { setSearchParams({}); navigate('/video'); }}>
                  <RefreshCw size={12} />Use active project from top bar
                </button>
              </div>
            )}
          </div>

          <div className="studio-panel">
            <div className="studio-panel-title"><span><MonitorPlay size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Recent renders</span><span className="eyebrow">{recent.length}</span></div>
            {recentLoading ? (
              <div className="loading-block" style={{ padding: '18px 8px' }}><Spinner size={16} /><span>Loading…</span></div>
            ) : recent.length === 0 ? (
              <div className="muted fs-12 lh-16">No Motion Engine renders yet. Generate your first scene and it will appear here and in the Asset Library.</div>
            ) : (
              <div className="vs-recent-list">
                {recent.slice(0, 8).map((a) => (
                  <button key={a.id} type="button" className={`vs-recent-item ${result?.id === a.id ? 'active' : ''}`} onClick={() => { setResult(a); setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60); }}>
                    <AssetThumb asset={a} className="vs-recent-thumb" />
                    <span className="grow">
                      <span className="vs-recent-name">{a.name}</span>
                      <span className="mono-small">{fmtTime(a.meta?.duration || 0)} · {a.meta?.aspect || '16:9'} · {timeAgo(a.created_at)}</span>
                    </span>
                    <Play size={13} className="accent" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="studio-panel vs-tip">
            <div className="studio-panel-title"><span><ShieldCheck size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Production note</span></div>
            <p className="muted fs-12 lh-16">Motion Engine outputs are original procedural visuals generated on this computer. For live-action or character animation with true image-to-video, connect a compatible ComfyUI video workflow or keep building multi-scene edits in the Video Editor.</p>
            <button className="btn btn-sm btn-soft" onClick={() => sendToEditor(result || { id: '', name: '' } as Asset)} disabled={!result || !canWrite}><Film size={13} />Continue in Video Editor</button>
          </div>
        </aside>
      </div>

      <AssetPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(picked) => { if (picked[0]) setReference(picked[0]); }}
        kinds={['image']}
        title="Choose a visual reference"
        projectId={projectId || null}
      />
    </div>
  );
}
