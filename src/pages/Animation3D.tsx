import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import {
  Box, Play, Pause, RotateCcw, Camera, Download, Package, FileJson, Plus, Trash2, Copy, Sun, Lightbulb, Sparkles,
  Info, Layers, Circle, Square, Triangle, MonitorPlay, MousePointer2, Film,
  Undo2, Redo2, ClipboardCopy, ClipboardPaste, SkipBack, SkipForward,
} from 'lucide-react';
import { PageHeader, Badge, Spinner, InfoNote, RangeField, Toggle, cx } from '../components/ui';
import { uploadAsset, saveTextAsset } from '../lib/api';
import { useAuth, useWorkspace, useToast } from '../lib/store';
import type { Asset } from '../lib/types';
import '../styles/automation.css';
import '../styles/pro-3d.css';

// ---------- Types ----------

type Vec3 = [number, number, number];
type ObjKind = 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'plane' | 'capsule';
type LightKind = 'ambient' | 'directional' | 'point' | 'spot';

type Keyframe = { t: number; position: Vec3; rotation: Vec3; scale: Vec3 };
type SceneObj = {
  id: string;
  name: string;
  kind: ObjKind;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  color: string;
  metalness: number;
  roughness: number;
  emissive: string;
  emissiveIntensity: number;
  wireframe: boolean;
  opacity: number;
  pivotTop: boolean;
  keyframes: Keyframe[];
};
type LightDef = { id: string; name: string; kind: LightKind; color: string; intensity: number; position: Vec3 };
type SceneState = {
  name: string;
  objects: SceneObj[];
  lights: LightDef[];
  background: string;
  fog: boolean;
  grid: boolean;
  duration: number;
};
type CamState = { distance: number; theta: number; phi: number; targetX: number; targetY: number; targetZ: number };
type CamView = 'front' | 'back' | 'left' | 'right' | 'top' | 'iso';
type MaterialFields = Pick<SceneObj, 'color' | 'metalness' | 'roughness' | 'emissive' | 'emissiveIntensity' | 'wireframe' | 'opacity'>;
const MATERIAL_KEYS: (keyof MaterialFields)[] = ['color', 'metalness', 'roughness', 'emissive', 'emissiveIntensity', 'wireframe', 'opacity'];
const CAMERA_VIEWS: { id: CamView; label: string; title: string }[] = [
  { id: 'iso', label: 'Iso', title: 'Isometric three-quarter view of the whole scene' },
  { id: 'front', label: 'Front', title: 'Front view' },
  { id: 'back', label: 'Back', title: 'Back view' },
  { id: 'left', label: 'Left', title: 'Left side view' },
  { id: 'right', label: 'Right', title: 'Right side view' },
  { id: 'top', label: 'Top', title: 'Top-down view' },
];

const STORAGE_KEY = 'modus.3d.scene.v1';
const DEFAULT_CAM: CamState = { distance: 10, theta: 0.82, phi: 1.16, targetX: 0, targetY: 1.1, targetZ: 0 };
const OBJ_KINDS: ObjKind[] = ['box', 'sphere', 'cylinder', 'cone', 'torus', 'capsule', 'plane'];
const OBJ_ICON: Record<ObjKind, any> = { box: Box, sphere: Circle, cylinder: MonitorPlay, cone: Triangle, torus: Circle, capsule: Square, plane: Square };
const LIGHT_KINDS: { kind: LightKind; label: string }[] = [
  { kind: 'directional', label: 'Directional key' },
  { kind: 'point', label: 'Point light' },
  { kind: 'spot', label: 'Spot light' },
  { kind: 'ambient', label: 'Ambient fill' },
];
const KIND_COLORS: Record<ObjKind, string> = {
  box: '#ff2333', sphere: '#ff6a5c', cylinder: '#5bc8ff', cone: '#ffb347', torus: '#c79bff', capsule: '#ff7a9c', plane: '#232d26',
};

function uid(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}
function round2(v: number) {
  return Math.round(v * 100) / 100;
}

// ---------- Scene model helpers ----------

function makeObj(kind: ObjKind, index: number, name?: string): SceneObj {
  const isPlane = kind === 'plane';
  const isTorus = kind === 'torus';
  const posX = isPlane || isTorus ? 0 : ((index % 3) - 1) * 2.2;
  const posY = isPlane ? -0.25 : isTorus ? 1.5 : kind === 'sphere' ? 0.85 : 0.8;
  const posZ = isPlane || isTorus ? 0 : -Math.floor((index % 6) / 3) * 1.8;
  return {
    id: uid('obj'),
    name: name || `${kind.charAt(0).toUpperCase() + kind.slice(1)} ${index + 1}`,
    kind,
    position: [posX, posY, posZ],
    rotation: isPlane ? [-Math.PI / 2, 0, 0] : isTorus ? [Math.PI / 2.6, 0, 0.2] : [0, 0, 0],
    scale: isPlane ? [9, 9, 1] : [1, 1, 1],
    color: KIND_COLORS[kind],
    metalness: kind === 'plane' ? 0.05 : 0.4,
    roughness: kind === 'plane' ? 0.85 : 0.35,
    emissive: isTorus ? '#3a1f5c' : '#000000',
    emissiveIntensity: isTorus ? 0.8 : 0,
    wireframe: false,
    opacity: 1,
    pivotTop: false,
    keyframes: [],
  };
}

function makeLight(kind: LightKind, index: number): LightDef {
  if (kind === 'ambient') return { id: uid('lit'), name: 'Ambient fill', kind, color: '#9fb4ff', intensity: 0.45, position: [0, 0, 0] };
  if (kind === 'directional') return { id: uid('lit'), name: 'Directional key', kind, color: '#fff1dc', intensity: 2.4, position: [5, 8, 4] };
  if (kind === 'point') return { id: uid('lit'), name: 'Point light', kind, color: '#ff2333', intensity: 22, position: [2.6 + (index % 3), 2.2, 2.2] };
  return { id: uid('lit'), name: 'Spot light', kind, color: '#ffffff', intensity: 45, position: [0, 6.5, 3.5] };
}

function sampleTransform(obj: SceneObj, t: number): { position: Vec3; rotation: Vec3; scale: Vec3 } {
  const kfs = obj.keyframes;
  if (!kfs || kfs.length === 0) return { position: obj.position, rotation: obj.rotation, scale: obj.scale };
  const sorted = [...kfs].sort((a, b) => a.t - b.t);
  if (t <= sorted[0].t) return sorted[0];
  const last = sorted[sorted.length - 1];
  if (t >= last.t) return last;
  let a = sorted[0];
  let b = last;
  for (let i = 0; i < sorted.length - 1; i++) {
    if (sorted[i].t <= t && t <= sorted[i + 1].t) { a = sorted[i]; b = sorted[i + 1]; break; }
  }
  const span = b.t - a.t || 1;
  const k = clamp((t - a.t) / span, 0, 1);
  const mix = (x: Vec3, y: Vec3): Vec3 => [x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k];
  return { position: mix(a.position, b.position), rotation: mix(a.rotation, b.rotation), scale: mix(a.scale, b.scale) };
}

function upsertKey(kfs: Keyframe[], t: number, tr: { position: Vec3; rotation: Vec3; scale: Vec3 }): Keyframe[] {
  const tt = round2(t);
  const key: Keyframe = { t: tt, position: [...tr.position] as Vec3, rotation: [...tr.rotation] as Vec3, scale: [...tr.scale] as Vec3 };
  const exists = kfs.some((k) => Math.abs(k.t - tt) < 0.005);
  const next = exists ? kfs.map((k) => (Math.abs(k.t - tt) < 0.005 ? key : k)) : [...kfs, key];
  return next.sort((a, b) => a.t - b.t);
}

function camPos(cam: CamState): THREE.Vector3 {
  const sp = Math.sin(cam.phi);
  return new THREE.Vector3(
    cam.targetX + cam.distance * sp * Math.sin(cam.theta),
    cam.targetY + cam.distance * Math.cos(cam.phi),
    cam.targetZ + cam.distance * sp * Math.cos(cam.theta),
  );
}

function geometryFor(o: SceneObj): THREE.BufferGeometry {
  switch (o.kind) {
    case 'sphere': return new THREE.SphereGeometry(0.62, 32, 20);
    case 'cylinder': return new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
    case 'cone': return new THREE.ConeGeometry(0.58, 1.15, 32);
    case 'torus': return new THREE.TorusGeometry(0.8, 0.22, 20, 64);
    case 'plane': return new THREE.PlaneGeometry(1, 1);
    case 'capsule': return new THREE.CapsuleGeometry(0.35, 0.6, 8, 20);
    case 'box':
    default: {
      const g = new THREE.BoxGeometry(1, 1, 1);
      if (o.pivotTop) g.translate(0, -0.5, 0);
      return g;
    }
  }
}

