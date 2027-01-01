import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  SlidersHorizontal, ImagePlus, Images, History, CheckCircle2, CloudOff, Loader2, Sparkles, Info, Eraser, Layers, Crop, RefreshCw, Puzzle,
} from 'lucide-react';
import { PageHeader, AssetPicker, Badge, InfoNote, Spinner, cx } from '../components/ui';
import LayerEditor, { makeBlankDoc, type EditorDoc, type LayerEditorHandle } from '../components/LayerEditor';
import { api } from '../lib/api';
import { useToast, useWorkspace } from '../lib/store';
import type { Asset } from '../lib/types';
import '../styles/visual.css';

const PHOTO_CANVASES = [
  { label: '1920 × 1080', width: 1920, height: 1080, hint: 'Full HD landscape' },
  { label: '1080 × 1080', width: 1080, height: 1080, hint: 'Square social' },
  { label: '1080 × 1350', width: 1080, height: 1350, hint: 'Portrait 4:5' },
  { label: '1024 × 1024', width: 1024, height: 1024, hint: 'Compact square' },
];

export default function PhotoStudio() {
  const [params] = useSearchParams();
  const toast = useToast();
  const { activeProjectId, refreshProjects } = useWorkspace();
  const projectParam = params.get('project') || '';
  const assetParam = params.get('asset') || '';
  const effectiveProjectId = projectParam || activeProjectId || '';
  const editorRef = useRef<LayerEditorHandle>(null);
  const readyRef = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const studioMetaRef = useRef<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [picker, setPicker] = useState<'photo' | 'background' | null>(null);
  const [projectName, setProjectName] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'local' | 'error'>('idle');
  const [savedAt, setSavedAt] = useState('');
  const [versionBusy, setVersionBusy] = useState(false);
  const [ai, setAi] = useState<any>(null);

  useEffect(() => {
    api('/api/ai/status').then(setAi).catch(() => {});
  }, []);

  const saveNow = useCallback(async (doc: EditorDoc) => {
    const pid = effectiveProjectId;
    try { localStorage.setItem(`modus.photo.${pid || 'draft'}`, JSON.stringify(doc)); } catch {}
    if (!pid) { setSaveState('local'); setSavedAt(new Date().toLocaleTimeString()); return; }
    setSaveState('saving');
    try {
      const studioState = { ...studioMetaRef.current, photoDoc: doc, savedAt: new Date().toISOString() };
      studioMetaRef.current = studioState;
      await api(`/api/projects/${pid}`, { method: 'PATCH', body: { meta: { studioState } } });
      setSaveState('saved');
      setSavedAt(new Date().toLocaleTimeString());
    } catch {
      setSaveState('error');
    }
  }, [effectiveProjectId]);

  const onChange = useCallback((doc: EditorDoc) => {
    if (!readyRef.current) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSaveState('saving');
    saveTimer.current = setTimeout(() => { saveNow(doc); }, 1000);
  }, [saveNow]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      let loaded = false;
      let pending: { asset: Asset; opts?: { behind?: boolean; fitToCanvas?: boolean } }[] = [];
      try {
        if (effectiveProjectId) {
          try {
            const { project } = await api(`/api/projects/${effectiveProjectId}`);
            if (cancelled) return;
            setProjectName(project.name);
            const sd = project.meta?.studioState || {};
            studioMetaRef.current = { ...sd };
            if (sd.photoDoc && Array.isArray(sd.photoDoc.layers)) {
              editorRef.current?.loadDocument(sd.photoDoc);
              loaded = true;
            }
          } catch (e: any) {
            if (!cancelled) toast.error(e.message || 'Could not load the project.');
          }
        }
        if (!loaded) {
          let draft: EditorDoc | null = null;
          try {
            const raw = localStorage.getItem(`modus.photo.${effectiveProjectId || 'draft'}`);
            if (raw) draft = JSON.parse(raw);
          } catch {}
          if (draft && Array.isArray(draft.layers) && draft.layers.length && !assetParam) {
            editorRef.current?.loadDocument(draft);
          } else {
            editorRef.current?.loadDocument(makeBlankDoc(1600, 1000, 'Photo edit'));
          }
        }
        if (assetParam) {
          try {
            const { asset } = await api(`/api/assets/${assetParam}`);
            pending.push({ asset });
          } catch (e: any) {
            if (!cancelled) toast.error(e.message || 'The requested photo could not be loaded.');
          }
        }
        for (const item of pending) {
          if (cancelled) return;
          await editorRef.current?.addAssetLayer(item.asset, item.opts || {});
        }
      } finally {
        if (!cancelled) {
          readyRef.current = true;
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePicked = async (assets: Asset[]) => {
    const asset = assets[0];
    if (!asset) return;
    const mode = picker;
    setPicker(null);
    if (mode === 'background') {
      await editorRef.current?.addAssetLayer(asset, { behind: true });
      toast.success(`Added "${asset.name}" as a background layer. It sits above the solid background and behind your other layers.`);
    } else if (mode === 'photo') {
      await editorRef.current?.addAssetLayer(asset);
      toast.success(`Opened "${asset.name}" as a new layer.`);
    }
  };

  const newCanvas = (width: number, height: number, label: string) => {
    const doc = editorRef.current?.getDocument();
    if (doc && doc.layers.length > 1 && !window.confirm(`Start a new ${label} canvas? The current layers will be replaced. Download or save a version first if you need them.`)) return;
    editorRef.current?.loadDocument(makeBlankDoc(width, height, `Photo edit ${label}`));
    toast.success(`New ${label} canvas ready. Add a photo from the library to start.`);
  };

  const saveVersion = async () => {
    if (!effectiveProjectId) { toast.error('Select or create a project in the top bar before saving versions.'); return; }
    setVersionBusy(true);
    try {
      const doc = editorRef.current?.getDocument();
      if (doc) await saveNow(doc);
      await api(`/api/projects/${effectiveProjectId}/versions`, { body: { note: `Photo edit snapshot (${doc?.width || '?'}×${doc?.height || '?'})` } });
      toast.success('Version saved to the project history.');
      refreshProjects();
    } catch (e: any) {
      toast.error(e.message || 'Could not save a version.');
    } finally {
      setVersionBusy(false);
    }
  };

  const comfyReady = Boolean(ai?.comfyui?.reachable);
  const saveLabel = saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? `Saved ${savedAt}` : saveState === 'local' ? `Local draft ${savedAt}` : saveState === 'error' ? 'Autosave failed' : 'Autosave ready';

  return (
    <div className="page visual-page">
      <PageHeader
        eyebrow="CREATE / PHOTO EDITING STUDIO"
        icon={<SlidersHorizontal size={20} />}
        title="Photo Studio"
        subtitle="A Photoshop-style layered photo editor: stack photos, paint layers, text and shapes, paint with the Brush, pick colors with the Eyedropper, crop the canvas, grade with Levels, color controls and tone curves, load .cube LUTs and plugin preset packs, add layer styles, then export PNG, JPEG or WebP — all processed on this computer."
        actions={
          <>
            <Badge tone="green">LAYERS · PHOTOSHOP-STYLE</Badge>
            {projectName && <Badge tone="neutral">{projectName}</Badge>}
            <div className={cx('autosave-pill', `autosave-${saveState}`)} title="Photo edits autosave with a one-second debounce to the project and localStorage.">
              {saveState === 'saving' ? <Loader2 size={13} className="spin" /> : saveState === 'error' ? <CloudOff size={13} /> : <CheckCircle2 size={13} />}
              <span>{saveLabel}</span>
            </div>
            <button className="btn btn-sm" onClick={saveVersion} disabled={versionBusy}>{versionBusy ? <Spinner size={13} /> : <History size={14} />}Save version</button>
          </>
        }
      />

      <div className="visual-toolbar card card-tight">
        <div className="visual-toolbar-label"><ImagePlus size={14} /><span>PHOTO</span></div>
        <div className="row gap-8 wrap grow">
          <button className="btn btn-sm btn-soft" onClick={() => setPicker('photo')}><ImagePlus size={14} />Open photo from library</button>
          <button className="btn btn-sm" onClick={() => setPicker('background')}><Layers size={14} />Add background image</button>
        </div>
        <div className="visual-toolbar-divider" />
        <div className="visual-toolbar-label"><Crop size={14} /><span>NEW CANVAS</span></div>
        <div className="row gap-6 wrap">
          {PHOTO_CANVASES.map((c) => (
            <button key={c.label} className="chip" onClick={() => newCanvas(c.width, c.height, c.label)} title={c.hint}>{c.label}</button>
          ))}
        </div>
      </div>

      {loading && <div className="visual-loading"><Spinner size={18} /><span>Preparing your photo workspace…</span></div>}

      <div className={cx('visual-editor-wrap', loading && 'is-loading')}>
        <LayerEditor
          ref={editorRef}
          mode="photo"
          projectId={effectiveProjectId || null}
          onChange={onChange}
          onSavedAsset={(asset) => {
            refreshProjects();
            toast.info(`"${asset.name}" is now available in the Asset Library.`);
          }}
        />
      </div>

      <div className="visual-footer-notes">
        {comfyReady ? (
          <InfoNote tone="green" icon={<Sparkles size={15} />}>
            <strong>ComfyUI is connected{ai?.comfyui?.url ? ` at ${ai.comfyui.url}` : ''}.</strong> Image Studio can run diffusion txt2img and img2img through it. Photo Studio uses local layer, Brush, Eyedropper, Crop, mask, LUT, plugin preset and adjustment tools; generative-fill nodes are not wired into this editor yet.
          </InfoNote>
        ) : (
          <InfoNote tone="amber" icon={<Info size={15} />}>
            <strong>Generative fill, AI inpainting and AI object removal require ComfyUI, which is not connected.</strong> Everything in this editor works locally right now: layers and transparent Paint layers, Brush and Eyedropper, Mask brush, Color Lookup (.cube LUT), plugin preset packs, Crop tool, color-key background removal, background replacement, Levels, pro light and color adjustments, tone curves, layer styles (stroke, drop shadow, outer glow, gradient overlay), flip and rotate transforms, text overlays, blending and transparent exports. Add a ComfyUI URL in Settings to unlock diffusion features in Image Studio.
          </InfoNote>
        )}
        <InfoNote tone="neutral" icon={<Puzzle size={15} />}>
          <strong>Plugins and LUTs:</strong> import Photoshop-format 3D <em>.cube</em> color lookup tables on image layers and install MODUS plugin packs (<em>.json</em> adjustment presets) in the Plugins section. Native Adobe Photoshop plug-ins (.8bf, .8bi) and UXP extensions are built for Photoshop and cannot load in a browser or in MODUS; use a .cube LUT or a plugin preset pack instead.
        </InfoNote>
        <InfoNote tone="neutral" icon={<Eraser size={15} />}>
          <strong>Background replacement:</strong> choose <em>Add background image</em> to place a new backdrop behind your layers. Select your subject layer and enable <em>Remove background (color key)</em> in the inspector — set the sample corner and tolerance to cut a flat backdrop cleanly. Use the Mask brush for manual erasing, the Brush to paint and the Eyedropper to sample colors, and <em>Blend mode</em> for compositing.
        </InfoNote>
        <InfoNote tone="neutral" icon={<RefreshCw size={15} />}>
          <strong>Non-destructive workflow:</strong> adjustments, presets, Levels, tone curves, .cube LUTs, plugin preset results, layer styles, transforms, text, shape, Brush strokes and mask edits stay editable and autosave with the project. Canvas preview and every export use the same pixel pipeline, so what you see is what saves. Use the export format selector for PNG with transparency, JPEG for sharing or WebP for the web. Save to library writes a full-resolution copy to your assets.
        </InfoNote>
      </div>

      <AssetPicker
        open={picker !== null}
        onClose={() => setPicker(null)}
        onPick={handlePicked}
        kinds={['image']}
        title={picker === 'background' ? 'Choose a background image' : 'Open a photo'}
        projectId={null}
      />
    </div>
  );
}
