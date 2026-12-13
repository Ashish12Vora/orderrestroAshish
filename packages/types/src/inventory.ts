import { z } from "zod";
import { paymentMethodSchema } from "./orders";

export const ingredientUnitSchema = z.enum([
  "KG",
  "G",
  "L",
  "ML",
  "PIECE",
  "DOZEN",
  "PACK",
  "BOX",
]);
export type IngredientUnit = z.infer<typeof ingredientUnitSchema>;

// "1 stock unit = `per` of `unit`", e.g. a PACK item stocked as 25 kg: {unit:"G", per:25000}.
export const unitConversionSchema = z.object({
  unit: ingredientUnitSchema,
  per: z.coerce.number().positive().max(1e9),
});

// The editable ingredient fields, WITHOUT defaults. Create and update both
// build on this: create adds the defaults a new row needs, update only
// validates what the caller actually sent. A shared schema with defaults
// would silently reset fields to 0/[] on a PATCH that omits them.
const ingredientFields = {
  name: z.string().trim().min(1),
  sku: z.string().trim().optional(),
  unit: ingredientUnitSchema,
  reorderLevel: z.coerce.number().nonnegative(),
  isActive: z.boolean(),
  // PURCHASED = raw material, PREPARED = finished product made in the kitchen.
  kind: z.enum(["PURCHASED", "PREPARED"]),
  category: z.string().trim().max(60).nullable().optional(),
  storageLocation: z.string().trim().max(80).nullable().optional(),
  purchaseUnit: ingredientUnitSchema.nullable().optional(),
  conversions: z.array(unitConversionSchema).max(8),
  // A waste entry larger than this (in the stock unit) waits for a manager. null = never.
  wasteApprovalQty: z.coerce.number().positive().nullable().optional(),
  // Stock to order back up to; blank = twice the minimum.
  parLevel: z.coerce.number().positive().nullable().optional(),
};

// Two conversions to the same unit, or one matching the stock unit, would make
// the quantity math ambiguous. Run on any state that carries both fields.
function checkConversions(
  v: { unit?: string; conversions?: { unit: string }[] },
  ctx: z.RefinementCtx,
) {
  if (!v.conversions || !v.unit) return;
  const seen = new Set<string>();
  for (const [i, c] of v.conversions.entries()) {
    if (c.unit === v.unit) {
      ctx.addIssue({
        code: "custom",
        path: ["conversions", i, "unit"],
        message: "Same as the stock unit",
      });
    }
    if (seen.has(c.unit)) {
      ctx.addIssue({
        code: "custom",
        path: ["conversions", i, "unit"],
        message: "Duplicate conversion",
      });
    }
    seen.add(c.unit);
  }
}

export const ingredientSchema = z
  .object({
    ...ingredientFields,
    reorderLevel: ingredientFields.reorderLevel.default(0),
    isActive: ingredientFields.isActive.default(true),
    kind: ingredientFields.kind.default("PURCHASED"),
    conversions: ingredientFields.conversions.default([]),
  })
  .superRefine(checkConversions);
export type IngredientDto = z.infer<typeof ingredientSchema>;

// Only the fields a client may change. Prisma would otherwise accept any scalar
// column (branchId, currentStock, costPerUnit) and let a PATCH move stock or a
// row into another branch with no movement or audit trail behind it.
export const ingredientUpdateSchema = z
  .object(ingredientFields)
  .partial()
  .superRefine(checkConversions);
export type IngredientUpdateDto = z.infer<typeof ingredientUpdateSchema>;

export const stockAdjustmentSchema = z.object({
  quantity: z.coerce.number(), // signed: positive to add, negative to remove
  note: z.string().min(1),
});
export type StockAdjustmentDto = z.infer<typeof stockAdjustmentSchema>;

export const recipeLineSchema = z.object({
  ingredientId: z.string(),
  quantity: z.coerce.number().positive(),
});
export type RecipeLineDto = z.infer<typeof recipeLineSchema>;

export const setRecipeSchema = z.object({
  lines: z.array(recipeLineSchema),
});
export type SetRecipeDto = z.infer<typeof setRecipeSchema>;

export const inventoryTrackingSchema = z.enum(["NONE", "RECIPE", "DIRECT"]);
export type InventoryTrackingDto = z.infer<typeof inventoryTrackingSchema>;

// How selling a menu item moves stock (see InventoryTracking in schema.prisma).
export const menuItemTrackingSchema = z
  .object({
    inventoryTracking: inventoryTrackingSchema,
    stockIngredientId: z.string().min(1).nullable().optional(),
    stockQuantityPerSale: z.coerce.number().positive().max(100000).optional(),
  })
  .refine((v) => v.inventoryTracking !== "DIRECT" || !!v.stockIngredientId, {
    message: "Pick the stock item this product deducts from",
    path: ["stockIngredientId"],
  });
export type MenuItemTrackingDto = z.infer<typeof menuItemTrackingSchema>;

export const supplierSchema = z.object({
  name: z.string().min(1),
  contactName: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional(),
  address: z.string().optional(),
  gstNumber: z.string().optional(),
  notes: z.string().optional(),
  isActive: z.boolean().default(true),
});
export type SupplierDto = z.infer<typeof supplierSchema>;

