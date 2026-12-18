"use client";

import { useI18n } from "@/lib/i18n/context";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { StatusNote, useStatusNote } from "@/components/ui/status-note";
import { useCustomers, type Customer } from "@/hooks/use-customers";
import { api, ApiError } from "@/lib/api";

const digitsOf = (raw: string | null | undefined) => (raw ?? "").replace(/\D/g, "");

// Merge a duplicate profile (same person created twice) into the profile
// being viewed. The survivor is always the current profile; the staffer
// picks the duplicate to fold into it. Candidates sharing the survivor's
// normalized phone are offered first.
export function MergeCustomerDialog({
  branchId,
  survivor,
  onClose,
}: {
  branchId: string | null;
  survivor: Customer;
  onClose: () => void;
}) {
  const { t: translate } = useI18n();
  const qc = useQueryClient();
  const { note, show, clear } = useStatusNote();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [duplicateId, setDuplicateId] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const { data } = useCustomers(branchId, debounced.length >= 2 ? debounced : "__none__");
  const survivorDigits = digitsOf(survivor.phone);
  const candidates = (data ?? [])
    .filter((c) => c.id !== survivor.id)
    .sort((a, b) => {
      const aSame = survivorDigits !== "" && digitsOf(a.phone) === survivorDigits ? 0 : 1;
      const bSame = survivorDigits !== "" && digitsOf(b.phone) === survivorDigits ? 0 : 1;
      return aSame - bSame;
    })
    .slice(0, 8);
  const duplicate = candidates.find((c) => c.id === duplicateId);

  const merge = useMutation({
    mutationFn: () =>
      api.post(`/customers/merge?branchId=${branchId}`, {
        survivorId: survivor.id,
        duplicateId,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["customers", branchId] });
      toast.success(translate("Profiles merged"));
      onClose();
    },
    onError: (e) =>
      show("error", e instanceof ApiError ? e.message : translate("Could not merge profiles")),
  });

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) {
          clear();
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{translate("Merge duplicate profile")}</DialogTitle>
          <DialogDescription>
            {translate(
              "Orders, loyalty points, wallet, gift cards and saved addresses move to this profile. The duplicate is retired (inactive) and this cannot be undone.",
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <Input
            placeholder={translate("Attach customer (name or phone)…")}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setDuplicateId("");
            }}
            aria-label={translate("Attach customer (name or phone)…")}
          />
          {debounced.length >= 2 && candidates.length > 0 && (
            <div className="flex flex-col gap-1" role="group" aria-live="polite">
              {candidates.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={duplicateId === c.id}
                  className={`flex w-full flex-col items-start rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors ${
                    duplicateId === c.id
                      ? "border-primary/60 bg-secondary"
                      : "border-border bg-card hover:border-primary/50 hover:bg-secondary"
                  }`}
                  onClick={() => setDuplicateId(c.id)}
                >
                  <span className="font-medium text-foreground">{c.name ?? translate("Unnamed")}</span>
                  <span className="text-muted-foreground">
                    {[c.phone, `${c.loyaltyPoints} pts`].filter(Boolean).join(" · ")}
                  </span>
                </button>
              ))}
            </div>
          )}
          <StatusNote note={note} onClear={clear} />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {translate("Cancel")}
          </Button>
          <Button
            type="button"
            disabled={!duplicate || merge.isPending}
            onClick={() => merge.mutate()}
          >
            {translate("Merge profiles")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
