// MODUS Professional Image Studio — file import / export layer.
// Real decoders/encoders: ag-psd (PSD), xcfreader (XCF), UTIF (TIFF), pdf.js (PDF import),
// pdf-lib + gifenc + gifenc quantizer (exports), browser codecs (PNG/JPG/WebP/GIF/BMP/SVG).

import { readPsd, writePsd, type Layer as PsdLayer, type BlendMode as PsdBlendMode } from 'ag-psd';
import { XCFParser, XCFDataImage } from '@theprogrammingiantpanda/xcfreader/browser';
import UTIF from 'utif';
import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import { PDFDocument } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  BLEND_MODES, CANVAS_BLEND, ensureImage, findLayer, flattenToCanvas, getChildren, renderComposite, renderLayerContent, uid,
  type ProBlendMode, type ProDoc, type ProLayer,
} from './engine';

export const IMPORT_ACCEPT = '.modus,.psd,.xcf,.png,.jpg,.jpeg,.webp,.gif,.tif,.tiff,.bmp,.svg,.pdf,image/*';
export const EXPORT_FORMATS = [
  { value: 'png', label: 'PNG', mime: 'image/png', ext: 'png', alpha: true, limits: 'Lossless, full alpha and layers flattened.' },
  { value: 'jpeg', label: 'JPG / JPEG', mime: 'image/jpeg', ext: 'jpg', alpha: false, limits: 'Lossy quality setting, flattened on white.' },
  { value: 'webp', label: 'WebP', mime: 'image/webp', ext: 'webp', alpha: true, limits: 'Lossy or lossless with alpha in Chromium browsers.' },
  { value: 'gif', label: 'GIF', mime: 'image/gif', ext: 'gif', alpha: true, limits: '256-color palette, 1-bit transparency, one frame.' },
  { value: 'tiff', label: 'TIFF', mime: 'image/tiff', ext: 'tif', alpha: true, limits: 'Flattened RGBA TIFF through UTIF.' },
  { value: 'bmp', label: 'BMP', mime: 'image/bmp', ext: 'bmp', alpha: false, limits: '24-bit RGB flattened on white.' },
  { value: 'svg', label: 'SVG', mime: 'image/svg+xml', ext: 'svg', alpha: true, limits: 'SVG wrapper with an embedded raster PNG (not live vector layers).' },
  { value: 'pdf', label: 'PDF', mime: 'application/pdf', ext: 'pdf', alpha: true, limits: 'Single page sized to the document in points, flattened image.' },
  { value: 'psd', label: 'PSD', mime: 'image/vnd.adobe.photoshop', ext: 'psd', alpha: true, limits: 'Flattened raster layers in a layered PSD; masks, live text, paths and smart objects are not written.' },
] as const;

export type ExportFormat = (typeof EXPORT_FORMATS)[number]['value'];

export const MODUS_FORMAT = 'modus-image-pro';

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, '') || 'Untitled';
}

function mapPsdBlend(mode?: string): ProBlendMode {
  const m: Record<string, ProBlendMode> = {
    'normal': 'normal', 'pass through': 'normal', 'multiply': 'multiply', 'screen': 'screen', 'overlay': 'overlay',
    'soft light': 'soft-light', 'hard light': 'hard-light', 'darken': 'darken', 'lighten': 'lighten', 'difference': 'difference',
    'exclusion': 'exclusion', 'color dodge': 'color-dodge', 'color burn': 'color-burn', 'hue': 'hue', 'saturation': 'saturation',
    'color': 'color', 'luminosity': 'luminosity',
  };
  return m[String(mode || 'normal').toLowerCase()] || 'normal';
}

