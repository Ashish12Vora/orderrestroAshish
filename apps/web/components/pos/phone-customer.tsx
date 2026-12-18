"use client";

import { useStaffFormat } from "@/hooks/use-staff-format";
import { useDues } from "@/hooks/use-dues";
import { useI18n } from "@/lib/i18n/context";
import { formatCustomerAddress } from "@nodedr-restaurant/types";
import { UserRound, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import {
  useCustomerByPhone,
  type Customer,
  type PhoneLookupCustomer,
} from "@/hooks/use-customers";
import { phoneDigits, phoneKey } from "@/lib/phone";

function toCustomer(l: PhoneLookupCustomer): Customer {
  return {
    id: l.id,
    name: l.name,
    phone: l.phone,
    email: l.email,
    address: null,
    pincode: null,
    status: l.status,
    birthday: null,
    anniversary: null,
    allergies: l.allergies,
    notes: null,
    loyaltyPoints: l.loyaltyPoints,
    walletBalance: String(l.walletBalance),
    createdAt: "",
  };
}

// Phone-first identification for the POS cart: as the cashier types a
// number, a unique returning customer is attached (chip with points,
// dues and allergies), saved addresses are offered for delivery, and the
// name auto-fills. Nothing is guessed — no match or an ambiguous number
// leaves staff typing freely, exactly like the free-text fields before.
export function PhoneCustomerLookup({
  branchId,
  phone,
  customer,
  onCustomerChange,
  onAutoFillName,
  nameValue,
  addressValue,
  pincodeValue,
  onFillPhone,
  onExplicitRemove,
  showAddresses = false,
  onPickAddress,
}: {
  branchId: string | null;
  phone: string;
  customer: Customer | null;
  onCustomerChange: (customer: Customer | null) => void;
  onAutoFillName?: (name: string) => void;
  /** Current name-field value, so auto-fill never overwrites typed text. */
  nameValue?: string;
  /** Current delivery-address text; a saved default fills it when empty. */
  addressValue?: string;
  /** Current pincode text, paired with addressValue for auto-fill undo. */
  pincodeValue?: string;
  /** Completes the typed partial number to the picked customer's stored
   *  number, so a suggestion tap finishes the phone field too. */
  onFillPhone?: (phone: string) => void;
  /** The cashier tapped ✕: report the dismissed digits so order creation
   *  can skip phone-based linking for this exact number. */
  onExplicitRemove?: (digits: string) => void;
  showAddresses?: boolean;
  onPickAddress?: (address: string, pincode: string) => void;
}) {
  const { t: translate } = useI18n();
  const fmt = useStaffFormat();
  const lookup = useCustomerByPhone(branchId, phone);
  const matches = lookup.data?.customers ?? [];
  const suggestions = lookup.data?.suggestions ?? [];
  const unique = matches.length === 1 ? matches[0] : null;
  const digits = phoneDigits(phone);
  const [dismissedKey, setDismissedKey] = useState("");
  const uniqueKey = unique ? `${digits}:${unique.id}` : "";
  const effectiveLookup = unique && dismissedKey !== uniqueKey ? unique : null;

  // Report the unique match (and its clearing) to the page exactly once per
  // phone+customer pair. The null initial sentinel makes the first run on
  // mount execute too, so a customer attached under another tab (this
  // component remounts per tab) is cleared when it does not match the
  // phone in this tab. The clearing check runs on every digits/customer
  // change independently of the report guard, so editing the number
  // after picking from the list also detaches.
  const reportedRef = useRef<string | null>(null);
  const autoFilledRef = useRef("");
  const autoFilledAddressRef = useRef<{ customerId: string; address: string; pincode: string } | null>(null);

  const autoAddressStillPresent = () => {
    const auto = autoFilledAddressRef.current;
    return !!auto && addressValue === auto.address && (pincodeValue ?? auto.pincode) === auto.pincode;
  };

  // On attach (auto or picked), fill the delivery address from the
  // customer's saved default when the field is still empty, so tapping
  // the customer is the only step between typing the number and a
  // complete delivery form. An address WE filled for the previous
  // customer counts as empty here; typed/picked text never does.
  const fillDefaultAddress = (c: PhoneLookupCustomer) => {
    if (!showAddresses || !onPickAddress) return;
    const previousAuto = autoFilledAddressRef.current;
    const isOtherAuto =
      !!previousAuto && previousAuto.customerId !== c.id && autoAddressStillPresent();
    if (addressValue && !isOtherAuto) return;
    const def = c.addresses.find((a) => a.isDefault) ?? c.addresses[0];
    if (!def) {
      if (isOtherAuto) {
        onPickAddress("", "");
        autoFilledAddressRef.current = null;
      }
      return;
    }
    const address = formatCustomerAddress(def);
    const pincode = def.pincode ?? "";
    onPickAddress(address, pincode);
    autoFilledAddressRef.current = { customerId: c.id, address, pincode };
  };
  // Undo our own name auto-fill (never text the cashier typed).
  const clearAutoFilledName = () => {
    if (nameValue && nameValue === autoFilledRef.current) {
      onAutoFillName?.("");
      autoFilledRef.current = "";
    }
  };
  // Undo our own address auto-fill on detach/switch the same way: the
  // previous customer's saved address must not linger as this order's
  // delivery address once that customer is gone.
  const clearAutoFilledAddress = () => {
    if (!showAddresses || !onPickAddress) return;
    if (autoAddressStillPresent()) onPickAddress("", "");
    autoFilledAddressRef.current = null;
  };
  useEffect(() => {
    if (effectiveLookup) {
      const key = `${digits}:${effectiveLookup.id}`;
      if (key === reportedRef.current) return;
      reportedRef.current = key;
      onCustomerChange(toCustomer(effectiveLookup));
      // Fill the name only when the field is empty or still holds the
      // name WE auto-filled for the previous match — never overwrite
      // something the cashier typed themselves.
      if (effectiveLookup.name && (!nameValue || nameValue === autoFilledRef.current)) {
        onAutoFillName?.(effectiveLookup.name);
        autoFilledRef.current = effectiveLookup.name;
      }
      fillDefaultAddress(effectiveLookup);
      return;
    }
    // Detach only once the typed number is long enough to carry an
    // identity of its own (key non-null) and it disagrees with the
    // attached customer — or the field was cleared entirely. A
    // still-partial number (key null) must not undo a pick made from
    // the suggestion list at 4-5 digits.
    const typedKeyNow = phoneKey(phone);
    if (
      customer &&
      (digits === "" || (typedKeyNow !== null && phoneKey(customer.phone) !== typedKeyNow))
    ) {
      reportedRef.current = "";
      clearAutoFilledName();
      clearAutoFilledAddress();
      onCustomerChange(null);
    }
    // onAutoFillName/onCustomerChange are parent-stable enough for this
    // once-per-match report; the ref guard keeps re-renders from re-firing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveLookup?.id, digits, customer?.id]);

  // Synchronous stale gate for a completed different number: hide the
  // previous customer's chip in the same render instead of flashing it
  // until the effect below clears the parent state.
  const typedKey = phoneKey(phone);
  const customerStale =
    !!customer &&
    typedKey !== null &&
    phoneDigits(phone).length >= 10 &&
    phoneKey(customer.phone) !== typedKey;
  const attached = customerStale
    ? effectiveLookup
      ? toCustomer(effectiveLookup)
      : null
    : (customer ?? (effectiveLookup ? toCustomer(effectiveLookup) : null));
  const attachedLookup = attached
    ? (matches.find((m) => m.id === attached.id) ?? (effectiveLookup?.id === attached.id ? effectiveLookup : null))
    : null;

  const duesFilters = useMemo(
    () => ({ status: "OUTSTANDING" as const, customerId: attached?.id ?? "", from: "", to: "" }),
    [attached?.id],
  );
  const dues = useDues(attached ? branchId : null, duesFilters, { staleTimeMs: 10_000 });
  const owed = attached
    ? (dues.data?.customers.find((c) => c.customerId === attached.id)?.owed ?? 0)
    : 0;

  // Tap-to-pick list: several exact matches, or prefix suggestions while
  // the number is still being typed. Picking one attaches that customer;
  // nothing here auto-attaches from a partial number.
  const pickList = matches.length > 1 ? matches : suggestions;
  if (!attached && pickList.length > 0) {
    return (
      <div className="flex flex-col gap-1" role="group" aria-live="polite" aria-label={translate("Multiple customers use this number")}>
        {matches.length > 1 && (
          <p className="text-xs text-muted-foreground">{translate("Multiple customers use this number")}</p>
        )}
        {pickList.map((m) => (
          <button
            key={m.id}
            type="button"
            className="flex w-full flex-col items-start rounded-md border border-border bg-card px-2.5 py-1.5 text-left text-xs transition-colors hover:border-primary/50 hover:bg-secondary"
            onClick={() => {
              onCustomerChange(toCustomer(m));
              if (m.name && (!nameValue || nameValue === autoFilledRef.current)) {
                onAutoFillName?.(m.name);
                autoFilledRef.current = m.name;
              }
              fillDefaultAddress(m);
              if (m.phone) onFillPhone?.(m.phone);
            }}
          >
            <span className="font-medium text-foreground">{m.name ?? translate("Unnamed")}</span>
            <span className="line-clamp-1 text-muted-foreground">
              {[
                m.phone,
                m.addresses[0] ? formatCustomerAddress(m.addresses[0]) : null,
                m.addresses[0]?.pincode,
                m.status === "INACTIVE" ? translate("Inactive") : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </button>
        ))}
      </div>
    );
  }

  if (!attached) return null;

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border px-3 py-2" role="group" aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <UserRound className="h-4 w-4 text-muted-foreground" aria-hidden />
          <span className="font-medium text-foreground">{attached.name ?? attached.phone}</span>
          <span className="text-xs text-muted-foreground">
            {translate("{loyaltyPoints} pts", { loyaltyPoints: attached.loyaltyPoints })}
          </span>
          {attached.status === "INACTIVE" && (
            <Badge variant="secondary" className="font-normal">
              {translate("Inactive")}
            </Badge>
          )}
          {owed > 0 && (
            <span className="text-xs font-medium text-destructive">
              {fmt.currency(owed)} {translate("Pending")}
            </span>
          )}
        </span>
        <button
          type="button"
          aria-label={translate("Remove")}
          className="text-muted-foreground hover:text-destructive"
          onClick={() => {
            setDismissedKey(`${digits}:${attached.id}`);
            reportedRef.current = "";
            clearAutoFilledName();
            clearAutoFilledAddress();
            onExplicitRemove?.(digits);
            onCustomerChange(null);
          }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {attached.allergies && <p className="line-clamp-2 text-xs text-muted-foreground">{attached.allergies}</p>}
      {showAddresses && attachedLookup && attachedLookup.addresses.length > 0 && (
        <div className="flex flex-col gap-1">
          {attachedLookup.addresses.map((a) => (
            <button
              key={a.id}
              type="button"
              title={formatCustomerAddress(a)}
              onClick={() => {
                // An explicitly picked saved address is the cashier's
                // choice, not our auto-fill: detach must not clear it.
                autoFilledAddressRef.current = null;
                onPickAddress?.(formatCustomerAddress(a), a.pincode ?? "");
              }}
              className="min-h-9 rounded-md border border-border bg-card px-2.5 py-1.5 text-left text-xs transition-colors hover:border-primary/50 hover:bg-secondary"
            >
              <span className="font-medium text-foreground">{a.label || translate("Address")}</span>
              {a.isDefault ? translate(" · default") : ""}
              <span className="line-clamp-2 [overflow-wrap:anywhere] text-muted-foreground">
                {formatCustomerAddress(a)}
                {a.pincode ? ` – ${a.pincode}` : ""}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
