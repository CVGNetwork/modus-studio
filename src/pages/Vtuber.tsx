import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  PersonStanding, Camera, CameraOff, Video, Square, Play, Pause, Upload, Download, Trash2, Plus, RefreshCw, Star,
  Monitor, SlidersHorizontal, Settings, Sparkles, Smile, Hand, Activity, Clapperboard, Shirt, Glasses, Layers,
  Image as ImageIcon, Box, Puzzle, Check, X, AlertTriangle, Info, Eye, EyeOff, Save, RotateCcw, Gauge, Radio,
  CircleDot, ChevronRight, FileJson, Cpu, Wifi, WifiOff, Palette, Sun, Aperture, FlipHorizontal2, Scissors, Clock,
  PanelRight, Pin, PinOff, Copy, ExternalLink, Maximize2, Minimize2, Link2, ShieldCheck, UploadCloud, Zap, FolderOpen,
  Camera as CameraIcon, Volume2, Accessibility, Dumbbell, Move, Sparkle, Wand2, Crosshair, Lock,
  Keyboard, Gamepad2, MousePointer2, PictureInPicture2, Wrench, ScanFace, Blend, ListTree, FileUp,
  Mic, MicOff, Brush, PenTool, Workflow, Music2, Webcam, AppWindow, Cable, Power, Sliders, Circle,
} from 'lucide-react';
import VtuberOutput from './VtuberOutput';
import { isPopoutWindow, openToolWindow } from '../lib/windows';
import { PageHeader, Badge, Toggle, InfoNote, Spinner, cx } from '../components/ui';
import { VtSection, VtField, VtSelect, VtRange, VtColor, VtText, PosePreviewCanvas, TrackingGraph } from '../components/vtuber/controls';
import { VtuberStage, type DrawingInput, type LipSyncValues, type StageStats, type VtuberStageHandle } from '../components/vtuber/VtuberStage';
import { InteractionNodeEditor } from '../components/vtuber/InteractionPanel';
import type { Asset } from '../lib/types';
import {
  BUILTIN_AVATARS, DEFAULT_DESKTOP, DEFAULT_EXTERNAL, DEFAULT_MOTION, MOTION_SYSTEM_KEYS, OUTPUT_CHANNEL, OUTPUT_STATE_KEY, STORAGE_KEY, clamp01, clampNum, defaultProject, loadProject, saveProject, uid,
  type AccessoryAnchor, type AnimationDef, type AnimationKeyframe, type AvatarAsset, type AvatarKind, type BackgroundMode, type BodyState, type CameraConfig,
  type DesktopSettings, type EquippedAccessory, type ExpressionDef, type ExpressionParams, type ExternalTrackingSettings, type FaceState, type GestureAction, type GestureBinding, type HairPhysics,
  type HandState, type HandsState, type HotkeyBinding, type Look, type MotionClip, type MotionFrame, type MotionSettings, type MotionSystemKey, type Pose2D, type PoseDef, type Scene3DConfig,
  type TrackingFrame, type TrackingProfile, type TrackingSettings, type VtuberPlugin, type VtuberProject, type VrmaClip,
  type AutomationAction, type AutomationActionType, type AutomationEvent, type AutomationFx, type AutomationFxType, type AutomationWorkflow,
  type CreativeMode, type DrawingSettings, type EmoteDef, type MidiBinding, type SfxName,
} from '../lib/vtuber/types';
import {
  AUTOMATION_ACTION_LABELS, AUTOMATION_EVENT_KINDS, AUTOMATION_SCHEMA_EXAMPLE, CREATIVE_MODES, DEFAULT_EMOTES, SFX_LABELS, SFX_NAMES,
  buildAutomationTemplates, conditionMatches, eventMatchesTrigger, newAction, newWorkflow, parseAutomationEvent, playSfxByName, spawnTextForValue, templateText,
} from '../lib/vtuber/interaction';
import {
  EXTERNAL_SCHEMA_EXAMPLE, ExternalTrackingClient, mergeExternalFrame, parseExternalTrackingMessage, type ExternalEvent, type ExternalFrameMeta, type ExternalStatus,
} from '../lib/vtuber/external';
import {
  MOTION_SYSTEM_META, animationLayerWeight, emptyDesktopActivity, partConfidenceSummary, trackingConfidence, type DesktopActivity,
} from '../lib/vtuber/motion';
import {
  autoRig2DImage, inspectFile, loadImageUrl, type AutoRig2DReport, type ImportInspection,
} from '../lib/vtuber/importer';
import {
  ACCESSORY_BY_ID, ACCESSORY_DEFS, ANIMATION_BY_ID, ANIMATION_DEFS, CALIBRATION_KEYS, EXPRESSION_BY_ID, EXPRESSION_DEFS, POSE_BY_ID,
  POSE_CATEGORIES, POSE_DEFS, TRACKING_PROFILES,
} from '../lib/vtuber/data';
import {
  GestureActionEngine, RECOGNIZABLE_GESTURES, TrackingFilter, actionLabel, closeTrackerTasks, detectFrame, detectStillImage, emptyFrame, inferAutoExpression,
  loadTrackerTasks, preprocessCamera, summarizeTrackingFrame,
} from '../lib/vtuber/tracking';
import { applyAnimation, makeMotionFrame, mirrorPose, sampleMotionClip } from '../lib/vtuber/animation';
import {
  PARAM_META, VRM_EXPRESSION_PRESETS, baseExpressionFor, customVrmWeights, expressionLookup, mixExpressionLayers,
} from '../lib/vtuber/expression';
import { interpretVtuberCommand, type AssistantIntent } from '../lib/vtuber/assistant';
import { cameraVideoConstraints, listDevices, type DeviceOption } from '../lib/devices';
import { api, downloadText, fmtTime, formatBytes, uploadAsset } from '../lib/api';
import { useToast, useWorkspace } from '../lib/store';
import type { ModelInfo, VrmaInfo } from '../lib/vtuber/render3d';
import type { VtuberOutputState } from '../lib/vtuber/output';
import '../styles/vtuber.css';

// ---------- Local constants & helpers ----------

type WorkspaceId =
  | 'simple' | 'live' | 'face' | 'hands' | 'mocap' | 'advanced' | 'mixer' | 'external'
  | 'importer' | 'rigging' | 'studio2d' | 'studio3d' | 'avatars' | 'model' | 'expressions' | 'poses' | 'accessories' | 'wardrobe' | 'emotes'
  | 'animation' | 'recording' | 'editing' | 'physics'
  | 'scene' | 'camera' | 'desktop' | 'drawing' | 'interaction' | 'inputs' | 'virtualcam' | 'output' | 'assistant'
  | 'plugins';

const WORKSPACES: { id: WorkspaceId; label: string; group: string; icon: any; hint: string }[] = [
  { id: 'simple', label: 'Simple Start', group: 'Start', icon: Sparkles, hint: 'Pick an avatar, start tracking, choose an expression and open the output.' },
  { id: 'live', label: 'Live Tracking', group: 'Capture', icon: Camera, hint: 'Camera, tracking sources, profiles and quick controls.' },
  { id: 'face', label: 'Face & Lip Sync', group: 'Capture', icon: Smile, hint: 'Webcam face tracking controls plus microphone audio lip sync.' },
  { id: 'hands', label: 'Hand & Finger Tracking', group: 'Capture', icon: Hand, hint: 'Both hands, five fingers per hand, gestures and gesture bindings.' },
  { id: 'mocap', label: 'Full Body & Motion Capture', group: 'Capture', icon: Accessibility, hint: 'Body landmarks, limbs, recording and capture limits.' },
  { id: 'advanced', label: 'Tracking Control Center', group: 'Capture', icon: SlidersHorizontal, hint: 'Camera, calibration, confidence, guides, profiles and image test.' },
  { id: 'mixer', label: 'Motion Priority Mixer', group: 'Capture', icon: Blend, hint: 'Per-system switches, priority, sensitivity, smoothing and blend.' },
  { id: 'external', label: 'External Tracking & VConnect', group: 'Capture', icon: Wifi, hint: 'WebSocket tracking connection manager, input mapping and protocol status.' },
  { id: 'importer', label: 'Model Importer', group: 'Avatar', icon: FileUp, hint: 'Detect, validate and import models; automatic 2D and 3D setup.' },
  { id: 'rigging', label: 'Rigging Studio', group: 'Avatar', icon: Wrench, hint: 'Auto-rig, rig validation, bone list and joint test poses.' },
  { id: 'studio2d', label: '2D Studio', group: 'Avatar', icon: Layers, hint: '2D avatar transform, look, rig and motion controls.' },
  { id: 'studio3d', label: '3D Studio', group: 'Avatar', icon: Box, hint: '3D avatar transform, lighting, camera, rig and VRMA controls.' },
  { id: 'avatars', label: 'Avatar Manager', group: 'Avatar', icon: PersonStanding, hint: 'Built-in avatars, uploads and asset library.' },
  { id: 'model', label: 'Model Properties', group: 'Avatar', icon: ListTree, hint: 'Rig, bone, mesh, material and expression inspection.' },
  { id: 'expressions', label: 'Expression Studio', group: 'Avatar', icon: Smile, hint: 'Presets, layers, manual face sliders and custom VRM maps.' },
  { id: 'poses', label: 'Pose Studio', group: 'Avatar', icon: Move, hint: 'Built-in poses, editing, favorites and import.' },
  { id: 'accessories', label: 'Item & Prop Studio', group: 'Avatar', icon: Glasses, hint: 'Equip, place, scale, rotate and colour avatar accessories and props.' },
  { id: 'wardrobe', label: 'Clothing & Customization', group: 'Avatar', icon: Shirt, hint: 'Outfits, hair, eyes, colours and saved looks.' },
  { id: 'emotes', label: 'Emote Studio', group: 'Avatar', icon: Sparkles, hint: 'Combined expression, pose, animation, sound effect and message emotes.' },
  { id: 'animation', label: 'Animation Studio', group: 'Animate', icon: Clapperboard, hint: 'Procedural animations, keyframe editor, speed and VRMA playback.' },
  { id: 'recording', label: 'Motion Capture Recording', group: 'Animate', icon: CircleDot, hint: 'Record live tracking or test frames into motion clips.' },
  { id: 'editing', label: 'Motion Editing', group: 'Animate', icon: Scissors, hint: 'Trim, mirror, rename, play and export clips.' },
  { id: 'physics', label: 'Physics Studio', group: 'Animate', icon: Sparkle, hint: 'Hair, tail and spring-bone physics profiles.' },
  { id: 'scene', label: 'Background & Environment', group: 'Stage', icon: Sun, hint: 'Backgrounds, floor, shadows and environment presets.' },
  { id: 'camera', label: 'Camera & Lighting', group: 'Stage', icon: Aperture, hint: 'Camera placement, orbit, lights and presets.' },
  { id: 'desktop', label: 'Desktop VTuber', group: 'Stage', icon: Monitor, hint: 'Typing, mouse, click and controller reactions plus a small desktop window where supported.' },
  { id: 'drawing', label: 'Drawing VTuber', group: 'Interact', icon: Brush, hint: 'Pointer, pen pressure and tilt drive the avatar arm; capture a window on the stage monitor.' },
  { id: 'interaction', label: 'Interaction Studio', group: 'Interact', icon: Workflow, hint: 'Visual node workflows that turn events into avatar actions, sounds and effects.' },
  { id: 'inputs', label: 'MIDI & Input Devices', group: 'Interact', icon: Music2, hint: 'Web MIDI controller mapping for notes and control changes.' },
  { id: 'virtualcam', label: 'Virtual Camera & Output', group: 'Stage', icon: Webcam, hint: 'Output pipeline, output formats, browser source and capture limits.' },
  { id: 'output', label: 'Broadcast Output & Recording', group: 'Stage', icon: Monitor, hint: 'Pop-out output, WebM recording and snapshots.' },
  { id: 'assistant', label: 'AI Avatar Assistant', group: 'System', icon: Wand2, hint: 'Local rule-based assistant with preview and undo.' },
  { id: 'plugins', label: 'Plugin Manager & Integrations', group: 'System', icon: Puzzle, hint: 'Declarative JSON action plugins and an honest integration status list.' },
];

const WORKSPACE_GROUPS = ['Start', 'Capture', 'Avatar', 'Animate', 'Interact', 'Stage', 'System'];
const UI_MODES: { id: VtuberProject['uiMode']; label: string; hint: string; land: WorkspaceId }[] = [
  { id: 'simple', label: 'Simple', hint: 'Load an avatar, start tracking and open the output.', land: 'simple' },
  { id: 'advanced', label: 'Advanced', hint: 'Full control over tracking, rigging, physics, animation and output.', land: 'live' },
  { id: 'creator', label: 'Creator', hint: 'Drawing, desktop activity, MIDI, controller and interaction workflows.', land: 'drawing' },
  { id: 'professional', label: 'Pro MoCap', hint: 'Full-body capture, hands, rig validation and motion recording.', land: 'mocap' },
];
const SIMPLE_WORKSPACES: WorkspaceId[] = ['simple', 'avatars', 'importer', 'output', 'assistant'];
const LAYOUT_KEY = 'modus.vtuber.layout.v1';
const LOOKS_KEY = 'modus.vtuber.looks.v1';
const SCENES_KEY = 'modus.vtuber.scenes.v1';
const CAMERAS_KEY = 'modus.vtuber.cameras.v1';
const PHYSICS_PRESETS_KEY = 'modus.vtuber.physics.v1';
const PLUGIN_LOG_KEY = 'modus.vtuber.pluginlog.v1';

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch { return fallback; }
}
function saveJson(key: string, value: any) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}
function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}
function cameraErrorText(e: any): string {
  const name = e?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera access was blocked. Allow camera permission for this site in the browser, then press Start tracking again.';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'No camera was found. Connect a webcam and press Refresh devices.';
  if (name === 'NotReadableError' || name === 'TrackStartError') return 'The camera is busy in another app or could not start. Close other apps that use it and try again.';
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') return 'The selected camera does not support these settings. Choose another resolution or camera.';
  return e?.message || 'The camera could not start.';
}
function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The image could not be loaded.'));
    img.src = url;
  });
}
function yesterdayName(prefix: string): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${prefix}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

const DEFAULT_LOOKS: { id: string; name: string; look: Look }[] = [
  { id: 'look-midnight', name: 'Midnight Red', look: { ...defaultProject().look } },
  { id: 'look-sakura', name: 'Sakura Pop', look: { skin: '#ffe6dc', hairColor: '#ff9ec4', hairShade: '#d65c92', hairStyle: 'twin', eyeColor: '#ff4d8d', eyeStyle: 'round', outfit: 'idol', outfitColor: '#ffd9e8', outfitShade: '#e7a9c2', accent: '#ff3b7f', eyeGlow: 0.8, blush: 0.55 } },
  { id: 'look-cyber', name: 'Cyber Ice', look: { skin: '#f4e4e8', hairColor: '#bfe9ff', hairShade: '#6aa8d8', hairStyle: 'bob', eyeColor: '#29f0ff', eyeStyle: 'sharp', outfit: 'jacket', outfitColor: '#16263a', outfitShade: '#0b1624', accent: '#29f0ff', eyeGlow: 1, blush: 0.2 } },
  { id: 'look-ember', name: 'Ember Gold', look: { skin: '#ebc4a8', hairColor: '#3b2018', hairShade: '#1e0f0b', hairStyle: 'ponytail', eyeColor: '#ffb347', eyeStyle: 'soft', outfit: 'suit', outfitColor: '#3a2618', outfitShade: '#1e130b', accent: '#ffcf4d', eyeGlow: 0.55, blush: 0.3 } },
];

const DEFAULT_SCENE_PRESETS: { id: string; name: string; scene: Scene3DConfig }[] = [
  { id: 'env-neon', name: 'Neon Stage', scene: defaultProject().scene },
  { id: 'env-sunset', name: 'Sunset Glow', scene: { ...defaultProject().scene, background: 'sunset', rimColor: '#ff8a5c', rimLight: 1.5, keyColor: '#ffe1bd' } },
  { id: 'env-green', name: 'Green Screen', scene: { ...defaultProject().scene, background: 'green', floor: false, shadows: false } },
  { id: 'env-transparent', name: 'Clean Transparent', scene: { ...defaultProject().scene, background: 'transparent', floor: false, shadows: false } },
  { id: 'env-dark', name: 'Dark Studio', scene: { ...defaultProject().scene, background: 'dark', rimColor: '#4f9dff', rimLight: 1.1, ambient: 0.5 } },
];

const DEFAULT_CAMERA_PRESETS: { id: string; name: string; camera: CameraConfig; placement: { x: number; y: number; scale: number; rotY: number } }[] = [
  { id: 'cam-bust', name: 'Bust shot', camera: { zoom: 1.25, panX: 0, panY: 0.05, orbitY: 0, orbitX: 2, targetY: 1.28 }, placement: { x: 0, y: 0, scale: 1, rotY: 0 } },
  { id: 'cam-full', name: 'Full body', camera: { zoom: 0.74, panX: 0, panY: -0.05, orbitY: 0, orbitX: 2, targetY: 0.95 }, placement: { x: 0, y: 0, scale: 1, rotY: 0 } },
  { id: 'cam-side', name: 'Three-quarter angle', camera: { zoom: 1.05, panX: 0, panY: 0, orbitY: 26, orbitX: 5, targetY: 1.15 }, placement: { x: 0, y: 0, scale: 1, rotY: 0 } },
  { id: 'cam-wide', name: 'Wide stage', camera: { zoom: 0.62, panX: 0, panY: 0, orbitY: 0, orbitX: 4, targetY: 1.0 }, placement: { x: 0, y: 0, scale: 0.95, rotY: 0 } },
];

const DEFAULT_PHYSICS_PRESETS: { id: string; name: string; physics: HairPhysics }[] = [
  { id: 'phys-natural', name: 'Natural', physics: defaultProject().physics },
  { id: 'phys-calm', name: 'Calm', physics: { enabled: true, hair: true, clothing: true, accessories: true, tail: true, gravity: 0.5, wind: 0.08, stiffness: 0.82, damping: 0.72, elasticity: 0.7 } },
  { id: 'phys-windy', name: 'Windy stage', physics: { enabled: true, hair: true, clothing: true, accessories: true, tail: true, gravity: 0.6, wind: 0.78, stiffness: 0.42, damping: 0.42, elasticity: 1.3 } },
  { id: 'phys-stiff', name: 'Stiff', physics: { enabled: true, hair: true, clothing: true, accessories: true, tail: true, gravity: 0.5, wind: 0.05, stiffness: 0.95, damping: 0.85, elasticity: 0.45 } },
  { id: 'phys-off', name: 'Physics off', physics: { enabled: false, hair: true, clothing: true, accessories: true, tail: true, gravity: 0.55, wind: 0.25, stiffness: 0.6, damping: 0.55, elasticity: 1 } },
];

const OUTFIT_LABELS: Record<Look['outfit'], string> = { hoodie: 'Hoodie', jacket: 'Jacket', idol: 'Idol outfit', dress: 'Dress', suit: 'Suit', sweater: 'Sweater' };
const HAIR_LABELS: Record<Look['hairStyle'], string> = { long: 'Long', twin: 'Twin tails', bob: 'Bob', ponytail: 'Ponytail', short: 'Short', bun: 'Bun' };
const BG_LABELS: Record<BackgroundMode, string> = { transparent: 'Transparent', green: 'Green screen', dark: 'Dark studio', neon: 'Neon stage', sunset: 'Sunset', solid: 'Solid color' };
const ANCHOR_LABELS: Record<AccessoryAnchor, string> = { head: 'Head', face: 'Face', ears: 'Ears', neck: 'Neck', chest: 'Chest', shoulders: 'Shoulders', back: 'Back', hand: 'Hand', waist: 'Waist' };
const GESTURE_LABELS: Record<string, string> = {
  open_palm: 'Open palm', fist: 'Closed fist', pointing: 'Pointing', peace: 'Peace sign', rock: 'Rock sign', ok: 'OK sign', pinch: 'Pinch',
  finger_heart: 'Finger heart', thumbs_up: 'Thumbs up', thumbs_down: 'Thumbs down', two_fingers: 'Two fingers', three_fingers: 'Three fingers',
  four_fingers: 'Four fingers', wave: 'Wave', grab: 'Grab', unknown: 'Unknown',
};
const ACTION_TYPES = ['pose', 'expression', 'animation', 'toggleAccessory', 'background', 'togglePhysics', 'hotkey', 'none'] as const;

// ---------- Small standalone widgets ----------

function PoseCard({ pose, look, active, favorite, onApply, onFavorite }: {
  pose: PoseDef; look: Look; active: boolean; favorite: boolean; onApply: () => void; onFavorite: () => void;
}) {
  return (
    <div className={cx('vt-pose-card', active && 'is-active')}>
      <PosePreviewCanvas look={look} pose={pose.arms2d} />
      <div className="vt-pose-info">
        <div className="vt-pose-name" title={pose.name}>{pose.name}</div>
        <div className="vt-pose-cat">{pose.category}{pose.arms2d.prop && pose.arms2d.prop !== 'none' ? ` · ${pose.arms2d.prop}` : ''}</div>
      </div>
      <div className="vt-pose-actions">
        <button type="button" className={cx('vt-mini-btn', active && 'is-on')} onClick={onApply} title={`Apply ${pose.name}`}>
          {active ? <Check size={13} /> : <Play size={13} />}
        </button>
        <button type="button" className={cx('vt-mini-btn', favorite && 'is-fav')} onClick={onFavorite} title={favorite ? 'Remove from favorites' : 'Add to favorites'}>
          <Star size={13} fill={favorite ? 'currentColor' : 'none'} />
        </button>
      </div>
    </div>
  );
}

function MotionTimeline({ clip, playheadRef, active }: { clip: MotionClip | null; playheadRef: { current: number }; active: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = ref.current;
      if (!c) return;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      const W = c.width, H = c.height;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#0c0d13'; ctx.fillRect(0, 0, W, H);
      if (!clip || !clip.frames.length) {
        ctx.fillStyle = '#7f849b'; ctx.font = '12px ui-monospace, monospace'; ctx.textAlign = 'center';
        ctx.fillText('Select a motion clip to view its timeline', W / 2, H / 2 + 4);
        return;
      }
      const dur = Math.max(0.1, clip.duration);
      const start = clip.trimStart ?? 0, end = clip.trimEnd ?? dur;
      // Frame density bars
      const buckets = 120;
      const weights = new Array(buckets).fill(0);
      for (const f of clip.frames) { const i = Math.min(buckets - 1, Math.max(0, Math.floor((f.t / dur) * buckets))); weights[i] = Math.max(weights[i], f.face ? 1 : f.body ? 0.8 : (f.hands.left || f.hands.right) ? 0.65 : 0.25); }
      const bw = W / buckets;
      weights.forEach((w, i) => {
        if (!w) return;
        ctx.fillStyle = 'rgba(255,51,69,0.75)';
        const bh = w * (H - 34);
        ctx.fillRect(i * bw + 1, H - 8 - bh, Math.max(1, bw - 2), bh);
      });
      ctx.fillStyle = 'rgba(8,9,13,0.62)';
      if (start > 0) ctx.fillRect(0, 0, (start / dur) * W, H);
      if (end < dur) ctx.fillRect((end / dur) * W, 0, W - (end / dur) * W, H);
      ctx.strokeStyle = '#3ee08c'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo((start / dur) * W, 0); ctx.lineTo((start / dur) * W, H); ctx.moveTo((end / dur) * W, 0); ctx.lineTo((end / dur) * W, H); ctx.stroke();
      ctx.fillStyle = '#9aa0b8'; ctx.font = '10px ui-monospace, monospace'; ctx.textAlign = 'left';
      ctx.fillText('0:00', 6, 13); ctx.textAlign = 'right'; ctx.fillText(`${dur.toFixed(1)}s · ${clip.frames.length} frames`, W - 6, 13);
      if (active) {
        const head = Math.max(0, Math.min(dur, playheadRef.current || 0));
        const x = (head / dur) * W;
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(x - 5, 0); ctx.lineTo(x + 5, 0); ctx.lineTo(x, 8); ctx.closePath(); ctx.fill();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [clip, active]);
  return <canvas ref={ref} width={560} height={84} className="vt-timeline-canvas" />;
}

function drawTrackingOverlay(canvas: HTMLCanvasElement, video: HTMLVideoElement, frame: TrackingFrame, s: TrackingSettings) {
  const W = video.videoWidth || 0, H = video.videoHeight || 0;
  if (!W || !H) return;
  if (canvas.width !== W) { canvas.width = W; canvas.height = H; }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, W, H);
  if (s.showGuides) {
    // Camera positioning guide: rule-of-thirds grid, head oval and center line.
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = Math.max(1, W / 900);
    ctx.setLineDash([8, 8]);
    for (const f of [1 / 3, 2 / 3]) {
      ctx.beginPath(); ctx.moveTo(W * f, 0); ctx.lineTo(W * f, H); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, H * f); ctx.lineTo(W, H * f); ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(62,224,140,0.75)'; ctx.lineWidth = Math.max(2, W / 420);
    ctx.beginPath(); ctx.ellipse(W / 2, H * 0.36, W * 0.14, H * 0.2, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,206,77,0.7)'; ctx.beginPath(); ctx.ellipse(W / 2, H * 0.72, W * 0.3, H * 0.24, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(5,6,10,0.66)'; ctx.fillRect(W * 0.3, H * 0.02, W * 0.4, Math.max(22, H * 0.055));
    ctx.fillStyle = '#e8edf8'; ctx.textAlign = 'center'; ctx.font = `${Math.max(11, W / 58)}px ui-monospace, monospace`;
    ctx.fillText('Keep head in the green oval, shoulders and hips inside the amber oval', W / 2, H * 0.02 + Math.max(15, H * 0.038));
    ctx.restore();
  }
  if (!s.showLandmarks && !s.showSkeleton) return;
  const mx = (x: number) => (s.mirror ? 1 - x : x);
  const handConnections = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
  if (s.showLandmarks) {
    const drawHand = (hand: HandState | null, color: string) => {
      if (!hand) return;
      const lms = hand.landmarks.map((p) => [mx(p[0]) * W, p[1] * H]);
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.5, W / 420);
      for (const [a, b] of handConnections) { if (!lms[a] || !lms[b]) continue; ctx.beginPath(); ctx.moveTo(lms[a][0], lms[a][1]); ctx.lineTo(lms[b][0], lms[b][1]); ctx.stroke(); }
      ctx.fillStyle = color;
      for (const p of lms) { ctx.beginPath(); ctx.arc(p[0], p[1], Math.max(2.5, W / 260), 0, Math.PI * 2); ctx.fill(); }
      if (lms[0]) {
        ctx.font = `${Math.max(11, W / 64)}px ui-monospace, monospace`; ctx.fillStyle = '#05060a';
        const label = `${hand.handedness} · ${GESTURE_LABELS[hand.gesture] || hand.gesture}`;
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = 'rgba(5,6,10,0.72)'; ctx.fillRect(lms[0][0] - 4, lms[0][1] - 26, tw + 10, 20);
        ctx.fillStyle = color; ctx.fillText(label, lms[0][0] + 1, lms[0][1] - 11);
      }
    };
    drawHand(frame.hands.left, '#3ee08c'); drawHand(frame.hands.right, '#ffce4d');
  }
  if (frame.body?.detected) {
    const pts = frame.body.points.map((p) => [p.x * W, p.y * H, p.v]);
    const conns = [[11, 12], [11, 23], [12, 24], [23, 24], [11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [0, 11], [0, 12]];
    if (s.showSkeleton) {
      ctx.strokeStyle = '#4f9dff'; ctx.lineWidth = Math.max(2, W / 300);
      for (const [a, b] of conns) {
        if (!pts[a] || !pts[b] || pts[a][2] < 0.25 || pts[b][2] < 0.25) continue;
        ctx.beginPath(); ctx.moveTo(pts[a][0], pts[a][1]); ctx.lineTo(pts[b][0], pts[b][1]); ctx.stroke();
      }
    }
    if (s.showLandmarks) {
      for (const p of pts) {
        if (p[2] < 0.25) continue;
        ctx.fillStyle = p[2] > 0.7 ? '#ffe26a' : '#4f9dff';
        ctx.beginPath(); ctx.arc(p[0], p[1], Math.max(3, W / 240), 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  if (frame.face?.detected) {
    // FaceState has no raw landmarks; draw an orientation marker estimated from tracked head rotation and position.
    const f = frame.face;
    const cx = (s.mirror ? 0.5 - f.x * 0.32 : 0.5 + f.x * 0.32) * W;
    const cy = (0.5 - f.y * 0.32) * H;
    const rx = W * 0.085, ry = H * 0.115;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-f.roll * 32 + f.yaw * 8) * Math.PI / 180);
    ctx.strokeStyle = '#ff3345'; ctx.lineWidth = Math.max(2, W / 320);
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -ry); ctx.lineTo(f.yaw * rx * 0.9, -ry - 16); ctx.stroke();
    ctx.beginPath(); ctx.arc(f.yaw * rx * 0.9, -ry - 16, 4, 0, Math.PI * 2); ctx.fillStyle = '#ff3345'; ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#ff3345'; ctx.font = `${Math.max(11, W / 64)}px ui-monospace, monospace`;
    ctx.fillText(`face · yaw ${Math.round(f.yaw * 100)} · pitch ${Math.round(f.pitch * 100)}`, cx - rx, cy + ry + 20);
  }
  void ctx;
}

// Small real-time readout used in tracking panels.
function fmtSigned(v: number) { return `${v >= 0 ? '+' : ''}${v.toFixed(2)}`; }

const EMPTY_TRACKING_STATS = {
  fps: 0, detectMs: 0, frames: 0, warnings: [] as string[],
  delegates: {} as Partial<Record<'face' | 'hands' | 'pose', 'GPU' | 'CPU'>>,
};
const EMPTY_FRAME: TrackingFrame = emptyFrame();

// =====================================================================================================
export default function VtuberPage() {
  const toast = useToast();
  const toastRef = useRef(toast); toastRef.current = toast;
  const inAppWindow = typeof window !== 'undefined' && isPopoutWindow(window.location.search, window.name);
  const popOutStudio = () => {
    const win = openToolWindow('/vtuber');
    if (win) toast.success('VTuber Studio opened in its own window. It keeps running while you use other MODUS windows.');
    else toast.error('The browser blocked the new window. Allow pop-ups for this site and try again.');
  };
  const { activeProjectId } = useWorkspace();
  const activeProjectIdRef = useRef(activeProjectId); activeProjectIdRef.current = activeProjectId;

  // ---------- Project & persistence ----------
  const [project, setProject] = useState<VtuberProject>(() => loadProject());
  const projectRef = useRef(project); projectRef.current = project;
  const [savedAt, setSavedAt] = useState<number>(0);
  useEffect(() => {
    const t = window.setTimeout(() => { saveProject(project); setSavedAt(Date.now()); }, 280);
    return () => window.clearTimeout(t);
  }, [project]);

  const update = useCallback((patch: Partial<VtuberProject> | ((p: VtuberProject) => Partial<VtuberProject>)) => {
    setProject((prev) => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) }));
  }, []);
  const setLook = (patch: Partial<Look>) => setProject((p) => ({ ...p, look: { ...p.look, ...patch } }));
  const setScene = (patch: Partial<Scene3DConfig>) => setProject((p) => ({ ...p, scene: { ...p.scene, ...patch } }));
  const setCamera = (patch: Partial<CameraConfig>) => setProject((p) => ({ ...p, camera: { ...p.camera, ...patch } }));
  const setPlacement = (patch: Partial<VtuberProject['placement']>) => setProject((p) => ({ ...p, placement: { ...p.placement, ...patch } }));
  const setPhysics = (patch: Partial<HairPhysics>) => setProject((p) => ({ ...p, physics: { ...p.physics, ...patch } }));
  const setTracking = (patch: Partial<TrackingSettings>) => setProject((p) => ({ ...p, tracking: { ...p.tracking, ...patch } }));
  const setOutput = (patch: Partial<VtuberProject['output']>) => setProject((p) => ({ ...p, output: { ...p.output, ...patch } }));
  const setMotion = (patch: Partial<MotionSettings>) => setProject((p) => ({ ...p, motion: { ...p.motion, ...patch } }));
  const setMotionSystem = (key: MotionSystemKey, patch: Partial<MotionSettings['systems'][MotionSystemKey]>) => setProject((p) => ({
    ...p,
    motion: { ...p.motion, systems: { ...p.motion.systems, [key]: { ...p.motion.systems[key], ...patch } } },
  }));
  const setExternal = (patch: Partial<ExternalTrackingSettings>) => setProject((p) => ({ ...p, external: { ...p.external, ...patch } }));
  const setDesktop = (patch: Partial<DesktopSettings>) => setProject((p) => ({ ...p, desktop: { ...p.desktop, ...patch } }));
  const setDrawing = (patch: Partial<DrawingSettings>) => setProject((p) => ({ ...p, drawing: { ...p.drawing, ...patch } }));
  const setAudioLip = (patch: Partial<VtuberProject['audioLip']>) => setProject((p) => ({ ...p, audioLip: { ...p.audioLip, ...patch } }));
  const setAutomation = (patch: Partial<VtuberProject['automation']>) => setProject((p) => ({ ...p, automation: { ...p.automation, ...patch } }));
  const setMidi = (patch: Partial<VtuberProject['midi']>) => setProject((p) => ({ ...p, midi: { ...p.midi, ...patch } }));

  const [workspace, setWorkspace] = useState<WorkspaceId>(() => UI_MODES.find((m) => m.id === project.uiMode)?.land || 'live');
  const [profName, setProfName] = useState('');
  const [avatarQuery, setAvatarQuery] = useState('');
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [libMode, setLibMode] = useState<'models' | 'images'>('models');
  const [newExprName, setNewExprName] = useState('');
  const [addLayerId, setAddLayerId] = useState('happy');
  const [exprHotkeyId, setExprHotkeyId] = useState('happy');
  const [exprHotkeyKey, setExprHotkeyKey] = useState('');
  const [poseCategory, setPoseCategory] = useState('All');
  const [poseQuery, setPoseQuery] = useState('');
  const [customPoseName, setCustomPoseName] = useState('');
  const [poseHotkey, setPoseHotkey] = useState('');
  const [poseImportMsg, setPoseImportMsg] = useState('');
  const [accCategory, setAccCategory] = useState('All');
  const [lookName, setLookName] = useState('');
  const [scenePresetName, setScenePresetName] = useState('');
  const [cameraPresetName, setCameraPresetName] = useState('');
  const [physPresetName, setPhysPresetName] = useState('');
  const [layout, setLayout] = useState<{ leftWidth: number; rightWidth: number }>(() => loadJson(LAYOUT_KEY, { leftWidth: 204, rightWidth: 440 }));
  const [savedLayouts, setSavedLayouts] = useState<Record<string, { leftWidth: number; rightWidth: number }>>(() => ((loadJson(LAYOUT_KEY, { leftWidth: 204, rightWidth: 440 }) as any)?.presets || {}));
  const [layoutName, setLayoutName] = useState('');
  const [customPoseCategory, setCustomPoseCategory] = useState('Custom');
  // ---------- Importer / auto-rig workspace state ----------
  const [importBusy, setImportBusy] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importReport, setImportReport] = useState<ImportInspection | null>(null);
  const [importResult, setImportResult] = useState<{ ok: boolean; title: string; lines: string[]; report?: AutoRig2DReport } | null>(null);
  const [importError, setImportError] = useState('');
  const [spriteCols, setSpriteCols] = useState(1);
  const [spriteRows, setSpriteRows] = useState(1);
  const [spriteFrames, setSpriteFrames] = useState(1);
  const [spriteFps, setSpriteFps] = useState(8);
  const [importAutoRig, setImportAutoRig] = useState(true);
  // ---------- Keyframe animation editor state ----------
  const [newAnimName, setNewAnimName] = useState('');
  const [animDuration, setAnimDuration] = useState(2);
  const [animLoop, setAnimLoop] = useState(true);
  const [animKeyKeys, setAnimKeyKeys] = useState<AnimationKeyframe[]>([
    { t: 0, pose: { arms: [12, 8, 12, 8], lean: 0, bodyY: 0, headTilt: 0, legs: 0, prop: 'none' }, expression: { mouthSmile: 0, mouthOpen: 0, eyeOpen: 1, browUp: 0 } },
    { t: 1, pose: { arms: [70, 95, 70, 95], lean: 0, bodyY: 0, headTilt: 3, legs: 0, prop: 'none' }, expression: { mouthSmile: 0.6, mouthOpen: 0.25, eyeOpen: 0.9, browUp: 0.3 } },
  ]);
  const [selectedAnimKey, setSelectedAnimKey] = useState(0);
  // ---------- External tracking connection state ----------
  const [extStatus, setExtStatus] = useState<ExternalStatus>('off');
  const [extMessage, setExtMessage] = useState('Not connected.');
  const [extMeta, setExtMeta] = useState<ExternalFrameMeta>({ receivedAt: 0, count: 0, lastFields: [], lastError: '' });
  const [extEvents, setExtEvents] = useState<ExternalEvent[]>([]);
  const extClientRef = useRef<ExternalTrackingClient | null>(null);
  const extFrameRef = useRef<TrackingFrame | null>(null);
  const extEnabledRef = useRef(project.external.enabled); extEnabledRef.current = project.external.enabled;
  const extSettingsRef = useRef(project.external); extSettingsRef.current = project.external;
  // ---------- Desktop avatar mode state ----------
  const activityRef = useRef<DesktopActivity>(emptyDesktopActivity());
  const desktopSettingsRef = useRef(project.desktop); desktopSettingsRef.current = project.desktop;
  const [desktopLog, setDesktopLog] = useState<string[]>([]);
  const [desktopOpen, setDesktopOpen] = useState(false);
  const desktopOpenRef = useRef(false); desktopOpenRef.current = desktopOpen;
  const pipWindowRef = useRef<Window | null>(null);
  const pipRootRef = useRef<Root | null>(null);
  // ---------- Interaction FX, drawing, lip sync, MIDI and automation state ----------
  const fxRef = useRef<AutomationFx | null>(null);
  const fxSeqRef = useRef(0);
  const fxQueueRef = useRef<AutomationFx[]>([]);
  const fxFlushRef = useRef<number | null>(null);
  const drawingInputRef = useRef<DrawingInput | null>(null);
  const [drawingReadout, setDrawingReadout] = useState<DrawingInput | null>(null);
  const drawReadoutAtRef = useRef(0);
  const drawingSettingsRef = useRef(project.drawing); drawingSettingsRef.current = project.drawing;
  const [monitorStream, setMonitorStream] = useState<MediaStream | null>(null);
  const monitorStreamRef = useRef<MediaStream | null>(null);
  const lipSyncRef = useRef<LipSyncValues>({ open: 0, wide: 0, round: 0, level: 0, viseme: '-' });
  const [lipUi, setLipUi] = useState<{ active: boolean; open: number; wide: number; round: number; viseme: string; error: string }>({ active: false, open: 0, wide: 0, round: 0, viseme: '-', error: '' });
  const audioLipRef = useRef(project.audioLip); audioLipRef.current = project.audioLip;
  const midiSettingsRef = useRef(project.midi); midiSettingsRef.current = project.midi;
  const [midiSupported] = useState(() => typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator);
  const [midiStatus, setMidiStatus] = useState<'off' | 'connecting' | 'ready' | 'error'>('off');
  const [midiError, setMidiError] = useState('');
  const [midiInputs, setMidiInputs] = useState<string[]>([]);
  const [midiEvents, setMidiEvents] = useState<string[]>([]);
  const [midiLearnId, setMidiLearnId] = useState<string | null>(null);
  const midiLearnRef = useRef<string | null>(null); midiLearnRef.current = midiLearnId;
  const [automationLog, setAutomationLog] = useState<string[]>([]);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState('');
  const workflowLastRunRef = useRef<Record<string, number>>({});
  const automationRef = useRef(project.automation); automationRef.current = project.automation;
  const [emoteName, setEmoteName] = useState('');
  const [emoteIcon, setEmoteIcon] = useState('✨');
  const [emotePose, setEmotePose] = useState('social-wave');
  const [emoteExpr, setEmoteExpr] = useState('happy');
  const [emoteAnim, setEmoteAnim] = useState('anim-wave');
  const [emoteSound, setEmoteSound] = useState<SfxName | 'none'>('chime');
  const [emoteFx, setEmoteFx] = useState<AutomationFxType | 'none'>('spawn');
  const [emoteMessage, setEmoteMessage] = useState('');
  const [emoteHotkey, setEmoteHotkey] = useState('');
  const [rigTestMsg, setRigTestMsg] = useState('');
  const [floatPanel, setFloatPanel] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const layoutSaveTimer = useRef<number | null>(null);
  useEffect(() => {
    if (layoutSaveTimer.current) window.clearTimeout(layoutSaveTimer.current);
    layoutSaveTimer.current = window.setTimeout(() => saveJson(LAYOUT_KEY, { ...layout, presets: savedLayouts }), 250);
    return () => { if (layoutSaveTimer.current) window.clearTimeout(layoutSaveTimer.current); };
  }, [layout, savedLayouts]);

  // ---------- Derived avatar / expression / pose state ----------
  const avatars = useMemo(() => [...BUILTIN_AVATARS, ...project.customAvatars], [project.customAvatars]);
  const activeAvatar: AvatarAsset = avatars.find((a) => a.id === project.activeAvatarId) || avatars[0];
  const activeAvatarRef = useRef(activeAvatar); activeAvatarRef.current = activeAvatar;
  const [imageEl, setImageEl] = useState<HTMLImageElement | null>(null);

  const exprLookup = useMemo(() => expressionLookup(project.customExpressions), [project.customExpressions]);
  const allExpressions = useMemo(() => [...EXPRESSION_DEFS, ...project.customExpressions], [project.customExpressions]);
  const baseExpression = useMemo(() => baseExpressionFor(project, exprLookup), [project, exprLookup]);
  const baseExpressionRef = useRef(baseExpression); baseExpressionRef.current = baseExpression;
  const [vrmManualWeights, setVrmManualWeights] = useState<Record<string, number>>({});
  const customExprWeights = useMemo(() => customVrmWeights(project, exprLookup, vrmManualWeights), [project, exprLookup, vrmManualWeights]);
  const customExprWeightsRef = useRef(customExprWeights); customExprWeightsRef.current = customExprWeights;

  const allPoseDefs = useMemo(() => [...POSE_DEFS, ...project.customPoses], [project.customPoses]);
  const poseLookup = useMemo(() => Object.fromEntries(allPoseDefs.map((p) => [p.id, p])) as Record<string, PoseDef>, [allPoseDefs]);
  const [poseOverride, setPoseOverride] = useState<Pose2D | null>(null);
  const poseTarget: Pose2D = poseOverride ?? poseLookup[project.activePoseId]?.arms2d ?? poseLookup['stand-neutral'].arms2d;
  const poseTargetRef = useRef(poseTarget); poseTargetRef.current = poseTarget;
  const allAnimations = useMemo(() => [...ANIMATION_DEFS, ...project.customAnimations], [project.customAnimations]);
  const animationLookup = useMemo(() => ({ ...ANIMATION_BY_ID, ...Object.fromEntries(project.customAnimations.map((a) => [a.id, a])) }) as Record<string, AnimationDef>, [project.customAnimations]);
  const animationLookupRef = useRef(animationLookup); animationLookupRef.current = animationLookup;

  // ---------- localStorage-backed libraries ----------
  const [savedLooks, setSavedLooks] = useState<{ id: string; name: string; look: Look; accessories?: EquippedAccessory[] }[]>(() => loadJson(LOOKS_KEY, DEFAULT_LOOKS));
  const [savedScenes, setSavedScenes] = useState<{ id: string; name: string; scene: Scene3DConfig }[]>(() => loadJson(SCENES_KEY, DEFAULT_SCENE_PRESETS));
  const [savedCameras, setSavedCameras] = useState<{ id: string; name: string; camera: CameraConfig; placement: { x: number; y: number; scale: number; rotY: number } }[]>(() => loadJson(CAMERAS_KEY, DEFAULT_CAMERA_PRESETS));
  const [physicsPresets, setPhysicsPresets] = useState<{ id: string; name: string; physics: HairPhysics }[]>(() => loadJson(PHYSICS_PRESETS_KEY, DEFAULT_PHYSICS_PRESETS));
  useEffect(() => saveJson(LOOKS_KEY, savedLooks), [savedLooks]);
  useEffect(() => saveJson(SCENES_KEY, savedScenes), [savedScenes]);
  useEffect(() => saveJson(CAMERAS_KEY, savedCameras), [savedCameras]);
  useEffect(() => saveJson(PHYSICS_PRESETS_KEY, physicsPresets), [physicsPresets]);

  // ---------- Stage / model state ----------
  const stageRef = useRef<VtuberStageHandle | null>(null);
  const [stageReady, setStageReady] = useState(false);
  const [stageStats, setStageStats] = useState<StageStats>({ fps: 0, frameMs: 0, mode: '2d', resolution: '1280×720', renderer: 'Canvas 2D vector rig' });
  const [modelInfo, setModelInfo] = useState<ModelInfo | null>(null);
  const [modelError, setModelError] = useState('');
  const [modelLoadingId, setModelLoadingId] = useState('');
  const [meshVisible, setMeshVisible] = useState<Record<number, boolean>>({});
  const [animationNonce, setAnimationNonce] = useState(0);
  const [vrmaState, setVrmaState] = useState<{ clipId: string; url: string; name: string; duration: number; speed: number; playing: boolean; seq: number } | null>(null);
  const vrmaStateRef = useRef(vrmaState); vrmaStateRef.current = vrmaState;
  const [vrmaBusy, setVrmaBusy] = useState(false);

  const handleModelInfo = useCallback((avatarId: string, info: ModelInfo | null, error: string | null) => {
    const av = activeAvatarRef.current;
    if (av.kind !== 'vrm' && av.kind !== 'gltf') {
      setModelInfo(null); setModelError(''); setModelLoadingId('');
      return;
    }
    if (error) { setModelError(error); setModelInfo(null); setModelLoadingId(''); return; }
    if (info) { setModelInfo(info); setModelError(''); setModelLoadingId(''); setMeshVisible({}); }
    else { setModelInfo(null); setModelError(''); setModelLoadingId(avatarId); }
  }, []);
  const handleStageStats = useCallback((s: StageStats) => setStageStats(s), []);
  const handleAnimationFinished = useCallback((id: string) => {
    setProject((p) => (p.activeAnimationId === id ? { ...p, activeAnimationId: 'anim-idle' } : p));
  }, []);

  // PNG image avatar loading.
  useEffect(() => {
    const av = activeAvatar;
    if (av.kind !== 'image' || !av.url) { setImageEl(null); return; }
    let cancelled = false;
    loadImageElement(av.url).then((img) => { if (!cancelled) setImageEl(img); }).catch(() => { if (!cancelled) setImageEl(null); });
    return () => { cancelled = true; };
  }, [activeAvatar.id, activeAvatar.kind, activeAvatar.url]);
  // Clear VRMA when the avatar changes.
  useEffect(() => {
    setVrmaState(null);
  }, [activeAvatar.id]);

  // ---------- Asset library ----------
  const [assets, setAssets] = useState<Asset[]>([]);
  const [assetsLoading, setAssetsLoading] = useState(false);
  const loadAssets = useCallback(async () => {
    setAssetsLoading(true);
    try {
      const d = await api('/api/assets?limit=400');
      setAssets(Array.isArray(d.assets) ? d.assets : []);
    } catch { /* library optional */ } finally { setAssetsLoading(false); }
  }, []);
  useEffect(() => { void loadAssets(); }, [loadAssets]);

  // ---------- Camera & live tracking ----------
  const rootRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const startTokenRef = useRef(0);
  const startingRef = useRef(false);
  const detectTimerRef = useRef<number | null>(null);
  const detectStopRef = useRef<(() => void) | null>(null);
  const filterRef = useRef<TrackingFilter>(new TrackingFilter());
  const gestureEngineRef = useRef<GestureActionEngine>(new GestureActionEngine());
  const liveFrameRef = useRef<TrackingFrame>(EMPTY_FRAME);
  const overrideFrameRef = useRef<TrackingFrame | null>(null);
  const pointerLookRef = useRef<{ x: number; y: number } | null>(null);
  const paneVisibleRef = useRef(true);
  const camStateRef = useRef<'off' | 'starting' | 'on' | 'error'>('off');
  const [camState, setCamState] = useState<'off' | 'starting' | 'on' | 'error'>('off');
  const [camError, setCamError] = useState('');
  const [camWarning, setCamWarning] = useState('');
  const [devices, setDevices] = useState<DeviceOption[]>([]);
  const [trackStats, setTrackStats] = useState(EMPTY_TRACKING_STATS);
  const [liveSnap, setLiveSnap] = useState<TrackingFrame>(EMPTY_FRAME);
  const [delegateInfo, setDelegateInfo] = useState<Partial<Record<'face' | 'hands' | 'pose', 'GPU' | 'CPU'>>>({});
  const [autoExprId, setAutoExprId] = useState<string | null>(null);
  const autoExprIdRef = useRef<string | null>(null);
  const gestureLogRef = useRef<string[]>([]);
  const [gestureLog, setGestureLog] = useState<string[]>([]);
  const [stillResult, setStillResult] = useState<{ summary: string; tookMs: number; delegates: Record<string, string>; face: boolean; hands: number; body: boolean } | null>(null);
  const [stillBusy, setStillBusy] = useState(false);
  const stillClearTimerRef = useRef<number | null>(null);
  const settingsRef = useRef(project.tracking); settingsRef.current = project.tracking;
  const bindingsRef = useRef(project.gestureBindings); bindingsRef.current = project.gestureBindings;
  const autoExprEnabledRef = useRef(project.expressionAuto); autoExprEnabledRef.current = project.expressionAuto;

  const refreshDevices = useCallback(async () => {
    try {
      const d = await listDevices();
      setDevices(d.cameras);
      if (d.unsupported) setCamWarning('This browser does not support camera enumeration. Use a current Chrome, Edge or Firefox.');
    } catch { /* ignore */ }
  }, []);

  const stopDetectLoop = useCallback(() => {
    if (detectStopRef.current) { detectStopRef.current(); detectStopRef.current = null; }
    if (detectTimerRef.current !== null) { window.clearTimeout(detectTimerRef.current); detectTimerRef.current = null; }
  }, []);

  const stopCamera = useCallback(() => {
    startTokenRef.current++;
    startingRef.current = false;
    stopDetectLoop();
    if (streamRef.current) { streamRef.current.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } }); streamRef.current = null; }
    const video = videoRef.current;
    if (video) { try { video.pause(); } catch { /* ignore */ } video.srcObject = null; }
    const overlay = overlayRef.current;
    if (overlay) { const ctx = overlay.getContext('2d'); ctx?.clearRect(0, 0, overlay.width, overlay.height); }
    camStateRef.current = 'off'; setCamState('off');
    liveFrameRef.current = EMPTY_FRAME; setLiveSnap(EMPTY_FRAME);
    autoExprIdRef.current = null; setAutoExprId(null);
    setTrackStats(EMPTY_TRACKING_STATS);
  }, [stopDetectLoop]);

  const startDetectLoop = useCallback(() => {
    stopDetectLoop();
    let stopped = false;
    detectStopRef.current = () => { stopped = true; };
    let statAt = performance.now();
    let frames = 0, msSum = 0, lastSnap = 0;

    const tick = () => {
      if (stopped) return;
      const t0 = performance.now();
      const video = videoRef.current;
      const s = settingsRef.current;
      let warnings: string[] = [];
      if (paneVisibleRef.current && video && video.readyState >= 2 && video.videoWidth > 0 && (s.faceEnabled || s.handsEnabled || s.bodyEnabled)) {
        try {
          const detectionSource = preprocessCamera(video, s.brightness, s.contrast);
          const res = detectFrame(detectionSource, t0, s);
          warnings = res.warnings;
          const filtered = filterRef.current.apply(res.frame, s);
          let frame: TrackingFrame = {
            face: s.faceEnabled ? filtered.face : null,
            hands: s.handsEnabled ? filtered.hands : { left: null, right: null },
            body: s.bodyEnabled ? filtered.body : null,
            ts: filtered.ts,
          };
          // External tracking input (WebSocket JSON), merged by mapping and source priority.
          if (extEnabledRef.current && extFrameRef.current) {
            frame = mergeExternalFrame(frame, extFrameRef.current, extSettingsRef.current, t0);
          }
          liveFrameRef.current = frame;
          // Auto expression from facial emotion cues.
          if (autoExprEnabledRef.current) {
            const inferred = s.faceEnabled ? inferAutoExpression(frame.face, s.expressionThreshold) : null;
            if (inferred !== autoExprIdRef.current) {
              autoExprIdRef.current = inferred;
              setAutoExprId(inferred);
              if (inferred) setProject((p) => ({ ...p, expressionMix: [{ id: inferred, weight: 1 }] }));
              else if (s.expressionThreshold && autoExprIdRef.current === null) setProject((p) => (p.expressionMix.length === 1 && p.expressionMix[0].id !== 'neutral' && p.expressionMix[0].id !== 'custom' ? { ...p, expressionMix: [{ id: 'neutral', weight: 1 }] } : p));
            }
          }
          // Gesture actions.
          if (s.handsEnabled) {
            const fired = gestureEngineRef.current.evaluate(frame.hands, bindingsRef.current, s, t0);
            for (const ev of fired) {
              const stamp = `${new Date().toLocaleTimeString()} · ${ev.gesture.replace(/_/g, ' ')} → ${actionLabel(ev.binding.action)}`;
              gestureLogRef.current = [stamp, ...gestureLogRef.current].slice(0, 6);
              setGestureLog(gestureLogRef.current);
              applyActionRef.current(ev.binding.action, `Gesture ${ev.gesture.replace(/_/g, ' ')}`, 0);
              if (projectRef.current.automation.enabled) dispatchAutomationEventRef.current({ eventKind: 'gesture', text: ev.gesture, ts: Date.now() });
            }
          }
          // Motion capture recording (15 fps default). Only runs after the user presses Record.
          const rec = recordingRef.current;
          if (rec) {
            const elapsed = (t0 - rec.startedAt) / 1000;
            if (elapsed - rec.lastT >= 1 / rec.fps - 0.002) {
              rec.lastT = elapsed;
              rec.frames.push(makeMotionFrame(elapsed, frame, { expression: projectRef.current.expressionMix[0]?.id, pose: projectRef.current.activePoseId }));
            }
          }
          drawTrackingOverlay(overlayRef.current || document.createElement('canvas'), video, frame, s);
          if (t0 - lastSnap >= 180) { lastSnap = t0; setLiveSnap({ face: frame.face, hands: frame.hands, body: frame.body, ts: frame.ts }); }
          frames++;
        } catch (e: any) {
          warnings = [`Detection: ${e?.message || 'failed'}`];
        }
      }
      msSum += performance.now() - t0;
      const now = performance.now();
      if (now - statAt >= 500) {
        const fps = Math.round((frames * 1000) / Math.max(1, now - statAt));
        const avg = frames ? msSum / frames : 0;
        const loaded = { face: settingsRef.current.faceEnabled, hands: settingsRef.current.handsEnabled, body: settingsRef.current.bodyEnabled };
        void loaded;
        setTrackStats((prev) => ({ ...prev, fps, detectMs: Math.round(avg * 10) / 10, frames: prev.frames + frames, warnings }));
        frames = 0; msSum = 0; statAt = now;
      }
      const interval = 1000 / clampNum(settingsRef.current.fps || 24, 5, 60);
      const spent = performance.now() - t0;
      detectTimerRef.current = window.setTimeout(tick, Math.max(0, interval - spent));
    };
    detectTimerRef.current = window.setTimeout(tick, 0);
  }, [stopDetectLoop]);

  const startCamera = useCallback(async () => {
    if (startingRef.current || streamRef.current) return;
    const s = settingsRef.current;
    if (!s.faceEnabled && !s.handsEnabled && !s.bodyEnabled) {
      camStateRef.current = 'error'; setCamState('error');
      setCamError('Enable Face, Hands or Body tracking before you start the camera.');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      camStateRef.current = 'error'; setCamState('error'); setCamError('This browser cannot access a camera. Use a current desktop browser on localhost or HTTPS.');
      return;
    }
    const token = ++startTokenRef.current;
    startingRef.current = true;
    camStateRef.current = 'starting'; setCamState('starting'); setCamError(''); setCamWarning('');
    try {
      const devs = await listDevices();
      setDevices(devs.cameras);
      const res = s.resolution === '1080' ? { w: 1920, h: 1080 } : s.resolution === '720' ? { w: 1280, h: 720 } : { w: 640, h: 480 };
      const base = s.cameraId ? { deviceId: { ideal: s.cameraId } } : cameraVideoConstraints({ facingMode: 'user' });
      const constraints: MediaTrackConstraints = { ...base, width: { ideal: res.w }, height: { ideal: res.h }, frameRate: { ideal: s.fps, max: 60 } };
      const stream = await navigator.mediaDevices.getUserMedia({ video: constraints, audio: false });
      if (token !== startTokenRef.current) { stream.getTracks().forEach((t) => t.stop()); return; }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error('The camera preview element is not ready. Open Live Tracking Studio and try again.');
      video.srcObject = stream;
      video.muted = true; video.playsInline = true;
      try { await video.play(); } catch { /* autoplay may wait for metadata */ }
      await new Promise<void>((resolve) => {
        if (video.readyState >= 2 && video.videoWidth > 0) { resolve(); return; }
        const done = () => resolve();
        video.addEventListener('loadedmetadata', done, { once: true });
        window.setTimeout(resolve, 2500);
      });
      const modes: ('face' | 'hands' | 'pose')[] = [];
      if (s.faceEnabled) modes.push('face');
      if (s.handsEnabled) modes.push('hands');
      if (s.bodyEnabled) modes.push('pose');
      const loaded = await loadTrackerTasks(modes, s.delegate);
      if (token !== startTokenRef.current) return;
      setDelegateInfo(loaded.delegates);
      filterRef.current = new TrackingFilter();
      gestureEngineRef.current = new GestureActionEngine();
      startingRef.current = false;
      camStateRef.current = 'on'; setCamState('on');
      startDetectLoop();
      toastRef.current.success(`Camera tracking started (${modes.join(', ')}).`);
    } catch (e: any) {
      if (token !== startTokenRef.current) return;
      startingRef.current = false;
      if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
      if (videoRef.current) videoRef.current.srcObject = null;
      camStateRef.current = 'error'; setCamState('error');
      setCamError(`Tracking could not start. ${cameraErrorText(e)}`);
    }
  }, [startDetectLoop]);

  const startCameraRef = useRef(startCamera); startCameraRef.current = startCamera;
  const stopCameraRef = useRef(stopCamera); stopCameraRef.current = stopCamera;
  const restartCamera = useCallback(() => {
    stopCameraRef.current();
    window.setTimeout(() => { void startCameraRef.current(); }, 140);
  }, []);

  // Load tracker tasks for trackers or delegate that change while the camera is running.
  useEffect(() => {
    if (camStateRef.current !== 'on') return;
    const s = project.tracking;
    const modes: ('face' | 'hands' | 'pose')[] = [];
    if (s.faceEnabled) modes.push('face');
    if (s.handsEnabled) modes.push('hands');
    if (s.bodyEnabled) modes.push('pose');
    if (!modes.length) return;
    let cancelled = false;
    loadTrackerTasks(modes, s.delegate).then((res) => { if (!cancelled) { setDelegateInfo(res.delegates); setCamWarning((w) => (w.startsWith('Tracker') ? '' : w)); } })
      .catch((e: any) => { if (!cancelled) setCamWarning(`Tracker could not load: ${e?.message || 'unknown error'}. Check the camera and try again.`); });
    return () => { cancelled = true; };
  }, [project.tracking.faceEnabled, project.tracking.handsEnabled, project.tracking.bodyEnabled, project.tracking.delegate]);

  // Restart camera when the selected device or resolution changes.
  const prevCamKeyRef = useRef(`${project.tracking.cameraId}|${project.tracking.resolution}`);
  useEffect(() => {
    const key = `${project.tracking.cameraId}|${project.tracking.resolution}`;
    if (key === prevCamKeyRef.current) return;
    prevCamKeyRef.current = key;
    if (camStateRef.current === 'on') restartCamera();
  }, [project.tracking.cameraId, project.tracking.resolution, restartCamera]);

  // Stop the camera if the studio pane is hidden (switching MODUS tabs) — camera never runs in the background.
  useEffect(() => {
    refreshDevices();
    const el = rootRef.current?.closest('[data-keepalive-pane]') as HTMLElement | null;
    if (!el) return;
    const check = () => {
      const hidden = el.hasAttribute('hidden') || el.getAttribute('data-active') === 'false';
      paneVisibleRef.current = !hidden;
      if (hidden && camStateRef.current !== 'off') stopCameraRef.current();
    };
    check();
    const obs = new MutationObserver(check);
    obs.observe(el, { attributes: true, attributeFilter: ['hidden', 'data-active'] });
    return () => obs.disconnect();
  }, [refreshDevices]);

  // Unmount cleanup: stop camera, recording and output window.
  useEffect(() => () => {
    startTokenRef.current++;
    if (detectStopRef.current) detectStopRef.current();
    if (detectTimerRef.current !== null) window.clearTimeout(detectTimerRef.current);
    if (streamRef.current) streamRef.current.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') { try { mediaRecRef.current.stop(); } catch { /* ignore */ } }
    if (outputPopupRef.current) { try { outputPopupRef.current.close(); } catch { /* ignore */ } }
    if (stillClearTimerRef.current) window.clearTimeout(stillClearTimerRef.current);
  }, []);

  // ---------- Motion recording state (refs used by the detect loop) ----------
  const [recordingName, setRecordingName] = useState('Motion capture');
  const [recordFps, setRecordFps] = useState(15);
  const recordingNameRef = useRef(recordingName); recordingNameRef.current = recordingName;
  const recordFpsRef = useRef(recordFps); recordFpsRef.current = recordFps;
  const [recState, setRecState] = useState<'idle' | 'recording'>('idle');
  const [recElapsed, setRecElapsed] = useState(0);
  const [recFrameCount, setRecFrameCount] = useState(0);
  const recordingRef = useRef<{ startedAt: number; fps: number; frames: MotionFrame[]; lastT: number; name: string } | null>(null);

  useEffect(() => {
    if (recState !== 'recording') return;
    const t = window.setInterval(() => {
      const r = recordingRef.current;
      if (r) { setRecElapsed((performance.now() - r.startedAt) / 1000); setRecFrameCount(r.frames.length); }
    }, 150);
    return () => window.clearInterval(t);
  }, [recState]);

  function startMotionRecording() {
    if (camStateRef.current !== 'on') { toast.error('Start camera tracking before recording motion.'); return; }
    if (recordingRef.current) return;
    const s = settingsRef.current;
    if (!s.faceEnabled && !s.handsEnabled && !s.bodyEnabled) { toast.error('Enable at least one tracker before recording.'); return; }
    recordingRef.current = { startedAt: performance.now(), fps: clampNum(recordFpsRef.current, 5, 30), frames: [], lastT: -1, name: recordingNameRef.current.trim() || yesterdayName('Motion') };
    setRecElapsed(0); setRecFrameCount(0); setRecState('recording');
    toast.info('Motion recording started. Recording captures tracking data locally, not camera video.');
  }
  function stopMotionRecording() {
    const rec = recordingRef.current;
    recordingRef.current = null;
    setRecState('idle');
    if (!rec) return;
    const duration = Math.max(0.1, Math.round((rec.frames[rec.frames.length - 1]?.t ?? 0) * 100) / 100);
    if (rec.frames.length < 2) { toast.info('Recording was too short to save.'); setRecElapsed(0); setRecFrameCount(0); return; }
    const clip: MotionClip = {
      id: uid('clip'), name: rec.name, duration, fps: rec.fps, createdAt: new Date().toISOString(), frames: rec.frames,
      source: 'webcam', fpsPlayback: 1, loop: true, mirror: false, trimStart: 0, trimEnd: duration,
    };
    setProject((p) => ({ ...p, motionClips: [clip, ...p.motionClips] }));
    setSelectedClipId(clip.id);
    setRecElapsed(0); setRecFrameCount(0);
    toast.success(`Saved motion clip "${clip.name}" (${clip.frames.length} frames, ${duration.toFixed(1)}s).`);
  }

  // ---------- Motion clip selection & playback ----------
  const [selectedClipId, setSelectedClipId] = useState<string>('');
  const selectedClip = useMemo(() => project.motionClips.find((c) => c.id === selectedClipId) || project.motionClips[0] || null, [project.motionClips, selectedClipId]);
  const selectedClipRef = useRef(selectedClip); selectedClipRef.current = selectedClip;
  const [playback, setPlayback] = useState<{ clipId: string; playing: boolean } | null>(null);
  const playbackTimeRef = useRef<{ base: number; startedAt: number; head: number }>({ base: 0, startedAt: 0, head: 0 });
  const playheadRef = useRef(0);
  const lastPlayedFrameRef = useRef<TrackingFrame | null>(null);

  useEffect(() => {
    if (!playback?.playing) return;
    const clipId = playback.clipId;
    playbackTimeRef.current = { base: playbackTimeRef.current.base || 0, startedAt: performance.now(), head: 0 };
    let raf = 0;
    let done = false;
    const tick = (now: number) => {
      if (done) return;
      const clip = projectRef.current.motionClips.find((c) => c.id === clipId);
      if (!clip) { overrideFrameRef.current = null; setPlayback(null); return; }
      const clock = playbackTimeRef.current;
      const elapsed = clock.base + (now - clock.startedAt) / 1000;
      const res = sampleMotionClip(clip, elapsed, clip.fpsPlayback || 1, Boolean(clip.mirror));
      overrideFrameRef.current = res.frame; lastPlayedFrameRef.current = res.frame;
      clock.head = res.localTime; playheadRef.current = res.localTime;
      if (res.finished && !clip.loop) {
        done = true; overrideFrameRef.current = null; setPlayback({ clipId, playing: false });
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); };
  }, [playback?.playing, playback?.clipId]);

  function playClip(clip: MotionClip | null) {
    if (!clip) { toast.error('Select a motion clip first.'); return; }
    if (camStateRef.current === 'on') toast.info('Motion clip playback overrides live tracking while it plays.');
    playbackTimeRef.current = { base: 0, startedAt: performance.now(), head: clip.trimStart ?? 0 };
    overrideFrameRef.current = null;
    setSelectedClipId(clip.id);
    setPlayback({ clipId: clip.id, playing: true });
  }
  function pauseClip() {
    if (!playback) return;
    const clock = playbackTimeRef.current;
    clock.base = clock.base + (performance.now() - clock.startedAt) / 1000;
    setPlayback({ clipId: playback.clipId, playing: false });
  }
  function resumeClip() {
    if (!playback) return;
    if (playbackTimeRef.current.head >= 0 && playbackTimeRef.current.base > 0) {
      // Editing the clip while paused may have changed the trim range; clamp back into the clip.
      const clip = projectRef.current.motionClips.find((c) => c.id === playback.clipId);
      const end = clip ? (clip.trimEnd ?? clip.duration) : 0;
      if (end && playbackTimeRef.current.base > end) playbackTimeRef.current.base = clip?.trimStart ?? 0;
    }
    setPlayback({ clipId: playback.clipId, playing: true });
  }
  function stopClip() {
    overrideFrameRef.current = null; lastPlayedFrameRef.current = null; playheadRef.current = 0;
    playbackTimeRef.current = { base: 0, startedAt: 0, head: 0 };
    setPlayback(null);
  }
  function patchClip(id: string, patch: Partial<MotionClip>) {
    setProject((p) => ({ ...p, motionClips: p.motionClips.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  }
  function deleteClip(id: string) {
    if (playback?.clipId === id) stopClip();
    setProject((p) => ({ ...p, motionClips: p.motionClips.filter((c) => c.id !== id) }));
    toast.info('Motion clip deleted.');
  }

  // ---------- VRMA ----------
  async function playVrmaClip(clip: VrmaClip) {
    if (activeAvatarRef.current.kind !== 'vrm') { toast.error('VRMA animations need an active VRM avatar (not a 2D rig or a non-VRM 3D model).'); return; }
    if (!modelInfo || modelLoadingId) { toast.info('Wait until the VRM model has finished loading, then try again.'); return; }
    const stage = stageRef.current;
    if (!stage) return;
    const url = clip.builtinUrl || assets.find((a) => a.id === clip.assetId)?.fileUrl || `/api/assets/${clip.assetId}/file`;
    setVrmaBusy(true);
    try {
      const info: VrmaInfo = await stage.loadVrma(url, clip.name);
      setVrmaState((prev) => ({ clipId: clip.id, url, name: clip.name, duration: info.duration, speed: prev?.speed ?? 1, playing: true, seq: (prev?.seq || 0) + 1 }));
      toast.success(`Playing VRMA animation "${clip.name}" (${info.duration}s, ${info.tracks} tracks).`);
    } catch (e: any) {
      toast.error(e?.message || 'The VRMA animation could not be loaded.');
    } finally { setVrmaBusy(false); }
  }
  function stopVrmaPlayback() {
    try { stageRef.current?.stopVrma(); } catch { /* ignore */ }
    setVrmaState(null);
  }
  function setVrmaSpeed(speed: number) {
    setVrmaState((s) => { if (!s) return s; try { stageRef.current?.setVrmaPlayback(speed, s.playing); } catch { /* ignore */ } return { ...s, speed }; });
  }
  function toggleVrmaPlaying() {
    setVrmaState((s) => { if (!s) return s; const playing = !s.playing; try { stageRef.current?.setVrmaPlayback(s.speed, playing); } catch { /* ignore */ } return { ...s, playing }; });
  }

  // ---------- Output window & publishing ----------
  const outputChannelRef = useRef<BroadcastChannel | null>(null);
  const outputPopupRef = useRef<Window | null>(null);
  const [outputOpen, setOutputOpen] = useState(false);
  const lastOutputRef = useRef<VtuberOutputState | null>(null);
  const lastStoredAtRef = useRef(0);

  const buildOutputState = useCallback((): VtuberOutputState => {
    const p = projectRef.current;
    const lookup = expressionLookup(p.customExpressions);
    return {
      ts: Date.now(),
      avatar: activeAvatarRef.current,
      look: p.look,
      expression: baseExpressionFor(p, lookup),
      customExpressions: customVrmWeights(p, lookup, vrmManualWeightsRef.current),
      poseTarget: poseTargetRef.current,
      poseTransitionMs: p.poseTransitionMs,
      animationId: p.activeAnimationId,
      animationSpeed: p.animationSpeed,
      animationIntensity: p.animationIntensity,
      animationNonce: animationNonceRef.current,
      customAnimations: p.customAnimations,
      accessories: p.accessories,
      physics: p.physics,
      scene: p.scene,
      camera: p.camera,
      placement: p.placement,
      mirror: p.tracking.mirror,
      resolution: p.output.resolution,
      outputBackground: p.output.background,
      outputMirror: p.output.mirror,
      showBanner: p.output.showBanner,
      bannerText: p.output.bannerText,
      vrma: activeAvatarRef.current.kind === 'vrm' && vrmaStateRef.current
        ? { url: vrmaStateRef.current.url, name: vrmaStateRef.current.name, speed: vrmaStateRef.current.speed, playing: vrmaStateRef.current.playing, seq: vrmaStateRef.current.seq }
        : null,
      live: liveFrameRef.current,
      override: overrideFrameRef.current,
      motion: p.motion,
      activity: { ...activityRef.current },
      desktopActive: desktopOpenRef.current || p.desktop.enabled,
      desktopBackground: p.desktop.background,
      lipSync: { open: lipSyncRef.current.open, wide: lipSyncRef.current.wide, round: lipSyncRef.current.round, viseme: lipSyncRef.current.viseme },
    };
  }, []);
  const animationNonceRef = useRef(animationNonce); animationNonceRef.current = animationNonce;
  const vrmManualWeightsRef = useRef(vrmManualWeights); vrmManualWeightsRef.current = vrmManualWeights;
  const publishOutputNow = useCallback((forceStore = false) => {
    const state = buildOutputState();
    lastOutputRef.current = state;
    try { outputChannelRef.current?.postMessage({ type: 'state', state }); } catch { /* ignore */ }
    const now = Date.now();
    if (forceStore || now - lastStoredAtRef.current > 900) {
      lastStoredAtRef.current = now;
      try { localStorage.setItem(OUTPUT_STATE_KEY, JSON.stringify(state)); } catch { /* quota */ }
    }
  }, [buildOutputState]);
  const publishOutputNowRef = useRef(publishOutputNow); publishOutputNowRef.current = publishOutputNow;

  useEffect(() => {
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(OUTPUT_CHANNEL);
      outputChannelRef.current = bc;
      bc.onmessage = (ev: MessageEvent) => {
        if (ev.data?.type === 'hello') { publishOutputNowRef.current(true); }
      };
    } catch { /* BroadcastChannel not supported */ }
    const pubTimer = window.setInterval(() => {
      if ((outputPopupRef.current && !outputPopupRef.current.closed) || desktopOpenRef.current) publishOutputNowRef.current(false);
    }, 60);
    const storeTimer = window.setInterval(() => {
      if (paneVisibleRef.current) publishOutputNowRef.current(false);
    }, 1000);
    const popupTimer = window.setInterval(() => {
      const w = outputPopupRef.current;
      if (w && w.closed) { outputPopupRef.current = null; setOutputOpen(false); }
      const d = pipWindowRef.current;
      if (d && d.closed) {
        try { pipRootRef.current?.unmount(); } catch { /* ignore */ }
        pipRootRef.current = null; pipWindowRef.current = null; setDesktopOpen(false);
      }
    }, 600);
    return () => {
      window.clearInterval(pubTimer); window.clearInterval(storeTimer); window.clearInterval(popupTimer);
      try { bc?.close(); } catch { /* ignore */ }
      outputChannelRef.current = null;
    };
  }, []);

  function openOutputWindow() {
    const w = window.open('/vtuber-output', 'modus-vtuber-output', 'popup=yes,width=1280,height=760');
    if (!w) { toast.error('The browser blocked the output window. Allow pop-ups for this site and try again.'); return; }
    outputPopupRef.current = w;
    try { w.document.title = 'MODUS VTuber Output'; } catch { /* cross-origin not expected */ }
    w.focus();
    setOutputOpen(true);
    window.setTimeout(() => publishOutputNowRef.current(true), 250);
    window.setTimeout(() => publishOutputNowRef.current(true), 900);
  }
  function closeOutputWindow() {
    try { outputPopupRef.current?.close(); } catch { /* ignore */ }
    outputPopupRef.current = null; setOutputOpen(false);
  }
  async function copyOutputUrl() {
    const url = `${window.location.origin}/vtuber-output`;
    try { await navigator.clipboard.writeText(url); toast.success('Output URL copied. Open it in the same browser while the studio is open.'); }
    catch { toast.info(`Output URL: ${url}`); }
  }

  // ---------- Video recording (canvas captureStream) & snapshots ----------
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const [videoRecState, setVideoRecState] = useState<'idle' | 'recording' | 'paused' | 'saving'>('idle');
  const [videoRecSec, setVideoRecSec] = useState(0);
  const [lastVideoAsset, setLastVideoAsset] = useState<Asset | null>(null);
  useEffect(() => {
    if (videoRecState !== 'recording') return;
    const t = window.setInterval(() => setVideoRecSec((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [videoRecState]);
  function pickWebmMime(): string {
    if (typeof MediaRecorder === 'undefined') return '';
    for (const m of ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) {
      try { if (MediaRecorder.isTypeSupported(m)) return m; } catch { /* ignore */ }
    }
    return '';
  }
  function startVideoCapture() {
    if (typeof MediaRecorder === 'undefined') { toast.error('This browser does not support MediaRecorder canvas recording.'); return; }
    const stage = stageRef.current;
    const stream = stage?.captureStream(projectRef.current.output.fps);
    if (!stream) { toast.error('The stage canvas is not ready for recording.'); return; }
    const mime = pickWebmMime();
    if (!mime) { stream.getTracks().forEach((t) => t.stop()); toast.error('This browser cannot record WebM video.'); return; }
    const o = projectRef.current.output;
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: o.resolution === '1080' ? 12_000_000 : 6_000_000 });
    } catch (e: any) {
      stream.getTracks().forEach((t) => t.stop());
      toast.error(`Video recorder could not start: ${e?.message || 'unsupported settings'}`);
      return;
    }
    mediaChunksRef.current = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) mediaChunksRef.current.push(e.data); };
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
      const blob = new Blob(mediaChunksRef.current, { type: mime.split(';')[0] || 'video/webm' });
      mediaChunksRef.current = [];
      mediaRecRef.current = null;
      if (!blob.size) { setVideoRecState('idle'); toast.error('The recording was empty.'); return; }
      setVideoRecState('saving');
      try {
        const file = new File([blob], `${yesterdayName('vtuber')}.webm`, { type: 'video/webm' });
        const { asset } = await uploadAsset(file, { kind: 'video', projectId: activeProjectIdRef.current || null, tags: ['vtuber', 'recording'], source: 'vtuber-studio', meta: { role: 'vtuber-output' } });
        setLastVideoAsset(asset as Asset);
        toast.success(`Recording saved to the Asset Library: ${asset.name}`);
      } catch (e: any) {
        toast.error(e?.message || 'The recording could not be saved to the Asset Library.');
      } finally { setVideoRecState('idle'); }
    };
    mediaRecRef.current = rec;
    try { rec.start(250); setVideoRecSec(0); setVideoRecState('recording'); toast.info('Recording the avatar canvas as WebM.'); }
    catch (e: any) { toast.error(e?.message || 'The recorder could not start.'); }
  }
  function pauseVideoCapture() {
    const r = mediaRecRef.current;
    if (r && r.state === 'recording') { r.pause(); setVideoRecState('paused'); }
  }
  function resumeVideoCapture() {
    const r = mediaRecRef.current;
    if (r && r.state === 'paused') { r.resume(); setVideoRecState('recording'); }
  }
  function stopVideoCapture() {
    const r = mediaRecRef.current;
    if (r && r.state !== 'inactive') { setVideoRecState('saving'); r.stop(); }
  }
  function downloadSnapshot() {
    const url = stageRef.current?.snapshot();
    if (!url) { toast.error('The stage canvas is not ready yet.'); return; }
    const a = document.createElement('a');
    a.href = url; a.download = `${yesterdayName('vtuber-snapshot')}.png`; a.click();
    toast.success('Snapshot downloaded as PNG.');
  }
  async function saveSnapshotToLibrary() {
    const url = stageRef.current?.snapshot();
    if (!url) { toast.error('The stage canvas is not ready yet.'); return; }
    try {
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], `${yesterdayName('vtuber-snapshot')}.png`, { type: 'image/png' });
      const { asset } = await uploadAsset(file, { kind: 'image', projectId: activeProjectIdRef.current || null, tags: ['vtuber', 'snapshot'], source: 'vtuber-studio' });
      toast.success(`Snapshot saved to the Asset Library: ${asset.name}`);
    } catch (e: any) { toast.error(e?.message || 'Snapshot upload failed.'); }
  }

  // ---------- Actions (hotkeys, gestures, plugins, UI) ----------
  const [lastActionLog, setLastActionLog] = useState<string>('');
  function applyAction(action: GestureAction, source: string, depth = 0) {
    if (!action || action.type === 'none') return;
    const label = actionLabel(action);
    if (action.type === 'hotkey') {
      const target = projectRef.current.hotkeys.find((h) => h.enabled && h.key.toLowerCase() === String(action.value || '').toLowerCase() && h.action.type !== 'hotkey');
      if (target && depth < 2) applyAction(target.action, `Hotkey ${target.key}`, depth + 1);
      return;
    }
    if (action.type === 'pose') {
      const pose = poseLookup[action.value] || projectRef.current.customPoses.find((p) => p.id === action.value);
      if (!pose) { toast.error(`Pose not found: ${action.value}`); return; }
      setPoseOverride(null);
      setProject((p) => ({ ...p, activePoseId: pose.id, ...(pose.expression && EXPRESSION_BY_ID[pose.expression] ? { expressionMix: [{ id: pose.expression, weight: 1 }] } : {}) }));
      setLastActionLog(`${source}: pose → ${pose.name}`);
      toast.info(`${source}: ${pose.name}`);
      return;
    }
    if (action.type === 'expression') {
      const def = exprLookup[action.value] || EXPRESSION_DEFS.find((e) => e.id === action.value);
      if (!def) { toast.error(`Expression not found: ${action.value}`); return; }
      setProject((p) => ({ ...p, expressionMix: [{ id: def.id, weight: 1 }] }));
      setLastActionLog(`${source}: expression → ${def.name}`);
      return;
    }
    if (action.type === 'animation') {
      const def = animationLookupRef.current[action.value];
      if (!def) { toast.error(`Animation not found: ${action.value}`); return; }
      if (vrmaStateRef.current) stopVrmaPlayback();
      setProject((p) => ({ ...p, activeAnimationId: def.id }));
      setAnimationNonce((n) => n + 1);
      setLastActionLog(`${source}: animation → ${def.name}`);
      return;
    }
    if (action.type === 'toggleAccessory') {
      const def = ACCESSORY_BY_ID[action.value];
      if (!def) { toast.error(`Accessory not found: ${action.value}`); return; }
      setProject((p) => {
        const existing = p.accessories.find((a) => a.accessoryId === def.id);
        if (existing) return { ...p, accessories: p.accessories.map((a) => (a.id === existing.id ? { ...a, visible: !a.visible } : a)) };
        const eq: EquippedAccessory = { id: uid('eq'), accessoryId: def.id, offsetX: 0, offsetY: 0, offsetZ: 0, scale: 1, rotation: 0, visible: true };
        return { ...p, accessories: [...p.accessories, eq] };
      });
      setLastActionLog(`${source}: toggle accessory → ${def.name}`);
      return;
    }
    if (action.type === 'background') {
      if (!(action.value in BG_LABELS)) return;
      setScene({ background: action.value });
      setLastActionLog(`${source}: background → ${action.value}`);
      return;
    }
    if (action.type === 'togglePhysics') {
      setPhysics({ enabled: action.value === 'on' });
      setLastActionLog(`${source}: physics → ${action.value}`);
      return;
    }
    void label;
  }
  const applyActionRef = useRef(applyAction); applyActionRef.current = applyAction;

  // ---------- FX, emotes, automation and interactive input helpers ----------
  function pushFx(type: AutomationFxType, text?: string, power?: number) {
    // Effects that run in the same tick (for example spawn + confetti + message)
    // are sent one at a time so the stage layer does not drop all but the last.
    fxQueueRef.current = [...fxQueueRef.current.slice(-23), { seq: 0, type, text, power }];
    const flush = () => {
      const next = fxQueueRef.current.shift();
      if (!next) { fxFlushRef.current = null; return; }
      fxSeqRef.current += 1;
      fxRef.current = { ...next, seq: fxSeqRef.current };
      fxFlushRef.current = window.setTimeout(flush, 70);
    };
    if (fxFlushRef.current === null) flush();
  }
  function triggerEmote(emote: EmoteDef) {
    if (emote.poseId) applyActionRef.current({ type: 'pose', value: emote.poseId }, `Emote ${emote.name}`);
    if (emote.expressionId) applyActionRef.current({ type: 'expression', value: emote.expressionId }, `Emote ${emote.name}`);
    if (emote.animationId) applyActionRef.current({ type: 'animation', value: emote.animationId }, `Emote ${emote.name}`);
    if (emote.sound && emote.sound !== 'none') playSfxByName(emote.sound);
    if (emote.fx === 'spawn') pushFx('spawn', emote.icon || '✨', 1);
    else if (emote.fx === 'bounce') pushFx('bounce');
    else if (emote.fx === 'confetti') pushFx('confetti');
    else if (emote.fx === 'message' || (emote.message && emote.fx === 'none')) pushFx('message', emote.message || emote.name);
    toast.info(`${emote.icon || '✨'} ${emote.name}`);
  }
  const triggerEmoteRef = useRef(triggerEmote); triggerEmoteRef.current = triggerEmote;

  function automationLogLine(text: string) {
    setAutomationLog((prev) => [`${new Date().toLocaleTimeString()} · ${text}`, ...prev].slice(0, 28));
  }
  function executeAutomationAction(wf: AutomationWorkflow, a: AutomationAction, evt: AutomationEvent) {
    const source = `Workflow ${wf.name}`;
    const val = a.value || '';
    const detail = templateText(val, evt);
    if (a.type === 'expression' || a.type === 'pose' || a.type === 'animation') {
      applyActionRef.current({ type: a.type, value: val } as GestureAction, source);
    } else if (a.type === 'accessory') {
      applyActionRef.current({ type: 'toggleAccessory', value: val || 'headphones' }, source);
    } else if (a.type === 'background') {
      applyActionRef.current({ type: 'background', value: val as BackgroundMode }, source);
    } else if (a.type === 'physics') {
      applyActionRef.current({ type: 'togglePhysics', value: val === 'off' ? 'off' : 'on' }, source);
    } else if (a.type === 'sound') {
      playSfxByName(detail || 'chime');
    } else if (a.type === 'spawn') {
      pushFx('spawn', spawnTextForValue(detail || '✨'), 1);
    } else if (a.type === 'message') {
      pushFx('message', (detail || wf.name).slice(0, 92));
    } else if (a.type === 'bounce') {
      pushFx('bounce');
    } else if (a.type === 'confetti') {
      pushFx('confetti');
    }
    automationLogLine(`${wf.name} → ${AUTOMATION_ACTION_LABELS[a.type] || a.type}${detail ? `: ${detail.slice(0, 40)}` : ''}`);
  }
  function runWorkflow(wf: AutomationWorkflow, evt: AutomationEvent) {
    let offset = 0;
    for (const a of wf.actions || []) {
      offset += Math.max(0, Math.min(60000, Number(a.delayMs) || 0));
      if (offset > 0) window.setTimeout(() => executeAutomationAction(wf, a, evt), offset);
      else executeAutomationAction(wf, a, evt);
    }
  }
  function dispatchAutomationEvent(evt: AutomationEvent) {
    const cfg = automationRef.current;
    if (!cfg.enabled) return;
    const now = Date.now();
    for (const wf of cfg.workflows) {
      if (!wf.enabled || !wf.trigger || wf.trigger.type === 'timer') continue;
      if (!eventMatchesTrigger(wf.trigger, evt, '')) continue;
      if (!conditionMatches(wf.condition, evt)) continue;
      const last = workflowLastRunRef.current[wf.id] || 0;
      if (now - last < Math.max(0, Number(wf.cooldownMs) || 0)) continue;
      workflowLastRunRef.current[wf.id] = now;
      automationLogLine(`Event ${evt.eventKind}${evt.user ? ` from ${evt.user}` : ''} → ${wf.name}`);
      runWorkflow(wf, evt);
    }
  }
  const dispatchAutomationEventRef = useRef(dispatchAutomationEvent); dispatchAutomationEventRef.current = dispatchAutomationEvent;
  const runWorkflowRef = useRef(runWorkflow); runWorkflowRef.current = runWorkflow;
  function testWorkflow(wf: AutomationWorkflow) {
    const t = wf.trigger;
    const cond = wf.condition;
    const evt: AutomationEvent = {
      eventKind: t.type === 'gesture' ? 'gesture' : t.type === 'key' ? 'key' : t.type === 'manual' ? 'manual' : (t.eventKind || 'api'),
      user: 'TestViewer',
      text: t.type === 'gesture' ? (t.gesture || 'peace') : t.type === 'key' ? (t.key || 'g') : (cond.enabled && cond.field === 'text' ? `test ${cond.value}` : 'test message'),
      reward: cond.enabled && cond.field === 'reward' ? cond.value : 'Heart Reward',
      amount: cond.enabled && cond.field === 'amount' ? Number(cond.value) || 1 : 5,
      ts: Date.now(),
    };
    workflowLastRunRef.current[wf.id] = 0;
    automationLogLine(`Test trigger for ${wf.name}: ${evt.eventKind}`);
    runWorkflow(wf, evt);
  }

  // Pointer / pen input for Drawing VTuber (mouse, pen pressure, tilt, twist, buttons).
  function readDrawingPointer(e: ReactPointerEvent<HTMLDivElement>, force?: { down?: boolean; active?: boolean }): DrawingInput {
    const r = e.currentTarget.getBoundingClientRect();
    const x = clamp01((e.clientX - r.left) / Math.max(1, r.width));
    const y = clamp01((e.clientY - r.top) / Math.max(1, r.height));
    return {
      x, y, pressure: clamp01(e.pressure || (e.buttons > 0 ? 0.5 : 0)), tiltX: clampNum(Number(e.tiltX) || 0, -90, 90), tiltY: clampNum(Number(e.tiltY) || 0, -90, 90),
      twist: clampNum(Number((e as any).twist) || 0, 0, 360), buttons: force?.down ? Math.max(1, e.buttons) : force?.down === false ? 0 : e.buttons,
      down: force?.down ?? e.buttons > 0, active: force?.active ?? true, pointerType: e.pointerType || 'mouse',
    };
  }
  function handleViewportPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    pointerLookRef.current = { x: ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 2, y: -((e.clientY - r.top) / Math.max(1, r.height) - 0.5) * 2 };
    if (!projectRef.current.drawing.enabled) return;
    const input = readDrawingPointer(e);
    drawingInputRef.current = input;
    const now = performance.now();
    if (now - drawReadoutAtRef.current > 70) { drawReadoutAtRef.current = now; setDrawingReadout(input); }
  }
  function handleViewportPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!projectRef.current.drawing.enabled) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* optional */ }
    const input = readDrawingPointer(e, { down: true, active: true });
    drawingInputRef.current = input; setDrawingReadout(input);
  }
  function handleViewportPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (!projectRef.current.drawing.enabled) return;
    const prev = drawingInputRef.current;
    if (prev) drawingInputRef.current = { ...prev, down: false, buttons: 0, pressure: 0 };
  }
  function handleViewportPointerLeave(e: ReactPointerEvent<HTMLDivElement>) {
    pointerLookRef.current = null;
    if (!projectRef.current.drawing.enabled) return;
    const prev = drawingInputRef.current;
    if (prev) drawingInputRef.current = { ...prev, active: false, down: false, buttons: 0, pressure: 0 };
    void e;
  }
  async function startWindowCapture() {
    try {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') throw new Error('Window capture is not available in this browser.');
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 } } as MediaTrackConstraints, audio: false });
      monitorStreamRef.current?.getTracks().forEach((t) => t.stop());
      monitorStreamRef.current = stream; setMonitorStream(stream); setDrawing({ monitorVisible: true });
      const track = stream.getVideoTracks()[0];
      if (track) track.addEventListener('ended', () => { if (monitorStreamRef.current === stream) { monitorStreamRef.current = null; setMonitorStream(null); } });
      toast.success('Window capture started. It shows on the stage monitor while Drawing VTuber is on.');
    } catch (err: any) {
      if (err?.name === 'NotAllowedError' || /denied|cancel/i.test(String(err?.message || ''))) toast.info('Window capture was cancelled.');
      else toast.error(err?.message || 'Window capture failed.');
    }
  }
  function stopWindowCapture() {
    monitorStreamRef.current?.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
    monitorStreamRef.current = null; setMonitorStream(null);
  }
  useEffect(() => () => { monitorStreamRef.current?.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignore */ } }); }, []);
  function switchUiMode(id: VtuberProject['uiMode']) {
    setProject((p) => ({ ...p, uiMode: id }));
    const mode = UI_MODES.find((m) => m.id === id);
    if (mode) { setWorkspace(mode.land); toast.info(`${mode.label} mode`); }
  }

  // ---------- Audio lip sync (microphone → approximate viseme and mouth opening) ----------
  useEffect(() => {
    if (!project.audioLip.enabled) {
      lipSyncRef.current = { open: 0, wide: 0, round: 0, level: 0, viseme: '-' };
      setLipUi({ active: false, open: 0, wide: 0, round: 0, viseme: '-', error: '' });
      return;
    }
    let cancelled = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let raf = 0;
    setLipUi((u) => ({ ...u, active: false, error: '' }));
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone capture is not available in this browser.');
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false } });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
        if (!AC) throw new Error('Web Audio is not available in this browser.');
        ctx = new AC() as AudioContext;
        try { await ctx.resume(); } catch { /* resume needs a gesture */ }
        const src = ctx.createMediaStreamSource(stream);
        const an = ctx.createAnalyser(); an.fftSize = 1024; an.smoothingTimeConstant = 0.5;
        src.connect(an); // analyser is not connected to the output: no microphone feedback
        const td = new Uint8Array(new ArrayBuffer(an.fftSize)); const fd = new Uint8Array(new ArrayBuffer(an.frequencyBinCount));
        let smooth = 0; let lastUi = 0;
        const tick = (now: number) => {
          raf = requestAnimationFrame(tick);
          if (!ctx) return;
          const cfg = audioLipRef.current;
          an.getByteTimeDomainData(td as any); an.getByteFrequencyData(fd as any);
          let sum = 0; for (let i = 0; i < td.length; i++) { const v = (td[i] - 128) / 128; sum += v * v; }
          const rms = Math.sqrt(sum / td.length);
          const binHz = ctx.sampleRate / an.fftSize;
          let low = 0, mid = 0, high = 0, lc = 0, mc = 0, hc = 0;
          for (let i = 1; i < fd.length; i++) {
            const hz = i * binHz; const v = fd[i] / 255;
            if (hz >= 80 && hz < 450) { low += v; lc++; } else if (hz >= 450 && hz < 1400) { mid += v; mc++; } else if (hz >= 1400 && hz < 3500) { high += v; hc++; }
          }
          low /= Math.max(1, lc); mid /= Math.max(1, mc); high /= Math.max(1, hc);
          const raw = clamp01(Math.max(0, rms - 0.012) * cfg.gain * cfg.sensitivity * 7.5);
          smooth += (raw - smooth) * Math.max(0.08, 1 - cfg.smoothing * 0.85);
          let open = smooth;
          if (!cfg.combineWithCamera) { const f = liveFrameRef.current.face; if (f?.detected && f.mouthOpen > 0.04) open = Math.min(open, 0.06); }
          let viseme = '-'; let round = 0; let wide = 0;
          if (open > 0.07) {
            const mx = Math.max(low, mid, high, 0.001);
            if (low > mid * 1.12 && low > high * 1.15) {
              if (open > 0.55) { viseme = 'AA'; round = 0.3; wide = 0.4; } else { viseme = 'OH'; round = Math.min(1, low / mx); wide = 0.12; }
            } else if (high > mid * 1.04) { viseme = 'EE'; wide = Math.min(1, high / mx); round = 0.08; }
            else if (mid > low * 0.98) { viseme = 'IH'; wide = 0.45; round = 0.2; }
            else { viseme = 'OU'; round = 0.8; wide = 0.08; }
            if (open < 0.24) { viseme = low > high ? 'OH' : 'IH'; round *= 0.7; wide *= 0.7; }
          }
          lipSyncRef.current = { open, wide, round, level: clamp01(rms * 6), viseme };
          if (now - lastUi > 90) {
            lastUi = now; setLipUi({ active: true, open, wide, round, viseme, error: '' });
          }
        };
        raf = requestAnimationFrame(tick);
      } catch (err: any) {
        if (!cancelled) setLipUi({ active: false, open: 0, wide: 0, round: 0, viseme: '-', error: err?.message || 'Microphone access failed.' });
      }
    })();
    return () => {
      cancelled = true; cancelAnimationFrame(raf);
      try { stream?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      try { if (ctx) void ctx.close(); } catch { /* ignore */ }
      lipSyncRef.current = { open: 0, wide: 0, round: 0, level: 0, viseme: '-' };
    };
  }, [project.audioLip.enabled]);

  // ---------- Web MIDI input ----------
  useEffect(() => {
    if (!project.midi.enabled) { setMidiStatus('off'); setMidiInputs([]); setMidiError(''); return; }
    let cancelled = false;
    let access: any = null;
    setMidiStatus('connecting'); setMidiError('');
    const handleMidi = (e: any) => {
      const data: any = e.data; if (!data || data.length < 2) return;
      const status = data[0] & 0xf0; const ch = (data[0] & 0x0f) + 1; const d1 = data[1] | 0; const d2 = data[2] | 0;
      let kind: 'note' | 'cc' | null = null;
      if (status === 0x90 && d2 > 0) kind = 'note'; else if (status === 0xb0) kind = 'cc';
      if (!kind) return;
      const label = kind === 'note' ? `Note ${d1} · ch ${ch} · velocity ${d2}` : `CC ${d1} · ch ${ch} · value ${d2}`;
      setMidiEvents((prev) => [`${new Date().toLocaleTimeString()} · ${label}`, ...prev].slice(0, 8));
      const learn = midiLearnRef.current;
      if (learn) {
        setProject((p) => ({ ...p, midi: { ...p.midi, bindings: p.midi.bindings.map((b) => (b.id === learn ? { ...b, kind: kind as 'note' | 'cc', channel: ch, number: d1 } : b)) } }));
        setMidiLearnId(null); toast.success(`MIDI mapping learned: ${label}`); return;
      }
      const cfg = midiSettingsRef.current;
      const b = cfg.bindings.find((x) => x.enabled && x.kind === kind && x.channel === ch && x.number === d1);
      if (b) applyActionRef.current(b.action, `MIDI ${kind === 'note' ? 'note' : 'CC'} ${d1}`, 0);
    };
    (async () => {
      try {
        if (!('requestMIDIAccess' in navigator)) throw new Error('Web MIDI is not available in this browser. Use a Chromium-based browser.');
        access = await (navigator as any).requestMIDIAccess();
        if (cancelled) { access = null; return; }
        const refresh = () => {
          const names: string[] = [];
          access.inputs.forEach((inp: any) => { inp.onmidimessage = handleMidi; names.push(inp.name || 'MIDI input'); });
          setMidiInputs(names); setMidiStatus('ready');
        };
        access.onstatechange = refresh; refresh();
      } catch (err: any) {
        if (!cancelled) { setMidiStatus('error'); setMidiError(err?.message || 'MIDI access failed.'); }
      }
    })();
    return () => {
      cancelled = true;
      try { if (access) { access.onstatechange = null; access.inputs.forEach((inp: any) => { inp.onmidimessage = null; }); } } catch { /* ignore */ }
    };
  }, [project.midi.enabled]);

  // ---------- Automation event WebSocket and interval triggers ----------
  useEffect(() => {
    const cfg = project.automation;
    let ws: WebSocket | null = null;
    if (cfg.enabled && cfg.wsEnabled && cfg.wsUrl.trim()) {
      try {
        ws = new WebSocket(cfg.wsUrl.trim());
        ws.onopen = () => automationLogLine(`API event socket connected: ${cfg.wsUrl.trim()}`);
        ws.onclose = () => automationLogLine('API event socket closed.');
        ws.onerror = () => automationLogLine('API event socket error.');
        ws.onmessage = (e) => {
          const evt = parseAutomationEvent(e.data);
          if (!evt) { automationLogLine('API event ignored: JSON needs an event field.'); return; }
          automationLogLine(`API event received: ${evt.eventKind}${evt.user ? ` from ${evt.user}` : ''}`);
          dispatchAutomationEventRef.current(evt);
        };
      } catch (err: any) { automationLogLine(`API event socket failed: ${err?.message || 'bad address'}`); }
    }
    const timer = window.setInterval(() => {
      const p = projectRef.current.automation;
      if (!p.enabled) return;
      const now = Date.now();
      for (const wf of p.workflows) {
        if (!wf.enabled || wf.trigger?.type !== 'timer') continue;
        const interval = Math.max(1, Number(wf.trigger.intervalSec) || 30) * 1000;
        const last = workflowLastRunRef.current[wf.id] || 0;
        if (!last) { workflowLastRunRef.current[wf.id] = now; continue; }
        if (now - last < Math.max(interval, Number(wf.cooldownMs) || 0)) continue;
        workflowLastRunRef.current[wf.id] = now;
        automationLogLine(`Timer ${interval / 1000}s → ${wf.name}`);
        runWorkflowRef.current(wf, { eventKind: 'timer', ts: now });
      }
    }, 500);
    return () => { try { ws?.close(); } catch { /* ignore */ } window.clearInterval(timer); };
  }, [project.automation.enabled, project.automation.wsEnabled, project.automation.wsUrl]);

  // ---------- External tracking connection manager ----------
  useEffect(() => {
    const cfg = project.external;
    if (!cfg.enabled || !cfg.url.trim()) {
      extClientRef.current?.disconnect(); extClientRef.current = null; extFrameRef.current = null;
      setExtStatus('off'); setExtMessage('Not connected.');
      return;
    }
    let lastMetaAt = 0;
    const client = new ExternalTrackingClient(
      (status, message) => {
        setExtStatus(status); setExtMessage(message);
        setExtEvents((prev) => [{ at: Date.now(), text: message }, ...prev].slice(0, 8));
      },
      (frame, meta) => {
        extFrameRef.current = frame;
        const now = Date.now();
        if (now - lastMetaAt > 250) { lastMetaAt = now; setExtMeta(meta); }
      },
    );
    extClientRef.current = client;
    client.connect(cfg.url);
    return () => { client.disconnect(); if (extClientRef.current === client) extClientRef.current = null; };
  }, [project.external.enabled, project.external.url]);

  // External tracking drives the avatar when the camera is off.
  useEffect(() => {
    if (camState === 'on' || !project.external.enabled) return;
    let lastSnap = 0;
    const t = window.setInterval(() => {
      const ext = extFrameRef.current;
      if (!ext) return;
      const now = performance.now();
      const frame = mergeExternalFrame(emptyFrame(), ext, extSettingsRef.current, now);
      liveFrameRef.current = frame;
      if (now - lastSnap > 180) {
        lastSnap = now;
        setLiveSnap({ face: frame.face, hands: frame.hands, body: frame.body, ts: frame.ts });
      }
    }, 33);
    return () => window.clearInterval(t);
  }, [camState, project.external.enabled]);

  // ---------- Desktop Avatar Mode activity listeners ----------
  useEffect(() => {
    const log = (text: string) => setDesktopLog((prev) => [new Date().toLocaleTimeString() + ' · ' + text, ...prev].slice(0, 8));
    let lastLogAt = 0;
    let lastTypingAnimAt = 0;
    let typingRestoreTimer = 0;
    const typing = (e: KeyboardEvent) => {
      const d = desktopSettingsRef.current;
      if (!d.enabled || isEditableTarget(e.target)) return;
      const a = activityRef.current; const now = performance.now();
      if (d.typingReaction) {
        a.typingUntil = now + 260; a.lastKeyAt = now; a.keyCount++;
        if (now - lastTypingAnimAt > 1200) {
          lastTypingAnimAt = now;
          const animName = animationLookupRef.current[d.typingAnimationId]?.name || d.typingAnimationId;
          applyActionRef.current({ type: 'animation', value: d.typingAnimationId }, 'Desktop typing');
          log('Typing reaction → animation ' + animName);
        } else if (now - lastLogAt > 700) { lastLogAt = now; log('Typing reaction: ' + e.key); }
        if (typingRestoreTimer) window.clearTimeout(typingRestoreTimer);
        typingRestoreTimer = window.setTimeout(() => {
          if (desktopSettingsRef.current.enabled && desktopSettingsRef.current.idleAnimation) applyActionRef.current({ type: 'animation', value: 'anim-idle' }, 'Desktop idle');
        }, 900);
      }
    };
    const move = (e: PointerEvent) => {
      const d = desktopSettingsRef.current;
      if (!d.enabled) return;
      const a = activityRef.current;
      a.mouseX = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      a.mouseY = -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
      a.mouseActive = true;
      if (d.mouseReaction) pointerLookRef.current = { x: a.mouseX, y: a.mouseY };
    };
    const click = () => {
      const d = desktopSettingsRef.current;
      if (!d.enabled || !d.clickReaction) return;
      const a = activityRef.current; a.clickUntil = performance.now() + 380;
      log('Click reaction at ' + Math.round(a.mouseX * 100) + ', ' + Math.round(a.mouseY * 100));
      if (d.clickExpressionId) applyActionRef.current({ type: 'expression', value: d.clickExpressionId }, 'Desktop click');
    };
    window.addEventListener('keydown', typing);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerdown', click);
    let lastButtons = 0;
    const padTimer = window.setInterval(() => {
      const d = desktopSettingsRef.current;
      if (!d.enabled || !d.controllerReaction || typeof navigator.getGamepads !== 'function') return;
      const pads = Array.from(navigator.getGamepads ? navigator.getGamepads() : []).filter(Boolean) as Gamepad[];
      const pad = pads.find((p) => p.connected);
      const a = activityRef.current;
      if (!pad) { a.gamepadX = 0; a.gamepadY = 0; a.gamepadButtons = 0; a.controllerName = ''; lastButtons = 0; return; }
      a.controllerName = pad.id.slice(0, 60);
      a.gamepadX = Number(pad.axes[0]) || 0; a.gamepadY = Number(pad.axes[1]) || 0;
      const pressed = pad.buttons.filter((b) => b.pressed).length;
      if (pressed !== lastButtons) {
        a.gamepadButtons = pressed; lastButtons = pressed;
        if (pressed > 0) { a.clickUntil = performance.now() + 250; log('Controller button reaction · ' + a.controllerName); }
      } else if (pressed === 0) a.gamepadButtons = 0;
      if (Math.abs(a.gamepadX) > 0.05) pointerLookRef.current = { x: a.gamepadX, y: a.gamepadY };
    }, 100);
    return () => { window.removeEventListener('keydown', typing); window.removeEventListener('pointermove', move); window.removeEventListener('pointerdown', click); window.clearInterval(padTimer); if (typingRestoreTimer) window.clearTimeout(typingRestoreTimer); };
  }, []);

  // Stop VRMA when the animation system is switched off in the mixer.
  useEffect(() => {
    const anim = project.motion.systems.animation;
    if ((!project.motion.animationEnabled || !anim.enabled || anim.blend <= 0) && vrmaStateRef.current) stopVrmaPlayback();
  }, [project.motion.animationEnabled, project.motion.systems.animation.enabled, project.motion.systems.animation.blend]);

  // Keyboard hotkeys (active only while this studio pane is visible).
  const applyActionForHotkey = useRef(applyAction); applyActionForHotkey.current = applyAction;
  useEffect(() => {
    const matchKey = (e: KeyboardEvent, binding: string): boolean => {
      if (!binding) return false;
      const parts = binding.toLowerCase().split('+').map((s) => s.trim()).filter(Boolean);
      if (!parts.length) return false;
      const key = parts[parts.length - 1];
      const mods = new Set(parts.slice(0, -1));
      const wantCtrl = mods.has('ctrl') || mods.has('control');
      const wantShift = mods.has('shift');
      const wantAlt = mods.has('alt');
      const wantMeta = mods.has('meta') || mods.has('cmd');
      if (e.ctrlKey !== wantCtrl || e.shiftKey !== wantShift || e.altKey !== wantAlt || e.metaKey !== wantMeta) return false;
      const evKey = e.key === ' ' ? 'space' : e.key.toLowerCase();
      return evKey === key;
    };
    const onKey = (e: KeyboardEvent) => {
      if (!paneVisibleRef.current || isEditableTarget(e.target)) return;
      const p = projectRef.current;
      // Emote hotkeys.
      for (const em of [...DEFAULT_EMOTES, ...p.emotes]) {
        if (em.hotkey && matchKey(e, em.hotkey)) { e.preventDefault(); triggerEmoteRef.current(em); return; }
      }
      for (const [exprId, key] of Object.entries(p.expressionHotkeys || {})) {
        if (key && matchKey(e, key)) { e.preventDefault(); applyActionForHotkey.current({ type: 'expression', value: exprId }, `Hotkey ${key}`); return; }
      }
      for (const hk of p.hotkeys) {
        if (!hk.enabled || !hk.key) continue;
        if (matchKey(e, hk.key)) { e.preventDefault(); applyActionForHotkey.current(hk.action, `Hotkey ${hk.key}`); return; }
      }
      if (p.automation.enabled) {
        const evKey = e.key === ' ' ? 'space' : e.key.toLowerCase();
        const hit = p.automation.workflows.some((w) => w.enabled && w.trigger?.type === 'key' && String(w.trigger.key || '').toLowerCase() === evKey);
        if (hit) dispatchAutomationEventRef.current({ eventKind: 'key', text: evKey, ts: Date.now() });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---------- Library / avatar actions ----------
  async function uploadAvatarFiles(files: FileList | File[] | null) {
    const list = Array.from(files || []);
    if (!list.length) return;
    const allowed = ['vrm', 'glb', 'gltf', 'fbx', 'obj', 'png', 'jpg', 'jpeg', 'webp'];
    for (const file of list) {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      if (!allowed.includes(ext)) {
        const why = ext === 'vrma' ? 'VRMA is an animation. Upload it in Animation Studio.'
          : ['json', 'bvh', 'psd', 'psb', 'moc3', 'moc'].includes(ext) || /\.(model3|moc3)\.json$|\.live2d$/i.test(file.name) ? 'Open Importer & Auto-Rig for a format check and options.'
          : 'This build imports VRM 0.x/1.0, glTF/GLB, FBX, OBJ and PNG/JPG/WebP images.';
        toast.error(`"${file.name}" was not added. ${why}`);
        continue;
      }
      try {
        setAssetsLoading(true);
        const isImage = ['png', 'jpg', 'jpeg', 'webp'].includes(ext);
        const kind: AvatarKind = ext === 'vrm' ? 'vrm' : isImage ? 'image' : 'gltf';
        const { asset } = await uploadAsset(file, { kind: isImage ? 'image' : 'model', projectId: activeProjectIdRef.current || null, tags: ['vtuber', 'avatar'], source: 'vtuber-studio', meta: { role: 'vtuber-avatar' } });
        const url = asset.fileUrl || `/api/assets/${asset.id}/file`;
        const format = ext === 'vrm' ? 'VRM' : ext === 'fbx' ? 'Autodesk FBX' : ext === 'obj' ? 'Wavefront OBJ' : isImage ? `Image (${ext.toUpperCase()})` : `glTF / GLB (${ext.toUpperCase()})`;
        const av: AvatarAsset = { id: uid('av'), name: file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Imported avatar', kind, assetId: asset.id, url, fileName: file.name, format, sourceFormat: ext === 'vrm' ? 'vrm' : isImage ? 'image' : ext };
        if (isImage) {
          const cols = clampNum(Math.round(spriteCols), 1, 16), rows = clampNum(Math.round(spriteRows), 1, 16);
          if (cols * rows > 1) av.sprite = { cols, rows, frames: clampNum(Math.round(spriteFrames || cols * rows), 1, cols * rows), fps: clampNum(spriteFps || 8, 1, 60) };
          if (importAutoRig) {
            try {
              const img = await loadImageUrl(url);
              const rep = await autoRig2DImage(img);
              av.rig2d = rep.rig;
              av.note = `${rep.message} ${cols * rows > 1 ? 'Animated sprite sheet. ' : ''}Silhouette-based mesh warp; some bends are approximate.`;
            } catch (e: any) {
              av.note = `Image avatar. 2D auto-rig could not run: ${e?.message || 'image analysis failed'}.`;
            }
          } else {
            av.note = cols * rows > 1 ? 'Animated sprite sheet. 2D auto-rig is off.' : 'Image avatar with head tilt and body sway; no auto-rig.';
          }
        } else if (av.kind === 'gltf') {
          av.autoRig3d = importAutoRig;
          av.note = importAutoRig ? 'Automatic setup: approximate humanoid skeleton and distance-based skin weights. Facial rig is not generated.' : 'Display model without a rig. Enable auto-rig on import or use a VRM model.';
        } else {
          av.note = 'Imported with the Renderer3D VRM loader.';
        }
        stopVrmaPlayback();
        setProject((p) => ({ ...p, customAvatars: [...p.customAvatars, av], activeAvatarId: av.id }));
        setPoseOverride(null);
        setAssets((a) => [asset, ...a]);
        toast.success(`Avatar uploaded and selected: ${av.name}`);
      } catch (e: any) {
        toast.error(e?.message || `Upload failed for ${file.name}.`);
      } finally { setAssetsLoading(false); }
    }
  }
  function addLibraryAssetAsAvatar(asset: Asset) {
    const ext = (asset.ext || (asset.name.split('.').pop() || '')).toLowerCase();
    const isImage = ['png', 'jpg', 'jpeg', 'webp'].includes(ext);
    const isModel = ['vrm', 'glb', 'gltf', 'fbx', 'obj'].includes(ext);
    if (!isImage && !isModel) { toast.error('Only VRM, glTF/GLB, FBX, OBJ and image assets can be used as avatars.'); return; }
    const kind: AvatarKind = ext === 'vrm' ? 'vrm' : isImage ? 'image' : 'gltf';
    const av: AvatarAsset = { id: uid('av'), name: asset.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Library avatar', kind, assetId: asset.id, url: asset.fileUrl || `/api/assets/${asset.id}/file`, fileName: asset.name, format: ext === 'vrm' ? 'VRM' : ext === 'fbx' ? 'Autodesk FBX' : ext === 'obj' ? 'Wavefront OBJ' : isImage ? `Image (${ext.toUpperCase()})` : `glTF / GLB (${ext.toUpperCase()})`, sourceFormat: ext, note: 'Added from the MODUS Asset Library.' };
    if (!isImage && av.kind === 'gltf') { av.autoRig3d = importAutoRig; av.note += av.autoRig3d ? ' Auto-rig 3D is on (approximate skeleton).' : ' No rig. Enable auto-rig on import or use a VRM model.'; }
    stopVrmaPlayback();
    setProject((p) => ({ ...p, customAvatars: [...p.customAvatars, av], activeAvatarId: av.id }));
    setPoseOverride(null);
    toast.success(`Added "${av.name}" to your avatars.`);
  }
  function selectAvatar(id: string) {
    const av = [...BUILTIN_AVATARS, ...projectRef.current.customAvatars].find((a) => a.id === id);
    if (!av) return;
    stopVrmaPlayback();
    setPoseOverride(null);
    setProject((p) => ({ ...p, activeAvatarId: av.id, ...(av.kind === '2d' && av.look ? { look: { ...av.look } } : {}) }));
    toast.info(`Avatar: ${av.name}`);
  }
  function removeCustomAvatar(id: string) {
    setProject((p) => {
      const customAvatars = p.customAvatars.filter((a) => a.id !== id);
      const activeAvatarId = p.activeAvatarId === id ? 'modus-aki' : p.activeAvatarId;
      return { ...p, customAvatars, activeAvatarId, ...(p.activeAvatarId === id ? { look: { ...defaultProject().look } } : {}) };
    });
    toast.info('Avatar removed from your list. The file stays in the Asset Library.');
  }
  function createAvatarFromLook() {
    const looks = projectRef.current.look;
    const name = `Custom 2D avatar ${projectRef.current.customAvatars.length + 1}`;
    const av: AvatarAsset = { id: uid('av'), name, kind: '2d', format: 'MODUS 2D vector rig', look: { ...looks }, note: 'Custom look saved as its own 2D avatar. Built-in avatars are never overwritten.' };
    setProject((p) => ({ ...p, customAvatars: [...p.customAvatars, av], activeAvatarId: av.id }));
    toast.success(`Created "${name}" from the current look.`);
  }
  function saveLookToCustomAvatar(avatarId: string) {
    const look = { ...projectRef.current.look };
    setProject((p) => ({ ...p, customAvatars: p.customAvatars.map((a) => (a.id === avatarId ? { ...a, look, name: a.name } : a)) }));
    toast.success('Current look saved to this custom avatar.');
  }

  // ---------- Still-image tracking test ----------
  async function runStillImageTest(file: File) {
    if (camStateRef.current === 'on' || camStateRef.current === 'starting') { toast.info('Stop live tracking before the still-image test.'); return; }
    if (!file.type.startsWith('image/')) { toast.error('Choose a PNG, JPG or WebP image for the test.'); return; }
    setStillBusy(true); setStillResult(null);
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(url);
      const s = projectRef.current.tracking;
      const modes: ('face' | 'hands' | 'pose')[] = [];
      if (s.faceEnabled) modes.push('face');
      if (s.handsEnabled) modes.push('hands');
      if (s.bodyEnabled) modes.push('pose');
      if (!modes.length) throw new Error('Enable Face, Hands or Body tracking before running the image test.');
      const res = await detectStillImage(img, modes, s.delegate, s.mirror);
      const summary = summarizeTrackingFrame(res.frame);
      setStillResult({
        summary, tookMs: res.tookMs,
        delegates: Object.fromEntries(Object.entries(res.delegates).map(([k, v]) => [k, String(v)])),
        face: Boolean(res.frame.face?.detected), hands: [res.frame.hands.left, res.frame.hands.right].filter(Boolean).length, body: Boolean(res.frame.body?.detected),
      });
      // Preview the parsed pose/face on the avatar for a few seconds.
      overrideFrameRef.current = res.frame;
      lastPlayedFrameRef.current = res.frame;
      if (stillClearTimerRef.current) window.clearTimeout(stillClearTimerRef.current);
      stillClearTimerRef.current = window.setTimeout(() => {
        if (!playbackRef.current?.playing) overrideFrameRef.current = null;
        stillClearTimerRef.current = null;
      }, 5000);
      toast.success(`Image test done in ${res.tookMs} ms: ${summary}`);
    } catch (e: any) {
      toast.error(e?.message || 'The image test failed.');
    } finally {
      URL.revokeObjectURL(url);
      setStillBusy(false);
    }
  }
  const playbackRef = useRef(playback); playbackRef.current = playback;

  // ---------- Profiles, calibration ----------
  function applyTrackingProfile(profile: TrackingProfile) {
    setProject((p) => ({ ...p, tracking: { ...p.tracking, ...profile.settings } }));
    toast.success(`Tracking profile applied: ${profile.name}`);
  }
  function saveTrackingProfile(name: string) {
    const nm = name.trim(); if (!nm) { toast.error('Give the profile a name.'); return; }
    const s = { ...projectRef.current.tracking, calibrate: { ...projectRef.current.tracking.calibrate } };
    const profile: TrackingProfile = { id: uid('prof'), name: nm.slice(0, 40), description: 'Custom saved tracking configuration.', settings: s };
    setProject((p) => ({ ...p, customProfiles: [...p.customProfiles, profile] }));
    toast.success(`Tracking profile saved: ${profile.name}`);
  }
  function deleteTrackingProfile(id: string) {
    setProject((p) => ({ ...p, customProfiles: p.customProfiles.filter((x) => x.id !== id) }));
  }
  function setNeutralCalibration() {
    const f = liveFrameRef.current.face;
    if (!f || !f.detected) { toast.error('No face is tracked. Start the camera and look at it before setting neutral.'); return; }
    setProject((p) => {
      const cal = { ...p.tracking.calibrate };
      const eyeAvg = (f.eyeOpenL + f.eyeOpenR) / 2;
      return {
        ...p, tracking: {
          ...p.tracking, calibrate: {
            yaw: clampNum(cal.yaw + f.yaw, -1.5, 1.5), pitch: clampNum(cal.pitch + f.pitch, -1.5, 1.5), roll: clampNum(cal.roll + f.roll, -1.5, 1.5),
            eyeOpen: clampNum(cal.eyeOpen * (eyeAvg > 0.4 ? eyeAvg : 1), 0.6, 1.3),
            gazeX: clampNum(cal.gazeX + f.gazeX, -1, 1), gazeY: clampNum(cal.gazeY + f.gazeY, -1, 1),
          },
        },
      };
    });
    toast.success('Neutral face calibrated from the current tracked face.');
  }
  function resetCalibration() {
    setTracking({ calibrate: { yaw: 0, pitch: 0, roll: 0, eyeOpen: 1, gazeX: 0, gazeY: 0 } });
    toast.info('Face calibration reset.');
  }
  const calibration = project.tracking.calibrate;

  // ---------- Plugins ----------
  type PluginLog = { at: string; level: 'info' | 'error'; message: string };
  const [pluginLog, setPluginLog] = useState<PluginLog[]>(() => loadJson(PLUGIN_LOG_KEY, []));
  const [pluginError, setPluginError] = useState('');
  const [pluginBusy, setPluginBusy] = useState(false);
  const addPluginLog = useCallback((level: 'info' | 'error', message: string) => {
    setPluginLog((prev) => { const next = [{ at: new Date().toLocaleTimeString(), level, message }, ...prev].slice(0, 40); saveJson(PLUGIN_LOG_KEY, next); return next; });
  }, []);
  function validatePlugin(raw: any): { ok: boolean; errors: string[]; plugin?: VtuberPlugin } {
    const errors: string[] = [];
    if (!raw || typeof raw !== 'object') return { ok: false, errors: ['Plugin file must contain a JSON object.'] };
    const id = String(raw.id || '').trim();
    if (!/^[a-z0-9][a-z0-9._-]{1,48}$/i.test(id)) errors.push('id must be 2–49 characters: letters, digits, dot, dash or underscore.');
    const name = String(raw.name || '').trim();
    if (!name) errors.push('name is required.');
    const version = String(raw.version || '').trim();
    if (!version) errors.push('version is required (for example "1.0.0").');
    const actions = Array.isArray(raw.actions) ? raw.actions : [];
    if (!actions.length) errors.push('actions must contain at least one action.');
    if (actions.length > 24) errors.push('A plugin can define at most 24 actions.');
    const seen = new Set<string>();
    const cleanActions: VtuberPlugin['actions'] = [];
    actions.slice(0, 24).forEach((a: any, idx: number) => {
      const aid = String(a?.id || '').trim(); const label = String(a?.label || '').trim();
      const act = a?.action;
      if (!aid) errors.push(`actions[${idx}].id is required.`);
      if (!label) errors.push(`actions[${idx}].label is required.`);
      if (seen.has(aid)) errors.push(`Duplicate action id "${aid}".`);
      seen.add(aid);
      if (!act || typeof act !== 'object' || !ACTION_TYPES.includes(act.type)) { errors.push(`actions[${idx}].action.type must be one of: ${ACTION_TYPES.join(', ')}.`); return; }
      const value = typeof act.value === 'string' ? act.value : '';
      if (act.type === 'pose' && !POSE_BY_ID[value]) errors.push(`actions[${idx}]: pose "${value}" does not exist.`);
      if (act.type === 'expression' && !EXPRESSION_BY_ID[value]) errors.push(`actions[${idx}]: expression "${value}" does not exist.`);
      if (act.type === 'animation' && !ANIMATION_BY_ID[value]) errors.push(`actions[${idx}]: animation "${value}" does not exist.`);
      if (act.type === 'toggleAccessory' && !ACCESSORY_BY_ID[value]) errors.push(`actions[${idx}]: accessory "${value}" does not exist.`);
      if (act.type === 'background' && !(value in BG_LABELS)) errors.push(`actions[${idx}]: background "${value}" is not valid.`);
      if (act.type === 'togglePhysics' && !['on', 'off'].includes(value)) errors.push(`actions[${idx}]: togglePhysics value must be "on" or "off".`);
      if (act.type === 'hotkey' && !value) errors.push(`actions[${idx}]: hotkey value is required.`);
      cleanActions.push({ id: aid || `action-${idx + 1}`, label: label || aid || `Action ${idx + 1}`, action: { type: act.type, value } as GestureAction });
    });
    if (errors.length) return { ok: false, errors };
    return {
      ok: true, errors: [],
      plugin: {
        id, name: name.slice(0, 60), version: version.slice(0, 20), developer: String(raw.developer || 'Unknown').slice(0, 60),
        description: String(raw.description || '').slice(0, 400), category: String(raw.category || 'Actions').slice(0, 40),
        enabled: true, actions: cleanActions, installedAt: new Date().toISOString(),
      },
    };
  }
  function installPluginText(text: string, sourceName: string) {
    let raw: any;
    try { raw = JSON.parse(text); } catch { setPluginError('Plugin file is not valid JSON.'); addPluginLog('error', `${sourceName}: not valid JSON.`); return false; }
    const res = validatePlugin(raw);
    if (!res.ok || !res.plugin) {
      setPluginError(res.errors.join(' '));
      addPluginLog('error', `${sourceName}: ${res.errors.join(' ')}`);
      return false;
    }
    const plugin = res.plugin;
    const exists = projectRef.current.plugins.some((x) => x.id === plugin.id);
    setProject((p) => ({ ...p, plugins: p.plugins.some((x) => x.id === plugin.id) ? p.plugins.map((x) => (x.id === plugin.id ? { ...plugin, enabled: x.enabled, installedAt: new Date().toISOString() } : x)) : [...p.plugins, plugin] }));
    setPluginError('');
    addPluginLog('info', `${plugin.id}: ${exists ? 'updated to' : 'installed'} v${plugin.version} with ${plugin.actions.length} action(s) from "${sourceName}".`);
    toast.success(`Plugin ${exists ? 'updated' : 'installed'}: ${plugin.name} v${plugin.version}`);
    return true;
  }
  async function uploadPluginFile(file: File | null) {
    if (!file) return;
    if (file.size > 128 * 1024) { setPluginError('Plugin files must be 128 KB or smaller.'); return; }
    setPluginBusy(true);
    try {
      const text = await file.text();
      if (installPluginText(text, file.name)) {
        try {
          await uploadAsset(file, { kind: 'other', tags: ['vtuber', 'plugin'], source: 'vtuber-studio', meta: { role: 'vtuber-plugin' } });
        } catch { /* library copy is optional */ }
      }
    } catch (e: any) { setPluginError(e?.message || 'Could not read the plugin file.'); }
    finally { setPluginBusy(false); }
  }
  async function scanLibraryForPlugins() {
    setPluginBusy(true); setPluginError('');
    let found = 0, installed = 0;
    try {
      const d = await api('/api/assets?limit=400');
      setAssets(Array.isArray(d.assets) ? d.assets : []);
      const list = (Array.isArray(d.assets) ? d.assets : []).filter((a: Asset) => (a.ext || '').toLowerCase() === 'json' && (a.name.toLowerCase().includes('vtuber') || a.name.toLowerCase().includes('plugin') || (a.meta && (a.meta as any).role === 'vtuber-plugin')));
      for (const a of list) {
        if (a.size > 128 * 1024) continue;
        found++;
        try {
          const res = await fetch(a.fileUrl || `/api/assets/${a.id}/file`, { credentials: 'same-origin' });
          if (!res.ok) continue;
          const text = await res.text();
          if (installPluginText(text, a.name)) installed++;
        } catch { addPluginLog('error', `${a.name}: could not be read.`); }
      }
      addPluginLog('info', `Library scan checked ${list.length} JSON asset(s); ${installed} plugin(s) installed or updated.`);
      toast.info(found ? `Scanned ${list.length} JSON asset(s): ${installed} plugin(s) installed.` : 'No JSON plugin assets were found in the Asset Library.');
    } catch (e: any) { toast.error(e?.message || 'Library scan failed.'); }
    finally { setPluginBusy(false); }
  }
  function downloadPluginSdk() {
    const schema = {
      id: 'com.example.my-actions', name: 'My Action Pack', version: '1.0.0', developer: 'Your name',
      description: 'Example declarative action plugin for MODUS VTuber Studio.', category: 'Actions',
      actions: [
        { id: 'wave', label: 'Wave', action: { type: 'animation', value: 'anim-wave' } },
        { id: 'happy', label: 'Happy expression', action: { type: 'expression', value: 'happy' } },
        { id: 'cat-ears', label: 'Toggle cat ears', action: { type: 'toggleAccessory', value: 'cat-ears' } },
      ],
    };
    downloadText('modus-vtuber-plugin-example.json', JSON.stringify(schema, null, 2), 'application/json');
  }

  // ---------- Assistant ----------
  type AssistantMsg = { id: string; role: 'user' | 'assistant'; text: string };
  const [assistantMessages, setAssistantMessages] = useState<AssistantMsg[]>([
    { id: 'welcome', role: 'assistant', text: 'Hi! I am the local VTuber command assistant. I parse commands into real studio edits — I do not call an external AI service. Try "make my avatar wave", "give my avatar a confused expression", "equip the black headphones", or "generate a new outfit concept".' },
  ]);
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [undoSnapshot, setUndoSnapshot] = useState<VtuberProject | null>(null);
  const [outfitCounter, setOutfitCounter] = useState(0);

  function executeAssistant(rawText: string) {
    const text = rawText.trim();
    if (!text) return;
    const result = interpretVtuberCommand(text);
    const prev = projectRef.current;
    const next: VtuberProject = JSON.parse(JSON.stringify(prev));
    const lookup = expressionLookup(next.customExpressions);
    let changed = false;
    const failures: string[] = [];
    for (const intent of result.intents) {
      switch (intent.kind) {
        case 'expression': {
          const def = lookup[intent.id];
          if (!def) { failures.push(`Expression "${intent.id}" not found.`); break; }
          next.expressionMix = [{ id: def.id, weight: 1 }]; changed = true; break;
        }
        case 'create-expression': {
          const source = lookup[intent.baseId] || EXPRESSION_DEFS[0];
          const def: ExpressionDef = {
            id: uid('expr'), name: intent.name, description: `Created by the local assistant from the ${source.name} preset.`,
            params: { ...source.params, ...(intent.tweak || {}) }, vrm: source.vrm ? { ...source.vrm } : undefined,
          };
          next.customExpressions = [...next.customExpressions, def];
          next.expressionMix = [{ id: def.id, weight: 1 }]; changed = true; break;
        }
        case 'pose': {
          const pose = POSE_BY_ID[intent.id] || next.customPoses.find((p) => p.id === intent.id);
          if (!pose) { failures.push(`Pose "${intent.id}" not found.`); break; }
          next.activePoseId = pose.id;
          if (pose.expression && lookup[pose.expression]) next.expressionMix = [{ id: pose.expression, weight: 1 }];
          changed = true; break;
        }
        case 'create-pose': {
          const pose: PoseDef = {
            id: uid('pose'), name: `${intent.name} ${next.customPoses.length + 1}`, category: 'Custom',
            description: 'Created by the local assistant from the current rig pose.', arms2d: JSON.parse(JSON.stringify(poseTargetRef.current)),
          };
          next.customPoses = [...next.customPoses, pose]; next.activePoseId = pose.id; changed = true;
          void intent.label; break;
        }
        case 'animation': {
          if (!animationLookupRef.current[intent.id]) { failures.push(`Animation "${intent.id}" not found.`); break; }
          next.activeAnimationId = intent.id; changed = true; break;
        }
        case 'stop-animation': {
          next.activeAnimationId = 'anim-idle'; changed = true; break;
        }
        case 'create-animation': {
          const def: AnimationDef = {
            id: uid('anim'), name: intent.name, category: 'Custom', description: 'Created by the local assistant from the procedural motion engine.',
            loop: intent.loop, duration: intent.duration, motion: intent.motion, intensity: 1,
          };
          next.customAnimations = [...next.customAnimations, def];
          next.activeAnimationId = def.id; changed = true; break;
        }
        case 'accessory': {
          const def = ACCESSORY_BY_ID[intent.id];
          if (!def) { failures.push(`Accessory "${intent.id}" not found.`); break; }
          const existing = next.accessories.find((a) => a.accessoryId === def.id);
          if (intent.action === 'unequip') {
            next.accessories = next.accessories.filter((a) => a.accessoryId !== def.id); changed = true;
          } else if (intent.action === 'equip') {
            if (existing) next.accessories = next.accessories.map((a) => (a.id === existing.id ? { ...a, visible: true } : a));
            else next.accessories = [...next.accessories, { id: uid('eq'), accessoryId: def.id, offsetX: 0, offsetY: 0, offsetZ: 0, scale: 1, rotation: 0, visible: true }];
            changed = true;
          } else {
            if (existing) next.accessories = next.accessories.map((a) => (a.id === existing.id ? { ...a, visible: !a.visible } : a));
            else next.accessories = [...next.accessories, { id: uid('eq'), accessoryId: def.id, offsetX: 0, offsetY: 0, offsetZ: 0, scale: 1, rotation: 0, visible: true }];
            changed = true;
          }
          break;
        }
        case 'physics': next.physics = { ...next.physics, ...intent.patch }; changed = true; break;
        case 'background': next.scene = { ...next.scene, background: intent.value }; changed = true; break;
        case 'scene': next.scene = { ...next.scene, ...intent.patch }; changed = true; break;
        case 'look': next.look = { ...next.look, ...intent.patch }; changed = true; break;
        case 'tracking': next.tracking = { ...next.tracking, ...intent.patch }; changed = true; break;
        case 'create-outfit': {
          const palettes: { name: string; patch: Partial<Look> }[] = [
            { name: 'Crimson Street', patch: { outfit: 'hoodie', outfitColor: '#2a0f16', outfitShade: '#16070b', accent: '#ff2333', hairColor: '#1b1b28', hairShade: '#0c0c14' } },
            { name: 'Neon Idol', patch: { outfit: 'idol', outfitColor: '#eaf7ff', outfitShade: '#a9c9e6', accent: '#29f0ff', hairColor: '#f4f1ff', hairShade: '#b7b0e8', eyeColor: '#29f0ff' } },
            { name: 'Golden Suit', patch: { outfit: 'suit', outfitColor: '#2a2014', outfitShade: '#140f09', accent: '#ffcf4d', hairColor: '#3b2018', hairShade: '#1e0f0b' } },
            { name: 'Sakura Dress', patch: { outfit: 'dress', outfitColor: '#ffe1ec', outfitShade: '#d69ab5', accent: '#ff4d8d', hairColor: '#ff9ec4', hairShade: '#d65c92', eyeColor: '#ff4d8d' } },
            { name: 'Emerald Jacket', patch: { outfit: 'jacket', outfitColor: '#12261e', outfitShade: '#08140f', accent: '#3ee08c', hairColor: '#242431', hairShade: '#101018', eyeColor: '#3ee08c' } },
          ];
          // Prefer color words in the request when present; otherwise rotate curated palettes.
          const colorWord = /\b(red|crimson|blue|cyan|pink|purple|green|emerald|gold|yellow|orange|white|black)\b/.exec(text.toLowerCase())?.[1];
          const colorMap: Record<string, string> = { red: '#ff2333', crimson: '#ff2333', blue: '#2f6bff', cyan: '#29f0ff', pink: '#ff5fa2', purple: '#8b5cf6', green: '#22c55e', emerald: '#3ee08c', gold: '#ffcf4d', yellow: '#ffcf4d', orange: '#ff8a3d', white: '#f2f2f7', black: '#17171e' };
          const pal = palettes[outfitCounter % palettes.length];
          setOutfitCounter((n) => n + 1);
          const patch = { ...pal.patch };
          if (colorWord && colorMap[colorWord]) { patch.accent = colorMap[colorWord]; patch.outfitColor = colorMap[colorWord] === '#f2f2f7' ? '#e8e8f0' : '#1a1a22'; patch.outfitShade = colorMap[colorWord] === '#f2f2f7' ? '#b8b8c8' : '#0c0c12'; }
          const conceptName = colorWord ? `${colorWord[0].toUpperCase() + colorWord.slice(1)} concept` : pal.name;
          next.look = { ...next.look, ...patch };
          const lookPreset = { id: uid('look'), name: `${conceptName} (assistant)`, look: { ...next.look } };
          setSavedLooks((prev) => [lookPreset, ...prev]);
          changed = true;
          void conceptName;
          break;
        }
        default: break;
      }
    }
    // Extra text for outfit concept is already in result.reply; append failure notes.
    if (changed) {
      setUndoSnapshot(prev);
      setProject(next);
      if (result.intents.some((i) => i.kind === 'animation' || i.kind === 'create-animation' || i.kind === 'stop-animation')) {
        if (vrmaStateRef.current) stopVrmaPlayback();
        setAnimationNonce((n) => n + 1);
      }
      if (result.intents.some((i) => i.kind === 'pose' || i.kind === 'create-pose' || i.kind === 'create-expression')) setPoseOverride(null);
      if (result.intents.some((i) => i.kind === 'create-pose' && false)) { /* unreachable placeholder */ }
    }
    const reply = [result.reply, ...(failures.length ? [`Not applied: ${failures.join(' ')}`] : [])].join(' ').trim();
    setAssistantMessages((prev) => [
      ...prev.slice(-24),
      { id: uid('msg'), role: 'user', text },
      { id: uid('msg'), role: 'assistant', text: reply || 'No change.' },
    ]);
  }
  function sendAssistant(text?: string) {
    const value = (text ?? assistantInput).trim();
    if (!value || assistantBusy) return;
    setAssistantInput('');
    setAssistantBusy(true);
    try { executeAssistant(value); } finally { setAssistantBusy(false); }
  }
  function undoAssistant() {
    if (!undoSnapshot) { toast.info('There is no assistant change to undo.'); return; }
    const snap = JSON.parse(JSON.stringify(undoSnapshot)) as VtuberProject;
    setProject(snap);
    setUndoSnapshot(null);
    setPoseOverride(null);
    setVrmaState(null);
    try { stageRef.current?.stopVrma(); } catch { /* ignore */ }
    setAssistantMessages((prev) => [...prev.slice(-24), { id: uid('msg'), role: 'assistant', text: 'Reverted the last assistant change.' }]);
    toast.info('Last assistant change reverted.');
  }

  // Expose the latest assistant intent executor for future use by quick chips.
  const assistantQuickChips = [
    'Make my avatar wave', 'Give my avatar a confused expression', 'Put my avatar in a sitting pose', 'Equip the black headphones',
    'Make the hair move more naturally', 'Create a new idle animation', 'Create a dancing animation', 'Generate a new outfit concept',
  ];
  void (null as unknown as AssistantIntent);

  // ---------- Layout resizing / floating / workspace presets ----------
  const resizeRef = useRef<{ side: 'left' | 'right'; startX: number; startW: number } | null>(null);
  const floatDragRef = useRef<{ dx: number; dy: number } | null>(null);
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const r = resizeRef.current;
      if (r) {
        if (r.side === 'left') setLayout((l) => ({ ...l, leftWidth: clampNum(r.startW + (e.clientX - r.startX), 140, 360) }));
        else setLayout((l) => ({ ...l, rightWidth: clampNum(r.startW - (e.clientX - r.startX), 300, 720) }));
      }
      const f = floatDragRef.current;
      if (f) {
        setFloatPanel((p) => (p ? { ...p, x: clampNum(e.clientX - f.dx, 8, Math.max(8, window.innerWidth - p.w - 8)), y: clampNum(e.clientY - f.dy, 8, Math.max(8, window.innerHeight - 80)) } : p));
      }
    };
    const onUp = () => { resizeRef.current = null; floatDragRef.current = null; document.body.classList.remove('vt-resizing'); };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp); };
  }, []);
  function startResize(side: 'left' | 'right', e: ReactPointerEvent) {
    e.preventDefault();
    resizeRef.current = { side, startX: e.clientX, startW: side === 'left' ? layout.leftWidth : layout.rightWidth };
    document.body.classList.add('vt-resizing');
  }
  function startFloatDrag(e: ReactPointerEvent) {
    if (!floatPanel) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    floatDragRef.current = { dx: e.clientX - floatPanel.x, dy: e.clientY - floatPanel.y };
  }
  function undockPanel() {
    setFloatPanel({ x: Math.max(16, window.innerWidth - 500), y: 96, w: 440, h: Math.min(680, window.innerHeight - 140) });
  }
  function dockPanel() { setFloatPanel(null); }
  function applyLayoutPreset(preset: { leftWidth: number; rightWidth: number }) {
    setLayout({ leftWidth: clampNum(preset.leftWidth, 140, 360), rightWidth: clampNum(preset.rightWidth, 300, 720) });
  }
  function saveLayoutPreset() {
    const nm = layoutName.trim(); if (!nm) { toast.error('Name the layout preset first.'); return; }
    setSavedLayouts((p) => ({ ...p, [nm.slice(0, 28)]: { ...layout } }));
    setLayoutName('');
    toast.success(`Layout preset saved: ${nm}`);
  }
  function deleteLayoutPreset(nm: string) {
    setSavedLayouts((p) => { const n = { ...p }; delete n[nm]; return n; });
  }

  // Visible workspaces depend on the selected operating mode.
  const allowedWorkspaces = project.uiMode === 'simple' ? WORKSPACES.filter((w) => SIMPLE_WORKSPACES.includes(w.id)) : WORKSPACES;
  const activeWs = allowedWorkspaces.find((w) => w.id === workspace) || allowedWorkspaces[0] || WORKSPACES[0];

  // === WORKSPACE PANELS ===
  function defaultActionFor(type: GestureAction['type']): GestureAction {
    switch (type) {
      case 'pose': return { type, value: 'stand-neutral' };
      case 'expression': return { type, value: 'happy' };
      case 'animation': return { type, value: 'anim-wave' };
      case 'toggleAccessory': return { type, value: 'headphones' };
      case 'background': return { type, value: 'green' };
      case 'togglePhysics': return { type, value: 'off' };
      case 'hotkey': return { type, value: 'm' };
      default: return { type: 'none' };
    }
  }
  function actionValueEditor(action: GestureAction, setAction: (a: GestureAction) => void) {
    const value = 'value' in action ? String(action.value || '') : '';
    if (action.type === 'pose') return (
      <select className="vt-select" value={value} onChange={(e) => setAction({ type: 'pose', value: e.target.value })}>
        {allPoseDefs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    );
    if (action.type === 'expression') return (
      <select className="vt-select" value={value} onChange={(e) => setAction({ type: 'expression', value: e.target.value })}>
        {allExpressions.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
    );
    if (action.type === 'animation') return (
      <select className="vt-select" value={value} onChange={(e) => setAction({ type: 'animation', value: e.target.value })}>
        {allAnimations.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
    );
    if (action.type === 'toggleAccessory') return (
      <select className="vt-select" value={value} onChange={(e) => setAction({ type: 'toggleAccessory', value: e.target.value })}>
        {ACCESSORY_DEFS.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
    );
    if (action.type === 'background') return (
      <select className="vt-select" value={value} onChange={(e) => setAction({ type: 'background', value: e.target.value as BackgroundMode })}>
        {(Object.keys(BG_LABELS) as BackgroundMode[]).map((b) => <option key={b} value={b}>{BG_LABELS[b]}</option>)}
      </select>
    );
    if (action.type === 'togglePhysics') return (
      <select className="vt-select" value={value} onChange={(e) => setAction({ type: 'togglePhysics', value: e.target.value as 'on' | 'off' })}>
        <option value="on">Physics on</option><option value="off">Physics off</option>
      </select>
    );
    if (action.type === 'hotkey') return <input className="input vt-text" value={value} placeholder="Key, e.g. m or 3" onChange={(e) => setAction({ type: 'hotkey', value: e.target.value })} />;
    return null;
  }
  function actionEditor(action: GestureAction, setAction: (a: GestureAction) => void) {
    return (
      <div className="vt-action-editor">
        <select className="vt-select" value={action.type} onChange={(e) => setAction(defaultActionFor(e.target.value as GestureAction['type']))}>
          {ACTION_TYPES.map((t) => <option key={t} value={t}>{t === 'toggleAccessory' ? 'Toggle accessory' : t === 'togglePhysics' ? 'Physics on/off' : t === 'hotkey' ? 'Press hotkey' : t === 'none' ? 'No action' : t[0].toUpperCase() + t.slice(1)}</option>)}
        </select>
        {actionValueEditor(action, setAction)}
      </div>
    );
  }
  function toggleTracker(key: 'faceEnabled' | 'handsEnabled' | 'bodyEnabled', value: boolean) {
    setTracking({ [key]: value });
    const cur = liveFrameRef.current;
    if (!value) {
      liveFrameRef.current = { ...cur, ...(key === 'faceEnabled' ? { face: null } : key === 'handsEnabled' ? { hands: { left: null, right: null } } : { body: null }) };
    }
    if (!value && camStateRef.current === 'on') {
      const next = { ...projectRef.current.tracking, [key]: value };
      if (!next.faceEnabled && !next.handsEnabled && !next.bodyEnabled) { toast.info('All trackers are off, so the camera stopped.'); stopCameraRef.current(); }
    }
  }

  function panelLive() {
    const s = project.tracking;
    return (
      <>
        <VtSection title="Camera & tracking sources" hint="The camera starts only when you press Start tracking. All processing stays on this computer.">
          <div className="vt-btn-row">
            {camState === 'on' || camState === 'starting' ? (
              <button type="button" className="btn btn-danger" onClick={() => stopCameraRef.current()}><Square size={14} />{camState === 'starting' ? 'Cancel start' : 'Stop tracking & camera'}</button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => { void startCameraRef.current(); }}><Video size={14} />Start tracking</button>
            )}
            <button type="button" className="btn" onClick={() => { void refreshDevices(); }}><RefreshCw size={14} />Refresh devices</button>
          </div>
          {camError && <InfoNote tone="red">{camError}</InfoNote>}
          {camWarning && <InfoNote tone="amber">{camWarning}</InfoNote>}
          {camState === 'on' && <div className="vt-live-banner"><span className="vt-dot" />Tracking live · camera indicator is on · nothing is uploaded</div>}
          <div className="vt-grid-3">
            <Toggle checked={s.faceEnabled} onChange={(v) => toggleTracker('faceEnabled', v)} label="Face" hint="MediaPipe Face Landmarker" />
            <Toggle checked={s.handsEnabled} onChange={(v) => toggleTracker('handsEnabled', v)} label="Hands" hint="Both hands + gestures" />
            <Toggle checked={s.bodyEnabled} onChange={(v) => toggleTracker('bodyEnabled', v)} label="Body" hint="33-point body pose" />
          </div>
          {!s.faceEnabled && !s.handsEnabled && !s.bodyEnabled && <InfoNote tone="amber">Turn on Face, Hands or Body tracking before you start the camera.</InfoNote>}
          <div className="vt-grid-2">
            <VtSelect label="Camera" value={s.cameraId} onChange={(v) => setTracking({ cameraId: v })} options={[{ value: '', label: devices.length ? 'System default camera' : 'Default (press Refresh to list cameras)' }, ...devices.filter((d) => d.id).map((d) => ({ value: d.id, label: d.label }))]} hint={camState === 'on' ? 'Changing camera restarts tracking.' : undefined} />
            <VtSelect label="Resolution" value={s.resolution} onChange={(v) => setTracking({ resolution: v })} options={[{ value: '480', label: '480p · 640×480 (fast)' }, { value: '720', label: '720p · 1280×720' }, { value: '1080', label: '1080p · 1920×1080' }]} />
            <VtSelect label="Tracking frame rate" value={String(s.fps) as '15' | '24' | '30'} onChange={(v) => setTracking({ fps: Number(v) })} options={[16, 20, 24, 30, 40, 60].map((f) => ({ value: String(f) as any, label: `${f} fps` }))} />
            <VtSelect label="Tracker delegate" value={s.delegate} onChange={(v) => setTracking({ delegate: v })} options={[{ value: 'GPU', label: 'GPU (falls back to CPU if needed)' }, { value: 'CPU', label: 'CPU' }]} />
          </div>
          <div className="vt-kv-list">
            <div><span>Loaded delegates</span><strong className="mono">{Object.entries(delegateInfo).map(([k, v]) => `${k}:${v}`).join(' · ') || 'none yet'}</strong></div>
            <div><span>Detect speed</span><strong className="mono">{trackStats.fps} fps · {trackStats.detectMs} ms per pass</strong></div>
            <div><span>Detection warnings</span><strong className="mono">{trackStats.warnings[0] || 'none'}</strong></div>
          </div>
          <InfoNote tone="blue" icon={<ShieldCheck size={15} />}>Privacy: camera frames go only to the local MediaPipe WebAssembly models from this server. No camera data is sent to external AI services. Switching tabs or stopping tracking turns the camera off.</InfoNote>
        </VtSection>

        <VtSection title="Quick controls" hint="Changes apply to the live preview immediately.">
          <VtSelect label="Expression" value={project.expressionMix[0]?.id || 'neutral'} onChange={(id) => setProject((p) => ({ ...p, expressionMix: [{ id, weight: 1 }] }))} options={allExpressions.map((e) => ({ value: e.id, label: e.name }))} />
          <VtSelect label="Pose" value={poseOverride ? '__override' : project.activePoseId} onChange={(id) => { if (id === '__override') return; setPoseOverride(null); setProject((p) => ({ ...p, activePoseId: id })); }} options={[...(poseOverride ? [{ value: '__override', label: 'Custom pose override (edited in Pose Studio)' }] : []), ...POSE_CATEGORIES.flatMap((cat) => allPoseDefs.filter((p) => p.category === cat).map((p) => ({ value: p.id, label: `${cat} · ${p.name}` })))]} />
          <VtSelect label="Animation layer" value={project.activeAnimationId} onChange={(id) => { if (vrmaState) stopVrmaPlayback(); setProject((p) => ({ ...p, activeAnimationId: id })); setAnimationNonce((n) => n + 1); }} options={allAnimations.map((a) => ({ value: a.id, label: `${a.name}${a.loop ? ' (loop)' : ' (once)'}${a.category === 'Custom' ? ' · custom' : ''}` }))} />
          <div className="vt-tab-row wrap">
            <button type="button" className={cx('chip', project.motion.poseEnabled && 'active')} onClick={() => { setMotion({ poseEnabled: !project.motion.poseEnabled }); toast.info(!project.motion.poseEnabled ? 'Pose system enabled.' : 'Pose system disabled. Live tracking takes control.'); }}><Move size={12} />Pose system {project.motion.poseEnabled ? 'ON' : 'OFF'}</button>
            <button type="button" className={cx('chip', project.motion.animationEnabled && project.motion.systems.animation.enabled && 'active')} onClick={() => { const on = !(project.motion.animationEnabled && project.motion.systems.animation.enabled); if (!on && vrmaState) stopVrmaPlayback(); setMotion({ animationEnabled: on, systems: { ...project.motion.systems, animation: { ...project.motion.systems.animation, enabled: on } } }); toast.info(on ? 'Animation system enabled.' : 'Animation system disabled. Animations stopped.'); }}><Clapperboard size={12} />Animation {project.motion.animationEnabled && project.motion.systems.animation.enabled ? 'ON' : 'OFF'}</button>
            <button type="button" className="chip" onClick={() => setWorkspace('mixer')}><Blend size={12} />Open Motion Priority Mixer</button>
          </div>
          <div className="vt-btn-row">
            <button type="button" className="btn btn-sm" onClick={() => { if (vrmaState) stopVrmaPlayback(); setProject((p) => ({ ...p, activeAnimationId: 'anim-idle' })); setAnimationNonce((n) => n + 1); }}><RotateCcw size={13} />Reset to idle</button>
            <button type="button" className="btn btn-sm" onClick={() => setAnimationNonce((n) => n + 1)}><Play size={13} />Restart animation</button>
            {poseOverride && <button type="button" className="btn btn-sm" onClick={() => setPoseOverride(null)}><RotateCcw size={13} />Clear pose override</button>}
          </div>
        </VtSection>

        <VtSection title="Tracking profiles" hint="Switch profiles without restarting the studio. New models load when a profile turns them on.">
          <div className="vt-profile-grid">
            {TRACKING_PROFILES.map((pr) => (
              <button key={pr.id} type="button" className="vt-profile-card" onClick={() => applyTrackingProfile(pr)} title={pr.description}>
                <strong>{pr.name}</strong><span>{pr.description}</span>
              </button>
            ))}
          </div>
          {project.customProfiles.length > 0 && (
            <div className="vt-profile-grid">
              {project.customProfiles.map((pr) => (
                <button key={pr.id} type="button" className="vt-profile-card is-custom" onClick={() => applyTrackingProfile(pr)} title={pr.description}>
                  <strong>{pr.name}</strong><span>Custom profile</span>
                </button>
              ))}
            </div>
          )}
        </VtSection>

        <VtSection title="Live diagnostics">
          <div className="vt-diag-grid">
            <div className={cx('vt-diag-card', liveSnap.face?.detected && 'is-on')}><span>Face</span><strong>{liveSnap.face?.detected ? `yaw ${fmtSigned(liveSnap.face.yaw)} · pitch ${fmtSigned(liveSnap.face.pitch)}` : 'not detected'}</strong><small>{liveSnap.face?.detected ? `mouth ${liveSnap.face.mouthOpen.toFixed(2)} · eyes ${liveSnap.face.eyeOpenL.toFixed(2)} / ${liveSnap.face.eyeOpenR.toFixed(2)}` : 'Face the camera in good light'}</small></div>
            <div className={cx('vt-diag-card', (liveSnap.hands.left || liveSnap.hands.right) && 'is-on')}><span>Hands</span><strong>{[liveSnap.hands.left && `L ${GESTURE_LABELS[liveSnap.hands.left.gesture] || liveSnap.hands.left.gesture}`, liveSnap.hands.right && `R ${GESTURE_LABELS[liveSnap.hands.right.gesture] || liveSnap.hands.right.gesture}`].filter(Boolean).join(' · ') || 'not detected'}</strong><small>{liveSnap.hands.left || liveSnap.hands.right ? 'Use Hand Tracking Studio for finger data' : liveSnap.hands.left || liveSnap.hands.right ? '' : 'Show both hands inside the camera frame'}</small></div>
            <div className={cx('vt-diag-card', liveSnap.body?.detected && 'is-on')}><span>Body</span><strong>{liveSnap.body?.detected ? `arms L ${Math.round(liveSnap.body.armL.raise)}° · R ${Math.round(liveSnap.body.armR.raise)}°` : 'not detected'}</strong><small>{liveSnap.body?.detected ? `visibility ${Math.round(liveSnap.body.visibility * 100)}% · lean ${fmtSigned(liveSnap.body.lean)}` : 'Step back so shoulders and hips are visible'}</small></div>
          </div>
          {autoExprId && <div className="vt-pill-line"><Badge tone="red" dot>Auto expression: {EXPRESSION_BY_ID[autoExprId]?.name || autoExprId}</Badge><span className="vt-muted">Detected from face cues. Turn off in Expression Studio.</span></div>}
          {lastActionLog && <div className="vt-muted vt-mono-line">Last action · {lastActionLog}</div>}
        </VtSection>
      </>
    );
  }

  function panelHands() {
    const s = project.tracking;
    const renderHand = (hand: HandState | null, title: string) => (
      <div className={cx('vt-hand-card', hand && 'is-on')}>
        <div className="vt-hand-head"><strong>{title}</strong><Badge tone={hand ? 'green' : 'neutral'} dot>{hand ? (GESTURE_LABELS[hand.gesture] || hand.gesture) : 'No hand'}</Badge></div>
        {hand ? (
          <>
            <div className="vt-finger-bars">
              {['Thumb', 'Index', 'Middle', 'Ring', 'Little'].map((name, i) => (
                <div key={name} className="vt-finger-row"><span>{name}</span><div className="vt-bar"><i style={{ width: `${Math.round(hand.fingers[i] * 100)}%` }} /></div><b className="mono">{Math.round(hand.fingers[i] * 100)}%</b></div>
              ))}
            </div>
            <div className="vt-kv-list compact">
              <div><span>Gesture confidence</span><strong>{Math.round(hand.gestureConfidence * 100)}%</strong></div>
              <div><span>Hand confidence</span><strong>{Math.round(hand.confidence * 100)}%</strong></div>
              <div><span>Pinch</span><strong>{Math.round(hand.pinch * 100)}%</strong></div>
              <div><span>Position X / Y</span><strong className="mono">{fmtSigned(hand.x)} / {fmtSigned(hand.y)}</strong></div>
              <div><span>Rotation · size</span><strong className="mono">{Math.round(hand.rotation)}° · {hand.size.toFixed(2)}</strong></div>
            </div>
          </>
        ) : <div className="vt-empty-mini">Show the hand in the camera frame. Tracking must be on and Hands enabled.</div>}
      </div>
    );
    const updateBinding = (id: string, patch: Partial<GestureBinding>) => setProject((p) => ({ ...p, gestureBindings: p.gestureBindings.map((b) => (b.id === id ? { ...b, ...patch } : b)) }));
    const addBinding = () => setProject((p) => ({ ...p, gestureBindings: [...p.gestureBindings, { id: uid('gb'), gesture: 'peace', hand: 'either', action: { type: 'pose', value: 'social-peace' }, enabled: true }] }));
    return (
      <>
        <VtSection title="Hand tracking" hint="Both hands are tracked independently with 21 landmarks each. Finger extension is estimated from landmark angles.">
          <div className="vt-btn-row">
            {camState === 'on' ? <button type="button" className="btn btn-danger" onClick={() => stopCameraRef.current()}><Square size={14} />Stop camera</button> : <button type="button" className="btn btn-primary" onClick={() => { if (!project.tracking.handsEnabled) toggleTracker('handsEnabled', true); void startCameraRef.current(); }} disabled={camState === 'starting'}><Video size={14} />Start hand tracking</button>}
            <Toggle checked={s.handsEnabled} onChange={(v) => toggleTracker('handsEnabled', v)} label="Hands enabled" />
          </div>
          <div className="vt-hand-grid">{renderHand(liveSnap.hands.left, 'Left hand (subject)')}{renderHand(liveSnap.hands.right, 'Right hand (subject)')}</div>
          {gestureLog.length > 0 && <div className="vt-gesture-log"><div className="vt-field-label">Recent gesture triggers</div>{gestureLog.map((line, i) => <div key={i} className="vt-mono-line">{line}</div>)}</div>}
          <InfoNote tone="neutral" icon={<Info size={15} />}>Tips: keep hands at least 30 cm from the camera, one hand per side, palm facing the camera. Fast motion or crossed hands lower confidence. The handedness label comes from MediaPipe; the preview is mirrored for a selfie view.</InfoNote>
        </VtSection>

        <VtSection title="Hand settings">
          <div className="vt-grid-2">
            <VtRange label="Hand sensitivity" value={s.handSensitivity} min={0.4} max={1.8} step={0.05} onChange={(v) => setTracking({ handSensitivity: v })} hint="Independent from face and body sensitivity." />
            <VtRange label="Movement smoothing" value={s.smoothing} min={0} max={0.9} step={0.01} onChange={(v) => setTracking({ smoothing: v })} hint="Higher is smoother but adds delay." />
          </div>
          <div className="vt-grid-2">
            <Toggle checked={s.showLandmarks} onChange={(v) => setTracking({ showLandmarks: v })} label="Show hand & body landmarks" hint="Drawn over the camera preview." />
            <Toggle checked={s.mirror} onChange={(v) => setTracking({ mirror: v })} label="Mirror camera preview" hint="Selfie view. Changes preview and avatar side mapping." />
          </div>
          <div className="vt-grid-3">
            <Toggle checked={s.gestureEnabled} onChange={(v) => setTracking({ gestureEnabled: v })} label="Gesture actions" />
            <VtRange label="Gesture delay" value={s.gestureDelayMs} min={0} max={800} step={10} suffix=" ms" onChange={(v) => setTracking({ gestureDelayMs: v })} hint="Hold time before a gesture fires." />
            <VtRange label="Gesture cooldown" value={s.gestureCooldownMs} min={100} max={3000} step={50} suffix=" ms" onChange={(v) => setTracking({ gestureCooldownMs: v })} hint="Minimum time between repeats." />
            <VtRange label="Gesture confidence" value={s.gestureConfidence} min={0.3} max={0.95} step={0.01} onChange={(v) => setTracking({ gestureConfidence: v })} hint="Required classifier confidence." />
          </div>
          <InfoNote tone="neutral">Per-hand calibration bias is not separate in this build. Both hands share the sensitivity, smoothing, delay, cooldown and confidence settings above. Use the live finger bars to check your own open/closed hand range.</InfoNote>
        </VtSection>

        <VtSection title="Gesture bindings" hint="Bind one gesture, or a two-hand combination, to a real studio action. Changes save automatically." actions={<button type="button" className="btn btn-sm" onClick={addBinding}><Plus size={13} />Add binding</button>}>
          {project.gestureBindings.length === 0 && <div className="vt-empty-mini">No gesture bindings yet. Add one to trigger poses, expressions, animations, accessories or scene changes.</div>}
          <div className="vt-binding-list">
            {project.gestureBindings.map((b) => (
              <div key={b.id} className={cx('vt-binding-card', !b.enabled && 'is-off')}>
                <div className="vt-binding-row">
                  <select className="vt-select" value={b.gesture} onChange={(e) => updateBinding(b.id, { gesture: e.target.value })} title="First hand gesture">
                    {RECOGNIZABLE_GESTURES.filter((g) => g !== 'unknown').map((g) => <option key={g} value={g}>{GESTURE_LABELS[g] || g}</option>)}
                  </select>
                  <span className="vt-plus">+</span>
                  <select className="vt-select" value={b.combo || ''} onChange={(e) => updateBinding(b.id, { combo: e.target.value || undefined })} title="Optional second-hand combination">
                    <option value="">No second hand</option>
                    {RECOGNIZABLE_GESTURES.filter((g) => g !== 'unknown' && g !== b.gesture).map((g) => <option key={g} value={g}>{GESTURE_LABELS[g] || g}</option>)}
                  </select>
                  <select className="vt-select narrow" value={b.hand} onChange={(e) => updateBinding(b.id, { hand: e.target.value as GestureBinding['hand'] })} title="Which hand">
                    <option value="either">Either</option><option value="left">Left</option><option value="right">Right</option>
                  </select>
                </div>
                <div className="vt-binding-row">
                  <span className="vt-muted">Action</span>
                  {actionEditor(b.action, (action) => updateBinding(b.id, { action }))}
                </div>
                <div className="vt-binding-foot">
                  <label className="vt-inline-check"><input type="checkbox" checked={b.enabled} onChange={(e) => updateBinding(b.id, { enabled: e.target.checked })} />Enabled</label>
                  <button type="button" className="vt-mini-btn danger" onClick={() => setProject((p) => ({ ...p, gestureBindings: p.gestureBindings.filter((x) => x.id !== b.id) }))} title="Delete binding"><Trash2 size={13} /></button>
                </div>
              </div>
            ))}
          </div>
          <InfoNote tone="neutral">A combination fires only when both selected gestures are seen on opposite hands at the same time. Example: Peace + Thumbs up → pose.</InfoNote>
        </VtSection>
      </>
    );
  }

  function panelMocap() {
    const b = liveSnap.body?.detected ? liveSnap.body : null;
    const s = project.tracking;
    return (
      <>
        <VtSection title="Full-body motion capture" hint="One webcam estimates a 33-landmark body pose with MediaPipe Pose Landmarker. Feet, hidden limbs and depth are estimates.">
          <div className="vt-btn-row">
            {camState === 'on' ? <button type="button" className="btn btn-danger" onClick={() => stopCameraRef.current()}><Square size={14} />Stop camera</button> : <button type="button" className="btn btn-primary" onClick={() => { if (!project.tracking.bodyEnabled) toggleTracker('bodyEnabled', true); void startCameraRef.current(); }} disabled={camState === 'starting'}><Video size={14} />Start body tracking</button>}
            <Toggle checked={s.bodyEnabled} onChange={(v) => toggleTracker('bodyEnabled', v)} label="Body tracking" />
            <button type="button" className="btn btn-sm" onClick={() => setTracking({ showSkeleton: !s.showSkeleton })}><Accessibility size={13} />{s.showSkeleton ? 'Hide skeleton' : 'Show skeleton'}</button>
          </div>
          <div className="vt-mocap-status">
            <Badge tone={b ? 'green' : 'neutral'} dot>{b ? `Body detected · visibility ${Math.round(b.visibility * 100)}%` : 'No body detected'}</Badge>
            {recState === 'recording' && <Badge tone="red" dot>Recording {recElapsed.toFixed(1)}s · {recFrameCount} frames</Badge>}
            {playback?.playing && <Badge tone="amber" dot>Clip playback: {selectedClip?.name}</Badge>}
          </div>
          {b ? (
            <div className="vt-body-readout">
              <div className="vt-limb-card"><span>Position</span><div className="vt-bar"><i style={{ width: `${Math.min(100, Math.abs(b.centerX) * 80)}%` }} /></div><small className="mono">X {fmtSigned(b.centerX)} · Y {fmtSigned(b.centerY)} · scale {b.scale.toFixed(2)}</small></div>
              <div className="vt-limb-card"><span>Lean & yaw</span><div className="vt-bar"><i style={{ width: `${Math.min(100, Math.abs(b.lean) * 100)}%` }} /></div><small className="mono">lean {fmtSigned(b.lean)} · yaw {fmtSigned(b.bodyYaw)} · shoulders {fmtSigned(b.shoulderTilt)}</small></div>
              <div className="vt-limb-card"><span>Arm {b.armL.raise >= 0 ? 'L' : 'R'} raise</span><div className="vt-bar"><i style={{ width: `${clamp01(b.armL.raise / 180) * 100}%` }} /></div><small className="mono">L {Math.round(b.armL.raise)}° · bend {Math.round(b.armL.bend)}°</small></div>
              <div className="vt-limb-card"><span>Arm R raise</span><div className="vt-bar"><i style={{ width: `${clamp01(b.armR.raise / 180) * 100}%` }} /></div><small className="mono">R {Math.round(b.armR.raise)}° · bend {Math.round(b.armR.bend)}°</small></div>
              <div className="vt-limb-card"><span>Legs</span><div className="vt-bar"><i style={{ width: `${clamp01((b.legL.lift + b.legR.lift) / 2) * 100}%` }} /></div><small className="mono">L lift {fmtSigned(b.legL.lift)} · R lift {fmtSigned(b.legR.lift)}</small></div>
            </div>
          ) : <div className="vt-empty-mini">Stand back until your head, shoulders, hips and arms fit in the camera frame. Good light and a plain background help.</div>}
          <InfoNote tone="amber" icon={<AlertTriangle size={15} />}>Single-webcam limits: the tracker cannot know true depth or joints hidden behind your body. Arms and torso drive the 2D rig and VRM avatar. Leg lift and knee bend drive VRM legs only — the 2D vector rig has no leg joints. Side-facing and multi-camera fusion are not included.</InfoNote>
        </VtSection>

        <VtSection title="Body tracking settings">
          <div className="vt-grid-2">
            <VtRange label="Body sensitivity" value={s.bodySensitivity} min={0.4} max={1.8} step={0.05} onChange={(v) => setTracking({ bodySensitivity: v })} />
            <VtRange label="Pose sensitivity" value={s.poseSensitivity} min={0.4} max={1.8} step={0.05} onChange={(v) => setTracking({ poseSensitivity: v })} />
            <VtRange label="Body smoothing" value={s.smoothing} min={0} max={0.9} step={0.01} onChange={(v) => setTracking({ smoothing: v })} />
            <VtRange label="Dead zone" value={s.deadZone} min={0} max={0.25} step={0.01} onChange={(v) => setTracking({ deadZone: v })} />
            <VtRange label="Prediction" value={s.prediction} min={0} max={0.4} step={0.01} onChange={(v) => setTracking({ prediction: v })} hint="Leads fast movement slightly to hide latency." />
            <VtRange label="Confidence threshold" value={s.confidenceThreshold} min={0.1} max={0.9} step={0.05} onChange={(v) => setTracking({ confidenceThreshold: v })} />
          </div>
        </VtSection>

        <VtSection title="Record motion" hint="Capture the live tracking stream as a reusable motion clip. No camera video is saved.">
          <div className="vt-btn-row">
            {recState === 'recording' ? <button type="button" className="btn btn-danger" onClick={stopMotionRecording}><Square size={14} />Stop & save clip ({recElapsed.toFixed(1)}s)</button> : <button type="button" className="btn btn-primary" onClick={startMotionRecording}><CircleDot size={14} />Start recording</button>}
            <button type="button" className="btn" onClick={() => setWorkspace('recording')}><Radio size={14} />Motion Recording workspace</button>
          </div>
          <div className="vt-muted">Saved clips: {project.motionClips.length}. Recording only starts when you press the button.</div>
        </VtSection>

        <VtSection title="Cameras & external tracking">
          <div className="vt-kv-list">
            <div><span>Cameras found</span><strong>{devices.length || 'unknown (press Refresh in Live Tracking Studio)'}</strong></div>
            <div><span>Active camera</span><strong>One webcam per session (face + hands + body in one pass)</strong></div>
            <div><span>Multiple-camera fusion</span><strong className="vt-muted">Not included in this build</strong></div>
            <div><span>External tracking (VMC, OSC, UDP, OpenXR, VTube Studio API)</span><strong className="vt-muted">Not connected</strong></div>
          </div>
          <InfoNote tone="neutral">No fake external inputs are shown. The studio reports only trackers that are actually implemented: local MediaPipe Face, Hands and Pose.</InfoNote>
        </VtSection>
      </>
    );
  }

  function panelAdvanced() {
    const s = project.tracking;
    return (
      <>
        <VtSection title="Tracking profiles" hint="Profiles save the complete tracking configuration. Built-in profiles can be applied at any time.">
          <div className="vt-profile-grid">
            {TRACKING_PROFILES.map((pr) => (
              <button key={pr.id} type="button" className="vt-profile-card" onClick={() => applyTrackingProfile(pr)} title={pr.description}><strong>{pr.name}</strong><span>{pr.description}</span></button>
            ))}
            {project.customProfiles.map((pr) => (
              <div key={pr.id} className="vt-profile-card is-custom">
                <button type="button" className="vt-profile-plain" onClick={() => applyTrackingProfile(pr)}><strong>{pr.name}</strong><span>Custom profile</span></button>
                <button type="button" className="vt-mini-btn danger" onClick={() => deleteTrackingProfile(pr.id)} title="Delete profile"><Trash2 size={12} /></button>
              </div>
            ))}
          </div>
          <div className="vt-inline-form">
            <input className="input vt-text" placeholder="Custom profile name" value={profName} onChange={(e) => setProfName(e.target.value)} maxLength={40} />
            <button type="button" className="btn" onClick={() => { saveTrackingProfile(profName); setProfName(''); }}><Save size={14} />Save current settings</button>
          </div>
        </VtSection>

        <VtSection title="Camera & engine">
          <div className="vt-grid-2">
            <VtSelect label="Camera device" value={s.cameraId} onChange={(v) => setTracking({ cameraId: v })} options={[{ value: '', label: 'System default camera' }, ...devices.filter((d) => d.id).map((d) => ({ value: d.id, label: d.label }))]} />
            <VtSelect label="Tracking engine" value="mediapipe" onChange={() => { /* only one engine is installed */ }} options={[{ value: 'mediapipe', label: 'MediaPipe Tasks Vision 1.5.0 (local)' }]} hint="OpenSeeFace and other engines are not installed." />
            <VtSelect label="Camera resolution" value={s.resolution} onChange={(v) => setTracking({ resolution: v })} options={[{ value: '480', label: '480p · 640×480 (fast)' }, { value: '720', label: '720p · 1280×720' }, { value: '1080', label: '1080p · 1920×1080' }]} />
            <VtSelect label="Tracking frame rate" value={String(s.fps) as any} onChange={(v) => setTracking({ fps: Number(v) })} options={[16, 20, 24, 30, 40, 60].map((f) => ({ value: String(f), label: `${f} fps` }))} />
            <VtSelect label="Delegate" value={s.delegate} onChange={(v) => setTracking({ delegate: v })} options={[{ value: 'GPU', label: 'GPU (CPU fallback)' }, { value: 'CPU', label: 'CPU' }]} hint="GPU uses WebGL; if it fails the tracker falls back to CPU." />
            <Toggle checked={s.mirror} onChange={(v) => setTracking({ mirror: v })} label="Mirror camera preview" hint="Selfie view." />
            <Toggle checked={s.showLandmarks} onChange={(v) => setTracking({ showLandmarks: v })} label="Show landmarks" hint="Hands, body points and face direction marker." />
            <Toggle checked={s.showSkeleton} onChange={(v) => setTracking({ showSkeleton: v })} label="Show.body skeleton" hint="Lines over the camera preview." />
            <Toggle checked={project.expressionAuto} onChange={(v) => update({ expressionAuto: v })} label="Auto expression from tracking" hint="Smile, anger, surprise and sadness cues pick a preset." />
          </div>
          <div className="vt-grid-2">
            <VtRange label="Brightness (preview + detection)" value={s.brightness} min={0.6} max={1.6} step={0.02} onChange={(v) => setTracking({ brightness: v })} hint="Canvas filter applied before landmark detection and on the camera preview." />
            <VtRange label="Contrast (preview + detection)" value={s.contrast} min={0.6} max={1.6} step={0.02} onChange={(v) => setTracking({ contrast: v })} hint="Higher contrast can separate hands from a busy background." />
            <VtRange label="Jitter reduction" value={s.jitterReduction} min={0} max={1} step={0.05} onChange={(v) => setTracking({ jitterReduction: v })} hint="Extra low-pass pass on top of smoothing. Higher is steadier but slower." />
            <Toggle checked={s.showGuides} onChange={(v) => setTracking({ showGuides: v })} label="Camera positioning guides" hint="Rule-of-thirds grid, head oval and shoulder oval over the camera preview." />
            <Toggle checked={s.occlusionPrediction} onChange={(v) => setTracking({ occlusionPrediction: v })} label="Occlusion hold" hint="Hold the last valid face, hand or body data for up to 0.45 s when one tracker drops out." />
            <Toggle checked={s.showLandmarks} onChange={(v) => setTracking({ showLandmarks: v })} label="Tracking visualization" hint="Hand landmarks, labels and face direction marker." />
            <Toggle checked={s.showSkeleton} onChange={(v) => setTracking({ showSkeleton: v })} label="Debug skeleton overlay" hint="Body skeleton on the camera preview and the skeleton on a supported 3D rig." />
          </div>
          <InfoNote tone="neutral">Hardware exposure, focus, white balance and orientation are controlled by the camera driver or operating system. The browser does not offer reliable per-camera controls for them, so no fake exposure slider is shown. Brightness and contrast above are a real canvas filter applied before the local MediaPipe pass and on the preview. Low-light recovery is still limited — add a light in front of you.</InfoNote>
        </VtSection>

        <VtSection title="Sensitivities & response">
          <div className="vt-grid-2">
            <VtRange label="Global sensitivity" value={s.sensitivity} min={0.4} max={1.8} step={0.05} onChange={(v) => setTracking({ sensitivity: v })} />
            <VtRange label="Face sensitivity" value={s.faceSensitivity} min={0.4} max={1.8} step={0.05} onChange={(v) => setTracking({ faceSensitivity: v })} />
            <VtRange label="Hand sensitivity" value={s.handSensitivity} min={0.4} max={1.8} step={0.05} onChange={(v) => setTracking({ handSensitivity: v })} />
            <VtRange label="Body sensitivity" value={s.bodySensitivity} min={0.4} max={1.8} step={0.05} onChange={(v) => setTracking({ bodySensitivity: v })} />
            <VtRange label="Pose sensitivity" value={s.poseSensitivity} min={0.4} max={1.8} step={0.05} onChange={(v) => setTracking({ poseSensitivity: v })} />
            <VtRange label="Smoothing" value={s.smoothing} min={0} max={0.9} step={0.01} onChange={(v) => setTracking({ smoothing: v })} hint="0 = raw and fast, 0.9 = very smooth." />
            <VtRange label="Dead zone" value={s.deadZone} min={0} max={0.25} step={0.01} onChange={(v) => setTracking({ deadZone: v })} hint="Ignores tiny movements near center." />
            <VtRange label="Movement amplification" value={s.amplification} min={0.5} max={2} step={0.05} onChange={(v) => setTracking({ amplification: v })} />
            <VtRange label="Blink sensitivity" value={s.blinkSensitivity} min={0.5} max={1.6} step={0.05} onChange={(v) => setTracking({ blinkSensitivity: v })} />
            <VtRange label="Mouth sensitivity" value={s.mouthSensitivity} min={0.5} max={1.8} step={0.05} onChange={(v) => setTracking({ mouthSensitivity: v })} />
            <VtRange label="Expression threshold" value={s.expressionThreshold} min={0.15} max={0.75} step={0.01} onChange={(v) => setTracking({ expressionThreshold: v })} hint="Auto expression trigger level." />
            <VtRange label="Prediction" value={s.prediction} min={0} max={0.4} step={0.01} onChange={(v) => setTracking({ prediction: v })} />
            <VtRange label="Confidence threshold" value={s.confidenceThreshold} min={0.1} max={0.9} step={0.05} onChange={(v) => setTracking({ confidenceThreshold: v })} />
          </div>
          <div className="vt-feature-flags">
            <span className={cx('vt-flag', s.faceEnabled && 'on')}>Face {s.faceEnabled ? 'on' : 'off'}</span>
            <span className={cx('vt-flag', s.handsEnabled && 'on')}>Hands {s.handsEnabled ? 'on' : 'off'}</span>
            <span className={cx('vt-flag', s.bodyEnabled && 'on')}>Body {s.bodyEnabled ? 'on' : 'off'}</span>
          </div>
        </VtSection>

        <VtSection title="Face calibration" hint="Set neutral in the middle of the camera frame with a relaxed face, then adjust the offsets by hand if needed.">
          <div className="vt-btn-row">
            <button type="button" className="btn btn-primary" onClick={setNeutralCalibration}><Crosshair size={14} />Set neutral from live face</button>
            <button type="button" className="btn" onClick={resetCalibration}><RotateCcw size={14} />Reset calibration</button>
          </div>
          <div className="vt-grid-2">
            {CALIBRATION_KEYS.map((key) => (
              <VtRange key={key} label={`${key === 'yaw' ? 'Yaw' : key === 'pitch' ? 'Pitch' : key === 'roll' ? 'Roll' : key === 'eyeOpen' ? 'Eye openness' : key === 'gazeX' ? 'Gaze X' : 'Gaze Y'} neutral`} value={calibration[key]} min={key === 'eyeOpen' ? 0.6 : key.startsWith('gaze') ? -1 : -1.5} max={key === 'eyeOpen' ? 1.3 : key.startsWith('gaze') ? 1 : 1.5} step={0.01} onChange={(v) => setTracking({ calibrate: { ...calibration, [key]: v } })} />
            ))}
          </div>
        </VtSection>

        <VtSection title="Tracking confidence by body part" hint="Confidence comes from live landmark visibility and detector scores. It shows why a movement may not be detected.">
          {(() => { const conf = trackingConfidence(liveSnap); return (
            <>
              <div className="vt-diag-grid">
                {conf.map((p) => (
                  <div key={p.key} className={cx('vt-diag-card', p.value > 0.55 && 'is-on')}>
                    <span>{p.label}</span>
                    <strong>{Math.round(p.value * 100)}%</strong>
                    <div className="vt-bar"><i style={{ width: `${Math.round(p.value * 100)}%` }} /></div>
                    <small>{p.note}</small>
                  </div>
                ))}
              </div>
              <div className="vt-muted vt-mono-line">Summary: {partConfidenceSummary(conf)}</div>
            </>
          ); })()}
          <InfoNote tone="amber" icon={<AlertTriangle size={15} />}>Tongue visibility, tongue position, teeth visibility, lip compression and true 3D depth are not detectable with the installed MediaPipe Face Landmarker. MODUS reports 0% for tongue and does not invent tongue values. A normal webcam cannot reliably reconstruct hidden joints, crossed arms or limbs outside the frame. Use better lighting, step back, or add a WebSocket tracking source in External Tracking. Multi-camera fusion and higher-quality AI tongue models are not included.</InfoNote>
        </VtSection>

        <VtSection title="Tracking diagnostics & image test" hint="Run the local MediaPipe models on a still image to check detection. Live camera must be off.">
          <div className="vt-btn-row">
            <label className={cx('btn', (camState === 'on' || stillBusy) && 'is-disabled')}>
              {stillBusy ? <Spinner size={14} /> : <Upload size={14} />}{stillBusy ? 'Testing image…' : 'Choose test image'}
              <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={camState === 'on' || stillBusy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void runStillImageTest(f); e.target.value = ''; }} />
            </label>
            {overrideFrameRef.current && !playback?.playing && <button type="button" className="btn btn-sm" onClick={() => { overrideFrameRef.current = null; setStillResult(null); }}><X size={13} />Clear preview frame</button>}
          </div>
          {camState === 'on' && <InfoNote tone="amber">Stop live tracking before running the still-image test.</InfoNote>}
          {stillResult && (
            <div className="vt-result-box">
              <div className="vt-result-row"><Badge tone={stillResult.face ? 'green' : 'neutral'} dot>Face {stillResult.face ? 'detected' : 'none'}</Badge><Badge tone={stillResult.hands ? 'green' : 'neutral'} dot>Hands {stillResult.hands}</Badge><Badge tone={stillResult.body ? 'green' : 'neutral'} dot>Body {stillResult.body ? 'detected' : 'none'}</Badge><Badge tone="blue">{stillResult.tookMs} ms</Badge></div>
              <div className="vt-mono-line">{stillResult.summary}</div>
              <div className="vt-muted">Delegate: {Object.entries(stillResult.delegates).map(([k, v]) => `${k}:${v}`).join(' · ') || 'n/a'}. The parsed frame was shown on the preview for 5 seconds.</div>
            </div>
          )}
          <InfoNote tone="neutral">The still-image test uses the same local models and switches them to image mode, then back to video mode. It needs Face, Hands or Body enabled above.</InfoNote>
        </VtSection>

        {renderHotkeySection()}
      </>
    );
  }

  function renderHotkeySection() {
    return (
      <VtSection title="Hotkeys & automation" hint="Keyboard shortcuts trigger real actions while this studio tab is visible. Inputs and text boxes ignore hotkeys." actions={<button type="button" className="btn btn-sm" onClick={() => setProject((p) => ({ ...p, hotkeys: [...p.hotkeys, { id: uid('hk'), key: '', action: { type: 'pose', value: 'social-wave' }, enabled: true }] }))}><Plus size={13} />Add hotkey</button>}>
        <div className="vt-binding-list">
          {project.hotkeys.map((hk) => (
            <div key={hk.id} className={cx('vt-binding-card', !hk.enabled && 'is-off')}>
              <div className="vt-binding-row">
                <input className="input vt-hotkey-input mono" value={hk.key} placeholder="e.g. 1 or ctrl+1" maxLength={20} onChange={(e) => setProject((p) => ({ ...p, hotkeys: p.hotkeys.map((x) => (x.id === hk.id ? { ...x, key: e.target.value } : x)) }))} />
                {actionEditor(hk.action, (action) => setProject((p) => ({ ...p, hotkeys: p.hotkeys.map((x) => (x.id === hk.id ? { ...x, action } : x)) })))}
              </div>
              <div className="vt-binding-foot">
                <label className="vt-inline-check"><input type="checkbox" checked={hk.enabled} onChange={(e) => setProject((p) => ({ ...p, hotkeys: p.hotkeys.map((x) => (x.id === hk.id ? { ...x, enabled: e.target.checked } : x)) }))} />Enabled</label>
                <button type="button" className="vt-mini-btn danger" onClick={() => setProject((p) => ({ ...p, hotkeys: p.hotkeys.filter((x) => x.id !== hk.id) }))} title="Delete hotkey"><Trash2 size={13} /></button>
              </div>
            </div>
          ))}
        </div>
        <div className="vt-muted">Key format: single keys (1, q, space) or combinations (ctrl+1, shift+w). Mouse buttons, MIDI controllers, audio-triggered actions and stream-event triggers are not implemented.</div>
      </VtSection>
    );
  }

  async function onAvatarUpload(files: FileList | null) {
    if (!files || !files.length) return;
    setAvatarUploading(true);
    try { await uploadAvatarFiles(files); } finally { setAvatarUploading(false); }
  }

  function applyPoseId(id: string) {
    const pose = poseLookup[id];
    if (!pose) return;
    if (vrmaStateRef.current) stopVrmaPlayback();
    setPoseOverride(null);
    setProject((p) => ({ ...p, activePoseId: pose.id, activeAnimationId: 'anim-idle', ...(pose.expression && EXPRESSION_BY_ID[pose.expression] ? { expressionMix: [{ id: pose.expression, weight: 1 }] } : {}) }));
    setAnimationNonce((n) => n + 1);
  }
  function saveCustomPose() {
    const name = customPoseName.trim() || `Custom pose ${project.customPoses.length + 1}`;
    const category = customPoseCategory.trim().slice(0, 24) || 'Custom';
    const pose: PoseDef = { id: uid('pose'), name: name.slice(0, 48), category, description: `Custom pose saved from the Pose Studio editor (${category}).`, arms2d: JSON.parse(JSON.stringify(poseTargetRef.current)) };
    setProject((p) => ({ ...p, customPoses: [...p.customPoses, pose], activePoseId: pose.id }));
    setPoseOverride(null); setCustomPoseName('');
    toast.success(`Custom pose saved: ${pose.name} · ${category}`);
  }
  function bindPoseHotkey() {
    const key = poseHotkey.trim();
    if (!key) { toast.error('Type a key first, for example 6 or shift+1.'); return; }
    setProject((p) => ({ ...p, hotkeys: [...p.hotkeys, { id: uid('hk'), key, action: { type: 'pose', value: p.activePoseId }, enabled: true }] }));
    setPoseHotkey('');
    toast.success(`Hotkey ${key} bound to ${poseLookup[project.activePoseId]?.name || 'the current pose'}.`);
  }
  function exportPoses() {
    const data = { format: 'modus-vtuber-poses', version: 1, exportedAt: new Date().toISOString(), poses: projectRef.current.customPoses, favorites: projectRef.current.favoritePoses };
    downloadText('modus-custom-poses.json', JSON.stringify(data, null, 2), 'application/json');
  }
  async function importPosesFile(file: File) {
    setPoseImportMsg('');
    try {
      const parsed = JSON.parse(await file.text());
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.poses) ? parsed.poses : null;
      if (!arr) throw new Error('The file must contain a poses array (exported from Pose Studio).');
      const added: PoseDef[] = [];
      arr.forEach((p: any, idx: number) => {
        const a = p?.arms2d?.arms;
        if (!Array.isArray(a) || a.length !== 4 || a.some((v: any) => typeof v !== 'number' || !Number.isFinite(v))) return;
        added.push({
          id: uid('pose'), name: String(p.name || `Imported pose ${idx + 1}`).slice(0, 48), category: 'Custom',
          description: String(p.description || 'Imported pose').slice(0, 160),
          arms2d: {
            arms: a.map((v: number) => clampNum(v, -220, 240)) as [number, number, number, number],
            lean: clampNum(Number(p.arms2d.lean) || 0, -40, 40), bodyY: clampNum(Number(p.arms2d.bodyY) || 0, -30, 50),
            headTilt: clampNum(Number(p.arms2d.headTilt) || 0, -40, 40),
            legs: [0, 1, 2, 3].includes(Number(p.arms2d.legs)) ? Number(p.arms2d.legs) : undefined,
            prop: ['controller', 'phone', 'mic', 'heart', 'star', 'none'].includes(p.arms2d.prop) ? p.arms2d.prop : 'none',
          },
        });
      });
      if (!added.length) throw new Error('No valid pose was found. Each pose needs arms2d.arms with four numbers.');
      setProject((prev) => ({ ...prev, customPoses: [...prev.customPoses, ...added] }));
      setPoseImportMsg(`Imported ${added.length} pose(s) into Custom.`);
      toast.success(`Imported ${added.length} pose(s).`);
    } catch (e: any) {
      setPoseImportMsg(e?.message || 'Import failed.');
      toast.error(e?.message || 'Pose import failed.');
    }
  }

  // ---------- Keyframe animation editor ----------
  function newAnimKey() {
    const last = animKeyKeys[animKeyKeys.length - 1];
    const t = clampNum(Math.round((animDuration / Math.max(2, animKeyKeys.length + 1)) * animKeyKeys.length * 100) / 100, 0, animDuration);
    const basePose = last?.pose || { arms: [12, 8, 12, 8], lean: 0, bodyY: 0, headTilt: 0, legs: 0, prop: 'none' };
    setAnimKeyKeys((prev) => [...prev, { t, pose: { ...basePose, arms: [...(basePose.arms || [12, 8, 12, 8])] as [number, number, number, number] }, expression: { ...(last?.expression || {}) } }]);
    setSelectedAnimKey(animKeyKeys.length);
  }
  function patchAnimKey(index: number, updater: (key: AnimationKeyframe) => AnimationKeyframe) {
    setAnimKeyKeys((prev) => prev.map((k, i) => (i === index ? updater(k) : k)));
  }
  function saveKeyframeAnimation() {
    const name = newAnimName.trim() || `Custom animation ${project.customAnimations.length + 1}`;
    if (animKeyKeys.length < 2) { toast.error('Add at least two keyframes before saving.'); return; }
    const keys: AnimationKeyframe[] = animKeyKeys.map((k) => ({
      t: clampNum(Number(k.t) || 0, 0, animDuration),
      pose: {
        arms: (k.pose?.arms || [12, 8, 12, 8]).map((v) => clampNum(Number(v) || 0, -130, 220)) as [number, number, number, number],
        lean: clampNum(Number(k.pose?.lean) || 0, -40, 40), bodyY: clampNum(Number(k.pose?.bodyY) || 0, -30, 50),
        headTilt: clampNum(Number(k.pose?.headTilt) || 0, -40, 40), legs: [0, 1, 2, 3].includes(Number(k.pose?.legs)) ? Number(k.pose?.legs) : 0,
        prop: k.pose?.prop || 'none',
      },
      expression: k.expression ? { ...k.expression } : undefined,
    })).sort((a, b) => a.t - b.t);
    keys[keys.length - 1].t = animDuration;
    const def: AnimationDef = { id: uid('anim'), name: name.slice(0, 48), category: 'Custom', description: 'Custom keyframe animation from the Animation Studio timeline.', loop: animLoop, duration: clampNum(animDuration, 0.2, 30), motion: 'idle', intensity: 1, keyframes: keys };
    setProject((p) => ({ ...p, customAnimations: [...p.customAnimations, def], activeAnimationId: def.id }));
    setAnimationNonce((n) => n + 1);
    setNewAnimName('');
    toast.success(`Saved keyframe animation "${def.name}" (${keys.length} keys, ${def.duration}s).`);
  }
  function exportCustomAnimations() {
    const animations = projectRef.current.customAnimations.filter((a) => a.keyframes?.length);
    if (!animations.length) { toast.info('No keyframe animations to export yet.'); return; }
    downloadText('modus-custom-animations.json', JSON.stringify({ format: 'modus-vtuber-animation', version: 1, exportedAt: new Date().toISOString(), animations }, null, 2), 'application/json');
    toast.success(`Exported ${animations.length} keyframe animation(s).`);
  }
  async function importAnimationsFile(file: File) {
    try {
      const parsed = JSON.parse(await file.text());
      const arr: any[] = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.animations) ? parsed.animations : parsed?.keyframes ? [parsed] : [];
      const added: AnimationDef[] = [];
      for (const raw of arr) {
        const keysIn: any[] = Array.isArray(raw?.keyframes) ? raw.keyframes : [];
        if (keysIn.length < 2) continue;
        const dur = clampNum(Number(raw.duration) || Math.max(...keysIn.map((k: any) => Number(k?.t) || 0)), 0.2, 30);
        const keys: AnimationKeyframe[] = keysIn.slice(0, 120).map((k: any) => ({
          t: clampNum(Number(k?.t) || 0, 0, dur),
          pose: k?.pose && typeof k.pose === 'object' ? {
            arms: Array.isArray(k.pose.arms) && k.pose.arms.length === 4 ? k.pose.arms.map((v: any) => clampNum(Number(v) || 0, -130, 220)) as [number, number, number, number] : undefined,
            lean: Number.isFinite(Number(k.pose.lean)) ? clampNum(Number(k.pose.lean), -40, 40) : undefined,
            bodyY: Number.isFinite(Number(k.pose.bodyY)) ? clampNum(Number(k.pose.bodyY), -30, 50) : undefined,
            headTilt: Number.isFinite(Number(k.pose.headTilt)) ? clampNum(Number(k.pose.headTilt), -40, 40) : undefined,
            legs: [0, 1, 2, 3].includes(Number(k.pose.legs)) ? Number(k.pose.legs) : undefined,
            prop: ['controller', 'phone', 'mic', 'heart', 'star', 'none'].includes(k.pose.prop) ? k.pose.prop : undefined,
          } : undefined,
          expression: k?.expression && typeof k.expression === 'object' ? Object.fromEntries(Object.entries(k.expression).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)).map(([n, v]) => [n, clampNum(v as number, -2, 2)])) : undefined,
        })).sort((a, b) => a.t - b.t);
        added.push({ id: uid('anim'), name: String(raw?.name || file.name.replace(/\.[^.]+$/, '') || 'Imported animation').slice(0, 48), category: 'Custom', description: 'Imported keyframe animation.', loop: raw?.loop !== false, duration: dur, motion: 'idle', intensity: 1, keyframes: keys });
      }
      if (!added.length) throw new Error('No animation with at least two keyframes was found.');
      setProject((p) => ({ ...p, customAnimations: [...p.customAnimations, ...added], activeAnimationId: added[0].id }));
      setAnimationNonce((n) => n + 1);
      toast.success(`Imported ${added.length} keyframe animation(s).`);
    } catch (e: any) { toast.error(e?.message || 'Animation import failed.'); }
  }

  function saveCustomExpression() {
    const name = newExprName.trim();
    if (!name) { toast.error('Give the custom expression a name.'); return; }
    const vrm: Record<string, number> = {};
    for (const [k, v] of Object.entries(vrmManualWeights)) if (typeof v === 'number' && v > 0.004) vrm[k] = clamp01(v);
    const def: ExpressionDef = {
      id: uid('expr'), name: name.slice(0, 40), description: 'Custom expression saved from the Expression Studio blend.',
      params: { ...baseExpressionRef.current }, vrm: Object.keys(vrm).length ? vrm : undefined,
    };
    setProject((p) => ({ ...p, customExpressions: [...p.customExpressions, def], expressionMix: [{ id: def.id, weight: 1 }] }));
    setNewExprName(''); setVrmManualWeights({});
    toast.success(`Custom expression saved: ${def.name}`);
  }
  function deleteCustomExpression(id: string) {
    setProject((p) => {
      const expressionMix = p.expressionMix.filter((l) => l.id !== id);
      const expressionHotkeys = { ...p.expressionHotkeys }; delete expressionHotkeys[id];
      return { ...p, customExpressions: p.customExpressions.filter((e) => e.id !== id), expressionMix: expressionMix.length ? expressionMix : [{ id: 'neutral', weight: 1 }], expressionHotkeys };
    });
    toast.info('Custom expression deleted.');
  }
  function addExpressionHotkey() {
    const key = exprHotkeyKey.trim();
    if (!key) { toast.error('Type a key first, for example e.'); return; }
    setProject((p) => ({ ...p, expressionHotkeys: { ...p.expressionHotkeys, [exprHotkeyId]: key } }));
    setExprHotkeyKey('');
    toast.success(`Hotkey ${key} bound to ${exprLookup[exprHotkeyId]?.name || exprHotkeyId}.`);
  }

  function toggleEquipAccessory(accessoryId: string) {
    setProject((p) => {
      const exists = p.accessories.some((a) => a.accessoryId === accessoryId);
      if (exists) return { ...p, accessories: p.accessories.filter((a) => a.accessoryId !== accessoryId) };
      const eq: EquippedAccessory = { id: uid('eq'), accessoryId, offsetX: 0, offsetY: 0, offsetZ: 0, scale: 1, rotation: 0, visible: true };
      return { ...p, accessories: [...p.accessories, eq] };
    });
  }
  function updateEquipped(id: string, patch: Partial<EquippedAccessory>) {
    setProject((p) => ({ ...p, accessories: p.accessories.map((a) => (a.id === id ? { ...a, ...patch } : a)) }));
  }
  function removeEquipped(id: string) {
    setProject((p) => ({ ...p, accessories: p.accessories.filter((a) => a.id !== id) }));
  }
  function applyLookPreset(look: Look) { setLook({ ...look }); toast.info('Look applied to the 2D vector rig.'); }

  function panelAvatars() {
    const q = avatarQuery.trim().toLowerCase();
    const shown = avatars.filter((a) => !q || `${a.name} ${a.format} ${a.kind}`.toLowerCase().includes(q));
    const lib = assets.filter((a) => {
      const ext = (a.ext || '').toLowerCase();
      return libMode === 'models' ? ['vrm', 'glb', 'gltf', 'fbx', 'obj', 'vrma'].includes(ext) : ['png', 'jpg', 'jpeg', 'webp'].includes(ext);
    });
    return (
      <>
        <VtSection title="Avatar Manager" hint="Choose a built-in avatar, upload your own file, or reuse a model from the MODUS Asset Library. Original files are never overwritten.">
          <div className="vt-upload-row">
            <label className={cx('btn btn-primary', avatarUploading && 'is-disabled')}>
              {avatarUploading ? <Spinner size={14} /> : <UploadCloud size={14} />}{avatarUploading ? 'Uploading…' : 'Upload VRM / glTF / FBX / OBJ / image avatar'}
              <input type="file" accept=".vrm,.glb,.gltf,.fbx,.obj,.png,.jpg,.jpeg,.webp,model/gltf-binary,model/gltf+json,image/png,image/jpeg,image/webp" hidden multiple disabled={avatarUploading} onChange={(e) => { void onAvatarUpload(e.target.files); e.target.value = ''; }} />
            </label>
            <button type="button" className="btn" onClick={createAvatarFromLook}><Plus size={14} />New 2D avatar from current look</button>
            <button type="button" className="btn" onClick={() => setWorkspace('importer')}><FileUp size={14} />Model Importer &amp; Auto-Rig</button>
          </div>
          <div className="vt-muted">New images use the current sprite settings and automatic 2D setup. For format checks, sprite sheet options, VRMA, MODUS avatar files and 3D auto-rig, open Importer &amp; Auto-Rig.</div>
          <div className="vt-search-row"><div className="vt-search"><Sparkles size={14} /><input className="input" placeholder="Search avatars…" value={avatarQuery} onChange={(e) => setAvatarQuery(e.target.value)} /></div></div>
          <div className="vt-avatar-grid">
            {shown.map((a) => {
              const active = a.id === activeAvatar.id;
              const kindLabel = a.kind === '2d' ? '2D vector rig' : a.kind === 'vrm' ? 'VRM 3D' : a.kind === 'gltf' ? `${(a.sourceFormat || 'gltf').toUpperCase()} 3D${a.autoRig3d ? ' · auto-rig' : ''}` : a.sprite ? 'Animated sprite' : a.rig2d ? '2D auto-rig image' : 'PNG image';
              const custom = project.customAvatars.some((c) => c.id === a.id);
              return (
                <div key={a.id} className={cx('vt-avatar-card', active && 'is-active')}>
                  <div className="vt-avatar-top">
                    <div className={cx('vt-avatar-ico', a.kind)}>{a.kind === '2d' ? <PersonStanding size={20} /> : a.kind === 'image' ? <ImageIcon size={20} /> : <Box size={20} />}</div>
                    <div className="vt-avatar-name"><strong>{a.name}</strong><span>{kindLabel} · {a.format}</span></div>
                    {active && <Badge tone="green" dot>Active</Badge>}
                  </div>
                  {a.kind === '2d' && a.look && (
                    <div className="vt-swatches">
                      {[a.look.hairColor, a.look.eyeColor, a.look.outfitColor, a.look.accent, a.look.skin].map((c, i) => <i key={i} style={{ background: c }} />)}
                    </div>
                  )}
                  {a.note && <p className="vt-avatar-note">{a.note}</p>}
                  <div className="vt-avatar-actions">
                    <button type="button" className={cx('btn btn-sm', active ? 'btn-primary' : '')} onClick={() => selectAvatar(a.id)} disabled={active}>{active ? <><Check size={13} />Selected</> : <><Play size={13} />Use avatar</>}</button>
                    {custom && a.kind === '2d' && active && <button type="button" className="btn btn-sm" onClick={() => saveLookToCustomAvatar(a.id)}><Save size={13} />Save look</button>}
                    {custom && a.kind === 'image' && <button type="button" className="btn btn-sm" disabled={importBusy} onClick={() => { selectAvatar(a.id); void runAutoRig2DForAvatar(a.id); }} title="Run 2D silhouette auto-rig"><ScanFace size={13} />{a.rig2d ? 'Re-rig 2D' : 'Auto-rig 2D'}</button>}
                    {custom && <button type="button" className="btn btn-sm btn-ghost" onClick={() => removeCustomAvatar(a.id)} title="Remove custom avatar"><Trash2 size={13} /></button>}
                  </div>
                </div>
              );
            })}
            {!shown.length && <div className="vt-empty-mini">No avatar matches your search.</div>}
          </div>
        </VtSection>

        <VtSection title="MODUS Asset Library" hint="Add a model or image you already uploaded to the Media library." actions={<button type="button" className="btn btn-sm" onClick={() => { void loadAssets(); }} disabled={assetsLoading}>{assetsLoading ? <Spinner size={13} /> : <RefreshCw size={13} />}Refresh</button>}>
          <div className="vt-tab-row">
            <button type="button" className={cx('chip', libMode === 'models' && 'active')} onClick={() => setLibMode('models')}>3D models</button>
            <button type="button" className={cx('chip', libMode === 'images' && 'active')} onClick={() => setLibMode('images')}>Images</button>
          </div>
          {lib.length === 0 ? <div className="vt-empty-mini">{assetsLoading ? 'Loading library…' : `No ${libMode === 'models' ? 'VRM, glTF or GLB models' : 'PNG, JPG or WebP images'} in the Asset Library yet. Upload a file above or in Media.`}</div> : (
            <div className="vt-lib-list">
              {lib.slice(0, 40).map((asset) => (
                <div key={asset.id} className="vt-lib-row">
                  {libMode === 'images' ? <img src={asset.thumbUrl} alt="" className="vt-lib-thumb" /> : <div className="vt-lib-thumb"><Box size={16} /></div>}
                  <div className="vt-lib-meta"><strong>{asset.name}</strong><span>{(asset.ext || '').toUpperCase()} · {formatBytes(asset.size)}</span></div>
                  <button type="button" className="btn btn-sm" onClick={() => addLibraryAssetAsAvatar(asset)}><Plus size={13} />Use as avatar</button>
                </div>
              ))}
            </div>
          )}
        </VtSection>
      </>
    );
  }

  function panelModel() {
    const is3d = activeAvatar.kind === 'vrm' || activeAvatar.kind === 'gltf';
    if (!is3d) {
      return (
        <VtSection title="Model Editor" hint="Model validation inspects VRM and glTF/GLB files before live use.">
          <div className="vt-empty-card">
            <Box size={28} />
            <strong>{activeAvatar.name}</strong>
            <p>This is a {activeAvatar.kind === 'image' ? 'PNG image avatar' : 'built-in 2D vector rig'} ({activeAvatar.format}). It has no imported 3D skeleton, meshes or materials to inspect. Its face, hair springs, clothing and accessories are drawn live from the rig editor controls.</p>
            <button type="button" className="btn" onClick={() => setWorkspace('avatars')}><PersonStanding size={14} />Open Avatar Manager</button>
          </div>
          <InfoNote tone="neutral">For 2D rigs use Expression Studio, Pose Studio, Accessory Studio and Clothing &amp; Customization. The Model Editor shows real file data for VRM and glTF/GLB avatars.</InfoNote>
        </VtSection>
      );
    }
    if (modelError) {
      return (
        <VtSection title="Model Editor">
          <InfoNote tone="red"><strong>The 3D model could not be loaded.</strong><br />{modelError}</InfoNote>
          <InfoNote tone="neutral">Check that the file is a valid VRM, GLB or glTF 2.0 file and that it is smaller than the upload limit. Pick another avatar in Avatar Manager or upload a different file.</InfoNote>
        </VtSection>
      );
    }
    if (!modelInfo) {
      return (
        <VtSection title="Model Editor">
          <div className="vt-empty-card"><Spinner size={22} /><strong>Loading and validating {activeAvatar.name}…</strong><p>The model is parsed locally with Three.js and @pixiv/three-vrm. Humanoid bones, expressions, meshes and spring bones are checked when it loads.</p></div>
        </VtSection>
      );
    }
    const info = modelInfo;
    const isVrm = info.metaVersion !== 'gltf';
    return (
      <>
        <VtSection title="Model validation" hint={`Loaded from ${activeAvatar.fileName || activeAvatar.name}. Nothing is uploaded during inspection.`}>
          <div className="vt-stats-grid">
            <div><span>Format</span><strong>{info.format}</strong></div>
            <div><span>Title</span><strong>{info.title}</strong></div>
            <div><span>Author(s)</span><strong>{info.authors}</strong></div>
            <div><span>License</span><strong className="vt-wrap-any">{info.license}</strong></div>
            <div><span>Height</span><strong>{info.height} m</strong></div>
            <div><span>Meshes · materials</span><strong>{info.meshes} · {info.materials}</strong></div>
            <div><span>Humanoid bones</span><strong>{info.humanoidBones.length}</strong></div>
            <div><span>VRM spring joints</span><strong>{info.springBones}</strong></div>
          </div>
          {info.warnings.map((w, i) => <InfoNote key={i} tone="amber">{w}</InfoNote>)}
          {info.metaVersion === 'gltf' && (
            <>
              <InfoNote tone={info.autoRigged ? 'green' : 'amber'}>
                {info.autoRigged
                  ? 'MODUS Auto-rig 3D built an approximate humanoid skeleton and distance-based skin weights. Poses, animation offsets and neck/head, arm, leg and spine tracking now deform the mesh. Facial blendshapes and finger tracking are not generated for this mesh.'
                  : info.hasSkeleton
                    ? 'This file already has a skeleton. MODUS displays it and can show the skeleton overlay, but humanoid retargeting to unknown bone names is not included. Use a VRM file for full humanoid control.'
                    : 'This model has no humanoid rig. Press Auto-rig 3D to build an approximate skeleton and skin weights. For accurate facial, finger and body tracking, use a VRM model.'}
              </InfoNote>
              {info.missingRig && info.missingRig.length > 0 && <div className="vt-muted vt-mono-line">Missing after setup: {info.missingRig.join(' · ')}</div>}
              {project.customAvatars.some((a) => a.id === activeAvatar.id) && (
                <div className="vt-btn-row">
                  <button type="button" className={cx('btn', activeAvatar.autoRig3d && 'btn-primary')} onClick={() => setAutoRig3dForAvatar(activeAvatar.id, !activeAvatar.autoRig3d)}><Wrench size={14} />{activeAvatar.autoRig3d ? 'Auto-rig 3D ON · reload without rig' : 'Auto-rig 3D · generate skeleton and weights'}</button>
                </div>
              )}
            </>
          )}
          {info.metaVersion === '0' && <InfoNote tone="neutral">VRM 0.x file detected. The loader rotates and converts it to the VRM 1.0 coordinate convention; VRM 0.x itself was not tested in this build.</InfoNote>}
          <InfoNote tone="neutral">Automatic optimization applied on load: unused vertex removal, skeleton merge and morph target merge (VRM models). Texture replacement, material editing and texture export are not available in this build.</InfoNote>
        </VtSection>

        <VtSection title="Humanoid skeleton" hint="Required bones are checked against the VRM humanoid mapping. Missing bones are listed above and stay at rest.">
          <div className="vt-bone-chips">
            {info.humanoidBones.map((b) => <span key={b} className="vt-bone-chip">{b}</span>)}
          </div>
          {!info.humanoidBones.length && <div className="vt-empty-mini">This model has no VRM humanoid mapping.</div>}
        </VtSection>

        <VtSection title="Meshes & visibility" hint="Hide or show meshes to inspect the model parts. Visibility resets when the model reloads.">
          {info.meshNames.length ? (
            <div className="vt-check-list">
              {info.meshNames.map((name, i) => (
                <label key={`${name}-${i}`} className="vt-check-row">
                  <input type="checkbox" checked={meshVisible[i] !== false} onChange={(e) => { const v = e.target.checked; setMeshVisible((m) => ({ ...m, [i]: v })); try { stageRef.current?.setMeshVisible(i, v); } catch { /* ignore */ } }} />
                  <span>{name}</span><small className="mono">#{i + 1}</small>
                </label>
              ))}
            </div>
          ) : <div className="vt-empty-mini">No mesh names were found.</div>}
        </VtSection>

        <VtSection title="Materials" hint="Material names read from the file. Editing materials or replacing textures is not implemented.">
          {info.materialNames.length ? <div className="vt-bone-chips">{info.materialNames.map((n, i) => <span key={`${n}-${i}`} className="vt-bone-chip neutral">{n}</span>)}</div> : <div className="vt-empty-mini">No materials reported.</div>}
        </VtSection>

        <VtSection title={isVrm ? 'Expressions & blend shapes' : 'Expressions'} hint="Standard VRM expressions are driven by Expression Studio. Custom expressions can get manual weights there too.">
          {info.expressions.length ? <div className="vt-bone-chips">{info.expressions.map((n) => <span key={n} className="vt-bone-chip accent">{n}</span>)}</div> : <div className="vt-empty-mini">No expression blendshapes are defined on this model.</div>}
          {info.customExpressions.length > 0 && (
            <>
              <div className="vt-field-label" style={{ marginTop: 10 }}>Custom expressions on this model</div>
              <div className="vt-bone-chips">{info.customExpressions.map((n) => <span key={n} className="vt-bone-chip">{n}</span>)}</div>
            </>
          )}
        </VtSection>
      </>
    );
  }

  function panelExpressions() {
    const layers = project.expressionMix;
    const vrmKeys = [...VRM_EXPRESSION_PRESETS.map((v) => ({ key: v.key, label: v.label, group: v.group })), ...((modelInfo?.customExpressions || []).filter((k) => !VRM_EXPRESSION_PRESETS.some((v) => v.key === k)).map((k) => ({ key: k, label: k, group: 'Model custom' })))];
    return (
      <>
        <VtSection title="Expression presets" hint="Click a preset to replace the layers with that expression. All fifteen built-in presets and your custom presets are listed.">
          <div className="vt-expr-grid">
            {allExpressions.map((e) => {
              const isCustom = project.customExpressions.some((c) => c.id === e.id);
              const active = layers.length === 1 && layers[0].id === e.id;
              return (
                <div key={e.id} className={cx('vt-expr-card', active && 'is-active')}>
                  <button type="button" className="vt-expr-main" onClick={() => setProject((p) => ({ ...p, expressionMix: [{ id: e.id, weight: 1 }] }))} title={e.description}>
                    <strong>{e.name}</strong><span>{e.description}</span>
                    <em>{e.params.mouthSmile > 0.4 ? 'smile' : e.params.mouthSmile < -0.4 ? 'frown' : 'neutral mouth'} · eyes {Math.round(e.params.eyeOpen * 100)}%{isCustom ? ' · custom' : ''}</em>
                  </button>
                  {isCustom && <button type="button" className="vt-mini-btn danger" onClick={() => deleteCustomExpression(e.id)} title="Delete custom expression"><Trash2 size={12} /></button>}
                </div>
              );
            })}
          </div>
          <div className="vt-btn-row">
            <button type="button" className="btn btn-sm" onClick={() => setProject((p) => ({ ...p, expressionMix: [{ id: 'neutral', weight: 1 }] }))}><RotateCcw size={13} />Reset to neutral</button>
            <Toggle checked={project.expressionAuto} onChange={(v) => update({ expressionAuto: v })} label="Auto expression from tracking" hint="Overrides layers when a strong face cue is detected." />
          </div>
        </VtSection>

        <VtSection title="Expression layers" hint="Blend several expressions together. Weights are normalized, so 1 + 1 is a 50 / 50 mix.">
          {layers.length === 0 && <div className="vt-empty-mini">No layers. Add one below.</div>}
          <div className="vt-layer-list">
            {layers.map((layer, i) => {
              const def = exprLookup[layer.id];
              return (
                <div key={`${layer.id}-${i}`} className="vt-layer-row">
                  <span className="vt-layer-name">{def?.name || layer.id}</span>
                  <input type="range" min={0} max={1} step={0.05} value={layer.weight} onChange={(e) => setProject((p) => ({ ...p, expressionMix: p.expressionMix.map((l, idx) => (idx === i ? { ...l, weight: Number(e.target.value) } : l)) }))} />
                  <span className="vt-range-val mono">{Math.round(layer.weight * 100)}%</span>
                  <button type="button" className="vt-mini-btn danger" onClick={() => setProject((p) => ({ ...p, expressionMix: p.expressionMix.filter((_, idx) => idx !== i) }))} title="Remove layer"><X size={13} /></button>
                </div>
              );
            })}
          </div>
          <div className="vt-inline-form">
            <select className="vt-select" value={addLayerId} onChange={(e) => setAddLayerId(e.target.value)}>
              {allExpressions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
            <button type="button" className="btn btn-sm" onClick={() => setProject((p) => ({ ...p, expressionMix: [...p.expressionMix, { id: addLayerId, weight: 0.5 }] }))}><Plus size={13} />Add layer</button>
          </div>
        </VtSection>

        <VtSection title="Manual face controls" hint="Sliders override single parameters after the layer blend. The final values drive the 2D face and the mapped VRM expressions." actions={project.manualFace && Object.keys(project.manualFace).length ? <button type="button" className="btn btn-sm" onClick={() => update({ manualFace: null })}><RotateCcw size={13} />Reset manual</button> : undefined}>
          <div className="vt-grid-2">
            {PARAM_META.map((m) => (
              <VtRange key={m.key} label={m.label} value={baseExpression[m.key]} min={m.min} max={m.max} step={m.step} onChange={(v) => setProject((p) => ({ ...p, manualFace: { ...(p.manualFace || {}), [m.key]: v } }))} hint={project.manualFace && project.manualFace[m.key] !== undefined ? 'Manual override' : undefined} />
            ))}
          </div>
          <div className="vt-kv-list compact">
            <div><span>Layer-only eye open</span><strong className="mono">{mixExpressionLayers(layers, exprLookup).eyeOpen.toFixed(2)}</strong></div>
            <div><span>Final base eye open</span><strong className="mono">{baseExpression.eyeOpen.toFixed(2)}</strong></div>
          </div>
        </VtSection>

        <VtSection title="Custom expression" hint="Save the current layer blend and manual sliders as a new reusable expression.">
          <div className="vt-inline-form">
            <input className="input vt-text" placeholder="New expression name, e.g. Battle smirk" value={newExprName} maxLength={40} onChange={(e) => setNewExprName(e.target.value)} />
            <button type="button" className="btn btn-primary" onClick={saveCustomExpression}><Save size={14} />Save custom expression</button>
          </div>
          <div className="vt-grid-2">
            {vrmKeys.map((vk) => (
              <VtRange key={vk.key} label={`VRM · ${vk.label}`} value={vrmManualWeights[vk.key] || 0} min={0} max={1} step={0.01} onChange={(v) => setVrmManualWeights((w) => ({ ...w, [vk.key]: v }))} hint={vk.group} />
            ))}
          </div>
          <div className="vt-btn-row">
            {Object.keys(vrmManualWeights).length > 0 && <button type="button" className="btn btn-sm" onClick={() => setVrmManualWeights({})}><RotateCcw size={13} />Reset VRM weights</button>}
          </div>
          <InfoNote tone="neutral">VRM blendshape weights are sent to the 3D model's expression manager (for example aa, ih, happy, surprised, or this model's custom expressions). They are saved into custom expressions and blended with layer weights. The 2D rig uses the slider parameters above. {activeAvatar.kind !== 'vrm' && 'Select a VRM avatar to see and test VRM blendshapes on the avatar.'}</InfoNote>
        </VtSection>

        <VtSection title="Expression hotkeys" hint="Press a key while this studio tab is visible to activate an expression instantly.">
          <div className="vt-inline-form">
            <select className="vt-select" value={exprHotkeyId} onChange={(e) => setExprHotkeyId(e.target.value)}>{allExpressions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
            <input className="input vt-hotkey-input mono" placeholder="Key, e.g. e" value={exprHotkeyKey} maxLength={16} onChange={(e) => setExprHotkeyKey(e.target.value)} />
            <button type="button" className="btn btn-sm" onClick={addExpressionHotkey}><Plus size={13} />Bind key</button>
          </div>
          {Object.entries(project.expressionHotkeys).filter(([, k]) => k).length > 0 && (
            <div className="vt-binding-list">
              {Object.entries(project.expressionHotkeys).filter(([, k]) => k).map(([id, key]) => (
                <div key={id} className="vt-binding-row simple">
                  <span className="vt-layer-name">{exprLookup[id]?.name || id}</span>
                  <input className="input vt-hotkey-input mono" value={key} onChange={(e) => setProject((p) => ({ ...p, expressionHotkeys: { ...p.expressionHotkeys, [id]: e.target.value } }))} />
                  <button type="button" className="vt-mini-btn danger" onClick={() => setProject((p) => { const h = { ...p.expressionHotkeys }; delete h[id]; return { ...p, expressionHotkeys: h }; })}><Trash2 size={13} /></button>
                </div>
              ))}
            </div>
          )}
        </VtSection>
      </>
    );
  }

  function panelPoses() {
    const categories = ['All', 'Favorites', ...Array.from(new Set([...POSE_CATEGORIES, ...project.customPoses.map((p) => p.category || 'Custom')]))];
    const q = poseQuery.trim().toLowerCase();
    const filtered = allPoseDefs.filter((p) => {
      if (poseCategory === 'Favorites') { if (!project.favoritePoses.includes(p.id)) return false; }
      else if (poseCategory !== 'All' && p.category !== poseCategory) return false;
      if (q && !`${p.name} ${p.description} ${p.category}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const tp = poseTarget;
    const setP = (patch: Partial<Pose2D>) => setPoseOverride({ ...tp, ...patch, arms: (patch.arms || tp.arms).map((v) => v) as [number, number, number, number] });
    const setArm = (i: number, v: number) => { const arms = [...tp.arms] as [number, number, number, number]; arms[i] = v; setPoseOverride({ ...tp, arms }); };
    const activeDef = poseLookup[project.activePoseId];
    return (
      <>
        <VtSection title="Pose system switch" hint="This switch controls whether the selected pose overrides the avatar. It is the master Pose Studio On / Off.">
          <div className="vt-btn-row">
            <button type="button" className={cx('btn', project.motion.poseEnabled ? 'btn-primary' : '')} onClick={() => { const on = !project.motion.poseEnabled; setMotion({ poseEnabled: on }); toast.info(on ? 'Pose system enabled. The selected pose now controls the avatar.' : 'Pose system disabled. Live tracking takes control.'); }}>
              {project.motion.poseEnabled ? <><Check size={14} />Pose system: ENABLED</> : <><Play size={14} />Enable pose system</>}
            </button>
            <button type="button" className={cx('btn', !project.motion.poseEnabled && 'btn-danger')} onClick={() => { setMotion({ poseEnabled: false }); toast.info('Pose system disabled. Live tracking takes control.'); }} disabled={!project.motion.poseEnabled}><X size={14} />Disable poses</button>
          </div>
          <InfoNote tone={project.motion.poseEnabled ? 'green' : 'amber'}>
            {project.motion.poseEnabled
              ? `Pose “${activeDef?.name || poseLookup[project.activePoseId]?.name || 'custom'}” is active. Pose priority ${project.motion.systems.pose.priority} is compared with arm tracking (${project.motion.systems.arms.priority}) and leg tracking (${project.motion.systems.legs.priority}) in the Motion Priority Mixer.`
              : 'Pose override is OFF. The avatar fades to its neutral arms, and live face, hand and body tracking control the rig. No pose lock remains. Animation and physics still follow their own switches.'}
          </InfoNote>
        </VtSection>

        <VtSection title="Pose Studio" hint="Forty ready poses in five categories plus your custom poses. Preview, favorite, edit, mirror, bind hotkeys and import or export.">
          <div className="vt-tab-row wrap">
            {categories.map((c) => <button key={c} type="button" className={cx('chip', poseCategory === c && 'active')} onClick={() => setPoseCategory(c)}>{c}</button>)}
          </div>
          <div className="vt-search-row">
            <div className="vt-search"><Sparkles size={14} /><input className="input" placeholder="Search poses…" value={poseQuery} onChange={(e) => setPoseQuery(e.target.value)} /></div>
            <button type="button" className="btn btn-sm" onClick={() => { if (filtered.length) { applyPoseId(filtered[Math.floor(Math.random() * filtered.length)].id); toast.info('Random pose applied.'); } }}><Zap size={13} />Random</button>
          </div>
          <div className="vt-pose-grid">
            {filtered.map((p) => (
              <PoseCard key={p.id} pose={p} look={project.look} active={project.activePoseId === p.id && !poseOverride} favorite={project.favoritePoses.includes(p.id)} onApply={() => applyPoseId(p.id)} onFavorite={() => setProject((prev) => ({ ...prev, favoritePoses: prev.favoritePoses.includes(p.id) ? prev.favoritePoses.filter((x) => x !== p.id) : [...prev.favoritePoses, p.id] }))} />
            ))}
            {!filtered.length && <div className="vt-empty-mini">No poses match this filter.</div>}
          </div>
        </VtSection>

        <VtSection title="Active pose editor" hint={poseOverride ? 'Editing a custom pose override. The library pose itself is unchanged.' : `Editing a copy of “${activeDef?.name || 'current pose'}”. Changes create a pose override and do not overwrite the library.`}>
          <div className="vt-grid-2">
            <VtRange label="Left upper arm" value={tp.arms[0]} min={-110} max={185} step={1} suffix="°" onChange={(v) => setArm(0, v)} hint="Outward from straight down." />
            <VtRange label="Left forearm" value={tp.arms[1]} min={-140} max={210} step={1} suffix="°" onChange={(v) => setArm(1, v)} />
            <VtRange label="Right upper arm" value={tp.arms[2]} min={-110} max={185} step={1} suffix="°" onChange={(v) => setArm(2, v)} />
            <VtRange label="Right forearm" value={tp.arms[3]} min={-140} max={210} step={1} suffix="°" onChange={(v) => setArm(3, v)} />
            <VtRange label="Body lean" value={tp.lean} min={-25} max={25} step={1} suffix="°" onChange={(v) => setP({ lean: v })} />
            <VtRange label="Body height offset" value={tp.bodyY} min={-20} max={36} step={1} onChange={(v) => setP({ bodyY: v })} hint="Positive lowers the body (sitting poses use 22–30)." />
            <VtRange label="Head tilt" value={tp.headTilt} min={-25} max={25} step={1} suffix="°" onChange={(v) => setP({ headTilt: v })} />
            <VtSelect label="Legs" value={String(tp.legs || 0) as any} onChange={(v) => setP({ legs: Number(v) })} options={[{ value: '0', label: 'Standing legs' }, { value: '1', label: 'Sitting' }, { value: '2', label: 'Cross-legged' }, { value: '3', label: 'One leg crossed' }]} hint="Leg poses apply to VRM models; the 2D rig shows sitting through body height." />
            <VtSelect label="Hand prop (2D rig)" value={tp.prop || 'none'} onChange={(v) => setP({ prop: v as Pose2D['prop'] })} options={[{ value: 'none', label: 'No prop' }, { value: 'controller', label: 'Controller' }, { value: 'phone', label: 'Phone' }, { value: 'mic', label: 'Microphone' }, { value: 'heart', label: 'Heart' }, { value: 'star', label: 'Star' }]} />
            <VtRange label="Pose transition" value={project.poseTransitionMs} min={0} max={1200} step={25} suffix=" ms" onChange={(v) => update({ poseTransitionMs: v })} hint="Blend time when switching poses." />
          </div>
          <div className="vt-btn-row">
            <button type="button" className="btn btn-sm" onClick={() => setPoseOverride(mirrorPose(tp))}><FlipHorizontal2 size={13} />Mirror left / right</button>
            {poseOverride && <button type="button" className="btn btn-sm" onClick={() => setPoseOverride(null)}><RotateCcw size={13} />Revert to library pose</button>}
            <button type="button" className="btn btn-sm" onClick={() => applyPoseId(project.activePoseId)}><Play size={13} />Re-apply “{activeDef?.name || 'pose'}”</button>
          </div>
        </VtSection>

        <VtSection title="Save, hotkeys & collections">
          <div className="vt-inline-form">
            <input className="input vt-text" placeholder="Custom pose name" value={customPoseName} maxLength={48} onChange={(e) => setCustomPoseName(e.target.value)} />
            <input className="input vt-text" placeholder="Category (e.g. Stream)" value={customPoseCategory} maxLength={24} list="vt-pose-categories" onChange={(e) => setCustomPoseCategory(e.target.value)} />
            <datalist id="vt-pose-categories">{Array.from(new Set([...POSE_CATEGORIES, ...project.customPoses.map((p) => p.category)])).map((c) => <option key={c} value={c} />)}</datalist>
            <button type="button" className="btn btn-primary" onClick={saveCustomPose}><Save size={14} />Save as custom pose</button>
          </div>
          <InfoNote tone="neutral">Unlimited custom poses are saved with the project. Use the category field to group poses (for example Stream, Game or TikTok). Each pose can get its own hotkey below or in Gesture bindings.</InfoNote>
          <div className="vt-inline-form">
            <input className="input vt-hotkey-input mono" placeholder="Hotkey, e.g. 6" value={poseHotkey} maxLength={16} onChange={(e) => setPoseHotkey(e.target.value)} />
            <button type="button" className="btn btn-sm" onClick={bindPoseHotkey}><Plus size={13} />Bind hotkey to current pose</button>
          </div>
          <div className="vt-btn-row">
            <button type="button" className="btn btn-sm" onClick={exportPoses}><Download size={13} />Export custom poses ({project.customPoses.length})</button>
            <label className="btn btn-sm"><Upload size={13} />Import poses JSON<input type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importPosesFile(f); e.target.value = ''; }} /></label>
          </div>
          {poseImportMsg && <div className="vt-muted">{poseImportMsg}</div>}
          {project.customPoses.length > 0 && (
            <div className="vt-chip-list">
              {project.customPoses.map((p) => (
                <span key={p.id} className="vt-tag-chip"><button type="button" className="vt-linklike" onClick={() => applyPoseId(p.id)}>{p.name}</button><button type="button" className="vt-mini-btn danger" onClick={() => setProject((prev) => ({ ...prev, customPoses: prev.customPoses.filter((x) => x.id !== p.id), favoritePoses: prev.favoritePoses.filter((x) => x !== p.id) }))}><X size={11} /></button></span>
              ))}
            </div>
          )}
          <InfoNote tone="neutral">Pose blending uses the transition slider. Pose duration, looping and keyframe poses are handled by animations and motion clips in Animation Studio. Numeric default hotkeys 1–5 and 0 are listed in Advanced Settings → Hotkeys &amp; automation. This editor adjusts arms, body lean, height, head tilt, legs and props. Separate finger, leg and facial bone editing for 3D models is not included; use facial sliders in Expression Studio.</InfoNote>
        </VtSection>
      </>
    );
  }

  function panelAccessories() {
    const cats = ['All', ...Array.from(new Set(ACCESSORY_DEFS.map((a) => a.category)))];
    const shown = ACCESSORY_DEFS.filter((a) => accCategory === 'All' || a.category === accCategory);
    return (
      <>
        <VtSection title="Accessory library" hint="19 built-in accessories with real 2D vector shapes and 3D primitive meshes. Equip as many as you like.">
          <div className="vt-tab-row wrap">
            {cats.map((c) => <button key={c} type="button" className={cx('chip', accCategory === c && 'active')} onClick={() => setAccCategory(c)}>{c}</button>)}
          </div>
          <div className="vt-acc-grid">
            {shown.map((a) => {
              const eq = project.accessories.some((x) => x.accessoryId === a.id);
              return (
                <div key={a.id} className={cx('vt-acc-card', eq && 'is-equipped')}>
                  <div className="vt-acc-swatch" style={{ background: a.color, boxShadow: `inset 0 0 0 3px ${a.accent || '#ff2333'}` }} />
                  <div className="vt-acc-info"><strong>{a.name}</strong><span>{a.category} · {ANCHOR_LABELS[a.anchor]}{a.physics ? ' · physics' : ''}</span><p>{a.description}</p></div>
                  <button type="button" className={cx('btn btn-sm', eq && 'btn-primary')} onClick={() => toggleEquipAccessory(a.id)}>{eq ? <><Check size={13} />Equipped</> : <><Plus size={13} />Equip</>}</button>
                </div>
              );
            })}
          </div>
          <InfoNote tone="neutral">Importing custom 3D objects or custom 2D image accessories is not implemented. Every accessory here is drawn by the built-in 2D rig renderer and the 3D VRM primitive builder; placement is real and updates live.</InfoNote>
        </VtSection>

        <VtSection title={`Equipped accessories (${project.accessories.length})`} hint="Adjust position, depth, scale, rotation and colour. Offsets are relative to the chosen anchor and follow the head or body." actions={project.accessories.length ? <button type="button" className="btn btn-sm" onClick={() => setProject((p) => ({ ...p, accessories: [] }))}><Trash2 size={13} />Remove all</button> : undefined}>
          {project.accessories.length === 0 && <div className="vt-empty-mini">No accessories equipped. Pick one from the library above or ask the assistant to “equip the black headphones”.</div>}
          <div className="vt-equipped-list">
            {project.accessories.map((eq) => {
              const def = ACCESSORY_BY_ID[eq.accessoryId];
              if (!def) return null;
              return (
                <div key={eq.id} className={cx('vt-equipped-card', !eq.visible && 'is-hidden')}>
                  <div className="vt-equipped-head">
                    <span className="vt-acc-swatch small" style={{ background: eq.color || def.color, boxShadow: `inset 0 0 0 2px ${def.accent || '#ff2333'}` }} />
                    <strong>{def.name}</strong><span className="vt-muted">{ANCHOR_LABELS[def.anchor]} anchor</span>
                    <button type="button" className="vt-mini-btn" onClick={() => updateEquipped(eq.id, { visible: !eq.visible })} title={eq.visible ? 'Hide accessory' : 'Show accessory'}>{eq.visible ? <Eye size={13} /> : <EyeOff size={13} />}</button>
                    <button type="button" className="vt-mini-btn danger" onClick={() => removeEquipped(eq.id)} title="Remove accessory"><Trash2 size={13} /></button>
                  </div>
                  <div className="vt-grid-2">
                    <VtRange label="Offset X" value={eq.offsetX} min={-120} max={120} step={1} onChange={(v) => updateEquipped(eq.id, { offsetX: v })} />
                    <VtRange label="Offset Y" value={eq.offsetY} min={-120} max={120} step={1} onChange={(v) => updateEquipped(eq.id, { offsetY: v })} />
                    <VtRange label="Depth (3D)" value={eq.offsetZ} min={-120} max={120} step={1} onChange={(v) => updateEquipped(eq.id, { offsetZ: v })} hint="Forward / back on VRM meshes." />
                    <VtRange label="Scale" value={eq.scale} min={0.4} max={2.2} step={0.02} suffix="×" onChange={(v) => updateEquipped(eq.id, { scale: v })} />
                    <VtRange label="Rotation" value={eq.rotation} min={-180} max={180} step={1} suffix="°" onChange={(v) => updateEquipped(eq.id, { rotation: v })} />
                    <VtColor label="Colour override" value={eq.color || def.color} onChange={(v) => updateEquipped(eq.id, { color: v })} />
                  </div>
                </div>
              );
            })}
          </div>
          <InfoNote tone="neutral">2D rig: offsets move the shape around the head or body anchor, and hair/tail physics affect soft accessories. 3D VRM: accessories are parented to normalized head, neck, chest, hips or hand anchors with primitive meshes. VRM mesh attachment to custom finger bones is not available.</InfoNote>
        </VtSection>
      </>
    );
  }

  function panelWardrobe() {
    const look = project.look;
    const custom2dActive = activeAvatar.kind === '2d' && project.customAvatars.some((a) => a.id === activeAvatar.id);
    const is3d = activeAvatar.kind === 'vrm' || activeAvatar.kind === 'gltf';
    return (
      <>
        <VtSection title="Clothing & customization" hint="Style the 2D vector avatar with outfits, hair, eyes, skin and colours. Changes go to the live look; built-in avatar files are never changed.">
          {is3d && <InfoNote tone="amber">The active avatar is a 3D {activeAvatar.kind === 'vrm' ? 'VRM' : 'glTF'} model. Look colours, outfits and hair styles below apply to 2D vector rigs only. The 3D model keeps its own authored materials.</InfoNote>}
          <div className="vt-grid-2">
            <VtSelect label="Outfit" value={look.outfit} onChange={(v) => setLook({ outfit: v })} options={(Object.keys(OUTFIT_LABELS) as Look['outfit'][]).map((o) => ({ value: o, label: OUTFIT_LABELS[o] }))} />
            <VtSelect label="Hair style" value={look.hairStyle} onChange={(v) => setLook({ hairStyle: v })} options={(Object.keys(HAIR_LABELS) as Look['hairStyle'][]).map((h) => ({ value: h, label: HAIR_LABELS[h] }))} />
            <VtSelect label="Eye style" value={look.eyeStyle} onChange={(v) => setLook({ eyeStyle: v })} options={[{ value: 'round', label: 'Round' }, { value: 'sharp', label: 'Sharp' }, { value: 'soft', label: 'Soft' }]} />
            <VtColor label="Hair colour" value={look.hairColor} onChange={(v) => setLook({ hairColor: v })} />
            <VtColor label="Hair shade" value={look.hairShade} onChange={(v) => setLook({ hairShade: v })} />
            <VtColor label="Eye colour" value={look.eyeColor} onChange={(v) => setLook({ eyeColor: v })} />
            <VtColor label="Skin tone" value={look.skin} onChange={(v) => setLook({ skin: v })} />
            <VtColor label="Outfit colour" value={look.outfitColor} onChange={(v) => setLook({ outfitColor: v })} />
            <VtColor label="Outfit shade" value={look.outfitShade} onChange={(v) => setLook({ outfitShade: v })} />
            <VtColor label="Accent colour" value={look.accent} onChange={(v) => setLook({ accent: v })} />
            <VtRange label="Eye glow" value={look.eyeGlow} min={0} max={1} step={0.01} onChange={(v) => setLook({ eyeGlow: v })} />
            <VtRange label="Blush" value={look.blush} min={0} max={1} step={0.01} onChange={(v) => setLook({ blush: v })} />
          </div>
          <div className="vt-btn-row">
            <button type="button" className="btn" onClick={createAvatarFromLook}><Plus size={14} />Save as new 2D avatar</button>
            {custom2dActive && <button type="button" className="btn btn-primary" onClick={() => saveLookToCustomAvatar(activeAvatar.id)}><Save size={14} />Update “{activeAvatar.name}” with this look</button>}
          </div>
          {!custom2dActive && activeAvatar.kind === '2d' && <div className="vt-muted">“{activeAvatar.name}” is a built-in preset. Its original look stays intact; use “Save as new 2D avatar” to keep this look as your own avatar.</div>}
        </VtSection>

        <VtSection title="Saved outfits" hint="Apply a complete outfit instantly or save the current one. Outfits store the 2D look (outfit, hair, eyes, skin, colours) plus every equipped and placed accessory.">
          <div className="vt-look-grid">
            {savedLooks.map((l) => (
              <div key={l.id} className="vt-look-card">
                <button type="button" className="vt-look-main" onClick={() => { applyLookPreset(l.look); if (l.accessories) setProject((p) => ({ ...p, accessories: JSON.parse(JSON.stringify(l.accessories)) })); }}>
                  <span className="vt-look-swatches">{[l.look.hairColor, l.look.eyeColor, l.look.outfitColor, l.look.accent, l.look.skin].map((c, i) => <i key={i} style={{ background: c }} />)}</span>
                  <strong>{l.name}</strong><span>{OUTFIT_LABELS[l.look.outfit]} · {HAIR_LABELS[l.look.hairStyle]} hair{l.accessories ? ` · ${l.accessories.length} accessor${l.accessories.length === 1 ? 'y' : 'ies'}` : ''}</span>
                </button>
                <button type="button" className="vt-mini-btn danger" onClick={() => setSavedLooks((prev) => prev.filter((x) => x.id !== l.id))} title="Delete saved look"><Trash2 size={12} /></button>
              </div>
            ))}
          </div>
          <div className="vt-inline-form">
            <input className="input vt-text" placeholder="New look name" value={lookName} maxLength={40} onChange={(e) => setLookName(e.target.value)} />
            <button type="button" className="btn btn-primary" onClick={() => { const nm = lookName.trim(); if (!nm) { toast.error('Name the outfit first.'); return; } const p = projectRef.current; setSavedLooks((prev) => [{ id: uid('look'), name: nm, look: { ...p.look }, accessories: JSON.parse(JSON.stringify(p.accessories)) }, ...prev]); setLookName(''); toast.success(`Complete outfit saved: ${nm} (2D look + ${p.accessories.length} accessor${p.accessories.length === 1 ? 'y' : 'ies'})`); }}><Save size={14} />Save current outfit</button>
          </div>
        </VtSection>

        <VtSection title="Limits in this build">
          <InfoNote tone="neutral">Outfit presets redraw the 2D vector rig with layered clothing art. Importing clothing meshes, replacing VRM textures or materials, emission controls, shaders and transparency editing are not available. No non-working controls are shown for those features.</InfoNote>
        </VtSection>
      </>
    );
  }

  async function uploadVrmaFile(file: File | null) {
    if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext !== 'vrma') { toast.error('Choose a .vrma file (VRM Animation 1.0). Other animation formats are not imported.'); return; }
    try {
      setVrmaBusy(true);
      const { asset } = await uploadAsset(file, { kind: 'model', projectId: activeProjectIdRef.current || null, tags: ['vtuber', 'vrma', 'animation'], source: 'vtuber-studio', meta: { role: 'vtuber-vrma' } });
      const clip: VrmaClip = { id: uid('vrma'), name: file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'VRMA animation', assetId: asset.id };
      setProject((p) => ({ ...p, vrmaClips: [...p.vrmaClips, clip] }));
      setAssets((a) => [asset, ...a]);
      toast.success(`VRMA uploaded: ${clip.name}`);
    } catch (e: any) { toast.error(e?.message || 'VRMA upload failed.'); }
    finally { setVrmaBusy(false); }
  }
  function deleteVrmaClip(id: string) {
    if (vrmaState?.clipId === id) stopVrmaPlayback();
    setProject((p) => ({ ...p, vrmaClips: p.vrmaClips.filter((c) => c.id !== id) }));
  }

  function exportClip(clip: MotionClip) {
    downloadText(`${clip.name.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'motion-clip'}.json`, JSON.stringify({ format: 'modus-vtuber-motion', version: 1, ...clip }, null, 2), 'application/json');
  }
  async function importClipFile(file: File) {
    try {
      const parsed = JSON.parse(await file.text());
      const rawFrames = Array.isArray(parsed) ? parsed : parsed?.frames;
      if (!Array.isArray(rawFrames) || !rawFrames.length) throw new Error('The JSON file must contain a frames array from an exported MODUS motion clip.');
      if (rawFrames.length > 36000) throw new Error('The clip has too many frames (limit 36,000).');
      const num = (v: any, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
      const frames: MotionFrame[] = rawFrames.map((f: any) => {
        const face = f?.face && typeof f.face === 'object' ? {
          detected: f.face.detected !== false, yaw: num(f.face.yaw), pitch: num(f.face.pitch), roll: num(f.face.roll), x: num(f.face.x), y: num(f.face.y),
          eyeOpenL: clamp01(num(f.face.eyeOpenL, 1)), eyeOpenR: clamp01(num(f.face.eyeOpenR, 1)), smile: clampNum(num(f.face.smile), -1, 1),
          mouthOpen: clamp01(num(f.face.mouthOpen)), mouthWide: clamp01(num(f.face.mouthWide)), mouthRound: clamp01(num(f.face.mouthRound)),
          browUp: clamp01(num(f.face.browUp)), browDown: clamp01(num(f.face.browDown)), cheekPuff: clamp01(num(f.face.cheekPuff)),
          gazeX: clampNum(num(f.face.gazeX), -1, 1), gazeY: clampNum(num(f.face.gazeY), -1, 1), confidence: clamp01(num(f.face.confidence, 0.8)),
        } : null;
        const hands = { left: f?.hands?.left && typeof f.hands.left === 'object' ? f.hands.left : null, right: f?.hands?.right && typeof f.hands.right === 'object' ? f.hands.right : null };
        const body = f?.body && typeof f.body === 'object' && Array.isArray(f.body.points) && f.body.points.length >= 29 ? {
          ...f.body, detected: true, visibility: clamp01(num(f.body.visibility, 0.8)), centerX: num(f.body.centerX), centerY: num(f.body.centerY), scale: num(f.body.scale, 1),
          lean: num(f.body.lean), bodyYaw: num(f.body.bodyYaw), shoulderTilt: num(f.body.shoulderTilt),
          armL: { raise: num(f.body.armL?.raise), spread: num(f.body.armL?.spread), bend: num(f.body.armL?.bend) },
          armR: { raise: num(f.body.armR?.raise), spread: num(f.body.armR?.spread), bend: num(f.body.armR?.bend) },
          legL: { lift: num(f.body.legL?.lift), bend: clamp01(num(f.body.legL?.bend)) },
          legR: { lift: num(f.body.legR?.lift), bend: clamp01(num(f.body.legR?.bend)) },
        } : null;
        return { t: Math.max(0, num(f?.t)), face, hands, body, expression: typeof f?.expression === 'string' ? f.expression : undefined, pose: typeof f?.pose === 'string' ? f.pose : undefined } as MotionFrame;
      }).sort((a: MotionFrame, b: MotionFrame) => a.t - b.t);
      const duration = Math.max(0.1, num(parsed?.duration, frames[frames.length - 1]?.t || 0.1));
      const clip: MotionClip = {
        id: uid('clip'), name: String(parsed?.name || file.name.replace(/\.[^.]+$/, '') || 'Imported clip').slice(0, 60), duration,
        fps: clampNum(num(parsed?.fps, 15), 5, 60), createdAt: new Date().toISOString(), frames, source: 'imported',
        fpsPlayback: clampNum(num(parsed?.fpsPlayback, 1), 0.25, 4), loop: parsed?.loop !== false, mirror: Boolean(parsed?.mirror), trimStart: 0, trimEnd: duration,
      };
      setProject((p) => ({ ...p, motionClips: [clip, ...p.motionClips] }));
      setSelectedClipId(clip.id);
      toast.success(`Imported motion clip: ${clip.name} (${clip.frames.length} frames).`);
    } catch (e: any) { toast.error(e?.message || 'The motion clip JSON could not be imported.'); }
  }

  function panelAnimation() {
    const playingId = vrmaState ? '__vrma' : project.activeAnimationId;
    const animSys = project.motion.systems.animation;
    const animOn = project.motion.animationEnabled && animSys.enabled && animSys.blend > 0;
    const setAnimOn = (on: boolean) => {
      if (!on) { if (vrmaState) stopVrmaPlayback(); }
      setMotion({ animationEnabled: on, systems: { ...project.motion.systems, animation: { ...animSys, enabled: on } } });
      toast.info(on ? 'Animation system enabled.' : 'Animation system disabled. Animations stopped; live tracking and poses keep control.');
    };
    const selKey = animKeyKeys[Math.min(selectedAnimKey, Math.max(0, animKeyKeys.length - 1))];
    const selPose = selKey?.pose || { arms: [12, 8, 12, 8], lean: 0, bodyY: 0, headTilt: 0, legs: 0, prop: 'none' };
    const selExpr = selKey?.expression || {};
    const setSelPose = (patch: Partial<Pose2D>) => patchAnimKey(selectedAnimKey, (k) => ({ ...k, pose: { ...(k.pose || {}), ...patch } }));
    const setSelArm = (i: number, v: number) => { const arms = [...(selPose.arms || [12, 8, 12, 8])] as [number, number, number, number]; arms[i] = v; setSelPose({ arms }); };
    const setSelExpr = (patch: Partial<ExpressionParams>) => patchAnimKey(selectedAnimKey, (k) => ({ ...k, expression: { ...(k.expression || {}), ...patch } }));
    return (
      <>
        <VtSection title="Animation system switch" hint="Master On / Off switch for procedural animations, keyframe animations and VRMA playback.">
          <div className="vt-btn-row">
            <button type="button" className={cx('btn', animOn ? 'btn-primary' : '')} onClick={() => setAnimOn(true)}><Check size={14} />Animation system: {animOn ? 'ENABLED' : 'Enable animation system'}</button>
            <button type="button" className={cx('btn', !animOn && 'btn-danger')} onClick={() => setAnimOn(false)} disabled={!animOn}><X size={14} />Disable animations</button>
          </div>
          <InfoNote tone={animOn ? 'green' : 'amber'}>
            {animOn
              ? `Animation layer weight: ${Math.round(animationLayerWeight(project.motion, project.motion.poseEnabled) * 100)}%. Priority ${animSys.priority} against pose priority ${project.motion.systems.pose.priority}. Blend ${animSys.blend}%.`
              : 'Animation system is OFF. Procedural motion and VRMA are stopped. The avatar returns to its pose and live tracking without animation offsets.'}
          </InfoNote>
        </VtSection>

        <VtSection title="Procedural animation library" hint="Fifteen built-in layered animations drive arms, body, legs, head and expression on both the 2D rig and VRM humanoid bones.">
          <div className="vt-anim-grid">
            {allAnimations.map((a) => {
              const active = playingId === a.id;
              const isCustom = project.customAnimations.some((c) => c.id === a.id);
              return (
                <div key={a.id} className={cx('vt-anim-card', active && 'is-active')}>
                  <div className="vt-anim-head"><strong>{a.name}</strong><Badge tone={a.loop ? 'blue' : 'amber'}>{a.loop ? 'Loop' : 'Once'}</Badge></div>
                  <p>{a.description}</p>
                  <small>{a.category} · {a.duration.toFixed(2)}s · motion: {a.motion}</small>
                  <div className="vt-anim-actions">
                    <button type="button" className={cx('btn btn-sm', active && 'btn-primary')} onClick={() => applyAction({ type: 'animation', value: a.id }, 'Animation Studio')}>{active ? <><Check size={13} />Playing</> : <><Play size={13} />Play</>}</button>
                    {isCustom && <button type="button" className="vt-mini-btn danger" onClick={() => setProject((p) => ({ ...p, customAnimations: p.customAnimations.filter((x) => x.id !== a.id), ...(p.activeAnimationId === a.id ? { activeAnimationId: 'anim-idle' } : {}) }))} title="Delete custom animation"><Trash2 size={13} /></button>}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="vt-grid-2">
            <VtRange label="Animation speed" value={project.animationSpeed} min={0.25} max={2.5} step={0.05} suffix="×" onChange={(v) => update({ animationSpeed: v })} />
            <VtRange label="Animation intensity" value={project.animationIntensity} min={0} max={1.5} step={0.05} onChange={(v) => update({ animationIntensity: v })} />
          </div>
          <div className="vt-btn-row">
            <button type="button" className="btn btn-sm" onClick={() => { if (vrmaState) stopVrmaPlayback(); setProject((p) => ({ ...p, activeAnimationId: 'anim-idle' })); setAnimationNonce((n) => n + 1); }}><RotateCcw size={13} />Stop animation (idle)</button>
            <button type="button" className="btn btn-sm" onClick={() => setAnimationNonce((n) => n + 1)}><RefreshCw size={13} />Restart</button>
          </div>
          <InfoNote tone="neutral">These animations layer over the current pose and expression. They are procedural motion generators, not recorded clips. Playback stops completely when the animation system switch above is off. The Motion Priority Mixer sets the animation priority, sensitivity and blend against poses and tracking.</InfoNote>
        </VtSection>

        <VtSection title="Keyframe animation editor" hint="Create a custom animation from keyframes. Each key stores arm angles, body height, lean, head tilt, legs, prop and facial values. The stage interpolates between keys in real time.">
          <div className="vt-grid-2">
            <VtText label="Animation name" value={newAnimName} onChange={setNewAnimName} placeholder="Custom animation" />
            <VtRange label="Duration" value={animDuration} min={0.3} max={12} step={0.1} suffix=" s" onChange={(v) => setAnimDuration(v)} />
          </div>
          <Toggle checked={animLoop} onChange={setAnimLoop} label="Loop animation" hint="Off = one-shot; the stage returns to idle when the last key finishes." />
          <div className="vt-timeline-row">
            {animKeyKeys.map((k, i) => (
              <button key={i} type="button" className={cx('chip', selectedAnimKey === i && 'active')} onClick={() => setSelectedAnimKey(i)} title={`Key ${i + 1} at ${k.t.toFixed(2)}s`}>{i + 1} · {k.t.toFixed(2)}s</button>
            ))}
            <button type="button" className="btn btn-sm" onClick={newAnimKey}><Plus size={13} />Add key</button>
            {animKeyKeys.length > 2 && selKey && <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setAnimKeyKeys((prev) => prev.filter((_, i) => i !== selectedAnimKey)); setSelectedAnimKey((i) => Math.max(0, i - 1)); }}><Trash2 size={13} />Delete key</button>}
          </div>
          {selKey && (
            <>
              <div className="vt-timeline-track" aria-hidden="true">
                {animKeyKeys.map((k, i) => <span key={i} className={cx('vt-key-dot', selectedAnimKey === i && 'is-active')} style={{ left: `${clamp01(k.t / Math.max(0.1, animDuration)) * 100}%` }} />)}
              </div>
              <VtRange label={`Key ${selectedAnimKey + 1} time`} value={selKey.t} min={0} max={animDuration} step={0.05} suffix=" s" onChange={(v) => patchAnimKey(selectedAnimKey, (k) => ({ ...k, t: v }))} />
              <div className="vt-grid-2">
                <VtRange label="Left upper arm" value={selPose.arms?.[0] ?? 12} min={-110} max={185} step={1} suffix="°" onChange={(v) => setSelArm(0, v)} />
                <VtRange label="Left forearm" value={selPose.arms?.[1] ?? 8} min={-140} max={210} step={1} suffix="°" onChange={(v) => setSelArm(1, v)} />
                <VtRange label="Right upper arm" value={selPose.arms?.[2] ?? 12} min={-110} max={185} step={1} suffix="°" onChange={(v) => setSelArm(2, v)} />
                <VtRange label="Right forearm" value={selPose.arms?.[3] ?? 8} min={-140} max={210} step={1} suffix="°" onChange={(v) => setSelArm(3, v)} />
                <VtRange label="Body lean" value={selPose.lean ?? 0} min={-30} max={30} step={1} suffix="°" onChange={(v) => setSelPose({ lean: v })} />
                <VtRange label="Body height" value={selPose.bodyY ?? 0} min={-20} max={36} step={1} onChange={(v) => setSelPose({ bodyY: v })} />
                <VtRange label="Head tilt" value={selPose.headTilt ?? 0} min={-30} max={30} step={1} suffix="°" onChange={(v) => setSelPose({ headTilt: v })} />
                <VtSelect label="Legs" value={String(selPose.legs || 0)} onChange={(v) => setSelPose({ legs: Number(v) })} options={[{ value: '0', label: 'Standing' }, { value: '1', label: 'Sitting' }, { value: '2', label: 'Cross-legged' }, { value: '3', label: 'One leg crossed' }]} />
                <VtRange label="Mouth open" value={selExpr.mouthOpen ?? 0} min={0} max={1} step={0.02} onChange={(v) => setSelExpr({ mouthOpen: v })} />
                <VtRange label="Smile" value={selExpr.mouthSmile ?? 0} min={-1} max={1} step={0.02} onChange={(v) => setSelExpr({ mouthSmile: v })} />
                <VtRange label="Eye open" value={selExpr.eyeOpen ?? 1} min={0} max={1.3} step={0.02} onChange={(v) => setSelExpr({ eyeOpen: v })} />
                <VtRange label="Brow raise" value={selExpr.browUp ?? 0} min={0} max={1} step={0.02} onChange={(v) => setSelExpr({ browUp: v })} />
              </div>
            </>
          )}
          <div className="vt-btn-row">
            <button type="button" className="btn btn-primary" onClick={saveKeyframeAnimation}><Save size={14} />Save keyframe animation</button>
            <button type="button" className="btn" onClick={() => { const saved = project.customAnimations[project.customAnimations.length - 1]; if (saved) { setAnimKeyKeys(saved.keyframes?.length ? JSON.parse(JSON.stringify(saved.keyframes)) : animKeyKeys); setAnimDuration(saved.duration); setAnimLoop(saved.loop); setNewAnimName(saved.name + ' copy'); toast.info('Loaded last custom animation into the editor.'); } else toast.info('No custom animation saved yet.'); }}><FolderOpen size={14} />Load last custom</button>
          </div>
          <div className="vt-btn-row">
            <button type="button" className="btn btn-sm" onClick={exportCustomAnimations}><Download size={13} />Export custom animations ({project.customAnimations.filter((a) => a.keyframes?.length).length})</button>
            <label className="btn btn-sm"><Upload size={13} />Import animations JSON<input type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importAnimationsFile(f); e.target.value = ''; }} /></label>
          </div>
          <InfoNote tone="neutral">The editor writes to the same AnimationDef format used by the live stage and export. Channels are pose and facial values only; hair and clothing physics follow the Physics Studio settings. Motion curves here are linear interpolation between keys. Easing curves, bone-level 3D keyframes and animation layers with separate timelines are not included.</InfoNote>
        </VtSection>

        <VtSection title="VRMA animation" hint="Import portable VRM Animation 1.0 files (.vrma). Humanoid, expression and gaze tracks retarget to the active VRM model.">
          {activeAvatar.kind !== 'vrm' && <InfoNote tone="amber">VRMA needs an active VRM avatar. Select the bundled “Pixiv VRM 1.0 sample” or another VRM in Avatar Manager.</InfoNote>}
          {vrmaState && (
            <div className="vt-vrma-banner">
              <div><Badge tone="red" dot>{vrmaState.playing ? 'VRMA playing' : 'VRMA paused'}</Badge><strong>{vrmaState.name}</strong><span className="vt-muted mono">{vrmaState.duration.toFixed(2)}s · speed {vrmaState.speed.toFixed(2)}×</span></div>
              <div className="vt-btn-row">
                <button type="button" className="btn btn-sm" onClick={toggleVrmaPlaying}>{vrmaState.playing ? <><Pause size={13} />Pause</> : <><Play size={13} />Resume</>}</button>
                <button type="button" className="btn btn-sm btn-danger" onClick={stopVrmaPlayback}><Square size={13} />Stop VRMA</button>
              </div>
              <VtRange label="VRMA speed" value={vrmaState.speed} min={0.25} max={2.5} step={0.05} suffix="×" onChange={setVrmaSpeed} />
            </div>
          )}
          <div className="vt-vrma-list">
            {project.vrmaClips.map((clip) => (
              <div key={clip.id} className={cx('vt-lib-row', vrmaState?.clipId === clip.id && 'is-active')}>
                <div className="vt-lib-thumb"><Clapperboard size={16} /></div>
                <div className="vt-lib-meta"><strong>{clip.name}</strong><span>{clip.builtinUrl ? 'Bundled sample' : 'Uploaded VRMA'}</span></div>
                <button type="button" className="btn btn-sm" disabled={vrmaBusy || modelLoadingId !== '' || activeAvatar.kind !== 'vrm'} onClick={() => { void playVrmaClip(clip); }}>{vrmaBusy ? <Spinner size={13} /> : <Play size={13} />}Play VRMA</button>
                {!clip.builtinUrl && <button type="button" className="vt-mini-btn danger" onClick={() => deleteVrmaClip(clip.id)} title="Delete VRMA clip"><Trash2 size={13} /></button>}
              </div>
            ))}
          </div>
          <label className={cx('btn', vrmaBusy && 'is-disabled')}><Upload size={14} />Upload .vrma animation<input type="file" accept=".vrma,application/octet-stream" hidden disabled={vrmaBusy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadVrmaFile(f); e.target.value = ''; }} /></label>
          <InfoNote tone="neutral">VRMA playback overrides procedural animation and manual pose while active, and stops when the animation system switch is off. Blink and talking mouth still follow live face tracking. The bundled test.vrma is the pixiv three-vrm-animation sample. BVH motion capture retargeting is not included; use VRMA for VRM humanoid animation or the keyframe editor above for custom animation.</InfoNote>
        </VtSection>
      </>
    );
  }

  function panelRecording() {
    return (
      <>
        <VtSection title="Motion recording" hint="Record face, hand and body tracking frames at a fixed rate, then reuse them as avatar motion clips. Only tracking data is saved — no camera video or audio.">
          <div className="vt-grid-2">
            <VtText label="Clip name" value={recordingName} onChange={setRecordingName} placeholder="Motion capture" />
            <VtSelect label="Capture rate" value={String(recordFps)} onChange={(v) => setRecordFps(Number(v))} options={[10, 12, 15, 24, 30].map((f) => ({ value: String(f), label: `${f} frames per second` }))} disabled={recState === 'recording'} hint="Higher rates make bigger clips with smoother motion." />
          </div>
          <div className={cx('vt-rec-banner', recState === 'recording' && 'is-recording')}>
            <div><span className={cx('vt-dot', recState === 'recording' && 'pulse')} /><strong>{recState === 'recording' ? 'Recording motion' : 'Ready to record'}</strong><span className="vt-muted">{recState === 'recording' ? `${recElapsed.toFixed(1)}s · ${recFrameCount} frames captured` : camState === 'on' ? 'Camera and tracker are on. Press Start recording.' : 'Start camera tracking first (Live Tracking Studio).'}</span></div>
            {recState === 'recording' ? <button type="button" className="btn btn-danger" onClick={stopMotionRecording}><Square size={14} />Stop & save</button> : <button type="button" className="btn btn-primary" onClick={startMotionRecording} disabled={camState !== 'on'}><CircleDot size={14} />Start recording</button>}
          </div>
          {camState !== 'on' && <InfoNote tone="amber">Motion recording captures the live tracking stream. Start the camera and enable Face, Hands or Body in Live Tracking Studio first.</InfoNote>}
          <InfoNote tone="blue" icon={<ShieldCheck size={15} />}>Recording is never automatic. It starts only when you press Start recording and stops when you press Stop &amp; save, or when the studio tab is hidden.</InfoNote>
        </VtSection>

        <VtSection title={`Motion clips (${project.motionClips.length})`} hint="Saved in this browser with the project. Export a clip to move it to another computer or project." actions={<label className="btn btn-sm"><Upload size={13} />Import clip JSON<input type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importClipFile(f); e.target.value = ''; }} /></label>}>
          {project.motionClips.length === 0 && <div className="vt-empty-mini">No motion clips yet. Start the camera, press Start recording above, move, then press Stop &amp; save.</div>}
          <div className="vt-clip-list">
            {project.motionClips.map((c) => (
              <div key={c.id} className={cx('vt-clip-row', selectedClip?.id === c.id && 'is-active')}>
                <button type="button" className="vt-clip-main" onClick={() => setSelectedClipId(c.id)}>
                  <strong>{c.name}</strong><span>{c.duration.toFixed(1)}s · {c.frames.length} frames · {c.fps} fps · {c.source}{c.loop ? ' · loop' : ''}</span>
                </button>
                <div className="vt-clip-actions">
                  <button type="button" className="vt-mini-btn" onClick={() => { playClip(c); setWorkspace('editing'); }} title="Play clip in Motion Editing"><Play size={13} /></button>
                  <button type="button" className="vt-mini-btn" onClick={() => exportClip(c)} title="Export clip JSON"><Download size={13} /></button>
                  <button type="button" className="vt-mini-btn danger" onClick={() => deleteClip(c.id)} title="Delete clip"><Trash2 size={13} /></button>
                </div>
              </div>
            ))}
          </div>
        </VtSection>
      </>
    );
  }

  function panelEditing() {
    const clip = selectedClip;
    if (!clip) {
      return (
        <VtSection title="Motion editing">
          <div className="vt-empty-card"><Scissors size={26} /><strong>No motion clip selected</strong><p>Record a clip in Motion Recording or import a JSON clip first. Then trim, mirror, loop, change speed and play it on the avatar here.</p><button type="button" className="btn" onClick={() => setWorkspace('recording')}><CircleDot size={14} />Open Motion Recording</button></div>
        </VtSection>
      );
    }
    const dur = Math.max(0.1, clip.duration);
    const trimStart = clampNum(clip.trimStart ?? 0, 0, Math.max(0, dur - 0.1));
    const trimEnd = clampNum(clip.trimEnd ?? dur, trimStart + 0.1, dur);
    const isThis = playback?.clipId === clip.id;
    const isPlaying = Boolean(isThis && playback?.playing);
    return (
      <>
        <VtSection title="Motion editing" hint="Clips store tracking frames. Editing changes the clip copy in this browser project only.">
          <VtText label="Clip name" value={clip.name} onChange={(v) => patchClip(clip.id, { name: v.slice(0, 60) })} />
          <MotionTimeline clip={clip} playheadRef={playheadRef} active={isPlaying || Boolean(isThis)} />
          <div className="vt-btn-row">
            {isPlaying ? <button type="button" className="btn" onClick={pauseClip}><Pause size={14} />Pause</button> : isThis ? <button type="button" className="btn btn-primary" onClick={resumeClip}><Play size={14} />Resume</button> : <button type="button" className="btn btn-primary" onClick={() => playClip(clip)}><Play size={14} />Play on avatar</button>}
            <button type="button" className="btn" onClick={stopClip} disabled={!isThis}><Square size={14} />Stop & return to live tracking</button>
          </div>
          {isPlaying && <div className="vt-live-banner"><span className="vt-dot" />Playing “{clip.name}” · tracking frames drive the avatar while the clip runs{clip.loop ? ' (loop)' : ''}</div>}
          {isThis && !isPlaying && <div className="vt-muted">Paused on the last played frame. Stop returns the avatar to live tracking or its normal pose.</div>}
          {camState === 'on' && isPlaying && <InfoNote tone="amber">Live tracking is still on. The clip overrides it on the avatar while playing, then live tracking returns when the clip stops.</InfoNote>}
        </VtSection>

        <VtSection title="Trim & timing">
          <div className="vt-grid-2">
            <VtRange label="Trim start" value={trimStart} min={0} max={Math.max(0.1, dur - 0.1)} step={0.05} suffix=" s" onChange={(v) => patchClip(clip.id, { trimStart: Math.min(Number(v), trimEnd - 0.1) })} />
            <VtRange label="Trim end" value={trimEnd} min={Math.min(dur, trimStart + 0.1)} max={dur} step={0.05} suffix=" s" onChange={(v) => patchClip(clip.id, { trimEnd: Math.max(Number(v), trimStart + 0.1) })} />
            <VtSelect label="Playback speed" value={String(clip.fpsPlayback || 1)} onChange={(v) => patchClip(clip.id, { fpsPlayback: Number(v) })} options={[{ value: '0.25', label: '0.25× slow' }, { value: '0.5', label: '0.5× half' }, { value: '1', label: '1× normal' }, { value: '1.5', label: '1.5×' }, { value: '2', label: '2× double' }]} hint={`Clip length at 1×: ${(trimEnd - trimStart).toFixed(2)}s`} />
            <VtRange label="Trimmed duration" value={trimEnd - trimStart} min={0} max={dur} step={0.01} suffix=" s" onChange={() => { /* duration is set by the trim sliders */ }} disabled />
          </div>
          <div className="vt-feature-flags">
            <label className="vt-inline-check"><input type="checkbox" checked={Boolean(clip.loop)} onChange={(e) => patchClip(clip.id, { loop: e.target.checked })} />Loop playback</label>
            <label className="vt-inline-check"><input type="checkbox" checked={Boolean(clip.mirror)} onChange={(e) => patchClip(clip.id, { mirror: e.target.checked })} />Mirror left and right</label>
          </div>
          <div className="vt-btn-row">
            <button type="button" className="btn btn-sm" onClick={() => patchClip(clip.id, { trimStart: 0, trimEnd: clip.duration, mirror: false, loop: true, fpsPlayback: 1 })}><RotateCcw size={13} />Reset edits</button>
            <button type="button" className="btn btn-sm" onClick={() => { const copy: MotionClip = { ...JSON.parse(JSON.stringify(clip)), id: uid('clip'), name: `${clip.name} copy`.slice(0, 60), source: 'imported', createdAt: new Date().toISOString() }; setProject((p) => ({ ...p, motionClips: [copy, ...p.motionClips] })); setSelectedClipId(copy.id); toast.success('Clip duplicated.'); }}><Copy size={13} />Duplicate</button>
            <button type="button" className="btn btn-sm" onClick={() => exportClip(clip)}><Download size={13} />Export JSON</button>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => deleteClip(clip.id)}><Trash2 size={13} />Delete clip</button>
          </div>
          <InfoNote tone="neutral">Editing is real: trim start/end, playback speed, mirror and loop all change how frames drive the avatar and what is exported. Keyframe curves, per-bone retiming, motion smoothing filters and animation layering of recorded clips are not implemented.</InfoNote>
        </VtSection>
      </>
    );
  }

  function panelPhysics() {
    const p = project.physics;
    return (
      <>
        <VtSection title="Physics Studio" hint="Spring physics for hair, tails, soft accessories and VRM spring bones. Turn it off for extra performance.">
          <Toggle checked={p.enabled} onChange={(v) => setPhysics({ enabled: v })} label="Physics enabled" hint="Master switch. When off, springs hold still." />
          <div className="vt-grid-2">
            <VtRange label="Gravity" value={p.gravity} min={0} max={1.5} step={0.01} onChange={(v) => setPhysics({ gravity: v })} />
            <VtRange label="Wind" value={p.wind} min={0} max={1.5} step={0.01} onChange={(v) => setPhysics({ wind: v })} hint="2D rig springs only." />
            <VtRange label="Stiffness" value={p.stiffness} min={0.1} max={1.4} step={0.01} onChange={(v) => setPhysics({ stiffness: v })} />
            <VtRange label="Damping" value={p.damping} min={0.1} max={0.95} step={0.01} onChange={(v) => setPhysics({ damping: v })} />
            <VtRange label="Elasticity" value={p.elasticity} min={0.2} max={1.6} step={0.01} onChange={(v) => setPhysics({ elasticity: v })} hint="2D rig springs only." />
          </div>
          <div className="vt-feature-flags">
            <label className="vt-inline-check"><input type="checkbox" checked={p.hair} onChange={(e) => setPhysics({ hair: e.target.checked })} />Hair springs</label>
            <label className="vt-inline-check"><input type="checkbox" checked={p.tail || p.accessories} onChange={(e) => setPhysics({ tail: e.target.checked, accessories: e.target.checked })} />Tail &amp; soft accessories</label>
          </div>
          <InfoNote tone="neutral">2D vector rig: hair strands and the tail use damped springs driven by gravity, wind, stiffness, damping, elasticity and head motion. VRM models: the model creator's own spring-bone joints are scaled by the master switch, stiffness, gravity and damping; wind and elasticity do not act on VRM joints. Separate clothing-only physics, collider editing and body physics controls are not implemented.</InfoNote>
        </VtSection>

        <VtSection title="Physics presets" hint="Apply a complete profile or save the current values.">
          <div className="vt-preset-grid">
            {physicsPresets.map((pr) => (
              <div key={pr.id} className="vt-preset-card">
                <button type="button" className="vt-preset-main" onClick={() => { setPhysics({ ...pr.physics }); toast.info(`Physics preset: ${pr.name}`); }}><strong>{pr.name}</strong><span>{pr.physics.enabled ? `stiff ${pr.physics.stiffness.toFixed(2)} · wind ${pr.physics.wind.toFixed(2)}` : 'off'}</span></button>
                <button type="button" className="vt-mini-btn danger" onClick={() => setPhysicsPresets((prev) => prev.filter((x) => x.id !== pr.id))} title="Delete preset"><Trash2 size={12} /></button>
              </div>
            ))}
          </div>
          <div className="vt-inline-form">
            <input className="input vt-text" placeholder="New physics preset name" value={physPresetName} maxLength={36} onChange={(e) => setPhysPresetName(e.target.value)} />
            <button type="button" className="btn" onClick={() => { const nm = physPresetName.trim(); if (!nm) { toast.error('Name the preset first.'); return; } setPhysicsPresets((prev) => [...prev, { id: uid('phys'), name: nm, physics: { ...projectRef.current.physics } }]); setPhysPresetName(''); toast.success(`Physics preset saved: ${nm}`); }}><Save size={14} />Save preset</button>
          </div>
        </VtSection>
      </>
    );
  }

  function panelScene() {
    const sc = project.scene;
    return (
      <>
        <VtSection title="Scene & environment" hint="Choose the background, floor and stage treatment. Scene changes apply to the 2D rig and 3D stage immediately.">
          <div className="vt-bg-grid">
            {(Object.keys(BG_LABELS) as BackgroundMode[]).map((b) => (
              <button key={b} type="button" className={cx('vt-bg-card', sc.background === b && 'is-active')} onClick={() => setScene({ background: b })}>
                <span className={`vt-bg-dot bg-${b}`} /><strong>{BG_LABELS[b]}</strong>
                <small>{b === 'transparent' ? 'Alpha channel / no background' : b === 'green' ? '#00c853 chroma key' : b === 'solid' ? 'Custom colour' : b === 'neon' ? 'Stage spotlights + rings' : b === 'sunset' ? 'Warm gradient skyline' : 'Dark radial studio'}</small>
              </button>
            ))}
          </div>
          <div className="vt-grid-2">
            <VtColor label="Background / floor base colour" value={sc.bgColor} onChange={(v) => setScene({ bgColor: v })} />
            <Toggle checked={sc.floor} onChange={(v) => setScene({ floor: v })} label="Stage floor" hint="2D neon floor glow and 3D platform." />
            <Toggle checked={sc.shadows} onChange={(v) => setScene({ shadows: v })} label="Shadows (3D)" hint="VRM / glTF stage shadows." />
            <Toggle checked={sc.outline} onChange={(v) => setScene({ outline: v })} label="MToon outline (VRM)" hint="Turns the model's outline width on or off." />
          </div>
          <InfoNote tone="neutral">Backgrounds are procedural: transparent, green screen, dark studio, neon stage, sunset and solid colour. Custom background images, video backgrounds, AI background removal and 3D environment scenes are not built — no controls are shown for them. Transparent and green backgrounds are the supported ways to composite the avatar over gameplay.</InfoNote>
        </VtSection>

        <VtSection title="Environment presets" hint="Each preset stores background, floor, shadows and outline. Scene colour and lights from Camera & Lighting Studio stay in 3D lighting for now.">
          <div className="vt-preset-grid">
            {savedScenes.map((pr) => (
              <div key={pr.id} className="vt-preset-card">
                <button type="button" className="vt-preset-main" onClick={() => { setScene({ ...pr.scene }); toast.info(`Scene preset: ${pr.name}`); }}><strong>{pr.name}</strong><span>{BG_LABELS[pr.scene.background]} · floor {pr.scene.floor ? 'on' : 'off'}</span></button>
                <button type="button" className="vt-mini-btn danger" onClick={() => setSavedScenes((prev) => prev.filter((x) => x.id !== pr.id))} title="Delete scene preset"><Trash2 size={12} /></button>
              </div>
            ))}
          </div>
          <div className="vt-inline-form">
            <input className="input vt-text" placeholder="New environment preset name" value={scenePresetName} maxLength={36} onChange={(e) => setScenePresetName(e.target.value)} />
            <button type="button" className="btn" onClick={() => { const nm = scenePresetName.trim(); if (!nm) { toast.error('Name the preset first.'); return; } setSavedScenes((prev) => [...prev, { id: uid('env'), name: nm, scene: { ...projectRef.current.scene } }]); setScenePresetName(''); toast.success(`Environment preset saved: ${nm}`); }}><Save size={14} />Save preset</button>
          </div>
        </VtSection>
      </>
    );
  }

  function panelCamera() {
    const c = project.camera;
    const pl = project.placement;
    const sc = project.scene;
    const is3d = activeAvatar.kind === 'vrm' || activeAvatar.kind === 'gltf';
    return (
      <>
        <VtSection title="Camera & framing" hint="Zoom and pan work on every avatar. Orbit and target height apply to VRM and glTF 3D stages.">
          {!is3d && <InfoNote tone="neutral">The active avatar is a 2D rig. Zoom, pan and placement work now; orbit, target height and 3D lighting below apply to VRM and glTF avatars.</InfoNote>}
          <div className="vt-grid-2">
            <VtRange label="Zoom" value={c.zoom} min={0.4} max={2.5} step={0.01} suffix="×" onChange={(v) => setCamera({ zoom: v })} />
            <VtRange label="Pan X" value={c.panX} min={-1} max={1} step={0.01} onChange={(v) => setCamera({ panX: v })} />
            <VtRange label="Pan Y" value={c.panY} min={-1} max={1} step={0.01} onChange={(v) => setCamera({ panY: v })} />
            <VtRange label="Orbit horizontal (3D)" value={c.orbitY} min={-180} max={180} step={1} suffix="°" onChange={(v) => setCamera({ orbitY: v })} />
            <VtRange label="Orbit height (3D)" value={c.orbitX} min={-25} max={50} step={1} suffix="°" onChange={(v) => setCamera({ orbitX: v })} />
            <VtRange label="Target height (3D)" value={c.targetY} min={0.3} max={2.2} step={0.01} suffix=" m" onChange={(v) => setCamera({ targetY: v })} hint="About 1.15 frames the upper body of a 1.65 m model." />
          </div>
          <div className="vt-field-label" style={{ marginTop: 6 }}>Avatar placement</div>
          <div className="vt-grid-2">
            <VtRange label="Position X" value={pl.x} min={-1.2} max={1.2} step={0.01} onChange={(v) => setPlacement({ x: v })} />
            <VtRange label="Position Y" value={pl.y} min={-0.8} max={1.2} step={0.01} onChange={(v) => setPlacement({ y: v })} />
            <VtRange label="Avatar scale" value={pl.scale} min={0.5} max={1.8} step={0.01} suffix="×" onChange={(v) => setPlacement({ scale: v })} />
            <VtRange label="Turn / rotate Y (3D)" value={pl.rotY} min={-180} max={180} step={1} suffix="°" onChange={(v) => setPlacement({ rotY: v })} hint="For 2D rigs use the left/right mirror flip in Pose Studio." />
          </div>
          <div className="vt-btn-row">
            <button type="button" className="btn btn-sm" onClick={() => { const d = defaultProject(); setCamera({ ...d.camera }); setPlacement({ ...d.placement }); }}><RotateCcw size={13} />Reset camera & placement</button>
          </div>
        </VtSection>

        <VtSection title="Camera presets" hint="Save and recall complete camera and placement setups. All presets live in this browser.">
          <div className="vt-preset-grid">
            {savedCameras.map((pr) => (
              <div key={pr.id} className="vt-preset-card">
                <button type="button" className="vt-preset-main" onClick={() => { setCamera({ ...pr.camera }); setPlacement({ ...pr.placement }); toast.info(`Camera preset: ${pr.name}`); }}><strong>{pr.name}</strong><span>zoom {pr.camera.zoom.toFixed(2)}× · orbit {pr.camera.orbitY}°</span></button>
                <button type="button" className="vt-mini-btn danger" onClick={() => setSavedCameras((prev) => prev.filter((x) => x.id !== pr.id))} title="Delete camera preset"><Trash2 size={12} /></button>
              </div>
            ))}
          </div>
          <div className="vt-inline-form">
            <input className="input vt-text" placeholder="New camera preset name" value={cameraPresetName} maxLength={36} onChange={(e) => setCameraPresetName(e.target.value)} />
            <button type="button" className="btn" onClick={() => { const nm = cameraPresetName.trim(); if (!nm) { toast.error('Name the preset first.'); return; } setSavedCameras((prev) => [...prev, { id: uid('cam'), name: nm, camera: { ...projectRef.current.camera }, placement: { ...projectRef.current.placement } }]); setCameraPresetName(''); toast.success(`Camera preset saved: ${nm}`); }}><Save size={14} />Save camera preset</button>
          </div>
        </VtSection>

        <VtSection title="Lighting (3D)" hint="Three-point lighting for VRM and glTF stages. The 2D vector rig uses its own fixed cel shading.">
          <div className="vt-grid-2">
            <VtRange label="Ambient light" value={sc.ambient} min={0} max={2} step={0.01} onChange={(v) => setScene({ ambient: v })} />
            <VtRange label="Key light strength" value={sc.keyLight} min={0} max={3} step={0.01} onChange={(v) => setScene({ keyLight: v })} />
            <VtColor label="Key light colour" value={sc.keyColor} onChange={(v) => setScene({ keyColor: v })} />
            <VtRange label="Rim light strength" value={sc.rimLight} min={0} max={3} step={0.01} onChange={(v) => setScene({ rimLight: v })} />
            <VtColor label="Rim light colour" value={sc.rimColor} onChange={(v) => setScene({ rimColor: v })} />
          </div>
          <InfoNote tone="neutral">Lighting, shadows and the neon stage platform are rendered with Three.js for 3D models. Depth of field, orthographic mode, multiple simultaneous camera angles, camera transitions and HDR environment maps are not implemented.</InfoNote>
        </VtSection>
      </>
    );
  }

  function panelOutput() {
    const o = project.output;
    return (
      <>
        <VtSection title="Output window" hint="Send the avatar to a separate window for stream capture or a second monitor. The window receives state locally from this studio tab.">
          <div className="vt-btn-row">
            <button type="button" className="btn btn-primary" onClick={openOutputWindow}><ExternalLink size={14} />{outputOpen ? 'Focus / reopen output window' : 'Pop out output window'}</button>
            {outputOpen && <button type="button" className="btn" onClick={closeOutputWindow}><X size={14} />Close output</button>}
            <button type="button" className="btn" onClick={() => { void copyOutputUrl(); }}><Link2 size={14} />Copy output URL</button>
          </div>
          <div className={cx('vt-output-status', outputOpen && 'is-open')}><span className="vt-dot" />{outputOpen ? 'Output window is open. Move it to any monitor and capture it in your streaming app.' : 'Output window is closed.'}</div>
          <div className="vt-grid-2">
            <VtSelect label="Output resolution" value={o.resolution} onChange={(v) => setOutput({ resolution: v })} options={[{ value: '720', label: '1280×720 (720p)' }, { value: '1080', label: '1920×1080 (1080p)' }]} />
            <VtSelect label="Output frame rate" value={String(o.fps) as any} onChange={(v) => setOutput({ fps: Number(v) as 30 | 60 })} options={[{ value: '30', label: '30 fps' }, { value: '60', label: '60 fps' }]} hint="Canvas capture rate for the output window and WebM recording." />
            <VtSelect label="Output background" value={o.background} onChange={(v) => setOutput({ background: v })} options={[{ value: 'scene', label: 'Scene background' }, { value: 'transparent', label: 'Transparent (alpha)' }, { value: 'green', label: 'Green screen (#00c853)' }]} hint="Transparent and green modes hide the stage floor." />
            <Toggle checked={o.mirror} onChange={(v) => setOutput({ mirror: v })} label="Mirror output horizontally" hint="Flips the whole output image only; the studio preview stays normal." />
            <Toggle checked={o.showBanner} onChange={(v) => setOutput({ showBanner: v })} label="Show text banner in output" />
          </div>
          {o.showBanner && <VtText label="Banner text" value={o.bannerText} onChange={(v) => setOutput({ bannerText: v.slice(0, 120) })} placeholder="Now playing · chat rules · stream goal" hint="Shown in the output window AND included when that window is captured. Not burned into WebM canvas recordings." />}
          <InfoNote tone="neutral" icon={<Info size={15} />}>Transparent output works in the pop-out window with alpha where the browser and capture method support it. On Windows, window capture in OBS cannot keep alpha; use the green screen mode and a chroma key filter, or capture the output in a browser source that supports alpha. Spout2, NDI, a system virtual camera and direct MODUS Broadcast Studio source loading are not available in this browser app.</InfoNote>
        </VtSection>

        <VtSection title="Record avatar video (WebM)" hint="Records the stage canvas locally with MediaRecorder, then saves the file to the MODUS Asset Library.">
          <div className="vt-btn-row">
            {videoRecState === 'idle' && <button type="button" className="btn btn-primary" onClick={startVideoCapture}><CircleDot size={14} />Start WebM recording</button>}
            {videoRecState === 'recording' && <><button type="button" className="btn" onClick={pauseVideoCapture}><Pause size={14} />Pause</button><button type="button" className="btn btn-danger" onClick={stopVideoCapture}><Square size={14} />Stop & save</button></>}
            {videoRecState === 'paused' && <><button type="button" className="btn btn-primary" onClick={resumeVideoCapture}><Play size={14} />Resume</button><button type="button" className="btn btn-danger" onClick={stopVideoCapture}><Square size={14} />Stop & save</button></>}
            {videoRecState === 'saving' && <span className="vt-live-banner"><Spinner size={13} />Saving recording to the Asset Library…</span>}
          </div>
          {(videoRecState === 'recording' || videoRecState === 'paused') && <div className="vt-rec-banner is-recording"><div><span className="vt-dot pulse" /><strong>{videoRecState === 'paused' ? 'Paused' : 'Recording WebM'}</strong><span className="vt-muted">{videoRecSec}s · {o.resolution === '1080' ? '1920×1080' : '1280×720'} · {o.fps} fps target · background: {o.background}</span></div></div>}
          {lastVideoAsset && <div className="vt-result-box"><div className="vt-result-row"><Badge tone="green" dot>Saved</Badge><strong>{lastVideoAsset.name}</strong></div><div className="vt-muted">In the Asset Library ({formatBytes(lastVideoAsset.size)}). Open Media to play or download it.</div></div>}
          <InfoNote tone="amber" icon={<AlertTriangle size={15} />}>WebM recording captures the canvas with the selected output background at the stage size. Transparent canvas alpha in WebM is not supported by every browser or player — if transparency is needed, use the pop-out output window instead. There is no audio track.</InfoNote>
        </VtSection>

        <VtSection title="Snapshots" hint="Save the current stage frame as a PNG image.">
          <div className="vt-btn-row">
            <button type="button" className="btn" onClick={downloadSnapshot}><Download size={14} />Download PNG snapshot</button>
            <button type="button" className="btn" onClick={() => { void saveSnapshotToLibrary(); }}><Save size={14} />Save snapshot to Asset Library</button>
          </div>
          <InfoNote tone="neutral">Snapshots include the stage canvas only (avatar, background, effect). DOM overlays such as the banner are not included.</InfoNote>
        </VtSection>
      </>
    );
  }

  function panelAssistant() {
    return (
      <>
        <VtSection title="Avatar Assistant" hint="Local command assistant: it understands avatar commands and turns them into real project edits. No prompt leaves this computer." actions={<button type="button" className="btn btn-sm" onClick={undoAssistant} disabled={!undoSnapshot}><RotateCcw size={13} />Undo last change</button>}>
          <div className="vt-chat">
            {assistantMessages.map((m) => <div key={m.id} className={cx('vt-chat-msg', m.role)}>{m.text}</div>)}
          </div>
          <div className="vt-chip-list">
            {assistantQuickChips.map((c) => <button key={c} type="button" className="chip" onClick={() => sendAssistant(c)} disabled={assistantBusy}>{c}</button>)}
          </div>
          <div className="vt-inline-form">
            <input className="input vt-text" placeholder="Ask the avatar assistant…" value={assistantInput} maxLength={400} onChange={(e) => setAssistantInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); sendAssistant(); } }} />
            <button type="button" className="btn btn-primary" onClick={() => sendAssistant()} disabled={assistantBusy || !assistantInput.trim()}><Sparkles size={14} />Send</button>
          </div>
          <InfoNote tone="blue" icon={<Info size={15} />}>This is a deterministic rule-based parser, not a generative AI model. Every command changes the normal project settings so you can preview the result on the avatar and press Undo to revert it. It can create custom expressions, poses, procedural animations and outfit palettes from local presets. It cannot generate images, textures, meshes or free-form stories, and it does not use an external AI service.</InfoNote>
        </VtSection>
        <VtSection title="What the assistant can do">
          <div className="vt-kv-list">
            <div><span>Play motions</span><strong>“wave”, “dance”, “jump”, “stop animation”</strong></div>
            <div><span>Expressions & poses</span><strong>“confused expression”, “sitting pose”, “arms crossed”</strong></div>
            <div><span>Accessories & looks</span><strong>“equip black headphones”, “blue hoodie”, “new outfit concept”</strong></div>
            <div><span>Physics & scene</span><strong>“hair move more naturally”, “green screen”, “warmer lights”</strong></div>
            <div><span>Creation</span><strong>“create a new idle animation”, “create an angry expression”, “create a new pose”</strong></div>
            <div><span>Tracking tips</span><strong>“suggest calibration”, “hand sensitivity up”, “less smoothing”</strong></div>
            <div><span>Not available</span><strong className="vt-muted">Free-form generation, textures, images, meshes, voice</strong></div>
          </div>
        </VtSection>
      </>
    );
  }

  function panelPlugins() {
    const integrations: { name: string; status: 'supported' | 'display' | 'planned' | 'unavailable'; detail: string }[] = [
      { name: 'MediaPipe Tasks Vision 1.5.0 (face, both hands, pose)', status: 'supported', detail: 'Local Browser WASM + models served from this computer. Face, both hands and body pose were detected on a still test image in this build. Live webcam tracking uses the same models but was not tested on camera hardware in this build. External MediaPipe usage logging is blocked.' },
      { name: 'VRM 1.0 (VRoid exports in VRM 1.0)', status: 'supported', detail: 'Loaded, rendered, posed and animated with @pixiv/three-vrm 3.7.0. Bundled pixiv sample tested.' },
      { name: 'VRM 0.x', status: 'display', detail: 'Loader has VRM 0.x support and rotation conversion, but no VRM 0.x sample was tested in this build.' },
      { name: 'glTF 2.0 / GLB / FBX / OBJ', status: 'supported', detail: 'Loaded with Three.js GLTFLoader, FBXLoader and OBJLoader. Unrigged models can use the approximate MODUS Auto-rig 3D skeleton and skin weights. Full robotic humanoid retargeting and facial blendshape generation are not included.' },
      { name: 'VRMA animation (.vrma)', status: 'supported', detail: 'Retargeted to VRM humanoid + expression/gaze tracks via @pixiv/three-vrm-animation 3.7.0. Bundled test.vrma sample.' },
      { name: 'PNG / JPG / WebP image avatars and sprite sheets', status: 'supported', detail: 'Image avatars get head tilt and optional silhouette-based 2D auto-rig mesh warp. Sprite sheets play with configured columns, rows, frame count and fps. Sprite sheets cannot be split into facial parts automatically.' },
      { name: 'Live2D Cubism / .moc3 / VTube Studio models', status: 'planned', detail: 'Not included. Cubism Core is proprietary and not bundled. The importer detects these files and explains the limit; it does not fake a load.' },
      { name: 'PSD layered characters', status: 'planned', detail: 'Not implemented. No PSD layer decoder is bundled. Export transparent PNG layers and use 2D auto-rig.' },
      { name: 'BVH motion capture', status: 'planned', detail: 'Recognized by the importer but not retargeted. Use VRMA or the MODUS keyframe animation format.' },
      { name: 'External WebSocket JSON tracking', status: 'supported', detail: 'Connection manager with address, connect state, mapping for face, hands and body, source priority, frame count and local test frame. Other protocols need a bridge that sends the MODUS JSON schema.' },
      { name: 'OpenSeeFace tracking', status: 'planned', detail: 'Not bundled and no UDP or WebSocket bridge for it is implemented.' },
      { name: 'VMC protocol, OSC, UDP tracking', status: 'planned', detail: 'Not implemented. No UDP ports are opened by VTuber Studio. Only WebSocket JSON input is supported.' },
      { name: 'VTube Studio API', status: 'planned', detail: 'Not implemented.' },
      { name: 'OpenXR / SteamVR / VR trackers', status: 'unavailable', detail: 'A browser tab has no OpenXR/SteamVR runtime access. Needs a native build.' },
      { name: 'iFacialMocap / smartphone tracking', status: 'planned', detail: 'Not implemented.' },
      { name: 'Desktop Avatar Mode window', status: 'display', detail: 'Document Picture-in-Picture opens where the browser supports it; otherwise a framed pop-up opens. It is not a borderless click-through OS overlay and cannot read keys from other apps. Typing, mouse, click and gamepad reactions work while the MODUS tab is focused.' },
      { name: 'Interaction Studio node automation', status: 'supported', detail: 'Real local workflows: templates, conditions, ordered actions with delays, cooldown, keyboard, hand-gesture, timer, manual test and WebSocket JSON events tested with a local server. Twitch, YouTube, Streamlabs, StreamElements, OBS, MODUS Broadcast and TTS nodes are not connected; no local bridge is included.' },
      { name: 'Emote Studio', status: 'supported', detail: 'Six built-in emotes plus custom emotes with pose, expression, animation, synthesized Web Audio sound, visual FX, message and hotkey. Trigger and hotkey tested; sound synthesis code runs but audio output was not heard in the test environment.' },
      { name: 'Drawing VTuber pointer/pen input', status: 'display', detail: 'Arm follow, pen ring and pressure/tilt/twist readouts were tested with synthetic pen Pointer Events. Real pen tablet or display hardware is untested, and input is read only while the pointer is over the stage in this tab. The window-capture monitor uses the browser picker and was not tested; it is a preview overlay, not in canvas output or recording.' },
      { name: 'Web MIDI input', status: 'display', detail: 'Web MIDI was detected, but browser permission was not granted and no MIDI hardware was present in the test environment, so device note/CC input and Learn are untested. Bindings UI and event handling exist.' },
      { name: 'Microphone audio lip sync', status: 'display', detail: 'Web Audio analyser code estimates mouth opening and AA/EE/IH/OH/OU shapes. No microphone was available in the test environment and browser permission stayed pending, so live lip sync was not verified. FV, MBP, L and TH are not claimed; no speech model is bundled.' },
      { name: 'Twitch / YouTube / Streamlabs / StreamElements events', status: 'planned', detail: 'No login, API or bridge. Event triggers receive only local WebSocket JSON events that you supply.' },
      { name: 'Multiplayer / collab sessions', status: 'planned', detail: 'Not implemented. There is no remote avatar, voice or scene sync.' },
      { name: 'Spout2, NDI, system virtual camera', status: 'unavailable', detail: 'Not available in a browser app. Use the output window with Window Capture, green screen or WebM recording.' },
      { name: 'Native MODUS plugins / OBS plugin binary loading', status: 'unavailable', detail: 'Only sandboxed declarative JSON action plugins are supported here.' },
      { name: 'AI image / mesh / texture generation', status: 'planned', detail: 'Not connected to the assistant. Use Image Studio for generated images.' },
    ];
    return (
      <>
        <VtSection title="Plugin Manager" hint="Install safe declarative JSON action plugins. Plugins cannot run code, read files or open network connections." actions={<button type="button" className="btn btn-sm" onClick={downloadPluginSdk}><Download size={13} />Download example / SDK schema</button>}>
          <div className="vt-btn-row">
            <label className={cx('btn btn-primary', pluginBusy && 'is-disabled')}><Upload size={14} />Install plugin JSON<input type="file" accept=".json,application/json" hidden disabled={pluginBusy} onChange={(e) => { const f = e.target.files?.[0] || null; void uploadPluginFile(f); e.target.value = ''; }} /></label>
            <button type="button" className="btn" onClick={() => { void scanLibraryForPlugins(); }} disabled={pluginBusy}>{pluginBusy ? <Spinner size={14} /> : <FolderOpen size={14} />}Scan Asset Library</button>
            <button type="button" className="btn" onClick={() => { setPluginLog([]); saveJson(PLUGIN_LOG_KEY, []); }}><Trash2 size={14} />Clear error log</button>
          </div>
          {pluginError && <InfoNote tone="red">{pluginError}</InfoNote>}
          <div className="vt-plugin-list">
            {project.plugins.length === 0 && <div className="vt-empty-mini">No plugins installed. Upload a .json plugin file or scan the Asset Library. Re-uploading the same plugin id updates it and keeps its enabled state.</div>}
            {project.plugins.map((pl) => (
              <div key={pl.id} className={cx('vt-plugin-card', !pl.enabled && 'is-off')}>
                <div className="vt-plugin-head">
                  <div><strong>{pl.name}</strong><span className="mono"> {pl.id} · v{pl.version} · {pl.developer}</span></div>
                  <Toggle checked={pl.enabled} onChange={(v) => setProject((p) => ({ ...p, plugins: p.plugins.map((x) => (x.id === pl.id ? { ...x, enabled: v } : x)) }))} label={pl.enabled ? 'Enabled' : 'Disabled'} />
                  <button type="button" className="vt-mini-btn danger" onClick={() => { setProject((p) => ({ ...p, plugins: p.plugins.filter((x) => x.id !== pl.id) })); addPluginLog('info', `${pl.id}: removed.`); toast.info(`Plugin removed: ${pl.name}`); }} title="Remove plugin"><Trash2 size={13} /></button>
                </div>
                {pl.description && <p className="vt-avatar-note">{pl.description}</p>}
                <div className="vt-plugin-actions">
                  {pl.actions.map((a) => (
                    <button key={a.id} type="button" className="btn btn-sm" disabled={!pl.enabled} title={actionLabel(a.action)} onClick={() => { applyActionRef.current(a.action, `Plugin ${pl.name}`); addPluginLog('info', `${pl.id}: ran action "${a.label}".`); toast.info(`${pl.name}: ${a.label}`); }}><Zap size={12} />{a.label}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="vt-field-label" style={{ marginTop: 8 }}>Plugin JSON format (max 128 KB, 24 actions)</div>
          <pre className="vt-code">{`{\n  "id": "com.example.pack",\n  "name": "My Action Pack",\n  "version": "1.0.0",\n  "developer": "Your name",\n  "actions": [\n    { "id": "wave", "label": "Wave", "action": { "type": "animation", "value": "anim-wave" } },\n    { "id": "happy", "label": "Happy", "action": { "type": "expression", "value": "happy" } },\n    { "id": "ears", "label": "Cat ears", "action": { "type": "toggleAccessory", "value": "cat-ears" } }\n  ]\n}`}</pre>
          <div className="vt-muted">Action types: pose, expression, animation, toggleAccessory, background, togglePhysics, hotkey, none. Values must exist in the studio libraries. Plugins cannot add new trackers, importers, renderers, physics engines or network code.</div>
        </VtSection>

        <VtSection title="Plugin log">
          {pluginLog.length === 0 ? <div className="vt-empty-mini">No plugin events yet.</div> : (
            <div className="vt-log-list">{pluginLog.map((l, i) => <div key={i} className={cx('vt-log-line', l.level === 'error' && 'is-error')}><span className="mono">{l.at}</span><span>{l.message}</span></div>)}</div>
          )}
        </VtSection>

        <VtSection title="Integration status" hint="Only tested features are marked supported. Nothing here is claimed unless it works in this build.">
          <div className="vt-int-list">
            {integrations.map((it) => (
              <div key={it.name} className="vt-int-row">
                <Badge tone={it.status === 'supported' ? 'green' : it.status === 'display' ? 'amber' : it.status === 'planned' ? 'neutral' : 'red'}>{it.status === 'supported' ? 'Supported & tested' : it.status === 'display' ? 'Limited / untested' : it.status === 'planned' ? 'Not included' : 'Unavailable'}</Badge>
                <div><strong>{it.name}</strong><p>{it.detail}</p></div>
              </div>
            ))}
          </div>
        </VtSection>
      </>
    );
  }

  // ---------- Importer & auto-rig actions ----------
  async function inspectImportFile(file: File) {
    setImportBusy(true); setImportError(''); setImportResult(null); setImportFile(file); setImportReport(null);
    try {
      const rep = await inspectFile(file);
      setImportReport(rep);
      if (!rep.supported) { setImportError(rep.reason || rep.summary); toast.error(`${rep.format}: ${rep.reason || 'not supported'}`); }
      else toast.success(`${rep.format} detected. Review the checks, then press Import with automatic setup.`);
    } catch (e: any) {
      setImportError(e?.message || 'The file could not be inspected.');
      toast.error(e?.message || 'The file could not be inspected.');
    } finally { setImportBusy(false); }
  }
  async function uploadAndAddAvatar(file: File, opts: { kind: AvatarKind; format: string; sourceFormat: string; autoRig: boolean; sprite?: AvatarAsset['sprite'] }): Promise<AvatarAsset> {
    const isImage = opts.kind === 'image';
    const { asset } = await uploadAsset(file, { kind: isImage ? 'image' : 'model', projectId: activeProjectIdRef.current || null, tags: ['vtuber', 'avatar'], source: 'vtuber-studio', meta: { role: 'vtuber-avatar' } });
    const url = asset.fileUrl || `/api/assets/${asset.id}/file`;
    const av: AvatarAsset = { id: uid('av'), name: file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Imported avatar', kind: opts.kind, assetId: asset.id, url, fileName: file.name, format: opts.format, sourceFormat: opts.sourceFormat, sprite: opts.sprite };
    if (isImage) {
      if (opts.autoRig) {
        try {
          const img = await loadImageUrl(url);
          const rep = await autoRig2DImage(img);
          av.rig2d = rep.rig;
          av.note = rep.message;
        } catch (e: any) { av.note = `Image avatar. 2D auto-rig failed: ${e?.message || 'analysis failed'}.`; }
      } else av.note = 'Image avatar. 2D auto-rig is off.';
    } else if (opts.kind === 'gltf') {
      av.autoRig3d = opts.autoRig;
      av.note = opts.autoRig ? 'Approximate automatic humanoid rig and skin weights. Facial rig is not generated.' : 'Display model without a rig.';
    } else {
      av.note = 'VRM model: humanoid, expressions and spring bones come from the file.';
    }
    setAssets((a) => [asset, ...a]);
    return av;
  }
  async function importInspectedFile(file: File, report: ImportInspection) {
    if (!report.supported) { setImportError(report.reason || report.summary); return; }
    setImportBusy(true); setImportError(''); setImportResult(null);
    try {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      if (report.kind === 'vrma') {
        const { asset } = await uploadAsset(file, { kind: 'model', projectId: activeProjectIdRef.current || null, tags: ['vtuber', 'vrma', 'animation'], source: 'vtuber-studio', meta: { role: 'vtuber-vrma' } });
        const clip: VrmaClip = { id: uid('vrma'), name: file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'VRMA animation', assetId: asset.id };
        setProject((p) => ({ ...p, vrmaClips: [...p.vrmaClips, clip] }));
        setAssets((a) => [asset, ...a]);
        setImportResult({ ok: true, title: 'VRMA animation imported', lines: ['Added to Animation Studio → VRMA animation.', 'Select a VRM avatar, then press Play VRMA to test it.'] });
        toast.success('VRMA animation added. Open Animation Studio to play it on a VRM avatar.');
        return;
      }
      if (report.kind === 'modus') {
        const json = JSON.parse(await file.text());
        if (json.format === 'modus-vtuber-3d') {
          if (typeof json.dataUrl !== 'string' || !json.dataUrl.startsWith('data:')) throw new Error('The MODUS 3D avatar has no embedded model data.');
          const blob = await (await fetch(json.dataUrl)).blob();
          const innerName = String(json.fileName || 'modus-model.glb').slice(0, 80);
          const innerExt = (innerName.split('.').pop() || 'glb').toLowerCase();
          if (!['vrm', 'glb', 'gltf', 'fbx', 'obj'].includes(innerExt)) throw new Error(`The embedded model type .${innerExt} is not supported.`);
          const innerFile = new File([blob], innerName, { type: blob.type || 'application/octet-stream' });
          const kind: AvatarKind = innerExt === 'vrm' ? 'vrm' : 'gltf';
          const av = await uploadAndAddAvatar(innerFile, { kind, format: innerExt === 'vrm' ? 'VRM (MODUS 3D avatar)' : `${innerExt.toUpperCase()} (MODUS 3D avatar)`, sourceFormat: `modus3d-${innerExt}`, autoRig: innerExt !== 'vrm' && json.autoRig3d !== false });
          stopVrmaPlayback(); setProject((p) => ({ ...p, customAvatars: [...p.customAvatars, av], activeAvatarId: av.id })); setPoseOverride(null);
          setImportResult({ ok: true, title: 'MODUS 3D avatar imported', lines: [`Model: ${innerName} (${formatBytes(blob.size)})`, av.note || ''] });
          toast.success(`MODUS 3D avatar selected: ${av.name}`); return;
        }
        if (typeof json.imageData === 'string' && json.imageData.startsWith('data:image/')) {
          const blob = await (await fetch(json.imageData)).blob();
          const innerName = String(json.fileName || `${json.name || 'modus-avatar'}.png`).slice(0, 80);
          const innerFile = new File([blob], /\.(png|jpe?g|webp)$/i.test(innerName) ? innerName : 'modus-avatar.png', { type: blob.type || 'image/png' });
          const av = await uploadAndAddAvatar(innerFile, { kind: 'image', format: 'MODUS 2D image avatar', sourceFormat: 'modus2d-image', autoRig: false, sprite: json.sprite && Number(json.sprite.cols) > 0 ? { cols: clampNum(Number(json.sprite.cols), 1, 16), rows: clampNum(Number(json.sprite.rows), 1, 16), frames: clampNum(Number(json.sprite.frames) || 1, 1, 256), fps: clampNum(Number(json.sprite.fps) || 8, 1, 60) } : undefined });
          if (json.name) av.name = String(json.name).slice(0, 60);
          if (json.rig2d && Array.isArray(json.rig2d.landmarks) && json.rig2d.landmarks.length >= 8 && json.rig2d.bounds) av.rig2d = json.rig2d;
          else if (importAutoRig) { try { const img = await loadImageUrl(av.url || ''); const rep = await autoRig2DImage(img); av.rig2d = rep.rig; } catch { /* rig optional */ } }
          stopVrmaPlayback(); setProject((p) => ({ ...p, customAvatars: [...p.customAvatars, av], activeAvatarId: av.id })); setPoseOverride(null);
          setImportResult({ ok: true, title: 'MODUS 2D image avatar imported', lines: [`Sprite: ${av.sprite ? `${av.sprite.cols}×${av.sprite.rows}, ${av.sprite.fps} fps` : 'single frame'}`, av.rig2d ? '2D rig data loaded.' : 'No 2D rig. Run auto-rig on the image.'] });
          toast.success(`MODUS 2D avatar selected: ${av.name}`); return;
        }
        if (json.look && typeof json.look === 'object') {
          const look: Look = { ...defaultProject().look, ...json.look };
          const av: AvatarAsset = { id: uid('av'), name: String(json.name || 'MODUS 2D avatar').slice(0, 60), kind: '2d', format: 'MODUS 2D vector rig', sourceFormat: 'modus2d', look, note: 'Custom MODUS 2D avatar. Editable in Clothing & Customization.' };
          stopVrmaPlayback(); setProject((p) => ({ ...p, customAvatars: [...p.customAvatars, av], activeAvatarId: av.id, look: { ...look } })); setPoseOverride(null);
          setImportResult({ ok: true, title: 'MODUS 2D vector avatar imported', lines: ['Look, hair, outfit and colours loaded.', 'Edit it in Clothing & Customization or Expression Studio.'] });
          toast.success(`MODUS 2D avatar selected: ${av.name}`); return;
        }
        throw new Error('The MODUS avatar manifest has neither a 2D look nor image data.');
      }
      if (ext === 'vrma') throw new Error('VRMA is an animation, not an avatar.');
      let kind: AvatarKind; let format = report.format; let autoRig = importAutoRig; let sprite: AvatarAsset['sprite'] | undefined;
      if (report.kind === 'vrm') { kind = 'vrm'; autoRig = false; }
      else if (report.kind === 'gltf') { kind = 'gltf'; }
      else {
        kind = 'image';
        const cols = clampNum(Math.round(spriteCols), 1, 16), rows = clampNum(Math.round(spriteRows), 1, 16);
        if (cols * rows > 1) {
          sprite = { cols, rows, frames: clampNum(Math.round(spriteFrames || cols * rows), 1, cols * rows), fps: clampNum(spriteFps || 8, 1, 60) };
          format = `${report.format} sprite sheet`;
        }
      }
      const av = await uploadAndAddAvatar(file, { kind, format, sourceFormat: kind === 'image' ? (sprite ? 'sprite' : 'image') : ext, autoRig, sprite });
      stopVrmaPlayback(); setProject((p) => ({ ...p, customAvatars: [...p.customAvatars, av], activeAvatarId: av.id })); setPoseOverride(null);
      const lines = [av.note || '', ...(report.missing.length ? [`Missing or approximate: ${report.missing.join('; ')}`] : []), ...(report.suggestions || [])];
      setImportResult({ ok: true, title: `${report.format} imported as ${av.name}`, lines });
      toast.success(`${av.name} imported and selected${av.rig2d ? ' with 2D auto-rig' : av.autoRig3d ? ' with approximate 3D auto-rig' : ''}.`);
    } catch (e: any) {
      setImportError(e?.message || 'Import failed.');
      setImportResult({ ok: false, title: 'Import failed', lines: [e?.message || 'Import failed.'] });
      toast.error(e?.message || 'Import failed.');
    } finally { setImportBusy(false); }
  }
  async function runAutoRig2DForAvatar(avatarId: string) {
    const av = projectRef.current.customAvatars.find((a) => a.id === avatarId);
    if (!av || av.kind !== 'image') { toast.error('2D auto-rig needs an image avatar (PNG, JPG or WebP). Select one in Avatar Manager.'); return; }
    setImportBusy(true);
    try {
      const img = await loadImageUrl(av.url || `/api/assets/${av.assetId}/file`);
      const rep = await autoRig2DImage(img);
      setProject((p) => ({ ...p, customAvatars: p.customAvatars.map((a) => (a.id === avatarId ? { ...a, rig2d: rep.rig, note: rep.message } : a)) }));
      setImportResult({ ok: true, title: `2D auto-rig: ${av.name}`, lines: [rep.message, ...rep.warnings] });
      toast.success(rep.message);
    } catch (e: any) {
      setImportError(e?.message || '2D auto-rig failed.');
      toast.error(e?.message || '2D auto-rig failed.');
    } finally { setImportBusy(false); }
  }
  function setAutoRig3dForAvatar(avatarId: string, on: boolean) {
    setProject((p) => ({ ...p, customAvatars: p.customAvatars.map((a) => (a.id === avatarId ? { ...a, autoRig3d: on, note: on ? 'Auto-rig 3D requested: MODUS builds an approximate skeleton and weights from the mesh.' : 'Display model without a rig.' } : a)) }));
    toast.info(on ? 'Auto-rig 3D is on. The model reloads with a generated skeleton.' : 'Auto-rig 3D is off. The model reloads as a display model.');
  }
  async function exportModusAvatarFile() {
    try {
      const av = activeAvatarRef.current;
      if (av.kind === '2d' && av.look) {
        const data = { format: 'modus-vtuber-avatar', version: 1, kind: '2d', name: av.name, exportedAt: new Date().toISOString(), look: av.look };
        downloadText(`${av.name.replace(/[^a-z0-9_-]+/gi, '-') || 'modus-avatar'}.modus.json`, JSON.stringify(data, null, 2), 'application/json');
        toast.success('MODUS 2D avatar file downloaded.'); return;
      }
      if (!av.url) { toast.error('This avatar has no file to export.'); return; }
      const blob = await (await fetch(av.url)).blob();
      const limit = av.kind === 'image' ? 15 * 1024 * 1024 : 25 * 1024 * 1024;
      if (blob.size > limit) { toast.error(`The file is ${formatBytes(blob.size)}. MODUS avatar export is limited to ${formatBytes(limit)} to keep the JSON file small.`); return; }
      const dataUrl = await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result || '')); r.onerror = () => reject(new Error('File could not be encoded.')); r.readAsDataURL(blob); });
      if (av.kind === 'image') {
        const data = { format: 'modus-vtuber-avatar', version: 1, kind: 'image', name: av.name, fileName: av.fileName || 'avatar.png', exportedAt: new Date().toISOString(), imageData: dataUrl, sprite: av.sprite || null, rig2d: av.rig2d || null };
        downloadText(`${av.name.replace(/[^a-z0-9_-]+/gi, '-') || 'modus-avatar'}.modus.json`, JSON.stringify(data), 'application/json');
        toast.success('MODUS 2D image avatar file downloaded.'); return;
      }
      const data = { format: 'modus-vtuber-3d', version: 1, name: av.name, fileName: av.fileName || (av.kind === 'vrm' ? 'avatar.vrm' : 'avatar.glb'), exportedAt: new Date().toISOString(), autoRig3d: Boolean(av.autoRig3d), dataUrl };
      downloadText(`${av.name.replace(/[^a-z0-9_-]+/gi, '-') || 'modus-avatar'}.modus3d.json`, JSON.stringify(data), 'application/json');
      toast.success(`MODUS 3D avatar file downloaded (${formatBytes(blob.size)}).`);
    } catch (e: any) { toast.error(e?.message || 'Avatar export failed.'); }
  }

  // ---------- Desktop Avatar Mode window ----------
  async function openDesktopOverlay() {
    closeDesktopOverlay();
    const d = projectRef.current.desktop;
    const dpip = (window as any).documentPictureInPicture;
    try {
      if (d.overlayMode === 'pip' && dpip && typeof dpip.requestWindow === 'function') {
        const pip = await dpip.requestWindow({ width: 560, height: 360 });
        const pdoc = pip.document as Document;
        pdoc.documentElement.style.background = 'transparent'; pdoc.body.style.background = 'transparent'; pdoc.body.style.margin = '0'; pdoc.body.style.overflow = 'hidden';
        pdoc.title = 'MODUS Desktop Avatar';
        for (const node of Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))) {
          try { pdoc.head.appendChild(node.cloneNode(true)); } catch { /* skip inaccessible sheet */ }
        }
        const host = pdoc.createElement('div'); host.id = 'modus-desktop-pip';
        host.style.cssText = 'width:100vw;height:100vh;background:transparent;overflow:hidden;';
        pdoc.body.appendChild(host);
        pipWindowRef.current = pip;
        const root = createRoot(host); pipRootRef.current = root; root.render(<VtuberOutput />);
        pip.addEventListener('pagehide', () => { try { pipRootRef.current?.unmount(); } catch { /* ignore */ } pipRootRef.current = null; pipWindowRef.current = null; setDesktopOpen(false); });
        setDesktopOpen(true); publishOutputNowRef.current(true);
        toast.success('Desktop avatar opened in a Picture-in-Picture window. Keep the MODUS tab open.');
        return;
      }
      const w = window.open('/vtuber-output?desktop=1', 'modus-desktop-avatar', 'popup=yes,width=560,height=360');
      if (!w) { toast.error('The browser blocked the desktop avatar window. Allow pop-ups for this site or choose Picture-in-Picture.'); return; }
      pipWindowRef.current = w; setDesktopOpen(true); publishOutputNowRef.current(true);
      window.setTimeout(() => publishOutputNowRef.current(true), 350); window.setTimeout(() => publishOutputNowRef.current(true), 900);
      w.focus();
      toast.success('Desktop avatar window opened. The browser adds a frame to pop-up windows.');
    } catch (e: any) {
      toast.error(`Desktop avatar window could not open: ${e?.message || 'blocked by the browser'}`);
    }
  }
  function closeDesktopOverlay() {
    try { pipRootRef.current?.unmount(); } catch { /* ignore */ }
    pipRootRef.current = null;
    try { pipWindowRef.current?.close(); } catch { /* ignore */ }
    pipWindowRef.current = null;
    setDesktopOpen(false);
  }

  function simulateExternalTestFrame() {
    const example = {
      face: { yaw: 0.25, pitch: -0.08, roll: 0.05, eyeOpenL: 0.85, eyeOpenR: 0.85, smile: 0.7, mouthOpen: 0.3, gazeX: 0.2, gazeY: 0.1 },
      hands: { left: { fingers: [0.8, 0.95, 0.95, 0.9, 0.85], pinch: 0.05, gesture: 'open_palm', x: -0.45, y: 0.25, rotation: 10 }, right: { fingers: [0.1, 0.1, 0.1, 0.1, 0.1], pinch: 0.9, gesture: 'fist', x: 0.35, y: 0.1, rotation: -8 } },
      body: { visibility: 0.9, lean: 0.25, bodyYaw: 0.12, centerX: 0.15, armL: { raise: 115, spread: 0.2, bend: 35 }, armR: { raise: 30, spread: 0, bend: 20 }, legL: { lift: 0.1, bend: 0.2 }, legR: { lift: 0, bend: 0 } },
    };
    const parsed = parseExternalTrackingMessage(JSON.stringify(example));
    if (parsed.error) { toast.error(parsed.error); return; }
    const now = Date.now();
    const frame: TrackingFrame = { ts: now, face: parsed.frame.face ?? null, hands: parsed.frame.hands ?? { left: null, right: null }, body: parsed.frame.body ?? null };
    extFrameRef.current = frame;
    setExtMeta({ receivedAt: now, count: extMeta.count + 1, lastFields: parsed.fields, lastError: '' });
    setExtEvents((prev) => [{ at: now, text: 'Local test frame: ' + parsed.fields.join(', ') }, ...prev].slice(0, 8));
    liveFrameRef.current = frame; setLiveSnap({ face: frame.face, hands: frame.hands, body: frame.body, ts: now });
    toast.success(`Test tracking frame applied (${parsed.fields.join(', ')}). Enable External Tracking to keep it live.`);
  }

  function panelImporter() {
    const av = activeAvatar;
    const customActive = project.customAvatars.some((a) => a.id === av.id);
    const isImage = av.kind === 'image';
    const isGeneric3d = av.kind === 'gltf';
    const rows: { name: string; status: 'ok' | 'partial' | 'no'; detail: string }[] = [
      { name: 'VRM 1.0 / VRoid VRM exports', status: 'ok', detail: 'Humanoid, expressions, look-at, spring bones and VRMA. Tested with the bundled pixiv VRM 1.0 sample.' },
      { name: 'VRM 0.x', status: 'partial', detail: 'Supported by the @pixiv/three-vrm loader with rotateVRM0 conversion. Not tested with a VRM 0.x sample in this build.' },
      { name: 'glTF 2.0 / GLB / Blender glTF export', status: 'ok', detail: 'Loads with Three.js GLTFLoader. Unrigged models can use Auto-rig 3D.' },
      { name: 'FBX / Blender FBX export', status: 'ok', detail: 'Loads meshes with Three.js FBXLoader. Embedded materials may need fallback shading. Auto-rig 3D is approximate.' },
      { name: 'OBJ / Blender OBJ export', status: 'ok', detail: 'Loads vertices, faces and normals with Three.js OBJLoader. MTL textures are not uploaded. Auto-rig 3D is approximate.' },
      { name: 'PNG / JPG / WebP avatars', status: 'ok', detail: 'Image avatar with optional 2D silhouette auto-rig (mesh warp), sprites and sprite sheets.' },
      { name: 'Animated sprite sheets', status: 'ok', detail: 'Set columns, rows, frame count and fps before import. Frames play from the sheet.' },
      { name: 'VRMA animation', status: 'ok', detail: 'VRM Animation 1.0; retargets to an active VRM. Imported in this workspace or Animation Studio.' },
      { name: 'MODUS 2D / 3D avatar files', status: 'ok', detail: 'JSON manifests. 2D stores the look or embedded PNG + rig + sprite. 3D stores an embedded VRM/glTF/GLB/FBX/OBJ data URL.' },
      { name: 'Live2D Cubism / VTube Studio models', status: 'no', detail: 'Not supported. Cubism Core is proprietary and not bundled. The importer explains this and suggests PNG layers or VRM.' },
      { name: 'PSD layered characters', status: 'no', detail: 'Not implemented. No PSD layer decoder is bundled. Export PNG layers.' },
      { name: 'BVH motion capture / VRoid native project', status: 'no', detail: 'BVH is recognized but not retargeted. Native .vroid project files are not VRM; export VRM from VRoid Studio.' },
    ];
    return (
      <>
        <VtSection title="Dedicated model importer" hint="Choose a file. MODUS checks its signature and structure first, lists missing parts, then imports with automatic setup.">
          <div className="vt-upload-row">
            <label className={cx('btn btn-primary', importBusy && 'is-disabled')}>
              {importBusy ? <Spinner size={14} /> : <UploadCloud size={14} />}{importBusy ? 'Checking file…' : 'Choose model, image or animation'}
              <input type="file" data-testid="importer-file" accept=".vrm,.glb,.gltf,.fbx,.obj,.vrma,.png,.jpg,.jpeg,.webp,.psd,.bvh,.moc3,.moc,.json,.model3.json,.live2d,model/gltf-binary,model/gltf+json,image/png,image/jpeg,image/webp,application/json" hidden disabled={importBusy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void inspectImportFile(f); e.target.value = ''; }} />
            </label>
            <button type="button" className="btn" onClick={() => { setImportReport(null); setImportFile(null); setImportResult(null); setImportError(''); }}><X size={14} />Clear report</button>
          </div>
          <div className="vt-grid-2">
            <VtText label="Sprite columns" value={String(spriteCols)} onChange={(v) => setSpriteCols(clampNum(Math.round(Number(v) || 1), 1, 16))} placeholder="1" />
            <VtText label="Sprite rows" value={String(spriteRows)} onChange={(v) => setSpriteRows(clampNum(Math.round(Number(v) || 1), 1, 16))} placeholder="1" />
            <VtText label="Sprite frame count" value={String(spriteFrames)} onChange={(v) => setSpriteFrames(clampNum(Math.round(Number(v) || 1), 1, 256))} placeholder="cols × rows" />
            <VtText label="Sprite frame rate" value={String(spriteFps)} onChange={(v) => setSpriteFps(clampNum(Math.round(Number(v) || 8), 1, 60))} placeholder="8" />
          </div>
          <Toggle checked={importAutoRig} onChange={setImportAutoRig} label="Run automatic setup on import" hint="2D silhouette mesh rig for images; approximate humanoid skeleton and weights for unrigged FBX/OBJ/glTF." />
          <InfoNote tone="neutral">Sprite options apply only to image files. Leave columns and rows at 1 for a single PNG. A sheet with columns × rows greater than 1 plays as an animated sprite character using the frame count and frame rate.</InfoNote>
        </VtSection>

        {importReport && (
          <VtSection title="Import check" hint={`${importReport.fileName} · ${formatBytes(importFile?.size || 0)}`}>
            <div className="vt-result-row">
              <Badge tone={importReport.supported ? 'green' : 'red'} dot>{importReport.supported ? 'Ready to import' : 'Not supported'}</Badge>
              <Badge tone="blue">{importReport.format}</Badge>
            </div>
            <p className="vt-avatar-note">{importReport.summary}</p>
            <div className="vt-check-list">
              {importReport.checks.map((c, i) => (
                <div key={i} className={cx('vt-check-row', c.ok ? 'is-ok' : 'is-missing')}>{c.ok ? <Check size={13} /> : <AlertTriangle size={13} />}<span><strong>{c.label}</strong> — {c.detail}</span></div>
              ))}
            </div>
            {importReport.missing.length > 0 && <InfoNote tone="amber"><strong>Missing or approximate components:</strong> {importReport.missing.join(' · ')}</InfoNote>}
            {importReport.suggestions.length > 0 && <div className="vt-field-label">Automatic setup suggestions</div>}
            {importReport.suggestions.map((s, i) => <div key={i} className="vt-mono-line">• {s}</div>)}
            {!importReport.supported && <InfoNote tone="red"><strong>{importReport.format} cannot be imported:</strong> {importReport.reason || importReport.summary}</InfoNote>}
            <div className="vt-btn-row">
              <button type="button" className="btn btn-primary" disabled={!importReport.supported || importBusy || !importFile} onClick={() => { if (importFile && importReport) void importInspectedFile(importFile, importReport); }}>{importBusy ? <Spinner size={14} /> : <Wand2 size={14} />}{importReport.kind === 'vrma' ? 'Import animation' : 'Import with automatic setup'}</button>
            </div>
          </VtSection>
        )}
        {importError && <InfoNote tone="red"><strong>Importer:</strong> {importError}</InfoNote>}
        {importResult && (
          <VtSection title={importResult.title}>
            <InfoNote tone={importResult.ok ? 'green' : 'red'}>{importResult.ok ? 'Import completed.' : 'Import did not complete.'}</InfoNote>
            {importResult.lines.filter(Boolean).map((line, i) => <div key={i} className={cx('vt-log-line', !importResult.ok && 'is-error')}><span>{line}</span></div>)}
          </VtSection>
        )}

        <VtSection title="Automatic rigging" hint="Automatic rigging creates what it can from geometry and marks the rest as approximate or missing. It never claims a perfect rig for arbitrary artwork.">
          <div className="vt-kv-list">
            <div><span>Active avatar</span><strong>{av.name} · {av.format}</strong></div>
            <div><span>3D type</span><strong>{av.kind === 'vrm' ? 'VRM humanoid rig' : isGeneric3d ? (av.autoRig3d ? 'MODUS approximate auto-rig' : 'No humanoid rig') : 'Not 3D'}</strong></div>
            <div><span>2D rig</span><strong>{av.rig2d ? `Silhouette landmarks + 6×8 mesh warp · ${Math.round(av.rig2d.confidence * 100)}% confidence` : isImage ? 'No 2D rig yet' : 'Not applicable'}</strong></div>
            <div><span>Sprite animation</span><strong>{av.sprite ? `${av.sprite.cols}×${av.sprite.rows} · ${av.sprite.frames} frames · ${av.sprite.fps} fps` : 'Single frame'}</strong></div>
          </div>
          <div className="vt-btn-row">
            {isImage && <button type="button" className="btn btn-primary" disabled={!customActive || importBusy} onClick={() => void runAutoRig2DForAvatar(av.id)} title={customActive ? 'Analyze the alpha silhouette and generate a 2D rig' : 'Built-in vector rigs already have a full rig. Select an imported image.'}><ScanFace size={14} />Run 2D auto-rig on active image</button>}
            {isImage && av.rig2d && customActive && <button type="button" className="btn" onClick={() => setProject((p) => ({ ...p, customAvatars: p.customAvatars.map((a) => (a.id === av.id ? { ...a, rig2d: a.rig2d ? { ...a.rig2d, meshWarp: !a.rig2d.meshWarp } : undefined } : a)) }))}><Blend size={14} />{av.rig2d.meshWarp ? 'Turn mesh warp off' : 'Turn mesh warp on'}</button>}
            {isGeneric3d && customActive && <button type="button" className={cx('btn', av.autoRig3d && 'btn-primary')} onClick={() => setAutoRig3dForAvatar(av.id, !av.autoRig3d)}><Wrench size={14} />{av.autoRig3d ? 'Auto-rig 3D is ON · turn off' : 'Auto-rig 3D: generate skeleton'}</button>}
          </div>
          <InfoNote tone="amber" icon={<AlertTriangle size={15} />}>Automatic rig limits: 2D auto-rig reads the alpha silhouette and places fixed humanoid proportions. It cannot separate overlapping arms from a flat image. 3D auto-rig builds a humanoid bone list, 33 joint positions, finger stubs, hierarchy, rotation axes and distance-based skin weights. It does not generate facial blendshapes, tongue controls, lip rigs or exact IK constraints. Non-human, T-pose or heavily clothed meshes may bend badly. Check the motion, then use a VRM model with an authored rig or fix joints in your modelling tool. A full manual 3D bone editor and weight-paint brush are not included in this build.</InfoNote>
        </VtSection>

        <VtSection title="Save as MODUS avatar file" hint="Export the active avatar as a portable MODUS JSON manifest, or import one above.">
          <div className="vt-btn-row">
            <button type="button" className="btn" onClick={() => { void exportModusAvatarFile(); }}><Download size={14} />Export active avatar as MODUS file</button>
          </div>
          <div className="vt-muted">2D vector avatars store look, hair, outfit and colours. Image avatars store the PNG data, sprite sheet settings and 2D rig landmarks. 3D avatars store the model data URL. Size limits: 15 MB for images and 25 MB for 3D models.</div>
        </VtSection>

        <VtSection title="Format & SDK status" hint="Only formats with a real loader are marked supported. SDK and license notes apply to every format.">
          <div className="vt-int-list">
            {rows.map((r) => (
              <div key={r.name} className="vt-int-row">
                <Badge tone={r.status === 'ok' ? 'green' : r.status === 'partial' ? 'amber' : 'red'}>{r.status === 'ok' ? 'Supported' : r.status === 'partial' ? 'Limited / untested' : 'Not supported'}</Badge>
                <div><strong>{r.name}</strong><p>{r.detail}</p></div>
              </div>
            ))}
          </div>
          <InfoNote tone="neutral"><strong>SDKs and licensing:</strong> VRM loading and VRMA use @pixiv/three-vrm and @pixiv/three-vrm-animation (MIT). The bundled VRM sample follows the VRM Public License 1.0. Three.js GLTFLoader, FBXLoader and OBJLoader are MIT. Always follow the license and usage terms attached to each avatar, VRMA clip, FBX, OBJ or glTF file you import. Live2D Cubism Core is a separate proprietary SDK with its own license and is not bundled. PSD decoding and BVH retargeting are not bundled.</InfoNote>
        </VtSection>
      </>
    );
  }

  function panelMixer() {
    const m = project.motion;
    const poseEffective = m.poseEnabled && m.systems.pose.enabled && m.systems.pose.blend > 0;
    const animEffective = m.animationEnabled && m.systems.animation.enabled && m.systems.animation.blend > 0;
    const animWeight = animationLayerWeight(m, poseEffective);
    const groups: ('Tracking' | 'Overlay' | 'Physics')[] = ['Tracking', 'Overlay', 'Physics'];
    return (
      <>
        <VtSection title="Motion priority mixer" hint="Choose which system controls each part of the avatar. Every switch, priority, sensitivity, smoothing and blend value changes the real render path.">
          <div className="vt-btn-row">
            <button type="button" className={cx('btn', poseEffective && 'btn-primary')} onClick={() => { setMotion({ poseEnabled: !m.poseEnabled }); toast.info(!m.poseEnabled ? 'Pose system enabled.' : 'Pose system disabled. Live tracking controls arms and legs.'); }}>{poseEffective ? <><Check size={14} />Pose: ON</> : <><Play size={14} />Enable pose</>}</button>
            <button type="button" className={cx('btn', animEffective && 'btn-primary')} onClick={() => { if (animEffective && vrmaState) stopVrmaPlayback(); setMotion({ animationEnabled: !m.animationEnabled }); toast.info(!m.animationEnabled ? 'Animation system enabled.' : 'Animation system disabled. Procedural and VRMA playback stopped.'); }}>{animEffective ? <><Check size={14} />Animation: ON</> : <><Play size={14} />Enable animation</>}</button>
          </div>
          <div className="vt-kv-list">
            <div><span>Pose system</span><strong>{poseEffective ? 'Active' : 'Off (neutral pose + live tracking)'}</strong></div>
            <div><span>Animation system</span><strong>{animEffective ? 'Active' : 'Off (no animation offsets)'}</strong></div>
            <div><span>Animation layer weight</span><strong>{Math.round(animWeight * 100)}% · priority {m.systems.animation.priority} vs pose {m.systems.pose.priority}</strong></div>
            <div><span>Arm control now</span><strong>{m.systems.arms.enabled && !(poseEffective && m.systems.pose.priority >= m.systems.arms.priority) ? 'Live arm tracking' : poseEffective ? 'Pose system' : 'Neutral pose'}</strong></div>
          </div>
        </VtSection>
        {groups.map((group) => (
          <VtSection key={group} title={group === 'Tracking' ? 'Tracking systems' : group === 'Overlay' ? 'Pose & animation' : 'Physics'} hint={group === 'Tracking' ? 'Switches disable the matching live channels. Priority decides pose vs tracking conflicts. Smoothing adds extra low-pass filtering.' : group === 'Overlay' ? 'Pose overrides arms when its priority is at least the arm tracking priority. Animation is layered over the pose by priority and blend.' : 'Physics controls hair, tail, clothing and spring bones.'}>
            {MOTION_SYSTEM_META.filter((s) => s.group === group).map((sys) => {
              const cfg = m.systems[sys.key];
              return (
                <div key={sys.key} className={cx('vt-equipped-card', !cfg.enabled && 'is-hidden')} data-testid={`mixer-${sys.key}`}>
                  <div className="vt-equipped-head">
                    <Toggle checked={cfg.enabled} onChange={(v) => setMotionSystem(sys.key, { enabled: v })} label={sys.label} />
                    <span className="vt-muted">priority {cfg.priority}</span>
                  </div>
                  <p className="vt-avatar-note">{sys.hint}</p>
                  <VtRange label="Priority" value={cfg.priority} min={0} max={100} step={1} onChange={(v) => setMotionSystem(sys.key, { priority: v })} hint="Higher wins when two systems control the same body part." />
                  <div className="vt-grid-2">
                    <VtRange label="Sensitivity" value={cfg.sensitivity} min={0.4} max={1.8} step={0.05} onChange={(v) => setMotionSystem(sys.key, { sensitivity: v })} />
                    <VtRange label="Blend" value={cfg.blend} min={0} max={100} step={5} suffix="%" onChange={(v) => setMotionSystem(sys.key, { blend: v })} />
                    {sys.key !== 'pose' && <VtRange label="Smoothing" value={cfg.smoothing} min={0} max={0.9} step={0.02} onChange={(v) => setMotionSystem(sys.key, { smoothing: v })} />}
                  </div>
                </div>
              );
            })}
          </VtSection>
        ))}
        <VtSection title="How conflicts are resolved">
          <InfoNote tone="neutral">Face, eye, mouth and head switches mask the matching live face channels. Hand and finger switches mask hand tracking and finger curl. Arm, leg and full-body switches mask landmark channels before the 2D or 3D renderer. Pose wins arm control when Pose is on and its priority is at least the Arm tracking priority; turn Pose off or lower its priority to let live tracking drive arms. The animation layer uses: intensity × blend × min(1.4, animation priority ÷ pose priority). When the animation switch is off, no procedural or VRMA offsets are applied. Sensitivity, blend and smoothing apply per system at the render gate.</InfoNote>
          <button type="button" className="btn btn-sm" onClick={() => { setMotion(JSON.parse(JSON.stringify(DEFAULT_MOTION))); toast.info('Motion mixer reset to defaults.'); }}><RotateCcw size={13} />Reset mixer defaults</button>
        </VtSection>
      </>
    );
  }

  function panelExternal() {
    const ex = project.external;
    const statusTone = extStatus === 'connected' ? 'green' : extStatus === 'connecting' ? 'amber' : extStatus === 'error' ? 'red' : 'neutral';
    const rows: { name: string; status: 'ok' | 'partial' | 'no'; detail: string }[] = [
      { name: 'WebSocket JSON tracking input', status: 'ok', detail: 'Implemented in this build: connects to a ws:// or wss:// address, validates JSON frames and maps face, hands and body into the avatar rig. Use a bridge app to convert other protocols to this schema.' },
      { name: 'VMC Protocol (VMC4F / VSeeFace)', status: 'no', detail: 'Not implemented. No VMC OSC parser or receiver is bundled.' },
      { name: 'OSC over UDP', status: 'no', detail: 'Not implemented. Browsers cannot open raw UDP sockets. A local bridge that forwards OSC to the WebSocket JSON input is required.' },
      { name: 'OpenSeeFace', status: 'no', detail: 'Not implemented. OpenSeeFace sends UDP tracking data; no bridge is bundled.' },
      { name: 'iFacialMocap', status: 'no', detail: 'Not implemented. No iFacialMocap receiver is bundled.' },
      { name: 'VTube Studio API', status: 'no', detail: 'Not implemented. MODUS neither controls VTube Studio nor accepts its API stream.' },
      { name: 'OpenXR / SteamVR trackers / IMU trackers', status: 'no', detail: 'Unavailable in a browser page. A native helper is required.' },
      { name: 'Multi-camera fusion', status: 'no', detail: 'Not implemented. One webcam plus one WebSocket source can be combined, but frames are not fused into a 3D solve.' },
    ];
    return (
      <>
        <VtSection title="External tracking connection" hint="Connect a compatible WebSocket tracking sender. Only the WebSocket JSON input below is implemented; no other protocol is claimed.">
          <VtText label="WebSocket address" value={ex.url} onChange={(v) => setExternal({ url: v })} placeholder="ws://127.0.0.1:8765/tracking" />
          <div className="vt-btn-row">
            <button type="button" className="btn btn-primary" onClick={() => { if (!ex.url.trim()) { toast.error('Enter a WebSocket address first, for example ws://127.0.0.1:8765/tracking.'); return; } if (!ex.enabled) setExternal({ enabled: true }); else extClientRef.current?.connect(ex.url); }}><Wifi size={14} />Connect</button>
            <button type="button" className="btn btn-danger" disabled={!ex.enabled && extStatus === 'off'} onClick={() => { setExternal({ enabled: false }); extClientRef.current?.disconnect(); extFrameRef.current = null; setExtMessage('Disconnected.'); }}><WifiOff size={14} />Disconnect</button>
            <Toggle checked={ex.enabled} onChange={(v) => setExternal({ enabled: v })} label="Use external tracking" hint="Connects when on. No data leaves this computer unless the sender is remote." />
          </div>
          <div className="vt-result-row"><Badge tone={statusTone as any} dot>{extStatus === 'off' ? 'Disconnected' : extStatus === 'connecting' ? 'Connecting…' : extStatus === 'connected' ? 'Connected' : 'Connection error'}</Badge><span className="vt-muted">{extMessage}</span></div>
          <div className="vt-kv-list">
            <div><span>Frames received</span><strong>{extMeta.count}</strong></div>
            <div><span>Last fields</span><strong>{extMeta.lastFields.join(', ') || 'none yet'}</strong></div>
            <div><span>Last frame</span><strong>{extMeta.receivedAt ? new Date(extMeta.receivedAt).toLocaleTimeString() : '—'}</strong></div>
            <div><span>Last error</span><strong>{extMeta.lastError || 'none'}</strong></div>
          </div>
          <div className="vt-btn-row">
            <button type="button" className="btn btn-sm" onClick={simulateExternalTestFrame}><Zap size={13} />Apply local test frame</button>
          </div>
          <InfoNote tone="neutral">The local test frame runs the same parser and mapping without a network sender. It proves the avatar mapping only; it does not test a socket. Connect a sender to test the full path.</InfoNote>
        </VtSection>

        <VtSection title="Input mapping & source priority" hint="Pick which incoming trackers are used and whether they replace or fill webcam data.">
          <div className="vt-grid-3">
            <Toggle checked={ex.mapFace} onChange={(v) => setExternal({ mapFace: v })} label="Map face" hint="Face, eyes, mouth, brows." />
            <Toggle checked={ex.mapHands} onChange={(v) => setExternal({ mapHands: v })} label="Map hands" hint="Fingers, pinch, gesture names." />
            <Toggle checked={ex.mapBody} onChange={(v) => setExternal({ mapBody: v })} label="Map body" hint="Lean, arms, legs, pose points." />
          </div>
          <VtSelect label="Source priority" value={ex.priority} onChange={(v) => setExternal({ priority: v })} options={[{ value: 'external-first', label: 'External first — replace webcam data for mapped trackers' }, { value: 'webcam-first', label: 'Webcam first — external data only fills missing trackers' }]} hint="A frame older than 1.2 s is ignored." />
          <InfoNote tone="neutral">With the camera off, a mapped external frame directly drives the 2D rig, VRM or auto-rigged 3D model. With the camera on, priority decides the conflict per tracker. Incoming messages may contain any subset of face, hands and body; missing parts keep their previous values. The mixer, poses and animations apply after merging.</InfoNote>
        </VtSection>

        <VtSection title="Expected JSON schema" hint="Send one JSON object per WebSocket message. Unknown fields are ignored and numbers are clamped to safe ranges.">
          <pre className="vt-code">{EXTERNAL_SCHEMA_EXAMPLE}</pre>
          <div className="vt-muted">Face accepts yaw, pitch, roll, x, y, eyeOpenL, eyeOpenR, smile, mouthOpen, mouthWide, mouthRound, browUp, browDown, cheekPuff, gazeX, gazeY and confidence. Hands accept left and right objects with fingers[5] (0 curled .. 1 extended), pinch, gesture, x, y, rotation, size, confidence and landmarks. Body accepts visibility, lean, bodyYaw, shoulderTilt, centerX, centerY, scale, armL/R with raise and bend, legL/R with lift and bend, and 33 pose points.</div>
        </VtSection>

        <VtSection title="Connection events">
          {extEvents.length === 0 ? <div className="vt-empty-mini">No connection events yet.</div> : <div className="vt-log-list">{extEvents.map((ev, i) => <div key={i} className="vt-log-line"><span className="mono">{new Date(ev.at).toLocaleTimeString()}</span><span>{ev.text}</span></div>)}</div>}
        </VtSection>

        <VtSection title="Protocol support status" hint="Only tested, implemented features are marked supported.">
          <div className="vt-int-list">
            {rows.map((r) => (
              <div key={r.name} className="vt-int-row">
                <Badge tone={r.status === 'ok' ? 'green' : r.status === 'partial' ? 'amber' : 'red'}>{r.status === 'ok' ? 'Supported & implemented' : r.status === 'partial' ? 'Limited' : 'Not included'}</Badge>
                <div><strong>{r.name}</strong><p>{r.detail}</p></div>
              </div>
            ))}
          </div>
        </VtSection>
      </>
    );
  }

  function panelDesktop() {
    const d = project.desktop;
    const dpip = typeof window !== 'undefined' && 'documentPictureInPicture' in window;
    const gp = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function';
    return (
      <>
        <VtSection title="Desktop Avatar Mode" hint="Make the avatar react to typing, mouse movement, clicks and controller input, and open a small desktop window where the browser supports it.">
          <Toggle checked={d.enabled} onChange={(v) => { setDesktop({ enabled: v }); if (v) toast.info('Desktop Avatar Mode enabled. Type, move the mouse, click or use a controller while this MODUS tab is focused.'); }} label={d.enabled ? 'Desktop Avatar Mode: ON' : 'Desktop Avatar Mode: OFF'} hint="When on, keyboard, pointer and gamepad activity drive real avatar reactions." />
          <div className="vt-btn-row">
            <button type="button" className="btn btn-primary" onClick={() => { void openDesktopOverlay(); }}><PictureInPicture2 size={14} />Open desktop avatar window</button>
            <button type="button" className="btn" disabled={!desktopOpen} onClick={closeDesktopOverlay}><X size={14} />Close desktop window</button>
            <Badge tone={desktopOpen ? 'green' : 'neutral'} dot>{desktopOpen ? 'Desktop window open' : 'Desktop window closed'}</Badge>
          </div>
          <div className="vt-grid-2">
            <VtSelect label="Window mode" value={d.overlayMode} onChange={(v) => setDesktop({ overlayMode: v })} options={[{ value: 'pip', label: 'Picture-in-Picture (always on top where supported)' }, { value: 'popup', label: 'Small pop-up window (browser frame stays)' }]} hint={dpip ? 'Document Picture-in-Picture is available in this browser.' : 'Document Picture-in-Picture is not available here. The pop-up fallback opens a normal framed window.'} />
            <VtSelect label="Output background" value={d.background} onChange={(v) => setDesktop({ background: v })} options={[{ value: 'transparent', label: 'Transparent' }, { value: 'green', label: 'Green screen' }, { value: 'scene', label: 'Scene background' }]} />
          </div>
          <InfoNote tone={dpip ? 'green' : 'amber'}>
            {dpip ? 'This browser supports Document Picture-in-Picture. The desktop avatar opens as a small always-on-top window without browser tabs. You can move it over other apps. The window stays open while the MODUS studio tab is open.' : 'This browser does not support Document Picture-in-Picture. The fallback is a small pop-up window with a browser frame. It is not borderless and not always on top.'}
          </InfoNote>
          <InfoNote tone="neutral">Browser limits: a web page cannot make a truly borderless click-through overlay or capture keyboard and mouse events from other applications. Desktop-wide reactions need a native helper. Transparency and always-on-top behavior depend on the browser and operating system. Use “Output window” with OBS browser source or window capture for streams.</InfoNote>
        </VtSection>

        <VtSection title="Desktop activity reactions" hint="Each reaction changes the real avatar for the duration of the activity.">
          <div className="vt-grid-2">
            <Toggle checked={d.typingReaction} onChange={(v) => setDesktop({ typingReaction: v })} label="Keyboard typing reaction" hint="Typing opens the mouth, nods the head and plays the typing animation." />
            <Toggle checked={d.mouseReaction} onChange={(v) => setDesktop({ mouseReaction: v })} label="Mouse movement reaction" hint="The avatar looks toward the pointer on the stage." />
            <Toggle checked={d.clickReaction} onChange={(v) => setDesktop({ clickReaction: v })} label="Mouse click reaction" hint="A click makes the avatar bounce and change expression." />
            <Toggle checked={d.controllerReaction} onChange={(v) => setDesktop({ controllerReaction: v })} label="Controller input reaction" hint="Gamepad left stick tilts and body leans; buttons trigger a reaction." />
            <Toggle checked={d.idleAnimation} onChange={(v) => { setDesktop({ idleAnimation: v }); if (v) applyAction({ type: 'animation', value: 'anim-idle' }, 'Desktop Avatar Mode'); }} label="Return to idle animation" hint="After typing stops, switch back to the idle animation." />
          </div>
          <div className="vt-grid-2">
            <VtSelect label="Typing animation" value={d.typingAnimationId} onChange={(v) => setDesktop({ typingAnimationId: v })} options={allAnimations.map((a) => ({ value: a.id, label: a.name }))} hint="Plays when a typing burst starts." />
            <VtSelect label="Click expression" value={d.clickExpressionId} onChange={(v) => setDesktop({ clickExpressionId: v })} options={allExpressions.map((e) => ({ value: e.id, label: e.name }))} hint="Applied when a click is detected." />
          </div>
          <div className="vt-kv-list">
            <div><span>Picture-in-Picture</span><strong>{dpip ? 'Supported by this browser' : 'Not supported — pop-up fallback'}</strong></div>
            <div><span>Gamepad API</span><strong>{gp ? 'Available — connect a controller and press a button' : 'Not available'}</strong></div>
            <div><span>Custom keyboard shortcuts</span><strong>{project.hotkeys.filter((h) => h.enabled && h.key).length} studio hotkeys apply while the studio tab is focused</strong></div>
          </div>
        </VtSection>

        <VtSection title="Activity log">
          {desktopLog.length === 0 ? <div className="vt-empty-mini">No desktop reactions yet. Turn the mode on, then type, click or move the pointer over the studio window.</div> : <div className="vt-log-list">{desktopLog.map((l, i) => <div key={i} className="vt-log-line"><span>{l}</span></div>)}</div>}
          <div className="vt-btn-row"><button type="button" className="btn btn-sm" onClick={() => setDesktopLog([])}><Trash2 size={13} />Clear log</button></div>
        </VtSection>
      </>
    );
  }

  function renderWorkspace() {
    switch (activeWs.id) {
      case 'simple': return panelSimple();
      case 'live': return panelLive();
      case 'face': return panelFace();
      case 'hands': return panelHands();
      case 'mocap': return panelMocap();
      case 'advanced': return panelAdvanced();
      case 'mixer': return panelMixer();
      case 'external': return panelExternal();
      case 'importer': return panelImporter();
      case 'rigging': return panelRigging();
      case 'studio2d': return panelStudio2d();
      case 'studio3d': return panelStudio3d();
      case 'avatars': return panelAvatars();
      case 'model': return panelModel();
      case 'expressions': return panelExpressions();
      case 'poses': return panelPoses();
      case 'accessories': return panelAccessories();
      case 'wardrobe': return panelWardrobe();
      case 'emotes': return panelEmotes();
      case 'animation': return panelAnimation();
      case 'recording': return panelRecording();
      case 'editing': return panelEditing();
      case 'physics': return panelPhysics();
      case 'scene': return panelScene();
      case 'camera': return panelCamera();
      case 'desktop': return panelDesktop();
      case 'drawing': return panelDrawing();
      case 'interaction': return panelInteraction();
      case 'inputs': return panelInputs();
      case 'virtualcam': return panelVirtualCam();
      case 'output': return panelOutput();
      case 'assistant': return panelAssistant();
      case 'plugins': return panelPlugins();
      default: return panelLive();
    }
  }

  function panelSimple() {
    return (
      <>
        <VtSection title="Simple start" hint="Pick an avatar, start tracking, choose a look and open the output.">
          <VtSelect label="Avatar" value={activeAvatar.id} onChange={(id) => selectAvatar(id)} options={avatars.map((a) => ({ value: a.id, label: `${a.name} · ${a.kind === '2d' ? '2D vector' : a.kind === 'vrm' ? 'VRM 3D' : a.kind === 'gltf' ? `${(a.sourceFormat || 'gltf').toUpperCase()} 3D` : 'Image'}` }))} />
          <div className="vt-btn-row">
            {camState === 'on' ? <button type="button" className="btn btn-danger" onClick={() => stopCameraRef.current()}><Square size={14} />Stop tracking</button> : <button type="button" className="btn btn-primary" onClick={() => { void startCameraRef.current(); }} disabled={camState === 'starting'}>{camState === 'starting' ? <Spinner size={14} /> : <Video size={14} />}Start tracking</button>}
            <button type="button" className="btn" onClick={() => setWorkspace('advanced')}><SlidersHorizontal size={14} />Calibration &amp; tracking</button>
          </div>
          <div className="vt-result-row">
            <Badge tone={camState === 'on' ? 'green' : 'neutral'} dot>{camState === 'on' ? 'Tracking on' : camState === 'starting' ? 'Starting…' : 'Camera off'}</Badge>
            <span className="vt-muted">{camState === 'on' ? `${trackStats.fps} fps · face ${liveSnap.face?.detected ? 'yes' : 'no'} · hands ${(liveSnap.hands.left ? 1 : 0) + (liveSnap.hands.right ? 1 : 0)} · body ${liveSnap.body?.detected ? 'yes' : 'no'}` : 'The camera starts only when you press Start tracking.'}</span>
          </div>
        </VtSection>
        <VtSection title="Expression quick picks">
          <div className="vt-quick-grid">
            {[['neutral', 'Neutral'], ['happy', 'Happy'], ['surprised', 'Surprised'], ['angry', 'Angry'], ['laughing', 'Laughing'], ['sleepy', 'Sleepy']].map(([id, label]) => (
              <button key={id} type="button" className="chip" onClick={() => applyAction({ type: 'expression', value: id }, 'Simple mode')}>{label}</button>
            ))}
            <button type="button" className="chip" onClick={() => applyAction({ type: 'pose', value: 'social-wave' }, 'Simple mode')}>Wave pose</button>
            <button type="button" className="chip" onClick={() => applyAction({ type: 'animation', value: 'anim-dance' }, 'Simple mode')}>Dance</button>
          </div>
        </VtSection>
        <VtSection title="Output">
          <div className="vt-btn-row">
            <button type="button" className="btn btn-primary" onClick={openOutputWindow}><ExternalLink size={14} />Open output window</button>
            {desktopOpen ? <button type="button" className="btn" onClick={closeDesktopOverlay}><X size={14} />Close desktop avatar</button> : <button type="button" className="btn" onClick={() => { void openDesktopOverlay(); }}><PictureInPicture2 size={14} />Open desktop avatar</button>}
          </div>
          <div className="vt-muted">The output window opens in this browser and shows the avatar with your background, pose and expression choices.</div>
        </VtSection>
        <VtSection title="More control">
          <div className="vt-quick-grid">
            <button type="button" className="chip" onClick={() => setWorkspace('rigging')}>Rigging Studio</button>
            <button type="button" className="chip" onClick={() => setWorkspace('emotes')}>Emote Studio</button>
            <button type="button" className="chip" onClick={() => setWorkspace('drawing')}>Drawing VTuber</button>
            <button type="button" className="chip" onClick={() => setWorkspace('plugins')}>Integrations</button>
          </div>
          <InfoNote tone="neutral">Simple mode shows only Simple Start, Avatar Manager, Model Importer, Broadcast Output and the Assistant. Switch to Advanced, Creator or Pro MoCap at the top of the workspace list to show every workspace. No settings are lost when you switch.</InfoNote>
        </VtSection>
      </>
    );
  }

  function panelFace() {
    const s = project.tracking;
    const lip = project.audioLip;
    return (
      <>
        <VtSection title="Webcam face tracking" hint="MediaPipe Face Landmarker drives head rotation, gaze, eyes, brows and mouth.">
          <div className="vt-grid-2">
            <Toggle checked={s.faceEnabled} onChange={(v) => setTracking({ faceEnabled: v })} label="Face tracking" hint="Runs the local face model while the camera is on." />
            <Toggle checked={project.expressionAuto} onChange={(v) => setProject((p) => ({ ...p, expressionAuto: v }))} label="Auto expression from face" hint="Infers a preset from smile, brows and eye openness." />
          </div>
          <VtRange label="Face sensitivity" value={s.faceSensitivity} min={0.4} max={1.8} step={0.05} onChange={(v) => setTracking({ faceSensitivity: v })} />
          <VtRange label="Smoothing" value={s.smoothing} min={0} max={0.9} step={0.02} onChange={(v) => setTracking({ smoothing: v })} />
          <VtRange label="Auto expression threshold" value={s.expressionThreshold} min={0.15} max={0.75} step={0.01} onChange={(v) => setTracking({ expressionThreshold: v })} />
          <div className="vt-btn-row"><button type="button" className="btn" onClick={() => setWorkspace('advanced')}><SlidersHorizontal size={14} />Calibration &amp; camera controls</button></div>
          <InfoNote tone="amber">Face landmarks cannot measure tongue position or teeth. The mouth opens, widens and rounds from lips and jaw landmarks only. ARKit face data, smartphone face tracking and external face APIs are not included.</InfoNote>
        </VtSection>
        <VtSection title="Audio lip sync" hint="Microphone spectrum drives mouth opening with a rough vowel shape. This is an estimate, not speech recognition.">
          <Toggle checked={lip.enabled} onChange={(v) => { setAudioLip({ enabled: v }); toast.info(v ? 'Microphone access requested for lip sync. Audio is not recorded.' : 'Audio lip sync off.'); }} label={lip.enabled ? 'Microphone lip sync: ON' : 'Microphone lip sync: OFF'} hint="The microphone opens as soon as lip sync is on, even if the camera is off. Lip sync runs locally through Web Audio." />
          <VtRange label="Input gain" value={lip.gain} min={0.5} max={3} step={0.05} onChange={(v) => setAudioLip({ gain: v })} />
          <VtRange label="Lip sync sensitivity" value={lip.sensitivity} min={0.2} max={2} step={0.05} onChange={(v) => setAudioLip({ sensitivity: v })} />
          <VtRange label="Lip sync smoothing" value={lip.smoothing} min={0} max={0.9} step={0.02} onChange={(v) => setAudioLip({ smoothing: v })} />
          <Toggle checked={lip.combineWithCamera} onChange={(v) => setAudioLip({ combineWithCamera: v })} label="Combine with camera mouth tracking" hint="On: the wider opening wins. Off: microphone opening is reduced while the camera sees an open mouth." />
          {lip.enabled && lipUi.error && <InfoNote tone="red"><strong>Microphone:</strong> {lipUi.error}</InfoNote>}
          {lip.enabled && !lipUi.error && (
            <div className="vt-kv-list">
              <div><span>Microphone</span><strong>{lipUi.active ? 'Live' : 'Waiting for audio…'}</strong></div>
              <div><span>Mouth opening</span><strong>{Math.round(lipUi.open * 100)}%</strong></div>
              <div><span>Approximate viseme</span><strong>{lipUi.viseme === '-' ? 'silent / closed' : lipUi.viseme}</strong></div>
              <div><span>Shape (wide / round)</span><strong>{Math.round(lipUi.wide * 100)}% / {Math.round(lipUi.round * 100)}%</strong></div>
            </div>
          )}
          <InfoNote tone="neutral">Supported estimates: AA, EE, IH, OH and OU from low, mid and high band energy. FV, MBP, L and TH need lip-closure detection that audio alone cannot do reliably, so MODUS does not label them. Silero or other speech models, phoneme recognition and audio files for lip sync are not included. Only the live microphone drives lip sync.</InfoNote>
        </VtSection>
        <VtSection title="Expression quick picks">
          <div className="vt-quick-grid">
            {[['happy', 'Happy'], ['sad', 'Sad'], ['angry', 'Angry'], ['surprised', 'Surprised'], ['confused', 'Confused'], ['sleepy', 'Sleepy'], ['embarrassed', 'Embarrassed'], ['laughing', 'Laughing']].map(([id, label]) => (
              <button key={id} type="button" className="chip" onClick={() => applyAction({ type: 'expression', value: id }, 'Face & Lip Sync')}>{label}</button>
            ))}
          </div>
          <div className="vt-muted">Edit and blend expressions in Expression Studio.</div>
        </VtSection>
      </>
    );
  }

  function panelDrawing() {
    const d = project.drawing;
    const cm = CREATIVE_MODES.find((m) => m.id === d.mode) || CREATIVE_MODES[0];
    const r = drawingReadout;
    return (
      <>
        <VtSection title="Drawing VTuber" hint="Your pointer moves the avatar arm and a pen indicator follows the pointer. Works with mouse, pen tablet and drawing display pointer events.">
          <Toggle checked={d.enabled} onChange={(v) => {
            setDrawing({ enabled: v });
            if (v) { applyAction({ type: 'pose', value: cm.poseId }, 'Drawing VTuber'); toast.info(`${cm.label} on · ${cm.hint}`); }
            else { const di = drawingInputRef.current; if (di) drawingInputRef.current = { ...di, active: false, down: false, buttons: 0 }; setDrawingReadout(null); }
          }} label={d.enabled ? 'Drawing VTuber: ON' : 'Drawing VTuber: OFF'} hint="When on, pointer movement over the stage changes the avatar pose and shows the pen." />
          <VtSelect label="Creative mode" value={d.mode} onChange={(v) => {
            setDrawing({ mode: v as CreativeMode });
            const m = CREATIVE_MODES.find((x) => x.id === v);
            if (m) { applyAction({ type: 'pose', value: m.poseId }, 'Drawing VTuber'); toast.info(`${m.label} · ${m.hint}`); }
          }} options={CREATIVE_MODES.map((m) => ({ value: m.id, label: m.label }))} hint={cm.hint} />
          <VtRange label="Arm influence" value={d.armInfluence} min={0} max={100} step={5} suffix="%" onChange={(v) => setDrawing({ armInfluence: v })} hint="How strongly the pointer overrides the pose arms." />
          <div className="vt-grid-2">
            <Toggle checked={d.showPen} onChange={(v) => setDrawing({ showPen: v })} label="Show pen indicator" hint="Shows the pen ring and pressure on the stage." />
            <VtColor label="Pen colour" value={d.penColor} onChange={(v) => setDrawing({ penColor: v })} />
          </div>
          <VtRange label="Pen ring size" value={d.penSize} min={3} max={18} step={1} suffix="px" onChange={(v) => setDrawing({ penSize: v })} />
          <div className="vt-kv-list">
            <div><span>Pointer</span><strong>{d.enabled ? (r?.active ? `${r.pointerType} · ${(r.x * 100).toFixed(0)}%, ${(r.y * 100).toFixed(0)}%` : 'Move the pointer over the stage') : 'Drawing mode is off'}</strong></div>
            <div><span>Pen pressure</span><strong>{r ? `${Math.round((r.pressure || 0) * 100)}%` : '—'}{r && r.pointerType === 'mouse' ? ' (mouse: button default)' : ''}</strong></div>
            <div><span>Tilt / twist</span><strong>{r ? `${Math.round(r.tiltX)}°, ${Math.round(r.tiltY)}° / ${Math.round(r.twist)}°` : '—'}</strong></div>
            <div><span>Contact / buttons</span><strong>{r ? `${r.down ? 'drawing' : 'hover'} · ${r.buttons} button${r.buttons === 1 ? '' : 's'}` : '—'}</strong></div>
          </div>
          <InfoNote tone="amber">The browser receives pen pressure, tilt and twist only from Pointer Events that the device and browser expose. Mouse input has no pressure or tilt. Drawing is tracked only while the pointer is over the stage in the MODUS tab; MODUS cannot read pen or cursor data from other applications. It also cannot change strokes in your drawing app; it moves the avatar arm and pen from the pointer location.</InfoNote>
        </VtSection>
        <VtSection title="Stage monitor (window capture)" hint="Uses the browser screen-capture picker. You choose one window, tab or screen to show on the stage.">
          <div className="vt-btn-row">
            <button type="button" className="btn btn-primary" onClick={() => { void startWindowCapture(); }}><AppWindow size={14} />Start window capture</button>
            <button type="button" className="btn" disabled={!monitorStream} onClick={stopWindowCapture}><Square size={14} />Stop capture</button>
            <Badge tone={monitorStream ? 'green' : 'neutral'} dot>{monitorStream ? 'Capturing' : 'No capture'}</Badge>
          </div>
          <Toggle checked={d.monitorVisible} onChange={(v) => setDrawing({ monitorVisible: v })} label="Show monitor on stage" hint="Also needs Drawing VTuber ON and an active window capture." />
          <div className="vt-grid-2">
            <VtRange label="Monitor X" value={d.monitorX} min={0} max={80} step={1} suffix="%" onChange={(v) => setDrawing({ monitorX: v })} />
            <VtRange label="Monitor Y" value={d.monitorY} min={0} max={80} step={1} suffix="%" onChange={(v) => setDrawing({ monitorY: v })} />
            <VtRange label="Monitor width" value={d.monitorW} min={10} max={70} step={1} suffix="%" onChange={(v) => setDrawing({ monitorW: v })} />
            <VtRange label="Monitor height" value={d.monitorH} min={10} max={70} step={1} suffix="%" onChange={(v) => setDrawing({ monitorH: v })} />
          </div>
          <InfoNote tone="neutral">The browser shows its own window picker. MODUS cannot list or choose a window for you and does not record the capture. The monitor is a preview layer over the stage: it is not drawn into the stage canvas, so the output window and WebM recording do not include it. Keep private windows out of the shared area, and press Stop capture when finished.</InfoNote>
        </VtSection>
        <VtSection title="Pair with">
          <div className="vt-quick-grid">
            <button type="button" className="chip" onClick={() => setWorkspace('desktop')}>Desktop VTuber</button>
            <button type="button" className="chip" onClick={() => setWorkspace('inputs')}>MIDI &amp; Input Devices</button>
            <button type="button" className="chip" onClick={() => setWorkspace('interaction')}>Interaction Studio</button>
            <button type="button" className="chip" onClick={() => setWorkspace('poses')}>Pose Studio</button>
          </div>
        </VtSection>
      </>
    );
  }

  function panelInputs() {
    const cfg = project.midi;
    const patch = (id: string, p: Partial<MidiBinding>) => setMidi({ bindings: cfg.bindings.map((b) => (b.id === id ? { ...b, ...p } : b)) });
    return (
      <>
        <VtSection title="MIDI controller input" hint="Web MIDI API. Notes and Control Change messages run the same actions as hotkeys.">
          <Toggle checked={cfg.enabled} onChange={(v) => setMidi({ enabled: v })} label={cfg.enabled ? 'MIDI input: ON' : 'MIDI input: OFF'} hint="The browser asks for MIDI permission when enabled. No MIDI data leaves this computer." />
          <div className="vt-result-row">
            <Badge tone={midiStatus === 'ready' ? 'green' : midiStatus === 'error' ? 'red' : cfg.enabled ? 'amber' : 'neutral'} dot>{midiStatus === 'ready' ? 'MIDI ready' : midiStatus === 'error' ? 'MIDI error' : midiStatus === 'connecting' ? 'Requesting access…' : 'MIDI off'}</Badge>
            <span className="vt-muted">{midiSupported ? 'Web MIDI is available in this browser.' : 'Web MIDI is not available in this browser.'}</span>
          </div>
          {midiError && <InfoNote tone="red"><strong>MIDI:</strong> {midiError}</InfoNote>}
          {cfg.enabled && midiStatus === 'ready' && (midiInputs.length ? <div className="vt-mono-line">Inputs: {midiInputs.join(' · ')}</div> : <InfoNote tone="amber">No MIDI input is connected. Connect a MIDI keyboard or controller and it will appear here automatically.</InfoNote>)}
          <InfoNote tone="neutral">MIDI input requires a Chromium-based browser with Web MIDI enabled and a connected MIDI device. No MIDI hardware is available in the test environment, so the device path is untested. MIDI output, MIDI clock, SysEx and MIDI learn timeouts are not included.</InfoNote>
        </VtSection>
        <VtSection title="MIDI bindings">
          <div className="vt-btn-row"><button type="button" className="btn btn-sm" onClick={() => setMidi({ bindings: [...cfg.bindings, { id: uid('midi'), kind: 'note', channel: 1, number: 60, action: { type: 'expression', value: 'happy' }, enabled: true }] })}><Plus size={13} />Add binding</button>{midiLearnId && <Badge tone="amber" dot>Waiting for a MIDI control…</Badge>}</div>
          {cfg.bindings.length === 0 && <div className="vt-empty-mini">No MIDI bindings yet. Add one, then press Learn and move a knob, fader or key on your controller.</div>}
          {cfg.bindings.map((b) => (
            <div key={b.id} className="vt-binding-card">
              <div className="vt-binding-row">
                <Toggle checked={b.enabled} onChange={(v) => patch(b.id, { enabled: v })} label="On" />
                <select className="vt-select" value={b.kind} onChange={(e) => patch(b.id, { kind: e.target.value as 'note' | 'cc' })}><option value="note">Note</option><option value="cc">Control Change</option></select>
                <label className="vt-node-field">Ch <input className="input vt-text" type="number" min={1} max={16} value={b.channel} onChange={(e) => patch(b.id, { channel: clampNum(Math.round(Number(e.target.value) || 1), 1, 16) })} /></label>
                <label className="vt-node-field">{b.kind === 'note' ? 'Note' : 'CC'} <input className="input vt-text" type="number" min={0} max={127} value={b.number} onChange={(e) => patch(b.id, { number: clampNum(Math.round(Number(e.target.value) || 0), 0, 127) })} /></label>
                <button type="button" className={cx('btn btn-sm', midiLearnId === b.id && 'btn-primary')} onClick={() => setMidiLearnId(midiLearnId === b.id ? null : b.id)}>{midiLearnId === b.id ? 'Cancel' : 'Learn'}</button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setMidi({ bindings: cfg.bindings.filter((x) => x.id !== b.id) })} title="Delete binding"><Trash2 size={13} /></button>
              </div>
              <div className="vt-binding-row">
                <select className="vt-select" value={b.action.type} onChange={(e) => patch(b.id, { action: defaultActionFor(e.target.value as GestureAction['type']) })}>
                  {(['expression', 'pose', 'animation', 'toggleAccessory', 'background', 'togglePhysics', 'hotkey'] as const).map((t) => <option key={t} value={t}>{actionLabel({ type: t, value: '' } as GestureAction).split(':')[0]}</option>)}
                </select>
                {actionValueEditor(b.action, (a) => patch(b.id, { action: a }))}
              </div>
            </div>
          ))}
        </VtSection>
        <VtSection title="Last MIDI messages">
          {midiEvents.length === 0 ? <div className="vt-empty-mini">No MIDI messages received yet.</div> : <div className="vt-log-list">{midiEvents.map((ev, i) => <div key={i} className="vt-log-line">{ev}</div>)}</div>}
          <div className="vt-btn-row"><button type="button" className="btn btn-sm" onClick={() => setMidiEvents([])}><RotateCcw size={13} />Clear events</button></div>
        </VtSection>
        <VtSection title="Keyboard, mouse and controller">
          <div className="vt-muted">Keyboard typing, pointer look, clicks, scroll and gamepads run in <button type="button" className="vt-link-btn" onClick={() => setWorkspace('desktop')}>Desktop VTuber</button>. Gesture bindings are in <button type="button" className="vt-link-btn" onClick={() => setWorkspace('hands')}>Hand &amp; Finger Tracking</button>.</div>
        </VtSection>
      </>
    );
  }

  function panelEmotes() {
    const all = [...DEFAULT_EMOTES, ...project.emotes];
    function saveEmote() {
      const nm = emoteName.trim();
      if (!nm) { toast.error('Give the emote a name first.'); return; }
      const em: EmoteDef = {
        id: uid('emote'), name: nm, icon: emoteIcon.trim().slice(0, 4) || '✨', poseId: emotePose, expressionId: emoteExpr, animationId: emoteAnim,
        sound: emoteSound, fx: emoteFx, message: emoteMessage.trim().slice(0, 90), hotkey: emoteHotkey.trim(), builtin: false,
      };
      setProject((p) => ({ ...p, emotes: [...p.emotes, em] }));
      setEmoteName(''); setEmoteMessage(''); setEmoteHotkey('');
      toast.success(`Emote saved: ${em.icon} ${em.name}${em.hotkey ? ` (key ${em.hotkey})` : ''}`);
    }
    return (
      <>
        <VtSection title="Emote library" hint="An emote runs a pose, an expression, an animation, a sound effect and a visual effect together.">
          <div className="vt-avatar-grid">
            {all.map((em) => (
              <div key={em.id} className="vt-face-card">
                <button type="button" className="vt-face-main" onClick={() => triggerEmote(em)} title={`Trigger ${em.name}`}>
                  <span className="vt-face-emoji">{em.icon || '✨'}</span>
                  <strong>{em.name}</strong>
                  <small>{SFX_LABELS[em.sound as SfxName] || 'No sound'}{em.hotkey ? ` · key ${em.hotkey}` : ''}</small>
                </button>
                {!em.builtin && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setProject((p) => ({ ...p, emotes: p.emotes.filter((x) => x.id !== em.id) }))} title="Delete emote"><Trash2 size={13} /></button>}
              </div>
            ))}
          </div>
          <InfoNote tone="neutral">Built-in emotes are saved with the app. Sound effects are synthesized with Web Audio oscillators and noise, so they work offline. One emote stops animation on the next pose if you choose a different one; delayed sequences belong in Interaction Studio.</InfoNote>
        </VtSection>
        <VtSection title="Create custom emote">
          <div className="vt-grid-2">
            <VtText label="Name" value={emoteName} onChange={setEmoteName} placeholder="Tea time" />
            <VtText label="Icon (emoji or text)" value={emoteIcon} onChange={setEmoteIcon} placeholder="✨" />
            <VtSelect label="Pose" value={emotePose} onChange={setEmotePose} options={POSE_DEFS.map((p) => ({ value: p.id, label: `${p.category} · ${p.name}` }))} />
            <VtSelect label="Expression" value={emoteExpr} onChange={setEmoteExpr} options={allExpressions.map((e) => ({ value: e.id, label: e.name }))} />
            <VtSelect label="Animation" value={emoteAnim} onChange={setEmoteAnim} options={allAnimations.map((a) => ({ value: a.id, label: a.name }))} />
            <VtSelect label="Sound effect" value={emoteSound} onChange={(v) => setEmoteSound(v as SfxName | 'none')} options={[{ value: 'none', label: 'No sound' }, ...SFX_NAMES.map((s) => ({ value: s, label: SFX_LABELS[s] }))]} />
            <VtSelect label="Visual effect" value={emoteFx} onChange={(v) => setEmoteFx(v as AutomationFxType | 'none')} options={[{ value: 'none', label: 'None' }, { value: 'spawn', label: 'Spawn icon' }, { value: 'bounce', label: 'Bounce avatar' }, { value: 'confetti', label: 'Confetti burst' }, { value: 'message', label: 'Message bubble' }]} />
            <VtText label="Hotkey (optional)" value={emoteHotkey} onChange={setEmoteHotkey} placeholder="e.g. Shift+1" />
          </div>
          <VtText label="Message (for bubble emotes)" value={emoteMessage} onChange={setEmoteMessage} placeholder="Tea time!" />
          <div className="vt-btn-row"><button type="button" className="btn btn-primary" onClick={saveEmote}><Save size={14} />Save emote</button></div>
        </VtSection>
      </>
    );
  }

  function panelRigging() {
    const av = activeAvatar;
    const bones = modelInfo?.humanoidBones || [];
    const required = ['hips', 'spine', 'chest', 'neck', 'head', 'leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand', 'leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg', 'leftFoot', 'rightFoot'];
    const missing = required.filter((b) => !bones.includes(b));
    const isImage = av.kind === 'image';
    const is3d = av.kind === 'vrm' || av.kind === 'gltf';
    const customActive = project.customAvatars.some((a) => a.id === av.id);
    const rigSummary = av.kind === 'vrm'
      ? (bones.length ? `${bones.length} humanoid bones mapped${missing.length ? ` · missing ${missing.join(', ')}` : ' · required humanoid set complete'}` : (modelInfo ? 'No humanoid bone list reported' : 'Load the VRM to inspect bones'))
      : av.kind === 'gltf' ? (av.autoRig3d ? (bones.length ? `Approximate auto-rig: ${bones.length} generated bones` : 'Auto-rig 3D enabled · loads when the model is shown') : 'No rig. Turn on Auto-rig 3D or use a VRM.')
      : isImage ? (av.rig2d ? `2D silhouette rig: ${av.rig2d.landmarks.length} landmarks · confidence ${Math.round(av.rig2d.confidence * 100)}% · mesh warp ${av.rig2d.meshWarp ? 'on' : 'off'}` : 'No 2D rig. Run 2D auto-rig.') : '2D vector rig with full body landmarks built in.';
    return (
      <>
        <VtSection title="Rigging Studio" hint="Validate the active rig and test joint movement. Automatic setup is approximate and is never presented as a finished production rig.">
          <div className="vt-kv-list">
            <div><span>Avatar</span><strong>{av.name} · {av.format}</strong></div>
            <div><span>Rig summary</span><strong>{rigSummary}</strong></div>
            <div><span>Rig type</span><strong>{av.kind === 'vrm' ? 'Authored VRM humanoid' : av.kind === 'gltf' ? (av.autoRig3d ? 'MODUS approximate auto-rig' : 'None') : av.rig2d ? 'MODUS 2D auto-rig' : 'MODUS 2D vector rig'}</strong></div>
          </div>
          <div className="vt-btn-row">
            <button type="button" className="btn btn-primary" onClick={() => {
              const checks: string[] = [];
              if (av.kind === 'vrm') checks.push(missing.length ? `Humanoid: ${missing.length} required bones missing (${missing.slice(0, 4).join(', ')}${missing.length > 4 ? '…' : ''}).` : 'Humanoid: all 17 core bones found.', 'Facial expressions: ' + (modelInfo?.expressions?.length ? `${modelInfo.expressions.length} preset expressions found` : 'not reported'));
              else if (av.kind === 'gltf' && av.autoRig3d) checks.push(`Auto-rig: ${bones.length || 'generated at load'} bones with distance weights. Elbow, knee, neck and finger bends are approximate and have no collision or IK constraints.`);
              else if (isImage && av.rig2d) checks.push(`2D rig: ${av.rig2d.landmarks.length} landmarks placed from the silhouette. Overlapping arms and hidden limbs cannot be separated.`);
              else checks.push('No diagnostic rig data on this avatar.');
              checks.push('Test poses run on the live stage. Watch shoulders, elbows, knees and wrists for mesh collapse.');
              setRigTestMsg(checks.join(' '));
            }}><ShieldCheck size={14} />Validate rig</button>
            <button type="button" className="btn" onClick={() => applyAction({ type: 'pose', value: 'gaming-victory' }, 'Rig test')}>Test raised arms</button>
            <button type="button" className="btn" onClick={() => applyAction({ type: 'pose', value: 'sit-normal' }, 'Rig test')}>Test sitting</button>
            <button type="button" className="btn" onClick={() => applyAction({ type: 'pose', value: 'stand-hands-on-hips' }, 'Rig test')}>Test elbows</button>
            <button type="button" className="btn" onClick={() => applyAction({ type: 'animation', value: 'anim-wave' }, 'Rig test')}>Test wrist motion</button>
          </div>
          {rigTestMsg && <InfoNote tone="neutral">{rigTestMsg}</InfoNote>}
          <div className="vt-btn-row">
            {isImage && <button type="button" className="btn" disabled={!customActive || importBusy} onClick={() => void runAutoRig2DForAvatar(av.id)}><ScanFace size={14} />{av.rig2d ? 'Re-run 2D auto-rig' : 'Run 2D auto-rig'}</button>}
            {av.kind === 'gltf' && customActive && <button type="button" className={cx('btn', av.autoRig3d && 'btn-primary')} onClick={() => setAutoRig3dForAvatar(av.id, !av.autoRig3d)}><Wrench size={14} />{av.autoRig3d ? 'Auto-rig 3D ON · turn off' : 'Generate auto-rig 3D'}</button>}
            <button type="button" className="btn" onClick={() => setWorkspace('importer')}><FileUp size={14} />Open importer</button>
            <button type="button" className="btn" onClick={() => setWorkspace('model')}><ListTree size={14} />Bone list</button>
          </div>
        </VtSection>
        {bones.length > 0 && <VtSection title="Detected bones" hint={av.kind === 'vrm' ? 'Humanoid bones mapped by the VRM loader.' : 'Bones generated by the MODUS auto-rig.'}><div className="vt-mono-line">{bones.join(' · ')}</div></VtSection>}
        <VtSection title="Rigging limits in this build">
          <InfoNote tone="amber"><strong>Not included:</strong> manual bone creation, deletion, renaming or repositioning; weight painting, weight smoothing, weight transfer and bone influence editing; automatic facial blendshape generation; tongue control generation; IK constraint editing; mesh deformation heatmaps; rig export in FBX or VRM. Auto-rig 3D uses distance-weighted skinning and cannot repair every mesh. The original imported model file is never overwritten. For full rig editing, repair the model in Blender or VRoid Studio, then export VRM.</InfoNote>
        </VtSection>
      </>
    );
  }

  function panelStudio2d() {
    const av = activeAvatar;
    const is2dLike = av.kind === '2d' || av.kind === 'image';
    const customActive = project.customAvatars.some((a) => a.id === av.id);
    return (
      <>
        <VtSection title="2D Studio" hint="Transform, look and rig controls for MODUS 2D vector avatars, PNG/JPG/WebP image avatars and animated sprite sheets.">
          {!is2dLike && <InfoNote tone="amber">The active avatar is 3D. These controls still edit the 2D setup. Select a 2D avatar below to preview them on the stage.</InfoNote>}
          <VtSelect label="2D avatar" value={is2dLike ? av.id : ''} onChange={(id) => { if (id) selectAvatar(id); }} options={[...(!is2dLike ? [{ value: '', label: `Current: ${av.name} (3D)` }] : []), ...avatars.filter((a) => a.kind === '2d' || a.kind === 'image').map((a) => ({ value: a.id, label: `${a.name} · ${a.kind === 'image' ? (a.rig2d ? '2D auto-rig image' : 'Image') : '2D vector rig'}` }))]} />
          <div className="vt-grid-2">
            <VtSelect label="Outfit" value={project.look.outfit} onChange={(v) => setLook({ outfit: v as Look['outfit'] })} options={Object.entries(OUTFIT_LABELS).map(([k, v]) => ({ value: k, label: v }))} />
            <VtSelect label="Hair style" value={project.look.hairStyle} onChange={(v) => setLook({ hairStyle: v as Look['hairStyle'] })} options={Object.entries(HAIR_LABELS).map(([k, v]) => ({ value: k, label: v }))} />
            <VtColor label="Hair colour" value={project.look.hairColor} onChange={(v) => setLook({ hairColor: v })} />
            <VtColor label="Eye colour" value={project.look.eyeColor} onChange={(v) => setLook({ eyeColor: v })} />
          </div>
          <div className="vt-grid-2">
            <VtRange label="Position X" value={project.placement.x} min={-1} max={1} step={0.01} onChange={(v) => setPlacement({ x: v })} />
            <VtRange label="Position Y" value={project.placement.y} min={-1} max={1} step={0.01} onChange={(v) => setPlacement({ y: v })} />
            <VtRange label="Scale" value={project.placement.scale} min={0.4} max={2.2} step={0.01} suffix="×" onChange={(v) => setPlacement({ scale: v })} />
            <VtRange label="Rotation (3D placement)" value={project.placement.rotY} min={-180} max={180} step={1} suffix="°" onChange={(v) => setPlacement({ rotY: v })} />
          </div>
          <VtSelect label="Background" value={project.scene.background} onChange={(v) => setScene({ background: v as BackgroundMode })} options={(Object.keys(BG_LABELS) as BackgroundMode[]).map((b) => ({ value: b, label: BG_LABELS[b] }))} />
          <Toggle checked={project.tracking.mirror} onChange={(v) => setTracking({ mirror: v })} label="Mirror preview" hint="Flips the stage for a mirror-like view." />
        </VtSection>
        <VtSection title="2D rig and sprite" hint="MODUS 2D has no Live2D Cubism runtime. Supported 2D formats are vector rigs, images, sprite sheets and MODUS 2D files.">
          <div className="vt-kv-list">
            <div><span>Active format</span><strong>{av.format}</strong></div>
            <div><span>Rig</span><strong>{av.rig2d ? `${av.rig2d.landmarks.length} landmarks · confidence ${Math.round(av.rig2d.confidence * 100)}%` : av.kind === '2d' ? 'Built-in vector rig (full body landmarks)' : 'Image follows head tilt, shift and body sway'}</strong></div>
            <div><span>Sprite sheet</span><strong>{av.sprite ? `${av.sprite.cols}×${av.sprite.rows} · ${av.sprite.frames} frames · ${av.sprite.fps} fps` : 'Single frame'}</strong></div>
            <div><span>Mesh warp</span><strong>{av.rig2d?.meshWarp ? 'On (6×8 triangle mesh)' : 'Off'}</strong></div>
          </div>
          <div className="vt-btn-row">
            {av.rig2d && customActive && <button type="button" className="btn" onClick={() => setProject((p) => ({ ...p, customAvatars: p.customAvatars.map((a) => (a.id === av.id && a.rig2d ? { ...a, rig2d: { ...a.rig2d, meshWarp: !a.rig2d.meshWarp } } : a)) }))}><Blend size={14} />{av.rig2d.meshWarp ? 'Turn mesh warp off' : 'Turn mesh warp on'}</button>}
            <button type="button" className="btn" onClick={() => setWorkspace('rigging')}><Wrench size={14} />Rigging Studio</button>
            <button type="button" className="btn" onClick={() => setWorkspace('wardrobe')}><Shirt size={14} />Clothing &amp; Colours</button>
            <button type="button" className="btn" onClick={() => setWorkspace('importer')}><FileUp size={14} />Import 2D model</button>
          </div>
          <InfoNote tone="amber">Live2D Cubism models (.moc3, model3.json, motions, expressions and physics JSON) are not supported: Cubism Core is proprietary and is not bundled. PSD layer import is not built for avatars; ag-psd is used by Image Studio Pro only. Live2D parameter mapping (ParamAngleX, ParamEyeLOpen, ParamMouthOpenY and others) is therefore not shown. 2D tracking maps to the MODUS vector rig or image mesh instead.</InfoNote>
        </VtSection>
      </>
    );
  }

  function panelStudio3d() {
    const av = activeAvatar;
    const is3d = av.kind === 'vrm' || av.kind === 'gltf';
    const customActive = project.customAvatars.some((a) => a.id === av.id);
    const sc = project.scene; const c = project.camera; const pl = project.placement;
    const bones = modelInfo?.humanoidBones || [];
    return (
      <>
        <VtSection title="3D Studio" hint="Model, camera, lighting and render controls for VRM, glTF, GLB, FBX and OBJ avatars.">
          {!is3d && <InfoNote tone="amber">The active avatar is 2D. These controls still edit the 3D setup. Select a 3D avatar below to preview it.</InfoNote>}
          <VtSelect label="3D avatar" value={is3d ? av.id : ''} onChange={(id) => { if (id) selectAvatar(id); }} options={[...(!is3d ? [{ value: '', label: `Current: ${av.name} (not 3D)` }] : []), ...avatars.filter((a) => a.kind === 'vrm' || a.kind === 'gltf').map((a) => ({ value: a.id, label: `${a.name} · ${a.kind === 'vrm' ? 'VRM' : (a.sourceFormat || 'gltf').toUpperCase()}${a.autoRig3d ? ' auto-rig' : ''}` }))]} />
          <div className="vt-result-row">
            <Badge tone={av.kind === 'vrm' ? 'green' : av.kind === 'gltf' ? (av.autoRig3d ? 'green' : 'amber') : 'neutral'} dot>{av.kind === 'vrm' ? 'VRM humanoid' : av.kind === 'gltf' ? (av.autoRig3d ? 'Approximate auto-rig' : 'Display only') : 'No 3D avatar active'}</Badge>
            {is3d && <span className="vt-muted">{modelLoadingId === av.id ? 'Loading model…' : modelError ? modelError : modelInfo ? `${modelInfo.meshes} mesh${modelInfo.meshes === 1 ? '' : 'es'} · ${modelInfo.materials} material${modelInfo.materials === 1 ? '' : 's'} · ${bones.length} bones` : 'Model info loads with the stage.'}</span>}
          </div>
          <div className="vt-grid-2">
            <VtRange label="Zoom" value={c.zoom} min={0.4} max={2.5} step={0.01} suffix="×" onChange={(v) => setCamera({ zoom: v })} />
            <VtRange label="Pan X" value={c.panX} min={-1} max={1} step={0.01} onChange={(v) => setCamera({ panX: v })} />
            <VtRange label="Pan Y" value={c.panY} min={-1} max={1} step={0.01} onChange={(v) => setCamera({ panY: v })} />
            <VtRange label="Target height" value={c.targetY} min={0.3} max={2.2} step={0.01} suffix=" m" onChange={(v) => setCamera({ targetY: v })} />
            <VtRange label="Orbit horizontal" value={c.orbitY} min={-180} max={180} step={1} suffix="°" onChange={(v) => setCamera({ orbitY: v })} />
            <VtRange label="Orbit height" value={c.orbitX} min={-25} max={50} step={1} suffix="°" onChange={(v) => setCamera({ orbitX: v })} />
            <VtRange label="Model scale" value={pl.scale} min={0.4} max={2.2} step={0.01} suffix="×" onChange={(v) => setPlacement({ scale: v })} />
            <VtRange label="Model rotation" value={pl.rotY} min={-180} max={180} step={1} suffix="°" onChange={(v) => setPlacement({ rotY: v })} />
          </div>
        </VtSection>
        <VtSection title="Lighting &amp; shading" hint="Real scene lights and VRM MToon outline. Tone-mapped PBR lighting is used by Three.js.">
          <VtRange label="Ambient light" value={sc.ambient} min={0} max={2} step={0.01} onChange={(v) => setScene({ ambient: v })} />
          <VtRange label="Key light strength" value={sc.keyLight} min={0} max={3} step={0.01} onChange={(v) => setScene({ keyLight: v })} />
          <VtRange label="Rim light strength" value={sc.rimLight} min={0} max={3} step={0.01} onChange={(v) => setScene({ rimLight: v })} />
          <div className="vt-grid-3">
            <Toggle checked={sc.shadows} onChange={(v) => setScene({ shadows: v })} label="Shadows" hint="Stage shadow map." />
            <Toggle checked={sc.floor} onChange={(v) => setScene({ floor: v })} label="Stage floor" hint="3D platform." />
            <Toggle checked={sc.outline} onChange={(v) => setScene({ outline: v })} label="MToon outline" hint="VRM model outline." />
          </div>
          <div className="vt-grid-2">
            <VtColor label="Key light colour" value={sc.keyColor} onChange={(v) => setScene({ keyColor: v })} />
            <VtColor label="Rim light colour" value={sc.rimColor} onChange={(v) => setScene({ rimColor: v })} />
          </div>
          <div className="vt-grid-2">
            <Toggle checked={project.tracking.showSkeleton} onChange={(v) => setTracking({ showSkeleton: v })} label="Show skeleton" hint="Shows the rig skeleton on VRM, glTF or auto-rig models." />
            <button type="button" className="btn" onClick={() => setWorkspace('animation')}><Clapperboard size={14} />VRMA &amp; animation studio</button>
          </div>
          <div className="vt-btn-row">
            {av.kind === 'gltf' && customActive && <button type="button" className={cx('btn', av.autoRig3d && 'btn-primary')} onClick={() => setAutoRig3dForAvatar(av.id, !av.autoRig3d)}><Wrench size={14} />{av.autoRig3d ? 'Auto-rig 3D ON · turn off' : 'Generate auto-rig 3D'}</button>}
            <button type="button" className="btn" onClick={() => setWorkspace('rigging')}><Wrench size={14} />Rigging Studio</button>
            <button type="button" className="btn" onClick={() => setWorkspace('model')}><ListTree size={14} />Model properties</button>
          </div>
          <InfoNote tone="neutral">Rendering uses Three.js with PBR materials, lights, shadows, a VRM MToon outline toggle and transparent backgrounds. Post-processing stacks such as bloom, depth of field, screen-space ambient occlusion, reflections, custom shader editing and material/texture replacement are not built; no controls are shown for them. FBX/OBJ materials use fallback shading.</InfoNote>
        </VtSection>
      </>
    );
  }

  function panelVirtualCam() {
    const o = project.output;
    return (
      <>
        <VtSection title="Virtual Camera &amp; Output" hint="Choose what the output window shows and how it is delivered.">
          <div className="vt-grid-2">
            <VtSelect label="Output resolution" value={o.resolution} onChange={(v) => setOutput({ resolution: v as '720' | '1080' })} options={[{ value: '720', label: '1280×720' }, { value: '1080', label: '1920×1080' }]} />
            <VtSelect label="Output FPS (recording)" value={String(o.fps)} onChange={(v) => setOutput({ fps: Number(v) === 60 ? 60 : 30 })} options={[{ value: '30', label: '30 fps' }, { value: '60', label: '60 fps' }]} />
            <VtSelect label="Background" value={o.background} onChange={(v) => setOutput({ background: v as VtuberProject['output']['background'] })} options={[{ value: 'scene', label: 'Stage scene' }, { value: 'transparent', label: 'Transparent' }, { value: 'green', label: 'Green screen' }]} />
            <Toggle checked={o.mirror} onChange={(v) => setOutput({ mirror: v })} label="Mirror output" hint="Flips the pop-out output." />
          </div>
          <div className="vt-btn-row">
            <button type="button" className="btn btn-primary" onClick={openOutputWindow}><ExternalLink size={14} />Open output window</button>
            <button type="button" className="btn" onClick={() => { void copyOutputUrl(); }}><Copy size={14} />Copy output URL</button>
            {videoRecState === 'recording' || videoRecState === 'paused' ? <button type="button" className="btn btn-danger" onClick={stopVideoCapture}><Square size={14} />Stop WebM recording</button> : <button type="button" className="btn" onClick={startVideoCapture} disabled={videoRecState === 'saving'}><CircleDot size={14} />Record WebM (canvas)</button>}
          </div>
          <div className="vt-result-row">
            <Badge tone={outputOpen ? 'green' : 'neutral'} dot>{outputOpen ? 'Output window open' : 'Output window closed'}</Badge>
            {desktopOpen && <Badge tone="green" dot>Desktop window open</Badge>}
            {videoRecState !== 'idle' && <Badge tone={videoRecState === 'recording' ? 'red' : 'amber'} dot>{videoRecState} · {videoRecSec}s</Badge>}
          </div>
        </VtSection>
        <VtSection title="How to send the avatar to other apps">
          <div className="vt-int-list">
            <div className="vt-int-row"><Badge tone="green">Works</Badge><div><strong>Output window → Window Capture or Display Capture</strong><p>Open the output window, keep the studio tab open, then capture that window in OBS, Streamlabs or other compositing software. The output syncs inside this browser profile over BroadcastChannel and localStorage.</p></div></div>
            <div className="vt-int-row"><Badge tone="green">Works</Badge><div><strong>Green screen or transparent output</strong><p>Choose Green screen in the output background for chroma key, or Transparent for alpha-capable capture. Window capture of a transparent window may show black behind it depending on the operating system and capture tool.</p></div></div>
            <div className="vt-int-row"><Badge tone="green">Works</Badge><div><strong>WebM canvas recording</strong><p>Records the stage canvas captureStream at 30 or 60 fps. No audio is recorded. Transparent WebM depends on the browser encoder; green screen is the reliable keying option.</p></div></div>
            <div className="vt-int-row"><Badge tone="amber">Limited</Badge><div><strong>OBS Browser Source at /vtuber-output</strong><p>The output page needs the studio's BroadcastChannel/localStorage. An OBS Browser Source runs in its own browser engine and normally does not share them, so use Window Capture of the output window instead. Do not expect a direct Browser Source link.</p></div></div>
            <div className="vt-int-row"><Badge tone="red">Not included</Badge><div><strong>Virtual camera, NDI, Spout, shared-memory output and frame pacing</strong><p>A web page cannot create an operating-system camera device, NDI sender or Spout sender. A native helper is required. Separate renders for face-only, half-body, full-body, avatar plus monitor and full scene are not built; use camera zoom, placement and background settings to frame one output.</p></div></div>
            <div className="vt-int-row"><Badge tone="red">Not included</Badge><div><strong>Direct MODUS Broadcast Studio source</strong><p>A Broadcast Studio scene source that receives the VTuber stage directly is not built yet. Use Window Capture or the recorded WebM in Broadcast Studio.</p></div></div>
          </div>
        </VtSection>
      </>
    );
  }

  function panelInteraction() {
    const cfg = project.automation;
    const wfs = cfg.workflows;
    const sel = wfs.find((w) => w.id === selectedWorkflowId) || wfs[0] || null;
    const templates = buildAutomationTemplates();
    function addWorkflow(wf: AutomationWorkflow) {
      setProject((p) => ({ ...p, automation: { ...p.automation, workflows: [...p.automation.workflows, wf] } }));
      setSelectedWorkflowId(wf.id);
      automationLogLine(`Workflow added: ${wf.name}`);
    }
    function patchWorkflow(id: string, fn: (w: AutomationWorkflow) => AutomationWorkflow) {
      setProject((p) => ({ ...p, automation: { ...p.automation, workflows: p.automation.workflows.map((w) => (w.id === id ? fn(w) : w)) } }));
    }
    function removeWorkflow(id: string) {
      setProject((p) => ({ ...p, automation: { ...p.automation, workflows: p.automation.workflows.filter((w) => w.id !== id) } }));
      if (selectedWorkflowId === id) setSelectedWorkflowId('');
    }
    return (
      <>
        <VtSection title="Interaction Studio (node automation)" hint="Build event → condition → action workflows without code. A workflow runs the moment its trigger fires on this page.">
          <Toggle checked={cfg.enabled} onChange={(v) => setAutomation({ enabled: v })} label={cfg.enabled ? 'Automation engine: ON' : 'Automation engine: OFF'} hint="When off, events are ignored and timer workflows do not run." />
          <InfoNote tone="neutral">Triggers are real local inputs: keyboard keys, hand gestures detected by the camera, timers, manual test, or JSON events from a WebSocket source that you run. Twitch, YouTube, Streamlabs, StreamElements, OBS, MODUS Broadcast Studio and text-to-speech nodes are <strong>not connected</strong>. There is no viewer-event login or API. Use the WebSocket source with your own bridge if you have one; no such bridge is included.</InfoNote>
        </VtSection>
        <VtSection title="Workflows" hint={`${wfs.length} workflow${wfs.length === 1 ? '' : 's'} saved in this project.`}>
          <div className="vt-btn-row">
            <button type="button" className="btn btn-primary" onClick={() => addWorkflow(newWorkflow(`Workflow ${wfs.length + 1}`))}><Plus size={14} />New workflow</button>
            {sel && <button type="button" className="btn" onClick={() => testWorkflow(sel)} disabled={!cfg.enabled}><Play size={14} />Test selected</button>}
          </div>
          <div className="vt-template-grid">
            {templates.map((t) => <button key={t.id} type="button" className="btn btn-sm" onClick={() => addWorkflow(t)} title={t.description}><Plus size={12} />{t.name}</button>)}
          </div>
          {wfs.length > 0 && (
            <div className="vt-wf-list">
              {wfs.map((w) => (
                <div key={w.id} className={cx('vt-wf-card', sel?.id === w.id && 'is-active')}>
                  <button type="button" className="vt-wf-main" onClick={() => setSelectedWorkflowId(w.id)}>
                    <strong>{w.name}</strong><span>{w.trigger.type === 'event' ? (AUTOMATION_EVENT_KINDS.find((k) => k.id === w.trigger.eventKind)?.label || w.trigger.eventKind) : w.trigger.type} · {w.actions.length} action{w.actions.length === 1 ? '' : 's'}</span>
                  </button>
                  <Badge tone={w.enabled ? 'green' : 'neutral'} dot>{w.enabled ? 'On' : 'Off'}</Badge>
                  <button type="button" className="vt-mini-btn" title="Duplicate workflow" onClick={() => addWorkflow({ ...w, id: uid('wf'), name: `${w.name} copy` })}><Copy size={12} /></button>
                  <button type="button" className="vt-mini-btn danger" title="Delete workflow" onClick={() => removeWorkflow(w.id)}><Trash2 size={12} /></button>
                </div>
              ))}
            </div>
          )}
          {wfs.length === 0 && <div className="vt-empty-mini">No workflows yet. Start with one of the templates above or press New workflow.</div>}
        </VtSection>
        {sel && (
          <VtSection title={`Node editor · ${sel.name}`} hint="Drag a node header to move it. Wires show the real execution path. The first action runs immediately; delay adds time before that action.">
            <div className="vt-grid-2">
              <VtText label="Workflow name" value={sel.name} onChange={(v) => patchWorkflow(sel.id, (w) => ({ ...w, name: v }))} />
              <VtRange label="Cooldown" value={sel.cooldownMs} min={0} max={60000} step={500} suffix=" ms" onChange={(v) => patchWorkflow(sel.id, (w) => ({ ...w, cooldownMs: v }))} />
            </div>
            <Toggle checked={sel.enabled} onChange={(v) => patchWorkflow(sel.id, (w) => ({ ...w, enabled: v }))} label={sel.enabled ? 'Workflow enabled' : 'Workflow disabled'} hint={sel.description || 'No description.'} />
            <InteractionNodeEditor workflow={sel} onChange={(patch) => patchWorkflow(sel.id, (w) => ({ ...w, ...patch }))} />
            <div className="vt-muted">Condition fields: <code>reward</code>, <code>text</code>, <code>user</code>, <code>amount</code> and <code>event</code>. Action text supports <code>{'{user}'}</code>, <code>{'{text}'}</code>, <code>{'{reward}'}</code> and <code>{'{amount}'}</code>. “Return to previous state” is not automatic: add later actions to set the expression or pose back, or use a second workflow on a timer. Delays run with browser timers and continue if the page stays open; they are not cancelled when a new event arrives.</div>
          </VtSection>
        )}
        <VtSection title="External event source (WebSocket)" hint="Connect a local bridge or custom API that sends JSON events. The connection opens while automation and this source are on.">
          <Toggle checked={cfg.wsEnabled} onChange={(v) => setAutomation({ wsEnabled: v })} label={cfg.wsEnabled ? 'External event source: ON' : 'External event source: OFF'} hint="Starts a WebSocket connection to the address below." />
          <VtText label="WebSocket URL" value={cfg.wsUrl} onChange={(v) => setAutomation({ wsUrl: v })} placeholder="ws://127.0.0.1:8765" hint="Use a local ws:// address. Secure pages may block ws:// addresses." />
          <div className="vt-btn-row">
            <button type="button" className="btn" onClick={() => dispatchAutomationEvent({ eventKind: 'channel_point', user: 'TestViewer', text: 'heart', reward: 'Heart Reward', amount: 500, ts: Date.now() })}>Simulate local redeem event</button>
          </div>
          <div className="vt-muted">Event JSON shape (one object per WebSocket text message):</div>
          <pre className="vt-code">{AUTOMATION_SCHEMA_EXAMPLE}</pre>
          <InfoNote tone="amber">The receiver does not authenticate or reconnect automatically. If the socket closes, turn the source off and on again to retry. Simulated events come from the button above and are clearly marked in the log. A local WebSocket bridge for Twitch, YouTube, Streamlabs, StreamElements or OBS is <strong>not included</strong>.</InfoNote>
        </VtSection>
        <VtSection title="Activity log">
          {automationLog.length === 0 ? <div className="vt-empty-mini">No automation activity yet. Trigger a key, gesture, timer or test workflow.</div> : <div className="vt-log-list">{automationLog.map((line, i) => <div key={i} className="vt-log-line">{line}</div>)}</div>}
          <div className="vt-btn-row"><button type="button" className="btn btn-sm" onClick={() => setAutomationLog([])}><RotateCcw size={13} />Clear log</button><button type="button" className="btn btn-sm" onClick={() => setWorkspace('inputs')}><Music2 size={13} />MIDI &amp; Input Devices</button><button type="button" className="btn btn-sm" onClick={() => setWorkspace('emotes')}><Sparkles size={13} />Emote Studio</button></div>
        </VtSection>
      </>
    );
  }

  /*PANELS_MORE*/

  // === LAYOUT ===
  const mode = activeAvatar.kind === 'vrm' ? 'vrma' : activeAvatar.kind;
  const stageReadyRef = useRef(stageReady); void stageReadyRef;
  const statusChips = (
    <div className="vt-status-chips">
      <span className={cx('vt-chip', camState === 'on' && 'is-live')}><span className="vt-dot" />{camState === 'on' ? 'Camera tracking on' : camState === 'starting' ? 'Starting camera…' : 'Camera off'}</span>
      <span className="vt-chip"><Camera size={12} />{trackStats.fps || 0} detect fps</span>
      <span className="vt-chip"><Zap size={12} />{trackStats.detectMs || 0} ms detect</span>
      <span className="vt-chip"><Monitor size={12} />{stageStats.fps || 0} render fps · {stageStats.frameMs || 0} ms</span>
      <span className="vt-chip"><ShieldCheck size={12} />Head {project.tracking.faceEnabled ? 'on' : 'off'} · Hands {project.tracking.handsEnabled ? 'on' : 'off'} · Body {project.tracking.bodyEnabled ? 'on' : 'off'}</span>
      <span className="vt-chip"><Lock size={12} />Local only</span>
    </div>
  );

  const wsTitle = activeWs.label;
  const panelContent = renderWorkspace();
  const is3dAvatar = activeAvatar.kind === 'vrm' || activeAvatar.kind === 'gltf';
  const activePose = poseLookup[project.activePoseId];
  const activeExprName = project.expressionMix.length === 1 ? (exprLookup[project.expressionMix[0].id]?.name || project.expressionMix[0].id) : project.expressionMix.length > 1 ? `${project.expressionMix.length} layers` : 'Neutral';
  const activeAnimName = vrmaState ? `VRMA · ${vrmaState.name}` : (animationLookup[project.activeAnimationId]?.name || 'Idle');

  return (
    <div className="vt-page" ref={rootRef}>
      <PageHeader
        eyebrow="MODUS PRODUCE · VIRTUAL PRODUCTION"
        title="MODUS VTuber Studio"
        subtitle="2D, glTF, FBX, OBJ and VRM avatars with automatic rigging, local face, hand and body tracking, motion priority mixing, pose and animation systems, desktop avatar mode, external tracking input and live output."
        icon={<PersonStanding size={22} />}
        actions={
          <>
            <span className="vt-save-state">{savedAt ? 'Project autosaved' : 'Project loaded'}</span>
            {camState === 'on' || camState === 'starting' ? (
              <button type="button" className="btn btn-danger" onClick={() => stopCameraRef.current()}><Square size={14} />{camState === 'starting' ? 'Cancel start' : 'Stop camera'}</button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => { void startCameraRef.current(); }}><Video size={14} />Start camera</button>
            )}
            {!inAppWindow && (
              <button type="button" className="btn" onClick={popOutStudio} title="Open VTuber Studio in its own independent window"><ExternalLink size={14} />Pop out</button>
            )}
            <button type="button" className="btn" onClick={openOutputWindow}><ExternalLink size={14} />Output window</button>
          </>
        }
      />

      {statusChips}

      <div className="vt-layout">
        <aside className={cx('vt-left', leftCollapsed && 'is-collapsed')} style={{ width: leftCollapsed ? 48 : layout.leftWidth }}>
          {leftCollapsed ? (
            <button type="button" className="vt-collapse-btn" onClick={() => setLeftCollapsed(false)} title="Show workspace list"><ChevronRight size={16} /></button>
          ) : (
            <>
              <div className="vt-left-scroll">
                <div className="vt-left-head"><span>WORKSPACES</span><button type="button" className="vt-collapse-btn" onClick={() => setLeftCollapsed(true)} title="Collapse workspace list"><ChevronRight size={15} style={{ transform: 'rotate(180deg)' }} /></button></div>
                <div className="vt-mode-bar">
                  <div className="vt-nav-label">Operating mode</div>
                  <div className="vt-mode-grid">
                    {UI_MODES.map((m) => (
                      <button key={m.id} type="button" className={cx('vt-mode-btn', project.uiMode === m.id && 'is-active')} onClick={() => switchUiMode(m.id)} title={m.hint}>{m.label}</button>
                    ))}
                  </div>
                  <div className="vt-mode-hint">{UI_MODES.find((m) => m.id === project.uiMode)?.hint}</div>
                </div>
                {WORKSPACE_GROUPS.map((g) => {
                  const list = allowedWorkspaces.filter((w) => w.group === g);
                  if (!list.length) return null;
                  return (
                    <div key={g} className="vt-nav-group">
                      <div className="vt-nav-label">{g}</div>
                      {list.map((w) => {
                        const Icon = w.icon;
                        const active = activeWs.id === w.id;
                        return (
                          <button key={w.id} type="button" className={cx('vt-nav-btn', active && 'is-active')} onClick={() => setWorkspace(w.id)} title={w.hint}>
                            <Icon size={15} /><span>{w.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
                <div className="vt-nav-group">
                  <div className="vt-nav-label">Layout presets</div>
                  <div className="vt-layout-presets">
                    <button type="button" className="chip" onClick={() => applyLayoutPreset({ leftWidth: 204, rightWidth: 440 })}>Default</button>
                    <button type="button" className="chip" onClick={() => applyLayoutPreset({ leftWidth: 164, rightWidth: 360 })}>Wide stage</button>
                    <button type="button" className="chip" onClick={() => applyLayoutPreset({ leftWidth: 188, rightWidth: 560 })}>Control deck</button>
                    {Object.keys(savedLayouts).map((nm) => (
                      <span key={nm} className="vt-saved-layout">
                        <button type="button" className="chip" onClick={() => applyLayoutPreset(savedLayouts[nm])} title={`Apply layout ${nm}`}>{nm}</button>
                        <button type="button" className="vt-mini-btn danger" onClick={() => deleteLayoutPreset(nm)} title={`Delete layout ${nm}`}><X size={10} /></button>
                      </span>
                    ))}
                  </div>
                  <div className="vt-inline-form tight">
                    <input className="input vt-text" placeholder="Layout name" value={layoutName} maxLength={22} onChange={(e) => setLayoutName(e.target.value)} />
                    <button type="button" className="btn btn-sm" onClick={saveLayoutPreset}><Save size={12} />Save</button>
                  </div>
                  <div className="vt-left-tip">Drag the panel dividers to resize. Use the pin button in the workspace header to float the panel.</div>
                </div>
              </div>
            </>
          )}
        </aside>
        {!leftCollapsed && <div className="vt-resizer" onPointerDown={(e) => startResize('left', e)} title="Drag to resize workspace list" />}

        <main className="vt-center">
          <div className="vt-viewport-card">
            <div className="vt-viewport-toolbar">
              <div className="vt-vp-group">
                <span className="vt-vp-avatar"><Box size={14} />{activeAvatar.name}</span>
                <Badge tone={activeAvatar.kind === 'vrm' ? 'red' : activeAvatar.kind === '2d' ? 'purple' : activeAvatar.kind === 'image' ? 'blue' : 'amber'}>{activeAvatar.kind === '2d' ? '2D rig' : activeAvatar.kind === 'vrm' ? 'VRM 3D' : activeAvatar.kind === 'gltf' ? (activeAvatar.autoRig3d ? `3D auto-rig · ${(activeAvatar.sourceFormat || 'gltf').toUpperCase()}` : `${(activeAvatar.sourceFormat || 'gltf').toUpperCase()} 3D display`) : activeAvatar.rig2d ? '2D auto-rig image' : 'PNG avatar'}</Badge>
                {is3dAvatar && modelLoadingId === activeAvatar.id && <Badge tone="blue"><Spinner size={11} />Loading 3D model…</Badge>}
                {vrmaState && <Badge tone="red" dot>VRMA · {vrmaState.name}</Badge>}
                {modelError && is3dAvatar && <Badge tone="red"><AlertTriangle size={11} />Model error</Badge>}
              </div>
              <div className="vt-vp-group">
                <button type="button" className={cx('vt-tool-btn', project.tracking.showLandmarks && 'is-on')} onClick={() => setTracking({ showLandmarks: !project.tracking.showLandmarks })} title="Toggle landmarks on the camera preview"><Eye size={14} /><span>Landmarks</span></button>
                <button type="button" className={cx('vt-tool-btn', project.tracking.showSkeleton && 'is-on')} onClick={() => setTracking({ showSkeleton: !project.tracking.showSkeleton })} title="Toggle body skeleton on the camera preview"><Accessibility size={14} /><span>Skeleton</span></button>
                <button type="button" className={cx('vt-tool-btn', project.tracking.mirror && 'is-on')} onClick={() => setTracking({ mirror: !project.tracking.mirror })} title="Mirror camera preview"><FlipHorizontal2 size={14} /><span>Mirror</span></button>
                <button type="button" className="vt-tool-btn" onClick={downloadSnapshot} title="Download PNG snapshot"><Download size={14} /><span>PNG</span></button>
                <button type="button" className={cx('vt-tool-btn', floatPanel && 'is-on')} onClick={() => { if (floatPanel) dockPanel(); else undockPanel(); }} title={floatPanel ? 'Dock workspace panel' : 'Float workspace panel'}>{floatPanel ? <PinOff size={14} /> : <Pin size={14} />}<span>{floatPanel ? 'Dock' : 'Float'}</span></button>
              </div>
            </div>
            <div className={cx('vt-viewport-wrap', project.drawing.enabled && 'is-drawing-input')} onPointerMove={handleViewportPointerMove} onPointerDown={handleViewportPointerDown} onPointerUp={handleViewportPointerUp} onPointerCancel={handleViewportPointerUp} onPointerLeave={handleViewportPointerLeave}>
              <VtuberStage
                ref={stageRef}
                avatar={activeAvatar}
                look={project.look}
                image={imageEl}
                expression={baseExpression}
                customExpressions={customExprWeights}
                poseTarget={poseTarget}
                poseTransitionMs={project.poseTransitionMs}
                animationId={project.activeAnimationId}
                animationSpeed={project.animationSpeed}
                animationIntensity={project.animationIntensity}
                animationNonce={animationNonce}
                motion={project.motion}
                activityRef={activityRef}
                drawing={project.drawing}
                drawingInputRef={drawingInputRef}
                lipSyncRef={lipSyncRef}
                fxRef={fxRef}
                monitorStream={monitorStream}
                customAnimations={project.customAnimations}
                accessories={project.accessories}
                physics={project.physics}
                scene={project.scene}
                camera={project.camera}
                placement={project.placement}
                mirror={project.tracking.mirror}
                showSkeleton={project.tracking.showSkeleton}
                resolution="720"
                liveFrameRef={liveFrameRef}
                overrideFrameRef={overrideFrameRef}
                pointerLookRef={pointerLookRef}
                showOverlay
                onModelInfo={handleModelInfo}
                onStats={handleStageStats}
                onAnimationFinished={handleAnimationFinished}
              />
              <div className="vt-hud vt-hud-tl">
                <div className={cx('vt-hud-chip', camState === 'on' && 'live')}><span className="vt-dot" />{camState === 'on' ? 'LIVE TRACKING' : camState === 'starting' ? 'STARTING CAMERA' : 'CAMERA OFF'}</div>
                <div className={cx('vt-hud-chip', liveSnap.face?.detected && 'on')}>Face {liveSnap.face?.detected ? 'tracked' : '—'}</div>
                <div className={cx('vt-hud-chip', (liveSnap.hands.left || liveSnap.hands.right) && 'on')}>Hands {liveSnap.hands.left || liveSnap.hands.right ? (liveSnap.hands.left && liveSnap.hands.right ? '2' : '1') : '—'}</div>
                <div className={cx('vt-hud-chip', liveSnap.body?.detected && 'on')}>Body {liveSnap.body?.detected ? 'tracked' : '—'}</div>
                {extStatus === 'connected' && <div className="vt-hud-chip on">External {project.external.priority === 'external-first' ? 'first' : 'fill'}</div>}
                {project.desktop.enabled && <div className="vt-hud-chip on">Desktop mode</div>}
                {project.drawing.enabled && <div className="vt-hud-chip on"><Brush size={11} /> {CREATIVE_MODES.find((m) => m.id === project.drawing.mode)?.label || 'Drawing'}</div>}
                {project.audioLip.enabled && lipUi.active && <div className="vt-hud-chip on"><Mic size={11} /> Lip {lipUi.viseme === '-' ? 'silent' : lipUi.viseme}</div>}
              </div>
              <div className="vt-hud vt-hud-tr">
                <div className="vt-hud-chip mono">{stageStats.fps} fps · {stageStats.frameMs} ms</div>
                <div className="vt-hud-chip mono">{stageStats.resolution}</div>
              </div>
              <div className="vt-hud vt-hud-bl">
                <div className={cx('vt-hud-chip', !project.motion.poseEnabled && 'warn')}>Pose · {project.motion.poseEnabled ? `${activePose?.name || 'Custom'}${poseOverride ? ' (override)' : ''}` : 'OFF'}</div>
                <div className="vt-hud-chip">Expression · {activeExprName}{autoExprId ? ' (auto)' : ''}</div>
                <div className={cx('vt-hud-chip', !(project.motion.animationEnabled && project.motion.systems.animation.enabled) && 'warn')}>Animation · {project.motion.animationEnabled && project.motion.systems.animation.enabled ? activeAnimName : 'OFF'}</div>
                {overrideFrameRef.current && !playback?.playing && <div className="vt-hud-chip warn">Still-image test frame preview</div>}
                {playback?.playing && <div className="vt-hud-chip live"><span className="vt-dot" />Clip playback · {selectedClip?.name}</div>}
              </div>
              <div className="vt-hud vt-hud-br">
                <span className="vt-hud-chip mono"><ShieldCheck size={11} />Local processing</span>
              </div>
            </div>
          </div>

          <div className="vt-under-stage">
            <div className="vt-cam-card">
              <div className="vt-cam-head">
                <div><strong><Camera size={14} />Camera preview</strong><span className="vt-muted">{camState === 'on' ? 'Camera is on · tracking locally' : camState === 'starting' ? 'Opening camera and loading models…' : 'Camera is off · nothing is captured'}</span></div>
                <div className="vt-cam-actions">
                  {camState === 'on' ? <button type="button" className="btn btn-sm btn-danger" onClick={() => stopCameraRef.current()}><Square size={12} />Stop</button> : <button type="button" className="btn btn-sm btn-primary" onClick={() => { void startCameraRef.current(); }} disabled={camState === 'starting'}>{camState === 'starting' ? <Spinner size={12} /> : <Video size={12} />}Start tracking</button>}
                </div>
              </div>
              <div className="vt-cam-preview">
                <video ref={videoRef} muted playsInline style={{ transform: project.tracking.mirror ? 'scaleX(-1)' : undefined, filter: `brightness(${project.tracking.brightness}) contrast(${project.tracking.contrast})` }} />
                <canvas ref={overlayRef} />
                {camState !== 'on' && (
                  <div className="vt-cam-placeholder">
                    {camState === 'starting' ? <><Spinner size={20} /><span>Waiting for camera and MediaPipe models…</span></> : <><CameraOff size={22} /><span>{camState === 'error' ? 'Camera error — see message below' : 'Camera is off. Press Start tracking to begin face, hand or body tracking.'}</span></>}
                  </div>
                )}
                {camState === 'on' && <span className="vt-cam-live"><span className="vt-dot" />LIVE</span>}
              </div>
              {(camError || camWarning) && <div className="vt-cam-msg">{camError && <InfoNote tone="red">{camError}</InfoNote>}{camWarning && <InfoNote tone="amber">{camWarning}</InfoNote>}</div>}
              <div className="vt-cam-meta"><span>Tap Start tracking only when you want the camera on.</span><span>Switch tabs → camera stops</span><span>No recording unless you press Record</span></div>
            </div>

            <div className="vt-sidecards">
              <div className="vt-graph-card">
                <div className="vt-card-head"><strong><Activity size={14} />Live tracking graph</strong><span className="vt-muted">{trackStats.fps} fps · {trackStats.detectMs} ms</span></div>
                <TrackingGraph frameRef={liveFrameRef} active={camState === 'on'} />
              </div>
              <div className="vt-quick-card">
                <div className="vt-card-head"><strong><Zap size={14} />Quick actions</strong><span className="vt-muted">Hotkeys 1–5, 0 work too</span></div>
                <div className="vt-quick-grid">
                  <button type="button" className="chip" onClick={() => applyAction({ type: 'pose', value: 'stand-neutral' }, 'Quick action')}>Neutral pose</button>
                  <button type="button" className="chip" onClick={() => applyAction({ type: 'pose', value: 'sit-normal' }, 'Quick action')}>Sit</button>
                  <button type="button" className="chip" onClick={() => applyAction({ type: 'animation', value: 'anim-wave' }, 'Quick action')}>Wave</button>
                  <button type="button" className="chip" onClick={() => applyAction({ type: 'animation', value: 'anim-dance' }, 'Quick action')}>Dance</button>
                  <button type="button" className="chip" onClick={() => applyAction({ type: 'expression', value: 'happy' }, 'Quick action')}>Happy</button>
                  <button type="button" className="chip" onClick={() => applyAction({ type: 'expression', value: 'surprised' }, 'Quick action')}>Surprised</button>
                  <button type="button" className="chip" onClick={() => applyAction({ type: 'expression', value: 'angry' }, 'Quick action')}>Angry</button>
                  <button type="button" className="chip" onClick={() => applyAction({ type: 'toggleAccessory', value: 'cat-ears' }, 'Quick action')}>Cat ears</button>
                  <button type="button" className="chip" onClick={() => applyAction({ type: 'toggleAccessory', value: 'headphones' }, 'Quick action')}>Headphones</button>
                  <button type="button" className="chip" onClick={() => setScene({ background: 'green' })}>Green screen</button>
                  <button type="button" className="chip" onClick={() => setScene({ background: 'neon' })}>Neon stage</button>
                  <button type="button" className="chip" onClick={() => { stopVrmaPlayback(); setPoseOverride(null); setProject((p) => ({ ...p, activePoseId: 'stand-neutral', activeAnimationId: 'anim-idle', expressionMix: [{ id: 'neutral', weight: 1 }], manualFace: null })); setAnimationNonce((n) => n + 1); }}>Reset look</button>
                </div>
              </div>
            </div>
          </div>
        </main>

        {!floatPanel && <div className="vt-resizer" onPointerDown={(e) => startResize('right', e)} title="Drag to resize workspace panel" />}
        {floatPanel ? (
          <aside className="vt-right is-floating-dock">
            <div className="vt-docked-hint">
              <Pin size={16} />
              <span>“{wsTitle}” is in a floating panel.</span>
              <button type="button" className="btn btn-sm" onClick={dockPanel}><PanelRight size={13} />Dock panel</button>
            </div>
          </aside>
        ) : (
          <aside className="vt-right" style={{ width: layout.rightWidth }}>
            <div className="vt-panel-head">
              <div className="vt-panel-title">
                <div className="vt-panel-eyebrow">{activeWs.group}</div>
                <h2>{wsTitle}</h2>
                <p>{activeWs.hint}</p>
              </div>
              <div className="vt-panel-head-actions">
                <button type="button" className="vt-icon-btn" onClick={undockPanel} title="Float this workspace panel"><Pin size={15} /></button>
              </div>
            </div>
            <div className="vt-panel-scroll">{panelContent}</div>
          </aside>
        )}
      </div>

      {floatPanel && (
        <div className="vt-float-panel" style={{ left: floatPanel.x, top: floatPanel.y, width: floatPanel.w, height: floatPanel.h }}>
          <div className="vt-float-head" onPointerDown={startFloatDrag} title="Drag to move the floating panel">
            <div className="vt-float-title"><span className="vt-panel-eyebrow">{activeWs.group}</span><strong>{wsTitle}</strong></div>
            <div className="vt-float-actions">
              <button type="button" onClick={() => setFloatPanel((p) => (p ? { ...p, w: clampNum(p.w + 80, 320, Math.max(320, window.innerWidth - 16)) } : p))} title="Wider"><Maximize2 size={14} /></button>
              <button type="button" onClick={() => setFloatPanel((p) => (p ? { ...p, w: clampNum(p.w - 80, 320, Math.max(320, window.innerWidth - 16)) } : p))} title="Narrower"><Minimize2 size={14} /></button>
              <button type="button" onClick={dockPanel} title="Dock back to the right side"><PanelRight size={14} /></button>
            </div>
          </div>
          <div className="vt-panel-scroll">{panelContent}</div>
        </div>
      )}
    </div>
  );
}