function toPsdBlend(mode: ProBlendMode): PsdBlendMode {
  const m: Record<string, PsdBlendMode> = {
    'normal': 'normal', 'multiply': 'multiply', 'screen': 'screen', 'overlay': 'overlay', 'soft-light': 'soft light',
    'hard-light': 'hard light', 'darken': 'darken', 'lighten': 'lighten', 'difference': 'difference', 'exclusion': 'exclusion',
    'color-dodge': 'color dodge', 'color-burn': 'color burn', 'hue': 'hue', 'saturation': 'saturation', 'color': 'color', 'luminosity': 'luminosity',
  };
  return m[mode] || 'normal';
}

function mapXcfBlend(mode: number): ProBlendMode {
  // GIMP layer mode numbering (XCF layer modes 0..30+).
  const map: Record<number, ProBlendMode> = {
    3: 'multiply', 4: 'screen', 5: 'overlay', 6: 'difference', 9: 'darken', 10: 'lighten', 11: 'hue', 12: 'saturation',
    13: 'color', 14: 'luminosity', 16: 'color-dodge', 17: 'color-burn', 18: 'hard-light', 19: 'soft-light', 15: 'color-dodge',
    30: 'luminosity', 31: 'luminosity',
  };
  return map[mode] || 'normal';
}

function imageDataFromPixels(width: number, height: number, data: ArrayLike<number>): ImageData {
  const out = new ImageData(Math.max(1, width), Math.max(1, height));
  const view = out.data;
  const n = Math.min(view.length, data.length);
  for (let i = 0; i < n; i++) view[i] = data[i];
  return out;
}

function rasterLayerFromImageData(id: string, name: string, img: ImageData, x: number, y: number, extra: Partial<ProLayer> = {}): ProLayer {
  const c = makeCanvas(img.width, img.height);
  c.getContext('2d')!.putImageData(img, 0, 0);
  return {
    id, name, type: 'raster', visible: true, locked: false, opacity: 1, blendMode: 'normal', x, y,
    width: img.width, height: img.height, rotation: 0, parentId: null, src: c.toDataURL('image/png'), ...extra,
  };
}

