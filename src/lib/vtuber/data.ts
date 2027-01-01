// MODUS VTuber Studio — expressions, pose library, accessories, animations and profiles.
import type {
  AccessoryDef, AnimationDef, ExpressionDef, ExpressionParams, Pose2D, PoseDef, TrackingProfile,
} from './types';

export const EXPRESSION_DEFS: ExpressionDef[] = [
  {
    id: 'neutral', name: 'Neutral', description: 'Relaxed face and eyes.',
    params: { eyeOpen: 1, eyeSmile: 0, browUp: 0, browAngle: 0, mouthOpen: 0, mouthSmile: 0, mouthRound: 0, blush: 0, tongue: 0, tear: 0, sweat: 0, sparkle: 0 },
    vrm: { neutral: 1 },
  },
  {
    id: 'happy', name: 'Happy', description: 'Open eyes and soft smile.',
    params: { eyeOpen: 0.92, eyeSmile: 0.7, browUp: 0.25, browAngle: 0.1, mouthOpen: 0.18, mouthSmile: 0.9, mouthRound: 0, blush: 0.35, tongue: 0, tear: 0, sweat: 0, sparkle: 0.4 },
    vrm: { happy: 1 },
  },
  {
    id: 'sad', name: 'Sad', description: 'Soft eyes, raised inner brows and a small frown.',
    params: { eyeOpen: 0.72, eyeSmile: 0, browUp: 0.1, browAngle: 0.85, mouthOpen: 0.05, mouthSmile: -0.7, mouthRound: 0, blush: 0.1, tongue: 0, tear: 0.3, sweat: 0, sparkle: 0 },
    vrm: { sad: 1 },
  },
  {
    id: 'angry', name: 'Angry', description: 'Lowered brows and sharp eyes.',
    params: { eyeOpen: 0.86, eyeSmile: 0, browUp: 0, browAngle: -1, mouthOpen: 0.16, mouthSmile: -0.55, mouthRound: 0, blush: 0.18, tongue: 0, tear: 0, sweat: 0.15, sparkle: 0 },
    vrm: { angry: 1, aa: 0.15 },
  },
  {
    id: 'surprised', name: 'Surprised', description: 'Wide eyes and open round mouth.',
    params: { eyeOpen: 1.2, eyeSmile: 0, browUp: 1, browAngle: 0.1, mouthOpen: 0.62, mouthSmile: 0, mouthRound: 0.85, blush: 0, tongue: 0, tear: 0, sweat: 0, sparkle: 0.2 },
    vrm: { surprised: 1, oh: 0.7 },
  },
  {
    id: 'confused', name: 'Confused', description: 'One brow up, small uneven mouth.',
    params: { eyeOpen: 0.95, eyeSmile: 0, browUp: 0.45, browAngle: 0.35, mouthOpen: 0.1, mouthSmile: -0.2, mouthRound: 0.35, blush: 0, tongue: 0, tear: 0, sweat: 0.2, sparkle: 0 },
    vrm: { surprised: 0.35, sad: 0.25, ou: 0.25 },
  },
  {
    id: 'embarrassed', name: 'Embarrassed', description: 'Blush, nervous brows and a tiny mouth.',
    params: { eyeOpen: 0.78, eyeSmile: 0.1, browUp: 0.2, browAngle: 0.8, mouthOpen: 0.05, mouthSmile: -0.15, mouthRound: 0.25, blush: 0.95, tongue: 0, tear: 0, sweat: 0.7, sparkle: 0 },
    vrm: { happy: 0.35, sad: 0.25, blink: 0.2 },
  },
  {
    id: 'smug', name: 'Smug', description: 'Half-lidded eyes and a curved smile.',
    params: { eyeOpen: 0.58, eyeSmile: 0.25, browUp: 0.2, browAngle: -0.15, mouthOpen: 0.05, mouthSmile: 0.75, mouthRound: 0, blush: 0.15, tongue: 0, tear: 0, sweat: 0, sparkle: 0.35 },
    vrm: { happy: 0.6, relaxed: 0.5, ee: 0.1 },
  },
  {
    id: 'excited', name: 'Excited', description: 'Big bright eyes and a wide smile.',
    params: { eyeOpen: 1.12, eyeSmile: 0.85, browUp: 0.6, browAngle: 0.1, mouthOpen: 0.5, mouthSmile: 1, mouthRound: 0.2, blush: 0.45, tongue: 0.1, tear: 0, sweat: 0, sparkle: 0.9 },
    vrm: { happy: 1, surprised: 0.35, aa: 0.4 },
  },
  {
    id: 'sleepy', name: 'Sleepy', description: 'Heavy lids and a small yawn.',
    params: { eyeOpen: 0.42, eyeSmile: 0, browUp: 0.05, browAngle: 0.25, mouthOpen: 0.35, mouthSmile: 0, mouthRound: 0.55, blush: 0.15, tongue: 0, tear: 0.1, sweat: 0, sparkle: 0 },
    vrm: { relaxed: 0.65, ah: 0.35, blink: 0.3 },
  },
  {
    id: 'crying', name: 'Crying', description: 'Tears, sad brows and a trembling mouth.',
    params: { eyeOpen: 0.62, eyeSmile: 0, browUp: 0.15, browAngle: 0.95, mouthOpen: 0.35, mouthSmile: -0.9, mouthRound: 0.3, blush: 0.55, tongue: 0, tear: 1, sweat: 0, sparkle: 0 },
    vrm: { sad: 1, aa: 0.35 },
  },
  {
    id: 'laughing', name: 'Laughing', description: 'Closed smiling eyes and an open laugh.',
    params: { eyeOpen: 0.2, eyeSmile: 1, browUp: 0.4, browAngle: 0.15, mouthOpen: 0.72, mouthSmile: 1, mouthRound: 0.1, blush: 0.45, tongue: 0.15, tear: 0.2, sweat: 0, sparkle: 0.5 },
    vrm: { happy: 1, aa: 0.65, blink: 0.25 },
  },
  {
    id: 'frustrated', name: 'Frustrated', description: 'Tense brows, gritted mouth and a sweat drop.',
    params: { eyeOpen: 0.8, eyeSmile: 0, browUp: 0, browAngle: -0.95, mouthOpen: 0.28, mouthSmile: -0.65, mouthRound: 0.15, blush: 0.35, tongue: 0, tear: 0, sweat: 0.8, sparkle: 0 },
    vrm: { angry: 0.9, sad: 0.25, ih: 0.35 },
  },
  {
    id: 'shocked', name: 'Shocked', description: 'Tiny pupils, pale face and open mouth.',
    params: { eyeOpen: 1.25, eyeSmile: 0, browUp: 1, browAngle: 0.4, mouthOpen: 0.75, mouthSmile: -0.2, mouthRound: 0.5, blush: 0, tongue: 0, tear: 0, sweat: 0.45, sparkle: 0 },
    vrm: { surprised: 1, oh: 0.85, blink: 0.1 },
  },
  {
    id: 'disgusted', name: 'Disgusted', description: 'Squinted eyes and a crooked mouth.',
    params: { eyeOpen: 0.55, eyeSmile: 0, browUp: 0.1, browAngle: -0.65, mouthOpen: 0.2, mouthSmile: -0.7, mouthRound: 0.3, blush: 0.1, tongue: 0.25, tear: 0, sweat: 0.2, sparkle: 0 },
    vrm: { angry: 0.45, sad: 0.25, ee: 0.35 },
  },
];

