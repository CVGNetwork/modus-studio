// MODUS VTuber Studio — shared data model, defaults and browser persistence.

export type AvatarKind = '2d' | 'vrm' | 'gltf' | 'image';
export type HairStyle = 'long' | 'twin' | 'bob' | 'ponytail' | 'short' | 'bun';
export type OutfitStyle = 'hoodie' | 'jacket' | 'idol' | 'dress' | 'suit' | 'sweater';
export type EyeStyle = 'round' | 'sharp' | 'soft';

export type Look = {
  skin: string;
  hairColor: string;
  hairShade: string;
  hairStyle: HairStyle;
  eyeColor: string;
  eyeStyle: EyeStyle;
  outfit: OutfitStyle;
  outfitColor: string;
  outfitShade: string;
  accent: string;
  eyeGlow: number;
  blush: number;
};

export type Rig2DLandmark = { name: string; x: number; y: number };

export type Rig2D = {
  landmarks: Rig2DLandmark[];
  confidence: number;
  /** Alpha bounding box in normalized image coordinates. */
  bounds: { x: number; y: number; w: number; h: number };
  source: 'auto' | 'manual';
  meshWarp?: boolean;
  generatedAt?: string;
};

export type SpriteSheet = { cols: number; rows: number; frames: number; fps: number };

export type AvatarAsset = {
  id: string;
  name: string;
  kind: AvatarKind;
  builtin?: boolean;
  assetId?: string;
  url?: string;
  fileName?: string;
  format: string;
  note?: string;
  look?: Look;
  /** Format label for imported files: VRM, glTF, GLB, FBX, OBJ, image, sprite or MODUS. */
  sourceFormat?: string;
  /** Automatic 2D rig landmarks and optional mesh warp for PNG / sprite avatars. */
  rig2d?: Rig2D;
  /** Ask the renderer to build an approximate humanoid rig for an unrigged 3D mesh. */
  autoRig3d?: boolean;
  /** Animated sprite sheet layout. */
  sprite?: SpriteSheet;
};

export type BackgroundMode = 'transparent' | 'green' | 'dark' | 'neon' | 'sunset' | 'solid';

export type MotionSystemKey =
  | 'face' | 'eyes' | 'mouth' | 'head' | 'hands' | 'fingers' | 'arms' | 'legs' | 'body' | 'pose' | 'animation' | 'physics';

export type MotionSystemConfig = {
  enabled: boolean;
  /** 0..100. Higher priority wins when two systems control the same body part. */
  priority: number;
  /** 0.4..1.8 output multiplier. */
  sensitivity: number;
  /** 0..0.9 extra low-pass smoothing. */
  smoothing: number;
  /** 0..100 blend amount: how much of this system reaches the avatar. */
  blend: number;
};

export type MotionSettings = {
  poseEnabled: boolean;
  animationEnabled: boolean;
  systems: Record<MotionSystemKey, MotionSystemConfig>;
};

export type ExternalTrackingSettings = {
  enabled: boolean;
  url: string;
  mapFace: boolean;
  mapHands: boolean;
  mapBody: boolean;
  /** external-first replaces webcam data for mapped trackers; webcam-first fills only missing data. */
  priority: 'webcam-first' | 'external-first';
};

export type DesktopSettings = {
  enabled: boolean;
  typingReaction: boolean;
  mouseReaction: boolean;
  clickReaction: boolean;
  controllerReaction: boolean;
  typingAnimationId: string;
  clickExpressionId: string;
  idleAnimation: boolean;
  overlayMode: 'pip' | 'popup';
  background: 'transparent' | 'green' | 'scene';
};

export type Scene3DConfig = {
  background: BackgroundMode;
  bgColor: string;
  floor: boolean;
  shadows: boolean;
  ambient: number;
  keyLight: number;
  keyColor: string;
  rimLight: number;
  rimColor: string;
  outline: boolean;
};

export type CameraConfig = {
  zoom: number;
  panX: number;
  panY: number;
  orbitY: number;
  orbitX: number;
  targetY: number;
};

export type AvatarPlacement = {
  x: number;
  y: number;
  scale: number;
  rotY: number;
};

