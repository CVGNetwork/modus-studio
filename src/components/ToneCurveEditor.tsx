import { useRef, useState } from 'react';
import { buildCurveLut, normalizeFilters, type CurvePoint } from '../lib/photoFilters';

// Interactive tone curve: click the graph to add a point (up to 8), drag points
// to reshape the 256-entry lookup table, double-click an inner point to remove it.

const VB = 200;
const PAD = 12;
const SIZE = VB - PAD * 2;
const MAX_POINTS = 8;

const toX = (x: number) => PAD + x * SIZE;
const toY = (y: number) => VB - PAD - y * SIZE;
const round3 = (v: number) => Math.round(v * 1000) / 1000;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export default function ToneCurveEditor({
  points,
  onChange,
  disabled = false,
}: {
  points?: CurvePoint[];
  onChange: (pts: CurvePoint[]) => void;
  disabled?: boolean;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<number | null>(null);
  const [active, setActive] = useState<number | null>(null);

  const pts = normalizeFilters({ curve: points }).curve || [];
  const sorted = [...pts].sort((a, b) => a.x - b.x);
  const lut = buildCurveLut(sorted);
  const path = Array.from(lut)
    .map((y, i) => `${i === 0 ? 'M' : 'L'}${toX(i / 255).toFixed(2)} ${toY(y / 255).toFixed(2)}`)
    .join(' ');

  const rawPoint = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const vx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * VB;
    const vy = ((e.clientY - rect.top) / Math.max(1, rect.height)) * VB;
    return { vx, vy, x: clamp((vx - PAD) / SIZE, 0, 1), y: clamp((VB - PAD - vy) / SIZE, 0, 1) };
  };

  const hitPoint = (vx: number, vy: number): number => {
    let best = -1;
    let bestDist = 13;
    sorted.forEach((p, i) => {
      const d = Math.hypot(toX(p.x) - vx, toY(p.y) - vy);
      if (d <= bestDist) { best = i; bestDist = d; }
    });
    return best;
  };

  const commit = (next: CurvePoint[]) => {
    onChange(next.map((p) => ({ x: round3(p.x), y: round3(p.y) })));
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    const pos = rawPoint(e);
    const hit = hitPoint(pos.vx, pos.vy);
    if (hit >= 0) {
      dragRef.current = hit;
      setActive(hit);
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
      return;
    }
    if (sorted.length >= MAX_POINTS) return;
    const x = round3(pos.x);
    const y = round3(pos.y);
    if (sorted.some((p) => Math.abs(p.x - x) < 0.012)) return; // too close to an existing point
    const inserted: CurvePoint = { x, y };
    const next = [...sorted, inserted].sort((a, b) => a.x - b.x);
    const idx = next.indexOf(inserted);
    dragRef.current = idx;
    setActive(idx);
    commit(next);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragRef.current === null) return;
    const idx = dragRef.current;
    if (idx < 0 || idx >= sorted.length) return;
    const pos = rawPoint(e);
    const last = sorted.length - 1;
    let x = pos.x;
    if (idx === 0) x = 0;
    else if (idx === last) x = 1;
    else x = clamp(x, sorted[idx - 1].x + 0.02, sorted[idx + 1].x - 0.02);
    const next = sorted.map((p, i) => (i === idx ? { x, y: clamp(pos.y, 0, 1) } : { ...p }));
    commit(next);
  };

  const endDrag = (e: React.PointerEvent<SVGSVGElement>) => {
    dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
  };

  const onDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (disabled) return;
    const rect = svgRef.current!.getBoundingClientRect();
    const vx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * VB;
    const vy = ((e.clientY - rect.top) / Math.max(1, rect.height)) * VB;
    const hit = hitPoint(vx, vy);
    if (hit > 0 && hit < sorted.length - 1 && sorted.length > 2) {
      commit(sorted.filter((_, i) => i !== hit));
      setActive(null);
      dragRef.current = null;
    }
  };

  const activePt = active !== null ? sorted[active] : null;

  return (
    <div className="ph-curve-box">
      <svg
        ref={svgRef}
        className={`ph-curve-svg${disabled ? ' is-disabled' : ''}`}
        viewBox={`0 0 ${VB} ${VB}`}
        role="img"
        aria-label="Tone curve editor"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={onDoubleClick}
      >
        {[0.25, 0.5, 0.75].map((g) => (
          <g key={g}>
            <line x1={toX(g)} y1={PAD} x2={toX(g)} y2={VB - PAD} stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
            <line x1={PAD} y1={toY(g)} x2={VB - PAD} y2={toY(g)} stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
          </g>
        ))}
        <line x1={toX(0)} y1={toY(0)} x2={toX(1)} y2={toY(1)} stroke="rgba(255,255,255,0.16)" strokeWidth="1" strokeDasharray="3 4" />
        <rect x={PAD} y={PAD} width={SIZE} height={SIZE} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
        <path d={path} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {sorted.map((p, i) => (
          <circle
            key={i}
            cx={toX(p.x)}
            cy={toY(p.y)}
            r={active === i ? 6 : 4.5}
            fill={active === i ? 'var(--accent)' : '#0b0f0c'}
            stroke="var(--accent)"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      <div className="ph-curve-readout">
        <span>{activePt ? <>POINT {active! + 1}/{sorted.length} · IN <strong>{Math.round(activePt.x * 255)}</strong> → OUT <strong>{Math.round(activePt.y * 255)}</strong></> : sorted.length >= MAX_POINTS ? 'MAX 8 POINTS' : 'CLICK TO ADD · DRAG TO SHAPE'}</span>
        <span>256-step LUT</span>
      </div>
    </div>
  );
}
