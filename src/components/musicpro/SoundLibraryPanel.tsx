// MODUS Music Studio Pro — Sound Library.
// Uses only real assets from the MODUS asset library. Nothing here is a bundled fake sample.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MusicProApi } from './shared';
import { uploadAsset, formatBytes } from '../../lib/api';
import '../../styles/musicpro-library.css';

type LibAsset = {
  id: string;
  name?: string;
  kind?: string;
  mime?: string;
  ext?: string;
  size?: number;
  tags?: string[];
  source?: string;
  created_at?: string;
  createdAt?: string;
  meta?: Record<string, any>;
  fileUrl?: string;
};

const AUDIO_EXT = new Set(['wav', 'mp3', 'ogg', 'oga', 'flac', 'm4a', 'aac', 'aif', 'aiff', 'opus', 'wma', 'weba']);
const SOURCE_LABELS: Record<string, string> = {
  'music-studio': 'Music Studio',
  'music-studio-pro': 'Music Studio Pro',
  'recording': 'Recording',
  'ai-music': 'AI Music',
  'upload': 'Upload',
  'uploaded': 'Upload',
};

function extOf(a: LibAsset): string {
  const e = String(a.ext || '').toLowerCase().replace(/^\./, '');
  if (e) return e;
  const m = String(a.name || '').match(/\.([a-z0-9]{2,5})$/i);
  return m ? m[1].toLowerCase() : '';
}

function isAudioAsset(a: LibAsset): boolean {
  if (!a || !a.id) return false;
  if (String(a.kind || '').toLowerCase() === 'audio') return true;
  if (String(a.mime || '').toLowerCase().startsWith('audio/')) return true;
  return AUDIO_EXT.has(extOf(a));
}

function fileUrlOf(a: LibAsset): string {
  return a.fileUrl || `/api/assets/${encodeURIComponent(a.id)}/file`;
}

function assetDate(a: LibAsset): number {
  const raw = a.created_at || a.createdAt;
  const t = raw ? new Date(raw).getTime() : 0;
  return Number.isFinite(t) ? t : 0;
}

function dateLabel(ts: number): string {
  if (!ts) return 'Date unknown';
  try {
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return 'Date unknown';
  }
}

function sourceKey(a: LibAsset): string {
  const s = String(a.source || '').toLowerCase();
  if (s) return s;
  return 'upload';
}