export const EXPRESSION_BY_ID: Record<string, ExpressionDef> = Object.fromEntries(EXPRESSION_DEFS.map((e) => [e.id, e]));

export const NEUTRAL_PARAMS: ExpressionParams = { ...EXPRESSION_DEFS[0].params };

function arm2d(l: [number, number], r: [number, number], extra: Partial<Pose2D> = {}): Pose2D {
  return { arms: [l[0], l[1], r[0], r[1]], lean: 0, bodyY: 0, headTilt: 0, prop: 'none', ...extra };
}

export const POSE_CATEGORIES = ['Standing', 'Sitting', 'Reaction', 'Social', 'Gaming', 'Custom'];

export const POSE_DEFS: PoseDef[] = [
  // Standing
  { id: 'stand-neutral', name: 'Neutral standing', category: 'Standing', description: 'Relaxed arms at your sides.', arms2d: arm2d([12, 8], [12, 8]), favoriteDefault: true },
  { id: 'stand-relaxed', name: 'Relaxed standing', category: 'Standing', description: 'Soft arms and a small weight shift.', arms2d: arm2d([18, 2], [15, 8], { lean: -3 }) },
  { id: 'stand-hands-on-hips', name: 'Hands on hips', category: 'Standing', description: 'Elbows out with both hands at the waist.', arms2d: arm2d([46, -58], [46, -58]) },
  { id: 'stand-arms-crossed', name: 'Arms crossed', category: 'Standing', description: 'Arms folded in front of the chest.', arms2d: arm2d([38, -108], [38, -108], { bodyY: 2 }) },
  { id: 'stand-one-hand-raised', name: 'One hand raised', category: 'Standing', description: 'Right hand lifted in a greeting.', arms2d: arm2d([12, 8], [142, 168], { headTilt: -3 }), expression: 'happy' },
  { id: 'stand-hands-behind-back', name: 'Hands behind back', category: 'Standing', description: 'Open chest with arms tucked behind.', arms2d: arm2d([22, -24], [22, -24], { lean: -2 }) },
  { id: 'stand-leaning', name: 'Leaning', category: 'Standing', description: 'Weight on one leg with a sideways lean.', arms2d: arm2d([14, -26], [20, 12], { lean: 9, bodyY: 5 }) },
  { id: 'stand-confident', name: 'Confident stance', category: 'Standing', description: 'Wide stance with one hand at the hip.', arms2d: arm2d([36, -56], [18, 4], { lean: -3, bodyY: 2 }), expression: 'smug' },

  // Sitting
  { id: 'sit-normal', name: 'Normal sitting', category: 'Sitting', description: 'Upright seated pose with hands at the lap.', arms2d: arm2d([22, -42], [22, -42], { bodyY: 24, legs: 1 }) },
  { id: 'sit-cross-legged', name: 'Cross-legged sitting', category: 'Sitting', description: 'Seated with folded legs and relaxed arms.', arms2d: arm2d([30, -68], [30, -68], { bodyY: 30, legs: 2 }) },
  { id: 'sit-leaning-forward', name: 'Leaning forward', category: 'Sitting', description: 'Focused lean toward the camera.', arms2d: arm2d([18, -26], [18, -26], { bodyY: 24, lean: 8 }) },
  { id: 'sit-relaxed', name: 'Relaxed sitting', category: 'Sitting', description: 'Soft seated posture with low shoulders.', arms2d: arm2d([26, -48], [26, -48], { bodyY: 26, lean: -3 }) },
  { id: 'sit-leg-crossed', name: 'One leg crossed', category: 'Sitting', description: 'Seated with one leg over the other.', arms2d: arm2d([24, -52], [24, -52], { bodyY: 28, legs: 3 }) },
  { id: 'sit-hands-in-lap', name: 'Hands in lap', category: 'Sitting', description: 'Hands together, calm seated pose.', arms2d: arm2d([22, -70], [22, -70], { bodyY: 22, legs: 1 }) },

  // Reaction
  { id: 'react-surprised', name: 'Surprised', category: 'Reaction', description: 'Hands lift as the eyes widen.', arms2d: arm2d([54, 88], [54, 88], { bodyY: -4 }), expression: 'surprised' },
  { id: 'react-shocked', name: 'Shocked', category: 'Reaction', description: 'Both hands jump high.', arms2d: arm2d([86, 128], [86, 128], { bodyY: -7, lean: -4 }), expression: 'shocked' },
  { id: 'react-excited', name: 'Excited', category: 'Reaction', description: 'Arms thrown up in joy.', arms2d: arm2d([124, 152], [118, 148], { bodyY: -8 }), expression: 'excited' },
  { id: 'react-embarrassed', name: 'Embarrassed', category: 'Reaction', description: 'Hands close to the chest.', arms2d: arm2d([62, -112], [62, -112], { bodyY: 4, lean: -4 }), expression: 'embarrassed' },
  { id: 'react-angry', name: 'Angry', category: 'Reaction', description: 'Fists tense at the sides.', arms2d: arm2d([32, -34], [32, -34], { lean: 4 }), expression: 'angry' },
  { id: 'react-sad', name: 'Sad', category: 'Reaction', description: 'Shoulders sink and arms hang.', arms2d: arm2d([8, 2], [8, 2], { bodyY: 7, lean: 2, headTilt: 5 }), expression: 'sad' },
  { id: 'react-confused', name: 'Confused', category: 'Reaction', description: 'One hand rises while the head tilts.', arms2d: arm2d([12, 8], [128, 188], { headTilt: -8 }), expression: 'confused' },
  { id: 'react-laughing', name: 'Laughing', category: 'Reaction', description: 'One hand on the belly and a big laugh.', arms2d: arm2d([40, -74], [56, 32], { bodyY: -5 }), expression: 'laughing' },
  { id: 'react-crying', name: 'Crying', category: 'Reaction', description: 'Both hands near the eyes.', arms2d: arm2d([68, -122], [68, -122], { bodyY: 5 }), expression: 'crying' },
  { id: 'react-frustrated', name: 'Frustrated', category: 'Reaction', description: 'Hands up in a tense shake.', arms2d: arm2d([86, 152], [86, 152], { bodyY: 3 }), expression: 'frustrated' },

  // Social
  { id: 'social-wave', name: 'Waving', category: 'Social', description: 'Right hand up for a friendly wave.', arms2d: arm2d([12, 8], [148, 184], { headTilt: -3 }), expression: 'happy', favoriteDefault: true },
  { id: 'social-peace', name: 'Peace sign', category: 'Social', description: 'Right hand raised with a peace sign.', arms2d: arm2d([12, 8], [136, 168], { headTilt: 4 }), expression: 'happy' },
  { id: 'social-thumbs-up', name: 'Thumbs up', category: 'Social', description: 'Right arm out with a thumbs up.', arms2d: arm2d([12, 8], [84, 62]), expression: 'happy' },
  { id: 'social-finger-heart', name: 'Finger heart', category: 'Social', description: 'Hands meet at the chest for a finger heart.', arms2d: arm2d([52, -118], [52, -118], { headTilt: 3 }), expression: 'happy' },
  { id: 'social-pointing', name: 'Pointing', category: 'Social', description: 'Right arm points to the side.', arms2d: arm2d([12, 8], [96, 98], { lean: -3 }), expression: 'smug' },
  { id: 'social-salute', name: 'Saluting', category: 'Social', description: 'Right hand at the brow.', arms2d: arm2d([12, 8], [134, 206], { bodyY: 1 }), expression: 'happy' },
  { id: 'social-shrugging', name: 'Shrugging', category: 'Social', description: 'Both hands lift with palms out.', arms2d: arm2d([58, 122], [58, 122], { headTilt: 6 }), expression: 'confused' },
  { id: 'social-heart-hands', name: 'Heart hands', category: 'Social', description: 'Arms curve overhead to make a heart.', arms2d: arm2d([122, 188], [122, 188], { bodyY: -3, prop: 'heart' }), expression: 'happy' },
  { id: 'social-blow-kiss', name: 'Blowing a kiss', category: 'Social', description: 'One hand sends a kiss from the lips.', arms2d: arm2d([14, 10], [118, 196], { headTilt: -4 }), expression: 'happy' },

  // Gaming
  { id: 'gaming-controller', name: 'Holding a controller', category: 'Gaming', description: 'Both hands forward on a controller.', arms2d: arm2d([26, -68], [26, -68], { bodyY: 3, prop: 'controller' }), favoriteDefault: true },
  { id: 'gaming-keyboard-mouse', name: 'Keyboard and mouse', category: 'Gaming', description: 'Low hands over a desk with a focused lean.', arms2d: arm2d([36, -56], [34, -62], { lean: 4, bodyY: 5 }) },
  { id: 'gaming-victory', name: 'Victory celebration', category: 'Gaming', description: 'Both arms up after a win.', arms2d: arm2d([142, 170], [142, 170], { bodyY: -6 }), expression: 'excited' },
  { id: 'gaming-frustrated', name: 'Frustrated gaming', category: 'Gaming', description: 'Hands fly up after a bad round.', arms2d: arm2d([72, 148], [72, 148], { lean: -3 }), expression: 'frustrated' },
  { id: 'gaming-lean-screen', name: 'Leaning toward screen', category: 'Gaming', description: 'Close to the camera, hands on controls.', arms2d: arm2d([32, -64], [32, -64], { lean: 12, bodyY: 6, prop: 'controller' }), expression: 'smug' },
  { id: 'gaming-concentrating', name: 'Concentrating', category: 'Gaming', description: 'Tight grip and still shoulders.', arms2d: arm2d([24, -58], [24, -58], { lean: 6, prop: 'controller' }), expression: 'neutral' },
  { id: 'gaming-relaxed', name: 'Relaxed gaming', category: 'Gaming', description: 'Chill controller pose.', arms2d: arm2d([22, -52], [22, -52], { bodyY: 8, lean: -2, prop: 'controller' }), expression: 'happy' },
];

