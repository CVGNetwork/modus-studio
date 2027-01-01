// MODUS VTuber Studio — model importer detection, structure checks and 2D auto-rig analysis.
// This module reads file signatures and glTF/GLB JSON chunks locally. No file leaves the browser.
import type { Rig2D } from './types';

export type ImportKind = 'vrm' | 'gltf' | 'image' | 'sprite' | 'vrma' | 'modus' | 'unsupported';
export type ImportCheck = { label: string; ok: boolean; detail: string };
export type ImportInspection = {
  fileName: string;
  ext: string;
  format: string;
  kind: ImportKind;
  supported: boolean;
  summary: string;
  checks: ImportCheck[];
  missing: string[];
  suggestions: string[];
  meta: Record<string, string | number | boolean>;
  /** Reason it cannot be used directly, when supported is false. */
  reason?: string;
};

const LIVE2D_REASON = 'Live2D Cubism models (.moc3 / .model3.json) need the proprietary Live2D Cubism Core runtime. MODUS does not bundle or relicense Cubism Core, so Live2D and VTube Studio models cannot load in this build. Convert the character to layered PNG sprites or a VRM model.';
const PSD_REASON = 'Layered PSD import is not implemented in this build. No PSD decoder is bundled, so MODUS cannot split layers. Export separate PNG layers with transparency, or a PNG sprite.';
const BVH_REASON = 'BVH motion files are recognized but this build does not retarget BVH rotations to VRM or MODUS rigs. Use VRMA for VRM humanoid animation, or record/import a MODUS motion clip.';

function ascii(view: DataView, offset: number, len: number): string {
  let out = '';
  const n = Math.min(len, Math.max(0, view.byteLength - offset));
  for (let i = 0; i < n; i++) out += String.fromCharCode(view.getUint8(offset + i));
  return out;
}

function readGlbJson(buffer: ArrayBuffer): any | null {
  try {
    const view = new DataView(buffer);
    if (buffer.byteLength < 20) return null;
    if (view.getUint32(0, true) !== 0x46546c67) return null; // 'glTF'
    let offset = 12;
    while (offset + 8 <= buffer.byteLength) {
      const len = view.getUint32(offset, true);
      const type = view.getUint32(offset + 4, true);
      offset += 8;
      if (type === 0x4e4f534a) { // 'JSON'
        const text = new TextDecoder().decode(new Uint8Array(buffer, offset, Math.min(len, buffer.byteLength - offset)));
        return JSON.parse(text);
      }
      offset += len;
    }
  } catch { /* malformed GLB */ }
  return null;
}

