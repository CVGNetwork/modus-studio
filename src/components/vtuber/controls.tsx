// Small reusable controls for MODUS VTuber Studio panels.
import { useEffect, useRef, type ReactNode } from 'react';
import type { Look, Pose2D, TrackingFrame } from '../../lib/vtuber/types';
import { drawPosePreview } from '../../lib/vtuber/render2d';

export function VtSection({ title, hint, children, actions }: { title: string; hint?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="vt-section">
      <div className="vt-section-head">
        <div>
          <h3 className="vt-section-title">{title}</h3>
          {hint && <p className="vt-section-hint">{hint}</p>}
        </div>
        {actions && <div className="vt-section-actions">{actions}</div>}
      </div>
      <div className="vt-section-body">{children}</div>
    </section>
  );
}

export function VtField({ label, hint, children, inline }: { label: string; hint?: string; children: ReactNode; inline?: boolean }) {
  return (
    <div className={`vt-field${inline ? ' is-inline' : ''}`}>
      <div className="vt-field-label">{label}</div>
      <div className="vt-field-control">{children}</div>
      {hint && <div className="vt-field-hint">{hint}</div>}
    </div>
  );
}

export function VtSelect<T extends string>({ label, value, options, onChange, hint, disabled }: {
  label?: string; value: T; options: { value: T; label: string; disabled?: boolean }[]; onChange: (v: T) => void; hint?: string; disabled?: boolean;
}) {
  const select = (
    <select className="vt-select" value={value} onChange={(e) => onChange(e.target.value as T)} disabled={disabled}>
      {options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
    </select>
  );
  if (!label) return select;
  return <VtField label={label} hint={hint}>{select}</VtField>;
}

export function VtRange({ label, value, min, max, step = 0.01, onChange, suffix = '', hint, disabled }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; suffix?: string; hint?: string; disabled?: boolean;
}) {
  const shown = Math.abs(value) >= 100 ? Math.round(value) : Math.round(value * 100) / 100;
  return (
    <label className={`vt-range${disabled ? ' is-disabled' : ''}`}>
      <div className="vt-range-head">
        <span>{label}</span>
        <span className="vt-range-val mono">{shown}{suffix}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
      {hint && <span className="vt-field-hint">{hint}</span>}
    </label>
  );
}

export function VtColor({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="vt-color-field">
      <span>{label}</span>
      <span className="vt-color-wrap">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
        <span className="mono">{value}</span>
      </span>
    </label>
  );
}

export function VtText({ label, value, onChange, placeholder, hint, mono }: {
  label?: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: string; mono?: boolean;
}) {
  const input = (
    <input className={`input vt-text${mono ? ' mono' : ''}`} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
  );
  if (!label) return input;
  return <VtField label={label} hint={hint}>{input}</VtField>;
}

export function PosePreviewCanvas({ look, pose, width = 150, height = 140 }: { look: Look; pose: Pose2D; width?: number; height?: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (c) drawPosePreview(c, look, pose);
  }, [look, pose, pose.arms, pose.lean, pose.bodyY, pose.headTilt]);
  return <canvas ref={ref} width={width} height={height} className="vt-pose-canvas" />;
}

/** Live tracking graph: draws recent yaw, pitch, mouth open and body arm channels from real frames. */
export function TrackingGraph({ frameRef, active, height = 96 }: { frameRef: { current: TrackingFrame }; active: boolean; height?: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const histRef = useRef<{ yaw: number[]; pitch: number[]; mouth: number[]; arm: number[] }>({ yaw: [], pitch: [], mouth: [], arm: [] });
  useEffect(() => {
    let raf = 0;
    let lastPush = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const h = histRef.current;
      if (now - lastPush >= 33) {
        lastPush = now;
        const f = frameRef.current;
        const face = f.face?.detected ? f.face : null;
        h.yaw.push(face ? face.yaw : 0); h.pitch.push(face ? face.pitch : 0);
        h.mouth.push(face ? face.mouthOpen : 0);
        const arm = f.body?.detected ? (f.body.armL.raise + f.body.armR.raise) / 360 : f.hands.right ? f.hands.right.fingers[1] : 0;
        h.arm.push(arm);
        for (const k of Object.keys(h) as (keyof typeof h)[]) if (h[k].length > 140) h[k].shift();
      }
      const W = canvas.width, H = canvas.height;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#0c0d13'; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1;
      for (let gy = 1; gy < 4; gy++) { ctx.beginPath(); ctx.moveTo(0, (H * gy) / 4); ctx.lineTo(W, (H * gy) / 4); ctx.stroke(); }
      for (let gx = 1; gx < 6; gx++) { ctx.beginPath(); ctx.moveTo((W * gx) / 6, 0); ctx.lineTo((W * gx) / 6, H); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.stroke();
      const line = (arr: number[], color: string, map: (v: number) => number) => {
        if (arr.length < 2) return;
        ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = 1.6;
        arr.forEach((v, i) => {
          const x = (i / 139) * W, y = (1 - map(v)) * H;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();
      };
      line(h.yaw, '#ff3345', (v) => (v + 1) / 2);
      line(h.pitch, '#4f9dff', (v) => (v + 1) / 2);
      line(h.mouth, '#ffce4d', (v) => 0.08 + v * 0.84);
      line(h.arm, '#3ee08c', (v) => 0.08 + Math.max(0, Math.min(1, v)) * 0.84);
      if (!active) {
        ctx.fillStyle = 'rgba(6,7,11,0.68)'; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#8d92a8'; ctx.font = '12px ui-monospace, monospace'; ctx.textAlign = 'center';
        ctx.fillText('Tracking is off — start the camera to see live values', W / 2, H / 2 + 4);
      }
      ctx.textAlign = 'left'; ctx.font = '10px ui-monospace, monospace';
      ctx.fillStyle = '#ff3345'; ctx.fillText('yaw', 8, 13); ctx.fillStyle = '#4f9dff'; ctx.fillText('pitch', 40, 13);
      ctx.fillStyle = '#ffce4d'; ctx.fillText('mouth', 84, 13); ctx.fillStyle = '#3ee08c'; ctx.fillText('arm / finger', 132, 13);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [frameRef, active]);
  return <canvas ref={canvasRef} width={620} height={height} className="vt-graph-canvas" />;
}
