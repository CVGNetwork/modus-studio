import { join } from 'node:path';
import { db, now, uid, json, parseJson, assetRow, OUTPUT_DIR, getSetting } from './db';
import { createAssetFromPath } from './storage';
import { generateProceduralImage } from './media';
import { llmConfigured, chatLLM, getLlmStatus } from './ai';

export type CoreAttachment = { id: string; name: string; kind: string; role: string };
export type CoreStep = { id: string; title: string; module: string; detail: string; status: 'planned' | 'needs_input' | 'done'; result?: string };
export type CorePlan = {
  intent: string;
  title: string;
  summary: string;
  engine: string;
  steps: CoreStep[];
  recommended: { tools: string[]; models: { name: string; note: string }[] };
  attachments: CoreAttachment[];
  studioPath: string;
  studioLabel: string;
  notes: string[];
  executed?: boolean;
  projectId?: string;
  redirect?: string;
};

function detectStyle(prompt: string): { style: string; palette: string; descriptors: string[] } {
  const p = prompt.toLowerCase();
  if (/fallout|wasteland|post.apoc|nuclear|ruin/.test(p)) return { style: 'Wasteland', palette: 'amber, rust, toxic teal and deep charcoal', descriptors: ['cracked wasteland', 'ruined skyline', 'dust haze', 'lone ranger silhouette', 'amber sun'] };
  if (/horror|dark|haunted|nightmare|demon|blood/.test(p)) return { style: 'Horror', palette: 'blood red, ash grey and pitch black', descriptors: ['flickering red light', 'abandoned corridor', 'floor fog', 'deep shadow', 'unsettling stillness'] };
  if (/neon|cyber|hacker|matrix|emerald/.test(p)) return { style: 'Neon Noir', palette: 'neon green, cyan and wet black', descriptors: ['rain-slick alley', 'glowing emerald signs', 'reflective asphalt', 'distant silhouette', 'steam'] };
  if (/synth|retro|80s|sunset|vapor|drive/.test(p)) return { style: 'Retro Synth', palette: 'hot magenta, orange and midnight violet', descriptors: ['chrome horizon', 'eclipse sun', 'perspective grid', 'long shadows', 'analog haze'] };
  if (/space|galaxy|cosmic|planet|astronaut|orbit/.test(p)) return { style: 'Cosmic', palette: 'deep blue, cyan and nebula violet', descriptors: ['ringed planet', 'drifting astronaut', 'green nebula', 'star field', 'cold rim light'] };
  if (/anime|amv/.test(p)) return { style: 'Anime', palette: 'saturated cyan, coral red and ink black', descriptors: ['speed lines', 'dramatic sky', 'character close-up', 'impact frame', 'night city'] };
  return { style: 'Cinematic', palette: 'teal, amber and deep charcoal', descriptors: ['wide establishing shot', 'dramatic backlight', 'atmospheric haze', 'strong silhouette', 'film grain'] };
}

