"use client";

import { CheckCircle2, FlaskConical, RefreshCw, Smartphone, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  useCreateGatewayPayment,
  useRefreshGatewayPayment,
  useTerminalResult,
  useActiveGateway,
  type GatewayPaymentRow,
} from "@/hooks/use-payment-gateways";
import { ApiError } from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import { fromMinorUnits } from "@/lib/money-units";
import { useI18n } from "@/lib/i18n/context";

/**
 * Viva.com app-to-app sale: the server builds the vivapayclient:// deep link,
 * the POS device opens it and the Viva Terminal app on the SAME device takes
 * over (card present / IRIS QR). The outcome is decided only by the server:
 * what the cashier reports, or the callback URL the terminal app returns,
 * is stored but never books a bill — /refresh resolves the transaction
 * server-to-server against Viva's transaction API first.
 *
 * There is no reader SDK and no hosted page: checkoutUrl is null for this
 * provider, which is why this panel exists and renders instead of the
 * online-payment panel.
 */
export function VivaTerminalPayment({
  orderId,
  branchId,
  disabled,
  splitGroupId,
  equalShareCount,
  rail,
}: {
  orderId: string;
  branchId: string;
  disabled?: boolean;
  /** Charge only this split guest's share instead of the whole bill. */
  splitGroupId?: string;
  /** Equal "split between N guests": charge one of N outstanding shares. */
  equalShareCount?: number;
  /** CARD (default) or IRIS: the rail recorded on the intent. */
  rail?: "CARD" | "IRIS";
}) {
  const { t } = useI18n();
  const { data: active } = useActiveGateway();
  const create = useCreateGatewayPayment(branchId);
  const refresh = useRefreshGatewayPayment(branchId);
  const report = useTerminalResult(branchId);
  const [pay, setPay] = useState<GatewayPaymentRow | null>(null);
  const [deepLink, setDeepLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [callbackUrl, setCallbackUrl] = useState("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Server-side proof loop while waiting: poll /refresh so a finished sale
  // settles on its own, even if nobody pastes the callback URL.
  const settle = (id: string) => {
    refresh.mutate(id, {
      onSuccess: (r) => {
        setPay(r);
        if (r.status === "SUCCEEDED" || r.status === "FAILED" || r.status === "EXPIRED") {
          if (pollRef.current) {
            clearInterval(pollRef.current);
            pollRef.current = null;
          }
        }
      },
    });
  };

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  const startPolling = (id: string) => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(() => settle(id), 4000);
  };

  if (!active || active.provider !== "viva" || !branchId) return null;

  const start = () => {
    setError(null);
    create.mutate(
      { orderId, splitGroupId, equalShareCount, rail },
      {
        onSuccess: (r) => {
          setPay(r);
          // Not persisted server-side; this create response is its only carrier.
          const link = r.deepLink ?? null;
          setDeepLink(link);
          startPolling(r.id);
          // Hand the sale straight to the Viva Terminal app within the same
          // user-gesture context — mobile browsers only honor custom scheme
          // navigation triggered by a tap, never from a later timer/poll.
          if (link) {
            window.location.href = link;
          }
        },
        onError: (e) =>
          setError(e instanceof ApiError ? e.message : t("pos.online.createError")),
      },
    );
  };

  const submitCallback = () => {
    if (!pay || !callbackUrl.trim()) return;
    report.mutate(
      { id: pay.id, callbackUrl: callbackUrl.trim() },
      {
        onSuccess: (r) => setPay(r),
        onError: (e) =>
          setError(e instanceof ApiError ? e.message : t("pos.online.createError")),
      },
    );
  };

  const amount = pay ? formatCurrency(fromMinorUnits(pay.amountMinor, pay.currency), pay.currency) : "";
  const waiting = pay?.status === "CREATED";

  return (
    <section
      className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4"
      aria-label={t("pos.online.payWithAria", { provider: active.name })}
    >
      <div className="flex items-center gap-2 text-sm font-medium text-foreground">
        <Smartphone className="h-4 w-4" aria-hidden /> {t("pos.online.payWith", { provider: active.name })}
        {active.mode === "TEST" && (
          <span className="inline-flex items-center gap-1 rounded bg-warning/10 px-1.5 py-0.5 text-xs text-warning">
            <FlaskConical className="h-3 w-3" aria-hidden /> {t("pos.online.testMode")}
          </span>
        )}
      </div>

      {!pay || pay.status === "EXPIRED" || pay.status === "FAILED" ? (
        <>
          <p className="text-xs text-muted-foreground">{t("pos.viva.description")}</p>
          <Button type="button" variant="outline" disabled={disabled || create.isPending} onClick={start}>
            {create.isPending ? t("pos.online.creating") : t("pos.viva.start")}
          </Button>
        </>
      ) : null}

      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

      {pay && (
        <div className="flex flex-col items-center gap-1 rounded-lg border border-border p-3 text-sm">
          <span className="font-medium">{amount}</span>
          <span className="text-xs text-muted-foreground">
            {waiting ? t("pos.viva.waitingTerminal") : pay.status}
          </span>
        </div>
      )}

      {waiting && deepLink && (
        <div className="flex flex-col gap-2">
          <Button type="button" onClick={() => { window.location.href = deepLink; }}>
            {t("pos.viva.openTerminalApp")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("pos.viva.hintCallback")}</p>
          <div className="flex flex-col gap-1">
            <Label htmlFor="viva-callback" className="text-xs">{t("pos.viva.callbackLabel")}</Label>
            <Input
              id="viva-callback"
              value={callbackUrl}
              onChange={(e) => setCallbackUrl(e.target.value)}
              placeholder="instoreapp://result?status=success&…"
              className="font-mono text-xs"
            />
          </div>
          <Button type="button" variant="secondary" disabled={!callbackUrl.trim() || report.isPending} onClick={submitCallback}>
            {report.isPending ? t("pos.viva.checking") : t("pos.viva.submitCallback")}
          </Button>
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <RefreshCw className="h-3 w-3 animate-spin" aria-hidden /> {t("pos.viva.autoRefresh")}
          </div>
        </div>
      )}

      {pay?.status === "SUCCEEDED" && (
        <div className="flex items-center justify-center gap-2 text-sm text-success">
          <CheckCircle2 className="h-4 w-4" aria-hidden /> {t("pos.viva.paid")}
        </div>
      )}
      {(pay?.status === "FAILED" || pay?.status === "EXPIRED") && (
        <div className="flex items-center justify-center gap-2 text-sm text-destructive">
          <XCircle className="h-4 w-4" aria-hidden /> {t("pos.viva.failed")}
        </div>
      )}
    </section>
  );
}
