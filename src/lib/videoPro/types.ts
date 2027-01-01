// MODUS Video Studio Pro — shared project types.
export type WorkspaceId = 'premiere' | 'aftereffects' | 'mediaencoder' | 'audition' | 'character' | 'animate' | 'plugins';
export type ClipKind = 'video' | 'image' | 'audio' | 'title' | 'shape' | 'nested';
export type TrackKind = 'video' | 'audio';

export type Keyframe = { t: number; v: number };

export type EffectInstance = { uid: string; id: string; enabled: boolean; params: Record<string, any>; name?: string; pluginId?: string };

export type Grade = {
  exposure: number; contrast: number; highlights: number; shadows: number; whites: number; blacks: number;
  temperature: number; tint: number; saturation: number; vibrance: number;
  wheelLift: [number, number, number]; wheelGamma: [number, number, number]; wheelGain: [number, number, number];
  hslHue: number; hslSat: number; selective: { reds: number; yellows: number; greens: number; cyans: number; blues: number; magentas: number };
  curve: { x: number; y: number }[]; lutId?: string;
};

export type TitleProps = {
  text: string; fontFamily: string; fontSize: number; color: string; bold: boolean; italic: boolean; align: 'left' | 'center' | 'right';
  x: number; y: number; width: number; outline: number; outlineColor: string; shadow: boolean; bg: string; bgOpacity: number; tracking: number; lineHeight: number; underline: boolean;
  gradient?: boolean; gradientColor?: string; anim?: string;
};
export type ShapeProps = { shape: 'rect' | 'ellipse' | 'line' | 'triangle'; fill: string; stroke: string; strokeWidth: number; x: number; y: number; w: number; h: number; opacity: number };
export type TransitionRef = { type: string; xfade?: string; duration: number };

export type Clip = {
  id: string; trackId: string; kind: ClipKind; assetId?: string; assetKind?: string; name: string;
  start: number; duration: number; inPoint: number; speed: number; reversed: boolean;
  volume: number; opacity: number; scale: number; x: number; y: number; rotation: number;
  fadeIn: number; fadeOut: number; transitionIn?: TransitionRef;
  chromaKey?: boolean; chromaColor?: string; chromaSimilarity?: number; chromaBlend?: number;
  effects: EffectInstance[]; audioEffects: EffectInstance[]; grade: Grade; audioChain?: string[];
  keyframes: Record<string, Keyframe[]>;
  groupId?: string; linkedId?: string; color?: string; precompId?: string; parentId?: string; matteFrom?: string;
  title?: TitleProps; shape?: ShapeProps; volumeDb?: number;
};
export type Track = {
  id: string; name: string; kind: TrackKind; color: string; locked: boolean; hidden: boolean; muted: boolean; solo: boolean;
  group?: string; height: number; order: number; volume: number; automation?: Keyframe[];
};
export type Marker = { id: string; time: number; label: string; color: string; note?: string };
export type Caption = { id: string; start: number; end: number; text: string; speaker?: string };
export type Precomp = { id: string; name: string; duration: number; tracks: Track[]; clips: Clip[] };
export type MediaRef = {
  assetId: string; name: string; kind: string; duration: number; width?: number; height?: number; hasAudio?: boolean; mime?: string; ext?: string;
  tags: string[]; favorite?: boolean; collection?: string; missing?: boolean; proxyAssetId?: string; proxyOf?: string; relinkName?: string; proxyFileUrl?: string;
  fileUrl?: string; thumbUrl?: string;
};
export type CharacterTrigger = { id: string; key: string; label: string; expression: 'neutral' | 'happy' | 'surprised' | 'angry' | 'sad' | 'wink' | 'squint' | 'wow'; motion: string };
export type CharacterPreset = {
  id: string; name: string; skin: string; hair: string; hairStyle: 'short' | 'long' | 'bun' | 'mohawk' | 'bald'; shirt: string; bg: string; eyeColor: string;
  headScale: number; eyeGap: number; mouthScale: number; accessory: 'none' | 'glasses' | 'headphones' | 'cap'; triggers: CharacterTrigger[];
};
export type CharacterTake = { id: string; name: string; duration: number; keys: { t: number; expr: string; mouth: number; blink: boolean; motion?: string }[]; createdAt: string };
export type AnimateSymbol = { id: string; name: string; kind: 'shape' | 'emoji' | 'text'; content: string; color: string };
export type AnimateData = {
  frames: string[]; fps: number; onionSkin: boolean; onionPrev: number; onionNext: number; currentFrame: number;
  symbols: AnimateSymbol[]; width: number; height: number;
};
export type VpProject = {
  schema: 'modus.videopro/1'; localId: string; modusProjectId?: string | null; name: string; width: number; height: number; fps: number;
  tracks: Track[]; clips: Clip[]; markers: Marker[]; captions: Caption[]; precomps: Precomp[]; media: MediaRef[];
  characters: CharacterPreset[]; takes: CharacterTake[]; animate: AnimateData; luts: Record<string, { name: string; size: number; data: string }>;
  multicam: { angles: string[] }; createdAt: string; updatedAt: string;
};
export type ExportSettings = {
  presetId: string; format: 'mp4' | 'mov' | 'webm' | 'gif' | 'wav' | 'mp3'; encoder: string; width: number; height: number; fps: number;
  crf: number; videoBitrate?: string; audioBitrate: string; alias?: string; destination?: string; fileName?: string; autoName: boolean; presetName?: string;
};
export type QueueItem = {
  id: string; name: string; fileName: string; settings: ExportSettings; status: 'queued' | 'running' | 'done' | 'error' | 'cancelled';
  progress: number; jobId?: string; assetId?: string; assetUrl?: string; thumbUrl?: string; exportedTo?: string; error?: string; createdAt: string; finishedAt?: string;
};
export type HistoryEntry = { id: string; label: string; at: string };

export function emptyGrade(): Grade {
  return {
    exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, temperature: 0, tint: 0, saturation: 0, vibrance: 0,
    wheelLift: [0, 0, 0], wheelGamma: [0, 0, 0], wheelGain: [0, 0, 0],
    hslHue: 0, hslSat: 0, selective: { reds: 0, yellows: 0, greens: 0, cyans: 0, blues: 0, magentas: 0 },
    curve: [{ x: 0, y: 0 }, { x: 0.25, y: 0.25 }, { x: 0.5, y: 0.5 }, { x: 0.75, y: 0.75 }, { x: 1, y: 1 }], lutId: undefined,
  };
}
export function defaultTitle(): TitleProps {
  return { text: 'Your title', fontFamily: 'Arial Black', fontSize: 0.085, color: '#ffffff', bold: true, italic: false, align: 'center', x: 0.5, y: 0.42, width: 0.86, outline: 3, outlineColor: '#000000', shadow: true, bg: '', bgOpacity: 0.65, tracking: 0, lineHeight: 1.2, underline: false, gradient: false, gradientColor: '#38bdf8', anim: 'fade' };
}
export function defaultShape(): ShapeProps {
  return { shape: 'rect', fill: '#38bdf8', stroke: '#ffffff', strokeWidth: 0, x: 0.1, y: 0.1, w: 0.3, h: 0.2, opacity: 1 };
}
