import {
  LayoutDashboard, Sparkles, FolderKanban, Images, Wand2, PenTool, SlidersHorizontal, Clapperboard, Disc3, Music, AudioLines,
  Captions, Scissors, ImagePlay, Box, Workflow, RefreshCw, MonitorPlay, Cpu, Share2, Settings, BookOpen, Radio,
  Palette, Download, PersonStanding, Plus, Play, Layers, Film, Users, HelpCircle,
} from 'lucide-react';

export type NavItem = { path: string; label: string; icon: any; desc: string; badge?: string };
export type NavSection = { label: string; items: NavItem[] };

export const NAV: NavSection[] = [
  {
    label: 'Workspace',
    items: [
      { path: '/', label: 'Dashboard', icon: LayoutDashboard, desc: 'Studio overview, system health and active work' },
      { path: '/core', label: 'Creative Core', icon: Sparkles, desc: 'Unified AI production assistant and planner' },
      { path: '/projects', label: 'Projects', icon: FolderKanban, desc: 'Local projects, version history and studio links' },
      { path: '/media', label: 'Media Library', icon: Images, desc: 'All uploaded content — browse, use or delete any file' },
    ],
  },
  {
    label: 'Create',
    items: [
      { path: '/image-pro', label: 'Image Studio Pro', icon: Palette, desc: 'Professional canvas, layers, masks, filters, PSD and photo workspaces on one shared engine' },
      { path: '/image', label: 'Image Generator', icon: Wand2, desc: 'Text-to-image, image-to-image and image tools' },
      { path: '/design', label: 'Design Studio', icon: PenTool, desc: 'Thumbnails, covers, posters, logos and layered graphics' },
      { path: '/photo', label: 'Photo Studio', icon: SlidersHorizontal, desc: 'Layered photo editing, compositing, color and retouching' },
      { path: '/video', label: 'Video Generator', icon: Clapperboard, desc: 'Text-to-video and image-to-video motion scenes' },
    ],
  },
  {
    label: 'Produce',
    items: [
      { path: '/video-pro', label: 'Video Studio Pro', icon: Film, desc: 'Preview monitors, timeline, media browser, effects, audio mixer and properties' },
      { path: '/music-videos', label: 'Music Video Studio', icon: Disc3, desc: 'Beat-synced AMV, GMV, lyric and cinematic music videos' },
      { path: '/music-pro', label: 'Music Studio Pro', icon: Music, desc: 'DAW workspaces, arrangement, piano roll, mixer, instruments, effects and recording' },
      { path: '/audio', label: 'Audio Editor', icon: AudioLines, desc: 'Trim, clean, restore, effect and synthesize audio' },
      { path: '/captions', label: 'Caption Studio', icon: Captions, desc: 'Transcribe, style, translate, burn in and export SRT/VTT' },
      { path: '/broadcast', label: 'Broadcast Studio', icon: Radio, desc: 'OBS-style and Streamlabs-style scenes, audio, widgets, recording and multistream RTMP' },
      { path: '/vtuber', label: 'VTuber Studio', icon: PersonStanding, desc: 'Avatar preview, tracking, poses, animation, model editor, expressions, accessories and webcam tracking' },
      { path: '/clipper', label: 'Auto Clipper', icon: Scissors, desc: 'Automatic gameplay highlights for Shorts, Reels and TikTok' },
      { path: '/gif', label: 'GIF Studio', icon: ImagePlay, desc: 'Video and image to GIF, boomerang loops and stickers' },
      { path: '/animation', label: '3D & Animation', icon: Box, desc: '3D scene builder, materials, lights, keyframes and GLB export' },
    ],
  },
  {
    label: 'Automate',
    items: [
      { path: '/workflows', label: 'Workflow Builder', icon: Workflow, desc: 'Visual node pipelines connecting every studio' },
      { path: '/converter', label: 'Media Converter', icon: RefreshCw, desc: 'Batch conversion for video, audio, image, GIF and subtitles' },
      { path: '/renders', label: 'Render Center', icon: MonitorPlay, desc: 'Export queue, progress tracking and job history' },
    ],
  },
  {
    label: 'Studio',
    items: [
      { path: '/models', label: 'Model Manager', icon: Cpu, desc: 'Local models, hardware fit, licenses and ComfyUI checkpoints' },
      { path: '/social', label: 'Social Publisher', icon: Share2, desc: 'Platform connections, clip import, scheduling and verified publishing' },
      { path: '/guides', label: 'How-to Guides', icon: BookOpen, desc: 'Step-by-step guides for every studio and platform' },
      { path: '/download', label: 'Download & Updates', icon: Download, desc: 'Download MODUS from GitHub Releases and install automatic updates' },
      { path: '/settings', label: 'Settings', icon: Settings, desc: 'Connectors, backups and studio preferences' },
    ],
  },
];

