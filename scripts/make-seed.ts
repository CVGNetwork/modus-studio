// Generates original seed media locally: procedural artworks, synthesized music, demo montage, gameplay-style clip.
import sharp from 'sharp';
import { mkdirSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildProceduralSvg } from '../server/procedural';

const ROOT = resolve(import.meta.dir, '..');
const SEED = join(ROOT, 'seed');
for (const d of ['img', 'audio', 'video', 'subs']) mkdirSync(join(SEED, d), { recursive: true });

const FFMPEG = Bun.which('ffmpeg') || 'ffmpeg';
const SR = 44100;
const TAU = Math.PI * 2;

async function renderImage(name: string, opts: any, format: 'jpeg' | 'png' = 'jpeg', w = 1280, h = 720) {
  const svg = buildProceduralSvg({ ...opts, width: w, height: h });
  const out = join(SEED, 'img', name);
  if (format === 'png') await sharp(Buffer.from(svg)).png().toFile(out);
  else await sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toFile(out);
  console.log('image', name);
}

function writeWav(path: string, samples: Float32Array, sr = SR, channels = 1) {
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    data.writeInt16LE(Math.round(s * 32767), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sr, 24);
  header.writeUInt32LE(sr * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([header, data]));
  return path;
}

function synthSong(bpm: number, bars: number): Float32Array {
  const beat = 60 / bpm;
  const total = bars * 4 * beat + 1.5;
  const n = Math.ceil(total * SR);
  const out = new Float32Array(n);
  let seed = 1234567;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const add = (t0: number, dur: number, fn: (t: number, p: number) => number, gain = 1) => {
    const start = Math.floor(t0 * SR);
    const len = Math.floor(dur * SR);
    for (let i = 0; i < len; i++) {
      const idx = start + i;
      if (idx >= n) break;
      out[idx] += fn(i / SR, i / Math.max(1, len)) * gain;
    }
  };
  const kick = (t0: number) => add(t0, 0.36, (t) => {
    const f = 46 + 90 * Math.exp(-t * 26);
    const env = Math.exp(-t * 11);
    return Math.sin(TAU * f * t) * env * 0.85 + (t < 0.004 ? (rand() * 2 - 1) * 0.3 : 0);
  });
  const snare = (t0: number) => add(t0, 0.24, (t, p) => {
    const env = Math.exp(-p * 7);
    return ((rand() * 2 - 1) * 0.42 + Math.sin(TAU * 185 * (p * 0.24)) * 0.22) * env;
  });
  const hat = (t0: number, g = 0.16) => {
    let prev = 0;
    add(t0, 0.07, (t, p) => {
      const nz = rand() * 2 - 1;
      const hp = nz - prev;
      prev = nz;
      return hp * Math.exp(-p * 11) * g;
    });
  };
  const bassNote = (t0: number, dur: number, freq: number, cutoff = 5) => add(t0, dur, (t, p) => {
    let s = 0;
    for (let k = 1; k <= cutoff; k++) s += Math.sin(TAU * freq * k * t) / k;
    const env = Math.min(1, p * 30) * Math.pow(1 - p, 1.4);
    return s * env * 0.3;
  });
  const pluck = (t0: number, dur: number, freq: number, g = 0.2, pan = 0) => add(t0, dur, (t, p) => {
    let s = 0;
    for (let k = 1; k <= 7; k++) s += Math.sin(TAU * freq * k * t + k * 0.3) / (k * 1.3);
    const env = Math.exp(-t * 7.5) * Math.min(1, p * 90);
    const trem = pan ? 0.85 + 0.15 * Math.sin(TAU * 0.7 * t) : 1;
    return s * env * g * trem;
  });
  const pad = (t0: number, dur: number, freqs: number[], g = 0.11) => add(t0, dur, (t, p) => {
    let s = 0;
    for (const f of freqs) s += Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * f * 2.003 * t);
    const env = Math.min(1, p * 4) * Math.min(1, (1 - p) * 4);
    return s * env * g / freqs.length;
  });
  const riser = (t0: number, dur: number) => add(t0, dur, (t, p) => {
    const f = 180 + 900 * p * p;
    const env = p * p;
    return (Math.sin(TAU * f * t) * 0.1 + (rand() * 2 - 1) * 0.12 * p) * env;
  });
  const A1 = 55, C2 = 65.41, D2 = 73.42, E2 = 82.41, F2 = 87.31, G2 = 98, A2 = 110;
  const bassLine = [A1, A1, A1, C2, A1, A1, G2, F2, A1, A1, A1, D2, C2, C2, E2, G2];
  // A minor scale notes around octave 3-4
  const scale = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25];
  const arpPattern = [0, 2, 4, 2, 5, 4, 2, 0, 3, 5, 7, 5, 4, 2, 4, 3];
  const leadPhrase: [number, number, number][] = [
    [0, 0.9, 659.25], [1, 0.45, 587.33], [1.5, 0.45, 523.25], [2, 0.9, 659.25], [3, 1.4, 783.99],
    [4.5, 0.45, 659.25], [5, 0.9, 587.33], [6, 0.45, 523.25], [6.5, 0.45, 587.33], [7, 1.6, 440],
  ];
  for (let bar = 0; bar < bars; bar++) {
    const barT = bar * 4 * beat;
    const section = bar < 2 ? 'intro' : bar < 4 ? 'build' : bar < 8 ? 'verse' : bar < 10 ? 'chorus' : bar < 12 ? 'break' : 'final';
    if (section === 'intro') {
      pad(barT, 4 * beat, bar % 2 ? [A2, 130.81, 164.81] : [A2, 130.81, 196]);
      for (let i = 0; i < 8; i++) hat(barT + i * beat * 0.5, 0.08);
      continue;
    }
    if (section === 'break') {
      pad(barT, 4 * beat, bar % 2 ? [F2 * 2, 220, 261.63] : [C2 * 2, 196, 261.63], 0.14);
      pluck(barT + beat * 0.5, beat * 1.5, 523.25, 0.12);
      pluck(barT + beat * 2.5, beat * 1.2, 659.25, 0.1);
      if (bar === 11) riser(barT + beat * 2, beat * 2);
      continue;
    }
    const heavy = section === 'chorus' || section === 'final' || section === 'build';
    for (let b = 0; b < 4; b++) {
      const t = barT + b * beat;
      if (heavy && !(section === 'build' && b === 3)) kick(t);
      if (b === 1 || b === 3) snare(t);
      for (let h = 0; h < 4; h++) hat(t + h * beat * 0.25, h % 2 === 0 ? 0.13 : 0.07);
    }
    // bass 16th-note octave pulse
    for (let e = 0; e < 8; e++) {
      const idx = (bar * 8 + e) % 16;
      const f = bassLine[idx];
      bassNote(barT + e * beat * 0.5, beat * 0.44, f, heavy ? 6 : 4);
      if (heavy && e % 2 === 1) bassNote(barT + e * beat * 0.5, beat * 0.2, f * 2, 3);
    }
    // arpeggio 16ths
    for (let s = 0; s < 16; s++) {
      const noteIdx = arpPattern[(s + (section === 'verse' ? 3 : 0)) % 16];
      const note = scale[noteIdx] * (section === 'build' ? 0.5 : 1);
      const t = barT + s * beat * 0.25;
      const g = section === 'verse' ? 0.1 : 0.15;
      pluck(t, beat * 0.55, note, g, s % 2 ? 1 : -1);
      pluck(t + beat * 1.5, beat * 0.5, note, g * 0.35, 1); // delay tap
      pluck(t + beat * 3, beat * 0.45, note, g * 0.15, -1);
    }
    // pad in background
    pad(barT, 4 * beat, bar % 2 ? [A2, 130.81, 164.81, 220] : [F2 * 2, 174.61, 220, 261.63], section === 'chorus' || section === 'final' ? 0.09 : 0.07);
    // lead in chorus and final
    if (section === 'chorus' || section === 'final') {
      for (const [pos, dur, freq] of leadPhrase) {
        const t = barT + pos * beat;
        if (pos + dur <= 4 || section === 'final') add(t, dur * beat, (tt, pp) => {
          const env = Math.min(1, pp * 40) * Math.pow(1 - pp, 0.7);
          const vib = 1 + 0.004 * Math.sin(TAU * 5.5 * tt);
          let s = 0;
          for (let k = 1; k <= 4; k++) s += Math.sin(TAU * freq * vib * k * tt) / (k * 1.6);
          return s * env * 0.19;
        });
      }
    }
    if (bar === 9 || bar === bars - 1) riser(barT + beat * 2, beat * 2);
  }
  // Final soft hit and tail fade
  add(bars * 4 * beat, 1.2, (t) => Math.sin(TAU * 55 * t) * Math.exp(-t * 3.5) * 0.5);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    out[i] = Math.tanh(out[i] * 1.25) * 0.85;
    if (t > total - 0.8) out[i] *= Math.max(0, (total - t) / 0.8);
  }
  return out;
}