// Same reasoning as ingredientUpdateSchema: a PATCH may only touch these fields,
// never branchId or any other scalar a client should not control.
export const supplierUpdateSchema = z
  .object({
    name: z.string().min(1),
    contactName: z.string().optional(),
    phone: z.string().optional(),
    email: z.string().email().optional(),
    address: z.string().optional(),
    gstNumber: z.string().optional(),
    notes: z.string().optional(),
    isActive: z.boolean(),
  })
  .partial();
export type SupplierUpdateDto = z.infer<typeof supplierUpdateSchema>;

export const purchaseOrderItemSchema = z.object({
  ingredientId: z.string(),
  quantityOrdered: z.coerce.number().positive(),
  unitCost: z.coerce.number().nonnegative(),
});
export type PurchaseOrderItemDto = z.infer<typeof purchaseOrderItemSchema>;

export const purchaseOrderSchema = z.object({
  supplierId: z.string(),
  expectedDate: z.coerce.date().optional(),
  notes: z.string().optional(),
  items: z.array(purchaseOrderItemSchema).min(1),
});
export type PurchaseOrderDto = z.infer<typeof purchaseOrderSchema>;

export const purchaseOrderStatusSchema = z.enum([
  "DRAFT",
  "SENT",
  "PARTIALLY_RECEIVED",
  "RECEIVED",
  "CANCELLED",
]);
export type PurchaseOrderStatus = z.infer<typeof purchaseOrderStatusSchema>;

export const goodsReceiptItemSchema = z.object({
  ingredientId: z.string(),
  purchaseOrderItemId: z.string().optional(),
  quantity: z.coerce.number().positive(),
  unitCost: z.coerce.number().nonnegative(),
  batchNumber: z.string().optional(), // auto-generated server-side if omitted
  expiryDate: z.coerce.date().optional(),
});
export type GoodsReceiptItemDto = z.infer<typeof goodsReceiptItemSchema>;

export const goodsReceiptSchema = z.object({
  supplierId: z.string(),
  purchaseOrderId: z.string().optional(),
  notes: z.string().optional(),
  items: z.array(goodsReceiptItemSchema).min(1),
});
export type GoodsReceiptDto = z.infer<typeof goodsReceiptSchema>;

export const wasteReasonSchema = z.enum([
  "SPOILED",
  "EXPIRED",
  "OVER_PRODUCTION",
  "DAMAGED",
  "RETURNED_PLATE",
  "PREP_TRIM",
  "STORAGE_TEMPERATURE",
  "PREP_ERROR",
  "OTHER",
]);
export type WasteReason = z.infer<typeof wasteReasonSchema>;

export const wasteLogSchema = z.object({
  ingredientId: z.string(),
  quantity: z.coerce.number().positive(),
  reason: wasteReasonSchema,
  notes: z.string().optional(),
});
export type WasteLogDto = z.infer<typeof wasteLogSchema>;

// ---------------------------------------------------------------------------
// Procurement depth — purchase requests, supplier quotations, vendor invoices
// ---------------------------------------------------------------------------

export const purchaseRequestStatusSchema = z.enum([
  "DRAFT",
  "PENDING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "CONVERTED",
]);
export type PurchaseRequestStatus = z.infer<typeof purchaseRequestStatusSchema>;

export const purchaseRequestItemSchema = z.object({
  ingredientId: z.string(),
  quantityRequested: z.coerce.number().positive(),
  notes: z.string().optional(),
});
export type PurchaseRequestItemDto = z.infer<typeof purchaseRequestItemSchema>;

export const purchaseRequestSchema = z.object({
  notes: z.string().optional(),
  items: z.array(purchaseRequestItemSchema).min(1),
});
export type PurchaseRequestDto = z.infer<typeof purchaseRequestSchema>;

export const quotationStatusSchema = z.enum([
  "DRAFT",
  "RECEIVED",
  "ACCEPTED",
  "REJECTED",
]);
export type QuotationStatus = z.infer<typeof quotationStatusSchema>;

export const supplierQuotationItemSchema = z.object({
  ingredientId: z.string(),
  quantityQuoted: z.coerce.number().positive(),
  unitPrice: z.coerce.number().nonnegative(),
});
export type SupplierQuotationItemDto = z.infer<typeof supplierQuotationItemSchema>;

export const supplierQuotationSchema = z.object({
  supplierId: z.string(),
  validUntil: z.coerce.date().optional(),
  notes: z.string().optional(),
  items: z.array(supplierQuotationItemSchema).min(1),
});
export type SupplierQuotationDto = z.infer<typeof supplierQuotationSchema>;

export const supplierInvoiceStatusSchema = z.enum([
  "UNPAID",
  "PARTIALLY_PAID",
  "PAID",
  "CANCELLED",
]);
export type SupplierInvoiceStatus = z.infer<typeof supplierInvoiceStatusSchema>;

export const supplierInvoiceSchema = z.object({
  supplierId: z.string(),
  purchaseOrderId: z.string().optional(),
  goodsReceiptId: z.string().optional(),
  invoiceNumber: z.string().min(1),
  invoiceDate: z.coerce.date(),
  dueDate: z.coerce.date().optional(),
  totalAmount: z.coerce.number().positive(),
  notes: z.string().optional(),
});
export type SupplierInvoiceDto = z.infer<typeof supplierInvoiceSchema>;

export const supplierPaymentSchema = z.object({
  amount: z.coerce.number().positive(),
  paymentMethod: paymentMethodSchema,
  reference: z.string().optional(),
});
export type SupplierPaymentDto = z.infer<typeof supplierPaymentSchema>;
