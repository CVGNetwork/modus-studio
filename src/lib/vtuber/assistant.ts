// MODUS VTuber Studio — local rule-based avatar assistant.
// This is a deterministic command parser, not a generative AI model. Every change it
// proposes is applied as a normal project edit and can be undone in the Assistant panel.
import type {
  AnimationDef, BackgroundMode, ExpressionParams, HairPhysics, Look, Scene3DConfig, TrackingSettings,
} from './types';
import { ACCESSORY_DEFS, ANIMATION_BY_ID, ANIMATION_DEFS, EXPRESSION_DEFS, POSE_DEFS } from './data';

export type AssistantIntent =
  | { kind: 'expression'; id: string; label: string; layerOnly?: boolean }
  | { kind: 'pose'; id: string; label: string }
  | { kind: 'animation'; id: string; label: string }
  | { kind: 'stop-animation'; label: string }
  | { kind: 'accessory'; id: string; action: 'equip' | 'unequip' | 'toggle'; label: string }
  | { kind: 'physics'; patch: Partial<HairPhysics>; label: string }
  | { kind: 'background'; value: BackgroundMode; label: string }
  | { kind: 'scene'; patch: Partial<Scene3DConfig>; label: string }
  | { kind: 'look'; patch: Partial<Look>; label: string }
  | { kind: 'tracking'; patch: Partial<TrackingSettings>; label: string }
  | { kind: 'create-expression'; name: string; baseId: string; tweak?: Partial<ExpressionParams>; label: string }
  | { kind: 'create-pose'; name: string; label: string }
  | { kind: 'create-animation'; name: string; motion: AnimationDef['motion']; loop: boolean; duration: number; label: string }
  | { kind: 'create-outfit'; label: string };

export type AssistantResult = { reply: string; intents: AssistantIntent[]; understood: boolean };

const EXPRESSION_ALIASES: [RegExp, string][] = [
  [/\b(happy|smil(e|ing)|cheerful|joyful)\b/, 'happy'], [/\b(sad|down|unhappy)\b/, 'sad'],
  [/\b(angry|mad|furious)\b/, 'angry'], [/\b(surprised|surprise)\b/, 'surprised'],
  [/\b(confused|puzzled|confusing)\b/, 'confused'], [/\b(embarrassed|shy|blush(ing)?)\b/, 'embarrassed'],
  [/\b(smug|smirk|confident)\b/, 'smug'], [/\b(excited|thrilled)\b/, 'excited'],
  [/\b(sleepy|tired|drowsy)\b/, 'sleepy'], [/\b(crying|cry|sobbing)\b/, 'crying'],
  [/\b(laughing|laugh)\b/, 'laughing'], [/\b(frustrated|annoyed)\b/, 'frustrated'],
  [/\b(shocked|shock)\b/, 'shocked'], [/\b(disgusted|grossed out)\b/, 'disgusted'], [/\b(neutral|normal)\b/, 'neutral'],
];

const POSE_ALIASES: [RegExp, string][] = [
  [/\b(sitting|sit)\b.*\b(cross|crossed)\b|\bcross[- ]legged\b/, 'sit-cross-legged'],
  [/\b(one leg crossed|leg crossed)\b/, 'sit-leg-crossed'],
  [/\b(hands? in lap)\b/, 'sit-hands-in-lap'],
  [/\b(sitting|sit)( down)?\b/, 'sit-normal'],
  [/\bhands? on hips?\b/, 'stand-hands-on-hips'],
  [/\barms? crossed\b/, 'stand-arms-crossed'],
  [/\bhands? behind (my |the )?back\b/, 'stand-hands-behind-back'],
  [/\b(heart hands|make a heart)\b/, 'social-heart-hands'],
  [/\b(finger heart)\b/, 'social-finger-heart'],
  [/\b(peace sign|peace)\b/, 'social-peace'],
  [/\b(thumbs up)\b/, 'social-thumbs-up'],
  [/\b(salute|saluting)\b/, 'social-salute'],
  [/\b(shrug|shrugging)\b/, 'social-shrugging'],
  [/\b(blow(ing)? a kiss|kiss)\b/, 'social-blow-kiss'],
  [/\b(point(ing)?)\b/, 'social-pointing'],
  [/\b(wav(e|ing))\b/, 'social-wave'],
  [/\b(controller|holding a controller)\b/, 'gaming-controller'],
  [/\b(keyboard|mouse)\b/, 'gaming-keyboard-mouse'],
  [/\b(relaxed gaming|chill gaming)\b/, 'gaming-relaxed'],
  [/\b(confident stance|confident)\b/, 'stand-confident'],
  [/\b(leaning|lean)\b/, 'stand-leaning'],
  [/\b(hands? raised|one hand raised)\b/, 'stand-one-hand-raised'],
  [/\b(standing|stand|neutral pose|default pose)\b/, 'stand-neutral'],
  [/\b(relaxed standing|relaxed pose)\b/, 'stand-relaxed'],
];

