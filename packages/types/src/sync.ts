import { z } from "zod";

// Server-sync routes: peer pull/push (key-authenticated installs) and the
// settings-page endpoints. Schemas mirror SyncService.validate() bounds so
// malformed payloads are rejected at the boundary with the standard 400
// shape; the service still re-validates everything it applies.

export const syncDeviceIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,100}$/);

export const syncChangeSchema = z.object({
  seq: z.string().max(64).optional(),
  tbl: z.string().min(1).max(100),
  pk: z.record(z.string(), z.unknown()),
  pkKey: z.string().min(1).max(1000),
  op: z.enum(["U", "D"]),
  row: z.record(z.string(), z.unknown()).nullable(),
  ts: z.string().min(1).max(64),
});

export const syncPullQuerySchema = z.object({
  since: z
    .string()
    .regex(/^\d+$/, "since must be a number")
    .default("0"),
  device: syncDeviceIdSchema,
});
export type SyncPullQueryDto = z.infer<typeof syncPullQuerySchema>;

export const syncPushSchema = z.object({
  device: syncDeviceIdSchema,
  // Service cap is 2000 (MAX_PUSH_CHANGES); the boundary mirrors it.
  changes: z.array(syncChangeSchema).max(2000),
});
export type SyncPushDto = z.infer<typeof syncPushSchema>;

export const syncResolveSchema = z.object({
  action: z.enum(["KEEP_CURRENT", "APPLY_LOSER"]),
  reason: z.string().trim().min(3).max(500),
});
export type SyncResolveDto = z.infer<typeof syncResolveSchema>;

export const syncConflictsQuerySchema = z.object({
  status: z.enum(["OPEN", "RESOLVED", "ALL"]).default("OPEN"),
});
export type SyncConflictsQueryDto = z.infer<typeof syncConflictsQuerySchema>;

export const syncConnectionSchema = z.object({
  serverUrl: z
    .string()
    .trim()
    .regex(/^https?:\/\/[^\s]+$/i, "Enter the server address, e.g. https://orders.example.com"),
  apiKey: z.string().trim().min(16, "Sync key must be at least 16 characters"),
});
export type SyncConnectionDto = z.infer<typeof syncConnectionSchema>;

export const syncSettingsSchema = syncConnectionSchema.extend({
  mode: z.enum(["adopt", "merge"]),
});
export type SyncSettingsDto = z.infer<typeof syncSettingsSchema>;

// Dashboard layout preferences. Deliberately permissive on values: the
// service whitelist-sanitizes (sanitizePrefs) and never stores anything
// else. Entries and trendDays may therefore be any JSON value here — the
// sanitizer discards unknown ids/values and clamps trendDays — while this
// schema only bounds list sizes at the boundary.
export const dashboardPrefsSchema = z.object({
  topOrder: z.array(z.unknown()).max(50).optional(),
  cardOrder: z.array(z.unknown()).max(50).optional(),
  hidden: z.array(z.unknown()).max(50).optional(),
  trendDays: z.unknown().optional(),
});
export type DashboardPrefsDto = z.infer<typeof dashboardPrefsSchema>;