export const POSE_BY_ID: Record<string, PoseDef> = Object.fromEntries(POSE_DEFS.map((p) => [p.id, p]));

// Patch the heart hands pose prop cleanly.
POSE_DEFS.find((p) => p.id === 'social-heart-hands')!.arms2d.prop = 'heart';

export const ACCESSORY_DEFS: AccessoryDef[] = [
  { id: 'headphones', name: 'Studio headphones', category: 'Head', anchor: 'head', color: '#1b1d26', accent: '#ff2333', description: 'Over-ear headphones with glowing cups.', physics: false },
  { id: 'cat-ears', name: 'Cat ears', category: 'Head', anchor: 'head', color: '#22222c', accent: '#ff8aa0', description: 'Animated animal ears on top of the head.', physics: true },
  { id: 'halo', name: 'Neon halo', category: 'Head', anchor: 'head', color: '#ff3345', accent: '#ffd2d7', description: 'Glowing ring that floats above the head.', physics: true },
  { id: 'crown', name: 'Stream crown', category: 'Head', anchor: 'head', color: '#ffcf4d', accent: '#ff2333', description: 'Gold crown for winners and sub goals.', physics: false },
  { id: 'cap', name: 'MODUS cap', category: 'Head', anchor: 'head', color: '#e11d2b', accent: '#ffffff', description: 'Baseball cap with a MODUS accent.', physics: false },
  { id: 'glasses', name: 'Round glasses', category: 'Face', anchor: 'face', color: '#15151c', accent: '#c7d6ff', description: 'Thin round frames.', physics: false },
  { id: 'sunglasses', name: 'Sunglasses', category: 'Face', anchor: 'face', color: '#0d0d12', accent: '#ff2333', description: 'Dark lenses with red arms.', physics: false },
  { id: 'face-mask', name: 'Face mask', category: 'Face', anchor: 'face', color: '#232733', accent: '#7d8aa8', description: 'Low-poly style mask.', physics: false },
  { id: 'earrings', name: 'Earrings', category: 'Ears', anchor: 'ears', color: '#ffe08a', accent: '#ff2333', description: 'Small gold drops.', physics: true },
  { id: 'chain', name: 'Neon chain', category: 'Neck', anchor: 'neck', color: '#d7dbe8', accent: '#ff2333', description: 'Layered chain with a red charm.', physics: true },
  { id: 'collar', name: 'Choker collar', category: 'Neck', anchor: 'neck', color: '#121218', accent: '#ff2333', description: 'Black collar with a metal ring.', physics: false },
  { id: 'scarf', name: 'Long scarf', category: 'Neck', anchor: 'neck', color: '#8e1b2a', accent: '#ffc2c9', description: 'Warm wrap scarf with a swinging tail.', physics: true },
  { id: 'ribbon', name: 'Chest ribbon', category: 'Chest', anchor: 'chest', color: '#ff3345', accent: '#ffdce0', description: 'Large ribbon bow at the chest.', physics: false },
  { id: 'wings', name: 'Hologram wings', category: 'Back', anchor: 'back', color: '#57d7ff', accent: '#b98bff', description: 'Floating translucent wing blades.', physics: true },
  { id: 'back-sword', name: 'Back prop blade', category: 'Back', anchor: 'back', color: '#2a2d3a', accent: '#ff2333', description: 'Stylized sword worn on the back.', physics: false },
  { id: 'shoulder-pads', name: 'Armor shoulders', category: 'Body', anchor: 'shoulders', color: '#313545', accent: '#ff2333', description: 'Futuristic shoulder guards.', physics: false },
  { id: 'wristband', name: 'Wrist band', category: 'Hand', anchor: 'hand', color: '#101015', accent: '#ff2333', description: 'Sport band on the right wrist.', physics: false },
  { id: 'belt', name: 'Utility belt', category: 'Waist', anchor: 'waist', color: '#17171e', accent: '#ffb347', description: 'Pouches and a bright buckle.', physics: false },
  { id: 'tail', name: 'Floating tail', category: 'Waist', anchor: 'waist', color: '#242431', accent: '#ff3345', description: 'Springy tail with a neon tip.', physics: true },
];