function gameplayAudio(dur: number): Float32Array {
  const n = Math.ceil(dur * SR);
  const out = new Float32Array(n);
  let seed = 777;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) >>> 0;
    return seed / 4294967296;
  };
  const add = (t0: number, d: number, fn: (t: number, p: number) => number, g = 1) => {
    const s = Math.floor(t0 * SR), len = Math.floor(d * SR);
    for (let i = 0; i < len; i++) if (s + i < n) out[s + i] += fn(i / SR, i / len) * g;
  };
  // quiet base bed
  add(0, dur, (t) => Math.sin(TAU * 72 * t) * 0.035 + (rand() * 2 - 1) * 0.025, 1);
  // bursts: loud action moments + reactions
  const bursts = [2.1, 6.2, 9.4, 12.0, 14.6];
  for (const b of bursts) {
    add(b, 0.9, (t, p) => (Math.sin(TAU * (55 + 70 * Math.exp(-t * 20)) * t) * 0.45 + (rand() * 2 - 1) * 0.35) * Math.exp(-p * 3.2), 1.2);
    add(b + 0.9, 0.5, (t, p) => ((rand() * 2 - 1) * 0.3 + Math.sin(TAU * 620 * t) * 0.16) * Math.exp(-p * 4), 1);
    add(b + 1.15, 0.7, (t, p) => (Math.sin(TAU * 130.8 * t) * 0.25 + Math.sin(TAU * 164.8 * t) * 0.2 + (rand() * 2 - 1) * 0.18) * Math.exp(-p * 4.5), 1);
  }
  return out;
}

