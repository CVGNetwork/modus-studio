import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Cpu, Search, RefreshCw, HardDrive, MemoryStick, Monitor, Box, ExternalLink, Info, ShieldCheck, CheckCircle2,
  AlertTriangle, XCircle, Server, Layers, Trash2, FolderPlus, X, Wifi, WifiOff, Scale, FileCheck2, Sparkles,
} from 'lucide-react';
import { PageHeader, Badge, Spinner, InfoNote, EmptyState, Modal, Tabs, cx } from '../components/ui';
import { api, formatBytes, formatDate } from '../lib/api';
import { useAuth, useToast } from '../lib/store';
import { Link } from 'react-router-dom';
import '../styles/automation.css';

type Compat = { level: 'gpu' | 'tight' | 'low' | 'cpu'; label: string };
type ModelRow = {
  id: string; name: string; family: string; task: string; params: string; sizeGb: number; vramGb: number;
  license: string; commercialUse: 'allowed' | 'conditional' | 'non-commercial' | 'check'; licenseNote: string;
  licenseUrl: string; sourceUrl: string; installHint: string; tags: string[]; comfyNode?: string;
  compatibility: Compat; installed: boolean; registration: any;
};
type ModelsData = {
  models: ModelRow[];
  installed: any[];
  hardware: { gpu: any; memory: { total: number; free: number; used: number }; cpu: any; disk: { total: number; free: number; used: number } | null; platform: string };
  comfyui: { url: string; reachable: boolean; checkpoints: string[]; error?: string; checkpointSelected?: string };
  blender: { path: string; available: boolean; version?: string };
  note: string;
};

const LICENSE_BADGE: Record<string, { tone: 'green' | 'amber' | 'red' | 'purple'; label: string }> = {
  allowed: { tone: 'green', label: 'Commercial use allowed' },
  conditional: { tone: 'amber', label: 'Commercial: check terms' },
  'non-commercial': { tone: 'red', label: 'Non-commercial only' },
  check: { tone: 'purple', label: 'Review license' },
};
const COMPAT_TONE: Record<string, 'green' | 'amber' | 'red' | 'blue'> = { gpu: 'green', tight: 'amber', low: 'red', cpu: 'blue' };
const COMPAT_LABEL: Record<string, string> = { gpu: 'Fits GPU', tight: 'Tight fit', low: 'Offload / quantize', cpu: 'CPU / low-VRAM' };