function inspectGltfJson(json: any): { checks: ImportCheck[]; missing: string[]; meta: Record<string, string | number | boolean> } {
  const checks: ImportCheck[] = [];
  const missing: string[] = [];
  const meshes = Array.isArray(json?.meshes) ? json.meshes.length : 0;
  const nodes = Array.isArray(json?.nodes) ? json.nodes.length : 0;
  const skins = Array.isArray(json?.skins) ? json.skins.length : 0;
  const animations = Array.isArray(json?.animations) ? json.animations.length : 0;
  const extensions = Array.isArray(json?.extensionsUsed) ? json.extensionsUsed.map(String) : [];
  const hasVrm1 = extensions.includes('VRMC_vrm') || Boolean(json?.extensions?.VRMC_vrm);
  const hasVrm0 = extensions.includes('VRM') || Boolean(json?.extensions?.VRM);
  checks.push({ label: 'glTF 2.0 structure', ok: Boolean(json?.asset?.version && meshes > 0), detail: `${meshes} mesh(es), ${nodes} node(s), glTF ${json?.asset?.version || 'unknown'}` });
  if (meshes === 0) missing.push('mesh geometry');
  if (skins > 0) checks.push({ label: 'Skin / skeleton', ok: true, detail: `${skins} skin(s), ${json?.skins?.reduce((n: number, s: any) => n + (s.joints?.length || 0), 0) || 0} joint(s)` });
  else if (hasVrm1 || hasVrm0) checks.push({ label: 'VRM humanoid', ok: false, detail: 'VRM extension present but no skin is defined' });
  else checks.push({ label: 'Skeleton', ok: false, detail: 'No skin or joints. Use Auto-rig 3D for an approximate skeleton.' });
  if (hasVrm1 || hasVrm0) {
    const vrmExt = json?.extensions?.VRMC_vrm || json?.extensions?.VRM || {};
    const human = vrmExt.humanoid?.humanBones;
    const boneCount = Array.isArray(human) ? human.length : human && typeof human === 'object' ? Object.keys(human).length : 0;
    checks.push({ label: 'VRM humanoid bones', ok: boneCount > 0, detail: `${boneCount} humanoid bone mapping(s)` });
    if (boneCount === 0) missing.push('VRM humanoid mapping');
    const expressions = vrmExt.expressions?.preset ? Object.keys(vrmExt.expressions.preset) : Object.keys(vrmExt.blendShapeMaster?.blendShapeGroups || []).length ? ['VRM 0.x blend shapes'] : [];
    checks.push({ label: 'Facial expressions', ok: expressions.length > 0, detail: expressions.length ? `${expressions.length} preset group(s)` : 'No VRM expression presets found' });
    if (vrmExt.springBone || vrmExt.secondaryAnimation) checks.push({ label: 'Spring bones', ok: true, detail: 'Physics joints found' });
    else missing.push('spring bones (optional)');
  }
  const meta: Record<string, string | number | boolean> = {
    vrm1: hasVrm1, vrm0: hasVrm0, meshes, nodes, skins, animations,
    materials: Array.isArray(json?.materials) ? json.materials.length : 0,
    textures: Array.isArray(json?.textures) ? json.textures.length : 0,
    extensions: extensions.join(', ') || 'none',
  };
  return { checks, missing, meta };
}

