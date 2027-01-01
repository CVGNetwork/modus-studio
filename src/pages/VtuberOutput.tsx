// Standalone output window for MODUS VTuber Studio (/vtuber-output).
// Receives the live avatar state from the studio through BroadcastChannel (localStorage as fallback)
// and renders a clean avatar view with scene, green screen or transparent background for capture.
import { useCallback, useEffect, useRef, useState } from 'react';
import { VtuberStage, type LipSyncValues, type VtuberStageHandle } from '../components/vtuber/VtuberStage';
import { DEFAULT_MOTION, OUTPUT_CHANNEL, OUTPUT_STATE_KEY, type TrackingFrame } from '../lib/vtuber/types';
import { emptyDesktopActivity, type DesktopActivity } from '../lib/vtuber/motion';
import type { OutputMessage, VtuberOutputState } from '../lib/vtuber/output';
import '../styles/vtuber.css';

const EMPTY_FRAME: TrackingFrame = { face: null, hands: { left: null, right: null }, body: null, ts: 0 };

function readStoredState(): VtuberOutputState | null {
  try {
    const raw = localStorage.getItem(OUTPUT_STATE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as VtuberOutputState;
  } catch { return null; }
}

export default function VtuberOutput() {
  const [state, setState] = useState<VtuberOutputState | null>(() => readStoredState());
  const [connected, setConnected] = useState(false);
  const [lastAt, setLastAt] = useState(0);
  const [imageEl, setImageEl] = useState<HTMLImageElement | null>(null);
  const [stageModelKey, setStageModelKey] = useState(0);
  const [vrmaError, setVrmaError] = useState('');
  const stageRef = useRef<VtuberStageHandle | null>(null);
  const liveFrameRef = useRef<TrackingFrame>(EMPTY_FRAME);
  const overrideFrameRef = useRef<TrackingFrame | null>(null);
  const activityRef = useRef<DesktopActivity>(emptyDesktopActivity());
  const lipSyncRef = useRef<LipSyncValues>({ open: 0, wide: 0, round: 0, level: 0, viseme: '-' });
  const channelRef = useRef<BroadcastChannel | null>(null);
  const vrmaLoadedRef = useRef<{ seq: number; avatarId: string } | null>(null);
  const stateRef = useRef<VtuberOutputState | null>(state);
  stateRef.current = state;
  const ls = state?.lipSync;
  lipSyncRef.current = ls ? { open: ls.open, wide: ls.wide, round: ls.round, level: 0, viseme: ls.viseme } : { open: 0, wide: 0, round: 0, level: 0, viseme: '-' };
  const timersRef = useRef<Record<string, number>>({});

  // Transparent page for browser-source / window capture modes.
  useEffect(() => {
    const html = document.documentElement, body = document.body;
    const prevHtml = html.style.background, prevBody = body.style.background, prevOverflow = body.style.overflow, prevMargin = body.style.margin;
    html.style.background = 'transparent'; body.style.background = 'transparent'; body.style.overflow = 'hidden'; body.style.margin = '0';
    document.title = 'MODUS VTuber Output';
    return () => {
      html.style.background = prevHtml; body.style.background = prevBody; body.style.overflow = prevOverflow; body.style.margin = prevMargin;
      document.title = 'MODUS';
    };
  }, []);

  useEffect(() => {
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(OUTPUT_CHANNEL);
      channelRef.current = bc;
      bc.onmessage = (ev: MessageEvent<OutputMessage>) => {
        const msg = ev.data;
        if (msg && msg.type === 'state') {
          setState(msg.state); setConnected(true); setLastAt(Date.now());
        }
      };
      bc.postMessage({ type: 'hello' } satisfies OutputMessage);
    } catch { /* BroadcastChannel not supported */ }
    const onStorage = (e: StorageEvent) => {
      if (e.key === OUTPUT_STATE_KEY && e.newValue) {
        try { setState(JSON.parse(e.newValue) as VtuberOutputState); setConnected(true); setLastAt(Date.now()); } catch { /* ignore */ }
      }
    };
    window.addEventListener('storage', onStorage);
    const helloTimer = window.setInterval(() => {
      try { bc?.postMessage({ type: 'hello' } satisfies OutputMessage); } catch { /* ignore */ }
    }, 1500);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.clearInterval(helloTimer);
      try { bc?.close(); } catch { /* ignore */ }
      channelRef.current = null;
    };
  }, []);

  // Update incoming tracking refs once per animation frame, not on every React render.
  useEffect(() => {
    if (!state) return;
    liveFrameRef.current = state.live;
    overrideFrameRef.current = state.override;
    activityRef.current = state.activity || emptyDesktopActivity();
  }, [state]);

  // Mark disconnected when no state has arrived for 3 seconds.
  useEffect(() => {
    const t = window.setInterval(() => {
      if (connected && lastAt && Date.now() - lastAt > 3000) {
        setConnected(false);
        try { channelRef.current?.postMessage({ type: 'hello' } satisfies OutputMessage); } catch { /* ignore */ }
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [connected, lastAt]);

  // Load PNG image avatars.
  useEffect(() => {
    const av = state?.avatar;
    if (!av || av.kind !== 'image' || !av.url) { setImageEl(null); return; }
    let cancelled = false;
    const img = new Image();
    img.onload = () => { if (!cancelled) setImageEl(img); };
    img.onerror = () => { if (!cancelled) setImageEl(null); };
    img.src = av.url;
    return () => { cancelled = true; };
  }, [state?.avatar?.id, state?.avatar?.url]);

  const handleModelInfo = useCallback((_id: string, info: unknown, error: string | null) => {
    if (error) { setVrmaError(''); return; }
    if (info) setStageModelKey((k) => k + 1);
  }, []);

  // Keep VRMA playback in sync in the output window.
  useEffect(() => {
    const s = state;
    const stage = stageRef.current;
    if (!s || !stage) return;
    const isVrm = s.avatar.kind === 'vrm';
    if (!isVrm) { vrmaLoadedRef.current = null; setVrmaError(''); return; }
    if (!s.vrma || !s.vrma.url) {
      if (vrmaLoadedRef.current) {
        vrmaLoadedRef.current = null;
        try { stage.stopVrma(); } catch { /* ignore */ }
      }
      setVrmaError('');
      return;
    }
    const loaded = vrmaLoadedRef.current;
    if (loaded && loaded.seq === s.vrma.seq && loaded.avatarId === s.avatar.id) {
      try { stage.setVrmaPlayback(s.vrma.speed, s.vrma.playing); } catch { /* ignore */ }
      return;
    }
    let cancelled = false;
    const seq = s.vrma.seq;
    // Wait until the VRM has finished loading (renderer3dRef only exists after model load).
    const tryLoad = async (attempt: number) => {
      if (cancelled) return;
      try {
        await stage.loadVrma(s.vrma!.url, s.vrma!.name);
        if (cancelled) return;
        vrmaLoadedRef.current = { seq, avatarId: s.avatar.id };
        stage.setVrmaPlayback(s.vrma!.speed, s.vrma!.playing);
        setVrmaError('');
      } catch (e: any) {
        if (cancelled) return;
        if (attempt < 10) {
          timersRef.current.vrma = window.setTimeout(() => { void tryLoad(attempt + 1); }, 450);
        } else {
          setVrmaError(e?.message || 'VRMA could not load in the output window.');
        }
      }
    };
    void tryLoad(0);
    return () => {
      cancelled = true;
      if (timersRef.current.vrma) { window.clearTimeout(timersRef.current.vrma); delete timersRef.current.vrma; }
    };
  }, [state?.avatar?.id, state?.avatar?.kind, state?.vrma?.seq, state?.vrma?.url, stageModelKey]);

  useEffect(() => {
    const s = state;
    if (s?.vrma) {
      try { stageRef.current?.setVrmaPlayback(s.vrma.speed, s.vrma.playing); } catch { /* ignore */ }
    }
  }, [state?.vrma?.speed, state?.vrma?.playing]);

  if (!state) {
    return (
      <div className="vt-output-root vt-output-waiting">
        <div>
          <strong>MODUS VTuber Output</strong>
          <span>Waiting for MODUS VTuber Studio. Open the studio on this computer and start the output.</span>
        </div>
      </div>
    );
  }

  const outputBg = state.desktopActive ? (state.desktopBackground || 'transparent') : state.outputBackground;
  const bg = outputBg === 'transparent' ? 'transparent' : outputBg === 'green' ? 'green' : 'none';
  const transparent = outputBg === 'transparent';
  return (
    <div className={`vt-output-root${transparent ? ' is-transparent' : ''}`} style={{ background: transparent ? 'transparent' : '#000' }}>
      <div className="vt-output-stage" style={{ transform: state.outputMirror ? 'scaleX(-1)' : undefined }}>
        <VtuberStage
          ref={stageRef}
          avatar={state.avatar}
          look={state.look}
          image={imageEl}
          expression={state.expression}
          customExpressions={state.customExpressions}
          poseTarget={state.poseTarget}
          poseTransitionMs={state.poseTransitionMs}
          animationId={state.animationId}
          animationSpeed={state.animationSpeed}
          animationIntensity={state.animationIntensity}
          animationNonce={state.animationNonce}
          motion={state.motion || DEFAULT_MOTION}
          activityRef={activityRef}
          lipSyncRef={lipSyncRef}
          customAnimations={state.customAnimations}
          accessories={state.accessories}
          physics={state.physics}
          scene={state.scene}
          camera={state.camera}
          placement={state.placement}
          mirror={state.mirror}
          backgroundOverride={bg}
          resolution={state.resolution}
          liveFrameRef={liveFrameRef}
          overrideFrameRef={overrideFrameRef}
          transparentShell={transparent}
          showOverlay
          onModelInfo={handleModelInfo}
        />
      </div>
      {state.showBanner && state.bannerText.trim() && (
        <div className="vt-output-banner">{state.bannerText.trim().slice(0, 120)}</div>
      )}
      {vrmaError && connected && (
        <div className="vt-output-note">{vrmaError}</div>
      )}
      {!connected && (
        <div className="vt-output-disconnected">
          <span className="vt-dot" /> Studio connection lost. Reconnecting…
        </div>
      )}
    </div>
  );
}
