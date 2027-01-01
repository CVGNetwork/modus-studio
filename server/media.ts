import sharp from 'sharp';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync, copyFileSync, statSync } from 'node:fs';
import { dirname, join, extname, basename } from 'node:path';
import { TMP_DIR, UPLOAD_DIR, uid } from './db';
import { buildProceduralSvg, proceduralMetaFromPrompt } from './procedural';

function resolveBin(name: 'ffmpeg' | 'ffprobe'): string {
  const env = process.env[name === 'ffmpeg' ? 'FFMPEG_PATH' : 'FFPROBE_PATH'];
  if (env && existsSync(env)) return env;
  const which = Bun.which(name);
  if (which) return which;
  const home = process.env.USERPROFILE || process.env.HOME || '';
  const candidates = [
    join(home, '.config', 'freebuff-desktop', 'runtimes', 'ffmpeg', 'launchers', name),
    `/usr/bin/${name}`,
    `/usr/local/bin/${name}`,
    `/opt/homebrew/bin/${name}`,
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  return name;
}

export const FFMPEG = resolveBin('ffmpeg');
export const FFPROBE = resolveBin('ffprobe');

export type ProgressFn = (pct: number) => void;

export async function runCmd(cmd: string, args: string[], timeoutMs = 0): Promise<{ stdout: string; stderr: string; code: number }> {
  const proc = Bun.spawn([cmd, ...args], { stdout: 'pipe', stderr: 'pipe', stdin: 'ignore', env: { ...process.env } });
  let timer: ReturnType<typeof setTimeout> | null = null;
  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      try {
        proc.kill();
      } catch {}
    }, timeoutMs);
  }
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text().catch(() => ''),
    new Response(proc.stderr).text().catch(() => ''),
    proc.exited,
  ]);
  if (timer) clearTimeout(timer);
  return { stdout, stderr, code };
}

export async function runFFmpeg(args: string[], opts: { totalDuration?: number; onProgress?: ProgressFn } = {}): Promise<{ stderr: string }> {
  const fullArgs = ['-hide_banner', '-y', '-nostats', '-progress', 'pipe:1', ...args];
  const proc = Bun.spawn([FFMPEG, ...fullArgs], { stdout: 'pipe', stderr: 'pipe', stdin: 'ignore', env: { ...process.env } });
  let stderr = '';
  const stderrPromise = (async () => {
    const reader = proc.stderr.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      stderr += decoder.decode(value, { stream: true });
      if (stderr.length > 200000) stderr = stderr.slice(-100000);
    }
  })();
  const stdoutPromise = (async () => {
    const reader = proc.stdout.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        const m = line.match(/^out_time_(?:us|ms)=(\d+)/);
        if (m && opts.totalDuration && opts.onProgress) {
          const sec = Number(m[1]) / 1_000_000;
          opts.onProgress(Math.max(0, Math.min(99, (sec / opts.totalDuration) * 100)));
        }
      }
    }
  })();
  const [code] = await Promise.all([proc.exited, stderrPromise, stdoutPromise]);
  if (code !== 0) {
    const tail = stderr.split('\n').filter(Boolean).slice(-8).join('\n');
    throw new Error(`FFmpeg failed (${code}): ${tail}`);
  }
  opts.onProgress?.(100);
  return { stderr };
}

export function escFilterPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'").replace(/\[/g, '\\[').replace(/\]/g, '\\]');
}

export function kindFromMime(mime: string, filename = ''): string {
  const ext = extname(filename).toLowerCase().replace('.', '');
  if (mime.startsWith('image/gif') || ext === 'gif') return 'gif';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (['srt', 'vtt', 'ass'].includes(ext) || mime.startsWith('text/vtt') || mime === 'application/x-subrip') return 'subtitle';
  return 'other';
}

export function extForKindFmt(kind: string, fmt: string): string {
  const f = fmt.toLowerCase().replace('.', '');
  return f;
}

export async function probeMedia(path: string): Promise<any> {
  const { stdout, code } = await runCmd(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path], 30000);
  if (code !== 0) return {};
  try {
    const data = JSON.parse(stdout);
    const v = (data.streams || []).find((s: any) => s.codec_type === 'video');
    const a = (data.streams || []).find((s: any) => s.codec_type === 'audio');
    return {
      duration: Number(data.format?.duration || v?.duration || a?.duration || 0),
      width: v?.width || 0,
      height: v?.height || 0,
      fps: v?.avg_frame_rate ? (() => {
        const [n, d] = String(v.avg_frame_rate).split('/').map(Number);
        return d ? n / d : 30;
      })() : 0,
      videoCodec: v?.codec_name || '',
      audioCodec: a?.codec_name || '',
      bitrate: Number(data.format?.bit_rate || 0),
      size: Number(data.format?.size || 0),
      hasVideo: Boolean(v),
      hasAudio: Boolean(a),
      channels: a?.channels || 0,
      sampleRate: Number(a?.sample_rate || 0),
    };
  } catch {
    return {};
  }
}

export async function makeThumb(sourcePath: string, kind: string, id: string): Promise<string | null> {
  const dest = join(TMP_DIR, `..`, 'thumbs', `${id}.webp`);
  try {
    if (!existsSync(sourcePath)) return null;
    if (kind === 'image' || kind === 'gif') {
      await sharp(sourcePath, { animated: false }).resize(560, 360, { fit: 'cover', position: 'attention' }).webp({ quality: 80 }).toFile(dest);
      return dest;
    }
    if (kind === 'video') {
      const info = await probeMedia(sourcePath);
      const seek = info.duration ? Math.min(1, info.duration * 0.2) : 0;
      await runFFmpeg(['-ss', String(seek), '-i', sourcePath, '-frames:v', '1', '-vf', 'scale=560:360:force_original_aspect_ratio=increase,crop=560:360', '-q:v', '4', dest.replace(/\.webp$/, '.jpg')]);
      return dest.replace(/\.webp$/, '.jpg');
    }
    if (kind === 'audio') {
      const destPng = join(TMP_DIR, '..', 'thumbs', `${id}.png`);
      await runFFmpeg(['-i', sourcePath, '-filter_complex', 'aformat=channel_layouts=mono,showwavespic=s=560x240:colors=#ff2333', '-frames:v', '1', destPng]);
      return destPng;
    }
  } catch {
    return null;
  }
  return null;
}

// ---------- Image operations ----------

export type ProcImageOptions = {
  prompt: string;
  style?: string;
  width?: number;
  height?: number;
  seed?: string | number;
  title?: string;
  subtitle?: string;
  showTitle?: boolean;
  format?: 'png' | 'jpeg' | 'webp';
  variant?: string;
  referencePath?: string;
  strength?: number;
};

export async function generateProceduralImage(opts: ProcImageOptions, outPath: string): Promise<{ width: number; height: number }> {
  mkdirSync(dirname(outPath), { recursive: true });
  const width = Math.max(128, Math.min(4096, opts.width || 1024));
  const height = Math.max(128, Math.min(4096, opts.height || 1024));
  const svg = buildProceduralSvg({ ...opts, width, height, title: opts.title || undefined });
  let pipeline = sharp(Buffer.from(svg));
  // Image-to-image for the local engine: blend a color-matched version of the reference into the artwork.
  if (opts.referencePath && existsSync(opts.referencePath) && (opts.strength ?? 0.45) > 0) {
    const s = Math.max(0.05, Math.min(0.85, opts.strength ?? 0.45));
    const ref = await sharp(opts.referencePath).resize(width, height, { fit: 'cover' }).modulate({ brightness: 0.92, saturation: 0.88 }).ensureAlpha(s).png().toBuffer();
    const base = await pipeline.png().toBuffer();
    pipeline = sharp(base).composite([{ input: ref, blend: 'soft-light' }]);
  }
  if (opts.format === 'jpeg') await pipeline.jpeg({ quality: 92 }).toFile(outPath);
  else if (opts.format === 'webp') await pipeline.webp({ quality: 92 }).toFile(outPath);
  else await pipeline.png().toFile(outPath);
  return { width, height };
}

export async function imageOp(inputPath: string, op: string, params: Record<string, any>, outPath: string): Promise<{ width?: number; height?: number }> {
  const format = params.format || (outPath.toLowerCase().endsWith('.png') ? 'png' : outPath.toLowerCase().endsWith('.webp') ? 'webp' : 'jpeg');
  const save = async (p: sharp.Sharp) => {
    if (format === 'png') await p.png().toFile(outPath);
    else if (format === 'webp') await p.webp({ quality: Number(params.quality ?? 90) }).toFile(outPath);
    else await p.jpeg({ quality: Number(params.quality ?? 90), mozjpeg: true }).toFile(outPath);
    const m = await sharp(outPath).metadata();
    return { width: m.width, height: m.height };
  };
  const base = sharp(inputPath, { failOn: 'none' });
  if (op === 'upscale') {
    const factor = Math.max(1.5, Math.min(4, Number(params.factor || 2)));
    const meta = await base.metadata();
    const p = sharp(inputPath).resize(Math.round((meta.width || 1024) * factor), Math.round((meta.height || 1024) * factor), { kernel: 'lanczos3' }).sharpen({ sigma: 1.1 });
    return save(p);
  }
  if (op === 'restore') {
    return save(sharp(inputPath).sharpen({ sigma: 1.5, m1: 1.2, m2: 0.6 }).normalise().median(1));
  }
  if (op === 'grade') {
    let p = sharp(inputPath).modulate({
      brightness: Math.max(0.2, Math.min(2, Number(params.brightness ?? 1))),
      saturation: Math.max(0, Math.min(2.5, Number(params.saturation ?? 1))),
      hue: Number(params.hue ?? 0),
    });
    if (params.blur) p = p.blur(Math.min(20, Number(params.blur)));
    if (params.sharpen) p = p.sharpen({ sigma: 1 });
    if (params.grayscale) p = p.grayscale();
    return save(p);
  }
  if (op === 'crop') {
    const aspect = Math.max(0.2, Math.min(5, Number(params.aspect || 1)));
    const meta = await base.metadata();
    const w = meta.width || 1024;
    const h = meta.height || 1024;
    let cw = w;
    let ch = Math.round(w / aspect);
    if (ch > h) {
      ch = h;
      cw = Math.round(h * aspect);
    }
    return save(sharp(inputPath).extract({ left: Math.round((w - cw) / 2), top: Math.round((h - ch) / 2), width: cw, height: ch }));
  }
  if (op === 'remove_bg_color') {
    const tolerance = Math.max(1, Math.min(160, Number(params.tolerance ?? 42)));
    const corner = params.corner || 'top-left';
    const { data, info } = await sharp(inputPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => (y * info.width + x) * 4;
    const ci = corner === 'top-right' ? px(info.width - 1, 0) : corner === 'bottom-left' ? px(0, info.height - 1) : corner === 'bottom-right' ? px(info.width - 1, info.height - 1) : px(0, 0);
    const cr = data[ci], cg = data[ci + 1], cb = data[ci + 2];
    for (let i = 0; i < data.length; i += 4) {
      const d = Math.sqrt((data[i] - cr) ** 2 + (data[i + 1] - cg) ** 2 + (data[i + 2] - cb) ** 2);
      if (d <= tolerance) data[i + 3] = 0;
      else if (d < tolerance * 1.35) data[i + 3] = Math.round(255 * ((d - tolerance) / (tolerance * 0.35)));
    }
    const p = sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } });
    return save(p);
  }
  if (op === 'fit') {
    const w = Number(params.width || 1080);
    const h = Number(params.height || 1080);
    return save(sharp(inputPath).resize(w, h, { fit: 'cover', position: 'attention' }));
  }
  if (op === 'convert') return save(sharp(inputPath, { animated: format === 'webp' && String(params.animated) !== 'false' }));
  return save(sharp(inputPath));
}

// ---------- Subtitles / ASS ----------

export type AssCue = {
  start: number;
  end: number;
  text: string;
  style?: string;
  speaker?: string;
};

function assTime(sec: number): string {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${rest.toFixed(2).padStart(5, '0')}`;
}

export function assColor(hex: string): string {
  const h = (hex || '#ffffff').replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, 'f').slice(0, 6);
  const r = full.slice(0, 2);
  const g = full.slice(2, 4);
  const b = full.slice(4, 6);
  return `&H00${b}${g}${r}`.toUpperCase();
}

export function buildAss(cues: AssCue[], opts: { width: number; height: number; font?: string; fontSize?: number; color?: string; highlight?: string; outline?: number; shadow?: number; background?: boolean; bold?: boolean; position?: 'top' | 'center' | 'bottom'; karaoke?: boolean; uppercase?: boolean }): string {
  const W = opts.width || 1280;
  const H = opts.height || 720;
  const fs = Math.round((opts.fontSize || 48) * (H / 720));
  const font = (opts.font || 'Arial Black').replace(/,/g, ' ');
  const outline = opts.outline ?? 3;
  const shadow = opts.shadow ?? 2;
  const primary = assColor(opts.color || '#ffffff');
  const highlight = assColor(opts.highlight || '#ff2333');
  const borderStyle = opts.background ? 3 : 1;
  const outlineColour = opts.background ? '&HCC000000' : '&H00000000';
  const align = opts.position === 'top' ? 8 : opts.position === 'center' ? 5 : 2;
  const marginV = Math.round(H * (opts.position === 'center' ? 0.08 : 0.09));
  let out = `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${font},${fs},${primary},${highlight},${outlineColour},&H99000000,${opts.bold === false ? 0 : -1},0,0,0,100,100,1,0,${borderStyle},${outline},${shadow},${align},40,40,${marginV},1
Style: Speaker,${font},${Math.round(fs * 0.9)},${highlight},${highlight},${outlineColour},&H99000000,-1,0,0,0,100,100,1,0,${borderStyle},${outline},${shadow},8,40,40,${Math.round(H * 0.04)},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  for (const c of cues) {
    const raw = (opts.uppercase ? c.text.toUpperCase() : c.text).replace(/\r?\n/g, '\\N').replace(/[{}]/g, '');
    let text = raw;
    if (opts.karaoke) {
      // Highlight words progressively across the cue duration.
      const words = raw.split(/\s+/).filter(Boolean);
      const durCs = Math.max(1, Math.round((c.end - c.start) * 100));
      const per = Math.max(1, Math.floor(durCs / Math.max(1, words.length)));
      text = words.map((w) => `{\\k${per}}${w}`).join(' ');
      text = `{\\fad(80,80)}${text}`;
    } else {
      text = `{\\fad(140,140)}${raw}`;
    }
    if (c.speaker) {
      out += `Dialogue: 1,${assTime(c.start)},${assTime(c.end)},Speaker,,0,0,0,,{\\fad(120,120)}${c.speaker.toUpperCase().replace(/[{}]/g, '')}\n`;
    }
    out += `Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Default,,0,0,0,,${text}\n`;
  }
  return out;
}

