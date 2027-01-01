// MODUS — Photo Studio plugin packs.
// A plugin pack is a small JSON file with one or more adjustment presets.
// Plugins are stored in this browser only. They are MODUS plugins, not Adobe
// Photoshop native plug-ins (.8bf / .8bi / UXP), which cannot run in a browser.

import { normalizeFilters, type ImageFilters } from './photoFilters';

export const PHOTO_PLUGINS_KEY = 'modus.photo.plugins.v1';

export type PhotoPluginPreset = {
  id: string;
  name: string;
  hint: string;
  filters: ImageFilters;
};

export type PhotoPlugin = {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  presets: PhotoPluginPreset[];
};

const slug = (s: string) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

function cleanText(v: any, fallback: string, max = 120): string {
  const s = typeof v === 'string' ? v.trim() : '';
  return (s || fallback).slice(0, max);
}

export function normalizePhotoPlugin(input: any): PhotoPlugin {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('The plugin file must be a JSON object.');
  const name = cleanText(input.name, '');
  if (!name) throw new Error('The plugin file needs a "name".');
  const rawPresets = Array.isArray(input.presets) ? input.presets : null;
  if (!rawPresets || !rawPresets.length) throw new Error('The plugin file needs a non-empty "presets" list.');
  if (rawPresets.length > 40) throw new Error('A plugin pack can hold up to 40 presets.');
  const presets: PhotoPluginPreset[] = [];
  rawPresets.forEach((raw: any, i: number) => {
    if (!raw || typeof raw !== 'object') throw new Error(`Preset ${i + 1} is not an object.`);
    const pname = cleanText(raw.name, `Preset ${i + 1}`, 60);
    if (!raw.filters || typeof raw.filters !== 'object' || Array.isArray(raw.filters)) throw new Error(`Preset "${pname}" needs a "filters" object.`);
    const id = slug(raw.id || pname) || `preset-${i + 1}`;
    presets.push({
      id: presets.some((p) => p.id === id) ? `${id}-${i + 1}` : id,
      name: pname,
      hint: cleanText(raw.hint || raw.description, 'Plugin look', 160),
      filters: normalizeFilters(raw.filters),
    });
  });
  const baseId = slug(input.id || name) || 'plugin';
  return {
    id: baseId,
    name: name.slice(0, 80),
    version: cleanText(input.version, '1.0', 20),
    author: cleanText(input.author, 'Unknown author', 80),
    description: cleanText(input.description, '', 240),
    presets,
  };
}

export function parsePhotoPlugin(text: string, filename = ''): PhotoPlugin {
  let parsed: any;
  try {
    parsed = JSON.parse(String(text || '').replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('The plugin file is not valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('The plugin file must be a JSON object.');
  if (!parsed.name && filename) parsed = { ...parsed, name: filename.replace(/\.[^.]+$/, '') };
  return normalizePhotoPlugin(parsed);
}

export function loadPhotoPlugins(): PhotoPlugin[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PHOTO_PLUGINS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: PhotoPlugin[] = [];
    for (const item of parsed) {
      try { out.push(normalizePhotoPlugin(item)); } catch { /* skip broken saved plugin */ }
    }
    return out;
  } catch {
    return [];
  }
}

export function savePhotoPlugins(plugins: PhotoPlugin[]): void {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(PHOTO_PLUGINS_KEY, JSON.stringify(plugins)); } catch { /* storage may be full or blocked */ }
}

export const EXAMPLE_PLUGIN = {
  name: 'Film Looks Pack',
  version: '1.0',
  author: 'Your name',
  description: 'Example MODUS Photo Studio plugin pack with two presets.',
  presets: [
    {
      id: 'teal-orange',
      name: 'Teal & Orange',
      hint: 'Warm skin tones with cool shadows',
      filters: { contrast: 1.12, saturation: 1.04, vibrance: 0.2, temperature: 0.12, tint: -0.05, shadows: 0.18, highlights: -0.12, vignette: 0.22, sharpen: 0.2 },
    },
    {
      id: 'soft-film',
      name: 'Soft Film',
      hint: 'Lifted blacks, low contrast and fine grain',
      filters: { exposure: 0.08, contrast: 0.9, saturation: 0.92, shadows: 0.26, highlights: -0.1, grain: 0.18, vignette: 0.16, curve: [{ x: 0, y: 0.08 }, { x: 0.5, y: 0.52 }, { x: 1, y: 0.94 }] },
    },
  ],
};
