// MODUS VTuber Studio — original 2D vector avatar renderer with expressions, hair springs,
// hand/body tracking and accessories. Runs on Canvas 2D for a transparent, recordable output.
import type {
  AccessoryDef, AvatarPlacement, BodyState, CameraConfig, EquippedAccessory, ExpressionParams, FaceState, HandsState,
  HairPhysics, HandState, Look, Pose2D, Rig2D, Scene3DConfig, SpriteSheet,
} from './types';
import { ACCESSORY_BY_ID, NEUTRAL_PARAMS } from './data';
import { clamp01, clampNum } from './types';

export type BackgroundOverride = 'transparent' | 'green' | 'none';

export type Render2DState = {
  time: number;
  dt: number;
  look: Look;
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
  mirror: boolean;
  idleBlink?: boolean;
  image?: HTMLImageElement | null;
  imageRig?: Rig2D | null;
  sprite?: SpriteSheet | null;
  bodyLimbs?: { arms: boolean; torso: boolean; legs: boolean };
  showGuides?: boolean;
  handCursor?: { x: number; y: number } | null;
};

function hexToRgb(hex: string): [number, number, number] {
  const h = (hex || '#000000').replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}
export function mixHex(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a), [r2, g2, b2] = hexToRgb(b);
  const k = clamp01(t);
  const c = (x: number, y: number) => Math.round(x + (y - x) * k);
  return `rgb(${c(r1, r2)},${c(g1, g2)},${c(b1, b2)})`;
}
function shade(hex: string, amount: number): string {
  return amount >= 0 ? mixHex(hex, '#ffffff', amount) : mixHex(hex, '#000000', -amount);
}

class Spring {
  x = 0; y = 0; vx = 0; vy = 0;
  update(dt: number, targetX: number, targetY: number, stiffness: number, damping: number) {
    const d = clampNum(dt, 0.001, 0.033);
    const k = clampNum(stiffness, 0.05, 1.6) * 90;
    const c = clampNum(damping, 0.05, 0.95) * 11;
    this.vx += ((targetX - this.x) * k - this.vx * c) * d;
    this.vy += ((targetY - this.y) * k - this.vy * c) * d;
    this.x += this.vx * d;
    this.y += this.vy * d;
    this.x = clampNum(this.x, -1.8, 1.8);
    this.y = clampNum(this.y, -1.8, 1.8);
  }
}

