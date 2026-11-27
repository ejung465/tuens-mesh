/** Tuens Mesh mark: a camera lens at the centre of a coverage mesh. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M16 3 L27 9 V20 L16 29 L5 20 V9 Z"
        stroke="hsl(142 71% 45%)"
        strokeWidth="1.6"
        strokeLinejoin="round"
        opacity="0.55"
      />
      <path
        d="M16 16 L27 9 M16 16 L5 9 M16 16 L16 29"
        stroke="hsl(142 71% 45%)"
        strokeWidth="1.2"
        opacity="0.4"
      />
      <circle
        cx="16"
        cy="16"
        r="5.5"
        stroke="hsl(142 71% 50%)"
        strokeWidth="2"
      />
      <circle cx="16" cy="16" r="2" fill="hsl(142 71% 50%)" />
    </svg>
  );
}
