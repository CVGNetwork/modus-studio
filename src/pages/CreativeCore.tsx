import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Sparkles, Send, Paperclip, Trash2, User, Bot, Play, CheckCircle2, Circle, AlertTriangle, Wrench, Cpu, Layers, ArrowRight,
  ImagePlus, X, RefreshCw, ExternalLink, ListChecks, BrainCircuit, Mic, Boxes, Info, ShieldCheck, ClipboardList,
} from 'lucide-react';
import { PageHeader, Badge, Spinner, InfoNote, cx } from '../components/ui';
import { AssetPicker, AssetThumb } from '../components/ui';
import { api, timeAgo, formatDate } from '../lib/api';
import { useAuth, useToast, useWorkspace } from '../lib/store';
import type { Asset, CoreMessage, CorePlan } from '../lib/types';
import '../styles/workspace.css';

const SUGGESTIONS = [
  'Create a cinematic Fallout-inspired music video using this song and my avatar.',
  'Design a bold neon gaming YouTube thumbnail with the title "NIGHT RAID".',
  'Generate cinematic concept art of a ruined neon city at dusk.',
  'Make a 6 second cinematic motion scene of a ranger walking through a dust storm.',
  'Find the best highlight moments in my gameplay recording.',
  'Write captions and burn them into my video.',
  'Automate: generate an image, upscale it and export WebP.',
  'Compose a dark synth soundtrack for my next video.',
];

function StepIcon({ status }: { status: string }) {
  if (status === 'done') return <CheckCircle2 size={14} color="var(--accent)" />;
  if (status === 'needs_input') return <AlertTriangle size={14} color="var(--warn)" />;
  return <Circle size={14} color="var(--muted)" />;
}

