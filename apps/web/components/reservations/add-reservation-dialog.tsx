"use client";

import { useI18n } from "@/lib/i18n/context";
import { useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCustomers, type Customer } from "@/hooks/use-customers";
import { useCreateReservation } from "@/hooks/use-reservations";
import type { RestaurantTable } from "@/hooks/use-tables";
import { ApiError } from "@/lib/api";

// Returning-guest suggestions for the booking phone field, mounted only
// once a debounced number exists so the customers query never fires for
// an empty search. Tap-to-pick only: partial numbers suggest, nothing
// auto-fills. Roles without customers.manage simply get no suggestions
// (the query errors silently) and keep typing free text.
function PhoneSuggestions({
  branchId,
  debouncedDigits,
  currentDigits,
  onPick,
}: {
  branchId: string | null;
  debouncedDigits: string;
  currentDigits: string;
  onPick: (customer: Customer) => void;
}) {
  const { data } = useCustomers(branchId, debouncedDigits);
  const suggestions = (data ?? [])
    .filter((c) => {
      const stored = (c.phone ?? "").replace(/\D/g, "");
      return stored !== "" && stored.includes(currentDigits);
    })
    .slice(0, 5);
  if (suggestions.length === 0) return null;
  return (
    <div className="flex flex-col gap-1" role="group" aria-live="polite">
      {suggestions.map((c) => (
        <button
          key={c.id}
          type="button"
          className="flex w-full flex-col items-start rounded-md border border-border bg-card px-2.5 py-1.5 text-left text-xs transition-colors hover:border-primary/50 hover:bg-secondary"
          onClick={() => onPick(c)}
        >
          <span className="font-medium text-foreground">{c.name ?? c.phone}</span>
          {c.phone && <span className="text-muted-foreground">{c.phone}</span>}
        </button>
      ))}
    </div>
  );
}

function defaultDateTimeLocal() {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  return d.toISOString().slice(0, 16);
}

export function AddReservationDialog({
  branchId,
  tables,
}: {
  branchId: string | null;
  tables: RestaurantTable[];
}) {
  const { t: translate } = useI18n();
  const [open, setOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [guestCount, setGuestCount] = useState("2");
  const [reservedAt, setReservedAt] = useState(defaultDateTimeLocal());
  const [tableId, setTableId] = useState("");
  const [specialRequests, setSpecialRequests] = useState("");

  const createReservation = useCreateReservation(branchId);

  // Debounced phone digits for the returning-guest suggestions; the
  // picked key hides them until the typed number changes again.
  const phoneDigits = phone.replace(/\D/g, "");
  const [debouncedPhone, setDebouncedPhone] = useState("");
  const [pickedGuestKey, setPickedGuestKey] = useState("");
  useEffect(() => {
    const t = setTimeout(
      () => setDebouncedPhone(phoneDigits.length >= 4 ? phoneDigits : ""),
      200,
    );
    return () => clearTimeout(t);
  }, [phoneDigits]);

  const reset = () => {
    setCustomerName("");
    setPhone("");
    setPickedGuestKey("");
    setGuestCount("2");
    setReservedAt(defaultDateTimeLocal());
    setTableId("");
    setSpecialRequests("");
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createReservation.mutate(
      {
        customerName,
        phone: phone || undefined,
        guestCount: Number(guestCount),
        reservedAt: new Date(reservedAt),
        durationMinutes: 90,
        tableId: tableId || undefined,
        specialRequests: specialRequests || undefined,
      },
      {
        onSuccess: () => {
          toast.success(translate("Reservation added for {customerName}", { customerName }));
          setOpen(false);
          reset();
        },
        onError: (err) =>
          toast.error(err instanceof ApiError ? err.message : translate("Could not add reservation")),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm">{translate("New reservation")}</Button>} />
      <DialogContent className="sm:max-w-md">
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{translate("New reservation")}</DialogTitle>
          </DialogHeader>

          <div className="flex flex-col gap-2">
            <Label htmlFor="r-name">{translate("Customer name")}</Label>
            <Input
              id="r-name"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              required
              autoFocus
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="r-phone">{translate("Phone")}</Label>
              <Input id="r-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
              {debouncedPhone.length >= 4 &&
                !pickedGuestKey.startsWith(`${phoneDigits}:`) && (
                  <PhoneSuggestions
                    branchId={branchId}
                    debouncedDigits={debouncedPhone}
                    currentDigits={phoneDigits}
                    onPick={(c) => {
                      if (c.name) setCustomerName(c.name);
                      if (c.phone) setPhone(c.phone);
                      setPickedGuestKey(`${phoneDigits}:${c.id}`);
                    }}
                  />
                )}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="r-guests">{translate("Guests")}</Label>
              <Input
                id="r-guests"
                type="number"
                min="1"
                value={guestCount}
                onChange={(e) => setGuestCount(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="r-when">{translate("Date & time")}</Label>
            <Input
              id="r-when"
              type="datetime-local"
              value={reservedAt}
              onChange={(e) => setReservedAt(e.target.value)}
              required
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label>{translate("Table (optional)")}</Label>
            <Select value={tableId} onValueChange={(v) => setTableId(v ?? "")}>
              <SelectTrigger>
                <SelectValue placeholder={translate("No table assigned yet")} />
              </SelectTrigger>
              <SelectContent>
                {tables.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name ?? translate("Table {number}", { number: t.number })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="r-notes">{translate("Special requests")}</Label>
            <Textarea
              id="r-notes"
              value={specialRequests}
              onChange={(e) => setSpecialRequests(e.target.value)}
              rows={2}
            />
          </div>

          <DialogFooter>
            <Button type="submit" disabled={createReservation.isPending}>
              {createReservation.isPending ? translate("Saving…") : translate("Save reservation")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
