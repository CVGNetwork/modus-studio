import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clapperboard, Download, Film, FolderOpen, Keyboard, Layers, Link2, Maximize2, Mic2, Minimize2, Package, Redo2, Save, Sliders, Sparkles, Undo2, Upload, X, ArrowLeft, ExternalLink,
} from 'lucide-react';
import { api, uploadAsset } from '../lib/api';
import { useToast } from '../lib/store';
import { isPopoutWindow, openToolWindow } from '../lib/windows';
import { EFFECTS, SHORTCUTS, WORKSPACES } from '../lib/videoPro/catalog';
import {
  addMarker, addMedia, addShapeClip, addTitleClip, addTrack, createPrecomp, deleteClips, duplicateClip, exportProjectJson, fmtTc, groupClips, linkClips, listLocalProjects, loadDraft, loadLocalProject, mediaFromAsset, newProject, normalizeProject, projectDuration, removeKeyframe, saveDraft, saveLocalProject, splitClip, uid, ungroupClips,
} from '../lib/videoPro/engine';
import { fetchPluginCatalog, pluginEffectDefs } from '../lib/videoPro/plugins';
import { downloadText } from '../lib/videoPro/download';
import type { Asset } from '../lib/types';
import type { ExportSettings, HistoryEntry, VpProject, WorkspaceId } from '../lib/videoPro/types';
import { emptyGrade } from '../lib/videoPro/types';
import { VpContext, WORKSPACE_PANELS, emptyLayout, type VpContextValue, type WsLayout } from '../components/videopro/ctx';
import { PremiereWorkspace, AudioWorkspace } from '../components/videopro/SimpleWorkspaces';
import { AeWorkspace } from '../components/videopro/AeWorkspace';
import { CharacterWorkspace } from '../components/videopro/CharacterWorkspace';
import { AnimateWorkspace } from '../components/videopro/AnimateWorkspace';
import { EncodeWorkspace } from '../components/videopro/EncodeWorkspace';
import { PluginManagerPanel } from '../components/videopro/PluginManager';
import { PanelFrame } from '../components/videopro/Dock';

const LAYOUT_KEY = 'modus.videopro.layouts.v1';
type MenuEntry = { label?: string; hint?: string; run?: () => void; disabled?: boolean; sep?: boolean; checked?: boolean; href?: string };
type MenuGroup = { id: string; label: string; items: MenuEntry[] };

