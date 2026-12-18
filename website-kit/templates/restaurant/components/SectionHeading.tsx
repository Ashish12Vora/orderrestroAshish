import { Reveal } from "./Reveal";

export default function SectionHeading({
  eyebrow,
  title,
  align = "left",
  tone = "dark",
  size = "lg",
  children,
}: {
  eyebrow?: string;
  title: React.ReactNode;
  align?: "left" | "center";
  tone?: "dark" | "light";
  size?: "lg" | "xl";
  children?: React.ReactNode;
}) {
  const alignClass = align === "center" ? "items-center text-center mx-auto" : "items-start text-left";
  const muted = tone === "light" ? "text-ivory/60" : "text-muted";
  const heading = tone === "light" ? "text-ivory" : "text-charcoal";
  const sizeClass =
    size === "xl"
      ? "text-[42px] leading-[1.05] sm:text-[56px] lg:text-[76px]"
      : "text-[34px] leading-[1.08] sm:text-[44px] lg:text-[58px]";

  return (
    <div className={`flex flex-col gap-5 ${alignClass}`}>
      {eyebrow && (
        <Reveal>
          <div className="flex items-center gap-3">
            {align === "center" && <span className="rule-orange" />}
            <span className={`text-[13px] font-semibold uppercase tracking-[0.28em] ${muted}`}>
              {eyebrow}
            </span>
            <span className="rule-orange" />
          </div>
        </Reveal>
      )}
      <Reveal delay={0.08}>
        <h2 className={`font-display font-medium text-balance ${sizeClass} ${heading}`}>{title}</h2>
      </Reveal>
      {children && (
        <Reveal delay={0.16}>
          <div className={`max-w-2xl text-[17px] leading-relaxed sm:text-lg ${tone === "light" ? "text-ivory/75" : "text-muted"}`}>
            {children}
          </div>
        </Reveal>
      )}
    </div>
  );
}
