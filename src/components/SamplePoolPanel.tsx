import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Database, Upload, Play, Square, Trash2, RefreshCw, X, Pencil, Check, Search, Info, Library, Music, AudioLines,
} from 'lucide-react';
import { AssetPicker, Badge, InfoNote, Spinner, cx } from './ui';
import { useToast } from '../lib/store';
import { formatBytes, fmtTime, uploadAsset } from '../lib/api';
import type { Asset } from '../lib/types';
import type { MusicLevel } from '../lib/musicLevels';
import * as M from '../lib/music';
import {
  POOL_CATEGORIES, poolCategoryOf, poolTags, addAssetToPool, removeAssetFromPool,
  setAssetPoolCategory, renamePoolAsset, looksLikeAudioFile, normalizePoolCategory, isPoolAsset,
  type PoolCategory,
} from '../lib/samplePool';

export default function SamplePoolPanel({
  level, canWrite, pool, loading, onChanged, onUseAsSample,
}: {
  level: MusicLevel;
  canWrite: boolean;
  pool: Asset[];
  loading: boolean;
  onChanged: () => Promise<void> | void;
  onUseAsSample?: (asset: Asset) => void;
}) {
  const toast = useToast();
  const canManage = level !== 'easy';
  const [defaultCategory, setDefaultCategory] = useState<PoolCategory>('Kick');
  const [query, setQuery] = useState('');
  const [filterCat, setFilterCat] = useState<'All' | PoolCategory>('All');
  const [uploading, setUploading] = useState<{ index: number; total: number; name: string; pct: number } | null>(null);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [auditionId, setAuditionId] = useState('');
  const [editId, setEditId] = useState('');
  const [editName, setEditName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<{ ctx: AudioContext; src: AudioBufferSourceNode } | null>(null);
  const bufCacheRef = useRef<Map<string, AudioBuffer>>(new Map());

  const stopAudition = useCallback(() => {
    const a = audioRef.current;
    if (a) {
      try { a.src.onended = null; a.src.stop(); } catch { /* already stopped */ }
      try { a.ctx.close().catch(() => { /* closed */ }); } catch { /* ignore */ }
      audioRef.current = null;
    }
    setAuditionId('');
  }, []);

  useEffect(() => () => {
    const a = audioRef.current;
    if (a) {
      try { a.src.onended = null; a.src.stop(); } catch { /* already stopped */ }
      try { a.ctx.close().catch(() => { /* closed */ }); } catch { /* ignore */ }
      audioRef.current = null;
    }
  }, []);

  // Drop cached buffers for assets that are no longer in the pool.
  useEffect(() => {
    const ids = new Set(pool.map((a) => a.id));
    for (const id of Array.from(bufCacheRef.current.keys())) if (!ids.has(id)) bufCacheRef.current.delete(id);
  }, [pool]);

  const counts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const a of pool) {
      if (!isPoolAsset(a)) continue;
      const c = poolCategoryOf(a);
      out[c] = (out[c] || 0) + 1;
    }
    return out;
  }, [pool]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pool
      .filter((a) => isPoolAsset(a))
      .filter((a) => filterCat === 'All' || poolCategoryOf(a) === filterCat)
      .filter((a) => !q || a.name.toLowerCase().includes(q) || poolCategoryOf(a).toLowerCase().includes(q))
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  }, [pool, query, filterCat]);

  const uploadFiles = async (files: FileList | null) => {
    if (!files || !files.length) return;
    if (!canWrite) { toast.error('Your role cannot add assets to the library.'); return; }
    setError('');
    const list = Array.from(files);
    let done = 0;
    const failures: string[] = [];
    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      if (!looksLikeAudioFile(file)) { failures.push(`${file.name}: not an audio file`); continue; }
      setUploading({ index: i + 1, total: list.length, name: file.name, pct: 0 });
      try {
        await uploadAsset(file, {
          kind: 'audio', source: 'sample-pool', tags: poolTags(defaultCategory),
          meta: { poolCategory: defaultCategory, uploadedTo: 'sample-pool' },
          onProgress: (pct) => setUploading((u) => (u ? { ...u, pct } : u)),
        });
        done += 1;
      } catch (e: any) {
        failures.push(`${file.name}: ${e?.message || 'upload failed'}`);
      }
    }
    setUploading(null);
    if (fileRef.current) fileRef.current.value = '';
    if (done) {
      toast.success(`Uploaded ${done} sample${done === 1 ? '' : 's'} to the Sample Pool (${defaultCategory}).`);
      await onChanged();
    }
    if (failures.length) {
      setError(`${failures.length} file${failures.length === 1 ? '' : 's'} could not be added: ${failures.join(' · ')}`);
      toast.error(`${failures.length} sample upload${failures.length === 1 ? '' : 's'} failed.`);
    }
  };

  const addFromLibrary = async (assets: Asset[]) => {
    if (!assets.length) return;
    setError('');
    let done = 0; const failures: string[] = [];
    for (const asset of assets) {
      setBusyId(asset.id);
      try { await addAssetToPool(asset, defaultCategory); done += 1; }
      catch (e: any) { failures.push(`${asset.name}: ${e?.message || 'failed'}`); }
    }
    setBusyId('');
    if (done) {
      toast.success(`Added ${done} library sample${done === 1 ? '' : 's'} to the Sample Pool (${defaultCategory}).`);
      await onChanged();
    }
    if (failures.length) { setError(failures.join(' · ')); toast.error('Some samples could not be added to the pool.'); }
  };

  const changeCategory = async (asset: Asset, category: PoolCategory) => {
    if (poolCategoryOf(asset) === category) return;
    setBusyId(asset.id); setError('');
    try { await setAssetPoolCategory(asset, category); await onChanged(); toast.success(`Moved "${asset.name}" to ${category}.`); }
    catch (e: any) { setError(e?.message || 'Could not change the category.'); toast.error(e?.message || 'Could not change the category.'); }
    finally { setBusyId(''); }
  };

  const startRename = (asset: Asset) => { setEditId(asset.id); setEditName(asset.name); };
  const saveRename = async (asset: Asset) => {
    const name = editName.trim();
    if (!name) { toast.error('Enter a sample name.'); return; }
    setBusyId(asset.id); setError('');
    try { await renamePoolAsset(asset, name); setEditId(''); await onChanged(); toast.success('Sample renamed.'); }
    catch (e: any) { setError(e?.message || 'Could not rename the sample.'); toast.error(e?.message || 'Could not rename the sample.'); }
    finally { setBusyId(''); }
  };

  const removeFromPool = async (asset: Asset) => {
    if (auditionId === asset.id) stopAudition();
    setBusyId(asset.id); setError('');
    try {
      await removeAssetFromPool(asset);
      await onChanged();
      toast.success(`Removed "${asset.name}" from the Sample Pool. The library asset is kept.`);
    } catch (e: any) {
      setError(e?.message || 'Could not remove the sample from the pool.'); toast.error(e?.message || 'Could not remove the sample from the pool.');
    } finally { setBusyId(''); }
  };

  const audition = async (asset: Asset) => {
    if (auditionId === asset.id) { stopAudition(); return; }
    stopAudition();
    try {
      const Ctor: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctor) throw new Error('This browser does not support Web Audio.');
      let buf = bufCacheRef.current.get(asset.id);
      if (!buf) {
        buf = await M.decodeAudioFromUrl(asset.fileUrl);
        bufCacheRef.current.set(asset.id, buf);
      }
      const ctx = new Ctor();
      await ctx.resume();
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = 0.9;
      src.connect(g).connect(ctx.destination);
      audioRef.current = { ctx, src };
      setAuditionId(asset.id);
      src.onended = () => {
        if (audioRef.current?.src === src) {
          try { ctx.close().catch(() => { /* closed */ }); } catch { /* ignore */ }
          audioRef.current = null;
          setAuditionId('');
        }
      };
      src.start();
    } catch (e: any) {
      stopAudition();
      toast.error(e?.message || 'Could not play this sample in the browser.');
    }
  };

  const catsWithItems = POOL_CATEGORIES.filter((c) => (counts[c] || 0) > 0);

  return (
    <div className="sp-wrap">
      <section className="studio-panel sp-head">
        <div className="studio-panel-title">
          <span className="row gap-6"><Database size={15} className="accent" />Sample Pool</span>
          <span className="row gap-6 wrap">
            <Badge tone={pool.length ? 'green' : 'neutral'}>{pool.length} SAMPLE{pool.length === 1 ? '' : 'S'}</Badge>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => onChanged()} disabled={loading}>
              {loading ? <Spinner size={13} /> : <RefreshCw size={13} />}Refresh
            </button>
          </span>
        </div>
        <p className="field-hint">
          A dedicated pool of audio samples for Music Studio. Upload drum hits, 808s, loops, vocals or FX, then use them in the Beat Factory sample kit, the Patterns sampler and Synth Lab. Pool membership and categories are stored as tags on library audio assets, so the pool stays in your library and backups.
        </p>

        {!canWrite && <InfoNote tone="neutral" icon={<Info size={15} />}>Viewer accounts can browse, audition and use pool samples. Uploading, adding or editing samples needs an Editor, Admin or Owner account.</InfoNote>}

        <div className="sp-toolbar">
          <label className="field sp-cat-field">
            <span className="label">{canManage ? 'Upload / add category' : 'Upload category'}</span>
            <select className="select input-sm" value={defaultCategory} onChange={(e) => setDefaultCategory(normalizePoolCategory(e.target.value))} aria-label="Pool category for new uploads">
              {POOL_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <input
            ref={fileRef} type="file" hidden multiple
            accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a,.aac,.opus,.aiff,.aif"
            onChange={(e) => { uploadFiles(e.target.files); }}
          />
          <button type="button" className="btn btn-primary" onClick={() => fileRef.current?.click()} disabled={!canWrite || Boolean(uploading)} title={!canWrite ? 'Viewer accounts cannot upload samples.' : 'Upload one or more audio files straight into the Sample Pool'}>
            {uploading ? <Spinner size={14} /> : <Upload size={14} />}{uploading ? 'Uploading…' : 'Upload sample files'}
          </button>
          {canManage && (
            <button type="button" className="btn" onClick={() => setPickerOpen(true)} disabled={!canWrite || Boolean(uploading)} title="Add existing audio assets from the Asset Library to the pool">
              <Library size={14} />Add from library
            </button>
          )}
        </div>

        {uploading && (
          <div className="sp-upload-state">
            <div className="row gap-8 between wrap">
              <span className="mono-small">Uploading {uploading.index}/{uploading.total} · {uploading.name}</span>
              <span className="mono-small accent">{uploading.pct}%</span>
            </div>
            <div className="sp-progress"><span style={{ width: `${uploading.pct}%` }} /></div>
          </div>
        )}
        {error && <div className="inline-error"><Info size={14} /><span>{error}</span></div>}

        <div className="sp-filters">
          <div className="sp-search">
            <Search size={14} />
            <input className="input input-sm" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search pool samples…" aria-label="Search sample pool" />
          </div>
          <div className="sp-cat-chips">
            <button type="button" className={cx('chip', filterCat === 'All' && 'active')} onClick={() => setFilterCat('All')}>All <span className="sp-chip-n">{pool.length}</span></button>
            {catsWithItems.map((c) => (
              <button key={c} type="button" className={cx('chip', filterCat === c && 'active')} onClick={() => setFilterCat(c)}>{c} <span className="sp-chip-n">{counts[c]}</span></button>
            ))}
          </div>
        </div>
      </section>

      <section className="studio-panel">
        <div className="studio-panel-title">
          <span className="row gap-6"><Music size={15} className="accent" />{filterCat === 'All' ? 'All samples' : `${filterCat} samples`}</span>
          <Badge>{filtered.length} shown</Badge>
        </div>
        {loading && pool.length === 0 ? (
          <div className="row gap-8"><Spinner size={15} /><span className="muted">Loading the Sample Pool…</span></div>
        ) : pool.length === 0 ? (
          <div className="sp-empty">
            <Database size={22} className="accent" />
            <h3>The Sample Pool is empty</h3>
            <p className="field-hint">Press <strong>Upload sample files</strong> to add drum hits, 808s, loops, vocals or FX. You can also add audio from your Asset Library{canManage ? ' with Add from library' : ''}. Uploaded files are saved to the library with the sample-pool tag.</p>
          </div>
        ) : filtered.length === 0 ? (
          <p className="field-hint">No pool samples match this search or category. Clear the search or choose All.</p>
        ) : (
          <div className="sp-list">
            {filtered.map((a) => {
              const cat = poolCategoryOf(a);
              const busy = busyId === a.id;
              const editing = editId === a.id;
              const dur = Number(a.meta?.duration || 0);
              return (
                <div key={a.id} className={cx('sp-row', auditionId === a.id && 'is-playing')}>
                  <div className="sp-row-icon"><Music size={16} /></div>
                  <div className="sp-row-main">
                    {editing ? (
                      <div className="row gap-6 wrap">
                        <input className="input input-sm grow" value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={200} aria-label="Sample name" onKeyDown={(e) => { if (e.key === 'Enter') saveRename(a); if (e.key === 'Escape') setEditId(''); }} />
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => saveRename(a)} disabled={busy}><Check size={13} />Save</button>
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditId('')}><X size={13} /></button>
                      </div>
                    ) : (
                      <div className="sp-row-name truncate" title={a.name}>{a.name}</div>
                    )}
                    <div className="sp-row-meta mono-small">
                      <Badge tone="purple">{cat}</Badge>
                      <span>{dur > 0 ? `${fmtTime(dur)} · ` : ''}{formatBytes(a.size)} · {(a.ext || 'audio').toUpperCase()}</span>
                    </div>
                  </div>
                  <div className="sp-row-actions">
                    <button type="button" className={cx('btn btn-sm', auditionId === a.id ? 'btn-danger' : 'btn-soft')} onClick={() => audition(a)} title={auditionId === a.id ? 'Stop preview' : 'Play this sample once'}>
                      {auditionId === a.id ? <Square size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}{auditionId === a.id ? 'Stop' : 'Play'}
                    </button>
                    {onUseAsSample && canManage && (
                      <button type="button" className="btn btn-sm" onClick={() => onUseAsSample(a)} disabled={busy} title="Load this sample into the Patterns sampler"><AudioLines size={13} />Sampler</button>
                    )}
                    {canManage && (
                      <select className="select input-sm sp-row-cat" value={cat} onChange={(e) => changeCategory(a, normalizePoolCategory(e.target.value))} disabled={busy || !canWrite} aria-label={`Category for ${a.name}`} title="Change pool category">
                        {POOL_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    )}
                    {canManage && (
                      <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => startRename(a)} disabled={busy || !canWrite} title="Rename sample" aria-label={`Rename ${a.name}`}><Pencil size={13} /></button>
                    )}
                    <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => removeFromPool(a)} disabled={busy || !canWrite} title="Remove from the Sample Pool (keeps the library asset)" aria-label={`Remove ${a.name} from the pool`}>
                      {busy ? <Spinner size={13} /> : <Trash2 size={13} />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {!canManage && (
          <p className="field-hint sp-level-hint">Easy level: upload, browse, audition and remove pool samples. Switch to Advanced or Expert to also add from the library, rename samples and change categories.</p>
        )}
      </section>

      <AssetPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(assets) => { setPickerOpen(false); if (assets.length) addFromLibrary(assets); }}
        kinds={['audio']}
        multiple
        title="Add library audio assets to the Sample Pool"
        projectId={null}
      />
    </div>
  );
}