async function decodeImageElementBlob(file: Blob, name: string): Promise<ProDoc> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(`The browser could not decode "${name}". The file may be damaged or use an unsupported codec.`));
    });
    const isSvg = /svg/i.test(file.type) || /\.svg$/i.test(name);
    let w = img.naturalWidth || 0, h = img.naturalHeight || 0;
    if (isSvg && (!w || !h)) {
      w = 1024; h = 1024;
      // Derive a viewBox ratio when the SVG only has a viewBox.
      try {
        const text = await file.slice(0, 4000).text();
        const vb = text.match(/viewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/i);
        if (vb) { const rw = parseFloat(vb[1]), rh = parseFloat(vb[2]); if (rw > 0 && rh > 0) { w = Math.round(rw * 2); h = Math.round(rh * 2); } }
      } catch { /* keep 1024 */ }
    }
    if (!w || !h) throw new Error(`"${name}" has no readable dimensions.`);
    if (w * h > 80_000_000) throw new Error(`"${name}" is too large (${w} × ${h}). The limit is 80 megapixels.`);
    const c = makeCanvas(w, h);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);
    const layer: ProLayer = {
      id: uid('layer'), name: isSvg ? 'SVG (rasterized)' : baseName(name), type: 'raster', visible: true, locked: false, opacity: 1,
      blendMode: 'normal', x: 0, y: 0, width: w, height: h, rotation: 0, parentId: null, src: c.toDataURL('image/png'),
    };
    const ts = new Date().toISOString();
    return {
      id: uid('doc'), name: baseName(name), width: w, height: h, resolution: 72, mode: 'RGB', layers: [layer], paths: [], guides: [],
      alphaChannels: [], selectedLayerId: layer.id, activePathId: null, createdAt: ts, modifiedAt: ts,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function importPsd(buffer: ArrayBuffer, name: string): ProDoc {
  const psd = readPsd(buffer, { useImageData: true, skipThumbnail: true, skipCompositeImageData: true, skipLinkedFilesData: true });
  const W = psd.width, H = psd.height;
  const ts = new Date().toISOString();
  const doc: ProDoc = {
    id: uid('doc'), name: baseName(name), width: W, height: H, resolution: Math.round(psd.imageResources?.resolutionInfo?.horizontalResolution || 72),
    mode: psd.colorMode === 1 ? 'Grayscale' : 'RGB', layers: [], paths: [], guides: [], alphaChannels: [], selectedLayerId: null,
    activePathId: null, createdAt: ts, modifiedAt: ts,
  };
  if (Array.isArray(psd.imageResources?.alphaChannelNames)) {
    // Channel pixel data is not decoded by ag-psd's basic read options; names are not enough for content, so skip.
  }
  const add = (pl: PsdLayer, parentId: string | null) => {
    const isGroup = Array.isArray(pl.children) || !!pl.sectionDivider;
    if (isGroup) {
      const children = pl.children || [];
      if (children.length === 0 && pl.imageData) {
        const img = imageDataFromPixels(pl.imageData.width, pl.imageData.height, pl.imageData.data);
        doc.layers.push(rasterLayerFromImageData(uid('layer'), pl.name || 'Layer', img, pl.left || 0, pl.top || 0, {
          parentId, opacity: (pl.opacity ?? 1) * (pl.opacity === undefined ? 1 : 1), blendMode: mapPsdBlend(pl.blendMode), visible: !pl.hidden,
        }));
        return;
      }
      if (children.length === 0) return;
      const gid = uid('group');
      doc.layers.push({
        id: gid, name: pl.name || 'Group', type: 'group', visible: !pl.hidden, locked: false, opacity: pl.opacity ?? 1,
        blendMode: mapPsdBlend(pl.blendMode), x: 0, y: 0, width: 0, height: 0, rotation: 0, parentId, expanded: pl.opened !== false,
      });
      for (const ch of children) add(ch, gid);
      return;
    }
    if (pl.imageData) {
      const img = imageDataFromPixels(pl.imageData.width, pl.imageData.height, pl.imageData.data);
      doc.layers.push(rasterLayerFromImageData(uid('layer'), pl.name || 'Layer', img, pl.left || 0, pl.top || 0, {
        parentId, opacity: pl.opacity ?? 1, blendMode: mapPsdBlend(pl.blendMode), visible: !pl.hidden, clipping: !!pl.clipping,
      }));
    } else if (pl.text?.text) {
      // PSD type layers without bitmap data: import editable text using basic text properties.
      const size = pl.text.style?.fontSize || 48;
      const font = pl.text.style?.font?.name?.split('-')[0] || 'Arial';
      const colorObj: any = pl.text.style?.fillColor;
      const hex = colorObj && typeof colorObj.r === 'number' ? `#${[colorObj.r, colorObj.g, colorObj.b].map((v: number) => Math.max(0, Math.min(255, Math.round(v || 0))).toString(16).padStart(2, '0')).join('')}` : '#ffffff';
      const layer: ProLayer = {
        id: uid('text'), name: pl.name || 'Text', type: 'text', visible: !pl.hidden, locked: false, opacity: pl.opacity ?? 1,
        blendMode: mapPsdBlend(pl.blendMode), x: pl.left || 0, y: pl.top || 0, width: 200, height: Math.ceil(size * 1.3), rotation: 0, parentId,
        text: pl.text.text, fontFamily: font, fontSize: size, fontWeight: 400, italic: false, color: hex, textAlign: 'left',
      };
      doc.layers.push(layer);
    }
  };
  for (const ch of psd.children || []) add(ch, null);
  if (doc.layers.length === 0) {
    // Some PSD files only contain a composite bitmap; keep it as one layer.
    const comp = psd.imageData;
    if (comp) {
      const img = imageDataFromPixels(comp.width, comp.height, comp.data);
      doc.layers.push(rasterLayerFromImageData(uid('layer'), 'Background', img, 0, 0));
    } else {
      throw new Error('This PSD has no readable layers or composite image. It may use unsupported features (for example 32-bit HDR or smart-object-only content).');
    }
  }
  doc.selectedLayerId = doc.layers[doc.layers.length - 1]?.id || null;
  return doc;
}

function importXcf(buffer: ArrayBuffer, name: string): ProDoc {
  const parser = XCFParser.parseBuffer(buffer);
  const W = parser.width, H = parser.height;
  const ts = new Date().toISOString();
  const doc: ProDoc = {
    id: uid('doc'), name: baseName(name), width: W, height: H, resolution: 72, mode: 'RGB', layers: [], paths: [], guides: [],
    alphaChannels: [], selectedLayerId: null, activePathId: null, createdAt: ts, modifiedAt: ts,
  };
  const groupByPath = new Map<string, string>();
  const ensureGroup = (segments: string[], parentId: string | null): string | null => {
    let parent = parentId;
    let path = '';
    for (const seg of segments) {
      path = path ? `${path}/${seg}` : seg;
      let gid = groupByPath.get(path);
      if (!gid) {
        gid = uid('group');
        groupByPath.set(path, gid);
        doc.layers.push({
          id: gid, name: seg, type: 'group', visible: true, locked: false, opacity: 1, blendMode: 'normal', x: 0, y: 0, width: 0, height: 0,
          rotation: 0, parentId: parent, expanded: true,
        });
      }
      parent = gid;
    }
    return parent;
  };
  // GIMP stores layers top-first. Our engine stores layers bottom-first, so walk in reverse.
  const layers = [...parser.layers].reverse();
  let groupInfoApplied = false;
  for (const layer of layers) {
    const full = layer.groupName || layer.name;
    const segments = full.split('/').filter(Boolean);
    const isGroupLayer = layer.isGroup;
    if (isGroupLayer) {
      const gid = ensureGroup(segments, null);
      if (gid) {
        const g = doc.layers.find((l) => l.id === gid);
        if (g) { g.visible = layer.isVisible; g.opacity = Math.max(0, Math.min(1, layer.opacity / 100)); g.blendMode = mapXcfBlend(layer.mode); }
      }
      groupInfoApplied = true;
      continue;
    }
    const parentId = segments.length > 1 ? ensureGroup(segments.slice(0, -1), null) : null;
    try {
      const w = Math.max(1, layer.width), h = Math.max(1, layer.height);
      const img = new XCFDataImage(w, h);
      layer.makeImage(img);
      const raw: any = img.imageData;
      const pixels = imageDataFromPixels(w, h, raw?.data || []);
      const raster = rasterLayerFromImageData(uid('layer'), layer.name || segments[segments.length - 1] || 'Layer', pixels, layer.x || 0, layer.y || 0, {
        parentId, opacity: Math.max(0, Math.min(1, layer.opacity / 100)), blendMode: mapXcfBlend(layer.mode), visible: layer.isVisible,
      });
      doc.layers.push(raster);
    } catch (err) {
      // Keep going: one unsupported layer should not lose the rest of the file.
      console.warn('XCF layer skipped', layer.name, err);
    }
  }
  void groupInfoApplied;
  if (doc.layers.length === 0) {
    // Fall back to the composite rendered by xcfreader.
    const canvas = makeCanvas(W, H);
    const image = new XCFDataImage(W, H);
    parser.createImage(image);
    const raw: any = image.imageData;
    const pixels = imageDataFromPixels(W, H, raw?.data || []);
    canvas.getContext('2d')!.putImageData(pixels, 0, 0);
    doc.layers.push(rasterLayerFromImageData(uid('layer'), 'Composite', pixels, 0, 0));
  }
  const flat = doc.layers.filter((l) => l.type !== 'group');
  doc.layers = doc.layers.filter((l) => l.type !== 'group' || doc.layers.some((c) => c.parentId === l.id));
  doc.selectedLayerId = (flat[flat.length - 1] || doc.layers[doc.layers.length - 1])?.id || null;
  return doc;
}

function importTiff(buffer: ArrayBuffer, name: string): ProDoc {
  const ifds = UTIF.decode(buffer);
  if (!ifds || !ifds.length) throw new Error('The TIFF file has no pages.');
  UTIF.decodeImage(buffer, ifds[0], ifds);
  const rgba: Uint8Array = UTIF.toRGBA8(ifds[0]);
  const w = ifds[0].width || ifds[0].t256?.[0] || 0;
  const h = ifds[0].height || ifds[0].t257?.[0] || 0;
  if (!w || !h) throw new Error('The TIFF page has no readable size.');
  const img = imageDataFromPixels(w, h, rgba);
  const layer = rasterLayerFromImageData(uid('layer'), baseName(name), img, 0, 0);
  const ts = new Date().toISOString();
  return {
    id: uid('doc'), name: baseName(name), width: w, height: h, resolution: 72, mode: 'RGB', layers: [layer], paths: [], guides: [],
    alphaChannels: [], selectedLayerId: layer.id, activePathId: null, createdAt: ts, modifiedAt: ts,
  };
}

async function importPdf(buffer: ArrayBuffer, name: string): Promise<ProDoc> {
  // Version query busts stale browser caches from builds that served .mjs with the wrong MIME type.
  pdfjsLib.GlobalWorkerOptions.workerSrc = `${pdfWorkerUrl}?v=2`;
  const task = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await task.promise;
  const pageCount = Math.min(pdf.numPages, 8);
  const ts = new Date().toISOString();
  let doc: ProDoc | null = null;
  for (let p = 1; p <= pageCount; p++) {
    const page = await pdf.getPage(p);
    // PDF units are 72 per inch; render at 96 CSS pixels per inch so MODUS PDF exports (0.75x points) round-trip to their original pixel size.
    const viewport = page.getViewport({ scale: 96 / 72 });
    const w = Math.max(1, Math.round(viewport.width)), h = Math.max(1, Math.round(viewport.height));
    const c = makeCanvas(w, h);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    await page.render({ canvasContext: ctx, viewport } as any).promise;
    const layer: ProLayer = {
      id: uid('layer'), name: `Page ${p}`, type: 'raster', visible: true, locked: false, opacity: 1, blendMode: 'normal',
      x: 0, y: 0, width: w, height: h, rotation: 0, parentId: null, src: c.toDataURL('image/png'),
    };
    if (!doc) {
      doc = {
        id: uid('doc'), name: baseName(name), width: w, height: h, resolution: 96, mode: 'RGB', layers: [layer], paths: [], guides: [],
        alphaChannels: [], selectedLayerId: layer.id, activePathId: null, createdAt: ts, modifiedAt: ts,
      };
    } else {
      doc.layers.push(layer);
    }
  }
  if (!doc) throw new Error('The PDF has no pages.');
  doc.selectedLayerId = doc.layers[0].id;
  void pageCount;
  return doc;
}

function importModus(text: string, name: string): ProDoc {
  let parsed: any;
  try { parsed = JSON.parse(text); } catch { throw new Error('The .modus file is not valid JSON.'); }
  const doc = parsed?.format === MODUS_FORMAT ? parsed.doc : parsed;
  if (!doc || !Array.isArray(doc.layers) || !doc.width || !doc.height) throw new Error('The .modus file does not contain a MODUS image document.');
  const merged: ProDoc = {
    id: doc.id || uid('doc'), name: doc.name || baseName(name), width: Math.max(1, Math.round(doc.width)), height: Math.max(1, Math.round(doc.height)),
    resolution: doc.resolution || 72, mode: doc.mode === 'Grayscale' ? 'Grayscale' : 'RGB', layers: doc.layers, paths: doc.paths || [],
    guides: doc.guides || [], alphaChannels: doc.alphaChannels || [], selectedLayerId: doc.selectedLayerId || doc.layers[doc.layers.length - 1]?.id || null,
    activePathId: doc.activePathId || null, createdAt: doc.createdAt || new Date().toISOString(), modifiedAt: new Date().toISOString(),
  };
  for (const l of merged.layers) {
    l.blendMode = BLEND_MODES.some((b) => b.value === l.blendMode) ? l.blendMode : 'normal';
    if (l.opacity === undefined) l.opacity = 1;
    if (l.parentId === undefined) l.parentId = null;
  }
  return merged;
}

/** Import any supported file into a ProDoc. */
export async function importFile(file: File): Promise<ProDoc> {
  const name = file.name || 'Untitled';
  const ext = (name.split('.').pop() || '').toLowerCase();
  const type = (file.type || '').toLowerCase();
  if (ext === 'modus') return importModus(await file.text(), name);
  const buffer = await file.arrayBuffer();
  if (ext === 'psd' || type === 'image/vnd.adobe.photoshop') {
    try { return importPsd(buffer, name); }
    catch (e: any) { throw new Error(`PSD import failed: ${e?.message || 'unknown error'}. Basic PSD layers are supported; some smart-object and 32-bit HDR files are not.`); }
  }
  if (ext === 'xcf' || type === 'image/x-xcf' || type === 'image/xcf') {
    try { return importXcf(buffer, name); }
    catch (e: any) { throw new Error(`XCF import failed: ${e?.message || 'unknown error'}. XCF decoding uses xcfreader; some advanced GIMP features (paths, effects, text, exotic precision) are not imported.`); }
  }
  if (ext === 'tif' || ext === 'tiff' || type === 'image/tiff') {
    try { return importTiff(buffer, name); }
    catch (e: any) { throw new Error(`TIFF import failed: ${e?.message || 'unknown error'}.`); }
  }
  if (ext === 'pdf' || type === 'application/pdf') {
    try { return await importPdf(buffer, name); }
    catch (e: any) { throw new Error(`PDF import failed: ${e?.message || 'unknown error'}. Pages are rasterized; editable PDF text and vectors are not preserved.`); }
  }
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp' || ext === 'gif' || ext === 'bmp' || ext === 'svg' || type.startsWith('image/')) {
    return decodeImageElementBlob(file, name);
  }
  throw new Error(`Unsupported file type ".${ext || '?'}". Supported: MODUS, PSD, XCF, PNG, JPG, WEBP, GIF, TIFF, BMP, SVG and PDF.`);
}

