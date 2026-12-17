import { z } from "zod";

/**
 * Like `schema.partial()` but also drops `.default()` wrappers.
 *
 * In zod 4 `.partial()` keeps defaults, so a PATCH of `{ name }` would fill in
 * `isActive: true`, `taxRatePercent: 0`, ... and overwrite stored values.
 * Use this for every PATCH/update body schema.
 */
export function updateSchemaOf<T extends z.ZodRawShape>(schema: z.ZodObject<T>) {
  const shape: Record<string, z.ZodType> = {};
  for (const [key, field] of Object.entries(schema.shape)) {
    let f = field as z.ZodType;
    while (f instanceof z.ZodDefault) f = f.unwrap() as z.ZodType;
    shape[key] = f.optional();
  }
  return z.object(shape) as z.ZodObject<{
    [K in keyof T]: z.ZodOptional<T[K] extends z.ZodDefault<infer I> ? I : T[K]>;
  }>;
}
