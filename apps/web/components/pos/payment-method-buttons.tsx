"use client";

import {
  Banknote,
  Building2,
  CreditCard,
  Gift,
  Landmark,
  QrCode,
  Undo2,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/context";

const META: Record<string, { key: string; Icon: LucideIcon }> = {
  CASH: { key: "pos.method.cash", Icon: Banknote },
  CARD: { key: "pos.method.card", Icon: CreditCard },
  UPI: { key: "pos.method.upi", Icon: QrCode },
  WALLET: { key: "pos.method.wallet", Icon: Wallet },
  BANK_TRANSFER: { key: "pos.method.bank", Icon: Building2 },
  GIFT_CARD: { key: "pos.method.giftCard", Icon: Gift },
  STORE_CREDIT: { key: "pos.method.storeCredit", Icon: Undo2 },
  // IRIS is account-to-account instant payment, not a card — it gets its own
  // icon so the cashier can tell the two rails apart at a glance.
  IRIS: { key: "pos.method.iris", Icon: Landmark },
  OTHER: { key: "pos.method.other", Icon: Wallet },
};

// One-tap payment method picker (replaces the dropdowns): big icon buttons
// that are quick to hit on a touch screen and show every choice at once.
export function PaymentMethodButtons<T extends string>({
  methods,
  value,
  onChange,
  label,
}: {
  methods: readonly T[];
  value: T;
  onChange: (m: T) => void;
  label?: string;
}) {
  const { t } = useI18n();
  const groupLabel = label ?? t("pos.paymentMethod");
  return (
    <div
      className={cn("grid gap-2", methods.length > 4 ? "grid-cols-3" : "grid-cols-4")}
      role="radiogroup"
      aria-label={groupLabel}
    >
      {methods.map((m) => {
        const meta = META[m];
        const Icon = meta?.Icon ?? Wallet;
        const text = meta ? t(meta.key) : m;
        const active = value === m;
        return (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(m)}
            className={cn(
              "flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-xs font-medium transition-colors",
              active
                ? "border-primary bg-primary/10 text-foreground shadow-sm"
                : "border-border text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            <Icon className="h-[18px] w-[18px]" />
            {text}
          </button>
        );
      })}
    </div>
  );
}
