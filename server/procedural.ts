// MODUS local procedural image engine. Renders real SVG artwork and rasterizes it with Sharp.
// It is deliberately labelled as procedural art, not as a diffusion model.

type Palette = { bg: string; bg2: string; accent: string; accent2: string; text: string; dim: string };

const PALETTES: Record<string, Palette> = {
  wasteland: { bg: '#080706', bg2: '#2a1b0d', accent: '#ffb347', accent2: '#ff8a7a', text: '#fff4ec', dim: '#9c7e6a' },
  neon: { bg: '#070506', bg2: '#2b0609', accent: '#ff2333', accent2: '#ff5c4d', text: '#fff0f0', dim: '#9a5d62' },
  horror: { bg: '#080405', bg2: '#2b0809', accent: '#ff3b4a', accent2: '#9b1c27', text: '#ffe8e8', dim: '#8b5d5d' },
  ocean: { bg: '#04080f', bg2: '#0a2440', accent: '#57d5ff', accent2: '#8098ff', text: '#e9f7ff', dim: '#5c8eaa' },
  sunset: { bg: '#0c0612', bg2: '#3a0f2e', accent: '#ff7a3d', accent2: '#ff3d9a', text: '#fff0e4', dim: '#a16b8d' },
  mono: { bg: '#080909', bg2: '#1d2120', accent: '#e8ede6', accent2: '#8b948d', text: '#ffffff', dim: '#859089' },
  gold: { bg: '#0a0804', bg2: '#2b200a', accent: '#f5d06f', accent2: '#ff9d2e', text: '#fff6dd', dim: '#a38b57' },
  ember: { bg: '#0b0604', bg2: '#341208', accent: '#ff6a2a', accent2: '#ffd04a', text: '#fff2df', dim: '#a67152' },
};

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function titleCase(s: string) {
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

function pickPalette(prompt: string, style: string, seed: number): Palette {
  const p = `${prompt} ${style}`.toLowerCase();
  if (/fallout|wasteland|desert|rust|post.apoc|dust|dune|mad max/.test(p)) return PALETTES.wasteland;
  if (/horror|dark|blood|haunted|demon|nightmare|fear|abandoned/.test(p)) return PALETTES.horror;
  if (/ocean|underwater|ice|arctic|space|planet|galaxy|cosmic|astronaut/.test(p)) return PALETTES.ocean;
  if (/synth|retro|sunset|vapor|drive|80s|arcade/.test(p)) return PALETTES.sunset;
  if (/gold|luxury|royal|premium|award/.test(p)) return PALETTES.gold;
  if (/fire|lava|ember|inferno|dragon/.test(p)) return PALETTES.ember;
  if (/neon|cyber|green|tech|hacker|matrix|emerald|gaming|esport/.test(p)) return PALETTES.neon;
  if (/minimal|mono|black|white|clean|editorial/.test(p)) return PALETTES.mono;
  const keys = Object.keys(PALETTES);
  return PALETTES[keys[seed % keys.length]];
}

function sceneKind(prompt: string, style: string, seed: number): 'city' | 'mountains' | 'orbit' | 'corridor' | 'abstract' | 'portrait' {
  const p = `${prompt} ${style}`.toLowerCase();
  if (/avatar|portrait|character|face|ranger|soldier|person/.test(p)) return 'portrait';
  if (/horror|corridor|hallway|abandoned|hospital/.test(p)) return 'corridor';
  if (/space|planet|galaxy|orbit|cosmic|astronaut|nebula/.test(p)) return 'orbit';
  if (/mountain|album|cover|synth|retro|sunset|drive/.test(p)) return 'mountains';
  if (/city|cyber|urban|skyline|fallout|wasteland|street|alley/.test(p)) return 'city';
  if (/abstract|minimal|fluid|gradient/.test(p)) return 'abstract';
  return (['city', 'mountains', 'orbit', 'abstract', 'corridor'] as const)[seed % 5];
}

function extractTitle(prompt: string): { title: string; sub: string } {
  const clean = prompt.replace(/["“”]/g, '').replace(/\b(generate|create|make|a|an|the|cinematic|image|of|with|in|style|featuring)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  const words = clean.split(' ').filter((w) => w.length > 2).slice(0, 4);
  if (!words.length) return { title: 'MODUS', sub: 'LOCAL CREATIVE ENGINE' };
  return { title: titleCase(words.slice(0, 2).join(' ')).toUpperCase(), sub: titleCase(words.slice(2).join(' ')).toUpperCase() || 'ORIGINAL VISUAL' };
}

export function buildProceduralSvg(options: {
  prompt: string;
  style?: string;
  width?: number;
  height?: number;
  seed?: number | string;
  title?: string;
  subtitle?: string;
  showTitle?: boolean;
  variant?: string;
}): string {
  const width = Math.max(64, Math.round(options.width || 1024));
  const height = Math.max(64, Math.round(options.height || 1024));
  const prompt = options.prompt || 'neon abstract dream';
  const style = options.style || 'Cinematic';
  const seedString = String(options.seed ?? 1);
  const seed = hashString(`${prompt}|${style}|${seedString}|${options.variant || ''}`);
  const rand = rng(seed);
  const pal = pickPalette(prompt, style, seed);
  const kind = sceneKind(prompt, style, seed);
  const derived = extractTitle(options.title || prompt);
  const title = (options.title || derived.title).toUpperCase();
  const sub = (options.subtitle || derived.sub).toUpperCase();
  const showTitle = options.showTitle !== false && style !== 'Pure Scene';
  const W = width;
  const H = height;
  const horizon = H * (0.56 + rand() * 0.08);
  const sunX = W * (0.28 + rand() * 0.44);
  const sunY = horizon - H * (0.1 + rand() * 0.12);
  const baseFont = Math.min(W, H) * 0.1;
  const pad = W * 0.055;
  const parts: string[] = [];

  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  parts.push(`<defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${pal.bg}"/>
      <stop offset="0.55" stop-color="${pal.bg2}"/>
      <stop offset="1" stop-color="${pal.bg}"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="${pal.accent}" stop-opacity="0.85"/>
      <stop offset="0.55" stop-color="${pal.accent}" stop-opacity="0.16"/>
      <stop offset="1" stop-color="${pal.accent}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="sun" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${pal.text}"/>
      <stop offset="0.45" stop-color="${pal.accent}"/>
      <stop offset="1" stop-color="${pal.accent2}"/>
    </linearGradient>
    <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#000" stop-opacity="0"/>
      <stop offset="0.55" stop-color="#000" stop-opacity="0.25"/>
      <stop offset="1" stop-color="#000" stop-opacity="0.92"/>
    </linearGradient>
    <linearGradient id="haze" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${pal.accent2}" stop-opacity="0"/>
      <stop offset="0.5" stop-color="${pal.accent2}" stop-opacity="0.22"/>
      <stop offset="1" stop-color="${pal.accent2}" stop-opacity="0"/>
    </linearGradient>
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="${seed % 100}" result="n"/><feColorMatrix in="n" type="saturate" values="0"/><feComponentTransfer><feFuncA type="linear" slope="0.11"/></feComponentTransfer><feBlend in="SourceGraphic" mode="overlay"/></filter>
    <filter id="soft"><feGaussianBlur stdDeviation="${Math.max(8, W * 0.02)}"/></filter>
  </defs>`);
  parts.push(`<rect width="${W}" height="${H}" fill="url(#sky)"/>`);

  // Stars / particles
  for (let i = 0; i < 90; i++) {
    const x = rand() * W;
    const y = rand() * (horizon - H * 0.05);
    const r = rand() * (W * 0.0018) + 0.4;
    parts.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="${pal.text}" opacity="${(0.15 + rand() * 0.5).toFixed(2)}"/>`);
  }

  if (kind === 'orbit') {
    // Nebula bands
    parts.push(`<ellipse cx="${W * 0.3}" cy="${H * 0.32}" rx="${W * 0.48}" ry="${H * 0.16}" fill="${pal.accent2}" opacity="0.22" filter="url(#soft)" transform="rotate(-18 ${W * 0.3} ${H * 0.32})"/>`);
    parts.push(`<ellipse cx="${W * 0.72}" cy="${H * 0.42}" rx="${W * 0.36}" ry="${H * 0.12}" fill="${pal.accent}" opacity="0.18" filter="url(#soft)" transform="rotate(14 ${W * 0.72} ${H * 0.42})"/>`);
    const px = W * 0.66;
    const py = H * 0.52;
    const pr = Math.min(W, H) * 0.26;
    parts.push(`<circle cx="${px}" cy="${py}" r="${pr * 1.75}" fill="url(#glow)" opacity="0.4"/>`);
    parts.push(`<circle cx="${px}" cy="${py}" r="${pr}" fill="${pal.bg2}" stroke="${pal.accent}" stroke-opacity="0.5" stroke-width="${W * 0.004}"/>`);
    for (let i = 0; i < 9; i++) {
      parts.push(`<path d="M ${px - pr} ${py - pr * 0.5 + i * pr * 0.15} Q ${px} ${py - pr * 0.25 + i * pr * 0.12} ${px + pr} ${py - pr * 0.58 + i * pr * 0.14}" stroke="${pal.accent}" stroke-opacity="${0.08 + i * 0.03}" stroke-width="${pr * 0.09}" fill="none"/>`);
    }
    parts.push(`<ellipse cx="${px}" cy="${py}" rx="${pr * 1.62}" ry="${pr * 0.32}" fill="none" stroke="${pal.accent2}" stroke-width="${W * 0.007}" opacity="0.75" transform="rotate(-18 ${px} ${py})"/>`);
    parts.push(`<ellipse cx="${px}" cy="${py}" rx="${pr * 1.9}" ry="${pr * 0.42}" fill="none" stroke="${pal.accent}" stroke-width="${W * 0.003}" opacity="0.35" transform="rotate(-18 ${px} ${py})"/>`);
    // astronaut silhouette
    const ax = W * 0.3;
    const ay = H * 0.54;
    const ar = Math.min(W, H) * 0.055;
    parts.push(`<g opacity="0.95"><circle cx="${ax}" cy="${ay}" r="${ar * 0.55}" fill="#050606" stroke="${pal.accent2}" stroke-width="${ar * 0.08}"/><rect x="${ax - ar * 0.42}" y="${ay + ar * 0.35}" width="${ar * 0.84}" height="${ar * 1.15}" rx="${ar * 0.3}" fill="#050606"/><rect x="${ax - ar * 0.85}" y="${ay + ar * 0.45}" width="${ar * 0.5}" height="${ar * 0.24}" rx="${ar * 0.1}" fill="#050606" transform="rotate(28 ${ax} ${ay})"/><rect x="${ax + ar * 0.35}" y="${ay + ar * 0.35}" width="${ar * 0.55}" height="${ar * 0.24}" rx="${ar * 0.1}" fill="#050606" transform="rotate(-38 ${ax} ${ay})"/><rect x="${ax - ar * 0.34}" y="${ay + ar * 1.35}" width="${ar * 0.28}" height="${ar * 0.85}" rx="${ar * 0.1}" fill="#050606"/><rect x="${ax + ar * 0.08}" y="${ay + ar * 1.35}" width="${ar * 0.28}" height="${ar * 0.85}" rx="${ar * 0.1}" fill="#050606"/></g>`);
  } else if (kind === 'portrait') {
    const cx = W * 0.5;
    const cy = H * 0.52;
    const s = Math.min(W, H) * 0.29;
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${s * 2.15}" fill="url(#glow)" opacity="0.55"/>`);
    parts.push(`<path d="M ${cx - s * 1.55} ${H + 10} C ${cx - s * 1.6} ${cy + s * 1.15}, ${cx - s * 1.05} ${cy + s * 0.82}, ${cx - s * 0.62} ${cy + s * 0.72} L ${cx + s * 0.62} ${cy + s * 0.72} C ${cx + s * 1.05} ${cy + s * 0.82}, ${cx + s * 1.6} ${cy + s * 1.15}, ${cx + s * 1.55} ${H + 10} Z" fill="#0a0d0c"/>`);
    parts.push(`<path d="M ${cx - s * 0.92} ${cy + s * 0.9} L ${cx - s * 0.5} ${cy + s * 1.02} L ${cx} ${cy + s * 1.45} L ${cx + s * 0.5} ${cy + s * 1.02} L ${cx + s * 0.92} ${cy + s * 0.9} L ${cx + s * 0.7} ${H} L ${cx - s * 0.7} ${H} Z" fill="${pal.bg2}" opacity="0.85"/>`);
    parts.push(`<path d="M ${cx - s * 1.04} ${cy - s * 0.1} C ${cx - s * 1.3} ${cy - s * 1.2}, ${cx - s * 0.45} ${cy - s * 1.62}, ${cx} ${cy - s * 1.58} C ${cx + s * 0.55} ${cy - s * 1.62}, ${cx + s * 1.3} ${cy - s * 1.15}, ${cx + s * 1.04} ${cy - s * 0.05} L ${cx + s * 0.8} ${cy + s * 0.52} L ${cx - s * 0.8} ${cy + s * 0.52} Z" fill="#0c100e" stroke="${pal.accent2}" stroke-opacity="0.3" stroke-width="${s * 0.03}"/>`);
    parts.push(`<ellipse cx="${cx}" cy="${cy}" rx="${s * 0.64}" ry="${s * 0.76}" fill="#141a17"/>`);
    parts.push(`<path d="M ${cx - s * 0.6} ${cy - s * 0.16} C ${cx - s * 0.35} ${cy - s * 0.3}, ${cx + s * 0.35} ${cy - s * 0.3}, ${cx + s * 0.6} ${cy - s * 0.16} L ${cx + s * 0.5} ${cy + s * 0.16} C ${cx + s * 0.25} ${cy + s * 0.26}, ${cx - s * 0.25} ${cy + s * 0.26}, ${cx - s * 0.5} ${cy + s * 0.16} Z" fill="#050707" stroke="${pal.accent}" stroke-width="${s * 0.045}"/>`);
    parts.push(`<path d="M ${cx - s * 0.42} ${cy + s * 0.02} L ${cx - s * 0.08} ${cy - s * 0.02}" stroke="${pal.accent}" stroke-width="${s * 0.055}" stroke-linecap="round" opacity="0.95"/>`);
    parts.push(`<path d="M ${cx + s * 0.08} ${cy - s * 0.02} L ${cx + s * 0.42} ${cy + s * 0.02}" stroke="${pal.accent}" stroke-width="${s * 0.055}" stroke-linecap="round" opacity="0.95"/>`);
    parts.push(`<circle cx="${cx}" cy="${cy + s * 0.34}" r="${s * 0.24}" fill="#0a0c0c" stroke="${pal.accent2}" stroke-width="${s * 0.03}" opacity="0.9"/>`);
    parts.push(`<path d="M ${cx - s * 0.55} ${cy + s * 0.64} C ${cx - s * 0.2} ${cy + s * 0.82}, ${cx + s * 0.2} ${cy + s * 0.82}, ${cx + s * 0.55} ${cy + s * 0.64}" stroke="${pal.accent}" stroke-width="${s * 0.035}" fill="none" opacity="0.45"/>`);
  } else if (kind === 'corridor') {
    const vx = W * (0.46 + rand() * 0.08);
    const vy = H * 0.47;
    for (let i = 0; i < 7; i++) {
      const t = i / 7;
      const t2 = (i + 1) / 7;
      const xl = W * 0.5 - (W * 0.5 - vx) * Math.pow(t, 0.75);
      const xr = W * 0.5 + (vx - W * 0.5) * Math.pow(t, 0.75) + (W - W * 0.5) * Math.pow(t, 0.78) * 1.55;
      const yt = H * 0.5 - (H * 0.5 - vy) * Math.pow(t, 0.75);
      const yb = H * 0.5 + (H * 0.5 - vy) * Math.pow(t, 0.75) * 1.1;
      parts.push(`<rect x="${xl}" y="${yt}" width="${Math.max(1, xr - xl)}" height="${Math.max(1, yb - yt)}" fill="none" stroke="${pal.accent2}" stroke-opacity="${(0.42 - t * 0.34).toFixed(2)}" stroke-width="${(1 - t) * W * 0.007 + 1}"/>`);
    }
    const dx = W * 0.5 + (vx - W * 0.5) * 0.5;
    const dr = Math.min(W, H) * 0.09;
    parts.push(`<circle cx="${dx}" cy="${vy}" r="${dr * 4}" fill="url(#glow)" opacity="0.85"/>`);
    parts.push(`<rect x="${dx - dr * 0.22}" y="${vy - dr * 0.7}" width="${dr * 0.44}" height="${dr * 1.4}" fill="${pal.accent}" opacity="0.9"/>`);
    parts.push(`<rect x="${W * 0.46}" y="${H}" width="${W * 0.08}" height="${-H * 0.35}" fill="${pal.accent}" opacity="0.08" transform="skewX(${rand() * 10 - 5})"/>`);
    parts.push(`<ellipse cx="${W * 0.5}" cy="${H * 0.86}" rx="${W * 0.7}" ry="${H * 0.16}" fill="${pal.accent2}" opacity="0.1" filter="url(#soft)"/>`);
  } else if (kind === 'abstract') {
    for (let i = 0; i < 8; i++) {
      const cx = rand() * W;
      const cy = rand() * H;
      const rx = W * (0.16 + rand() * 0.32);
      const ry = H * (0.08 + rand() * 0.22);
      parts.push(`<ellipse cx="${cx.toFixed(0)}" cy="${cy.toFixed(0)}" rx="${rx.toFixed(0)}" ry="${ry.toFixed(0)}" fill="${i % 2 ? pal.accent : pal.accent2}" opacity="${(0.1 + rand() * 0.2).toFixed(2)}" filter="url(#soft)" transform="rotate(${(rand() * 140 - 70).toFixed(1)} ${cx.toFixed(0)} ${cy.toFixed(0)})"/>`);
    }
    for (let i = 0; i < 5; i++) {
      parts.push(`<circle cx="${(W * (0.2 + rand() * 0.6)).toFixed(0)}" cy="${(H * (0.2 + rand() * 0.5)).toFixed(0)}" r="${(W * (0.08 + rand() * 0.18)).toFixed(0)}" fill="none" stroke="${pal.accent}" stroke-opacity="${(0.16 + rand() * 0.25).toFixed(2)}" stroke-width="${(W * 0.004).toFixed(1)}"/>`);
    }
  } else if (kind === 'mountains') {
    parts.push(`<circle cx="${sunX}" cy="${sunY}" r="${Math.min(W, H) * 0.44}" fill="url(#glow)" opacity="0.8"/>`);
    const sunR = Math.min(W, H) * 0.2;
    parts.push(`<circle cx="${sunX}" cy="${sunY}" r="${sunR}" fill="url(#sun)"/>`);
    for (let i = 0; i < 6; i++) {
      const yy = sunY + sunR * 0.1 + i * sunR * 0.16;
      parts.push(`<rect x="${sunX - sunR}" y="${yy}" width="${sunR * 2}" height="${sunR * 0.035 + i * sunR * 0.008}" fill="${pal.bg2}" opacity="0.75"/>`);
    }
    parts.push(`<ellipse cx="${W * 0.5}" cy="${horizon}" rx="${W * 0.65}" ry="${H * 0.06}" fill="url(#haze)"/>`);
    for (let layer = 0; layer < 4; layer++) {
      const baseY = horizon - H * 0.06 + layer * H * 0.065;
      let d = `M 0 ${H} L 0 ${baseY}`;
      const steps = 7 + layer * 2;
      for (let i = 0; i <= steps; i++) {
        const x = (W * i) / steps;
        const peak = baseY - (rand() * 0.19 + 0.04) * H * (1 - layer * 0.15);
        d += ` L ${x.toFixed(0)} ${peak.toFixed(0)}`;
      }
      d += ` L ${W} ${H} Z`;
      const shadeOpacity = 0.45 + layer * 0.17;
      parts.push(`<path d="${d}" fill="${layer === 0 ? pal.accent2 : pal.bg}" opacity="${shadeOpacity}" stroke="${pal.accent}" stroke-opacity="${0.12 + layer * 0.1}" stroke-width="${W * 0.0025}"/>`);
    }
    // Perspective grid
    const gridY = horizon + H * 0.02;
    for (let i = 1; i <= 12; i++) {
      const y = gridY + Math.pow(i / 12, 2.2) * (H - gridY);
      parts.push(`<line x1="0" y1="${y.toFixed(0)}" x2="${W}" y2="${y.toFixed(0)}" stroke="${pal.accent}" stroke-opacity="${(0.08 + i * 0.018).toFixed(2)}" stroke-width="${W * 0.0015}"/>`);
    }
    for (let i = -10; i <= 10; i++) {
      parts.push(`<line x1="${W * 0.5 + i * W * 0.075}" y1="${gridY}" x2="${W * 0.5 + i * W * 0.38}" y2="${H}" stroke="${pal.accent2}" stroke-opacity="0.14" stroke-width="${W * 0.0015}"/>`);
    }
  } else {
    // city / wasteland skyline
    parts.push(`<circle cx="${sunX}" cy="${sunY}" r="${Math.min(W, H) * 0.5}" fill="url(#glow)" opacity="0.85"/>`);
    parts.push(`<circle cx="${sunX}" cy="${sunY}" r="${Math.min(W, H) * 0.115}" fill="${pal.accent}" opacity="0.9"/>`);
    parts.push(`<ellipse cx="${W * 0.5}" cy="${horizon}" rx="${W * 0.6}" ry="${H * 0.05}" fill="url(#haze)"/>`);
    // distant skyline
    let x = -W * 0.02;
    while (x < W) {
      const bw = W * (0.018 + rand() * 0.055);
      const bh = H * (0.06 + rand() * 0.2) * (0.5 + Math.pow(1 - Math.abs(x + bw / 2 - W * 0.5) / (W * 0.6), 1.2));
      parts.push(`<rect x="${x.toFixed(0)}" y="${(horizon - bh).toFixed(0)}" width="${bw.toFixed(0)}" height="${(bh + H * 0.15).toFixed(0)}" fill="${pal.bg2}" opacity="0.72"/>`);
      if (rand() > 0.55) {
        parts.push(`<rect x="${(x + bw * 0.42).toFixed(0)}" y="${(horizon - bh - H * 0.05).toFixed(0)}" width="${Math.max(2, W * 0.004).toFixed(0)}" height="${(H * 0.05).toFixed(0)}" fill="${pal.accent2}" opacity="0.6"/>`);
      }
      for (let k = 0; k < 5; k++) {
        if (rand() > 0.5) {
          parts.push(`<rect x="${(x + bw * (0.15 + rand() * 0.65)).toFixed(0)}" y="${(horizon - bh * (0.25 + rand() * 0.65)).toFixed(0)}" width="${(bw * 0.12).toFixed(1)}" height="${(bh * 0.045).toFixed(1)}" fill="${pal.accent}" opacity="${(0.35 + rand() * 0.6).toFixed(2)}"/>`);
        }
      }
      x += bw + W * 0.005;
    }
    // foreground ruins / towers
    const fx1 = W * 0.14;
    const fx2 = W * 0.82;
    const fh1 = H * 0.33;
    const fh2 = H * 0.24;
    parts.push(`<path d="M ${fx1 - W * 0.035} ${horizon + H * 0.12} L ${fx1 - W * 0.025} ${horizon - fh1 * 0.7} L ${fx1 - W * 0.01} ${horizon - fh1 * 0.86} L ${fx1} ${horizon - fh1} L ${fx1 + W * 0.014} ${horizon - fh1 * 0.8} L ${fx1 + W * 0.03} ${horizon - fh1 * 0.92} L ${fx1 + W * 0.045} ${horizon + H * 0.12} Z" fill="#050707" stroke="${pal.accent}" stroke-opacity="0.25" stroke-width="${W * 0.002}"/>`);
    parts.push(`<path d="M ${fx2 - W * 0.03} ${horizon + H * 0.12} L ${fx2 - W * 0.018} ${horizon - fh2 * 0.72} L ${fx2 - W * 0.004} ${horizon - fh2 * 0.9} L ${fx2 + W * 0.008} ${horizon - fh2} L ${fx2 + W * 0.024} ${horizon - fh2 * 0.7} L ${fx2 + W * 0.036} ${horizon + H * 0.12} Z" fill="#050707" stroke="${pal.accent2}" stroke-opacity="0.3" stroke-width="${W * 0.002}"/>`);
    parts.push(`<rect x="${fx1 - W * 0.003}" y="${horizon - fh1 - H * 0.04}" width="${W * 0.006}" height="${H * 0.04}" fill="#050707"/>`);
    parts.push(`<circle cx="${fx1}" cy="${horizon - fh1 - H * 0.04}" r="${W * 0.004}" fill="${pal.accent}"/>`);
    // ground
    parts.push(`<path d="M 0 ${horizon + H * 0.12} L ${W} ${horizon + H * 0.06} L ${W} ${H} L 0 ${H} Z" fill="${pal.bg}"/>`);
    for (let i = 0; i < 16; i++) {
      const xx = rand() * W;
      const yy = horizon + H * (0.15 + rand() * 0.26);
      const len = W * (0.03 + rand() * 0.14);
      parts.push(`<line x1="${xx.toFixed(0)}" y1="${yy.toFixed(0)}" x2="${(xx + len).toFixed(0)}" y2="${(yy + (rand() - 0.5) * H * 0.02).toFixed(0)}" stroke="${pal.accent}" stroke-opacity="${(0.1 + rand() * 0.25).toFixed(2)}" stroke-width="${W * 0.0015}"/>`);
    }
    // lone figure silhouette
    const px = W * (0.46 + rand() * 0.1);
    const py = horizon + H * 0.18;
    const ph = H * 0.13;
    parts.push(`<g fill="#030404"><circle cx="${px}" cy="${py - ph}" r="${ph * 0.115}"/><path d="M ${px - ph * 0.17} ${py - ph * 0.86} Q ${px} ${py - ph * 1.02} ${px + ph * 0.17} ${py - ph * 0.86} L ${px + ph * 0.19} ${py - ph * 0.2} L ${px - ph * 0.19} ${py - ph * 0.2} Z"/><rect x="${px - ph * 0.17}" y="${py - ph * 0.24}" width="${ph * 0.13}" height="${ph * 0.44}" rx="${ph * 0.04}"/><rect x="${px + ph * 0.04}" y="${py - ph * 0.24}" width="${ph * 0.13}" height="${ph * 0.44}" rx="${ph * 0.04}"/><path d="M ${px - ph * 0.2} ${py - ph * 0.8} L ${px - ph * 0.36} ${py - ph * 0.28}" stroke="#030404" stroke-width="${ph * 0.08}" stroke-linecap="round"/></g>`);
    parts.push(`<ellipse cx="${px}" cy="${py + ph * 0.24}" rx="${ph * 0.45}" ry="${ph * 0.055}" fill="#000" opacity="0.55"/>`);
    // light beam from tower
    parts.push(`<path d="M ${fx1} ${horizon - fh1 - H * 0.04} L ${fx1 - W * 0.3} ${horizon - H * 0.55} L ${fx1 - W * 0.24} ${horizon - H * 0.5} Z" fill="${pal.accent2}" opacity="0.07"/>`);
  }

  // Scanlines + vignette + grain
  parts.push(`<rect width="${W}" height="${H}" fill="url(#shade)"/>`);
  for (let y = 0; y < H; y += Math.max(4, Math.round(H / 220))) {
    parts.push(`<rect x="0" y="${y}" width="${W}" height="1" fill="#000" opacity="0.14"/>`);
  }
  parts.push(`<rect width="${W}" height="${H}" filter="url(#grain)" opacity="0.4" fill="transparent"/>`);

  // Editorial frame & typography
  if (showTitle) {
    parts.push(`<g font-family="Arial, Helvetica, sans-serif">`);
    parts.push(`<rect x="${pad}" y="${pad}" width="${W * 0.07}" height="${H * 0.007}" fill="${pal.accent}"/>`);
    parts.push(`<text x="${pad}" y="${pad + H * 0.036}" font-size="${Math.max(10, baseFont * 0.17)}" fill="${pal.text}" letter-spacing="${baseFont * 0.03}" font-weight="700" opacity="0.82">MODUS ORIGINAL</text>`);
    parts.push(`<text x="${W - pad}" y="${pad + H * 0.036}" text-anchor="end" font-size="${Math.max(10, baseFont * 0.17)}" fill="${pal.accent}" letter-spacing="${baseFont * 0.03}" font-weight="700">${esc(style.toUpperCase())}</text>`);
    const words = title.split(' ');
    const lines: string[] = [];
    let line = '';
    for (const w of words) {
      if ((line + ' ' + w).trim().length > 11 && line) {
        lines.push(line.trim());
        line = w;
      } else line = (line + ' ' + w).trim();
    }
    if (line) lines.push(line);
    const display = lines.slice(0, 3);
    let fs = Math.min(W * 0.12, (W - pad * 2) / Math.max(...display.map((l) => l.length)) * 1.58);
    const lineHeight = fs * 0.93;
    let ty = H - pad - H * 0.055 - (display.length - 1) * lineHeight;
    const subY = Math.max(pad + H * 0.11, ty - fs * 0.86);
    parts.push(`<text x="${pad}" y="${subY}" font-size="${Math.max(11, baseFont * 0.21)}" fill="${pal.accent}" letter-spacing="${baseFont * 0.045}" font-weight="700">${esc(sub)}</text>`);
    for (const dl of display) {
      parts.push(`<text x="${pad - fs * 0.02}" y="${ty}" font-size="${fs}" font-weight="900" fill="${pal.text}" letter-spacing="${-fs * 0.035}" stroke="#000" stroke-opacity="0.35" stroke-width="${fs * 0.012}">${esc(dl)}</text>`);
      ty += lineHeight;
    }
    parts.push(`<text x="${pad}" y="${H - pad}" font-size="${Math.max(9, baseFont * 0.15)}" fill="${pal.dim}" letter-spacing="${baseFont * 0.04}">CVG NETWORK STUDIOS  /  LOCAL ENGINE  /  SEED ${seedString.slice(0, 12).toUpperCase()}</text>`);
    parts.push(`</g>`);
  }
  // corner ticks
  const c = W * 0.028;
  parts.push(`<g stroke="${pal.accent}" stroke-width="${W * 0.002}" opacity="0.6" fill="none"><path d="M ${pad} ${H * 0.5 - c} L ${pad} ${H * 0.5} L ${pad + c} ${H * 0.5}"/></g>`);
  parts.push(`</svg>`);
  return parts.join('');
}

export function proceduralMetaFromPrompt(prompt: string) {
  return { title: extractTitle(prompt).title, sub: extractTitle(prompt).sub };
}
