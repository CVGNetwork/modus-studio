import { ExternalLink, LayoutDashboard, Palette, RotateCcw, X } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { THEMES, useAppearance, type Appearance } from '../lib/appearance';
import { openToolWindow } from '../lib/windows';
import { useToast } from '../lib/store';
import { cx } from './ui';

function Segmented<T extends string>({
  label, value, options, onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="ap-row">
      <span className="ap-label">{label}</span>
      <div className="ap-seg" role="group" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            className={cx('ap-seg-btn', value === o.value && 'active')}
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AppearanceControls({ onClose }: { onClose?: () => void }) {
  const { state, setAppearance, resetAppearance } = useAppearance();
  const location = useLocation();
  const toast = useToast();

  const popOut = (path: string, label: string) => {
    const win = openToolWindow(path);
    if (win) {
      toast.success(`${label} opened in a new window.`);
      onClose?.();
    } else {
      toast.error('The browser blocked the new window. Allow pop-ups for this site and try again.');
    }
  };

  return (
    <div className="ap-controls">
      <div className="ap-head">
        <div>
          <div className="ap-title"><Palette size={16} />Layout &amp; style</div>
          <div className="ap-sub">Saved in this browser. Changes apply at once.</div>
        </div>
        {onClose && (
          <button type="button" className="topdeck-icon-btn ap-close" onClick={onClose} aria-label="Close layout and style">
            <X size={15} />
          </button>
        )}
      </div>

      <section className="ap-section">
        <div className="ap-section-title">Style</div>
        <div className="ap-theme-grid" role="group" aria-label="Style theme">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={cx('ap-theme-btn', state.theme === t.id && 'active')}
              aria-pressed={state.theme === t.id}
              onClick={() => setAppearance({ theme: t.id })}
              title={t.desc}
            >
              <span
                className="ap-theme-swatch"
                style={{ background: `linear-gradient(135deg, ${t.colors[0]} 0%, ${t.colors[2]} 62%, #050505 100%)` }}
                aria-hidden="true"
              >
                <i style={{ background: t.colors[1] }} />
              </span>
              <span className="ap-theme-text">
                <strong>{t.name}</strong>
                <span>{t.desc}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="ap-section">
        <div className="ap-section-title">Layout</div>
        <Segmented<Appearance['nav']>
          label="Navigation"
          value={state.nav}
          onChange={(nav) => setAppearance({ nav })}
          options={[{ value: 'deck', label: 'Top bar' }, { value: 'sidebar', label: 'Side bar' }]}
        />
        <Segmented<Appearance['density']>
          label="Density"
          value={state.density}
          onChange={(density) => setAppearance({ density })}
          options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]}
        />
        <Segmented<Appearance['width']>
          label="Content"
          value={state.width}
          onChange={(width) => setAppearance({ width })}
          options={[{ value: 'full', label: 'Full width' }, { value: 'centered', label: 'Centered' }]}
        />
        <Segmented<Appearance['corners']>
          label="Corners"
          value={state.corners}
          onChange={(corners) => setAppearance({ corners })}
          options={[{ value: 'rounded', label: 'Rounded' }, { value: 'sharp', label: 'Sharp' }]}
        />
        <p className="ap-hint">Side bar layout applies on desktop screens wider than 1080 px.</p>
      </section>

      <section className="ap-section">
        <div className="ap-section-title">Pop-out windows</div>
        <p className="ap-hint">Open a studio in its own browser window. Put two windows side by side to work in both at once.</p>
        <div className="ap-popout-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => popOut(location.pathname, 'This page')}>
            <ExternalLink size={14} />Pop out this page
          </button>
          <button type="button" className="btn btn-sm" onClick={() => popOut('/', 'Dashboard')}>
            <LayoutDashboard size={14} />Pop out Dashboard
          </button>
        </div>
      </section>

      <div className="ap-foot">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => { resetAppearance(); toast.info('Layout and style reset to Blackout Red.'); }}
        >
          <RotateCcw size={13} />Reset look
        </button>
      </div>
    </div>
  );
}