export const ACCESSORY_BY_ID: Record<string, AccessoryDef> = Object.fromEntries(ACCESSORY_DEFS.map((a) => [a.id, a]));

export const ANIMATION_DEFS: AnimationDef[] = [
  { id: 'anim-idle', name: 'Idle breathing', category: 'Idle', description: 'Slow breathing, weight shift and natural blinks.', loop: true, duration: 6, motion: 'idle', intensity: 1 },
  { id: 'anim-breathe', name: 'Calm breathing', category: 'Idle', description: 'Gentle chest rise with minimal arm motion.', loop: true, duration: 5, motion: 'breathe', intensity: 1 },
  { id: 'anim-sway', name: 'Soft sway', category: 'Idle', description: 'Slow side-to-side sway with head follow.', loop: true, duration: 4, motion: 'sway', intensity: 1 },
  { id: 'anim-wave', name: 'Wave', category: 'Gesture', description: 'Raise the right hand and wave.', loop: true, duration: 1.6, motion: 'wave', intensity: 1 },
  { id: 'anim-talk', name: 'Talking gestures', category: 'Gesture', description: 'Small hand and head beats for talking.', loop: true, duration: 3.2, motion: 'talk', intensity: 1 },
  { id: 'anim-walk', name: 'Walk', category: 'Locomotion', description: 'In-place walk cycle with arm swing.', loop: true, duration: 1.1, motion: 'walk', intensity: 1 },
  { id: 'anim-run', name: 'Run', category: 'Locomotion', description: 'Fast in-place run cycle.', loop: true, duration: 0.72, motion: 'run', intensity: 1 },
  { id: 'anim-dance', name: 'Dance', category: 'Dance', description: 'Looping dance with arm waves and hip bounce.', loop: true, duration: 2.4, motion: 'dance', intensity: 1 },
  { id: 'anim-sit', name: 'Sitting loop', category: 'Pose', description: 'Seated idle breathing loop.', loop: true, duration: 3.5, motion: 'sit', intensity: 1 },
  { id: 'anim-jump', name: 'Jump', category: 'Action', description: 'Crouch, jump and land.', loop: false, duration: 0.9, motion: 'jump', intensity: 1 },
  { id: 'anim-laugh', name: 'Laugh', category: 'Reaction', description: 'Bouncing shoulders and laughing mouth.', loop: false, duration: 1.6, motion: 'laugh', intensity: 1 },
  { id: 'anim-cry', name: 'Cry', category: 'Reaction', description: 'Shaking shoulders and hands near the face.', loop: false, duration: 2.0, motion: 'cry', intensity: 1 },
  { id: 'anim-point', name: 'Point', category: 'Gesture', description: 'Point to the side and hold.', loop: false, duration: 1.2, motion: 'point', intensity: 1 },
  { id: 'anim-celebrate', name: 'Celebrate', category: 'Action', description: 'Both arms up with a victory bounce.', loop: true, duration: 1.8, motion: 'celebrate', intensity: 1 },
  { id: 'anim-react', name: 'Surprise react', category: 'Reaction', description: 'Quick recoil and wide eyes.', loop: false, duration: 1.0, motion: 'react', intensity: 1 },
];

