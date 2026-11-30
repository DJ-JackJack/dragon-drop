/**
 * The Dragon Drop mark and wordmark in the top bar. The mark is the person's own design (2026-11-30): a calligraphic D whose back is a gold dragon's eye with a
 * slit pupil, a gold drop about to fall from the underside of its bottom stroke (`public/mark.svg`, cream ink for the dark bar; made by tools/brand).
 */
export function Logo({ size = 28 }: { size?: number }) {
  return <img className="logo" src="/mark.svg" width={size} height={size} alt="" aria-hidden="true" />;
}

export function Brand() {
  return (
    <div className="brand" data-testid="brand">
      <Logo size={28} />
      <span className="wordmark">Dragon Drop</span>
    </div>
  );
}
