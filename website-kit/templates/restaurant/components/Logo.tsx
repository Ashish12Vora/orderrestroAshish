/**
 * Placeholder wordmark. Replace with the restaurant's own logo:
 * drop the file in /public/brand and swap this component for an <Image>.
 * Colours follow the theme tokens, so it stays legible on the dark header.
 */
export default function Logo({ className = "h-9 lg:h-11" }: { className?: string }) {
  return (
    <svg viewBox="0 0 232 56" role="img" aria-label="Saffron Table" className={`w-auto ${className}`} fill="none">
      <circle cx="28" cy="28" r="22" stroke="#ff6a00" strokeWidth="3" />
      <path d="M28 14c4 5 8 8 8 14a8 8 0 0 1-16 0c0-6 4-9 8-14Z" fill="#ff6a00" />
      <path d="M17 42h22" stroke="#c6924a" strokeWidth="3" strokeLinecap="round" />
      <text x="62" y="35" fontFamily="var(--font-playfair), Georgia, serif" fontSize="26" fontWeight="700" fill="#ff6a00">
        Saffron
      </text>
      <text x="62" y="52" fontFamily="var(--font-inter), Arial, sans-serif" fontSize="11" letterSpacing="5" fill="#f7f2ea">
        TABLE
      </text>
    </svg>
  );
}
