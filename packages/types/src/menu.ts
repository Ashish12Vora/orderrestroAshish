import { z } from "zod";
import { updateSchemaOf } from "./partial";

export const spiceLevelSchema = z.enum(["NONE", "MILD", "MEDIUM", "HOT", "EXTRA_HOT"]);

export const menuCategorySchema = z.object({
  name: z.string().min(1),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
  showOnWebsite: z.boolean().default(true),
});
export type MenuCategoryDto = z.infer<typeof menuCategorySchema>;

export const stationSchema = z.object({
  name: z.string().trim().min(1).max(80),
  printerName: z.string().trim().min(1).max(80).optional(),
});
export type StationDto = z.infer<typeof stationSchema>;

export const modifierSchema = z.object({
  // Present when editing an existing option, so it is updated in place (past orders keep pointing at it).
  id: z.string().optional(),
  name: z.string().trim().min(1).max(80),
  priceAdjustment: z.coerce.number().default(0),
  taxRatePercent: z.coerce.number().optional(),
  kitchenNote: z.string().optional(),
  isDefault: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
});
export type ModifierDto = z.infer<typeof modifierSchema>;

export const modifierGroupSchema = z.object({
  name: z.string().min(1),
  minSelect: z.number().int().min(0).default(0),
  maxSelect: z.number().int().min(1).default(1),
  isRequired: z.boolean().default(false),
  modifiers: z.array(modifierSchema).default([]),
});
export type ModifierGroupDto = z.infer<typeof modifierGroupSchema>;

export const menuItemSchema = z.object({
  categoryId: z.string(),
  stationId: z.string().optional(),
  name: z.string().min(1),
  sku: z.string().nullable().optional(),
  description: z.string().optional(),
  imageUrl: z.string().nullable().optional(),
  price: z.coerce.number().nonnegative(),
  // Set to enable the Half / Full / Custom portion picker; `price` is the full portion.
  halfPrice: z.number().nonnegative().nullable().optional(),
  // Sold by weight: charge is weightPricePerKg (tax-inclusive, like
  // `price`) x weighed grams, computed server-side. Mutually exclusive
  // with portions; combos are rejected server-side.
  soldByWeight: z.boolean().default(false),
  weightPricePerKg: z.coerce.number().positive().nullable().optional(),
  taxRatePercent: z.coerce.number().min(0).max(100).default(0),
  costPrice: z.coerce.number().nonnegative().nullable().optional(),
  prepTimeMinutes: z.number().int().nonnegative().nullable().optional(),
  calories: z.number().int().nonnegative().nullable().optional(),
  isVeg: z.boolean().default(true),
  isVegan: z.boolean().default(false),
  isJain: z.boolean().default(false),
  isHalal: z.boolean().default(false),
  isGlutenFree: z.boolean().default(false),
  spiceLevel: spiceLevelSchema.default("NONE"),
  allergens: z.array(z.string()).default([]),
  availableFrom: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  availableTo: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  barcode: z.string().nullable().optional(),
  isActive: z.boolean().default(true),
  // Course this item belongs to by default (Starters/Mains/...); null = none.
  defaultCourseId: z.string().nullable().optional(),
  modifierGroupIds: z.array(z.string()).default([]),
});
export type MenuItemDto = z.infer<typeof menuItemSchema>;
export const updateMenuItemSchema = updateSchemaOf(menuItemSchema);
export const updateMenuCategorySchema = updateSchemaOf(menuCategorySchema);
export const updateModifierGroupSchema = updateSchemaOf(modifierGroupSchema);

export const courseSchema = z.object({
  name: z.string().trim().min(1).max(80),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
});
export type CourseDto = z.infer<typeof courseSchema>;

export const updateCourseSchema = updateSchemaOf(courseSchema);
export type UpdateCourseDto = z.infer<typeof updateCourseSchema>;

export const menuItemPauseSchema = z.union([
  z.strictObject({ minutes: z.number().int().min(1).max(1440) }),
  z.strictObject({ localTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }),
  z.strictObject({ resume: z.literal(true) }),
]);
export type MenuItemPauseDto = z.infer<typeof menuItemPauseSchema>;
