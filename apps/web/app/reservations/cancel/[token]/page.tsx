"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { use } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";

interface PublicReservation {
  branchName: string;
  customerName: string;
  guestCount: number;
  reservedAt: string;
  status: string;
  canCancel: boolean;
}

// Public guest page behind the private link in the reservation
// confirmation/reminder email. The token in the URL is the only
// credential: this page can show this one booking and cancel it, nothing
// else. Cancelling needs an explicit confirm click, so opening the link
// (or a mail scanner fetching it) can never cancel by accident.
export default function CancelReservationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const { data, error, isLoading } = useQuery({
    queryKey: ["public-reservation", token],
    queryFn: () =>
      api.get<PublicReservation>(`/public/reservations/${encodeURIComponent(token)}`),
    retry: false,
  });
  const cancel = useMutation({
    mutationFn: () =>
      api.post<{ ok: true }>(`/public/reservations/${encodeURIComponent(token)}/cancel`),
    onSuccess: () => {
      setCancelled(true);
      void queryClient.invalidateQueries({ queryKey: ["public-reservation", token] });
    },
  });

  if (isLoading)
    return (
      <main className="mx-auto max-w-md p-6">
        <Skeleton className="h-64 rounded-2xl" />
      </main>
    );
  if (error || !data)
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-2 p-6 text-center">
        <p className="text-lg font-semibold text-foreground">Reservation not found</p>
        <p className="text-sm text-muted-foreground">
          {error instanceof ApiError && error.status === 404
            ? "We could not find this reservation. Please check the link in your email, or contact the restaurant."
            : "Please try again, or contact the restaurant."}
        </p>
      </main>
    );

  const when = new Date(data.reservedAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const done = cancelled || data.status === "CANCELLED";

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-5 p-5">
      <header>
        <p className="text-sm text-muted-foreground">{data.branchName}</p>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Your reservation</h1>
      </header>

      <section className="flex flex-col gap-2 rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
        <p className="text-sm text-foreground">
          <span className="text-muted-foreground">Name: </span>
          {data.customerName}
        </p>
        <p className="text-sm text-foreground">
          <span className="text-muted-foreground">Party: </span>
          {data.guestCount} guest(s)
        </p>
        <p className="text-sm text-foreground">
          <span className="text-muted-foreground">When: </span>
          {when}
        </p>
        <p className="text-sm text-foreground">
          <span className="text-muted-foreground">Status: </span>
          {data.status}
        </p>
      </section>

      {done ? (
        <p className="rounded-2xl bg-secondary/50 p-4 text-sm font-medium text-foreground" role="status">
          This reservation has been cancelled.
        </p>
      ) : data.canCancel ? (
        confirming ? (
          <section className="flex flex-col gap-3 rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
            <p className="text-sm text-foreground">Cancel this reservation? This cannot be undone online.</p>
            {cancel.isError && (
              <p className="text-sm text-destructive" role="alert">
                {cancel.error instanceof ApiError
                  ? cancel.error.message
                  : "Could not cancel. Please contact the restaurant."}
              </p>
            )}
            <div className="flex gap-2">
              <Button variant="destructive" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
                {cancel.isPending ? "Cancelling…" : "Yes, cancel"}
              </Button>
              <Button variant="outline" disabled={cancel.isPending} onClick={() => setConfirming(false)}>
                Keep my reservation
              </Button>
            </div>
          </section>
        ) : (
          <Button variant="outline" onClick={() => setConfirming(true)}>
            Cancel this reservation
          </Button>
        )
      ) : (
        <p className="text-sm text-muted-foreground" role="status">
          This reservation can no longer be changed online. Please contact the restaurant.
        </p>
      )}
    </main>
  );
}
