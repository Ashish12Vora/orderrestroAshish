"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export type MydataEnvironment = "TEST" | "PRODUCTION";
export type MydataStatus = "PENDING" | "ACCEPTED" | "REJECTED" | "ERROR" | "CANCELLED";

export interface MydataSettings {
  enabled: boolean;
  environment: MydataEnvironment;
  aadeUserId: string;
  hasSubscriptionKey: boolean;
  seriesPrefix: string;
  nextNumber: number;
  establishment: number;
  vatCategories: Record<string, number>;
  problems: string[];
  counts: Record<string, number>;
  status: "implemented-not-certified";
}

export interface MydataRecordRow {
  id: string;
  invoiceType: string;
  series: string;
  number: number;
  issueDate: string;
  totalCents: number;
  taxTotalCents: number;
  currency: string;
  status: MydataStatus;
  attempts: number;
  mark: string | null;
  qrUrl: string | null;
  errorCode: string | null;
  errorText: string | null;
  submittedAt: string | null;
  environment: MydataEnvironment;
}

export interface MydataSaveInput {
  enabled: boolean;
  environment: MydataEnvironment;
  aadeUserId: string;
  /** Left empty keeps the key already stored. */
  subscriptionKey?: string;
  seriesPrefix: string;
  establishment: number;
  vatCategories: Record<string, number>;
}

const q = (branchId: string) => `branchId=${encodeURIComponent(branchId)}`;

export function useMydataSettings(branchId: string | null) {
  return useQuery({
    queryKey: ["mydata", "settings", branchId],
    queryFn: () => api.get<MydataSettings>(`/mydata/settings?${q(branchId!)}`),
    enabled: !!branchId,
  });
}

export function useMydataRecords(branchId: string | null) {
  return useQuery({
    queryKey: ["mydata", "records", branchId],
    queryFn: () => api.get<{ items: MydataRecordRow[]; total: number }>(`/mydata/records?${q(branchId!)}&take=50`),
    enabled: !!branchId,
    refetchInterval: 30_000,
  });
}

export function useMydataActions(branchId: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["mydata"] });
  return {
    save: useMutation({
      mutationFn: (dto: MydataSaveInput) => api.put<MydataSettings>(`/mydata/settings?${q(branchId)}`, dto),
      onSuccess: refresh,
    }),
    send: useMutation({
      mutationFn: () => api.post<{ sent: number }>(`/mydata/send?${q(branchId)}`),
      onSuccess: refresh,
    }),
  };
}
