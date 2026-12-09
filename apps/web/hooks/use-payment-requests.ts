"use client";

import { useEffect, useState } from "react";
import { io } from "socket.io-client";
import { resolveWsUrl } from "@/lib/ws-url";

export interface PaymentRequestNotice {
  orderId: string;
  orderNumber?: string;
  tableId: string;
  tableNumber?: number;
  tableName: string;
  method: "CASH" | "CARD" | "MPESA";
  totalAmount?: number;
}

// A guest tapped "Request bill" on the table QR and chose cash, card or M-Pesa.
// Pushed into the branch room (see PublicMenuService.requestPayment) so the
// cashier's till can say which table to walk to and how they will pay. Cash and
// card are only a notice; M-Pesa also started an STK push, but the payment
// itself is settled by the gateway, never by this banner.
//
// Its own socket, like use-kds-sound: the shared useRealtime only invalidates
// query caches, and this notice has no query behind it.
export function usePaymentRequests(branchId: string | null) {
  const [latest, setLatest] = useState<PaymentRequestNotice | null>(null);

  useEffect(() => {
    if (!branchId) return;

    const socket = io(resolveWsUrl(), { query: { branchId }, withCredentials: true });
    const onRequested = (payload: PaymentRequestNotice | undefined) => {
      // Only a well-formed request with a table (the thing the cashier acts on).
      if (payload?.orderId && payload.tableName) setLatest(payload);
    };
    socket.on("payment.requested", onRequested);

    return () => {
      socket.disconnect();
    };
  }, [branchId]);

  return { latest, dismiss: () => setLatest(null) };
}
