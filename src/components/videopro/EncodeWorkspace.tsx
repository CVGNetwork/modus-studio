import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2, ChevronLeft, ChevronRight, Download, Film, HardDrive, Play, Plus, RefreshCw, RotateCcw, Save, Settings2, Trash2, Upload, XCircle, Zap } from 'lucide-react';
import { runJob } from '../../lib/api';
import { EXPORT_PRESETS, presetById, type ExportPreset } from '../../lib/videoPro/catalog';
import { compileRenderSpec, effectiveSize, fmtTc, projectDuration } from '../../lib/videoPro/engine';
import { downloadText } from '../../lib/videoPro/download';
import type { ExportSettings, QueueItem } from '../../lib/videoPro/types';
import { PanelFrame } from './Dock';
import { PreviewControls, PreviewStage } from './PreviewStage';
import { useVp } from './ctx';

const QUEUE_KEY = 'modus.videopro.queue.v1'; const CPRESET_KEY = 'modus.videopro.encpresets.v1';
type CustomPreset = { id: string; name: string; settings: ExportSettings };
const loadCustomPresets = (): CustomPreset[] => { try { const x = JSON.parse(localStorage.getItem(CPRESET_KEY) || '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };
const loadQueue = (): QueueItem[] => { try { const x = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); return Array.isArray(x) ? x.map((i: QueueItem) => i.status === 'running' ? { ...i, status: 'error', error: 'Interrupted when the page closed. Press Retry.' } : i) : []; } catch { return []; } };

function settingsFromPreset(p: ExportPreset, project: { width: number; height: number; fps: number }): ExportSettings {
  const height = p.height === 'auto' || p.height === 0 ? (p.width > 0 ? Math.round(p.width * project.height / project.width / 2) * 2 : 0) : p.height;
  return { presetId: p.id, format: p.format, encoder: p.encoder, width: p.width, height, fps: p.fps, crf: p.crf, videoBitrate: p.videoBitrate, audioBitrate: p.audioBitrate || '192k', autoName: true, fileName: '', presetName: p.label, destination: 'library' };
}
function autoFileName(projectName: string, s: ExportSettings): string {
  const clean = (projectName || 'Sequence').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Sequence'; const ts = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '').slice(0, 12);
  if (s.format === 'wav' || s.format === 'mp3') return `${clean}_${s.presetId || 'audio'}_${ts}`;
  const dims = s.width > 0 ? `${s.width}x${s.height}` : ''; return [clean, dims, `${s.fps}p`].filter(Boolean).join('_') + `_${ts}`;
}

export function EncodeWorkspace() {
  const vp = useVp(); const { project, exportDraft, setExportDraft, catalog, refreshLibrary, toast } = vp;
  const [settings, setSettings] = useState<ExportSettings>(() => settingsFromPreset(presetById('youtube_1080p'), project));
  const [queue, setQueue] = useState<QueueItem[]>(loadQueue); const queueRef = useRef(queue); useEffect(() => { queueRef.current = queue; try { localStorage.setItem(QUEUE_KEY, JSON.stringify(queue)); } catch {} }, [queue]);
  const [customs, setCustoms] = useState<CustomPreset[]>(loadCustomPresets); const [presetName, setPresetName] = useState(''); const [activeId, setActiveId] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [progress, setProgress] = useState<{ id: string; pct: number; label: string } | null>(null);
  const importRef = useRef<HTMLInputElement>(null); const busyRef = useRef(false);
  useEffect(() => { if (exportDraft && Object.keys(exportDraft).length) { setSettings((s) => ({ ...s, ...exportDraft, format: (exportDraft.format as any) || s.format, presetId: exportDraft.format === 'wav' ? 'wav_master' : exportDraft.format === 'mp3' ? 'mp3_audio' : s.presetId, autoName: exportDraft.autoName ?? s.autoName, fileName: s.fileName, destination: s.destination, presetName: exportDraft.presetName || s.presetName })); setExportDraft(null); } }, [exportDraft]);
  const eng = catalog?.engine; const preset = presetById(settings.presetId);
  const size = effectiveSize(settings, project); const isAudioOnly = settings.format === 'wav' || settings.format === 'mp3'; const isGif = settings.format === 'gif';
  const fileName = settings.autoName ? autoFileName(project.name, settings) : ((settings.fileName || '').trim() || autoFileName(project.name, settings));
  const applyPreset = (id: string) => { const p = presetById(id); setSettings((s) => ({ ...s, ...settingsFromPreset(p, project), autoName: s.autoName, fileName: s.fileName, destination: s.destination })); };
  const patch = (p: Partial<ExportSettings>) => setSettings((s) => ({ ...s, ...p }));
  const chooseFormat = (fmt: ExportSettings['format']) => { const enc = fmt === 'webm' ? 'libvpx-vp9' : fmt === 'mov' ? 'libx264' : fmt === 'gif' ? 'gif' : fmt === 'wav' ? 'pcm' : fmt === 'mp3' ? 'libmp3lame' : 'libx264'; patch({ format: fmt, encoder: enc, presetId: 'custom', presetName: `Custom ${fmt.toUpperCase()}`, ...(fmt === 'wav' || fmt === 'mp3' ? { width: 0, height: 0 } : fmt === 'gif' ? { width: 720, height: Math.round(720 * project.height / project.width / 2) * 2, fps: 15 } : { width: sOrDefault(settings.width, 1920), height: sOrDefault(settings.height, 1080) }) }); };
  const sOrDefault = (v: number, d: number) => v > 0 ? v : d;
  const saveCustom = () => { const name = presetName.trim() || `My Preset ${customs.length + 1}`; const item: CustomPreset = { id: 'ep_' + Math.random().toString(36).slice(2, 8), name, settings: { ...settings, presetId: 'custom', presetName: name } }; const next = [item, ...customs]; setCustoms(next); localStorage.setItem(CPRESET_KEY, JSON.stringify(next)); setPresetName(''); toast.success(`Saved encoding preset "${name}".`); };
  const addToQueue = () => { if (!isAudioOnly && project.clips.every((c) => c.kind === 'audio')) { toast.info('There are no visual clips to render. Use WAV or MP3 to export the audio mix, or add video clips to the timeline.'); return; } const item: QueueItem = { id: 'q_' + Math.random().toString(36).slice(2, 9), name: project.name, fileName, settings: { ...settings, fileName: settings.autoName ? '' : settings.fileName, presetName: settings.presetName || preset?.label }, status: 'queued', progress: 0, createdAt: new Date().toISOString() }; setQueue((q) => [...q, item]); setActiveId(item.id); toast.success(`Added "${fileName}.${settings.format}" to the export queue. Press Start queue to encode. Nothing exports until you start the queue.`); };
  const removeItem = (id: string) => setQueue((q) => q.filter((x) => x.id !== id)); const moveItem = (id: string, dir: -1 | 1) => setQueue((q) => { const i = q.findIndex((x) => x.id === id); const j = i + dir; if (i < 0 || j < 0 || j >= q.length) return q; const n = [...q]; [n[i], n[j]] = [n[j], n[i]]; return n; });

  const runItem = async (item: QueueItem, snapshotProject: typeof project, defsSnapshot: typeof vp.defs): Promise<void> => {
    setQueue((q) => q.map((x) => x.id === item.id ? { ...x, status: 'running', progress: 0, error: undefined } : x)); setProgress({ id: item.id, pct: 0, label: item.fileName });
    try {
      if ((item.settings.format === 'mp4' || item.settings.format === 'mov' || item.settings.format === 'webm') && item.settings.encoder === 'h264_nvenc' && !eng?.hardware.h264_nvenc) throw new Error('The h264_nvenc hardware encoder is not available in this FFmpeg build. Choose libx264 or libx265.');
      const spec = compileRenderSpec(snapshotProject, item.settings, defsSnapshot);
      const done = await runJob('videopro_render', { spec, name: item.name, fileName: item.fileName, autoName: false, projectId: item.settings.destination === 'project' ? snapshotProject.modusProjectId || undefined : undefined, folderId: undefined }, (job) => {
        const pct = Math.max(0, Math.min(100, Number(job.progress) || 0)); setProgress({ id: item.id, pct, label: item.fileName }); setQueue((q) => q.map((x) => x.id === item.id ? { ...x, progress: pct, jobId: job.id } : x));
      }, `Video Studio export: ${item.fileName}.${item.settings.format}`);
      const asset = done?.asset || done?.output?.asset; if (!asset) throw new Error('The render job finished without an output asset.');
      const exportedTo = done?.output?.exportedTo || done?.exportedTo || undefined;
      setQueue((q) => q.map((x) => x.id === item.id ? { ...x, status: 'done', progress: 100, assetId: asset.id, assetUrl: asset.fileUrl || `/api/assets/${asset.id}/file`, thumbUrl: asset.thumbUrl, exportedTo, name: asset.name, finishedAt: new Date().toISOString() } : x));
      await refreshLibrary().catch(() => {});
    } catch (e: any) {
      const msg = String(e?.message || e || 'Encode failed.'); setQueue((q) => q.map((x) => x.id === item.id ? { ...x, status: 'error', error: msg, finishedAt: new Date().toISOString() } : x)); toast.error(`${item.fileName}: ${msg}`);
    }
  };
  const startQueue = async (onlyId?: string) => {
    if (busyRef.current) { toast.info('The queue is already encoding.'); return; } busyRef.current = true; setBusy(true);
    try {
      const ids = onlyId ? [onlyId] : queueRef.current.filter((x) => x.status === 'queued').map((x) => x.id);
      if (!ids.length) { toast.info('No queued jobs. Add the current sequence to the queue first.'); return; }
      const snapshotProject = project, defsSnapshot = vp.defs;
      for (const id of ids) { const item = queueRef.current.find((x) => x.id === id); if (!item) continue; setActiveId(id); await runItem(item, snapshotProject, defsSnapshot); }
    } finally { busyRef.current = false; setBusy(false); setProgress(null); }
  };
  const retry = (item: QueueItem) => { setQueue((q) => q.map((x) => x.id === item.id ? { ...x, status: 'queued', error: undefined, progress: 0 } : x)); setTimeout(() => { busyRef.current ? undefined : startQueue(item.id); }, 30); };
  // startQueue reads queueRef inside; wait a tick so the queued status is in the ref.

  const queuePanel = (
    <PanelFrame id="queue" title="Export Queue" icon={<Film size={13} />} pad={false} bodyClass="vpe-body">
      <div className="ven-queue">
        <div className="ven-queue-bar"><button type="button" className="vpm-btn primary" disabled={busy || !queue.some((x) => x.status === 'queued')} onClick={() => startQueue()}><Play size={12} /> Start queue</button><button type="button" className="vpm-btn" onClick={addToQueue}><Plus size={12} /> Add current sequence</button><span className="vpm-grow" /><span className="ven-queue-count">{queue.filter((x) => x.status === 'queued').length} queued · {queue.filter((x) => x.status === 'done').length} done · {queue.filter((x) => x.status === 'error').length} failed</span><button type="button" className="vpm-btn" title="Remove finished and failed jobs" onClick={() => setQueue((q) => q.filter((x) => x.status === 'queued' || x.status === 'running'))} disabled={busy}>Clear finished</button></div>
        {queue.length === 0 && <div className="ven-empty"><Film size={30} /><strong>The export queue is empty</strong><span>Set a preset on the right, then press <b>Add current sequence</b>. You can queue several formats and versions of the sequence, reorder them, and press <b>Start queue</b> to batch encode.</span></div>}
        <div className="ven-rows">{queue.map((item, i) => {
          const st = item.settings; const w = effectiveSize(st, project); const live = progress?.id === item.id;
          return (
            <div key={item.id} className={`ven-row is-${item.status} ${activeId === item.id ? 'is-active' : ''}`} data-queue-id={item.id} onClick={() => setActiveId(item.id)}>
              <div className="ven-row-order">{i + 1}</div>
              <div className="ven-row-thumb">{item.thumbUrl && st.format !== 'wav' && st.format !== 'mp3' ? <img src={item.thumbUrl} alt="" /> : <span>{st.format.toUpperCase()}</span>}</div>
              <div className="ven-row-main">
                <strong>{item.fileName || item.name}</strong>
                <small>{st.format.toUpperCase()} · {st.format === 'wav' || st.format === 'mp3' ? 'audio mix' : `${w.width}×${w.height} · ${st.fps} fps · ${st.encoder}`} · CRF {st.crf} · audio {st.audioBitrate || '—'}</small>
                {item.status === 'running' && <div className="ven-progress"><i style={{ width: `${live ? progress!.pct : item.progress}%` }} /><span>{Math.round(live ? progress!.pct : item.progress)}% — encoding in an isolated FFmpeg job</span></div>}
                {item.status === 'done' && <div className="ven-row-done"><CheckCircle2 size={12} /> Exported to Media as “{item.name}”.{item.exportedTo ? ` Copied to ${item.exportedTo}.` : ''} Publishing is manual — open Publishing Center when you are ready.</div>}
                {item.status === 'error' && <div className="ven-row-error"><XCircle size={12} /> {item.error}</div>}
              </div>
              <div className="ven-row-state"><span className={`ven-state ${item.status}`}>{item.status}</span></div>
              <div className="ven-row-actions" onClick={(e) => e.stopPropagation()}>
                {item.status === 'done' && item.assetUrl && <a className="vpm-btn" href={item.assetUrl} target="_blank" rel="noreferrer" title="Open exported file"><Download size={12} /> Open file</a>}
                {item.status === 'done' && <a className="vpm-btn" href="/social" title="Open MODUS Publishing Center (manual publishing)">Publish…</a>}
                {item.status === 'error' && <button type="button" className="vpm-btn primary" onClick={() => { setQueue((q) => q.map((x) => x.id === item.id ? { ...x, status: 'queued', error: undefined, progress: 0 } : x)); setTimeout(() => startQueueWith(item.id), 40); }}><RotateCcw size={12} /> Retry</button>}
                <button type="button" className="vpm-btn" title="Move up" disabled={i === 0 || busy} onClick={() => moveItem(item.id, -1)}><ArrowUp size={12} /></button>
                <button type="button" className="vpm-btn" title="Move down" disabled={i === queue.length - 1 || busy} onClick={() => moveItem(item.id, 1)}><ArrowDown size={12} /></button>
                <button type="button" className="vpm-btn danger" title="Remove from queue" disabled={item.status === 'running'} onClick={() => removeItem(item.id)}><Trash2 size={12} /></button>
              </div>
            </div>
          );
        })}</div>
        <div className="ven-queue-note"><HardDrive size={12} /> Jobs render one at a time through the MODUS job worker. A failed job stops only that item; fix the cause and press Retry. Enter an encoder job only once — outputs are real assets in the Asset Library.</div>
      </div>
    </PanelFrame>
  );
  // Helper that waits for queued state to flush before re-running a single item.
  const startQueueWith = (id: string) => { const item = queueRef.current.find((x) => x.id === id); if (!item || busyRef.current) return; busyRef.current = true; setBusy(true); const snapshotProject = project, defsSnapshot = vp.defs; (async () => { try { setActiveId(id); await runItem({ ...item, status: 'queued' }, snapshotProject, defsSnapshot); } finally { busyRef.current = false; setBusy(false); setProgress(null); } })(); };

  const settingsPanel = (
    <PanelFrame id="encodeSettings" title="Preset Browser & Encoding Settings" icon={<Settings2 size={13} />} pad={false} bodyClass="vpe-body">
      <div className="ven-settings">
        <div className="ven-sec"><h4><Save size={13} /> Encoding Preset</h4>
          <div className="ven-presets">{EXPORT_PRESETS.map((p) => <button type="button" key={p.id} className={`ven-preset ${settings.presetId === p.id ? 'on' : ''}`} title={p.note} onClick={() => applyPreset(p.id)}><strong>{p.label}</strong><small>{p.platform} · {p.format.toUpperCase()}{p.width > 0 ? ` · ${p.width}×${p.height}` : ''} · {p.fps} fps</small></button>)}</div>
          <div className="vpf-note">{preset.note}</div>
        </div>
        <div className="ven-sec"><h4>Video & Audio Settings</h4>
          <div className="ven-grid">
            <label>Format<select value={settings.format} aria-label="Export format" onChange={(e) => chooseFormat(e.target.value as any)}><option value="mp4">MP4 (H.264 / H.265 / NVENC)</option><option value="mov">MOV (H.264 or ProRes)</option><option value="webm">WebM (VP9 + Opus)</option><option value="gif">Animated GIF</option><option value="wav">WAV audio mixdown</option><option value="mp3">MP3 audio mixdown</option></select></label>
            {!isAudioOnly && !isGif && <label>Video codec<select value={settings.encoder} aria-label="Video codec" onChange={(e) => patch({ encoder: e.target.value, presetId: 'custom', presetName: 'Custom encode' })}>
              {settings.format === 'webm' ? <option value="libvpx-vp9">libvpx-vp9 (software VP9)</option> : <><option value="libx264">libx264 (H.264 software)</option><option value="h264_nvenc" disabled={!eng?.hardware.h264_nvenc}>h264_nvenc (NVIDIA hardware){eng?.hardware.h264_nvenc ? ' — available' : ' — not available'}</option><option value="libx265">libx265 (HEVC software)</option>{settings.format === 'mov' && <option value="prores_ks">prores_ks (ProRes 422 HQ)</option>}</>}
            </select></label>}
            {!isAudioOnly && <>
              <label>Width<input type="number" min={64} max={7680} step={2} value={settings.width || 1920} aria-label="Export width" onChange={(e) => patch({ width: Math.max(64, Math.min(7680, Math.round(Number(e.target.value) / 2) * 2)), presetId: 'custom', presetName: 'Custom encode' })} /></label>
              <label>Height<input type="number" min={64} max={7680} step={2} value={settings.height || Math.round((settings.width || 1920) * project.height / project.width / 2) * 2} aria-label="Export height" onChange={(e) => patch({ height: Math.max(64, Math.min(7680, Math.round(Number(e.target.value) / 2) * 2)), presetId: 'custom', presetName: 'Custom encode' })} /></label>
              <label>Frame rate<select value={settings.fps} aria-label="Export frame rate" onChange={(e) => patch({ fps: Number(e.target.value), presetId: 'custom', presetName: 'Custom encode' })}>{[24, 25, 30, 50, 60].map((f) => <option key={f} value={f}>{f} fps</option>)}</select></label>
              {!isGif && <label>Quality (CRF {settings.crf})<input type="range" min={0} max={51} step={1} value={settings.crf} aria-label="CRF quality" onChange={(e) => patch({ crf: Number(e.target.value), presetId: 'custom', presetName: 'Custom encode' })} /></label>}
              {!isGif && !['prores_ks', 'libvpx-vp9', 'libx265'].includes(settings.encoder) && <label>Max bitrate<input value={settings.videoBitrate || ''} placeholder="e.g. 12M" aria-label="Video bitrate" onChange={(e) => patch({ videoBitrate: e.target.value, presetId: 'custom', presetName: 'Custom encode' })} /></label>}
              {['libvpx-vp9', 'libx265'].includes(settings.encoder) && <label>Bitrate hint (info)<input value={settings.videoBitrate || ''} aria-label="Video bitrate hint" onChange={(e) => patch({ videoBitrate: e.target.value })} /></label>}
            </>}
            {settings.format !== 'gif' && <label>Audio bitrate<select value={settings.audioBitrate} aria-label="Audio bitrate" onChange={(e) => patch({ audioBitrate: e.target.value, presetId: 'custom', presetName: 'Custom encode' })}>{settings.format === 'wav' ? <option value="PCM 48 kHz">PCM 16-bit 48 kHz</option> : ['96k', '128k', '160k', '192k', '256k', '320k'].map((b) => <option key={b} value={b}>{b === '320k' && settings.format !== 'mp3' ? '320k (not used by AAC/Opus)' : b}</option>)}</select></label>}
            {isAudioOnly && <label>Sample rate<select value="48000" disabled><option value="48000">48 kHz stereo</option></select></label>}
          </div>
          {isAudioOnly && <div className="vpf-note">Audio mixdown renders all clips on unmuted audio tracks plus audio from video clips. Video settings are ignored for WAV/MP3.</div>}
          {isGif && <div className="vpf-note">GIF export renders a palette-optimized animation up to 720 px wide at 15 fps. Audio is not included in GIF.</div>}
          {settings.encoder === 'h264_nvenc' && !eng?.hardware.h264_nvenc && <div className="vpf-error">h264_nvenc is not available in this FFmpeg build. Select libx264.</div>}
        </div>
        <div className="ven-sec"><h4>Naming & Destination</h4>
          <div className="ven-grid">
            <label className="ven-check"><input type="checkbox" checked={settings.autoName} onChange={(e) => patch({ autoName: e.target.checked })} /> Automatic file naming</label>
            <label>File name<input value={settings.autoName ? fileName : settings.fileName} disabled={settings.autoName} placeholder="Export file name" aria-label="Export file name" onChange={(e) => patch({ fileName: e.target.value })} /></label>
            <label>Destination<select value={settings.destination || 'library'} aria-label="Export destination" onChange={(e) => patch({ destination: e.target.value })}><option value="library">MODUS Asset Library</option><option value="project">Asset Library + current project (when linked)</option></select></label>
            <div className="ven-summary"><span>{projectDuration(project).toFixed(1)}s timeline</span><span>{project.clips.length} clips · {project.tracks.length} tracks</span><span>Output: {settings.format.toUpperCase()}{size.width ? ` ${size.width}×${size.height}` : ''}</span><span>{settings.format === 'mp4' || settings.format === 'mov' || settings.format === 'webm' ? `x264/x265 hardware: NVENC ${eng?.hardware.h264_nvenc ? 'available' : 'not available'}` : 'Audio/image encoder'}</span></div>
          </div>
          <div className="ven-add"><button type="button" className="vpm-btn primary ven-add-btn" onClick={addToQueue}><Plus size={13} /> Add current sequence to queue</button><span className="vpf-note">Export runs when you press Start queue. Finished files become assets in the MODUS Asset Library, ready for Publishing Center and other MODUS studios.</span></div>
        </div>
      </div>
    </PanelFrame>
  );

  const sourcePanel = (
    <PanelFrame id="encodeSource" title="Source & Output Preview" icon={<Film size={13} />} pad={false} bodyClass="vpe-body">
      <div className="ven-source"><PreviewStage /><PreviewControls compact /><div className="ven-source-meta"><strong>{project.name}</strong><span>{project.width}×{project.height} · {project.fps} fps source sequence · {fmtTc(projectDuration(project), project.fps)}</span><span>Selected job: {activeId ? (queue.find((x) => x.id === activeId)?.fileName || '—') : 'None'}</span></div>
        {settings.presetId === 'shorts' || settings.presetId === 'tiktok' || settings.presetId === 'reels' || (settings.width === 1080 && settings.height === 1920) ? <div className="vpf-note">Vertical output uses the project canvas and pads/fits clips to 9:16. Change the project frame in AI Tools → Reframing for a native vertical canvas.</div> : null}
      </div>
    </PanelFrame>
  );

  const presetsPanel = (
    <PanelFrame id="encodePresets" title="Custom Encoding Presets" icon={<Save size={13} />} pad={false} bodyClass="vpe-body">
      <div className="ven-custom">
        <div className="ven-custom-save"><input value={presetName} onChange={(e) => setPresetName(e.target.value)} placeholder="Preset name (e.g. Client Review 1080p)" aria-label="Custom encoding preset name" /><button type="button" className="vpm-btn primary" onClick={saveCustom}><Save size={12} /> Save current settings</button><button type="button" className="vpm-btn" onClick={() => downloadText('modus-encoding-presets.json', JSON.stringify(customs, null, 2), 'application/json')} disabled={!customs.length}><Download size={12} /> Export</button><button type="button" className="vpm-btn" onClick={() => importRef.current?.click()}><Upload size={12} /> Import</button><input ref={importRef} type="file" accept=".json" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { const arr = JSON.parse(await f.text()); if (!Array.isArray(arr)) throw new Error('Preset file must be a JSON array.'); const clean: CustomPreset[] = arr.filter((x: any) => x?.name && x?.settings?.format).map((x: any) => ({ id: 'ep_' + Math.random().toString(36).slice(2, 8), name: String(x.name).slice(0, 60), settings: x.settings })); const next = [...clean, ...customs]; setCustoms(next); localStorage.setItem(CPRESET_KEY, JSON.stringify(next)); toast.success(`Imported ${clean.length} encoding preset(s).`); } catch (err: any) { toast.error(err?.message || 'Import failed.'); } }} /></div>
        {customs.length === 0 && <div className="ven-empty small">No custom presets yet. Choose settings above, type a name and press Save current settings.</div>}
        <div className="ven-custom-list">{customs.map((p) => <div key={p.id} className="ven-custom-item"><div><strong>{p.name}</strong><small>{p.settings.format.toUpperCase()} · {p.settings.width > 0 ? `${p.settings.width}×${p.settings.height} · ${p.settings.fps} fps · ` : ''}{p.settings.encoder} · CRF {p.settings.crf}</small></div><button type="button" className="vpm-btn" onClick={() => { setSettings({ ...p.settings, presetId: 'custom', presetName: p.name }); toast.success(`Loaded preset "${p.name}".`); }}>Load</button><button type="button" className="vpm-btn danger" title="Delete preset" onClick={() => { const next = customs.filter((x) => x.id !== p.id); setCustoms(next); localStorage.setItem(CPRESET_KEY, JSON.stringify(next)); }}><Trash2 size={12} /></button></div>)}</div>
      </div>
    </PanelFrame>
  );

  const watchPanel = (
    <PanelFrame id="encodeWatch" title="Engine, Hardware & Recovery" icon={<Zap size={13} />} pad={false} bodyClass="vpe-body">
      <div className="ven-watch">
        <div className="ven-sec"><h4>Encoding Engine</h4>
          <dl className="vpp-meta"><dt>Renderer</dt><dd>MODUS Video Studio Pro Renderer (FFmpeg {eng?.filterCount || 0} filters, {eng?.encoderCount || 0} encoders)</dd><dt>Hardware H.264</dt><dd>{eng?.hardware.h264_nvenc ? 'h264_nvenc available (NVIDIA)' : 'Not available in this FFmpeg build — software libx264 / libx265 used'}</dd><dt>VP9 / AV1</dt><dd>libvpx-vp9 {eng?.hardware.libvpx_vp9 ? 'available' : 'missing'} · AV1 (libaom) {eng?.hardware.libaom_av1 ? 'available' : 'missing'}</dd><dt>ProRes</dt><dd>prores_ks available for MOV archival exports</dd><dt>Job isolation</dt><dd>Each export runs as a separate FFmpeg job process. A failed encode marks only its queue item; queued items continue and failed items can be retried.</dd></dl></div>
        <div className="ven-sec"><h4>Background & Recovery</h4><p className="vpf-note">Queue state is stored in this browser. If MODUS closes during an encode, the item is marked interrupted on return; press Retry to render again. Finished outputs remain in the MODUS Asset Library. Check Render Center for job history.</p><div className="ven-add"><a className="vpm-btn" href="/render-center">Open Render Center</a><a className="vpm-btn" href="/social">Open Publishing Center (manual)</a><a className="vpm-btn" href="/assets">Open Asset Library</a></div></div>
        <div className="ven-sec"><h4>Watch folders</h4><p className="vpf-note">Watch-folder automation is not enabled in this build. Batch encoding is driven by the queue: add multiple versions/presets of the sequence, reorder them, and start the queue.</p></div>
      </div>
    </PanelFrame>
  );

  return (
    <div className="vp-ws vp-ws-encode">
      <div className="ven-left">{queuePanel}</div>
      <div className="ven-center">{sourcePanel}{presetsPanel}</div>
      <div className="ven-right">{settingsPanel}</div>
      <div className="ven-bottom">{watchPanel}</div>
    </div>
  );
}