function cleanTitle(raw: string): string {
  let t = raw.replace(/\s+/g, ' ').trim();
  t = t.replace(/^(?:a|an|the)\s+/i, '');
  t = t.replace(/[.!?]+$/, '');
  if (t.length > 62) t = t.split(' ').slice(0, 8).join(' ');
  return t.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function deriveTitle(prompt: string, fallback = 'New Production'): string {
  const m = prompt.match(/(?:create|make|build|generate|produce|design|edit|cut)\s+(?:me\s+)?(?:a\s+|an\s+|the\s+)?(.+?)(?:\s+using\b|\s+from\b|\s+with my\b|[.!?]|$)/i);
  if (m && m[1] && m[1].trim().length > 2) {
    let t = m[1].trim();
    t = t.replace(/\s+(in|as)\s+(a\s+)?\d+\s*(s|x|px|seconds?|minutes?).*$/i, '');
    return cleanTitle(t);
  }
  return cleanTitle(prompt.split(/[.,\n]/)[0].split(' ').slice(0, 7).join(' ')) || fallback;
}

function detectIntent(prompt: string): string {
  const p = prompt.toLowerCase();
  if (/\b(music video|amv|gmv|lyric video|visualizer|music vid)\b/.test(p)) return 'music_video';
  if (/\b(thumbnail|poster|album cover|logo|banner|graphic|social media post|cover art|typography)\b/.test(p)) return 'design';
  if (/\b(caption|captions|subtitle|subtitles|transcri|srt|vtt)\b/.test(p)) return 'captions';
  if (/\b(clip|clips|highlight|highlights|shorts|twitch|stream|tiktok|reels?)\b/.test(p)) return 'clips';
  if (/\b(workflow|automate|automation|pipeline|batch process)\b/.test(p)) return 'workflow';
  if (/\b(song|music|beat|melody|lyrics|instrumental|compose|soundtrack|sound effect|sfx)\b/.test(p)) return 'music';
  if (/\b(video|footage|b-roll|scene|motion|animate|cinematic shot)\b/.test(p)) return 'video';
  if (/\b(image|picture|photo|artwork|concept art|illustration|generate art|visual)\b/.test(p)) return 'image';
  return 'general';
}

function assignAttachments(assets: any[], intent: string, prompt: string): CoreAttachment[] {
  const out: CoreAttachment[] = [];
  const p = prompt.toLowerCase();
  let firstImageSeen = false;
  for (const a of assets) {
    let role = 'Reference / source';
    if (a.kind === 'audio') role = intent === 'music_video' ? 'Song / audio track' : 'Audio source';
    else if (a.kind === 'video') role = intent === 'clips' ? 'Footage to clip' : intent === 'music_video' ? 'Footage / visual reference' : 'Video source';
    else if (a.kind === 'image' || a.kind === 'gif') {
      if (/avatar|character|portrait|me\b|my face/.test(p) && !firstImageSeen) {
        role = 'Avatar / featured character';
        firstImageSeen = true;
      } else if (intent === 'design') role = 'Artwork to preserve';
      else if (/logo/.test(p) && !out.some((x) => x.role === 'Logo to preserve')) role = 'Logo to preserve';
      else role = firstImageSeen ? 'Scene reference' : 'Key visual reference';
      firstImageSeen = true;
    } else if (a.kind === 'subtitle') role = 'Caption source';
    out.push({ id: a.id, name: a.name, kind: a.kind, role });
  }
  return out;
}

const STUDIOS: Record<string, { path: string; label: string }> = {
  music_video: { path: '/music-videos', label: 'Music Video Studio' },
  design: { path: '/design', label: 'Design Studio' },
  image: { path: '/image', label: 'Image Studio' },
  video: { path: '/video', label: 'Video Generation' },
  music: { path: '/music-pro', label: 'Music Studio Pro' },
  clips: { path: '/clipper', label: 'Auto Clipper' },
  captions: { path: '/captions', label: 'Caption Studio' },
  workflow: { path: '/workflows', label: 'Workflow Builder' },
  general: { path: '/', label: 'Dashboard' },
};

export function buildLocalPlan(prompt: string, assetIds: string[]): CorePlan {
  const assets = assetIds.map((id) => assetRow(id)).filter(Boolean);
  const intent = detectIntent(prompt);
  const style = detectStyle(prompt);
  const title = deriveTitle(prompt, STUDIOS[intent].label);
  const attachments = assignAttachments(assets, intent, prompt);
  const audio = attachments.find((a) => a.kind === 'audio');
  const avatar = attachments.find((a) => /Avatar/i.test(a.role));
  const images = attachments.filter((a) => a.kind === 'image' || a.kind === 'gif');
  const studio = STUDIOS[intent];
  let summary = '';
  let steps: CoreStep[] = [];
  let recommended: CorePlan['recommended'] = { tools: [], models: [] };
  const notes: string[] = [];

  switch (intent) {
    case 'music_video': {
      const mode = /\bamv\b|anime/.test(prompt.toLowerCase()) ? 'amv' : /\bgmv\b|game/.test(prompt.toLowerCase()) ? 'gmv' : /horror|dark/.test(prompt.toLowerCase()) ? 'horror' : /lyric/.test(prompt.toLowerCase()) ? 'lyric' : /visualizer/.test(prompt.toLowerCase()) ? 'visualizer' : 'cinematic';
      summary = `I mapped this request to a ${mode.toUpperCase()} music-video production in the ${style.style} direction. The look uses ${style.palette}. I will analyze the track structure, build a beat-synced storyboard, render original scene visuals that respect your attached avatar and references, then assemble the cut and hand it to Video Studio Pro for polish.`;
      steps = [
        { id: 'analyze', title: 'Analyze song structure', module: 'Music Video Studio', detail: 'Detect BPM, beats, energy, drops, breakdowns and vocal/lyric zones in the local analyzer.', status: audio ? 'planned' : 'needs_input' },
        { id: 'direction', title: 'Lock art direction', module: 'Creative Core', detail: `Use ${style.style} palette (${style.palette}) and preserve the identity of the attached avatar, logo and reference images.`, status: 'planned' },
        { id: 'storyboard', title: 'Build storyboard + scene stills', module: 'Creative Core + Image engine', detail: 'Create a scene-by-scene storyboard and render original scene stills. Attached references seed the look; nothing is copied from unlicensed footage.', status: 'planned' },
        { id: 'assemble', title: 'Assemble beat-synced edit', module: 'Music Video Studio (FFmpeg)', detail: 'Cut scenes on detected beats and drops, add Ken Burns camera motion, transition at section changes, grade and lay lyrics if requested.', status: 'planned' },
        { id: 'polish', title: 'Finish in Video Studio Pro', module: 'Video Studio Pro', detail: 'Trim, add titles, keyframes, overlays and audio mix, then export the master.', status: 'planned' },
        { id: 'export', title: 'Render + export master', module: 'Render Center', detail: 'Queue final renders for 16:9, 9:16 or 1:1 and save every version to the project library.', status: 'planned' },
      ];
      recommended = {
        tools: ['Music Video Studio', 'Beat detector (Web Audio)', 'Procedural Art Engine', 'FFmpeg assembler', 'Video Studio Pro'],
        models: [
          { name: 'Local Procedural Engine', note: 'Available now — produces original scene stills with no downloads.' },
          { name: 'FLUX.1 [schnell]', note: 'Optional if ComfyUI is connected. Apache-2.0, ~12 GB VRAM recommended.' },
          { name: 'ACE-Step', note: 'Optional for vocal songs. Not installed on this computer.' },
        ],
      };
      if (!audio) notes.push('No song is attached yet. Attach an audio asset or upload a track; the project will still be created with a storyboard so you can drop the song in.');
      if (!images.length) notes.push('No visual references are attached. The storyboard will use original procedural scene stills. Attach an avatar or reference images to guide the look.');
      if (audio) notes.push(`Song attached: "${audio.name}". Analyze it inside Music Video Studio to lock scene cuts to its real beat grid.`);
      if (avatar) notes.push(`Avatar attached: "${avatar.name}". Character-consistency guidance is added to each scene prompt.`);
      if (images.length && !avatar) notes.push(`${images.length} reference image${images.length > 1 ? 's' : ''} attached and assigned to the storyboard.`);
      break;
    }
    case 'design': {
      summary = `I will set up a layered design project titled "${title}" in ${style.style.toLowerCase()} styling with ${style.palette}. It will preserve attached logos, avatars and screenshots as separate locked layers where possible, then generate a base composition you can edit in the Design Studio.`;
      steps = [
        { id: 'direction', title: 'Set canvas + visual direction', module: 'Design Studio', detail: 'Choose a canvas preset and establish typography, palette and safe zones.', status: 'planned' },
        { id: 'base', title: 'Render base artwork', module: 'Procedural Art Engine', detail: `Render a ${style.style} background/key visual with ${style.palette}.`, status: 'planned' },
        { id: 'compose', title: 'Compose preserved assets + typography', module: 'Design Studio', detail: 'Place the logo, avatar, text and effects on separate editable layers.', status: images.length ? 'planned' : 'needs_input' },
        { id: 'export', title: 'Export platform sizes', module: 'Design Studio + Render Center', detail: 'Export PNG, JPEG or transparent PNG in the required dimensions.', status: 'planned' },
      ];
      recommended = { tools: ['Design Studio (layers, masks, text effects)', 'Procedural Art Engine', 'Sharp export pipeline'], models: [{ name: 'ComfyUI + SDXL', note: 'Optional for diffusion backgrounds when ComfyUI is connected.' }] };
      if (!images.length) notes.push('No source artwork is attached. The base composition will be generated from scratch; attach a logo, avatar or screenshot to preserve it as a layer.');
      break;
    }
    case 'image': {
      summary = `I will create an original key visual for "${title}" using the local procedural engine in a ${style.style} direction (${style.palette}). ${images.length ? 'Attached references will be blended into the render using your strength control.' : 'Add reference images to guide image-to-image blending.'}`;
      steps = [
        { id: 'prompt', title: 'Expand the prompt', module: 'Creative Core', detail: `Art direction: ${style.descriptors.join(', ')}.`, status: 'planned' },
        { id: 'generate', title: 'Generate key visual', module: 'Image Studio', detail: 'Render at up to 2048px with seed control. Use ComfyUI for diffusion if it is connected.', status: 'planned' },
        { id: 'refine', title: 'Refine + upscale', module: 'Image Studio tools', detail: 'Upscale 2x, restore detail, remove background if needed.', status: 'planned' },
      ];
      recommended = { tools: ['Image Studio', 'Procedural Art Engine', 'Image tools (upscale, restore, background removal)'], models: [{ name: 'Local Procedural Engine', note: 'Available now. Not a diffusion model.' }, { name: 'SDXL Base 1.0 / FLUX.1 [schnell]', note: 'Optional via ComfyUI when installed.' }] };
      break;
    }
    case 'video': {
      const aspect = /vertical|short|9:16|portrait/.test(prompt.toLowerCase()) ? '9:16' : /square/.test(prompt.toLowerCase()) ? '1:1' : '16:9';
      const dur = Number(prompt.match(/(\d+)\s*(?:s|sec|second)/i)?.[1] || 6);
      summary = `I will set up a ${dur}-second ${aspect} motion scene for "${title}" in a ${style.style} direction. The MODUS Motion Engine will render real camera motion, a transition and color grade locally. For diffusion video, a compatible ComfyUI video workflow is required.`;
      steps = [
        { id: 'plan', title: 'Plan shots + motion', module: 'Creative Core', detail: `Shots: ${style.descriptors.slice(0, 3).join(' → ')}. Camera: slow push-in with a mid-scene dissolve.`, status: 'planned' },
        { id: 'generate', title: 'Render motion scene', module: 'Video Generation (Motion Engine)', detail: `Render ${dur}s at ${aspect} with the selected camera motion.`, status: 'planned' },
        { id: 'edit', title: 'Continue in Video Studio Pro', module: 'Video Studio Pro', detail: 'Extend with titles, audio, overlays and more scenes.', status: 'planned' },
      ];
      recommended = { tools: ['Video Generation (MODUS Motion Engine)', 'Video Studio Pro', 'Render Center'], models: [{ name: 'MODUS Motion Engine', note: 'Available now. Procedural camera motion, not diffusion video.' }, { name: 'Wan 2.1 T2V 1.3B / LTX-Video', note: 'Optional via ComfyUI video workflows. Not installed.' }] };
      break;
    }
    case 'music': {
      summary = `I will open Music Studio Pro for "${title}". The shared DAW engine gives you instruments, MIDI, audio editing, a mixer, mastering and WAV or stem export on this computer. For text-to-song with vocals, a local music-generation model or your own provider key in AI Music Studio is required; none is installed yet, so the built-in instruments and Audio Editor are the honest local options.`;
      steps = [
        { id: 'tempo', title: 'Set tempo, key and arrangement', module: 'Music Studio Pro', detail: 'Choose tempo, key and song sections (intro, verse, chorus, bridge, outro).', status: 'planned' },
        { id: 'compose', title: 'Program drums, bass, chords and lead', module: 'Music Studio Pro', detail: 'Use the instrument presets, Piano Roll, audio editor and workspaces.', status: 'planned' },
        { id: 'mix', title: 'Mix + render WAV', module: 'Music Studio Pro', detail: 'Balance tracks in the mixer, add effects, master and export WAV or stems to the library.', status: 'planned' },
      ];
      recommended = { tools: ['Music Studio Pro', 'Audio Editor', 'SFX generator'], models: [{ name: 'ACE-Step (Apache-2.0)', note: 'Optional lyrics-to-song model. Needs Python + GPU and is not installed.' }, { name: 'MusicGen Small', note: 'CC-BY-NC-4.0 weights: non-commercial only. Not installed.' }] };
      break;
    }
    case 'clips': {
      const video = attachments.find((a) => a.kind === 'video');
      summary = `I will prepare an automatic clipping session for "${title}". The analyzer scans audio energy peaks and scene changes, scores highlight windows, and cuts vertical or horizontal clips. True game-event recognition (kills, bosses, objectives) needs an optional vision model; the local detector uses real signal analysis and lets you review every candidate.`;
      steps = [
        { id: 'analyze', title: 'Scan footage for highlight peaks', module: 'Auto Clipper', detail: 'Measure per-second loudness and scene cuts; score candidate windows with the selected game profile.', status: video ? 'planned' : 'needs_input' },
        { id: 'review', title: 'Review, trim and approve clips', module: 'Auto Clipper', detail: 'Adjust lead-in/out, approve or reject each candidate.', status: 'planned' },
        { id: 'format', title: 'Render short-form versions', module: 'Render Center', detail: 'Export 9:16, 1:1 or 16:9 clips with clean audio.', status: 'planned' },
        { id: 'publish', title: 'Prepare platform packages', module: 'Social Publisher', detail: 'Create titles, descriptions and hashtags. Direct posting runs only when an official account is connected.', status: 'planned' },
      ];
      recommended = { tools: ['Auto Clipper', 'Signal analyzer (FFmpeg)', 'Caption Studio', 'Social Publisher'], models: [{ name: 'Whisper (MIT)', note: 'Optional for clip captions when a local Whisper endpoint is configured.' }] };
      if (!video) notes.push('No footage is attached. Upload a PC, Xbox, OBS or stream recording in Auto Clipper.');
      break;
    }
    case 'captions': {
      summary = `I will open Caption Studio for "${title}". You can transcribe with a local Whisper-compatible endpoint, import SRT/VTT, restyle captions, burn them into video or export SRT/VTT.`;
      steps = [
        { id: 'transcribe', title: 'Transcribe audio', module: 'Caption Studio', detail: 'Uses the configured local Whisper endpoint. If none is configured, import SRT/VTT or type cues manually.', status: 'planned' },
        { id: 'style', title: 'Style + time captions', module: 'Caption Studio', detail: 'Edit cues, speakers, fonts, colors, outlines, karaoke highlight and position.', status: 'planned' },
        { id: 'export', title: 'Export captions or burn in', module: 'Render Center', detail: 'Save SRT/VTT to the library or render a captioned MP4.', status: 'planned' },
      ];
      recommended = { tools: ['Caption Studio', 'FFmpeg libass burn-in'], models: [{ name: 'Whisper large-v3 (MIT)', note: 'Needs a local Whisper-compatible server URL in Settings.' }] };
      break;
    }
    case 'workflow': {
      summary = `I will open the Workflow Builder for "${title}". You can connect generation, image tools, motion, GIF, audio and conversion nodes into a reusable pipeline, save it, and run it through the job queue with step logs.`;
      steps = [
        { id: 'design', title: 'Lay out the pipeline', module: 'Workflow Builder', detail: 'Add nodes, connect outputs to inputs and configure each step.', status: 'planned' },
        { id: 'run', title: 'Run + monitor', module: 'Job Queue', detail: 'Execute nodes in order with conditions, failures and logs recorded.', status: 'planned' },
      ];
      recommended = { tools: ['Workflow Builder', 'Job queue worker'], models: [{ name: 'Local engines only', note: 'Workflow nodes use processing that works on this computer today.' }] };
      break;
    }
    default: {
      summary = `I can route this request across the MODUS studios. "${title}" does not clearly name a single studio yet, so I prepared a general production plan. Tell me the output you want — image, design, video, music video, music, captions, clips or workflow — and attach any assets I should use.`;
      steps = [
        { id: 'scope', title: 'Choose the output format', module: 'Creative Core', detail: 'Image, design, video, music video, song, captions, clips or automation.', status: 'planned' },
        { id: 'assets', title: 'Attach source assets', module: 'Asset Library', detail: 'Add songs, avatars, references or footage. Attachments stay local unless you select an external endpoint.', status: 'planned' },
        { id: 'route', title: 'Open the right studio', module: 'Creative Core', detail: 'I will carry your prompt, references and settings into the studio.', status: 'planned' },
      ];
      recommended = { tools: Object.values(STUDIOS).filter((s) => s.path !== '/').map((s) => s.label), models: [] };
    }
  }
  return { intent, title, summary, engine: 'local-planner', steps, recommended, attachments, studioPath: studio.path, studioLabel: studio.label, notes };
}

function planFromLlmJson(raw: string, fallback: CorePlan): CorePlan | null {
  try {
    const cleaned = raw.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
    const data = JSON.parse(cleaned);
    if (!data || typeof data !== 'object') return null;
    const allowedIntents = Object.keys(STUDIOS);
    if (!allowedIntents.includes(data.intent) || !data.title || !data.summary) return null;
    const merged: CorePlan = {
      ...fallback,
      intent: data.intent,
      title: String(data.title).slice(0, 80),
      summary: String(data.summary).slice(0, 1800),
      engine: 'local-llm',
      studioPath: STUDIOS[data.intent].path,
      studioLabel: STUDIOS[data.intent].label,
      notes: Array.isArray(data.notes) ? data.notes.slice(0, 5).map(String) : fallback.notes,
    };
    if (data.intent !== fallback.intent) {
      // Keep the templated plan for the intent the LLM chose so actions remain executable.
      const rebuilt = buildLocalPlanWithIntent(fallback, data.intent);
      merged.steps = rebuilt.steps;
      merged.recommended = rebuilt.recommended;
    }
    if (Array.isArray(data.steps)) {
      // Only allow step titles/details to be improved, never the status or module/action semantics.
      merged.steps = fallback.steps.map((s, i) => {
        const cand = data.steps[i];
        if (cand && typeof cand === 'object' && cand.title && cand.detail) return { ...s, title: String(cand.title).slice(0, 90), detail: String(cand.detail).slice(0, 260) };
        return s;
      });
    }
    if (data.recommended?.tools?.length) merged.recommended = { ...fallback.recommended, tools: data.recommended.tools.slice(0, 6).map(String) };
    return merged;
  } catch {
    return null;
  }
}

function buildLocalPlanWithIntent(base: CorePlan, intent: string): { steps: CoreStep[]; recommended: CorePlan['recommended'] } {
  // Re-run the local planner for the chosen intent by using a short representative prompt while keeping attachments.
  const probe = intent === 'music_video' ? 'music video' : intent === 'design' ? 'thumbnail design' : intent;
  const p = buildLocalPlan(probe, base.attachments.map((a) => a.id));
  return { steps: p.steps, recommended: p.recommended };
}

export async function planCreativeRequest(prompt: string, assetIds: string[], history: { role: string; content: string }[] = []): Promise<CorePlan> {
  const local = buildLocalPlan(prompt, assetIds);
  if (!llmConfigured().ready) return local;
  try {
    const status = await getLlmStatus();
    if (!status.reachable) return local;
    const studioLabel = getSetting('studio_name', '').trim() || 'your studio';
    const system = `You are MODUS Creative Core for ${studioLabel}, a private local-first creative production platform.
Reply ONLY with a JSON object. Never claim that media was already generated, uploaded, published or downloaded. Never invent connected accounts or installed models.
Studios: image (/image, procedural engine now; ComfyUI optional), design (/design), video (/video, procedural Motion Engine now; diffusion video not installed), music-videos (/music-videos, upload song, beat sync, procedural stills), music (/music-pro, Music Studio Pro DAW; AI music models not installed), clips (/clipper, signal-based highlights), captions (/captions, Whisper endpoint optional), workflows (/workflows).
Allowed intents: general, music_video, design, image, video, music, clips, captions, workflow.
Return shape: {"intent":"...","title":"short production title","summary":"2-4 sentence plan using the user's actual attachments if any","steps":[{"title":"...","detail":"..."}],"recommended":{"tools":["..."]},"notes":["..."]}.
You may improve step wording, but do not promise features marked optional/not installed. Respect that the local engine is procedural art, not a diffusion model.`;
    const historyText = history.slice(-6).map((h) => `${h.role}: ${h.content.slice(0, 400)}`).join('\n');
    const assetText = local.attachments.map((a) => `${a.role}: ${a.name} (${a.kind})`).join('; ') || 'none';
    const raw = await chatLLM([
      { role: 'system', content: system },
      { role: 'user', content: `Recent conversation:\n${historyText}\n\nAttached assets: ${assetText}\n\nCurrent request: ${prompt}\n\nLocal route guess: ${local.intent}. Suggested step skeleton: ${JSON.stringify(local.steps.map((s) => ({ title: s.title, detail: s.detail })))}` },
    ], { json: true, temperature: 0.35, maxTokens: 1000 });
    const enhanced = planFromLlmJson(raw, local);
    return enhanced || local;
  } catch {
    return local;
  }
}

export async function executeCorePlan(messageId: string, userId: string): Promise<CorePlan> {
  const row = db.query('SELECT * FROM core_messages WHERE id = ?').get(messageId) as any;
  if (!row) throw new Error('Plan message not found.');
  const meta = parseJson<any>(row.meta, {});
  const plan: CorePlan | undefined = meta.plan;
  if (!plan) throw new Error('This message has no executable plan.');
  if (plan.executed) return plan;
  const user = db.query('SELECT id, name FROM users WHERE id = ?').get(userId) as any;
  const ts = now();
  const projectId = uid('prj_');
  const attachments = plan.attachments || [];
  const assetRows = attachments.map((a) => assetRow(a.id)).filter(Boolean);
  const firstImage = assetRows.find((a) => a.kind === 'image');
  const audio = assetRows.find((a) => a.kind === 'audio');
  const video = assetRows.find((a) => a.kind === 'video');
  const styleInfo = detectStyle(`${row.content} ${plan.title}`);
  const description = plan.summary;
  const typeMap: Record<string, string> = { music_video: 'music-video', design: 'design', image: 'image', video: 'video', music: 'music', clips: 'clips', captions: 'captions', workflow: 'workflow', general: 'production' };
  const status = plan.steps.some((s) => s.status === 'needs_input') ? 'draft' : 'in_progress';
  let coverAssetId = firstImage?.id || null;
  const projectMeta: Record<string, any> = {
    createdBy: 'creative-core', prompt: row.content, plan, audioAssetId: audio?.id || null,
    avatarAssetId: attachments.find((a) => /avatar/i.test(a.role))?.id || null,
    referenceAssetIds: assetRows.filter((a) => a.kind === 'image' && a.id !== coverAssetId).map((a) => a.id),
    sourceMessageId: messageId,
  };
  db.query('INSERT INTO projects (id, name, description, type, status, accent, owner_id, cover_asset_id, meta, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    projectId, plan.title, description, typeMap[plan.intent] || 'production', status, '#ff2333', userId, coverAssetId, json(projectMeta), ts, ts,
  );
  const createdAssets: any[] = [];
  const newSteps = plan.steps.map((s) => ({ ...s }));
  let redirect = plan.studioPath;

  try {
    if (plan.intent === 'music_video' || plan.intent === 'video') {
      const isMv = plan.intent === 'music_video';
      const aspect = '16:9';
      const W = 1280, H = 720;
      const sceneBeats = [
        { title: 'Opening signal', suffix: 'wide establishing shot, lone silhouette against a huge amber sun, desolate horizon, dust and embers, telegraph pole and ruined radio tower' },
        { title: 'Into the ruins', suffix: 'character walking through a destroyed megacity street, collapsed concrete, toxic teal haze, shafts of amber light, cinematic depth' },
        { title: 'The wasteland ranger', suffix: 'heroic low-angle portrait of a hooded ranger with a glowing visor and weathered armor, rim light, embers crossing the frame, dust storm' },
        { title: 'Signal lost / breakdown', suffix: 'silent ruined control room, cracked monitors glowing teal, dust floating in a single beam of light, atmospheric wide shot' },
        { title: 'Drop / full impact', suffix: 'massive neon-green energy burst over the ruined city skyline, dynamic diagonal composition, bright core, embers and shards, epic scale' },
        { title: 'Afterglow / outro', suffix: 'small figure walking toward a distant green horizon at dawn, footprints in ash, calm cinematic ending, huge negative space' },
      ];
      const scenes: any[] = [];
      const sceneCount = isMv ? 6 : 3;
      for (let i = 0; i < sceneCount; i++) {
        const sb = sceneBeats[i];
        const prompt = `${styleInfo.style} scene: ${sb.suffix}. Inspired by the request: ${plan.title}. ${attachments.some((a) => /avatar/i.test(a.role)) ? 'Keep the attached avatar character consistent as the featured figure.' : ''}`;
        const seed = `${projectId}-scene-${i}`;
        const out = join(OUTPUT_DIR, `core_scene_${uid()}.png`);
        await generateProceduralImage({ prompt, style: styleInfo.style, width: 1024, height: 576, seed, format: 'png', referencePath: undefined, showTitle: false }, out);
        const asset = await createAssetFromPath(out, {
          name: `${plan.title} — Scene ${i + 1} ${sb.title}.png`, kind: 'image', ext: 'png', projectId, ownerId: userId, source: 'creative-core-storyboard',
          tags: ['storyboard', 'scene', plan.intent, styleInfo.style.toLowerCase()],
          meta: { prompt, style: styleInfo.style, seed, source: 'procedural-engine', engine: 'Local Procedural Engine', sceneIndex: i, aspect: '16:9' },
        });
        createdAssets.push(asset);
        scenes.push({ id: `scene-${i + 1}`, index: i, title: sb.title, description: sb.suffix, prompt, style: styleInfo.style, seed, assetId: asset.id, motion: ['zoom-in', 'pan-right', 'zoom-out', 'pan-left'][i % 4], duration: isMv ? 4 : 3, mood: i === 0 ? 'intro' : i === sceneCount - 1 ? 'outro' : i === 4 ? 'drop' : 'verse' });
        if (!coverAssetId) coverAssetId = asset.id;
      }
      projectMeta.storyboard = scenes;
      projectMeta.mode = /amv|anime/i.test(row.content) ? 'amv' : /gmv|game/i.test(row.content) ? 'gmv' : /horror|dark/i.test(row.content) ? 'horror' : /lyric/i.test(row.content) ? 'lyric' : 'cinematic';
      projectMeta.style = styleInfo.style;
      projectMeta.palette = styleInfo.palette;
      projectMeta.studioState = { scenes, audioAssetId: audio?.id || null, aspect: '16:9', mode: projectMeta.mode };
      newSteps.forEach((s) => {
        if (s.id === 'direction') { s.status = 'done'; s.result = `Art direction set: ${styleInfo.style}.`; }
        if (s.id === 'storyboard') { s.status = 'done'; s.result = `${sceneCount} scene stills and storyboard saved to the project.`; }
        if (s.id === 'analyze') { if (audio) s.status = 'planned'; else { s.status = 'needs_input'; s.result = 'Attach or upload the song.'; } }
      });
      redirect = `${isMv ? '/music-videos' : '/video'}?project=${projectId}`;
    } else if (plan.intent === 'design' || plan.intent === 'image') {
      const isDesign = plan.intent === 'design';
      const isThumb = /thumbnail/i.test(row.content);
      const W = isThumb ? 1280 : 1024;
      const H = isThumb ? 720 : 1024;
      const prompt = `${plan.title}: ${styleInfo.descriptors.join(', ')}. Style: ${styleInfo.style}. Request: ${row.content}`;
      const out = join(OUTPUT_DIR, `core_art_${uid()}.png`);
      await generateProceduralImage({ prompt, style: styleInfo.style, width: W, height: H, seed: `${projectId}-art`, format: 'png', showTitle: true, title: plan.title }, out);
      const asset = await createAssetFromPath(out, {
        name: `${plan.title} — Base artwork.png`, kind: 'image', ext: 'png', projectId, ownerId: userId, source: 'creative-core',
        tags: ['generated', 'procedural-engine', styleInfo.style.toLowerCase()], meta: { prompt, style: styleInfo.style, engine: 'Local Procedural Engine', width: W, height: H },
      });
      createdAssets.push(asset);
      coverAssetId = coverAssetId || asset.id;
      projectMeta.studioState = { baseAssetId: asset.id, prompt, style: styleInfo.style, width: W, height: H, canvas: isThumb ? 'yt-thumb' : isDesign ? 'poster' : 'square' };
      newSteps.forEach((s) => {
        if (s.id === 'direction' || s.id === 'prompt' || s.id === 'base' || s.id === 'generate') { s.status = 'done'; s.result = 'Executed. Base artwork saved to the project.'; }
      });
      redirect = `${isDesign ? '/design' : '/image'}?project=${projectId}${isDesign ? `&asset=${asset.id}` : '&prompt=' + encodeURIComponent(row.content)}`;
    } else if (plan.intent === 'clips') {
      projectMeta.studioState = { videoAssetId: video?.id || null };
      redirect = `/clipper?project=${projectId}`;
    } else if (plan.intent === 'captions') {
      projectMeta.studioState = { videoAssetId: video?.id || audio?.id || null };
      if (video) { newSteps[0].status = 'done'; newSteps[0].result = 'Media attached. Run transcription in Caption Studio.'; }
      redirect = `/captions?project=${projectId}${video ? `&asset=${video.id}` : ''}`;
    } else if (plan.intent === 'music') {
      projectMeta.studioState = { prompt: row.content, style: styleInfo.style };
      redirect = '/music-pro';
    } else if (plan.intent === 'workflow') {
      redirect = `/workflows?project=${projectId}`;
    }
  } catch (e: any) {
    plan.notes.push(`Plan setup warning: ${String(e?.message || e).slice(0, 200)}`);
  }

  projectMeta.plan = { ...plan, steps: newSteps };
  db.query('UPDATE projects SET cover_asset_id = ?, meta = ?, updated_at = ? WHERE id = ?').run(coverAssetId, json(projectMeta), now(), projectId);
  const updated: CorePlan = { ...plan, steps: newSteps, executed: true, projectId, redirect, attachments };
  const newMeta = { ...meta, plan: updated };
  db.query('UPDATE core_messages SET meta = ? WHERE id = ?').run(json(newMeta), messageId);
  // Post a concise follow-up in the thread so the action is visible in the conversation.
  const followContent = `Project "${updated.title}" is ready in the workspace. ${updated.steps.filter((s) => s.status === 'done').length} step(s) ran now${updated.steps.some((s) => s.status === 'needs_input') ? ', and some need your input' : ''}. Open ${updated.studioLabel} to continue.`;
  db.query('INSERT INTO core_messages (id, user_id, role, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(uid('msg_'), userId, 'assistant', followContent, json({ followUp: true, plan: updated }), now());
  return updated;
}

export function hydrateCoreMessage(row: any) {
  return { ...row, meta: parseJson(row.meta, {}) };
}
