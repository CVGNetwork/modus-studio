import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  Disc3, SkipBack, SkipForward, Play, Pause, Volume2, VolumeX, Square, Minimize2, Maximize2, Radio, SlidersHorizontal,
} from 'lucide-react';
import {
  getNowPlaying, subscribeNowPlaying, stopCurrentNowPlaying, toggleMediaPlayback, mediaCycle,
  mediaSeek, mediaSetVolume, mediaToggleMute, mediaSetOutput, type NowPlayingState,
} from '../lib/nowPlaying';
import { cx } from './ui';
import '../styles/now-playing.css';

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

const MIN_KEY = 'modus.mediaBar.minimized.v1';

// Universal media bar under the main navigation. Controls native <audio> players
// in every studio (Audio Editor, sound library, previews and more); Music Studio
// arrangement playback shows here with Stop; external apps show read-only metadata.
export default function NowPlayingBar() {
  const np = useSyncExternalStore<NowPlayingState>(subscribeNowPlaying, getNowPlaying, getNowPlaying);
  const track = np.track;
  const c = np.controls;
  const playing = Boolean(np.playing && track);
  const hasTrack = Boolean(track);
  const isMedia = c.type === 'media';
  const isStudio = c.type === 'studio';
  const isDevice = c.type === 'device';
  const [now, setNow] = useState(() => Date.now());
  const [minimized, setMinimized] = useState(() => {
    try { return window.localStorage.getItem(MIN_KEY) === '1'; } catch { return false; }
  });
  const [outputError, setOutputError] = useState('');

  useEffect(() => {
    if (!playing) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [playing, track?.token]);

  useEffect(() => {
    if (!hasTrack) setOutputError('');
  }, [hasTrack]);

  const studioElapsed = playing && track ? Math.max(0, (now - track.startedAt) / 1000) : 0;
  const elapsed = isMedia ? c.currentTime : studioElapsed;
  const duration = isMedia ? c.duration : 0;
  const progress = duration > 0 ? Math.max(0, Math.min(100, (elapsed / duration) * 100)) : 0;
  const volumePct = Math.round((c.muted ? 0 : c.volume) * 100);

  function toggleMinimized() {
    setMinimized((v) => {
      const next = !v;
      try { window.localStorage.setItem(MIN_KEY, next ? '1' : '0'); } catch { /* ignore */ }
      return next;
    });
  }

  async function chooseOutput(deviceId: string) {
    setOutputError('');
    const ok = await mediaSetOutput(deviceId);
    if (!ok) setOutputError('This browser could not change the audio output.');
  }

  const origin = isDevice ? 'device' : isStudio || isMedia ? 'studio' : 'none';
  const sourceLabel = track ? (track.app ? `${track.source} · ${track.app}` : track.source) : '';

  return (
    <div
      className={cx(
        'now-playing-bar', 'npb', playing && 'is-playing', hasTrack && 'has-track',
        isMedia && c.paused && 'is-paused', isDevice && 'is-device', minimized && 'is-minimized',
      )}
      role="region"
      aria-label="Universal media bar"
      data-testid="now-playing-bar"
      data-np-origin={origin}
      title={isDevice ? 'Detected from the Windows media session. Another app controls playback.' : 'Local Now Playing API and universal media controls'}
    >
      <span className={`np-eq${playing ? ' on' : ''}`} aria-hidden="true"><i /><i /><i /></span>
      <span className="np-tag">Now Playing</span>

      <div className="npb-transport" role="group" aria-label="Playback controls">
        <button
          type="button"
          className="npb-btn"
          onClick={() => mediaCycle(-1)}
          disabled={!isMedia || !c.canPrev}
          aria-label="Previous audio player"
          title={isMedia && c.canPrev ? 'Previous audio on this page' : 'Previous is available when more than one audio player is loaded'}
        ><SkipBack size={13} fill="currentColor" /></button>
        {isMedia ? (
          <button type="button" className="npb-btn npb-play" onClick={toggleMediaPlayback} aria-label={c.paused ? 'Play' : 'Pause'} title={c.paused ? 'Play' : 'Pause'}>
            {c.paused ? <Play size={14} fill="currentColor" /> : <Pause size={14} fill="currentColor" />}
          </button>
        ) : isStudio && np.canStop ? (
          <button type="button" className="npb-btn npb-play" onClick={() => stopCurrentNowPlaying()} aria-label="Stop studio playback" title="Stop studio playback (Music Studio arrangement)">
            <Square size={11} fill="currentColor" />
          </button>
        ) : (
          <button type="button" className="npb-btn npb-play" disabled aria-label="Play or pause unavailable" title={isDevice ? 'Playback is controlled in the external app' : 'No controllable player'}>
            <Play size={14} fill="currentColor" />
          </button>
        )}
        <button
          type="button"
          className="npb-btn"
          onClick={() => mediaCycle(1)}
          disabled={!isMedia || !c.canNext}
          aria-label="Next audio player"
          title={isMedia && c.canNext ? 'Next audio on this page' : 'Next is available when more than one audio player is loaded'}
        ><SkipForward size={13} fill="currentColor" /></button>
      </div>

      <div className="npb-now" aria-live="polite">
        {hasTrack && track ? (
          <>
            <span className="npb-title" title={track.title}>{track.title}</span>
            <span className="npb-meta">
              <span className="npb-kind">{track.kind}</span>
              <span className="npb-sep">·</span>
              <span className="npb-source" title={sourceLabel}>{sourceLabel}</span>
              {track.detail && <><span className="npb-sep">·</span><span className="npb-detail" title={track.detail}>{track.detail}</span></>}
            </span>
          </>
        ) : (
          <span className="npb-empty">Nothing playing <em>· Play in any studio or supported audio player</em></span>
        )}
      </div>

      {!minimized && (
        <>
          <div className="npb-progress" title={isMedia ? 'Seek' : isDevice ? 'External app progress is not available' : 'Playback progress'}>
            <span className="npb-time">{formatTime(elapsed)}</span>
            {isMedia && c.canSeek ? (
              <input
                type="range"
                className="npb-range"
                min={0}
                max={duration}
                step={0.1}
                value={Math.min(duration, Math.max(0, c.currentTime))}
                onChange={(e) => mediaSeek(Number(e.target.value))}
                aria-label="Playback position"
                style={{ ['--npb-vol' as any]: `${progress}%` }}
              />
            ) : (
              <span className="npb-progress-track" aria-hidden="true">
                <i style={{ width: isMedia && duration > 0 ? `${progress}%` : isStudio ? '0%' : '0%' }} />
              </span>
            )}
            <span className="npb-time npb-time-total">{isMedia && duration > 0 ? formatTime(duration) : isStudio ? 'LIVE' : '--:--'}</span>
          </div>

          <div className="npb-extras">
            {isMedia ? (
              <>
                <button type="button" className="npb-btn" onClick={mediaToggleMute} aria-label={c.muted ? 'Unmute' : 'Mute'} title={c.muted ? 'Unmute' : 'Mute'}>
                  {c.muted || c.volume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
                </button>
                <input
                  type="range"
                  className="npb-range npb-volume"
                  min={0}
                  max={100}
                  step={1}
                  value={volumePct}
                  onChange={(e) => mediaSetVolume(Number(e.target.value) / 100)}
                  aria-label="Volume"
                  title={`Volume ${volumePct}%`}
                  style={{ ['--npb-vol' as any]: `${volumePct}%` }}
                />
                {c.canOutput ? (
                  <label className="npb-output" title="Audio output device">
                    <SlidersHorizontal size={12} />
                    <select
                      value={c.outputId}
                      onChange={(e) => { void chooseOutput(e.target.value); }}
                      aria-label="Audio output"
                    >
                      <option value="">System default output</option>
                      {c.outputs.map((o) => <option key={o.deviceId} value={o.deviceId}>{o.label}</option>)}
                    </select>
                  </label>
                ) : (
                  <span className="npb-output npb-output-static" title="Audio output selection needs a browser with setSinkId support and an available output device">
                    <SlidersHorizontal size={12} /><span>System output</span>
                  </span>
                )}
              </>
            ) : (
              <span className="npb-source-chip" title={isDevice ? 'Source: external app on this PC' : 'Source: MODUS studio'}>
                {isDevice ? <Radio size={12} /> : <Disc3 size={12} />}
                <span>{isDevice ? 'External app' : isStudio ? 'MODUS Studio' : 'Local API'}</span>
              </span>
            )}
            {outputError && <span className="npb-error" title={outputError}>Output unavailable</span>}
          </div>
        </>
      )}

      {minimized && hasTrack && (
        <span className="npb-mini-meta">{formatTime(elapsed)} · {isDevice ? 'external app' : isMedia ? 'audio player' : 'studio'}</span>
      )}

      <div className="npb-end">
        {hasTrack && np.canStop && (
          <button type="button" className="npb-stop" onClick={() => stopCurrentNowPlaying()} title="Stop and clear the current track">
            <Square size={10} fill="currentColor" />Stop
          </button>
        )}
        <span className={`np-api${isDevice ? ' np-api-device' : ''}`} title={isDevice ? 'Detected from Windows media controls: another app on this PC is playing music' : 'Local Now Playing API: GET /api/now-playing returns the current track'}>{isDevice ? 'device' : isMedia ? 'player' : 'local api'}</span>
        <button
          type="button"
          className="npb-btn npb-min"
          onClick={toggleMinimized}
          aria-label={minimized ? 'Expand media bar' : 'Minimize media bar'}
          aria-expanded={!minimized}
          title={minimized ? 'Expand media bar' : 'Minimize media bar'}
        >{minimized ? <Maximize2 size={13} /> : <Minimize2 size={13} />}</button>
      </div>
    </div>
  );
}
