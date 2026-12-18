import Link from "next/link";
import type { ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost-light" | "ghost-dark";

const base =
  "group inline-flex items-center gap-2.5 whitespace-nowrap min-h-12 px-7 py-3.5 text-[13px] font-semibold uppercase tracking-[0.14em] transition-all duration-300 ease-out";

const variants: Record<Variant, string> = {
  primary:
    "bg-orange text-white hover:bg-[#e55f00] hover:-translate-y-0.5 shadow-[0_10px_30px_-12px_rgba(255,106,0,0.6)]",
  secondary:
    "border border-charcoal/25 text-charcoal hover:border-orange hover:text-orange hover:-translate-y-0.5",
  "ghost-light":
    "border border-white/35 text-white hover:border-orange hover:bg-orange hover:-translate-y-0.5",
  "ghost-dark":
    "border border-ivory/25 text-ivory hover:border-orange hover:text-orange hover:-translate-y-0.5",
};

export default function CTAButton({
  href,
  children,
  variant = "primary",
  icon,
  className = "",
  external,
}: {
  href: string;
  children: ReactNode;
  variant?: Variant;
  icon?: ReactNode;
  className?: string;
  external?: boolean;
}) {
  const classes = `${base} ${variants[variant]} ${className}`;
  if (external) {
    return (
      <a href={href} className={classes} target="_blank" rel="noopener noreferrer">
        {children}
        {icon && (
          <span className="transition-transform duration-300 group-hover:translate-x-1">
            {icon}
          </span>
        )}
      </a>
    );
  }
  return (
    <Link href={href} className={classes}>
      {children}
      {icon && (
        <span className="transition-transform duration-300 group-hover:translate-x-1">
          {icon}
        </span>
      )}
    </Link>
  );
}
