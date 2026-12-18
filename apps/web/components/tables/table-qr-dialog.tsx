"use client";

import { useRef } from "react";
import { useI18n } from "@/lib/i18n/context";
import { QRCodeCanvas, QRCodeSVG } from "qrcode.react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useRotateQrToken, type RestaurantTable } from "@/hooks/use-tables";
import { ApiError } from "@/lib/api";

// Resolution used for the exported PNG — big enough for table tents and print.
const EXPORT_PX = 1024;

export function TableQrDialog({
  table,
  branchId,
  open,
  onOpenChange,
}: {
  table: RestaurantTable;
  branchId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const rotate = useRotateQrToken(branchId);
  const exportRef = useRef<HTMLDivElement>(null);

  const orderUrl =
    table.qrToken && typeof window !== "undefined"
      ? `${window.location.origin}/order/${table.qrToken}`
      : null;

  const label = table.name ?? t("Table {number}", { number: table.number });

  const downloadPng = () => {
    const source = exportRef.current?.querySelector("canvas");
    if (!source || !orderUrl) return;

    try {
      const qrSize = source.width || EXPORT_PX;
      const padding = Math.round(qrSize * 0.06);
      const labelHeight = Math.round(qrSize * 0.16);
      const width = qrSize + padding * 2;
      const height = qrSize + padding * 2 + labelHeight;

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is not supported");

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(source, padding, padding, qrSize, qrSize);

      ctx.fillStyle = "#111111";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `600 ${Math.round(qrSize * 0.085)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      ctx.fillText(label, width / 2, padding + qrSize + labelHeight / 2, width - padding * 2);

      const link = document.createElement("a");
      link.href = canvas.toDataURL("image/png");
      link.download = `Table-${table.number}-QR.png`;
      document.body.append(link);
      link.click();
      link.remove();
    } catch {
      toast.error(t("Could not download QR code"));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{label} {t("— QR code")}</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4 py-2">
          {orderUrl ? (
            <>
              <div className="rounded-2xl border border-border bg-white p-4">
                <QRCodeSVG value={orderUrl} size={200} />
              </div>
              <p className="max-w-xs text-center text-xs text-muted-foreground break-all">
                {orderUrl}
              </p>
              {/* Off-screen high-resolution copy used for the PNG export. */}
              <div ref={exportRef} className="hidden" aria-hidden>
                <QRCodeCanvas value={orderUrl} size={EXPORT_PX} marginSize={4} />
              </div>
            </>
          ) : (
            <p className="py-8 text-sm text-muted-foreground">
              {t("No QR code yet — generate one below.")}
            </p>
          )}

          <div className="flex flex-wrap justify-center gap-2">
            {orderUrl && (
              <>
                <Button variant="outline" onClick={() => window.print()}>
                  {t("Print")}
                </Button>
                <Button variant="outline" onClick={downloadPng}>
                  {t("Download PNG")}
                </Button>
              </>
            )}
            <Button
              variant={orderUrl ? "outline" : "default"}
              disabled={rotate.isPending}
              onClick={() =>
                rotate.mutate(table.id, {
                  onError: (err) =>
                    toast.error(err instanceof ApiError ? err.message : t("Could not generate QR code")),
                })
              }
            >
              {orderUrl ? t("Generate new code") : t("Generate QR code")}
            </Button>
          </div>
          {orderUrl && (
            <p className="text-center text-xs text-muted-foreground">
              {t("Generating a new code invalidates this one — reprint any table tents using it.")}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
