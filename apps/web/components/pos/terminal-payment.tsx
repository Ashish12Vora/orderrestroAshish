"use client";

import { loadStripeTerminal, type Terminal } from "@stripe/terminal-js";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CreditCard, Loader2, Usb, XCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  useActiveGateway,
  useCardPresentClientSecret,
  useCardPresentConnectionToken,
  useCreateGatewayPayment,
  useRefreshGatewayPayment,
  type GatewayPaymentRow,
} from "@/hooks/use-payment-gateways";
import { ApiError } from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import { fromMinorUnits } from "@/lib/money-units";

type Phase = "idle" | "connecting" | "collecting" | "processing" | "paid" | "failed";

/** The SDK returns unions everywhere; these guards do the narrowing once. */
const asErr = (r: unknown): { error?: { message?: string } | null } | null =>
  typeof r === "object" && r !== null && "error" in r && (r as { error: unknown }).error != null
    ? (r as { error?: { message?: string } | null })
    : null;
const isErr = (r: unknown): boolean => asErr(r) !== null;
const errMsg = (r: unknown, fallback: string): string =>
  asErr(r)?.error?.message || fallback;
const hasReader = (r: unknown): r is { reader: { label?: string } } =>
  typeof r === "object" && r !== null && "reader" in r && r.reader != null;
const hasIntent = (r: unknown): r is { paymentIntent: unknown } =>
  typeof r === "object" && r !== null && "paymentIntent" in r && r.paymentIntent != null;
const hasDiscovered = (r: unknown): r is { discoveredReaders: Array<{ label?: string }> } =>
  typeof r === "object" && r !== null && "discoveredReaders" in r;

// State held across the async SDK flow; refs survive re-renders and the
// terminal instance must not be recreated mid-transaction.
type TerminalFlow = {
  pay: GatewayPaymentRow;
  clientSecret: string;
  intentRef: Parameters<Terminal["processPayment"]>[0] | null;
};

/**
 * In-person card payment on a Stripe reader. The server creates the
 * PaymentIntent (see stripe-terminal.adapter.ts); this component connects the
 * reader with a one-time connection token, collects the card and processes
 * the payment in the browser SDK. What settles the bill is decided ONLY by
 * the server: after processPayment returns we re-read the payment through
 * /refresh, which fetches the outcome from Stripe with the merchant secret —
 * never from what this browser reports.
 *
 * In TEST mode the SDK's built-in simulated reader answers, so the whole flow
 * can be exercised without hardware. In LIVE mode the same code runs against
 * a physical internet reader (e.g. WisePOS E) on the same network.
 */