function sourceLabel(a: LibAsset): string {
  const s = sourceKey(a);
  return SOURCE_LABELS[s] || s.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function audioLikeFile(file: File): boolean {
  if (String(file.type || '').toLowerCase().startsWith('audio/')) return true;
  const m = file.name.toLowerCase().match(/\.([a-z0-9]{2,5})$/);
  return Boolean(m && AUDIO_EXT.has(m[1]));
}

function displayName(a: LibAsset): string {
  return a.name || `Asset ${a.id.slice(0, 8)}`;
}

type PreviewState = { id: string; name: string; durationSec: number | null };
type UploadRow = { id: string; name: string; percent: number; status: 'uploading' | 'done' | 'error'; error?: string };

export default function SoundLibraryPanel({ api }: { api: MusicProApi }) {
  const assets: LibAsset[] = Array.isArray(api.libraryAssets) ? api.libraryAssets : [];
  const [tab, setTab] = useState<'audio' | 'all'>('audio');
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [sort, setSort] = useState<'newest' | 'name'>('newest');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [previewBusy, setPreviewBusy] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<{ id: string; message: string } | null>(null);
  const [durationCache, setDurationCache] = useState<Record<string, number>>({});
  const [addingId, setAddingId] = useState<string | null>(null);
  const [uploads, setUploads] = useState<UploadRow[]>([]);
  const [uploadNote, setUploadNote] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Stop engine preview when this panel closes.
  useEffect(() => () => { try { api.engine.stopPreview(); } catch { /* ignore */ } }, [api.engine]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setRefreshError(null);
    try {
      await api.reloadLibrary();
    } catch (e: any) {
      setRefreshError(e?.message || 'Could not refresh the library.');
    } finally {
      setRefreshing(false);
    }
  }, [api]);

  const audioAssets = useMemo(() => assets.filter(isAudioAsset), [assets]);
  const visibleBase = tab === 'audio' ? audioAssets : assets;

  const sourceOptions = useMemo(() => {
    const keys = new Set<string>();
    for (const a of visibleBase) keys.add(sourceKey(a));
    return [...keys].sort();
  }, [visibleBase]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = visibleBase.filter((a) => {
      if (sourceFilter !== 'all' && sourceKey(a) !== sourceFilter) return false;
      if (!q) return true;
      const hay = [displayName(a), a.kind, a.mime, a.source, ...(Array.isArray(a.tags) ? a.tags : [])].join(' ').toLowerCase();
      return hay.includes(q);
    });
    list = [...list].sort((a, b) => {
      if (sort === 'name') return displayName(a).localeCompare(displayName(b), undefined, { sensitivity: 'base' });
      return assetDate(b) - assetDate(a);
    });
    return list;
  }, [visibleBase, query, sourceFilter, sort]);

  const cachedDuration = (a: LibAsset): number | null => {
    const d = durationCache[a.id];
    if (Number.isFinite(d) && d > 0) return d;
    const metaDur = Number(a.meta?.duration);
    if (Number.isFinite(metaDur) && metaDur > 0) return metaDur;
    return null;
  };

  const handlePreview = async (a: LibAsset) => {
    if (preview?.id === a.id) {
      api.engine.stopPreview();
      setPreview(null);
      return;
    }
    setPreviewError(null);
    setPreviewBusy(a.id);
    api.engine.stopPreview();
    setPreview(null);
    try {
      const buffer = await api.engine.loadAssetBuffer(a.id);
      if (!mountedRef.current) return;
      if (!buffer) {
        const message = 'This browser could not decode the file. It may use an unsupported codec or the file may be missing.';
        setPreviewError({ id: a.id, message });
        api.toast(`${displayName(a)}: ${message}`, 'error');
        return;
      }
      setDurationCache((prev) => ({ ...prev, [a.id]: buffer.duration }));
      api.engine.previewBuffer(buffer);
      setPreview({ id: a.id, name: displayName(a), durationSec: buffer.duration });
    } catch (e: any) {
      if (!mountedRef.current) return;
      const message = e?.message || 'Preview failed.';
      setPreviewError({ id: a.id, message });
      api.toast(`${displayName(a)}: ${message}`, 'error');
    } finally {
      if (mountedRef.current) setPreviewBusy(null);
    }
  };

  const stopPreview = () => {
    api.engine.stopPreview();
    setPreview(null);
  };

  const addToDaw = async (a: LibAsset, atPlayhead: boolean) => {
    if (!isAudioAsset(a)) {
      api.toast('Only audio assets can be added to the DAW timeline.', 'error');
      return;
    }
    setAddingId(a.id);
    setPreviewError(null);
    try {
      let durationSec: number | null = cachedDuration(a);
      if (durationSec === null) {
        const buffer = await api.engine.loadAssetBuffer(a.id);
        if (buffer) {
          durationSec = buffer.duration;
          setDurationCache((prev) => ({ ...prev, [a.id]: buffer.duration }));
        }
      }
      if (durationSec === null || !(durationSec > 0)) {
        const message = 'Could not read the audio duration. The file may be missing or use an unsupported codec, so it was not added.';
        setPreviewError({ id: a.id, message });
        api.toast(message, 'error');
        return;
      }
      const bpm = Math.max(30, Number(api.project.bpm) || 100);
      const secondsPerBeat = 60 / bpm;
      const lengthBeats = Math.max(0.25, Math.round((durationSec / secondsPerBeat) * 4) / 4);
      const rawStart = atPlayhead && api.playheadBeat >= 0 ? api.playheadBeat : 0;
      const snap = Number(api.project.snap) || 0;
      const startBeat = snap > 0 ? Math.max(0, Math.round(rawStart / snap) * snap) : Math.max(0, rawStart);
      const track = api.addTrack({
        name: displayName(a),
        kind: 'audio',
        instrument: null,
        color: '#35c9d6',
        volumeDb: -6,
      });
      api.addClip({
        trackId: track.id,
        kind: 'audio',
        name: displayName(a),
        startBeat,
        lengthBeats,
        assetId: a.id,
        fileName: a.name || undefined,
        audioOffsetSec: 0,
        audioGainDb: 0,
        loop: false,
        warp: false,
        fadeInBeats: 0,
        fadeOutBeats: 0,
      });
      api.toast(`Added "${displayName(a)}" on audio track "${track.name}" at beat ${startBeat} (${lengthBeats} beats).`, 'success');
    } catch (e: any) {
      const message = e?.message || 'Could not add the asset to the DAW.';
      setPreviewError({ id: a.id, message });
      api.toast(message, 'error');
    } finally {
      if (mountedRef.current) setAddingId(null);
    }
  };

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || !fileList.length) return;
    const files = [...fileList];
    setUploadNote(null);
    const rows: UploadRow[] = files.map((f) => ({
      id: `${f.name}_${f.size}_${Math.random().toString(36).slice(2, 8)}`,
      name: f.name,
      percent: 0,
      status: 'uploading',
    }));
    setUploads((prev) => [...rows, ...prev].slice(0, 12));

    let uploaded = 0;
    let skipped = 0;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const rowId = rows[i].id;
      if (!audioLikeFile(file)) {
        skipped++;
        setUploads((prev) => prev.map((r) => (r.id === rowId ? { ...r, status: 'error', error: 'Not an audio file. Skipped.' } : r)));
        continue;
      }
      try {
        await uploadAsset(file, {
          name: file.name,
          source: 'music-studio-pro',
          tags: ['music-studio-pro', 'library'],
          onProgress: (p) => setUploads((prev) => prev.map((r) => (r.id === rowId ? { ...r, percent: p } : r))),
        });
        uploaded++;
        setUploads((prev) => prev.map((r) => (r.id === rowId ? { ...r, status: 'done', percent: 100 } : r)));
      } catch (e: any) {
        const message = e?.message || 'Upload failed.';
        setUploads((prev) => prev.map((r) => (r.id === rowId ? { ...r, status: 'error', error: message } : r)));
      }
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (uploaded > 0) {
      await refresh();
      api.toast(`Uploaded ${uploaded} audio file${uploaded === 1 ? '' : 's'} to the library.`, 'success');
    }
    const parts: string[] = [];
    if (uploaded) parts.push(`${uploaded} uploaded`);
    if (skipped) parts.push(`${skipped} skipped (not audio)`);
    if (parts.length) setUploadNote(parts.join(' · '));
  };

  const totalAudio = audioAssets.length;
  const totalAll = assets.length;

  return (
    <section className="mpl-panel" aria-label="Sound Library">
      <div className="mpl-head">
        <div>
          <h3 className="mpl-title">Sound Library</h3>
          <p className="mpl-sub">
            Real audio from your MODUS asset library ({totalAudio} audio · {totalAll} total assets). Preview, upload and add audio to the DAW timeline.
          </p>
        </div>
        <div className="mpl-head-actions">
          <button type="button" className="mpl-btn" onClick={refresh} disabled={refreshing}>
            {refreshing ? 'Refreshing…' : 'Refresh library'}
          </button>
          <button type="button" className="mpl-btn mpl-btn-primary" onClick={() => fileInputRef.current?.click()}>
            Upload audio
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a,.aac,.aif,.aiff,.opus,.weba"
            multiple
            className="mpl-file-input"
            onChange={(e) => { void handleFiles(e.target.files); }}
          />
        </div>
      </div>

      {refreshError && (
        <div className="mpl-banner mpl-banner-error" role="alert">
          Could not refresh the library: {refreshError}
          <button type="button" className="mpl-link" onClick={refresh}>Try again</button>
        </div>
      )}

      {uploads.length > 0 && (
        <div className="mpl-uploads">
          {uploadNote && <div className="mpl-upload-note">{uploadNote}</div>}
          {uploads.map((u) => (
            <div key={u.id} className={`mpl-upload-row mpl-upload-${u.status}`}>
              <span className="mpl-upload-name" title={u.name}>{u.name}</span>
              {u.status === 'uploading' && (
                <>
                  <span className="mpl-progress"><span style={{ width: `${u.percent}%` }} /></span>
                  <span className="mpl-upload-status">{u.percent}%</span>
                </>
              )}
              {u.status === 'done' && <span className="mpl-upload-status mpl-ok">Uploaded</span>}
              {u.status === 'error' && <span className="mpl-upload-status mpl-err" title={u.error}>{u.error || 'Failed'}</span>}
            </div>
          ))}
          <button type="button" className="mpl-link mpl-uploads-clear" onClick={() => { setUploads([]); setUploadNote(null); }}>Clear upload list</button>
        </div>
      )}

      <div className="mpl-toolbar">
        <div className="mpl-tabs" role="tablist" aria-label="Library type filter">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'audio'}
            className={`mpl-tab ${tab === 'audio' ? 'is-active' : ''}`}
            onClick={() => { setTab('audio'); setSourceFilter('all'); }}
          >
            Audio <span className="mpl-count">{totalAudio}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'all'}
            className={`mpl-tab ${tab === 'all' ? 'is-active' : ''}`}
            onClick={() => { setTab('all'); setSourceFilter('all'); }}
          >
            All assets <span className="mpl-count">{totalAll}</span>
          </button>
        </div>
        <div className="mpl-filters">
          <input
            type="search"
            className="mpl-search"
            placeholder="Search name, tag or source"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search library assets"
          />
          <select className="mpl-select" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} aria-label="Filter by source">
            <option value="all">All sources</option>
            {sourceOptions.map((s) => (
              <option key={s} value={s}>{SOURCE_LABELS[s] || s.replace(/[-_]/g, ' ')}</option>
            ))}
          </select>
          <select className="mpl-select" value={sort} onChange={(e) => setSort(e.target.value as 'newest' | 'name')} aria-label="Sort assets">
            <option value="newest">Newest first</option>
            <option value="name">Name A–Z</option>
          </select>
        </div>
      </div>

      {visibleBase.length === 0 ? (
        <div className="mpl-empty">
          <strong>{tab === 'audio' ? 'No audio assets yet.' : 'No assets in the library yet.'}</strong>
          <p>
            Record audio in the Recording tab, upload a file here, generate a track in AI Music Studio, or render a mix in Mastering.
            Imported and rendered files appear here from the real MODUS asset library.
          </p>
          <button type="button" className="mpl-btn mpl-btn-primary" onClick={() => fileInputRef.current?.click()}>Upload an audio file</button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="mpl-empty mpl-empty-small">
          <strong>No assets match these filters.</strong>
          <p>Clear the search or choose another source.</p>
          <button type="button" className="mpl-btn" onClick={() => { setQuery(''); setSourceFilter('all'); }}>Clear filters</button>
        </div>
      ) : (
        <div className="mpl-grid">
          {filtered.map((a) => {
            const audio = isAudioAsset(a);
            const dur = cachedDuration(a);
            const ext = extOf(a) || String(a.kind || 'file');
            const isThisPreview = preview?.id === a.id;
            const busy = previewBusy === a.id;
            const adding = addingId === a.id;
            const err = previewError?.id === a.id ? previewError.message : null;
            const tags = Array.isArray(a.tags) ? a.tags.slice(0, 5) : [];
            return (
              <article key={a.id} className={`mpl-card ${isThisPreview ? 'is-playing' : ''}`}>
                <div className="mpl-card-top">
                  <div className="mpl-badge">{ext.toUpperCase()}</div>
                  <div className="mpl-card-title">
                    <strong title={displayName(a)}>{displayName(a)}</strong>
                    <span className="mpl-meta">
                      {sourceLabel(a)} · {dateLabel(assetDate(a))}
                      {dur !== null ? ` · ${dur.toFixed(2)}s` : audio ? ' · duration unknown' : ''}
                      {a.size ? ` · ${formatBytes(a.size)}` : ''}
                    </span>
                  </div>
                </div>

                {tags.length > 0 && (
                  <div className="mpl-tags">
                    {tags.map((t) => <span key={t} className="mpl-tag">{t}</span>)}
                  </div>
                )}

                {audio ? (
                  <div className="mpl-actions">
                    <button
                      type="button"
                      className={`mpl-btn mpl-btn-small ${isThisPreview ? 'mpl-btn-stop' : ''}`}
                      onClick={() => { void handlePreview(a); }}
                      disabled={busy}
                    >
                      {busy ? 'Loading…' : isThisPreview ? 'Stop preview' : 'Preview'}
                    </button>
                    <button
                      type="button"
                      className="mpl-btn mpl-btn-small mpl-btn-primary"
                      onClick={() => { void addToDaw(a, false); }}
                      disabled={adding}
                    >
                      {adding ? 'Adding…' : 'Add to DAW'}
                    </button>
                    <button
                      type="button"
                      className="mpl-btn mpl-btn-small"
                      onClick={() => { void addToDaw(a, true); }}
                      disabled={adding}
                      title="Adds an audio track and places the clip at the current playhead beat"
                    >
                      Add at playhead
                    </button>
                    <a className="mpl-btn mpl-btn-small mpl-btn-link" href={fileUrlOf(a)} download={a.name || undefined}>
                      Download
                    </a>
                  </div>
                ) : (
                  <div className="mpl-non-audio">
                    <span>Not an audio asset. Use the matching studio or download it from the asset library.</span>
                    <a className="mpl-btn mpl-btn-small mpl-btn-link" href={fileUrlOf(a)} download={a.name || undefined}>Download</a>
                  </div>
                )}

                {err && <div className="mpl-card-error" role="alert">{err}</div>}
              </article>
            );
          })}
        </div>
      )}

      <div className="mpl-preview-bar">
        <div className="mpl-preview-info">
          {preview ? (
            <>
              <span className="mpl-preview-dot" aria-hidden="true" />
              <span>Previewing: <strong>{preview.name}</strong></span>
              {preview.durationSec !== null && <span className="mpl-muted">· {preview.durationSec.toFixed(2)}s</span>}
            </>
          ) : (
            <span className="mpl-muted">No audio preview playing. Select Preview on an audio asset.</span>
          )}
        </div>
        <button type="button" className="mpl-btn mpl-btn-small" onClick={stopPreview} disabled={!preview}>Stop</button>
      </div>

      <p className="mpl-footnote">
        Audio clips are added on new audio tracks and play through the shared MODUS engine. Loop and one-shot files are not
        classified automatically; the clip is placed as a non-looping region for its full length. Use the workspace or clip
        controls to enable looping or warping.
      </p>
    </section>
  );
}
