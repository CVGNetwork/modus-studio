// MODUS — Adobe Photoshop-compatible 3D color lookup table (.cube) parser.
// Photoshop's Color Lookup adjustment and most color-grading tools use the
// .cube format. This module validates the file and stores it as compact base64
// RGB bytes so the pixel pass and autosave can use it directly.

export type ParsedCubeLut = {
  name: string;
  size: number;
  data: string; // base64 of size^3 RGB bytes, in .cube data order (R fastest)
  domainMin: [number, number, number];
  domainMax: [number, number, number];
};

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function parseCubeLut(text: string, filename = ''): ParsedCubeLut {
  const src = String(text || '').replace(/^\uFEFF/, '');
  if (!src.trim()) throw new Error('The .cube file is empty.');
  let title = '';
  let size = 0;
  let oneD = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];
  for (const rawLine of src.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const upper = line.toUpperCase();
    if (upper.startsWith('TITLE')) {
      const m = line.match(/TITLE\s+"?([^"]*)"?/i);
      if (m) title = m[1].trim();
      continue;
    }
    if (upper.startsWith('LUT_3D_SIZE')) {
      const n = Number(line.split(/\s+/)[1]);
      if (!Number.isFinite(n)) throw new Error('LUT_3D_SIZE is not a number.');
      size = Math.round(n);
      continue;
    }
    if (upper.startsWith('LUT_1D_SIZE')) {
      oneD = Number(line.split(/\s+/)[1]) || 1;
      continue;
    }
    if (upper.startsWith('DOMAIN_MIN')) {
      const p = line.split(/\s+/).slice(1).map(Number);
      if (p.length >= 3 && p.every(Number.isFinite)) domainMin = [p[0], p[1], p[2]];
      continue;
    }
    if (upper.startsWith('DOMAIN_MAX')) {
      const p = line.split(/\s+/).slice(1).map(Number);
      if (p.length >= 3 && p.every(Number.isFinite)) domainMax = [p[0], p[1], p[2]];
      continue;
    }
    if (/^[A-Z_]/i.test(line)) continue; // unknown header keyword
    const parts = line.split(/\s+/);
    if (parts.length < 3) continue;
    const r = Number(parts[0]), g = Number(parts[1]), b = Number(parts[2]);
    if (![r, g, b].every(Number.isFinite)) throw new Error('The .cube file has an invalid color row.');
    values.push(r, g, b);
  }
  if (oneD && !size) throw new Error('1D .cube LUTs are not supported. Choose a 3D LUT (LUT_3D_SIZE).');
  if (!size) throw new Error('This is not a 3D .cube LUT: LUT_3D_SIZE is missing.');
  if (size < 2 || size > 64) throw new Error('LUT size must be between 2 and 64.');
  const expected = size * size * size * 3;
  if (values.length < expected) throw new Error(`The .cube file has ${Math.floor(values.length / 3)} color rows, but a ${size}×${size}×${size} LUT needs ${size * size * size}.`);
  const bytes = new Uint8Array(expected);
  for (let i = 0; i < expected; i++) {
    const v = values[i];
    // Some tools write 0..1 floats, others 0..255. Scale large values down.
    const norm = v > 1.0001 ? v / 255 : v;
    bytes[i] = Math.max(0, Math.min(255, Math.round(norm * 255)));
  }
  const base = (filename || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  return {
    name: (title || base || 'Imported LUT').slice(0, 80),
    size,
    data: bytesToBase64(bytes),
    domainMin,
    domainMax,
  };
}