export function TerminalPayment({
  orderId,
  branchId,
  disabled,
  splitGroupId,
  equalShareCount,
  rail,
  onCreated,
}: {
  orderId: string;
  branchId: string;
  disabled?: boolean;
  /** Charge only this split guest's share instead of the whole bill. */
  splitGroupId?: string;
  /** Equal "split between N guests": charge one of N outstanding shares. */
  equalShareCount?: number;
  /** CARD (default) or IRIS: the rail recorded on the intent and booked by the settle path. */
  rail?: "CARD" | "IRIS";
  /** Fires once with the server-created payment row; optional. */
  onCreated?: (pay: GatewayPaymentRow) => void;
}) {
  const { data: active } = useActiveGateway();
  const create = useCreateGatewayPayment(branchId);
  const refresh = useRefreshGatewayPayment(branchId);
  const token = useCardPresentConnectionToken();
  const resecret = useCardPresentClientSecret(branchId);
  const qc = useQueryClient();

  const [phase, setPhase] = useState<Phase>("idle");
  const [pay, setPay] = useState<GatewayPaymentRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connectErr, setConnectErr] = useState<string | null>(null);
  const [readerLabel, setReaderLabel] = useState<string | null>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const flowRef = useRef<TerminalFlow | null>(null);
  // Render-ready mirror of flowRef.current != null: the retry button is only
  // shown when a reader session exists, but the rules forbid reading a ref
  // during render — event handlers keep using flowRef.current directly.
  const [hasFlow, setHasFlow] = useState(false);

  useEffect(() => {
    return () => {
      void terminalRef.current?.disconnectReader().catch(() => undefined);
      terminalRef.current = null;
    };
  }, []);

  const settle = useCallback(
    (id: string) => {
      refresh.mutate(id, {
        onSuccess: (r) => {
          setPay(r);
          if (r.status === "SUCCEEDED") {
            setPhase("paid");
            void qc.invalidateQueries();
          } else if (r.status === "EXPIRED" || r.status === "FAILED") {
            setPhase("failed");
            setError(r.note ?? null);
          } else {
            setPhase("processing");
          }
        },
        onError: () => setPhase("processing"),
      });
    },
    [refresh, qc],
  );

  // Server-side proof loop: whatever the browser SDK says, the bill only
  // moves when the server's own Stripe lookup (or webhook) reports success.
  useEffect(() => {
    if (phase !== "processing" || !pay) return;
    const t = setInterval(() => settle(pay.id), 4000);
    return () => clearInterval(t);
  }, [phase, pay?.id, settle]);

  if (!active || active.provider !== "stripe-terminal" || !branchId) return null;

  const connect = async (): Promise<Terminal> => {
    const lib = await loadStripeTerminal();
    if (!lib) throw new Error("Stripe Terminal SDK did not load");
    const t = lib.create({
      onFetchConnectionToken: async () => {
        const r = await token.mutateAsync();
        return r.secret;
      },
      onUnexpectedReaderDisconnect: () => {
        setReaderLabel(null);
        if (flowRef.current) {
          setPhase("collecting");
        }
      },
    });
    const sim = active.mode === "TEST";
    const discovered = await t.discoverReaders({ simulated: sim });
    if (isErr(discovered)) {
      throw new Error(errMsg(discovered, "Reader discovery failed"));
    }
    if (!hasDiscovered(discovered) || discovered.discoveredReaders.length === 0) {
      throw new Error("No reader found on this network");
    }
    const reader = discovered.discoveredReaders[0];
    const connected = await t.connectReader(reader as Parameters<Terminal["connectReader"]>[0]);
    if (isErr(connected) || !hasReader(connected)) {
      throw new Error(errMsg(connected, "Could not connect the reader"));
    }
    terminalRef.current = t;
    setReaderLabel(connected.reader.label ?? "reader");
    return t;
  };

  const start = async () => {
    setError(null);
    setConnectErr(null);
    setPhase("connecting");
    try {
      const created = await create.mutateAsync({ orderId, splitGroupId, equalShareCount, rail });
      setPay(created);
      onCreated?.(created);
      // A reused attempt (double-tap on the charge button) returns no client
      // secret on create; fetch it from the payment row instead of failing.
      const clientSecret =
        created.clientSecret ??
        (await resecret.mutateAsync(created.id)).clientSecret;
      if (!clientSecret) {
        throw new Error("The payment was created without a reader session");
      }
      const t = terminalRef.current ?? (await connect());
      flowRef.current = {
        pay: created,
        clientSecret,
        intentRef: null,
      };
      setHasFlow(true);
      setPhase("collecting");
      const collected = await t.collectPaymentMethod(clientSecret);
      if (isErr(collected) || !hasIntent(collected)) {
        throw new Error(errMsg(collected, "Card collection failed"));
      }
      flowRef.current.intentRef = collected.paymentIntent as TerminalFlow["intentRef"];
      setPhase("processing");
      const processed = await t.processPayment(collected.paymentIntent as never);
      if (isErr(processed)) {
        // A declined card leaves the same PaymentIntent reusable; the cashier
        // can retry without creating a second charge.
        throw new Error(errMsg(processed, "The card was not authorized"));
      }
      // Never settle on the browser's word: let the server confirm with Stripe.
      settle(created.id);
    } catch (e) {
      setPhase("failed");
      setError(e instanceof ApiError ? e.message : (e as Error).message);
    }
  };

  const retryCollect = async () => {
    // Declined card or transient error: same PaymentIntent, not a new charge.
    const t = terminalRef.current;
    const f = flowRef.current;
    if (!t || !f || !f.clientSecret) return;
    setError(null);
    setPhase("collecting");
    try {
      const collected = await t.collectPaymentMethod(f.clientSecret);
      if (isErr(collected) || !hasIntent(collected)) {
        throw new Error(errMsg(collected, "Card collection failed"));
      }
      f.intentRef = collected.paymentIntent as TerminalFlow["intentRef"];
      setPhase("processing");
      const processed = await t.processPayment(collected.paymentIntent as never);
      if (isErr(processed)) {
        throw new Error(errMsg(processed, "The card was not authorized"));
      }
      settle(f.pay.id);
    } catch (e) {
      setPhase("failed");
      setError(e instanceof ApiError ? e.message : (e as Error).message);
    }
  };

  const dismiss = async () => {
    // Back to "no payment": the CREATED attempt stays reusable server-side,
    // so the next tap reuses it instead of creating a second intent.
    setPhase("idle");
    setError(null);
    flowRef.current = null;
    setHasFlow(false);
  };

  const amount = pay
    ? formatCurrency(fromMinorUnits(pay.amountMinor, pay.currency), pay.currency)
    : "";

  const busy = phase === "connecting" || phase === "collecting" || phase === "processing";

  return (
    <section
      className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4"
      aria-label="Card terminal payment"
    >
      <div className="flex items-center gap-2 text-sm font-medium text-foreground">
        <CreditCard className="h-4 w-4" aria-hidden /> Card on terminal
        {active.mode === "TEST" && (
          <span className="rounded bg-warning/10 px-1.5 py-0.5 text-xs text-warning">
            simulated reader
          </span>
        )}
      </div>

      {phase === "idle" || phase === "failed" ? (
        <Button
          type="button"
          variant="outline"
          disabled={disabled || busy}
          onClick={() => void start()}
        >
          <Usb className="mr-1.5 h-4 w-4" aria-hidden />
          {pay?.status === "CREATED" && phase === "failed"
            ? `Retry card ${amount}`
            : `Charge card ${amount}`}
        </Button>
      ) : null}

      {phase === "connecting" && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Connecting to reader…
        </p>
      )}
      {phase === "collecting" && (
        <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
          Waiting for card{readerLabel ? ` on ${readerLabel}` : ""}…
        </p>
      )}
      {phase === "processing" && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status" aria-live="polite">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Authorizing card…
        </p>
      )}

      {phase === "paid" && (
        <p className="flex items-start gap-2 rounded-lg bg-success/10 px-3 py-2 text-sm text-success" role="status">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {pay?.mode === "TEST"
            ? `Test payment accepted: ${amount}. No real money moved and the order was left unpaid.`
            : `Card payment accepted: ${amount}`}
        </p>
      )}

      {error && (
        <div className="flex flex-col gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          <span className="flex items-start gap-2">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {error}
          </span>
          {hasFlow && phase === "failed" && (
            <Button type="button" size="sm" variant="outline" onClick={() => void retryCollect()}>
              Try again on the reader
            </Button>
          )}
        </div>
      )}

      {phase !== "idle" && phase !== "paid" && phase !== "failed" && (
        <Button type="button" size="sm" variant="ghost" onClick={() => void dismiss()}>
          Cancel
        </Button>
      )}
    </section>
  );
}
