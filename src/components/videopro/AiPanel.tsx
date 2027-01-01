import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Sparkles } from 'lucide-react';
import { api, runJob } from '../../lib/api';
import { EFFECTS, GRADE_PRESETS, transitionRef } from '../../lib/videoPro/catalog';
import { addMarker, addTrack, clamp, evalKeyframes, getClip, getMedia, makeClip, mediaFromAsset, pickTrackFor, projectDuration, r3, setKeyframe } from '../../lib/videoPro/engine';
import type { Clip, VpProject } from '../../lib/videoPro/types';
import { appendClipEffect } from './EffectPanels';
import { useVp } from './ctx';

const AI_GRADE_MAP: Record<string, string> = { cinematic: 'cinematic', warm: 'warm_film', cool: 'cold_night', noir: 'noir', vivid: 'vivid', clean: 'neutral' };

function ensureAsset(p: VpProject, assetId: string, library: any[]): { project: VpProject; media: any } {
  const existing = p.media.find((m) => m.assetId === assetId);
  if (existing) return { project: p, media: existing };
  const a = library.find((x) => x.id === assetId); const m = a ? mediaFromAsset(a) : null;
  if (!m) return { project: p, media: null };
  return { project: { ...p, media: [...p.media, m] }, media: m };
}

function applyPlan(p: VpProject, plan: any, library: any[]): { project: VpProject; aspect?: string; added: number } {
  let next: VpProject = { ...p, clips: [...p.clips], captions: [...p.captions], markers: [...p.markers] }; let aspect: string | undefined; let added = 0;
  const replacedAssets = new Set<string>(); for (const op of plan.ops || []) if (op.op === 'replace_track') for (const raw of op.clips || []) replacedAssets.add(String(raw.assetId));
  for (const op of plan.ops || []) {
    if (op.op === 'replace_track') {
      for (const raw of op.clips || []) {
        const m = next.media.find((x) => x.assetId === raw.assetId);
        let trackId: string | null = next.tracks.find((t) => t.id === 'V1' && t.kind === 'video')?.id || next.tracks.find((t) => t.kind === 'video')?.id || null;
        if (!trackId) { const r = addTrack(next, 'video'); next = r.project; trackId = r.trackId; }
        // Put AI cut clips on V1: clear previous source clips on V1 that the plan replaces.
        next = { ...next, clips: next.clips.filter((c) => !(c.trackId === trackId && replacedAssets.has(String(c.assetId || '')))) };
        const kind = m?.kind === 'image' ? 'image' : 'video'; const srcDur = Number(m?.duration) || 0; let inP = Math.max(0, Number(raw.inPoint) || 0); let dur = Math.max(0.3, Number(raw.duration) || 1); if (kind === 'video' && srcDur > 0) { inP = Math.min(inP, Math.max(0, srcDur - 0.3)); dur = Math.min(dur, Math.max(0.3, (srcDur - inP) / Math.max(0.25, Number(raw.speed) || 1))); }
        const c = makeClip(kind, trackId, { assetId: raw.assetId, assetKind: m?.kind || 'video', name: m?.name || 'AI clip', start: Math.max(0, r3(Number(raw.start) || 0)), duration: r3(dur), inPoint: r3(inP), speed: clamp(Number(raw.speed) || 1, 0.25, 4), volume: kind === 'image' ? 0 : clamp(Number(raw.volume ?? 1), 0, 2), transitionIn: raw.transition === 'fade' ? transitionRef('cross_dissolve') : undefined });
        next = { ...next, clips: [...next.clips, c] }; added++;
      }
    } else if (op.op === 'add_audio') {
      const m = next.media.find((x) => x.assetId === op.assetId); const aDur = Number(m?.duration) || 0; if (!m || aDur < 0.2) continue;
      let trackId: string | null = next.tracks.find((t) => t.id === 'A1' && t.kind === 'audio')?.id || next.tracks.find((t) => t.kind === 'audio')?.id || null; if (!trackId) { const r = addTrack(next, 'audio'); next = r.project; trackId = r.trackId; }
      const start0 = Math.max(0, Number(op.start) || 0); const vEnd = [...next.clips.filter((c) => c.kind !== 'audio')].reduce((mx, c) => Math.max(mx, c.start + c.duration), 0);
      const copies = op.loopToDuration && vEnd > start0 + aDur - 0.05 ? Math.ceil((vEnd - start0) / aDur) : 1;
      for (let i = 0; i < Math.min(copies, 80); i++) { const st = r3(start0 + i * aDur); if (i > 0 && st >= vEnd - 0.05) break; next = { ...next, clips: [...next.clips, makeClip('audio', trackId, { assetId: m.assetId, assetKind: 'audio', name: m.name, start: st, duration: r3(i === copies - 1 && op.loopToDuration && vEnd > st ? Math.min(aDur, Math.max(0.3, vEnd - st)) : aDur), inPoint: 0, volume: clamp(Number(op.volume ?? 0.8), 0, 2) })] }; added++; }
    } else if (op.op === 'set_grade') {
      const preset = GRADE_PRESETS.find((g) => g.id === AI_GRADE_MAP[String(op.preset)]) || GRADE_PRESETS[0];
      next = { ...next, clips: next.clips.map((c) => c.kind === 'audio' ? c : { ...c, grade: { ...c.grade, ...preset.grade } }) };
    } else if (op.op === 'add_titles') {
      for (const cue of op.cues || []) { if (!String(cue.text || '').trim()) continue; const st = Math.max(0, Number(cue.start) || 0), en = Math.max(st + 0.4, Number(cue.end) || st + 2); next = { ...next, captions: [...next.captions, { id: 'cap_' + Math.random().toString(36).slice(2, 8), start: r3(st), end: r3(en), text: String(cue.text).trim() }] }; added++; }
    } else if (op.op === 'set_export' && op.aspect) { aspect = op.aspect; }
  }
  return { project: next, aspect, added };
}

