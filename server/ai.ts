import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import os from 'node:os';
import { statfsSync } from 'node:fs';
import { getSetting, TMP_DIR, DATA_DIR, now, uid, parseJson } from './db';
import { runCmd, FFMPEG, FFPROBE, probeMedia } from './media';

const cache = new Map<string, { at: number; value: any }>();

function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return Promise.resolve(hit.value as T);
  return fn().then((value) => {
    cache.set(key, { at: Date.now(), value });
    return value;
  });
}

async function fetchJson(url: string, opts: RequestInit = {}, timeout = 2500): Promise<any> {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function getComfyStatus(force = false): Promise<{ url: string; reachable: boolean; checkpoints: string[]; error?: string }> {
  const url = (getSetting('comfyui_url') || '').replace(/\/+$/, '');
  if (!url) return { url: '', reachable: false, checkpoints: [], error: 'ComfyUI URL is not set.' };
  const run = async () => {
    try {
      await fetchJson(`${url}/system_stats`, {}, 2000);
      let checkpoints: string[] = [];
      try {
        const info = await fetchJson(`${url}/object_info/CheckpointLoaderSimple`, {}, 2500);
        const list = info?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0];
        if (Array.isArray(list)) checkpoints = list.map(String);
      } catch {}
      return { url, reachable: true, checkpoints };
    } catch (e: any) {
      return { url, reachable: false, checkpoints: [], error: e?.message || 'ComfyUI did not respond.' };
    }
  };
  return force ? run() : cached('comfy', 5000, run);
}

export function llmConfigured(): { url: string; model: string; key: string; ready: boolean } {
  const url = getSetting('llm_url').trim();
  const model = getSetting('llm_model').trim();
  const key = process.env.MODUS_LLM_API_KEY || '';
  return { url, model, key, ready: Boolean(url && model) };
}

export async function getLlmStatus(force = false): Promise<{ url: string; model: string; configured: boolean; reachable: boolean; error?: string }> {
  const cfg = llmConfigured();
  if (!cfg.ready) return { url: cfg.url, model: cfg.model, configured: false, reachable: false, error: 'LLM endpoint or model is not set.' };
  const run = async () => {
    try {
      const base = cfg.url.replace(/\/+$/, '');
      const endpoint = /\/v1$/.test(base) ? `${base}/models` : `${base}/v1/models`;
      await fetchJson(endpoint, { headers: cfg.key ? { Authorization: `Bearer ${cfg.key}` } : {} }, 2500);
      return { url: cfg.url, model: cfg.model, configured: true, reachable: true };
    } catch (e: any) {
      return { url: cfg.url, model: cfg.model, configured: true, reachable: false, error: e?.message || 'LLM endpoint did not respond.' };
    }
  };
  return force ? run() : cached('llm', 5000, run);
}

