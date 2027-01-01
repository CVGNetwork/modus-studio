import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { db, now, uid, json, parseJson, assetRow, OUTPUT_DIR, TMP_DIR } from './db';
import { createAssetFromPath } from './storage';
import {
  generateProceduralImage, imageOp, generateMotionVideo, processAudio, generateSfx, makeGif, convertMedia, extractAudio, mediaClass, probeMedia,
} from './media';

export type WFNode = { id: string; type: string; title?: string; x: number; y: number; config?: Record<string, any> };
export type WFEdge = { id?: string; from: string; to: string };

export const WORKFLOW_NODE_TYPES = [
  { type: 'input', label: 'Asset input', group: 'Source', needsInput: false, outputs: 'asset', desc: 'Starts the flow with an asset from the library.' },
  { type: 'generate_image', label: 'Generate image', group: 'Create', needsInput: false, outputs: 'image', desc: 'Renders a new image with the local procedural engine.' },
  { type: 'motion_video', label: 'Motion scene', group: 'Create', needsInput: false, outputs: 'video', desc: 'Renders a short animated video from a prompt.' },
  { type: 'upscale', label: 'Upscale image', group: 'Image', needsInput: true, outputs: 'image', desc: 'Lanczos upscale + sharpen (1.5x–4x).' },
  { type: 'convert', label: 'Convert media', group: 'Utility', needsInput: true, outputs: 'asset', desc: 'Convert video, audio, image or subtitle formats.' },
  { type: 'gif', label: 'Make GIF', group: 'Utility', needsInput: true, outputs: 'gif', desc: 'Palette-optimized GIF from video/image.' },
  { type: 'audio_fx', label: 'Audio effect', group: 'Audio', needsInput: true, outputs: 'audio', desc: 'Clean, normalize, pitch, speed or shape audio.' },
  { type: 'sfx', label: 'Generate SFX', group: 'Audio', needsInput: false, outputs: 'audio', desc: 'Synthesize whoosh, riser, impact, drone and more.' },
  { type: 'condition', label: 'Condition', group: 'Logic', needsInput: true, outputs: 'asset', desc: 'Continue only when the input matches a media kind.' },
  { type: 'export', label: 'Publish to library', group: 'Output', needsInput: true, outputs: 'asset', desc: 'Marks the final asset and ends the flow.' },
];

