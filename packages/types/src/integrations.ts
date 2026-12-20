import { z } from "zod";
import { comboSelectionSchema, deliveryInfoSchema } from "./orders";

// Scopes an IntegrationApiKey (see schema.prisma) can hold — what an
// external website's own backend is allowed to do once authenticated with
// that key. Deliberately separate from the staff PermissionKey list
// (permissions.ts): these are not tied to any staff member or role, they
// describe what an external system integration is allowed to do.
export const INTEGRATION_SCOPES = [
  { key: "locations:read", label: "View locations", description: "List active branches and their basic info." },
  { key: "menu:read", label: "View menu", description: "Read a location's menu, categories, and prices." },
  { key: "orders:write", label: "Create orders", description: "Place a new takeaway/delivery order for a location." },
  {
    key: "orders:read",
    label: "View order status",
    description: "Look up the status, items and totals of orders this key placed. Never includes customer details.",
  },
  {
    key: "orders:read_customer",
    label: "View order customer & delivery details",
    description:
      "Also read the customer's name, mobile number, email and delivery address on orders this key placed. Grant only to a backend that needs it to fulfil orders.",
  },
  {
    key: "orders:cancel",
    label: "Cancel orders",
    description:
      "Cancel an order this key placed, while the kitchen has not started it. Paid orders are never touched.",
  },
  {
    key: "menu:write",
    label: "Pause / resume menu items",
    description: "Mark a dish sold out for a while, or available again (for example from an inventory or aggregator system).",
  },
  {
    key: "webhooks:manage",
    label: "Subscribe to events",
    description:
      "Register, list and delete the webhooks this key created itself, so a platform can be told when orders are accepted, ready, paid or cancelled. It never sees other webhooks.",
  },
  {
    key: "reservations:write",
    label: "Book tables",
    description: "Create a new table reservation for a location.",
  },
  {
    key: "reservations:read",
    label: "View reservation status",
    description: "Look up a reservation's current status.",
  },
] as const;

export const integrationScopeSchema = z.enum(
  INTEGRATION_SCOPES.map((s) => s.key) as [string, ...string[]],
);
export type IntegrationScope = z.infer<typeof integrationScopeSchema>;

export const createIntegrationApiKeySchema = z.object({
  name: z.string().trim().min(1).max(80),
  branchId: z.string().optional(),
  scopes: z.array(integrationScopeSchema).min(1),
  // Optional: the key stops working at this time (ISO 8601, in the future).
  expiresAt: z
    .string()
    .datetime()
    .refine((v) => new Date(v).getTime() > Date.now(), "expiresAt must be in the future")
    .optional(),
});
export type CreateIntegrationApiKeyDto = z.infer<typeof createIntegrationApiKeySchema>;

export const createStaffApiKeySchema = z.object({
  name: z.string().trim().min(1).max(80),
});
export type CreateStaffApiKeyDto = z.infer<typeof createStaffApiKeySchema>;

// Public REST API request/response shapes (docs/integrations-api.md is the
// human-readable version of these).

export const integrationOrderItemSchema = z.object({
  menuItemId: z.string().trim().min(1).max(64),
  quantity: z.number().int().min(1).max(99),
  modifierIds: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
  kitchenNote: z.string().trim().max(200).optional(),
  // Picks on a quantity-selectable choice combo; server-validated like
  // the staff/QR/kiosk channels.
  comboSelections: z.array(comboSelectionSchema).max(50).optional(),
});

export const integrationOrderTypeSchema = z.enum(["TAKEAWAY", "DELIVERY"]);

// Digits with the usual separators, optional leading "+". Stricter than the
// staff-side delivery schema because this one is fed by an anonymous public
// form, and the value ends up on a kitchen/driver screen.
const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9 ()-]{5,19}$/, "Enter a valid mobile number");

export const integrationDeliverySchema = z.object({
  address: z.string().trim().min(5).max(300),
  pincode: z.string().trim().min(3).max(12),
  // Defaults to customerPhone when omitted.
  phone: phoneSchema.optional(),
  // The customer's shared position (both or neither) and/or a named place / landmark.
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  place: z.string().trim().max(200).optional(),
}).refine((d) => (d.lat === undefined) === (d.lng === undefined), {
  path: ["lat"],
  message: "Send both lat and lng, or neither",
});