export function parseSubtitle(text: string): { start: number; end: number; text: string; speaker?: string }[] {
  const cues: { start: number; end: number; text: string; speaker?: string }[] = [];
  const clean = text.replace(/^\uFEFF/, '').replace(/\r/g, '');
  const blocks = clean.split(/\n\s*\n/);
  const parseTime = (t: string) => {
    const m = t.trim().match(/(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/);
    if (!m) return 0;
    return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;
  };
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    if (lines[0].toUpperCase().startsWith('WEBVTT') || lines[0].startsWith('NOTE')) {
      if (lines.length <= 1) continue;
      lines.shift();
    }
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx < 0) continue;
    const [a, b] = lines[timeIdx].split('-->');
    const start = parseTime(a);
    const end = parseTime((b || '').split(' ')[0] || b);
    let content = lines.slice(timeIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    let speaker: string | undefined;
    const sm = content.match(/^([A-Z][A-Z0-9 _-]{1,20}):\s*(.+)$/);
    if (sm) {
      speaker = sm[1];
      content = sm[2];
    }
    if (content) cues.push({ start, end, text: content, speaker });
  }
  return cues.sort((x, y) => x.start - y.start);
}

export function buildSrt(cues: { start: number; end: number; text: string; speaker?: string }[]): string {
  const fmt = (sec: number) => {
    const ms = Math.round(sec * 1000);
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const r = ms % 1000;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(r).padStart(3, '0')}`;
  };
  return cues.map((c, i) => `${i + 1}\n${fmt(c.start)} --> ${fmt(c.end)}\n${c.speaker ? c.speaker + ': ' : ''}${c.text}`).join('\n\n') + '\n';
}

export function buildVtt(cues: { start: number; end: number; text: string; speaker?: string }[]): string {
  const fmt = (sec: number) => {
    const ms = Math.round(sec * 1000);
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const r = ms % 1000;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(r).padStart(3, '0')}`;
  };
  return 'WEBVTT\n\n' + cues.map((c, i) => `${i + 1}\n${fmt(c.start)} --> ${fmt(c.end)}\n${c.speaker ? `<v ${c.speaker}>` : ''}${c.text}`).join('\n\n') + '\n';
}

export async function burnSubtitles(videoPath: string, cues: AssCue[], opts: any, width: number, height: number, outPath: string, totalDuration = 0, onProgress?: ProgressFn): Promise<void> {
  const assPath = join(TMP_DIR, `subs_${uid()}.ass`);
  writeFileSync(assPath, buildAss(cues, { ...opts, width, height }), 'utf8');
  try {
    await runFFmpeg(['-i', videoPath, '-vf', `ass='${escFilterPath(assPath)}'`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'copy', '-movflags', '+faststart', outPath], { totalDuration, onProgress });
  } finally {
    try { unlinkSync(assPath); } catch {}
  }
}

// ---------- Motion / video generation ----------

export async function generateMotionVideo(opts: { prompt: string; style?: string; duration?: number; aspect?: string; motion?: string; width?: number; height?: number; seed?: string | number; title?: string }, outPath: string, onProgress?: ProgressFn): Promise<{ duration: number }> {
  const aspect = opts.aspect || '16:9';
  const W = opts.width || (aspect === '9:16' ? 720 : aspect === '1:1' ? 960 : 1280);
  const H = opts.height || (aspect === '9:16' ? 1280 : aspect === '1:1' ? 960 : 720);
  const total = Math.max(3, Math.min(20, Number(opts.duration || 6)));
  const sceneDur = total / 2 + 0.35;
  const transition = 0.5;
  const tmpA = join(TMP_DIR, `motion_a_${uid()}.png`);
  const tmpB = join(TMP_DIR, `motion_b_${uid()}.png`);
  const seedBase = String(opts.seed ?? Date.now());
  await generateProceduralImage({ prompt: opts.prompt, style: opts.style || 'Cinematic', width: 1440, height: Math.round(1440 * H / W), seed: seedBase, showTitle: true, format: 'png' }, tmpA);
  await generateProceduralImage({ prompt: opts.prompt, style: 'Pure Scene', width: 1440, height: Math.round(1440 * H / W), seed: seedBase + '-b', showTitle: false, format: 'png' }, tmpB);
  const motion = opts.motion || 'zoom-in';
  const zoomExpr = motion === 'zoom-out' ? `max(1.18-on*0.0011,1.0)` : motion === 'pan-left' ? '1.12' : motion === 'pan-right' ? '1.12' : `min(1.0+on*0.0011,1.2)`;
  const xExpr = motion === 'pan-left' ? `(iw-iw/zoom)*(1-on/${Math.round(sceneDur * 30)})` : motion === 'pan-right' ? `(iw-iw/zoom)*on/${Math.round(sceneDur * 30)}` : 'iw/2-(iw/zoom/2)';
  const yExpr = 'ih/2-(ih/zoom/2)';
  const vf = (idx: number) => `[${idx}:v]scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase,crop=${W * 2}:${H * 2},zoompan=z='${zoomExpr}':x='${xExpr}':y='${yExpr}':d=1:s=${W}x${H}:fps=30,setsar=1,format=yuv420p[v${idx}]`;
  const filter = `${vf(0)};${vf(1)};[v0][v1]xfade=transition=fade:duration=${transition}:offset=${(sceneDur - transition).toFixed(2)},fade=t=in:st=0:d=0.5,fade=t=out:st=${(total - 1).toFixed(2)}:d=1,format=yuv420p[v]`;
  try {
    await runFFmpeg(['-loop', '1', '-framerate', '30', '-t', sceneDur.toFixed(2), '-i', tmpA, '-loop', '1', '-framerate', '30', '-t', sceneDur.toFixed(2), '-i', tmpB, '-filter_complex', filter, '-map', '[v]', '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-t', total.toFixed(2), '-movflags', '+faststart', outPath], { totalDuration: total, onProgress });
  } finally {
    try { unlinkSync(tmpA); } catch {}
    try { unlinkSync(tmpB); } catch {}
  }
  return { duration: total };
}

export type MontageScene = { imagePath?: string; videoPath?: string; start?: number; duration: number; motion?: string };
export type MontageOptions = {
  scenes: MontageScene[];
  audioPath: string;
  width?: number;
  height?: number;
  mode?: string;
  title?: string;
  lyrics?: { start: number; end: number; text: string }[];
  transition?: number;
  targetDuration?: number | null;
  onProgress?: ProgressFn;
};

