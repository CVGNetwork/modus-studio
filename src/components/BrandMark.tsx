/**
 * MODUS face mark: the white and red graffiti face logo.
 * Used in the top command deck, mobile drawer, pop-out bar and loading splash.
 */
export function BrandMark({ size = 42, className = '' }: { size?: number; className?: string }) {
  return (
    <img
      className={`brand-face ${className}`.trim()}
      src="/modus-face.png"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      decoding="async"
    />
  );
}