export const WORKFLOW_TEMPLATES: { name: string; description: string; nodes: WFNode[]; edges: WFEdge[] }[] = [
  {
    name: 'Concept art → upscale → WebP',
    description: 'Generate a poster image, upscale it 2x and export an optimized WebP.',
    nodes: [
      { id: 'n1', type: 'generate_image', title: 'Generate key art', x: 60, y: 150, config: { prompt: 'Post-apocalyptic ranger overlooking a ruined neon city, dust and embers', style: 'Wasteland', seed: '42', width: 1024, height: 1024, format: 'png' } },
      { id: 'n2', type: 'upscale', title: 'Upscale 2x', x: 380, y: 150, config: { factor: 2 } },
      { id: 'n3', type: 'convert', title: 'Export WebP', x: 700, y: 150, config: { target: 'webp', params: { quality: 88 } } },
      { id: 'n4', type: 'export', title: 'Library output', x: 1020, y: 150, config: {} },
    ],
    edges: [{ from: 'n1', to: 'n2' }, { from: 'n2', to: 'n3' }, { from: 'n3', to: 'n4' }],
  },
  {
    name: 'Prompt → motion scene → GIF',
    description: 'Create a 4 second motion scene and turn it into a looping GIF.',
    nodes: [
      { id: 'n1', type: 'motion_video', title: 'Motion scene', x: 60, y: 150, config: { prompt: 'Neon ranger walking through rainy cyberpunk alley', style: 'Neon Noir', duration: 4, aspect: '16:9', motion: 'zoom-in' } },
      { id: 'n2', type: 'gif', title: 'Loop as GIF', x: 420, y: 150, config: { fps: 12, width: 480, boomerang: false, reverse: false } },
      { id: 'n3', type: 'export', title: 'Library output', x: 760, y: 150, config: {} },
    ],
    edges: [{ from: 'n1', to: 'n2' }, { from: 'n2', to: 'n3' }],
  },
  {
    name: 'Voice cleanup → MP3',
    description: 'Start from any audio asset, apply voice focus and loudness normalization, then convert to MP3.',
    nodes: [
      { id: 'n1', type: 'input', title: 'Audio input', x: 60, y: 150, config: { assetId: '' } },
      { id: 'n2', type: 'condition', title: 'Must be audio', x: 360, y: 150, config: { kind: 'audio' } },
      { id: 'n3', type: 'audio_fx', title: 'Voice cleanup', x: 660, y: 150, config: { op: 'voice', params: {} } },
      { id: 'n4', type: 'convert', title: 'Export MP3', x: 960, y: 150, config: { target: 'mp3', params: {} } },
    ],
    edges: [{ from: 'n1', to: 'n2' }, { from: 'n2', to: 'n3' }, { from: 'n3', to: 'n4' }],
  },
  {
    name: 'SFX riser → audio clean → WAV',
    description: 'Synthesize a riser sound effect, normalize it and export WAV.',
    nodes: [
      { id: 'n1', type: 'sfx', title: 'Synth riser', x: 60, y: 150, config: { preset: 'riser', duration: 2.5 } },
      { id: 'n2', type: 'audio_fx', title: 'Normalize', x: 400, y: 150, config: { op: 'normalize', params: {} } },
      { id: 'n3', type: 'convert', title: 'Export WAV', x: 720, y: 150, config: { target: 'wav', params: {} } },
    ],
    edges: [{ from: 'n1', to: 'n2' }, { from: 'n2', to: 'n3' }],
  },
];

function topoOrder(nodes: WFNode[], edges: WFEdge[]): WFNode[] {
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  nodes.forEach((n) => {
    incoming.set(n.id, []);
    outgoing.set(n.id, []);
  });
  edges.forEach((e) => {
    if (incoming.has(e.to) && outgoing.has(e.from)) {
      incoming.get(e.to)!.push(e.from);
      outgoing.get(e.from)!.push(e.to);
    }
  });
  const indeg = new Map<string, number>();
  nodes.forEach((n) => indeg.set(n.id, incoming.get(n.id)!.length));
  const q = nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  const order: WFNode[] = [];
  while (q.length) {
    const id = q.shift()!;
    order.push(nodes.find((n) => n.id === id)!);
    for (const to of outgoing.get(id) || []) {
      indeg.set(to, (indeg.get(to) || 0) - 1);
      if (indeg.get(to) === 0) q.push(to);
    }
  }
  if (order.length !== nodes.length) throw new Error('The workflow contains a cycle. Remove the loop before running it.');
  return order.filter(Boolean);
}