export type FaceState = {
  detected: boolean;
  yaw: number;
  pitch: number;
  roll: number;
  x: number;
  y: number;
  eyeOpenL: number;
  eyeOpenR: number;
  smile: number;
  mouthOpen: number;
  mouthWide: number;
  mouthRound: number;
  browUp: number;
  browDown: number;
  cheekPuff: number;
  gazeX: number;
  gazeY: number;
  confidence: number;
};

export type HandState = {
  detected: boolean;
  handedness: 'Left' | 'Right';
  confidence: number;
  /** Extension 0 (curled) .. 1 (straight) for thumb, index, middle, ring, little. */
  fingers: [number, number, number, number, number];
  pinch: number;
  gesture: string;
  gestureConfidence: number;
  /** Normalized hand position, -1..1 from the camera center; x is mirrored like a selfie. */
  x: number;
  y: number;
  rotation: number;
  size: number;
  landmarks: number[][];
};

export type HandsState = { left: HandState | null; right: HandState | null };

export type BodyState = {
  detected: boolean;
  visibility: number;
  centerX: number;
  centerY: number;
  scale: number;
  lean: number;
  bodyYaw: number;
  shoulderTilt: number;
  armL: { raise: number; spread: number; bend: number };
  armR: { raise: number; spread: number; bend: number };
  legL: { lift: number; bend: number };
  legR: { lift: number; bend: number };
  points: { x: number; y: number; z: number; v: number }[];
};

export type TrackingFrame = {
  face: FaceState | null;
  hands: HandsState;
  body: BodyState | null;
  ts: number;
};

export type TrackingSettings = {
  faceEnabled: boolean;
  handsEnabled: boolean;
  bodyEnabled: boolean;
  mirror: boolean;
  showLandmarks: boolean;
  showSkeleton: boolean;
  cameraId: string;
  resolution: '480' | '720' | '1080';
  fps: number;
  sensitivity: number;
  faceSensitivity: number;
  handSensitivity: number;
  bodySensitivity: number;
  smoothing: number;
  deadZone: number;
  amplification: number;
  blinkSensitivity: number;
  mouthSensitivity: number;
  expressionThreshold: number;
  confidenceThreshold: number;
  poseSensitivity: number;
  prediction: number;
  gestureEnabled: boolean;
  gestureDelayMs: number;
  gestureCooldownMs: number;
  gestureConfidence: number;
  delegate: 'GPU' | 'CPU';
  calibrate: { yaw: number; pitch: number; roll: number; eyeOpen: number; gazeX: number; gazeY: number };
  showGuides: boolean;
  /** 0..1 extra jitter reduction in the tracking filter. */
  jitterReduction: number;
  /** Hold the last valid pose for a short time when detection drops out. */
  occlusionPrediction: boolean;
  /** Preview brightness and contrast for the camera view and detection pass. */
  brightness: number;
  contrast: number;
};

export type TrackingProfile = {
  id: string;
  name: string;
  builtin?: boolean;
  description: string;
  settings: Partial<TrackingSettings>;
};

export type ExpressionParams = {
  eyeOpen: number; // 0..1 multiplier
  eyeSmile: number; // 0..1
  browUp: number;
  browAngle: number; // -1 angry/down-inner .. +1 soft/worried
  mouthOpen: number;
  mouthSmile: number; // -1 frown .. +1 smile
  mouthRound: number;
  blush: number;
  tongue: number;
  tear: number;
  sweat: number;
  sparkle: number;
};

export type ExpressionDef = {
  id: string;
  name: string;
  params: ExpressionParams;
  vrm?: Record<string, number>;
  description: string;
};

export type ExpressionLayer = { id: string; weight: number };

/** Two-dimensional arm pose. Angles are degrees outward from straight down. */
export type Pose2D = {
  /** left upper arm, left forearm bend, right upper arm, right forearm bend */
  arms: [number, number, number, number];
  lean: number;
  bodyY: number;
  headTilt: number;
  legs?: number;
  /** Optional prop drawn with the 2D rig. */
  prop?: 'controller' | 'phone' | 'mic' | 'heart' | 'star' | 'none';
};