export async function chatLLM(messages: { role: string; content: any }[], opts: { json?: boolean; temperature?: number; maxTokens?: number; timeoutMs?: number } = {}): Promise<string> {
  const cfg = llmConfigured();
  if (!cfg.ready) throw new Error('No local LLM endpoint is configured. Add one in Settings.');
  const base = cfg.url.replace(/\/+$/, '');
  const endpoint = base.endsWith('/chat/completions') ? base : /\/v1$/.test(base) ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cfg.key ? { Authorization: `Bearer ${cfg.key}` } : {}) },
    body: JSON.stringify({ model: cfg.model, messages, temperature: opts.temperature ?? 0.4, max_tokens: opts.maxTokens ?? 1400, ...(opts.json ? { response_format: { type: 'json_object' } } : {}) }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 120000),
  });
  if (!res.ok) throw new Error(`LLM endpoint returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data: any = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw new Error('LLM endpoint returned an empty response.');
  return content.trim();
}

export async function getWhisperStatus(force = false): Promise<{ url: string; configured: boolean; reachable: boolean; error?: string }> {
  const url = getSetting('whisper_url').trim();
  if (!url) return { url: '', configured: false, reachable: false, error: 'Whisper endpoint is not set.' };
  const run = async () => {
    try {
      const base = url.replace(/\/+$/, '');
      // Most local Whisper servers expose /v1/models or /health or docs. A 2xx/401/404 still shows the server is up.
      const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(2000) }).catch(() => fetch(`${base}/v1/models`, { signal: AbortSignal.timeout(2000) }));
      return { url, configured: true, reachable: res.status < 500 };
    } catch (e: any) {
      return { url, configured: true, reachable: false, error: e?.message || 'Whisper endpoint did not respond.' };
    }
  };
  return force ? run() : cached('whisper', 5000, run);
}

export async function getBlenderStatus(): Promise<{ path: string; available: boolean; version?: string }> {
  const cfgPath = getSetting('blender_path') || process.env.BLENDER_PATH || Bun.which('blender') || '';
  if (!cfgPath || !existsSync(cfgPath)) return { path: cfgPath, available: false };
  try {
    const { stdout, code } = await runCmd(cfgPath, ['--version'], 5000);
    return { path: cfgPath, available: code === 0, version: stdout.split('\n')[0] };
  } catch {
    return { path: cfgPath, available: false };
  }
}

export async function getGpuInfo(): Promise<{ name: string; memoryTotalMb: number; memoryUsedMb: number; utilization: number; temperature: number } | null> {
  try {
    const smi = Bun.which('nvidia-smi') || (process.platform === 'win32' && existsSync('C:/Windows/System32/nvidia-smi.exe') ? 'C:/Windows/System32/nvidia-smi.exe' : '');
    if (!smi) return null;
    const { stdout, code } = await runCmd(smi, ['--query-gpu=name,memory.total,memory.used,utilization.gpu,temperature.gpu', '--format=csv,noheader,nounits'], 3000);
    if (code !== 0 || !stdout.trim()) return null;
    const [name, total, used, util, temp] = stdout.trim().split('\n')[0].split(',').map((s) => s.trim());
    return { name, memoryTotalMb: Number(total) || 0, memoryUsedMb: Number(used) || 0, utilization: Number(util) || 0, temperature: Number(temp) || 0 };
  } catch {
    return null;
  }
}

export async function aiStatus(force = false) {
  const [comfy, llm, whisper, blender, gpu] = await Promise.all([
    getComfyStatus(force), getLlmStatus(force),
    getWhisperStatus(force).catch(() => ({ url: getSetting('whisper_url'), configured: Boolean(getSetting('whisper_url')), reachable: false })),
    getBlenderStatus(), getGpuInfo(),
  ]);
  return {
    comfyui: comfy,
    llm,
    whisper,
    blender,
    gpu,
    privacy: 'Local engines process files on this computer. When you choose ComfyUI or an LLM endpoint, prompts and selected references are sent to the endpoint URL that you configure.',
  };
}

// ---------- ComfyUI generation (A1111-free, direct graph API) ----------

async function pollComfyHistory(base: string, promptId: string, onTick?: (n: number) => void): Promise<any> {
  const started = Date.now();
  let ticks = 0;
  while (Date.now() - started < 8 * 60 * 1000) {
    const hist = await fetchJson(`${base}/history/${promptId}`, {}, 8000).catch(() => null);
    const entry = hist?.[promptId];
    if (entry?.outputs) {
      const done = entry.status?.completed !== false || Object.values(entry.outputs || {}).some((o: any) => o?.images?.length);
      if (done) return entry;
    }
    ticks++;
    onTick?.(ticks);
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('ComfyUI did not finish the job within 8 minutes.');
}

async function downloadComfyImage(base: string, image: { filename: string; subfolder?: string; type?: string }, outPath: string) {
  const params = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder || '', type: image.type || 'output' });
  const res = await fetch(`${base}/view?${params.toString()}`, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`Could not download ComfyUI output (${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error('ComfyUI returned an empty image.');
  writeFileSync(outPath, buf);
}

export async function comfyGenerate(opts: {
  prompt: string;
  negativePrompt?: string;
  width: number;
  height: number;
  steps?: number;
  cfg?: number;
  seed: number;
  denoise?: number;
  referencePath?: string;
  onProgress?: (pct: number) => void;
}, outPath: string): Promise<{ engine: 'comfyui'; checkpoint: string; promptId: string }> {
  const status = await getComfyStatus(true);
  if (!status.reachable) throw new Error(`ComfyUI is not reachable at ${status.url || '(not set)'}. ${status.error || ''}`);
  if (!status.checkpoints.length) throw new Error('ComfyUI is reachable, but it reports no installed checkpoints.');
  const checkpoint = getSetting('comfyui_checkpoint') && status.checkpoints.includes(getSetting('comfyui_checkpoint')) ? getSetting('comfyui_checkpoint') : status.checkpoints[0];
  const base = status.url;
  const clientId = uid('modus_');
  const prefix = `modus_${Date.now()}`;
  let imageNode: any = { class_type: 'EmptyLatentImage', inputs: { width: opts.width, height: opts.height, batch_size: 1 } };
  const workflow: Record<string, any> = {
    '3': { class_type: 'KSampler', inputs: { seed: opts.seed % 2147483647, steps: Math.max(8, Math.min(60, opts.steps || 24)), cfg: Math.max(1, Math.min(15, opts.cfg || 6.5)), sampler_name: 'euler', scheduler: 'normal', denoise: 1, model: ['4', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0] } },
    '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: checkpoint } },
    '5': imageNode,
    '6': { class_type: 'CLIPTextEncode', inputs: { text: opts.prompt, clip: ['4', 1] } },
    '7': { class_type: 'CLIPTextEncode', inputs: { text: opts.negativePrompt || 'blurry, low quality, watermark, text artifacts', clip: ['4', 1] } },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
    '9': { class_type: 'SaveImage', inputs: { filename_prefix: prefix, images: ['8', 0] } },
  };
  if (opts.referencePath && existsSync(opts.referencePath) && (opts.denoise ?? 0.6) < 0.99) {
    const form = new FormData();
    form.append('image', new Blob([readFileSync(opts.referencePath)], { type: 'image/png' }), `modus_ref_${Date.now()}.png`);
    form.append('overwrite', 'true');
    const up = await fetch(`${base}/upload/image`, { method: 'POST', body: form, signal: AbortSignal.timeout(60000) });
    if (!up.ok) throw new Error(`ComfyUI reference upload failed (${up.status}).`);
    const uploaded: any = await up.json();
    const name = uploaded.subfolder ? `${uploaded.subfolder}/${uploaded.name}` : uploaded.name;
    workflow['10'] = { class_type: 'LoadImage', inputs: { image: name } };
    workflow['11'] = { class_type: 'VAEEncode', inputs: { pixels: ['10', 0], vae: ['4', 2] } };
    workflow['3'].inputs.latent_image = ['11', 0];
    workflow['3'].inputs.denoise = Math.max(0.1, Math.min(0.95, opts.denoise ?? 0.6));
  }
  const post = await fetch(`${base}/prompt`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: workflow, client_id: clientId }), signal: AbortSignal.timeout(30000) });
  if (!post.ok) throw new Error(`ComfyUI rejected the workflow (${post.status}): ${(await post.text()).slice(0, 300)}`);
  const queued: any = await post.json();
  const promptId = queued.prompt_id;
  if (!promptId) throw new Error('ComfyUI did not return a prompt id.');
  opts.onProgress?.(20);
  const entry = await pollComfyHistory(base, promptId, () => opts.onProgress?.(30));
  let image: any = null;
  for (const node of Object.values(entry.outputs || {}) as any[]) {
    if (node?.images?.length) {
      image = node.images[0];
      break;
    }
  }
  if (!image) throw new Error('ComfyUI completed without an image output.');
  opts.onProgress?.(90);
  await downloadComfyImage(base, image, outPath);
  return { engine: 'comfyui', checkpoint, promptId };
}

