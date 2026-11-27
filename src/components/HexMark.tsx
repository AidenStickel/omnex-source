/** Outline hexagon mark used by the Aurora, Bento and Synthwave layouts. */
export function HexMark({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <svg className={"hexmark " + className} width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <path d="M16 3.5 26.8 9.75v12.5L16 28.5 5.2 22.25V9.75z" fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}
