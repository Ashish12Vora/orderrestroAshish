"use client";

import type { MenuCategoryDto, MenuItemDto, MenuItemPauseDto } from "@nodedr-restaurant/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface MenuCategory {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  showOnWebsite: boolean;
  _count: { items: number };
}

export interface KitchenStation {
  id: string;
  name: string;
  printerName: string | null;
}

export interface Modifier {
  id: string;
  name: string;
  priceAdjustment: string;
  isDefault: boolean;
  sortOrder?: number;
}

export interface ModifierGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  isRequired: boolean;
  modifiers: Modifier[];
  /** Present on the group list: how many menu items use this group. */
  _count?: { menuItems: number };
}

export type SpiceLevel = "NONE" | "MILD" | "MEDIUM" | "HOT" | "EXTRA_HOT";

export const SPICE_LEVELS: { value: SpiceLevel; label: string }[] = [
  { value: "NONE", label: "None" },
  { value: "MILD", label: "Mild" },
  { value: "MEDIUM", label: "Medium" },
  { value: "HOT", label: "Hot" },
  { value: "EXTRA_HOT", label: "Extra hot" },
];

export interface MenuItem {
  id: string;
  categoryId: string;
  stationId: string | null;
  name: string;
  description: string | null;
  imageUrl: string | null;
  price: string;
  halfPrice: string | null;
  soldByWeight: boolean;
  weightPricePerKg: string | null;
  defaultCourseId: string | null;
  taxRatePercent: string;
  costPrice: string | null;
  isVeg: boolean;
  isVegan: boolean;
  isJain: boolean;
  isHalal: boolean;
  isGlutenFree: boolean;
  prepTimeMinutes: number | null;
  calories: number | null;
  spiceLevel: SpiceLevel;
  isActive: boolean;
  pausedUntil?: string | null;
  isCombo: boolean;
  comboMinSelect: number;
  comboMaxSelect: number;
  barcode: string | null;
  sku: string | null;
  stockIngredient: { sku: string | null } | null;
  category: { id: string; name: string };
  station: { id: string; name: string } | null;
  modifierGroups: { modifierGroup: ModifierGroup }[];
}

export function useCategories(branchId: string | null) {
  return useQuery({
    queryKey: ["menu", "categories", branchId],
    queryFn: () => api.get<MenuCategory[]>(`/menu/categories?branchId=${branchId}`),
    enabled: !!branchId,
  });
}

export function useStations(branchId: string | null) {
  return useQuery({
    queryKey: ["menu", "stations", branchId],
    queryFn: () => api.get<KitchenStation[]>(`/menu/stations?branchId=${branchId}`),
    enabled: !!branchId,
  });
}

/** Adds a station to the branch. The KDS station chips pick it up on their next load. */
export function useCreateStation(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: { name: string; printerName?: string }) =>
      api.post<KitchenStation>(`/menu/stations?branchId=${branchId}`, dto),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["menu", "stations", branchId] });
      queryClient.invalidateQueries({ queryKey: ["kds", "stations", branchId] });
    },
  });
}

export function useMenuItems(branchId: string | null, categoryId?: string) {
  return useQuery({
    queryKey: ["menu", "items", branchId, categoryId],
    queryFn: () =>
      api.get<MenuItem[]>(
        `/menu/items?branchId=${branchId}${categoryId ? `&categoryId=${categoryId}` : ""}`,
      ),
    enabled: !!branchId,
  });
}

export function useCreateCategory(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: MenuCategoryDto) =>
      api.post(`/menu/categories?branchId=${branchId}`, dto),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["menu", "categories", branchId] }),
  });
}

export function useUpdateCategory(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: Partial<MenuCategoryDto> }) =>
      api.patch(`/menu/categories/${id}?branchId=${branchId}`, dto),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["menu", "categories", branchId] }),
  });
}

export function useDeleteCategory(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/menu/categories/${id}?branchId=${branchId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["menu", "categories", branchId] });
      queryClient.invalidateQueries({ queryKey: ["menu", "items", branchId] });
    },
  });
}

export interface Course {
  id: string;
  branchId: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}

export function useCourses(branchId: string | null) {
  return useQuery({
    queryKey: ["menu", "courses", branchId],
    queryFn: () => api.get<Course[]>(`/menu/courses?branchId=${branchId}`),
    enabled: !!branchId,
  });
}

export function useCreateCourse(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: { name: string; sortOrder?: number }) =>
      api.post(`/menu/courses?branchId=${branchId}`, dto),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["menu", "courses", branchId] }),
  });
}

export function useUpdateCourse(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: Partial<{ name: string; sortOrder: number; isActive: boolean }> }) =>
      api.patch(`/menu/courses/${id}?branchId=${branchId}`, dto),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["menu", "courses", branchId] }),
  });
}

export function useDeleteCourse(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/menu/courses/${id}?branchId=${branchId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["menu", "courses", branchId] }),
  });
}

export function useUploadItemImage() {
  return useMutation({
    mutationFn: (file: File) => api.upload<{ url: string }>("/menu/items/upload-image", file),
  });
}

export function useCreateMenuItem(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: MenuItemDto) => api.post(`/menu/items?branchId=${branchId}`, dto),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["menu", "items", branchId] }),
  });
}

export function useUpdateMenuItem(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: Partial<MenuItemDto> }) =>
      api.patch(`/menu/items/${id}?branchId=${branchId}`, dto),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["menu", "items", branchId] }),
  });
}

export function useSetMenuItemPause(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, change }: { id: string; change: MenuItemPauseDto }) =>
      api.patch<{ id: string; pausedUntil: string | null }>(`/menu/items/${id}/pause?branchId=${branchId}`, change),
    onSuccess: ({ id, pausedUntil }) => {
      const queryKey = ["menu", "items", branchId];
      queryClient.setQueriesData<MenuItem[]>({ queryKey }, (items) =>
        items?.map((item) => item.id === id ? { ...item, pausedUntil } : item),
      );
      return queryClient.invalidateQueries({ queryKey });
    },
  });
}

export function useDeleteMenuItem(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/menu/items/${id}?branchId=${branchId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["menu", "items", branchId] }),
  });
}

export interface BulkPriceResult {
  applied: boolean;
  count: number;
  total: number;
  sample: { name: string; before: number; after: number }[];
}

/** Raise (+) or lower (−) every dish price by a percentage; `preview` writes nothing. */
export function useBulkPrice(branchId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: { percent: number; categoryId?: string; roundToWhole: boolean; preview: boolean }) =>
      api.post<BulkPriceResult>(`/menu/items/bulk-price?branchId=${branchId}`, dto),
    onSuccess: (r) => {
      if (r.applied) void queryClient.invalidateQueries({ queryKey: ["menu", "items", branchId] });
    },
  });
}

/** Every option group of the branch, so one group (for example "Extras") can be reused on several items. */
export function useModifierGroups(branchId: string | null) {
  return useQuery({
    queryKey: ["menu", "modifier-groups", branchId],
    queryFn: () => api.get<ModifierGroup[]>(`/menu/modifier-groups?branchId=${branchId}`),
    enabled: !!branchId,
  });
}
