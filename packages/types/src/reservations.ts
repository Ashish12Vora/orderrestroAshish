import { z } from "zod";

export const reservationStatusSchema = z.enum([
  "RESERVED",
  "CONFIRMED",
  "ARRIVED",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
]);
export type ReservationStatusDto = z.infer<typeof reservationStatusSchema>;

export const createReservationSchema = z.object({
  customerName: z.string().min(1),
  phone: z.string().optional(),
  email: z.string().email().optional(),
  guestCount: z.number().int().positive(),
  reservedAt: z.coerce.date(),
  durationMinutes: z.number().int().positive().max(24 * 60).default(90),
  tableId: z.string().optional(),
  specialRequests: z.string().optional(),
  deposit: z.coerce.number().nonnegative().optional(),
  idempotencyKey: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .optional(),
});
export type CreateReservationDto = z.infer<typeof createReservationSchema>;

export const updateReservationStatusSchema = z.object({
  status: reservationStatusSchema,
});
export type UpdateReservationStatusDto = z.infer<typeof updateReservationStatusSchema>;

// Reservation deposits (#198). Amounts are in the branch currency; the
// requested amount is Reservation.deposit, money actually received lives
// in ReservationPayment rows. Manual methods only for now: gateway
// deposits wait for provider validation (#193), and an unconfirmed
// gateway attempt must never read as paid.
export const depositPaymentMethodSchema = z.enum([
  "CASH",
  "CARD",
  "UPI",
  "WALLET",
  "BANK_TRANSFER",
  "OTHER",
]);
export type DepositPaymentMethodDto = z.infer<typeof depositPaymentMethodSchema>;

export const setDepositSchema = z.object({
  amount: z.coerce.number().nonnegative(),
});
export type SetDepositDto = z.infer<typeof setDepositSchema>;

export const recordDepositPaymentSchema = z.object({
  amount: z.coerce.number().positive(),
  method: depositPaymentMethodSchema,
  reference: z.string().trim().max(255).optional(),
  idempotencyKey: z.string().trim().min(1).max(255).optional(),
});
export type RecordDepositPaymentDto = z.infer<typeof recordDepositPaymentSchema>;

export const refundDepositSchema = z.object({
  amount: z.coerce.number().positive(),
  method: depositPaymentMethodSchema,
  reason: z.string().trim().min(1).max(500),
  idempotencyKey: z.string().trim().min(1).max(255).optional(),
});
export type RefundDepositDto = z.infer<typeof refundDepositSchema>;

export const applyDepositSchema = z.object({
  orderId: z.string().min(1),
});
export type ApplyDepositDto = z.infer<typeof applyDepositSchema>;

export const waitlistStatusSchema = z.enum(["WAITING", "SEATED", "CANCELLED"]);
export type WaitlistStatusDto = z.infer<typeof waitlistStatusSchema>;

export const createWaitlistEntrySchema = z.object({
  customerName: z.string().min(1),
  phone: z.string().optional(),
  partySize: z.number().int().positive(),
  quotedWaitMinutes: z.number().int().nonnegative().optional(),
  notes: z.string().optional(),
});
export type CreateWaitlistEntryDto = z.infer<typeof createWaitlistEntrySchema>;

export const seatWaitlistEntrySchema = z.object({
  tableId: z.string(),
});
export type SeatWaitlistEntryDto = z.infer<typeof seatWaitlistEntrySchema>;