export async function assembleMontage(opts: MontageOptions, outPath: string): Promise<{ duration: number }> {
  const W = opts.width || 1280;
  const H = opts.height || 720;
  const fps = 30;
  const trans = Math.max(0.1, Math.min(1, opts.transition ?? 0.45));
  const scenes = opts.scenes
    .filter((s) => s.duration > 0.15 && ((s.videoPath && existsSync(s.videoPath)) || (s.imagePath && existsSync(s.imagePath))))
    .map((s) => ({ ...s, duration: Math.max(0.15, s.duration), start: Math.max(0, s.start || 0) }));
  if (!scenes.length) throw new Error('At least one image or video scene is required.');
  const info = await probeMedia(opts.audioPath);
  const songDur = info.duration || scenes.reduce((a, s) => a + s.duration, 0);
  // "Up to 6 min" edits stop at targetDuration; full-song edits use the whole track.
  const desired = opts.targetDuration && opts.targetDuration > 0.5 ? Math.min(songDur, opts.targetDuration) : songDur;
  const hasVideo = scenes.some((s) => Boolean(s.videoPath));
  // Still-only storyboards stretch to the wanted length (Ken Burns montage). Clip edits keep their
  // planned beat-synced cut lengths; the total follows the plan (audio fades out at the end).
  let sum = scenes.reduce((a, s) => a + s.duration, 0) - (hasVideo ? 0 : trans * (scenes.length - 1));
  if (!hasVideo && desired > 0.5 && (sum > desired + 0.3 || sum < desired - 0.3)) {
    const factor = Math.max(0.15, (desired + trans * (scenes.length - 1)) / scenes.reduce((a, s) => a + s.duration, 0));
    scenes.forEach((s) => (s.duration = Math.max(0.5, s.duration * factor)));
    sum = scenes.reduce((a, s) => a + s.duration, 0) - trans * (scenes.length - 1);
  }
  const total = Math.max(0.5, Math.min(desired || sum, sum));
  const args: string[] = [];
  scenes.forEach((s) => {
    if (s.videoPath) {
      // Source clip segment: seek to its in-point and read only the slot length.
      args.push('-ss', s.start!.toFixed(3), '-t', s.duration.toFixed(3), '-i', s.videoPath);
    } else {
      args.push('-loop', '1', '-framerate', String(fps), '-t', s.duration.toFixed(3), '-i', s.imagePath!);
    }
  });
  const audioIdx = scenes.length;
  args.push('-i', opts.audioPath);

  const mode = (opts.mode || 'cinematic').toLowerCase();
  const filters: string[] = [];
  const stillMotion = (s: { motion?: string }, i: number, frames: number) => {
    const motion = s.motion || ['zoom-in', 'zoom-out', 'pan-right', 'pan-left'][i % 4];
    const z = motion === 'zoom-out' ? `max(1.22-on*0.0014,1.0)` : motion === 'pan-left' || motion === 'pan-right' ? '1.14' : `min(1.0+on*0.0013,1.22)`;
    const x = motion === 'pan-left' ? `(iw-iw/zoom)*(1-on/${frames})` : motion === 'pan-right' ? `(iw-iw/zoom)*on/${frames}` : 'iw/2-(iw/zoom/2)';
    const y = 'ih/2-(ih/zoom/2)';
    return `scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase,crop=${W * 2}:${H * 2},zoompan=z='${z}':x='${x}':y='${y}':d=1:s=${W}x${H}:fps=${fps},setsar=1,format=yuv420p`;
  };
  if (hasVideo) {
    // Clip edit: hard cuts on the beat. Each slot trims its source range and scales/crops to the output
    // frame; all slots join in order with concat (fast for long songs with many cuts, no xfade chain).
    scenes.forEach((s, i) => {
      if (s.videoPath) {
        filters.push(`[${i}:v]trim=duration=${s.duration.toFixed(3)},setpts=PTS-STARTPTS,fps=${fps},scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,format=yuv420p[v${i}]`);
      } else {
        const frames = Math.max(1, Math.round(s.duration * fps));
        filters.push(`[${i}:v]${stillMotion(s, i, frames)},trim=duration=${s.duration.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`);
      }
    });
    filters.push(`${scenes.map((_, i) => `[v${i}]`).join('')}concat=n=${scenes.length}:v=1:a=0[vcat]`);
  } else {
    scenes.forEach((s, i) => {
      const frames = Math.max(1, Math.round(s.duration * fps));
      filters.push(`[${i}:v]${stillMotion(s, i, frames)}[v${i}]`);
    });
  }
  let acc = hasVideo ? 'vcat' : 'v0';
  let elapsed = scenes[0].duration;
  if (!hasVideo) {
    for (let i = 1; i < scenes.length; i++) {
      const offset = Math.max(0, elapsed - trans);
      const out = `x${i}`;
      const tr = i % 2 ? 'fade' : mode === 'horror' ? 'fadeblack' : mode === 'amv' ? 'wipeleft' : 'fade';
      filters.push(`[${acc}][v${i}]xfade=transition=${tr}:duration=${trans.toFixed(2)}:offset=${offset.toFixed(3)}[${out}]`);
      acc = out;
      elapsed = offset + scenes[i].duration;
    }
  }
  const grade = mode === 'horror'
    ? 'eq=contrast=1.16:brightness=-0.035:saturation=0.72,vignette=PI/3.8'
    : mode === 'amv' || mode === 'gmv'
      ? 'eq=contrast=1.08:saturation=1.12:brightness=0.0,vignette=PI/5'
      : mode === 'lyric'
        ? 'eq=contrast=1.04:saturation=0.95,vignette=PI/5'
        : 'eq=contrast=1.07:saturation=0.92:brightness=-0.015,vignette=PI/4.8';
  filters.push(`[${acc}]${grade},fade=t=in:st=0:d=${hasVideo ? '0.25' : '0.6'},fade=t=out:st=${Math.max(0, total - (hasVideo ? 1.0 : 1.2)).toFixed(2)}:d=${hasVideo ? '1.0' : '1.2'},format=yuv420p[vgrade]`);
  let vOut = 'vgrade';
  const assCues: AssCue[] = [];
  const showTitle = mode !== 'lyric';
  if (showTitle && opts.title) {
    assCues.push({ start: hasVideo ? 0.25 : 0.4, end: Math.min(hasVideo ? 3.2 : 4.2, total), text: opts.title.toUpperCase() });
  }
  if (opts.lyrics?.length) {
    for (const l of opts.lyrics.slice(0, 80)) assCues.push({ start: Math.max(0, l.start), end: Math.min(total, l.end), text: l.text });
  }
  if (assCues.length) {
    const assPath = join(TMP_DIR, `mv_${uid()}.ass`);
    writeFileSync(assPath, buildAss(assCues, {
      width: W, height: H,
      font: 'Arial Black', fontSize: mode === 'lyric' ? Math.round(H * 0.068) : Math.round(H * 0.075),
      color: '#ffffff', highlight: mode === 'horror' ? '#ff4d5a' : '#ff2333',
      outline: 3, shadow: 3, bold: true, position: mode === 'lyric' ? 'bottom' : 'center',
      background: mode === 'lyric', karaoke: mode === 'lyric',
    }), 'utf8');
    filters.push(`[${vOut}]ass='${escFilterPath(assPath)}'[vtext]`);
    vOut = 'vtext';
    setTimeout(() => { try { unlinkSync(assPath); } catch {} }, 60000);
  }
  filters.push(`[${audioIdx}:a]atrim=0:${total.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.2,afade=t=out:st=${Math.max(0, total - 1.4).toFixed(3)}:d=1.4,aresample=48000[aout]`);
  const graph = filters.join(';');
  // Long clip edits (up to 80 cuts) can pass the Windows command-line limit, so large filter graphs go in a script file.
  let graphPath = '';
  if (graph.length > 6000) {
    graphPath = join(TMP_DIR, `mv_graph_${uid()}.txt`);
    writeFileSync(graphPath, graph, 'utf8');
    args.push('-filter_complex_script', graphPath);
  } else {
    args.push('-filter_complex', graph);
  }
  args.push('-map', `[${vOut}]`, '-map', '[aout]', '-r', String(fps), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-c:a', 'aac', '-b:a', '192k', '-t', total.toFixed(3), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outPath);
  try {
    await runFFmpeg(args, { totalDuration: total, onProgress: opts.onProgress });
  } finally {
    if (graphPath) { try { unlinkSync(graphPath); } catch {} }
  }
  return { duration: total };
}

// ---------- Audio ----------

const clampNum = (v: any, lo: number, hi: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
};

// Build FFmpeg audio filter chains for one effect. Used by processAudio and recursively by 'chain'.
function audioFiltersFor(op: string, params: Record<string, any>, duration: number, out: string[]): void {
  switch (op) {
    case 'trim': {
      const start = Math.max(0, Number(params.start || 0));
      const end = Math.max(start + 0.1, Number(params.end || duration || 10));
      out.push(`atrim=start=${start}:end=${end}`, 'asetpts=PTS-STARTPTS');
      break;
    }
    case 'normalize': out.push('loudnorm=I=-16:TP=-1.5:LRA=11'); break;
    case 'denoise': out.push('afftdn=nf=-25:nr=12'); break;
    case 'voice': out.push('highpass=f=95', 'lowpass=f=11500', 'afftdn=nf=-22', 'acompressor=threshold=-18dB:ratio=3:attack=8:release=160', 'loudnorm=I=-16:TP=-1.5:LRA=9'); break;
    case 'speed': out.push(`atempo=${clampNum(params.factor, 0.5, 2, 1.25)}`); break;
    case 'pitch': {
      const semis = clampNum(params.semitones, -12, 12, 2);
      out.push(`rubberband=pitch=${Math.pow(2, semis / 12).toFixed(5)}`);
      break;
    }
    case 'reverb': out.push('aecho=0.8:0.88:60|110:0.35|0.22'); break;
    case 'tone': out.push(`bass=g=${clampNum(params.bass, -15, 15, 5)}:f=110`, `treble=g=${clampNum(params.treble, -15, 15, 2)}:f=3800`); break;
    case 'compressor': out.push('acompressor=threshold=-18dB:ratio=4:attack=10:release=180:makeup=2'); break;
    case 'reverse': out.push('areverse'); break;
    case 'fade': out.push(`afade=t=in:st=0:d=${clampNum(params.fadeIn, 0, 60, 0.8)}`, `afade=t=out:st=${Math.max(0, (duration || 10) - clampNum(params.fadeOut, 0, 60, 1.5))}:d=${clampNum(params.fadeOut, 0, 60, 1.5)}`); break;
    case 'mute': out.push('volume=0'); break;
    case 'stereo': out.push('extrastereo=m=1.8'); break;
    case 'eq3': {
      out.push(
        `bass=g=${clampNum(params.low, -18, 18, 0)}:f=110`,
        `equalizer=f=1000:t=q:w=1:g=${clampNum(params.mid, -18, 18, 0)}`,
        `treble=g=${clampNum(params.high, -18, 18, 0)}:f=3800`,
      );
      break;
    }
    case 'filter': {
      const type = params.type === 'highpass' ? 'highpass' : 'lowpass';
      const freq = clampNum(params.freq, 20, 20000, type === 'lowpass' ? 3500 : 120);
      out.push(`${type}=f=${Math.round(freq)}`);
      break;
    }
    case 'chorus':
      out.push(`chorus=0.7:0.9:55:0.4:${clampNum(params.rate, 0.1, 5, 1.2).toFixed(2)}:${clampNum(params.depth, 0.05, 1, 0.55).toFixed(2)}`);
      break;
    case 'delay': {
      const time = Math.round(clampNum(params.time, 40, 2000, 300));
      out.push(`aecho=0.8:${(1 - clampNum(params.mix, 0, 1, 0.35) * 0.3).toFixed(2)}:${time}:${clampNum(params.feedback, 0.05, 0.9, 0.35).toFixed(2)}`);
      break;
    }
    case 'flanger': out.push('flanger'); break;
    case 'phaser': out.push('aphaser'); break;
    case 'limiter': out.push(`alimiter=limit=${clampNum(params.level, 0.1, 1, 0.95).toFixed(3)}`); break;
    case 'gain': out.push(`volume=${clampNum(params.db, -30, 30, 0).toFixed(2)}dB`); break;
    case 'karaoke': out.push('pan=stereo|c0=0.5*c0-0.5*c1|c1=0.5*c1-0.5*c0'); break;
    case 'mono': out.push('pan=mono|c0=0.5*c0+0.5*c1'); break;
    case 'silence': {
      const sec = clampNum(params.seconds, 0.05, 60, 1);
      if (params.position === 'end') out.push(`apad=pad_dur=${sec}`);
      else out.push(`adelay=${Math.round(sec * 1000)}:all=1`);
      break;
    }
    case 'master': out.push(`loudnorm=I=${clampNum(params.lufs, -24, -8, -14)}:TP=-1.5:LRA=11`); break;
    case 'chain': {
      const list = Array.isArray(params.chain) ? params.chain : [];
      if (!list.length) throw new Error('The effect chain is empty. Add at least one effect.');
      if (list.length > 16) throw new Error('The effect chain can have at most 16 effects.');
      for (const item of list) {
        const sub = String(item?.op || '');
        if (!sub || sub === 'chain') throw new Error('Invalid effect inside the chain.');
        audioFiltersFor(sub, item?.params || {}, duration, out);
      }
      break;
    }
    default: throw new Error(`Unknown audio operation: ${op}`);
  }
}

export async function processAudio(inputPath: string, op: string, params: Record<string, any>, outPath: string, onProgress?: ProgressFn): Promise<void> {
  const info = await probeMedia(inputPath);
  const fmt = (params.format || extname(outPath).slice(1) || 'mp3').toLowerCase();
  const codec = fmt === 'wav' ? ['-c:a', 'pcm_s16le'] : fmt === 'flac' ? ['-c:a', 'flac'] : fmt === 'ogg' ? ['-c:a', 'libvorbis', '-q:a', '6'] : fmt === 'm4a' || fmt === 'aac' ? ['-c:a', 'aac', '-b:a', '256k'] : ['-c:a', 'libmp3lame', '-b:a', '256k'];
  const filters: string[] = [];
  audioFiltersFor(op, params, info.duration || 0, filters);
  if (!filters.length) throw new Error('No audio effect was applied.');
  await runFFmpeg(['-i', inputPath, '-vn', '-af', filters.join(','), ...codec, '-ar', '44100', outPath], { totalDuration: info.duration, onProgress });
}

export async function generateSfx(preset: string, duration: number, outPath: string): Promise<void> {
  const d = Math.max(0.2, Math.min(15, duration || 2));
  let src = '';
  switch (preset) {
    case 'whoosh':
      src = `anoisesrc=d=${d}:c=pink:r=44100:a=0.8,highpass=f=250,lowpass=f=5200,tremolo=f=2.2:d=0.55,afade=t=in:st=0:d=${d * 0.45},afade=t=out:st=${d * 0.5}:d=${d * 0.5},volume=1.6`;
      break;
    case 'riser':
      src = `aevalsrc='0.32*sin(2*PI*(80+480*t*t/${d})*t)+0.08*sin(2*PI*(160+900*t*t/${d})*t)':d=${d}:s=44100,afade=t=in:st=0:d=${d * 0.8},afade=t=out:st=${d * 0.9}:d=${d * 0.1},aecho=0.8:0.7:120:0.3`;
      break;
    case 'impact':
      src = `aevalsrc='0.85*sin(2*PI*(58-22*t)*t)*exp(-2.8*t)+0.25*random(0)*exp(-11*t)':d=${d}:s=44100,lowpass=f=240,volume=1.2`;
      break;
    case 'drone':
      src = `aevalsrc='0.24*sin(2*PI*55*t)+0.18*sin(2*PI*82.6*t)+0.1*sin(2*PI*110.4*t)':d=${d}:s=44100,tremolo=f=0.25:d=0.35,aecho=0.8:0.85:180|340:0.32|0.2,afade=t=in:st=0:d=${Math.min(1, d * 0.3)},afade=t=out:st=${d * 0.7}:d=${d * 0.3}`;
      break;
    case 'glitch':
      src = `aevalsrc='0.4*sgn(sin(2*PI*(180+1200*floor(mod(t*11,4)))*t))*random(1)':d=${d}:s=44100,bitcrusher=sample_rate=12000:bits=6,lowpass=f=6000,afade=t=out:st=${d * 0.8}:d=${d * 0.2}`;
      break;
    case 'sparkle':
      src = `aevalsrc='0.2*sin(2*PI*(1200+1800*mod(t*3,1))*t)*exp(-3*mod(t*3,1))':d=${d}:s=44100,aecho=0.8:0.88:90|180:0.35|0.2,afade=t=out:st=${d * 0.8}:d=${d * 0.2}`;
      break;
    default: throw new Error('Unknown SFX preset');
  }
  await runFFmpeg(['-f', 'lavfi', '-i', src, '-t', String(d), '-c:a', 'libmp3lame', '-b:a', '256k', '-ar', '44100', outPath]);
}

// ---------- GIF ----------

export async function makeGif(inputPath: string, opts: { fps?: number; width?: number; start?: number; duration?: number; loop?: number; reverse?: boolean; boomerang?: boolean; speed?: number; dither?: string }, outPath: string, onProgress?: ProgressFn): Promise<void> {
  const fps = Math.max(4, Math.min(30, Number(opts.fps || 14)));
  const width = Math.max(120, Math.min(960, Number(opts.width || 560)));
  const speed = Math.max(0.25, Math.min(3, Number(opts.speed || 1)));
  const start = Math.max(0, Number(opts.start || 0));
  const dur = Number(opts.duration || 0);
  let vf = `fps=${fps}`;
  if (opts.reverse) vf = `reverse,${vf}`;
  vf += `,scale=${width}:-1:flags=lanczos`;
  if (opts.boomerang) vf += ',split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1:a=0';
  const pre = opts.boomerang ? vf : vf;
  const filter = `${pre},split[s0][s1];[s0]palettegen=max_colors=192:stats_mode=diff[p];[s1][p]paletteuse=dither=${opts.dither === 'none' ? 'none' : 'bayer'}:diff_mode=rectangle`;
  const args: string[] = [];
  if (start > 0) args.push('-ss', String(start));
  if (dur > 0) args.push('-t', String(dur / speed), '-i', inputPath);
  else args.push('-i', inputPath);
  const info = await probeMedia(inputPath);
  args.push('-filter_complex', filter, '-loop', String(opts.loop ?? 0), outPath);
  await runFFmpeg(args, { totalDuration: dur > 0 ? dur / speed : info.duration, onProgress });
}

// ---------- Universal converter ----------

const VIDEO_EXT = ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v'];
const AUDIO_EXT = ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'opus'];
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'bmp', 'tiff'];

export function mediaClass(pathOrExt: string): 'video' | 'audio' | 'image' | 'gif' | 'subtitle' | 'other' {
  const ext = extname(pathOrExt).toLowerCase().replace('.', '') || pathOrExt.toLowerCase();
  if (VIDEO_EXT.includes(ext)) return 'video';
  if (AUDIO_EXT.includes(ext)) return 'audio';
  if (ext === 'gif') return 'gif';
  if (IMAGE_EXT.includes(ext)) return 'image';
  if (['srt', 'vtt', 'ass'].includes(ext)) return 'subtitle';
  return 'other';
}

