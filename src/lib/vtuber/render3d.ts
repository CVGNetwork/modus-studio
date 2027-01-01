// MODUS VTuber Studio — 3D stage for VRM avatars with three.js and @pixiv/three-vrm.
// Supports VRM 1.0 / 0.x humanoid poses, expression blendshapes, look-at, spring bones,
// VRMA retargeting, primitive 3D accessories, lights, camera, shadows and transparent output.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from '@pixiv/three-vrm';
import { VRMAnimationLoaderPlugin, createVRMAnimationClip } from '@pixiv/three-vrm-animation';
import type {
  AccessoryDef, AvatarPlacement, BackgroundMode, BodyState, CameraConfig, EquippedAccessory, ExpressionParams, FaceState,
  HairPhysics, HandsState, Pose2D, Scene3DConfig,
} from './types';
import { ACCESSORY_BY_ID } from './data';
import { clamp01, clampNum } from './types';

export type BackgroundOverride = 'transparent' | 'green' | 'none';

export type Render3DState = {
  time: number;
  dt: number;
  face: FaceState | null;
  hands: HandsState;
  body: BodyState | null;
  expression: ExpressionParams;
  pose: Pose2D;
  accessories: EquippedAccessory[];
  physics: HairPhysics;
  scene: Scene3DConfig;
  camera: CameraConfig;
  placement: AvatarPlacement;
  backgroundOverride?: BackgroundOverride;
  mirror?: boolean;
  anim?: { legL?: number; legR?: number; bounce?: number; armOffset?: [number, number] };
  customExpressions?: Record<string, number>;
  showSkeleton?: boolean;
  pointerLook?: { x: number; y: number } | null;
  bodyLimbs?: { arms: boolean; torso: boolean; legs: boolean };
};

export type ModelInfo = {
  format: string;
  title: string;
  authors: string;
  version: string;
  license: string;
  metaVersion: '0' | '1' | 'gltf';
  humanoidBones: string[];
  missingBones: string[];
  expressions: string[];
  customExpressions: string[];
  meshes: number;
  materials: number;
  meshNames: string[];
  materialNames: string[];
  springBones: number;
  warnings: string[];
  height: number;
  hasSkeleton?: boolean;
  autoRigged?: boolean;
  missingRig?: string[];
};

type GenericRig = {
  root: THREE.Group;
  bones: Record<string, THREE.Bone>;
  rest: { bone: THREE.Bone; pos: THREE.Vector3; quat: THREE.Quaternion }[];
  height: number;
};

export type VrmaInfo = { name: string; duration: number; tracks: number };

const DEG = Math.PI / 180;
const REQUIRED_BONES = ['hips', 'spine', 'head', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot'];

const bgCache = new Map<string, THREE.CanvasTexture>();
function gradientBackground(mode: BackgroundMode, color: string): THREE.CanvasTexture {
  const key = `${mode}:${color}`;
  const cached = bgCache.get(key);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 576;
  const g = c.getContext('2d')!;
  if (mode === 'sunset') {
    const gr = g.createLinearGradient(0, 0, 0, c.height);
    gr.addColorStop(0, '#1b1233'); gr.addColorStop(0.46, '#7a2549'); gr.addColorStop(0.72, '#ff7a59'); gr.addColorStop(1, '#ffc37a');
    g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height);
    const sun = g.createRadialGradient(c.width * 0.68, c.height * 0.42, 8, c.width * 0.68, c.height * 0.42, c.height * 0.3);
    sun.addColorStop(0, 'rgba(255,244,200,0.95)'); sun.addColorStop(0.45, 'rgba(255,190,110,0.45)'); sun.addColorStop(1, 'rgba(255,120,80,0)');
    g.fillStyle = sun; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = 'rgba(10,6,18,0.55)'; g.beginPath(); g.moveTo(0, c.height * 0.8);
    g.lineTo(c.width * 0.16, c.height * 0.66); g.lineTo(c.width * 0.3, c.height * 0.77); g.lineTo(c.width * 0.48, c.height * 0.62); g.lineTo(c.width * 0.7, c.height * 0.79); g.lineTo(c.width, c.height * 0.68); g.lineTo(c.width, c.height); g.lineTo(0, c.height); g.closePath(); g.fill();
  } else if (mode === 'neon') {
    const gr = g.createRadialGradient(c.width * 0.5, c.height * 0.4, 20, c.width * 0.5, c.height * 0.5, c.width * 0.72);
    gr.addColorStop(0, '#25121d'); gr.addColorStop(0.55, '#110b16'); gr.addColorStop(1, '#06060a');
    g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'screen';
    for (const [x, col] of [[0.14, '#ff2333'], [0.86, '#3b7dff']] as const) {
      const rgb = col === '#ff2333' ? '255,35,51' : '59,125,255';
      const cone = g.createLinearGradient(x * c.width, 0, c.width * 0.5, c.height * 0.8);
      cone.addColorStop(0, `rgba(${rgb},0.35)`); cone.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = cone; g.beginPath(); g.moveTo(x * c.width - 30, -10); g.lineTo(x * c.width + 30, -10); g.lineTo(c.width * 0.66, c.height); g.lineTo(c.width * 0.34, c.height); g.closePath(); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  } else if (mode === 'dark') {
    const gr = g.createRadialGradient(c.width * 0.5, c.height * 0.36, 20, c.width * 0.5, c.height * 0.5, c.width * 0.75);
    gr.addColorStop(0, '#191922'); gr.addColorStop(1, color || '#08080c');
    g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height);
  } else {
    g.fillStyle = color || '#0b0b10'; g.fillRect(0, 0, c.width, c.height);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  bgCache.set(key, tex);
  return tex;
}

type SpringBase = { stiffness: number; gravityPower: number; dragForce: number; hitRadius: number };
const springBase = new WeakMap<any, SpringBase>();

function quatFromEulerDeg(x: number, y: number, z: number): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(x * DEG, y * DEG, z * DEG, 'XYZ'));
}

function disposeTree(obj: THREE.Object3D) {
  obj.traverse((child: any) => {
    if (child.geometry) { try { child.geometry.dispose(); } catch { /* ignore */ } }
    const mats = child.material ? (Array.isArray(child.material) ? child.material : [child.material]) : [];
    for (const m of mats) {
      for (const k of ['map', 'normalMap', 'emissiveMap', 'alphaMap']) {
        if (m?.[k]?.dispose) { try { m[k].dispose(); } catch { /* ignore */ } }
      }
      try { m?.dispose?.(); } catch { /* ignore */ }
    }
  });
}

function prim(geo: THREE.BufferGeometry, color: string, opts: { emissive?: string; emissiveIntensity?: number; metalness?: number; roughness?: number; opacity?: number; role?: string } = {}): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({
    color, emissive: opts.emissive || '#000000', emissiveIntensity: opts.emissiveIntensity || 0,
    metalness: opts.metalness ?? 0.35, roughness: opts.roughness ?? 0.45,
    transparent: opts.opacity !== undefined && opts.opacity < 1, opacity: opts.opacity ?? 1,
  });
  mat.userData.role = opts.role || 'main';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = false; mesh.receiveShadow = false;
  return mesh;
}

