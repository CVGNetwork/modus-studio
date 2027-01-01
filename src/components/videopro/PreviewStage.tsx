import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { transitionProgressStyle } from '../../lib/videoPro/catalog';
import { clamp, evaluateClip, fmtTc, getMedia, type EvaluatedClip } from '../../lib/videoPro/engine';
import { emptyGrade, type Caption, type Clip, type TitleProps, type Track, type VpProject } from '../../lib/videoPro/types';
import { useVp } from './ctx';

function assetUrl(p: VpProject, assetId?: string): string {
  const m = getMedia(p, assetId); return m?.proxyFileUrl || m?.fileUrl || (assetId ? `/api/assets/${assetId}/file` : '');
}
function fadeAlpha(clip: Clip, localTime: number): number {
  let a = 1; if (clip.fadeIn > 0.01 && localTime < clip.fadeIn) a *= clamp(localTime / clip.fadeIn, 0, 1);
  const rem = clip.duration - localTime; if (clip.fadeOut > 0.01 && rem < clip.fadeOut) a *= clamp(rem / clip.fadeOut, 0, 1);
  return a;
}

function useMediaSync(ref: React.RefObject<HTMLVideoElement | HTMLAudioElement | null>, active: boolean, playing: boolean, clip: Clip, localTime: number, volume: number, speed: number, isAudioEl = false) {
  useEffect(() => {
    const el = ref.current; if (!el) return;
    if (!active) { el.pause(); return; }
    const isVideo = !isAudioEl;
    if (isVideo && clip.kind === 'video' && clip.assetKind !== 'gif') {
      const lt = clip.reversed ? Math.max(0, clip.duration - localTime) : localTime;
      const target = Math.max(0, clip.inPoint + lt * speed);
      if (playing && !clip.reversed) {
        if (Math.abs(el.currentTime - target) > 0.35) el.currentTime = target;
        el.playbackRate = clamp(speed, 0.25, 4);
        el.volume = clamp(volume, 0, 1); el.muted = volume <= 0.001;
        if (el.paused) el.play().catch(() => {});
      } else { if (!el.paused) el.pause(); if (Math.abs(el.currentTime - target) > 0.045) el.currentTime = target; el.volume = clamp(volume, 0, 1); el.muted = volume <= 0.001; }
    } else {
      const lt = clip.reversed ? Math.max(0, clip.duration - localTime) : localTime;
      const target = Math.max(0, clip.inPoint + lt * speed);
      if (playing) {
        if (Math.abs(el.currentTime - target) > 0.22) el.currentTime = target;
        el.volume = clamp(volume, 0, 1); el.muted = volume <= 0.001;
        if (el.paused) el.play().catch(() => {});
      } else { if (!el.paused) el.pause(); if (Math.abs(el.currentTime - target) > 0.045) el.currentTime = target; el.volume = clamp(volume, 0, 1); el.muted = volume <= 0.001; }
    }
  }, [active, playing, localTime, volume, speed, clip.id, clip.inPoint, clip.reversed, clip.duration, isAudioEl]);
}

