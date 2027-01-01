// MODUS VTuber Studio — expression math helpers shared by the stage, page and previews.
import type { ExpressionDef, ExpressionLayer, ExpressionParams, VtuberProject } from './types';
import { EXPRESSION_DEFS, NEUTRAL_PARAMS } from './data';
import { clampNum } from './types';

export const PARAM_META: { key: keyof ExpressionParams; label: string; min: number; max: number; step: number }[] = [
  { key: 'eyeOpen', label: 'Eye openness', min: 0, max: 1.3, step: 0.01 },
  { key: 'eyeSmile', label: 'Eye smile', min: 0, max: 1, step: 0.01 },
  { key: 'browUp', label: 'Eyebrow raise', min: 0, max: 1, step: 0.01 },
  { key: 'browAngle', label: 'Eyebrow angle', min: -1, max: 1, step: 0.01 },
  { key: 'mouthOpen', label: 'Mouth open', min: 0, max: 1, step: 0.01 },
  { key: 'mouthSmile', label: 'Smile (− frown)', min: -1, max: 1, step: 0.01 },
  { key: 'mouthRound', label: 'Mouth round', min: 0, max: 1, step: 0.01 },
  { key: 'blush', label: 'Blush', min: 0, max: 1, step: 0.01 },
  { key: 'tongue', label: 'Tongue visible', min: 0, max: 1, step: 0.01 },
  { key: 'tear', label: 'Tears', min: 0, max: 1, step: 0.01 },
  { key: 'sweat', label: 'Sweat drop', min: 0, max: 1, step: 0.01 },
  { key: 'sparkle', label: 'Eye sparkle', min: 0, max: 1, step: 0.01 },
];

export const VRM_EXPRESSION_PRESETS: { key: string; label: string; group: string }[] = [
  { key: 'aa', label: 'A (open mouth)', group: 'Mouth' },
  { key: 'ih', label: 'I (wide mouth)', group: 'Mouth' },
  { key: 'ou', label: 'U (round mouth)', group: 'Mouth' },
  { key: 'ee', label: 'E (smile mouth)', group: 'Mouth' },
  { key: 'oh', label: 'O (round open)', group: 'Mouth' },
  { key: 'blink', label: 'Blink', group: 'Eyes' },
  { key: 'blinkLeft', label: 'Blink left', group: 'Eyes' },
  { key: 'blinkRight', label: 'Blink right', group: 'Eyes' },
  { key: 'happy', label: 'Happy', group: 'Emotion' },
  { key: 'angry', label: 'Angry', group: 'Emotion' },
  { key: 'sad', label: 'Sad', group: 'Emotion' },
  { key: 'relaxed', label: 'Relaxed', group: 'Emotion' },
  { key: 'surprised', label: 'Surprised', group: 'Emotion' },
  { key: 'lookUp', label: 'Look up', group: 'Gaze' },
  { key: 'lookDown', label: 'Look down', group: 'Gaze' },
  { key: 'lookLeft', label: 'Look left', group: 'Gaze' },
  { key: 'lookRight', label: 'Look right', group: 'Gaze' },
];

export function expressionLookup(custom: ExpressionDef[]): Record<string, ExpressionDef> {
  return Object.fromEntries([...EXPRESSION_DEFS, ...custom].map((e) => [e.id, e]));
}

export function mixExpressionLayers(layers: ExpressionLayer[], lookup: Record<string, ExpressionDef>): ExpressionParams {
  const out: ExpressionParams = { ...NEUTRAL_PARAMS };
  const active = layers.map((l) => ({ def: lookup[l.id], w: clampNum(l.weight, 0, 1) })).filter((l) => l.def && l.w > 0);
  const total = active.reduce((s, l) => s + l.w, 0);
  if (!active.length || total <= 0) return out;
  for (const key of Object.keys(out) as (keyof ExpressionParams)[]) {
    let sum = 0;
    for (const l of active) sum += (l.def!.params[key] ?? NEUTRAL_PARAMS[key]) * l.w;
    out[key] = sum / total;
  }
  return out;
}

/** Base expression before live tracking: blended layers + manual overrides. */
export function baseExpressionFor(project: VtuberProject, lookup: Record<string, ExpressionDef>): ExpressionParams {
  const mixed = mixExpressionLayers(project.expressionMix, lookup);
  return project.manualFace ? { ...mixed, ...project.manualFace } : mixed;
}

/** Custom VRM blendshape weights from active custom expression layers plus manual VRM sliders. */
export function customVrmWeights(project: VtuberProject, lookup: Record<string, ExpressionDef>, extra?: Record<string, number> | null): Record<string, number> {
  const out: Record<string, number> = {};
  for (const layer of project.expressionMix) {
    const def = lookup[layer.id];
    if (!def || !def.vrm || layer.weight <= 0) continue;
    for (const [name, w] of Object.entries(def.vrm)) {
      out[name] = clampNum((out[name] || 0) + w * clampNum(layer.weight, 0, 1), 0, 1);
    }
  }
  if (extra) {
    for (const [name, w] of Object.entries(extra)) {
      if (typeof w === 'number' && Number.isFinite(w)) out[name] = clampNum(w, 0, 1);
    }
  }
  return out;
}