function PlanCard({ plan, onExecute, onOpen, busy, executedPlan }: { plan: CorePlan; onExecute: () => void; onOpen: () => void; busy: boolean; executedPlan?: boolean }) {
  const done = plan.steps.filter((s) => s.status === 'done').length;
  const needs = plan.steps.filter((s) => s.status === 'needs_input').length;
  const isExecuted = executedPlan || plan.executed;
  return (
    <div className="core-plan">
      <div className="row between gap-10 wrap">
        <div className="row gap-8" style={{ minWidth: 0 }}>
          <span className="core-plan-title">{plan.title}</span>
          <Badge tone="green">{plan.intent === 'general' ? 'Production plan' : plan.intent.replace('_', ' ')}</Badge>
        </div>
        <span className="mono-small">{plan.engine}</span>
      </div>
      <p className="fs-13" style={{ color: 'var(--text-2)', lineHeight: 1.6 }}>{plan.summary}</p>

      {plan.attachments?.length > 0 && (
        <div>
          <div className="label mb-4">Attached references</div>
          <div className="core-attach">
            {plan.attachments.map((a) => (
              <span key={a.id} className="core-attach-chip" title={`${a.name} — ${a.role}`}>
                <span className="row" style={{ gap: 5, minWidth: 0 }}><Layers size={12} /><span>{a.name}</span></span>
                <span className="dim" style={{ fontSize: 10 }}>{a.role}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="label mb-4">Production steps · {done}/{plan.steps.length} done{needs ? ` · ${needs} need input` : ''}</div>
        <div className="core-steps">
          {plan.steps.map((s, i) => (
            <div key={s.id || i} className={cx('core-step', s.status)}>
              <span className="core-step-num">{s.status === 'done' ? <CheckCircle2 size={12} /> : i + 1}</span>
              <div className="grow">
                <div className="core-step-title">{s.title}<span className="core-step-module">{s.module}</span></div>
                <div className="core-step-detail">{s.detail}</div>
                {s.result && <div className="core-step-detail" style={{ color: s.status === 'needs_input' ? 'var(--warn)' : 'var(--accent)' }}>{s.result}</div>}
              </div>
              <Badge tone={s.status === 'done' ? 'green' : s.status === 'needs_input' ? 'amber' : 'neutral'}>{s.status === 'done' ? 'Done' : s.status === 'needs_input' ? 'Needs input' : 'Planned'}</Badge>
            </div>
          ))}
        </div>
      </div>

      {plan.recommended?.tools?.length > 0 && (
        <div>
          <div className="label mb-4">Recommended tools</div>
          <div className="core-pills">
            {plan.recommended.tools.map((t) => <span key={t} className="tag">{t}</span>)}
          </div>
        </div>
      )}
      {plan.recommended?.models?.length > 0 && (
        <div>
          <div className="label mb-4">Models & licenses</div>
          <div className="col gap-4">
            {plan.recommended.models.map((m) => (
              <div key={m.name} className="fs-12" style={{ color: 'var(--text-2)' }}><strong>{m.name}</strong> <span className="muted">— {m.note}</span></div>
            ))}
          </div>
        </div>
      )}

      {plan.notes?.length > 0 && (
        <div className="col gap-4">
          {plan.notes.map((n, i) => (
            <div key={i} className="fs-12 muted" style={{ lineHeight: 1.5 }}>• {n}</div>
          ))}
        </div>
      )}

      <div className="divider" style={{ margin: '2px 0' }} />
      <div className="row gap-8 wrap">
        {!isExecuted ? (
          <button className="btn btn-primary btn-sm" onClick={onExecute} disabled={busy}>
            {busy ? <Spinner size={14} /> : <Play size={14} />}{busy ? 'Building project…' : 'Run plan now'}
          </button>
        ) : (
          <Badge tone="green" dot>Project created</Badge>
        )}
        <button className="btn btn-sm" onClick={onOpen}>
          <ExternalLink size={14} />Open {plan.studioLabel}
        </button>
      </div>
      {isExecuted && needs > 0 && (
        <div className="fs-12" style={{ color: 'var(--warn)' }}>
          Some steps need your input. {plan.studioLabel} is open with the project loaded so you can finish them.
        </div>
      )}
    </div>
  );
}

export default function CreativeCore() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { canWrite } = useAuth();
  const toast = useToast();
  const { refreshProjects, setActiveProjectId, system } = useWorkspace();

  const [messages, setMessages] = useState<CoreMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<Asset[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [executingId, setExecutingId] = useState('');
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState('');
  const [ai, setAi] = useState<any>(system?.ai || null);
  const [refreshingAi, setRefreshingAi] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const autoSentRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const d = await api('/api/core/messages');
      setMessages(d.messages || []);
    } catch (e: any) {
      setError(e?.message || 'Could not load the conversation.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (system?.ai) setAi(system.ai);
  }, [system?.ai]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, sending]);

  const refreshAi = async () => {
    setRefreshingAi(true);
    try {
      const data = await api('/api/ai/status?force=1');
      setAi(data);
    } catch (e: any) {
      toast.error(e?.message || 'Could not check connectors.');
    } finally {
      setRefreshingAi(false);
    }
  };

  const send = useCallback(async (text: string, files: Asset[]) => {
    const message = text.trim();
    if (!message || sending) return;
    if (!canWrite) { toast.error('Your account is read-only. Ask the studio owner for editor access.'); return; }
    setSending(true);
    setError('');
    setInput('');
    // Optimistic user bubble.
    const tempId = `tmp_${Date.now()}`;
    const optimistic: CoreMessage = { id: tempId, role: 'user', content: message, meta: { assetIds: files.map((f) => f.id) }, created_at: new Date().toISOString() };
    setMessages((m) => [...m, optimistic]);
    try {
      const res = await api('/api/core/chat', { body: { message, assetIds: files.map((f) => f.id) } });
      setMessages((m) => {
        const without = m.filter((x) => x.id !== tempId);
        return [...without, res.userMessage, res.assistantMessage];
      });
      setAttachments([]);
    } catch (e: any) {
      setMessages((m) => m.filter((x) => x.id !== tempId));
      setInput(message);
      const msg = e?.message || 'Creative Core could not answer.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSending(false);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [sending, canWrite, toast]);

  // Handle ?prompt= passed from the dashboard or other studios.
  useEffect(() => {
    const prompt = searchParams.get('prompt');
    if (!prompt || autoSentRef.current) return;
    autoSentRef.current = true;
    if (loading) return;
    if (!canWrite) { setInput(prompt); return; }
    send(prompt, []);
  }, [searchParams, loading, canWrite, send]);

  const execute = async (msg: CoreMessage) => {
    if (!canWrite) return;
    setExecutingId(msg.id);
    setError('');
    try {
      const res = await api('/api/core/execute', { body: { messageId: msg.id } });
      const plan: CorePlan = res.plan;
      toast.success(`Project "${plan.title}" created.`);
      await load();
      await refreshProjects();
      if (plan.projectId) setActiveProjectId(plan.projectId);
      if (plan.redirect) navigate(plan.redirect);
    } catch (e: any) {
      const m = e?.message || 'The plan could not run.';
      setError(m);
      toast.error(m);
    } finally {
      setExecutingId('');
    }
  };

  const openStudio = (msg: CoreMessage) => {
    const plan: CorePlan | undefined = msg.meta?.plan;
    if (!plan) return;
    if (plan.projectId) {
      setActiveProjectId(plan.projectId);
      navigate(plan.redirect || plan.studioPath);
    } else {
      navigate(plan.studioPath);
    }
  };

  const clear = async () => {
    if (clearing) return;
    if (!window.confirm('Clear the whole Creative Core conversation? Projects and assets already created are not removed.')) return;
    setClearing(true);
    try {
      await api('/api/core/messages', { method: 'DELETE' });
      setMessages([]);
      toast.success('Conversation cleared.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not clear the conversation.');
    } finally {
      setClearing(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send(input, attachments);
    }
  };

  const llmReady = Boolean(ai?.llm?.reachable);
  const canSend = canWrite && input.trim().length > 0 && !sending;

  const engineLabel = useMemo(() => {
    if (ai?.llm?.reachable) return `Local LLM planner · ${ai.llm.model || 'configured endpoint'}`;
    if (ai?.llm?.configured) return 'Local planner (LLM endpoint offline)';
    return 'Local rules planner · works without any external AI';
  }, [ai]);

  return (
    <div className="page">
      <PageHeader
        eyebrow="The central AI of MODUS"
        title="MODUS Creative Core"
        icon={<Sparkles size={20} />}
        subtitle="One assistant for the whole platform. Give it a goal, attach references, and it plans the production, prepares the project and opens the right studio."
        actions={
          <>
            <button className="btn" onClick={clear} disabled={clearing || !messages.length || !canWrite}>{clearing ? <Spinner size={15} /> : <Trash2 size={15} />}New thread</button>
            <Link to="/projects" className="btn"><ClipboardList size={15} />Projects</Link>
          </>
        }
      />

      {error && <InfoNote tone="red">{error}</InfoNote>}

      <div className="core-layout">
        <section className="card core-chat-card">
          <div className="core-chat-head">
            <div className="row gap-8">
              <span className="core-avatar" style={{ width: 28, height: 28 }}><Sparkles size={15} /></span>
              <div>
                <div className="fw-600 fs-13">Creative Core</div>
                <div className="mono-small" style={{ textTransform: 'none', letterSpacing: 0 }}>{engineLabel}</div>
              </div>
            </div>
            <Badge tone={canWrite ? 'green' : 'amber'} dot>{canWrite ? 'Ready' : 'Read-only'}</Badge>
          </div>

          <div className="core-messages" ref={scrollRef}>
            {loading ? (
              <div className="loading-block"><Spinner size={20} /><span>Loading conversation…</span></div>
            ) : !messages.length && !sending ? (
              <div className="col gap-14" style={{ padding: '18px 4px' }}>
                <div className="empty-icon"><Sparkles size={24} /></div>
                <div>
                  <h2 style={{ fontSize: 22, letterSpacing: '-0.03em' }}>What are we creating today?</h2>
                  <p className="muted mt-8" style={{ maxWidth: 560, lineHeight: 1.6 }}>
                    Creative Core understands requests in natural language. It can analyze the assets you attach, recommend tools and models, write prompts, build a production plan, create the project and storyboard, and hand the work to the correct studio.
                  </p>
                </div>
                <div className="core-suggest" style={{ maxWidth: 640 }}>
                  {SUGGESTIONS.slice(0, 5).map((s) => (
                    <button key={s} onClick={() => { setInput(s); inputRef.current?.focus(); }} disabled={!canWrite}>{s}</button>
                  ))}
                </div>
                <div className="fs-12 muted" style={{ lineHeight: 1.6 }}>
                  Tip: attach a song, avatar or reference image with the paperclip button. Say “using this song” and the planner will route to the Music Video Studio.
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const plan: CorePlan | undefined = msg.meta?.plan;
                const assetIds: string[] = msg.meta?.assetIds || [];
                const isUser = msg.role === 'user';
                return (
                  <div key={msg.id} className={cx('core-msg', isUser && 'user')}>
                    <span className="core-avatar">{isUser ? <User size={15} /> : <Bot size={15} />}</span>
                    <div className="core-bubble">
                      {!isUser && msg.meta?.followUp && <Badge tone="green" dot>Plan executed</Badge>}
                      <div className={cx('pre-wrap', !isUser && msg.meta?.followUp && 'mt-8')}>{msg.content}</div>
                      {isUser && assetIds.length > 0 && (
                        <div className="core-bubble-meta"><Paperclip size={11} />{assetIds.length} reference{assetIds.length > 1 ? 's' : ''} attached</div>
                      )}
                      {plan && (
                        <PlanCard
                          plan={plan}
                          busy={executingId === msg.id}
                          executedPlan={false}
                          onExecute={() => execute(msg)}
                          onOpen={() => openStudio(msg)}
                        />
                      )}
                      <div className="core-bubble-meta">
                        <span>{timeAgo(msg.created_at)}</span>
                        {msg.created_at && <span title={formatDate(msg.created_at)}>· {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            {sending && (
              <div className="core-msg">
                <span className="core-avatar"><Bot size={15} /></span>
                <div className="core-bubble">
                  <div className="row gap-8"><span className="core-typing"><i /><i /><i /></span><span className="muted fs-12">Creative Core is planning your production…</span></div>
                </div>
              </div>
            )}
          </div>

          <div className="core-composer">
            {attachments.length > 0 && (
              <div className="core-attach">
                {attachments.map((a) => (
                  <span key={a.id} className="core-attach-chip">
                    {a.kind === 'image' ? <img src={a.thumbUrl} alt="" /> : <span className="row" style={{ paddingLeft: 4 }}><Layers size={12} /></span>}
                    <span>{a.name}</span>
                    <button className="chip-x" onClick={() => setAttachments((x) => x.filter((y) => y.id !== a.id))} aria-label={`Remove ${a.name}`}><X size={10} /></button>
                  </span>
                ))}
              </div>
            )}
            <div className="core-composer-row">
              <button className="btn btn-icon" onClick={() => setPickerOpen(true)} title="Attach reference assets" aria-label="Attach reference assets" disabled={!canWrite}><Paperclip size={16} /></button>
              <textarea
                ref={inputRef}
                className="textarea grow"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={canWrite ? 'Describe what you want to create… (Enter to send, Shift+Enter for a new line)' : 'Your account is read-only.'}
                disabled={!canWrite || sending}
                rows={2}
                aria-label="Message Creative Core"
              />
              <button className="btn btn-primary btn-icon" style={{ height: 46, width: 46 }} onClick={() => send(input, attachments)} disabled={!canSend} aria-label="Send message">
                {sending ? <Spinner size={16} /> : <Send size={16} />}
              </button>
            </div>
            <div className="core-hint">Enter sends · Shift+Enter adds a line. Attachments stay private and are only read by engines you configure.</div>
          </div>
        </section>

        <aside className="core-side">
          <section className="card card-pad">
            <div className="panel-title"><h2><BrainCircuit size={16} />Planner engine</h2><button className="btn btn-ghost btn-sm" onClick={refreshAi} disabled={refreshingAi} title="Re-check connectors">{refreshingAi ? <Spinner size={13} /> : <RefreshCw size={13} />}</button></div>
            <div className="col gap-6">
              <div className="kv"><span>Planner</span><span>{llmReady ? <Badge tone="green">Local LLM</Badge> : <Badge tone="blue">Rules planner</Badge>}</span></div>
              <div className="kv"><span>LLM endpoint</span><span className="mono-small">{ai?.llm?.reachable ? ai.llm.model : ai?.llm?.configured ? 'Offline' : 'Not set'}</span></div>
              <div className="kv"><span>ComfyUI</span><span className="mono-small">{ai?.comfyui?.reachable ? 'Connected' : 'Not connected'}</span></div>
              <div className="kv"><span>Whisper</span><span className="mono-small">{ai?.whisper?.reachable ? 'Connected' : 'Not connected'}</span></div>
            </div>
            <div className="mt-12">
              {llmReady ? (
                <InfoNote tone="green" icon={<ShieldCheck size={15} />}>Your local LLM improves the wording of plans. Prompts go only to the endpoint you configured.</InfoNote>
              ) : (
                <InfoNote tone="blue" icon={<Info size={15} />}>The built-in rules planner understands requests and creates real projects with no external service. Add a local LLM in Settings for richer plan wording.</InfoNote>
              )}
            </div>
          </section>

          <section className="card card-pad">
            <div className="panel-title"><h2><Sparkles size={16} />Try a request</h2></div>
            <div className="core-suggest">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => { setInput(s); inputRef.current?.focus(); }} disabled={!canWrite}>{s}</button>
              ))}
            </div>
          </section>

          <section className="card card-pad">
            <div className="panel-title"><h2><ListChecks size={16} />What happens when you run a plan</h2></div>
            <div className="step-list">
              {[
                ['Plan', 'Creative Core reads your words and attached assets, then picks the studio and steps.'],
                ['Project', 'A private project is created with your prompt, references and plan saved to it.'],
                ['Assets', 'Working assets are really generated locally: storyboard scenes, base art or setup data.'],
                ['Hand-off', 'The matching studio opens with your project loaded. Steps that need your input are marked.'],
              ].map(([t, d], i) => (
                <div className="step-item" key={t}>
                  <span className="step-num">{i + 1}</span>
                  <div><div className="fs-13 fw-500">{t}</div><div className="fs-12 muted" style={{ lineHeight: 1.5 }}>{d}</div></div>
                </div>
              ))}
            </div>
          </section>

          <section className="card card-pad">
            <div className="panel-title"><h2><Wrench size={16} />Connected modules</h2></div>
            <div className="col gap-6">
              {[
                ['/image', 'Image Studio', Cpu], ['/design', 'Design Studio', ImagePlus], ['/video', 'Video Generation', Play],
                ['/music-videos', 'Music Video Studio', Sparkles], ['/music', 'Music Studio', Layers], ['/clipper', 'Auto Clipper', Boxes],
                ['/captions', 'Caption Studio', Mic], ['/workflows', 'Workflow Builder', ArrowRight],
              ].map(([to, label, Icon]: any) => (
                <Link key={to} to={to} className="row gap-8 fs-12" style={{ color: 'var(--text-2)', padding: '3px 0' }}>
                  <Icon size={14} style={{ color: 'var(--accent)' }} /><span className="grow">{label}</span><ArrowRight size={12} style={{ color: 'var(--dim)' }} />
                </Link>
              ))}
            </div>
          </section>
        </aside>
      </div>

      <AssetPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        multiple
        title="Attach reference assets"
        projectId={undefined}
        onPick={(picked) => {
          setAttachments((prev) => {
            const map = new Map(prev.map((a) => [a.id, a]));
            picked.forEach((a) => map.set(a.id, a));
            return Array.from(map.values()).slice(0, 12);
          });
        }}
      />
    </div>
  );
}