export default function Models() {
  const { isOwner, canWrite } = useAuth();
  const toast = useToast();

  const [data, setData] = useState<ModelsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [tab, setTab] = useState<'catalog' | 'installed' | 'comfy'>('catalog');
  const [query, setQuery] = useState('');
  const [family, setFamily] = useState('all');
  const [license, setLicense] = useState('all');
  const [compat, setCompat] = useState('all');

  const [regModel, setRegModel] = useState<ModelRow | null>(null);
  const [regPath, setRegPath] = useState('');
  const [regNotes, setRegNotes] = useState('');
  const [regError, setRegError] = useState('');
  const [registering, setRegistering] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const res: ModelsData = await api('/api/models');
      setData(res);
      setError('');
    } catch (e: any) {
      setError(e?.message || 'Could not load the model catalog.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const families = useMemo(() => Array.from(new Set((data?.models || []).map((m) => m.family))).sort(), [data]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.models || []).filter((m) => {
      if (family !== 'all' && m.family !== family) return false;
      if (license !== 'all' && m.commercialUse !== license) return false;
      if (compat !== 'all' && m.compatibility.level !== compat) return false;
      if (q && !`${m.name} ${m.family} ${m.task} ${m.params} ${m.tags.join(' ')} ${m.license}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data, query, family, license, compat]);

  const installable = (data?.models || []).filter((m) => m.compatibility.level === 'gpu').length;
  const gpu = data?.hardware?.gpu;

  const openRegister = (m: ModelRow) => {
    if (!isOwner) { toast.error('Only the studio owner can register model files.'); return; }
    setRegModel(m);
    const existingPath = m.registration?.path || '';
    setRegPath(existingPath);
    setRegNotes('');
    setRegError('');
  };

  const submitRegister = async () => {
    if (!regModel) return;
    const p = regPath.trim();
    if (!p) { setRegError('Enter the full path to the model file on this computer.'); return; }
    setRegistering(true);
    setRegError('');
    try {
      await api('/api/models/register', { body: { modelId: regModel.id, path: p, notes: regNotes.trim() } });
      toast.success(`${regModel.name} registered as a local file.`);
      setRegModel(null);
      await load(true);
    } catch (e: any) {
      setRegError(e?.message || 'Could not register the file.');
    } finally {
      setRegistering(false);
    }
  };

  const unregister = async (row: any) => {
    if (!isOwner) { toast.error('Only the studio owner can remove registrations.'); return; }
    if (!window.confirm(`Remove the local registration for "${row.name}"? The model file stays on disk.`)) return;
    setRemovingId(row.id);
    try {
      await api(`/api/models/${row.id}`, { method: 'DELETE' });
      toast.success('Registration removed. The file was not deleted.');
      await load(true);
    } catch (e: any) {
      toast.error(e?.message || 'Could not remove the registration.');
    } finally {
      setRemovingId(null);
    }
  };

  const comfy = data?.comfyui;
  const blender = data?.blender;

  return (
    <div className="page mm-page">
      <PageHeader
        eyebrow="STUDIO · MODEL & RESOURCE MANAGER"
        title="Model Manager"
        icon={<Cpu size={20} />}
        subtitle="Check hardware fit, licensing and status for open models. MODUS never downloads weights automatically: install models with their own instructions, then register the local file here and select them in your ComfyUI or local service."
        actions={
          <>
            <button className="btn" onClick={() => load(true)} disabled={refreshing || loading}>{refreshing ? <Spinner size={14} /> : <RefreshCw size={14} />}Refresh status</button>
            <Link to="/settings" className="btn btn-primary"><Sparkles size={14} />Connector settings</Link>
          </>
        }
      />

      {loading ? (
        <div className="card"><div className="loading-block"><Spinner size={18} /><span>Checking hardware, licenses and local connectors…</span></div></div>
      ) : error && !data ? (
        <InfoNote tone="red"><strong>Could not load the model manager.</strong> {error} <button className="btn-link" onClick={() => load()}>Try again</button></InfoNote>
      ) : data ? (
        <>
          {/* ---------- Hardware ---------- */}
          <div className="mm-hw-grid">
            <div className="mm-hw-card">
              <div className="mm-hw-head"><span className="mm-hw-icon"><Monitor size={16} /></span><span className="label">GRAPHICS</span></div>
              {gpu ? (
                <>
                  <div className="mm-hw-value">{gpu.name}</div>
                  <div className="mm-hw-sub">{(gpu.memoryTotalMb / 1024).toFixed(1)} GB VRAM · {gpu.utilization}% load · {gpu.temperature}°C</div>
                  <div className="mm-hw-bar"><div className="mm-hw-bar-fill" style={{ width: `${Math.min(100, Math.round((gpu.memoryUsedMb / Math.max(1, gpu.memoryTotalMb)) * 100))}%` }} /></div>
                  <div className="mono-small">{(gpu.memoryUsedMb / 1024).toFixed(1)} GB VRAM in use</div>
                </>
              ) : (
                <>
                  <div className="mm-hw-value">No NVIDIA GPU detected</div>
                  <div className="mm-hw-sub">CPU mode works for the built-in procedural studios. Local diffusion needs an NVIDIA GPU with CUDA or a compatible setup.</div>
                </>
              )}
            </div>
            <div className="mm-hw-card">
              <div className="mm-hw-head"><span className="mm-hw-icon"><MemoryStick size={16} /></span><span className="label">MEMORY</span></div>
              <div className="mm-hw-value">{formatBytes(data.hardware.memory.used)} <span className="mm-hw-dim">/ {formatBytes(data.hardware.memory.total)}</span></div>
              <div className="mm-hw-bar"><div className="mm-hw-bar-fill" style={{ width: `${Math.min(100, Math.round((data.hardware.memory.used / Math.max(1, data.hardware.memory.total)) * 100))}%` }} /></div>
              <div className="mm-hw-sub">{formatBytes(data.hardware.memory.free)} free system RAM</div>
            </div>
            <div className="mm-hw-card">
              <div className="mm-hw-head"><span className="mm-hw-icon"><Cpu size={16} /></span><span className="label">PROCESSOR</span></div>
              <div className="mm-hw-value mm-hw-value-sm">{data.hardware.cpu.model}</div>
              <div className="mm-hw-sub">{data.hardware.cpu.cores} logical cores{data.hardware.cpu.speedMhz ? ` · ~${(data.hardware.cpu.speedMhz / 1000).toFixed(1)} GHz` : ''}</div>
              <div className="mono-small">Load average: {Number(data.hardware.cpu.load || 0).toFixed(2)}</div>
            </div>
            <div className="mm-hw-card">
              <div className="mm-hw-head"><span className="mm-hw-icon"><HardDrive size={16} /></span><span className="label">STORAGE</span></div>
              {data.hardware.disk ? (
                <>
                  <div className="mm-hw-value">{formatBytes(data.hardware.disk.free)} <span className="mm-hw-dim">free</span></div>
                  <div className="mm-hw-bar"><div className="mm-hw-bar-fill" style={{ width: `${Math.min(100, Math.round((data.hardware.disk.used / Math.max(1, data.hardware.disk.total)) * 100))}%` }} /></div>
                  <div className="mm-hw-sub">{formatBytes(data.hardware.disk.used)} used of {formatBytes(data.hardware.disk.total)} on the MODUS drive</div>
                </>
              ) : (
                <div className="mm-hw-sub">Disk usage is not available on this system.</div>
              )}
            </div>
          </div>

          <InfoNote tone="neutral" icon={<Scale size={15} />}>{data.note}</InfoNote>
          {!isOwner && (
            <InfoNote tone="amber" icon={<ShieldCheck size={15} />}>
              You can browse the catalog. Registering or removing model files is limited to the studio owner.
            </InfoNote>
          )}

          {/* ---------- Connector strip ---------- */}
          <div className="mm-conn-grid">
            <div className={cx('mm-conn-card', comfy?.reachable ? 'ok' : 'off')}>
              <div className="mm-conn-head">
                <span className="mm-conn-icon">{comfy?.reachable ? <Wifi size={15} /> : <WifiOff size={15} />}</span>
                <strong>ComfyUI</strong>
                <Badge tone={comfy?.reachable ? 'green' : 'neutral'} dot>{comfy?.reachable ? 'Reachable' : comfy?.url ? 'Not reachable' : 'Not configured'}</Badge>
                <Link to="/settings" className="btn btn-sm btn-ghost" style={{ marginLeft: 'auto' }}>Configure</Link>
              </div>
              <div className="muted fs-12 lh-16">
                {comfy?.reachable
                  ? <>Endpoint <span className="mono">{comfy.url}</span> · {comfy.checkpoints.length} checkpoint{comfy.checkpoints.length === 1 ? '' : 's'} found. {comfy.checkpointSelected ? <>Active checkpoint: <span className="accent">{comfy.checkpointSelected}</span>.</> : 'No checkpoint selected yet — choose one in Settings.'}</>
                  : comfy?.url
                    ? <>Endpoint <span className="mono">{comfy.url}</span> did not respond{comfy.error ? ` (${comfy.error})` : ''}. Start ComfyUI on this computer, or update the URL in Settings. Image Studio falls back to the local procedural engine.</>
                    : <>ComfyUI URL is not set. Install ComfyUI, start it (default <span className="mono">http://127.0.0.1:8188</span>) and add the URL in Settings to enable diffusion models.</>}
              </div>
            </div>
            <div className={cx('mm-conn-card', blender?.available ? 'ok' : 'off')}>
              <div className="mm-conn-head">
                <span className="mm-conn-icon"><Box size={15} /></span>
                <strong>Blender</strong>
                <Badge tone={blender?.available ? 'green' : 'neutral'} dot>{blender?.available ? 'Available' : 'Not found'}</Badge>
                <Link to="/settings" className="btn btn-sm btn-ghost" style={{ marginLeft: 'auto' }}>Configure</Link>
              </div>
              <div className="muted fs-12 lh-16">
                {blender?.available
                  ? <>{blender.version || 'Blender'} at <span className="mono">{blender.path}</span>. Blender is optional and is not launched by the browser studios; use it for sculpting, rigging, physics and motion capture with GLB files exported from the 3D &amp; Animation Studio.</>
                  : <>{blender?.path ? <>No working Blender found at <span className="mono">{blender.path}</span>.</> : <>Blender is not installed or not on PATH.</>} Install Blender from blender.org and set the executable path in Settings (or <span className="mono">BLENDER_PATH</span>). The built-in 3D &amp; Animation Studio works without it.</>}
              </div>
            </div>
          </div>

          {/* ---------- Tabs ---------- */}
          <Tabs
            tabs={[
              { value: 'catalog', label: 'Model catalog', count: data.models.length },
              { value: 'installed', label: 'Registered files', count: data.installed.length },
              { value: 'comfy', label: 'ComfyUI checkpoints', count: comfy?.checkpoints?.length || 0 },
            ]}
            value={tab}
            onChange={setTab}
          />

          {tab === 'catalog' && (
            <>
              <div className="mm-toolbar">
                <div className="search-box grow"><Search size={15} /><input className="input" placeholder="Search models, families, tasks…" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
                <select className="select mm-filter" value={family} onChange={(e) => setFamily(e.target.value)} aria-label="Filter by family">
                  <option value="all">All families</option>
                  {families.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
                <select className="select mm-filter" value={license} onChange={(e) => setLicense(e.target.value)} aria-label="Filter by license status">
                  <option value="all">All license types</option>
                  <option value="allowed">Commercial use allowed</option>
                  <option value="conditional">Commercial: check terms</option>
                  <option value="non-commercial">Non-commercial only</option>
                  <option value="check">Review license</option>
                </select>
                <select className="select mm-filter" value={compat} onChange={(e) => setCompat(e.target.value)} aria-label="Filter by hardware fit">
                  <option value="all">Any hardware fit</option>
                  <option value="gpu">Fits GPU</option>
                  <option value="tight">Tight fit</option>
                  <option value="low">Offload / quantize</option>
                  <option value="cpu">CPU / low-VRAM</option>
                </select>
              </div>

              <div className="row between wrap gap-8">
                <div className="muted fs-12">Showing <strong>{filtered.length}</strong> of {data.models.length} catalog entries · {installable} fit this GPU · {data.installed.length} registered locally</div>
                {(query || family !== 'all' || license !== 'all' || compat !== 'all') && (
                  <button className="btn btn-sm btn-ghost" onClick={() => { setQuery(''); setFamily('all'); setLicense('all'); setCompat('all'); }}><X size={13} />Clear filters</button>
                )}
              </div>

              {filtered.length === 0 ? (
                <EmptyState icon={<Search size={22} />} title="No models match these filters" text="Clear the filters or search for another family, task or license type." />
              ) : (
                <div className="mm-grid">
                  {filtered.map((m) => {
                    const lb = LICENSE_BADGE[m.commercialUse] || LICENSE_BADGE.check;
                    return (
                      <article key={m.id} className={cx('mm-card', m.installed && 'installed')}>
                        <div className="mm-card-head">
                          <div className="grow">
                            <h3 className="mm-card-title">{m.name}</h3>
                            <div className="mm-card-sub">{m.family} · {m.task}</div>
                          </div>
                          {m.installed ? <Badge tone="green" dot>Registered</Badge> : <Badge tone="neutral">Not installed</Badge>}
                        </div>

                        <div className="mm-chips">
                          <span className="mm-chip">{m.params}</span>
                          <span className="mm-chip">~{m.sizeGb} GB download</span>
                          <span className="mm-chip">≥ {m.vramGb} GB VRAM</span>
                          {m.comfyNode && <span className="mm-chip mono">{m.comfyNode}</span>}
                        </div>

                        <div className="mm-badges">
                          <Badge tone={COMPAT_TONE[m.compatibility.level] || 'neutral'}>{m.compatibility.label}</Badge>
                          <Badge tone={lb.tone}>{lb.label}</Badge>
                        </div>

                        <div className="mm-license">
                          <div className="mm-license-name"><Scale size={12} />{m.license}</div>
                          <p>{m.licenseNote}</p>
                        </div>

                        <div className="mm-install-hint"><Info size={13} /><span>{m.installHint}</span></div>

                        {m.installed && m.registration && (
                          <div className="mm-reg-note">
                            <FileCheck2 size={13} />
                            <span className="truncate" title={m.registration.path}>{m.registration.path}</span>
                            <span className="mono-small">{formatBytes(m.registration.size_bytes)}</span>
                          </div>
                        )}

                        <div className="mm-card-links">
                          <a className="mm-link" href={m.licenseUrl} target="_blank" rel="noreferrer noopener">License terms <ExternalLink size={11} /></a>
                          <a className="mm-link" href={m.sourceUrl} target="_blank" rel="noreferrer noopener">Model source <ExternalLink size={11} /></a>
                        </div>

                        <div className="mm-card-actions">
                          {m.installed && m.registration ? (
                            <>
                              <button className="btn btn-sm" onClick={() => openRegister(m)} disabled={!isOwner} title={isOwner ? 'Update the registered file path or notes' : 'Owner only'}><FolderPlus size={13} />Update file</button>
                              <button className="btn btn-sm btn-danger" onClick={() => unregister(m.registration)} disabled={!isOwner || removingId === m.registration.id} title={isOwner ? 'Remove the registration (file stays on disk)' : 'Owner only'}>
                                {removingId === m.registration.id ? <Spinner size={13} /> : <Trash2 size={13} />}Unregister
                              </button>
                            </>
                          ) : (
                            <button className="btn btn-sm btn-primary" onClick={() => openRegister(m)} disabled={!isOwner} title={isOwner ? 'Register a model file already on this computer' : 'Only the studio owner can register model files'}>
                              <FolderPlus size={13} />Register local file
                            </button>
                          )}
                          {!isOwner && <span className="mono-small">Owner only</span>}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === 'installed' && (
            <>
              {data.installed.length === 0 ? (
                <EmptyState
                  icon={<FolderPlus size={24} />}
                  title="No local models registered yet"
                  text="Download a model with its official instructions, then register the file path on this computer from the catalog tab. Registering never moves or copies the file, and it never downloads anything."
                  action={<button className="btn btn-primary" onClick={() => setTab('catalog')}><Layers size={15} />Browse catalog</button>}
                />
              ) : (
                <div className="table-wrap">
                  <table className="table mm-table">
                    <thead>
                      <tr><th>Model</th><th>Family</th><th>Registered file</th><th>Size</th><th>Commercial use</th><th>Registered</th><th /></tr>
                    </thead>
                    <tbody>
                      {data.installed.map((row) => {
                        const lb = LICENSE_BADGE[row.commercial_use] || LICENSE_BADGE.check;
                        return (
                          <tr key={row.id}>
                            <td>
                              <div className="fw-600">{row.name}</div>
                              {row.notes && <div className="muted fs-11">{row.notes}</div>}
                            </td>
                            <td className="muted">{row.family}</td>
                            <td><div className="mm-path mono" title={row.path}>{row.path}</div></td>
                            <td className="mono nowrap">{formatBytes(row.size_bytes)}</td>
                            <td><Badge tone={lb.tone}>{lb.label}</Badge></td>
                            <td className="muted nowrap">{formatDate(row.installed_at)}</td>
                            <td className="text-right">
                              <button className="btn btn-sm btn-danger" onClick={() => unregister(row)} disabled={!isOwner || removingId === row.id} title={isOwner ? 'Remove registration (file stays on disk)' : 'Owner only'}>
                                {removingId === row.id ? <Spinner size={13} /> : <Trash2 size={13} />}Unregister
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="muted fs-12 lh-16">Unregistering removes the entry from MODUS only. Model files are never copied or deleted by this page.</div>
            </>
          )}

          {tab === 'comfy' && (
            <>
              <div className={cx('mm-comfy-head', comfy?.reachable ? 'ok' : 'off')}>
                <div className="row gap-10 wrap">
                  <span className="mm-conn-icon">{comfy?.reachable ? <Wifi size={16} /> : <WifiOff size={16} />}</span>
                  <div className="grow">
                    <div className="fw-600">ComfyUI endpoint</div>
                    <div className="muted fs-12">{comfy?.url ? <span className="mono">{comfy.url}</span> : 'No URL configured yet.'}</div>
                  </div>
                  <Badge tone={comfy?.reachable ? 'green' : 'neutral'} dot>{comfy?.reachable ? 'Reachable' : 'Not reachable'}</Badge>
                  <Link to="/settings" className="btn btn-sm">Open Settings</Link>
                </div>
                {!comfy?.reachable && (
                  <InfoNote tone="amber" icon={<AlertTriangle size={14} />}>
                    {comfy?.url ? <>ComfyUI did not respond{comfy.error ? `: ${comfy.error}` : '.'}</> : 'Set the ComfyUI URL in Settings first.'} Start ComfyUI locally (its default address is <span className="mono">http://127.0.0.1:8188</span>), then refresh this page. Until then, Image Studio uses the built-in procedural engine.
                  </InfoNote>
                )}
              </div>

              {comfy?.reachable && (
                <>
                  <div className="row between wrap gap-8">
                    <div className="section-title"><Layers size={16} className="accent" />Checkpoints found in ComfyUI</div>
                    {comfy.checkpointSelected ? <Badge tone="green" dot>Active: {comfy.checkpointSelected}</Badge> : <Badge tone="amber">No active checkpoint selected in Settings</Badge>}
                  </div>
                  {comfy.checkpoints.length === 0 ? (
                    <EmptyState icon={<FolderPlus size={22} />} title="No checkpoints found" text="ComfyUI is running but reports no checkpoints in ComfyUI/models/checkpoints. Place a compatible .safetensors checkpoint there, then refresh." />
                  ) : (
                    <div className="mm-checkpoint-list">
                      {comfy.checkpoints.map((c) => (
                        <div key={c} className={cx('mm-checkpoint', comfy.checkpointSelected === c && 'active')}>
                          <span className="mm-swatch-dot" />
                          <span className="mono grow truncate" title={c}>{c}</span>
                          {comfy.checkpointSelected === c ? <Badge tone="green">Selected</Badge> : <span className="mono-small">Checkpoint</span>}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="muted fs-12 lh-16">Choose the active checkpoint in Settings. Image Studio uses it for ComfyUI text-to-image and image-to-image runs. Check the model’s license in the catalog before commercial use.</div>
                </>
              )}
              <InfoNote tone="neutral" icon={<Info size={14} />}>
                Checkpoints appear here only when read live from your running ComfyUI server. MODUS does not copy or manage ComfyUI model folders.
              </InfoNote>
            </>
          )}
        </>
      ) : null}

      {/* ---------- Register modal ---------- */}
      <Modal
        open={Boolean(regModel)}
        onClose={() => { if (!registering) setRegModel(null); }}
        title={regModel?.installed ? 'Update registered file' : 'Register a local model file'}
        subtitle={regModel ? `${regModel.name} · ${regModel.license}` : undefined}
        size="md"
        footer={
          <>
            <button className="btn" onClick={() => setRegModel(null)} disabled={registering}>Cancel</button>
            <button className="btn btn-primary" onClick={submitRegister} disabled={registering || !isOwner}>
              {registering ? <Spinner size={14} /> : <FolderPlus size={14} />}{regModel?.installed ? 'Save changes' : 'Register file'}
            </button>
          </>
        }
      >
        {regModel && (
          <>
            <div className="mm-chips">
              <span className="mm-chip">{regModel.family}</span>
              <span className="mm-chip">{regModel.params}</span>
              <span className="mm-chip">~{regModel.sizeGb} GB</span>
              <span className="mm-chip">≥ {regModel.vramGb} GB VRAM</span>
            </div>
            <div className="mm-reg-license"><Scale size={13} /><span><strong>{regModel.license}</strong> — {regModel.licenseNote}</span></div>
            <label className="field">
              <span className="label">FULL PATH TO MODEL FILE</span>
              <input
                className="input mono"
                value={regPath}
                onChange={(e) => setRegPath(e.target.value)}
                placeholder="C:\\ComfyUI\\models\\checkpoints\\sd_xl_base_1.0.safetensors"
                spellCheck={false}
                autoComplete="off"
              />
              <span className="field-hint">The file must already exist on this computer. MODUS checks it and records its size. Nothing is uploaded or downloaded. {regModel.installHint}</span>
            </label>
            <label className="field">
              <span className="label">NOTES (OPTIONAL)</span>
              <input className="input" value={regNotes} maxLength={300} onChange={(e) => setRegNotes(e.target.value)} placeholder="Example: quantized fp16 copy, downloaded 2026-12" />
            </label>
            {regError && <div className="inline-error"><XCircle size={14} /><span>{regError}</span></div>}
            <InfoNote tone="amber" icon={<AlertTriangle size={14} />}>
              Registering a model file enables it for local tools only. It does not confirm that your use complies with the license. Read the license terms before commercial release.
            </InfoNote>
          </>
        )}
      </Modal>
    </div>
  );
}