export function inspectArrayBuffer(fileName: string, buffer: ArrayBuffer): ImportInspection {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  const view = new DataView(buffer);
  const headAscii = ascii(view, 0, 24);
  const headText = new TextDecoder().decode(new Uint8Array(buffer, 0, Math.min(4096, buffer.byteLength)));
  const base = { fileName, ext, checks: [] as ImportCheck[], missing: [] as string[], suggestions: [] as string[], meta: {} as Record<string, string | number | boolean> };

  // Custom MODUS avatar manifest.
  if (ext === 'json') {
    try {
      const json = JSON.parse(new TextDecoder().decode(buffer));
      if (json?.format === 'modus-vtuber-avatar' || json?.format === 'modus-vtuber-3d') {
        const is2d = json.format === 'modus-vtuber-avatar';
        const checks: ImportCheck[] = [
          { label: 'MODUS avatar manifest', ok: json.version === 1, detail: `format ${json.format}, version ${json.version}` },
          { label: 'Avatar definition', ok: is2d ? Boolean(json.look) : Boolean(json.dataUrl), detail: is2d ? (json.look ? '2D look and rig parameters found' : 'Look is missing') : (json.dataUrl ? 'Embedded 3D model found' : 'Embedded 3D data URL is missing') },
        ];
        return {
          ...base, format: is2d ? 'MODUS 2D avatar' : 'MODUS 3D avatar', kind: 'modus', supported: checks.every((c) => c.ok),
          summary: is2d ? 'Custom MODUS 2D avatar file. Imports the look, sprite sheet and rig metadata.' : 'Custom MODUS 3D avatar file with an embedded glTF/GLB model.',
          checks, missing: checks.filter((c) => !c.ok).map((c) => c.label),
          suggestions: checks.every((c) => c.ok) ? ['Import to add it to Avatar Manager.'] : ['Re-export the avatar from MODUS VTuber Studio.'],
          meta: { kind: String(json.kind || '2d'), name: String(json.name || fileName) },
        };
      }
      if (json?.format === 'modus-vtuber-animation') {
        return {
          ...base, format: 'MODUS animation', kind: 'modus', supported: true, summary: 'Custom MODUS keyframe animation file.',
          checks: [{ label: 'MODUS animation manifest', ok: Array.isArray(json.keyframes) && json.keyframes.length > 0, detail: `${Array.isArray(json.keyframes) ? json.keyframes.length : 0} keyframe(s)` }],
          missing: Array.isArray(json.keyframes) && json.keyframes.length ? [] : ['keyframes'], suggestions: ['Import it in Animation Studio.'],
          meta: { name: String(json.name || fileName) },
        };
      }
      return {
        ...base, format: 'JSON (unrecognized)', kind: 'unsupported', supported: false, summary: 'This JSON file is not a MODUS avatar, animation, pose or motion clip file.',
        checks: [{ label: 'Known MODUS format', ok: false, detail: `format field: ${String(json?.format || 'missing')}` }],
        missing: ['MODUS format header'], suggestions: ['Check the file or export it again from MODUS.'], reason: 'Unknown JSON structure. MODUS avatar files use format "modus-vtuber-avatar" or "modus-vtuber-3d".',
      };
    } catch {
      return { ...base, format: 'JSON (invalid)', kind: 'unsupported', supported: false, summary: 'The JSON file could not be parsed.', checks: [{ label: 'JSON syntax', ok: false, detail: 'Parse error' }], missing: ['valid JSON'], suggestions: ['Fix the JSON or export it again.'], reason: 'Invalid JSON.' };
    }
  }

  if (ext === 'vrm' || ext === 'glb' || ext === 'gltf' || ext === 'vrma') {
    let json: any = null;
    if (ext === 'gltf' || ext === 'vrma') {
      try { json = JSON.parse(new TextDecoder().decode(buffer)); } catch { json = null; }
    } else {
      json = readGlbJson(buffer);
    }
    if (!json) {
      return { ...base, format: ext.toUpperCase(), kind: 'unsupported', supported: false, summary: 'The file is not a valid binary glTF container.', checks: [{ label: 'glTF container', ok: false, detail: 'No glTF JSON chunk found' }], missing: ['glTF header'], suggestions: ['Re-export the file from VRoid Studio, Blender or the original tool.'], reason: 'Invalid GLB/VRM file: the glTF JSON chunk is missing.' };
    }
    const inspected = inspectGltfJson(json);
    const hasVrm1 = Boolean(inspected.meta.vrm1);
    const hasVrm0 = Boolean(inspected.meta.vrm0);
    if (ext === 'vrma' || (ext !== 'vrm' && (json?.extensions?.VRMC_vrm_animation || json?.extensionsUsed?.includes?.('VRMC_vrm_animation')))) {
      const animationOk = Array.isArray(json.animations) && json.animations.length > 0;
      return {
        ...base, format: 'VRMA animation', kind: 'vrma', supported: animationOk,
        summary: 'VRM Animation 1.0 file. It retargets to an active VRM humanoid model.',
        checks: [...inspected.checks, { label: 'Animation tracks', ok: animationOk, detail: `${Array.isArray(json.animations) ? json.animations.length : 0} animation clip(s)` }],
        missing: animationOk ? [] : ['animation tracks'], suggestions: ['Upload it in Animation Studio, then play it on a VRM avatar.'],
        meta: inspected.meta,
        reason: animationOk ? undefined : 'No animation clip was found in the VRMA file.',
      };
    }
    const isVrm = hasVrm1 || hasVrm0 || ext === 'vrm';
    const fmt = hasVrm0 && !hasVrm1 ? 'VRM 0.x' : hasVrm1 || ext === 'vrm' ? 'VRM 1.0' : ext === 'glb' ? 'glTF 2.0 binary (GLB)' : 'glTF 2.0';
    const missing = [...inspected.missing];
    const suggestions: string[] = [];
    if (isVrm) {
      suggestions.push('VRM avatar: load directly for humanoid, facial expression, spring bone, pose and tracking support.');
      if (hasVrm0) suggestions.push('VRM 0.x is rotated and converted to the VRM 1.0 coordinate convention by @pixiv/three-vrm.');
    } else {
      suggestions.push('Plain glTF/GLB loads as a 3D display model. Click “Auto-rig 3D” to generate an approximate humanoid skeleton and skin weights.');
      if (inspected.meta.animations) suggestions.push(`${inspected.meta.animations} embedded animation clip(s) are not retargeted by MODUS.`);
    }
    return {
      ...base, format: fmt, kind: isVrm ? 'vrm' : 'gltf', supported: true,
      summary: isVrm
        ? `${fmt} avatar with humanoid rig${hasVrm0 ? ' (legacy 0.x)' : ''}.`
        : `${fmt} model${inspected.meta.skins ? ' with an existing skin' : ' without a skeleton'}.`,
      checks: inspected.checks, missing, suggestions, meta: { ...inspected.meta, vrm0: hasVrm0, vrm1: hasVrm1 },
    };
  }

  if (ext === 'fbx') {
    const binary = headAscii.startsWith('Kaydara FBX Binary');
    const asciiFbx = /FBXHeaderExtension|FBXHeaderVersion|Geometry:/.test(headText);
    const ok = binary || asciiFbx;
    return {
      ...base, format: binary ? 'FBX (binary)' : 'FBX (ASCII)', kind: 'gltf', supported: ok === true && ext === 'fbx',
      summary: 'FBX 3D scene. MODUS checks the header and loads mesh objects through Three.js FBXLoader.',
      checks: [{ label: 'FBX signature', ok: binary || asciiFbx, detail: binary ? 'Kaydara FBX Binary header found' : asciiFbx ? 'ASCII FBX header found' : 'No FBX signature' }],
      missing: ['FBX file contents are inspected after load. Automatic rig requires the Auto-rig 3D action.'],
      suggestions: ['Import the FBX, then click “Auto-rig 3D” if it has no skeleton. Materials use simple fallback shading when embeds are missing.'],
      meta: { binary },
      reason: binary || asciiFbx ? undefined : 'The file does not contain a valid FBX header.',
    };
  }

  if (ext === 'obj') {
    const hasV = /^\s*v\s+[-\d.]+\s+[-\d.]+\s+[-\d.]+/m.test(headText);
    const hasF = /^\s*f\s+\d+/m.test(headText);
    const hasVt = /^\s*vt\s+/m.test(headText);
    const hasVn = /^\s*vn\s+/m.test(headText);
    const hasMtl = /^\s*mtllib\s+/m.test(headText);
    return {
      ...base, format: 'Wavefront OBJ', kind: 'gltf', supported: hasV && hasF,
      summary: 'Wavefront OBJ mesh with optional material library reference.',
      checks: [
        { label: 'OBJ text', ok: hasV, detail: hasV ? 'Vertex list found' : 'No vertex lines' },
        { label: 'Faces', ok: hasF, detail: hasF ? 'Face list found' : 'No faces' },
        { label: 'Normals / UVs', ok: hasVn || hasVt, detail: `${hasVn ? 'normals' : 'no normals'} · ${hasVt ? 'UVs' : 'no UVs'}` },
        { label: 'Material library', ok: hasMtl, detail: hasMtl ? 'mtllib referenced (external .mtl is not uploaded)' : 'No mtllib' },
      ],
      missing: ['OBJ has no skeleton by default. Auto-rig 3D creates an approximate one.', ...(hasMtl ? ['External .mtl textures are not imported with a single OBJ file'] : [])],
      suggestions: ['Import the OBJ, then enable “Auto-rig 3D” to drive it with poses and body tracking.', 'For colors and textures, use GLB or FBX instead.'],
      meta: { vertices: (headText.match(/^\s*v\s+/gm) || []).length, hasMtl },
      reason: hasV && hasF ? undefined : 'The OBJ file has no usable vertices and faces.',
    };
  }

  if (ext === 'bvh') {
    const ok = /HIERARCHY/.test(headText) && /MOTION/.test(textTail(buffer));
    return {
      ...base, format: 'BVH motion capture', kind: 'unsupported', supported: false, summary: 'BVH skeleton hierarchy and motion data detected.',
      checks: [{ label: 'BVH structure', ok, detail: ok ? 'HIERARCHY and MOTION sections found' : 'Missing HIERARCHY or MOTION' }],
      missing: ['BVH retargeting'], suggestions: ['Use VRMA for VRM humanoid animation, or convert the BVH to a MODUS motion clip / VRMA in a motion tool.'], reason: BVH_REASON,
    };
  }

  if (ext === 'psd' || ext === 'psb') {
    const ok = headAscii.slice(0, 4) === '8BPS';
    return {
      ...base, format: 'Adobe Photoshop PSD', kind: 'unsupported', supported: false, summary: 'Photoshop document detected.',
      checks: [{ label: 'PSD signature', ok, detail: ok ? '8BPS header found' : 'Missing 8BPS header' }],
      missing: ['PSD layer decoder'], suggestions: ['Export each body part or layer as PNG, then import the main PNG and let MODUS auto-rig it.'], reason: PSD_REASON,
    };
  }

  if (ext === 'moc3' || ext === 'moc' || headAscii.startsWith('MOC3') || /\.(model3|moc3)\.json$|\.live2d$/i.test(fileName)) {
    const ok = ext === 'moc3' ? headAscii.startsWith('MOC3') : true;
    return {
      ...base, format: 'Live2D Cubism / VTube Studio model', kind: 'unsupported', supported: false, summary: 'Live2D model file detected.',
      checks: [{ label: 'Live2D file', ok, detail: ok ? 'Cubism model or model3 manifest detected' : 'Unknown moc header' }],
      missing: ['Live2D Cubism Core runtime (proprietary, not bundled)'], suggestions: ['Export the character as transparent PNG layers or a VRM model, then import it here.'], reason: LIVE2D_REASON,
    };
  }

  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) {
    const isGif = ext === 'gif';
    const details: string[] = [];
    const checks: ImportCheck[] = [];
    if (ext === 'png') {
      const sig = view.byteLength > 24 && view.getUint32(0, false) === 0x89504e47 && view.getUint32(4, false) === 0x0d0a1a0a;
      const w = sig ? view.getUint32(16, false) : 0, h = sig ? view.getUint32(20, false) : 0;
      const colorType = sig ? view.getUint8(25) : 0;
      checks.push({ label: 'PNG signature', ok: sig, detail: sig ? `${w}×${h}px, color type ${colorType}` : 'Bad PNG header' });
      if (sig) details.push(`Alpha channel: ${colorType === 4 || colorType === 6 ? 'present' : 'not present (use a transparent PNG for the best silhouette detection)'}`);
      if (!sig) return { ...base, format: 'PNG image', kind: 'image', supported: false, summary: 'Invalid PNG file.', checks, missing: ['valid PNG data'], suggestions: ['Re-save the image.'], reason: 'Invalid PNG header.' };
    } else if (ext === 'jpg' || ext === 'jpeg') {
      const sig = view.byteLength > 3 && view.getUint8(0) === 0xff && view.getUint8(1) === 0xd8;
      checks.push({ label: 'JPEG signature', ok: sig, detail: sig ? 'JPEG start marker found' : 'Bad JPEG header' });
      if (!sig) return { ...base, format: 'JPEG image', kind: 'image', supported: false, summary: 'Invalid JPEG file.', checks, missing: ['valid JPEG data'], suggestions: ['Re-save the image.'], reason: 'Invalid JPEG header.' };
    } else if (ext === 'webp') {
      const sig = headAscii.startsWith('RIFF') && headAscii.slice(8, 12) === 'WEBP';
      checks.push({ label: 'WebP signature', ok: sig, detail: sig ? 'RIFF/WEBP header found' : 'Bad WebP header' });
      if (!sig) return { ...base, format: 'WebP image', kind: 'image', supported: false, summary: 'Invalid WebP file.', checks, missing: ['valid WebP data'], suggestions: ['Re-save the image.'], reason: 'Invalid WebP header.' };
    }
    if (isGif) {
      return {
        ...base, format: 'GIF image', kind: 'unsupported', supported: false, summary: 'Animated GIF files are not decoded as sprite sheets.',
        checks: [{ label: 'GIF signature', ok: headAscii.startsWith('GIF8'), detail: 'GIF container' }], missing: ['GIF frame decoder'],
        suggestions: ['Export the animation as a horizontal or grid sprite sheet PNG, then set columns, rows and frame rate in the importer.'], reason: 'Animated GIF import is not implemented. Use a PNG sprite sheet or APNG-style multi-frame PNG strip.',
      };
    }
    return {
      ...base, format: ext === 'png' ? 'PNG image' : ext === 'webp' ? 'WebP image' : 'JPEG image', kind: 'image', supported: true,
      summary: '2D image avatar. MODUS can analyze the silhouette to create an approximate 2D mesh rig.',
      checks: [...checks, { label: '2D rig', ok: false, detail: 'No bones in an image. Run 2D auto-rig after import for an approximate mesh warp.' }],
      missing: ['skeleton, facial rig and hand rig'], suggestions: ['Import, then run 2D auto-rig. Use a transparent PNG with one full-body character for the best result.', 'For a sprite sheet, set columns, rows and frames before importing.'],
      meta: { details: details.join(' ') },
    };
  }

  return {
    ...base, format: ext ? ext.toUpperCase() : 'Unknown file', kind: 'unsupported', supported: false,
    summary: 'This file type is not a supported avatar or animation format.',
    checks: [{ label: 'Format support', ok: false, detail: `.${ext || '?'} is not supported` }],
    missing: ['supported format'], suggestions: ['Use VRM 0.x/1.0, glTF/GLB, FBX, OBJ, PNG, JPG, WebP, VRMA or a MODUS avatar file.'],
    reason: 'Unsupported file type.',
  };
}