export async function executeWorkflowRun(workflowId: string, runId: string, userId: string | null, onProgress?: (pct: number) => void): Promise<any> {
  const wf = db.query('SELECT * FROM workflows WHERE id = ?').get(workflowId) as any;
  if (!wf) throw new Error('Workflow not found');
  if (!runId) runId = uid('run_');
  const existing = db.query('SELECT * FROM workflow_runs WHERE id = ?').get(runId);
  if (!existing) db.query('INSERT INTO workflow_runs (id, workflow_id, status, log, user_id, started_at) VALUES (?, ?, ?, ?, ?, ?)').run(runId, workflowId, 'running', '[]', userId, now());
  else db.query("UPDATE workflow_runs SET status = 'running', started_at = ?, log = '[]' WHERE id = ?").run(now(), runId);
  const nodes: WFNode[] = parseJson(wf.nodes, []);
  const edges: WFEdge[] = parseJson(wf.edges, []);
  const log: any[] = [];
  try {
    const order = topoOrder(nodes, edges);
    const incoming = new Map<string, string[]>();
    edges.forEach((e) => {
      if (!incoming.has(e.to)) incoming.set(e.to, []);
      incoming.get(e.to)!.push(e.from);
    });
    const outputs = new Map<string, any>();
    let stopped = false;
    const saveLog = () => db.query('UPDATE workflow_runs SET log = ? WHERE id = ?').run(json(log), runId);
    for (let idx = 0; idx < order.length; idx++) {
      const node = order[idx];
      const startedAt = now();
      if (stopped) {
        log.push({ nodeId: node.id, title: node.title || node.type, status: 'skipped', startedAt, finishedAt: now(), message: 'Skipped after condition stopped the flow.' });
        continue;
      }
      const upIds = incoming.get(node.id) || [];
      const inputAsset = upIds.length ? outputs.get(upIds[0]) : null;
      const cfg = node.config || {};
      try {
        const res = await runNode(node, cfg, inputAsset, { userId, workflowId });
        if (res.stop) {
          stopped = true;
          log.push({ nodeId: node.id, title: node.title || node.type, status: 'stopped', startedAt, finishedAt: now(), message: res.message });
          saveLog();
          continue;
        }
        outputs.set(node.id, res.asset);
        log.push({ nodeId: node.id, title: node.title || node.type, status: 'done', startedAt, finishedAt: now(), message: res.message, asset: res.asset });
      } catch (e: any) {
        log.push({ nodeId: node.id, title: node.title || node.type, status: 'failed', startedAt, finishedAt: now(), message: String(e?.message || e) });
        saveLog();
        throw new Error(`Step "${node.title || node.type}" failed: ${e?.message || e}`);
      }
      saveLog();
      onProgress?.(Math.round(((idx + 1) / order.length) * 92));
    }
    const finalAssets = log.filter((l) => l.status === 'done' && l.asset).map((l) => l.asset);
    const primary = finalAssets[finalAssets.length - 1] || null;
    const status = 'done';
    db.query('UPDATE workflow_runs SET status = ?, log = ?, finished_at = ? WHERE id = ?').run(status, json(log), now(), runId);
    db.query('UPDATE workflows SET last_run = ? WHERE id = ?').run(now(), workflowId);
    return { runId, status, stopped, log, asset: primary, assets: finalAssets };
  } catch (e: any) {
    db.query("UPDATE workflow_runs SET status = 'failed', log = ?, finished_at = ? WHERE id = ?").run(json(log), now(), runId);
    throw e;
  }
}