const COLOR_WORDS: [RegExp, string][] = [
  [/\b(red|crimson)\b/, '#ff2333'], [/\b(black|dark)\b/, '#17171e'], [/\b(white|snow)\b/, '#f2f2f7'],
  [/\b(blue|navy)\b/, '#2f6bff'], [/\b(cyan|aqua)\b/, '#2bd9ff'], [/\b(pink|rose)\b/, '#ff5fa2'],
  [/\b(purple|violet)\b/, '#8b5cf6'], [/\b(green|emerald)\b/, '#22c55e'], [/\b(yellow|gold)\b/, '#ffcf4d'],
  [/\b(orange)\b/, '#ff8a3d'], [/\b(silver|grey|gray)\b/, '#aeb6c8'],
];

const OUTFIT_WORDS: [RegExp, Look['outfit']][] = [
  [/\bhoodie\b/, 'hoodie'], [/\bjacket\b/, 'jacket'], [/\b(idol|stage outfit|idol outfit)\b/, 'idol'],
  [/\b(dress|gown)\b/, 'dress'], [/\b(suit|blazer)\b/, 'suit'], [/\b(sweater|jumper|knit)\b/, 'sweater'],
];

function has(text: string, words: RegExp) { return words.test(text); }

function matchExpression(text: string): string | null {
  for (const [re, id] of EXPRESSION_ALIASES) if (re.test(text)) return id;
  return null;
}

function matchPose(text: string): string | null {
  for (const [re, id] of POSE_ALIASES) if (re.test(text)) return id;
  // Fall back to matching pose names word by word.
  const words = text.replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
  let best: { id: string; score: number } | null = null;
  for (const p of POSE_DEFS) {
    const nameWords = p.name.toLowerCase().split(/\s+/);
    const score = nameWords.filter((w) => words.includes(w)).length;
    if (score >= 2 && (!best || score > best.score)) best = { id: p.id, score };
  }
  return best?.id || null;
}

function matchAccessory(text: string): string | null {
  const aliases: [RegExp, string][] = [
    [/\b(headphones?|headset|cans)\b/, 'headphones'], [/\bcat ears?\b/, 'cat-ears'], [/\bhalo\b/, 'halo'],
    [/\bcrown\b/, 'crown'], [/\bcap\b/, 'cap'], [/\bsunglasses\b|\bshades\b/, 'sunglasses'],
    [/\bglasses\b|\beyeglasses\b/, 'glasses'], [/\b(face )?mask\b/, 'face-mask'], [/\bearrings?\b/, 'earrings'],
    [/\b(chain|necklace)\b/, 'chain'], [/\b(choker| collar)\b/, 'collar'], [/\bscarf\b/, 'scarf'],
    [/\bribbon\b|\bbow tie\b/, 'ribbon'], [/\bwings?\b/, 'wings'], [/\b(sword|blade)\b/, 'back-sword'],
    [/\bshoulder pads?\b|\barmor\b/, 'shoulder-pads'], [/\bwrist ?band\b|\bbracelet\b/, 'wristband'],
    [/\bbelt\b/, 'belt'], [/\btail\b/, 'tail'],
  ];
  for (const [re, id] of aliases) if (re.test(text)) return id;
  for (const a of ACCESSORY_DEFS) if (text.includes(a.id.replace('-', ' ')) || text.includes(a.name.toLowerCase())) return a.id;
  return null;
}