export type VrmBoneName =
  | 'hips' | 'spine' | 'chest' | 'upperChest' | 'neck' | 'head' | 'leftEye' | 'rightEye'
  | 'leftShoulder' | 'leftUpperArm' | 'leftLowerArm' | 'leftHand'
  | 'rightShoulder' | 'rightUpperArm' | 'rightLowerArm' | 'rightHand'
  | 'leftUpperLeg' | 'leftLowerLeg' | 'leftFoot'
  | 'rightUpperLeg' | 'rightLowerLeg' | 'rightFoot';

export type PoseDef = {
  id: string;
  name: string;
  category: string;
  description: string;
  arms2d: Pose2D;
  /** Degrees around normalized VRM humanoid bones. */
  bones?: Partial<Record<VrmBoneName, [number, number, number]>>;
  /** Vertical / horizontal offset of the normalized hips node, in meters. */
  hipsOffset?: [number, number, number];
  expression?: string;
  favoriteDefault?: boolean;
};

export type AccessoryAnchor = 'head' | 'face' | 'ears' | 'neck' | 'chest' | 'shoulders' | 'back' | 'hand' | 'waist';

export type AccessoryDef = {
  id: string;
  name: string;
  category: string;
  anchor: AccessoryAnchor;
  color: string;
  accent?: string;
  description: string;
  physics?: boolean;
};

export type EquippedAccessory = {
  id: string;
  accessoryId: string;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  scale: number;
  rotation: number;
  color?: string;
  visible: boolean;
};

export type HairPhysics = {
  enabled: boolean;
  hair: boolean;
  clothing: boolean;
  accessories: boolean;
  tail: boolean;
  gravity: number;
  wind: number;
  stiffness: number;
  damping: number;
  elasticity: number;
};

export type AnimationDef = {
  id: string;
  name: string;
  category: string;
  description: string;
  loop: boolean;
  duration: number;
  /** Pose offsets layered over the current pose. */
  motion: 'idle' | 'breathe' | 'sway' | 'wave' | 'talk' | 'walk' | 'run' | 'dance' | 'jump' | 'laugh' | 'cry' | 'point' | 'celebrate' | 'sit' | 'react';
  intensity: number;
  /** Custom keyframes. When present they replace the procedural motion curve. */
  keyframes?: AnimationKeyframe[];
};

export type AnimationKeyframe = {
  t: number;
  pose?: Partial<Pose2D>;
  expression?: Partial<ExpressionParams>;
};

export type MotionFrame = {
  t: number;
  face: FaceState | null;
  hands: HandsState;
  body: BodyState | null;
  expression?: string;
  pose?: string;
};

export type MotionClip = {
  id: string;
  name: string;
  duration: number;
  fps: number;
  createdAt: string;
  frames: MotionFrame[];
  source: 'webcam' | 'imported' | 'pose';
  fpsPlayback?: number;
  loop?: boolean;
  mirror?: boolean;
  trimStart?: number;
  trimEnd?: number;
};

export type GestureAction =
  | { type: 'pose'; value: string }
  | { type: 'expression'; value: string }
  | { type: 'animation'; value: string }
  | { type: 'toggleAccessory'; value: string }
  | { type: 'background'; value: BackgroundMode }
  | { type: 'togglePhysics'; value: 'on' | 'off' }
  | { type: 'hotkey'; value: string }
  | { type: 'none' };

export type GestureBinding = {
  id: string;
  gesture: string;
  hand: 'left' | 'right' | 'either';
  combo?: string;
  action: GestureAction;
  enabled: boolean;
};

export type HotkeyBinding = {
  id: string;
  key: string;
  action: GestureAction;
  enabled: boolean;
};

export type VtuberPlugin = {
  id: string;
  name: string;
  version: string;
  developer: string;
  description: string;
  category: string;
  enabled: boolean;
  actions: { id: string; label: string; action: GestureAction }[];
  installedAt: string;
};

export type OutputSettings = {
  resolution: '720' | '1080';
  fps: 30 | 60;
  background: 'scene' | 'transparent' | 'green';
  mirror: boolean;
  showBanner: boolean;
  bannerText: string;
};

export type CreativeMode = 'drawing' | 'painting' | 'modeling' | 'programming' | 'music' | 'gaming' | 'desktop';
export type DrawingSettings = {
  enabled: boolean;
  mode: CreativeMode;
  /** 0..100: how strongly the pointer drives the arm pose. */
  armInfluence: number;
  showPen: boolean;
  penColor: string;
  penSize: number;
  monitorVisible: boolean;
  monitorX: number;
  monitorY: number;
  monitorW: number;
  monitorH: number;
};