export async function convertMedia(inputPath: string, targetFmt: string, params: Record<string, any>, outPath: string, onProgress?: ProgressFn): Promise<void> {
  const fmt = targetFmt.toLowerCase().replace('.', '');
  const inputCls = mediaClass(inputPath);
  const info = ['video', 'gif', 'audio'].includes(inputCls) ? await probeMedia(inputPath) : {};
  const targetCls = mediaClass(fmt);
  // Subtitle conversion
  if (inputCls === 'subtitle' && targetCls === 'subtitle') {
    const cues = parseSubtitle(readFileSync(inputPath, 'utf8'));
    writeFileSync(outPath, fmt === 'vtt' ? buildVtt(cues) : buildSrt(cues), 'utf8');
    onProgress?.(100);
    return;
  }
  if (targetCls === 'gif') {
    if (inputCls === 'image') {
      // single image -> short static GIF
      await runFFmpeg(['-loop', '1', '-t', '1.5', '-i', inputPath, '-vf', `fps=10,scale=${Math.min(640, Number(params.maxWidth || 560))}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`, outPath], { totalDuration: 1.5, onProgress });
    } else {
      await makeGif(inputPath, { fps: Number(params.fps || 12), width: Number(params.maxWidth || 560), duration: Number(params.duration || 0), loop: 0 }, outPath, onProgress);
    }
    return;
  }
  if (targetCls === 'image') {
    const target = fmt === 'jpg' ? 'jpeg' : fmt;
    let p = sharp(inputPath, { animated: fmt === 'webp', failOn: 'none' });
    if (params.maxWidth) p = p.resize({ width: Number(params.maxWidth), withoutEnlargement: false });
    if (params.quality) {
      if (target === 'png') p = p.png({ compressionLevel: 9 });
      else if (target === 'webp') p = p.webp({ quality: Number(params.quality) });
      else if (target === 'avif') p = p.avif({ quality: Number(params.quality) });
      else p = p.jpeg({ quality: Number(params.quality), mozjpeg: true });
    } else {
      if (target === 'png') p = p.png();
      else if (target === 'webp') p = p.webp({ quality: 90 });
      else if (target === 'avif') p = p.avif({ quality: 60 });
      else p = p.jpeg({ quality: 90, mozjpeg: true });
    }
    await p.toFile(outPath);
    onProgress?.(100);
    return;
  }
  if (targetCls === 'audio') {
    const codec = fmt === 'wav' ? ['-c:a', 'pcm_s16le'] : fmt === 'flac' ? ['-c:a', 'flac'] : fmt === 'ogg' || fmt === 'opus' ? ['-c:a', 'libopus', '-b:a', '160k'] : fmt === 'm4a' || fmt === 'aac' ? ['-c:a', 'aac', '-b:a', '256k'] : ['-c:a', 'libmp3lame', '-b:a', String(params.bitrate || '256k')];
    const filters = params.volume ? ['-af', `volume=${Number(params.volume)}`] : [];
    await runFFmpeg(['-i', inputPath, '-vn', ...filters, ...codec, outPath], { totalDuration: info.duration, onProgress });
    return;
  }
  if (targetCls === 'video') {
    const crf = Math.max(14, Math.min(36, Number(params.crf || (params.quality === 'low' ? 30 : params.quality === 'high' ? 18 : 23))));
    const maxW = params.maxWidth ? Number(params.maxWidth) : 0;
    const scale = maxW ? `scale='min(${maxW},iw)':-2:flags=lanczos,` : '';
    const vf = `${scale}format=yuv420p`;
    const args = ['-i', inputPath];
    if (fmt === 'webm') {
      args.push('-vf', vf, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', String(crf + 6), '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1');
      if (info.hasAudio) args.push('-c:a', 'libopus', '-b:a', '160k');
    } else if (fmt === 'mov') {
      args.push('-vf', vf, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart');
    } else {
      args.push('-vf', vf, '-c:v', 'libx264', '-preset', params.quality === 'high' ? 'medium' : 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p');
      if (info.hasAudio) args.push('-c:a', 'aac', '-b:a', '256k');
      else args.push('-an');
      args.push('-movflags', '+faststart');
    }
    args.push(outPath);
    await runFFmpeg(args, { totalDuration: info.duration, onProgress });
    return;
  }
  throw new Error(`Conversion from ${inputCls} to .${fmt} is not supported by the local converter.`);
}

// ---------- Timeline renderer ----------

export type TimelineTransition = 'cut' | 'fade' | 'dissolve' | 'wipe-left' | 'wipe-right' | 'slide-left' | 'slide-right' | 'slide-up' | 'zoom-in' | 'circle-open';

export type TimelineLook = 'none' | 'cinematic' | 'warm' | 'cool' | 'noir' | 'vivid' | 'tealorange' | 'vintage' | 'vhs' | 'dream';

export type TimelineClip = {
  id: string;
  track: number; // 0 = base video, 1 = overlay video, 2+ = audio tracks
  kind: 'video' | 'image' | 'audio';
  assetId: string;
  assetPath: string;
  start: number;
  duration: number;
  inPoint: number;
  speed?: number;
  volume?: number;
  reversed?: boolean;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  transition?: TimelineTransition;
  /** Color look preset rendered by FFmpeg (eq, colorbalance, curves, noise, ...). */
  look?: TimelineLook;
  overlayScale?: number;
  overlayX?: number;
  overlayY?: number;
  opacity?: number;
  chromaKey?: boolean;
  label?: string;
};

export type TimelineText = {
  start: number;
  end: number;
  text: string;
  fontSize?: number;
  color?: string;
  position?: 'top' | 'center' | 'bottom';
  font?: string;
  background?: boolean;
};

export type TimelineRenderOptions = {
  width: number;
  height: number;
  fps: number;
  clips: TimelineClip[];
  texts: TimelineText[];
  format?: 'mp4' | 'webm' | 'mov';
  crf?: number;
  onProgress?: ProgressFn;
};

export async function renderTimeline(opts: TimelineRenderOptions, outPath: string): Promise<{ duration: number }> {
  const W = Math.max(256, Math.round(opts.width || 1280));
  const H = Math.max(256, Math.round(opts.height || 720));
  const fps = Math.max(12, Math.min(60, Math.round(opts.fps || 30)));
  const onProgress = (p: number) => opts.onProgress?.(Math.min(99, p));
  const work = join(TMP_DIR, `tl_${uid()}`);
  mkdirSync(work, { recursive: true });
  const cleanup: string[] = [];
  try {
    const baseClips = opts.clips.filter((c) => c.track === 0 && (c.kind === 'video' || c.kind === 'image')).sort((a, b) => a.start - b.start);
    const overlayClips = opts.clips.filter((c) => c.track === 1 && (c.kind === 'video' || c.kind === 'image')).sort((a, b) => a.start - b.start);
    const audioClips = opts.clips.filter((c) => c.kind === 'audio' || ((c.track === 0 || c.track === 1) && c.kind === 'video' && (c.volume ?? 0) > 0)).sort((a, b) => a.start - b.start);
    if (!baseClips.length) throw new Error('Add at least one video or image clip to track V1 before exporting.');
    const totalDuration = Math.max(...baseClips.map((c) => c.start + c.duration), ...overlayClips.map((c) => c.start + c.duration), ...opts.texts.map((t) => t.end), ...audioClips.map((c) => c.start + c.duration), 1);
    const XFADE_TRANSITION: Record<string, string> = {
      dissolve: 'fade', 'wipe-left': 'wipeleft', 'wipe-right': 'wiperight', 'slide-left': 'slideleft', 'slide-right': 'slideright',
      'slide-up': 'slideup', 'zoom-in': 'zoomin', 'circle-open': 'circleopen',
    };
    const LOOK_FILTERS: Record<string, string> = {
      cinematic: 'eq=contrast=1.08:brightness=-0.01:saturation=0.94,colorbalance=rs=-0.05:bs=0.07:rm=0.03:bm=-0.03:rh=0.05:bh=-0.04',
      warm: 'colorbalance=rs=0.05:gs=0.01:bs=-0.05:rm=0.05:gm=0.02:bm=-0.05:rh=0.04:gh=0.01:bh=-0.04,eq=contrast=1.04:saturation=1.08',
      cool: 'colorbalance=rs=-0.05:bs=0.06:rm=-0.04:bm=0.06:rh=-0.03:bh=0.05,eq=contrast=1.04:saturation=1.02',
      noir: 'hue=s=0,eq=contrast=1.22:brightness=-0.02,unsharp=5:5:0.5',
      vivid: 'eq=contrast=1.08:saturation=1.3:brightness=0.01,vibrance=intensity=0.2',
      tealorange: 'eq=contrast=1.08:saturation=1.12,colorbalance=rs=-0.08:bs=0.1:rm=0.05:bm=-0.05:rh=0.08:gh=0.01:bh=-0.07',
      vintage: "curves=r='0/0.06 0.5/0.52 1/0.95':g='0/0.05 0.5/0.47 1/0.86':b='0/0.04 0.5/0.4 1/0.75',eq=saturation=0.85:contrast=0.96,noise=alls=5:allf=t",
      vhs: 'eq=contrast=0.93:saturation=1.15:brightness=0.02,rgbashift=rh=-2:bh=2,noise=alls=9:allf=t',
      dream: 'gblur=sigma=1.2,eq=brightness=0.04:contrast=0.9:saturation=1.08,colorbalance=rs=0.03:bs=0.04:rh=0.02:bh=0.02',
    };
    type SegFile = { file: string; xfade?: { type: string; dur: number; at: number } };
    const segmentFiles: SegFile[] = [];
    let cursor = 0;
    let segIndex = 0;
    let prevClip: TimelineClip | null = null;
    const buildBaseSegment = async (clip: TimelineClip, index: number, segDur: number) => {
      const out = join(work, `seg_${index}.mp4`);
      cleanup.push(out);
      const speed = Math.max(0.25, Math.min(4, clip.speed || 1));
      const filters: string[] = [];
      const args: string[] = [];
      const needPad = segDur > clip.duration + 0.02;
      if (clip.kind === 'image') {
        args.push('-loop', '1', '-framerate', String(fps), '-t', (segDur + 0.25).toFixed(3), '-i', clip.assetPath);
        filters.push(`scale=${W}:${H}:force_original_aspect_ratio=decrease`, `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black`, `setsar=1`, `fps=${fps}`);
      } else {
        const srcDur = Math.max(0.05, segDur * speed);
        if (clip.reversed) {
          args.push('-sseof', `-${(clip.inPoint + srcDur + 0.1).toFixed(3)}`, '-t', (srcDur + 0.1).toFixed(3), '-i', clip.assetPath);
          filters.push(`reverse`, `setpts=(PTS-STARTPTS)/${speed}`);
        } else {
          args.push('-ss', clip.inPoint.toFixed(3), '-t', (srcDur + 0.05).toFixed(3), '-i', clip.assetPath);
          filters.push(`setpts=(PTS-STARTPTS)/${speed}`);
        }
        filters.push(`scale=${W}:${H}:force_original_aspect_ratio=decrease`, `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black`, `setsar=1`, `fps=${fps}`);
      }
      const lookFilter = LOOK_FILTERS[String(clip.look || 'none')];
      if (lookFilter) filters.push(lookFilter);
      const b = Number(clip.brightness ?? 0);
      const c = Number(clip.contrast ?? 1);
      const s = Number(clip.saturation ?? 1);
      if (b !== 0 || c !== 1 || s !== 1) filters.push(`eq=brightness=${Math.max(-1, Math.min(1, b))}:contrast=${Math.max(0, Math.min(3, c))}:saturation=${Math.max(0, Math.min(3, s))}`);
      if (clip.transition === 'fade') filters.push(`fade=t=in:st=0:d=0.25`, `fade=t=out:st=${Math.max(0, clip.duration - 0.25).toFixed(3)}:d=0.25`);
      if (needPad) filters.push(`tpad=stop_mode=clone:stop_duration=${(segDur - clip.duration + 0.4).toFixed(3)}`);
      filters.push(`format=yuv420p`);
      args.push('-an', '-vf', filters.join(','), '-r', String(fps), '-t', segDur.toFixed(3), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', out);
      await runFFmpeg(args, { totalDuration: segDur });
      return out;
    };
    const pushGap = async (dur: number) => {
      if (dur <= 0.02) return;
      const gapFile = join(work, `gap_${segIndex}.mp4`);
      cleanup.push(gapFile);
      await runFFmpeg(['-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=${fps}:d=${dur.toFixed(3)}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-pix_fmt', 'yuv420p', '-t', dur.toFixed(3), gapFile]);
      segmentFiles.push({ file: gapFile });
      segIndex++;
    };
    for (const clip of baseClips) {
      const gap = Math.max(0, clip.start - cursor);
      const rawTr = clip.transition && clip.transition !== 'cut' && clip.transition !== 'fade' ? String(clip.transition) : '';
      const xfType = rawTr ? XFADE_TRANSITION[rawTr] : '';
      const adjacent = Boolean(xfType) && gap <= 0.06 && prevClip !== null;
      if (xfType && adjacent) {
        // Cross-clip transition at the cut point: the new clip's segment gets the transition length added
        // (extra source footage, or a cloned last frame when the source ends), so later clips stay in sync.
        const trDur = Math.max(0.15, Math.min(0.5, Math.min(clip.duration, prevClip?.duration ?? clip.duration) * 0.45));
        const file = await buildBaseSegment(clip, segIndex, clip.duration + trDur);
        segmentFiles.push({ file, xfade: { type: xfType, dur: trDur, at: clip.start - trDur } });
        segIndex++;
      } else if (xfType) {
        // First clip, or a clip after a gap: reveal through the transition from black inside the clip's own time.
        const trDur = Math.max(0.15, Math.min(0.5, clip.duration * 0.4));
        if (gap > 0.02) await pushGap(gap);
        const raw = await buildBaseSegment(clip, segIndex, clip.duration);
        const blk = join(work, `blk_${segIndex}.mp4`);
        cleanup.push(blk);
        await runFFmpeg(['-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=${fps}:d=${trDur.toFixed(3)}`, '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', '-pix_fmt', 'yuv420p', '-t', trDur.toFixed(3), blk], { totalDuration: trDur });
        const out = join(work, `pre_${segIndex}.mp4`);
        cleanup.push(out);
        await runFFmpeg(['-i', blk, '-i', raw, '-filter_complex', `[0:v]settb=AVTB,setpts=PTS-STARTPTS,fps=${fps},format=yuv420p[b];[1:v]settb=AVTB,setpts=PTS-STARTPTS,fps=${fps},format=yuv420p[c];[b][c]xfade=transition=${xfType}:duration=${trDur.toFixed(3)}:offset=0[v]`, '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-t', clip.duration.toFixed(3), out], { totalDuration: clip.duration });
        cleanup.push(raw);
        segmentFiles.push({ file: out });
        segIndex++;
      } else {
        if (gap > 0.02) await pushGap(gap);
        const file = await buildBaseSegment(clip, segIndex, clip.duration);
        segmentFiles.push({ file });
        segIndex++;
      }
      cursor = clip.start + clip.duration;
      prevClip = clip;
    }
    const baseEnd = Math.max(cursor, ...baseClips.map((c) => c.start + c.duration));
    // Assemble the silent base video: fast concat copy when there is no cross-clip transition,
    // or a filter graph with xfade / concat steps when transitions are present.
    let current = join(work, 'base.mp4');
    cleanup.push(current);
    const hasXfade = segmentFiles.some((s) => s.xfade);
    if (!hasXfade) {
      const concatList = join(work, 'concat.txt');
      cleanup.push(concatList);
      writeFileSync(concatList, segmentFiles.map((s) => `file '${s.file.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
      await runFFmpeg(['-f', 'concat', '-safe', '0', '-i', concatList, '-c', 'copy', current], { totalDuration, onProgress: (p) => onProgress(p * 0.3) });
    } else {
      const args: string[] = [];
      for (const s of segmentFiles) args.push('-i', s.file);
      const parts: string[] = [`[0:v]settb=AVTB,setpts=PTS-STARTPTS,fps=${fps},format=yuv420p[v0]`];
      let prevLabel = '[v0]';
      let combinedDur = 0;
      try { combinedDur = Number((await probeMedia(segmentFiles[0].file)).duration) || 0; } catch {}
      for (let i = 1; i < segmentFiles.length; i++) {
        const seg = segmentFiles[i];
        let segDurActual = 0;
        try { segDurActual = Number((await probeMedia(seg.file)).duration) || 0; } catch {}
        parts.push(`[${i}:v]settb=AVTB,setpts=PTS-STARTPTS,fps=${fps},format=yuv420p[si${i}]`);
        const outLabel = `[v${i}]`;
        if (seg.xfade) {
          const dur = seg.xfade.dur;
          const maxOffset = Math.max(0, combinedDur - dur - 0.02);
          const offset = Math.max(0, Math.min(seg.xfade.at, maxOffset));
          parts.push(`${prevLabel}[si${i}]xfade=transition=${seg.xfade.type}:duration=${dur.toFixed(3)}:offset=${offset.toFixed(3)}${outLabel}`);
          combinedDur = offset + Math.max(dur, segDurActual || dur + 0.5);
        } else {
          parts.push(`${prevLabel}[si${i}]concat=n=2:v=1:a=0${outLabel}`);
          combinedDur += segDurActual;
        }
        prevLabel = outLabel;
      }
      args.push('-filter_complex', parts.join(';'), '-map', prevLabel, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-t', Math.max(0.1, baseEnd).toFixed(3), current);
      await runFFmpeg(args, { totalDuration: Math.max(0.1, baseEnd), onProgress: (p) => onProgress(p * 0.3) });
    }

    // Overlay clips on V2 (full frame or picture-in-picture, optional chroma key).
    let overlayStep = 0;
    for (const clip of overlayClips) {
      overlayStep++;
      const ov = join(work, `ov_${overlayStep}.mp4`);
      cleanup.push(ov);
      const speed = Math.max(0.25, Math.min(4, clip.speed || 1));
      const oArgs: string[] = [];
      let srcDur = Math.max(0.1, clip.duration * speed);
      if (clip.kind === 'image') oArgs.push('-loop', '1', '-framerate', String(fps), '-t', (clip.duration + 0.2).toFixed(3), '-i', clip.assetPath);
      else oArgs.push('-ss', clip.inPoint.toFixed(3), '-t', (srcDur + 0.05).toFixed(3), '-i', clip.assetPath);
      const scalePct = Math.max(10, Math.min(100, clip.overlayScale ?? 100));
      const ow = Math.max(2, Math.round((W * scalePct) / 100 / 2) * 2);
      const ofilters: string[] = [];
      if (clip.kind === 'video') ofilters.push(`setpts=(PTS-STARTPTS)/${speed}`);
      ofilters.push(`scale=${ow}:-2`, `fps=${fps}`, 'format=yuva420p');
      if (clip.transition && clip.transition !== 'cut') ofilters.push(`fade=t=in:st=0:d=0.25:alpha=1`, `fade=t=out:st=${Math.max(0, clip.duration - 0.25).toFixed(3)}:d=0.25:alpha=1`);
      if (clip.chromaKey) ofilters.push('chromakey=0x00ff00:0.28:0.08');
      if ((clip.opacity ?? 1) < 1) ofilters.push(`colorchannelmixer=aa=${Math.max(0, Math.min(1, clip.opacity ?? 1))}`);
      oArgs.push('-an', '-vf', ofilters.join(','), '-t', clip.duration.toFixed(3), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', '-pix_fmt', 'yuva420p', ov);
      await runFFmpeg(oArgs, { totalDuration: clip.duration });
      const next = join(work, `ovpass_${overlayStep}.mp4`);
      cleanup.push(next);
      const x = clip.overlayX !== undefined ? `W*${(clip.overlayX / 100).toFixed(3)}` : `(W-w)*${((clip.overlayX ?? (scalePct < 100 ? 0.94 : 0)) as number).toFixed(3)}`;
      const y = clip.overlayY !== undefined ? `H*${(clip.overlayY / 100).toFixed(3)}` : `(H-h)*${((clip.overlayY ?? (scalePct < 100 ? 0.9 : 0)) as number).toFixed(3)}`;
      await runFFmpeg(['-i', current, '-i', ov, '-filter_complex', `[0:v][1:v]overlay=x=${x}:y=${y}:enable='between(t,${clip.start.toFixed(3)},${(clip.start + clip.duration).toFixed(3)})':eof_action=pass[v]`, '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-t', totalDuration.toFixed(3), next], { totalDuration, onProgress: (p) => onProgress(30 + p * 0.3) });
      current = next;
    }

    // Subtitles / titles: every cue keeps its own size, color, position and box background.
    if (opts.texts.length) {
      const assPath = join(work, 'titles.ass');
      cleanup.push(assPath);
      const marginV = Math.round(H * 0.08);
      const header = `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial Black,54,&H00FFFFFF,&H000000FF,&H00000000,&H99000000,-1,0,0,0,100,100,0,0,1,3,2,2,40,40,${marginV},1\nStyle: Boxed,Arial Black,54,&H00FFFFFF,&H000000FF,&H99000000,&H99000000,-1,0,0,0,100,100,0,0,3,10,0,2,40,40,${marginV},1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
      let events = '';
      for (const t of opts.texts) {
        const raw = String(t.text || '').replace(/\r?\n/g, '\\N').replace(/[{}]/g, '');
        if (!raw.trim()) continue;
        const fs = Math.max(10, Math.min(240, Math.round((Number(t.fontSize) || 54) * (H / 720))));
        const color = assColor(/^#[0-9a-fA-F]{6}$/.test(String(t.color || '')) ? String(t.color) : '#ffffff');
        const align = t.position === 'top' ? 8 : t.position === 'center' ? 5 : 2;
        const boxed = Boolean(t.background);
        const styleName = boxed ? 'Boxed' : 'Default';
        const tags = `{\\an${align}\\fs${fs}\\c&H${color.slice(4)}&\\3c&H000000&\\3a&H${boxed ? '66' : '00'}&\\bord${boxed ? 10 : 3}\\shad${boxed ? 0 : 2}\\fad(140,140)}`;
        events += `Dialogue: 0,${assTime(Math.max(0, t.start))},${assTime(Math.max(t.start + 0.1, t.end))},${styleName},,0,0,0,,${tags}${raw}\n`;
      }
      if (events) {
        writeFileSync(assPath, header + events, 'utf8');
        const next = join(work, 'titled.mp4');
        cleanup.push(next);
        await runFFmpeg(['-i', current, '-vf', `ass='${escFilterPath(assPath)}'`, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-t', totalDuration.toFixed(3), next], { totalDuration, onProgress: (p) => onProgress(60 + p * 0.15) });
        current = next;
      }
    }

    // Audio mix
    if (audioClips.length) {
      const aArgs: string[] = [];
      const aFilters: string[] = [];
      let count = 0;
      for (const clip of audioClips) {
        if (!existsSync(clip.assetPath)) continue;
        const speed = Math.max(0.25, Math.min(4, clip.speed || 1));
        const srcDur = Math.max(0.05, clip.duration * speed);
        const idx = count;
        aArgs.push('-ss', Math.max(0, clip.inPoint || 0).toFixed(3), '-t', (srcDur + 0.05).toFixed(3), '-i', clip.assetPath);
        const parts = [`atrim=0:${Math.min(clip.duration, srcDur).toFixed(3)}`, 'asetpts=PTS-STARTPTS'];
        if (Math.abs(speed - 1) > 0.01) parts.push(`atempo=${speed}`);
        parts.push(`volume=${Math.max(0, Math.min(3, clip.volume ?? (clip.kind === 'audio' ? 1 : 0)))}`);
        parts.push(`adelay=${Math.round(clip.start * 1000)}|${Math.round(clip.start * 1000)}`);
        aFilters.push(`[${idx}:a]${parts.join(',')}[a${idx}]`);
        count++;
      }
      if (count > 0) {
        if (count === 1) aFilters.push(`[a0]apad=whole_dur=${totalDuration.toFixed(3)},atrim=0:${totalDuration.toFixed(3)},alimiter=limit=0.95[aout]`);
        else aFilters.push(`${Array.from({ length: count }, (_, i) => `[a${i}]`).join('')}amix=inputs=${count}:duration=longest:normalize=0,apad=whole_dur=${totalDuration.toFixed(3)},atrim=0:${totalDuration.toFixed(3)},alimiter=limit=0.95[aout]`);
        const muxed = join(work, 'final.mp4');
        cleanup.push(muxed);
        await runFFmpeg([...aArgs, '-i', current, '-filter_complex', aFilters.join(';'), '-map', `${count}:v`, '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-t', totalDuration.toFixed(3), '-movflags', '+faststart', muxed], { totalDuration, onProgress: (p) => onProgress(75 + p * 0.15) });
        current = muxed;
      }
    }
    // Final encode to requested format/quality.
    const fmt = opts.format || 'mp4';
    const crf = Math.max(14, Math.min(35, Number(opts.crf || 20)));
    if (fmt === 'webm') {
      await runFFmpeg(['-i', current, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', String(crf + 6), '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1', '-c:a', 'libopus', '-b:a', '192k', outPath], { totalDuration, onProgress: (p) => onProgress(90 + p * 0.1) });
    } else if (fmt === 'mov') {
      await runFFmpeg(['-i', current, '-c:v', 'libx264', '-preset', 'fast', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', outPath], { totalDuration, onProgress: (p) => onProgress(90 + p * 0.1) });
    } else {
      await runFFmpeg(['-i', current, '-c', 'copy', '-movflags', '+faststart', outPath], { totalDuration, onProgress: (p) => onProgress(90 + p * 0.1) });
    }
    return { duration: totalDuration };
  } finally {
    try {
      if (work && existsSync(work)) {
        // Clean intermediate files recursively.
        const { rmSync } = await import('node:fs');
        rmSync(work, { recursive: true, force: true });
      }
    } catch {}
  }
}

// ---------- Highlight detection (signal-based) ----------

export type DetectedMoment = { start: number; end: number; score: number; tags: string[]; title: string; rank?: number };

async function legacyAnalyzeHighlights(videoPath: string, opts: { profile?: string; count?: number; minDur?: number; maxDur?: number } = {}): Promise<{ duration: number; moments: DetectedMoment[]; events: { time: number; energy: number; scene: number }[] }> {
  const info = await probeMedia(videoPath);
  const duration = info.duration || 0;
  if (!duration) throw new Error('Could not read video duration.');
  const profile = (opts.profile || 'universal').toLowerCase();
  const profileCfg: Record<string, { energy: number; scene: number; minGap: number }> = {
    universal: { energy: 0.65, scene: 0.35, minGap: 3 },
    fps: { energy: 0.55, scene: 0.45, minGap: 2.5 },
    battle_royale: { energy: 0.45, scene: 0.55, minGap: 4 },
    horror: { energy: 0.8, scene: 0.2, minGap: 5 },
    racing: { energy: 0.6, scene: 0.4, minGap: 4 },
    chat: { energy: 0.9, scene: 0.1, minGap: 6 },
  };
  const cfg = profileCfg[profile] || profileCfg.universal;
  const energyPerSec = new Array(Math.max(1, Math.ceil(duration))).fill(-60);
  let sceneEvents: { time: number; score: number }[] = [];

  if (info.hasAudio) {
    try {
      const res = await runCmd(FFMPEG, ['-hide_banner', '-i', videoPath, '-vn', '-af', 'aresample=8000,asetnsamples=n=8000,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level', '-f', 'null', '-'], 120000);
      const lines = res.stderr.split('\n');
      let curTime = 0;
      for (const line of lines) {
        const tm = line.match(/pts_time:([0-9.]+)/);
        if (tm) curTime = Number(tm[1]);
        const rm = line.match(/RMS_level=(-?[0-9.]+|nan|-inf)/i);
        if (rm) {
          const v = rm[1].toLowerCase().includes('inf') || rm[1].toLowerCase() === 'nan' ? -60 : Number(rm[1]);
          const sec = Math.min(energyPerSec.length - 1, Math.max(0, Math.floor(curTime)));
          energyPerSec[sec] = Math.max(energyPerSec[sec], v);
        }
      }
    } catch {}
  }
  try {
    const res = await runCmd(FFMPEG, ['-hide_banner', '-i', videoPath, '-an', '-vf', "select='gt(scene,0.18)',metadata=print:key=lavfi.scene_score", '-f', 'null', '-'], 120000);
    const lines = res.stderr.split('\n');
    let curTime = 0;
    for (const line of lines) {
      const tm = line.match(/pts_time:([0-9.]+)/);
      if (tm) curTime = Number(tm[1]);
      const sm = line.match(/lavfi\.scene_score=([0-9.]+)/);
      if (sm) sceneEvents.push({ time: curTime, score: Number(sm[1]) });
    }
  } catch {}

  // Normalize energy (dB) to 0..1 and combine with scene cut activity.
  const loud = energyPerSec.map((v) => Math.max(0, Math.min(1, (v + 45) / 30)));
  const windows: { start: number; end: number; score: number; energy: number; scenes: number }[] = [];
  const winLen = 2;
  for (let t = 0; t < duration - 0.5; t += 1) {
    const e = loud.slice(Math.floor(t), Math.floor(t) + winLen);
    const avgE = e.length ? e.reduce((a, b) => a + b, 0) / e.length : 0;
    const maxE = e.length ? Math.max(...e) : 0;
    const sceneHits = sceneEvents.filter((s) => s.time >= t && s.time < t + winLen);
    const sceneStrength = Math.min(1, sceneHits.reduce((a, s) => a + s.score * 2.2, 0));
    const raw = (0.65 * avgE + 0.35 * maxE) * cfg.energy + sceneStrength * cfg.scene;
    windows.push({ start: t, end: Math.min(duration, t + winLen), score: raw, energy: avgE, scenes: sceneHits.length });
  }
  const sorted = [...windows].sort((a, b) => b.score - a.score);
  const count = Math.max(1, Math.min(12, Number(opts.count || 5)));
  const minDur = Math.max(3, Number(opts.minDur || 8));
  const maxDur = Math.max(minDur, Number(opts.maxDur || 18));
  const chosen: typeof windows = [];
  for (const w of sorted) {
    if (chosen.length >= count) break;
    const center = w.start + 1;
    if (chosen.some((c) => Math.abs(c.start + 1 - center) < Math.max(cfg.minGap, minDur * 0.65))) continue;
    chosen.push(w);
  }
  chosen.sort((a, b) => b.score - a.score);
  const maxScore = chosen[0]?.score || 1;
  const moments: DetectedMoment[] = chosen.map((w, i) => {
    const dur = Math.min(maxDur, minDur + Math.round((1 - w.score / maxScore) * (maxDur - minDur)));
    // Place more lead-in than tail so reactions land inside the clip.
    const start = Math.max(0, Math.min(duration - Math.min(dur, duration), w.start - 1.5));
    const end = Math.min(duration, start + Math.min(dur, duration));
    const tags: string[] = [];
    if (w.energy > 0.55) tags.push('loud reaction');
    if (w.scenes >= 2) tags.push('fast action');
    else if (w.scenes === 1) tags.push('scene cut');
    if (w.energy < 0.3 && w.scenes === 0) tags.push('quiet beat');
    if (!tags.length) tags.push('gameplay flow');
    const titles = ['Peak moment', 'Clutch energy', 'High-impact sequence', 'Standout play', 'Big reaction', 'Signature moment'];
    const title = tags.includes('loud reaction') && tags.includes('fast action') ? 'Hype peak' : tags.includes('quiet beat') ? 'Calm before the storm' : tags.includes('fast action') ? 'Fast action cut' : titles[i % titles.length];
    return { start: Number(start.toFixed(2)), end: Number(end.toFixed(2)), score: Number((w.score / maxScore * 100).toFixed(1)), tags, title };
  });
  const events: { time: number; energy: number; scene: number }[] = [];
  for (let s = 0; s < energyPerSec.length; s++) {
    const scene = sceneEvents.filter((e) => Math.floor(e.time) === s).reduce((a, e) => a + e.score, 0);
    events.push({ time: s, energy: Number(loud[s].toFixed(3)), scene: Number(Math.min(1, scene).toFixed(3)) });
  }
  return { duration, moments, events };
}

export async function cutClip(inputPath: string, start: number, end: number, opts: { width?: number; height?: number; captions?: boolean; sfx?: boolean }, outPath: string, onProgress?: ProgressFn): Promise<void> {
  const info = await probeMedia(inputPath);
  const dur = Math.max(0.3, end - start);
  const W = opts.width || 0;
  const H = opts.height || 0;
  const vfParts: string[] = [];
  if (W && H) vfParts.push(`scale=${W}:${H}:force_original_aspect_ratio=increase`, `crop=${W}:${H}`);
  vfParts.push('fps=30', 'format=yuv420p');
  await runFFmpeg(['-ss', String(Math.max(0, start)), '-i', inputPath, '-t', String(Math.min(dur, Math.max(0.5, (info.duration || dur) - start))), '-vf', vfParts.join(','), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', outPath], { totalDuration: dur, onProgress });
}

// ---------- Auto Clipper: frame sections + edit templates ----------

export type ClipRect = { x: number; y: number; w: number; h: number };
export type ClipSection = { name: string; src: ClipRect; dst: ClipRect; fit: 'fill' | 'fit'; enabled: boolean };
export type ClipLayout = { sections: ClipSection[]; borders: boolean };
export type DetectedElement = {
  key: string;
  type: 'webcam' | 'vtuber' | 'chat' | 'hud' | 'other';
  label: string;
  note: string;
  src: ClipRect;
  confidence: number;
  method: 'layout-scan' | 'vision';
};

export function elementPosition(cx: number, cy: number): string {
  const h = cx < 0.34 ? 'left' : cx > 0.66 ? 'right' : '';
  const v = cy < 0.34 ? 'top' : cy > 0.66 ? 'bottom' : '';
  if (h && v) return `${v}-${h}`;
  return h || v || 'center';
}
export const CLIP_TEMPLATES = ['clean', 'hype', 'flash', 'montage', 'shake', 'cinematic'] as const;
export type ClipTemplate = (typeof CLIP_TEMPLATES)[number];

function clampUnit(n: number) {
  return Math.max(0, Math.min(1, n));
}

function cleanClipRect(raw: any, fallback: ClipRect): ClipRect {
  const v = (n: any, d: number) => {
    const x = Number(n);
    return Number.isFinite(x) ? clampUnit(x) : d;
  };
  const min = 0.04;
  const x = Math.min(v(raw?.x, fallback.x), 1 - min);
  const y = Math.min(v(raw?.y, fallback.y), 1 - min);
  const w = Math.max(min, Math.min(v(raw?.w, fallback.w), 1 - x));
  const h = Math.max(min, Math.min(v(raw?.h, fallback.h), 1 - y));
  return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)), w: Number(w.toFixed(4)), h: Number(h.toFixed(4)) };
}

export function normalizeClipLayout(input: any): ClipLayout {
  const full: ClipRect = { x: 0, y: 0, w: 1, h: 1 };
  const rawList = Array.isArray(input?.sections) ? input.sections.slice(0, 6) : [];
  const sections: ClipSection[] = [];
  rawList.forEach((s: any, i: number) => {
    if (!s || typeof s !== 'object') return;
    const name = String(s.name || '').trim().slice(0, 28) || `Section ${i + 1}`;
    sections.push({ name, src: cleanClipRect(s.src, full), dst: cleanClipRect(s.dst, full), fit: s.fit === 'fit' ? 'fit' : 'fill', enabled: s.enabled !== false });
  });
  if (!sections.length) sections.push({ name: 'Main video', src: { ...full }, dst: { ...full }, fit: 'fill', enabled: true });
  return { sections, borders: Boolean(input?.borders) };
}

export function normalizeClipTemplate(input: any): ClipTemplate {
  const v = String(input || 'clean');
  return (CLIP_TEMPLATES as readonly string[]).includes(v) ? (v as ClipTemplate) : 'clean';
}

function clipEffect(template: ClipTemplate, W: number, H: number, dur: number, fps: number): string {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const twoX = `scale=${W * 2}:${H * 2}:flags=bicubic`;
  const zoom = (z: string, extra = '') => `${twoX},zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=${fps},setsar=1${extra}`;
  if (template === 'hype') return zoom(`1.06+0.07*sin(2*PI*on/${Math.round(fps * 1.2)})`);
  if (template === 'montage') {
    const hold = Math.max(6, Math.round(fps * 1.2));
    return `${zoom(`if(eq(mod(floor(on/${hold}),2),0),1.02,1.17)`)},eq=contrast=1.08:saturation=1.25,drawbox=x=0:y=0:w=iw:h=ih:color=white@0.75:t=fill:enable='lt(mod(t,1.2),0.08)'`;
  }
  if (template === 'flash') {
    return `eq=contrast=1.06:saturation=1.22,drawbox=x=0:y=0:w=iw:h=ih:color=white@0.7:t=fill:enable='lt(t,0.1)+gt(mod(t,2.4),2.3)'`;
  }
  if (template === 'shake') {
    const sw = even(W * 1.12);
    const sh = even(H * 1.12);
    return `scale=${sw}:${sh}:flags=bicubic,crop=${W}:${H}:x='(iw-ow)/2+(iw-ow)/2*0.72*sin(t*8.1)':y='(ih-oh)/2+(ih-oh)/2*0.72*sin(t*6.7+1.3)'`;
  }
  if (template === 'cinematic') {
    const frames = Math.max(1, Math.round(dur * fps));
    const bar = Math.min(even(H * 0.07), even(H * 0.16), even(W * 0.16));
    return zoom(`min(1.1,1.02+0.08*on/${frames})`, `,eq=contrast=1.1:saturation=0.9:brightness=-0.02,vignette=PI/4.5,drawbox=x=0:y=0:w=iw:h=${bar}:color=black:t=fill,drawbox=x=0:y=ih-${bar}:w=iw:h=${bar}:color=black:t=fill`);
  }
  return '';
}

// Compose a clip from source sections, then apply an optional edit template.
export async function renderClip(inputPath: string, start: number, end: number, opts: { width?: number; height?: number; layout?: any; template?: any; audio?: { level?: boolean; denoise?: boolean } }, outPath: string, onProgress?: ProgressFn): Promise<{ layout: ClipLayout; template: ClipTemplate }> {
  const info = await probeMedia(inputPath);
  const span = Math.max(0.5, end - start);
  const remaining = Math.max(0.5, (info.duration || span) - start);
  const dur = Math.max(0.3, Math.min(span, remaining));
  const W = Math.max(16, Math.round(Number(opts.width) || 1080));
  const H = Math.max(16, Math.round(Number(opts.height) || 1920));
  const fps = 30;
  const layout = normalizeClipLayout(opts.layout);
  const template = normalizeClipTemplate(opts.template);
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const pxRect = (r: ClipRect) => {
    const x = Math.max(0, Math.min(W - 2, Math.floor((r.x * W) / 2) * 2));
    const y = Math.max(0, Math.min(H - 2, Math.floor((r.y * H) / 2) * 2));
    const w = Math.max(2, Math.min(W - x, even(r.w * W)));
    const h = Math.max(2, Math.min(H - y, even(r.h * H)));
    return { x, y, w, h };
  };
  // Only checked sections go into the output. If every box is unchecked, keep the full frame.
  let sections = layout.sections.filter((s) => s.enabled);
  if (!sections.length) sections = [{ name: 'Main video', src: { x: 0, y: 0, w: 1, h: 1 }, dst: { x: 0, y: 0, w: 1, h: 1 }, fit: 'fill', enabled: true }];
  const activeLayout: ClipLayout = { sections, borders: layout.borders };
  const parts: string[] = [];
  const n = sections.length;
  parts.push(`color=c=0x070a08:s=${W}x${H}:r=${fps}:d=${dur.toFixed(3)}[cbase]`);
  if (n > 1) parts.push(`[0:v]split=${n}${sections.map((_, i) => `[s${i}]`).join('')}`);
  sections.forEach((sec, i) => {
    const s = sec.src;
    const d = pxRect(sec.dst);
    const scaleMode = sec.fit === 'fit' ? 'decrease' : 'increase';
    const fitTail = sec.fit === 'fit'
      ? `,pad=${d.w}:${d.h}:(ow-iw)/2:(oh-ih)/2:color=0x070a08`
      : `,crop=${d.w}:${d.h}`;
    const input = n === 1 ? '[0:v]' : `[s${i}]`;
    parts.push(`${input}crop=w='max(2,floor(iw*${s.w}/2)*2)':h='max(2,floor(ih*${s.h}/2)*2)':x='floor(iw*${s.x}/2)*2':y='floor(ih*${s.y}/2)*2',scale=${d.w}:${d.h}:force_original_aspect_ratio=${scaleMode}${fitTail},setsar=1,fps=${fps},setpts=PTS-STARTPTS[v${i}]`);
  });
  let prev = 'cbase';
  sections.forEach((sec, i) => {
    const d = pxRect(sec.dst);
    const out = `o${i}`;
    parts.push(`[${prev}][v${i}]overlay=x=${d.x}:y=${d.y}:eof_action=pass:shortest=0[${out}]`);
    prev = out;
  });
  if (layout.borders) {
    const t = Math.max(2, Math.round(Math.min(W, H) * 0.003));
    const boxes = sections.map((sec) => {
      const d = pxRect(sec.dst);
      return `drawbox=x=${d.x}:y=${d.y}:w=${d.w}:h=${d.h}:color=white@0.55:t=${t}`;
    }).join(',');
    parts.push(`[${prev}]${boxes}[comp]`);
    prev = 'comp';
  }
  const effect = clipEffect(template, W, H, dur, fps);
  parts.push(`[${prev}]${effect ? `${effect},` : ''}format=yuv420p[vout]`);
  const audioFilters: string[] = [];
  if (info.hasAudio) {
    if (opts.audio?.denoise) audioFilters.push('highpass=f=70', 'afftdn=nr=8:nf=-38');
    if (opts.audio?.level) audioFilters.push('loudnorm=I=-14:TP=-1.5:LRA=11');
  }
  const args = [
    '-ss', String(Math.max(0, start)), '-t', dur.toFixed(3), '-i', inputPath,
    '-filter_complex', parts.join(';'),
    '-map', '[vout]', '-map', '0:a?', '-r', String(fps), '-t', dur.toFixed(3),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', ...(audioFilters.length ? ['-af', audioFilters.join(',')] : []), '-movflags', '+faststart', outPath,
  ];
  await runFFmpeg(args, { totalDuration: dur, onProgress });
  return { layout: activeLayout, template };
}

export async function extractAudio(inputPath: string, outPath: string, onProgress?: ProgressFn): Promise<void> {
  const info = await probeMedia(inputPath);
  await runFFmpeg(['-i', inputPath, '-vn', '-c:a', 'libmp3lame', '-b:a', '256k', outPath], { totalDuration: info.duration, onProgress });
}

// ---------- Whisper connector ----------

export type WhisperWord = { word: string; start: number; end: number; probability?: number };

export async function transcribeWithWhisper(mediaPath: string, whisperUrl: string, model: string): Promise<{ text: string; segments: { start: number; end: number; text: string; words?: WhisperWord[] }[]; words?: WhisperWord[]; language?: string; engine: string }> {
  if (!whisperUrl) throw new Error('No Whisper endpoint is configured. Add a local OpenAI-compatible Whisper server URL in Settings.');
  const wav = join(TMP_DIR, `whisper_${uid()}.wav`);
  try {
    await runFFmpeg(['-i', mediaPath, '-vn', '-ac', '1', '-ar', '16000', wav]);
    const form = new FormData();
    form.append('file', new Blob([readFileSync(wav)], { type: 'audio/wav' }), 'audio/wav');
    form.append('model', model || 'whisper-1');
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'segment');
    form.append('timestamp_granularities[]', 'word');
    const base = whisperUrl.replace(/\/+$/, '');
    const endpoint = base.endsWith('/transcriptions') ? base : base.endsWith('/v1') ? `${base}/audio/transcriptions` : `${base}/v1/audio/transcriptions`;
    const res = await fetch(endpoint, { method: 'POST', body: form, signal: AbortSignal.timeout(600000) });
    if (!res.ok) throw new Error(`Whisper server returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data: any = await res.json();
    let segments: any[] = Array.isArray(data.segments) ? data.segments : [];
    if (!segments.length && typeof data.text === 'string') {
      // Split plain transcript into readable timed blocks.
      const words = data.text.trim().split(/\s+/);
      const per = 12;
      for (let i = 0; i < words.length; i += per) segments.push({ start: i * 2.5, end: (i + per) * 2.5, text: words.slice(i, i + per).join(' ') });
    }
    const cleanWord = (w: any): WhisperWord | null => {
      const word = String(w?.word ?? w?.text ?? '').trim();
      const start = Number(w?.start);
      const end = Number(w?.end);
      if (!word || !Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
      return { word, start: Math.max(0, start), end: Math.max(start + 0.01, end), ...(Number.isFinite(Number(w?.probability)) ? { probability: Number(w.probability) } : {}) };
    };
    const words: WhisperWord[] = [];
    if (Array.isArray(data.words)) {
      for (const w of data.words) { const c = cleanWord(w); if (c) words.push(c); }
    }
    const segs = segments.map((s) => {
      const sw = Array.isArray(s.words) ? s.words.map(cleanWord).filter(Boolean) as WhisperWord[] : undefined;
      if (sw?.length && !words.length) words.push(...sw);
      return { start: Number(s.start || 0), end: Number(s.end || 0), text: String(s.text || '').trim(), ...(sw?.length ? { words: sw } : {}) };
    }).filter((s) => s.text);
    words.sort((a, b) => a.start - b.start);
    return {
      text: data.text || segs.map((s) => s.text).join(' ').trim(),
      segments: segs,
      ...(words.length ? { words } : {}),
      language: data.language,
      engine: 'Whisper-compatible endpoint',
    };
  } finally {
    try { unlinkSync(wav); } catch {}
  }
}

// ---------- Long-video-safe signal analysis (shared by Auto Clipper and AI Edit) ----------

export type MediaSignals = {
  duration: number;
  hasAudio: boolean;
  silences: { start: number; end: number }[];
  speech: { start: number; end: number }[];
  scenes: { time: number; score: number }[];
  beats: { time: number; strength: number }[];
  bpm: number | null;
  energyPerSec: number[];
  speechPerSec: number[];
  scenePerSec: number[];
  loudnessDb: number[];
  stats: { speechSeconds: number; silenceSeconds: number; sceneCuts: number; peakEnergy: number; bpm: number | null; beatCount: number };
};

export function detectTempo(amp: number[], frameSec: number, duration: number): { bpm: number | null; beats: { time: number; strength: number }[] } {
  const n = amp.length;
  if (n < 24 || duration < 4) return { bpm: null, beats: [] };
  const flux = new Float64Array(n);
  let maxFlux = 0;
  let fluxSum = 0;
  for (let i = 2; i < n; i++) {
    const d = amp[i] - amp[i - 1];
    const f = d > 0 ? d : 0;
    flux[i] = f;
    if (f > maxFlux) maxFlux = f;
    fluxSum += f;
  }
  const meanFlux = fluxSum / Math.max(1, n - 2);
  if (maxFlux < 0.02 || meanFlux < 0.0005) return { bpm: null, beats: [] };
  const scale = Math.max(0.08, maxFlux);
  const nf = new Float64Array(n);
  for (let i = 0; i < n; i++) nf[i] = Math.min(1, flux[i] / scale);
  // Test fractional beat periods on a comb over the onset envelope. Using the exact period
  // (not a rounded integer lag) removes rounding drift and gives an accurate BPM.
  let best = { bpm: 0, score: 0, phase: 0 };
  for (let bpm = 70; bpm <= 180.001; bpm += 0.5) {
    const periodF = 60 / bpm / frameSec;
    if (periodF < 4 || periodF > 62) continue;
    const phases = Math.max(4, Math.round(periodF));
    for (let phI = 0; phI < phases; phI++) {
      const ph = phI * (periodF / phases);
      let s = 0;
      let c = 0;
      for (let k = 0; k < 320; k++) {
        const idx = Math.round(ph + k * periodF);
        if (idx >= n) break;
        s += nf[idx] + 0.5 * nf[Math.min(n - 1, idx + 1)] + 0.5 * nf[Math.max(0, idx - 1)];
        c++;
      }
      const score = c ? s / c : 0;
      if (score > best.score + 1e-9) best = { bpm, score, phase: ph };
    }
  }
  if (!best.bpm || best.score < 0.14) return { bpm: null, beats: [] };
  const exactPeriodFrames = 60 / best.bpm / frameSec;
  const beats: { time: number; strength: number }[] = [];
  const maxBeats = 8000;
  for (let k = 0; k < maxBeats; k++) {
    const idx = best.phase + k * exactPeriodFrames;
    const frameIdx = Math.round(idx);
    if (frameIdx >= n) break;
    const t = idx * frameSec;
    if (t > duration) break;
    const strength = Math.min(1, nf[frameIdx] + 0.5 * nf[Math.min(n - 1, frameIdx + 1)] + 0.5 * nf[Math.max(0, frameIdx - 1)]);
    beats.push({ time: Number(t.toFixed(3)), strength: Number(strength.toFixed(3)) });
  }
  if (beats.length < 4) return { bpm: null, beats: [] };
  return { bpm: Math.round(best.bpm * 10) / 10, beats };
}

// Parse one FFmpeg audio pass that yields per-second RMS loudness and silence regions.
// The pass is audio-only, so it is fast even for multi-hour recordings. No fixed timeout.
async function scanAudioPass(inputPath: string): Promise<{ energyDb: number[]; silences: { start: number; end: number }[] }> {
  const duration = (await probeMedia(inputPath)).duration || 0;
  const energyDb = new Array(Math.max(1, Math.ceil(duration) + 1)).fill(-60);
  const rawRes = await runCmd(FFMPEG, [
    '-hide_banner', '-i', inputPath, '-vn',
    '-af', 'aresample=8000,silencedetect=noise=-35dB:d=0.45,asetnsamples=n=8000,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level',
    '-f', 'null', '-',
  ], 0);
  const silences: { start: number; end: number }[] = [];
  let curTime = 0;
  let openStart: number | null = null;
  for (const line of rawRes.stderr.split('\n')) {
    const ss = line.match(/silence_start:\s*(-?[0-9.]+)/);
    if (ss) {
      const t = Math.max(0, Number(ss[1]));
      if (openStart === null) openStart = t;
    }
    const se = line.match(/silence_end:\s*([0-9.]+)/);
    if (se) {
      const t = Math.max(0, Number(se[1]));
      if (openStart !== null && t > openStart + 0.05) silences.push({ start: Number(openStart.toFixed(3)), end: Number(t.toFixed(3)) });
      openStart = null;
    }
    const tm = line.match(/pts_time:([0-9.]+)/);
    if (tm) curTime = Number(tm[1]);
    const rm = line.match(/RMS_level=(-?[0-9.]+|nan|-inf)/i);
    if (rm) {
      const raw = rm[1].toLowerCase();
      const v = raw.includes('inf') || raw === 'nan' ? -60 : Math.max(-60, Number(rm[1]));
      const sec = Math.min(energyDb.length - 1, Math.max(0, Math.floor(curTime)));
      if (v > energyDb[sec]) energyDb[sec] = v;
    }
  }
  if (openStart !== null && duration > openStart + 0.1) silences.push({ start: Number(openStart.toFixed(3)), end: Number(duration.toFixed(3)) });
  return { energyDb, silences };
}

async function scanBeatPass(inputPath: string, duration: number): Promise<{ bpm: number | null; beats: { time: number; strength: number }[] }> {
  const frameSec = 1102 / 22050;
  try {
    const res = await runCmd(FFMPEG, [
      '-hide_banner', '-i', inputPath, '-vn',
      '-af', 'aresample=22050,highpass=f=35,lowpass=f=160,asetnsamples=n=1102,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level',
      '-f', 'null', '-',
    ], 0);
    const binCount = Math.ceil(duration / frameSec) + 2;
    const amp = new Array(Math.min(binCount, 800000)).fill(0);
    let curTime = 0;
    for (const line of res.stderr.split('\n')) {
      const tm = line.match(/pts_time:([0-9.]+)/);
      if (tm) curTime = Number(tm[1]);
      const rm = line.match(/RMS_level=(-?[0-9.]+|nan|-inf)/i);
      if (rm) {
        const raw = rm[1].toLowerCase();
        const db = raw.includes('inf') || raw === 'nan' ? -80 : Number(rm[1]);
        const a = db <= -59 ? 0 : Math.pow(10, db / 20);
        const idx = Math.min(amp.length - 1, Math.max(0, Math.floor(curTime / frameSec)));
        if (a > amp[idx]) amp[idx] = a;
      }
    }
    return detectTempo(amp, frameSec, duration);
  } catch {
    return { bpm: null, beats: [] };
  }
}

export async function analyzeMediaSignals(inputPath: string, opts: { includeBeats?: boolean } = {}): Promise<MediaSignals> {
  const info = await probeMedia(inputPath);
  const duration = info.duration || 0;
  if (!duration) throw new Error('Could not read the media duration.');
  const secCount = Math.max(1, Math.ceil(duration));

  // 1) Loudness per second + silence regions.
  let energyDb: number[] = new Array(secCount).fill(-60);
  let silences: { start: number; end: number }[] = [];
  if (info.hasAudio) {
    try {
      const pass = await scanAudioPass(inputPath);
      energyDb = pass.energyDb.slice(0, secCount);
      silences = pass.silences.filter((s) => s.end <= duration + 0.5).map((s) => ({ start: Math.min(duration, Math.max(0, s.start)), end: Math.min(duration, Math.max(0, s.end)) })).filter((s) => s.end > s.start + 0.05);
    } catch { /* treat as silent audio */ }
  }
  silences.sort((a, b) => a.start - b.start);
  const mergedSilences: { start: number; end: number }[] = [];
  for (const s of silences) {
    const last = mergedSilences[mergedSilences.length - 1];
    if (last && s.start <= last.end + 0.08) last.end = Math.max(last.end, s.end);
    else mergedSilences.push({ ...s });
  }
  silences = mergedSilences;

  // Speech = everything that is not silence.
  const speech: { start: number; end: number }[] = [];
  let cursor = 0;
  for (const s of silences) {
    if (s.start > cursor + 0.25) speech.push({ start: Number(cursor.toFixed(3)), end: Number((s.start).toFixed(3)) });
    cursor = Math.max(cursor, s.end);
  }
  if (cursor < duration - 0.25) speech.push({ start: Number(cursor.toFixed(3)), end: Number(duration.toFixed(3)) });

  // Per-second speech activity (1 = speech/audio, 0 = silence).
  const speechPerSec = new Array(secCount).fill(0);
  for (const seg of speech) {
    const a = Math.floor(seg.start);
    const b = Math.min(secCount - 1, Math.floor(Math.max(seg.start, seg.end - 0.001)));
    for (let i = a; i <= b; i++) speechPerSec[i] = 1;
  }

  // 2) Scene cuts: sampled at 2 fps and 320 px wide so long recordings stay practical.
  let scenes: { time: number; score: number }[] = [];
  try {
    const res = await runCmd(FFMPEG, ['-hide_banner', '-i', inputPath, '-an', '-vf', "fps=2,scale=320:-2,select='gt(scene,0.22)',metadata=print:key=lavfi.scene_score", '-f', 'null', '-'], 0);
    let curTime = 0;
    const raw: { time: number; score: number }[] = [];
    for (const line of res.stderr.split('\n')) {
      const tm = line.match(/pts_time:([0-9.]+)/);
      if (tm) curTime = Number(tm[1]);
      const sm = line.match(/lavfi\.scene_score=([0-9.]+)/);
      if (sm) {
        const score = Number(sm[1]);
        if (Number.isFinite(score) && score > 0.22) raw.push({ time: Number(curTime.toFixed(2)), score: Number(score.toFixed(3)) });
      }
    }
    raw.sort((a, b) => a.time - b.time);
    // Drop near-duplicate detections within 0.45 s (keep the strongest).
    const dedup: { time: number; score: number }[] = [];
    for (const s of raw) {
      const last = dedup[dedup.length - 1];
      if (last && s.time - last.time < 0.45) { if (s.score > last.score) last.score = s.score; }
      else dedup.push({ ...s });
    }
    scenes = dedup.length > 4000 ? dedup.slice(0, 4000) : dedup;
  } catch { /* keep no scenes */ }
  const scenePerSec = new Array(secCount).fill(0);
  for (const s of scenes) {
    const idx = Math.min(secCount - 1, Math.max(0, Math.floor(s.time)));
    scenePerSec[idx] = Math.min(1, scenePerSec[idx] + s.score * 1.2);
  }

  // 3) Beat grid from the low band (skippable for very long videos).
  const includeBeats = opts.includeBeats !== false;
  const tempo = includeBeats && info.hasAudio ? await scanBeatPass(inputPath, duration) : { bpm: null as number | null, beats: [] as { time: number; strength: number }[] };

  const energyPerSec = energyDb.map((v) => Math.max(0, Math.min(1, (v + 45) / 30)));
  const speechSeconds = speech.reduce((a, s) => a + (s.end - s.start), 0);
  const silenceSeconds = silences.reduce((a, s) => a + (s.end - s.start), 0);
  const peakEnergy = energyPerSec.reduce((a, b) => Math.max(a, b), 0);
  return {
    duration,
    hasAudio: Boolean(info.hasAudio),
    silences,
    speech,
    scenes,
    beats: tempo.beats,
    bpm: tempo.bpm,
    energyPerSec,
    speechPerSec,
    scenePerSec,
    loudnessDb: energyDb,
    stats: { speechSeconds: Number(speechSeconds.toFixed(1)), silenceSeconds: Number(silenceSeconds.toFixed(1)), sceneCuts: scenes.length, peakEnergy: Number(peakEnergy.toFixed(3)), bpm: tempo.bpm, beatCount: tempo.beats.length },
  };
}

// Signal-based highlight finder used by Auto Clipper. Works for any duration; no hard minute cap.
export async function analyzeHighlights(videoPath: string, opts: { profile?: string; count?: number; minDur?: number; maxDur?: number } = {}): Promise<{ duration: number; moments: DetectedMoment[]; events: { time: number; energy: number; scene: number; speech: number; motion: number }[]; stats: MediaSignals['stats'] }> {
  const signals = await analyzeMediaSignals(videoPath, { includeBeats: false });
  const duration = signals.duration;
  const profile = (opts.profile || 'universal').toLowerCase();
  const profileCfg: Record<string, { energy: number; scene: number; speech: number; reaction: number; minGap: number }> = {
    universal: { energy: 0.55, scene: 0.3, speech: 0.15, reaction: 0.22, minGap: 3 },
    fps: { energy: 0.45, scene: 0.4, speech: 0.15, reaction: 0.12, minGap: 2.5 },
    battle_royale: { energy: 0.35, scene: 0.45, speech: 0.2, reaction: 0.14, minGap: 4 },
    horror: { energy: 0.6, scene: 0.2, speech: 0.2, reaction: 0.28, minGap: 5 },
    racing: { energy: 0.5, scene: 0.3, speech: 0.15, reaction: 0.1, minGap: 4 },
    chat: { energy: 0.45, scene: 0.1, speech: 0.45, reaction: 0.36, minGap: 6 },
  };
  const cfg = profileCfg[profile] || profileCfg.universal;
  const loud = signals.energyPerSec;
  const secCount = loud.length;
  const windows: { start: number; end: number; score: number; energy: number; scenes: number; speech: number; reaction: number }[] = [];
  const winLen = 2;
  for (let t = 0; t < duration - 0.5; t += 1) {
    const a = Math.min(secCount - 1, Math.floor(t));
    const e = loud.slice(a, Math.min(secCount, a + winLen));
    const sp = signals.speechPerSec.slice(a, Math.min(secCount, a + winLen));
    const avgE = e.length ? e.reduce((x, y) => x + y, 0) / e.length : 0;
    const maxE = e.length ? Math.max(...e) : 0;
    const speech = sp.length ? sp.reduce((x, y) => x + y, 0) / sp.length : 0;
    // Loudness jump against the previous 8 seconds = reactions, shout-outs, impacts.
    const baseArr = loud.slice(Math.max(0, a - 8), a);
    const base = baseArr.length ? baseArr.reduce((x, y) => x + y, 0) / baseArr.length : avgE;
    const jump = Math.max(0, Math.min(1, (avgE - base) * 1.6 + (maxE - base) * 0.6));
    const sceneHits = signals.scenes.filter((s) => s.time >= t && s.time < t + winLen);
    const sceneStrength = Math.min(1, sceneHits.reduce((x, s) => x + s.score * 2.0, 0));
    // Reaction = a sudden loudness jump, or sustained loud audio with speech (shouts, laughs, hype).
    const reaction = Math.max(0, Math.min(1, jump * 1.5 + (avgE > 0.62 ? (speech > 0.4 ? 0.4 : 0.15) : 0)));
    const raw = (0.45 * avgE + 0.2 * maxE + 0.2 * jump + 0.15 * speech) * cfg.energy + sceneStrength * cfg.scene + speech * 0.25 * cfg.speech + jump * 0.2 * cfg.speech + reaction * cfg.reaction;
    windows.push({ start: t, end: Math.min(duration, t + winLen), score: raw, energy: avgE, scenes: sceneHits.length, speech, reaction });
  }
  const sorted = [...windows].sort((a, b) => b.score - a.score);
  const count = Math.max(1, Math.min(20, Number(opts.count || 5)));
  const minDur = Math.max(3, Math.min(60, Number(opts.minDur || 8)));
  const maxDur = Math.max(minDur, Math.min(180, Number(opts.maxDur || 18)));
  const chosen: typeof windows = [];
  for (const w of sorted) {
    if (chosen.length >= count) break;
    const center = w.start + 1;
    if (chosen.some((c) => Math.abs(c.start + 1 - center) < Math.max(cfg.minGap, minDur * 0.65))) continue;
    chosen.push(w);
  }
  chosen.sort((a, b) => b.score - a.score);
  const maxScore = chosen[0]?.score || 1;
  const titles = ['Peak moment', 'Clutch energy', 'High-impact sequence', 'Standout play', 'Big reaction', 'Signature moment'];
  const moments: DetectedMoment[] = chosen.map((w, i) => {
    const dur = Math.min(maxDur, minDur + Math.round((1 - w.score / maxScore) * (maxDur - minDur)));
    // Place more lead-in than tail so reactions land inside the clip.
    const start = Math.max(0, Math.min(duration - Math.min(dur, duration), w.start - 1.5));
    const end = Math.min(duration, start + Math.min(dur, duration));
    const reaction = w.reaction >= 0.55;
    const fastAction = w.scenes >= 2;
    const quiet = w.energy < 0.3 && w.scenes === 0;
    const tags: string[] = [];
    if (reaction) tags.push('reaction spike');
    if (w.energy > 0.62) tags.push('loud audio');
    if (fastAction) tags.push('fast action');
    else if (w.scenes === 1) tags.push('scene cut');
    if (w.speech > 0.5) tags.push('talking / commentary');
    if (quiet) tags.push('quiet beat');
    if (!tags.length) tags.push('gameplay flow');
    const title = reaction && fastAction ? 'Hype reaction' : reaction ? 'Reaction moment' : quiet ? 'Calm before the storm' : fastAction ? 'Fast action cut' : w.energy > 0.62 ? 'Hype peak' : w.speech > 0.55 ? 'Commentary highlight' : titles[i % titles.length];
    return { start: Number(start.toFixed(2)), end: Number(end.toFixed(2)), score: Number((w.score / maxScore * 100).toFixed(1)), tags: tags.slice(0, 5), title, rank: i + 1 };
  });
  const events: { time: number; energy: number; scene: number; speech: number; motion: number }[] = [];
  for (let s = 0; s < secCount; s++) {
    events.push({
      time: s,
      energy: Number((loud[s] || 0).toFixed(3)),
      scene: Number((signals.scenePerSec[s] || 0).toFixed(3)),
      speech: signals.speechPerSec[s] || 0,
      motion: Number((signals.scenePerSec[s] || 0).toFixed(3)),
    });
  }
  return { duration, moments, events, stats: signals.stats };
}

// ---------- Auto Clipper: stream element layout scan (no model) ----------

async function grayFrameAt(videoPath: string, time: number): Promise<Uint8Array | null> {
  const W = 160, H = 90;
  const proc = Bun.spawn([FFMPEG, '-v', 'error', '-ss', String(Math.max(0, time)), '-i', videoPath, '-frames:v', '1', '-vf', `scale=${W}:${H}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { stdout: 'pipe', stderr: 'ignore', stdin: 'ignore' });
  const timer = setTimeout(() => { try { proc.kill(); } catch {} }, 20000);
  const buf = await new Response(proc.stdout).arrayBuffer().catch(() => new ArrayBuffer(0));
  const code = await proc.exited;
  clearTimeout(timer);
  if (code !== 0 || buf.byteLength < W * H) return null;
  return new Uint8Array(buf, 0, W * H);
}

// Finds fixed panels that stay sharp in the same place across the recording (HUD bars,
// chat columns, face-cam boxes and similar overlays) from persistent edges in sampled
// frames. It measures real pixels; names are guesses from shape and position.
export async function scanStreamElements(videoPath: string, opts: { duration?: number } = {}): Promise<{ elements: DetectedElement[]; frames: number }> {
  const W = 160, H = 90, CS = 5, GW = W / CS, GH = H / CS;
  const info = await probeMedia(videoPath);
  const duration = Number(opts.duration) || Number(info.duration) || 0;
  if (!duration) return { elements: [], frames: 0 };
  const n = Math.max(6, Math.min(20, Math.round(duration)));
  const times = Array.from({ length: n }, (_, i) => (duration * (i + 0.5)) / n);
  const frames: Uint8Array[] = [];
  for (let i = 0; i < times.length; i += 4) {
    const batch = await Promise.all(times.slice(i, i + 4).map((t) => grayFrameAt(videoPath, t)));
    for (const f of batch) if (f) frames.push(f);
  }
  if (frames.length < 3) return { elements: [], frames: frames.length };
  const persist = new Float32Array(W * H);
  for (const f of frames) {
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const idx = y * W + x;
        if (Math.abs(f[idx + 1] - f[idx - 1]) + Math.abs(f[idx + W] - f[idx - W]) > 24) persist[idx] += 1;
      }
    }
  }
  for (let i = 0; i < persist.length; i++) persist[i] /= frames.length;
  const cells: number[] = new Array(GW * GH).fill(0);
  for (let cy = 0; cy < GH; cy++) for (let cx = 0; cx < GW; cx++) {
    let s = 0;
    for (let y = cy * CS; y < (cy + 1) * CS; y++) for (let x = cx * CS; x < (cx + 1) * CS; x++) s += persist[y * W + x];
    cells[cy * GW + cx] = s / (CS * CS);
  }
  const active = cells.map((v) => v >= 0.3);
  const seen = new Uint8Array(GW * GH);
  const comps: { x0: number; y0: number; x1: number; y1: number; n: number; score: number }[] = [];
  for (let i = 0; i < active.length; i++) {
    if (!active[i] || seen[i]) continue;
    const stack = [i]; seen[i] = 1;
    let x0 = GW, y0 = GH, x1 = 0, y1 = 0, cnt = 0, sum = 0;
    while (stack.length) {
      const c = stack.pop()!; const cx = c % GW, cy = Math.floor(c / GW);
      x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy); cnt++; sum += cells[c];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        const ni = ny * GW + nx;
        if (active[ni] && !seen[ni]) { seen[ni] = 1; stack.push(ni); }
      }
    }
    comps.push({ x0, y0, x1, y1, n: cnt, score: sum / cnt });
  }
  const cands = comps.filter((c) => c.n >= 3).map((c) => {
    const x = (c.x0 * CS) / W, y = (c.y0 * CS) / H;
    const w = ((c.x1 + 1 - c.x0) * CS) / W, h = ((c.y1 + 1 - c.y0) * CS) / H;
    return { x, y, w, h, n: c.n, score: c.score, area: w * h };
  }).filter((b) => {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const outer = cx < 0.34 || cx > 0.66 || cy < 0.28 || cy > 0.72;
    const distEdge = Math.min(b.x, b.y, 1 - b.x - b.w, 1 - b.y - b.h);
    if (!outer || distEdge > 0.11) return false;
    if (b.area > 0.3) return false;
    // A tall side column can hold chat plus other HUD boxes stacked together.
    if (b.area > 0.2 && !(b.w <= 0.3 && distEdge <= 0.06)) return false;
    if (b.n < 4 && b.score < 0.35) return false;
    return true;
  }).sort((a, b) => b.score * Math.log2(b.n + 1) - a.score * Math.log2(a.n + 1));
  const kept: typeof cands = [];
  for (const b of cands) {
    const inside = kept.some((k) => {
      const ix = Math.max(0, Math.min(b.x + b.w, k.x + k.w) - Math.max(b.x, k.x));
      const iy = Math.max(0, Math.min(b.y + b.h, k.y + k.h) - Math.max(b.y, k.y));
      return ix * iy >= b.area * 0.6;
    });
    if (!inside) kept.push(b);
    if (kept.length >= 6) break;
  }
  const srcW = Number(info.width) || 16, srcH = Number(info.height) || 9;
  const elements: DetectedElement[] = kept.map((b) => {
    const x = Number(Math.max(0, b.x).toFixed(4)), y = Number(Math.max(0, b.y).toFixed(4));
    const w = Number(Math.min(1 - x, b.w).toFixed(4)), h = Number(Math.min(1 - y, b.h).toFixed(4));
    const cx = x + w / 2, cy = y + h / 2;
    const pos = elementPosition(cx, cy);
    const side = cx < 0.5 ? 'left' : 'right';
    const aspect = (w * srcW) / Math.max(0.0001, h * srcH);
    const distEdge = Math.min(x, y, 1 - x - w, 1 - y - h);
    let type: DetectedElement['type'] = 'other';
    let label = `HUD panel (${pos})`;
    let note = 'Edge panel found by the layout scan. Check the preview box before you use it.';
    if (h >= 0.5 && w <= 0.3 && distEdge <= 0.06) {
      type = 'chat'; label = `Chat / side (${side})`; note = 'Tall side panel: could be chat or an overlay column.';
    } else if (aspect >= 2.4 && h <= 0.16 && w >= 0.12) {
      type = 'hud'; label = `HUD / bar (${pos})`; note = 'Wide strip: could be a health bar, hotbar or HUD bar.';
    } else if (b.area >= 0.04 && aspect >= 0.55 && aspect <= 2.1 && (pos.includes('left') || pos.includes('right'))) {
      label = `Corner panel (${pos})`; note = 'Corner panel: could be a webcam, VTuber model or a HUD block.';
    }
    return {
      key: `scan-${type}-${Math.round(x * 100)}-${Math.round(y * 100)}-${Math.round(w * 100)}-${Math.round(h * 100)}`,
      type, label: label.slice(0, 28), note,
      src: { x, y, w, h },
      confidence: Number(Math.max(0, Math.min(1, b.score)).toFixed(2)),
      method: 'layout-scan' as const,
    };
  });
  return { elements, frames: frames.length };
}

// ---------- Music Video Studio: source clip scan for AMV / GMV auto edits ----------

export type MusicClipScan = {
  duration: number;
  hasAudio: boolean;
  width: number;
  height: number;
  sceneTimes: number[];
  scorePerSec: number[];
  engine: string;
};

// Scores each second of a source clip for "best moment" strength: loud/energetic audio, loudness jumps,
// speech/reaction and scene-cut density. No AI model: real FFmpeg signals only. AMV favors cuts and
// motion; GMV favors loud action peaks. The studio arranges these segments on the song beat grid.
export async function scanMusicClips(videoPath: string, opts: { mode?: string } = {}): Promise<MusicClipScan> {
  const info = await probeMedia(videoPath);
  const duration = Number(info.duration) || 0;
  if (!duration) throw new Error('Could not read the clip duration. The file may be unsupported or damaged.');
  const signals = await analyzeMediaSignals(videoPath, { includeBeats: false });
  const secCount = Math.max(1, Math.ceil(duration));
  const mode = (opts.mode || 'amv').toLowerCase();
  const cfg = mode === 'gmv' ? { energy: 0.5, jump: 0.3, scene: 0.3, speech: 0.08 } : { energy: 0.34, jump: 0.24, scene: 0.48, speech: 0.06 };
  const loud = signals.energyPerSec;
  const scenePerSec = signals.scenePerSec;
  const speechPerSec = signals.speechPerSec;
  const raw: number[] = [];
  let maxRaw = 0;
  for (let t = 0; t < secCount; t++) {
    const e = loud[t] ?? 0;
    const baseArr = loud.slice(Math.max(0, t - 5), t);
    const base = baseArr.length ? baseArr.reduce((a, b) => a + b, 0) / baseArr.length : e;
    const jump = Math.max(0, Math.min(1, (e - base) * 1.8));
    const cut = Math.min(1, scenePerSec[t] ?? 0);
    const sp = speechPerSec[t] ?? 0;
    const v = Math.max(0, cfg.energy * e + cfg.jump * jump + cfg.scene * cut + cfg.speech * sp);
    raw.push(v);
    if (v > maxRaw) maxRaw = v;
  }
  const scorePerSec = raw.map((v) => (maxRaw > 0 ? Number((v / maxRaw).toFixed(3)) : 0));
  return {
    duration: Number(duration.toFixed(3)),
    hasAudio: Boolean(info.hasAudio),
    width: Number(info.width) || 0,
    height: Number(info.height) || 0,
    sceneTimes: signals.scenes.map((s) => Number(s.time.toFixed(2))).slice(0, 2000),
    scorePerSec,
    engine: `local signal scan (loudness, loudness jumps, speech activity, scene cuts) · ${mode.toUpperCase()} weighting`,
  };
}