function textTail(buffer: ArrayBuffer): string {
  const start = Math.max(0, buffer.byteLength - 8192);
  return new TextDecoder().decode(new Uint8Array(buffer, start));
}

export function loadImageUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The image could not be decoded.'));
    img.src = url;
  });
}

export type AutoRig2DReport = {
  rig: Rig2D;
  transparent: boolean;
  opaqueRatio: number;
  message: string;
  warnings: string[];
};

/**
 * Analyze a PNG / sprite image: find the alpha silhouette and estimate humanoid 2D landmarks.
 * This is a real silhouette analysis, not machine-learning part segmentation. It cannot split
 * arms from a single flat image, so the generated mesh warp is approximate.
 */
export async function autoRig2DImage(img: HTMLImageElement): Promise<AutoRig2DReport> {
  const w = Math.min(256, img.naturalWidth || img.width || 1);
  const h = Math.max(1, Math.round(w * ((img.naturalHeight || img.height || 1) / Math.max(1, img.naturalWidth || img.width || 1))));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D is not available for image analysis.');
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  let data: Uint8ClampedArray;
  try { data = ctx.getImageData(0, 0, w, h).data; } catch { throw new Error('The image cannot be read because the server does not allow canvas access (CORS). Upload the image to MODUS first.'); }
  const alphaAt = (x: number, y: number) => data[(Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4 + 3];
  // Background check from the four corners.
  const corners = [alphaAt(0, 0), alphaAt(w - 1, 0), alphaAt(0, h - 1), alphaAt(w - 1, h - 1)];
  const transparent = corners.every((a) => a < 24);
  let minX = w, minY = h, maxX = -1, maxY = -1, opaque = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 24) {
        opaque++;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  const warnings: string[] = [];
  if (maxX < minX || maxY < minY) {
    // Fully transparent image: use the whole frame and report low confidence.
    minX = 0; minY = 0; maxX = w - 1; maxY = h - 1;
    warnings.push('No opaque pixels were found. The image is fully transparent or empty.');
  }
  const bw = Math.max(1, maxX - minX + 1), bh = Math.max(1, maxY - minY + 1);
  const bx = minX / w, by = minY / h, bwn = bw / w, bhn = bh / h;
  // Head center: weighted x center in the top 22% of the silhouette.
  let headSum = 0, headWeight = 0;
  for (let y = minY; y <= minY + Math.round(bh * 0.22); y++) {
    for (let x = minX; x <= maxX; x++) {
      const a = alphaAt(x, y);
      if (a > 24) { headSum += x * a; headWeight += a; }
    }
  }
  const headCx = headWeight > 0 ? (headSum / headWeight) / w : bx + bwn * 0.5;
  const cx = bx + bwn * 0.5;
  const g = (dx: number, dy: number): [number, number] => [cx + dx * bwn, by + dy * bhn];
  const landmarks: Rig2D['landmarks'] = [
    { name: 'head', x: headCx, y: by + bhn * 0.12 },
    { name: 'neck', x: cx, y: by + bhn * 0.29 },
    ...(['leftEye', 'rightEye'] as const).map((name, i) => ({ name, x: headCx + (i === 0 ? -0.055 : 0.055) * bwn, y: by + bhn * 0.105 })),
    { name: 'mouth', x: headCx, y: by + bhn * 0.175 },
    { name: 'leftShoulder', x: g(-0.18, 0.33)[0], y: g(-0.18, 0.33)[1] },
    { name: 'rightShoulder', x: g(0.18, 0.33)[0], y: g(0.18, 0.33)[1] },
    { name: 'chest', x: cx, y: by + bhn * 0.40 },
    { name: 'leftElbow', x: g(-0.27, 0.46)[0], y: g(-0.27, 0.46)[1] },
    { name: 'rightElbow', x: g(0.27, 0.46)[0], y: g(0.27, 0.46)[1] },
    { name: 'spine', x: cx, y: by + bhn * 0.52 },
    { name: 'leftWrist', x: g(-0.31, 0.59)[0], y: g(-0.31, 0.59)[1] },
    { name: 'rightWrist', x: g(0.31, 0.59)[0], y: g(0.31, 0.59)[1] },
    { name: 'leftHand', x: g(-0.32, 0.63)[0], y: g(-0.32, 0.63)[1] },
    { name: 'rightHand', x: g(0.32, 0.63)[0], y: g(0.32, 0.63)[1] },
    { name: 'waist', x: cx, y: by + bhn * 0.60 },
    { name: 'hips', x: cx, y: by + bhn * 0.66 },
    { name: 'leftUpperLeg', x: g(-0.09, 0.70)[0], y: g(-0.09, 0.70)[1] },
    { name: 'rightUpperLeg', x: g(0.09, 0.70)[0], y: g(0.09, 0.70)[1] },
    { name: 'leftKnee', x: g(-0.095, 0.82)[0], y: g(-0.095, 0.82)[1] },
    { name: 'rightKnee', x: g(0.095, 0.82)[0], y: g(0.095, 0.82)[1] },
    { name: 'leftAnkle', x: g(-0.10, 0.93)[0], y: g(-0.10, 0.93)[1] },
    { name: 'rightAnkle', x: g(0.10, 0.93)[0], y: g(0.10, 0.93)[1] },
    { name: 'leftFoot', x: g(-0.11, 0.97)[0], y: g(-0.11, 0.97)[1] },
    { name: 'rightFoot', x: g(0.11, 0.97)[0], y: g(0.11, 0.97)[1] },
  ];
  const opaqueRatio = opaque / Math.max(1, w * h);
  const fill = (bw * bh) / Math.max(1, w * h);
  let confidence = transparent ? 0.86 : 0.6;
  if (opaqueRatio < 0.02) confidence = 0.2;
  if (fill < 0.12) confidence = Math.min(confidence, 0.55);
  if (!transparent) warnings.push('The image has no transparent background. Silhouette bounds cover the whole frame, so proportions are estimates.');
  if (opaqueRatio > 0.94) warnings.push('The image looks opaque edge to edge. Body parts cannot be separated from the background.');
  warnings.push('Auto-rig 2D uses the silhouette and fixed humanoid proportions. It does not detect real elbows, wrists or knees in the artwork. Use a VRM model with a humanoid rig for accurate limbs.');
  const rig: Rig2D = {
    landmarks, confidence, bounds: { x: bx, y: by, w: bwn, h: bhn },
    source: 'auto', meshWarp: true, generatedAt: new Date().toISOString(),
  };
  return {
    rig, transparent, opaqueRatio,
    message: `2D auto-rig created ${landmarks.length} landmarks and a 6×8 mesh warp. Confidence ${Math.round(confidence * 100)}%.`,
    warnings,
  };
}

/** Inspect the first bytes of a file before reading the whole file when possible. */
export async function inspectFile(file: File): Promise<ImportInspection> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const maxRead = ['gltf', 'vrma', 'json', 'bvh', 'obj', 'fbx'].includes(ext) && file.size <= 8 * 1024 * 1024 ? file.size : Math.min(file.size, 2 * 1024 * 1024);
  const buffer = await file.slice(0, maxRead).arrayBuffer();
  return inspectArrayBuffer(file.name, buffer);
}

export async function inspectAssetUrl(url: string, fileName: string): Promise<ImportInspection> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not download the file for inspection (HTTP ${res.status}).`);
  const buf = await res.arrayBuffer();
  return inspectArrayBuffer(fileName, buf);
}