export const WHATS_NEW_ITEM: NavItem = { path: '/whats-new', label: "What's New", icon: Sparkles, desc: 'Current version and full update log' };

export const ALL_NAV = [
  ...NAV.flatMap((s) => s.items.map((i) => ({ ...i, section: s.label }))),
  { ...WHATS_NEW_ITEM, section: 'Studio' },
];

export const SECTION_BLURB: Record<string, string> = {
  Workspace: 'Plan, organize and keep every production in view.',
  Create: 'Generate images, graphics, photo edits and motion.',
  Produce: 'Edit video, music, audio, captions, clips, GIFs and 3D.',
  Automate: 'Chain studios, convert media and track every render.',
  Studio: 'Manage models, platforms, downloads, updates, help and studio settings.',
};

// The ten primary destinations plus More, in the requested order.
export const PRIMARY_NAV: { path: string; label: string; icon: any }[] = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard },
  { path: '/core', label: 'Creative Core', icon: Sparkles },
  { path: '/projects', label: 'Projects', icon: FolderKanban },
  { path: '/media', label: 'Media Library', icon: Images },
  { path: '/image-pro', label: 'Image Studio', icon: Palette },
  { path: '/video-pro', label: 'Video Studio', icon: Clapperboard },
  { path: '/music-pro', label: 'Music Studio', icon: Music },
  { path: '/audio', label: 'Audio Studio', icon: AudioLines },
  { path: '/broadcast', label: 'Streaming Studio', icon: Radio },
  { path: '/vtuber', label: 'VTuber Studio', icon: PersonStanding },
];

export const PRIMARY_PATHS = PRIMARY_NAV.map((p) => p.path);

export function navByPath(path: string) {
  return ALL_NAV.find((n) => n.path === path) || null;
}

export function primaryItem(path: string) {
  return PRIMARY_NAV.find((p) => p.path === path) || null;
}

export function pathIsActive(activePath: string, path: string): boolean {
  if (path === '/') return activePath === '/';
  return activePath === path || activePath.startsWith(path + '/');
}

// ---------- Creative workspace profiles ----------
// "native" studios already ship their own full production chrome and layouts
// (OBS/Streamlabs switch, GIMP/Photoshop docks, DAW workspace, video timeline).
// "framed" studios use the universal MODUS workspace frame: tools rail, inspector
// and a task panel with presets, resizing, docking, floating and saved layouts.
export type WorkspaceProfile = {
  path: string;
  label: string;
  icon: any;
  blurb: string;
  chrome: 'native' | 'framed';
  features: string[];
  related: string[];
  modeNote?: string;
};

const FRAME_RELATED: Record<string, string[]> = {
  '/image': ['/image-pro', '/design', '/photo'],
  '/design': ['/image-pro', '/photo', '/image'],
  '/photo': ['/image-pro', '/design', '/image'],
  '/video': ['/video-pro', '/music-videos', '/animation'],
  '/music-videos': ['/music-pro', '/video-pro', '/audio'],
  '/audio': ['/music-pro', '/music-videos', '/captions'],
  '/captions': ['/video-pro', '/audio', '/clipper'],
  '/clipper': ['/video-pro', '/captions', '/gif'],
  '/gif': ['/video-pro', '/converter', '/clipper'],
  '/animation': ['/video-pro', '/models', '/workflows'],
  '/workflows': ['/renders', '/converter', '/core'],
  '/converter': ['/video-pro', '/audio', '/renders'],
  '/renders': ['/workflows', '/media', '/converter'],
  '/models': ['/image', '/video', '/core'],
  '/social': ['/clipper', '/captions', '/projects'],
};