export default function VideoStudioPro() {
  const toastApi = useToast();
  const toast = useMemo(() => ({ success: toastApi.success, error: toastApi.error, info: toastApi.info }), [toastApi.success, toastApi.error, toastApi.info]);
  const rootRef = useRef<HTMLDivElement>(null); const importRef = useRef<HTMLInputElement>(null); const jsonRef = useRef<HTMLInputElement>(null);
  const [project, setProjectState] = useState<VpProject>(() => { const d = loadDraft(); return d ? normalizeProject(d) : newProject('Untitled Sequence'); });
  const projectRef = useRef(project); const setProjectBoth = (p: VpProject) => { projectRef.current = p; setProjectState(p); };
  const [past, setPast] = useState<VpProject[]>([]); const [future, setFuture] = useState<VpProject[]>([]); const pastRef = useRef<VpProject[]>([]); const futureRef = useRef<VpProject[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>(() => [{ id: 'h0', label: 'Project loaded', at: new Date().toISOString() }]);
  const pushHist = (label: string) => setHistory((h) => [...h.slice(-79), { id: uid('h_'), label, at: new Date().toISOString() }]);

  const apply = useCallback((fn: (p: VpProject) => VpProject, label = 'Edit') => {
    const cur = projectRef.current; let next: VpProject; try { next = fn(cur); } catch (e: any) { toast.error(e?.message || 'Action failed.'); return; } if (!next || next === cur) return;
    pastRef.current = [...pastRef.current.slice(-59), cur]; setPast(pastRef.current); futureRef.current = []; setFuture([]); pushHist(label); setProjectBoth({ ...next, updatedAt: new Date().toISOString() });
  }, [toast]);
  const replaceProject = useCallback((p: VpProject, label = 'Open project') => { const cur = projectRef.current; pastRef.current = [...pastRef.current.slice(-59), cur]; setPast(pastRef.current); futureRef.current = []; setFuture([]); pushHist(label); setProjectBoth({ ...normalizeProject(p), updatedAt: new Date().toISOString() }); }, []);
  const undo = useCallback(() => { const prev = pastRef.current[pastRef.current.length - 1]; if (!prev) return; const cur = projectRef.current; pastRef.current = pastRef.current.slice(0, -1); setPast(pastRef.current); futureRef.current = [cur, ...futureRef.current].slice(0, 60); setFuture(futureRef.current); setProjectBoth(prev); pushHist('Undo'); }, []);
  const redo = useCallback(() => { const next = futureRef.current[0]; if (!next) return; const cur = projectRef.current; futureRef.current = futureRef.current.slice(1); setFuture(futureRef.current); pastRef.current = [...pastRef.current.slice(-59), cur]; setPast(pastRef.current); setProjectBoth(next); pushHist('Redo'); }, []);

  // Playback / transport
  const [playhead, setPlayheadState] = useState(0); const playheadRef = useRef(0); const setPlayhead = useCallback((t: number) => { playheadRef.current = t; setPlayheadState(t); }, []);
  const [playing, setPlayingState] = useState(false); const [fps, setFps] = useState(30); const duration = projectDuration(project);
  const setPlaying = useCallback((v: boolean) => setPlayingState(v), []); const togglePlay = useCallback(() => setPlayingState((p) => !p), []);
  const [inPoint, setInPoint] = useState<number | null>(null); const [outPoint, setOutPoint] = useState<number | null>(null);
  useEffect(() => { setFps(project.fps); }, [project.fps]);
  useEffect(() => { if (!playing) return; let raf = 0; let last = performance.now();
    const tick = (now: number) => { const dt = Math.min(0.25, (now - last) / 1000); last = now; const dur = Math.max(0.05, projectDuration(projectRef.current)); const start = inPoint !== null ? inPoint : 0; const stopAt = outPoint !== null ? Math.min(outPoint, dur) : dur; let cur = playheadRef.current; if (cur < start - 0.001 || cur >= stopAt) cur = start; const next = cur + dt; if (next >= stopAt) { setPlayhead(stopAt >= dur ? dur : stopAt); setPlayingState(false); return; } setPlayhead(next); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [playing, inPoint, outPoint, setPlayhead]);

  // Selection
  const [selectedIds, setSelectedIds] = useState<string[]>([]); const selectedId = selectedIds[0] || null;
  const select = useCallback((id: string | null, additive = false) => { setSelectedIds((prev) => { if (!id) return []; if (!additive) return [id]; return prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]; }); }, []);
  const selectMany = useCallback((ids: string[]) => setSelectedIds(ids), []);

  // Dependencies: plugins, library, MODUS projects
  const [catalog, setCatalog] = useState<any>(null); const [libraryAssets, setLibraryAssets] = useState<Asset[]>([]); const [modusProjects, setModusProjects] = useState<{ id: string; name: string }[]>([]);
  const refreshPlugins = useCallback(async (force = false) => { try { const c = await fetchPluginCatalog(); setCatalog(c); } catch (e: any) { if (force) toast.error(e?.message || 'Could not load the plugin catalog.'); } }, [toast]);
  const refreshLibrary = useCallback(async () => { try { const d = await api('/api/assets?limit=500'); setLibraryAssets(d.assets || []); } catch { /* offline library stays as-is */ } }, []);
  useEffect(() => { refreshPlugins(); refreshLibrary(); api('/api/projects').then((d) => setModusProjects((d.projects || []).map((x: any) => ({ id: x.id, name: x.name })))).catch(() => {}); }, [refreshPlugins, refreshLibrary]);
  const defs = useMemo(() => [...EFFECTS, ...pluginEffectDefs(catalog)], [catalog]); const defsMap = useMemo(() => new Map(defs.map((d) => [d.id, d])), [defs]); const bakedDefsFor = useCallback(() => defs, [defs]);

  // Workspace and layouts
  const [workspace, setWorkspaceState] = useState<WorkspaceId>('premiere'); const prevWorkspace = useRef<WorkspaceId>('premiere');
  const [layouts, setLayouts] = useState<Record<string, WsLayout>>(() => { try { const x = JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}'); return x && typeof x === 'object' ? x : {}; } catch { return {}; } });
  useEffect(() => { try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layouts)); } catch {} }, [layouts]);
  const layout = layouts[workspace] || emptyLayout();
  const setLayout = useCallback((updater: (l: WsLayout) => WsLayout) => { setLayouts((ls) => { const ws = workspace; const cur = ls[ws] || emptyLayout(); return { ...ls, [ws]: updater(cur) }; }); }, [workspace]);
  const resetLayout = useCallback(() => setLayouts((ls) => ({ ...ls, [workspace]: emptyLayout() })), [workspace]);
  const setWorkspace = useCallback((w: WorkspaceId) => { setPlayingState(false); saveDraft(projectRef.current); if (w === 'plugins') prevWorkspace.current = workspace; if (workspace === 'plugins' && w !== 'plugins') prevWorkspace.current = w; setWorkspaceState(w); }, [workspace]);
  const openPluginManager = useCallback(() => setWorkspace('plugins'), [setWorkspace]);
  const openPanel = useCallback((id: string) => setLayout((l) => ({ ...l, closed: l.closed.filter((x) => x !== id) })), [setLayout]);
  const closePanel = useCallback((id: string) => setLayout((l) => ({ ...l, closed: l.closed.includes(id) ? l.closed : [...l.closed, id] })), [setLayout]);
  const panelOpen = (id: string) => !layout.closed.includes(id);
  const detachPanel = useCallback((id: string) => setLayout((l) => ({ ...l, closed: l.closed.filter((x) => x !== id), floats: { ...l.floats, [id]: l.floats[id] || { x: 200 + (Object.keys(l.floats).length % 6) * 30, y: 160 + (Object.keys(l.floats).length % 5) * 26, w: 470, h: 360 } } })), [setLayout]);
  const dockPanel = useCallback((id: string) => setLayout((l) => { const f = { ...l.floats }; delete f[id]; return { ...l, floats: f }; }), [setLayout]);
  const toggleCollapse = useCallback((id: string) => setLayout((l) => ({ ...l, collapsed: { ...l.collapsed, [id]: !l.collapsed[id] } })), [setLayout]);
  const setFloat = useCallback((id: string, rect: { x: number; y: number; w: number; h: number }) => setLayout((l) => ({ ...l, floats: { ...l.floats, [id]: rect } })), [setLayout]);
  const setPanelHeight = useCallback((id: string, h: number) => setLayout((l) => ({ ...l, heights: { ...l.heights, [id]: h } })), [setLayout]);

  const [zoom, setZoomState] = useState(60); const [snapping, setSnapping] = useState(true);
  const [exportDraft, setExportDraft] = useState<Partial<ExportSettings> | null>(null);
  const goEncode = useCallback((draft?: Partial<ExportSettings> | null) => { setPlayingState(false); saveDraft(projectRef.current); if (draft && Object.keys(draft).length) setExportDraft(draft); setWorkspaceState('mediaencoder'); }, []);
  const [fullscreen, setFullscreen] = useState(false); useEffect(() => { const h = () => setFullscreen(Boolean(document.fullscreenElement)); document.addEventListener('fullscreenchange', h); return () => document.removeEventListener('fullscreenchange', h); }, []);
  const toggleFullscreen = useCallback(() => { if (document.fullscreenElement) { document.exitFullscreen?.().catch(() => {}); } else if (rootRef.current?.requestFullscreen) { rootRef.current.requestFullscreen().catch(() => toast.error('The browser refused fullscreen mode.')); } else { toast.info('Fullscreen is not available in this browser.'); } }, [toast]);
  const [gradeBypass, setGradeBypass] = useState(false);
  const [previewSource, setPreviewSource] = useState<VpContextValue['previewSource']>(null);

  // Draft autosave
  const [savedAt, setSavedAt] = useState<number>(0);
  useEffect(() => { const t = setTimeout(() => { saveDraft(project); setSavedAt(Date.now()); }, 450); return () => clearTimeout(t); }, [project]);
  // Menus, modals
  const [menu, setMenu] = useState<string | null>(null); const [modal, setModal] = useState<'none' | 'shortcuts' | 'open' | 'about'>('none');
  const [localList, setLocalList] = useState<{ localId: string; name: string; updatedAt: string }[]>([]); const [nameDraft, setNameDraft] = useState(project.name);
  useEffect(() => { setNameDraft(project.name); }, [project.localId]);
  const commitName = () => { const n = nameDraft.trim(); if (!n || n === project.name) { setNameDraft(project.name); return; } apply((p) => ({ ...p, name: n }), 'Rename project'); };

  const saveProject = useCallback(() => { const saved = saveLocalProject({ ...projectRef.current, name: projectRef.current.name }); setProjectBoth(saved); setSavedAt(Date.now()); toast.success(`Saved “${saved.name}” to local projects and browser draft.`); }, [toast]);
  const openLocal = () => { setLocalList(listLocalProjects()); setModal('open'); setMenu(null); };
  const doOpenLocal = (localId: string) => { const p = loadLocalProject(localId); if (!p) { toast.error('Could not load that local project.'); return; } replaceProject(p, `Open “${p.name}”`); setPlayhead(0); setSelectedIds([]); setModal('none'); toast.success(`Opened “${p.name}”.`); };
  const newProjectAction = () => { const p = newProject(`Untitled Sequence ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`); replaceProject(p, 'New project'); setPlayhead(0); setSelectedIds([]); setInPoint(null); setOutPoint(null); setPlayingState(false); setMenu(null); toast.success('New local project started. The previous project remains in local projects if you saved it.'); };
  const importMediaFiles = async (files: FileList | File[]) => { const arr = [...files]; if (!arr.length) return; let added = 0; for (const f of arr) { try { const res = await uploadAsset(f, { name: f.name, source: 'video-studio-pro', tags: ['video-studio-pro'] }); const ref = mediaFromAsset(res.asset); if (!ref) { toast.info(`${f.name}: uploaded to the Asset Library, but this asset type is not a video, audio, image or GIF.`); continue; } apply((p) => addMedia(p, ref), 'Import media'); added++; } catch (e: any) { toast.error(`${f.name}: ${e?.message || 'Import failed.'}`); } } await refreshLibrary(); await refreshPlugins(); if (added) toast.success(`Imported ${added} file${added === 1 ? '' : 's'} into the project panel and Asset Library.`); };
  const importProjectFile = async (file: File) => { try { const p = JSON.parse(await file.text()); if (!p || p.schema !== 'modus.videopro/1' || !Array.isArray(p.tracks) || !Array.isArray(p.clips)) throw new Error('This is not a MODUS Video Studio project JSON file.'); replaceProject(p, `Open “${p.name || file.name}”`); setPlayhead(0); setSelectedIds([]); toast.success(`Opened project file “${p.name || file.name}”.`); } catch (e: any) { toast.error(e?.message || 'Could not open the project file.'); } };

  // Editing actions
  const splitAtPlayhead = useCallback(() => { const t = playheadRef.current; apply((p) => { let n = p; const targets = p.clips.filter((c) => selectedIds.includes(c.id) && t > c.start + 0.03 && t < c.start + c.duration - 0.03); const list = targets.length ? targets : p.clips.filter((c) => { const tr = p.tracks.find((x) => x.id === c.trackId); return tr && !tr.locked && t > c.start + 0.03 && t < c.start + c.duration - 0.03; }); if (!list.length) { return p; } for (const c of list) { const r = splitClip(n, c.id, t); if (r.project) n = r.project; } return n; }, 'Split at playhead'); }, [apply, selectedIds]);
  const deleteSelected = useCallback((ripple = false) => { if (!selectedIds.length) return; apply((p) => deleteClips(p, selectedIds, ripple), ripple ? 'Ripple delete' : 'Delete clips'); setSelectedIds([]); }, [apply, selectedIds]);
  const addTitleAction = () => { const r = addTitleClip(projectRef.current, playheadRef.current); apply(() => r.project, 'Add title'); select(r.clip.id); toast.success('Title clip added at the playhead. Edit the text in Essential Graphics & Titles.'); };
  const addShapeAction = () => { const r = addShapeClip(projectRef.current, playheadRef.current); apply(() => r.project, 'Add shape'); select(r.clip.id); };
  const addMarkerAction = () => { const t = playheadRef.current; apply((p) => addMarker(p, t), 'Add marker'); toast.info(`Marker added at ${fmtTc(t, projectRef.current.fps)}.`); };
  const duplicateSelected = () => { const id = selectedIds[0]; if (!id) return; const r = duplicateClip(projectRef.current, id); if (r.error || !r.clip) { toast.info(r.error || 'Nothing to duplicate.'); return; } apply(() => r.project, 'Duplicate clip'); select(r.clip.id); };
  const speedSelected = (speed: number) => { if (!selectedIds.length) { toast.info('Select a clip first.'); return; } apply((p) => ({ ...p, clips: p.clips.map((c) => selectedIds.includes(c.id) ? { ...c, speed } : c) }), `Speed ${speed}×`); toast.info(`Speed set to ${speed}× for ${selectedIds.length} clip(s).`); };
  const reverseSelected = () => { if (!selectedIds.length) { toast.info('Select a clip first.'); return; } apply((p) => ({ ...p, clips: p.clips.map((c) => selectedIds.includes(c.id) ? { ...c, reversed: !c.reversed } : c) }), 'Toggle reverse'); };
  const resetGradeSelected = () => { if (!selectedIds.length) { toast.info('Select a clip first.'); return; } apply((p) => ({ ...p, clips: p.clips.map((c) => selectedIds.includes(c.id) ? { ...c, grade: emptyGrade() } : c) }), 'Reset grade'); toast.success('Color grade reset for the selected clip(s).'); };
  const nestSelected = () => { const r = createPrecomp(projectRef.current, selectedIds); if (r.error || !r.project) { toast.info(r.error || 'Select visual clips to nest.'); return; } apply(() => r.project, 'Create nested sequence'); };
  const setCanvas = (width: number, height: number) => apply((p) => ({ ...p, width, height }), 'Sequence size');
  const linkModus = (id: string) => { const mp = modusProjects.find((x) => x.id === id); apply((p) => ({ ...p, modusProjectId: id || null }), 'Link MODUS project'); if (mp) toast.success(`Linked to MODUS project “${mp.name}”. Exports can be saved with this project.`); };

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null; if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return;
      const mod = e.ctrlKey || e.metaKey; const k = e.key.toLowerCase();
      if (k === 'escape') { setMenu(null); if (modal !== 'none') setModal('none'); else if (previewSource) setPreviewSource(null); return; }
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && k === 'y') { e.preventDefault(); redo(); return; }
      if (mod && k === 's') { e.preventDefault(); saveProject(); return; }
      if (mod && k === 'o') { e.preventDefault(); openLocal(); return; }
      if (mod && k === 'd') { e.preventDefault(); duplicateSelected(); return; }
      if (mod && k === 'g') { e.preventDefault(); if (e.shiftKey) { if (selectedIds.length) apply((p) => ungroupClips(p, selectedIds), 'Ungroup clips'); } else if (selectedIds.length > 1) apply((p) => groupClips(p, selectedIds), 'Group clips'); return; }
      if (mod && k === 'e') { e.preventDefault(); goEncode(); return; }
      if (mod) return;
      if (e.code === 'Space') { e.preventDefault(); if (projectRef.current.clips.length) togglePlay(); else toast.info('Add a clip to the timeline first.'); return; }
      if (k === 's') { e.preventDefault(); if (selectedIds.length) splitAtPlayhead(); return; }
      if (k === 'delete' || k === 'backspace') { if (selectedIds.length) { e.preventDefault(); deleteSelected(e.shiftKey); } return; }
      if (k === 'm') { e.preventDefault(); addMarkerAction(); return; }
      if (k === 'i') { setInPoint(playheadRef.current); toast.info(`In point set at ${fmtTc(playheadRef.current, projectRef.current.fps)}.`); return; }
      if (k === 'o') { const o = playheadRef.current; setOutPoint(o); setInPoint((cur) => cur !== null && cur > o ? o : cur); toast.info(`Out point set at ${fmtTc(o, projectRef.current.fps)}. Playback stops at the out point.`); return; }
      if (k === 'arrowleft') { e.preventDefault(); setPlayhead(Math.max(0, Math.round((playheadRef.current - 1 / Math.max(1, projectRef.current.fps)) * 1000) / 1000)); return; }
      if (k === 'arrowright') { e.preventDefault(); setPlayhead(Math.min(projectDuration(projectRef.current), playheadRef.current + 1 / Math.max(1, projectRef.current.fps))); return; }
      if (k === 'home') { e.preventDefault(); setPlayhead(inPoint !== null ? inPoint : 0); return; }
      if (k === 'end') { e.preventDefault(); setPlayhead(outPoint !== null ? outPoint : projectDuration(projectRef.current)); return; }
      if (k === '+' || k === '=') { e.preventDefault(); setZoomState((z) => Math.min(360, Math.round(z * 1.25))); return; }
      if (k === '-' || k === '_') { e.preventDefault(); setZoomState((z) => Math.max(10, Math.round(z / 1.25))); return; }
      if (k === 'f') { e.preventDefault(); toggleFullscreen(); return; }
      if (k === 'n') { setSnapping((v) => !v); return; }
      if (k === 't') { e.preventDefault(); addTitleAction(); return; }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [apply, deleteSelected, duplicateSelected, goEncode, modal, previewSource, redo, saveProject, selectedIds, setPlayhead, splitAtPlayhead, toggleFullscreen, togglePlay, undo, inPoint, outPoint, addMarkerAction, addTitleAction]);
  const inAppWindow = typeof window !== 'undefined' && isPopoutWindow(window.location.search, window.name);
  const wsList = WORKSPACE_PANELS[workspace] || [];
  const menus: MenuGroup[] = [
    { id: 'file', label: 'File', items: [
      { label: 'New project', run: newProjectAction }, { label: 'Open local project…', hint: 'Ctrl+O', run: openLocal }, { label: 'Open project JSON…', run: () => { setMenu(null); jsonRef.current?.click(); } },
      { sep: true },
      { label: 'Save project', hint: 'Ctrl+S', run: () => { setMenu(null); saveProject(); } }, { label: 'Export project JSON', run: () => { downloadText(`${project.name.replace(/[^\w-]+/g, '_')}.videopro.json`, exportProjectJson(projectRef.current), 'application/json'); setMenu(null); toast.success('Project JSON downloaded.'); } },
      { sep: true },
      { label: 'Import media…', run: () => { setMenu(null); importRef.current?.click(); } },
      { label: 'Export in Media Encoder…', hint: 'Ctrl+E', run: () => { setMenu(null); goEncode(); } },
      { sep: true },
      { label: 'MODUS Asset Library', href: '/assets' }, { label: 'MODUS Publishing Center', href: '/social' }, { label: 'MODUS Render Center', href: '/renders' }, { label: 'Open MODUS main hub', href: '/' },
    ] },
    { id: 'edit', label: 'Edit', items: [
      { label: 'Undo', hint: 'Ctrl+Z', disabled: !past.length, run: () => { setMenu(null); undo(); } }, { label: 'Redo', hint: 'Ctrl+Shift+Z', disabled: !future.length, run: () => { setMenu(null); redo(); } },
      { sep: true },
      { label: 'Duplicate clip', hint: 'Ctrl+D', disabled: !selectedId, run: () => { setMenu(null); duplicateSelected(); } }, { label: 'Delete clips', hint: 'Delete', disabled: !selectedIds.length, run: () => { setMenu(null); deleteSelected(false); } }, { label: 'Ripple delete clips', hint: 'Shift+Delete', disabled: !selectedIds.length, run: () => { setMenu(null); deleteSelected(true); } },
      { label: 'Split at playhead', hint: 'S', run: () => { setMenu(null); splitAtPlayhead(); } },
      { sep: true },
      { label: 'Group clips', hint: 'Ctrl+G', disabled: selectedIds.length < 2, run: () => { setMenu(null); apply((p) => groupClips(p, selectedIds), 'Group clips'); } }, { label: 'Ungroup clips', hint: 'Ctrl+Shift+G', disabled: !selectedIds.length, run: () => { setMenu(null); apply((p) => ungroupClips(p, selectedIds), 'Ungroup clips'); } }, { label: 'Link clips', disabled: selectedIds.length < 2, run: () => { setMenu(null); apply((p) => linkClips(p, selectedIds), 'Link clips'); } },
      { label: 'Select all clips', run: () => { setMenu(null); setSelectedIds(projectRef.current.clips.map((c) => c.id)); } },
    ] },
    { id: 'clip', label: 'Clip', items: [
      { label: 'Add title at playhead', hint: 'T', run: () => { setMenu(null); addTitleAction(); } }, { label: 'Add shape at playhead', run: () => { setMenu(null); addShapeAction(); } },
      { label: 'Create nested sequence', disabled: !selectedIds.length, run: () => { setMenu(null); nestSelected(); } },
      { sep: true },
      { label: 'Speed 0.5×', run: () => { setMenu(null); speedSelected(0.5); } }, { label: 'Speed 1×', run: () => { setMenu(null); speedSelected(1); } }, { label: 'Speed 1.5×', run: () => { setMenu(null); speedSelected(1.5); } }, { label: 'Speed 2×', run: () => { setMenu(null); speedSelected(2); } },
      { label: 'Reverse clips', run: () => { setMenu(null); reverseSelected(); } },
      { sep: true },
      { label: 'Clear transform keyframes on selected', disabled: !selectedIds.length, run: () => { setMenu(null); let count = 0; apply((p) => { let n = p; for (const id of selectedIds) { const c = n.clips.find((x) => x.id === id); if (!c) continue; for (const key of Object.keys(c.keyframes || {})) if (['x', 'y', 'scale', 'rotation', 'opacity', 'volume'].includes(key)) { for (const k of [...(n.clips.find((x) => x.id === id)?.keyframes?.[key] || [])]) { n = removeKeyframe(n, id, key, k.t); count++; } } } return n; }, 'Clear keyframes'); toast.info(`Removed ${count} transform keyframe(s).`); } },
    ] },
    { id: 'sequence', label: 'Sequence', items: [
      { label: 'Add video track', run: () => { setMenu(null); apply((p) => addTrack(p, 'video').project, 'Add video track'); } }, { label: 'Add audio track', run: () => { setMenu(null); apply((p) => addTrack(p, 'audio').project, 'Add audio track'); } },
      { label: 'Add marker', hint: 'M', run: () => { setMenu(null); addMarkerAction(); } },
      { sep: true },
      { label: 'Canvas 16:9 — 1920×1080', checked: project.width === 1920 && project.height === 1080, run: () => { setMenu(null); setCanvas(1920, 1080); } }, { label: 'Canvas 9:16 — 1080×1920', checked: project.width === 1080 && project.height === 1920, run: () => { setMenu(null); setCanvas(1080, 1920); } }, { label: 'Canvas 1:1 — 1080×1080', checked: project.width === 1080 && project.height === 1080, run: () => { setMenu(null); setCanvas(1080, 1080); } },
      { sep: true },
      { label: 'Frame rate 24 fps', checked: project.fps === 24, run: () => { setMenu(null); apply((p) => ({ ...p, fps: 24 }), 'Sequence frame rate'); } }, { label: 'Frame rate 30 fps', checked: project.fps === 30, run: () => { setMenu(null); apply((p) => ({ ...p, fps: 30 }), 'Sequence frame rate'); } }, { label: 'Frame rate 60 fps', checked: project.fps === 60, run: () => { setMenu(null); apply((p) => ({ ...p, fps: 60 }), 'Sequence frame rate'); } },
      { sep: true },
      { label: 'Clear in / out points', disabled: inPoint === null && outPoint === null, run: () => { setMenu(null); setInPoint(null); setOutPoint(null); } },
    ] },
    { id: 'effects', label: 'Effects', items: [
      { label: 'Show Effects & Transitions panel', run: () => { setMenu(null); openPanel('effects'); if (workspace !== 'premiere') setWorkspace('premiere'); } }, { label: 'Show Effect Controls panel', run: () => { setMenu(null); openPanel('effectControls'); if (workspace !== 'premiere' && workspace !== 'aftereffects') setWorkspace('premiere'); } },
      { sep: true }, { label: 'Plugin Manager', run: () => { setMenu(null); openPluginManager(); } }, { label: 'Refresh plugin catalog', run: async () => { setMenu(null); await refreshPlugins(true); toast.success('Plugin catalog refreshed.'); } },
    ] },
    { id: 'color', label: 'Color', items: [
      { label: 'Show Color Grading panel', run: () => { setMenu(null); openPanel('color'); if (workspace !== 'premiere') setWorkspace('premiere'); } }, { label: 'Show Scopes panel', run: () => { setMenu(null); openPanel('scopes'); if (workspace !== 'premiere') setWorkspace('premiere'); } },
      { label: 'Toggle before / after (bypass grade)', checked: gradeBypass, run: () => { setMenu(null); setGradeBypass((v) => !v); toast.info(gradeBypass ? 'Color grade is active again.' : 'Before/After is on: the Program Monitor shows the ungraded image.'); } },
      { label: 'Reset grade on selected clips', disabled: !selectedIds.length, run: () => { setMenu(null); resetGradeSelected(); } },
    ] },
    { id: 'view', label: 'View', items: [
      ...WORKSPACES.map((w) => ({ label: `Workspace: ${w.label}`, checked: workspace === w.id, run: () => { setMenu(null); setWorkspace(w.id); } })),
      { sep: true }, { label: 'Reset workspace layout', run: () => { setMenu(null); resetLayout(); toast.info('Workspace panels restored to the default layout.'); } },
      { label: 'Toggle fullscreen', hint: 'F', run: () => { setMenu(null); toggleFullscreen(); } },
      { label: 'Snapping', hint: 'N', checked: snapping, run: () => { setMenu(null); setSnapping((v) => !v); } },
    ] },
    { id: 'window', label: 'Window', items: [ ...wsList.map((pn) => ({ label: pn.title, checked: !layout.closed.includes(pn.id), run: () => { setMenu(null); if (layout.closed.includes(pn.id)) openPanel(pn.id); else closePanel(pn.id); } })), { sep: true }, { label: 'Reset workspace layout', run: () => { setMenu(null); resetLayout(); } } ] },
    { id: 'help', label: 'Help', items: [
      { label: 'Keyboard shortcuts', run: () => { setMenu(null); setModal('shortcuts'); } }, { label: 'Plugin Manager & SDK', run: () => { setMenu(null); openPluginManager(); } },
      { sep: true }, { label: 'About MODUS Video Studio Pro', run: () => { setMenu(null); setModal('about'); } },
    ] },
  ];

  const ctxValue: VpContextValue = {
    project, apply, replaceProject, undo, redo, canUndo: past.length > 0, canRedo: future.length > 0, history,
    playhead, setPlayhead, playing, setPlaying, togglePlay, duration, fps,
    selectedId, selectedIds, select, selectMany,
    workspace, setWorkspace, defs, defsMap, catalog, refreshPlugins, libraryAssets, refreshLibrary,
    layout, setLayout, resetLayout, panelOpen, openPanel, closePanel, detachPanel, dockPanel, toggleCollapse, setFloat, setPanelHeight,
    zoom, setZoom: setZoomState, snapping, setSnapping,
    exportDraft, setExportDraft, goEncode, toast, fullscreen, setFullscreen, gradeBypass, setGradeBypass, openPluginManager, previewSource, setPreviewSource, bakedDefsFor,
  };

  const wsIcon = (id: WorkspaceId, size = 13) => id === 'premiere' ? <Clapperboard size={size} /> : id === 'aftereffects' ? <Sparkles size={size} /> : id === 'mediaencoder' ? <Film size={size} /> : id === 'audition' ? <Mic2 size={size} /> : id === 'character' ? <Layers size={size} /> : id === 'animate' ? <Sliders size={size} /> : <Package size={size} />;
  const renderWorkspace = () => {
    if (workspace === 'premiere') return <PremiereWorkspace />;
    if (workspace === 'aftereffects') return <AeWorkspace />;
    if (workspace === 'mediaencoder') return <EncodeWorkspace />;
    if (workspace === 'audition') return <AudioWorkspace />;
    if (workspace === 'character') return <CharacterWorkspace />;
    if (workspace === 'animate') return <AnimateWorkspace />;
    return <div className="vp-ws vp-ws-plugins"><PanelFrame id="pluginManager" title="MODUS Plugin Manager" pad={false} bodyClass="vpd-fill"><PluginManagerPanel /></PanelFrame></div>;
  };

  return (
    <VpContext.Provider value={ctxValue}>
      <div className={`vp-root ${fullscreen ? 'is-fullscreen' : ''}`} ref={rootRef} tabIndex={-1}>
        <header className="vp-chrome">
          <div className="vp-menubar">
            <a className="vp-brand" href="/" title="Back to MODUS main hub" aria-label="Back to MODUS main hub"><span className="vp-brand-mark">M</span><div><strong>MODUS</strong><span>VIDEO STUDIO PRO</span></div></a>
            <nav className="vp-menus" aria-label="Application menus">
              {menus.map((m) => (
                <div key={m.id} className="vp-menu-wrap" onMouseEnter={() => { if (menu && menu !== m.id) setMenu(m.id); }}>
                  <button type="button" className={`vp-menu-btn ${menu === m.id ? 'on' : ''}`} onClick={() => setMenu(menu === m.id ? null : m.id)}>{m.label}</button>
                  {menu === m.id && <div className="vp-menu-pop" role="menu">{m.items.map((it, i) => it.sep ? <div key={i} className="vp-menu-sep" /> : it.href ? <a key={i} className="vp-menu-item" href={it.href}>{it.label}</a> : <button key={i} type="button" role="menuitem" className="vp-menu-item" disabled={it.disabled} onClick={() => { it.run?.(); }}><span>{it.label}</span>{it.hint && <kbd>{it.hint}</kbd>}{it.checked && <em>✓</em>}</button>)}</div>}
                </div>
              ))}
            </nav>
            <div className="vp-chrome-right">
              <span className="vp-saved">{savedAt ? `Draft saved ${new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : 'Draft autosaves'}</span>
              <a className="vp-link" href="/social" title="Open MODUS Publishing Center">Publish</a>
            </div>
          </div>
          <div className="vp-tabsbar">
            <div className="vp-wstabs" role="tablist" aria-label="Workspaces">
              {WORKSPACES.map((w) => <button key={w.id} type="button" role="tab" aria-selected={workspace === w.id} className={`vp-wstab ${workspace === w.id ? 'on' : ''}`} title={`${w.label} — ${w.hint}`} style={{ ['--ws-accent' as any]: w.accent }} onClick={() => setWorkspace(w.id)}>{wsIcon(w.id)}<span>{w.label}</span></button>)}
            </div>
            <div className="vp-quickbar">
              <input className="vp-proj-name" value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} onBlur={commitName} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} aria-label="Project name" title="Project name" />
              <select className="vp-modus-link" value={project.modusProjectId || ''} onChange={(e) => linkModus(e.target.value)} aria-label="Link MODUS project" title="Link to a MODUS Project Manager project"><option value="">MODUS project: not linked</option>{modusProjects.map((p) => <option key={p.id} value={p.id}>Link: {p.name}</option>)}</select>
              <button type="button" className="vp-icon-btn" title="Save project (Ctrl+S)" aria-label="Save project" onClick={saveProject}><Save size={14} /></button>
              <button type="button" className="vp-icon-btn" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!past.length} onClick={undo}><Undo2 size={14} /></button>
              <button type="button" className="vp-icon-btn" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!future.length} onClick={redo}><Redo2 size={14} /></button>
              <button type="button" className="vp-btn-accent" onClick={() => goEncode()} title="Open the Media Encoder workspace (Ctrl+E)"><Film size={13} /> Export</button>
              <button type="button" className="vp-icon-btn" title="Plugin Manager" aria-label="Plugin Manager" onClick={openPluginManager}><Package size={14} /></button>
              <button type="button" className="vp-icon-btn" title="Keyboard shortcuts" aria-label="Keyboard shortcuts" onClick={() => setModal('shortcuts')}><Keyboard size={14} /></button>
              {!inAppWindow && (
                <button type="button" className="vp-icon-btn" title="Open Video Studio Pro in its own independent window" aria-label="Pop out Video Studio Pro in a new window" onClick={() => openToolWindow('/video-pro')}><ExternalLink size={14} /></button>
              )}
              <button type="button" className="vp-icon-btn" title="Fullscreen (F)" aria-label="Toggle fullscreen" onClick={toggleFullscreen}>{fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</button>
              <a className="vp-hub-btn" title="Back to MODUS main hub" aria-label="Back to MODUS main hub" href="/"><ArrowLeft size={13} /><span>MODUS Hub</span></a>
            </div>
          </div>
        </header>
        {menu && <div className="vp-menu-backdrop" onClick={() => setMenu(null)} />}
        <main className="vp-stage">{renderWorkspace()}</main>
        <footer className="vp-status">
          <span className="vp-status-ws">{WORKSPACES.find((w) => w.id === workspace)?.label}</span>
          <span>{project.width}×{project.height} · {project.fps} fps</span>
          <span>TC <b>{fmtTc(playhead, project.fps)}</b> / {fmtTc(duration, project.fps)}</span>
          {(inPoint !== null || outPoint !== null) && <span className="vp-range">In {inPoint !== null ? fmtTc(inPoint, project.fps) : '—'} · Out {outPoint !== null ? fmtTc(outPoint, project.fps) : '—'}</span>}
          <span>{project.clips.length} clips · {project.tracks.length} tracks</span>
          {selectedId && <span className="vp-sel">{selectedIds.length > 1 ? `${selectedIds.length} clips selected` : `Selected: ${project.clips.find((c) => c.id === selectedId)?.name || '—'}`}</span>}
          <span className="vp-status-grow" />
          <span>Snap {snapping ? 'on' : 'off'} · {Math.round(zoom)} px/s</span>
          <span>Plugins {catalog ? `${catalog.installed.filter((x: any) => x.enabled).length}/${catalog.installed.length} active` : 'loading…'}</span>
          <span>{catalog?.engine ? `FFmpeg ${catalog.engine.filterCount} filters · ${catalog.engine.binaryHosting ? 'binary hosting on' : 'native manifest plugins only'}` : 'Renderer ready'}</span>
        </footer>

        <input ref={importRef} type="file" multiple accept="video/*,audio/*,image/*,.gif,.svg" hidden onChange={(e) => { if (e.target.files?.length) importMediaFiles(e.target.files); e.target.value = ''; }} />
        <input ref={jsonRef} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importProjectFile(f); }} />

        {modal === 'shortcuts' && (
          <div className="vp-modal-back" onClick={() => setModal('none')}><div className="vp-modal" onClick={(e) => e.stopPropagation()}><header><h3><Keyboard size={15} /> Keyboard shortcuts</h3><button type="button" className="vpd-btn" onClick={() => setModal('none')} aria-label="Close"><X size={14} /></button></header>
            <div className="vp-modal-body"><p className="vpf-note">Shortcuts apply when the pointer focus is not in a text field. On macOS use Cmd in place of Ctrl. Character Lab uses keys 1–9 for expression triggers.</p><div className="vp-shortcuts">{SHORTCUTS.map((s) => <div key={s.keys}><kbd>{s.keys}</kbd><span>{s.label}</span></div>)}<div><kbd>Shift + Delete</kbd><span>Ripple delete selected clips</span></div><div><kbd>T</kbd><span>Add title at playhead</span></div><div><kbd>N</kbd><span>Toggle timeline snapping</span></div><div><kbd>F</kbd><span>Toggle fullscreen</span></div><div><kbd>Ctrl + E</kbd><span>Open Media Encoder workspace</span></div><div><kbd>Ctrl + O</kbd><span>Open local project</span></div></div></div></div>
          </div>
        )}
        {modal === 'open' && (
          <div className="vp-modal-back" onClick={() => setModal('none')}><div className="vp-modal" onClick={(e) => e.stopPropagation()}><header><h3><FolderOpen size={15} /> Open local project</h3><button type="button" className="vpd-btn" onClick={() => setModal('none')} aria-label="Close"><X size={14} /></button></header>
            <div className="vp-modal-body">{localList.length === 0 ? <p className="vpe-empty">No saved local projects yet. Use Save project (Ctrl+S) to keep the current project in this browser.</p> : <div className="vp-open-list">{localList.map((p) => <button key={p.localId} type="button" className="vp-open-item" onClick={() => doOpenLocal(p.localId)}><strong>{p.name}</strong><span>{new Date(p.updatedAt).toLocaleString()}</span></button>)}</div>}<p className="vpf-note">Local projects live in this browser profile. Use Export project JSON in the File menu to move a project to another computer or the MODUS Asset Library.</p></div></div>
          </div>
        )}
        {modal === 'about' && (
          <div className="vp-modal-back" onClick={() => setModal('none')}><div className="vp-modal" onClick={(e) => e.stopPropagation()}><header><h3><Clapperboard size={15} /> MODUS Video Studio Pro</h3><button type="button" className="vpd-btn" onClick={() => setModal('none')} aria-label="Close"><X size={14} /></button></header>
            <div className="vp-modal-body"><p>One production suite with seven workspaces: Edit Studio, Motion &amp; VFX, Media Encoder, Audio Suite, Character Lab, Vector Animate and the Plugin Manager. All workspaces share one timeline project model by MODUS Studio.</p><p className="vpf-note">Rendering uses the FFmpeg engine on the MODUS server. Native MODUS plugins are declarative manifests with allowlisted filters; third-party binary hosts (OFX, VST3, VST2, LV2, CLAP, LADSPA) are detected and reported, not loaded. Keyframes animate the live preview; FFmpeg export flattens animated properties to the clip midpoint. No Adobe code or branding is used.</p><div className="vp-eco-links"><a className="vpm-btn" href="/image-pro">Image Studio Pro</a><a className="vpm-btn" href="/audio">Audio Studio</a><a className="vpm-btn" href="/assets">Asset Library</a><a className="vpm-btn" href="/projects">Project Manager</a><a className="vpm-btn" href="/social">Publishing Center</a><a className="vpm-btn" href="/renders">Render Center</a></div></div></div>
          </div>
        )}
      </div>
    </VpContext.Provider>
  );
}
