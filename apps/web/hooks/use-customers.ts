"use client";

import type { CustomerAddressDto, CustomerDto } from "@nodedr-restaurant/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { phoneDigits } from "@/lib/phone";

export interface Customer {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  pincode?: string | null;
  status?: "ACTIVE" | "INACTIVE";
  birthday: string | null;
  anniversary: string | null;
  allergies: string | null;
  notes: string | null;
  marketingOptOut?: boolean;
  loyaltyPoints: number;
  walletBalance: string;
  createdAt: string;
}

export interface CustomerAddress {
  id: string;
  label: string | null;
  line1: string;
  street: string | null;
  landmark: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  instructions: string | null;
  isDefault: boolean;
}

export interface CustomerDetail extends Customer {
  addresses: CustomerAddress[];
  orders: { id: string; orderNumber: string; totalAmount: string; billedAt: string }[];
  giftCards: { id: string; code: string; balance: string; initialValue: string }[];
}

export function useCustomers(branchId: string | null, search?: string) {
  return useQuery({
    queryKey: ["customers", branchId, search],
    queryFn: () =>
      api.get<Customer[]>(`/customers?branchId=${branchId}${search ? `&search=${search}` : ""}`),
    enabled: !!branchId,
  });
}

export function useCustomer(branchId: string | null, id: string | null) {
  return useQuery({
    queryKey: ["customers", branchId, "detail", id],
    queryFn: () => api.get<CustomerDetail>(`/customers/${id}?branchId=${branchId}`),
    enabled: !!branchId && !!id,
  });
}

export function useCreateCustomer(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: CustomerDto) => api.post<Customer>(`/customers?branchId=${branchId}`, dto),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["customers", branchId] }),
  });
}

export function useUpdateCustomer(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: Partial<CustomerDto> }) =>
      api.patch<Customer>(`/customers/${id}?branchId=${branchId}`, dto),
    onSuccess: (_data, { id }) => {
      queryClient.invalidateQueries({ queryKey: ["customers", branchId] });
      queryClient.invalidateQueries({ queryKey: ["customers", branchId, "detail", id] });
    },
  });
}

export function useDeleteCustomer(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/customers/${id}?branchId=${branchId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["customers", branchId] }),
  });
}

export function useCustomerAddresses(branchId: string | null, customerId: string | null) {
  return useQuery({
    queryKey: ["customers", branchId, "addresses", customerId],
    queryFn: () => api.get<CustomerAddress[]>(`/customers/${customerId}/addresses?branchId=${branchId}`),
    enabled: !!branchId && !!customerId,
  });
}

function useAddressInvalidation(branchId: string | null, customerId: string) {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["customers", branchId, "addresses", customerId] });
    queryClient.invalidateQueries({ queryKey: ["customers", branchId, "detail", customerId] });
  };
}

export function useAddAddress(branchId: string | null, customerId: string) {
  const done = useAddressInvalidation(branchId, customerId);
  return useMutation({
    mutationFn: (dto: CustomerAddressDto) =>
      api.post<CustomerAddress>(`/customers/${customerId}/addresses?branchId=${branchId}`, dto),
    onSuccess: done,
  });
}

export function useUpdateAddress(branchId: string | null, customerId: string) {
  const done = useAddressInvalidation(branchId, customerId);
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: Partial<CustomerAddressDto> }) =>
      api.patch<CustomerAddress>(`/customers/${customerId}/addresses/${id}?branchId=${branchId}`, dto),
    onSuccess: done,
  });
}

export function useDeleteAddress(branchId: string | null, customerId: string) {
  const done = useAddressInvalidation(branchId, customerId);
  return useMutation({
    mutationFn: (id: string) => api.delete(`/customers/${customerId}/addresses/${id}?branchId=${branchId}`),
    onSuccess: done,
  });
}

export interface CustomerRewards {
  referralEnabled: boolean;
  code: string | null;
  points: number;
  pointValue: number;
  currency: string;
  balanceValue: number;
  sharerPoints: number;
  referredPoints: number;
  rewards: { points: number; discount: number }[];
  invited: number;
  rewarded: number;
  pointsFromReferrals: number;
  referredBy: "PENDING" | "REWARDED" | null;
  history: { delta: number; reason: string; createdAt: string }[];
}

/** One customer as returned by the by-phone till lookup (addresses inline). */
export interface PhoneLookupCustomer {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  loyaltyPoints: number;
  walletBalance: number;
  status: "ACTIVE" | "INACTIVE";
  allergies: string | null;
  addresses: CustomerAddress[];
}

export interface PhoneLookupResponse {
  /** Exact normalized matches for the full typed number. */
  customers: PhoneLookupCustomer[];
  /** Prefix suggestions while the number is still being typed. */
  suggestions: PhoneLookupCustomer[];
}

/**
 * Phone-first lookup for the POS: from 4 digits it returns prefix
 * suggestions (names/addresses to tap), and fires immediately once a
 * full 10-digit number is complete so a returning customer appears the
 * moment the last digit lands. Matching (normalized last-10-digits for
 * exact hits, phoneKey prefix for suggestions) happens server-side.
 */
export function useCustomerByPhone(branchId: string | null, phone: string) {
  const digits = phoneDigits(phone);
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(
      () => setDebounced(digits.length >= 4 ? digits : ""),
      digits.length >= 10 ? 0 : 200,
    );
    return () => clearTimeout(t);
  }, [digits]);
  const query = useQuery({
    queryKey: ["customers", branchId, "by-phone", debounced],
    queryFn: () =>
      api.get<PhoneLookupResponse>(
        `/customers/by-phone?branchId=${branchId}&phone=${encodeURIComponent(debounced)}`,
      ),
    enabled: !!branchId && debounced.length >= 4,
    // No keepPreviousData: while a new number is being typed the previous
    // number's matches must not linger and risk attaching the wrong person.
  });
  // During the debounce window `debounced` still holds the PREVIOUS number,
  // so its cached result must not be presented as the match for the digits
  // now in the field (a quick submit could otherwise attach the old
  // customer to a changed/blanked number). Only surface results once the
  // debounced digits are the current digits again.
  return {
    ...query,
    data: query.data && debounced === digits ? query.data : undefined,
  };
}

export function useCustomerRewards(branchId: string | null, id: string | null) {
  return useQuery({
    queryKey: ["customers", branchId, "rewards", id],
    queryFn: () => api.get<CustomerRewards>(`/customers/${id}/rewards?branchId=${branchId}`),
    enabled: !!branchId && !!id,
  });
}
