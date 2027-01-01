import { useEffect, useState, useSyncExternalStore } from 'react';
import { Disc3, Square } from 'lucide-react';
import {
  getNowPlaying, stopCurrentNowPlaying, subscribeNowPlaying, type NowPlayingState,
} from '../lib/nowPlaying';
import '../styles/now-playing.css';

function formatElapsed(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Always-on top bar readout for the local Now Playing API:
// "NOW PLAYING — [track] — FROM [where] — WHAT [kind]".
export default function NowPlayingBar() {
  const np = useSyncExternalStore<NowPlayingState>(subscribeNowPlaying, getNowPlaying, getNowPlaying);
  const track = np.track;
  const playing = Boolean(np.playing && track);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!playing) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [playing, track?.token]);

  const elapsed = playing && track ? Math.max(0, (now - track.startedAt) / 1000) : 0;
  const isDevice = Boolean(playing && track && track.origin === 'device');

  return (
    <div
      className={`now-playing-bar${playing ? ' is-playing' : ''}${isDevice ? ' is-device' : ''}`}
      role="region"
      aria-label="Now playing"
      data-testid="now-playing-bar"
      data-np-origin={isDevice ? 'device' : playing ? 'studio' : 'none'}
      title={isDevice ? 'Detected from Windows media controls (apps like Spotify, YouTube in a browser, and media players). GET /api/now-playing returns the current track.' : 'Local Now Playing API: GET /api/now-playing returns the current track'}
    >
      <span className={`np-eq${playing ? ' on' : ''}`} aria-hidden="true"><i /><i /><i /></span>
      <span className="np-tag">Now Playing</span>
      <span className="np-line" aria-live="polite">
        {playing && track ? (
          <>
            <span className="np-title" title={track.title}>{track.title}</span>
            <span className="np-sep" aria-hidden="true">—</span>
            <span className="np-field">
              <span className="np-k">from</span>
              <span className="np-v" title={track.source}>{track.source}</span>
            </span>
            <span className="np-sep" aria-hidden="true">—</span>
            <span className="np-field np-field-what">
              <span className="np-k">what</span>
              <span className="np-v">{track.kind}{track.detail ? <em className="np-detail"> · {track.detail}</em> : null}</span>
            </span>
          </>
        ) : (
          <>
            <span className="np-title np-idle">Nothing playing</span>
            <span className="np-sep" aria-hidden="true">—</span>
            <span className="np-field">
              <span className="np-k">from</span>
              <span className="np-v np-dim">—</span>
            </span>
            <span className="np-sep" aria-hidden="true">—</span>
            <span className="np-field np-field-what">
              <span className="np-k">what</span>
              <span className="np-v np-dim">—</span>
            </span>
          </>
        )}
      </span>
      <span className="np-right">
        {playing && (
          <>
            <span className="np-time" title="Playing time"><Disc3 size={11} />{formatElapsed(elapsed)}</span>
            {np.canStop && (
              <button type="button" className="np-stop" onClick={() => stopCurrentNowPlaying()} title="Stop the current music">
                <Square size={10} fill="currentColor" />Stop
              </button>
            )}
          </>
        )}
        <span className={`np-api${isDevice ? ' np-api-device' : ''}`} title={isDevice ? 'Detected from Windows media controls: another app on this PC is playing music' : 'Local Now Playing API: GET /api/now-playing returns the current track'}>{isDevice ? 'device' : 'local api'}</span>
        {!playing && <span className="np-hint">Play music in any studio, or in Spotify, YouTube or another app on this PC</span>}
      </span>
    </div>
  );
}