async function trackOverlay(videoUrl: string, base: Clip, target: Clip, speed: number, inPoint: number): Promise<Record<string, { t: number; v: number }[]>> {
  const v = document.createElement('video'); v.muted = true; v.src = videoUrl; v.preload = 'auto';
  await new Promise<void>((res, rej) => { const to = setTimeout(() => rej(new Error('Video load timed out.')), 4000); v.onloadeddata = () => { clearTimeout(to); res(); }; v.onerror = () => { clearTimeout(to); rej(new Error('Could not load base video for tracking.')); }; });
  const SW = 96, SH = 54; const cv = document.createElement('canvas'); cv.width = SW; cv.height = SH; const g = cv.getContext('2d', { willReadFrequently: true })!;
  const samples = 10; let prev: Uint8ClampedArray | null = null; const xs: { t: number; v: number }[] = []; const ys: { t: number; v: number }[] = [];
  for (let i = 0; i < samples; i++) {
    const lt = (i / (samples - 1)) * Math.min(target.duration, 3.5); const tAbs = target.start + lt; const baseLocal = clamp(tAbs - base.start, 0, base.duration);
    v.currentTime = clamp(base.inPoint + baseLocal * (base.speed || 1), 0, Math.max(0.05, (v.duration || 10) - 0.05));
    await new Promise<void>((res) => { const to = setTimeout(res, 700); v.onseeked = () => { clearTimeout(to); res(); }; });
    g.drawImage(v, 0, 0, SW, SH); const img = g.getImageData(0, 0, SW, SH).data; let sx = 0, sy = 0, sw = 0;
    if (prev) { for (let p = 0; p < SW * SH; p++) { const d = Math.abs(img[p * 4] - prev[p * 4]) + Math.abs(img[p * 4 + 1] - prev[p * 4 + 1]) + Math.abs(img[p * 4 + 2] - prev[p * 4 + 2]); if (d > 60) { const x = p % SW, y = Math.floor(p / SW); sx += x * d; sy += y * d; sw += d; } } }
    prev = new Uint8ClampedArray(img); const cx = sw > 500 ? sx / sw / SW : 0.5, cy = sw > 500 ? sy / sw / SH : 0.5;
    xs.push({ t: r3(lt), v: clamp(cx - 0.15, 0, 0.72) }); ys.push({ t: r3(lt), v: clamp(cy - 0.14, 0, 0.82) });
  }
  void speed; void inPoint; return { x: xs, y: ys };
}