export type AudioLipSyncSettings = {
  enabled: boolean;
  /** Microphone input gain 0.5..3. */
  gain: number;
  /** 0.2..2 mapping multiplier. */
  sensitivity: number;
  /** 0..0.9 smoothing. */
  smoothing: number;
  /** Combine microphone lip opening with camera mouth tracking. */
  combineWithCamera: boolean;
};

export type SfxName = 'chime' | 'pop' | 'coin' | 'whoosh' | 'fail' | 'sparkle';
export type AutomationFxType = 'spawn' | 'message' | 'bounce' | 'confetti';
export type AutomationFx = { seq: number; type: AutomationFxType; text?: string; power?: number };
export type AutomationEvent = { eventKind: string; user?: string; text?: string; reward?: string; amount?: number; ts: number };
export type AutomationTriggerType = 'event' | 'timer' | 'key' | 'gesture' | 'manual';
export type AutomationTrigger = {
  type: AutomationTriggerType;
  /** For event triggers: follow, subscriber, gift, donation, cheer, raid, chat, redeem, superchat, membership, stream_start, stream_end, api. */
  eventKind?: string;
  /** Optional text, user, reward or amount filter. */
  match?: string;
  key?: string;
  gesture?: string;
  intervalSec?: number;
};
export type AutomationCondition = {
  enabled: boolean;
  field: 'eventKind' | 'user' | 'text' | 'reward' | 'amount';
  op: 'contains' | 'equals' | 'gt' | 'lt';
  value: string;
};
export type AutomationActionType =
  | 'expression' | 'pose' | 'animation' | 'accessory' | 'background' | 'physics' | 'sound' | 'spawn' | 'message' | 'bounce' | 'confetti';
export type AutomationAction = {
  id: string;
  type: AutomationActionType;
  value?: string;
  /** Delay before this action runs, relative to the previous action. */
  delayMs?: number;
};
export type AutomationWorkflow = {
  id: string;
  name: string;
  description?: string;
  enabled: boolean;
  trigger: AutomationTrigger;
  condition: AutomationCondition;
  actions: AutomationAction[];
  cooldownMs: number;
  /** Node positions for the visual editor, keyed by node id. */
  layout?: Record<string, { x: number; y: number }>;
  builtin?: boolean;
};
export type AutomationSettings = {
  enabled: boolean;
  /** Optional external event WebSocket that sends JSON automation events. */
  wsEnabled: boolean;
  wsUrl: string;
  workflows: AutomationWorkflow[];
};
export type MidiBinding = {
  id: string;
  kind: 'note' | 'cc';
  channel: number;
  number: number;
  action: GestureAction;
  enabled: boolean;
};
export type MidiSettings = {
  enabled: boolean;
  bindings: MidiBinding[];
};
export type EmoteDef = {
  id: string;
  name: string;
  icon: string;
  poseId: string;
  expressionId: string;
  animationId: string;
  sound: SfxName | 'none';
  fx: AutomationFxType | 'none';
  message?: string;
  hotkey?: string;
  builtin?: boolean;
};
export type VtuberProject = {
  version: 1;
  uiMode: 'simple' | 'advanced' | 'creator' | 'professional';
  name: string;
  activeAvatarId: string;
  customAvatars: AvatarAsset[];
  customExpressions: ExpressionDef[];
  customAnimations: AnimationDef[];
  vrmaClips: VrmaClip[];
  look: Look;
  expressionMix: ExpressionLayer[];
  manualFace: Partial<ExpressionParams> | null;
  activePoseId: string;
  customPoses: PoseDef[];
  favoritePoses: string[];
  activeAnimationId: string;
  animationSpeed: number;
  animationIntensity: number;
  accessories: EquippedAccessory[];
  camera: CameraConfig;
  placement: AvatarPlacement;
  scene: Scene3DConfig;
  physics: HairPhysics;
  poseTransitionMs: number;
  tracking: TrackingSettings;
  customProfiles: TrackingProfile[];
  gestureBindings: GestureBinding[];
  hotkeys: HotkeyBinding[];
  motionClips: MotionClip[];
  output: OutputSettings;
  expressionHotkeys: Record<string, string>;
  plugins: VtuberPlugin[];
  externalTrackingUrl: string;
  expressionAuto: boolean;
  motion: MotionSettings;
  external: ExternalTrackingSettings;
  desktop: DesktopSettings;
  drawing: DrawingSettings;
  audioLip: AudioLipSyncSettings;
  automation: AutomationSettings;
  midi: MidiSettings;
  emotes: EmoteDef[];
};

