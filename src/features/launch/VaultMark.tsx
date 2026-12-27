// The stepped V in the archive masthead, in a 14 × 14 coordinate system.
export function VaultMark({ transform }: { transform?: string }) {
  return (
    <path
      transform={transform}
      d="M0 1h3v3h2v3h1v3h2V7h1V4h2V1h3v4h-2v3h-2v3H9v2H5v-2H4V8H2V5H0Z M6 2h2v3H6Z"
    />
  );
}
