// Dedicated Sample Pool for Music Studio.
// Pool membership and category live in the asset TAGS, so the pool is stored in the
// MODUS library database and survives reloads, backups and restores.
//   tag 'sample-pool'        -> the asset is in the pool
//   tag 'pool:<Category>'    -> the pool category (Kick, Snare, Loop ...)

import { api } from './api';
import type { Asset } from './types';

export const POOL_TAG = 'sample-pool';
export const POOL_CATEGORY_PREFIX = 'pool:';

export const POOL_CATEGORIES = [
  'Kick', 'Snare', 'Clap', 'Hi-Hat', 'Open Hat', 'Percussion', '808',
  'Bass', 'Melody', 'Vocal', 'FX', 'Loop', 'Other',
] as const;

export type PoolCategory = (typeof POOL_CATEGORIES)[number];

export const AUDIO_EXTENSIONS = ['wav', 'mp3', 'ogg', 'flac', 'm4a', 'aac', 'opus', 'aiff', 'aif', 'wma'];

export function normalizePoolCategory(value: any): PoolCategory {
  const s = String(value || '').trim().toLowerCase();
  return (POOL_CATEGORIES as readonly string[]).find((c) => c.toLowerCase() === s) as PoolCategory || 'Other';
}

export function isPoolAsset(asset: { tags?: string[] } | null | undefined): boolean {
  return Boolean(asset && Array.isArray(asset.tags) && asset.tags.includes(POOL_TAG));
}

export function poolCategoryOf(asset: { tags?: string[] } | null | undefined): PoolCategory {
  const tag = (asset?.tags || []).find((t) => typeof t === 'string' && t.startsWith(POOL_CATEGORY_PREFIX));
  return normalizePoolCategory(tag ? tag.slice(POOL_CATEGORY_PREFIX.length) : 'Other');
}

export function poolTags(category: PoolCategory | string): string[] {
  const cat = normalizePoolCategory(category);
  return [POOL_TAG, `${POOL_CATEGORY_PREFIX}${cat}`, 'sample'];
}

/** Replace any existing pool category tags and make sure the asset is in the pool. */
export function withPoolCategory(tags: string[] | undefined, category: PoolCategory | string): string[] {
  const clean = (tags || []).filter((t) => typeof t === 'string' && t !== POOL_TAG && !t.startsWith(POOL_CATEGORY_PREFIX) && t !== 'sample');
  return Array.from(new Set([...clean, ...poolTags(category)]));
}

/** Remove all pool tags (the library asset itself stays in the library). */
export function withoutPoolTags(tags: string[] | undefined): string[] {
  return (tags || []).filter((t) => typeof t === 'string' && t !== POOL_TAG && !t.startsWith(POOL_CATEGORY_PREFIX) && t !== 'sample');
}

export function looksLikeAudioFile(file: File): boolean {
  const type = String(file.type || '').toLowerCase();
  if (type.startsWith('audio/')) return true;
  const ext = String(file.name || '').split('.').pop()?.toLowerCase() || '';
  return AUDIO_EXTENSIONS.includes(ext);
}

/** Load every audio asset in the library that is tagged as part of the Sample Pool. */
export async function fetchPoolAssets(): Promise<Asset[]> {
  const data = await api<{ assets: Asset[] }>('/api/assets?kind=audio&limit=200');
  return (data.assets || []).filter(isPoolAsset);
}

export async function addAssetToPool(asset: Asset, category: PoolCategory | string): Promise<Asset> {
  const data = await api<{ asset: Asset }>(`/api/assets/${asset.id}`, {
    method: 'PATCH',
    body: { tags: withPoolCategory(asset.tags, category) },
  });
  return data.asset;
}

export async function removeAssetFromPool(asset: Asset): Promise<Asset> {
  const data = await api<{ asset: Asset }>(`/api/assets/${asset.id}`, {
    method: 'PATCH',
    body: { tags: withoutPoolTags(asset.tags) },
  });
  return data.asset;
}