export type VrmaClip = {
  id: string;
  name: string;
  assetId?: string;
  builtinUrl?: string;
};

export const STORAGE_KEY = 'modus.vtuber.project.v1';
export const OUTPUT_CHANNEL = 'modus-vtuber-output-v1';
export const OUTPUT_STATE_KEY = 'modus.vtuber.output.state.v1';

export const DEFAULT_LOOK: Look = {
  skin: '#ffe3d2',
  hairColor: '#181820',
  hairShade: '#0b0b12',
  hairStyle: 'ponytail',
  eyeColor: '#ff3b4e',
  eyeStyle: 'round',
  outfit: 'jacket',
  outfitColor: '#1b1b22',
  outfitShade: '#101015',
  accent: '#ff2333',
  eyeGlow: 0.65,
  blush: 0.35,
};

export const BUILTIN_AVATARS: AvatarAsset[] = [
  {
    id: 'modus-aki', name: 'Aki · MODUS 2D rig', kind: '2d', builtin: true,
    format: 'MODUS 2D vector rig', note: 'Built-in rigged 2D avatar with hair, clothing, eye and mouth physics.',
    look: { ...DEFAULT_LOOK },
  },
  {
    id: 'modus-nova', name: 'Nova · MODUS 2D rig', kind: '2d', builtin: true,
    format: 'MODUS 2D vector rig', note: 'Built-in rigged 2D avatar. Star theme with twin tails.',
    look: {
      ...DEFAULT_LOOK, skin: '#f3d2c4', hairColor: '#e8e4ff', hairShade: '#b7b0e8', hairStyle: 'twin',
      eyeColor: '#35d7ff', eyeStyle: 'soft', outfit: 'idol', outfitColor: '#f4f1ff', outfitShade: '#c9c2ee', accent: '#ff5bd7',
      eyeGlow: 0.8, blush: 0.5,
    },
  },
  {
    id: 'modus-rei', name: 'Rei · MODUS 2D rig', kind: '2d', builtin: true,
    format: 'MODUS 2D vector rig', note: 'Built-in rigged 2D avatar. Sharp eyes, long hair and jacket.',
    look: {
      ...DEFAULT_LOOK, skin: '#eac2a8', hairColor: '#2b1a3d', hairShade: '#170d23', hairStyle: 'long',
      eyeColor: '#ffb347', eyeStyle: 'sharp', outfit: 'hoodie', outfitColor: '#521b2c', outfitShade: '#2f0e18', accent: '#ff8a3d',
      eyeGlow: 0.4, blush: 0.25,
    },
  },
  {
    id: 'vrm-sample-pixiv', name: 'Pixiv VRM 1.0 sample', kind: 'vrm', builtin: true,
    url: '/vtuber/VRM1_Constraint_Twist_Sample.vrm', fileName: 'VRM1_Constraint_Twist_Sample.vrm',
    format: 'VRM 1.0 · sample', note: 'Official pixiv sample. VRM Public License 1.0, (c) 2022 pixiv Inc. Bundled for 3D load testing.',
  },
];

export const DEFAULT_TRACKING: TrackingSettings = {
  faceEnabled: true,
  handsEnabled: false,
  bodyEnabled: false,
  mirror: true,
  showLandmarks: false,
  showSkeleton: false,
  cameraId: '',
  resolution: '480',
  fps: 24,
  sensitivity: 1,
  faceSensitivity: 1,
  handSensitivity: 1,
  bodySensitivity: 1,
  smoothing: 0.35,
  deadZone: 0.04,
  amplification: 1,
  blinkSensitivity: 1,
  mouthSensitivity: 1,
  expressionThreshold: 0.35,
  confidenceThreshold: 0.5,
  poseSensitivity: 1,
  prediction: 0.12,
  gestureEnabled: true,
  gestureDelayMs: 120,
  gestureCooldownMs: 800,
  gestureConfidence: 0.6,
  delegate: 'GPU',
  calibrate: { yaw: 0, pitch: 0, roll: 0, eyeOpen: 1, gazeX: 0, gazeY: 0 },
  showGuides: false,
  jitterReduction: 0,
  occlusionPrediction: false,
  brightness: 1,
  contrast: 1,
};

