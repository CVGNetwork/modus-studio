// Scene collection import for MODUS Broadcast Studio.
// Reads MODUS exports and OBS Studio / Streamlabs Desktop scene collection JSON.
// It never changes the original OBS or Streamlabs files.
import {
  newId, newSource, textSource, SOURCE_LABELS,
  type StreamScene, type StreamSource, type StreamSourceType,
} from './streaming';
import { newStreamFilter, sanitizeFilters, type StreamFilter, type StreamFilterKind } from './streamFilters';

const SUPPORTED_TYPES: StreamSourceType[] = ['display', 'camera', 'image', 'media', 'text', 'color', 'alert', 'goal', 'countdown'];
const SOURCE_TYPES = SUPPORTED_TYPES as string[];

export type ImportUnsupported = { name: string; type: string; reason: string };

export type BroadcastImportReport = {
  format: 'modus' | 'obs';
  formatLabel: string;
  scenesImported: number;
  sourcesImported: number;
  filtersImported: number;
  filtersSkipped: number;
  unsupported: ImportUnsupported[];
  warnings: string[];
  notes: string[];
};

export type BroadcastImportResult = {
  scenes: StreamScene[];
  activeSceneId: string;
  report: BroadcastImportReport;
};

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const norm = (v: number) => Math.round(v * 1000) / 1000;
const reduceText = (s: unknown, max = 60) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const basename = (p: string) => String(p || '').replace(/\\/g, '/').split('/').filter(Boolean).pop() || '';

function parseModus(data: any): BroadcastImportResult {
  const kindOk = data?.kind === 'modus-stream-collection' || data?.kind === 'modus-broadcast-collection';
  if (!kindOk || !Array.isArray(data.scenes)) {
    throw new Error('This is not a MODUS scene collection file.');
  }
  const num = (v: any, min: number, max: number, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? clamp(n, min, max) : fallback;
  };
  const scenes: StreamScene[] = data.scenes.slice(0, 40).map((s: any, si: number) => ({
    id: String(s?.id || newId('scene')).slice(0, 60),
    name: reduceText(s?.name, 60) || `Scene ${si + 1}`,
    sources: (Array.isArray(s?.sources) ? s.sources : []).slice(0, 80)
      .filter((x: any) => x && typeof x === 'object' && SOURCE_TYPES.includes(x.type))
      .map((x: any): StreamSource => ({
        ...x,
        id: String(x.id || newId('src')).slice(0, 60),
        name: reduceText(x.name, 60) || SOURCE_LABELS[x.type as StreamSourceType] || 'Source',
        type: x.type,
        visible: x.visible !== false,
        locked: Boolean(x.locked),
        x: num(x.x, -1, 1.5, 0.1), y: num(x.y, -1, 1.5, 0.1),
        w: num(x.w, 0.02, 2, 0.4), h: num(x.h, 0.02, 2, 0.3),
        opacity: num(x.opacity, 0, 1, 1),
        fit: ['contain', 'cover', 'stretch'].includes(x.fit) ? x.fit : 'contain',
        filters: sanitizeFilters(x.filters),
        widgetEndsAt: Number.isFinite(Number(x.widgetEndsAt)) && Number(x.widgetEndsAt) > 0 ? Number(x.widgetEndsAt) : undefined,
      })),
  }));
  if (!scenes.length) throw new Error('The collection has no scenes.');
  const activeSceneId = scenes.some((s) => s.id === data.activeSceneId) ? data.activeSceneId : scenes[0].id;
  const sourcesImported = scenes.reduce((n, s) => n + s.sources.length, 0);
  const filtersImported = scenes.reduce((n, s) => n + s.sources.reduce((m, src) => m + (src.filters?.length || 0), 0), 0);
  return {
    scenes,
    activeSceneId,
    report: {
      format: 'modus',
      formatLabel: 'MODUS Broadcast Studio collection',
      scenesImported: scenes.length,
      sourcesImported,
      filtersImported,
      filtersSkipped: 0,
      unsupported: [],
      warnings: [
        'Screen / window and webcam captures must be started again for this browser session.',
        'Stream keys, destinations, audio mixer settings and output settings are not part of a scene export.',
      ],
      notes: ['MODUS collection imported. Stream keys and mixer settings stay as they are in this browser.'],
    },
  };
}