export async function setAssetPoolCategory(asset: Asset, category: PoolCategory | string): Promise<Asset> {
  const data = await api<{ asset: Asset }>(`/api/assets/${asset.id}`, {
    method: 'PATCH',
    body: { tags: withPoolCategory(asset.tags, category) },
  });
  return data.asset;
}

export async function renamePoolAsset(asset: Asset, name: string): Promise<Asset> {
  const clean = String(name || '').trim().slice(0, 200);
  if (!clean) throw new Error('A sample name is required.');
  const data = await api<{ asset: Asset }>(`/api/assets/${asset.id}`, {
    method: 'PATCH',
    body: { name: clean },
  });
  return data.asset;
}

export type KitSlotId = 'kick' | 'snare' | 'clap' | 'hat' | 'openhat' | 'sampler';
export type KitSlotConfig = {
  assetId: string | null;
  tune: number;
  gain: number;
  startPct: number;
  lengthSec: number | null;
};
export type KitConfig = Record<KitSlotId, KitSlotConfig>;

export const KIT_CONFIG_KEY = 'modus.music.kit.v1';

function defaultKitSlot(): KitSlotConfig {
  return { assetId: null, tune: 0, gain: 1, startPct: 0, lengthSec: null };
}

export function defaultKitConfig(): KitConfig {
  return { kick: defaultKitSlot(), snare: defaultKitSlot(), clap: defaultKitSlot(), hat: defaultKitSlot(), openhat: defaultKitSlot(), sampler: defaultKitSlot() };
}

export function normalizeKitConfig(raw: any): KitConfig {
  const out = defaultKitConfig();
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(out) as KitSlotId[]) {
    const src = raw[key];
    if (!src || typeof src !== 'object') continue;
    const cfg = out[key];
    cfg.assetId = typeof src.assetId === 'string' && src.assetId ? src.assetId : null;
    const tune = Number(src.tune);
    cfg.tune = Number.isFinite(tune) ? Math.max(-12, Math.min(12, Math.round(tune))) : 0;
    const gain = Number(src.gain);
    cfg.gain = Number.isFinite(gain) ? Math.max(0, Math.min(1.5, gain)) : 1;
    const start = Number(src.startPct);
    cfg.startPct = Number.isFinite(start) ? Math.max(0, Math.min(0.9, start)) : 0;
    cfg.lengthSec = src.lengthSec === null || src.lengthSec === undefined || !Number.isFinite(Number(src.lengthSec)) || Number(src.lengthSec) <= 0
      ? null : Math.max(0.05, Math.min(4, Number(src.lengthSec)));
  }
  return out;
}

export function readKitConfig(): KitConfig {
  try {
    const raw = localStorage.getItem(KIT_CONFIG_KEY);
    if (raw) return normalizeKitConfig(JSON.parse(raw));
  } catch { /* storage blocked or bad JSON */ }
  return defaultKitConfig();
}

export function writeKitConfig(cfg: KitConfig): void {
  try { localStorage.setItem(KIT_CONFIG_KEY, JSON.stringify(cfg)); } catch { /* storage blocked */ }
}

/** The drum slots that can use a pool sample in the Beat Factory kit. */
export const KIT_SLOT_META: { slot: 'kick' | 'snare' | 'clap' | 'hat' | 'openhat' | 'sampler'; label: string; hint: string; categories: PoolCategory[] }[] = [
  { slot: 'kick', label: 'Kick', hint: 'Kick drum / 808 boom', categories: ['Kick', '808'] },
  { slot: 'snare', label: 'Snare', hint: 'Snare / rim / clap layer', categories: ['Snare'] },
  { slot: 'clap', label: 'Clap', hint: 'Clap / snap', categories: ['Clap', 'Percussion'] },
  { slot: 'hat', label: 'Hi-Hat', hint: 'Closed hat / tick', categories: ['Hi-Hat'] },
  { slot: 'openhat', label: 'Open Hat', hint: 'Open hat / ride / crash', categories: ['Open Hat', 'Percussion'] },
  { slot: 'sampler', label: 'Chop / Sampler', hint: 'Sampler lane slice (chops, vocals, FX)', categories: ['Vocal', 'FX', 'Loop', 'Melody', 'Other'] },
];
