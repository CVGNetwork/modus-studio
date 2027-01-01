import { useMemo, useRef, useState } from 'react';
import { Copy, Film, FolderOpen, Heart, Image as ImageIcon, Music, Play, Plus, RefreshCw, Search, Star, Trash2, Upload, Video, Zap, Link2, HardDriveDownload, ExternalLink } from 'lucide-react';
import { AssetPicker } from '../ui';
import { api, runJob, uploadAsset } from '../../lib/api';
import { addClipToTimeline, addMedia, projectDuration, replaceMedia, r3 } from '../../lib/videoPro/engine';
import type { MediaRef, VpProject } from '../../lib/videoPro/types';
import { useVp } from './ctx';

export function kindIcon(kind: string, size = 14) { if (kind === 'audio') return <Music size={size} />; if (kind === 'image') return <ImageIcon size={size} />; if (kind === 'gif') return <Zap size={size} />; return <Video size={size} />; }

export function MediaPanel({ mode = 'full' }: { mode?: 'full' | 'library' }) {
  const vp = useVp(); const { project, apply, playhead, libraryAssets, refreshLibrary, toast, select, setPreviewSource, refreshPlugins } = vp;
  const [tab, setTab] = useState<'project' | 'library'>(mode === 'library' ? 'library' : 'project');
  const [q, setQ] = useState(''); const [kind, setKind] = useState('all'); const [sort, setSort] = useState<'name' | 'kind' | 'duration' | 'added'>('added');
  const [favOnly, setFavOnly] = useState(false); const [dupOnly, setDupOnly] = useState(false); const [coll, setColl] = useState('all');
  const [selId, setSelId] = useState<string | null>(null); const [picker, setPicker] = useState(false); const [busy, setBusy] = useState(''); const [importing, setImporting] = useState(0);
  const [dragOver, setDragOver] = useState(false); const [tagInput, setTagInput] = useState(''); const fileRef = useRef<HTMLInputElement>(null);
  const duration = projectDuration(project);
  const onlineIds = useMemo(() => new Set(libraryAssets.map((a) => a.id)), [libraryAssets]);
  const dupKeys = useMemo(() => { const keys: Record<string, number> = {}; for (const m of project.media) { const k = m.name.toLowerCase().replace(/\.[^.]+$/, '').replace(/[\s_-]*copy$/i, ''); keys[k] = (keys[k] || 0) + 1; } return keys; }, [project.media]);

  const projectList = useMemo(() => {
    let list = project.media.map((m) => ({ ...m, missing: libraryAssets.length > 0 && !onlineIds.has(m.assetId) }));
    if (q.trim()) { const s = q.toLowerCase(); list = list.filter((m) => m.name.toLowerCase().includes(s) || m.tags.some((t) => t.toLowerCase().includes(s)) || m.kind.includes(s)); }
    if (kind !== 'all') list = list.filter((m) => m.kind === kind);
    if (favOnly) list = list.filter((m) => m.favorite);
    if (coll !== 'all') list = list.filter((m) => (m.collection || 'Uncategorized') === coll);
    if (dupOnly) list = list.filter((m) => (dupKeys[m.name.toLowerCase().replace(/\.[^.]+$/, '').replace(/[\s_-]*copy$/i, '')] || 0) > 1);
    const sorter: Record<string, (a: MediaRef, b: MediaRef) => number> = { name: (a, b) => a.name.localeCompare(b.name), kind: (a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name), duration: (a, b) => b.duration - a.duration, added: () => 0 };
    return list.sort(sorter[sort]);
  }, [project.media, q, kind, sort, favOnly, dupOnly, coll, dupKeys, onlineIds, libraryAssets.length]);

  const libraryList = useMemo(() => {
    let list = libraryAssets.filter((a) => ['video', 'audio', 'image', 'gif'].includes(a.kind));
    if (q.trim()) { const s = q.toLowerCase(); list = list.filter((a) => a.name.toLowerCase().includes(s) || (a.tags || []).some((t) => String(t).toLowerCase().includes(s))); }
    if (kind !== 'all') list = list.filter((a) => a.kind === kind);
    if (sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name)); else if (sort === 'kind') list = [...list].sort((a, b) => a.kind.localeCompare(b.kind));
    return list;
  }, [libraryAssets, q, kind, sort]);

  const collections = useMemo(() => [...new Set(project.media.map((m) => m.collection || 'Uncategorized'))], [project.media]);
  const selectedMedia = project.media.find((m) => m.assetId === selId) || null;

  const addRef = (m: MediaRef) => { if (project.media.some((x) => x.assetId === m.assetId)) { toast.info(`"${m.name}" is already in the project.`); return; } apply((p) => addMedia(p, m), 'Add media to project'); toast.success(`Added "${m.name}" to the project panel. Drag it to the timeline or click Add to Timeline.`); };
  const mediaFromLib = (a: any): MediaRef => { const meta = a.meta && typeof a.meta === 'object' ? a.meta : {}; const kind = a.kind === 'video' ? 'video' : a.kind === 'audio' ? 'audio' : a.kind === 'gif' ? 'gif' : 'image'; return { assetId: a.id, name: a.name, kind, duration: Number(meta.duration || 5), width: Number(meta.width || 0) || undefined, height: Number(meta.height || 0) || undefined, hasAudio: Boolean(meta.hasAudio ?? (kind === 'video' || kind === 'audio')), mime: a.mime, ext: a.ext, tags: Array.isArray(a.tags) ? a.tags : [], fileUrl: a.fileUrl || `/api/assets/${a.id}/file`, thumbUrl: a.thumbUrl || `/api/assets/${a.id}/thumb` }; };

  const importFiles = async (files: FileList | File[]) => {
    const arr = [...files]; if (!arr.length) return; setImporting(0);
    for (let i = 0; i < arr.length; i++) {
      const f = arr[i]; setBusy(`Importing ${i + 1}/${arr.length}: ${f.name}`); setImporting(Math.round((i / arr.length) * 100));
      try { const res = await uploadAsset(f, { name: f.name, source: 'video-studio-pro', tags: ['video-studio-pro'] }); const ref = mediaFromLib(res.asset); apply((p) => addMedia(p, ref), 'Import media'); } catch (e: any) { toast.error(`${f.name}: ${e?.message || 'Import failed'}`); }
    }
    setBusy(''); setImporting(0); await refreshLibrary(); await refreshPlugins(); toast.success(`Imported ${arr.length} file${arr.length === 1 ? '' : 's'} to MODUS and added them to the project.`);
  };

  const addToTimeline = (m: MediaRef) => {
    const r = addClipToTimeline(project, m, { start: r3(playhead) }); if (r.error) { toast.error(r.error); return; }
    apply(() => r.project, 'Add clip to timeline'); select(r.clip.id);
  };

  const relink = (oldId: string, a: any) => {
    const next = mediaFromLib(a);
    apply((p) => {
      const old = p.media.find((m) => m.assetId === oldId);
      const media = p.media.map((m) => m.assetId === oldId ? { ...next, tags: [...new Set([...(old?.tags || []), ...next.tags.filter((t) => !['video-studio-pro'].includes(t))])], favorite: old?.favorite, collection: old?.collection } : m);
      const clips = p.clips.map((c) => c.assetId === oldId ? { ...c, assetId: next.assetId, assetKind: next.kind, name: next.name, duration: c.kind === 'image' ? c.duration : Math.min(c.duration, Math.max(0.2, (next.duration - c.inPoint) / Math.max(0.25, c.speed))) } : c);
      return { ...p, media, clips };
    }, 'Relink media'); setPicker(false); setSelId(next.assetId); toast.success(`Relinked to "${next.name}".`);
  };

  const createProxy = async (m: MediaRef) => {
    if (m.kind !== 'video') { toast.info('Proxies are for video clips.'); return; }
    setBusy('Generating proxy…');
    try {
      const job = await runJob('convert', { assetId: m.assetId, target: 'mp4', params: { maxWidth: 854, crf: 30, quality: 'low' }, projectId: project.modusProjectId || undefined }, undefined, `Proxy: ${m.name}`);
      const done = await waitForJobDone(job.id);
      const asset = done?.output?.asset || done?.asset; if (!asset?.id) throw new Error('The proxy job returned no asset.');
      apply((p) => replaceMedia(p, m.assetId, { proxyAssetId: asset.id, proxyFileUrl: asset.fileUrl || `/api/assets/${asset.id}/file` }), 'Create proxy'); await refreshLibrary(); toast.success(`Proxy ready for "${m.name}". Preview uses the proxy; export always uses the original.`);
    } catch (e: any) { toast.error(e?.message || 'Proxy generation failed.'); }
    setBusy('');
  };
  const waitForJobDone = async (id: string) => { for (let i = 0; i < 600; i++) { const d = await api(`/api/jobs/${id}`); const j = d.job; if (j.status === 'done') return j; if (j.status === 'error' || j.status === 'cancelled') throw new Error(j.error || 'Proxy job failed.'); await new Promise((r) => setTimeout(r, 900)); } throw new Error('Proxy job timed out.'); };

  const selectedInProject = (a: any) => project.media.some((m) => m.assetId === a.id);
  const renderItem = (m: MediaRef, isProject: boolean, assetId?: string) => {
    const missing = isProject && libraryAssets.length > 0 && !onlineIds.has(m.assetId);
    return (
      <div key={assetId || m.assetId} className={`vpm-item ${selId === (assetId || m.assetId) ? 'is-sel' : ''} ${missing ? 'is-missing' : ''} ${dupOnly ? 'is-dup' : ''}`} draggable={!missing} data-media-id={assetId || m.assetId}
        onDragStart={(e) => { e.dataTransfer.setData('application/x-vp-media', assetId || m.assetId); e.dataTransfer.setData('text/plain', assetId || m.assetId); e.dataTransfer.effectAllowed = 'copy'; }}
        onClick={() => setSelId(assetId || m.assetId)} onDoubleClick={() => isProject ? addToTimeline(m) : undefined}>
        <div className="vpm-thumb">{m.thumbUrl && m.kind !== 'audio' ? <img src={m.thumbUrl} alt="" loading="lazy" /> : <span className={`vpm-ico ${m.kind}`}>{kindIcon(m.kind, 22)}</span>}<span className="vpm-kind">{m.kind}</span>{m.kind !== 'image' && <span className="vpm-dur">{m.duration.toFixed(1)}s</span>}{missing && <span className="vpm-miss">OFFLINE</span>}{m.proxyAssetId && <span className="vpm-proxy" title="Proxy available for preview">PROXY</span>}</div>
        <div className="vpm-name" title={m.name}>{m.name}</div>
        <div className="vpm-sub">{isProject ? `${m.tags.slice(0, 2).join(', ') || 'No tags'}` : (m.ext || '').toUpperCase()}</div>
        <div className="vpm-actions" onClick={(e) => e.stopPropagation()}>
          {isProject ? (<>
            <button type="button" title="Add to timeline at playhead" onClick={() => addToTimeline(m)} disabled={missing}><Plus size={12} /></button>
            <button type="button" title="Open in Source Monitor" onClick={() => { const url = m.fileUrl || `/api/assets/${m.assetId}/file`; setPreviewSource({ assetId: m.assetId, name: m.name, url, duration: m.duration }); }}><Play size={12} /></button>
            <button type="button" title={m.favorite ? 'Remove favorite' : 'Mark as favorite'} className={m.favorite ? 'is-fav' : ''} onClick={() => apply((p) => replaceMedia(p, m.assetId, { favorite: !m.favorite }), 'Favorite media')}><Heart size={12} fill={m.favorite ? 'currentColor' : 'none'} /></button>
            <button type="button" title="Relink or replace media" onClick={() => { setSelId(m.assetId); setPicker(true); }}><Link2 size={12} /></button>
            <button type="button" title="Remove from project panel (asset stays in MODUS library)" onClick={() => { apply((p) => ({ ...p, clips: p.clips.filter((c) => c.assetId !== m.assetId), media: p.media.filter((x) => x.assetId !== m.assetId) }), 'Remove media from project'); toast.info('Removed from the project. Used clips were also removed.'); }}><Trash2 size={12} /></button>
          </>) : (<>
            <button type="button" title={selectedInProject(m) ? 'Already in project' : 'Add to project panel'} disabled={selectedInProject(m)} onClick={() => addRef(m)}><Plus size={12} /></button>
            <button type="button" title="Open in Source Monitor" onClick={() => setPreviewSource({ assetId: m.assetId, name: m.name, url: m.fileUrl || `/api/assets/${m.assetId}/file`, duration: m.duration })}><Play size={12} /></button>
          </>)}
        </div>
      </div>
    );
  };

  return (
    <div className="vpm-root" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragOver(true); } }} onDragLeave={() => setDragOver(false)}
      onDrop={(e) => { if (e.dataTransfer.files?.length) { e.preventDefault(); setDragOver(false); importFiles(e.dataTransfer.files); } }}>
      <div className="vpm-tabs">
        {mode === 'full' && <button type="button" title="Project media" className={tab === 'project' ? 'on' : ''} onClick={() => setTab('project')}>Project <span>{project.media.length}</span></button>}
        <button type="button" title="MODUS Asset Library" className={tab === 'library' ? 'on' : ''} onClick={() => setTab('library')}>Library <span>{libraryAssets.length}</span></button>
        <span className="vpm-grow" />
        <button type="button" className="vpm-tool" title="Refresh MODUS library and missing-media status" onClick={() => refreshLibrary().catch(() => {})}><RefreshCw size={13} /></button>
        <a className="vpm-tool" href="/assets" title="Open the MODUS Asset Library page"><ExternalLink size={13} /></a>
      </div>
      <div className="vpm-searchbar">
        <label className="vpm-search"><Search size={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, tags, kind…" aria-label="Search media" /></label>
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Filter media kind"><option value="all">All types</option><option value="video">Video</option><option value="audio">Audio</option><option value="image">Images / transparent PNG / SVG</option><option value="gif">GIF</option></select>
        <select value={sort} onChange={(e) => setSort(e.target.value as any)} aria-label="Sort media"><option value="added">Project order</option><option value="name">Name A–Z</option><option value="kind">Kind</option><option value="duration">Duration</option></select>
      </div>
      {tab === 'project' && mode === 'full' && (
        <div className="vpm-filters">
          <button type="button" className={`vpm-chip ${favOnly ? 'on' : ''}`} onClick={() => setFavOnly(!favOnly)}><Star size={11} /> Favorites</button>
          <button type="button" className={`vpm-chip ${dupOnly ? 'on' : ''}`} onClick={() => setDupOnly(!dupOnly)}><Copy size={11} /> Duplicates</button>
          <select value={coll} onChange={(e) => setColl(e.target.value)} aria-label="Collection filter"><option value="all">All collections</option>{collections.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          <span className="vpm-grow" />
          <button type="button" className="vpm-btn" onClick={() => setPicker(true)}><FolderOpen size={12} /> From Library</button>
          <button type="button" className="vpm-btn primary" onClick={() => fileRef.current?.click()}><Upload size={12} /> Import</button>
          <input ref={fileRef} type="file" multiple accept="video/*,audio/*,image/*,.gif,.svg,.png" hidden onChange={(e) => { if (e.target.files?.length) { importFiles(e.target.files); e.target.value = ''; } }} />
        </div>
      )}
      {tab === 'library' && (
        <div className="vpm-filters">
          <span className="vpm-note">Shared MODUS assets. Press + to add one to this project, or drag it to the timeline.</span>
          <button type="button" className="vpm-btn" onClick={() => refreshLibrary().catch(() => {})}><RefreshCw size={12} /> Refresh</button>
        </div>
      )}
      {busy && <div className="vpm-busy"><span>{busy}</span>{importing > 0 && <i style={{ width: `${importing}%` }} />}</div>}
      <div className={`vpm-grid ${dragOver ? 'is-dragover' : ''}`}>
        {tab === 'project'
          ? projectList.length ? projectList.map((m) => renderItem(m, true)) : <div className="vpm-empty">No media in this project. Import files (or drop them here) or add assets from the MODUS Asset Library.<div className="vpm-empty-actions"><button type="button" className="vpm-btn primary" onClick={() => fileRef.current?.click()}>Import files</button><button type="button" className="vpm-btn" onClick={() => setPicker(true)}>Open Asset Library</button></div></div>
          : libraryList.length ? libraryList.map((a) => renderItem(mediaFromLib(a), false, a.id)) : <div className="vpm-empty">No matching assets in the MODUS library.</div>}
      </div>
      {dragOver && <div className="vpm-drop">Drop files to import them into MODUS and this project</div>}
      {selectedMedia && tab === 'project' && (
        <div className="vpm-detail">
          <div className="vpm-detail-title">{kindIcon(selectedMedia.kind, 13)} <strong>{selectedMedia.name}</strong><span>{selectedMedia.kind} · {selectedMedia.duration.toFixed(2)}s{selectedMedia.width ? ` · ${selectedMedia.width}×${selectedMedia.height}` : ''}</span></div>
          <div className="vpm-detail-row">
            <select value={selectedMedia.collection || 'Uncategorized'} aria-label="Collection" onChange={(e) => apply((p) => replaceMedia(p, selectedMedia.assetId, { collection: e.target.value === 'Uncategorized' ? undefined : e.target.value }), 'Set collection')}><option>Uncategorized</option>{collections.filter((c) => c !== 'Uncategorized').map((c) => <option key={c}>{c}</option>)}<option value="+new">＋ New collection…</option></select>
            <input value={tagInput} onChange={(e) => { if (e.target.value === '+new') return; setTagInput(e.target.value); }} placeholder="Add tag…" aria-label="Add tag" onKeyDown={(e) => { if (e.key === 'Enter' && tagInput.trim()) { const t = tagInput.trim().toLowerCase(); apply((p) => replaceMedia(p, selectedMedia.assetId, { tags: [...new Set([...selectedMedia.tags, t])] }), 'Add media tag'); setTagInput(''); } }} />
            {selectedMedia.kind === 'video' && (selectedMedia.proxyAssetId
              ? <button type="button" className="vpm-btn" onClick={() => apply((p) => replaceMedia(p, selectedMedia.assetId, { proxyAssetId: undefined, proxyFileUrl: undefined }), 'Remove proxy')}>Remove proxy</button>
              : <button type="button" className="vpm-btn" onClick={() => createProxy(selectedMedia)} disabled={!!busy}><HardDriveDownload size={12} /> Create proxy (854p)</button>)}
            <button type="button" className="vpm-btn" onClick={() => { setPicker(true); }}><Link2 size={12} /> Relink / replace</button>
          </div>
          <div className="vpm-tags">{selectedMedia.tags.length ? selectedMedia.tags.map((t) => <button type="button" key={t} className="vpm-tag" title="Remove tag" onClick={() => apply((p) => replaceMedia(p, selectedMedia.assetId, { tags: selectedMedia.tags.filter((x) => x !== t) }), 'Remove media tag')}>{t} ×</button>) : <span className="vpm-note">No tags yet.</span>}</div>
        </div>
      )}
      <AssetPicker open={picker} onClose={() => setPicker(false)} title={selId ? 'Relink or replace media' : 'Add media from MODUS Asset Library'} multiple={!selId} allowUpload kinds={['video', 'audio', 'image', 'gif']} projectId={null} onPick={(assets) => {
        setPicker(false); if (selId && assets[0]) { relink(selId, assets[0]); return; }
        let added = 0; for (const a of assets) { if (!project.media.some((m) => m.assetId === a.id)) { addRef(mediaFromLib(a)); added++; } } if (!added && assets.length) toast.info('Those assets are already in the project.'); refreshLibrary().catch(() => {});
      }} />
    </div>
  );
}

export function relinkAllInProject(project: VpProject, libraryAssets: any[]): VpProject {
  const map = new Map(libraryAssets.map((a) => [a.id, a]));
  return { ...project, media: project.media.map((m) => { const a = map.get(m.assetId); return a ? { ...m, fileUrl: a.fileUrl, thumbUrl: a.thumbUrl, name: a.name, tags: Array.isArray(a.tags) ? a.tags : m.tags } : m; }) };
}