export function AiPanel() {
  const vp = useVp(); const { project, apply, libraryAssets, refreshLibrary, toast, selectedId, playhead, goEncode, refreshPlugins } = vp;
  const videos = useMemo(() => { const map = new Map<string, string>(); for (const m of project.media) if (m.kind === 'video') map.set(m.assetId, m.name); for (const a of libraryAssets) if (a.kind === 'video' && !map.has(a.id)) map.set(a.id, a.name); return [...map.entries()].map(([id, name]) => ({ id, name })); }, [project.media, libraryAssets]);
  const audios = useMemo(() => { const map = new Map<string, string>(); for (const m of project.media) if (m.kind === 'audio') map.set(m.assetId, m.name); for (const a of libraryAssets) if (a.kind === 'audio' && !map.has(a.id)) map.set(a.id, a.name); return [...map.entries()].map(([id, name]) => ({ id, name })); }, [project.media, libraryAssets]);
  const [srcId, setSrcId] = useState(videos[0]?.id || ''); const [musicId, setMusicId] = useState(''); const [goal, setGoal] = useState('rough_cut'); const [message, setMessage] = useState(''); const [targetDur, setTargetDur] = useState(30);
  const [busy, setBusy] = useState(''); const [error, setError] = useState(''); const [analysis, setAnalysis] = useState<any>(null); const [plan, setPlan] = useState<any>(null); const [cues, setCues] = useState<any[]>([]);
  const [moments, setMoments] = useState<any[]>([]); const [approved, setApproved] = useState<Record<number, boolean>>({}); const [exportsList, setExportsList] = useState<any[]>([]); const [clipProfile, setClipProfile] = useState('gaming'); const [suggestion, setSuggestion] = useState<any>(null);
  useEffect(() => { if (!srcId && videos[0]) setSrcId(videos[0].id); }, [videos, srcId]);
  const srcName = videos.find((v) => v.id === srcId)?.name || '';
  const run = async (label: string, fn: () => Promise<void>) => { setBusy(label); setError(''); try { await fn(); } catch (e: any) { setError(e?.message || 'The AI tool failed.'); toast.error(e?.message || 'The AI tool failed.'); } finally { setBusy(''); } };

  const analyze = () => run('Analyzing media…', async () => { if (!srcId) throw new Error('Add or import a video asset first.'); const d = await api('/api/ai-edit/analyze', { body: { assetId: srcId } }); setAnalysis(d.analysis); toast.success('Analysis complete: silences, scenes, speech and beats measured from the media.'); });
  const makePlan = (g: string) => run('Planning edit…', async () => { if (!srcId) throw new Error('Choose a source video first.'); const body: any = { assetId: srcId, goal: g }; if (g === 'beat_sync' || g === 'short_form') { if (!musicId) throw new Error(g === 'beat_sync' ? 'Choose a music track for beat sync / auto music video.' : 'Choose a music track (optional for summaries, required for beat sync).'); body.audioAssetId = musicId; } if (g === 'short_form') body.targetDuration = targetDur; if (message.trim()) body.message = message.trim(); const d = await api('/api/ai-edit/plan', { body }); setPlan(d); setGoal(g); if (!d.ops?.length) toast.info(d.summary || 'No edits were suggested. Read the plan notes.'); else toast.success('Edit plan ready. Review the operations, then apply them to the timeline.'); });
  const applyCurrentPlan = () => { if (!plan?.ops?.length) { toast.info('No plan to apply.'); return; } let result: any; apply((p) => { let base = p; for (const m of plan.ops || []) { if (m.op === 'replace_track') for (const c of m.clips || []) base = ensureAsset(base, c.assetId, libraryAssets).project; if (m.op === 'add_audio' && m.assetId) base = ensureAsset(base, m.assetId, libraryAssets).project; } result = applyPlan(base, plan, libraryAssets); return result.project; }, 'Apply AI edit plan'); if (result?.aspect) { const dims = result.aspect === '9:16' ? { width: 1080, height: 1920 } : result.aspect === '1:1' ? { width: 1080, height: 1080 } : { width: 1920, height: 1080 }; goEncode(dims); } toast.success(`Applied AI plan: ${result?.added || 0} clips/captions changed.`); };
  const transcribe = () => run('Transcribing audio…', async () => { if (!srcId) throw new Error('Choose a source video or audio asset.'); const d = await api('/api/ai-edit/transcribe', { body: { assetId: srcId } }); const list = d.cues || d.transcript?.cues || []; if (!list.length) throw new Error('Whisper returned no timed cues for this file.'); setCues(list); apply((p) => ({ ...p, captions: [...p.captions, ...list.map((c: any) => ({ id: 'cap_' + Math.random().toString(36).slice(2, 8), start: r3(Number(c.start) || 0), end: r3(Math.max((Number(c.start) || 0) + 0.4, Number(c.end) || 0)), text: String(c.text || '').trim() }))].sort((a, b) => a.start - b.start) }), 'Generate captions'); toast.success(`Transcribed ${list.length} cues and added styled captions to the timeline.`); });
  const detectScenes = async () => { let a = analysis; if (!a) { await analyze(); return; } apply((p) => { let n = p; for (const s of (a.scenes || []).slice(0, 40)) n = addMarker(n, Number(s.time) || 0, `Scene ${Math.round(Number(s.score) || 0)}%`); for (const b of (a.beats || []).slice(0, 60)) n = addMarker(n, Number(b.time) || 0, 'Beat'); return n; }, 'Add scene & beat markers'); toast.success(`Added ${(a.scenes || []).length} scene markers and ${(a.beats || []).length} beat markers.`); };
  const suggestTransitions = async () => { let a = analysis; if (!a) { const d = await api('/api/ai-edit/analyze', { body: { assetId: srcId } }); a = d.analysis; setAnalysis(a); } const times = [...(a.scenes || []).map((x: any) => x.time), ...(a.beats || []).slice(0, 16).map((x: any) => x.time)]; const types = ['cross_dissolve', 'wipe_left', 'slide_up', 'circle_open', 'zoom_in', 'fade_black']; apply((p) => ({ ...p, clips: p.clips.map((c) => { if (c.kind === 'audio' || c.kind === 'title' || c.kind === 'shape') return c; if (c.start < 0.2) return c; if (times.some((t: number) => Math.abs(t - c.start) < 0.45)) { const idx = Math.round(c.start * 2) % types.length; return { ...c, transitionIn: transitionRef(types[idx], 0.45) }; } return c; }) }), 'Suggest transitions'); toast.success('Transitions applied to visual clips that start on a detected scene cut or beat.'); };
  const colorSuggest = async () => { if (!srcId) { toast.info('Choose a source video.'); return; } try { const m = project.media.find((x) => x.assetId === srcId) || libraryAssets.find((a) => a.id === srcId); const url = (m as any)?.fileUrl || `/api/assets/${srcId}/file`; const isVideo = videos.some((v) => v.id === srcId); const img = document.createElement('canvas'); img.width = 48; img.height = 27; const g = img.getContext('2d')!; if (isVideo) { const v = document.createElement('video'); v.muted = true; v.src = url; v.preload = 'auto'; await new Promise<void>((res, rej) => { const to = setTimeout(() => rej(new Error('timeout')), 3500); v.onloadeddata = () => { clearTimeout(to); res(); }; v.onerror = () => { clearTimeout(to); rej(new Error('load')); }; }); v.currentTime = Math.min(1, (v.duration || 2) / 3); await new Promise<void>((res) => { const to = setTimeout(res, 900); v.onseeked = () => { clearTimeout(to); res(); }; }); g.drawImage(v, 0, 0, 48, 27); } else { const im = new Image(); im.src = url; await new Promise<void>((res, rej) => { im.onload = () => res(); im.onerror = () => rej(new Error('load')); }); g.drawImage(im, 0, 0, 48, 27); } const d = g.getImageData(0, 0, 48, 27).data; let r = 0, gg = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; } r /= n; gg /= n; b /= n; const luma = (0.2126 * r + 0.7152 * gg + 0.0722 * b) / 255; const sat = (Math.max(r, gg, b) - Math.min(r, gg, b)) / 255; let preset = 'cinematic', why = 'Balanced image: a subtle cinematic contrast grade fits.';
    if (luma < 0.3) { preset = 'warm_film'; why = `The average frame is dark (luma ${(luma * 100).toFixed(0)}%). A warm film grade lifts skin tones and opens shadows.`; } else if (b > r + 18) { preset = 'teal_orange'; why = 'Blue dominates the image. A teal-and-orange split adds warm separation to skin tones.'; } else if (r > b + 22 && luma > 0.55) { preset = 'cold_night'; why = 'The frame is warm and bright. A cooler grade balances the white point.'; } else if (sat < 0.12) { preset = 'vivid'; why = 'The frame has low color saturation. Vivid Pop restores color separation.'; } else if (luma > 0.72) { preset = 'noir'; why = 'The frame is very bright and flat. Noir adds contrast and shape.'; }
    setSuggestion({ preset, why, luma, sat, r, g: gg, b }); } catch (e: any) { toast.error(`Color analysis failed: ${e?.message || e}`); } };
  const applySuggestion = () => { if (!suggestion) return; const pr = GRADE_PRESETS.find((x) => x.id === suggestion.preset); if (!pr) return; apply((p) => ({ ...p, clips: p.clips.map((c) => c.kind === 'audio' ? c : { ...c, grade: { ...c.grade, ...pr.grade } }) }), 'Apply color suggestion'); toast.success(`Applied ${pr.label} to visual clips.`); };
  const cleanAudio = (kind: 'cleanup' | 'voice') => { const c = getClip(project, selectedId); if (!c || !(c.kind === 'audio' || c.kind === 'video')) { toast.info('Select an audio clip or video clip with sound on the timeline.'); return; } const ids = kind === 'voice' ? ['audio_voice_focus', 'audio_denoise', 'audio_loudness'] : ['audio_restoration', 'audio_denoise', 'audio_limiter']; apply((p) => ({ ...p, clips: p.clips.map((x) => x.id !== c.id ? x : ids.reduce((cc, id) => appendClipEffect(cc, EFFECTS.find((e) => e.id === id)!), x)) }), kind === 'voice' ? 'Voice enhancement' : 'Audio cleanup'); toast.success(`${kind === 'voice' ? 'Voice enhancement' : 'Audio cleanup'} effects added to "${c.name}". Tune them in Effect Controls; they render in the FFmpeg audio chain.`); };
  const removeBackground = () => { const c = getClip(project, selectedId); if (!c || c.kind !== 'video') { toast.info('Select a video clip on an overlay track (V2 or higher) with a green or blue background.'); return; } apply((p) => ({ ...p, clips: p.clips.map((x) => x.id === c.id ? appendClipEffect({ ...x, chromaKey: true, chromaColor: '#00ff00', chromaSimilarity: 0.3, chromaBlend: 0.1 }, EFFECTS.find((e) => e.id === 'chroma_key_green')!) : x) }), 'Remove background (chroma key)'); toast.success('Green-screen key enabled on the selected clip. Use Chroma Key controls in Effect Controls for blue screens or tuning. Offline AI matting of arbitrary backgrounds is not available in this build.'); };
  const motionTrack = () => run('Tracking motion…', async () => { const target = getClip(project, selectedId); if (!target || !(target.kind === 'title' || target.kind === 'shape' || target.kind === 'video' || target.kind === 'image')) throw new Error('Select an overlay clip (title, shape, image or video on V2+) to move with tracked motion.'); const base = project.clips.filter((c) => c.kind === 'video' && c.trackId !== target.trackId).sort((a, b) => a.trackId.localeCompare(b.trackId) || a.start - b.start).find((c) => c.start <= target.start && c.start + c.duration >= target.start + Math.min(target.duration, 3.5)) || project.clips.find((c) => c.kind === 'video'); if (!base) throw new Error('No base video clip under the target to track.'); const m = getMedia(project, base.assetId); const url = m?.fileUrl || `/api/assets/${base.assetId}/file`; const kfs = await trackOverlay(url, base, target, base.speed, base.inPoint); apply((p) => { let n = p; for (const [k, list] of Object.entries(kfs)) n = list.reduce((pp, kf) => setKeyframe(pp, target.id, k, kf.t, kf.v), n); return n; }, 'Motion track overlay'); toast.success('Motion track complete: x/y keyframes follow the dominant moving pixels in the base video. Check the path in the Graph Editor.'); });
  const findMoments = () => run('Finding stream highlights…', async () => { if (!srcId) throw new Error('Choose a source recording first.'); const d = await api('/api/clipper/analyze', { body: { assetId: srcId, profile: clipProfile, count: 6, minDur: 8, maxDur: 28, vision: false } }); const list = d.analysis?.moments || []; setMoments(list.map((m: any, i: number) => ({ ...m, key: `${m.start}-${m.end}-${i}` }))); setApproved({}); setExportsList([]); if (!list.length) toast.info('No strong moments were found. Try another profile.'); else toast.success(`Found ${list.length} candidates with tags, score and title. Review, edit times, approve, then export.`); });
  const updMoment = (i: number, patch: any) => setMoments((list) => list.map((m, idx) => idx === i ? { ...m, ...patch } : m));
  const approvedMoments = moments.filter((m, i) => approved[i]);
  const addApprovedToTimeline = () => { if (!approvedMoments.length) { toast.info('Approve at least one moment first.'); return; } const m = project.media.find((x) => x.assetId === srcId) || (mediaFromAsset(libraryAssets.find((a) => a.id === srcId)) as any); if (!m) { toast.error('Add the source recording to the project first.'); return; } apply((p) => { let base = p.media.some((x) => x.assetId === m.assetId) ? p : { ...p, media: [...p.media, m] }; const vt = base.tracks.filter((t) => t.kind === 'video'); let trackId = vt.find((t) => t.id === 'V1')?.id || vt[0]?.id; if (!trackId) { const r = addTrack(base, 'video'); base = r.project; trackId = r.trackId; } let cursor = Math.max(0, ...base.clips.filter((c) => c.trackId === trackId).map((c) => c.start + c.duration)); for (const mm of approvedMoments) { const dur = Math.max(0.5, mm.end - mm.start); base = { ...base, clips: [...base.clips, makeClip('video', trackId!, { assetId: m.assetId, assetKind: 'video', name: `${mm.title || 'Highlight'} — approved`, start: r3(cursor), duration: r3(dur), inPoint: r3(mm.start), volume: 1 })] }; cursor += dur; } return base; }, 'Add approved clips to timeline'); toast.success(`${approvedMoments.length} approved clip(s) appended to V1.`); };
  const exportApproved = () => run('Exporting approved clips…', async () => { if (!approvedMoments.length) throw new Error('Approve at least one moment first.'); const out: any[] = []; for (let i = 0; i < approvedMoments.length; i++) { const m = approvedMoments[i]; setBusy(`Exporting approved clip ${i + 1}/${approvedMoments.length}…`); const done: any = await runJob('clip_export', { assetId: srcId, start: r3(m.start), end: r3(m.end), aspect: m.aspect || '9:16', title: m.title || 'Highlight', projectId: project.modusProjectId || undefined }); out.push({ title: m.title || 'Highlight', asset: done?.asset || done?.output?.asset }); setExportsList([...out]); } await refreshLibrary(); await refreshPlugins(); toast.success(`${out.length} approved clip(s) exported to the MODUS Asset Library.`); });
  const reframe = (w: number, h: number) => { apply((p) => ({ ...p, width: w, height: h }), `Change project frame to ${w}×${h}`); goEncode({ width: w, height: h }); toast.success(`Project frame set to ${w}×${h}. Clips are fitted and padded (letterbox/pillarbox); subject-aware crop reframing is not available offline.`); };

  return (
    <div className="vpa-root">
      <div className="vpa-scroll">
        <section className="vpf-sec">
          <h4><Sparkles size={13} /> AI Production Tools</h4>
          <div className="vpa-ai-src">
            <label>Source video<select value={srcId} onChange={(e) => { setSrcId(e.target.value); setAnalysis(null); setPlan(null); setMoments([]); }} aria-label="AI source video">{videos.length ? videos.map((v) => <option key={v.id} value={v.id}>{v.name}</option>) : <option value="">No video assets — import media first</option>}</select></label>
            <label>Music track<select value={musicId} onChange={(e) => setMusicId(e.target.value)} aria-label="AI music track"><option value="">None</option>{audios.map((a) => <option key={a.id} value={a.id}>♪ {a.name}</option>)}</select></label>
          </div>
          {srcName && <div className="vpe-hint">Source: <strong>{srcName}</strong></div>}
          <div className="vpa-ai-quick">
            <button type="button" className="vpm-btn" disabled={!!busy || !srcId} onClick={analyze}>1. Analyze media</button>
            <button type="button" className="vpm-btn" disabled={!!busy || !srcId} onClick={() => makePlan('rough_cut')}>Remove silences (rough cut)</button>
            <button type="button" className="vpm-btn" disabled={!!busy || !srcId} onClick={() => makePlan('scene_cut')}>Cut by scene</button>
            <button type="button" className="vpm-btn" disabled={!!busy || !srcId} onClick={() => makePlan('beat_sync')}>Beat sync / auto music video</button>
            <button type="button" className="vpm-btn" disabled={!!busy || !srcId} onClick={() => makePlan('short_form')}>Smart highlight / summary</button>
          </div>
          <div className="vpa-ai-form">
            <label>Target duration<input type="number" min={5} max={600} value={targetDur} onChange={(e) => setTargetDur(clamp(Number(e.target.value) || 30, 5, 600))} /> s</label>
            <label className="vpa-grow">Extra direction (optional)<input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. energetic AMV, cinematic mood, fast pacing, lyric style…" aria-label="AI message" /></label>
            <button type="button" className="vpm-btn" disabled={!!busy || !srcId} onClick={() => makePlan(goal === 'rough_cut' && message.trim() ? 'custom' : goal)}>Plan: {goal}</button>
          </div>
          {analysis && <div className="vpa-ai-analysis"><span><strong>{(analysis.silences || []).length}</strong> silences</span><span><strong>{(analysis.scenes || []).length}</strong> scenes</span><span><strong>{(analysis.beats || []).length}</strong> beats</span><span><strong>{(analysis.speech || []).length}</strong> speech</span><span>Engine: {analysis.engine || 'local FFmpeg signal analysis'}</span></div>}
          <div className="vpa-ai-quick">
            <button type="button" className="vpm-btn" disabled={!!busy || !srcId} onClick={() => run('Adding markers…', async () => { if (!analysis) { const d = await api('/api/ai-edit/analyze', { body: { assetId: srcId } }); setAnalysis(d.analysis); const a = d.analysis; apply((p) => { let n = p; for (const s of (a.scenes || []).slice(0, 40)) n = addMarker(n, Number(s.time) || 0, `Scene ${Math.round(Number(s.score) || 0)}%`); for (const b of (a.beats || []).slice(0, 60)) n = addMarker(n, Number(b.time) || 0, 'Beat'); return n; }, 'Add scene & beat markers'); toast.success(`Added ${(a.scenes || []).length} scene markers and ${(a.beats || []).length} beat markers.`); } else await detectScenes(); })}>Detect scenes & beats → markers</button>
            <button type="button" className="vpm-btn" disabled={!!busy || !srcId} onClick={() => run('Transitions…', suggestTransitions)}>Suggest transitions from beats & cuts</button>
            <button type="button" className="vpm-btn" disabled={!!busy || !srcId} onClick={transcribe}>Generate captions (Whisper)</button>
            <button type="button" className="vpm-btn" onClick={colorSuggest}>Suggest color grade</button>
          </div>
          {busy && <div className="vpa-ai-busy">{busy}</div>}
          {error && <div className="vpf-error">{error}</div>}
          {suggestion && <div className="vpa-ai-card"><strong>Color suggestion: {GRADE_PRESETS.find((x) => x.id === suggestion.preset)?.label}</strong><span>{suggestion.why}</span><small>Average frame: luma {(suggestion.luma * 100).toFixed(0)}% · saturation {(suggestion.sat * 100).toFixed(0)}% · R {suggestion.r.toFixed(0)} G {suggestion.g.toFixed(0)} B {suggestion.b.toFixed(0)}</small><button type="button" className="vpm-btn primary" onClick={applySuggestion}>Apply suggestion to visual clips</button></div>}
        </section>
        {plan && <section className="vpf-sec vpa-ai-plan">
          <h4>Edit Plan <span>{plan.ops?.length || 0} operations</span></h4>
          <div className="vpa-ai-card"><strong>{plan.summary || 'Automatic edit plan'}</strong><small>Engine: {plan.engine || 'local planner'}</small><ul>{(plan.ops || []).map((op: any, i: number) => <li key={i}>{op.op === 'replace_track' ? `Replace V1 with ${op.clips?.length || 0} cut clip(s)${op.clips?.length ? ` (${op.clips.reduce((s: number, c: any) => s + (Number(c.duration) || 0), 0).toFixed(1)}s)` : ''}` : op.op === 'add_audio' ? `Add audio track (loop: ${op.loopToDuration ? 'yes' : 'no'})` : op.op === 'set_grade' ? `Apply grade: ${op.preset}` : op.op === 'add_titles' ? `Add ${op.cues?.length || 0} title cue(s)` : `Set export aspect: ${op.aspect}`}</li>)}</ul>
            {(plan.notes || []).length > 0 && <details><summary>Plan notes ({plan.notes.length})</summary><ul>{plan.notes.map((n: string, i: number) => <li key={i}>{n}</li>)}</ul></details>}
            <div className="vpa-ai-quick"><button type="button" className="vpm-btn primary" disabled={!plan.ops?.length} onClick={applyCurrentPlan}>Apply plan to timeline</button><button type="button" className="vpm-btn" onClick={() => setPlan(null)}>Discard</button></div>
          </div>
          <div className="vpf-note">Auto music video styles: the planner cuts footage on detected beats (AMV, GMV, montage, promo, cinematic pacing). Lyric videos, visualizers and licensed external media are not generated offline. Use your own or licensed footage and music.</div>
        </section>}
        <section className="vpf-sec">
          <h4>Selected Clip Tools</h4>
          <div className="vpa-ai-quick">
            <button type="button" className="vpm-btn" onClick={() => cleanAudio('cleanup')}>Audio cleanup (noise/restoration)</button>
            <button type="button" className="vpm-btn" onClick={() => cleanAudio('voice')}>Voice enhancement</button>
            <button type="button" className="vpm-btn" onClick={removeBackground}>Background removal (green screen key)</button>
            <button type="button" className="vpm-btn" disabled={!!busy} onClick={motionTrack}>Track motion → move selected overlay</button>
          </div>
          <div className="vpf-note">Audio cleanup, voice enhancement, keying and the motion tracker are real tools. General subject-aware reframing, camera solve, and AI matting of any background are not available in this offline build; chroma key, padding, and frame-difference tracking are the working alternatives.</div>
        </section>
        <section className="vpf-sec">
          <h4>Reframing & Aspect Ratios</h4>
          <div className="vpa-ai-quick"><button type="button" className="vpm-btn" onClick={() => reframe(1920, 1080)}>16:9 · 1920×1080</button><button type="button" className="vpm-btn" onClick={() => reframe(1080, 1920)}>9:16 · 1080×1920</button><button type="button" className="vpm-btn" onClick={() => reframe(1080, 1080)}>1:1 · 1080×1080</button></div>
        </section>
        <section className="vpf-sec">
          <h4>Gaming & Livestream Clipping</h4>
          <div className="vpa-ai-src"><label>Detector profile<select value={clipProfile} onChange={(e) => setClipProfile(e.target.value)} aria-label="Clipping profile"><option value="gaming">Gaming — kills, deaths, reactions, major events</option><option value="stream">Livestream — funny, exciting, conversations, viral moments</option><option value="podcast">Podcast / talking — interesting moments, important conversations</option><option value="sports">Sports — major events, exciting plays</option><option value="universal">Universal — best overall moments</option></select></label><button type="button" className="vpm-btn primary" disabled={!!busy || !srcId} onClick={findMoments}>Analyze long recording</button></div>
          {moments.length > 0 && <div className="vpa-clips">
            {moments.map((m, i) => (
              <div key={m.key} className={`vpa-clip ${approved[i] ? 'is-approved' : ''}`}>
                <div className="vpa-clip-head"><label className="vpa-approve"><input type="checkbox" checked={!!approved[i]} onChange={(e) => setApproved((a) => ({ ...a, [i]: e.target.checked }))} /> <span>Approve</span></label><strong>{m.title}</strong><span className="vpa-clip-score">{Math.round(m.score)}</span></div>
                <div className="vpa-clip-tags">{(m.tags || []).map((t: string) => <span key={t}>{t}</span>)}</div>
                <div className="vpa-clip-edit"><label>Start<input type="number" step={0.1} min={0} value={m.start} onChange={(e) => updMoment(i, { start: Math.max(0, Number(e.target.value) || 0) })} /></label><label>End<input type="number" step={0.1} min={0} value={m.end} onChange={(e) => updMoment(i, { end: Math.max(m.start + 0.5, Number(e.target.value) || 0) })} /></label><label>Aspect<select value={m.aspect || '9:16'} onChange={(e) => updMoment(i, { aspect: e.target.value })}><option value="9:16">9:16</option><option value="1:1">1:1</option><option value="16:9">16:9</option></select></label><button type="button" className="vpm-btn" onClick={() => { vp.setPlayhead(m.start); }}>Preview in</button></div>
              </div>
            ))}
            <div className="vpa-ai-quick"><span className="vpe-hint">{approvedMoments.length} of {moments.length} approved</span><button type="button" className="vpm-btn" disabled={!approvedMoments.length} onClick={addApprovedToTimeline}><Check size={12} /> Add approved to timeline</button><button type="button" className="vpm-btn primary" disabled={!approvedMoments.length || !!busy} onClick={exportApproved}>Export approved clips</button></div>
            {exportsList.length > 0 && <div className="vpa-exports">{exportsList.map((x, i) => <div key={i} className="vpa-export"><span>✓ {x.title}</span>{x.asset?.fileUrl ? <a href={x.asset.fileUrl} target="_blank" rel="noreferrer">Open {x.asset.name}</a> : <span>Created</span>}</div>)}</div>}
          </div>}
          <div className="vpf-note">Candidates come from local signal analysis (motion, audio energy, scene changes and speech) with optional vision labels when a local LLM is configured in Settings. Nothing is exported or published until you approve it and press Export or add it to the timeline. Publishing stays manual in the MODUS Publishing Center.</div>
        </section>
      </div>
    </div>
  );
}
