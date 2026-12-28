// Fixed print of the final rails. Independent from launch timing and SVG IDs.
export function ArchiveWordmark() {
  return (
    <span className="archive-wordmark">
      <span className="sr-only">VAULT</span>
      <svg
        aria-hidden="true"
        viewBox="0 0 358 100"
        fill="none"
        stroke="currentColor"
        strokeWidth="9.8"
        strokeLinejoin="round"
      >
        <path d="M4 -3 32 86 Q43 106 54 86 L82 -3 M16 -3 43 79 70 -3 M69 103 97 14 Q108 -6 119 14 L147 103 M81 103 108 21 135 103 M92 80H125 M88 92H129 M151 -3 V63 Q151 95 186 95 T221 63 V-3 M163 -3 V63 Q163 83 186 83 T209 63 V-3 M236 -3 V68 Q236 95 263 95 H299 M248 -3 V68 Q248 83 263 83 H299 M276 5H358 M276 17 H311 V103 M358 17 H323 V103" />
      </svg>
    </span>
  );
}
