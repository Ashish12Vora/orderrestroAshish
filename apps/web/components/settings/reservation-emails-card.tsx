"use client";

import { useI18n } from "@/lib/i18n/context";
import { useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useUpdateBranchSettings, type BranchSettings } from "@/hooks/use-settings";

// Settings > Reservation emails. Guest confirmation/reminder emails are
// only sent when SMTP is configured on the server; these toggles decide
// per branch whether they go out at all, and how far ahead the staff +
// guest reminders start.
export function ReservationEmailsCard({
  branchId,
  branch,
}: {
  branchId: string | null;
  branch: BranchSettings;
}) {
  const { t } = useI18n();
  const update = useUpdateBranchSettings(branchId);
  const [lead, setLead] = useState(String(branch.reservationReminderLeadHours));

  const save = (dto: {
    reservationEmailsEnabled?: boolean;
    reservationRemindersEnabled?: boolean;
    reservationReminderLeadHours?: number;
  }) =>
    update.mutate(dto, {
      onSuccess: () => toast.success(t("Saved")),
      onError: (e) => toast.error(e instanceof Error ? e.message : t("Could not save")),
    });

  return (
    <Card className="flex flex-col gap-4 p-6">
      <div>
        <h2 className="text-[18px] font-medium text-foreground">{t("Reservation emails")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("Guests get a confirmation when they book and a reminder before they arrive, with a private link to cancel. Staff reminders use the same lead time.")}
        </p>
      </div>
      <div className="flex items-center justify-between rounded-xl border border-border/70 px-3.5 py-2.5">
        <Label htmlFor="res-emails" className="cursor-pointer font-medium">
          {t("Send guest emails")}
        </Label>
        <Switch
          id="res-emails"
          checked={branch.reservationEmailsEnabled}
          disabled={update.isPending}
          onCheckedChange={(v) => save({ reservationEmailsEnabled: v })}
        />
      </div>
      <div className="flex items-center justify-between rounded-xl border border-border/70 px-3.5 py-2.5">
        <Label htmlFor="res-reminders" className="cursor-pointer font-medium">
          {t("Reminders before arrival")}
        </Label>
        <Switch
          id="res-reminders"
          checked={branch.reservationRemindersEnabled}
          disabled={update.isPending}
          onCheckedChange={(v) => save({ reservationRemindersEnabled: v })}
        />
      </div>
      <div className="flex items-end gap-2">
        <div className="flex flex-1 flex-col gap-2">
          <Label htmlFor="res-lead">{t("Reminder lead time (hours)")}</Label>
          <Input
            id="res-lead"
            type="number"
            min="1"
            max="168"
            step="1"
            value={lead}
            onChange={(e) => setLead(e.target.value)}
            className="rounded-xl"
          />
        </div>
        <Button
          disabled={update.isPending || !(Number(lead) >= 1)}
          onClick={() => save({ reservationReminderLeadHours: Number(lead) })}
        >
          {t("Save")}
        </Button>
      </div>
    </Card>
  );
}