export type SystemInfo = Awaited<ReturnType<typeof collectSystemInfo>>;

export async function collectSystemInfo() {
  const cpus = os.cpus();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  let disk: { total: number; free: number; used: number } | null = null;
  try {
    const st: any = statfsSync(DATA_DIR);
    const total = Number(st.blocks) * Number(st.bsize);
    const free = Number(st.bavail ?? st.bfree) * Number(st.bsize);
    disk = { total, free, used: total - free };
  } catch {}
  const gpu = await getGpuInfo();
  const tools = {
    ffmpeg: FFMPEG,
    ffprobe: FFPROBE,
    blender: await getBlenderStatus(),
  };
  return {
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()} (${os.arch()})`,
    cpu: { model: cpus[0]?.model || 'CPU', cores: cpus.length, speedMhz: cpus[0]?.speed || 0, load: os.loadavg()[0] || 0 },
    memory: { total: totalMem, free: freeMem, used: totalMem - freeMem },
    disk,
    gpu,
    tools,
    uptime: os.uptime(),
    timestamp: now(),
  };
}

export function clearAiCache() {
  cache.clear();
}

// ---------- Music / video model catalog ----------

export type ModelEntry = {
  id: string;
  name: string;
  family: string;
  task: string;
  params: string;
  sizeGb: number;
  vramGb: number;
  license: string;
  commercialUse: 'allowed' | 'conditional' | 'non-commercial' | 'check';
  licenseNote: string;
  licenseUrl: string;
  sourceUrl: string;
  installHint: string;
  tags: string[];
  comfyNode?: string;
};

export const MODEL_CATALOG: ModelEntry[] = [
  { id: 'sd15', name: 'Stable Diffusion 1.5', family: 'Stable Diffusion', task: 'Image generation / img2img / inpainting', params: '860M UNet', sizeGb: 4, vramGb: 4, license: 'CreativeML OpenRAIL-M', commercialUse: 'conditional', licenseNote: 'Commercial use is permitted subject to OpenRAIL use restrictions. Read the license before use.', licenseUrl: 'https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5', sourceUrl: 'https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5', installHint: 'Place a compatible .safetensors / .ckpt file in ComfyUI/models/checkpoints.', tags: ['txt2img', 'img2img', 'inpaint'], comfyNode: 'CheckpointLoaderSimple' },
  { id: 'sdxl-base', name: 'Stable Diffusion XL Base 1.0', family: 'Stable Diffusion', task: 'High-resolution image generation', params: '3.5B UNet', sizeGb: 6.9, vramGb: 8, license: 'CreativeML OpenRAIL++-M', commercialUse: 'conditional', licenseNote: 'Commercial use permitted with OpenRAIL++ restrictions.', licenseUrl: 'https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0', sourceUrl: 'https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0', installHint: 'Place sd_xl_base_1.0.safetensors in ComfyUI/models/checkpoints.', tags: ['txt2img', 'img2img'], comfyNode: 'CheckpointLoaderSimple' },
  { id: 'sdxl-turbo', name: 'SDXL Turbo', family: 'Stable Diffusion', task: 'Fast few-step image generation', params: '3.5B UNet', sizeGb: 6.9, vramGb: 8, license: 'Stability AI Community License', commercialUse: 'conditional', licenseNote: 'Free for research and commercial use under USD 1M annual revenue. Larger organizations need a Stability license.', licenseUrl: 'https://huggingface.co/stabilityai/sdxl-turbo', sourceUrl: 'https://huggingface.co/stabilityai/sdxl-turbo', installHint: 'Place sd_xl_turbo_1.0_fp16.safetensors in ComfyUI/models/checkpoints.', tags: ['txt2img', 'fast'], comfyNode: 'CheckpointLoaderSimple' },
  { id: 'flux-schnell', name: 'FLUX.1 [schnell]', family: 'FLUX', task: 'Fast high-quality image generation', params: '12B', sizeGb: 24, vramGb: 12, license: 'Apache-2.0', commercialUse: 'allowed', licenseNote: 'Apache-2.0 permits commercial use. Quantized GGUF builds need less memory.', licenseUrl: 'https://huggingface.co/black-forest-labs/FLUX.1-schnell', sourceUrl: 'https://huggingface.co/black-forest-labs/FLUX.1-schnell', installHint: 'Use a ComfyUI FLUX workflow with the FLUX diffusion model, T5 + CLIP text encoders and VAE. Quantized GGUF files are available for lower VRAM.', tags: ['txt2img', 'high quality'] },
  { id: 'flux-dev', name: 'FLUX.1 [dev]', family: 'FLUX', task: 'High-quality image generation', params: '12B', sizeGb: 24, vramGb: 16, license: 'FLUX.1 [dev] Non-Commercial License', commercialUse: 'non-commercial', licenseNote: 'The open weights are non-commercial. Commercial outputs need a separate license from Black Forest Labs.', licenseUrl: 'https://huggingface.co/black-forest-labs/FLUX.1-dev', sourceUrl: 'https://huggingface.co/black-forest-labs/FLUX.1-dev', installHint: 'Install only for non-commercial use unless you hold a commercial license.', tags: ['txt2img', 'non-commercial'] },
  { id: 'real-esrgan', name: 'Real-ESRGAN x4plus', family: 'Upscaling', task: 'Image upscaling and restoration', params: 'RRDBNet', sizeGb: 0.07, vramGb: 2, license: 'BSD-3-Clause', commercialUse: 'allowed', licenseNote: 'Code and released weights are under BSD-3-Clause. Review the repository for third-party components.', licenseUrl: 'https://github.com/xinntao/Real-ESRGAN/blob/master/LICENSE', sourceUrl: 'https://github.com/xinntao/Real-ESRGAN', installHint: 'Use a ComfyUI upscale custom node or run Real-ESRGAN ncnn separately. MODUS also has a Lanczos + sharpen upscaler that needs no model.', tags: ['upscale', 'restore'] },
  { id: 'whisper-large-v3', name: 'Whisper large-v3', family: 'Whisper', task: 'Speech recognition and translation', params: '1.55B', sizeGb: 3.2, vramGb: 4, license: 'MIT', commercialUse: 'allowed', licenseNote: 'OpenAI Whisper code and weights are MIT licensed.', licenseUrl: 'https://github.com/openai/whisper/blob/main/LICENSE', sourceUrl: 'https://huggingface.co/openai/whisper-large-v3', installHint: 'Run any OpenAI-compatible Whisper server (for example faster-whisper-server or whisper.cpp server) and set its URL in Settings. Python is not installed on this computer yet.', tags: ['captions', 'transcription', 'translation'] },
  { id: 'whisper-small', name: 'Whisper small', family: 'Whisper', task: 'Fast speech recognition', params: '244M', sizeGb: 0.97, vramGb: 2, license: 'MIT', commercialUse: 'allowed', licenseNote: 'MIT licensed. Lower memory and faster than large-v3.', licenseUrl: 'https://github.com/openai/whisper/blob/main/LICENSE', sourceUrl: 'https://huggingface.co/openai/whisper-small', installHint: 'Use with a local Whisper-compatible server and set its URL in Settings.', tags: ['captions', 'fast'] },
  { id: 'musicgen-small', name: 'MusicGen Small', family: 'MusicGen', task: 'Text-to-music generation', params: '300M', sizeGb: 2.2, vramGb: 4, license: 'CC-BY-NC-4.0 (weights)', commercialUse: 'non-commercial', licenseNote: 'The released MusicGen model weights are non-commercial. Do not use them for commercial releases without another license.', licenseUrl: 'https://huggingface.co/facebook/musicgen-small', sourceUrl: 'https://huggingface.co/facebook/musicgen-small', installHint: 'Requires a separate Python/AudioCraft environment. MODUS does not bundle a music-generation runtime yet. Use the built-in DAW and composer for original, owned music.', tags: ['music', 'non-commercial'] },
  { id: 'ace-step', name: 'ACE-Step', family: 'ACE-Step', task: 'Text-to-music / lyrics-to-song', params: '3.5B', sizeGb: 8, vramGb: 8, license: 'Apache-2.0', commercialUse: 'allowed', licenseNote: 'Repository and released weights are Apache-2.0. Confirm the model card before commercial release.', licenseUrl: 'https://huggingface.co/ace-step/ACE-Step-v1-3.5B', sourceUrl: 'https://huggingface.co/ace-step/ACE-Step-v1-3.5B', installHint: 'Requires a separate Python environment and an API bridge. Not installed on this computer.', tags: ['music', 'vocals'] },
  { id: 'demucs', name: 'Demucs v4 (htdemucs)', family: 'Demucs', task: 'Stem separation', params: 'Hybrid Transformer', sizeGb: 2.5, vramGb: 4, license: 'MIT', commercialUse: 'allowed', licenseNote: 'Demucs code is MIT licensed. Check the model card for weight terms.', licenseUrl: 'https://github.com/adefossez/demucs/blob/main/LICENSE', sourceUrl: 'https://github.com/adefossez/demucs', installHint: 'Requires Python and Torch. Stem separation is not available until a local Demucs service is installed.', tags: ['audio', 'stems'] },
  { id: 'animatediff', name: 'AnimateDiff (SD1.5 motion module)', family: 'AnimateDiff', task: 'Short image/video animation', params: 'Motion module', sizeGb: 1.8, vramGb: 8, license: 'Apache-2.0', commercialUse: 'conditional', licenseNote: 'AnimateDiff code is Apache-2.0. Motion modules and SD checkpoints carry their own license terms.', licenseUrl: 'https://github.com/guoyww/AnimateDiff/blob/main/LICENSE.txt', sourceUrl: 'https://github.com/guoyww/AnimateDiff', installHint: 'Install in ComfyUI with a compatible SD1.5 checkpoint and AnimateDiff custom nodes. MODUS Motion Engine works without it.', tags: ['video', 'animation'] },
  { id: 'ltx-video', name: 'LTX-Video', family: 'LTX', task: 'Text-to-video / image-to-video', params: '2B / 13B variants', sizeGb: 9, vramGb: 12, license: 'LTXV Open Weights License', commercialUse: 'check', licenseNote: 'License terms differ by model version and organization size. Read the current model card before commercial use.', licenseUrl: 'https://huggingface.co/Lightricks/LTX-Video', sourceUrl: 'https://huggingface.co/Lightricks/LTX-Video', installHint: 'Needs a ComfyUI workflow with the LTX nodes and model files. Not installed automatically.', tags: ['video'] },
  { id: 'wan21', name: 'Wan 2.1 T2V 1.3B', family: 'Wan', task: 'Text-to-video generation', params: '1.3B', sizeGb: 17, vramGb: 8, license: 'Apache-2.0', commercialUse: 'allowed', licenseNote: 'Released under Apache-2.0. Quantized builds are available for limited VRAM.', licenseUrl: 'https://huggingface.co/Wan-AI/Wan2.1-T2V-1.3B', sourceUrl: 'https://huggingface.co/Wan-AI/Wan2.1-T2V-1.3B', installHint: 'Needs ComfyUI native Wan support plus model, text encoder and VAE files. Not installed automatically.', tags: ['video'] },
];

export function modelCompatibility(sizeGb: number, vramGb: number, gpu: any) {
  if (!gpu) return { level: 'cpu', label: 'CPU / low-VRAM mode' };
  const total = gpu.memoryTotalMb / 1024;
  if (total >= vramGb + 1) return { level: 'gpu', label: `Fits in ${Math.round(total)} GB VRAM` };
  if (total >= vramGb * 0.65) return { level: 'tight', label: `Tight on ${Math.round(total)} GB VRAM (quantize / offload)` };
  return { level: 'low', label: `Needs offload or quantized build (${Math.round(total)} GB VRAM)` };
}