function buildMesh(o: SceneObj): THREE.Mesh {
  const geo = geometryFor(o);
  const mat = new THREE.MeshStandardMaterial({
    color: o.color,
    metalness: o.metalness,
    roughness: o.roughness,
    emissive: o.emissive || '#000000',
    emissiveIntensity: o.emissiveIntensity,
    wireframe: o.wireframe,
    transparent: o.opacity < 1,
    opacity: clamp(o.opacity, 0.05, 1),
    side: o.kind === 'plane' ? THREE.DoubleSide : THREE.FrontSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = o.name;
  mesh.userData.objId = o.id;
  mesh.position.set(o.position[0], o.position[1], o.position[2]);
  mesh.rotation.set(o.rotation[0], o.rotation[1], o.rotation[2]);
  mesh.scale.set(o.scale[0], o.scale[1], o.scale[2]);
  return mesh;
}

function disposeObject(obj: THREE.Object3D) {
  obj.traverse((child: any) => {
    if (child.geometry) { try { child.geometry.dispose(); } catch {} }
    if (child.material) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((m: any) => { try { m.dispose(); } catch {} });
    }
  });
}

// ---------- Presets ----------

function presetBlockout(): SceneState {
  const floor = makeObj('plane', 0, 'Studio floor');
  const box = makeObj('box', 1, 'Hero block');
  box.position = [0, 0.85, 0];
  box.scale = [1.7, 1.7, 1.7];
  box.metalness = 0.55;
  box.roughness = 0.28;
  const orb = makeObj('sphere', 2, 'Accent orb');
  orb.position = [2.4, 0.95, -0.3];
  orb.emissive = '#4a0d15';
  orb.emissiveIntensity = 0.55;
  const ring = makeObj('torus', 3, 'Neon ring');
  ring.position = [-2.2, 1.25, -0.2];
  ring.rotation = [Math.PI / 2.6, 0.3, 0];
  const key = makeLight('directional', 0);
  const rim = makeLight('point', 1);
  rim.position = [-3, 2.2, 2.6];
  const amb = makeLight('ambient', 0);
  return { name: 'Blockout Studio', objects: [floor, box, orb, ring], lights: [key, rim, amb], background: '#0a0e0b', fog: true, grid: true, duration: 6 };
}

function presetBoxBot(): SceneState {
  const floor = makeObj('plane', 0, 'Stage floor');
  floor.color = '#18211b';
  const body = makeObj('box', 1, 'Body');
  body.position = [0, 1.35, 0];
  body.scale = [1.1, 1.3, 0.7];
  body.metalness = 0.5;
  body.roughness = 0.32;
  const head = makeObj('box', 2, 'Head');
  head.position = [0, 2.32, 0];
  head.scale = [0.78, 0.62, 0.62];
  head.color = '#ffd7da';
  head.metalness = 0.35;
  const eyeL = makeObj('box', 3, 'Eye L');
  eyeL.position = [-0.19, 2.38, 0.33];
  eyeL.scale = [0.14, 0.14, 0.05];
  eyeL.color = '#0a0e0b';
  eyeL.emissive = '#ff2333';
  eyeL.emissiveIntensity = 1.6;
  eyeL.metalness = 0;
  eyeL.roughness = 0.2;
  const eyeR = makeObj('box', 4, 'Eye R');
  eyeR.position = [0.19, 2.38, 0.33];
  eyeR.scale = [0.14, 0.14, 0.05];
  eyeR.color = '#0a0e0b';
  eyeR.emissive = '#ff2333';
  eyeR.emissiveIntensity = 1.6;
  eyeR.metalness = 0;
  eyeR.roughness = 0.2;

  const limb = (name: string, pos: Vec3, color: string): SceneObj => {
    const o = makeObj('box', 0, name);
    o.pivotTop = true;
    o.position = pos;
    o.scale = [0.26, 0.95, 0.28];
    o.color = color;
    return o;
  };
  const armL = limb('Arm L', [-0.8, 1.9, 0], '#cc2f3a');
  const armR = limb('Arm R', [0.8, 1.9, 0], '#cc2f3a');
  const legL = limb('Leg L', [-0.32, 0.7, 0], '#9a2430');
  const legR = limb('Leg R', [0.32, 0.7, 0], '#9a2430');

  const duration = 4;
  const steps = 16;
  const swing = (o: SceneObj, dir: number, amp: number) => {
    for (let i = 0; i <= steps; i++) {
      const t = round2((i / steps) * duration);
      const rot: Vec3 = [round2(amp * dir * Math.sin(t * Math.PI * 2)), 0, 0];
      o.keyframes.push({ t, position: [...o.position] as Vec3, rotation: rot, scale: [...o.scale] as Vec3 });
    }
  };
  swing(armL, 1, 0.7);
  swing(armR, -1, 0.7);
  swing(legL, -1, 0.55);
  swing(legR, 1, 0.55);
  for (const [o, baseY, amp] of [[body, 1.35, 0.06], [head, 2.32, 0.07], [eyeL, 2.38, 0.07], [eyeR, 2.38, 0.07]] as [SceneObj, number, number][]) {
    for (let i = 0; i <= steps; i++) {
      const t = round2((i / steps) * duration);
      const bob = Math.abs(Math.sin(t * Math.PI * 2)) * amp;
      const pos: Vec3 = [o.position[0], round2(baseY + bob), o.position[2]];
      o.keyframes.push({ t, position: pos, rotation: [...o.rotation] as Vec3, scale: [...o.scale] as Vec3 });
    }
  }

  const key = makeLight('directional', 0);
  const rim = makeLight('point', 1);
  rim.color = '#ff6a5c';
  rim.position = [2.8, 2.4, -2.4];
  const fill = makeLight('point', 2);
  fill.color = '#ff2333';
  fill.intensity = 14;
  fill.position = [-2.8, 1.8, 2.4];
  const amb = makeLight('ambient', 0);
  return { name: 'Box-Bot Walk', objects: [floor, body, head, eyeL, eyeR, armL, armR, legL, legR], lights: [key, rim, fill, amb], background: '#080b09', fog: true, grid: true, duration };
}

function presetNeonTurntable(): SceneState {
  const floor = makeObj('plane', 0, 'Glow floor');
  floor.color = '#111814';
  const ring = makeObj('torus', 1, 'Halo ring');
  ring.position = [0, 1.6, 0];
  ring.rotation = [0.4, 0, 0];
  ring.scale = [1.25, 1.25, 1.25];
  ring.color = '#c79bff';
  ring.emissive = '#6a3dff';
  ring.emissiveIntensity = 1.1;
  for (let i = 0; i <= 24; i++) {
    const t = round2((i / 24) * 5);
    ring.keyframes.push({ t, position: [...ring.position] as Vec3, rotation: [0.4, round2((i / 24) * Math.PI * 2), 0], scale: [...ring.scale] as Vec3 });
  }
  const core = makeObj('sphere', 2, 'Core');
  core.position = [0, 1.6, 0];
  core.scale = [1.1, 1.1, 1.1];
  core.emissive = '#ff2333';
  core.emissiveIntensity = 0.85;
  core.metalness = 0.2;
  core.roughness = 0.25;
  for (let i = 0; i <= 20; i++) {
    const t = round2((i / 20) * 5);
    const s = round2(1.08 + Math.sin((i / 20) * Math.PI * 4) * 0.1);
    core.keyframes.push({ t, position: [...core.position] as Vec3, rotation: [0, round2((i / 20) * Math.PI * 2), 0], scale: [s, s, s] as Vec3 });
  }
  const orbiters: SceneObj[] = [];
  for (let n = 0; n < 2; n++) {
    const o = makeObj('cone', 3 + n, n === 0 ? 'Orbiter A' : 'Orbiter B');
    o.position = [2.6, 1.2, 0];
    o.scale = [0.5, 0.9, 0.5];
    o.color = n === 0 ? '#ff6a5c' : '#ffb347';
    o.emissive = n === 0 ? '#5a1118' : '#4a2a08';
    o.emissiveIntensity = 0.7;
    for (let i = 0; i <= 24; i++) {
      const t = round2((i / 24) * 5);
      const a = (i / 24) * Math.PI * 2 + n * Math.PI;
      o.keyframes.push({ t, position: [round2(Math.sin(a) * 2.7), round2(1.1 + Math.sin(a * 2) * 0.5), round2(Math.cos(a) * 2.7)], rotation: [0, round2(a), 0], scale: [...o.scale] as Vec3 });
    }
    orbiters.push(o);
  }
  const key = makeLight('directional', 0);
  const rim = makeLight('point', 1);
  rim.color = '#c79bff';
  rim.intensity = 26;
  rim.position = [0, 3.2, -3.2];
  const fill = makeLight('point', 2);
  fill.position = [3, 1.4, 2.6];
  const amb = makeLight('ambient', 0);
  return { name: 'Neon Turntable', objects: [floor, ring, core, ...orbiters], lights: [key, rim, fill, amb], background: '#070a08', fog: true, grid: false, duration: 5 };
}

const PRESETS: { id: string; name: string; hint: string; build: () => SceneState }[] = [
  { id: 'blockout', name: 'Studio blockout', hint: 'Lit primitives to start building', build: presetBlockout },
  { id: 'boxbot', name: 'Box-Bot walk', hint: 'Keyframed limb swing, 4s loop', build: presetBoxBot },
  { id: 'neon', name: 'Neon turntable', hint: 'Spinning halo + orbiting cones', build: presetNeonTurntable },
];

function normalizeScene(p: any): SceneState {
  const fallback = presetBlockout();
  const validKinds: ObjKind[] = ['box', 'sphere', 'cylinder', 'cone', 'torus', 'plane', 'capsule'];
  const vec = (v: any, f: Vec3): Vec3 => (Array.isArray(v) && v.length === 3 && v.every((n: any) => typeof n === 'number' && Number.isFinite(n)) ? [v[0], v[1], v[2]] : f);
  const objects: SceneObj[] = (Array.isArray(p?.objects) ? p.objects : [])
    .filter((o: any) => o && validKinds.includes(o.kind))
    .map((o: any) => {
      const base = makeObj(o.kind, 0, String(o.name || 'Object').slice(0, 60));
      return {
        ...base,
        id: typeof o.id === 'string' ? o.id : base.id,
        position: vec(o.position, base.position),
        rotation: vec(o.rotation, base.rotation),
        scale: vec(o.scale, base.scale),
        color: typeof o.color === 'string' ? o.color : base.color,
        metalness: clamp(Number(o.metalness ?? base.metalness), 0, 1),
        roughness: clamp(Number(o.roughness ?? base.roughness), 0, 1),
        emissive: typeof o.emissive === 'string' ? o.emissive : '#000000',
        emissiveIntensity: clamp(Number(o.emissiveIntensity ?? 0), 0, 4),
        wireframe: Boolean(o.wireframe),
        opacity: clamp(Number(o.opacity ?? 1), 0.05, 1),
        pivotTop: Boolean(o.pivotTop),
        keyframes: (Array.isArray(o.keyframes) ? o.keyframes : [])
          .filter((k: any) => k && typeof k.t === 'number')
          .map((k: any) => ({ t: clamp(k.t, 0, 60), position: vec(k.position, base.position), rotation: vec(k.rotation, base.rotation), scale: vec(k.scale, base.scale) })),
      };
    });
  const lights: LightDef[] = (Array.isArray(p?.lights) ? p.lights : [])
    .filter((l: any) => l && ['ambient', 'directional', 'point', 'spot'].includes(l.kind))
    .map((l: any) => {
      const base = makeLight(l.kind, 0);
      return {
        ...base,
        id: typeof l.id === 'string' ? l.id : base.id,
        name: String(l.name || base.name).slice(0, 50),
        color: typeof l.color === 'string' ? l.color : base.color,
        intensity: clamp(Number(l.intensity ?? base.intensity), 0, 500),
        position: vec(l.position, base.position),
      };
    });
  return {
    name: typeof p?.name === 'string' ? p.name.slice(0, 80) : 'Untitled scene',
    objects,
    lights: lights.length ? lights : fallback.lights,
    background: typeof p?.background === 'string' ? p.background : fallback.background,
    fog: typeof p?.fog === 'boolean' ? p.fog : true,
    grid: typeof p?.grid === 'boolean' ? p.grid : true,
    duration: clamp(Math.round((Number(p?.duration) || 6) * 10) / 10, 2, 30),
  };
}

function loadInitialScene(): SceneState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalizeScene(JSON.parse(raw));
  } catch {}
  return presetBlockout();
}

