"use client";

import { ChefHat } from "lucide-react";
import { useState } from "react";
import { SettingsTabs } from "@/components/settings/settings-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QueryError } from "@/components/ui/query-error";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusNote, useNoteToast } from "@/components/ui/status-note";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useBranch } from "@/hooks/use-branch";
import { useCreateStation, useStations } from "@/hooks/use-menu";
import { ApiError } from "@/lib/api";
import { useI18n } from "@/lib/i18n/context";

// Same limit the menu CSV import uses for a station name.
const NAME_MAX = 60;
const PRINTER_MAX = 60;

export default function StationsPage() {
  const { t } = useI18n();
  const { branchId } = useBranch();
  const stations = useStations(branchId);

  return (
    <div className="flex flex-col gap-5">
      <SettingsTabs />
      <header className="flex flex-col gap-1">
        <h1 className="text-[24px] font-semibold text-foreground">{t("Kitchen stations")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("A kitchen ticket is split by station, so the grill, the bar and the main kitchen each see their own dishes. Assign dishes to a station on the Menu page. Cooks pick their station on the Kitchen Display.")}
        </p>
      </header>

      <Card className="flex flex-col gap-3 p-5">
        <h2 className="text-[18px] font-medium text-foreground">{t("Stations in this branch")}</h2>
        {stations.isError ? (
          <QueryError
            error={stations.error}
            what={t("the kitchen stations")}
            onRetry={() => void stations.refetch()}
            retrying={stations.isFetching}
          />
        ) : stations.isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : !stations.data || stations.data.length === 0 ? (
          <p className="rounded-lg bg-secondary/60 px-3 py-2 text-sm text-muted-foreground">
            {t("No stations yet. Add one below. Until then every order makes one kitchen ticket with no station.")}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  {t("Station name")}
                </TableHead>
                <TableHead className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  {t("Printer")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stations.data.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="text-sm font-medium text-foreground">
                    <span className="inline-flex items-center gap-2">
                      <ChefHat className="h-4 w-4 text-muted-foreground" aria-hidden />
                      {s.name}
                    </span>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {s.printerName ? (
                      <Badge variant="secondary" className="font-medium text-[11px] rounded-lg">
                        {s.printerName}
                      </Badge>
                    ) : (
                      t("Not set")
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <CreateStationCard branchId={branchId} existing={stations.data ?? []} />
    </div>
  );
}

function CreateStationCard({
  branchId,
  existing,
}: {
  branchId: string | null;
  existing: { name: string }[];
}) {
  const { t } = useI18n();
  const create = useCreateStation(branchId);
  const { note, clear, toast } = useNoteToast();
  const [name, setName] = useState("");
  const [printerName, setPrinterName] = useState("");

  const cleanName = name.trim();
  const duplicate =
    cleanName.length > 0 &&
    existing.some((s) => s.name.trim().toLowerCase() === cleanName.toLowerCase());
  const tooLong = printerName.trim().length > PRINTER_MAX;

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div>
        <h2 className="text-[18px] font-medium text-foreground">{t("Add a station")}</h2>
        <p className="text-xs text-muted-foreground">
          {t("Give it the name the kitchen uses, for example Grill, Bar or Main Kitchen.")}
        </p>
      </div>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!cleanName || duplicate) return;
          create.mutate(
            { name: cleanName, printerName: printerName.trim() || undefined },
            {
              onSuccess: () => {
                setName("");
                setPrinterName("");
                toast.success(t("Station {name} created", { name: cleanName }));
              },
              onError: (err) =>
                toast.error(err instanceof ApiError ? err.message : t("Could not create the station")),
            },
          );
        }}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="station-name">{t("Station name")}</Label>
            <Input
              id="station-name"
              value={name}
              onChange={(e) => setName(e.target.value.slice(0, NAME_MAX))}
              maxLength={NAME_MAX}
              placeholder={t("Grill")}
              autoComplete="off"
              required
              aria-invalid={duplicate}
            />
            {duplicate && (
              <p className="text-xs text-destructive" role="alert">
                {t("A station with this name already exists.")}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="station-printer">{t("Printer name (optional)")}</Label>
            <Input
              id="station-printer"
              value={printerName}
              onChange={(e) => setPrinterName(e.target.value.slice(0, PRINTER_MAX))}
              maxLength={PRINTER_MAX}
              autoComplete="off"
              aria-describedby="station-printer-help"
            />
          </div>
        </div>
        <p id="station-printer-help" className="text-xs text-muted-foreground">
          {t("The printer name is kept for reference. Kitchen tickets print on the branch printer set in Settings, not on a printer per station.")}
        </p>
        {tooLong && (
          <p className="text-xs text-destructive" role="alert">
            {t("The printer name is too long.")}
          </p>
        )}

        <StatusNote note={note} onClear={clear} />

        <Button
          type="submit"
          className="self-start"
          disabled={create.isPending || !cleanName || duplicate}
        >
          {create.isPending ? t("Creating…") : t("Create station")}
        </Button>
      </form>
    </Card>
  );
}