function drawBackground(ctx: CanvasRenderingContext2D, W: number, H: number, scene: Scene3DConfig, override?: BackgroundOverride) {
  const bg = override && override !== 'none' ? override : scene.background;
  ctx.save();
  if (bg === 'transparent' || bg === 'green' || bg === 'solid') {
    if (bg === 'green') { ctx.fillStyle = '#00c853'; ctx.fillRect(0, 0, W, H); }
    else if (bg === 'solid') { ctx.fillStyle = scene.bgColor; ctx.fillRect(0, 0, W, H); }
  } else if (bg === 'dark') {
    const g = ctx.createRadialGradient(W * 0.5, H * 0.36, 20, W * 0.5, H * 0.5, W * 0.75);
    g.addColorStop(0, '#191922'); g.addColorStop(1, scene.bgColor || '#08080c');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  } else if (bg === 'sunset') {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#1b1233'); g.addColorStop(0.48, '#7a2549'); g.addColorStop(0.72, '#ff7a59'); g.addColorStop(1, '#ffc37a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const sun = ctx.createRadialGradient(W * 0.68, H * 0.42, 8, W * 0.68, H * 0.42, H * 0.28);
    sun.addColorStop(0, 'rgba(255,244,200,0.95)'); sun.addColorStop(0.45, 'rgba(255,190,110,0.45)'); sun.addColorStop(1, 'rgba(255,120,80,0)');
    ctx.fillStyle = sun; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(10,6,18,0.55)'; ctx.beginPath(); ctx.moveTo(0, H * 0.8);
    ctx.lineTo(W * 0.16, H * 0.66); ctx.lineTo(W * 0.3, H * 0.77); ctx.lineTo(W * 0.48, H * 0.62); ctx.lineTo(W * 0.7, H * 0.79); ctx.lineTo(W, H * 0.68); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
  } else if (bg === 'neon') {
    const g = ctx.createRadialGradient(W * 0.5, H * 0.38, 10, W * 0.5, H * 0.5, W * 0.7);
    g.addColorStop(0, '#24121c'); g.addColorStop(0.55, '#110b16'); g.addColorStop(1, '#06060a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // Stage spotlights
    ctx.globalCompositeOperation = 'screen';
    for (const [x, col] of [[0.14, '#ff2333'], [0.86, '#3b7dff']] as const) {
      const rgb = hexToRgb(col);
      const cone = ctx.createLinearGradient(x * W, 0, W * 0.5, H * 0.72);
      cone.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.32)`);
      cone.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
      ctx.fillStyle = cone; ctx.beginPath(); ctx.moveTo(x * W - 20, -20); ctx.lineTo(x * W + 20, -20); ctx.lineTo(W * 0.63, H * 0.78); ctx.lineTo(W * 0.37, H * 0.78); ctx.closePath(); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    // Neon horizon rings
    ctx.strokeStyle = 'rgba(255,42,66,0.35)'; ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath(); ctx.ellipse(W * 0.5, H * 1.02, W * (0.26 + i * 0.13), H * (0.14 + i * 0.085), 0, Math.PI, Math.PI * 2); ctx.stroke();
    }
    if (scene.floor) {
      const fg = ctx.createLinearGradient(0, H * 0.78, 0, H);
      fg.addColorStop(0, 'rgba(255,35,51,0)'); fg.addColorStop(1, 'rgba(255,35,51,0.18)');
      ctx.fillStyle = fg; ctx.fillRect(0, H * 0.78, W, H * 0.22);
    }
  }
  ctx.restore();
}

function eyePath(ctx: CanvasRenderingContext2D, cx: number, cy: number, w: number, h: number, side: -1 | 1, style: Look['eyeStyle'], smile: number) {
  // Big anime-style eye. side = -1 screen left eye, +1 screen right eye.
  const top = cy - h * 0.52;
  const bot = cy + h * 0.52;
  ctx.beginPath();
  if (style === 'sharp') {
    ctx.moveTo(cx - side * w * 0.5, cy + h * 0.06);
    ctx.quadraticCurveTo(cx - side * w * 0.08, top + h * 0.04, cx + side * w * 0.48, top - h * 0.16);
    ctx.quadraticCurveTo(cx + side * w * 0.36, bot - h * 0.1, cx + side * w * 0.04, bot);
    ctx.quadraticCurveTo(cx - side * w * 0.34, bot - h * 0.06, cx - side * w * 0.5, cy + h * 0.06);
  } else if (style === 'soft') {
    ctx.ellipse(cx, cy, w * 0.5, h * 0.54, 0, 0, Math.PI * 2);
  } else {
    ctx.moveTo(cx - w * 0.48, cy + h * 0.12);
    ctx.quadraticCurveTo(cx - w * 0.35, top - h * 0.06, cx, top);
    ctx.quadraticCurveTo(cx + w * 0.35, top - h * 0.06, cx + w * 0.48, cy + h * 0.12);
    ctx.quadraticCurveTo(cx + w * 0.3, bot + h * 0.06, cx, bot + h * 0.02);
    ctx.quadraticCurveTo(cx - w * 0.3, bot + h * 0.06, cx - w * 0.48, cy + h * 0.12);
  }
  ctx.closePath();
  void smile;
}

function drawHairBack(ctx: CanvasRenderingContext2D, look: Look, sx: number, sy: number, style: Look['hairStyle']) {
  const hc = look.hairColor, hs = look.hairShade;
  const grad = ctx.createLinearGradient(0, -430, 0, 80);
  grad.addColorStop(0, hc); grad.addColorStop(1, hs);
  ctx.fillStyle = grad;
  if (style === 'long') {
    ctx.beginPath();
    ctx.moveTo(-112, -336);
    ctx.bezierCurveTo(-145, -220, -140, -40, -122 + sx * 38, 92 + sy * 14);
    ctx.quadraticCurveTo(-72 + sx * 44, 112 + sy * 18, -50 + sx * 20, 58 + sy * 8);
    ctx.lineTo(50 + sx * 20, 58 + sy * 8);
    ctx.quadraticCurveTo(72 + sx * 44, 112 + sy * 18, 122 + sx * 38, 92 + sy * 14);
    ctx.bezierCurveTo(140, -40, 145, -220, 112, -336);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-86, -250); ctx.bezierCurveTo(-104, -130, -98, -10, -82 + sx * 25, 62); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(86, -250); ctx.bezierCurveTo(104, -130, 98, -10, 82 + sx * 25, 62); ctx.stroke();
  } else if (style === 'twin') {
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * 112, -300);
      ctx.rotate(side * 0.25 + sx * 0.28 * side);
      ctx.beginPath();
      ctx.moveTo(-22, -24);
      ctx.bezierCurveTo(side * 66, 20 + sy * 12, side * 86, 170 + sy * 26, side * 50, 268 + sy * 34);
      ctx.quadraticCurveTo(side * 26, 220 + sy * 30, side * 4, 160);
      ctx.bezierCurveTo(-side * 26, 90, -side * 10, 20, 18, -16);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = rgba(look.accent, 0.25);
      ctx.beginPath(); ctx.ellipse(side * 44, 180 + sy * 22, 13, 62, side * 0.18, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = grad;
      ctx.restore();
    }
    // Back mass
    ctx.beginPath(); ctx.ellipse(0, -316, 122, 128, 0, 0, Math.PI * 2); ctx.fill();
  } else if (style === 'bob') {
    ctx.beginPath();
    ctx.moveTo(-120, -330);
    ctx.bezierCurveTo(-146, -224, -138, -104, -112 + sx * 12, -52);
    ctx.quadraticCurveTo(-60 + sx * 16, -28, -30, -66);
    ctx.lineTo(30, -66);
    ctx.quadraticCurveTo(60 + sx * 16, -28, 112 + sx * 12, -52);
    ctx.bezierCurveTo(138, -104, 146, -224, 120, -330);
    ctx.closePath(); ctx.fill();
  } else if (style === 'ponytail') {
    ctx.beginPath(); ctx.ellipse(0, -320, 116, 124, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.translate(66, -388);
    ctx.rotate(-0.5 + sx * 0.4);
    ctx.beginPath();
    ctx.moveTo(-22, -10);
    ctx.bezierCurveTo(86, -24 + sy * 10, 158, 66 + sy * 22, 142, 214 + sy * 40);
    ctx.quadraticCurveTo(118, 160 + sy * 30, 74, 134 + sy * 22);
    ctx.bezierCurveTo(34, 70, 18, 34, -18, 12);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = rgba(look.hairShade, 0.7);
    ctx.beginPath(); ctx.moveTo(20, 16); ctx.bezierCurveTo(68, 60, 90, 110, 106, 154); ctx.bezierCurveTo(64, 112, 40, 64, 10, 26); ctx.closePath(); ctx.fill();
    ctx.restore();
  } else if (style === 'bun') {
    ctx.beginPath(); ctx.ellipse(0, -320, 118, 122, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0, -438, 44, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = rgba(look.accent, 0.8); ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(0, -438, 46, 0.2, Math.PI - 0.3); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.ellipse(0, -324, 113, 118, 0, 0, Math.PI * 2); ctx.fill();
  }
}

function drawHairFront(ctx: CanvasRenderingContext2D, look: Look, sx: number, sy: number) {
  const grad = ctx.createLinearGradient(-100, -430, 100, -240);
  grad.addColorStop(0, shade(look.hairColor, 0.12)); grad.addColorStop(0.55, look.hairColor); grad.addColorStop(1, look.hairShade);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(-116, -338);
  ctx.bezierCurveTo(-122, -432, -58, -466, 4, -462);
  ctx.bezierCurveTo(74, -462, 126, -418, 116, -330);
  ctx.quadraticCurveTo(104, -388, 76, -396);
  ctx.quadraticCurveTo(72 + sx * 6, -338, 44 + sx * 10, -300 + sy * 6);
  ctx.quadraticCurveTo(36, -364, 12, -392);
  ctx.quadraticCurveTo(0 + sx * 8, -344, -26 + sx * 10 + 8, -306 + sy * 8);
  ctx.quadraticCurveTo(-38, -362, -58, -394);
  ctx.quadraticCurveTo(-74 + sx * 6, -344, -102 + sx * 8, -304 + sy * 8);
  ctx.quadraticCurveTo(-108, -360, -116, -338);
  ctx.closePath(); ctx.fill();
  // highlight streak
  ctx.strokeStyle = rgba(shade(look.hairColor, 0.55), 0.55); ctx.lineWidth = 8; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-44, -430); ctx.quadraticCurveTo(-8, -446, 34, -432); ctx.stroke();
  ctx.strokeStyle = rgba(look.accent, 0.55); ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(70, -410); ctx.quadraticCurveTo(96, -392, 104, -352); ctx.stroke();
  // Side locks
  ctx.fillStyle = look.hairColor;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 108, -356);
    ctx.quadraticCurveTo(side * 128 + sx * 9, -250 + sy * 4, side * 106 + sx * 16, -160 + sy * 8);
    ctx.quadraticCurveTo(side * 82 + sx * 10, -246, side * 80, -346);
    ctx.closePath(); ctx.fill();
  }
}

function drawFace(ctx: CanvasRenderingContext2D, look: Look, face: FaceState | null, p: ExpressionParams, hands: HandsState, time: number, idleBlink = false) {
  const skin = look.skin;
  const skinShade = shade(skin, -0.16);
  const yaw = face?.detected ? face.yaw : 0;
  const pitch = face?.detected ? face.pitch : 0;
  const roll = face?.detected ? face.roll : 0;
  const eyeL = face?.detected ? face.eyeOpenL : 1;
  const eyeR = face?.detected ? face.eyeOpenR : 1;
  const blinkNatural = idleBlink ? 0.05 : 1;
  const eyeOpen = clamp01(p.eyeOpen * blinkNatural);
  const openL = clamp01(eyeOpen * eyeL);
  const openR = clamp01(eyeOpen * eyeR);
  const smile = clampNum(p.mouthSmile + (face?.smile || 0) * 0.55, -1, 1);
  const mouthOpen = clamp01(Math.max(p.mouthOpen, face?.detected ? face.mouthOpen * 0.95 : 0));
  const mouthRound = clamp01(p.mouthRound + (face?.detected ? face.mouthRound * 0.5 : 0));
  const mouthWide = clamp01(face?.detected ? face.mouthWide : 0);
  const browUp = clamp01(p.browUp + (face?.detected ? face.browUp * 0.7 : 0));
  const browDown = clamp01(face?.detected ? face.browDown * 0.8 : 0);
  const browAngle = clampNum(p.browAngle - browDown * 0.9, -1, 1);
  const gazeX = clampNum((face?.detected ? face.gazeX : 0) * 0.9, -1, 1);
  const gazeY = clampNum((face?.detected ? -face.gazeY : 0) * 0.9, -1, 1);
  const blush = clamp01(p.blush + look.blush * 0.3);

  // Head shadow under chin on neck is drawn by caller.
  ctx.save();
  ctx.translate(yaw * 14, -pitch * 9);
  // Ears
  ctx.fillStyle = skinShade;
  ctx.beginPath(); ctx.ellipse(-108 - yaw * 6, -316, 20, 32, -0.12, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(108 - yaw * 6, -316, 20, 32, 0.12, 0, Math.PI * 2); ctx.fill();
  // Face shape
  const fg = ctx.createLinearGradient(-90, -400, 90, -230);
  fg.addColorStop(0, shade(skin, 0.07)); fg.addColorStop(0.65, skin); fg.addColorStop(1, skinShade);
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.moveTo(-94, -346);
  ctx.bezierCurveTo(-102, -408, -46, -440, 0, -440);
  ctx.bezierCurveTo(46, -440, 102, -408, 94, -346);
  ctx.bezierCurveTo(98, -298, 78, -252, 42, -224);
  ctx.quadraticCurveTo(12, -200, 0, -198);
  ctx.quadraticCurveTo(-12, -200, -42, -224);
  ctx.bezierCurveTo(-78, -252, -98, -298, -94, -346);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = rgba('#3b1d24', 0.18); ctx.lineWidth = 2.5; ctx.stroke();

  // Blush
  if (blush > 0.04) {
    for (const side of [-1, 1]) {
      const g = ctx.createRadialGradient(side * 62, -272, 2, side * 62, -272, 34);
      g.addColorStop(0, `rgba(255,86,112,${0.55 * blush})`); g.addColorStop(1, 'rgba(255,86,112,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(side * 62, -272, 34, 19, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  // Nose
  ctx.strokeStyle = rgba(shade(skin, -0.42), 0.65); ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(2 + yaw * 6, -280); ctx.quadraticCurveTo(8 + yaw * 8, -268, 0 + yaw * 6, -264); ctx.stroke();

  // Eyes
  const eyeY = -324 + pitch * 4;
  const eyeW = 60, eyeH = 58;
  for (const side of [-1, 1] as const) {
    const cx = side * 46 + yaw * 8;
    const open = clamp01((side < 0 ? openL : openR) * (0.9 + 0.1 * p.eyeOpen));
    const smilingEye = p.eyeSmile > 0.62 && open > 0.1;
    ctx.save();
    ctx.translate(cx, eyeY);
    if (smilingEye) {
      // Happy arched eye
      ctx.strokeStyle = '#25151c'; ctx.lineWidth = 8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-24, 8); ctx.quadraticCurveTo(0, -22 - p.eyeSmile * 8, 24, 8); ctx.stroke();
      ctx.strokeStyle = rgba(look.eyeColor, 0.65); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-16, 3); ctx.quadraticCurveTo(0, -14, 16, 3); ctx.stroke();
    } else if (open < 0.13) {
      // Closed eye lashes
      ctx.strokeStyle = '#25151c'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-27, 4); ctx.quadraticCurveTo(0, 14, 27, 4); ctx.stroke();
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(side * 27 * -1, 4); ctx.lineTo(side * 40 * -1, -2); ctx.stroke();
    } else {
      const h = eyeH * (0.35 + open * 0.65);
      eyePath(ctx, 0, 0, eyeW, h, side, look.eyeStyle, p.eyeSmile);
      ctx.fillStyle = '#fffaf8'; ctx.fill();
      // Clip inside the eye
      ctx.save();
      eyePath(ctx, 0, 0, eyeW, h, side, look.eyeStyle, p.eyeSmile);
      ctx.clip();
      // Iris
      const irisX = gazeX * 13 + yaw * 5;
      const irisY = gazeY * 9;
      const irisR = 21 + p.sparkle * 2;
      const irisGrad = ctx.createRadialGradient(irisX, irisY + 4, 3, irisX, irisY, irisR);
      irisGrad.addColorStop(0, shade(look.eyeColor, 0.35)); irisGrad.addColorStop(0.62, look.eyeColor); irisGrad.addColorStop(1, shade(look.eyeColor, -0.5));
      ctx.fillStyle = irisGrad;
      ctx.beginPath(); ctx.ellipse(irisX, irisY, irisR, irisR * 1.12, 0, 0, Math.PI * 2); ctx.fill();
      // Lower glow
      const glow = ctx.createRadialGradient(irisX, irisY + irisR * 0.55, 1, irisX, irisY + irisR * 0.55, irisR * 0.9);
      glow.addColorStop(0, rgba('#ffffff', 0.55 * look.eyeGlow)); glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.ellipse(irisX, irisY + irisR * 0.5, irisR * 0.8, irisR * 0.5, 0, 0, Math.PI * 2); ctx.fill();
      // Pupil
      const shock = p.sparkle > 0.7 ? 0.7 : 1;
      ctx.fillStyle = '#120b12';
      ctx.beginPath(); ctx.ellipse(irisX, irisY, 8 * shock, 11 * shock, 0, 0, Math.PI * 2); ctx.fill();
      // Highlights
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.ellipse(irisX - 8, irisY - 9, 6.2, 8, -0.35, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(irisX + 7, irisY + 7, 3.4, 0, Math.PI * 2); ctx.fill();
      if (p.sparkle > 0.45) {
        ctx.fillStyle = rgba('#fff7c9', clamp01(p.sparkle));
        star(ctx, irisX + 6, irisY - 6, 8 * p.sparkle, 4);
      }
      // Upper lid shadow
      ctx.fillStyle = 'rgba(30,14,24,0.25)';
      ctx.beginPath(); ctx.ellipse(0, -h * 0.52, eyeW * 0.55, h * 0.22, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      // Upper lash
      ctx.strokeStyle = '#221218'; ctx.lineWidth = 8; ctx.lineCap = 'round';
      ctx.beginPath();
      if (look.eyeStyle === 'sharp') {
        ctx.moveTo(-side * 30, -h * 0.06);
        ctx.quadraticCurveTo(-side * 2, -h * 0.58, side * 31, -h * 0.52);
      } else {
        ctx.moveTo(-30, -h * 0.28);
        ctx.quadraticCurveTo(0, -h * 0.62, 30, -h * 0.28);
      }
      ctx.stroke();
      // Outer lash flick
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(side * 30, -h * 0.3); ctx.lineTo(side * 40, -h * 0.42); ctx.stroke();
      // Lower lash
      ctx.strokeStyle = 'rgba(50,26,36,0.5)'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(-18, h * 0.48); ctx.quadraticCurveTo(0, h * 0.58, 18, h * 0.48); ctx.stroke();
    }
    ctx.restore();
  }

  // Brows
  const browY = -378 - browUp * 16 + browDown * 8 + pitch * 2;
  ctx.strokeStyle = shade(look.hairColor, -0.08); ctx.lineWidth = 9; ctx.lineCap = 'round';
  for (const side of [-1, 1] as const) {
    const cx = side * 46 + yaw * 8;
    ctx.save();
    ctx.translate(cx, browY);
    ctx.rotate(side * (browAngle * 0.25) + (side < 0 ? browDown - browUp : -(browDown - browUp)) * 0.12);
    ctx.beginPath();
    ctx.moveTo(-25, side < 0 ? browDown * 6 : -browDown * 6);
    ctx.quadraticCurveTo(0, -9 - browUp * 4, 25, side < 0 ? -browDown * 6 : browDown * 6);
    ctx.stroke();
    ctx.restore();
  }

  // Eye extras: tears and sweat
  if (p.tear > 0.05) {
    for (const side of [-1, 1]) {
      const cx = side * 46 + yaw * 8;
      const tw = 5 + Math.sin(time * 3 + side) * 0.8;
      ctx.fillStyle = rgba('#9fe8ff', clamp01(0.5 + p.tear * 0.5));
      ctx.beginPath(); ctx.ellipse(cx + side * 12, eyeY + 30 + p.tear * 26, tw, tw * 2.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.arc(cx + side * 12 - 1.5, eyeY + 26 + p.tear * 24, 1.8, 0, Math.PI * 2); ctx.fill();
    }
  }
  if (p.sweat > 0.05) {
    ctx.save(); ctx.translate(78, -382 + Math.sin(time * 2.2) * 2);
    ctx.fillStyle = rgba('#a8ecff', 0.82 * p.sweat);
    ctx.beginPath(); ctx.moveTo(0, -18); ctx.bezierCurveTo(14, 0, 12, 16, 0, 18); ctx.bezierCurveTo(-12, 16, -14, 0, 0, -18); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.ellipse(-4, 3, 2.4, 4.2, 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // Mouth
  const mx = yaw * 7, my = -250 + pitch * 3;
  ctx.save(); ctx.translate(mx, my);
  const width = 28 + mouthWide * 16 + smile * 8 - mouthRound * 8;
  const mo = mouthOpen;
  if (mo < 0.09) {
    ctx.strokeStyle = '#55222c'; ctx.lineWidth = 5.5; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-width, -smile * 8);
    ctx.quadraticCurveTo(0, smile * 17 - 2, width, -smile * 8);
    ctx.stroke();
  } else {
    const h = 10 + mo * 56;
    const w = width * (1 - mouthRound * 0.35) + mouthRound * 8;
    ctx.fillStyle = '#4b1520';
    ctx.beginPath();
    if (mouthRound > 0.55) {
      ctx.ellipse(0, h * 0.22, w * 0.55, h * 0.58, 0, 0, Math.PI * 2);
    } else {
      ctx.moveTo(-w, -smile * 4);
      ctx.quadraticCurveTo(0, -12 - smile * 6, w, -smile * 4);
      ctx.quadraticCurveTo(w * 0.72, h, 0, h);
      ctx.quadraticCurveTo(-w * 0.72, h, -w, -smile * 4);
    }
    ctx.closePath(); ctx.fill();
    ctx.save(); ctx.clip();
    // Tongue
    ctx.fillStyle = '#f47b88';
    ctx.beginPath(); ctx.ellipse(0, h * 1.02, w * 0.56, h * 0.42, 0, 0, Math.PI * 2); ctx.fill();
    if (p.tongue > 0.1) {
      ctx.fillStyle = '#ff8e9d';
      ctx.beginPath(); ctx.ellipse(6, h * 0.85 + p.tongue * 12, w * 0.32, h * 0.18, 0.2, 0, Math.PI * 2); ctx.fill();
    }
    // Teeth strip
    if (mo > 0.25) {
      ctx.fillStyle = '#fffaf6';
      ctx.beginPath(); ctx.ellipse(0, -8, w * 0.7, 9, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    ctx.strokeStyle = '#55222c'; ctx.lineWidth = 4; ctx.stroke();
  }
  ctx.restore();

  // Glasses / face accessories are drawn by the accessory layer after hair so they sit above the face.
  void hands;
  ctx.restore();
  void roll;
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, outer: number, inner: number, points = 4) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath(); ctx.fill();
}

function drawHand(ctx: CanvasRenderingContext2D, x: number, y: number, side: -1 | 1, look: Look, hand?: HandState | null, poseGesture?: string) {
  // Sleeve cuff + palm. Draws individual fingers when hand tracking gives finger extension.
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = look.skin; ctx.strokeStyle = rgba('#3b1d24', 0.25); ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.ellipse(side * 4, 2, 21, 25, side * 0.1, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  if (hand?.detected) {
    const ext = hand.fingers;
    for (let i = 0; i < 4; i++) {
      const len = 8 + ext[i + 1] * 24;
      const angle = side * (-0.55 + i * 0.36) + (1 - ext[i + 1]) * 0.5 * side;
      ctx.save();
      ctx.translate(side * 8, -8 + i * 7);
      ctx.rotate(angle);
      ctx.strokeStyle = look.skin; ctx.lineWidth = 9; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -len); ctx.stroke();
      ctx.restore();
    }
    // Thumb
    ctx.save(); ctx.translate(-side * 10, 2); ctx.rotate(side * (-0.9 + (1 - ext[0]) * 0.5));
    ctx.strokeStyle = look.skin; ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-side * 4, -8 - ext[0] * 15); ctx.stroke();
    ctx.restore();
  } else if (poseGesture === 'fist') {
    ctx.strokeStyle = '#3b1d24'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(10, 0); ctx.stroke();
  }
  ctx.restore();
}

function armPoints(shoulder: { x: number; y: number }, upperDeg: number, foreDeg: number, side: -1 | 1) {
  const U = 112, F = 104;
  const ur = (upperDeg * Math.PI) / 180, fr = (foreDeg * Math.PI) / 180;
  const elbow = { x: shoulder.x + side * Math.sin(ur) * U, y: shoulder.y + Math.cos(ur) * U };
  const wrist = { x: elbow.x + side * Math.sin(fr) * F, y: elbow.y + Math.cos(fr) * F };
  return { elbow, wrist };
}

function drawArm(ctx: CanvasRenderingContext2D, look: Look, shoulder: { x: number; y: number }, angles: [number, number], side: -1 | 1, hand?: HandState | null, poseGesture?: string, behind = false) {
  const { elbow, wrist } = armPoints(shoulder, angles[0], angles[1], side);
  const sleeve = look.outfitColor, shadeCol = look.outfitShade;
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const draw = () => {
    // Upper arm
    ctx.strokeStyle = shadeCol; ctx.lineWidth = 44;
    ctx.beginPath(); ctx.moveTo(shoulder.x, shoulder.y); ctx.lineTo(elbow.x, elbow.y); ctx.stroke();
    ctx.strokeStyle = sleeve; ctx.lineWidth = 38;
    ctx.beginPath(); ctx.moveTo(shoulder.x, shoulder.y); ctx.lineTo(elbow.x, elbow.y); ctx.stroke();
    // Forearm
    ctx.strokeStyle = shadeCol; ctx.lineWidth = 38;
    ctx.beginPath(); ctx.moveTo(elbow.x, elbow.y); ctx.lineTo(wrist.x, wrist.y); ctx.stroke();
    ctx.strokeStyle = sleeve; ctx.lineWidth = 32;
    ctx.beginPath(); ctx.moveTo(elbow.x, elbow.y); ctx.lineTo(wrist.x, wrist.y); ctx.stroke();
    // Accent stripe / cuff
    ctx.strokeStyle = look.accent; ctx.lineWidth = 7;
    const cx = elbow.x + (wrist.x - elbow.x) * 0.84, cy = elbow.y + (wrist.y - elbow.y) * 0.84;
    const dx = wrist.x - elbow.x, dy = wrist.y - elbow.y;
    const len = Math.hypot(dx, dy) || 1;
    ctx.beginPath(); ctx.moveTo(cx - (dy / len) * 17, cy + (dx / len) * 17); ctx.lineTo(cx + (dy / len) * 17, cy - (dx / len) * 17); ctx.stroke();
    // Cuff
    ctx.fillStyle = shadeCol; ctx.beginPath(); ctx.arc(wrist.x - (wrist.x - elbow.x) * 0.12, wrist.y - (wrist.y - elbow.y) * 0.12, 17, 0, Math.PI * 2); ctx.fill();
    drawHand(ctx, wrist.x, wrist.y, side, look, hand, poseGesture);
  };
  if (behind) { /* draw only when requested */ }
  draw();
  ctx.restore();
}

function drawProp(ctx: CanvasRenderingContext2D, prop: Pose2D['prop'], lw: { x: number; y: number }, rw: { x: number; y: number }) {
  if (!prop || prop === 'none') return;
  const mx = (lw.x + rw.x) / 2, my = (lw.y + rw.y) / 2 + 14;
  ctx.save();
  ctx.translate(mx, my);
  if (prop === 'controller') {
    ctx.fillStyle = '#181a22'; ctx.strokeStyle = '#ff2333'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.roundRect(-78, -32, 156, 66, 30); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ff2333'; ctx.beginPath(); ctx.arc(-44, 0, 10, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(44, 0, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e8edf8'; ctx.beginPath(); ctx.roundRect(20, -14, 8, 28, 4); ctx.fill(); ctx.beginPath(); ctx.roundRect(10, -4, 28, 8, 4); ctx.fill();
  } else if (prop === 'phone') {
    ctx.fillStyle = '#16161d'; ctx.strokeStyle = '#d7dbe8'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.roundRect(-32, -60, 64, 112, 11); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ff2333'; ctx.fillRect(-23, -46, 46, 76);
  } else if (prop === 'mic') {
    ctx.fillStyle = '#1c1d25'; ctx.beginPath(); ctx.roundRect(-18, -68, 36, 76, 18); ctx.fill();
    ctx.strokeStyle = '#ff2333'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-18, -38); ctx.lineTo(18, -38); ctx.stroke();
    ctx.strokeStyle = '#1c1d25'; ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(0, 46); ctx.stroke();
  } else if (prop === 'heart') {
    ctx.fillStyle = '#ff3b5c'; ctx.shadowColor = '#ff3b5c'; ctx.shadowBlur = 22;
    heartPath(ctx, 0, 0, 35); ctx.fill();
  } else if (prop === 'star') {
    ctx.fillStyle = '#ffd24d'; ctx.shadowColor = '#ffd24d'; ctx.shadowBlur = 20;
    star(ctx, 0, 0, 32, 13, 5);
  }
  ctx.restore();
}

function heartPath(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.92);
  ctx.bezierCurveTo(x - r * 1.5, y - r * 0.12, x - r * 0.95, y - r * 1.05, x, y - r * 0.38);
  ctx.bezierCurveTo(x + r * 0.95, y - r * 1.05, x + r * 1.5, y - r * 0.12, x, y + r * 0.92);
  ctx.closePath();
}

function drawTorso(ctx: CanvasRenderingContext2D, look: Look, pose: Pose2D, sitAmount: number) {
  const oc = look.outfitColor, os = look.outfitShade, ac = look.accent;
  ctx.save();
  // Legs / lower body
  if (look.outfit === 'dress' || look.outfit === 'idol') {
    ctx.fillStyle = look.outfit === 'idol' ? oc : os;
    ctx.beginPath(); ctx.moveTo(-86, 20); ctx.lineTo(86, 20); ctx.lineTo(132, 190 - sitAmount * 60); ctx.quadraticCurveTo(0, 234 - sitAmount * 70, -132, 190 - sitAmount * 60); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = ac; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(-126, 178 - sitAmount * 60); ctx.quadraticCurveTo(0, 214 - sitAmount * 70, 126, 178 - sitAmount * 60); ctx.stroke();
  } else {
    ctx.fillStyle = '#14141c';
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.roundRect(side * 42 - 32, 30, 64, 190 - sitAmount * 40, 24); ctx.fill();
      ctx.fillStyle = '#232330'; ctx.beginPath(); ctx.roundRect(side * 42 - 27, 180, 54, 74, 18); ctx.fill();
      ctx.fillStyle = '#14141c';
    }
  }
  if (sitAmount > 0.02) {
    // Seated knee highlight
    ctx.fillStyle = rgba('#ffffff', 0.05);
    ctx.beginPath(); ctx.ellipse(0, 140 - sitAmount * 40, 128, 34, 0, 0, Math.PI * 2); ctx.fill();
  }
  // Torso base
  const tg = ctx.createLinearGradient(-95, -200, 95, 90);
  tg.addColorStop(0, shade(oc, 0.07)); tg.addColorStop(0.6, oc); tg.addColorStop(1, os);
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.moveTo(-88, -186);
  ctx.quadraticCurveTo(0, -216, 88, -186);
  ctx.bezierCurveTo(100, -120, 84, -22, 74, 54);
  ctx.quadraticCurveTo(0, 78, -74, 54);
  ctx.bezierCurveTo(-84, -22, -100, -120, -88, -186);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = rgba('#000000', 0.3); ctx.lineWidth = 3; ctx.stroke();
  // Neck
  ctx.fillStyle = shade(look.skin, -0.08);
  ctx.beginPath(); ctx.roundRect(-25, -234, 50, 62, 16); ctx.fill();
  // Outfit details
  if (look.outfit === 'jacket' || look.outfit === 'hoodie') {
    // Lapels / hoodie collar
    ctx.fillStyle = look.outfit === 'jacket' ? shade(oc, -0.35) : shade(oc, 0.08);
    ctx.beginPath(); ctx.moveTo(-64, -196); ctx.lineTo(-16, -214); ctx.lineTo(0, -128); ctx.lineTo(-34, -88); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(64, -196); ctx.lineTo(16, -214); ctx.lineTo(0, -128); ctx.lineTo(34, -88); ctx.closePath(); ctx.fill();
    // Zipper / drawstrings
    ctx.strokeStyle = ac; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(0, -128); ctx.lineTo(0, 58); ctx.stroke();
    if (look.outfit === 'hoodie') {
      ctx.strokeStyle = '#eceef5'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(-15, -158); ctx.quadraticCurveTo(-20, -96, -14, -42); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(15, -158); ctx.quadraticCurveTo(20, -96, 14, -42); ctx.stroke();
      ctx.fillStyle = ac; ctx.beginPath(); ctx.arc(-14, -40, 6, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(14, -40, 6, 0, Math.PI * 2); ctx.fill();
    }
    // Accent badge
    ctx.fillStyle = ac; ctx.beginPath(); ctx.roundRect(34, -150, 34, 14, 4); ctx.fill();
  } else if (look.outfit === 'idol' || look.outfit === 'dress') {
    ctx.fillStyle = shade(oc, -0.2);
    ctx.beginPath(); ctx.moveTo(-58, -198); ctx.lineTo(0, -178); ctx.lineTo(58, -198); ctx.lineTo(42, -152); ctx.lineTo(0, -166); ctx.lineTo(-42, -152); ctx.closePath(); ctx.fill();
    ctx.fillStyle = ac;
    ctx.beginPath(); ctx.ellipse(0, -142, 24, 16, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, -142, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = rgba('#ffffff', 0.12);
    ctx.beginPath(); ctx.ellipse(0, -30, 72, 34, 0, 0, Math.PI * 2); ctx.fill();
  } else if (look.outfit === 'suit') {
    ctx.fillStyle = '#f4f5f9'; ctx.beginPath(); ctx.moveTo(-34, -206); ctx.lineTo(0, -152); ctx.lineTo(34, -206); ctx.lineTo(14, -204); ctx.lineTo(0, -180); ctx.lineTo(-14, -204); ctx.closePath(); ctx.fill();
    ctx.fillStyle = ac; ctx.beginPath(); ctx.moveTo(0, -178); ctx.lineTo(13, -154); ctx.lineTo(0, -74); ctx.lineTo(-13, -154); ctx.closePath(); ctx.fill();
    ctx.fillStyle = shade(oc, -0.32);
    ctx.beginPath(); ctx.moveTo(-58, -198); ctx.lineTo(-16, -212); ctx.lineTo(0, -156); ctx.lineTo(-30, -108); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(58, -198); ctx.lineTo(16, -212); ctx.lineTo(0, -156); ctx.lineTo(30, -108); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f7e9c4'; ctx.beginPath(); ctx.arc(0, -52, 6, 0, Math.PI * 2); ctx.fill();
  } else if (look.outfit === 'sweater') {
    ctx.fillStyle = shade(oc, -0.2);
    ctx.beginPath(); ctx.roundRect(-70, -206, 140, 34, 17); ctx.fill();
    ctx.fillStyle = rgba('#ffffff', 0.1);
    for (const yy of [-92, -46, 0]) { ctx.beginPath(); ctx.roundRect(-66, yy, 132, 10, 5); ctx.fill(); }
  }
  // Collarbone hint
  ctx.strokeStyle = rgba(shade(look.skin, -0.3), 0.5); ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-24, -198); ctx.quadraticCurveTo(0, -188, 24, -198); ctx.stroke();
  ctx.restore();
}

function drawAccessory2D(ctx: CanvasRenderingContext2D, acc: EquippedAccessory, state: Render2DState, springs: { hairX: number; hairY: number; tailX: number; tailY: number }) {
  const def: AccessoryDef | undefined = ACCESSORY_BY_ID[acc.accessoryId];
  if (!def || !acc.visible) return;
  const color = acc.color || def.color;
  const accent = def.accent || '#ff2333';
  const local = (x: number, y: number) => {
    // Accessory offsets are in rig units; anchor coords are in rig units.
    ctx.translate(x + acc.offsetX * 0.8, y + acc.offsetY * 0.8);
    if (acc.offsetZ) ctx.scale(1 + acc.offsetZ * 0.002, 1 + acc.offsetZ * 0.002);
    ctx.rotate((acc.rotation * Math.PI) / 180);
    ctx.scale(acc.scale, acc.scale);
  };
  ctx.save();
  let anchor: { x: number; y: number };
  let space: 'head' | 'body';
  switch (def.anchor) {
    case 'head': case 'face': case 'ears': anchor = { x: 0, y: 0 }; space = 'head'; break;
    case 'neck': anchor = { x: 0, y: 0 }; space = 'body'; break;
    case 'chest': anchor = { x: 0, y: -150 }; space = 'body'; break;
    case 'shoulders': anchor = { x: 0, y: 0 }; space = 'body'; break;
    case 'back': anchor = { x: 0, y: -120 }; space = 'body'; break;
    case 'waist': anchor = { x: 0, y: 40 }; space = 'body'; break;
    case 'hand': default: anchor = { x: 0, y: 0 }; space = 'body'; break;
  }
  // The caller has already applied the head or body transform. For back/waist accessories drawn
  // before the body, hide forward anchors by letting caller order it.
  ctx.save();
  local(anchor.x, anchor.y);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const strokeAccent = () => { ctx.strokeStyle = accent; ctx.lineWidth = 5; };

  if (def.id === 'headphones') {
    ctx.strokeStyle = '#111219'; ctx.lineWidth = 20;
    ctx.beginPath(); ctx.arc(0, -282 - 222, 146, Math.PI * 1.06, Math.PI * 1.94); ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = 13;
    ctx.beginPath(); ctx.arc(0, -282 - 222, 146, Math.PI * 1.06, Math.PI * 1.94); ctx.stroke();
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#14151c'; ctx.beginPath(); ctx.roundRect(side * 126 - 26, -330, 52, 86, 22); ctx.fill();
      ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(side * 126 - 20, -324, 40, 74, 18); ctx.fill();
      ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(side * 126, -287, 11, 0, Math.PI * 2); ctx.fill();
      ctx.shadowColor = accent; ctx.shadowBlur = 16; ctx.beginPath(); ctx.arc(side * 126, -287, 6, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
    }
  } else if (def.id === 'cat-ears') {
    for (const side of [-1, 1]) {
      ctx.save(); ctx.translate(side * 74 + springs.hairX * 5, -420); ctx.rotate(side * 0.18 + springs.hairX * 0.1);
      ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(-42, 26); ctx.quadraticCurveTo(-18, -58, 4 + side * 8, -76); ctx.quadraticCurveTo(40, -42, 46, 26); ctx.closePath(); ctx.fill();
      ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(-26, 18); ctx.quadraticCurveTo(-10, -34, 2, -50); ctx.quadraticCurveTo(24, -26, 28, 18); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  } else if (def.id === 'halo') {
    ctx.save(); ctx.translate(0, -494 + Math.sin(state.time * 2) * 6);
    ctx.shadowColor = accent; ctx.shadowBlur = 25;
    ctx.strokeStyle = color; ctx.lineWidth = 12; ctx.beginPath(); ctx.ellipse(0, 0, 86, 22, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(0, 0, 86, 22, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  } else if (def.id === 'crown') {
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(-68, -410); ctx.lineTo(-86, -480); ctx.lineTo(-38, -448); ctx.lineTo(0, -506); ctx.lineTo(38, -448); ctx.lineTo(86, -480); ctx.lineTo(68, -410); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = shade(color, -0.35); ctx.lineWidth = 5; ctx.stroke();
    for (const [x, y] of [[-40, -430], [0, -462], [40, -430]]) { ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill(); }
  } else if (def.id === 'cap') {
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(-116, -392); ctx.quadraticCurveTo(0, -500, 116, -392); ctx.lineTo(112, -366); ctx.quadraticCurveTo(0, -420, -112, -366); ctx.closePath(); ctx.fill();
    ctx.fillStyle = shade(color, -0.2); ctx.beginPath(); ctx.moveTo(-108, -378); ctx.quadraticCurveTo(10, -410, 116, -372); ctx.quadraticCurveTo(70, -344, -108, -378); ctx.fill();
    ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(-34, -448, 68, 24, 7); ctx.fill();
  } else if (def.id === 'glasses' || def.id === 'sunglasses') {
    ctx.strokeStyle = color; ctx.lineWidth = 7;
    const eyeY = -324;
    if (def.id === 'sunglasses') {
      for (const side of [-1, 1]) {
        ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(side * 8, eyeY - 20); ctx.lineTo(side * 88, eyeY - 26); ctx.lineTo(side * 78, eyeY + 22); ctx.quadraticCurveTo(side * 46, eyeY + 30, side * 14, eyeY + 10); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = accent; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(side * 84, eyeY - 12); ctx.lineTo(side * 112, eyeY - 20); ctx.stroke();
      }
      ctx.strokeStyle = color; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(-10, eyeY - 8); ctx.lineTo(10, eyeY - 8); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.beginPath(); ctx.moveTo(22, eyeY - 20); ctx.lineTo(46, eyeY - 22); ctx.lineTo(30, eyeY + 10); ctx.lineTo(18, eyeY + 6); ctx.closePath(); ctx.fill();
    } else {
      for (const side of [-1, 1]) {
        ctx.fillStyle = rgba(accent, 0.14); ctx.beginPath(); ctx.arc(side * 46, eyeY, 35, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.beginPath(); ctx.moveTo(-11, eyeY - 2); ctx.quadraticCurveTo(0, eyeY - 10, 11, eyeY - 2); ctx.stroke();
      ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-81, eyeY - 2); ctx.lineTo(-112, eyeY - 10); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(81, eyeY - 2); ctx.lineTo(112, eyeY - 10); ctx.stroke();
    }
  } else if (def.id === 'face-mask') {
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(-82, -296); ctx.quadraticCurveTo(0, -264, 82, -296); ctx.quadraticCurveTo(72, -210, 0, -198); ctx.quadraticCurveTo(-72, -210, -82, -296); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-82, -296); ctx.lineTo(-110, -304); ctx.stroke(); ctx.beginPath(); ctx.moveTo(82, -296); ctx.lineTo(110, -304); ctx.stroke();
    for (const side of [-1, 1]) { ctx.beginPath(); ctx.moveTo(side * 40, -282); ctx.lineTo(side * 70, -272); ctx.stroke(); }
  } else if (def.id === 'earrings') {
    for (const side of [-1, 1]) {
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(side * 112, -300, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = accent; ctx.beginPath(); ctx.ellipse(side * 112, -282, 6, 12, 0, 0, Math.PI * 2); ctx.fill();
    }
  } else if (def.id === 'chain' || def.id === 'collar') {
    const ry = -196;
    ctx.strokeStyle = color; ctx.lineWidth = def.id === 'chain' ? 6 : 14;
    ctx.beginPath(); ctx.ellipse(0, ry, 76, 34, 0, 0.12, Math.PI - 0.12); ctx.stroke();
    if (def.id === 'chain') {
      ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(-12, ry + 28, 24, 28, 5); ctx.fill();
      ctx.strokeStyle = accent; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(0, ry + 28, 8, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(0, ry + 34, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(0, ry + 34, 5, 0, Math.PI * 2); ctx.fill();
    }
  } else if (def.id === 'scarf') {
    ctx.translate(0, -196);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.ellipse(0, -2, 94, 38, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(48, 14); ctx.quadraticCurveTo(98 + springs.tailX * 30, 120, 72 + springs.tailX * 46, 214 + springs.tailY * 8); ctx.lineTo(18 + springs.tailX * 42, 208 + springs.tailY * 8); ctx.quadraticCurveTo(40, 104, 10, 26); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(20, 84); ctx.lineTo(86, 78); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(28, 160); ctx.lineTo(94, 152); ctx.stroke();
  } else if (def.id === 'ribbon') {
    for (const side of [-1, 1]) {
      ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(side * 50, -42, side * 74, 20, 0, 18); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = shade(color, 0.25); ctx.beginPath(); ctx.arc(0, 8, 15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(-8, 16, 16, 46, 5); ctx.fill();
  } else if (def.id === 'wings') {
    ctx.save(); ctx.globalAlpha = 0.7; ctx.shadowColor = accent; ctx.shadowBlur = 20;
    for (const side of [-1, 1]) {
      ctx.fillStyle = rgba(color, 0.55); ctx.strokeStyle = accent; ctx.lineWidth = 4;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(side * 36, -70 + i * 26);
        ctx.lineTo(side * (160 + i * 32 + springs.hairX * 10), -150 + i * 42);
        ctx.lineTo(side * (94 + i * 18), -10 + i * 38);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    }
    ctx.restore();
  } else if (def.id === 'back-sword') {
    ctx.save(); ctx.rotate(0.45);
    ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(-12, -220, 24, 330, 6); ctx.fill();
    ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(-20, -160, 40, 18, 4); ctx.fill();
    ctx.fillStyle = '#8b8fa3'; ctx.beginPath(); ctx.roundRect(-28, 110, 56, 14, 5); ctx.fill();
    ctx.beginPath(); ctx.roundRect(-8, 124, 16, 62, 5); ctx.fill();
    ctx.restore();
  } else if (def.id === 'shoulder-pads') {
    for (const side of [-1, 1]) {
      ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(side * 94, -180, 58, 34, side * 0.35, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = accent; ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(side * 94, -180, 48, 25, side * 0.35, 0, Math.PI * 2); ctx.stroke();
    }
  } else if (def.id === 'wristband') {
    ctx.strokeStyle = color; ctx.lineWidth = 14; ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = accent; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, 0, 22, 0.4, 1.4); ctx.stroke();
  } else if (def.id === 'belt') {
    ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(-86, -12, 172, 26, 8); ctx.fill();
    ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(-20, -18, 40, 38, 7); ctx.fill();
    ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(-26, -8, 52, 16, 4); ctx.fill();
    ctx.fillStyle = shade(color, 0.15);
    for (const side of [-1, 1]) { ctx.beginPath(); ctx.roundRect(side * 64 - 18, 2, 36, 34, 8); ctx.fill(); }
  } else if (def.id === 'tail') {
    ctx.translate(0, 0);
    ctx.strokeStyle = color; ctx.lineWidth = 26; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(20, 10); ctx.bezierCurveTo(100, 20, 130 + springs.tailX * 40, 120 + springs.tailY * 20, 168 + springs.tailX * 70, 46 + springs.tailY * 40); ctx.stroke();
    ctx.strokeStyle = accent; ctx.lineWidth = 12;
    ctx.beginPath(); ctx.moveTo(156 + springs.tailX * 62, 70 + springs.tailY * 36); ctx.lineTo(170 + springs.tailX * 72, 44 + springs.tailY * 42); ctx.stroke();
  } else {
    // Fallback badge for any future accessory definition.
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = 5; ctx.stroke();
  }
  ctx.restore();
  ctx.restore();
  void space;
}

function spriteSourceRect(img: HTMLImageElement, sprite: SpriteSheet | null | undefined, time: number) {
  const full = { sx: 0, sy: 0, sw: img.width, sh: img.height };
  if (!sprite || sprite.cols < 1 || sprite.rows < 1) return full;
  const total = Math.max(1, Math.min(Math.floor(sprite.frames) || 1, sprite.cols * sprite.rows));
  const fps = clampNum(sprite.fps || 8, 1, 60);
  const frame = ((Math.floor(Math.max(0, time) * fps) % total) + total) % total;
  const sw = img.width / sprite.cols, sh = img.height / sprite.rows;
  return { sx: (frame % sprite.cols) * sw, sy: Math.floor(frame / sprite.cols) * sh, sw, sh };
}

/** Draw one texture triangle with an affine mapping (used by the 2D auto-rig mesh warp). */
function drawTextureTriangle(
  ctx: CanvasRenderingContext2D, img: HTMLImageElement, sx: number, sy: number, sw: number, sh: number,
  x0: number, y0: number, x1: number, y1: number, x2: number, y2: number,
  u0: number, v0: number, u1: number, v1: number, u2: number, v2: number,
) {
  const det = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
  if (Math.abs(det) < 1e-6) return;
  const a = ((x1 - x0) * (v2 - v0) - (x2 - x0) * (v1 - v0)) / det;
  const b = ((y1 - y0) * (v2 - v0) - (y2 - y0) * (v1 - v0)) / det;
  const c = ((x2 - x0) * (u1 - u0) - (x1 - x0) * (u2 - u0)) / det;
  const d = ((y2 - y0) * (u1 - u0) - (y1 - y0) * (u2 - u0)) / det;
  const e = x0 - a * u0 - c * v0, f = y0 - b * u0 - d * v0;
  // Slight overlap hides hairline gaps between triangles.
  const cx = (x0 + x1 + x2) / 3, cy = (y0 + y1 + y2) / 3, pad = 1.02;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx + (x0 - cx) * pad, cy + (y0 - cy) * pad);
  ctx.lineTo(cx + (x1 - cx) * pad, cy + (y1 - cy) * pad);
  ctx.lineTo(cx + (x2 - cx) * pad, cy + (y2 - cy) * pad);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  ctx.restore();
}

/**
 * Auto-rigged sprite renderer. The PNG is drawn as a small triangle mesh. Vertices near the
 * detected head, shoulders and arms move with pose and tracking values. It is an approximate
 * 2D rig built from the silhouette; models with separate arm layers should use MODUS layers.
 */
function drawWarpedSprite(ctx: CanvasRenderingContext2D, img: HTMLImageElement, sx: number, sy: number, sw: number, sh: number, fitW: number, fitH: number, rig: Rig2D, state: Render2DState, yaw: number, bodyDrive: boolean) {
  const cols = 6, rows = 8;
  const face = state.face;
  const pose = state.pose;
  const body = state.body;
  const limbs = state.bodyLimbs || { arms: true, torso: true, legs: true };
  const torsoDrive = bodyDrive && Boolean(body?.detected) && limbs.torso;
  const armDrive = bodyDrive && Boolean(body?.detected) && limbs.arms;
  const b = rig.bounds;
  const bx = clampNum(b.x, 0, 0.8), by = clampNum(b.y, 0, 0.8), bw = clampNum(b.w, 0.1, 1), bh = clampNum(b.h, 0.1, 1);
  const neck = { x: bx + bw * 0.5, y: by + bh * 0.29 };
  const hips = { x: bx + bw * 0.5, y: by + bh * 0.67 };
  const shL = { x: bx + bw * 0.34, y: by + bh * 0.33 };
  const shR = { x: bx + bw * 0.66, y: by + bh * 0.33 };
  const torsoDeg = pose.lean * 0.6 + (torsoDrive && body ? body.lean * 7 : 0);
  const headDeg = pose.headTilt + (face?.detected ? face.roll * 12 + face.yaw * 5 : 0);
  const leftTrack = body ? (state.mirror ? body.armL : body.armR) : null;
  const rightTrack = body ? (state.mirror ? body.armR : body.armL) : null;
  const leftUpper = armDrive && leftTrack ? leftTrack.raise : pose.arms[0];
  const rightUpper = armDrive && rightTrack ? rightTrack.raise : pose.arms[2];
  const leftDeg = (leftUpper - 12) * 0.48;
  const rightDeg = (rightUpper - 12) * 0.48;
  const rot = (x: number, y: number, pivot: { x: number; y: number }, deg: number, weight: number) => {
    if (!weight || Math.abs(deg) < 0.05) return { x, y };
    const a = (deg * Math.PI / 180) * weight;
    const dx = x - pivot.x, dy = y - pivot.y;
    const cs = Math.cos(a), sn = Math.sin(a);
    return { x: pivot.x + dx * cs - dy * sn, y: pivot.y + dx * sn + dy * cs };
  };
  const grid: { x: number; y: number; u: number; v: number }[][] = [];
  for (let r = 0; r <= rows; r++) {
    const row: { x: number; y: number; u: number; v: number }[] = [];
    for (let c = 0; c <= cols; c++) {
      const u = c / cols, v = r / rows;
      let x = bx + u * bw, y = by + v * bh;
      // Torso lean around the hips (head vertices follow partly).
      const torsoW = v < 0.2 ? clamp01((v - 0.06) / 0.14) : 1;
      const p1 = rot(x, y, hips, torsoDeg, torsoW); x = p1.x; y = p1.y;
      // Head rotation around the neck.
      const headW = clamp01((0.38 - v) / 0.11);
      const p2 = rot(x, y, neck, headDeg, headW); x = p2.x; y = p2.y;
      x += ((face?.detected ? face.x * 0.5 + yaw * 0.4 : 0)) * 0.022 * headW;
      y -= (face?.detected ? Math.max(0, face.pitch) * 0.014 : 0) * headW;
      // Arms rotate around each shoulder.
      const leftW = clamp01((0.42 - u) / 0.16) * clamp01((v - 0.22) / 0.08) * clamp01((0.64 - v) / 0.10);
      const rightW = clamp01((u - 0.58) / 0.16) * clamp01((v - 0.22) / 0.08) * clamp01((0.64 - v) / 0.10);
      const p3 = rot(x, y, shL, leftDeg, leftW); x = p3.x; y = p3.y;
      const p4 = rot(x, y, shR, -rightDeg, rightW); x = p4.x; y = p4.y;
      row.push({ x: (x - 0.5) * fitW, y: (y - 0.5) * fitH, u, v });
    }
    grid.push(row);
  }
  // Source pixels (frame region) map to grid vertices.
  const move = (p: { x: number; y: number; u: number; v: number }) => ({ x: p.x, y: p.y });
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const A = grid[r][c], B = grid[r][c + 1], C = grid[r + 1][c + 1], D = grid[r + 1][c];
      const a = move(A), b2 = move(B), c2 = move(C), d2 = move(D);
      drawTextureTriangle(ctx, img, sx, sy, sw, sh, a.x, a.y, b2.x, b2.y, c2.x, c2.y, A.u * sw, A.v * sh, B.u * sw, B.v * sh, C.u * sw, C.v * sh);
      drawTextureTriangle(ctx, img, sx, sy, sw, sh, a.x, a.y, c2.x, c2.y, d2.x, d2.y, A.u * sw, A.v * sh, C.u * sw, C.v * sh, D.u * sw, D.v * sh);
    }
  }
}

export class Renderer2D {
  private hairSpring = new Spring();
  private tailSpring = new Spring();
  private hairY = new Spring();

  resetPhysics() {
    this.hairSpring = new Spring(); this.tailSpring = new Spring(); this.hairY = new Spring();
  }

  draw(ctx: CanvasRenderingContext2D, state: Render2DState) {
    const W = ctx.canvas.width, H = ctx.canvas.height;
    const { look, face, expression, pose, physics, scene, camera, placement } = state;
    const override = state.backgroundOverride;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    if (override !== 'transparent') drawBackground(ctx, W, H, scene, override);
    else if (scene.background === 'transparent') { ctx.clearRect(0, 0, W, H); }

    // Physics update
    const yaw = face?.detected ? face.yaw : 0;
    const animWind = physics.enabled ? physics.wind * Math.sin(state.time * 1.05) * 1.2 + Math.sin(state.time * 2.3) * physics.wind * 0.25 : 0;
    const targetHair = physics.enabled && physics.hair ? (-yaw * 0.6 + animWind) * physics.elasticity : 0;
    const targetHairY = physics.enabled && physics.hair ? (physics.gravity * 0.35 + Math.sin(state.time * 1.7) * 0.1 * physics.wind) * physics.elasticity : 0;
    if (physics.enabled && physics.hair) {
      this.hairSpring.update(state.dt, targetHair, targetHairY, physics.stiffness, physics.damping);
      this.hairY.update(state.dt, targetHairY, 0, physics.stiffness, physics.damping);
    } else { this.hairSpring.x = 0; this.hairSpring.y = 0; this.hairY.y = 0; }
    const targetTail = physics.enabled && (physics.tail || physics.accessories) ? (-yaw * 0.8 + animWind * 1.4) * physics.elasticity : 0;
    if (physics.enabled && (physics.tail || physics.accessories)) this.tailSpring.update(state.dt, targetTail, physics.gravity * 0.3 * physics.elasticity, physics.stiffness * 0.8, physics.damping);
    else { this.tailSpring.x = 0; this.tailSpring.y = 0; }
    const hairX = clampNum(this.hairSpring.x, -1.3, 1.3);
    const hairYv = clampNum(this.hairY.y, -1.3, 1.3);
    const tailX = clampNum(this.tailSpring.x, -1.3, 1.3), tailY = clampNum(this.tailSpring.y, -1.3, 1.3);

    const base = Math.min(W / 900, H / 820);
    const s = base * placement.scale * camera.zoom;
    const cx = W * 0.5 + placement.x * W * 0.25 + camera.panX * W * 0.22 + (face?.detected ? face.x * 24 * camera.zoom : 0);
    const cy = H * 0.60 + placement.y * H * 0.25 - camera.panY * H * 0.22;
    const bodyTrack = state.body;
    const limbs = state.bodyLimbs || { arms: true, torso: true, legs: true };
    const bodyDrive = Boolean(bodyTrack?.detected) && limbs.torso;
    const armDrive = Boolean(bodyTrack?.detected) && limbs.arms;
    const leanRad = ((pose.lean * (bodyDrive ? 1 : 1)) * Math.PI) / 180;
    const bodyYOff = pose.bodyY * 1.5 + (bodyDrive && bodyTrack ? -bodyTrack.centerY * 26 : 0);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(s, s);

    // Avatar image mode (PNG / sprite): whole-image transforms, animated sprite frames and optional 2D auto-rig mesh warp.
    if (state.image) {
      const img = state.image;
      const src = spriteSourceRect(img, state.sprite, state.time);
      const ar = src.sw / Math.max(1, src.sh);
      const fitH = 520, fitW = ar * fitH;
      ctx.save();
      ctx.translate(0, -220 + bodyYOff * 0.5 + (bodyDrive && bodyTrack ? -bodyTrack.centerY * 24 : 0));
      if (state.imageRig?.meshWarp) {
        drawWarpedSprite(ctx, img, src.sx, src.sy, src.sw, src.sh, fitW, fitH, state.imageRig, state, yaw, bodyDrive);
      } else {
        ctx.rotate(((face?.detected ? face.roll * 14 : 0) + pose.headTilt) * Math.PI / 180);
        ctx.scale(1 + yaw * 0.035, 1);
        ctx.drawImage(img, src.sx, src.sy, src.sw, src.sh, -fitW / 2 + yaw * 20, -fitH / 2, fitW, fitH);
      }
      ctx.restore();
      // Draw accessories that anchor to the head/face as simple overlays around the image center.
      for (const acc of state.accessories) {
        if (!acc.visible) continue;
        const def = ACCESSORY_BY_ID[acc.accessoryId];
        if (!def) continue;
        if (def.anchor === 'head' || def.anchor === 'face' || def.anchor === 'ears') {
          const special: Render2DState = {
            ...state,
            image: null,
            look: { ...state.look, hairColor: 'rgba(0,0,0,0)', hairShade: 'rgba(0,0,0,0)', skin: 'rgba(0,0,0,0)', outfitColor: 'rgba(0,0,0,0)' },
            pose: { ...state.pose, bodyY: 0, lean: 0 },
          };
          drawAccessory2D(ctx, { ...acc, scale: acc.scale * 0.92 }, special, { hairX, hairY: hairYv, tailX, tailY });
        }
      }
      ctx.restore();
      ctx.restore();
      return;
    }

    const legacyPose: Pose2D = pose;
    const mod: Pose2D = { ...legacyPose };
    if (armDrive && bodyTrack) {
      const leftBody = state.mirror ? bodyTrack.armL : bodyTrack.armR;
      const rightBody = state.mirror ? bodyTrack.armR : bodyTrack.armL;
      mod.arms = [leftBody.raise, leftBody.raise + leftBody.bend, rightBody.raise, rightBody.raise + rightBody.bend];
      mod.arms = mod.arms.map((a) => clampNum(a, -110, 205)) as any;
    }
    // Body lean / tilt. Keep the rig subtle so the character never leaves the frame.
    ctx.rotate(leanRad * 0.5 + (bodyDrive && bodyTrack ? bodyTrack.lean * 0.09 + bodyTrack.shoulderTilt * 0.05 : 0));
    ctx.translate(0, 16 + bodyYOff);

    // Back accessories drawn first (wings, blade)
    for (const acc of state.accessories) {
      const def = ACCESSORY_BY_ID[acc.accessoryId];
      if (def && def.anchor === 'back') drawAccessory2D(ctx, acc, state, { hairX, hairY: hairYv, tailX, tailY });
    }

    // Head transform. The head group carries face, hair and face accessories.
    const headTilt = ((mod.headTilt + (face?.detected ? face.roll * 12 : 0)) * Math.PI) / 180;
    const headX = (face?.detected ? face.x * 13 : 0) + yaw * 9;
    const headY = -(face?.detected ? Math.max(0, face.pitch) * 4 : 0);

    // Back hair rotates with the head and sits behind the torso.
    ctx.save();
    ctx.translate(headX, -336 + headY);
    ctx.rotate(headTilt);
    ctx.translate(0, 336);
    drawHairBack(ctx, look, hairX, hairYv, look.hairStyle);
    ctx.restore();

    const isSitting = mod.bodyY > 12;
    // Tail is drawn behind the body; belts and chest/neck accessories come after the torso.
    for (const acc of state.accessories) {
      const def = ACCESSORY_BY_ID[acc.accessoryId];
      if (def && def.anchor === 'waist' && def.id === 'tail') drawAccessory2D(ctx, acc, state, { hairX, hairY: hairYv, tailX, tailY });
    }

    // Torso and legs (moved with body + pose)
    ctx.save();
    ctx.translate(0, 0);
    drawTorso(ctx, look, mod, isSitting ? clamp01(mod.bodyY / 30) : 0);
    ctx.restore();

    // Neck, chest, shoulder and belt layers sit on top of the torso.
    for (const acc of state.accessories) {
      const def = ACCESSORY_BY_ID[acc.accessoryId];
      if (def && (def.anchor === 'neck' || def.anchor === 'chest' || def.anchor === 'shoulders' || (def.anchor === 'waist' && def.id !== 'tail'))) drawAccessory2D(ctx, acc, state, { hairX, hairY: hairYv, tailX, tailY });
    }

    // Head group sits over the torso.
    ctx.save();
    ctx.translate(headX, -336 + headY);
    ctx.rotate(headTilt);
    ctx.translate(0, 336);

    // Face accessories behind hair? glasses/mask/headphones need to sit above face/hair.
    const neckY = -198 + mod.bodyY * 1.5;
    // Neck is part of torso; head position for face drawing at nose coordinates.
    drawFace(ctx, look, face, { ...expression }, state.hands, state.time, Boolean(state.idleBlink));
    // Face accessories (mask covers mouth; glasses after eyes; ears above hair)
    for (const acc of state.accessories) {
      const def = ACCESSORY_BY_ID[acc.accessoryId];
      if (def && (def.anchor === 'face' || def.anchor === 'ears')) drawAccessory2D(ctx, acc, state, { hairX, hairY: hairYv, tailX, tailY });
    }
    // Front hair overlay (drawn above face, like bangs and side locks)
    drawHairFront(ctx, look, hairX, hairYv);
    // Head accessories on top of hair
    for (const acc of state.accessories) {
      const def = ACCESSORY_BY_ID[acc.accessoryId];
      if (def && def.anchor === 'head') drawAccessory2D(ctx, acc, state, { hairX, hairY: hairYv, tailX, tailY });
    }
    ctx.restore();

    // Arms (drawn over torso), with tracked hand finger poses when available.
    const handScale = 1;
    const shoulderY = -162;
    const leftHandTrack = state.mirror ? state.hands.left : state.hands.right;
    const rightHandTrack = state.mirror ? state.hands.right : state.hands.left;
    const leftArm = armPoints({ x: -84, y: shoulderY }, mod.arms[0], mod.arms[1], -1);
    const rightArm = armPoints({ x: 84, y: shoulderY }, mod.arms[2], mod.arms[3], 1);
    // Arms behind body when the pose says so? Simple layering: draw both arms over torso.
    drawArm(ctx, look, { x: -84, y: shoulderY }, [mod.arms[0], mod.arms[1]], -1, leftHandTrack, undefined, false);
    drawArm(ctx, look, { x: 84, y: shoulderY }, [mod.arms[2], mod.arms[3]], 1, rightHandTrack, undefined, false);
    // Props
    drawProp(ctx, mod.prop, leftArm.wrist, rightArm.wrist);
    // Hand/arm accessories
    for (const acc of state.accessories) {
      const def = ACCESSORY_BY_ID[acc.accessoryId];
      if (!def || def.anchor !== 'hand') continue;
      ctx.save();
      // Attach hand accessories to the right wrist.
      ctx.translate(rightArm.wrist.x, rightArm.wrist.y);
      drawAccessory2D(ctx, { ...acc, offsetX: 0, offsetY: 0, rotation: acc.rotation, scale: acc.scale * 0.9 }, state, { hairX, hairY: hairYv, tailX, tailY });
      ctx.restore();
    }

    // Gesture hints: when tracking a hand, show its target near the avatar edge? Keep preview clean;
    // diagnostics on the camera preview shows landmarks.

    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath(); ctx.ellipse(0, 348, 150, 22, 0, 0, Math.PI * 2); ctx.fill();

    // Soft frame vignette on opaque backgrounds
    if (scene.background !== 'transparent' && (!override || override === 'none')) {
      const vg = ctx.createRadialGradient(0, -60, 260, 0, 0, 720);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.22)');
      ctx.fillStyle = vg; ctx.fillRect(-1600, -1200, 3200, 2400);
    }
    ctx.restore();
    ctx.restore();
    void handScale;
    void neckY;
    void bodyYOff;
  }
}

/** Compose expression preset with live tracking. Exported so the 3D stage and UI previews use the same rules. */
export function composeFaceParams(base: ExpressionParams, face: FaceState | null, manual?: Partial<ExpressionParams> | null): ExpressionParams {
  const out: ExpressionParams = { ...(manual ? { ...base, ...manual } : base) };
  if (face?.detected) {
    out.eyeOpen = clamp01(out.eyeOpen * (0.35 + 0.65 * Math.min(face.eyeOpenL, face.eyeOpenR)));
    out.browUp = clamp01(out.browUp + face.browUp * 0.55);
    out.browAngle = clampNum(out.browAngle - face.browDown * 0.45, -1, 1);
    out.mouthOpen = clamp01(Math.max(out.mouthOpen, face.mouthOpen * 0.95));
    out.mouthSmile = clampNum(out.mouthSmile + face.smile * 0.6, -1, 1);
    out.mouthRound = clamp01(out.mouthRound + face.mouthRound * 0.5);
    out.blush = clamp01(out.blush + face.smile * 0.12);
  }
  return out;
}

export function blendExpression(a: ExpressionParams, b: ExpressionParams, t: number): ExpressionParams {
  const k = clamp01(t);
  const out = { ...NEUTRAL_PARAMS };
  for (const key of Object.keys(NEUTRAL_PARAMS) as (keyof ExpressionParams)[]) {
    out[key] = a[key] + (b[key] - a[key]) * k;
  }
  return out;
}

/** Draw a tiny pose preview on a 2D canvas for the Pose Studio cards. */
export function drawPosePreview(canvas: HTMLCanvasElement, look: Look, pose: Pose2D) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2, H * 0.96);
  const s = Math.min(W / 260, H / 290);
  ctx.scale(s, s);
  // Head
  ctx.fillStyle = look.skin; ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(0, -216, 40, 46, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = look.hairColor;
  ctx.beginPath(); ctx.ellipse(0, -232, 46, 44, 0, Math.PI, Math.PI * 2); ctx.fill();
  ctx.fillStyle = look.eyeColor;
  ctx.beginPath(); ctx.arc(-16, -216, 4, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(16, -216, 4, 0, Math.PI * 2); ctx.fill();
  // Torso
  ctx.fillStyle = look.outfitColor;
  ctx.beginPath(); ctx.roundRect(-38, -170, 76, 98, 22); ctx.fill();
  ctx.fillStyle = look.accent; ctx.fillRect(-4, -166, 8, 90);
  // Arms
  ctx.strokeStyle = look.outfitColor; ctx.lineWidth = 20; ctx.lineCap = 'round';
  const sy = -154, sx = 38;
  for (const side of [-1, 1] as const) {
    const a = side < 0 ? pose.arms[0] : pose.arms[2];
    const f = side < 0 ? pose.arms[1] : pose.arms[3];
    const u = (a * Math.PI) / 180, fr = (f * Math.PI) / 180;
    const ex = side * sx + side * Math.sin(u) * 46, ey = sy + Math.cos(u) * 46;
    const wx = ex + side * Math.sin(fr) * 42, wy = ey + Math.cos(fr) * 42;
    ctx.beginPath(); ctx.moveTo(side * sx, sy); ctx.lineTo(ex, ey); ctx.lineTo(wx, wy); ctx.stroke();
    ctx.fillStyle = look.skin; ctx.beginPath(); ctx.arc(wx, wy, 10, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function clamp01Local(v: number) { return Math.max(0, Math.min(1, v)); }
// Keep helper referenced for tree-shaking clarity.
void clamp01Local;
