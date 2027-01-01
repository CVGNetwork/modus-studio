// MODUS VTuber Studio — shared state contract between the studio and the pop-out output window.
import type {
  AnimationDef, AvatarAsset, AvatarPlacement, CameraConfig, DesktopSettings, EquippedAccessory, ExpressionParams, HairPhysics, Look, MotionSettings, Pose2D,
  Scene3DConfig, TrackingFrame,
} from './types';
import type { DesktopActivity } from './motion';

export type OutputVrma = { url: string; name: string; speed: number; playing: boolean; seq: number };

export type VtuberOutputState = {
  ts: number;
  avatar: AvatarAsset;
  look: Look;
  expression: ExpressionParams;
  customExpressions: Record<string, number>;
  poseTarget: Pose2D;
  poseTransitionMs: number;
  animationId: string;
  animationSpeed: number;
  animationIntensity: number;
  animationNonce: number;
  customAnimations: AnimationDef[];
  accessories: EquippedAccessory[];
  physics: HairPhysics;
  scene: Scene3DConfig;
  camera: CameraConfig;
  placement: AvatarPlacement;
  mirror: boolean;
  resolution: '720' | '1080';
  outputBackground: 'scene' | 'transparent' | 'green';
  outputMirror: boolean;
  showBanner: boolean;
  bannerText: string;
  vrma: OutputVrma | null;
  live: TrackingFrame;
  override: TrackingFrame | null;
  motion: MotionSettings;
  activity: DesktopActivity;
  desktopActive?: boolean;
  desktopBackground?: DesktopSettings['background'];
  lipSync?: { open: number; wide: number; round: number; viseme: string };
};

export type OutputMessage =
  | { type: 'state'; state: VtuberOutputState }
  | { type: 'hello' };
