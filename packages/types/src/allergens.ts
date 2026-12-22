import { z } from "zod";

export const allergenStateSchema = z.enum([
  "PRESENT",
  "MAY_CONTAIN",
  "DECLARED_ABSENT",
  "UNKNOWN",
]);
export type AllergenState = z.infer<typeof allergenStateSchema>;
const code = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9_-]{0,63}$/);
const id = z.string().min(1).max(200);
const instant = z.string().datetime({ offset: true });

export const allergenSettingsSchema = z
  .object({
    enabled: z.boolean(),
    expectedVersion: z.string().nullable(),
    reference: z.string().trim().max(2000),
    catalog: z
      .array(z.object({ code, name: z.string().trim().min(1).max(120) }))
      .max(100),
  })
  .superRefine((v, ctx) => {
    if (v.enabled && !v.catalog.length)
      ctx.addIssue({
        code: "custom",
        path: ["catalog"],
        message: "Select at least one allergen before enabling declarations",
      });
    if (new Set(v.catalog.map((a) => a.code)).size !== v.catalog.length)
      ctx.addIssue({
        code: "custom",
        path: ["catalog"],
        message: "Allergen codes must be unique",
      });
  });
export type AllergenSettingsDto = z.infer<typeof allergenSettingsSchema>;

export const allergenSourceSchema = z.object({
  supplierId: id.nullable().default(null),
  reference: z.string().trim().min(1).max(2000),
  evidenceDate: z.string().date(),
  validUntil: instant.nullable().optional(),
  results: z.record(code, allergenStateSchema),
});
export type AllergenSourceDto = z.infer<typeof allergenSourceSchema>;
export const allergenRevisionSchema = z.object({
  expectedHeads: z.array(id).max(100),
  sourceScope: z.string().trim().min(1).max(2000),
  sources: z.array(allergenSourceSchema).min(1).max(100),
});
export type AllergenRevisionDto = z.infer<typeof allergenRevisionSchema>;
export const allergenReviewSchema = z.object({
  expectedReviewHeads: z.array(id).max(100),
  revisionId: id,
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  coverageConfirmed: z.literal(true),
  nextReviewAt: instant.nullable().default(null),
});
export type AllergenReviewDto = z.infer<typeof allergenReviewSchema>;
export const allergenSubjectKindSchema = z.enum([
  "ingredient",
  "menu",
  "modifier",
]);
export type AllergenSubjectKind = z.infer<typeof allergenSubjectKindSchema>;

/** Only these fields may leave the staff evidence workspace. */
export interface AllergenSummary {
  enabled: boolean;
  complete: boolean;
  results: { code: string; name: string; state: AllergenState }[];
  legacyWarnings: string[];
  capturedAt: string;
  /** Earliest source/review deadline in the composition. */
  validUntil?: string | null;
  includesAlternatives: boolean;
  offline?: boolean;
}

/** Add selected options; removals never subtract warnings from the base dish. */
export function combineAllergenSummaries(
  summaries: (AllergenSummary | undefined | null)[],
): AllergenSummary | undefined {
  const known = summaries.filter((s): s is AllergenSummary => !!s?.enabled);
  if (!known.length) return undefined;
  const codes = [
    ...new Set(known.flatMap((s) => s.results.map((r) => r.code))),
  ];
  const complete = summaries.every(
    (s) => s?.enabled && s.complete && !s.offline,
  );
  return {
    enabled: true,
    complete,
    capturedAt: known.map((s) => s.capturedAt).sort()[0],
    validUntil: known.flatMap(s => s.validUntil ? [s.validUntil] : []).sort()[0] ?? null,
    includesAlternatives: known.some((s) => s.includesAlternatives),
    offline: known.some((s) => s.offline),
    legacyWarnings: [...new Set(known.flatMap((s) => s.legacyWarnings))],
    results: codes.map((code) => {
      const rows = known.map((s) => s.results.find((r) => r.code === code));
      const state: AllergenState = rows.some((r) => r?.state === "PRESENT")
        ? "PRESENT"
        : rows.some((r) => r?.state === "MAY_CONTAIN")
          ? "MAY_CONTAIN"
          : complete && rows.every((r) => r?.state === "DECLARED_ABSENT")
            ? "DECLARED_ABSENT"
            : "UNKNOWN";
      return { code, name: rows.find(Boolean)!.name, state };
    }),
  };
}

/** Cached evidence never grants an absence assurance after expiry or loss of freshness. */
export function currentAllergenSummary(information: AllergenSummary | undefined, now: number, online = true): AllergenSummary | undefined {
  if (!information?.enabled) return undefined;
  const freshUntil = Math.min(Date.parse(information.capturedAt) + 30_000, information.validUntil ? Date.parse(information.validUntil) : Infinity);
  if (online && !information.offline && now < freshUntil) return information;
  return { ...information, complete: false, offline: true, results: information.results.map(r => r.state === "DECLARED_ABSENT" ? { ...r, state: "UNKNOWN" } : r) };
}