// ---------- Component ----------

/** Number input that lets you type freely (including minus signs and decimals) and commits valid values live. */
function NumInput({ value, onCommit, step = 0.1, disabled = false, label }: { value: number; onCommit: (n: number) => void; step?: number; disabled?: boolean; label?: string }) {
  const [text, setText] = useState(String(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(String(value));
  }, [value, focused]);
  return (
    <input
      className="input input-sm"
      type="number"
      step={step}
      disabled={disabled}
      aria-label={label}
      value={focused ? text : String(value)}
      onFocus={(e) => { setFocused(true); setText(String(value)); }}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const n = Number(raw);
        if (raw.trim() !== '' && Number.isFinite(n)) onCommit(n);
      }}
      onBlur={() => {
        setFocused(false);
        const n = Number(text);
        if (text.trim() !== '' && Number.isFinite(n)) onCommit(n);
        else setText(String(value));
      }}
    />
  );
}

export default function Animation3D() {
  const { activeProjectId, activeProject } = useWorkspace();
  const { canWrite } = useAuth();
  const toast = useToast();

  const [scene, setScene] = useState<SceneState>(() => loadInitialScene());
  const [selectedObjId, setSelectedObjId] = useState<string | null>(null);

  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [time, setTime] = useState(0);
  const [fov, setFov] = useState(45);

  const [exporting, setExporting] = useState<string | null>(null);
  const [lastExport, setLastExport] = useState<Asset | null>(null);
  const [exportError, setExportError] = useState('');
  const [webglError, setWebglError] = useState('');

  const mountRef = useRef<HTMLDivElement>(null);
  const refs = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    objectsGroup: THREE.Group;
    lightsGroup: THREE.Group;
    helperGroup: THREE.Group;
    grid: THREE.GridHelper;
    boxHelper: THREE.BoxHelper;
    meshes: Map<string, THREE.Mesh>;
  } | null>(null);

  const camRef = useRef<CamState>({ ...DEFAULT_CAM });
  const playingRef = useRef(false);
  const loopRef = useRef(true);
  const timeRef = useRef(0);
  const fovRef = useRef(45);
  const stateRef = useRef({ objects: scene.objects, duration: scene.duration, selectedObjId: null as string | null });
  const pageRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef(scene);
  const historyRef = useRef<{ past: SceneState[]; future: SceneState[] }>({ past: [], future: [] });
  const lastCoalesceRef = useRef<{ key: string; time: number }>({ key: '', time: 0 });
  const [, bumpHistory] = useState(0);
  const transformClipRef = useRef<{ position: Vec3; rotation: Vec3; scale: Vec3 } | null>(null);
  const materialClipRef = useRef<MaterialFields | null>(null);
  const [clipboardState, setClipboardState] = useState({ transform: false, material: false });
  const kfClipRef = useRef<Keyframe[]>([]);
  const [kfClipCount, setKfClipCount] = useState(0);
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});

  // Sync render-loop refs with the latest React state.
  loopRef.current = loop;
  fovRef.current = fov;
  stateRef.current = { objects: scene.objects, duration: scene.duration, selectedObjId };
  useEffect(() => { playingRef.current = playing; }, [playing]);
  useEffect(() => { sceneRef.current = scene; }, [scene]);

  // Clear selection if an undo or redo removes the selected object.
  useEffect(() => {
    if (selectedObjId && !scene.objects.some((o) => o.id === selectedObjId)) setSelectedObjId(null);
  }, [scene.objects, selectedObjId]);

  // Autosave to this browser.
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(scene)); } catch {}
  }, [scene]);

  // Clamp playhead when duration shrinks.
  useEffect(() => {
    if (timeRef.current > scene.duration) {
      timeRef.current = scene.duration;
      setTime(scene.duration);
    }
  }, [scene.duration]);

  // ---------- Three.js renderer (mount once) ----------
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch (e: any) {
      setWebglError(String(e?.message || e || 'WebGL context could not be created.'));
      return;
    }
    setWebglError('');
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.className = 'an-canvas';
    renderer.domElement.setAttribute('aria-label', '3D scene viewport');
    mount.appendChild(renderer.domElement);

    const threeScene = new THREE.Scene();
    threeScene.background = new THREE.Color('#0a0e0b');
    const camera = new THREE.PerspectiveCamera(45, 16 / 10, 0.1, 300);
    const objectsGroup = new THREE.Group();
    objectsGroup.name = 'MODUS_Objects';
    threeScene.add(objectsGroup);
    const lightsGroup = new THREE.Group();
    threeScene.add(lightsGroup);
    const helperGroup = new THREE.Group();
    threeScene.add(helperGroup);
    const grid = new THREE.GridHelper(24, 24, 0x36563f, 0x1c2c21);
    grid.position.y = -0.245;
    helperGroup.add(grid);
    const dummy = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.01));
    const boxHelper = new THREE.BoxHelper(dummy, 0xb8ff3a);
    boxHelper.visible = false;
    threeScene.add(boxHelper);

    const store = { renderer, scene: threeScene, camera, objectsGroup, lightsGroup, helperGroup, grid, boxHelper, meshes: new Map<string, THREE.Mesh>() };
    refs.current = store;

    const canvas = renderer.domElement;
    const resize = () => {
      const w = Math.max(120, mount.clientWidth);
      const h = Math.max(160, mount.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(mount);
    resize();

    // Manual orbit / pan / zoom controls.
    let dragging = false;
    let mode: 'rotate' | 'pan' = 'rotate';
    let lastX = 0;
    let lastY = 0;
    let moved = 0;
    let downButton = 0;

    const onContextMenu = (e: Event) => e.preventDefault();
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.button !== 2) return;
      dragging = true;
      downButton = e.button;
      mode = e.button === 2 || e.shiftKey ? 'pan' : 'rotate';
      lastX = e.clientX;
      lastY = e.clientY;
      moved = 0;
      canvas.style.cursor = 'grabbing';
      try { canvas.setPointerCapture(e.pointerId); } catch {}
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      const cam = camRef.current;
      if (mode === 'rotate') {
        cam.theta -= dx * 0.0075;
        cam.phi = clamp(cam.phi - dy * 0.0075, 0.12, Math.PI * 0.495);
      } else {
        const pos = camPos(cam);
        const forward = new THREE.Vector3(cam.targetX - pos.x, cam.targetY - pos.y, cam.targetZ - pos.z).normalize();
        const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
        const up = new THREE.Vector3().crossVectors(right, forward).normalize();
        const k = cam.distance * 0.0016;
        cam.targetX += (-right.x * dx + up.x * dy) * k;
        cam.targetY += (-right.y * dx + up.y * dy) * k;
        cam.targetZ += (-right.z * dx + up.z * dy) * k;
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      canvas.style.cursor = 'grab';
      try { canvas.releasePointerCapture(e.pointerId); } catch {}
      if (moved < 5 && downButton === 0 && e.button === 0) {
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
          const ray = new THREE.Raycaster();
          ray.setFromCamera(ndc, camera);
          const hits = ray.intersectObjects(Array.from(store.meshes.values()), false);
          const id = hits[0]?.object?.userData?.objId as string | undefined;
          setSelectedObjId(id || null);
        }
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camRef.current.distance = clamp(camRef.current.distance * Math.exp(e.deltaY * 0.001), 2.2, 40);
    };
    canvas.style.cursor = 'grab';
    canvas.addEventListener('contextmenu', onContextMenu);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    // Render loop. It pauses while the 3D tab is hidden (kept alive in the background).
    const clock = new THREE.Clock();
    let raf = 0;
    let lastPush = 0;
    let running = false;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      const dt = Math.min(0.1, clock.getDelta());
      const S = stateRef.current;
      const dur = Math.max(0.5, S.duration);
      if (playingRef.current) {
        let nt = timeRef.current + dt;
        if (nt >= dur) {
          if (loopRef.current) nt = nt % dur;
          else { nt = dur; playingRef.current = false; setPlaying(false); }
        }
        timeRef.current = nt;
        const nowMs = performance.now();
        if (nowMs - lastPush > 33) { lastPush = nowMs; setTime(nt); }
      }
      const t = clamp(timeRef.current, 0, dur);
      for (const o of S.objects) {
        const mesh = store.meshes.get(o.id);
        if (!mesh) continue;
        const tr = sampleTransform(o, t);
        mesh.position.set(tr.position[0], tr.position[1], tr.position[2]);
        mesh.rotation.set(tr.rotation[0], tr.rotation[1], tr.rotation[2]);
        mesh.scale.set(tr.scale[0], tr.scale[1], tr.scale[2]);
      }
      const cam = camRef.current;
      camera.position.copy(camPos(cam));
      camera.lookAt(cam.targetX, cam.targetY, cam.targetZ);
      if (Math.abs(camera.fov - fovRef.current) > 0.01) {
        camera.fov = fovRef.current;
        camera.updateProjectionMatrix();
      }
      const selMesh = S.selectedObjId ? store.meshes.get(S.selectedObjId) : null;
      if (selMesh) {
        store.boxHelper.setFromObject(selMesh);
        store.boxHelper.visible = true;
      } else {
        store.boxHelper.visible = false;
      }
      renderer.render(threeScene, camera);
    };
    const startLoop = () => {
      if (running) return;
      running = true;
      clock.getDelta();
      raf = requestAnimationFrame(animate);
    };
    const stopLoop = () => {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };
    const visibility = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) startLoop();
      else stopLoop();
    });
    visibility.observe(mount);
    startLoop();

    return () => {
      stopLoop();
      visibility.disconnect();
      ro.disconnect();
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      for (const child of store.objectsGroup.children.slice()) {
        disposeObject(child);
        store.objectsGroup.remove(child);
      }
      for (const child of store.lightsGroup.children.slice()) store.lightsGroup.remove(child);
      disposeObject(dummy);
      boxHelper.geometry.dispose();
      (boxHelper.material as THREE.Material).dispose();
      grid.geometry.dispose();
      const gm = grid.material;
      if (Array.isArray(gm)) gm.forEach((m) => m.dispose()); else gm.dispose();
      renderer.dispose();
      try { renderer.forceContextLoss(); } catch {}
      if (canvas.parentElement === mount) mount.removeChild(canvas);
      store.meshes.clear();
      refs.current = null;
    };
  }, []);

  // ---------- Sync scene state into Three.js ----------
  useEffect(() => {
    const r = refs.current;
    if (!r) return;
    r.scene.background = new THREE.Color(scene.background || '#0a0e0b');
    r.scene.fog = scene.fog ? new THREE.Fog(scene.background || '#0a0e0b', 16, 48) : null;
    r.grid.visible = scene.grid;

    for (const child of r.objectsGroup.children.slice()) {
      disposeObject(child);
      r.objectsGroup.remove(child);
    }
    r.meshes.clear();
    for (const o of scene.objects) {
      const mesh = buildMesh(o);
      r.objectsGroup.add(mesh);
      r.meshes.set(o.id, mesh);
    }

    for (const child of r.lightsGroup.children.slice()) r.lightsGroup.remove(child);
    for (const l of scene.lights) {
      const col = new THREE.Color(l.color || '#ffffff');
      const intensity = clamp(l.intensity, 0, 500);
      let light: THREE.Light;
      if (l.kind === 'ambient') {
        light = new THREE.AmbientLight(col, intensity);
      } else if (l.kind === 'directional') {
        light = new THREE.DirectionalLight(col, intensity);
        light.position.set(l.position[0], l.position[1], l.position[2]);
      } else if (l.kind === 'point') {
        light = new THREE.PointLight(col, intensity, 0, 2);
        light.position.set(l.position[0], l.position[1], l.position[2]);
      } else {
        const spot = new THREE.SpotLight(col, intensity, 0, Math.PI / 5, 0.45, 1.6);
        spot.position.set(l.position[0], l.position[1], l.position[2]);
        const target = new THREE.Object3D();
        target.position.set(0, 0.6, 0);
        r.lightsGroup.add(target);
        spot.target = target;
        light = spot;
      }
      r.lightsGroup.add(light);
    }
    r.boxHelper.visible = false;
  }, [scene.objects, scene.lights, scene.background, scene.fog, scene.grid]);

  // ---------- Derived ----------
  const selectedObj = useMemo(() => scene.objects.find((o) => o.id === selectedObjId) || null, [scene.objects, selectedObjId]);
  const shownTransform = useMemo(() => (selectedObj ? sampleTransform(selectedObj, time) : null), [selectedObj, time]);
  const duration = scene.duration;

  // ---------- Scene mutation helpers ----------
  const seek = (t: number) => {
    const v = clamp(t, 0, duration);
    timeRef.current = v;
    setTime(v);
  };
  const stopPlayback = () => { playingRef.current = false; setPlaying(false); };

  // Every scene edit goes through commitScene, so undo/redo covers objects,
  // transforms, materials, lights, scene settings and keyframes. Fast repeats
  // of the same control (typing, sliders) merge into one undo step. Playback
  // only changes time and never touches the history.
  const commitScene = (updater: SceneState | ((s: SceneState) => SceneState), opts: { coalesce?: string } = {}) => {
    const prev = sceneRef.current;
    const next = typeof updater === 'function' ? (updater as (s: SceneState) => SceneState)(prev) : updater;
    if (next === prev) return;
    const nowMs = Date.now();
    const coalesce = Boolean(opts.coalesce) && lastCoalesceRef.current.key === opts.coalesce && nowMs - lastCoalesceRef.current.time < 800;
    if (!coalesce) {
      historyRef.current.past.push(prev);
      if (historyRef.current.past.length > 60) historyRef.current.past.shift();
    }
    historyRef.current.future = [];
    lastCoalesceRef.current = opts.coalesce ? { key: opts.coalesce, time: nowMs } : { key: '', time: 0 };
    sceneRef.current = next;
    setScene(next);
    bumpHistory((n) => n + 1);
  };

  const applyHistory = (target: 'past' | 'future') => {
    const hist = historyRef.current;
    const from = target === 'past' ? hist.past : hist.future;
    const to = target === 'past' ? hist.future : hist.past;
    const next = from.pop();
    if (!next) return;
    to.push(sceneRef.current);
    if (to.length > 60) to.shift();
    lastCoalesceRef.current = { key: '', time: 0 };
    sceneRef.current = next;
    setScene(next);
    bumpHistory((n) => n + 1);
  };

  const undo = () => applyHistory('past');
  const redo = () => applyHistory('future');

  const updateObject = (id: string, fn: (o: SceneObj) => SceneObj, coalesce?: string) => {
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    commitScene((s) => ({ ...s, objects: s.objects.map((o) => (o.id === id ? fn(o) : o)) }), { coalesce });
  };
  const updateLight = (id: string, patch: Partial<LightDef>) => {
    if (!canWrite) return;
    commitScene((s) => ({ ...s, lights: s.lights.map((l) => (l.id === id ? { ...l, ...patch } : l)) }), { coalesce: `light:${id}:${Object.keys(patch).sort().join(',')}` });
  };

  const addObject = (kind: ObjKind) => {
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    const existing = sceneRef.current.objects.filter((o) => o.kind === kind && kind !== 'plane').length;
    const obj = makeObj(kind, existing);
    commitScene((s) => ({ ...s, objects: [...s.objects, obj] }));
    setSelectedObjId(obj.id);
  };

  const addLight = (kind: LightKind) => {
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    const l = makeLight(kind, sceneRef.current.lights.length);
    commitScene((s) => ({ ...s, lights: [...s.lights, l] }));
  };

  const removeObject = (id: string) => {
    if (!canWrite) return;
    commitScene((s) => ({ ...s, objects: s.objects.filter((o) => o.id !== id) }));
    if (selectedObjId === id) setSelectedObjId(null);
  };

  const duplicateObject = (o: SceneObj) => {
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    const copy: SceneObj = {
      ...JSON.parse(JSON.stringify(o)),
      id: uid('obj'),
      name: `${o.name} copy`.slice(0, 60),
      position: [round2(o.position[0] + 0.7), o.position[1], round2(o.position[2] + 0.7)],
    };
    commitScene((s) => ({ ...s, objects: [...s.objects, copy] }));
    setSelectedObjId(copy.id);
    toast.success(`Duplicated “${o.name}” with its material and keyframes.`);
  };

  const removeLight = (id: string) => {
    if (!canWrite) return;
    commitScene((s) => ({ ...s, lights: s.lights.filter((l) => l.id !== id) }));
  };

  const loadPreset = (presetId: string) => {
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    const preset = PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    stopPlayback();
    const next = preset.build();
    commitScene(next);
    setSelectedObjId(null);
    seek(0);
    toast.success(`Loaded preset: ${preset.name}.`);
  };

  const resetCamera = () => {
    camRef.current = { ...DEFAULT_CAM };
    setFov(45);
    toast.info('Camera reset.');
  };

  // ---------- Playback ----------
  const togglePlay = () => {
    if (playing) {
      stopPlayback();
      return;
    }
    if (timeRef.current >= duration - 0.01) seek(0);
    playingRef.current = true;
    setPlaying(true);
  };
  const stopAndRewind = () => { stopPlayback(); seek(0); };

  // ---------- Transform & keyframe editing ----------
  const editTransform = (group: 'position' | 'rotation' | 'scale', axis: 0 | 1 | 2, raw: number) => {
    if (!selectedObj || !shownTransform) return;
    const value = Number.isFinite(raw) ? raw : 0;
    const v = group === 'rotation' ? (value * Math.PI) / 180 : value;
    const next = {
      position: [...shownTransform.position] as Vec3,
      rotation: [...shownTransform.rotation] as Vec3,
      scale: [...shownTransform.scale] as Vec3,
    };
    next[group][axis] = v;
    updateObject(selectedObj.id, (o) => {
      if (o.keyframes.length > 0) {
        return { ...o, keyframes: upsertKey(o.keyframes, timeRef.current, next) };
      }
      return { ...o, position: next.position, rotation: next.rotation, scale: next.scale };
    }, `transform:${selectedObj.id}:${group}:${axis}:${round2(timeRef.current)}`);
  };

  const updateMaterial = (patch: Partial<SceneObj>) => {
    if (!selectedObj) return;
    updateObject(selectedObj.id, (o) => ({ ...o, ...patch }), `material:${selectedObj.id}:${Object.keys(patch).sort().join(',')}`);
  };

  // ---------- Pro object tools: transform / material clipboard ----------
  const copyTransform = () => {
    if (!selectedObj || !shownTransform) return;
    transformClipRef.current = {
      position: [...shownTransform.position] as Vec3,
      rotation: [...shownTransform.rotation] as Vec3,
      scale: [...shownTransform.scale] as Vec3,
    };
    setClipboardState((c) => ({ ...c, transform: true }));
    toast.success(`Copied the transform of “${selectedObj.name}” at ${time.toFixed(2)}s.`);
  };

  const pasteTransform = () => {
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    const clip = transformClipRef.current;
    if (!selectedObj || !clip) return;
    const next = { position: [...clip.position] as Vec3, rotation: [...clip.rotation] as Vec3, scale: [...clip.scale] as Vec3 };
    const keyframed = selectedObj.keyframes.length > 0;
    updateObject(selectedObj.id, (o) => {
      if (o.keyframes.length > 0) return { ...o, keyframes: upsertKey(o.keyframes, timeRef.current, next) };
      return { ...o, ...next };
    });
    toast.success(keyframed ? `Pasted the transform as a keyframe at ${round2(timeRef.current).toFixed(2)}s.` : `Pasted the transform onto “${selectedObj.name}”.`);
  };

  const copyMaterial = () => {
    if (!selectedObj) return;
    const clip: MaterialFields = {
      color: selectedObj.color,
      metalness: selectedObj.metalness,
      roughness: selectedObj.roughness,
      emissive: selectedObj.emissive,
      emissiveIntensity: selectedObj.emissiveIntensity,
      wireframe: selectedObj.wireframe,
      opacity: selectedObj.opacity,
    };
    materialClipRef.current = clip;
    setClipboardState((c) => ({ ...c, material: true }));
    toast.success(`Copied the material of “${selectedObj.name}”.`);
  };

  const pasteMaterial = () => {
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    const clip = materialClipRef.current;
    if (!selectedObj || !clip) return;
    const patch: Partial<SceneObj> = {};
    for (const key of MATERIAL_KEYS) (patch as any)[key] = clip[key];
    updateMaterial(patch);
    toast.success(`Pasted the material onto “${selectedObj.name}”.`);
  };

  // ---------- Pro keyframe tools ----------
  const addKeyframe = () => {
    if (!selectedObj || !shownTransform) return;
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    const tt = round2(timeRef.current);
    updateObject(selectedObj.id, (o) => ({ ...o, keyframes: upsertKey(o.keyframes, tt, shownTransform) }));
    toast.success(`Keyframe saved at ${tt.toFixed(2)}s.`);
  };

  const removeKeyframe = (t: number) => {
    if (!selectedObj) return;
    updateObject(selectedObj.id, (o) => ({ ...o, keyframes: o.keyframes.filter((k) => Math.abs(k.t - t) > 0.005) }));
  };

  const copyKeyframes = () => {
    if (!selectedObj || selectedObj.keyframes.length === 0) return;
    kfClipRef.current = selectedObj.keyframes
      .map((k) => ({ t: k.t, position: [...k.position] as Vec3, rotation: [...k.rotation] as Vec3, scale: [...k.scale] as Vec3 }))
      .sort((a, b) => a.t - b.t);
    setKfClipCount(kfClipRef.current.length);
    toast.success(`Copied ${kfClipRef.current.length} keyframe${kfClipRef.current.length === 1 ? '' : 's'} from “${selectedObj.name}”.`);
  };

  const pasteKeyframes = () => {
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    const source = kfClipRef.current;
    if (!selectedObj || source.length === 0) return;
    const baseT = source[0].t;
    const at = round2(timeRef.current);
    let pasted = 0;
    updateObject(selectedObj.id, (o) => {
      let kfs = o.keyframes;
      for (const k of source) {
        const nt = round2(at + (k.t - baseT));
        if (nt < 0 || nt > duration + 0.005) continue;
        kfs = upsertKey(kfs, Math.min(nt, duration), { position: k.position, rotation: k.rotation, scale: k.scale });
        pasted += 1;
      }
      return { ...o, keyframes: kfs };
    });
    toast.success(pasted > 0 ? `Pasted ${pasted} keyframe${pasted === 1 ? '' : 's'} starting at ${at.toFixed(2)}s.` : 'Those keyframes fall past the end of the timeline. Move the playhead earlier.');
  };

  const clearKeyframes = () => {
    if (!selectedObj || selectedObj.keyframes.length === 0) return;
    if (!canWrite) { toast.error('Your account is read-only.'); return; }
    const count = selectedObj.keyframes.length;
    const name = selectedObj.name;
    if (!window.confirm(`Delete all ${count} keyframes on “${name}”? The object keeps its current base transform. Use Undo (Ctrl+Z) if you change your mind.`)) return;
    updateObject(selectedObj.id, (o) => ({ ...o, keyframes: [] }));
    toast.success(`Removed ${count} keyframe${count === 1 ? '' : 's'} from “${name}”.`);
  };

  const jumpKeyframe = (dir: -1 | 1) => {
    if (!selectedObj || selectedObj.keyframes.length === 0) return;
    const times = [...new Set(selectedObj.keyframes.map((k) => round2(k.t)))].sort((a, b) => a - b);
    const cur = round2(timeRef.current);
    let target: number | undefined;
    if (dir > 0) target = times.find((t) => t > cur + 0.015);
    else target = [...times].reverse().find((t) => t < cur - 0.015);
    if (target === undefined) target = dir > 0 ? times[0] : times[times.length - 1];
    stopPlayback();
    seek(target);
  };

  // ---------- Pro camera views ----------
  const syncMeshesToTime = () => {
    const r = refs.current;
    if (!r) return;
    const s = sceneRef.current;
    const t = clamp(timeRef.current, 0, s.duration);
    for (const o of s.objects) {
      const mesh = r.meshes.get(o.id);
      if (!mesh) continue;
      const tr = sampleTransform(o, t);
      mesh.position.set(tr.position[0], tr.position[1], tr.position[2]);
      mesh.rotation.set(tr.rotation[0], tr.rotation[1], tr.rotation[2]);
      mesh.scale.set(tr.scale[0], tr.scale[1], tr.scale[2]);
    }
    r.objectsGroup.updateMatrixWorld(true);
  };

  const boundsFor = (list: THREE.Object3D[]): THREE.Box3 | null => {
    if (!list.length) return null;
    const box = new THREE.Box3();
    for (const m of list) {
      m.updateWorldMatrix(true, false);
      box.expandByObject(m);
    }
    return box.isEmpty() ? null : box;
  };

  const fitCameraTo = (box: THREE.Box3) => {
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(0.35, box.getSize(new THREE.Vector3()).length() / 2);
    const halfFov = (fovRef.current * Math.PI) / 360;
    const cam = camRef.current;
    cam.targetX = center.x;
    cam.targetY = center.y;
    cam.targetZ = center.z;
    cam.distance = clamp((radius / Math.max(0.12, Math.sin(halfFov))) * 1.15, 2.2, 40);
  };

  const setCameraView = (view: CamView) => {
    const r = refs.current;
    if (!r) return;
    syncMeshesToTime();
    const box = boundsFor(Array.from(r.meshes.values()));
    if (box) fitCameraTo(box);
    else { const cam = camRef.current; cam.targetX = 0; cam.targetY = 1.1; cam.targetZ = 0; cam.distance = 10; }
    const cam = camRef.current;
    if (view === 'front') { cam.theta = 0; cam.phi = Math.PI * 0.46; }
    else if (view === 'back') { cam.theta = Math.PI; cam.phi = Math.PI * 0.46; }
    else if (view === 'left') { cam.theta = Math.PI / 2; cam.phi = Math.PI * 0.46; }
    else if (view === 'right') { cam.theta = -Math.PI / 2; cam.phi = Math.PI * 0.46; }
    else if (view === 'top') { cam.theta = 0; cam.phi = 0.14; }
    else { cam.theta = DEFAULT_CAM.theta; cam.phi = DEFAULT_CAM.phi; }
    toast.info(`${CAMERA_VIEWS.find((v) => v.id === view)?.label || view} camera view.`);
  };

  const frameCamera = (target: 'selected' | 'all') => {
    const r = refs.current;
    if (!r) return;
    const meshes: THREE.Object3D[] = target === 'selected'
      ? (selectedObjId ? [r.meshes.get(selectedObjId)].filter(Boolean) as THREE.Mesh[] : [])
      : Array.from(r.meshes.values());
    if (!meshes.length) { toast.info(target === 'selected' ? 'Select an object to frame.' : 'The scene has no objects to frame.'); return; }
    syncMeshesToTime();
    const box = boundsFor(meshes);
    if (!box) return;
    fitCameraTo(box);
    toast.info(target === 'selected' ? 'Camera framed the selected object.' : 'Camera framed all objects.');
  };

  // ---------- Exports ----------
  const slug = (scene.name || 'modus-scene').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 44) || 'modus-scene';

  const capturePng = async () => {
    const r = refs.current;
    if (!r) return;
    setExportError('');
    setExporting('png');
    try {
      r.camera.position.copy(camPos(camRef.current));
      r.camera.lookAt(camRef.current.targetX, camRef.current.targetY, camRef.current.targetZ);
      r.boxHelper.visible = false;
      r.renderer.render(r.scene, r.camera);
      const blob = await new Promise<Blob | null>((resolve) => r.renderer.domElement.toBlob((b) => resolve(b), 'image/png'));
      if (!blob) throw new Error('The browser could not capture the viewport.');
      const file = new File([blob], `${slug}-render.png`, { type: 'image/png' });
      const { asset } = await uploadAsset(file, { projectId: activeProjectId || null, tags: ['3d', 'render', 'animation-studio'], source: 'animation-studio' });
      setLastExport(asset as Asset);
      toast.success('PNG render saved to the Asset Library.');
    } catch (e: any) {
      const msg = e?.message || 'PNG export failed.';
      setExportError(msg);
      toast.error(msg);
    } finally {
      setExporting(null);
    }
  };

  const exportGlb = async () => {
    const r = refs.current;
    if (!r) return;
    setExportError('');
    setExporting('glb');
    try {
      // Export base transforms (keyframed motion is not baked into the GLB).
      for (const o of scene.objects) {
        const mesh = r.meshes.get(o.id);
        if (!mesh) continue;
        mesh.position.set(o.position[0], o.position[1], o.position[2]);
        mesh.rotation.set(o.rotation[0], o.rotation[1], o.rotation[2]);
        mesh.scale.set(o.scale[0], o.scale[1], o.scale[2]);
      }
      r.objectsGroup.updateMatrixWorld(true);
      const exporter = new GLTFExporter();
      const result: any = await new Promise((resolve, reject) => {
        try {
          (exporter as any).parse(
            r.objectsGroup,
            (res: any) => resolve(res),
            (err: any) => reject(err instanceof Error ? err : new Error(String(err || 'GLB export failed.'))),
            { binary: true, onlyVisible: true },
          );
        } catch (err) {
          reject(err);
        }
      });
      let buffer: ArrayBuffer;
      if (result instanceof ArrayBuffer) buffer = result;
      else if (ArrayBuffer.isView(result)) buffer = result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength) as ArrayBuffer;
      else buffer = new TextEncoder().encode(typeof result === 'string' ? result : JSON.stringify(result)).buffer as unknown as ArrayBuffer;
      const fileName = `${slug}.glb`;
      const file = new File([buffer], fileName, { type: 'model/gltf-binary' });
      const { asset } = await uploadAsset(file, { projectId: activeProjectId || null, tags: ['3d', 'glb', 'scene'], source: 'animation-studio', name: fileName });
      setLastExport(asset as Asset);
      toast.success('GLB model exported to the Asset Library.');
    } catch (e: any) {
      const msg = e?.message || 'GLB export failed.';
      setExportError(msg);
      toast.error(msg);
    } finally {
      setExporting(null);
    }
  };

  const exportJson = async () => {
    setExportError('');
    setExporting('json');
    try {
      const payload = { format: 'modus-3d-scene', version: 1, exportedAt: new Date().toISOString(), camera: { ...camRef.current, fov }, ...scene };
      const { asset } = await saveTextAsset(`${slug}-scene.json`, JSON.stringify(payload, null, 2), 'application/json', { projectId: activeProjectId || null, tags: ['3d', 'scene', 'source'], source: 'animation-studio', kind: 'other' });
      setLastExport(asset as Asset);
      toast.success('Scene JSON saved to the Asset Library.');
    } catch (e: any) {
      const msg = e?.message || 'Scene export failed.';
      setExportError(msg);
      toast.error(msg);
    } finally {
      setExporting(null);
    }
  };

  // ---------- Keyboard shortcuts (active pane only) ----------
  keyHandlerRef.current = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
    const root = pageRef.current;
    if (!root || root.offsetParent === null) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && key === 'y') { e.preventDefault(); redo(); return; }
    if (mod && key === 'd') { e.preventDefault(); if (selectedObj && canWrite) duplicateObject(selectedObj); return; }
    if (mod || e.altKey) return;
    const isButtonOrLink = Boolean(el && (el.tagName === 'BUTTON' || el.tagName === 'A'));
    if (e.code === 'Space') { if (isButtonOrLink) return; e.preventDefault(); togglePlay(); return; }
    if (e.key === 'Home') { e.preventDefault(); stopAndRewind(); return; }
    if (e.key === 'End') { e.preventDefault(); stopPlayback(); seek(duration); return; }
    if (e.key === '[') { e.preventDefault(); jumpKeyframe(-1); return; }
    if (e.key === ']') { e.preventDefault(); jumpKeyframe(1); return; }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const canUndo = historyRef.current.past.length > 0;
  const canRedo = historyRef.current.future.length > 0;
  const historyCount = historyRef.current.past.length;

  // ---------- Render ----------
  return (
    <div className="page an-page" ref={pageRef}>
      <PageHeader
        eyebrow="PRODUCE · 3D & ANIMATION"
        title="3D & Animation Studio"
        icon={<Box size={20} />}
        subtitle="Build real 3D scenes in your browser: primitives, materials, lights, a virtual camera, keyframe animation and real PNG / GLB / scene JSON exports. No downloads or accounts needed."
        actions={
          <>
            <Badge tone="green" dot>WebGL · Three.js</Badge>
            <Badge tone="neutral">{scene.objects.length} objects · {scene.lights.length} lights</Badge>
          </>
        }
      />

      {!canWrite && <InfoNote tone="amber">Your account is read-only. You can orbit the scene and play its animation, but editing and exports need editor access or higher.</InfoNote>}

      <div className="an-layout">
        {/* ---------- Left: presets, add, outliner, scene ---------- */}
        <aside className="studio-panel an-left">
          <div className="studio-panel-title"><span><Sparkles size={15} className="accent" style={{ verticalAlign: '-2px', marginRight: 6 }} />Presets</span></div>
          <div className="an-preset-list">
            {PRESETS.map((p) => (
              <button key={p.id} type="button" className="an-preset-card" onClick={() => loadPreset(p.id)} disabled={!canWrite}>
                <strong>{p.name}</strong>
                <span>{p.hint}</span>
              </button>
            ))}
          </div>

          <div className="divider" />
          <div className="studio-panel-title"><span><Plus size={15} className="accent" style={{ verticalAlign: '-2px', marginRight: 6 }} />Add object</span><span className="eyebrow">PRIMITIVES</span></div>
          <div className="an-add-grid">
            {OBJ_KINDS.map((kind) => {
              const Icon = OBJ_ICON[kind];
              return (
                <button key={kind} type="button" className="an-add-btn" onClick={() => addObject(kind)} disabled={!canWrite} title={`Add ${kind}`}>
                  <Icon size={14} />
                  <span>{kind}</span>
                </button>
              );
            })}
          </div>

          <div className="col gap-6">
            <div className="label">ADD LIGHT</div>
            <div className="an-add-grid an-add-grid-2">
              {LIGHT_KINDS.map((l) => (
                <button key={l.kind} type="button" className="an-add-btn" onClick={() => addLight(l.kind)} disabled={!canWrite} title={`Add ${l.kind} light`}>
                  {l.kind === 'ambient' ? <Sun size={14} /> : <Lightbulb size={14} />}
                  <span>{l.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="divider" />
          <div className="studio-panel-title"><span><Layers size={15} className="accent" style={{ verticalAlign: '-2px', marginRight: 6 }} />Outliner</span><span className="eyebrow">{scene.objects.length}</span></div>
          {scene.objects.length === 0 ? (
            <div className="muted fs-12">No objects yet. Add a primitive or load a preset.</div>
          ) : (
            <div className="an-outliner">
              {scene.objects.map((o) => {
                const Icon = OBJ_ICON[o.kind];
                return (
                  <div key={o.id} className={cx('an-outliner-item', selectedObjId === o.id && 'active')}>
                    <button type="button" className="an-outliner-main" onClick={() => setSelectedObjId(o.id)} title={o.name}>
                      <span className="an-swatch" style={{ background: o.color }} />
                      <Icon size={13} />
                      <span className="truncate grow">{o.name}</span>
                      {o.keyframes.length > 0 && <span className="an-kf-count" title={`${o.keyframes.length} keyframes`}><Film size={11} />{o.keyframes.length}</span>}
                    </button>
                    <button type="button" className="an-outliner-del" onClick={() => removeObject(o.id)} disabled={!canWrite} title="Delete object" aria-label={`Delete ${o.name}`}><Trash2 size={12} /></button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="divider" />
          <div className="studio-panel-title"><span><Info size={15} className="accent" style={{ verticalAlign: '-2px', marginRight: 6 }} />Scene</span></div>
          <label className="field">
            <span className="label">SCENE NAME</span>
            <input className="input input-sm" value={scene.name} maxLength={80} disabled={!canWrite} onChange={(e) => commitScene((s) => ({ ...s, name: e.target.value }), { coalesce: 'scene:name' })} />
          </label>
          <div className="form-grid">
            <label className="field">
              <span className="label">BACKGROUND</span>
              <div className="an-color-row">
                <input type="color" value={scene.background} disabled={!canWrite} onChange={(e) => commitScene((s) => ({ ...s, background: e.target.value }), { coalesce: 'scene:background' })} aria-label="Background color" />
                <span className="mono-small">{scene.background.toUpperCase()}</span>
              </div>
            </label>
            <label className="field">
              <span className="label">TIMELINE LENGTH</span>
              <div className="an-num-row">
                <NumInput value={scene.duration} step={0.5} disabled={!canWrite} label="Timeline length in seconds"
                  onCommit={(n) => commitScene((s) => ({ ...s, duration: clamp(round2(n), 2, 30) }), { coalesce: 'scene:duration' })} />
                <span className="an-unit">s</span>
              </div>
            </label>
          </div>
          <div className="an-toggle-row">
            <Toggle checked={scene.grid} onChange={(v) => canWrite && commitScene((s) => ({ ...s, grid: v }))} label="Ground grid" />
            <Toggle checked={scene.fog} onChange={(v) => canWrite && commitScene((s) => ({ ...s, fog: v }))} label="Depth fog" />
          </div>
          <div className="an-saved-note">Scene autosaves in this browser. Use “Export JSON” to store a copy in the Asset Library.</div>
        </aside>

        {/* ---------- Center: viewport + timeline ---------- */}
        <section className="col gap-14 an-center">
          <div className="an-probar" role="toolbar" aria-label="Scene history and pro tools">
            <button type="button" className="btn btn-sm" onClick={undo} disabled={!canUndo} title="Undo the last scene edit (Ctrl+Z)"><Undo2 size={13} />Undo</button>
            <button type="button" className="btn btn-sm" onClick={redo} disabled={!canRedo} title="Redo the last undone edit (Ctrl+Shift+Z or Ctrl+Y)"><Redo2 size={13} />Redo</button>
            <span className="an-probar-sep" aria-hidden="true" />
            <span className="mono-small" title="Undo steps kept in this session">{historyCount} undo step{historyCount === 1 ? '' : 's'}</span>
            {playing && <Badge tone="green" dot>Playing</Badge>}
            <span className="an-probar-hint">Ctrl+Z undo · Ctrl+Shift+Z redo · Ctrl+D duplicate · Space play · [ ] keyframes</span>
          </div>

          <div className="studio-panel an-stage-panel">
            {webglError ? (
              <div className="an-stage an-stage-error">
                <Info size={26} />
                <strong>WebGL is not available in this browser</strong>
                <span>{webglError} Enable hardware acceleration or WebGL 2 in the browser, then reload this page. The rest of MODUS still works without it.</span>
              </div>
            ) : (
              <div className="an-stage" ref={mountRef} />
            )}
            <div className="an-stage-top">
              <span className="an-stage-pill"><MousePointer2 size={11} />Drag: orbit · Right-drag / Shift-drag: pan · Wheel: zoom · Click: select</span>
            </div>
            <div className="an-stage-bottom">
              <span className="an-stage-pill"><Camera size={11} />Perspective · FOV {Math.round(fov)}°</span>
              <button className="btn btn-sm an-stage-btn" onClick={resetCamera}><RotateCcw size={12} />Reset camera</button>
            </div>
          </div>

          <div className="studio-panel an-timeline-panel">
            <div className="studio-panel-title">
              <span><Film size={15} className="accent" style={{ verticalAlign: '-2px', marginRight: 6 }} />Keyframe timeline</span>
              <div className="row gap-8 wrap">
                <span className="mono-small">{time.toFixed(2)}s / {duration.toFixed(2)}s</span>
                <Badge tone={loop ? 'green' : 'neutral'}>Loop {loop ? 'on' : 'off'}</Badge>
                {selectedObj && <Badge tone="blue">{selectedObj.name}</Badge>}
              </div>
            </div>

            <div className="an-transport">
              <button className="btn btn-primary btn-icon" onClick={togglePlay} aria-label={playing ? 'Pause animation' : 'Play animation'} title={playing ? 'Pause' : 'Play'}>
                {playing ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <button className="btn btn-icon" onClick={stopAndRewind} aria-label="Stop animation" title="Stop and return to start (Home)"><Square size={12} fill="currentColor" /></button>
              <button className="btn btn-icon" onClick={() => jumpKeyframe(-1)} disabled={!selectedObj || selectedObj.keyframes.length === 0} aria-label="Previous keyframe" title="Previous keyframe ([)"><SkipBack size={14} /></button>
              <button className="btn btn-icon" onClick={() => jumpKeyframe(1)} disabled={!selectedObj || selectedObj.keyframes.length === 0} aria-label="Next keyframe" title="Next keyframe (])"><SkipForward size={14} /></button>
              <button className={cx('btn btn-sm', loop && 'btn-soft')} onClick={() => setLoop((v) => !v)} title="Loop playback">Loop</button>
              <div className="grow an-scrub-wrap">
                <input
                  className="range an-scrub"
                  type="range"
                  min={0}
                  max={duration}
                  step={0.01}
                  value={Math.min(time, duration)}
                  onChange={(e) => { stopPlayback(); seek(Number(e.target.value)); }}
                  aria-label="Timeline playhead"
                />
                {selectedObj && selectedObj.keyframes.length > 0 && (
                  <div className="an-kf-strip" aria-label="Keyframes on the timeline">
                    {selectedObj.keyframes.map((k) => (
                      <button
                        key={k.t}
                        type="button"
                        className={cx('an-kf-marker', Math.abs(k.t - time) < 0.03 && 'active')}
                        style={{ left: `${clamp((k.t / duration) * 100, 0, 100)}%` }}
                        onClick={() => { stopPlayback(); seek(k.t); }}
                        title={`Keyframe at ${k.t.toFixed(2)}s — click to jump`}
                        aria-label={`Jump to keyframe at ${k.t.toFixed(2)} seconds`}
                      />
                    ))}
                  </div>
                )}
              </div>
              <button className="btn btn-sm btn-soft" onClick={addKeyframe} disabled={!selectedObj || !canWrite} title={selectedObj ? 'Save the current transform as a keyframe at the playhead' : 'Select an object first'}>
                <Plus size={13} />Key at {time.toFixed(2)}s
              </button>
            </div>
            <div className="muted fs-12 lh-16">
              {selectedObj
                ? (selectedObj.keyframes.length > 0
                  ? <>This object has <strong>{selectedObj.keyframes.length}</strong> keyframes. Playback interpolates position, rotation and scale between them. Editing a transform at the playhead updates the nearest keyframe time (a new keyframe is added if none exists).</>
                  : <>No keyframes on this object yet. Move the playhead, set a transform, then click <strong>Key at {time.toFixed(2)}s</strong>. Add a second keyframe at a later time to animate between them.</>)
                : <>Select an object in the viewport or outliner to animate it. Objects without keyframes stay at their base transform.</>}
            </div>
          </div>
        </section>

        {/* ---------- Right: inspector, camera, lights, export ---------- */}
        <aside className="col gap-14 an-right">
          <div className="studio-panel">
            <div className="studio-panel-title">
              <span><Box size={15} className="accent" style={{ verticalAlign: '-2px', marginRight: 6 }} />Inspector</span>
              {selectedObj && (
                <div className="row gap-4">
                  <button className="btn btn-sm btn-ghost btn-icon" onClick={() => duplicateObject(selectedObj)} disabled={!canWrite} title="Duplicate object with material and keyframes (Ctrl+D)" aria-label="Duplicate object"><Copy size={13} /></button>
                  <button className="btn btn-sm btn-ghost btn-icon" onClick={() => removeObject(selectedObj.id)} disabled={!canWrite} title="Delete object" aria-label="Delete object"><Trash2 size={13} /></button>
                </div>
              )}
            </div>

            {!selectedObj || !shownTransform ? (
              <div className="muted fs-12 lh-16">Select an object in the viewport or outliner to edit its transform and material. Click a mesh to select it.</div>
            ) : (
              <>
                <label className="field">
                  <span className="label">OBJECT NAME</span>
                  <input className="input input-sm" value={selectedObj.name} maxLength={60} disabled={!canWrite} onChange={(e) => updateObject(selectedObj.id, (o) => ({ ...o, name: e.target.value }), `name:${selectedObj.id}`)} />
                </label>

                <div className="label">TRANSFORM <span className="an-label-note">{selectedObj.keyframes.length > 0 ? `keyframed · editing at ${time.toFixed(2)}s` : 'base transform'}</span></div>
                {(['position', 'rotation', 'scale'] as const).map((group) => (
                  <div key={group} className="an-axis-row">
                    <span className="an-axis-label">{group === 'position' ? 'Position' : group === 'rotation' ? 'Rotation°' : 'Scale'}</span>
                    <div className="an-axis-grid">
                      {[0, 1, 2].map((axis) => (
                        <label key={axis} className="an-axis-input">
                          <span>{['X', 'Y', 'Z'][axis]}</span>
                          <NumInput
                            step={group === 'rotation' ? 5 : 0.1}
                            disabled={!canWrite}
                            label={`${group} ${['X', 'Y', 'Z'][axis]}`}
                            value={round2(group === 'rotation' ? (shownTransform[group][axis] * 180) / Math.PI : shownTransform[group][axis])}
                            onCommit={(n) => editTransform(group, axis as 0 | 1 | 2, n)}
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                ))}

                <div className="an-clip-grid">
                  <button type="button" className="btn btn-sm" onClick={copyTransform} title="Copy the position, rotation and scale at the playhead"><ClipboardCopy size={12} />Copy transform</button>
                  <button type="button" className="btn btn-sm" onClick={pasteTransform} disabled={!clipboardState.transform || !canWrite} title="Paste the copied transform. On a keyframed object this writes a keyframe at the playhead."><ClipboardPaste size={12} />Paste transform</button>
                  <button type="button" className="btn btn-sm" onClick={copyMaterial} title="Copy color, metalness, roughness, glow, opacity and wireframe"><ClipboardCopy size={12} />Copy material</button>
                  <button type="button" className="btn btn-sm" onClick={pasteMaterial} disabled={!clipboardState.material || !canWrite} title="Paste the copied material settings onto this object"><ClipboardPaste size={12} />Paste material</button>
                </div>

                <div className="divider" />
                <div className="label">MATERIAL</div>
                <div className="form-grid">
                  <label className="field">
                    <span className="label">BASE COLOR</span>
                    <div className="an-color-row">
                      <input type="color" value={selectedObj.color} disabled={!canWrite} onChange={(e) => updateMaterial({ color: e.target.value })} aria-label="Base color" />
                      <span className="mono-small">{selectedObj.color.toUpperCase()}</span>
                    </div>
                  </label>
                  <label className="field">
                    <span className="label">EMISSIVE</span>
                    <div className="an-color-row">
                      <input type="color" value={selectedObj.emissive || '#000000'} disabled={!canWrite} onChange={(e) => updateMaterial({ emissive: e.target.value })} aria-label="Emissive color" />
                      <span className="mono-small">{(selectedObj.emissive || '#000000').toUpperCase()}</span>
                    </div>
                  </label>
                </div>
                <RangeField label="Metalness" value={selectedObj.metalness} min={0} max={1} step={0.05} disabled={!canWrite} onChange={(v) => updateMaterial({ metalness: v })} />
                <RangeField label="Roughness" value={selectedObj.roughness} min={0} max={1} step={0.05} disabled={!canWrite} onChange={(v) => updateMaterial({ roughness: v })} />
                <RangeField label="Emissive glow" value={selectedObj.emissiveIntensity} min={0} max={3} step={0.05} disabled={!canWrite} onChange={(v) => updateMaterial({ emissiveIntensity: v })} />
                <RangeField label="Opacity" value={selectedObj.opacity} min={0.05} max={1} step={0.05} disabled={!canWrite} onChange={(v) => updateMaterial({ opacity: v })} />
                <Toggle checked={selectedObj.wireframe} onChange={(v) => canWrite && updateMaterial({ wireframe: v })} label="Wireframe view" />

                <div className="divider" />
                <div className="label">KEYFRAMES <span className="an-label-note">{selectedObj.keyframes.length}</span></div>
                <div className="an-kf-tools">
                  <button type="button" className="btn btn-sm" onClick={copyKeyframes} disabled={selectedObj.keyframes.length === 0} title="Copy every keyframe on this object"><ClipboardCopy size={12} />Copy</button>
                  <button type="button" className="btn btn-sm" onClick={pasteKeyframes} disabled={!canWrite || kfClipCount === 0} title="Paste copied keyframes so the first one lands on the playhead"><ClipboardPaste size={12} />Paste{kfClipCount > 0 ? ` (${kfClipCount})` : ''}</button>
                  <button type="button" className="btn btn-sm btn-danger" onClick={clearKeyframes} disabled={!canWrite || selectedObj.keyframes.length === 0} title="Delete every keyframe on this object"><Trash2 size={12} />Clear all</button>
                </div>
                {selectedObj.keyframes.length === 0 ? (
                  <div className="muted fs-12">No keyframes yet. Use “Key at …s” in the timeline to capture the current transform.</div>
                ) : (
                  <div className="an-kf-list">
                    {selectedObj.keyframes.map((k) => (
                      <div key={k.t} className={cx('an-kf-item', Math.abs(k.t - time) < 0.03 && 'active')}>
                        <button type="button" className="an-kf-jump" onClick={() => { stopPlayback(); seek(k.t); }} title="Jump to keyframe">
                          <span className="an-kf-time">{k.t.toFixed(2)}s</span>
                          <span className="an-kf-pos">{[k.position[0], k.position[1], k.position[2]].map((n) => round2(n)).join(', ')}</span>
                        </button>
                        <button type="button" className="an-outliner-del" onClick={() => removeKeyframe(k.t)} disabled={!canWrite} title="Delete keyframe" aria-label={`Delete keyframe at ${k.t.toFixed(2)} seconds`}><Trash2 size={12} /></button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="studio-panel">
            <div className="studio-panel-title"><span><Camera size={15} className="accent" style={{ verticalAlign: '-2px', marginRight: 6 }} />Camera</span><button className="btn btn-sm btn-ghost" onClick={resetCamera}><RotateCcw size={12} />Reset</button></div>
            <RangeField label="Field of view" value={fov} min={25} max={90} step={1} suffix="°" onChange={setFov} />
            <div className="an-cam-grid">
              {CAMERA_VIEWS.map((v) => (
                <button key={v.id} type="button" className="btn btn-sm" onClick={() => setCameraView(v.id)} title={v.title}>{v.label}</button>
              ))}
            </div>
            <div className="an-cam-row">
              <button type="button" className="btn btn-sm btn-soft" onClick={() => frameCamera('selected')} disabled={!selectedObj} title="Fit the selected object in the viewport"><Camera size={12} />Frame selected</button>
              <button type="button" className="btn btn-sm btn-soft" onClick={() => frameCamera('all')} disabled={scene.objects.length === 0} title="Fit every object in the viewport"><Camera size={12} />Frame all</button>
            </div>
            <div className="field-hint">Orbit with the left mouse button, pan with the right button or Shift + drag, zoom with the wheel. View presets and framing move the real camera. Camera position is not keyframed in this build.</div>
          </div>

          <div className="studio-panel">
            <div className="studio-panel-title"><span><Lightbulb size={15} className="accent" style={{ verticalAlign: '-2px', marginRight: 6 }} />Lights</span><span className="eyebrow">{scene.lights.length}</span></div>
            {scene.lights.length === 0 && <div className="muted fs-12">No lights. The scene will render black except for emissive surfaces. Add a light on the left.</div>}
            <div className="an-light-list">
              {scene.lights.map((l) => (
                <div key={l.id} className="an-light-card">
                  <div className="an-light-head">
                    <strong className="truncate">{l.name}</strong>
                    <Badge tone={l.kind === 'ambient' ? 'purple' : l.kind === 'directional' ? 'green' : l.kind === 'point' ? 'amber' : 'blue'}>{l.kind}</Badge>
                    <button type="button" className="an-outliner-del" onClick={() => removeLight(l.id)} disabled={!canWrite} title="Delete light" aria-label={`Delete ${l.name}`}><Trash2 size={12} /></button>
                  </div>
                  <div className="an-light-row">
                    <label className="an-mini-field an-mini-color">
                      <span>Color</span>
                      <input type="color" value={l.color} disabled={!canWrite} onChange={(e) => updateLight(l.id, { color: e.target.value })} aria-label={`${l.name} color`} />
                    </label>
                    <label className="an-mini-field grow">
                      <span>Intensity</span>
                      <NumInput value={l.intensity} step={0.1} disabled={!canWrite} label={`${l.name} intensity`}
                        onCommit={(n) => updateLight(l.id, { intensity: clamp(n, 0, 500) })} />
                    </label>
                  </div>
                  {l.kind !== 'ambient' && (
                    <div className="an-axis-grid an-light-pos">
                      {[0, 1, 2].map((axis) => (
                        <label key={axis} className="an-axis-input">
                          <span>{['X', 'Y', 'Z'][axis]}</span>
                          <NumInput value={round2(l.position[axis])} step={0.1} disabled={!canWrite} label={`${l.name} position ${['X', 'Y', 'Z'][axis]}`}
                            onCommit={(n) => { const p = [...l.position] as Vec3; p[axis] = n; updateLight(l.id, { position: p }); }} />
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="studio-panel">
            <div className="studio-panel-title"><span><Download size={15} className="accent" style={{ verticalAlign: '-2px', marginRight: 6 }} />Export</span>{activeProject && <Badge tone="neutral">{activeProject.name}</Badge>}</div>
            <div className="an-export-grid">
              <button className="btn btn-primary" onClick={capturePng} disabled={!canWrite || exporting !== null}>
                {exporting === 'png' ? <Spinner size={14} /> : <Camera size={14} />}PNG render
              </button>
              <button className="btn" onClick={exportGlb} disabled={!canWrite || exporting !== null || scene.objects.length === 0} title={scene.objects.length === 0 ? 'Add an object first' : 'Export objects, materials and base transforms as binary glTF'}>
                {exporting === 'glb' ? <Spinner size={14} /> : <Package size={14} />}GLB model
              </button>
              <button className="btn" onClick={exportJson} disabled={!canWrite || exporting !== null}>
                {exporting === 'json' ? <Spinner size={14} /> : <FileJson size={14} />}Scene JSON
              </button>
            </div>
            {exportError && <div className="inline-error"><Info size={14} /><span>{exportError}</span></div>}
            {lastExport && (
              <div className="an-export-result">
                <span className="mono-small">LAST EXPORT</span>
                <a href={lastExport.fileUrl} target="_blank" rel="noreferrer" className="truncate fs-12 fw-550 accent">{lastExport.name}</a>
                <span className="mono-small">Saved to the Asset Library{lastExport.project_id ? ' in this project' : ''}.</span>
              </div>
            )}
            <div className="field-hint">PNG captures the current viewport. GLB contains the visible objects with materials and their base transforms; lights and keyframed motion are not included. Scene JSON stores objects, lights, keyframes and camera for reloading. Exports are saved to the Asset Library and tagged “3d”.</div>
            <InfoNote tone="neutral" icon={<Info size={14} />}>
              This is a browser 3D and keyframe studio. Sculpting, rigging, physics, particles and motion capture are not built in. For those, open the exported GLB in Blender and connect Blender in Settings. Blender is not required for anything on this page.
            </InfoNote>
          </div>
        </aside>
      </div>
    </div>
  );
}
