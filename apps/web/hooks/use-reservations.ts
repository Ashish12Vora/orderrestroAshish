"use client";

import type {
  ApplyDepositDto,
  CreateReservationDto,
  DepositPaymentMethodDto,
  RecordDepositPaymentDto,
  RefundDepositDto,
  ReservationStatusDto,
} from "@nodedr-restaurant/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export type DepositStatus =
  | "NONE"
  | "REQUESTED"
  | "PARTIALLY_PAID"
  | "PAID"
  | "APPLIED"
  | "REFUNDED"
  | "CANCELLED";

export interface ReservationDepositPayment {
  id: string;
  kind: "PAYMENT" | "REFUND";
  amount: string;
  method: DepositPaymentMethodDto;
  reference: string | null;
  reason: string | null;
  createdAt: string;
}

export interface Reservation {
  id: string;
  customerName: string;
  phone: string | null;
  email: string | null;
  guestCount: number;
  reservedAt: string;
  durationMinutes: number;
  tableId: string | null;
  table: { id: string; number: string; name: string | null } | null;
  specialRequests: string | null;
  deposit: string | null;
  depositStatus: DepositStatus;
  depositAppliedOrderId: string | null;
  depositPayments: ReservationDepositPayment[];
  status: ReservationStatusDto;
  channel: "STAFF" | "ONLINE";
}

export function useReservations(branchId: string | null, date?: string) {
  return useQuery({
    queryKey: ["reservations", branchId, date],
    queryFn: () =>
      api.get<Reservation[]>(
        `/reservations?branchId=${branchId}${date ? `&date=${date}` : ""}`,
      ),
    enabled: !!branchId,
    refetchInterval: 30_000,
  });
}

export function useCreateReservation(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: CreateReservationDto) =>
      api.post(`/reservations?branchId=${branchId}`, dto),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["reservations", branchId] });
      queryClient.invalidateQueries({ queryKey: ["floors", branchId] });
    },
  });
}

function useDepositMutation<T>(
  branchId: string | null,
  path: (id: string) => string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & T) =>
      api.post(path(id) + `?branchId=${branchId}`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["reservations", branchId] });
    },
  });
}

export function useSetDeposit(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, amount }: { id: string; amount: number }) =>
      api.patch(`/reservations/${id}/deposit?branchId=${branchId}`, { amount }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["reservations", branchId] });
    },
  });
}

export function useRecordDepositPayment(branchId: string | null) {
  return useDepositMutation<RecordDepositPaymentDto>(branchId, (id) =>
    `/reservations/${id}/deposit/payments`,
  );
}

export function useRefundDeposit(branchId: string | null) {
  return useDepositMutation<RefundDepositDto>(branchId, (id) =>
    `/reservations/${id}/deposit/refunds`,
  );
}

export function useApplyDeposit(branchId: string | null) {
  return useDepositMutation<ApplyDepositDto>(branchId, (id) =>
    `/reservations/${id}/deposit/apply`,
  );
}

export function useUpdateReservationStatus(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: ReservationStatusDto }) =>
      api.patch(`/reservations/${id}/status?branchId=${branchId}`, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["reservations", branchId] });
      queryClient.invalidateQueries({ queryKey: ["floors", branchId] });
    },
  });
}
