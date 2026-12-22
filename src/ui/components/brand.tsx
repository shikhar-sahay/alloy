/** The Alloy symbol without its tile: two facets of one shape. */
export function AlloySymbol({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d="M12 2 1 22h6l5-9.6z" fill="var(--text)" />
      <path d="m12 2 11 20h-6l-5-9.6z" fill="var(--text-3)" />
      <path d="M10.2 17.4h3.6l2.4 4.6H7.8z" fill="var(--accent)" />
    </svg>
  );
}

export function Brand() {
  return (
    <h1 className="brand">
      <AlloySymbol />
      Alloy
    </h1>
  );
}