function obsColorHex(value: unknown, fallback: string): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  // OBS stores color integers in ABGR order (low byte is red).
  const v = n >>> 0;
  const r = v & 0xff;
  const g = (v >>> 8) & 0xff;
  const b = (v >>> 16) & 0xff;
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

function obsFilterToModus(raw: any): StreamFilter | null {
  if (!raw || typeof raw !== 'object') return null;
  const fid = String(raw.versioned_id || raw.id || '').toLowerCase();
  const s = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const n = (v: unknown, fallback: number) => {
    const x = Number(v);
    return Number.isFinite(x) ? x : fallback;
  };
  let kind: StreamFilterKind | null = null;
  let params: Record<string, number | string> = {};
  if (fid.startsWith('gain_filter')) {
    kind = 'gain';
    params = { gainDb: clamp(n(s.db ?? s.gain_db, 0), -24, 24) };
  } else if (fid.startsWith('noise_gate_filter')) {
    kind = 'gate';
    params = {
      thresholdDb: clamp(n(s.close_threshold, -38), -70, -10),
      attackMs: clamp(n(s.attack_time, 5), 1, 100),
      releaseMs: clamp(n(s.release_time, 180), 20, 1000),
    };
  } else if (fid.startsWith('compressor_filter')) {
    kind = 'compressor';
    params = {
      thresholdDb: clamp(n(s.threshold, -18), -60, 0),
      ratio: clamp(n(s.ratio, 4), 1, 20),
      attackMs: clamp(n(s.attack_time, 10), 1, 100),
      releaseMs: clamp(n(s.release_time, 200), 20, 1000),
    };
  } else if (fid.startsWith('limiter_filter')) {
    kind = 'limiter';
    params = {
      thresholdDb: clamp(n(s.threshold, -1), -12, 0),
      releaseMs: clamp(n(s.release_time, 60), 20, 250),
    };
  } else if (fid.startsWith('highpass_filter')) {
    kind = 'highpass';
    params = { freq: clamp(n(s.frequency ?? s.freq, 80), 20, 2000) };
  } else if (fid.startsWith('lowpass_filter')) {
    kind = 'lowpass';
    params = { freq: clamp(n(s.frequency ?? s.freq, 12000), 1000, 16000) };
  } else if (fid.startsWith('chroma_key_filter')) {
    kind = 'chroma';
    params = {
      keyColor: obsColorHex(s.key_color, '#00ff00'),
      similarity: clamp(n(s.similarity, 400) / 10, 5, 90),
      smoothness: clamp(n(s.smoothness, 100) / 10, 0, 50),
      spill: clamp(n(s.spill, 200) / 10, 0, 100),
    };
  } else if (fid.startsWith('color_filter')) {
    kind = 'color';
    params = {
      brightness: clamp(n(s.brightness, 0) / 10, -100, 100),
      contrast: clamp(n(s.contrast, 0) / 10, -100, 100),
      saturation: clamp(n(s.saturation, 0) / 10, -100, 100),
      hue: clamp(n(s.hue_shift ?? s.hue, 0), -180, 180),
    };
  }
  if (!kind) return null;
  const filter = newStreamFilter(kind, newId('flt'));
  filter.params = { ...filter.params, ...params };
  filter.enabled = raw.enabled !== false;
  return filter;
}

