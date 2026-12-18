import CTAButton from "./CTAButton";

/** "Book a Table" and "Order Online" buttons: both jump to the interactive sections of /menu, which call this site's /api/* routes. */
const ORDER_RESTRO_ACTIVE = true; // false = fall back to the contact form while OrderRestro is not connected yet

export default function OrderRestroCTA({
  intent = "book",
  variant = "primary",
  className = "",
}: {
  intent?: "book" | "order";
  variant?: "primary" | "secondary" | "ghost-light" | "ghost-dark";
  className?: string;
}) {
  const label = intent === "book" ? "Book a Table" : "Order Online";
  const href = ORDER_RESTRO_ACTIVE
    ? intent === "book"
      ? "/menu#reserve"
      : "/menu#order"
    : `/contact?enquiry=${intent === "book" ? "Dining Enquiry" : "Menu Enquiry"}`;

  return (
    <CTAButton href={href} variant={variant} className={className}>
      {label}
    </CTAButton>
  );
}