export const ANIMATION_BY_ID: Record<string, AnimationDef> = Object.fromEntries(ANIMATION_DEFS.map((a) => [a.id, a]));

export const TRACKING_PROFILES: TrackingProfile[] = [
  { id: 'profile-face', name: 'Webcam Face Only', builtin: true, description: 'Face landmarker only. Lowest CPU use.', settings: { faceEnabled: true, handsEnabled: false, bodyEnabled: false, fps: 24 } },
  { id: 'profile-face-hands', name: 'Webcam Face and Hands', builtin: true, description: 'Face landmarks plus both hands and gestures.', settings: { faceEnabled: true, handsEnabled: true, bodyEnabled: false, fps: 24 } },
  { id: 'profile-full-body', name: 'Webcam Full Body', builtin: true, description: 'Face, hands and body pose in one pass.', settings: { faceEnabled: true, handsEnabled: true, bodyEnabled: true, fps: 24 } },
  { id: 'profile-high-precision', name: 'High-Precision Face Tracking', builtin: true, description: 'Face only at 30 fps with low smoothing.', settings: { faceEnabled: true, handsEnabled: false, bodyEnabled: false, fps: 30, smoothing: 0.18, resolution: '720' } },
  { id: 'profile-hands', name: 'Hand Tracking', builtin: true, description: 'Hands and gestures only at 30 fps.', settings: { faceEnabled: false, handsEnabled: true, bodyEnabled: false, fps: 30, resolution: '720' } },
  { id: 'profile-mocap', name: 'Full Motion Capture', builtin: true, description: 'High accuracy face, hands and body with light smoothing.', settings: { faceEnabled: true, handsEnabled: true, bodyEnabled: true, fps: 30, smoothing: 0.22, resolution: '720', sensitivity: 1.1 } },
  { id: 'profile-low-cpu', name: 'Low CPU Usage', builtin: true, description: 'Face tracking at 15 fps and 480p with stronger smoothing.', settings: { faceEnabled: true, handsEnabled: false, bodyEnabled: false, fps: 15, smoothing: 0.55, resolution: '480' } },
  { id: 'profile-gesture', name: 'Gesture Control', builtin: true, description: 'Hands and gestures at 24 fps with face off.', settings: { faceEnabled: false, handsEnabled: true, bodyEnabled: false, fps: 24, gestureEnabled: true, gestureCooldownMs: 650 } },
];

export function findBuiltinProfile(id: string): TrackingProfile | undefined {
  return TRACKING_PROFILES.find((p) => p.id === id);
}

export function poseArmsFor2D(pose: PoseDef | undefined): Pose2D {
  return pose?.arms2d ? JSON.parse(JSON.stringify(pose.arms2d)) as Pose2D : arm2d([12, 8], [12, 8]);
}

export const CALIBRATION_KEYS = ['yaw', 'pitch', 'roll', 'eyeOpen', 'gazeX', 'gazeY'] as const;