export const createIntegrationOrderSchema = z
  .object({
    type: integrationOrderTypeSchema.default("TAKEAWAY"),
    customerName: z.string().trim().min(1).max(80),
    customerPhone: phoneSchema,
    customerEmail: z.string().trim().toLowerCase().email().max(120).optional(),
    notes: z.string().trim().max(500).optional(),
    // Required for DELIVERY.
    delivery: integrationDeliverySchema.optional(),
    // Requested time (pre-order / click & collect): ISO time at least 10
    // minutes ahead.
    scheduledFor: z.string().datetime().optional(),
    items: z.array(integrationOrderItemSchema).min(1).max(50),
    // Referral link the customer arrived through (optional, ignored if invalid).
    referralCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6,12}$/).optional(),
    // The shared dish, when the link was for one item.
    sharedItemId: z.string().trim().max(64).optional(),
    // Loyalty points the customer wants to use against this order's bill.
    redeemPoints: z.number().int().min(1).max(1_000_000).optional(),
  })
  .refine((o) => o.type !== "DELIVERY" || !!o.delivery, {
    path: ["delivery"],
    message: "delivery (address and pincode) is required for DELIVERY orders",
  });
export type CreateIntegrationOrderDto = z.infer<typeof createIntegrationOrderSchema>;

export const integrationOrderStatusSchema = z.enum(["OPEN", "BILLED", "PAID", "CANCELLED"]);

// GET /locations/:branchId/orders — orders this key placed, newest first.
export const integrationOrderListQuerySchema = z.object({
  status: integrationOrderStatusSchema.optional(),
  // Only orders created at or after this time (ISO 8601). Lets a platform sync incrementally.
  since: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  // Opaque value from the previous page's nextCursor.
  cursor: z.string().min(1).max(200).optional(),
  include: z.enum(["customer"]).optional(),
});
export type IntegrationOrderListQuery = z.infer<typeof integrationOrderListQuerySchema>;

export const integrationCancelOrderSchema = z.object({
  reason: z.string().trim().min(1, "A reason is required").max(200),
});
export type IntegrationCancelOrderDto = z.infer<typeof integrationCancelOrderSchema>;

// Sold out for N minutes, or back on the menu.
export const integrationMenuAvailabilitySchema = z.union([
  z.strictObject({ available: z.literal(false), minutes: z.number().int().min(1).max(1440) }),
  z.strictObject({ available: z.literal(true) }),
]);
export type IntegrationMenuAvailabilityDto = z.infer<typeof integrationMenuAvailabilitySchema>;

// Caller-chosen key that makes a retried POST return the original order.
export const integrationIdempotencyKeySchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,64}$/, "Idempotency-Key must be 8-64 characters of A-Z a-z 0-9 _ -");

// Rewards lookup for a signed-in website customer (identified by mobile number).
export const integrationRewardsLookupSchema = z.object({
  customerPhone: phoneSchema,
  customerName: z.string().trim().min(1).max(80).optional(),
});
export type IntegrationRewardsLookupDto = z.infer<typeof integrationRewardsLookupSchema>;

export const createIntegrationReservationSchema = z.object({
  customerName: z.string().trim().min(1).max(80),
  phone: z.string().trim().min(1).max(30),
  email: z.string().email().optional(),
  guestCount: z.number().int().positive(),
  reservedAt: z.coerce.date(),
  // Same ceiling as the staff reservation schema: an unbounded duration would
  // make assertTableFree treat a booking as occupying a table for centuries.
  durationMinutes: z.number().int().positive().max(24 * 60).default(90),
  specialRequests: z.string().optional(),
  idempotencyKey: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .optional(),
});
export type CreateIntegrationReservationDto = z.infer<typeof createIntegrationReservationSchema>;

// A platform subscribing itself to events. https only, checked server-side.
export const integrationWebhookSchema = z.object({
  url: z.string().trim().url().max(500),
  events: z.array(z.string().trim().min(1).max(40)).min(1).max(20),
  description: z.string().trim().max(120).optional(),
});
export type IntegrationWebhookDto = z.infer<typeof integrationWebhookSchema>;
