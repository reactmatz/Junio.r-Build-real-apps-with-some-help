/** Junio.r wordmark — the "o" is an open ( ), so the name reads like a function call. Drawn as vectors, not a font. */
export function Wordmark({ height = 22, className = "" }: { height?: number; className?: string }) {
  return (
    <svg viewBox="4 80 414 104" height={height} className={className} role="img" aria-label="Junio.r">
      <path
        fill="none"
        stroke="var(--color-fg)"
        strokeWidth="16"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M60 94 V148 A20 20 0 0 1 20 148 M92 124 V146 A22 22 0 0 0 136 146 V124 M136 124 V168 M164 168 V146 A22 22 0 0 1 208 146 V168 M164 124 V168 M236 124 V168 M384 124 V168 M384 150 A26 26 0 0 1 410 124"
      />
      <circle cx="236" cy="96" r="9" fill="var(--color-fg)" />
      <path fill="none" stroke="var(--color-fg)" strokeWidth="15" strokeLinecap="round" d="M284 121 A25 25 0 0 0 284 171 M308 121 A25 25 0 0 1 308 171" />
      <circle cx="356" cy="168" r="9" fill="var(--color-violet)" />
    </svg>
  );
}