export const MOTION_SYSTEM_KEYS: MotionSystemKey[] = ['face', 'eyes', 'mouth', 'head', 'hands', 'fingers', 'arms', 'legs', 'body', 'pose', 'animation', 'physics'];

export const DEFAULT_MOTION: MotionSettings = {
  poseEnabled: true,
  animationEnabled: true,
  systems: {
    face: { enabled: true, priority: 70, sensitivity: 1, smoothing: 0.2, blend: 100 },
    eyes: { enabled: true, priority: 72, sensitivity: 1, smoothing: 0.2, blend: 100 },
    mouth: { enabled: true, priority: 72, sensitivity: 1, smoothing: 0.15, blend: 100 },
    head: { enabled: true, priority: 75, sensitivity: 1, smoothing: 0.25, blend: 100 },
    hands: { enabled: true, priority: 80, sensitivity: 1, smoothing: 0.25, blend: 100 },
    fingers: { enabled: true, priority: 80, sensitivity: 1, smoothing: 0.2, blend: 100 },
    arms: { enabled: true, priority: 65, sensitivity: 1, smoothing: 0.3, blend: 100 },
    legs: { enabled: true, priority: 60, sensitivity: 1, smoothing: 0.3, blend: 100 },
    body: { enabled: true, priority: 70, sensitivity: 1, smoothing: 0.3, blend: 100 },
    pose: { enabled: true, priority: 70, sensitivity: 1, smoothing: 0, blend: 100 },
    animation: { enabled: true, priority: 50, sensitivity: 1, smoothing: 0, blend: 100 },
    physics: { enabled: true, priority: 50, sensitivity: 1, smoothing: 0, blend: 100 },
  },
};

export const DEFAULT_EXTERNAL: ExternalTrackingSettings = {
  enabled: false,
  url: '',
  mapFace: true,
  mapHands: true,
  mapBody: true,
  priority: 'external-first',
};

export const DEFAULT_DESKTOP: DesktopSettings = {
  enabled: false,
  typingReaction: true,
  mouseReaction: true,
  clickReaction: true,
  controllerReaction: true,
  typingAnimationId: 'anim-talk',
  clickExpressionId: 'happy',
  idleAnimation: true,
  overlayMode: 'pip',
  background: 'transparent',
};

export const DEFAULT_DRAWING: DrawingSettings = {
  enabled: false,
  mode: 'drawing',
  armInfluence: 75,
  showPen: true,
  penColor: '#ff3345',
  penSize: 6,
  monitorVisible: false,
  monitorX: 4,
  monitorY: 4,
  monitorW: 30,
  monitorH: 32,
};

export const DEFAULT_AUDIO_LIP: AudioLipSyncSettings = {
  enabled: false,
  gain: 1.4,
  sensitivity: 1.2,
  smoothing: 0.35,
  combineWithCamera: true,
};

export const DEFAULT_AUTOMATION: AutomationSettings = {
  enabled: true,
  wsEnabled: false,
  wsUrl: '',
  workflows: [],
};

export const DEFAULT_MIDI: MidiSettings = {
  enabled: false,
  bindings: [],
};

export const DEFAULT_PHYSICS: HairPhysics = {
  enabled: true,
  hair: true,
  clothing: true,
  accessories: true,
  tail: true,
  gravity: 0.55,
  wind: 0.25,
  stiffness: 0.6,
  damping: 0.55,
  elasticity: 1,
};

export const DEFAULT_SCENE: Scene3DConfig = {
  background: 'neon',
  bgColor: '#0b0b10',
  floor: true,
  shadows: true,
  ambient: 0.7,
  keyLight: 1.5,
  keyColor: '#ffe7d6',
  rimLight: 1.3,
  rimColor: '#ff2333',
  outline: true,
};

export const DEFAULT_CAMERA: CameraConfig = {
  zoom: 1,
  panX: 0,
  panY: 0,
  orbitY: 0,
  orbitX: 0,
  targetY: 1.15,
};

