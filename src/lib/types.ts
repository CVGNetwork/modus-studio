export type Role = 'owner' | 'admin' | 'editor' | 'viewer';

export type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
  title?: string;
  color?: string;
  active?: number;
  created_at?: string;
  last_login?: string | null;
};

export type Asset = {
  id: string;
  name: string;
  kind: 'image' | 'video' | 'audio' | 'gif' | 'subtitle' | 'model' | 'other' | string;
  mime: string;
  ext: string;
  size: number;
  folder_id?: string | null;
  project_id?: string | null;
  owner_id?: string | null;
  tags: string[];
  source: string;
  meta: Record<string, any>;
  version: number;
  created_at: string;
  updated_at: string;
  fileUrl: string;
  thumbUrl: string;
  hasThumb: boolean;
};

export type Project = {
  id: string;
  name: string;
  description: string;
  type: string;
  status: string;
  accent: string;
  owner_id?: string | null;
  ownerName?: string;
  cover_asset_id?: string | null;
  coverUrl?: string | null;
  assetCount?: number;
  memberCount?: number;
  meta: Record<string, any>;
  created_at: string;
  updated_at: string;
};

export type Job = {
  id: string;
  type: string;
  label: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress: number;
  input: Record<string, any>;
  output: Record<string, any>;
  error?: string | null;
  asset_id?: string | null;
  project_id?: string | null;
  user_id?: string | null;
  created_at: string;
  started_at?: string | null;
  finished_at?: string | null;
  asset?: Asset;
};

export type Folder = { id: string; name: string; parent_id?: string | null; asset_count?: number; created_at: string };

export type CoreStep = { id: string; title: string; module: string; detail: string; status: 'planned' | 'needs_input' | 'done'; result?: string };
export type CorePlan = {
  intent: string;
  title: string;
  summary: string;
  engine: string;
  steps: CoreStep[];
  recommended: { tools: string[]; models: { name: string; note: string }[] };
  attachments: { id: string; name: string; kind: string; role: string }[];
  studioPath: string;
  studioLabel: string;
  notes: string[];
  executed?: boolean;
  projectId?: string;
  redirect?: string;
};
export type CoreMessage = { id: string; role: 'user' | 'assistant'; content: string; meta: Record<string, any>; created_at: string };

export type WorkflowNode = { id: string; type: string; title?: string; x: number; y: number; config?: Record<string, any> };
export type WorkflowEdge = { id?: string; from: string; to: string };
export type Workflow = {
  id: string;
  name: string;
  description: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  owner_id?: string | null;
  is_template: number;
  last_run?: string | null;
  lastRun?: WorkflowRun | null;
  created_at: string;
  updated_at: string;
};
export type WorkflowRun = {
  id: string;
  workflow_id: string;
  status: string;
  log: { nodeId: string; title: string; status: string; message: string; asset?: Asset; startedAt?: string; finishedAt?: string }[];
  user_id?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
};

export type ClipEvidence = { type?: string; text: string; time?: number };
export type ClipSuggestions = { title?: string; description?: string; hashtags?: string[]; template?: string; aspect?: string };

export type Clip = {
  id: string;
  project_id?: string | null;
  asset_id: string;
  asset_name?: string;
  assetName?: string;
  title: string;
  start: number;
  end: number;
  score: number;
  tags: string[];
  status: 'pending' | 'approved' | 'rejected';
  profile: string;
  thumbUrl?: string;
  created_at: string;
  classification?: string;
  category?: string;
  summary?: string;
  quote?: string;
  dimensions?: Record<string, number>;
  reasons?: string[];
  evidence?: ClipEvidence[];
  suggestions?: ClipSuggestions;
  source?: string;
  favorite?: boolean | number;
  exported_asset_id?: string | null;
  export_status?: string;
  exportedAssetId?: string | null;
  exportedFileUrl?: string;
  exportedDownloadUrl?: string;
  exportedThumbUrl?: string;
  assetFileUrl?: string;
  assetThumbUrl?: string;
};

export type Post = {
  id: string;
  title: string;
  description: string;
  hashtags: string[];
  platforms: string[];
  asset_id?: string | null;
  thumb_asset_id?: string | null;
  assetName?: string | null;
  assetUrl?: string | null;
  thumbUrl?: string | null;
  status: 'draft' | 'scheduled' | 'published' | 'failed';
  scheduled_at?: string | null;
  published_at?: string | null;
  result: Record<string, any>;
  created_at: string;
  updated_at: string;
};

export type ToastKind = 'success' | 'error' | 'info';