function parseObs(data: any): BroadcastImportResult {
  const obsScenes = data.sources.filter((s: any) => s && typeof s === 'object' && (s.id === 'scene' || s.versioned_id === 'scene'));
  if (!obsScenes.length) throw new Error('This is not a MODUS export or an OBS scene collection file.');

  const order: string[] = Array.isArray(data.scene_order)
    ? data.scene_order.map((o: any) => (typeof o === 'string' ? o : String(o?.name || ''))).filter(Boolean)
    : [];
  const orderIndex = (name: string) => {
    const i = order.indexOf(name);
    return i < 0 ? 999 : i;
  };
  const sortedScenes = [...obsScenes].sort((a, b) => orderIndex(String(a.name || '')) - orderIndex(String(b.name || '')));
  const byName = new Map<string, any>();
  const byUuid = new Map<string, any>();
  for (const s of data.sources) {
    if (!s || typeof s !== 'object') continue;
    if (s.id === 'scene' || s.versioned_id === 'scene') continue;
    if (s.name) byName.set(String(s.name), s);
    if (s.uuid) byUuid.set(String(s.uuid), s);
  }

  const baseW = 1920;
  const baseH = 1080;
  const warnings: string[] = [];
  const unsupported: ImportUnsupported[] = [];
  const pluginIds = new Set<string>();
  let sourcesImported = 0;
  let filtersImported = 0;
  let filtersSkipped = 0;
  let needsAssets = false;
  let needsCapture = false;
  let skippedCrop = false;

  const warnOnce = (text: string) => {
    if (!warnings.includes(text)) warnings.push(text);
  };

  function defaultBox(type: StreamSourceType, obs: any): { w: number; h: number } {
    const s = obs?.settings && typeof obs.settings === 'object' ? obs.settings : {};
    if (type === 'text') return { w: 0.42, h: 0.13 };
    if (type === 'image') return { w: 0.4, h: 0.4 };
    if (type === 'media') return { w: 0.56, h: 0.32 };
    if (type === 'camera') return { w: 0.32, h: 0.32 };
    if (type === 'color') {
      const cw = Number(s.width);
      const ch = Number(s.height);
      if (Number.isFinite(cw) && cw > 0 && Number.isFinite(ch) && ch > 0) return { w: cw / baseW, h: ch / baseH };
      return { w: 1, h: 1 };
    }
    return { w: 1, h: 1 };
  }

  function buildSource(obs: any, item: any, sourceName: string): { src?: StreamSource; skip?: ImportUnsupported } {
    const kind = String(obs.versioned_id || obs.id || '');
    const s = obs.settings && typeof obs.settings === 'object' ? obs.settings : {};
    const name = reduceText(sourceName || obs.name, 60) || 'Source';

    const makeDisplay = () => {
      needsCapture = true;
      warnOnce('Screen, window and game captures are recreated as source slots. Start the capture and pick the window or screen again.');
      return newSource('display', { name, x: 0, y: 0, w: 1, h: 1 });
    };
    const makeCamera = () => {
      needsCapture = true;
      warnOnce('Camera captures need to be started again. Choose the camera device in Source properties.');
      return newSource('camera', { name });
    };

    let src: StreamSource | null = null;
    if (/^(text_gdiplus|text_ft2_source|text_source|freetype2_source)/i.test(kind)) {
      const font = s.font && typeof s.font === 'object' ? s.font : {};
      const face = String(font.face || '');
      const family = ['Space Grotesk', 'Inter', 'Bebas Neue', 'JetBrains Mono'].includes(face) ? face : 'Inter';
      const rawSize = Number(font.size) || 48;
      const style = String(font.style || '');
      src = textSource({
        name,
        text: String(s.text ?? '').slice(0, 400) || 'Text',
        fontFamily: family,
        fontSize: clamp(rawSize, 16, 220),
        fontWeight: /bold/i.test(style) ? 700 : 400,
        color: obsColorHex(s.color, '#ffffff'),
        backgroundColor: obsColorHex(s.bk_color, '#000000'),
        backgroundOpacity: clamp((Number(s.bk_opacity ?? 0) || 0) / 100, 0, 1),
        align: s.align === 'left' || s.align === 'right' ? s.align : 'center',
        outline: Boolean(s.outline),
        outlineColor: obsColorHex(s.outline_color, '#000000'),
        outlineWidth: clamp(Number(s.outline_size) || 4, 1, 20),
      });
    } else if (/^image_source$/i.test(kind)) {
      needsAssets = true;
      const file = basename(String(s.file || ''));
      warnOnce('Image files from OBS are not copied. Select each imported image from the MODUS Asset Library on the source.');
      src = newSource('image', { name, assetName: file || undefined });
    } else if (/^ffmpeg_source$/i.test(kind)) {
      if (s.is_local_file === false || (!s.local_file && (s.input || s.url))) {
        const plugin = kind || 'ffmpeg_source';
        pluginIds.add(plugin);
        return {
          skip: {
            name,
            type: plugin,
            reason: 'Network video (URL or RTMP) sources are not supported as a scene source in this build. Use a Media file or an external player and capture it.',
          },
        };
      }
      needsAssets = true;
      const file = basename(String(s.local_file || ''));
      warnOnce('Video files from OBS are not copied. Select each imported video from the MODUS Asset Library on the source.');
      src = newSource('media', { name, assetName: file || undefined, loop: s.looping !== false });
    } else if (/^color_source/i.test(kind)) {
      const width = Number(s.width), height = Number(s.height);
      src = newSource('color', {
        name,
        backgroundColor: obsColorHex(s.color, '#101014'),
        ...(Number.isFinite(width) && width > 0 ? { w: width / baseW } : {}),
        ...(Number.isFinite(height) && height > 0 ? { h: height / baseH } : {}),
      });
    } else if (/^(monitor_capture|window_capture|game_capture|display_capture|xcomposite_input|pipewire-screen|screen_capture)/i.test(kind)) {
      src = makeDisplay();
    } else if (/^(dshow_input|v4l2_input|v4l2_source|macos-avcapture|av_capture_input|camera)/i.test(kind)) {
      src = makeCamera();
    } else if (/^browser_source$/i.test(kind)) {
      pluginIds.add(kind);
      return {
        skip: {
          name,
          type: kind,
          reason: 'Browser sources need an embedded browser (OBS uses CEF). This build cannot draw web pages, Streamlabs widgets or custom HTML into the canvas.',
        },
      };
    } else if (/^scene$/i.test(kind)) {
      return { skip: { name, type: kind, reason: 'Nested OBS scenes are not imported. Copy the sources into this scene after import.' } };
    } else {
      pluginIds.add(kind || 'unknown');
      return {
        skip: {
          name,
          type: kind || 'unknown',
          reason: `OBS source type "${kind || 'unknown'}" is not supported by this build. It may come from a third-party OBS plugin or a source type MODUS does not host.`,
        },
      };
    }

    if (!src) return {};

    // Transform from the OBS scene item.
    const pos = item?.pos && typeof item.pos === 'object' ? item.pos : {};
    const scale = item?.scale && typeof item.scale === 'object' ? item.scale : {};
    const bounds = item?.bounds && typeof item.bounds === 'object' ? item.bounds : {};
    const posX = Number(pos.x), posY = Number(pos.y);
    const scX = Number(scale.x), scY = Number(scale.y);
    const boundsType = Number(item?.bounds_type) || 0;
    const bx = Number(bounds.x), by = Number(bounds.y);
    const fallback = defaultBox(src.type, obs);
    let w = boundsType > 0 && bx > 0 && by > 0 ? bx / baseW : fallback.w * (Number.isFinite(scX) && scX > 0 ? scX : 1);
    let h = boundsType > 0 && bx > 0 && by > 0 ? by / baseH : fallback.h * (Number.isFinite(scY) && scY > 0 ? scY : 1);
    const xPx = Number.isFinite(posX) ? posX : 0;
    const yPx = Number.isFinite(posY) ? posY : 0;
    src.x = norm(clamp(xPx / baseW, -1, 1.5));
    src.y = norm(clamp(yPx / baseH, -1, 1.5));
    src.w = norm(clamp(w, 0.02, 2));
    src.h = norm(clamp(h, 0.02, 2));
    src.visible = item?.visible !== false;
    src.locked = item?.locked === true;

    const cropLeft = Number(item?.crop_left) || 0;
    const cropRight = Number(item?.crop_right) || 0;
    const cropTop = Number(item?.crop_top) || 0;
    const cropBottom = Number(item?.crop_bottom) || 0;
    if (cropLeft || cropRight || cropTop || cropBottom) {
      skippedCrop = true;
      warnOnce('OBS source crops were not applied. Use the Crop / Pad filter on the imported source to set the crop.');
    }

    // Filters from the OBS source and scene item.
    const rawFilters = [
      ...(Array.isArray(obs.filters) ? obs.filters : []),
      ...(Array.isArray(item?.filters) ? item.filters : []),
    ];
    const filters: StreamFilter[] = [];
    for (const f of rawFilters) {
      const mapped = obsFilterToModus(f);
      if (mapped) filters.push(mapped);
      else {
        filtersSkipped += 1;
        const fid = String(f?.versioned_id || f?.id || 'filter');
        pluginIds.add(fid);
      }
    }
    if (filters.length) {
      filtersImported += filters.length;
      src.filters = filters;
      warnOnce('Supported OBS audio and chroma filters were converted. Check their values in the Filters dock.');
    }
    return { src };
  }

  const scenes: StreamScene[] = [];
  for (const obsScene of sortedScenes) {
    const sceneName = reduceText(obsScene.name, 60) || `Scene ${scenes.length + 1}`;
    const items: any[] = Array.isArray(obsScene.settings?.items) ? obsScene.settings.items : [];
    const sources: StreamSource[] = [];
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const obs = (item.source_uuid && byUuid.get(String(item.source_uuid))) || byName.get(String(item.name || ''));
      if (!obs) {
        unsupported.push({
          name: reduceText(item.name, 60) || 'Scene item',
          type: 'missing',
          reason: `The scene "${sceneName}" refers to a source that is not in the file. It was skipped.`,
        });
        continue;
      }
      const built = buildSource(obs, item, String(item.name || obs.name || 'Source'));
      if (built.skip) {
        unsupported.push(built.skip);
        continue;
      }
      if (built.src) {
        sources.push(built.src);
        sourcesImported += 1;
      }
    }
    scenes.push({ id: newId('scene'), name: sceneName, sources });
  }

  if (!scenes.length) throw new Error('No scenes were found in this OBS scene collection.');
  const wantedActive = String(data.current_program_scene || data.current_scene || '');
  const activeIdx = scenes.findIndex((s) => s.name === wantedActive);
  const activeSceneId = scenes[activeIdx >= 0 ? activeIdx : 0].id;

  // De-duplicate unsupported entries by name + type while keeping the list short.
  const seenUnsupported = new Set<string>();
  const uniqueUnsupported = unsupported.filter((u) => {
    const key = `${u.type}|${u.name}|${u.reason}`;
    if (seenUnsupported.has(key)) return false;
    seenUnsupported.add(key);
    return true;
  });

  if (needsAssets) warnOnce('Imported image and video sources need a file from the MODUS Asset Library before they show on the canvas.');
  if (!needsCapture) warnOnce('Screen / window and webcam captures are not started automatically. Start any capture source before going live.');
  warnOnce('OBS positions are converted to the MODUS 1920 × 1080 canvas. Check the layout and resize sources if your OBS canvas uses another size.');

  const notes = [
    'The original OBS or Streamlabs files were not changed.',
    'Scene layout, names, visibility, lock state, text, colors, capture slots and supported filters were imported.',
  ];
  if (pluginIds.size) {
    notes.push(`Unsupported source types or filter IDs found: ${[...pluginIds].slice(0, 12).join(', ')}${pluginIds.size > 12 ? ` and ${pluginIds.size - 12} more` : ''}.`);
  }

  return {
    scenes,
    activeSceneId,
    report: {
      format: 'obs',
      formatLabel: 'OBS Studio / Streamlabs Desktop scene collection',
      scenesImported: scenes.length,
      sourcesImported,
      filtersImported,
      filtersSkipped,
      unsupported: uniqueUnsupported,
      warnings,
      notes,
    },
  };
}

export function parseBroadcastCollectionFile(text: string): BroadcastImportResult {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('The file is not valid JSON.');
  }
  if (!data || typeof data !== 'object') throw new Error('The collection file is empty or invalid.');
  if (data.kind === 'modus-stream-collection' || data.kind === 'modus-broadcast-collection') return parseModus(data);
  return parseObs(data);
}
