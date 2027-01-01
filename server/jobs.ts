import { copyFileSync, existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { db, now, uid, json, parseJson, assetRow, getSetting, OUTPUT_DIR, TMP_DIR, UPLOAD_DIR } from './db';
import { createAssetFromPath } from './storage';
import {
  generateProceduralImage, imageOp, generateMotionVideo, assembleMontage, processAudio, generateSfx, makeGif,
  convertMedia, renderTimeline, burnSubtitles, renderClip, normalizeClipLayout, normalizeClipTemplate, extractAudio, probeMedia, mediaClass,
} from './media';
import { comfyGenerate } from './ai';
import { renderVideoProject } from './videoPro';
import { musicGenerateJob, musicStemsJob } from './musicAi';
import { getClipTranscript, buildClipCaptionCues } from './clipperPro';

const CLIP_CAPTION_STYLES: Record<string, { font: string; fontSize: number; color: string; highlight: string; outline: number; shadow: number; background: boolean; bold: boolean; uppercase: boolean; karaoke: boolean; position: 'top' | 'center' | 'bottom' }> = {
  clean: { font: 'Arial', fontSize: 48, color: '#ffffff', highlight: '#ffe066', outline: 3, shadow: 2, background: false, bold: true, uppercase: false, karaoke: false, position: 'bottom' },
  bold: { font: 'Arial Black', fontSize: 56, color: '#ffffff', highlight: '#ff2333', outline: 5, shadow: 2, background: false, bold: true, uppercase: true, karaoke: false, position: 'bottom' },
  karaoke: { font: 'Arial Black', fontSize: 52, color: '#ffffff', highlight: '#ff2333', outline: 4, shadow: 2, background: false, bold: true, uppercase: true, karaoke: true, position: 'bottom' },
  gaming: { font: 'Impact', fontSize: 54, color: '#fff35c', highlight: '#ff2333', outline: 5, shadow: 3, background: false, bold: true, uppercase: true, karaoke: true, position: 'center' },
  boxed: { font: 'Verdana', fontSize: 42, color: '#ffffff', highlight: '#ffb347', outline: 2, shadow: 1, background: true, bold: true, uppercase: false, karaoke: false, position: 'bottom' },
};

type JobRow = any;

const activeJobs = new Set<string>();
let working = false;

export function recoverJobs() {
  db.query("UPDATE jobs SET status = 'queued', progress = 0, started_at = NULL, error = NULL WHERE status = 'running'").run();
}

export function enqueueJob(opts: { type: string; label: string; input: Record<string, any>; userId?: string | null; projectId?: string | null }): JobRow {
  const id = uid('job_');
  const ts = now();
  db.query('INSERT INTO jobs (id, type, label, status, progress, input, project_id, user_id, created_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)').run(
    id, opts.type, opts.label, 'queued', json(opts.input), opts.projectId ?? opts.input?.projectId ?? null, opts.userId ?? null, ts,
  );
  const row = db.query('SELECT * FROM jobs WHERE id = ?').get(id);
  setTimeout(() => kickWorker(), 10);
  return row as JobRow;
}

export function hydrateJob(row: JobRow) {
  if (!row) return null;
  return { ...row, input: parseJson(row.input, {}), output: parseJson(row.output, {}) };
}

export function cancelJob(id: string): boolean {
  const row = db.query('SELECT * FROM jobs WHERE id = ?').get(id) as JobRow;
  if (!row) return false;
  if (row.status === 'queued') {
    db.query("UPDATE jobs SET status = 'cancelled', finished_at = ? WHERE id = ?").run(now(), id);
    return true;
  }
  return false;
}

export async function kickWorker() {
  if (working) return;
  working = true;
  try {
    while (true) {
      const next = db.query("SELECT * FROM jobs WHERE status = 'queued' ORDER BY created_at ASC LIMIT 1").get() as JobRow | null;
      if (!next) break;
      await runJob(next);
    }
  } finally {
    working = false;
  }
}

async function runJob(job: JobRow) {
  const id = job.id;
  if (activeJobs.has(id)) return;
  activeJobs.add(id);
  db.query("UPDATE jobs SET status = 'running', progress = 1, started_at = ? WHERE id = ?").run(now(), id);
  let lastPct = 1;
  const setProgress = (pct: number) => {
    const p = Math.max(1, Math.min(99.5, Number(pct) || 0));
    if (p - lastPct >= 1.5) {
      lastPct = p;
      db.query('UPDATE jobs SET progress = ? WHERE id = ?').run(p, id);
    }
  };
  try {
    const input = parseJson(job.input, {});
    const output = await executeJob(job.type, input, job, setProgress);
    db.query("UPDATE jobs SET status = 'done', progress = 100, output = ?, finished_at = ? WHERE id = ?").run(json(output), now(), id);
  } catch (e: any) {
    const msg = String(e?.message || e || 'Job failed').slice(0, 1200);
    db.query("UPDATE jobs SET status = 'failed', error = ?, finished_at = ? WHERE id = ?").run(msg, now(), id);
  } finally {
    activeJobs.delete(id);
  }
}

async function executeJob(type: string, input: any, job: JobRow, setProgress: (p: number) => void): Promise<any> {
  const user = { id: job.user_id, projectId: input.projectId || job.project_id };
  switch (type) {
    case 'image_generate': {
      const count = Math.max(1, Math.min(8, Number(input.count || 1)));
      const width = Math.max(128, Math.min(2048, Number(input.width || 1024)));
      const height = Math.max(128, Math.min(2048, Number(input.height || 1024)));
      const assets: any[] = [];
      const engine = input.engine === 'comfyui' ? 'comfyui' : 'procedural';
      const refRow = input.referenceAssetId ? assetRow(input.referenceAssetId) : null;
      for (let i = 0; i < count; i++) {
        const seed = String(input.seed === '' || input.seed === undefined || input.seed === null || input.seed === -1 ? Math.floor(Math.random() * 99999999) : Number(input.seed) + i);
        const out = join(OUTPUT_DIR, `img_${uid()}.${engine === 'comfyui' ? 'png' : (input.format || 'png')}`);
        const meta: Record<string, any> = { prompt: input.prompt, negativePrompt: input.negativePrompt || '', style: input.style || 'Cinematic', seed, engine, source: 'image-studio', referenceAssetId: input.referenceAssetId || null };
        if (engine === 'comfyui') {
          const res = await comfyGenerate({
            prompt: `${input.prompt}${input.style ? `, ${input.style} style` : ''}`,
            negativePrompt: input.negativePrompt || '',
            width, height, steps: Number(input.steps || 24), cfg: Number(input.cfg || 6.5), seed: Number(seed) % 2147483647,
            denoise: input.referenceAssetId ? Math.max(0.15, Math.min(0.95, Number(input.strength ?? 0.6))) : 1,
            referencePath: refRow?.path,
            onProgress: (p) => setProgress((i / count) * 100 + (p / count)),
          }, out);
          Object.assign(meta, res, { steps: Number(input.steps || 24), cfg: Number(input.cfg || 6.5) });
        } else {
          await generateProceduralImage({
            prompt: input.prompt, style: input.style || 'Cinematic', width, height, seed,
            format: (input.format || 'png') as any,
            referencePath: refRow?.path, strength: Number(input.strength ?? 0.45),
            showTitle: input.showTitle !== false,
          }, out);
          meta.steps = 0; meta.cfg = 0; meta.note = 'Rendered by the local procedural art engine. Not a diffusion model.';
        }
        setProgress(((i + 1) / count) * 92);
        const asset = await createAssetFromPath(out, {
          name: `${(input.namePrefix || 'MODUS')} — ${String(input.prompt || 'Untitled').split(/\s+/).slice(0, 4).join(' ')} (${seed}).${engine === 'comfyui' ? 'png' : input.format || 'png'}`,
          kind: 'image', projectId: input.projectId || null, folderId: input.folderId || null, ownerId: job.user_id, tags: ['generated', engine, String(input.style || 'cinematic').toLowerCase()], source: engine === 'comfyui' ? 'comfyui' : 'procedural-engine', meta, ext: engine === 'comfyui' ? 'png' : (input.format || 'png'),
        });
        assets.push(asset);
        try { if (out !== asset.path) unlinkSync(out); } catch {}
      }
      return { assets, asset: assets[0], engine, count: assets.length };
    }
    case 'image_op': {
      const row = assetRow(input.assetId);
      if (!row) throw new Error('Source image not found');
      const outExt = input.params?.format || (input.op === 'remove_bg_color' || input.op === 'upscale' ? 'png' : row.ext || 'png');
      const out = join(OUTPUT_DIR, `imgop_${uid()}.${outExt}`);
      const dims = await imageOp(row.path, input.op, input.params || {}, out);
      setProgress(85);
      const labels: Record<string, string> = { upscale: 'Upscaled', restore: 'Restored', grade: 'Graded', crop: 'Re-cropped', remove_bg_color: 'Background removed', fit: 'Resized', convert: 'Converted' };
      const asset = await createAssetFromPath(out, {
        name: `${row.name.replace(/\.[^.]+$/, '')} — ${labels[input.op] || 'Edited'}.${outExt}`,
        kind: 'image', projectId: input.projectId || row.project_id || null, folderId: row.folder_id || null, ownerId: job.user_id,
        tags: [...parseJson(row.tags, []), 'edited', input.op], source: 'image-tools', ext: outExt,
        meta: { ...(input.params || {}), derivedFrom: row.id, operation: input.op, ...dims },
      });
      try { unlinkSync(out); } catch {}
      return { asset, assets: [asset] };
    }
    case 'motion_video': {
      const aspect = input.aspect || '16:9';
      const width = aspect === '9:16' ? 720 : aspect === '1:1' ? 960 : 1280;
      const height = aspect === '9:16' ? 1280 : aspect === '1:1' ? 960 : 720;
      const out = join(OUTPUT_DIR, `motion_${uid()}.mp4`);
      const res = await generateMotionVideo({ prompt: input.prompt, style: input.style || 'Cinematic', duration: Number(input.duration || 6), motion: input.motion || 'zoom-in', aspect, width, height, seed: input.seed || Date.now(), title: input.title }, out, (p) => setProgress(5 + p * 0.85));
      setProgress(90);
      const asset = await createAssetFromPath(out, {
        name: `${(input.title || input.prompt || 'Motion scene').split(/\s+/).slice(0, 5).join(' ')} — ${input.style || 'Cinematic'} motion.mp4`,
        kind: 'video', mime: 'video/mp4', ext: 'mp4', projectId: input.projectId || null, ownerId: job.user_id,
        tags: ['generated', 'motion-engine', 'procedural'], source: 'motion-engine', meta: { prompt: input.prompt, style: input.style || 'Cinematic', motion: input.motion || 'zoom-in', engine: 'MODUS Motion Engine (procedural)', duration: res.duration, aspect },
      });
      try { unlinkSync(out); } catch {}
      return { asset, assets: [asset], engine: 'MODUS Motion Engine (procedural)' };
    }
    case 'music_video_render': {
      const audioRow = assetRow(input.audioAssetId);
      if (!audioRow) throw new Error('Audio asset not found for the music video.');
      const W = Number(input.width || (input.aspect === '9:16' ? 720 : input.aspect === '1:1' ? 960 : 1280));
      const H = Number(input.height || (input.aspect === '9:16' ? 1280 : input.aspect === '1:1' ? 960 : 720));
      const scenes: { imagePath?: string; videoPath?: string; start?: number; duration: number; motion?: string }[] = [];
      const rawScenes: any[] = Array.isArray(input.scenes) ? input.scenes : [];
      if (!rawScenes.length) throw new Error('No scenes in the storyboard.');
      const clipDurCache = new Map<string, number>();
      let clipScenes = 0;
      for (let i = 0; i < rawScenes.length; i++) {
        const s = rawScenes[i] || {};
        if (s.kind === 'video' || s.videoAssetId) {
          // Source clip segment for AMV / GMV edits: keep its in-point and slot length; never reuse footage.
          const a = assetRow(String(s.videoAssetId || ''));
          if (!a || a.kind !== 'video' || !existsSync(a.path)) throw new Error(`Video clip for scene ${i + 1} was not found in the library.`);
          let clipDur = clipDurCache.get(a.id);
          if (clipDur === undefined) { const ci = await probeMedia(a.path); clipDur = Number(ci.duration) || 0; clipDurCache.set(a.id, clipDur); }
          const start = Math.max(0, Math.min(Number(s.start || 0) || 0, clipDur > 0.2 ? clipDur - 0.2 : 0));
          const want = Math.max(0.2, Number(s.duration) || 2);
          const dur = Math.max(0.2, clipDur > 0 ? Math.min(want, clipDur - start) : want);
          scenes.push({ videoPath: a.path, start, duration: dur, motion: s.motion });
          clipScenes++;
        } else {
          let imgPath = '';
          if (s.assetId) {
            const a = assetRow(s.assetId);
            if (a?.kind === 'image' && existsSync(a.path)) imgPath = a.path;
          }
          if (!imgPath) {
            imgPath = join(TMP_DIR, `mvscene_${uid()}.png`);
            await generateProceduralImage({ prompt: s.prompt || input.prompt || 'cinematic scene', style: s.style || input.style || 'Cinematic', width: 1280, height: Math.round(1280 * H / W), seed: s.seed || `${input.seed || 1}-${i}`, showTitle: false, format: 'png' }, imgPath);
          }
          scenes.push({ imagePath: imgPath, duration: Number(s.duration || 3), motion: s.motion });
        }
        setProgress(((i + 1) / rawScenes.length) * 15);
      }
      const targetDuration = Number(input.targetDuration) > 0.5 ? Number(input.targetDuration) : null;
      const out = join(OUTPUT_DIR, `musicvideo_${uid()}.mp4`);
      const res = await assembleMontage({ scenes, audioPath: audioRow.path, width: W, height: H, mode: input.mode || 'cinematic', title: input.title || 'MODUS Music Video', lyrics: input.lyrics || [], transition: Number(input.transition ?? 0.4), targetDuration, onProgress: (p) => setProgress(15 + p * 0.72) }, out);
      setProgress(92);
      const asset = await createAssetFromPath(out, {
        name: `${input.title || 'Music Video'} — ${String(input.mode || 'cinematic').toUpperCase()} mix.mp4`,
        kind: 'video', mime: 'video/mp4', ext: 'mp4', projectId: input.projectId || null, ownerId: job.user_id,
        tags: ['music-video', String(input.mode || 'cinematic'), 'rendered'], source: 'music-video-studio',
        meta: { duration: res.duration, width: W, height: H, bpm: input.bpm || null, mode: input.mode, audioAssetId: input.audioAssetId, sceneCount: scenes.length, clipScenes, targetDuration, beatSync: input.beatSync !== false, engine: `MODUS Music Video Assembler (FFmpeg)${clipScenes ? ' · clip edit' : ''}`, cutPoints: input.cutPoints || null },
      });
      try { unlinkSync(out); } catch {}
      return { asset, assets: [asset], duration: res.duration };
    }
    case 'timeline_render': {
      const W = Math.max(256, Number(input.width || 1280));
      const H = Math.max(256, Number(input.height || 720));
      const fps = Number(input.fps || 30);
      const fmt = ['mp4', 'webm', 'mov'].includes(input.format) ? input.format : 'mp4';
      const clips: any[] = [];
      for (const c of input.clips || []) {
        const row = assetRow(c.assetId);
        if (!row) continue;
        if (row.kind === 'subtitle' || row.kind === 'other') continue;
        const kind = row.kind === 'audio' ? 'audio' : row.kind === 'image' || row.kind === 'gif' ? 'image' : 'video';
        if (kind === 'audio' && c.track === 0) c.track = 2;
        clips.push({ ...c, kind, assetPath: row.path });
      }
      const out = join(OUTPUT_DIR, `timeline_${uid()}.${fmt}`);
      const res = await renderTimeline({ width: W, height: H, fps, clips, texts: Array.isArray(input.texts) ? input.texts : [], format: fmt, crf: Number(input.crf || 20), onProgress: (p) => setProgress(3 + p * 0.88) }, out);
      setProgress(93);
      const asset = await createAssetFromPath(out, {
        name: `${input.name || 'Timeline export'}.${fmt}`, kind: 'video', mime: fmt === 'webm' ? 'video/webm' : fmt === 'mov' ? 'video/quicktime' : 'video/mp4', ext: fmt,
        projectId: input.projectId || null, ownerId: job.user_id, tags: ['timeline', 'export', fmt], source: 'video-editor',
        meta: { duration: res.duration, width: W, height: H, fps, format: fmt, crf: Number(input.crf || 20), clipCount: clips.length, engine: 'MODUS Timeline Renderer (FFmpeg)' },
      });
      try { unlinkSync(out); } catch {}
      return { asset, assets: [asset], duration: res.duration, width: W, height: H, fps };
    }
    case 'videopro_render': {
      const spec = input.spec && typeof input.spec === 'object' ? { ...input.spec } : null;
      if (!spec) throw new Error('The Video Studio project payload is missing.');
      const fmt = ['mp4', 'mov', 'webm', 'gif', 'wav', 'mp3'].includes(spec.format) ? spec.format : 'mp4';
      spec.format = fmt;
      const assetPaths: Record<string, string> = {};
      const missing: string[] = [];
      const collect = (s: any) => { for (const c of s.clips || []) { if (c && c.assetId && !['title', 'shape', 'nested'].includes(c.kind)) { if (!assetPaths[c.assetId]) { const row = assetRow(c.assetId); if (row?.path && existsSync(row.path)) assetPaths[c.assetId] = row.path; else missing.push(c.name || c.assetId); } } } };
      collect(spec);
      for (const pc of Object.values(spec.precomps || {}) as any[]) collect(pc);
      if (missing.length) throw new Error(`Media is offline: ${[...new Set(missing)].slice(0, 5).join(', ')}. Relink the media in the Project panel before export.`);
      spec.assetPaths = assetPaths;
      const out = join(OUTPUT_DIR, `videopro_${uid()}.${fmt}`);
      const res = await renderVideoProject(spec, out, (p) => setProgress(3 + p * 0.88));
      setProgress(93);
      const isAudio = fmt === 'wav' || fmt === 'mp3';
      const kind = isAudio ? 'audio' : fmt === 'gif' ? 'gif' : 'video';
      const mime = fmt === 'webm' ? 'video/webm' : fmt === 'mov' ? 'video/quicktime' : fmt === 'gif' ? 'image/gif' : fmt === 'wav' ? 'audio/wav' : fmt === 'mp3' ? 'audio/mpeg' : 'video/mp4';
      const sourceName = String(input.name || spec.name || 'Video Studio export').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 90) || 'Video Studio export';
      const fileName = input.autoName === false && input.fileName ? `${String(input.fileName).replace(/[\\/:*?"<>|]+/g, '-')}.${fmt}` : `${sourceName}.${fmt}`;
      const asset = await createAssetFromPath(out, {
        name: fileName, kind, mime, ext: fmt, projectId: input.projectId || spec.projectId || null, folderId: input.folderId || null, ownerId: job.user_id,
        tags: ['video-studio-pro', 'export', fmt, ...(spec.presetName ? [String(spec.presetName)] : [])], source: 'video-studio-pro',
        meta: { duration: res.duration, width: res.width, height: res.height, fps: res.fps, format: fmt, hasAudio: res.hasAudio, encoder: spec.encoder || spec.codec || null, crf: spec.crf ?? null, bitrate: spec.videoBitrate || null, audioBitrate: spec.audioBitrate || null, clipCount: (spec.clips || []).length, trackCount: (spec.tracks || []).length, engine: 'MODUS Video Studio Pro Renderer (FFmpeg)', preset: spec.presetName || null },
      });
      // Copy the finished render to the export folder chosen in Settings, when set.
      let exportedTo: string | undefined;
      let exportError: string | undefined;
      try {
        const exportDir = String(getSetting('export_path', '') || '').trim();
        if (exportDir) {
          mkdirSync(exportDir, { recursive: true });
          let target = join(exportDir, fileName);
          if (existsSync(target)) {
            const ext = extname(fileName);
            const stem = fileName.slice(0, fileName.length - ext.length) || 'export';
            target = join(exportDir, `${stem} (${Date.now()})${ext}`);
          }
          copyFileSync(out, target);
          exportedTo = target;
        }
      } catch (e: any) {
        exportError = String(e?.message || 'Could not copy the file to the export folder.');
      }
      try { unlinkSync(out); } catch {}
      return { asset, assets: [asset], duration: res.duration, width: res.width, height: res.height, fps: res.fps, format: fmt, hasAudio: res.hasAudio, ...(exportedTo ? { exportedTo } : {}), ...(exportError ? { exportError } : {}) };
    }
    case 'audio_fx': {
      const row = assetRow(input.assetId);
      if (!row) throw new Error('Audio asset not found');
      const fmt = ['wav', 'mp3', 'flac', 'ogg'].includes(input.format) ? input.format : ['wav', 'mp3', 'flac', 'ogg'].includes(row.ext) ? row.ext : 'wav';
      const out = join(OUTPUT_DIR, `audio_${uid()}.${fmt}`);
      await processAudio(row.path, input.op, { ...(input.params || {}), format: fmt }, out, (p) => setProgress(5 + p * 0.85));
      setProgress(92);
      const opLabels: Record<string, string> = { trim: 'Trimmed', normalize: 'Normalized', denoise: 'Denoised', voice: 'Voice focus', speed: 'Speed change', pitch: 'Pitch shift', reverb: 'Reverb', tone: 'Tone shaped', compressor: 'Compressed', reverse: 'Reversed', fade: 'Faded', stereo: 'Widened', mute: 'Muted', eq3: 'EQ shaped', filter: 'Filtered', chorus: 'Chorus', delay: 'Echo / delay', flanger: 'Flanger', phaser: 'Phaser', limiter: 'Limited', gain: 'Gain adjusted', karaoke: 'Vocal reduced', mono: 'Mono mix', silence: 'Silence added', master: 'Mastered', chain: 'FX rack' };
      const asset = await createAssetFromPath(out, {
        name: `${row.name.replace(/\.[^.]+$/, '')} — ${opLabels[input.op] || input.op}.${fmt}`, kind: 'audio', ext: fmt, folderId: row.folder_id, projectId: input.projectId || row.project_id || null, ownerId: job.user_id,
        tags: [...parseJson(row.tags, []), 'audio-fx', input.op], source: 'audio-editor', meta: { ...(input.params || {}), derivedFrom: row.id, operation: input.op, engine: 'FFmpeg audio filters' },
      });
      try { unlinkSync(out); } catch {}
      return { asset, assets: [asset] };
    }
    case 'audio_sfx': {
      const preset = String(input.preset || 'whoosh');
      const dur = Number(input.duration || 2);
      const out = join(OUTPUT_DIR, `sfx_${uid()}.mp3`);
      await generateSfx(preset, dur, out);
      setProgress(90);
      const asset = await createAssetFromPath(out, {
        name: `SFX — ${preset} (${dur}s).mp3`, kind: 'audio', ext: 'mp3', projectId: input.projectId || null, folderId: input.folderId || null, ownerId: job.user_id,
        tags: ['sfx', 'generated', preset], source: 'sfx-generator', meta: { preset, duration: dur, engine: 'FFmpeg synthesis' },
      });
      try { unlinkSync(out); } catch {}
      return { asset, assets: [asset] };
    }
    case 'gif': {
      const row = assetRow(input.assetId);
      if (!row) throw new Error('Source asset not found');
      const out = join(OUTPUT_DIR, `gif_${uid()}.gif`);
      await makeGif(row.path, { fps: Number(input.fps || 14), width: Number(input.width || 560), start: Number(input.start || 0), duration: Number(input.duration || 0), loop: Number(input.loop ?? 0), reverse: Boolean(input.reverse), boomerang: Boolean(input.boomerang), speed: Number(input.speed || 1) }, out, (p) => setProgress(5 + p * 0.85));
      setProgress(92);
      const asset = await createAssetFromPath(out, {
        name: `${row.name.replace(/\.[^.]+$/, '')} — ${input.boomerang ? 'boomerang' : input.reverse ? 'reverse' : 'clip'}.gif`, kind: 'gif', ext: 'gif',
        projectId: input.projectId || row.project_id || null, folderId: row.folder_id || null, ownerId: job.user_id, tags: [...parseJson(row.tags, []), 'gif', 'generated'], source: 'gif-studio',
        meta: { derivedFrom: row.id, fps: Number(input.fps || 14), width: Number(input.width || 560), loop: Number(input.loop ?? 0), boomerang: Boolean(input.boomerang), reverse: Boolean(input.reverse), engine: 'FFmpeg palettegen' },
      });
      try { unlinkSync(out); } catch {}
      return { asset, assets: [asset] };
    }
    case 'convert': {
      const row = assetRow(input.assetId);
      if (!row) throw new Error('Source asset not found');
      const fmt = String(input.target || 'mp4').toLowerCase().replace('.', '');
      const out = join(OUTPUT_DIR, `conv_${uid()}.${fmt}`);
      const srcForConv = input.op === 'extract_audio' ? await (async () => {
        const wav = join(TMP_DIR, `extract_${uid()}.wav`);
        await extractAudio(row.path, wav);
        return wav;
      })() : row.path;
      await convertMedia(srcForConv, fmt, input.params || {}, out, (p) => setProgress(5 + p * 0.85));
      setProgress(92);
      const cls = mediaClass(fmt);
      const kind = cls === 'subtitle' ? 'subtitle' : cls;
      const { createAssetFromPath: cap } = await import('./storage');
      const asset = await cap(out, {
        name: `${row.name.replace(/\.[^.]+$/, '')}.${fmt}`, kind, ext: fmt, projectId: input.projectId || row.project_id || null, folderId: row.folder_id || null, ownerId: job.user_id,
        tags: [...parseJson(row.tags, []), 'converted', fmt], source: 'converter',
        meta: { derivedFrom: row.id, target: fmt, engine: 'FFmpeg / Sharp', ...(input.params || {}) },
      });
      try { unlinkSync(out); } catch {}
      return { asset, assets: [asset] };
    }
    case 'caption_burn': {
      const row = assetRow(input.videoAssetId);
      if (!row) throw new Error('Video asset not found');
      const info = await probeMedia(row.path);
      const W = Number(input.width || info.width || 1280);
      const H = Number(input.height || info.height || 720);
      const out = join(OUTPUT_DIR, `captioned_${uid()}.mp4`);
      await burnSubtitles(row.path, input.cues || [], input.style || {}, W, H, out, info.duration || 0, (p) => setProgress(5 + p * 0.85));
      setProgress(92);
      const asset = await createAssetFromPath(out, {
        name: `${row.name.replace(/\.[^.]+$/, '')} — captioned.mp4`, kind: 'video', ext: 'mp4', projectId: input.projectId || row.project_id || null, ownerId: job.user_id,
        tags: ['captions', 'burned-in'], source: 'caption-studio',
        meta: { derivedFrom: row.id, width: W, height: H, duration: info.duration, cueCount: (input.cues || []).length, captionStyle: input.style || {}, engine: 'FFmpeg libass' },
      });
      try { unlinkSync(out); } catch {}
      return { asset, assets: [asset] };
    }
    case 'clip_export': {
      const row = assetRow(input.assetId);
      if (!row) throw new Error('Source video not found');
      const aspect = String(input.aspect || '9:16');
      const sizeMap: Record<string, [number, number]> = { '9:16': [1080, 1920], '16:9': [1920, 1080], '1:1': [1080, 1080], '4:5': [1080, 1350] };
      let W = sizeMap[aspect]?.[0] || 1080, H = sizeMap[aspect]?.[1] || 1920;
      if (input.width && input.height) {
        const cw = Math.round(Number(input.width) / 2) * 2, ch = Math.round(Number(input.height) / 2) * 2;
        if (cw >= 240 && ch >= 240 && cw <= 3840 && ch <= 3840) { W = cw; H = ch; }
        else throw new Error('Custom width and height must be even numbers from 240 to 3840.');
      }
      const start = Math.max(0, Number(input.start || 0));
      const end = Math.max(start + 0.4, Number(input.end || 0));
      const dur = Math.max(0.4, end - start);
      const out = join(OUTPUT_DIR, `clip_${uid()}.mp4`);
      const layout = normalizeClipLayout(input.layout);
      const template = normalizeClipTemplate(input.template);
      const audioLevel = input.audioLevel !== false;
      const denoise = Boolean(input.denoise);
      const wantCaptions = Boolean(input.captions);
      const captionStyleKey = String(input.captionStyle || 'bold');
      const captionStyle = CLIP_CAPTION_STYLES[captionStyleKey] || CLIP_CAPTION_STYLES.bold;
      let captionCues = 0;
      if (wantCaptions) {
        const wurl = getSetting('whisper_url');
        if (!wurl) throw new Error('Burn captions needs a Whisper endpoint. Add a local Whisper-compatible server in Settings → Connectors, or turn off Burn captions for this export.');
        const transcript = await getClipTranscript(row);
        const cues = buildClipCaptionCues(transcript, start, end, { profanity: ['keep', 'mask', 'remove'].includes(String(input.profanity)) ? input.profanity : 'mask', wordsPerCue: Number(input.wordsPerCue) || 4 });
        if (!cues.length) throw new Error('No speech captions were found in this clip range. The clip may have no transcribed speech, or Whisper is off. Turn off Burn captions or pick a clip with speech.');
        captionCues = cues.length;
        const rawOut = join(TMP_DIR, `clipraw_${uid()}.mp4`);
        try {
          await renderClip(row.path, start, end, { width: W, height: H, layout, template, audio: { level: audioLevel, denoise } }, rawOut, (p) => setProgress(5 + p * 0.55));
          setProgress(62);
          await burnSubtitles(rawOut, cues, captionStyle, W, H, out, dur, (p) => setProgress(63 + p * 0.28));
        } finally {
          try { unlinkSync(rawOut); } catch {}
        }
      } else {
        await renderClip(row.path, start, end, { width: W, height: H, layout, template, audio: { level: audioLevel, denoise } }, out, (p) => setProgress(5 + p * 0.85));
      }
      setProgress(92);
      const tag = aspect.replace(':', 'x');
      const asset = await createAssetFromPath(out, {
        name: `${input.title || row.name.replace(/\.[^.]+$/, '')} — ${tag}.mp4`, kind: 'video', ext: 'mp4', projectId: input.projectId || row.project_id || null, ownerId: job.user_id,
        tags: ['clip', 'short-form', tag, ...(template !== 'clean' ? [template] : []), ...(wantCaptions ? ['captions'] : [])], source: 'clip-studio',
        meta: {
          derivedFrom: row.id, start, end, aspect, width: W, height: H, template, layout,
          engine: 'FFmpeg clip renderer', audio: { level: audioLevel, denoise },
          captions: { burned: wantCaptions, cues: captionCues, style: wantCaptions ? captionStyleKey : null },
        },
      });
      if (input.clipId) {
        try { db.query("UPDATE clips SET exported_asset_id = ?, export_status = 'exported' WHERE id = ?").run(asset.id, String(input.clipId)); } catch { /* clip may have been deleted */ }
      }
      try { unlinkSync(out); } catch {}
      return { asset, assets: [asset], captions: { burned: wantCaptions, cues: captionCues, style: wantCaptions ? captionStyleKey : null }, audio: { level: audioLevel, denoise } };
    }
    case 'music_ai_generate': {
      return await musicGenerateJob(input, job, setProgress);
    }
    case 'music_ai_stems': {
      if (!input.assetId) throw new Error('Missing source audio asset.');
      const row = assetRow(String(input.assetId));
      if (!row) throw new Error('Source audio asset not found.');
      if (row.kind !== 'audio') throw new Error('Stem separation needs an audio asset.');
      return await musicStemsJob(input, job, setProgress);
    }
    case 'workflow': {
      const { executeWorkflowRun } = await import('./workflows');
      return await executeWorkflowRun(input.workflowId, input.runId, job.user_id, (p) => setProgress(p));
    }
    default:
      throw new Error(`Unknown job type: ${type}`);
  }
}

export function getJobOutputAsset(job: JobRow | null): any | null {
  if (!job) return null;
  const out = parseJson<any>(job.output, {});
  return out.asset || null;
}
