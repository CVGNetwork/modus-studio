export type ApiOptions = { method?: string; body?: any; form?: FormData };

export async function api<T = any>(path: string, opts: ApiOptions = {}): Promise<T> {
  const method = opts.method || (opts.body !== undefined || opts.form ? 'POST' : 'GET');
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.form ? opts.form : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new Error('Cannot reach the MODUS server. Check that it is running on port 8787.');
  }
  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }
  if (res.status === 401 && !path.startsWith('/api/auth/')) {
    window.dispatchEvent(new Event('modus:unauthorized'));
  }
  if (!res.ok) {
    const err: any = new Error(data.error || `Request failed (${res.status}).`);
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export type UploadAssetOptions = {
  name?: string;
  projectId?: string | null;
  folderId?: string | null;
  tags?: string[];
  source?: string;
  kind?: string;
  meta?: Record<string, any>;
  /** Called with upload progress 0–100 while the file streams to the server. */
  onProgress?: (percent: number) => void;
};

// Large uploads use resumable chunks: POST /api/uploads/init creates a session, each PUT sends 32 MB at a
// known offset, and POST /api/uploads/:id/complete turns the assembled file into a library asset.
// Files of 1-3 hours (up to MODUS_MAX_UPLOAD_GB, default 25 GB) never sit in browser or server RAM,
// and a dropped connection resumes from the last byte the server confirmed.
const UPLOAD_CHUNK_BYTES = 32 * 1024 * 1024;

async function readJsonSafe(res: Response): Promise<any> {
  try { return await res.json(); } catch { return {}; }
}

type UploadInit = { upload: { id: string; received: number; size: number } };

export async function uploadAsset(file: File | Blob, opts: UploadAssetOptions = {}): Promise<{ asset: any }> {
  const fileName = opts.name || (file instanceof File && file.name ? file.name : 'upload.bin');
  const size = Number(file.size || 0);
  if (!size) throw new Error('The uploaded file is empty.');
  const report = (p: number) => opts.onProgress?.(Math.max(0, Math.min(100, Math.round(p))));
  report(0);
  const init = await api<UploadInit>('/api/uploads/init', {
    body: {
      name: fileName, size, mime: file.type || 'application/octet-stream',
      projectId: opts.projectId || undefined, folderId: opts.folderId || undefined,
      tags: opts.tags || undefined, source: opts.source || undefined, kind: opts.kind || undefined, meta: opts.meta || undefined,
    },
  });
  const uploadId = init?.upload?.id;
  if (!uploadId) throw new Error('The server did not create an upload session.');
  let offset = Math.max(0, Math.min(size, Number(init.upload.received || 0)));
  report((offset / size) * 100);
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  for (let round = 0; round < 4; round++) {
    let netFailures = 0;
    while (offset < size) {
      const end = Math.min(size, offset + UPLOAD_CHUNK_BYTES);
      let res: Response | null = null;
      try {
        res = await fetch(`/api/uploads/${uploadId}/chunk?offset=${offset}`, {
          method: 'PUT', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: file.slice(offset, end),
        });
      } catch {
        res = null;
      }
      if (!res) {
        netFailures++;
        if (netFailures > 6) throw new Error('The connection to the MODUS server was lost during the upload. Check that the server is running, then start the upload again.');
        await sleep(Math.min(4000, 400 * netFailures));
        continue;
      }
      netFailures = 0;
      const data = await readJsonSafe(res);
      if (res.ok) {
        const received = Number(data?.upload?.received);
        offset = Number.isFinite(received) && received > offset ? received : end;
        report(Math.min(99, (offset / size) * 100));
        continue;
      }
      if (res.status === 401) window.dispatchEvent(new Event('modus:unauthorized'));
      if (res.status === 409) {
        if (data?.restart) {
          try { await fetch(`/api/uploads/${uploadId}`, { method: 'DELETE', credentials: 'same-origin' }); } catch { /* ignore */ }
          throw new Error(data.error || 'The upload session expired. Start the upload again.');
        }
        const received = Number(data?.received);
        if (Number.isFinite(received)) {
          offset = Math.max(0, Math.min(size, received));
          report(Math.min(99, (offset / size) * 100));
          continue;
        }
      }
      throw Object.assign(new Error(data?.error || `Upload failed (${res.status}).`), { status: res.status });
    }

    // Every chunk is on disk. Finish, with a short retry for temporary server errors.
    let completeRes: Response | null = null;
    let completeData: any = {};
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        completeRes = await fetch(`/api/uploads/${uploadId}/complete`, { method: 'POST', credentials: 'same-origin' });
        completeData = await readJsonSafe(completeRes);
      } catch {
        completeRes = null;
      }
      if (completeRes && completeRes.status < 500) break;
      await sleep(600 * (attempt + 1));
    }
    if (completeRes?.ok && completeData.asset) {
      report(100);
      return { asset: completeData.asset };
    }
    if (completeRes?.status === 401) window.dispatchEvent(new Event('modus:unauthorized'));
    const missing = Number(completeData?.received);
    if (completeRes?.status === 409 && Number.isFinite(missing) && missing < size && !completeData?.restart) {
      offset = Math.max(0, Math.min(size, missing));
      report(Math.min(99, (offset / size) * 100));
      continue;
    }
    throw new Error(completeData?.error || (completeRes ? `Could not finish the upload (${completeRes.status}).` : 'The connection to the MODUS server was lost while finishing the upload. Start the upload again.'));
  }
  throw new Error('The upload could not be completed after several tries. Start the upload again.');
}