function matchAnimationMotion(text: string): AnimationDef['motion'] | null {
  const map: [RegExp, AnimationDef['motion']][] = [
    [/\b(danc(e|ing))\b/, 'dance'], [/\bwav(e|ing)\b/, 'wave'], [/\b(idle|breath(e|ing))\b/, 'idle'],
    [/\bwalk(ing)?\b/, 'walk'], [/\brun(ning)?\b/, 'run'], [/\bjump(ing)?\b/, 'jump'],
    [/\b(celebrat(e|ing|ion))\b/, 'celebrate'], [/\btalk(ing)?\b|\bspeak(ing)?\b/, 'talk'],
    [/\bsway(ing)?\b/, 'sway'], [/\bsit(ting)?\b/, 'sit'], [/\blaugh(ing)?\b/, 'laugh'],
    [/\bcry(ing)?\b/, 'cry'], [/\bpoint(ing)?\b/, 'point'], [/\b(react|surprise)\b/, 'react'],
  ];
  for (const [re, m] of map) if (re.test(text)) return m;
  return null;
}

export function interpretVtuberCommand(input: string): AssistantResult {
  const raw = String(input || '').trim();
  const text = raw.toLowerCase();
  const intents: AssistantIntent[] = [];
  const notes: string[] = [];
  if (!text) return { reply: 'Type a command, for example: "Make my avatar wave".', intents: [], understood: false };

  const wantsCreate = /\b(create|make|generate|build|add|design)\b/.test(text);
  const wantsRemove = /\b(remove|take off|unequip|delete)\b/.test(text);

  // 1) Image / texture generation requests are outside the local engine.
  if (/\b(texture|image|picture|photo|illustration|sprite sheet)\b/.test(text) && /\b(generate|create|make|design)\b/.test(text) && !/\b(pose|expression|animation|outfit|look|accessory)\b/.test(text)) {
    return {
      reply: 'No image generator is connected to VTuber Studio. I can change colors, materials, outfits, expressions, poses, accessories and animations that already exist in the studio. Texture and concept-art generation needs an image model in Image Studio.',
      intents: [], understood: false,
    };
  }

  // 2) Outfit concepts.
  if (/\b(outfit|look|clothes|wardrobe)\b/.test(text)) {
    if (wantsCreate || /\b(concept|new)\b/.test(text)) {
      intents.push({ kind: 'create-outfit', label: 'Generate outfit concept (local palette mix)' });
      notes.push('Created an outfit concept from the local outfit and color presets. It is applied to the 2D rig now and saved as a new look. This is palette styling, not an AI image.');
    } else {
      const patch: Partial<Look> = {};
      const labels: string[] = [];
      for (const [re, outfit] of OUTFIT_WORDS) if (re.test(text) && !/\bhair\b/.test(text)) { patch.outfit = outfit; labels.push(`${outfit} outfit`); break; }
      const hairColorMatch = /\bhair\b/.test(text) ? COLOR_WORDS.find(([re]) => re.test(text)) : null;
      if (hairColorMatch) { patch.hairColor = hairColorMatch[1]; patch.hairShade = shade(hairColorMatch[1], -0.45); labels.push('hair color'); }
      const outfitColorMatch = !/\bhair\b/.test(text) ? COLOR_WORDS.find(([re]) => re.test(text)) : null;
      if (outfitColorMatch) { patch.outfitColor = outfitColorMatch[1]; patch.outfitShade = shade(outfitColorMatch[1], -0.35); patch.accent = outfitColorMatch[1] === '#ff2333' ? '#ffffff' : '#ff2333'; labels.push('outfit color'); }
      const styleMatch = text.match(/\b(long|twin tails?|bob|ponytail|short|bun)\b/);
      if (styleMatch && /\bhair\b/.test(text)) {
        const hs = styleMatch[1].startsWith('twin') ? 'twin' : styleMatch[1] === 'short' ? 'short' : styleMatch[1] as Look['hairStyle'];
        patch.hairStyle = hs; labels.push(`${hs} hair`);
      }
      if (Object.keys(patch).length) {
        intents.push({ kind: 'look', patch, label: `Change ${labels.join(', ')}` });
        notes.push(`Updated the look: ${labels.join(', ')}.`);
      } else {
        notes.push('Tell me the outfit type (hoodie, jacket, idol, dress, suit, sweater) or a color, for example "blue hoodie".');
      }
    }
  }

  // 3) Create expression / pose / animation requests.
  if (wantsCreate && /\bexpression\b/.test(text)) {
    const baseId = matchExpression(text) || 'neutral';
    const base = EXPRESSION_DEFS.find((e) => e.id === baseId)!;
    const name = `Custom ${base.name}`;
    intents.push({ kind: 'create-expression', name, baseId, label: `Create expression "${name}"` });
    if (!intents.some((i) => i.kind === 'expression')) intents.push({ kind: 'expression', id: baseId, label: `Preview ${base.name}` });
    notes.push(`Created "${name}" from the ${base.name} preset and made it active. Tune it in Expression Studio.`);
  }
  if (wantsCreate && /\b(pose|stance)\b/.test(text)) {
    intents.push({ kind: 'create-pose', name: 'Custom pose', label: 'Create custom pose from the current rig pose' });
    notes.push('Saved the current rig pose as a new custom pose. Edit its limbs in Pose Studio.');
  }
  if (wantsCreate && /\banimation\b/.test(text)) {
    const motion = matchAnimationMotion(text) || 'idle';
    const loop = !/\b(jump|once|one shot|react|laugh|cry)\b/.test(text);
    const label = { dance: 'Custom dance', idle: 'Custom idle', wave: 'Custom wave', walk: 'Custom walk', run: 'Custom run', jump: 'Custom jump', celebrate: 'Custom celebration', talk: 'Custom talk', sway: 'Custom sway', sit: 'Custom sit loop', laugh: 'Custom laugh', cry: 'Custom cry', point: 'Custom point', react: 'Custom react', breathe: 'Custom breathe' }[motion];
    intents.push({ kind: 'create-animation', name: label, motion, loop, duration: loop ? 2.4 : 1.5, label: `Create animation "${label}"` });
    notes.push(`Created the "${label}" animation from the procedural ${motion} motion engine and selected it. It is saved in Animation Studio.`);
  }

  // 4) Stop animation.
  if (/\b(stop|end|cancel)\b.*\banimation\b/.test(text)) {
    intents.push({ kind: 'stop-animation', label: 'Stop animation and return to idle' });
    notes.push('Returned to the idle animation.');
  }

  // 5) Accessories.
  const accId = matchAccessory(text);
  if (accId && /\b(equip|put on|wear|add|remove|take off|unequip|toggle)\b/.test(text)) {
    const def = ACCESSORY_DEFS.find((a) => a.id === accId)!;
    const action: 'equip' | 'unequip' | 'toggle' = /\b(toggle)\b/.test(text) ? 'toggle' : wantsRemove ? 'unequip' : /\b(equip|put on|wear|add)\b/.test(text) ? 'equip' : 'toggle';
    intents.push({ kind: 'accessory', id: accId, action, label: `${action[0].toUpperCase() + action.slice(1)} ${def.name}` });
    notes.push(`${action === 'unequip' ? 'Removed' : action === 'equip' ? 'Equipped' : 'Toggled'} ${def.name}.`);
    if (text.includes('black') && /color|colour/.test(text)) {
      intents.push({ kind: 'look', patch: { accent: '#17171e' }, label: 'Set accent tone' });
    }
  }

  // 6) Hair / physics.
  if (/\b(hair|physics|spring|bounc(e|y)|flow|wind)\b/.test(text) && !accId) {
    const patch: Partial<HairPhysics> = {};
    const labels: string[] = [];
    if (/\b(more natural|livelier|more movement|flow|bounc(e|ier)|loose|softer)\b/.test(text)) {
      patch.enabled = true; patch.hair = true; patch.elasticity = 1.2; patch.stiffness = 0.48; patch.damping = 0.46; patch.wind = 0.4;
      labels.push('softer hair with more secondary motion');
    }
    if (/\b(less|calmer|stiffer|reduce)\b/.test(text)) {
      patch.stiffness = 0.82; patch.damping = 0.7; patch.elasticity = 0.7; patch.wind = 0.12; labels.push('stiffer hair with less motion');
    }
    if (/\b(disable|turn off|stop|no)\b.*\bphysics\b/.test(text)) { patch.enabled = false; labels.push('physics off'); }
    if (/\b(enable|turn on)\b.*\bphysics\b/.test(text)) { patch.enabled = true; labels.push('physics on'); }
    if (/\b(wind(ier|y)?|breeze)\b/.test(text) && !/\bless\b/.test(text)) { patch.wind = 0.7; patch.enabled = true; labels.push('stronger wind'); }
    if (Object.keys(patch).length) {
      intents.push({ kind: 'physics', patch, label: `Physics: ${labels.join(', ')}` });
      notes.push(`Changed physics: ${labels.join(', ')}.`);
    } else {
      notes.push('Try "make the hair move more naturally", "calmer hair" or "turn physics off".');
    }
  }

  // 7) Background and scene.
  if (/\b(green screen|chroma|background)\b/.test(text)) {
    const bg: BackgroundMode | null = /\bgreen\b/.test(text) ? 'green' : /\btransparent\b/.test(text) ? 'transparent' : /\bneon\b|\bstudio\b/.test(text) ? 'neon' : /\bsunset\b|\bwarm\b/.test(text) ? 'sunset' : /\bdark\b|\bblack\b/.test(text) ? 'dark' : null;
    if (bg) {
      intents.push({ kind: 'background', value: bg, label: `Background: ${bg}` });
      notes.push(`Set the background to ${bg === 'green' ? 'green screen' : bg}.`);
    }
  }
  if (/\b(studio|scene|lighting|light)\b/.test(text) && /\b(set|setup|make|create|change|darker|brighter|neon|warm|cool)\b/.test(text)) {
    const patch: Partial<Scene3DConfig> = {};
    const labels: string[] = [];
    if (/\bneon\b/.test(text) || /\bstudio\b/.test(text)) { patch.background = 'neon'; patch.rimLight = 1.8; patch.rimColor = '#ff2333'; labels.push('neon background', 'strong rim light'); }
    if (/\b(brighter|bright)\b/.test(text)) { patch.ambient = 0.95; patch.keyLight = 1.9; labels.push('brighter lights'); }
    if (/\b(darker|dim|moody)\b/.test(text)) { patch.ambient = 0.35; patch.keyLight = 1.0; labels.push('dim lights'); }
    if (/\b(warm|sunset)\b/.test(text)) { patch.background = 'sunset'; patch.keyColor = '#ffd2a6'; labels.push('warm key light', 'sunset background'); }
    if (/\b(cool|blue)\b/.test(text)) { patch.keyColor = '#bcd6ff'; labels.push('cool key light'); }
    if (/\bshadow/.test(text) && /\b(off|disable|no)\b/.test(text)) { patch.shadows = false; labels.push('shadows off'); }
    if (Object.keys(patch).length) {
      intents.push({ kind: 'scene', patch, label: `Scene: ${labels.join(', ')}` });
      notes.push(`Updated the scene: ${labels.join(', ')}.`);
    }
  }

  // 8) Tracking tuning.
  const suggestsCalibration = /\b(calibrat(e|ion)|neutral face|recenter)\b/.test(text) && /\b(suggest|help|how|tips?)\b/.test(text);
  if (suggestsCalibration) {
    notes.push('Calibration tips: face the camera in even light, hold a relaxed neutral face, then press "Set neutral" in Tracking Settings. Keep your whole head inside the frame and sit about 60–80 cm from the webcam. If your avatar looks down, adjust pitch sensitivity in Advanced Settings.');
  } else if (/\b(sensitivit|smoothing|smooth|mirror)\b/.test(text) && /\b(hand|face|body|tracking|more|less|increase|decrease|reduce|turn|toggle|off|on)\b/.test(text)) {
    const patch: Partial<TrackingSettings> = {};
    const labels: string[] = [];
    const more = /\b(more|increase|higher|raise|faster)\b/.test(text);
    const less = /\b(less|decrease|lower|reduce)\b/.test(text);
    if (/\bhands?\b/.test(text) || /\bgesture/.test(text)) {
      if (more) { patch.handSensitivity = 1.25; labels.push('hand sensitivity up'); }
      if (less) { patch.handSensitivity = 0.8; labels.push('hand sensitivity down'); }
    } else if (/\bbody\b/.test(text) || /\bpose/.test(text)) {
      if (more) { patch.bodySensitivity = 1.25; labels.push('body sensitivity up'); }
      if (less) { patch.bodySensitivity = 0.8; labels.push('body sensitivity down'); }
    } else if (/\bface\b/.test(text)) {
      if (more) { patch.faceSensitivity = 1.25; labels.push('face sensitivity up'); }
      if (less) { patch.faceSensitivity = 0.8; labels.push('face sensitivity down'); }
    }
    if (/\b(smoothing|smooth)\b/.test(text)) {
      if (more || less) { patch.smoothing = more ? 0.6 : 0.15; labels.push(more ? 'more smoothing' : 'less smoothing'); }
    }
    if (/\bmirror\b/.test(text) && /\b(off|disable|stop)\b/.test(text)) { patch.mirror = false; labels.push('camera mirror off'); }
    if (/\bmirror\b/.test(text) && /\b(on|enable|enable)\b/.test(text)) { patch.mirror = true; labels.push('camera mirror on'); }
    if (Object.keys(patch).length) {
      intents.push({ kind: 'tracking', patch, label: `Tracking: ${labels.join(', ')}` });
      notes.push(`Updated tracking: ${labels.join(', ')}.`);
    }
  } else if (/\b(tracking|calibration|model)\b/.test(text) && /\b(optimi[sz]e|suggest|tips?|help)\b/.test(text)) {
    notes.push('Performance tips: use the Webcam Face Only profile when hands and body are not needed; keep device tracking to 24 fps; switch the tracker delegate to CPU if the GPU is busy; lower model textures in your 3D tool before import.');
  }

  // 9) Animation by name ("wave", "dance", "jump"...).
  if (!wantsCreate && !/\b(remove|take off|unequip)\b/.test(text)) {
    const motion = matchAnimationMotion(text);
    if (motion && !intents.some((i) => i.kind === 'animation' || i.kind === 'stop-animation' || i.kind === 'pose')) {
      const def = ANIMATION_DEFS.find((a) => a.motion === motion && (motion !== 'idle' || a.id === 'anim-idle')) || ANIMATION_DEFS.find((a) => a.motion === motion);
      if (def) {
        intents.push({ kind: 'animation', id: def.id, label: `Play ${def.name}` });
        notes.push(`Playing "${def.name}".`);
      }
    }
  }

  // 10) Expression ("give my avatar a confused expression", "look happy").
  if (!intents.some((i) => i.kind === 'create-expression')) {
    const wantsExpression = /\bexpression\b/.test(text) || /\blook\b/.test(text) || /\bfeel(ing)?\b/.test(text) || /\bgive my avatar\b/.test(text);
    const ex = matchExpression(text);
    if (ex && wantsExpression) {
      const def = EXPRESSION_DEFS.find((e) => e.id === ex)!;
      intents.push({ kind: 'expression', id: ex, label: `Expression: ${def.name}` });
      notes.push(`Set the expression to ${def.name}.`);
    }
  }

  // 11) Pose by name.
  if (!wantsCreate && !intents.some((i) => i.kind === 'pose' || i.kind === 'animation') && /\b(pose|sit|sitting|stand|standing|arms?|hands?|wave|peace|salute|shrug|kiss|controller|heart)\b/.test(text)) {
    const pid = matchPose(text);
    if (pid) {
      const def = POSE_DEFS.find((p) => p.id === pid)!;
      intents.push({ kind: 'pose', id: pid, label: `Pose: ${def.name}` });
      notes.push(`Changed the pose to "${def.name}".`);
    }
  }

  // 12) "Make my avatar wave" is both a pose/gesture and an animation. Prefer animation wave if nothing else matched.
  if (!intents.length && /\bwave\b/.test(text)) {
    const def = ANIMATION_BY_ID['anim-wave'];
    intents.push({ kind: 'animation', id: def.id, label: 'Play Wave' });
    notes.push('Playing "Wave".');
  }

  if (!intents.length) {
    if (notes.length) return { reply: notes.join(' '), intents, understood: false };
    return {
      reply: 'I can control the avatar with local commands. Try: "wave", "give my avatar a confused expression", "put my avatar in a sitting pose", "equip the black headphones", "make the hair move more naturally", "create a new idle animation", "create a dancing animation", "create an angry expression", "generate a new outfit concept", "create a new avatar pose", "green screen background", or "hand sensitivity up".',
      intents: [], understood: false,
    };
  }
  return { reply: `${notes.join(' ')} You can revert this with Undo in the Assistant panel.`.trim(), intents, understood: true };
}

function shade(hex: string, amount: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full.slice(0, 6), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const mix = (v: number) => Math.round(v + (amount >= 0 ? (255 - v) * amount : v * amount));
  return `#${[mix(r), mix(g), mix(b)].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
}