const PROFILE_META: Record<string, { blurb: string; features: string[]; modeNote?: string; chrome?: 'native' | 'framed' }> = {
  '/image-pro': {
    chrome: 'native', modeNote: 'Canvas · toolbars · layers · masks · properties · effects',
    blurb: 'Full pro image workspace with Photoshop and GIMP layouts.', features: ['Canvas and toolbars', 'Layers and masks', 'Properties and effects'],
  },
  '/video-pro': {
    chrome: 'native', modeNote: 'Preview monitors · timeline · media browser · effects · audio mixer · properties',
    blurb: 'Full video production workspace with its own menus and panels.', features: ['Preview monitors', 'Timeline and media browser', 'Effects, audio mixer and properties'],
  },
  '/music-pro': {
    chrome: 'native', modeNote: 'Arrangement · piano roll · mixer · instruments · effects · recording',
    blurb: 'DAW workspace with arrangement, piano roll, mixer, instruments, effects and recording.', features: ['Arrangement and piano roll', 'Mixer and effects', 'Instrument browser and recording'],
  },
  '/broadcast': {
    chrome: 'native', modeNote: 'OBS-style and Streamlabs-style interfaces',
    blurb: 'Streaming workspace with OBS and Streamlabs layouts, scenes, audio and multistream.', features: ['OBS and Streamlabs interface switch', 'Scenes, sources and Studio Mode', 'Audio mixer and RTMP targets'],
  },
  '/vtuber': {
    chrome: 'native', modeNote: 'Preview · tracking · poses · animation · model · expressions · accessories · webcam',
    blurb: 'Avatar production workspace with tracking, rigging, poses and output.', features: ['Avatar preview and model editor', 'Face, hand, pose and webcam tracking', 'Expressions, accessories and animation'],
  },
  '/image': { blurb: 'Generate images from text or references with the procedural or ComfyUI engine.', features: ['Prompt and reference inputs', 'Aspect and style controls', 'Results saved to the Media Library'] },
  '/design': { blurb: 'Build thumbnails, covers, posters and layered graphics.', features: ['Layered layout canvas', 'Text and shape tools', 'Export straight to projects'] },
  '/photo': { blurb: 'Edit and retouch photos with adjustments, layers and filters.', features: ['Color and tone controls', 'Retouching tools', 'Layer compositing'] },
  '/video': { blurb: 'Create motion scenes from text or still images.', features: ['Scene and timing controls', 'Motion presets', 'Render queue integration'] },
  '/music-videos': { blurb: 'Assemble beat-synced music videos with scenes, lyrics and transitions.', features: ['Beat sync and scene editor', 'Lyrics and titles', 'Timeline render export'] },
  '/audio': { blurb: 'Trim, clean, restore, effect and synthesize audio files.', features: ['Waveform editing and trim', 'Effects and restoration', 'SFX synthesis and export'] },
  '/captions': { blurb: 'Transcribe, style, translate and burn in captions.', features: ['Whisper transcription', 'Caption styling and translation', 'SRT/VTT and burn-in export'] },
  '/clipper': { blurb: 'Find highlight moments and export short clips.', features: ['Automatic highlight detection', 'Vertical and square formats', 'Batch clip export'] },
  '/gif': { blurb: 'Turn videos and images into GIF loops and stickers.', features: ['Trim and frame rate', 'Boomerang and loop modes', 'Sticker export'] },
  '/animation': { blurb: 'Build 3D scenes with materials, lights and keyframes.', features: ['Scene hierarchy', 'Materials and lighting', 'Keyframes and GLB export'] },
  '/workflows': { blurb: 'Connect studios in visual node pipelines.', features: ['Node pipeline editor', 'Custom and built-in workflows', 'Run history and outputs'] },
  '/converter': { blurb: 'Batch convert video, audio, images, GIFs and subtitles.', features: ['Batch queue', 'Format and codec selection', 'Output naming and destination'] },
  '/renders': { blurb: 'Monitor exports and background render jobs.', features: ['Running and queued jobs', 'Progress and errors', 'Saved render history'] },
  '/models': { blurb: 'Manage local AI models, hardware fit and checkpoints.', features: ['Model inventory', 'Hardware fit checks', 'ComfyUI checkpoint list'] },
  '/social': { blurb: 'Connect platforms, import clips and schedule publishing.', features: ['Platform connections', 'Post scheduling', 'Verified publishing status'] },
};

export const WORKSPACE_PROFILES: Record<string, WorkspaceProfile> = Object.fromEntries(
  ALL_NAV.filter((item) => PROFILE_META[item.path]).map((item) => {
    const meta = PROFILE_META[item.path];
    return [item.path, {
      path: item.path,
      label: item.path === '/image-pro' ? 'Image Studio' : item.path === '/video-pro' ? 'Video Studio' : item.path === '/music-pro' ? 'Music Studio' : item.path === '/audio' ? 'Audio Studio' : item.path === '/broadcast' ? 'Streaming Studio' : item.path === '/vtuber' ? 'VTuber Studio' : item.label,
      icon: item.icon,
      blurb: meta.blurb,
      chrome: meta.chrome || 'framed',
      features: meta.features,
      related: FRAME_RELATED[item.path] || [],
      modeNote: meta.modeNote,
    }];
  }),
);

export function workspaceProfileFor(path: string): WorkspaceProfile | null {
  return WORKSPACE_PROFILES[path] || null;
}

export const LAST_ROUTE_KEY = 'modus.lastStudioRoute.v1';

export function readLastStudioRoute(): string {
  try {
    const saved = window.localStorage.getItem(LAST_ROUTE_KEY) || '';
    if (saved.startsWith('/') && saved !== '/' && saved !== '/projects' && saved !== '/media') return saved;
  } catch { /* storage can be blocked */ }
  return '';
}

export function rememberStudioRoute(path: string) {
  try {
    if (path && path.startsWith('/') && path !== '/' && path !== '/projects' && path !== '/media') {
      window.localStorage.setItem(LAST_ROUTE_KEY, path);
    }
  } catch { /* ignore */ }
}

export const DASHBOARD_QUICK_ICONS = { Plus, Play, Layers, Film, Users, HelpCircle };