export const DEFAULT_PLACEMENT: AvatarPlacement = { x: 0, y: 0, scale: 1, rotY: 0 };

export const DEFAULT_OUTPUT: OutputSettings = {
  resolution: '720',
  fps: 30,
  background: 'scene',
  mirror: false,
  showBanner: false,
  bannerText: '',
};

export const DEFAULT_PROJECT: VtuberProject = {
  version: 1,
  name: 'My VTuber Studio',
  activeAvatarId: 'modus-aki',
  customAvatars: [],
  customExpressions: [],
  customAnimations: [],
  vrmaClips: [{ id: 'vrma-pixiv-test', name: 'Pixiv VRM Animation sample (test.vrma)', builtinUrl: '/vtuber/test.vrma' }],
  look: { ...DEFAULT_LOOK },
  expressionMix: [{ id: 'neutral', weight: 1 }],
  manualFace: null,
  activePoseId: 'stand-neutral',
  customPoses: [],
  favoritePoses: ['stand-neutral', 'social-wave', 'gaming-controller'],
  activeAnimationId: 'anim-idle',
  animationSpeed: 1,
  animationIntensity: 0.65,
  accessories: [],
  camera: { ...DEFAULT_CAMERA },
  placement: { ...DEFAULT_PLACEMENT },
  scene: { ...DEFAULT_SCENE },
  physics: { ...DEFAULT_PHYSICS },
  poseTransitionMs: 350,
  tracking: { ...DEFAULT_TRACKING, calibrate: { ...DEFAULT_TRACKING.calibrate } },
  customProfiles: [],
  gestureBindings: [
    { id: 'gb-peace', gesture: 'peace', hand: 'either', action: { type: 'pose', value: 'social-peace' }, enabled: true },
    { id: 'gb-thumbs-up', gesture: 'thumbs_up', hand: 'either', action: { type: 'expression', value: 'happy' }, enabled: true },
    { id: 'gb-open-palm', gesture: 'open_palm', hand: 'either', action: { type: 'animation', value: 'anim-wave' }, enabled: true },
  ],
  hotkeys: [
    { id: 'hk-1', key: '1', action: { type: 'pose', value: 'stand-hands-on-hips' }, enabled: true },
    { id: 'hk-2', key: '2', action: { type: 'pose', value: 'social-wave' }, enabled: true },
    { id: 'hk-3', key: '3', action: { type: 'expression', value: 'happy' }, enabled: true },
    { id: 'hk-4', key: '4', action: { type: 'expression', value: 'surprised' }, enabled: true },
    { id: 'hk-5', key: '5', action: { type: 'animation', value: 'anim-dance' }, enabled: true },
    { id: 'hk-0', key: '0', action: { type: 'pose', value: 'stand-neutral' }, enabled: true },
  ],
  motionClips: [],
  output: { ...DEFAULT_OUTPUT },
  expressionHotkeys: {},
  plugins: [],
  externalTrackingUrl: '',
  expressionAuto: true,
  motion: { poseEnabled: true, animationEnabled: true, systems: Object.fromEntries(MOTION_SYSTEM_KEYS.map((k) => [k, { ...DEFAULT_MOTION.systems[k] }])) as MotionSettings['systems'] },
  external: { ...DEFAULT_EXTERNAL },
  desktop: { ...DEFAULT_DESKTOP },
  uiMode: 'advanced',
  drawing: { ...DEFAULT_DRAWING },
  audioLip: { ...DEFAULT_AUDIO_LIP },
  automation: { ...DEFAULT_AUTOMATION, workflows: [] },
  midi: { ...DEFAULT_MIDI, bindings: [] },
  emotes: [],
};

export function defaultProject(): VtuberProject {
  return JSON.parse(JSON.stringify(DEFAULT_PROJECT)) as VtuberProject;
}

