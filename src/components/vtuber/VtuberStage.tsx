// MODUS VTuber Studio — live stage component. Renders the 2D vector rig, PNG image avatar or
// VRM/glTF 3D model every frame, applies pose blending, procedural animation, expression
// composition, idle blinking and tracking input. Exposes capture helpers for recording and output.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type {
  AnimationDef, AutomationFx, AvatarAsset, AvatarPlacement, CameraConfig, DrawingSettings, EquippedAccessory, ExpressionParams, HairPhysics, Look, MotionSettings, Pose2D,
  Scene3DConfig, TrackingFrame,
} from '../../lib/vtuber/types';
import { DEFAULT_MOTION, clampNum } from '../../lib/vtuber/types';
import { ANIMATION_BY_ID } from '../../lib/vtuber/data';
import { Renderer2D, composeFaceParams, type BackgroundOverride } from '../../lib/vtuber/render2d';
import { Renderer3D, type ModelInfo, type VrmaInfo } from '../../lib/vtuber/render3d';
import { applyAnimation, combineExpression, lerpPose } from '../../lib/vtuber/animation';
import { NEUTRAL_POSE, emptyDesktopActivity, maskFrameForMotion, systemOn, type DesktopActivity } from '../../lib/vtuber/motion';

export type StageStats = {
  fps: number;
  frameMs: number;
  mode: '2d' | 'vrm' | 'gltf' | 'image';
  resolution: string;
  renderer: string;
};

export type VtuberStageHandle = {
  getCanvas(): HTMLCanvasElement | null;
  captureStream(fps?: number): MediaStream | null;
  snapshot(): string | null;
  loadVrma(url: string, name?: string): Promise<VrmaInfo>;
  stopVrma(): void;
  setVrmaPlayback(speed: number, playing: boolean): void;
  getVrma(): { name: string; duration: number } | null;
  getModelInfo(): ModelInfo | null;
  setMeshVisible(index: number, visible: boolean): void;
};

export type DrawingInput = {
  x: number; y: number; pressure: number; tiltX: number; tiltY: number; twist: number; buttons: number; down: boolean; active: boolean; pointerType: string;
};
export type LipSyncValues = { open: number; wide: number; round: number; level: number; viseme: string };

export type VtuberStageProps = {
  avatar: AvatarAsset;
  look: Look;
  image?: HTMLImageElement | null;
  expression: ExpressionParams;
  customExpressions?: Record<string, number>;
  poseTarget: Pose2D;
  poseTransitionMs: number;
  animationId: string;
  animationSpeed: number;
  animationIntensity: number;
  animationNonce?: number;
  customAnimations?: AnimationDef[];
  accessories: EquippedAccessory[];
  physics: HairPhysics;
  scene: Scene3DConfig;
  camera: CameraConfig;
  placement: AvatarPlacement;
  mirror: boolean;
  showSkeleton?: boolean;
  backgroundOverride?: BackgroundOverride;
  resolution: '720' | '1080';
  motion?: MotionSettings;
  activityRef?: { current: DesktopActivity };
  drawing?: DrawingSettings;
  drawingInputRef?: { current: DrawingInput | null };
  lipSyncRef?: { current: LipSyncValues };
  fxRef?: { current: AutomationFx | null };
  monitorStream?: MediaStream | null;
  liveFrameRef: { current: TrackingFrame };
  overrideFrameRef?: { current: TrackingFrame | null };
  pointerLookRef?: { current: { x: number; y: number } | null };
  transparentShell?: boolean;
  showOverlay?: boolean;
  onModelInfo?: (avatarId: string, info: ModelInfo | null, error: string | null) => void;
  onAnimationFinished?: (animationId: string) => void;
  onStats?: (stats: StageStats) => void;
};

const emptyFrame = (): TrackingFrame => ({ face: null, hands: { left: null, right: null }, body: null, ts: 0 });