export async function importFileFromUrl(url: string, name = 'image'): Promise<ProDoc> {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Could not download the image (${resp.status}).`);
  const blob = await resp.blob();
  return importFile(new File([blob], name, { type: blob.type }));
}

// ---------- Export ----------
function encodeBmp24(image: ImageData): Uint8Array {
  const w = image.width, h = image.height;
  const rowSize = Math.ceil((w * 3) / 4) * 4;
  const pixelSize = rowSize * h;
  const buf = new ArrayBuffer(54 + pixelSize);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  bytes[0] = 0x42; bytes[1] = 0x4d;
  view.setUint32(2, 54 + pixelSize, true);
  view.setUint32(10, 54, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, w, true); view.setInt32(22, h, true);
  view.setUint16(26, 1, true); view.setUint16(28, 24, true);
  view.setUint32(30, 0, true); view.setUint32(34, pixelSize, true);
  view.setInt32(38, 2835, true); view.setInt32(42, 2835, true);
  const d = image.data;
  for (let y = 0; y < h; y++) {
    const srcY = h - 1 - y;
    let o = 54 + y * rowSize;
    for (let x = 0; x < w; x++) {
      const i = (srcY * w + x) * 4;
      bytes[o++] = d[i + 2]; bytes[o++] = d[i + 1]; bytes[o++] = d[i]; // BGR
    }
  }
  return bytes;
}

function cropCanvasData(canvas: HTMLCanvasElement): ImageData | null {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3] > 2) {
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX) return null;
  const cw = maxX - minX + 1, ch = maxY - minY + 1;
  const out = new ImageData(cw, ch);
  for (let y = 0; y < ch; y++) {
    const srcStart = ((minY + y) * w + minX) * 4;
    out.data.set(d.subarray(srcStart, srcStart + cw * 4), y * cw * 4);
  }
  (out as any)._left = minX; (out as any)._top = minY;
  return out;
}

async function buildPsd(doc: ProDoc, includeLayers: boolean): Promise<ArrayBuffer> {
  if (!includeLayers) {
    const flat = await flattenToCanvas(doc, { whiteBackground: false });
    const id = flat.getContext('2d')!.getImageData(0, 0, flat.width, flat.height);
    return writePsd({ width: doc.width, height: doc.height, children: [{ name: doc.name, imageData: id }] });
  }
  const toPsdLayer = async (l: ProLayer): Promise<PsdLayer | null> => {
    if (l.type === 'group') {
      const kids: PsdLayer[] = [];
      for (const c of getChildren(doc, l.id)) { const pl = await toPsdLayer(c); if (pl) kids.push(pl); }
      if (kids.length === 0) return null;
      return { name: l.name, opened: true, hidden: !l.visible, opacity: l.opacity, blendMode: toPsdBlend(l.blendMode), children: kids };
    }
    if (!l.visible) return null;
    const temp = await renderLayerContent({ ...l, effects: {} }, doc);
    // renderLayerContent skips invisible only at composite; apply masks and opacity manually:
    if (l.maskSrc) {
      const mask = await ensureImage(l.maskSrc);
      if (mask) {
        const tctx = temp.getContext('2d')!;
        tctx.globalCompositeOperation = 'destination-in';
        tctx.drawImage(mask, 0, 0, doc.width, doc.height);
        tctx.globalCompositeOperation = 'source-over';
      }
    }
    const crop = cropCanvasData(temp);
    if (!crop) return null;
    return {
      name: l.name, left: (crop as any)._left || 0, top: (crop as any)._top || 0, opacity: l.opacity, blendMode: toPsdBlend(l.blendMode),
      clipping: !!l.clipping, imageData: { width: crop.width, height: crop.height, data: crop.data },
    };
  };
  const children: PsdLayer[] = [];
  for (const l of doc.layers.filter((x) => !x.parentId)) { const pl = await toPsdLayer(l); if (pl) children.push(pl); }
  if (children.length === 0) {
    const flat = await flattenToCanvas(doc, { whiteBackground: false });
    const id = flat.getContext('2d')!.getImageData(0, 0, flat.width, flat.height);
    children.push({ name: doc.name, imageData: id });
  }
  return writePsd({ width: doc.width, height: doc.height, children });
}

export async function exportDoc(doc: ProDoc, format: ExportFormat | 'modus', opts: { quality?: number; includeLayers?: boolean } = {}): Promise<Blob> {
  const quality = Math.max(0.1, Math.min(1, (opts.quality ?? 92) / 100));
  if (format === 'modus') {
    const payload = JSON.stringify({ format: MODUS_FORMAT, version: 1, app: 'MODUS Professional Image Studio', savedAt: new Date().toISOString(), doc });
    return new Blob([payload], { type: 'application/json' });
  }
  if (format === 'psd') {
    const buf = await buildPsd(doc, opts.includeLayers !== false);
    return new Blob([buf], { type: 'image/vnd.adobe.photoshop' });
  }
  if (format === 'svg') {
    const comp = await flattenToCanvas(doc, { whiteBackground: false });
    const png = comp.toDataURL('image/png');
    const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${doc.width}" height="${doc.height}" viewBox="0 0 ${doc.width} ${doc.height}">\n  <title>${doc.name.replace(/[<>&"]/g, '')}</title>\n  <image x="0" y="0" width="${doc.width}" height="${doc.height}" href="${png}"/>\n</svg>`;
    return new Blob([svg], { type: 'image/svg+xml' });
  }
  if (format === 'pdf') {
    const comp = await flattenToCanvas(doc, { whiteBackground: false });
    const pdf = await PDFDocument.create();
    const png = await pdf.embedPng(await comp.toDataURL('image/png'));
    // 96 dpi CSS pixels -> 72 pt PDF units
    const pw = doc.width * 0.75, ph = doc.height * 0.75;
    const page = pdf.addPage([pw, ph]);
    page.drawImage(png, { x: 0, y: 0, width: pw, height: ph });
    const bytes = await pdf.save();
    const out = new Uint8Array(bytes.length);
    out.set(bytes);
    return new Blob([out.buffer], { type: 'application/pdf' });
  }
  if (format === 'tiff') {
    const comp = await flattenToCanvas(doc, { whiteBackground: false });
    const img = comp.getContext('2d')!.getImageData(0, 0, comp.width, comp.height);
    const buf: ArrayBuffer = UTIF.encodeImage(new Uint8Array(img.data.buffer.slice(0) as ArrayBuffer), comp.width, comp.height);
    return new Blob([buf], { type: 'image/tiff' });
  }
  if (format === 'bmp') {
    const comp = await flattenToCanvas(doc, { whiteBackground: true });
    const img = comp.getContext('2d')!.getImageData(0, 0, comp.width, comp.height);
    const bmp = encodeBmp24(img);
    const bmpOut = new Uint8Array(bmp.length); bmpOut.set(bmp);
    return new Blob([bmpOut.buffer], { type: 'image/bmp' });
  }
  if (format === 'gif') {
    const comp = await flattenToCanvas(doc, { whiteBackground: false });
    const img = comp.getContext('2d')!.getImageData(0, 0, comp.width, comp.height);
    const palette = quantize(img.data, 256, { format: 'rgba4444' });
    const index = applyPalette(img.data, palette, 'rgba4444');
    const gif = GIFEncoder();
    let transparentIndex = -1;
    for (let i = 0; i < palette.length; i++) { const p: any = palette[i]; if ((p[3] ?? 255) < 128) { transparentIndex = i; break; } }
    gif.writeFrame(index, comp.width, comp.height, { palette, transparent: transparentIndex >= 0, transparentIndex: Math.max(0, transparentIndex) });
    gif.finish();
    const gifBytes = gif.bytes();
    return new Blob([gifBytes.buffer.slice(gifBytes.byteOffset, gifBytes.byteOffset + gifBytes.byteLength) as ArrayBuffer], { type: 'image/gif' });
  }
  const white = format === 'jpeg';
  const comp = await flattenToCanvas(doc, { whiteBackground: white });
  const mime = `image/${format as string}`;
  const blob = await new Promise<Blob | null>((resolve) => comp.toBlob((b) => resolve(b), mime, format === 'png' ? undefined : quality));
  if (!blob) throw new Error(`This browser could not encode ${format.toUpperCase()}. Try PNG instead.`);
  return blob;
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function exportFileName(doc: ProDoc, format: ExportFormat | 'modus'): string {
  const base = doc.name.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim() || 'Untitled';
  if (format === 'modus') return `${base}.modus`;
  const f = EXPORT_FORMATS.find((x) => x.value === format);
  return `${base}.${f?.ext || format}`;
}

export function exportMime(format: ExportFormat | 'modus'): string {
  if (format === 'modus') return 'application/json';
  return EXPORT_FORMATS.find((x) => x.value === format)?.mime || 'application/octet-stream';
}

// Re-exported for callers that need render helpers alongside export.
export { flattenToCanvas, renderComposite, CANVAS_BLEND };