function buildAccessoryObject(id: string, color: string, accent: string): THREE.Group {
  const g = new THREE.Group();
  const add = (mesh: THREE.Mesh, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz); mesh.scale.set(sx, sy, sz); g.add(mesh); return mesh;
  };
  switch (id) {
    case 'headphones': {
      add(prim(new THREE.TorusGeometry(0.145, 0.018, 12, 32, Math.PI), color, { metalness: 0.6, roughness: 0.3 }), 0, 0.12, 0, 0, 0, 0);
      for (const side of [-1, 1]) {
        add(prim(new THREE.CylinderGeometry(0.052, 0.052, 0.04, 20), color, { metalness: 0.4, roughness: 0.35 }), side * 0.145, 0.10, 0, 0, 0, Math.PI / 2);
        add(prim(new THREE.TorusGeometry(0.028, 0.009, 10, 20), accent, { emissive: accent, emissiveIntensity: 1.2, metalness: 0.2, roughness: 0.3 }), side * 0.168, 0.10, 0, 0, Math.PI / 2, 0);
      }
      break;
    }
    case 'cat-ears': {
      for (const side of [-1, 1]) {
        add(prim(new THREE.ConeGeometry(0.055, 0.12, 4), color, { metalness: 0.05, roughness: 0.7 }), side * 0.095, 0.29, 0, 0, Math.PI / 4, side * -0.18);
        add(prim(new THREE.ConeGeometry(0.03, 0.075, 4), accent, { metalness: 0.05, roughness: 0.7 }), side * 0.095, 0.282, 0.018, 0, Math.PI / 4, side * -0.18);
      }
      break;
    }
    case 'halo': {
      add(prim(new THREE.TorusGeometry(0.12, 0.012, 12, 40), color, { emissive: color, emissiveIntensity: 2.2, metalness: 0.2, roughness: 0.2 }), 0, 0.36, 0, Math.PI / 2, 0, 0);
      break;
    }
    case 'crown': {
      add(prim(new THREE.CylinderGeometry(0.095, 0.085, 0.055, 16, 1, true), color, { metalness: 0.9, roughness: 0.2, emissive: color, emissiveIntensity: 0.15 }), 0, 0.305, 0);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        add(prim(new THREE.ConeGeometry(0.02, 0.07, 6), color, { metalness: 0.9, roughness: 0.2 }), Math.sin(a) * 0.085, 0.36, Math.cos(a) * 0.085);
        add(prim(new THREE.SphereGeometry(0.012, 10, 8), accent, { emissive: accent, emissiveIntensity: 1.4 }), Math.sin(a) * 0.095, 0.315, Math.cos(a) * 0.095);
      }
      break;
    }
    case 'cap': {
      add(prim(new THREE.SphereGeometry(0.12, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), color, { roughness: 0.7, metalness: 0.05 }), 0, 0.22, 0);
      add(prim(new THREE.BoxGeometry(0.19, 0.012, 0.13), shadeHex(color, -0.15), { roughness: 0.7, metalness: 0.05 }), 0, 0.225, 0.145, 0.12, 0, 0);
      add(prim(new THREE.BoxGeometry(0.08, 0.02, 0.04), accent, { roughness: 0.6 }), 0, 0.242, 0.105);
      break;
    }
    case 'glasses': {
      for (const side of [-1, 1]) {
        const lens = add(prim(new THREE.TorusGeometry(0.038, 0.005, 8, 24), color, { metalness: 0.7, roughness: 0.25 }), side * 0.055, 0.12, 0.125);
        void lens;
        add(prim(new THREE.CircleGeometry(0.034, 20), accent, { opacity: 0.14, roughness: 0.1, metalness: 0.1 }), side * 0.055, 0.12, 0.122);
      }
      add(prim(new THREE.BoxGeometry(0.032, 0.006, 0.006), color), 0, 0.12, 0.125);
      break;
    }
    case 'sunglasses': {
      for (const side of [-1, 1]) {
        add(prim(new THREE.BoxGeometry(0.085, 0.05, 0.012), color, { metalness: 0.5, roughness: 0.15 }), side * 0.052, 0.12, 0.125, 0, side * 0.14, 0);
      }
      add(prim(new THREE.BoxGeometry(0.03, 0.01, 0.01), color), 0, 0.128, 0.13);
      break;
    }
    case 'face-mask': {
      add(prim(new THREE.BoxGeometry(0.14, 0.075, 0.045), color, { roughness: 0.65, metalness: 0.15 }), 0, 0.055, 0.11);
      add(prim(new THREE.BoxGeometry(0.125, 0.006, 0.05), accent), 0, 0.067, 0.112);
      break;
    }
    case 'earrings': {
      for (const side of [-1, 1]) {
        add(prim(new THREE.SphereGeometry(0.012, 12, 10), color, { metalness: 0.8, roughness: 0.2 }), side * 0.115, 0.045, 0.01);
        add(prim(new THREE.ConeGeometry(0.009, 0.035, 8), accent, { metalness: 0.6, roughness: 0.3 }), side * 0.115, 0.012, 0.01, Math.PI, 0, 0);
      }
      break;
    }
    case 'chain': case 'collar': {
      const r = id === 'collar' ? 0.07 : 0.085;
      add(prim(new THREE.TorusGeometry(r, id === 'collar' ? 0.014 : 0.007, 10, 32), color, { metalness: 0.8, roughness: 0.25 }), 0, 0.065, 0.005, Math.PI / 2, 0, 0);
      add(prim(new THREE.BoxGeometry(0.026, id === 'collar' ? 0.026 : 0.036, 0.012), accent, { metalness: 0.7, roughness: 0.2, emissive: accent, emissiveIntensity: 0.4 }), 0, 0.015, r + 0.01);
      break;
    }
    case 'scarf': {
      add(prim(new THREE.TorusGeometry(0.098, 0.038, 14, 26), color, { roughness: 0.85, metalness: 0.02 }), 0, 0.075, 0.01, Math.PI / 2, 0, 0);
      add(prim(new THREE.BoxGeometry(0.085, 0.25, 0.05), color, { roughness: 0.85, metalness: 0.02 }), 0.075, -0.055, 0.09, 0.1, 0, -0.12);
      add(prim(new THREE.BoxGeometry(0.09, 0.026, 0.054), accent), 0.086, -0.145, 0.092, 0.1, 0, -0.12);
      break;
    }
    case 'ribbon': {
      for (const side of [-1, 1]) {
        add(prim(new THREE.ConeGeometry(0.055, 0.1, 4), color, { roughness: 0.55, metalness: 0.1 }), side * 0.055, 0.02, 0.0, 0, 0, side * Math.PI / 2, 1, 1, 0.4);
      }
      add(prim(new THREE.SphereGeometry(0.024, 12, 10), shadeHex(color, 0.2)), 0, 0.02, 0.02);
      add(prim(new THREE.BoxGeometry(0.028, 0.11, 0.012), accent), 0, -0.045, 0.012, 0.15, 0, 0);
      break;
    }
    case 'wings': {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          add(
            prim(new THREE.ConeGeometry(0.035, 0.25 + i * 0.075, 4), color, { emissive: color, emissiveIntensity: 0.9, opacity: 0.55, roughness: 0.2, metalness: 0.2 }),
            side * (0.16 + i * 0.065), 0.10 + i * 0.07, -0.14, 0, 0, side * (-1.05 - i * 0.14), 1, 1, 0.22,
          );
        }
      }
      break;
    }
    case 'back-sword': {
      add(prim(new THREE.BoxGeometry(0.045, 0.72, 0.018), color, { metalness: 0.75, roughness: 0.25 }), 0.08, 0.04, -0.15, 0, 0, -0.5);
      add(prim(new THREE.BoxGeometry(0.16, 0.03, 0.045), accent, { metalness: 0.6, roughness: 0.3 }), 0.08 + 0.155, 0.24, -0.15, 0, 0, -0.5);
      add(prim(new THREE.CylinderGeometry(0.022, 0.022, 0.22, 12), '#2b2630', { roughness: 0.75 }), 0.08 - 0.105, -0.28, -0.15, 0, 0, -0.5);
      break;
    }
    case 'shoulder-pads': {
      for (const side of [-1, 1]) {
        add(prim(new THREE.SphereGeometry(0.105, 16, 12), color, { metalness: 0.5, roughness: 0.3 }), side * 0.235, 0.035, 0, 0, 0, side * 0.25, 1.15, 0.72, 1.0);
        add(prim(new THREE.TorusGeometry(0.068, 0.01, 8, 20), accent, { emissive: accent, emissiveIntensity: 0.7 }), side * 0.25, 0.012, 0, Math.PI / 2, 0, side * 0.25);
      }
      break;
    }
    case 'wristband': {
      add(prim(new THREE.TorusGeometry(0.045, 0.014, 10, 24), color, { roughness: 0.7 }), 0, 0, 0, Math.PI / 2, 0, 0);
      add(prim(new THREE.BoxGeometry(0.02, 0.028, 0.018), accent), 0.045, 0, 0);
      break;
    }
    case 'belt': {
      add(prim(new THREE.TorusGeometry(0.16, 0.025, 10, 32), color, { roughness: 0.65, metalness: 0.15 }), 0, 0.02, 0, Math.PI / 2, 0, 0, 1.1, 0.82, 1.0);
      add(prim(new THREE.BoxGeometry(0.075, 0.06, 0.025), accent, { metalness: 0.5, roughness: 0.3 }), 0, 0.02, 0.155);
      for (const side of [-1, 1]) add(prim(new THREE.BoxGeometry(0.075, 0.085, 0.05), shadeHex(color, 0.12), { roughness: 0.7 }), side * 0.145, 0.0, 0.08, 0, side * 0.5, 0);
      break;
    }
    case 'tail': {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.02, -0.12), new THREE.Vector3(0.10, -0.02, -0.28),
        new THREE.Vector3(0.24, 0.06, -0.36), new THREE.Vector3(0.30, 0.24, -0.32),
      ]);
      add(prim(new THREE.TubeGeometry(curve, 24, 0.036, 10, false), color, { roughness: 0.7, metalness: 0.05 }), 0, 0, 0);
      add(prim(new THREE.SphereGeometry(0.058, 14, 12), accent, { emissive: accent, emissiveIntensity: 0.5, roughness: 0.5 }), 0.30, 0.24, -0.32);
      break;
    }
    default: {
      add(prim(new THREE.SphereGeometry(0.06, 14, 12), color, { emissive: accent, emissiveIntensity: 0.3 }), 0, 0.05, 0);
    }
  }
  g.traverse((o: any) => { if (o.isMesh) { o.frustumCulled = false; } });
  return g;
}