export async function saveTextAsset(name: string, content: string, mime: string, opts: { projectId?: string | null; tags?: string[]; source?: string; kind?: string } = {}): Promise<{ asset: any }> {
  const blob = new Blob([content], { type: mime });
  const file = new File([blob], name, { type: mime });
  return uploadAsset(file, { ...opts, name });
}

export async function runJob(type: string, input: Record<string, any>, onUpdate?: (job: any) => void, label?: string): Promise<any> {
  const { job } = await api('/api/jobs', { body: { type, input, label } });
  return waitForJob(job.id, onUpdate);
}

export async function waitForJob(jobId: string, onUpdate?: (job: any) => void, opts: { timeoutMs?: number; pollMs?: number } = {}): Promise<any> {
  const timeoutMs = opts.timeoutMs ?? 15 * 60 * 1000;
  const pollMs = opts.pollMs ?? 600;
  const start = Date.now();
  for (;;) {
    const { job } = await api(`/api/jobs/${jobId}`);
    onUpdate?.(job);
    if (job.status === 'done') return job;
    if (job.status === 'failed') throw new Error(job.error || 'The job failed.');
    if (job.status === 'cancelled') throw new Error('The job was cancelled.');
    if (Date.now() - start > timeoutMs) throw new Error('The job is taking longer than expected. Check Render Center for its status.');
    await new Promise((r) => setTimeout(r, pollMs));
  }
}

export function formatBytes(bytes: number | null | undefined): string {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function fmtTime(sec: number | null | undefined): string {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}:${String(m % 60).padStart(2, '0')}:${String(Math.floor(r)).padStart(2, '0')}`;
  }
  return `${m}:${r.toFixed(1).padStart(4, '0')}`;
}

export function timeAgo(input?: string | null): string {
  if (!input) return '—';
  const t = new Date(input).getTime();
  if (Number.isNaN(t)) return '—';
  const diff = Math.max(0, Date.now() - t);
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(input).toLocaleDateString();
}

export function formatDate(input?: string | null): string {
  if (!input) return '—';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function downloadText(name: string, text: string, mime = 'text/plain') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function kindLabel(kind: string): string {
  const map: Record<string, string> = { image: 'Image', video: 'Video', audio: 'Audio', gif: 'GIF', subtitle: 'Subtitles', model: '3D / Model', other: 'File' };
  return map[kind] || kind;
}

export function titleCase(s: string): string {
  return s.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function projectTypeLabel(t: string): string {
  const map: Record<string, string> = { 'music-video': 'Music Video', production: 'Production', design: 'Design', image: 'Image', video: 'Video', music: 'Music', clips: 'Clips', captions: 'Captions', workflow: 'Workflow', animation: '3D / Animation' };
  return map[t] || titleCase(t);
}

export function statusLabel(s: string): string {
  const map: Record<string, string> = { draft: 'Draft', in_progress: 'In progress', review: 'In review', complete: 'Complete', archived: 'Archived', pending: 'Pending', approved: 'Approved', rejected: 'Rejected', queued: 'Queued', running: 'Running', done: 'Done', failed: 'Failed', cancelled: 'Cancelled', scheduled: 'Scheduled', published: 'Published' };
  return map[s] || titleCase(s);
}