export function mergeProject(raw: any): VtuberProject {
  const base = defaultProject();
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    ...raw,
    version: 1,
    customAvatars: Array.isArray(raw.customAvatars) ? raw.customAvatars : [],
    customExpressions: Array.isArray(raw.customExpressions) ? raw.customExpressions : [],
    customAnimations: Array.isArray(raw.customAnimations) ? raw.customAnimations : [],
    vrmaClips: Array.isArray(raw.vrmaClips) && raw.vrmaClips.length ? raw.vrmaClips : base.vrmaClips,
    look: { ...base.look, ...(raw.look || {}) },
    expressionMix: Array.isArray(raw.expressionMix) && raw.expressionMix.length ? raw.expressionMix : base.expressionMix,
    accessories: Array.isArray(raw.accessories) ? raw.accessories : [],
    customPoses: Array.isArray(raw.customPoses) ? raw.customPoses : [],
    camera: { ...base.camera, ...(raw.camera || {}) },
    placement: { ...base.placement, ...(raw.placement || {}) },
    scene: { ...base.scene, ...(raw.scene || {}) },
    physics: { ...base.physics, ...(raw.physics || {}) },
    tracking: { ...base.tracking, ...(raw.tracking || {}), calibrate: { ...base.tracking.calibrate, ...(raw.tracking?.calibrate || {}) } },
    customProfiles: Array.isArray(raw.customProfiles) ? raw.customProfiles : [],
    gestureBindings: Array.isArray(raw.gestureBindings) ? raw.gestureBindings : base.gestureBindings,
    hotkeys: Array.isArray(raw.hotkeys) ? raw.hotkeys : base.hotkeys,
    motionClips: Array.isArray(raw.motionClips) ? raw.motionClips : [],
    expressionHotkeys: raw.expressionHotkeys && typeof raw.expressionHotkeys === 'object' ? raw.expressionHotkeys : {},
    plugins: Array.isArray(raw.plugins) ? raw.plugins : [],
    output: { ...base.output, ...(raw.output || {}) },
    favoritePoses: Array.isArray(raw.favoritePoses) ? raw.favoritePoses : base.favoritePoses,
    motion: mergeMotion(raw.motion),
    external: { ...base.external, ...(raw.external && typeof raw.external === 'object' ? raw.external : {}) },
    desktop: { ...base.desktop, ...(raw.desktop && typeof raw.desktop === 'object' ? raw.desktop : {}) },
    uiMode: ['simple', 'advanced', 'creator', 'professional'].includes(raw.uiMode) ? raw.uiMode : 'advanced',
    drawing: { ...base.drawing, ...(raw.drawing && typeof raw.drawing === 'object' ? raw.drawing : {}) },
    audioLip: { ...base.audioLip, ...(raw.audioLip && typeof raw.audioLip === 'object' ? raw.audioLip : {}) },
    automation: { ...base.automation, ...(raw.automation && typeof raw.automation === 'object' ? raw.automation : {}), workflows: Array.isArray(raw.automation?.workflows) ? raw.automation.workflows : [] },
    midi: { ...base.midi, ...(raw.midi && typeof raw.midi === 'object' ? raw.midi : {}), bindings: Array.isArray(raw.midi?.bindings) ? raw.midi.bindings : [] },
    emotes: Array.isArray(raw.emotes) ? raw.emotes : [],
  };
}

export function mergeMotion(raw: any): MotionSettings {
  const base = DEFAULT_MOTION;
  const out: MotionSettings = {
    poseEnabled: raw?.poseEnabled !== false,
    animationEnabled: raw?.animationEnabled !== false,
    systems: {} as MotionSettings['systems'],
  };
  for (const key of MOTION_SYSTEM_KEYS) {
    const d = base.systems[key];
    const r = raw?.systems?.[key];
    out.systems[key] = {
      enabled: r?.enabled !== false,
      priority: clampNum(Number(r?.priority ?? d.priority), 0, 100),
      sensitivity: clampNum(Number(r?.sensitivity ?? d.sensitivity), 0.4, 1.8),
      smoothing: clampNum(Number(r?.smoothing ?? d.smoothing), 0, 0.9),
      blend: clampNum(Number(r?.blend ?? d.blend), 0, 100),
    };
  }
  return out;
}

export function loadProject(): VtuberProject {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultProject();
    return mergeProject(JSON.parse(raw));
  } catch {
    return defaultProject();
  }
}

export function saveProject(project: VtuberProject) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(project)); } catch { /* quota or private mode */ }
}

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

export function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Number.isFinite(v) ? v : min));
}

export function uid(prefix = 'vt'): string {
  const r = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 10) : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${r}`;
}