async function ff(args: string[]) {
  const proc = Bun.spawn([FFMPEG, '-hide_banner', '-y', '-loglevel', 'error', ...args], { stdout: 'pipe', stderr: 'pipe' });
  const code = await proc.exited;
  if (code !== 0) {
    const err = await new Response(proc.stderr).text();
    throw new Error('ffmpeg failed: ' + err.slice(-600));
  }
}

async function main() {
  // Images
  await renderImage('wasteland.jpg', { prompt: 'Post-apocalyptic wasteland ranger overlooking ruined neon city at amber sunset', style: 'Wasteland', seed: 7, title: 'WASTELAND ECHOES', subtitle: 'A CVG ORIGINAL PRODUCTION', showTitle: true });
  await renderImage('wasteland-a.jpg', { prompt: 'Post-apocalyptic wasteland ranger overlooking ruined neon city at amber sunset, dust and embers', style: 'Wasteland', seed: 7, showTitle: false });
  await renderImage('wasteland-b.jpg', { prompt: 'Neon ranger walking through rainy cyberpunk alley, toxic green haze', style: 'Neon Noir', seed: 19, showTitle: false });
  await renderImage('wasteland-c.jpg', { prompt: 'Cyberpunk city skyline at night, neon rain, skyscrapers, green light', style: 'Neon Noir', seed: 31, showTitle: false });
  await renderImage('wasteland-d.jpg', { prompt: 'Horror corridor, abandoned hospital, red emergency light, fog', style: 'Horror', seed: 4, showTitle: false });
  await renderImage('wasteland-e.jpg', { prompt: 'Space nebula, ringed planet, lone astronaut, deep cosmos', style: 'Pure Scene', seed: 12, showTitle: false });
  await renderImage('avatar.png', { prompt: 'Wasteland ranger avatar portrait, hooded armored figure, neon green visor, dark sci-fi character', style: 'Pure Scene', seed: 8, showTitle: false }, 'png', 1024, 1024);
  await renderImage('album-cover.jpg', { prompt: 'Retro synthwave album cover, eclipse sun, chrome mountains, neon grid sunset', style: 'Retro Synth', seed: 5, title: 'NIGHT DRIVE', subtitle: 'CVG SOUND DIVISION', showTitle: true }, 'jpeg', 1024, 1024);
  await renderImage('gaming-thumb.jpg', { prompt: 'Futuristic esports gaming room, neon green battlestation, dark smoky stage', style: 'Pure Scene', seed: 22, showTitle: false });
  await renderImage('horror-poster.jpg', { prompt: 'Horror corridor, abandoned hospital, red light, fog, nightmare', style: 'Horror', seed: 13, title: 'SIGNAL 13', subtitle: 'DO NOT ENTER AFTER DARK', showTitle: true }, 'jpeg', 1024, 1024);
  await renderImage('space.jpg', { prompt: 'Space nebula, ringed planet, lone astronaut, deep cosmos', style: 'Cosmic', seed: 9, title: 'ORBIT', subtitle: 'A SPACE AGE SHORT', showTitle: true });

  // CVG transparent mark (used as a preserved logo layer in Design Studio)
  const markSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d6ff5c"/><stop offset="1" stop-color="#65e62e"/></linearGradient></defs>
    <rect x="26" y="26" width="460" height="460" rx="96" fill="#0a0d0b" fill-opacity="0.72" stroke="url(#g)" stroke-width="10"/>
    <path d="M 384 168 A 168 168 0 1 0 384 344" fill="none" stroke="url(#g)" stroke-width="30" stroke-linecap="round"/>
    <text x="256" y="296" font-family="Arial Black, Arial, sans-serif" font-size="148" font-weight="900" fill="#ffffff" text-anchor="middle" letter-spacing="-8">CVG</text>
    <text x="256" y="358" font-family="Arial, sans-serif" font-size="30" font-weight="700" fill="#b8ff3a" text-anchor="middle" letter-spacing="9">NETWORK</text>
  </svg>`;
  await sharp(Buffer.from(markSvg)).png().toFile(join(SEED, 'img', 'cvg-mark.png'));
  console.log('image cvg-mark.png');

  // Music
  const song = synthSong(100, 16);
  const wavPath = writeWav(join(SEED, 'audio', 'wasteland-echoes.wav'), song);
  await ff(['-i', wavPath, '-c:a', 'libmp3lame', '-b:a', '256k', join(SEED, 'audio', 'wasteland-echoes.mp3')]);
  console.log('audio wasteland-echoes.mp3');

  const game = gameplayAudio(18);
  const gameWav = writeWav(join(SEED, 'audio', 'gameplay-bed.wav'), game);
  await ff(['-i', gameWav, '-c:a', 'libmp3lame', '-b:a', '192k', join(SEED, 'audio', 'gameplay-bed.mp3')]);

  // Demo showcase montage (20s) from scene stills + synced audio excerpt
  const stills = ['wasteland-a.jpg', 'wasteland-b.jpg', 'wasteland-c.jpg', 'wasteland-d.jpg', 'wasteland-e.jpg'];
  const W = 1280, H = 720, fps = 30, trans = 0.5;
  const cuts = [0, 4, 8.5, 12.5, 16.5, 20];
  const durs = cuts.slice(1).map((c, i) => (i < stills.length - 1 ? c - cuts[i] + trans : c - cuts[i]));
  const montageArgs: string[] = [];
  stills.forEach((f, i) => montageArgs.push('-loop', '1', '-framerate', String(fps), '-t', durs[i].toFixed(2), '-i', join(SEED, 'img', f)));
  montageArgs.push('-ss', '11.5', '-t', '21', '-i', join(SEED, 'audio', 'wasteland-echoes.mp3'));
  const filters: string[] = [];
  stills.forEach((_, i) => {
    const frames = Math.round(durs[i] * fps);
    const motion = ['zoom-in', 'pan-right', 'zoom-out', 'pan-left', 'zoom-in'][i];
    const z = motion === 'zoom-out' ? 'max(1.2-on*0.0012,1.0)' : motion === 'zoom-in' ? 'min(1.0+on*0.0012,1.2)' : '1.13';
    const x = motion === 'pan-left' ? `(iw-iw/zoom)*(1-on/${frames})` : motion === 'pan-right' ? `(iw-iw/zoom)*on/${frames}` : 'iw/2-(iw/zoom/2)';
    filters.push(`[${i}:v]scale=2560:1440:force_original_aspect_ratio=increase,crop=2560:1440,zoompan=z='${z}':x='${x}':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=${fps},setsar=1,format=yuv420p[v${i}]`);
  });
  let acc = 'v0';
  let elapsed = durs[0];
  for (let i = 1; i < stills.length; i++) {
    const off = elapsed - trans;
    filters.push(`[${acc}][v${i}]xfade=transition=fade:duration=${trans}:offset=${off.toFixed(2)}[x${i}]`);
    acc = `x${i}`;
    elapsed = off + durs[i];
  }
  const end = cuts[cuts.length - 1];
  filters.push(`[${acc}]eq=contrast=1.08:saturation=0.94:brightness=-0.015,vignette=PI/4.8,fade=t=in:st=0:d=0.7,fade=t=out:st=${end - 1.2}:d=1.2,format=yuv420p[v]`);
  montageArgs.push('-filter_complex', filters.join(';'), '-map', '[v]', '-map', '5:a', '-r', String(fps), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-c:a', 'aac', '-b:a', '192k', '-t', String(end), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(SEED, 'video', 'wasteland-montage.mp4'));
  await ff(montageArgs);
  console.log('video wasteland-montage.mp4');

  // Gameplay-style demo clip: 5 hard-cut scenes + gameplay audio
  const gameStills = ['wasteland-b.jpg', 'wasteland-c.jpg', 'gaming-thumb.jpg', 'wasteland-d.jpg', 'wasteland-a.jpg'];
  const segDur = 3.6;
  const gArgs: string[] = [];
  gameStills.forEach((f) => gArgs.push('-loop', '1', '-framerate', String(fps), '-t', String(segDur + 0.05), '-i', join(SEED, 'img', f)));
  gArgs.push('-i', join(SEED, 'audio', 'gameplay-bed.mp3'));
  const gf: string[] = [];
  gameStills.forEach((_, i) => gf.push(`[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=${fps},setsar=1,format=yuv420p[g${i}]`));
  gf.push(`${gameStills.map((_, i) => `[g${i}]`).join('')}concat=n=${gameStills.length}:v=1:a=0[v]`);
  gArgs.push('-filter_complex', gf.join(';'), '-map', '[v]', '-map', '5:a', '-r', String(fps), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-c:a', 'aac', '-b:a', '192k', '-t', String(segDur * gameStills.length), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(SEED, 'video', 'gameplay-demo.mp4'));
  await ff(gArgs);
  console.log('video gameplay-demo.mp4');

  // Clean temp wavs (keep wasteland wav? remove to reduce repo size)
  for (const f of ['wasteland-echoes.wav', 'gameplay-bed.wav']) {
    const p = join(SEED, 'audio', f);
    if (existsSync(p)) unlinkSync(p);
  }

  const srt = `1
00:00:00,500 --> 00:00:03,800
The signal came from beyond the ruins.

2
00:00:04,200 --> 00:00:08,000
We followed it into the amber dust.

3
00:00:08,600 --> 00:00:12,600
No map. No backup. Just the echo of a city that should be gone.

4
00:00:13,200 --> 00:00:17,600
And a ranger who refused to let it fade.

5
00:00:18,000 --> 00:00:20,000
Wasteland Echoes. Out now.
`;
  writeFileSync(join(SEED, 'subs', 'wasteland-sample.srt'), srt, 'utf8');
  console.log('subs sample');
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