async function runNode(node: WFNode, cfg: any, inputAsset: any, ctx: { userId: string | null; workflowId: string }): Promise<{ asset?: any; stop?: boolean; message: string }> {
  const need = (kind?: string) => {
    if (!inputAsset) throw new Error('No input asset connected to this step. Connect a source node first.');
    const row = assetRow(inputAsset.id);
    if (!row) throw new Error('The connected asset no longer exists in the library.');
    if (kind && row.kind !== kind) throw new Error(`This step needs a ${kind} asset, but received ${row.kind}.`);
    return { ...row, tags: parseJson(row.tags, []) };
  };
  const projectId = cfg.projectId || inputAsset?.project_id || null;
  const temp = (ext: string) => join(OUTPUT_DIR, `wf_${uid()}.${ext}`);
  const finish = async (src: string, opts: any) => {
    const asset = await createAssetFromPath(src, opts);
    try { if (src !== asset.path) unlinkSync(src); } catch {}
    return asset;
  };
  switch (node.type) {
    case 'input': {
      if (!cfg.assetId) throw new Error('Choose an asset in the input node settings.');
      const row = assetRow(cfg.assetId);
      if (!row) throw new Error('The selected input asset no longer exists.');
      const asset = { id: row.id, name: row.name, kind: row.kind, ext: row.ext, project_id: row.project_id, path: row.path };
      return { asset, message: `Using "${row.name}" (${row.kind}).` };
    }
    case 'generate_image': {
      if (!cfg.prompt?.trim()) throw new Error('Add a prompt to the image node.');
      const ext = cfg.format || 'png';
      const out = temp(ext);
      const width = Number(cfg.width || 1024), height = Number(cfg.height || 1024);
      await generateProceduralImage({ prompt: cfg.prompt, style: cfg.style || 'Cinematic', width, height, seed: cfg.seed || Math.floor(Math.random() * 999999), format: ext, showTitle: cfg.showTitle !== false }, out);
      const asset = await finish(out, { name: `${node.title || 'Workflow image'} — ${String(cfg.prompt).split(/\s+/).slice(0, 4).join(' ')}.${ext}`, kind: 'image', ext, ownerId: ctx.userId, source: 'workflow', tags: ['workflow', 'generated', 'procedural-engine'], meta: { prompt: cfg.prompt, style: cfg.style || 'Cinematic', engine: 'procedural', workflowId: ctx.workflowId } });
      return { asset, message: `Generated ${width}×${height} image with the procedural engine.` };
    }
    case 'upscale': {
      const a = need('image');
      const factor = Math.max(1.5, Math.min(4, Number(cfg.factor || 2)));
      const out = temp('png');
      await imageOp(a.path, 'upscale', { factor, format: 'png' }, out);
      const asset = await finish(out, { name: `${a.name.replace(/\.[^.]+$/, '')} — ${factor}x.png`, kind: 'image', ext: 'png', ownerId: ctx.userId, source: 'workflow', tags: [...(a.tags || []), 'workflow', 'upscaled'], meta: { derivedFrom: a.id, factor, engine: 'Sharp Lanczos3' } });
      return { asset, message: `Upscaled ${factor}x.` };
    }
    case 'convert': {
      if (!inputAsset) throw new Error('Connect an asset to convert.');
      const target = String(cfg.target || 'webp').toLowerCase();
      const a = assetRow(inputAsset.id);
      if (!a) throw new Error('Input asset not found.');
      const targetCls = mediaClass(target);
      const srcCls = mediaClass(a.ext || a.path);
      if ((srcCls === 'video' || srcCls === 'gif') && targetCls === 'audio') {
        const wav = temp('wav');
        await extractAudio(a.path, wav);
        const out = temp(target);
        await convertMedia(wav, target, cfg.params || {}, out);
        try { unlinkSync(wav); } catch {}
        const asset = await finish(out, { name: `${a.name.replace(/\.[^.]+$/, '')}.${target}`, kind: 'audio', ext: target, ownerId: ctx.userId, source: 'workflow', tags: [...(a.tags || []), 'workflow', 'converted'], meta: { derivedFrom: a.id, target, engine: 'FFmpeg' } });
        return { asset, message: `Converted to .${target}.` };
      }
      if (srcCls === 'image' && targetCls === 'image') {
        const out = temp(target);
        await imageOp(a.path, 'convert', { ...(cfg.params || {}), format: target === 'jpg' ? 'jpeg' : target }, out);
        const asset = await finish(out, { name: `${a.name.replace(/\.[^.]+$/, '')}.${target}`, kind: 'image', ext: target, ownerId: ctx.userId, source: 'workflow', tags: [...(a.tags || []), 'workflow', 'converted'], meta: { derivedFrom: a.id, target, engine: 'Sharp' } });
        return { asset, message: `Converted to .${target}.` };
      }
      if (srcCls === 'image' && targetCls === 'video') throw new Error('Converting a still image to video needs the Motion scene node.');
      const out = temp(target);
      await convertMedia(a.path, target, cfg.params || {}, out);
      const kind = targetCls === 'subtitle' ? 'subtitle' : targetCls;
      const asset = await finish(out, { name: `${a.name.replace(/\.[^.]+$/, '')}.${target}`, kind, ext: target, ownerId: ctx.userId, source: 'workflow', tags: [...(a.tags || []), 'workflow', 'converted'], meta: { derivedFrom: a.id, target, engine: 'FFmpeg / Sharp' } });
      return { asset, message: `Converted to .${target}.` };
    }
    case 'gif': {
      const a = need();
      if (!['video', 'image', 'gif'].includes(a.kind)) throw new Error('GIF step needs a video, image or GIF input.');
      const out = temp('gif');
      await makeGif(a.path, { fps: Number(cfg.fps || 14), width: Number(cfg.width || 560), boomerang: Boolean(cfg.boomerang), reverse: Boolean(cfg.reverse), loop: Number(cfg.loop ?? 0) }, out);
      const asset = await finish(out, { name: `${a.name.replace(/\.[^.]+$/, '')} — workflow.gif`, kind: 'gif', ext: 'gif', ownerId: ctx.userId, source: 'workflow', tags: ['workflow', 'gif'], meta: { derivedFrom: a.id, fps: Number(cfg.fps || 14), engine: 'FFmpeg palettegen' } });
      return { asset, message: `Created GIF (${cfg.fps || 14} fps, ${cfg.width || 560}px).` };
    }
    case 'audio_fx': {
      const a = need('audio');
      const op = cfg.op || 'normalize';
      const fmt = a.ext === 'wav' || a.ext === 'flac' || a.ext === 'mp3' || a.ext === 'ogg' ? a.ext : 'wav';
      const out = temp(fmt);
      await processAudio(a.path, op, { ...(cfg.params || {}), format: fmt }, out);
      const asset = await finish(out, { name: `${a.name.replace(/\.[^.]+$/, '')} — ${op}.${fmt}`, kind: 'audio', ext: fmt, ownerId: ctx.userId, source: 'workflow', tags: [...(a.tags || []), 'workflow', 'audio-fx'], meta: { derivedFrom: a.id, operation: op, engine: 'FFmpeg audio filters' } });
      return { asset, message: `Applied audio effect: ${op}.` };
    }
    case 'sfx': {
      const dur = Number(cfg.duration || 2);
      const out = temp('mp3');
      await generateSfx(cfg.preset || 'whoosh', dur, out);
      const asset = await finish(out, { name: `SFX — ${cfg.preset || 'whoosh'} (${dur}s).mp3`, kind: 'audio', ext: 'mp3', ownerId: ctx.userId, source: 'workflow', tags: ['workflow', 'sfx', cfg.preset || 'whoosh'], meta: { preset: cfg.preset || 'whoosh', duration: dur, engine: 'FFmpeg synthesis' } });
      return { asset, message: `Synthesized ${cfg.preset || 'whoosh'} (${dur}s).` };
    }
    case 'motion_video': {
      if (!cfg.prompt?.trim()) throw new Error('Add a prompt to the motion node.');
      const aspect = cfg.aspect || '16:9';
      const W = aspect === '9:16' ? 720 : aspect === '1:1' ? 960 : 1280;
      const H = aspect === '9:16' ? 1280 : aspect === '1:1' ? 960 : 720;
      const out = temp('mp4');
      await generateMotionVideo({ prompt: cfg.prompt, style: cfg.style || 'Cinematic', duration: Number(cfg.duration || 4), aspect, width: W, height: H, motion: cfg.motion || 'zoom-in', seed: cfg.seed || Date.now() }, out);
      const asset = await finish(out, { name: `${node.title || 'Motion scene'} — ${cfg.style || 'Cinematic'}.mp4`, kind: 'video', ext: 'mp4', ownerId: ctx.userId, source: 'workflow', tags: ['workflow', 'motion-engine', 'procedural'], meta: { prompt: cfg.prompt, aspect, style: cfg.style || 'Cinematic', duration: Number(cfg.duration || 4), engine: 'MODUS Motion Engine (procedural)' } });
      return { asset, message: `Rendered ${cfg.duration || 4}s motion scene (${aspect}).` };
    }
    case 'condition': {
      const a = need();
      const want = cfg.kind || 'any';
      if (want !== 'any' && a.kind !== want) return { stop: true, message: `Input is ${a.kind}, condition requires ${want}. Flow stopped.` };
      return { asset: a, message: `Condition passed (${a.kind} matches ${want}).` };
    }
    case 'export': {
      const a = need();
      return { asset: a, message: `Final output ready: "${a.name}".` };
    }
    default:
      throw new Error(`Unknown node type: ${node.type}`);
  }
}