function TitleView({ title, localTime, duration }: { title: TitleProps; localTime: number; duration: number }) {
  let aOp = 1, aTf = '', aClip = '';
  if (title.anim === 'slide') { const p = clamp(localTime / 0.45, 0, 1); const e = 1 - Math.pow(1 - p, 3); aOp = e; aTf = `translateX(${((1 - e) * -40).toFixed(1)}px)`; }
  else if (title.anim === 'zoom') { const p = clamp(localTime / 0.4, 0, 1); const e = 1 - Math.pow(1 - p, 3); aOp = e; aTf = `scale(${(0.6 + e * 0.4).toFixed(3)})`; }
  else if (title.anim === 'typewriter') { const p = clamp(localTime / Math.max(0.2, Math.min(duration * 0.6, 2.2)), 0, 1); aClip = `inset(0 ${((1 - p) * 100).toFixed(1)}% 0 0)`; }
  else if (title.anim === 'fade') { aOp = clamp(localTime / 0.5, 0, 1); }
  const tx = title.align === 'left' ? '0%' : title.align === 'right' ? '-100%' : '-50%';
  const style: CSSProperties = {
    position: 'absolute', left: `${title.x * 100}%`, top: `${title.y * 100}%`, width: `${title.width * 100}%`, transform: `${aTf} translateX(${tx})`.trim(), transformOrigin: title.align === 'left' ? 'left top' : title.align === 'right' ? 'right top' : 'center top',
    fontFamily: `"${title.fontFamily}", Arial, sans-serif`, fontWeight: title.bold ? 800 : 500, fontStyle: title.italic ? 'italic' : 'normal', fontSize: `${(title.fontSize * 100).toFixed(2)}cqh`, lineHeight: title.lineHeight || 1.2,
    letterSpacing: `${title.tracking || 0}em`, color: title.gradient ? 'transparent' : title.color, whiteSpace: 'pre-wrap', overflowWrap: 'break-word', textAlign: title.align, opacity: aOp, clipPath: aClip || undefined,
    textShadow: title.shadow ? '0.04em 0.05em 0.06em rgba(0,0,0,0.75)' : undefined, WebkitTextStrokeWidth: title.outline > 0 ? `${(title.outline * 0.055).toFixed(3)}cqh` : undefined, WebkitTextStrokeColor: title.outlineColor, paintOrder: 'stroke fill',
    textDecoration: title.underline ? 'underline' : undefined, padding: title.bg ? '0.28em 0.45em' : undefined, borderRadius: title.bg ? '0.18em' : undefined,
    backgroundColor: title.bg ? hexA(title.bg, title.bgOpacity ?? 0.65) : undefined,
    backgroundImage: title.gradient ? `linear-gradient(100deg, ${title.color}, ${title.gradientColor || '#38bdf8'})` : undefined, WebkitBackgroundClip: title.gradient ? 'text' : undefined, backgroundClip: title.gradient ? 'text' : undefined,
  };
  return <div className="vpp-title" style={style}>{title.text || ' '}</div>;
}
function hexA(hex: string, a: number) { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return `rgba(0,0,0,${a})`; const n = parseInt(m[1], 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; }

function ShapeView({ shape }: { shape: NonNullable<Clip['shape']> }) {
  const sw = Math.max(0, shape.strokeWidth);
  return (
    <svg className="vpp-shape-svg" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ opacity: shape.opacity ?? 1 }}>
      {shape.shape === 'ellipse' && <ellipse cx={(shape.x + shape.w / 2) * 100} cy={(shape.y + shape.h / 2) * 100} rx={(shape.w / 2) * 100} ry={(shape.h / 2) * 100} fill={shape.fill} stroke={shape.stroke} strokeWidth={sw} vectorEffect="non-scaling-stroke" />}
      {shape.shape === 'line' && <line x1={shape.x * 100} y1={shape.y * 100} x2={(shape.x + shape.w) * 100} y2={(shape.y + shape.h) * 100} stroke={shape.stroke === '#ffffff' && shape.strokeWidth === 0 ? shape.fill : shape.stroke} strokeWidth={Math.max(1, sw)} vectorEffect="non-scaling-stroke" strokeLinecap="round" />}
      {shape.shape === 'triangle' && <polygon points={`${(shape.x + shape.w / 2) * 100},${shape.y * 100} ${(shape.x + shape.w) * 100},${(shape.y + shape.h) * 100} ${shape.x * 100},${(shape.y + shape.h) * 100}`} fill={shape.fill} stroke={shape.stroke} strokeWidth={sw} vectorEffect="non-scaling-stroke" />}
      {shape.shape === 'rect' && <rect x={shape.x * 100} y={shape.y * 100} width={shape.w * 100} height={shape.h * 100} rx={Math.min(shape.w, shape.h) * 6} fill={shape.fill} stroke={shape.stroke} strokeWidth={sw} vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

function MediaContent({ clip, project, ev, localTime, playing, volume, active, isBase }: {
  clip: Clip; project: VpProject; ev: EvaluatedClip; localTime: number; playing: boolean; volume: number; active: boolean; isBase: boolean;
}) {
  const url = assetUrl(project, clip.assetId);
  const media = getMedia(project, clip.assetId);
  const isVideo = clip.kind === 'video' && clip.assetKind !== 'gif';
  const vref = useRef<HTMLVideoElement>(null);
  const speed = Math.max(0.25, Math.min(4, clip.speed || 1));
  useMediaSync(vref, active && isVideo, playing, clip, localTime, volume, speed);
  const fit = isBase || (clip.scale >= 99.5 && (clip.x || 0) <= 0.001) ? 'contain' : 'contain';
  if (!url) return <div className="vpp-offline">Media offline</div>;
  if (isVideo) return <video ref={vref} className="vpp-media" src={url} poster={media?.thumbUrl} playsInline preload="auto" style={{ objectFit: fit, width: '100%', height: '100%', display: 'block' }} />;
  return <img className="vpp-media" src={url} alt={clip.name} draggable={false} style={{ objectFit: fit, width: '100%', height: '100%', display: 'block' }} />;
}

function NestedContent({ clip, project, localTime, playing }: { clip: Clip; project: VpProject; localTime: number; playing: boolean }) {
  const comp = project.precomps.find((c) => c.id === clip.precompId);
  if (!comp) return <div className="vpp-offline">Nested sequence missing</div>;
  const ct = clamp(clip.inPoint + localTime * (clip.speed || 1), 0, Math.max(0.01, comp.duration - 0.01));
  const tracks = comp.tracks.slice().sort((a, b) => a.order - b.order);
  const active = comp.clips.filter((c) => ct >= c.start && ct < c.start + c.duration && tracks.some((t) => t.id === c.trackId && !t.hidden)).sort((a, b) => (tracks.find((t) => t.id === a.trackId)?.order || 0) - (tracks.find((t) => t.id === b.trackId)?.order || 0));
  return <>{active.map((c, i) => <LayerView key={c.id} clip={c} project={project} t={ct} playing={playing} track={tracks.find((t) => t.id === c.trackId)} isBase={i === 0} depth={1} />)}</>;
}

function LayerView({ clip, project, t, playing, track, isBase, depth = 0 }: { clip: Clip; project: VpProject; t: number; playing: boolean; track?: Track; isBase: boolean; depth?: number }) {
  const vp = useVp(); const localTime = clamp(t - clip.start, 0, clip.duration); const ev = evaluateClip(vp.gradeBypass ? { ...clip, grade: emptyGrade() } : clip, localTime, vp.defsMap, project);
  const muted = Boolean(track?.muted || track?.hidden);
  const audioSolo = project.tracks.some((x) => x.kind === 'video' && x.solo);
  const trackAudible = !muted && (!audioSolo || Boolean(track?.solo));
  const vol = trackAudible ? clamp(ev.volume * (track?.volume ?? 1), 0, 1) : 0;
  const trans = clip.transitionIn && localTime < clip.transitionIn.duration ? transitionProgressStyle(clip.transitionIn.xfade || clip.transitionIn.type, localTime / Math.max(0.01, clip.transitionIn.duration)) : {};
  const fade = fadeAlpha(clip, localTime);
  const opacity = clamp(ev.opacity, 0, 1) * fade * (trans.opacity !== undefined ? Number(trans.opacity) : 1);
  const clipCss = { ...ev.clipStyles }; const extraTransform = clipCss.transform as string | undefined; delete clipCss.transform; delete clipCss.opacity;
  const isTitle = clip.kind === 'title', isShape = clip.kind === 'shape';
  const pip = !isBase && !isTitle && !isShape && depth === 0 && ((clip.scale ?? 100) < 99.5 || (clip.x ?? 0) > 0.001 || (clip.y ?? 0) > 0.001);
  const wrapper: CSSProperties = { position: 'absolute', inset: pip ? undefined : 0, opacity, filter: ev.css || undefined, ...clipCss };
  if (pip) { wrapper.left = `${(ev.x || 0) * 100}%`; wrapper.top = `${(ev.y || 0) * 100}%`; wrapper.width = `${clamp(ev.scale, 5, 300)}%`; wrapper.height = 'auto'; wrapper.aspectRatio = `${project.width} / ${project.height}`; wrapper.transform = `rotate(${ev.rotation || 0}deg) ${extraTransform || ''}`; wrapper.transformOrigin = 'center center'; }
  else if ((ev.rotation || extraTransform) && !isTitle && !isShape) wrapper.transform = `rotate(${ev.rotation || 0}deg) ${extraTransform || ''}`;
  if (trans.clipPath) wrapper.clipPath = trans.clipPath as string;
  if (trans.filter) wrapper.filter = `${ev.css || ''} ${trans.filter}`.trim();
  const overlays = ev.overlayStyles.map((s, i) => <div key={i} className="vpp-overlay" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', ...s }} />);
  let content: React.ReactNode = null;
  if (isTitle && clip.title) content = <TitleView title={clip.title} localTime={localTime} duration={clip.duration} />;
  else if (isShape && clip.shape) content = <ShapeView shape={clip.shape} />;
  else if (clip.kind === 'nested') content = <NestedContent clip={clip} project={project} localTime={localTime} playing={playing} />;
  else content = <MediaContent clip={clip} project={project} ev={ev} localTime={localTime} playing={playing} volume={vol} active={true} isBase={isBase} />;
  return (
    <div className={`vpp-layer ${isBase ? 'is-base' : 'is-overlay'} ${isTitle ? 'is-title-layer' : ''}`} style={wrapper} data-clip-layer={clip.id}>
      {content}{overlays}
    </div>
  );
}

function AudioLayer({ clip, project, t, playing, track }: { clip: Clip; project: VpProject; t: number; playing: boolean; track?: Track }) {
  const vp = useVp(); const localTime = clamp(t - clip.start, 0, clip.duration); const ev = evaluateClip(vp.gradeBypass ? { ...clip, grade: emptyGrade() } : clip, localTime, vp.defsMap, project);
  const audioSolo = project.tracks.some((x) => x.kind === 'audio' && x.solo);
  const audible = !track?.muted && !(audioSolo && !track?.solo);
  const vol = audible ? clamp(ev.volume * fadeAlpha(clip, localTime) * (track?.volume ?? 1), 0, 1) : 0;
  const ref = useRef<HTMLAudioElement>(null); const url = assetUrl(project, clip.assetId); const speed = Math.max(0.25, Math.min(4, clip.speed || 1));
  useMediaSync(ref, true, playing, clip, localTime, vol, speed, true);
  if (!url) return null; return <audio ref={ref} src={url} preload="auto" style={{ display: 'none' }} />;
}

function CaptionView({ cap }: { cap: Caption }) {
  const title: TitleProps = { text: cap.text, fontFamily: 'Arial', fontSize: 0.046, color: '#ffffff', bold: true, italic: false, align: 'center', x: 0.5, y: 0.83, width: 0.86, outline: 1, outlineColor: '#000000', shadow: false, bg: '#000000', bgOpacity: 0.66, tracking: 0, lineHeight: 1.2, underline: false, anim: '' };
  return <div className="vpp-layer is-overlay is-title-layer"><TitleView title={title} localTime={1} duration={2} /></div>;
}

export function PreviewStage({ height, sourceMode = false, showBadge = true }: { height?: number; sourceMode?: boolean; showBadge?: boolean }) {
  const vp = useVp(); const { project, playhead, playing, selectedId } = vp;
  const activeClips = useMemo(() => {
    if (sourceMode) return [];
    const vTracks = project.tracks.filter((t) => t.kind === 'video');
    const anySolo = vTracks.some((t) => t.solo);
    const visibleTracks = vTracks.filter((t) => !t.hidden && (anySolo ? t.solo : true));
    const list = project.clips.filter((c) => ['video', 'image', 'title', 'shape', 'nested'].includes(c.kind) && visibleTracks.some((t) => t.id === c.trackId) && playhead >= c.start && playhead < c.start + c.duration)
      .sort((a, b) => (visibleTracks.find((t) => t.id === a.trackId)?.order || 0) - (visibleTracks.find((t) => t.id === b.trackId)?.order || 0));
    return list;
  }, [project.clips, project.tracks, playhead, sourceMode]);
  const activeAudio = useMemo(() => project.clips.filter((c) => c.kind === 'audio' && playhead >= c.start && playhead < c.start + c.duration), [project.clips, playhead]);
  const activeCaps = project.captions.filter((c) => playhead >= c.start && playhead < c.end);
  const style: CSSProperties = { height: height ?? undefined };
  if (sourceMode) {
    const src = vp.previewSource;
    return (
      <div className="vpp-source-wrap" style={style}>
        {src ? <video key={src.url} className="vpp-source-video" src={src.url} controls playsInline /> : <div className="vpp-empty">Select a media item and click the Source Monitor button to preview it here.</div>}
        {src && <div className="vpp-source-meta"><strong>{src.name}</strong><span>{fmtTc(playhead, project.fps)} · Source duration {fmtDurShort(src.duration)}</span></div>}
      </div>
    );
  }
  return (
    <div className="vpp-stage-wrap" style={style}>
      <div className="vpp-stage" style={{ aspectRatio: `${project.width} / ${project.height}` }}>
        {activeClips.length === 0 && <div className="vpp-blank"><span>No video at playhead</span></div>}
        {activeClips.map((c, i) => <LayerView key={c.id} clip={c} project={project} t={playhead} playing={playing} track={project.tracks.find((t) => t.id === c.trackId)} isBase={i === 0 && project.tracks.find((t) => t.id === c.trackId)?.order === Math.min(...activeClips.map((x) => project.tracks.find((t) => t.id === x.trackId)?.order || 0))} />)}
        {activeCaps.map((cap) => <CaptionView key={cap.id} cap={cap} />)}
        {selectedId && activeClips.some((c) => c.id === selectedId) && <div className="vpp-safe-frame" aria-hidden />}
        {showBadge && <div className="vpp-badge">{vp.gradeBypass ? 'BEFORE · grade bypassed' : `${project.width}×${project.height} · ${project.fps} fps`}</div>}
      </div>
      <div className="vpp-audio-hidden">{activeAudio.map((c) => <AudioLayer key={c.id} clip={c} project={project} t={playhead} playing={playing} track={project.tracks.find((t) => t.id === c.trackId)} />)}</div>
    </div>
  );
}
function fmtDurShort(s: number) { return `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`; }

export function PreviewControls({ compact = false }: { compact?: boolean }) {
  const vp = useVp(); const { playhead, setPlayhead, playing, togglePlay, duration, project, fps } = vp;
  const frame = 1 / Math.max(1, fps);
  return (
    <div className={`vpp-controls ${compact ? 'is-compact' : ''}`}>
      <button type="button" className="vpp-ctl" title="Go to start (Home)" onClick={() => setPlayhead(0)}>⏮</button>
      <button type="button" className="vpp-ctl" title="Previous frame (←)" onClick={() => setPlayhead(Math.max(0, playhead - frame))}>◀</button>
      <button type="button" className="vpp-ctl is-play" title="Play / pause (Space)" onClick={togglePlay}>{playing ? '❚❚' : '▶'}</button>
      <button type="button" className="vpp-ctl" title="Next frame (→)" onClick={() => setPlayhead(Math.min(duration, playhead + frame))}>▶</button>
      <button type="button" className="vpp-ctl" title="Go to end (End)" onClick={() => setPlayhead(duration)}>⏭</button>
      <span className="vpp-tc" title="Current timecode">{fmtTc(playhead, fps)}</span>
      <span className="vpp-tc-dim">/ {fmtTc(duration, fps)}</span>
      <span className="vpp-zoom-label">{Math.round((project.width / project.height) * 100) / 100 === 1.78 ? '16:9' : `${project.width}×${project.height}`}</span>
    </div>
  );
}