// ---------- Stage FX layer: thrown physics objects, confetti, message bubbles, drawing pen ----------
type FxParticle = { el: HTMLSpanElement; x: number; y: number; vx: number; vy: number; rot: number; vr: number; scale: number; life: number; maxLife: number };

function StageFxLayer(props: {
  fxRef?: { current: AutomationFx | null };
  drawingInputRef?: { current: DrawingInput | null };
  drawing?: DrawingSettings;
}) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const particlesRef = useRef<HTMLDivElement | null>(null);
  const penRef = useRef<HTMLDivElement | null>(null);
  const settingsRef = useRef(props.drawing); settingsRef.current = props.drawing;
  const [bubble, setBubble] = useState('');
  const bubbleRef = useRef(''); bubbleRef.current = bubble;
  const bubbleUntilRef = useRef(0);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastSeq = 0;
    const particles: FxParticle[] = [];
    const spawnParticle = (text: string, kind: 'spawn' | 'confetti', width: number, height: number, power: number) => {
      const host = particlesRef.current;
      if (!host) return;
      const emojis = ['🎉', '✨', '💖', '⭐', '🎊'];
      const count = kind === 'confetti' ? 20 : 1;
      for (let i = 0; i < count; i++) {
        const el = document.createElement('span');
        el.className = 'vt-fx-particle';
        el.textContent = kind === 'confetti' ? emojis[i % emojis.length] : text;
        host.appendChild(el);
        const spread = (Math.random() - 0.5) * 2;
        const p: FxParticle = kind === 'confetti'
          ? { el, x: Math.random() * width, y: -30 - Math.random() * 160, vx: spread * 90, vy: 120 + Math.random() * 220, rot: Math.random() * 360, vr: (Math.random() - 0.5) * 520, scale: 0.7 + Math.random() * 0.7, life: 0, maxLife: 4.5 + Math.random() * 1.5 }
          : { el, x: width * (0.46 + Math.random() * 0.08), y: height * 0.72, vx: spread * 260, vy: -(430 + Math.random() * 240) * power, rot: (Math.random() - 0.5) * 30, vr: (Math.random() - 0.5) * 240, scale: 1.25, life: 0, maxLife: 3.2 };
        el.style.fontSize = `${Math.round(Math.max(22, Math.min(width, height) * 0.055) * p.scale)}px`;
        particles.push(p);
      }
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const layer = layerRef.current;
      if (!layer) return;
      const width = layer.clientWidth || 1280, height = layer.clientHeight || 720;
      const fx = props.fxRef?.current;
      if (fx && fx.seq !== lastSeq) {
        lastSeq = fx.seq;
        if (fx.type === 'message' && fx.text) { setBubble(fx.text); bubbleUntilRef.current = now + 3200; }
        else if (fx.type === 'spawn') spawnParticle(fx.text || '✨', 'spawn', width, height, Math.max(0.4, fx.power ?? 1));
        else if (fx.type === 'confetti') spawnParticle('', 'confetti', width, height, 1);
      }
      if (bubbleRef.current && now > bubbleUntilRef.current) setBubble('');
      // Drawing pen indicator follows the pointer and shows pressure as a ring.
      const pen = penRef.current; const di = props.drawingInputRef?.current; const ds = settingsRef.current;
      if (pen) {
        const show = Boolean(ds?.enabled && ds.showPen && di?.active);
        pen.style.display = show ? 'block' : 'none';
        if (show && di) {
          pen.style.left = `${(di.x * 100).toFixed(2)}%`; pen.style.top = `${(di.y * 100).toFixed(2)}%`;
          const ring = pen.firstElementChild as HTMLElement | null;
          if (ring) { ring.style.borderColor = ds?.penColor || '#ff3345'; ring.style.transform = `translate(-50%, -50%) scale(${(0.7 + di.pressure * 1.1).toFixed(2)})`; ring.style.opacity = di.down ? '1' : '0.65'; }
          pen.dataset.pressure = di.pressure.toFixed(2);
          pen.dataset.tilt = `${Math.round(di.tiltX)},${Math.round(di.tiltY)}`;
        }
      }
      // Physics-like integration: gravity, velocity, floor bounce, friction and rotation.
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt;
        p.vy += 980 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        const floor = height * 0.9;
        if (p.y > floor) {
          p.y = floor;
          if (Math.abs(p.vy) > 70) p.vy = -p.vy * 0.52; else { p.vy = 0; p.vx *= 0.8; }
          p.vr *= 0.7;
        }
        p.el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) rotate(${p.rot.toFixed(1)}deg)`;
        p.el.style.opacity = String(Math.max(0, Math.min(1, (p.maxLife - p.life) / 0.5)));
        if (p.life > p.maxLife || p.x < -140 || p.x > width + 140) { p.el.remove(); particles.splice(i, 1); }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); particles.forEach((p) => p.el.remove()); };
  }, []);

  return (
    <div className="vt-fx-layer" ref={layerRef}>
      {bubble && <div className="vt-fx-bubble">{bubble}</div>}
      <div className="vt-fx-particles" ref={particlesRef} />
      <div className="vt-fx-pen" ref={penRef}><i /></div>
    </div>
  );
}

export const VtuberStage = forwardRef<VtuberStageHandle, VtuberStageProps>(function VtuberStage(props, ref) {
  const propsRef = useRef(props);
  propsRef.current = props;
  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);
  const canvas3dRef = useRef<HTMLCanvasElement | null>(null);
  const renderer2dRef = useRef<Renderer2D | null>(null);
  const renderer3dRef = useRef<Renderer3D | null>(null);
  const ctx2dRef = useRef<CanvasRenderingContext2D | null>(null);
  const model3dKeyRef = useRef('');
  const [loadState, setLoadState] = useState<{ status: 'idle' | 'loading' | 'ready' | 'error'; id: string; error?: string }>({ status: 'idle', id: '' });
  const [vrmaTick, setVrmaTick] = useState(0);

  const is3d = props.avatar.kind === 'vrm' || props.avatar.kind === 'gltf';
  const is3dRef = useRef(is3d);
  is3dRef.current = is3d;
  const motionSmoothRef = useRef<TrackingFrame | null>(null);

  // Setup 2D renderer + main animation loop.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let frames = 0;
    let workMs = 0;
    let statAt = last;
    let lastAnimId = '';
    let lastNonce = -1;
    let animStart = last;
    let finishedNotified = false;
    const currentPose: Pose2D = JSON.parse(JSON.stringify(propsRef.current.poseTarget));
    let blinkUntil = 0;
    let nextBlink = last + 2600 + Math.random() * 1800;
    let lastNeed3d = false;
    let fxLastSeq = 0;
    let fxBounceUntil = 0;

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const p = propsRef.current;
      const startMs = performance.now();
      const dt = clampNum((now - last) / 1000, 0.001, 0.05);
      last = now;
      const time = now / 1000;
      const rawFrame = p.overrideFrameRef?.current ?? p.liveFrameRef.current ?? emptyFrame();
      const motion: MotionSettings = p.motion || DEFAULT_MOTION;
      // Apply the motion priority mixer: system switches, priorities, sensitivity, smoothing and blend.
      const mixed = maskFrameForMotion(rawFrame, motion, motionSmoothRef.current);
      motionSmoothRef.current = mixed.frame;
      const frame = mixed.frame;
      const face = frame.face && frame.face.detected ? frame.face : null;
      const hands = frame.hands || { left: null, right: null };
      const body = frame.body && frame.body.detected ? frame.body : null;
      const activity = p.activityRef?.current || emptyDesktopActivity();
      const typingNow = now < activity.typingUntil;
      const clickingNow = now < activity.clickUntil;

      // Idle blink when no live face is detected.
      if (now >= nextBlink && now > blinkUntil + 180) {
        blinkUntil = now + 125;
        nextBlink = now + 2500 + Math.random() * 2600;
      }
      const blinking = now < blinkUntil;

      // Pose transition. A disabled pose system fades to the neutral pose so live tracking takes control.
      const target: Pose2D = mixed.poseActive ? p.poseTarget : NEUTRAL_POSE;
      const trans = p.poseTransitionMs;
      if (trans <= 0) {
        currentPose.arms = [...target.arms] as [number, number, number, number];
        currentPose.lean = target.lean; currentPose.bodyY = target.bodyY; currentPose.headTilt = target.headTilt;
        currentPose.legs = target.legs; currentPose.prop = target.prop;
      } else {
        const k = 1 - Math.exp(-dt * (2.4 / Math.max(0.05, trans / 1000)));
        const blended = lerpPose(currentPose, target, k);
        currentPose.arms = blended.arms; currentPose.lean = blended.lean; currentPose.bodyY = blended.bodyY;
        currentPose.headTilt = blended.headTilt; currentPose.legs = blended.legs; currentPose.prop = blended.prop;
      }

      // Animation timing.
      const nonce = p.animationNonce ?? 0;
      if (lastAnimId !== p.animationId || lastNonce !== nonce) {
        lastAnimId = p.animationId; lastNonce = nonce; animStart = now; finishedNotified = false;
      }
      const animElapsed = (now - animStart) / 1000;
      const animLookup = p.customAnimations?.length
        ? { ...ANIMATION_BY_ID, ...Object.fromEntries(p.customAnimations.map((a) => [a.id, a])) }
        : ANIMATION_BY_ID;
      const animWeight = mixed.animWeight;
      const animRes = animWeight > 0
        ? applyAnimation(currentPose, p.animationId, animElapsed, p.animationIntensity * animWeight, p.animationSpeed, animLookup)
        : { pose: { ...currentPose, arms: [...currentPose.arms] as Pose2D['arms'] }, legL: 0, legR: 0, bounce: 0, armOffset: [0, 0] as [number, number], expression: {}, finished: false };
      if (animRes.finished && !finishedNotified) {
        finishedNotified = true;
        p.onAnimationFinished?.(p.animationId);
      }
      // Desktop activity reactions: typing, mouse clicks and controller input move the real rig.
      const livePose = animRes.pose;
      if (p.activityRef) {
        if (typingNow) {
          livePose.headTilt += Math.sin(now * 0.014) * 2.2;
          livePose.bodyY += Math.sin(now * 0.02) * 1.1;
        }
        if (clickingNow) livePose.bodyY -= 4;
        if (systemOn(motion, 'pose') || !mixed.poseActive) {
          livePose.lean += clampNum(activity.gamepadX, -1, 1) * 4;
          livePose.headTilt += clampNum(activity.gamepadX, -1, 1) * 3;
        }
      }

      // Automation FX: bounce reaction and pointer-driven drawing arm pose.
      const fxNow = p.fxRef?.current;
      if (fxNow && fxNow.seq !== fxLastSeq) { fxLastSeq = fxNow.seq; if (fxNow.type === 'bounce') fxBounceUntil = now + 480; }
      if (now < fxBounceUntil) {
        const bt = 1 - (fxBounceUntil - now) / 480;
        livePose.bodyY -= Math.sin(Math.min(1, bt) * Math.PI) * 13;
      }
      const drawIn = p.drawingInputRef?.current;
      if (p.drawing?.enabled && drawIn?.active) {
        const infl = clampNum(p.drawing.armInfluence / 100, 0, 1);
        const nx = clampNum(drawIn.x, 0, 1), ny = clampNum(drawIn.y, 0, 1);
        const mode = p.drawing.mode;
        const sweep = mode === 'painting' ? 1.1 : mode === 'programming' ? 0.55 : mode === 'music' ? 0.65 : mode === 'gaming' ? 0.45 : 0.9;
        const raise = 28 + (1 - ny) * 96 * sweep + nx * 24;
        const fore = 40 + (1 - ny) * 72 * sweep - nx * 30 + clampNum(drawIn.pressure, 0, 1) * 20;
        livePose.arms[0] = livePose.arms[0] * (1 - infl) + raise * infl;
        livePose.arms[1] = livePose.arms[1] * (1 - infl) + fore * infl;
        livePose.lean = livePose.lean * (1 - infl * 0.5) + ((nx - 0.5) * 10 + (1 - ny) * 4) * infl * 0.5;
        livePose.headTilt += (nx - 0.5) * 5 * infl;
      }

      // Expression: preset mix (already prepared by the page) + animation overlay + live tracking + desktop reactions.
      let baseExpr: ExpressionParams = combineExpression(p.expression, animRes.expression, clampNum(p.animationIntensity, 0, 1));
      if (blinking && !face) baseExpr = { ...baseExpr, eyeOpen: Math.min(baseExpr.eyeOpen, 0.06) };
      if (p.activityRef) {
        if (typingNow) {
          baseExpr = { ...baseExpr, mouthOpen: Math.max(baseExpr.mouthOpen, 0.16 + Math.abs(Math.sin(now * 0.021)) * 0.16), eyeSmile: Math.min(1, baseExpr.eyeSmile + 0.15) };
        }
        if (clickingNow) {
          baseExpr = { ...baseExpr, sparkle: Math.min(1, baseExpr.sparkle + 0.65), mouthSmile: clampNum(baseExpr.mouthSmile + 0.3, -1, 1) };
        }
        if (activity.gamepadButtons > 0) {
          baseExpr = { ...baseExpr, mouthOpen: Math.max(baseExpr.mouthOpen, 0.2), browUp: Math.max(baseExpr.browUp, 0.35) };
        }
      }
      // Microphone audio lip sync: opens the mouth and adds a small round/wide shape cue.
      const lip = p.lipSyncRef?.current;
      if (lip && lip.open > 0.015) {
        baseExpr = {
          ...baseExpr,
          mouthOpen: Math.max(baseExpr.mouthOpen, clampNum(lip.open, 0, 1)),
          mouthRound: Math.max(baseExpr.mouthRound, clampNum(lip.round * lip.open * 1.15, 0, 1)),
          mouthSmile: clampNum(baseExpr.mouthSmile + lip.wide * lip.open * 0.2, -1, 1),
        };
      }
      const composed = composeFaceParams(baseExpr, face, null);
      const physicsForRender: HairPhysics = { ...p.physics, enabled: p.physics.enabled && systemOn(motion, 'physics') };

      const mode: StageStats['mode'] = p.image ? 'image' : p.avatar.kind === 'vrm' ? 'vrm' : p.avatar.kind === 'gltf' ? 'gltf' : '2d';
      const to3d = p.avatar.kind === 'vrm' || p.avatar.kind === 'gltf';
      lastNeed3d = to3d;
      const W = p.resolution === '1080' ? 1920 : 1280;
      const H = p.resolution === '1080' ? 1080 : 720;

      if (to3d) {
        const r3 = renderer3dRef.current;
        if (r3) {
          r3.draw({
            time, dt, face, hands, body,
            expression: composed,
            pose: livePose,
            accessories: p.accessories,
            physics: physicsForRender,
            scene: p.scene,
            camera: p.camera,
            placement: p.placement,
            backgroundOverride: p.backgroundOverride,
            mirror: p.mirror,
            anim: { legL: mixed.limbs.legs ? animRes.legL : 0, legR: mixed.limbs.legs ? animRes.legR : 0, bounce: animRes.bounce, armOffset: animRes.armOffset },
            customExpressions: p.customExpressions,
            showSkeleton: p.showSkeleton,
            pointerLook: p.pointerLookRef?.current ?? null,
            bodyLimbs: mixed.limbs,
          });
        }
      } else {
        const canvas = canvas2dRef.current;
        if (canvas) {
          if (!ctx2dRef.current || ctx2dRef.current.canvas !== canvas) {
            ctx2dRef.current = canvas.getContext('2d');
            renderer2dRef.current = new Renderer2D();
          }
          const ctx = ctx2dRef.current;
          if (ctx) {
            if (canvas.width !== W) { canvas.width = W; canvas.height = H; }
            const r2 = renderer2dRef.current || (renderer2dRef.current = new Renderer2D());
            r2.draw(ctx, {
              time, dt: Math.min(dt, 0.033),
              look: p.look,
              face, hands, body,
              expression: baseExpr,
              pose: livePose,
              accessories: p.accessories,
              physics: physicsForRender,
              scene: p.scene,
              camera: p.camera,
              placement: p.placement,
              backgroundOverride: p.backgroundOverride,
              mirror: p.mirror,
              idleBlink: false,
              image: p.image ?? null,
              imageRig: p.avatar.rig2d?.meshWarp && !p.mirror ? p.avatar.rig2d : p.avatar.rig2d?.meshWarp ? p.avatar.rig2d : null,
              sprite: p.avatar.sprite || null,
              bodyLimbs: mixed.limbs,
              showGuides: false,
            });
          }
        }
      }

      frames++;
      workMs += performance.now() - startMs;
      if (now - statAt >= 500) {
        const fps = Math.round((frames * 1000) / (now - statAt));
        const avg = frames ? workMs / frames : 0;
        p.onStats?.({
          fps, frameMs: Math.round(avg * 10) / 10, mode, resolution: `${W}×${H}`,
          renderer: mode === 'vrm' || mode === 'gltf' ? 'Three.js + @pixiv/three-vrm' : mode === 'image' ? 'Canvas 2D image' : 'Canvas 2D vector rig',
        });
        frames = 0; workMs = 0; statAt = now;
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      void lastNeed3d;
    };
  }, []);

  // Canvas resolution attribute sync for the 2D canvas.
  useEffect(() => {
    const c = canvas2dRef.current;
    if (c) {
      const W = props.resolution === '1080' ? 1920 : 1280;
      const H = props.resolution === '1080' ? 1080 : 720;
      if (c.width !== W) { c.width = W; c.height = H; }
    }
  }, [props.resolution]);

  // Load/unload 3D models when the selected avatar changes.
  const avatarKey = `${props.avatar.id}|${props.avatar.url || ''}|${props.avatar.kind}|${props.avatar.autoRig3d ? 'rig' : 'plain'}|${props.avatar.fileName || ''}`;
  useEffect(() => {
    const p = propsRef.current;
    const kind = p.avatar.kind;
    if (kind !== 'vrm' && kind !== 'gltf') {
      if (renderer3dRef.current) { renderer3dRef.current.unload(); renderer3dRef.current.stopVrma(); }
      model3dKeyRef.current = '';
      setLoadState({ status: 'idle', id: p.avatar.id });
      setVrmaTick((t) => t + 1);
      p.onModelInfo?.(p.avatar.id, null, null);
      return;
    }
    const c3 = canvas3dRef.current;
    if (!c3) return;
    if (!renderer3dRef.current) {
      try {
        renderer3dRef.current = new Renderer3D(c3);
      } catch (e: any) {
        const msg = `WebGL could not start in this browser. ${e?.message || ''}`.trim();
        setLoadState({ status: 'error', id: p.avatar.id, error: msg });
        p.onModelInfo?.(p.avatar.id, null, msg);
        return;
      }
    }
    if (model3dKeyRef.current === avatarKey) return;
    const url = p.avatar.url || '';
    if (!url) {
      const msg = 'No model file is assigned to this avatar.';
      setLoadState({ status: 'error', id: p.avatar.id, error: msg });
      p.onModelInfo?.(p.avatar.id, null, msg);
      return;
    }
    let cancelled = false;
    setLoadState({ status: 'loading', id: p.avatar.id });
    p.onModelInfo?.(p.avatar.id, null, null);
    renderer3dRef.current.loadModel(url, p.avatar.fileName || url, Boolean(p.avatar.autoRig3d)).then((info) => {
      if (cancelled) return;
      model3dKeyRef.current = avatarKey;
      setLoadState({ status: 'ready', id: p.avatar.id });
      propsRef.current.onModelInfo?.(p.avatar.id, info, null);
      setVrmaTick((t) => t + 1);
    }).catch((e: any) => {
      if (cancelled) return;
      const msg = e?.message || 'Could not load the 3D model.';
      setLoadState({ status: 'error', id: p.avatar.id, error: msg });
      propsRef.current.onModelInfo?.(p.avatar.id, null, msg);
    });
    return () => { cancelled = true; };
  }, [avatarKey]);

  useImperativeHandle(ref, () => ({
    getCanvas: () => (is3dRef.current ? canvas3dRef.current : canvas2dRef.current),
    captureStream: (fps = 30) => {
      const c = is3dRef.current ? canvas3dRef.current : canvas2dRef.current;
      if (!c || typeof (c as any).captureStream !== 'function') return null;
      return (c as any).captureStream(fps) as MediaStream;
    },
    snapshot: () => {
      const c = is3dRef.current ? canvas3dRef.current : canvas2dRef.current;
      try { return c ? c.toDataURL('image/png') : null; } catch { return null; }
    },
    loadVrma: async (url: string, name?: string) => {
      const r = renderer3dRef.current;
      if (!r) throw new Error('Load a VRM model on the stage first.');
      const info = await r.loadVrma(url, name);
      setVrmaTick((t) => t + 1);
      return info;
    },
    stopVrma: () => {
      renderer3dRef.current?.stopVrma();
      setVrmaTick((t) => t + 1);
    },
    setVrmaPlayback: (speed: number, playing: boolean) => {
      renderer3dRef.current?.setVrmaSpeed(speed, playing);
    },
    getVrma: () => renderer3dRef.current?.currentVrma() ?? null,
    getModelInfo: () => renderer3dRef.current?.getInfo() ?? null,
    setMeshVisible: (index: number, visible: boolean) => renderer3dRef.current?.setMeshVisible(index, visible),
  }), []);

  const loading = is3d && loadState.status === 'loading' && loadState.id === props.avatar.id;
  const errored = is3d && loadState.status === 'error' && loadState.id === props.avatar.id;

  const mon = props.drawing;
  return (
    <div className={`vt-stage${props.transparentShell ? ' is-transparent' : ''}${props.drawing?.enabled ? ' is-drawing' : ''}`} data-vrma-tick={vrmaTick}>
      <canvas ref={canvas2dRef} className="vt-stage-canvas" width={props.resolution === '1080' ? 1920 : 1280} height={props.resolution === '1080' ? 1080 : 720} style={{ display: is3d ? 'none' : 'block' }} />
      <canvas ref={canvas3dRef} className="vt-stage-canvas vt-stage-canvas-3d" width={props.resolution === '1080' ? 1920 : 1280} height={props.resolution === '1080' ? 1080 : 720} style={{ display: is3d ? 'block' : 'none' }} />
      <StageFxLayer fxRef={props.fxRef} drawingInputRef={props.drawingInputRef} drawing={props.drawing} />
      {props.drawing?.enabled && mon?.monitorVisible && props.monitorStream && (
        <video
          className="vt-stage-monitor" autoPlay muted playsInline
          style={{ left: `${mon.monitorX}%`, top: `${mon.monitorY}%`, width: `${mon.monitorW}%`, height: `${mon.monitorH}%` }}
          ref={(el) => { if (el && el.srcObject !== props.monitorStream) el.srcObject = props.monitorStream || null; }}
        />
      )}
      {props.showOverlay && loading && (
        <div className="vt-stage-status">
          <span className="vt-spinner" /> Loading 3D model and validating rig…
        </div>
      )}
      {props.showOverlay && errored && (
        <div className="vt-stage-status vt-stage-error">
          <strong>3D model not loaded</strong>
          <span>{loadState.error}</span>
        </div>
      )}
    </div>
  );
});