function shadeHex(hex: string, t: number): string {
  const h = (hex || '#000000').replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(n)) return hex;
  const r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255;
  const mix = (v: number) => Math.round(t >= 0 ? v + (255 - v) * t : v * (1 + t));
  return `#${[mix(r), mix(gg), mix(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Base offset + anchor bone for each 3D accessory, in head/body local space. */
function accessoryBase(def: AccessoryDef, id: string): { bone: string; base: [number, number, number] } {
  switch (def.anchor) {
    case 'head': {
      if (id === 'halo') return { bone: 'head', base: [0, 0, 0] };
      if (id === 'headphones') return { bone: 'head', base: [0, 0.01, 0] };
      if (id === 'cap') return { bone: 'head', base: [0, 0.0, 0.01] };
      return { bone: 'head', base: [0, 0.0, 0] };
    }
    case 'face': return { bone: 'head', base: [0, 0.0, 0] };
    case 'ears': return { bone: 'head', base: [0, 0.01, 0] };
    case 'neck': return { bone: 'neck', base: [0, 0, 0] };
    case 'chest': return { bone: 'upperChest', base: [0, 0.08, 0.11] };
    case 'shoulders': return { bone: 'upperChest', base: [0, -0.11, 0] };
    case 'back': return { bone: 'upperChest', base: [0, -0.04, -0.02] };
    case 'waist': return { bone: 'hips', base: [0, 0.05, 0] };
    case 'hand': return { bone: 'rightHand', base: [0, 0.04, 0] };
  }
  return { bone: 'head', base: [0, 0, 0] };
}

type AccRuntime = {
  group: THREE.Group;
  sig: string;
  bone: string;
  base: [number, number, number];
  offset: [number, number, number];
  rot: number;
  scale: number;
  visible: boolean;
};

export class Renderer3D {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private stageGroup = new THREE.Group();
  private floorMesh: THREE.Mesh | null = null;
  private ambient = new THREE.AmbientLight('#dce6ff', 0.7);
  private hemi = new THREE.HemisphereLight('#ffffff', '#221522', 0.55);
  private key = new THREE.DirectionalLight('#ffe7d6', 2.2);
  private rim = new THREE.DirectionalLight('#ff2333', 1.6);
  private modelRoot = new THREE.Group();
  private vrm: VRM | null = null;
  private gltfScene: THREE.Object3D | null = null;
  private modelHeight = 1.65;
  private mixer: THREE.AnimationMixer | null = null;
  private vrmaAction: THREE.AnimationAction | null = null;
  private vrmaName = '';
  private vrmaDuration = 0;
  private skeletonHelper: THREE.SkeletonHelper | null = null;
  private lookTarget = new THREE.Object3D();
  private accessories = new Map<string, AccRuntime>();
  private disposed = false;
  private outlineBase = new WeakMap<THREE.Material, number>();
  private lastOutline: boolean | null = null;
  private tempPos = new THREE.Vector3();
  private tempQuat = new THREE.Quaternion();
  private tempQuat2 = new THREE.Quaternion();
  private modelInfo: ModelInfo | null = null;
  private meshRefs: THREE.Mesh[] = [];
  private genericRig: GenericRig | null = null;
  private loadedUrl = '';
  private loadingToken = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true, premultipliedAlpha: false });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(0x000000, 0);
    this.camera = new THREE.PerspectiveCamera(26, 16 / 9, 0.05, 60);
    this.camera.position.set(0, 0.95, 3.4);
    this.scene.add(this.stageGroup, this.modelRoot, this.ambient, this.hemi, this.key, this.rim, this.lookTarget);
    this.key.position.set(2.0, 3.2, 3.2);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    this.key.shadow.camera.near = 0.5; this.key.shadow.camera.far = 12;
    this.key.shadow.camera.left = -2.4; this.key.shadow.camera.right = 2.4; this.key.shadow.camera.top = 2.4; this.key.shadow.camera.bottom = -2.4;
    this.key.shadow.bias = -0.001;
    this.rim.position.set(-2.8, 2.4, -2.2);
    // Studio platform + neon ring.
    const floorMat = new THREE.MeshStandardMaterial({ color: '#12131b', roughness: 0.42, metalness: 0.55, transparent: true, opacity: 0.94 });
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.62, 0.055, 64), floorMat);
    floor.position.y = -0.028;
    floor.receiveShadow = true;
    this.floorMesh = floor;
    this.stageGroup.add(floor);
    const ringMat = new THREE.MeshStandardMaterial({ color: '#ff2333', emissive: '#ff2333', emissiveIntensity: 1.9, roughness: 0.25, metalness: 0.4 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.022, 12, 96), ringMat);
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.005;
    this.stageGroup.add(ring);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.008, 8, 80), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#a9c7ff', emissiveIntensity: 0.8 }));
    ring2.rotation.x = Math.PI / 2; ring2.position.y = 0.008;
    this.stageGroup.add(ring2);
  }

  getInfo(): ModelInfo | null { return this.modelInfo; }
  hasModel(): boolean { return Boolean(this.vrm || this.gltfScene); }
  setMeshVisible(index: number, visible: boolean) {
    const m = this.meshRefs[index];
    if (m) m.visible = visible;
  }
  currentVrma(): { name: string; duration: number } | null { return this.vrmaAction ? { name: this.vrmaName, duration: this.vrmaDuration } : null; }

  async loadModel(url: string, fileName = '', autoRig = false): Promise<ModelInfo> {
    const token = ++this.loadingToken;
    const ext = ((fileName || url.split('?')[0]).split('.').pop() || '').toLowerCase();
    const importFormat = ext === 'fbx' ? 'FBX' : ext === 'obj' ? 'OBJ' : ext === 'vrm' ? 'VRM' : 'glTF';
    if (ext === 'gif' || ext === 'bvh') {
      throw new Error(`${ext.toUpperCase()} is not a renderable avatar mesh. Import BVH in Animation Studio and use a VRM, glTF, GLB, FBX, OBJ or image avatar.`);
    }
    let gltf: any;
    try {
      if (ext === 'fbx') {
        const obj = await new FBXLoader().loadAsync(url);
        gltf = { scene: obj, userData: {}, animations: (obj as any).animations || [] };
      } else if (ext === 'obj') {
        const obj = await new OBJLoader().loadAsync(url);
        obj.traverse((child: any) => {
          if (child.isMesh && child.material) {
            const mat = new THREE.MeshStandardMaterial({ color: '#d4d7e4', roughness: 0.72, metalness: 0.05, side: THREE.DoubleSide });
            child.material = mat;
          }
        });
        gltf = { scene: obj, userData: {}, animations: [] };
      } else {
        const loader = new GLTFLoader();
        loader.register((parser) => new VRMLoaderPlugin(parser));
        gltf = await loader.loadAsync(url);
      }
    } catch (e: any) {
      throw new Error(`Could not load model. Check that the file is a valid VRM, glTF, GLB, FBX or OBJ file. ${e?.message || ''}`.trim());
    }
    if (token !== this.loadingToken || this.disposed) {
      try { disposeTree(gltf.scene); } catch { /* ignore */ }
      throw new Error('Model load was replaced by a newer request.');
    }
    this.unload();
    const vrm: VRM | null = gltf.userData?.vrm || null;
    const warnings: string[] = [];
    let info: ModelInfo;
    if (vrm) {
      // VRM 0.x faces the opposite way; rotate it to face the camera like VRM 1.0.
      let metaVersion: '0' | '1' = '1';
      try {
        metaVersion = (vrm.meta as any)?.metaVersion === '0' ? '0' : '1';
        if (metaVersion === '0') VRMUtils.rotateVRM0(vrm);
        VRMUtils.removeUnnecessaryVertices(gltf.scene);
        VRMUtils.combineSkeletons(gltf.scene);
        VRMUtils.combineMorphs(vrm);
      } catch (e: any) {
        warnings.push(`Model cleanup skipped: ${e?.message || 'non-fatal'}`);
      }
      vrm.scene.traverse((obj: any) => {
        obj.frustumCulled = false;
        if (obj.isMesh) {
          obj.castShadow = true; obj.receiveShadow = true;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (!mat) continue;
            if (typeof mat.outlineWidthFactor === 'number' && !this.outlineBase.has(mat)) this.outlineBase.set(mat, mat.outlineWidthFactor);
          }
        }
      });
      vrm.humanoid.resetNormalizedPose();
      vrm.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(vrm.scene);
      const size = box.getSize(new THREE.Vector3());
      this.modelHeight = clampNum(size.y || 1.65, 0.4, 4.5);
      this.vrm = vrm;
      this.gltfScene = vrm.scene;
      this.modelRoot.add(vrm.scene);
      // VRM expression list and humanoid info.
      const expMgr = vrm.expressionManager;
      const expressions = expMgr ? Object.keys(expMgr.expressionMap) : [];
      const customExpressions = expMgr ? Object.keys(expMgr.customExpressionMap || {}) : [];
      const bones = Object.keys(vrm.humanoid.humanBones || {});
      const missing = REQUIRED_BONES.filter((b) => !bones.includes(b));
      if (missing.length) warnings.push(`Missing humanoid bones: ${missing.join(', ')}. Some poses will not move those parts.`);
      if (!expMgr) warnings.push('This VRM has no expression manager; facial expressions cannot be applied.');
      const springCount = vrm.springBoneManager ? vrm.springBoneManager.joints.size : 0;
      let meshes = 0; const mats = new Set<THREE.Material>(); const meshNames: string[] = []; const materialNames = new Set<string>();
      this.meshRefs = [];
      vrm.scene.traverse((o: any) => {
        if (o.isMesh) {
          meshes++; this.meshRefs.push(o); meshNames.push(String(o.name || `Mesh ${meshes}`));
          const arr = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of arr) if (m) { mats.add(m); materialNames.add(String(m.name || 'Unnamed material')); }
        }
      });
      const meta: any = vrm.meta || {};
      const authors = metaVersion === '0' ? String(meta.author || 'Unknown') : (Array.isArray(meta.authors) ? meta.authors.join(', ') : String(meta.authors || 'Unknown'));
      info = {
        format: metaVersion === '0' ? 'VRM 0.x' : 'VRM 1.0',
        title: String(meta.title || meta.name || 'VRM avatar'),
        authors,
        version: String(meta.version || '1.0'),
        license: String(meta.licenseUrl || meta.otherLicenseUrl || (metaVersion === '0' ? meta.licenseName || 'See VRM meta' : 'See VRM meta')),
        metaVersion,
        humanoidBones: bones,
        missingBones: missing,
        expressions, customExpressions, meshes, materials: mats.size, meshNames, materialNames: [...materialNames], springBones: springCount, warnings, height: Math.round(this.modelHeight * 100) / 100,
      };
      // Skeleton helper
      try {
        const helper = new THREE.SkeletonHelper(vrm.scene);
        helper.visible = false;
        this.skeletonHelper = helper;
        this.modelRoot.add(helper);
      } catch { /* not all models expose a skeleton helper */ }
      // Store original spring settings.
      if (vrm.springBoneManager) {
        for (const joint of vrm.springBoneManager.joints) {
          springBase.set(joint, {
            stiffness: joint.settings.stiffness, gravityPower: joint.settings.gravityPower,
            dragForce: joint.settings.dragForce, hitRadius: joint.settings.hitRadius,
          });
        }
      }
      this.camera.fov = 26;
      this.camera.near = 0.05;
      this.camera.far = 60;
      this.camera.updateProjectionMatrix();
      this.lastOutline = null;
    } else {
      // Plain glTF / GLB / FBX / OBJ: display model. MODUS can add an approximate humanoid rig.
      const scene: THREE.Object3D = gltf.scene;
      this.modelRoot.position.set(0, 0, 0); this.modelRoot.rotation.set(0, 0, 0); this.modelRoot.scale.setScalar(1);
      this.modelRoot.add(scene);
      scene.updateMatrixWorld(true);
      let box = new THREE.Box3().setFromObject(scene);
      let size = box.getSize(new THREE.Vector3());
      if (size.y > 0.01) scene.position.y -= box.min.y;
      // FBX files often use centimeters. Fit unusually large or tiny imports to a human scale.
      if (size.y > 4 || (size.y > 0 && size.y < 0.35)) {
        const factor = 1.65 / Math.max(0.0001, size.y);
        scene.scale.multiplyScalar(factor);
        scene.position.multiplyScalar(factor);
        scene.position.y = 0;
        scene.updateMatrixWorld(true);
        box = new THREE.Box3().setFromObject(scene);
        size = box.getSize(new THREE.Vector3());
      }
      this.gltfScene = scene;
      this.modelHeight = clampNum(size.y || 1.65, 0.3, 6);
      scene.traverse((obj: any) => { if (obj.isMesh) { obj.castShadow = true; obj.receiveShadow = true; } });
      let existingSkinned = false;
      scene.traverse((o: any) => { if (o.isSkinnedMesh) existingSkinned = true; });
      let autoRigged = false;
      const missingRig = ['humanoid bones', 'facial rig', 'hand rig'].slice();
      if (autoRig && !existingSkinned) {
        try {
          const built = this.buildGenericRig(scene);
          if (built) {
            autoRigged = true;
            warnings.push('Automatic 3D rig: MODUS created an approximate humanoid skeleton and distance-based skin weights from the mesh position. It is not a VRM rig. Check the motion on the stage and expect rough bends on non-human or A-pose models.');
          }
        } catch (e: any) {
          warnings.push(`Automatic 3D rig failed: ${e?.message || 'unsupported geometry'}. The model still displays without a rig.`);
        }
      }
      if (existingSkinned) {
        warnings.push('This model already has a skeleton. MODUS displays it but does not retarget VRM humanoid poses to unknown bone names. Use a VRM file for full humanoid pose and tracking control.');
        try {
          const helper = new THREE.SkeletonHelper(scene);
          helper.visible = false;
          this.skeletonHelper = helper;
          this.modelRoot.add(helper);
        } catch { /* optional helper */ }
      }
      let meshes = 0; const mats = new Set<THREE.Material>(); const meshNames: string[] = []; const materialNames = new Set<string>();
      this.meshRefs = [];
      scene.traverse((o: any) => {
        if (o.isMesh) {
          meshes++; this.meshRefs.push(o); meshNames.push(String(o.name || `Mesh ${meshes}`));
          const arr = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of arr) if (m) { mats.add(m); materialNames.add(String(m.name || 'Unnamed material')); }
        }
      });
      const rigBones = this.genericRig ? Object.keys(this.genericRig.bones) : [];
      if (autoRigged) {
        warnings.push('Facial rig and blendshapes are not generated for arbitrary 3D meshes. Face and hand tracking still move the stage avatar through head, arm, leg, spine and bounce bones.');
      } else if (!existingSkinned) {
        warnings.push(`${importFormat} import has no humanoid rig. Use “Auto-rig 3D” in the Importer to generate an approximate skeleton, or use a VRM model for full face, hand and body tracking.`);
      }
      info = {
        format: importFormat, title: `Imported ${importFormat} model`, authors: 'See asset file', version: '', license: 'Check the asset license',
        metaVersion: 'gltf', humanoidBones: rigBones, missingBones: autoRigged ? [] : REQUIRED_BONES, expressions: [], customExpressions: [],
        meshes, materials: mats.size, meshNames, materialNames: [...materialNames], springBones: 0, warnings, height: Math.round(this.modelHeight * 100) / 100,
        hasSkeleton: existingSkinned || autoRigged, autoRigged, missingRig: autoRigged ? ['facial blendshapes', 'hand finger tracking'] : missingRig,
      };
    }
    this.loadedUrl = url;
    this.modelInfo = info;
    if (this.vrm) this.vrm.update(0.001);
    this.modelRoot.updateMatrixWorld(true);
    return info;
  }

  /** Build an approximate humanoid skeleton and skin weights for an unrigged mesh. */
  private buildGenericRig(scene: THREE.Object3D): boolean {
    const H = clampNum(this.modelHeight, 0.4, 6);
    type Def = { name: string; parent: string | null; x: number; y: number; z: number };
    const F = H;
    const defs: Def[] = [
      { name: 'hips', parent: null, x: 0, y: 0.50 * F, z: 0 },
      { name: 'spine', parent: 'hips', x: 0, y: 0.59 * F, z: 0 },
      { name: 'chest', parent: 'spine', x: 0, y: 0.69 * F, z: 0 },
      { name: 'neck', parent: 'chest', x: 0, y: 0.80 * F, z: 0 },
      { name: 'head', parent: 'neck', x: 0, y: 0.86 * F, z: 0 },
    ];
    for (const side of [1, -1] as const) {
      const p = side > 0 ? 'left' : 'right';
      const X = (v: number) => v * F * side;
      defs.push(
        { name: `${p}Shoulder`, parent: 'chest', x: X(0.055), y: 0.78 * F, z: 0 },
        { name: `${p}UpperArm`, parent: `${p}Shoulder`, x: X(0.145), y: 0.765 * F, z: 0 },
        { name: `${p}LowerArm`, parent: `${p}UpperArm`, x: X(0.235), y: 0.64 * F, z: 0 },
        { name: `${p}Hand`, parent: `${p}LowerArm`, x: X(0.285), y: 0.515 * F, z: 0 },
        { name: `${p}Thumb`, parent: `${p}Hand`, x: X(0.265), y: 0.465 * F, z: 0.02 * F },
        { name: `${p}Index`, parent: `${p}Hand`, x: X(0.30), y: 0.445 * F, z: 0.01 * F },
        { name: `${p}Middle`, parent: `${p}Hand`, x: X(0.305), y: 0.435 * F, z: 0 },
        { name: `${p}Ring`, parent: `${p}Hand`, x: X(0.305), y: 0.445 * F, z: -0.01 * F },
        { name: `${p}Little`, parent: `${p}Hand`, x: X(0.30), y: 0.458 * F, z: -0.018 * F },
        { name: `${p}UpperLeg`, parent: 'hips', x: X(0.085), y: 0.48 * F, z: 0 },
        { name: `${p}LowerLeg`, parent: `${p}UpperLeg`, x: X(0.09), y: 0.265 * F, z: 0 },
        { name: `${p}Foot`, parent: `${p}LowerLeg`, x: X(0.09), y: 0.045 * F, z: 0.03 * F },
      );
    }
    const world = new Map<string, THREE.Vector3>();
    for (const d of defs) world.set(d.name, new THREE.Vector3(d.x, d.y, d.z));
    const bones: Record<string, THREE.Bone> = {};
    for (const d of defs) {
      const bone = new THREE.Bone();
      bone.name = d.name;
      const pw = d.parent ? world.get(d.parent)! : new THREE.Vector3(0, 0, 0);
      bone.position.set(d.x - pw.x, d.y - pw.y, d.z - pw.z);
      bones[d.name] = bone;
    }
    for (const d of defs) if (d.parent) bones[d.parent].add(bones[d.name]);
    const root = new THREE.Group();
    root.name = 'MODUS_AutoRig';
    root.add(bones.hips);
    scene.add(root);
    scene.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(defs.map((d) => bones[d.name]));
    const boneWorld = defs.map((d) => world.get(d.name)!);
    const sources: THREE.Mesh[] = [];
    scene.traverse((o: any) => { if (o.isMesh && !o.isSkinnedMesh) sources.push(o as THREE.Mesh); });
    if (!sources.length) { scene.remove(root); return false; }
    const invScene = new THREE.Matrix4().copy(scene.matrixWorld).invert();
    const rel = new THREE.Matrix4();
    const v = new THREE.Vector3();
    for (const mesh of sources) {
      const geo = mesh.geometry;
      const pos = geo?.attributes?.position;
      if (!pos || pos.count < 3) continue;
      mesh.updateWorldMatrix(true, false);
      rel.copy(invScene).multiply(mesh.matrixWorld);
      const baked = geo.clone();
      baked.applyMatrix4(rel);
      const bpos = baked.attributes.position as THREE.BufferAttribute;
      const skinIndex = new Uint16Array(bpos.count * 4);
      const skinWeight = new Float32Array(bpos.count * 4);
      for (let i = 0; i < bpos.count; i++) {
        v.fromBufferAttribute(bpos, i);
        let b1 = 0, b2 = 0, best1 = Infinity, best2 = Infinity;
        for (let b = 0; b < boneWorld.length; b++) {
          const bw = boneWorld[b];
          const dx = v.x - bw.x, dy = v.y - bw.y, dz = v.z - bw.z;
          const d = dx * dx + dy * dy + dz * dz;
          if (d < best1) { best2 = best1; b2 = b1; best1 = d; b1 = b; }
          else if (d < best2) { best2 = d; b2 = b; }
        }
        const w1 = 1 / (Math.pow(best1, 1.4) + 1e-6);
        const w2 = 1 / (Math.pow(best2, 1.4) + 1e-6);
        const sum = w1 + w2 || 1;
        skinIndex[i * 4] = b1; skinWeight[i * 4] = w1 / sum;
        skinIndex[i * 4 + 1] = b2; skinWeight[i * 4 + 1] = w2 / sum;
      }
      baked.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
      baked.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
      const skinned = new THREE.SkinnedMesh(baked, mesh.material as THREE.Material);
      skinned.name = `${mesh.name || 'Mesh'}_MODUS_AutoRig`;
      skinned.castShadow = true; skinned.receiveShadow = true;
      skinned.frustumCulled = false;
      scene.add(skinned);
      scene.updateMatrixWorld(true);
      skinned.bind(skeleton);
      mesh.visible = false;
    }
    const rest = defs.map((d) => ({ bone: bones[d.name], pos: bones[d.name].position.clone(), quat: bones[d.name].quaternion.clone() }));
    this.genericRig = { root, bones, rest, height: H };
    try {
      const helper = new THREE.SkeletonHelper(scene);
      helper.visible = false;
      this.skeletonHelper = helper;
      this.modelRoot.add(helper);
    } catch { /* optional helper */ }
    return true;
  }

  private applyGenericPose(state: Render3DState) {
    const rig = this.genericRig;
    if (!rig) return;
    for (const r of rig.rest) { r.bone.position.copy(r.pos); r.bone.quaternion.copy(r.quat); }
    const D = Math.PI / 180;
    const pose = state.pose;
    const b = state.body;
    const limbs = state.bodyLimbs || { arms: true, torso: true, legs: true };
    const bDrive = Boolean(b?.detected);
    const armDrive = bDrive && limbs.arms;
    const torsoDrive = bDrive && limbs.torso;
    const legDrive = bDrive && limbs.legs;
    const face = state.face;
    const yaw = face?.detected ? face.yaw : 0, pitch = face?.detected ? face.pitch : 0, roll = face?.detected ? face.roll : 0;
    const leftA = armDrive && b ? b.armL.raise : pose.arms[2];
    const leftF = armDrive && b ? b.armL.raise + b.armL.bend : pose.arms[3];
    const rightA = armDrive && b ? b.armR.raise : pose.arms[0];
    const rightF = armDrive && b ? b.armR.raise + b.armR.bend : pose.arms[1];
    const aOff = state.anim?.armOffset;
    const lA = clampNum(leftA + (aOff?.[0] || 0), -95, 185), lF = clampNum(leftF + (aOff?.[0] || 0), -110, 205);
    const rA = clampNum(rightA + (aOff?.[1] || 0), -95, 185), rF = clampNum(rightF + (aOff?.[1] || 0), -110, 205);
    const B = rig.bones;
    B.leftUpperArm.rotation.z = (lA - 12) * D * 0.9;
    B.rightUpperArm.rotation.z = -(rA - 12) * D * 0.9;
    B.leftLowerArm.rotation.z = (lF - lA) * D * 0.8;
    B.rightLowerArm.rotation.z = -(rF - rA) * D * 0.8;
    B.leftShoulder.rotation.z = clampNum((lA - 95) * 0.08, -8, 10) * D;
    B.rightShoulder.rotation.z = -clampNum((rA - 95) * 0.08, -8, 10) * D;
    const lean = pose.lean + (torsoDrive && b ? b.lean * 22 : 0);
    const twist = torsoDrive && b ? b.bodyYaw * 20 : 0;
    B.spine.rotation.set(0, twist * D * 0.4, -lean * D * 0.5);
    B.chest.rotation.set(0, twist * D * 0.3, -lean * D * 0.35);
    B.neck.rotation.set(-pitch * 7 * D, yaw * 10 * D, -(pose.headTilt * 0.35 + roll * 5) * D);
    B.head.rotation.set(-pitch * 13 * D, yaw * 18 * D, -((pose.headTilt * 0.65) + roll * 10) * D);
    // Legs: seated pose, bounce, walk/run swing and tracked lift.
    const legs = pose.legs || 0;
    const sit = pose.bodyY > 12 || legs > 0;
    const lSwing = state.anim?.legL || 0, rSwing = state.anim?.legR || 0;
    B.leftUpperLeg.rotation.x = -(lSwing + (legDrive && b ? -clampNum(b.legL.lift, -0.6, 1) * 42 : 0) + (sit ? 68 : 0)) * D;
    B.rightUpperLeg.rotation.x = -(rSwing + (legDrive && b ? -clampNum(b.legR.lift, -0.6, 1) * 42 : 0) + (sit ? 68 : 0)) * D;
    B.leftLowerLeg.rotation.x = ((sit ? 76 : 0) + (legDrive && b ? clamp01(b.legL.bend) * 70 : 0) + (state.anim?.legL ? Math.max(0, -(state.anim.legL)) * 0.8 : 0)) * D;
    B.rightLowerLeg.rotation.x = ((sit ? 76 : 0) + (legDrive && b ? clamp01(b.legR.bend) * 70 : 0) + (state.anim?.legR ? Math.max(0, -(state.anim.legR)) * 0.8 : 0)) * D;
    // Root motion: hip shift, height, sit drop and bounce.
    const hips = B.hips;
    const bodyY = clampNum(pose.bodyY, -12, 36);
    hips.position.x = (torsoDrive && b ? b.centerX * 0.14 * rig.height : 0);
    hips.position.y -= (sit ? 0.16 * rig.height : 0) + bodyY * 0.0028 * rig.height + (legDrive && b ? b.centerY * 0.12 * rig.height : 0);
    hips.position.y += (state.anim?.bounce || 0) * 0.11 * rig.height;
    hips.position.z = torsoDrive && b ? (b.scale - 1) * 0.15 : 0;
    if (torsoDrive && b) B.spine.rotation.x = b.lean * 5 * D;
  }

  unload() {
    if (this.vrmaAction) { try { this.vrmaAction.stop(); } catch { /* ignore */ } }
    this.genericRig = null;
    this.mixer = null; this.vrmaAction = null; this.vrmaName = ''; this.vrmaDuration = 0;
    for (const [, rt] of this.accessories) { try { this.modelRoot.remove(rt.group); disposeTree(rt.group); } catch { /* ignore */ } }
    this.accessories.clear();
    if (this.skeletonHelper) { try { this.modelRoot.remove(this.skeletonHelper); } catch { /* ignore */ } this.skeletonHelper = null; }
    if (this.vrm) {
      try { this.modelRoot.remove(this.vrm.scene); } catch { /* ignore */ }
      try { VRMUtils.deepDispose(this.vrm.scene); } catch { try { disposeTree(this.vrm.scene); } catch { /* ignore */ } }
      this.vrm = null;
    } else if (this.gltfScene) {
      try { this.modelRoot.remove(this.gltfScene); } catch { /* ignore */ }
      try { disposeTree(this.gltfScene); } catch { /* ignore */ }
    }
    this.gltfScene = null;
    this.modelInfo = null;
    this.meshRefs = [];
    this.loadedUrl = '';
    this.outlineBase = new WeakMap();
    this.lastOutline = null;
  }

  async loadVrma(url: string, name = 'VRMA animation'): Promise<VrmaInfo> {
    if (!this.vrm) throw new Error('Load a VRM model first. VRMA animations retarget only to VRM humanoid rigs.');
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMAnimationLoaderPlugin(parser));
    const gltf: any = await loader.loadAsync(url);
    const anim = gltf.userData?.vrmAnimations?.[0];
    if (!anim) throw new Error('No VRM Animation (VRMC_vrm_animation) data was found in this file.');
    const clip = createVRMAnimationClip(anim, this.vrm);
    if (this.vrmaAction) { try { this.vrmaAction.stop(); } catch { /* ignore */ } }
    const mixer = new THREE.AnimationMixer(this.vrm.scene);
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = false;
    action.play();
    this.mixer = mixer;
    this.vrmaAction = action;
    this.vrmaName = name;
    this.vrmaDuration = clip.duration;
    return { name, duration: Math.round(clip.duration * 100) / 100, tracks: clip.tracks.length };
  }

  stopVrma() {
    if (this.vrmaAction) { try { this.vrmaAction.stop(); } catch { /* ignore */ } }
    this.mixer = null; this.vrmaAction = null; this.vrmaName = ''; this.vrmaDuration = 0;
    if (this.vrm) this.vrm.humanoid.resetNormalizedPose();
  }

  setVrmaSpeed(speed: number, playing: boolean) {
    if (!this.vrmaAction) return;
    this.vrmaAction.enabled = playing;
    this.vrmaAction.paused = !playing;
    this.vrmaAction.timeScale = speed;
  }

  private syncAccessories(state: Render3DState, headQuat: THREE.Quaternion, bodyQuat: THREE.Quaternion) {
    if (!this.vrm) return;
    const wanted = new Map(state.accessories.map((a) => [a.id, a]));
    for (const [id, rt] of this.accessories) {
      if (!wanted.has(id)) {
        try { this.modelRoot.remove(rt.group); disposeTree(rt.group); } catch { /* ignore */ }
        this.accessories.delete(id);
      }
    }
    for (const acc of state.accessories) {
      const def = ACCESSORY_BY_ID[acc.accessoryId];
      if (!def) continue;
      const color = acc.color || def.color;
      const sig = `${acc.accessoryId}|${color}`;
      let rt = this.accessories.get(acc.id);
      if (!rt || rt.sig !== sig) {
        if (rt) { try { this.modelRoot.remove(rt.group); disposeTree(rt.group); } catch { /* ignore */ } }
        const anchor = accessoryBase(def, acc.accessoryId);
        const group = buildAccessoryObject(acc.accessoryId, color, def.accent || '#ff2333');
        this.modelRoot.add(group);
        rt = {
          group, sig, bone: anchor.bone, base: anchor.base,
          offset: [acc.offsetX, acc.offsetY, acc.offsetZ],
          rot: acc.rotation, scale: acc.scale, visible: acc.visible,
        };
        this.accessories.set(acc.id, rt);
      }
      rt.offset = [acc.offsetX, acc.offsetY, acc.offsetZ];
      rt.rot = acc.rotation;
      rt.scale = acc.scale;
      rt.visible = acc.visible;
      rt.group.visible = acc.visible;
      if (!acc.visible) continue;

      // Resolve bone position in avatarRoot local space.
      let boneName = rt.bone;
      let bone = this.vrm.humanoid.getRawBoneNode(boneName as VRMHumanBoneName);
      if (!bone) {
        const fallback = boneName === 'upperChest' ? 'chest' : boneName === 'neck' ? 'head' : boneName === 'rightHand' ? 'rightUpperArm' : 'hips';
        bone = this.vrm.humanoid.getRawBoneNode(fallback as VRMHumanBoneName);
      }
      if (!bone) continue;
      bone.getWorldPosition(this.tempPos);
      this.modelRoot.worldToLocal(this.tempPos);
      const useHead = rt.bone === 'head' || rt.bone === 'neck';
      const quat = useHead ? headQuat : bodyQuat;
      const localOffset = new THREE.Vector3(rt.base[0], rt.base[1], rt.base[2]);
      // Model height scale for head accessories (normalized rig is roughly in meters; keep base+user offset).
      localOffset.add(new THREE.Vector3(rt.offset[0] * 0.0025, rt.offset[1] * 0.0025, rt.offset[2] * 0.0025));
      localOffset.applyQuaternion(quat);
      rt.group.position.copy(this.tempPos).add(localOffset);
      rt.group.quaternion.copy(quat).multiply(this.tempQuat2.setFromEuler(new THREE.Euler(0, 0, rt.rot * DEG, 'XYZ')));
      rt.group.scale.setScalar(rt.scale);
    }
  }

  private applyPhysics(state: Render3DState) {
    if (!this.vrm?.springBoneManager) return;
    for (const joint of this.vrm.springBoneManager.joints) {
      const base = springBase.get(joint);
      if (!base) continue;
      if (state.physics.enabled) {
        joint.settings.stiffness = base.stiffness * clampNum(state.physics.stiffness, 0.1, 1.6);
        joint.settings.gravityPower = base.gravityPower * clampNum(state.physics.gravity, 0, 1.5) * 1.3;
        joint.settings.dragForce = clamp01(base.dragForce + (state.physics.damping - 0.55) * 0.7);
        joint.settings.hitRadius = base.hitRadius;
      } else {
        // Rigid: high stiffness and no gravity so spring bones hold the rest pose.
        joint.settings.stiffness = base.stiffness > 0 ? base.stiffness * 8 : 8;
        joint.settings.gravityPower = 0;
        joint.settings.dragForce = 0.95;
      }
    }
  }

  private applyExpressions(vrm: VRM, p: ExpressionParams, face: FaceState | null, custom?: Record<string, number>) {
    const mgr = vrm.expressionManager;
    if (!mgr) return;
    mgr.resetValues();
    const set = (name: string, v: number) => { if (mgr.getExpression(name)) mgr.setValue(name, clamp01(v)); };
    // p.eyeOpen is already composed with live eyelid openness. Use only the left/right
    // difference here to keep asymmetric winks without multiplying the eye closure twice.
    const maxEye = face?.detected ? Math.max(face.eyeOpenL, face.eyeOpenR, 0.08) : 1;
    const ratioL = face?.detected ? clamp01(face.eyeOpenL / maxEye) : 1;
    const ratioR = face?.detected ? clamp01(face.eyeOpenR / maxEye) : 1;
    set('blinkLeft', clamp01(1 - p.eyeOpen * (ratioL < 0.98 ? Math.max(0.18, ratioL) : 1)));
    set('blinkRight', clamp01(1 - p.eyeOpen * (ratioR < 0.98 ? Math.max(0.18, ratioR) : 1)));
    // Preset impressions from our expression parameters:
    const happy = clamp01(Math.max(0, p.mouthSmile) * 0.85 + p.eyeSmile * 0.45);
    const angry = clamp01(Math.max(0, -p.browAngle) * 0.9 + Math.max(0, -p.mouthSmile) * 0.3);
    const sad = clamp01(Math.max(0, p.browAngle) * 0.7 + Math.max(0, -p.mouthSmile) * 0.55 + p.tear * 0.35);
    const surprised = clamp01(p.browUp * 0.75 + (p.sparkle > 0.75 ? 0.2 : 0));
    const relaxed = clamp01(p.eyeSmile * 0.35);
    // Blend impression presets; multiple presets can be active at once in VRM.
    set('happy', happy); set('angry', angry); set('sad', sad); set('surprised', surprised); set('relaxed', relaxed);
    // Mouth shapes: jaw open to aa/oh, roundness to oh/ou, wide to ih/ee.
    const mo = clamp01(p.mouthOpen), round = clamp01(p.mouthRound), wide = clamp01(p.eyeSmile * 0.7 + Math.max(0, p.mouthSmile) * 0.35);
    set('aa', mo * (1 - round) * 0.95);
    set('oh', mo * round * 0.95);
    set('ih', mo * wide * 0.5);
    set('ee', wide * 0.3 * (1 - mo));
    set('ou', round * 0.35 * (1 - mo));
    if (custom) {
      for (const [name, w] of Object.entries(custom)) {
        if (typeof w === 'number') set(name, w);
      }
    }
  }

  private applyPose(vrm: VRM, state: Render3DState) {
    const humanoid = vrm.humanoid;
    humanoid.resetNormalizedPose();
    const bone = (name: VRMHumanBoneName) => humanoid.getNormalizedBoneNode(name);
    const setRot = (name: VRMHumanBoneName, x: number, y: number, z: number) => {
      const n = bone(name);
      if (n) n.rotation.set(x * DEG, y * DEG, z * DEG, 'XYZ');
    };
    const face = state.face;
    const p = state.expression;
    const pose = state.pose;
    const yaw = face?.detected ? face.yaw : 0;
    const pitch = face?.detected ? face.pitch : 0;
    const roll = face?.detected ? face.roll : 0;
    const b = state.body;
    const limbs = state.bodyLimbs || { arms: true, torso: true, legs: true };
    const bodyDrive = Boolean(b?.detected) && limbs.torso;
    const armDrive = Boolean(b?.detected) && limbs.arms;
    const legDrive = Boolean(b?.detected) && limbs.legs;

    // Hips: sitting, crouch/bodyY, bounce, and tracked body shift.
    const hips = bone('hips');
    const restHips = humanoid.normalizedRestPose.hips?.position || [0, 0, 0];
    const sit = pose.bodyY > 12 || (pose.legs || 0) > 0;
    const sitDrop = sit ? -0.22 : 0;
    const bodyY = clampNum(pose.bodyY, -12, 36);
    const bounce = state.anim?.bounce || 0;
    if (hips) {
      hips.position.set(
        restHips[0] + (bodyDrive && b ? b.centerX * 0.18 : 0),
        restHips[1] + sitDrop - bodyY * 0.0035 + bounce * 0.28,
        restHips[2] + (bodyDrive && b ? (b.scale - 1) * 0.2 : 0),
      );
    }
    // Spine: lean from pose and live body tracking.
    const lean = pose.lean + (bodyDrive && b ? b.lean * 24 : 0);
    const bodyYaw = bodyDrive && b ? b.bodyYaw * 24 : 0;
    setRot('spine', 0, bodyYaw * 0.35, lean * 0.45);
    setRot('chest', 0, bodyYaw * 0.3, lean * 0.35);
    setRot('upperChest', 0, bodyYaw * 0.15, lean * 0.15);

    // Head / neck tracking.
    const headX = -(pitch * 20 + (pose.bodyY > 23 && sit ? 6 : 0));
    const headY = yaw * 30;
    const headZ = -((pose.headTilt + roll * 16));
    setRot('neck', headX * 0.32, headY * 0.32, headZ * 0.32);
    setRot('head', headX * 0.68, headY * 0.68, headZ * 0.68);

    // Arms. 2D screen-right arm maps to the avatar's normalized left arm (+X side).
    let leftA: number, leftF: number, rightA: number, rightF: number;
    if (armDrive && b) {
      rightA = b.armR.raise; rightF = b.armR.raise + b.armR.bend;
      leftA = b.armL.raise; leftF = b.armL.raise + b.armL.bend;
    } else {
      leftA = pose.arms[2]; leftF = pose.arms[3];
      rightA = pose.arms[0]; rightF = pose.arms[1];
    }
    const aOff = state.anim?.armOffset;
    if (aOff) { leftA += aOff[0]; leftF += aOff[0]; rightA += aOff[1]; rightF += aOff[1]; }
    // Clamp arm angles to a natural range.
    leftA = clampNum(leftA, -95, 185); leftF = clampNum(leftF, -110, 205);
    rightA = clampNum(rightA, -95, 185); rightF = clampNum(rightF, -110, 205);
    // Normalized left arm points +X at rest. Angle is measured from straight down, outward positive.
    setRot('leftUpperArm', 0, 0, leftA - 90);
    setRot('leftLowerArm', 0, 0, leftF - leftA);
    setRot('rightUpperArm', 0, 0, -(rightA - 90));
    setRot('rightLowerArm', 0, 0, -(rightF - rightA));
    // Raise shoulders slightly with high arms.
    setRot('leftShoulder', 0, 0, clampNum((leftA - 95) * 0.08, -8, 10));
    setRot('rightShoulder', 0, 0, -clampNum((rightA - 95) * 0.08, -8, 10));

    // Legs: seated and procedural walk/run swing.
    const legs = pose.legs || 0;
    const legSwingL = state.anim?.legL || 0;
    const legSwingR = state.anim?.legR || 0;
    let ulL = legSwingL, ulR = legSwingR, llL = Math.max(0, -legSwingL) * 0.8, llR = Math.max(0, -legSwingR) * 0.8;
    let zL = 0, zR = 0;
    if (sit) {
      ulL = -78 + legSwingL * 0.3; ulR = -78 + legSwingR * 0.3;
      llL = legs === 2 ? 106 : 86; llR = legs === 2 ? 106 : 86;
      if (legs === 3) { ulR = -96; llR = 70; zR = 8; } // one leg crossed
      if (legs === 2) { zL = 16; zR = -16; } // cross-legged
    } else if (legDrive && b) {
      // Single-webcam pose adds leg lift and knee bend to the 3D humanoid rig.
      ulL += -clampNum(b.legL.lift, -0.6, 1) * 52;
      ulR += -clampNum(b.legR.lift, -0.6, 1) * 52;
      llL = Math.max(llL, clamp01(b.legL.bend) * 85);
      llR = Math.max(llR, clamp01(b.legR.bend) * 85);
    }
    setRot('leftUpperLeg', ulL, 0, zL);
    setRot('rightUpperLeg', ulR, 0, zR);
    setRot('leftLowerLeg', llL, 0, 0);
    setRot('rightLowerLeg', llR, 0, 0);
    setRot('leftFoot', sit ? -8 : 0, 0, 0);
    setRot('rightFoot', sit ? -8 : 0, 0, 0);
  }

  draw(state: Render3DState) {
    if (this.disposed) return;
    const canvas = this.canvas;
    const W = canvas.width, H = canvas.height;
    if (this.renderer.domElement.width !== W || this.renderer.domElement.height !== H) {
      this.renderer.setSize(W, H, false);
      this.camera.aspect = W / Math.max(1, H);
      this.camera.updateProjectionMatrix();
    }
    const dt = clampNum(state.dt, 0.001, 0.05);
    const sceneCfg = state.scene;
    const bgMode: BackgroundMode | 'transparent' = state.backgroundOverride === 'transparent'
      ? 'transparent'
      : state.backgroundOverride === 'green' ? 'green' : sceneCfg.background;

    // Background and stage visibility.
    if (bgMode === 'transparent') {
      this.scene.background = null;
      this.renderer.setClearColor(0x000000, 0);
      this.stageGroup.visible = false;
    } else if (bgMode === 'green') {
      this.scene.background = null;
      this.renderer.setClearColor(0x00c853, 1);
      this.stageGroup.visible = false;
    } else {
      this.scene.background = gradientBackground(bgMode, sceneCfg.bgColor);
      this.renderer.setClearColor(0x000000, 1);
      this.stageGroup.visible = sceneCfg.floor;
    }
    this.renderer.shadowMap.enabled = sceneCfg.shadows && bgMode !== 'transparent' && bgMode !== 'green';
    this.ambient.intensity = sceneCfg.ambient * 0.85;
    this.hemi.intensity = 0.35 + sceneCfg.ambient * 0.3;
    this.key.intensity = sceneCfg.keyLight * 2.2;
    this.key.color.set(sceneCfg.keyColor);
    this.rim.intensity = sceneCfg.rimLight * 2.2;
    this.rim.color.set(sceneCfg.rimColor);
    this.key.castShadow = this.renderer.shadowMap.enabled;

    // Avatar placement (applies to both the VRM scene and attached accessories).
    const placement = state.placement;
    this.modelRoot.position.set(placement.x * 0.85, placement.y * 0.45, 0);
    this.modelRoot.rotation.y = placement.rotY * DEG;
    this.modelRoot.scale.setScalar(placement.scale);
    // Camera.
    const zoom = clampNum(state.camera.zoom, 0.4, 2.5);
    const baseDist = 3.3 * (this.modelHeight / 1.65);
    const distance = baseDist / zoom;
    const orbY = state.camera.orbitY * DEG;
    const orbX = clampNum(state.camera.orbitX, -35, 55) * DEG;
    const target = new THREE.Vector3(state.camera.panX * 0.7, state.camera.targetY * (this.modelHeight / 1.65) + state.camera.panY * 0.5, 0);
    this.camera.fov = 26;
    this.camera.position.set(
      target.x + Math.sin(orbY) * Math.cos(orbX) * distance,
      target.y + Math.sin(orbX) * distance,
      target.z + Math.cos(orbY) * Math.cos(orbX) * distance,
    );
    this.camera.lookAt(target);
    this.camera.updateProjectionMatrix();

    // Outline toggle for MToon materials.
    if (this.lastOutline !== sceneCfg.outline) {
      this.lastOutline = sceneCfg.outline;
      if (this.vrm) {
        this.vrm.scene.traverse((obj: any) => {
          const mats = obj.isMesh ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
          for (const mat of mats) {
            if (!mat) continue;
            const base = this.outlineBase.get(mat);
            if (typeof base === 'number' && 'outlineWidthFactor' in mat) {
              (mat as any).outlineWidthFactor = sceneCfg.outline ? base : 0;
            }
          }
        });
      }
    }

    const headQuat = quatFromEulerDeg(-(state.face?.detected ? state.face.pitch * 14 : 0), state.face?.detected ? state.face.yaw * 20 : 0, -(state.pose.headTilt + (state.face?.detected ? state.face.roll * 12 : 0)));
    const bodyQuat = quatFromEulerDeg(0, 0, -(state.pose.lean * 0.5));

    if (this.vrm) {
      const vrm = this.vrm;
      if (this.skeletonHelper) this.skeletonHelper.visible = Boolean(state.showSkeleton);
      this.applyPhysics(state);
      if (this.vrmaAction && this.mixer) {
        // VRMA drives humanoid + expression tracks. Manual pose is off while VRMA plays.
        this.mixer.update(dt);
        vrm.update(dt);
        this.modelRoot.updateMatrixWorld(true);
        // Expression overlay: only blink + tracking mouth adds on top; VRMA expression tracks are left intact if no face.
        if (state.face?.detected && vrm.expressionManager) {
          const mgr = vrm.expressionManager;
          mgr.setValue('blinkLeft', clamp01(1 - state.expression.eyeOpen * state.face.eyeOpenL));
          mgr.setValue('blinkRight', clamp01(1 - state.expression.eyeOpen * state.face.eyeOpenR));
          const mo = state.expression.mouthOpen;
          if (mo > 0.04) { mgr.setValue('aa', clamp01(mo * (1 - state.expression.mouthRound))); mgr.setValue('oh', clamp01(mo * state.expression.mouthRound)); }
          vrm.update(0);
        }
      } else {
        this.applyPose(vrm, state);
        this.applyExpressions(vrm, state.expression, state.face, state.customExpressions);
        // Look-at target in front of the face.
        if (vrm.lookAt) {
          const headBone = vrm.humanoid.getRawBoneNode('head');
          if (headBone) {
            headBone.getWorldPosition(this.tempPos);
            const gx = state.face?.detected ? state.face.gazeX : (state.pointerLook?.x || 0);
            const gy = state.face?.detected ? state.face.gazeY : (state.pointerLook?.y || 0);
            this.lookTarget.position.set(this.tempPos.x + gx * 0.9, this.tempPos.y + 0.06 + gy * 0.55, this.tempPos.z + 1.4);
            vrm.lookAt.target = this.lookTarget;
          } else {
            vrm.lookAt.target = null;
          }
        }
        vrm.update(dt);
      }
      this.modelRoot.updateMatrixWorld(true);
      this.syncAccessories(state, headQuat, bodyQuat);
    } else if (this.gltfScene) {
      if (this.skeletonHelper) this.skeletonHelper.visible = Boolean(state.showSkeleton);
      if (this.genericRig) {
        // Auto-rigged FBX / OBJ / glTF: drive the generated skeleton with the same pose and tracking values.
        this.applyGenericPose(state);
        this.gltfScene.updateMatrixWorld(true);
      } else {
        // Display-only glTF: gentle turntable bob and look-at pointer tilt.
        this.gltfScene.position.y = Math.sin(state.time * 1.1) * 0.008 + (state.anim?.bounce || 0) * 0.02;
        this.gltfScene.rotation.y = (state.face?.detected ? state.face.yaw * 0.25 : 0);
        this.gltfScene.rotation.z = state.face?.detected ? state.face.roll * 0.08 : 0;
      }
    }
    this.lookTarget.updateMatrixWorld(true);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    this.loadingToken++;
    this.unload();
    try { this.renderer.dispose(); } catch { /* ignore */ }
  }
}
